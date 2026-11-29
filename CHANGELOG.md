# Changelog

All notable changes to **CHENO** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-11-28

### Added
- Shared Chess & CHENO rules engine (`shared/chessEngine.js`) with standard chess movement, castling, en passant, pawn promotion, column/row color targeting, number `9` King targeting, valid card dealing, and Fallback Rule.
- Real-time WebSocket server and room manager (`server/index.js`, `server/gameManager.js`) with 6-character join codes, invite links, reconnect tokens, 2-second heartbeats, rematch voting, and live match abort.
- UNO Action & Wild card mechanics: `Skip`, `Reverse` (swap 2 opponent pieces or undo own last move), `Draw 2`, `Draw 4` (2 free moves with 2 different pieces), and `Wild` color picker.
- Single-pass 23-card decks per player with Mid-Game Deck Reshuffle Break.
- Responsive web client (`public/`) with stylized pieces, Web Audio sound effects, interactive 5-step tutorial, settings modal (Sound, Flip Board for Guest, Colorblind Zone Badges), and Local 2-Player Same-Screen mode.
- Unit and integration test suites (`tests/engine.test.js`, `tests/server.test.js`).
