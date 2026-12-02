# Chess Coach — Feature Roadmap & Priorities

Live App: https://mridulgupta9.github.io/chess-coach/  
Repository: https://github.com/mridulgupta9/chess-coach

---

## Shipped (v1 – v2)

- [x] **Interactive SVG Chessboard** — Legal move enforcement (castling, en passant, promotion, check/mate/stalemate), evaluation bar, move history, and board flip.
- [x] **Local MultiPV Search Engine** — Offline alpha-beta + quiescence search returning top 3 opponent lines and 3 bot difficulty levels (`Beginner`, `Club`, `Strong`).
- [x] **Mistake & Blunder Interception** — Configurable sensitivity (`Blunders ≥ 2.0`, `Mistakes ≥ 1.0`, `Strict ≥ 0.6`), plain-English "Why this move is risky" explanation, and **Reset & Try Again**.
- [x] **Plain-English Step-by-Step Playback** — Playback banner below the board with `◀ Prev`, `Next ▶`, `Auto-Play` (`Slow`/`Normal`), SVG arrows, and move-by-move narration.
- [x] **Opponent's Plans Preview** — Inspect the other side's top 2–3 ideas at any moment.
- [x] **10 Grouped Scenarios** — `Standard Game`, `Beginner` (Hanging Piece Trap, Scholar's Mate Defense, Back-Rank Mate Danger, Castle to Safety), `Intermediate` (Knight Fork Alert, Pin & Win, Discovered Attack), and `Advanced` (Passed Pawn Race, King-Side Attack).
- [x] **Interactive Glossary** — 14 beginner-friendly terms (including **Stalemate** and **Control the Center**), inline clickable chips in coach explanations, and **Highlight on Board** for spatial concepts.
- [x] **Threat Vision** — Highlights undefended/outnumbered pieces in pulsing red, defended-but-attacked pieces in amber, and shows a live status summary below the board.
- [x] **2-Step `Suggest Move` → `Play It For Me`** — Draws a green arrow with an explanation first, then optionally plays the move for you.
- [x] **Passive Drift Alert** — Warns when 3–4 "safe" passive moves quietly lose `≥ 1.4` pawns of advantage.
- [x] **Interactive Board Editor (`Setup Board`)** — Start from `Original Fill` or `Empty Board`, drag pieces freely or click any square to place/remove, validate legality, and start coaching from any custom position.
- [x] **Stockfish Web Worker Engine (v3)** — Runs Stockfish 10 off the main UI thread (zero freezes) with depth 11+ analysis and FEN caching.
- [x] **Win-Probability Coaching & "Why?" Button (v3)** — Live `Win %` bar and pill, calibrated Win-% blunder detection, and an on-demand *"Why did my win chance drop?"* button for smaller dips.
- [x] **Why Opponent Played That Move** — Instant before/after board diff explaining what the opponent's last move just attacked, defended, or uncovered, with a toggleable threat arrow.
- [x] **Live HTTPS Hosting** — Deployed on GitHub Pages.

---

## P0 — High Priority (Next Up)

- [ ] **Danger Zones Overlay** — Toggleable view showing empty squares controlled by the opponent so beginners don't accidentally step into a free capture.
- [ ] **Scenario Goals & Progress Streak** — Clear win/defense goal per drill (e.g., *"Survive 5 moves without blundering"*) and a *"Mistakes Fixed"* counter.
- [ ] **Tactile Sound Effects** — Lightweight Web Audio API chimes for move, capture, check, castling, and blunder alert (with a Mute toggle).
- [ ] **Mobile Touch Drag-and-Drop in Setup Board** — Add pointer/touch drag support alongside tap-to-place so dragging pieces works smoothly on phones.

---

## P1 — Coaching & Engine Upgrades

- [x] **Stockfish Worker Integration** — Shipped in v3 (`js/stockfish-worker.js` + `js/vendor/stockfish.js`).
- [x] **Optional AI Coach Mode** — Shipped BYOK Gemini API (`gemini-2.5-flash`) integration in `js/ai-coach.js`, grounded in Stockfish + board facts with instant rule-based fallback.
- [ ] **FEN / PGN Import & Export** — Paste a FEN/PGN directly into `Setup Board` or copy a game to review elsewhere.
- [ ] **Guided Opening Trainer** — Interactive first-5-moves trainer for popular beginner openings (Italian Game, London System, Sicilian Defense).

---

## P2 — Mobile & APK Packaging

- [ ] **PWA Support (Installable Web App)** — Add `manifest.json` + Service Worker so Android/iOS users can *"Add to Home Screen"* and play 100% offline.
- [ ] **Android `.apk` Build via Capacitor** — Wrap the web app with Capacitor to produce a standalone installable Android APK.

---

## Backlog / Ideas

- [ ] **Personal Mistake Journal** — Automatically save positions where you blundered so you can re-drill them later.
- [ ] **Post-Game Summary Card** — End-of-game accuracy breakdown (Blunders, Mistakes, Great Moves, and top takeaway).
