import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, seeded } from './noise';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

// A crystal cut by planes, with edges that have splintered off.
function cutGeometry(seed, { sides = 7, stretch = 1.5, detail = 40, chips = 0.1 } = {}) {
  const random = seeded(seed);
  const planes = [];
  const add = (angle, tilt, d) => planes.push({
    n: new THREE.Vector3(Math.cos(angle) * Math.cos(tilt), Math.sin(tilt), Math.sin(angle) * Math.cos(tilt)), d,
  });
  for (let i = 0; i < sides; i++) add(((i + random() * 0.7) / sides) * Math.PI * 2, (random() - 0.5) * 0.35, 0.6 + random() * 0.16);
  for (const end of [1, -1]) {
    for (let i = 0; i < 4; i++) add(((i + random()) / 4) * Math.PI * 2, end * (0.6 + random() * 0.5), 0.74 + random() * 0.2);
  }
  let geometry = new THREE.IcosahedronGeometry(1, detail);
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  geometry = mergeVertices(geometry, 1e-4);
  const pos = geometry.attributes.position;
  const v = new THREE.Vector3();
  const tone = new Float32Array(pos.count * 3); // each face catches the light a little differently
  const tones = planes.map(() => 0.55 + random() * 0.45);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize();
    let face = 0;
    let r = 1.3, second = 1.3;
    for (const [k, { n, d }] of planes.entries()) {
      const c = v.dot(n);
      if (c < 0.01) continue;
      const hit = d / c;
      if (hit < r) { second = r; r = hit; face = k; } else if (hit < second) second = hit;
    }
    const edge = 1 - smoothstep(second - r, 0, 0.09);
    const bite = smoothstep(fbm(v.x * 5 + 20 + seed, v.y * 5 + v.z * 4 + 20, 4), 0.42, 0.62);
    r -= edge * bite * chips * (0.6 + fbm(v.x * 22 + 40, v.y * 22 + v.z * 19 + 40, 2) * 1.6);
    tone.fill(tones[face] + edge * 0.45 + edge * bite * 0.4, i * 3, i * 3 + 3);
    pos.setXYZ(i, v.x * r, v.y * r * stretch, v.z * r);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(tone, 3));
  const flat = geometry.toNonIndexed();
  flat.computeVertexNormals();
  const { position: p, normal: n } = flat.attributes;
  const uv = new Float32Array(p.count * 2);
  const grain = 0.42;
  for (let i = 0; i < p.count; i++) { // projected along each face's main axis
    const x = Math.abs(n.getX(i)), y = Math.abs(n.getY(i)), z = Math.abs(n.getZ(i));
    uv[i * 2] = (x > y && x > z ? p.getZ(i) : p.getX(i)) * grain;
    uv[i * 2 + 1] = (y > x && y > z ? p.getZ(i) : p.getY(i)) * grain;
  }
  flat.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return flat;
}

// Words far behind, out of focus
function blurredWord(text) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.filter = 'blur(7px)';
  ctx.fillStyle = '#fff';
  ctx.font = '700 58px "Martian Mono Variable", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(text, 256, 84, 460);
  return new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15), new THREE.MeshBasicMaterial({
    map: new THREE.CanvasTexture(canvas), transparent: true, opacity: 0.3, depthWrite: false, fog: false,
  }));
}

const COLD = new THREE.Color(0.02, 0.05, 0.19);
const MILD = new THREE.Color(0.02, 0.024, 0.04);
const WARM = new THREE.Color(0.24, 0.05, 0.01);

export function makeCrystal(rock) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);

  const shell = new THREE.Mesh(cutGeometry(5), new THREE.MeshPhysicalMaterial({
    color: 0xeef1f7, vertexColors: true, roughness: 0.14, transmission: 1, thickness: 0.38, ior: 1.28, dispersion: 9,
    attenuationColor: 0xa9b4c9, attenuationDistance: 6, normalMap: rock, normalScale: new THREE.Vector2(0.42, 0.42),
    envMapIntensity: 3.6, clearcoat: 1, clearcoatRoughness: 0.12, specularIntensity: 1,
  }));
  shell.scale.setScalar(1.95);
  body.add(shell);

  // Rock frozen into the lower half
  const stone = new THREE.MeshStandardMaterial({ color: 0x555b68, roughness: 0.9, normalMap: rock });
  const scatter = seeded(17);
  for (let i = 0; i < 16; i++) {
    const lump = new THREE.Mesh(cutGeometry(60 + i, { detail: 8, stretch: 0.9, chips: 0.2 }), stone);
    const a = scatter() * Math.PI * 2, r = scatter() * 0.95;
    lump.position.set(Math.cos(a) * r, -1.0 - scatter() * 1.05 + r * 0.4, Math.sin(a) * r);
    lump.scale.setScalar(0.22 + scatter() * 0.42);
    lump.rotation.set(scatter() * 6, scatter() * 6, 0);
    body.add(lump);
  }

  // The estimate itself, frozen in the middle. Stacked layers give the digits depth.
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  const ink = new THREE.MeshBasicMaterial({ map: texture, alphaTest: 0.5, color: MILD.clone(), side: THREE.DoubleSide });
  const number = new THREE.Group();
  for (let i = 0; i < 7; i++) {
    const layer = new THREE.Mesh(new THREE.PlaneGeometry(2.5, 1.25), ink);
    layer.position.z = i * -0.05;
    number.add(layer);
  }
  number.position.y = 0.5;
  group.add(number);

  // Measuring lines around the ice
  const random = seeded(9);
  const marks = [];
  for (const x of [-1, 1]) for (const z of [-1, 1]) for (const y of [-1, 1]) {
    const c = [x * 1.8, y * 2.85, z * 1.8];
    for (let k = 0; k < 3; k++) {
      const e = [...c];
      e[k] -= Math.sign(c[k]) * (0.35 + random() * 1.5);
      marks.push(...c, ...e);
    }
  }
  const frame = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(marks, 3)),
    new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.38, fog: false }),
  );
  group.add(frame);

  const words = [['HUMIDITY', -9, 2.6], ['PRESSURE', 8.5, 4.2], ['WIND', -7.5, -3.2], ['90 DAYS', 9.5, -2.4], ['CHRONOS-3', 1, 6.2], ['HOUR BY HOUR', -2.5, -6.4]]
    .map(([text, x, y], i) => {
      const word = blurredWord(text);
      word.position.set(x, y, -9 - (i % 3) * 2);
      group.add(word);
      return word;
    });

  const ice = new THREE.MeshStandardMaterial({ color: 0x8a93a5, roughness: 0.45, normalMap: rock });
  const shards = Array.from({ length: 14 }, (_, i) => {
    const shard = new THREE.Mesh(cutGeometry(40 + i, { detail: 7, chips: 0.15 }), ice);
    const angle = random() * Math.PI * 2, radius = 3.2 + random() * 3.4;
    shard.position.set(Math.cos(angle) * radius, (random() - 0.5) * 8, Math.sin(angle) * radius - 1);
    shard.scale.setScalar(0.05 + random() ** 2 * 0.24);
    group.add(shard);
    return { shard, y: shard.position.y, speed: 0.4 + random() };
  });

  const target = MILD.clone();
  let written = null, lean = 0, nod = 0;
  return {
    group,
    setTemperature(t) {
      if (t < 12) target.lerpColors(COLD, MILD, clamp((t + 12) / 24, 0, 1));
      else target.lerpColors(MILD, WARM, clamp((t - 12) / 22, 0, 1));
      const text = `${t.toFixed(1).replace(/^-(?=0\.0$)/, '').replace('-', '−')}°`;
      if (text === written) return;
      written = text;
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, 512, 256);
      ctx.fillStyle = '#fff';
      ctx.font = '800 190px "Martian Mono Variable", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 132, 500);
      texture.needsUpdate = true;
    },
    pose(local, intro, out) {
      out.aim.set(0, -local * 10.5, 0); // the ice rises through the frame as the page scrolls
      out.dist = 15 + Math.abs(local) * 2;
      out.elev = 0.02;
      out.azim = 0;
      out.wide = [0.2, -0.045];
      out.tall = [0, -0.22];
    },
    update(time, dt, local, ray, still, intro, pointer) {
      const k = still ? 1 : 1 - Math.exp(-dt * 2.4);
      lean = lerp(lean, pointer.x * 0.5, k); // heavy: it follows the pointer late
      nod = lerp(nod, -pointer.y * 0.22, k);
      body.rotation.set(nod + Math.sin(time * 0.31) * 0.05 + local * 0.7, time * 0.1 + lean + local * 2.4, Math.sin(time * 0.23) * 0.06 + 0.1);
      body.position.y = Math.sin(time * 0.5) * 0.07;
      number.rotation.set(nod * 0.6, lean * 0.7 + Math.sin(time * 0.4) * 0.1, 0);
      ink.color.lerp(target, k);
      frame.rotation.y = -time * 0.06 + lean * 0.3 + local * 1.1;
      words.forEach((word, i) => { word.position.x += Math.sin(time * 0.2 + i) * dt * 0.12; });
      for (const s of shards) {
        s.shard.position.y = s.y + Math.sin(time * 0.4 * s.speed + s.y) * 0.25 + local * s.speed * 4;
        s.shard.rotation.x = s.shard.rotation.y = time * 0.15 * s.speed + local * 2;
      }
    },
  };
}
