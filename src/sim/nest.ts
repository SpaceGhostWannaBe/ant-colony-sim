import {
  AREA_EXP, AREA_K, CHAMBER_R, DEPTH_EXP, DEPTH_K, EXTRA_SERIES_EVERY, MAX_DEPTH,
  SERIES_THRESHOLDS, SHAFT_R, TICKS_PER_DAY,
} from './constants';
import { chance, rand, randRange } from './rng';
import { PathKind, Role, type Path, type ShaftGen, type SimState } from './types';
import { carveDisk } from './world';

// The nest is a tree of tunnels. The surface is path 0; the entrance shaft
// hangs off it; chambers hang off shafts; extra shafts ("vertical series")
// branch off the first one as the colony gets big. Every path is a line of
// points an ant can walk along, which keeps thousands of ants cheap.

export function makeSurfacePath(): Path {
  return {
    id: 0, kind: PathKind.Surface, xs: [], ys: [], dug: 0, parent: -1, parentIdx: 0,
    children: [], series: -1, planned: 0, role: Role.None, seeds: 0, side: 0,
    gen: null, sites: [], startDay: 0,
  };
}

function newPath(s: SimState, kind: PathKind, parent: number, parentIdx: number, series: number): Path {
  const p: Path = {
    id: s.paths.length, kind, xs: [], ys: [], dug: 0, parent, parentIdx, children: [],
    series, planned: 0, role: Role.None, seeds: 0, side: 0, gen: null, sites: [],
    startDay: Math.floor(s.tick / TICKS_PER_DAY),
  };
  s.paths.push(p);
  s.paths[parent].children.push(p.id);
  return p;
}

// ---------- Space reservation so tunnels do not run into each other ----------

const reserveCache = new WeakMap<SimState, Map<number, number>>();
const RES = 8;
function rkey(x: number, y: number): number {
  return (Math.floor(x / RES) + 0x8000) * 0x10000 + (Math.floor(y / RES) + 0x8000);
}
function reservations(s: SimState): Map<number, number> {
  let m = reserveCache.get(s);
  if (!m) {
    m = new Map();
    for (const p of s.paths) for (let i = 0; i < p.xs.length; i++) m.set(rkey(p.xs[i], p.ys[i]), p.id);
    reserveCache.set(s, m);
  }
  return m;
}
function reserve(s: SimState, p: Path, from: number): void {
  const m = reservations(s);
  for (let i = from; i < p.xs.length; i++) m.set(rkey(p.xs[i], p.ys[i]), p.id);
}
/** True if (x,y) is within ~2 reservation cells of a path other than `allow`. */
function blocked(s: SimState, x: number, y: number, allow: number[]): boolean {
  const m = reservations(s);
  const bx = Math.floor(x / RES);
  const by = Math.floor(y / RES);
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const id = m.get((bx + dx + 0x8000) * 0x10000 + (by + dy + 0x8000));
      if (id !== undefined && !allow.includes(id)) return true;
    }
  }
  return false;
}

// ---------- Shafts ----------

/** Shafts spiral down as helices 4-6 cm wide; seen from the side a helix zig-zags [T04]. */
export function createShaft(s: SimState, parent: number, parentIdx: number, x: number, y: number, cx: number, series: number): Path {
  const p = newPath(s, PathKind.Shaft, parent, parentIdx, series);
  const R = randRange(s.rng, 20, 30);
  const gen: ShaftGen = {
    cx, phi: Math.asin(Math.max(-1, Math.min(1, (x - cx) / R))) || 0, R, fx: x, fy: y,
    traverse: Math.abs(cx - x) > R ? 1 : 0, nextSiteY: Math.max(y + 30, 55),
    lean: randRange(s.rng, -0.12, 0.12),
  };
  p.gen = gen;
  p.xs.push(Math.round(x));
  p.ys.push(Math.round(y));
  extendShaft(s, p, 40);
  return p;
}

function descentAngle(depth: number): number {
  // ~20 degrees near the surface, steepening to ~70 degrees below 50 cm [T04].
  const t = Math.min(1, Math.max(0, depth / 500));
  const sm = t * t * (3 - 2 * t);
  return (20 + 50 * sm) * (Math.PI / 180);
}

function pushLine(p: Path, x1: number, y1: number): void {
  let x0 = p.xs[p.xs.length - 1];
  let y0 = p.ys[p.ys.length - 1];
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  while (x0 !== x1 || y0 !== y1) {
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x0 += sx; }
    if (e2 < dx) { err += dx; y0 += sy; }
    p.xs.push(x0);
    p.ys.push(y0);
  }
}

export function extendShaft(s: SimState, p: Path, n: number): boolean {
  const g = p.gen!;
  const start = p.xs.length;
  let guard = 0;
  while (p.xs.length < start + n && guard++ < n * 4) {
    if (g.fy >= MAX_DEPTH) break;
    if (g.traverse) {
      // New series: slope sideways and down toward the new helix centre.
      const dir = Math.sign(g.cx - g.fx);
      g.fx += dir * 0.9;
      g.fy += 0.9 * Math.tan(25 * Math.PI / 180) + 0.1;
      if (Math.abs(g.cx - g.fx) <= g.R) {
        g.traverse = 0;
        g.phi = Math.asin(Math.max(-1, Math.min(1, (g.fx - g.cx) / g.R)));
      }
    } else {
      const th = descentAngle(g.fy);
      const dphi = 0.9 / g.R;
      g.phi += dphi;
      const dy = g.R * dphi * Math.tan(th) * (0.6 + 0.4 * Math.abs(Math.cos(g.phi)));
      // The helix axis is not plumb: it wanders slowly from side to side, so a
      // shaft seen from the side bends instead of dropping like a plumb line.
      let lean = g.lean ?? 0;
      lean += (rand(s.rng) - 0.5) * 0.012 - lean * 0.0015;
      lean = Math.max(-0.3, Math.min(0.3, lean));
      g.lean = lean;
      g.cx += lean * dy + (rand(s.rng) - 0.5) * 0.15;
      g.fx = g.cx + g.R * Math.sin(g.phi);
      g.fy += dy;
    }
    const nx = Math.round(g.fx);
    const ny = Math.round(g.fy);
    if (nx !== p.xs[p.xs.length - 1] || ny !== p.ys[p.ys.length - 1]) pushLine(p, nx, ny);
    if (g.fy >= g.nextSiteY && !g.traverse) {
      // Chambers open off the outside of the helix [T04].
      const side = Math.sign(g.fx - g.cx) || (chance(s.rng, 0.5) ? 1 : -1);
      p.sites.push({ idx: p.xs.length - 1, side, used: false });
      g.nextSiteY = g.fy + chamberSpacing(g.fy) * randRange(s.rng, 0.8, 1.25);
    }
  }
  reserve(s, p, start);
  return p.xs.length > start;
}

/** Vertical gap between chambers: 2-4 cm near the top, 20-30 cm deep down [T04]. */
export function chamberSpacing(depth: number): number {
  const t = Math.min(1, depth / 1800);
  return 28 + t * t * 220;
}

/** Chambers near the top are ~5-6x larger than deep ones [T04]. */
export function chamberMaxLength(depth: number): number {
  const t = Math.min(1, depth / 2200);
  return 260 - 215 * Math.sqrt(t);
}

// ---------- Chambers ----------

/**
 * Bigger colonies dig bigger rooms: the top rooms of the largest nests are
 * about 13 times the area of those in the smallest [T04].
 */
export function roomScale(workers: number): number {
  return Math.max(0.6, Math.min(1.35, 0.75 + 0.25 * Math.log10(Math.max(1, workers) / 100)));
}

export function createChamber(s: SimState, shaft: Path, siteIndex: number, workers = 50): Path | null {
  const site = shaft.sites[siteIndex];
  site.used = true;
  const x0 = shaft.xs[site.idx];
  const y0 = shaft.ys[site.idx];
  const want = Math.round(chamberMaxLength(y0) * roomScale(workers) * randRange(s.rng, 0.6, 1.1));
  const xs: number[] = [];
  const ys: number[] = [];
  const tilt = randRange(s.rng, -0.06, 0.06);
  const allow = [shaft.id, ...shaft.children];
  for (let k = 0; k < want; k++) {
    const x = x0 + site.side * (k + 3);
    // A gently wavy floor.
    const y = Math.round(y0 + tilt * k + Math.sin(k * 0.09 + x0) * 1.5);
    if (k > 10 && blocked(s, x + site.side * 10, y, allow)) break;
    xs.push(x);
    ys.push(y);
  }
  if (xs.length < 14) return null;
  const p = newPath(s, PathKind.Chamber, shaft.id, site.idx, shaft.series);
  p.xs = xs;
  p.ys = ys;
  p.planned = xs.length;
  p.side = site.side;
  addLobeSites(s, p);
  reserve(s, p, 0);
  return p;
}

/**
 * Chambers start as a round bay off the shaft and grow lobes as they are
 * enlarged. Upper chambers are the most lobed: their outline is 2-7 times
 * longer than a circle of the same area; deep chambers stay simple [T04].
 * Seen from the side, a lobe forks off a room and fans out a little up or down.
 */
function addLobeSites(s: SimState, p: Path): void {
  const y = p.ys[0];
  const n = y < 220 ? 3 : y < 600 ? 2 : y < 1200 ? 1 : chance(s.rng, 0.35) ? 1 : 0;
  let vdir = chance(s.rng, 0.5) ? 1 : -1;
  for (let k = 0; k < n; k++) {
    const f = n === 1 ? randRange(s.rng, 0.35, 0.7) : 0.25 + (0.55 * k) / (n - 1) + randRange(s.rng, -0.05, 0.05);
    const idx = Math.max(8, Math.min(p.xs.length - 6, Math.round(p.xs.length * f)));
    p.sites.push({ idx, side: vdir, used: false });
    vdir = -vdir;
  }
}

export function isLobe(s: SimState, p: Path): boolean {
  return p.kind === PathKind.Chamber && p.parent > 0 && s.paths[p.parent].kind === PathKind.Chamber;
}

/** Rooms as people would count them: lobes belong to their room. */
export function rooms(s: SimState): Path[] {
  return s.paths.filter((p) => p.kind === PathKind.Chamber && p.dug >= 6 && !isLobe(s, p));
}

export function createLobe(s: SimState, room: Path, siteIndex: number, workers = 50): Path | null {
  const site = room.sites[siteIndex];
  site.used = true;
  const x0 = room.xs[site.idx];
  const y0 = room.ys[site.idx];
  const side = room.side || 1;
  const want = Math.round(chamberMaxLength(y0) * roomScale(workers) * randRange(s.rng, 0.35, 0.7));
  // Keep the fan inside the gap to the next room up or down.
  const rise = site.side * Math.min(16, chamberSpacing(y0) * 0.45) * randRange(s.rng, 0.6, 1);
  const ramp = randRange(s.rng, 22, 40);
  const xs: number[] = [];
  const ys: number[] = [];
  const allow = [room.id, room.parent, ...room.children];
  for (let k = 0; k < want; k++) {
    const t = Math.min(1, k / ramp);
    const x = x0 + side * (k + 1);
    const y = Math.round(y0 + rise * t * t * (3 - 2 * t) + Math.sin(k * 0.11 + x0) * 1.2);
    if (k > ramp && blocked(s, x + side * 10, y, allow)) break;
    xs.push(x);
    ys.push(y);
  }
  if (xs.length < 18) return null;
  const p = newPath(s, PathKind.Chamber, room.id, site.idx, room.series);
  p.xs = xs;
  p.ys = ys;
  p.planned = xs.length;
  p.side = side;
  reserve(s, p, 0);
  return p;
}

/** Dig one more step of a path. Returns cells opened, or -1 if the path is finished. */
export function digStep(s: SimState, p: Path): number {
  if (p.kind === PathKind.Shaft && p.dug >= p.xs.length - 2) {
    if (!extendShaft(s, p, 40)) return -1;
  }
  if (p.kind === PathKind.Chamber && p.dug >= p.planned) return -1;
  if (p.dug >= p.xs.length) return -1;
  const r = p.kind === PathKind.Chamber ? CHAMBER_R : SHAFT_R;
  let opened = 0;
  // Each dig step removes about a body-length of tunnel.
  const steps = p.kind === PathKind.Shaft ? 3 : 2;
  for (let k = 0; k < steps && p.dug < p.xs.length; k++) {
    if (p.kind === PathKind.Chamber && p.dug >= p.planned) break;
    const x = p.xs[p.dug];
    const y = p.ys[p.dug];
    // Chamber points are the floor; carve the room above it.
    opened += carveDisk(s.world, x, p.kind === PathKind.Chamber ? y - CHAMBER_R + 1 : y, r, 1.2);
    p.dug++;
  }
  return opened;
}

// ---------- Growth targets (allometry from [T04]) ----------

export function targetDepth(workers: number): number {
  return Math.min(MAX_DEPTH - 100, Math.max(110, DEPTH_K * Math.pow(Math.max(1, workers), DEPTH_EXP)));
}

export function targetChamberLength(workers: number): number {
  return Math.max(40, AREA_K * Math.pow(Math.max(1, workers), AREA_EXP));
}

export function seriesWanted(workers: number): number {
  let n = 1;
  for (const t of SERIES_THRESHOLDS) if (workers >= t) n++;
  const last = SERIES_THRESHOLDS[SERIES_THRESHOLDS.length - 1];
  if (workers > last) n += Math.floor((workers - last) / EXTRA_SERIES_EVERY);
  return n;
}

export function shaftDepth(_s: SimState, p: Path): number {
  return p.dug > 0 ? p.ys[p.dug - 1] : 0;
}

export function nestDepth(s: SimState): number {
  let d = 0;
  for (const id of s.series) d = Math.max(d, shaftDepth(s, s.paths[id]));
  return d;
}

export function chambers(s: SimState): Path[] {
  return s.paths.filter((p) => p.kind === PathKind.Chamber && p.dug >= 6);
}

export function totalChamberLength(s: SimState): number {
  let t = 0;
  for (const p of s.paths) if (p.kind === PathKind.Chamber) t += p.dug;
  return t;
}

// ---------- Planner: where should diggers work next? ----------

export interface DigJob {
  path: number;
  w: number;
}

export function planDigging(s: SimState, workers: number, winter: boolean): DigJob[] {
  const jobs: DigJob[] = [];
  const tDepth = targetDepth(workers);
  const tLen = targetChamberLength(workers);
  const haveLen = totalChamberLength(s);
  const seasonal = winter ? 0.15 : 1;

  // 1) More vertical series for big colonies.
  if (s.series.length < seriesWanted(workers)) addSeries(s);

  // 2) Deepen shafts.
  for (const id of s.series) {
    const p = s.paths[id];
    const d = shaftDepth(s, p);
    if (d < tDepth && p.dug > 0) jobs.push({ path: id, w: 1.2 * seasonal });
    else if (p.dug === 0) jobs.push({ path: id, w: 2 * seasonal });
  }

  // 3) Grow chambers, adding new ones where the shafts allow.
  if (haveLen < tLen) {
    let open = 0;
    for (const p of s.paths) {
      if (p.kind !== PathKind.Chamber || p.dug >= p.planned) continue;
      open++;
      const depthFrac = Math.min(1, p.ys[0] / Math.max(300, tDepth));
      // The top quarter of a real nest holds about half of all chamber area [T04].
      jobs.push({ path: p.id, w: (1.3 - 0.8 * depthFrac) * seasonal });
    }
    const wantOpen = Math.max(1, Math.min(12, Math.ceil(workers / 60)));
    let guard = 0;
    while (open < wantOpen && guard++ < 6) {
      const c = openNewChamber(s, workers);
      if (!c) break;
      jobs.push({ path: c.id, w: 1.5 * seasonal });
      open++;
    }
  }
  return jobs;
}

function openNewChamber(s: SimState, workers: number): Path | null {
  // Candidate sites on already-dug parts of the shafts.
  const cands: { shaft: Path; i: number; w: number }[] = [];
  for (const id of s.series) {
    const sh = s.paths[id];
    sh.sites.forEach((site, i) => {
      if (site.used || site.idx >= sh.dug - 2) return;
      const y = sh.ys[site.idx];
      cands.push({ shaft: sh, i, w: 1 / (1 + y / 600) + (site.idx > sh.dug - 120 ? 0.6 : 0) });
    });
  }
  // Lobes on rooms that are already dug past the fork point.
  for (const p of s.paths) {
    if (p.kind !== PathKind.Chamber || isLobe(s, p)) continue;
    p.sites.forEach((site, i) => {
      if (site.used || site.idx >= p.dug - 2) return;
      const y = p.ys[0];
      // Upper rooms are enlarged first and most [T04]; a finished room is
      // more likely to be enlarged than a new one started.
      cands.push({ shaft: p, i, w: (1.4 / (1 + y / 400)) * (p.dug >= p.planned ? 1 : 0.3) });
    });
  }
  if (!cands.length) return null;
  let total = 0;
  for (const c of cands) total += c.w;
  let r = rand(s.rng) * total;
  for (const c of cands) {
    r -= c.w;
    if (r <= 0) {
      return c.shaft.kind === PathKind.Chamber ? createLobe(s, c.shaft, c.i, workers) : createChamber(s, c.shaft, c.i, workers);
    }
  }
  return null;
}

function addSeries(s: SimState): void {
  const main = s.paths[s.series[0]];
  const n = s.series.length; // index of the new series
  const side = n % 2 === 1 ? 1 : -1;
  // Branch from a shallow part of the first shaft: branches usually start above 40 cm [T04].
  let idx = -1;
  for (let i = 0; i < main.dug; i++) {
    if (main.ys[i] > 130 + n * 25 && main.ys[i] < 380) { idx = i; break; }
  }
  if (idx < 0) return;
  // Each new series sits further out than the last one on that side.
  let far = s.entranceX;
  for (const id of s.series) {
    const g = s.paths[id].gen!;
    far = side > 0 ? Math.max(far, g.cx) : Math.min(far, g.cx);
  }
  const cx = far + side * randRange(s.rng, 380, 520);
  createShaft(s, main.id, idx, main.xs[idx], main.ys[idx], cx, n);
  s.series.push(s.paths.length - 1);
}

// ---------- Room roles ----------

export function assignRoles(s: SimState): void {
  assignRoomRoles(s);
  // A lobe is part of its room and shares its job (the queen keeps to the main room).
  for (const p of s.paths) {
    if (!isLobe(s, p)) continue;
    const r = s.paths[p.parent].role;
    p.role = r === Role.Queen ? Role.Nursery : r;
  }
}

function assignRoomRoles(s: SimState): void {
  const ch = rooms(s);
  for (const p of s.paths) if (p.kind === PathKind.Chamber) p.role = Role.None;
  if (!ch.length) return;
  if (ch.length === 1) {
    ch[0].role = Role.Queen;
    return;
  }
  ch.sort((a, b) => a.ys[0] - b.ys[0]);
  const maxD = Math.max(nestDepth(s), ch[ch.length - 1].ys[0]);
  // Brood and young workers live in the bottom third [T04].
  for (const p of ch) if (p.ys[0] >= maxD * 0.62) p.role = Role.Nursery;
  // Seeds are stored 40-100 cm down [T04]; shallow young nests use their middle rooms.
  for (const p of ch) {
    if (p.role !== Role.None) continue;
    const y = p.ys[0];
    if (maxD > 650 ? y >= 380 && y <= 1050 : y >= maxD * 0.3) p.role = Role.Granary;
  }
  // Top rooms: where foragers rest and drop seeds.
  for (const p of ch) if (p.role === Role.None && p.ys[0] < Math.max(120, maxD * 0.18)) p.role = Role.Entry;
  if (!ch.some((p) => p.role === Role.Entry)) ch[0].role = Role.Entry;
  if (!ch.some((p) => p.role === Role.Nursery)) ch[ch.length - 1].role = Role.Nursery;
  if (!ch.some((p) => p.role === Role.Granary)) {
    const mid = ch.find((p) => p.role === Role.Rest || p.role === Role.None);
    if (mid) mid.role = Role.Granary;
  }
  for (const p of ch) if (p.role === Role.None) p.role = Role.Rest;
  // The queen's room: the biggest nursery room in the first series.
  let best: Path | null = null;
  for (const p of ch) {
    if (p.role !== Role.Nursery || p.series !== 0) continue;
    if (!best || p.dug > best.dug) best = p;
  }
  if (!best) best = ch.filter((p) => p.role === Role.Nursery).sort((a, b) => b.dug - a.dug)[0];
  if (best) best.role = Role.Queen;
}

export const ROLE_NAMES: Record<number, string> = {
  [Role.None]: 'New room',
  [Role.Entry]: 'Top room',
  [Role.Rest]: 'Resting room',
  [Role.Granary]: 'Seed pantry',
  [Role.Nursery]: 'Nursery',
  [Role.Queen]: "Queen's room",
};
