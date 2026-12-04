// Rider heads: a sculpted face with painted skin, blinking eyes, hair, beards and headgear.
// Head frame: +x is the way the face looks, +y up, origin at the middle of the skull.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, clamp, lerp, smoothstep } from '../util/math.js';
import { fabricMaterial, gaiterTexture } from './gear.js';

const CY = 0.005;
const EYE = { x: 0.0662, y: 0.003, z: 0.0305, r: 0.0122 };
const TEX_Y0 = -0.135, TEX_Y1 = 0.125;      // height range covered by the skin texture
const V = (x, y, z) => new THREE.Vector3(x, y, z);
const g2 = (a, s) => Math.exp(-(a * a) / (s * s));

// n+1 samples from lo to hi, packed closer where density() is high
function warp(n, lo, hi, density) {
  const M = 400, acc = [0];
  for (let i = 0; i < M; i++) acc.push(acc[i] + density(lo + ((i + 0.5) / M) * (hi - lo)));
  const out = []; let k = 0;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * acc[M];
    while (k < M - 1 && acc[k + 1] < t) k++;
    out.push(lo + ((k + clamp((t - acc[k]) / (acc[k + 1] - acc[k]), 0, 1)) / M) * (hi - lo));
  }
  return out;
}

// grid surface: u runs round the head (azimuth), v runs downward; fn returns [x,y,z], optional uv and colour
function surface(us, vs, fn) {
  const nu = us.length, nv = vs.length, pos = new Float32Array(nu * nv * 3), uv = new Float32Array(nu * nv * 2), col = new Float32Array(nu * nv * 3).fill(1), idx = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const k = j * nu + i, o = fn(us[i], vs[j]);
    pos.set(o.p, k * 3); uv.set(o.uv || [i / (nu - 1), 1 - j / (nv - 1)], k * 2); if (o.c) col.set(o.c, k * 3);
  }
  for (let j = 0; j < nv - 1; j++) for (let i = 0; i < nu - 1; i++) { const p = j * nu + i; idx.push(p, p + 1, p + nu, p + 1, p + nu + 1, p + nu); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  // join the normals across the seam at the back
  const n = g.attributes.normal, a = V(0, 0, 0), b = V(0, 0, 0);
  if (Math.abs(us[nu - 1] - us[0] - Math.PI * 2) < 1e-3) for (let j = 0; j < nv; j++) {
    a.fromBufferAttribute(n, j * nu); b.fromBufferAttribute(n, j * nu + nu - 1); a.add(b).normalize();
    n.setXYZ(j * nu, a.x, a.y, a.z); n.setXYZ(j * nu + nu - 1, a.x, a.y, a.z);
  }
  return g;
}

// ---------- the face ----------
// skin surface in the direction (azimuth a from the nose, polar angle th from the crown)
function skinPoint(a, th, shape) {
  const c = Math.cos(th);
  const y = CY + (c > 0 ? 0.108 : 0.122) * c;
  const front = Math.cos(a) > 0;
  // below the eyes the front stays full down to the jaw instead of curving away like a ball
  const h = c >= 0 || !front ? Math.sin(th) : lerp(Math.sin(th), Math.sqrt(Math.max(0, 1 - Math.pow(-c, 3.4))), Math.min(1, Math.cos(a) * 1.6));
  let x = (front ? 0.092 : 0.098) * h * Math.cos(a);
  let z = 0.077 * h * Math.sin(a);
  z *= 1 - (0.3 - shape.jaw * 0.14) * smoothstep(0.0, 0.11, -y);
  if (!front) x *= 1 - 0.45 * smoothstep(0.02, 0.1, -y);       // nape tucks in to the neck
  const f = smoothstep(0.05, 0.45, Math.cos(a));
  if (f > 0) {
    const az = Math.abs(z);
    let d = 0;
    d += 0.0058 * g2(y - 0.023, 0.0095) * g2(az - 0.027, 0.028) * shape.brow;         // brow ridge
    d -= 0.0115 * g2(y - EYE.y, 0.0115) * g2(az - EYE.z, 0.0165);                       // eye sockets
    // nose: bridge, tip and nostrils
    const t = clamp((0.016 - y) / 0.046, 0, 1);
    const ridge = (0.002 + 0.0205 * Math.pow(t, 1.5)) * (y > -0.031 ? smoothstep(-0.0, 1, (0.026 - y) / 0.022) : g2(y + 0.031, 0.0066));
    d += ridge * shape.nose * g2(z, 0.0068 + t * 0.0026);
    d += 0.0092 * g2(y + 0.033, 0.0068) * g2(az - 0.0115, 0.0058);                      // wings
    d += 0.0048 * g2(y + 0.016, 0.017) * g2(az - 0.05, 0.019);                          // cheekbones
    d -= 0.0016 * g2(y + 0.044, 0.006) * g2(z, 0.0035);                                 // philtrum
    // mouth
    const wide = g2(z, 0.0215 * shape.mouth);
    d += 0.0036 * wide * g2(y + 0.051, 0.0075);
    d += (0.0058 * shape.lips) * g2(y + 0.0535, 0.0038) * g2(z, 0.0165);
    d -= 0.0046 * g2(y + 0.0592, 0.0021) * g2(z, 0.022);
    d += (0.0064 * shape.lips) * g2(y + 0.0655, 0.0048) * g2(z, 0.0158);
    d -= 0.0032 * g2(y + 0.077, 0.0055) * g2(z, 0.02);
    d += 0.0085 * shape.chin * g2(y + 0.095, 0.014) * g2(z, 0.024);                     // chin
    x += d * f;
  }
  return [x, y, z];
}

const texU = (a) => 0.5 + a / (Math.PI * 2);
const texV = (y) => (y - TEX_Y0) / (TEX_Y1 - TEX_Y0);

function skinGeometry(nu, nv, shape) {
  const us = warp(nu, -Math.PI, Math.PI, (a) => 1 + 3.2 * g2(a, 0.75));
  const vs = warp(nv, 0, Math.PI, (t) => 1 + 3.4 * g2(t - 1.84, 0.46));
  return surface(us, vs, (a, th) => {
    const p = skinPoint(a, th, shape), y = p[1], az = Math.abs(p[2]), f = Math.max(0, Math.cos(a));
    // baked shading where light would not reach
    let ao = 1 - f * (0.2 * g2(y - 0.006, 0.012) * g2(az - EYE.z, 0.017) + 0.16 * g2(y + 0.039, 0.0042) * g2(az, 0.014) + 0.09 * g2(y + 0.078, 0.007) * g2(az, 0.02));
    ao -= 0.3 * smoothstep(0.095, 0.115, -y);
    return { p, uv: [texU(a), texV(y)], c: [ao, ao * (0.985 + ao * 0.015), ao * (0.975 + ao * 0.025)] };
  });
}

// where a beard grows: its upper line along the cheeks, and how thick it is at any point (0 bare, 1 full)
const beardTop = (a) => { const t = Math.abs(a); return lerp(-0.0745, -0.05, smoothstep(0.24, 0.4, t)) + smoothstep(0.55, 1.4, t) * 0.024; };
const beardWeight = (a, y) => smoothstep(-0.009, 0.011, beardTop(a) - y) * (1 - smoothstep(1.0, 1.48, Math.abs(a)));

function skinTexture(skin, look, rand) {
  const W = 1024, H = 512, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d');
  const base = new THREE.Color(skin);
  const css = (mul, r = 0, g = 0, b = 0, a = 1) => { const c = base.clone().multiplyScalar(mul).convertLinearToSRGB(); return `rgba(${clamp(c.r * 255 + r, 0, 255) | 0},${clamp(c.g * 255 + g, 0, 255) | 0},${clamp(c.b * 255 + b, 0, 255) | 0},${a})`; };
  // pixel position of a point on the face, given its sideways offset and height
  const px = (z, y) => [texU(Math.asin(clamp(z / 0.078, -0.99, 0.99))) * W, (1 - texV(y)) * H];
  const blob = (z, y, rz, ry, colour) => {
    const [cx, cy] = px(z, y), rx = (rz / 0.078 / (Math.PI * 2)) * W, rr = (ry / (TEX_Y1 - TEX_Y0)) * H;
    x.save(); x.translate(cx, cy); x.scale(rx, rr);
    const gr = x.createRadialGradient(0, 0, 0, 0, 0, 1); gr.addColorStop(0, colour); gr.addColorStop(0.55, colour.replace(/[\d.]+\)$/, (m) => `${parseFloat(m) * 0.65})`)); gr.addColorStop(1, colour.replace(/[\d.]+\)$/, '0)'));
    x.fillStyle = gr; x.beginPath(); x.arc(0, 0, 1, 0, Math.PI * 2); x.fill(); x.restore();
  };
  x.fillStyle = css(1); x.fillRect(0, 0, W, H);
  // mottled skin and pores
  for (let i = 0; i < 2600; i++) { x.fillStyle = rand() < 0.5 ? css(0.85, 14, 0, 0, 0.07) : css(1.12, 0, 4, 0, 0.07); x.beginPath(); x.arc(rand() * W, rand() * H, 1 + rand() * 6, 0, 7); x.fill(); }
  for (let i = 0; i < 9000; i++) { x.fillStyle = css(0.6, 0, 0, 0, 0.12); x.fillRect(rand() * W, rand() * H, 1.4, 1.4); }
  // warmth from the cold: cheeks, nose tip, ears
  for (const s of [-1, 1]) { blob(s * 0.044, -0.022, 0.026, 0.019, css(0.95, 62, -8, -8, 0.4)); blob(s * 0.07, -0.012, 0.02, 0.026, css(0.95, 50, -10, -8, 0.3)); }
  blob(0, -0.028, 0.016, 0.012, css(0.95, 48, -8, -8, 0.4));
  // eye area, nostrils
  for (const s of [-1, 1]) {
    blob(s * EYE.z, 0.004, 0.019, 0.014, css(0.72, 8, -4, 0, 0.45));
    blob(s * 0.0072, -0.0368, 0.0046, 0.0024, 'rgba(45,16,12,0.85)');
    blob(s * 0.016, -0.034, 0.003, 0.007, css(0.7, 0, 0, 0, 0.35));
  }
  // lips
  const lip = css(0.8 - look.lipTone * 0.08, 34 + look.lipTone * 26, -14, -6, 0.92);
  const poly = (pts, fill) => { x.fillStyle = fill; x.beginPath(); const [sx, sy] = px(pts[0][0], pts[0][1]); x.moveTo(sx, sy); for (let i = 1; i < pts.length; i += 2) { const [cx, cy] = px(pts[i][0], pts[i][1]), [ex, ey] = px(pts[i + 1][0], pts[i + 1][1]); x.quadraticCurveTo(cx, cy, ex, ey); } x.fill(); };
  const mw = 0.0205 * look.shape.mouth;
  x.filter = 'blur(1.2px)';
  poly([[-mw, -0.0588], [-0.012, -0.0518], [-0.005, -0.0512], [0, -0.0536], [0.005, -0.0512], [0.012, -0.0518], [mw, -0.0588], [0, -0.0605], [-mw, -0.0588]], lip);
  poly([[-mw, -0.059], [0, -0.0585], [mw, -0.059], [0.011, -0.073], [0, -0.0722], [-0.011, -0.073], [-mw, -0.059]], lip);
  x.strokeStyle = 'rgba(70,24,22,0.85)'; x.lineWidth = 2.6; x.beginPath(); x.moveTo(...px(-mw, -0.0582)); x.quadraticCurveTo(...px(0, -0.0606 + look.smile * 0.001), ...px(mw, -0.0582)); x.stroke();
  x.filter = 'none';
  blob(0, -0.0662, 0.008, 0.0026, 'rgba(255,215,205,0.35)');
  // eyebrows, hair by hair
  const hairCss = (mul, a) => { const c = new THREE.Color(look.hairColor).multiplyScalar(mul).convertLinearToSRGB(); return `rgba(${c.r * 255 | 0},${c.g * 255 | 0},${c.b * 255 | 0},${a})`; };
  x.lineCap = 'round';
  for (const s of [-1, 1]) for (let i = 0; i < 150; i++) {
    const t = rand(), z = s * (0.011 + t * 0.037), y = 0.0198 + Math.sin(t * 2.5) * 0.0048 + (rand() - 0.5) * 0.0046 * look.browWeight * (1 - t * 0.6);
    x.strokeStyle = hairCss(0.55, 0.65); x.lineWidth = 1.5;
    x.beginPath(); x.moveTo(...px(z, y)); x.lineTo(...px(z + s * (0.004 + rand() * 0.003), y + 0.0022 * (1 - t * 2.2))); x.stroke();
  }
  if (look.freckles) for (let i = 0; i < 130; i++) { const z = (rand() - 0.5) * 0.095, y = -0.016 + (rand() - 0.5) * 0.022 - Math.abs(z) * 0.05; blob(z, y, 0.0006 + rand() * 0.0008, 0.0006 + rand() * 0.0008, css(0.5, 20, 0, -10, 0.6)); }
  // stubble or the shadow under a beard
  if (look.stubble > 0) for (let i = 0; i < 5200; i++) {
    const z = (rand() - 0.5) * 0.12, y = -0.043 - rand() * 0.07;
    if (Math.abs(z) < 0.021 && y > -0.075 && y < -0.049) continue;
    if (y > -0.062 && Math.abs(z) > 0.03 + (-0.043 - y) * 1.4) continue;
    x.fillStyle = hairCss(0.6, 0.45 * look.stubble); const [cx, cy] = px(z, y); x.fillRect(cx, cy, 1.6, 2.2);
  }
  if (look.beard === 'full' || look.beard === 'short') {
    const at = (a, y) => [texU(a) * W, (1 - texV(y)) * H];
    for (let i = 0; i < 1500; i++) {
      const a = (rand() - 0.5) * 3.1, y = -0.032 - rand() * 0.088, w = beardWeight(a, y + 0.002);
      if (w <= 0.02) continue;
      x.fillStyle = hairCss(0.7, 0.13 * w); x.beginPath(); x.arc(...at(a, y), 3 + rand() * 5, 0, 7); x.fill();
    }
    for (let i = 0; i < 11000; i++) {
      const a = (rand() - 0.5) * 3.1, y = -0.032 - rand() * 0.088, w = beardWeight(a, y + 0.005);
      if (rand() > w) continue;
      const [cx, cy] = at(a, y);
      x.strokeStyle = hairCss(0.4 + rand() * 0.8, 0.25 + 0.45 * w); x.lineWidth = 1.1;
      x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx + (rand() - 0.5) * 4, cy + 2 + rand() * 6); x.stroke();
    }
  }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

function eyeTexture(colour) {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 128; const x = cv.getContext('2d');
  x.fillStyle = '#cdc5c0'; x.fillRect(0, 0, 256, 128);
  const gr = x.createRadialGradient(128, 64, 12, 128, 64, 70); gr.addColorStop(0, 'rgba(190,120,110,0)'); gr.addColorStop(1, 'rgba(175,95,90,0.55)'); x.fillStyle = gr; x.fillRect(0, 0, 256, 128);
  const c = new THREE.Color(colour);
  const css = (m) => { const k = c.clone().multiplyScalar(m).convertLinearToSRGB(); return `rgb(${clamp(k.r, 0, 1) * 255 | 0},${clamp(k.g, 0, 1) * 255 | 0},${clamp(k.b, 0, 1) * 255 | 0})`; };
  const disc = (r, fill) => { x.fillStyle = fill; x.beginPath(); x.arc(128, 64, r, 0, 7); x.fill(); };
  disc(19.5, css(0.35)); disc(17.5, css(1.1));
  x.lineWidth = 1; for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; x.strokeStyle = i % 2 ? css(2) : css(0.55); x.beginPath(); x.moveTo(128 + Math.cos(a) * 8, 64 + Math.sin(a) * 8); x.lineTo(128 + Math.cos(a) * 16, 64 + Math.sin(a) * 16); x.stroke(); }
  disc(8, '#0a0808');
  x.fillStyle = 'rgba(255,255,255,0.95)'; x.beginPath(); x.arc(134, 57, 3.6, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// colour every vertex of a geometry, keeping only what merging needs
function tint(g, colour) {
  const c = new THREE.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const place = (g, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => g.applyMatrix4(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(sx, sy, sz)));
const tube = (points, r, segs = 40, sides = 6, closed = false) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, closed), segs, r, sides, closed);

// a lock of hair: a tapered ribbon along a curve
function lock(out, pts, width, colour, side, N = 5) {
  const curve = new THREE.CatmullRomCurve3(pts), pos = [], col = [], uv = [], idx = [];
  const c = new THREE.Color(colour), p = V(0, 0, 0), t = V(0, 0, 0), w = V(0, 0, 0), nrm = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N; curve.getPoint(u, p); curve.getTangent(u, t);
    w.crossVectors(t, side).normalize();
    const half = width * (1 - u * u * 0.85) * 0.5, k = 0.62 + u * 0.55;
    const nn = V(0, 0, 0).crossVectors(w, t).normalize(); if (nn.dot(V(p.x, p.y - CY, p.z)) < 0) nn.negate();
    for (const s of [-1, 0, 1]) { pos.push(p.x + w.x * half * s + nn.x * (s ? 0 : half * 0.45), p.y + w.y * half * s + nn.y * (s ? 0 : half * 0.45), p.z + w.z * half * s + nn.z * (s ? 0 : half * 0.45)); const m = k * (s ? 0.8 : 1.1); col.push(c.r * m, c.g * m, c.b * m); uv.push(0, 0); nrm.push(nn.x + w.x * s * 0.5, nn.y + w.y * s * 0.5, nn.z + w.z * s * 0.5); }
  }
  for (let i = 0; i < N; i++) { const a = i * 3, b = a + 3; idx.push(a, a + 1, b, a + 1, b + 1, b, a + 1, a + 2, b + 1, a + 2, b + 2, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); out.push(g);
}

// a point just off the scalp
const scalp = (a, th, lift, shape) => { const p = skinPoint(a, th, shape); const v = V(p[0], p[1] - CY, p[2]); v.multiplyScalar(1 + lift / v.length()); v.y += CY; return v; };

// lower edge of the hair round the head
const hairline = (a) => { const t = Math.abs(a) / Math.PI; return t < 0.28 ? 0.07 - t * 0.04 : t < 0.5 ? lerp(0.059, 0.018, (t - 0.28) / 0.22) : lerp(0.018, -0.055, (t - 0.5) / 0.5); };

function hairGeometry(look, rand) {
  const out = [], shape = look.shape, col = look.hairColor, j = (s) => (rand() - 0.5) * s;
  // scalp cap, ridged so it catches light in strands
  const us = warp(64, -Math.PI, Math.PI, () => 1);
  const cap = surface(us, warp(16, 0, 1, () => 1), (a, t) => {
    const edge = Math.acos(clamp((hairline(a) - CY) / (hairline(a) > CY ? 0.108 : 0.122), -1, 1));
    const th = t * edge, ridge = Math.sin(a * 37 + Math.sin(th * 9) * 2) * 0.0011;
    const v = scalp(a, th, (look.hair === 'curly' && look.gear !== 'beanie' ? 0.009 : 0.0035) * (1 - Math.pow(t, 6)) + 0.0006 + ridge * (1 - t * t), shape);
    const c = new THREE.Color(col).multiplyScalar(0.7 + (ridge > 0 ? 0.25 : 0) + rand() * 0.1);
    return { p: [v.x, v.y, v.z], c: [c.r, c.g, c.b] };
  });
  out.push(cap);
  const sideVec = (a) => V(-Math.sin(a), 0, Math.cos(a));
  const shade = () => new THREE.Color(col).multiplyScalar(0.75 + rand() * 0.55);
  // locks hanging from the hairline
  const fall = (a0, a1, n, len, flare, width, streak) => {
    for (let i = 0; i < n; i++) {
      const a = lerp(a0, a1, (i + rand()) / n), y = hairline(a) + 0.02 + j(0.012);
      const root = scalp(a, Math.acos(clamp((y - CY) / 0.11, -1, 1)), 0.007, shape), out2 = V(Math.cos(a), 0, Math.sin(a));
      const l = len * (0.75 + rand() * 0.4);
      const mid = root.clone().addScaledVector(out2, 0.013 + flare * 0.4).add(V(j(0.008), -l * 0.45, j(0.008)));
      const end = root.clone().addScaledVector(out2, flare + j(0.012)).add(V(j(0.012), -l, j(0.012)));
      lock(out, [root, mid, end], width * (0.7 + rand() * 0.6), streak && i % 5 === 0 ? streak : shade(), sideVec(a));
    }
  };
  if (look.hair === 'ponytail') {
    const tie = V(-0.108, -0.012, 0);
    for (let i = 0; i < 90; i++) {
      const r = Math.sqrt(rand()) * 0.03, t = rand() * 6.28, ox = Math.cos(t) * r, oz = Math.sin(t) * r;
      lock(out, [V(-0.09, -0.005 + ox * 0.4, oz * 0.5), tie.clone().add(V(-0.026, 0.002 + ox * 0.6, oz * 0.8)), V(-0.17 + ox + j(0.015), -0.075 + j(0.02), oz * 1.6), V(-0.165 + ox + j(0.03), -0.16 + j(0.06), oz * 1.3 + j(0.02))], 0.011, shade(), V(0, 0, 1));
    }
    out.push(tint(place(new THREE.TorusGeometry(0.019, 0.0065, 8, 18), -0.108, -0.012, 0, 0, Math.PI / 2, 0), look.tie));
    for (const s of [-1, 1]) fall(s * 1.02, s * 1.5, 26, 0.1, 0.008, 0.0095);
    fall(-0.6, 0.2, 26, 0.032, 0.012, 0.009);
  } else if (look.hair === 'bob') {
    for (const s of [-1, 1]) fall(s * 0.98, s * Math.PI, 90, 0.105, 0.012, 0.013);
    fall(-0.6, 0.6, 26, 0.036, 0.012, 0.009);
  } else if (look.hair === 'short') {
    fall(-0.75, 0.75, 40, 0.02, 0.012, 0.008);
    for (const s of [-1, 1]) fall(s * 1.0, s * Math.PI, 45, 0.028, 0.006, 0.01);
  } else if (look.hair === 'shaggy') {
    for (const s of [-1, 1]) fall(s * 0.95, s * Math.PI, 80, 0.082, 0.02, 0.012);
    fall(-0.7, 0.7, 30, 0.04, 0.018, 0.009);
  } else if (look.hair === 'curly') {
    // tight curls; under a hat only the ones below its edge
    for (let i = 0; i < 700; i++) {
      const a = j(Math.PI * 2), edge = Math.acos(clamp((hairline(a) - CY) / 0.115, -1, 1)), th = Math.sqrt(rand()) * edge;
      const v = scalp(a, th, 0.004 + rand() * 0.004, shape), r = 0.0032 + rand() * 0.0022;
      if (look.gear === 'beanie' && v.y > beanieEdge(a) - 0.007) continue;
      out.push(tint(place(new THREE.TorusGeometry(r, r * 0.45, 3, 6, 4.6), v.x, v.y, v.z, j(6), j(6), j(6)), shade()));
    }
  } else if (look.hair === 'sweep') {
    for (let i = 0; i < 80; i++) {
      const z = j(0.11), a = Math.asin(clamp(z / 0.078, -0.9, 0.9));
      const root = scalp(a, Math.acos(clamp((hairline(a) + 0.006 - CY) / 0.11, -1, 1)), 0.004, shape);
      lock(out, [root, V(root.x * 0.92 + j(0.008), root.y + 0.05, root.z * 1.05), V(0.002, 0.136 + j(0.012), z * 1.3), V(-0.08, 0.106 + j(0.015), z * 1.35)], 0.012, shade(), V(0, 0, 1));
    }
    for (const s of [-1, 1]) fall(s * 1.1, s * Math.PI, 70, 0.12, 0.028, 0.014);
  } else if (look.hair === 'spikes') {
    fall(-0.15, 0.8, 24, 0.06, 0.022, 0.011, look.tie);
    for (const s of [-1, 1]) fall(s * 1.0, s * Math.PI, 40, 0.055, 0.016, 0.011, look.tie);
  }
  return mergeGeometries(out.map((g) => g.index ? g.toNonIndexed() : g));
}

function beardGeometry(look, rand, skin) {
  const parts = [], base = [], shape = look.shape, col = look.hairColor;
  const sideVec = (a) => V(-Math.sin(a), 0, Math.cos(a));
  if (look.beard === 'full' || look.beard === 'short') {
    const full = look.beard === 'full';
    const at = (a, y, lift) => scalp(a, Math.acos(clamp((y - CY) / 0.122, -1, 1)), lift, shape);
    // how far the beard stands off the face: nothing at its edges, most over the chin
    const depth = (a, y) => (full ? 0.0095 : 0.0024) * smoothstep(0, 0.026, beardTop(a) - y) * (1 - smoothstep(0.7, 1.4, Math.abs(a))) * (1 - 0.7 * smoothstep(-0.103, -0.118, y));
    // a mat underneath so skin does not show through the thick part; its edges sink just under the skin
    const mat = surface(warp(48, -1.4, 1.4, () => 1), warp(18, 0, 1, () => 1), (a, t) => {
      const y = lerp(beardTop(a) - 0.002, -0.117, t), d = depth(a, y), v = at(a, y, d > 0.0004 ? d * (0.8 + rand() * 0.35) : -0.0006);
      const c = new THREE.Color(col).multiplyScalar(0.55 + rand() * 0.4).lerp(new THREE.Color(skin), 0.4 * (1 - smoothstep(0, 0.45, d / (full ? 0.0095 : 0.0024))));
      return { p: [v.x, v.y, v.z], c: [c.r, c.g, c.b] };
    });
    base.push(mat.toNonIndexed());
    // hairs thin out, shorten and take on some skin colour toward the edges
    const n = full ? 1500 : 800;
    for (let i = 0; i < n; i++) {
      const a = (rand() - 0.5) * 2.9, y = lerp(beardTop(a) + 0.006, -0.115, rand()), w = beardWeight(a, y);
      if (rand() > 0.15 + w) continue;
      const root = at(a, y, depth(a, y) * 0.75), out = V(Math.cos(a), -0.1, Math.sin(a)).normalize();
      const len = (full ? 0.006 + rand() * 0.008 + (y < -0.095 ? 0.006 : 0) : 0.0028 + rand() * 0.0028) * (0.35 + 0.65 * w);
      const j = () => (rand() - 0.5) * 0.006 * w;
      const c = new THREE.Color(col).multiplyScalar(0.55 + rand() * 0.8).lerp(new THREE.Color(skin), (1 - w) * 0.45);
      lock(parts, [root, root.clone().addScaledVector(out, len * 0.25).add(V(j(), -len * 0.55, j())), root.clone().addScaledVector(out, len * 0.25).add(V(j(), -len, j()))], (full ? 0.0036 : 0.0024) * (0.4 + 0.6 * w), c, sideVec(a), 2);
    }
  }
  if (look.beard === 'full' || look.beard === 'moustache') {
    const big = look.beard === 'moustache';
    // hairs lie along a line above the lip and only turn downward once past the corners of the mouth
    const reach = big ? 0.46 : 0.38;
    const lineY = (t) => -0.0478 - smoothstep(0.2, 0.36, t) * 0.0095 - (big ? smoothstep(0.34, 0.46, t) * 0.017 : 0);
    const at = (a, y, lift) => scalp(a, Math.acos(clamp((y - CY) / 0.122, -1, 1)), lift, shape);
    for (let i = 0; i < (big ? 260 : 320); i++) {
      const s = rand() < 0.5 ? -1 : 1, t0 = Math.pow(rand(), 1.2) * (reach - 0.09), t1 = t0 + 0.07 + rand() * 0.07, off = (rand() - 0.5) * 0.0042;
      const point = (t, lift, up) => at(s * Math.min(t, reach), lineY(Math.min(t, reach)) + off + up, lift);
      lock(parts, [point(t0, 0.0024, 0.0016), point((t0 + t1) / 2, 0.0052, 0), point(t1, 0.004, -0.0006)], big ? 0.0042 : 0.0038, new THREE.Color(col).multiplyScalar(0.65 + rand() * 0.7), V(0, 1, 0), 3);
    }
  }
  const join = (list) => list.length ? mergeGeometries(list.map((g) => g.index ? g.toNonIndexed() : g)) : null;
  return { base: join(base), hairs: join(parts) };
}

function browGeometry(look, rand) {
  const out = [], base = new THREE.Color(look.hairColor).multiplyScalar(0.6);
  for (const s of [-1, 1]) for (let i = 0; i < 56; i++) {
    const t = i / 56, z = s * (0.012 + t * 0.036), y = 0.0192 + Math.sin(t * 2.5) * 0.0048 + (rand() - 0.5) * 0.0034 * look.browWeight * (1 - t * 0.6);
    const on = (zz, yy) => { const th = Math.acos(clamp((yy - CY) / 0.108, -1, 1)); const a = Math.asin(clamp(zz / (0.077 * Math.sin(th)), -0.98, 0.98)); return scalp(a, th, 0.0009, look.shape); };
    const root = on(z, y), end = on(z + s * 0.0065, y + 0.0024 * (1 - t * 2.2));
    lock(out, [root, root.clone().lerp(end, 0.5), end], 0.0016 * look.browWeight * (1 - t * 0.45), base.clone().multiplyScalar(0.8 + rand() * 0.5), V(0, 1, 0), 2);
  }
  return mergeGeometries(out);
}

// ---------- headgear ----------
// a shell over the skull whose lower edge height varies round the head
function dome(r, cy, edgeY, nu, nv, off = 0) {
  const us = warp(nu, -Math.PI, Math.PI, () => 1);
  return surface(us, warp(nv, 0, 1, () => 1), (a, t) => {
    const edge = Math.acos(clamp((edgeY(a) - cy) / r[1], -1, 1)), th = t * edge;
    return { p: [off + r[0] * Math.sin(th) * Math.cos(a), cy + r[1] * Math.cos(th), r[2] * Math.sin(th) * Math.sin(a)] };
  });
}
const rimPoints = (r, cy, edgeY, off = 0, n = 48) => Array.from({ length: n }, (_, i) => {
  const a = (i / n) * Math.PI * 2 - Math.PI, th = Math.acos(clamp((edgeY(a) - cy) / r[1], -1, 1));
  return V(off + r[0] * Math.sin(th) * Math.cos(a), cy + r[1] * Math.cos(th), r[2] * Math.sin(th) * Math.sin(a));
});
const byAngle = (stops) => (a) => { const t = Math.abs(a) / Math.PI; for (let i = 1; i < stops.length; i++) if (t <= stops[i][0]) return lerp(stops[i - 1][1], stops[i][1], smoothstep(stops[i - 1][0], stops[i][0], t)); return stops[stops.length - 1][1]; };

const HR = [0.119, 0.118, 0.104], HC = 0.026, HX = -0.005;
const helmetEdge = byAngle([[0, 0.052], [0.24, 0.043], [0.4, -0.012], [0.5, -0.04], [0.62, -0.036], [1, -0.045]]);

function helmetGeometry(c) {
  const soft = new THREE.Color(c.helmet).multiplyScalar(0.45);
  const parts = [
    tint(dome(HR, HC, helmetEdge, 60, 20, HX), c.helmet),
    tint(tube(rimPoints(HR, HC, helmetEdge, HX), 0.0058, 72, 6, true), soft),
    tint(dome(HR.map((v) => v * 0.955), HC, helmetEdge, 32, 8, HX).scale(1, 1, -1), 0x101114),   // liner seen from below
    // stripe over the crown
    tint(tube(Array.from({ length: 13 }, (_, i) => { const t = -1.0 + (i / 12) * 2.6; return V(HX - Math.sin(t) * HR[0] * 1.004, HC + Math.cos(t) * HR[1] * 1.004, 0); }), 0.0045, 24, 6).scale(1, 1, 2.4), c.accent),
  ];
  // vents
  for (const s of [-1, 1]) for (let k = 0; k < 3; k++) {
    const th = 0.5 + k * 0.17, a = s * (0.75 + k * 0.1);
    const p = V(HX + HR[0] * Math.sin(th) * Math.cos(a), HC + HR[1] * Math.cos(th), HR[2] * Math.sin(th) * Math.sin(a));
    const m = new THREE.Matrix4().lookAt(p, V(HX, HC, 0), V(0, 1, 0));
    parts.push(tint(new THREE.CapsuleGeometry(0.0042, 0.026, 2, 6).rotateZ(Math.PI / 2 - s * 0.5).applyMatrix4(m).translate(p.x, p.y, p.z), 0x0c0d10));
  }
  // padded ear covers and chin strap
  for (const s of [-1, 1]) {
    parts.push(tint(place(new THREE.SphereGeometry(1, 16, 10), -0.012, -0.022, s * 0.088, 0, 0, 0, 0.036, 0.045, 0.017), soft));
    parts.push(tint(place(new THREE.SphereGeometry(1, 14, 8), -0.012, -0.022, s * 0.0995, 0, 0, 0, 0.017, 0.022, 0.006), c.helmet));
    parts.push(tint(tube([V(-0.002, -0.048, s * 0.09), V(0.018, -0.088, s * 0.068), V(0.05, -0.118, s * 0.034), V(0.062, -0.124, 0)], 0.0042, 20, 5), 0x15161a));
  }
  parts.push(tint(place(new THREE.BoxGeometry(0.018, 0.012, 0.026), 0.062, -0.124, 0), 0x2a2c33));
  return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g));
}

const BR = [0.109, 0.128, 0.092], BC = 0.017;
const beanieEdge = byAngle([[0, 0.056], [0.25, 0.048], [0.5, 0.004], [1, -0.036]]);

function beanieGeometry(c, rand) {
  const main = new THREE.Color(c.helmet), alt = new THREE.Color(c.accent);
  const us = warp(120, -Math.PI, Math.PI, () => 1);
  const knit = surface(us, warp(24, 0, 1, () => 1), (a, t) => {
    const edge = Math.acos(clamp((beanieEdge(a) - BC) / BR[1], -1, 1)), th = t * edge;
    const folded = t > 0.76, rib = Math.sin(a * 48) * (folded ? 0.0018 : 0.0008) + Math.sin(t * 90) * 0.0004, grow = 1 + (folded ? 0.045 : 0) + rib / 0.1;
    const slouch = Math.pow(1 - t, 3) * 0.018;
    const col = (t > 0.5 && t < 0.62) || (t > 0.66 && t < 0.7) ? alt : main, k = 0.86 + (rib > 0 ? 0.2 : 0) + rand() * 0.06;
    return { p: [-0.006 - slouch + BR[0] * grow * Math.sin(th) * Math.cos(a), BC + BR[1] * Math.cos(th) * (1 + (folded ? 0.01 : 0)), BR[2] * grow * Math.sin(th) * Math.sin(a)], c: [col.r * k, col.g * k, col.b * k] };
  });
  const parts = [knit.toNonIndexed()];
  // bobble made of yarn ends
  for (let i = 0; i < 180; i++) {
    const d = V(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), o = V(-0.03, 0.158, 0);
    lock(parts, [o.clone().addScaledVector(d, 0.006), o.clone().addScaledVector(d, 0.018), o.clone().addScaledVector(d, 0.027 + rand() * 0.007)], 0.006, (i % 3 ? alt : main).clone().multiplyScalar(0.8 + rand() * 0.4), V(d.z, d.x, d.y), 2);
  }
  return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g));
}

// goggles are built round the helmet's centre so lifting them is a single turn
function goggleParts(c) {
  const R = [0.1255, 0, 0.1085], A = 1.12;
  const top = (a) => 0.032 - 0.012 * Math.pow(Math.abs(a) / A, 6);
  const bot = (a) => -0.026 + 0.02 * g2(a, 0.17) + 0.016 * Math.pow(Math.abs(a) / A, 4);
  const at = (a, y, grow = 1) => V(R[0] * grow * Math.cos(a), y - HC, R[2] * grow * Math.sin(a));
  const us = warp(32, -A, A, () => 1);
  const lens = surface(us, warp(6, 0, 1, () => 1), (a, t) => { const y = lerp(top(a), bot(a), t), p = at(a, y, 1 + 0.022 * Math.sin(t * Math.PI)); return { p: [p.x, p.y, p.z] }; });
  const edge = [...us.map((a) => at(a, top(a))), ...us.slice().reverse().map((a) => at(a, bot(a)))];
  const frame = mergeGeometries([
    tint(tube(edge, 0.0068, 80, 6, true), 0x14151a),
    tint(tube(edge.map((p) => V(p.x * 0.975, p.y, p.z * 0.975)), 0.0085, 56, 5, true), 0x3a3d45),        // foam behind the rim
    ...[-1, 1].map((s) => tint(place(new THREE.BoxGeometry(0.016, 0.034, 0.012), R[0] * Math.cos(A), 0.004 - HC, s * R[2] * Math.sin(A) * 1.02, 0, -s * 0.9, 0), c.accent)),
  ].map((g) => g.index ? g.toNonIndexed() : g));
  const sus = warp(28, A, Math.PI * 2 - A, () => 1);
  const strap = surface(sus, [0, 0.33, 0.66, 1], (a, t) => {
    const y = 0.026 - t * 0.032, p = at(a, y, 0.985), col = new THREE.Color(t > 0.2 && t < 0.8 ? c.accent : 0x15161a);
    return { p: [p.x, p.y, p.z], c: [col.r, col.g, col.b] };
  });
  return { lens, frame, strap };
}

// a few hundred triangles that read as the same hat and goggles from across the slope
function farGeometry(c, look) {
  const parts = [];
  const gear = look.gear === 'helmet' ? dome(HR, HC, helmetEdge, 20, 7, HX) : look.gear === 'beanie' ? dome(BR, BC, beanieEdge, 20, 7, -0.006) : null;
  if (gear) parts.push(tint(gear, c.helmet));
  else parts.push(tint(dome([0.1, 0.12, 0.088], CY, (a) => hairline(a) - 0.03, 20, 7), look.hairColor));
  const band = (from, to, y0, y1, grow, colour) => {
    const g = surface(warp(12, from, to, () => 1), [0, 1], (a, t) => ({ p: [HX + 0.127 * grow * Math.cos(a), lerp(y1, y0, t), 0.11 * grow * Math.sin(a)] }));
    parts.push(tint(g, colour));
  };
  band(-1.1, 1.1, 0.002, 0.056, 1, c.accent);
  band(1.1, Math.PI * 2 - 1.1, 0.022, 0.048, 0.97, 0x15161a);
  return mergeGeometries(parts.map((g) => g.index ? g.toNonIndexed() : g));
}

export function buildHead(rider) {
  const c = rider.colors, L = rider.look;
  const look = { lipTone: 0.3, smile: 1, browWeight: 1, stubble: 0, freckles: false, beard: null, tie: c.accent, ...L, shape: { jaw: 0.3, brow: 1, nose: 1, lips: 1, mouth: 1, chin: 1, ...L.shape } };
  const rand = mulberry32(rider.id.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0);
  const group = new THREE.Group(), near = [], mid = [];
  const add = (mesh, parent = group) => { parent.add(mesh); return mesh; };

  const skinMat = new THREE.MeshPhysicalMaterial({ map: skinTexture(c.skin, look, rand), vertexColors: true, roughness: 0.52, sheen: 0.35, sheenRoughness: 0.5, sheenColor: 0xff8a6a, clearcoat: 0.12, clearcoatRoughness: 0.45 });
  const high = add(new THREE.Mesh(skinGeometry(112, 96, look.shape), skinMat));
  const low = add(new THREE.Mesh(skinGeometry(24, 18, look.shape), skinMat));
  const plainSkin = new THREE.MeshStandardMaterial({ color: new THREE.Color(c.skin).multiplyScalar(0.93), roughness: 0.55 });
  // ears
  const ears = [];
  for (const s of [-1, 1]) {
    const e = (g) => ears.push(g.index ? g.toNonIndexed() : g);
    e(place(new THREE.TorusGeometry(0.0165, 0.0055, 6, 18), -0.01, -0.008, s * 0.077, 0, s * 0.28, -0.18, 0.78, 1.25, 1));
    e(place(new THREE.SphereGeometry(0.014, 10, 8), -0.01, -0.01, s * 0.0745, 0, s * 0.28, 0, 0.75, 1.3, 0.35));
    e(place(new THREE.SphereGeometry(0.0055, 10, 8), -0.002, -0.012, s * 0.0795));
  }

  // eyes, lids and lashes
  const eyeMat = new THREE.MeshPhysicalMaterial({ map: eyeTexture(look.eyes), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 });
  near.push(add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => new THREE.SphereGeometry(EYE.r, 20, 14).translate(EYE.x, EYE.y, s * EYE.z))), eyeMat)));
  const lidMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(c.skin).multiplyScalar(0.88), roughness: 0.5, side: THREE.DoubleSide });
  // a lid is the part of a slightly larger ball above (or below) a line, turned about the axis through both eyes
  const lidShell = (from, to) => new THREE.SphereGeometry(EYE.r * 1.075, 20, 6, Math.PI * 0.5, Math.PI, from, to - from);
  const lash = (th, r, thick, s) => tube(Array.from({ length: 11 }, (_, i) => { const ph = Math.PI * 0.5 + 0.35 + (i / 10) * (Math.PI - 0.7); return V(-r * Math.cos(ph) * Math.sin(th), r * Math.cos(th) - Math.pow(i / 5 - 1, 2) * 0.0012, r * Math.sin(ph) * Math.sin(th) + s * EYE.z); }), thick, 20, 5);
  const upper = new THREE.Group(); upper.position.set(EYE.x, EYE.y, 0); add(upper);
  const upperAt = 1.31;
  upper.add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => lidShell(0, upperAt).translate(0, 0, s * EYE.z))), lidMat));
  const lashMat = new THREE.MeshStandardMaterial({ color: new THREE.Color(look.hairColor).multiplyScalar(0.18), roughness: 0.7 });
  upper.add(new THREE.Mesh(mergeGeometries([-1, 1].map((s) => lash(upperAt, EYE.r * 1.1, 0.00085 * (look.lashes || 1), s))), lashMat));
  near.push(upper);
  // ears and lower lids are one mesh; the neck has its own so that it stays when they go
  near.push(add(new THREE.Mesh(mergeGeometries([...ears, ...[-1, 1].map((s) => lidShell(2.04, Math.PI).translate(EYE.x, EYE.y, s * EYE.z).toNonIndexed())]), plainSkin)));
  const neck = add(new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.053, 0.11, 18, 1, true), plainSkin)); neck.position.set(-0.008, -0.108, 0);

  // hair and beard
  const hairMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.08, side: THREE.DoubleSide });
  near.push(add(new THREE.Mesh(browGeometry(look, rand), hairMat)));
  mid.push(add(new THREE.Mesh(hairGeometry(look, rand), hairMat)));
  const beard = beardGeometry(look, rand, c.skin);
  if (beard.base) mid.push(add(new THREE.Mesh(beard.base, hairMat)));
  if (beard.hairs) near.push(add(new THREE.Mesh(beard.hairs, hairMat)));

  // headgear
  const shellMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
  const knitMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  let hat = null;
  if (look.gear === 'helmet') hat = add(new THREE.Mesh(helmetGeometry(c), shellMat));
  else if (look.gear === 'beanie') hat = add(new THREE.Mesh(beanieGeometry(c, rand), knitMat));
  else {
    const bandAt = (y) => Array.from({ length: 40 }, (_, i) => { const a = (i / 40) * Math.PI * 2, yy = y - (1 - Math.cos(a)) * 0.012; return scalp(a, Math.acos(clamp((yy - CY) / 0.11, -1, 1)), 0.011, look.shape); });
    hat = add(new THREE.Mesh(mergeGeometries([[0.048, c.accent], [0.056, c.jacket], [0.064, c.accent]].map(([y, col]) => tint(tube(bandAt(y), 0.0048, 56, 6, true), col))), knitMat));
  }
  if (hat) hat.castShadow = true;

  // goggles: down for the whole race, pushed up when the face is on show
  const gog = new THREE.Group(); gog.position.set(HX, HC, 0); add(gog);
  const gp = goggleParts(c);
  const lensMat = new THREE.MeshPhysicalMaterial({ color: c.accent, roughness: 0.04, metalness: 0.9, envMapIntensity: 2.4, iridescence: 1, iridescenceIOR: 1.7, clearcoat: 1, side: THREE.DoubleSide });
  gog.add(new THREE.Mesh(gp.lens, lensMat), new THREE.Mesh(gp.frame, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 })));
  const strap = add(new THREE.Mesh(gp.strap, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide })));
  strap.position.set(HX, HC, 0);
  // with no helmet under it, the back of the strap lies closer to the skull
  const hug = look.gear === 'helmet' ? 1 : look.gear === 'beanie' ? 0.9 : 0.85;
  const sp = gp.strap.attributes.position;
  for (let i = 0; i < sp.count; i++) { const k = lerp(1, hug, clamp((0.02 - sp.getX(i)) / 0.1, 0, 1)); sp.setX(i, sp.getX(i) * k); sp.setZ(i, sp.getZ(i) * lerp(1, k, 0.5)); }
  gp.strap.computeVertexNormals();
  const flat = sp.array.slice();
  let strapAt = 0;
  const liftStrap = (turn) => {
    if (Math.abs(turn - strapAt) < 0.004) return;
    strapAt = turn;
    const p = gp.strap.attributes.position, rise = 0.055 * Math.sin(turn) + 0.023 * (1 - Math.cos(turn));
    for (let i = 0; i < p.count; i++) p.setY(i, flat[i * 3 + 1] + rise * clamp((flat[i * 3] + 0.1) / 0.155, 0, 1));
    p.needsUpdate = true;
  };
  // without a helmet under them the goggles sit tighter to the head
  const gogScale = look.gear === 'helmet' ? 1 : look.gear === 'beanie' ? 0.96 : 0.93;
  gog.scale.set(gogScale, 1, gogScale);
  strap.scale.copy(gog.scale);

  // neck gaiter: bunched under the chin, or pulled over the nose for riders who wear it that way
  const gaiterMat = fabricMaterial(gaiterTexture(c), { roughness: 0.9, sheen: 0.2, side: THREE.DoubleSide });
  const gaiter = add(new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.082, 0.056, 36, 6, true), gaiterMat));
  const gpos = gaiter.geometry.attributes.position;
  for (let i = 0; i < gpos.count; i++) { const y = gpos.getY(i), a = Math.atan2(gpos.getZ(i), gpos.getX(i)), k = 1 + Math.sin(y * 330 + a * 3) * 0.045; gpos.setXYZ(i, gpos.getX(i) * k, y, gpos.getZ(i) * k); }
  gaiter.geometry.computeVertexNormals();
  gaiter.position.set(-0.006, -0.14, 0);

  const far = add(new THREE.Mesh(farGeometry(c, look), knitMat)); far.visible = false;
  // only the hat and the far stand-in cast shadows: the face is hidden under them from above
  group.traverse((o) => { if (o.isMesh) o.castShadow = o === hat || o === far; });

  let up = 0, close = true, face = false, full = null, blinkIn = 1 + rand() * 3, blink = 0, cover = look.mask ? 1 : 0;
  // the dense face, eyes and beard hairs are drawn only where faces are shown and close enough to read
  const apply = () => { const on = close && face; if (on === full) return; full = on; high.visible = on; low.visible = !on; for (const m of near) m.visible = on; };
  const head = {
    group,
    // setClose: the camera is near; mid-range parts are the hair and the solid part of a beard
    setClose(on) { close = on; apply(); },
    setDetail(on) { for (const m of mid) m.visible = on; gaiter.visible = on; neck.visible = on; gog.visible = on; strap.visible = on; if (hat) hat.visible = on; far.visible = !on; },
    update(st, dt) {
      // faces are on show on the select screen and once across the finish line; racing uses the simple head
      const show = !!st.showFace || (!!st.finished && st.mode === 'ground'), riding = !show;
      if (show !== face) { face = show; apply(); }
      up += ((riding ? 0 : 1) - up) * (1 - Math.exp(-5 * dt));
      gog.rotation.z = up * (look.gear === 'band' ? 0.78 : 0.66);
      const push = 1 + up * (look.gear === 'beanie' ? 0.035 : 0.012);
      gog.scale.set(gogScale * push, 1, gogScale * push);
      strap.scale.copy(gog.scale);
      liftStrap(gog.rotation.z);
      cover += ((look.mask && riding ? 1 : 0) - cover) * (1 - Math.exp(-5 * dt));
      gaiter.position.y = -0.14 + cover * 0.064;
      gaiter.scale.set(1 + cover * 0.4, 1 + cover * 1.2, 1 + cover * 0.2);
      blinkIn -= dt;
      if (blinkIn <= 0) { blink = 0.16; blinkIn = 1.6 + rand() * 3.8; }
      blink = Math.max(0, blink - dt);
      upper.rotation.z = -Math.sin((blink / 0.16) * Math.PI) * 0.78;
    },
  };
  apply();
  return head;
}
