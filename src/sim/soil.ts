// Light, grid-based soil physics: rain soaks into the ground cell by cell,
// water pools in low spots such as the nest entrance, moist soil is easier
// to dig, and dry sand near the surface sometimes crumbles into a tunnel.
//
// Units: cells are SOIL_CELL mm square; water is in mm (a cell full of water
// would hold SOIL_CELL mm). Numbers are typical for sandy soil and are
// estimates unless a source is given.
//  [M15] Monaenkova D et al. (2015) Behavioral and mechanical determinants of
//        collective subsurface nest excavation. J. Exp. Biol. 218:1295-1305.
//        Fire ants dug tunnels at least twice as deep in moist media (10% water)
//        as in nearly dry media (1%): moisture makes grains stick, so tunnels stand.

import { TICKS_PER_DAY } from './constants';
import { chance, rand, randInt } from './rng';
import { log } from './sim';
import { sp } from './species';
import type { SimState, SoilWater } from './types';
import { PathKind } from './types';
import { carveDisk, isOpen, moundHeight } from './world';

export const SOIL_CELL = 4;
/** Region kept around the entrance (mm). */
const HALF_WIDTH = 1000;
const DEPTH = 640;
/** Steps between updates: about 15 minutes of colony time. */
const EVERY = 25;
const UPDATES_PER_HOUR = TICKS_PER_DAY / 24 / EVERY;

/** Sand holds about 35% of its volume as water when soaked, about 8% after draining. */
const SAT = SOIL_CELL * 0.35;
const FC = SOIL_CELL * 0.08;
/** How fast water can soak in or drain, per update (about 30 mm/hour for fine sand). */
const KSAT = 30 / UPDATES_PER_HOUR;
/** Packed mound soil lets water in slowly, so steep mounds shed it as runoff. */
const K_MOUND = 12 / UPDATES_PER_HOUR;
/** Rain rates in mm/hour: a summer shower, and the class's heavy rain. */
const RAIN_NATURAL = 10;
const RAIN_CHOSEN = 25;

/** Usual moisture with no recent rain: dry at the top, damp below ~20 cm. */
function background(row: number): number {
  const d = row * SOIL_CELL;
  return 0.05 + 0.2 * Math.min(1, d / 220);
}

export function makeSoil(s: SimState): SoilWater {
  const cols = Math.ceil((2 * HALF_WIDTH) / SOIL_CELL);
  const rows = Math.ceil(DEPTH / SOIL_CELL);
  const w = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) w.fill(background(r), r * cols, (r + 1) * cols);
  const soil: SoilWater = {
    x0: Math.floor((s.entranceX - HALF_WIDTH) / SOIL_CELL) * SOIL_CELL,
    cols, rows, w,
    pud: new Float32Array(cols),
    open: new Uint8Array(cols * rows),
    timer: 0, scan: 0, version: 0,
  };
  for (let c = 0; c < cols; c++) scanColumn(s, soil, c);
  return soil;
}

function scanColumn(s: SimState, soil: SoilWater, c: number): void {
  const x = soil.x0 + c * SOIL_CELL + 2;
  for (let r = 0; r < soil.rows; r++) soil.open[r * soil.cols + c] = isOpen(s.world, x, r * SOIL_CELL + 2) ? 1 : 0;
}

/** Height of the ground (mound) over a column, in mm. */
function colHeight(s: SimState, soil: SoilWater, c: number): number {
  const x = soil.x0 + c * SOIL_CELL;
  let h = 0;
  for (let k = 0; k < SOIL_CELL; k++) h += moundHeight(s.world, x + k);
  return h / SOIL_CELL;
}

export function soilCol(soil: SoilWater, x: number): number {
  return Math.floor((x - soil.x0) / SOIL_CELL);
}

/** Water in the cell at a world point, or the usual amount outside the grid. */
export function waterAt(s: SimState, x: number, y: number): number {
  const soil = s.soil;
  const r = Math.floor(Math.max(0, y) / SOIL_CELL);
  if (!soil) return background(r);
  const c = soilCol(soil, x);
  if (c < 0 || c >= soil.cols || r >= soil.rows) return background(r);
  return soil.w[r * soil.cols + c];
}

/**
 * How easy the soil at a point is to dig: about half speed in dry sand, full
 * speed when moist, a bit slower when soggy [M15 for dry vs moist; the rest estimated].
 */
export function digEase(s: SimState, x: number, y: number): number {
  // Average the few cells around the face so one dry cell does not matter.
  let m = 0;
  for (const [dx, dy] of [[0, 0], [-SOIL_CELL, 0], [SOIL_CELL, 0], [0, SOIL_CELL]]) m += waterAt(s, x + dx, y + dy);
  const rel = m / 4 / FC;
  if (rel < 1) return 0.5 + 0.5 * Math.max(0, (rel - 0.2) / 0.8);
  return 1 - 0.25 * Math.min(1, (rel - 1) / 2.5);
}

/** Water standing at the nest entrance, in mm. */
export function entrancePuddle(s: SimState): number {
  const soil = s.soil;
  if (!soil) return 0;
  const c = soilCol(soil, s.entranceX);
  return Math.max(soil.pud[c] ?? 0, soil.pud[c - 1] ?? 0, soil.pud[c + 1] ?? 0);
}

export function rainRate(s: SimState, raining: boolean): number {
  if (!raining) return 0;
  return (s.weather === 'rain' ? RAIN_CHOSEN : RAIN_NATURAL) / UPDATES_PER_HOUR;
}

/** Called every step; does real work every EVERY steps. */
export function soilTick(s: SimState, raining: boolean): void {
  if (!s.soil) s.soil = makeSoil(s);
  const soil = s.soil;
  if (--soil.timer > 0) return;
  soil.timer = EVERY;
  // Refresh which cells are tunnels, a few columns per update.
  for (let k = 0; k < 24; k++) {
    scanColumn(s, soil, soil.scan);
    soil.scan = (soil.scan + 1) % soil.cols;
  }
  const rain = rainRate(s, raining);
  const h = new Float32Array(soil.cols);
  for (let c = 0; c < soil.cols; c++) h[c] = colHeight(s, soil, c);
  surfaceWater(soil, rain);
  soak(soil, h, compactedCols(s, soil));
  runoff(soil, h);
  settle(s, soil, raining);
  if (!raining) maybeCaveIn(s, soil);
  soil.version++;
}

/** Rain lands on the ground. */
function surfaceWater(soil: SoilWater, rain: number): void {
  if (rain <= 0) return;
  const { pud } = soil;
  for (let c = 0; c < pud.length; c++) pud[c] += rain;
}

/** Water that did not soak in runs off steep slopes and collects in level ponds. */
function runoff(soil: SoilWater, h: Float32Array): void {
  const { cols, pud } = soil;
  // Water cannot stand on a steep slope: it runs straight down to the bottom.
  const steep = (c: number) => c > 0 && c < cols - 1 && Math.abs(h[c + 1] - h[c - 1]) > 2.4;
  for (let c = 1; c < cols - 1; c++) if (steep(c) && pud[c] > 0 && h[c - 1] < h[c]) { pud[c - 1] += pud[c]; pud[c] = 0; }
  for (let c = cols - 2; c > 0; c--) if (steep(c) && pud[c] > 0 && h[c + 1] < h[c]) { pud[c + 1] += pud[c]; pud[c] = 0; }
  levelPonds(h, pud);
}

/**
 * Standing water has a flat top: each pond spreads sideways until its surface
 * is level, filling low spots first (like the crater around a nest entrance).
 */
function levelPonds(h: Float32Array, pud: Float32Array): void {
  const cols = h.length;
  let c = 0;
  while (c < cols) {
    if (pud[c] < 0.01) { c++; continue; }
    let a = c;
    let b = c;
    while (b + 1 < cols && pud[b + 1] >= 0.01) b++;
    let vol = 0;
    for (let k = a; k <= b; k++) vol += pud[k];
    // Find the level, widening the pond while its edge is lower than the water.
    let level = 0;
    for (let guard = 0; guard < cols; guard++) {
      let lo = Infinity;
      let hi = -Infinity;
      for (let k = a; k <= b; k++) { lo = Math.min(lo, h[k]); hi = Math.max(hi, h[k] + pud[k]); }
      // Binary search the level that holds exactly this volume over [a, b].
      let l0 = lo;
      let l1 = Math.max(hi, lo + vol);
      for (let it = 0; it < 30; it++) {
        const mid = (l0 + l1) / 2;
        let v = 0;
        for (let k = a; k <= b; k++) v += Math.max(0, mid - h[k]);
        if (v > vol) l1 = mid; else l0 = mid;
      }
      level = (l0 + l1) / 2;
      let grew = false;
      if (a > 0 && h[a - 1] < level - 0.05) { a--; grew = true; }
      if (b < cols - 1 && h[b + 1] < level - 0.05) { b++; grew = true; }
      if (!grew) break;
    }
    for (let k = a; k <= b; k++) pud[k] = Math.max(0, level - h[k]);
    c = b + 1;
  }
}

/** Water soaks in from puddles and drains down, column by column. */
/** Thousands of feet pack the soil around the entrance hard, so water soaks in slowly there. */
function compactedCols(s: SimState, soil: SoilWater): [number, number] {
  const r = Math.max(10, sp(s).nest.moundClear + 6);
  return [soilCol(soil, s.entranceX - r), soilCol(soil, s.entranceX + r)];
}

function soak(soil: SoilWater, h: Float32Array, packed: [number, number]): void {
  const { cols, rows, w, open, pud } = soil;
  for (let c = 0; c < cols; c++) {
    let carry = 0;
    if (pud[c] > 0) {
      // Into a tunnel mouth it trickles down the shaft; packed mound soil is slow.
      const top = open[c] ? KSAT * 0.3 : h[c] >= 3 || (c >= packed[0] && c <= packed[1]) ? K_MOUND : KSAT;
      const k = Math.min(pud[c], top);
      pud[c] -= k;
      carry = k;
    }
    let any = carry > 0;
    if (!any) for (let r = 0; r < rows; r++) if (w[r * cols + c] > FC + 0.01) { any = true; break; }
    if (!any) continue;
    for (let r = 0; r < rows; r++) {
      const i = r * cols + c;
      if (open[i]) continue; // water falls through tunnels to the floor below
      w[i] += carry;
      carry = 0;
      if (w[i] > FC) {
        let out = Math.min(w[i] - FC, KSAT);
        // A tunnel below acts as a "capillary barrier": damp sand holds its water
        // instead of dripping into the air gap, so the water spreads sideways.
        if (r + 1 < rows && open[i + cols] && w[i] < SAT * 0.85) {
          const side = out * 0.5;
          if (c > 0 && !open[i - 1]) w[i - 1] += side / 2;
          if (c < cols - 1 && !open[i + 1]) w[i + 1] += side / 2;
          w[i] -= side;
          out = 0;
        }
        w[i] -= out;
        carry = out;
      }
      if (w[i] > SAT) { carry += w[i] - SAT; w[i] = SAT; }
    }
    // Whatever reaches the bottom drains away deeper.
  }
}

/** Slowly return to the usual moisture: drying near the top, roots and drainage below. */
function settle(s: SimState, soil: SoilWater, raining: boolean): void {
  const { cols, rows, w, pud } = soil;
  const sunny = s.weather === 'sun' ? 2 : 1;
  for (let c = 0; c < cols; c++) if (pud[c] > 0) pud[c] = raining ? pud[c] : Math.max(0, pud[c] - 0.06 * sunny);
  if (soil.version % 4 !== 0) return;
  for (let r = 0; r < rows; r++) {
    const bg = background(r);
    // Faster near the surface (sun and wind), slow deep down. Four updates at once.
    const k = raining ? 0 : (r < 6 ? 0.06 * sunny : r < 25 ? 0.025 : 0.01);
    if (k === 0) continue;
    const base = r * cols;
    for (let c = 0; c < cols; c++) {
      const i = base + c;
      w[i] += (bg - w[i]) * k;
    }
  }
}

// ---------------------------------------------------------------------------
// Cave-ins: dry, loose sand near the surface sometimes crumbles into a tunnel.
// ---------------------------------------------------------------------------

function maybeCaveIn(s: SimState, soil: SoilWater): void {
  if (!s.founded || s.ants.length < 30) return;
  // About one try every few hours; only very dry ceilings give way.
  if (!chance(s.rng, 0.012)) return;
  const { cols, w, open } = soil;
  const maxRow = Math.min(soil.rows - 1, 28); // top ~11 cm
  for (let tries = 0; tries < 30; tries++) {
    const c = randInt(s.rng, 1, cols - 2);
    const r = randInt(s.rng, 2, maxRow);
    const i = r * cols + c;
    if (!open[i] || open[i - cols]) continue; // need a tunnel with sand right above it
    const ceiling = w[i - cols];
    if (ceiling > FC * 0.45) return; // damp sand holds together [M15]
    const x = soil.x0 + c * SOIL_CELL + 2;
    const y = r * SOIL_CELL;
    if (y < 14) continue; // keep a solid roof under the surface
    const spot = nearestTunnelSpot(s, x, y + 2);
    if (!spot) return;
    // The ceiling crumbles: the roof gets a little higher and grains fall to the floor.
    const n = carveDisk(s.world, x, y - 2, 2.2, 0.8);
    if (n === 0) return;
    const grains = 3 + randInt(s.rng, 0, 3);
    for (let k = 0; k < grains; k++) {
      (s.falling ??= []).push({ x: x + randInt(s.rng, -2, 2), y: y - 3 - rand(s.rng) * 2, vy: 0, loads: 1, soil: spot });
    }
    if (!s.flags['caveIn' + Math.floor(s.tick / (TICKS_PER_DAY * 10))]) {
      s.flags['caveIn' + Math.floor(s.tick / (TICKS_PER_DAY * 10))] = true;
      log(s, 'Dry sand crumbled from a tunnel ceiling near the top of the nest. Diggers will carry it away. In damp soil this rarely happens.', 'info');
    }
    return;
  }
}

function nearestTunnelSpot(s: SimState, x: number, y: number): { path: number; idx: number } | null {
  let best: { path: number; idx: number } | null = null;
  let bd = 12 * 12;
  for (const p of s.paths) {
    if (p.kind === PathKind.Surface) continue;
    const n = Math.min(p.dug, p.xs.length);
    for (let i = 0; i < n; i++) {
      const dx = p.xs[i] - x;
      const dy = p.ys[i] - y;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = { path: p.id, idx: i }; }
    }
  }
  return best;
}

/** A grain of fallen sand settles on the tunnel floor. */
export function addDebris(s: SimState, spot: { path: number; idx: number }, loads: number): void {
  const list = (s.debris ??= []);
  const d = list.find((o) => o.path === spot.path && Math.abs(o.idx - spot.idx) <= 3);
  if (d) d.loads += loads;
  else list.push({ path: spot.path, idx: spot.idx, loads });
}

/** Is there fallen sand here to climb over? */
export function debrisAt(s: SimState, path: number, pos: number): boolean {
  const list = s.debris;
  if (!list?.length) return false;
  for (const d of list) if (d.path === path && Math.abs(d.idx - pos) < 3) return true;
  return false;
}

