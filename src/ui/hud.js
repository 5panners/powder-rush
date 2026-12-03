// In-race HUD: position, timer, splits, boost meter, combo, speed, trick popups, rival name tags, progress bar.
import * as THREE from 'three';
import { fmtTime, ordinal } from '../util/math.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor(app) {
    this.app = app; this.el = $('hud'); this.tags = new Map(); this.units = 'kmh'; this.minimal = false;
    this.v = new THREE.Vector3();
  }
  show(v) { this.el.classList.toggle('hidden', !v); if (!v) { $('countdown').textContent = ''; $('finishBanner').classList.add('hidden'); } }

  countdown(text) {
    const c = $('countdown'); c.textContent = text; c.classList.remove('pop'); void c.offsetWidth; c.classList.add('pop');
    clearTimeout(this.cdT); this.cdT = setTimeout(() => (c.textContent = ''), text === 'GO!' ? 900 : 1100);
  }
  popup(title, sub) {
    const box = $('popups'); const d = document.createElement('div'); d.className = 'popup';
    d.innerHTML = `<b></b><span></span>`; d.querySelector('b').textContent = title; d.querySelector('span').textContent = sub;
    box.prepend(d); setTimeout(() => d.remove(), 2200);
    while (box.children.length > 4) box.lastChild.remove();
  }
  flash(text, bad) {
    const f = $('flash'); f.textContent = text; f.className = bad ? 'bad' : ''; void f.offsetWidth; f.classList.add('show');
    clearTimeout(this.flT); this.flT = setTimeout(() => f.classList.remove('show'), 900);
  }
  feed(text) {
    const box = $('feed'); const d = document.createElement('div'); d.textContent = text; box.appendChild(d);
    setTimeout(() => d.remove(), 4000); while (box.children.length > 5) box.firstChild.remove();
  }
  split(i, n, t, best, miss) {
    const el = $('split');
    let txt = `CP ${i}/${n}  ${fmtTime(t)}`, cls = '';
    if (best != null) { const d = t - best; txt += `  ${d < 0 ? '−' : '+'}${Math.abs(d).toFixed(2)}`; cls = d < 0 ? 'good' : 'bad'; }
    if (miss) { txt += '  missed gate +3s'; cls = 'bad'; }
    el.textContent = txt; el.className = 'show ' + cls;
    clearTimeout(this.spT); this.spT = setTimeout(() => (el.className = ''), 3000);
  }
  finishBanner(r, race) {
    const b = $('finishBanner');
    b.querySelector('.big').textContent = race.mode === 'trick' ? `${r.st.score.toLocaleString()} pts` : race.riders.length > 1 ? ordinal(r.place) : 'FINISH';
    b.querySelector('.small').textContent = race.mode === 'trick' ? `Time ${fmtTime(r.finishTime)}` : `Time ${fmtTime(r.finishTime)}${r.penalty ? `  (incl. ${r.penalty}s penalty)` : ''}`;
    b.classList.remove('hidden');
  }

  removeTag(id) { const t = this.tags.get(id); if (t) { t.remove(); this.tags.delete(id); } }

  update(race, camera) {
    const L = race.local; if (!L) return;
    const st = L.st, app = this.app;
    this.el.classList.toggle('minimal', this.minimal);
    const stand = race.standings();
    const pos = stand.indexOf(L) + 1;
    $('pos').innerHTML = race.mode === 'free' ? 'FREE RIDE' : race.mode === 'timetrial' ? 'TIME TRIAL' : `${pos}<small>${ordinal(pos).replace(/\d+/, '')} / ${race.riders.length}</small>`;
    const rt = race.raceTime;
    $('timer').textContent = race.mode === 'free' ? '' : fmtTime(L.finished ? L.finishTime : Math.max(0, rt) + L.penalty);
    $('score').textContent = `${st.score.toLocaleString()} pts`;
    const sp = st.speed * (this.units === 'mph' ? 2.237 : 3.6);
    $('speed').innerHTML = `${Math.round(sp)}<small>${this.units === 'mph' ? 'mph' : 'km/h'}</small>`;
    const bf = $('boostFill'); bf.style.width = `${st.superT > 0 ? 100 : st.boost}%`; bf.parentElement.classList.toggle('full', st.boost >= 99.5 || st.superT > 0); bf.parentElement.classList.toggle('active', st.boosting);
    $('combo').textContent = st.combo > 0 ? `x${st.combo}` : '';
    $('comboList').textContent = st.combo > 0 ? st.comboList.slice(-3).join(' + ') : '';
    // progress bar with rival dots
    const bar = $('progress'); const Ltrack = race.track.L;
    if (!this.dots || this.dots.size !== race.riders.length) {
      bar.querySelectorAll('.dot').forEach((d) => d.remove()); this.dots = new Map();
      for (const r of race.riders) { const d = document.createElement('div'); d.className = 'dot' + (r.isLocal ? ' me' : ''); d.style.background = '#' + r.color.getHexString(); bar.appendChild(d); this.dots.set(r.id, d); }
    }
    for (const r of race.riders) { const d = this.dots.get(r.id); if (d) d.style.left = `${Math.max(0, Math.min(1, r.st.s / Ltrack)) * 100}%`; }
    // name tags
    const w = innerWidth, h = innerHeight;
    for (const r of race.riders) {
      if (r.isLocal) continue;
      let tag = this.tags.get(r.id);
      if (!tag) { tag = document.createElement('div'); tag.className = 'tag'; tag.innerHTML = '<span class="n"></span><span class="m"></span>'; tag.querySelector('.n').textContent = r.name + (r.isBot ? ' (bot)' : ''); tag.style.borderColor = '#' + r.color.getHexString(); $('tags').appendChild(tag); this.tags.set(r.id, tag); }
      this.v.set(r.st.x, r.st.y + 2.2, r.st.z).project(camera);
      const dist = Math.hypot(r.st.x - st.x, r.st.y - st.y, r.st.z - st.z);
      const vis = this.v.z < 1 && dist < 160 && Math.abs(this.v.x) < 1.1 && Math.abs(this.v.y) < 1.1;
      tag.style.display = vis ? 'block' : 'none';
      if (vis) { tag.style.transform = `translate(${(this.v.x * 0.5 + 0.5) * w}px, ${(-this.v.y * 0.5 + 0.5) * h}px) translate(-50%, -100%)`; tag.querySelector('.m').textContent = `${Math.round(dist)} m`; tag.style.opacity = dist > 100 ? 0.5 : 1; }
    }
    // wrong-way / off-line warning
    const W = race.track.widthAt(st.s);
    $('warn').textContent = Math.abs(st.d) > W + 6 && race.mode !== 'free' ? '◀ back to the course ▶' : '';
    $('netInfo').textContent = race.role === 'offline' ? '' : `${race.role === 'host' ? 'Hosting' : 'Client'} · ${app.net?.rtt ?? '–'} ms${app.net?.stats.relayed ? ' · relay' : ''}`;
  }
}
