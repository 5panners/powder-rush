// The icy road across Wraith Canyon. Every vehicle's position is a pure function of the race clock,
// so physics, bots, drawing and every player in a multiplayer race agree without sending anything.
// A road lane runs across the course: `ds` is its offset down the run from ROAD.s, and vehicles
// move along d, from one tunnel to the other.
import { ROAD } from './canyonLayout.js';

// the models are built at 1/BIG and scaled up: these are properly massive
export const BIG = 1.22;
export const KINDS = {
  semi: { len: 15.5 * BIG, w: 2.8 * BIG, h: 4.2 * BIG },
  pickup: { len: 6.6 * BIG, w: 2.5 * BIG, h: 2.4 * BIG },
};

const LANES = [
  { ds: -3.4, dir: 1, speed: 11.5, loop: 124, fleet: [['semi', 0], ['pickup', 43], ['pickup', 84]] },
  { ds: 3.4, dir: -1, speed: 13.5, loop: 140, fleet: [['pickup', 10], ['semi', 52], ['pickup', 100]] },
];

export const VEHICLES = LANES.flatMap((lane, i) => lane.fleet.map(([kind, offset], k) => ({ ...KINDS[kind], kind, lane: i, ds: lane.ds, dir: lane.dir, speed: lane.speed, loop: lane.loop, offset, paint: i * 3 + k })));

// lateral position of a vehicle's middle at race time `time`
export function vehicleD(v, time) {
  const u = (((time * v.speed + v.offset) % v.loop) + v.loop) % v.loop;
  return v.dir * (u - v.loop / 2);
}

// the vehicle (if any) that a rider at track position (s, d) is touching
export function vehicleAt(s, d, time, pad = 0.35) {
  const rel = s - ROAD.s;
  if (Math.abs(rel) > ROAD.half + 2) return null;
  for (const v of VEHICLES) if (Math.abs(rel - v.ds) < v.w / 2 + pad && Math.abs(d - vehicleD(v, time)) < v.len / 2 + pad) return v;
  return null;
}

// would a rider holding speed and moving to lateral position d get across both lanes untouched?
export function crossingClear(s, d, speed, time, margin = 1.2) {
  for (const v of VEHICLES) {
    const dist = ROAD.s + v.ds - s;
    if (dist < -v.w) continue;
    const eta = Math.max(0, dist) / Math.max(speed, 4), span = (v.w / 2 + 0.6) / Math.max(speed, 4);
    for (const when of [eta - span, eta, eta + span]) if (Math.abs(d - vehicleD(v, time + when)) < v.len / 2 + margin) return false;
  }
  return true;
}
