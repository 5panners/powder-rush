// A race on one track: riders, fixed-step simulation, checkpoints, finish, results, and the network roles.
// Roles: 'offline' (practice / time trial / free ride), 'host' (simulates bots, owns race state, validates
// clients, broadcasts snapshots) and 'client' (simulates only its own rider, renders the rest from snapshots).
import { pickCelebration, finishMood } from '../rider/pose.js';
import * as THREE from 'three';
import { RIDERS, BOARDS, PHYS, boardMods } from '../config.js';
import { createRider, stepRider, respawn } from '../rider/physics.js';
import { RiderModel } from '../rider/model.js';
import { Bot } from '../rider/bot.js';
import { VEHICLES, vehicleD } from '../world/traffic.js';
import { clamp, lerp, wrapAngle, mulberry32 } from '../util/math.js';

const DT = 1 / 120;
const opts_autopilot = (race) => !!race.opts.autopilot;
const MODES = ['ground', 'air', 'rail', 'crash'];
const SNAP_HZ = 20, STATE_HZ = 30, INTERP_MS = 110;

export function makeStats(riderId, boardId) {
  const r = RIDERS.find((x) => x.id === riderId) || RIDERS[0];
  const b = BOARDS.find((x) => x.id === boardId) || BOARDS[0];
  const m = boardMods(b);
  return { ...r.stats, speed: r.stats.speed * m.speed, turn: r.stats.turn * m.turn, air: r.stats.air * m.air, powder: m.powder, signature: r.signature, rail: r.stats.rail || 1 };
}

function pack(st) {
  const r2 = (v) => Math.round(v * 100) / 100, r3 = (v) => Math.round(v * 1000) / 1000;
  const flags = (st.boosting ? 1 : 0) | (st.switch ? 2 : 0) | (st.tuck ? 4 : 0) | (st.superT > 0 ? 8 : 0) | (st.respawned ? 16 : 0)
    | (st.tweaking ? 32 : 0) | (st.sigPose ? 64 : 0) | (st.press > 0 ? 128 : 0) | (st.press < 0 ? 256 : 0) | (st.finished ? 512 : 0) | (st.carve > 0.5 ? 1024 : 0);
  return [r2(st.x), r2(st.y), r2(st.z), r2(st.vx), r2(st.vy), r2(st.vz), r3(st.yaw), r3(st.pitch), r3(st.roll), r2(st.edge), r2(st.crouch),
    MODES.indexOf(st.mode), st.grab, flags, r2(st.s), r2(st.d), st.score | 0, Math.round(st.boost), r2(st.spinVel || 0), r2(st.nx), r2(st.ny), r2(st.nz)];
}
function unpackInto(st, a) {
  st.x = a[0]; st.y = a[1]; st.z = a[2]; st.vx = a[3]; st.vy = a[4]; st.vz = a[5]; st.yaw = a[6]; st.pitch = a[7]; st.roll = a[8]; st.edge = a[9]; st.crouch = a[10];
  st.mode = MODES[a[11]] || 'ground'; st.grab = a[12]; st.boosting = !!(a[13] & 1); st.switch = !!(a[13] & 2); st.tuck = !!(a[13] & 4); st.superT = a[13] & 8 ? 1 : 0;
  st.tweaking = !!(a[13] & 32); st.sigPose = !!(a[13] & 64); st.press = a[13] & 128 ? 1 : a[13] & 256 ? -1 : 0; st.finished = !!(a[13] & 512); st.carve = a[13] & 1024 ? 1 : 0;
  st.s = a[14]; st.d = a[15]; st.score = a[16]; st.boost = a[17]; st.spinVel = a[18]; st.nx = a[19]; st.ny = a[20]; st.nz = a[21];
  st.speed = Math.hypot(st.vx, st.vy, st.vz);
}

export class Race {
  constructor(app, opts) {
    this.app = app; this.opts = opts;
    this.world = app.world; this.track = this.world.track;
    this.mode = opts.mode; this.role = opts.role; this.net = opts.net;
    this.localId = opts.localId;
    this.startAt = opts.startAt;        // ms, in this machine's clock
    this.riders = []; this.byId = new Map();
    this.acc = 0; this.phase = 'grid'; this.finishCount = 0; this.firstFinishT = null; this.resultsSent = false;
    this.events = []; this.sendT = 0; this.snapT = 0; this.time = 0;
    this.group = new THREE.Group(); app.scene.add(this.group);
    const rand = mulberry32(opts.seed || 7);
    opts.entrants.forEach((e, i) => this.addRider(e, i, rand));
    this.local = this.byId.get(this.localId);
    this.pb = this.loadPB();
    this.splits = [];
    this.ghost = null; this.ghostRec = [];
    if (this.mode === 'timetrial') this.setupGhost();
  }

  addRider(e, i, rand) {
    const t = this.track;
    const row = Math.floor(i / 4), col = i % 4;
    const s = -8 - row * 5, d = (col - 1.5) * 4.2 + (row % 2) * 1.2;
    const riderDef = RIDERS.find((r) => r.id === e.rider) || RIDERS[i % RIDERS.length];
    const boardDef = BOARDS.find((b) => b.id === e.board) || BOARDS[0];
    const stats = makeStats(riderDef.id, boardDef.id);
    const st = createRider(this.world, s, d, stats);
    const simulated = e.id === this.localId || (e.bot && this.role !== 'client');
    const model = new RiderModel(riderDef, boardDef);
    this.group.add(model.root);
    const ent = {
      id: e.id, name: e.name || riderDef.name, def: riderDef, board: boardDef, st, model, simulated, isLocal: e.id === this.localId, isBot: !!e.bot,
      bot: (e.bot && this.role !== 'client') || (e.id === this.localId && opts_autopilot(this)) ? new Bot(Math.abs(e.id) * 31 + 7, e.id === this.localId ? 0.95 : 0.62 + rand() * 0.33) : null,
      color: new THREE.Color(riderDef.colors.accent === 0xffffff ? riderDef.colors.jacket : riderDef.colors.accent),
      buf: [], cp: 0, penalty: 0, finished: false, finishTime: null, place: 0, dnf: false, lastValid: null, warnings: 0, gridIndex: i,
    };
    this.riders.push(ent); this.byId.set(e.id, ent);
    return ent;
  }

  remove(id) {
    const e = this.byId.get(id); if (!e) return;
    this.group.remove(e.model.root); this.byId.delete(id); this.riders = this.riders.filter((r) => r !== e);
    this.app.hud.removeTag(id);
  }

  get raceTime() { return (this.app.now() - this.startAt) / 1000; }

  // ---------------- main update ----------------
  update(dt, inp) {
    this.time += dt;
    const rt = this.raceTime;
    // phase
    if (this.phase === 'grid' && rt >= -3) this.phase = 'countdown';
    if (this.phase === 'countdown') {
      const n = Math.ceil(-rt);
      if (n !== this.lastCount && n > 0 && n <= 3) { this.lastCount = n; this.app.audio.event({ type: 'count' }); this.app.props.setStartLights(4 - n, false); this.app.hud.countdown(String(n)); }
      if (rt >= 0) {
        this.phase = 'race'; this.app.props.setStartLights(3, true); this.app.audio.event({ type: 'count', go: true }); this.app.hud.countdown('GO!');
        this.app.audio.say('Go! Go! Go!', true);
        for (const r of this.riders) if (r.simulated) { r.st.frozen = false; r.st.vx = Math.sin(r.st.yaw) * 6; r.st.vz = Math.cos(r.st.yaw) * 6; }
      }
    }
    // start boost: a well-timed push on "Go"
    if (this.phase === 'race' && !this.pushChecked && this.local) {
      this.pushChecked = true;
      if (this.local.st.jumpHeld === false && this.local.chargedAtGo) { const s = this.local.st; s.vx += Math.sin(s.yaw) * 4; s.vz += Math.cos(s.yaw) * 4; this.app.hud.popup('Perfect start!', '+speed'); }
    }
    if (this.phase === 'countdown' && this.local) this.local.chargedAtGo = inp.jump && rt > -0.5;

    // simulate local + bots (host/offline)
    this.acc += Math.min(dt, 0.1);
    const others = this.riders.map((r) => r.st);
    while (this.acc >= DT) {
      this.acc -= DT;
      this.world.time = rt - this.acc;     // the clock the road traffic runs on
      for (const r of this.riders) {
        if (!r.simulated) continue;
        const input = r.isLocal && !r.bot ? inp : r.bot ? r.bot.think(r.st, this.world, DT) : null;
        if (!input) continue;
        this.world.others = others.filter((o) => o !== r.st);
        r.st.finished = r.finished && this.mode !== 'free';
        stepRider(r.st, input, this.world, DT);
      }
    }
    // horns while you come down on the road and cross it: one vehicle at a time, picked at random from
    // those out of the tunnels, never two together
    const road = this.track.road, me = this.local?.st;
    if (road && me && this.phase === 'race' && me.mode !== 'crash' && me.s > road.s - 55 && me.s < road.s + road.half && rt >= (this.hornFree || 0)) {
      const out = VEHICLES.filter((v) => Math.abs(vehicleD(v, rt)) < this.track.widthAt(road.s));
      if (out.length) {
        const v = out[Math.floor(Math.random() * out.length)], side = vehicleD(v, rt) - me.d;
        const near = clamp(1 - (road.s - me.s) / 90, 0.7, 1);
        // positive d is on the left of the screen
        this.hornFree = rt + this.app.audio.horn(v.kind, -side / 16, near) + 0.2 + Math.random() * 0.6;
      }
    }
    // remote riders: interpolate
    const renderT = this.app.serverNow() - INTERP_MS;
    for (const r of this.riders) if (!r.simulated) this.interpolate(r, renderT);

    // events from simulated riders
    for (const r of this.riders) {
      const evs = r.st.events; if (!evs.length) continue;
      for (const e of evs) this.onRiderEvent(r, e);
      evs.length = 0;
    }
    // race logic: offline/host own checkpoints and finish for everyone; clients track their own splits only
    if (this.phase === 'race' || this.phase === 'done') {
      for (const r of this.riders) {
        if (this.role === 'client' && !r.isLocal) continue;
        this.progress(r);
      }
      if (this.role !== 'client') this.checkEnd();
    }
    // the finish crowd gets louder as riders come through, and confetti flies when one crosses
    const L = this.track.L;
    if (this.riders.some((r) => r.st.s > L - 130 && r.st.s < L + 60)) this.cheer = Math.max(this.cheer || 0, 0.55);
    for (const r of this.riders) {
      if (r.st.s >= L && r.lastS !== undefined && r.lastS < L) for (const side of [-1, 1]) { const c = this.track.pointSD(L, side * (this.track.widthAt(L) - 1)); this.app.particles.confetti(c.x, this.track.heightAt(c.x, c.z) + 1, c.z, -side * Math.cos(c.th), side * Math.sin(c.th)); }
      r.lastS = r.st.s;
    }
    // models, fx
    for (const r of this.riders) {
      // everyone who finishes a race reacts to where they came, from celebration to despair
      r.st.celebrate = r.finished && this.riders.length > 1 && this.mode !== 'trick' && this.mode !== 'free' ? pickCelebration(r.place, this.riders.length, r.finishTime) : 0;
      r.model.update(r.st, dt);
      // confetti as the board comes off
      if (r.place === 1 && r.model.celT > 0.9 && !r.partied) { r.partied = true; const rx = Math.cos(r.st.yaw), rz = -Math.sin(r.st.yaw); for (const side of [-1, 1]) this.app.particles.confetti(r.st.x + rx * side * 3, r.st.y + 0.5, r.st.z + rz * side * 3, -side * rx, -side * rz); this.cheer = 1; }
      this.app.particles.rider(r.st, dt, r.color);
      this.app.trails.add(r.id, r.st, 0.3, this.track);
    }
    if (this.ghost) this.updateGhost();
    // network
    if (this.net && this.role !== 'offline') this.netTick(dt);
  }

  onRiderEvent(r, e) {
    const app = this.app;
    if (e.type === 'trick' && e.pts >= 300) app.props.screens.announce(`${String(r.name).toUpperCase()}  ${e.name}`);
    if (e.type === 'crash') app.props.screens.announce(`${String(r.name).toUpperCase()}  WIPEOUT!`);
    if (e.type === 'respawn') r.st.respawned = true;
    if (!r.isLocal) {
      if (e.type === 'land' && e.air > 0.6) app.particles.burst(r.st.x, r.st.y, r.st.z, 30, 4, r.st.vx, r.st.vz);
      if (e.type === 'trick' && this.role === 'host') this.net.toAll('r', { k: 'trick', id: r.id, name: e.name, pts: e.pts });
      return;
    }
    app.audio.event(e);
    switch (e.type) {
      case 'trick': if (!this.opts.autopilot) app.earnBadges(e.name); app.hud.popup(e.name, `+${e.pts}${e.mult > 1 ? `  x${e.mult}` : ''}`); if (this.net && this.role === 'client') this.net.toHost('r', { k: 'trick', name: e.name, pts: e.pts }); if (e.pts >= 1200) app.audio.say(['Huge!', 'What a trick!', 'Massive!'][Math.floor(Math.random() * 3)]); break;
      case 'combo': app.hud.popup(`${e.n}-trick combo`, `x${e.mult}`); break;
      case 'land': app.particles.burst(r.st.x, r.st.y, r.st.z, e.stomp ? 55 : 25, e.stomp ? 6 : 4, r.st.vx, r.st.vz); app.input.rumble(Math.min(1, 0.3 + e.impact / 14), 0.4, 160); if (e.stomp) app.hud.flash('STOMPED'); break;
      case 'crash': app.input.rumble(1, 1, 400); app.hud.flash('WIPEOUT', true); app.particles.burst(r.st.x, r.st.y, r.st.z, 60, 6, r.st.vx, r.st.vz); break;
      case 'super': app.hud.flash('SUPER BOOST'); app.input.rumble(0.6, 0.8, 500); this.kick = 1; break;
      case 'perfect': app.hud.flash('PERFECT POP'); break;
      case 'pad': app.input.rumble(0.1, 0.4, 150); app.particles.padBurst(r.st); break;
      case 'pad-full': app.input.rumble(0.4, 0.8, 180); app.particles.padBurst(r.st); break;
      case 'pad-end': app.input.rumble(0.1 + e.charge * 0.3, 0.3 + e.charge * 0.5, 200); app.hud.popup(e.charge >= 1 ? 'Full boost' : 'Boost pad', `+${Math.round(e.charge * PHYS.padBoost * 100)}% speed`); break;
      case 'draft': app.hud.popup('Drafting', '+3 boost'); break;
      case 'carve': if (this.time - (this.carveCalled || -9) > 5) { this.carveCalled = this.time; app.hud.popup('Carving', 'edge locked'); } app.input.rumble(0.05, 0.35, 140); break;
      case 'signature': app.audio.say(r.def.signature + '!', true); break;
      case 'rail-on': app.input.rumble(0.1, 0.5, 120); break;
    }
  }

  progress(r) {
    if (r.finished || this.mode === 'free') { if (this.mode === 'free' && r.isLocal && r.st.s > this.track.L + 120) this.freeRestart(r); return; }
    const cps = this.track.checkpoints, st = r.st;
    while (r.cp < cps.length && st.s >= cps[r.cp]) {
      const W = this.track.widthAt(cps[r.cp]);
      const miss = Math.abs(st.d) > W + 4;
      if (miss) r.penalty += 3;
      const t = this.raceTime + r.penalty;
      if (r.isLocal) {
        const best = this.pb?.splits?.[r.cp];
        this.splits[r.cp] = t;
        this.app.hud.split(r.cp + 1, cps.length, t, best, miss);
        this.app.audio.event({ type: 'checkpoint' });
      }
      if (this.role === 'host') this.net.toAll('r', { k: 'cp', id: r.id, i: r.cp, miss });
      r.cp++;
    }
    if (st.s >= this.track.finishS && this.role !== 'client') {
      if (r.cp < cps.length) { r.penalty += 3 * (cps.length - r.cp); r.cp = cps.length; }
      this.finish(r, this.raceTime + r.penalty);
    }
  }

  finish(r, time) {
    if (r.finished) return;
    r.finished = true; r.finishTime = time; r.place = ++this.finishCount;
    if (this.firstFinishT === null) this.firstFinishT = this.raceTime;
    if (this.mode === 'trick') { const par = this.track.L / 22; if (time < par) { r.st.score += Math.round((par - time) * 100); } }
    if (this.role === 'host') this.net.toAll('r', { k: 'fin', id: r.id, time, place: r.place, score: r.st.score });
    this.onFinish(r);
  }

  onFinish(r) {
    if (r.isLocal) {
      const app = this.app;
      app.audio.event({ type: 'finish' });
      app.hud.finishBanner(r, this);
      const place = this.mode === 'trick' ? null : r.place;
      const mood = place && this.riders.length > 1 ? finishMood(place, this.riders.length) : null;
      app.audio.say({ win: 'Winner! What a run!', podium: 'On the podium! Nice riding!', lost: 'Oh, tough one!' }[mood] || 'Finished!', true);
      this.cheer = 1;
      for (let i = 0; i < 6; i++) setTimeout(() => { const c = this.track.centreAt(this.track.L + 40 + Math.random() * 60, (Math.random() - 0.5) * 50); app.particles.firework(c.x, c.y + 25 + Math.random() * 15, c.z); app.audio.event({ type: 'firework' }); }, 300 + i * 450);
      this.savePB(r);
    }
  }

  checkEnd() {
    if (this.phase === 'done' || this.mode === 'free') return;
    const all = this.riders.every((r) => r.finished || r.dnf);
    // Offline, never pull the results up over a player who is still coming down: the cut-off only runs
    // once they are home (or have plainly given up). Online, others are waiting, so it stays a cut-off.
    const waiting = this.role === 'offline' && this.local && !this.local.finished;
    const since = this.firstFinishT === null ? 0 : this.raceTime - this.firstFinishT;
    const cutoff = since > (waiting ? 240 : this.role === 'offline' ? 30 : 45);
    if (all || cutoff) {
      for (const r of this.riders) if (!r.finished) { r.dnf = true; }
      this.phase = 'done';
      const results = this.results();
      if (this.role === 'host') this.net.toAll('r', { k: 'res', results });
      this.app.showResults(results, this);
    }
  }

  results() {
    const list = this.riders.map((r) => ({ id: r.id, name: r.name, rider: r.def.id, bot: r.isBot, time: r.finishTime, score: r.st.score, place: r.place, dnf: !r.finished }));
    if (this.mode === 'trick') list.sort((a, b) => (a.dnf - b.dnf) || b.score - a.score);
    else list.sort((a, b) => (a.dnf - b.dnf) || (a.time ?? 1e9) - (b.time ?? 1e9));
    list.forEach((r, i) => (r.rank = i + 1));
    return list;
  }

  standings() {
    return [...this.riders].sort((a, b) => {
      if (a.finished && b.finished) return a.place - b.place;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.st.s - a.st.s;
    });
  }

  freeRestart(r) {
    const p = this.track.centreAt(-6, 0); const st = r.st;
    st.x = p.x; st.y = p.y; st.z = p.z; st.vx = st.vz = st.vy = 0; st.yaw = p.th; st.mode = 'ground';
    this.app.trails.last.delete(r.id);
    this.app.hud.popup('Back to the top', 'Free Ride');
  }

  // ---------------- personal bests and ghost ----------------
  // the canyon was lengthened: times and ghosts from the shorter run do not carry over
  pbKey() { return `pr.pb.${this.track.def.id}${this.track.canyon ? '.caves' : ''}`; }
  loadPB() { try { return JSON.parse(localStorage.getItem(this.pbKey()) || 'null'); } catch { return null; } }
  savePB(r) {
    if (this.mode === 'trick' || this.mode === 'free') return;
    const time = r.finishTime;
    if (!this.pb || time < this.pb.time) {
      const pb = { time, splits: this.splits.slice(), rider: r.def.id, board: r.board.id };
      try { localStorage.setItem(this.pbKey(), JSON.stringify(pb)); if (this.ghostRec.length) localStorage.setItem(this.pbKey() + '.ghost', JSON.stringify(this.ghostRec)); } catch {}
      this.app.hud.popup('New personal best!', '');
    }
  }
  setupGhost() {
    try { const g = JSON.parse(localStorage.getItem(this.pbKey() + '.ghost') || 'null'); if (g && g.length > 10 && this.pb) this.ghostData = g; } catch {}
    if (this.ghostData) {
      const def = RIDERS.find((x) => x.id === this.pb.rider) || RIDERS[0];
      this.ghost = new RiderModel(def, BOARDS.find((b) => b.id === this.pb.board) || BOARDS[0]);
      // see-through copies of the materials; the board has an array of two
      const ghostly = (m) => { const g = m.clone(); g.transparent = true; g.opacity = 0.35; g.depthWrite = false; return g; };
      this.ghost.root.traverse((o) => { if (o.material) { o.material = Array.isArray(o.material) ? o.material.map(ghostly) : ghostly(o.material); o.castShadow = false; } });
      this.group.add(this.ghost.root);
      this.ghostSt = createRider(this.world, -8, 0, makeStats(def.id, 'allmtn'));
    }
  }
  updateGhost() {
    const t = this.raceTime, g = this.ghostData;
    if (t < 0) { this.ghost.root.visible = false; return; }
    const i = Math.min(g.length - 2, Math.floor(t * 10)); const f = clamp(t * 10 - i, 0, 1);
    const a = g[i], b = g[i + 1]; if (!a || !b) return;
    const s = this.ghostSt;
    s.x = lerp(a[0], b[0], f); s.y = lerp(a[1], b[1], f); s.z = lerp(a[2], b[2], f); s.yaw = a[3] + wrapAngle(b[3] - a[3]) * f; s.mode = a[4] ? 'air' : 'ground'; s.crouch = 0.3; s.edge = a[5] || 0;
    const n = this.track.normalAt(s.x, s.z); s.nx = n.x; s.ny = n.y; s.nz = n.z;
    this.ghost.root.visible = true; this.ghost.update(s, 1 / 60);
  }
  recordGhost() {
    if (this.mode !== 'timetrial' || !this.local || this.local.finished || this.raceTime < 0) return;
    const i = Math.floor(this.raceTime * 10);
    if (i >= this.ghostRec.length) { const s = this.local.st; this.ghostRec[i] = [+s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2), +s.yaw.toFixed(3), s.mode === 'air' ? 1 : 0, +s.edge.toFixed(2)]; }
  }

  // ---------------- networking ----------------
  netTick(dt) {
    const net = this.net, now = this.app.serverNow();
    if (this.role === 'client' && this.local) {
      this.sendT -= dt;
      if (this.sendT <= 0) { this.sendT = 1 / STATE_HZ; net.toHost('u', { k: 'st', t: now, a: pack(this.local.st) }); this.local.st.respawned = false; }
    }
    if (this.role === 'host') {
      this.snapT -= dt;
      if (this.snapT <= 0) {
        this.snapT = 1 / SNAP_HZ;
        const r = [];
        for (const e of this.riders) {
          if (e.simulated) { r.push([e.id, pack(e.st)]); e.st.respawned = false; }
          else if (e.lastValid) r.push([e.id, e.lastValid.a]);
        }
        net.toAll('u', { k: 'snap', t: now, r });
      }
    }
  }

  onNet(from, ch, m) {
    if (this.role === 'host') {
      if (m.k === 'st') this.hostReceiveState(from, m);
      else if (m.k === 'trick') { this.net.toAll('r', { k: 'trick', id: from, name: String(m.name).slice(0, 40), pts: m.pts | 0 }); this.app.hud.feed(`${this.byId.get(from)?.name || 'Rider'}: ${m.name}`); }
      return;
    }
    // client: messages from the host
    if (m.k === 'snap') {
      for (const [id, a] of m.r) { const e = this.byId.get(id); if (e && !e.isLocal) { e.buf.push({ t: m.t, a }); if (e.buf.length > 30) e.buf.shift(); } }
    } else if (m.k === 'cp') {
      const e = this.byId.get(m.id); if (e && !e.isLocal) e.cp = m.i + 1;
      if (e && e.isLocal && m.miss) this.app.hud.popup('Missed gate', '+3 s');
    } else if (m.k === 'fin') {
      const e = this.byId.get(m.id); if (!e || e.finished) return;
      e.finished = true; e.finishTime = m.time; e.place = m.place; e.st.score = m.score ?? e.st.score;
      this.finishCount = Math.max(this.finishCount, m.place);
      if (this.firstFinishT === null) this.firstFinishT = this.raceTime;
      this.onFinish(e);
      this.app.props.screens.announce(`${String(e.name).toUpperCase()} FINISHES!`);
    } else if (m.k === 'res') {
      if (this.phase !== 'done') { this.phase = 'done'; this.app.showResults(m.results, this); }
    } else if (m.k === 'trick') {
      const e = this.byId.get(m.id); if (e && !e.isLocal) this.app.hud.feed(`${e.name}: ${m.name}`);
    } else if (m.k === 'corr') {
      const s = this.local.st; s.x = m.x; s.y = m.y; s.z = m.z; s.vx = m.vx; s.vy = m.vy; s.vz = m.vz; this.app.trails.last.delete(this.localId);
    }
  }

  // host-side validation: speed cap, plausible displacement, no teleports except respawns onto the track
  hostReceiveState(from, m) {
    const e = this.byId.get(from); if (!e || e.simulated) return;
    const a = m.a; if (!Array.isArray(a) || a.length < 22 || !a.every(Number.isFinite)) return;
    const sp = Math.hypot(a[3], a[4], a[5]);
    let ok = sp <= PHYS.maxSpeed + 4;
    const pv = e.lastValid;
    if (ok && pv) {
      const dtS = Math.max(0.02, (m.t - pv.t) / 1000);
      const dist = Math.hypot(a[0] - pv.a[0], a[1] - pv.a[1], a[2] - pv.a[2]);
      const respawned = a[13] & 16;
      if (respawned) { const sd = this.track.sdAt(a[0], a[2]); ok = Math.abs(sd.d) < this.track.widthAt(sd.s) + 2 && sd.s <= pv.a[14] + 5; }
      else ok = dist <= (PHYS.maxSpeed + 6) * dtS * 1.4 + 2.5;
      // trick score cannot climb faster than ~9000 points per second
      if (a[16] - pv.a[16] > 9000 * dtS + 3000) a[16] = pv.a[16];
    }
    if (!ok) {
      e.warnings++;
      if (pv) this.net.sendTo(from, 'r', { k: 'corr', x: pv.a[0], y: pv.a[1], z: pv.a[2], vx: pv.a[3], vy: pv.a[4], vz: pv.a[5] });
      return;
    }
    e.lastValid = { t: m.t, a };
    e.buf.push({ t: m.t, a }); if (e.buf.length > 30) e.buf.shift();
  }

  interpolate(e, t) {
    const b = e.buf; if (!b.length) return;
    let i = b.length - 1;
    while (i > 0 && b[i - 1].t > t) i--;
    const nb = b[i], pa = b[i - 1];
    if (pa && pa.t <= t && nb.t >= t) {
      const f = (t - pa.t) / Math.max(1, nb.t - pa.t);
      unpackInto(e.st, nb.a);
      const A = pa.a, B = nb.a;
      e.st.x = lerp(A[0], B[0], f); e.st.y = lerp(A[1], B[1], f); e.st.z = lerp(A[2], B[2], f);
      e.st.yaw = A[6] + wrapAngle(B[6] - A[6]) * f; e.st.pitch = lerp(A[7], B[7], f); e.st.roll = lerp(A[8], B[8], f);
      e.st.edge = lerp(A[9], B[9], f); e.st.crouch = lerp(A[10], B[10], f); e.st.s = lerp(A[14], B[14], f);
    } else {
      // extrapolate up to 250 ms from the newest
      const last = b[b.length - 1]; unpackInto(e.st, last.a);
      const ex = clamp((t - last.t) / 1000, 0, 0.25);
      e.st.x += e.st.vx * ex; e.st.z += e.st.vz * ex; e.st.y += e.st.vy * ex;
      if (e.st.mode !== 'air') e.st.y = this.track.heightAt(e.st.x, e.st.z);
    }
    e.st.surface = this.track.surfaceAt(e.st.s, e.st.d);
  }

  // the previous host left: take over bots and race ownership
  becomeHost() {
    if (this.role === 'host') return;
    this.role = 'host';
    for (const e of this.riders) {
      if (e.isBot) { e.simulated = true; e.bot = new Bot(e.id * 31 + 7, 0.8); e.st.frozen = false; e.st.events = []; e.st.stats = makeStats(e.def.id, e.board.id); }
      e.lastValid = e.buf.length ? e.buf[e.buf.length - 1] : null;
    }
    this.app.hud.popup('You are now hosting', 'host migrated');
  }

  dispose() {
    this.app.scene.remove(this.group);
    this.group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    for (const r of this.riders) this.app.hud.removeTag(r.id);
  }
}
