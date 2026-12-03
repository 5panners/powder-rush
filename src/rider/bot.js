// Bot riders produce the same input frame a player does: follow a racing line, hit kickers and rails,
// plan spins to fit their airtime, boost on straights.
import { clamp, wrapAngle, mulberry32 } from '../util/math.js';

export class Bot {
  constructor(seed, skill = 0.8) {
    this.rand = mulberry32(seed);
    this.skill = skill;
    this.line = (this.rand() - 0.5) * 0.6;
    this.lineT = 0;
    this.plan = null;
    this.inp = { steer: 0, pitch: 0, jump: false, boost: false, brake: false, grab: 0, tweak: false, rx: 0, ry: 0 };
  }

  think(st, world, dt) {
    const t = world.track, inp = this.inp, r = this.rand;
    inp.jump = false; inp.grab = 0; inp.boost = false; inp.pitch = 0; inp.brake = false;
    if (st.frozen || st.mode === 'crash') { inp.steer = 0; inp.jump = st.frozen && r() < 0.02; return inp; }
    const speed = st.speed;
    const W = t.widthAt(st.s);
    // pick a line: aim at kickers, rails and pads ahead
    this.lineT -= dt;
    let targetD = this.line * W;
    const look = st.s + 25 + speed * 1.2;
    for (const k of t.kickers) if (k.s0 > st.s + 4 && k.s0 < look && (k.size !== 'S' || this.skill < 0.7)) { targetD = k.d; break; }
    for (const p of t.pads) if (p.s0 > st.s && p.s0 < look) { targetD = p.d; break; }
    if (this.skill > 0.75) for (const rl of t.rails) if (rl.s0 > st.s + 3 && rl.s0 < st.s + 30) { targetD = rl.d; break; }
    if (this.lineT <= 0) { this.lineT = 3 + r() * 4; this.line = (r() - 0.5) * 0.7; }
    const ahead = 8 + speed * 0.9;
    const p = t.pointSD(st.s + ahead, clamp(targetD, -W * 0.8, W * 0.8));
    const want = Math.atan2(p.x - st.x, p.z - st.z);
    const err = wrapAngle(st.yaw - want);

    if (st.mode === 'ground') {
      inp.steer = clamp(err * 2.6, -1, 1);
      // tuck on straights
      if (Math.abs(err) < 0.08 && speed < 32) inp.pitch = -1;
      // boost when the line is straight
      if (st.boost > 35 + (1 - this.skill) * 30 && Math.abs(err) < 0.1 && speed < 30) inp.boost = true;
      if (st.boost >= 99.5 && r() < 0.01) inp.boost = true;
      // charge before kickers, release on the lip
      const k = t.kickerNear(st.s, st.d, 9);
      if (k) { inp.jump = st.s < k.s0 - 1.0 - speed * 0.02; }
      this.plan = null;
    } else if (st.mode === 'air') {
      inp.steer = 0;
      if (!this.plan) {
        // estimate airtime from vertical speed and the slope falling away
        const T = clamp(st.vy / 9.81 * 2 + 0.6, 0.3, 4);
        const maxSpins = Math.floor((T * 7.6) / Math.PI * 0.8 * this.skill);
        const spins = maxSpins <= 0 ? 0 : 1 + Math.floor(r() * maxSpins);
        const flip = T > 1.4 && this.skill > 0.8 && r() < 0.35 ? (r() < 0.5 ? 1 : -1) : 0;
        this.plan = { spins: Math.min(spins, 6), dir: r() < 0.5 ? -1 : 1, grab: T > 0.7 ? 1 << Math.floor(r() * 4) : 0, flip, T };
      }
      const pl = this.plan;
      const doneSpin = Math.abs(st.spin) >= pl.spins * Math.PI - 1.2;
      if (pl.spins > 0 && !doneSpin) inp.steer = pl.dir;
      if (pl.flip && Math.abs(st.flip) < Math.PI * 2 - 2.2) inp.pitch = pl.flip;
      if (pl.grab && st.airT > 0.2 && st.airT < pl.T - 0.45) inp.grab = pl.grab;
      if (st.sigArmed && st.airT < pl.T - 0.5) inp.grab = 3;
    } else if (st.mode === 'rail') {
      inp.steer = 0;
    }
    return inp;
  }
}
