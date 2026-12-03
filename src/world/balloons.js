// Hot-air balloons drifting over the valley: gored envelopes in bold patterns, wicker baskets, rigging and
// burners that fire at random, lighting the envelope from inside with a flickering flame and a roar.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/math.js';

const PALETTES = [
  [0xe63946, 0xffd23f, 0xf4f4f0], [0x1456a8, 0x4fc3f7, 0xf4f4f0], [0x7b2cbf, 0xff7f11, 0xffd23f],
  [0x12906a, 0xf4f4f0, 0xffd23f], [0xff4f7b, 0x2b2d6e, 0xf4f4f0], [0xff7f11, 0xd62828, 0x20242b],
];
const GORES = 20;

// profile from the mouth (y = 0) to the crown, radius 1 at the widest
const PROFILE = [[0.2, 0], [0.34, 0.14], [0.56, 0.38], [0.78, 0.66], [0.93, 0.96], [1.0, 1.28], [0.97, 1.6], [0.84, 1.9], [0.6, 2.12], [0.32, 2.25], [0.001, 2.3]];

function envelope(palette, pattern) {
  const base = new THREE.LatheGeometry(PROFILE.map(([r, y]) => new THREE.Vector2(r, y)), GORES * 3);
  // puff each gore out a little between its seams
  const p = base.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i), a = Math.atan2(x, z);
    const k = 1 + 0.035 * Math.abs(Math.sin(a * GORES * 0.5));
    p.setX(i, x * k); p.setZ(i, z * k);
  }
  base.computeVertexNormals();
  const g = base.toNonIndexed(), q = g.attributes.position, col = new Float32Array(q.count * 3), c = new THREE.Color();
  for (let f = 0; f < q.count; f += 3) {
    const cx = (q.getX(f) + q.getX(f + 1) + q.getX(f + 2)) / 3, cy = (q.getY(f) + q.getY(f + 1) + q.getY(f + 2)) / 3, cz = (q.getZ(f) + q.getZ(f + 1) + q.getZ(f + 2)) / 3;
    const gore = Math.floor(((Math.atan2(cx, cz) + Math.PI) / (Math.PI * 2)) * GORES) % GORES;
    let k = pattern === 0 ? gore % 3 : pattern === 1 ? (gore + Math.floor(cy * 3.4)) % 2 : (cy > 1.05 && cy < 1.5 ? 2 : gore % 2);
    c.setHex(palette[k]);
    for (let v = 0; v < 3; v++) col.set([c.r, c.g, c.b], (f + v) * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.deleteAttribute('uv');
  return g;
}

function gondola() {
  const parts = [];
  const add = (g, color, x, y, z, rx = 0, rz = 0) => {
    const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv');
    n.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, 0, rz)), new THREE.Vector3(1, 1, 1)));
    const c = new THREE.Color(color), a = new Float32Array(n.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) a.set([c.r, c.g, c.b], i);
    n.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(n);
  };
  add(new THREE.BoxGeometry(2.2, 1.5, 2.2), 0x7a5230, 0, -3.8, 0);
  for (const y of [-4.5, -3.05]) add(new THREE.BoxGeometry(2.35, 0.16, 2.35), 0x3d2817, 0, y, 0);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) add(new THREE.CylinderGeometry(0.045, 0.045, 3.5, 4), 0x2a2420, x * 1.35, -1.55, z * 1.35, z * 0.19, -x * 0.19);
  add(new THREE.CylinderGeometry(0.35, 0.45, 0.4, 10), 0x8d949e, 0, -1.2, 0);
  for (const x of [-0.5, 0.5]) add(new THREE.CapsuleGeometry(0.25, 0.7, 4, 8), [0xe63946, 0x1456a8][x > 0 ? 1 : 0], x, -2.65, 0);
  return mergeGeometries(parts);
}

// fabric lit from inside: brightest above the burner, tinted by each panel's own colour
function glowMaterial(base, uniforms, height) {
  const m = new THREE.MeshStandardMaterial(base);
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvUp = position.y;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uBurn, uNight; varying float vUp;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
{
  float up = ${height};
  vec3 firelight = vec3(1.0, 0.5, 0.18);
  totalEmissiveRadiance += (diffuseColor.rgb * 0.9 + 0.07) * firelight * (uBurn * (0.8 + uNight * 0.7) * up + uNight * 0.03);
}`);
  };
  m.customProgramCacheKey = () => 'balloon-glow-' + height;
  return m;
}

function haloTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,225,160,1)'); g.addColorStop(0.25, 'rgba(255,150,60,0.55)'); g.addColorStop(1, 'rgba(255,90,20,0)');
  x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

// a teardrop of flame, one unit tall, its foot at the origin
const flameShape = (r) => new THREE.LatheGeometry([[0.001, 0], [0.6, 0.08], [1, 0.25], [0.82, 0.48], [0.46, 0.74], [0.001, 1]].map(([a, b]) => new THREE.Vector2(a * r, b)), 12);

export class Balloons {
  constructor(track, group) {
    const t = track, rand = mulberry32(t.def.seed + 71);
    const basket = gondola();
    const outerG = flameShape(0.75), coreG = flameShape(0.34);
    const additive = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
    const outerM = additive(new THREE.Color(4.2, 1.7, 0.35), 0.85), coreM = additive(new THREE.Color(2.2, 3.2, 6.0), 0.9);
    const haloT = haloTexture();
    this.night = 0; this.nightU = { value: 0 }; this.onBurn = null;
    const n = 8;
    this.list = [];
    for (let i = 0; i < n; i++) {
      const s = 160 + (i + rand() * 0.6) * ((t.L + 60) / n), d = (rand() - 0.5) * 100;
      const p = t.pointSD(s, d), y = t.heightAt(p.x, p.z) + 34 + rand() * 60;
      const g = new THREE.Group(); g.position.set(p.x, y, p.z);
      const size = 5.5 + rand() * 2.5;
      const burnU = { uBurn: { value: 0 }, uNight: this.nightU };
      const env = new THREE.Mesh(envelope(PALETTES[i % PALETTES.length], i % 3), glowMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }, burnU, 'mix(1.0, 0.18, smoothstep(0.0, 2.1, vUp))'));
      env.scale.setScalar(size); g.add(env);
      g.add(new THREE.Mesh(basket, glowMaterial({ vertexColors: true, roughness: 0.8 }, burnU, 'smoothstep(-4.8, -2.0, vUp) * 0.8')));
      const flame = new THREE.Group(); flame.position.y = -1.0; flame.visible = false;
      flame.add(new THREE.Mesh(outerG, outerM), new THREE.Mesh(coreG, coreM)); g.add(flame);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: haloT, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.position.y = 0.2; halo.visible = false; g.add(halo);
      g.userData.dynamic = true; group.add(g);
      this.list.push({ g, flame, halo, burnU, x: p.x, y, z: p.z, ph: rand() * 20, spin: (rand() - 0.5) * 0.06, wait: 0.5 + rand() * 9, burn: 0, glow: 0, puffs: 0 });
    }
  }

  setNight(n) { this.night = n; this.nightU.value = n; }

  // each pilot fires when they please: usually one pull of the valve, sometimes a quick run of short ones
  schedule(b, dt, camera) {
    if (b.burn > 0) { b.burn -= dt; if (b.burn <= 0) { b.burn = 0; if (b.puffs > 0) b.wait = 0.2 + Math.random() * 0.3; else b.wait = 3 + Math.random() * 13; } return; }
    b.wait -= dt;
    if (b.wait > 0) return;
    if (b.puffs > 0) b.puffs--; else if (Math.random() < 0.3) b.puffs = 1 + Math.floor(Math.random() * 2);
    b.burn = b.puffs > 0 ? 0.35 + Math.random() * 0.4 : 0.7 + Math.random() * 2.2;
    if (this.onBurn && camera) this.onBurn(b.g.position, b.burn, camera);
  }

  update(dt, time, camera = null) {
    for (const b of this.list) {
      b.g.position.set(b.x + Math.sin(time * 0.045 + b.ph) * 14, b.y + Math.sin(time * 0.21 + b.ph) * 2.2, b.z + Math.cos(time * 0.037 + b.ph) * 14);
      b.g.rotation.set(Math.sin(time * 0.5 + b.ph) * 0.025, b.g.rotation.y + b.spin * dt, Math.cos(time * 0.43 + b.ph) * 0.025);
      this.schedule(b, dt, camera);
      const on = b.burn > 0;
      b.glow += ((on ? 1 : 0) - b.glow) * Math.min(1, dt * (on ? 14 : 3.5));   // fabric keeps glowing a moment after
      const flicker = 0.82 + Math.random() * 0.36;
      b.burnU.uBurn.value = b.glow * (on ? flicker : 1);
      b.flame.visible = on;
      if (on) b.flame.scale.set(0.85 + Math.random() * 0.3, 3.2 * flicker * Math.min(1, b.glow * 1.6), 0.85 + Math.random() * 0.3);
      b.halo.visible = b.glow > 0.02;
      b.halo.material.opacity = b.burnU.uBurn.value * (0.4 + this.night * 0.15);
      b.halo.scale.setScalar(4.5 + this.night * 3.5 + (flicker - 1) * 3);
    }
  }
}
