import {
  SIDES,
  PIECE_NAMES,
  PIECE_VALUES,
  TARGET_COLORS_BY_DEFENDER,
  COLOR_META,
  opponentOf,
  squareName,
  createChessState,
  cloneChessState,
  getAllMoveablePieces,
  applyChessMove,
  swapOpponentPieces,
  undoPlayerLastMove,
  getTargetedMoveOptions,
  isCardValidToHold,
  buildDeckForSide,
  shuffleArray,
  isSideInCheck,
  isSquareAttacked,
  findKing,
  countSidePieces,
} from '../shared/chessEngine.js';

const HAND_SIZE = 5;

export const DIFFICULTY_META = {
  easy: { label: 'Easy', thinkMs: 500, desc: 'Casual play · random moves & cards' },
  medium: { label: 'Medium', thinkMs: 650, desc: 'Balanced · takes good captures & actions' },
  hard: { label: 'Hard', thinkMs: 800, desc: 'Strategic · evaluates threats & card replies' },
  master: { label: 'Master', thinkMs: 900, desc: 'Ruthless · deep lookahead & King hunting' },
};

export class BotMatchController {
  constructor(onUpdate, { difficulty = 'medium', humanSide = SIDES.HOST, reshuffleMs = 4500, dealMs = 1000 } = {}) {
    this.onUpdate = onUpdate;
    this.difficulty = DIFFICULTY_META[difficulty] ? difficulty : 'medium';
    this.humanSide = humanSide === SIDES.GUEST ? SIDES.GUEST : SIDES.HOST;
    this.botSide = opponentOf(this.humanSide);
    this.reshuffleMs = reshuffleMs;
    this.dealMs = dealMs;
    this.botTimer = null;
    this.reshuffleTimer = null;
    this.reset();
  }

  reset() {
    this.destroy();
    const now = Date.now();
    this.phase = 'PLAY_CARD';
    this.turnSide = SIDES.HOST;
    this.turnNumber = 1;
    this.chess = createChessState();
    this.players = {
      host: {
        name: this.humanSide === SIDES.HOST ? 'You' : `Computer (${DIFFICULTY_META[this.difficulty].label})`,
        hand: [],
        drawPile: buildDeckForSide(SIDES.HOST),
        discardPile: [],
      },
      guest: {
        name: this.humanSide === SIDES.GUEST ? 'You' : `Computer (${DIFFICULTY_META[this.difficulty].label})`,
        hand: [],
        drawPile: buildDeckForSide(SIDES.GUEST),
        discardPile: [],
      },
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
    this.pushFeed(
      SIDES.HOST,
      `Match vs Computer (${DIFFICULTY_META[this.difficulty].label}) started!`,
      'system'
    );
    this.emit();
    this.scheduleBotIfNeeded();
  }

  destroy() {
    if (this.botTimer) {
      clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.reshuffleTimer) {
      clearTimeout(this.reshuffleTimer);
      this.reshuffleTimer = null;
    }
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

      const totalDelay = this.reshuffleMs + this.dealMs;
      if (totalDelay <= 0) {
        p.drawPile = shuffleArray([...p.drawPile, ...p.discardPile]);
        p.discardPile = [];
        this.fillHand(side);
        this.reshuffleInfo = null;
        nextFn();
      } else {
        this.reshuffleTimer = setTimeout(() => {
          p.drawPile = shuffleArray([...p.drawPile, ...p.discardPile]);
          p.discardPile = [];
          this.fillHand(side);
          this.reshuffleInfo = null;
          nextFn();
          this.emit();
          this.scheduleBotIfNeeded();
        }, totalDelay);
      }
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

  // Human-facing API (guarded so human can only act on their own turn)
  playCard(cardId) {
    if (this.turnSide !== this.humanSide) return;
    this._playCardInternal(this.humanSide, cardId);
  }

  chooseWildColor(color) {
    if (this.turnSide !== this.humanSide) return;
    this._chooseWildColorInternal(this.humanSide, color);
  }

  chooseReverseOption(option) {
    if (this.turnSide !== this.humanSide) return;
    this._chooseReverseOptionInternal(this.humanSide, option);
  }

  submitReverseSwap(posA, posB) {
    if (this.turnSide !== this.humanSide) return;
    this._submitReverseSwapInternal(this.humanSide, posA, posB);
  }

  makeMove(from, to, promotionType = 'Q') {
    if (this.turnSide !== this.humanSide) return;
    this._makeMoveInternal(this.humanSide, from, to, promotionType);
  }

  _playCardInternal(side, cardId) {
    if (this.phase !== 'PLAY_CARD') return;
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
      this.scheduleBotIfNeeded();
      return;
    }

    if (card.kind === 'wild') {
      this.phase = 'AWAIT_WILD_COLOR';
      this.pushFeed(side, `${p.name} played WILD — choosing target color row...`, 'action');
      this.emit();
      this.scheduleBotIfNeeded();
      return;
    }

    if (card.action === 'skip') {
      this.pushFeed(side, `${p.name} played SKIP! Opponent's move is skipped.`, 'action');
      this.refreshHandOrReshuffle(side, () => this.advanceToPlayCard(opp));
      this.emit();
      this.scheduleBotIfNeeded();
      return;
    }

    if (card.action === 'draw2') {
      this.pushFeed(side, `${p.name} played DRAW 2! 1 Free Chess Move.`, 'action');
      this.phase = 'MOVE_PIECE';
      this.moveConstraint = { type: 'free', remainingMoves: 1, excludedPieceId: null, sourceAction: 'draw2' };
      this.emit();
      this.scheduleBotIfNeeded();
      return;
    }

    if (card.action === 'draw4') {
      this.pushFeed(side, `${p.name} played DRAW 4! 2 Free Moves (different pieces).`, 'action');
      this.phase = 'MOVE_PIECE';
      this.moveConstraint = { type: 'free', remainingMoves: 2, excludedPieceId: null, sourceAction: 'draw4' };
      this.emit();
      this.scheduleBotIfNeeded();
      return;
    }

    if (card.action === 'reverse') {
      this.phase = 'AWAIT_REVERSE_CHOICE';
      this.pushFeed(side, `${p.name} played REVERSE — choosing an effect...`, 'action');
      this.emit();
      this.scheduleBotIfNeeded();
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

  _chooseWildColorInternal(side, color) {
    if (this.phase !== 'AWAIT_WILD_COLOR') return;
    const opp = opponentOf(side);
    this.chosenWildColor = color;
    const card = this.activeCard;
    this.pushFeed(side, `${this.players[side].name} chose ${COLOR_META[color].label}!`, 'action');
    this.refreshHandOrReshuffle(side, () => this.assignTarget(opp, card, color));
    this.emit();
    this.scheduleBotIfNeeded();
  }

  _chooseReverseOptionInternal(side, option) {
    if (this.phase !== 'AWAIT_REVERSE_CHOICE') return;
    const opp = opponentOf(side);
    if (option === 'swap') {
      this.phase = 'AWAIT_REVERSE_SWAP';
      this.pushFeed(side, `${this.players[side].name} chose Swap 2 Opponent Pieces.`, 'action');
      this.emit();
      this.scheduleBotIfNeeded();
    } else if (option === 'undo' && this.chess.lastMoveBy[side]) {
      const res = undoPlayerLastMove(this.chess, side);
      this.lastBoardHighlight = { kind: 'undo', squares: [res.restoredFrom, res.restoredTo] };
      this.pushFeed(side, `${this.players[side].name} undid their last chess move!`, 'action');
      this.refreshHandOrReshuffle(side, () => this.advanceToPlayCard(opp));
      this.emit();
      this.scheduleBotIfNeeded();
    }
  }

  _submitReverseSwapInternal(side, posA, posB) {
    if (this.phase !== 'AWAIT_REVERSE_SWAP') return;
    const opp = opponentOf(side);
    swapOpponentPieces(this.chess, opp, posA, posB);
    this.lastBoardHighlight = { kind: 'swap', squares: [posA, posB] };
    this.pushFeed(
      side,
      `${this.players[side].name} swapped ${squareName(posA.row, posA.col)} ↔ ${squareName(posB.row, posB.col)}!`,
      'action'
    );
    this.refreshHandOrReshuffle(side, () => this.advanceToPlayCard(opp));
    this.emit();
    this.scheduleBotIfNeeded();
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

  _makeMoveInternal(side, from, to, promotionType = 'Q') {
    if (this.phase !== 'MOVE_PIECE') return;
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
      `${this.players[side].name} moved ${PIECE_NAMES[res.piece.type]} ${squareName(from.row, from.col)} → ${squareName(to.row, to.col)}${res.capturedPiece ? ` (captured ${PIECE_NAMES[res.capturedPiece.type]})` : ''}`,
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
        this.scheduleBotIfNeeded();
        return;
      }
    }

    if (this.moveConstraint.type === 'free') {
      const opp = opponentOf(side);
      this.refreshHandOrReshuffle(side, () => this.advanceToPlayCard(opp));
      this.emit();
      this.scheduleBotIfNeeded();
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
    this.scheduleBotIfNeeded();
  }

  /* =========================================================
     COMPUTER AI (Easy / Medium / Hard / Master)
     ========================================================= */
  scheduleBotIfNeeded() {
    if (this.phase === 'GAME_OVER' || this.phase === 'RESHUFFLE') return;
    if (this.turnSide !== this.botSide) return;
    if (this.botTimer) clearTimeout(this.botTimer);

    const delay = this.reshuffleMs === 0 ? 0 : DIFFICULTY_META[this.difficulty].thinkMs;
    if (delay === 0) return; // Allow tests to invoke executeBotStep() deterministically
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      this.executeBotStep();
    }, delay);
  }

  executeBotStep() {
    if (this.phase === 'GAME_OVER' || this.phase === 'RESHUFFLE') return;
    if (this.turnSide !== this.botSide) return;

    if (this.phase === 'PLAY_CARD') {
      const card = this.chooseBotCard();
      if (card) this._playCardInternal(this.botSide, card.id);
      return;
    }

    if (this.phase === 'AWAIT_WILD_COLOR') {
      const color = this.chooseBotWildColor();
      this._chooseWildColorInternal(this.botSide, color);
      return;
    }

    if (this.phase === 'AWAIT_REVERSE_CHOICE') {
      const opt = this.chooseBotReverseOption();
      this._chooseReverseOptionInternal(this.botSide, opt);
      return;
    }

    if (this.phase === 'AWAIT_REVERSE_SWAP') {
      const pair = this.chooseBotSwapPair();
      if (pair) this._submitReverseSwapInternal(this.botSide, pair[0], pair[1]);
      return;
    }

    if (this.phase === 'MOVE_PIECE') {
      const move = this.chooseBotMove();
      if (move) {
        this._makeMoveInternal(
          this.botSide,
          { row: move.fromRow, col: move.fromCol },
          { row: move.toRow, col: move.toCol },
          move.isPromotion ? 'Q' : undefined
        );
      }
    }
  }

  chooseBotCard() {
    const hand = this.players[this.botSide].hand;
    if (!hand.length) return null;
    if (this.difficulty === 'easy') {
      return hand[Math.floor(Math.random() * hand.length)];
    }

    let bestCard = hand[0];
    let bestScore = -Infinity;

    for (const card of hand) {
      let score = Math.random() * 0.4;
      if (card.kind === 'action') {
        if (card.action === 'draw4') score += this.difficulty === 'master' ? 14 : 11;
        else if (card.action === 'draw2') score += this.difficulty === 'master' ? 10 : 8;
        else if (card.action === 'skip') score += 5.5;
        else if (card.action === 'reverse') score += 4.5;
      } else if (card.kind === 'wild') {
        score += 3.5;
      } else if (card.kind === 'number') {
        const oppTargets = getTargetedMoveOptions(this.chess, this.humanSide, card);
        if (oppTargets.isFallback) {
          score -= 3;
        } else {
          // Prefer cards where opponent's best legal move is least harmful to bot
          let maxOppThreat = -Infinity;
          for (const t of oppTargets.targets) {
            for (const m of t.moves) {
              const targetPiece = this.chess.board[m.toRow][m.toCol];
              let threat = targetPiece ? (PIECE_VALUES[targetPiece.type] || 0) : 0;
              if (targetPiece?.type === 'K') threat += 1000;
              if (threat > maxOppThreat) maxOppThreat = threat;
            }
          }
          score -= maxOppThreat * (this.difficulty === 'hard' || this.difficulty === 'master' ? 1.5 : 0.8);
          if (card.value === 9) score += 2.2;
        }
      }

      if (score > bestScore) {
        bestScore = score;
        bestCard = card;
      }
    }
    return bestCard;
  }

  chooseBotWildColor() {
    const colors = TARGET_COLORS_BY_DEFENDER[this.humanSide];
    if (this.difficulty === 'easy') {
      return Math.random() < 0.5 ? colors.power : colors.pawn;
    }
    // Pick the row with fewer dangerous captures available to the human
    const evalRow = (col) => {
      const t = getTargetedMoveOptions(this.chess, this.humanSide, { kind: 'wild' }, col);
      let maxCap = 0;
      for (const item of t.targets) {
        for (const m of item.moves) {
          const dest = this.chess.board[m.toRow][m.toCol];
          if (dest) maxCap = Math.max(maxCap, dest.type === 'K' ? 999 : (PIECE_VALUES[dest.type] || 0));
        }
      }
      return maxCap;
    };
    return evalRow(colors.pawn) <= evalRow(colors.power) ? colors.pawn : colors.power;
  }

  chooseBotReverseOption() {
    const canSwap = countSidePieces(this.chess.board, this.humanSide) >= 2;
    const canUndo = Boolean(this.chess.lastMoveBy[this.botSide]);
    if (canSwap && !canUndo) return 'swap';
    if (!canSwap && canUndo) return 'undo';
    return 'swap';
  }

  chooseBotSwapPair() {
    const oppPieces = [];
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = this.chess.board[r][c];
        if (p && p.side === this.humanSide) oppPieces.push({ row: r, col: c, piece: p });
      }
    }
    if (oppPieces.length < 2) return null;
    if (this.difficulty === 'easy') {
      return [oppPieces[0], oppPieces[1]];
    }
    // Swap human's highest-value piece with a pawn/low-value piece to disrupt position
    oppPieces.sort((a, b) => (PIECE_VALUES[b.piece.type] || 0) - (PIECE_VALUES[a.piece.type] || 0));
    return [oppPieces[0], oppPieces[oppPieces.length - 1]];
  }

  chooseBotMove() {
    const { targets } = this.getActiveTargets();
    const allMoves = [];
    for (const t of targets) {
      for (const m of t.moves) allMoves.push(m);
    }
    if (allMoves.length === 0) return null;

    if (this.difficulty === 'easy') {
      return allMoves[Math.floor(Math.random() * allMoves.length)];
    }

    let bestMove = allMoves[0];
    let bestScore = -Infinity;

    for (const m of allMoves) {
      const score = this.evaluateMove(m);
      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
    }
    return bestMove;
  }

  evaluateMove(move) {
    const movingPiece = this.chess.board[move.fromRow][move.fromCol];
    const targetPiece = this.chess.board[move.toRow][move.toCol];

    // Always grab an instant King capture win!
    if (targetPiece && targetPiece.type === 'K') return 100000;

    const sim = cloneChessState(this.chess);
    applyChessMove(sim, move, 'Q');

    let score = Math.random() * (this.difficulty === 'medium' ? 1.5 : 0.2);

    // Material gain
    if (targetPiece) {
      score += (PIECE_VALUES[targetPiece.type] || 0) * 10;
    }
    if (move.isPromotion) score += 85;
    if (move.isCastle) score += 4;

    // Center control & advancement
    const distCenter = Math.abs(3.5 - move.toRow) + Math.abs(3.5 - move.toCol);
    score += (7 - distCenter) * 0.6;
    if (movingPiece?.type === 'P') {
      score += this.botSide === SIDES.HOST ? (6 - move.toRow) * 0.5 : (move.toRow - 1) * 0.5;
    }

    // Putting opponent King in check is dangerous in CHENO!
    if (isSideInCheck(sim.board, this.humanSide)) {
      score += this.difficulty === 'master' ? 16 : 9;
    }

    // For Hard / Master: penalize moving a piece onto an attacked square without defense / exposing own King
    if (this.difficulty === 'hard' || this.difficulty === 'master') {
      const attacked = isSquareAttacked(sim.board, move.toRow, move.toCol, this.humanSide);
      if (attacked && movingPiece) {
        const defended = isSquareAttacked(sim.board, move.toRow, move.toCol, this.botSide);
        const penalty = (PIECE_VALUES[movingPiece.type] || 0) * (defended ? 4.2 : 9.0);
        score -= penalty;
      }

      const ownKing = findKing(sim.board, this.botSide);
      if (ownKing && isSquareAttacked(sim.board, ownKing.row, ownKing.col, this.humanSide)) {
        score -= this.difficulty === 'master' ? 45 : 22;
      }
    }

    // Master adds 1-ply opponent capture reply penalty
    if (this.difficulty === 'master') {
      const oppMoveables = getAllMoveablePieces(sim, this.humanSide);
      let worstReply = 0;
      for (const om of oppMoveables) {
        for (const m of om.moves) {
          const cap = sim.board[m.toRow][m.toCol];
          if (cap) {
            worstReply = Math.max(worstReply, cap.type === 'K' ? 500 : (PIECE_VALUES[cap.type] || 0) * 6);
          }
        }
      }
      score -= worstReply * 0.45;
    }

    return score;
  }

  pushFeed(side, text, kind) {
    this.actionFeed.unshift({ id: `${Date.now()}-${Math.random()}`, ts: Date.now(), side, text, kind });
    if (this.actionFeed.length > 40) this.actionFeed.length = 40;
  }

  serialize() {
    const viewerSide = this.humanSide;
    const oppSide = this.botSide;
    const viewer = this.players[viewerSide];
    const opp = this.players[oppSide];
    const activeTargets = this.turnSide === viewerSide ? this.getActiveTargets() : { targets: [], isFallback: false };

    return {
      code: `AI-${this.difficulty.toUpperCase()}`,
      isLocal: true,
      isBot: true,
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
