# Contributing to CHENO

Thanks for helping keep **CHENO** alive and growing! Whether you are fixing a rules edge case, polishing the board UI, or proposing a new house rule, your contributions are welcome.

## Getting Started

1. Fork the repository and create a feature branch from `main`:
   ```bash
   git checkout -b feat/your-feature-name
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run the server locally:
   ```bash
   npm start
   ```
4. Run the test suite before and after your changes:
   ```bash
   npm test
   ```

## Guidelines

- **Shared Engine Purity:** Keep [`shared/chessEngine.js`](shared/chessEngine.js) compatible with both Node.js and browser ES modules (no Node-only imports inside `shared/`).
- **Tests Required:** Any change to chess rules, card targeting, fallback logic, or WebSocket room state should include tests in `tests/engine.test.js` or `tests/server.test.js`.
- **Keep PRs Focused:** Smaller, single-purpose pull requests are faster to review and merge.
- **No Unnecessary Dependencies:** CHENO intentionally uses a lean stack (`express`, `ws`, and Vanilla ES Modules).

## Good First Areas to Contribute

- Bot / AI opponent for single-player practice
- Optional blitz/rapid turn timers per room
- Spectator mode or post-game replay export
- Additional board themes, piece sets, or sound effects
