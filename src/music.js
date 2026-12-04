// Synthesised techno that builds with speed. `energy` 0..1 brings layers in, opens the filter,
// deepens the pump and nudges the tempo up. Works on a live or an offline audio context.
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp01 = (v) => Math.max(0, Math.min(1, v));

const ROOTS = [33, 33, 29, 31];                                    // A  A  F  G, one bar each
const CHORDS = [[57, 60, 64], [57, 60, 64], [53, 57, 60], [55, 59, 62]];
const ACID = [0, 0, 12, 0, 7, 0, 15, 12, 0, 10, 0, 12, 7, 0, 3, 12];

export class Techno {
  constructor(ctx, out, noise) {
    this.ctx = ctx; this.noise = noise;
    this.energy = 0.1; this.target = 0.1; this.mode = 'speed';
    this.step = 0; this.next = 0; this.timer = null; this.hot = false;
    // kick -> out; everything else -> pump (ducked by each kick) -> tone filter -> out
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.16;
    comp.connect(out); this.drums = comp;
    this.tone = ctx.createBiquadFilter(); this.tone.type = 'lowpass'; this.tone.Q.value = 0.9; this.tone.connect(comp);
    this.pump = ctx.createGain(); this.pump.connect(this.tone);
  }

  get bpm() { return 126 + 14 * this.energy; }
  get stepTime() { return 60 / this.bpm / 4; }

  start() {
    if (this.timer) return;
    this.step = 0; this.next = this.ctx.currentTime + 0.1; this.energy = this.mode === 'full' ? 1 : 0.1;
    const tick = () => {
      // a background tab slows timers: skip what was missed instead of playing it all at once
      if (this.next < this.ctx.currentTime) this.next = this.ctx.currentTime + 0.05;
      while (this.next < this.ctx.currentTime + 0.25) this.advance();
      this.timer = setTimeout(tick, 40);
    };
    tick();
  }
  stop() { clearTimeout(this.timer); this.timer = null; }

  // schedule one sixteenth note and move on
  advance() {
    const goal = this.mode === 'full' ? 1 : this.mode === 'calm' ? 0.2 : this.target;
    // builds quickly, falls away more gently
    this.energy += (goal - this.energy) * (goal > this.energy ? 0.1 : 0.045);
    this.play(this.step, this.next, clamp01(this.energy));
    this.next += this.stepTime; this.step++;
  }

  env(t, peak, dur, attack = 0.004) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    return g;
  }
  osc(type, freq, t, dur, peak, dest, { cutoff = 0, q = 1, sweep = 0, detune = 0 } = {}) {
    const c = this.ctx, o = c.createOscillator(), g = this.env(t, peak, dur);
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    if (cutoff) {
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q; f.frequency.setValueAtTime(cutoff, t);
      if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(60, cutoff * sweep), t + dur);
      o.connect(f); f.connect(g);
    } else o.connect(g);
    g.connect(dest); o.start(t); o.stop(t + dur + 0.03);
  }
  hiss(type, freq, t, dur, peak, dest, attack = 0.002, q = 0.8) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = this.env(t, peak, dur, attack);
    s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q;
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, (this.step * 0.137) % 1.5); s.stop(t + dur + 0.03);
  }

  play(step, t, e) {
    const s = step % 16, bar = Math.floor(step / 16), root = ROOTS[bar % 4], chord = CHORDS[bar % 4], len = this.stepTime;
    const level = (from, to = from + 0.15) => clamp01((e - from) / (to - from));   // a layer fades in over a band of energy
    if (s === 0) this.tone.frequency.setTargetAtTime(500 * Math.pow(32, clamp01(e * 1.15)), t, 0.4);

    // four on the floor, with the rest of the mix ducking under it
    if (s % 4 === 0) {
      const c = this.ctx, o = c.createOscillator(), g = this.env(t, 0.55 + 0.3 * e, 0.3, 0.002);
      o.frequency.setValueAtTime(150 + 50 * e, t); o.frequency.exponentialRampToValueAtTime(47, t + 0.11);
      o.connect(g); g.connect(this.drums); o.start(t); o.stop(t + 0.34);
      if (e > 0.45) this.hiss('highpass', 2500, t, 0.018, 0.12 * e, this.drums);       // beater click
      const p = this.pump.gain; p.setValueAtTime(0.65 - 0.5 * e, t); p.linearRampToValueAtTime(1, t + len * 3.2);
    }
    // bass: off-beats when cruising, rolling sixteenths at speed
    const rolling = level(0.35) > 0 && s % 4 !== 0;
    if (s % 4 === 2 || rolling) {
      const accent = s % 4 === 2 ? 1 : level(0.35) * 0.65;
      this.osc('sawtooth', mtof(root), t, len * (s % 4 === 2 ? 1.7 : 0.95), 0.3 * accent, this.pump, { cutoff: 220 + e * 1500, q: 4 + e * 5, sweep: 0.35 });
      this.osc('sine', mtof(root), t, len * 1.5, 0.22 * accent, this.pump);
    }
    // hats
    if (s % 4 === 2) this.hiss('highpass', 7500, t, 0.05 + 0.13 * level(0.4), 0.1 + 0.08 * e, this.pump);
    else if (level(0.55) > 0 && s % 4 !== 0) this.hiss('highpass', 9500, t, 0.035, 0.09 * level(0.55), this.pump);
    // clap on two and four
    if ((s === 4 || s === 12) && level(0.28) > 0) for (const d of [0, 0.011, 0.023]) this.hiss('bandpass', 1700, t + d, d ? 0.15 : 0.03, 0.26 * level(0.28), this.pump, 0.001, 1.1);
    // pad chord holds the harmony
    if (s === 0) for (const m of chord) this.osc('sawtooth', mtof(m), t, len * 15, 0.022, this.pump, { cutoff: 700 + e * 2200 });
    // acid line
    if (level(0.5) > 0) this.osc('square', mtof(root + 24 + ACID[s]), t, len * 0.85, 0.075 * level(0.5), this.pump, { cutoff: 500 + 3800 * e * (0.6 + 0.4 * Math.sin(step * 0.11)), q: 12, sweep: 0.25 });
    // wide stab lead near top speed
    if (level(0.74) > 0 && (s === 0 || s === 3 || s === 6 || s === 10 || s === 12)) {
      for (const m of chord) for (const detune of [-14, 14]) this.osc('sawtooth', mtof(m + 12), t, len * 2.2, 0.026 * level(0.74), this.pump, { cutoff: 5200, sweep: 0.3, detune });
    }
    // snare roll into every fourth bar, and a riser and crash as it hits full power
    if (e > 0.68 && bar % 4 === 3 && s >= 12) this.hiss('bandpass', 2200, t, 0.07, 0.1 + (s - 12) * 0.05, this.pump);
    if (!this.hot && e > 0.8) { this.hot = true; this.hiss('highpass', 5000, t, 1.4, 0.22, this.drums); }
    if (this.hot && e < 0.65) this.hot = false;
  }
}
