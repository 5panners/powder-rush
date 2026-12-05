// The hand-built canyon course: widths, pitches and hazards by distance down the run.
// `half` is half the floor width, so the canyon floor is 5 to 20 m wide.
import { smoothstep, clamp, lerp } from '../util/math.js';

const HALF = [[-200, 10], [20, 10], [90, 8], [128, 5.5], [165, 6], [200, 10], [330, 10], [365, 3], [420, 2.5], [458, 9.5], [550, 9.5], [595, 6], [640, 5.5], [700, 5], [755, 3.5], [800, 4.5], [832, 10], [945, 10], [975, 7], [1000, 6.5], [1042, 4], [1095, 4.5], [1112, 6.5], [1142, 18], [1184, 16], [1214, 21], [1270, 21], [1302, 9], [1326, 9], [1346, 16], [1382, 16], [1404, 9], [1420, 9], [1500, 9], [1540, 8.5], [1665, 8.3], [1703, 8.3], [1732, 14.5], [1893, 14.5], [1922, 8.3], [1955, 8.3], [1990, 9.5], [2070, 10], [2145, 10], [2180, 9], [2195, 9], [2245, 12], [2295, 16]];

// length of the run, and where the part added beyond the first 1650 m course begins
export const LENGTH = 2295;
export const ADDED = 1590;

export const GROVES = [[214, 326], [838, 938], [1590, 1645], [2080, 2140]];
export const BOULDERS = [{ s: 478, d: 1.2, r: 3.0 }, { s: 506, d: -4.6, r: 2.6 }, { s: 534, d: 0.6, r: 3.2 }, { s: 1448, d: -2.6, r: 2.6 }, { s: 1478, d: 2.8, r: 2.3 }, { s: 1992, d: -2.8, r: 2.5 }, { s: 2020, d: 2.6, r: 2.6 }];
// The caves: three mouths side by side under one great plug of rock, then passages that wind, run into
// each other and part again, round a cavern with a frozen crystal pond. `bores` and `half` describe the
// mouths; inside, everything follows the plan below. `u` is metres in from the entrance
export const TUNNEL = { s0: 1700, s1: 1925, bores: [-5.8, 0, 5.8], half: 2.5, height: 4.4 };
const LONG = TUNNEL.s1 - TUNNEL.s0;
export const CAVERN = { u: 112, long: 34, wide: 13.6, height: 7.2 };
export const CRYSTAL_POND = { u: 112, long: 25, wide: 10.6 };
export const SPIRE = { u: 113, d: -0.8, r: 1.5 };          // the great crystal standing in the middle of the pond
// where each passage runs: [u, left, middle, right]
const WEAVE = [[0, -5.8, 0, 5.8], [18, -5.8, 0, 5.8], [42, -9.2, 1.4, 9], [64, -3.6, -1.6, 8], [86, -8, -1.4, 3.6], [112, -8.4, 4.4, 9.2], [138, -7, -0.8, 6],
  [160, -2.4, -0.6, 9], [182, -9, 1.8, 3.2], [206, -5.8, 0, 5.8], [LONG, -5.8, 0, 5.8]];
// the middle of passage i, a smooth curve through the plan
export function boreAt(i, u) {
  if (u <= 0 || u >= LONG) return TUNNEL.bores[i];
  let k = 1; while (WEAVE[k][0] < u) k++;
  const p = WEAVE[k - 1], q = WEAVE[k], before = WEAVE[Math.max(0, k - 2)], after = WEAVE[Math.min(WEAVE.length - 1, k + 1)];
  const h = q[0] - p[0], x = (u - p[0]) / h, x2 = x * x, x3 = x2 * x;
  const m0 = ((q[i + 1] - before[i + 1]) / (q[0] - before[0])) * h, m1 = ((after[i + 1] - p[i + 1]) / (after[0] - p[0])) * h;
  return (2 * x3 - 3 * x2 + 1) * p[i + 1] + (x3 - 2 * x2 + x) * m0 + (3 * x2 - 2 * x3) * q[i + 1] + (x3 - x2) * m1;
}
export const boreHalf = (u) => TUNNEL.half + 0.7 * smoothstep(4, 28, u) * (1 - smoothstep(LONG - 28, LONG - 4, u));
export const cavern = (u, d) => (1 - Math.hypot((u - CAVERN.u) / CAVERN.long, d / CAVERN.wide)) * CAVERN.wide;
export const onCrystalPond = (s, d) => Math.hypot((s - TUNNEL.s0 - CRYSTAL_POND.u) / CRYSTAL_POND.long, d / CRYSTAL_POND.wide) < 1;
// how far inside open cave a point is: positive in a passage, negative in the rock
const smax = (a, b, k) => Math.max(a, b) + Math.max(0, k - Math.abs(a - b)) ** 2 / (4 * k);
export function caveRoom(s, d) {
  const u = s - TUNNEL.s0, half = boreHalf(u), k = 0.2 + 1.4 * smoothstep(8, 30, u) * (1 - smoothstep(LONG - 30, LONG - 8, u));
  let v = -9;
  for (let i = 0; i < 3; i++) v = smax(v, half - Math.abs(d - boreAt(i, u)), k);
  return smax(v, cavern(u, d), k);
}
// the same, with the crystal spire as something to carve round
export const caveSolid = (s, d) => Math.min(caveRoom(s, d), Math.hypot(s - TUNNEL.s0 - SPIRE.u, d - SPIRE.d) - SPIRE.r);
// height of the roof over a point of open cave: an arch springing from the walls, lofty in the cavern
export function caveRoof(s, d, room = caveRoom(s, d)) {
  const u = s - TUNNEL.s0, mouth = 1 - smoothstep(0, 14, u) * (1 - smoothstep(LONG - 14, LONG, u));
  const spring = lerp(1.7, 2.4, mouth), top = lerp(TUNNEL.height, CAVERN.height, smoothstep(-1, 8, cavern(u, d)));
  const x = clamp(room / 2.5, 0, 1);
  return spring + (top - spring) * Math.sqrt(1 - (1 - x) * (1 - x));
}
// the nearest way through at (s, d)
export function nearestBore(s, d) {
  const u = s - TUNNEL.s0;
  let best = boreAt(0, u);
  for (let i = 1; i < 3; i++) { const c = boreAt(i, u); if (Math.abs(c - d) < Math.abs(best - d)) best = c; }
  if (Math.hypot(u - SPIRE.u, best - SPIRE.d) < SPIRE.r + 1.2) best = SPIRE.d + (d < SPIRE.d ? -1 : 1) * (SPIRE.r + 1.8);
  return best;
}
// a way to push a point back into the open: [along, across], unit length, pointing away from rock
export function caveInward(s, d, field = caveSolid) {
  const e = 0.15, gs = field(s + e, d) - field(s - e, d), gd = field(s, d + e) - field(s, d - e), len = Math.hypot(gs, gd);
  if (len > 0.06) return [gs / len, gd / len];
  return [0, Math.sign(nearestBore(s, d) - d) || 1];       // dead centre of a divider: either way will do
}
export const STREAM = { type: 'stream', s0: 661.5, s1: 668.5, depth: 3.2 };
export const CLIFF = { s: 1110, h: 24 };
// past the lip the walls fall away: 1 where the view is wide open
export const vista = (s) => smoothstep(1082, 1114, s) * (1 - smoothstep(1166, 1212, s));
export const POND = [1192, 1290];
// the waterfall cascading down the wall into the frozen lake (side is the sign of d)
export const FALLS = { side: 1, s0: 1248, s1: 1266 };
// the wall behind the falls steps back in three ledges: heights above the lake, and offset from the floor edge
export const FALL_LEDGES = [4.6, 10.2, 16.2];
export const fallsOff = (h) => 0.7 + FALL_LEDGES.reduce((o, y) => o + 2.1 * smoothstep(y - 1, y, h), 0) + Math.max(0, h) * 0.05;
// the icy road crossing the canyon between two tunnels
export const ROAD = { s: 1364, half: 7.5, RETRY: 1364 - 70 };     // RETRY: where a rider hit by traffic starts again
export const CHECKPOINTS = [200, 402, 575, 795, 962, 1306, 1432, 1668, 1965, 2065];

export function halfWidth(s) {
  if (s <= HALF[0][0]) return HALF[0][1];
  for (let i = 1; i < HALF.length; i++) if (s < HALF[i][0]) {
    const [a, wa] = HALF[i - 1], [b, wb] = HALF[i];
    return wa + (wb - wa) * smoothstep(a, b, s);
  }
  return HALF[HALF.length - 1][1];
}

// how much of a canyon there is at s: open at the start and at the finish arena
export const openness = (s, L) => smoothstep(-55, 55, s) * (1 - smoothstep(L - 85, L - 15, s));

const PITCH = [[0, 13], [330, 15], [450, 13], [580, 12], [640, 14], [720, 13], [1060, 10], [1111, 36], [1176, 18], [1192, 3], [1286, 3], [1308, 14], [1346, 4], [1378, 14], [1420, 13]];
export function pitch(s) {
  let v = PITCH[0][1];
  for (const [at, deg] of PITCH) v += (deg - v) * smoothstep(at - 6, at + 14, s);
  return v;
}

// the canyon snakes, but runs dead straight into the stream, the cliff and across the pond
const STRAIGHT = [[625, 695], [1070, 1175], [1190, 1292], [1332, 1394]];
export function heading(s) {
  let w = s;
  for (const [a, b] of STRAIGHT) w -= Math.max(0, Math.min(s, b) - a);
  return 0.36 * Math.sin(w / 52 + 0.6) + 0.17 * Math.sin(w / 29 + 2.1) - 0.2;
}

// kickers: three snow-covered log piles, the run-up lip over the stream, and the finale
export function kickers(L) {
  return [
    { type: 'kicker', size: 'M', s0: 176, h: 1.7, len: 10, d: 0, w: 4.2, logs: true },
    { type: 'kicker', size: 'M', s0: 596, h: 2.0, len: 11, d: -0.5, w: 4.0, logs: true },
    { type: 'kicker', size: 'M', s0: STREAM.s0 - 2.4, h: 1.5, len: 11, d: 0, w: 9 },
    { type: 'kicker', size: 'L', s0: 996, h: 2.7, len: 14, d: 0, w: 4.8, logs: true },
    { type: 'kicker', size: 'L', s0: 2047, h: 2.4, len: 13, d: 0, w: 4.8, logs: true },
    { type: 'kicker', size: 'L', s0: L - 92, h: 3.2, len: 17, d: 0, w: 8, finale: true },
  ];
}

export const PADS = [[424, 0], [626, 0], [1040, 0], [1505, 0], [1942, 0], [2160, 0]];

// the line a sensible rider takes: weaving through the groves and round the boulders
export function lane(s) {
  for (const [a, b] of GROVES) if (s > a - 4 && s < b) return (halfWidth(s) - 5.6) * Math.sin((s - a) / 15) * smoothstep(a - 4, a + 16, s);
  for (const k of BOULDERS) if (s > k.s - 26 && s < k.s + 2) return k.d > 0.9 ? k.d - k.r - 2.4 : k.d + k.r + 2.4;
  for (const k of kickers(LENGTH)) if (k.logs && s > k.s0 - 28 && s < k.s0) return k.d;
  return 0;
}

// somewhere safe to put a rider back
export function safeRespawn(s) {
  if (s > STREAM.s0 - 14 && s < STREAM.s1 + 4) return STREAM.s1 + 5;
  if (s > CLIFF.s - 8 && s < CLIFF.s + 56) return CLIFF.s + 56;
  // a spill just short of the road starts the run at it again; one on the tarmac is put across
  if (s > ROAD.s - 30 && s < ROAD.s - ROAD.half) return ROAD.RETRY;
  if (s >= ROAD.s - ROAD.half && s < ROAD.s + ROAD.half + 5) return ROAD.s + ROAD.half + 5;
  return s;
}
