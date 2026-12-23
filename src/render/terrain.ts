import { CHUNK } from '../sim/constants';
import { hash2, noise1, noise2 } from '../sim/rng';
import type { WorldState } from '../sim/types';
import { chunkKey, moundHeight } from '../sim/world';
import { mix, type RGB } from './sky';

// Procedural soil colours. Florida harvester ants live in deep, well drained
// sands, so the slice is mostly sand: a thin dark topsoil, then pale and
// yellow-orange sand layers, with the odd pebble and old root.

const TOPSOIL: RGB = [92, 72, 52];
type Bands = { y: number; c: RGB }[];
const BANDS: Bands = [
  { y: 0, c: [104, 82, 58] },
  { y: 60, c: [170, 138, 98] },
  { y: 260, c: [205, 176, 128] },
  { y: 700, c: [222, 196, 146] },
  { y: 1300, c: [214, 168, 108] },
  { y: 2100, c: [196, 140, 88] },
  { y: 3200, c: [170, 112, 70] },
];
export const TUNNEL: RGB = [44, 30, 22];
const TUNNEL_EDGE: RGB = [64, 45, 32];
const MOUND: RGB = [214, 186, 140];

export function packRGB(r: number, g: number, b: number, a = 255): number {
  return ((a << 24) | (Math.max(0, Math.min(255, b)) << 16) | (Math.max(0, Math.min(255, g)) << 8) | Math.max(0, Math.min(255, r))) >>> 0;
}

/** The colour at depth `y`: each layer blends into the next over the last part of it (from `from`, 0 to 1). */
function bandColor(bands: Bands, y: number, from: number): RGB {
  for (let i = 0; i < bands.length - 1; i++) {
    const a = bands[i];
    const b = bands[i + 1];
    if (y < b.y) return mix(a.c, b.c, Math.max(0, ((y - a.y) / (b.y - a.y) - from) / (1 - from)));
  }
  return bands[bands.length - 1].c;
}

// Ant farm sand: pale, fine and sifted (no topsoil, roots or big stones).
const FARM_BANDS: Bands = [
  { y: 0, c: [226, 204, 160] },
  { y: 220, c: [218, 194, 148] },
  { y: 460, c: [208, 182, 136] },
  { y: 900, c: [200, 172, 128] },
];

function farmSand(x: number, y: number, seed: number): number {
  const wy = y + (noise1(x / 300, seed + 3) - 0.5) * 40;
  const c = bandColor(FARM_BANDS, wy, 0);
  // Coarse and fine grains.
  const h = hash2(x, y, seed);
  const g = (h - 0.5) * 22 + (hash2(x >> 1, y >> 1, seed + 4) - 0.5) * 10;
  if (h > 0.985) return packRGB(c[0] - 50, c[1] - 46, c[2] - 40);
  if (h < 0.01) return packRGB(c[0] + 24, c[1] + 24, c[2] + 22);
  return packRGB(c[0] + g, c[1] + g, c[2] + g * 0.85);
}

/**
 * The pebble that starts in 8 mm square (gx, gy), if there is one: its centre and
 * radius. About 1 square in 30 has one. (hires.ts draws a sprite in the same place.)
 */
export function pebbleAt(gx: number, gy: number, seed: number): { x: number; y: number; r: number } | null {
  if (hash2(gx, gy, seed + 101) > 0.035) return null;
  return { x: gx * 8 + hash2(gx, gy, seed + 5) * 8, y: gy * 8 + hash2(gx, gy, seed + 6) * 8, r: 1.2 + hash2(gx, gy, seed + 8) * 2.6 };
}

/** Colour of undisturbed soil at a cell. */
export function soilColor(x: number, y: number, seed: number, farm = false): number {
  if (farm) return farmSand(x, y, seed);
  // Wavy layer boundaries.
  const wy = y + (noise1(x / 260, seed + 3) - 0.5) * 70 + (noise1(x / 60, seed + 9) - 0.5) * 10;
  let c: RGB = wy < 18 ? TOPSOIL : bandColor(BANDS, wy, 0.85); // a sharp blend, so the layers read as strata
  // Pebbles: round stones scattered through the sand.
  if (y > 20) {
    const gx = x >> 3, gy = y >> 3;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = gx + ox, cy = gy + oy;
        const peb = pebbleAt(cx, cy, seed);
        if (!peb) continue;
        const { r } = peb;
        const dx = x + 0.5 - peb.x, dy = y + 0.5 - peb.y;
        const d2 = (dx * dx) / (r * r * 1.4) + (dy * dy) / (r * r);
        if (d2 > 1) continue;
        const base = 105 + hash2(cx, cy, seed + 7) * 55;
        const warm = hash2(cx, cy, seed + 9) * 30;
        const light = dx + dy < -r * 0.6 ? 28 : dx + dy > r * 0.7 ? -30 : 0;
        return packRGB(base + warm + light, base + warm * 0.6 + light, base + light - 6);
      }
    }
  }
  // Organic streaks in the upper soil.
  if (y < 400 && y > 10) {
    const r = noise2(x / 3, y / 40, seed + 55);
    if (r > 0.86 && hash2(x >> 3, y >> 5, seed + 13) < 0.08) c = [c[0] * 0.62, c[1] * 0.55, c[2] * 0.48];
  }
  // Grain dither
  const g = (hash2(x, y, seed) - 0.5) * 18 + (noise2(x / 14, y / 14, seed + 1) - 0.5) * 16;
  // Slightly darker with depth (moister sand).
  const dk = 1 - Math.min(0.18, y / 18000);
  return packRGB(c[0] * dk + g, c[1] * dk + g, c[2] * dk + g * 0.8);
}

function moundColor(x: number, y: number, seed: number, charcoal: boolean): number {
  const g = (hash2(x, y, seed + 31) - 0.5) * 26;
  // P. badius decorates its nest disc with charcoal [UF].
  if (charcoal && hash2(x >> 1, y >> 1, seed + 77) < 0.02) return packRGB(40, 38, 40);
  return packRGB(MOUND[0] + g, MOUND[1] + g, MOUND[2] + g * 0.8);
}

// ---------- Fast open-cell lookup with a one-chunk cache ----------

let lastKey = -1;
let lastData: Uint8Array | null = null;
let lastWorld: WorldState | null = null;

export function openAt(w: WorldState, x: number, y: number): boolean {
  const cx = Math.floor(x / CHUNK);
  const cy = Math.floor(y / CHUNK);
  const k = chunkKey(cx, cy);
  if (k !== lastKey || w !== lastWorld) {
    lastKey = k;
    lastWorld = w;
    lastData = w.chunks.get(k)?.data ?? null;
  }
  if (!lastData) return false;
  return lastData[(y - cy * CHUNK) * CHUNK + (x - cx * CHUNK)] === 1;
}

export function resetOpenCache(): void {
  lastKey = -1;
  lastData = null;
  lastWorld = null;
}

function anyDugNear(w: WorldState, x0: number, y0: number, size: number): boolean {
  const c0x = Math.floor((x0 - 1) / CHUNK);
  const c1x = Math.floor((x0 + size) / CHUNK);
  const c0y = Math.floor((y0 - 1) / CHUNK);
  const c1y = Math.floor((y0 + size) / CHUNK);
  for (let cy = c0y; cy <= c1y; cy++) for (let cx = c0x; cx <= c1x; cx++) if (w.chunks.has(chunkKey(cx, cy))) return true;
  return false;
}

/**
 * Paint one tile. Level 0: 1 pixel per cell. Level L: 1 pixel per 2^L cells.
 * Tiles are always 64x64 pixels.
 */
export function paintTile(w: WorldState, tx: number, ty: number, level: number, out: Uint32Array): void {
  const step = 1 << level;
  const size = CHUNK * step;
  const x0 = tx * size;
  const y0 = ty * size;
  const seed = w.seed;
  resetOpenCache();
  const dug = anyDugNear(w, x0, y0, size);
  const charcoal = w.charcoal ?? true;
  const farm = !!w.farm;
  for (let py = 0; py < CHUNK; py++) {
    const wy = y0 + py * step;
    for (let px = 0; px < CHUNK; px++) {
      const wx = x0 + px * step;
      const i = py * CHUNK + px;
      if (wy < 0) {
        // Above the original ground: loose mound sand, or transparent sky.
        const h = moundHeight(w, wx);
        if (-wy > h) { out[i] = 0; continue; }
        // Fire ant domes are honeycombed with galleries.
        if (dug && (openAt(w, wx, wy) || (step > 1 && openAt(w, wx + (step >> 1), wy + (step >> 1))))) {
          const g = (hash2(wx, wy, seed + 3) - 0.5) * 8;
          out[i] = packRGB(TUNNEL[0] + g, TUNNEL[1] + g, TUNNEL[2] + g);
        } else out[i] = farm ? farmSand(wx, -wy, seed + 7) : moundColor(wx, wy, seed, charcoal);
        continue;
      }
      let open = false;
      if (dug) {
        if (step === 1) open = openAt(w, wx, wy);
        else {
          // Any opening in the block shows, so thin tunnels stay visible zoomed out.
          const half = step >> 1;
          open = openAt(w, wx + half, wy + half) || openAt(w, wx, wy) || (step >= 4 && (openAt(w, wx + step - 1, wy + half) || openAt(w, wx + half, wy + step - 1)));
        }
      }
      if (open) {
        let edge = false;
        if (step === 1) edge = !openAt(w, wx, wy - 1) || !openAt(w, wx, wy + 1) || !openAt(w, wx - 1, wy) || !openAt(w, wx + 1, wy);
        const c = edge ? TUNNEL_EDGE : TUNNEL;
        const g = (hash2(wx, wy, seed + 3) - 0.5) * 8;
        out[i] = packRGB(c[0] + g, c[1] + g, c[2] + g);
      } else {
        let col = soilColor(wx, wy, seed, farm);
        // Darken soil right next to a tunnel so walls read clearly.
        if (dug && step === 1 && (openAt(w, wx, wy - 1) || openAt(w, wx, wy + 1) || openAt(w, wx - 1, wy) || openAt(w, wx + 1, wy))) {
          const r = col & 255, g = (col >> 8) & 255, b = (col >> 16) & 255;
          col = packRGB(r * 0.72, g * 0.68, b * 0.66);
        }
        out[i] = col;
      }
    }
  }
}
