// Procedural rider: board + layered body with two-bone IK legs and arms, posed from the physics state.
// Local frame: board along +z (nose), rider faces +x (toe edge), y up.
import * as THREE from 'three';
import { lerp, clamp } from '../util/math.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { jacketTexture, sleeveTexture, pantsTexture, gaiterTexture, fabricMaterial } from './gear.js';

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3();

function boardGeometry() {
  const w = 0.135, L = 0.78, r = 0.13;
  const sh = new THREE.Shape();
  sh.moveTo(-w, -L + r); sh.lineTo(-w + 0.01, L - r); sh.quadraticCurveTo(-w + 0.01, L, 0, L); sh.quadraticCurveTo(w - 0.01, L, w - 0.01, L - r);
  sh.lineTo(w, -L + r); sh.quadraticCurveTo(w, -L, 0, -L); sh.quadraticCurveTo(-w, -L, -w, -L + r);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.022, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1, curveSegments: 8 });
  g.rotateX(-Math.PI / 2); // shape y -> -z ... fix orientation below
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = -p.getZ(i);
    const az = Math.abs(z); const lift = az > 0.55 ? Math.pow(az - 0.55, 2) * 1.6 : 0;
    p.setXYZ(i, x, y + lift, z);
    uv.setXY(i, (x + w) / (2 * w), (z + L) / (2 * L));
  }
  g.computeVertexNormals();
  return g;
}

function boardTexture(board) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 512; const x = c.getContext('2d');
  const col = '#' + board.color.toString(16).padStart(6, '0');
  x.fillStyle = col; x.fillRect(0, 0, 64, 512);
  x.globalAlpha = 0.9;
  if (board.graphic === 'stripe') { x.fillStyle = '#ffffff'; x.fillRect(26, 0, 12, 512); x.fillStyle = '#ffd23f'; x.fillRect(20, 0, 4, 512); }
  if (board.graphic === 'arrow') { x.fillStyle = '#ffffff'; for (let i = 0; i < 6; i++) { x.beginPath(); x.moveTo(8, 470 - i * 80); x.lineTo(32, 430 - i * 80); x.lineTo(56, 470 - i * 80); x.lineTo(48, 478 - i * 80); x.lineTo(32, 450 - i * 80); x.lineTo(16, 478 - i * 80); x.fill(); } }
  if (board.graphic === 'dots') { x.fillStyle = '#fff6c9'; for (let i = 0; i < 40; i++) { x.beginPath(); x.arc((i * 37) % 64, (i * 97) % 512, 4 + (i % 4) * 2, 0, 7); x.fill(); } }
  if (board.graphic === 'wave') { x.strokeStyle = '#1b3a5c'; x.lineWidth = 6; for (let j = 0; j < 5; j++) { x.beginPath(); for (let y = 0; y < 512; y += 8) x.lineTo(32 + Math.sin(y / 30 + j) * 20, y + j * 20); x.stroke(); } }
  if (board.graphic === 'check') { for (let i = 0; i < 64; i++) { x.fillStyle = (i + Math.floor(i / 2)) % 2 ? '#ffffff' : '#1b1b1b'; x.fillRect((i % 2) * 32, Math.floor(i / 2) * 16, 32, 16); } }
  if (board.graphic === 'glow') { x.strokeStyle = '#39ff9e'; x.lineWidth = 4; x.strokeRect(6, 6, 52, 500); x.beginPath(); x.moveTo(32, 40); x.lineTo(32, 470); x.stroke(); }
  x.globalAlpha = 1; x.fillStyle = 'rgba(255,255,255,0.85)'; x.font = 'bold 22px system-ui'; x.save(); x.translate(40, 300); x.rotate(-Math.PI / 2); x.fillText('POWDER', 0, 0); x.restore();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// Limbs are tapered open cylinders of unit length (stretched to the bone) with round joint caps, so
// nothing squashes as the bone length changes.
const limbGeoCache = new Map();
function limbGeo(r0, r1) {
  const k = r0 + ':' + r1;
  if (!limbGeoCache.has(k)) { const g = new THREE.CylinderGeometry(r1, r0, 1, 12, 1, true); limbGeoCache.set(k, g); }
  return limbGeoCache.get(k);
}
const jointGeo = new THREE.SphereGeometry(1, 12, 8);
function limb(r0, r1, mat) {
  const m = new THREE.Mesh(limbGeo(r0, r1), mat);
  m.castShadow = true; m.userData.r = r0; return m;
}
function joint(r, mat) { const m = new THREE.Mesh(jointGeo, mat); m.scale.setScalar(r); return m; }
function placeLimb(m, a, b) {
  tmpA.subVectors(b, a); const len = tmpA.length();
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, tmpA.normalize());
  m.scale.set(1, Math.max(0.01, len), 1);
}
// torso: a lathed jacket shape (hips -> chest -> shoulders -> collar), unit height
// Profile runs from the hem (below the hips) to the collar; v follows height so the jacket print lines up.
function torsoGeo() {
  const prof = [[0, -0.32], [0.168, -0.32], [0.176, -0.22], [0.168, -0.05], [0.16, 0.12], [0.165, 0.35], [0.182, 0.6], [0.186, 0.78], [0.165, 0.9], [0.11, 0.98], [0.085, 1.02], [0, 1.02]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const g = new THREE.LatheGeometry(prof, 24);
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setY(i, (p.getY(i) + 0.32) / 1.34);
  g.computeVertexNormals();
  return g;
}
// two-bone IK: returns joint position, bending toward `pole`
function ik(root, end, l1, l2, pole, out) {
  tmpB.subVectors(end, root); let d = tmpB.length(); const dir = tmpB.normalize();
  d = clamp(d, 0.05, l1 + l2 - 0.001);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  tmpC.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  return out.copy(root).addScaledVector(dir, a).addScaledVector(tmpC, h);
}

// Rigid sub-assemblies (helmet shell, boot, glove, bindings) become one mesh each, coloured per vertex,
// so a rider costs a few dozen draw calls instead of a hundred.
function merged(parts, mat) {
  const geos = parts.map(([g, color, pos, rot, scl]) => {
    const m = new THREE.Matrix4().compose(pos || new THREE.Vector3(), new THREE.Quaternion().setFromEuler(rot || new THREE.Euler()), scl || new THREE.Vector3(1, 1, 1));
    const gg = g.clone(); gg.applyMatrix4(m);
    for (const k of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(k)) gg.deleteAttribute(k);
    const col = new THREE.Color(color), n = gg.attributes.position.count, ca = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { ca[i * 3] = col.r; ca[i * 3 + 1] = col.g; ca[i * 3 + 2] = col.b; }
    gg.setAttribute('color', new THREE.BufferAttribute(ca, 3));
    return gg;
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
  mat.vertexColors = true;
  return mesh;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z), E = (x, y, z) => new THREE.Euler(x, y, z);

export class RiderModel {
  constructor(rider, board) {
    this.rider = rider; this.board = board;
    const c = rider.colors;
    this.root = new THREE.Group();
    this.tilt = new THREE.Group(); this.root.add(this.tilt);
    this.body = new THREE.Group(); this.tilt.add(this.body);
    const jacket = fabricMaterial(jacketTexture(c), { sheen: 0.55 });
    const sleeve = fabricMaterial(sleeveTexture(c), { sheen: 0.55 });
    const thighMat = fabricMaterial(pantsTexture(c, false), { roughness: 0.78, sheen: 0.4 });
    const shinMat = fabricMaterial(pantsTexture(c, true), { roughness: 0.8, sheen: 0.4 });
    const pants = fabricMaterial(null, { roughness: 0.8, sheen: 0.4 }); pants.color.set(c.pants);
    const plain = fabricMaterial(null, { sheen: 0.55 }); plain.color.set(c.jacket);
    const accent = new THREE.MeshStandardMaterial({ color: c.accent, roughness: 0.6, emissive: c.neon ? c.accent : 0x000000, emissiveIntensity: c.neon ? 2.2 : 0 });
    const helmet = new THREE.MeshPhysicalMaterial({ color: c.helmet, roughness: 0.35, metalness: 0.0, clearcoat: 0.8, clearcoatRoughness: 0.2 });
    const skin = new THREE.MeshStandardMaterial({ color: c.skin, roughness: 0.6 });
    const glove = fabricMaterial(null, { roughness: 0.85, sheen: 0.3 }); glove.color.set(0x1b1c21);
    const goggle = new THREE.MeshStandardMaterial({ color: 0x141418, roughness: 0.45, metalness: 0.2 });
    this.mats = { jacket, accent };

    // board: top sheet and base share the graphic, steel edges and sidewalls are their own material
    const bm = new THREE.MeshStandardMaterial({ map: boardTexture(board), roughness: 0.35, metalness: 0.15, emissive: board.glow ? 0x39ff9e : 0x000000, emissiveIntensity: board.glow ? 0.25 : 0 });
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.3, metalness: 0.9 });
    this.boardMesh = new THREE.Mesh(boardGeometry(), [bm, edgeMat]); this.boardMesh.position.y = 0.02; this.boardMesh.castShadow = true;
    this.body.add(this.boardMesh);
    // bindings: baseplate, highback on the heel side, ankle and toe straps in the accent colour
    {
      const parts = [];
      const hbG = new THREE.CylinderGeometry(0.085, 0.09, 0.2, 12, 1, true, Math.PI, Math.PI);
      for (const z of [0.25, -0.25]) {
        parts.push([new THREE.BoxGeometry(0.27, 0.025, 0.15), 0x15161a, V(0, 0.06, z)]);
        parts.push([hbG, 0x15161a, V(-0.04, 0.17, z), E(0, 0, 0.18)]);
        parts.push([new THREE.TorusGeometry(0.078, 0.016, 6, 14, Math.PI), c.accent, V(-0.01, 0.15, z), E(Math.PI / 2, 0, -Math.PI / 2 - 0.5)]);
        parts.push([new THREE.TorusGeometry(0.07, 0.013, 6, 14, Math.PI), c.accent, V(0.1, 0.075, z), E(0, Math.PI / 2, 0), V(1, 0.6, 1)]);
      }
      const bm2 = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.2, side: THREE.DoubleSide });
      const bind = merged(parts, bm2); bind.castShadow = true; this.body.add(bind);
    }
    // legs: baggy pants, flared over the boots like snow gaiters
    this.thighs = [limb(0.102, 0.088, thighMat), limb(0.102, 0.088, thighMat)];
    this.shins = [limb(0.08, 0.094, shinMat), limb(0.08, 0.094, shinMat)];
    this.knees = [joint(0.086, pants), joint(0.086, pants)];
    this.hipJ = [joint(0.105, pants), joint(0.105, pants)];
    const bootMat = new THREE.MeshStandardMaterial({ roughness: 0.6 });
    const bootParts = () => [
      [new THREE.BoxGeometry(0.31, 0.045, 0.145), 0x101114],
      [new THREE.CylinderGeometry(0.072, 0.082, 0.16, 14), 0x24262b, V(-0.02, 0.09, 0)],
      [new THREE.SphereGeometry(0.078, 14, 10), 0x24262b, V(0.06, 0.045, 0), null, V(1.55, 0.72, 0.95)],
      [new THREE.BoxGeometry(0.06, 0.012, 0.05), c.accent, V(0.07, 0.085, 0), E(0, 0, -0.5)],
    ];
    this.boots = [0, 1].map(() => { const b = merged(bootParts(), bootMat); b.castShadow = true; return b; });
    // arms: shell sleeves, gauntlet gloves with a thumb
    this.uarms = [limb(0.07, 0.062, sleeve), limb(0.07, 0.062, sleeve)];
    this.larms = [limb(0.062, 0.056, sleeve), limb(0.062, 0.056, sleeve)];
    this.elbows = [joint(0.062, plain), joint(0.062, plain)];
    this.shoulders = [joint(0.074, plain), joint(0.074, plain)];
    this.cuffs = [0, 1].map(() => new THREE.Mesh(new THREE.CylinderGeometry(0.066, 0.06, 0.1, 14), glove));
    const handParts = () => [
      [new THREE.SphereGeometry(1, 14, 10), 0x1b1c21, null, null, V(0.05, 0.068, 0.04)],
      [new THREE.SphereGeometry(1, 10, 8), 0x2c2a28, V(0, 0.01, -0.012), null, V(0.045, 0.05, 0.03)],
      [new THREE.CapsuleGeometry(0.019, 0.035, 4, 8), 0x1b1c21, V(0.035, 0, 0.015), E(0, 0, -0.6)],
    ];
    const gloveMat = fabricMaterial(null, { roughness: 0.85, sheen: 0.3 });
    this.hands = [0, 1].map(() => merged(handParts(), gloveMat));
    this.torso = new THREE.Mesh(torsoGeo(), jacket); this.torso.castShadow = true;
    this.pelvisM = new THREE.Mesh(new THREE.SphereGeometry(0.15, 14, 10), pants); this.pelvisM.scale.set(0.95, 0.75, 1.2);
    this.stripe = new THREE.Group(); // jacket print carries the trims now
    // hood lying on the upper back, and a tall collar
    this.hood = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), plain); this.hood.castShadow = true;
    this.collar = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.11, 0.1, 18, 1, true), plain); this.collar.material = plain.clone(); this.collar.material.side = THREE.DoubleSide;
    this.pack = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.16, 4, 10), new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.8 })); this.pack.scale.set(0.6, 1, 1.1); this.pack.castShadow = true;
    // head: helmet with ear pads, vents and a visor lip; goggles; gaiter pulled up to the nose
    this.head = new THREE.Group();
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.104, 16, 12), skin); face.scale.set(1, 1.12, 0.95); face.position.y = -0.015;
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), skin); nose.position.set(0.1, -0.035, 0); nose.scale.set(1.2, 1, 0.9);
    const soft = new THREE.Color(c.helmet).multiplyScalar(0.55).getHex();
    const shell = [
      [new THREE.SphereGeometry(0.142, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), c.helmet, V(0, 0.01, 0), null, V(1.08, 1, 1.02)],
      [new THREE.TorusGeometry(0.13, 0.012, 6, 28), soft, V(0, -0.024, 0), E(Math.PI / 2, 0, 0), V(1.08, 1.02, 1)],
      [new THREE.CylinderGeometry(0.155, 0.152, 0.018, 20, 1, false, -0.7, 1.4), c.helmet, V(0.005, 0.07, 0), E(0, Math.PI / 2, 0)],
      [new THREE.SphereGeometry(1, 12, 8), soft, V(-0.01, -0.045, 0.125), null, V(0.055, 0.065, 0.03)],
      [new THREE.SphereGeometry(1, 12, 8), soft, V(-0.01, -0.045, -0.125), null, V(0.055, 0.065, 0.03)],
      ...[-0.05, 0, 0.05].map((z) => [new THREE.BoxGeometry(0.11, 0.012, 0.016), soft, V(-0.02, 0.143, z)]),
    ];
    helmet.color.set(0xffffff);
    const helm = merged(shell, helmet);
    const lensMat = new THREE.MeshPhysicalMaterial({ color: c.accent, roughness: 0.04, metalness: 0.9, envMapIntensity: 2.4, iridescence: 1, iridescenceIOR: 1.7, clearcoat: 1 });
    const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.143, 0.143, 0.098, 24, 1, true, -1.25, 2.5), goggle); frame.rotation.y = Math.PI / 2; frame.position.y = 0.005; frame.material = goggle.clone(); frame.material.side = THREE.DoubleSide;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.147, 0.147, 0.078, 24, 1, true, -1.1, 2.2), lensMat); lens.rotation.y = Math.PI / 2; lens.position.y = 0.005;
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.042, 24, 1, true, 1.25, Math.PI * 2 - 2.5), new THREE.MeshStandardMaterial({ color: c.accent, roughness: 0.7, side: THREE.DoubleSide })); strap.rotation.y = Math.PI / 2; strap.position.y = 0.005;
    const gaiter = new THREE.Mesh(new THREE.CylinderGeometry(0.106, 0.098, 0.1, 20, 1, true), fabricMaterial(gaiterTexture(c), { roughness: 0.9, sheen: 0.2, side: THREE.DoubleSide })); gaiter.position.y = -0.085;
    this.head.add(face, nose, helm, frame, lens, strap, gaiter);
    face.castShadow = helm.castShadow = true;
    // small pieces that vanish at a distance, and parts that are too small to need a shadow
    this.detail = [...this.knees, ...this.hipJ, ...this.elbows, ...this.shoulders, ...this.cuffs, this.hood, this.collar, this.pack, this.pelvisM, nose, strap, gaiter];
    for (const m of [...this.boots, this.hood, this.pack, face]) m.castShadow = false;
    [...this.thighs, ...this.shins, ...this.knees, ...this.hipJ, ...this.boots, ...this.uarms, ...this.larms, ...this.elbows, ...this.shoulders, ...this.cuffs, ...this.hands, this.torso, this.pelvisM, this.stripe, this.hood, this.collar, this.pack, this.head].forEach((m) => this.body.add(m));

    this.p = { crouch: 0.2, lean: 0, twist: 0, armL: new THREE.Vector3(), armR: new THREE.Vector3(), flail: 0 };
    this.v = { hip: new THREE.Vector3(), knee: new THREE.Vector3(), foot: new THREE.Vector3(), sh: new THREE.Vector3(), el: new THREE.Vector3(), hand: new THREE.Vector3(), neck: new THREE.Vector3(), pole: new THREE.Vector3() };
    this.qYaw = new THREE.Quaternion(); this.qTilt = new THREE.Quaternion(); this.qEdge = new THREE.Quaternion(); this.qFlip = new THREE.Quaternion();
    this.normal = new THREE.Vector3(0, 1, 0);
    this.time = Math.random() * 10;
  }

  setVisible(v) { this.root.visible = v; }

  // level of detail by distance from the camera
  setDetail(on) {
    if (on === this.detailOn) return;
    this.detailOn = on;
    for (const m of this.detail) m.visible = on;
  }

  // fade out a rider that is right in front of the lens, so it never fills the screen
  setFade(a) {
    if (a === this.fade) return;
    this.fade = a;
    if (!this.allMats) { const set = new Set(); this.root.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => set.add(m)); }); this.allMats = [...set]; }
    const see = a > 0.02, tr = a < 0.999;
    this.root.visible = see;
    for (const m of this.allMats) { if (m.alphaHash !== tr) { m.alphaHash = tr; m.needsUpdate = true; } m.opacity = a; } // dithered, so depth stays correct
    this.root.traverse((o) => { if (!o.isMesh) return; o.userData.cs ??= o.castShadow; o.castShadow = see && o.userData.cs; });
  }

  update(st, dt) {
    this.time += dt;
    const p = this.p, v = this.v;
    // root transform
    this.root.position.set(st.x, st.y, st.z);
    const grounded = st.mode === 'ground' || st.mode === 'rail';
    this.normal.lerp(tmpA.set(grounded ? st.nx : 0, grounded ? st.ny : 1, grounded ? st.nz : 0), 1 - Math.exp(-12 * dt)).normalize();
    this.qYaw.setFromAxisAngle(UP, st.yaw);
    this.qTilt.setFromUnitVectors(UP, this.normal);
    this.root.quaternion.copy(this.qTilt).multiply(this.qYaw);
    const edge = st.mode === 'crash' ? 0 : st.edge;
    // carve: board and body roll onto the edge (toe edge is +x)
    this.qEdge.setFromAxisAngle(tmpA.set(0, 0, 1), -edge * 0.55);
    this.qFlip.setFromAxisAngle(tmpB.set(1, 0, 0), st.mode === 'crash' ? st.pitch : st.pitch);
    this.tilt.quaternion.copy(this.qEdge).multiply(this.qFlip);
    if (st.mode === 'crash') this.tilt.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(tmpC.set(0, 0, 1), st.roll));
    if (st.mode === 'rail') this.body.rotation.y = lerp(this.body.rotation.y, Math.PI / 2, 1 - Math.exp(-14 * dt));
    else this.body.rotation.y = lerp(this.body.rotation.y, 0, 1 - Math.exp(-14 * dt));
    this.body.position.y = st.mode === 'air' ? 0 : 0;

    // pose targets
    const facing = st.switch ? -1 : 1;
    p.crouch = lerp(p.crouch, st.mode === 'crash' ? 0.5 : st.crouch, 1 - Math.exp(-10 * dt));
    p.flail = lerp(p.flail, st.mode === 'crash' ? 1 : 0, 1 - Math.exp(-8 * dt));
    const c = p.crouch;
    const hipY = 0.93 - c * 0.38;
    const hipX = 0.02 * facing + c * 0.05 * facing;
    const lean = edge * 0.25 * facing;
    // legs
    for (let i = 0; i < 2; i++) {
      const fz = i === 0 ? 0.26 : -0.26;
      v.hip.set(hipX + lean * 0.3, hipY, fz * 0.42);
      v.foot.set(-0.01 * facing, 0.2, fz);
      v.pole.set(facing, 0.1, fz * 0.6);
      ik(v.hip, v.foot, 0.45, 0.45, v.pole, v.knee);
      placeLimb(this.thighs[i], v.hip, v.knee);
      placeLimb(this.shins[i], v.knee, v.foot);
      this.knees[i].position.copy(v.knee); this.hipJ[i].position.copy(v.hip);
      this.boots[i].position.set(0, 0.08, fz); this.boots[i].rotation.y = facing > 0 ? 0 : Math.PI;
    }
    // torso
    const tf = (0.18 + c * 0.42) * facing + lean;
    v.neck.set(hipX + Math.sin(tf) * 0.55, hipY + Math.cos(tf) * 0.55, 0);
    const twist = st.mode === 'air' ? clamp(st.spinVel * 0.04, -0.4, 0.4) : edge * 0.15;
    v.neck.z += twist * 0.3;
    v.hip.set(hipX, hipY, 0);
    tmpC.copy(v.hip).setY(hipY - 0.04);
    this.torso.position.copy(tmpC);
    this.torso.quaternion.setFromUnitVectors(UP, tmpA.subVectors(v.neck, tmpC).normalize());
    this.torso.scale.set(0.84, tmpB.subVectors(v.neck, tmpC).length(), 1.06);
    if (facing < 0) this.torso.rotateY(Math.PI); // zip stays on the chest when riding switch
    this.pelvisM.position.copy(v.hip);
    this.collar.position.copy(v.neck).addScaledVector(tmpA.subVectors(v.neck, v.hip).normalize(), 0.02); this.collar.quaternion.copy(this.torso.quaternion);
    this.hood.position.copy(v.neck).add(tmpA.set(-0.1 * facing, -0.04, 0)); this.hood.quaternion.copy(this.torso.quaternion); this.hood.rotateZ(0.9 * facing); this.hood.scale.set(1, 0.7, 1.05);
    this.pack.position.copy(v.hip).lerp(v.neck, 0.5).add(tmpA.set(-0.19 * facing, 0, 0)); this.pack.quaternion.copy(this.torso.quaternion);
    this.head.position.copy(v.neck).add(tmpA.copy(v.neck).sub(v.hip).normalize().multiplyScalar(0.16));
    // head looks along the direction of travel (+z) with the face toward +x
    this.head.rotation.set(0, facing > 0 ? 0 : Math.PI, 0);
    this.head.rotateY(0.9 * facing * (st.mode === 'air' ? 0.6 : 1));
    // arms
    const grab = st.mode === 'air' ? st.grab : -1;
    for (let i = 0; i < 2; i++) {
      const front = i === 0 ? 1 : -1; // front arm toward the nose
      v.sh.copy(v.neck).add(tmpA.set(-0.02 * facing, -0.07, front * 0.17));
      let target;
      if (p.flail > 0.3) target = tmpB.set(Math.sin(this.time * 13 + i * 2) * 0.4, v.neck.y + 0.25 * Math.sin(this.time * 9 + i), front * 0.5);
      else if (grab >= 0 && ((grab === 0 && front < 0) || (grab === 1 && front > 0) || (grab === 2 && front > 0) || (grab === 3 && front < 0))) {
        const toe = grab === 0 ? 1 : -1; target = tmpB.set(toe * 0.15 * facing, 0.08, front * 0.05);
      } else if (st.mode === 'rail') target = tmpB.set(0.1 * facing, v.neck.y - 0.1, front * 0.62);
      else if (st.boosting || st.tuck) target = tmpB.set(-0.05 * facing, hipY + 0.05, front * 0.32);
      else target = tmpB.set((0.12 + Math.abs(edge) * 0.2) * facing, v.neck.y - 0.42 + Math.sin(this.time * 2 + i) * 0.02, front * (0.45 + Math.abs(edge) * 0.1));
      v.hand.copy(target);
      v.pole.set(-0.3 * facing, -1, front * 0.4);
      ik(v.sh, v.hand, 0.3, 0.3, v.pole, v.el);
      placeLimb(this.uarms[i], v.sh, v.el); placeLimb(this.larms[i], v.el, v.hand);
      this.shoulders[i].position.copy(v.sh); this.elbows[i].position.copy(v.el);
      this.cuffs[i].position.copy(v.el).lerp(v.hand, 0.86); this.cuffs[i].quaternion.copy(this.larms[i].quaternion);
      this.hands[i].position.copy(v.hand).addScaledVector(tmpA.subVectors(v.hand, v.el).normalize(), 0.035); this.hands[i].quaternion.copy(this.larms[i].quaternion);
    }
  }
}
