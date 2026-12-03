// Deforming body parts: seamless limb tubes (no ball joints) and a torso that bends and twists along a spine.
// Vertices are rewritten each frame; counts are tiny (a few hundred per part).
import * as THREE from 'three';
import { clamp, smoothstep } from '../util/math.js';

const T = new THREE.Vector3(), N = new THREE.Vector3(), B = new THREE.Vector3(), P = new THREE.Vector3(), prevT = new THREE.Vector3();
const Q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), DOWN = new THREE.Vector3(0, -1, 0), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();

// two-bone IK. The end is pulled in when out of reach (bones never stretch); the middle joint bends toward `pole`.
export function solveIK(root, end, l1, l2, pole, outJoint, outEnd) {
  v1.subVectors(end, root); let d = v1.length(); const dir = v1.divideScalar(d || 1);
  d = clamp(d, Math.abs(l1 - l2) + 0.06, l1 + l2 - 0.004);
  outEnd.copy(root).addScaledVector(dir, d);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  v2.copy(pole).addScaledVector(dir, -pole.dot(dir));
  if (v2.lengthSq() < 1e-5) v2.set(1, 0.1, 0.1).addScaledVector(dir, -dir.x);
  v2.normalize();
  return outJoint.copy(root).addScaledVector(dir, a).addScaledVector(v2, h);
}

const profileAt = (prof, t) => {
  let i = 1; while (i < prof.length - 1 && prof[i][0] < t) i++;
  const [t0, r0] = prof[i - 1], [t1, r1] = prof[i];
  return r0 + (r1 - r0) * clamp((t - t0) / (t1 - t0 || 1), 0, 1);
};

const SEG = 16, A = 9, C = 8, RINGS = A + C + A + 3;

export class Limb {
  // profile: [[t, radius]] along the limb, t = 0 at the root, 0.5 at the middle joint, 1 at the end
  constructor(profile, material, { wrinkle = 0.05, seed = 0 } = {}) {
    this.profile = profile; this.wrinkle = wrinkle; this.seed = seed;
    const n = RINGS * (SEG + 1);
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(n * 3); this.nor = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2), idx = [];
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < RINGS; i++) for (let j = 0; j <= SEG; j++) {
      const k = i * (SEG + 1) + j;
      uv[k * 2] = j / SEG; uv[k * 2 + 1] = 1 - this.ringT(i);
      if (i < RINGS - 1 && j < SEG) idx.push(k, k + 1, k + SEG + 1, k + 1, k + SEG + 2, k + SEG + 1);
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 2);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.castShadow = true;
  }
  // ring 0 and the last ring close the ends
  ringT(i) {
    const k = clamp(i - 1, 0, RINGS - 3);
    if (k < A) return (k / A) * 0.38;
    if (k <= A + C) return 0.38 + ((k - A) / C) * 0.24;
    return 0.62 + ((k - A - C) / A) * 0.38;
  }
  // a = root, j = middle joint, b = end; outward = which way the texture's u = 0.5 should face with the limb hanging
  update(a, j, b, outward) {
    const l1 = a.distanceTo(j), l2 = j.distanceTo(b), r = Math.min(0.1, l1 * 0.35, l2 * 0.35);
    const s = new THREE.Vector3().subVectors(j, a).divideScalar(l1), e = new THREE.Vector3().subVectors(b, j).divideScalar(l2);
    const c0 = new THREE.Vector3().copy(j).addScaledVector(s, -r), c1 = new THREE.Vector3().copy(j).addScaledVector(e, r);
    const bend = Math.acos(clamp(s.dot(e), -1, 1));
    for (let i = 0; i < RINGS; i++) {
      const k = clamp(i - 1, 0, RINGS - 3), t = this.ringT(i);
      if (k < A) { const f = k / A; P.copy(a).lerp(c0, f); T.copy(s); }
      else if (k <= A + C) {
        const f = (k - A) / C, g = 1 - f;
        P.set(0, 0, 0).addScaledVector(c0, g * g).addScaledVector(j, 2 * g * f).addScaledVector(c1, f * f);
        T.copy(s).multiplyScalar(g).addScaledVector(e, f).normalize();
        if (T.lengthSq() < 0.5) T.copy(e);
      } else { const f = (k - A - C) / A; P.copy(c1).lerp(b, f); T.copy(e); }
      if (i === 0) {
        Q.setFromUnitVectors(DOWN, T); N.copy(outward).applyQuaternion(Q);
      } else { q2.setFromUnitVectors(prevT, T); N.applyQuaternion(q2); }
      N.addScaledVector(T, -N.dot(T)).normalize(); B.crossVectors(T, N);
      prevT.copy(T);
      let rad = profileAt(this.profile, t);
      // cloth bunching around the joint and above the cuff
      const nearJ = Math.exp(-Math.pow((t - 0.5) / 0.09, 2)), nearC = Math.exp(-Math.pow((t - 0.9) / 0.05, 2));
      const fold = Math.sin(t * 95 + this.seed) * this.wrinkle * (nearJ * (0.5 + bend * 0.7) + nearC * 0.8);
      const cap = i === 0 || i === RINGS - 1;
      for (let m = 0; m <= SEG; m++) {
        const th = (m / SEG - 0.5) * Math.PI * 2, cs = Math.cos(th), sn = Math.sin(th);
        const nx = N.x * cs + B.x * sn, ny = N.y * cs + B.y * sn, nz = N.z * cs + B.z * sn;
        const rr = cap ? 0.001 : rad * (1 + fold * (1 + 0.6 * Math.sin(th * 3 + t * 20 + this.seed)));
        const o = (i * (SEG + 1) + m) * 3;
        this.pos[o] = P.x + nx * rr; this.pos[o + 1] = P.y + ny * rr; this.pos[o + 2] = P.z + nz * rr;
        const tilt = cap ? (i === 0 ? -1 : 1) : 0;
        this.nor[o] = cap ? T.x * tilt : nx; this.nor[o + 1] = cap ? T.y * tilt : ny; this.nor[o + 2] = cap ? T.z * tilt : nz;
      }
    }
    this.mesh.geometry.attributes.position.needsUpdate = true;
    this.mesh.geometry.attributes.normal.needsUpdate = true;
  }
}

// Jacket: a lathed shell from the hem (h = -0.32) to the collar (h = 1), laid along a curved spine.
// Profile rows are [radius, height, depth scale, width scale].
// the hem is open (rolled slightly under); the seat of the pants shows beneath it
const TORSO = [[0.17, -0.19, 0.95, 1.12], [0.197, -0.24, 0.98, 1.16], [0.2, -0.17, 0.98, 1.15], [0.178, -0.04, 0.9, 1.07], [0.158, 0.12, 0.84, 1.0],
  [0.162, 0.28, 0.85, 1.02], [0.173, 0.44, 0.88, 1.08], [0.184, 0.6, 0.9, 1.14], [0.188, 0.74, 0.88, 1.2], [0.18, 0.84, 0.84, 1.22], [0.15, 0.93, 0.82, 1.14], [0.1, 1.0, 0.92, 0.98], [0.075, 1.04, 1, 1], [0.001, 1.04, 1, 1]];
export const TORSO_LEN = 0.55;

export class Torso {
  constructor(material) {
    const seg = 28;
    const g = new THREE.LatheGeometry(TORSO.map(([r, h]) => new THREE.Vector2(r, h)), seg);
    const p = g.attributes.position, uv = g.attributes.uv;
    this.rest = new Float32Array(p.count * 3); this.h = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      const row = TORSO[i % TORSO.length];
      uv.setY(i, (row[1] + 0.32) / 1.36);
      this.h[i] = row[1];
      this.rest[i * 3] = p.getX(i) * row[2]; this.rest[i * 3 + 2] = p.getZ(i) * row[3];
      p.setXYZ(i, this.rest[i * 3], row[1] * TORSO_LEN, this.rest[i * 3 + 2]);
    }
    g.computeVertexNormals();
    this.restN = g.attributes.normal.array.slice();
    p.setUsage(THREE.DynamicDrawUsage); g.attributes.normal.setUsage(THREE.DynamicDrawUsage);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.8, 0), 2);
    this.mesh = new THREE.Mesh(g, material); this.mesh.castShadow = true;
    this.q = new THREE.Quaternion(); this.c = new THREE.Vector3(); this.m = new THREE.Vector3();
  }
  // pelvis point, spine mid point, neck point and the pelvis / chest orientations
  update(pelvis, mid, neck, qp, qc) {
    const g = this.mesh.geometry, p = g.attributes.position.array, n = g.attributes.normal.array;
    const v = new THREE.Vector3(), q = this.q, c = this.c, up = new THREE.Vector3();
    let lastH = NaN;
    for (let i = 0; i < this.h.length; i++) {
      const h = this.h[i];
      if (h !== lastH) {
        lastH = h;
        q.slerpQuaternions(qp, qc, smoothstep(0.0, 0.75, h));
        if (h < 0) c.copy(pelvis).add(up.set(0, h * TORSO_LEN, 0).applyQuaternion(qp));
        else if (h > 1) c.copy(neck).add(up.set(0, (h - 1) * TORSO_LEN, 0).applyQuaternion(qc));
        else { const a = (1 - h) * (1 - h), b = 2 * (1 - h) * h, d = h * h; c.set(pelvis.x * a + mid.x * b + neck.x * d, pelvis.y * a + mid.y * b + neck.y * d, pelvis.z * a + mid.z * b + neck.z * d); }
      }
      const o = i * 3;
      v.set(this.rest[o], 0, this.rest[o + 2]).applyQuaternion(q).add(c);
      p[o] = v.x; p[o + 1] = v.y; p[o + 2] = v.z;
      v.set(this.restN[o], this.restN[o + 1], this.restN[o + 2]).applyQuaternion(q);
      n[o] = v.x; n[o + 1] = v.y; n[o + 2] = v.z;
    }
    g.attributes.position.needsUpdate = true; g.attributes.normal.needsUpdate = true;
  }
}
