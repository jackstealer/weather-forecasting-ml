import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm } from './noise';

// Draws a seamless rock surface once on the GPU: normals in rgb, height in alpha.
export function bakeRock(renderer, size = 1024) {
  const target = new THREE.WebGLRenderTarget(size, size, {
    generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    anisotropy: 4, depthBuffer: false,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 43.7); }
      float noise(vec2 p, float period) {
        p *= period; vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        vec2 j = mod(i + 1.0, period); i = mod(i, period);
        return mix(mix(hash(i + period), hash(vec2(j.x, i.y) + period), f.x), mix(hash(vec2(i.x, j.y) + period), hash(j + period), f.x), f.y);
      }
      float height(vec2 p) {
        vec2 warp = vec2(noise(p, 5.0), noise(p + 0.37, 5.0)) * 0.12;
        float sum = 0.0, amp = 0.5, period = 4.0;
        for (int i = 0; i < 8; i++) {
          float n = noise(p + warp, period);
          sum += amp * mix(n, 1.0 - abs(n * 2.0 - 1.0), 0.45); // rolling forms with sharp creases
          period *= 2.0; amp *= 0.54;
        }
        float pits = smoothstep(0.62, 0.8, noise(p + warp * 0.5, 22.0)) * noise(p, 9.0);
        return sum - pits * 0.16;
      }
      void main() {
        float e = 1.0 / ${size}.0, h = height(vUv);
        vec2 slope = vec2(h - height(vUv + vec2(e, 0.0)), h - height(vUv + vec2(0.0, e))) * 62.0;
        gl_FragColor = vec4(normalize(vec3(slope, 1.0)) * 0.5 + 0.5, h);
      }`,
  }));
  quad.frustumCulled = false;
  renderer.setRenderTarget(target);
  renderer.render(quad, new THREE.Camera());
  renderer.setRenderTarget(null);
  quad.geometry.dispose();
  quad.material.dispose();
  return target.texture;
}

// Adds worn light edges, light soaking in from the back, and the burn-in of the opening.
// With `burn`, only what is above the height uBurn exists yet. That version is for the opening:
// throwing pixels away stops the GPU from skipping hidden ones, so it is slower.
export function stoneMaterial(rock, { color = 0x6d717c, scale = 0.35, uniforms = {}, burn = false, ...rest } = {}) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.86, normalMap: rock, ...rest });
  material.normalScale.setScalar(0.9);
  if (burn) material.defines.BURN = '';
  const own = { uBurn: { value: -99 }, uGlow: { value: 1 }, uRock: { value: rock }, uRockScale: { value: scale }, ...uniforms };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, own);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec2 aWear; varying vec2 vWear; varying vec3 vAt; uniform float uRockScale;`)
      .replace('#include <uv_vertex>', '#include <uv_vertex>\n vNormalMapUv = uv * uRockScale; vWear = aWear;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vAt = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vWear; varying vec3 vAt; uniform float uBurn, uGlow;`)
      .replace('#include <map_fragment>', `
        vec4 rock = texture2D(normalMap, vNormalMapUv);
        #ifdef BURN
        float burn = vAt.y + (texture2D(normalMap, vAt.xz * 0.13 + vAt.y * 0.2).a - 0.5) * 0.9 - uBurn;
        if (burn < 0.0) discard;
        #endif
        float worn = vWear.x * smoothstep(0.35, 0.62, rock.a + vWear.x * 0.12);
        diffuseColor.rgb *= 0.35 + rock.a * 1.15;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.65, 0.72), worn * 0.75);`)
      .replace('#include <emissivemap_fragment>', `
        float soak = smoothstep(0.12, 0.95, vWear.y);
        totalEmissiveRadiance += vec3(0.8, 0.92, 1.12) * soak * soak * (0.75 + rock.a * 0.5) * uGlow;
        #ifdef BURN
        totalEmissiveRadiance += vec3(1.5, 1.7, 2.1) * exp(-burn * 7.0);
        #endif`);
  };
  material.customProgramCacheKey = () => 'stone';
  material.userData.uniforms = own;
  return material;
}

const v = new THREE.Vector3(), inner = new THREE.Vector3(), n = new THREE.Vector3();

// A rounded, chipped block. `bend` maps its own x, y, z (metres) into the building.
// aWear.x marks edges, aWear.y runs from 0 on the outside face to 1 on the back.
export function makeBlock([w, h, d], bend, { radius = 0.055, rough = 0.04, seed = 0, parts = [9, 7, 4] } = {}) {
  let geometry = new THREE.BoxGeometry(1, 1, 1, ...parts);
  geometry.deleteAttribute('uv');
  geometry.deleteAttribute('normal');
  geometry = mergeVertices(geometry, 1e-4);
  const pos = geometry.attributes.position;
  const uv = new Float32Array(pos.count * 2), wear = new Float32Array(pos.count * 2);
  const half = [w / 2, h / 2, d / 2];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const gaps = [];
    for (let k = 0; k < 3; k++) { // more detail near the edges, where it bends
      const t = v.getComponent(k) * 2;
      const q = Math.sign(t) * (1 - (1 - Math.abs(t)) ** 2.3) * half[k];
      v.setComponent(k, q);
      gaps.push(half[k] - Math.abs(q));
      inner.setComponent(k, THREE.MathUtils.clamp(q, radius - half[k], half[k] - radius));
    }
    n.subVectors(v, inner);
    if (n.lengthSq() > 0) v.copy(inner).addScaledVector(n.normalize(), radius);
    const edge = 1 - THREE.MathUtils.smoothstep(gaps.sort((a, b) => a - b)[1], radius * 0.2, radius * 1.7);
    const lump = fbm(v.x * 2.6 + seed * 7.1 + 50, v.y * 2.6 + v.z * 2 + seed * 3.3 + 50, 4) - 0.47;
    v.addScaledVector(n, lump * rough * (2 + edge * 3));
    uv.set([v.x + seed * 1.7 + v.z, v.y + seed * 0.9 + v.z * 0.6], i * 2);
    wear.set([edge, 0.5 - v.z / d], i * 2);
    bend(v);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute('aWear', new THREE.BufferAttribute(wear, 2));
  geometry.computeBoundingBox();
  const center = geometry.boundingBox.getCenter(new THREE.Vector3());
  geometry.translate(-center.x, -center.y, -center.z); // turns around its own middle
  geometry.computeVertexNormals();
  geometry.userData.center = center;
  return geometry;
}

// The square outline of a block before rounding, for the opening's construction lines.
export function blockOutline([w, h, d], bend, steps = 4) {
  const out = [];
  const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const push = (a, b) => {
    for (let i = 0; i < steps; i++) {
      for (const t of [i / steps, (i + 1) / steps]) {
        bend(v.set(...a.map((c, k) => (c + (b[k] - c) * t) * [w, h, d][k] * 0.5)));
        out.push(v.x, v.y, v.z);
      }
    }
  };
  corners.forEach(([x, y], i) => push([x, y, 1], [...corners[(i + 1) % 4], 1]));
  return out;
}
