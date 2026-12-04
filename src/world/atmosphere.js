// Mist and sun scattering. Replaces three's fog chunks, so every fogged material gets, besides the
// ordinary distance haze, a layer of drifting mist that pools below the rider and lights up toward the sun.
import * as THREE from 'three';

// Float32Arrays are shared by reference when three clones a shader's uniforms, so writing here reaches every material.
export const MIST = {
  a: new Float32Array([0, 1, 0, 0]),  // light direction (world), forward-scatter strength
  b: new Float32Array([1, 1, 1, 0]),  // scattered light colour, mist density
  c: new Float32Array([0, 0, 0, 0]),  // height of the mist's top (world y), time
};

for (const lib of Object.values(THREE.ShaderLib)) {
  lib.uniforms.uMistA = { value: MIST.a }; lib.uniforms.uMistB = { value: MIST.b }; lib.uniforms.uMistC = { value: MIST.c };
}

THREE.ShaderChunk.fog_pars_vertex = `#ifdef USE_FOG
  varying vec3 vFogRay;
#endif`;
THREE.ShaderChunk.fog_vertex = `#ifdef USE_FOG
  vFogRay = (vec4(mvPosition.xyz, 0.0) * viewMatrix).xyz; // camera-to-surface, in world axes
#endif`;
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform vec4 uMistA, uMistB, uMistC;
  varying vec3 vFogRay;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif`;
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
  {
    float fd = length(vFogRay);
    vec3 fdir = vFogRay / max(fd, 0.001);
    #ifdef FOG_EXP2
      float haze = 1.0 - exp(-fogDensity * fogDensity * fd * fd);
    #else
      float haze = smoothstep(fogNear, fogFar, fd);
    #endif
    // mist: thicker the further below its top the view line runs, broken into slow drifting banks
    float mist = 0.0;
    if (fd > 22.0) {
      vec3 mp = cameraPosition + vFogRay * 0.7;
      float low = min(exp((uMistC.x - mp.y) * 0.035), 2.4);
      float bank = sin(mp.x * 0.023 + 2.0 * sin(mp.z * 0.011 + uMistC.y * 0.05)) * sin(mp.z * 0.017 - uMistC.y * 0.07 + 1.7 * sin(mp.x * 0.009 + mp.y * 0.06));
      mist = (1.0 - exp(-uMistB.w * low * (1.0 + 0.75 * bank) * (fd - 22.0))) * 0.8;
    }
    float mu = max(dot(fdir, uMistA.xyz), 0.0);
    float mu2 = mu * mu, mu6 = mu2 * mu2 * mu2;
    vec3 fc = mix(fogColor, uMistB.rgb, clamp(mu6 * uMistA.w, 0.0, 0.9)) + uMistB.rgb * (mu6 * mu6 * mu6 * mu6 * uMistA.w * 0.5);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, 1.0 - (1.0 - haze) * (1.0 - mist));
  }
#endif`;
