import * as THREE from 'three';

export const FOG = new THREE.Color(0x9ea3af); // keep in step with --fog in index.css

// Hazy light: brighter up and to the right, with a soft dark patch. Fog uses the same
// colour as the sky behind it, so distant things dissolve instead of greying out.
const SKY = /* glsl */ `
  vec3 skyColor(vec3 base, vec3 d) {
    float light = 0.86 + 0.26 * smoothstep(-0.3, 0.45, d.x * 0.8 + d.y * 0.7);
    light -= 0.16 * exp(-dot(d.xy - vec2(0.16, -0.02), d.xy - vec2(0.16, -0.02)) * 26.0);
    light += 0.07 * sin(d.x * 9.0 + 1.0) * sin(d.y * 11.0 + d.x * 4.0);
    return base * light * mix(vec3(0.985, 0.99, 1.03), vec3(1.0), smoothstep(0.8, 1.1, light));
  }`;

Object.assign(THREE.ShaderChunk, {
  fog_pars_vertex: '#ifdef USE_FOG\n varying vec3 vAir;\n#endif',
  fog_vertex: '#ifdef USE_FOG\n vAir = mvPosition.xyz * mat3(viewMatrix);\n#endif',
  fog_pars_fragment: `#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogDensity; varying vec3 vAir;\n${SKY}\n#endif`,
  fog_fragment: /* glsl */ `
    #ifdef USE_FOG
      float airDepth = length(vAir);
      float airY = vAir.y + cameraPosition.y;
      float valley = max(0.0, airDepth - 17.0) * 0.045 * exp(-max(0.0, airY + 1.0) * 0.42);
      float airAmount = 1.0 - exp(-airDepth * fogDensity - valley);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, skyColor(fogColor, vAir / airDepth) * (1.0 + 0.1 * valley / (1.0 + valley)), airAmount);
    #endif`,
});

export function makeSky() {
  const geometry = new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  const sky = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
    uniforms: { uFog: { value: FOG } },
    vertexShader: `varying vec3 vDir; void main() {
      vDir = (inverse(projectionMatrix) * vec4(position.xy, 1.0, 1.0)).xyz * mat3(viewMatrix);
      gl_Position = vec4(position.xy, 0.9999, 1.0); }`,
    fragmentShader: `uniform vec3 uFog; varying vec3 vDir; ${SKY}
      void main() { gl_FragColor = vec4(skyColor(uFog, normalize(vDir)), 1.0); }`,
    depthWrite: false, depthTest: false,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  return sky;
}

// Snow that wraps around the camera and blows with the wind. Moves on the GPU only.
export function makeSnow(uniforms, count = 700) {
  const at = Float32Array.from({ length: count * 3 }, Math.random);
  const snow = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(at, 3)),
    new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false,
      vertexShader: /* glsl */ `
        uniform vec3 uBlow; uniform float uTime, uScale; varying float vA;
        void main() {
          vec3 box = vec3(26.0, 16.0, 26.0);
          vec3 p = position * box + uBlow * (0.7 + position.zxy * 0.6);
          p += sin(uTime * (0.4 + position.yzx) + position * 40.0) * 0.25;
          p = mod(p - cameraPosition, box) - box * 0.5;
          vec4 view = viewMatrix * vec4(p + cameraPosition, 1.0);
          gl_Position = projectionMatrix * view;
          gl_PointSize = clamp((0.02 + 0.035 * position.x * position.y) * uScale / -view.z, 1.0, 14.0);
          vA = smoothstep(0.6, 3.0, -view.z) * smoothstep(15.0, 7.0, -view.z);
        }`,
      fragmentShader: `varying float vA; void main() {
        float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.0), smoothstep(0.5, 0.1, r) * vA * 0.75); }`,
    }),
  );
  snow.frustumCulled = false;
  return snow;
}
