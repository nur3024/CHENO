import crypto from 'node:crypto';
import {
  SIDES,
  PIECE_NAMES,
  TARGET_COLORS_BY_DEFENDER,
  COLOR_META,
  opponentOf,
  squareName,
  createChessState,
  getLegalMovesForPiece,
  getAllMoveablePieces,
  applyChessMove,
  swapOpponentPieces,
  undoPlayerLastMove,
  getTargetedMoveOptions,
  isCardValidToHold,
  buildDeckForSide,
  shuffleArray,
  isSideInCheck,
  countSidePieces,
} from '../shared/chessEngine.js';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const HAND_SIZE = 5;

export class GameManager {
  constructor({ reshuffleDurationMs = 4500, dealDurationMs = 1000, onStateChange = null } = {}) {
    this.rooms = new Map();
    this.reshuffleDurationMs = reshuffleDurationMs;
    this.dealDurationMs = dealDurationMs;
    this.onStateChange = onStateChange;
  }

  generateRoomCode() {
    for (let attempt = 0; attempt < 25; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    throw new Error('Failed to generate unique room code');
  }

  createRoom(hostName = 'Host') {
    const code = this.generateRoomCode();
    const hostToken = crypto.randomBytes(12).toString('hex');
    const now = Date.now();

    const room = {
      code,
      createdAt: now,
      phase: 'WAITING', // WAITING | PLAY_CARD | AWAIT_WILD_COLOR | AWAIT_REVERSE_CHOICE | AWAIT_REVERSE_SWAP | MOVE_PIECE | RESHUFFLE | GAME_OVER
      turnSide: SIDES.HOST,
      turnNumber: 1,
      chess: createChessState(),
      players: {
        host: {
          side: SIDES.HOST,
          name: sanitizeName(hostName, 'Host'),
          token: hostToken,
          connected: true,
          lastHeartbeat: now,
          hand: [],
          drawPile: [],
          discardPile: [],
          rematchReady: false,
        },
        guest: null,
      },
      activeCard: null,
      chosenWildColor: null,
      moveConstraint: null, // { type: 'card' | 'free', remainingMoves: number, excludedPieceId: string | null }
      pendingAfterReshuffle: null,
      reshuffleInfo: null,
      reshuffleTimer: null,
      actionFeed: [],
      lastBoardHighlight: null,
      stats: createInitialStats(now),
    };

    this.rooms.set(code, room);
    return { room, side: SIDES.HOST, token: hostToken };
  }

  joinRoom(code, guestName = 'Guest') {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(cleanCode);
    if (!room) throw new Error('Room not found. Check the 6-character code.');
    if (room.players.guest) throw new Error('Room is already full.');

    const guestToken = crypto.randomBytes(12).toString('hex');
    const now = Date.now();

    room.players.guest = {
      side: SIDES.GUEST,
      name: sanitizeName(guestName, 'Guest'),
      token: guestToken,
      connected: true,
      lastHeartbeat: now,
      hand: [],
      drawPile: [],
      discardPile: [],
      rematchReady: false,
    };

    this.startMatch(room);
    return { room, side: SIDES.GUEST, token: guestToken };
  }

  reconnectPlayer(code, token) {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = this.rooms.get(cleanCode);
    if (!room) throw new Error('Room not found.');

    for (const side of [SIDES.HOST, SIDES.GUEST]) {
      const p = room.players[side];
      if (p && p.token === token) {
        p.connected = true;
        p.lastHeartbeat = Date.now();
        return { room, side };
      }
    }
    throw new Error('Invalid session token for this room.');
  }

  setDisconnected(code, side) {
    const room = this.rooms.get(code);
    if (!room || !room.players[side]) return null;
    room.players[side].connected = false;
    return room;
  }

  recordHeartbeat(code, side) {
    const room = this.rooms.get(code);
    if (!room || !room.players[side]) return null;
    room.players[side].lastHeartbeat = Date.now();
    room.players[side].connected = true;
    return room;
  }

  getRoom(code) {
    return this.rooms.get(String(code || '').trim().toUpperCase()) || null;
  }

  startMatch(room) {
    if (room.reshuffleTimer) {
      clearTimeout(room.reshuffleTimer);
      room.reshuffleTimer = null;
    }

    const now = Date.now();
    room.chess = createChessState();
    room.phase = 'PLAY_CARD';
    room.turnSide = SIDES.HOST;
    room.turnNumber = 1;
    room.activeCard = null;
    room.chosenWildColor = null;
    room.moveConstraint = null;
    room.pendingAfterReshuffle = null;
    room.reshuffleInfo = null;
    room.lastBoardHighlight = null;
    room.actionFeed = [];
    room.stats = createInitialStats(now);

    for (const side of [SIDES.HOST, SIDES.GUEST]) {
      const p = room.players[side];
      if (!p) continue;
      p.hand = [];
      p.drawPile = buildDeckForSide(side);
      p.discardPile = [];
      p.rematchReady = false;
      this.fillHandSynchronously(room, side);
    }

    this.pushFeed(room, SIDES.HOST, 'Match started! Host plays the opening UNO card.', 'system');
  }

  /**
   * Batch-of-5 card dealing mechanics:
   * - Does NOT refill hand after each turn. Hand shrinks 5 -> 4 -> 3 -> 2 -> 1 -> 0.
   * - Any currently held invalid card is swapped 1-for-1 to preserve batch size.
   * - Only when hand hits 0 cards left does it deal the next batch of 5 from drawPile.
   * - If drawPile cannot supply the next batch and discardPile has cards, triggers independent reshuffle.
   */
  refreshHandOrReshuffle(room, side, nextAction) {
    const player = room.players[side];
    if (!player) {
      nextAction();
      return false;
    }

    // 1. Validate existing hand: swap any unplayable card 1-for-1 WITHOUT refilling the batch
    const targetBatchSize = player.hand.length;
    if (targetBatchSize > 0) {
      const kept = [];
      const recycled = [];
      for (const card of player.hand) {
        if (isCardValidToHold(room.chess, side, card)) {
          kept.push(card);
        } else {
          recycled.push(card);
        }
      }
      player.hand = kept;
      if (recycled.length > 0) {
        player.drawPile.push(...recycled);
        player.drawPile = shuffleArray(player.drawPile);
        // Replace only the recycled cards so hand count stays the same
        while (player.hand.length < targetBatchSize) {
          const idx = player.drawPile.findIndex((c) => isCardValidToHold(room.chess, side, c));
          if (idx !== -1) {
            player.hand.push(player.drawPile.splice(idx, 1)[0]);
          } else if (player.drawPile.length > 0) {
            player.hand.push(player.drawPile.shift());
          } else {
            break;
          }
        }
      }
      nextAction();
      return false;
    }

    // 2. Hand is at 0 cards: deal the next batch of 5 cards from drawPile!
    while (player.hand.length < HAND_SIZE) {
      const idx = player.drawPile.findIndex((c) => isCardValidToHold(room.chess, side, c));
      if (idx !== -1) {
        const [drawn] = player.drawPile.splice(idx, 1);
        player.hand.push(drawn);
      } else {
        break;
      }
    }

    // If batch is full, proceed immediately
    if (player.hand.length >= HAND_SIZE) {
      nextAction();
      return false;
    }

    // If drawPile ran out / couldn't complete batch and discardPile has used cards, reshuffle this player's deck
    if (player.discardPile.length > 0) {
      room.phase = 'RESHUFFLE';
      room.pendingAfterReshuffle = nextAction;
      room.reshuffleInfo = {
        side,
        shuffleDurationMs: this.reshuffleDurationMs,
        dealDurationMs: this.dealDurationMs,
        startedAt: Date.now(),
        discardCount: player.discardPile.length,
      };

      this.pushFeed(
        room,
        side,
        `${player.name}'s deck ran out — reshuffling used cards!`,
        'reshuffle'
      );

      const totalDelay = this.reshuffleDurationMs + this.dealDurationMs;
      if (totalDelay <= 0) {
        this.completeReshuffle(room, side);
      } else {
        room.reshuffleTimer = setTimeout(() => {
          this.completeReshuffle(room, side);
          if (this.onStateChange) this.onStateChange(room);
        }, totalDelay);
      }
      return true;
    }

    // Extreme endgame fallback (no discard cards left either)
    while (player.hand.length < HAND_SIZE && player.drawPile.length > 0) {
      player.hand.push(player.drawPile.shift());
    }
    nextAction();
    return false;
  }

  completeReshuffle(room, side) {
    if (room.reshuffleTimer) {
      clearTimeout(room.reshuffleTimer);
      room.reshuffleTimer = null;
    }
    const player = room.players[side];
    if (player) {
      player.drawPile = shuffleArray([...player.drawPile, ...player.discardPile]);
      player.discardPile = [];
      this.fillHandSynchronously(room, side);
    }
    room.reshuffleInfo = null;
    const nextAction = room.pendingAfterReshuffle;
    room.pendingAfterReshuffle = null;
    if (nextAction) nextAction();
  }

  fillHandSynchronously(room, side) {
    const player = room.players[side];
    if (!player) return;

    while (player.hand.length < HAND_SIZE) {
      const idx = player.drawPile.findIndex((c) => isCardValidToHold(room.chess, side, c));
      if (idx !== -1) {
        const [drawn] = player.drawPile.splice(idx, 1);
        player.hand.push(drawn);
      } else {
        break;
      }
    }

    // Fallback fill if fewer than 5 valid cards exist across entire deck
    while (player.hand.length < HAND_SIZE && player.drawPile.length > 0) {
      player.hand.push(player.drawPile.shift());
    }
  }

  /**
   * Transitions to `nextSide`'s PLAY_CARD phase, ensuring their hand is valid first.
   */
  advanceToPlayCard(room, nextSide) {
    room.turnSide = nextSide;
    room.activeCard = null;
    room.chosenWildColor = null;
    room.moveConstraint = null;
    room.turnNumber += 1;

    this.refreshHandOrReshuffle(room, nextSide, () => {
      if (room.phase !== 'GAME_OVER') {
        room.phase = 'PLAY_CARD';
      }
    });
  }

  playCard(room, side, cardId) {
    if (room.phase !== 'PLAY_CARD') throw new Error('Not in card play phase');
    if (room.turnSide !== side) throw new Error('Not your turn');

    const player = room.players[side];
    const cardIdx = player.hand.findIndex((c) => c.id === cardId);
    if (cardIdx === -1) throw new Error('Card not found in hand');

    const [card] = player.hand.splice(cardIdx, 1);
    player.discardPile.push(card);
    room.activeCard = card;
    room.chosenWildColor = null;
    room.stats.cardsPlayed[side] += 1;
    if (card.kind !== 'number') {
      room.stats.actionsUsed[side] += 1;
    }

    const opp = opponentOf(side);

    // Handle number card (1-9)
    if (card.kind === 'number') {
      const colorName = COLOR_META[card.color]?.label || card.color;
      const desc =
        card.value === 9
          ? `${player.name} played ${colorName} 9 — targets ${room.players[opp].name}'s King!`
          : `${player.name} played ${colorName} ${card.value} — targets Column ${card.value}`;
      this.pushFeed(room, side, desc, 'card');

      this.refreshHandOrReshuffle(room, side, () => {
        this.assignTargetedMove(room, opp, card, null);
      });
      return;
    }

    // Handle Wild / Color card -> open live color choice popup
    if (card.kind === 'wild') {
      room.phase = 'AWAIT_WILD_COLOR';
      this.pushFeed(room, side, `${player.name} played WILD — choosing target color row...`, 'action');
      return;
    }

    // Handle Action cards
    if (card.action === 'skip') {
      this.pushFeed(
        room,
        side,
        `${player.name} played SKIP! ${room.players[opp].name}'s chess move is skipped.`,
        'action'
      );
      this.refreshHandOrReshuffle(room, side, () => {
        this.advanceToPlayCard(room, opp);
      });
      return;
    }

    if (card.action === 'draw2') {
      this.pushFeed(
        room,
        side,
        `${player.name} played DRAW 2! Granted 1 Free Chess Move.`,
        'action'
      );
      room.phase = 'MOVE_PIECE';
      room.turnSide = side;
      room.moveConstraint = {
        type: 'free',
        remainingMoves: 1,
        excludedPieceId: null,
        sourceAction: 'draw2',
      };
      return;
    }

    if (card.action === 'draw4') {
      this.pushFeed(
        room,
        side,
        `${player.name} played DRAW 4! Granted 2 Free Chess Moves (2 different pieces).`,
        'action'
      );
      room.phase = 'MOVE_PIECE';
      room.turnSide = side;
      room.moveConstraint = {
        type: 'free',
        remainingMoves: 2,
        excludedPieceId: null,
        sourceAction: 'draw4',
      };
      return;
    }

    if (card.action === 'reverse') {
      room.phase = 'AWAIT_REVERSE_CHOICE';
      this.pushFeed(room, side, `${player.name} played REVERSE — choosing an effect...`, 'action');
      return;
    }

    throw new Error('Unsupported card type');
  }

  assignTargetedMove(room, defenderSide, card, wildColor) {
    const targeting = getTargetedMoveOptions(room.chess, defenderSide, card, wildColor);
    room.phase = 'MOVE_PIECE';
    room.turnSide = defenderSide;
    room.moveConstraint = {
      type: 'card',
      card,
      chosenWildColor: wildColor,
      isFallback: targeting.isFallback,
      remainingMoves: 1,
      excludedPieceId: null,
    };

    if (targeting.isFallback) {
      this.pushFeed(
        room,
        defenderSide,
        `Fallback Rule! Targeted pieces have no legal moves — ${room.players[defenderSide].name} may move any Rook, Knight, or Bishop.`,
        'fallback'
      );
    }
  }

  chooseWildColor(room, side, color) {
    if (room.phase !== 'AWAIT_WILD_COLOR' || room.turnSide !== side) {
      throw new Error('Not awaiting wild color choice');
    }
    const opp = opponentOf(side);
    const allowed = TARGET_COLORS_BY_DEFENDER[opp];
    if (color !== allowed.power && color !== allowed.pawn) {
      throw new Error(`Invalid target color ${color} for opponent`);
    }

    room.chosenWildColor = color;
    const roleText = color === allowed.power ? 'Power Pieces' : 'Pawns';
    this.pushFeed(
      room,
      side,
      `${room.players[side].name} chose ${COLOR_META[color].label} (${roleText})!`,
      'action'
    );

    const activeCard = room.activeCard;
    this.refreshHandOrReshuffle(room, side, () => {
      this.assignTargetedMove(room, opp, activeCard, color);
    });
  }

  chooseReverseOption(room, side, option) {
    if (room.phase !== 'AWAIT_REVERSE_CHOICE' || room.turnSide !== side) {
      throw new Error('Not awaiting reverse choice');
    }
    const opp = opponentOf(side);

    if (option === 'swap') {
      if (countSidePieces(room.chess.board, opp) < 2) {
        throw new Error('Opponent has fewer than 2 pieces to swap');
      }
      room.phase = 'AWAIT_REVERSE_SWAP';
      this.pushFeed(
        room,
        side,
        `${room.players[side].name} chose Option A: Swap 2 of ${room.players[opp].name}'s pieces!`,
        'action'
      );
      return;
    }

    if (option === 'undo') {
      if (!room.chess.lastMoveBy[side]) {
        throw new Error('No previous chess move to undo');
      }
      const res = undoPlayerLastMove(room.chess, side);
      room.lastBoardHighlight = {
        kind: 'undo',
        squares: [res.restoredFrom, res.restoredTo],
      };
      this.pushFeed(
        room,
        side,
        `${room.players[side].name} chose Option B: Undid their last chess move (${squareName(res.restoredTo.row, res.restoredTo.col)} → ${squareName(res.restoredFrom.row, res.restoredFrom.col)})!`,
        'action'
      );

      this.refreshHandOrReshuffle(room, side, () => {
        this.advanceToPlayCard(room, opp);
      });
      return;
    }

    throw new Error('Invalid Reverse option');
  }

  submitReverseSwap(room, side, posA, posB) {
    if (room.phase !== 'AWAIT_REVERSE_SWAP' || room.turnSide !== side) {
      throw new Error('Not awaiting reverse swap');
    }
    const opp = opponentOf(side);
    const result = swapOpponentPieces(room.chess, opp, posA, posB);
    room.lastBoardHighlight = { kind: 'swap', squares: [posA, posB] };
    this.pushFeed(
      room,
      side,
      `${room.players[side].name} swapped ${PIECE_NAMES[result.pieceA.type]} (${squareName(posA.row, posA.col)}) ↔ ${PIECE_NAMES[result.pieceB.type]} (${squareName(posB.row, posB.col)})!`,
      'action'
    );

    this.refreshHandOrReshuffle(room, side, () => {
      this.advanceToPlayCard(room, opp);
    });
  }

  getActiveMoveTargets(room) {
    if (room.phase !== 'MOVE_PIECE' || !room.moveConstraint) return { targets: [], isFallback: false };
    const side = room.turnSide;

    if (room.moveConstraint.type === 'free') {
      let targets = getAllMoveablePieces(room.chess, side, room.moveConstraint.excludedPieceId);
      // Safety net if Draw 4 step 2 has no other moveable piece
      if (targets.length === 0 && room.moveConstraint.excludedPieceId) {
        targets = getAllMoveablePieces(room.chess, side, null);
      }
      return { targets, isFallback: false };
    }

    return getTargetedMoveOptions(
      room.chess,
      side,
      room.moveConstraint.card,
      room.moveConstraint.chosenWildColor
    );
  }

  makeMove(room, side, from, to, promotionType = 'Q') {
    if (room.phase !== 'MOVE_PIECE' || room.turnSide !== side) {
      throw new Error('Not in chess move phase');
    }

    const { targets } = this.getActiveMoveTargets(room);
    const candidate = targets.find((t) => t.row === from.row && t.col === from.col);
    if (!candidate) {
      throw new Error('That piece is not eligible to move this turn');
    }

    const legalMove = candidate.moves.find((m) => m.toRow === to.row && m.toCol === to.col);
    if (!legalMove) {
      throw new Error('Illegal chess destination square');
    }

    const result = applyChessMove(room.chess, legalMove, promotionType);
    room.stats.movesMade[side] += 1;
    room.lastBoardHighlight = {
      kind: 'move',
      squares: [
        { row: from.row, col: from.col },
        { row: to.row, col: to.col },
      ],
    };

    let moveText = `${room.players[side].name} moved ${PIECE_NAMES[result.piece.type]} ${squareName(from.row, from.col)} → ${squareName(to.row, to.col)}`;
    if (result.promotedTo) {
      moveText += ` (Promoted to ${PIECE_NAMES[result.promotedTo]}!)`;
    }
    if (result.capturedPiece) {
      moveText += ` capturing ${PIECE_NAMES[result.capturedPiece.type]}!`;
    }
    this.pushFeed(room, side, moveText, result.capturedPiece ? 'capture' : 'move');

    // Check immediate King capture win
    if (result.winner) {
      room.phase = 'GAME_OVER';
      room.stats.endedAt = Date.now();
      this.pushFeed(
        room,
        side,
        `CHECKMATE BY CAPTURE! ${room.players[side].name} captured the King and wins!`,
        'win'
      );
      return;
    }

    // Check if Draw 4 has a 2nd free move remaining
    if (room.moveConstraint.type === 'free' && room.moveConstraint.remainingMoves > 1) {
      const otherTargets = getAllMoveablePieces(room.chess, side, result.piece.id);
      if (otherTargets.length > 0) {
        room.moveConstraint.remainingMoves -= 1;
        room.moveConstraint.excludedPieceId = result.piece.id;
        this.pushFeed(
          room,
          side,
          `Draw 4: ${room.players[side].name} selects a second different piece to move.`,
          'action'
        );
        return;
      }
    }

    // After a FREE move (Draw 2 / Draw 4), turn passes to opponent's PLAY_CARD phase (and drawer refills hand)
    if (room.moveConstraint.type === 'free') {
      const opp = opponentOf(side);
      this.refreshHandOrReshuffle(room, side, () => {
        this.advanceToPlayCard(room, opp);
      });
      return;
    }

    // After a CARD-TARGETED move, the mover now enters PLAY_CARD phase to target back!
    room.activeCard = null;
    room.chosenWildColor = null;
    room.moveConstraint = null;
    room.turnNumber += 1;
    this.refreshHandOrReshuffle(room, side, () => {
      if (room.phase !== 'GAME_OVER') {
        room.phase = 'PLAY_CARD';
      }
    });
  }

  abortGame(room, side) {
    if (room.reshuffleTimer) {
      clearTimeout(room.reshuffleTimer);
      room.reshuffleTimer = null;
    }
    const opp = opponentOf(side);
    const byName = room.players[side]?.name || side;
    room.phase = 'GAME_OVER';
    room.chess.winner = opp;
    room.chess.winReason = 'aborted';
    room.stats.endedAt = Date.now();
    this.pushFeed(room, side, `${byName} aborted the match.`, 'system');
    return { abortedBy: side, abortedByName: byName };
  }

  requestRematch(room, side) {
    if (room.phase !== 'GAME_OVER') return false;
    if (!room.players[side] || !room.players.host || !room.players.guest) return false;
    room.players[side].rematchReady = true;
    if (room.players.host.rematchReady && room.players.guest.rematchReady) {
      this.startMatch(room);
      return true;
    }
    return false;
  }

  pushFeed(room, side, text, kind = 'info') {
    room.actionFeed.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      ts: Date.now(),
      side,
      text,
      kind,
    });
    if (room.actionFeed.length > 35) {
      room.actionFeed.length = 35;
    }
  }

  serializeForPlayer(room, viewerSide) {
    const oppSide = opponentOf(viewerSide);
    const viewer = room.players[viewerSide];
    const opp = room.players[oppSide];
    const now = Date.now();

    const activeTargets =
      room.phase === 'MOVE_PIECE' && room.turnSide === viewerSide
        ? this.getActiveMoveTargets(room)
        : { targets: [], isFallback: false };

    return {
      code: room.code,
      viewerSide,
      phase: room.phase,
      turnSide: room.turnSide,
      turnNumber: room.turnNumber,
      board: room.chess.board,
      enPassantTarget: room.chess.enPassantTarget,
      capturedBy: room.chess.capturedBy,
      winner: room.chess.winner,
      winReason: room.chess.winReason,
      inCheck: {
        host: isSideInCheck(room.chess.board, SIDES.HOST),
        guest: isSideInCheck(room.chess.board, SIDES.GUEST),
      },
      viewer: viewer
        ? {
            side: viewer.side,
            name: viewer.name,
            connected: viewer.connected,
            hand: viewer.hand,
            drawPileCount: viewer.drawPile.length,
            discardPileCount: viewer.discardPile.length,
            canUndoLastMove: Boolean(room.chess.lastMoveBy[viewerSide]),
            rematchReady: viewer.rematchReady,
          }
        : null,
      opponent: opp
        ? {
            side: opp.side,
            name: opp.name,
            connected: opp.connected,
            lastHeartbeatAgoMs: Math.max(0, now - opp.lastHeartbeat),
            handCount: opp.hand.length,
            drawPileCount: opp.drawPile.length,
            discardPileCount: opp.discardPile.length,
            pieceCount: countSidePieces(room.chess.board, oppSide),
            rematchReady: opp.rematchReady,
          }
        : null,
      activeCard: room.activeCard,
      chosenWildColor: room.chosenWildColor,
      moveConstraint: room.moveConstraint
        ? {
            type: room.moveConstraint.type,
            remainingMoves: room.moveConstraint.remainingMoves,
            excludedPieceId: room.moveConstraint.excludedPieceId,
            isFallback: Boolean(room.moveConstraint.isFallback),
            sourceAction: room.moveConstraint.sourceAction || null,
          }
        : null,
      targetOptions: activeTargets.targets.map((t) => ({
        row: t.row,
        col: t.col,
        pieceId: t.piece.id,
        moves: t.moves,
      })),
      isFallback: activeTargets.isFallback,
      reshuffleInfo: room.reshuffleInfo,
      lastBoardHighlight: room.lastBoardHighlight,
      actionFeed: room.actionFeed,
      stats: room.stats,
    };
  }
}

function createInitialStats(now) {
  return {
    startedAt: now,
    endedAt: null,
    cardsPlayed: { host: 0, guest: 0 },
    actionsUsed: { host: 0, guest: 0 },
    movesMade: { host: 0, guest: 0 },
  };
}

function sanitizeName(name, fallback) {
  const clean = String(name || '').trim().slice(0, 20);
  return clean || fallback;
}
