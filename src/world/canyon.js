// Everything that makes Wraith Canyon: overhanging rock walls, the trees and boulders on the floor,
// log piles, the stream, the cliff face, the frozen pond, light shafts and low mist.
import * as THREE from 'three';
import { mulberry32, clamp, smoothstep, lerp, ridged } from '../util/math.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { boughTexture, treeGeometry, treeLowGeometry, thinned } from './props.js';
import { MIST } from './atmosphere.js';
import { GROVES, BOULDERS, POND, FALLS, ROAD, fallsOff, lane, TUNNEL, ADDED, CHECKPOINTS } from './canyonLayout.js';
import { buildRoad } from './road.js';
import { buildTunnel } from './tunnel.js';
import { buildFalls } from './waterfall.js';
import { snowMaterial, buildPillars, capBoulders, snowCapGeometry, archSnow } from './ledges.js';

const canvas = (w, h, draw, repeat = true) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
};

// value noise kept in a texture: one fetch where computing it costs four hashes, and the mipmaps
// stop it sparkling in the distance
function noiseTexture() {
  const N = 256, rand = mulberry32(2024), data = new Uint8Array(N * N);
  for (let i = 0; i < data.length; i++) data[i] = (rand() * 256) | 0;
  const t = new THREE.DataTexture(data, N, N, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return t;
}

// painterly layered rock with snow lying on whatever faces up
function rockMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.7 });
  m.userData.day = { value: 1 };
  const noise = noiseTexture();
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uDay = m.userData.day;
    sh.uniforms.uNoise = { value: noise };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRP; varying vec3 vRN;')
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec4 wp = vec4(transformed, 1.0); vec3 on = objectNormal;
  #ifdef USE_INSTANCING
    wp = instanceMatrix * wp; on = mat3(instanceMatrix) * on;
  #endif
  vRP = (modelMatrix * wp).xyz; vRN = normalize(mat3(modelMatrix) * on); }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform float uDay; uniform sampler2D uNoise;
varying vec3 vRP; varying vec3 vRN;
float rh(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float rn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return texture2D(uNoise, (i + f + 0.5) / 256.0).r; }
float rf(vec2 p){ return 0.54 * rn(p) + 0.27 * rn(p * 2.13 + vec2(11.3, 5.1)) + 0.13 * rn(p * 4.54 + vec2(35.4, 16.0)) + 0.03; }
vec2 ruv(){ vec3 n = abs(vRN); return n.y > 0.75 ? vRP.xz : (n.x > n.z ? vRP.zy : vRP.xy); }
float gSnow = 0.0, gH = 0.0;
vec3 rbump(vec3 sp, vec3 sn, vec2 dh, float fd){ vec3 sx=dFdx(sp), sy=dFdy(sp), a=cross(sy,sn), b=cross(sn,sx); float det=dot(sx,a)*fd; return normalize(abs(det)*sn - sign(det)*(dh.x*a+dh.y*b)); }
`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
// sunlight bouncing between the walls: shaded rock glows warm, most where a face looks down or across
totalEmissiveRadiance += diffuseColor.rgb * mix(vec3(0.085, 0.056, 0.064), vec3(0.036, 0.027, 0.040), smoothstep(-0.3, 0.7, vRN.y * (gl_FrontFacing ? 1.0 : -1.0))) * (1.0 - gSnow) * uDay;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 uv = ruv();
  float along = vRP.x + vRP.z;
  float big = rn(uv * 0.07);
  // big soft patches of dusty red, rose brown and plum
  vec3 rock = mix(vec3(0.200, 0.108, 0.092), vec3(0.335, 0.178, 0.132), smoothstep(0.25, 0.75, rf(vec2(along * 0.06, vRP.y * 0.045))));
  rock = mix(rock, vec3(0.135, 0.088, 0.100), smoothstep(0.52, 0.82, rn(uv * 0.09 + 5.0)) * 0.8);
  rock = mix(rock, vec3(0.42, 0.255, 0.180), smoothstep(0.6, 0.9, rn(vec2(along * 0.13, vRP.y * 0.05) + 9.0)) * 0.55);
  rock = mix(rock, vec3(0.39, 0.270, 0.250), smoothstep(0.55, 0.85, rf(vec2(along * 0.16, vRP.y * 0.12) + 21.0)) * 0.6);
  // brush strokes running down the face
  rock *= 0.66 + 0.68 * rf(vec2(along * 0.55, vRP.y * 0.07));
  float streak = smoothstep(0.58, 0.86, rn(vec2(along * 1.5, vRP.y * 0.09))) * smoothstep(0.4, 0.7, rn(uv * 0.13 + 4.0));
  rock *= 1.0 - 0.3 * streak;
  // a few level cracks, wandering, each lit along its lower lip
  float bed = vRP.y * 0.31 + rn(vec2(along * 0.09, vRP.y * 0.1)) * 2.4 + rn(vec2(along * 0.45, vRP.y * 0.3)) * 0.35;
  float bf = fract(bed), here = smoothstep(0.42, 0.62, rn(vec2(along * 0.16, floor(bed) * 3.7)));
  // thinner than a pixel a line breaks into dashes: widen it to the pixel and fade it by as much
  float bw = fwidth(bed);
  float crack = (1.0 - smoothstep(0.008, max(0.045, bw * 2.0), bf)) * here * clamp(0.045 / (bw * 2.0 + 0.001), 0.0, 1.0);
  rock *= 1.0 - 0.36 * crack;
  rock += vec3(0.075, 0.047, 0.036) * smoothstep(0.88, 0.99, bf) * here;
  // and fewer upright ones
  float split = 1.0 - smoothstep(0.0, 0.022, abs(rn(vec2(along * 0.42, vRP.y * 0.06) + big) - 0.5));
  split *= smoothstep(0.5, 0.7, rn(uv * 0.17 + 13.0));
  rock *= 1.0 - 0.42 * split;
  rock *= 0.94 + 0.12 * rn(uv * 2.6);
  float up = vRN.y * (gl_FrontFacing ? 1.0 : -1.0);
  float nz = rf(uv * 0.45);
  gSnow = smoothstep(0.52, 0.72, up + (nz - 0.5) * 0.4);
  // a dusting caught along the level cracks
  float dust = max(0.1, bw * 2.5);
  gSnow = max(gSnow, (1.0 - smoothstep(0.0, dust, 1.0 - bf)) * here * smoothstep(0.5, 0.75, rn(uv * 0.35)) * 0.65 * clamp(0.1 / dust, 0.0, 1.0));
  diffuseColor.rgb = mix(rock * diffuseColor.rgb, vec3(0.9, 0.94, 1.0), gSnow);
  gH = (nz * 0.75 + rn(uv * 2.1) * 0.05 - crack * 0.14 - split * 0.1) * (1.0 - gSnow) + rn(uv * 1.4) * 0.05 * gSnow;
}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, 0.7, gSnow);')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
normal = rbump(-vViewPosition, normal, vec2(dFdx(gH), dFdy(gH)), faceDirection);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{ // light bouncing between the snow floor and the walls: warm low down, cool higher up
  reflectedLight.indirectDiffuse += diffuseColor.rgb * mix(vec3(0.14, 0.09, 0.15), vec3(0.10, 0.13, 0.22), gSnow) * uDay;
}`);
  };
  m.customProgramCacheKey = () => 'canyon-rock-v14';
  return m;
}

// a regular grid of points turned into a mesh, coloured by a per-point shade
function sheet(points, shade, cols, flip = false) {
  const rows = points.length / 3 / cols, idx = [];
  for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) {
    const a = r * cols + c, b = a + 1, d = a + cols, e = d + 1;
    if (flip) idx.push(a, b, d, b, e, d); else idx.push(a, d, b, b, d, e);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const col = new Float32Array(shade.length * 3);
  shade.forEach((v, i) => { col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v; });
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return chisel(g, 0.22);
}

// blend each corner's smooth normal toward its face normal: crisp chipped facets without hard tiling
function chisel(indexed, amount) {
  const g = indexed.toNonIndexed(); indexed.dispose();
  const smooth = g.attributes.normal.array.slice();
  g.computeVertexNormals();                       // now one normal per face
  const n = g.attributes.normal.array;
  for (let i = 0; i < n.length; i += 3) {
    const x = lerp(smooth[i], n[i], amount), y = lerp(smooth[i + 1], n[i + 1], amount), z = lerp(smooth[i + 2], n[i + 2], amount), l = Math.hypot(x, y, z) || 1;
    n[i] = x / l; n[i + 1] = y / l; n[i + 2] = z / l;
  }
  return g;
}

function walls(t, group, mat, snowMat, icicleSpots, perches) {
  const n = t.noise, nb = t.noiseB;
  const V = 30, DS = 0.9, CHUNK = 62;
  const offsetAt = (s, side, y, floor, v) => {
    const q = side * 37;
    // broad rounded columns standing side by side, with deep creases between them
    const u = s / 5.4 + n(s / 19 + q, 3.1) * 1.5 + n(y / 11 + q, s / 29) * 0.28;
    const iu = Math.floor(u), fu = u - iu, k = 2 * fu - 1;
    const bulge = Math.sqrt(Math.max(0, 1 - k * k * k * k));
    const set = lerp(n(iu * 7.31 + q, 0.37), n((iu + 1) * 7.31 + q, 0.37), smoothstep(0.82, 1, fu));    // how far each column stands out
    const rib = ridged(nb, s / 17 + q, y / 70, 2);
    // a few level beds where the whole face steps back
    const bed = y / 7.4 + n(s / 31 + q, 8.8) * 0.8, led = bed - Math.floor(bed);
    const shelf = smoothstep(0, 0.86, led) - smoothstep(0.86, 1, led);
    const joint = Math.pow(1 - bulge, 1.6);
    const out = 2.9 - bulge * 1.3 + set * 1.1 + (rib - 0.45) * 1.2 - shelf * 0.55 + n(s / 4.5, y / 4 + q) * 0.12;
    const W = t.widthAt(s), h = y - floor;
    let over = clamp(1.5 + 2.6 * n(s / 31 + q, 4.4) + Math.max(0, 7 - W) * 0.4, 0.2, 4.4);
    over = over * smoothstep(3.8, 11.5, h) * (1 - 0.45 * smoothstep(0.8, 1, v));
    const o = Math.max(0.2 - smoothstep(4, 8, h) * 3, out) - over;
    let off = Math.max(o, 0.7 - W);
    // plain upright faces beside the road's tunnel mouths
    const road = 1 - smoothstep(ROAD.half + 2, ROAD.half + 10, Math.abs(s - ROAD.s));
    off = lerp(off, 1.45 + n(s / 3, y / 3) * 0.2, road); over *= 1 - road;
    // and beside the triple tunnel's great plug of rock
    const bore = smoothstep(TUNNEL.s0 - 12, TUNNEL.s0 - 3, s) * (1 - smoothstep(TUNNEL.s1 + 3, TUNNEL.s1 + 12, s));
    off = lerp(off, 1.45 + n(s / 3, y / 3) * 0.2, bore); over *= 1 - bore;
    // and clean ledges where the waterfall comes down
    if (side === FALLS.side) {
      const f = smoothstep(FALLS.s0 - 9, FALLS.s0 - 1, s) * (1 - smoothstep(FALLS.s1 + 1, FALLS.s1 + 9, s));
      off = lerp(off, fallsOff(h) + n(s / 2.1, y / 2.6) * 0.28, f); over *= 1 - f;
    }
    return { off, over, out, joint };
  };
  const floorAt = (s) => t.yc(s) + t.stepAt(s) - (t.stream && s > t.stream.s0 - 1 && s < t.stream.s1 + 1 ? t.stream.depth : 0);
  // past the cliff the rim comes down with the floor, over a short run so it reads as an outcrop
  const topAt = (s) => t.yc(s) - (t.cliff ? t.cliff.h * smoothstep(t.cliff.s, t.cliff.s + 24, s) : 0) + Math.max(0.6, t.rimAt(s));
  for (const side of [-1, 1]) {
    let pts = [], shade = [], rows = 0;
    const flush = () => {
      if (rows > 1) { const m = new THREE.Mesh(sheet(pts, shade, V + 4, side < 0), mat); m.castShadow = true; m.receiveShadow = true; group.add(m); }
      pts = pts.slice(-(V + 4) * 3); shade = shade.slice(-(V + 4)); rows = Math.min(rows, 1);
    };
    for (let s = -58, i = 0; s <= t.L - 14; s += DS, i++) {
      const W = t.widthAt(s), floor = floorAt(s), top = topAt(s);
      const base = Math.min(floor, t.cliff ? t.yc(s) - t.cliff.h * smoothstep(t.cliff.s - 34, t.cliff.s, s) : floor) - 1.6;
      let last = 0;
      for (let k = 0; k <= V; k++) {
        const v = k / V, y = lerp(base, top, v);
        const f = offsetAt(s, side, y, floor, v);
        const p = t.pointSD(s, side * (W + f.off)); pts.push(p.x, y, p.z);
        // darker in the recesses and down in the depths, brighter toward the rim
        shade.push(clamp(0.7 + 0.42 * smoothstep(0, 0.9, v) - (f.out - 2.4) * 0.12, 0.55, 1.15) * (1 - 0.48 * f.joint));
        last = f.off;
        if (i % 3 === 0 && f.over > 2.6 && k % 4 === 2 && y - floor > 7 && y - floor < 15 && n(s * 1.7, k * 2.3 + side) > 0.42 && offsetAt(s, side, y - 1.6, floor, v - 0.05).off > f.off + 0.25) icicleSpots.push([p.x, y, p.z]);
      }
      // snow cornice, then back to meet the plateau
      for (const [off, dy] of [[last + 0.2, 1.1], [Math.max(7, last + 2), 1.5], [15.5, -1.2]]) {
        const p = t.pointSD(s, side * (W + off)); pts.push(p.x, top + dy * smoothstep(0.05, 0.5, t.openness(s)), p.z); shade.push(1.05);
      }
      rows++;
      if (rows > CHUNK) flush();
    }
    flush();
  }
  buildPillars(t, group, mat, snowMat, { offsetAt, floorAt, topAt }, icicleSpots, perches);
}

// faceted boulder: a lumpy sphere with flat faces sliced off it
function boulderGeometry(seed, detail = 4) {
  const rand = mulberry32(seed);
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  const cuts = Array.from({ length: 22 }, () => [new THREE.Vector3(rand() - 0.5, rand() - 0.4, rand() - 0.5).normalize(), 0.72 + rand() * 0.24]);
  const ph = rand() * 9;
  for (let k = 0; k < p.count; k++) {
    v.fromBufferAttribute(p, k).normalize().multiplyScalar(1.08);
    for (const [n, d] of cuts) { const e = v.dot(n) - d; if (e > 0) v.addScaledVector(n, -e); }
    // weathered beds: grooves cut round the stone, and lumps so no side is a clean slab
    const bed = v.y * 3.4 + ph + Math.sin(v.x * 3.1 + ph) * 0.45, groove = Math.pow(Math.abs(Math.sin(bed * Math.PI * 0.5)), 0.35);
    const lump = Math.sin(v.x * 6.1 + ph) * Math.sin(v.y * 5.3 + 2 * ph) * Math.sin(v.z * 5.7 + 3 * ph);
    const f = 0.95 + 0.05 * groove + lump * 0.07;
    p.setXYZ(k, v.x * f, v.y * 0.86, v.z * f);
  }
  const col = new Float32Array(p.count * 3).fill(0.98);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  { const flat = g.attributes.normal; for (let k = 0; k < p.count; k++) { v.fromBufferAttribute(p, k).normalize(); const x = lerp(flat.getX(k), v.x, 0.35), y = lerp(flat.getY(k), v.y, 0.35), z = lerp(flat.getZ(k), v.z, 0.35), len = Math.hypot(x, y, z) || 1; flat.setXYZ(k, x / len, y / len, z / len); } }     // bevelled, not knife-edged
  g.userData.boulder = seed + 1 + detail * 100;
  return g;
}

function rocks(t, group, props, mat, snowMat, rand) {
  const added = mulberry32(t.def.seed + 91), main = rand;
  const geos = [1, 2, 3].map((i) => boulderGeometry(i));
  const add = (s, d, r, geo, y = null, hit = true) => {
    const p = t.pointSD(s, d), m = new THREE.Mesh(geo, mat);
    m.position.set(p.x, (y ?? t.baseHeightAt(p.x, p.z)) + r * 0.45, p.z); m.scale.setScalar(r); m.rotation.set(rand() * 0.3, rand() * 6.3, rand() * 0.3);
    m.castShadow = m.receiveShadow = true; group.add(m);
    if (hit) props.colliderAt(p.x, p.z, r * 0.92);
    return m;
  };
  // the big ones in the middle of the floor, with a little rubble at their feet
  BOULDERS.forEach((b, i) => {
    rand = b.s > ADDED ? added : main;
    add(b.s, b.d, b.r, geos[i % 3]);
    for (let k = 0; k < 4; k++) add(b.s + b.r * 0.9 + rand() * 1.2, b.d + (rand() - 0.5) * b.r, 0.3 + rand() * 0.45, geos[(i + k) % 3], null, false);
  });
  rand = main;
  // rubble fallen along the foot of the walls
  const lists = [[], [], []], m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), sc = new THREE.Vector3();
  for (let s = -20; s < t.L - 60; s += 2.3) for (const side of [-1, 1]) {
    rand = s < ADDED ? main : added;
    if (s > TUNNEL.s0 - 6 && s < TUNNEL.s1 + 6) continue;
    if (rand() > 0.55 || (t.stream && s > t.stream.s0 - 3 && s < t.stream.s1 + 3) || Math.abs(s - t.cliff.s) < 6) continue;
    const r = 0.25 + Math.pow(rand(), 3) * 1.7;
    const p = t.pointSD(s + rand() * 2, side * (t.widthAt(s) + 0.35 + rand() * 0.5));
    pos.set(p.x, t.heightAt(p.x, p.z) + r * 0.1, p.z); q.setFromEuler(e.set(rand() * 0.3, rand() * 6.3, rand() * 0.3)); sc.set(r, r * (0.7 + rand() * 0.8), r);
    lists[Math.floor(rand() * 3)].push(m.compose(pos, q, sc).clone());
  }
  const low = [1, 2, 3].map((i) => boulderGeometry(i, 2)), lowCaps = low.map((g, i) => snowCapGeometry(g, i + 1, 2));
  lists.forEach((list, i) => {
    const stretches = new Map();
    for (const mm of list) { const key = `${Math.floor(mm.elements[12] / 90)}:${Math.floor(mm.elements[14] / 90)}`; if (!stretches.has(key)) stretches.set(key, []); stretches.get(key).push(mm); }
    for (const some of stretches.values()) for (const [geo, material] of [[low[i], mat], [lowCaps[i], snowMat]]) {
      const im = new THREE.InstancedMesh(geo, material, some.length); some.forEach((mm, k) => im.setMatrixAt(k, mm));
      im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
    }
  });
  rand = main;
  // the stream's own rocks, and dark ones lining both banks so the channel shows from up the run
  const w = t.stream;
  for (const [s, from] of [[w.s0 - 0.5, 0.72], [w.s1 + 0.9, 0.4]]) for (const side of [-1, 1]) {
    const W = t.widthAt(s);
    for (let a = W * from; a < W + 0.4; a += 0.75) { const p = t.pointSD(s, side * a); add(s + rand() * 0.5, side * a, 0.4 + rand() * 0.45 + (a / W) * 0.35, geos[Math.floor(rand() * 3)], t.baseHeightAt(p.x, p.z) - 0.55, false); }
  }
  for (let i = 0; i < 16; i++) {
    const s = w.s0 + 1 + rand() * (w.s1 - w.s0 - 2), d = (rand() - 0.5) * 2 * t.widthAt(s), p = t.pointSD(s, d);
    add(s, d, 0.35 + rand() * 0.75, geos[i % 3], t.baseHeightAt(p.x, p.z) - w.depth + 0.2, false);
  }
}

// a natural rock arch and a sagging rope bridge high overhead
function spans(t, group, mat, snowMat, rand) {
  for (const [s, hy, thick] of [[392, 15, 1.9], [752, 13, 2.3]]) {
    const W = t.widthAt(s) + 3.5, y = t.yc(s);
    const pts = Array.from({ length: 9 }, (_, i) => { const u = i / 8, p = t.pointSD(s + Math.sin(u * 7) * 1.4, lerp(-W, W, u)); return new THREE.Vector3(p.x, y + hy + Math.sin(u * Math.PI) * 4.2 - 1, p.z); });
    const curve = new THREE.CatmullRomCurve3(pts);
    group.add(archSnow(curve, thick, snowMat));
    const g = new THREE.TubeGeometry(curve, 40, thick, 9), p = g.attributes.position, nr = g.attributes.normal;
    for (let k = 0; k < p.count; k++) {
      const j = t.noise(p.getX(k) * 0.55, p.getY(k) * 0.55 + p.getZ(k) * 0.4) * 0.8 + t.noiseB(p.getX(k) * 1.7, p.getZ(k) * 1.7 + p.getY(k)) * 0.25;
      p.setXYZ(k, p.getX(k) + nr.getX(k) * j, p.getY(k) + nr.getY(k) * j, p.getZ(k) + nr.getZ(k) * j);
    }
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count * 3).fill(1), 3));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; group.add(m);
  }
  const wood = new THREE.MeshStandardMaterial({ color: 0x6b4528, roughness: 0.9 }), rope = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 1 });
  for (const s of [265, 1058]) {
    const W = t.widthAt(s) + 2.5, y = t.yc(s) + 17, th = t.thetaAt(s);
    const at = (u, up) => { const p = t.pointSD(s, lerp(-W, W, u)); return new THREE.Vector3(p.x, y - Math.sin(u * Math.PI) * 2.2 + up, p.z); };
    for (let i = 0; i <= 30; i++) {
      if (i % 11 === 7) continue;                       // a missing plank or two
      const m = new THREE.Mesh(new THREE.BoxGeometry(W * 2 / 34, 0.12, 1.7), wood);
      m.position.copy(at(i / 30, 0)); m.rotation.y = th; m.rotation.z = (rand() - 0.5) * 0.14; m.castShadow = true; group.add(m);
    }
    for (const up of [0.05, 1.15]) for (const z of [-0.85, 0.85]) {
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: 11 }, (_, i) => { const v = at(i / 10, up); v.x += Math.sin(th) * z; v.z += Math.cos(th) * z; return v; }));
      group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 30, 0.05, 5), rope));
    }
  }
}

function icicles(group, spots, rand) {
  const g = new THREE.ConeGeometry(0.16, 1, 6, 1, true); g.rotateX(Math.PI); g.translate(0, -0.5, 0);
  const mat = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x2a5a80, emissiveIntensity: 0.35, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.82, envMapIntensity: 1.6 });
  const list = spots.slice(0, 900), im = new THREE.InstancedMesh(g, mat, list.length * 4);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  let c = 0;
  for (const [x, y, z] of list) for (let k = 0; k < 4; k++) {
    const l = 0.5 + rand() * rand() * 2.8;
    p.set(x + (rand() - 0.5) * 0.4, y + 0.1, z + (rand() - 0.5) * 0.4);
    im.setMatrixAt(c++, m.compose(p, q, sc.set(0.35 + l * 0.18, l, 0.35 + l * 0.18)));
  }
  im.computeBoundingSphere(); group.add(im);
}

// snow-laden spruces down on the floor to weave through, plus a few hugging the walls
function floorTrees(t, group, props, rand, perches) {
  const spots = [];
  const blocked = (s, d) => BOULDERS.some((b) => Math.abs(s - b.s) < b.r + 3) || t.kickers.some((k) => s > k.s0 - k.len - 14 && s < k.s0 + 28) || t.pads.some((p) => s > p.s0 - 5 && s < p.s0 + p.len + 5 && Math.abs(d - p.d) < 3) || (s > t.stream.s0 - 25 && s < t.stream.s1 + 15) || (s > t.cliff.s - 40 && s < t.cliff.s + 80);
  const grove = ([a, b], rand) => { for (let s = a; s < b; s += 3.1) {
    const W = t.widthAt(s);
    for (let d = -W + 0.9; d < W - 0.8; d += 3) {
      const ss = s + (rand() - 0.5) * 2.4, dd = d + (rand() - 0.5) * 2;
      // the way in is wider, so there is time to pick the line up
      if (Math.abs(dd - lane(ss)) < 2.7 + 5 * (1 - smoothstep(a, a + 30, ss)) || blocked(ss, dd) || rand() < 0.1) continue;
      spots.push([ss, dd, 0.36 + rand() * 0.34]);
    }
  } };
  for (const g of GROVES) if (g[0] < ADDED) grove(g, rand);
  // a fringe of firs round the lake, clear of the falls and of the middle of the ice
  for (let s = POND[0] + 2; s < POND[1]; s += 3.4) for (const side of [-1, 1]) {
    if (side === FALLS.side && s > FALLS.s0 - 16 && s < FALLS.s1 + 14) continue;
    const W = t.widthAt(s);
    if (W < 13 || rand() < 0.28) continue;
    spots.push([s + (rand() - 0.5) * 2, side * (W - 0.9 - rand() * 4.5), 0.34 + rand() * 0.5]);
  }
  const added = mulberry32(t.def.seed + 95), main = rand;
  for (const g of GROVES) if (g[0] >= ADDED) grove(g, added);
  for (let s = 30; s < t.L - 100; s += 6.5) {
    rand = s < 1550 ? main : added;
    if (Math.abs(s - ROAD.s) < ROAD.half + 14 || (s > TUNNEL.s0 - 14 && s < TUNNEL.s1 + 14)) continue;
    if (rand() > 0.42 || t.widthAt(s) < 6.5 || POND[0] - 4 < s && s < POND[1] + 4) continue;
    const side = rand() < 0.5 ? -1 : 1, d = side * (t.widthAt(s) - 0.8);
    if (!blocked(s, d)) spots.push([s, d, 0.26 + rand() * 0.4]);
  }
  rand = main;
  // woods along the low rim below the cliff and round the lake, seen from the top of the leap
  for (let i = 0; i < 520; i++) {
    const s = t.cliff.s + 8 + rand() * 195, side = rand() < 0.5 ? -1 : 1;
    if (side === FALLS.side && s > FALLS.s0 - 8 && s < FALLS.s1 + 8) continue;
    const off = 7.5 + rand() * rand() * 30;
    spots.push([s, side * (t.widthAt(s) + off), 0.4 + rand() * 0.55, true]);
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: boughTexture(), alphaTest: 0.4, side: THREE.DoubleSide, emissive: 0x0a1a18 });
  const geos = [[1, 1, 1], [1.1, 1.08, 1], [0.9, 0.97, 1.05]].map((h, i) => treeGeometry(mulberry32(i + 11), h));
  const low = treeLowGeometry([0.075, 0.133, 0.123]), shadowMat = new THREE.MeshStandardMaterial({ vertexColors: true });
  // grouped by stretch of canyon, so trees round the bend are not drawn
  const buckets = new Map();
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  let seen = 0;
  for (const [s, d, size, rim] of spots) {
    const pt = t.pointSD(s, d), ground = t.baseHeightAt(pt.x, pt.z);
    const y = rim ? Math.max(ground, t.yc(s) + t.stepAt(s) + t.rimAt(s) - 0.6) : ground;
    p.set(pt.x, y - 0.35, pt.z); q.setFromAxisAngle(up, rand() * 6.28); sc.set(size, size, size);
    const key = `${Math.floor(s / 90)}:${Math.floor(rand() * 3)}`;
    if (thinned(seen++)) continue;
    // the way into the first grove, just past checkpoint 1, is opened out: firs crowding the line come out
    if (!rim && s > CHECKPOINTS[0] && s < CHECKPOINTS[0] + 75 && Math.abs(d - lane(s)) < 4.2) continue;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(m.compose(p, q, sc).clone());
    if (!rim) props.colliderAt(pt.x, pt.z, 0.45 * size + 0.12);
  }
  // the ones rooted on the ledges high up the walls
  perches.forEach((e, i) => {
    if (thinned(seen++)) return;
    p.set(e.x, e.y, e.z); q.setFromAxisAngle(up, i * 2.4); sc.set(e.size, e.size, e.size);
    const key = `${Math.floor(e.s / 90)}:${i % 3}`;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(m.compose(p, q, sc).clone());
  });
  for (const [key, list] of buckets) {
    const im = new THREE.InstancedMesh(geos[+key.split(':')[1]], mat, list.length); list.forEach((mm, i) => im.setMatrixAt(i, mm));
    im.castShadow = im.receiveShadow = true; im.computeBoundingSphere(); group.add(im);
    im.userData.fir = { full: im.geometry, fullMat: mat, low, lowMat: shadowMat }; im.userData.range = 520;
    props.proxies.push({ mesh: im, geometry: low, material: shadowMat });
  }
}

// felled trunks stacked into each jump, drifted over with snow
function logPiles(t, group, props, rand) {
  const main = rand, added = mulberry32(t.def.seed + 93);
  const bark = canvas(256, 128, (x, w, h) => {
    x.fillStyle = '#5a3a22'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 420; i++) { const y = rand() * h, px = rand() * w; x.strokeStyle = rand() < 0.5 ? '#2e1c10' : '#8a613c'; x.lineWidth = 1 + rand() * 3; x.beginPath(); x.moveTo(px, y); x.lineTo(px + (rand() - 0.5) * 5, y + 8 + rand() * 30); x.stroke(); }
  });
  const rings = canvas(128, 128, (x) => {
    x.fillStyle = '#3d2616'; x.fillRect(0, 0, 128, 128);
    x.fillStyle = '#d9a766'; x.beginPath(); x.arc(64, 64, 55, 0, 7); x.fill();
    x.strokeStyle = '#8f6034'; x.lineWidth = 2.5; for (let r = 8; r < 54; r += 7) { x.beginPath(); x.arc(64 + r * 0.05, 64, r, 0, 7); x.stroke(); }
    x.lineWidth = 2; for (let i = 0; i < 4; i++) { const a = rand() * 6.3; x.beginPath(); x.moveTo(64, 64); x.lineTo(64 + Math.cos(a) * 52, 64 + Math.sin(a) * 52); x.stroke(); }
  }, false);
  const side = new THREE.MeshStandardMaterial({ map: bark, roughness: 0.95 }), end = new THREE.MeshStandardMaterial({ map: rings, roughness: 0.85 });
  const snow = new THREE.MeshStandardMaterial({ color: 0xf2f7ff, roughness: 0.75, emissive: 0x16263f });
  const log = (s, d, y, r, len, lengthwise = false, snowy = true) => {
    const p = t.pointSD(s, d), g = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(r * (0.9 + rand() * 0.1), r, len, 14), [side, end, end]);
    trunk.rotation.z = Math.PI / 2; trunk.castShadow = trunk.receiveShadow = true; g.add(trunk);
    const cap = snowy && new THREE.Mesh(new THREE.CylinderGeometry(r * 1.04, r * 1.04, len * (0.72 + rand() * 0.2), 12, 1, true, -0.75, 1.5), snow);
    if (cap) { cap.rotation.z = Math.PI / 2; cap.rotation.x = -Math.PI / 2; cap.position.y = r * 0.1; cap.receiveShadow = true; g.add(cap); }
    g.position.set(p.x, y, p.z); g.rotation.set(0, p.th + (lengthwise ? Math.PI / 2 : 0) + (rand() - 0.5) * 0.09, (rand() - 0.5) * 0.04);
    group.add(g);
  };
  const ground = (s, d) => { const p = t.pointSD(s, d); return t.baseHeightAt(p.x, p.z); };
  for (const k of t.kickers) {
    if (!k.logs) continue;
    rand = k.s0 > ADDED ? added : main;
    const len = k.w * 2 - 0.6;
    // trunks breaking the surface of the ramp, their cut ends poking out of the snow at the sides
    for (const f of [0.3, 0.52, 0.72, 0.9]) { const s = k.s0 - k.len * (1 - f), h = k.h * Math.pow(f, 2.1); log(s, k.d, ground(s, k.d) + h - 0.12, 0.27 + f * 0.08, len + 0.5 + rand() * 0.9); }
    // the stack that holds up the lip, seen from the sides and the landing
    const rows = Math.max(2, Math.floor(k.h / 0.5));
    for (let row = 0; row < rows; row++) {
      for (let i = 0; i < rows - row; i++) {
        const s = k.s0 + 0.15 + (i + row * 0.5) * 0.56, r = 0.28 + rand() * 0.06;
        const under = k.h * (1 - clamp((s - k.s0) / (k.h * 1.1), 0, 1));
        const y = ground(s, k.d) + Math.min(0.22 + row * 0.5, Math.max(0.15, under - 0.1));
        log(s, k.d + (rand() - 0.5) * 0.6, y, r, len + 0.4 + (rand() - 0.5) * 1.1);
      }
    }
    // a woodpile either side of the take-off, cut ends facing up the run, so the jump reads from a distance
    for (const side of [-1, 1]) {
      const d = k.d + side * (k.w + 0.55), s = k.s0 - 1.2, r = 0.36;
      [[-1, 0], [0, 0], [1, 0], [-0.5, 1], [0.5, 1], [0, 2]].forEach(([across, up]) => {
        const dd = d + across * r * 2.02, back = rand() * 0.45;
        log(s + back, dd, ground(s, dd) + r * 0.8 + up * r * 1.72, r * (0.9 + rand() * 0.14), 3 + rand() * 0.7, true, up === 2 || (up === 1 && across < 0) || Math.abs(across) === 1);
      });
      const p = t.pointSD(s, d); props.colliderAt(p.x, p.z, 0.8);
    }
  }
}

// shader for moving water: white foam racing across over deep teal
function waterMaterial(falls) {
  const uniforms = { uTime: { value: 0 }, uFalls: { value: falls ? 1 : 0 }, uLight: { value: new THREE.Color(1, 1, 1) }, fogColor: { value: new THREE.Color() }, fogDensity: { value: 0 }, uMistA: { value: MIST.a }, uMistB: { value: MIST.b }, uMistC: { value: MIST.c } };
  return new THREE.ShaderMaterial({
    uniforms, fog: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `#include <fog_pars_vertex>
varying vec2 vUv; void main(){ vUv = uv; vec4 mvPosition = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mvPosition;
#include <fog_vertex>
}`,
    fragmentShader: `#include <fog_pars_fragment>
uniform float uTime, uFalls; uniform vec3 uLight; varying vec2 vUv;
float h(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float n(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x), mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x), f.y); }
void main(){
  // uv.x runs with the flow in metres, uv.y across it from 0 to 1
  vec2 q = vec2(vUv.x * (uFalls > 0.5 ? 0.45 : 0.36) - uTime * (uFalls > 0.5 ? 5.0 : 1.9), vUv.y * (uFalls > 0.5 ? 6.0 : 11.0));   // streaked along the flow
  float a = n(q + n(q * 1.7 - uTime) * 1.6), b = n(q * 2.9 + vec2(-uTime * 2.0, 3.0));
  float edge = smoothstep(0.24, 0.0, min(vUv.y, 1.0 - vUv.y));
  float foam = smoothstep(0.52, 0.8, a * 0.65 + b * 0.35 + edge * 0.34 + uFalls * 0.12);
  vec3 deep = mix(vec3(0.012, 0.10, 0.16), vec3(0.05, 0.36, 0.43), a);
  vec3 col = mix(deep, vec3(0.9, 0.97, 1.0), foam) * uLight;
  col += vec3(1.0) * pow(b, 14.0) * 2.5 * uLight;
  float alpha = uFalls > 0.5 ? (0.45 + 0.5 * foam) * (1.0 - edge) : 0.9 + 0.1 * foam;
  gl_FragColor = vec4(col, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`,
  });
}

function stream(t, group, water) {
  const w = t.stream, NS = 14, ND = 30;
  const mesh = (rows, cols, at, mat) => {
    const pos = [], uv = [], idx = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const [x, y, z, u, v] = at(r / (rows - 1), c / (cols - 1)); pos.push(x, y, z); uv.push(u, v); }
    for (let r = 0; r < rows - 1; r++) for (let c = 0; c < cols - 1; c++) { const a = r * cols + c; idx.push(a, a + cols, a + 1, a + 1, a + cols, a + cols + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, mat); m.renderOrder = 3; group.add(m); return m;
  };
  const mid = (w.s0 + w.s1) / 2, half = t.widthAt(mid) + 2.5;
  const level = (() => { const p = t.pointSD(mid, 0); return t.baseHeightAt(p.x, p.z) - 1.45; })();
  mesh(NS, ND, (a, b) => { const s = lerp(w.s0 - 0.35, w.s1 + 0.35, a), d = lerp(-half, half, b), p = t.pointSD(s, d); return [p.x, level + Math.sin(b * 31 + a * 9) * 0.05, p.z, d + half, a]; }, water.flat);
  // a fall pouring in off the wall
  const W = t.widthAt(mid);
  mesh(18, 6, (a, b) => {
    const s = mid + (b - 0.5) * (2.2 + a * 1.6), d = -(W + 0.9 - 1.5 * Math.sin(Math.min(1, a * 1.15) * 1.5)), p = t.pointSD(s, d);
    return [p.x, lerp(level + 13, level, a * a * 0.4 + a * 0.6), p.z, a * 13, b];
  }, water.falls);
  return { level, mid };
}

// the sheer rock face under the cliff lip
function cliffFace(t, group, mat) {
  const s = t.cliff.s + 0.35, COLS = 40, ROWS = 40, half = t.widthAt(s) + 2.2;
  const a = t.pointSD(s - 1.2, 0), top = t.baseHeightAt(a.x, a.z) - 1.5;   // well under the lip, so nothing pokes up in front of the view
  const pts = [], shade = [];
  const th = t.thetaAt(s);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const v = r / (ROWS - 1), d = lerp(-half, half, c / (COLS - 1)), p = t.pointSD(s, d);
    const y = lerp(top, top - t.cliff.h - 1.2, v);
    const j = (t.noise(Math.floor(d / 1.7) * 3.1, Math.floor(y / 2.2) * 1.9) * 0.55 + t.noiseB(d / 0.9, y / 1.3) * 0.18 + 0.35) * smoothstep(0, 0.12, v);
    pts.push(p.x + Math.sin(th) * j, y, p.z + Math.cos(th) * j); shade.push(0.95 - v * 0.3);
  }
  const m = new THREE.Mesh(sheet(pts, shade, COLS, true), mat); m.castShadow = m.receiveShadow = true; group.add(m);
  const ice = new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x2a5a80, emissiveIntensity: 0.4, roughness: 0.08, transparent: true, opacity: 0.85 });
  const cone = new THREE.ConeGeometry(0.2, 1, 6, 1, true); cone.rotateX(Math.PI); cone.translate(0, -0.5, 0);
  const rand = mulberry32(91), im = new THREE.InstancedMesh(cone, ice, 90), mx = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sc = new THREE.Vector3();
  for (let i = 0; i < 90; i++) {
    const d = (rand() - 0.5) * 2 * half, p = t.pointSD(s, d), l = 0.4 + rand() * rand() * 3.2;
    pv.set(p.x + Math.sin(th) * 0.85, top - 0.1, p.z + Math.cos(th) * 0.85);
    im.setMatrixAt(i, mx.compose(pv, q, sc.set(0.5 + l * 0.2, l, 0.5 + l * 0.2)));
  }
  group.add(im);
}

function pond(t, group, rand) {
  const tex = canvas(512, 512, (x, w, h) => {
    const wrapped = (draw) => { for (const dx of [-w, 0, w]) for (const dy of [-h, 0, h]) { x.save(); x.translate(dx, dy); draw(); x.restore(); } };
    x.fillStyle = '#8fd0e6'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) { const px = rand() * w, py = rand() * h, r = 20 + rand() * 70, g = x.createRadialGradient(px, py, 2, px, py, r); g.addColorStop(0, rand() < 0.6 ? 'rgba(14,70,105,0.75)' : 'rgba(225,245,255,0.6)'); g.addColorStop(1, 'rgba(14,70,105,0)'); wrapped(() => { x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }); }
    x.strokeStyle = 'rgba(225,245,255,0.38)';
    for (let i = 0; i < 38; i++) { let px = rand() * w, py = rand() * h, a = rand() * 6.3; x.lineWidth = 0.5 + rand() * 1.0; const line = [[px, py]]; for (let k = 0; k < 7; k++) { a += (rand() - 0.5) * 1.1; px += Math.cos(a) * 22; py += Math.sin(a) * 22; line.push([px, py]); } wrapped(() => { x.beginPath(); line.forEach(([qx, qy], k) => (k ? x.lineTo(qx, qy) : x.moveTo(qx, qy))); x.stroke(); }); }
    x.fillStyle = 'rgba(255,255,255,0.7)'; for (let i = 0; i < 900; i++) x.fillRect(rand() * w, rand() * h, 1.5, 1.5);
  });
  const mat = new THREE.MeshStandardMaterial({ map: tex, vertexColors: true, transparent: true, roughness: 0.2, metalness: 0.3, envMapIntensity: 1.2, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const [a, b] = POND, NS = 100, ND = 56, pos = [], uv = [], col = [], idx = [];
  for (let i = 0; i <= NS; i++) {
    const u = i / NS, s = lerp(a - 3, b + 3, u);
    const half = (t.widthAt(s) - 0.5) * Math.pow(Math.sin(clamp(u, 0.015, 0.985) * Math.PI), 0.22) * (0.9 + 0.1 * t.noise(s / 6, 3));
    for (let j = 0; j <= ND; j++) {
      const v = j / ND, d = lerp(-half, half, v), p = t.pointSD(s, d);
      pos.push(p.x, t.heightAt(p.x, p.z) + 0.035, p.z); uv.push(d / 22 + 0.5, s / 22);
      const rim = Math.min(smoothstep(0, 0.17, Math.min(v, 1 - v)), smoothstep(0, 0.07, Math.min(u, 1 - u)));
      col.push(lerp(1.5, 0.72, rim), lerp(1.55, 0.88, rim), lerp(1.6, 1, rim), smoothstep(0, 0.45, rim) * 0.96);
    }
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < ND; j++) { const p = i * (ND + 1) + j; idx.push(p, p + ND + 1, p + 1, p + 1, p + ND + 1, p + ND + 2); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.renderOrder = 1; group.add(m);
}

// slanting sheets of sunlight between the walls, and soft banks of mist lying in the bottom
function atmosphere(t, group, light, rand, water) {
  const L = new THREE.Vector3(Math.sin(light.az) * Math.cos(light.el), Math.sin(light.el), Math.cos(light.az) * Math.cos(light.el));
  const uniforms = { uTime: { value: 0 }, uColor: { value: new THREE.Color(1, 0.8, 0.55) }, uAmount: { value: 0.3 } };
  const rayMat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,   // alpha is the sun-shaft mask: leave it
    vertexShader: 'attribute float seed; varying vec2 vUv; varying float vSeed; varying vec3 vW; void main(){ vUv = uv; vSeed = seed; vW = (modelMatrix * vec4(position,1.0)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW,1.0); }',
    fragmentShader: `uniform float uTime, uAmount; uniform vec3 uColor; varying vec2 vUv; varying float vSeed; varying vec3 vW;
void main(){
  float x = vUv.x * 9.0 + vSeed * 13.0;
  float s = (0.5 + 0.5 * sin(x * 2.1 + sin(uTime * 0.17 + vSeed * 5.0))) * (0.5 + 0.5 * sin(x * 0.87 - uTime * 0.11 + vSeed));
  s = s * s * 1.6 + 0.12;
  float side = smoothstep(0.0, 0.28, vUv.x) * smoothstep(1.0, 0.72, vUv.x);
  float fall = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.45, vUv.y);
  float d = distance(vW, cameraPosition);
  float a = s * side * fall * smoothstep(5.0, 26.0, d) * (1.0 - smoothstep(190.0, 330.0, d)) * uAmount;
  gl_FragColor = vec4(uColor * a, 0.0);
}`,
  });
  const bored = (s) => s > TUNNEL.s0 - 25 && s < TUNNEL.s1 + 8;
  for (let s = 40; s < t.L - 90; s += 23 + rand() * 16) {
    if (bored(s)) continue;
    const W = t.widthAt(s), d = (rand() - 0.5) * W * 1.2, p = t.pointSD(s, d), y = t.heightAt(p.x, p.z) - 0.5;
    const len = Math.min(44, (t.rimAt(s) + 2) / L.y), wide = 1.6 + rand() * Math.min(4.5, W * 0.7);
    const r = new THREE.Vector3(Math.cos(p.th), 0, -Math.sin(p.th)).multiplyScalar(wide);
    const base = new THREE.Vector3(p.x, y, p.z), top = base.clone().addScaledVector(L, len);
    const v = [base.clone().sub(r), base.clone().add(r), top.clone().add(r.clone().multiplyScalar(0.55)), top.clone().sub(r.clone().multiplyScalar(0.55))];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v.flatMap((q) => q.toArray()), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    const sd = rand(); g.setAttribute('seed', new THREE.Float32BufferAttribute([sd, sd, sd, sd], 1));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const m = new THREE.Mesh(g, rayMat); m.renderOrder = 120; m.userData.range = 335; group.add(m);   // the shader has faded them out by then
  }
  const puff = canvas(256, 128, (x, w, h) => {
    for (let i = 0; i < 46; i++) { const px = w * (0.2 + rand() * 0.6), py = h * (0.38 + rand() * 0.3), r = 18 + rand() * 30, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.2)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.beginPath(); x.arc(px, py, r, 0, 7); x.fill(); }
  }, false);
  const banks = [];
  const bank = (s, d, up, size, opacity) => {
    const p = t.pointSD(s, d), mat = new THREE.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, opacity, fog: true });
    const sp = new THREE.Sprite(mat); sp.position.set(p.x, t.heightAt(p.x, p.z) + up, p.z); sp.scale.set(size, size * 0.42, 1); sp.renderOrder = 110; group.add(sp);
    banks.push({ sp, x: sp.position.x, opacity, ph: rand() * 6 });
  };
  for (let s = 55; s < t.L - 80; s += 15 + rand() * 12) if (!bored(s)) bank(s, (rand() - 0.5) * t.widthAt(s), 0.7 + rand() * 1.8, 8 + rand() * 9, 0.34 + rand() * 0.2);
  for (let i = 0; i < 4; i++) bank(t.cliff.s + 24 + rand() * 40, (rand() - 0.5) * 24, 0.4 + rand() * 1.5, 10 + rand() * 9, 0.22);       // thin mist lying in the landing, below the view
  for (let i = 0; i < 9; i++) bank(water.mid + (rand() - 0.5) * 4, i < 3 ? -t.widthAt(water.mid) + 1 + rand() * 2 : (rand() - 0.5) * 11, i < 3 ? rand() : 0.2 + rand() * 1.1, 2.5 + rand() * 3.5, i < 3 ? 0.55 : 0.3); // spray
  return { uniforms, banks };
}

// The canyon snakes between high walls, so almost nothing beyond a few hundred metres can be seen,
// yet it all sat in the view cone and was drawn. Each still thing gets a range; firs also swap to a
// simpler shape well before they vanish.
const FAR_ROCK = 620, FAR_SMALL = 430, FIR_SIMPLE = 120;
function culler(lists, banks) {
  const things = [], sphere = new THREE.Sphere(), last = new THREE.Vector3(1e9, 0, 0);
  for (const [meshes, small] of lists) for (const m of meshes) {
    if (!m.isMesh) continue;
    if (m.isInstancedMesh) { if (!m.boundingSphere) m.computeBoundingSphere(); sphere.copy(m.boundingSphere); }
    else { if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); sphere.copy(m.geometry.boundingSphere).applyMatrix4(m.matrixWorld); }
    const range = m.userData.range || (small ? FAR_SMALL : FAR_ROCK);
    things.push({ m, x: sphere.center.x, y: sphere.center.y, z: sphere.center.z, r: sphere.radius, range });
  }
  return (camera) => {
    if (!camera) return;
    const c = camera.position;
    for (const b of banks) b.sp.visible = Math.hypot(b.x - c.x, b.sp.position.z - c.z) < 240;
    if (last.distanceToSquared(c) < 16) return;          // nothing changes until the camera has moved a few metres
    last.copy(c);
    for (const o of things) {
      const d = Math.hypot(o.x - c.x, o.y - c.y, o.z - c.z) - o.r;
      o.m.visible = d < o.range;
      const fir = o.m.userData.fir;
      if (fir) { const far = d > FIR_SIMPLE; o.m.geometry = far ? fir.low : fir.full; o.m.material = far ? fir.lowMat : fir.fullMat; }
    }
  };
}

// hundreds of logs, planks and stones never move: join them up by material and stretch of canyon
function merge(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map(), taken = [];
  const centre = new THREE.Vector3();
  root.traverse((o) => {
    if (!o.isMesh || o.isInstancedMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    g.applyMatrix4(o.matrixWorld); g.computeBoundingSphere(); centre.copy(g.boundingSphere.center);
    const mats = [].concat(o.material);
    const parts = Array.isArray(o.material) ? g.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    for (const part of parts) {
      const m = mats[part.materialIndex];
      const piece = new THREE.BufferGeometry();
      for (const [name, a] of Object.entries(g.attributes)) piece.setAttribute(name, new THREE.BufferAttribute(a.array.slice(part.start * a.itemSize, (part.start + part.count) * a.itemSize), a.itemSize));
      const key = `${m.uuid}:${Math.floor(centre.z / 160)}:${Math.floor(centre.x / 160)}:${o.castShadow ? 1 : 0}:${Object.keys(piece.attributes).join()}`;
      if (!buckets.has(key)) buckets.set(key, { m, cast: o.castShadow, list: [] });
      buckets.get(key).list.push(piece);
    }
    g.dispose(); taken.push(o);
  });
  for (const o of taken) { o.removeFromParent(); o.geometry.dispose(); }
  for (const b of buckets.values()) {
    const mesh = new THREE.Mesh(mergeGeometries(b.list), b.m); mesh.castShadow = b.cast; mesh.receiveShadow = true;
    root.add(mesh); b.list.forEach((g) => g.dispose());
  }
}

export function buildCanyon(t, parent, props) {
  const group = new THREE.Group(); group.userData.dynamic = true; parent.add(group);
  const rand = mulberry32(t.def.seed + 5);
  const mat = rockMaterial(), snowMat = snowMaterial(), spots = [], perches = [];
  walls(t, group, mat, snowMat, spots, perches);
  const water = { flat: waterMaterial(false), falls: waterMaterial(true) };
  const solid = new THREE.Group(); group.add(solid);
  rocks(t, solid, props, mat, snowMat, rand);
  spans(t, solid, mat, snowMat, rand);
  logPiles(t, solid, props, rand);
  const falls = buildFalls(t, group, solid, props, mat, boulderGeometry, water);
  const road = buildRoad(t, group, solid, mat, boulderGeometry);
  const tunnel = buildTunnel(t, group, solid, mat, snowMat, boulderGeometry);
  capBoulders(solid, snowMat);
  merge(solid);
  cliffFace(t, group, mat);
  icicles(group, spots, mulberry32(t.def.seed + 71));
  // icicles used to draw from this stream (45 spots, 16 numbers each): skip those, so the trees
  // planted next stay exactly where players know them
  for (let i = 0; i < 720; i++) rand();
  floorTrees(t, group, props, rand, perches);
  const info = stream(t, group, water);
  pond(t, group, rand);
  const air = atmosphere(t, group, t.def.light, rand, info);
  const tint = new THREE.Color(), white = new THREE.Color(1, 1, 1);
  group.updateMatrixWorld(true);
  // merged stones and logs are small; walls, ledges and everything laid straight on the canyon stay longer
  const cull = culler([[solid.children, true], [group.children, false]], air.banks);
  return {
    group,
    update(time, camera, sky, clock = time) {
      const night = sky.night, sunVis = sky.uniforms.uSunVis.value;
      road.update(time, clock, camera);
      cull(camera);
      tunnel.update(time, camera);
      mat.userData.day.value = Math.max(0.12, 1 - night * 0.88);
      snowMat.emissiveIntensity = Math.max(0.2, 1 - night * 0.8);
      falls.update(time, Math.max(0.3, 1 - night * 0.7), sunVis * (1 - night), camera);
      air.uniforms.uTime.value = time;
      air.uniforms.uColor.value.copy(sky.sun.color).lerp(white, 0.12);
      air.uniforms.uAmount.value = 0.2 * sunVis * (1 - night) + 0.035 * night;
      tint.setRGB(MIST.b[0], MIST.b[1], MIST.b[2]).lerp(sky.fog.color, 0.5).lerp(white, 0.2 * (1 - night));
      for (const b of air.banks) {
        b.sp.material.color.copy(tint);
        b.sp.position.x = b.x + Math.sin(time * 0.16 + b.ph) * 1.4;
        if (camera) b.sp.material.opacity = b.opacity * smoothstep(4, 20, camera.position.distanceTo(b.sp.position));
      }
      const light = Math.max(0.16, 1 - night * 0.82);
      for (const m of [water.flat, water.falls]) { m.uniforms.uTime.value = time; m.uniforms.uLight.value.copy(sky.hemi.color).lerp(white, 0.5).multiplyScalar(light * 1.05); }
    },
  };
}
