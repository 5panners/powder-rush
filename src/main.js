// Powder Rush: app shell. Renderer and post, world loading, menus, matchmaking flow, race lifecycle, main loop.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { CopyShader } from 'three/addons/shaders/CopyShader.js';
import { RIDERS, BOARDS, TRACKS, TOD_PRESETS, WEATHER, MAX_PLAYERS } from './config.js';
import { Track } from './world/track.js';
import { Terrain, buildPeaks } from './world/terrain.js';
import { SkySystem } from './world/sky.js';
import { Props } from './world/props.js';
import { RiderModel } from './rider/model.js';
import { Trails } from './fx/trails.js';
import { Badges, ALL as ALL_BADGES } from './game/badges.js';
import { Drone } from './world/drone.js';
import { Particles } from './fx/particles.js';
import { SunRaysPass } from './fx/sunrays.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Hud } from './ui/hud.js';
import { ChaseCam, CAM_MODES } from './game/camera.js';
import { Race } from './game/race.js';
import { Net } from './net/net.js';
import { mulberry32, fmtTime, ordinal, makeNoise2D, smoothstep } from './util/math.js';

const $ = (id) => document.getElementById(id);
const QUALITY = {
  ultra: { pr: 2, msaa: 4, shadow: 4096, bloom: true, particles: 1, lod: 1.3 },
  high: { pr: 1.5, pixels: 2.1e6, msaa: 2, shadow: 2048, bloom: true, particles: 1, lod: 1 },
  medium: { pr: 1, msaa: 2, shadow: 1024, bloom: true, particles: 0.6, lod: 0.75 },
  low: { pr: 0.8, msaa: 0, shadow: 0, bloom: false, particles: 0.4, lod: 0.5 },
};
const DEFAULT_PROFILE = { name: 'Rider', rider: 'kaia', board: 'allmtn', quality: 'high', aa: 'auto', res: 'auto', showFps: 1, shadowDist: 60, treeDist: 1, aurora: 1, vol: { master: 0.8, music: 0.45, sfx: 0.9, voice: 0.8, drone: 1 }, beat: 'speed', song: 'original', units: 'kmh', rumble: 1, hud: 'full', cam: 0, steerSens: 1, keyRate: 1, stickDz: 0.14 };

// Scene pass with its own multisampled target, resolved once into the composer's plain buffer, so bloom
// and grading never touch (and re-resolve) a multisampled image.
class MSAARenderPass extends Pass {
  constructor(scene, camera) {
    super();
    this.scene = scene; this.camera = camera; this.needsSwap = false;
    this.rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({ ...CopyShader, uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms), depthTest: false, depthWrite: false }));
  }
  setSamples(n) { if (this.rt.samples !== n) { this.rt.samples = n; this.rt.dispose(); } }
  setSize(w, h) { this.rt.setSize(w, h); }
  render(renderer, writeBuffer, readBuffer) {
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(this.scene, this.camera);
    this.quad.material.uniforms.tDiffuse.value = this.rt.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer); this.quad.render(renderer);
  }
}

// Colour grade on the HDR image before tone mapping: cool shadows, warm highlights, a touch more
// saturation, a soft vignette, and fine grain that hides banding in the sky gradients.
const GRADE = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uNight: { value: 0 }, uAspect: { value: 1.6 },
    uSunUV: { value: new THREE.Vector2(0.5, 0.5) }, uSunAmt: { value: 0 }, uSunCol: { value: new THREE.Color(1, 1, 1) }, uSpeed: { value: 0 },
    tRays: { value: null }, uRays: { value: 0 }, uRayCol: { value: new THREE.Color(1, 1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uNight, uAspect, uSunAmt, uSpeed; uniform vec2 uSunUV; uniform vec3 uSunCol; uniform sampler2D tRays; uniform float uRays; uniform vec3 uRayCol; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    float lum(vec3 c){ return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      // sharpen, held within the neighbours' range so edges never ring
      {
        vec2 px = vec2(dFdx(vUv.x), dFdy(vUv.y));
        vec3 n = texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb, s = texture2D(tDiffuse, vUv - vec2(0.0, px.y)).rgb;
        vec3 e = texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb, w = texture2D(tDiffuse, vUv - vec2(px.x, 0.0)).rgb;
        vec3 lo = min(c.rgb, min(min(n, s), min(e, w))), hi = max(c.rgb, max(max(n, s), max(e, w)));
        c.rgb = clamp(c.rgb + (c.rgb * 4.0 - n - s - e - w) * 0.16, lo, hi);
      }
      // speed: edges smear toward the centre with a little colour fringing
      if (uSpeed > 0.01) {
        vec2 dir = vUv - 0.5;
        float e = smoothstep(0.2, 0.75, length(dir * vec2(uAspect, 1.0))) * uSpeed;
        vec3 acc = c.rgb;
        for (int i = 1; i < 7; i++) acc += texture2D(tDiffuse, vUv - dir * float(i) * 0.011 * uSpeed).rgb;
        c.rgb = mix(c.rgb, acc / 7.0, e);
        c.r = mix(c.r, texture2D(tDiffuse, vUv + dir * 0.006 * e).r, 0.6 * e);
        c.b = mix(c.b, texture2D(tDiffuse, vUv - dir * 0.006 * e).b, 0.6 * e);
      }
      // sun shafts: light added where it streams past ridges, trees and riders
      if (uRays > 0.004) {
        float r = texture2D(tRays, vUv).r;
        c.rgb += uRayCol * r * uRays * (1.0 - 0.45 * smoothstep(0.6, 2.5, lum(c.rgb)));
      }
      // sun glare: glow, a soft horizontal streak and ghosts, only while the sun disc is actually visible
      if (uSunAmt > 0.01) {
        float occ = 0.0;
        for (int i = 0; i < 6; i++) { float a = float(i) * 1.047; occ += smoothstep(2.0, 6.0, lum(texture2D(tDiffuse, uSunUV + vec2(cos(a), sin(a) * uAspect) * 0.006).rgb)); }
        occ = occ / 6.0 * uSunAmt;
        vec2 sd = (vUv - uSunUV) * vec2(uAspect, 1.0); float r = length(sd);
        vec3 g = uSunCol * (exp(-r * 5.0) * 0.22 + exp(-r * 22.0) * 0.5 + exp(-abs(sd.y) * 120.0) * exp(-abs(sd.x) * 2.2) * 0.18);
        vec2 axis = vec2(0.5) - uSunUV;
        for (int i = 0; i < 4; i++) {
          float k = float(i) == 0.0 ? 0.6 : float(i) == 1.0 ? 1.25 : float(i) == 2.0 ? 1.7 : 2.3;
          float rad = float(i) == 3.0 ? 0.11 : 0.035 + float(i) * 0.02;
          float d = length((vUv - (uSunUV + axis * k)) * vec2(uAspect, 1.0));
          vec3 tint = float(i) == 1.0 ? vec3(0.5, 0.8, 1.0) : float(i) == 3.0 ? vec3(0.6, 1.0, 0.7) : vec3(1.0, 0.75, 0.5);
          g += uSunCol * tint * smoothstep(rad, rad * 0.55, d) * 0.035;
        }
        c.rgb += g * occ;
      }
      float l = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722));
      float t = l / (1.0 + l);
      c.rgb = mix(vec3(l), c.rgb, 1.08 + uNight * 0.1);
      c.rgb *= mix(vec3(0.95, 0.99, 1.07), vec3(1.04, 1.0, 0.95), smoothstep(0.15, 0.7, t));
      vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
      c.rgb *= 1.0 - (0.22 + uNight * 0.12) * smoothstep(0.25, 1.05, dot(q, q) * 1.6);
      c.rgb += (h(vUv * 911.0 + fract(uTime) * 37.0) - 0.5) * 0.012 * (0.3 + t);
      gl_FragColor = vec4(c.rgb, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

class App {
  constructor() {
    this.profile = this.loadProfile();
    this.canvas = $('c');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true; this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene = new THREE.Scene();
    // detailed trees and rocks cast their shadows from much simpler shapes
    {
      const sm = this.renderer.shadowMap, render = sm.render;
      sm.render = (...args) => {
        if (!sm.enabled || (!sm.autoUpdate && !sm.needsUpdate)) return render.apply(sm, args);
        this.props?.shadowStandIns(true);
        render.apply(sm, args);
        this.props?.shadowStandIns(false);
      };
    }
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.25, 14000);
    this.shared = { uSunView: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color(1, 1, 1) }, uTime: { value: 0 } };
    this.sky = new SkySystem(this.scene, this.renderer, this.shared);
    this.sky.setAurora(this.profile.aurora);
    this.sky.setShadowDistance(this.profile.shadowDist);
    this.input = new Input(); this.input.rumbleOn = true; this.input.rumbleScale = this.profile.rumble;
    this.input.onPad = (id) => this.toast(`Controller connected: ${id.split('(')[0].trim()}`);
    this.audio = new Audio(); Object.assign(this.audio.vol, this.profile.vol); this.audio.beat = this.profile.beat; this.audio.song = this.profile.song;
    // balloon burners are heard from where they are
    this.onBalloonBurn = (pos, dur, camera) => {
      const v = pos.clone().sub(camera.position), d = v.length();
      const near = Math.max(0, 1 - d / 600) ** 1.4;
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      this.audio.burner(near * 0.9, v.dot(right) / Math.max(1, d) * 0.85, dur);
    };
    this.hud = new Hud(this); this.hud.units = this.profile.units; this.hud.minimal = this.profile.hud === 'minimal';
    this.chase = new ChaseCam(this.camera); this.chase.mode = this.profile.cam || 0;
    this.trails = new Trails(this.scene);
    this.drone = new Drone(this.scene);
    this.world = null; this.race = null; this.net = null; this.paused = false;
    this.time = 0; this.frameAvg = 16; this.dynScale = 1;
    // HDR targets with 4x MSAA: the composer would otherwise lose the canvas's antialiasing
    const rt = new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType });
    this.composer = new EffectComposer(this.renderer, rt);
    this.scenePass = new MSAARenderPass(this.scene, this.camera);
    this.composer.addPass(this.scenePass);
    this.rays = new SunRaysPass();
    this.composer.addPass(this.rays);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.5, 0.55, 2.4);
    { const set = this.bloom.setSize.bind(this.bloom); this.bloom.setSize = (w, h) => set(Math.max(1, Math.round(w * 0.36)), Math.max(1, Math.round(h * 0.36))); } // soft glow doesn't need full resolution
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(GRADE);
    this.composer.addPass(this.grade);
    this.grade.uniforms.tRays.value = this.rays.texture;
    this.applyQuality();
    addEventListener('resize', () => this.resize());
    this.resize();
    this.setupMenus();
    this.weather = WEATHER[0];
  }

  // ---------- helpers ----------
  now() { return performance.now(); }
  serverNow() { return this.net ? this.net.serverNow() : Date.now(); }
  toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(this.toastT); this.toastT = setTimeout(() => t.classList.remove('show'), 2600); }
  loadProfile() {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem('pr.profile') || '{}') || {}; } catch {}
    // volumes are merged one by one so a new slider gets its default
    return { ...DEFAULT_PROFILE, ...saved, vol: { ...DEFAULT_PROFILE.vol, ...saved.vol } };
  }
  saveProfile() { localStorage.setItem('pr.profile', JSON.stringify(this.profile)); }

  applyQuality() {
    const q = (this.q = QUALITY[this.profile.quality] || QUALITY.high);
    this.renderer.shadowMap.enabled = q.shadow > 0;
    const filter = this.profile.quality === 'ultra' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
    if (this.renderer.shadowMap.type !== filter) {
      this.renderer.shadowMap.type = filter;
      this.scene.traverse((o) => { if (o.material) for (const mm of [].concat(o.material)) mm.needsUpdate = true; });
    }
    this.sky.sun.castShadow = q.shadow > 0;
    if (q.shadow > 0 && this.sky.sun.shadow.mapSize.x !== q.shadow) { this.sky.sun.shadow.mapSize.set(q.shadow, q.shadow); this.sky.sun.shadow.map?.dispose(); this.sky.sun.shadow.map = null; }
    this.bloom.enabled = q.bloom;
    this.scenePass.setSamples(this.profile.aa === 'auto' ? q.msaa : +this.profile.aa);
    if (this.profile.res !== 'auto') this.dynScale = +this.profile.res;
    if (this.particles) { this.scene.remove(this.particles.snow.points, this.particles.glow.points, this.particles.fall); }
    this.particles = new Particles(this.scene, q.particles);
    this.resize();
  }
  resize() {
    const w = innerWidth, h = innerHeight;
    // the preset's sharpness, held within its pixel budget on big or high-density windows
    this.basePR = Math.min(devicePixelRatio, this.q.pr, this.q.pixels ? Math.max(1, Math.sqrt(this.q.pixels / (w * h))) : this.q.pr);
    this.renderer.setPixelRatio(this.basePR * this.dynScale);
    this.renderer.setSize(w, h, false); this.composer.setSize(w, h);
    this.composer.setPixelRatio?.(this.renderer.getPixelRatio());
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.grade) this.grade.uniforms.uAspect.value = w / h;
    this.particles?.setLight(this.partLight || new THREE.Color(1, 1, 1), h * this.renderer.getPixelRatio() * 0.9);
  }

  // ---------- world ----------
  async loadTrack(id) {
    if (this.world && this.world.track.def.id === id) return this.world;
    const def = TRACKS.find((t) => t.id === id) || TRACKS[0];
    $('loading').classList.remove('hidden'); $('loadMsg').textContent = `Building ${def.name}…`;
    await new Promise((r) => setTimeout(r, 30));
    if (this.world) { this.scene.remove(this.world.terrain.group, this.world.peaks, this.world.props.group); this.world.terrain.group.traverse((o) => o.geometry?.dispose()); this.world.props.group.traverse((o) => o.geometry?.dispose()); for (const p of this.world.props.proxies) p.geometry.dispose(); this.world.props.screens.dispose(); }
    const t0 = performance.now();
    const track = new Track(def);
    this.sky.override = def.light || null;
    const terrain = new Terrain(track, this.shared);
    const peaks = buildPeaks(track, makeNoise2D(def.seed + 5), mulberry32(def.seed + 3));
    this.scene.add(terrain.group, peaks);
    { const a = track.pointSD(0, 0), b = track.pointSD(track.L, 0); this.sky.uniforms.uAurDir.value.set(b.x - a.x, b.z - a.z).normalize(); }
    const props = new Props(track, this.scene);
    this.props = props;
    props.balloons.onBurn = this.onBalloonBurn;
    this.world = { track, terrain, peaks, props, rails: props.railSegs, treeHit: (x, z, r) => props.treeHit(x, z, r), others: [] };
    this.trails.clear();
    console.log(`track ${def.id}: grid ${track.nx}x${track.nz}, ${terrain.chunks.length} chunks, ${props.treeCount} trees, ${track.features.length} features, built in ${(performance.now() - t0).toFixed(0)} ms`);
    $('loading').classList.add('hidden');
    return this.world;
  }

  setTimeOfDay(todId) { const p = TOD_PRESETS.find((x) => x.id === todId) || TOD_PRESETS[1]; this.sky.setPreset(p); }
  setWeather(wid) { this.weather = WEATHER.find((w) => w.id === wid) || WEATHER[0]; this.sky.setWeather(this.weather); }

  // ---------- menus ----------
  show(id) {
    for (const s of document.querySelectorAll('.screen')) if (s.id !== 'loading') s.classList.toggle('hidden', s.id !== id);
    this.screen = id;
    const first = id && document.querySelector(`#${id} .btn.primary, #${id} .btn, #${id} .card`);
    if (first && this.input.lastDevice === 'gamepad') first.focus();
    if (id === 'riders') { this.previewZoom = 1; this.zoom = 1; this.showPreview(true); } else this.showPreview(false);
  }

  setupMenus() {
    document.body.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      this.audio.start(); this.audio.event({ type: 'ui', ok: true });
      const a = b.dataset.act;
      if (a === 'back') { this.saveProfile(); this.show(this.backTo || 'title'); this.backTo = null; this.updateProfileLine(); }
      else if (a === 'riders') { this.backTo = 'title'; this.show('riders'); }
      else if (a === 'badges') { this.backTo = 'title'; this.showBadges(); }
      else if (a === 'settings') { this.backTo = this.race ? 'pause' : 'title'; this.show('settings'); }
      else if (a === 'quick') this.quickPlay();
      else if (a === 'private') this.show('join');
      else this.openSetup(a);
    });
    // riders
    const rg = $('riderGrid');
    RIDERS.forEach((r) => {
      const c = document.createElement('button'); c.className = 'card'; c.dataset.rider = r.id;
      const bar = (k) => `<span>${k}</span><i style="width:${Math.round(((r.stats[k] ?? 1) - 0.85) / 0.3 * 100)}%"></i>`;
      c.innerHTML = `<div class="sw" style="background:linear-gradient(90deg,#${r.colors.jacket.toString(16).padStart(6, '0')},#${r.colors.accent.toString(16).padStart(6, '0')})"></div><div class="nm">${r.name}</div><div class="st">${r.style}<br>Signature: ${r.signature}</div><div class="bars">${['speed', 'turn', 'air', 'accel', 'grip', 'boost'].map(bar).join('')}</div>`;
      c.onclick = () => { this.profile.rider = r.id; this.refreshCards(); this.previewZoom = 1; this.showPreview(true); this.audio.start(); this.audio.event({ type: 'ui', ok: true }); };
      rg.appendChild(c);
    });
    const bg = $('boardGrid');
    BOARDS.forEach((b) => {
      const c = document.createElement('button'); c.className = 'card'; c.dataset.board = b.id;
      c.innerHTML = `<div class="sw" style="background:#${b.color.toString(16).padStart(6, '0')}"></div><div class="nm">${b.name}</div><div class="bars"><span>speed</span><i style="width:${b.speed * 25}%"></i><span>turn</span><i style="width:${b.turn * 25}%"></i><span>air</span><i style="width:${b.air * 25}%"></i></div>`;
      c.onclick = () => { this.profile.board = b.id; this.refreshCards(); this.previewZoom = 0; this.showPreview(true); };
      bg.appendChild(c);
    });
    $('nameInput').value = this.profile.name;
    $('nameInput').oninput = (e) => { this.profile.name = e.target.value.slice(0, 16) || 'Rider'; };
    // tracks
    const tg = $('trackGrid');
    TRACKS.forEach((t) => {
      const c = document.createElement('button'); c.className = 'card'; c.dataset.track = t.id;
      c.innerHTML = `<div class="nm">${t.name}</div><div class="st">${t.desc}</div><div class="muted">${(t.length / 1000).toFixed(1)} km · ${t.slope}° avg</div>`;
      c.onclick = () => { this.setupTrack = t.id; $('todSel').value = t.tod; this.refreshCards(); };
      tg.appendChild(c);
    });
    const fill = (sel, items) => { $(sel).innerHTML = items.map((i) => `<option value="${i.id}">${i.name}</option>`).join(''); };
    fill('todSel', TOD_PRESETS); fill('weatherSel', WEATHER); fill('lTrack', TRACKS); fill('lTod', TOD_PRESETS); fill('lWeather', WEATHER);
    $('setupGo').onclick = () => this.startOffline();
    // settings
    const bind = (id, get, set) => { const el = $(id); el.value = get(); el.onchange = el.oninput = () => { set(el.value); this.saveProfile(); }; };
    bind('qualSel', () => this.profile.quality, (v) => { this.profile.quality = v; this.dynScale = 1; this.applyQuality(); });
    bind('aaSel', () => String(this.profile.aa), (v) => { this.profile.aa = v; this.applyQuality(); });
    bind('resSel', () => String(this.profile.res), (v) => { this.profile.res = v; this.dynScale = 1; this.applyQuality(); });
    bind('fpsSel', () => String(this.profile.showFps), (v) => { this.profile.showFps = +v; $('fps').classList.toggle('hidden', !+v); });
    $('fps').classList.toggle('hidden', !this.profile.showFps);
    bind('shadowSel', () => String(this.profile.shadowDist), (v) => { this.profile.shadowDist = +v; this.sky.setShadowDistance(+v); });
    bind('treeSel', () => String(this.profile.treeDist), (v) => { this.profile.treeDist = +v; });
    bind('auroraSel', () => String(this.profile.aurora), (v) => { this.profile.aurora = +v; this.sky.setAurora(+v); });
    for (const k of ['master', 'music', 'sfx', 'voice', 'drone']) {
      const id = 'vol' + k[0].toUpperCase() + k.slice(1), show = (v) => { $(id + 'Val').textContent = `${Math.round(v * 100)}%`; };
      bind(id, () => this.profile.vol[k], (v) => { this.profile.vol[k] = +v; this.audio.vol[k] = +v; this.audio.applyVolumes(); show(v); });
      show(this.profile.vol[k]);
    }
    bind('beatSel', () => this.profile.beat, (v) => { this.profile.beat = v; this.audio.setBeat(v); });
    $('songSel').value = this.profile.song;
    $('songSel').onchange = () => { this.profile.song = $('songSel').value; this.saveProfile(); this.audio.setSong(this.profile.song); };
    bind('unitSel', () => this.profile.units, (v) => { this.profile.units = v; this.hud.units = v; });
    for (const [id, key, prop, fmt] of [['steerSens', 'steerSens', 'sens', (v) => `${Math.round(v * 100)}%`], ['keyRate', 'keyRate', 'keyRate', (v) => `${Math.round(v * 100)}%`], ['stickDz', 'stickDz', 'deadzone', (v) => `${Math.round(v * 100)}%`]]) {
      const apply = (v) => { this.input[prop] = +v; $(id + 'Val').textContent = fmt(+v); };
      bind(id, () => this.profile[key], (v) => { this.profile[key] = +v; apply(v); });
      apply(this.profile[key]);
    }
    bind('rumbleSel', () => String(this.profile.rumble), (v) => { this.profile.rumble = +v; this.input.rumbleScale = +v; this.input.rumble(0.6, 0.6, 200); });
    bind('hudSel', () => this.profile.hud, (v) => { this.profile.hud = v; this.hud.minimal = v === 'minimal'; });
    // private rooms
    $('createRoom').onclick = () => this.online((net) => net.create({ track: 'glacier', tod: 'bluebird', weather: 'clear', bots: true }));
    $('joinRoom').onclick = () => { const code = $('codeInput').value.trim().toUpperCase(); if (code.length === 6) this.online((net) => net.join(code)); else this.toast('Enter the 6-letter room code'); };
    $('lobbyLeave').onclick = () => { this.net?.leave(); this.show('title'); };
    $('lobbyStart').onclick = () => this.net?.begin();
    for (const id of ['lTrack', 'lTod', 'lWeather', 'lBots']) $(id).onchange = () => this.net?.settings({ track: $('lTrack').value, tod: $('lTod').value, weather: $('lWeather').value, bots: $('lBots').value === '1' });
    // pause and results
    $('resume').onclick = () => this.setPaused(false);
    $('restart').onclick = () => { this.setPaused(false); if (this.race?.role === 'offline') this.startOffline(this.lastOffline); };
    $('camBtn').onclick = () => { const m = this.chase.cycle(); this.profile.cam = this.chase.mode; $('camBtn').textContent = `Camera: ${m}`; };
    $('quit').onclick = () => this.quitToMenu();
    $('resMenu').onclick = () => this.quitToMenu();
    $('resNext').onclick = () => { if (this.race?.role === 'offline') this.startOffline(this.lastOffline); else { this.endRace(); this.showLobby(); } };
    this.refreshCards();
    this.updateProfileLine();
    this.badges = new Badges(); this.updateBadgeCount();
    const params = new URLSearchParams(location.search);
    if (params.get('room')) this.pendingJoin = params.get('room').toUpperCase();
  }

  refreshCards() {
    document.querySelectorAll('[data-rider]').forEach((c) => c.classList.toggle('sel', c.dataset.rider === this.profile.rider));
    document.querySelectorAll('[data-board]').forEach((c) => c.classList.toggle('sel', c.dataset.board === this.profile.board));
    document.querySelectorAll('[data-track]').forEach((c) => c.classList.toggle('sel', c.dataset.track === this.setupTrack));
  }
  showBadges() {
    this.badges.render($('badgeBox'));
    $('badgeTotal').textContent = `${this.badges.count} of ${ALL_BADGES.length}`;
    this.show('badges');
  }

  // count a trick the player landed and announce any badge it unlocks
  earnBadges(name) {
    const fresh = this.badges.record(name);
    fresh.forEach((b, i) => setTimeout(() => { this.hud.popup(`★ ${b.name}`, 'New badge'); this.audio.event({ type: 'checkpoint' }); }, 500 + i * 350));
    if (fresh.length) this.updateBadgeCount();
  }
  updateBadgeCount() { $('badgeCount').textContent = `${this.badges.count} of ${ALL_BADGES.length}`; }

  updateProfileLine() {
    const r = RIDERS.find((x) => x.id === this.profile.rider), b = BOARDS.find((x) => x.id === this.profile.board);
    $('profileLine').textContent = `${this.profile.name} · riding ${r?.name} on the ${b?.name}`;
    this.net?.profile({ name: this.profile.name, rider: this.profile.rider, board: this.profile.board });
  }

  showPreview(on) {
    if (this.preview) { this.scene.remove(this.preview.root); this.preview = null; }
    if (!on || !this.world) { if (this.camera.view?.enabled) this.camera.clearViewOffset(); return; }
    const r = RIDERS.find((x) => x.id === this.profile.rider), b = BOARDS.find((x) => x.id === this.profile.board);
    this.preview = new RiderModel(r, b);
    const p = this.world.track.centreAt(22, 0);   // below the start, so the gate is behind the camera
    this.previewHeading = p.th;
    this.previewSt = { showFace: true, x: p.x, y: p.y, z: p.z, yaw: p.th, pitch: 0, roll: 0, mode: 'ground', nx: 0, ny: 1, nz: 0, edge: 0, crouch: 0.25, grab: -1, speed: 0, switch: false, spinVel: 0 };
    const n = this.world.track.normalAt(p.x, p.z); this.previewSt.nx = n.x; this.previewSt.ny = n.y; this.previewSt.nz = n.z;
    this.scene.add(this.preview.root);
  }

  openSetup(mode) {
    this.setupMode = mode;
    $('setupTitle').textContent = { practice: 'Practice vs bots', trick: 'Trick Run', timetrial: 'Time Trial', free: 'Free Ride' }[mode] || mode;
    $('botRow').classList.toggle('hidden', !(mode === 'practice' || mode === 'trick'));
    this.setupTrack = this.setupTrack || this.world?.track.def.id || 'glacier';
    const t = TRACKS.find((x) => x.id === this.setupTrack);
    $('todSel').value = t.tod; $('weatherSel').value = this.weather.id;
    this.refreshCards(); this.backTo = 'title'; this.show('setup');
  }

  // ---------- offline races ----------
  async startOffline(o) {
    o = o || { mode: this.setupMode, track: this.setupTrack, tod: $('todSel').value, weather: $('weatherSel').value, bots: +$('botSel').value };
    this.lastOffline = o;
    this.endRace();
    await this.loadTrack(o.track);
    this.setTimeOfDay(o.tod); this.setWeather(o.weather);
    const entrants = [{ id: 1, name: this.profile.name, rider: this.profile.rider, board: this.profile.board }];
    const nb = o.mode === 'practice' || o.mode === 'trick' ? o.bots : 0;
    entrants.push(...this.makeBots(nb, Date.now() % 1e6, [this.profile.rider], 1));
    this.beginRace({ mode: o.mode === 'practice' ? 'race' : o.mode, role: 'offline', localId: 1, entrants, startAt: this.now() + 4500, seed: 11, autopilot: new URLSearchParams(location.search).has('autopilot') });
  }

  makeBots(n, seed, taken, idBase) {
    const rand = mulberry32(seed); const bots = [];
    const pool = RIDERS.filter((r) => !taken.includes(r.id));
    for (let i = 0; i < n; i++) {
      const r = pool.length ? pool.splice(Math.floor(rand() * pool.length), 1)[0] : RIDERS[Math.floor(rand() * RIDERS.length)];
      bots.push({ id: -(i + 1), name: r.name, rider: r.id, board: BOARDS[Math.floor(rand() * 5)].id, bot: true });
    }
    return bots;
  }

  beginRace(opts) {
    this.audio.start(); this.audio.startMusic();
    this.race = new Race(this, { ...opts, net: opts.role === 'offline' ? null : this.net });
    this.chase.reset();
    this.hud.show(true); this.hud.dots = null;
    this.props.setStartLights(0, false);
    this.show(null);
    $('finishBanner').classList.add('hidden');
  }

  endRace() {
    if (!this.race) return;
    this.race.dispose(); this.race = null;
    this.hud.show(false); this.audio.silence();
    $('tags').innerHTML = ''; this.hud.tags.clear();
  }

  quitToMenu() {
    if (this.race && this.race.role !== 'offline') this.net?.leave();
    this.endRace(); this.setPaused(false); this.audio.stopMusic();
    this.show('title');
  }

  setPaused(p) {
    this.paused = p && this.race?.role === 'offline';
    if (p && this.audio.ctx) this.audio.padCharge(null);   // don't let a pad wind-up drone on under the menu
    if (p) { this.pauseStart = this.now(); $('pauseNote').textContent = this.race?.role !== 'offline' ? 'Online race: the race keeps going while this menu is open.' : ''; $('restart').classList.toggle('hidden', this.race?.role !== 'offline'); $('camBtn').textContent = `Camera: ${CAM_MODES[this.chase.mode]}`; this.show('pause'); }
    else { if (this.pauseStart && this.race && this.race.role === 'offline' && this.paused === false) this.race.startAt += this.now() - this.pauseStart; this.pauseStart = 0; this.show(null); }
    if (!p) this.paused = false;
  }

  showResults(results, race) {
    setTimeout(() => {
      if (this.race !== race) return;
      const me = race.localId;
      $('resTitle').textContent = race.mode === 'trick' ? 'Trick Run results' : race.mode === 'timetrial' ? 'Time Trial' : 'Race results';
      const rows = results.map((r) => `<tr class="${r.id === me ? 'me' : ''}"><td>${r.dnf ? 'DNF' : ordinal(r.rank)}</td><td>${r.name}${r.bot ? ' <span class="muted">bot</span>' : ''}</td><td class="r">${r.dnf ? '–' : fmtTime(r.time)}</td><td class="r">${(r.score || 0).toLocaleString()} pts</td></tr>`).join('');
      $('resTable').innerHTML = `<tr><th>#</th><th>Rider</th><th class="r">Time</th><th class="r">Tricks</th></tr>${rows}`;
      const pb = race.loadPB();
      $('resInfo').textContent = race.role === 'offline' ? (pb ? `Personal best on ${race.track.def.name}: ${fmtTime(pb.time)}` : '') : race.role === 'host' ? 'Back to the lobby in a few seconds.' : 'Waiting for the host…';
      $('resNext').textContent = race.role === 'offline' ? 'Race again' : 'Back to lobby';
      $('resNext').disabled = race.role !== 'offline';
      this.show('results');
      if (race.role === 'host') setTimeout(() => { if (this.race === race) this.net.raceOver(); }, 9000);
    }, 6000);     // time to ride into the arena and see the finish first
  }

  // ---------- online ----------
  async online(action) {
    this.audio.start();
    if (!this.net) {
      this.net = new Net();
      this.net.on('room', (r) => this.onRoom(r));
      this.net.on('start', (m) => this.onStart(m));
      this.net.on('error', (msg) => this.toast(msg));
      this.net.on('msg', (from, ch, m) => this.race?.onNet(from, ch, m));
      this.net.on('left', (id) => { if (this.race) { const e = this.race.byId.get(id); if (e) { e.dnf = true; this.race.remove(id); this.hud.dots = null; this.toast(`${e.name} left`); } } });
      this.net.on('hostChanged', (id) => { if (this.race && id === this.net.id) this.race.becomeHost(); else if (this.race) this.toast('Host changed'); });
      this.net.on('disconnected', () => { this.toast('Disconnected from the server'); if (this.race && this.race.role !== 'offline') this.quitToMenu(); this.net = null; });
    }
    try { await this.net.connect({ name: this.profile.name, rider: this.profile.rider, board: this.profile.board }); }
    catch (e) { this.toast(e.message); this.net = null; return; }
    action(this.net);
  }

  quickPlay() { this.online((net) => { this.toast('Finding a room…'); net.quick(); }); }

  onRoom(r) {
    if (!r) { if (!this.race) this.show('title'); return; }
    if (this.race && this.race.role !== 'offline') {
      if (r.state === 'lobby' && this.race.phase === 'done') { this.endRace(); this.showLobby(); }
      return;
    }
    if (!this.race) this.showLobby();
  }

  showLobby() {
    const r = this.net?.room; if (!r) { this.show('title'); return; }
    $('lobbyTitle').textContent = r.public ? 'Quick Play' : 'Private room';
    $('lobbyCode').textContent = r.public ? '' : r.code;
    const host = r.hostId === this.net.id;
    $('lobbySettings').classList.toggle('hidden', r.public || !host);
    $('lobbyStart').classList.toggle('hidden', r.public || !host);
    if (!r.public && host) { $('lTrack').value = r.settings.track; $('lTod').value = r.settings.tod; $('lWeather').value = r.settings.weather; $('lBots').value = r.settings.bots ? '1' : '0'; }
    const name = (id) => RIDERS.find((x) => x.id === id)?.name || id;
    $('lobbyPlayers').innerHTML = r.players.map((p) => `<li><span>${escapeHtml(p.name)} <span class="muted">${name(p.rider)}</span></span><span class="host">${p.id === r.hostId ? 'host' : ''}${p.id === this.net.id ? ' (you)' : ''}</span></li>`).join('');
    const track = TRACKS.find((t) => t.id === r.settings.track);
    this.lobbyInfo = () => {
      if (!this.net?.room || this.screen !== 'lobby') return;
      const rr = this.net.room;
      const left = rr.timerEnd ? Math.max(0, Math.ceil((rr.timerEnd - this.net.serverNow()) / 1000)) : null;
      $('lobbyInfo').textContent = rr.public
        ? `${rr.players.length}/${MAX_PLAYERS} riders · ${left != null ? `race starts in ${left}s` : 'waiting'} · track picked at the start · bots fill empty slots`
        : `${track?.name} · ${rr.players.length}/${MAX_PLAYERS} riders · share the code or link: ${location.origin}/?room=${rr.code}`;
    };
    this.lobbyInfo();
    if (this.screen !== 'lobby') this.show('lobby');
    if (!r.public && track && this.world?.track.def.id !== track.id) this.loadTrack(track.id).then(() => { this.setTimeOfDay(r.settings.tod); this.setWeather(r.settings.weather); });
  }

  async onStart(m) {
    const r = this.net.room;
    this.endRace();
    const s = m.settings;
    await this.loadTrack(s.track);
    this.setTimeOfDay(s.tod); this.setWeather(s.weather);
    const players = m.grid.map((id) => r.players.find((p) => p.id === id)).filter(Boolean);
    const entrants = players.map((p) => ({ id: p.id, name: p.name, rider: p.rider, board: p.board }));
    if (s.bots) entrants.push(...this.makeBots(Math.max(0, 6 - entrants.length), m.seed, players.map((p) => p.rider), 0));
    const startAt = m.startAt - this.net.offset - Date.now() + this.now();
    this.beginRace({ mode: 'race', role: this.net.isHost ? 'host' : 'client', localId: this.net.id, entrants, startAt, seed: m.seed, autopilot: new URLSearchParams(location.search).has('autopilot') });
  }

  // ---------- menu navigation by gamepad / keys ----------
  navMenu() {
    const m = this.input.menu; if (!this.screen) return;
    const root = $(this.screen); if (!root) return;
    const items = [...root.querySelectorAll('.btn, .card, select, input')].filter((e) => e.offsetParent && !e.disabled && !e.classList.contains('hidden'));
    if (!items.length) return;
    let cur = document.activeElement;
    if (!items.includes(cur)) cur = null;
    const dir = m.up ? [0, -1] : m.down ? [0, 1] : m.left ? [-1, 0] : m.right ? [1, 0] : null;
    if (dir) {
      if (cur && cur.tagName === 'SELECT' && (dir[0] !== 0)) { cur.selectedIndex = Math.max(0, Math.min(cur.options.length - 1, cur.selectedIndex + dir[0])); cur.dispatchEvent(new Event('change')); return; }
      if (cur && cur.type === 'range' && dir[0] !== 0) { cur.value = +cur.value + dir[0] * 0.05; cur.dispatchEvent(new Event('input')); return; }
      if (!cur) { items[0].focus(); return; }
      const a = cur.getBoundingClientRect(), ax = a.x + a.width / 2, ay = a.y + a.height / 2;
      let best = null, bd = Infinity;
      for (const e of items) {
        if (e === cur) continue;
        const b = e.getBoundingClientRect(), bx = b.x + b.width / 2, by = b.y + b.height / 2;
        const dx = bx - ax, dy = by - ay;
        if (dx * dir[0] + dy * dir[1] <= 4) continue;
        const d = Math.abs(dir[0] ? dx : dy) + Math.abs(dir[0] ? dy : dx) * 2.5;
        if (d < bd) { bd = d; best = e; }
      }
      if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); this.audio.event({ type: 'ui' }); }
    }
    if (m.ok && cur && this.input.lastDevice === 'gamepad') cur.click();
    if (m.back) { if (this.screen === 'pause') this.setPaused(false); else if (this.screen !== 'title' && this.screen !== 'results' && this.screen !== 'lobby') { const back = root.querySelector('[data-act="back"]'); if (back) back.click(); } }
  }

  // A shader, mesh or texture costs a hitch the first time it is drawn. Draw everything once while the
  // race is still being introduced: hidden things shown, nothing culled, each level of detail in turn.
  warmUp() {
    const hidden = [], culled = [], chunks = this.world?.terrain.chunks || [], firs = [];
    this.scene.traverse((o) => {
      if (!o.visible && !o.isLight) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
      if (o.userData.fir) firs.push(o);
    });
    const chunkWas = chunks.map((c) => c.mesh.geometry), firWas = firs.map((o) => [o.geometry, o.material]);
    for (const lod of [2, 1, 0]) {
      for (const c of chunks) c.mesh.geometry = c.lods[lod];
      for (const o of firs) { const f = o.userData.fir; o.geometry = lod ? f.low : f.full; o.material = lod ? f.lowMat : f.fullMat; }
      this.composer.render();
    }
    this.props?.screens.warm(this.renderer, this.scene); // the TV feed draws to a target of its own
    chunks.forEach((c, i) => { c.mesh.geometry = chunkWas[i]; });
    firs.forEach((o, i) => { [o.geometry, o.material] = firWas[i]; });
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
  }

  // ---------- main loop ----------
  async start() {
    await this.loadTrack('glacier');
    this.setTimeOfDay('bluebird'); this.setWeather('clear');
    this.show('title');
    $('deviceHint').textContent = 'Gamepad or keyboard · press Enter / A to select';
    if (this.pendingJoin) { const code = this.pendingJoin; this.pendingJoin = null; this.online((net) => net.join(code)); }
    let last = performance.now();
    const loop = (t) => {
      requestAnimationFrame(loop);
      const dt = Math.min(0.05, (t - last) / 1000); last = t;
      this.frame(dt, t);
    };
    requestAnimationFrame(loop);
    // menus need a user gesture before audio can start
    addEventListener('pointerdown', () => this.audio.start(), { once: true });
    addEventListener('keydown', () => this.audio.start(), { once: true });
  }

  frame(dt, t) {
    this.time += dt; this.shared.uTime.value = this.time;
    const inp = this.input.poll(dt);
    if (this.screen) this.navMenu();
    if (this.input.pause && this.race) { if (this.screen === 'pause') this.setPaused(false); else if (!this.screen) this.setPaused(true); }
    const race = this.race;
    if (race && !this.paused) {
      if (this.input.camToggle) { this.chase.cycle(); this.profile.cam = this.chase.mode; }
      race.update(dt, this.screen ? { steer: 0, pitch: 0, jump: false, boost: false, brake: false, grab: 0, tweak: false, rx: 0, ry: 0 } : inp);
      race.recordGhost();
      const L = race.local;
      if (L) {
        if (race.phase === 'grid' && race.raceTime < -3.6) this.chase.flyover(dt, race.track, this.time, L.st);
        else if (L.st.finished) {
          const panel = this.screen === 'results' && document.querySelector('#results .panel').getBoundingClientRect();
          this.chase.finish(dt, L.st, L.model.head, race.track, panel ? Math.min(0.6, panel.right / Math.max(1, window.innerWidth)) : 0);
        }
        else { if (this.chase.wasFly || this.chase.done) this.chase.reset(); this.chase.update(dt, L.st, race.track, { lookBack: inp.look, kick: L.st.superT > 0 ? 1 : Math.min(1, L.st.padT || 0) * 0.7 }); }
        this.chase.wasFly = race.phase === 'grid' && race.raceTime < -3.6;
        // rivals that pass through the camera fade out instead of filling the screen
        const cp = this.camera.position;
        for (const r of race.riders) {
          if (r === L) continue;
          const dx = r.st.x - cp.x, dy = r.st.y + 0.9 - cp.y, dz = r.st.z - cp.z;
          const dd = Math.sqrt(dx * dx + dy * dy + dz * dz);
          r.model.setFade(smoothstep(1.3, 2.3, dd)); // a short band, so the dither is rarely seen
          r.model.setDetail(dd < 25);
          r.model.setClose(dd < 9);
          r.model.setShadow(dd < 40);
        }
        this.audio.rider(L.st, dt);
        this.hud.update(race, this.camera);
      }
      this.props.update(dt, this.time, race.cheer || 0, this.camera);
      if (race.cheer) race.cheer = Math.max(0, race.cheer - dt * 0.08);
    } else if (!race && this.world) {
      if (this.preview) {
        // close up on the face after picking a rider; the whole rider, turning, after picking a board
        this.zoom = (this.zoom ?? 1) + ((this.previewZoom ?? 1) - (this.zoom ?? 1)) * (1 - Math.exp(-5 * dt));
        const turn = this.time * 0.55, sway = Math.sin(this.time * 0.6) * 0.45;
        this.previewSt.portrait = this.previewZoom === 1;
        this.previewSt.yaw = this.previewHeading + Math.PI * 0.5 + (this.previewSt.portrait ? sway : turn);
        this.preview.update(this.previewSt, dt);
        const panel = document.querySelector('#riders .panel').getBoundingClientRect();
        this.preview.head.getWorldPosition(this._headAt || (this._headAt = new THREE.Vector3()));
        this.chase.showcase(this.world.track, this.previewSt, this.previewHeading, panel.right / Math.max(1, window.innerWidth), this._headAt, this.zoom);
      }
      else this.chase.flyover(dt, this.world.track, this.time, null);
      this.props.update(dt, this.time, 0, this.camera);
      if (this.screen === 'lobby') this.lobbyInfo?.();
    }
    // the camera drone goes with the race; its whine fades with distance
    if (!race) { this.drone.hide(); this.audio.drone(0); }
    else if (this.paused) this.audio.drone(0);
    else {
      this.drone.update(dt, race);
      const v = this._dv || (this._dv = new THREE.Vector3()), side = this._ds || (this._ds = new THREE.Vector3());
      v.subVectors(this.drone.root.position, this.camera.position);
      const far = v.length(), near = this.drone.root.visible ? Math.max(0, 1 - far / 80) ** 1.2 : 0;
      this.audio.drone(near, v.dot(side.setFromMatrixColumn(this.camera.matrixWorld, 0)) / Math.max(1, far) * 0.8, this.drone.effort);
    }
    this.audio.drive(race && !this.paused && race.phase !== 'grid' && race.phase !== 'countdown' ? race.local?.st : null);
    // world systems
    const focus = race?.local ? race.local.st : this.preview ? this.previewSt : { x: this.camera.position.x, y: this.camera.position.y - 20, z: this.camera.position.z };
    this.camera.updateMatrixWorld();
    this.sky.update(dt, this.camera, focus);
    this.props.setNight(this.sky.night);
    this.renderer.toneMappingExposure = this.sky.exposure;
    const pl = (this._pl || (this._pl = this.sky.hemi.color.clone())).copy(this.sky.hemi.color).multiplyScalar(this.sky.hemi.intensity * 0.75);
    const sunPart = (this._sunPart || (this._sunPart = this.sky.sun.color.clone())).copy(this.sky.sun.color).multiplyScalar(this.sky.sun.intensity * 0.22);
    pl.add(sunPart);
    pl.multiplyScalar(1 + this.sky.night * 1.5); // thrown snow must not read darker than the snow it came from
    this.partLight = pl; this.particles.snow.uniforms.uLight.value.copy(pl); this.particles.fallU.uLight.value.copy(pl).multiplyScalar(1.1);   // both copy: pl is reused
    this.particles.update(dt, this.camera.position, this.weather, this.time);
    this.world?.terrain.update(this.camera.position, this.q.lod);
    this.props?.canyon?.update(this.time, this.camera, this.sky, this.race ? this.race.raceTime : this.time);
    this.props?.updateTrees(this.camera.position, this.q.lod * (this.profile.treeDist || 1));
    this.grade.uniforms.uTime.value = this.time; this.grade.uniforms.uNight.value = this.sky.night;
    this.updateLensFx(dt);
    this.props?.screens.update(dt, this.renderer, this.scene, this.camera, this.race);
    if (this.race && this.warmed !== this.race) { this.warmed = this.race; this.warmUp(); }
    this.composer.render();
    this.adaptResolution(dt);
  }

  // sun position on screen for the glare, and how hard the speed blur is
  updateLensFx(dt) {
    const u = this.grade.uniforms;
    const sv = this.sky.uniforms.uSunDir.value;
    const p = this._sunP || (this._sunP = new THREE.Vector3());
    p.copy(this.camera.position).addScaledVector(sv, 1000).project(this.camera);
    const inView = p.z < 1 && Math.abs(p.x) < 1.3 && Math.abs(p.y) < 1.3 ? 1 : 0;
    u.uSunUV.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
    u.uSunAmt.value = inView * this.sky.uniforms.uSunVis.value * (1 - this.sky.night) * (this.q.bloom ? 1 : 0);
    u.uSunCol.value.copy(this.sky.sun.color).multiplyScalar(0.6);
    // shafts follow whatever is lighting the scene (sun, or faintly the moon) and carry on while it is just off screen
    const ld = this.sky.lightDir, ahead = this.camera.getWorldDirection(this._camDir || (this._camDir = new THREE.Vector3())).dot(ld);
    p.copy(this.camera.position).addScaledVector(ld, 1000).project(this.camera);
    const off = Math.max(Math.abs(p.x), Math.abs(p.y) * 0.8);
    const reach = ahead > 0.1 ? smoothstep(0.1, 0.5, ahead) * (1 - smoothstep(1.2, 2.4, off)) : 0;
    const night = this.sky.night, overcast = 1 - Math.min(1, Math.max(0, this.weather.cloud - 0.4) / 0.6) * 0.85;
    const amount = reach * overcast * (night > 0.5 ? 0.22 : (0.3 + 0.55 * this.sky.lowSun) * this.sky.uniforms.uSunVis.value) * (this.q.bloom ? 1 : 0);
    this.rays.amount = amount;
    u.uRays.value = amount;
    if (amount > 0.004) {
      this.rays.sun.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
      this.rays.maskMat.uniforms.uTime.value = this.time;
      u.uRayCol.value.copy(this.sky.sun.color).multiplyScalar(night > 0.5 ? 0.7 : 1.15);
    }
    const st = this.race && !this.paused ? this.race.local?.st : null;
    let target = 0;
    if (st) target = Math.min(1, smoothstep(24, 40, st.speed) * 0.45 + (st.boosting ? 0.35 : 0) + (st.superT > 0 ? 0.3 : 0));
    u.uSpeed.value += (target - u.uSpeed.value) * (1 - Math.exp(-4 * dt));
  }

  // dynamic resolution keeps the frame rate inside the chosen tier. A 60 Hz screen never reports frames
  // faster than 16.7 ms, so it steps back up whenever frames keep pace, and waits longer after each setback.
  adaptResolution(dt) {
    this.frameAvg = this.frameAvg * 0.95 + dt * 1000 * 0.05;
    this.adaptT = (this.adaptT || 0) + dt;
    if (this.adaptT < 2) return;
    this.adaptT = 0;
    if (this.profile.showFps) $('fps').textContent = `${Math.round(1000 / this.frameAvg)} fps · ${Math.round(this.dynScale * 100)}%`;
    if (this.profile.res !== 'auto') return;
    let s = this.dynScale;
    this.upWait = Math.max(0, (this.upWait || 0) - 2);
    this.slowRuns = this.frameAvg > 21 ? (this.slowRuns || 0) + 1 : 0;
    if (this.slowRuns >= 2 && s > 0.6) { this.slowRuns = 0; s -= 0.1; this.upBackoff = Math.min(120, (this.upBackoff || 5) * 2); this.upWait = this.upBackoff; }
    else if (this.frameAvg < 17.6 && s < 1 && !this.upWait) { s += 0.1; this.upWait = 8; }
    s = Math.round(Math.max(0.6, Math.min(1, s)) * 100) / 100;
    if (s !== this.dynScale) { this.dynScale = s; this.renderer.setPixelRatio(this.basePR * s); this.resize(); }
  }
}

function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]); }

const app = new App();
window.app = app;
app.start().catch((e) => { console.error(e); $('loadMsg').textContent = 'Something went wrong: ' + e.message; });
