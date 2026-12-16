import { renderPieceSvg } from './pieces.js';
import { sound } from './sound.js';
import { TutorialController } from './tutorial.js';
import { LocalMatchController } from './localGame.js';
import { BotMatchController } from './botGame.js';
import {
  SIDES,
  COLOR_META,
  TARGET_COLORS_BY_DEFENDER,
  PIECE_VALUES,
  opponentOf,
} from '../shared/chessEngine.js';

function normalizeServerInput(raw) {
  let clean = String(raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  if (!/^https?:\/\//i.test(clean)) {
    clean = `http://${clean}`;
  }
  try {
    const u = new URL(clean);
    if (!u.port) u.port = '3000';
    return u.origin;
  } catch {
    return '';
  }
}

class ChenoApp {
  constructor() {
    this.ws = null;
    this.wsConnected = false;
    this.heartbeatTimer = null;
    this.roomCode = null;
    this.mySide = null;
    this.myToken = null;
    this.gameState = null;
    this.localController = null;

    // UI interaction state
    this.selectedPieceSquare = null;
    this.pendingPromotionMove = null;
    this.swapSelection = [];
    this.reshuffleAnimTimer = null;
    this.activeReshuffleKey = null;

    // Only two settings: Theme (dark/light) & Sound Effects (on/off)
    this.settings = {
      theme: 'dark',
      sound: true,
    };
    this.loadSettings();

    this.wsReconnectTimer = null;
    this.isFileOrigin = window.location.protocol === 'file:';
    this.serverBaseUrl = this.resolveInitialServerUrl();
    this.tutorial = new TutorialController();
    this.bindElements();
    this.syncSettingsUI();
    this.bindEvents();
    this.fetchLanInfo();
    this.connectWebSocket();
    this.handleUrlRoomParam();
  }

  resolveInitialServerUrl() {
    const saved = localStorage.getItem('cheno_server_url');
    if (this.isFileOrigin) {
      return saved ? normalizeServerInput(saved) : '';
    }
    return window.location.origin;
  }

  async fetchLanInfo() {
    const target = this.serverBaseUrl;
    if (!target) {
      if (this.elLanUrlDisplay) this.elLanUrlDisplay.textContent = 'Enter Ubuntu WiFi IP below';
      return;
    }
    try {
      const res = await fetch(`${target}/api/lan-info`);
      if (!res.ok) throw new Error('no lan info');
      const data = await res.json();
      const url = data.urls?.[0] || target;
      if (this.elLanUrlDisplay) this.elLanUrlDisplay.textContent = url;
    } catch {
      if (this.elLanUrlDisplay) this.elLanUrlDisplay.textContent = target;
    }
  }

  loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem('cheno_settings') || '{}');
      if (saved.theme === 'light' || saved.theme === 'dark') {
        this.settings.theme = saved.theme;
      }
      if (typeof saved.sound === 'boolean') {
        this.settings.sound = saved.sound;
      }
    } catch {}
    document.body.dataset.theme = this.settings.theme;
    sound.setEnabled(this.settings.sound);
  }

  saveSettings() {
    localStorage.setItem('cheno_settings', JSON.stringify(this.settings));
    document.body.dataset.theme = this.settings.theme;
    sound.setEnabled(this.settings.sound);
    this.syncSettingsUI();
  }

  syncSettingsUI() {
    const themeLabel = this.settings.theme === 'light' ? 'Light Mode' : 'Dark Mode';
    if (this.elBtnThemeToggle) this.elBtnThemeToggle.textContent = themeLabel;
    if (this.elBtnModalThemeToggle) this.elBtnModalThemeToggle.textContent = themeLabel;
    if (this.elDrawerSoundToggle) this.elDrawerSoundToggle.checked = this.settings.sound;
    if (this.elModalSoundToggle) this.elModalSoundToggle.checked = this.settings.sound;
  }

  bindElements() {
    this.screens = {
      menu: document.getElementById('screen-menu'),
      lobby: document.getElementById('screen-lobby'),
      tutorial: document.getElementById('screen-tutorial'),
      game: document.getElementById('screen-game'),
    };

    this.elToastContainer = document.getElementById('toast-container');
    this.elWsPill = document.getElementById('lobby-ws-pill');
    this.elInputName = document.getElementById('input-player-name');
    this.elInputCode = document.getElementById('input-room-code');
    this.elLanUrlDisplay = document.getElementById('lan-url-display');
    this.elInputServerUrl = document.getElementById('input-server-url');
    this.elBtnCopyLan = document.getElementById('btn-copy-lan');
    this.elBtnConnectServer = document.getElementById('btn-connect-server');
    this.elLobbyChoice = document.getElementById('lobby-choice-grid');
    this.elLobbyWaiting = document.getElementById('lobby-waiting-box');
    this.elWaitingCode = document.getElementById('waiting-room-code');
    this.elWaitingStatus = document.getElementById('waiting-status-text');

    // Top-left: Room Code + Local Player info
    this.elGameRoomBadge = document.getElementById('game-room-badge');
    this.elLocalSideDot = document.getElementById('local-side-dot');
    this.elLocalName = document.getElementById('local-name');
    this.elLocalSideBadge = document.getElementById('local-side-badge');
    this.elLocalDeckInfo = document.getElementById('local-deck-info');
    this.elLocalCaptures = document.getElementById('local-captures');

    // Top-center status
    this.elGameTurnBadge = document.getElementById('game-turn-badge');
    this.elPhaseBanner = document.getElementById('game-phase-banner');
    this.elActiveCardChip = document.getElementById('active-card-chip');

    // Top-right nav & hamburger settings drawer
    this.elBtnHistory = document.getElementById('btn-history');
    this.elBtnGameMenu = document.getElementById('btn-game-menu');
    this.elSettingsDrawer = document.getElementById('settings-drawer');
    this.elBtnThemeToggle = document.getElementById('btn-theme-toggle');
    this.elDrawerSoundToggle = document.getElementById('drawer-sound-toggle');

    // Board & Hand
    this.elBoard = document.getElementById('chess-board');
    this.elHandPrompt = document.getElementById('hand-prompt');
    this.elLocalHand = document.getElementById('local-hand');

    // Bottom-left: Opponent info (no inline log box)
    this.elOppHbDot = document.getElementById('opp-heartbeat-dot');
    this.elOppName = document.getElementById('opp-name');
    this.elOppSideBadge = document.getElementById('opp-side-badge');
    this.elOppDeckInfo = document.getElementById('opp-deck-info');
    this.elOppCaptures = document.getElementById('opp-captures');
    this.elOppHandCountPill = document.getElementById('opp-hand-count-pill');

    // History floating modal
    this.elModalHistory = document.getElementById('modal-history');
    this.elBtnHistoryClose = document.getElementById('btn-history-close');
    this.elHistoryFeed = document.getElementById('history-feed');

    // Main Menu Settings modal controls
    this.elModalSettings = document.getElementById('modal-settings');
    this.elBtnModalThemeToggle = document.getElementById('btn-modal-theme-toggle');
    this.elModalSoundToggle = document.getElementById('set-sound');

    // Other Modals & Overlays
    this.elOverlayReshuffle = document.getElementById('overlay-reshuffle');
    this.elReshuffleStage = document.getElementById('reshuffle-cards-stage');
    this.elReshuffleTitle = document.getElementById('reshuffle-title');
    this.elReshuffleSub = document.getElementById('reshuffle-subtitle');
    this.elReshuffleBar = document.getElementById('reshuffle-progress-bar');

    this.elModalWild = document.getElementById('modal-wild');
    this.elWildOptions = document.getElementById('wild-color-options');
    this.elModalReverse = document.getElementById('modal-reverse');
    this.elBtnReverseSwap = document.getElementById('btn-reverse-swap');
    this.elBtnReverseUndo = document.getElementById('btn-reverse-undo');
    this.elModalPromo = document.getElementById('modal-promotion');
    this.elPromoOptions = document.getElementById('promotion-options');
    this.elModalAbort = document.getElementById('modal-abort');
    this.selectedBotDifficulty = 'medium';
    this.selectedBotSide = SIDES.HOST;
    this.elModalBot = document.getElementById('modal-bot');
    this.elModalGameOver = document.getElementById('modal-gameover');
  }

  bindEvents() {
    // Menu
    document.getElementById('btn-menu-play').onclick = () => this.showScreen('lobby');
    document.getElementById('btn-menu-computer').onclick = () => {
      this.elModalBot.classList.remove('hidden');
    };
    document.getElementById('btn-menu-tutorial').onclick = () => {
      this.tutorial.start();
      this.showScreen('tutorial');
    };
    document.getElementById('btn-menu-settings').onclick = () => this.openSettingsModal();

    // Bot setup modal
    const closeBotModal = () => this.elModalBot.classList.add('hidden');
    document.getElementById('btn-bot-close').onclick = closeBotModal;
    document.getElementById('btn-bot-cancel').onclick = closeBotModal;
    document.querySelectorAll('#bot-difficulty-grid .diff-card').forEach((btn) => {
      btn.onclick = () => {
        this.selectedBotDifficulty = btn.dataset.diff || 'medium';
        document.querySelectorAll('#bot-difficulty-grid .diff-card').forEach((b) => {
          b.classList.toggle('selected', b === btn);
        });
      };
    });
    document.querySelectorAll('.bot-side-row .side-pick').forEach((btn) => {
      btn.onclick = () => {
        this.selectedBotSide = btn.dataset.side === 'guest' ? SIDES.GUEST : SIDES.HOST;
        document.querySelectorAll('.bot-side-row .side-pick').forEach((b) => {
          b.classList.toggle('selected', b === btn);
        });
      };
    });
    document.getElementById('btn-bot-start').onclick = () => {
      closeBotModal();
      this.startBotMatch(this.selectedBotDifficulty, this.selectedBotSide);
    };

    // Lobby
    document.getElementById('btn-lobby-back').onclick = () => {
      this.leaveRoom();
      this.showScreen('menu');
    };
    document.getElementById('btn-tutorial-back').onclick = () => this.showScreen('menu');

    document.getElementById('btn-create-room').onclick = () => {
      const name = this.elInputName.value.trim() || 'Host';
      this.sendWs({ type: 'CREATE_ROOM', name });
    };

    document.getElementById('btn-join-room').onclick = () => {
      const code = this.elInputCode.value.trim().toUpperCase();
      const name = this.elInputName.value.trim() || 'Guest';
      if (code.length !== 6) {
        this.toast('Enter a valid 6-character join code.', true);
        return;
      }
      this.sendWs({ type: 'JOIN_ROOM', code, name });
    };

    this.elInputCode.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('btn-join-room').click();
    });

    if (this.elInputServerUrl && this.serverBaseUrl && this.isFileOrigin) {
      this.elInputServerUrl.value = this.serverBaseUrl.replace(/^https?:\/\//i, '');
    }

    if (this.elBtnCopyLan) {
      this.elBtnCopyLan.onclick = () => {
        const val = this.elLanUrlDisplay?.textContent?.trim();
        if (val && val.startsWith('http')) {
          navigator.clipboard?.writeText(val);
          this.toast(`Copied WiFi URL: ${val}`);
        }
      };
    }

    if (this.elBtnConnectServer) {
      const doConnect = () => {
        const normalized = normalizeServerInput(this.elInputServerUrl.value);
        if (!normalized) {
          this.toast('Enter a valid IP/URL, e.g. 192.168.1.42:3000', true);
          return;
        }
        this.serverBaseUrl = normalized;
        localStorage.setItem('cheno_server_url', normalized);
        this.toast(`Connecting to ${normalized}...`);
        this.fetchLanInfo();
        this.connectWebSocket();
      };
      this.elBtnConnectServer.onclick = doConnect;
      this.elInputServerUrl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') doConnect();
      });
    }

    document.getElementById('btn-copy-code').onclick = () => {
      if (this.roomCode) {
        navigator.clipboard?.writeText(this.roomCode);
        this.toast(`Copied room code ${this.roomCode}`);
      }
    };

    document.getElementById('btn-copy-link').onclick = () => {
      if (this.roomCode) {
        const url = `${window.location.origin}/?room=${this.roomCode}`;
        navigator.clipboard?.writeText(url);
        this.toast('Copied invite link!');
      }
    };

    document.getElementById('btn-cancel-room').onclick = () => {
      this.leaveRoom();
      this.resetLobbyUI();
    };

    document.getElementById('btn-start-local').onclick = () => {
      this.startLocalMatch();
    };

    // Top-right History floating modal
    this.elBtnHistory.onclick = () => {
      this.closeSettingsDrawer();
      this.elModalHistory.classList.remove('hidden');
    };
    this.elBtnHistoryClose.onclick = () => {
      this.elModalHistory.classList.add('hidden');
    };
    this.elModalHistory.addEventListener('click', (e) => {
      if (e.target === this.elModalHistory) {
        this.elModalHistory.classList.add('hidden');
      }
    });

    // Top-right Hamburger Settings Drawer
    this.elBtnGameMenu.onclick = (e) => {
      e.stopPropagation();
      const willOpen = this.elSettingsDrawer.classList.contains('hidden');
      this.elSettingsDrawer.classList.toggle('hidden', !willOpen);
      this.elBtnGameMenu.setAttribute('aria-expanded', String(willOpen));
    };
    this.elSettingsDrawer.addEventListener('click', (e) => e.stopPropagation());
    document.addEventListener('click', () => this.closeSettingsDrawer());

    const toggleTheme = () => {
      this.settings.theme = this.settings.theme === 'dark' ? 'light' : 'dark';
      this.saveSettings();
    };
    this.elBtnThemeToggle.onclick = toggleTheme;
    this.elBtnModalThemeToggle.onclick = toggleTheme;

    this.elDrawerSoundToggle.onchange = (e) => {
      this.settings.sound = e.target.checked;
      this.saveSettings();
    };
    this.elModalSoundToggle.onchange = (e) => {
      this.settings.sound = e.target.checked;
      this.saveSettings();
    };

    // Abort controls
    document.getElementById('btn-abort-game').onclick = () => {
      this.closeSettingsDrawer();
      this.elModalAbort.classList.remove('hidden');
    };
    document.getElementById('btn-abort-cancel').onclick = () => {
      this.elModalAbort.classList.add('hidden');
    };
    document.getElementById('btn-abort-confirm').onclick = () => {
      this.elModalAbort.classList.add('hidden');
      if (this.localController) {
        this.localController.destroy();
        this.localController = null;
        this.gameState = null;
        this.showScreen('menu');
        this.toast('Local match aborted.');
      } else {
        this.sendWs({ type: 'ABORT_GAME' });
      }
    };

    // Reverse choices
    this.elBtnReverseSwap.onclick = () => {
      if (this.localController) this.localController.chooseReverseOption('swap');
      else this.sendWs({ type: 'CHOOSE_REVERSE_OPTION', option: 'swap' });
    };
    this.elBtnReverseUndo.onclick = () => {
      if (this.localController) this.localController.chooseReverseOption('undo');
      else this.sendWs({ type: 'CHOOSE_REVERSE_OPTION', option: 'undo' });
    };

    // Main Menu Settings modal close
    const closeSettingsModal = () => this.elModalSettings.classList.add('hidden');
    document.getElementById('btn-settings-close').onclick = closeSettingsModal;
    document.getElementById('btn-settings-done').onclick = closeSettingsModal;

    // Game Over modal
    document.getElementById('btn-gameover-rematch').onclick = () => {
      if (this.localController) {
        this.elModalGameOver.classList.add('hidden');
        this.localController.reset();
      } else {
        this.sendWs({ type: 'REQUEST_REMATCH' });
        const rematchBtn = document.getElementById('btn-gameover-rematch');
        rematchBtn.textContent = 'Waiting for Opponent...';
        rematchBtn.disabled = true;
      }
    };
    document.getElementById('btn-gameover-menu').onclick = () => {
      this.elModalGameOver.classList.add('hidden');
      this.leaveRoom();
      if (this.localController) {
        this.localController.destroy();
        this.localController = null;
      }
      this.gameState = null;
      this.showScreen('menu');
    };
  }

  closeSettingsDrawer() {
    this.elSettingsDrawer?.classList.add('hidden');
    this.elBtnGameMenu?.setAttribute('aria-expanded', 'false');
  }

  openSettingsModal() {
    this.syncSettingsUI();
    this.elModalSettings.classList.remove('hidden');
  }

  showScreen(name) {
    Object.entries(this.screens).forEach(([k, el]) => {
      el.classList.toggle('active', k === name);
    });
  }

  toast(message, isError = false) {
    const el = document.createElement('div');
    el.className = `toast ${isError ? 'error' : ''}`;
    el.textContent = message;
    this.elToastContainer.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  handleUrlRoomParam() {
    const params = new URLSearchParams(window.location.search);
    const room = params.get('room');
    if (room && room.length === 6) {
      this.elInputCode.value = room.toUpperCase();
      this.showScreen('lobby');
    }
  }

  connectWebSocket() {
    if (this.wsReconnectTimer) {
      clearTimeout(this.wsReconnectTimer);
      this.wsReconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {}
      this.ws = null;
    }

    if (!this.serverBaseUrl) {
      this.wsConnected = false;
      this.elWsPill.textContent = 'Enter WiFi IP';
      this.elWsPill.className = 'ws-pill offline';
      return;
    }

    let wsUrl;
    try {
      const u = new URL(this.serverBaseUrl);
      const proto = u.protocol === 'https:' ? 'wss:' : 'ws:';
      wsUrl = `${proto}//${u.host}`;
    } catch {
      this.elWsPill.textContent = 'Invalid URL';
      this.elWsPill.className = 'ws-pill offline';
      return;
    }

    this.ws = new WebSocket(wsUrl);

    this.ws.onopen = () => {
      this.wsConnected = true;
      this.elWsPill.textContent = 'Server Online';
      this.elWsPill.className = 'ws-pill online';
      this.fetchLanInfo();

      const savedSession = sessionStorage.getItem('cheno_session');
      if (savedSession && !this.localController) {
        try {
          const { code, token } = JSON.parse(savedSession);
          if (code && token) {
            this.sendWs({ type: 'RECONNECT', code, token });
          }
        } catch {}
      }

      if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = setInterval(() => {
        if (this.wsConnected && this.roomCode && !this.localController) {
          this.sendWs({ type: 'HEARTBEAT', code: this.roomCode, side: this.mySide });
        }
      }, 2000);
    };

    this.ws.onclose = () => {
      this.wsConnected = false;
      this.elWsPill.textContent = 'Offline / Retry';
      this.elWsPill.className = 'ws-pill offline';
      this.wsReconnectTimer = setTimeout(() => this.connectWebSocket(), 2500);
    };

    this.ws.onmessage = (evt) => {
      let msg;
      try {
        msg = JSON.parse(evt.data);
      } catch {
        return;
      }
      this.handleWsMessage(msg);
    };
  }

  sendWs(payload) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      this.toast('Still connecting to server...', true);
      return;
    }
    this.ws.send(JSON.stringify(payload));
  }

  leaveRoom() {
    sessionStorage.removeItem('cheno_session');
    if (this.roomCode && this.wsConnected) {
      this.sendWs({ type: 'LEAVE_ROOM' });
    }
    this.roomCode = null;
    this.mySide = null;
    this.myToken = null;
    this.resetLobbyUI();
  }

  resetLobbyUI() {
    this.elLobbyChoice.classList.remove('hidden');
    this.elLobbyWaiting.classList.add('hidden');
  }

  handleWsMessage(msg) {
    switch (msg.type) {
      case 'ERROR':
        this.toast(msg.message, true);
        break;

      case 'ROOM_JOINED':
        this.roomCode = msg.code;
        this.mySide = msg.side;
        this.myToken = msg.token;
        sessionStorage.setItem('cheno_session', JSON.stringify({ code: msg.code, token: msg.token }));
        this.applyState(msg.state);
        break;

      case 'STATE_SYNC':
        if (msg.event === 'PLAYER_JOINED') {
          sound.actionAlert();
          this.toast('Friend joined! Match starting!');
        } else if (msg.event === 'WILD_CHOSEN' && msg.by !== this.mySide) {
          this.toast(`Opponent chose ${COLOR_META[msg.color]?.label || msg.color}!`);
        } else if (msg.event === 'REVERSE_CHOSEN' && msg.by !== this.mySide) {
          const text = msg.option === 'swap' ? 'Swap 2 of your pieces!' : 'Undo their last chess move!';
          this.toast(`Opponent chose Reverse: ${text}`);
        } else if (msg.event === 'REMATCH_STARTED') {
          this.elModalGameOver.classList.add('hidden');
          this.toast('Rematch started!');
        }
        this.applyState(msg.state, msg.event);
        break;

      case 'HEARTBEAT_STATUS':
        if (this.gameState && this.elOppHbDot) {
          this.elOppHbDot.className = `hb-dot ${msg.opponentConnected ? 'online' : 'offline'}`;
        }
        break;

      case 'GAME_ABORTED':
        sessionStorage.removeItem('cheno_session');
        this.roomCode = null;
        this.mySide = null;
        this.myToken = null;
        this.gameState = null;
        this.hideAllModals();
        this.resetLobbyUI();
        this.showScreen('menu');
        this.toast(`Match aborted by ${msg.abortedByName}. Returned to Main Menu.`);
        break;
    }
  }

  startLocalMatch() {
    this.leaveRoom();
    if (this.localController) this.localController.destroy();
    this.localController = new LocalMatchController((state) => {
      this.applyState(state);
    });
  }

  startBotMatch(difficulty, humanSide) {
    this.leaveRoom();
    if (this.localController) this.localController.destroy();
    this.localController = new BotMatchController(
      (state) => {
        this.applyState(state);
      },
      { difficulty, humanSide }
    );
  }

  applyState(state, eventName = null) {
    const prevPhase = this.gameState?.phase;
    this.gameState = state;
    this.selectedPieceSquare = null;
    this.swapSelection = [];

    if (eventName === 'CARD_PLAYED') sound.playCard();
    else if (eventName === 'MOVE_MADE') {
      if (state.winner) sound.win();
      else sound.movePiece();
    }

    if (state.phase === 'WAITING') {
      this.showScreen('lobby');
      this.elLobbyChoice.classList.add('hidden');
      this.elLobbyWaiting.classList.remove('hidden');
      this.elWaitingCode.textContent = state.code;
      this.elWaitingStatus.textContent = 'Waiting for friend to join (2s heartbeat active)...';
      return;
    }

    this.showScreen('game');
    this.renderGame(prevPhase);
  }

  hideAllModals() {
    this.elModalWild.classList.add('hidden');
    this.elModalReverse.classList.add('hidden');
    this.elModalPromo.classList.add('hidden');
    this.elModalAbort.classList.add('hidden');
    this.elModalGameOver.classList.add('hidden');
    this.elModalHistory.classList.add('hidden');
    this.elOverlayReshuffle.classList.add('hidden');
    this.closeSettingsDrawer();
  }

  renderGame(prevPhase = null) {
    const s = this.gameState;
    if (!s) return;
    const isMyTurn = s.turnSide === s.viewerSide;

    // Top-left: Room Code directly above Local Player details
    this.elGameRoomBadge.textContent = s.isBot ? s.code : s.isLocal ? 'LOCAL 2P' : `ROOM ${s.code}`;
    const me = s.viewer;
    this.elLocalName.textContent = me?.name || 'You';
    this.elLocalSideBadge.textContent = me?.side === 'host' ? 'Host (White)' : 'Guest (Black)';
    this.elLocalSideBadge.className = `side-badge ${me?.side || 'host'}`;
    this.elLocalSideDot.className = `side-dot ${me?.side || 'host'}`;
    this.elLocalDeckInfo.textContent = `Deck: ${me?.drawPileCount ?? 0} · Used: ${me?.discardPileCount ?? 0}`;
    this.renderCaptureRack(this.elLocalCaptures, s.capturedBy[me?.side || s.viewerSide]);

    // Top-center: Turn & Active Card status
    this.elGameTurnBadge.textContent = `Turn ${s.turnNumber}`;
    this.elPhaseBanner.textContent = this.getPhaseDescription(s);
    this.elPhaseBanner.className = `phase-banner ${isMyTurn ? '' : 'waiting'}`;

    if (s.activeCard) {
      const cColor = s.chosenWildColor || s.activeCard.color;
      this.elActiveCardChip.classList.remove('hidden');
      this.elActiveCardChip.className = `active-card-chip color-${cColor}`;
      this.elActiveCardChip.textContent = `${COLOR_META[cColor]?.label || ''} ${s.activeCard.label}`;
    } else {
      this.elActiveCardChip.classList.add('hidden');
    }

    // Bottom-left: Opponent details (NO inline log box, NO 5 face-down card backs)
    const opp = s.opponent;
    this.elOppName.textContent = opp?.name || 'Opponent';
    this.elOppSideBadge.textContent = opp?.side === 'host' ? 'Host (White)' : 'Guest (Black)';
    this.elOppSideBadge.className = `side-badge ${opp?.side || 'guest'}`;
    this.elOppHbDot.className = `hb-dot ${opp?.connected ? 'online' : 'offline'}`;
    this.elOppDeckInfo.textContent = `Deck: ${opp?.drawPileCount ?? 0} · Used: ${opp?.discardPileCount ?? 0}`;
    this.elOppHandCountPill.textContent = `Hand: ${opp?.handCount ?? 0}`;
    this.renderCaptureRack(this.elOppCaptures, s.capturedBy[opp?.side || opponentOf(s.viewerSide)]);

    // Match History Modal Feed
    this.elHistoryFeed.innerHTML = '';
    for (const item of s.actionFeed || []) {
      const div = document.createElement('div');
      div.className = `feed-item ${item.kind || ''}`;
      div.textContent = item.text;
      this.elHistoryFeed.appendChild(div);
    }

    // Board & Hand
    this.renderBoard();
    this.renderLocalHand();

    // Modals & Overlays
    this.syncModals(prevPhase);
  }

  getPhaseDescription(s) {
    const isMe = s.turnSide === s.viewerSide;
    const actor = isMe ? (s.isLocal ? `${s.viewer.name}'s` : 'Your') : `${s.opponent?.name}'s`;

    switch (s.phase) {
      case 'PLAY_CARD':
        return isMe ? `${actor} Turn: Play an UNO Card` : `Waiting for ${actor} Card Play...`;
      case 'AWAIT_WILD_COLOR':
        return isMe ? 'Choose Opponent Color Row (Wild)' : `${s.opponent?.name} choosing Wild color...`;
      case 'AWAIT_REVERSE_CHOICE':
        return isMe ? 'Choose Reverse Effect' : `${s.opponent?.name} choosing Reverse option...`;
      case 'AWAIT_REVERSE_SWAP':
        return isMe
          ? `Select 2 Opponent Pieces to Swap (${this.swapSelection.length}/2)`
          : `${s.opponent?.name} selecting pieces to swap...`;
      case 'MOVE_PIECE':
        if (!isMe) return `${s.opponent?.name} moving targeted piece...`;
        if (s.moveConstraint?.type === 'free') {
          const left = s.moveConstraint.remainingMoves;
          return `Free Chess Move! (${left} remaining${left === 1 && s.moveConstraint.excludedPieceId ? ' — pick a different piece' : ''})`;
        }
        if (s.isFallback) return 'Fallback Rule: Move any Rook, Knight, or Bishop!';
        if (s.targetOptions.length === 1) return 'Single Target Locked — Move the Glowing Piece!';
        return `Multiple Targets (${s.targetOptions.length}) — Pick a Pulsing Piece!`;
      case 'RESHUFFLE':
        return 'Deck Reshuffling...';
      case 'GAME_OVER':
        return s.winner === s.viewerSide ? 'Victory!' : 'Match Ended';
      default:
        return '';
    }
  }

  renderCaptureRack(container, capturedPieces) {
    container.innerHTML = '';
    const sorted = (capturedPieces || []).slice().sort((a, b) => (PIECE_VALUES[b.type] || 0) - (PIECE_VALUES[a.type] || 0));
    for (const p of sorted) {
      const span = document.createElement('span');
      span.className = 'captured-mini';
      span.innerHTML = renderPieceSvg(p.type, p.side);
      container.appendChild(span);
    }
  }

  renderLocalHand() {
    const s = this.gameState;
    const hand = s.viewer?.hand || [];
    const canPlayCard = s.phase === 'PLAY_CARD' && s.turnSide === s.viewerSide;

    if (canPlayCard) {
      this.elHandPrompt.textContent = `Tap a card to dictate your opponent's move! (${hand.length} left)`;
    } else if (s.phase === 'MOVE_PIECE' && s.turnSide === s.viewerSide) {
      this.elHandPrompt.textContent = `Move your piece first · ${hand.length} card${hand.length === 1 ? '' : 's'} left`;
    } else {
      this.elHandPrompt.textContent = `Batch Hand (${hand.length} card${hand.length === 1 ? '' : 's'} left)`;
    }

    this.elLocalHand.innerHTML = '';
    if (hand.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty-hand-msg';
      empty.textContent = 'Dealing next batch of 5...';
      this.elLocalHand.appendChild(empty);
      return;
    }

    for (const card of hand) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `uno-card color-${card.color} ${canPlayCard ? 'playable' : 'disabled'}`;
      el.disabled = !canPlayCard;

      const pip = card.kind === 'number' ? String(card.value) : card.label;
      const subText =
        card.kind === 'number'
          ? card.value === 9
            ? 'KING'
            : `${COLOR_META[card.color]?.role?.split(' ')[1] || ''} · C${card.value}`
          : card.kind === 'wild'
          ? 'PICK ROW'
          : 'ACTION';

      el.innerHTML = `
        <span class="card-pip-tl">${pip}</span>
        <span class="card-center">${pip}</span>
        <span class="card-sub">${subText}</span>
        <span class="card-pip-br">${pip}</span>
      `;

      el.onclick = () => {
        if (!canPlayCard) return;
        sound.playCard();
        if (this.localController) this.localController.playCard(card.id);
        else this.sendWs({ type: 'PLAY_CARD', cardId: card.id });
      };
      this.elLocalHand.appendChild(el);
    }
  }

  renderBoard() {
    const s = this.gameState;
    this.elBoard.innerHTML = '';

    // PERMANENT & MANDATORY: Each player always sees their own pieces at the bottom!
    const flip = s.viewerSide === SIDES.GUEST;
    const isMyMove = s.phase === 'MOVE_PIECE' && s.turnSide === s.viewerSide;
    const isMySwap = s.phase === 'AWAIT_REVERSE_SWAP' && s.turnSide === s.viewerSide;
    const oppSide = opponentOf(s.viewerSide);

    const targets = isMyMove ? s.targetOptions || [] : [];
    const multiTarget = targets.length > 1;
    const selectedTarget = this.selectedPieceSquare
      ? targets.find((t) => t.row === this.selectedPieceSquare.row && t.col === this.selectedPieceSquare.col)
      : null;

    const effectiveSelected =
      selectedTarget || (targets.length === 1 ? targets[0] : null);
    if (targets.length === 1 && !this.selectedPieceSquare) {
      this.selectedPieceSquare = { row: targets[0].row, col: targets[0].col };
    }

    const legalDests = effectiveSelected ? effectiveSelected.moves : [];

    for (let vr = 0; vr < 8; vr++) {
      for (let vc = 0; vc < 8; vc++) {
        const r = flip ? 7 - vr : vr;
        const c = flip ? 7 - vc : vc;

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

        if (s.lastBoardHighlight?.squares?.some((p) => p.row === r && p.col === c)) {
          sq.classList.add('last-move');
        }

        const piece = s.board[r][c];
        if (piece && piece.type === 'K' && s.inCheck?.[piece.side]) {
          sq.classList.add('in-check');
        }

        if (vr === 7) {
          const colNum = document.createElement('span');
          colNum.className = 'sq-coord-col';
          colNum.textContent = `${c + 1}`;
          sq.appendChild(colNum);
        }
        if (vc === 0) {
          const rankNum = document.createElement('span');
          rankNum.className = 'sq-coord-row';
          rankNum.textContent = `${8 - r}`;
          sq.appendChild(rankNum);
        }

        const targetMatch = targets.find((t) => t.row === r && t.col === c);
        const isLocked =
          effectiveSelected && effectiveSelected.row === r && effectiveSelected.col === c;

        if (isLocked) {
          sq.classList.add('target-locked', 'clickable');
        } else if (targetMatch) {
          if (this.selectedPieceSquare && multiTarget) {
            sq.classList.add('clickable');
          } else {
            sq.classList.add(multiTarget ? 'target-pulse' : 'target-single', 'clickable');
          }
        }

        const swapPicked = this.swapSelection.some((p) => p.row === r && p.col === c);
        if (isMySwap && piece && piece.side === oppSide) {
          sq.classList.add(swapPicked ? 'swap-picked' : 'swap-candidate', 'clickable');
        }

        const legalDest = legalDests.find((m) => m.toRow === r && m.toCol === c);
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

        if (piece) {
          const wrap = document.createElement('div');
          wrap.className = 'chess-piece-wrap';
          wrap.innerHTML = renderPieceSvg(piece.type, piece.side);
          sq.appendChild(wrap);
        }

        sq.onclick = () => this.onBoardSquareClick(r, c, targetMatch, legalDest, effectiveSelected, piece);
        this.elBoard.appendChild(sq);
      }
    }
  }

  onBoardSquareClick(r, c, targetMatch, legalDest, effectiveSelected, piece) {
    const s = this.gameState;
    if (!s || s.turnSide !== s.viewerSide) return;

    if (s.phase === 'AWAIT_REVERSE_SWAP') {
      const oppSide = opponentOf(s.viewerSide);
      if (!piece || piece.side !== oppSide) return;

      const existingIdx = this.swapSelection.findIndex((p) => p.row === r && p.col === c);
      if (existingIdx !== -1) {
        this.swapSelection.splice(existingIdx, 1);
      } else {
        this.swapSelection.push({ row: r, col: c });
      }
      sound.selectPiece();

      if (this.swapSelection.length === 2) {
        const [posA, posB] = this.swapSelection;
        this.swapSelection = [];
        if (this.localController) this.localController.submitReverseSwap(posA, posB);
        else this.sendWs({ type: 'SUBMIT_REVERSE_SWAP', posA, posB });
      } else {
        this.renderGame();
      }
      return;
    }

    if (s.phase !== 'MOVE_PIECE') return;

    if (legalDest && effectiveSelected) {
      const from = { row: effectiveSelected.row, col: effectiveSelected.col };
      const to = { row: r, col: c };
      if (legalDest.isPromotion) {
        this.openPromotionModal(from, to, s.viewerSide);
        return;
      }
      this.commitMove(from, to, 'Q');
      return;
    }

    if (targetMatch) {
      sound.selectPiece();
      this.selectedPieceSquare = { row: r, col: c };
      this.renderBoard();
    }
  }

  commitMove(from, to, promotionType = 'Q') {
    const destPiece = this.gameState.board[to.row][to.col];
    if (destPiece) sound.capturePiece();
    else sound.movePiece();

    if (this.localController) {
      this.localController.makeMove(from, to, promotionType);
    } else {
      this.sendWs({ type: 'MAKE_MOVE', from, to, promotionType });
    }
  }

  openPromotionModal(from, to, side) {
    this.pendingPromotionMove = { from, to };
    this.elPromoOptions.innerHTML = '';
    const choices = [
      { type: 'Q', label: 'Queen' },
      { type: 'R', label: 'Rook' },
      { type: 'B', label: 'Bishop' },
      { type: 'N', label: 'Knight' },
    ];
    choices.forEach((ch) => {
      const btn = document.createElement('button');
      btn.className = 'promo-btn';
      btn.innerHTML = `${renderPieceSvg(ch.type, side)}<span>${ch.label}</span>`;
      btn.onclick = () => {
        this.elModalPromo.classList.add('hidden');
        const pending = this.pendingPromotionMove;
        this.pendingPromotionMove = null;
        if (pending) this.commitMove(pending.from, pending.to, ch.type);
      };
      this.elPromoOptions.appendChild(btn);
    });
    this.elModalPromo.classList.remove('hidden');
  }

  syncModals(prevPhase) {
    const s = this.gameState;
    const isMe = s.turnSide === s.viewerSide;

    if (s.phase === 'AWAIT_WILD_COLOR' && isMe) {
      this.renderWildModal();
      this.elModalWild.classList.remove('hidden');
    } else {
      this.elModalWild.classList.add('hidden');
    }

    if (s.phase === 'AWAIT_REVERSE_CHOICE' && isMe) {
      const oppPieces = s.opponent?.pieceCount ?? 0;
      this.elBtnReverseSwap.disabled = oppPieces < 2;
      this.elBtnReverseUndo.disabled = !s.viewer?.canUndoLastMove;
      this.elModalReverse.classList.remove('hidden');
    } else {
      this.elModalReverse.classList.add('hidden');
    }

    if (s.phase === 'RESHUFFLE' && s.reshuffleInfo) {
      const key = `${s.reshuffleInfo.side}-${s.reshuffleInfo.startedAt}`;
      if (this.activeReshuffleKey !== key) {
        this.activeReshuffleKey = key;
        this.startReshuffleAnimation(s.reshuffleInfo);
      }
      this.elOverlayReshuffle.classList.remove('hidden');
    } else {
      this.activeReshuffleKey = null;
      this.elOverlayReshuffle.classList.add('hidden');
      if (this.reshuffleAnimTimer) {
        clearInterval(this.reshuffleAnimTimer);
        this.reshuffleAnimTimer = null;
      }
    }

    if (s.phase === 'GAME_OVER') {
      this.renderGameOverModal();
      this.elModalGameOver.classList.remove('hidden');
      if (prevPhase !== 'GAME_OVER') sound.win();
    } else {
      this.elModalGameOver.classList.add('hidden');
    }
  }

  renderWildModal() {
    const s = this.gameState;
    const oppSide = opponentOf(s.viewerSide);
    const colors = TARGET_COLORS_BY_DEFENDER[oppSide];
    this.elWildOptions.innerHTML = '';

    [
      { color: colors.power, title: `${COLOR_META[colors.power].label} Row`, desc: 'Target Opponent Power Pieces' },
      { color: colors.pawn, title: `${COLOR_META[colors.pawn].label} Row`, desc: 'Target Opponent Pawns' },
    ].forEach((opt) => {
      const btn = document.createElement('button');
      btn.className = `btn btn-lg color-${opt.color}`;
      btn.style.flexDirection = 'column';
      btn.innerHTML = `<strong>${opt.title}</strong><span style="font-size:0.78rem;opacity:0.9">${opt.desc}</span>`;
      btn.onclick = () => {
        sound.actionAlert();
        if (this.localController) this.localController.chooseWildColor(opt.color);
        else this.sendWs({ type: 'CHOOSE_WILD_COLOR', color: opt.color });
      };
      this.elWildOptions.appendChild(btn);
    });
  }

  startReshuffleAnimation(info) {
    sound.reshuffle();
    const who = info.side === this.gameState.viewerSide ? 'Your' : `${this.gameState.opponent?.name}'s`;
    this.elReshuffleTitle.textContent = `${who} Deck Ran Out — Reshuffling!`;
    this.elReshuffleSub.textContent = 'Shifting used cards into the main pile...';
    this.elReshuffleStage.className = 'reshuffle-cards-stage shuffling';
    this.elReshuffleBar.style.width = '0%';

    if (this.reshuffleAnimTimer) clearInterval(this.reshuffleAnimTimer);
    const total = info.shuffleDurationMs + info.dealDurationMs;
    const start = Date.now();

    this.reshuffleAnimTimer = setInterval(() => {
      const elapsed = Date.now() - start;
      const pct = Math.min(100, (elapsed / total) * 100);
      this.elReshuffleBar.style.width = `${pct}%`;

      if (elapsed >= info.shuffleDurationMs) {
        this.elReshuffleStage.className = 'reshuffle-cards-stage dealing';
        this.elReshuffleSub.textContent = 'Dealing next batch of 5 cards...';
      }
      if (elapsed >= total) {
        clearInterval(this.reshuffleAnimTimer);
        this.reshuffleAnimTimer = null;
      }
    }, 80);
  }

  renderGameOverModal() {
    const s = this.gameState;
    const badge = document.getElementById('gameover-badge');
    const title = document.getElementById('gameover-title');
    const sub = document.getElementById('gameover-subtitle');
    const statsEl = document.getElementById('gameover-stats');
    const rematchBtn = document.getElementById('btn-gameover-rematch');

    const iWon = s.winner === s.viewerSide;
    if (s.isLocal && !s.isBot) {
      badge.textContent = 'MATCH COMPLETE';
      badge.className = 'gameover-badge';
      title.textContent = `${s.winner === 'host' ? 'Host (White)' : 'Guest (Black)'} Wins!`;
    } else {
      badge.textContent = iWon ? 'VICTORY' : 'DEFEAT';
      badge.className = `gameover-badge ${iWon ? '' : 'defeat'}`;
      title.textContent = iWon ? 'You Won the Match!' : `${s.opponent?.name || 'Opponent'} Wins!`;
    }
    sub.textContent =
      s.winReason === 'king_captured'
        ? 'Victory achieved by capturing the opponent’s King!'
        : 'Match concluded.';

    const hostCap = s.capturedBy.host.length;
    const guestCap = s.capturedBy.guest.length;
    const durSec = s.stats.endedAt ? Math.round((s.stats.endedAt - s.stats.startedAt) / 1000) : 0;

    statsEl.innerHTML = `
      <div class="stat-box">
        <strong>Host Stats</strong>
        <div>Captures: ${hostCap}</div>
        <div>Moves: ${s.stats.movesMade.host}</div>
        <div>Cards Played: ${s.stats.cardsPlayed.host} (${s.stats.actionsUsed.host} Action)</div>
      </div>
      <div class="stat-box">
        <strong>Guest Stats</strong>
        <div>Captures: ${guestCap}</div>
        <div>Moves: ${s.stats.movesMade.guest}</div>
        <div>Cards Played: ${s.stats.cardsPlayed.guest} (${s.stats.actionsUsed.guest} Action)</div>
      </div>
      <div class="stat-box" style="grid-column: 1 / -1;">
        <strong>Match Summary</strong>
        <div>Total Turns: ${s.turnNumber} · Duration: ${durSec}s</div>
      </div>
    `;

    if (s.isLocal) {
      rematchBtn.textContent = 'Play Again';
      rematchBtn.disabled = false;
    } else if (s.viewer?.rematchReady) {
      rematchBtn.textContent = 'Waiting for Opponent...';
      rematchBtn.disabled = true;
    } else {
      rematchBtn.textContent = s.opponent?.rematchReady ? 'Accept Rematch!' : 'Play Again';
      rematchBtn.disabled = false;
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new ChenoApp();
});
