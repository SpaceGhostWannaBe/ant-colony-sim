import { bioDoy, timeOfDay } from './calendar';
import { chance, rand, randRange, smooth } from './rng';
import { sp, type SpeciesProfile } from './species';
import { PathKind, Role, type Path, type ShaftGen, type SimState } from './types';
import { carveDisk, chunkKey, moundHeight } from './world';

// The nest is a tree of tunnels. The surface is path 0; the entrance shaft
// hangs off it; chambers hang off shafts; extra shafts ("vertical series")
// branch off the first one as the colony gets big. Every path is a line of
// points an ant can walk along, which keeps thousands of ants cheap.
//
// The shape rules (how steep, how big, how far apart) come from the species
// profile in species.ts, so the same code digs a harvester ant's spiral, a
// winter ant's deep plumb shaft or a leafcutter's fungus chambers.

export function makeSurfacePath(): Path {
  return {
    id: 0, kind: PathKind.Surface, xs: [], ys: [], dug: 0, parent: -1, parentIdx: 0,
    children: [], series: -1, planned: 0, role: Role.None, seeds: 0, side: 0,
    gen: null, sites: [],
  };
}

function newPath(s: SimState, kind: PathKind, parent: number, parentIdx: number, series: number): Path {
  const p: Path = {
    id: s.paths.length, kind, xs: [], ys: [], dug: 0, parent, parentIdx, children: [],
    series, planned: 0, role: Role.None, seeds: 0, side: 0, gen: null, sites: [],
  };
  s.paths.push(p);
  s.paths[parent].children.push(p.id);
  return p;
}

// ---------- Space reservation so tunnels do not run into each other ----------

const reserveCache = new WeakMap<SimState, Map<number, number>>();
const RES = 8;
function rkey(x: number, y: number): number {
  return chunkKey(Math.floor(x / RES), Math.floor(y / RES));
}
/** Tall rooms (fungus gardens) take up space above their floor too. */
function roomHeight(sp: SpeciesProfile, p: Path): number {
  return p.kind === PathKind.Chamber && sp.nest.roomShape === 'oval' ? sp.nest.roomH : 0;
}
function reserveRange(s: SimState, m: Map<number, number>, p: Path, from: number): void {
  const h = roomHeight(sp(s), p);
  for (let i = from; i < p.xs.length; i++) {
    for (let dy = 0; dy <= h; dy += RES) m.set(rkey(p.xs[i], p.ys[i] - dy), p.id);
  }
}
function reservations(s: SimState): Map<number, number> {
  let m = reserveCache.get(s);
  if (!m) {
    m = new Map();
    for (const p of s.paths) reserveRange(s, m, p, 0);
    reserveCache.set(s, m);
  }
  return m;
}
function reserve(s: SimState, p: Path, from: number): void {
  reserveRange(s, reservations(s), p, from);
}
/** Clearance ants keep from an ant farm's frame when planning tunnels (mm). */
const FARM_PAD = 12;

/** Deepest the nest may go: the species' limit, or the bottom of the ant farm. */
export function maxDepth(s: SimState): number {
  const d = sp(s).nest.maxDepth;
  const f = s.world.farm;
  return f ? Math.min(d, f.floor - FARM_PAD) : d;
}

/** True if (x,y) is too close to an ant farm's frame to dig there. */
function nearFrame(s: SimState, x: number, y: number, h = 0): boolean {
  const f = s.world.farm;
  if (!f) return false;
  return x < f.x0 + FARM_PAD || x >= f.x1 - FARM_PAD || y > f.floor - FARM_PAD || y - h < f.lid + 4;
}

/** True if (x,y) is within ~2 reservation cells of a path other than `allow`, or against a farm's frame. */
function blocked(s: SimState, x: number, y: number, allow: number[], h = 0): boolean {
  if (nearFrame(s, x, y, h)) return true;
  const m = reservations(s);
  const bx = Math.floor(x / RES);
  const by0 = Math.floor((y - h) / RES);
  const by1 = Math.floor(y / RES);
  for (let dy = -2; dy <= by1 - by0 + 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const id = m.get(chunkKey(bx + dx, by0 + dy));
      if (id !== undefined && !allow.includes(id)) return true;
    }
  }
  return false;
}

// ---------- Shafts ----------

/** How steeply a tunnel goes down while it travels sideways (about 30 degrees). */
const TRAVERSE_SLOPE = Math.tan(25 * Math.PI / 180) + 1 / 9;

/**
 * Harvester shafts spiral down as helices 4-6 cm wide; seen from the side a
 * helix zig-zags [T04]. Other species use a small helix radius, which gives a
 * nearly straight shaft that wanders a little.
 */
export function createShaft(s: SimState, parent: number, parentIdx: number, x: number, y: number, cx: number, series: number): Path {
  const n = sp(s).nest;
  const p = newPath(s, PathKind.Shaft, parent, parentIdx, series);
  const R = randRange(s.rng, n.helixR[0], n.helixR[1]);
  const gen: ShaftGen = {
    cx, phi: Math.asin(Math.max(-1, Math.min(1, (x - cx) / R))) || 0, R, fx: x, fy: y,
    traverse: Math.abs(cx - x) > R ? 1 : 0, nextSiteY: Math.max(y + 30, 55),
    lean: randRange(s.rng, -n.lean, n.lean),
  };
  p.gen = gen;
  p.xs.push(Math.round(x));
  p.ys.push(Math.round(y));
  extendShaft(s, p, 40);
  return p;
}

function descentAngle(n: SpeciesProfile['nest'], depth: number): number {
  // Shallow near the surface, steepening below about 50 cm [T04].
  const t = Math.min(1, Math.max(0, depth / 500));
  return (n.angleTop + (n.angleDeep - n.angleTop) * smooth(t)) * (Math.PI / 180);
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
  const g = p.gen;
  if (!g) return false;
  const nest = sp(s).nest;
  const start = p.xs.length;
  let guard = 0;
  while (p.xs.length < start + n && guard++ < n * 4) {
    if (g.fy >= maxDepth(s)) break;
    if (g.traverse) {
      // A branch (or a fire ant's exit tunnel): slope sideways and down toward the helix centre.
      const dir = Math.sign(g.cx - g.fx);
      g.fx += dir * 0.9;
      g.fy += 0.9 * TRAVERSE_SLOPE;
      if (Math.abs(g.cx - g.fx) <= g.R) {
        g.traverse = 0;
        g.phi = Math.asin(Math.max(-1, Math.min(1, (g.fx - g.cx) / g.R)));
      }
    } else {
      const th = descentAngle(nest, g.fy);
      const dphi = 0.9 / g.R;
      g.phi += dphi;
      const dy = g.R * dphi * Math.tan(th) * (0.6 + 0.4 * Math.abs(Math.cos(g.phi)));
      // The helix axis is not plumb: it wanders slowly from side to side, so a
      // shaft seen from the side bends instead of dropping like a plumb line.
      const L = nest.lean * 2.5;
      let lean = g.lean ?? 0;
      lean += (rand(s.rng) - 0.5) * 0.012 - lean * 0.0015;
      lean = Math.max(-L, Math.min(L, lean));
      g.lean = lean;
      g.cx += lean * dy + (rand(s.rng) - 0.5) * 0.15;
      const f = s.world.farm;
      if (f) {
        // In a farm the shaft meets the frame and has to follow it down.
        const lo = f.x0 + FARM_PAD + g.R + nest.shaftR;
        const hi = f.x1 - FARM_PAD - g.R - nest.shaftR;
        if (g.cx < lo || g.cx > hi) {
          g.cx = Math.max(lo, Math.min(hi, g.cx));
          g.lean = -lean * 0.5;
        }
      }
      g.fx = g.cx + g.R * Math.sin(g.phi);
      g.fy += dy;
    }
    const nx = Math.round(g.fx);
    const ny = Math.round(g.fy);
    if (nx !== p.xs[p.xs.length - 1] || ny !== p.ys[p.ys.length - 1]) pushLine(p, nx, ny);
    if (g.fy >= g.nextSiteY && !g.traverse) {
      // Chambers open off the outside of the helix [T04].
      const side = Math.sign(g.fx - g.cx) || (chance(s.rng, 0.5) ? 1 : -1);
      p.sites.push({ idx: p.xs.length - 1, side: g.R < 10 ? (chance(s.rng, 0.5) ? 1 : -1) : side, used: false });
      g.nextSiteY = g.fy + chamberSpacing(s, g.fy) * randRange(s.rng, 0.8, 1.25);
    }
  }
  reserve(s, p, start);
  return p.xs.length > start;
}

/** Vertical gap between chambers: 2-4 cm near the top, 20-30 cm deep down for harvesters [T04]. */
export function chamberSpacing(s: SimState, depth: number): number {
  const n = sp(s).nest;
  const k = farmSquash(s);
  const t = Math.min(1, depth / k / 1800);
  const natural = n.spacingTop + t * t * (n.spacingDeep - n.spacingTop);
  if (k >= 1) return natural;
  // A farm is shallower than a wild nest, so rooms are packed closer together,
  // but never so close that one room's roof meets the next room's floor.
  const tall = n.roomShape === 'oval' ? n.roomH : 2 * n.roomR;
  return Math.max(natural * k, Math.min(natural, tall + 2 * n.roomR + 14));
}

/**
 * How much shallower than a wild nest the nest has to be: 1 in open ground,
 * about 0.5 in the ant farm. Ants in a shallow container still dig rooms at
 * several levels, just closer together (an estimate, not a measured rule).
 */
export function farmSquash(s: SimState): number {
  return s.world.farm ? Math.min(1, maxDepth(s) / 1200) : 1;
}

/** Longest a new room can be at this depth, for a colony of this size. */
export function chamberMaxLength(s: SimState, depth: number, workers: number): number {
  const n = sp(s).nest;
  if (n.lenProfile === 'even') return n.lenTop;
  if (n.lenProfile === 'middle') {
    // Smallest rooms at the top and the bottom of the nest [FCW].
    const f = Math.min(1, Math.max(0, depth / Math.max(300, targetDepth(s, workers))));
    return n.lenDeep * (0.45 + 0.55 * Math.sin(f * Math.PI)) * roomScale(s, workers);
  }
  // Rooms near the top are ~5-6x larger than deep ones [T04].
  const t = Math.min(1, depth / 2200);
  return (n.lenTop - (n.lenTop - n.lenDeep) * Math.sqrt(t)) * roomScale(s, workers);
}

/**
 * Bigger colonies dig bigger rooms: the top rooms of the largest harvester
 * nests are about 13 times the area of those in the smallest [T04].
 */
export function roomScale(s: SimState, workers: number): number {
  const ref = sp(s).big.workers / 14;
  return Math.max(0.6, Math.min(1.35, 0.75 + 0.25 * Math.log10(Math.max(1, workers) / ref)));
}

/** Shallowest depth for new rooms. Winter ants dig none above 60 cm once grown [FCW]. */
function roomMinDepth(s: SimState, workers: number): number {
  const n = sp(s).nest;
  return Math.min(n.roomMinDepth * farmSquash(s), 0.4 * targetDepth(s, workers));
}

// ---------- Chambers ----------

export function createChamber(s: SimState, shaft: Path, siteIndex: number, workers = 50, maxLen = Infinity): Path | null {
  const site = shaft.sites[siteIndex];
  site.used = true;
  const x0 = shaft.xs[site.idx];
  const y0 = shaft.ys[site.idx];
  const want = Math.min(maxLen, Math.round(chamberMaxLength(s, y0, workers) * randRange(s.rng, 0.6, 1.1)));
  const xs: number[] = [];
  const ys: number[] = [];
  const nest = sp(s).nest;
  const tall = nest.roomShape === 'oval' ? nest.roomH : 0;
  const tilt = tall ? 0 : randRange(s.rng, -0.06, 0.06);
  const allow = [shaft.id, ...shaft.children];
  const gap = nest.shaftR + 1;
  for (let k = 0; k < want; k++) {
    const x = x0 + site.side * (k + gap);
    // A gently wavy floor (fungus chambers have a flat base [F17]).
    const y = Math.round(y0 + tilt * k + (tall ? 0 : Math.sin(k * 0.09 + x0) * 1.5));
    if (k > 10 && blocked(s, x + site.side * 10, y, allow, tall)) break;
    xs.push(x);
    ys.push(y);
  }
  if (xs.length < Math.min(14, want)) return null;
  const p = newPath(s, PathKind.Chamber, shaft.id, site.idx, shaft.series);
  p.xs = xs;
  p.ys = ys;
  p.planned = xs.length;
  p.side = site.side;
  addLobeSites(s, p, workers);
  reserve(s, p, 0);
  return p;
}

/**
 * Chambers start as a round bay off the shaft and grow lobes as they are
 * enlarged. Upper chambers are the most lobed: their outline is 2-7 times
 * longer than a circle of the same area; deep chambers stay simple [T04].
 * Seen from the side, a lobe forks off a room and fans out a little up or down.
 */
function addLobeSites(s: SimState, p: Path, workers: number): void {
  const lobes = sp(s).nest.lobes;
  const f = p.ys[0] / Math.max(300, targetDepth(s, workers));
  const n = f < 0.25 ? lobes[0] : f < 0.6 ? lobes[1] : chance(s.rng, 0.35) ? lobes[2] : 0;
  if (p.xs.length < 30) return;
  let vdir = chance(s.rng, 0.5) ? 1 : -1;
  for (let k = 0; k < n; k++) {
    const fr = n === 1 ? randRange(s.rng, 0.35, 0.7) : 0.25 + (0.55 * k) / (n - 1) + randRange(s.rng, -0.05, 0.05);
    const idx = Math.max(8, Math.min(p.xs.length - 6, Math.round(p.xs.length * fr)));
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
  const want = Math.round(chamberMaxLength(s, y0, workers) * randRange(s.rng, 0.35, 0.7));
  // Keep the fan inside the gap to the next room up or down.
  const r = sp(s).nest.roomR;
  const rise = site.side * Math.min(r * 3.2, chamberSpacing(s, y0) * 0.45) * randRange(s.rng, 0.6, 1);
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

/** Ceiling radius of a room at point i: flat rooms are 2*roomR tall, fungus chambers bulge in the middle. */
export function roomRadius(s: SimState, p: Path, i: number): number {
  const n = sp(s).nest;
  if (p.kind !== PathKind.Chamber) return n.shaftR;
  if (n.roomShape !== 'oval' || isLobe(s, p)) return n.roomR;
  const t = (i + 0.5) / Math.max(1, p.planned);
  return Math.max(n.roomR, (n.roomH / 2) * Math.pow(Math.sin(Math.PI * t), 0.6));
}

/** Dig one more step of a path. Returns cells opened, or -1 if the path is finished. */
export function digStep(s: SimState, p: Path): number {
  if (p.kind === PathKind.Shaft && p.dug >= p.xs.length - 2) {
    if (!extendShaft(s, p, 40) && p.dug >= p.xs.length) return -1;
  }
  if (p.kind === PathKind.Chamber && p.dug >= p.planned) return -1;
  if (p.dug >= p.xs.length) return -1;
  let opened = 0;
  // Each dig step removes about a body-length of tunnel.
  const steps = p.kind === PathKind.Shaft ? 3 : 2;
  for (let k = 0; k < steps && p.dug < p.xs.length; k++) {
    if (p.kind === PathKind.Chamber && p.dug >= p.planned) break;
    const x = p.xs[p.dug];
    const y = p.ys[p.dug];
    const r = roomRadius(s, p, p.dug);
    // Chamber points are the floor; carve the room above it.
    opened += carveDisk(s.world, x, p.kind === PathKind.Chamber ? Math.round(y - r + 1) : y, r, 1.2);
    p.dug++;
  }
  return opened;
}

/** The dug tunnel or room point nearest to a place, if one is closer than `maxD2` (a squared distance). */
export function nearestDug(s: SimState, x: number, y: number, maxD2: number): { path: number; idx: number } | null {
  let best: { path: number; idx: number } | null = null;
  let bd = maxD2;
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

// ---------- Growth targets (allometry from [T04] and the species profile) ----------

export function targetDepth(s: SimState, workers: number): number {
  const n = sp(s).nest;
  const cap = s.world.farm ? maxDepth(s) - 4 : n.maxDepth - 100;
  // A fire ant's first tunnel slopes sideways until it is under the mound; rooms open below that.
  const first = 110 + n.domeOffset * TRAVERSE_SLOPE;
  return Math.min(cap, Math.max(first, n.depthK * Math.pow(Math.max(1, workers), n.depthExp)));
}

export function targetChamberLength(s: SimState, workers: number): number {
  const n = sp(s).nest;
  return Math.max(40, n.areaK * Math.pow(Math.max(1, workers), n.areaExp));
}

export function seriesWanted(s: SimState, workers: number): number {
  const n = sp(s).nest;
  let k = 1;
  for (const t of n.seriesAt) if (workers >= t) k++;
  const last = n.seriesAt[n.seriesAt.length - 1];
  if (workers > last) k += Math.floor((workers - last) / n.seriesEvery);
  return k;
}

function shaftDepth(p: Path): number {
  return p.dug > 0 ? p.ys[p.dug - 1] : 0;
}

export function nestDepth(s: SimState): number {
  let d = 0;
  for (const id of s.series) d = Math.max(d, shaftDepth(s.paths[id]));
  return d;
}

export function chambers(s: SimState): Path[] {
  return s.paths.filter((p) => p.kind === PathKind.Chamber && p.dug >= 6);
}

export function totalChamberLength(s: SimState): number {
  let t = 0;
  for (const p of s.paths) if (p.kind === PathKind.Chamber && p.ys[0] >= 0) t += p.dug;
  return t;
}

// ---------- Planner: where should diggers work next? ----------

export interface DigJob {
  path: number;
  w: number;
}

/** `workers` is the real colony size. */
export function planDigging(s: SimState, workers: number): DigJob[] {
  const jobs: DigJob[] = [];
  const tDepth = targetDepth(s, workers);
  const tLen = targetChamberLength(s, workers);
  const haveLen = totalChamberLength(s);

  // 1) More vertical series for big colonies.
  let wantSeries = seriesWanted(s, workers);
  // Ant farm: once the first shafts hit the bottom and the colony still needs
  // room, it starts new shafts across the farm instead of going deeper.
  if (s.world.farm && nestDepth(s) >= maxDepth(s) - 30 && haveLen < tLen * 0.85) wantSeries = Math.max(wantSeries, s.series.length + 1);
  if (s.series.length < wantSeries) addSeries(s);

  // 2) Deepen shafts.
  for (const id of s.series) {
    const p = s.paths[id];
    const d = shaftDepth(p);
    if (d < tDepth && p.dug > 0) jobs.push({ path: id, w: 1.2 });
    else if (p.dug === 0) jobs.push({ path: id, w: 2 });
  }

  // 3) Grow chambers, adding new ones where the shafts allow.
  if (haveLen < tLen) {
    let open = 0;
    for (const p of s.paths) {
      if (p.kind !== PathKind.Chamber || p.dug >= p.planned || p.ys[0] < 0) continue;
      open++;
      const depthFrac = Math.min(1, p.ys[0] / Math.max(300, tDepth));
      // The top quarter of a harvester nest holds about half of all chamber area [T04].
      jobs.push({ path: p.id, w: 1.3 - 0.8 * depthFrac });
    }
    const wantOpen = Math.max(1, Math.min(12, Math.ceil(workers / 60)));
    let guard = 0;
    while (open < wantOpen && guard++ < 6) {
      const c = openNewChamber(s, workers);
      if (!c) break;
      jobs.push({ path: c.id, w: 1.5 });
      open++;
    }
  }

  // 4) Fire ants: galleries inside the sun-warmed dome [C02].
  if (sp(s).nest.mound === 'dome') planDome(s, jobs, workers);
  return jobs;
}

function openNewChamber(s: SimState, workers: number): Path | null {
  // Candidate sites on already-dug parts of the shafts.
  const cands: { shaft: Path; i: number; w: number }[] = [];
  const minY = roomMinDepth(s, workers);
  for (const id of s.series) {
    const sh = s.paths[id];
    sh.sites.forEach((site, i) => {
      if (site.used || site.idx >= sh.dug - 2) return;
      const y = sh.ys[site.idx];
      if (y < minY) return;
      cands.push({ shaft: sh, i, w: 1 / (1 + y / 600) + (site.idx > sh.dug - 120 ? 0.6 : 0) });
    });
  }
  // Lobes on rooms that are already dug past the fork point.
  for (const p of s.paths) {
    if (p.kind !== PathKind.Chamber || isLobe(s, p) || p.ys[0] < 0) continue;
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
  const n0 = sp(s).nest;
  const main = s.paths[s.series[0]];
  const n = s.series.length; // index of the new series
  const side = n % 2 === 1 ? 1 : -1;
  // Branch from a shallow part of the first shaft: harvester branches start above 40 cm [T04].
  let idx = -1;
  for (let i = 0; i < main.dug; i++) {
    if (main.ys[i] > n0.branchDepth[0] + n * 25 && main.ys[i] < n0.branchDepth[1]) { idx = i; break; }
  }
  if (idx < 0) return;
  // Each new series sits further out than the last one on that side.
  let far = main.gen?.cx ?? s.entranceX;
  for (const id of s.series) {
    const g = s.paths[id].gen;
    if (!g) continue;
    far = side > 0 ? Math.max(far, g.cx) : Math.min(far, g.cx);
  }
  let cx = far + side * randRange(s.rng, n0.seriesGap[0], n0.seriesGap[1]);
  const f = s.world.farm;
  if (f) {
    // No room for another series between the last one and the frame: the farm is full that way.
    const lo = f.x0 + FARM_PAD + 30;
    const hi = f.x1 - FARM_PAD - 30;
    cx = Math.max(lo, Math.min(hi, cx));
    if (Math.abs(cx - far) < n0.seriesGap[0] * 0.45) return;
  }
  createShaft(s, main.id, idx, main.xs[idx], main.ys[idx], cx, n);
  s.series.push(s.paths.length - 1);
}

// ---------- Fire ant dome ----------

/** Centre of the fire ant mound (over the nest, away from the forage exit). */
export function domeX(s: SimState): number {
  return s.entranceX + sp(s).nest.domeOffset;
}

/** The shaft that climbs up into the dome, if dug yet. */
export function domeShaft(s: SimState): Path | null {
  for (const p of s.paths) if (p.kind === PathKind.Shaft && !p.gen && p.series === -2) return p;
  return null;
}

function planDome(s: SimState, jobs: DigJob[], workers: number): void {
  const cx = domeX(s);
  const H = moundHeight(s.world, cx);
  if (H < 40) return;
  const main = s.paths[s.series[0]];
  let up = domeShaft(s);
  if (!up) {
    // Branch upward from the first point of the main shaft that lies under the dome.
    let idx = -1;
    for (let i = 0; i < main.dug; i++) if (Math.abs(main.xs[i] - cx) < 12 && main.ys[i] > 20) { idx = i; break; }
    if (idx < 0) return;
    up = newPath(s, PathKind.Shaft, main.id, idx, -2);
    up.xs.push(main.xs[idx]);
    up.ys.push(main.ys[idx]);
  }
  // Keep the climb a little below the top of the dome as it grows.
  const top = -(H - 22);
  const last = up.ys[up.ys.length - 1];
  if (last > top + 6) {
    const lx = up.xs[up.xs.length - 1];
    pushLine(up, lx + (chance(s.rng, 0.5) ? 1 : -1), Math.round(top));
    reserve(s, up, Math.max(0, up.xs.length - 200));
    // Galleries branch off every 3 cm or so, alternating sides.
    for (let y = Math.min(last, -12); y >= top + 8; y -= 26) {
      const idx = up.ys.findIndex((yy) => yy <= y);
      if (idx > 0 && !up.sites.some((st) => Math.abs(up!.ys[st.idx] - y) < 18)) {
        up.sites.push({ idx, side: up.sites.length % 2 ? 1 : -1, used: false });
      }
    }
  }
  if (up.dug < up.xs.length) jobs.push({ path: up.id, w: 1.4 });
  // Galleries: short rooms inside the dome, as wide as the dome allows.
  let open = 0;
  for (const p of s.paths) if (p.kind === PathKind.Chamber && p.parent === up.id && p.dug < p.planned) { open++; jobs.push({ path: p.id, w: 1.2 }); }
  if (open < 2) {
    const i = up.sites.findIndex((st) => !st.used && st.idx < up!.dug - 2);
    if (i >= 0) {
      const y = up.ys[up.sites[i].idx];
      // The dome is a cone at the sand's angle of repose: half-width = height above this level.
      const room = Math.max(0, H + y - 16);
      const c = createChamber(s, up, i, workers, Math.min(room, 60));
      if (c) jobs.push({ path: c.id, w: 1.3 });
    }
  }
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

/** Fire ants carry brood up into the warm mound on warm days [C02]. */
export function broodUpNow(s: SimState): boolean {
  const pr = sp(s);
  if (!pr.season.warmBrood) return false;
  const doy = bioDoy(s);
  const t = timeOfDay(s);
  const cold = doy >= 335 || doy < 60;
  const hot = doy >= 160 && doy < 250;
  // Warm part of the day; in midsummer the mound gets too hot at midday, so mornings only.
  return !cold && (hot ? t > 0.3 && t < 0.45 : t > 0.38 && t < 0.72);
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
  const pr = sp(s);
  const maxD = Math.max(nestDepth(s), ch[ch.length - 1].ys[0]);
  const under = ch.filter((p) => p.ys[0] >= 0);
  const dome = ch.filter((p) => p.ys[0] < 0);

  if (pr.id === 'leafcutter') {
    // Fungus gardens fill the big rooms; brood lives in the gardens [TAM].
    // The top room stays a landing room where leaf cutters drop leaves and rest between trips.
    const gardens = under.filter((p) => p !== under[0] && p.ys[0] >= Math.min(300, maxD * 0.25));
    gardens.forEach((p, i) => (p.role = i % 2 ? Role.Nursery : Role.Granary));
    for (const p of under) if (p.role === Role.None) p.role = p === under[0] ? Role.Entry : Role.Rest;
  } else if (pr.id === 'winter') {
    // Young and corpulent workers crowd the deepest rooms [FCW].
    for (const p of under) {
      const f = p.ys[0] / maxD;
      p.role = f >= 0.72 ? Role.Nursery : f >= 0.42 ? Role.Granary : Role.Rest;
    }
    under[0].role = Role.Entry;
  } else if (pr.id === 'fire') {
    const up = broodUpNow(s);
    for (const p of dome) p.role = up ? Role.Nursery : Role.Entry;
    for (const p of under) {
      const f = p.ys[0] / maxD;
      p.role = !up && f >= 0.45 ? Role.Nursery : f < 0.3 ? (dome.length ? Role.Rest : Role.Entry) : f < 0.55 ? Role.Granary : Role.Rest;
    }
    if (!dome.length) under[0].role = Role.Entry;
  } else {
    // Harvester: brood and young workers live in the bottom third [T04].
    for (const p of under) if (p.ys[0] >= maxD * 0.62) p.role = Role.Nursery;
    // Seeds are stored 40-100 cm down [T04]; shallow young nests use their middle rooms.
    for (const p of under) {
      if (p.role !== Role.None) continue;
      const y = p.ys[0];
      if (maxD > 650 ? y >= 380 && y <= 1050 : y >= maxD * 0.3) p.role = Role.Granary;
    }
    // Top rooms: where foragers rest and drop seeds.
    for (const p of under) if (p.role === Role.None && p.ys[0] < Math.max(120, maxD * 0.18)) p.role = Role.Entry;
  }
  if (!ch.some((p) => p.role === Role.Entry)) ch[0].role = Role.Entry;
  if (!ch.some((p) => p.role === Role.Nursery)) ch[ch.length - 1].role = Role.Nursery;
  if (!ch.some((p) => p.role === Role.Granary)) {
    const mid = ch.find((p) => p.role === Role.Rest || p.role === Role.None);
    if (mid) mid.role = Role.Granary;
  }
  for (const p of ch) if (p.role === Role.None) p.role = Role.Rest;
  // The queen's room: the biggest underground nursery room in the first series.
  let best: Path | null = null;
  for (const p of under) {
    if (p.role !== Role.Nursery && !(pr.id === 'fire' && p.ys[0] >= maxD * 0.45)) continue;
    if (p.series !== 0) continue;
    if (!best || p.dug > best.dug) best = p;
  }
  if (!best) best = under.filter((p) => p.role === Role.Nursery).sort((a, b) => b.dug - a.dug)[0] ?? under[under.length - 1];
  if (best) best.role = Role.Queen;
}

/** Room label for the current species. */
export function roleName(s: SimState, role: Role): string {
  const r = sp(s).roles;
  switch (role) {
    case Role.Entry: return r.entry;
    case Role.Rest: return r.rest;
    case Role.Granary: return r.granary;
    case Role.Nursery: return r.nursery;
    case Role.Queen: return r.queen;
    default: return 'New room';
  }
}
