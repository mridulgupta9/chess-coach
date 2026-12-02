/**
 * Main Chess Coach v2 application controller.
 * Manages game state, coaching loop, step-by-step narrated playback,
 * interactive glossary, Threat Vision, and reset-to-retry.
 */
(function (global) {
  'use strict';

  const { START_FEN, ChessGame, squareToAlgebraic, oppositeColor } = global.ChessCore;
  const { evaluateMultiPV, getBotMove: fallbackBotMove, toWhitePerspective } = global.ChessEngine;
  const {
    analyzeUserMove,
    analyzeOpponentPlans,
    findThreatenedPieces,
    suggestBestMove,
    diagnosePassiveDrift,
    explainOpponentMove,
    cpToWinProb,
    formatEvalFromWhite
  } = global.CoachAnalyzer;
  const { linkifyText, getTerm, getAllTerms } = global.ChessGlossary;
  const { ChessBoardUI, createPieceSVG } = global.BoardUI;

  const SCENARIOS = {
    standard: {
      name: 'Standard Game',
      fen: START_FEN,
      userColor: 'w',
      intro: 'Play normally! If you make a mistake or blunder, the coach will pause, explain why, show opponent plans, and let you reset and retry.'
    },
    hanging: {
      name: 'Hanging Piece Trap',
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      userColor: 'w',
      intro: 'Beginner Drill: Look closely at e4 and e5. What happens if you play a careless move or capture an undefended pawn? Try a move or toggle Threat Vision!'
    },
    scholars: {
      name: "Scholar's Mate Defense",
      fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3',
      userColor: 'b',
      intro: "Beginner Drill: White is threatening Qxf7# (Scholar's Mate)! Try a careless move like Nf6 to see the coach catch the mate threat, then Reset & Try Again."
    },
    backrank: {
      name: 'Back-Rank Mate Danger',
      fen: '3r2k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
      userColor: 'w',
      intro: 'Beginner Drill: Both Kings are on the back rank behind pawns! Watch out for back-rank mate threats—can you punish Black or create breathing room?'
    },
    castle: {
      name: 'Castle to Safety',
      fen: 'r1bqk2r/pppp1ppp/2n2n2/2b1p3/2B1P3/5N2/PPPP1PPP/RNBQK2R w KQkq - 4 4',
      userColor: 'w',
      intro: 'Beginner Drill: Your King is still in the center while both sides have developed pieces. Castling kingside tucks your King to safety and activates your Rook.'
    },
    fork: {
      name: 'Knight Fork Alert',
      fen: 'r1bqkbnr/ppp2ppp/3p4/4p3/1n2P3/2N2N2/PPPP1PPP/R1BQKB1R w KQkq - 2 5',
      userColor: 'w',
      intro: 'Intermediate Drill: Black\'s Knight on b4 is eyeing c2 (a fork on your King and Rook!). Defend against the threat or click Opponent\'s Plans to see it.'
    },
    pin: {
      name: 'Pin & Win',
      fen: 'r2qk2r/ppp2ppp/2np1n2/2b1p1B1/2B1P3/2NP1N2/PPP2PPP/R2QK2R b KQkq - 1 6',
      userColor: 'b',
      intro: 'Intermediate Drill: White\'s Bishop on g5 is pinning your Knight on f6 to your Queen! Be careful not to move the pinned Knight or weaken f6.'
    },
    discovered: {
      name: 'Discovered Attack',
      fen: 'r1bqk2r/ppp2ppp/2n5/3np3/2B5/5N2/PPPP1PPP/RNBQK2R w KQkq - 0 6',
      userColor: 'w',
      intro: 'Intermediate Drill: Look at how pieces line up along diagonals and files. Look for strong tactical moves or check Opponent\'s Plans.'
    },
    passedpawn: {
      name: 'Passed Pawn Race',
      fen: '8/5pk1/6p1/P6p/8/8/5PPP/6K1 w - - 0 1',
      userColor: 'w',
      intro: 'Advanced Drill: Your a5 pawn is a passed pawn—no Black pawns can block it! Push it toward promotion before Black\'s King can catch up.'
    },
    kingside: {
      name: 'King-Side Attack',
      fen: 'r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N1P/PPP2PP1/R1BQ1RK1 w - - 0 7',
      userColor: 'w',
      intro: 'Advanced Drill: Both Kings have castled. Plan a coordinated attack or defend your King-side carefully.'
    }
  };

  // App States: IDLE, ANALYZING, COACHING, PLAYBACK, BOT_THINKING, GAME_OVER
  const state = {
    mode: 'IDLE',
    userColor: 'w',
    thresholdPct: 12,
    botDifficulty: 'club',
    scenarioKey: 'standard',
    game: new ChessGame(START_FEN),
    initialFen: START_FEN,
    moveStack: [],
    sanHistory: [],
    preMistakeSnapshot: null,
    postMistakeFen: null,
    coachingResult: null,
    activeStrategyIdx: null,
    showHint: false,
    threatVision: false,
    suggestedMove: null,
    userEvalHistory: [],
    lastDriftAlertLen: -99,
    lastUserWinProb: 50,
    askWhySnapshot: null,
    playbackTimer: null,
    playbackSteps: [],
    playbackBaseFen: null,
    playbackIdx: 0, // 0 = base position, 1..N = after step N
    opponentPlansMode: false,
    setupBoard: null,
    setupTurn: 'w',
    setupUserColor: 'w',
    preSetupSnapshot: null,
    pickerTarget: null
  };

  // DOM Elements
  const els = {
    board: document.getElementById('chessboard'),
    evalFill: document.getElementById('eval-fill'),
    evalLabel: document.getElementById('eval-label'),
    turnDot: document.getElementById('turn-dot'),
    turnText: document.getElementById('turn-text'),
    winProbValue: document.getElementById('win-prob-value'),
    winProbDelta: document.getElementById('win-prob-delta'),
    engineBadge: document.getElementById('engine-badge'),
    threatStatus: document.getElementById('threat-status'),
    historyStrip: document.getElementById('history-strip'),
    coachBadge: document.getElementById('coach-badge'),
    coachBody: document.getElementById('coach-body'),
    playbackBanner: document.getElementById('playback-banner'),
    playbackText: document.getElementById('playback-text'),
    playbackNarration: document.getElementById('playback-narration'),
    btnPrevStep: document.getElementById('btn-prev-step'),
    btnNextStep: document.getElementById('btn-next-step'),
    btnAutoplayPlan: document.getElementById('btn-autoplay-plan'),
    playbackSpeed: document.getElementById('playback-speed'),
    btnStopPlan: document.getElementById('btn-stop-plan'),
    sideSelect: document.getElementById('side-select'),
    thresholdSelect: document.getElementById('threshold-select'),
    botSelect: document.getElementById('bot-select'),
    scenarioSelect: document.getElementById('scenario-select'),
    btnSetupBoard: document.getElementById('btn-setup-board'),
    btnAISettings: document.getElementById('btn-ai-settings'),
    btnGlossary: document.getElementById('btn-glossary'),
    btnNewGame: document.getElementById('btn-new-game'),
    btnUndo: document.getElementById('btn-undo'),
    btnOppPlans: document.getElementById('btn-opp-plans'),
    btnSuggestMove: document.getElementById('btn-suggest-move'),
    btnThreatVision: document.getElementById('btn-threat-vision'),
    btnFlip: document.getElementById('btn-flip'),
    promoModal: document.getElementById('promo-modal'),
    promoChoices: document.getElementById('promo-choices'),
    glossaryModal: document.getElementById('glossary-modal'),
    glossaryModalTitle: document.getElementById('glossary-modal-title'),
    glossaryModalBody: document.getElementById('glossary-modal-body'),
    btnCloseGlossary: document.getElementById('btn-close-glossary'),
    editorPickerModal: document.getElementById('editor-picker-modal'),
    editorPickerTitle: document.getElementById('editor-picker-title'),
    editorPickerWhite: document.getElementById('editor-picker-white'),
    editorPickerBlack: document.getElementById('editor-picker-black'),
    btnPickerErase: document.getElementById('btn-picker-erase'),
    btnPickerCancel: document.getElementById('btn-picker-cancel'),
    aiModal: document.getElementById('ai-modal'),
    btnCloseAI: document.getElementById('btn-close-ai'),
    aiEnableToggle: document.getElementById('ai-enable-toggle'),
    aiKeyInput: document.getElementById('ai-key-input'),
    aiModelSelect: document.getElementById('ai-model-select'),
    aiTestStatus: document.getElementById('ai-test-status'),
    btnAITest: document.getElementById('btn-ai-test'),
    btnAISave: document.getElementById('btn-ai-save'),
    btnAIClear: document.getElementById('btn-ai-clear')
  };

  let boardUI = null;
  let aiRequestToken = 0;

  function init() {
    boardUI = new ChessBoardUI(els.board, handleUserMoveAttempt);

    if (global.StockfishClient) {
      els.engineBadge.textContent = 'Engine: Loading...';
      global.StockfishClient.init().then((ok) => {
        els.engineBadge.textContent = ok ? 'Stockfish' : 'Local Engine';
        els.engineBadge.classList.toggle('fallback', !ok);
        updateEvalBarFromPosition();
      });
    } else {
      els.engineBadge.textContent = 'Local Engine';
      els.engineBadge.classList.add('fallback');
    }

    els.sideSelect.addEventListener('change', () => {
      state.userColor = els.sideSelect.value;
      startScenario('standard');
    });

    els.thresholdSelect.addEventListener('change', () => {
      state.thresholdPct = parseInt(els.thresholdSelect.value, 10) || 12;
    });

    els.botSelect.addEventListener('change', () => {
      state.botDifficulty = els.botSelect.value;
    });

    els.scenarioSelect.addEventListener('change', () => {
      startScenario(els.scenarioSelect.value);
    });

    els.btnNewGame.addEventListener('click', () => startScenario(state.scenarioKey));
    els.btnUndo.addEventListener('click', handleUndo);
    els.btnOppPlans.addEventListener('click', handleShowOpponentPlans);
    els.btnSuggestMove.addEventListener('click', handleSuggestOrPlayMove);
    els.btnThreatVision.addEventListener('click', toggleThreatVision);
    els.btnFlip.addEventListener('click', () => {
      boardUI.flip();
      if (state.mode === 'SETUP' && state.setupBoard) {
        boardUI.render({ board: state.setupBoard, turn: state.setupTurn });
      } else {
        boardUI.render(state.game);
      }
    });

    // Playback controls
    els.btnPrevStep.addEventListener('click', () => {
      pauseAutoplay();
      if (state.playbackIdx > 0) {
        applyPlaybackStep(state.playbackIdx - 1);
      }
    });

    els.btnNextStep.addEventListener('click', () => {
      pauseAutoplay();
      if (state.playbackIdx < state.playbackSteps.length) {
        applyPlaybackStep(state.playbackIdx + 1);
      }
    });

    els.btnAutoplayPlan.addEventListener('click', toggleAutoplay);
    els.btnStopPlan.addEventListener('click', stopPlaybackAndRestore);

    // Glossary modal & inline term clicks
    els.btnSetupBoard.addEventListener('click', enterSetupMode);
    els.btnAISettings.addEventListener('click', openAIModal);
    els.btnCloseAI.addEventListener('click', closeAIModal);
    els.aiModal.addEventListener('click', (e) => {
      if (e.target === els.aiModal) closeAIModal();
    });
    els.btnAITest.addEventListener('click', handleTestAIKey);
    els.btnAISave.addEventListener('click', handleSaveAISettings);
    els.btnAIClear.addEventListener('click', handleClearAIKey);
    refreshAIButtonState();

    els.btnGlossary.addEventListener('click', () => openGlossaryModal(null));

    els.btnPickerErase.addEventListener('click', () => {
      if (!state.pickerTarget || !state.setupBoard) return;
      state.setupBoard[state.pickerTarget.r][state.pickerTarget.c] = null;
      closePiecePicker();
      renderSetupBoardAndPanel();
    });
    els.btnPickerCancel.addEventListener('click', closePiecePicker);
    els.editorPickerModal.addEventListener('click', (e) => {
      if (e.target === els.editorPickerModal) closePiecePicker();
    });
    els.btnCloseGlossary.addEventListener('click', closeGlossaryModal);
    els.glossaryModal.addEventListener('click', (e) => {
      if (e.target === els.glossaryModal) closeGlossaryModal();
    });

    els.coachBody.addEventListener('click', (e) => {
      const chip = e.target.closest('.glossary-chip');
      if (chip) {
        openGlossaryModal(chip.dataset.termId);
      }
    });

    startScenario('standard');
  }

  function pauseAutoplay() {
    if (state.playbackTimer) {
      clearInterval(state.playbackTimer);
      state.playbackTimer = null;
    }
    els.btnAutoplayPlan.textContent = 'Auto-Play';
  }

  function clearPlaybackTimer() {
    pauseAutoplay();
    els.playbackBanner.classList.add('hidden');
  }

  function toggleThreatVision() {
    state.threatVision = !state.threatVision;
    els.btnThreatVision.setAttribute('aria-pressed', String(state.threatVision));
    els.btnThreatVision.classList.toggle('btn-toggle-active', state.threatVision);
    refreshThreatHighlights();
    boardUI.render(state.game);
  }

  function refreshThreatHighlights() {
    if (!state.threatVision) {
      boardUI.setDangerSquares([]);
      boardUI.setAttackedSquares([]);
      els.threatStatus.classList.add('hidden');
      return;
    }

    const { danger, attacked } = findThreatenedPieces(state.game, state.userColor);
    boardUI.setDangerSquares(danger.map(t => ({ r: t.r, c: t.c })));
    boardUI.setAttackedSquares(attacked.map(t => ({ r: t.r, c: t.c })));

    els.threatStatus.classList.remove('hidden');
    if (danger.length === 0 && attacked.length === 0) {
      els.threatStatus.classList.add('threat-safe');
      els.threatStatus.textContent = 'Threat Vision ON: All your pieces are safe right now.';
    } else {
      els.threatStatus.classList.remove('threat-safe');
      const parts = [];
      if (danger.length > 0) {
        parts.push(`${danger.length} in danger (${danger.map(d => d.sq).join(', ')})`);
      }
      if (attacked.length > 0) {
        parts.push(`${attacked.length} under attack (${attacked.map(a => a.sq).join(', ')})`);
      }
      els.threatStatus.textContent = `Threat Vision ON: ${parts.join(' • ')}`;
    }
  }

  function clearSuggestedMove() {
    state.suggestedMove = null;
    if (els.btnSuggestMove) {
      els.btnSuggestMove.textContent = 'Suggest Move';
    }
  }

  function startScenario(key) {
    clearPlaybackTimer();
    clearSuggestedMove();
    boardUI.setEditMode(false);
    const sc = SCENARIOS[key] || SCENARIOS.standard;
    state.scenarioKey = key;
    els.scenarioSelect.value = key;

    if (key !== 'standard') {
      state.userColor = sc.userColor;
      els.sideSelect.value = sc.userColor;
    } else {
      state.userColor = els.sideSelect.value;
    }

    state.game = new ChessGame(sc.fen);
    state.initialFen = sc.fen;
    state.moveStack = [];
    state.userEvalHistory = [];
    state.lastDriftAlertLen = -99;
    state.sanHistory = [];
    state.preMistakeSnapshot = null;
    state.postMistakeFen = null;
    state.coachingResult = null;
    state.activeStrategyIdx = null;
    state.showHint = false;
    state.opponentPlansMode = false;
    state.mode = 'IDLE';

    boardUI.setOrientation(state.userColor);
    boardUI.setArrows([]);
    boardUI.setHighlightSquares([]);
    boardUI.setMistakeSquare(null);
    boardUI.setLastMove(null);
    boardUI.setLocked(false);

    updateEvalBarFromPosition();
    renderAll();
    renderIdleCoach(sc.intro);

    if (state.game.turn !== state.userColor) {
      triggerBotReply();
    }
  }

  function updateEvalBar(whiteCp, mateInWhite, deltaPct) {
    const winProbWhite = cpToWinProb(whiteCp, mateInWhite);
    const userWinProb = state.userColor === 'w' ? winProbWhite : 100 - winProbWhite;
    state.lastUserWinProb = userWinProb;

    els.evalFill.style.height = `${winProbWhite}%`;
    els.evalLabel.textContent = `${winProbWhite}%`;
    els.evalLabel.title = `Eval: ${formatEvalFromWhite(whiteCp, mateInWhite)} (White win chance: ${winProbWhite}%)`;

    if (els.winProbValue) {
      els.winProbValue.textContent = `${userWinProb}%`;
    }
    if (els.winProbDelta) {
      if (typeof deltaPct === 'number' && deltaPct !== 0) {
        els.winProbDelta.textContent = deltaPct > 0 ? `▲ +${deltaPct}%` : `▼ ${deltaPct}%`;
        els.winProbDelta.className = `win-delta ${deltaPct > 0 ? 'up' : 'down'}`;
      } else {
        els.winProbDelta.textContent = '';
        els.winProbDelta.className = 'win-delta';
      }
    }
  }

  async function updateEvalBarFromPosition() {
    let lines = [];
    if (global.StockfishClient && global.StockfishClient.isReady()) {
      lines = await global.StockfishClient.evaluateMultiPV(state.game, { depth: 9, movetimeMs: 220, numLines: 1 });
    } else {
      lines = evaluateMultiPV(state.game, { maxDepth: 2, timeBudgetMs: 90, numLines: 1 });
    }
    if (lines.length === 0) {
      updateEvalBar(0, null, 0);
      return;
    }
    const top = lines[0];
    const wCp = toWhitePerspective(top.scoreCp, state.game.turn);
    const wMate = top.mateIn !== null ? (state.game.turn === 'w' ? top.mateIn : -top.mateIn) : null;
    updateEvalBar(wCp, wMate, 0);
  }

  function renderAll() {
    refreshThreatHighlights();
    boardUI.render(state.game);

    const turnName = state.game.turn === 'w' ? 'White' : 'Black';
    els.turnDot.className = `turn-dot ${state.game.turn === 'w' ? 'white' : 'black'}`;
    els.turnText.textContent = state.mode === 'BOT_THINKING'
      ? 'Bot is thinking...'
      : state.mode === 'ANALYZING'
      ? 'Coach is analyzing...'
      : `${turnName} to move`;

    if (state.sanHistory.length === 0) {
      els.historyStrip.innerHTML = '<span class="history-empty">No moves yet. Make a move to start!</span>';
    } else {
      let html = '';
      for (let i = 0; i < state.sanHistory.length; i += 2) {
        const moveNum = Math.floor(i / 2) + 1;
        const wSan = state.sanHistory[i];
        const bSan = state.sanHistory[i + 1] || '';
        html += `<span class="move-pill">${moveNum}. <strong>${wSan}</strong>${bSan ? ' ' + bSan : ''}</span>`;
      }
      els.historyStrip.innerHTML = html;
      els.historyStrip.scrollTop = els.historyStrip.scrollHeight;
    }

    const busy = state.mode === 'ANALYZING' || state.mode === 'BOT_THINKING' || state.mode === 'PLAYBACK' || state.mode === 'SETUP';
    els.btnUndo.disabled = busy || state.moveStack.length === 0 || state.mode === 'COACHING';
    els.btnOppPlans.disabled = busy || state.game.getGameStatus().over;
    els.btnSuggestMove.disabled = busy || state.mode !== 'IDLE' || state.game.turn !== state.userColor || state.game.getGameStatus().over;
    els.btnSetupBoard.disabled = state.mode === 'ANALYZING' || state.mode === 'BOT_THINKING' || state.mode === 'PLAYBACK';
  }

  function handleUserMoveAttempt(matchingMoves) {
    if (state.mode !== 'IDLE' || state.game.turn !== state.userColor) return;

    boardUI.setHighlightSquares([]);
    if (matchingMoves.length > 1 && matchingMoves[0].promotion) {
      openPromotionModal(matchingMoves, chosen => executeUserMove(chosen));
      return;
    }
    executeUserMove(matchingMoves[0]);
  }

  function openPromotionModal(promoMoves, onChoose) {
    els.promoChoices.innerHTML = '';
    for (const m of promoMoves) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'promo-btn';
      btn.innerHTML = createPieceSVG(state.userColor, m.promotion);
      btn.addEventListener('click', () => {
        els.promoModal.classList.add('hidden');
        onChoose(m);
      });
      els.promoChoices.appendChild(btn);
    }
    els.promoModal.classList.remove('hidden');
  }

  async function executeUserMove(move) {
    clearPlaybackTimer();
    clearSuggestedMove();
    state.opponentPlansMode = false;
    state.askWhySnapshot = null;

    state.preMistakeSnapshot = {
      fen: state.game.toFEN(),
      moveStackLen: state.moveStack.length,
      sanHistory: [...state.sanHistory],
      lastMove: boardUI.lastMove ? { ...boardUI.lastMove } : null
    };

    const beforeGame = state.game.clone();
    const legal = state.game.generateLegalMoves();
    const san = state.game.moveToSAN(move, legal);

    state.game.makeMove(move);
    state.moveStack.push({ fen: state.game.toFEN(), lastMove: move, san });
    state.sanHistory.push(san);
    boardUI.setLastMove(move);
    boardUI.setArrows([]);
    boardUI.setHighlightSquares([]);
    boardUI.setMistakeSquare(null);
    boardUI.setLocked(true);

    state.mode = 'ANALYZING';
    renderAll();
    setBadge('Analyzing...', 'badge-info');

    const afterGame = state.game.clone();
    const status = afterGame.getGameStatus();

    if (status.over) {
      finishGame(status);
      return;
    }

    const analysis = await analyzeUserMove(beforeGame, move, afterGame, state.thresholdPct);
    const deltaPct = analysis.winProbAfter - analysis.winProbBefore;
    updateEvalBar(analysis.evalAfterWhiteCp, analysis.mateAfterWhite, deltaPct);

    if (analysis.isMistake) {
      enterCoachingMode(move, san, analysis);
    } else {
      const savedPreSnapshot = state.preMistakeSnapshot;
      state.preMistakeSnapshot = null;

      if (analysis.canAskWhy) {
        state.askWhySnapshot = {
          preMistakeSnapshot: savedPreSnapshot,
          postMistakeFen: afterGame.toFEN(),
          move,
          san,
          analysis
        };
      }

      const currentUserWin = analysis.winProbAfter;
      state.userEvalHistory.push({ userWin: currentUserWin, moveStackLen: state.moveStack.length });

      let triggeredDrift = false;
      if (state.userEvalHistory.length >= 3) {
        const lookbackIdx = Math.max(0, state.userEvalHistory.length - 4);
        const baseline = state.userEvalHistory[lookbackIdx].userWin;
        const driftPct = baseline - currentUserWin;
        if (driftPct >= 15 && state.moveStack.length - state.lastDriftAlertLen >= 4) {
          state.lastDriftAlertLen = state.moveStack.length;
          triggeredDrift = true;
          const tip = diagnosePassiveDrift(afterGame, state.userColor);
          renderDriftAlertCoach(san, analysis, driftPct, tip);
        }
      }

      if (!triggeredDrift) {
        renderGoodMoveCoach(san, analysis);
      }
      triggerBotReply();
    }
  }

  function enterCoachingMode(move, san, analysis) {
    state.mode = 'COACHING';
    state.coachingResult = analysis;
    state.postMistakeFen = state.game.toFEN();
    state.activeStrategyIdx = null;
    state.showHint = false;

    boardUI.setMistakeSquare({ r: move.toR, c: move.toC });
    boardUI.setLocked(true);

    if (analysis.strategies[0] && analysis.strategies[0].arrows.length > 0) {
      boardUI.setArrows([analysis.strategies[0].arrows[0]]);
    }

    renderAll();
    renderCoachingPanel(san, analysis);
  }

  function playStrategyByIndex(idx) {
    const strategies = state.coachingResult ? state.coachingResult.strategies : [];
    const strat = strategies[idx];
    if (!strat || strat.pvSteps.length === 0) return;

    clearPlaybackTimer();
    state.activeStrategyIdx = idx;
    state.mode = 'PLAYBACK';
    state.playbackSteps = strat.pvSteps;
    state.playbackBaseFen = state.opponentPlansMode
      ? state.coachingResult.baseFen
      : state.postMistakeFen;

    els.playbackBanner.classList.remove('hidden');

    if (state.opponentPlansMode) {
      renderOpponentPlansPanel(state.coachingResult);
    } else {
      renderCoachingPanel(state.sanHistory[state.sanHistory.length - 1], state.coachingResult);
    }

    // Start on Step 1 immediately in manual mode so beginners can read & step at their own pace
    applyPlaybackStep(1);
  }

  function applyPlaybackStep(stepIndex) {
    const total = state.playbackSteps.length;
    state.playbackIdx = Math.max(0, Math.min(total, stepIndex));

    if (state.playbackIdx === 0) {
      state.game = new ChessGame(state.playbackBaseFen);
      boardUI.setLastMove(null);
      const firstStep = state.playbackSteps[0];
      boardUI.setArrows(firstStep ? [{
        from: firstStep.from,
        to: firstStep.to,
        color: state.activeStrategyIdx === 0 ? 'red' : 'amber'
      }] : []);
      els.playbackText.textContent = `Starting position (0 of ${total})`;
      els.playbackNarration.textContent = 'Tap "Next ▶" to see the first move of this plan.';
    } else {
      const step = state.playbackSteps[state.playbackIdx - 1];
      state.game = new ChessGame(step.fenAfter);
      boardUI.setLastMove({
        fromR: step.from.r, fromC: step.from.c,
        toR: step.to.r, toC: step.to.c
      });
      boardUI.setArrows([{
        from: step.from,
        to: step.to,
        color: state.activeStrategyIdx === 0 ? 'red' : 'amber'
      }]);
      els.playbackText.textContent = `Step ${state.playbackIdx} of ${total} (${step.san})`;
      els.playbackNarration.textContent = step.narration;
    }

    els.btnPrevStep.disabled = state.playbackIdx <= 0;
    els.btnNextStep.disabled = state.playbackIdx >= total;

    boardUI.setLocked(true);
    refreshThreatHighlights();
    boardUI.render(state.game);
  }

  function toggleAutoplay() {
    if (state.playbackTimer) {
      pauseAutoplay();
      return;
    }

    if (state.playbackIdx >= state.playbackSteps.length) {
      applyPlaybackStep(0);
    }

    const delayMs = parseInt(els.playbackSpeed.value, 10) || 1800;
    els.btnAutoplayPlan.textContent = 'Pause';

    state.playbackTimer = setInterval(() => {
      if (state.mode !== 'PLAYBACK') {
        pauseAutoplay();
        return;
      }
      if (state.playbackIdx >= state.playbackSteps.length) {
        pauseAutoplay();
        return;
      }
      applyPlaybackStep(state.playbackIdx + 1);
    }, delayMs);
  }

  function stopPlaybackAndRestore() {
    clearPlaybackTimer();
    if (state.opponentPlansMode) {
      state.game = new ChessGame(state.preMistakeSnapshot.fen);
      boardUI.setLastMove(state.preMistakeSnapshot.lastMove);
      boardUI.setArrows([]);
      boardUI.setLocked(false);
      state.mode = 'IDLE';
      renderAll();
      return;
    }

    if (state.postMistakeFen) {
      state.game = new ChessGame(state.postMistakeFen);
      state.mode = 'COACHING';
      boardUI.setLocked(true);
      const firstArrow = state.coachingResult?.strategies[0]?.arrows[0];
      boardUI.setArrows(firstArrow ? [firstArrow] : []);
      renderAll();
    }
  }

  function resetToBeforeMistake() {
    clearPlaybackTimer();
    if (!state.preMistakeSnapshot) return;

    state.game = new ChessGame(state.preMistakeSnapshot.fen);
    state.moveStack = state.moveStack.slice(0, state.preMistakeSnapshot.moveStackLen);
    state.userEvalHistory = state.userEvalHistory.filter(h => h.moveStackLen <= state.moveStack.length);
    state.sanHistory = [...state.preMistakeSnapshot.sanHistory];
    clearSuggestedMove();
    boardUI.setLastMove(state.preMistakeSnapshot.lastMove);
    boardUI.setMistakeSquare(null);
    boardUI.setArrows([]);
    boardUI.setHighlightSquares([]);
    boardUI.setLocked(false);

    state.preMistakeSnapshot = null;
    state.postMistakeFen = null;
    state.coachingResult = null;
    state.activeStrategyIdx = null;
    state.showHint = false;
    state.opponentPlansMode = false;
    state.mode = 'IDLE';

    updateEvalBarFromPosition();
    renderAll();
    renderIdleCoach('Position reset! Try a safer or stronger move.');
  }

  function keepPlayingAnyway() {
    clearPlaybackTimer();
    if (state.postMistakeFen) {
      state.game = new ChessGame(state.postMistakeFen);
    }
    state.preMistakeSnapshot = null;
    state.postMistakeFen = null;
    state.coachingResult = null;
    state.activeStrategyIdx = null;
    state.opponentPlansMode = false;
    boardUI.setMistakeSquare(null);
    boardUI.setArrows([]);
    boardUI.setHighlightSquares([]);

    renderAll();
    triggerBotReply();
  }

  async function triggerBotReply() {
    const status = state.game.getGameStatus();
    if (status.over) {
      finishGame(status);
      return;
    }

    state.mode = 'BOT_THINKING';
    boardUI.setLocked(true);
    renderAll();

    const botMove = (global.StockfishClient && global.StockfishClient.isReady())
      ? await global.StockfishClient.getBotMove(state.game, state.botDifficulty)
      : fallbackBotMove(state.game, state.botDifficulty);

    if (!botMove) {
      finishGame(state.game.getGameStatus());
      return;
    }

    const beforeBotGame = state.game.clone();
    const legal = state.game.generateLegalMoves();
    const san = state.game.moveToSAN(botMove, legal);
    state.game.makeMove(botMove);
    state.moveStack.push({ fen: state.game.toFEN(), lastMove: botMove, san });
    state.sanHistory.push(san);

    boardUI.setLastMove(botMove);
    boardUI.setArrows([]);
    boardUI.setMistakeSquare(null);

    await updateEvalBarFromPosition();

    const afterStatus = state.game.getGameStatus();
    if (afterStatus.over) {
      finishGame(afterStatus);
      return;
    }

    state.mode = 'IDLE';
    boardUI.setLocked(false);
    renderAll();

    const botInfo = explainOpponentMove(beforeBotGame, botMove, state.game, san, state.userColor);
    appendBotMoveCard(botInfo);
  }

  function handleUndo() {
    if (state.moveStack.length === 0) return;
    clearPlaybackTimer();
    clearSuggestedMove();

    if (state.game.turn === state.userColor && state.moveStack.length >= 2) {
      state.moveStack.pop();
      state.moveStack.pop();
    } else {
      state.moveStack.pop();
    }

    state.userEvalHistory = state.userEvalHistory.filter(h => h.moveStackLen <= state.moveStack.length);
    const top = state.moveStack.length > 0 ? state.moveStack[state.moveStack.length - 1] : null;
    state.game = new ChessGame(top ? top.fen : state.initialFen);
    state.sanHistory = state.moveStack.map(item => item.san);

    state.mode = 'IDLE';
    state.coachingResult = null;
    state.preMistakeSnapshot = null;
    state.opponentPlansMode = false;
    boardUI.setArrows([]);
    boardUI.setHighlightSquares([]);
    boardUI.setMistakeSquare(null);
    boardUI.setLastMove(top ? top.lastMove : null);
    boardUI.setLocked(false);

    updateEvalBarFromPosition();
    renderAll();
    renderIdleCoach('Move undone. Your turn!');
  }

  async function handleSuggestOrPlayMove() {
    if (state.mode !== 'IDLE' || state.game.turn !== state.userColor || state.game.getGameStatus().over) return;

    if (state.suggestedMove) {
      playSuggestedMove();
      return;
    }

    els.btnSuggestMove.disabled = true;
    els.btnSuggestMove.textContent = 'Thinking...';
    const suggestion = await suggestBestMove(state.game, state.userColor);
    els.btnSuggestMove.disabled = false;
    if (!suggestion) {
      els.btnSuggestMove.textContent = 'Suggest Move';
      return;
    }

    state.suggestedMove = suggestion;
    els.btnSuggestMove.textContent = 'Play Suggested';
    boardUI.setArrows([suggestion.arrow]);
    boardUI.setHighlightSquares([]);
    boardUI.render(state.game);

    const aiSlotHtml = global.AICoach && global.AICoach.isEnabled()
      ? `<div id="ai-suggest-slot" class="ai-insight-box"><span class="ai-insight-pill">AI Coach</span><span>Thinking...</span></div>`
      : '';

    setBadge('Coach Suggestion', 'badge-good');
    els.coachBody.innerHTML = `
      <div class="coach-card alert-good">
        <h3>Coach Suggests: ${suggestion.san}</h3>
        <p>${suggestion.narration}</p>
        <p class="coach-subtext">${linkifyText(suggestion.whyGood)}</p>
        ${aiSlotHtml}
        <div class="coach-actions-row">
          <button id="btn-play-suggested-now" class="btn btn-primary" type="button">Play It For Me</button>
          <button id="btn-clear-suggestion" class="btn btn-secondary" type="button">Dismiss</button>
        </div>
      </div>
    `;

    if (global.AICoach && global.AICoach.isEnabled()) {
      const token = ++aiRequestToken;
      global.AICoach.explainSuggestion({
        fen: state.game.toFEN(),
        userColor: state.userColor,
        bestSan: suggestion.san,
        narration: suggestion.narration,
        ruleWhyGood: suggestion.whyGood
      }).then((text) => {
        if (token !== aiRequestToken) return;
        const slot = document.getElementById('ai-suggest-slot');
        if (!slot) return;
        if (text) {
          slot.innerHTML = `<span class="ai-insight-pill">AI Coach</span><span>${linkifyText(text)}</span>`;
        } else {
          slot.remove();
        }
      });
    }

    document.getElementById('btn-play-suggested-now').addEventListener('click', playSuggestedMove);
    document.getElementById('btn-clear-suggestion').addEventListener('click', () => {
      clearSuggestedMove();
      boardUI.setArrows([]);
      boardUI.render(state.game);
      renderIdleCoach('Try finding your own move or tap Suggest Move again.');
    });
  }

  function playSuggestedMove() {
    if (!state.suggestedMove || state.mode !== 'IDLE') return;
    const { move, san, evalText } = state.suggestedMove;
    clearSuggestedMove();

    state.game.makeMove(move);
    state.moveStack.push({ fen: state.game.toFEN(), lastMove: move, san });
    state.sanHistory.push(san);

    boardUI.setLastMove(move);
    boardUI.setArrows([]);
    boardUI.setHighlightSquares([]);
    boardUI.setMistakeSquare(null);
    updateEvalBarFromPosition();

    const status = state.game.getGameStatus();
    if (status.over) {
      finishGame(status);
      return;
    }

    setBadge('Coach Played', 'badge-good');
    els.coachBody.innerHTML = `
      <div class="coach-card alert-good">
        <h3>Coach played ${san}</h3>
        <p>${linkifyText(`Evaluation: ${evalText}. Watch how the bot responds next!`)}</p>
      </div>
    `;
    renderAll();
    triggerBotReply();
  }

  async function handleShowOpponentPlans() {
    clearPlaybackTimer();
    state.preMistakeSnapshot = {
      fen: state.game.toFEN(),
      sanHistory: [...state.sanHistory],
      lastMove: boardUI.lastMove ? { ...boardUI.lastMove } : null
    };
    state.opponentPlansMode = true;

    setBadge('Analyzing...', 'badge-info');
    const plans = await analyzeOpponentPlans(state.game, state.userColor);
    state.coachingResult = plans;
    state.activeStrategyIdx = null;

    if (plans.strategies[0] && plans.strategies[0].arrows.length > 0) {
      boardUI.setArrows([plans.strategies[0].arrows[0]]);
    }
    boardUI.render(state.game);
    renderOpponentPlansPanel(plans);
  }

  function finishGame(status) {
    clearPlaybackTimer();
    state.mode = 'GAME_OVER';
    boardUI.setLocked(true);
    renderAll();

    setBadge('Game Over', status.winner === state.userColor ? 'badge-good' : 'badge-neutral');
    els.coachBody.innerHTML = `
      <div class="coach-card ${status.winner === state.userColor ? 'alert-good' : 'alert-info'}">
        <h3>${status.reason}</h3>
        <p>Start a new game or try one of the Beginner, Intermediate, or Advanced scenarios above.</p>
        <div class="coach-actions-row">
          <button id="btn-over-new" class="btn btn-primary" type="button">Play Again</button>
        </div>
      </div>
    `;
    document.getElementById('btn-over-new').addEventListener('click', () => startScenario(state.scenarioKey));
  }

  function openGlossaryModal(termId) {
    const single = termId ? getTerm(termId) : null;
    if (single) {
      els.glossaryModalTitle.textContent = single.term;
      els.glossaryModalBody.innerHTML = `
        <div class="glossary-entry">
          <h4>What it means</h4>
          <p>${single.shortDef}</p>
          <p class="glossary-why"><strong>Why it matters:</strong> ${single.whyItMatters}</p>
          ${single.highlightSquares ? '<button id="btn-glossary-highlight" class="btn btn-accent" type="button" style="margin-top:6px;">Highlight on Board</button>' : ''}
        </div>
        <button id="btn-glossary-all" class="btn btn-secondary" type="button">Browse All Chess Terms</button>
      `;

      const hlBtn = document.getElementById('btn-glossary-highlight');
      if (hlBtn) {
        hlBtn.addEventListener('click', () => {
          boardUI.setHighlightSquares(single.highlightSquares);
          boardUI.render(state.game);
          closeGlossaryModal();
        });
      }
      document.getElementById('btn-glossary-all').addEventListener('click', () => openGlossaryModal(null));
    } else {
      els.glossaryModalTitle.textContent = 'Chess Glossary';
      els.glossaryModalBody.innerHTML = getAllTerms().map(t => `
        <div class="glossary-entry">
          <h4>${t.term}</h4>
          <p>${t.shortDef}</p>
          <p class="glossary-why"><strong>Why it matters:</strong> ${t.whyItMatters}</p>
          ${t.highlightSquares ? `<button class="btn btn-accent btn-xs btn-hl-term" data-term-id="${t.id}" type="button" style="align-self:flex-start;margin-top:4px;">Highlight on Board</button>` : ''}
        </div>
      `).join('');

      els.glossaryModalBody.querySelectorAll('.btn-hl-term').forEach(btn => {
        btn.addEventListener('click', () => {
          const term = getTerm(btn.dataset.termId);
          if (term && term.highlightSquares) {
            boardUI.setHighlightSquares(term.highlightSquares);
            boardUI.render(state.game);
            closeGlossaryModal();
          }
        });
      });
    }

    els.glossaryModal.classList.remove('hidden');
  }

  function closeGlossaryModal() {
    els.glossaryModal.classList.add('hidden');
  }

  function setBadge(text, cls) {
    els.coachBadge.textContent = text;
    els.coachBadge.className = `coach-badge ${cls}`;
  }

  function renderIdleCoach(message) {
    setBadge('Ready', 'badge-neutral');
    els.coachBody.innerHTML = `
      <div class="coach-card alert-info">
        <h3>Your Turn</h3>
        <p>${linkifyText(message)}</p>
        <p class="coach-subtext">Tip: Click <strong>Opponent's Plans</strong> to preview threats, or toggle <strong>Threat Vision</strong> to spot undefended pieces.</p>
      </div>
    `;
  }

  function appendBotMoveCard(botInfo) {
    const existing = document.getElementById('bot-move-card');
    if (existing) existing.remove();

    const card = document.createElement('div');
    card.id = 'bot-move-card';
    card.className = 'coach-card alert-info';

    const reasonsHtml = botInfo.reasons.map(r => `<li>${linkifyText(r)}</li>`).join('');
    const aiBotSlotHtml = global.AICoach && global.AICoach.isEnabled()
      ? `<div id="ai-bot-slot" class="ai-insight-box"><span class="ai-insight-pill">AI Coach</span><span>Reading opponent's idea...</span></div>`
      : '';
    const arrowBtnHtml = botInfo.arrows.length > 0
      ? `<div class="coach-actions-row"><button id="btn-show-bot-arrow" class="btn btn-accent" type="button">Show Threat Arrow</button></div>`
      : '';

    card.innerHTML = `
      <h3>Why Opponent Played ${botInfo.san}</h3>
      <p>${botInfo.narration}</p>
      <ul style="padding-left:18px;font-size:0.84rem;color:#cbd5e1;display:flex;flex-direction:column;gap:3px;">
        ${reasonsHtml}
      </ul>
      ${aiBotSlotHtml}
      ${arrowBtnHtml}
    `;

    els.coachBody.prepend(card);

    if (global.AICoach && global.AICoach.isEnabled()) {
      const fenAfter = state.game.toFEN();
      const prevFen = state.moveStack.length >= 2 ? state.moveStack[state.moveStack.length - 2].fen : state.initialFen;
      global.AICoach.explainBotMove({
        fenBefore: prevFen,
        fenAfter,
        botSan: botInfo.san,
        userColor: state.userColor,
        ruleReasons: botInfo.reasons
      }).then((text) => {
        const slot = document.getElementById('ai-bot-slot');
        if (!slot) return;
        if (text) {
          slot.innerHTML = `<span class="ai-insight-pill">AI Coach</span><span>${linkifyText(text)}</span>`;
        } else {
          slot.remove();
        }
      });
    }

    const arrowBtn = document.getElementById('btn-show-bot-arrow');
    if (arrowBtn) {
      let showing = false;
      arrowBtn.addEventListener('click', () => {
        showing = !showing;
        boardUI.setArrows(showing ? botInfo.arrows : []);
        boardUI.render(state.game);
        arrowBtn.textContent = showing ? 'Hide Threat Arrow' : 'Show Threat Arrow';
      });
    }
  }

  function openAskWhyCoaching() {
    const snap = state.askWhySnapshot;
    if (!snap) return;
    clearPlaybackTimer();
    clearSuggestedMove();

    state.preMistakeSnapshot = snap.preMistakeSnapshot;
    state.postMistakeFen = snap.postMistakeFen;
    state.game = new ChessGame(snap.postMistakeFen);
    enterCoachingMode(snap.move, snap.san, snap.analysis);
  }

  function renderGoodMoveCoach(san, analysis) {
    const dipped = analysis.canAskWhy;
    setBadge(dipped ? `Win -${analysis.winProbDrop}%` : (analysis.severity === 'great' ? 'Strong Move' : 'Solid Move'), dipped ? 'badge-info' : 'badge-good');

    const askWhyHtml = dipped ? `
      <div class="coach-actions-row">
        <button id="btn-ask-why" class="btn btn-accent" type="button">Why did my win chance drop?</button>
      </div>
    ` : '';

    els.coachBody.innerHTML = `
      <div class="coach-card ${dipped ? 'alert-info' : 'alert-good'}">
        <h3>${dipped ? `Played ${san} (Win: ${analysis.winProbBefore}% → ${analysis.winProbAfter}%)` : `Nice! ${san}`}</h3>
        <p>${linkifyText(dipped
          ? `Your winning chances dipped by ${analysis.winProbDrop}%. Not a blunder, but there was a sharper option.`
          : `Win Chance: ${analysis.winProbAfter}% (Eval: ${analysis.evalText}). That keeps your position solid.`)}</p>
        ${askWhyHtml}
      </div>
    `;

    const askBtn = document.getElementById('btn-ask-why');
    if (askBtn) {
      askBtn.addEventListener('click', openAskWhyCoaching);
    }
  }

  function renderDriftAlertCoach(san, analysis, driftPct, tip) {
    setBadge('Passive Drift', 'badge-mistake');
    const askWhyHtml = analysis.canAskWhy ? `<button id="btn-ask-why" class="btn btn-accent" type="button">Why did my win chance drop?</button>` : '';
    els.coachBody.innerHTML = `
      <div class="coach-card alert-mistake">
        <h3>Careful! Slow Drift (-${driftPct}% win chance over recent moves)</h3>
        <p>${san} is safe by itself, but your winning chances have quietly dropped to ${analysis.winProbAfter}%.</p>
        <p class="coach-subtext">${linkifyText(tip)}</p>
        <div class="coach-actions-row">
          ${askWhyHtml}
        </div>
      </div>
    `;
    const askBtn = document.getElementById('btn-ask-why');
    if (askBtn) {
      askBtn.addEventListener('click', openAskWhyCoaching);
    }
  }

  function renderCoachingPanel(san, analysis) {
    const isBlunder = analysis.severity === 'blunder';
    const isDip = analysis.severity === 'dip';
    setBadge(isBlunder ? 'Blunder' : (isDip ? 'Win Chance Dip' : 'Mistake'), isBlunder ? 'badge-blunder' : (isDip ? 'badge-info' : 'badge-mistake'));

    const dropLabel = analysis.evalDropCp >= 10000
      ? 'allows forced mate'
      : `Win: ${analysis.winProbBefore}% → ${analysis.winProbAfter}% (-${analysis.winProbDrop}%)`;

    const stratCardsHtml = analysis.strategies.map((s, idx) => `
      <div class="strategy-card ${state.activeStrategyIdx === idx ? 'active-strategy' : ''}">
        <div class="strategy-top">
          <span class="strategy-title">${linkifyText(s.title)}</span>
          <span class="strategy-eval">Eval ${s.evalText}</span>
        </div>
        <p>${linkifyText(s.explanation)}</p>
        <div class="strategy-line">${s.lineText}</div>
        <div class="strategy-actions">
          <button class="btn btn-accent btn-show-plan" data-idx="${idx}" type="button">Show on Board</button>
        </div>
      </div>
    `).join('');

    const hintHtml = state.showHint && analysis.betterIdea ? `
      <div class="hint-box">
        <strong>Better Idea: ${analysis.betterIdea.san}</strong><br/>
        ${linkifyText(analysis.betterIdea.reason)}
      </div>
    ` : '';

    const aiMistakeSlotHtml = global.AICoach && global.AICoach.isEnabled()
      ? `<div id="ai-mistake-slot" class="ai-insight-box"><span class="ai-insight-pill">AI Coach</span><span>Thinking...</span></div>`
      : '';

    els.coachBody.innerHTML = `
      <div class="coach-card ${isBlunder ? 'alert-blunder' : 'alert-mistake'}">
        <h3>Why ${san} is risky (${dropLabel})</h3>
        <p>${linkifyText(analysis.whyBad)}</p>
        ${aiMistakeSlotHtml}
      </div>

      <div>
        <p class="coach-subtext" style="margin-bottom: 8px;">Opponent's top responses — tap <strong>Show on Board</strong> to step through in plain English:</p>
        <div class="strategies-list">${stratCardsHtml}</div>
      </div>

      ${hintHtml}

      <div class="coach-actions-row">
        <button id="btn-reset-retry" class="btn btn-primary" type="button">Reset &amp; Try Again</button>
        ${analysis.betterIdea ? `<button id="btn-toggle-hint" class="btn btn-secondary" type="button">${state.showHint ? 'Hide Hint' : 'Show Better Move'}</button>` : ''}
        <button id="btn-play-anyway" class="btn btn-danger" type="button">Play Anyway</button>
      </div>
    `;

    els.coachBody.querySelectorAll('.btn-show-plan').forEach(btn => {
      btn.addEventListener('click', () => {
        playStrategyByIndex(parseInt(btn.dataset.idx, 10));
      });
    });

    document.getElementById('btn-reset-retry').addEventListener('click', resetToBeforeMistake);
    document.getElementById('btn-play-anyway').addEventListener('click', keepPlayingAnyway);

    const hintBtn = document.getElementById('btn-toggle-hint');
    if (hintBtn) {
      hintBtn.addEventListener('click', () => {
        state.showHint = !state.showHint;
        if (state.showHint && analysis.betterIdea) {
          boardUI.setArrows([analysis.betterIdea.arrow]);
        } else {
          boardUI.setArrows([]);
        }
        boardUI.render(state.game);
        renderCoachingPanel(san, analysis);
      });
    }

    if (global.AICoach && global.AICoach.isEnabled() && state.mode !== 'PLAYBACK') {
      const token = ++aiRequestToken;
      global.AICoach.explainMistake({
        fenBefore: state.preMistakeSnapshot ? state.preMistakeSnapshot.fen : '',
        fenAfter: state.postMistakeFen || state.game.toFEN(),
        userColor: state.userColor,
        userSan: san,
        winProbBefore: analysis.winProbBefore,
        winProbAfter: analysis.winProbAfter,
        betterSan: analysis.betterIdea ? analysis.betterIdea.san : null,
        opponentLines: analysis.strategies,
        ruleWhyBad: analysis.whyBad
      }).then((text) => {
        if (token !== aiRequestToken) return;
        const slot = document.getElementById('ai-mistake-slot');
        if (!slot) return;
        if (text) {
          slot.innerHTML = `<span class="ai-insight-pill">AI Coach</span><span>${linkifyText(text)}</span>`;
        } else {
          slot.remove();
        }
      });
    }
  }

  function renderOpponentPlansPanel(plans) {
    setBadge("Opponent's Plans", 'badge-info');
    const stratCardsHtml = plans.strategies.map((s, idx) => `
      <div class="strategy-card ${state.activeStrategyIdx === idx ? 'active-strategy' : ''}">
        <div class="strategy-top">
          <span class="strategy-title">${linkifyText(s.title)}</span>
          <span class="strategy-eval">Eval ${s.evalText}</span>
        </div>
        <p>${linkifyText(s.explanation)}</p>
        <div class="strategy-line">${s.lineText}</div>
        <div class="strategy-actions">
          <button class="btn btn-accent btn-show-plan" data-idx="${idx}" type="button">Show on Board</button>
        </div>
      </div>
    `).join('');

    els.coachBody.innerHTML = `
      <div class="coach-card alert-info">
        <h3>What Your Opponent Wants</h3>
        <p>Here are the top 2–3 plans the other side is looking at. Step through them on the board, then return to your move.</p>
      </div>
      <div class="strategies-list">${stratCardsHtml}</div>
      <div class="coach-actions-row">
        <button id="btn-back-to-game" class="btn btn-primary" type="button">Back to My Move</button>
      </div>
    `;

    els.coachBody.querySelectorAll('.btn-show-plan').forEach(btn => {
      btn.addEventListener('click', () => {
        playStrategyByIndex(parseInt(btn.dataset.idx, 10));
      });
    });

    document.getElementById('btn-back-to-game').addEventListener('click', () => {
      clearPlaybackTimer();
      if (state.preMistakeSnapshot) {
        state.game = new ChessGame(state.preMistakeSnapshot.fen);
        boardUI.setLastMove(state.preMistakeSnapshot.lastMove);
      }
      state.opponentPlansMode = false;
      state.coachingResult = null;
      state.activeStrategyIdx = null;
      state.mode = 'IDLE';
      boardUI.setArrows([]);
      boardUI.setLocked(false);
      renderAll();
      renderIdleCoach('Back to your move! Defend against the threats you just saw.');
    });
  }

  // ============================
  // Board Editor / Setup Mode
  // ============================

  function cloneBoardGrid(board) {
    return board.map(row => row.map(cell => (cell ? { ...cell } : null)));
  }

  function createEmptyBoardGrid() {
    return Array.from({ length: 8 }, () => Array(8).fill(null));
  }

  function boardToCustomFEN(board, turn) {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let rowStr = '';
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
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
    const wK = board[7][4];
    const bK = board[0][4];
    if (wK && wK.color === 'w' && wK.type === 'k') {
      if (board[7][7] && board[7][7].color === 'w' && board[7][7].type === 'r') castling += 'K';
      if (board[7][0] && board[7][0].color === 'w' && board[7][0].type === 'r') castling += 'Q';
    }
    if (bK && bK.color === 'b' && bK.type === 'k') {
      if (board[0][7] && board[0][7].color === 'b' && board[0][7].type === 'r') castling += 'k';
      if (board[0][0] && board[0][0].color === 'b' && board[0][0].type === 'r') castling += 'q';
    }
    if (!castling) castling = '-';

    return `${rows.join('/')} ${turn} ${castling} - 0 1`;
  }

  function validateSetupBoard(board, turn) {
    const errors = [];
    const whiteKings = [];
    const blackKings = [];
    let badPawns = 0;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p) continue;
        if (p.type === 'k') {
          if (p.color === 'w') whiteKings.push({ r, c });
          else blackKings.push({ r, c });
        }
        if (p.type === 'p' && (r === 0 || r === 7)) {
          badPawns++;
        }
      }
    }

    if (whiteKings.length !== 1) errors.push(`Need exactly 1 White King (currently ${whiteKings.length}).`);
    if (blackKings.length !== 1) errors.push(`Need exactly 1 Black King (currently ${blackKings.length}).`);
    if (badPawns > 0) errors.push('Pawns cannot sit on the 1st or 8th rank.');

    if (whiteKings.length === 1 && blackKings.length === 1) {
      const wk = whiteKings[0];
      const bk = blackKings[0];
      if (Math.abs(wk.r - bk.r) <= 1 && Math.abs(wk.c - bk.c) <= 1) {
        errors.push('Kings cannot be next to each other.');
      }
    }

    let fen = null;
    if (errors.length === 0) {
      fen = boardToCustomFEN(board, turn);
      const tempGame = new ChessGame(fen);
      const nonMover = oppositeColor(turn);
      if (tempGame.isInCheck(nonMover)) {
        errors.push(`${nonMover === 'w' ? 'White' : 'Black'}'s King is already in check even though it isn't their turn.`);
      }
    }

    return { valid: errors.length === 0, errors, fen };
  }

  function enterSetupMode() {
    clearPlaybackTimer();
    clearSuggestedMove();

    state.preSetupSnapshot = {
      fen: state.game.toFEN(),
      initialFen: state.initialFen,
      moveStack: state.moveStack.map(m => ({ ...m })),
      sanHistory: [...state.sanHistory],
      userEvalHistory: state.userEvalHistory.map(h => ({ ...h })),
      userColor: state.userColor
    };

    state.setupBoard = cloneBoardGrid(state.game.board);
    state.setupTurn = state.game.turn;
    state.setupUserColor = state.userColor;
    state.mode = 'SETUP';

    boardUI.setEditMode(true, {
      onSquareClick: openPiecePicker,
      onPieceDrop: handleEditorPieceDrop
    });

    els.btnUndo.disabled = true;
    els.btnOppPlans.disabled = true;
    els.btnSuggestMove.disabled = true;
    els.turnText.textContent = 'Board Setup Mode';

    renderSetupBoardAndPanel();
  }

  function handleEditorPieceDrop(fromR, fromC, toR, toC) {
    if (state.mode !== 'SETUP' || !state.setupBoard) return;
    if (fromR === toR && fromC === toC) return;
    const moving = state.setupBoard[fromR][fromC];
    if (!moving) return;
    state.setupBoard[toR][toC] = moving;
    state.setupBoard[fromR][fromC] = null;
    renderSetupBoardAndPanel();
  }

  function openPiecePicker(r, c) {
    if (state.mode !== 'SETUP') return;
    state.pickerTarget = { r, c };
    const alg = squareToAlgebraic(r, c);
    els.editorPickerTitle.textContent = `Edit Square ${alg}`;

    const pieceTypes = ['k', 'q', 'r', 'b', 'n', 'p'];
    const buildButtons = (container, color) => {
      container.innerHTML = '';
      for (const type of pieceTypes) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'picker-btn';
        btn.innerHTML = createPieceSVG(color, type);
        btn.addEventListener('click', () => {
          state.setupBoard[r][c] = { color, type };
          closePiecePicker();
          renderSetupBoardAndPanel();
        });
        container.appendChild(btn);
      }
    };

    buildButtons(els.editorPickerWhite, 'w');
    buildButtons(els.editorPickerBlack, 'b');
    els.editorPickerModal.classList.remove('hidden');
  }

  function closePiecePicker() {
    state.pickerTarget = null;
    els.editorPickerModal.classList.add('hidden');
  }

  function renderSetupBoardAndPanel() {
    boardUI.render({ board: state.setupBoard, turn: state.setupTurn });
    const validation = validateSetupBoard(state.setupBoard, state.setupTurn);

    setBadge('Board Setup', 'badge-info');
    els.coachBody.innerHTML = `
      <div class="coach-card alert-info">
        <h3>Build Your Own Board</h3>
        <p><strong>Drag</strong> any piece to move it freely, or <strong>click any square</strong> to place or remove a piece.</p>
        <div class="coach-actions-row">
          <button id="btn-setup-original" class="btn btn-secondary" type="button">Original Fill</button>
          <button id="btn-setup-empty" class="btn btn-secondary" type="button">Empty Board</button>
        </div>
      </div>

      <div class="coach-card">
        <div class="setup-row">
          <label class="setting-field">
            <span>Whose Turn</span>
            <select id="setup-turn-select">
              <option value="w" ${state.setupTurn === 'w' ? 'selected' : ''}>White to move</option>
              <option value="b" ${state.setupTurn === 'b' ? 'selected' : ''}>Black to move</option>
            </select>
          </label>
          <label class="setting-field">
            <span>You Play As</span>
            <select id="setup-side-select">
              <option value="w" ${state.setupUserColor === 'w' ? 'selected' : ''}>White</option>
              <option value="b" ${state.setupUserColor === 'b' ? 'selected' : ''}>Black</option>
            </select>
          </label>
        </div>
      </div>

      <div class="setup-validation ${validation.valid ? 'valid' : 'invalid'}">
        ${validation.valid
          ? 'Position is valid! Ready to start legal play & coaching.'
          : validation.errors.map(e => `<div>• ${e}</div>`).join('')}
      </div>

      <div class="coach-actions-row">
        <button id="btn-setup-start" class="btn btn-primary" type="button" ${validation.valid ? '' : 'disabled'}>Start Coaching From Here</button>
        <button id="btn-setup-cancel" class="btn btn-secondary" type="button">Cancel</button>
      </div>
    `;

    document.getElementById('btn-setup-original').addEventListener('click', () => {
      const fresh = new ChessGame(START_FEN);
      state.setupBoard = cloneBoardGrid(fresh.board);
      state.setupTurn = 'w';
      renderSetupBoardAndPanel();
    });

    document.getElementById('btn-setup-empty').addEventListener('click', () => {
      state.setupBoard = createEmptyBoardGrid();
      renderSetupBoardAndPanel();
    });

    document.getElementById('setup-turn-select').addEventListener('change', (e) => {
      state.setupTurn = e.target.value;
      renderSetupBoardAndPanel();
    });

    document.getElementById('setup-side-select').addEventListener('change', (e) => {
      state.setupUserColor = e.target.value;
    });

    document.getElementById('btn-setup-start').addEventListener('click', startFromCustomSetup);
    document.getElementById('btn-setup-cancel').addEventListener('click', cancelSetupMode);
  }

  function startFromCustomSetup() {
    const validation = validateSetupBoard(state.setupBoard, state.setupTurn);
    if (!validation.valid || !validation.fen) return;

    boardUI.setEditMode(false);
    state.userColor = state.setupUserColor;
    els.sideSelect.value = state.userColor;
    boardUI.setOrientation(state.userColor);

    state.game = new ChessGame(validation.fen);
    state.initialFen = validation.fen;
    state.moveStack = [];
    state.sanHistory = [];
    state.userEvalHistory = [];
    state.lastDriftAlertLen = -99;
    state.preMistakeSnapshot = null;
    state.postMistakeFen = null;
    state.coachingResult = null;
    state.preSetupSnapshot = null;
    state.mode = 'IDLE';

    boardUI.setLastMove(null);
    boardUI.setLocked(false);

    updateEvalBarFromPosition();
    renderAll();
    renderIdleCoach('Custom position ready! Only legal chess moves are allowed now.');

    if (state.game.turn !== state.userColor) {
      triggerBotReply();
    }
  }

  function cancelSetupMode() {
    boardUI.setEditMode(false);
    const snap = state.preSetupSnapshot;
    state.preSetupSnapshot = null;
    state.setupBoard = null;

    if (snap) {
      state.game = new ChessGame(snap.fen);
      state.initialFen = snap.initialFen;
      state.moveStack = snap.moveStack;
      state.sanHistory = snap.sanHistory;
      state.userEvalHistory = snap.userEvalHistory;
      state.userColor = snap.userColor;
    }

    state.mode = 'IDLE';
    boardUI.setLocked(false);
    renderAll();
    renderIdleCoach('Returned to your game.');
  }

  // ============================
  // Optional AI Coach (BYOK) UI
  // ============================

  function refreshAIButtonState() {
    if (!els.btnAISettings || !global.AICoach) return;
    const on = global.AICoach.isEnabled();
    els.btnAISettings.textContent = on ? 'AI Coach: ON' : 'AI Coach';
    els.btnAISettings.classList.toggle('btn-ai-on', on);
  }

  function openAIModal() {
    if (!global.AICoach) return;
    const cfg = global.AICoach.getConfig();
    els.aiEnableToggle.checked = cfg.enabled;
    els.aiKeyInput.value = cfg.apiKey;
    els.aiModelSelect.value = cfg.model;
    els.aiTestStatus.classList.add('hidden');
    els.aiModal.classList.remove('hidden');
  }

  function closeAIModal() {
    els.aiModal.classList.add('hidden');
  }

  async function handleTestAIKey() {
    if (!global.AICoach) return;
    els.btnAITest.disabled = true;
    els.aiTestStatus.className = 'ai-test-status';
    els.aiTestStatus.textContent = 'Testing connection...';
    els.aiTestStatus.classList.remove('hidden');

    const res = await global.AICoach.testConnection(els.aiKeyInput.value, els.aiModelSelect.value);
    els.btnAITest.disabled = false;
    els.aiTestStatus.className = `ai-test-status ${res.ok ? 'ok' : 'err'}`;
    els.aiTestStatus.textContent = res.message;
  }

  function handleSaveAISettings() {
    if (!global.AICoach) return;
    const key = els.aiKeyInput.value.trim();
    const enabled = els.aiEnableToggle.checked && Boolean(key);
    global.AICoach.saveConfig({
      enabled,
      apiKey: key,
      model: els.aiModelSelect.value
    });
    refreshAIButtonState();
    closeAIModal();
  }

  function handleClearAIKey() {
    if (!global.AICoach) return;
    global.AICoach.clearKey();
    els.aiKeyInput.value = '';
    els.aiEnableToggle.checked = false;
    els.aiTestStatus.className = 'ai-test-status ok';
    els.aiTestStatus.textContent = 'API key removed from this browser.';
    els.aiTestStatus.classList.remove('hidden');
    refreshAIButtonState();
  }

  document.addEventListener('DOMContentLoaded', init);
})(window);
