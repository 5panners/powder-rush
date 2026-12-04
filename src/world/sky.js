// Sky dome (gradient atmosphere, sun and moon, stars, Milky Way, clouds, ray-marched aurora),
// time-of-day lighting, fog and an environment map for reflections.
import * as THREE from 'three';
import { clamp, lerp, smoothstep } from '../util/math.js';

const C = (h) => new THREE.Color(h);
// keyframes by hour of day
const KEYS = [
  { h: 0.0, zen: 0x02060f, hor: 0x0b1830, sun: 0x9fb4e0, si: 0.55, sky: 0x2e4a7c, gnd: 0x0b1222, ai: 0.62, fog: 0x0c1628, exp: 1.25 },
  { h: 5.2, zen: 0x050c1f, hor: 0x1a2747, sun: 0x9fb4e0, si: 0.36, sky: 0x2c3f6a, gnd: 0x0c1324, ai: 0.6, fog: 0x18233d, exp: 1.2 },
  { h: 6.6, zen: 0x24407a, hor: 0xe7a6b4, sun: 0xffb08a, si: 1.3, sky: 0x6f8fc8, gnd: 0x2c3553, ai: 0.75, fog: 0xa9a8c6, exp: 0.95 },
  { h: 8.2, zen: 0x2c6cd6, hor: 0xb8d2f0, sun: 0xffe3c4, si: 2.6, sky: 0x8fb4e8, gnd: 0x5b6577, ai: 0.8, fog: 0xbdd2ec, exp: 0.82 },
  { h: 11.5, zen: 0x1c5fd6, hor: 0xa9cbf2, sun: 0xfff6ea, si: 3.3, sky: 0x95bdf2, gnd: 0x6b7385, ai: 0.85, fog: 0xc1d8f2, exp: 0.72 },
  { h: 15.5, zen: 0x2462cc, hor: 0xb3cdec, sun: 0xfff0dc, si: 3.0, sky: 0x92b6e8, gnd: 0x666c7c, ai: 0.82, fog: 0xc2d4ea, exp: 0.75 },
  { h: 17.3, zen: 0x3462b0, hor: 0xf6c48c, sun: 0xffb874, si: 2.6, sky: 0x93a8cc, gnd: 0x6b5d55, ai: 0.85, fog: 0xe2c6a6, exp: 0.8 },
  { h: 18.6, zen: 0x2a3d78, hor: 0xf08a6a, sun: 0xff6a3c, si: 1.4, sky: 0x6c7cb4, gnd: 0x3c3448, ai: 0.7, fog: 0xc58a86, exp: 0.95 },
  { h: 19.6, zen: 0x101c42, hor: 0x5a5a86, sun: 0x9fb4e0, si: 0.3, sky: 0x3c5084, gnd: 0x161a2c, ai: 0.62, fog: 0x3a4062, exp: 1.15 },
  { h: 21.0, zen: 0x030916, hor: 0x0e1c36, sun: 0x9fb4e0, si: 0.55, sky: 0x2e4a7c, gnd: 0x0b1222, ai: 0.62, fog: 0x0e1a2e, exp: 1.25 },
  { h: 24.0, zen: 0x02060f, hor: 0x0b1830, sun: 0x9fb4e0, si: 0.55, sky: 0x2e4a7c, gnd: 0x0b1222, ai: 0.62, fog: 0x0c1628, exp: 1.25 },
];

import { MIST } from './atmosphere.js';

// where the sun stands by hour: kept low and out over the course at dawn and dusk, so it shines back through the mist
const SUN_PATH = [[0, -0.9, 0.3], [5.2, -0.12, -0.42], [6.6, 0.16, -0.12], [8.2, 0.34, -0.5], [11, 0.6, 0.62], [12, 0.8, 0.75], [15.5, 0.52, 0.85], [17.3, 0.17, 0.3], [18.6, 0.075, 0.22], [19.6, -0.12, 0.3], [24, -0.9, 0.3]]; // hour, elevation, azimuth
// mist density by hour
const MIST_BY_HOUR = [[0, 0.0014], [5.2, 0.002], [6.6, 0.0027], [8.2, 0.0016], [11.5, 0.00055], [15.5, 0.0007], [17.3, 0.0017], [18.6, 0.002], [21, 0.0013], [24, 0.0014]];
const along = (table, h, col) => {
  let i = 0; while (i < table.length - 2 && h > table[i + 1][0]) i++;
  const a = table[i], b = table[i + 1];
  return a[col] + (b[col] - a[col]) * Math.min(1, Math.max(0, (h - a[0]) / (b[0] - a[0] || 1)));
};

const VERT = `varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const FRAG = `
precision highp float;
varying vec3 vDir;
uniform vec3 uSunDir, uMoonDir, uZen, uHor, uSunCol, uGround, uCloudLit, uCloudShade;
uniform float uSunVis, uNight, uAurora, uTime, uCloud; uniform vec2 uAurDir;
uniform vec3 uFogCol; uniform vec4 uMistA, uMistB; uniform float uHaze;
float h31(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float a=.5, s=0.; for(int i=0;i<5;i++){ s+=a*vn(p); p=p*2.03+vec2(17.1,9.2); a*=.5; } return s; }
float fbm3(vec2 p){ float a=.5, s=0.; for(int i=0;i<3;i++){ s+=a*vn(p); p=p*2.1+vec2(3.1,7.7); a*=.5; } return s; }
void main(){
  vec3 v = normalize(vDir);
  float y = v.y;
  float t = pow(clamp(y, 0., 1.), 0.45);
  vec3 col = mix(uHor, uZen, t);
  float mu = dot(v, uSunDir);
  float low = 1.0 - smoothstep(0.0, 0.45, uSunDir.y);
  col += uSunCol * (pow(max(mu,0.),6.)*(0.18+0.5*low) + pow(max(mu,0.),48.)*0.6) * uSunVis * (1.0 - t*0.5);
  col += uSunCol * 0.22 * low * pow(max(mu*0.5+0.5, 0.), 3.) * (1.0 - t) * uSunVis;
  col += uSunCol * smoothstep(0.99955, 0.9998, mu) * 30.0 * uSunVis * smoothstep(-0.02, 0.01, y);
  // night sky
  if (uNight > 0.01) {
    vec3 q = v * 420.0; vec3 c = floor(q); float h = h31(c);
    vec3 f = fract(q) - 0.5;
    float star = step(0.9955, h) * smoothstep(0.32, 0.0, length(f)) * (0.55 + 0.45 * sin(uTime * (2.0 + h * 5.0) + h * 80.0));
    star *= mix(0.4, 2.2, fract(h * 97.0));
    vec3 nM = normalize(vec3(0.35, 0.55, 0.75));
    float band = exp(-pow(dot(v, nM) * 4.2, 2.0));
    float mw = band * smoothstep(0.35, 0.8, fbm(v.xz * 7.0 + v.y * 3.0)) ;
    float hz = smoothstep(0.0, 0.18, y);
    col += (vec3(1.0, 0.97, 0.92) * star + vec3(0.55, 0.62, 0.85) * mw * 0.22 + vec3(0.6,0.65,0.8) * band * 0.04) * uNight * hz;
    float mm = dot(v, uMoonDir);
    float disk = smoothstep(0.99935, 0.99955, mm);
    float crater = 0.82 + 0.18 * vn((v.xz - uMoonDir.xz) * 900.0);
    col += vec3(0.92, 0.94, 1.0) * disk * 6.0 * crater * uNight;
    col += vec3(0.55, 0.62, 0.85) * (pow(max(mm, 0.), 90.) * 0.35 + pow(max(mm,0.), 8.) * 0.05) * uNight;
  }
  float cover = 0.0; // how much of the sun's light this part of the sky holds back
  // clouds on a high plane
  if (y > 0.0 && uCloud > 0.01) {
    vec2 p = v.xz / (y + 0.06) * 1.4 + vec2(uTime * 0.012, uTime * 0.004);
    float n = fbm(p * 0.55);
    float cov = smoothstep(1.02 - uCloud * 0.75, 1.25 - uCloud * 0.6, n + 0.25);
    float lit = clamp(0.55 + 0.45 * dot(normalize(vec3(v.x, 0.0, v.z)), normalize(vec3(uSunDir.x, 0.0, uSunDir.z))), 0., 1.);
    vec3 cc = mix(uCloudShade, uCloudLit, lit * (0.6 + 0.4 * (1.0 - fbm(p * 1.3 + 4.0))));
    cc += uSunCol * pow(max(mu, 0.), 10.) * 0.6 * uSunVis;
    col = mix(col, cc, cov * smoothstep(0.0, 0.1, y) * 0.92);
    cover = cov * smoothstep(0.0, 0.1, y) * 0.75;
  }
  // high cirrus: thin, wind-stretched wisps that catch the sun even in clear weather
  if (y > 0.0) {
    vec2 cp = v.xz / (y + 0.12) * 0.55 + vec2(uTime * 0.004, 0.0);
    float ci = fbm(vec2(cp.x * 0.5, cp.y * 3.2) + fbm3(cp * 1.3) * 1.6);
    float cir = smoothstep(0.56, 0.86, ci) * (0.3 + 0.35 * uCloud) * smoothstep(0.03, 0.3, y) * (1.0 - uNight * 0.75);
    vec3 cic = mix(uCloudLit, vec3(1.0), 0.35) + uSunCol * pow(max(mu, 0.), 6.) * 0.7 * uSunVis;
    col = mix(col, cic, cir * 0.55);
  }
  // aurora: ray-march through a curtain layer
  if (uAurora > 0.01 && y > 0.02) {
    vec3 acc = vec3(0.);
    float tt = uTime * 0.06;
    float jit = h21(gl_FragCoord.xy + fract(uTime) * 61.0); // dithered start hides the march steps
    for (int i = 0; i < 22; i++) {
      float fi = (float(i) + jit) / 22.0;
      float hgt = 1.0 + fi * 2.4;
      vec2 pt = v.xz * (hgt / max(y, 0.035)) * 0.7;
      float warp = fbm3(pt * 0.12 + vec2(tt, -tt * 0.6)) * 6.0;
      float g = pt.y * 0.55 + sin(pt.x * 0.18 + tt * 2.0) * 1.6 + warp;
      float band = pow(1.0 - abs(sin(g)), 10.0) + 0.6 * pow(1.0 - abs(sin(g * 0.5 + 1.3)), 16.0);
      float rays = 0.45 + 0.55 * vn(vec2(pt.x * 2.2 + pt.y * 1.1 + warp * 3.0, tt * 4.0)) * (0.7 + 0.3 * vn(vec2(pt.x * 9.0 + warp * 5.0, tt * 9.0)));
      float pulse = 0.65 + 0.35 * sin(uTime * 0.21 + pt.x * 0.05 + warp);
      vec3 ac = mix(vec3(0.08, 1.0, 0.45), vec3(0.75, 0.12, 0.65), smoothstep(0.25, 1.0, fi));
      acc += ac * band * rays * pulse * pow(1.0 - fi, 1.4) * smoothstep(0.0, 0.12, fi + 0.02);
    }
    float aim = 0.3 + 0.7 * smoothstep(-0.3, 0.7, dot(normalize(v.xz + 1e-4), uAurDir)); // strongest down the valley, where riders look
    col += acc * 0.26 * aim * uAurora * smoothstep(0.0, 0.22, y) * (0.3 + 0.7 * uNight);
  }
  col = mix(col, uGround, smoothstep(0.0, -0.12, y));
  // mist lying along the horizon, glowing toward the sun like the mist in front of the mountains
  {
    float m2 = max(mu, 0.0); m2 *= m2; float m6 = m2 * m2 * m2;
    vec3 hz = mix(uFogCol, uMistB.rgb, clamp(m6 * uMistA.w, 0.0, 0.9)) + uMistB.rgb * (m6 * m6 * m6 * m6 * uMistA.w * 0.5);
    col = mix(col, hz, exp(-abs(y + 0.02) * 11.0) * uHaze);
  }
  gl_FragColor = vec4(col, cover); // alpha is the sun-shaft mask: 0 open sky
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class SkySystem {
  constructor(scene, renderer, shared) {
    this.scene = scene; this.renderer = renderer; this.shared = shared;
    this.hour = 11; this.cycle = false; this.weather = { snow: 0, fog: 1, cloud: 0.25 }; this.auroraSetting = 1;
    this.uniforms = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
      uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunCol: { value: new THREE.Color() },
      uGround: { value: new THREE.Color() }, uCloudLit: { value: new THREE.Color() }, uCloudShade: { value: new THREE.Color() },
      uSunVis: { value: 1 }, uNight: { value: 0 }, uAurora: { value: 0 }, uTime: { value: 0 }, uCloud: { value: 0.3 }, uAurDir: { value: new THREE.Vector2(0, 1) },
      uFogCol: { value: new THREE.Color() }, uMistA: { value: MIST.a }, uMistB: { value: MIST.b }, uHaze: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: this.uniforms, side: THREE.BackSide, depthWrite: false, fog: false });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), mat);
    this.dome.renderOrder = 100;   // after the scenery (it sits at the far plane), so hidden sky is never shaded
    this.dome.frustumCulled = false;
    scene.add(this.dome);

    this.sun = new THREE.DirectionalLight(0xffffff, 3);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera; sc.left = -60; sc.right = 60; sc.top = 60; sc.bottom = -60; sc.near = 1; sc.far = 600;
    this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.04;
    scene.add(this.sun, this.sun.target);
    this.hemi = new THREE.HemisphereLight(0x9fc0ff, 0x556070, 0.8);
    scene.add(this.hemi);
    this.fog = new THREE.FogExp2(0xc0d8f0, 0.0001);
    scene.fog = this.fog;
    this.exposure = 0.8;
    this.night = 0;
    // environment map: a small scene holding a copy of the dome
    this.envScene = new THREE.Scene();
    this.envDome = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
    this.envScene.add(this.envDome);
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.lastEnvHour = -99; this.envRT = null;
    this.apply(true);
  }

  setPreset(preset) { this.hour = preset.hour; this.cycle = !!preset.cycle; this.apply(true); }
  setWeather(w) { this.weather = w; this.apply(true); }
  setAurora(a) { this.auroraSetting = a; }

  key(hour) {
    let a = KEYS[0], b = KEYS[1];
    for (let i = 0; i < KEYS.length - 1; i++) if (hour >= KEYS[i].h && hour <= KEYS[i + 1].h) { a = KEYS[i]; b = KEYS[i + 1]; break; }
    const t = smoothstep(0, 1, (hour - a.h) / (b.h - a.h || 1));
    const mix = (p, q) => C(p).lerp(C(q), t);
    return { zen: mix(a.zen, b.zen), hor: mix(a.hor, b.hor), sun: mix(a.sun, b.sun), si: lerp(a.si, b.si, t), sky: mix(a.sky, b.sky), gnd: mix(a.gnd, b.gnd), ai: lerp(a.ai, b.ai, t), fog: mix(a.fog, b.fog), exp: lerp(a.exp, b.exp, t) };
  }

  apply(force = false) {
    const h = ((this.hour % 24) + 24) % 24;
    const k = this.key(h);
    let el = along(SUN_PATH, h, 1);
    let az = along(SUN_PATH, h, 2);
    const ov = this.override;
    if (ov && el > 0) { el = Math.max(el, ov.el * smoothstep(0, 0.07, el)); az = ov.az; }
    const sunDir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();
    const mel = Math.max(0.35, -el * 0.75 + 0.2);
    const maz = ((h - 12) / 12) * Math.PI + 0.9; // the moon keeps its own course
    const moonDir = new THREE.Vector3(-Math.sin(maz + 0.6) * Math.cos(mel), Math.sin(mel), -Math.cos(maz + 0.6) * Math.cos(mel)).normalize();
    const night = smoothstep(0.02, -0.16, el);
    this.night = night;
    const w = this.weather, overcast = clamp(w.cloud - 0.4, 0, 1) / 0.6;
    const u = this.uniforms;
    u.uSunDir.value.copy(sunDir); u.uMoonDir.value.copy(moonDir);
    const grey = (c, amt) => c.clone().lerp(new THREE.Color(c.r * 0.3 + c.g * 0.59 + c.b * 0.11, c.r * 0.3 + c.g * 0.59 + c.b * 0.11, c.r * 0.3 + c.g * 0.59 + c.b * 0.11), amt);
    u.uZen.value.copy(grey(k.zen, overcast * 0.8)); u.uHor.value.copy(grey(k.hor, overcast * 0.6));
    u.uSunCol.value.copy(k.sun); u.uSunVis.value = smoothstep(-0.06, 0.02, el) * (1 - overcast * 0.85);
    u.uGround.value.copy(k.fog).multiplyScalar(0.7);
    u.uNight.value = night * (1 - overcast * 0.9);
    u.uCloud.value = w.cloud;
    u.uCloudLit.value.copy(k.hor).lerp(new THREE.Color(1, 1, 1), 0.5 - night * 0.4).multiplyScalar(1 - night * 0.8);
    u.uCloudShade.value.copy(k.zen).lerp(k.hor, 0.5).multiplyScalar(0.75);
    u.uAurora.value = night * this.auroraSetting * (1 - overcast);
    // light: sun by day, moon by night
    const useMoon = el < -0.05;
    this.lightDir = useMoon ? moonDir : sunDir;
    this.sun.color.copy(useMoon ? new THREE.Color(0x9fb4e0) : k.sun);
    this.sun.intensity = (useMoon ? k.si * 2.1 : k.si * smoothstep(-0.05, 0.08, el)) * (1 - overcast * 0.85); // a bright full moon
    this.hemi.color.copy(k.sky);
    const fill = this.override?.fill || 1;
    if (this.override?.bounce && night < 0.5) this.hemi.groundColor.lerp(new THREE.Color(this.override.bounce), 0.6);   // light thrown back off warm rock this.hemi.groundColor.copy(k.gnd); this.hemi.intensity = k.ai * (1 + overcast * 0.9) * (1 + night * 0.45) * fill;
    this.fog.color.copy(grey(k.fog, overcast * 0.6));
    // snowfall closes the view in fast: density grows faster than the weather's fog factor, capped so the course stays readable
    this.fog.density = Math.min(0.0035, 0.000085 * Math.pow(w.fog, 2.4));
    u.uHor.value.lerp(this.fog.color, overcast * 0.75);
    this.exposure = k.exp * (1 + night * 0.18);
    // scattering: strong warm glow round a low sun, a faint one round a high sun or the moon
    const lowSun = 1 - smoothstep(0.12, 0.6, el), clear = 1 - overcast * 0.85;
    MIST.a.set([this.lightDir.x, this.lightDir.y, this.lightDir.z, (useMoon ? 0.25 : 0.3 + 0.55 * lowSun) * clear]);
    const glow = useMoon ? new THREE.Color(0x4c6396).multiplyScalar(0.5) : k.sun.clone().lerp(k.hor, 0.25).multiplyScalar(1.05 + 0.4 * lowSun);
    MIST.b.set([glow.r, glow.g, glow.b, Math.max(along(MIST_BY_HOUR, h, 1), this.override?.mist || 0) * (w.fog > 1 ? 0.7 : 1)]);
    u.uFogCol.value.copy(this.fog.color);
    u.uHaze.value = (0.45 + 0.4 * lowSun) * (1 - night * 0.65);
    this.lowSun = lowSun;
    this.shared.uSunColor.value.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.5);
    if (force || Math.abs(h - this.lastEnvHour) > 0.25) this.updateEnv(h);
  }

  updateEnv(h) {
    this.lastEnvHour = h;
    const rt = this.pmrem.fromScene(this.envScene, 0, 0.1, 200);
    if (this.envRT) this.envRT.dispose();
    this.envRT = rt; this.scene.environment = rt.texture;
  }

  // half-width of the area around the rider that gets sun shadows; wider reaches further but softens them
  setShadowDistance(d) {
    const sc = this.sun.shadow.camera;
    sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d; sc.far = 400 + d * 4; sc.updateProjectionMatrix();
    this.sun.shadow.normalBias = 0.04 * Math.max(1, d / 60);
    this.shadowDist = d;
  }

  update(dt, camera, focus) {
    this.uniforms.uTime.value += dt;
    if (this.cycle) { this.hour = (this.hour + (dt * 24) / 1200) % 24; this.apply(); }
    this.dome.position.copy(camera.position);
    // the mist's top sits a little under the rider, so valleys ahead fill with it and the course stays clear
    const top = focus.y + (this.override ? this.override.mistTop : -24);
    MIST.c[0] = Math.abs(top - MIST.c[0]) > 60 || !dt ? top : MIST.c[0] + (top - MIST.c[0]) * Math.min(1, dt * 2);
    MIST.c[1] = this.uniforms.uTime.value;
    const L = this.lightDir;
    const sd = 250 + (this.shadowDist || 60) * 1.5;
    this.sun.position.set(focus.x + L.x * sd, focus.y + L.y * sd, focus.z + L.z * sd);
    this.sun.target.position.set(focus.x, focus.y, focus.z);
    this.shared.uSunView.value.copy(L).transformDirection(camera.matrixWorldInverse);
  }
}
