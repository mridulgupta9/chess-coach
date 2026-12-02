/**
 * Optional BYOK (Bring Your Own Key) Gemini AI Coach.
 * Grounded strictly in Stockfish lines, win probability, and board-fact analyzer output.
 * Stores API key only in browser localStorage. Exposes window.AICoach.
 */
(function (global) {
  'use strict';

  const STORAGE_KEY = 'chess_coach_ai_settings';

  function getConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          enabled: Boolean(parsed.enabled),
          apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey.trim() : '',
          model: parsed.model || 'gemini-2.5-flash'
        };
      }
    } catch (_) {
      // Ignore storage errors
    }
    return { enabled: false, apiKey: '', model: 'gemini-2.5-flash' };
  }

  function saveConfig(cfg) {
    const clean = {
      enabled: Boolean(cfg.enabled),
      apiKey: typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '',
      model: cfg.model || 'gemini-2.5-flash'
    };
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(clean));
    } catch (_) {
      // Ignore storage errors
    }
    return clean;
  }

  function clearKey() {
    const cur = getConfig();
    return saveConfig({ ...cur, enabled: false, apiKey: '' });
  }

  function isEnabled() {
    const cfg = getConfig();
    return Boolean(cfg.enabled && cfg.apiKey);
  }

  async function callGemini(prompt, maxOutputTokens, overrideConfig) {
    const cfg = overrideConfig || getConfig();
    if (!cfg.apiKey) return null;

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.4,
            maxOutputTokens: maxOutputTokens || 180
          }
        })
      });

      clearTimeout(timer);
      if (!res.ok) return null;

      const data = await res.json();
      const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      return text ? text.trim() : null;
    } catch (_) {
      clearTimeout(timer);
      return null;
    }
  }

  async function testConnection(apiKey, model) {
    const key = (apiKey || '').trim();
    if (!key) return { ok: false, message: 'Please paste an API key first.' };

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model || 'gemini-2.5-flash')}:generateContent?key=${encodeURIComponent(key)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'Reply with exactly: OK' }] }],
          generationConfig: { maxOutputTokens: 10 }
        })
      });
      clearTimeout(timer);
      if (res.ok) {
        return { ok: true, message: 'Connected! Your Gemini API key works.' };
      }
      const errData = await res.json().catch(() => null);
      const errMsg = errData?.error?.message || `HTTP ${res.status}`;
      return { ok: false, message: `Connection failed: ${errMsg}` };
    } catch (err) {
      clearTimeout(timer);
      return { ok: false, message: `Network error: ${err.message || 'timeout'}` };
    }
  }

  async function explainMistake(info) {
    const side = info.userColor === 'w' ? 'White' : 'Black';
    const oppLinesText = (info.opponentLines || [])
      .slice(0, 3)
      .map((s, i) => `${i + 1}. ${s.lineText} (${s.title})`)
      .join('\n');

    const prompt = [
      'You are a friendly, concise chess coach talking to a beginner/intermediate player.',
      'ONLY reference the verified facts and Stockfish lines below. Do NOT invent moves or pieces.',
      `Player side: ${side}`,
      `Position before move (FEN): ${info.fenBefore}`,
      `Player played: ${info.userSan} (Win chance went from ${info.winProbBefore}% to ${info.winProbAfter}%)`,
      `Better move according to Stockfish: ${info.betterSan || 'N/A'}`,
      `Detected tactical fact: ${info.ruleWhyBad}`,
      `Top opponent continuations:\n${oppLinesText}`,
      'Write 2-3 clear, encouraging sentences explaining the strategic/tactical idea behind why the move loses chances and what to watch out for next.'
    ].join('\n');

    return callGemini(prompt, 180);
  }

  async function explainBotMove(info) {
    const oppSide = info.userColor === 'w' ? 'Black' : 'White';
    const prompt = [
      'You are a friendly, concise chess coach helping a learner understand what the opponent just did.',
      'ONLY use the verified facts below. Do NOT invent moves or squares.',
      `Opponent (${oppSide}) just played: ${info.botSan}`,
      `Position after move (FEN): ${info.fenAfter}`,
      `Observed board facts: ${(info.ruleReasons || []).join('; ')}`,
      'In 1-2 short, plain-English sentences, explain the opponent\'s strategic idea and what the learner should consider next.'
    ].join('\n');

    return callGemini(prompt, 140);
  }

  async function explainSuggestion(info) {
    const side = info.userColor === 'w' ? 'White' : 'Black';
    const prompt = [
      'You are a friendly, concise chess coach.',
      'ONLY use the verified facts below. Do NOT invent moves.',
      `Player (${side}) is looking at this position (FEN): ${info.fen}`,
      `Stockfish recommends: ${info.bestSan}`,
      `Plain-English move: ${info.narration}`,
      `Key reason: ${info.ruleWhyGood}`,
      'In 2 short sentences, explain why this is an active, strong plan for the player.'
    ].join('\n');

    return callGemini(prompt, 140);
  }

  global.AICoach = {
    getConfig,
    saveConfig,
    clearKey,
    isEnabled,
    testConnection,
    explainMistake,
    explainBotMove,
    explainSuggestion
  };
})(window);
