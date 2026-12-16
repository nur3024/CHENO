import { renderPieceSvg } from './pieces.js';
import {
  createChessState,
  getTargetedMoveOptions,
  applyChessMove,
  swapOpponentPieces,
  SIDES,
} from '../shared/chessEngine.js';
import { sound } from './sound.js';

export class TutorialController {
  constructor() {
    this.step = 0;
    this.miniState = createChessState();
    this.highlightedTargets = [];
    this.selectedSquare = null;
    this.legalDestinations = [];
    this.feedback = '';

    this.elBoard = document.getElementById('tut-mini-board');
    this.elCaption = document.getElementById('tut-board-caption');
    this.elCounter = document.getElementById('tut-step-counter');
    this.elTitle = document.getElementById('tut-title');
    this.elDesc = document.getElementById('tut-desc');
    this.elZone = document.getElementById('tut-interactive-zone');
    this.elFeedback = document.getElementById('tut-feedback');
    this.elDots = document.getElementById('tut-dots');
    this.btnPrev = document.getElementById('btn-tut-prev');
    this.btnNext = document.getElementById('btn-tut-next');

    this.steps = [
      {
        title: '1. Colored Outer Ranks',
        desc: 'Light squares on the outer two ranks show each side’s targeting colors. Host (bottom) is Green (Rank 1 Power) & Red (Rank 2 Pawns). Guest (top) is Yellow (Rank 7 Pawns) & Blue (Rank 8 Power).',
        caption: 'Click a zone button to spotlight that rank on the mini-board.',
        setup: () => {
          this.miniState = createChessState();
          this.highlightedTargets = [];
          this.selectedSquare = null;
          this.legalDestinations = [];
          this.feedback = 'Try clicking a color zone button!';
        },
        renderControls: () => {
          const zones = [
            { label: 'Green · Host Power (Rank 1)', row: 7, msg: 'Green cards target Host Power Pieces on Ranks 1–8!' },
            { label: 'Red · Host Pawns (Rank 2)', row: 6, msg: 'Red cards target Host Pawns on a specific column!' },
            { label: 'Yellow · Guest Pawns (Rank 7)', row: 1, msg: 'Yellow cards target Guest Pawns on a specific column!' },
            { label: 'Blue · Guest Power (Rank 8)', row: 0, msg: 'Blue cards target Guest Power Pieces on a specific column!' },
          ];
          zones.forEach((z) => {
            const b = document.createElement('button');
            b.className = 'btn btn-sm btn-ghost';
            b.textContent = z.label;
            b.onclick = () => {
              sound.selectPiece();
              this.highlightedTargets = [];
              for (let c = 0; c < 8; c++) {
                if (this.miniState.board[z.row][c]) {
                  this.highlightedTargets.push({ row: z.row, col: c, moves: [] });
                }
              }
              this.feedback = z.msg;
              this.renderBoard();
              this.elFeedback.textContent = this.feedback;
            };
            this.elZone.appendChild(b);
          });
        },
      },
      {
        title: '2. Card-to-Piece Targeting',
        desc: 'Play a card to force your opponent to move! The number picks Column 1–8 (left to right), and the color picks Power Pieces or Pawns. Number 9 always targets the King anywhere on the board.',
        caption: 'Play a sample card below, then click the glowing piece and move it.',
        setup: () => {
          this.miniState = createChessState();
          // Open e7 pawn square for King demo
          this.miniState.board[1][4] = null;
          this.miniState.board[3][4] = { id: 'tut-gp', side: SIDES.GUEST, type: 'P', hasMoved: true };
          this.highlightedTargets = [];
          this.selectedSquare = null;
          this.legalDestinations = [];
          this.feedback = 'Click a card to trigger Single Target Glow!';
        },
        renderControls: () => {
          const cards = [
            { id: 't1', kind: 'number', color: 'blue', value: 2, label: '2' },
            { id: 't2', kind: 'number', color: 'yellow', value: 4, label: '4' },
            { id: 't3', kind: 'number', color: 'blue', value: 9, label: '9 (King)' },
          ];
          cards.forEach((card) => {
            const btn = this.makeMiniCardButton(card, () => {
              sound.playCard();
              const res = getTargetedMoveOptions(this.miniState, SIDES.GUEST, card);
              this.highlightedTargets = res.targets;
              this.selectedSquare = null;
              this.legalDestinations = [];
              this.feedback =
                card.value === 9
                  ? 'Number 9 targets the King regardless of column! Click the glowing King.'
                  : `Targeted ${res.targets.length} piece on Column ${card.value}. Click it to move!`;
              this.renderBoard();
              this.elFeedback.textContent = this.feedback;
            });
            this.elZone.appendChild(btn);
          });
        },
      },
      {
        title: '3. Multi-Piece Pulse & Fallback',
        desc: 'If multiple valid pieces match a column, ALL of them pulse! Clicking one locks it in solid glow and shows its moves. If a targeted column has zero legal moves, the Fallback Rule lets the player move any Rook, Knight, or Bishop.',
        caption: 'Test both Multi-Piece Pulsing and Blocked-Column Fallback.',
        setup: () => {
          this.miniState = createChessState();
          // Put an extra promoted Guest Rook on Column 4 (row 2, col 3) and clear d7 pawn
          this.miniState.board[1][3] = null;
          this.miniState.board[2][3] = { id: 'tut-gr-promo', side: SIDES.GUEST, type: 'R', hasMoved: true, promoted: true };
          this.highlightedTargets = [];
          this.selectedSquare = null;
          this.legalDestinations = [];
          this.feedback = 'Try "Blue 4 (Multi-Pulse)" or "Blue 1 (Blocked Fallback)"!';
        },
        renderControls: () => {
          const bMulti = document.createElement('button');
          bMulti.className = 'btn btn-sm btn-primary';
          bMulti.textContent = 'Play Blue 4 (2 Power Pieces Pulse)';
          bMulti.onclick = () => {
            sound.playCard();
            const res = getTargetedMoveOptions(this.miniState, SIDES.GUEST, { kind: 'number', color: 'blue', value: 4 });
            this.highlightedTargets = res.targets;
            this.selectedSquare = null;
            this.legalDestinations = [];
            this.feedback = 'Both Power Pieces on Col 4 are pulsing! Click one to lock it.';
            this.renderBoard();
            this.elFeedback.textContent = this.feedback;
          };

          const bFallback = document.createElement('button');
          bFallback.className = 'btn btn-sm btn-accent';
          bFallback.textContent = 'Play Blue 1 (Blocked Rook → Fallback!)';
          bFallback.onclick = () => {
            sound.actionAlert();
            const res = getTargetedMoveOptions(this.miniState, SIDES.GUEST, { kind: 'number', color: 'blue', value: 1 });
            this.highlightedTargets = res.targets;
            this.selectedSquare = null;
            this.legalDestinations = [];
            this.feedback = 'Col 1 Rook is blocked! Fallback Rule lets Guest move any Rook/Knight/Bishop!';
            this.renderBoard();
            this.elFeedback.textContent = this.feedback;
          };

          this.elZone.append(bMulti, bFallback);
        },
      },
      {
        title: '4. UNO Action & Wild Cards',
        desc: 'Special cards bend the match: Skip cancels opponent’s move; Reverse swaps 2 opponent pieces OR undoes your last move; Draw 2 grants 1 Free Move; Draw 4 grants 2 Free Moves with 2 different pieces; Wild picks the opponent row color.',
        caption: 'Click an Action Card to watch its effect live.',
        setup: () => {
          this.miniState = createChessState();
          this.highlightedTargets = [];
          this.selectedSquare = null;
          this.legalDestinations = [];
          this.feedback = 'Tap any action card to see how it works!';
        },
        renderControls: () => {
          const demos = [
            {
              label: 'SKIP',
              cls: 'color-blue',
              fn: () => {
                this.highlightedTargets = [];
                this.feedback = 'SKIP: Cancels opponent’s chess move — they immediately play a card back!';
              },
            },
            {
              label: 'REVERSE (Swap)',
              cls: 'color-red',
              fn: () => {
                swapOpponentPieces(this.miniState, SIDES.GUEST, { row: 0, col: 1 }, { row: 0, col: 3 });
                this.highlightedTargets = [
                  { row: 0, col: 1, moves: [] },
                  { row: 0, col: 3, moves: [] },
                ];
                this.feedback = 'REVERSE Option A: Swapped Guest Knight (B8) and Queen (D8)! (Or Option B: Undo own last move).';
              },
            },
            {
              label: 'DRAW 2 (1 Free)',
              cls: 'color-green',
              fn: () => {
                const res = getTargetedMoveOptions(this.miniState, SIDES.HOST, { kind: 'wild' }, 'red');
                this.highlightedTargets = res.targets;
                this.feedback = 'DRAW 2: Grants YOU 1 Free Move with any legal piece!';
              },
            },
            {
              label: 'DRAW 4 (2 Free)',
              cls: 'color-wild',
              fn: () => {
                this.highlightedTargets = [];
                this.feedback = 'DRAW 4: Grants YOU 2 Free Moves in a row using 2 different pieces!';
              },
            },
            {
              label: 'WILD',
              cls: 'color-wild',
              fn: () => {
                const res = getTargetedMoveOptions(this.miniState, SIDES.GUEST, { kind: 'wild' }, 'yellow');
                this.highlightedTargets = res.targets;
                this.feedback = 'WILD: Choose Power Row or Pawn Row (Yellow Pawns highlighted here)!';
              },
            },
          ];

          demos.forEach((d) => {
            const b = document.createElement('button');
            b.className = `btn btn-sm ${d.cls}`;
            b.textContent = d.label;
            b.onclick = () => {
              sound.actionAlert();
              d.fn();
              this.selectedSquare = null;
              this.legalDestinations = [];
              this.renderBoard();
              this.elFeedback.textContent = this.feedback;
            };
            this.elZone.appendChild(b);
          });
        },
      },
      {
        title: '5. Deck Reshuffle & Win Condition',
        desc: 'Hands stay at 5 unique valid cards until your deck empties — triggering a 4–5 second fullscreen reshuffle break and 1s card deal. Capturing the opponent’s King wins the match immediately!',
        caption: 'Click "Capture Exposed King" to see an instant CHENO win.',
        setup: () => {
          this.miniState = createChessState();
          this.miniState.board[1][4] = null;
          this.miniState.board[6][4] = null;
          this.miniState.board[4][4] = { id: 'tut-wq', side: SIDES.HOST, type: 'Q', hasMoved: true };
          const queenMoves = [
            { fromRow: 4, fromCol: 4, toRow: 0, toCol: 4, isCapture: true },
          ];
          this.highlightedTargets = [{ row: 4, col: 4, moves: queenMoves }];
          this.selectedSquare = { row: 4, col: 4 };
          this.legalDestinations = queenMoves;
          this.feedback = 'Click the Guest King on E8 to capture it and win!';
        },
        renderControls: () => {
          const bReset = document.createElement('button');
          bReset.className = 'btn btn-sm btn-secondary';
          bReset.textContent = 'Reset Demo';
          bReset.onclick = () => {
            this.goToStep(4);
          };
          this.elZone.appendChild(bReset);
        },
      },
    ];

    this.btnPrev.onclick = () => this.goToStep(this.step - 1);
    this.btnNext.onclick = () => {
      if (this.step < this.steps.length - 1) {
        this.goToStep(this.step + 1);
      } else {
        document.getElementById('btn-tutorial-back').click();
      }
    };
  }

  start() {
    this.goToStep(0);
  }

  goToStep(idx) {
    this.step = Math.max(0, Math.min(this.steps.length - 1, idx));
    const s = this.steps[this.step];
    s.setup();

    this.elCounter.textContent = `Step ${this.step + 1} / ${this.steps.length}`;
    this.elTitle.textContent = s.title;
    this.elDesc.textContent = s.desc;
    this.elCaption.textContent = s.caption;
    this.elFeedback.textContent = this.feedback;

    this.elZone.innerHTML = '';
    s.renderControls();

    this.elDots.innerHTML = '';
    this.steps.forEach((_, i) => {
      const dot = document.createElement('span');
      dot.className = `tut-dot ${i === this.step ? 'active' : ''}`;
      this.elDots.appendChild(dot);
    });

    this.btnPrev.disabled = this.step === 0;
    this.btnNext.textContent = this.step === this.steps.length - 1 ? 'Finish ✓' : 'Next →';
    this.renderBoard();
  }

  makeMiniCardButton(card, onClick) {
    const b = document.createElement('button');
    b.className = `btn btn-sm color-${card.color}`;
    b.textContent = `${card.color.toUpperCase()} ${card.label}`;
    b.onclick = onClick;
    return b;
  }

  renderBoard() {
    this.elBoard.innerHTML = '';
    const multiTarget = this.highlightedTargets.length > 1;

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const sq = document.createElement('div');
        const isLight = (r + c) % 2 === 0;
        let zoneCls = '';
        if (isLight) {
          if (r === 7) zoneCls = 'zone-green';
          else if (r === 6) zoneCls = 'zone-red';
          else if (r === 1) zoneCls = 'zone-yellow';
          else if (r === 0) zoneCls = 'zone-blue';
        }
        sq.className = `sq ${isLight ? 'light' : 'dark'} ${zoneCls}`;

        const targetMatch = this.highlightedTargets.find((t) => t.row === r && t.col === c);
        const isSelected = this.selectedSquare && this.selectedSquare.row === r && this.selectedSquare.col === c;
        const legalDest = this.legalDestinations.find((m) => m.toRow === r && m.toCol === c);

        if (isSelected) {
          sq.classList.add('target-locked', 'clickable');
        } else if (targetMatch) {
          if (this.selectedSquare) {
            sq.classList.add('clickable');
          } else {
            sq.classList.add(multiTarget ? 'target-pulse' : 'target-single', 'clickable');
          }
        }

        if (legalDest) {
          sq.classList.add('clickable');
          if (legalDest.isCapture) {
            sq.classList.add('legal-capture');
          } else {
            const dot = document.createElement('div');
            dot.className = 'move-dot';
            sq.appendChild(dot);
          }
        }

        const piece = this.miniState.board[r][c];
        if (piece) {
          const wrap = document.createElement('div');
          wrap.className = 'chess-piece-wrap';
          wrap.innerHTML = renderPieceSvg(piece.type, piece.side);
          sq.appendChild(wrap);
        }

        sq.onclick = () => this.onSquareClick(r, c, targetMatch, legalDest);
        this.elBoard.appendChild(sq);
      }
    }
  }

  onSquareClick(r, c, targetMatch, legalDest) {
    if (legalDest && this.selectedSquare) {
      const res = applyChessMove(this.miniState, legalDest);
      if (res.winner) {
        sound.win();
        this.feedback = 'King captured! Instant Victory!';
      } else {
        sound.movePiece();
        this.feedback = 'Moved cleanly! In a real match, you now play a card back.';
      }
      this.highlightedTargets = [];
      this.selectedSquare = null;
      this.legalDestinations = [];
      this.elFeedback.textContent = this.feedback;
      this.renderBoard();
      return;
    }

    if (targetMatch && targetMatch.moves && targetMatch.moves.length > 0) {
      sound.selectPiece();
      this.selectedSquare = { row: r, col: c };
      this.legalDestinations = targetMatch.moves;
      this.feedback = 'Piece locked! Now click a highlighted legal square.';
      this.elFeedback.textContent = this.feedback;
      this.renderBoard();
    }
  }
}
