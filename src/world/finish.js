// The finish arena: truss arch with a race clock, chequered line, timing posts, crowd barriers, roofed
// grandstands, podium, commentary tower, camera crews, floodlights, flags and team tents. Packed with spectators.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const textTex = (text, w, h, bg, fg, sub) => canvasTex(w, h, (x) => {
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = `italic 900 ${Math.round(h * (sub ? 0.5 : 0.62))}px "Avenir Next", system-ui, sans-serif`; x.fillText(text, w / 2, h * (sub ? 0.4 : 0.54), w * 0.92);
  if (sub) { x.font = `700 ${Math.round(h * 0.17)}px "Avenir Next", system-ui, sans-serif`; x.globalAlpha = 0.85; x.fillText(sub, w / 2, h * 0.8, w * 0.9); }
});

export function buildFinishArena(props, crowd) {
  const t = props.track, L = t.L, rand = props.rand, root = props.group;
  const mats = new Map();
  const M = (color, roughness = 0.6, metalness = 0, extra) => {
    const k = `${color}:${roughness}:${metalness}`;
    if (!mats.has(k) || extra) { const m = new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra }); if (extra) return m; mats.set(k, m); }
    return mats.get(k);
  };
  const steel = M(0xaab1bb, 0.35, 0.8), dark = M(0x1a1d23, 0.55, 0.3), white = M(0xeef1f6, 0.6), red = M(0xd8362a, 0.45), blue = M(0x1f5fd1, 0.45), gold = M(0xf2b90c, 0.3, 0.7), glass = M(0x16283c, 0.06, 0.8);
  const lamp = M(0xfff4dc, 0.4, 0, { emissive: 0xffe2a8, emissiveIntensity: 0.4 });
  props.nightLights.push({ mat: lamp, day: 0.4, night: 9 });

  const mesh = (parent, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = m.receiveShadow = true; parent.add(m); return m; };
  const box = (parent, w, h, d, x, y, z, mat, rx, ry, rz) => mesh(parent, new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx, ry, rz);
  const cyl = (parent, a, b, h, x, y, z, mat, rx, ry, rz, seg = 12) => mesh(parent, new THREE.CylinderGeometry(a, b, h, seg), mat, x, y, z, rx, ry, rz);
  const strut = (parent, a, b, r, mat) => { const d = new THREE.Vector3().subVectors(b, a), len = d.length(); const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6), mat); m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(UP, d.divideScalar(len)); m.castShadow = true; parent.add(m); };
  // a square truss between two points
  const truss = (parent, a, b, half, bays, mat) => {
    const dir = new THREE.Vector3().subVectors(b, a).normalize(), u = new THREE.Vector3().crossVectors(dir, Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : UP).normalize(), v = new THREE.Vector3().crossVectors(dir, u);
    const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => new THREE.Vector3().addScaledVector(u, i * half).addScaledVector(v, j * half));
    for (const o of c) strut(parent, a.clone().add(o), b.clone().add(o), 0.07, mat);
    for (let k = 0; k <= bays; k++) {
      const p = a.clone().lerp(b, k / bays), q = a.clone().lerp(b, (k + 1) / bays);
      for (let i = 0; i < 4; i++) { strut(parent, p.clone().add(c[i]), p.clone().add(c[(i + 1) % 4]), 0.035, mat); if (k < bays) strut(parent, p.clone().add(c[i]), q.clone().add(c[(i + 1) % 4]), 0.035, mat); }
    }
  };
  const ground = (s, d) => { const p = t.pointSD(s, d); return { x: p.x, z: p.z, y: t.heightAt(p.x, p.z), th: p.th }; };
  // a group standing on the snow at (s, d); facing 'in' towards the piste or 'up' towards arriving riders
  const spot = (s, d, facing = 'in') => {
    const q = ground(s, d), g = new THREE.Group(); g.position.set(q.x, q.y, q.z);
    g.rotation.y = facing === 'up' ? q.th + Math.PI : q.th + (d > 0 ? -Math.PI / 2 : Math.PI / 2);
    root.add(g); return g;
  };
  const headingTo = (x, z, s) => { const c = t.pointSD(s, 0); return Math.atan2(c.x - x, c.z - z); };

  // ---------- ground paint: chequered line and a red band before it ----------
  const paint = (s0, depth, tex, rows, repeatM, opacity = 1) => {
    const W = t.widthAt(L), n = Math.ceil((W * 2) / 1.2), pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= rows; j++) {
      const d = -W + (i / n) * W * 2, q = ground(s0 + (j / rows) * depth, d);
      pos.push(q.x, q.y + 0.035, q.z); uv.push((d + W) / repeatM, j / rows);
    }
    for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) { const a = i * (rows + 1) + j, b = a + rows + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    tex.wrapS = THREE.RepeatWrapping;
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, transparent: opacity < 1, opacity, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 }));
    m.receiveShadow = true; root.add(m);
  };
  const chequer = () => canvasTex(128, 64, (x) => { for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#14151a' : '#f6f8fb'; x.fillRect(i * 32, j * 32, 32, 32); } });
  paint(L - 0.8, 1.6, chequer(), 2, 3.2);
  paint(L - 3.2, 0.7, canvasTex(8, 8, (x) => { x.fillStyle = '#d8362a'; x.fillRect(0, 0, 8, 8); }), 1, 4, 0.9);
  paint(L + 22, 0.5, canvasTex(8, 8, (x) => { x.fillStyle = '#1f5fd1'; x.fillRect(0, 0, 8, 8); }), 1, 4, 0.8);

  // ---------- the arch ----------
  {
    const W = t.widthAt(L) + 1.6, a = ground(L, -W), b = ground(L, W), mid = ground(L, 0);
    const base = Math.max(a.y, b.y, mid.y), top = base + 8.2;
    const arch = new THREE.Group(); root.add(arch);
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    for (const q of [a, b]) {
      truss(arch, V(q.x, q.y - 0.5, q.z), V(q.x, top + 1.6, q.z), 0.55, 8, steel);
      const skin = textTex('POWDER RUSH', 512, 96, '#1f5fd1', '#ffffff'); 
      const wrap = new THREE.Mesh(new THREE.BoxGeometry(1.35, 4.6, 1.35), new THREE.MeshStandardMaterial({ map: skin, roughness: 0.55 }));
      skin.center.set(0.5, 0.5); skin.rotation = Math.PI / 2;
      wrap.position.set(q.x, q.y + 3.2, q.z); wrap.rotation.y = mid.th; wrap.castShadow = true; arch.add(wrap);
      mesh(arch, new THREE.CylinderGeometry(1.05, 1.2, 1.5, 20), M(0xc9302a, 0.7), q.x, q.y + 0.6, q.z);
      for (const h of [0.2, 1.0]) mesh(arch, new THREE.CylinderGeometry(1.16, 1.16, 0.16, 20), white, q.x, q.y + h, q.z);
    }
    truss(arch, V(a.x, top, a.z), V(b.x, top, b.z), 0.75, Math.round(W / 1.2), steel);
    const span = Math.hypot(b.x - a.x, b.z - a.z), yaw = Math.atan2(-(b.z - a.z), b.x - a.x);
    const face = textTex('FINISH', 1024, 128, '#101319', '#ffffff', 'POWDER RUSH  •  ALPENGLOW  •  KESTREL  •  DRIFTLINE');
    const header = new THREE.Group(); header.position.set(mid.x, top, mid.z); header.rotation.y = yaw; arch.add(header);
    const sign = new THREE.MeshStandardMaterial({ map: face, roughness: 0.5, emissive: 0xffffff, emissiveMap: face, emissiveIntensity: 0.12 });
    props.nightLights.push({ mat: sign, day: 0.12, night: 1.4 });
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(span * 0.62, 26), 2.1), sign); p.position.set(0, 0, side * 0.86); if (side < 0) p.rotation.y = Math.PI; header.add(p);
      const strip = chequer(); strip.wrapS = THREE.RepeatWrapping; strip.repeat.x = span / 3.2;
      const c = new THREE.Mesh(new THREE.PlaneGeometry(span, 0.5), new THREE.MeshStandardMaterial({ map: strip, roughness: 0.7 })); c.position.set(0, -1.35, side * 0.8); if (side < 0) c.rotation.y = Math.PI; header.add(c);
    }
    // race clock above the sign
    const clock = document.createElement('canvas'); clock.width = 384; clock.height = 112;
    const clockTex = new THREE.CanvasTexture(clock); clockTex.colorSpace = THREE.SRGBColorSpace;
    const clockMat = new THREE.MeshBasicMaterial({ map: clockTex, color: new THREE.Color(1.5, 1.5, 1.5) });
    box(header, 6.6, 2.1, 0.7, 0, 2.0, 0, dark);
    for (const side of [-1, 1]) { const p = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 1.8), clockMat); p.position.set(0, 2.0, side * 0.36); if (side < 0) p.rotation.y = Math.PI; header.add(p); }
    props.screens.setClock(clock, clockTex);
    for (let x = -span / 2 + 2; x <= span / 2 - 2; x += 3.4) { cyl(header, 0.16, 0.22, 0.4, x, -0.95, 0.5, dark, 0.7); cyl(header, 0.17, 0.17, 0.05, x, -1.1, 0.63, lamp, 0.7); }
    // timing eyes
    for (const side of [-1, 1]) { const g = spot(L, side * (t.widthAt(L) - 0.4)); box(g, 0.16, 1.1, 0.16, 0, 0.55, 0, M(0xff7a14, 0.5)); box(g, 0.26, 0.2, 0.3, 0, 1.15, 0, dark); cyl(g, 0.045, 0.045, 0.06, 0, 1.15, 0.17, M(0x3ad0ff, 0.2, 0.5), Math.PI / 2); }
  }

  // ---------- barriers with sponsor skirts ----------
  {
    const tube = (a, b, h, x, y, rz = 0) => { const g = new THREE.CylinderGeometry(a, b, h, 6); g.rotateZ(rz); g.translate(x, y, 0); return g; };
    const parts = [tube(0.03, 0.03, 2.3, 0, 1.1, Math.PI / 2), tube(0.025, 0.025, 2.3, 0, 0.18, Math.PI / 2)];
    for (const x of [-1.12, 1.12]) parts.push(tube(0.035, 0.035, 1.12, x, 0.56));
    for (let x = -0.9; x <= 0.91; x += 0.225) parts.push(tube(0.012, 0.012, 0.92, x, 0.64));
    for (const x of [-0.95, 0.95]) { const f = new THREE.BoxGeometry(0.06, 0.05, 0.7); f.translate(x, 0.03, 0); parts.push(f); }
    const frame = mergeGeometries(parts);
    const skirt = new THREE.PlaneGeometry(2.2, 0.5); skirt.translate(0, 0.62, 0.05);
    const brands = [['KESTREL', '#101216', '#ffd23f'], ['ALPENGLOW', '#e0412f', '#ffffff'], ['DRIFTLINE', '#f4f7fb', '#12233f'], ['POWDER RUSH', '#1f5fd1', '#ffffff']];
    const places = [[], [], [], []];
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), p = new THREE.Vector3();
    const every = [];
    let k = 0;
    for (const side of [-1, 1]) for (let s = L - 30; s < L + 96; s += 2.4, k++) {
      const g = ground(s, side * (t.widthAt(s) + 1.9)), h = g.th + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
      m.compose(p.set(g.x, g.y, g.z), q.setFromAxisAngle(UP, h), one);
      every.push(m.clone()); places[(k >> 2) % 4].push(m.clone());
    }
    const frames = new THREE.InstancedMesh(frame, steel, every.length); every.forEach((mm, i) => frames.setMatrixAt(i, mm)); frames.castShadow = true; frames.computeBoundingSphere(); root.add(frames);
    places.forEach((list, i) => {
      const [name, bg, fg] = brands[i];
      const im = new THREE.InstancedMesh(skirt, new THREE.MeshStandardMaterial({ map: textTex(name, 384, 88, bg, fg), roughness: 0.6, side: THREE.DoubleSide }), list.length);
      list.forEach((mm, j) => im.setMatrixAt(j, mm)); im.computeBoundingSphere(); root.add(im);
    });
  }

  // ---------- roofed grandstands ----------
  const fascia = [['KESTREL', '#101216', '#ffd23f'], ['ALPENGLOW', '#c9362a', '#ffffff'], ['DRIFTLINE', '#12233f', '#f4f7fb'], ['POWDER RUSH', '#1f5fd1', '#ffffff']]
    .map(([n, bg, fg]) => new THREE.MeshStandardMaterial({ map: textTex(n, 512, 64, bg, fg), roughness: 0.6 }));
  // rear wall: ribbed cladding with a band of windows, so the back of a stand reads as a building
  const cladding = new THREE.MeshStandardMaterial({ roughness: 0.75, map: canvasTex(256, 192, (x) => {
    x.fillStyle = '#3a4150'; x.fillRect(0, 0, 256, 192);
    for (let i = 0; i < 256; i += 16) { x.fillStyle = '#2c323e'; x.fillRect(i, 0, 3, 192); x.fillStyle = '#4a5263'; x.fillRect(i + 3, 0, 2, 192); }
    x.fillStyle = '#c9ced8'; x.fillRect(0, 22, 256, 4); x.fillRect(0, 62, 256, 4);
    for (let i = 8; i < 256; i += 42) { x.fillStyle = '#9fc4e0'; x.fillRect(i, 28, 32, 32); x.fillStyle = '#6d94b4'; x.fillRect(i + 15, 28, 2, 32); }
  }) });
  for (const side of [-1, 1]) {
    const seat = side > 0 ? red : blue, deck = M(0x6b7382, 0.55, 0.4);
    for (let s = L - 30, bay = 0; s < L + 40; s += 5, bay++) {
      const front = ground(s + 2.5, side * (t.widthAt(s) + 3.2)), floor = front.y + 0.3;
      const g = new THREE.Group(); g.position.set(front.x, floor, front.z); g.rotation.y = front.th + (side > 0 ? -Math.PI / 2 : Math.PI / 2); root.add(g);
      // local +z faces the piste, rows step back and up
      for (let row = 0; row < 7; row++) {
        const y = row * 0.55, z = -row * 0.95;
        box(g, 5.02, 0.1, 0.96, 0, y, z, deck);
        box(g, 5.02, 0.55, 0.06, 0, y - 0.27, z + 0.47, dark);
        box(g, 4.7, 0.09, 0.34, 0, y + 0.45, z - 0.22, seat);
        for (let i = 0; i < 8; i++) {
          if (rand() < 0.1) continue;
          const lx = -2.2 + i * 0.63 + (rand() - 0.5) * 0.12, lz = z + 0.08 + rand() * 0.12;
          const wx = front.x + Math.cos(g.rotation.y) * lx + Math.sin(g.rotation.y) * lz, wz = front.z - Math.sin(g.rotation.y) * lx + Math.cos(g.rotation.y) * lz;
          crowd.add(`stand${side}${Math.floor(bay / 3)}`, wx, floor + y + 0.05, wz, g.rotation.y);
        }
      }
      for (const x of [-2.45, 2.45]) {
        for (const [z, h] of [[0.3, 0.4], [-2.9, 2.0], [-5.9, 3.8]]) box(g, 0.14, h + 4, 0.14, x, h / 2 - 2.1, z, steel);
        strut(g, new THREE.Vector3(x, -1.5, 0.3), new THREE.Vector3(x, 1.9, -2.9), 0.05, steel);
        strut(g, new THREE.Vector3(x, -1, -2.9), new THREE.Vector3(x, 3.7, -5.9), 0.05, steel);
        box(g, 0.14, 3.4, 0.14, x, 5.4, -6.3, steel);
        strut(g, new THREE.Vector3(x, 7.1, -6.3), new THREE.Vector3(x, 6.3, -0.9), 0.07, steel);
      }
      // roof: sheet on rafters and purlins, carried by front columns, with a sponsor fascia
      box(g, 5.04, 0.1, 6.0, 0, 6.75, -3.6, white, 0.148);
      for (const z of [-1.4, -3.4, -5.4]) box(g, 5.0, 0.12, 0.1, 0, 6.62 - (z + 3.6) * 0.149, z, steel);
      const sign = new THREE.Mesh(new THREE.BoxGeometry(4.96, 0.62, 0.08), fascia[(bay + (side > 0 ? 0 : 2)) % 4]); sign.position.set(0, 6.08, -0.6); g.add(sign);
      for (const x of [-2.45, 2.45]) {
        box(g, 0.12, 6.9, 0.12, x, 2.9, 0.42, steel);                                   // front column down into the snow
        strut(g, new THREE.Vector3(x, 5.1, -6.3), new THREE.Vector3(x, 6.4, -3.6), 0.06, steel);
        strut(g, new THREE.Vector3(x, 6.35, -0.7), new THREE.Vector3(x, 5.4, 0.42), 0.05, steel);
        strut(g, new THREE.Vector3(x, 6.35, -0.7), new THREE.Vector3(x, 6.2, 0.42), 0.05, steel);
      }
      box(g, 5.04, 4.0, 0.08, 0, 4.6, -6.4, cladding);
      box(g, 5.04, 2.6, 0.08, 0, 1.3, -6.4, dark);
      // end walls with stepped sides, and a stair up each end
      const endBay = s === L - 30 || s + 5 >= L + 40;
      if (endBay) {
        const x = (s === L - 30) === (side < 0) ? 2.55 : -2.55;   // outer end of this bay in local space
        for (let row = 0; row < 7; row++) box(g, 0.08, row * 0.55 + 1.4, 0.95, x, row * 0.275 - 0.7 + 0.6, -row * 0.95, seat);
        for (let step = 0; step < 14; step++) box(g, 0.9, 0.06, 0.4, x + Math.sign(x) * 0.52, step * 0.275 - 0.2, 0.2 - step * 0.45, deck);
      }
      box(g, 5.0, 0.08, 0.08, 0, 1.0, 0.55, steel);
    }
  }

  // ---------- spectators along the barriers ----------
  for (const side of [-1, 1]) {
    for (let s = L + 42; s < L + 94; s += 0.62) for (let row = 0; row < 3; row++) {
      if (rand() < 0.25 + row * 0.18) continue;
      const g = ground(s + (rand() - 0.5) * 0.35, side * (t.widthAt(s) + 2.7 + row * 0.8 + rand() * 0.25));
      crowd.add(`fence${side}${Math.floor((s - L) / 20)}`, g.x, g.y - 0.03, g.z, headingTo(g.x, g.z, s));
    }
    for (let s = L - 85; s < L - 32; s += 0.9) {
      if (rand() < 0.45) continue;
      const g = ground(s, side * (t.widthAt(s) + 3.4 + rand() * 1.6));
      crowd.add(`run${side}${Math.floor((L - s) / 28)}`, g.x, g.y - 0.03, g.z, headingTo(g.x, g.z, s));
    }
  }

  // ---------- podium and backdrop ----------
  {
    const g = spot(L + 66, -t.widthAt(L + 66) * 0.42, 'up');
    box(g, 8.6, 0.3, 3.6, 0, 0.15, 0.2, dark);
    for (const [x, h, n, mat] of [[0, 1.2, '1', gold], [-2.3, 0.82, '2', steel], [2.3, 0.58, '3', M(0xb06a34, 0.35, 0.6)]]) {
      box(g, 2.2, h, 1.8, x, 0.3 + h / 2, 0, white);
      box(g, 2.24, 0.12, 1.84, x, 0.3 + h, 0, mat);
      const num = new THREE.Mesh(new THREE.PlaneGeometry(0.8, h * 0.8), new THREE.MeshStandardMaterial({ map: textTex(n, 128, 128, '#101319', '#ffffff'), roughness: 0.6 }));
      num.position.set(x, 0.3 + h / 2, 0.91); g.add(num);
    }
    const wall = canvasTex(512, 256, (x) => {
      x.fillStyle = '#10203c'; x.fillRect(0, 0, 512, 256); x.font = 'italic 900 22px "Avenir Next", system-ui, sans-serif'; x.textAlign = 'center';
      const names = ['POWDER RUSH', 'KESTREL', 'ALPENGLOW', 'DRIFTLINE'];
      for (let j = 0; j < 6; j++) for (let i = 0; i < 4; i++) { x.fillStyle = (i + j) % 2 ? '#ffffff' : '#4fd1ff'; x.fillText(names[(i + j) % 4], 70 + i * 128 + (j % 2) * 30, 30 + j * 42, 112); }
    });
    const back = new THREE.Mesh(new THREE.BoxGeometry(9, 4.2, 0.16), new THREE.MeshStandardMaterial({ map: wall, roughness: 0.65 })); back.position.set(0, 2.4, -1.5); back.castShadow = true; g.add(back);
    for (const x of [-4.6, 4.6]) truss(g, new THREE.Vector3(x, 0, -1.5), new THREE.Vector3(x, 5, -1.5), 0.2, 6, steel);
    truss(g, new THREE.Vector3(-4.6, 5, -1.5), new THREE.Vector3(4.6, 5, -1.5), 0.2, 9, steel);
    for (let x = -3.5; x <= 3.5; x += 1.4) cyl(g, 0.11, 0.15, 0.26, x, 4.7, -1.3, lamp, 0.6);
    for (const x of [-1.2, 1.2]) { mesh(g, new THREE.LatheGeometry([[0.001, 0], [0.16, 0], [0.05, 0.06], [0.05, 0.22], [0.2, 0.42], [0.22, 0.6], [0.001, 0.6]].map(([r, y]) => new THREE.Vector2(r, y)), 16), gold, x, 0.3, 1.5); }
    // medallists on the steps, a hostess line behind and a bank of photographers in front
    const face = g.rotation.y, at = (lx, lz) => [g.position.x + Math.cos(face) * lx + Math.sin(face) * lz, g.position.z - Math.sin(face) * lx + Math.cos(face) * lz];
    for (const [lx, h] of [[0, 1.5], [-2.3, 1.12], [2.3, 0.88]]) { const [x, z] = at(lx, 0); crowd.add('podium', x, g.position.y + h + 0.06, z, face, lx === 0 ? 0.52 : 0.38); }
    for (const lx of [-3.9, 3.9]) { const [x, z] = at(lx, -0.4); crowd.add('podium', x, g.position.y + 0.3, z, face, 0.15); }
    for (let i = 0; i < 26; i++) {
      const [x, z] = at(-5 + (i % 13) * 0.82 + (rand() - 0.5) * 0.3, 4.4 + Math.floor(i / 13) * 1.0 + (rand() - 0.5) * 0.4);
      crowd.add('podium', x, t.heightAt(x, z) - 0.03, z, face + Math.PI, i % 3 ? 0.65 : 0.1);
    }
    props.village.keepOut.push([g.position.x, g.position.z, 7]);
  }

  // ---------- commentary tower ----------
  {
    const g = spot(L + 46, t.widthAt(L + 46) + 8);
    for (const x of [-2, 2]) for (const z of [-1.6, 1.6]) truss(g, new THREE.Vector3(x, -1.5, z), new THREE.Vector3(x, 5, z), 0.18, 7, steel);
    box(g, 5.4, 0.25, 4.4, 0, 5, 0, dark);
    box(g, 5, 1.0, 4, 0, 5.6, 0, red);
    box(g, 4.9, 1.5, 3.9, 0, 6.85, 0, glass);
    for (const x of [-2.48, -0.83, 0.83, 2.48]) for (const z of [-1.97, 1.97]) box(g, 0.1, 1.55, 0.1, x, 6.85, z, white);
    box(g, 5.6, 0.3, 4.7, 0, 7.75, 0, white);
    const s = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 0.75), new THREE.MeshStandardMaterial({ map: textTex('RACE CONTROL', 512, 88, '#101319', '#4fd1ff'), roughness: 0.6 })); s.position.set(0, 5.6, 2.02); g.add(s);
    for (const x of [-1.6, 1.4]) { cyl(g, 0.03, 0.03, 1.8, x, 8.8, -0.8, steel); mesh(g, new THREE.SphereGeometry(0.4, 14, 8, 0, Math.PI * 2, 0, Math.PI / 3), white, x + 0.5, 8.1, 0.6, -0.9); }
    props.village.keepOut.push([g.position.x, g.position.z, 5]);
  }

  // ---------- camera crews on scaffolds ----------
  for (const [s, side] of [[L + 5, 1], [L + 38, -1], [L - 36, -1]]) {
    const g = spot(s, side * (t.widthAt(s) + 3.2));
    for (const x of [-0.9, 0.9]) for (const z of [-0.9, 0.9]) cyl(g, 0.06, 0.06, 2.6, x, 0.9, z, steel);
    for (const x of [-0.9, 0.9]) { strut(g, new THREE.Vector3(x, 0, -0.9), new THREE.Vector3(x, 2.1, 0.9), 0.03, steel); strut(g, new THREE.Vector3(x, 0, 0.9), new THREE.Vector3(x, 2.1, -0.9), 0.03, steel); }
    box(g, 2.1, 0.1, 2.1, 0, 2.2, 0, dark);
    for (const x of [-1, 1]) box(g, 0.06, 0.06, 2.1, x, 3.2, 0, steel);
    for (const a of [0, 2.09, 4.18]) strut(g, new THREE.Vector3(0.25, 3.3, 0.45), new THREE.Vector3(0.25 + Math.sin(a) * 0.35, 2.25, 0.45 + Math.cos(a) * 0.35), 0.025, dark);
    box(g, 0.28, 0.3, 0.62, 0.25, 3.48, 0.45, dark);
    cyl(g, 0.11, 0.14, 0.34, 0.25, 3.48, 0.92, dark, Math.PI / 2);
    cyl(g, 0.1, 0.1, 0.02, 0.25, 3.48, 1.1, M(0x3a6ea8, 0.05, 0.9), Math.PI / 2);
    box(g, 0.05, 0.05, 0.05, 0.25, 3.68, 0.2, M(0x400000, 0.4, 0, { emissive: 0xff2020, emissiveIntensity: 3 }));
    crowd.add(`crew${s}${side}`, g.position.x - Math.sin(g.rotation.y) * 0.15, g.position.y + 2.25, g.position.z - Math.cos(g.rotation.y) * 0.15, g.rotation.y);
    props.village.keepOut.push([g.position.x, g.position.z, 2]);
  }

  // ---------- floodlight masts ----------
  for (const s of [L - 24, L + 58]) for (const side of [-1, 1]) {
    const g = spot(s, side * (t.widthAt(s) + 12.5));
    truss(g, new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 14, 0), 0.34, 14, steel);
    box(g, 3.2, 1.5, 0.25, 0, 14.6, 0.3, dark, 0.35);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) box(g, 0.55, 0.45, 0.1, -1.05 + i * 0.7, 14.3 + j * 0.62, 0.46 - j * 0.2, lamp, 0.35);
  }

  // ---------- flags, tents and an inflatable bottle ----------
  const flagCols = [0xd62828, 0x1456a8, 0xffd23f, 0x12906a, 0xf4f4f0, 0xff7f11, 0x7b2cbf, 0x0096c7];
  for (const side of [-1, 1]) for (let i = 0; i < 6; i++) {
    const s = L + 44 + i * 9, g = spot(s, side * (t.widthAt(s) + 6.5), 'up');
    cyl(g, 0.045, 0.07, 6.4, 0, 3.2, 0, steel); mesh(g, new THREE.SphereGeometry(0.09, 10, 8), gold, 0, 6.45, 0);
    const col = flagCols[(i + (side > 0 ? 3 : 0)) % flagCols.length];
    const geo = new THREE.PlaneGeometry(1.8, 1.1, 8, 1); geo.translate(0.9, 0, 0);
    const pp = geo.attributes.position; for (let k = 0; k < pp.count; k++) pp.setZ(k, Math.sin(pp.getX(k) * 3.4) * 0.16 * pp.getX(k));
    geo.computeVertexNormals();
    const flag = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, side: THREE.DoubleSide, roughness: 0.7 })); flag.position.set(0, 5.75, 0); g.add(flag);
    flag.userData.dynamic = true;
    props.animated.push({ obj: flag, type: 'flag', base: 0.3, ph: rand() * 6 });
  }
  for (const [s, side, col] of [[L + 100, -1, red], [L + 108, -1, white], [L + 100, 1, blue], [L + 108, 1, red]]) {
    const g = spot(s, side * (t.widthAt(s) * 0.6));
    for (const x of [-1.9, 1.9]) for (const z of [-1.9, 1.9]) cyl(g, 0.05, 0.05, 2.4, x, 1.2, z, steel);
    mesh(g, new THREE.ConeGeometry(2.9, 1.5, 4), col, 0, 3.15, 0, 0, Math.PI / 4);
    box(g, 4.1, 0.4, 4.1, 0, 2.35, 0, col);
    box(g, 3.2, 0.9, 0.9, 0, 0.45, 0.9, white);
    for (let i = 0; i < 4; i++) crowd.add('tents', g.position.x + (rand() - 0.5) * 5, g.position.y, g.position.z + (rand() - 0.5) * 5, rand() * 6.28);
    props.village.keepOut.push([g.position.x, g.position.z, 4]);
  }
  for (const side of [-1, 1]) {
    const g = spot(L + 24, side * (t.widthAt(L + 24) - 3), 'up');
    const prof = [[0.001, 0], [1.1, 0.1], [1.15, 0.6], [1.15, 3.2], [0.95, 3.8], [0.45, 4.4], [0.4, 5], [0.46, 5.05], [0.46, 5.3], [0.001, 5.3]].map(([r, y]) => new THREE.Vector2(r, y));
    const skin = textTex('KESTREL', 512, 256, side > 0 ? '#101216' : '#e0412f', '#ffd23f', 'ALPINE ENERGY'); skin.wrapS = THREE.RepeatWrapping; skin.repeat.x = 2;
    mesh(g, new THREE.LatheGeometry(prof, 28), new THREE.MeshStandardMaterial({ map: skin, roughness: 0.45 }), 0, 0, 0);
    props.colliderAt(g.position.x, g.position.z, 1.2);
  }

  // ---------- team flags and fans at the start and checkpoints ----------
  for (const [a, b, key] of [[-32, 30, 'start'], ...t.checkpoints.map((s, i) => [s - 14, s + 16, `cp${i}`])]) for (const side of [-1, 1]) {
    for (let s = a; s < b; s += 0.95) {
      if (rand() < 0.55) continue;
      const g = ground(s, side * (t.widthAt(s) + 3.3 + rand() * 1.3));
      if (props.village.blocks(g.x, g.z) && key !== 'start') continue;
      crowd.add(`${key}${side}`, g.x, g.y - 0.03, g.z, headingTo(g.x, g.z, s));
    }
  }
}
