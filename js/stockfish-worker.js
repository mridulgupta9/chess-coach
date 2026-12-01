/**
 * Stockfish Web Worker client with sequential UCI queue and FEN evaluation cache.
 * Falls back gracefully (isReady() === false) when Workers are blocked (e.g. file://).
 * Exposes window.StockfishClient.
 */
(function (global) {
  'use strict';

  const FILES = 'abcdefgh';

  let worker = null;
  let ready = false;
  let initPromise = null;
  let queue = Promise.resolve();
  let activeHandler = null;
  const evalCache = new Map();
  const MAX_CACHE = 120;

  function cacheGet(key) {
    if (!evalCache.has(key)) return null;
    const val = evalCache.get(key);
    evalCache.delete(key);
    evalCache.set(key, val);
    return val;
  }

  function cacheSet(key, val) {
    if (evalCache.size >= MAX_CACHE) {
      const oldest = evalCache.keys().next().value;
      evalCache.delete(oldest);
    }
    evalCache.set(key, val);
  }

  function uciToMove(game, uciStr, legalMoves) {
    if (!uciStr || uciStr.length < 4 || uciStr === '(none)') return null;
    const fromC = FILES.indexOf(uciStr[0]);
    const fromR = 8 - parseInt(uciStr[1], 10);
    const toC = FILES.indexOf(uciStr[2]);
    const toR = 8 - parseInt(uciStr[3], 10);
    const promo = uciStr.length >= 5 ? uciStr[4].toLowerCase() : undefined;

    const legal = legalMoves || game.generateLegalMoves();
    return legal.find(m =>
      m.fromR === fromR &&
      m.fromC === fromC &&
      m.toR === toR &&
      m.toC === toC &&
      (!promo ? !m.promotion : m.promotion === promo)
    ) || null;
  }

  function sendRaw(cmd) {
    if (worker) worker.postMessage(cmd);
  }

  function runExclusive(fn) {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  }

  function init() {
    if (initPromise) return initPromise;
    initPromise = new Promise((resolve) => {
      if (typeof Worker === 'undefined') {
        ready = false;
        resolve(false);
        return;
      }

      try {
        worker = new Worker('js/vendor/stockfish.js');
      } catch (err) {
        ready = false;
        resolve(false);
        return;
      }

      const timeoutId = setTimeout(() => {
        if (!ready) {
          ready = false;
          resolve(false);
        }
      }, 6000);

      let uciOk = false;
      worker.onmessage = (e) => {
        const line = typeof e.data === 'string' ? e.data : String(e.data || '');
        if (!ready) {
          if (line === 'uciok') {
            uciOk = true;
            sendRaw('setoption name Hash value 16');
            sendRaw('isready');
          } else if (line === 'readyok' && uciOk) {
            clearTimeout(timeoutId);
            ready = true;
            resolve(true);
          }
          return;
        }
        if (activeHandler) {
          activeHandler(line);
        }
      };

      worker.onerror = () => {
        clearTimeout(timeoutId);
        ready = false;
        if (activeHandler) {
          const h = activeHandler;
          activeHandler = null;
          h('__ERROR__');
        }
        resolve(false);
      };

      sendRaw('uci');
    });

    return initPromise;
  }

  function isReady() {
    return ready;
  }

  function parseInfoLine(line) {
    if (!line.startsWith('info ') || !line.includes(' pv ')) return null;
    const scoreMatch = line.match(/\bscore (cp|mate) (-?\d+)/);
    if (!scoreMatch) return null;

    const pvMatch = line.match(/\bpv (.+)$/);
    if (!pvMatch) return null;

    const mpvMatch = line.match(/\bmultipv (\d+)/);
    const depthMatch = line.match(/\bdepth (\d+)/);

    const scoreType = scoreMatch[1];
    const scoreVal = parseInt(scoreMatch[2], 10);

    return {
      multipv: mpvMatch ? parseInt(mpvMatch[1], 10) : 1,
      depth: depthMatch ? parseInt(depthMatch[1], 10) : 1,
      scoreCp: scoreType === 'cp' ? scoreVal : (scoreVal > 0 ? 50000 - scoreVal : -50000 - scoreVal),
      mateIn: scoreType === 'mate' ? scoreVal : null,
      pvUci: pvMatch[1].trim().split(/\s+/)
    };
  }

  function evaluateMultiPV(game, options) {
    const opts = options || {};
    const depth = opts.depth || 11;
    const movetimeMs = opts.movetimeMs || 420;
    const numLines = opts.numLines || 3;
    const fen = game.toFEN();
    const cacheKey = `${fen}|d${depth}|n${numLines}`;

    const cached = cacheGet(cacheKey);
    if (cached) {
      return Promise.resolve(cached);
    }

    return runExclusive(() => new Promise((resolve) => {
      if (!ready) {
        resolve(global.ChessEngine.evaluateMultiPV(game, { maxDepth: 3, timeBudgetMs: 220, numLines }));
        return;
      }

      const work = game.clone();
      const legal = work.generateLegalMoves();
      if (legal.length === 0) {
        resolve([]);
        return;
      }

      const actualLines = Math.min(numLines, legal.length);
      const pvMap = new Map();
      let maxSeenDepth = 0;

      const finish = () => {
        activeHandler = null;
        const results = [];
        const sortedEntries = Array.from(pvMap.entries()).sort((a, b) => a[0] - b[0]);

        for (const [, info] of sortedEntries) {
          const firstMove = uciToMove(work, info.pvUci[0], legal);
          if (!firstMove) continue;

          // Convert up to 4 UCI moves into move objects
          const sim = work.clone();
          const pvMoves = [];
          for (let i = 0; i < Math.min(info.pvUci.length, 4); i++) {
            const simLegal = sim.generateLegalMoves();
            const mv = uciToMove(sim, info.pvUci[i], simLegal);
            if (!mv) break;
            pvMoves.push(mv);
            sim.makeMove(mv);
          }

          results.push({
            move: firstMove,
            san: work.moveToSAN(firstMove, legal),
            scoreCp: info.scoreCp,
            mateIn: info.mateIn,
            pv: pvMoves.length > 0 ? pvMoves : [firstMove]
          });
        }

        if (results.length > 0) {
          cacheSet(cacheKey, results);
          resolve(results);
        } else {
          resolve(global.ChessEngine.evaluateMultiPV(game, { maxDepth: 3, timeBudgetMs: 220, numLines }));
        }
      };

      const safetyTimer = setTimeout(() => {
        sendRaw('stop');
        finish();
      }, movetimeMs + 1500);

      activeHandler = (line) => {
        if (line === '__ERROR__') {
          clearTimeout(safetyTimer);
          finish();
          return;
        }
        if (line.startsWith('bestmove ')) {
          clearTimeout(safetyTimer);
          finish();
          return;
        }
        const parsed = parseInfoLine(line);
        if (parsed) {
          if (parsed.depth > maxSeenDepth) {
            maxSeenDepth = parsed.depth;
          }
          // Keep latest depth info for each MultiPV slot
          const existing = pvMap.get(parsed.multipv);
          if (!existing || parsed.depth >= existing.depth) {
            pvMap.set(parsed.multipv, parsed);
          }
        }
      };

      sendRaw('setoption name Skill Level value 20');
      sendRaw(`setoption name MultiPV value ${actualLines}`);
      sendRaw(`position fen ${fen}`);
      sendRaw(`go depth ${depth} movetime ${movetimeMs}`);
    }));
  }

  function getBotMove(game, difficulty) {
    const level = difficulty || 'club';
    if (!ready) {
      return Promise.resolve(global.ChessEngine.getBotMove(game, level));
    }

    let skill = 9;
    let depth = 8;
    let movetimeMs = 240;
    if (level === 'beginner') {
      skill = 2;
      depth = 4;
      movetimeMs = 150;
    } else if (level === 'strong') {
      skill = 16;
      depth = 12;
      movetimeMs = 380;
    }

    const fen = game.toFEN();
    const legal = game.generateLegalMoves();
    if (legal.length === 0) return Promise.resolve(null);

    return runExclusive(() => new Promise((resolve) => {
      const safetyTimer = setTimeout(() => {
        sendRaw('stop');
        activeHandler = null;
        resolve(global.ChessEngine.getBotMove(game, level));
      }, movetimeMs + 1500);

      activeHandler = (line) => {
        if (line === '__ERROR__') {
          clearTimeout(safetyTimer);
          activeHandler = null;
          resolve(global.ChessEngine.getBotMove(game, level));
          return;
        }
        if (line.startsWith('bestmove ')) {
          clearTimeout(safetyTimer);
          activeHandler = null;
          const parts = line.split(/\s+/);
          const mv = uciToMove(game, parts[1], legal);
          resolve(mv || global.ChessEngine.getBotMove(game, level));
        }
      };

      sendRaw(`setoption name Skill Level value ${skill}`);
      sendRaw('setoption name MultiPV value 1');
      sendRaw(`position fen ${fen}`);
      sendRaw(`go depth ${depth} movetime ${movetimeMs}`);
    }));
  }

  global.StockfishClient = {
    init,
    isReady,
    evaluateMultiPV,
    getBotMove
  };
})(window);
