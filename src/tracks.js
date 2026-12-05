// Three more techno tracks. Each is a function that schedules one sixteenth note on the synths of
// music.js (`T`): `e` 0..1 is how hard the rider is going, and brings layers in and opens filters.
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const level = (e, from, to = from + 0.15) => clamp01((e - from) / (to - from));

// the form they share, in bars
const FORM = [['groove', 8], ['build', 4], ['peak', 8], ['groove', 8], ['break', 4], ['build', 4], ['peak', 8]];
const FORM_BARS = FORM.reduce((n, f) => n + f[1], 0);
function where(step, e) {
  let b = Math.floor(step / 16) % FORM_BARS;
  for (const [name, bars] of FORM) {
    // the big moments are earned: at a crawl the track stays in its groove
    if (b < bars) return { name: e < 0.4 ? 'groove' : name, at: b, bars, bar: Math.floor(step / 16), s: step % 16 };
    b -= bars;
  }
}

const hat = (T, t, dur, peak, freq = 9000) => T.hiss('highpass', freq, t, dur, peak, T.drums);
const clap = (T, t, peak) => { for (const d of [0, 0.01, 0.021]) T.hiss('bandpass', 1500, t + d, d > 0.015 ? 0.16 : 0.025, peak, T.kick, 0.001, 1.4); };
// snare roll and a rising sweep into the peak, the same in each
function build(T, t, e, { at, bars, s }) {
  const last = at === bars - 1, every = last ? 1 : at === bars - 2 ? 2 : 4;
  if (s % every === 0) T.hiss('bandpass', 2000 + at * 260, t, 0.07, 0.07 + 0.028 * at + (last ? s * 0.006 : 0), T.drums, 0.001, 0.9);
  if (at === 0 && s === 0) { const len = T.stepTime * 16 * bars; T.hiss('bandpass', 400, t, len, 0.14, T.hall, len - 0.1, 2.5, 18); }
}
const impact = (T, t) => { T.hiss('lowpass', 2800, t, 2, 0.18, T.hall, 0.002, 0.8, 0.12); T.osc('sine', 98, t, 1.4, 0.14, T.drums, { from: 200 }); };

// ---------- Warehouse: hard, dark and hypnotic ----------
function warehouse(T, step, t, e) {
  const w = where(step, e), { s, at, name, bar } = w, len = T.stepTime, quiet = name === 'break';
  const root = 29;                                                       // F
  if (s % 4 === 0) {                                                     // the kick carries on through the break
    T.kickHit(t, e, { top: 180, floor: 43, drop: 0.12, dur: 0.38, level: 0.85 + 0.15 * e, duck: 0.4 - 0.3 * e });
    hat(T, t, 0.012, 0.06, 3000);
  }
  // the rumble that rolls between the kicks
  if (!quiet && s % 4 !== 0) {
    const v = [0, 0.5, 1, 0.75][s % 4];
    T.osc('sawtooth', mtof(root + (bar % 4 === 3 && s > 11 ? 1 : 0)), t, len * 0.95, 0.1 * v, T.growl, { attack: 0.006, release: len * 0.3, cutoff: 150 + e * 340, q: 6, steep: true });
    T.osc('sine', mtof(root), t, len, 0.13 * v, T.pump, { attack: 0.01, release: len * 0.3 });
  }
  if (!quiet) {
    if (s % 4 === 2) hat(T, t, 0.1 + 0.08 * level(e, 0.4), 0.13 + 0.05 * e, 7200);
    if (s % 4 !== 2 && s % 4 !== 0 && level(e, 0.3)) hat(T, t, 0.025, (s % 2 ? 0.075 : 0.04) * level(e, 0.3), 10500);
    if ((s === 4 || s === 12) && level(e, 0.2)) clap(T, t, 0.28 * level(e, 0.2));
    // a ride rings out over the peak
    if (name === 'peak' && s % 2 === 0) T.hiss('bandpass', 6400, t, 0.22, 0.055 * level(e, 0.55), T.drums, 0.002, 3);
  }
  // metal knocks on an odd cycle of five, so they drift against the bar
  if (step % 5 === 0 && level(e, 0.15)) T.osc('square', mtof(root + 36 + (step % 15 === 0 ? 1 : 0)), t, len * 0.5, 0.03 * level(e, 0.15), T.stab, { cutoff: 900 + e * 3000, q: 12, sweep: 0.3 });
  // the alarm: two notes a semitone apart
  if ((name === 'peak' || quiet) && (s === 3 || s === 10)) {
    for (const m of [65, 66]) T.stack(mtof(m), t, len * 2.2, 0.011 * (quiet ? 1 : level(e, 0.45)), T.sides, { attack: 0.01, release: len });
  }
  if (name === 'build' || quiet) {
    if (s === 0) for (const m of [41, 53]) T.stack(mtof(m), t, len * 17, 0.012 + 0.003 * (at % 4), T.wide, { attack: len * 6, release: len * 3 });
  }
  if (name === 'build') build(T, t, e, w);
  if (name === 'peak' && s === 0 && at === 0) impact(T, t);
}

// ---------- Acid Line: a squelching 303 over a stripped beat ----------
const LINES = [
  [[0, 1], [0], [12, 0, 1], [0], null, [3, 1], [0], [10, 0, 1], [12], null, [0, 1], [1, 0, 1], [0], [7, 1], null, [15, 0, 1]],
  [[0, 1], null, [0], [7, 0, 1], [10, 1], null, [12], [13, 1, 1], [12], [0], null, [5, 1, 1], [3], null, [1, 1, 1], [0]],
];
function acid(T, step, t, e) {
  const w = where(step, e), { s, at, name, bar } = w, len = T.stepTime, quiet = name === 'break';
  const root = 40 - 12 + (bar % 8 === 6 ? 1 : bar % 8 === 7 ? 3 : 0);   // E, nudged up at the end of each phrase
  if (s % 4 === 0) T.kickHit(t, e, { top: 230, floor: 47, drop: 0.085, dur: 0.28 });
  if (!quiet) {
    if (s % 4 === 2) hat(T, t, 0.08 + 0.06 * level(e, 0.4), 0.11 + 0.05 * e, 8200);
    else if (s % 4 !== 0 && level(e, 0.45)) hat(T, t, 0.025, 0.06 * level(e, 0.45), 11000);
    if ((s === 4 || s === 12) && level(e, 0.2)) clap(T, t, 0.32 * level(e, 0.2));
    if (s === 15 && bar % 2 === 1 && level(e, 0.5)) T.hiss('bandpass', 2400, t, 0.06, 0.12 * level(e, 0.5), T.drums, 0.001, 1);
  }
  // the line itself. The filter creeps open over sixteen bars, further the faster you go
  const note = LINES[Math.floor(bar / 4) % 2][s];
  if (note) {
    const [semi, accent, slide] = note, creep = (1 - Math.cos((step % 256) / 256 * Math.PI * 2)) / 2;
    const cutoff = (200 + e * 1100 + creep * 900 + (accent ? 500 + e * 900 : 0)) * (quiet ? 0.5 + at * 0.25 : 1);
    const prev = LINES[Math.floor(bar / 4) % 2][(s + 15) % 16], from = prev && prev[2] ? mtof(root + 12 + prev[0]) : 0;
    T.osc(bar % 8 < 6 ? 'sawtooth' : 'square', mtof(root + 12 + semi), t, len * (slide ? 1.5 : 0.9), accent ? 0.16 : 0.1, T.growl, { cutoff, q: 17 + e * 6, sweep: 0.16, snap: accent ? 0.17 : 0.08, steep: true, from });
  }
  if (!quiet && s % 4 !== 0) T.osc('sine', mtof(root), t, len * 0.9, 0.15, T.pump, { attack: 0.008, release: len * 0.3 });
  // an off-beat chord, thrown into the echo
  if (name === 'peak' && s === 6) for (const m of [64, 67, 71]) T.stack(mtof(m), t, len * 2.5, 0.013 * level(e, 0.45), T.sides, { attack: 0.006, release: len });
  if (name === 'peak' && (s === 6 || s === 14)) for (const m of [64, 71]) T.osc('square', mtof(m + 12), t, len * 0.7, 0.018 * level(e, 0.5), T.stab, { cutoff: 4200, q: 6, sweep: 0.2 });
  if ((name === 'build' || quiet) && s === 0) for (const m of [52, 59]) T.stack(mtof(m + (at % 4)), t, len * 17, 0.012, T.wide, { attack: len * 4, release: len * 3 });
  if (name === 'build') build(T, t, e, w);
  if (name === 'peak' && s === 0 && at === 0) impact(T, t);
}

// ---------- Night Run: rolling and melodic, with wide pads and a lead ----------
// Am F C G, a bar each
const PROG = [{ root: 33, chord: [57, 60, 64] }, { root: 29, chord: [53, 57, 60] }, { root: 36, chord: [55, 60, 64] }, { root: 31, chord: [55, 59, 62] }];
const ARP = [0, 1, 2, 3, 2, 1, 3, 2, 0, 2, 1, 3, 4, 3, 2, 1];
// the lead, over four bars: [sixteenth, note, length]
const LEAD = [[0, 76, 6], [8, 72, 3], [12, 74, 4], [16, 72, 6], [24, 69, 8], [32, 76, 6], [40, 79, 6], [48, 74, 10], [60, 71, 4]];
function night(T, step, t, e) {
  const w = where(step, e), { s, at, name, bar } = w, len = T.stepTime, quiet = name === 'break';
  const { root, chord } = PROG[bar % 4];
  if (s % 4 === 0) T.kickHit(t, e, { top: 190, floor: 46, drop: 0.09, dur: 0.3, duck: 0.45 - 0.33 * e });
  // the rolling bass: the three sixteenths after each kick
  if (!quiet && s % 4 !== 0) {
    const octave = s % 4 === 2 && level(e, 0.6) ? 12 : 0;
    T.osc('sawtooth', mtof(root + octave), t, len * 0.85, s % 4 === 2 ? 0.14 : 0.1, T.growl, { cutoff: 300 + e * 900, q: 8, sweep: 0.3, snap: 0.09, steep: true });
    T.osc('sine', mtof(root), t, len * 0.85, 0.14, T.pump, { attack: 0.008, release: len * 0.25 });
  }
  if (!quiet) {
    if (s % 4 === 2) hat(T, t, 0.09 + 0.07 * level(e, 0.4), 0.1 + 0.05 * e, 8600);
    else if (level(e, 0.55)) hat(T, t, 0.022, (s % 2 ? 0.055 : 0.03) * level(e, 0.55), 11000);
    if ((s === 4 || s === 12) && level(e, 0.22)) clap(T, t, 0.26 * level(e, 0.22));
  }
  // a plucked arpeggio through the echo
  if (level(e, 0.12) || quiet) {
    const i = ARP[s], m = chord[i % 3] + 12 * (1 + Math.floor(i / 3));
    T.osc('sawtooth', mtof(m), t, len * 1.3, 0.032 * Math.max(level(e, 0.12), quiet ? 0.8 : 0), T.stab, { cutoff: 900 + e * 4200 + (quiet ? at * 700 : 0), q: 7, sweep: 0.18, snap: 0.11 });
  }
  // wide pads, a chord a bar
  if (s === 0) {
    const big = name === 'peak';
    for (const m of chord) T.stack(mtof(m), t, len * 16.5, big ? 0.012 : 0.007 + (quiet ? 0.004 : 0), big ? T.sides : T.wide, { attack: big ? 0.03 : len * 5, release: len * 3 });
  }
  if (name === 'peak' && level(e, 0.5)) for (const [when, m, dur] of LEAD) {
    if (when !== (at % 4) * 16 + s) continue;
    T.stack(mtof(m), t, len * (dur + 0.5), 0.022 * level(e, 0.5), T.sides, { attack: 0.02, release: len * 2 });
    T.osc('square', mtof(m - 12), t, len * dur, 0.03 * level(e, 0.5), T.bite, { attack: 0.012, release: len, cutoff: 2400 + e * 2000, q: 4, sweep: 0.5 });
  }
  if (name === 'build') build(T, t, e, w);
  if (name === 'peak' && s === 0 && at === 0) impact(T, t);
}

// bpm is [at a crawl, flat out]
export const TRACKS = {
  warehouse: { bpm: [132, 138], play: warehouse },
  acid: { bpm: [134, 140], play: acid },
  night: { bpm: [128, 134], play: night },
};
