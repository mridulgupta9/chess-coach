/**
 * Fast client-side chess evaluation & MultiPV alpha-beta search engine.
 * Exposes window.ChessEngine.
 */
(function (global) {
  'use strict';

  const { PIECE_VALUES, oppositeColor } = global.ChessCore;

  const INF = 1000000;
  const MATE_SCORE = 50000;

  // Piece-square tables from White's perspective (row 0 = rank 8, row 7 = rank 1)
  const PST_PAWN = [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [ 5,  5, 10, 27, 27, 10,  5,  5],
    [ 0,  0,  0, 24, 24,  0,  0,  0],
    [ 5, -5,-10,  0,  0,-10, -5,  5],
    [ 5, 10, 10,-22,-22, 10, 10,  5],
    [ 0,  0,  0,  0,  0,  0,  0,  0]
  ];

  const PST_KNIGHT = [
    [-50,-40,-30,-30,-30,-30,-40,-50],
    [-40,-20,  0,  0,  0,  0,-20,-40],
    [-30,  0, 12, 16, 16, 12,  0,-30],
    [-30,  5, 16, 20, 20, 16,  5,-30],
    [-30,  0, 16, 20, 20, 16,  0,-30],
    [-30,  5, 12, 16, 16, 12,  5,-30],
    [-40,-20,  0,  5,  5,  0,-20,-40],
    [-50,-40,-30,-30,-30,-30,-40,-50]
  ];

  const PST_BISHOP = [
    [-20,-10,-10,-10,-10,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  8, 12, 12,  8,  0,-10],
    [-10,  6,  6, 12, 12,  6,  6,-10],
    [-10,  0, 12, 12, 12, 12,  0,-10],
    [-10, 10, 10, 10, 10, 10, 10,-10],
    [-10,  6,  0,  0,  0,  0,  6,-10],
    [-20,-10,-10,-10,-10,-10,-10,-20]
  ];

  const PST_ROOK = [
    [ 0,  0,  0,  0,  0,  0,  0,  0],
    [ 6, 12, 12, 12, 12, 12, 12,  6],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [-5,  0,  0,  0,  0,  0,  0, -5],
    [ 0,  0,  0,  6,  6,  0,  0,  0]
  ];

  const PST_QUEEN = [
    [-20,-10,-10, -5, -5,-10,-10,-20],
    [-10,  0,  0,  0,  0,  0,  0,-10],
    [-10,  0,  5,  5,  5,  5,  0,-10],
    [ -5,  0,  5,  5,  5,  5,  0, -5],
    [  0,  0,  5,  5,  5,  5,  0, -5],
    [-10,  5,  5,  5,  5,  5,  0,-10],
    [-10,  0,  5,  0,  0,  0,  0,-10],
    [-20,-10,-10, -5, -5,-10,-10,-20]
  ];

  const PST_KING_MID = [
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-30,-40,-40,-50,-50,-40,-40,-30],
    [-20,-30,-30,-40,-40,-30,-30,-20],
    [-10,-20,-20,-20,-20,-20,-20,-10],
    [ 20, 20,  0,  0,  0,  0, 20, 20],
    [ 20, 30, 10,  0,  0, 10, 30, 20]
  ];

  const PST_KING_END = [
    [-50,-40,-30,-20,-20,-30,-40,-50],
    [-30,-20,-10,  0,  0,-10,-20,-30],
    [-30,-10, 20, 30, 30, 20,-10,-30],
    [-30,-10, 30, 40, 40, 30,-10,-30],
    [-30,-10, 30, 40, 40, 30,-10,-30],
    [-30,-10, 20, 30, 30, 20,-10,-30],
    [-30,-30,  0,  0,  0,  0,-30,-30],
    [-50,-30,-30,-30,-30,-30,-30,-50]
  ];

  function getPST(type, r, c, color, isEndgame) {
    const row = color === 'w' ? r : 7 - r;
    switch (type) {
      case 'p': return PST_PAWN[row][c];
      case 'n': return PST_KNIGHT[row][c];
      case 'b': return PST_BISHOP[row][c];
      case 'r': return PST_ROOK[row][c];
      case 'q': return PST_QUEEN[row][c];
      case 'k': return isEndgame ? PST_KING_END[row][c] : PST_KING_MID[row][c];
      default: return 0;
    }
  }

  /**
   * Static evaluation in centipawns from White's perspective (+ = White better).
   */
  function evaluateWhitePerspective(game) {
    let whiteNonPawn = 0;
    let blackNonPawn = 0;
    let whiteBishops = 0;
    let blackBishops = 0;
    const whitePawnsPerFile = [0, 0, 0, 0, 0, 0, 0, 0];
    const blackPawnsPerFile = [0, 0, 0, 0, 0, 0, 0, 0];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = game.board[r][c];
        if (!p) continue;
        if (p.type === 'p') {
          if (p.color === 'w') whitePawnsPerFile[c]++;
          else blackPawnsPerFile[c]++;
        } else if (p.type !== 'k') {
          const v = PIECE_VALUES[p.type];
          if (p.color === 'w') {
            whiteNonPawn += v;
            if (p.type === 'b') whiteBishops++;
          } else {
            blackNonPawn += v;
            if (p.type === 'b') blackBishops++;
          }
        }
      }
    }

    const isEndgame = (whiteNonPawn <= 1300 && blackNonPawn <= 1300);
    let score = 0;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = game.board[r][c];
        if (!p) continue;
        const val = (p.type === 'k' ? 0 : PIECE_VALUES[p.type]) + getPST(p.type, r, c, p.color, isEndgame);
        score += p.color === 'w' ? val : -val;
      }
    }

    // Bishop pair bonus
    if (whiteBishops >= 2) score += 30;
    if (blackBishops >= 2) score -= 30;

    // Doubled pawn penalty
    for (let c = 0; c < 8; c++) {
      if (whitePawnsPerFile[c] > 1) score -= (whitePawnsPerFile[c] - 1) * 14;
      if (blackPawnsPerFile[c] > 1) score += (blackPawnsPerFile[c] - 1) * 14;
    }

    // Center control bonus
    const centerSquares = [[3, 3], [3, 4], [4, 3], [4, 4]];
    for (const [r, c] of centerSquares) {
      const p = game.board[r][c];
      if (p && p.type === 'p') {
        score += p.color === 'w' ? 12 : -12;
      }
    }

    return score;
  }

  function evaluateSideToMove(game) {
    const wScore = evaluateWhitePerspective(game);
    return game.turn === 'w' ? wScore : -wScore;
  }

  function scoreMoveForOrdering(move, pvMove) {
    if (pvMove &&
        move.fromR === pvMove.fromR &&
        move.fromC === pvMove.fromC &&
        move.toR === pvMove.toR &&
        move.toC === pvMove.toC &&
        move.promotion === pvMove.promotion) {
      return 100000;
    }
    let s = 0;
    if (move.captured) {
      s += 10000 + PIECE_VALUES[move.captured] * 10 - PIECE_VALUES[move.piece];
    }
    if (move.promotion) {
      s += 8000 + PIECE_VALUES[move.promotion];
    }
    if (move.castling) {
      s += 400;
    }
    return s;
  }

  function orderMoves(moves, pvMove) {
    moves.sort((a, b) => scoreMoveForOrdering(b, pvMove) - scoreMoveForOrdering(a, pvMove));
    return moves;
  }

  function sameMove(a, b) {
    return a && b &&
      a.fromR === b.fromR &&
      a.fromC === b.fromC &&
      a.toR === b.toR &&
      a.toC === b.toC &&
      a.promotion === b.promotion;
  }

  function quiescence(game, alpha, beta, qDepth, deadline) {
    if (Date.now() > deadline) {
      return evaluateSideToMove(game);
    }

    const standPat = evaluateSideToMove(game);
    if (standPat >= beta) return beta;
    if (alpha < standPat) alpha = standPat;
    if (qDepth <= 0) return alpha;

    const legal = game.generateLegalMoves();
    const tactical = legal.filter(m => m.captured || m.promotion);
    orderMoves(tactical, null);

    for (const m of tactical) {
      game._applyRawMove(m);
      const score = -quiescence(game, -beta, -alpha, qDepth - 1, deadline);
      game._unapplyRawMove();

      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }

    return alpha;
  }

  function negamax(game, depth, alpha, beta, ply, deadline, pvOut) {
    if (Date.now() > deadline) {
      return { score: evaluateSideToMove(game), aborted: true };
    }

    if (depth <= 0) {
      return { score: quiescence(game, alpha, beta, 4, deadline), aborted: false };
    }

    const legal = game.generateLegalMoves();
    if (legal.length === 0) {
      if (game.isInCheck(game.turn)) {
        return { score: -MATE_SCORE + ply, aborted: false };
      }
      return { score: 0, aborted: false };
    }

    orderMoves(legal, pvOut && pvOut[0]);

    let bestScore = -INF;
    let bestLine = [];

    for (const m of legal) {
      game._applyRawMove(m);
      const childPv = [];
      const res = negamax(game, depth - 1, -beta, -alpha, ply + 1, deadline, childPv);
      game._unapplyRawMove();

      if (res.aborted) {
        return { score: bestScore > -INF ? bestScore : evaluateSideToMove(game), aborted: true };
      }

      const score = -res.score;
      if (score > bestScore) {
        bestScore = score;
        bestLine = [m, ...childPv];
      }
      if (score > alpha) {
        alpha = score;
      }
      if (alpha >= beta) {
        break;
      }
    }

    if (pvOut) {
      pvOut.length = 0;
      for (const pm of bestLine) pvOut.push(pm);
    }

    return { score: bestScore, aborted: false };
  }

  function scoreToMateIn(score) {
    if (Math.abs(score) > MATE_SCORE - 500) {
      const plies = MATE_SCORE - Math.abs(score);
      const moves = Math.ceil(plies / 2);
      return score > 0 ? moves : -moves;
    }
    return null;
  }

  /**
   * Evaluates top `numLines` root moves using iterative deepening.
   * Returned scores are from `game.turn`'s perspective (or White's if requested).
   */
  function evaluateMultiPV(game, options) {
    const opts = options || {};
    const maxDepth = opts.maxDepth || 3;
    const timeBudgetMs = opts.timeBudgetMs || 220;
    const numLines = opts.numLines || 3;

    const work = game.clone();
    const legal = work.generateLegalMoves();
    if (legal.length === 0) return [];

    const deadline = Date.now() + timeBudgetMs;
    const rootResults = new Map();

    for (const m of legal) {
      const key = `${m.fromR}${m.fromC}${m.toR}${m.toC}${m.promotion || ''}`;
      rootResults.set(key, {
        move: m,
        san: work.moveToSAN(m, legal),
        scoreCp: 0,
        mateIn: null,
        pv: [m]
      });
    }

    let orderedRoot = [...legal];

    for (let depth = 1; depth <= maxDepth; depth++) {
      if (Date.now() > deadline && depth > 1) break;

      const iterScores = [];
      let aborted = false;

      for (const m of orderedRoot) {
        if (Date.now() > deadline && depth > 1) {
          aborted = true;
          break;
        }
        work._applyRawMove(m);
        const childPv = [];
        const res = negamax(work, depth - 1, -INF, INF, 1, deadline, childPv);
        work._unapplyRawMove();

        if (res.aborted && depth > 1) {
          aborted = true;
          break;
        }

        const score = -res.score;
        const key = `${m.fromR}${m.fromC}${m.toR}${m.toC}${m.promotion || ''}`;
        const entry = rootResults.get(key);
        entry.scoreCp = score;
        entry.mateIn = scoreToMateIn(score);
        entry.pv = [m, ...childPv];
        iterScores.push({ move: m, score });
      }

      if (!aborted || depth === 1) {
        iterScores.sort((a, b) => b.score - a.score);
        orderedRoot = iterScores.map(x => x.move);
      }
    }

    const sorted = Array.from(rootResults.values()).sort((a, b) => b.scoreCp - a.scoreCp);
    return sorted.slice(0, numLines);
  }

  function getBotMove(game, difficulty) {
    const level = difficulty || 'club';
    let maxDepth = 3;
    let timeBudgetMs = 220;
    let numLines = 1;

    if (level === 'beginner') {
      maxDepth = 2;
      timeBudgetMs = 100;
      numLines = 3;
    } else if (level === 'strong') {
      maxDepth = 4;
      timeBudgetMs = 360;
      numLines = 1;
    }

    const lines = evaluateMultiPV(game, { maxDepth, timeBudgetMs, numLines });
    if (lines.length === 0) return null;

    if (level === 'beginner' && lines.length > 1) {
      // Pick randomly among top moves that aren't huge blunders
      const best = lines[0].scoreCp;
      const pool = lines.filter(l => best - l.scoreCp <= 120);
      const chosen = pool[Math.floor(Math.random() * pool.length)];
      return chosen.move;
    }

    return lines[0].move;
  }

  function toWhitePerspective(scoreCp, turn) {
    return turn === 'w' ? scoreCp : -scoreCp;
  }

  global.ChessEngine = {
    evaluateWhitePerspective,
    evaluateSideToMove,
    evaluateMultiPV,
    getBotMove,
    toWhitePerspective,
    sameMove
  };
})(window);
