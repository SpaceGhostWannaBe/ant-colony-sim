// Small, fast, seedable random numbers. The state lives inside the saved
// simulation, so the same seed always starts the same colony. (After a rewind
// or a reload the colony can take another turn: what the ants plan next is
// worked out again from that moment.)

export interface Rng {
  s: number;
}

export function makeRng(seed: number): Rng {
  return { s: seed >>> 0 || 1 };
}

/** mulberry32: returns a float in [0, 1). */
export function rand(r: Rng): number {
  let t = (r.s = (r.s + 0x6d2b79f5) >>> 0);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function randRange(r: Rng, a: number, b: number): number {
  return a + (b - a) * rand(r);
}

export function randInt(r: Rng, a: number, b: number): number {
  return Math.floor(randRange(r, a, b + 1));
}

export function chance(r: Rng, p: number): boolean {
  return rand(r) < p;
}

export function pick<T>(r: Rng, arr: readonly T[]): T {
  return arr[Math.floor(rand(r) * arr.length)];
}

/** Approximately normal (sum of uniforms). */
export function randNormal(r: Rng, mean: number, sd: number): number {
  return mean + sd * (rand(r) + rand(r) + rand(r) + rand(r) - 2) * 1.732;
}

// ---- Stateless hashing, used for terrain and decoration that never needs saving ----

export function hash2(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 2147483647)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function hash1(x: number, seed: number): number {
  return hash2(x, 0x5bd1e995, seed);
}

/** Eases from 0 to 1 (smoothstep). */
export function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Value noise in [0,1). */
export function noise2(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
}

export function noise1(x: number, seed: number): number {
  return noise2(x, 0.5, seed);
}
