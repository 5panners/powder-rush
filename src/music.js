// Synthesised fashion-show electroclash techno: a driven kick, a growling distorted bassline and
// cold detuned stabs, strings creeping up into a dark peak with a wall of saws and a low synth
// voice stalking over it. `energy` 0..1 brings layers in, opens the filters, deepens the pump and nudges
// the tempo up. Works on a live or an offline audio context.
import { TRACKS } from './tracks.js';

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const LEVEL = 0.8;                                                  // overall loudness trim

// the song form, in bars. It goes round
const FORM = [['groove', 8], ['build', 4], ['lift', 8], ['groove', 8], ['build', 4], ['lift', 8], ['break', 4], ['drop', 8], ['lift', 8]];
const FORM_BARS = FORM.reduce((n, f) => n + f[1], 0);
// peak harmony, a bar each: Am  Am  Bb  Gm. The flat second is what makes it menacing
const ROOTS = [33, 33, 34, 31];
const CHORDS = [[57, 60, 64], [57, 60, 64], [58, 62, 65], [55, 58, 62]];
// the acid riff: [semitones above the root, accent, slides into the next], null is a rest
const ACID = [[0, 1], null, [0, 0], [12, 1, 1], [0, 0], [0, 0], [1, 1], null, [0, 1], [3, 0, 1], [0, 0], [12, 0], null, [6, 1, 1], [0, 0], [13, 1]];
// the voice, over four bars of the peak: low, sparse, leaning on the flat second
// [sixteenth within them, note, length]
const VOICE = [[0, 57, 6], [8, 58, 3], [12, 57, 3], [22, 52, 8], [32, 58, 6], [40, 57, 3], [44, 53, 4], [48, 55, 8], [58, 58, 2], [60, 56, 4]];
const STABS = [0, 3, 6, 11, 14];
// a seven-saw stack: [cents off, level, place from -1 left to 1 right, seconds late]
// the late starts stop the saws beginning in phase, which sounds thin
const STACK = [[0, 1.33, 0, 0], [-8, 0.88, -1, 0.0031], [9, 0.88, 1, 0.0017], [-17, 0.88, 1, 0.0053], [16, 0.88, -1, 0.0042], [-28, 0.88, 0, 0.0023], [27, 0.88, 0, 0.0064]];
// formants of a dark "oh" and a brighter "ey"
const OH = [[430, 8, 1], [820, 9, 0.7], [2500, 12, 0.18]];
const EY = [[520, 8, 1], [1850, 11, 0.7], [2600, 12, 0.3]];

export class Techno {
  constructor(ctx, out, noise) {
    this.ctx = ctx; this.noise = noise;
    // ?synth=old plays the thinner saws and the gentler bass filter, to compare by ear
    this.classic = typeof location !== 'undefined' && new URLSearchParams(location.search).get('synth') === 'old';
    this.energy = 0.1; this.target = 0.1; this.mode = 'speed';
    this.track = 'original';                           // or one of TRACKS (tracks.js)
    this.step = 0; this.next = 0; this.timer = null;

    const gain = (v, to) => { const g = ctx.createGain(); g.gain.value = v; g.connect(to); return g; };
    const filter = (type, freq, q, to) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.connect(to); return f; };
    const panned = (pan, to) => { const p = ctx.createStereoPanner(); p.pan.value = pan; p.connect(to); return p; };

    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3.5; comp.attack.value = 0.006; comp.release.value = 0.2;
    const shelf = filter('lowshelf', 105, 0.7, gain(LEVEL, out)); shelf.gain.value = 4.5;
    comp.connect(shelf);
    this.drums = gain(1, comp);
    this.pump = gain(1, comp);                       // everything melodic ducks under the kick

    // hall: a generated stereo tail
    const secs = 2.6, ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * secs), ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c); let low = 0;
      for (let i = 0; i < d.length; i++) { const u = i / d.length; low += (Math.random() * 2 - 1 - low) * (0.85 - 0.6 * u); d[i] = low * Math.pow(1 - u, 2.6) * Math.min(1, i / 600); }
    }
    const hall = ctx.createConvolver(); hall.buffer = ir; hall.connect(gain(0.9, this.pump));
    this.hall = filter('highpass', 300, 0.5, hall);

    // ping-pong echo, a dotted eighth each way
    this.echo = ctx.createGain();
    this.delays = [ctx.createDelay(1), ctx.createDelay(1)];
    const [a, b] = this.delays;
    const dark = filter('lowpass', 3800, 0.4, a);
    this.echo.connect(dark);
    a.connect(panned(-0.8, this.pump)); b.connect(panned(0.8, this.pump));
    a.connect(b); const back = gain(0.42, dark); b.connect(back);

    // one bus per voice, each with its own filter and sends
    const bus = (type, freq, q, dry, wet, rep) => {
      const f = filter(type, freq, q, gain(dry, this.pump));
      if (wet) f.connect(gain(wet, this.hall));
      if (rep) f.connect(gain(rep, this.echo));
      return f;
    };
    // soft-clipping drive: adds the grit, and harmonics that let the bass be heard on small speakers
    const drive = (amount, to) => {
      const w = ctx.createWaveShaper(), curve = new Float32Array(1024);
      for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh((i / 511.5 - 1) * amount) / Math.tanh(amount);
      w.curve = curve; w.oversample = '2x'; w.connect(to); return w;
    };
    this.stab = bus('highpass', 350, 0.7, 1, 0.12, 0.26);
    this.strings = bus('lowpass', 2600, 0.6, 1, 0.8, 0);
    this.wall = bus('lowpass', 2300, 1.1, 1, 0.45, 0.12);
    this.acid = bus('highpass', 45, 0.5, 1, 0, 0.04);
    // bass notes -> hard drive -> a lid on the fizz -> the acid bus
    this.growl = gain(2.4, drive(4.5, gain(0.14, filter('lowpass', 4200, 0.8, this.acid))));
    this.kick = drive(2.2, gain(0.6, this.drums));
    this.bite = drive(3, gain(0.45, this.stab));
    this.vox = bus('highpass', 250, 0.5, 1, 0.5, 0.35);
    this.wide = [panned(-0.7, this.strings), panned(0.7, this.strings)];
    this.sides = [panned(-0.75, this.wall), panned(0, this.wall), panned(0.75, this.wall)];
    // the voice and the shouts go through fixed resonances, like a mouth
    const mouth = (formants) => {
      const input = ctx.createGain();
      for (const [freq, q, v] of formants) input.connect(filter('bandpass', freq, q, gain(v * 3.2, this.vox)));
      return input;
    };
    this.oh = mouth(OH); this.ey = mouth(EY);
  }

  get bpm() { const [slow, fast] = TRACKS[this.track]?.bpm || [128, 134]; return slow + (fast - slow) * this.energy; }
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

  setTrack(id) {
    if (id === this.track) return;
    this.track = id; this.step = 0;
  }

  // one kick; everything melodic ducks under it
  kickHit(t, e, { top = 210 + 50 * e, floor = 45, drop = 0.095, dur = 0.33, level = 0.7 + 0.3 * e, duck = 0.55 - 0.4 * e } = {}) {
    const c = this.ctx, o = c.createOscillator(), g = this.env(t, level, dur, 0.001);
    o.frequency.setValueAtTime(top, t); o.frequency.exponentialRampToValueAtTime(floor, t + drop);
    o.connect(g); g.connect(this.kick); o.start(t); o.stop(t + dur + 0.03);
    const p = this.pump.gain; p.setValueAtTime(duck, t); p.linearRampToValueAtTime(1, t + this.stepTime * 3);
  }

  // schedule one sixteenth note and move on
  advance() {
    const goal = this.mode === 'full' ? 1 : this.mode === 'calm' ? 0.2 : this.target;
    // builds quickly, falls away more gently
    this.energy += (goal - this.energy) * (goal > this.energy ? 0.1 : 0.045);
    this.play(this.step, this.next, clamp01(this.energy));
    this.next += this.stepTime; this.step++;
  }

  env(t, peak, dur, attack = 0.004, release = 0) {
    const g = this.ctx.createGain(), p = g.gain;
    p.setValueAtTime(0.0001, t); p.linearRampToValueAtTime(peak, t + attack);
    if (release) { p.setValueAtTime(peak, t + Math.max(attack, dur - release)); p.linearRampToValueAtTime(0.0001, t + dur); }
    else p.exponentialRampToValueAtTime(0.001, t + dur);
    return g;
  }
  // `snap` is a filter envelope of its own: the cutoff falls over that many seconds, not the whole note.
  // `steep` runs two lowpasses in series, sharing the resonance between them (24 dB an octave)
  osc(type, freq, t, dur, peak, dest, { attack, release, cutoff = 0, q = 1, sweep = 0, detune = 0, from = 0, snap = 0, steep = false } = {}) {
    const c = this.ctx, o = c.createOscillator(), g = this.env(t, peak, dur, attack, release);
    o.type = type; o.detune.value = detune;
    if (from && from !== freq) { o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(freq, t + 0.09); }
    else o.frequency.value = freq;
    if (cutoff) {
      let node = o;
      for (const share of steep ? [0.55, 0.45] : [1]) {
        const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = q * share; f.frequency.setValueAtTime(cutoff, t);
        if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(60, cutoff * sweep), t + (snap ? Math.min(snap, dur) : dur));
        node.connect(f); node = f;
      }
      node.connect(g);
    } else o.connect(g);
    g.connect(dest); o.start(t); o.stop(t + dur + 0.03);
  }
  // one note as a stack of seven saws, spread over the panners in `places` (left to right)
  stack(freq, t, dur, level, places, { attack, release, detune = 0 } = {}) {
    const gains = places.map((to) => { const g = this.env(t, level, dur, attack, release); g.connect(to); return g; });
    for (const [cents, v, place, late] of STACK) {
      const o = this.ctx.createOscillator(), trim = this.ctx.createGain();
      o.type = 'sawtooth'; o.frequency.value = freq; o.detune.value = detune + cents; trim.gain.value = v;
      o.connect(trim); trim.connect(gains[Math.round((place + 1) / 2 * (places.length - 1))]);
      o.start(t + late); o.stop(t + dur + 0.03);
    }
  }
  // a sung or shouted note: a buzzing source with vibrato into one of the mouths
  sing(mouth, note, t, dur, peak, { scoop = 0.96, attack = 0.04, release = 0.09 } = {}) {
    const c = this.ctx, f = mtof(note), g = this.env(t, peak, dur, attack, release);
    const lfo = c.createOscillator(), depth = c.createGain();
    lfo.frequency.value = 5.6; depth.gain.setValueAtTime(0, t); depth.gain.linearRampToValueAtTime(18, t + Math.min(dur, 0.4));
    lfo.connect(depth); lfo.start(t); lfo.stop(t + dur + 0.03);
    for (const detune of [-7, 8]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.detune.value = detune;
      o.frequency.setValueAtTime(f * scoop, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.07);
      depth.connect(o.detune); o.connect(g); o.start(t); o.stop(t + dur + 0.03);
    }
    g.connect(mouth);
  }
  hiss(type, freq, t, dur, peak, dest, attack = 0.002, q = 0.8, sweep = 0) {
    const c = this.ctx, s = c.createBufferSource(), f = c.createBiquadFilter(), g = this.env(t, peak, dur, attack);
    s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, (this.step * 0.137) % 1.5); s.stop(t + dur + 0.03);
  }

  // which part of the song a bar is in
  section(bar) {
    let b = bar % FORM_BARS;
    for (const [name, bars] of FORM) { if (b < bars) return { name, at: b, bars }; b -= bars; }
  }

  play(step, t, e) {
    const s = step % 16, bar = Math.floor(step / 16), len = this.stepTime;
    if (s === 0) for (const d of this.delays) d.delayTime.setTargetAtTime(len * 3, t, 0.05);
    if (TRACKS[this.track]) { TRACKS[this.track].play(this, step, t, e); return; }
    const level = (from, to = from + 0.15) => clamp01((e - from) / (to - from));   // a layer fades in over a band of energy
    let { name, at, bars } = this.section(bar);
    // the big moments are earned: at a crawl the track stays in its groove
    if (e < 0.4 && name !== 'groove') name = 'groove';
    const lift = name === 'lift', harm = lift ? at % 4 : 0;
    const root = ROOTS[harm], chord = CHORDS[harm];
    const quiet = name === 'break';

    // dry, hard four on the floor
    if (s % 4 === 0) {
      this.kickHit(t, e);
      this.hiss('highpass', 3500, t, 0.012, 0.07 + 0.09 * e, this.drums);
    }

    // acid bass, driven hard: the riff squelches more the faster you go
    const note = ACID[s];
    if (!quiet && note && (s % 4 !== 0 || e > 0.7)) {
      const [semi, accent, slide] = note, busy = s % 4 === 2 ? 1 : level(0.14);
      if (busy > 0) {
        const wobble = 0.6 + 0.4 * Math.sin(step / 96 * Math.PI * 2);
        const cutoff = 240 + e * 1700 * wobble + (accent ? 600 + e * 1200 : 0);
        // the new filter opens further, then snaps shut: that is the bite
        const bite = this.classic ? { cutoff, q: 13 + e * 6, sweep: 0.2 } : { cutoff: cutoff * 1.5, q: 14 + e * 6, sweep: 0.14, snap: accent ? 0.15 : 0.09, steep: true };
        const prev = ACID[(s + 15) % 16], from = prev && prev[2] ? mtof(root + prev[0]) : 0;
        this.osc('sawtooth', mtof(root + (lift ? 0 : semi)), t, len * (slide ? 1.5 : 0.95), (accent ? 0.17 : 0.12) * busy, this.growl, { ...bite, from });
        this.osc('sine', mtof(root), t, len * 1.25, 0.2 * busy, this.pump);
      }
    }
    // under it, a snarling detuned bass on every off-beat
    if (!quiet && s % 4 === 2) {
      for (const detune of [-23, 21]) this.osc('sawtooth', mtof(root + 12), t, len * 1.9, 0.1, this.growl, { attack: 0.008, release: len * 0.5, detune, cutoff: 380 + e * 700, q: 5 });
      this.osc('square', mtof(root), t, len * 1.8, 0.07, this.growl, { attack: 0.006, release: len * 0.5, cutoff: 300 });
    }

    // drums on top: off-beat hat, sixteenths at speed, a dry clap on two and four
    if (!quiet) {
      if (s % 4 === 2) this.hiss('highpass', 7800, t, 0.07 + 0.12 * level(0.4), 0.09 + 0.07 * e, this.drums);
      else if (level(0.5) > 0 && s % 4 !== 0) this.hiss('highpass', 10500, t, 0.028, (s % 2 ? 0.08 : 0.045) * level(0.5), this.drums);
      if ((s === 4 || s === 12) && level(0.22) > 0) for (const d of [0, 0.01, 0.021]) this.hiss('bandpass', 1600, t + d, d > 0.015 ? 0.15 : 0.025, 0.34 * level(0.22), this.kick, 0.001, 1.5);
    }

    // cold detuned stabs, syncopated
    if ((name === 'groove' || name === 'drop') && STABS.includes(s) && level(0.1) > 0) {
      for (const m of chord) for (const detune of [-19, 17]) this.osc('sawtooth', mtof(m + 12), t, len * 0.8, 0.02 * level(0.1), this.bite, { detune: detune * 1.4, cutoff: 1800 + e * 4800, q: 5, sweep: 0.25 });
    }
    // a slow dark bed under the groove so it never feels empty
    if (name === 'groove' && s === 0 && at % 2 === 0) for (const m of [45, 52]) for (const side of this.wide) this.osc('sawtooth', mtof(m), t, len * 33, 0.012, side, { attack: len * 8, release: len * 8, detune: m - 48 });

    // strings creeping through the build, and alone with the kick in the break
    if ((name === 'build' || quiet) && s === 0) {
      const climb = [[57, 60, 64, 69], [57, 60, 64, 70], [58, 62, 65, 71], [59, 62, 68, 72]][at % 4];   // creeping up a semitone at a time
      const swell = { attack: len * 3, release: len * 2 }, loud = 0.016 + 0.002 * at;
      climb.forEach((m, i) => {
        if (this.classic) this.wide.forEach((side, k) => this.osc('sawtooth', mtof(m + 12), t, len * 17, loud, side, { ...swell, detune: (k ? 12 : -12) + i * 2 }));
        else this.stack(mtof(m + 12), t, len * 17, loud * 0.55, this.wide, { ...swell, detune: i * 2 });
      });
    }
    // snare roll and riser into the peak
    if (name === 'build') {
      const last = at === bars - 1, every = last ? 1 : at === bars - 2 ? 2 : 4;
      if (s % every === 0) this.hiss('bandpass', 2100 + at * 250, t, 0.07, 0.07 + 0.028 * at + (last ? s * 0.006 : 0), this.drums, 0.001, 0.9);
      if (at === 0 && s === 0) this.hiss('bandpass', 400, t, len * 16 * bars, 0.15, this.hall, len * 16 * bars - 0.1, 2.5, 18);
    }

    // the peak: a dark wall of saws pumping against the kick, the voice and a snarling double under it
    if (lift) {
      if (s === 0 && at % 4 === 0) { this.hiss('lowpass', 2500, t, 2.2, 0.2, this.hall, 0.002, 0.8, 0.12); this.osc('sine', 110, t, 1.6, 0.16, this.drums, { from: 220 }); }
      if (s === 0) for (const m of chord) {
        const hold = { attack: 0.02, release: len * 1.5 }, loud = 0.012 * (0.6 + 0.4 * e);
        if (!this.classic) this.stack(mtof(m), t, len * 16, loud, this.sides, hold);
        else this.sides.forEach((side, k) => {
          for (const spread of [-11, 11]) this.osc('sawtooth', mtof(m), t, len * 16, loud, side, { ...hold, detune: (k - 1) * 18 + spread });
        });
      }
      if (level(0.55) > 0) for (const [when, m, dur] of VOICE) {
        if (when !== (at % 4) * 16 + s) continue;
        this.sing(this.oh, m, t, len * (dur + 0.5), 0.1 * level(0.55), { scoop: 1.06 });
        this.osc('sawtooth', mtof(m - 12), t, len * dur, 0.09 * level(0.55), this.bite, { attack: 0.01, release: len, cutoff: 900 + e * 1400, q: 8, sweep: 0.4, detune: 12 });
      }
    }

    // the drop: stacked shouts, call and answer
    if (name === 'drop' && level(0.55) > 0 && [0, 6, 8].includes(s)) {
      const call = at % 2 === 0, notes = call ? [45, 52, 57] : [46, 53, 58];
      if (call || s !== 6) for (const m of notes) this.sing(this.ey, m, t, len * (s === 8 ? 3.5 : 1.6), 0.07 * level(0.55), { scoop: 1.12, attack: 0.012, release: 0.06 });
    }
    // crash on every change of section
    if (s === 0 && at === 0 && step && e > 0.5 && !lift) this.hiss('highpass', 5500, t, 1.2, 0.12, this.hall);
  }
}
