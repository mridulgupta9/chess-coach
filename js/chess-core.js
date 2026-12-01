/**
 * Complete legal chess rules engine and position utilities.
 * Exposes window.ChessCore.
 */
(function (global) {
  'use strict';

  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const PIECE_VALUES = {
    p: 100,
    n: 320,
    b: 330,
    r: 500,
    q: 900,
    k: 20000
  };

  const PIECE_NAMES = {
    p: 'pawn',
    n: 'knight',
    b: 'bishop',
    r: 'rook',
    q: 'queen',
    k: 'king'
  };

  const FILES = 'abcdefgh';

  const KNIGHT_OFFSETS = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1]
  ];

  const KING_OFFSETS = [
    [-1, -1], [-1, 0], [-1, 1],
    [0, -1],           [0, 1],
    [1, -1],  [1, 0],  [1, 1]
  ];

  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const QUEEN_DIRS = BISHOP_DIRS.concat(ROOK_DIRS);

  function inBounds(r, c) {
    return r >= 0 && r < 8 && c >= 0 && c < 8;
  }

  function squareToAlgebraic(r, c) {
    return FILES[c] + (8 - r);
  }

  function algebraicToSquare(alg) {
    if (!alg || alg.length < 2) return null;
    const c = FILES.indexOf(alg[0]);
    const r = 8 - parseInt(alg[1], 10);
    if (!inBounds(r, c)) return null;
    return { r, c };
  }

  function oppositeColor(color) {
    return color === 'w' ? 'b' : 'w';
  }

  class ChessGame {
    constructor(fen) {
      this.loadFEN(fen || START_FEN);
    }

    loadFEN(fen) {
      const parts = fen.trim().split(/\s+/);
      const rows = parts[0].split('/');
      if (rows.length !== 8) {
        throw new Error('Invalid FEN board: ' + fen);
      }

      this.board = Array.from({ length: 8 }, () => Array(8).fill(null));
      for (let r = 0; r < 8; r++) {
        let c = 0;
        for (const ch of rows[r]) {
          if (ch >= '1' && ch <= '8') {
            c += parseInt(ch, 10);
          } else {
            const color = ch === ch.toUpperCase() ? 'w' : 'b';
            const type = ch.toLowerCase();
            this.board[r][c] = { color, type };
            c++;
          }
        }
      }

      this.turn = parts[1] === 'b' ? 'b' : 'w';
      const castling = parts[2] || '-';
      this.castling = {
        wK: castling.includes('K'),
        wQ: castling.includes('Q'),
        bK: castling.includes('k'),
        bQ: castling.includes('q')
      };

      this.epSquare = parts[3] && parts[3] !== '-' ? algebraicToSquare(parts[3]) : null;
      this.halfmoveClock = parseInt(parts[4] || '0', 10) || 0;
      this.fullmoveNumber = parseInt(parts[5] || '1', 10) || 1;
      this.history = [];
      this.positionCounts = new Map();
      this._recordPosition();
    }

    _positionKey() {
      let key = '';
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          key += p ? (p.color === 'w' ? p.type.toUpperCase() : p.type) : '.';
        }
      }
      key += '|' + this.turn + '|';
      key += (this.castling.wK ? 'K' : '') +
             (this.castling.wQ ? 'Q' : '') +
             (this.castling.bK ? 'k' : '') +
             (this.castling.bQ ? 'q' : '');
      key += '|' + (this.epSquare ? squareToAlgebraic(this.epSquare.r, this.epSquare.c) : '-');
      return key;
    }

    _recordPosition() {
      const k = this._positionKey();
      this.positionCounts.set(k, (this.positionCounts.get(k) || 0) + 1);
      return k;
    }

    toFEN() {
      const rows = [];
      for (let r = 0; r < 8; r++) {
        let rowStr = '';
        let empty = 0;
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (!p) {
            empty++;
          } else {
            if (empty > 0) {
              rowStr += empty;
              empty = 0;
            }
            rowStr += p.color === 'w' ? p.type.toUpperCase() : p.type;
          }
        }
        if (empty > 0) rowStr += empty;
        rows.push(rowStr);
      }

      let castling = '';
      if (this.castling.wK) castling += 'K';
      if (this.castling.wQ) castling += 'Q';
      if (this.castling.bK) castling += 'k';
      if (this.castling.bQ) castling += 'q';
      if (!castling) castling = '-';

      const ep = this.epSquare ? squareToAlgebraic(this.epSquare.r, this.epSquare.c) : '-';
      return `${rows.join('/')} ${this.turn} ${castling} ${ep} ${this.halfmoveClock} ${this.fullmoveNumber}`;
    }

    clone() {
      const copy = new ChessGame(this.toFEN());
      copy.history = this.history.map(h => ({ ...h }));
      copy.positionCounts = new Map(this.positionCounts);
      return copy;
    }

    findKing(color) {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (p && p.color === color && p.type === 'k') {
            return { r, c };
          }
        }
      }
      return null;
    }

    getAttackers(tr, tc, byColor) {
      const attackers = [];

      // Pawns
      const pawnDir = byColor === 'w' ? 1 : -1; // pawn at tr + pawnDir attacks tr
      for (const dc of [-1, 1]) {
        const pr = tr + pawnDir;
        const pc = tc + dc;
        if (inBounds(pr, pc)) {
          const p = this.board[pr][pc];
          if (p && p.color === byColor && p.type === 'p') {
            attackers.push({ r: pr, c: pc, piece: p });
          }
        }
      }

      // Knights
      for (const [dr, dc] of KNIGHT_OFFSETS) {
        const nr = tr + dr;
        const nc = tc + dc;
        if (inBounds(nr, nc)) {
          const p = this.board[nr][nc];
          if (p && p.color === byColor && p.type === 'n') {
            attackers.push({ r: nr, c: nc, piece: p });
          }
        }
      }

      // Kings
      for (const [dr, dc] of KING_OFFSETS) {
        const kr = tr + dr;
        const kc = tc + dc;
        if (inBounds(kr, kc)) {
          const p = this.board[kr][kc];
          if (p && p.color === byColor && p.type === 'k') {
            attackers.push({ r: kr, c: kc, piece: p });
          }
        }
      }

      // Diagonals (Bishop / Queen)
      for (const [dr, dc] of BISHOP_DIRS) {
        let r = tr + dr;
        let c = tc + dc;
        while (inBounds(r, c)) {
          const p = this.board[r][c];
          if (p) {
            if (p.color === byColor && (p.type === 'b' || p.type === 'q')) {
              attackers.push({ r, c, piece: p });
            }
            break;
          }
          r += dr;
          c += dc;
        }
      }

      // Orthogonals (Rook / Queen)
      for (const [dr, dc] of ROOK_DIRS) {
        let r = tr + dr;
        let c = tc + dc;
        while (inBounds(r, c)) {
          const p = this.board[r][c];
          if (p) {
            if (p.color === byColor && (p.type === 'r' || p.type === 'q')) {
              attackers.push({ r, c, piece: p });
            }
            break;
          }
          r += dr;
          c += dc;
        }
      }

      return attackers;
    }

    getDefenders(r, c, color) {
      return this.getAttackers(r, c, color);
    }

    isSquareAttacked(r, c, byColor) {
      // Pawns
      const pawnDir = byColor === 'w' ? 1 : -1;
      for (const dc of [-1, 1]) {
        const pr = r + pawnDir;
        const pc = c + dc;
        if (inBounds(pr, pc)) {
          const p = this.board[pr][pc];
          if (p && p.color === byColor && p.type === 'p') return true;
        }
      }

      // Knights
      for (const [dr, dc] of KNIGHT_OFFSETS) {
        const nr = r + dr;
        const nc = c + dc;
        if (inBounds(nr, nc)) {
          const p = this.board[nr][nc];
          if (p && p.color === byColor && p.type === 'n') return true;
        }
      }

      // Kings
      for (const [dr, dc] of KING_OFFSETS) {
        const kr = r + dr;
        const kc = c + dc;
        if (inBounds(kr, kc)) {
          const p = this.board[kr][kc];
          if (p && p.color === byColor && p.type === 'k') return true;
        }
      }

      // Diagonals
      for (const [dr, dc] of BISHOP_DIRS) {
        let sr = r + dr;
        let sc = c + dc;
        while (inBounds(sr, sc)) {
          const p = this.board[sr][sc];
          if (p) {
            if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true;
            break;
          }
          sr += dr;
          sc += dc;
        }
      }

      // Orthogonals
      for (const [dr, dc] of ROOK_DIRS) {
        let sr = r + dr;
        let sc = c + dc;
        while (inBounds(sr, sc)) {
          const p = this.board[sr][sc];
          if (p) {
            if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true;
            break;
          }
          sr += dr;
          sc += dc;
        }
      }

      return false;
    }

    isInCheck(color) {
      const king = this.findKing(color || this.turn);
      if (!king) return false;
      return this.isSquareAttacked(king.r, king.c, oppositeColor(color || this.turn));
    }

    _generatePseudoLegalMoves() {
      const moves = [];
      const color = this.turn;
      const enemy = oppositeColor(color);

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (!p || p.color !== color) continue;

          if (p.type === 'p') {
            const dir = color === 'w' ? -1 : 1;
            const startRank = color === 'w' ? 6 : 1;
            const promoRank = color === 'w' ? 0 : 7;

            // Forward 1
            const r1 = r + dir;
            if (inBounds(r1, c) && !this.board[r1][c]) {
              if (r1 === promoRank) {
                for (const promo of ['q', 'r', 'b', 'n']) {
                  moves.push({ fromR: r, fromC: c, toR: r1, toC: c, piece: 'p', promotion: promo });
                }
              } else {
                moves.push({ fromR: r, fromC: c, toR: r1, toC: c, piece: 'p' });
                // Forward 2
                const r2 = r + dir * 2;
                if (r === startRank && !this.board[r2][c]) {
                  moves.push({ fromR: r, fromC: c, toR: r2, toC: c, piece: 'p', doublePawn: true });
                }
              }
            }

            // Captures + En Passant
            for (const dc of [-1, 1]) {
              const tc = c + dc;
              if (!inBounds(r1, tc)) continue;
              const target = this.board[r1][tc];
              if (target && target.color === enemy) {
                if (r1 === promoRank) {
                  for (const promo of ['q', 'r', 'b', 'n']) {
                    moves.push({
                      fromR: r, fromC: c, toR: r1, toC: tc,
                      piece: 'p', captured: target.type, promotion: promo
                    });
                  }
                } else {
                  moves.push({
                    fromR: r, fromC: c, toR: r1, toC: tc,
                    piece: 'p', captured: target.type
                  });
                }
              } else if (this.epSquare && this.epSquare.r === r1 && this.epSquare.c === tc) {
                moves.push({
                  fromR: r, fromC: c, toR: r1, toC: tc,
                  piece: 'p', captured: 'p', enPassant: true
                });
              }
            }
          } else if (p.type === 'n') {
            for (const [dr, dc] of KNIGHT_OFFSETS) {
              const nr = r + dr;
              const nc = c + dc;
              if (!inBounds(nr, nc)) continue;
              const target = this.board[nr][nc];
              if (!target) {
                moves.push({ fromR: r, fromC: c, toR: nr, toC: nc, piece: 'n' });
              } else if (target.color === enemy) {
                moves.push({ fromR: r, fromC: c, toR: nr, toC: nc, piece: 'n', captured: target.type });
              }
            }
          } else if (p.type === 'b' || p.type === 'r' || p.type === 'q') {
            const dirs = p.type === 'b' ? BISHOP_DIRS : p.type === 'r' ? ROOK_DIRS : QUEEN_DIRS;
            for (const [dr, dc] of dirs) {
              let sr = r + dr;
              let sc = c + dc;
              while (inBounds(sr, sc)) {
                const target = this.board[sr][sc];
                if (!target) {
                  moves.push({ fromR: r, fromC: c, toR: sr, toC: sc, piece: p.type });
                } else {
                  if (target.color === enemy) {
                    moves.push({ fromR: r, fromC: c, toR: sr, toC: sc, piece: p.type, captured: target.type });
                  }
                  break;
                }
                sr += dr;
                sc += dc;
              }
            }
          } else if (p.type === 'k') {
            for (const [dr, dc] of KING_OFFSETS) {
              const kr = r + dr;
              const kc = c + dc;
              if (!inBounds(kr, kc)) continue;
              const target = this.board[kr][kc];
              if (!target) {
                moves.push({ fromR: r, fromC: c, toR: kr, toC: kc, piece: 'k' });
              } else if (target.color === enemy) {
                moves.push({ fromR: r, fromC: c, toR: kr, toC: kc, piece: 'k', captured: target.type });
              }
            }

            // Castling
            const homeRank = color === 'w' ? 7 : 0;
            if (r === homeRank && c === 4 && !this.isSquareAttacked(homeRank, 4, enemy)) {
              const canK = color === 'w' ? this.castling.wK : this.castling.bK;
              const canQ = color === 'w' ? this.castling.wQ : this.castling.bQ;

              if (canK &&
                  !this.board[homeRank][5] &&
                  !this.board[homeRank][6] &&
                  this.board[homeRank][7] &&
                  this.board[homeRank][7].color === color &&
                  this.board[homeRank][7].type === 'r' &&
                  !this.isSquareAttacked(homeRank, 5, enemy) &&
                  !this.isSquareAttacked(homeRank, 6, enemy)) {
                moves.push({ fromR: homeRank, fromC: 4, toR: homeRank, toC: 6, piece: 'k', castling: 'K' });
              }

              if (canQ &&
                  !this.board[homeRank][3] &&
                  !this.board[homeRank][2] &&
                  !this.board[homeRank][1] &&
                  this.board[homeRank][0] &&
                  this.board[homeRank][0].color === color &&
                  this.board[homeRank][0].type === 'r' &&
                  !this.isSquareAttacked(homeRank, 3, enemy) &&
                  !this.isSquareAttacked(homeRank, 2, enemy)) {
                moves.push({ fromR: homeRank, fromC: 4, toR: homeRank, toC: 2, piece: 'k', castling: 'Q' });
              }
            }
          }
        }
      }

      return moves;
    }

    generateLegalMoves() {
      const pseudo = this._generatePseudoLegalMoves();
      const legal = [];
      const mover = this.turn;

      for (const m of pseudo) {
        this._applyRawMove(m);
        if (!this.isInCheck(mover)) {
          legal.push(m);
        }
        this._unapplyRawMove();
      }

      return legal;
    }

    _applyRawMove(move) {
      const color = this.turn;
      const pieceObj = this.board[move.fromR][move.fromC];
      const capturedObj = move.enPassant
        ? this.board[move.fromR][move.toC]
        : this.board[move.toR][move.toC];

      const record = {
        move,
        capturedObj,
        prevCastling: { ...this.castling },
        prevEp: this.epSquare ? { ...this.epSquare } : null,
        prevHalfmove: this.halfmoveClock,
        prevFullmove: this.fullmoveNumber,
        prevTurn: this.turn,
        posKey: null
      };

      // Move piece
      this.board[move.fromR][move.fromC] = null;
      if (move.enPassant) {
        this.board[move.fromR][move.toC] = null;
      }

      this.board[move.toR][move.toC] = move.promotion
        ? { color, type: move.promotion }
        : pieceObj;

      // Castling rook move
      if (move.castling === 'K') {
        this.board[move.toR][5] = this.board[move.toR][7];
        this.board[move.toR][7] = null;
      } else if (move.castling === 'Q') {
        this.board[move.toR][3] = this.board[move.toR][0];
        this.board[move.toR][0] = null;
      }

      // Update castling rights
      if (pieceObj.type === 'k') {
        if (color === 'w') {
          this.castling.wK = false;
          this.castling.wQ = false;
        } else {
          this.castling.bK = false;
          this.castling.bQ = false;
        }
      }
      if (move.fromR === 7 && move.fromC === 0) this.castling.wQ = false;
      if (move.fromR === 7 && move.fromC === 7) this.castling.wK = false;
      if (move.fromR === 0 && move.fromC === 0) this.castling.bQ = false;
      if (move.fromR === 0 && move.fromC === 7) this.castling.bK = false;
      if (move.toR === 7 && move.toC === 0) this.castling.wQ = false;
      if (move.toR === 7 && move.toC === 7) this.castling.wK = false;
      if (move.toR === 0 && move.toC === 0) this.castling.bQ = false;
      if (move.toR === 0 && move.toC === 7) this.castling.bK = false;

      // En passant square
      if (move.doublePawn) {
        this.epSquare = { r: (move.fromR + move.toR) / 2, c: move.fromC };
      } else {
        this.epSquare = null;
      }

      // Halfmove & fullmove
      if (pieceObj.type === 'p' || capturedObj) {
        this.halfmoveClock = 0;
      } else {
        this.halfmoveClock++;
      }
      if (color === 'b') {
        this.fullmoveNumber++;
      }

      this.turn = oppositeColor(color);
      this.history.push(record);
    }

    _unapplyRawMove() {
      const record = this.history.pop();
      if (!record) return null;

      if (record.posKey) {
        const cnt = this.positionCounts.get(record.posKey) || 0;
        if (cnt <= 1) this.positionCounts.delete(record.posKey);
        else this.positionCounts.set(record.posKey, cnt - 1);
      }

      const m = record.move;
      const prevColor = record.prevTurn;

      this.turn = prevColor;
      this.castling = record.prevCastling;
      this.epSquare = record.prevEp;
      this.halfmoveClock = record.prevHalfmove;
      this.fullmoveNumber = record.prevFullmove;

      const movedPiece = m.promotion
        ? { color: prevColor, type: 'p' }
        : this.board[m.toR][m.toC];

      this.board[m.fromR][m.fromC] = movedPiece;
      this.board[m.toR][m.toC] = null;

      if (m.enPassant) {
        this.board[m.fromR][m.toC] = record.capturedObj;
      } else if (record.capturedObj) {
        this.board[m.toR][m.toC] = record.capturedObj;
      }

      if (m.castling === 'K') {
        this.board[m.toR][7] = this.board[m.toR][5];
        this.board[m.toR][5] = null;
      } else if (m.castling === 'Q') {
        this.board[m.toR][0] = this.board[m.toR][3];
        this.board[m.toR][3] = null;
      }

      return m;
    }

    makeMove(move) {
      this._applyRawMove(move);
      const lastRec = this.history[this.history.length - 1];
      lastRec.posKey = this._recordPosition();
      return lastRec;
    }

    undoMove() {
      return this._unapplyRawMove();
    }

    moveToSAN(move, allLegalMoves) {
      if (move.castling === 'K') return this._appendCheckSuffix(move, 'O-O');
      if (move.castling === 'Q') return this._appendCheckSuffix(move, 'O-O-O');

      const legal = allLegalMoves || this.generateLegalMoves();
      const dest = squareToAlgebraic(move.toR, move.toC);
      let san = '';

      if (move.piece === 'p') {
        if (move.captured) {
          san += FILES[move.fromC] + 'x';
        }
        san += dest;
        if (move.promotion) {
          san += '=' + move.promotion.toUpperCase();
        }
      } else {
        san += move.piece.toUpperCase();
        const others = legal.filter(m =>
          m !== move &&
          m.piece === move.piece &&
          m.toR === move.toR &&
          m.toC === move.toC &&
          (m.fromR !== move.fromR || m.fromC !== move.fromC)
        );
        if (others.length > 0) {
          const sameFile = others.some(m => m.fromC === move.fromC);
          const sameRank = others.some(m => m.fromR === move.fromR);
          if (!sameFile) san += FILES[move.fromC];
          else if (!sameRank) san += (8 - move.fromR);
          else san += FILES[move.fromC] + (8 - move.fromR);
        }
        if (move.captured) san += 'x';
        san += dest;
      }

      return this._appendCheckSuffix(move, san);
    }

    _appendCheckSuffix(move, san) {
      this._applyRawMove(move);
      const inCheck = this.isInCheck(this.turn);
      let suffix = '';
      if (inCheck) {
        const replies = this.generateLegalMoves();
        suffix = replies.length === 0 ? '#' : '+';
      }
      this._unapplyRawMove();
      return san + suffix;
    }

    isInsufficientMaterial() {
      const pieces = [];
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.board[r][c];
          if (p && p.type !== 'k') {
            pieces.push({ ...p, r, c });
          }
        }
      }
      if (pieces.length === 0) return true;
      if (pieces.length === 1 && (pieces[0].type === 'n' || pieces[0].type === 'b')) return true;
      if (pieces.length === 2 && pieces[0].type === 'b' && pieces[1].type === 'b') {
        const sq1 = (pieces[0].r + pieces[0].c) % 2;
        const sq2 = (pieces[1].r + pieces[1].c) % 2;
        if (sq1 === sq2) return true;
      }
      return false;
    }

    getGameStatus() {
      const legal = this.generateLegalMoves();
      if (legal.length === 0) {
        if (this.isInCheck(this.turn)) {
          return {
            over: true,
            result: 'checkmate',
            winner: oppositeColor(this.turn),
            reason: `${this.turn === 'w' ? 'Black' : 'White'} wins by checkmate`
          };
        }
        return { over: true, result: 'stalemate', winner: null, reason: 'Draw by stalemate' };
      }

      if (this.halfmoveClock >= 100) {
        return { over: true, result: 'draw', winner: null, reason: 'Draw by 50-move rule' };
      }

      const key = this._positionKey();
      if ((this.positionCounts.get(key) || 0) >= 3) {
        return { over: true, result: 'draw', winner: null, reason: 'Draw by threefold repetition' };
      }

      if (this.isInsufficientMaterial()) {
        return { over: true, result: 'draw', winner: null, reason: 'Draw by insufficient material' };
      }

      return { over: false, result: null, winner: null, reason: null };
    }
  }

  global.ChessCore = {
    START_FEN,
    PIECE_VALUES,
    PIECE_NAMES,
    ChessGame,
    inBounds,
    squareToAlgebraic,
    algebraicToSquare,
    oppositeColor
  };
})(window);
