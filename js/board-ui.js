/**
 * Interactive SVG Chessboard UI with arrows, highlights, and promotion picker.
 * Exposes window.BoardUI.
 */
(function (global) {
  'use strict';

  const FILES = 'abcdefgh';

  function createPieceSVG(color, type) {
    const fill = color === 'w' ? '#ffffff' : '#1e293b';
    const stroke = color === 'w' ? '#1e293b' : '#f8fafc';
    const detail = color === 'w' ? '#1e293b' : '#cbd5e1';

    const shapes = {
      p: `<circle cx="22.5" cy="14" r="5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>
          <path d="M16 32c1.5-5 3.5-8 6.5-8s5 3 6.5 8H16z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
          <rect x="12" y="33" width="21" height="4" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,

      r: `<path d="M12 10h4v4h3v-4h6v4h3v-4h4v7l-3 3v12l3 3v3H12v-3l3-3V20l-3-3v-7z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
          <line x1="15" y1="20" x2="30" y2="20" stroke="${detail}" stroke-width="1.5"/>
          <line x1="15" y1="32" x2="30" y2="32" stroke="${detail}" stroke-width="1.5"/>`,

      n: `<path d="M14 36h18v-3l-2-2c0-6-1-12-4-16l3-4-4-2-3 2c-5 0-9 4-10 9l5 2-2 4 4 1c0 3-2 5-5 6v3z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
          <circle cx="19" cy="17" r="1.4" fill="${detail}"/>`,

      b: `<path d="M22.5 8a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
          <path d="M16 31c-2-4-1-10 6.5-17 7.5 7 8.5 13 6.5 17H16z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
          <line x1="20" y1="20" x2="25" y2="25" stroke="${detail}" stroke-width="1.8" stroke-linecap="round"/>
          <line x1="25" y1="20" x2="20" y2="25" stroke="${detail}" stroke-width="1.8" stroke-linecap="round"/>
          <rect x="12" y="33" width="21" height="4" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,

      q: `<circle cx="9" cy="14" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <circle cx="16" cy="10" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <circle cx="22.5" cy="9" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <circle cx="29" cy="10" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <circle cx="36" cy="14" r="2.2" fill="${fill}" stroke="${stroke}" stroke-width="1.5"/>
          <path d="M10 17l5 15h15l5-15-7 7-5.5-11-5.5 11-7-7z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
          <rect x="12" y="33" width="21" height="4" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`,

      k: `<line x1="22.5" y1="6" x2="22.5" y2="14" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round"/>
          <line x1="18.5" y1="9.5" x2="26.5" y2="9.5" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round"/>
          <path d="M14 32c-3-4-3-11 2-15 3-2 6.5 1 6.5 4 0-3 3.5-6 6.5-4 5 4 5 11 2 15H14z" fill="${fill}" stroke="${stroke}" stroke-width="2" stroke-linejoin="round"/>
          <rect x="12" y="33" width="21" height="4" rx="1.5" fill="${fill}" stroke="${stroke}" stroke-width="2"/>`
    };

    return `<svg class="piece-svg" viewBox="0 0 45 45" aria-hidden="true">${shapes[type] || ''}</svg>`;
  }

  class ChessBoardUI {
    constructor(containerEl, onMoveAttempt) {
      this.container = containerEl;
      this.onMoveAttempt = onMoveAttempt;
      this.orientation = 'w';
      this.locked = false;
      this.selected = null;
      this.legalMovesFromSelected = [];
      this.lastMove = null;
      this.mistakeSquare = null;
      this.highlightSquares = [];
      this.dangerSquares = [];
      this.attackedSquares = [];
      this.arrows = [];
      this.editMode = false;
      this.onEditSquareClick = null;
      this.onEditPieceDrop = null;
      this.game = null;
    }

    setEditMode(enabled, callbacks) {
      this.editMode = Boolean(enabled);
      this.onEditSquareClick = (callbacks && callbacks.onSquareClick) || null;
      this.onEditPieceDrop = (callbacks && callbacks.onPieceDrop) || null;
      if (this.editMode) {
        this.clearSelection();
        this.arrows = [];
        this.highlightSquares = [];
        this.dangerSquares = [];
        this.attackedSquares = [];
        this.mistakeSquare = null;
      }
    }

    setOrientation(color) {
      this.orientation = color === 'b' ? 'b' : 'w';
    }

    flip() {
      this.orientation = this.orientation === 'w' ? 'b' : 'w';
    }

    setLocked(locked) {
      this.locked = locked;
      if (locked) {
        this.selected = null;
        this.legalMovesFromSelected = [];
      }
    }

    setArrows(arrows) {
      this.arrows = arrows || [];
    }

    setMistakeSquare(sq) {
      this.mistakeSquare = sq || null;
    }

    setHighlightSquares(squares) {
      this.highlightSquares = squares || [];
    }

    setDangerSquares(squares) {
      this.dangerSquares = squares || [];
    }

    setAttackedSquares(squares) {
      this.attackedSquares = squares || [];
    }

    setLastMove(move) {
      this.lastMove = move || null;
    }

    clearSelection() {
      this.selected = null;
      this.legalMovesFromSelected = [];
    }

    render(game) {
      this.game = game;
      this.container.innerHTML = '';
      this.container.classList.toggle('edit-mode', this.editMode);

      const kingInCheck = !this.editMode && typeof game.isInCheck === 'function' && game.isInCheck(game.turn)
        ? game.findKing(game.turn)
        : null;

      for (let vr = 0; vr < 8; vr++) {
        for (let vc = 0; vc < 8; vc++) {
          const r = this.orientation === 'w' ? vr : 7 - vr;
          const c = this.orientation === 'w' ? vc : 7 - vc;

          const sq = document.createElement('div');
          const isLight = (r + c) % 2 === 0;
          sq.className = `square ${isLight ? 'light' : 'dark'}`;
          sq.dataset.r = String(r);
          sq.dataset.c = String(c);

          if (this.lastMove &&
              ((this.lastMove.fromR === r && this.lastMove.fromC === c) ||
               (this.lastMove.toR === r && this.lastMove.toC === c))) {
            sq.classList.add('last-move');
          }

          if (this.selected && this.selected.r === r && this.selected.c === c) {
            sq.classList.add('selected');
          }

          if (this.mistakeSquare && this.mistakeSquare.r === r && this.mistakeSquare.c === c) {
            sq.classList.add('mistake-sq');
          }

          if (this.highlightSquares.some(h => h.r === r && h.c === c)) {
            sq.classList.add('glossary-highlight');
          }

          if (this.dangerSquares.some(d => d.r === r && d.c === c)) {
            sq.classList.add('danger-sq');
          } else if (this.attackedSquares.some(a => a.r === r && a.c === c)) {
            sq.classList.add('attacked-sq');
          }

          if (kingInCheck && kingInCheck.r === r && kingInCheck.c === c) {
            sq.classList.add('in-check');
          }

          // Coordinates on edges
          if (vc === 0) {
            const rankLbl = document.createElement('span');
            rankLbl.className = 'coord-rank';
            rankLbl.textContent = String(8 - r);
            sq.appendChild(rankLbl);
          }
          if (vr === 7) {
            const fileLbl = document.createElement('span');
            fileLbl.className = 'coord-file';
            fileLbl.textContent = FILES[c];
            sq.appendChild(fileLbl);
          }

          // Legal move indicators
          const targetMove = this.legalMovesFromSelected.find(m => m.toR === r && m.toC === c);
          if (targetMove) {
            const indicator = document.createElement('div');
            indicator.className = targetMove.captured ? 'legal-ring' : 'legal-dot';
            sq.appendChild(indicator);
          }

          // Piece
          const piece = game.board[r][c];
          if (piece) {
            sq.insertAdjacentHTML('beforeend', createPieceSVG(piece.color, piece.type));
          }

          if (this.editMode) {
            if (piece) {
              sq.classList.add('has-piece');
              sq.draggable = true;
              sq.addEventListener('dragstart', (e) => {
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', `${r},${c}`);
              });
            }
            sq.addEventListener('dragover', (e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              sq.classList.add('drag-over');
            });
            sq.addEventListener('dragleave', () => {
              sq.classList.remove('drag-over');
            });
            sq.addEventListener('drop', (e) => {
              e.preventDefault();
              sq.classList.remove('drag-over');
              const raw = e.dataTransfer.getData('text/plain');
              const [fr, fc] = raw.split(',').map(Number);
              if (!Number.isNaN(fr) && !Number.isNaN(fc) && this.onEditPieceDrop) {
                this.onEditPieceDrop(fr, fc, r, c);
              }
            });
            sq.addEventListener('click', () => {
              if (this.onEditSquareClick) this.onEditSquareClick(r, c);
            });
          } else {
            sq.addEventListener('click', () => this._handleSquareClick(r, c));
          }
          this.container.appendChild(sq);
        }
      }

      this._renderArrows();
    }

    _handleSquareClick(r, c) {
      if (this.locked || !this.game) return;

      // If clicking a legal target of the currently selected piece
      if (this.selected) {
        const matchingMoves = this.legalMovesFromSelected.filter(m => m.toR === r && m.toC === c);
        if (matchingMoves.length > 0) {
          this.selected = null;
          this.legalMovesFromSelected = [];
          this.onMoveAttempt(matchingMoves);
          return;
        }
      }

      // Otherwise select own piece on this square
      const piece = this.game.board[r][c];
      if (piece && piece.color === this.game.turn) {
        if (this.selected && this.selected.r === r && this.selected.c === c) {
          this.clearSelection();
        } else {
          this.selected = { r, c };
          const allLegal = this.game.generateLegalMoves();
          this.legalMovesFromSelected = allLegal.filter(m => m.fromR === r && m.fromC === c);
        }
        this.render(this.game);
      } else {
        if (this.selected) {
          this.clearSelection();
          this.render(this.game);
        }
      }
    }

    _squareCenter(sq) {
      const vc = this.orientation === 'w' ? sq.c : 7 - sq.c;
      const vr = this.orientation === 'w' ? sq.r : 7 - sq.r;
      return {
        x: vc * 12.5 + 6.25,
        y: vr * 12.5 + 6.25
      };
    }

    _renderArrows() {
      if (!this.arrows || this.arrows.length === 0) return;

      const colorMap = {
        red: 'rgba(239, 68, 68, 0.88)',
        amber: 'rgba(245, 158, 11, 0.88)',
        green: 'rgba(16, 185, 129, 0.9)'
      };

      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('class', 'arrow-layer');
      svg.setAttribute('viewBox', '0 0 100 100');

      const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
      for (const [key, rgba] of Object.entries(colorMap)) {
        const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
        marker.setAttribute('id', `arrowhead-${key}`);
        marker.setAttribute('markerWidth', '4');
        marker.setAttribute('markerHeight', '4');
        marker.setAttribute('refX', '2.6');
        marker.setAttribute('refY', '2');
        marker.setAttribute('orient', 'auto');

        const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        poly.setAttribute('points', '0 0, 4 2, 0 4');
        poly.setAttribute('fill', rgba);
        marker.appendChild(poly);
        defs.appendChild(marker);
      }
      svg.appendChild(defs);

      for (const arr of this.arrows) {
        const from = this._squareCenter(arr.from);
        const to = this._squareCenter(arr.to);
        const dx = to.x - from.x;
        const dy = to.y - from.y;
        const len = Math.hypot(dx, dy) || 1;

        // Shorten slightly so arrowhead sits cleanly on the target square
        const endX = to.x - (dx / len) * 2.2;
        const endY = to.y - (dy / len) * 2.2;
        const startX = from.x + (dx / len) * 1.4;
        const startY = from.y + (dy / len) * 1.4;

        const cKey = colorMap[arr.color] ? arr.color : 'amber';
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', String(startX));
        line.setAttribute('y1', String(startY));
        line.setAttribute('x2', String(endX));
        line.setAttribute('y2', String(endY));
        line.setAttribute('stroke', colorMap[cKey]);
        line.setAttribute('stroke-width', '1.9');
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('marker-end', `url(#arrowhead-${cKey})`);
        svg.appendChild(line);
      }

      this.container.appendChild(svg);
    }
  }

  global.BoardUI = {
    ChessBoardUI,
    createPieceSVG
  };
})(window);
