// Chase camera: trails the rider's velocity, pulls back in the air, widens FOV with speed, kicks on Super Boost.
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle } from '../util/math.js';
import { TUNNEL, caveSolid, caveRoof, caveInward } from '../world/canyonLayout.js';

export const CAM_MODES = ['chase', 'close', 'high', 'helmet'];

// pull a point in from the rock walls (they overhang, so the margin is generous)
function keepInCanyon(track, p) {
  if (!track.canyon) return;
  const sd = track.sdAt(p.x, p.z);
  // in the caves: stay off the rock and under the roof
  if (sd.s > TUNNEL.s0 - 1 && sd.s < TUNNEL.s1 + 1) {
    let s = sd.s, d = sd.d;
    for (let i = 0; i < 3; i++) {
      const over = 0.9 - caveSolid(s, d);
      if (over <= 0) break;
      const [ns, nd] = caveInward(s, d), step = Math.min(1.2, over);
      s += ns * step; d += nd * step;
    }
    if (s !== sd.s || d !== sd.d) { const from = track.pointSD(sd.s, sd.d), to = track.pointSD(s, d); p.x += to.x - from.x; p.z += to.z - from.z; }
    p.y = Math.min(p.y, track.yc(s) + track.stepAt(s) + caveRoof(s, d) - 0.8);
    return;
  }
  const lim = Math.max(0.7, track.wallAt(sd.s) - 1.0), over = Math.abs(sd.d) - lim;
  if (over <= 0) return;
  const th = track.thetaAt(sd.s), side = Math.sign(sd.d);
  p.x -= Math.cos(th) * side * over; p.z += Math.sin(th) * side * over;
}

export class ChaseCam {
  constructor(camera) {
    this.cam = camera; this.mode = 0;
    this.pos = new THREE.Vector3(); this.look = new THREE.Vector3(); this.heading = 0; this.air = 0; this.fov = 70; this.shake = 0;
    this.init = false;
  }
  cycle() { this.mode = (this.mode + 1) % CAM_MODES.length; return CAM_MODES[this.mode]; }

  update(dt, st, track, { lookBack = false, kick = 0 } = {}) {
    const sp = Math.hypot(st.vx, st.vz);
    const travel = sp > 2 ? Math.atan2(st.vx, st.vz) : st.yaw;
    if (!this.init) { this.heading = travel; }
    this.heading = dampAngle(this.heading, travel, st.mode === 'air' ? 2.2 : 5, dt);
    this.air = damp(this.air, st.mode === 'air' ? 1 : 0, 3, dt);
    const mode = CAM_MODES[this.mode];
    let dist = mode === 'close' ? 2.8 : mode === 'high' ? 7.5 : 3.85, height = mode === 'close' ? 1.2 : mode === 'high' ? 3.8 : 1.55;
    dist += this.air * 1.6 + (st.tuck ? -0.3 : 0); height += this.air * 0.9 - (st.tuck ? 0.25 : 0);
    const dir = lookBack ? -1 : 1;
    const hx = Math.sin(this.heading), hz = Math.cos(this.heading);
    const target = new THREE.Vector3(st.x - hx * dist * dir, st.y + height, st.z - hz * dist * dir);
    keepInCanyon(track, target);
    const ground = track.heightAt(target.x, target.z);
    if (target.y < ground + 0.9) target.y = ground + 0.9;
    const look = new THREE.Vector3(st.x + hx * 6 * dir, st.y + 0.8 - this.air * 0.6, st.z + hz * 6 * dir);
    if (mode === 'helmet' && !lookBack) {
      target.set(st.x, st.y + 1.55 - (st.crouch || 0) * 0.35, st.z);
      look.set(st.x + hx * 10, st.y + 1.0, st.z + hz * 10);
      this.pos.copy(target); this.look.copy(look);
    } else if (!this.init || lookBack !== this.wasBack) {
      this.pos.copy(target); this.look.copy(look);
    } else {
      const k = 1 - Math.exp(-(st.mode === 'crash' ? 3 : 9) * dt);
      this.pos.lerp(target, k); this.look.lerp(look, 1 - Math.exp(-14 * dt));
      keepInCanyon(track, this.pos);
    }
    this.wasBack = lookBack; this.init = true;
    // FOV and shake with speed
    const fovT = 70 + clamp((sp - 8) / 26, 0, 1) * 18 + kick * 7 + (mode === 'helmet' ? 6 : 0);
    this.fov = damp(this.fov, fovT, 3, dt);
    this.shake = damp(this.shake, st.mode === 'ground' ? clamp((sp - 15) / 25, 0, 1) * (st.surface === 'powder' ? 0.06 : 0.025) + kick * 0.04 : 0, 6, dt);
    const t = performance.now() / 1000;
    this.cam.position.copy(this.pos).add(new THREE.Vector3(Math.sin(t * 37) * this.shake, Math.sin(t * 43 + 1) * this.shake, 0));
    this.cam.lookAt(this.look);
    if (Math.abs(this.cam.fov - this.fov) > 0.05) { this.cam.fov = this.fov; this.cam.updateProjectionMatrix(); }
  }

  // free cinematic shot: orbit / fly along the track
  flyover(dt, track, t, focus) {
    const s = focus ? null : (t * 22) % (track.L + 100);
    let p, lookP;
    if (focus) {
      const a = t * 0.25;
      p = new THREE.Vector3(focus.x + Math.sin(a) * 9, focus.y + 3.2, focus.z + Math.cos(a) * 9);
      lookP = new THREE.Vector3(focus.x, focus.y + 1, focus.z);
    } else {
      const c = track.centreAt(s + 40, Math.sin(t * 0.13) * 22);
      p = new THREE.Vector3(c.x, c.y + 26 + Math.sin(t * 0.21) * 10, c.z);
      const l = track.centreAt(s + 120, 0); lookP = new THREE.Vector3(l.x, l.y + 4, l.z);
    }
    const g = track.heightAt(p.x, p.z); if (p.y < g + 3) p.y = g + 3;
    this.cam.position.lerp(p, this.init ? 1 - Math.exp(-2 * dt) : 1);
    this.look.lerp(lookP, this.init ? 1 - Math.exp(-2 * dt) : 1);
    this.init = true;
    this.cam.lookAt(this.look);
    if (this.cam.fov !== 60) { this.cam.fov = 60; this.cam.updateProjectionMatrix(); }
  }
  // rider select: a steady full-body shot, shifted right so the rider clears a panel covering `covered` of the width
  showcase(track, st, heading, covered, head, zoom = 0) {
    const w = window.innerWidth, h = window.innerHeight, free = Math.max(0.2, 1 - covered);
    const dist = Math.max(3.9, 1.5 / (free * (w / h) * Math.tan(THREE.MathUtils.degToRad(19)) * 2));
    const x = st.x - Math.sin(heading) * dist, z = st.z - Math.cos(heading) * dist;
    this.cam.position.set(x, Math.max(st.y + 1.35, track.heightAt(x, z) + 0.7), z);
    this.look.set(st.x, st.y + 0.85, st.z);
    if (head && zoom > 0.001) {
      // ease in to a head-and-shoulders shot
      const near = 1.35, k = zoom * zoom * (3 - 2 * zoom);
      this.cam.position.lerp({ x: head.x - Math.sin(heading) * near, y: head.y + 0.1, z: head.z - Math.cos(heading) * near }, k);
      this.look.lerp({ x: head.x, y: head.y - 0.05, z: head.z }, k);
    }
    this.cam.lookAt(this.look);
    this.cam.fov = 38 - zoom * 8;
    this.cam.setViewOffset(w, h, -covered * w / 2, 0, w, h);   // also updates the projection
    this.init = false;
  }
  // across the line: swing round from behind to the rider's face and stay on it
  finish(dt, st, head, track, covered = 0) {
    const face = this._face || (this._face = new THREE.Vector3()), at = this._at || (this._at = new THREE.Vector3());
    head.getWorldPosition(at);
    face.set(1, 0, 0).applyQuaternion(head.getWorldQuaternion(this._q || (this._q = new THREE.Quaternion())));
    const aim = Math.atan2(face.x, face.z);
    if (!this.done) {
      const dx = this.cam.position.x - at.x, dz = this.cam.position.z - at.z;
      this.done = { t: 0, a: Math.atan2(dx, dz), r: Math.hypot(dx, dz), h: this.cam.position.y - at.y, look: this.look.clone().sub(at), fov: this.cam.fov, aim, covered: 0 };
    }
    const d = this.done;
    d.t += dt; d.aim = dampAngle(d.aim, aim, 3, dt); d.covered = damp(d.covered, covered, 4, dt);
    const u = clamp((d.t - 0.4) / 2.2, 0, 1), k = u * u * (3 - 2 * u);
    // go round the side nearer to where the camera already is, widening out so it never cuts through the rider
    const turn = Math.atan2(Math.sin(d.aim - d.a), Math.cos(d.aim - d.a));
    // a celebrating winner is shown head to toe, board and all
    d.wide = damp(d.wide || 0, st.celebrate ? 1 : 0, 3, dt);
    const a = d.a + turn * k, r = lerp(d.r, 2.5 + 1.7 * d.wide, k) + Math.sin(k * Math.PI) * 0.6;
    this.cam.position.set(at.x + Math.sin(a) * r, at.y + lerp(d.h, 0.12, k), at.z + Math.cos(a) * r);
    const ground = track.heightAt(this.cam.position.x, this.cam.position.z);
    if (this.cam.position.y < ground + 0.5) this.cam.position.y = ground + 0.5;
    this.look.set(at.x + d.look.x * (1 - k), at.y + lerp(d.look.y, -0.22 - 0.2 * d.wide, k), at.z + d.look.z * (1 - k));
    this.cam.lookAt(this.look);
    this.cam.fov = lerp(d.fov, 42, k);
    const w = window.innerWidth, h = window.innerHeight;
    if (d.covered > 0.002) this.cam.setViewOffset(w, h, -d.covered * w / 2, 0, w, h);
    else if (this.cam.view?.enabled) this.cam.clearViewOffset();
    this.cam.updateProjectionMatrix();
  }
  reset() { this.init = false; this.done = null; }
}
