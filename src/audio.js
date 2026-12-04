// Web Audio: board-on-snow synth per surface, wind, landings, boost, UI, a generative music loop
// with an "in the air" filter, and a speech-synthesis commentator.
export class Audio {
  constructor() {
    this.ctx = null; this.vol = { master: 0.8, music: 0.5, sfx: 0.9, voice: 0.8 };
    this.lastSpeak = 0;
  }

  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const ctx = (this.ctx = new (window.AudioContext || window.webkitAudioContext)());
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    this.sfx = ctx.createGain(); this.sfx.connect(this.master);
    this.musicBus = ctx.createGain(); this.musicFilter = ctx.createBiquadFilter(); this.musicFilter.type = 'lowpass'; this.musicFilter.frequency.value = 18000;
    this.musicBus.connect(this.musicFilter); this.musicFilter.connect(this.master);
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
    this.musicOn = false;
  }

  applyVolumes() {
    if (!this.ctx) return;
    this.master.gain.value = this.vol.master; this.sfx.gain.value = this.vol.sfx; this.musicBus.gain.value = this.vol.music * 0.5;
  }

  // continuous sounds from the local rider
  rider(st, dt) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, sp = st.speed || 0;
    const ground = st.mode === 'ground', air = st.mode === 'air';
    const surf = st.surface;
    const k = (x) => Math.min(1, Math.max(0, x));
    this.board.g.gain.setTargetAtTime(ground ? k(sp / 25) * (0.25 + Math.abs(st.edge) * 0.4) : 0, t, 0.05);
    this.board.fl.frequency.setTargetAtTime(600 + sp * 40 + Math.abs(st.edge) * 900, t, 0.1);
    this.crunch.g.gain.setTargetAtTime(ground ? k(sp / 20) * (surf === 'powder' ? 0.8 : 0.18) : 0, t, 0.06);
    this.scrape.g.gain.setTargetAtTime(ground ? k(((st.skid || 0) / 25) + (surf === 'ice' ? sp / 40 : 0)) * 0.35 : st.mode === 'rail' ? 0.25 : 0, t, 0.04);
    this.scrape.fl.frequency.setTargetAtTime(st.mode === 'rail' ? 5200 : 3200, t, 0.1);
    this.wind.g.gain.setTargetAtTime(k(sp / 35) * (air ? 0.55 : 0.3), t, 0.15);
    this.wind.fl.frequency.setTargetAtTime(250 + sp * 18, t, 0.2);
    this.musicFilter.frequency.setTargetAtTime(air ? 900 : 18000, t, air ? 0.15 : 0.3);
  }

  silence() { if (!this.ctx) return; const t = this.ctx.currentTime; for (const l of [this.board, this.crunch, this.scrape, this.wind]) l.g.gain.setTargetAtTime(0, t, 0.1); this.drone(0); }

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
    this.quad.g.gain.setTargetAtTime(near * 0.045, t, 0.12);
    this.quad.p.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), t, 0.1);
    for (const q of this.quad.oscs) q.o.frequency.setTargetAtTime(q.hz * (1 + effort * 0.35), t, 0.2);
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
      case 'pad': this.hit(440, 0.3, 0.2, 'triangle', 2); break;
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

  // simple generative music: kick, hats, bass and pad chords at 124 bpm
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    const c = this.ctx, spb = 60 / 124 / 4; let step = 0, next = c.currentTime + 0.1;
    const chords = [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 66]];
    const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
    const note = (f, t, d, v, type, dest) => { const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.001, t + d); o.connect(g); g.connect(dest); o.start(t); o.stop(t + d + 0.05); };
    const tick = () => {
      if (!this.musicOn) return;
      while (next < c.currentTime + 0.2) {
        const bar = Math.floor(step / 16) % 4, s = step % 16, ch = chords[bar];
        if (s % 4 === 0) { const o = c.createOscillator(), g = c.createGain(); o.frequency.setValueAtTime(140, next); o.frequency.exponentialRampToValueAtTime(40, next + 0.18); g.gain.setValueAtTime(0.7 * this.intensity, next); g.gain.exponentialRampToValueAtTime(0.001, next + 0.25); o.connect(g); g.connect(this.musicBus); o.start(next); o.stop(next + 0.3); }
        if (s % 2 === 1) { const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); src.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 7000; g.gain.setValueAtTime(0.12 * this.intensity, next); g.gain.exponentialRampToValueAtTime(0.001, next + 0.05); src.connect(f); f.connect(g); g.connect(this.musicBus); src.start(next, Math.random()); src.stop(next + 0.06); }
        if (s % 4 === 2) note(mtof(ch[0] - 24), next, 0.22, 0.32, 'sawtooth', this.musicBus);
        if (s === 0) ch.forEach((m) => note(mtof(m), next, spb * 15, 0.045, 'triangle', this.musicBus));
        if (s % 3 === 0 && this.intensity > 0.6) note(mtof(ch[(step / 3) % 4 | 0] + 12), next, 0.15, 0.05, 'square', this.musicBus);
        next += spb; step++;
      }
      setTimeout(tick, 50);
    };
    this.intensity = 0.6; tick();
  }
  stopMusic() { this.musicOn = false; }

  say(text, force = false) {
    if (!('speechSynthesis' in window) || this.vol.voice <= 0) return;
    const now = performance.now(); if (!force && now - this.lastSpeak < 2500) return;
    this.lastSpeak = now;
    const u = new SpeechSynthesisUtterance(text); u.rate = 1.15; u.pitch = 1.05; u.volume = this.vol.voice * this.vol.master;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }
}
