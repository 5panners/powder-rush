// Spectators: proportioned people in winter kit with two-part arms. Each one is an instance with its own colours,
// build and habit (watching, clapping, waving, cheering, filming, fist pumping); all motion runs in the vertex shader.
// Each person picks a detailed, middling or simple body by their own distance, from a handful of instanced meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/math.js';

const JACKET = 0, PANTS = 1, HAT = 2, SKIN = 3, DARK = 4, ACCENT = 5, WHITE = 6, HAIR = 7, GLOVE = 8;
const NEAR = 24, MID = 85, FAR = 520;

// aArm: -1 / +1 for that side's arm. aSeg: 0 upper arm, 1 forearm and hand, 2 something held (follows the hand, stays upright).
function part(g, kind, x, y, z, sx = 1, sy = 1, sz = 1, rx = 0, ry = 0, rz = 0, arm = 0, seg = 0) {
  const n = g.index ? g.toNonIndexed() : g.clone();
  n.deleteAttribute('uv');
  n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  const c = n.attributes.position.count;
  n.setAttribute('aPart', new THREE.BufferAttribute(new Float32Array(c).fill(kind), 1));
  n.setAttribute('aArm', new THREE.BufferAttribute(new Float32Array(c).fill(arm), 1));
  n.setAttribute('aSeg', new THREE.BufferAttribute(new Float32Array(c).fill(seg), 1));
  return n;
}
const tube = (rTop, rBot, h, n = 7) => new THREE.CylinderGeometry(rTop, rBot, h, n, 1, true);
const lathe = (pts, n) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), n);

function personNear(flag) {
  const ball = new THREE.SphereGeometry(1, 8, 6), box = new THREE.BoxGeometry(1, 1, 1);
  const p = [];
  for (const s of [-1, 1]) {
    // legs: thigh, shin, boot
    p.push(part(tube(0.088, 0.066, 0.42), PANTS, s * 0.095, 0.69, 0));
    p.push(part(tube(0.07, 0.056, 0.4), PANTS, s * 0.105, 0.29, 0.005));
    p.push(part(tube(0.07, 0.074, 0.13), DARK, s * 0.108, 0.1, 0.01));
    p.push(part(ball, DARK, s * 0.11, 0.05, 0.045, 0.075, 0.055, 0.135));
    // arm: padded sleeve, forearm, cuff, mitten
    p.push(part(ball, JACKET, s * 0.215, 1.355, 0, 0.082, 0.08, 0.085, 0, 0, 0, s, 0));
    p.push(part(tube(0.072, 0.055, 0.3), JACKET, s * 0.245, 1.215, 0, 1, 1, 1, 0, 0, s * 0.12, s, 0));
    p.push(part(ball, JACKET, s * 0.263, 1.075, 0, 0.056, 0.056, 0.056, 0, 0, 0, s, 1));
    p.push(part(tube(0.056, 0.042, 0.25), JACKET, s * 0.27, 0.95, 0, 1, 1, 1, 0, 0, s * 0.05, s, 1));
    p.push(part(tube(0.047, 0.047, 0.035), DARK, s * 0.275, 0.83, 0, 1, 1, 1, 0, 0, 0, s, 1));
    p.push(part(ball, GLOVE, s * 0.277, 0.775, 0.008, 0.042, 0.065, 0.052, 0, 0, 0, s, 1));
  }
  // hips, then a parka with a hem, waist, chest and sloped shoulders
  p.push(part(ball, PANTS, 0, 0.9, 0, 0.155, 0.1, 0.11));
  p.push(part(lathe([[0.162, 0.88], [0.168, 0.9], [0.156, 1.02], [0.188, 1.2], [0.2, 1.3], [0.17, 1.39], [0.075, 1.45]], 11), JACKET, 0, 0, 0, 1.05, 1, 0.66));
  p.push(part(tube(0.17, 0.172, 0.035, 11), DARK, 0, 0.9, 0, 1.05, 1, 0.68));
  p.push(part(box, DARK, 0, 1.17, 0.124, 0.012, 0.44, 0.008, -0.04));                     // zip
  p.push(part(box, ACCENT, 0, 1.27, 0.129, 0.25, 0.035, 0.008));                          // chest stripe
  p.push(part(tube(0.068, 0.088, 0.085, 9), ACCENT, 0, 1.455, 0));                        // collar or scarf
  // head: face, ears, nose, eyes, mouth, hair
  p.push(part(ball, SKIN, 0, 1.585, 0.002, 0.096, 0.122, 0.104));
  p.push(part(ball, SKIN, 0, 1.567, 0.103, 0.017, 0.024, 0.02));
  for (const s of [-1, 1]) {
    p.push(part(ball, SKIN, s * 0.096, 1.58, 0, 0.018, 0.03, 0.022));
    p.push(part(box, DARK, s * 0.036, 1.598, 0.1, 0.022, 0.012, 0.008));
  }
  p.push(part(box, DARK, 0, 1.532, 0.094, 0.038, 0.008, 0.008));
  p.push(part(ball, HAIR, 0, 1.585, -0.032, 0.108, 0.112, 0.09));
  p.push(part(new THREE.SphereGeometry(0.114, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.5), HAT, 0, 1.628, -0.008, 1, 1.04, 1.04, -0.14));
  p.push(part(tube(0.117, 0.117, 0.036, 10), ACCENT, 0, 1.636, -0.007, 1, 1, 1.04, -0.14));
  p.push(part(ball, WHITE, 0, 1.755, -0.03, 0.032, 0.032, 0.032));
  if (flag) {
    p.push(part(tube(0.012, 0.012, 1.1, 5), DARK, 0.277, 1.2, 0.008, 1, 1, 1, 0, 0, 0, 1, 2));
    p.push(part(box, ACCENT, 0.5, 1.58, 0.008, 0.44, 0.3, 0.012, 0, 0, 0, 1, 2));
    p.push(part(box, WHITE, 0.5, 1.58, 0.008, 0.442, 0.08, 0.016, 0, 0, 0, 1, 2));
  }
  return mergeGeometries(p);
}

function personMid(flag) {
  const ball = new THREE.SphereGeometry(1, 6, 4), box = new THREE.BoxGeometry(1, 1, 1);
  const p = [];
  for (const s of [-1, 1]) {
    p.push(part(tube(0.084, 0.058, 0.86, 5), PANTS, s * 0.1, 0.48, 0));
    p.push(part(box, DARK, s * 0.11, 0.05, 0.035, 0.14, 0.1, 0.25));
    p.push(part(tube(0.075, 0.056, 0.34, 5), JACKET, s * 0.245, 1.22, 0, 1, 1, 1, 0, 0, s * 0.12, s, 0));
    p.push(part(tube(0.056, 0.044, 0.28, 5), JACKET, s * 0.27, 0.945, 0, 1, 1, 1, 0, 0, s * 0.05, s, 1));
    p.push(part(box, GLOVE, s * 0.277, 0.775, 0.008, 0.07, 0.11, 0.08, 0, 0, 0, s, 1));
  }
  p.push(part(lathe([[0.165, 0.88], [0.156, 1.02], [0.2, 1.28], [0.17, 1.4], [0.07, 1.46]], 7), JACKET, 0, 0, 0, 1.05, 1, 0.66));
  p.push(part(ball, SKIN, 0, 1.58, 0.005, 0.1, 0.125, 0.105));
  p.push(part(new THREE.SphereGeometry(0.118, 7, 3, 0, Math.PI * 2, 0, Math.PI * 0.55), HAT, 0, 1.62, -0.012, 1, 1.05, 1.04, -0.14));
  if (flag) {
    p.push(part(box, DARK, 0.277, 1.2, 0.008, 0.02, 1.1, 0.02, 0, 0, 0, 1, 2));
    p.push(part(box, ACCENT, 0.5, 1.58, 0.008, 0.44, 0.3, 0.012, 0, 0, 0, 1, 2));
  }
  return mergeGeometries(p);
}

function personFar() {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const p = [part(box, PANTS, 0, 0.44, 0, 0.26, 0.88, 0.15), part(box, JACKET, 0, 1.15, 0, 0.36, 0.56, 0.22), part(box, SKIN, 0, 1.55, 0, 0.17, 0.2, 0.17), part(box, HAT, 0, 1.68, 0, 0.2, 0.11, 0.2)];
  for (const s of [-1, 1]) {
    p.push(part(box, JACKET, s * 0.23, 1.22, 0, 0.1, 0.3, 0.12, 0, 0, 0, s, 0));
    p.push(part(box, JACKET, s * 0.26, 0.92, 0, 0.09, 0.32, 0.1, 0, 0, 0, s, 1));
  }
  return mergeGeometries(p);
}

function crowdMaterial(u) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.86, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute float aPart, aArm, aSeg; attribute vec3 iJacket, iPants, iHat, iAccent; attribute vec4 iMood;
uniform float uTime, uCheer; varying vec3 vCrowd;
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
mat3 rotZ(float a) { float c = cos(a), s = sin(a); return mat3(c, s, 0.0, -s, c, 0.0, 0.0, 0.0, 1.0); }
// how far into their cheering habit this person is: the keenest start first
float excite() { return smoothstep(0.0, 0.3, uCheer * 1.5 - iMood.z * 1.1); }
// x: shoulder raise forward, y: raise sideways (outward), z: elbow bend
vec3 armPose(float side) {
  float t = uTime * (1.0 + iMood.z * 0.35), ph = iMood.x, habit = iMood.y;
  vec3 rest = iMood.w > 0.72 ? vec3(0.25, -0.06, 1.35) : vec3(0.04 + iMood.w * 0.12, 0.07, 0.12 + iMood.w * 0.3);
  vec3 act = rest;
  if (habit < 0.3) { act = vec3(0.62, -0.34 - 0.16 * abs(sin(t * 8.0 + ph)), 1.15); }                       // clap
  else if (habit < 0.46) { if (side > 0.0) act = vec3(0.15, 2.45 + 0.32 * sin(t * 7.0 + ph), 0.45); }       // wave
  else if (habit < 0.6) { act = vec3(0.25, 2.5 + 0.22 * sin(t * 6.0 + ph + side), 0.3 + 0.25 * sin(t * 6.0 + ph)); } // both up
  else if (habit < 0.7) { act = vec3(1.05, -0.38, 1.05); }                                                   // filming
  else if (habit < 0.8) { if (side < 0.0) act = vec3(1.9 + 0.35 * sin(t * 9.0 + ph), 0.25, 1.0 + 0.5 * sin(t * 9.0 + ph)); } // fist pump
  return mix(rest, act, habit < 0.8 ? excite() : 0.0);
}
vec3 poseArm(vec3 v, float side, float seg, bool isPoint) {
  vec3 a = armPose(side);
  vec3 shoulder = isPoint ? vec3(side * 0.215, 1.355, 0.0) : vec3(0.0), elbow = isPoint ? vec3(side * 0.263, 1.075, 0.0) : vec3(0.0);
  if (seg > 0.5) v = rotX(-a.z) * (v - elbow) + elbow;
  return rotZ(side * a.y) * rotX(-a.x) * (v - shoulder) + shoulder;
}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
if (aArm != 0.0 && aSeg < 1.5) objectNormal = poseArm(objectNormal, aArm, aSeg, false);`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
if (aArm != 0.0) {
  if (aSeg > 1.5) { vec3 hand = vec3(aArm * 0.277, 0.775, 0.008); transformed += poseArm(hand, aArm, 1.0, true) - hand; }
  else transformed = poseArm(transformed, aArm, aSeg, true);
}
{
  float ex = excite(), jumper = step(0.46, iMood.y) * step(iMood.y, 0.6);
  transformed.y += max(0.0, sin(uTime * (5.0 + iMood.z * 3.0) + iMood.x)) * ex * (0.03 + 0.13 * jumper);
  transformed.x += sin(uTime * (0.7 + iMood.w) + iMood.x) * 0.022 * transformed.y;
}
vec3 skin = iMood.w < 0.5 ? vec3(0.62, 0.38, 0.26) : iMood.w < 0.74 ? vec3(0.45, 0.24, 0.14) : iMood.w < 0.88 ? vec3(0.26, 0.13, 0.07) : vec3(0.12, 0.06, 0.035);
vec3 hair = fract(iMood.x) < 0.4 ? vec3(0.025, 0.015, 0.01) : fract(iMood.x) < 0.75 ? vec3(0.13, 0.06, 0.025) : vec3(0.45, 0.29, 0.1);
vCrowd = aPart < 0.5 ? iJacket : aPart < 1.5 ? iPants : aPart < 2.5 ? iHat : aPart < 3.5 ? skin : aPart < 4.5 ? vec3(0.014) : aPart < 5.5 ? iAccent : aPart < 6.5 ? vec3(0.72) : aPart < 7.5 ? hair : mix(vec3(0.02), iAccent, step(0.7, fract(iMood.x * 3.0)));
// soft contact shading: darker near the ground and under the arms
vCrowd *= mix(0.62, 1.0, smoothstep(0.0, 1.35, position.y));`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCrowd;')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vCrowd;');
  };
  m.customProgramCacheKey = () => 'crowd-v2';
  return m;
}

// winter wardrobe: mostly dark and muted, with some bright shells
const JACKETS = [0x1f2a3d, 0x1f2a3d, 0x23262c, 0x23262c, 0x4a4f57, 0x8c2f2b, 0xb3362c, 0x2c5273, 0x3d5a45, 0x6b6a3a, 0xb98a2e, 0xc9ccd1, 0x3a6f7a, 0x5b3d63, 0xc4582a, 0x7a5a42, 0x9aa7b5, 0xd64f6a];
const PANTSC = [0x17181d, 0x17181d, 0x1f2634, 0x2f3238, 0x39465a, 0x3e342a, 0x555b63];
const HATS = [0x23262c, 0x23262c, 0x1f2a3d, 0x8c2f2b, 0xd8d6cf, 0xb98a2e, 0x2c5273, 0x3d5a45, 0xd64f6a, 0xc4582a, 0x7d8590];

export class Crowd {
  constructor(group, seed) {
    this.group = group; this.rand = mulberry32(seed + 404);
    this.zones = new Map();
    this.u = { uTime: { value: 0 }, uCheer: { value: 0.1 } };
    this.mat = crowdMaterial(this.u);
  }

  // a spectator standing at (x, y, z) looking towards `heading`
  // `habit` fixes what they do (see armPose) for people with a role; they face `heading` exactly and are adults
  add(zone, x, y, z, heading, habit = null) {
    if (!this.zones.has(zone)) this.zones.set(zone, []);
    const turn = habit == null ? (this.rand() - 0.5) * 0.8 : 0;
    const size = habit == null && this.rand() < 0.07 ? 0.66 + this.rand() * 0.12 : 0.9 + this.rand() * 0.17;
    this.zones.get(zone).push([x, y, z, heading + turn, size, habit]);
  }

  build() {
    const rand = this.rand, people = [...this.zones.values()].flat(), n = people.length;
    this.count = n;
    const pick = (a) => a[Math.floor(rand() * a.length)];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
    // everything about each person, kept on the CPU and copied into whichever level of detail they are in
    const all = this.data = { matrix: new Float32Array(n * 16), j: new Float32Array(n * 3), p: new Float32Array(n * 3), h: new Float32Array(n * 3), a: new Float32Array(n * 3), mood: new Float32Array(n * 4), pos: new Float32Array(n * 3), flag: new Uint8Array(n) };
    people.forEach(([x, y, z, hd, sc, habit], i) => {
      c.setHex(pick(JACKETS)).toArray(all.j, i * 3); c.setHex(pick(PANTSC)).toArray(all.p, i * 3);
      c.setHex(pick(HATS)).toArray(all.h, i * 3); c.setHex(pick(HATS)).toArray(all.a, i * 3);
      all.mood.set([rand() * 40, habit ?? rand(), habit == null ? rand() : 0.02, rand() * (habit == null ? 1 : 0.6)], i * 4);
      if (i % 14 === 4 && habit == null) { all.flag[i] = 1; all.mood.set([0.52, 0.02], i * 4 + 1); }   // flag bearers wave, and start early
      m.compose(p.set(x, y, z), q.setFromAxisAngle(up, hd), s.set(sc * (0.9 + rand() * 0.22), sc * (0.95 + rand() * 0.1), sc * (0.9 + rand() * 0.2))).toArray(all.matrix, i * 16);
      all.pos.set([x, y, z], i * 3);
    });
    const flags = all.flag.reduce((a, b) => a + b, 0);
    const make = (geo, cap, shadows) => {
      const g = new THREE.BufferGeometry();
      for (const k of Object.keys(geo.attributes)) g.setAttribute(k, geo.attributes[k]);
      const attr = (size) => new THREE.InstancedBufferAttribute(new Float32Array(cap * size), size).setUsage(THREE.DynamicDrawUsage);
      const att = { j: attr(3), p: attr(3), h: attr(3), a: attr(3), mood: attr(4) };
      g.setAttribute('iJacket', att.j); g.setAttribute('iPants', att.p); g.setAttribute('iHat', att.h); g.setAttribute('iAccent', att.a); g.setAttribute('iMood', att.mood);
      const im = new THREE.InstancedMesh(g, this.mat, cap);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false; im.count = 0; im.castShadow = shadows; im.receiveShadow = true;
      this.group.add(im);
      return { im, att, used: 0 };
    };
    this.lods = {
      near: make(personNear(false), n, true), nearFlag: make(personNear(true), flags || 1, true),
      mid: make(personMid(false), n, true), midFlag: make(personMid(true), flags || 1, true),
      far: make(personFar(), n, false),
    };
    this.last = new THREE.Vector3(1e9, 0, 0); this.lastDir = new THREE.Vector3(); this.dir = new THREE.Vector3();
  }

  // re-sort people into levels of detail when the camera has moved or turned enough to matter.
  // Nobody is dropped for being behind the camera (the TV camera still sees them); they just get the cheaper body.
  sort(camera) {
    const cam = camera.position, dir = this.dir.set(0, 0, -1).applyQuaternion(camera.quaternion);
    if (this.last.distanceToSquared(cam) < 4 && this.lastDir.dot(dir) > 0.97) return;
    this.last.copy(cam); this.lastDir.copy(dir);
    const d = this.data, L = this.lods, list = Object.values(L);
    for (const l of list) l.used = 0;
    for (let i = 0; i < this.count; i++) {
      const dx = d.pos[i * 3] - cam.x, dy = d.pos[i * 3 + 1] - cam.y, dz = d.pos[i * 3 + 2] - cam.z;
      const dd = dx * dx + dy * dy + dz * dz;
      if (dd > FAR * FAR) continue;
      const ahead = dx * dir.x + dy * dir.y + dz * dir.z;
      const seen = dd < 64 || (ahead > 0 && ahead * ahead > dd * 0.2);
      const l = dd < NEAR * NEAR && seen ? (d.flag[i] ? L.nearFlag : L.near) : dd < MID * MID ? (d.flag[i] ? L.midFlag : L.mid) : L.far;
      const k = l.used++;
      l.im.instanceMatrix.array.set(d.matrix.subarray(i * 16, i * 16 + 16), k * 16);
      for (const key of ['j', 'p', 'h', 'a']) { const to = l.att[key].array, from = d[key]; to[k * 3] = from[i * 3]; to[k * 3 + 1] = from[i * 3 + 1]; to[k * 3 + 2] = from[i * 3 + 2]; }
      l.att.mood.array.set(d.mood.subarray(i * 4, i * 4 + 4), k * 4);
    }
    for (const l of list) {
      l.im.count = l.used; l.im.visible = l.used > 0;
      for (const [attr, size] of [[l.im.instanceMatrix, 16], ...Object.values(l.att).map((a) => [a, a.itemSize])]) {
        attr.clearUpdateRanges(); attr.addUpdateRange(0, Math.max(1, l.used) * size); attr.needsUpdate = true;
      }
    }
  }

  update(time, cheer, camera) {
    this.u.uTime.value = time;
    this.u.uCheer.value += (Math.min(1, 0.12 + cheer) - this.u.uCheer.value) * 0.05;
    if (camera) this.sort(camera);
  }
}
