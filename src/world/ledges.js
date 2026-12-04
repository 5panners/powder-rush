// Rock pillars standing out from Wraith Canyon's walls, and the thick snow that has built up on their
// flat tops, on the rim, on the boulders and over the arches. Pillars follow the wall's own surface, so
// they are placed from the same functions that shape it.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, clamp, smoothstep, lerp } from '../util/math.js';
import { FALLS, ROAD, TUNNEL } from './canyonLayout.js';

// snow: soft, cool in shadow, a little sparkle. No facets: it has settled
export function snowMaterial() {
  const m = new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.72, metalness: 0, emissive: 0x25365c, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vSP;')
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 wp = vec4(transformed, 1.0);
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp;
  #endif
  vSP = (modelMatrix * wp).xyz; }`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying vec3 vSP;
float sh3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float sn3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.0-2.0*f);
  return mix(mix(mix(sh3(i),sh3(i+vec3(1,0,0)),f.x), mix(sh3(i+vec3(0,1,0)),sh3(i+vec3(1,1,0)),f.x), f.y),
             mix(mix(sh3(i+vec3(0,0,1)),sh3(i+vec3(1,0,1)),f.x), mix(sh3(i+vec3(0,1,1)),sh3(i+vec3(1,1,1)),f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{ float drift = sn3(vSP * vec3(0.55, 1.4, 0.55));
  diffuseColor.rgb *= mix(vec3(0.80, 0.87, 1.0), vec3(1.02), smoothstep(0.2, 0.75, drift));
  float near = 1.0 - smoothstep(18.0, 40.0, length(vViewPosition));
  if (near > 0.0) diffuseColor.rgb += step(0.965, sh3(floor(vSP * 38.0))) * near * 0.35; }`);
  };
  m.customProgramCacheKey = () => 'canyon-snow';
  return m;
}

// join rows of cross-section points into a smooth surface, shaded per row and optionally per column
function loft(rows, shades, across) {
  const cols = rows[0].length, pos = [], col = [], idx = [];
  rows.forEach((row, r) => row.forEach((p, c) => { pos.push(p[0], p[1], p[2]); if (shades) { const v = shades[r] * (across ? across(r, c) : 1); col.push(v, v, v); } }));
  for (let r = 0; r < rows.length - 1; r++) for (let c = 0; c < cols - 1; c++) { const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1; idx.push(a, d, b, b, d, e); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (shades) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

// Buttresses standing proud of the wall, each ending in a flat top where snow has piled up deep and
// the odd fir has taken hold. Plus the cornice along the rim. offsetAt/floorAt/topAt describe the
// wall (see canyon.js); `perches` collects places for trees
export function buildPillars(t, group, rockMat, snowMat, { offsetAt, floorAt, topAt }, icicleSpots, perches) {
  const n = t.noise, nb = t.noiseB, rand = mulberry32(417);
  const stone = new Map(), white = new Map();
  const add = (into, geo, s) => { const key = Math.floor(s / 80); if (!into.has(key)) into.set(key, []); into.get(key).push(geo); };
  const wall = (s, side, y) => { const floor = floorAt(s), top = topAt(s); return offsetAt(s, side, y, floor, clamp((y - floor + 1.6) / (top - floor + 1.6), 0, 1)).off; };
  const AC = [-1, -0.94, -0.8, -0.55, -0.2, 0.2, 0.55, 0.8, 0.94, 1];
  const TIERS = [[2.4, 4.2], [5.4, 8.6], [10, 14.5], [16, 21]];

  const pillar = (s, side, half, rise, deep, hang, tree) => {
    const floor = floorAt(s), H = floor + rise, bottom = hang ? Math.max(floor - 1.2, H - hang) : floor - 1.2;
    const lean = (rand() - 0.5) * 0.35, ph = rand() * 9;
    // plan view: a rounded nose standing `deep` out of the wall, its sides running back into it
    const point = (a, y, out, inset) => {
      const nose = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(a), 3.2)), 0.55);
      const ss = s + a * (half - inset) + lean * (y - H) + Math.sin(y * 0.8 + ph) * 0.18;
      const face = wall(s + a * half * 0.6, side, Math.min(y, H));
      const front = Math.max(0.15 - Math.max(0, y - floor - 4.5) * 0.7, face - out);
      const off = lerp(face + 1.1, front + inset, nose);
      const p = t.pointSD(ss, side * (t.widthAt(ss) + off));
      return [p.x, y, p.z];
    };
    const rows = [], shades = [], ROWS = Math.max(5, Math.round((H - bottom) / 1.15));
    for (let r = 0; r <= ROWS; r++) {
      const u = r / ROWS, y = lerp(bottom, H - 0.34, u);
      // a hanging one tapers away to nothing at its foot
      const grow = hang && bottom > floor ? smoothstep(0, 0.55, u) : 1;
      const swell = 1 + 0.16 * Math.sin(y * 0.9 + ph) * Math.sin(y * 0.37 + ph * 2) + 0.12 * smoothstep(0.82, 1, u);
      rows.push(AC.map((a) => point(a, y + (r && r < ROWS ? nb(s + a * 3, y) * 0.22 : 0), deep * grow * swell - nb(a * 1.7 + s, y / 2.3) * 0.22 * grow, (1 - grow) * half * 0.7)));
      shades.push(0.78 + 0.3 * u);
    }
    // rounded shoulder, then the flat top running back into the wall
    for (const [dy, inset, sh] of [[-0.1, 0.07, 1.3], [0, 0.24, 1.34]]) { rows.push(AC.map((a) => point(a, H + dy, deep * 1.12, inset))); shades.push(sh); }
    const edge = rows[rows.length - 1];
    const back = AC.map((a) => { const ss = s + a * half * 0.8 + 0, p = t.pointSD(ss, side * (t.widthAt(ss) + wall(ss, side, H) + 1.2)); return [p.x, H, p.z]; });
    rows.push(edge.map((p, i) => [lerp(p[0], back[i][0], 0.5), H + 0.02, lerp(p[2], back[i][2], 0.5)]), back);
    shades.push(1.1, 0.9);
    add(stone, loft(rows, shades, (r, c) => [0.45, 0.66, 0.86, 1.02, 1.14, 1.14, 1.02, 0.86, 0.66, 0.45][c]), s);

    // snow: a deep pillow filling the top, bulging a little past the lip
    const T = 0.45 + rand() * 0.55;
    const cross = (i) => {
      const e = edge[i], k = back[i], end = Math.sin(clamp((i + 0.35) / (AC.length - 0.3), 0, 1) * Math.PI) ** 0.35;
      const out = [e[0] - k[0], e[2] - k[2]], len = Math.hypot(out[0], out[1]) || 1, ox = out[0] / len, oz = out[1] / len;
      const at = (u, h, push = 0) => [lerp(k[0], e[0], u) + ox * push, H + h, lerp(k[2], e[2], u) + oz * push];
      const wob = 0.82 + 0.36 * clamp(0.5 + n(s + i * 0.9, side * 3), 0, 1), th = T * end * wob;
      const drip = 0.1 + 0.34 * clamp(0.4 + nb(s * 1.7 + i * 1.3, rise), 0, 1);
      return [at(0, th * 0.9), at(0.45, th * 1.12), at(0.85, th), at(1, th * 0.68, 0.14 * end), at(1, th * 0.24, 0.28 * end), at(1, -drip * 0.4 * end, 0.22 * end), at(1, -drip * end, 0.07), at(0.9, -0.05)];
    };
    add(white, loft(AC.map((_, i) => cross(i))), s);
    if (rand() < 0.5) { const e = edge[3 + (rand() * 4 | 0)]; icicleSpots.push([e[0], H - 0.28, e[2]]); }
    if (tree) {
      const i = 2 + (rand() * 6 | 0), e = edge[i], k = back[i];
      perches.push({ s, x: lerp(k[0], e[0], 0.62), y: H + T * 0.55, z: lerp(k[2], e[2], 0.62), size: 0.32 + rand() * 0.22 });
    }
  };

  for (const side of [-1, 1]) {
    for (let s = -50; s < t.L - 20; s += 5 + rand() * 5.5) {
      if (Math.abs(s - ROAD.s) < ROAD.half + 9 || (s > TUNNEL.s0 - 12 && s < TUNNEL.s1 + 12) || (t.cliff && s > t.cliff.s - 16 && s < t.cliff.s + 34) || (side === FALLS.side && s > FALLS.s0 - 12 && s < FALLS.s1 + 12)) continue;
      const top = topAt(s), floor = floorAt(s);
      const pick = rand(), tier = TIERS[pick < 0.28 ? 0 : pick < 0.65 ? 1 : pick < 0.88 ? 2 : 3];
      let rise = lerp(tier[0], tier[1], rand());
      if (floor + rise > top - 1.5) rise = Math.max(2.2, (top - floor) * (0.35 + rand() * 0.35));
      const half = 1.9 + rand() * 2.4, hang = rise > 6 && rand() < 0.55 ? 4 + rand() * 5 : 0;
      pillar(s, side, half, rise, 1.7 + rand() * 1.5, hang, rise < 13 && rand() < 0.5);
      // a shorter partner at its side, stepping the ledges up and down
      if (rand() < 0.45) pillar(s + half * 0.9, side, 1.1 + rand() * 1.2, Math.max(1.8, rise * (0.45 + rand() * 0.3)), 1.8 + rand() * 1.4, 0, false);
    }
    // the cornice along the rim
    const DS = 1.4;
    let snow = [], at0 = 0;
    const flush = (keep) => { if (snow.length > 1) add(white, loft(snow), at0); snow = keep ? [snow[snow.length - 1]] : []; };
    for (let s = -58; s <= t.L - 14; s += DS) {
      // none where the rim plunges with the cliff: snow would not stay there
      if (t.cliff && s > t.cliff.s - 14 && s < t.cliff.s + 36) { flush(false); continue; }
      const top = topAt(s), y = top + 0.25, W = t.widthAt(s), face = offsetAt(s, side, top, floorAt(s), 1).off;
      const fine = nb(s / 1.3, side * 4.1), T = 0.85 + 0.7 * clamp(0.5 + n(s / 3.1 + side, 6.4), 0, 1) + fine * 0.1;
      const lip = face - 0.6 - fine * 0.2, back = face + 0.6, hang = 0.15 + 0.35 * clamp(fine + 0.4, 0, 1);
      const at = (off, h) => { const p = t.pointSD(s, side * (W + off)); return [p.x, h, p.z]; };
      if (!snow.length) at0 = s;
      snow.push([at(back, y + T * 0.9), at(lip + 0.45, y + T * 1.05), at(lip + 0.1, y + T), at(lip - 0.12, y + T * 0.7), at(lip - 0.26, y + T * 0.3), at(lip - 0.2, y - hang * 0.4), at(lip, y - hang), at(lip + 0.2, y)]);
      if (snow.length > 32) flush(true);
    }
    flush(false);
  }
  for (const [from, mat, cast] of [[stone, rockMat, true], [white, snowMat, false]]) for (const list of from.values()) {
    const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = cast; m.receiveShadow = true; group.add(m); list.forEach((g) => g.dispose());
  }
}

// a cap of settled snow that fits a boulder: the boulder's own surface, swollen where it faces up
export function snowCapGeometry(rockGeo, seed, detail = 4) {
  const rand = mulberry32(seed + 90);
  const src = rockGeo.attributes.position;
  const dirs = new THREE.IcosahedronGeometry(1, detail);
  dirs.deleteAttribute('uv'); dirs.deleteAttribute('normal');
  const g = mergeVertices(dirs); dirs.dispose();
  const p = g.attributes.position, v = new THREE.Vector3(), q = new THREE.Vector3();
  // how far the rock reaches in a direction: the furthest of its vertices lying nearest that way
  const pts = [];
  for (let i = 0; i < src.count; i++) { const w = new THREE.Vector3().fromBufferAttribute(src, i); pts.push([w.clone().normalize(), w.length()]); }
  const ph = rand() * 9;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let best = -2, r = 1;
    for (const [d, len] of pts) { const c = d.dot(v); if (c > best) { best = c; r = len; } }
    const wobble = Math.sin(v.x * 5 + ph) * Math.sin(v.z * 4.3 + ph * 2) * 0.12;
    const on = smoothstep(0.3, 0.72, v.y + wobble);
    q.copy(v).multiplyScalar(r * lerp(0.86, 1.05, smoothstep(0.22, 0.5, v.y + wobble)));
    q.y += on * (0.14 + wobble * 0.55);
    p.setXYZ(i, q.x, q.y, q.z);
  }
  g.computeVertexNormals();
  return g;
}

// put a cap on every boulder under `root` (meshes whose geometry says it is one)
export function capBoulders(root, snowMat) {
  const caps = new Map(), found = [];
  root.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry.userData.boulder && !o.userData.bare) found.push(o); });
  for (const o of found) {
    const key = o.geometry.userData.boulder;
    if (!caps.has(key)) caps.set(key, snowCapGeometry(o.geometry, key));
    const m = new THREE.Mesh(caps.get(key), snowMat);
    m.position.copy(o.position); m.scale.copy(o.scale); m.rotation.copy(o.rotation); m.receiveShadow = true;
    o.parent.add(m);
  }
}

// snow lying along the top of a rock arch: a flattened tube riding on its back
export function archSnow(curve, radius, snowMat) {
  const rows = [], N = 48;
  for (let i = 0; i <= N; i++) {
    const u = i / N, c = curve.getPointAt(u), tan = curve.getTangentAt(u);
    const across = new THREE.Vector3(-tan.z, 0, tan.x).normalize();
    const end = Math.pow(Math.sin(clamp(u, 0.04, 0.96) * Math.PI), 0.35), wob = 0.85 + 0.3 * Math.sin(u * 37) * Math.sin(u * 13 + 1);
    rows.push([[-1, 0.5], [-0.8, 0.98], [-0.35, 1.3], [0.35, 1.32], [0.8, 0.98], [1, 0.5]].map(([a, h]) => [
      c.x + across.x * a * radius * 0.95 * end, c.y + radius * lerp(0.55, h, end * wob), c.z + across.z * a * radius * 0.95 * end,
    ]));
  }
  const m = new THREE.Mesh(loft(rows), snowMat);
  m.receiveShadow = true;
  return m;
}

