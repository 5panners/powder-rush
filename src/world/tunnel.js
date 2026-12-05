// The crystal caves: a long plug of rock across the canyon, three mouths in its face, and inside it
// passages that wind, merge and part round a cavern with a frozen crystal pond. The floor plan lives in
// canyonLayout.js (physics reads the same one). Lamp light is worked out once, when the track is built,
// and baked into the vertices in two colours that wash down the length of the cave.
import * as THREE from 'three';
import { mulberry32, lerp, clamp, smoothstep } from '../util/math.js';
import { TUNNEL, CAVERN, CRYSTAL_POND, SPIRE, boreAt, boreHalf, cavern, caveRoom, caveRoof, caveInward, onCrystalPond } from './canyonLayout.js';

const { s0, s1, bores, half, height } = TUNNEL;
const LONG = s1 - s0;
const SPRING = 2.4;                    // where the walls turn into the arch at the mouths
const TOP = 9;

// one mouth's outline in (across, up), from the foot of one wall over to the foot of the other
function arch(c, N = 18) {
  const pts = [[c - half, -0.6]];
  for (let i = 0; i <= N; i++) {
    const a = Math.PI * (1 - i / N);
    pts.push([c + Math.cos(a) * half, SPRING + Math.sin(a) * (height - SPRING)]);
  }
  pts.push([c + half, -0.6]);
  return pts;
}

// each passage's two lamp colours (ember, ice, toxic), and the cavern's
const COLOURS = [[[1.0, 0.12, 0.42], [1.0, 0.45, 0.03]], [[0.02, 0.75, 1.0], [0.28, 0.12, 1.0]], [[0.15, 1.0, 0.3], [0.7, 0.08, 1.0]]];
const ICE = [[[0.15, 0.7, 1.0], [0.6, 0.2, 1.0]], [[0.75, 0.25, 1.0], [0.1, 0.9, 0.85]]];
const WAVE = 'float wave = 0.5 + 0.5 * sin(uTime * 1.4 - u * 0.12);';
const waveAt = (time, u) => 0.5 + 0.5 * Math.sin(time * 1.4 - u * 0.12);

// every lamp hangs on a wall: look outward from the middle of a passage (or the cavern) until rock
function hangLamps() {
  const lamps = [];
  const add = (u, d, h, colours, power, reach) => {
    if (u < 2 || u > LONG - 2 || lamps.some((l) => Math.hypot(l.u - u, l.d - d) < 4)) return;
    lamps.push({ u, d, h, a: colours[0], b: colours[1], power, reach });
  };
  const toWall = (u, d, du, dd, far) => {
    for (let r = 0; r < far; r += 0.15) if (caveRoom(s0 + u + du * r, d + dd * r) < 0.35) return [u + du * r, d + dd * r];
    return null;
  };
  for (let k = 0; k < 14; k++) {
    const a = (k / 14) * Math.PI * 2 + 0.2, at = toWall(CAVERN.u, 0, Math.cos(a) * 1.9, Math.sin(a), 22);
    if (at) add(at[0], at[1], k % 2 ? 3.4 : 2.1, ICE[k % 2], 2.1, 0.45);
  }
  for (let i = 0; i < 3; i++) for (let k = 0; ; k++) {
    const u = 4 + i * 2.7 + k * 8.5;
    if (u > LONG - 3) break;
    const side = (k + i) % 2 ? 1 : -1, c = boreAt(i, u);
    const at = toWall(u, c, 0, side, 5.5) || toWall(u, c, 0, -side, 5.5);
    if (at) add(at[0], at[1], 2.25, COLOURS[i], 1, 1);
  }
  // the spire lights the pond from the middle
  lamps.push({ u: SPIRE.u, d: SPIRE.d, h: 2.6, a: [0.3, 0.9, 1.0], b: [0.8, 0.45, 1.0], power: 2.6, reach: 0.35 });
  return lamps;
}

// light reaching a point: both colourways, and the direction most of it comes from
function lightAt(lamps, u, d, h, out) {
  out.fill(0);
  for (const l of lamps) {
    const du = l.u - u, dd = l.d - d, dh = l.h - h, flat = du * du + dd * dd;
    if (flat > 330) continue;
    const r2 = flat + dh * dh, i = (l.power / (1 + (0.1 * r2 + 0.025 * r2 * r2 * 0.4) * l.reach)) * smoothstep(330, 130, flat);
    const inv = i / Math.sqrt(r2 + 0.01);
    for (let k = 0; k < 3; k++) { out[k] += l.a[k] * i; out[3 + k] += l.b[k] * i; }
    out[6] += dd * inv; out[7] += dh * inv; out[8] += du * inv;
  }
  return out;
}

const NOISE = `
float th(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float tn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y); }
// broken stone or ice: x is the distance to the nearest crack, yz names the block
vec3 cells(vec2 p){
  vec2 cell = floor(p), f = fract(p), id = vec2(0.0); float first = 8.0, second = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = cell + vec2(x, y), at = vec2(x, y) + vec2(th(c), th(c + 19.0)) - f;
    float d = dot(at, at);
    if (d < first) { second = first; first = d; id = c; } else if (d < second) second = d;
  }
  return vec3(second - first, id);
}`;

const VERT = `
attribute vec3 local; attribute vec3 glowA; attribute vec3 glowB; attribute vec3 from;
uniform float uTime;
varying vec3 vL; varying vec3 vGlow; varying vec3 vFrom;
void main(){
  vL = local; vFrom = from;
  float u = local.z; ${WAVE}
  vGlow = mix(glowA, glowB, wave);
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
}`;

export function buildTunnel(t, group, solid, rockMat, snowMat, boulderGeometry) {
  const at = (s, d, h) => { const p = t.pointSD(s, d); return [p.x, t.yc(s) + t.stepAt(s) + h, p.z]; };   // stepAt: everything here is below the cliff
  const uniforms = { uTime: { value: 0 } };
  const lamps = hangLamps(), lit = new Float64Array(9);

  // a mesh in cave coordinates: put(u, d, h) adds a vertex with its share of the lamplight
  const cave = () => {
    const pos = [], local = [], a = [], b = [], from = [], idx = [];
    return {
      idx,
      put(u, d, h) {
        pos.push(...at(s0 + u, d, h)); local.push(d, h, u);
        lightAt(lamps, u, d, h, lit);
        a.push(lit[0], lit[1], lit[2]); b.push(lit[3], lit[4], lit[5]);
        const len = Math.hypot(lit[6], lit[7], lit[8]) || 1;
        from.push(lit[6] / len, lit[7] / len, lit[8] / len);
        return pos.length / 3 - 1;
      },
      geometry() {
        const g = new THREE.BufferGeometry();
        for (const [name, list] of [['position', pos], ['local', local], ['glowA', a], ['glowB', b], ['from', from]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, 3));
        g.setIndex(idx); g.computeBoundingSphere();
        return g;
      },
    };
  };

  // ---- the plug of rock ----
  const rock = [], snow = [];
  // a triangle, wound to face the way given
  const tri = (out, a, b, c, n) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    if (facing >= 0) out.push(...a, ...b, ...c); else out.push(...a, ...c, ...b);
  };
  const dirAt = (s) => { const th = t.thetaAt(s); return [Math.sin(th), 0, Math.cos(th)]; };
  const back = dirAt(s0).map((v) => -v), fwd = dirAt(s1);
  const outer = (s) => t.widthAt(s) + 3.3;       // the plug reaches into the canyon walls, wide caverns and all
  const OUTER = outer(s0);
  // the ragged top of both faces; the roof and its snow follow the same line, so nothing pokes through
  const lip = (d) => TOP + Math.sin(d * 0.9 + 1.3) * 0.35 + Math.sin(d * 2.3) * 0.2 + 0.7 * Math.max(0, 1 - Math.abs(d - 3) / 8);
  const ACROSS = 28, across = (j, s = s0) => lerp(-outer(s), outer(s), j / ACROSS);
  // the two faces: one outline dipping in and out of each arch
  const face = [[-OUTER, -0.6]];
  for (const c of bores) face.push(...arch(c));
  face.push([OUTER, -0.6]);
  for (let j = ACROSS; j >= 0; j--) face.push([across(j), lip(across(j))]);
  const tris = THREE.ShapeUtils.triangulateShape(face.map(([d, h]) => new THREE.Vector2(d, h)), []);
  for (const [s, n] of [[s0, back], [s1, fwd]]) for (const [a, b, c] of tris) tri(rock, at(s, ...face[a]), at(s, ...face[b]), at(s, ...face[c]), n);
  // the roof: lumpy rock under a thick lie of snow
  const STEPS = 90;
  const roofAt = (i, j, lift) => {
    const s = lerp(s0, s1, i / STEPS), d = across(j, s);
    const edge = i === 0 || i === STEPS;
    return at(s, d, lip(d) + (edge ? 0 : t.noise(s / 4.1, d / 3.3) * 1.3 + 0.3) + lift);
  };
  for (let i = 0; i < STEPS; i++) for (let j = 0; j < ACROSS; j++) {
    for (const [out, lift] of [[rock, 0], [snow, 0.7]]) {
      tri(out, roofAt(i, j, lift), roofAt(i + 1, j, lift), roofAt(i, j + 1, lift), [0, 1, 0]);
      tri(out, roofAt(i + 1, j, lift), roofAt(i + 1, j + 1, lift), roofAt(i, j + 1, lift), [0, 1, 0]);
    }
  }
  // the snow's front and back edges, hanging over each mouth
  for (const [i, n] of [[0, back], [STEPS, fwd]]) for (let j = 0; j < ACROSS; j++) {
    const a = roofAt(i, j, 0.7), b = roofAt(i, j + 1, 0.7);
    // a little proud of the face, so the two never share a depth
    const dip = (k) => { const q = roofAt(i, k, 0); return [q[0] + n[0] * 0.25, q[1] - 0.3 - Math.abs(t.noise(k * 1.7, i)) * 0.7, q[2] + n[2] * 0.25]; };
    tri(snow, a, b, dip(j), n); tri(snow, b, dip(j + 1), dip(j), n);
  }
  const mesh = (list, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(list, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(list.length).fill(1), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((list.length / 3) * 2), 2));
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; group.add(m); return m;
  };
  mesh(rock, rockMat); mesh(snow, snowMat);

  // boulders crowning both mouths and shouldering their sides, clear of the bores
  const rand = mulberry32(911), geos = [31, 32, 33].map((i) => boulderGeometry(i, 3));
  const boulder = (s, d, h, r) => {
    const m = new THREE.Mesh(geos[(rand() * 3) | 0], rockMat);
    m.position.set(...at(s, d, h)); m.scale.set(r, r * (0.7 + rand() * 0.5), r * 0.9); m.rotation.set(rand() * 0.4, rand() * 6.3, rand() * 0.4);
    m.castShadow = m.receiveShadow = true; solid.add(m);
  };
  for (const s of [s0 - 0.15, s1 + 0.15]) {
    for (let d = -9; d <= 9; d += 3) boulder(s + (rand() - 0.5), d + (rand() - 0.5) * 1.5, height + 2.6 + rand() * 1.8, 1.1 + rand() * 0.9);
    // smaller stones set into the face over the arches
    for (let d = -8; d <= 8; d += 2.1) boulder(s, d + (rand() - 0.5), height + 1.3 + rand() * 0.9, 0.55 + rand() * 0.45);
    for (const side of [-1, 1]) for (let h = 0.2; h < TOP; h += 2.3) boulder(s, side * (9.9 + rand() * 0.7), h, 1.1 + rand() * 0.6);
  }

  // ---- the hewn insides: a roof over a grid of the floor plan, coming down as walls where the rock is ----
  const rough = mulberry32(517);
  const DU = 0.6, DD = 0.45, WIDE = 14.4;
  const NU = Math.round(LONG / DU), ND = Math.round((WIDE * 2) / DD);
  const room = new Float32Array((NU + 1) * (ND + 1));
  const key = (i, j) => i * (ND + 1) + j;
  for (let i = 0; i <= NU; i++) for (let j = 0; j <= ND; j++) room[key(i, j)] = caveRoom(s0 + (i / NU) * LONG, -WIDE + (j / ND) * WIDE * 2);
  const open = (i, j) => i >= 0 && i < NU && j >= 0 && j < ND && Math.max(room[key(i, j)], room[key(i + 1, j)], room[key(i, j + 1)], room[key(i + 1, j + 1)]) > 0;
  const walls = cave(), made = new Map(), spot = new Map();
  const corner = (i, j) => {
    const k = key(i, j);
    if (made.has(k)) return made.get(k);
    let u = (i / NU) * LONG, d = -WIDE + (j / ND) * WIDE * 2, r = room[k];
    const end = i === 0 || i === NU, bite = smoothstep(0, 2, u) * (1 - smoothstep(LONG - 2, LONG, u));
    // a corner out in the rock is drawn back on to the line of the wall
    if (r < 0) for (let n = 0; n < 3 && r < -0.02; n++) {
      const [ns, nd] = caveInward(s0 + u, d, caveRoom), step = Math.min(0.7, -r);
      if (!end) u = clamp(u + ns * step, 0.05, LONG - 0.05);
      d += nd * step; r = caveRoom(s0 + u, d);
    }
    const wall = room[k] <= 0;
    const lumps = t.noise(u / 3.4, d / 2.1) * 0.35 + rough() * rough() * 0.4 - 0.1;
    const h = caveRoof(s0 + u, d, wall ? 0 : room[k]) + lumps * bite;
    const du = wall ? 0 : (rough() - 0.5) * 0.3 * bite, dd = wall ? 0 : (rough() - 0.5) * 0.24 * bite;
    const v = walls.put(clamp(u + du, 0, LONG), d + dd, h);
    made.set(k, v); spot.set(v, [u, d, h, bite]);
    return v;
  };
  // where the roof meets the rock, drop a rough wall to the floor
  const skirt = (p, q) => {
    const rows = [[p, q]];
    for (let n = 1; n <= 3; n++) rows.push([p, q].map((v) => {
      if (n === 3) { const [u, d] = spot.get(v); return walls.put(u, d, -0.4); }
      const [u, d, h, bite] = spot.get(v), [ns, nd] = caveInward(s0 + u, d, caveRoom);
      const k = `${v}:${n}`;
      if (!made.has(k)) { const into = (rough() * 0.45 - 0.05) * bite; made.set(k, walls.put(clamp(u - ns * into, 0, LONG), d - nd * into, h * (1 - n / 3) + (rough() - 0.5) * 0.3 * bite)); }
      return made.get(k);
    }));
    for (let n = 0; n < 3; n++) walls.idx.push(rows[n][0], rows[n + 1][0], rows[n][1], rows[n][1], rows[n + 1][0], rows[n + 1][1]);
  };
  for (let i = 0; i < NU; i++) for (let j = 0; j < ND; j++) {
    if (!open(i, j)) continue;
    const a = corner(i, j), b = corner(i + 1, j), c = corner(i, j + 1), e = corner(i + 1, j + 1);
    walls.idx.push(a, b, c, c, b, e);
    if (i > 0 && !open(i - 1, j)) skirt(a, c);
    if (i < NU - 1 && !open(i + 1, j)) skirt(b, e);
    if (!open(i, j - 1)) skirt(a, b);
    if (!open(i, j + 1)) skirt(c, e);
  }
  // stalactites over the open parts, longest where the roof is highest
  for (let n = 0; n < 420; n++) {
    const u = 3 + rough() * (LONG - 6), d = (rough() - 0.5) * WIDE * 2, r = caveRoom(s0 + u, d);
    if (r < 0.25 || (r > 1.3 && rough() < 0.8)) continue;
    const y = caveRoof(s0 + u, d, r) + 0.2, drop = Math.min(y - 2.7, 0.3 + rough() * rough() * (y > 5 ? 2.2 : 0.9)), w = 0.08 + rough() * 0.18;
    if (drop < 0.2) continue;
    const ring = [0, 1, 2, 3, 4].map((m) => walls.put(u + Math.sin(m * 1.257) * w, d + Math.cos(m * 1.257) * w, y)), tip = walls.put(u, d, y - drop);
    for (let m = 0; m < 5; m++) walls.idx.push(ring[m], ring[(m + 1) % 5], tip);
  }
  const shell = new THREE.Mesh(walls.geometry(), new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide, vertexShader: VERT, fragmentShader: `${NOISE}
varying vec3 vL; varying vec3 vGlow; varying vec3 vFrom;
void main(){
  // each triangle is a chiselled facet: its normal comes from how position changes across the screen
  vec3 n = normalize(cross(dFdx(vL), dFdy(vL)));
  vec2 q = vec2(vL.z + vL.x * 0.35, vL.y * 1.5 + vL.x);
  vec3 block = cells(q * vec2(0.85, 1.0) + (vec2(tn(q * 1.7), tn(q * 1.7 + 31.0)) - 0.5) * 0.7);
  float crack = smoothstep(0.0, max(0.09, fwidth(block.x)), block.x);
  float grain = tn(q * 6.0) * 0.6 + tn(q * 17.0) * 0.4, blotch = tn(q * 0.45 + 31.0);
  vec2 id = block.yz;
  n = normalize(n + (vec3(th(id), th(id + 3.0), th(id + 5.0)) - 0.5) * 0.75 + (vec3(tn(q * 7.0), tn(q * 7.0 + 7.0), tn(q * 7.0 + 13.0)) - 0.5) * 0.45);
  // dark, dull stone so that the colour comes from the lamps
  vec3 rock = mix(vec3(0.135, 0.105, 0.105), vec3(0.27, 0.215, 0.19), smoothstep(0.25, 0.75, blotch));
  rock *= (0.55 + 0.75 * grain) * (0.75 + 0.5 * th(id + 11.0)) * mix(0.58, 1.0, crack);
  float day = exp(-vL.z / 3.5) + exp(-(${LONG.toFixed(1)} - vL.z) / 3.5);
  vec3 glow = vGlow * (0.18 + 0.82 * abs(dot(n, vFrom)));
  vec3 light = glow / (1.0 + 0.5 * dot(glow, vec3(0.33))) * 10.0 + vec3(0.55, 0.45, 0.4) * day * (0.5 + 0.5 * abs(n.y)) + 0.035;
  vec3 col = rock * light + glow * smoothstep(0.82, 0.95, tn(q * 23.0)) * 0.3;
  gl_FragColor = vec4(col, 1.0);
}` }));
  group.add(shell);

  // ---- the floor: snow in the shade of the roof, washed by the lamps, and the frozen pond ----
  const sheet = (u0, u1, du, w, dd, lift, keep) => {
    const m = cave(), nu = Math.ceil((u1 - u0) / du), nd = Math.ceil((w * 2) / dd), seen = new Map();
    const v = (i, j) => { const k = i * (nd + 1) + j; if (!seen.has(k)) seen.set(k, m.put(u0 + (i / nu) * (u1 - u0), -w + (j / nd) * w * 2, lift)); return seen.get(k); };
    for (let i = 0; i < nu; i++) for (let j = 0; j < nd; j++) {
      const u = u0 + ((i + 0.5) / nu) * (u1 - u0), d = -w + ((j + 0.5) / nd) * w * 2;
      if (!keep(u, d)) continue;
      m.idx.push(v(i, j), v(i + 1, j), v(i, j + 1), v(i, j + 1), v(i + 1, j), v(i + 1, j + 1));
    }
    return m.geometry();
  };
  // alpha says how much to cover; the frame's own alpha (the sun-shaft mask) is left alone
  const lying = (fragmentShader, offset, more) => new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -offset, polygonOffsetUnits: -offset, vertexShader: VERT, fragmentShader, ...more,
  });
  const spill = new THREE.Mesh(sheet(-4, LONG + 4, 0.9, WIDE, 0.7, 0.09, (u, d) => (u < 0 || u > LONG ? bores.some((c) => Math.abs(d - c) < half) : caveRoom(s0 + u, d) > -0.5)), lying(`
varying vec3 vL; varying vec3 vGlow; varying vec3 vFrom;
void main(){
  float inside = smoothstep(-4.0, 3.0, vL.z) * (1.0 - smoothstep(${(LONG - 3).toFixed(1)}, ${(LONG + 4).toFixed(1)}, vL.z));
  gl_FragColor = vec4(vGlow * 1.5 * inside, 0.82 * inside);
}`, 4));
  spill.renderOrder = 2; group.add(spill);

  const P = CRYSTAL_POND;
  const pond = new THREE.Mesh(sheet(P.u - P.long - 4, P.u + P.long + 4, 0.8, P.wide + 2, 0.6, 0.12, (u, d) => Math.hypot((u - P.u) / P.long, d / P.wide) < 1.16 && caveRoom(s0 + u, d) > -0.5), lying(`${NOISE}
uniform float uTime;
varying vec3 vL; varying vec3 vGlow; varying vec3 vFrom;
void main(){
  vec2 p = vec2(vL.z, vL.x);
  float edge = length(vec2((p.x - ${P.u.toFixed(1)}) / ${P.long.toFixed(1)}, p.y / ${P.wide.toFixed(1)})) + (tn(p * 0.8) - 0.5) * 0.12;
  if (edge > 1.04) discard;
  // plates of clear ice with crystals frozen into them, two sizes deep
  vec3 big = cells(p * 0.42), small = cells(p * 1.6 + 7.0);
  float seam = 1.0 - smoothstep(0.0, 0.05 + fwidth(big.x), big.x), vein = 1.0 - smoothstep(0.0, 0.08 + fwidth(small.x), small.x);
  float depth = th(big.yz) * 0.6 + th(small.yz + 5.0) * 0.4;
  vec3 col = mix(vec3(0.004, 0.025, 0.07), vec3(0.03, 0.2, 0.32), depth * depth);
  col += vGlow * (0.25 + 1.3 * depth * depth);
  col += (vec3(0.35, 0.75, 0.95) * 0.5 + vGlow) * (seam * 0.9 + vein * 0.18);
  // glints that come and go
  vec2 g = floor(p * 5.0);
  col += vec3(0.8, 0.95, 1.0) * step(0.985, th(g)) * pow(0.5 + 0.5 * sin(uTime * 3.0 + th(g + 3.0) * 40.0), 8.0) * 1.6;
  float frost = smoothstep(0.86, 1.0, edge);
  col = mix(col, vec3(0.45, 0.6, 0.75) * (0.35 + 0.65 * tn(p * 6.0)) + vGlow * 0.8, frost);
  float a = 0.97 * (1.0 - smoothstep(0.98, 1.04, edge));
  gl_FragColor = vec4(col * a, a);
}`, 8));
  pond.renderOrder = 3; group.add(pond);

  // ---- crystals ----
  const shard = (() => {   // a six-sided prism with a point, one unit long and one unit wide
    const g = new THREE.CylinderGeometry(0.5, 0.42, 0.72, 6, 1, true).translate(0, 0.36, 0).toNonIndexed();
    const tip = new THREE.ConeGeometry(0.5, 0.28, 6, 1, true).translate(0, 0.86, 0).toNonIndexed();
    return [...g.attributes.position.array, ...tip.attributes.position.array];
  })();
  const cPos = [], cA = [], cB = [], cLocal = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pv = new THREE.Vector3(), sc = new THREE.Vector3(), v3 = new THREE.Vector3();
  // u, d, h: where it grows from; tilt radians about two level axes; down: hanging from the roof
  const grow = (u, d, h, long, wide, tiltX, tiltZ, a, b, down = false) => {
    pv.set(...at(s0 + u, d, h)); q.setFromEuler(e.set((down ? Math.PI : 0) + tiltX, rough() * 6.3, tiltZ)); sc.set(wide, long, wide);
    m4.compose(pv, q, sc);
    for (let i = 0; i < shard.length; i += 3) {
      v3.set(shard[i], shard[i + 1], shard[i + 2]);
      const along = v3.y;
      v3.applyMatrix4(m4); cPos.push(v3.x, v3.y, v3.z); cLocal.push(u, along);
      cA.push(...a); cB.push(...b);
    }
  };
  const cluster = (u, d, h, size, palette, down) => {
    const [a, b] = palette;
    grow(u, d, h, size, size * 0.3, (rough() - 0.5) * 0.4, (rough() - 0.5) * 0.4, a, b, down);
    for (let k = 0; k < 5; k++) {
      const ang = (k / 5) * 6.28 + rough(), off = size * (0.12 + rough() * 0.16), long = size * (0.28 + rough() * 0.4);
      grow(u + Math.cos(ang) * off, d + Math.sin(ang) * off, h, long, long * 0.3, Math.sin(ang) * 0.6, -Math.cos(ang) * 0.6, a, b, down);
    }
  };
  // the great spire in the middle of the pond, no wider than what physics carves round
  grow(SPIRE.u, SPIRE.d, -0.2, 5.4, 1.35, 0.04, -0.06, ICE[0][0], ICE[0][1]);
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * 6.28, off = 0.55 + rough() * 0.45, long = 1.1 + rough() * 2.2;
    grow(SPIRE.u + Math.cos(a) * off, SPIRE.d + Math.sin(a) * off, -0.15, long, long * 0.24, Math.sin(a) * 0.35, -Math.cos(a) * 0.35, ICE[k % 2][0], ICE[k % 2][1]);
  }
  // clusters against the walls: crowded round the cavern, scattered along the passages
  for (let n = 0, placed = []; n < 5000 && placed.length < 80; n++) {
    const inCavern = placed.length < 45;
    const u = inCavern ? CAVERN.u + (rough() - 0.5) * CAVERN.long * 2 : 6 + rough() * (LONG - 12), d = (rough() - 0.5) * WIDE * 2;
    const r = caveRoom(s0 + u, d);
    if (r < 0 || r > 0.4 || (inCavern && cavern(u, d) < -0.5) || placed.some(([a, b]) => Math.hypot(a - u, b - d) < 2.2)) continue;
    const palette = inCavern ? ICE[placed.length % 2] : COLOURS[[0, 1, 2].reduce((best, i) => (Math.abs(boreAt(i, u) - d) < Math.abs(boreAt(best, u) - d) ? i : best), 0)];
    placed.push([u, d]);
    cluster(u, d, -0.1, inCavern ? 0.9 + rough() * 1.7 : 0.5 + rough() * 0.8, palette, false);
  }
  // and hanging high in the cavern
  for (let n = 0, hung = 0; n < 600 && hung < 22; n++) {
    const u = CAVERN.u + (rough() - 0.5) * CAVERN.long * 1.5, d = (rough() - 0.5) * CAVERN.wide * 1.6, r = caveRoom(s0 + u, d);
    const y = caveRoof(s0 + u, d, r) + 0.25;
    if (r < 2 || y < 5.4) continue;
    hung++;
    cluster(u, d, y, Math.min(y - 3.6, 0.9 + rough() * 1.8), ICE[hung % 2], true);
  }
  // the lamps are crystals too
  for (const l of lamps) if (!(l.u === SPIRE.u && l.d === SPIRE.d)) for (const [dy, du, r] of [[0, 0, 0.42], [-0.18, 0.18, 0.26], [0.1, -0.17, 0.2]]) grow(l.u + du, l.d, l.h + dy - r / 2, r, r * 0.45, (rough() - 0.5) * 0.7, (rough() - 0.5) * 0.7, l.a, l.b);
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3)); cg.setAttribute('glowA', new THREE.Float32BufferAttribute(cA, 3)); cg.setAttribute('glowB', new THREE.Float32BufferAttribute(cB, 3)); cg.setAttribute('local', new THREE.Float32BufferAttribute(cLocal, 2));
  cg.computeBoundingSphere();
  group.add(new THREE.Mesh(cg, new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide,
    vertexShader: `attribute vec2 local; attribute vec3 glowA; attribute vec3 glowB; uniform float uTime; varying vec3 vC; varying vec3 vW; varying float vAlong;
void main(){
  float u = local.x; ${WAVE}
  vC = mix(glowA, glowB, wave); vAlong = local.y;
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`,
    fragmentShader: `varying vec3 vC; varying vec3 vW; varying float vAlong;
void main(){
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW))), eye = normalize(cameraPosition - vW);
  float facing = abs(dot(n, eye)), face = abs(dot(n, normalize(vec3(0.4, 0.8, 0.3))));
  // glassy: bright at the points and on faces seen edge on, deeper where you look straight in
  vec3 col = vC * (0.22 + 0.75 * vAlong * vAlong + 0.5 * face * face) + vec3(0.8, 0.95, 1.0) * (pow(1.0 - facing, 3.0) * 0.55 + pow(face, 14.0) * 0.5);
  gl_FragColor = vec4(col, 1.0);
}` })));

  // one light that rides along inside, so the snow and the rider take on the colour. It is always in
  // the scene (dark outside): adding and removing lights would make every material recompile
  const lamp = new THREE.PointLight(0xffffff, 0, 16, 1.3); group.add(lamp);
  const mid = t.pointSD((s0 + s1) / 2, 0);

  return {
    update(time, camera) {
      uniforms.uTime.value = time % 600;
      lamp.intensity = 0;
      if (!camera || Math.hypot(camera.position.x - mid.x, camera.position.z - mid.z) > LONG / 2 + 20) return;
      const sd = t.sdAt(camera.position.x, camera.position.z);
      const inside = smoothstep(s0 - 8, s0 + 4, sd.s) * (1 - smoothstep(s1 - 6, s1 + 3, sd.s));
      if (inside <= 0) return;
      const u = clamp(sd.s + 5 - s0, 1, LONG - 1), i = [0, 1, 2].reduce((best, k) => (Math.abs(boreAt(k, u) - sd.d) < Math.abs(boreAt(best, u) - sd.d) ? k : best), 0);
      lamp.position.set(...at(s0 + u, clamp(sd.d, boreAt(i, u) - 1, boreAt(i, u) + 1), 2.6));
      const [a, b] = cavern(u, sd.d) > 2 ? ICE[0] : COLOURS[i], mix = waveAt(time % 600, u);
      lamp.color.setRGB(lerp(a[0], b[0], mix), lerp(a[1], b[1], mix), lerp(a[2], b[2], mix));
      lamp.intensity = 14 * inside;
    },
  };
}
