// Set dressing and gameplay props: trees (instanced per chunk), rocks, start gate, checkpoints, finish arena,
// kickers' lip lights, rails, boost pads, piste markers, chalets, gondola, crowd.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, clamp } from '../util/math.js';

// Spruce: drooping, jagged tiers of dark needles with snow lying in clumps on the upper faces.
function treeGeometry(rand, hue) {
  const parts = [];
  const tiers = 8;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = 2.5 * Math.pow(1 - t, 0.9) * (0.9 + rand() * 0.2) + 0.25, h = 2.1 - t * 0.7;
    const base = 1.5 + i * 1.2;
    const g = new THREE.ConeGeometry(r, h, 11, 2, true);
    g.translate(0, base + h / 2, 0);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k);
      if (y < base + 0.05) { const j = 0.8 + rand() * 0.4; p.setX(k, p.getX(k) * j); p.setY(k, y - 0.25 - rand() * 0.45); p.setZ(k, p.getZ(k) * j); }
      else if (y < base + h * 0.6) { p.setX(k, p.getX(k) * 1.08); p.setY(k, y + 0.1); p.setZ(k, p.getZ(k) * 1.08); }
    }
    parts.push(g);
  }
  const trunk = new THREE.CylinderGeometry(0.16, 0.3, 2.4, 7); trunk.translate(0, 1.2, 0);
  parts.push(trunk);
  let total = 0; parts.forEach((g) => (total += (g.index ? g.index.count : g.attributes.position.count)));
  const pos = new Float32Array(total * 3), col = new Float32Array(total * 3);
  let off = 0;
  parts.forEach((g, gi) => {
    const ng = g.index ? g.toNonIndexed() : g; ng.computeVertexNormals();
    const p = ng.attributes.position;
    const tierShade = 0.8 + rand() * 0.4;
    for (let f = 0; f < p.count; f += 3) {
      // face normal decides where snow can sit; clumps leave plenty of needles showing
      const ax = p.getX(f), ay = p.getY(f), az = p.getZ(f);
      const ux = p.getX(f + 1) - ax, uy = p.getY(f + 1) - ay, uz = p.getZ(f + 1) - az;
      const vx = p.getX(f + 2) - ax, vy = p.getY(f + 2) - ay, vz = p.getZ(f + 2) - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const up = ny / (Math.hypot(nx, ny, nz) || 1);
      const snow = gi === parts.length - 1 ? 0 : (rand() < 0.5 ? smoothstep(0.5, 0.78, up) * (0.75 + rand() * 0.25) : 0);
      for (let v = 0; v < 3; v++) {
        const k = f + v;
        pos[(off + k) * 3] = p.getX(k); pos[(off + k) * 3 + 1] = p.getY(k); pos[(off + k) * 3 + 2] = p.getZ(k);
        let c;
        if (gi === parts.length - 1) c = [0.2, 0.13, 0.09];
        else {
          const sh = tierShade * (0.85 + rand() * 0.3);
          const g0 = [hue[0] * sh, hue[1] * sh, hue[2] * sh];
          c = [g0[0] + (0.9 - g0[0]) * snow, g0[1] + (0.93 - g0[1]) * snow, g0[2] + (0.98 - g0[2]) * snow];
        }
        col[(off + k) * 3] = c[0]; col[(off + k) * 3 + 1] = c[1]; col[(off + k) * 3 + 2] = c[2];
      }
    }
    off += p.count;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, off * 3), 3));
  g.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, off * 3), 3));
  g.computeVertexNormals();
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
      const rim = gi < 4 && (k % 3) !== 0 && ((k / 3) | 0) % 2 === 0 ? 0.35 : 0;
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
    this.buildTrees();
    this.buildRocks();
    this.buildMarkers();
    this.buildKickerLights();
    this.buildRails();
    this.buildPads();
    this.buildStart();
    this.buildCheckpoints();
    this.buildFinish();
    this.buildGondola();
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
        const hues = [[0.05, 0.13, 0.08], [0.06, 0.15, 0.07], [0.045, 0.12, 0.09]];
    const geos = hues.map((h, i) => treeGeometry(mulberry32(i + 1), h)), lowGeos = hues.map((h) => treeLowGeometry(h));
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
    const pm = new THREE.MeshStandardMaterial({ color: 0x2a2d34, roughness: 0.5, metalness: 0.5 });
    // posts stand the same height on their own ground and the banner spans their tops, so on a side
    // slope it follows the hill instead of hanging above one short post; raised if the middle bulges
    const A = t.pointSD(s, -W), B = t.pointSD(s, W), cy = t.heightAt(p.x, p.z);
    const ga = t.heightAt(A.x, A.z), gb = t.heightAt(B.x, B.z);
    const lift = Math.max(0, cy - (ga + gb) / 2);
    const ta = new THREE.Vector3(A.x, ga + height + lift, A.z), tb = new THREE.Vector3(B.x, gb + height + lift, B.z);
    for (const [q, gy, tp] of [[A, ga, ta], [B, gb, tb]]) {
      const ph = tp.y + 0.8 - (gy - 1.5);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.5, ph, 0.5), pm); post.position.set(q.x, gy - 1.5 + ph / 2, q.z); post.rotation.y = p.th; post.castShadow = true; g.add(post);
    }
    const span = ta.distanceTo(tb);
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span + 0.5, 1.6, 0.4), new THREE.MeshStandardMaterial({ map: this.banner(label, W * 2, 1.6, color, '#ffffff'), roughness: 0.6 }));
    beam.position.addVectors(ta, tb).multiplyScalar(0.5);
    beam.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), tb.clone().sub(ta).normalize());
    beam.castShadow = true; g.add(beam);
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
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4428, roughness: 0.85 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(7, 4.2, 6), wood); body.position.y = 2.1; body.castShadow = body.receiveShadow = true; g.add(body);
    const roofG = new THREE.CylinderGeometry(0.01, 5.2, 3, 4, 1); roofG.rotateY(Math.PI / 4); roofG.scale(1.25, 1, 1.05);
    const roof = new THREE.Mesh(roofG, new THREE.MeshStandardMaterial({ color: 0xf2f5fa, roughness: 0.8 })); roof.position.y = 5.7; roof.castShadow = true; g.add(roof);
    const winMat = new THREE.MeshStandardMaterial({ color: 0x332a20, emissive: 0xffa040, emissiveIntensity: 0.1 });
    this.nightLights.push({ mat: winMat, day: 0.1, night: 3.5 });
    for (const x of [-2, 2]) for (const z of [-3.02, 3.02]) { const w = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.1), winMat); w.position.set(x, 2.4, z); if (z < 0) w.rotation.y = Math.PI; g.add(w); }
    const chim = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2, 0.7), new THREE.MeshStandardMaterial({ color: 0x555555 })); chim.position.set(1.6, 6.3, 1); g.add(chim);
    g.position.set(p.x, gy - 0.2, p.z); g.rotation.y = (p.th || 0) + this.rand() * 0.3; g.scale.setScalar(scale);
    this.group.add(g);
    this.chimneys = this.chimneys || []; this.chimneys.push(new THREE.Vector3(p.x + 1.6 * scale, gy + 7.4 * scale, p.z + 1 * scale));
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
      // stand
      const sp = t.pointSD(L + 4, side * (t.widthAt(L + 4) + 5.5)); const sy = t.heightAt(sp.x, sp.z);
      const stand = new THREE.Mesh(new THREE.BoxGeometry(6.5, 3.6, 68), new THREE.MeshStandardMaterial({ color: 0x3b4a63, roughness: 0.7 }));
      stand.position.set(sp.x + Math.cos(sp.th) * side * 2, sy + 0.8, sp.z); stand.rotation.y = sp.th; stand.rotation.z = -side * 0.28; stand.castShadow = stand.receiveShadow = true;
      this.group.add(stand);
    }
    crowd.count = c; crowd.castShadow = true; crowd.computeBoundingSphere(); this.group.add(crowd);
    for (let i = 0; i < 8; i++) {
      const s = L + 70 + this.rand() * 140, side = i % 2 ? -1 : 1;
      this.chalet(t.pointSD(s, side * (t.widthAt(s) * (0.4 + this.rand() * 0.5))), 1 + this.rand() * 0.4);
    }
  }

  // gondola cable along the run with pylons and moving cabins
  buildGondola() {
    const t = this.track; const pts = [];
    const side = t.def.seed % 2 ? 1 : -1;
    for (let s = -60; s < t.L + 120; s += 180) {
      const p = t.pointSD(s, side * (t.widthAt(s) + 45)); const gy = t.heightAt(p.x, p.z);
      pts.push(new THREE.Vector3(p.x, gy + 22, p.z));
      const py = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.7, 24, 8), new THREE.MeshStandardMaterial({ color: 0x8a9099, metalness: 0.6, roughness: 0.4 }));
      py.position.set(p.x, gy + 11, p.z); py.castShadow = true; this.group.add(py);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(6, 0.4, 0.4), py.material); arm.position.set(p.x, gy + 22.5, p.z); arm.rotation.y = p.th; this.group.add(arm);
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1);
    const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length * 12, 0.05, 4), new THREE.MeshBasicMaterial({ color: 0x222222 }));
    this.group.add(cable);
    this.gondolaCurve = curve; this.cabins = [];
    const cabG = new THREE.BoxGeometry(2.2, 2.4, 2.2);
    const cols = [0xd62828, 0xf77f00, 0x003049, 0xfcbf49];
    for (let i = 0; i < 14; i++) {
      const cab = new THREE.Group();
      const body = new THREE.Mesh(cabG, new THREE.MeshStandardMaterial({ color: cols[i % 4], roughness: 0.4, metalness: 0.3 })); body.position.y = -2.6; body.castShadow = true;
      const hang = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 4), new THREE.MeshBasicMaterial({ color: 0x333333 })); hang.position.y = -0.7;
      cab.add(body, hang); this.group.add(cab); this.cabins.push({ obj: cab, u: i / 14 });
    }
  }

  setNight(n) { for (const l of this.nightLights) l.mat.emissiveIntensity = l.day + (l.night - l.day) * n; }

  // tree LOD: full trees near the camera, low trees beyond, nothing past the draw distance
  updateTrees(cam, scale = 1) {
    const u = this.treeU; if (!u) return;
    u.uTreeCam.value.copy(cam);
    u.uSwitch.value = 170 * Math.min(scale, 1.6); u.uFar.value = 1100 * scale;
    const sw = u.uSwitch.value + u.uBand.value, far = u.uFar.value;
    for (const c of this.treeChunks) {
      const d = Math.hypot(c.x - cam.x, c.z - cam.z);
      c.hi.visible = d - c.r < sw;
      c.lo.visible = d + c.r > u.uSwitch.value - u.uBand.value && d - c.r < far;
    }
  }

  update(dt, time, cheer = 0) {
    for (const tx of this.padMats) tx.offset.y -= dt * 1.8;
    for (const a of this.animated) if (a.type === 'flag') a.obj.rotation.y = a.base + Math.sin(time * 3 + a.ph) * 0.35;
    if (this.cabins) for (const c of this.cabins) {
      c.u = (c.u + (dt || 0) * 0.004) % 1; const u = Math.min(0.998, Math.max(0, c.u)); const p = this.gondolaCurve.getPointAt(u); c.obj.position.copy(p);
      const p2 = this.gondolaCurve.getPointAt(u + 0.001); c.obj.rotation.y = Math.atan2(p2.x - p.x, p2.z - p.z);
    }
    if (this.crowd && cheer > 0) {
      const m = new THREE.Matrix4();
      this.crowdBase.forEach((b, i) => { m.makeTranslation(b[0], b[1] + Math.max(0, Math.sin(time * 9 + b[3])) * 0.35 * cheer, b[2]); this.crowd.setMatrixAt(i, m); });
      this.crowd.instanceMatrix.needsUpdate = true;
    }
  }
}
