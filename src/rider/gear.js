// Painted textures for rider outerwear: colour-blocked shell jackets, cargo pants, printed neck gaiters,
// and a shared fabric normal map (nylon weave plus soft creases). All drawn once on canvases.
import * as THREE from 'three';

const hex = (n) => '#' + n.toString(16).padStart(6, '0');
function shade(n, k) {
  const c = new THREE.Color(n); c.multiplyScalar(k); c.r = Math.min(1, c.r); c.g = Math.min(1, c.g); c.b = Math.min(1, c.b);
  return '#' + c.getHexString();
}
function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, srgb = true) {
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; return t;
}
function speckle(x, w, h, alpha) {
  const img = x.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * alpha; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  x.putImageData(img, 0, 0);
}
// canvas row for a texture v coordinate (textures flip Y on upload)
const Y = (v, h) => (1 - v) * h;

// Torso uses u around the body (front zip at u = 0.25) and v from the hem (0) to the collar (1).
export function jacketTexture(c) {
  const W = 512, H = 512, [cv, x] = canvas(W, H);
  const base = hex(c.jacket), dark = shade(c.jacket, 0.62), light = shade(c.jacket, 1.25), acc = hex(c.accent);
  x.fillStyle = base; x.fillRect(0, 0, W, H);
  // colour-blocked yoke across chest and shoulders, with piping underneath
  x.fillStyle = c.neon ? '#15151a' : dark; x.fillRect(0, Y(0.97, H), W, (0.97 - 0.72) * H);
  x.fillStyle = acc; x.fillRect(0, Y(0.72, H), W, 5);
  // side panels
  x.fillStyle = shade(c.jacket, 0.85); x.fillRect(W * 0.44, Y(0.72, H), W * 0.12, (0.72 - 0.08) * H); x.fillRect(W * 0.94, Y(0.72, H), W * 0.06, (0.72 - 0.08) * H); x.fillRect(0, Y(0.72, H), W * 0.06, (0.72 - 0.08) * H);
  // hem band and powder skirt line
  x.fillStyle = dark; x.fillRect(0, Y(0.08, H), W, 0.08 * H);
  x.fillStyle = 'rgba(0,0,0,0.35)'; x.fillRect(0, Y(0.2, H), W, 2);
  // seams
  x.strokeStyle = 'rgba(0,0,0,0.28)'; x.lineWidth = 2;
  for (const u of [0.06, 0.44, 0.56, 0.94]) { x.beginPath(); x.moveTo(u * W, Y(0.72, H)); x.lineTo(u * W, Y(0.08, H)); x.stroke(); }
  // front zip with a storm flap and teeth
  const zx = 0.25 * W;
  x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(zx - 9, 0, 18, H);
  x.fillStyle = '#1a1a1e'; x.fillRect(zx - 3, Y(0.99, H), 6, 0.92 * H);
  x.fillStyle = 'rgba(255,255,255,0.35)'; for (let y = Y(0.99, H); y < Y(0.07, H); y += 6) x.fillRect(zx - 2, y, 4, 2);
  x.fillStyle = '#c8ccd2'; x.fillRect(zx - 4, Y(0.95, H), 8, 12);
  // chest pocket zip and a small logo badge
  x.strokeStyle = '#1a1a1e'; x.lineWidth = 4; x.beginPath(); x.moveTo(0.17 * W, Y(0.82, H)); x.lineTo(0.21 * W, Y(0.68, H)); x.stroke();
  x.fillStyle = acc; x.fillRect(0.29 * W, Y(0.86, H), 26, 14);
  x.fillStyle = 'rgba(255,255,255,0.9)'; x.font = 'bold 10px system-ui'; x.fillText('PR', 0.29 * W + 5, Y(0.86, H) + 11);
  // hand pockets
  x.strokeStyle = 'rgba(0,0,0,0.5)'; x.lineWidth = 3;
  for (const u of [0.14, 0.36]) { x.beginPath(); x.moveTo(u * W - 14, Y(0.36, H)); x.lineTo(u * W + 14, Y(0.24, H)); x.stroke(); }
  // back: reflective stripe and big logo
  x.fillStyle = acc; x.fillRect(0.66 * W, Y(0.62, H), 0.18 * W, 8);
  x.fillStyle = 'rgba(255,255,255,0.55)'; x.font = 'bold italic 28px system-ui'; x.fillText('POWDER', 0.64 * W, Y(0.48, H));
  speckle(x, W, H, 10);
  return tex(cv);
}

// Limb textures run the whole limb: canvas top = shoulder / hip, bottom = cuff. u = 0.5 faces outward.
export function armTexture(c) {
  const W = 256, H = 512, [cv, x] = canvas(W, H);
  const dark = c.neon ? '#15151a' : shade(c.jacket, 0.62), acc = hex(c.accent);
  x.fillStyle = hex(c.jacket); x.fillRect(0, 0, W, H);
  x.fillStyle = dark; x.fillRect(0, 0, W, H * 0.17);                    // yoke carries on from the torso
  x.fillStyle = acc; x.fillRect(0, H * 0.17, W, 6);
  x.fillStyle = dark; x.fillRect(0, H * 0.84, W, H * 0.16);              // cuff
  x.fillStyle = acc; x.fillRect(W * 0.47, H * 0.2, W * 0.06, H * 0.62);  // outer stripe
  x.strokeStyle = 'rgba(0,0,0,0.3)'; x.lineWidth = 3;
  for (const u of [0.12, 0.88]) { x.beginPath(); x.moveTo(u * W, 0); x.lineTo(u * W, H); x.stroke(); }
  x.beginPath(); x.moveTo(0, H * 0.84); x.lineTo(W, H * 0.84); x.stroke();
  x.fillStyle = '#17171b'; x.fillRect(W * 0.34, H * 0.9, W * 0.32, H * 0.035);      // cuff tab
  x.fillStyle = 'rgba(255,255,255,0.85)'; x.fillRect(W * 0.4, H * 0.27, W * 0.2, W * 0.12); // shoulder patch
  x.fillStyle = dark; x.font = 'bold 22px system-ui'; x.fillText('PR', W * 0.44, H * 0.27 + 23);
  speckle(x, W, H, 10);
  return tex(cv);
}

export function legTexture(c) {
  const W = 256, H = 512, [cv, x] = canvas(W, H);
  x.fillStyle = hex(c.pants); x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(0,0,0,0.32)'; x.lineWidth = 3;
  for (const u of [0.25, 0.75]) { x.beginPath(); x.moveTo(u * W, 0); x.lineTo(u * W, H); x.stroke(); }
  // cargo pocket with flap and snap
  x.fillStyle = shade(c.pants, 0.82); x.fillRect(W * 0.36, H * 0.18, W * 0.28, H * 0.17);
  x.fillStyle = shade(c.pants, 0.68); x.fillRect(W * 0.35, H * 0.165, W * 0.3, H * 0.035);
  x.fillStyle = '#d8d8d8'; x.beginPath(); x.arc(W * 0.5, H * 0.182, 4, 0, 7); x.fill();
  // thigh vent zip
  x.strokeStyle = '#15151a'; x.lineWidth = 5; x.beginPath(); x.moveTo(W * 0.68, H * 0.12); x.lineTo(W * 0.68, H * 0.34); x.stroke();
  // articulated knee: darker panel with darts
  x.fillStyle = shade(c.pants, 0.86); x.fillRect(0, H * 0.43, W, H * 0.14);
  x.strokeStyle = 'rgba(0,0,0,0.35)'; x.lineWidth = 2;
  for (let i = 0; i < 4; i++) { x.beginPath(); x.moveTo(0, H * (0.45 + i * 0.03)); x.bezierCurveTo(W * 0.3, H * (0.47 + i * 0.03), W * 0.7, H * (0.43 + i * 0.03), W, H * (0.45 + i * 0.03)); x.stroke(); }
  // scuff guard and accent line above the boot
  x.fillStyle = shade(c.pants, 0.58); x.fillRect(0, H * 0.86, W, H * 0.14);
  x.fillStyle = hex(c.accent); x.fillRect(0, H * 0.85, W, 6);
  x.fillStyle = 'rgba(255,255,255,0.7)'; x.font = 'bold italic 20px system-ui'; x.fillText('POWDER', W * 0.34, H * 0.8);
  speckle(x, W, H, 12);
  return tex(cv);
}

// Neck gaiter / balaclava front: printed pattern in the rider's accent
export function gaiterTexture(c) {
  const W = 256, H = 64, [cv, x] = canvas(W, H);
  x.fillStyle = shade(c.accent, 0.8); x.fillRect(0, 0, W, H);
  x.fillStyle = shade(c.jacket, 0.7);
  for (let i = 0; i < 14; i++) { x.beginPath(); x.moveTo(i * 20, 0); x.lineTo(i * 20 + 12, 0); x.lineTo(i * 20 - 8, H); x.lineTo(i * 20 - 20, H); x.fill(); }
  speckle(x, W, H, 14);
  return tex(cv);
}

// shared fabric normal map: fine nylon weave plus soft creases running around the limb
let fabricN = null;
export function fabricNormal() {
  if (fabricN) return fabricN;
  const S = 256, [cv, x] = canvas(S, S), img = x.createImageData(S, S), hgt = new Float32Array(S * S);
  const waves = Array.from({ length: 6 }, () => [Math.random() * 6.28, 2 + Math.floor(Math.random() * 4), 0.4 + Math.random() * 0.6]);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    let hh = 0;
    for (const [ph, k, a] of waves) hh += Math.sin((j / S) * Math.PI * 2 * k + Math.sin((i / S) * Math.PI * 2 + ph) * 1.2 + ph) * a;
    hh = hh * 0.6 + (((i + j) & 1) ? 0.12 : -0.12) + (((i >> 1) + (j >> 1)) % 2 ? 0.08 : -0.08);
    hgt[j * S + i] = hh;
  }
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const hx = hgt[j * S + ((i + 1) % S)] - hgt[j * S + ((i - 1 + S) % S)], hy = hgt[((j + 1) % S) * S + i] - hgt[((j - 1 + S) % S) * S + i];
    let nx = -hx * 0.9, ny = -hy * 0.9, nz = 1; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
    const k = (j * S + i) * 4; img.data[k] = (nx * 0.5 + 0.5) * 255; img.data[k + 1] = (ny * 0.5 + 0.5) * 255; img.data[k + 2] = (nz * 0.5 + 0.5) * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  fabricN = new THREE.CanvasTexture(cv); fabricN.wrapS = fabricN.wrapT = THREE.RepeatWrapping; fabricN.colorSpace = THREE.NoColorSpace; fabricN.anisotropy = 4;
  return fabricN;
}

// shell fabric: matte nylon with a little sheen; a neon kit glows along its accent trims
export function fabricMaterial(map, opts = {}) {
  return new THREE.MeshPhysicalMaterial({
    map, normalMap: fabricNormal(), normalScale: new THREE.Vector2(0.55, 0.55), roughness: opts.roughness ?? 0.72,
    sheen: opts.sheen ?? 0.5, sheenRoughness: 0.55, sheenColor: 0xffffff, side: opts.side ?? THREE.FrontSide,
  });
}
