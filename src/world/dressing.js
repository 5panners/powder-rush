// Race-course dressing: sponsor fences at the start, gates and finish, orange safety netting round the
// outside of tight corners, and pennants along the piste. All brands are made up.
import * as THREE from 'three';

function tex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = THREE.RepeatWrapping;
  return t;
}

function sponsorTexture() {
  const brands = [['POWDER RUSH', '#1f5fd1', '#ffffff'], ['KESTREL', '#101216', '#ffd23f'], ['ALPENGLOW', '#e0412f', '#ffffff'], ['DRIFTLINE', '#f4f7fb', '#12233f']];
  return tex(1024, 96, (x, w, h) => brands.forEach(([name, bg, fg], i) => {
    const bw = w / brands.length;
    x.fillStyle = bg; x.fillRect(i * bw, 0, bw, h);
    x.fillStyle = fg; x.font = 'italic 900 38px "Avenir Next", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText(name, i * bw + bw / 2, h / 2 + 3, bw - 30);
    x.fillRect(i * bw + 14, h - 14, bw - 28, 4);
    x.fillStyle = 'rgba(0,0,0,0.25)'; x.fillRect(i * bw, 0, 3, h);
  }));
}

function netTexture() {
  return tex(128, 128, (x, w, h) => {
    x.strokeStyle = '#ff5a14'; x.lineWidth = 5;
    for (let i = -8; i <= 8; i++) { x.beginPath(); x.moveTo(i * 20, 0); x.lineTo(i * 20 + h, h); x.stroke(); x.beginPath(); x.moveTo(i * 20 + h, 0); x.lineTo(i * 20, h); x.stroke(); }
    x.fillStyle = '#ff6a1f'; x.fillRect(0, 0, w, 14); x.fillRect(0, h - 8, w, 8);
  });
}

// a strip standing on the snow, following the edge of the piste from s0 to s1
function fence(t, s0, s1, side, offset, base, height, metresPerRepeat, mat, posts) {
  const pos = [], uv = [], idx = [];
  let run = 0, prev = null, nextPost = 0;
  for (let s = s0, i = 0; s <= s1 + 0.01; s += 1.5, i++) {
    const p = t.pointSD(s, side * (t.widthAt(s) + offset)), y = t.heightAt(p.x, p.z);
    if (prev) run += Math.hypot(p.x - prev.x, p.z - prev.z);
    prev = { x: p.x, z: p.z };
    const u = (side > 0 ? run : -run) / metresPerRepeat;
    pos.push(p.x, y + base, p.z, p.x, y + base + height, p.z); uv.push(u, 0, u, 1);
    if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    if (posts && run >= nextPost) { nextPost += 3.5; posts.push([p.x, y, p.z, base + height + 0.15]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function buildDressing(track, group, uniforms) {
  const t = track;
  const banner = new THREE.MeshStandardMaterial({ map: sponsorTexture(), roughness: 0.62, side: THREE.DoubleSide });
  const net = new THREE.MeshStandardMaterial({ map: netTexture(), alphaTest: 0.35, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x401400 });
  const posts = [];

  // sponsor fences where the crowd would be: start, each checkpoint, the run into the finish
  const zones = [[-34, 45], ...t.checkpoints.map((s) => [s - 16, s + 18]), [t.L - 90, t.L - 32]]; // fans stand just behind these
  for (const [a, b] of zones) for (const side of [-1, 1]) group.add(fence(t, a, b, side, 2.6, 0.12, 0.95, 12, banner, posts));

  // netting on the outside of sharp bends
  let from = null, outSide = 0;
  const outsideAt = (s) => {
    const len = (side) => { const a = t.pointSD(s - 6, side * t.widthAt(s)), ax = a.x, az = a.z, b = t.pointSD(s + 6, side * t.widthAt(s)); return Math.hypot(b.x - ax, b.z - az); };
    const turn = Math.abs(t.thetaAt(s + 12) - t.thetaAt(s - 12));
    return turn > 0.16 ? (len(1) > len(-1) ? 1 : -1) : 0;
  };
  const busy = (s) => zones.some(([a, b]) => s > a - 4 && s < b + 4);
  for (let s = 50; s <= t.L - 100; s += 4) {
    const o = busy(s) ? 0 : outsideAt(s);
    if (o !== outSide) {
      if (outSide && s - from > 14) group.add(fence(t, from, s, outSide, 3.2, 0.15, 1.35, 1.6, net, posts));
      from = s; outSide = o;
    }
  }
  if (outSide) group.add(fence(t, from, t.L - 100, outSide, 3.2, 0.15, 1.35, 1.6, net, posts));

  const postG = new THREE.CylinderGeometry(0.04, 0.05, 1, 6); postG.translate(0, 0.5, 0);
  const postIM = new THREE.InstancedMesh(postG, new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.5, metalness: 0.4 }), posts.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  posts.forEach(([x, y, z, h], i) => postIM.setMatrixAt(i, m.compose(p.set(x, y - 0.1, z), q, sc.set(1, h + 0.1, 1))));
  postIM.castShadow = true; postIM.computeBoundingSphere(); group.add(postIM);

  // pennants that stream in the wind
  const flagG = new THREE.PlaneGeometry(1.1, 0.55, 8, 1); flagG.translate(0.55, 2.85, 0);
  const fp = flagG.attributes.position;
  for (let i = 0; i < fp.count; i++) { const x = fp.getX(i); fp.setY(i, 2.85 + (fp.getY(i) - 2.85) * (1 - x * 0.75)); }
  const flagMat = new THREE.MeshStandardMaterial({ roughness: 0.7, side: THREE.DoubleSide });
  flagMat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float ph = instanceMatrix[3].x * 0.7 + instanceMatrix[3].z * 0.31;
transformed.z += sin(position.x * 6.0 - uTime * 9.0 + ph) * 0.16 * position.x + sin(uTime * 2.3 + ph) * 0.1 * position.x;
transformed.y += sin(position.x * 4.0 - uTime * 7.0 + ph) * 0.05 * position.x;`);
  };
  flagMat.customProgramCacheKey = () => 'pennant';
  const poleG = new THREE.CylinderGeometry(0.035, 0.045, 3.2, 6); poleG.translate(0, 1.6, 0);
  const spots = [];
  for (let s = 30, i = 0; s < t.L - 40; s += 38, i++) spots.push([s, i % 2 ? 1 : -1]);
  const flags = new THREE.InstancedMesh(flagG, flagMat, spots.length), poles = new THREE.InstancedMesh(poleG, postIM.material, spots.length);
  const cols = [0xff4f2e, 0x1f7be0, 0xffc933, 0x12b886], col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  spots.forEach(([s, side], i) => {
    const pt = t.pointSD(s, side * (t.widthAt(s) + 4.2)), y = t.heightAt(pt.x, pt.z);
    m.compose(p.set(pt.x, y - 0.2, pt.z), q.setFromAxisAngle(up, 0.7), sc.set(1, 1, 1));
    flags.setMatrixAt(i, m); poles.setMatrixAt(i, m); flags.setColorAt(i, col.setHex(cols[i % 4]));
  });
  for (const im of [flags, poles]) { im.castShadow = true; im.computeBoundingSphere(); group.add(im); }
}
