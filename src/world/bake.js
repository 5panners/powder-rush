// Draw-call baking: the scenery is built from thousands of small plain meshes, which is easy to author
// and slow to draw. After building, merge everything that never moves into one mesh per map cell:
//  - flat-coloured opaque parts share a single material, with colour, roughness and metalness per vertex;
//  - textured or glowing parts are merged per material, so night lighting still drives them.
// Anything under userData.dynamic (or a screen face) is left alone.
import * as THREE from 'three';

const CELL = 110;

function plainMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSurf; varying vec2 vSurf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurf = aSurf;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSurf;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;');
  };
  m.customProgramCacheKey = () => 'baked';
  return m;
}

const isPlain = (m, special) => m.isMeshStandardMaterial && !m.isMeshPhysicalMaterial && !special.has(m) && !m.vertexColors && !m.flatShading
  && !m.map && !m.normalMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.alphaMap && !m.aoMap
  && m.emissive.getHex() === 0 && m.envMapIntensity === 1;

const canMerge = (o) => {
  const m = o.material;
  return o.isMesh && !o.isInstancedMesh && !o.isSkinnedMesh && o.visible && o.renderOrder === 0 && !Array.isArray(m)
    && !m.transparent && !m.alphaTest && !m.polygonOffset && m.onBeforeCompile === THREE.Material.prototype.onBeforeCompile
    && o.geometry.attributes.position && o.geometry.attributes.normal && !o.children.length;
};

// `special` holds materials that are changed at runtime and so must keep their identity
export function bakeStatic(root, special = new Set()) {
  root.updateMatrixWorld(true);
  const inverse = root.matrixWorld.clone().invert();
  const buckets = new Map(), taken = [];
  const rel = new THREE.Matrix4(), centre = new THREE.Vector3();
  const visit = (o) => {
    if (o.userData.dynamic || o.userData.live || !o.visible) return;
    for (const c of o.children) visit(c);
    if (!canMerge(o)) return;
    const geo = o.geometry;
    rel.multiplyMatrices(inverse, o.matrixWorld);
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    centre.copy(geo.boundingSphere.center).applyMatrix4(rel);
    const plain = isPlain(o.material, special);
    const receive = plain || o.receiveShadow;
    const key = [Math.floor(centre.x / CELL), Math.floor(centre.z / CELL), o.castShadow ? 1 : 0, receive ? 1 : 0,
      plain ? `plain${o.material.side}` : o.material.uuid].join(':');
    let b = buckets.get(key);
    if (!b) buckets.set(key, b = { plain, material: o.material, cast: o.castShadow, receive, items: [], verts: 0, indices: 0 });
    b.items.push({ geo, matrix: rel.clone(), material: o.material });
    b.verts += geo.attributes.position.count;
    b.indices += geo.index ? geo.index.count : geo.attributes.position.count;
    taken.push(o);
  };
  visit(root);

  const shared = new Map();   // side -> the one material all flat-coloured parts use
  const v = new THREE.Vector3(), normalM = new THREE.Matrix3();
  let made = 0;
  for (const b of buckets.values()) {
    const pos = new Float32Array(b.verts * 3), nor = new Float32Array(b.verts * 3);
    const own = !b.plain && b.material.vertexColors;
    const col = b.plain || own ? new Float32Array(b.verts * 3).fill(1) : null;
    const uv = b.plain ? null : new Float32Array(b.verts * 2);
    const surf = b.plain ? new Float32Array(b.verts * 2) : null;
    const index = new Uint32Array(b.indices);
    let at = 0, ii = 0;
    for (const { geo, matrix, material } of b.items) {
      const P = geo.attributes.position, N = geo.attributes.normal, n = P.count;
      normalM.getNormalMatrix(matrix);
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(matrix).toArray(pos, (at + i) * 3);
        v.fromBufferAttribute(N, i).applyMatrix3(normalM).normalize().toArray(nor, (at + i) * 3);
      }
      if (b.plain) {
        const c = material.color;
        for (let i = 0; i < n; i++) {
          col[(at + i) * 3] = c.r; col[(at + i) * 3 + 1] = c.g; col[(at + i) * 3 + 2] = c.b;
          surf[(at + i) * 2] = material.roughness; surf[(at + i) * 2 + 1] = material.metalness;
        }
      } else {
        const U = geo.attributes.uv, C = geo.attributes.color;
        if (U) for (let i = 0; i < n; i++) { uv[(at + i) * 2] = U.getX(i); uv[(at + i) * 2 + 1] = U.getY(i); }
        if (own && C) for (let i = 0; i < n; i++) { col[(at + i) * 3] = C.getX(i); col[(at + i) * 3 + 1] = C.getY(i); col[(at + i) * 3 + 2] = C.getZ(i); }
      }
      const I = geo.index, count = I ? I.count : n, flip = matrix.determinant() < 0;
      for (let t = 0; t < count; t += 3) {
        const a = I ? I.getX(t) : t, c1 = I ? I.getX(t + 1) : t + 1, c2 = I ? I.getX(t + 2) : t + 2;
        index[ii++] = at + a; index[ii++] = at + (flip ? c2 : c1); index[ii++] = at + (flip ? c1 : c2);
      }
      at += n;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    if (uv) g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    if (col) g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (surf) g.setAttribute('aSurf', new THREE.BufferAttribute(surf, 2));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    let material = b.material;
    if (b.plain) {
      const side = b.material.side;
      if (!shared.has(side)) { const m = plainMaterial(); m.side = side; shared.set(side, m); }
      material = shared.get(side);
    }
    const mesh = new THREE.Mesh(g, material);
    mesh.castShadow = b.cast; mesh.receiveShadow = b.receive; mesh.matrixAutoUpdate = false;
    root.add(mesh); made++;
  }
  for (const o of taken) { o.removeFromParent(); o.geometry.dispose(); }
  return { merged: taken.length, into: made };
}
