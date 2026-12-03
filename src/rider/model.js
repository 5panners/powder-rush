// Procedural rider: board + layered body with two-bone IK legs and arms, posed from the physics state.
// Local frame: board along +z (nose), rider faces +x (toe edge), y up.
import * as THREE from 'three';
import { lerp, clamp } from '../util/math.js';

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

function limb(r, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, 1, 4, 10), mat);
  m.castShadow = true; m.userData.r = r; return m;
}
function placeLimb(m, a, b) {
  tmpA.subVectors(b, a); const len = tmpA.length();
  m.position.addVectors(a, b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(UP, tmpA.normalize());
  m.scale.set(1, Math.max(0.01, len), 1); // capsule cylinder part is 1 unit long
}
// two-bone IK: returns joint position, bending toward `pole`
function ik(root, end, l1, l2, pole, out) {
  tmpB.subVectors(end, root); let d = tmpB.length(); const dir = tmpB.normalize();
  d = clamp(d, 0.05, l1 + l2 - 0.001);
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  tmpC.copy(pole).addScaledVector(dir, -pole.dot(dir)).normalize();
  return out.copy(root).addScaledVector(dir, a).addScaledVector(tmpC, h);
}

export class RiderModel {
  constructor(rider, board) {
    this.rider = rider; this.board = board;
    const c = rider.colors;
    this.root = new THREE.Group();
    this.tilt = new THREE.Group(); this.root.add(this.tilt);
    this.body = new THREE.Group(); this.tilt.add(this.body);
    const jacket = new THREE.MeshStandardMaterial({ color: c.jacket, roughness: 0.75, sheen: 1 });
    const pants = new THREE.MeshStandardMaterial({ color: c.pants, roughness: 0.85 });
    const accent = new THREE.MeshStandardMaterial({ color: c.accent, roughness: 0.6, emissive: c.neon ? c.accent : 0x000000, emissiveIntensity: c.neon ? 2.2 : 0 });
    const helmet = new THREE.MeshStandardMaterial({ color: c.helmet, roughness: 0.25, metalness: 0.1 });
    const skin = new THREE.MeshStandardMaterial({ color: c.skin, roughness: 0.6 });
    const glove = new THREE.MeshStandardMaterial({ color: 0x1a1a1f, roughness: 0.7 });
    const boot = new THREE.MeshStandardMaterial({ color: 0x24262b, roughness: 0.6 });
    const goggle = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.05, metalness: 1, envMapIntensity: 2.5 });
    this.mats = { jacket, accent };

    // board
    const bm = new THREE.MeshStandardMaterial({ map: boardTexture(board), roughness: 0.35, metalness: 0.15, emissive: board.glow ? 0x39ff9e : 0x000000, emissiveIntensity: board.glow ? 0.25 : 0, emissiveMap: board.glow ? null : null });
    this.boardMesh = new THREE.Mesh(boardGeometry(), bm); this.boardMesh.position.y = 0.02; this.boardMesh.castShadow = true;
    this.body.add(this.boardMesh);
    for (const z of [0.25, -0.25]) {
      const bind = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.13), new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.5 }));
      bind.position.set(0, 0.07, z); this.body.add(bind);
      const hb = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.012, 4, 10, Math.PI), accent); hb.position.set(-0.04, 0.1, z); hb.rotation.y = Math.PI / 2; this.body.add(hb);
    }
    // limbs
    this.thighs = [limb(0.075, pants), limb(0.075, pants)];
    this.shins = [limb(0.062, pants), limb(0.062, pants)];
    this.boots = [0, 1].map(() => { const b = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.13, 0.13), boot); b.castShadow = true; return b; });
    this.uarms = [limb(0.058, jacket), limb(0.058, jacket)];
    this.larms = [limb(0.05, jacket), limb(0.05, jacket)];
    this.hands = [0, 1].map(() => { const h = new THREE.Mesh(new THREE.SphereGeometry(0.058, 10, 8), glove); h.castShadow = true; return h; });
    this.torso = limb(0.165, jacket);
    this.pelvisM = new THREE.Mesh(new THREE.SphereGeometry(0.15, 12, 10), pants); this.pelvisM.scale.set(1, 0.8, 1.15);
    this.stripe = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.018, 6, 20), accent);
    this.pack = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 0.24), new THREE.MeshStandardMaterial({ color: 0x2b2f38, roughness: 0.8 }));
    this.head = new THREE.Group();
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 12), skin); face.scale.set(1, 1.1, 0.95);
    const helm = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.58), helmet); helm.position.y = 0.02;
    const gog = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.128, 0.075, 16, 1, true, -1.25, 2.5), goggle); gog.position.y = 0.0; gog.rotation.y = Math.PI / 2;
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.129, 0.012, 4, 20), new THREE.MeshStandardMaterial({ color: 0x1c1c22, roughness: 0.6 })); strap.rotation.x = Math.PI / 2;
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.04, 6, 14), accent); scarf.rotation.x = Math.PI / 2; scarf.position.y = -0.14;
    this.head.add(face, helm, gog, strap, scarf);
    face.castShadow = helm.castShadow = true;
    [...this.thighs, ...this.shins, ...this.boots, ...this.uarms, ...this.larms, ...this.hands, this.torso, this.pelvisM, this.stripe, this.pack, this.head].forEach((m) => this.body.add(m));

    this.p = { crouch: 0.2, lean: 0, twist: 0, armL: new THREE.Vector3(), armR: new THREE.Vector3(), flail: 0 };
    this.v = { hip: new THREE.Vector3(), knee: new THREE.Vector3(), foot: new THREE.Vector3(), sh: new THREE.Vector3(), el: new THREE.Vector3(), hand: new THREE.Vector3(), neck: new THREE.Vector3(), pole: new THREE.Vector3() };
    this.qYaw = new THREE.Quaternion(); this.qTilt = new THREE.Quaternion(); this.qEdge = new THREE.Quaternion(); this.qFlip = new THREE.Quaternion();
    this.normal = new THREE.Vector3(0, 1, 0);
    this.time = Math.random() * 10;
  }

  setVisible(v) { this.root.visible = v; }

  // fade out a rider that is right in front of the lens, so it never fills the screen
  setFade(a) {
    if (a === this.fade) return;
    this.fade = a;
    if (!this.allMats) { const set = new Set(); this.root.traverse((o) => { if (o.material) set.add(o.material); }); this.allMats = [...set]; }
    const see = a > 0.02, tr = a < 0.999;
    this.root.visible = see;
    for (const m of this.allMats) { if (m.transparent !== tr) { m.transparent = tr; m.needsUpdate = true; } m.opacity = a; m.depthWrite = !tr; }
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
      v.foot.set(0, 0.12, fz);
      v.pole.set(facing, 0.1, fz * 0.6);
      ik(v.hip, v.foot, 0.45, 0.45, v.pole, v.knee);
      placeLimb(this.thighs[i], v.hip, v.knee);
      placeLimb(this.shins[i], v.knee, v.foot);
      this.boots[i].position.set(0.03 * facing, 0.1, fz);
    }
    // torso
    const tf = (0.18 + c * 0.42) * facing + lean;
    v.neck.set(hipX + Math.sin(tf) * 0.55, hipY + Math.cos(tf) * 0.55, 0);
    const twist = st.mode === 'air' ? clamp(st.spinVel * 0.04, -0.4, 0.4) : edge * 0.15;
    v.neck.z += twist * 0.3;
    v.hip.set(hipX, hipY, 0);
    placeLimb(this.torso, tmpA.copy(v.hip).setY(hipY + 0.06), v.neck);
    this.torso.scale.x = 1; this.torso.scale.z = 1.12;
    this.pelvisM.position.copy(v.hip);
    this.stripe.position.copy(v.hip).lerp(v.neck, 0.45); this.stripe.quaternion.copy(this.torso.quaternion); this.stripe.rotateX(Math.PI / 2);
    this.pack.position.copy(v.hip).lerp(v.neck, 0.55).add(tmpA.set(-0.17 * facing, 0, 0)); this.pack.quaternion.copy(this.torso.quaternion);
    this.head.position.copy(v.neck).add(tmpA.copy(v.neck).sub(v.hip).normalize().multiplyScalar(0.17));
    // head looks along the direction of travel (+z) with the face toward +x
    this.head.rotation.set(0, facing > 0 ? 0 : Math.PI, 0);
    this.head.rotateY(0.9 * facing * (st.mode === 'air' ? 0.6 : 1));
    // arms
    const grab = st.mode === 'air' ? st.grab : -1;
    for (let i = 0; i < 2; i++) {
      const front = i === 0 ? 1 : -1; // front arm toward the nose
      v.sh.copy(v.neck).add(tmpA.set(-0.03 * facing, -0.08, front * 0.19));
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
      this.hands[i].position.copy(v.hand);
    }
  }
}
