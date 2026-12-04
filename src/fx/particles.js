// GPU-drawn, CPU-simulated particles: carve spray, powder plumes, landing bursts, boost sparks, fireworks;
// plus falling snow that wraps around the camera.
import * as THREE from 'three';

const VS = `
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
varying float vAlpha; varying vec3 vColor; varying float vHard;
uniform float uScale;
void main(){
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(aSize * uScale / max(0.5, -mv.z), uScale * 0.06);
  vAlpha = aAlpha * smoothstep(0.8, 2.9, -mv.z); vColor = aColor; // never blot out the lens
  vHard = 1.0 - smoothstep(0.1, 0.22, aSize); // small grains are crisp, big puffs are soft mist
  gl_PointSize *= mix(1.0, 0.62, vHard);       // fine enough to read as snow, not as beads
}`;
const FS = `
varying float vAlpha; varying vec3 vColor; varying float vHard;
uniform vec3 uLight;
void main(){
  vec2 c = gl_PointCoord - 0.5; float r = length(c);
  if (r > 0.5) discard;
  // grains are crisp; mist is a faint, ragged puff, never a ball
  float ang = atan(c.y, c.x);
  float ragged = r * (1.0 + 0.22 * sin(ang * 5.0 + vColor.r * 40.0 + gl_PointCoord.x * 3.0) + 0.14 * sin(ang * 9.0 + 2.0));
  float soft = mix(pow(smoothstep(0.52, 0.0, ragged), 2.0) * 0.8, smoothstep(0.5, 0.2, ragged) * 0.92, vHard);
  float shade = mix(0.8 + 0.35 * (0.5 - c.y), 0.9 + 0.5 * (0.3 - c.y - c.x * 0.3), vHard);
  vec3 tint = mix(vec3(0.74, 0.83, 0.98), vec3(1.0), smoothstep(-0.3, 0.25, -c.y));
  gl_FragColor = vec4(vColor * mix(vec3(1.0), tint * shade, vHard) * uLight * mix(0.97, 1.0, vHard), vAlpha * soft);
}`;

class Pool {
  constructor(scene, max, additive) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.life = new Float32Array(max); this.age = new Float32Array(max);
    this.size = new Float32Array(max); this.grow = new Float32Array(max); this.alpha = new Float32Array(max); this.col = new Float32Array(max * 3); this.drag = new Float32Array(max); this.grav = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.aPos); g.setAttribute('aSize', this.aSize); g.setAttribute('aAlpha', this.aAlpha); g.setAttribute('aColor', this.aCol);
    this.uniforms = { uScale: { value: 600 }, uLight: { value: new THREE.Color(1, 1, 1) } };
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: this.uniforms, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
  }
  spawn(x, y, z, vx, vy, vz, life, size, grow, alpha, r, g, b, drag = 1.5, grav = 3) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.life[i] = life; this.age[i] = 0; this.size[i] = size; this.grow[i] = grow; this.alpha[i] = alpha;
    this.col[i * 3] = r; this.col[i * 3 + 1] = g; this.col[i * 3 + 2] = b; this.drag[i] = drag; this.grav[i] = grav;
  }
  update(dt) {
    const sz = this.aSize.array, al = this.aAlpha.array;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {
        const j = --this.n;
        if (i !== j) {
          for (let c = 0; c < 3; c++) { this.p[i * 3 + c] = this.p[j * 3 + c]; this.v[i * 3 + c] = this.v[j * 3 + c]; this.col[i * 3 + c] = this.col[j * 3 + c]; }
          this.life[i] = this.life[j]; this.age[i] = this.age[j]; this.size[i] = this.size[j]; this.grow[i] = this.grow[j]; this.alpha[i] = this.alpha[j]; this.drag[i] = this.drag[j]; this.grav[i] = this.grav[j];
        }
        i--; continue;
      }
      const d = Math.exp(-this.drag[i] * dt);
      this.v[i * 3] *= d; this.v[i * 3 + 1] = this.v[i * 3 + 1] * d - this.grav[i] * dt; this.v[i * 3 + 2] *= d;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      const t = this.age[i] / this.life[i];
      sz[i] = this.size[i] + this.grow[i] * t;
      al[i] = this.alpha[i] * (1 - t) * Math.min(1, t * 8);
    }
    this.points.geometry.setDrawRange(0, this.n);
    this.aPos.needsUpdate = this.aSize.needsUpdate = this.aAlpha.needsUpdate = this.aCol.needsUpdate = true;
  }
}

export class Particles {
  constructor(scene, quality = 1) {
    this.snow = new Pool(scene, Math.round(16000 * quality), false);
    this.glow = new Pool(scene, Math.round(3000 * quality), true);
    this.q = quality;
    this.buildSnowfall(scene);
  }

  buildSnowfall(scene) {
    const n = 16000, pos = new Float32Array(n * 3), seed = new Float32Array(n);
    for (let i = 0; i < n; i++) { pos[i * 3] = Math.random(); pos[i * 3 + 1] = Math.random(); pos[i * 3 + 2] = Math.random(); seed[i] = Math.random(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    this.fallU = { uCam: { value: new THREE.Vector3() }, uTime: { value: 0 }, uBox: { value: 70 }, uAmount: { value: 0 }, uWind: { value: new THREE.Vector2(2, 1) }, uLight: { value: new THREE.Color(1, 1, 1) }, uScale: { value: 600 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.fallU, transparent: true, depthWrite: false,
      vertexShader: `attribute float aSeed; uniform vec3 uCam; uniform float uTime, uBox, uAmount, uScale; uniform vec2 uWind; varying float vA;
        void main(){
          vec3 p = position * uBox;
          p.y -= uTime * (1.2 + aSeed * 0.8);
          p.x += uTime * uWind.x + sin(uTime * 0.7 + aSeed * 20.0) * 0.6;
          p.z += uTime * uWind.y;
          p = mod(p - uCam + uBox * 0.5, uBox) + uCam - uBox * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = (0.05 + aSeed * 0.06) * uScale / max(0.3, -mv.z);
          vA = step(aSeed, uAmount) * smoothstep(uBox * 0.5, uBox * 0.2, length(mv.xyz));
        }`,
      fragmentShader: `uniform vec3 uLight; varying float vA; void main(){ float r = length(gl_PointCoord - 0.5); if (r > 0.5 || vA < 0.01) discard; gl_FragColor = vec4(uLight, vA * smoothstep(0.5, 0.1, r) * 0.9); }`,
    });
    this.fall = new THREE.Points(g, mat); this.fall.frustumCulled = false; this.fall.renderOrder = 6;
    scene.add(this.fall);
  }

  setLight(c, scale) { this.snow.uniforms.uLight.value.copy(c); this.fallU.uLight.value.copy(c); this.snow.uniforms.uScale.value = scale; this.glow.uniforms.uScale.value = scale; this.fallU.uScale.value = scale; }

  // per-rider effects from the physics state
  rider(st, dt, color) {
    const sp = st.speed, rnd = Math.random;
    if (st.mode === 'ground') {
      const fx = Math.sin(st.yaw), fz = Math.cos(st.yaw), rx = Math.cos(st.yaw), rz = -Math.sin(st.yaw);
      const powder = st.surface === 'powder';
      const spray = (Math.abs(st.edge) * sp * 0.6 + (st.skid || 0) * 0.5 + (powder ? sp * 0.6 : 0)) * this.q;
      const n = Math.min(40, spray * dt * 22);
      const side = st.edge >= 0 ? -1 : 1; // spray goes off the outside of the turn
      for (let i = 0; i < n; i++) {
        const tail = (rnd() - 0.6) * 1.4;
        const x = st.x + fx * tail + rx * side * 0.15, z = st.z + fz * tail + rz * side * 0.15;
        const out = 2 + rnd() * 4 + Math.abs(st.edge) * sp * 0.25;
        const vx = rx * side * out + st.vx * 0.25 + (rnd() - 0.5) * 2, vz = rz * side * out + st.vz * 0.25 + (rnd() - 0.5) * 2;
        if (rnd() < 0.78) // crisp grains of snow thrown off the edge, arcing back down
          this.snow.spawn(x, st.y + 0.1, z, vx, 1.8 + rnd() * 3.2 + (powder ? 2.5 : 0), vz, 0.45 + rnd() * 0.5 + (powder ? 0.5 : 0), 0.035 + rnd() * 0.05, 0.02, 0.95, 1, 1, 1, 1.4, 9);
        else // a thin veil of mist behind them
          this.snow.spawn(x, st.y + 0.15, z, vx * 0.6, 0.8 + rnd() * 1.5, vz * 0.6, 0.5 + rnd() * 0.5 + (powder ? 0.8 : 0), 0.22 + rnd() * 0.15, powder ? 1.4 : 0.8, powder ? 0.3 : 0.2, 1, 1, 1, 2.5, 1);
      }
      // hard carves throw a tall fan of snow off the edge; at speed the tail always trails a little
      const carve = (Math.max(0, Math.abs(st.edge) - 0.35) + (st.carve || 0) * 0.45) * Math.min(1, sp / 18);
      const roost = (carve * 420 + Math.max(0, sp - 12) * 2.2) * dt * this.q;
      for (let i = Math.floor(roost + rnd()); i > 0; i--) {
        const tail = -0.45 - rnd() * 0.45, out = (1.5 + rnd() * 3.5) * (0.4 + carve * 2), up = 0.6 + rnd() * (1.2 + carve * 7);
        const x = st.x + fx * tail + rx * side * 0.2, z = st.z + fz * tail + rz * side * 0.2;
        const vx = rx * side * out + st.vx * (0.35 + rnd() * 0.25), vz = rz * side * out + st.vz * (0.35 + rnd() * 0.25);
        const kind = rnd();
        if (kind < 0.6) this.snow.spawn(x, st.y + 0.08, z, vx, up, vz, 0.5 + rnd() * 0.45, 0.025 + rnd() * 0.04, 0.01, 0.95, 1, 1, 1, 1.1, 9);
        else if (kind < 0.82) this.snow.spawn(x, st.y + 0.1, z, vx * 0.8, up * 0.8, vz * 0.8, 0.35 + rnd() * 0.35, 0.09 + rnd() * 0.06, 0.03, 0.85, 1, 1, 1, 1.6, 8);
        else this.snow.spawn(x, st.y + 0.2, z, vx * 0.55, up * 0.5, vz * 0.55, 0.55 + rnd() * 0.6, 0.4, 1.5 + carve * 1.8, 0.2 + carve * 0.26, 0.97, 0.98, 1, 2.2, 1);
      }
      if (powder && sp > 6 && rnd() < dt * 18 * this.q) this.snow.spawn(st.x - fx * 0.8, st.y + 0.4, st.z - fz * 0.8, st.vx * 0.1, 1 + rnd(), st.vz * 0.1, 2.2, 0.8, 3.5, 0.45, 1, 1, 1, 0.8, -0.1);
    }
    // and a cyan wake for a moment afterwards
    if (st.padT > 0 && st.mode !== 'crash') {
      for (let i = Math.floor(dt * 90 * st.padT * this.q + rnd()); i > 0; i--) this.glow.spawn(st.x + (rnd() - 0.5) * 0.7, st.y + 0.1 + rnd() * 0.5, st.z + (rnd() - 0.5) * 0.7, st.vx * 0.55, rnd(), st.vz * 0.55, 0.3 + rnd() * 0.25, 0.08, -0.05, 0.8 * st.padT, 0.3, 1.0, 1.5, 2, -0.3);
    }
    if (st.boosting) {
      const n = Math.ceil(dt * (st.superT > 0 ? 160 : 70) * this.q);
      for (let i = 0; i < n; i++) this.glow.spawn(st.x + (rnd() - 0.5) * 0.5, st.y + 0.3 + rnd() * 0.9, st.z + (rnd() - 0.5) * 0.5, -st.vx * 0.15 + (rnd() - 0.5) * 2, rnd() * 1.5, -st.vz * 0.15 + (rnd() - 0.5) * 2, 0.35 + rnd() * 0.25, 0.065, -0.04, 0.75, color.r * 1.6, color.g * 1.6, color.b * 1.6, 2, -0.5);
    }
    if (st.mode === 'rail' && rnd() < 0.7) this.glow.spawn(st.x, st.y, st.z, (rnd() - 0.5) * 3, rnd() * 3, (rnd() - 0.5) * 3, 0.3, 0.06, 0, 1, 0.8, 0.95, 1.4, 1, 9);
  }

  // a ring of sparks thrown up as a rider crosses onto a boost pad
  padBurst(st) {
    for (let i = 0; i < 46 * this.q; i++) {
      const a = Math.random() * 6.28, out = 1.5 + Math.random() * 3.5;
      this.glow.spawn(st.x, st.y + 0.2, st.z, Math.cos(a) * out + st.vx * 0.7, 0.6 + Math.random() * 3, Math.sin(a) * out + st.vz * 0.7, 0.35 + Math.random() * 0.35, 0.07 + Math.random() * 0.06, -0.03, 0.9, 0.35, 1.1, 1.5, 1.2, 2);
    }
  }

  burst(x, y, z, n, power, vx = 0, vz = 0) {
    for (let i = 0; i < n * 0.8 * this.q; i++) {
      const a = Math.random() * 6.28, sp = power * (0.4 + Math.random() * 0.8), mist = Math.random() < 0.25;
      this.snow.spawn(x, y + 0.1, z, Math.cos(a) * sp + vx * 0.3, 1 + Math.random() * power * 0.6, Math.sin(a) * sp + vz * 0.3,
        0.45 + Math.random() * 0.5, mist ? 0.25 + Math.random() * 0.12 : 0.04 + Math.random() * 0.05, mist ? 0.7 : 0.02, mist ? 0.25 : 0.95, 1, 1, 1, mist ? 2.6 : 1.5, mist ? 1.5 : 8);
    }
  }

  // paper streamers blasted up and inward from a cannon
  confetti(x, y, z, dx, dz) {
    const c = new THREE.Color();
    for (let i = 0; i < 220 * this.q; i++) {
      c.setHSL(Math.random(), 0.85, 0.55);
      const up = 9 + Math.random() * 9, in_ = 2 + Math.random() * 9;
      this.snow.spawn(x, y, z, dx * in_ + (Math.random() - 0.5) * 5, up, dz * in_ + (Math.random() - 0.5) * 5, 2.2 + Math.random() * 1.6, 0.07 + Math.random() * 0.06, 0, 1, c.r, c.g, c.b, 1.3, 4.5);
    }
  }

  firework(x, y, z) {
    const c = new THREE.Color().setHSL(Math.random(), 0.9, 0.6);
    for (let i = 0; i < 90; i++) {
      const u = Math.random() * 2 - 1, a = Math.random() * 6.28, r = Math.sqrt(1 - u * u), s = 9 + Math.random() * 4;
      this.glow.spawn(x, y, z, r * Math.cos(a) * s, u * s, r * Math.sin(a) * s, 1.4 + Math.random() * 0.6, 0.5, -0.3, 1, c.r * 3, c.g * 3, c.b * 3, 1.2, 4);
    }
  }

  update(dt, camPos, weather, time) {
    this.snow.update(dt); this.glow.update(dt);
    this.fallU.uCam.value.copy(camPos); this.fallU.uTime.value = time; this.fallU.uAmount.value = Math.min(1, weather.snow * 0.75);
    this.fallU.uWind.value.set(1 + weather.snow * 4, weather.snow * 2);
    this.fall.visible = weather.snow > 0;
  }
}
