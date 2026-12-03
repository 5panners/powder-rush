// Game data: riders, boards, tracks, time-of-day presets and physics constants.

export const RIDERS = [
  { id: 'kaia', name: 'Kaia', style: 'Freestyle all-rounder', signature: 'Northern Lights 1080',
    colors: { jacket: 0x2bb3a6, pants: 0x1d2a44, helmet: 0xf4f1ea, accent: 0xffc93c, skin: 0xd9a27e },
    stats: { speed: 1.0, turn: 1.0, air: 1.0, accel: 1.0, grip: 1.0, boost: 1.0 } },
  { id: 'brun', name: 'Brun', style: 'Big-mountain powder rider', signature: 'Avalanche Method',
    colors: { jacket: 0xd9482b, pants: 0x3a3a3a, helmet: 0x222222, accent: 0xf2e9d8, skin: 0xe0b08f },
    stats: { speed: 1.06, turn: 0.93, air: 0.98, accel: 0.98, grip: 1.02, boost: 1.0 } },
  { id: 'mika', name: 'Mika', style: 'Small, fast technical rider', signature: 'Pinball Rodeo',
    colors: { jacket: 0xf2c230, pants: 0x2d5fa8, helmet: 0x2d5fa8, accent: 0xffffff, skin: 0xc68a63 },
    stats: { speed: 0.95, turn: 1.08, air: 1.02, accel: 1.03, grip: 1.0, boost: 1.0 } },
  { id: 'sol', name: 'Sol', style: 'Park-rat show-off', signature: 'Solar Flare Flip',
    colors: { jacket: 0xff7a1a, pants: 0x6b4ea0, helmet: 0xff7a1a, accent: 0x111111, skin: 0x8d5a3b },
    stats: { speed: 0.98, turn: 1.0, air: 1.08, accel: 1.0, grip: 0.97, boost: 1.0 } },
  { id: 'rhea', name: 'Rhea', style: 'Ex-racer', signature: 'Gatebreaker Carve',
    colors: { jacket: 0xe8e8ee, pants: 0xb3202a, helmet: 0xb3202a, accent: 0x1a1a1a, skin: 0xf0c7a8 },
    stats: { speed: 1.02, turn: 1.0, air: 0.96, accel: 1.08, grip: 1.03, boost: 0.98 } },
  { id: 'tomo', name: 'Tomo', style: 'Chilled backcountry guide', signature: 'Lantern Spin',
    colors: { jacket: 0x5d7a3a, pants: 0x6e5a40, helmet: 0xd8cbb0, accent: 0xe05a2b, skin: 0xd6a47c },
    stats: { speed: 1.0, turn: 1.0, air: 0.98, accel: 1.0, grip: 1.08, boost: 1.0 } },
  { id: 'vex', name: 'Vex', style: 'Night-rider, neon gear', signature: 'Neon Wraith',
    colors: { jacket: 0x1b1b2a, pants: 0x1b1b2a, helmet: 0x1b1b2a, accent: 0x39ff9e, skin: 0xb98266, neon: true },
    stats: { speed: 1.0, turn: 0.98, air: 1.0, accel: 0.98, grip: 0.98, boost: 1.1 } },
  { id: 'oskar', name: 'Oskar', style: 'Retro 80s veteran', signature: 'Moonwalk Grind',
    colors: { jacket: 0xe0368c, pants: 0x2fb5e8, helmet: 0xffffff, accent: 0xfff04d, skin: 0xe8b996 },
    stats: { speed: 0.99, turn: 1.02, air: 1.0, accel: 1.0, grip: 1.0, boost: 1.0, rail: 1.2 } },
];

export const BOARDS = [
  { id: 'allmtn', name: 'All-Mountain', speed: 3, turn: 3, air: 3, color: 0x2a6fdb, graphic: 'stripe' },
  { id: 'race', name: 'Race Carver', speed: 4, turn: 2, air: 2, color: 0xd8262f, graphic: 'arrow' },
  { id: 'park', name: 'Park Twin', speed: 2, turn: 3, air: 4, color: 0x18a558, graphic: 'dots' },
  { id: 'powder', name: 'Powder Swallowtail', speed: 3, turn: 2, air: 3, color: 0xf0a500, graphic: 'wave', powder: true },
  { id: 'jib', name: 'Jib Stick', speed: 2, turn: 4, air: 3, color: 0x8a3ffc, graphic: 'check' },
  { id: 'glow', name: 'Prototype Glow', speed: 3, turn: 3, air: 3, color: 0x0d0d14, graphic: 'glow', glow: true },
];

// Each stat point is worth 3% (stats never differ by more than 10%).
export function boardMods(b) {
  return { speed: 1 + (b.speed - 3) * 0.03, turn: 1 + (b.turn - 3) * 0.03, air: 1 + (b.air - 3) * 0.03, powder: b.powder ? 1 : 0 };
}

export const TRACKS = [
  { id: 'glacier', name: 'Glacier Gate', seed: 1101, length: 2300, width: 32, slope: 15, curvy: 0.55, trees: 0.45, rocks: 1.4, tod: 'bluebird',
    desc: 'High alpine glacier, wide and fast. Beginner-friendly.', features: 1.0 },
  { id: 'larch', name: 'Larchwood Run', seed: 2207, length: 2500, width: 26, slope: 14, curvy: 0.8, trees: 1.5, rocks: 0.6, tod: 'golden',
    desc: 'Forested mid-mountain with tight berms and tree lines.', features: 1.1 },
  { id: 'spine', name: 'Spine Ridge', seed: 3319, length: 2700, width: 22, slope: 18, curvy: 0.95, trees: 0.35, rocks: 2.0, tod: 'alpenglow',
    desc: 'Narrow, steep ridge. Expert.', features: 1.25 },
  { id: 'aurora', name: 'Aurora Bowl', seed: 4421, length: 2200, width: 36, slope: 13, curvy: 0.6, trees: 0.8, rocks: 1.0, tod: 'night',
    desc: 'Night-first bowl run with lit kickers under the aurora.', features: 1.3 },
  { id: 'station', name: 'Station Rush', seed: 5531, length: 2400, width: 30, slope: 14, curvy: 0.7, trees: 1.0, rocks: 0.8, tod: 'dawn',
    desc: 'Resort run under the gondola into the village square.', features: 1.15 },
];

export const TOD_PRESETS = [
  { id: 'dawn', name: 'Blue Dawn', hour: 6.6 },
  { id: 'bluebird', name: 'Bluebird', hour: 11.0 },
  { id: 'golden', name: 'Golden Hour', hour: 17.3 },
  { id: 'alpenglow', name: 'Alpenglow', hour: 18.6 },
  { id: 'night', name: 'Aurora Night', hour: 23.0 },
  { id: 'cycle', name: 'Live cycle (20 min day)', hour: 9.0, cycle: true },
];

export const WEATHER = [
  { id: 'clear', name: 'Clear', snow: 0, fog: 1, cloud: 0.25 },
  { id: 'light', name: 'Light snow', snow: 0.35, fog: 1.6, cloud: 0.55 },
  { id: 'heavy', name: 'Heavy snow', snow: 1, fog: 3.2, cloud: 0.85 },
  { id: 'storm', name: 'Storm', snow: 1.4, fog: 7, cloud: 1 },
];

export const PHYS = {
  g: 9.81,
  drag: 0.005,           // per-mass quadratic drag: ~75 km/h on a 15 degree pitch, ~97 tucked on 20 degrees
  mu: 0.04,              // groomed snow friction
  boostRef: 27,          // m/s used to cap boost speed
  boostCap: 1.25, superCap: 1.38,
  boostDrain: 25,        // units / s
  maxSpeed: 46,          // validation cap, m/s
  respawnTime: 1.2,
};

export const MAX_PLAYERS = 8;
export const BOT_NAMES = ['Kaia', 'Brun', 'Mika', 'Sol', 'Rhea', 'Tomo', 'Vex', 'Oskar'];
