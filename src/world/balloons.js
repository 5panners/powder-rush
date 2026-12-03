// Hot-air balloons drifting over the valley: gored envelopes in bold patterns, wicker baskets, rigging and
// a burner that flares now and then.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/math.js';

const PALETTES = [
  [0xe63946, 0xffd23f, 0xf4f4f0], [0x1456a8, 0x4fc3f7, 0xf4f4f0], [0x7b2cbf, 0xff7f11, 0xffd23f],
  [0x12906a, 0xf4f4f0, 0xffd23f], [0xff4f7b, 0x2b2d6e, 0xf4f4f0], [0xff7f11, 0xd62828, 0x20242b],
];
const GORES = 20;

// profile from the mouth (y = 0) to the crown, radius 1 at the widest
const PROFILE = [[0.2, 0], [0.34, 0.14], [0.56, 0.38], [0.78, 0.66], [0.93, 0.96], [1.0, 1.28], [0.97, 1.6], [0.84, 1.9], [0.6, 2.12], [0.32, 2.25], [0.001, 2.3]];

function envelope(palette, pattern) {
  const base = new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), GORES * 3);
  // puff each gore out a little between its seams
  const p = base.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(x, z);
    const k = 1 + 0.035 * Math.abs(Math.sin(a * GORES * 0.5));
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  base.computeVertexNormals();
  const g = base.toNonIndexed(), q = g.attributes.position, col = new Float32Array(q.count * 3), c = new THREE.Color();
  for (let f = 0; f < q.count; f += 3) {
    const cx = (q.getX(f) + q.getX(f + 1) + q.getX(f + 2)) / 3, cy = (q.getY(f) + q.getY(f + 1) + q.getY(f + 2)) / 3, cz = (q.getZ(f) + q.getZ(f + 1) + q.getZ(f + 2)) / 3;
    const gore = Math.floor(((Math.atan2(cx, cz) + Math.PI) / (Math.PI * 2)) * GORES) % GORES;
    let k = pattern === 0 ? gore % 3 : pattern === 1 ? (gore + Math.floor(cy * 3.4)) % 2 : (cy > 1.05 && cy < 1.5 ? 2 : gore % 2);
    c.setHex(palette[k]);
    for (let v = 0; v < 3; v++) col.set([c.r, c.g, c.b], (f + v) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv');
  return g;
}

function gondola() {
  const parts = [];
  const add = (g, color, x, y, z, rx = 0, rz = 0) => {
    const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv');
    n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(color), a = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(n);
  };
  add(new THREE.BoxGeometry(2.2, 1.5, 2.2), 0x7a5230, 0, -3.8, 0);
  for (const y of [-4.5, -3.05]) add(new THREE.BoxGeometry(2.35, 0.16, 2.35), 0x3d2817, 0, y, 0);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.CylinderGeometry(0.045, 0.045, 3.5, 4), 0x2a2420, x * 1.35, -1.55, z * 1.35, z * 0.19, -x * 0.19);
  add(new THREE.CylinderGeometry(0.35, 0.45, 0.4, 10), 0x8d949e, 0, -1.2, 0);
  for (const x of [-0.5, 0.5]) add(new THREE.CapsuleGeometry(0.25, 0.7, 4, 8), [0xe63946, 0x1456a8][x > 0 ? 1 : 0], x, -2.65, 0);
  return mergeGeometries(parts);
}

export class Balloons {
  constructor(track, group) {
    const t = track, rand = mulberry32(t.def.seed + 71);
    const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, emissive: 0x000000 });
    const basketMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    this.skin = skin;
    const basket = gondola();
    const flameG = new THREE.ConeGeometry(0.35, 1.6, 10); flameG.translate(0, 0.8, 0);
    const n = 8;
    this.list = [];
    for (let i = 0; i < n; i++) {
      const s = 160 + (i + rand() * 0.6) * ((t.L + 60) / n), d = (rand() - 0.5) * 100;
      const p = t.pointSD(s, d), y = t.heightAt(p.x, p.z) + 34 + rand() * 60;
      const g = new THREE.Group(); g.position.set(p.x, y, p.z);
      const size = 5.5 + rand() * 2.5;
      const env = new THREE.Mesh(envelope(PALETTES[i % PALETTES.length], i % 3), skin); env.scale.setScalar(size); g.add(env);
      const b = new THREE.Mesh(basket, basketMat); g.add(b);
      const fm = new THREE.MeshBasicMaterial({ color: new THREE.Color(5, 2.2, 0.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
      const flame = new THREE.Mesh(flameG, fm); flame.position.y = -0.9; g.add(flame);
      group.add(g);
      this.list.push({ g, flame, x: p.x, y, z: p.z, ph: rand() * 20, spin: (rand() - 0.5) * 0.06 });
    }
  }

  setNight(n) { this.skin.emissive.setRGB(0.16 * n, 0.08 * n, 0.03 * n); } // lit from inside by the burner

  update(dt, time) {
    for (const b of this.list) {
      b.g.position.set(b.x + Math.sin(time * 0.045 + b.ph) * 14, b.y + Math.sin(time * 0.21 + b.ph) * 2.2, b.z + Math.cos(time * 0.037 + b.ph) * 14);
      b.g.rotation.set(Math.sin(time * 0.5 + b.ph) * 0.025, b.g.rotation.y + b.spin * dt, Math.cos(time * 0.43 + b.ph) * 0.025);
      const burn = Math.sin(time * 0.9 + b.ph * 3) > 0.55;
      b.flame.visible = burn;
      if (burn) b.flame.scale.set(1, 0.8 + Math.random() * 0.5, 1);
    }
  }
}
