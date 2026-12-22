// Procedural Web Audio synthesizer for Salé Chronicles (zero external audio files)
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.oceanNode = null;
    this.oceanGain = null;
  }

  init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this._startOceanAmbience();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.oceanGain && this.ctx) {
      this.oceanGain.gain.setTargetAtTime(this.muted ? 0 : 0.045, this.ctx.currentTime, 0.15);
    }
    return this.muted;
  }

  _startOceanAmbience() {
    if (!this.ctx) return;
    const sr = this.ctx.sampleRate;
    const buf = this.ctx.createBuffer(1, sr * 4, sr);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 2.5;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 340;

    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.16;
    lfoGain.gain.value = 140;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    const gain = this.ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.045;

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start();

    this.oceanNode = src;
    this.oceanGain = gain;
  }

  _tone(freq, duration, type = "sine", vol = 0.12, delay = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + duration);
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.03);
  }

  playJump() {
    this._tone(190, 0.16, "triangle", 0.09, 0, 380);
  }

  playVisionPulse() {
    this._tone(520, 0.5, "sine", 0.1, 0, 260);
    this._tone(780, 0.45, "triangle", 0.06, 0.08, 390);
  }

  playInteract() {
    // Andalusian-inspired rising harmonic chord
    [330, 415.3, 493.88, 659.25].forEach((f, idx) => {
      this._tone(f, 0.42, "triangle", 0.1, idx * 0.07);
    });
  }

  playTimeShift() {
    this._tone(110, 1.1, "sawtooth", 0.08, 0, 520);
    this._tone(880, 0.9, "sine", 0.09, 0.12, 220);
    this._tone(440, 1.0, "triangle", 0.1, 0.28, 660);
  }

  playCannon() {
    this._tone(120, 0.28, "sawtooth", 0.15, 0, 36);
  }

  playSpring() {
    [440, 554.37, 659.25, 880, 1108.7].forEach((f, i) => {
      this._tone(f, 0.5, "sine", 0.09, i * 0.06);
    });
  }

  playVictory() {
    const notes = [392, 493.88, 587.33, 783.99, 987.77];
    notes.forEach((n, i) => this._tone(n, 0.75, "triangle", 0.12, i * 0.11));
  }
}
