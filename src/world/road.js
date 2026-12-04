// The icy road across Wraith Canyon: glazed tarmac, a tunnel mouth in each wall, warning signs and
// the heavy traffic. Positions come from traffic.js, so what is drawn is what you can hit.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, lerp, smoothstep } from '../util/math.js';
import { ROAD } from './canyonLayout.js';
import { VEHICLES, BIG, vehicleD } from './traffic.js';

const canvas = (w, h, draw) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
};
// adds light without touching alpha, which is the sun-shaft mask
const glowing = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor };
const std = (o) => new THREE.MeshStandardMaterial(o);

function surface(t, group, rand) {
  // canvas x runs across the course (the way the traffic drives), canvas y across the road's width
  const tex = canvas(1024, 512, (x, w, h) => {
    x.fillStyle = '#3b4653'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 5200; i++) { const v = 30 + rand() * 90; x.fillStyle = `rgba(${v},${v + 8},${v + 20},0.5)`; x.fillRect(rand() * w, rand() * h, 1 + rand() * 3, 1 + rand() * 2); }
    // black ice patches
    for (let i = 0; i < 40; i++) { const px = rand() * w, py = rand() * h, r = 20 + rand() * 90, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, rand() < 0.5 ? 'rgba(170,205,235,0.35)' : 'rgba(10,18,30,0.45)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.beginPath(); x.ellipse(px, py, r, r * 0.35, 0, 0, 7); x.fill(); }
    // tyre ruts packed with grey slush, two per lane
    for (const y of [0.15, 0.37, 0.63, 0.85]) for (let k = 0; k < 26; k++) {
      x.strokeStyle = `rgba(${k % 3 ? '20,26,36,0.18' : '205,218,235,0.2'})`; x.lineWidth = 1 + rand() * 5;
      const yy = y * h + (rand() - 0.5) * 38; x.beginPath(); x.moveTo(0, yy); for (let px = 0; px <= w; px += 64) x.lineTo(px, yy + (rand() - 0.5) * 3); x.stroke();
    }
    // centre line, scuffed and half buried
    for (let px = 0; px < w; px += 112) for (const y of [0.485, 0.515]) { x.fillStyle = `rgba(240,186,48,${0.55 + rand() * 0.35})`; x.fillRect(px, y * h - 4, 66, 7); }
    x.fillStyle = 'rgba(235,240,248,0.75)'; for (const y of [0.055, 0.945]) x.fillRect(0, y * h - 3, w, 6);
    // snow blown in from both verges and along the crown
    for (let i = 0; i < 2600; i++) {
      const edge = rand() < 0.86, py = edge ? (rand() < 0.5 ? rand() * rand() * 0.15 : 1 - rand() * rand() * 0.15) * h : (0.5 + (rand() - 0.5) * 0.06) * h;
      x.fillStyle = `rgba(232,240,252,${edge ? 0.25 + rand() * 0.6 : 0.12})`; x.beginPath(); x.ellipse(rand() * w, py, 3 + rand() * 14, 1 + rand() * 6, 0, 0, 7); x.fill();
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  const NS = 30, ND = 70, pos = [], uv = [], idx = [];
  const W = t.widthAt(ROAD.s) + 1.4;
  for (let i = 0; i <= NS; i++) for (let j = 0; j <= ND; j++) {
    const s = lerp(ROAD.s - ROAD.half, ROAD.s + ROAD.half, i / NS), d = lerp(-W, W, j / ND), p = t.pointSD(s, d);
    pos.push(p.x, t.heightAt(p.x, p.z) + 0.05, p.z); uv.push(d / 18, i / NS);
  }
  for (let i = 0; i < NS; i++) for (let j = 0; j < ND; j++) { const a = i * (ND + 1) + j; idx.push(a, a + ND + 1, a + 1, a + 1, a + ND + 1, a + ND + 2); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, std({ map: tex, roughness: 0.2, metalness: 0.35, envMapIntensity: 1.1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
  m.receiveShadow = true; m.renderOrder = 1; group.add(m);

  // ploughed snow thrown up along both verges, low enough to ride over
  const lump = new THREE.IcosahedronGeometry(1, 1), snow = std({ color: 0xe9eff8, roughness: 0.85, flatShading: true });
  const im = new THREE.InstancedMesh(lump, snow, 260), mx = new THREE.Matrix4(), q = new THREE.Quaternion(), pv = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < 260; i++) {
    const side = i % 2 ? 1 : -1, s = ROAD.s + side * (ROAD.half + 0.3 + rand() * 0.9), d = (rand() - 0.5) * 2 * W, p = t.pointSD(s, d), r = 0.18 + rand() * 0.38;
    pv.set(p.x, t.heightAt(p.x, p.z) - r * 0.12, p.z); q.setFromAxisAngle(up, rand() * 6.3);
    im.setMatrixAt(i, mx.compose(pv, q, sc.set(r * 1.5, r * 0.55, r)));
  }
  im.receiveShadow = true; group.add(im);
}

function portals(t, group, rand, rockMat, boulders) {
  const concrete = std({ color: 0x8b8e94, roughness: 0.92 }), dark = new THREE.MeshBasicMaterial({ color: 0x04060a }), snow = std({ color: 0xeef3fb, roughness: 0.85 });
  const hazard = std({ map: canvas(256, 32, (x, w, h) => { x.fillStyle = '#f2b31b'; x.fillRect(0, 0, w, h); x.fillStyle = '#16181d'; for (let i = -2; i < 16; i++) { x.beginPath(); x.moveTo(i * 20, h); x.lineTo(i * 20 + 10, h); x.lineTo(i * 20 + 42, 0); x.lineTo(i * 20 + 32, 0); x.fill(); } }), roughness: 0.6 });
  const lamp = std({ color: 0xffe0a8, emissive: 0xffb050, emissiveIntensity: 2.6 });
  const icicle = std({ color: 0xcdeaff, roughness: 0.1, transparent: true, opacity: 0.85, emissive: 0x24506e, emissiveIntensity: 0.4 });
  const W = t.widthAt(ROAD.s), th = t.thetaAt(ROAD.s), wide = ROAD.half * 2 - 0.6;
  for (const side of [-1, 1]) {
    const p = t.pointSD(ROAD.s, side * (W + 0.55)), y = t.heightAt(p.x, p.z);
    const g = new THREE.Group(); g.position.set(p.x, y, p.z); g.rotation.y = th + (side > 0 ? 0 : Math.PI); group.add(g);
    // local x points into the rock, z runs along the road's width
    const box = (w, h, d, x, yy, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, yy, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    const mouth = new THREE.Mesh(new THREE.PlaneGeometry(wide, 6.5), dark); mouth.position.set(0.25, 3.1, 0); mouth.rotation.y = -Math.PI / 2; g.add(mouth);
    for (const z of [-1, 1]) {
      box(1.7, 6.8, 1.2, 0.35, 3.2, z * (wide / 2 + 0.55), concrete);
      box(0.1, 5.0, 0.5, -0.55, 2.6, z * (wide / 2 + 0.55), hazard);
    }
    box(1.9, 1.15, wide + 2.5, 0.35, 7.05, 0, concrete);
    box(0.12, 0.42, wide, -0.62, 6.75, 0, hazard);
    box(2.3, 0.35, wide + 2.9, 0.35, 7.78, 0, snow);
    // the mountain swallowing the concrete: rock heaped over and beside the mouth
    const heap = (x, y, z, r) => { const m = new THREE.Mesh(boulders[(rand() * boulders.length) | 0], rockMat); m.position.set(x, y, z); m.scale.set(r * 0.75, r * (0.75 + rand() * 0.4), r * (1 + rand() * 0.4)); m.rotation.set(rand() * 0.4, rand() * 6.3, rand() * 0.4); m.castShadow = m.receiveShadow = true; g.add(m); };
    for (let i = 0; i < 11; i++) heap(1.4 + rand() * 0.8, 9 + rand() * 2.2, (i / 10 - 0.5) * (wide + 5) + (rand() - 0.5), 1.4 + rand() * 1.4);
    for (const z of [-1, 1]) for (let i = 0; i < 6; i++) heap(0.9 + rand() * 0.8, i * 1.7 + rand(), z * (wide / 2 + 2.4 + rand() * 1.2), 1.3 + rand() * 1.2);
    for (let i = -2; i <= 2; i++) box(0.18, 0.2, 0.55, -0.62, 7.3, i * wide / 5.2, lamp);
    for (let i = 0; i < 38; i++) {
      const l = 0.25 + rand() * rand() * 1.5;
      const c = new THREE.Mesh(new THREE.ConeGeometry(0.07 + l * 0.04, l, 5), icicle);
      c.rotation.x = Math.PI; c.position.set(-0.72, 6.5 - l / 2, (rand() - 0.5) * wide); g.add(c);
    }
  }
}

function signs(t, group) {
  const face = canvas(256, 256, (x, w) => {
    x.translate(w / 2, w / 2); x.rotate(Math.PI / 4);
    x.fillStyle = '#ffc61a'; x.fillRect(-88, -88, 176, 176); x.strokeStyle = '#17181c'; x.lineWidth = 9; x.strokeRect(-78, -78, 156, 156);
    x.rotate(-Math.PI / 4); x.fillStyle = '#17181c';
    x.fillRect(-58, -28, 70, 44); x.fillRect(16, -10, 38, 26); x.fillRect(22, -4, 20, 12);
    for (const cx of [-44, -16, 36]) { x.beginPath(); x.arc(cx, 22, 11, 0, 7); x.fill(); }
    x.font = '900 34px system-ui, sans-serif'; x.textAlign = 'center'; x.fillText('ICE', 0, 66);
  });
  const mat = std({ map: face, roughness: 0.5, alphaTest: 0.5, side: THREE.DoubleSide, emissive: 0x332200 });
  const post = std({ color: 0x30343c, roughness: 0.6 });
  const beacons = [];
  const s = ROAD.s - ROAD.half - 24, W = t.widthAt(s), th = t.thetaAt(s);
  for (const side of [-1, 1]) {
    const p = t.pointSD(s, side * (W - 1.1)), y = t.heightAt(p.x, p.z);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 2.6, 8), post); pole.position.set(p.x, y + 1.2, p.z); group.add(pole);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), mat); board.position.set(p.x, y + 3.1, p.z); board.rotation.y = th + Math.PI; board.castShadow = true; group.add(board);
    const bm = std({ color: 0x663300, emissive: 0xff9000, emissiveIntensity: 3 });
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), bm); b.position.set(p.x, y + 4.45, p.z); group.add(b); beacons.push(bm);
  }
  return beacons;
}

// ---- the vehicles. Local +x is forwards; y = 0 is the road.
function materials() {
  return {
    tyre: std({ color: 0x14161a, roughness: 0.92 }), chassis: std({ color: 0x1d2026, roughness: 0.7, metalness: 0.3 }),
    chrome: std({ color: 0xd8dee8, roughness: 0.18, metalness: 0.95 }), glass: std({ color: 0x1b2a3c, roughness: 0.06, metalness: 0.85 }),
    snow: std({ color: 0xeef3fb, roughness: 0.88 }), trailer: std({ color: 0xdfe3ea, roughness: 0.45, metalness: 0.25 }),
    head: std({ color: 0xfff6dd, emissive: 0xfff0c0, emissiveIntensity: 4 }), tail: std({ color: 0xff2a1a, emissive: 0xff1808, emissiveIntensity: 2.5 }),
    amber: std({ color: 0xffa21a, emissive: 0xff8c00, emissiveIntensity: 2.5 }),
  };
}

function builder(group) {
  const parts = new Map();
  const put = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));
    if (!parts.has(mat)) parts.set(mat, []);
    parts.get(mat).push(g);
  };
  return {
    box: (w, h, d, x, y, z, m, rz = 0) => put(new RoundedBoxGeometry(w, h, d, 2, Math.min(w, h, d) * 0.16), m, x, y, z, 0, 0, rz),
    cyl: (r, len, x, y, z, m, axis = 'z', seg = 18) => put(new THREE.CylinderGeometry(r, r, len, seg), m, x, y, z, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0),
    put,
    finish() {
      for (const [mat, list] of parts) {
        const mesh = new THREE.Mesh(mergeGeometries(list), mat); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh);
      }
    },
  };
}

function wheel(b, M, x, z, r, width) {
  const side = Math.sign(z);
  b.cyl(r, width, x, r, z, M.tyre, 'z', 22);
  b.put(new THREE.TorusGeometry(r * 0.9, r * 0.09, 6, 22), M.tyre, x, r, z + side * width * 0.5);
  b.cyl(r * 0.55, 0.08, x, r, z + side * (width * 0.5 + 0.02), M.chrome, 'z', 18);
  b.cyl(r * 0.2, 0.16, x, r, z + side * (width * 0.5 + 0.05), M.chassis, 'z', 10);
}

function pickup(M, paint) {
  const g = new THREE.Group(), b = builder(g);
  for (const x of [2.15, -2.05]) for (const z of [-1.06, 1.06]) { wheel(b, M, x, z, 0.66, 0.46); b.box(1.75, 0.2, 0.55, x, 1.42, z, M.chassis); }
  b.box(6.1, 0.34, 1.7, 0, 0.86, 0, M.chassis);
  b.box(2.05, 0.66, 2.3, 2.2, 1.45, 0, paint);                       // hood and front wings
  b.box(1.9, 0.16, 1.5, 2.2, 1.82, 0, paint);
  b.box(2.25, 0.7, 2.4, 0.1, 1.4, 0, paint);                         // cab lower
  b.box(1.9, 0.72, 2.22, -0.02, 2.05, 0, M.glass);                   // glasshouse
  b.box(1.75, 0.18, 2.28, -0.12, 2.45, 0, paint);                    // roof
  for (const x of [0.92, -0.05, -0.96]) b.box(0.14, 0.78, 2.3, x, 2.05, 0, paint, x > 0.5 ? 0.18 : 0);
  b.box(2.15, 0.12, 2.1, -2.05, 1.22, 0, M.chassis);                 // bed
  for (const z of [-1.14, 1.14]) b.box(2.2, 0.62, 0.14, -2.05, 1.55, z, paint);
  b.box(0.14, 0.62, 2.3, -3.12, 1.55, 0, paint);
  b.box(1.9, 0.3, 1.95, -2.05, 1.52, 0, M.snow);
  b.box(0.3, 0.42, 2.5, 3.28, 1.05, 0, M.chrome); b.box(0.28, 0.3, 2.46, -3.24, 1.0, 0, M.chrome);
  b.box(0.1, 0.5, 1.45, 3.23, 1.5, 0, M.chrome);
  for (let i = 0; i < 4; i++) b.box(0.06, 0.05, 1.3, 3.3, 1.33 + i * 0.11, 0, M.chassis);
  for (const z of [-0.93, 0.93]) { b.box(0.1, 0.24, 0.34, 3.25, 1.56, z, M.head); b.box(0.08, 0.36, 0.2, -3.2, 1.56, z, M.tail); b.box(0.3, 0.22, 0.12, 0.98, 1.86, z * 1.4, M.chassis); b.box(2.4, 0.09, 0.34, 0.1, 0.72, z * 1.24, M.chrome); }
  b.box(0.22, 0.12, 1.5, 0.35, 2.6, 0, M.chassis);
  for (let i = -2; i <= 2; i++) b.box(0.2, 0.12, 0.18, 0.4, 2.62, i * 0.3, M.amber);
  b.finish();
  return g;
}

function semi(M, paint, livery) {
  const g = new THREE.Group(), b = builder(g);
  // tractor
  for (const z of [-1.14, 1.14]) { wheel(b, M, 6.3, z, 0.62, 0.45); for (const x of [3.5, 2.1, -4.9, -6.35]) wheel(b, M, x, z, 0.62, 0.55); }
  b.box(5.9, 0.4, 1.5, 4.6, 0.95, 0, M.chassis);
  b.box(1.9, 1.2, 2.0, 6.55, 1.95, 0, paint);                        // long hood
  for (const z of [-1.18, 1.18]) b.box(1.7, 0.3, 0.5, 6.3, 1.45, z, paint);
  b.box(2.3, 2.35, 2.6, 4.45, 2.4, 0, paint);                        // cab
  b.box(0.1, 0.9, 2.3, 5.62, 2.95, 0, M.glass); for (const z of [-1.31, 1.31]) b.box(1.05, 0.82, 0.06, 4.95, 2.95, z, M.glass);
  b.box(1.9, 0.5, 2.4, 4.2, 3.8, 0, paint); b.box(1.1, 0.12, 2.3, 5.25, 3.85, 0, paint, -0.45);
  for (const z of [-1.16, 1.16]) { b.cyl(0.14, 2.9, 3.15, 2.9, z, M.chrome, 'y'); b.cyl(0.42, 1.5, 4.6, 0.95, z, M.chrome, 'x'); b.box(0.12, 0.5, 0.18, 5.8, 2.5, z * 1.38, M.chrome); }
  b.box(0.14, 1.15, 1.5, 7.52, 1.9, 0, M.chrome);
  for (let i = -5; i <= 5; i++) b.box(0.04, 1.0, 0.045, 7.6, 1.9, i * 0.12, M.chassis);
  b.box(0.45, 0.5, 2.8, 7.55, 1.0, 0, M.chrome);
  for (const z of [-1.05, 1.05]) { b.box(0.12, 0.3, 0.3, 7.56, 1.65, z, M.head); b.cyl(0.09, 0.1, 7.78, 1.0, z * 0.8, M.head, 'x', 10); }
  for (let i = -2; i <= 2; i++) b.box(0.12, 0.1, 0.16, 5.66, 3.6, i * 0.5, M.amber);
  // trailer
  b.box(10.4, 2.75, 2.8, -2.55, 2.8, 0, M.trailer);
  b.box(10.3, 0.1, 2.7, -2.55, 4.2, 0, M.snow);
  b.box(10.2, 0.22, 1.4, -2.55, 1.3, 0, M.chassis);
  b.box(0.2, 0.2, 2.7, -7.7, 0.75, 0, M.chassis);
  for (const z of [-1.43, 1.43]) { b.box(10.3, 0.12, 0.06, -2.55, 1.46, z, M.chrome); for (let i = 0; i < 6; i++) b.box(0.18, 0.1, 0.05, -7.3 + i * 1.9, 1.58, z * 1.01, M.amber); }
  for (const z of [-1.0, 1.0]) b.box(0.08, 0.24, 0.42, -7.78, 1.55, z, M.tail);
  b.finish();
  for (const side of [-1, 1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9.8, 2.2), livery);
    sign.position.set(-2.55, 2.85, side * 1.41); sign.rotation.y = side > 0 ? 0 : Math.PI; g.add(sign);
  }
  return g;
}

const livery = (name, sub, bg, fg) => std({ roughness: 0.45, metalness: 0.2, map: canvas(1024, 230, (x, w, h) => {
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.beginPath(); x.moveTo(30, 190); x.lineTo(130, 40); x.lineTo(175, 108); x.lineTo(205, 70); x.lineTo(285, 190); x.fill();
  x.font = 'italic 900 92px system-ui, sans-serif'; x.textBaseline = 'middle'; x.fillText(name, 320, 92, 660);
  x.font = '700 40px system-ui, sans-serif'; x.fillText(sub, 324, 170, 650);
  x.fillStyle = 'rgba(225,236,250,0.5)'; for (let i = 0; i < 380; i++) x.fillRect((i * 97) % w, h - ((i * 53) % 46), 5, 3);   // road salt
}) });

function vehicles(t, group, rand) {
  const M = materials();
  const paints = [0xc8231c, 0x1f62d0, 0xf0a214, 0x1d8a52, 0x202632, 0xd8dde6].map((c) => std({ color: c, roughness: 0.28, metalness: 0.55 }));
  const liveries = [livery('NORTHSTAR', 'REFRIGERATED FREIGHT', '#f1f3f7', '#14438f'), livery('TIMBERLINE', 'MOUNTAIN HAULAGE CO.', '#a81f1a', '#ffffff')];
  const glow = canvas(64, 64, (x) => { const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,235,190,0.45)'); g.addColorStop(1, 'rgba(255,220,150,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); });
  const puff = canvas(128, 128, (x) => { for (let i = 0; i < 40; i++) { const px = 30 + rand() * 68, py = 40 + rand() * 56, r = 10 + rand() * 22, g = x.createRadialGradient(px, py, 0, px, py, r); g.addColorStop(0, 'rgba(255,255,255,0.32)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2); } });
  const headMat = new THREE.SpriteMaterial({ map: glow, opacity: 0.85, ...glowing });
  const sprayMat = new THREE.SpriteMaterial({ map: puff, transparent: true, depthWrite: false, opacity: 0.55, color: 0xdfe9f8 });
  return VEHICLES.map((v, i) => {
    const paint = paints[(i * 5 + 1) % paints.length];
    const root = v.kind === 'semi' ? semi(M, paint, liveries[v.lane % liveries.length]) : pickup(M, paint);
    root.scale.setScalar(BIG);
    const front = v.len / BIG / 2, headY = v.kind === 'semi' ? 1.65 : 1.56, headZ = v.kind === 'semi' ? 1.05 : 0.93;
    for (const z of [-headZ, headZ]) { const sp = new THREE.Sprite(headMat); sp.position.set(front + 0.15, headY, z); sp.scale.setScalar(1.7); sp.renderOrder = 125; root.add(sp); }
    const spray = [];
    for (let k = 0; k < 5; k++) { const sp = new THREE.Sprite(sprayMat); sp.renderOrder = 112; root.add(sp); spray.push(sp); }
    group.add(root);
    // the height of this lane's tarmac. Not the ground under the vehicle: that climbs into the wall past the tunnel mouths
    const mid = t.pointSD(ROAD.s + v.ds, 0);
    return { v, root, spray, deck: t.heightAt(mid.x, mid.z) };
  });
}

// `solid` takes the parts that never move, to be merged with the rest of the canyon's
export function buildRoad(t, parent, solid, rockMat, boulderGeometry) {
  const group = new THREE.Group(); parent.add(group);
  const rand = mulberry32(417);
  surface(t, group, rand);
  portals(t, solid, rand, rockMat, [21, 22, 23].map((i) => boulderGeometry(i, 3)));
  const beacons = signs(t, group);
  const fleet = vehicles(t, group, rand);
  const W = t.widthAt(ROAD.s), th = t.thetaAt(ROAD.s), centre = t.pointSD(ROAD.s, 0);
  return {
    update(time, clock, camera) {
      group.visible = !camera || Math.hypot(camera.position.x - centre.x, camera.position.z - centre.z) < 240;
      if (!group.visible) return;
      beacons.forEach((m, i) => { m.emissiveIntensity = Math.sin(time * 7 + i * Math.PI) > 0 ? 4 : 0.15; });
      for (const f of fleet) {
        const { v, root } = f, d = vehicleD(v, clock);
        root.visible = Math.abs(d) - v.len / 2 < W + 0.8;               // otherwise it is away in a tunnel
        if (!root.visible) continue;
        const p = t.pointSD(ROAD.s + v.ds, d);
        // a heavy lorry rocks a little on the ice
        root.position.set(p.x, f.deck + 0.06 + Math.sin(clock * 11 + v.offset) * 0.012, p.z);
        root.rotation.y = th + (v.dir < 0 ? Math.PI : 0);
        f.spray.forEach((sp, k) => {
          const u = (clock * 1.9 + k / f.spray.length) % 1;
          sp.position.set(-v.len / BIG / 2 - u * 4.5, 0.35 + u * 1.3, (k % 2 ? 1 : -1) * (0.9 + u * 0.7));
          sp.scale.setScalar((1 + u * 2.6) * (1 - smoothstep(0.7, 1, u)) + 0.01);
        });
      }
    },
  };
}
