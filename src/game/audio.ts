// Procedural Web Audio chiptune SFX synth (inspired by pixelcore/audio/synth.js)

class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;
  public sfxEnabled = true;
  public volume = 0.75;
  private comboCount = 0;
  private lastCoinTime = 0;

  private ensure(): AudioContext | null {
    if (this.muted || !this.sfxEnabled || this.volume <= 0.005) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private tone(
    freq: number,
    duration: number,
    type: OscillatorType = 'square',
    gainPeak = 0.08,
    slideTo?: number,
    delay = 0
  ) {
    const ctx = this.ensure();
    if (!ctx) return;
    const scaledPeak = Math.max(0.0002, gainPeak * this.volume);
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(scaledPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public coin() {
    const now = performance.now();
    if (now - this.lastCoinTime < 900) {
      this.comboCount = Math.min(10, this.comboCount + 1);
    } else {
      this.comboCount = 0;
    }
    this.lastCoinTime = now;
    const semitone = Math.pow(2, this.comboCount / 12);
    this.tone(880 * semitone, 0.07, 'square', 0.055);
    this.tone(1320 * semitone, 0.12, 'triangle', 0.065, undefined, 0.05);
  }

  public buildStart() {
    this.tone(190, 0.08, 'sawtooth', 0.06, 120);
    this.tone(280, 0.08, 'square', 0.05, 220, 0.06);
  }

  public buildFinish() {
    this.tone(440, 0.08, 'square', 0.06);
    this.tone(554.37, 0.08, 'square', 0.06, undefined, 0.06);
    this.tone(659.25, 0.14, 'triangle', 0.075, undefined, 0.12);
  }

  public upgrade() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => this.tone(n, 0.11, 'square', 0.055, undefined, i * 0.055));
  }

  public hire() {
    this.tone(493.88, 0.07, 'triangle', 0.07);
    this.tone(739.99, 0.12, 'triangle', 0.07, undefined, 0.06);
  }

  public elevatorDing() {
    this.tone(1046.5, 0.18, 'sine', 0.04);
    this.tone(1567.98, 0.22, 'sine', 0.03, undefined, 0.06);
  }

  public levelUp() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.51];
    notes.forEach((n, i) => this.tone(n, 0.16, 'square', 0.065, undefined, i * 0.075));
  }

  public synergy() {
    this.tone(784, 0.09, 'sine', 0.06);
    this.tone(1174.66, 0.14, 'triangle', 0.06, undefined, 0.07);
  }

  public click() {
    this.tone(540, 0.04, 'triangle', 0.04, 420);
  }

  public error() {
    this.tone(180, 0.12, 'sawtooth', 0.05, 110);
  }

  public testChime() {
    this.tone(523.25, 0.12, 'triangle', 0.08);
    this.tone(659.25, 0.14, 'triangle', 0.08, undefined, 0.08);
    this.tone(783.99, 0.2, 'sine', 0.09, undefined, 0.16);
  }
}

export const sfx = new SoundEngine();
