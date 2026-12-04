// Terrain meshes built from the track's heightfield: chunked, 3 LODs with skirts, and a snow material
// with corduroy on the piste, wind ripples off-piste, ice gloss, and view-dependent sun glints.
import * as THREE from 'three';
import { smoothstep, clamp } from '../util/math.js';

const CH = 64; // cells per chunk side

// corduroy ridges as a mipmapped height texture, so distant piste filters smoothly instead of shimmering
let cordTex = null;
function corduroyTexture() {
  if (cordTex) return cordTex;
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d'); const img = x.createImageData(64, 64);
  for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
    const v = 0.5 + 0.5 * Math.sin((i / 64) * Math.PI * 2 * 4) * (0.85 + 0.15 * Math.sin(j / 64 * Math.PI * 2 + i * 0.3));
    const k = (j * 64 + i) * 4; img.data[k] = img.data[k + 1] = img.data[k + 2] = v * 255; img.data[k + 3] = 255;
  }
  x.putImageData(img, 0, 0);
  cordTex = new THREE.CanvasTexture(c); cordTex.wrapS = cordTex.wrapT = THREE.RepeatWrapping; cordTex.anisotropy = 8; cordTex.colorSpace = THREE.NoColorSpace;
  return cordTex;
}

export function snowMaterialPatch(mat, shared) {
  shared.uCord = shared.uCord || { value: corduroyTexture() };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uCord = shared.uCord;
    sh.uniforms.uSunView = shared.uSunView;
    sh.uniforms.uSunColor = shared.uSunColor;
    sh.uniforms.uTime = shared.uTime;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 trk;\nvarying vec4 vTrk;\nvarying vec3 vWPos;\nvarying vec3 vWN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvTrk = trk;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec4 vTrk; varying vec3 vWPos; varying vec3 vWN;
uniform vec3 uSunView; uniform vec3 uSunColor; uniform float uTime; uniform sampler2D uCord;
float h21(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
vec3 h33(vec3 p){ p = fract(p*vec3(.1031,.1030,.0973)); p += dot(p, p.yxz+33.33); return fract((p.xxy+p.yxx)*p.zyx); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
// band-limited fbm: each octave fades out once it gets finer than a pixel, so distant rock doesn't shimmer
float fbmF(vec2 p, float oct, float fw){ float a = 0.5, s = 0.0, f = 1.0;
  for (int i = 0; i < 5; i++) { if (float(i) >= oct) break; float k = 1.0 - smoothstep(0.2, 0.5, fw * f); if (k <= 0.0) { s += a * (1.0 - exp2(float(i) - oct)); break; } s += a * mix(0.5, vnoise(p), k); p = p * 2.07 + vec2(13.7, 7.3); f *= 2.07; a *= 0.5; } return s; }
// rock values are worked out once per pixel (in the colour step) and reused by the bump and glint steps
float gRk = 0.0, gRockH = 0.0;
float fbm4(vec2 p, float oct){ float fw = length(fwidth(p)); float a = 0.5, s = 0.0, f = 1.0;
  for (int i = 0; i < 5; i++) { if (float(i) >= oct) break; float k = 1.0 - smoothstep(0.2, 0.5, fw * f); if (k <= 0.0) { s += a * (1.0 - exp2(float(i) - oct)); break; } s += a * mix(0.5, vnoise(p), k); p = p * 2.07 + vec2(13.7, 7.3); f *= 2.07; a *= 0.5; } return s; }
// rock is projected along whichever fixed axis it mostly faces, so cliffs get detail instead of stretched streaks
// (never along the normal itself: that swirls big world coordinates into contour lines)
vec2 rockUV(){ if (vWN.y > 0.82) return vWPos.xz; return abs(vWN.x) > abs(vWN.z) ? vWPos.zy : vWPos.xy; }
// carved lines left by earlier riders: several overlapping S-turns down the piste (x = across, y = down the run)
float carveLines(vec2 q, float fw){ float g = 0.0;
  for (int i = 0; i < 4; i++) { float f = float(i);
    float x = q.x + sin(q.y * (0.17 + f * 0.031) + f * 2.4) * (2.2 + f * 0.9) + sin(q.y * 0.043 + f) * 3.0 - (f - 1.5) * 5.0;
    float line = 1.0 - smoothstep(0.05, 0.11 + fw, abs(x));
    g = max(g, line * smoothstep(0.35, 0.65, vnoise(vec2(q.y * 0.045, f * 7.0))));
  }
  return g; }
float gCarve = 0.0;
float rockMask(float n){ return smoothstep(0.035, -0.035, vWN.y - 0.74 + (n - 0.5) * 0.32) * (1.0 - vTrk.y); }
vec3 bumpN(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float fd){
  vec3 sx = dFdx(surf_pos), sy = dFdy(surf_pos), R1 = cross(sy, surf_norm), R2 = cross(surf_norm, sx);
  float det = dot(sx, R1) * fd; vec3 g = sign(det) * (dHdxy.x * R1 + dHdxy.y * R2);
  return normalize(abs(det) * surf_norm - g); }
`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  // large wind-packed patches and drifts so open slopes are not one flat white
  float m = vnoise(vWPos.xz * 0.018) * 0.6 + vnoise(vWPos.xz * 0.07) * 0.4;
  float off = 1.0 - vTrk.y;
  diffuseColor.rgb *= mix(1.0, 0.93 + 0.09 * m, off * 0.8 + 0.25);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.95, 0.98, 1.03), smoothstep(0.35, 0.75, m) * off);
  float pw = fwidth(vTrk.x);
  if (vTrk.y > 0.02) {
    gCarve = carveLines(vec2(vTrk.x, vTrk.w), pw) * vTrk.y * (1.0 - smoothstep(45.0, 110.0, length(vViewPosition)));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.87, 0.91, 0.975), gCarve);
    // scraped and polished patches where the traffic goes
    float scr = smoothstep(0.58, 0.8, vnoise(vWPos.xz * vec2(0.11, 0.045))) * vTrk.y;
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.94, 0.965, 1.01), scr);
  }
  // exposed rock: layered granite with darker cracks, snow clinging to ledges
  vec2 ruv = rockUV();
  float dist0 = length(vViewPosition);
  float rfw = length(fwidth(ruv)); // footprint taken outside the branch, so skipping flat piste is safe
  if (vTrk.y < 0.995 && vWN.y < 0.9) {
  float rn = fbmF(ruv * 0.045, 4.0, rfw * 0.045);
  // snow packed into the gullies that run down the walls
  float gully = vnoise(vec2(ruv.x * 0.085 + rn * 2.2, ruv.y * 0.009)) * 0.7 + vnoise(vec2(ruv.x * 0.27 + rn * 3.0, ruv.y * 0.03)) * 0.3;
  float rk = rockMask(rn) * (1.0 - 0.92 * smoothstep(0.6, 0.72, gully) * smoothstep(0.3, 0.55, vWN.y));
  gRk = rk;
  if (rk > 0.002) {
    gRockH = (fbmF(ruv * 0.12, 5.0, rfw * 0.12) * 1.4 + fbmF(ruv * 0.6, 3.0, rfw * 0.6) * 0.35) * rk;
    float ao = clamp(vColor.g / 0.9, 0.5, 1.1);
    float sfw = rfw * 0.55;
    float strata = 0.5 + 0.5 * sin(vWPos.y * 0.55 + rn * 7.0 + vnoise(ruv * 0.02) * 4.0) * (1.0 - smoothstep(0.6, 1.6, sfw));
    float fine = fbmF(ruv * 0.35, 4.0, rfw * 0.35);
    vec3 rc = mix(vec3(0.20, 0.19, 0.19), vec3(0.42, 0.39, 0.36), strata * 0.32 + fine * 0.7);
    rc = mix(rc, vec3(0.33, 0.27, 0.22), smoothstep(0.55, 0.8, vnoise(ruv * 0.012)) * 0.45);
    rc *= 0.7 + 0.45 * smoothstep(0.25, 0.7, fine);
    diffuseColor.rgb = mix(diffuseColor.rgb, rc * ao, rk);
  }
  }
}`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
{
  // snow scatters light under its surface: faces turned from the sun pick up a cool blue glow,
  // and shadowed snow keeps a blue cast instead of going grey
  float facing = dot(normal, uSunView);
  float sss = (1.0 - abs(facing)) * 0.5 + max(-facing, 0.0) * 0.5;
  reflectedLight.indirectDiffuse += diffuseColor.rgb * uSunColor * vec3(0.32, 0.55, 0.95) * 0.06 * sss;
  reflectedLight.indirectDiffuse *= vec3(0.94, 0.99, 1.08);
  // a low sun grazing the piste would otherwise burn a white hole into it
  reflectedLight.directSpecular = min(reflectedLight.directSpecular, vec3(0.14 + vTrk.z * 0.9));
  // broad cloud shadows drifting across the mountain
  vec2 cp = vWPos.xz * 0.0045 + vec2(uTime * 0.016, uTime * 0.009);
  float cloud = smoothstep(0.52, 0.76, vnoise(cp) * 0.65 + vnoise(cp * 2.7) * 0.35);
  reflectedLight.directDiffuse *= 1.0 - cloud * 0.42;
  reflectedLight.directSpecular *= 1.0 - cloud * 0.8;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.18, vTrk.z);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  float dist = length(vViewPosition);
  vec4 cordT = texture2D(uCord, vec2(vTrk.x * 2.0, vTrk.w * 0.08));   // sampled outside the branches so mip levels stay right
  float cord = (cordT.r - 0.5) * 0.0052 * vTrk.y * (1.0 - vTrk.z) * (1.0 - smoothstep(18.0, 70.0, dist));
  float tracks = 0.0, rip = 0.0, grain = 0.0;
  if (dist < 90.0 && vTrk.y > 0.001) tracks = (vnoise(vec2(vTrk.x * 3.1, vTrk.w * 0.05)) - 0.5) * 0.02 * vTrk.y * (1.0 - smoothstep(30.0, 90.0, dist));
  if (dist < 160.0 && vTrk.y < 0.999) rip = (vnoise(vWPos.xz * vec2(0.9, 2.3)) * 0.06 + vnoise(vWPos.xz * 0.21) * 0.25) * (1.0 - vTrk.y) * (1.0 - smoothstep(60.0, 160.0, dist));
  float rk = gRk, rockH = gRockH;
  if (dist < 25.0) grain = (vnoise(vWPos.xz * 5.0) - 0.5) * 0.012 * (1.0 - smoothstep(6.0, 25.0, dist));
  float hb = cord - gCarve * 0.035 + tracks + rip * (1.0 - rk) + rockH + grain;
  normal = bumpN(-vViewPosition, normal, vec2(dFdx(hb), dFdy(hb)), faceDirection);
}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
if (length(vViewPosition) < 140.0) {   // glints have faded out beyond this
  vec3 cellp = floor(vWPos * 22.0);
  vec3 r = h33(cellp);
  float dist = length(vViewPosition);
  vec3 fN = normalize(normal + (r - 0.5) * 0.9);
  vec3 H = normalize(uSunView + normalize(-vViewPosition));
  float gl = pow(max(dot(fN, H), 0.0), 800.0) * step(0.55, r.x);
  float fade = 1.0 - smoothstep(20.0, 140.0, dist);
  totalEmissiveRadiance += min(uSunColor * gl * 9.0, vec3(3.0)) * fade * (1.0 - vTrk.z * 0.5) * (1.0 - gRk);
}`);
  };
  mat.customProgramCacheKey = () => 'snow-v10';
}

export class Terrain {
  constructor(track, shared) {
    this.track = track;
    this.group = new THREE.Group();
    this.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0, envMapIntensity: 0.6 });
    snowMaterialPatch(this.mat, shared);
    this.chunks = [];
    this.buildVertexData();
    const cx = Math.ceil((track.nx - 1) / CH), cz = Math.ceil((track.nz - 1) / CH);
    for (let j = 0; j < cz; j++) for (let i = 0; i < cx; i++) this.buildChunk(i * CH, j * CH);
    this.featMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, envMapIntensity: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    snowMaterialPatch(this.featMat, shared);
    for (const f of track.features) {
      if (f.type === 'kicker') { const lim = track.canyon ? track.widthAt(f.s0) + 1 : 1e3; this.featureMesh(f.s0 - f.len - 1.5, f.s0 + f.h * 1.2 + 1.5, Math.max(-lim, f.d - f.w - 3), Math.min(lim, f.d + f.w + 3), 0.4); }
      if (f.type === 'stream') { const W = track.widthAt(f.s0) + 2.5; this.featureMesh(f.s0 - 4.5, f.s1 + 4.5, -W, W, 0.35); }
      if (f.type === 'drop') { const W = track.widthAt(f.s0); this.featureMesh(f.s0 - 47, f.s0 + 3.5, -W - 17, W + 17, 0.6); }
    }
    if (track.cliff) { const W = track.widthAt(track.cliff.s) + 2.5; this.featureMesh(track.cliff.s - 5, track.cliff.s + 3, -W, W, 0.3); }
  }

  // fine mesh for kickers and drops, sampled from the exact feature height
  featureMesh(s0, s1, d0, d1, step) {
    const t = this.track;
    const ns = Math.ceil((s1 - s0) / step) + 1, nd = Math.ceil((d1 - d0) / step) + 1;
    const pos = new Float32Array(ns * nd * 3), col = new Float32Array(ns * nd * 3), trk = new Float32Array(ns * nd * 4), idx = [];
    for (let a = 0; a < ns; a++) for (let b = 0; b < nd; b++) {
      const s = s0 + ((s1 - s0) * a) / (ns - 1), d = d0 + ((d1 - d0) * b) / (nd - 1);
      const p = t.pointSD(s, d), k = a * nd + b;
      pos[k * 3] = p.x; pos[k * 3 + 1] = t.heightAt(p.x, p.z) + 0.02; pos[k * 3 + 2] = p.z;
      const W = t.widthAt(s), mask = 1 - smoothstep(W - 1, W + 3, Math.abs(d));
      col[k * 3] = 0.95; col[k * 3 + 1] = 0.965; col[k * 3 + 2] = 1.0;
      trk[k * 4] = d; trk[k * 4 + 1] = mask * (t.canyon ? 0.15 : 0.5); trk[k * 4 + 3] = s;
    }
    for (let a = 0; a < ns - 1; a++) for (let b = 0; b < nd - 1; b++) { const p = a * nd + b, q = p + 1, r = p + nd, u = r + 1; idx.push(p, r, q, q, r, u); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('trk', new THREE.BufferAttribute(trk, 4));
    g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.Mesh(g, this.featMat); m.receiveShadow = true; m.castShadow = true;
    this.group.add(m);
  }

  // per grid point: normal, colour, trk attribute
  buildVertexData() {
    const t = this.track, n = t.nx * t.nz;
    this.N = new Float32Array(n * 3); this.C = new Float32Array(n * 3); this.T = new Float32Array(n * 4);
    const snow = [0.87, 0.9, 0.97], piste = [0.91, 0.93, 0.98], iceC = [0.78, 0.88, 0.98];
    for (let j = 0; j < t.nz; j++) for (let i = 0; i < t.nx; i++) {
      const k = j * t.nx + i;
      const il = Math.max(0, i - 1), ir = Math.min(t.nx - 1, i + 1), jd = Math.max(0, j - 1), ju = Math.min(t.nz - 1, j + 1);
      const hx = t.H[j * t.nx + il] - t.H[j * t.nx + ir], hz = t.H[jd * t.nx + i] - t.H[ju * t.nx + i];
      const dx = (ir - il) * t.cell, dz = (ju - jd) * t.cell;
      let nx = hx / dx, ny = 1, nz = hz / dz; const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      this.N[k * 3] = nx; this.N[k * 3 + 1] = ny; this.N[k * 3 + 2] = nz;
      const s = t.S[k], d = t.D[k], W = t.widthAt(s);
      const mask = 1 - smoothstep(W - 1, W + 3, Math.abs(d));
      let ice = 0;
      for (const ic of t.ice) if (s > ic.s0 && s < ic.s1) ice = mask * smoothstep(ic.s0, ic.s0 + 6, s) * (1 - smoothstep(ic.s1 - 6, ic.s1, s)) * (1 - smoothstep(W - 8, W - 2, Math.abs(d)));
      // rock is drawn per pixel in the shader; here only snow, darkened in hollows and gullies
      let sum = 0, cnt = 0;
      for (const [a, b] of [[-3, 0], [3, 0], [0, -3], [0, 3], [-2, -2], [2, 2], [-2, 2], [2, -2]]) {
        const ii = Math.min(t.nx - 1, Math.max(0, i + a)), jj = Math.min(t.nz - 1, Math.max(0, j + b)); sum += t.H[jj * t.nx + ii]; cnt++;
      }
      const ao = clamp(1 + (t.H[k] - sum / cnt) * 0.05, 0.72, 1.06) * (1 - (1 - mask) * 0.0);
      const base = mask > 0 ? [snow[0] + (piste[0] - snow[0]) * mask, snow[1] + (piste[1] - snow[1]) * mask, snow[2] + (piste[2] - snow[2]) * mask] : snow;
      const sn = [base[0] + (iceC[0] - base[0]) * ice, base[1] + (iceC[1] - base[1]) * ice, base[2] + (iceC[2] - base[2]) * ice];
      // canyon floor: wind-scoured streaks and dips picked out so the snow never reads as one flat sheet
      const streak = t.canyon ? 1 + t.noise(d / 2.6, s / 17) * 0.07 + t.noiseB(d / 7, s / 6) * 0.05 : 1;
      for (let c = 0; c < 3; c++) this.C[k * 3 + c] = sn[c] * ao * streak;
      this.T[k * 4] = d; this.T[k * 4 + 1] = mask * (t.canyon ? 0.4 : 1); this.T[k * 4 + 2] = ice; this.T[k * 4 + 3] = s;
    }
  }

  buildChunk(i0, j0) {
    const t = this.track;
    const i1 = Math.min(i0 + CH, t.nx - 1), j1 = Math.min(j0 + CH, t.nz - 1);
    const lods = [1, 2, 4].map((step) => this.chunkGeometry(i0, j0, i1, j1, step));
    const mesh = new THREE.Mesh(lods[0], this.mat);
    mesh.receiveShadow = true; mesh.castShadow = false;
    mesh.matrixAutoUpdate = false;
    lods.forEach((g) => g.computeBoundingSphere());
    const c = lods[0].boundingSphere.center;
    this.group.add(mesh);
    this.chunks.push({ mesh, lods, cx: c.x, cz: c.z, lod: 0 });
  }

  chunkGeometry(i0, j0, i1, j1, step) {
    const t = this.track;
    const is = [], js = [];
    for (let i = i0; i < i1; i += step) is.push(i); is.push(i1);
    for (let j = j0; j < j1; j += step) js.push(j); js.push(j1);
    const w = is.length, h = js.length;
    const vcount = w * h + 2 * (w + h) * 1;
    const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3), col = new Float32Array(vcount * 3), trk = new Float32Array(vcount * 4);
    let v = 0;
    const put = (i, j, drop) => {
      const k = j * t.nx + i;
      // the cliff step, and the ground sunk out of the way where finer meshes take over (cliff lip, stream)
      const s = t.S[k];
      let y = t.H[k];
      if (t.cliff && s > t.cliff.s - 2.7) y -= t.cliff.h;
      if (t.stream && s > t.stream.s0 - 1.6 && s < t.stream.s1 + 1.6) y -= t.stream.depth + 0.6;
      pos[v * 3] = t.x0 + i * t.cell; pos[v * 3 + 1] = y - drop; pos[v * 3 + 2] = t.z0 + j * t.cell;
      for (let c = 0; c < 3; c++) { nor[v * 3 + c] = this.N[k * 3 + c]; col[v * 3 + c] = this.C[k * 3 + c]; }
      for (let c = 0; c < 4; c++) trk[v * 4 + c] = this.T[k * 4 + c];
      return v++;
    };
    const grid = [];
    for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) grid.push(put(is[a], js[b], 0));
    const idx = [];
    for (let b = 0; b < h - 1; b++) for (let a = 0; a < w - 1; a++) {
      const p = grid[b * w + a], q = grid[b * w + a + 1], r = grid[(b + 1) * w + a], s = grid[(b + 1) * w + a + 1];
      idx.push(p, r, q, q, r, s);
    }
    // skirts hide cracks between LODs
    const skirt = (edge) => {
      const top = edge.map((e) => e[0]), bot = edge.map((e) => put(e[1], e[2], 8));
      for (let n = 0; n < top.length - 1; n++) idx.push(top[n], bot[n], top[n + 1], top[n + 1], bot[n], bot[n + 1], top[n], top[n + 1], bot[n], top[n + 1], bot[n + 1], bot[n]);
    };
    skirt(is.map((ii, a) => [grid[a], ii, js[0]]));
    skirt(is.map((ii, a) => [grid[(h - 1) * w + a], ii, js[h - 1]]));
    skirt(js.map((jj, b) => [grid[b * w], is[0], jj]));
    skirt(js.map((jj, b) => [grid[b * w + w - 1], is[w - 1], jj]));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, v * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor.subarray(0, v * 3), 3));
    g.setAttribute('color', new THREE.BufferAttribute(col.subarray(0, v * 3), 3));
    g.setAttribute('trk', new THREE.BufferAttribute(trk.subarray(0, v * 4), 4));
    g.setIndex(idx);
    return g;
  }

  update(camPos, lodScale = 1) {
    for (const c of this.chunks) {
      const d = Math.hypot(c.cx - camPos.x, c.cz - camPos.z);
      const lod = d < 260 * lodScale ? 0 : d < 750 * lodScale ? 1 : 2;
      if (lod !== c.lod) { c.lod = lod; c.mesh.geometry = c.lods[lod]; }
    }
  }
}

// Distant mountain range around the valley: snow-capped ridged peaks that fog turns blue.
// distant mountains: snow lines broken up by noise, rock with layered colour and large-scale relief
function peakMaterial() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, fog: true });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPW; varying vec3 vPN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvPW = (modelMatrix * vec4(transformed, 1.0)).xyz; vPN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vPW; varying vec3 vPN;
float ph(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float pn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(ph(i),ph(i+vec2(1,0)),f.x), mix(ph(i+vec2(0,1)),ph(i+vec2(1,1)),f.x), f.y); }
float pf(vec2 p){ float fw = length(fwidth(p)); float a = 0.5, s = 0.0, f = 1.0;
  for (int i = 0; i < 5; i++) { float k = 1.0 - smoothstep(0.2, 0.5, fw * f); if (k <= 0.0) { s += a * (1.0 - exp2(float(i) - 5.0)); break; } s += a * mix(0.5, pn(p), k); p = p * 2.07 + vec2(13.7, 7.3); f *= 2.07; a *= 0.5; } return s; }
vec2 puv(){ if (vPN.y > 0.85) return vPW.xz; return abs(vPN.x) > abs(vPN.z) ? vPW.zy : vPW.xy; }
vec3 pBump(vec3 sp, vec3 sn, vec2 dh){ vec3 sx = dFdx(sp), sy = dFdy(sp), r1 = cross(sy, sn), r2 = cross(sn, sx); float det = dot(sx, r1); return normalize(abs(det) * sn - sign(det) * (dh.x * r1 + dh.y * r2)); }
`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec2 uv = puv();
  float n = pf(uv * 0.006);
  float prior = smoothstep(0.3, 0.85, vColor.g);
  float snow = smoothstep(0.42, 0.58, prior + (n - 0.5) * 0.7 + (vPN.y - 0.7) * 0.6);
  float strata = 0.5 + 0.5 * sin(vPW.y * 0.035 + n * 9.0 + pf(uv * 0.003) * 6.0);
  vec3 rock = mix(vec3(0.22, 0.21, 0.21), vec3(0.42, 0.38, 0.35), strata * 0.12 + pf(uv * 0.02) * 0.9);
  diffuseColor.rgb = mix(rock, vec3(0.9, 0.93, 0.98) * (0.92 + 0.08 * n), snow);
}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec2 uv = puv();
  float hb = pf(uv * 0.012) * 40.0 + pf(uv * 0.05) * 10.0;
  normal = pBump(-vViewPosition, normal, vec2(dFdx(hb), dFdy(hb)));
}`);
  };
  mat.customProgramCacheKey = () => 'peaks-v3';
  return mat;
}

export function buildPeaks(track, noise, rand) {
  const group = new THREE.Group();
  const mat = peakMaterial();
  const cx = track.x0 + (track.nx * track.cell) / 2, cz = track.z0 + (track.nz * track.cell) / 2;
  const span = Math.max(track.nx, track.nz) * track.cell;
  const baseY = track.yc(track.L) - 200;
  const count = 34;
  const refs = [0.1, 0.4, 0.7, 0.95].map((f) => ({ ...track.pointSD(track.L * f, 0), y: track.yc(track.L * f) }));
  const minGround = (x, z, r) => {
    const i0 = Math.max(0, Math.floor((x - r - track.x0) / track.cell)), i1 = Math.min(track.nx - 1, Math.ceil((x + r - track.x0) / track.cell));
    const j0 = Math.max(0, Math.floor((z - r - track.z0) / track.cell)), j1 = Math.min(track.nz - 1, Math.ceil((z + r - track.z0) / track.cell));
    let m = Infinity;
    for (let j = j0; j <= j1; j += 2) for (let i = i0; i <= i1; i += 2) m = Math.min(m, track.H[j * track.nx + i]);
    return m;
  };
  for (let n = 0; n < count; n++) {
    const ang = (n / count) * Math.PI * 2 + rand() * 0.15;
    const rad = span * 0.55 + 1600 + rand() * 3200;
    const size = 4600 + rand() * 3800, height = 1100 + rand() * 1500 + (rad > span ? 500 : 0);
    const seg = 72;
    const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
    const p = g.attributes.position, col = new Float32Array(p.count * 3);
    const ox = rand() * 100, oz = rand() * 100;
    // place first, so vertices over the playable terrain can be kept under it
    const px = cx + Math.sin(ang) * rad, pz = cz + Math.cos(ang) * rad;
    const py = baseY + (rand() - 0.3) * 300 + clamp((cz - (cz + Math.cos(ang) * rad)) * 0.12, -500, 700);
    const rot = rand() * 6.28, cr = Math.cos(rot), sr = Math.sin(rot);
    const spacing = (size / seg) * 1.05;
    const x0 = track.x0 + track.cell, x1 = track.x0 + (track.nx - 2) * track.cell, z0 = track.z0 + track.cell, z1 = track.z0 + (track.nz - 2) * track.cell;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k) / size, z = p.getZ(k) / size;
      const r = Math.hypot(x, z) * 2;
      const fall = Math.max(0, 1 - r); const shape = fall * fall * (3 - 2 * fall);
      let rid = 0, a = 1, f = 1.6, w = 1;
      for (let o = 0; o < 6; o++) { let v = 1 - Math.abs(noise(x * f + ox, z * f + oz)); v *= v * w; w = Math.min(1, v * 1.7); rid += v * a; a *= 0.5; f *= 2.05; }
      // the square's flat rim dives out of sight so it never reads as a grey slab on the horizon
      let y = shape * height * (0.68 + 0.42 * rid) - smoothstep(0.7, 1.0, r) * 1400;
      const wx = px + p.getX(k) * cr + p.getZ(k) * sr, wz = pz - p.getX(k) * sr + p.getZ(k) * cr;
      // over the playable terrain the peak stays under the ground; outside it, it may only rise
      // gradually from the terrain's edge, so it continues the valley instead of walling it off
      // (the lowest ground within one vertex spacing, so no triangle can cut through a valley between vertices)
      const ex = clamp(wx, x0, x1), ez = clamp(wz, z0, z1);
      const out = Math.hypot(wx - ex, wz - ez);
      if (out < 2000) y = Math.min(y, minGround(ex, ez, spacing) - 40 + out * 0.75 - py);
      // a broad gap down-valley, where the low sun hangs: seen from anywhere along the course, ridges there stay under its line
      for (const r of refs) {
        const gdx = wx - r.x, gdz = wz - r.z, gap = smoothstep(1.05, 0.55, Math.abs(Math.atan2(gdx, gdz) + 0.03));
        const cap = r.y + Math.hypot(gdx, gdz) * (0.035 + 0.05 * rid);
        if (gap > 0 && y + py > cap) y += (cap - py - y) * gap;
      }
      p.setY(k, y);
    }
    g.computeVertexNormals();
    const nrm = g.attributes.normal;
    for (let k = 0; k < p.count; k++) {
      const y = p.getY(k) / height, ny = nrm.getY(k);
      const snow = smoothstep(0.62, 0.78, ny + Math.max(0, y) * 0.25) * smoothstep(0.08, 0.25, y);
      const r0 = 0.30, g0 = 0.29, b0 = 0.30;
      col[k * 3] = r0 + (0.94 - r0) * snow; col[k * 3 + 1] = g0 + (0.96 - g0) * snow; col[k * 3 + 2] = b0 + (1.0 - b0) * snow;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, mat);
    m.position.set(px, py, pz);
    m.rotation.y = rot;
    group.add(m);
  }
  return group;
}
