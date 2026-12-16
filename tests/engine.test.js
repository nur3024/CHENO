import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SIDES,
  createChessState,
  getLegalMovesForPiece,
  applyChessMove,
  getTargetedMoveOptions,
  isCardValidToHold,
  buildDeckForSide,
  swapOpponentPieces,
  undoPlayerLastMove,
} from '../shared/chessEngine.js';
import { GameManager } from '../server/gameManager.js';

test('Initial chess board has 32 pieces and valid starting pawn/knight moves', () => {
  const state = createChessState();
  // Host Knight on col 2 (row 7, col 1) has 2 moves (a3, c3)
  const knightMoves = getLegalMovesForPiece(state, 7, 1);
  assert.equal(knightMoves.length, 2);
  // Host Rook on col 1 (row 7, col 0) is blocked -> 0 moves
  const rookMoves = getLegalMovesForPiece(state, 7, 0);
  assert.equal(rookMoves.length, 0);
  // Host Pawn on col 5 (row 6, col 4) has 2 moves (e3, e4)
  const pawnMoves = getLegalMovesForPiece(state, 6, 4);
  assert.equal(pawnMoves.length, 2);
});

test('En passant and pawn promotion follow standard chess rules + Power Piece color targeting', () => {
  const state = createChessState();
  // Clear board for controlled test
  state.board = Array.from({ length: 8 }, () => Array(8).fill(null));
  state.board[7][4] = { id: 'wk', side: SIDES.HOST, type: 'K', hasMoved: false };
  state.board[0][4] = { id: 'bk', side: SIDES.GUEST, type: 'K', hasMoved: false };
  state.board[1][2] = { id: 'bp', side: SIDES.GUEST, type: 'P', hasMoved: false };
  state.board[3][3] = { id: 'wp', side: SIDES.HOST, type: 'P', hasMoved: true };

  // Guest double pushes pawn c7 -> c5
  const doublePush = getLegalMovesForPiece(state, 1, 2).find((m) => m.toRow === 3 && m.toCol === 2);
  assert.ok(doublePush?.isDoublePush);
  applyChessMove(state, doublePush);

  // Host pawn on d5 captures en passant onto c6
  const epMove = getLegalMovesForPiece(state, 3, 3).find((m) => m.isEnPassant);
  assert.ok(epMove);
  const epRes = applyChessMove(state, epMove);
  assert.equal(epRes.capturedPiece.id, 'bp');
  assert.equal(state.board[3][2], null);

  // Move host pawn from c6 -> c7 -> c8 promotion
  applyChessMove(state, { fromRow: 2, fromCol: 2, toRow: 1, toCol: 2 });
  const promoMove = getLegalMovesForPiece(state, 1, 2).find((m) => m.isPromotion);
  assert.ok(promoMove);
  applyChessMove(state, promoMove, 'Q');
  const promoted = state.board[0][2];
  assert.equal(promoted.type, 'Q');
  assert.equal(promoted.promoted, true);

  // Promoted Host Queen on Column 3 (col 2) must be targeted by Green 3 (Host Power Color), NOT Red 3 (Host Pawn Color)
  const green3 = getTargetedMoveOptions(state, SIDES.HOST, { kind: 'number', color: 'green', value: 3 });
  assert.equal(green3.isFallback, false);
  assert.equal(green3.targets.length, 1);
  assert.equal(green3.targets[0].piece.id, 'wp');

  const red3 = getTargetedMoveOptions(state, SIDES.HOST, { kind: 'number', color: 'red', value: 3 });
  assert.equal(red3.isFallback, true);
});

test('Castling works when path is clear and not through check', () => {
  const state = createChessState();
  state.board[7][5] = null;
  state.board[7][6] = null;
  const kingMoves = getLegalMovesForPiece(state, 7, 4);
  const castle = kingMoves.find((m) => m.isCastle === 'kingside');
  assert.ok(castle);
  applyChessMove(state, castle);
  assert.equal(state.board[7][6].type, 'K');
  assert.equal(state.board[7][5].type, 'R');
});

test('Number 9 explicitly targets the King regardless of column', () => {
  const state = createChessState();
  state.board[6][4] = null; // Clear e2 pawn so Host King on e1 has 1 move
  const res = getTargetedMoveOptions(state, SIDES.HOST, { kind: 'number', color: 'green', value: 9 });
  assert.equal(res.isFallback, false);
  assert.equal(res.targets.length, 1);
  assert.equal(res.targets[0].piece.type, 'K');
});

test('Fallback rule activates when targeted column has 0 legal moves and restricts to Rook/Knight/Bishop', () => {
  const state = createChessState();
  // Host Rook on Col 1 (a1) has 0 legal moves at game start
  const res = getTargetedMoveOptions(state, SIDES.HOST, { kind: 'number', color: 'green', value: 1 });
  assert.equal(res.isFallback, true);
  // Only Knights on b1 and g1 have legal moves among R/N/B
  assert.equal(res.targets.length, 2);
  assert.ok(res.targets.every((t) => ['R', 'N', 'B'].includes(t.piece.type)));
});

test('Valid card dealing never deals or holds unplayable number cards and decks have no duplicates', () => {
  const deck = buildDeckForSide(SIDES.HOST);
  const ids = new Set(deck.map((c) => c.id));
  assert.equal(ids.size, deck.length);

  const gm = new GameManager({ reshuffleDurationMs: 0, dealDurationMs: 0 });
  const { room } = gm.createRoom('Alice');
  gm.joinRoom(room.code, 'Bob');

  for (const card of room.players.host.hand) {
    assert.equal(isCardValidToHold(room.chess, SIDES.HOST, card), true);
  }
  for (const card of room.players.guest.hand) {
    assert.equal(isCardValidToHold(room.chess, SIDES.GUEST, card), true);
  }
});

test('Action cards: Skip, Reverse (Swap & Undo), Draw 2, Draw 4 (2 different pieces), Wild', () => {
  const gm = new GameManager({ reshuffleDurationMs: 0, dealDurationMs: 0 });
  const { room } = gm.createRoom('Alice');
  gm.joinRoom(room.code, 'Bob');

  // 1. SKIP: Host plays skip -> Guest skips chess move and goes straight to PLAY_CARD
  room.players.host.hand[0] = { id: 'h-skip', kind: 'action', action: 'skip', color: 'blue', label: 'SKIP' };
  gm.playCard(room, SIDES.HOST, 'h-skip');
  assert.equal(room.phase, 'PLAY_CARD');
  assert.equal(room.turnSide, SIDES.GUEST);

  // 2. DRAW 2: Guest plays draw2 -> Guest gets 1 free chess move -> then Host PLAY_CARD
  room.players.guest.hand[0] = { id: 'g-d2', kind: 'action', action: 'draw2', color: 'green', label: '+2' };
  gm.playCard(room, SIDES.GUEST, 'g-d2');
  assert.equal(room.phase, 'MOVE_PIECE');
  assert.equal(room.turnSide, SIDES.GUEST);
  gm.makeMove(room, SIDES.GUEST, { row: 1, col: 4 }, { row: 3, col: 4 });
  assert.equal(room.phase, 'PLAY_CARD');
  assert.equal(room.turnSide, SIDES.HOST);

  // 3. DRAW 4: Host plays draw4 -> Host gets 2 free moves using 2 DIFFERENT pieces
  room.players.host.hand[0] = { id: 'h-d4', kind: 'action', action: 'draw4', color: 'wild', label: '+4' };
  gm.playCard(room, SIDES.HOST, 'h-d4');
  assert.equal(room.phase, 'MOVE_PIECE');
  assert.equal(room.moveConstraint.remainingMoves, 2);
  gm.makeMove(room, SIDES.HOST, { row: 6, col: 4 }, { row: 4, col: 4 });
  assert.equal(room.phase, 'MOVE_PIECE');
  assert.equal(room.moveConstraint.remainingMoves, 1);
  // Attempting to move same piece again must fail
  assert.throws(() => gm.makeMove(room, SIDES.HOST, { row: 4, col: 4 }, { row: 3, col: 4 }));
  // Moving a different piece succeeds
  gm.makeMove(room, SIDES.HOST, { row: 7, col: 1 }, { row: 5, col: 2 });
  assert.equal(room.phase, 'PLAY_CARD');
  assert.equal(room.turnSide, SIDES.GUEST);

  // 4. REVERSE Option B (Undo Guest's own last move e7->e5)
  room.players.guest.hand[0] = { id: 'g-rev', kind: 'action', action: 'reverse', color: 'red', label: 'REVERSE' };
  gm.playCard(room, SIDES.GUEST, 'g-rev');
  assert.equal(room.phase, 'AWAIT_REVERSE_CHOICE');
  gm.chooseReverseOption(room, SIDES.GUEST, 'undo');
  assert.equal(room.chess.board[1][4]?.type, 'P');
  assert.equal(room.chess.board[3][4], null);
  assert.equal(room.phase, 'PLAY_CARD');
  assert.equal(room.turnSide, SIDES.HOST);

  // 5. WILD: Host chooses Yellow (Guest Pawns) -> Guest must move a pawn
  room.players.host.hand[0] = { id: 'h-wild', kind: 'wild', color: 'wild', label: 'WILD' };
  gm.playCard(room, SIDES.HOST, 'h-wild');
  assert.equal(room.phase, 'AWAIT_WILD_COLOR');
  gm.chooseWildColor(room, SIDES.HOST, 'yellow');
  assert.equal(room.phase, 'MOVE_PIECE');
  assert.equal(room.turnSide, SIDES.GUEST);
  const { targets } = gm.getActiveMoveTargets(room);
  assert.ok(targets.every((t) => t.piece.type === 'P'));

  // Guest moves a pawn -> enters PLAY_CARD, then tests REVERSE Option A (Swap 2 opponent pieces)
  gm.makeMove(room, SIDES.GUEST, { row: 1, col: 0 }, { row: 2, col: 0 });
  assert.equal(room.phase, 'PLAY_CARD');
  room.players.guest.hand[0] = { id: 'g-rev2', kind: 'action', action: 'reverse', color: 'red', label: 'REVERSE' };
  gm.playCard(room, SIDES.GUEST, 'g-rev2');
  gm.chooseReverseOption(room, SIDES.GUEST, 'swap');
  assert.equal(room.phase, 'AWAIT_REVERSE_SWAP');
  const prevA = room.chess.board[7][0];
  const prevB = room.chess.board[7][3];
  gm.submitReverseSwap(room, SIDES.GUEST, { row: 7, col: 0 }, { row: 7, col: 3 });
  assert.equal(room.chess.board[7][0].id, prevB.id);
  assert.equal(room.chess.board[7][3].id, prevA.id);
  assert.equal(room.phase, 'PLAY_CARD');
  assert.equal(room.turnSide, SIDES.HOST);
});

test('Batch-of-5 depletion shrinks hand 5->4->3->2->1->0 and only then deals next batch of 5', () => {
  const gm = new GameManager({ reshuffleDurationMs: 0, dealDurationMs: 0 });
  const { room } = gm.createRoom('Alice');
  gm.joinRoom(room.code, 'Bob');

  assert.equal(room.players.host.hand.length, 5);
  assert.equal(room.players.guest.hand.length, 5);

  // Give Host 5 skip cards so we can rapidly verify batch depletion 5->4->3->2->1->next batch of 5
  const skipHand = (prefix) => [0, 1, 2, 3, 4].map((i) => ({
    id: `${prefix}-skip-${i}`,
    kind: 'action',
    action: 'skip',
    color: prefix === 'h' ? 'blue' : 'green',
    label: 'SKIP',
  }));
  room.players.host.hand = skipHand('h');
  room.players.guest.hand = skipHand('g');

  // Turn 1: Host plays card #1 -> hand shrinks to 4
  gm.playCard(room, SIDES.HOST, 'h-skip-0');
  assert.equal(room.players.host.hand.length, 4);
  gm.playCard(room, SIDES.GUEST, 'g-skip-0');
  assert.equal(room.players.guest.hand.length, 4);

  // Play cards #2, #3, #4 -> hands shrink 3 -> 2 -> 1
  gm.playCard(room, SIDES.HOST, 'h-skip-1');
  assert.equal(room.players.host.hand.length, 3);
  gm.playCard(room, SIDES.GUEST, 'g-skip-1');
  gm.playCard(room, SIDES.HOST, 'h-skip-2');
  assert.equal(room.players.host.hand.length, 2);
  gm.playCard(room, SIDES.GUEST, 'g-skip-2');
  gm.playCard(room, SIDES.HOST, 'h-skip-3');
  assert.equal(room.players.host.hand.length, 1);
  gm.playCard(room, SIDES.GUEST, 'g-skip-3');
  assert.equal(room.players.guest.hand.length, 1);

  // Playing last (5th) card hits 0 -> immediately deals next batch of 5 from Host's drawPile
  const drawBefore = room.players.host.drawPile.length;
  gm.playCard(room, SIDES.HOST, 'h-skip-4');
  assert.equal(room.players.host.hand.length, 5);
  assert.equal(room.players.host.drawPile.length, drawBefore - 5);
  // Guest's hand was NOT affected (still 1 card left in batch)
  assert.equal(room.players.guest.hand.length, 1);
});

test('Mid-game deck reshuffle triggers pause when batch hits 0 and restores cards back into hand', async () => {
  const gm = new GameManager({ reshuffleDurationMs: 40, dealDurationMs: 20 });
  const { room } = gm.createRoom('Alice');
  gm.joinRoom(room.code, 'Bob');

  // Empty Host's drawPile, put 6 valid cards into discardPile, leave 1 card in hand
  room.players.host.discardPile = room.players.host.drawPile.splice(0, 6);
  room.players.host.drawPile = [];
  room.players.host.hand = [{ id: 'h-num', kind: 'number', color: 'yellow', value: 5, label: '5' }];

  gm.playCard(room, SIDES.HOST, 'h-num');
  assert.equal(room.phase, 'RESHUFFLE');
  assert.ok(room.reshuffleInfo);

  await new Promise((r) => setTimeout(r, 120));
  assert.equal(room.phase, 'MOVE_PIECE');
  assert.equal(room.turnSide, SIDES.GUEST);
  assert.equal(room.players.host.hand.length, 5);
});

test('Capturing the opponent King ends the match immediately', () => {
  const gm = new GameManager({ reshuffleDurationMs: 0, dealDurationMs: 0 });
  const { room } = gm.createRoom('Alice');
  gm.joinRoom(room.code, 'Bob');

  // Place Host Queen directly threatening Guest King
  room.chess.board[1][4] = null;
  room.chess.board[3][4] = { id: 'host-Q-test', side: SIDES.HOST, type: 'Q', hasMoved: true };
  room.players.host.hand[0] = { id: 'h-d2-win', kind: 'action', action: 'draw2', color: 'blue', label: '+2' };

  gm.playCard(room, SIDES.HOST, 'h-d2-win');
  gm.makeMove(room, SIDES.HOST, { row: 3, col: 4 }, { row: 0, col: 4 });
  assert.equal(room.phase, 'GAME_OVER');
  assert.equal(room.chess.winner, SIDES.HOST);
  assert.equal(room.chess.winReason, 'king_captured');
});
