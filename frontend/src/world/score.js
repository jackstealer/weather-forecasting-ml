import * as THREE from 'three';
import { seeded } from './noise';
import { FOG } from './air';
import { makeBlock, stoneMaterial } from './stone';

const { lerp, smoothstep, smootherstep } = THREE.MathUtils;

const COUNT = 16000;
const W = 900, H = 360;

// Points spread over the shape of a piece of text.
function sampleText(text) {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.font = '800 230px "Martian Mono Variable", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, H / 2, W - 40);
  const { data } = ctx.getImageData(0, 0, W, H);
  const filled = [];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) if (data[(y * W + x) * 4 + 3] > 128) filled.push([x, y]);
  const random = seeded(99);
  const out = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    const [x, y] = filled[Math.floor(random() * filled.length)];
    out[i * 3] = (x + random() * 2 - W / 2) / 110;
    out[i * 3 + 1] = (H / 2 - y + random() * 2) / 110;
    out[i * 3 + 2] = (random() - 0.5) * 0.75;
  }
  return out;
}

const vertexShader = /* glsl */ `
  attribute vec3 aFrom; attribute vec4 aSeed;
  uniform float uTime, uMorph, uGather, uScale; uniform vec2 uPointer;
  varying float vShade; varying float vFog; varying float vHot;
  void main() {
    float m = smoothstep(0.0, 1.0, clamp(uMorph * 1.6 - aSeed.x * 0.6, 0.0, 1.0));
    vec3 p = mix(aFrom, position, m);
    vec3 wander = aSeed.yzw * 2.0 - 1.0;
    p += wander * sin(m * 3.14159) * 1.6;
    float g = smoothstep(0.0, 1.0, clamp(uGather * 1.5 - aSeed.y * 0.5, 0.0, 1.0));
    // Before it takes shape the number is a hot, churning cloud
    float a = aSeed.z * 6.283 + uTime * (0.6 + aSeed.x) + aSeed.w * 4.0, tilt = aSeed.y * 2.0 - 1.0;
    vec3 cloud = vec3(cos(a) * sqrt(1.0 - tilt * tilt), tilt * 0.8, sin(a) * sqrt(1.0 - tilt * tilt)) * (0.1 + pow(aSeed.x, 1.5) * 1.5);
    cloud += 0.22 * sin(cloud.yzx * 5.0 + uTime * 1.6);
    p = mix(cloud, p, g) + wander * sin(g * 3.14159) * 1.1;
    vHot = 1.0 - g;
    p.xy += sin(uTime * 0.7 + aSeed.zw * 6.28) * 0.014;
    vec2 away = p.xy - uPointer;
    float d = length(away);
    float push = exp(-d * d * 3.0);
    p.xy += away / max(d, 0.05) * 0.55 * push;
    p.z += 0.7 * push;
    vec4 view = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * view;
    gl_PointSize = (0.036 + aSeed.x * 0.034) * uScale / -view.z;
    vShade = 0.25 + 0.75 * smoothstep(-0.4, 0.5, p.z) * (0.6 + 0.4 * aSeed.w);
    vFog = 1.0 - exp(-pow(view.z * 0.022, 2.0));
  }`;

const fragmentShader = /* glsl */ `
  uniform vec3 uFog; varying float vShade; varying float vFog; varying float vHot;
  void main() {
    vec2 q = gl_PointCoord * 2.0 - 1.0;
    float r = dot(q, q);
    if (r > 1.0) discard;
    vec3 n = vec3(q.x, -q.y, sqrt(1.0 - r));
    float light = max(0.0, dot(n, normalize(vec3(-0.4, 0.8, 0.5))));
    vec3 c = mix(vec3(0.07, 0.078, 0.1), vec3(1.0, 1.05, 1.16), light * vShade);
    c = mix(c, vec3(0.62, 0.76, 0.95), vHot * 0.8);
    gl_FragColor = vec4(mix(c, uFog, vFog), 1.0);
  }`;

export function makeScore(rock) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
  geometry.setAttribute('aFrom', new THREE.BufferAttribute(new Float32Array(COUNT * 3), 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(Float32Array.from({ length: COUNT * 4 }, seeded(8)), 4));
  const uniforms = {
    uTime: { value: 0 }, uMorph: { value: 1 }, uGather: { value: 0 }, uScale: { value: 800 },
    uPointer: { value: new THREE.Vector2(99, 99) }, uFog: { value: FOG },
  };
  const points = new THREE.Points(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader }));
  points.frustumCulled = false;
  const group = new THREE.Group();
  group.add(points);

  // The stage: wide stone steps with light under their rims, and the ring we fell through above.
  const stone = stoneMaterial(rock, { color: 0x70757f, scale: 0.3, uniforms: { uGlow: { value: 0 } } });
  const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.95, 1.12, 1.4), fog: false });
  const steps = [[1.95, 0.34, -2.35], [3.9, 0.3, -2.62], [6.4, 0.3, -2.9], [10, 0.3, -3.2]].map(([radius, height, top], i) => {
    const step = new THREE.Group();
    const disc = new THREE.Mesh(makeBlock([2, 2, height], (p) => {
      const m = Math.max(Math.abs(p.x), Math.abs(p.y)), l = Math.hypot(p.x, p.y) || 1; // a square pressed into a disc
      return p.set((p.x / l) * m * radius, p.z, (-p.y / l) * m * radius);
    }, { radius: 0.05, rough: 0.012, seed: i, parts: [40, 40, 4] }), stone);
    disc.receiveShadow = true;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(radius + 0.03, 0.028, 8, 160).rotateX(Math.PI / 2), light);
    rim.position.y = -height / 2 + 0.03;
    if (i === 1 || i === 2) step.add(rim);
    step.add(disc);
    step.position.y = top - height / 2;
    group.add(step);
    return { step, y: step.position.y };
  });
  const halo = new THREE.Mesh(new THREE.TorusGeometry(3.4, 0.11, 12, 128).rotateX(Math.PI / 2), light);
  halo.position.y = 7.4;
  group.add(halo);

  let current = null;
  let morph = 1;
  return {
    group,
    uniforms,
    pose(local, intro, out) {
      const t = smootherstep(local, -0.62, 0); // straight down through the ring, then round to the front
      out.aim.set(0, lerp(-1.6, -0.7, t), 0);
      out.dist = lerp(12, 14.6, t);
      out.elev = lerp(1.5, 0.115, t);
      out.azim = lerp(-1.1, 0, t);
      out.wide = [0.2 * smoothstep(t, 0.3, 1), -0.04 * t];
      out.tall = [0, -0.26 * smoothstep(t, 0.3, 1)];
    },
    setScore(text) {
      if (text === current) return;
      const { position, aFrom } = geometry.attributes;
      const next = sampleText(text);
      aFrom.array.set(current === null ? next : position.array);
      position.array.set(next);
      position.needsUpdate = aFrom.needsUpdate = true;
      morph = current === null ? 1 : 0;
      current = text;
    },
    update(time, dt, local, ray, still, intro, pointer) {
      morph = still ? 1 : Math.min(1, morph + dt / 1.1);
      uniforms.uMorph.value = morph;
      uniforms.uTime.value = time;
      uniforms.uGather.value = still ? 1 : smoothstep(local, -0.42, -0.02);
      steps.forEach(({ step, y }, i) => { step.position.y = y - smootherstep(-local, 0, 0.55) * i * 0.5; });
      points.rotation.y = pointer.x * 0.16;
      points.rotation.x = -pointer.y * 0.08;
    },
  };
}
