// Boost pads: a dark glassy strip with energy chevrons running down it, curtains of light along both
// edges and sparks lifting off. Everything is animated in the shaders from one clock, and leaves
// framebuffer alpha alone (it is the sun-shaft mask).
import * as THREE from 'three';
import { mulberry32 } from '../util/math.js';

const blend = (additive) => ({
  transparent: true, depthWrite: false, blending: THREE.CustomBlending,
  blendSrc: THREE.SrcAlphaFactor, blendDst: additive ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor,
  blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
});

// uv: x across the pad (0..1), y metres from its start. aLen: the pad's length
const VS = `attribute float aLen; varying vec2 vUv; varying float vLen; varying float vDist;
void main(){
  vUv = uv; vLen = aLen;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const STRIP = `uniform float uTime; varying vec2 vUv; varying float vLen; varying float vDist;
void main(){
  float x = abs(vUv.x - 0.5) * 2.0, y = vUv.y;
  float ends = smoothstep(0.0, 1.2, y) * smoothstep(0.0, 1.8, vLen - y);
  // chevrons pointing and running down the hill, with a soft tail behind each
  float c = fract((y + x * 1.5) / 3.4 - uTime * 2.1);
  float chev = smoothstep(0.52, 0.6, c) * smoothstep(0.86, 0.78, c) * smoothstep(0.88, 0.7, x);
  float tail = smoothstep(0.1, 0.55, c) * step(c, 0.55) * smoothstep(0.88, 0.5, x);
  float rail = smoothstep(0.82, 0.9, x) * smoothstep(1.0, 0.94, x);
  float surge = pow(max(0.0, 1.0 - abs(fract(y / vLen * 0.8 - uTime * 0.9) - 0.5) * 5.0), 2.0);
  vec3 col = vec3(0.01, 0.09, 0.22) + vec3(0.0, 0.25, 0.42) * tail + vec3(0.0, 0.5, 0.7) * surge * 0.6;
  col = mix(col, vec3(0.25, 0.95, 1.0) + vec3(0.7, 0.2, 0.15) * surge, chev);
  col = mix(col, vec3(0.45, 1.0, 1.0), rail);
  float a = max(max(chev, rail), 0.62 + 0.2 * surge) * ends * smoothstep(1.02, 0.96, x);
  gl_FragColor = vec4(col * 1.25, a * (1.0 - smoothstep(170.0, 240.0, vDist)));
  #include <colorspace_fragment>
}`;

// uv.x: height up the curtain (0..1)
const CURTAIN = `uniform float uTime; varying vec2 vUv; varying float vLen; varying float vDist;
void main(){
  float h = clamp(vUv.x, 0.0, 1.0), y = vUv.y;
  float ends = smoothstep(0.0, 2.0, y) * smoothstep(0.0, 2.0, vLen - y);
  float streak = pow(0.5 + 0.5 * sin(y * 5.3 + sin(y * 1.7) * 3.0), 6.0) * (0.35 + 0.65 * fract(h * 0.9 - uTime * 1.4 + y * 0.37));
  float run = pow(fract(y / 3.4 - uTime * 2.1), 3.0);
  float a = pow(1.0 - h, 2.2) * (0.22 + 0.55 * streak + 0.45 * run) * ends;
  gl_FragColor = vec4(0.25, 0.85, 1.0, a * (1.0 - smoothstep(130.0, 200.0, vDist)));
}`;

const SPARK_VS = `attribute float seed; uniform float uTime; varying float vA;
void main(){
  float u = fract(uTime * (0.55 + seed * 0.7) + seed * 13.7);
  vec3 p = position;
  p.y += u * (0.9 + 1.4 * fract(seed * 5.3));
  p.x += sin(uTime * 3.0 + seed * 40.0) * 0.12 * u;
  vA = sin(u * 3.14159);
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = clamp((0.05 + 0.07 * fract(seed * 9.1)) * 620.0 / -mv.z, 0.0, 14.0);
  vA *= 1.0 - smoothstep(90.0, 140.0, -mv.z);
  gl_Position = projectionMatrix * mv;
}`;
const SPARK_FS = `varying float vA;
void main(){
  float d = length(gl_PointCoord - 0.5);
  gl_FragColor = vec4(0.55, 0.95, 1.0, smoothstep(0.5, 0.0, d) * vA);
}`;

const ARROW = `uniform float uTime; varying vec2 vUv; varying float vLen; varying float vDist;
void main(){
  float x = abs(vUv.x - 0.5) * 2.0;
  float y = vUv.y + x * 0.42;                       // bend the bar into a chevron pointing down
  float a = smoothstep(0.1, 0.18, y) * smoothstep(0.58, 0.48, y) * smoothstep(1.0, 0.9, x);
  float glow = smoothstep(0.0, 0.35, y) * smoothstep(0.8, 0.35, y) * (1.0 - x);
  float beat = 0.45 + 0.55 * pow(0.5 + 0.5 * sin(uTime * 7.0 + vLen * 2.1), 2.0);
  gl_FragColor = vec4(mix(vec3(0.1, 0.7, 1.0), vec3(0.8, 1.0, 1.0), a * beat), (a * (0.45 + 0.55 * beat) + glow * 0.2) * (1.0 - smoothstep(190.0, 260.0, vDist)) * smoothstep(3.0, 9.0, vDist));
  #include <colorspace_fragment>
}`;

function ribbon(rows, cols, len, point) {
  const pos = [], uv = [], lens = [], idx = [];
  for (let i = 0; i <= rows; i++) for (let j = 0; j <= cols; j++) {
    const p = point(i / rows, j / cols);
    pos.push(p.x, p.y, p.z); uv.push(j / cols, (i / rows) * len); lens.push(len);
  }
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { const a = i * (cols + 1) + j, b = a + cols + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('aLen', new THREE.Float32BufferAttribute(lens, 1)); g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

export function buildBoostPads(t, group) {
  const rand = mulberry32(911);
  const uniforms = { uTime: { value: 0 } };
  const shader = (fragmentShader, additive, more) => new THREE.ShaderMaterial({ uniforms, vertexShader: VS, fragmentShader, side: THREE.DoubleSide, ...blend(additive), ...more });
  const strip = shader(STRIP, false, { polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const curtain = shader(CURTAIN, true);
  const arrow = shader(ARROW, false);
  const spark = new THREE.ShaderMaterial({ uniforms, vertexShader: SPARK_VS, fragmentShader: SPARK_FS, ...blend(true) });
  const pads = [];
  for (const pad of t.pads) {
    const ground = (u, d, lift) => { const p = t.pointSD(pad.s0 + pad.len * u, d); return { x: p.x, y: t.heightAt(p.x, p.z) + lift, z: p.z }; };
    const meshes = [new THREE.Mesh(ribbon(Math.ceil(pad.len * 1.5), 8, pad.len, (u, v) => ground(u, pad.d + (v - 0.5) * 2 * pad.w, 0.07)), strip)];
    for (const side of [-1, 1]) meshes.push(new THREE.Mesh(ribbon(Math.ceil(pad.len), 3, pad.len, (u, v) => ground(u, pad.d + side * pad.w * 0.96, 0.05 + v * 1.5)), curtain));
    const N = Math.round(pad.len * 4), pos = [], seed = [];
    for (let i = 0; i < N; i++) { const p = ground(rand(), pad.d + (rand() - 0.5) * 2 * pad.w, 0.1); pos.push(p.x, p.y, p.z); seed.push(rand()); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); sg.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 1));
    sg.computeBoundingSphere(); sg.boundingSphere.radius += 3;
    meshes.push(new THREE.Points(sg, spark));
    // three stacked chevrons over the start of the pad, high enough to ride under, lighting in turn
    const mouth = t.pointSD(pad.s0 + 1, pad.d), th = t.thetaAt(pad.s0 + 1), floor = t.heightAt(mouth.x, mouth.z), wide = Math.min(2.8, pad.w * 1.5);
    for (let k = 0; k < 3; k++) {
      const ag = new THREE.PlaneGeometry(wide, 1);
      ag.setAttribute('aLen', new THREE.Float32BufferAttribute([k, k, k, k], 1));        // here: which chevron
      const m = new THREE.Mesh(ag, arrow); m.position.set(mouth.x, floor + 2.7 + k * 0.55, mouth.z); m.rotation.y = th; meshes.push(m);
    }
    const g = new THREE.Group();
    for (const m of meshes) { m.renderOrder = 4; g.add(m); }
    g.userData.dynamic = true;
    group.add(g);
    pads.push({ g, centre: ground(0.5, pad.d, 0) });
  }
  return (time, camera) => {
    uniforms.uTime.value = time % 600;
    for (const p of pads) p.g.visible = !camera || Math.hypot(camera.position.x - p.centre.x, camera.position.z - p.centre.z) < 270;
  };
}
