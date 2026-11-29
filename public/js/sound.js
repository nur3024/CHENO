/**
 * Zero-dependency Web Audio API Sound Effects for CHENO.
 */
class SoundEngine {
  constructor() {
    this.enabled = true;
    this.ctx = null;
  }

  setEnabled(val) {
    this.enabled = Boolean(val);
  }

  ensureCtx() {
    if (!this.enabled) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration, type = 'sine', gain = 0.08, delay = 0) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    g.gain.setValueAtTime(gain, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playCard() {
    this.tone(420, 0.08, 'triangle', 0.09, 0);
    this.tone(620, 0.1, 'triangle', 0.07, 0.04);
  }

  selectPiece() {
    this.tone(540, 0.06, 'sine', 0.06, 0);
  }

  movePiece() {
    this.tone(240, 0.09, 'triangle', 0.11, 0);
    this.tone(320, 0.07, 'sine', 0.06, 0.03);
  }

  capturePiece() {
    this.tone(180, 0.14, 'sawtooth', 0.09, 0);
    this.tone(120, 0.18, 'triangle', 0.11, 0.04);
  }

  actionAlert() {
    this.tone(523.25, 0.09, 'sine', 0.08, 0);
    this.tone(659.25, 0.11, 'sine', 0.08, 0.07);
    this.tone(783.99, 0.14, 'sine', 0.08, 0.14);
  }

  reshuffle() {
    for (let i = 0; i < 6; i++) {
      this.tone(280 + i * 45, 0.06, 'triangle', 0.05, i * 0.09);
    }
  }

  win() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => this.tone(n, 0.22, 'triangle', 0.09, idx * 0.1));
  }
}

export const sound = new SoundEngine();
