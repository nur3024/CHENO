import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { GameManager } from './gameManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 3000);

function getLanUrls(port) {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(ifaces)) {
    for (const addr of ifaces[name] || []) {
      if (addr.family === 'IPv4' && !addr.internal) {
        ips.push(addr.address);
      }
    }
  }
  return {
    port,
    ips,
    primaryIp: ips[0] || null,
    urls: ips.map((ip) => `http://${ip}:${port}`),
  };
}

const app = express();
app.use(express.json());
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.static(path.join(ROOT_DIR, 'public')));
app.use('/shared', express.static(path.join(ROOT_DIR, 'shared')));

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: gameManager.rooms.size, app: 'cheno' });
});

app.get('/api/lan-info', (_req, res) => {
  res.json(getLanUrls(PORT));
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server });

// Map roomCode -> { host: Set<WebSocket>, guest: Set<WebSocket> }
const roomSockets = new Map();

const gameManager = new GameManager({
  reshuffleDurationMs: 4500,
  dealDurationMs: 1000,
  onStateChange: (room) => broadcastRoomState(room),
});

function registerSocket(code, side, ws) {
  if (!roomSockets.has(code)) {
    roomSockets.set(code, { host: new Set(), guest: new Set() });
  }
  const entry = roomSockets.get(code);
  entry[side].add(ws);
  ws._chenoRoom = code;
  ws._chenoSide = side;
}

function unregisterSocket(ws) {
  const code = ws._chenoRoom;
  const side = ws._chenoSide;
  if (!code || !side) return;
  const entry = roomSockets.get(code);
  if (!entry) return;
  entry[side].delete(ws);

  if (entry[side].size === 0) {
    const room = gameManager.setDisconnected(code, side);
    if (room) broadcastRoomState(room);
  }
  if (entry.host.size === 0 && entry.guest.size === 0) {
    // Keep room alive briefly for reconnects, or clean up stale empty rooms in heartbeat loop
  }
}

function sendJson(ws, payload) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomState(room, extra = null) {
  const entry = roomSockets.get(room.code);
  if (!entry) return;
  for (const side of ['host', 'guest']) {
    if (!room.players[side]) continue;
    const state = gameManager.serializeForPlayer(room, side);
    for (const ws of entry[side]) {
      sendJson(ws, { type: 'STATE_SYNC', state, ...(extra || {}) });
    }
  }
}

function broadcastToRoom(code, payload) {
  const entry = roomSockets.get(code);
  if (!entry) return;
  for (const side of ['host', 'guest']) {
    for (const ws of entry[side]) {
      sendJson(ws, payload);
    }
  }
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      sendJson(ws, { type: 'ERROR', message: 'Invalid message format.' });
      return;
    }

    try {
      switch (msg.type) {
        case 'CREATE_ROOM': {
          const { room, side, token } = gameManager.createRoom(msg.name);
          registerSocket(room.code, side, ws);
          sendJson(ws, {
            type: 'ROOM_JOINED',
            code: room.code,
            side,
            token,
            state: gameManager.serializeForPlayer(room, side),
          });
          break;
        }

        case 'JOIN_ROOM': {
          const { room, side, token } = gameManager.joinRoom(msg.code, msg.name);
          registerSocket(room.code, side, ws);
          sendJson(ws, {
            type: 'ROOM_JOINED',
            code: room.code,
            side,
            token,
            state: gameManager.serializeForPlayer(room, side),
          });
          broadcastRoomState(room, { event: 'PLAYER_JOINED' });
          break;
        }

        case 'RECONNECT': {
          const { room, side } = gameManager.reconnectPlayer(msg.code, msg.token);
          registerSocket(room.code, side, ws);
          sendJson(ws, {
            type: 'ROOM_JOINED',
            code: room.code,
            side,
            token: msg.token,
            state: gameManager.serializeForPlayer(room, side),
          });
          broadcastRoomState(room);
          break;
        }

        case 'HEARTBEAT': {
          const code = ws._chenoRoom || msg.code;
          const side = ws._chenoSide || msg.side;
          if (code && side) {
            const room = gameManager.recordHeartbeat(code, side);
            sendJson(ws, { type: 'HEARTBEAT_ACK', serverTime: Date.now() });
            if (room) {
              // Lightweight heartbeat status update
              const entry = roomSockets.get(room.code);
              if (entry) {
                const now = Date.now();
                for (const viewerSide of ['host', 'guest']) {
                  const oppSide = viewerSide === 'host' ? 'guest' : 'host';
                  const opp = room.players[oppSide];
                  for (const sock of entry[viewerSide]) {
                    sendJson(sock, {
                      type: 'HEARTBEAT_STATUS',
                      opponentConnected: Boolean(opp?.connected),
                      opponentHeartbeatAgoMs: opp ? Math.max(0, now - opp.lastHeartbeat) : null,
                    });
                  }
                }
              }
            }
          }
          break;
        }

        case 'PLAY_CARD': {
          const room = requirePlayerRoom(ws);
          gameManager.playCard(room, ws._chenoSide, msg.cardId);
          broadcastRoomState(room, { event: 'CARD_PLAYED', by: ws._chenoSide });
          break;
        }

        case 'CHOOSE_WILD_COLOR': {
          const room = requirePlayerRoom(ws);
          gameManager.chooseWildColor(room, ws._chenoSide, msg.color);
          broadcastRoomState(room, { event: 'WILD_CHOSEN', by: ws._chenoSide, color: msg.color });
          break;
        }

        case 'CHOOSE_REVERSE_OPTION': {
          const room = requirePlayerRoom(ws);
          gameManager.chooseReverseOption(room, ws._chenoSide, msg.option);
          broadcastRoomState(room, { event: 'REVERSE_CHOSEN', by: ws._chenoSide, option: msg.option });
          break;
        }

        case 'SUBMIT_REVERSE_SWAP': {
          const room = requirePlayerRoom(ws);
          gameManager.submitReverseSwap(room, ws._chenoSide, msg.posA, msg.posB);
          broadcastRoomState(room, { event: 'REVERSE_SWAPPED', by: ws._chenoSide });
          break;
        }

        case 'MAKE_MOVE': {
          const room = requirePlayerRoom(ws);
          gameManager.makeMove(room, ws._chenoSide, msg.from, msg.to, msg.promotionType);
          broadcastRoomState(room, { event: 'MOVE_MADE', by: ws._chenoSide });
          break;
        }

        case 'ABORT_GAME': {
          const room = requirePlayerRoom(ws);
          const info = gameManager.abortGame(room, ws._chenoSide);
          broadcastToRoom(room.code, {
            type: 'GAME_ABORTED',
            abortedBy: info.abortedBy,
            abortedByName: info.abortedByName,
          });
          // Clean up room after abort returns both players to menu
          gameManager.rooms.delete(room.code);
          roomSockets.delete(room.code);
          break;
        }

        case 'LEAVE_ROOM': {
          const code = ws._chenoRoom;
          unregisterSocket(ws);
          ws._chenoRoom = null;
          ws._chenoSide = null;
          if (code) {
            const room = gameManager.getRoom(code);
            if (room && room.phase === 'WAITING') {
              gameManager.rooms.delete(code);
              roomSockets.delete(code);
            }
          }
          break;
        }

        case 'REQUEST_REMATCH': {
          const room = requirePlayerRoom(ws);
          const restarted = gameManager.requestRematch(room, ws._chenoSide);
          broadcastRoomState(room, { event: restarted ? 'REMATCH_STARTED' : 'REMATCH_VOTED' });
          break;
        }

        default:
          sendJson(ws, { type: 'ERROR', message: `Unknown action: ${msg.type}` });
      }
    } catch (err) {
      sendJson(ws, { type: 'ERROR', message: err.message || 'Action failed.' });
    }
  });

  ws.on('close', () => {
    unregisterSocket(ws);
  });
});

function requirePlayerRoom(ws) {
  const code = ws._chenoRoom;
  const side = ws._chenoSide;
  if (!code || !side) throw new Error('Not currently connected to a room.');
  const room = gameManager.getRoom(code);
  if (!room) throw new Error('Room no longer exists.');
  return room;
}

// 2-second heartbeat monitor & stale room sweep
const HEARTBEAT_INTERVAL_MS = 2000;
const HEARTBEAT_STALE_MS = 7000;
const ROOM_EXPIRE_MS = 30 * 60 * 1000;

setInterval(() => {
  const now = Date.now();
  for (const [code, room] of gameManager.rooms.entries()) {
    let changed = false;
    for (const side of ['host', 'guest']) {
      const p = room.players[side];
      if (!p) continue;
      if (p.connected && now - p.lastHeartbeat > HEARTBEAT_STALE_MS) {
        p.connected = false;
        changed = true;
      }
    }
    if (changed) broadcastRoomState(room);

    const hostConnected = room.players.host?.connected;
    const guestConnected = room.players.guest?.connected;
    if (!hostConnected && !guestConnected && now - room.createdAt > ROOM_EXPIRE_MS) {
      if (room.reshuffleTimer) clearTimeout(room.reshuffleTimer);
      gameManager.rooms.delete(code);
      roomSockets.delete(code);
    }
  }
}, HEARTBEAT_INTERVAL_MS);

server.listen(PORT, '0.0.0.0', () => {
  const lan = getLanUrls(PORT);
  console.log(`CHENO server running at http://localhost:${PORT}`);
  if (lan.urls.length > 0) {
    console.log(`Same-WiFi URL(s): ${lan.urls.join(', ')}`);
  }
});
