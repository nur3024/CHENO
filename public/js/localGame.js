import {
  SIDES,
  PIECE_NAMES,
  TARGET_COLORS_BY_DEFENDER,
  COLOR_META,
  opponentOf,
  squareName,
  createChessState,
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

const HAND_SIZE = 5;

export class LocalMatchController {
  constructor(onUpdate, { reshuffleMs = 4500, dealMs = 1000 } = {}) {
    this.onUpdate = onUpdate;
    this.reshuffleMs = reshuffleMs;
    this.dealMs = dealMs;
    this.timer = null;
    this.reset();
  }

  reset() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const now = Date.now();
    this.phase = 'PLAY_CARD';
    this.turnSide = SIDES.HOST;
    this.turnNumber = 1;
    this.chess = createChessState();
    this.players = {
      host: { name: 'Host (White)', hand: [], drawPile: buildDeckForSide(SIDES.HOST), discardPile: [] },
      guest: { name: 'Guest (Black)', hand: [], drawPile: buildDeckForSide(SIDES.GUEST), discardPile: [] },
    };
    this.activeCard = null;
    this.chosenWildColor = null;
    this.moveConstraint = null;
    this.reshuffleInfo = null;
    this.lastBoardHighlight = null;
    this.actionFeed = [];
    this.stats = {
      startedAt: now,
      endedAt: null,
      cardsPlayed: { host: 0, guest: 0 },
      actionsUsed: { host: 0, guest: 0 },
      movesMade: { host: 0, guest: 0 },
    };

    this.fillHand(SIDES.HOST);
    this.fillHand(SIDES.GUEST);
    this.pushFeed(SIDES.HOST, 'Local 2-Player Match started! Host plays the first card.', 'system');
    this.emit();
  }

  destroy() {
    if (this.timer) clearTimeout(this.timer);
  }

  fillHand(side) {
    const p = this.players[side];
    while (p.hand.length < HAND_SIZE) {
      const idx = p.drawPile.findIndex((c) => isCardValidToHold(this.chess, side, c));
      if (idx !== -1) p.hand.push(p.drawPile.splice(idx, 1)[0]);
      else break;
    }
    while (p.hand.length < HAND_SIZE && p.drawPile.length > 0) {
      p.hand.push(p.drawPile.shift());
    }
  }

  refreshHandOrReshuffle(side, nextFn) {
    const p = this.players[side];
    const targetBatchSize = p.hand.length;

    // Batch-of-5 depletion: do NOT refill while cards remain in hand.
    // Only replace invalid cards 1-for-1 to preserve current hand count.
    if (targetBatchSize > 0) {
      const kept = [];
      const recycled = [];
      for (const c of p.hand) {
        if (isCardValidToHold(this.chess, side, c)) kept.push(c);
        else recycled.push(c);
      }
      p.hand = kept;
      if (recycled.length) {
        p.drawPile = shuffleArray([...p.drawPile, ...recycled]);
        while (p.hand.length < targetBatchSize) {
          const idx = p.drawPile.findIndex((c) => isCardValidToHold(this.chess, side, c));
          if (idx !== -1) p.hand.push(p.drawPile.splice(idx, 1)[0]);
          else if (p.drawPile.length > 0) p.hand.push(p.drawPile.shift());
          else break;
        }
      }
      nextFn();
      return;
    }

    // Hand is at 0 cards: deal the next batch of 5 from drawPile
    while (p.hand.length < HAND_SIZE) {
      const idx = p.drawPile.findIndex((c) => isCardValidToHold(this.chess, side, c));
      if (idx !== -1) p.hand.push(p.drawPile.splice(idx, 1)[0]);
      else break;
    }

    if (p.hand.length >= HAND_SIZE) {
      nextFn();
      return;
    }

    if (p.discardPile.length > 0) {
      this.phase = 'RESHUFFLE';
      this.reshuffleInfo = {
        side,
        shuffleDurationMs: this.reshuffleMs,
        dealDurationMs: this.dealMs,
        startedAt: Date.now(),
      };
      this.pushFeed(side, `${p.name}'s deck ran out — reshuffling!`, 'reshuffle');
      this.emit();

      this.timer = setTimeout(() => {
        p.drawPile = shuffleArray([...p.drawPile, ...p.discardPile]);
        p.discardPile = [];
        this.fillHand(side);
        this.reshuffleInfo = null;
        nextFn();
        this.emit();
      }, this.reshuffleMs + this.dealMs);
      return;
    }

    while (p.hand.length < HAND_SIZE && p.drawPile.length > 0) {
      p.hand.push(p.drawPile.shift());
    }
    nextFn();
  }

  advanceToPlayCard(nextSide) {
    this.turnSide = nextSide;
    this.activeCard = null;
    this.chosenWildColor = null;
    this.moveConstraint = null;
    this.turnNumber += 1;
    this.refreshHandOrReshuffle(nextSide, () => {
      if (this.phase !== 'GAME_OVER') this.phase = 'PLAY_CARD';
    });
  }

  playCard(cardId) {
    if (this.phase !== 'PLAY_CARD') return;
    const side = this.turnSide;
    const opp = opponentOf(side);
    const p = this.players[side];
    const idx = p.hand.findIndex((c) => c.id === cardId);
    if (idx === -1) return;

    const [card] = p.hand.splice(idx, 1);
    p.discardPile.push(card);
    this.activeCard = card;
    this.stats.cardsPlayed[side] += 1;
    if (card.kind !== 'number') this.stats.actionsUsed[side] += 1;

    if (card.kind === 'number') {
      const colorName = COLOR_META[card.color]?.label || card.color;
      this.pushFeed(
        side,
        card.value === 9
          ? `${p.name} played ${colorName} 9 — targets King!`
          : `${p.name} played ${colorName} ${card.value} — targets Column ${card.value}`,
        'card'
      );
      this.refreshHandOrReshuffle(side, () => this.assignTarget(opp, card, null));
      this.emit();
      return;
    }

    if (card.kind === 'wild') {
      this.phase = 'AWAIT_WILD_COLOR';
      this.pushFeed(side, `${p.name} played WILD — pick target color row.`, 'action');
      this.emit();
      return;
    }

    if (card.action === 'skip') {
      this.pushFeed(side, `${p.name} played SKIP! Opponent's move is skipped.`, 'action');
      this.refreshHandOrReshuffle(side, () => this.advanceToPlayCard(opp));
      this.emit();
      return;
    }

    if (card.action === 'draw2') {
      this.pushFeed(side, `${p.name} played DRAW 2! 1 Free Chess Move.`, 'action');
      this.phase = 'MOVE_PIECE';
      this.moveConstraint = { type: 'free', remainingMoves: 1, excludedPieceId: null, sourceAction: 'draw2' };
      this.emit();
      return;
    }

    if (card.action === 'draw4') {
      this.pushFeed(side, `${p.name} played DRAW 4! 2 Free Moves (different pieces).`, 'action');
      this.phase = 'MOVE_PIECE';
      this.moveConstraint = { type: 'free', remainingMoves: 2, excludedPieceId: null, sourceAction: 'draw4' };
      this.emit();
      return;
    }

    if (card.action === 'reverse') {
      this.phase = 'AWAIT_REVERSE_CHOICE';
      this.pushFeed(side, `${p.name} played REVERSE — pick an option.`, 'action');
      this.emit();
    }
  }

  assignTarget(defenderSide, card, wildColor) {
    const targeting = getTargetedMoveOptions(this.chess, defenderSide, card, wildColor);
    this.phase = 'MOVE_PIECE';
    this.turnSide = defenderSide;
    this.moveConstraint = {
      type: 'card',
      card,
      chosenWildColor: wildColor,
      isFallback: targeting.isFallback,
      remainingMoves: 1,
      excludedPieceId: null,
    };
    if (targeting.isFallback) {
      this.pushFeed(defenderSide, 'Fallback Rule! Move any Rook, Knight, or Bishop.', 'fallback');
    }
  }

  chooseWildColor(color) {
    if (this.phase !== 'AWAIT_WILD_COLOR') return;
    const side = this.turnSide;
    const opp = opponentOf(side);
    this.chosenWildColor = color;
    const card = this.activeCard;
    this.pushFeed(side, `${this.players[side].name} chose ${COLOR_META[color].label}!`, 'action');
    this.refreshHandOrReshuffle(side, () => this.assignTarget(opp, card, color));
    this.emit();
  }

  chooseReverseOption(option) {
    if (this.phase !== 'AWAIT_REVERSE_CHOICE') return;
    const side = this.turnSide;
    const opp = opponentOf(side);
    if (option === 'swap') {
      this.phase = 'AWAIT_REVERSE_SWAP';
      this.pushFeed(side, `${this.players[side].name} chose Swap 2 Opponent Pieces.`, 'action');
      this.emit();
    } else if (option === 'undo' && this.chess.lastMoveBy[side]) {
      const res = undoPlayerLastMove(this.chess, side);
      this.lastBoardHighlight = { kind: 'undo', squares: [res.restoredFrom, res.restoredTo] };
      this.pushFeed(side, `${this.players[side].name} undid their last chess move!`, 'action');
      this.refreshHandOrReshuffle(side, () => this.advanceToPlayCard(opp));
      this.emit();
    }
  }

  submitReverseSwap(posA, posB) {
    if (this.phase !== 'AWAIT_REVERSE_SWAP') return;
    const side = this.turnSide;
    const opp = opponentOf(side);
    swapOpponentPieces(this.chess, opp, posA, posB);
    this.lastBoardHighlight = { kind: 'swap', squares: [posA, posB] };
    this.pushFeed(side, `Swapped pieces at ${squareName(posA.row, posA.col)} & ${squareName(posB.row, posB.col)}!`, 'action');
    this.refreshHandOrReshuffle(side, () => this.advanceToPlayCard(opp));
    this.emit();
  }

  getActiveTargets() {
    if (this.phase !== 'MOVE_PIECE' || !this.moveConstraint) return { targets: [], isFallback: false };
    const side = this.turnSide;
    if (this.moveConstraint.type === 'free') {
      let targets = getAllMoveablePieces(this.chess, side, this.moveConstraint.excludedPieceId);
      if (targets.length === 0 && this.moveConstraint.excludedPieceId) {
        targets = getAllMoveablePieces(this.chess, side, null);
      }
      return { targets, isFallback: false };
    }
    return getTargetedMoveOptions(this.chess, side, this.moveConstraint.card, this.moveConstraint.chosenWildColor);
  }

  makeMove(from, to, promotionType = 'Q') {
    if (this.phase !== 'MOVE_PIECE') return;
    const side = this.turnSide;
    const { targets } = this.getActiveTargets();
    const cand = targets.find((t) => t.row === from.row && t.col === from.col);
    if (!cand) return;
    const legal = cand.moves.find((m) => m.toRow === to.row && m.toCol === to.col);
    if (!legal) return;

    const res = applyChessMove(this.chess, legal, promotionType);
    this.stats.movesMade[side] += 1;
    this.lastBoardHighlight = { kind: 'move', squares: [from, to] };
    this.pushFeed(
      side,
      `${this.players[side].name} moved ${PIECE_NAMES[res.piece.type]} ${squareName(from.row, from.col)} → ${squareName(to.row, to.col)}`,
      res.capturedPiece ? 'capture' : 'move'
    );

    if (res.winner) {
      this.phase = 'GAME_OVER';
      this.stats.endedAt = Date.now();
      this.pushFeed(side, `${this.players[side].name} captured the King and wins!`, 'win');
      this.emit();
      return;
    }

    if (this.moveConstraint.type === 'free' && this.moveConstraint.remainingMoves > 1) {
      const others = getAllMoveablePieces(this.chess, side, res.piece.id);
      if (others.length > 0) {
        this.moveConstraint.remainingMoves -= 1;
        this.moveConstraint.excludedPieceId = res.piece.id;
        this.emit();
        return;
      }
    }

    if (this.moveConstraint.type === 'free') {
      const opp = opponentOf(side);
      this.refreshHandOrReshuffle(side, () => this.advanceToPlayCard(opp));
      this.emit();
      return;
    }

    this.activeCard = null;
    this.chosenWildColor = null;
    this.moveConstraint = null;
    this.turnNumber += 1;
    this.refreshHandOrReshuffle(side, () => {
      if (this.phase !== 'GAME_OVER') this.phase = 'PLAY_CARD';
    });
    this.emit();
  }

  pushFeed(side, text, kind) {
    this.actionFeed.unshift({ id: `${Date.now()}-${Math.random()}`, ts: Date.now(), side, text, kind });
    if (this.actionFeed.length > 35) this.actionFeed.length = 35;
  }

  serialize() {
    const viewerSide = this.turnSide;
    const oppSide = opponentOf(viewerSide);
    const viewer = this.players[viewerSide];
    const opp = this.players[oppSide];
    const activeTargets = this.getActiveTargets();

    return {
      code: 'LOCAL',
      isLocal: true,
      viewerSide,
      phase: this.phase,
      turnSide: this.turnSide,
      turnNumber: this.turnNumber,
      board: this.chess.board,
      enPassantTarget: this.chess.enPassantTarget,
      capturedBy: this.chess.capturedBy,
      winner: this.chess.winner,
      winReason: this.chess.winReason,
      inCheck: {
        host: isSideInCheck(this.chess.board, SIDES.HOST),
        guest: isSideInCheck(this.chess.board, SIDES.GUEST),
      },
      viewer: {
        side: viewerSide,
        name: viewer.name,
        connected: true,
        hand: viewer.hand,
        drawPileCount: viewer.drawPile.length,
        discardPileCount: viewer.discardPile.length,
        canUndoLastMove: Boolean(this.chess.lastMoveBy[viewerSide]),
        rematchReady: false,
      },
      opponent: {
        side: oppSide,
        name: opp.name,
        connected: true,
        lastHeartbeatAgoMs: 0,
        handCount: opp.hand.length,
        drawPileCount: opp.drawPile.length,
        discardPileCount: opp.discardPile.length,
        pieceCount: countSidePieces(this.chess.board, oppSide),
        rematchReady: false,
      },
      activeCard: this.activeCard,
      chosenWildColor: this.chosenWildColor,
      moveConstraint: this.moveConstraint,
      targetOptions: activeTargets.targets.map((t) => ({
        row: t.row,
        col: t.col,
        pieceId: t.piece.id,
        moves: t.moves,
      })),
      isFallback: activeTargets.isFallback,
      reshuffleInfo: this.reshuffleInfo,
      lastBoardHighlight: this.lastBoardHighlight,
      actionFeed: this.actionFeed,
      stats: this.stats,
    };
  }

  emit() {
    this.onUpdate(this.serialize());
  }
}
