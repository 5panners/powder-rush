// A low-poly camera quadcopter that goes with the race: it hovers over the start, flies ahead of and above
// the local rider on the way down, and circles the riders in the finish area.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, damp, dampAngle, smoothstep } from '../util/math.js';

const ARM = 0.52;   // hub to motor

function part(geo, colour, x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
  g.deleteAttribute('uv');
  const c = new THREE.Color(colour), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

function buildModel() {
  const root = new THREE.Group(), body = [], lamps = [];
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d), cyl = (a, b, h, n = 6) => new THREE.CylinderGeometry(a, b, h, n);
  const orange = 0xff6a1f, dark = 0x1b1e25, grey = 0x80868f;
  body.push(part(new THREE.OctahedronGeometry(0.25, 1), orange, 0, 0.02, 0, 0, Math.PI / 4, 0, 1, 0.52, 1.25));
  body.push(part(box(0.2, 0.06, 0.3), dark, 0, 0.14, -0.02));
  const motors = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = (sx * ARM) / Math.SQRT2, z = (sz * ARM) / Math.SQRT2;
    body.push(part(box(0.05, 0.035, ARM), dark, x / 2, 0.02, z / 2, 0, Math.atan2(x, z), 0));
    body.push(part(cyl(0.06, 0.07, 0.11), grey, x, 0.05, z));
    body.push(part(cyl(0.016, 0.016, 0.07, 4), dark, x, 0.13, z));
    // nose is +z: red lamps in front, green behind
    lamps.push(part(new THREE.IcosahedronGeometry(0.034, 0), sz > 0 ? 0xff2a2a : 0x2aff6a, x * 1.04, -0.03, z * 1.04));
    motors.push([x, z]);
  }
  for (const sx of [-1, 1]) {
    body.push(part(box(0.035, 0.035, 0.46), dark, sx * 0.19, -0.24, 0));
    for (const sz of [-1, 1]) body.push(part(box(0.028, 0.2, 0.028), dark, sx * 0.15, -0.15, sz * 0.12, 0, 0, sx * 0.45));
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.45, metalness: 0.2 });
  const hull = new THREE.Mesh(mergeGeometries(body), mat); hull.castShadow = true; root.add(hull);
  const lampMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  const lights = new THREE.Mesh(mergeGeometries(lamps), lampMat); root.add(lights);

  const gimbal = new THREE.Group(); gimbal.position.set(0, -0.12, 0.14); root.add(gimbal);
  gimbal.add(new THREE.Mesh(mergeGeometries([
    part(new THREE.IcosahedronGeometry(0.085, 0), dark, 0, 0, 0),
    part(cyl(0.045, 0.045, 0.05, 8), grey, 0, 0, 0.08, Math.PI / 2),
    part(cyl(0.032, 0.032, 0.012, 8), 0x3aa8ff, 0, 0, 0.11, Math.PI / 2),
  ]), mat));

  // spinning blades with a faint disc for the blur
  const blade = mergeGeometries([part(box(0.46, 0.008, 0.042), 0x2a2e36, 0, 0, 0), part(box(0.07, 0.01, 0.044), 0xf2f4f8, 0.2, 0.001, 0), part(box(0.07, 0.01, 0.044), 0xf2f4f8, -0.2, 0.001, 0)]);
  const disc = new THREE.CircleGeometry(0.235, 12).rotateX(-Math.PI / 2);
  const discMat = new THREE.MeshBasicMaterial({ color: 0x20242c, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  const rotors = motors.map(([x, z], i) => {
    const r = new THREE.Mesh(blade, mat); r.position.set(x, 0.17, z); r.rotation.y = i; root.add(r);
    const d = new THREE.Mesh(disc, discMat); d.position.set(x, 0.168, z); root.add(d);
    return r;
  });
  root.scale.setScalar(1.25);
  return { root, rotors, gimbal };
}

export class Drone {
  constructor(scene) {
    Object.assign(this, buildModel());
    this.root.visible = false; scene.add(this.root);
    this.race = null; this.t = 0; this.heading = 0;
    this.s = 0; this.off = 14; this.d = 0; this.alt = 4; this.orbit = 0; this.surveying = false;
    this.vel = new THREE.Vector3(); this.prev = new THREE.Vector3(); this.target = new THREE.Vector3(); this.goal = new THREE.Vector3(); this.centre = new THREE.Vector3();
    this.p = {};
  }

  hide() { this.root.visible = false; this.race = null; }

  // how high the gantries reach near distance s along the course, so it can climb over them
  clearance(track, s) {
    let near = 0;
    for (const g of [0, ...track.checkpoints, track.L]) near = Math.max(near, 1 - smoothstep(5, 18, Math.abs(s - g)));
    return near;
  }

  update(dt, race) {
    const track = race.track, L = race.local;
    if (!L) { this.root.visible = false; return; }
    const st = L.st, fresh = this.race !== race;
    this.t += dt;
    const grid = race.phase === 'grid', survey = !grid && race.mode !== 'free' && (L.finished || race.phase === 'done');
    if (fresh) { this.race = race; this.s = -1; this.off = -1 - st.s; this.d = 0; this.alt = 4; this.surveying = false; }

    if (survey) {
      // circle whoever is in the finish area, staying past the arch
      let n = 0; this.centre.set(0, 0, 0);
      let cs = 0, cd = 0;
      for (const r of race.riders) if (r.finished) { this.centre.x += r.st.x; this.centre.y += r.st.y; this.centre.z += r.st.z; cs += r.st.s; cd += r.st.d; n++; }
      if (!n) { this.centre.set(st.x, st.y, st.z); cs = st.s; cd = st.d; n = 1; } else this.centre.divideScalar(n);
      cs /= n; cd /= n;
      if (!this.surveying) { this.surveying = true; this.orbit = Math.atan2(this.d - cd, this.s - cs); }
      this.orbit += dt * 0.38;
      const os = Math.max(track.L + 9, cs + Math.cos(this.orbit) * 8), od = cd + Math.sin(this.orbit) * 8;
      const p = track.pointSD(os, od, this.p);
      this.goal.set(p.x, Math.max(track.heightAt(p.x, p.z), this.centre.y) + 5, p.z);
      this.goal.y += this.clearance(track, os) * 7;
      this.root.position.lerp(this.goal, 1 - Math.exp(-1.6 * dt));
      this.target.copy(this.centre); this.target.y += 0.8;
    } else {
      // track coordinates measured from the rider, so speed never leaves it behind
      this.surveying = false;
      const side = Math.sin(this.t * 0.31) * 5.5;
      const wantS = grid ? -1 : st.s + 15 + Math.sin(this.t * 0.47) * 3;
      const wantD = grid ? Math.sin(this.t * 0.55) * 7 : st.d * 0.55 + side;
      // it holds a lead measured from the rider (not a position of its own), so it cannot be overtaken by speed
      if (grid) { this.s = damp(this.s, wantS, 3, dt); this.off = this.s - st.s; }
      else { this.off = damp(this.off, wantS - st.s, 1.4, dt); this.s = st.s + this.off; }
      const W = track.canyon ? Math.max(0.5, track.widthAt(this.s) - 2.2) : Math.max(4, track.widthAt(this.s) - 4);
      this.d = damp(this.d, clamp(wantD, -W, W), 2, dt);
      const over = grid ? 0 : this.clearance(track, this.s);
      this.alt = damp(this.alt, grid ? 4.2 : 6.5 + over * 6, over > 0.1 ? 4 : 1.6, dt);
      const p = track.pointSD(this.s, this.d, this.p);
      const floor = track.heightAt(p.x, p.z) + this.alt, riderFloor = grid ? 0 : st.y + 4.5;
      this.root.position.set(p.x, Math.max(floor, riderFloor), p.z);
      this.target.set(st.x, st.y + 0.8, st.z);
    }
    this.root.position.y += Math.sin(this.t * 2.3) * 0.07 + Math.sin(this.t * 3.7) * 0.03;

    // nose and camera on whatever it is watching; the frame leans into the way it is moving
    if (fresh) this.prev.copy(this.root.position);
    this.vel.lerp(this.goal.subVectors(this.root.position, this.prev).divideScalar(Math.max(dt, 1e-3)), 1 - Math.exp(-6 * dt));
    this.prev.copy(this.root.position);
    const dx = this.target.x - this.root.position.x, dy = this.target.y - this.root.position.y, dz = this.target.z - this.root.position.z;
    const aim = Math.atan2(dx, dz);
    this.heading = fresh ? aim : dampAngle(this.heading, aim, 4, dt);
    const fwd = this.vel.x * Math.sin(this.heading) + this.vel.z * Math.cos(this.heading);
    const right = this.vel.x * Math.cos(this.heading) - this.vel.z * Math.sin(this.heading);
    this.root.rotation.set(clamp(fwd * 0.012, -0.32, 0.32), this.heading, clamp(-right * 0.03, -0.32, 0.32), 'YXZ');
    this.gimbal.rotation.x = clamp(Math.atan2(-dy, Math.hypot(dx, dz)) - this.root.rotation.x, -0.4, 1.3);
    for (let i = 0; i < 4; i++) this.rotors[i].rotation.y += (i % 3 === 0 ? 1 : -1) * dt * 47;
    this.root.visible = true;
  }

  // how hard the motors are working, for the sound
  get effort() { return clamp(this.vel.length() / 25, 0, 1); }
}
