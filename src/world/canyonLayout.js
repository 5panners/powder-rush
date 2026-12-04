// The hand-built canyon course: widths, pitches and hazards by distance down the run.
// `half` is half the floor width, so the canyon floor is 5 to 20 m wide.
import { smoothstep } from '../util/math.js';

const HALF = [[-200, 10], [20, 10], [90, 8], [128, 5.5], [165, 6], [200, 10], [330, 10], [365, 3], [420, 2.5], [458, 9.5], [550, 9.5], [595, 6], [640, 5.5], [700, 5], [755, 3.5], [800, 4.5], [832, 10], [945, 10], [975, 7], [1000, 6.5], [1042, 4], [1095, 4.5], [1112, 6.5], [1142, 18], [1184, 16], [1214, 21], [1270, 21], [1302, 9], [1326, 9], [1346, 16], [1382, 16], [1404, 9], [1420, 9], [1500, 9], [1540, 8.5], [1665, 8.3], [1805, 8.3], [1840, 9.5], [1920, 10], [1995, 10], [2030, 9], [2045, 9], [2095, 12], [2145, 16]];

// length of the run, and where the part added beyond the first 1650 m course begins
export const LENGTH = 2145;
export const ADDED = 1590;

export const GROVES = [[214, 326], [838, 938], [1590, 1645], [1930, 1990]];
export const BOULDERS = [{ s: 478, d: 1.2, r: 3.0 }, { s: 506, d: -4.6, r: 2.6 }, { s: 534, d: 0.6, r: 3.2 }, { s: 1448, d: -2.6, r: 2.6 }, { s: 1478, d: 2.8, r: 2.3 }, { s: 1842, d: -2.8, r: 2.5 }, { s: 1870, d: 2.6, r: 2.6 }];
// the triple tunnel: three bores side by side under one great plug of rock. `half` is half a bore's width
export const TUNNEL = { s0: 1700, s1: 1775, bores: [-5.8, 0, 5.8], half: 2.5, height: 4.4 };
export const nearestBore = (d) => TUNNEL.bores.reduce((a, b) => (Math.abs(b - d) < Math.abs(a - d) ? b : a));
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
export const CHECKPOINTS = [200, 402, 575, 795, 962, 1306, 1432, 1668, 1815, 1915];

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
const STRAIGHT = [[625, 695], [1070, 1175], [1190, 1292], [1332, 1394], [1662, 1808]];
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
    { type: 'kicker', size: 'L', s0: 1897, h: 2.4, len: 13, d: 0, w: 4.8, logs: true },
    { type: 'kicker', size: 'L', s0: L - 92, h: 3.2, len: 17, d: 0, w: 8, finale: true },
  ];
}

export const PADS = [[424, 0], [626, 0], [1040, 0], [1505, 0], [1792, 0], [2010, 0]];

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
