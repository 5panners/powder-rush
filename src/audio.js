// Web Audio: board-on-snow synth per surface, wind, landings, boost, UI, speed-reactive techno
// with an "in the air" filter, and a speech-synthesis commentator.
import { Techno } from './music.js';

// notes in Hz, blasts as [start, length] in seconds
const HORNS = {
  pickup: [
    { notes: [415, 523], blasts: [[0, 0.16], [0.26, 0.28]] },               // beep, beeeep
    { notes: [350, 440], blasts: [[0, 0.75]] },                             // one long lean on it
    { notes: [466, 587], blasts: [[0, 0.09], [0.16, 0.09], [0.32, 0.2]] },  // three quick pips
  ],
  semi: [
    { notes: [147, 185, 233], blasts: [[0, 1.3]] },                         // one long deep blast
    { notes: [130, 165, 196], blasts: [[0, 0.4], [0.62, 0.85]] },           // blaat, blaaaat
    { notes: [175, 220, 277], blasts: [[0, 0.95]] },                        // higher three-chime
  ],
};

export class Audio {
  constructor() {
    this.ctx = null; this.vol = { master: 0.8, music: 0.5, sfx: 0.9, voice: 0.8, drone: 1 }; this.beat = 'speed';
    this.lastSpeak = 0;
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicFilter = ctx.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 18000;
    this.musicBus.connect(this.musicFilter);
    // limiter: lets the music sit loud without the kick clipping
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -5; limit.knee.value = 3; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.12;
    this.musicFilter.connect(limit); limit.connect(this.master);
    this.buildEcho(ctx);
    this.applyVolumes();
    // noise buffer
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.5 + b * 3; }
    this.noise = buf;
    const loop = (type, f, q) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ctx.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.sfx); s.start(); return { s, fl, g }; };
    this.board = loop('bandpass', 900, 0.8);     // carve hiss
    this.crunch = loop('lowpass', 500, 1.2);     // powder / rumble
    this.scrape = loop('highpass', 3500, 0.7);   // ice and skids
    this.wind = loop('bandpass', 400, 0.6);
  }

  // the tunnel echo: a slapping repeat and a long hard-walled tail. Silent until a rider is inside
  buildEcho(ctx) {
    const send = (this.echo = ctx.createGain()); send.gain.value = 0;
    this.sfx.connect(send);
    const music = ctx.createGain(); music.gain.value = 0.22; this.musicFilter.connect(music); music.connect(send);
    const delay = ctx.createDelay(1); delay.delayTime.value = 0.17;
    const damp = ctx.createBiquadFilter(); damp.type = 'lowpass'; damp.frequency.value = 3200;
    const again = ctx.createGain(); again.gain.value = 0.52;
    send.connect(delay); delay.connect(damp); damp.connect(again); again.connect(delay);
    const slap = ctx.createGain(); slap.gain.value = 0.75; damp.connect(slap); slap.connect(this.master);
    const len = Math.floor(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    const hall = ctx.createConvolver(); hall.buffer = ir;
    const wet = ctx.createGain(); wet.gain.value = 0.7; send.connect(hall); hall.connect(wet); wet.connect(this.master);
  }

  applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master; this.sfx.gain.value = this.vol.sfx; this.musicBus.gain.value = this.vol.music * 4;
  }

  // continuous sounds from the local rider
  rider(st, dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, sp = st.speed || 0;
    const ground = st.mode === 'ground', air = st.mode === 'air';
    const surf = st.surface;
    const k = (x) => Math.min(1, Math.max(0, x));
    this.board.g.gain.setTargetAtTime(ground ? k(sp / 25) * (0.25 + Math.abs(st.edge) * 0.4 + (st.carve || 0) * 0.35) : 0, t, 0.05);
    this.board.fl.frequency.setTargetAtTime(600 + sp * 40 + Math.abs(st.edge) * 900 + (st.carve || 0) * 1600, t, 0.1);
    this.crunch.g.gain.setTargetAtTime(ground ? k(sp / 20) * (surf === 'powder' ? 0.8 : 0.18) : 0, t, 0.06);
    this.scrape.g.gain.setTargetAtTime(ground ? k(((st.skid || 0) / 25) + (surf === 'ice' ? sp / 40 : 0)) * 0.35 : st.mode === 'rail' ? 0.25 : 0, t, 0.04);
    this.scrape.fl.frequency.setTargetAtTime(st.mode === 'rail' ? 5200 : 3200, t, 0.1);
    this.wind.g.gain.setTargetAtTime(k(sp / 35) * (air ? 0.55 : 0.3), t, 0.15);
    this.wind.fl.frequency.setTargetAtTime(250 + sp * 18, t, 0.2);
    this.musicFilter.frequency.setTargetAtTime(air ? 900 : 18000, t, air ? 0.15 : 0.3);
    this.echo.gain.setTargetAtTime(st.tunnel ? 1 : 0, t, st.tunnel ? 0.08 : 0.2);
    this.padCharge(st.onPad && ground ? st.padCharge : null);
  }

  // a boost pad winding up: a throbbing chord that climbs, brightens, quickens and swells as the
  // charge (0..1) builds; null when not on a pad
  padCharge(charge) {
    const c = this.ctx, t = c.currentTime;
    if (!this.pad) {
      if (charge === null) return;
      const filter = c.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = 7;
      const throb = c.createGain(); throb.gain.value = 0.65;
      const out = c.createGain(); out.gain.value = 0;
      const oscs = [['sawtooth', 1], ['sawtooth', 1.007], ['square', 1.5]].map(([type, ratio]) => { const o = c.createOscillator(); o.type = type; o.connect(filter); o.start(); return { o, ratio }; });
      const lfo = c.createOscillator(), depth = c.createGain(); depth.gain.value = 0.35; lfo.connect(depth); depth.connect(throb.gain); lfo.start();
      filter.connect(throb); throb.connect(out); out.connect(this.sfx);
      this.pad = { filter, out, oscs, lfo };
    }
    const p = this.pad;
    if (charge === null) { p.out.gain.setTargetAtTime(0, t, 0.06); return; }
    for (const { o, ratio } of p.oscs) o.frequency.setTargetAtTime(110 * Math.pow(2, charge * 2) * ratio, t, 0.03);
    p.filter.frequency.setTargetAtTime(500 + charge * charge * 4500, t, 0.03);
    p.lfo.frequency.setTargetAtTime(7 + charge * 19, t, 0.05);
    p.out.gain.setTargetAtTime(0.06 + charge * 0.12, t, 0.03);
  }

  silence() { if (!this.ctx) return; const t = this.ctx.currentTime; this.padCharge(null); this.echo.gain.setTargetAtTime(0, t, 0.1); for (const l of [this.board, this.crunch, this.scrape, this.wind]) l.g.gain.setTargetAtTime(0, t, 0.1); this.drone(0); }

  // the quadcopter's whine: two slightly detuned motor tones, `near` 0..1, `pan` -1..1, `effort` 0..1
  drone(near, pan = 0, effort = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime;
    if (!this.quad) {
      if (near <= 0) return;
      const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1400;
      const g = c.createGain(); g.gain.value = 0;
      const p = c.createStereoPanner();
      const oscs = [172, 179, 345].map((hz) => { const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(f); o.start(); return { o, hz }; });
      f.connect(g); g.connect(p); p.connect(this.sfx);
      this.quad = { g, p, oscs };
    }
    this.quad.g.gain.setTargetAtTime(near * 0.056 * this.vol.drone, t, 0.12);
    this.quad.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.1);
    for (const q of this.quad.oscs) q.o.frequency.setTargetAtTime(q.hz * (1 + effort * 0.35), t, 0.2);
  }

  // A vehicle's horn: pick-ups beep, semis blow air horns, each with a few voices picked at random.
  // `pan` -1..1, `near` 0..1. Returns how long it sounds, so the caller never overlaps two.
  horn(kind, pan = 0, near = 1) {
    if (!this.ctx) return 0;
    const voices = HORNS[kind] || HORNS.pickup, voice = voices[Math.floor(Math.random() * voices.length)];
    const c = this.ctx, t = c.currentTime, air = kind === 'semi';
    const out = c.createGain(), tone = c.createBiquadFilter(), p = c.createStereoPanner();
    out.gain.value = near * 2.6; tone.type = 'lowpass'; tone.frequency.value = air ? 1500 : 2600; tone.Q.value = 0.8; p.pan.value = Math.max(-1, Math.min(1, pan));
    // driven hard into its own limiter: loud and brassy without clipping the rest of the mix
    const limit = c.createDynamicsCompressor(); limit.threshold.value = -4; limit.knee.value = 2; limit.ratio.value = 20; limit.attack.value = 0.003; limit.release.value = 0.15;
    tone.connect(out); out.connect(limit); limit.connect(p); p.connect(this.sfx);
    let end = 0;
    for (const [at, dur] of voice.blasts) {
      const g = c.createGain(), from = t + at, rise = air ? 0.09 : 0.015, fall = air ? 0.22 : 0.04;
      g.gain.setValueAtTime(0.0001, from);
      g.gain.exponentialRampToValueAtTime((air ? 0.34 : 0.22) / voice.notes.length * 1.6, from + rise);
      g.gain.setValueAtTime((air ? 0.34 : 0.22) / voice.notes.length * 1.6, from + dur);
      g.gain.exponentialRampToValueAtTime(0.0001, from + dur + fall);
      g.connect(tone);
      for (const f of voice.notes) for (const detune of [-6, 6]) {
        const o = c.createOscillator(); o.type = air ? 'sawtooth' : 'square'; o.detune.value = detune;
        // an air horn swells up to pitch as the pressure arrives
        o.frequency.setValueAtTime(air ? f * 0.94 : f, from); if (air) o.frequency.exponentialRampToValueAtTime(f, from + 0.16);
        o.connect(g); o.start(from); o.stop(from + dur + fall + 0.02);
      }
      if (air) {   // the hiss of the air itself
        const s = c.createBufferSource(), f = c.createBiquadFilter(), ng = c.createGain();
        s.buffer = this.noise; s.loop = true; f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.7; ng.gain.value = 0.35;
        s.connect(f); f.connect(ng); ng.connect(g); s.start(from, Math.random()); s.stop(from + dur + fall);
      }
      end = Math.max(end, at + dur + fall);
    }
    return end;
  }

  hit(freq, dur, vol, type = 'sine', sweep = 0) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t); if (sweep) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * sweep), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }
  noiseHit(dur, vol, freq = 800, type = 'lowpass') {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime, s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f); f.connect(g); g.connect(this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  // a hot-air balloon's burner: a hard-edged roar with a low rumble under it, `near` 0..1, `pan` -1..1
  burner(near, pan, dur) {
    if (!this.ctx || near <= 0.01) return;
    const c = this.ctx, t = c.currentTime;
    const out = c.createGain(), p = c.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    out.gain.setValueAtTime(0.0001, t);
    out.gain.exponentialRampToValueAtTime(near, t + 0.07);
    out.gain.setValueAtTime(near, t + Math.max(0.08, dur));
    out.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.3);
    out.connect(p); p.connect(this.sfx);
    // distance takes the top off the sound
    const air = c.createBiquadFilter(); air.type = 'lowpass'; air.frequency.value = 700 + near * 6000; air.connect(out);
    for (const [type, freq, q, gain] of [['bandpass', 950, 0.5, 0.9], ['lowpass', 220, 0.9, 0.7], ['highpass', 2600, 0.7, 0.22]]) {
      const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
      s.buffer = this.noise; s.loop = true; f.type = type; f.frequency.value = freq; f.Q.value = q; g.gain.value = gain;
      s.connect(f); f.connect(g); g.connect(air); s.start(t, Math.random()); s.stop(t + dur + 0.35);
    }
    this.hit(1900, 0.05, near * 0.25, 'square', 0.4);   // the valve cracking open
  }

  event(e) {
    switch (e.type) {
      case 'land': this.noiseHit(0.25, Math.min(1, 0.3 + (e.impact || 0) / 15), 300); this.hit(70, 0.25, 0.5, 'sine', 0.5); if (e.stomp) this.hit(880, 0.12, 0.12, 'triangle'); break;
      case 'takeoff': this.noiseHit(0.15, 0.2, 1200, 'bandpass'); break;
      case 'crash': this.noiseHit(0.6, 0.8, 500); this.hit(110, 0.4, 0.4, 'sawtooth', 0.3); break;
      case 'trick': this.hit(660, 0.1, 0.15, 'square'); setTimeout(() => this.hit(990, 0.14, 0.13, 'square'), 70); break;
      case 'super': this.hit(220, 0.9, 0.3, 'sawtooth', 4); this.noiseHit(0.8, 0.4, 2000, 'bandpass'); break;
      case 'pad': this.noiseHit(0.1, 0.25, 2500, 'bandpass'); break;
      case 'pad-full': this.hit(1760, 0.18, 0.2, 'triangle'); break;
      case 'pad-end': {   // let go: a whoosh and a rising zap, as big as the charge was
        const k = e.charge;
        this.noiseHit(0.25 + k * 0.45, 0.15 + k * 0.45, 900 + k * 2200, 'bandpass');
        this.hit(220 + k * 440, 0.18 + k * 0.3, 0.08 + k * 0.16, 'sawtooth', 2.5);
        break;
      }
      case 'perfect': this.hit(1320, 0.12, 0.15, 'triangle'); break;
      case 'rail-on': this.hit(1800, 0.08, 0.15, 'square'); break;
      case 'bump': this.noiseHit(0.12, 0.4, 600); break;
      case 'checkpoint': this.hit(784, 0.12, 0.2, 'triangle'); setTimeout(() => this.hit(1046, 0.2, 0.2, 'triangle'), 90); break;
      case 'count': this.hit(e.go ? 1046 : 523, e.go ? 0.6 : 0.25, 0.3, 'square'); break;
      case 'ui': this.hit(e.ok ? 880 : 520, 0.06, 0.12, 'triangle'); break;
      case 'finish': [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.hit(f, 0.3, 0.2, 'triangle'), i * 110)); break;
      case 'firework': this.noiseHit(0.9, 0.35, 900); break;
    }
  }

  // the techno track (music.js); how hard it goes follows the rider
  startMusic() {
    if (!this.ctx) return;
    if (!this.techno) this.techno = new Techno(this.ctx, this.musicBus, this.noise);
    clearTimeout(this.previewTimer); this.previewTimer = null;
    this.techno.setTrack(this.song || 'original');
    this.techno.mode = this.beat; this.techno.start();
  }
  stopMusic() { clearTimeout(this.previewTimer); this.previewTimer = null; this.techno?.stop(); }
  // pick a track. With nothing playing (the menus), give a few seconds of it at full power
  setSong(id) {
    this.song = id;
    if (this.techno?.timer && !this.previewTimer) { this.techno.setTrack(id); return; }
    this.start();
    if (!this.ctx) return;
    this.stopMusic();
    if (!this.techno) this.techno = new Techno(this.ctx, this.musicBus, this.noise);
    this.techno.setTrack(id); this.techno.mode = 'full'; this.techno.start();
    this.previewTimer = setTimeout(() => this.stopMusic(), 9000);
  }
  setBeat(mode) { this.beat = mode; if (this.techno) this.techno.mode = mode; }

  // st is null when nobody is riding (grid, pause): the track drops back to its quiet layers
  drive(st) {
    if (!this.techno) return;
    if (!st || st.finished) { this.techno.target = 0.12; return; }
    let e = Math.max(0, Math.min(1, ((st.speed || 0) * 3.6 - 12) / 90));       // full power from about 100 km/h
    if (st.boosting) e = Math.min(1, e + 0.2);
    if (st.superT > 0) e = 1;
    if (st.mode === 'crash') e = 0.08;
    this.techno.target = e;
  }

  say(text, force = false) {
    if (!('speechSynthesis' in window) || this.vol.voice <= 0) return;
    const now = performance.now(); if (!force && now - this.lastSpeak < 2500) return;
    this.lastSpeak = now;
    const u = new SpeechSynthesisUtterance(text); u.rate = 1.15; u.pitch = 1.05; u.volume = this.vol.voice * this.vol.master;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
}
