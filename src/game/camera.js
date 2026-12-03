// Chase camera: trails the rider's velocity, pulls back in the air, widens FOV with speed, kicks on Super Boost.
import * as THREE from 'three';
import { clamp, lerp, damp, dampAngle } from '../util/math.js';

export const CAM_MODES = ['chase', 'close', 'high', 'helmet'];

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
  showcase(track, st, heading, covered) {
    const w = window.innerWidth, h = window.innerHeight, free = Math.max(0.2, 1 - covered);
    const dist = Math.max(3.9, 1.5 / (free * (w / h) * Math.tan(THREE.MathUtils.degToRad(19)) * 2));
    const x = st.x - Math.sin(heading) * dist, z = st.z - Math.cos(heading) * dist;
    this.cam.position.set(x, Math.max(st.y + 1.35, track.heightAt(x, z) + 0.7), z);
    this.look.set(st.x, st.y + 0.85, st.z);
    this.cam.lookAt(this.look);
    this.cam.fov = 38;
    this.cam.setViewOffset(w, h, -covered * w / 2, 0, w, h);   // also updates the projection
    this.init = false;
  }
  reset() { this.init = false; }
}
