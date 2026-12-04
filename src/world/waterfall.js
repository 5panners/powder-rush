// A waterfall coming off the canyon rim, down three rock ledges and into the frozen lake: streaked
// water sheets that follow the wall's own stepped profile, boulders it breaks round, an open plunge
// pool, spray, and glints that twinkle where the sun catches it.
import * as THREE from 'three';
import { mulberry32, lerp, clamp } from '../util/math.js';
import { FALLS, fallsOff, FALL_LEDGES } from './canyonLayout.js';

// rocks: boulders (added to `solid`, to be merged); water: { flat, falls } shader materials
export function buildFalls(t, group, solid, props, rockMat, boulderGeometry, water) {
  const rand = mulberry32(733);
  const side = FALLS.side, mid = (FALLS.s0 + FALLS.s1) / 2, wide = FALLS.s1 - FALLS.s0;
  const base = (() => { const p = t.pointSD(mid, side * (t.widthAt(mid) - 1)); return t.heightAt(p.x, p.z); })();
  const top = Math.max(18, t.rimAt(mid)) - 0.2;
  const at = (s, off, y) => { const p = t.pointSD(s, side * (t.widthAt(s) + off)); return new THREE.Vector3(p.x, y, p.z); };

  // a ribbon of water from the rim to the pool. `out` is how far it stands clear of the rock
  const ribbon = (s, width, out, h0, h1, wobble) => {
    const ROWS = 110, COLS = 7, pos = [], uv = [], idx = [], line = [];
    let run = 0, prev = null;
    for (let r = 0; r < ROWS; r++) {
      const u = r / (ROWS - 1), h = lerp(h1, h0, u);
      // water leaves each lip in an arc, so it hangs clear of the face below
      let arc = 0;
      for (const ledge of FALL_LEDGES) { const below = ledge - h; if (below > 0 && below < 4) arc = Math.max(arc, Math.sin(Math.min(1, below / 4) * Math.PI) * 0.9); }
      const off = fallsOff(h) - out - arc;
      const here = new THREE.Vector2(off, h);
      if (prev) run += here.distanceTo(prev);
      prev = here;
      line.push([off, h, run, u]);
    }
    for (const [off, h, along, u] of line) for (let c = 0; c < COLS; c++) {
      const v = c / (COLS - 1), spread = width * (0.65 + 0.35 * u);
      const q = at(s + (v - 0.5) * spread + Math.sin(h * 0.7 + s) * wobble, off - Math.sin(v * Math.PI) * 0.18, base + h);
      pos.push(q.x, q.y, q.z); uv.push(along, v);
    }
    for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) { const a = r * COLS + c; idx.push(a, a + COLS, a + 1, a + 1, a + COLS, a + COLS + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
    const m = new THREE.Mesh(g, water.falls); m.renderOrder = 4; group.add(m);
    return line;
  };
  ribbon(mid, wide * 0.4, 0.85, 0.05, top, 0.5);
  ribbon(mid - wide * 0.27, wide * 0.17, 0.95, 0.05, top, 0.9);
  ribbon(mid + wide * 0.25, wide * 0.21, 0.8, 0.05, top * 0.98, 0.7);
  ribbon(mid + wide * 0.04, wide * 0.16, 1.35, 0.05, FALL_LEDGES[2] + 0.4, 0.3);
  ribbon(mid - wide * 0.1, wide * 0.55, 1.15, 0.05, FALL_LEDGES[0] + 0.5, 0.2);        // fanning out over the last step
  for (const ledge of [...FALL_LEDGES]) ribbon(mid + (rand() - 0.5) * 3, wide * 0.7, 1.05, ledge - 2.4, ledge + 0.3, 0.2);

  // boulders on the ledges and down the flanks, for the water to break round
  const geos = [11, 12, 13].map((i) => boulderGeometry(i, 3));
  const rock = (s, off, y, r) => {
    const m = new THREE.Mesh(geos[(rand() * 3) | 0], rockMat);
    m.position.copy(at(s, off, y)); m.scale.set(r * (0.9 + rand() * 0.5), r * (0.7 + rand() * 0.4), r); m.rotation.set(rand() * 0.5, rand() * 6.3, rand() * 0.5);
    m.castShadow = m.receiveShadow = true; m.userData.bare = Math.abs(s - mid) < wide / 2 + 0.5; solid.add(m); return m;
  };
  for (const ledge of FALL_LEDGES) {
    for (let i = 0; i < 9; i++) { const s = FALLS.s0 - 4 + rand() * (wide + 8); rock(s, fallsOff(ledge) - 0.7 - rand() * 0.5, base + ledge - 0.5 + rand() * 0.4, 0.45 + rand() * 0.75); }
    for (const e of [-1, 1]) rock(mid + e * (wide / 2 + 0.6), fallsOff(ledge) - 0.9, base + ledge - 0.8, 1.5 + rand() * 0.8);
  }
  for (let i = 0; i < 16; i++) { const e = i % 2 ? 1 : -1; rock(mid + e * (wide / 2 - 0.5 + rand() * 3), 0.4 + rand() * 2, base + rand() * 13, 0.8 + rand() * 1.3); }

  // the plunge pool: black open water the falls keep from freezing, ringed with snowy rocks
  const R = 6.8, pool = [], puv = [], pidx = [], NR = 9, NA = 40;
  for (let i = 0; i <= NR; i++) for (let j = 0; j <= NA; j++) {
    const r = (i / NR) * R, a = (j / NA) * Math.PI;
    const s = mid + Math.cos(a) * r * 1.35, off = 1.2 - Math.sin(a) * r;
    const p = t.pointSD(s, side * (t.widthAt(s) + off));
    pool.push(p.x, base + 0.09, p.z); puv.push(r * 2.4, j / NA);
  }
  for (let i = 0; i < NR; i++) for (let j = 0; j < NA; j++) { const a = i * (NA + 1) + j; pidx.push(a, a + NA + 1, a + 1, a + 1, a + NA + 1, a + NA + 2); }
  const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pool, 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(puv, 2)); pg.setIndex(pidx);
  const pm = new THREE.Mesh(pg, water.flat); pm.renderOrder = 3; group.add(pm);
  for (let j = 0; j <= 17; j++) {
    const a = (j / 17) * Math.PI, rr = R + 0.2 + rand() * 0.5, s = mid + Math.cos(a) * rr * 1.35, off = 1.2 - Math.sin(a) * rr, r = 0.55 + rand() * 0.7;
    rock(s, off, base + r * 0.2, r);
    const p = t.pointSD(s, side * (t.widthAt(s) + off)); props.colliderAt(p.x, p.z, r * 0.9);
  }

  // spray boiling up at the foot and off each ledge
  const puff = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    for (let i = 0; i < 44; i++) { const px = 34 + rand() * 60, py = 40 + rand() * 50, r = 9 + rand() * 24, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.25)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; return tex;
  })();
  const sprays = [];
  const spray = (s, off, h, size, opacity, rise) => {
    const m = new THREE.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, opacity, color: 0xeef6ff });
    const sp = new THREE.Sprite(m); sp.position.copy(at(s, off, base + h)); sp.renderOrder = 111; group.add(sp);
    sprays.push({ sp, y: sp.position.y, size, opacity, rise, ph: rand() });
  };
  for (let i = 0; i < 22; i++) spray(mid + (rand() - 0.5) * wide, -0.6 - rand() * 3, 0.3 + rand() * 0.8, 2.5 + rand() * 4, 0.55, 2.4);
  for (const ledge of FALL_LEDGES) for (let i = 0; i < 6; i++) spray(mid + (rand() - 0.5) * wide * 0.7, fallsOff(ledge) - 1.8, ledge - 2.6 + rand(), 1.8 + rand() * 2.2, 0.38, 1);

  // glints: tiny four-point stars that flare and die
  const N = 700, pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let q;
    if (i < 460) { const h = rand() * top; q = at(mid + (rand() - 0.5) * wide * 0.85, fallsOff(h) - 1.2 - rand() * 0.8, base + h); }
    else { const r = 3 + rand() * rand() * 26, a = rand() * Math.PI, s = mid + Math.cos(a) * r * 1.3, off = Math.min(-0.5, 1.2 - Math.sin(a) * r), p = t.pointSD(s, side * clamp(t.widthAt(s) + off, -40, 40)); q = new THREE.Vector3(p.x, t.heightAt(p.x, p.z) + 0.18, p.z); }
    pos[i * 3] = q.x; pos[i * 3 + 1] = q.y; pos[i * 3 + 2] = q.z; seed[i] = rand();
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); sg.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const uniforms = { uTime: { value: 0 }, uAmount: { value: 1 } };
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.CustomBlending,
    blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: `attribute float seed; uniform float uTime; varying float vA;
void main(){
  float tw = pow(max(0.0, sin(uTime * (1.6 + seed * 2.6) + seed * 91.0)), 14.0);
  vA = tw;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp((0.25 + 0.55 * fract(seed * 7.7)) * tw * 620.0 / -mv.z, 0.0, 26.0);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: `uniform float uAmount; varying float vA;
void main(){
  vec2 q = gl_PointCoord - 0.5;
  float core = smoothstep(0.22, 0.0, length(q));
  float rays = max(0.0, 1.0 - abs(q.x) * 22.0) * (1.0 - abs(q.y) * 2.0) + max(0.0, 1.0 - abs(q.y) * 22.0) * (1.0 - abs(q.x) * 2.0);
  gl_FragColor = vec4(vec3(1.0, 0.95, 0.82) * (core + rays * 0.6) * vA * uAmount * 1.6, 0.0);
}`,
  }));
  stars.renderOrder = 121; stars.frustumCulled = false; group.add(stars);

  const centre = at(mid, 0, base);
  return {
    update(time, light, sun, camera) {
      const near = !camera || Math.hypot(camera.position.x - centre.x, camera.position.z - centre.z) < 230;
      stars.visible = near; for (const s of sprays) s.sp.visible = near;
      if (!near) return;
      uniforms.uTime.value = time; uniforms.uAmount.value = 0.2 + 0.8 * sun;
      for (const s of sprays) {
        const u = (time * 0.28 * (s.rise > 1.5 ? 1.5 : 1) + s.ph) % 1;
        s.sp.position.y = s.y + u * s.rise;
        s.sp.scale.setScalar(s.size * (0.6 + u * 0.8));
        s.sp.material.opacity = s.opacity * Math.sin(u * Math.PI) * light;
      }
    },
  };
}
