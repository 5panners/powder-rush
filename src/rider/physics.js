// Arcade snowboard physics: fixed-step, plain numbers, no allocation in the hot path.
// One function steps a rider: stepRider(st, input, world, dt). It pushes gameplay events into st.events.
import { PHYS } from '../config.js';
import { clamp, lerp, wrapAngle } from '../util/math.js';
import { vehicleAt } from '../world/traffic.js';
import { TUNNEL, caveSolid, caveRoom, caveRoof, caveInward } from '../world/canyonLayout.js';

export const GRABS = ['Indy', 'Melon', 'Method', 'Stalefish'];
const GRAB_TWEAKED = ['Tweaked Indy', 'Tail-tweak Melon', 'Laid-out Method', 'Poked Stalefish'];

export function createRider(world, s, d, stats) {
  const p = world.track.centreAt(s, d);
  const st = {
    x: p.x, y: p.y, z: p.z, vx: Math.sin(p.th) * 0.1, vy: 0, vz: Math.cos(p.th) * 0.1,
    yaw: p.th, pitch: 0, roll: 0, mode: 'ground', switch: false,
    nx: 0, ny: 1, nz: 0, edge: 0, carve: 0, carving: false, steerLag: 0, crouch: 0, charge: 0, jumpHeld: false,
    airT: 0, spin: 0, flip: 0, spinVel: 0, flipVel: 0, spinTarget: 0, grabT: 0, grab: -1, grabMax: 0, tweak: 0, sigArmed: false, sigT: 0,
    boost: 20, boosting: false, padRef: null, padBase: 0, padCharge: 0, padT: 0, onPad: false, superT: 0, crashT: 0, invulnT: 0, combo: 0, comboPts: 0, comboGrace: 0, comboList: [],
    score: 0, s, d, surface: 'groomed', rail: null, railDist: 0, pressT: 0, draftT: 0, perfect: false,
    speed: 0, stats, events: [], lastTrick: null, frozen: true, finished: false, takeoffY: 0,
  };
  return st;
}

function award(st, name, pts, mult = true) {
  st.comboList.push(name);
  st.combo = Math.min(5, st.combo === 0 ? 1 : st.combo + 0.5);
  st.comboPts += pts;
  const m = mult ? st.combo : 1;
  st.score += Math.round(pts * m);
  st.boost = Math.min(100, st.boost + (pts * m) / 100);
  st.comboGrace = 1.2;
  st.lastTrick = { name, pts: Math.round(pts * m), mult: m };
  st.events.push({ type: 'trick', name, pts: Math.round(pts * m), mult: m });
}

function crash(st, reason) {
  st.carve = 0; st.carving = false; st.retryRoad = reason === 'truck'; st.padT = st.padCharge = 0; st.padRef = null; st.onPad = false;
  st.mode = 'crash'; st.crashT = PHYS.respawnTime; st.rail = null;
  st.boost *= 0.8; st.combo = 0; st.comboPts = 0; st.comboList = []; st.grab = -1;
  st.events.push({ type: 'crash', reason });
}

export function respawn(st, world) {
  const t = world.track;
  // knocked down by traffic: back up the hill for another go at the crossing
  const s = st.retryRoad ? t.road.RETRY : clamp(t.safeRespawn(st.s - 6), 2, t.L + 200);
  const d = t.safeLane(s, clamp(st.d, -t.widthAt(s) * 0.6, t.widthAt(s) * 0.6));
  const p = t.centreAt(s, d);
  const sp = st.retryRoad ? 10 : Math.max(8, st.speed * 0.6);
  st.retryRoad = false;
  st.x = p.x; st.y = p.y + 0.05; st.z = p.z; st.yaw = p.th; st.pitch = 0; st.roll = 0;
  st.vx = Math.sin(p.th) * sp; st.vz = Math.cos(p.th) * sp; st.vy = 0;
  st.mode = 'ground'; st.invulnT = 1.2; st.spin = st.flip = 0; st.airT = 0;
  st.events.push({ type: 'respawn' });
}

const N = { x: 0, y: 1, z: 0 };

export function stepRider(st, inp, world, dt) {
  const t = world.track, S = st.stats, g = PHYS.g;
  if (st.frozen) { st.vx = st.vy = st.vz = 0; st.crouch = lerp(st.crouch, inp.jump ? 1 : 0.15, 0.1); return; }
  st.invulnT = Math.max(0, st.invulnT - dt);
  st.bumpT = (st.bumpT || 0) - dt;
  st.padT = Math.max(0, (st.padT || 0) - dt);
  st.superT = Math.max(0, st.superT - dt);
  const speed = Math.hypot(st.vx, st.vy, st.vz);
  st.speed = speed;

  // ---- boost (works in any mode but crash) ----
  st.boosting = false;
  if (st.mode !== 'crash' && !st.finished) {
    const wantBoost = inp.boost && !(st.mode === 'air' && inp.grab);
    if (wantBoost && st.boost >= 99.5 && st.superT <= 0 && !st.prevBoost) { st.superT = 3; st.boost = 0; st.events.push({ type: 'super' }); }
    st.prevBoost = inp.boost;
    if (st.superT > 0 || (wantBoost && st.boost > 0)) {
      st.boosting = true;
      const cap = PHYS.boostRef * (st.superT > 0 ? PHYS.superCap : PHYS.boostCap) * S.speed;
      const a = (st.superT > 0 ? 13 : 8) * Math.max(0, 1 - speed / cap) * S.accel;
      if (speed > 0.5) { st.vx += (st.vx / speed) * a * dt; st.vz += (st.vz / speed) * a * dt; if (st.mode !== 'ground') st.vy += (st.vy / speed) * a * dt; }
      if (st.superT <= 0) st.boost = Math.max(0, st.boost - (PHYS.boostDrain / S.boost) * dt);
    }
  }

  // combo grace on the ground
  if (st.mode === 'ground' && st.combo > 0) {
    st.comboGrace -= dt;
    if (st.comboGrace <= 0) { if (st.comboList.length > 1) st.events.push({ type: 'combo', pts: st.comboPts, mult: st.combo, n: st.comboList.length }); st.combo = 0; st.comboPts = 0; st.comboList = []; }
  }

  if (st.mode === 'crash') {
    st.crashT -= dt;
    const h = t.heightAt(st.x, st.z);
    st.vx *= 1 - 2.2 * dt; st.vz *= 1 - 2.2 * dt; st.vy -= g * dt;
    st.x += st.vx * dt; st.z += st.vz * dt; st.y += st.vy * dt;
    if (st.y < h) { st.y = h; st.vy = 0; }
    st.roll += dt * 9 * Math.min(1, speed / 10); st.pitch += dt * 5 * Math.min(1, speed / 12);
    if (t.canyon) canyonHazards(st, t);
    if (st.crashT <= 0) respawn(st, world);
    updateTrackPos(st, t);
    return;
  }

  if (st.mode === 'rail') { stepRail(st, inp, world, dt); updateTrackPos(st, t); return; }
  if (st.mode === 'ground') stepGround(st, inp, world, dt, speed);
  else stepAir(st, inp, world, dt, speed);

  // rails: catch when moving roughly along a rail, at its height
  if (st.mode !== 'rail' && world.rails) {
    for (const r of world.rails) {
      const ax = st.x - r.A.x, ay = st.y - r.A.y, az = st.z - r.A.z;
      const u = ax * r.dir.x + ay * r.dir.y + az * r.dir.z;
      if (u < 0.3 || u > r.len - 0.5) continue;
      const px = r.A.x + r.dir.x * u, py = r.A.y + r.dir.y * u, pz = r.A.z + r.dir.z * u;
      const hd = Math.hypot(st.x - px, st.z - pz), dy = st.y - py;
      if (hd > 0.75 || dy < -0.45 || dy > 0.9 || st.vy > 2.5) continue;
      const sp = Math.hypot(st.vx, st.vz); if (sp < 4) continue;
      const along = (st.vx * r.dir.x + st.vz * r.dir.z) / (sp * Math.hypot(r.dir.x, r.dir.z));
      if (Math.abs(along) < 0.82) continue;
      st.mode = 'rail'; st.rail = r; st.railU = u; st.railSign = Math.sign(along); st.railSpeed = sp; st.railDist = 0;
      st.y = py; st.vy = 0; st.pitch = 0; st.spin = 0; st.flip = 0;
      st.events.push({ type: 'rail-on' });
      break;
    }
  }

  if (t.canyon) canyonHazards(st, t);
  if (t.road && st.mode !== 'crash' && st.invulnT <= 0) trafficHazard(st, world);

  // trees and rocks
  if (st.invulnT <= 0 && world.treeHit) {
    const hit = world.treeHit(st.x, st.z, 0.35);
    if (hit && st.y < t.heightAt(st.x, st.z) + 6) {
      if (speed > 7) crash(st, 'tree');
      else { const dx = st.x - hit[0], dz = st.z - hit[1], l = Math.hypot(dx, dz) || 1; st.x = hit[0] + (dx / l) * (hit[2] + 0.4); st.z = hit[1] + (dz / l) * (hit[2] + 0.4); st.vx *= 0.5; st.vz *= 0.5; }
    }
  }
  // bumps and drafting against other riders
  st.draft = false;
  if (world.others) for (const o of world.others) {
    const dx = st.x - o.x, dy = st.y - o.y, dz = st.z - o.z; const dd = dx * dx + dy * dy + dz * dz;
    if (dd < 0.85 && dd > 1e-6 && st.mode !== 'crash') {
      const l = Math.sqrt(dd), nx = dx / l, nz = dz / l;
      const rel = (st.vx - (o.vx || 0)) * nx + (st.vz - (o.vz || 0)) * nz;
      if (rel < 0) { st.vx -= rel * nx * 0.9; st.vz -= rel * nz * 0.9; if (!st.bumpT || st.bumpT <= 0) { st.events.push({ type: 'bump' }); st.bumpT = 0.4; } }
      st.x += nx * (0.93 - l) * 0.5; st.z += nz * (0.93 - l) * 0.5;
    } else if (dd < 64 && speed > 10) {
      const l = Math.sqrt(dd); const fx = st.vx / speed, fz = st.vz / speed;
      if ((-dx * fx - dz * fz) / l > 0.95) st.draft = true;
    }
  }
  if (st.draft) { st.draftT += dt; if (st.draftT > 2) { st.draftT = 0; st.boost = Math.min(100, st.boost + 3); st.events.push({ type: 'draft' }); } }
  else st.draftT = Math.max(0, st.draftT - dt);

  updateTrackPos(st, t);
  // out of bounds
  const W = t.widthAt(st.s);
  if (Math.abs(st.d) > W + 150 || st.y < t.heightAt(st.x, st.z) - 4 || st.s > t.L + 270) { crash(st, 'bounds'); st.crashT = 0.6; }
}

function streamLaunch(st, t) {
  const w = t.stream;
  if (!w || st.s < w.s0 - 4.5 || st.s > w.s0 - 3) return false;
  const th = t.thetaAt(st.s), along = st.vx * Math.sin(th) + st.vz * Math.cos(th);
  if (along < 6) return false;                      // crawling up to it: you drop in
  const land = t.pointSD(w.s1 + 1.5, st.d), T = (w.s1 + 1.5 - st.s) / along;
  const need = (t.baseHeightAt(land.x, land.z) - st.y) / T + 0.5 * PHYS.g * T;
  // holding the jump button as you reach it adds your charge on top
  const extra = st.jumpHeld ? 1.2 + 2 * (st.charge / 0.4) : 0;
  st.perfect = st.jumpHeld; st.jumpHeld = false; st.charge = 0;
  if (st.perfect) { st.boost = Math.min(100, st.boost + 5); st.events.push({ type: 'perfect' }); }
  const lift = clamp(need, 2.5, 8.5);
  st.vy = Math.min(Math.max(st.vy, lift), Math.max(lift, 5.5)) + extra;       // a slight jump, however fast you arrive
  return true;
}

// in the caves: slide along the rock walls and round the crystal spire, and stay under the roof
function tunnelWalls(st, t) {
  const sd = t.sdAt(st.x, st.z);
  st.tunnel = sd.s > TUNNEL.s0 && sd.s < TUNNEL.s1;
  if (!st.tunnel) return;
  const over = Math.min(1, 0.45 - caveSolid(sd.s, sd.d));
  if (over > 0) {
    const [ns, nd] = caveInward(sd.s, sd.d), from = t.pointSD(sd.s, sd.d), to = t.pointSD(sd.s + ns * over, sd.d + nd * over);
    const dx = to.x - from.x, dz = to.z - from.z, len = Math.hypot(dx, dz) || 1, rx = -dx / len, rz = -dz / len;   // r points into the rock
    st.x += dx; st.z += dz;
    const into = st.vx * rx + st.vz * rz;
    if (into > 0) {
      st.vx -= rx * into; st.vz -= rz * into;
      if (into > 1.5 && !(st.bumpT > 0)) { st.events.push({ type: 'bump' }); st.bumpT = 0.35; const k = 1 - Math.min(0.25, into * 0.02); st.vx *= k; st.vz *= k; }
      if (st.mode === 'ground') st.yaw += wrapAngle(Math.atan2(st.vx, st.vz) - st.yaw) * 0.12;
    }
  }
  const roof = t.heightAt(st.x, st.z) + caveRoof(sd.s, sd.d, caveRoom(sd.s, sd.d)) - 1.7;
  if (st.y > roof) { st.y = roof; st.vy = Math.min(0, st.vy); }
}

// rock walls to scrape along, and the stream to fall into
function canyonHazards(st, t) {
  const sd = t.sdAt(st.x, st.z), lim = t.wallAt(sd.s) - 0.45, over = Math.abs(sd.d) - lim;
  if (over > 0) {
    const th = t.thetaAt(sd.s), side = Math.sign(sd.d), rx = Math.cos(th) * side, rz = -Math.sin(th) * side;
    st.x -= rx * over; st.z -= rz * over;
    const into = st.vx * rx + st.vz * rz;
    if (into > 0) {
      st.vx -= rx * into; st.vz -= rz * into;
      if (into > 12 && st.invulnT <= 0 && st.mode !== 'crash') return crash(st, 'wall');
      if (into > 1.5 && !(st.bumpT > 0)) { st.events.push({ type: 'bump' }); st.bumpT = 0.35; const k = 1 - Math.min(0.3, into * 0.025); st.vx *= k; st.vz *= k; }
      // turn the board to run along the rock instead of into it
      if (st.mode === 'ground') st.yaw += wrapAngle(Math.atan2(st.vx, st.vz) - st.yaw) * 0.12;
    }
  }
  tunnelWalls(st, t);
  const w = t.stream;
  if (w && st.mode !== 'crash' && sd.s > w.s0 && sd.s < w.s1) {
    const bank = t.baseHeightAt(st.x, st.z);
    if (st.y < bank - 1.5) { crash(st, 'water'); st.crashT = 0.9; st.vx *= 0.3; st.vz *= 0.3; st.vy = 0; }
  }
}

// pick-ups and semis on the icy road: hit one below its roof and you are down
function trafficHazard(st, world) {
  const t = world.track, sd = t.sdAt(st.x, st.z);
  const v = vehicleAt(sd.s, sd.d, world.time || 0);
  if (!v || st.y > t.heightAt(st.x, st.z) + v.h - 0.2) return;
  crash(st, 'truck'); st.crashT = 1.4;
  st.vx = Math.cos(t.thetaAt(sd.s)) * v.dir * v.speed * 0.6; st.vz = -Math.sin(t.thetaAt(sd.s)) * v.dir * v.speed * 0.6; st.vy = 3;
}

function updateTrackPos(st, t) {
  const sd = t.sdAt(st.x, st.z); st.s = sd.s; st.d = sd.d;
  st.surface = t.surfaceAt(st.s, st.d);
}

function stepGround(st, inp, world, dt, speed) {
  const t = world.track, S = st.stats, g = PHYS.g;
  const n = t.normalAt(st.x, st.z, N); st.nx = n.x; st.ny = n.y; st.nz = n.z;
  const surf = st.surface;
  const powderBoard = S.powder ? 1 : 0;
  const grip = surf === 'ice' ? 0.45 : surf === 'powder' ? 0.8 : 1;
  const mu = surf === 'ice' ? 0.02 : surf === 'powder' ? 0.1 - powderBoard * 0.03 : PHYS.mu;
  const dragMul = surf === 'powder' ? 2.3 - powderBoard * 0.6 : 1;

  // steering (right = -yaw)
  const tuck = !st.finished && inp.pitch < -0.4 && Math.abs(inp.steer) < 0.5;
  const lean = inp.pitch > 0.5;
  const turnRate = lerp(2.7, 1.45, clamp(speed / 30, 0, 1)) * S.turn * (tuck ? 0.6 : 1) * (st.crouch > 0.6 ? 0.85 : 1) * (inp.sens || 1);     // the player's steering sensitivity setting
  let steer = inp.steer;
  if (st.finished) steer = 0;
  // Carving: hold a turn steady at speed and the edge bites. The sidecut then does the turning, with
  // hardly any speed lost. Snatch at the stick, brake or cross edges and it breaks back into a skid.
  st.steerLag = lerp(st.steerLag, steer, 1 - Math.exp(-7 * dt));
  const jerk = inp.noCarve ? 0 : clamp((Math.abs(steer - st.steerLag) - 0.35) / 0.5, 0, 1);
  const bite = surf === 'ice' ? 0.55 : 1;          // an edge only half holds on ice
  const holding = speed > 10 && Math.abs(steer) > 0.3 && steer * st.edge > 0 && jerk === 0 && !inp.brake && !st.finished && !inp.noCarve;
  st.carve = holding ? Math.min(bite, st.carve + (dt / 0.45) * bite) : Math.max(0, st.carve - dt * (jerk > 0 || inp.brake ? 8 : 3.5));
  const carve = st.carve;
  if (carve > 0.85 && !st.carving) { st.carving = true; st.events.push({ type: 'carve' }); }
  else if (carve < 0.2) st.carving = false;
  if (carve > 0.5) st.boost = Math.min(100, st.boost + 5 * carve * dt);
  st.yaw -= steer * turnRate * (1 + 0.2 * carve * clamp((speed - 10) / 15, 0, 1)) * dt;
  st.edge = lerp(st.edge, steer * clamp(speed / 9, 0, 1), 1 - Math.exp(-10 * dt));
  st.crouch = lerp(st.crouch, inp.jump ? 1 : tuck ? 0.75 : inp.brake ? 0.55 : 0.2 + 0.35 * st.carve, 1 - Math.exp(-12 * dt));
  st.tuck = tuck;

  // gravity along the slope
  st.vx += g * n.y * n.x * dt; st.vy += (-g + g * n.y * n.y) * dt; st.vz += g * n.y * n.z * dt;

  // board forward on the tangent plane
  let fx = Math.sin(st.yaw), fy = 0, fz = Math.cos(st.yaw);
  const fn = fx * n.x + fz * n.z; fx -= n.x * fn; fy -= n.y * fn; fz -= n.z * fn;
  let fl = Math.hypot(fx, fy, fz); fx /= fl; fy /= fl; fz /= fl;
  let along = st.vx * fx + st.vy * fy + st.vz * fz;
  if (along < -1 && speed > 2) { st.yaw = wrapAngle(st.yaw + Math.PI); st.switch = !st.switch; fx = -fx; fy = -fy; fz = -fz; along = -along; }
  const lx = st.vx - fx * along, ly = st.vy - fy * along, lz = st.vz - fz * along;
  const lat = Math.hypot(lx, ly, lz);
  const k = 1 - Math.exp(-(7 + 7 * Math.abs(steer)) * grip * S.grip * (1 + 1.3 * carve) * dt);
  // share of the sideways speed that survives a turn: nearly all of it on a clean edge, less in a snatched skid
  const keep = lerp((0.9 - 0.35 * jerk) * grip, 0.995, carve);
  // rotate the velocity toward the board without creating energy: removed lateral speed is partly kept as forward speed
  const latLeft = lat * (1 - k);
  // and a loaded edge springs the rider out of the arc: a carve drives forward a little
  const newAlong = Math.sqrt(Math.max(along, 0) ** 2 + Math.max(0, lat * lat - latLeft * latLeft) * keep) + (speed < 30 * S.speed ? 1.4 * carve * dt : 0);
  st.vx = fx * newAlong + lx * (1 - k); st.vy = fy * newAlong + ly * (1 - k); st.vz = fz * newAlong + lz * (1 - k);
  st.skid = lat * Math.sqrt(1 - keep) * Math.min(1, k * 4) * 8;

  // brake / skid stop
  if (inp.brake || st.finished) { const b = Math.exp(-(st.finished ? 1.2 : 1.8) * dt); st.vx *= b; st.vy *= b; st.vz *= b; st.skid = Math.max(st.skid, speed * 0.6); }
  // friction and drag
  const sp = Math.hypot(st.vx, st.vy, st.vz);
  if (sp > 0.01) {
    let dec = mu * (1 - 0.6 * carve) * g * n.y + PHYS.drag * dragMul * (tuck ? 0.8 : lean ? 1.05 : 1) * (st.draft ? 0.8 : 1) * sp * sp / S.speed;
    dec = Math.min(dec * dt, sp);
    st.vx -= (st.vx / sp) * dec; st.vy -= (st.vy / sp) * dec; st.vz -= (st.vz / sp) * dec;
  }
  // a winner about to step off the board comes to a proper halt
  if (st.finished && st.celebrate && Math.hypot(st.vx, st.vz) < 3.5) st.vx = st.vy = st.vz = 0;

  // boost pads: the longer you ride one the more you get, up to a share of the speed you arrived with.
  // A hop on the way along keeps what has built up; getting off it ends the visit
  const pad = st.finished ? null : t.padAt(st.s, st.d);
  if (st.onPad && pad !== st.padRef) {
    st.onPad = false;
    st.events.push({ type: 'pad-end', charge: st.padCharge });
  }
  if (pad) {
    if (!st.onPad) {
      st.onPad = true; st.padRef = pad; st.padCharge = 0; st.padBase = Math.hypot(st.vx, st.vy, st.vz);
      st.events.push({ type: 'pad' });
    }
    const more = Math.min(1 - st.padCharge, dt / PHYS.padFull);
    if (more > 0) {
      st.padCharge += more;
      const v = Math.hypot(st.vx, st.vy, st.vz);
      if (v > 0.5) { const f = 1 + (st.padBase * PHYS.padBoost * more) / v; st.vx *= f; st.vy *= f; st.vz *= f; }
      st.boost = Math.min(100, st.boost + 4 * more);
      if (st.padCharge >= 1) st.events.push({ type: 'pad-full' });
    }
    st.padT = Math.max(st.padT, 0.3 + 0.7 * st.padCharge);     // the sparks and the camera kick build with it
  }

  // ground tricks: nose/tail press keeps a combo alive
  st.press = Math.abs(inp.pitch) > 0.6 && !tuck && speed > 5 && !inp.jump ? (inp.pitch > 0 ? 1 : -1) : 0;
  if (Math.abs(inp.pitch) > 0.6 && !tuck && speed > 5 && !inp.jump) {
    st.pressT += dt;
    if (st.pressT > 0.5 && st.combo > 0) st.comboGrace = Math.max(st.comboGrace, 0.4);
    if (st.pressT > 0.9 && !st.pressAwarded) { st.pressAwarded = true; award(st, inp.pitch > 0 ? 'Nose Press' : 'Tail Press', 100); }
  } else { st.pressT = 0; st.pressAwarded = false; }

  // jump: hold to charge, release to pop
  if (inp.jump && !st.finished) { st.charge = Math.min(0.4, st.charge + dt); st.jumpHeld = true; }
  let popped = false;
  if (!inp.jump && st.jumpHeld) {
    st.jumpHeld = false;
    const kick = t.kickerNear(st.s, st.d, 3.2);
    st.perfect = !!kick;
    const pop = (3.6 + 2.6 * (st.charge / 0.4)) * S.air * (st.perfect ? 1.18 : 1);
    st.vx += n.x * pop; st.vy += n.y * pop; st.vz += n.z * pop;
    st.charge = 0; popped = true;
    if (st.perfect) { st.boost = Math.min(100, st.boost + 5); st.events.push({ type: 'perfect' }); }
  }

  // the lip before the stream throws you across by itself: just enough lift for the speed you carry
  if (!popped && streamLaunch(st, t)) popped = true;

  // integrate and follow the ground (preserve speed over terrain changes)
  const vBefore = Math.hypot(st.vx, st.vy, st.vz);
  st.x += st.vx * dt; st.y += st.vy * dt; st.z += st.vz * dt;
  const h = t.heightAt(st.x, st.z);
  if (popped || st.y - h > 0.1) { takeoff(st, popped); return; }
  // convex terrain (rollers, crests, lips) throws a fast rider into the air
  const hs = Math.hypot(st.vx, st.vz);
  if (hs > 6) {
    const ux = st.vx / hs, uz = st.vz / hs, e = 2.0;
    const k2 = (t.heightAt(st.x + ux * e, st.z + uz * e) - 2 * h + t.heightAt(st.x - ux * e, st.z - uz * e)) / (e * e);
    if (-k2 * hs * hs > g * 1.15) { st.y = h + 0.02; takeoff(st, false); return; }
  }
  st.y = h;
  const n2 = t.normalAt(st.x, st.z, N);
  const vn = st.vx * n2.x + st.vy * n2.y + st.vz * n2.z;
  st.vx -= n2.x * vn; st.vy -= n2.y * vn; st.vz -= n2.z * vn;
  const vAfter = Math.hypot(st.vx, st.vy, st.vz);
  if (vAfter > 0.01 && vn < 0) { const keepV = vBefore * (1 - Math.min(0.5, Math.abs(vn) / Math.max(vBefore, 1)) * 0.25); const sc = keepV / vAfter; st.vx *= sc; st.vy *= sc; st.vz *= sc; }
  st.pitch = 0; st.roll = 0;
}

function takeoff(st, popped) {
  st.carve = 0; st.carving = false;
  st.mode = 'air'; st.airT = 0; st.spin = 0; st.flip = 0; st.spinVel = 0; st.flipVel = 0; st.grabT = 0; st.grabMax = 0; st.grab = -1;
  st.tweakT = 0; st.takeoffY = st.y; st.takeoffSwitch = st.switch; st.sigArmed = st.boost >= 99 && !st.finished; st.sigT = 0; st.pressT = 0;
  st.events.push({ type: 'takeoff', popped, perfect: st.perfect });
}

function stepAir(st, inp, world, dt, speed) {
  const t = world.track, S = st.stats, g = PHYS.g;
  st.airT += dt;
  st.vy -= g * dt;
  const ad = 1 - 0.0009 * speed * dt; st.vx *= ad; st.vz *= ad; st.vy *= ad;
  // limited air steering
  const hs = Math.hypot(st.vx, st.vz) || 1, rx = st.vz / hs, rz = -st.vx / hs;
  st.vx += rx * inp.steer * -1.6 * (inp.sens || 1) * dt; st.vz += rz * inp.steer * -1.6 * (inp.sens || 1) * dt;
  // spins: stick sets the rate; on release finish to the next 180
  const spinRate = 7.6 * S.air;
  if (Math.abs(inp.steer) > 0.3) { st.spinVel = lerp(st.spinVel, -inp.steer * spinRate, 1 - Math.exp(-10 * dt)); st.spinFree = false; }
  else if (Math.abs(st.spinVel) > 0.1) {
    const dir = Math.sign(st.spinVel); const target = Math.ceil(Math.abs(st.spin) / Math.PI - 0.25) * Math.PI * dir;
    const rem = target - st.spin;
    if (rem * dir <= 0.02) { st.spin = target; st.spinVel = 0; } else st.spinVel = dir * Math.max(3.2, Math.min(Math.abs(st.spinVel), rem * dir * 9));
  }
  const dsp = st.spinVel * dt; st.spin += dsp; st.yaw += dsp;
  // flips: stick up = front flip, down = back flip; finish the rotation on release
  if (Math.abs(inp.pitch) > 0.6 && st.airT > 0.12) st.flipVel = lerp(st.flipVel, inp.pitch * 6.2 * S.air, 1 - Math.exp(-8 * dt));
  else if (Math.abs(st.flipVel) > 0.1) {
    const dir = Math.sign(st.flipVel); const target = Math.ceil(Math.abs(st.flip) / (Math.PI * 2) - 0.12) * Math.PI * 2 * dir;
    const rem = target - st.flip;
    if (rem * dir <= 0.02) { st.flip = target; st.flipVel = 0; } else st.flipVel = dir * Math.max(3.5, Math.min(Math.abs(st.flipVel), rem * dir * 9));
  }
  st.flip += st.flipVel * dt; st.pitch = st.flip;
  // grabs
  if (inp.grab) {
    const gi = inp.grab & 1 ? 0 : inp.grab & 2 ? 1 : inp.grab & 4 ? 2 : 3;
    if (st.grab !== gi) st.grabT = 0;
    st.grab = gi; st.grabT += dt; st.grabMax = Math.max(st.grabMax, st.grabT); st.grabId = gi;
    st.tweaking = !!(inp.tweak || Math.abs(inp.rx) > 0.5 || Math.abs(inp.ry) > 0.5);
    if (st.tweaking) st.tweakT = (st.tweakT || 0) + dt;
    if ((inp.grab & 3) === 3 && st.sigArmed) st.sigT += dt;
  } else { st.grab = -1; st.tweaking = false; }
  st.sigPose = st.sigArmed && st.grab >= 0 && (inp.grab & 3) === 3;
  st.crouch = lerp(st.crouch, st.grab >= 0 ? 1 : 0.45, 1 - Math.exp(-10 * dt));
  st.edge = lerp(st.edge, 0, 1 - Math.exp(-4 * dt));

  st.x += st.vx * dt; st.y += st.vy * dt; st.z += st.vz * dt;
  const h = t.heightAt(st.x, st.z);
  if (st.y <= h) land(st, world, h);
}

function land(st, world, h) {
  const t = world.track, S = st.stats;
  st.y = h;
  const n = t.normalAt(st.x, st.z, N);
  const hv = Math.atan2(st.vx, st.vz);
  const diff = wrapAngle(st.yaw - hv);
  const yawErr = Math.min(Math.abs(diff), Math.PI - Math.abs(diff));
  const flipErr = Math.abs(wrapAngle(st.flip));
  const impact = -(st.vx * n.x + st.vy * n.y + st.vz * n.z);
  // below the big cliff the snow is bottomless powder: a hit that would break you elsewhere just sinks in
  const cl = world.track.cliff, deep = !!cl && st.s > cl.s && st.s < cl.s + 170;
  const fail = yawErr > (deep ? 0.8 : 0.62) || flipErr > 0.65 || (st.grab >= 0 && st.airT > 0.5 && impact > (deep ? 30 : 9)) || impact > (deep ? 48 : 26);
  // project onto the slope; flat landings cost speed
  const vn = st.vx * n.x + st.vy * n.y + st.vz * n.z;
  const before = Math.hypot(st.vx, st.vy, st.vz);
  st.vx -= n.x * vn; st.vy -= n.y * vn; st.vz -= n.z * vn;
  const after = Math.hypot(st.vx, st.vy, st.vz) || 1;
  const keep = Math.max(after, before * 0.82) / after;
  st.vx *= keep; st.vy *= keep; st.vz *= keep;
  const air = st.airT;
  st.mode = 'ground'; st.pitch = 0; st.flipVel = 0; st.spinVel = 0;
  if (fail) { crash(st, 'landing'); return; }
  if (Math.abs(diff) > Math.PI / 2) st.switch = !st.switch;
  st.yaw = hv;
  // score the trick
  const spins = Math.round(Math.abs(st.spin) / Math.PI);
  const flips = Math.round(Math.abs(st.flip) / (Math.PI * 2));
  const parts = []; let pts = 0;
  if (st.sigArmed && st.sigT > 0.5 && air > 1.4) {
    award(st, st.stats.signature || 'Signature', 2500);
    st.events.push({ type: 'signature' });
  } else {
    if (flips > 0) { const corked = spins >= 2; parts.push((corked ? 'Cork ' : '') + (st.flip > 0 ? (flips > 1 ? `Double Front Flip` : 'Front Flip') : flips > 1 ? 'Double Back Flip' : 'Back Flip')); pts += 300 * flips; }
    if (spins > 0) { parts.push(`${spins * 180}`); pts += 100 * spins; }
    if (st.grabMax > 0.25) { const gi = st.grabId ?? 0; parts.push((st.tweakT > 0.3 ? GRAB_TWEAKED : GRABS)[gi]); pts += 150 + Math.floor(st.grabMax / 0.5) * 50; if (st.tweakT > 0.3) pts *= 1.25; }
    if (parts.length) {
      let name = parts.join(' ');
      if (st.takeoffSwitch && spins > 0) { name = 'Switch ' + name; pts *= 1.25; }
      if (air > 1.2 && pts > 0) pts += Math.round((air - 1.2) * 100);
      award(st, name, Math.round(pts));
    } else if (air > 1.4) award(st, 'Big Air', Math.round(air * 60));
  }
  const stomp = yawErr < 0.17 && flipErr < 0.17 && air > 0.5;
  if (stomp) { st.vx *= 1.05; st.vz *= 1.05; st.vy *= 1.05; st.boost = Math.min(100, st.boost + 5); }
  st.events.push({ type: 'land', stomp, air, impact });
  st.spin = 0; st.flip = 0; st.grab = -1; st.sigArmed = false;
}

function stepRail(st, inp, world, dt) {
  const r = st.rail, g = PHYS.g;
  const dirY = r.dir.y * st.railSign;
  st.railSpeed += (-g * dirY - 0.6) * dt;
  if (st.boosting) st.railSpeed += 3 * dt;
  const du = st.railSpeed * dt * st.railSign;
  st.railU += du; st.railDist += Math.abs(du);
  st.x = r.A.x + r.dir.x * st.railU; st.y = r.A.y + r.dir.y * st.railU; st.z = r.A.z + r.dir.z * st.railU;
  const vx = r.dir.x * st.railSign * st.railSpeed, vy = r.dir.y * st.railSign * st.railSpeed, vz = r.dir.z * st.railSign * st.railSpeed;
  st.vx = vx; st.vy = vy; st.vz = vz;
  st.yaw = Math.atan2(vx, vz); st.crouch = lerp(st.crouch, 0.55, 0.2); st.edge = Math.sin(st.railDist * 1.3) * 0.2;
  const exit = st.railU < 0 || st.railU > r.len || st.railSpeed < 1;
  if (inp.jump) st.jumpHeld = true;
  const jumped = !inp.jump && st.jumpHeld;
  if (exit || jumped) {
    st.jumpHeld = false;
    const pts = Math.round(st.railDist * 50 * (st.stats.rail || 1));
    st.mode = 'air'; st.airT = 0; st.spin = 0; st.flip = 0; st.grab = -1; st.grabMax = 0; st.sigArmed = false;
    if (jumped) st.vy += 4.2;
    st.y += 0.05;
    if (pts > 0) award(st, `${st.railDist > 10 ? 'Long ' : ''}Boardslide`, pts);
    st.rail = null;
    st.events.push({ type: 'rail-off' });
  }
}
