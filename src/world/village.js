// Resort life beside the piste: terraces with tables, parasols and deck chairs, benches, ski racks, lamp posts,
// signposts, food stalls, snow cannons, a piste groomer and snowmen. Plain meshes; bake.js merges them later.
import * as THREE from 'three';
import { mulberry32 } from '../util/math.js';

const cache = new Map();
const mat = (color, roughness = 0.75, metalness = 0, extra) => {
  const k = `${color}:${roughness}:${metalness}:${extra ? JSON.stringify(extra) : ''}`;
  if (!cache.has(k)) cache.set(k, new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }));
  return cache.get(k);
};
const geo = new Map();
const G = (key, make) => { if (!geo.has(key)) geo.set(key, make()); return geo.get(key); };
const box = (w, h, d) => G(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d));
const cyl = (a, b, h, s = 10, open = false) => G(`c${a},${b},${h},${s},${open}`, () => new THREE.CylinderGeometry(a, b, h, s, 1, open));
const sph = (r, s = 12) => G(`s${r},${s}`, () => new THREE.SphereGeometry(r, s, Math.round(s * 0.7)));

function add(g, geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, shadow = true) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = shadow; m.receiveShadow = true;
  g.add(m); return m;
}

const WOOD = 0x8a5a34, DARKWOOD = 0x5b3a22, STEEL = 0x555c66, SNOW = 0xf3f6fb;

function bench() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) add(g, box(2, 0.07, 0.15), mat(WOOD), 0, 0.5, -0.17 + i * 0.17);
  for (let i = 0; i < 2; i++) add(g, box(2, 0.13, 0.06), mat(WOOD), 0, 0.75 + i * 0.2, -0.28 - i * 0.04, -0.18);
  for (const x of [-0.85, 0.85]) { add(g, box(0.09, 0.5, 0.5), mat(STEEL, 0.4, 0.7), x, 0.25, 0); add(g, box(0.08, 0.6, 0.07), mat(STEEL, 0.4, 0.7), x, 0.75, -0.29, -0.18); }
  return g;
}

function picnicTable(parasol) {
  const g = new THREE.Group();
  for (let i = 0; i < 5; i++) add(g, box(1.7, 0.06, 0.16), mat(WOOD), 0, 0.78, -0.34 + i * 0.17);
  for (const z of [-0.72, 0.72]) add(g, box(1.7, 0.06, 0.24), mat(WOOD), 0, 0.46, z);
  for (const x of [-0.65, 0.65]) for (const z of [-1, 1]) add(g, box(0.08, 0.95, 0.08), mat(DARKWOOD), x, 0.4, z * 0.45, -z * 0.5);
  for (const x of [-0.65, 0.65]) add(g, box(0.07, 0.07, 1.6), mat(DARKWOOD), x, 0.41, 0);
  for (const [x, z, c] of [[-0.45, -0.1, 0xd94f30], [0.2, 0.15, 0xf4f4f0], [0.55, -0.2, 0x2e6fd0]]) add(g, cyl(0.045, 0.035, 0.11, 10), mat(c, 0.35), x, 0.865, z);
  if (parasol !== undefined) {
    add(g, cyl(0.035, 0.035, 2.5, 8), mat(STEEL, 0.4, 0.7), 0, 1.25, 0);
    const col = [0xe0412f, 0x1f5fd1, 0xffc933, 0x12906a][parasol % 4];
    for (let i = 0; i < 8; i++) {
      const wedge = G(`w${i}`, () => new THREE.ConeGeometry(1.5, 0.55, 2, 1, true, (i / 8) * Math.PI * 2, Math.PI / 4));
      add(g, wedge, mat(i % 2 ? col : 0xf5f5f2, 0.65, 0, { side: THREE.DoubleSide }), 0, 2.4, 0);
    }
    add(g, sph(0.06, 8), mat(STEEL, 0.3, 0.8), 0, 2.72, 0);
  }
  return g;
}

function deckChair(i) {
  const g = new THREE.Group();
  const cloth = mat([0xe0412f, 0x1f5fd1, 0xffc933, 0x12906a][i % 4], 0.8);
  add(g, box(0.62, 0.04, 0.95), cloth, 0, 0.55, -0.1, -0.85);
  add(g, box(0.62, 0.04, 0.6), cloth, 0, 0.28, 0.42, 0.12);
  for (const x of [-0.33, 0.33]) { add(g, box(0.05, 0.05, 1.5), mat(WOOD), x, 0.42, 0.05, -0.55); add(g, box(0.05, 0.05, 1.1), mat(WOOD), x, 0.28, 0.1, 0.55); add(g, box(0.07, 0.04, 0.6), mat(WOOD), x, 0.52, 0.2); }
  return g;
}

function skiRack(rand) {
  const g = new THREE.Group();
  for (const x of [-1.3, 1.3]) add(g, box(0.1, 1.2, 0.1), mat(DARKWOOD), x, 0.6, 0);
  for (const y of [0.45, 1.05]) add(g, box(2.7, 0.08, 0.12), mat(DARKWOOD), 0, y, 0);
  const cols = [0xe63946, 0x00b4d8, 0xffd23f, 0x8e44ad, 0x2ecc71, 0xf4f4f0, 0xff7f11];
  let x = -1.15;
  while (x < 1.15) {
    const c = mat(cols[Math.floor(rand() * cols.length)], 0.3, 0.1), lean = -0.1 - rand() * 0.04;
    if (rand() < 0.5) { // a pair of skis
      for (const dx of [0, 0.1]) { add(g, box(0.085, 1.7, 0.025), c, x + dx, 0.86, 0.12, lean); add(g, box(0.07, 0.2, 0.06), mat(0x15161a, 0.5), x + dx, 0.8, 0.14, lean); }
      x += 0.28;
    } else { // a board
      const board = G('rackboard', () => new THREE.CapsuleGeometry(0.14, 1.25, 4, 12));
      const m = add(g, board, c, x + 0.1, 0.8, 0.13, lean); m.scale.z = 0.1; x += 0.36;
    }
  }
  return g;
}

function lampPost(glow) {
  const g = new THREE.Group();
  add(g, cyl(0.06, 0.1, 3.6, 8), mat(0x20242b, 0.5, 0.6), 0, 1.8, 0);
  add(g, box(0.7, 0.07, 0.07), mat(0x20242b, 0.5, 0.6), 0.3, 3.55, 0);
  add(g, cyl(0.2, 0.12, 0.2, 10), mat(0x20242b, 0.5, 0.6), 0.62, 3.46, 0);
  add(g, sph(0.12, 10), glow, 0.62, 3.34, 0, 0, 0, 0, false);
  return g;
}

function signTexture(lines) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 192; const x = c.getContext('2d');
  lines.forEach(([text, col], i) => {
    x.fillStyle = col; x.fillRect(0, i * 64 + 2, 256, 60);
    x.fillStyle = '#fff'; x.font = '800 28px "Avenir Next", system-ui, sans-serif'; x.textBaseline = 'middle'; x.fillText(text, 16, i * 64 + 34, 224);
  });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
let signMats = null;
function signPost(i) {
  signMats = signMats || [
    [['CAFE SUMMIT  →', '#b8432c'], ['← LIFT A', '#1c5aa8'], ['RACE FINISH  ↓', '#20242b']],
    [['SLOW ZONE', '#c9871b'], ['SNOW PARK  →', '#12805f'], ['← VILLAGE', '#1c5aa8']],
  ].map((l) => new THREE.MeshStandardMaterial({ map: signTexture(l), roughness: 0.7 }));
  const g = new THREE.Group();
  add(g, cyl(0.07, 0.09, 2.8, 8), mat(DARKWOOD), 0, 1.4, -0.09);
  add(g, box(1.5, 1.12, 0.07), signMats[i % 2], 0, 2.15, 0);
  add(g, box(1.56, 0.08, 0.16), mat(SNOW, 0.9), 0, 2.75, 0);
  return g;
}

function stall(i) {
  const g = new THREE.Group();
  const col = [0xd8362a, 0x1f5fd1, 0x13845f][i % 3];
  add(g, box(3.2, 1.05, 0.8), mat(WOOD), 0, 0.52, 0.9);
  add(g, box(3.4, 0.08, 1), mat(DARKWOOD), 0, 1.09, 0.9);
  add(g, box(3.2, 2.5, 0.12), mat(DARKWOOD), 0, 1.25, -0.9);
  for (const x of [-1.55, 1.55]) for (const z of [-0.9, 1.25]) add(g, box(0.12, 2.6, 0.12), mat(DARKWOOD), x, 1.3, z);
  for (let k = 0; k < 8; k++) add(g, box(0.45, 0.07, 2.7), mat(k % 2 ? col : 0xf5f5f2, 0.7), -1.575 + k * 0.45, 2.72, 0.2, 0.17);
  for (let k = 0; k < 8; k++) add(g, box(0.45, 0.28, 0.04), mat(k % 2 ? col : 0xf5f5f2, 0.7), -1.575 + k * 0.45, 2.36, 1.55);
  for (let k = 0; k < 6; k++) add(g, cyl(0.07, 0.06, 0.2, 10), mat([0xffc933, 0xe0412f, 0x8bc34a][k % 3], 0.4), -1.2 + k * 0.48, 1.23, 0.95);
  add(g, box(3.5, 0.1, 0.9), mat(SNOW, 0.9), 0, 3.04, -0.85, 0.17);
  return g;
}

function snowCannon() {
  const g = new THREE.Group();
  const yellow = mat(0xe8b414, 0.4, 0.4), dark = mat(0x23262d, 0.5, 0.5);
  for (const a of [0, 2.1, 4.2]) add(g, box(0.1, 0.1, 1.1), dark, Math.sin(a) * 0.5, 0.12, Math.cos(a) * 0.5, 0, a);
  add(g, cyl(0.09, 0.11, 1.5, 10), dark, 0, 0.85, 0);
  const head = new THREE.Group(); head.position.set(0, 1.75, 0); head.rotation.x = -0.32; g.add(head);
  add(head, cyl(0.52, 0.45, 1.15, 20, true), mat(0xe8b414, 0.4, 0.4, { side: THREE.DoubleSide }), 0, 0, 0, Math.PI / 2);
  add(head, G('ring', () => new THREE.TorusGeometry(0.52, 0.05, 8, 24)), dark, 0, 0, 0.575);
  add(head, cyl(0.14, 0.14, 0.3, 12), dark, 0, 0, -0.35, Math.PI / 2);
  for (let k = 0; k < 5; k++) add(head, box(0.07, 0.9, 0.03), dark, 0, 0, -0.18, 0, 0, (k / 5) * Math.PI);
  add(head, box(0.2, 0.3, 0.5), yellow, 0.58, -0.1, -0.1);
  return g;
}

function groomer(glow) {
  const g = new THREE.Group();
  const red = mat(0xc8261c, 0.35, 0.35), dark = mat(0x17181c, 0.8), steel = mat(0x8d949e, 0.35, 0.8), glass = mat(0x152638, 0.08, 0.7);
  for (const x of [-1.45, 1.45]) {
    add(g, box(0.75, 0.55, 3.6), dark, x, 0.48, 0);
    for (const z of [-1.8, 1.8]) add(g, cyl(0.42, 0.42, 0.75, 16), dark, x, 0.48, z, 0, 0, Math.PI / 2);
    for (let k = 0; k < 5; k++) add(g, cyl(0.24, 0.24, 0.78, 12), steel, x, 0.4, -1.5 + k * 0.75, 0, 0, Math.PI / 2);
    for (let k = 0; k < 17; k++) add(g, box(0.82, 0.07, 0.09), steel, x, 0.94, -1.8 + k * 0.225);
  }
  add(g, box(2.2, 0.55, 3.5), red, 0, 1.15, 0);
  add(g, box(1.9, 1.25, 1.6), glass, 0, 2.05, 0.5);
  for (const x of [-0.94, 0.94]) for (const z of [-0.28, 1.28]) add(g, box(0.09, 1.3, 0.09), red, x, 2.05, z);
  add(g, box(2.05, 0.16, 1.8), red, 0, 2.76, 0.5);
  add(g, box(1.8, 0.45, 1.2), red, 0, 1.6, -1.05);
  for (const x of [-0.7, 0.7]) add(g, sph(0.11, 10), glow, x, 2.9, 1.32, 0, 0, 0, 0, false);
  add(g, box(4.2, 0.9, 0.16), red, 0, 0.75, 2.75, -0.15);
  add(g, box(4.2, 0.1, 0.24), steel, 0, 0.3, 2.82);
  for (const x of [-0.8, 0.8]) add(g, box(0.14, 0.14, 1), steel, x, 0.75, 2.2);
  add(g, cyl(0.28, 0.28, 3.6, 14), dark, 0, 0.45, -2.55, 0, 0, Math.PI / 2);
  add(g, cyl(0.09, 0.09, 0.9, 8), dark, 0.75, 2.2, -0.8);
  return g;
}

function snowman(rand) {
  const g = new THREE.Group(), snow = mat(SNOW, 0.85), coal = mat(0x15161a, 0.6);
  add(g, sph(0.55, 20), snow, 0, 0.45, 0); add(g, sph(0.4, 20), snow, 0, 1.17, 0); add(g, sph(0.28, 18), snow, 0, 1.72, 0);
  for (const x of [-0.1, 0.1]) add(g, sph(0.035, 8), coal, x, 1.8, 0.25);
  add(g, G('nose', () => new THREE.ConeGeometry(0.05, 0.3, 8)), mat(0xf07a1a, 0.6), 0, 1.72, 0.4, Math.PI / 2);
  add(g, G('scarf', () => new THREE.TorusGeometry(0.27, 0.07, 8, 20)), mat(rand() < 0.5 ? 0xd8362a : 0x1f5fd1, 0.9), 0, 1.5, 0, Math.PI / 2);
  add(g, cyl(0.22, 0.22, 0.32, 14), coal, 0, 2.06, 0); add(g, cyl(0.34, 0.34, 0.04, 16), coal, 0, 1.92, 0);
  for (const s of [-1, 1]) add(g, cyl(0.018, 0.03, 0.8, 6), mat(DARKWOOD), s * 0.65, 1.3, 0, 0, 0, s * -1.1);
  return g;
}

// Decked terrace standing level on the slope, with the given furniture on top.
function terrace(t, rand, w, d, ground) {
  const g = new THREE.Group();
  add(g, box(w, 0.18, d), mat(WOOD, 0.85), 0, -0.09, 0);
  for (let k = -d / 2 + 0.3; k < d / 2; k += 0.45) add(g, box(w + 0.02, 0.012, 0.05), mat(DARKWOOD), 0, 0.006, k, 0, 0, 0, false);
  for (const x of [-w / 2 + 0.2, 0, w / 2 - 0.2]) for (const z of [-d / 2 + 0.2, d / 2 - 0.2]) add(g, box(0.18, ground, 0.18), mat(DARKWOOD), x, -ground / 2 - 0.1, z);
  for (let x = -w / 2; x <= w / 2 + 0.01; x += w / 6) add(g, box(0.08, 1, 0.08), mat(DARKWOOD), x, 0.5, -d / 2);
  add(g, box(w, 0.09, 0.12), mat(WOOD), 0, 1, -d / 2);
  return g;
}

export class Village {
  constructor(track, parent) {
    this.t = track; this.group = parent; this.rand = mulberry32(track.def.seed + 31);
    this.keepOut = []; // [x, z, radius]: no trees or rocks here
    this.colliders = [];
    this.lampMat = new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffc46a, emissiveIntensity: 0.25 });
    this.build();
  }

  // stand an object at (s, d) facing the piste; returns its ground height
  place(obj, s, d, { face = true, turn = 0, sink = 0.04, keep = 2.5, hit = 0, level } = {}) {
    const t = this.t, p = t.pointSD(s, d), y = level ?? t.heightAt(p.x, p.z);
    obj.position.set(p.x, y - sink, p.z);
    obj.rotation.y = (face ? p.th + (d > 0 ? -Math.PI / 2 : Math.PI / 2) : p.th) + turn;
    this.group.add(obj);
    this.keepOut.push([p.x, p.z, keep]);
    if (hit) this.colliders.push([p.x, p.z, hit]);
    return y;
  }

  // a café terrace: deck levelled to the highest corner, tables, chairs and parasols
  cafe(s, side, off) {
    const t = this.t, rand = this.rand;
    const d = side * (t.widthAt(s) + off), p = t.pointSD(s, d);
    let hi = -1e9, lo = 1e9;
    for (const ds of [-5, 0, 5]) for (const dd of [-3, 0, 3]) { const q = t.pointSD(s + ds, d + dd); const h = t.heightAt(q.x, q.z); hi = Math.max(hi, h); lo = Math.min(lo, h); }
    const y = Math.min(hi + 0.15, lo + 3.5);
    const g = terrace(t, rand, 10, 6, y - lo + 0.5);
    for (let i = 0; i < 3; i++) { const tb = picnicTable(i % 2 ? undefined : Math.floor(rand() * 4)); tb.position.set(-3.2 + i * 3.2, 0, -1 + (i % 2) * 0.5); tb.rotation.y = (rand() - 0.5) * 0.5; g.add(tb); }
    for (let i = 0; i < 4; i++) { const c = deckChair(Math.floor(rand() * 4)); c.position.set(-3.4 + i * 2.2, 0, 1.9); c.rotation.y = (rand() - 0.5) * 0.4; g.add(c); }
    this.place(g, s, d, { sink: 0, keep: 7.5, level: y, hit: 4.5 });
    const rack = skiRack(rand);
    this.place(rack, s + 7.5, side * (t.widthAt(s + 7.5) + off - 1.5), { keep: 2 });
    return p;
  }

  build() {
    const t = this.t, rand = this.rand, L = t.L;
    const at = (s, side, off) => [s, side * (t.widthAt(s) + off)];
    if (t.canyon) return this.finishVillage();   // no room for resort life between the walls
    // start area
    this.cafe(-6, -1, 9);
    this.place(stall(0), ...at(-20, 1, 8), { keep: 4, hit: 2 });
    this.place(skiRack(rand), ...at(-8, 1, 5), { keep: 2 });
    this.place(skiRack(rand), ...at(-12, 1, 5.2), { keep: 2 });
    this.place(signPost(0), ...at(14, 1, 4.6), { keep: 1.5 });
    this.place(groomer(this.lampMat), ...at(-34, -1, 7), { turn: 1.2, keep: 5, hit: 2.6, sink: 0.1 });
    for (let s = -24; s <= 36; s += 15) for (const side of [-1, 1]) this.place(lampPost(this.lampMat), ...at(s, side, 3.6), { keep: 1 });

    // rest spots at each checkpoint
    t.checkpoints.forEach((s, i) => {
      const side = i % 2 ? -1 : 1;
      this.cafe(s + 30, side, 10);
      for (let k = 0; k < 3; k++) this.place(bench(), ...at(s - 8 + k * 7, -side, 5), { keep: 1.6 });
      this.place(signPost(i + 1), ...at(s - 18, side, 4.6), { keep: 1.5 });
      this.place(stall(i + 1), ...at(s + 12, -side, 8), { keep: 4, hit: 2 });
      for (const ds of [-14, 14]) this.place(lampPost(this.lampMat), ...at(s + ds, side, 3.8), { keep: 1 });
    });

    // along the run: snow cannons, benches, snowmen, parked groomers
    for (let s = 120, i = 0; s < L - 140; s += 110 + rand() * 60, i++) {
      const side = rand() < 0.5 ? -1 : 1, kind = i % 4;
      if (kind === 0 || kind === 2) this.place(snowCannon(), ...at(s, side, 4.5), { turn: 0.5, keep: 2.5, hit: 0.7 });
      else if (kind === 1) { this.place(bench(), ...at(s, side, 5), { keep: 1.6 }); this.place(snowman(rand), ...at(s + 3, side, 5.5), { keep: 1.2, hit: 0.5 }); }
      else this.place(groomer(this.lampMat), ...at(s, side, 9), { turn: 1.4 + rand() * 0.5, keep: 5, hit: 2.6, sink: 0.12 });
    }

    this.finishVillage();
  }

  // stalls, terraces, benches and lamps round the arena
  finishVillage() {
    const t = this.t, rand = this.rand, L = t.L;
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) { const s = L + 48 + i * 13; this.place(stall(i + (side > 0 ? 1 : 0)), s, side * t.widthAt(s) * 0.86, { keep: 3, hit: 2 }); }
      for (let i = 0; i < 6; i++) { const s = L + 52 + i * 11; this.place(i % 3 === 0 ? skiRack(rand) : i % 3 === 1 ? bench() : picnicTable(i), s, side * t.widthAt(s) * 0.68, { turn: (rand() - 0.5) * 0.5, keep: 2, hit: 0.9 }); }
      for (let s = t.canyon ? L + 4 : L - 20; s < L + 150; s += 24) this.place(lampPost(this.lampMat), s, side * (t.widthAt(s) * 0.96), { keep: 1 });
      this.place(snowman(rand), L + 112, side * t.widthAt(L + 112) * 0.55, { keep: 1.2, hit: 0.5 });
    }
  }

  blocks(x, z) { return this.keepOut.some(([a, b, r]) => (x - a) * (x - a) + (z - b) * (z - b) < (r + 1.5) * (r + 1.5)); }
}
