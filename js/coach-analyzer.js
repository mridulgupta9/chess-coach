/**
 * Tactical & strategic chess coach analyzer.
 * Combines MultiPV engine lines with concrete board motif detection.
 * Exposes window.CoachAnalyzer.
 */
(function (global) {
  'use strict';

  const {
    PIECE_VALUES,
    PIECE_NAMES,
    squareToAlgebraic,
    oppositeColor
  } = global.ChessCore;

  const {
    evaluateMultiPV: fallbackMultiPV,
    toWhitePerspective,
    sameMove
  } = global.ChessEngine;

  async function runMultiPV(game, opts) {
    if (global.StockfishClient && global.StockfishClient.isReady()) {
      return global.StockfishClient.evaluateMultiPV(game, opts);
    }
    return fallbackMultiPV(game, {
      maxDepth: 3,
      timeBudgetMs: (opts && opts.movetimeMs) || 220,
      numLines: (opts && opts.numLines) || 3
    });
  }

  /**
   * Lichess-calibrated logistic win probability (0..100 integer) from a side's centipawn/mate score.
   */
  function cpToWinProb(cp, mateIn) {
    if (mateIn !== null && mateIn !== undefined) {
      return mateIn > 0 ? 100 : 0;
    }
    const clamped = Math.max(-2000, Math.min(2000, cp || 0));
    const prob = 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamped)) - 1);
    return Math.round(Math.max(0, Math.min(100, prob)));
  }

  function formatEvalFromWhite(whiteCp, mateInWhite) {
    if (mateInWhite !== null && mateInWhite !== undefined) {
      return mateInWhite > 0 ? `#${mateInWhite}` : `-#${Math.abs(mateInWhite)}`;
    }
    const pawns = (whiteCp / 100).toFixed(1);
    return whiteCp > 0 ? `+${pawns}` : `${pawns}`;
  }

  function pieceLabel(type) {
    return PIECE_NAMES[type] || 'piece';
  }

  function findHangingPieces(game, color) {
    const enemy = oppositeColor(color);
    const hanging = [];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = game.board[r][c];
        if (!p || p.color !== color || p.type === 'k') continue;

        const attackers = game.getAttackers(r, c, enemy);
        if (attackers.length === 0) continue;

        const defenders = game.getDefenders(r, c, color);
        const minAttackerVal = Math.min(...attackers.map(a => PIECE_VALUES[a.piece.type]));
        const val = PIECE_VALUES[p.type];

        if (defenders.length === 0) {
          hanging.push({ r, c, type: p.type, value: val, reason: 'undefended', sq: squareToAlgebraic(r, c) });
        } else if (minAttackerVal < val) {
          hanging.push({ r, c, type: p.type, value: val, reason: 'attacked_by_lesser', sq: squareToAlgebraic(r, c) });
        } else if (attackers.length > defenders.length) {
          hanging.push({ r, c, type: p.type, value: val, reason: 'outnumbered', sq: squareToAlgebraic(r, c) });
        }
      }
    }

    hanging.sort((a, b) => b.value - a.value);
    return hanging;
  }

  function detectForkOnMove(gameAfterUser, oppMove, userColor) {
    const sim = gameAfterUser.clone();
    sim.makeMove(oppMove);

    const movedSquare = { r: oppMove.toR, c: oppMove.toC };
    const oppPiece = sim.board[movedSquare.r][movedSquare.c];
    if (!oppPiece) return null;

    // Find all user pieces >= knight (or undefended pawns) attacked by the moved piece
    const targets = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = sim.board[r][c];
        if (!p || p.color !== userColor) continue;
        const attackers = sim.getAttackers(r, c, oppositeColor(userColor));
        const isHitByMoved = attackers.some(a => a.r === movedSquare.r && a.c === movedSquare.c);
        if (!isHitByMoved) continue;

        const isValuable = p.type === 'k' || p.type === 'q' || p.type === 'r' ||
          ((p.type === 'b' || p.type === 'n') && sim.getDefenders(r, c, userColor).length === 0);
        if (isValuable) {
          targets.push({ r, c, type: p.type, sq: squareToAlgebraic(r, c) });
        }
      }
    }

    if (targets.length >= 2) {
      return {
        attackerType: oppPiece.type,
        attackerSq: squareToAlgebraic(movedSquare.r, movedSquare.c),
        targets
      };
    }
    return null;
  }

  function capPieceLabel(type) {
    const name = pieceLabel(type);
    return name[0].toUpperCase() + name.slice(1);
  }

  function describeMovePlainEnglish(gameBeforeMove, move, san) {
    const moverColorName = gameBeforeMove.turn === 'w' ? 'White' : 'Black';
    const oppColorName = gameBeforeMove.turn === 'w' ? 'Black' : 'White';
    const fromAlg = squareToAlgebraic(move.fromR, move.fromC);
    const toAlg = squareToAlgebraic(move.toR, move.toC);
    const moverName = capPieceLabel(move.piece);

    let text = '';
    if (move.castling === 'K') {
      text = `${moverColorName} castles kingside to tuck the King into safety.`;
    } else if (move.castling === 'Q') {
      text = `${moverColorName} castles queenside to protect the King and activate the Rook.`;
    } else {
      const verb = move.piece === 'p' ? 'advances' : 'moves';
      text = `${moverColorName}'s ${moverName} ${verb} from ${fromAlg} to ${toAlg}`;
      if (move.captured) {
        const capName = capPieceLabel(move.captured);
        text += `, capturing ${oppColorName}'s ${capName}`;
      }
      if (move.promotion) {
        text += ` and promotes to a ${capPieceLabel(move.promotion)}`;
      }
      if (san.endsWith('#')) {
        text += ' — Checkmate!';
      } else if (san.endsWith('+')) {
        text += ', giving Check!';
      } else {
        text += '.';
      }
    }
    return text;
  }

  function buildPvSteps(startGame, pvMoves, maxSteps) {
    const sim = startGame.clone();
    const steps = [];
    const limit = Math.min(pvMoves.length, maxSteps || 4);

    for (let i = 0; i < limit; i++) {
      const m = pvMoves[i];
      const legal = sim.generateLegalMoves();
      const matching = legal.find(lm => sameMove(lm, m));
      if (!matching) break;
      const san = sim.moveToSAN(matching, legal);
      const narration = describeMovePlainEnglish(sim, matching, san);
      sim.makeMove(matching);
      steps.push({
        from: { r: matching.fromR, c: matching.fromC },
        to: { r: matching.toR, c: matching.toC },
        san,
        narration,
        fenAfter: sim.toFEN()
      });
    }
    return steps;
  }

  function describeStrategy(gameAfterUser, line, index, userColor) {
    const oppMove = line.move;
    const oppColor = oppositeColor(userColor);
    const toAlg = squareToAlgebraic(oppMove.toR, oppMove.toC);
    const fromAlg = squareToAlgebraic(oppMove.fromR, oppMove.fromC);
    const moverName = pieceLabel(oppMove.piece);

    const pvSteps = buildPvSteps(gameAfterUser, line.pv, 4);
    const lineText = pvSteps.map(s => s.san).join(' ');

    // Determine tactical/strategic theme
    let title = `Plan ${index + 1}: ${line.san}`;
    let explanation = `Play ${line.san} (${fromAlg} → ${toAlg}) to seize the initiative.`;

    const fork = detectForkOnMove(gameAfterUser, oppMove, userColor);

    if (line.mateIn !== null && line.mateIn > 0) {
      title = `Deliver Checkmate (${line.san})`;
      explanation = `Opponent forces checkmate in ${line.mateIn} move${line.mateIn > 1 ? 's' : ''} starting with ${line.san}.`;
    } else if (fork) {
      const targetDesc = fork.targets.slice(0, 2).map(t => `${pieceLabel(t.type)} on ${t.sq}`).join(' and ');
      title = `Double Attack / Fork (${line.san})`;
      explanation = `The ${pieceLabel(fork.attackerType)} jumps to ${fork.attackerSq}, attacking both your ${targetDesc}.`;
    } else if (oppMove.captured) {
      const capName = pieceLabel(oppMove.captured);
      const defenders = gameAfterUser.getDefenders(oppMove.toR, oppMove.toC, userColor);
      if (defenders.length === 0) {
        title = `Win Free ${capName[0].toUpperCase() + capName.slice(1)} (${line.san})`;
        explanation = `Your ${capName} on ${toAlg} is completely undefended, so opponent captures it for free with ${line.san}.`;
      } else {
        title = `Win Material on ${toAlg} (${line.san})`;
        explanation = `Opponent captures your ${capName} on ${toAlg} with a favorable trade or follow-up.`;
      }
    } else {
      // Positional / check / threat
      const sim = gameAfterUser.clone();
      sim.makeMove(oppMove);
      if (sim.isInCheck(userColor)) {
        title = `Forcing Check (${line.san})`;
        explanation = `Opponent gives check with the ${moverName} on ${toAlg}, disrupting your coordination.`;
      } else if (oppMove.toR >= 2 && oppMove.toR <= 5 && oppMove.toC >= 2 && oppMove.toC <= 5) {
        title = `Control the Center (${line.san})`;
        explanation = `Opponent places the ${moverName} actively on ${toAlg} to dominate central squares.`;
      } else if (oppMove.castling) {
        title = `King Safety & Rook Activation (${line.san})`;
        explanation = `Opponent castles to safeguard the king and bring a rook into play.`;
      } else {
        title = `Active Counterplay (${line.san})`;
        explanation = `Opponent plays ${line.san}, improving piece activity and increasing pressure.`;
      }
    }

    const whiteCp = toWhitePerspective(line.scoreCp, oppColor);
    const whiteMate = line.mateIn !== null ? (oppColor === 'w' ? line.mateIn : -line.mateIn) : null;

    const arrows = [];
    if (pvSteps[0]) {
      arrows.push({
        from: pvSteps[0].from,
        to: pvSteps[0].to,
        color: index === 0 ? 'red' : 'amber'
      });
    }
    if (pvSteps[1]) {
      arrows.push({
        from: pvSteps[1].from,
        to: pvSteps[1].to,
        color: 'amber'
      });
    }

    return {
      id: `strat-${index}`,
      title,
      explanation,
      lineText,
      evalText: formatEvalFromWhite(whiteCp, whiteMate),
      pvSteps,
      arrows
    };
  }

  function buildWhyBad(beforeGame, userMove, afterGame, beforeBest, oppBest, evalDropCp, userColor) {
    const destAlg = squareToAlgebraic(userMove.toR, userMove.toC);
    const movedName = pieceLabel(userMove.piece);
    const oppReply = oppBest.move;
    const oppReplyDest = squareToAlgebraic(oppReply.toR, oppReply.toC);

    // 1. Allows forced mate
    if (oppBest.mateIn !== null && oppBest.mateIn > 0) {
      return `This move walks into a forced checkmate in ${oppBest.mateIn} (starting with ${oppBest.san}).`;
    }

    // 2. Moved piece was placed on an unsafe square and gets captured immediately
    if (oppReply.captured && oppReply.toR === userMove.toR && oppReply.toC === userMove.toC) {
      const defenders = afterGame.getDefenders(userMove.toR, userMove.toC, userColor);
      if (defenders.length === 0) {
        return `Your ${movedName} moved to ${destAlg} where it is completely undefended — opponent can capture it immediately with ${oppBest.san}.`;
      }
      return `Moving your ${movedName} to ${destAlg} loses material because opponent can take it favorably with ${oppBest.san}.`;
    }

    // 3. Opponent's best reply forks 2+ valuable pieces
    const fork = detectForkOnMove(afterGame, oppReply, userColor);
    if (fork) {
      const tNames = fork.targets.slice(0, 2).map(t => `${pieceLabel(t.type)} (${t.sq})`).join(' and ');
      return `This leaves your pieces vulnerable to a fork: ${oppBest.san} attacks both your ${tNames} at once.`;
    }

    // 4. Left another piece hanging
    const hangingAfter = findHangingPieces(afterGame, userColor);
    if (oppReply.captured) {
      const capName = pieceLabel(oppReply.captured);
      return `This overlooks your ${capName} on ${oppReplyDest}, allowing opponent to capture it with ${oppBest.san}.`;
    }
    if (hangingAfter.length > 0 && hangingAfter[0].value >= 300) {
      const h = hangingAfter[0];
      return `Your ${pieceLabel(h.type)} on ${squareToAlgebraic(h.r, h.c)} is left ${h.reason === 'undefended' ? 'undefended' : 'under attack by a lesser piece'}, giving opponent strong tactical targets.`;
    }

    // 5. Missed a winning tactic / much stronger move
    if (beforeBest && beforeBest.move.captured && !sameMove(beforeBest.move, userMove)) {
      const bestCapSq = squareToAlgebraic(beforeBest.move.toR, beforeBest.move.toC);
      return `You missed a much stronger tactical opportunity (${beforeBest.san} on ${bestCapSq}), losing about ${(evalDropCp / 100).toFixed(1)} pawns of advantage.`;
    }

    // 6. General positional / king safety drop
    return `This weakens your position by ${(evalDropCp / 100).toFixed(1)} pawns, letting opponent seize the initiative with ${oppBest.san}.`;
  }

  async function analyzeUserMove(beforeGame, userMove, afterGame, thresholdPct) {
    const userColor = beforeGame.turn;
    const oppColor = oppositeColor(userColor);
    const thresh = thresholdPct || 12;

    // Evaluate position before user's move (from user's perspective)
    const beforeLines = await runMultiPV(beforeGame, {
      depth: 11,
      movetimeMs: 380,
      numLines: 2
    });

    // Evaluate position after user's move (from opponent's perspective)
    const afterLines = await runMultiPV(afterGame, {
      depth: 11,
      movetimeMs: 420,
      numLines: 3
    });

    if (afterLines.length === 0) {
      const winAfter = userColor === 'w' ? 100 : 0;
      return {
        isMistake: false,
        canAskWhy: false,
        severity: 'good',
        evalDropCp: 0,
        winProbBefore: 50,
        winProbAfter: 100,
        winProbDrop: 0,
        winProbWhiteAfter: winAfter,
        evalAfterWhiteCp: userColor === 'w' ? 50000 : -50000,
        mateAfterWhite: null,
        evalText: formatEvalFromWhite(userColor === 'w' ? 50000 : -50000, null),
        whyBad: null,
        strategies: [],
        betterIdea: null
      };
    }

    const beforeBest = beforeLines[0] || null;
    const bestBeforeUserCp = beforeBest ? beforeBest.scoreCp : 0;
    const bestBeforeUserMate = beforeBest ? beforeBest.mateIn : null;

    const bestAfterOpp = afterLines[0];
    const bestAfterUserCp = -bestAfterOpp.scoreCp;
    const bestAfterUserMate = bestAfterOpp.mateIn !== null ? -bestAfterOpp.mateIn : null;
    const evalDropCp = Math.max(0, bestBeforeUserCp - bestAfterUserCp);

    const winProbBefore = cpToWinProb(bestBeforeUserCp, bestBeforeUserMate);
    const winProbAfter = cpToWinProb(bestAfterUserCp, bestAfterUserMate);
    const winProbDrop = Math.max(0, winProbBefore - winProbAfter);

    const evalAfterWhiteCp = toWhitePerspective(bestAfterOpp.scoreCp, oppColor);
    const mateAfterWhite = bestAfterOpp.mateIn !== null
      ? (oppColor === 'w' ? bestAfterOpp.mateIn : -bestAfterOpp.mateIn)
      : null;
    const winProbWhiteAfter = cpToWinProb(evalAfterWhiteCp, mateAfterWhite);

    // Never flag the engine's own #1 move
    const playedBestMove = beforeBest && sameMove(beforeBest.move, userMove);
    const wasAlreadyGettingMated = bestBeforeUserMate !== null && bestBeforeUserMate < 0;
    const allowsMate = !playedBestMove && !wasAlreadyGettingMated && bestAfterOpp.mateIn !== null && bestAfterOpp.mateIn > 0;

    const isMistake = !playedBestMove && (allowsMate || winProbDrop >= thresh);
    const canAskWhy = !playedBestMove && !isMistake && winProbDrop >= 4;

    if (!isMistake && !canAskWhy) {
      return {
        isMistake: false,
        canAskWhy: false,
        severity: winProbDrop <= 1 ? 'great' : 'good',
        evalDropCp,
        winProbBefore,
        winProbAfter,
        winProbDrop,
        winProbWhiteAfter,
        evalAfterWhiteCp,
        mateAfterWhite,
        evalText: formatEvalFromWhite(evalAfterWhiteCp, mateAfterWhite),
        whyBad: null,
        strategies: [],
        betterIdea: null
      };
    }

    const severity = isMistake
      ? ((allowsMate || winProbDrop >= 20) ? 'blunder' : 'mistake')
      : 'dip';
    const whyBad = buildWhyBad(beforeGame, userMove, afterGame, beforeBest, bestAfterOpp, evalDropCp, userColor);

    const strategies = afterLines.map((line, idx) =>
      describeStrategy(afterGame, line, idx, userColor)
    );

    let betterIdea = null;
    if (beforeBest && !sameMove(beforeBest.move, userMove)) {
      const bm = beforeBest.move;
      betterIdea = {
        move: bm,
        san: beforeBest.san,
        reason: bm.captured
          ? `Captures the ${pieceLabel(bm.captured)} on ${squareToAlgebraic(bm.toR, bm.toC)} and keeps control.`
          : `Develops/positions your ${pieceLabel(bm.piece)} actively to ${squareToAlgebraic(bm.toR, bm.toC)}.`,
        arrow: {
          from: { r: bm.fromR, c: bm.fromC },
          to: { r: bm.toR, c: bm.toC },
          color: 'green'
        }
      };
    }

    return {
      isMistake,
      canAskWhy,
      severity,
      evalDropCp,
      winProbBefore,
      winProbAfter,
      winProbDrop,
      winProbWhiteAfter,
      evalAfterWhiteCp,
      mateAfterWhite,
      evalText: formatEvalFromWhite(evalAfterWhiteCp, mateAfterWhite),
      whyBad,
      strategies,
      betterIdea
    };
  }

  /**
   * Surfaces 2-3 concrete opponent plans from the current board.
   * If it's currently the user's turn, simulates what opponent would do if given a free move.
   */
  async function analyzeOpponentPlans(currentGame, userColor) {
    const oppColor = oppositeColor(userColor);
    const probe = currentGame.clone();
    if (probe.turn !== oppColor) {
      probe.turn = oppColor;
      probe.epSquare = null;
    }

    const lines = await runMultiPV(probe, {
      depth: 10,
      movetimeMs: 360,
      numLines: 3
    });

    return {
      baseFen: probe.toFEN(),
      strategies: lines.map((line, idx) => describeStrategy(probe, line, idx, userColor))
    };
  }

  function findThreatenedPieces(game, color) {
    const enemy = oppositeColor(color);
    const danger = findHangingPieces(game, color);
    const dangerKeys = new Set(danger.map(d => `${d.r},${d.c}`));
    const attacked = [];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        if (dangerKeys.has(`${r},${c}`)) continue;
        const p = game.board[r][c];
        if (!p || p.color !== color || p.type === 'k') continue;
        if (game.getAttackers(r, c, enemy).length > 0) {
          attacked.push({ r, c, type: p.type, sq: squareToAlgebraic(r, c) });
        }
      }
    }

    return { danger, attacked };
  }

  async function suggestBestMove(game, userColor) {
    const lines = await runMultiPV(game, {
      depth: 11,
      movetimeMs: 400,
      numLines: 1
    });
    if (lines.length === 0) return null;

    const top = lines[0];
    const m = top.move;
    const narration = describeMovePlainEnglish(game, m, top.san);
    const toAlg = squareToAlgebraic(m.toR, m.toC);
    const homeRank = userColor === 'w' ? 7 : 0;

    let whyGood = `Improves your piece activity and keeps the initiative.`;
    if (top.mateIn !== null && top.mateIn > 0) {
      whyGood = `Forces checkmate in ${top.mateIn} move${top.mateIn > 1 ? 's' : ''}!`;
    } else if (m.captured) {
      const defenders = game.getDefenders(m.toR, m.toC, oppositeColor(userColor));
      whyGood = defenders.length === 0
        ? `Wins a completely undefended ${pieceLabel(m.captured)} on ${toAlg}.`
        : `Captures the ${pieceLabel(m.captured)} on ${toAlg} in a favorable trade.`;
    } else if (m.castling) {
      whyGood = `Castling tucks your King into safety and brings your Rook into play.`;
    } else if (top.san.endsWith('+')) {
      whyGood = `Gives check, forcing the opponent to react and defend.`;
    } else if ((m.piece === 'n' || m.piece === 'b') && m.fromR === homeRank) {
      whyGood = `Good development: brings your ${pieceLabel(m.piece)} off the back rank toward active squares.`;
    } else if (m.toR >= 2 && m.toR <= 5 && m.toC >= 2 && m.toC <= 5) {
      whyGood = `Helps control the center from ${toAlg}, giving your pieces more room.`;
    }

    const whiteCp = toWhitePerspective(top.scoreCp, game.turn);
    const whiteMate = top.mateIn !== null ? (game.turn === 'w' ? top.mateIn : -top.mateIn) : null;

    return {
      move: m,
      san: top.san,
      narration,
      whyGood,
      arrow: {
        from: { r: m.fromR, c: m.fromC },
        to: { r: m.toR, c: m.toC },
        color: 'green'
      },
      evalText: formatEvalFromWhite(whiteCp, whiteMate)
    };
  }

  function diagnosePassiveDrift(game, userColor) {
    const homeRank = userColor === 'w' ? 7 : 0;
    const tips = [];

    // 1. Check uncastled king
    const king = game.findKing(userColor);
    const hasCastleRight = userColor === 'w'
      ? (game.castling.wK || game.castling.wQ)
      : (game.castling.bK || game.castling.bQ);
    if (king && king.r === homeRank && king.c === 4 && hasCastleRight) {
      tips.push('your King is still uncastled in the center');
    }

    // 2. Check undeveloped minor pieces
    let undevelopedMinors = 0;
    for (const c of [1, 2, 5, 6]) {
      const p = game.board[homeRank][c];
      if (p && p.color === userColor && (p.type === 'n' || p.type === 'b')) {
        undevelopedMinors++;
      }
    }
    if (undevelopedMinors >= 2) {
      tips.push(`${undevelopedMinors} minor pieces are still waiting on the back rank`);
    }

    // 3. Check center pawns
    const centerCoords = [[3, 3], [3, 4], [4, 3], [4, 4]];
    const hasCenterPawn = centerCoords.some(([r, c]) => {
      const p = game.board[r][c];
      return p && p.color === userColor && p.type === 'p';
    });
    if (!hasCenterPawn) {
      tips.push('you have no pawns contesting the center');
    }

    if (tips.length === 0) {
      return 'Your moves were safe, but too passive—look for active threats, piece trades, or ways to control the center.';
    }
    return `No single blunder happened, but ${tips.join(' and ')}. Try making more active moves!`;
  }

  global.CoachAnalyzer = {
    analyzeUserMove,
    analyzeOpponentPlans,
    findThreatenedPieces,
    suggestBestMove,
    diagnosePassiveDrift,
    cpToWinProb,
    formatEvalFromWhite
  };
})(window);
