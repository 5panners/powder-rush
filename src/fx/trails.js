// Persistent board tracks carved into the snow: a ring buffer of ribbon quads laid on the surface.
import * as THREE from 'three';

const MAX = 14000;

function grooveTexture() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 8; const x = c.getContext('2d');
  const img = x.createImageData(64, 8);
  for (let i = 0; i < 64; i++) {
    const u = i / 63, e = Math.abs(u - 0.5) * 2;
    // centre groove is shaded, rims catch light, outer edge fades out
    const shade = e < 0.7 ? 0.74 + e * 0.2 : e < 0.86 ? 1.08 : 1.0;
    const a = e < 0.86 ? 0.9 : Math.max(0, 1 - (e - 0.86) / 0.14) * 0.6;
    for (let j = 0; j < 8; j++) { const k = (j * 64 + i) * 4; img.data[k] = Math.min(255, 225 * shade); img.data[k + 1] = Math.min(255, 232 * shade); img.data[k + 2] = Math.min(255, 250 * shade); img.data[k + 3] = a * 255; }
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Trails {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 4 * 3);
    this.uv = new Float32Array(MAX * 4 * 2);
    const idx = new Uint32Array(MAX * 6);
    for (let i = 0; i < MAX; i++) { const a = i * 4; idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], i * 6); }
    for (let i = 0; i < MAX; i++) this.uv.set([0, 0, 1, 0, 0, 1, 1, 1], i * 8);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(MAX * 12).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mat = new THREE.MeshStandardMaterial({ map: grooveTexture(), transparent: true, depthWrite: false, roughness: 0.85, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true; this.mesh.renderOrder = 1;
    scene.add(this.mesh);
    this.head = 0; this.last = new Map();
  }

  // call for each grounded rider each frame
  add(id, st, width, track) {
    const prev = this.last.get(id);
    const cur = { x: st.x, z: st.z, yaw: st.yaw };
    if (!prev || st.mode !== 'ground') { this.last.set(id, st.mode === 'ground' ? cur : null); return; }
    const dx = cur.x - prev.x, dz = cur.z - prev.z, dd = dx * dx + dz * dz;
    if (dd < 0.36) return;
    if (dd > 36) { this.last.set(id, cur); return; }
    const w = width * 0.5;
    const r0x = Math.cos(prev.yaw) * w, r0z = -Math.sin(prev.yaw) * w, r1x = Math.cos(cur.yaw) * w, r1z = -Math.sin(cur.yaw) * w;
    const i = this.head; this.head = (this.head + 1) % MAX;
    const p = this.pos, o = i * 12;
    const y = (x, z) => track.heightAt(x, z) + 0.03;
    p[o] = prev.x - r0x; p[o + 2] = prev.z - r0z; p[o + 1] = y(p[o], p[o + 2]);
    p[o + 3] = prev.x + r0x; p[o + 5] = prev.z + r0z; p[o + 4] = y(p[o + 3], p[o + 5]);
    p[o + 6] = cur.x - r1x; p[o + 8] = cur.z - r1z; p[o + 7] = y(p[o + 6], p[o + 8]);
    p[o + 9] = cur.x + r1x; p[o + 11] = cur.z + r1z; p[o + 10] = y(p[o + 9], p[o + 11]);
    const attr = this.mesh.geometry.attributes.position;
    attr.addUpdateRange ? attr.addUpdateRange(o, 12) : (attr.updateRange = { offset: o, count: 12 });
    attr.needsUpdate = true;
    this.last.set(id, cur);
  }

  clear() { this.pos.fill(0); this.mesh.geometry.attributes.position.needsUpdate = true; this.last.clear(); this.head = 0; }
}
