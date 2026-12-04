// Board tracks in the snow: a ring buffer of ribbon quads laid on the surface behind each rider.
// The ribbon scales the colour already on screen (0.5 = unchanged), so the groove and its berm
// stay matched to whatever light, shadow and mist the snow under it has.
import * as THREE from 'three';

const MAX = 24000;
const STEP = 0.5;      // metres between cross-sections
const LIFT = 0.025;

const vert = /* glsl */`
attribute vec3 aTrk;               // strength, turn (-1..1), skid (0..1)
varying vec2 vUv; varying vec3 vTrk; varying vec2 vXZ; varying float vDist;
void main(){
  vUv = uv; vTrk = aTrk; vXZ = position.xz;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vDist = length(mv.xyz);
  gl_Position = projectionMatrix * mv;
}`;

const frag = /* glsl */`
varying vec2 vUv; varying vec3 vTrk; varying vec2 vXZ; varying float vDist;
float h(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main(){
  float u = vUv.x * 2.0 - 1.0;                       // -1..1 across the ribbon
  float turn = vTrk.y, skid = vTrk.z;
  float near = 1.0 - smoothstep(25.0, 70.0, vDist);  // fine grain only where it can be seen
  float grain = (n(vXZ * 9.0) - 0.5) * near;
  u += grain * (0.12 + skid * 0.3);
  // flat of the groove, with a deep line toward the inside of a carve
  float body = 1.0 - smoothstep(0.52, 0.72, abs(u));
  float line = exp(-pow((u - turn * 0.42) / 0.17, 2.0)) * abs(turn) * (1.0 - skid);
  // snow pushed up along both edges, more on the outside of the turn
  float side = clamp(1.0 - sign(u) * turn * 1.4, 0.15, 2.0);
  float berm = exp(-pow((abs(u) - 0.76) / 0.11, 2.0)) * side;
  float shade = body * (0.23 + skid * 0.03) + line * 0.34;
  float light = berm * 0.15;
  float scrape = body * skid * (n(vXZ * vec2(5.0, 3.0)) - 0.5) * 0.35 * near;
  float a = vTrk.x * (1.0 - smoothstep(140.0, 260.0, vDist));
  vec3 f = vec3(1.0) + a * (light + scrape - shade * vec3(1.25, 1.0, 0.6) + grain * body * 0.14);
  gl_FragColor = vec4(f * 0.5, 1.0);
}`;

export class Trails {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 4 * 3);
    this.uv = new Float32Array(MAX * 4 * 2);
    this.trk = new Float32Array(MAX * 4 * 3);
    const idx = new Uint32Array(MAX * 6);
    // corners: 0 previous left, 1 previous right, 2 current left, 3 current right; wound to face up
    for (let i = 0; i < MAX; i++) { const a = i * 4; idx.set([a, a + 2, a + 1, a + 1, a + 2, a + 3], i * 6); this.uv.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    g.setAttribute('aTrk', new THREE.BufferAttribute(this.trk, 3).setUsage(THREE.DynamicDrawUsage));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.setDrawRange(0, 0);
    // colour = 2 * ribbon * scene; the scene's alpha (the sun-shaft mask) is left alone
    this.mat = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
      blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
      blendSrc: THREE.DstColorFactor, blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -1;
    scene.add(this.mesh);
    this.head = 0; this.count = 0; this.last = new Map();
  }

  // call for each rider each frame
  add(id, st, width, track) {
    if (st.mode !== 'ground') { this.last.delete(id); return; }
    const prev = this.last.get(id);
    if (!prev) { this.last.set(id, { x: st.x, z: st.z, edge: null }); return; }
    const dx = st.x - prev.x, dz = st.z - prev.z, dd = dx * dx + dz * dz;
    if (dd < STEP * STEP) return;
    if (dd > 36) { this.last.set(id, { x: st.x, z: st.z, edge: null }); return; }
    const len = Math.sqrt(dd), tx = dx / len, tz = dz / len;
    // how far the board is turned away from the way it is travelling: sliding sideways scrapes wide
    const across = Math.abs(Math.sin(st.yaw) * tz - Math.cos(st.yaw) * tx);
    const carve = st.carve || 0;
    const skid = Math.min(1, Math.max(0, across - 0.12) * 1.8) * (1 - carve);
    // which way the path is bending, signed toward the ribbon's +u side
    const bend = prev.edge ? (prev.tx * tz - prev.tz * tx) : 0;
    const turn = Math.max(-1, Math.min(1, -bend * (14 + 30 * carve))) * Math.min(1, Math.abs(st.edge || 0) * 1.5);
    const soft = st.surface === 'powder' ? 1 : st.surface === 'ice' ? 0 : 0.5;
    // ribbon is wider than the groove so the berms have room
    // a carve is a thin, deep, clean cut
    const half = width * (0.85 + soft * 0.35 + skid * 1.5 - Math.abs(turn) * 0.1) * (1 - 0.35 * carve);
    const strength = (st.surface === 'ice' ? 0.4 : 0.85 + soft * 0.3) * (1 + 0.6 * carve);

    // corner 0 is on (-tz, tx), corner 1 on (tz, -tx), which is the +u side
    const lx = st.x - tz * half, lz = st.z + tx * half, rx = st.x + tz * half, rz = st.z - tx * half;
    const cur = {
      p: [lx, track.heightAt(lx, lz) + LIFT, lz, rx, track.heightAt(rx, rz) + LIFT, rz],
      t: [strength, turn, skid],
    };
    let from = prev.edge;
    if (!from) {
      // a new track starts faint, at the last point
      const ax = prev.x - tz * half, az = prev.z + tx * half, bx = prev.x + tz * half, bz = prev.z - tx * half;
      from = { p: [ax, track.heightAt(ax, az) + LIFT, az, bx, track.heightAt(bx, bz) + LIFT, bz], t: [0, turn, skid] };
    }

    const i = this.head; this.head = (this.head + 1) % MAX;
    this.count = Math.min(MAX, this.count + 1);
    this.pos.set(from.p, i * 12); this.pos.set(cur.p, i * 12 + 6);
    for (let c = 0; c < 4; c++) this.trk.set(c < 2 ? from.t : cur.t, i * 12 + c * 3);
    const g = this.mesh.geometry;
    for (const name of ['position', 'aTrk']) { const a = g.attributes[name]; a.addUpdateRange(i * 12, 12); a.needsUpdate = true; }
    g.setDrawRange(0, this.count * 6);
    this.last.set(id, { x: st.x, z: st.z, tx, tz, edge: cur });
  }

  clear() {
    this.last.clear(); this.head = 0; this.count = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }
}
