// Gondola lift: lattice pylons with sheave trains, an up and a down cable that sag between them, terminal
// stations, and glazed cabins that travel round the loop.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
const HALF = 2.9; // cable offset either side of the lift line

function strut(g, a, b, r, material) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 5), material);
  m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.divideScalar(len)); m.castShadow = true; g.add(m);
}

function pylon(group, x, gy, z, th, height, steel, dark) {
  const g = new THREE.Group(); g.position.set(x, gy - 1, z); g.rotation.y = th; group.add(g);
  const h = height + 1, V = (a, b, c) => new THREE.Vector3(a, b, c);
  const corner = (i, y) => { const w = 1.5 - (y / h) * 0.95; return V((i & 1 ? 1 : -1) * w, y, (i & 2 ? 1 : -1) * w); };
  const bays = 7;
  for (const i of [0, 1, 2, 3]) strut(g, corner(i, 0), corner(i, h), 0.13, steel);
  for (let b = 0; b < bays; b++) {
    const y0 = (b / bays) * h, y1 = ((b + 1) / bays) * h;
    for (const [i, j] of [[0, 1], [1, 3], [3, 2], [2, 0]]) { strut(g, corner(i, y1), corner(j, y1), 0.055, steel); strut(g, corner(b % 2 ? i : j, y0), corner(b % 2 ? j : i, y1), 0.045, steel); }
  }
  strut(g, V(-HALF - 0.5, h, 0), V(HALF + 0.5, h, 0), 0.22, steel);
  for (const side of [-1, 1]) for (let k = -2; k <= 2; k++) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.16, 12), dark);
    w.rotation.z = Math.PI / 2; w.position.set(side * HALF, h + 0.12, k * 0.56); g.add(w);
  }
}

// a rounded, glazed eight-seat cabin hanging from its grip at the origin
function cabinParts() {
  const rounded = (w, h, d, r, y) => {
    const s = new THREE.Shape();
    const x = w / 2 - r, z = d / 2 - r;
    s.absarc(x, z, r, 0, Math.PI / 2); s.absarc(-x, z, r, Math.PI / 2, Math.PI); s.absarc(-x, -z, r, Math.PI, Math.PI * 1.5); s.absarc(x, -z, r, Math.PI * 1.5, Math.PI * 2);
    const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 6 });
    g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g;
  };
  const box = (w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(x, y, z); return g; };
  const paint = [rounded(2.3, 0.85, 2.0, 0.45, -3.85), rounded(2.34, 0.3, 2.04, 0.47, -1.75)];
  for (const x of [-1.08, 1.08]) for (const z of [-0.93, 0.93]) paint.push(box(0.1, 1.3, 0.1, x * 0.96, -2.35, z * 0.96));
  paint.push(box(0.09, 1.3, 0.05, 0, -2.35, 1.02), box(0.09, 1.3, 0.05, 0, -2.35, -1.02));
  const glass = [rounded(2.18, 1.22, 1.9, 0.43, -2.97)];
  const metal = [box(0.16, 1.45, 0.16, 0, -0.75, 0), box(0.12, 0.12, 0.9, 0, -0.04, 0), box(1.1, 0.12, 0.14, 0, -1.45, 0), box(2.36, 0.07, 2.06, 0, -2.98, 0)];
  const strip = (list) => mergeGeometries(list.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; }));
  return { paint: strip(paint), glass: strip(glass), metal: strip(metal) };
}

export class CableCar {
  constructor(track, group) {
    const t = track, side = t.def.seed % 2 ? 1 : -1;
    this.userData = {};
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa1aa, metalness: 0.65, roughness: 0.42 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2b2f36, metalness: 0.5, roughness: 0.5 });
    const tops = [];
    for (let s = -90; s < t.L + 200; s += 165) {
      const p = t.pointSD(s, side * (t.widthAt(s) + 34)), gy = t.heightAt(p.x, p.z);
      tops.push({ p: new THREE.Vector3(p.x, gy + 21, p.z), gy, th: p.th });
    }
    // keep each pylon tall enough that cabins clear the ground between its neighbours
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < tops.length - 1; i++) {
      const a = tops[i].p, b = tops[i + 1].p;
      let need = 0;
      for (let f = 0.1; f < 0.95; f += 0.1) need = Math.max(need, t.heightAt(a.x + (b.x - a.x) * f, a.z + (b.z - a.z) * f) + 8.5 - (a.y + (b.y - a.y) * f - Math.sin(f * Math.PI) * 2.6));
      a.y += need; b.y += need;
    }
    for (const q of tops) pylon(group, q.p.x, q.gy, q.p.z, q.th, q.p.y - q.gy, steel, dark);

    // the loop: up one side of the pylon heads, round the far station, back down the other
    const run = (offset, list) => {
      const pts = [];
      for (let i = 0; i < list.length - 1; i++) {
        const a = list[i], b = list[i + 1];
        for (let k = 0; k < 12; k++) {
          const f = k / 12, th = a.th + (b.th - a.th) * f;
          pts.push(new THREE.Vector3(a.p.x + (b.p.x - a.p.x) * f + Math.cos(th) * offset, a.p.y + (b.p.y - a.p.y) * f - Math.sin(f * Math.PI) * 2.6 + 0.35, a.p.z + (b.p.z - a.p.z) * f - Math.sin(th) * offset));
        }
      }
      const z = list[list.length - 1];
      pts.push(new THREE.Vector3(z.p.x + Math.cos(z.th) * offset, z.p.y + 0.35, z.p.z - Math.sin(z.th) * offset));
      return pts;
    };
    const down = run(HALF, tops), up = run(-HALF, tops).reverse();
    this.path = [...down, ...up, down[0].clone()];
    this.len = [0];
    for (let i = 1; i < this.path.length; i++) this.len.push(this.len[i - 1] + this.path[i].distanceTo(this.path[i - 1]));
    this.total = this.len[this.len.length - 1];

    const cablePos = [];
    for (let i = 1; i < this.path.length; i++) cablePos.push(...this.path[i - 1].toArray(), ...this.path[i].toArray());
    const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(cablePos, 3));
    group.add(new THREE.LineSegments(cg, new THREE.LineBasicMaterial({ color: 0x1a1d22 })));
    // heavier rope near the rider so it reads as steel, not a hairline
    for (const line of [down, up]) {
      const curve = new THREE.CatmullRomCurve3(line, false, 'catmullrom', 0.05);
      const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, line.length, 0.06, 4), dark); group.add(tube);
    }

    // terminal stations at both ends
    for (const [q, dir] of [[tops[0], -1], [tops[tops.length - 1], 1]]) {
      const g = new THREE.Group(); g.position.set(q.p.x, q.p.y + 0.6, q.p.z); g.rotation.y = q.th; group.add(g);
      const roof = new THREE.Mesh(new THREE.CylinderGeometry(4.3, 4.3, 9, 20, 1, false, -Math.PI / 2, Math.PI), new THREE.MeshStandardMaterial({ color: 0xc43a2a, roughness: 0.4, metalness: 0.3 }));
      roof.rotation.x = -Math.PI / 2; roof.scale.z = 0.5; roof.position.set(0, 0.4, dir * 3); roof.castShadow = true; g.add(roof);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(HALF, 0.18, 8, 32), dark); wheel.rotation.x = Math.PI / 2; wheel.position.set(0, -0.25, dir * 1.5); g.add(wheel);
      for (const x of [-3.6, 3.6]) { const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.4, q.p.y - q.gy + 2, 10), steel); leg.position.set(x, -(q.p.y - q.gy + 2) / 2 + 0.4, dir * 6); leg.castShadow = true; g.add(leg); }
    }

    const parts = cabinParts();
    this.count = Math.max(10, Math.floor(this.total / 95));
    const colors = [0xd62828, 0xf2a20c, 0x1456a8, 0xe9edf2];
    this.meshes = [
      new THREE.InstancedMesh(parts.paint, new THREE.MeshStandardMaterial({ roughness: 0.28, metalness: 0.35 }), this.count),
      new THREE.InstancedMesh(parts.glass, new THREE.MeshStandardMaterial({ color: 0x1d3346, roughness: 0.05, metalness: 0.85, envMapIntensity: 1.6 }), this.count),
      new THREE.InstancedMesh(parts.metal, dark, this.count),
    ];
    const col = new THREE.Color();
    for (let i = 0; i < this.count; i++) this.meshes[0].setColorAt(i, col.setHex(colors[i % colors.length]));
    for (const m of this.meshes) { m.castShadow = true; m.frustumCulled = false; m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); group.add(m); }
    this.m = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.p = new THREE.Vector3(); this.one = new THREE.Vector3(1, 1, 1);
    this.offset = 0;
    this.update(0, 0);
  }

  update(dt, time) {
    this.offset = (this.offset + dt * 5) % this.total;
    for (let i = 0; i < this.count; i++) {
      const s = (this.offset + (i / this.count) * this.total) % this.total;
      let lo = 0, hi = this.len.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (this.len[mid] > s) hi = mid; else lo = mid; }
      const a = this.path[lo], b = this.path[hi];
      this.p.lerpVectors(a, b, (s - this.len[lo]) / (this.len[hi] - this.len[lo] || 1));
      this.q.setFromAxisAngle(UP, Math.atan2(b.x - a.x, b.z - a.z));
      this.m.compose(this.p, this.q, this.one);
      for (const mesh of this.meshes) mesh.setMatrixAt(i, this.m);
    }
    for (const mesh of this.meshes) mesh.instanceMatrix.needsUpdate = true;
  }
}
