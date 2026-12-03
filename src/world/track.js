// Procedural downhill track: a centreline spline, features (kickers, rollers, drops, rails, boost pads, ice),
// and a baked heightfield grid that both physics and rendering sample.
// Coordinates: y up, downhill is roughly +z. A rider's track position is (s, d):
// s = metres along the centreline, d = signed lateral offset along r = (cos th, 0, -sin th).
import { makeNoise2D, fbm, ridged, mulberry32, clamp, smoothstep, lerp } from '../util/math.js';

export class Track {
  constructor(def) {
    this.def = def;
    this.L = def.length; this.W = def.width;
    this.rand = mulberry32(def.seed);
    this.noise = makeNoise2D(def.seed);
    this.noiseB = makeNoise2D(def.seed + 77);
    this.sMin = -180; this.sMax = this.L + 280;
    this.startS = 0; this.finishS = this.L;
    this.buildCentreline();
    this.buildFeatures();
    this.buildGrid();
  }

  // ---------- centreline ----------
  buildCentreline() {
    const { def, rand } = this;
    const N = this.sMax - this.sMin + 1; this.N = N;
    const X = (this.X = new Float32Array(N)), Z = (this.Z = new Float32Array(N));
    const Y = (this.Y = new Float32Array(N)), TH = (this.TH = new Float32Array(N)), BK = (this.BK = new Float32Array(N));
    const p1 = rand() * 6.28, p2 = rand() * 6.28, p3 = rand() * 6.28, q1 = rand() * 100, q2 = rand() * 100;
    const L = this.L, base = def.slope;
    const theta = (s) => {
      const sc = clamp(s, 0, L);
      const raw = def.curvy * (0.55 * Math.sin(sc / 190 + p1) + 0.35 * Math.sin(sc / 97 + p2) + 0.22 * Math.sin(sc / 61 + p3));
      return raw * smoothstep(80, 240, sc) * (1 - smoothstep(L - 160, L - 20, sc));
    };
    const slopeDeg = (s) => {
      if (s < -30) return 26;
      if (s < 0) return 9;
      if (s <= L) {
        let v = base + 5 * this.noise(s / 260 + q1, 3.1) + 3 * this.noise(s / 90 + q2, 7.7);
        v = clamp(v, 7, base + 6);
        return lerp(12, v, smoothstep(0, 60, s));
      }
      return lerp(base * 0.6, 1.2, smoothstep(L, L + 70, s));
    };
    // integrate from s = sMin
    let x = 0, z = 0;
    for (let i = 0; i < N; i++) {
      const s = this.sMin + i, th = theta(s);
      TH[i] = th; X[i] = x; Z[i] = z;
      x += Math.sin(th); z += Math.cos(th);
    }
    // heights: integrate down from the start (s = 0)
    const i0 = -this.sMin; Y[i0] = 2000;
    for (let i = i0 + 1; i < N; i++) Y[i] = Y[i - 1] - Math.tan((slopeDeg(this.sMin + i) * Math.PI) / 180);
    for (let i = i0 - 1; i >= 0; i--) Y[i] = Y[i + 1] + Math.tan((slopeDeg(this.sMin + i) * Math.PI) / 180);
    // bank from curvature, smoothed
    const raw = new Float32Array(N);
    for (let i = 1; i < N - 1; i++) raw[i] = clamp(((TH[i + 1] - TH[i - 1]) / 2) * 75, -0.7, 0.7);
    const win = 22;
    for (let i = 0; i < N; i++) {
      let a = 0, n = 0;
      for (let k = -win; k <= win; k++) { const j = i + k; if (j >= 0 && j < N) { a += raw[j]; n++; } }
      BK[i] = a / n;
    }
  }

  sampleIdx(s) { const f = clamp(s - this.sMin, 0, this.N - 1.001); const i = Math.floor(f); return [i, f - i]; }
  yc(s) { const [i, t] = this.sampleIdx(s); return lerp(this.Y[i], this.Y[i + 1], t); }
  bank(s) { const [i, t] = this.sampleIdx(s); return lerp(this.BK[i], this.BK[i + 1], t); }
  thetaAt(s) { const [i, t] = this.sampleIdx(s); return lerp(this.TH[i], this.TH[i + 1], t); }
  widthAt(s) { return this.W + (s < 0 ? 14 : 0) + (s > this.L ? Math.min(70, (s - this.L) * 0.7) : 0); }

  // world point (x, z) for (s, d)
  pointSD(s, d, out = {}) {
    const [i, t] = this.sampleIdx(s);
    const th = lerp(this.TH[i], this.TH[i + 1], t);
    out.x = lerp(this.X[i], this.X[i + 1], t) + Math.cos(th) * d;
    out.z = lerp(this.Z[i], this.Z[i + 1], t) - Math.sin(th) * d;
    out.th = th;
    return out;
  }

  // ---------- features ----------
  buildFeatures() {
    const { rand, L, W, def } = this;
    const F = (this.features = []);
    this.rails = []; this.pads = []; this.ice = []; this.kickers = [];
    let s = 200;
    // an early medium kicker so every run starts with air
    { const k = { type: 'kicker', size: 'M', s0: 170, h: 2.2, len: 12, d: 0, w: 9 }; this.features.push(k); this.kickers.push(k); }
    const pick = (w) => { let r = rand() * w.reduce((a, b) => a + b[1], 0); for (const [k, v] of w) { if ((r -= v) <= 0) return k; } return w[0][0]; };
    const weights = [['kicker', 40], ['rollers', 16], ['rail', 16], ['pad', 14], ['drop', 7], ['ice', 7]];
    while (s < L - 260) {
      const type = pick(weights);
      if (type === 'kicker') {
        const size = rand() < 0.25 ? 'L' : rand() < 0.55 ? 'M' : 'S';
        const spec = { S: [1.4, 9, 7], M: [2.4, 13, 9], L: [3.6, 18, 11] }[size];
        // side-by-side line choice: a big kicker on one side, a small one on the other
        const side = rand() < 0.5 ? -1 : 1;
        const k = { type, size, s0: s + spec[1], h: spec[0], len: spec[1], d: side * W * 0.38, w: spec[2] };
        F.push(k); this.kickers.push(k);
        if (rand() < 0.55) {
          const k2 = { type, size: 'S', s0: s + 9, h: 1.4, len: 9, d: -side * W * 0.4, w: 6 };
          F.push(k2); this.kickers.push(k2);
        }
        s += spec[1] + 40;
      } else if (type === 'rollers') {
        const n = 4 + Math.floor(rand() * 4), wl = 15 + rand() * 6;
        F.push({ type, s0: s, s1: s + n * wl, amp: 0.6 + rand() * 0.45, wl });
        s += n * wl;
      } else if (type === 'rail') {
        const len = 12 + rand() * 8, d = (rand() < 0.5 ? -1 : 1) * W * (0.25 + rand() * 0.3);
        const r = { type, s0: s, len, d };
        F.push(r); this.rails.push(r);
        if (rand() < 0.4) { const r2 = { type, s0: s + 4, len: len - 4, d: -d * 0.9 }; F.push(r2); this.rails.push(r2); }
        s += len;
      } else if (type === 'pad') {
        const p = { type, s0: s, len: 22, d: (rand() - 0.5) * W * 0.9, w: 3.2 };
        F.push(p); this.pads.push(p);
        s += 22;
      } else if (type === 'drop') {
        F.push({ type, s0: s + 40, h: 3 + rand() * 2.5 });
        s += 50;
      } else if (type === 'ice') {
        const ic = { type, s0: s, s1: s + 60 + rand() * 60 };
        F.push(ic); this.ice.push(ic);
        s = ic.s1;
      }
      s += (45 + rand() * 55) / def.features;
    }
    // finale: a big centre kicker into the arena, a boost pad lining it up
    const fin = { type: 'kicker', size: 'L', s0: L - 95, h: 3.8, len: 19, d: 0, w: 13, finale: true };
    F.push(fin); this.kickers.push(fin);
    const pad = { type: 'pad', s0: L - 150, len: 26, d: 0, w: 3.6 };
    F.push(pad); this.pads.push(pad);
    // checkpoints
    this.checkpoints = [];
    const nCp = 7;
    for (let i = 1; i <= nCp; i++) this.checkpoints.push((L * i) / (nCp + 1));
    // features sorted for fast lookup
    F.sort((a, b) => a.s0 - b.s0);
    const sharp = F.filter((f) => f.type === 'kicker' || f.type === 'drop');
    this.sharpMin = Math.min(...sharp.map((f) => f.s0 - (f.len || 46) - 2));
    this.sharpMax = Math.max(...sharp.map((f) => f.s0 + 6));
  }

  // sharp features (kickers, drops) are evaluated exactly for physics and drawn as fine meshes;
  // smooth ones (rollers) are baked into the 2.5 m grid.
  featureOffset(s, d, sharp) {
    let off = 0;
    for (const f of this.features) {
      if (f.type === 'kicker') {
        if (!sharp) continue;
        if (s < f.s0 - f.len - 1 || s > f.s0 + f.h * 1.2 + 1) continue;
        const wt = 1 - smoothstep(f.w - 2, f.w + 2.5, Math.abs(d - f.d));
        if (wt <= 0) continue;
        let h;
        if (s <= f.s0) { const u = clamp((s - (f.s0 - f.len)) / f.len, 0, 1); h = f.h * Math.pow(u, 2.1); }
        else { const back = f.h * 1.1; h = f.h * (1 - clamp((s - f.s0) / back, 0, 1)); }
        off += h * wt;
      } else if (f.type === 'rollers') {
        if (sharp || s < f.s0 || s > f.s1) continue;
        const wt = 1 - smoothstep(this.W - 6, this.W, Math.abs(d));
        off += f.amp * (0.5 - 0.5 * Math.cos(((s - f.s0) / f.wl) * Math.PI * 2)) * wt;
      } else if (f.type === 'drop') {
        if (!sharp || s < f.s0 - 46 || s > f.s0 + 2.5) continue;
        const up = smoothstep(f.s0 - 46, f.s0 - 14, s), down = 1 - smoothstep(0, 1, clamp((s - f.s0) / 2.5, 0, 1));
        off += f.h * up * down * (1 - smoothstep(this.W + 4, this.W + 16, Math.abs(d)));
      }
    }
    return off;
  }

  heightSD(s, d, x, z) {
    const W = this.widthAt(s);
    const b = this.bank(s);
    const ad = Math.abs(d), cd = clamp(d, -W, W);
    let h = this.yc(s) - b * cd + 0.0015 * cd * cd;
    const e = ad - W;
    if (e > 0) {
      h += e * 0.2 + e * e * 0.0042;
      const k = smoothstep(4, 130, e);
      h += (fbm(this.noise, x / 230, z / 230, 4) * 0.5 + 0.5) * 80 * k;
      h += ridged(this.noiseB, x / 110, z / 110, 3) * 24 * k;
      h += this.noise(x / 11, z / 11) * 0.45 * smoothstep(0, 14, e);
    }
    if (ad < W + 18 && s > 0 && s < this.L) h += this.featureOffset(s, d, false);
    return h;
  }

  // ---------- grid ----------
  buildGrid() {
    const M = 230, cell = (this.cell = 2.5);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < this.N; i++) { minX = Math.min(minX, this.X[i]); maxX = Math.max(maxX, this.X[i]); minZ = Math.min(minZ, this.Z[i]); maxZ = Math.max(maxZ, this.Z[i]); }
    this.x0 = Math.floor((minX - M) / cell) * cell; this.z0 = Math.floor((minZ - 80) / cell) * cell;
    this.nx = Math.ceil((maxX + M - this.x0) / cell) + 1; this.nz = Math.ceil((maxZ + 80 - this.z0) / cell) + 1;
    const n = this.nx * this.nz;
    this.H = new Float32Array(n); this.S = new Float32Array(n); this.D = new Float32Array(n);
    const STEP = 8, nc = Math.floor(this.N / STEP);
    let prev = 0;
    for (let j = 0; j < this.nz; j++) {
      const pz = this.z0 + j * cell;
      for (let i = 0; i < this.nx; i++) {
        const px = this.x0 + i * cell;
        // coarse search (full scan at row start, local window after)
        let best = prev, bd = Infinity;
        const a = i === 0 ? 0 : Math.max(0, prev - 40), b = i === 0 ? nc - 1 : Math.min(nc - 1, prev + 40);
        for (let c = a; c <= b; c++) {
          const k = c * STEP, dx = this.X[k] - px, dz = this.Z[k] - pz, dd = dx * dx + dz * dz;
          if (dd < bd) { bd = dd; best = c; }
        }
        prev = best;
        const { s, d } = this.project(px, pz, best * STEP, STEP + 2);
        const id = j * this.nx + i;
        this.S[id] = s; this.D[id] = d; this.H[id] = this.heightSD(s, d, px, pz);
      }
    }
  }

  // exact projection near sample index k0
  project(px, pz, k0, win) {
    let best = k0, bd = Infinity;
    for (let k = Math.max(0, k0 - win); k <= Math.min(this.N - 1, k0 + win); k++) {
      const dx = this.X[k] - px, dz = this.Z[k] - pz, dd = dx * dx + dz * dz;
      if (dd < bd) { bd = dd; best = k; }
    }
    const th = this.TH[best], dx = px - this.X[best], dz = pz - this.Z[best];
    const t = dx * Math.sin(th) + dz * Math.cos(th);
    const d = dx * Math.cos(th) - dz * Math.sin(th);
    return { s: this.sMin + best + t, d };
  }

  gridAt(arr, x, z) {
    let fx = (x - this.x0) / this.cell, fz = (z - this.z0) / this.cell;
    fx = clamp(fx, 0, this.nx - 1.001); fz = clamp(fz, 0, this.nz - 1.001);
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j, k = j * this.nx + i;
    const a = arr[k], b = arr[k + 1], c = arr[k + this.nx], e = arr[k + this.nx + 1];
    return lerp(lerp(a, b, tx), lerp(c, e, tx), tz);
  }

  heightAt(x, z) {
    const h = this.gridAt(this.H, x, z);
    const s = this.gridAt(this.S, x, z);
    if (s < this.sharpMin || s > this.sharpMax) return h;
    return h + this.featureOffset(s, this.gridAt(this.D, x, z), true);
  }
  baseHeightAt(x, z) { return this.gridAt(this.H, x, z); }

  normalAt(x, z, out = { x: 0, y: 1, z: 0 }) {
    const e = 1.25;
    const hx = this.heightAt(x - e, z) - this.heightAt(x + e, z);
    const hz = this.heightAt(x, z - e) - this.heightAt(x, z + e);
    const l = Math.hypot(hx, 2 * e, hz);
    out.x = hx / l; out.y = (2 * e) / l; out.z = hz / l;
    return out;
  }

  sdAt(x, z) {
    const s0 = this.gridAt(this.S, x, z);
    return this.project(x, z, Math.round(clamp(s0 - this.sMin, 0, this.N - 1)), 4);
  }

  surfaceAt(s, d) {
    const W = this.widthAt(s);
    if (Math.abs(d) > W + 2) return 'powder';
    for (const ic of this.ice) if (s > ic.s0 && s < ic.s1) return 'ice';
    return 'groomed';
  }

  padAt(s, d) {
    for (const p of this.pads) if (s > p.s0 && s < p.s0 + p.len && Math.abs(d - p.d) < p.w) return p;
    return null;
  }

  kickerNear(s, d, ahead = 4) {
    for (const k of this.kickers) if (s > k.s0 - ahead && s <= k.s0 + 0.5 && Math.abs(d - k.d) < k.w) return k;
    return null;
  }

  // centre of the track at s, on the snow surface
  centreAt(s, d = 0) {
    const p = this.pointSD(s, d);
    p.y = this.heightAt(p.x, p.z);
    return p;
  }
}
