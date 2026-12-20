import * as THREE from 'three';
import { seeded } from './noise';
import { makeBlock, stoneMaterial } from './stone';

const { lerp, smoothstep, smootherstep } = THREE.MathUtils;
const MAX = 168;
const RADIUS = 3.75;
const LOW = new THREE.Color(0x6e7480);
const HIGH = new THREE.Color(0xe3ebf8);

// Stone rings broken into arcs: [inner, outer, height, y, arcs]. They lock together on arrival.
const RINGS = [[4.45, 5.15, 0.5, -0.4, 7], [2.45, 3.05, 0.34, -0.36, 6], [1.3, 1.95, 0.42, -0.4, 5]];

export function makeDial(rock) {
  const group = new THREE.Group();
  const stone = stoneMaterial(rock, { color: 0x80858f, scale: 0.5, uniforms: { uGlow: { value: 0 } } });
  const random = seeded(31);
  const arcs = [];
  for (const [inner, outer, height, y, count] of RINGS) {
    const cuts = Array.from({ length: count }, (_, i) => (i + (random() - 0.5) * 0.45) / count * Math.PI * 2);
    cuts.forEach((from, i) => {
      const to = i + 1 < count ? cuts[i + 1] : cuts[0] + Math.PI * 2;
      const mid = (from + to) / 2, r = (inner + outer) / 2, span = to - from - 0.07 / r;
      const geometry = makeBlock([span * r, outer - inner, height], (p) => {
        const a = mid + p.x / r, d = r + p.y;
        return p.set(Math.cos(a) * d, y + p.z, Math.sin(a) * d);
      }, { seed: i + inner * 9, parts: [26, 5, 4], radius: 0.06, rough: 0.025 });
      const mesh = new THREE.Mesh(geometry, stone);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      arcs.push({
        mesh, home: geometry.userData.center, dir: new THREE.Vector3(Math.cos(mid), 0, Math.sin(mid)),
        delay: random() * 0.35, spin: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(5), lift: 1 + random() * 4,
      });
    });
  }

  // Light streaming between the rings
  const power = { value: 0 }, clock = { value: 0 };
  const flare = new THREE.Mesh(new THREE.RingGeometry(0.2, 4.6, 128, 1).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uPower: power, uTime: clock }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: 'varying vec2 vAt; void main() { vAt = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uPower, uTime; varying vec2 vAt;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
      void main() {
        float r = length(vAt); vec2 d = vAt / r;
        float flow = noise(d * 5.0 + vec2(r * 1.2 - uTime * 0.5, uTime * 0.12)) * 0.6 + noise(d * 13.0 - vec2(uTime * 0.2, r * 3.0 + uTime * 0.7)) * 0.4;
        float rim = exp(-abs(r - 4.42) * 5.5) + exp(-abs(r - 3.12) * 9.0) * 0.5 + exp(-abs(r - 2.0) * 10.0) * 0.35;
        float veil = smoothstep(4.5, 3.0, r) * smoothstep(0.5, 3.0, r) * smoothstep(0.45, 0.85, flow) * 0.35;
        gl_FragColor = vec4(vec3(0.78, 0.92, 1.2) * (rim * (0.45 + flow) + veil) * uPower, 1.0);
      }`,
  }));
  flare.position.y = -0.3;
  group.add(flare);

  const bars = new THREE.InstancedMesh(
    makeBlock([1, 1, 1], (p) => p, { radius: 0.05, rough: 0.01, parts: [4, 4, 4] }).translate(0, 0.5, 0),
    new THREE.MeshStandardMaterial({ roughness: 0.6, normalMap: rock, normalScale: new THREE.Vector2(0.6, 0.6) }),
    MAX,
  );
  bars.castShadow = bars.receiveShadow = true;
  bars.frustumCulled = false;
  group.add(bars);

  let count = 48;
  const heights = new Float32Array(MAX).fill(0.25);
  let targets = new Float32Array(MAX).fill(0.25);
  let active = 0;
  const matrix = new THREE.Matrix4(), quaternion = new THREE.Quaternion(), tumble = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0), position = new THREE.Vector3(), scale = new THREE.Vector3();
  const color = new THREE.Color();
  const loose = Array.from({ length: MAX }, () => ({
    axis: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize(), far: 1 + random() * 3.2, high: (random() - 0.35) * 5, late: random() * 0.25,
  }));

  return {
    group,
    setForecast(temps) {
      count = Math.min(temps.length, MAX);
      const min = Math.min(...temps);
      const span = Math.max(Math.max(...temps) - min, 1);
      targets = Float32Array.from({ length: MAX }, (_, i) => (i < count ? 0.25 + ((temps[i] - min) / span) * 1.55 : 0));
    },
    setActive(i) { active = i; },
    pose(local, intro, out) {
      const come = smootherstep(-local, 0, 1), go = smootherstep(local, 0, 0.8);
      out.aim.set(0, come * 5, 0);
      out.dist = lerp(18.8 + come * 3, 10, go);
      out.elev = lerp(0.6 + come * 0.35, 1.5, smoothstep(local, 0, 0.5));
      out.azim = 0;
      const side = 1 - smoothstep(local, 0, 0.38);
      out.wide = [0.2 * side, -0.17 * side];
      out.tall = [0, -0.24 * side];
    },
    update(time, dt, local, ray, still, intro, pointer) {
      const k = still ? 1 : 1 - Math.exp(-dt * 5);
      const built = still ? 1 : 1 - smoothstep(-local, 0.02, 0.62);
      clock.value = time;
      power.value = smoothstep(built, 0.6, 1) * (0.55 + 0.08 * Math.sin(time * 1.3)) + smoothstep(local, 0, 0.5) * 0.35;
      for (const a of arcs) {
        const t = smootherstep(built * 1.4 - a.delay, 0, 1), apart = 1 - t;
        const breathe = still ? 0 : Math.sin(time * 0.5 + a.delay * 30) * 0.018;
        a.mesh.position.copy(a.home).addScaledVector(a.dir, apart * 2.6 + breathe);
        a.mesh.position.y += apart * a.lift + breathe;
        a.mesh.rotation.set(a.spin.x * apart, a.spin.y * apart * 0.4, a.spin.z * apart);
      }
      const width = ((Math.PI * 2 * RADIUS) / count) * 0.8;
      for (let i = 0; i < MAX; i++) {
        heights[i] += (targets[i] + (i === active ? 0.16 : 0) - heights[i]) * k;
        const angle = (i / count) * Math.PI * 2 - Math.PI / 2;
        const free = loose[i];
        // Blocks land one after another around the ring
        const t = smootherstep(built * 1.7 - 0.45 * (i / count) - free.late, 0, 1), apart = 1 - t;
        const r = RADIUS + apart * free.far;
        position.set(Math.cos(angle) * r, -0.3 + apart * free.high + (still ? 0 : Math.sin(time * 0.8 + i * 0.5) * 0.012), Math.sin(angle) * r);
        quaternion.setFromAxisAngle(up, -angle).multiply(tumble.setFromAxisAngle(free.axis, apart * 4));
        scale.set(0.78, Math.max(0.02, heights[i] * (0.35 + 0.65 * t)), width).multiplyScalar(i < count ? 1 : 0.0001);
        bars.setMatrixAt(i, matrix.compose(position, quaternion, scale));
        if (i === active) color.setRGB(2.2, 2.6, 3.3);
        else color.lerpColors(LOW, HIGH, Math.min(1, heights[i] / 1.8) ** 1.5);
        bars.setColorAt(i, color);
      }
      bars.instanceMatrix.needsUpdate = true;
      bars.instanceColor.needsUpdate = true;
      group.rotation.y = local * 1.7 + pointer.x * 0.1;
      group.rotation.x = -pointer.y * 0.03;
    },
  };
}
