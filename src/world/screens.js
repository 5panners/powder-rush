// Giant LED screens showing a live race broadcast: a TV camera follows the action into a small render target,
// and a graphics overlay adds standings, clock and call-outs. The feed only renders while a screen is in view.
import * as THREE from 'three';
import { fmtTime } from '../util/math.js';

// the live picture costs a second drawing of the whole scene: small, not too often, and only from close by
const FEED_W = 480, FEED_H = 270, FEED_HZ = 8, VIEW_DIST = 220;

const SHADER = {
  vertexShader: `varying vec2 vUv; varying float vFogD;
    void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vFogD = -mv.z; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform sampler2D uFeed, uOver; uniform float uLive, uBright; uniform vec2 uLeds; uniform vec3 uFog; uniform float uFogDensity;
    varying vec2 vUv; varying float vFogD;
    void main(){
      vec3 feed = texture2D(uFeed, vUv).rgb;
      feed = feed / (1.0 + feed * 0.35);
      vec3 idle = mix(vec3(0.01, 0.04, 0.13), vec3(0.03, 0.22, 0.42), vUv.y);
      vec3 col = mix(idle, feed, uLive);
      vec4 o = texture2D(uOver, vUv);
      col = mix(col, o.rgb, o.a);
      // LED pixel grid, faded out once it gets finer than the screen can show it
      vec2 cell = vUv * uLeds;
      float fw = max(fwidth(cell.x), fwidth(cell.y));
      vec2 q = fract(cell) - 0.5;
      float led = smoothstep(0.55, 0.3, max(abs(q.x), abs(q.y)));
      col *= mix(0.35 + led * 0.95, 1.0, smoothstep(0.25, 0.7, fw));
      col *= uBright;
      float f = 1.0 - exp(-uFogDensity * uFogDensity * vFogD * vFogD);
      gl_FragColor = vec4(mix(col, uFog, f), 1.0);
    }`,
};

export class Screens {
  constructor(track, group) {
    this.track = track;
    this.rt = new THREE.WebGLRenderTarget(FEED_W, FEED_H, { type: THREE.HalfFloatType });
    this.overlay = document.createElement('canvas'); this.overlay.width = 960; this.overlay.height = 540;
    this.ctx = this.overlay.getContext('2d');
    this.overTex = new THREE.CanvasTexture(this.overlay); this.overTex.colorSpace = THREE.SRGBColorSpace;
    this.uniforms = { uFeed: { value: this.rt.texture }, uOver: { value: this.overTex }, uLive: { value: 0 }, uBright: { value: 1.15 },
      uLeds: { value: new THREE.Vector2(240, 135) }, uFog: { value: new THREE.Color() }, uFogDensity: { value: 0 } };
    this.mat = new THREE.ShaderMaterial({ ...SHADER, uniforms: this.uniforms });
    this.cam = new THREE.PerspectiveCamera(48, FEED_W / FEED_H, 0.5, 14000);
    this.faces = []; this.keepOut = [];
    this.tFeed = 0; this.tOver = 0; this.shot = 0; this.night = 0; this.shotT = 0; this.call = null; this.callT = 0;
    this.build(group);
    this.draw(null);
  }

  screen(group, s, side, off, width, lift, aim = 40) {
    const t = this.track, d = side * (t.widthAt(s) + off);
    const p = t.pointSD(s, d), ground = t.heightAt(p.x, p.z), height = width * 9 / 16;
    const g = new THREE.Group(); g.position.set(p.x, ground + lift, p.z);
    // face back up the course towards approaching riders
    const target = t.pointSD(s - aim, 0);
    g.rotation.y = Math.atan2(target.x - p.x, target.z - p.z);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(width, height), this.mat); face.position.set(0, height / 2, 0.46);
    face.userData.live = true;
    const frame = new THREE.MeshStandardMaterial({ color: 0x16181d, roughness: 0.5, metalness: 0.6 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa1aa, roughness: 0.4, metalness: 0.7 });
    const box = (w, h, dp, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, dp), m); b.position.set(x, y, z); b.castShadow = true; g.add(b); return b; };
    box(width + 0.7, height + 0.7, 0.8, 0, height / 2, 0, frame);
    const brand = new THREE.Mesh(new THREE.PlaneGeometry(width * 0.4, 0.9), new THREE.MeshStandardMaterial({ map: this.label('POWDER RUSH TV'), roughness: 0.6 }));
    brand.position.set(0, height + 0.95, 0.42); g.add(brand);
    box(width * 0.4 + 0.2, 1.05, 0.5, 0, height + 0.95, 0.12, frame);
    // lattice legs down to the snow
    const legs = lift + 4;
    for (const x of [-width * 0.36, width * 0.36]) {
      for (const z of [-0.5, -1.7]) box(0.28, legs + height * 0.7, 0.28, x, (height * 0.7 - legs) / 2, z, steel);
      for (let y = -legs; y < height * 0.6; y += 1.5) { box(0.12, 0.12, 1.2, x, y, -1.1, steel); const br = box(0.1, 1.9, 0.1, x, y + 0.75, -1.1, steel); br.rotation.x = (Math.round(y / 1.5) % 2 ? 1 : -1) * 0.68; }
    }
    // speaker stacks either side
    for (const x of [-width / 2 - 0.9, width / 2 + 0.9]) for (let k = 0; k < Math.max(2, Math.floor(height / 1.6)); k++) box(0.95, 0.75, 0.7, x, 0.5 + k * 0.82, 0, frame);
    g.add(face);
    group.add(g);
    this.faces.push({ face, radius: width * 0.6, pos: new THREE.Vector3(p.x, ground + lift + height / 2, p.z), normal: new THREE.Vector3(Math.sin(g.rotation.y), 0, Math.cos(g.rotation.y)) });
    this.keepOut.push([p.x, p.z, width / 2 + 3]);
  }

  label(text) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 64; const x = c.getContext('2d');
    x.fillStyle = '#10131a'; x.fillRect(0, 0, 512, 64);
    x.fillStyle = '#4fd1ff'; x.font = 'italic 900 42px "Avenir Next", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 256, 34, 480);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }

  build(group) {
    const t = this.track, L = t.L;
    if (t.canyon) return this.screen(group, L + 92, 0, 0, 34, 8, 110);
    this.screen(group, 62, -1, 9, 12, 4.5, 70);
    t.checkpoints.forEach((s, i) => this.screen(group, s + 8, i % 2 ? 1 : -1, 9, 10, 4.5, 60));
    this.screen(group, L + 92, 0, 0, 34, 8, 110); // the big one beyond the finish line
  }

  setNight(n) { this.night = n; }

  // the digital clock on the finish arch
  setClock(canvas, texture) { this.clock = { canvas, texture, text: '' }; this.drawClock(null); }
  drawClock(race) {
    const c = this.clock; if (!c) return;
    const text = fmtTime(race ? Math.max(0, race.raceTime) : 0);
    if (text === c.text) return;
    c.text = text;
    const x = c.canvas.getContext('2d');
    x.fillStyle = '#07090d'; x.fillRect(0, 0, 384, 112);
    x.fillStyle = '#ffb627'; x.font = '800 78px ui-monospace, Menlo, monospace'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 192, 60, 360);
    c.texture.needsUpdate = true;
  }

  announce(text) { this.call = text; this.callT = 3; }

  draw(race) {
    const x = this.ctx, W = 960, H = 540;
    x.clearRect(0, 0, W, H);
    const font = (px, weight = 800) => { x.font = `italic ${weight} ${px}px "Avenir Next", system-ui, sans-serif`; };
    const panel = (px, py, w, h, c = 'rgba(8,14,28,0.78)') => { x.fillStyle = c; x.fillRect(px, py, w, h); };
    x.textBaseline = 'middle'; x.textAlign = 'left';
    if (!race) {
      font(110, 900); x.textAlign = 'center'; x.fillStyle = '#fff'; x.fillText('POWDER RUSH', W / 2, H / 2 - 30);
      font(44, 700); x.fillStyle = '#4fd1ff'; x.fillText(this.track.def.name.toUpperCase(), W / 2, H / 2 + 70);
      this.overTex.needsUpdate = true; return;
    }
    panel(24, 22, 150, 52, '#e0412f'); font(32, 900); x.fillStyle = '#fff'; x.fillText('● LIVE', 40, 50);
    const rt = race.raceTime;
    panel(W - 244, 22, 220, 52); font(36); x.textAlign = 'right'; x.fillText(fmtTime(Math.max(0, rt)), W - 40, 50);
    x.textAlign = 'left';
    const order = race.standings().slice(0, 5);
    order.forEach((r, i) => {
      const y = H - 60 - (order.length - 1 - i) * 46;
      panel(24, y - 20, 330, 42, r.isLocal ? 'rgba(31,95,209,0.85)' : undefined);
      x.fillStyle = '#' + r.color.getHexString(); x.fillRect(24, y - 20, 8, 42);
      font(28); x.fillStyle = '#fff'; x.fillText(`${i + 1}`, 46, y + 2); x.fillText(String(r.name).slice(0, 14), 86, y + 2);
    });
    const lead = this.subject;
    if (lead) {
      panel(W - 264, H - 96, 240, 76); font(46, 900); x.textAlign = 'right'; x.fillStyle = '#fff'; x.fillText(`${Math.round(lead.st.speed * 3.6)}`, W - 100, H - 56);
      font(22); x.fillStyle = '#b9c7dd'; x.fillText('km/h', W - 40, H - 50); font(20); x.fillText(String(lead.name).slice(0, 16).toUpperCase(), W - 40, H - 108); x.textAlign = 'left';
    }
    x.textAlign = 'center';
    if (rt < 0 && rt > -4) { font(220, 900); x.fillStyle = '#fff'; x.fillText(String(Math.ceil(-rt)), W / 2, H / 2); }
    else if (this.callT > 0) { font(64, 900); const w = x.measureText(this.call).width + 60; panel(W / 2 - w / 2, 110, w, 92, 'rgba(8,14,28,0.7)'); x.fillStyle = '#ffe066'; x.fillText(this.call, W / 2, 158, W - 80); }
    this.overTex.needsUpdate = true;
  }

  // choose who and how the TV camera films
  direct(dt, race) {
    this.shotT -= dt;
    const order = race.standings();
    if (this.shotT <= 0 || !this.subject || !order.includes(this.subject)) {
      this.shot = (this.shot + 1) % 3; this.shotT = 6;
      this.subject = this.shot === 2 ? race.local || order[0] : order[0];
      this.snap = true;
    }
    const st = this.subject.st, t = this.track;
    const hs = Math.hypot(st.vx, st.vz), th = hs > 2 ? Math.atan2(st.vx, st.vz) : st.yaw, fx = Math.sin(th), fz = Math.cos(th);
    const want = this._want || (this._want = new THREE.Vector3());
    if (this.shot === 0) want.set(st.x + fx * 6 + fz * 2.5, st.y + 1.8, st.z + fz * 6 - fx * 2.5);        // ahead, looking back
    else if (this.shot === 1) want.set(st.x - fx * 2 + fz * 6.5, st.y + 2.4, st.z - fz * 2 - fx * 6.5);   // alongside
    else want.set(st.x - fx * 6, st.y + 4.5, st.z - fz * 6);                                              // high chase
    want.y = Math.max(want.y, t.heightAt(want.x, want.z) + 1.2);
    if (this.snap) { this.cam.position.copy(want); this.snap = false; } else this.cam.position.lerp(want, 1 - Math.exp(-6 * dt));
    this.cam.lookAt(st.x, st.y + 0.9, st.z);
  }

  update(dt, renderer, scene, camera, race) {
    this.callT -= dt;
    this.uniforms.uBright.value = 0.78 + this.night * 0.55;
    this.uniforms.uFog.value.copy(scene.fog.color); this.uniforms.uFogDensity.value = scene.fog.density;
    let visible = false;
    const view = this.frustum || (this.frustum = new THREE.Frustum()), pv = this.pv || (this.pv = new THREE.Matrix4()), ball = this.ball || (this.ball = new THREE.Sphere());
    view.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const f of this.faces) {
      if (!view.intersectsSphere(ball.set(f.pos, f.radius))) continue;
      const dx = camera.position.x - f.pos.x, dy = camera.position.y - f.pos.y, dz = camera.position.z - f.pos.z;
      if (dx * dx + dy * dy + dz * dz < VIEW_DIST * VIEW_DIST && dx * f.normal.x + dz * f.normal.z > 0) { visible = true; break; }
    }
    if (!race) this.uniforms.uLive.value = 0;
    if (!visible) return;
    this.tOver -= dt; this.tFeed -= dt;
    if (this.tOver <= 0) { this.tOver = 0.1; this.drawClock(race); if ((this.slow = !this.slow)) this.draw(race); }
    if (!race) return;
    this.direct(dt, race);
    if (this.tFeed > 0) return;
    this.tFeed = 1 / FEED_HZ;
    this.film(renderer, scene);
    this.uniforms.uLive.value = 1;
  }

  // the first picture into the feed makes the GPU prepare every material again: get that over before the race
  warm(renderer, scene) {
    this.cam.position.copy(this.faces[0].pos); this.cam.lookAt(this.cam.position.x, this.cam.position.y, this.cam.position.z - 100);
    this.film(renderer, scene);
    this.snap = true;
  }

  film(renderer, scene) {
    const shadowAuto = renderer.shadowMap.autoUpdate, target = renderer.getRenderTarget();
    renderer.shadowMap.autoUpdate = false;                 // reuse this frame's shadows
    for (const f of this.faces) f.face.visible = false;    // a screen can't film itself
    renderer.setRenderTarget(this.rt); renderer.clear(); renderer.render(scene, this.cam);
    for (const f of this.faces) f.face.visible = true;
    renderer.setRenderTarget(target); renderer.shadowMap.autoUpdate = shadowAuto;
  }

  dispose() { this.rt.dispose(); this.overTex.dispose(); }
}
