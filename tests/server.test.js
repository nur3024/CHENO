import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { WebSocket } from 'ws';

async function waitForServer(url, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health`);
      if (res.ok) return;
    } catch {}
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Server did not start in time');
}

function connectWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

function nextMessage(ws, predicate = () => true, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.off('message', onMsg);
      reject(new Error('Timed out waiting for WebSocket message'));
    }, timeoutMs);
    function onMsg(raw) {
      const msg = JSON.parse(raw.toString());
      if (predicate(msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(msg);
      }
    }
    ws.on('message', onMsg);
  });
}

test('Live server serves assets and executes real-time 2-player WebSocket match + abort', async () => {
  const port = 3456;
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}`;

  const proc = spawn('node', ['server/index.js'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(port) },
    stdio: 'ignore',
  });

  try {
    await waitForServer(baseUrl);

    // Check static assets
    for (const path of ['/', '/css/styles.css', '/js/app.js', '/js/pieces.js', '/js/tutorial.js', '/shared/chessEngine.js']) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 200, `Expected 200 for ${path}`);
    }

    const hostWs = await connectWs(wsUrl);
    const guestWs = await connectWs(wsUrl);

    // Host creates room
    const hostJoinedPromise = nextMessage(hostWs, (m) => m.type === 'ROOM_JOINED');
    hostWs.send(JSON.stringify({ type: 'CREATE_ROOM', name: 'Alice' }));
    const hostJoined = await hostJoinedPromise;
    assert.equal(hostJoined.code.length, 6);
    assert.equal(hostJoined.side, 'host');
    assert.equal(hostJoined.state.phase, 'WAITING');

    // Guest joins room
    const guestJoinedPromise = nextMessage(guestWs, (m) => m.type === 'ROOM_JOINED');
    const hostSyncPromise = nextMessage(hostWs, (m) => m.type === 'STATE_SYNC' && m.state.phase === 'PLAY_CARD');
    guestWs.send(JSON.stringify({ type: 'JOIN_ROOM', code: hostJoined.code, name: 'Bob' }));

    const [guestJoined, hostSync] = await Promise.all([guestJoinedPromise, hostSyncPromise]);
    assert.equal(guestJoined.side, 'guest');
    assert.equal(guestJoined.state.phase, 'PLAY_CARD');
    assert.equal(hostSync.state.viewer.hand.length, 5);
    assert.equal(hostSync.state.opponent.handCount, 5);

    // Heartbeat check
    const hbAckPromise = nextMessage(hostWs, (m) => m.type === 'HEARTBEAT_ACK');
    hostWs.send(JSON.stringify({ type: 'HEARTBEAT', code: hostJoined.code, side: 'host' }));
    const hbAck = await hbAckPromise;
    assert.ok(hbAck.serverTime > 0);

    // Host plays a card from their hand (find a number card if present, or any card)
    const card = hostSync.state.viewer.hand.find((c) => c.kind === 'number') || hostSync.state.viewer.hand[0];
    const guestAfterPlay = nextMessage(guestWs, (m) => m.type === 'STATE_SYNC');
    hostWs.send(JSON.stringify({ type: 'PLAY_CARD', cardId: card.id }));
    const gState = await guestAfterPlay;
    assert.ok(gState.state.phase !== 'WAITING');

    // Abort match -> both receive GAME_ABORTED
    const hostAbort = nextMessage(hostWs, (m) => m.type === 'GAME_ABORTED');
    const guestAbort = nextMessage(guestWs, (m) => m.type === 'GAME_ABORTED');
    hostWs.send(JSON.stringify({ type: 'ABORT_GAME' }));
    const [a1, a2] = await Promise.all([hostAbort, guestAbort]);
    assert.equal(a1.abortedBy, 'host');
    assert.equal(a2.abortedBy, 'host');

    hostWs.close();
    guestWs.close();
  } finally {
    proc.kill('SIGTERM');
  }
});
