import * as THREE from 'three';
import { fbm, noise, ridged, seeded } from './noise';
import { blockOutline, makeBlock, stoneMaterial } from './stone';

const { clamp, lerp, smoothstep, smootherstep } = THREE.MathUtils;
const DOOR = 0.72; // which way the entrance faces, in radians from the camera
const R = 3.05, THICK = 0.62;
const BASE = -0.3, TALL = 1.2;

function groundHeight(x, z) {
  const r = Math.hypot(x, z);
  const bump = (bx, bz, size, h) => h * Math.exp(-((x - bx) ** 2 + (z - bz) ** 2) / (size * size));
  const wx = x + (fbm(x * 0.12 + 9, z * 0.12 + 3, 3) - 0.45) * 7;
  const wz = z + (fbm(x * 0.12 + 31, z * 0.12 + 17, 3) - 0.45) * 7;
  const roll = fbm(wx * 0.17 + 40, wz * 0.17 + 12, 5) - 0.47;
  const open = 1 - smoothstep(z / (r + 1), 0.0, 0.75); // the side facing the camera stays low
  const far = smoothstep(r, 13, 48) * (0.25 + 0.75 * open);
  return -0.32 * smoothstep(r, 3, 7) - 1.3 * smoothstep(r, 6, 17)
    + roll * 3.4 * smoothstep(r, 3.2, 10)
    + bump(-5.6, 5.2, 2.6, 1.15) + bump(-4.9, 0.6, 1.5, 0.55) + bump(8.2, -1.5, 3.2, 1.5) + bump(7.2, 9.6, 2.4, 1.5) + bump(-8.4, 9.5, 2.2, 1.9)
    + (ridged(wx * 0.026 + 3.3, wz * 0.026 + 9.1, 5) - 0.18) * 21 * far;
}

function makeGround(rock, uniforms) {
  const geometry = new THREE.PlaneGeometry(2, 2, 200, 200).rotateX(-Math.PI / 2);
  const pos = geometry.attributes.position;
  const spread = (t) => Math.sign(t) * (Math.abs(t) * 12 + Math.abs(t) ** 3 * 108); // finest near the middle
  for (let i = 0; i < pos.count; i++) {
    const x = spread(pos.getX(i)), z = spread(pos.getZ(i));
    pos.setXYZ(i, x, groundHeight(x, z), z);
  }
  geometry.computeVertexNormals();
  const compile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uRock: { value: rock } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n varying vec3 vAt, vUp; uniform float uGround; uniform sampler2D uRock;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vAt = position; vUp = normal;
        #ifdef BURN
        float rim = uGround - length(position.xz);
        transformed.y += exp(-abs(rim) * 1.1) * (0.3 + texture2D(uRock, position.xz * 0.09).a * 1.6);
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n varying vec3 vAt, vUp; uniform float uGround, uGlow; uniform sampler2D uRock;')
      .replace('#include <map_fragment>', `
        vec4 big = texture2D(uRock, vAt.xz * 0.045), mid = texture2D(uRock, vAt.zx * 0.17 + 0.3), fine = texture2D(uRock, vAt.xz * 0.5);
        float far = length(vAt.xz);
        #ifdef BURN
        float rim = uGround - far + (big.a - 0.5) * 7.0 * smoothstep(1.0, 7.0, far) + (mid.a - 0.5) * 2.0;
        if (rim < 0.0) discard;
        #endif
        float close = smoothstep(70.0, 14.0, far); // distant slopes stay smooth in the haze
        vec2 tilt = (big.xy - 0.5) * (0.5 + close) + (mid.xy - 0.5) * 1.5 * close + (fine.xy - 0.5) * 1.35 * smoothstep(30.0, 6.0, length(vAt - cameraPosition));
        vec3 bumpy = normalize(vUp + vec3(tilt.x, 0.0, tilt.y));
        float snow = smoothstep(0.62, 0.93, bumpy.y + (mid.a - 0.5) * 0.5);
        float hollow = mix(0.5, mid.a, close) * 0.6 + fine.a * 0.5 + big.a * 0.3;
        diffuseColor.rgb = mix(vec3(0.06, 0.066, 0.085), vec3(0.27, 0.283, 0.325), snow) * (0.12 + hollow * 1.3);
        diffuseColor.rgb *= 1.0 - 0.6 * exp(-max(0.0, far - 2.75) * 1.5); // darker where the walls meet it`)
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(bumpy, 0.0)).xyz);')
      .replace('#include <emissivemap_fragment>', `
        vec2 door = vAt.xz - vec2(${(Math.sin(DOOR) * 4.9).toFixed(2)}, ${(Math.cos(DOOR) * 4.9).toFixed(2)});
        totalEmissiveRadiance += vec3(0.5, 0.56, 0.68) * exp(-dot(door, door) * 0.22) * hollow * uGlow * snow * 0.35;
        #ifdef BURN
        totalEmissiveRadiance += vec3(1.1, 1.22, 1.6) * exp(-rim * 1.1) * (0.4 + fine.a);
        #endif`);
  };
  // Snow has no shine, and this fills half the screen. See stoneMaterial for why there are two.
  const [material, burning] = [{}, { BURN: '' }].map((defines) => {
    const m = Object.assign(new THREE.MeshLambertMaterial({ color: 0x969aa5 }), { defines });
    m.onBeforeCompile = compile;
    return m;
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.userData = { material, burning };
  mesh.receiveShadow = true;
  return mesh;
}

// Every block as { size, bend, ring, lift }: lift is how far it may float.
function plan() {
  const blocks = [];
  const gap = 0.035;
  const rows = [[0, 0.21, 15], [0.21, 0.46, 14], [0.46, 0.71, 12], [0.71, 0.95, 10], [0.95, 1.18, 7], [1.18, 1.4, 4]];
  rows.forEach(([a, b, count], ring) => {
    const mid = (a + b) / 2, step = (Math.PI * 2) / count;
    for (let i = 0; i < count; i++) {
      const lon = DOOR + step * (i + (ring % 2) / 2); // one whole block, then two halves, make way for the entrance
      const off = Math.abs(Math.atan2(Math.sin(lon - DOOR), Math.cos(lon - DOOR)));
      if (ring < 2 && off < 0.3) continue;
      const w = step * Math.cos(mid) * (R - THICK / 2) - gap, h = (b - a) * R - gap;
      const bend = (p) => {
        const lat = mid + p.y / R, r = R - THICK / 2 + p.z;
        const turn = lon + p.x / ((R - THICK / 2) * Math.cos(mid));
        const low = ring === 0 ? Math.min(1, 1 + (mid - lat) * 0.1) : 1;
        return p.set(r * low * Math.cos(lat) * Math.sin(turn), BASE + r * Math.sin(lat) * TALL, r * low * Math.cos(lat) * Math.cos(turn));
      };
      blocks.push({ size: [w, h, THICK], bend, ring, dir: bend(new THREE.Vector3()).setY(Math.sin(mid) * R * 0.8).normalize() });
    }
  });
  // The entrance: two stacked walls and an arch, two blocks deep.
  const out = new THREE.Vector3(Math.sin(DOOR), 0, Math.cos(DOOR)), side = new THREE.Vector3(Math.cos(DOOR), 0, -Math.sin(DOOR));
  const place = (p, x, y, z) => p.set(0, 0, 0).addScaledVector(side, x).addScaledVector(out, z).setY(BASE + y);
  const inR = 0.62, deep = 0.5, long = 0.86, wall = 0.62;
  for (let k = 0; k < 2; k++) {
    const z0 = 3.0 + k * (long + gap);
    for (const s of [-1, 1]) {
      for (let j = 0; j < 2; j++) {
        // x runs along the wall so the rough face points outwards
        const bend = (p) => place(p, s * (inR + deep / 2 + p.z), wall * (j + 0.5) + p.y, z0 - s * p.x);
        blocks.push({ size: [long, wall - gap, deep], bend, ring: j === 0 ? 0 : 1, dir: side.clone().multiplyScalar(s), door: k + 1 });
      }
    }
    for (let j = 0; j < 3; j++) {
      const at = (j - 1) * (Math.PI / 3);
      const bend = (p) => {
        const a = at + p.x / (inR + deep / 2), r = inR + deep / 2 + p.z;
        return place(p, r * Math.sin(a), wall * 2 + r * Math.cos(a) * 0.86, z0 - p.y);
      };
      const dir = side.clone().multiplyScalar(Math.sin(at) * 0.8).setY(Math.cos(at)).normalize();
      blocks.push({ size: [(Math.PI / 3) * (inR + deep / 2) - gap, long, deep], bend, ring: 3, dir, door: k + 1 });
    }
  }
  return blocks;
}

// Thin lines that sketch the building and the land around it before they exist.
function makeSketch(blocks, uniforms) {
  const at = [], order = [], along = [];
  const random = seeded(12);
  const add = (points, when, whole) => {
    for (let i = 0; i < points.length; i += 3) {
      at.push(points[i], points[i + 1], points[i + 2]);
      order.push(when);
      along.push(whole ? (i / 3) % 2 : Math.ceil((i / 3) / 2) / (points.length / 6));
    }
  };
  for (const b of blocks) {
    const outline = blockOutline(b.size, b.bend);
    const top = (b.home.y - BASE) / 3.2;
    for (let i = 0; i < 4; i++) add(outline.slice(i * 24, i * 24 + 24), 0.5 - top * 0.35 + random() * 0.15, false);
  }
  const nodes = Array.from({ length: 330 }, () => {
    const r = 3.4 + random() ** 1.2 * 17, a = random() * Math.PI * 2;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    return new THREE.Vector3(x, groundHeight(x, z) + (random() < 0.35 ? random() * 3 : 0.05), z);
  });
  nodes.forEach((p, i) => {
    const near = nodes.filter((q, j) => j > i && q.distanceTo(p) < 2.6).slice(0, 2);
    const when = 0.25 + Math.hypot(p.x, p.z) / 34 + random() * 0.15;
    for (const q of near) add([p.x, p.y, p.z, q.x, q.y, q.z], when, true);
    const s = 0.06;
    add([p.x - s, p.y, p.z, p.x + s, p.y, p.z, p.x, p.y - s, p.z, p.x, p.y + s, p.z], when, true);
  });
  const lines = new THREE.LineSegments(
    new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
      .setAttribute('aWhen', new THREE.Float32BufferAttribute(order, 1))
      .setAttribute('aAlong', new THREE.Float32BufferAttribute(along, 1)),
    new THREE.ShaderMaterial({
      uniforms, transparent: true, depthWrite: false,
      vertexShader: `attribute float aWhen, aAlong; varying float vWhen, vAlong;
        void main() { vWhen = aWhen; vAlong = aAlong; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uDraw, uFade; varying float vWhen, vAlong;
        void main() {
          float t = clamp((uDraw - vWhen) * 5.0, 0.0, 1.0);
          if (vAlong > t || t <= 0.0) discard;
          gl_FragColor = vec4(vec3(1.0), uFade * (0.3 + 0.7 * smoothstep(0.35, 0.0, t - vAlong))); }`,
    }),
  );
  lines.frustumCulled = false;
  return lines;
}

// Small readings pinned to the blocks nearest the pointer: each block is an hour of the forecast.
function makeTags(count = 5) {
  const group = new THREE.Group();
  const points = new Float32Array(count * 2 * 3);
  const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(points, 3));
  const thread = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.6, fog: false, depthTest: false }));
  thread.frustumCulled = false;
  group.add(thread);
  const tags = Array.from({ length: count }, () => {
    const canvas = document.createElement('canvas');
    canvas.width = 160;
    canvas.height = 64;
    const texture = new THREE.CanvasTexture(canvas);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, fog: false }));
    sprite.scale.set(0.95, 0.38, 1);
    sprite.center.set(0.1, 0.2);
    group.add(sprite);
    return {
      sprite, text: null,
      write(text) {
        if (text === this.text) return;
        this.text = text;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, 160, 64);
        ctx.fillStyle = ctx.strokeStyle = '#fff';
        ctx.font = '600 27px "Martian Mono Variable", monospace';
        ctx.fillText(text, 30, 32);
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(8, 51); ctx.lineTo(24, 51); ctx.moveTo(16, 43); ctx.lineTo(16, 59);
        ctx.stroke();
        texture.needsUpdate = true;
      },
    };
  });
  return { group, thread, tags, points };
}

export function makeStation(rock) {
  const group = new THREE.Group();
  const uniforms = { uGround: { value: 99 }, uGlow: { value: 1 }, uDraw: { value: 9 }, uFade: { value: 0 } };
  const ground = makeGround(rock, uniforms);
  group.add(ground);

  const burn = { value: -99 };
  const [stone, burningStone] = [false, true].map((on) => stoneMaterial(rock, {
    color: 0x666a76, scale: 0.42, burn: on, uniforms: { uGlow: uniforms.uGlow, uBurn: burn },
  }));
  const random = seeded(21);
  const blocks = plan();
  blocks.forEach((b, i) => {
    const geometry = makeBlock(b.size, b.bend, { seed: i });
    const mesh = new THREE.Mesh(geometry, stone);
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    Object.assign(b, {
      mesh, home: geometry.userData.center, out: 0, speed: 0, tilt: 0,
      spin: new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).multiplyScalar(2),
      loose: random(), phase: random() * 20, front: b.dir.z > 0.35 && b.ring < 4,
    });
    b.reach = b.ring === 0 ? 0 : b.door ? 0.16 : [0, 0.26, 0.42, 0.58, 0.72, 0.85][b.ring];
  });
  const sketch = makeSketch(blocks, uniforms);

  // Light trapped inside. It is cut by the same burn line as the walls.
  const glow = new THREE.ShaderMaterial({
    uniforms: { uBurn: burn, uGlow: uniforms.uGlow }, side: THREE.DoubleSide,
    vertexShader: 'varying vec3 vAt, vN; void main() { vAt = (modelMatrix * vec4(position, 1.0)).xyz; vN = normal; gl_Position = projectionMatrix * viewMatrix * vec4(vAt, 1.0); }',
    fragmentShader: `uniform float uBurn, uGlow; varying vec3 vAt, vN; void main() {
      if (vAt.y < uBurn) discard;
      gl_FragColor = vec4(vec3(0.8, 0.9, 1.08) * (1.0 + 0.22 * normalize(vN).y) * uGlow, 1.0); }`,
  });
  const core = new THREE.Mesh(new THREE.SphereGeometry(R - THICK + 0.03, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, TALL, 1), glow);
  core.position.y = BASE;
  const hall = new THREE.Mesh(new THREE.PlaneGeometry(1.15, 1.8), glow);
  hall.position.set(Math.sin(DOOR) * 2.3, BASE + 0.9, Math.cos(DOOR) * 2.3);
  hall.rotation.y = DOOR;
  const lamp = new THREE.PointLight(0xcfe0ff, 0, 11, 1.6);
  lamp.position.set(Math.sin(DOOR) * 4.9, 0.7, Math.cos(DOOR) * 4.9);
  const { group: tagGroup, thread, tags, points } = makeTags();
  group.add(core, hall, lamp, sketch, tagGroup);

  let temps = null;
  let shownTags = 0;
  const ball = new THREE.Sphere(new THREE.Vector3(0, 0.1, 0), R + 0.1);
  const hit = new THREE.Vector3(), rest = new THREE.Vector3(-0.7, 1.4, 2.7), focus = rest.clone();
  const chosen = [];

  return {
    group,
    setForecast(list) { temps = list; },
    pose(local, intro, out) {
      const t = smootherstep(intro, 0.05, 0.93);
      const leave = smoothstep(local, 0, 1);
      out.aim.set(0, lerp(0.6, 1.75, t) - leave * 2.6, 0);
      out.dist = lerp(25, 17.2, t) + leave * 5;
      out.elev = lerp(0.98, 0.06, t) + leave * 0.1;
      out.azim = lerp(-0.95, 0, t);
      out.wide = [0.07 * t, -0.085 * t];
      out.tall = [0, 0.02];
    },
    update(time, dt, local, ray, still, intro) {
      // Opening: lines, then the walls burn in from the top, then the land burns outwards.
      uniforms.uDraw.value = intro < 1 ? 0.1 + smoothstep(intro, 0, 0.42) * 1.15 : 9;
      uniforms.uFade.value = 1 - smoothstep(intro, 0.5, 0.72);
      sketch.visible = intro < 0.72;
      burn.value = intro < 0.8 ? lerp(3.9, -1.2, smoothstep(intro, 0.2, 0.46)) : -99;
      uniforms.uGround.value = intro < 0.8 ? 1.6 + clamp((intro - 0.42) / 0.36, 0, 1) ** 2.6 * 95 : 99;
      ground.visible = intro > 0.4;
      const burning = intro < 0.8;
      ground.material = burning ? ground.userData.burning : ground.userData.material;
      for (const b of blocks) b.mesh.material = burning ? burningStone : stone;
      const lit = smoothstep(intro, 0.46, 0.8) * (1 - smoothstep(local, 0.1, 0.5) * 0.45);
      uniforms.uGlow.value = intro < 0.46 ? 1 : 0.25 + 0.75 * lit;
      lamp.intensity = 2.2 * lit;

      const open = smoothstep(intro, 0.66, 0.9) * (1 - smoothstep(local, 0.02, 0.3));
      const pointed = ray && ray.intersectSphere(ball, hit) ? hit : null;
      focus.lerp(pointed ?? rest, still ? 1 : 1 - Math.exp(-dt * (pointed ? 7 : 1.5)));
      for (const b of blocks) {
        // Slow swells open groups of blocks; the pointer pushes out the ones under it.
        const swell = smoothstep(noise(b.home.x * 0.5 + time * 0.05 + 60, b.home.y * 0.9 + b.home.z * 0.4 - time * 0.035 + 60), 0.28, 0.78);
        const push = pointed ? Math.max(0, 1 - b.home.distanceTo(hit) / 1.7) ** 1.5 * 0.55 * Math.min(1, b.reach * 5) : 0;
        const goal = open * (b.reach * (0.25 + swell * 0.95 + b.loose * 0.3) + push);
        if (still) b.out = goal;
        else { // a soft spring gives the blocks weight
          b.speed += ((goal - b.out) * (16 + b.loose * 14) - b.speed * 6.2) * dt;
          b.out += b.speed * dt;
        }
        const { mesh, home, dir, out, spin } = b;
        const bob = still ? 0 : Math.sin(time * 0.7 + b.phase) * 0.03 * out;
        mesh.position.copy(home).addScaledVector(dir, out + bob);
        mesh.position.y += out * 0.16 * b.ring * 0.5;
        const turn = Math.max(0, out - 0.1) * (b.door ? 0.25 : 0.62);
        mesh.rotation.set(spin.x * turn, spin.y * turn * 0.7, spin.z * turn + Math.sin(time * 0.5 + b.phase) * turn * 0.06);
      }

      // Readings on the nearest blocks
      shownTags = lerp(shownTags, temps && open > 0.9 ? 1 : 0, still ? 1 : 1 - Math.exp(-dt * 3));
      tagGroup.visible = shownTags > 0.02;
      if (!tagGroup.visible) return;
      chosen.length = 0;
      for (const b of blocks) if (b.front && !b.door) chosen.push(b);
      chosen.sort((a, b) => a.home.distanceToSquared(focus) - b.home.distanceToSquared(focus));
      tags.forEach((tag, i) => {
        const b = chosen[i];
        tag.sprite.position.copy(b.mesh.position).addScaledVector(b.dir, 0.36);
        tag.sprite.material.opacity = shownTags;
        tag.write(`${Math.round(temps[blocks.indexOf(b) % temps.length])}°`.replace('-', '−'));
        tag.sprite.position.toArray(points, i * 6);
        if (i) tag.sprite.position.toArray(points, i * 6 - 3);
      });
      tags[0].sprite.position.toArray(points, tags.length * 6 - 3);
      thread.material.opacity = 0.55 * shownTags;
      thread.geometry.attributes.position.needsUpdate = true;
    },
  };
}
