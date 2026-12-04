// Trick badges: one for every trick the scoring can name, kept on this device.
import { RIDERS } from '../config.js';
import { GRABS } from '../rider/physics.js';

const KEY = 'pr.badges';
const TWEAKS = ['Tweaked Indy', 'Tail-tweak Melon', 'Laid-out Method', 'Poked Stalefish'];   // as physics names them
const FLIPS = ['Double Front Flip', 'Double Back Flip', 'Front Flip', 'Back Flip'];
const SPINS = [180, 360, 540, 720, 900, 1080];
const GRAB_KEYS = ['J · LB', 'K · RB', 'L · LT', '; · RT'];
const GRAB_MARKS = ['IN', 'ML', 'MT', 'SF'];

const B = (id, name, mark, how) => ({ id, name, mark, how });
export const GROUPS = [
  { name: 'Grabs', hue: 190, list: GRABS.map((g, i) => B(`grab:${g}`, g, GRAB_MARKS[i], `Hold ${GRAB_KEYS[i]} in the air`)) },
  { name: 'Tweaked grabs', hue: 265, list: TWEAKS.map((g, i) => B(`tweak:${g}`, g, GRAB_MARKS[i] + '+', `Grab ${GRABS[i]}, then add Shift or the right stick`)) },
  { name: 'Spins', hue: 45, list: SPINS.map((n) => B(`spin:${n}`, `${n}`, `${n}`, `Steer in the air for a ${n}${n === 1080 ? ' or more' : ''}, and land it`)) },
  { name: 'Flips', hue: 12, list: [
    B('flip:Front Flip', 'Front Flip', 'F', 'Push forward in the air'), B('flip:Back Flip', 'Back Flip', 'B', 'Pull back in the air'),
    B('flip:Double Front Flip', 'Double Front Flip', 'F2', 'Two front flips in one jump'), B('flip:Double Back Flip', 'Double Back Flip', 'B2', 'Two back flips in one jump'),
  ] },
  { name: 'Style', hue: 130, list: [
    B('cork', 'Cork', 'CK', 'A flip with a 360 or more in the same jump'), B('switch', 'Switch', 'SW', 'Spin off a jump while riding backwards'), B('bigair', 'Big Air', 'AIR', 'A long jump with no trick at all'),
    B('rail', 'Boardslide', 'RL', 'Land along a rail'), B('longrail', 'Long Boardslide', 'RL+', 'Slide more than 10 m of rail'),
    B('nose', 'Nose Press', 'NO', 'Hold forward while riding'), B('tail', 'Tail Press', 'TA', 'Hold back while steering hard'),
  ] },
  { name: 'Signature tricks', hue: 325, list: RIDERS.map((r) => B(`sig:${r.id}`, r.signature, r.name.slice(0, 2).toUpperCase(), `As ${r.name}: full boost, big jump, hold J+K · LB+RB`)) },
];
export const ALL = GROUPS.flatMap((g) => g.list);

// which badges a scored trick name earns, e.g. "Switch Cork Back Flip 720 Tweaked Indy"
export function badgesFor(name) {
  const sig = RIDERS.find((r) => r.signature === name);
  if (sig) return [`sig:${sig.id}`];
  const single = { 'Big Air': 'bigair', 'Nose Press': 'nose', 'Tail Press': 'tail', Boardslide: 'rail', 'Long Boardslide': 'longrail' }[name];
  if (single) return [single];
  const out = [];
  let rest = ` ${name} `;
  const take = (word) => { if (!rest.includes(` ${word} `)) return false; rest = rest.replace(` ${word} `, ' '); return true; };
  if (take('Switch')) out.push('switch');
  if (take('Cork')) out.push('cork');
  for (const f of FLIPS) if (take(f)) out.push(`flip:${f}`);
  const spin = rest.match(/ (\d{3,4}) /);
  if (spin) { const n = Math.min(1080, +spin[1]); if (SPINS.includes(n)) out.push(`spin:${n}`); }
  const tweak = TWEAKS.find((t) => take(t));
  if (tweak) out.push(`tweak:${tweak}`);
  else { const g = GRABS.find((x) => take(x)); if (g) out.push(`grab:${g}`); }
  return out;
}

export class Badges {
  constructor(storage = localStorage) {
    this.storage = storage; this.got = {};
    try { this.got = JSON.parse(storage.getItem(KEY) || '{}') || {}; } catch {}
  }
  get count() { return ALL.filter((b) => this.got[b.id]).length; }

  // count a landed trick; returns the badges it unlocked for the first time
  record(name) {
    const fresh = [];
    const ids = badgesFor(name);
    for (const id of ids) {
      if (!this.got[id]) fresh.push(ALL.find((b) => b.id === id));
      this.got[id] = (this.got[id] || 0) + 1;
    }
    if (ids.length) try { this.storage.setItem(KEY, JSON.stringify(this.got)); } catch {}
    return fresh;
  }

  render(box) {
    box.innerHTML = GROUPS.map((g) => `<h3>${g.name} <span class="muted">${g.list.filter((b) => this.got[b.id]).length}/${g.list.length}</span></h3><div class="badges">${g.list.map((b) => {
      const n = this.got[b.id] || 0;
      return `<div class="badge ${n ? 'got' : ''}" style="--hue:${g.hue}"><i>${b.mark}</i><b>${b.name}</b><small>${n ? `Landed ×${n}` : b.how}</small></div>`;
    }).join('')}</div>`).join('');
  }
}
