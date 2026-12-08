import { CHUNK } from './constants';
import type { Chunk, MoundCol, WorldState } from './types';

// The world is unbounded: chunks of 64x64 cells are created only when an ant
// digs into them. Undug soil is described by a formula (see render/terrain.ts),
// so empty space costs no memory at all.
//
// Copy-on-write: a rewind snapshot keeps references to chunk objects. Before a
// chunk from an older generation is changed, it is copied, so snapshots never
// see later digging.

export function makeWorld(seed: number): WorldState {
  return { seed, chunks: new Map(), mound: new Map(), gen: 1 };
}

export function chunkKey(cx: number, cy: number): number {
  return (cx + 0x8000) * 0x10000 + (cy + 0x8000);
}

export function keyToChunk(k: number): [number, number] {
  return [Math.floor(k / 0x10000) - 0x8000, (k % 0x10000) - 0x8000];
}

/** Listeners are told which chunk keys changed, so the renderer can redraw them. */
export const dirtyChunks = new Set<number>();
export const dirtyMound = new Set<number>();

export function isOpen(w: WorldState, x: number, y: number): boolean {
  const cx = Math.floor(x / CHUNK);
  const cy = Math.floor(y / CHUNK);
  const c = w.chunks.get(chunkKey(cx, cy));
  if (!c) return false;
  return c.data[(y - cy * CHUNK) * CHUNK + (x - cx * CHUNK)] === 1;
}

function writableChunk(w: WorldState, cx: number, cy: number): Chunk {
  const k = chunkKey(cx, cy);
  let c = w.chunks.get(k);
  if (!c) {
    c = { data: new Uint8Array(CHUNK * CHUNK), gen: w.gen };
    w.chunks.set(k, c);
  } else if (c.gen !== w.gen) {
    c = { data: c.data.slice(), gen: w.gen };
    w.chunks.set(k, c);
  }
  return c;
}

/** False for cells inside an ant farm's frame (ants cannot dig through wood or glass). */
export function insideFarm(w: WorldState, x: number, y: number): boolean {
  const f = w.farm;
  return !f || (x >= f.x0 && x < f.x1 && y < f.floor && y > f.lid);
}

/** Keep an x position on the sand inside the farm (no-op in open ground). */
export function clampToFarm(w: WorldState, x: number, margin = 2): number {
  const f = w.farm;
  if (!f) return x;
  return Math.max(f.x0 + margin, Math.min(f.x1 - 1 - margin, x));
}

export function setOpen(w: WorldState, x: number, y: number): void {
  // Above the original ground only the inside of a mound can be dug (fire ant galleries).
  if (y < 0 && -y >= moundHeight(w, x) - 3) return;
  if (!insideFarm(w, x, y)) return;
  const cx = Math.floor(x / CHUNK);
  const cy = Math.floor(y / CHUNK);
  const c = writableChunk(w, cx, cy);
  const i = (y - cy * CHUNK) * CHUNK + (x - cx * CHUNK);
  if (c.data[i] === 1) return;
  c.data[i] = 1;
  const k = chunkKey(cx, cy);
  dirtyChunks.add(k);
  // Neighbours redraw too, because tunnel walls are shaded across chunk edges.
  const lx = x - cx * CHUNK;
  const ly = y - cy * CHUNK;
  if (lx === 0) dirtyChunks.add(chunkKey(cx - 1, cy));
  if (lx === CHUNK - 1) dirtyChunks.add(chunkKey(cx + 1, cy));
  if (ly === 0) dirtyChunks.add(chunkKey(cx, cy - 1));
  if (ly === CHUNK - 1) dirtyChunks.add(chunkKey(cx, cy + 1));
}

/** Dig a round hole. Returns the number of cells newly opened. */
export function carveDisk(w: WorldState, cx: number, cy: number, r: number, rough: number): number {
  let n = 0;
  const R = Math.ceil(r + 1);
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      const x = cx + dx;
      const y = cy + dy;
      // A little roughness so walls look hand-dug, not machined.
      const jitter = rough * (((x * 7919 + y * 104729) & 7) / 7 - 0.5);
      if (dx * dx + dy * dy <= (r + jitter) * (r + jitter)) {
        if ((y >= 0 || -y < moundHeight(w, x) - 3) && insideFarm(w, x, y) && !isOpen(w, x, y)) {
          setOpen(w, x, y);
          n++;
        }
      }
    }
  }
  return n;
}

// ---------- Mound of excavated sand on the surface ----------

export function moundHeight(w: WorldState, x: number): number {
  const cx = Math.floor(x / CHUNK);
  const m = w.mound.get(cx);
  if (!m) return 0;
  return m.h[x - cx * CHUNK];
}

function writableMound(w: WorldState, cx: number): MoundCol {
  let m = w.mound.get(cx);
  if (!m) {
    m = { h: new Int16Array(CHUNK), gen: w.gen };
    w.mound.set(cx, m);
  } else if (m.gen !== w.gen) {
    m = { h: m.h.slice(), gen: w.gen };
    w.mound.set(cx, m);
  }
  return m;
}

/** Tallest a sand pile can get: in a farm it stops short of the lid. */
function maxMound(w: WorldState): number {
  return w.farm ? Math.max(0, -w.farm.lid - 10) : 400;
}

function setMound(w: WorldState, x: number, h: number): void {
  if (w.farm && (x < w.farm.x0 || x >= w.farm.x1)) return;
  h = Math.min(h, maxMound(w));
  const cx = Math.floor(x / CHUNK);
  const m = writableMound(w, cx);
  m.h[x - cx * CHUNK] = h;
  dirtyMound.add(cx);
  // The mound is drawn inside the chunks just above ground.
  for (let cy = -1; cy >= -Math.ceil((h + 2) / CHUNK); cy--) dirtyChunks.add(chunkKey(cx, cy));
}

/**
 * Drop one grain-load of sand at x and let it slide downhill until no step
 * is steeper than 1 cell, like a real sand pile at its angle of repose.
 * Columns within `keepClear` of the entrance stay at ground level (the crater).
 */
export function dropSand(w: WorldState, x: number, entranceX: number, keepClear: number): void {
  let px = clampToFarm(w, x, 0);
  const f = w.farm;
  for (let guard = 0; guard < 200; guard++) {
    const h = moundHeight(w, px);
    const l = moundHeight(w, px - 1);
    const r = moundHeight(w, px + 1);
    // In a farm, sand slides down against the frame and stops there.
    const canL = h - l >= 1 && Math.abs(px - 1 - entranceX) > keepClear && (!f || px - 1 >= f.x0);
    const canR = h - r >= 1 && Math.abs(px + 1 - entranceX) > keepClear && (!f || px + 1 < f.x1);
    if (canL && (!canR || l < r || (l === r && (px & 1)))) px--;
    else if (canR) px++;
    else break;
  }
  if (Math.abs(px - entranceX) <= keepClear) return;
  if (moundHeight(w, px) >= maxMound(w)) {
    // The pile has reached the lid: spread the load sideways instead.
    if (!f) return;
    for (let d = 1; d < 400; d++) {
      for (const q of [px - d, px + d]) {
        if (Math.abs(q - entranceX) <= keepClear || (f && (q < f.x0 || q >= f.x1))) continue;
        if (moundHeight(w, q) < maxMound(w)) { setMound(w, q, moundHeight(w, q) + 1); return; }
      }
    }
    return;
  }
  setMound(w, px, moundHeight(w, px) + 1);
}

/**
 * Fire ant domes are soil cemented by the ants, so they stand steeper than a loose
 * sand pile: rounded, about as tall as their radius (UC IPM: ~46 cm across, 20-30 cm tall).
 * Raises (never lowers) the mound to a dome holding `vol` cells of soil.
 */
export function shapeDome(w: WorldState, cx: number, vol: number, maxR: number): void {
  // Area of h = H (1 - u^2)^0.7 with H = 0.9 R is about 1.31 R^2.
  const R = Math.min(maxR, Math.sqrt(Math.max(0, vol) / 1.31));
  if (R < 4) return;
  const H = 0.9 * R;
  for (let x = Math.floor(cx - R); x <= Math.ceil(cx + R); x++) {
    const u = (x - cx) / R;
    if (u * u >= 1) continue;
    const h = Math.round(H * Math.pow(1 - u * u, 0.7));
    if (h > moundHeight(w, x)) setMound(w, x, h);
  }
}

/** Top of the ground (y of the first solid cell) at column x. */
export function groundY(w: WorldState, x: number): number {
  return -moundHeight(w, x);
}

/** Start a new copy-on-write generation (called when a snapshot is taken). */
export function bumpGen(w: WorldState): void {
  w.gen++;
}
