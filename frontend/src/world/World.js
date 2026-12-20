import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { FOG, makeSky, makeSnow } from './air';
import { finishMaterial, joinMaterial } from './lens';
import { bakeRock } from './stone';
import { makeStation } from './station';
import { makeCrystal } from './crystal';
import { makeDial } from './dial';
import { makeScore } from './score';

const FOV = 30;
const OPENING = 8; // seconds
const OPEN_AT = 0.74; // point in the opening when the page text appears
const WIPE = [0.12, 0.9]; // part of the scroll between two sections that the change of scene takes
const DIVE = [0.34, 0.82];

const { lerp, clamp, smoothstep } = THREE.MathUtils;

export class World {
  constructor(canvas, { still = false, opening = true, onOpen = () => {} } = {}) {
    this.still = still;
    this.onOpen = onOpen;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, depth: false, powerPreference: 'high-performance' });
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NoToneMapping; // the finish shader does it
    this.renderer.transmissionResolutionScale = 0.6;

    const rock = bakeRock(this.renderer);
    this.station = makeStation(rock);
    this.crystal = makeCrystal(rock);
    this.dial = makeDial(rock);
    this.score = makeScore(rock);
    this.parts = [this.station, this.crystal, this.dial, this.score];
    this.air = { uTime: { value: 0 }, uScale: { value: 1 }, uBlow: { value: new THREE.Vector3() } };
    const studio = this.#studio();
    this.parts.forEach((part, i) => {
      part.scene = new THREE.Scene();
      part.scene.fog = new THREE.FogExp2(FOG, 0.011);
      part.scene.environment = studio;
      part.scene.environmentIntensity = [0.22, 0.5, 0.3, 0.3][i];
      part.camera = new THREE.PerspectiveCamera(FOV, 1, 0.3, 260);
      part.scene.add(makeSky(), part.group, makeSnow(this.air, i === 0 ? 900 : 350));
      this.#light(part.scene, i);
    });

    this.targets = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 }));
    this.joined = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.join = new FullScreenQuad(joinMaterial());
    this.finish = new FullScreenQuad(finishMaterial());
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.42, 0.7, 0.8);

    this.wind = 3;
    this.goal = this.progress = 0;
    this.intro = still || !opening ? 1 : 0;
    this.hurry = 1;
    this.pointer = new THREE.Vector2();
    this.pointerGoal = new THREE.Vector2();
    this.caster = new THREE.Raycaster();
    this.shot = { aim: new THREE.Vector3(), dist: 1, elev: 0, azim: 0, wide: [0, 0], tall: [0, 0] };
    this.tip = new THREE.Vector3();
    this.ratio = Math.min(window.devicePixelRatio, 1.5);
    this.time = this.frames = this.slow = this.speed = 0;

    this.resize = this.resize.bind(this);
    this.onPointer = (e) => {
      this.pointed = e.pointerType !== 'touch';
      this.pointerGoal.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    };
    this.onLeave = () => { this.pointed = false; };
    this.onHurry = () => { this.hurry = 7; }; // anyone who wants to get on with it can
    window.addEventListener('resize', this.resize);
    if (!still) {
      window.addEventListener('pointermove', this.onPointer, { passive: true });
      document.documentElement.addEventListener('pointerleave', this.onLeave);
      for (const type of ['wheel', 'keydown', 'pointerdown', 'touchmove']) window.addEventListener(type, this.onHurry, { passive: true });
    }
    this.resize();
    this.last = performance.now();
    this.#warmUp();
    if (this.intro === 1) this.onOpen();
    this.renderer.setAnimationLoop((now) => this.#frame(now));
  }

  setProgress(p) {
    this.goal = p;
    if (p > 0.15) this.hurry = 7;
  }

  #light(scene, i) {
    scene.add(new THREE.HemisphereLight(0xccd5e8, 0x4b5160, [1.15, 1, 1.1, 1.1][i]));
    const sun = new THREE.DirectionalLight(0xf2f6ff, [2.5, 2.6, 2.5, 2.5][i]);
    sun.position.set(...[[10, 9.5, -2.5], [6, 9, 5], [-8, 12, -4], [-7, 11, 5]][i]);
    if (i !== 1) {
      sun.castShadow = true;
      sun.shadow.mapSize.set(1536, 1536);
      Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 2, far: 30 });
      sun.shadow.normalBias = 0.05;
      sun.shadow.radius = 5;
    }
    scene.add(sun, sun.target);
  }

  // A soft studio for reflections: strip lights in a grey room.
  #studio() {
    const room = new THREE.Scene();
    room.background = new THREE.Color(0x596070);
    const panel = (w, h, x, y, z, power) => {
      const color = new THREE.Color(power, power, power * 1.06);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
      mesh.position.set(x, y, z);
      mesh.lookAt(0, 0, 0);
      room.add(mesh);
    };
    panel(7, 2, 0, 8, 2, 4);
    panel(1.2, 8, -8, 1, 3, 3.4);
    panel(1, 6, 8, 2, -3, 3);
    panel(9, 2, 0, -7, -2, 0.05);
    panel(3, 5, 5, -2, 8, 0.1);
    panel(3, 4, -5, 3, 7, 0.1);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const { texture } = pmrem.fromScene(room, 0.02);
    pmrem.dispose();
    return texture;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    this.renderer.setPixelRatio(this.ratio);
    this.renderer.setSize(w, h, false);
    const W = Math.max(1, Math.floor(w * this.ratio)), H = Math.max(1, Math.floor(h * this.ratio));
    [...this.targets, this.joined].forEach((t) => t.setSize(W, H));
    this.bloom.setSize(W / 2, H / 2); // half size looks the same and costs a quarter
    this.join.material.uniforms.uAspect.value = w / h;
    this.air.uScale.value = this.score.uniforms.uScale.value = H / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2)));
  }

  // Draw every scene and both changes once, so no shader compiles in the middle of a scroll,
  // and pick the sharpness this GPU can hold. Changing it later would cause a hitch.
  #warmUp() {
    const { intro } = this;
    this.intro = 1;
    const visit = (p) => {
      this.progress = this.goal = p;
      this.#step(0);
      this.#draw();
    };
    [2.6, 3, 1.5, 0.5].forEach(visit); // ends on the heaviest view, which is the one to measure
    const gl = this.renderer.getContext();
    const pixel = new Uint8Array(4);
    const flush = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel); // waits for the GPU
    flush();
    const start = performance.now();
    for (let i = 0; i < 4; i++) {
      this.#draw();
      flush();
    }
    const ms = (performance.now() - start) / 4;
    const ratio = clamp(this.ratio * Math.sqrt(13 / ms), 0.6, this.ratio);
    if (ratio < this.ratio * 0.95) {
      this.ratio = ratio;
      this.resize();
    }
    if (intro < 1) { // the opening has shaders of its own
      this.intro = 0.6;
      visit(0);
    }
    this.intro = intro;
    visit(0);
    this.last = performance.now();
  }

  #frame(now) {
    const elapsed = Math.max(0, now - this.last); // the first stamp can predate the warm-up
    this.last = now;
    this.#step(Math.min(elapsed / 1000, 0.05));
    this.#draw();
    this.#watchSpeed(elapsed);
  }

  #step(dt) {
    if (!this.still) this.time += dt;
    if (this.intro < 1) {
      const before = this.intro;
      this.intro = Math.min(1, before + (dt / OPENING) * this.hurry);
      if (before < OPEN_AT && this.intro >= OPEN_AT) this.onOpen();
    }
    const before = this.progress;
    this.progress = this.still ? Math.round(this.goal) : lerp(before, this.goal, 1 - Math.exp(-dt * 11)); // Lenis already eases the scroll
    const speed = this.still || !dt ? 0 : clamp((this.progress - before) / dt, -2, 2);
    this.speed = lerp(this.speed, speed, 1 - Math.exp(-dt * 8));
    this.pointer.lerp(this.pointerGoal, 1 - Math.exp(-dt * 5));

    const { uTime, uBlow } = this.air;
    uTime.value = this.time;
    uBlow.value.x += dt * (0.25 + this.wind * 0.22);
    uBlow.value.y -= dt * 0.45 - this.speed * dt * 4;
    uBlow.value.z += dt * 0.1;

    const i = Math.min(Math.floor(this.progress), this.parts.length - 2);
    const t = this.progress - i;
    const [from, to] = i === 2 ? DIVE : WIPE;
    this.mix = i === 2 ? clamp((t - from) / (to - from), 0, 1) : smoothstep(t, from, to) * 0.35 + clamp((t - from) / (to - from), 0, 1) * 0.65;
    this.old = this.parts[this.mix >= 1 ? i + 1 : i];
    this.next = this.mix > 0 && this.mix < 1 ? this.parts[i + 1] : null;
    this.dive = i === 2;

    for (const part of [this.old, this.next]) {
      if (!part) continue;
      const local = this.progress - this.parts.indexOf(part);
      this.#aim(part, local);
      let ray = null;
      if (this.pointed && !this.still && this.intro === 1 && Math.abs(local) < 0.2) {
        this.caster.setFromCamera(this.pointer, part.camera);
        ray = this.caster.ray;
      }
      part.update(this.time, dt, local, ray, this.still, this.intro, this.pointer);
    }
    if (this.pointerLine) this.#point(this.pointerLine);
  }

  #aim(part, local) {
    const { shot, pointer } = this;
    const { camera } = part;
    part.pose(local, this.intro, shot);
    const w = window.innerWidth, h = window.innerHeight, aspect = w / h, tall = aspect < 1;
    const dist = shot.dist * (tall ? Math.min(1.9, 1.12 / aspect) : Math.max(1, 1.45 / aspect)); // step back so the object fits
    const azim = shot.azim + pointer.x * 0.05;
    const elev = clamp(shot.elev - pointer.y * 0.025, 0.01, 1.53);
    camera.position.set(Math.sin(azim) * Math.cos(elev), Math.sin(elev), Math.cos(azim) * Math.cos(elev)).multiplyScalar(dist).add(shot.aim);
    camera.lookAt(shot.aim);
    camera.aspect = aspect;
    const [x, y] = tall ? shot.tall : shot.wide;
    camera.setViewOffset(w, h, -x * w, -y * h, w, h); // also updates the projection
    camera.updateMatrixWorld();
  }

  #draw() {
    const { renderer, targets, joined, mix } = this;
    const { width, height } = joined;
    const u = this.join.material.uniforms;
    const mode = this.next ? (this.dive ? 2 : 1) : 0;
    // During a fog change each scene is only drawn where it can be seen.
    const line = mode === 1 ? lerp(-0.42, 1.42, mix) : 0;
    [this.old, this.next].forEach((part, k) => {
      if (!part) return;
      const target = targets[k];
      const low = mode === 1 && k === 0 ? clamp(line - 0.5, 0, 1) : 0;
      const high = mode === 1 && k === 1 ? clamp(line + 0.35, 0, 1) : 1;
      if (high <= low) return;
      target.scissorTest = mode === 1;
      target.scissor.set(0, Math.floor(low * height), width, Math.ceil((high - low) * height));
      // Shadows move slowly: redraw them every other frame, and not at all once a scene is nearly gone.
      part.age = (part.age ?? -1) + 1;
      renderer.shadowMap.needsUpdate = part.age < 4 || ((part.age + k) % 2 === 0 && this.progress - this.parts.indexOf(part) < 0.35);
      renderer.setRenderTarget(target);
      renderer.render(part.scene, part.camera);
    });
    u.tOld.value = targets[0].texture;
    u.tNew.value = targets[1].texture;
    u.uMode.value = mode;
    u.uT.value = mix;
    u.uTime.value = this.time;
    renderer.setRenderTarget(joined);
    this.join.render(renderer);
    this.bloom.render(renderer, null, joined, 0, false);
    const f = this.finish.material.uniforms;
    f.tDiffuse.value = joined.texture;
    f.uTime.value = this.time;
    f.uSpeed.value = this.speed;
    renderer.setRenderTarget(null);
    this.finish.render(renderer);
  }

  // Stretch the label's line to the roof, wherever the camera has moved it.
  #point(line) {
    const shown = Math.max(0, 1 - this.progress * 5) * smoothstep(this.intro, 0.86, 1);
    line.style.opacity = shown;
    if (!shown) return;
    const from = line.parentElement.getBoundingClientRect();
    const at = this.tip.set(1.5, 2.45, 0.9).project(this.station.camera);
    const x = (at.x + 1) / 2 * window.innerWidth - from.left;
    const y = (1 - at.y) / 2 * window.innerHeight - from.bottom;
    line.style.transform = `rotate(${Math.atan2(y, x)}rad) scaleX(${Math.hypot(x, y) / 100})`;
  }

  // A fallback for when the machine slows down later.
  #watchSpeed(elapsed) {
    if (elapsed > 400 || ++this.frames < 60) return;
    this.slow = lerp(this.slow, elapsed, 0.03);
    if (this.slow > 30 && this.ratio > 0.6 && Math.abs(this.speed) < 0.01) { // only while nothing is scrolling
      this.ratio = Math.max(0.6, this.ratio * 0.8);
      this.frames = this.slow = 0;
      this.resize();
    }
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('pointermove', this.onPointer);
    document.documentElement.removeEventListener('pointerleave', this.onLeave);
    for (const type of ['wheel', 'keydown', 'pointerdown', 'touchmove']) window.removeEventListener(type, this.onHurry);
    for (const { scene } of this.parts) {
      scene.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
    }
    [...this.targets, this.joined, this.bloom, this.join, this.finish].forEach((o) => o.dispose());
    this.renderer.dispose();
  }
}
