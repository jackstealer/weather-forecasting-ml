// Small seeded generator so the landscape is the same on every visit.
export function seeded(seed) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZE = 256;
const lattice = Float32Array.from({ length: SIZE * SIZE }, seeded(7));
const at = (x, y) => lattice[(y & 255) * SIZE + (x & 255)];
const ease = (t) => t * t * (3 - 2 * t);

export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const u = ease(x - xi), v = ease(y - yi);
  const a = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * u;
  const b = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * u;
  return a + (b - a) * v;
}

export function fbm(x, y, octaves = 5) {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x, y);
    x *= 2; y *= 2; amp *= 0.5;
  }
  return sum;
}

export function ridged(x, y, octaves = 6) {
  let sum = 0, amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    const n = 1 - Math.abs(noise(x, y) * 2 - 1);
    sum += amp * n * n;
    x = x * 2.03 + 11; y = y * 2.03 + 5; amp *= 0.48;
  }
  return sum;
}
