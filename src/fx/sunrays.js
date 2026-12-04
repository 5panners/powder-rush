// Sun shafts. The scene leaves a mask in its alpha channel (sky 0, anything solid 1); at quarter size
// the open sky around the sun is smeared away from it in two passes, which is as smooth as 144 samples.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const MASK = `uniform sampler2D tScene; uniform vec2 uSun; uniform float uAspect, uTime; varying vec2 vUv;
  void main(){
    vec2 d = (vUv - uSun) * vec2(uAspect, 1.0); float r = length(d);
    float open = 1.0 - clamp(texture2D(tScene, vUv).a, 0.0, 1.0);
    // uneven brightness around the sun makes separate shafts even through an empty sky
    float a = atan(d.y, d.x);
    float shafts = 0.62 + 0.38 * sin(a * 13.0 + uTime * 0.21 + 2.0 * sin(a * 5.0 - uTime * 0.13)) * sin(a * 7.0 - uTime * 0.17);
    gl_FragColor = vec4(open * (exp(-r * 6.0) + 0.3 * exp(-r * 1.8)) * mix(1.0, shafts * 1.35, smoothstep(0.03, 0.2, r)));
  }`;
const BLUR = `uniform sampler2D tMask; uniform vec2 uSun; uniform float uStep; varying vec2 vUv;
  void main(){
    vec2 dv = (uSun - vUv) * uStep;
    vec2 p = vUv + dv * fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) * 0.6;
    float sum = 0.0, w = 1.0, tw = 0.0;
    for (int i = 0; i < 12; i++) { sum += texture2D(tMask, p).r * w; tw += w; w *= 0.93; p += dv; }
    gl_FragColor = vec4(sum / tw);
  }`;

export class SunRaysPass extends Pass {
  constructor() {
    super();
    this.needsSwap = false;
    const rt = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.a = rt(); this.b = rt();
    const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, depthTest: false, depthWrite: false });
    this.sun = new THREE.Vector2(0.5, 0.8);
    this.maskMat = mat(MASK, { tScene: { value: null }, uSun: { value: this.sun }, uAspect: { value: 1.6 }, uTime: { value: 0 } });
    this.blurMat = mat(BLUR, { tMask: { value: null }, uSun: { value: this.sun }, uStep: { value: 0 } });
    this.quad = new FullScreenQuad(this.maskMat);
    this.amount = 0;
  }
  get texture() { return this.a.texture; }
  setSize(w, h) {
    this.a.setSize(Math.max(1, w >> 2), Math.max(1, h >> 2)); this.b.setSize(this.a.width, this.a.height);
    this.maskMat.uniforms.uAspect.value = w / h;
  }
  render(renderer, writeBuffer, readBuffer) {
    if (this.amount <= 0.004) return;
    const draw = (m, target) => { this.quad.material = m; renderer.setRenderTarget(target); this.quad.render(renderer); };
    this.maskMat.uniforms.tScene.value = readBuffer.texture;
    draw(this.maskMat, this.a);
    const u = this.blurMat.uniforms;
    u.tMask.value = this.a.texture; u.uStep.value = 0.9 / 12; draw(this.blurMat, this.b);
    u.tMask.value = this.b.texture; u.uStep.value = 0.9 / 144; draw(this.blurMat, this.a);
  }
}
