import * as THREE from 'three';
import { FOG } from './air';

const vertexShader = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const NOISE = /* glsl */ `
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
  float fbm(vec2 p) { return noise(p) * 0.52 + noise(p * 2.1 + 7.0) * 0.27 + noise(p * 4.6 + 3.0) * 0.21; }`;

// Joins two scenes. Mode 1: fog climbs the screen, melting the old scene into colour smears.
// Mode 2: the new scene opens through a ring of light.
export const joinMaterial = () => new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false, vertexShader,
  uniforms: {
    tOld: { value: null }, tNew: { value: null }, uMode: { value: 0 }, uT: { value: 0 }, uTime: { value: 0 },
    uAspect: { value: 1 }, uSpeed: { value: 0 }, uFog: { value: FOG },
  },
  fragmentShader: /* glsl */ `
    uniform sampler2D tOld, tNew; uniform int uMode; uniform float uT, uTime, uAspect, uSpeed; uniform vec3 uFog; varying vec2 vUv;
    ${NOISE}
    // Splits light into colours along a path, with grain to hide the steps
    vec3 smear(sampler2D map, vec2 uv, vec2 path) {
      vec3 sum = vec3(0.0), total = vec3(0.0);
      float jitter = hash(gl_FragCoord.xy + fract(uTime) * 61.0);
      for (int i = 0; i < 6; i++) {
        float t = (float(i) + jitter) / 6.0;
        vec3 w = max(vec3(0.0), 1.0 - abs(vec3(t) - vec3(0.12, 0.5, 0.88)) * vec3(2.4, 2.2, 2.4));
        sum += texture2D(map, uv + path * (t - 0.15)).rgb * w; total += w;
      }
      return sum / total;
    }
    void main() {
      if (uMode == 0) { gl_FragColor = vec4(texture2D(tOld, vUv).rgb, 1.0); return; }
      vec2 p = vUv * vec2(uAspect, 1.0);
      vec3 col;
      if (uMode == 1) {
        float cloud = fbm(p * vec2(1.7, 2.3) + vec2(uTime * 0.04, -uT * 2.2));
        float line = mix(-0.42, 1.42, uT);
        float d = vUv.y - line + (cloud - 0.5) * 0.5; // above the line: old scene
        float near = exp(-d * d * 11.0);
        if (d > 0.0) {
          // Blocks of the picture slip sideways just ahead of the fog
          vec2 cell = floor(p * vec2(17.0, 46.0));
          float slip = step(0.6, noise(cell * 0.16 + floor(uT * 26.0) * 0.37)) * step(0.35, hash(cell + 3.0)) * smoothstep(0.42, 0.08, d);
          vec2 uv = vUv + vec2((hash(cell) - 0.5) * 0.07, (hash(cell + 9.0) - 0.5) * 0.035) * slip;
          float melt = smoothstep(0.55, 0.05, d);
          float rake = noise(vec2(p.x * 16.0, cloud * 3.0));
          vec2 path = vec2((cloud - 0.5) * 0.05, -(0.05 + 0.17 * rake)) * melt * melt + vec2(0.01, 0.0) * slip;
          col = melt > 0.02 ? smear(tOld, uv, path) : texture2D(tOld, vUv).rgb;
        } else {
          float settle = smoothstep(-0.45, 0.0, d);
          vec2 path = vec2(0.0, 0.07 * settle * settle);
          col = settle > 0.02 ? smear(tNew, vUv, path) : texture2D(tNew, vUv).rgb;
        }
        float wisps = fbm(p * vec2(3.1, 4.2) - vec2(uTime * 0.05, uT * 4.0));
        float mist = clamp(near * (0.72 + wisps * 0.75), 0.0, 1.0);
        col = mix(col, uFog * (0.93 + 0.3 * wisps), mist);
      } else {
        vec2 c = (vUv - 0.5) * vec2(uAspect, 1.0);
        float r = length(c); vec2 dir = c / max(r, 1e-4);
        float turn = noise(dir * 4.0 + uTime * 0.2);
        float size = uT * uT * (0.6 * uAspect + 0.75);
        float d = r - size - (turn - 0.5) * 0.05 * smoothstep(0.0, 0.25, uT);
        float band = 0.03 + size * 0.1;
        if (d < 0.0) col = smear(tNew, vUv, -dir * 0.07 * exp(d / band));
        else col = smear(tOld, vUv, dir * 0.16 * exp(-d / band) + vec2(-dir.y, dir.x) * (turn - 0.5) * 0.12 * exp(-d / band));
        float rays = noise(dir * 9.0 + vec2(uTime * 0.35, d * 5.0)) * 0.7 + noise(dir * 27.0 + uTime * 0.3) * 0.3;
        float light = exp(-abs(d) / (band * (d > 0.0 ? 0.5 + rays * 0.9 : 0.16)));
        col += vec3(0.82, 0.95, 1.22) * light * 0.8 * smoothstep(0.0, 0.2, uT) * smoothstep(1.0, 0.85, uT);
      }
      gl_FragColor = vec4(col, 1.0);
    }`,
});

// Last step: lens colour fringe, vignette, grain, and conversion for the screen.
export const finishMaterial = () => new THREE.ShaderMaterial({
  depthTest: false, depthWrite: false, vertexShader,
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uSpeed: { value: 0 } },
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime, uSpeed; varying vec2 vUv;
    float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
    void main() {
      vec2 c = vUv - 0.5; float edge = dot(c, c);
      vec2 split = c * edge * 0.012 + vec2(0.0, uSpeed * 0.004 * (0.3 + edge * 3.0));
      vec3 col = vec3(texture2D(tDiffuse, vUv + split).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - split).b);
      col *= 1.0 - edge * 0.34;
      vec3 over = max(col - 0.72, 0.0);
      col = min(col, 0.72) + 0.28 * (1.0 - exp(-over / 0.28)); // bright light rolls off softly
      gl_FragColor = linearToOutputTexel(vec4(col, 1.0));
      gl_FragColor.rgb += (hash(gl_FragCoord.xy + fract(uTime) * 91.0) - 0.5) * 0.022;
    }`,
});
