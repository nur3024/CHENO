# CHENO — Chess × UNO Hybrid

**Chess Spatial Tactics × UNO Target Dictation**

A real-time, 2-player web strategy game where every chess move is gated—or disrupted—by the UNO-style card your opponent plays against you.

![Node.js](https://img.shields.io/badge/Node.js-%E2%89%A518-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-4.21-000000?logo=express&logoColor=white)
![WebSockets](https://img.shields.io/badge/WebSockets-ws-010101)
![Zero Build](https://img.shields.io/badge/Frontend-Vanilla_ES_Modules-F7DF1E)
![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)

<!-- Once pushed to GitHub, replace YOUR_USERNAME/cheno with your repository path to enable the live CI badge:
[![CI](https://github.com/YOUR_USERNAME/cheno/actions/workflows/ci.yml/badge.svg)](https://github.com/YOUR_USERNAME/cheno/actions/workflows/ci.yml)
-->

---

## Why CHENO?

In regular chess, you choose any legal move on the board. In **CHENO**, your opponent plays a card from their hand to **dictate which of your pieces you are allowed to move**—forcing awkward defenses, blocking your best plans, or triggering wild tactical swings with **Skip**, **Reverse**, **Draw 2**, **Draw 4**, and **Wild** cards.

Capture the opponent's **King** to win immediately.

---

## Features

- **Real-Time Online Multiplayer:** Create a private room with a 6-character join code or shareable invite link, backed by WebSockets, reconnect tokens, and a 2-second heartbeat monitor.
- **Local 2-Player Mode (Same Screen):** Play head-to-head on a single device straight from the lobby.
- **Full Chess & CHENO Rules Engine:** Shared ES-module engine ([`shared/chessEngine.js`](shared/chessEngine.js)) handling standard chess moves, castling, en passant, pawn promotion, column/row card targeting, smart hand hygiene, and the **Fallback Rule**.
- **Interactive How-to-Play Tutorial:** Built-in 5-step mini-board walkthrough accessible from the main menu.
- **Tactical UI & Accessibility:**
  - 15% / 60% / 25% viewport layout with opponent status, capture rack, live action feed, and 5-card hand.
  - Stylized pieces, Web Audio sound effects, and live target-square highlights.
  - Settings modal with **Sound toggle**, **Flip Board for Guest**, and **Colorblind Zone Badges**.
- **Zero-Build Stack:** Pure Node.js + Express + `ws` backend with Vanilla JS ES modules on the frontend.

---

## How CHENO Works

### 1. Color Zone Mapping

Each player's outer two ranks are color-coded:

| Side | Row / Piece Group | Zone Color |
| :--- | :--- | :--- |
| **Host (White)** | Rank 1 — Power Pieces (and promoted pawns) | **Green** |
| **Host (White)** | Rank 2 — Pawns | **Red** |
| **Guest (Black)** | Rank 7 — Pawns | **Yellow** |
| **Guest (Black)** | Rank 8 — Power Pieces (and promoted pawns) | **Blue** |

### 2. Turn Flow & Card Targeting

1. **Card Phase:** The active attacker plays one card from their 5-card hand to target the defender.
   - **Number Cards (`1–8`):** Target column `1–8` (left to right) combined with the defender's **Power** or **Pawn** color.
   - **Number `9` (King):** Targets the defender's **King**, regardless of which column it stands on.
   - **Hand Hygiene:** Players are never dealt—and do not hold—number cards that point to zero legal moves.
   - **Fallback Rule:** If a targeted column is completely blocked (0 legal moves), the defender may instead move a **Rook**, **Knight**, or **Bishop** (excluding Queen and Pawns).
2. **Move Phase:** The defender makes the dictated chess move (or free move/skip depending on the Action card).
3. **Win Condition:** Capturing the opponent's King ends the match immediately.

### 3. Action & Wild Cards

Each player draws from a single-pass deck of **23 unique cards** (18 number cards + 5 special cards). When both hand and draw pile run empty, a **Mid-Game Deck Reshuffle Break** (4.5s shuffle + 1s deal) resets the deck.

| Card | Effect |
| :--- | :--- |
| **Skip** | Cancels the opponent's move and returns play. |
| **Reverse** | Choose **Option A** (swap 2 of your opponent's pieces) or **Option B** (undo your own last chess move). |
| **Draw 2 (`+2`)** | Grants **1 free chess move** with any legal piece. |
| **Draw 4 (`+4`)** | Grants **2 free chess moves** using **2 different pieces**. |
| **Wild** | Choose any of the opponent's color zones via a live color picker. |

---

## Quick Start

### Prerequisites

- **Node.js** `18+` (tested on Node `20` and `22`)
- **npm**

### Install & Run Locally

```bash
git clone <your-repo-url>
cd cheno
npm install
npm start
```

Open **`http://localhost:3000`** in two browser tabs/windows—or share your 6-character join code / invite link with a friend on the same network (or deployed URL).

### Run Tests

```bash
npm test
```

Health check endpoint:

```bash
curl http://localhost:3000/api/health
```

### Environment Variables

| Variable | Default | Description |
| :--- | :--- | :--- |
| `PORT` | `3000` | HTTP and WebSocket server port |

---

## Deploy Online (Keep It Playable Anywhere)

Because CHENO uses a live Node.js + WebSocket server (`server/index.js`), deploy it on any Node/Docker host rather than static-only hosting:

- **Docker:**
  ```bash
  docker build -t cheno .
  docker run -p 3000:3000 cheno
  ```
- **Render / Railway / Fly.io:** Connect your GitHub repository, set the start command to `npm start` (or use the included [`Dockerfile`](Dockerfile)), and expose port `3000` (or the platform's `PORT` env var).

---

## Project Structure

```text
cheno/
├── shared/
│   └── chessEngine.js        # Shared Chess & CHENO rules engine (Node + Browser ESM)
├── server/
│   ├── index.js              # Express static server, /api/health, WebSocket router & 2s heartbeat
│   └── gameManager.js        # Room lifecycle, turn state machine, deck reshuffle & rematch voting
├── public/
│   ├── index.html            # Main menu, lobby, tutorial, active board & modals
│   ├── css/styles.css        # Responsive layout, board zones, shaders & animations
│   └── js/
│       ├── app.js            # Client WebSocket controller & UI state
│       ├── localGame.js      # Local 2-player (same screen) game controller
│       ├── pieces.js         # Stylized chess piece SVG rendering
│       ├── sound.js          # Web Audio API sound effects
│       └── tutorial.js       # 5-step interactive How-to-Play mini-board
└── tests/
    ├── engine.test.js        # Rules engine unit tests
    └── server.test.js        # HTTP + live WebSocket integration tests
```

---

## Contributing & Roadmap

Contributions, bug reports, and house-rule ideas are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) to get started.

Ideas on the radar:
- [ ] Single-player vs. Bot / AI opponent
- [ ] Spectator mode & shareable match replays
- [ ] Optional turn timers (blitz / rapid presets)
- [ ] Custom house-rule toggles in lobby (e.g., stacked `+2`/`+4`, custom deck sizes)
- [ ] Custom themes & sound packs

---

## License

Released under the [MIT License](LICENSE).
