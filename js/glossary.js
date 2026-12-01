/**
 * Beginner-friendly Chess Glossary with inline term linkification and board highlights.
 * Exposes window.ChessGlossary.
 */
(function (global) {
  'use strict';

  const TERMS = [
    {
      id: 'control-center',
      term: 'Control the Center',
      aliases: ['control the center', 'central squares', 'dominate central squares', 'center'],
      shortDef: 'Placing pawns or pieces on (or aiming at) the four middle squares: d4, e4, d5, and e5.',
      whyItMatters: 'Pieces in the center can reach both sides of the board quickly, giving you more options and space than your opponent.',
      highlightSquares: [
        { r: 3, c: 3 }, { r: 3, c: 4 },
        { r: 4, c: 3 }, { r: 4, c: 4 }
      ]
    },
    {
      id: 'fork',
      term: 'Fork (Double Attack)',
      aliases: ['double attack', 'fork'],
      shortDef: 'A single move where one piece attacks two or more enemy pieces at the same time.',
      whyItMatters: 'Your opponent can only save one piece per turn, so you are almost guaranteed to win material on the next move.'
    },
    {
      id: 'pin',
      term: 'Pin',
      aliases: ['pin', 'pinned'],
      shortDef: 'Attacking an enemy piece that cannot move because a more valuable piece (like the King or Queen) sits behind it.',
      whyItMatters: 'A pinned piece is frozen in place, making it an easy target to pile up attackers against.'
    },
    {
      id: 'hanging-piece',
      term: 'Undefended (Hanging Piece)',
      aliases: ['completely undefended', 'undefended', 'hanging piece', 'hanging'],
      shortDef: 'A piece that has zero friendly pieces protecting it, or is attacked by a less valuable piece.',
      whyItMatters: 'Undefended pieces can be captured for free. Always check if a piece is protected before moving away from it!'
    },
    {
      id: 'checkmate',
      term: 'Checkmate',
      aliases: ['forced checkmate', 'checkmate'],
      shortDef: 'The King is under attack (in check) and has no legal move to escape, block, or capture the attacker.',
      whyItMatters: 'Checkmate ends the game immediately, no matter how many pieces either side has left.'
    },
    {
      id: 'stalemate',
      term: 'Stalemate (Draw)',
      aliases: ['draw by stalemate', 'stalemate'],
      shortDef: "When it is a player's turn, their King is NOT in check, yet they have zero legal moves anywhere on the board.",
      whyItMatters: 'Stalemate immediately ends the game in a tie—even if the other side is way ahead. When winning, keep giving checks or leave the enemy King a square until you deliver checkmate!'
    },
    {
      id: 'back-rank-mate',
      term: 'Back-Rank Mate',
      aliases: ['back-rank mate', 'back rank'],
      shortDef: 'A checkmate delivered on the 1st or 8th rank when a King is trapped behind its own unmoved pawns.',
      whyItMatters: 'Moving one pawn in front of your castled King (creating "luft" or breathing room) prevents sudden back-rank mates.',
      highlightSquares: [
        { r: 0, c: 0 }, { r: 0, c: 1 }, { r: 0, c: 2 }, { r: 0, c: 3 }, { r: 0, c: 4 }, { r: 0, c: 5 }, { r: 0, c: 6 }, { r: 0, c: 7 },
        { r: 7, c: 0 }, { r: 7, c: 1 }, { r: 7, c: 2 }, { r: 7, c: 3 }, { r: 7, c: 4 }, { r: 7, c: 5 }, { r: 7, c: 6 }, { r: 7, c: 7 }
      ]
    },
    {
      id: 'castling',
      term: 'Castling',
      aliases: ['castling', 'castles', 'castle'],
      shortDef: 'A special move where your King moves two squares toward a Rook and the Rook hops over to the other side.',
      whyItMatters: 'It tucks your King safely into the corner behind pawns and brings your Rook into the game in a single move.'
    },
    {
      id: 'development',
      term: 'Development',
      aliases: ['development', 'develops', 'develop'],
      shortDef: 'Moving Knights and Bishops off their starting squares into active positions early in the game.',
      whyItMatters: 'You need your army out on the field before launching attacks. Moving the same piece twice early wastes time.'
    },
    {
      id: 'discovered-attack',
      term: 'Discovered Attack',
      aliases: ['discovered attack'],
      shortDef: 'Moving one piece out of the way to uncover an attack from a Queen, Rook, or Bishop sitting behind it.',
      whyItMatters: 'It creates two threats in one move—the piece that moved AND the piece that was uncovered.'
    },
    {
      id: 'passed-pawn',
      term: 'Passed Pawn',
      aliases: ['passed pawn'],
      shortDef: 'A pawn with no enemy pawns in front of it on its own file or adjacent files.',
      whyItMatters: 'Nothing can stop it except pieces! Pushing a passed pawn toward the last rank to promote into a Queen is a top endgame plan.'
    },
    {
      id: 'initiative',
      term: 'Initiative & Tempo',
      aliases: ['seize the initiative', 'initiative', 'tempo'],
      shortDef: 'Being the player making threats and forcing your opponent to react and defend.',
      whyItMatters: 'While your opponent is busy defending, you get to improve your pieces and steer the game.'
    },
    {
      id: 'evaluation',
      term: 'Evaluation (Eval)',
      aliases: ['evaluation', 'eval'],
      shortDef: 'A score measured in pawns showing who is ahead. +1.0 means White is ahead by about one pawn; -1.0 means Black is ahead.',
      whyItMatters: 'Big swings in the evaluation bar tell you when a move missed a tactic or left something undefended.'
    },
    {
      id: 'skewer',
      term: 'Skewer',
      aliases: ['skewer'],
      shortDef: 'Attacking a high-value piece (like a King or Queen) so that when it moves out of the way, you capture the piece behind it.',
      whyItMatters: 'It is the reverse of a pin—the valuable piece is in front and forced to flee.'
    }
  ];

  const TERM_MAP = new Map(TERMS.map(t => [t.id, t]));

  // Build flat alias list sorted longest-first so "forced checkmate" matches before "checkmate"
  const ALIAS_ENTRIES = [];
  for (const t of TERMS) {
    for (const alias of t.aliases) {
      ALIAS_ENTRIES.push({ alias, termId: t.id });
    }
  }
  ALIAS_ENTRIES.sort((a, b) => b.alias.length - a.alias.length);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeRegex(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  /**
   * Escapes plain text and wraps the first occurrence of each matching glossary term
   * in a clickable .glossary-chip button.
   */
  function linkifyText(plainText) {
    if (!plainText) return '';
    const safe = escapeHtml(plainText);
    const usedTermIds = new Set();
    const placeholders = [];

    let working = safe;
    for (const entry of ALIAS_ENTRIES) {
      if (usedTermIds.has(entry.termId)) continue;
      const re = new RegExp(`\\b(${escapeRegex(entry.alias)})\\b`, 'i');
      const match = re.exec(working);
      if (match) {
        usedTermIds.add(entry.termId);
        const token = `@@GLOSSARY_${placeholders.length}@@`;
        placeholders.push(
          `<button type="button" class="glossary-chip" data-term-id="${entry.termId}" title="Tap to learn what this means">${match[1]}</button>`
        );
        working = working.slice(0, match.index) + token + working.slice(match.index + match[0].length);
      }
    }

    for (let i = 0; i < placeholders.length; i++) {
      working = working.replace(`@@GLOSSARY_${i}@@`, placeholders[i]);
    }

    return working;
  }

  function getTerm(id) {
    return TERM_MAP.get(id) || null;
  }

  function getAllTerms() {
    return TERMS;
  }

  global.ChessGlossary = {
    linkifyText,
    getTerm,
    getAllTerms
  };
})(window);
