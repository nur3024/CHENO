/**
 * Shared Chess & CHENO (Chess-UNO Hybrid) Rules Engine.
 * Works identically in Node.js (server/tests) and Browser ES Modules.
 */

export const SIDES = {
  HOST: 'host',
  GUEST: 'guest',
};

export const SIDE_LABELS = {
  host: 'Host (White)',
  guest: 'Guest (Black)',
};

export const PIECE_TYPES = {
  KING: 'K',
  QUEEN: 'Q',
  ROOK: 'R',
  BISHOP: 'B',
  KNIGHT: 'N',
  PAWN: 'P',
};

export const PIECE_NAMES = {
  K: 'King',
  Q: 'Queen',
  R: 'Rook',
  B: 'Bishop',
  N: 'Knight',
  P: 'Pawn',
};

export const PIECE_VALUES = {
  P: 1,
  N: 3,
  B: 3,
  R: 5,
  Q: 9,
  K: 0,
};

/**
 * Colors mapped to outer ranks:
 * - Host Rank 1 (Power Pieces): green
 * - Host Rank 2 (Pawns): red
 * - Guest Rank 7 (Pawns): yellow
 * - Guest Rank 8 (Power Pieces): blue
 */
export const TARGET_COLORS_BY_DEFENDER = {
  host: { power: 'green', pawn: 'red' },
  guest: { power: 'blue', pawn: 'yellow' },
};

export const TARGET_COLORS_BY_ATTACKER = {
  host: { power: 'blue', pawn: 'yellow' },
  guest: { power: 'green', pawn: 'red' },
};

export const COLOR_META = {
  green: { label: 'Green', hex: '#22c55e', role: 'Host Power' },
  red: { label: 'Red', hex: '#ef4444', role: 'Host Pawn' },
  yellow: { label: 'Yellow', hex: '#eab308', role: 'Guest Pawn' },
  blue: { label: 'Blue', hex: '#3b82f6', role: 'Guest Power' },
  wild: { label: 'Wild', hex: '#a855f7', role: 'Special' },
};

export function opponentOf(side) {
  return side === SIDES.HOST ? SIDES.GUEST : SIDES.HOST;
}

export function inBounds(row, col) {
  return row >= 0 && row < 8 && col >= 0 && col < 8;
}

export function squareName(row, col) {
  const file = String.fromCharCode(65 + col);
  const rank = 8 - row;
  return `${file}${rank}`;
}

export function colLabel(col) {
  return `${col + 1}`;
}

export function createInitialBoard() {
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  const backRank = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];

  for (let col = 0; col < 8; col++) {
    board[0][col] = {
      id: `guest-${backRank[col]}-${col}`,
      side: SIDES.GUEST,
      type: backRank[col],
      hasMoved: false,
    };
    board[1][col] = {
      id: `guest-P-${col}`,
      side: SIDES.GUEST,
      type: 'P',
      hasMoved: false,
    };
    board[6][col] = {
      id: `host-P-${col}`,
      side: SIDES.HOST,
      type: 'P',
      hasMoved: false,
    };
    board[7][col] = {
      id: `host-${backRank[col]}-${col}`,
      side: SIDES.HOST,
      type: backRank[col],
      hasMoved: false,
    };
  }
  return board;
}

export function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

export function createChessState() {
  return {
    board: createInitialBoard(),
    enPassantTarget: null, // { row, col, pawnRow, pawnCol, pawnSide }
    capturedBy: { host: [], guest: [] },
    lastMoveBy: { host: null, guest: null }, // snapshot before that side's last chess move
    winner: null,
    winReason: null,
  };
}

export function cloneChessState(state) {
  return {
    board: cloneBoard(state.board),
    enPassantTarget: state.enPassantTarget ? { ...state.enPassantTarget } : null,
    capturedBy: {
      host: state.capturedBy.host.map((p) => ({ ...p })),
      guest: state.capturedBy.guest.map((p) => ({ ...p })),
    },
    lastMoveBy: {
      host: state.lastMoveBy.host ? structuredCloneSnapshot(state.lastMoveBy.host) : null,
      guest: state.lastMoveBy.guest ? structuredCloneSnapshot(state.lastMoveBy.guest) : null,
    },
    winner: state.winner,
    winReason: state.winReason,
  };
}

function structuredCloneSnapshot(snap) {
  return {
    board: cloneBoard(snap.board),
    enPassantTarget: snap.enPassantTarget ? { ...snap.enPassantTarget } : null,
    capturedBy: {
      host: snap.capturedBy.host.map((p) => ({ ...p })),
      guest: snap.capturedBy.guest.map((p) => ({ ...p })),
    },
    from: { ...snap.from },
    to: { ...snap.to },
    pieceId: snap.pieceId,
    origPiece: snap.origPiece ? { ...snap.origPiece } : null,
    isCastle: snap.isCastle || null,
    capturedPiece: snap.capturedPiece ? { ...snap.capturedPiece } : null,
    capturedAt: snap.capturedAt ? { ...snap.capturedAt } : null,
  };
}

/**
 * Computes squares attacked by `attackerSide` according to standard chess attack geometry.
 */
export function isSquareAttacked(board, targetRow, targetCol, attackerSide) {
  const pawnDir = attackerSide === SIDES.HOST ? -1 : 1;
  // Pawns attack diagonally forward from their own direction
  for (const dc of [-1, 1]) {
    const pr = targetRow - pawnDir;
    const pc = targetCol + dc;
    if (inBounds(pr, pc)) {
      const p = board[pr][pc];
      if (p && p.side === attackerSide && p.type === 'P') return true;
    }
  }

  // Knights
  const knightSteps = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightSteps) {
    const r = targetRow + dr;
    const c = targetCol + dc;
    if (inBounds(r, c)) {
      const p = board[r][c];
      if (p && p.side === attackerSide && p.type === 'N') return true;
    }
  }

  // King
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = targetRow + dr;
      const c = targetCol + dc;
      if (inBounds(r, c)) {
        const p = board[r][c];
        if (p && p.side === attackerSide && p.type === 'K') return true;
      }
    }
  }

  // Orthogonal rays (Rook / Queen)
  const ortho = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of ortho) {
    let r = targetRow + dr;
    let c = targetCol + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.side === attackerSide && (p.type === 'R' || p.type === 'Q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  // Diagonal rays (Bishop / Queen)
  const diag = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of diag) {
    let r = targetRow + dr;
    let c = targetCol + dc;
    while (inBounds(r, c)) {
      const p = board[r][c];
      if (p) {
        if (p.side === attackerSide && (p.type === 'B' || p.type === 'Q')) return true;
        break;
      }
      r += dr;
      c += dc;
    }
  }

  return false;
}

export function findKing(board, side) {
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const p = board[r][c];
      if (p && p.side === side && p.type === 'K') {
        return { row: r, col: c, piece: p };
      }
    }
  }
  return null;
}

export function isSideInCheck(board, side) {
  const king = findKing(board, side);
  if (!king) return false;
  return isSquareAttacked(board, king.row, king.col, opponentOf(side));
}

/**
 * Generates legal chess moves for the piece at (row, col).
 * Physical movement follows standard chess rules:
 * - Pawns: 1-step, 2-step from start rank, diagonal capture, en passant, promotion.
 * - Knights, Bishops, Rooks, Queens: standard geometry; may capture enemy King to win immediately.
 * - King: 1 square to any unattacked square (or castling if unattacked & clear).
 */
export function getLegalMovesForPiece(state, row, col) {
  const { board, enPassantTarget } = state;
  const piece = board[row][col];
  if (!piece) return [];

  const moves = [];
  const enemy = opponentOf(piece.side);

  if (piece.type === 'P') {
    const dir = piece.side === SIDES.HOST ? -1 : 1;
    const startRow = piece.side === SIDES.HOST ? 6 : 1;
    const promoRow = piece.side === SIDES.HOST ? 0 : 7;

    // 1 square forward
    const f1 = row + dir;
    if (inBounds(f1, col) && !board[f1][col]) {
      moves.push({
        fromRow: row,
        fromCol: col,
        toRow: f1,
        toCol: col,
        isPromotion: f1 === promoRow,
      });

      // 2 squares forward
      const f2 = row + dir * 2;
      if (row === startRow && inBounds(f2, col) && !board[f2][col]) {
        moves.push({
          fromRow: row,
          fromCol: col,
          toRow: f2,
          toCol: col,
          isDoublePush: true,
        });
      }
    }

    // Diagonal captures + en passant
    for (const dc of [-1, 1]) {
      const tr = row + dir;
      const tc = col + dc;
      if (!inBounds(tr, tc)) continue;
      const target = board[tr][tc];
      if (target && target.side === enemy) {
        moves.push({
          fromRow: row,
          fromCol: col,
          toRow: tr,
          toCol: tc,
          isCapture: true,
          isPromotion: tr === promoRow,
        });
      } else if (
        enPassantTarget &&
        enPassantTarget.row === tr &&
        enPassantTarget.col === tc &&
        enPassantTarget.pawnSide === enemy
      ) {
        moves.push({
          fromRow: row,
          fromCol: col,
          toRow: tr,
          toCol: tc,
          isCapture: true,
          isEnPassant: true,
        });
      }
    }
    return moves;
  }

  if (piece.type === 'N') {
    const steps = [
      [-2, -1], [-2, 1], [-1, -2], [-1, 2],
      [1, -2], [1, 2], [2, -1], [2, 1],
    ];
    for (const [dr, dc] of steps) {
      const tr = row + dr;
      const tc = col + dc;
      if (!inBounds(tr, tc)) continue;
      const target = board[tr][tc];
      if (!target || target.side === enemy) {
        moves.push({
          fromRow: row,
          fromCol: col,
          toRow: tr,
          toCol: tc,
          isCapture: Boolean(target),
        });
      }
    }
    return moves;
  }

  if (piece.type === 'B' || piece.type === 'R' || piece.type === 'Q') {
    const dirs = [];
    if (piece.type === 'B' || piece.type === 'Q') {
      dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
    }
    if (piece.type === 'R' || piece.type === 'Q') {
      dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
    }
    for (const [dr, dc] of dirs) {
      let tr = row + dr;
      let tc = col + dc;
      while (inBounds(tr, tc)) {
        const target = board[tr][tc];
        if (!target) {
          moves.push({ fromRow: row, fromCol: col, toRow: tr, toCol: tc });
        } else {
          if (target.side === enemy) {
            moves.push({
              fromRow: row,
              fromCol: col,
              toRow: tr,
              toCol: tc,
              isCapture: true,
            });
          }
          break;
        }
        tr += dr;
        tc += dc;
      }
    }
    return moves;
  }

  if (piece.type === 'K') {
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const tr = row + dr;
        const tc = col + dc;
        if (!inBounds(tr, tc)) continue;
        const target = board[tr][tc];
        if (target && target.side === piece.side) continue;

        // Simulate King move without King blocking rays to verify destination isn't attacked
        const simBoard = cloneBoard(board);
        simBoard[row][col] = null;
        simBoard[tr][tc] = { ...piece };
        if (!isSquareAttacked(simBoard, tr, tc, enemy)) {
          moves.push({
            fromRow: row,
            fromCol: col,
            toRow: tr,
            toCol: tc,
            isCapture: Boolean(target),
          });
        }
      }
    }

    // Castling
    if (!piece.hasMoved && !isSquareAttacked(board, row, col, enemy)) {
      // Kingside (col 7)
      const kRook = board[row][7];
      if (
        kRook &&
        kRook.side === piece.side &&
        kRook.type === 'R' &&
        !kRook.hasMoved &&
        !board[row][5] &&
        !board[row][6] &&
        !isSquareAttacked(board, row, 5, enemy) &&
        !isSquareAttacked(board, row, 6, enemy)
      ) {
        moves.push({
          fromRow: row,
          fromCol: col,
          toRow: row,
          toCol: 6,
          isCastle: 'kingside',
        });
      }

      // Queenside (col 0)
      const qRook = board[row][0];
      if (
        qRook &&
        qRook.side === piece.side &&
        qRook.type === 'R' &&
        !qRook.hasMoved &&
        !board[row][1] &&
        !board[row][2] &&
        !board[row][3] &&
        !isSquareAttacked(board, row, 3, enemy) &&
        !isSquareAttacked(board, row, 2, enemy)
      ) {
        moves.push({
          fromRow: row,
          fromCol: col,
          toRow: row,
          toCol: 2,
          isCastle: 'queenside',
        });
      }
    }
    return moves;
  }

  return moves;
}

export function getAllMoveablePieces(state, side, excludePieceId = null) {
  const list = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = state.board[r][c];
      if (!piece || piece.side !== side) continue;
      if (excludePieceId && piece.id === excludePieceId) continue;
      const moves = getLegalMovesForPiece(state, r, c);
      if (moves.length > 0) {
        list.push({ row: r, col: c, piece, moves });
      }
    }
  }
  return list;
}

/**
 * Applies a validated move to `state` in place (call on cloned state if needed).
 * Returns metadata about the move (capture, promotion, win).
 */
export function applyChessMove(state, move, promotionType = 'Q') {
  const { fromRow, fromCol, toRow, toCol } = move;
  const piece = state.board[fromRow][fromCol];
  if (!piece) throw new Error('No piece at source square');

  // Save pre-move snapshot for Reverse Option B (Undo player's own last chess move)
  let preCaptured = state.board[toRow][toCol];
  let preCapturedAt = preCaptured ? { row: toRow, col: toCol } : null;
  if (move.isEnPassant && state.enPassantTarget) {
    const ep = state.enPassantTarget;
    preCaptured = state.board[ep.pawnRow][ep.pawnCol];
    preCapturedAt = { row: ep.pawnRow, col: ep.pawnCol };
  }

  state.lastMoveBy[piece.side] = {
    board: cloneBoard(state.board),
    enPassantTarget: state.enPassantTarget ? { ...state.enPassantTarget } : null,
    capturedBy: {
      host: state.capturedBy.host.map((p) => ({ ...p })),
      guest: state.capturedBy.guest.map((p) => ({ ...p })),
    },
    from: { row: fromRow, col: fromCol },
    to: { row: toRow, col: toCol },
    pieceId: piece.id,
    origPiece: { ...piece },
    isCastle: move.isCastle || null,
    capturedPiece: preCaptured ? { ...preCaptured } : null,
    capturedAt: preCapturedAt,
  };

  let capturedPiece = state.board[toRow][toCol];

  // En passant capture
  if (move.isEnPassant && state.enPassantTarget) {
    const ep = state.enPassantTarget;
    capturedPiece = state.board[ep.pawnRow][ep.pawnCol];
    state.board[ep.pawnRow][ep.pawnCol] = null;
  }

  if (capturedPiece) {
    state.capturedBy[piece.side].push({ ...capturedPiece });
  }

  // Move piece
  state.board[fromRow][fromCol] = null;
  const movedPiece = { ...piece, hasMoved: true };

  // Pawn promotion -> promoted pawns become Power Pieces
  if (move.isPromotion) {
    const allowedPromo = ['Q', 'R', 'B', 'N'].includes(promotionType) ? promotionType : 'Q';
    movedPiece.type = allowedPromo;
    movedPiece.promoted = true;
  }

  state.board[toRow][toCol] = movedPiece;

  // Castling rook move
  if (move.isCastle === 'kingside') {
    const rook = state.board[fromRow][7];
    state.board[fromRow][7] = null;
    state.board[fromRow][5] = { ...rook, hasMoved: true };
  } else if (move.isCastle === 'queenside') {
    const rook = state.board[fromRow][0];
    state.board[fromRow][0] = null;
    state.board[fromRow][3] = { ...rook, hasMoved: true };
  }

  // Update enPassantTarget
  if (move.isDoublePush) {
    const dir = piece.side === SIDES.HOST ? -1 : 1;
    state.enPassantTarget = {
      row: fromRow + dir,
      col: fromCol,
      pawnRow: toRow,
      pawnCol: toCol,
      pawnSide: piece.side,
    };
  } else {
    state.enPassantTarget = null;
  }

  // Win condition: capturing the opponent's King wins immediately
  if (capturedPiece && capturedPiece.type === 'K') {
    state.winner = piece.side;
    state.winReason = 'king_captured';
  }

  return {
    piece: movedPiece,
    capturedPiece,
    promotedTo: move.isPromotion ? movedPiece.type : null,
    from: { row: fromRow, col: fromCol },
    to: { row: toRow, col: toCol },
    winner: state.winner,
  };
}

/**
 * Reverse Option A: Swap positions of any two opponent pieces on the board.
 */
export function swapOpponentPieces(state, opponentSide, posA, posB) {
  if (!inBounds(posA.row, posA.col) || !inBounds(posB.row, posB.col)) {
    throw new Error('Swap coordinates out of bounds');
  }
  if (posA.row === posB.row && posA.col === posB.col) {
    throw new Error('Must choose two distinct pieces to swap');
  }
  const pieceA = state.board[posA.row][posA.col];
  const pieceB = state.board[posB.row][posB.col];
  if (!pieceA || !pieceB || pieceA.side !== opponentSide || pieceB.side !== opponentSide) {
    throw new Error('Both squares must contain opponent pieces');
  }

  state.board[posA.row][posA.col] = { ...pieceB, hasMoved: true };
  state.board[posB.row][posB.col] = { ...pieceA, hasMoved: true };
  state.enPassantTarget = null;
  return { pieceA, pieceB, posA, posB };
}

/**
 * Reverse Option B: Undo player's own last chess move.
 * Selectively reverts the player's own piece when squares are unobstructed,
 * or restores the full snapshot if an intermediate move interacted with those squares.
 */
export function undoPlayerLastMove(state, side) {
  const snap = state.lastMoveBy[side];
  if (!snap) throw new Error('No previous move available to undo');

  const currentAtTo = state.board[snap.to.row][snap.to.col];
  const currentAtFrom = state.board[snap.from.row][snap.from.col];
  const canSelectiveRevert =
    !snap.isCastle &&
    currentAtTo &&
    currentAtTo.id === snap.pieceId &&
    !currentAtFrom &&
    (!snap.capturedPiece ||
      (snap.capturedAt.row === snap.to.row && snap.capturedAt.col === snap.to.col) ||
      !state.board[snap.capturedAt.row][snap.capturedAt.col]);

  if (canSelectiveRevert) {
    state.board[snap.from.row][snap.from.col] = { ...snap.origPiece };
    state.board[snap.to.row][snap.to.col] = null;
    if (snap.capturedPiece && snap.capturedAt) {
      state.board[snap.capturedAt.row][snap.capturedAt.col] = { ...snap.capturedPiece };
      const list = state.capturedBy[side];
      for (let i = list.length - 1; i >= 0; i--) {
        if (list[i].id === snap.capturedPiece.id) {
          list.splice(i, 1);
          break;
        }
      }
    }
    state.enPassantTarget = null;
  } else {
    state.board = cloneBoard(snap.board);
    state.enPassantTarget = snap.enPassantTarget ? { ...snap.enPassantTarget } : null;
    state.capturedBy = {
      host: snap.capturedBy.host.map((p) => ({ ...p })),
      guest: snap.capturedBy.guest.map((p) => ({ ...p })),
    };
  }

  state.lastMoveBy[side] = null;
  state.winner = null;
  state.winReason = null;
  return { restoredFrom: snap.from, restoredTo: snap.to };
}

/**
 * Computes which pieces of `defenderSide` are legally targeted by `card`.
 * Returns { targets, isFallback, reason }.
 */
export function getTargetedMoveOptions(state, defenderSide, card, chosenWildColor = null) {
  const defenderColors = TARGET_COLORS_BY_DEFENDER[defenderSide];
  const primary = [];

  if (card.kind === 'number') {
    if (card.value === 9) {
      // Number 9: Explicitly targets the King regardless of column
      const kingLoc = findKing(state.board, defenderSide);
      if (kingLoc) {
        const moves = getLegalMovesForPiece(state, kingLoc.row, kingLoc.col);
        if (moves.length > 0) {
          primary.push({ row: kingLoc.row, col: kingLoc.col, piece: kingLoc.piece, moves });
        }
      }
    } else {
      const col = card.value - 1;
      const wantPower = card.color === defenderColors.power;
      const wantPawn = card.color === defenderColors.pawn;

      for (let r = 0; r < 8; r++) {
        const piece = state.board[r][col];
        if (!piece || piece.side !== defenderSide) continue;
        const matchesCategory =
          (wantPower && piece.type !== 'P') ||
          (wantPawn && piece.type === 'P');
        if (!matchesCategory) continue;

        const moves = getLegalMovesForPiece(state, r, col);
        if (moves.length > 0) {
          primary.push({ row: r, col, piece, moves });
        }
      }
    }
  } else if (card.kind === 'wild') {
    const color = chosenWildColor || defenderColors.power;
    const wantPower = color === defenderColors.power;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const piece = state.board[r][c];
        if (!piece || piece.side !== defenderSide) continue;
        const matchesCategory =
          (wantPower && piece.type !== 'P') ||
          (!wantPower && piece.type === 'P');
        if (!matchesCategory) continue;
        const moves = getLegalMovesForPiece(state, r, c);
        if (moves.length > 0) {
          primary.push({ row: r, col: c, piece, moves });
        }
      }
    }
  }

  if (primary.length > 0) {
    return { targets: primary, isFallback: false, reason: 'direct' };
  }

  // Fallback Rule: move any Rook, Knight, or Bishop (except Queen or Pawns)
  const fallbackPieces = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = state.board[r][c];
      if (!piece || piece.side !== defenderSide) continue;
      if (!['R', 'N', 'B'].includes(piece.type)) continue;
      const moves = getLegalMovesForPiece(state, r, c);
      if (moves.length > 0) {
        fallbackPieces.push({ row: r, col: c, piece, moves });
      }
    }
  }

  if (fallbackPieces.length > 0) {
    return { targets: fallbackPieces, isFallback: true, reason: 'fallback_power' };
  }

  // Ultimate anti-softlock safety net if all R/N/B are gone or blocked
  const anyLegal = getAllMoveablePieces(state, defenderSide);
  return { targets: anyLegal, isFallback: true, reason: 'fallback_any' };
}

/**
 * Checks whether a card is valid to deal or hold in `attackerSide`'s hand.
 * Ensures the engine never deals or holds number cards targeting 0 legal chess moves.
 */
export function isCardValidToHold(state, attackerSide, card) {
  const defenderSide = opponentOf(attackerSide);

  if (card.kind === 'number') {
    // Check primary target WITHOUT fallback
    const defenderColors = TARGET_COLORS_BY_DEFENDER[defenderSide];
    if (card.value === 9) {
      const kingLoc = findKing(state.board, defenderSide);
      if (!kingLoc) return false;
      return getLegalMovesForPiece(state, kingLoc.row, kingLoc.col).length > 0;
    }
    const col = card.value - 1;
    const wantPower = card.color === defenderColors.power;
    for (let r = 0; r < 8; r++) {
      const piece = state.board[r][col];
      if (!piece || piece.side !== defenderSide) continue;
      if ((wantPower && piece.type !== 'P') || (!wantPower && piece.type === 'P')) {
        if (getLegalMovesForPiece(state, r, col).length > 0) {
          return true;
        }
      }
    }
    return false;
  }

  if (card.kind === 'action') {
    if (card.action === 'skip') return true;
    if (card.action === 'draw2') {
      return getAllMoveablePieces(state, attackerSide).length > 0;
    }
    if (card.action === 'draw4') {
      return getAllMoveablePieces(state, attackerSide).length > 0;
    }
    if (card.action === 'reverse') {
      const opponentPieceCount = countSidePieces(state.board, defenderSide);
      return opponentPieceCount >= 2 || Boolean(state.lastMoveBy[attackerSide]);
    }
  }

  if (card.kind === 'wild') {
    return getAllMoveablePieces(state, defenderSide).length > 0;
  }

  return true;
}

export function countSidePieces(board, side) {
  let count = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c]?.side === side) count++;
    }
  }
  return count;
}

/**
 * Builds a unique single-pass deck for `attackerSide` (no duplicate card types until empty).
 */
export function buildDeckForSide(attackerSide) {
  const colors = TARGET_COLORS_BY_ATTACKER[attackerSide];
  const cards = [];

  for (let num = 1; num <= 9; num++) {
    cards.push({
      id: `${attackerSide}-${colors.power}-${num}`,
      kind: 'number',
      color: colors.power,
      value: num,
      label: num === 9 ? '9 (King)' : `${num}`,
    });
    cards.push({
      id: `${attackerSide}-${colors.pawn}-${num}`,
      kind: 'number',
      color: colors.pawn,
      value: num,
      label: num === 9 ? '9 (King)' : `${num}`,
    });
  }

  cards.push(
    { id: `${attackerSide}-skip`, kind: 'action', action: 'skip', color: colors.power, label: 'SKIP' },
    { id: `${attackerSide}-reverse`, kind: 'action', action: 'reverse', color: colors.pawn, label: 'REVERSE' },
    { id: `${attackerSide}-draw2`, kind: 'action', action: 'draw2', color: colors.power, label: '+2' },
    { id: `${attackerSide}-draw4`, kind: 'action', action: 'draw4', color: 'wild', label: '+4' },
    { id: `${attackerSide}-wild`, kind: 'wild', color: 'wild', label: 'WILD' }
  );

  return shuffleArray(cards);
}

export function shuffleArray(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
