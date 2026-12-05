// Procedural rider: board, boots and bindings, a bending torso and seamless limbs, posed from the physics state.
// Local frame: board along +z (nose), rider faces +x (toe edge), y up. Body positions come from pose.js.
import * as THREE from 'three';
import { lerp, clamp } from '../util/math.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { jacketTexture, armTexture, legTexture, fabricMaterial } from './gear.js';
import { buildHead } from './head.js';
import { Limb, Torso, solveIK } from './body.js';
import { posePlan, blendPose, newPose, celebratePose, CELEBRATIONS, moodOf, UNSTRAP } from './pose.js';

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
const TORSO_MID = 0.27, tmpM = new THREE.Matrix4();
const THIGH = 0.43, SHIN = 0.43, UPPER = 0.29, FORE = 0.275, FOOT_Z = 0.26;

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
    this.body = new THREE.Group(); this.tilt.add(this.body);       // turns sideways on rails
    this.stance = new THREE.Group(); this.body.add(this.stance);   // turns round when riding switch
    this.deck = new THREE.Group(); this.stance.add(this.deck);     // board, bindings, boots
    const jacket = fabricMaterial(jacketTexture(c), { sheen: 0.55 });
    const sleeve = fabricMaterial(armTexture(c), { sheen: 0.55 });
    const legMat = fabricMaterial(legTexture(c), { roughness: 0.8, sheen: 0.4 });
    const pants = fabricMaterial(null, { roughness: 0.8, sheen: 0.4 }); pants.color.set(c.pants);
    const plain = fabricMaterial(null, { sheen: 0.55 }); plain.color.set(c.jacket);
    const accent = new THREE.MeshStandardMaterial({ color: c.accent, roughness: 0.6, emissive: c.neon ? c.accent : 0x000000, emissiveIntensity: c.neon ? 2.2 : 0 });
    this.mats = { jacket, accent };

    // board: top sheet and base share the graphic, steel edges and sidewalls are their own material
    const bm = new THREE.MeshStandardMaterial({ map: boardTexture(board), roughness: 0.35, metalness: 0.15, emissive: board.glow ? 0x39ff9e : 0x000000, emissiveIntensity: board.glow ? 0.25 : 0 });
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.3, metalness: 0.9 });
    this.boardMesh = new THREE.Mesh(boardGeometry(), [bm, edgeMat]); this.boardMesh.position.y = 0.02; this.boardMesh.castShadow = true;
    this.deck.add(this.boardMesh);

    // bindings and boots sit on the board at the stance angles (front foot opened toward the nose)
    const gearMat = new THREE.MeshStandardMaterial({ roughness: 0.5, metalness: 0.15, side: THREE.DoubleSide });
    const hbG = new THREE.CylinderGeometry(0.082, 0.088, 0.21, 14, 1, true, Math.PI, Math.PI);
    this.feet = [1, -1].map((side) => {
      const foot = new THREE.Group();
      foot.position.set(0, 0.04, side * FOOT_Z); foot.rotation.y = side > 0 ? -0.26 : 0.12;
      const parts = [
        [new THREE.BoxGeometry(0.28, 0.025, 0.155), 0x15161a, V(0, 0.012, 0)],
        [new THREE.CylinderGeometry(0.06, 0.06, 0.012, 18), 0x3a3d45, V(0, 0.027, 0)],
        [hbG, 0x17181d, V(-0.035, 0.135, 0), E(0, 0, 0.16)],
        [new THREE.BoxGeometry(0.29, 0.036, 0.135), 0x0e0f12, V(0.005, 0.04, 0)],                       // sole
        [new THREE.CylinderGeometry(0.07, 0.078, 0.17, 16), 0x24262c, V(-0.025, 0.135, 0)],             // shaft
        [new THREE.SphereGeometry(0.074, 16, 12), 0x24262c, V(0.058, 0.08, 0), null, V(1.55, 0.7, 0.93)], // toe box
        [new THREE.TorusGeometry(0.075, 0.016, 8, 18, Math.PI), c.accent, V(-0.012, 0.145, 0), E(Math.PI / 2, 0, -Math.PI / 2)], // ankle strap
        [new THREE.TorusGeometry(0.066, 0.013, 8, 18, Math.PI), c.accent, V(0.1, 0.062, 0), E(0, Math.PI / 2, 0), V(1, 0.85, 1)], // toe strap
        [new THREE.BoxGeometry(0.03, 0.022, 0.024), 0xb9bec6, V(0.03, 0.178, 0.05)],                     // ratchet
        [new THREE.BoxGeometry(0.055, 0.01, 0.04), c.accent, V(0.075, 0.128, 0), E(0, 0, -0.5)],
      ];
      // the binding stays with the board; the boot is the rider's, and walks off it to celebrate
      const isBoot = (i) => i >= 3 && i !== 6 && i !== 7 && i !== 8;
      const bind = merged(parts.filter((_, i) => !isBoot(i)), gearMat); bind.castShadow = true; foot.add(bind);
      const boot = new THREE.Group(), shoe = merged(parts.filter((_, i) => isBoot(i)), gearMat); shoe.castShadow = true; boot.add(shoe); foot.add(boot);
      foot.userData.boot = boot;
      this.deck.add(foot);
      return foot;
    });

    // legs and arms are single deforming tubes: no ball joints
    this.legs = [0, 1].map((i) => new Limb([[0, 0.098], [0.18, 0.12], [0.42, 0.101], [0.5, 0.1], [0.62, 0.098], [0.82, 0.101], [0.92, 0.116], [1, 0.1]], legMat, { wrinkle: 0.07, seed: i * 2.1 }));
    this.arms = [0, 1].map((i) => new Limb([[0, 0.07], [0.08, 0.086], [0.3, 0.07], [0.5, 0.064], [0.7, 0.062], [0.86, 0.056], [0.93, 0.068], [1, 0.05]], sleeve, { wrinkle: 0.085, seed: i * 3.7 }));
    this.torso = new Torso(jacket);
    this.pelvisM = new THREE.Mesh(new THREE.SphereGeometry(0.15, 22, 16), pants); this.pelvisM.scale.set(0.98, 0.9, 1.18); this.pelvisM.castShadow = true;

    // gloves: local +y runs from the wrist to the knuckles, +x is the back of the hand
    const gloveMat = fabricMaterial(null, { roughness: 0.82, sheen: 0.3 });
    const gloveParts = (side) => [
      [new THREE.CylinderGeometry(0.052, 0.06, 0.075, 14), 0x17181d, V(0, -0.012, 0)],
      [new THREE.TorusGeometry(0.056, 0.007, 6, 18), c.accent, V(0, -0.03, 0), E(Math.PI / 2, 0, 0)],
      [new THREE.SphereGeometry(1, 16, 12), 0x1c1d23, V(0, 0.058, 0), null, V(0.036, 0.062, 0.052)],      // palm
      [new THREE.CapsuleGeometry(0.027, 0.045, 4, 10), 0x1c1d23, V(-0.01, 0.108, 0), E(0, 0, 0.55), V(1, 1, 1.75)], // curled fingers
      [new THREE.SphereGeometry(1, 10, 8), 0x33353d, V(0.026, 0.085, 0), null, V(0.014, 0.03, 0.045)],    // knuckle guard
      [new THREE.CapsuleGeometry(0.019, 0.042, 4, 8), 0x1c1d23, V(-0.022, 0.062, side * 0.046), E(side * 0.55, 0, 0.35)], // thumb
    ];
    this.hands = [1, -1].map((side) => { const h = merged(gloveParts(side), gloveMat); h.castShadow = true; return h; });

    // chest group carries the collar, hood and pack
    this.chest = new THREE.Group();
    this.collar = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.115, 0.1, 20, 1, true), plain.clone()); this.collar.material.side = THREE.DoubleSide; this.collar.position.y = 0.015;
    this.hood = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), plain); this.hood.position.set(-0.105, -0.045, 0); this.hood.rotation.z = 0.95; this.hood.scale.set(1, 0.68, 1.1);
    const packMat = new THREE.MeshStandardMaterial({ roughness: 0.75 });
    this.pack = merged([
      [new THREE.CapsuleGeometry(0.095, 0.15, 6, 14), 0x2b2f38, V(0, 0, 0), null, V(0.65, 1, 1.15)],
      [new THREE.CapsuleGeometry(0.05, 0.07, 4, 10), 0x1d2027, V(-0.05, -0.045, 0), null, V(0.6, 1, 1.4)],
      [new THREE.BoxGeometry(0.012, 0.17, 0.02), c.accent, V(-0.066, 0.045, 0)],
    ], packMat);
    this.pack.position.set(-0.19, -0.23, 0);
    this.chest.add(this.collar, this.hood, this.pack);

    // head: sculpted face, hair and headgear (see head.js)
    this.headRig = buildHead(rider); this.head = this.headRig.group;

    // small pieces that vanish at a distance
    this.detail = [this.collar, this.hood, this.pack];
    for (const d of this.detail) if (d !== this.pack) d.traverse((o) => { o.castShadow = false; });   // too small to read in a shadow
    this.stance.add(...this.legs.map((l) => l.mesh), ...this.arms.map((l) => l.mesh), ...this.hands, this.torso.mesh, this.pelvisM, this.chest, this.head);

    this.pose = newPose();
    this.p = { crouch: 0.2 };
    const vec = () => new THREE.Vector3();
    this.v = { pelvis: vec(), mid: vec(), neck: vec(), hip: vec(), knee: vec(), ankle: vec(), end: vec(), sh: [vec(), vec()], el: vec(), wrist: vec(), grab: vec(), pole: vec(), out: vec(), boardOff: vec(), look: vec() };
    this.qp = new THREE.Quaternion(); this.qc = new THREE.Quaternion();
    this.qYaw = new THREE.Quaternion(); this.qTilt = new THREE.Quaternion(); this.qEdge = new THREE.Quaternion(); this.qFlip = new THREE.Quaternion();
    this.normal = new THREE.Vector3(0, 1, 0);
    this.time = Math.random() * 10;
    this.airT = 0; this.celT = 0; this.bootsOff = false; this.landKick = 0; this.headYaw = 0; this.lastMode = 'ground'; this.lastPitch = 0; this.flipRate = 0;
  }

  setVisible(v) { this.root.visible = v; }

  // level of detail by distance from the camera
  setDetail(on) {
    if (on === this.detailOn) return;
    this.detailOn = on;
    for (const m of this.detail) m.visible = on;
    this.headRig.setDetail(on);
  }

  // the dense face and eyes are only worth drawing close up
  setClose(on) { this.headRig.setClose(on); }

  // distant riders skip the shadow pass altogether
  setShadow(on) {
    if (on === (this.shadowOn ?? true)) return;
    this.shadowOn = on; this.applyShadow();
  }

  applyShadow() {
    const cast = (this.shadowOn ?? true) && (this.fade ?? 1) > 0.02;
    this.root.traverse((o) => { if (!o.isMesh) return; o.userData.cs ??= o.castShadow; o.castShadow = cast && o.userData.cs; });
  }

  // fade out a rider that is right in front of the lens, so it never fills the screen
  setFade(a) {
    if (a === this.fade) return;
    this.fade = a;
    if (!this.allMats) { const set = new Set(); this.root.traverse((o) => { if (o.material) [].concat(o.material).forEach((m) => set.add(m)); }); this.allMats = [...set]; }
    const see = a > 0.02, tr = a < 0.999;
    this.root.visible = see;
    for (const m of this.allMats) { if (m.alphaHash !== tr) { m.alphaHash = tr; m.needsUpdate = true; } m.opacity = a; } // dithered, so depth stays correct
    this.applyShadow();
  }

  update(st, dt) {
    this.time += dt;
    const p = this.p, v = this.v;
    // across the line, riders climb off the board once they have all but stopped
    const party = st.celebrate && st.mode === 'ground' && (this.celT > 0 || (st.speed || 0) < 3.5);
    this.celT = party ? this.celT + dt : 0;
    // root transform
    this.root.position.set(st.x, st.y, st.z);
    const grounded = st.mode === 'ground' || st.mode === 'rail';
    this.normal.lerp(tmpA.set(grounded ? st.nx : 0, grounded ? st.ny : 1, grounded ? st.nz : 0), 1 - Math.exp(-12 * dt)).normalize();
    this.qYaw.setFromAxisAngle(UP, st.yaw);
    this.qTilt.setFromUnitVectors(UP, this.normal);
    this.root.quaternion.copy(this.qTilt).multiply(this.qYaw);
    const edge = st.mode === 'ground' ? st.edge : 0;
    // carve: board and body roll onto the edge (toe edge is +x). Flips turn about the body's middle, not the feet.
    const carve = st.mode === 'ground' ? st.carve || 0 : 0;
    this.qEdge.setFromAxisAngle(Z, -edge * (0.5 + 0.44 * carve));       // right over on the edge in a carve
    this.qFlip.setFromAxisAngle(X, st.pitch || 0);
    this.tilt.quaternion.copy(this.qEdge).multiply(this.qFlip);
    if (st.mode === 'crash') this.tilt.quaternion.multiply(tmpQ.setFromAxisAngle(Z, st.roll || 0));
    this.tilt.position.set(0, 0.75, 0).sub(tmpA.set(0, 0.75, 0).applyQuaternion(this.tilt.quaternion));
    if (st.mode !== 'air' && st.mode !== 'crash') this.tilt.position.set(0, 0, 0);
    this.body.rotation.y = lerp(this.body.rotation.y, st.mode === 'rail' ? Math.PI / 2 : 0, 1 - Math.exp(-14 * dt));
    const facing = st.switch ? -1 : 1;
    this.stance.rotation.y = facing > 0 ? 0 : Math.PI;

    // timers the physics state doesn't carry (so remote riders animate the same way)
    if (st.mode === 'air') this.airT = this.lastMode === 'air' ? this.airT + dt : 0;
    if (this.lastMode === 'air' && st.mode === 'ground') this.landKick = clamp(0.35 + this.airT * 0.5, 0, 1);
    this.landKick *= Math.exp(-5 * dt);
    this.flipRate = lerp(this.flipRate, Math.abs((st.pitch || 0) - this.lastPitch) / Math.max(dt, 1e-3), 1 - Math.exp(-10 * dt));
    this.lastPitch = st.pitch || 0; this.lastMode = st.mode;
    p.crouch = lerp(p.crouch, st.crouch || 0, 1 - Math.exp(-10 * dt));

    const speed = st.speed || 0;
    const target = posePlan({
      mode: st.mode, crouch: p.crouch, edge: clamp(edge * (1 + 0.5 * carve), -1.3, 1.3) * facing, grab: st.mode === 'air' ? st.grab : -1, tweak: !!st.tweaking, signature: !!st.sigPose && st.mode === 'air',
      press: st.mode === 'ground' ? (st.press || 0) * facing : 0, boosting: st.boosting, tuck: st.tuck, speed, airT: this.airT, spin: (st.spinVel || 0), flipRate: this.flipRate,
      landKick: this.landKick, idle: st.mode === 'ground' && speed < 1.5, finished: !!st.finished && st.mode === 'ground', mood: st.celebrate ? moodOf(st.celebrate - 1) : null, charge: st.mode === 'ground' ? (st.charge || 0) : 0, time: this.time,
    });
    const cel = this.celT > 0 ? celebratePose((st.celebrate - 1) % CELEBRATIONS.length, this.celT) : null;
    const rate = st.mode === 'crash' ? 14 : cel ? (this.celT < UNSTRAP + 0.7 ? 9 : 22) : st.mode === 'air' ? 11 : 10;
    const boots = cel ? { hop: cel.hop, x: cel.footX, z: cel.footZ } : null;
    if (cel) { delete cel.hop; delete cel.footX; delete cel.footZ; }
    this.placeBoots(this.celT - UNSTRAP, boots, dt);
    this.solve(blendPose(this.pose, cel || target, 1 - Math.exp(-rate * dt)), st, dt, facing);
  }

  // strapped in, the boots ride on the board; off it, they stand on the snow (u: seconds since stepping off)
  placeBoots(u, at, dt) {
    const off = u > 0;
    if (!off && !this.bootsOff) return;
    this.feet.forEach((foot, i) => {
      const boot = foot.userData.boot, side = i ? -1 : 1;
      if (off) {
        if (boot.parent !== this.stance) { // step off from wherever the board has them
          foot.updateMatrix(); this.deck.updateMatrix();
          tmpM.multiplyMatrices(this.deck.matrix, foot.matrix).decompose(boot.position, boot.quaternion, boot.scale);
          this.stance.add(boot);
        }
        const k = 1 - Math.exp(-7 * dt);
        boot.position.x += (at.x - boot.position.x) * k; boot.position.z += (side * at.z - boot.position.z) * k;
        boot.position.y += (-0.01 - boot.position.y) * k + 0;
        // hops follow the beat exactly; tucking the boots under to kneel eases in
        boot.userData.lift = at.hop >= 0 ? at.hop : (boot.userData.lift || 0) + (at.hop - (boot.userData.lift || 0)) * k;
        boot.quaternion.slerp(tmpQ.setFromAxisAngle(UP, -side * 0.28), k);
      } else { boot.position.set(0, 0, 0); boot.quaternion.identity(); boot.userData.lift = 0; foot.add(boot); }
      boot.children[0].position.y = boot.userData.lift;
    });
    this.bootsOff = off;
  }

  // place every body part from the blended pose
  solve(P, st, dt, facing) {
    const v = this.v;
    v.pelvis.fromArray(P.hip);
    this.qp.setFromEuler(tmpE.set(P.side * 0.4, P.hipTwist + P.twist * 0.3, -P.lean, 'YZX'));
    this.qc.setFromEuler(tmpE.set(P.side, P.twist, -(P.lean + P.bend), 'YZX'));
    v.mid.set(0, TORSO_MID, 0).applyQuaternion(this.qp).add(v.pelvis);
    v.neck.set(0, 0.55 - TORSO_MID, 0).applyQuaternion(this.qc).add(v.mid);
    for (let i = 0; i < 2; i++) v.sh[i].set(0, -0.08, (i ? -1 : 1) * 0.195).applyQuaternion(this.qc).add(v.neck);

    // board: raised and tweaked relative to the body; pulled further in until a grabbing hand can reach it
    // held aloft, the board turns face-out first and then tips; ridden, it tips about its own length
    this.deck.quaternion.setFromEuler(tmpE.set(P.pitch, P.yaw, P.roll, this.celT > UNSTRAP ? 'XYZ' : 'YZX'));
    v.boardOff.fromArray(P.board);
    for (let it = 0; it < 4; it++) {
      for (let i = 0; i < 2; i++) {
        const w = i ? P.grabL : P.grabR; if (w < 0.05) continue;
        v.grab.fromArray(i ? P.gpL : P.gpR).applyQuaternion(this.deck.quaternion).add(v.boardOff);
        tmpA.subVectors(v.sh[i], v.grab); const d = tmpA.length(), over = d - (UPPER + FORE + 0.04);
        if (over > 0) v.boardOff.addScaledVector(tmpA.divideScalar(d), over * w);
      }
    }
    this.deck.position.copy(v.boardOff);

    // legs: hips to the ankles in the boots, knees over the toes
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1, foot = this.feet[i];
      v.hip.set(0, -0.065, side * 0.088).applyQuaternion(this.qp).add(v.pelvis);
      const boot = foot.userData.boot;
      if (this.bootsOff) { v.ankle.set(-0.025, 0.17 + boot.userData.lift, 0).applyQuaternion(boot.quaternion).add(boot.position); }
      else v.ankle.set(-0.025, 0.17, 0).applyQuaternion(foot.quaternion).add(foot.position).applyQuaternion(this.deck.quaternion).add(this.deck.position);
      v.pole.fromArray(i ? P.kneeL : P.kneeR);
      solveIK(v.hip, v.ankle, THIGH, SHIN, v.pole, v.knee, v.end);
      // the leg always reaches the boot (it may stretch a touch past the bone lengths)
      this.legs[i].update(v.hip, v.knee, v.ankle, v.out.set(0, 0, side));
    }
    this.torso.update(v.pelvis, tmpC.copy(v.mid), v.neck, this.qp, this.qc);
    this.pelvisM.position.set(0, -0.035, 0).applyQuaternion(this.qp).add(v.pelvis); this.pelvisM.quaternion.copy(this.qp);
    this.chest.position.copy(v.neck); this.chest.quaternion.copy(this.qc);

    // arms
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1, sh = v.sh[i], w = clamp(i ? P.grabL : P.grabR, 0, 1);
      v.wrist.fromArray(i ? P.handL : P.handR).applyQuaternion(this.qc).add(sh);
      if (w > 0.001) {
        v.grab.fromArray(i ? P.gpL : P.gpR).applyQuaternion(this.deck.quaternion).add(this.deck.position);
        tmpA.subVectors(sh, v.grab).normalize();
        v.wrist.lerp(v.grab.addScaledVector(tmpA, 0.07), w);
      }
      v.pole.fromArray(i ? P.poleL : P.poleR).applyQuaternion(this.qc);
      solveIK(sh, v.wrist, UPPER, FORE, v.pole, v.el, v.end);
      this.arms[i].update(sh, v.el, v.end, v.out.set(0, 0, side).applyQuaternion(this.qc));
      // hand continues along the forearm, back of the hand turned outward
      const y = tmpA.subVectors(v.end, v.el).normalize();
      const x = tmpB.set(0.15, 0.1, side).applyQuaternion(this.qc);
      x.addScaledVector(y, -x.dot(y)).normalize();
      const z = tmpC.crossVectors(x, y);
      this.hands[i].quaternion.setFromRotationMatrix(tmpM.makeBasis(x, y, z));
      this.hands[i].position.copy(v.end);
    }

    // head: spots where the rider is going, as far as a neck can turn
    v.look.set(0, 0, 1);
    if (st.mode === 'air') {
      const hs = Math.hypot(st.vx || 0, st.vz || 0);
      if (hs > 3) v.look.set(st.vx / hs, 0, st.vz / hs).applyQuaternion(tmpQ.copy(this.qYaw).invert());
    }
    v.look.applyAxisAngle(UP, -this.body.rotation.y - this.stance.rotation.y);
    v.look.applyQuaternion(tmpQ.copy(this.qc).invert());
    const want = this.celT > 0 ? P.shake : st.mode === 'crash' || st.portrait ? 0 : clamp(Math.atan2(-v.look.z, v.look.x), -1.3, 1.3);
    this.headYaw += (want - this.headYaw) * (1 - Math.exp(-7 * dt));
    // keep the head more upright than the chest
    this.head.quaternion.copy(this.qc).slerp(tmpQ.identity(), 0.55).multiply(tmpQ.setFromAxisAngle(UP, this.headYaw)).multiply(tmpQ.setFromAxisAngle(Z, -P.nod));
    this.head.position.set(0.012, 0.17, 0).applyQuaternion(this.qc).add(v.neck);
    this.headRig.update(st, dt);
  }
}
