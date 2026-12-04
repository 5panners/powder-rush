// What the rider's body is doing: turns the physics state into target joint positions.
// Everything is in the stance frame: +x toe side (where the chest faces), +y up, +z toward the front foot.
// The rider's right hand is therefore the front (+z) hand. Riding switch rotates the whole stance frame.
//
// Angles: lean / bend tip the pelvis / chest toward the toes (negative arches back), twist turns toward the
// tail (negative opens toward the nose), side tips toward the front foot.
// Hands are wrist offsets from the shoulder in the chest frame; poles say which way the elbow points.
// Elbows always point back, out or down, so forearms fold forward the way real arms do.
import { clamp, lerp } from '../util/math.js';

const base = () => ({
  hip: [-0.04, 0.88, 0], lean: 0.15, bend: 0.12, twist: -0.22, side: 0, hipTwist: -0.1,
  board: [0, 0, 0], roll: 0, pitch: 0, yaw: 0,
  handR: [0.2, -0.36, 0.27], handL: [0.12, -0.39, -0.29], poleR: [-0.7, -0.3, 0.65], poleL: [-0.7, -0.3, -0.65],
  kneeR: [1, 0, 0.28], kneeL: [1, 0, -0.2], nod: 0.1, grabR: 0, grabL: 0,
  gpR: [0.14, 0.035, 0.05], gpL: [0.14, 0.035, -0.05],
});

const arms = (p, r, l, pr, pl) => { p.handR = r; p.handL = l; if (pr) p.poleR = pr; if (pl) p.poleL = pl; };

// grabs, in the order of physics GRABS: Indy, Melon, Method, Stalefish
function grabPose(p, g, tweak, t) {
  const T = tweak ? 1 : 0;
  if (g === 0) { // Indy: back hand on the toe edge between the feet, front arm thrown up and forward
    p.hip = [-0.19, 0.8, 0]; p.lean = 0.55; p.bend = 0.6; p.twist = 0.12; p.side = -0.1;
    p.board = [0.02, 0.3, 0]; p.grabL = 1; p.gpL = [0.14, 0.035, -0.04]; p.poleL = [-0.2, 0.1, -1];
    p.handR = [0.12, 0.08, 0.46]; p.poleR = [-0.3, -0.8, 0.4];
    if (T) { p.yaw = 0.45; p.board = [0.1, 0.28, 0.08]; p.twist = 0.35; p.handR = [-0.12, 0.34, 0.34]; }
  } else if (g === 1) { // Melon: front hand on the heel edge, back arm out for balance
    p.hip = [0.0, 0.82, 0]; p.lean = 0.35; p.bend = 0.45; p.twist = -0.35; p.side = 0.3;
    p.board = [-0.14, 0.34, 0]; p.roll = -0.35; p.grabR = 1; p.gpR = [-0.14, 0.035, 0.05]; p.poleR = [-0.2, 0.2, 1];
    p.handL = [0.22, 0.1, -0.42]; p.poleL = [-0.4, -0.7, -0.5];
    if (T) { p.yaw = -0.5; p.pitch = -0.28; p.board = [-0.22, 0.34, -0.06]; p.handL = [0.0, 0.36, -0.36]; }
  } else if (g === 2) { // Method: board kicked up behind, back arched, front hand on the heel edge
    p.hip = [0.1, 0.9, 0]; p.lean = -0.08; p.bend = -0.34; p.twist = -0.3; p.side = 0.22;
    p.board = [-0.36, 0.36, 0]; p.roll = -0.85; p.grabR = 1; p.gpR = [-0.14, 0.035, 0.1]; p.poleR = [-0.1, 0.1, 1];
    p.handL = [0.18, 0.4, -0.28]; p.poleL = [-0.4, -0.5, -0.8]; p.kneeR = [0.8, -0.7, 0.25]; p.kneeL = [0.8, -0.7, -0.25]; p.nod = -0.15;
    if (T) { p.hip = [0.18, 0.92, 0]; p.bend = -0.5; p.roll = -1.25; p.yaw = 0.3; p.board = [-0.4, 0.46, 0]; p.handL = [0.0, 0.5, -0.2]; }
  } else { // Stalefish: back hand reaches behind the back leg to the heel edge
    p.hip = [0.02, 0.8, -0.04]; p.lean = 0.3; p.bend = 0.4; p.twist = 0.55; p.side = -0.36;
    p.board = [-0.14, 0.34, 0]; p.roll = -0.3; p.grabL = 1; p.gpL = [-0.14, 0.035, -0.1]; p.poleL = [-0.5, 0.3, -1];
    p.handR = [0.34, 0.04, 0.34]; p.poleR = [-0.3, -0.9, 0.4];
    if (T) { p.yaw = -0.4; p.board = [-0.2, 0.32, 0.14]; p.pitch = 0.3; p.handR = [0.2, 0.32, 0.34]; }
  }
  p.handR = [p.handR[0], p.handR[1] + Math.sin(t * 7) * 0.012, p.handR[2]];
}

// ---- the winner's celebrations ----
export const CELEBRATIONS = ['Trophy lift', 'One-hand hops', 'Air guitar', 'Plant and pump'];
export const UNSTRAP = 0.75;      // seconds spent bending down to the bindings before the board comes off

// kind: 0.., t: seconds since the celebration began. Returns the pose, with `hop` (how far the boots
// are off the snow). Board offsets and rotations are in the stance frame; gp are grip points on the board
export function celebratePose(kind, t) {
  const p = base();
  p.hop = 0;
  p.kneeR = [1, 0, 0.35]; p.kneeL = [1, 0, -0.35];
  if (t < UNSTRAP) { // reach down for the board
    const k = Math.min(1, t / 0.45);
    p.hip = [-0.2 * k, 0.93 - 0.42 * k, 0]; p.lean = 0.1 + 0.55 * k; p.bend = 0.1 + 0.6 * k; p.twist = 0; p.nod = 0.35;
    p.grabR = p.grabL = k; p.gpR = [0.1, 0.035, 0.12]; p.gpL = [0.1, 0.035, -0.12]; p.poleR = [-0.3, 0.1, 1]; p.poleL = [-0.3, 0.1, -1];
    return p;
  }
  const u = t - UNSTRAP;
  p.hip = [-0.02, 0.93, 0]; p.lean = 0; p.bend = -0.06; p.twist = 0; p.hipTwist = 0; p.nod = -0.12;
  if (kind === 0) { // trophy: board overhead in both hands, swung from side to side
    const sway = Math.sin(u * 3.6), up = Math.abs(Math.sin(u * 3.6));
    p.hip = [-0.02, 0.93 + up * 0.015, sway * 0.07]; p.side = sway * 0.12; p.bend = -0.14; p.nod = -0.25;
    p.board = [0.1, 1.96 + up * 0.04, sway * 0.16]; p.roll = -Math.PI / 2; p.pitch = sway * 0.2;
    p.grabR = p.grabL = 1; p.gpR = [0, 0, 0.4]; p.gpL = [0, 0, -0.4]; p.poleR = [0.1, -0.2, 1]; p.poleL = [0.1, -0.2, -1];
  } else if (kind === 1) { // jumping for joy, board held high in one hand, the other punching the air
    const beat = (u * 1.7) % 1, jump = Math.sin(beat * Math.PI);
    p.hop = jump * 0.34;
    p.hip = [-0.02, 0.8 + jump * 0.15 + p.hop, 0]; p.lean = 0.1 * (1 - jump); p.bend = 0.12 * (1 - jump) - 0.1; p.nod = -0.2;
    p.board = [0.06, 1.86 + p.hop * 0.9, 0.52]; p.pitch = -1.25; p.roll = -Math.PI / 2;
    p.grabR = 1; p.gpR = [0, 0, -0.42]; p.poleR = [0.1, -0.2, 1];
    p.handL = [0.16, 0.12 + jump * 0.34, -0.22]; p.poleL = [-0.2, -0.6, -1];
    p.kneeR = [1, 0.1, 0.4]; p.kneeL = [1, 0.1, -0.4];
  } else if (kind === 2) { // air guitar: the board slung across the body, strumming hard, knees going
    const strum = Math.sin(u * 15), rock = Math.sin(u * 3.9);
    p.hip = [-0.06, 0.84 + Math.abs(rock) * 0.05, rock * 0.05]; p.lean = 0.06; p.bend = -0.2 + rock * 0.1; p.twist = rock * 0.18; p.nod = 0.1 + Math.max(0, Math.sin(u * 7.8)) * 0.3;
    p.board = [0.27, 1.12 + rock * 0.02, 0.04]; p.pitch = -0.62; p.roll = -Math.PI / 2; p.yaw = rock * 0.1;
    p.grabR = 1; p.gpR = [0, 0, 0.42]; p.poleR = [-0.2, -0.8, 0.7];
    p.grabL = 0.85; p.gpL = [-0.05, -0.04 + strum * 0.09, -0.12]; p.poleL = [-0.7, -0.2, -0.8];
    p.kneeR = [1, 0, 0.55]; p.kneeL = [1, 0, -0.55];
  } else { // board planted on its tail beside them, a hand on its tip, fist pumping
    const pump = Math.max(0, Math.sin(u * 6.5));
    p.hip = [-0.02, 0.92, 0.04]; p.side = 0.07; p.bend = -0.08; p.twist = -0.12; p.nod = -0.15;
    p.board = [0.06, 0.8, 0.5]; p.pitch = -Math.PI / 2; p.roll = -Math.PI / 2;
    p.grabR = 1; p.gpR = [0, 0, 0.74]; p.poleR = [-0.4, -0.5, 0.9];
    p.handL = [0.2, 0.02 + pump * 0.4, -0.2]; p.poleL = [-0.2, -0.8, -0.7];
  }
  return p;
}

// s: { mode, crouch, edge (stance frame), grab, tweak, signature, press, boosting, tuck, speed, airT, spin, flipRate,
//      landKick, idle, finished, charge, time }
export function posePlan(s) {
  const p = base(), t = s.time, c = s.crouch, e = s.edge;
  const breathe = Math.sin(t * 2.1) * 0.012, sway = Math.sin(t * 1.3) * 0.02;

  if (s.mode === 'crash') {
    const w = (f, o) => Math.sin(t * f + o);
    p.hip = [w(7, 0) * 0.1, 0.72, w(5, 2) * 0.1]; p.lean = w(6, 1) * 0.5; p.bend = 0.3 + w(8, 2) * 0.35; p.twist = w(5, 0) * 0.5; p.side = w(4, 3) * 0.35;
    p.board = [w(6, 4) * 0.12, 0.18, 0]; p.roll = w(9, 1) * 0.3;
    arms(p, [0.15 + w(11, 0) * 0.2, 0.1 + w(9, 1) * 0.3, 0.42], [0.15 + w(10, 2) * 0.2, 0.1 + w(12, 3) * 0.3, -0.42], [-0.5, -0.6, 0.6], [-0.5, -0.6, -0.6]);
    return p;
  }

  if (s.mode === 'rail') { // boardslide: low, wide arms, small corrections
    p.hip = [-0.08, 0.76, 0]; p.lean = 0.28; p.bend = 0.22; p.twist = -0.1; p.side = Math.sin(t * 6) * 0.07;
    arms(p, [0.12, -0.04 + Math.sin(t * 5) * 0.08, 0.5], [0.12, -0.04 - Math.sin(t * 5) * 0.08, -0.5], [-0.3, -0.9, 0.3], [-0.3, -0.9, -0.3]);
    p.nod = 0.3;
    return p;
  }

  if (s.mode === 'air') {
    p.hip = [-0.08, 0.85, 0]; p.lean = 0.26; p.bend = 0.24; p.board = [0, 0.15, 0];
    arms(p, [0.2, -0.12 + Math.sin(t * 4) * 0.04, 0.48], [0.16, -0.14 - Math.sin(t * 4) * 0.04, -0.48], [-0.35, -0.85, 0.35], [-0.35, -0.85, -0.35]);
    if (s.airT < 0.28 && s.grab < 0) { arms(p, [0.28, 0.14, 0.32], [0.26, 0.1, -0.34]); p.board = [0, 0.04, 0]; p.bend = 0.08; p.hip[1] = 0.94; }
    const spin = clamp(s.spin * 0.09, -0.55, 0.55);
    if (Math.abs(spin) > 0.12) { // pull the arms in and lead with the shoulders
      p.twist = -0.1 + spin;
      arms(p, [0.32, -0.16, 0.22 - spin * 0.25], [0.3, -0.18, -0.22 - spin * 0.25]);
      p.board = [0, 0.2, 0];
    }
    if (s.flipRate > 2.5) { p.hip = [-0.16, 0.8, 0]; p.lean = 0.5; p.bend = 0.55; p.board = [0, 0.32, 0]; arms(p, [0.38, -0.3, 0.1], [0.38, -0.3, -0.1], [-0.2, -0.5, 0.9], [-0.2, -0.5, -0.9]); }
    if (s.signature) { // both hands, board flat to the chest
      p.hip = [-0.2, 0.8, 0]; p.lean = 0.55; p.bend = 0.65; p.twist = 0; p.board = [0.06, 0.34, 0]; p.pitch = Math.sin(t * 5) * 0.12;
      p.grabR = p.grabL = 1; p.gpR = [0.14, 0.035, 0.16]; p.gpL = [0.14, 0.035, -0.16]; p.poleR = [-0.3, 0.1, 1]; p.poleL = [-0.3, 0.1, -1];
    } else if (s.grab >= 0) grabPose(p, s.grab, s.tweak, t);
    return p;
  }

  // ---- on the snow ----
  p.hip = [-0.045 + (e > 0 ? e * 0.07 : e * 0.15), 0.975 - c * 0.45 + Math.max(e, 0) * 0.06, sway * 0.4];
  p.lean = 0.07 + c * 0.38 + (e < 0 ? -e * 0.32 : -e * 0.2);
  p.bend = 0.05 + c * 0.36 + (e < 0 ? -e * 0.2 : -e * 0.05) + breathe;
  p.twist = -0.24 - Math.abs(e) * 0.1;
  p.side = e * 0.06;
  const ee = Math.abs(e);
  arms(p, [0.18 + ee * 0.18, -0.35 + ee * 0.14 + breathe, 0.28 + ee * 0.08], [0.1 + ee * 0.16, -0.39 + ee * 0.12 - breathe, -0.3 - ee * 0.06]);

  if (s.finished) { // arms up
    const pump = Math.sin(t * 9) * 0.06;
    p.hip = [-0.02, 0.93, 0]; p.lean = 0.0; p.bend = -0.12; p.nod = -0.2;
    arms(p, [0.08, 0.38 + pump, 0.3], [0.08, 0.38 - pump, -0.3], [-0.3, -0.4, 1], [-0.3, -0.4, -1]);
  } else if (s.idle) { // waiting at the gate
    p.hip = [-0.03, 0.95 - c * 0.4 + Math.sin(t * 3) * 0.008, Math.sin(t * 0.9) * 0.035]; p.lean = 0.08 + c * 0.35; p.bend = 0.06 + c * 0.3;
    arms(p, [0.08, -0.5, 0.12], [0.06, -0.5, -0.13]);
  } else if (s.charge > 0.01) { // load the jump: sink, arms swung back
    const k = clamp(s.charge / 0.25, 0, 1);
    p.hip[1] = lerp(p.hip[1], 0.6, k); p.lean = lerp(p.lean, 0.55, k); p.bend = lerp(p.bend, 0.5, k);
    arms(p, [-0.22 * k + 0.18 * (1 - k), -0.4, 0.26], [-0.26 * k + 0.1 * (1 - k), -0.4, -0.26], [-0.8, 0.1, 0.55], [-0.8, 0.1, -0.55]);
  } else if (s.tuck || s.boosting) { // aero: chest to the knees, hands together in front of the chin
    const k = s.tuck ? 1 : 0.55;
    p.hip[1] = lerp(p.hip[1], 0.66, k); p.lean = lerp(p.lean, 0.6, k); p.bend = lerp(p.bend, 0.5, k); p.twist = -0.35;
    arms(p, [0.33, -0.24, -0.1], [0.3, -0.27, 0.12], [-0.1, -0.9, 0.55], [-0.1, -0.9, -0.55]);
    p.nod = -0.35;
  }

  if (s.press) { // nose press (+1) lifts the tail, tail press (-1) lifts the nose
    const d = s.press;
    p.hip[2] = d * 0.22; p.side = d * 0.22; p.pitch = d * 0.24; p.board = [0, 0.12, 0];
    arms(p, [0.18, -0.1 - d * 0.12, 0.45], [0.14, -0.1 + d * 0.12, -0.45]);
  }

  if (s.landKick > 0.01) { // absorb the landing
    const k = s.landKick;
    p.hip[1] -= 0.28 * k; p.lean += 0.25 * k; p.bend += 0.25 * k;
    p.handR = [p.handR[0] + 0.08 * k, p.handR[1] + 0.1 * k, p.handR[2] + 0.14 * k];
    p.handL = [p.handL[0] + 0.08 * k, p.handL[1] + 0.1 * k, p.handL[2] - 0.14 * k];
  }
  return p;
}

// ease every number of `cur` toward `target`
export function blendPose(cur, target, k) {
  for (const key in target) {
    const t = target[key];
    if (Array.isArray(t)) for (let i = 0; i < t.length; i++) cur[key][i] += (t[i] - cur[key][i]) * k;
    else cur[key] += (t - cur[key]) * k;
  }
  return cur;
}
export const newPose = base;
