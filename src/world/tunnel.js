// The triple tunnel: a great plug of rock across the canyon with three bores hewn through it. Inside
// is rough chiselled stone with stalactites, lit by lamps hung along the walls, each bore in its own
// pair of colours that wash slowly down its length, spilling on to the snow and on to the rider.
import * as THREE from 'three';
import { mulberry32, lerp, clamp, smoothstep } from '../util/math.js';
import { TUNNEL } from './canyonLayout.js';

const { s0, s1, bores, half, height } = TUNNEL;
const SPRING = 2.4;                    // where the walls turn into the arch
const OUTER = 11.6, TOP = 9;           // the plug reaches into the canyon walls

// one bore's outline in (across, up), from the foot of one wall over to the foot of the other
function arch(c, grow = 0, N = 18) {
  const pts = [[c - half - grow, -0.6]];
  for (let i = 0; i <= N; i++) {
    const a = Math.PI * (1 - i / N);
    pts.push([c + Math.cos(a) * (half + grow), SPRING + Math.sin(a) * (height - SPRING + grow)]);
  }
  pts.push([c + half + grow, -0.6]);
  return pts;
}

// lamps hang every LAMP metres, alternating sides, LAMP_X out from the middle of the bore
const LAMP = 8.5, LAMP_X = 2.15, LAMP_Y = 2.7;
// each bore's two colours (ember, ice, toxic); the mix travels down the tunnel
const COLOURS = [[[1.0, 0.12, 0.42], [1.0, 0.45, 0.03]], [[0.02, 0.75, 1.0], [0.28, 0.12, 1.0]], [[0.15, 1.0, 0.3], [0.7, 0.08, 1.0]]];
const lampMix = (time, k) => 0.5 + 0.5 * Math.sin(time * 1.4 - k * 0.9);

const vec = (c) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`;
const GLSL = `
uniform float uTime;
vec3 lampColour(float bore, float k){
  vec3 a = bore < 0.5 ? ${vec(COLOURS[0][0])} : bore < 1.5 ? ${vec(COLOURS[1][0])} : ${vec(COLOURS[2][0])};
  vec3 b = bore < 0.5 ? ${vec(COLOURS[0][1])} : bore < 1.5 ? ${vec(COLOURS[1][1])} : ${vec(COLOURS[2][1])};
  return mix(a, b, 0.5 + 0.5 * sin(uTime * 1.4 - k * 0.9));
}
// light from the three nearest lamps on a point (across, up, along) facing n
vec3 lamps(vec3 p, vec3 n, float bore){
  vec3 sum = vec3(0.0);
  float near = floor(p.z / ${LAMP.toFixed(1)});
  for (int i = -1; i <= 1; i++) {
    float k = near + float(i);
    if (k < 0.0 || k > ${(Math.floor((s1 - s0) / LAMP) - 1).toFixed(1)}) continue;
    vec3 to = vec3(mod(k, 2.0) < 0.5 ? -${LAMP_X.toFixed(2)} : ${LAMP_X.toFixed(2)}, ${LAMP_Y.toFixed(2)}, (k + 0.5) * ${LAMP.toFixed(1)}) - p;
    float d2 = dot(to, to);
    sum += lampColour(bore, k) * (0.05 + 0.95 * max(0.0, dot(n, to * inversesqrt(d2 + 0.001)))) / (1.0 + 0.1 * d2 + 0.03 * d2 * d2) * smoothstep(${(LAMP * 1.6).toFixed(1)}, ${(LAMP * 0.6).toFixed(1)}, abs(to.z));
  }
  return sum;
}`;

const NOISE = `
float th(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float tn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(th(i), th(i + vec2(1, 0)), f.x), mix(th(i + vec2(0, 1)), th(i + vec2(1, 1)), f.x), f.y); }`;

const VERT = `
attribute float bore; attribute vec3 local;
varying vec3 vL; varying float vBore;
void main(){ vL = local; vBore = bore; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;

export function buildTunnel(t, group, solid, rockMat, snowMat, boulderGeometry) {
  const at = (s, d, h) => { const p = t.pointSD(s, d); return [p.x, t.yc(s) + t.stepAt(s) + h, p.z]; };   // stepAt: everything here is below the cliff
  const uniforms = { uTime: { value: 0 } };

  // ---- the plug of rock ----
  const rock = [], snow = [];
  // a triangle, wound to face the way given
  const tri = (out, a, b, c, n) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const facing = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2];
    if (facing >= 0) out.push(...a, ...b, ...c); else out.push(...a, ...c, ...b);
  };
  const th = t.thetaAt(s0), fwd = [Math.sin(th), 0, Math.cos(th)], back = [-fwd[0], 0, -fwd[2]];
  // the ragged top of both faces; the roof and its snow follow the same line, so nothing pokes through
  const lip = (d) => TOP + Math.sin(d * 0.9 + 1.3) * 0.35 + Math.sin(d * 2.3) * 0.2 + 0.7 * Math.max(0, 1 - Math.abs(d - 3) / 8);
  const ACROSS = 20, across = (j) => lerp(-OUTER, OUTER, j / ACROSS);
  // the two faces: one outline dipping in and out of each arch
  const face = [[-OUTER, -0.6]];
  for (const c of bores) face.push(...arch(c));
  face.push([OUTER, -0.6]);
  for (let j = ACROSS; j >= 0; j--) face.push([across(j), lip(across(j))]);
  const tris = THREE.ShapeUtils.triangulateShape(face.map(([d, h]) => new THREE.Vector2(d, h)), []);
  for (const [s, n] of [[s0, back], [s1, fwd]]) for (const [a, b, c] of tris) tri(rock, at(s, ...face[a]), at(s, ...face[b]), at(s, ...face[c]), n);
  // the roof: lumpy rock under a thick lie of snow
  const STEPS = 30;
  const roofAt = (i, j, lift) => {
    const s = lerp(s0, s1, i / STEPS), d = across(j);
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

  // ---- the hewn insides ----
  const LONG = s1 - s0, AROUND = 26, ALONG = Math.ceil(LONG / 0.8);
  const surfaces = (build) => {
    const pos = [], local = [], id = [], idx = [];
    bores.forEach((c, bore) => build(bore, c, (across, up, along) => {
      pos.push(...at(s0 + along, c + across, up)); local.push(across, up, along); id.push(bore);
      return pos.length / 3 - 1;
    }, idx));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('local', new THREE.Float32BufferAttribute(local, 3)); g.setAttribute('bore', new THREE.Float32BufferAttribute(id, 1));
    g.setIndex(idx);
    return g;
  };
  const rough = mulberry32(517);
  const walls = surfaces((bore, c, put, idx) => {
    const section = arch(0, -0.03, AROUND), rows = [];
    for (let i = 0; i <= ALONG; i++) {
      const along = (i / ALONG) * LONG;
      // flush with the faces at the mouths, as rough as a blasted heading within
      const bite = smoothstep(0, 1.6, along) * (1 - smoothstep(LONG - 1.6, LONG, along));
      rows.push(section.map(([x, y], j) => {
        const ox = x, oy = y - SPRING * 0.6, len = Math.hypot(ox, oy) || 1;
        const lumps = t.noise(along / 3.4 + bore * 17, j / 3.1) * 0.5 + 0.5;
        const out = (lumps * 0.42 + rough() * rough() * 0.38 - 0.08) * bite;
        const slide = (rough() - 0.5) * 0.35 * bite;
        return put(x + (ox / len) * out, j === 0 || j === section.length - 1 ? y : y + (oy / len) * out, clamp(along + slide, 0, LONG));
      }));
    }
    for (let i = 0; i < ALONG; i++) for (let j = 0; j < rows[0].length - 1; j++) { const a = rows[i][j], b = rows[i + 1][j], d = rows[i][j + 1], e = rows[i + 1][j + 1]; idx.push(a, b, d, d, b, e); }
    // stalactites high in the corners, clear of the riding line
    for (let k = 0; k < 70; k++) {
      const along = 2 + rough() * (LONG - 4), a = Math.PI * (rough() < 0.5 ? 0.16 + rough() * 0.2 : 0.64 + rough() * 0.2);
      const x = Math.cos(a) * (half + 0.12), y = SPRING + Math.sin(a) * (height - SPRING + 0.12), r = 0.09 + rough() * 0.16, drop = 0.25 + rough() * rough() * 0.8;
      const ring = [0, 1, 2, 3, 4].map((n) => put(x + Math.cos(n * 1.257) * r, y + 0.1, along + Math.sin(n * 1.257) * r)), tip = put(x * 0.97, y - drop, along);
      for (let n = 0; n < 5; n++) idx.push(ring[n], ring[(n + 1) % 5], tip);
    }
  });
  const shell = new THREE.Mesh(walls, new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide, vertexShader: VERT, fragmentShader: `${GLSL}${NOISE}
varying vec3 vL; varying float vBore;
void main(){
  // each triangle is a chiselled facet: its normal comes from how position changes across the screen
  vec3 n = normalize(cross(dFdx(vL), dFdy(vL)));
  if (dot(n, vec3(-vL.x, 1.8 - vL.y, 0.0)) < 0.0) n = -n;
  vec2 q = vec2(vL.z, atan(vL.x, vL.y - 1.8) * 2.8);
  // the face is broken into blocks: jittered cells, each tilted its own way, with a crack between
  vec2 bq = q * vec2(0.85, 1.25) + (vec2(tn(q * 1.7), tn(q * 1.7 + 31.0)) - 0.5) * 0.7, cell = floor(bq), f = fract(bq);
  float first = 8.0, second = 8.0; vec2 id = vec2(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = cell + vec2(x, y), at = vec2(x, y) + vec2(th(c + vBore * 7.0), th(c + 19.0)) - f;
    float d = dot(at, at);
    if (d < first) { second = first; first = d; id = c; } else if (d < second) second = d;
  }
  float crack = smoothstep(0.0, max(0.09, fwidth(second - first)), second - first);
  float grain = tn(q * 6.0 + vBore * 9.0) * 0.6 + tn(q * 17.0) * 0.4, blotch = tn(q * 0.45 + vBore * 31.0);
  n = normalize(n + (vec3(th(id), th(id + 3.0), th(id + 5.0)) - 0.5) * 0.75 + (vec3(tn(q * 7.0), tn(q * 7.0 + 7.0), tn(q * 7.0 + 13.0)) - 0.5) * 0.45);
  // dark, dull stone so that the colour comes from the lamps
  vec3 rock = mix(vec3(0.135, 0.105, 0.105), vec3(0.27, 0.215, 0.19), smoothstep(0.25, 0.75, blotch));
  rock *= (0.55 + 0.75 * grain) * (0.75 + 0.5 * th(id + 11.0)) * mix(0.58, 1.0, crack);
  // daylight reaching a little way in from either mouth
  float day = exp(-vL.z / 3.5) + exp(-(${LONG.toFixed(1)} - vL.z) / 3.5);
  vec3 glow = lamps(vL, n, vBore);
  vec3 light = glow * 13.0 + vec3(0.55, 0.45, 0.4) * day * (0.5 + 0.5 * max(0.0, n.y)) + 0.035;
  // a few damp flecks catch the lamps
  vec3 col = rock * light + glow * smoothstep(0.82, 0.95, tn(q * 23.0)) * 0.35;
  gl_FragColor = vec4(col, 1.0);
}` }));
  group.add(shell);

  // the lamps themselves: rough crystals set in the walls, glowing in their own colour
  const bulbPos = [], bulbK = [], bulbBore = [];
  const crystal = new THREE.OctahedronGeometry(1, 0).toNonIndexed().attributes.position;
  bores.forEach((c, bore) => {
    for (let k = 0; k < Math.floor(LONG / LAMP); k++) {
      const x = c + (k % 2 ? LAMP_X + 0.28 : -LAMP_X - 0.28), along = (k + 0.5) * LAMP;
      for (const [dx, dy, dz, r] of [[0, 0, 0, 0.12], [0, -0.17, 0.17, 0.075], [0, 0.12, -0.15, 0.06]]) {
        for (let i = 0; i < crystal.count; i++) {
          bulbPos.push(...at(s0 + along + dz + crystal.getZ(i) * r, x + dx + crystal.getX(i) * r * 0.8, LAMP_Y + dy + crystal.getY(i) * r * 1.7));
          bulbK.push(k); bulbBore.push(bore);
        }
      }
    }
  });
  const bulbs = new THREE.BufferGeometry();
  bulbs.setAttribute('position', new THREE.Float32BufferAttribute(bulbPos, 3)); bulbs.setAttribute('lamp', new THREE.Float32BufferAttribute(bulbK, 1)); bulbs.setAttribute('bore', new THREE.Float32BufferAttribute(bulbBore, 1));
  group.add(new THREE.Mesh(bulbs, new THREE.ShaderMaterial({ uniforms, side: THREE.DoubleSide,
    vertexShader: 'attribute float lamp; attribute float bore; varying float vK; varying float vBore; void main(){ vK = lamp; vBore = bore; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
    fragmentShader: `${GLSL}
varying float vK; varying float vBore;
void main(){ gl_FragColor = vec4(lampColour(vBore, vK) * 1.7 + 0.04, 1.0); }` })));

  // the snow inside: shaded by the rock overhead, then washed by the lamps. The shader's alpha is how
  // much to darken; the frame's own alpha (the sun-shaft mask) is left alone
  const floor = surfaces((bore, c, put, idx) => {
    const rows = [];
    for (let i = 0; i <= 56; i++) { const along = -4 + (i / 56) * (LONG + 8); rows.push(Array.from({ length: 7 }, (_, j) => put(-half + (j / 6) * half * 2, 0.09, along))); }
    for (let i = 0; i < 56; i++) for (let j = 0; j < 6; j++) { const a = rows[i][j], b = rows[i + 1][j], d = rows[i][j + 1], e = rows[i + 1][j + 1]; idx.push(a, b, d, d, b, e); }
  });
  const spill = new THREE.Mesh(floor, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    vertexShader: VERT, fragmentShader: `${GLSL}
varying vec3 vL; varying float vBore;
void main(){
  float inside = smoothstep(-4.0, 3.0, vL.z) * (1.0 - smoothstep(${(LONG - 3).toFixed(1)}, ${(LONG + 4).toFixed(1)}, vL.z));
  gl_FragColor = vec4(lamps(vL, vec3(0.0, 1.0, 0.0), vBore) * 1.7 * inside, 0.84 * inside);
}`,
  }));
  spill.renderOrder = 2; group.add(spill);

  // one light that rides along inside, so the snow and the rider take on the colour. It is always in
  // the scene (dark outside): adding and removing lights would make every material recompile
  const lamp = new THREE.PointLight(0xffffff, 0, 16, 1.3); group.add(lamp);
  const mid = t.pointSD((s0 + s1) / 2, 0);

  return {
    update(time, camera) {
      uniforms.uTime.value = time % 600;
      lamp.intensity = 0;
      if (!camera || Math.hypot(camera.position.x - mid.x, camera.position.z - mid.z) > (s1 - s0) / 2 + 20) return;
      const sd = t.sdAt(camera.position.x, camera.position.z);
      const inside = smoothstep(s0 - 8, s0 + 4, sd.s) * (1 - smoothstep(s1 - 6, s1 + 3, sd.s));
      if (inside <= 0) return;
      const s = clamp(sd.s + 5, s0 + 1, s1 - 1), d = bores.reduce((a, b) => (Math.abs(b - sd.d) < Math.abs(a - sd.d) ? b : a));
      lamp.position.set(...at(s, d, 2.6));
      // the colour of whichever lamp is just ahead
      const [a, b] = COLOURS[bores.indexOf(d)], mix = lampMix(time % 600, Math.floor((s - s0) / LAMP));
      lamp.color.setRGB(lerp(a[0], b[0], mix), lerp(a[1], b[1], mix), lerp(a[2], b[2], mix));
      lamp.intensity = 14 * inside;
    },
  };
}
