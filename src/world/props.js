// Set dressing and gameplay props: trees (instanced per chunk), rocks, start gate, checkpoints, finish arena,
// kickers' lip lights, rails, boost pads, piste markers, chalets, gondola, crowd.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, clamp } from '../util/math.js';
import { buildDressing } from './dressing.js';
import { Village } from './village.js';
import { CableCar } from './cablecar.js';
import { Balloons } from './balloons.js';
import { Screens } from './screens.js';

// Spruce foliage, painted once: a snow-laden bough (left three quarters) and a solid dark needle patch
// (right quarter) for the trunk and the shaded core.
let boughTex = null;
function boughTexture() {
  if (boughTex) return boughTex;
  const rand = mulberry32(4242);
  const S = 512, c = document.createElement('canvas'); c.width = S; c.height = S; const x = c.getContext('2d');
  const needle = () => { const k = 0.7 + rand() * 0.6; return `rgb(${(24 * k) | 0},${(52 * k) | 0},${(38 * k) | 0})`; };
  const spray = (px, py, ang, len, w) => { // a twig with needles on both sides
    const ex = px + Math.cos(ang) * len, ey = py + Math.sin(ang) * len;
    x.strokeStyle = '#1d140e'; x.lineWidth = 3; x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke();
    for (let i = 0; i < len / 2.2; i++) {
      const f = rand(), qx = px + (ex - px) * f, qy = py + (ey - py) * f, side = rand() < 0.5 ? -1 : 1;
      const a = ang + side * (0.5 + rand() * 0.7), l = w * (1 - f * 0.5) * (0.6 + rand() * 0.6);
      x.strokeStyle = needle(); x.lineWidth = 3 + rand() * 2; x.beginPath(); x.moveTo(qx, qy); x.lineTo(qx + Math.cos(a) * l, qy + Math.sin(a) * l); x.stroke();
    }
  };
  const mid = 192, up = -Math.PI / 2;
  for (let i = 0; i < 17; i++) {
    const f = i / 17, y = 495 - f * 440, len = 175 * (1 - f * 0.72);
    for (const side of [-1, 1]) spray(mid, y + rand() * 16, up + side * (1.02 - f * 0.25 + rand() * 0.2), len * (0.85 + rand() * 0.2), 26);
  }
  spray(mid, 505, up, 480, 30);
  // snow resting in clumps along the stem and the inner twigs
  const clump = (px, py, r) => {
    const g = x.createRadialGradient(px - r * 0.2, py - r * 0.3, r * 0.1, px, py, r);
    g.addColorStop(0, 'rgba(250,252,255,1)'); g.addColorStop(0.65, 'rgba(226,235,250,0.97)'); g.addColorStop(1, 'rgba(190,206,235,0)');
    x.fillStyle = g; x.beginPath(); x.ellipse(px, py, r, r * (0.6 + rand() * 0.3), rand() * 3, 0, 7); x.fill();
  };
  for (let i = 0; i < 130; i++) {
    const f = rand(), y = 480 - f * 420, spread = 120 * (1 - f * 0.75), off = (rand() - 0.5) * 2 * spread * Math.pow(rand(), 0.4);
    clump(mid + off, y - Math.abs(off) * 0.55 + rand() * 20, 9 + rand() * 20 * (1 - f * 0.5));
  }
  // solid patch
  x.fillStyle = 'rgb(20,40,30)'; x.fillRect(396, 0, 116, S);
  for (let i = 0; i < 900; i++) { x.strokeStyle = needle(); x.lineWidth = 3; const px = 396 + rand() * 116, py = rand() * S; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (rand() - 0.5) * 8, py + 6 + rand() * 12); x.stroke(); }
  boughTex = new THREE.CanvasTexture(c); boughTex.colorSpace = THREE.SRGBColorSpace; boughTex.anisotropy = 4;
  return boughTex;
}

// Spruce: whorls of drooping boughs (textured cards with a raised spine) around a dark core.
function treeGeometry(rand, tint) {
  const pos = [], nor = [], uv = [], col = [];
  const vert = (p, n, u, v, shade) => { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); uv.push(u, v); col.push(shade * tint[0], shade * tint[1], shade * tint[2]); };
  const quad = (a, b, c, d) => { for (const k of [a, b, c, a, c, d]) vert(...k); };
  const levels = 17;
  for (let i = 0; i < levels; i++) {
    const t = i / (levels - 1), y = 1.1 + t * 9.6 + (rand() - 0.5) * 0.25;
    const L = 3.0 * Math.pow(1 - t, 0.82) + 0.55, count = t > 0.75 ? 5 : 7, spin = rand() * 6.28;
    for (let k = 0; k < count; k++) {
      const a = spin + (k / count) * 6.283 + (rand() - 0.5) * 0.45, cx = Math.cos(a), cz = Math.sin(a);
      const len = L * (0.82 + rand() * 0.34), wid = len * (0.78 - t * 0.12), pitch = -0.42 + t * 0.62 + (rand() - 0.5) * 0.2;
      const sh = (0.85 + rand() * 0.3) * (0.82 + 0.18 * t);
      // spine points: base, belly sagging, tip lifting
      const at = (f) => [cx * len * f * Math.cos(pitch), y + len * (Math.sin(pitch) * f - 0.14 * Math.sin(f * Math.PI) + 0.1 * f * f), cz * len * f * Math.cos(pitch)];
      const n = [cx * 0.55, 0.83, cz * 0.55];
      const edge = (f, side) => { const p = at(f), w = wid * 0.5 * (f === 0 ? 0.6 : 1); return [p[0] - cz * side * w, p[1] - w * 0.28, p[2] + cx * side * w]; };
      for (let seg = 0; seg < 2; seg++) {
        const f0 = seg / 2, f1 = (seg + 1) / 2, v0 = f0, v1 = f1, s0 = sh * (0.62 + 0.38 * f0), s1 = sh * (0.62 + 0.38 * f1);
        const lift = (f) => { const p = at(f); return [p[0], p[1] + 0.05, p[2]]; };
        // wound so the front face looks up
        quad([lift(f0), n, 0.375, v0, s0], [lift(f1), n, 0.375, v1, s1], [edge(f1, -1), n, 0.0, v1, s1], [edge(f0, -1), n, 0.0, v0, s0]);
        quad([edge(f0, 1), n, 0.75, v0, s0], [edge(f1, 1), n, 0.75, v1, s1], [lift(f1), n, 0.375, v1, s1], [lift(f0), n, 0.375, v0, s0]);
      }
    }
  }
  // leader at the top
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI, cx = Math.cos(a) * 0.45, cz = Math.sin(a) * 0.45, n = [-Math.sin(a), 0.5, Math.cos(a)];
    quad([[-cx, 10.2, -cz], n, 0.0, 0.0, 0.95], [[cx, 10.2, cz], n, 0.75, 0.0, 0.95], [[cx * 0.7, 12.1, cz * 0.7], n, 0.75, 1, 1.05], [[-cx * 0.7, 12.1, -cz * 0.7], n, 0.0, 1, 1.05]);
  }
  // dark core and trunk (solid patch of the texture)
  const cone = (r0, r1, y0, y1, sides, shade) => {
    for (let k = 0; k < sides; k++) {
      const a0 = (k / sides) * 6.283, a1 = ((k + 1) / sides) * 6.283;
      const p = (a, r, y) => [Math.cos(a) * r, y, Math.sin(a) * r], n = (a) => [Math.cos(a), 0.35, Math.sin(a)];
      quad([p(a0, r0, y0), n(a0), 0.82, 0, shade], [p(a0, r1, y1), n(a0), 0.82, 1, shade], [p(a1, r1, y1), n(a1), 0.96, 1, shade], [p(a1, r0, y0), n(a1), 0.96, 0, shade]);
    }
  };
  cone(1.05, 0.05, 1.8, 10.6, 9, 0.7);
  cone(0.3, 0.18, 0, 2.2, 7, 0.75);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// Distant spruce: four plain tiers, a tenth of the triangles.
function treeLowGeometry(hue) {
  const parts = [];
  for (let i = 0; i < 4; i++) {
    const t = i / 4, r = 2.5 * (1 - t * 0.8) + 0.2, h = 3.0 - t * 0.9, base = 1.4 + i * 2.25;
    const g = new THREE.ConeGeometry(r, h, 6, 1, true); g.translate(0, base + h / 2, 0); parts.push(g.toNonIndexed());
  }
  const trunk = new THREE.CylinderGeometry(0.16, 0.3, 2.4, 5).toNonIndexed(); trunk.translate(0, 1.2, 0); parts.push(trunk);
  let n = 0; parts.forEach((g) => (n += g.attributes.position.count));
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3); let off = 0;
  parts.forEach((g, gi) => {
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      pos.set([p.getX(k), p.getY(k), p.getZ(k)], (off + k) * 3);
      // a little snow on the outer rim of each tier, like the full tree seen from afar
      const rim = gi < 4 && (k % 3) !== 0 && ((k / 3) | 0) % 2 === 0 ? 0.45 : 0.06;
      const c = gi === 4 ? [0.2, 0.13, 0.09] : [hue[0] + (0.9 - hue[0]) * rim, hue[1] + (0.93 - hue[1]) * rim, hue[2] + (0.98 - hue[2]) * rim];
      col.set(c, (off + k) * 3);
    }
    off += p.count;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// Tree material that dissolves with screen-space dither by distance: the full tree hands over to the
// low one across a band, and the low one fades in at the draw distance. No sorting, depth stays right.
function treeFadeMaterial(u, low) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, envMapIntensity: 0.5 });
  if (!low) { m.map = boughTexture(); m.alphaTest = 0.4; m.side = THREE.DoubleSide; }
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uTreeCam; varying float vTreeD;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTreeD = distance((modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz, uTreeCam);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSwitch, uBand, uFar; varying float vTreeD;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
{
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float hi = 1.0 - smoothstep(uSwitch - uBand, uSwitch + uBand, vTreeD);
  ${low ? 'float keep = (1.0 - hi) * (1.0 - smoothstep(uFar * 0.82, uFar, vTreeD)); if (ign < 1.0 - keep) discard;' : 'if (ign >= hi) discard;'}
}`);
  };
  m.customProgramCacheKey = () => (low ? 'tree-low' : 'tree-hi');
  return m;
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

export class Props {
  constructor(track, scene) {
    this.track = track; this.scene = scene;
    this.group = new THREE.Group(); scene.add(this.group);
    this.rand = mulberry32(track.def.seed + 999);
    this.nightLights = [];   // emissive materials that glow at night
    this.animated = [];
    this.treeHash = new Map();
    // resort furniture and screens go in first so trees and rocks leave room for them
    this.village = new Village(track, this.group);
    this.screens = new Screens(track, this.group);
    this.buildTrees();
    for (const [x, z, r] of this.village.colliders) { const key = this.hashKey(x, z); if (!this.treeHash.has(key)) this.treeHash.set(key, []); this.treeHash.get(key).push([x, z, r]); }
    this.buildRocks();
    this.buildMarkers();
    this.buildKickerLights();
    this.buildRails();
    this.buildPads();
    this.buildStart();
    this.buildCheckpoints();
    this.buildFinish();
    this.cableCar = new CableCar(track, this.group);
    this.balloons = new Balloons(track, this.group);
    this.nightLights.push({ mat: this.village.lampMat, day: 0.25, night: 7 });
    this.windU = { uTime: { value: 0 } };
    buildDressing(track, this.group, this.windU);
  }

  hashKey(x, z) { return `${Math.floor(x / 8)},${Math.floor(z / 8)}`; }
  treeHit(x, z, r) {
    const ix = Math.floor(x / 8), iz = Math.floor(z / 8);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = this.treeHash.get(`${ix + a},${iz + b}`); if (!list) continue;
      for (const t of list) { const dx = t[0] - x, dz = t[1] - z; if (dx * dx + dz * dz < (t[2] + r) * (t[2] + r)) return t; }
    }
    return null;
  }

  buildTrees() {
    const t = this.track, rand = this.rand;
        const hues = [[0.07, 0.13, 0.12], [0.085, 0.15, 0.12], [0.065, 0.12, 0.13]]; // distant trees, matched to the boughs plus their snow
    const tints = [[1, 1, 1], [1.08, 1.06, 0.98], [0.88, 0.94, 1.0]];
    const geos = tints.map((h, i) => treeGeometry(mulberry32(i + 1), h)), lowGeos = hues.map((h) => treeLowGeometry(h));
    this.treeU = { uTreeCam: { value: new THREE.Vector3() }, uSwitch: { value: 170 }, uBand: { value: 25 }, uFar: { value: 1100 } };
    const mat = treeFadeMaterial(this.treeU, false), matLow = treeFadeMaterial(this.treeU, true);
    const byChunk = new Map();
    const step = 7.5 / Math.sqrt(Math.max(0.2, t.def.trees));
    const ext = t.nx * t.cell, len = t.nz * t.cell;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    let count = 0;
    for (let z = t.z0 + 4; z < t.z0 + len - 4; z += step) for (let x = t.x0 + 4; x < t.x0 + ext - 4; x += step) {
      const px = x + (rand() - 0.5) * step * 0.9, pz = z + (rand() - 0.5) * step * 0.9;
      const s = t.gridAt(t.S, px, pz), d = t.gridAt(t.D, px, pz);
      const e = Math.abs(d) - t.widthAt(s);
      if (e < 7 + rand() * 6) continue;
      if (s < -40 && e < 30) continue;
      if (this.village.blocks(px, pz) || this.screens.keepOut.some(([a, b, r]) => (px - a) ** 2 + (pz - b) ** 2 < r * r)) continue;
      const dens = t.noise(px / 140, pz / 140) * 0.5 + 0.5 + (e < 40 ? 0.25 : 0) - smoothstep(150, 230, e) * 0.5;
      if (dens < 0.62 - t.def.trees * 0.12) continue;
      const n = t.normalAt(px, pz); if (n.y < 0.78) continue;
      const h = t.heightAt(px, pz);
      const s0 = 0.65 + rand() * 0.75;
      p.set(px, h - 0.3, pz); q.setFromAxisAngle(up, rand() * 6.28); sc.set(s0 * (0.85 + rand() * 0.3), s0, s0 * (0.85 + rand() * 0.3));
      m.compose(p, q, sc);
      const ck = `${Math.floor((px - t.x0) / 160)},${Math.floor((pz - t.z0) / 160)}`;
      if (!byChunk.has(ck)) byChunk.set(ck, [[], [], []]);
      byChunk.get(ck)[Math.floor(rand() * 3)].push(m.clone());
      const key = this.hashKey(px, pz);
      if (!this.treeHash.has(key)) this.treeHash.set(key, []);
      this.treeHash.get(key).push([px, pz, 0.55 * s0 + 0.2]);
      count++;
    }
    this.treeChunks = [];
    for (const lists of byChunk.values()) lists.forEach((list, gi) => {
      if (!list.length) return;
      const hi = new THREE.InstancedMesh(geos[gi], mat, list.length), lo = new THREE.InstancedMesh(lowGeos[gi], matLow, list.length);
      list.forEach((mm, i) => { hi.setMatrixAt(i, mm); lo.setMatrixAt(i, mm); });
      hi.castShadow = true; hi.receiveShadow = true; lo.receiveShadow = true;
      hi.computeBoundingSphere(); lo.computeBoundingSphere();
      this.group.add(hi, lo);
      const c = hi.boundingSphere.center;
      this.treeChunks.push({ hi, lo, x: c.x, z: c.z, r: hi.boundingSphere.radius });
    });
    this.treeCount = count;
  }

  buildRocks() {
    const t = this.track, rand = this.rand;
    // boulders: displaced, smooth-shaded, grey granite with snow lying only on their tops
    const g = new THREE.IcosahedronGeometry(1, 3);
    const p = g.attributes.position;
    const rn = mulberry32(77);
    const bumps = Array.from({ length: 7 }, () => [new THREE.Vector3(rn() - 0.5, rn() - 0.5, rn() - 0.5).normalize(), 0.15 + rn() * 0.25]);
    const v = new THREE.Vector3();
    for (let k = 0; k < p.count; k++) {
      v.fromBufferAttribute(p, k).normalize();
      let r = 1; for (const [d, a] of bumps) r += a * Math.pow(Math.max(0, v.dot(d)), 3) - a * 0.25;
      r += (t.noise(v.x * 3 + 5, v.z * 3 + v.y * 2) * 0.12);
      p.setXYZ(k, v.x * r * 1.1, v.y * r * 0.72, v.z * r);
    }
    g.deleteAttribute('normal'); g.deleteAttribute('uv');
    const gs = mergeVertices(g); gs.computeVertexNormals(); // shared vertices give smooth shading
    return this.placeRocks(gs, t, rand);
  }

  placeRocks(g, t, rand) {
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    const n = g.attributes.normal;
    for (let k = 0; k < p.count; k++) {
      const sn = smoothstep(0.62, 0.82, n.getY(k) + t.noise(p.getX(k) * 4, p.getZ(k) * 4) * 0.12) * smoothstep(-0.1, 0.2, p.getY(k));
      const gr = 0.28 + t.noise(p.getX(k) * 6 + 2, p.getY(k) * 6) * 0.05;
      col[k * 3] = gr + (0.9 - gr) * sn; col[k * 3 + 1] = gr * 0.96 + (0.92 - gr * 0.96) * sn; col[k * 3 + 2] = gr * 0.93 + (0.98 - gr * 0.93) * sn;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
    const n0 = Math.floor(900 * t.def.rocks);
    const im = new THREE.InstancedMesh(g, mat, n0);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pp = new THREE.Vector3();
    let c = 0;
    for (let i = 0; i < n0 * 4 && c < n0; i++) {
      const s = t.sMin + rand() * (t.sMax - t.sMin), side = rand() < 0.5 ? -1 : 1;
      const d = side * (t.widthAt(s) + 6 + rand() * 180);
      const pt = t.pointSD(s, d); const h = t.heightAt(pt.x, pt.z); const nn = t.normalAt(pt.x, pt.z);
      if (nn.y > 0.93 && rand() < 0.7) continue;
      const size = 0.8 + Math.pow(rand(), 3) * 7;
      if (this.village.blocks(pt.x, pt.z)) continue;
      pp.set(pt.x, h - size * (0.3 + (1 - nn.y) * 1.2), pt.z); q.setFromEuler(new THREE.Euler(rand() * 0.15, rand() * 6.28, rand() * 0.15)); sc.set(size, size, size);
      m.compose(pp, q, sc); im.setMatrixAt(c++, m);
      if (Math.abs(d) - t.widthAt(s) < 40) { const key = this.hashKey(pt.x, pt.z); if (!this.treeHash.has(key)) this.treeHash.set(key, []); this.treeHash.get(key).push([pt.x, pt.z, size * 0.8]); }
    }
    im.count = c; im.castShadow = true; im.receiveShadow = true; im.computeBoundingSphere();
    this.group.add(im);
  }

  // orange/blue piste marker poles along both edges, lit at night
  buildMarkers() {
    const t = this.track;
    const g = new THREE.CylinderGeometry(0.06, 0.06, 1.8, 6); g.translate(0, 0.9, 0);
    const capG = new THREE.CylinderGeometry(0.075, 0.075, 0.35, 6); capG.translate(0, 1.62, 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.6 });
    const capMat = new THREE.MeshStandardMaterial({ color: 0xff6a00, emissive: 0xff5a00, emissiveIntensity: 0.2 });
    this.nightLights.push({ mat: capMat, day: 0.2, night: 6 });
    const n = Math.floor(t.L / 25) * 2;
    const a = new THREE.InstancedMesh(g, mat, n), b = new THREE.InstancedMesh(capG, capMat, n);
    const m = new THREE.Matrix4(); let c = 0;
    for (let s = 20; s < t.L; s += 25) for (const side of [-1, 1]) {
      const p = t.pointSD(s, side * (t.widthAt(s) + 1.5)); const h = t.heightAt(p.x, p.z);
      m.makeTranslation(p.x, h - 0.1, p.z); a.setMatrixAt(c, m); b.setMatrixAt(c, m); c++;
    }
    a.count = b.count = c; a.computeBoundingSphere(); b.computeBoundingSphere();
    this.group.add(a, b);
  }

  // a glowing strip on each kicker lip, flags on the sides
  buildKickerLights() {
    const t = this.track;
    const mat = new THREE.MeshStandardMaterial({ color: 0x66ccff, emissive: 0x33aaff, emissiveIntensity: 0.6 });
    this.nightLights.push({ mat, day: 0.6, night: 5 });
    const flagMat = new THREE.MeshStandardMaterial({ color: 0xff3355, side: THREE.DoubleSide, roughness: 0.7 });
    for (const k of t.kickers) {
      const p = t.pointSD(k.s0 - 0.25, k.d);
      const y = t.heightAt(p.x, p.z);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(k.w * 2 - 2, 0.06, 0.12), mat);
      strip.position.set(p.x, y + 0.04, p.z); strip.rotation.y = p.th;
      const slope = Math.atan2(t.heightAt(p.x + Math.sin(p.th), p.z + Math.cos(p.th)) - y, 1);
      strip.rotateX(-slope);
      this.group.add(strip);
      for (const side of [-1, 1]) {
        const q = t.pointSD(k.s0 - 2, k.d + side * (k.w + 0.6));
        const hy = t.heightAt(q.x, q.z);
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 5), new THREE.MeshStandardMaterial({ color: 0xdddddd }));
        pole.position.set(q.x, hy + 1.3, q.z); this.group.add(pole);
        const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.8, 0.5), flagMat);
        flag.position.set(q.x + Math.sin(p.th) * -0.4, hy + 2.3, q.z + Math.cos(p.th) * -0.4); flag.rotation.y = p.th + Math.PI / 2;
        this.group.add(flag); this.animated.push({ obj: flag, type: 'flag', base: flag.rotation.y, ph: this.rand() * 6 });
      }
    }
  }

  buildRails() {
    const t = this.track;
    const railMat = new THREE.MeshStandardMaterial({ color: 0xd0d6de, metalness: 0.9, roughness: 0.25 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x333840, metalness: 0.4, roughness: 0.6 });
    this.railSegs = [];
    for (const r of t.rails) {
      const a = t.pointSD(r.s0, r.d), b = t.pointSD(r.s0 + r.len, r.d);
      const A = new THREE.Vector3(a.x, t.heightAt(a.x, a.z) + 0.75, a.z), B = new THREE.Vector3(b.x, t.heightAt(b.x, b.z) + 0.75, b.z);
      const dir = B.clone().sub(A); const len = dir.length(); dir.normalize();
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, len, 10), railMat);
      tube.position.copy(A).add(B).multiplyScalar(0.5);
      tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      tube.castShadow = true; this.group.add(tube);
      const nPosts = Math.max(2, Math.round(len / 4));
      for (let i = 0; i <= nPosts; i++) {
        const P = A.clone().lerp(B, i / nPosts); const gy = t.heightAt(P.x, P.z);
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, P.y - gy, 6), postMat);
        post.position.set(P.x, (P.y + gy) / 2, P.z); post.castShadow = true; this.group.add(post);
      }
      this.railSegs.push({ A, B, dir, len, def: r });
    }
  }

  buildPads() {
    const t = this.track;
    const tex = canvasTex(64, 128, (c, w, h) => {
      c.fillStyle = 'rgba(0,0,0,0)'; c.clearRect(0, 0, w, h);
      for (let i = 0; i < 3; i++) {
        const y = 10 + i * 40; c.strokeStyle = 'rgba(120,230,255,1)'; c.lineWidth = 9; c.lineCap = 'round';
        c.beginPath(); c.moveTo(8, y + 28); c.lineTo(w / 2, y); c.lineTo(w - 8, y + 28); c.stroke();
      }
    });
    tex.wrapT = THREE.RepeatWrapping;
    this.padMats = [];
    for (const pad of t.pads) {
      const segs = 24, pos = [], uv = [], idx = [];
      for (let i = 0; i <= segs; i++) for (const side of [-1, 1]) {
        const s = pad.s0 + (pad.len * i) / segs; const p = t.pointSD(s, pad.d + side * pad.w);
        pos.push(p.x, t.heightAt(p.x, p.z) + 0.05, p.z); uv.push(side < 0 ? 0 : 1, (i / segs) * (pad.len / 6));
      }
      for (let i = 0; i < segs; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      g.computeVertexNormals();
      const tx = tex.clone(); tx.needsUpdate = true; tx.wrapT = THREE.RepeatWrapping;
      const mat = new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, color: 0xffffff, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4 });
      this.padMats.push(tx);
      const mesh = new THREE.Mesh(g, mat); mesh.renderOrder = 2; this.group.add(mesh);
      // ice chute side walls
      const wallMat = new THREE.MeshStandardMaterial({ color: 0xaee6ff, roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.55 });
      for (const side of [-1, 1]) {
        const pts = [];
        for (let i = 0; i <= 6; i++) { const s = pad.s0 + (pad.len * i) / 6; const p = t.pointSD(s, pad.d + side * (pad.w + 0.3)); pts.push(new THREE.Vector3(p.x, t.heightAt(p.x, p.z) + 0.25, p.z)); }
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.28, 6), wallMat); this.group.add(tube);
      }
    }
  }

  banner(text, w, h, bg, fg) {
    return canvasTex(512, Math.round((512 * h) / w), (c, W, H) => {
      c.fillStyle = bg; c.fillRect(0, 0, W, H);
      c.fillStyle = fg; c.font = `800 ${Math.round(H * 0.55)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(text, W / 2, H / 2 + 2);
    });
  }

  gate(s, label, color, width, height, withLights) {
    const t = this.track; const p = t.pointSD(s, 0); const W = width;
    const g = new THREE.Group();
    const pm = new THREE.MeshStandardMaterial({ color: 0x22252c, roughness: 0.6 });
    const cloth = new THREE.MeshStandardMaterial({ color, roughness: 0.55 }), white = new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.6 });
    // posts stand the same height on their own ground and the banner spans their tops, so on a side
    // slope it follows the hill instead of hanging above one short post; raised if the middle bulges
    const A = t.pointSD(s, -W), B = t.pointSD(s, W), cy = t.heightAt(p.x, p.z);
    const ga = t.heightAt(A.x, A.z), gb = t.heightAt(B.x, B.z);
    const lift = Math.max(0, cy - (ga + gb) / 2);
    const ta = new THREE.Vector3(A.x, ga + height + lift, A.z), tb = new THREE.Vector3(B.x, gb + height + lift, B.z);
    for (const [q, gy, tp] of [[A, ga, ta], [B, gb, tb]]) {
      const ph = tp.y + 0.8 - (gy - 1.5);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.4, ph, 18), cloth); post.position.set(q.x, gy - 1.5 + ph / 2, q.z); post.castShadow = true; g.add(post);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.34, 18, 10), cloth); cap.position.set(q.x, gy - 1.5 + ph, q.z); g.add(cap);
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.7, 1.9, 18), pm); pad.position.set(q.x, gy + 0.8, q.z); pad.castShadow = true; g.add(pad);
      for (const hh of [0.45, 1.25]) { const band = new THREE.Mesh(new THREE.CylinderGeometry(0.67, 0.67, 0.14, 18, 1, true), white); band.position.set(q.x, gy + hh, q.z); g.add(band); }
    }
    const span = ta.distanceTo(tb);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 1.6, 0.4), new THREE.MeshStandardMaterial({ map: this.banner(label, W * 2, 1.6, color, '#ffffff'), roughness: 0.6 }));
    beam.position.addVectors(ta, tb).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tb.clone().sub(ta).normalize());
    beam.castShadow = true; g.add(beam);
    const along = (m, dy) => { m.position.copy(beam.position); m.position.y += dy; m.quaternion.copy(beam.quaternion); g.add(m); };
    const chequer = canvasTex(256, 32, (x) => { for (let i = 0; i < 32; i++) for (let j = 0; j < 4; j++) { x.fillStyle = (i + j) % 2 ? '#111318' : '#f4f6fa'; x.fillRect(i * 8, j * 8, 8, 8); } });
    chequer.wrapS = THREE.RepeatWrapping; chequer.repeat.x = span / 8;
    along(new THREE.Mesh(new THREE.BoxGeometry(span, 0.36, 0.3), new THREE.MeshStandardMaterial({ map: chequer, roughness: 0.7 })), -0.98);
    for (const dy of [0.82, -0.8]) { const roll = new THREE.CylinderGeometry(0.2, 0.2, span, 14); roll.rotateZ(Math.PI / 2); along(new THREE.Mesh(roll, cloth), dy); }
    const lh = beam.position.y - height;
    if (withLights) {
      this.startLights = [];
      for (let i = 0; i < 3; i++) {
        const lm = new THREE.MeshStandardMaterial({ color: 0x220000, emissive: 0x000000, emissiveIntensity: 4 });
        const l = new THREE.Mesh(new THREE.SphereGeometry(0.32, 16, 8), lm);
        const off = (i - 1) * 1.1;
        l.position.set(p.x + Math.cos(p.th) * off - Math.sin(p.th) * 0.3, lh + height + 1.5, p.z - Math.sin(p.th) * off - Math.cos(p.th) * 0.3);
        g.add(l); this.startLights.push(lm);
      }
    }
    this.group.add(g);
    return g;
  }

  buildStart() {
    const t = this.track;
    this.gate(0, 'POWDER RUSH', '#1f5fd1', t.widthAt(0) - 2, 8.5, true);
    // start hut
    this.chalet(t.pointSD(-20, -t.widthAt(-20) + 4), 0.9);
    this.chalet(t.pointSD(-35, t.widthAt(-35) - 5), 1.0);
  }

  setStartLights(n, go) {
    if (!this.startLights) return;
    this.startLights.forEach((m, i) => {
      const on = go ? true : i < n;
      m.emissive.setHex(go ? 0x22ff66 : on ? 0xff2020 : 0x000000);
      m.color.setHex(go ? 0x22ff66 : on ? 0xff3030 : 0x220000);
    });
  }

  buildCheckpoints() {
    const t = this.track;
    t.checkpoints.forEach((s, i) => this.gate(s, `CHECKPOINT ${i + 1}`, '#e0412f', t.widthAt(s) + 1, 6, false));
  }

  chalet(p, scale = 1) {
    const t = this.track; const gy = t.heightAt(p.x, p.z);
    const g = new THREE.Group();
    const M = this.chaletMats || (this.chaletMats = {
      wood: new THREE.MeshStandardMaterial({ color: 0x7a4d2b, roughness: 0.85 }), dark: new THREE.MeshStandardMaterial({ color: 0x4a2d1a, roughness: 0.85 }),
      stone: new THREE.MeshStandardMaterial({ color: 0x77736e, roughness: 0.95 }), snow: new THREE.MeshStandardMaterial({ color: 0xf2f5fa, roughness: 0.8 }),
      trim: new THREE.MeshStandardMaterial({ color: 0xd9cdb4, roughness: 0.7 }), shutter: new THREE.MeshStandardMaterial({ color: 0xa8352a, roughness: 0.6 }),
      win: new THREE.MeshStandardMaterial({ color: 0x2a3442, emissive: 0xffa040, emissiveIntensity: 0.1, roughness: 0.15, metalness: 0.5 }),
    });
    if (!this.winLit) { this.winLit = true; this.nightLights.push({ mat: M.win, day: 0.1, night: 3.5 }); }
    const box = (w, h, d, x, y, z, m, rx = 0, ry = 0, rz = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.set(rx, ry, rz); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    box(7.2, 1.6, 6.2, 0, 0.2, 0, M.stone);
    box(7, 3.6, 6, 0, 2.8, 0, M.wood);
    for (let y = 1.4; y < 4.6; y += 0.42) box(7.04, 0.035, 6.04, 0, y, 0, M.dark);          // log courses
    for (const x of [-3.5, 3.5]) for (const z of [-3, 3]) box(0.28, 3.7, 0.28, x, 2.8, z, M.dark);
    // gable ends and a pitched roof with a deep overhang, loaded with snow
    const tri = new THREE.Shape(); tri.moveTo(-3.5, 0); tri.lineTo(3.5, 0); tri.lineTo(0, 2.3); tri.closePath();
    const gable = new THREE.ExtrudeGeometry(tri, { depth: 6, bevelEnabled: false }); gable.translate(0, 0, -3);
    const gm = new THREE.Mesh(gable, M.wood); gm.position.y = 4.6; gm.castShadow = true; g.add(gm);
    const pitch = Math.atan2(2.3, 3.5);
    for (const side of [-1, 1]) {
      box(4.8, 0.2, 7.6, side * 2.05, 5.68, 0, M.dark, 0, 0, -side * pitch);
      box(4.85, 0.34, 7.5, side * 2.1, 5.94, 0, M.snow, 0, 0, -side * pitch);
    }
    box(0.5, 0.34, 7.5, 0, 7.08, 0, M.snow);
    // windows with frames and shutters, a door and a balcony on the front
    for (const z of [-3.04, 3.04]) {
      const out = Math.sign(z);
      for (const [x, y] of [[-2.1, 2.1], [2.1, 2.1], [-1.2, 4.0], [1.2, 4.0]]) {
        box(1.1, 1.0, 0.06, x, y, z, M.win);
        box(1.3, 0.1, 0.14, x, y + 0.55, z, M.trim); box(1.3, 0.1, 0.18, x, y - 0.55, z, M.trim); box(0.06, 1.0, 0.1, x, y, z + out * 0.01, M.trim);
        for (const s of [-1, 1]) box(0.34, 1.05, 0.08, x + s * 0.75, y, z, M.shutter);
      }
      box(0.8, 0.8, 0.06, 0, 5.6, z, M.win);
    }
    box(1.2, 2.1, 0.1, 0, 1.7, 3.05, M.dark);
    box(5.6, 0.14, 1.1, 0, 3.15, 3.55, M.dark);
    for (let x = -2.75; x <= 2.76; x += 0.5) box(0.09, 0.8, 0.05, x, 3.6, 4.05, M.trim);
    box(5.7, 0.1, 0.12, 0, 4.02, 4.05, M.dark);
    box(0.8, 2.4, 0.8, 1.7, 6.4, 1.2, M.stone); box(1, 0.18, 1, 1.7, 7.65, 1.2, M.snow);
    g.position.set(p.x, gy - 0.2, p.z); g.rotation.y = (p.th || 0) + this.rand() * 0.3; g.scale.setScalar(scale);
    this.group.add(g);
    this.chimneys = this.chimneys || []; this.chimneys.push(new THREE.Vector3(p.x + 1.7 * scale, gy + 7.8 * scale, p.z + 1.2 * scale));
    return g;
  }

  buildFinish() {
    const t = this.track, L = t.L;
    this.gate(L, 'FINISH', '#111111', t.widthAt(L) + 1, 7, false);
    // arena: grandstands with a crowd, chalets around the village square
    const crowdG = new THREE.CapsuleGeometry(0.28, 0.9, 3, 6); crowdG.translate(0, 0.75, 0);
    const crowdMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
    const nC = 420; const crowd = new THREE.InstancedMesh(crowdG, crowdMat, nC);
    const m = new THREE.Matrix4(), col = new THREE.Color(); let c = 0;
    const palette = [0xe63946, 0x1d3557, 0xf1c40f, 0x2ecc71, 0xffffff, 0xff7f11, 0x8e44ad, 0x00b4d8];
    this.crowd = crowd; this.crowdBase = [];
    for (const side of [-1, 1]) {
      for (let row = 0; row < 5; row++) for (let i = 0; i < 42 && c < nC; i++) {
        const s = L - 30 + i * 1.6; const d = side * (t.widthAt(s) + 3 + row * 1.4);
        const p = t.pointSD(s, d); const gy = t.heightAt(p.x, p.z) + row * 0.7;
        m.makeTranslation(p.x, gy, p.z); crowd.setMatrixAt(c, m); crowd.setColorAt(c, col.setHex(palette[Math.floor(this.rand() * palette.length)]));
        this.crowdBase.push([p.x, gy, p.z, this.rand() * 6]); c++;
      }
      // tiered stand under the crowd, following the slope, with a back rail and bunting
      const deck = new THREE.MeshStandardMaterial({ color: 0x3b4a63, roughness: 0.7 }), seat = new THREE.MeshStandardMaterial({ color: side > 0 ? 0xc0392b : 0x1f5fd1, roughness: 0.5 });
      for (let s = L - 30; s < L + 36; s += 4.4) {
        for (let row = 0; row < 5; row++) {
          const sp = t.pointSD(s + 1.4, side * (t.widthAt(s) + 3 + row * 1.4)), gy = t.heightAt(sp.x, sp.z), h = row * 0.7 + 1.2;
          const step = new THREE.Mesh(new THREE.BoxGeometry(1.4, h, 4.5), deck); step.position.set(sp.x, gy + row * 0.7 - h / 2 + 0.02, sp.z); step.rotation.y = sp.th; step.castShadow = step.receiveShadow = true; this.group.add(step);
          const bench = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 4.3), seat); bench.position.set(sp.x + Math.cos(sp.th) * side * 0.4, gy + row * 0.7 + 0.18, sp.z - Math.sin(sp.th) * side * 0.4); bench.rotation.y = sp.th; this.group.add(bench);
        }
        const bp = t.pointSD(s + 1.4, side * (t.widthAt(s) + 10)), by = t.heightAt(bp.x, bp.z);
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 1.4, 4.5), deck); rail.position.set(bp.x, by + 3.5, bp.z); rail.rotation.y = bp.th; rail.castShadow = true; this.group.add(rail);
      }
    }
    crowd.count = c; crowd.castShadow = true; crowd.computeBoundingSphere(); this.group.add(crowd);
    for (let i = 0; i < 8; i++) {
      const s = L + 70 + this.rand() * 140, side = i % 2 ? -1 : 1;
      this.chalet(t.pointSD(s, side * (t.widthAt(s) * (0.4 + this.rand() * 0.5))), 1 + this.rand() * 0.4);
    }
  }

  setNight(n) { for (const l of this.nightLights) l.mat.emissiveIntensity = l.day + (l.night - l.day) * n; this.balloons.setNight(n); this.screens.setNight(n); }

  // tree LOD: full trees near the camera, low trees beyond, nothing past the draw distance
  updateTrees(cam, scale = 1) {
    const u = this.treeU; if (!u) return;
    u.uTreeCam.value.copy(cam);
    u.uSwitch.value = 125 * Math.min(scale, 1.6); u.uFar.value = 1100 * scale;
    const sw = u.uSwitch.value + u.uBand.value, far = u.uFar.value;
    for (const c of this.treeChunks) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z);
      c.hi.visible = d - c.r < sw;
      c.lo.visible = d + c.r > u.uSwitch.value - u.uBand.value && d - c.r < far;
    }
  }

  update(dt, time, cheer = 0) {
    this.windU.uTime.value = time;
    for (const tx of this.padMats) tx.offset.y -= dt * 1.8;
    for (const a of this.animated) if (a.type === 'flag') a.obj.rotation.y = a.base + Math.sin(time * 3 + a.ph) * 0.35;
    this.cableCar.update(dt || 0, time);
    this.balloons.update(dt || 0, time);
    if (this.crowd && cheer > 0) {
      const m = new THREE.Matrix4();
      this.crowdBase.forEach((b, i) => { m.makeTranslation(b[0], b[1] + Math.max(0, Math.sin(time * 9 + b[3])) * 0.35 * cheer, b[2]); this.crowd.setMatrixAt(i, m); });
      this.crowd.instanceMatrix.needsUpdate = true;
    }
  }
}
