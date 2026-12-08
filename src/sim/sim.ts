import {
  CHUNK, DAYS_PER_YEAR, EGG_DAYS, FACE_CLOG, FLIGHT_FIRST_DOY, FLIGHT_LAST_DOY, FORAGE_RANGE,
  FOUNDING_DOY, FOUNDING_EGGS, LARVA_FEEDS, LARVA_MIN_DAYS, LARVA_STARVE_DAYS, MALE_LIFE,
  PHEROMONE_TAU, PUPA_DAYS, QUEEN_MAX_EGGS_PER_DAY, REVERSAL_P, SEED_SENSE, TICKS_PER_DAY,
  WALK_SPEED, WORKER_LIFE_MEAN, WORKER_LIFE_SD,
} from './constants';
import {
  assignRoles, chambers, createChamber, createShaft, digStep, makeSurfacePath, nestDepth,
  planDigging, type DigJob,
  isLobe, rooms,
} from './nest';
import { chance, hash1, hash2, makeRng, pick, rand, randInt, randNormal, randRange } from './rng';
import {
  Carry, Caste, PathKind, Role, Stage, Task, type Ant, type Brood, type Path, type SimState,
} from './types';
import { dropSand, groundY, makeWorld } from './world';

export const STATE_VERSION = 1;

// ---------------------------------------------------------------------------
// Calendar
// ---------------------------------------------------------------------------

export function dayOf(s: SimState): number {
  return Math.floor(s.tick / TICKS_PER_DAY);
}
export function timeOfDay(s: SimState): number {
  return (s.tick % TICKS_PER_DAY) / TICKS_PER_DAY;
}
export function dayOfYear(s: SimState): number {
  return (s.startDoy + dayOf(s)) % DAYS_PER_YEAR;
}
export function yearOf(s: SimState): number {
  return s.startYear + Math.floor((s.startDoy + dayOf(s)) / DAYS_PER_YEAR);
}
export function isWinter(s: SimState): boolean {
  const d = dayOfYear(s);
  return d >= 335 || d < 52;
}
export function isDaylight(s: SimState): boolean {
  const t = timeOfDay(s);
  return t > 0.25 && t < 0.79;
}
export function isRainingNow(s: SimState): boolean {
  const t = timeOfDay(s);
  return s.rainToday && t > 0.56 && t < 0.68;
}
export function season(s: SimState): 'Spring' | 'Summer' | 'Fall' | 'Winter' {
  const d = dayOfYear(s);
  if (d >= 79 && d < 172) return 'Spring';
  if (d >= 172 && d < 265) return 'Summer';
  if (d >= 265 && d < 355) return 'Fall';
  return 'Winter';
}

// ---------------------------------------------------------------------------
// Transient helpers (rebuilt from state; never saved)
// ---------------------------------------------------------------------------

interface Derived {
  tick: number;
  entry: number[];
  granary: number[];
  nursery: number[]; // includes the queen's room
  rest: number[];
  queenRoom: number;
  all: number[];
  jobs: DigJob[];
  jobTotal: number;
  workers: number;
  byTask: number[];
  larvaeHungry: number;
  broodCount: number;
  larvae: number;
  seedsEntry: number;
  seedsGranary: number;
  seedsNursery: number;
  corpses: number;
  misplacedBrood: number;
}

const derivedCache = new WeakMap<SimState, Derived>();
const occCache = new WeakMap<SimState, Map<number, Uint8Array>>();
const antIndex = new WeakMap<SimState, Map<number, Ant>>();

export function invalidateDerived(s: SimState): void {
  derivedCache.delete(s);
  occCache.delete(s);
  antIndex.delete(s);
}

function occ(s: SimState): Map<number, Uint8Array> {
  let m = occCache.get(s);
  if (!m) {
    m = new Map();
    occCache.set(s, m);
    for (const a of s.ants) {
      a.op = -1;
      updateOcc(s, a);
    }
  }
  return m;
}

function occArr(s: SimState, pid: number): Uint8Array | null {
  const p = s.paths[pid];
  if (!p || p.kind !== PathKind.Shaft) return null;
  const m = occ(s);
  let arr = m.get(pid);
  if (!arr || arr.length < p.xs.length) {
    const n = new Uint8Array(p.xs.length + 64);
    if (arr) n.set(arr);
    arr = n;
    m.set(pid, arr);
  }
  return arr;
}

function updateOcc(s: SimState, a: Ant): void {
  const want = a.path;
  const wi = Math.round(a.pos);
  if (a.op === want && a.oi === wi) return;
  if (a.op >= 0) {
    const arr = occCache.get(s)?.get(a.op);
    if (arr && arr[a.oi] > 0) arr[a.oi]--;
  }
  a.op = -1;
  if (a.task === Task.Dead || a.task === Task.Flying) return;
  const arr = occArr(s, want);
  if (arr && wi >= 0 && wi < arr.length) {
    arr[wi] = Math.min(255, arr[wi] + 1);
    a.op = want;
    a.oi = wi;
  }
}

export function antById(s: SimState, id: number): Ant | undefined {
  let m = antIndex.get(s);
  if (!m || m.size !== s.ants.length) {
    m = new Map();
    for (const a of s.ants) m.set(a.id, a);
    antIndex.set(s, m);
  }
  const a = m.get(id);
  if (a && s.ants.includes(a)) return a;
  antIndex.delete(s);
  return s.ants.find((x) => x.id === id);
}

export function derived(s: SimState): Derived {
  let d = derivedCache.get(s);
  if (d && s.tick - d.tick < 60) return d;
  assignRoles(s);
  const ch = chambers(s).sort((a, b) => a.ys[0] - b.ys[0]);
  const by = (r: Role) => ch.filter((p) => p.role === r).map((p) => p.id);
  const queenRoom = ch.find((p) => p.role === Role.Queen)?.id ?? (ch[0]?.id ?? -1);
  const nursery = [...by(Role.Nursery)];
  if (queenRoom >= 0) nursery.push(queenRoom);
  const all = ch.map((p) => p.id);
  const fallback = (arr: number[]) => (arr.length ? arr : queenRoom >= 0 ? [queenRoom] : []);
  const workers = countWorkers(s);
  const byTask = new Array(16).fill(0);
  let corpses = 0;
  for (const a of s.ants) {
    byTask[a.task]++;
    if (a.task === Task.Dead && a.path > 0 && a.carryRef === 0) corpses++;
  }
  let larvaeHungry = 0;
  let larvae = 0;
  let misplaced = 0;
  const nurserySet = new Set(nursery);
  for (const b of s.brood) {
    if (b.stage === Stage.Larva) {
      larvae++;
      if (b.fed < LARVA_FEEDS && b.age > 2) larvaeHungry++;
    }
    if (!b.carried && !nurserySet.has(b.path)) misplaced++;
  }
  const sum = (ids: number[]) => ids.reduce((t, id) => t + s.paths[id].seeds, 0);
  const entry = fallback(by(Role.Entry));
  const granary = fallback(by(Role.Granary));
  const winter = isWinter(s);
  const jobs = s.founded ? planDigging(s, workers, winter) : [];
  d = {
    tick: s.tick,
    entry,
    granary,
    nursery: fallback(nursery),
    rest: fallback(by(Role.Rest)),
    queenRoom,
    all,
    jobs,
    jobTotal: jobs.reduce((t, j) => t + j.w, 0),
    workers,
    byTask,
    larvaeHungry,
    larvae,
    broodCount: s.brood.length,
    seedsEntry: sum(entry.filter((id) => s.paths[id].role !== Role.Granary && s.paths[id].role !== Role.Queen)),
    seedsGranary: sum(granary),
    seedsNursery: sum(fallback(nursery)),
    corpses,
    misplacedBrood: misplaced,
  };
  derivedCache.set(s, d);
  return d;
}

export function countWorkers(s: SimState): number {
  let n = 0;
  for (const a of s.ants) if ((a.caste === Caste.Minor || a.caste === Caste.Major) && a.task !== Task.Dead) n++;
  return n;
}

export function totalSeedsStored(s: SimState): number {
  let n = 0;
  for (const p of s.paths) n += p.seeds;
  return n;
}

// ---------------------------------------------------------------------------
// Creating a colony
// ---------------------------------------------------------------------------

function baseState(seed: number): SimState {
  const s: SimState = {
    version: STATE_VERSION,
    seed,
    rng: makeRng(seed),
    tick: Math.floor(TICKS_PER_DAY * 0.3), // start at about 7 in the morning
    startDoy: FOUNDING_DOY,
    startYear: 1,
    world: makeWorld(seed),
    paths: [makeSurfacePath()],
    ants: [],
    brood: [],
    nextId: 1,
    entranceX: 0,
    series: [],
    seeds: new Map(),
    pher: new Map(),
    pherT: new Map(),
    midden: [],
    queenId: 0,
    founded: false,
    foundingLeft: FOUNDING_EGGS,
    queenReserves: 45,
    eggDebt: 0,
    history: [],
    events: [],
    flags: {},
    totals: { born: 0, died: 0, seedsGathered: 0, flights: 0 },
    rainToday: false,
    rainYesterday: false,
  };
  return s;
}

export function makeAnt(s: SimState, caste: Caste, path: number, pos: number, ageDays = 0): Ant {
  const r = s.rng;
  let life = Math.max(60, randNormal(r, WORKER_LIFE_MEAN, WORKER_LIFE_SD));
  if (caste === Caste.Male) life = MALE_LIFE;
  if (caste === Caste.Gyne) life = 200;
  if (caste === Caste.Queen) life = 1e9;
  const a: Ant = {
    id: s.nextId++,
    caste,
    born: s.tick - Math.round(ageDays * TICKS_PER_DAY),
    life,
    nanitic: false,
    path,
    pos,
    tp: path,
    ti: pos,
    task: Task.Idle,
    phase: 0,
    timer: 0,
    carry: Carry.None,
    carryRef: 0,
    lane: randInt(r, -2, 2),
    facing: chance(r, 0.5) ? 1 : -1,
    wait: 0,
    job: -1,
    lastTask: Task.Idle,
    speed: WALK_SPEED * randRange(r, 0.85, 1.15) * (caste === Caste.Queen ? 0.6 : caste === Caste.Major ? 0.9 : 1),
    bias: randNormal(r, 0, 12),
    memX: 0,
    dir: 1,
    trail: 0,
    diedAt: 0,
    fx: 0,
    fy: 0,
    op: -1,
    oi: 0,
  };
  s.ants.push(a);
  return a;
}

/** A brand-new colony: one young queen lands after her mating flight. */
export function newColony(seed: number): SimState {
  const s = baseState(seed);
  s.entranceX = 0;
  const q = makeAnt(s, Caste.Queen, 0, -420);
  q.task = Task.Found;
  q.phase = 0;
  q.fx = -420;
  q.fy = -260;
  q.path = -1;
  s.queenId = q.id;
  scatterInitialSeeds(s, 260);
  log(s, 'A young queen landed after her mating flight. She will start a new colony!', 'milestone');
  return s;
}

/** A grown colony (about 3 years old) for classes that want to see a big nest right away. */
export function bigColony(seed: number, workers = 1400): SimState {
  const s = baseState(seed);
  s.startDoy = 100; // April
  s.startYear = 4;
  s.founded = true;
  s.foundingLeft = 0;
  for (const f of ['firstWorkers', 'firstForager', 'firstEgg', 'secondRoom', 'firstMajor', 'w10', 'w50', 'w100', 'w250', 'w500', 'w1000']) s.flags[f] = true;
  const shaft = createShaft(s, 0, s.entranceX, s.entranceX, 0, s.entranceX + randInt(s.rng, -8, 8), 0);
  s.series.push(shaft.id);
  // Dig the nest a colony of this size would have, all at once.
  let guard = 0;
  for (;;) {
    if (guard++ > 20000) break;
    const jobs = planDigging(s, workers, false);
    if (!jobs.length) break;
    for (const j of jobs) {
      const p = s.paths[j.path];
      for (let k = 0; k < 8; k++) if (digStep(s, p) < 0) break;
    }
  }
  // Excavated sand forms a low mound around the entrance.
  for (let i = 0; i < 2600; i++) {
    const side = chance(s.rng, 0.5) ? 1 : -1;
    dropSand(s.world, s.entranceX + side * randInt(s.rng, 18, 260), s.entranceX, 9);
  }
  assignRoles(s);
  const d = derived(s);
  const qroom = s.paths[d.queenRoom];
  const q = makeAnt(s, Caste.Queen, qroom.id, qroom.dug / 2, 3 * 365 + 10);
  q.task = Task.Queen;
  s.queenId = q.id;
  for (let i = 0; i < workers; i++) {
    const age = randRange(s.rng, 0, 230);
    const caste = chance(s.rng, 0.06) ? Caste.Major : Caste.Minor;
    const a = makeAnt(s, caste, 0, 0, age);
    const zone = restZone(s, a);
    const room = s.paths[pick(s.rng, zone)];
    a.path = room.id;
    a.pos = randRange(s.rng, 1, room.dug - 2);
    a.tp = a.path;
    a.ti = a.pos;
    a.timer = randInt(s.rng, 0, 600);
    a.task = Task.Rest;
  }
  for (const id of d.granary) s.paths[id].seeds += Math.round(2200 / d.granary.length);
  for (const id of d.nursery) s.paths[id].seeds += 12;
  const nurseries = d.nursery;
  const addBrood = (stage: Stage, n: number) => {
    for (let i = 0; i < n; i++) {
      const room = s.paths[pick(s.rng, nurseries)];
      s.brood.push({
        id: s.nextId++, stage, age: randRange(s.rng, 0, 10), path: room.id,
        s: randRange(s.rng, 1, room.dug - 2), fed: stage === Stage.Larva ? randInt(s.rng, 0, 2) : 0,
        carried: 0, nanitic: false, caste: Caste.Minor,
      });
    }
  };
  addBrood(Stage.Egg, 90);
  addBrood(Stage.Larva, 140);
  addBrood(Stage.Pupa, 80);
  scatterInitialSeeds(s, 320);
  invalidateDerived(s);
  log(s, `You are visiting a 3-year-old colony with about ${workers.toLocaleString()} workers.`, 'milestone');
  return s;
}

// ---------------------------------------------------------------------------
// Events log
// ---------------------------------------------------------------------------

export function log(s: SimState, text: string, kind: 'milestone' | 'info' | 'warn' = 'info'): void {
  s.events.push({ day: dayOf(s), text, kind });
  if (s.events.length > 300) s.events.splice(0, s.events.length - 300);
}

function once(s: SimState, flag: string, text: string): void {
  if (s.flags[flag]) return;
  s.flags[flag] = true;
  log(s, text, 'milestone');
}

// ---------------------------------------------------------------------------
// Surface: plants, seeds and trails
// ---------------------------------------------------------------------------

/** Plant (if any) living in surface chunk column cx. Plants are part of the landscape, not saved. */
export function plantAt(s: SimState, cx: number): { x: number; kind: number } | null {
  const h = hash2(cx, 991, s.seed);
  if (h > 0.75) return null;
  const x = cx * CHUNK + Math.floor(hash2(cx, 77, s.seed) * CHUNK);
  if (Math.abs(x - s.entranceX) < 170) return null; // the nest disc is kept clear
  return { x, kind: Math.floor(hash2(cx, 5, s.seed) * 4) };
}

function addSeed(s: SimState, x: number): void {
  const cx = Math.floor(x / CHUNK);
  let arr = s.seeds.get(cx);
  if (!arr) s.seeds.set(cx, (arr = []));
  if (arr.length >= 30) return;
  arr.push(x);
}

function scatterInitialSeeds(s: SimState, n: number): void {
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(randRange(s.rng, -FORAGE_RANGE, FORAGE_RANGE) / CHUNK);
    const p = plantAt(s, cx);
    if (p) addSeed(s, p.x + randInt(s.rng, -25, 25));
  }
}

export function surfaceSeedCount(s: SimState): number {
  let n = 0;
  for (const arr of s.seeds.values()) n += arr.length;
  return n;
}

function forageRange(s: SimState): number {
  return Math.min(FORAGE_RANGE * 3, 1600 + 600 * Math.sqrt(derived(s).workers / 100));
}

function seedRain(s: SimState): void {
  // Each plant makes a few seeds a day in the growing season.
  const doy = dayOfYear(s);
  const growing = doy > 90 && doy < 320 ? 1 : 0.12;
  const range = forageRange(s) + 400;
  const plants = (2 * range) / CHUNK * 0.75;
  const perTick = (plants * 9 * growing) / TICKS_PER_DAY;
  if (rand(s.rng) < perTick % 1 || perTick >= 1) {
    const n = Math.max(1, Math.floor(perTick));
    for (let i = 0; i < n; i++) {
      const cx = Math.floor((s.entranceX + randRange(s.rng, -range, range)) / CHUNK);
      const p = plantAt(s, cx);
      if (p) addSeed(s, p.x + randInt(s.rng, -30, 30));
    }
  }
}

function findSeedNear(s: SimState, x: number, r: number): number | null {
  const c0 = Math.floor((x - r) / CHUNK);
  const c1 = Math.floor((x + r) / CHUNK);
  let best: number | null = null;
  let bd = r + 1;
  for (let c = c0; c <= c1; c++) {
    const arr = s.seeds.get(c);
    if (!arr) continue;
    for (const sx of arr) {
      const d = Math.abs(sx - x);
      if (d < bd) { bd = d; best = sx; }
    }
  }
  return best;
}

function takeSeed(s: SimState, x: number): boolean {
  const cx = Math.floor(x / CHUNK);
  const arr = s.seeds.get(cx);
  if (!arr) return false;
  const i = arr.indexOf(x);
  if (i < 0) return false;
  arr.splice(i, 1);
  return true;
}

function seedsWithin(s: SimState, x: number, r: number): number {
  let n = 0;
  const c0 = Math.floor((x - r) / CHUNK);
  const c1 = Math.floor((x + r) / CHUNK);
  for (let c = c0; c <= c1; c++) {
    const arr = s.seeds.get(c);
    if (arr) for (const sx of arr) if (Math.abs(sx - x) <= r) n++;
  }
  return n;
}

export function pheromone(s: SimState, x: number): number {
  const xi = Math.round(x);
  const cx = Math.floor(xi / CHUNK);
  const v = s.pher.get(cx);
  if (!v) return 0;
  const t = s.pherT.get(cx)!;
  const i = xi - cx * CHUNK;
  return v[i] * Math.exp(-(s.tick - t[i]) / PHEROMONE_TAU);
}

function layPheromone(s: SimState, x: number, amt: number): void {
  const xi = Math.round(x);
  const cx = Math.floor(xi / CHUNK);
  let v = s.pher.get(cx);
  let t = s.pherT.get(cx);
  if (!v || !t) {
    v = new Float32Array(CHUNK);
    t = new Float32Array(CHUNK).fill(s.tick);
    s.pher.set(cx, v);
    s.pherT.set(cx, t);
  }
  const i = xi - cx * CHUNK;
  v[i] = Math.min(20, v[i] * Math.exp(-(s.tick - t[i]) / PHEROMONE_TAU) + amt);
  t[i] = s.tick;
}

// ---------------------------------------------------------------------------
// Moving through the tunnel network
// ---------------------------------------------------------------------------

function isAncestor(s: SimState, anc: number, id: number): boolean {
  let p = s.paths[id];
  while (p && p.parent >= 0) {
    if (p.parent === anc) return true;
    p = s.paths[p.parent];
  }
  return false;
}

function childToward(s: SimState, from: number, target: number): Path {
  let p = s.paths[target];
  while (p.parent !== from) p = s.paths[p.parent];
  return p;
}

function maxPos(p: Path): number {
  return p.kind === PathKind.Surface ? Infinity : Math.max(0, p.dug - 1);
}

function goTo(a: Ant, path: number, idx: number): void {
  a.tp = path;
  a.ti = idx;
  a.wait = 0;
}

/** Walk one step toward (a.tp, a.ti). Returns true on arrival. */
function step(s: SimState, a: Ant): boolean {
  if (a.path === a.tp && a.pos === a.ti) return true;
  const here = s.paths[a.path];
  let wp: number;
  let next: number | null = null; // path to switch to at waypoint
  if (a.path === a.tp) {
    wp = Math.min(a.ti, maxPos(here));
  } else if (isAncestor(s, a.path, a.tp)) {
    const c = childToward(s, a.path, a.tp);
    wp = c.parentIdx;
    next = c.id;
  } else {
    wp = 0;
    next = here.parent;
  }
  const d = wp - a.pos;
  let sp = a.speed * (a.carry ? 0.85 : 1);
  // Out on open ground ants run much faster than inside narrow tunnels.
  if (here.kind === PathKind.Surface) sp *= 2.2;
  if (here.kind === PathKind.Chamber) sp *= 0.8;
  // Traffic: in narrow shafts, crowding slows ants down. They antennate,
  // squeeze past and climb over each other rather than locking up.
  if (here.kind === PathKind.Shaft && Math.abs(d) > 1) {
    const arr = occArr(s, a.path);
    if (arr) {
      const dir = Math.sign(d);
      let ahead = 0;
      for (let k = 1; k <= 5; k++) {
        const i = Math.round(a.pos) + dir * k;
        if (i >= 0 && i < arr.length) ahead += arr[i];
      }
      // The top of the shaft is wider (up to 2 cm) [T04], so it carries more traffic.
      if (a.pos < 150) ahead *= 0.5;
      if (ahead > 2) sp *= Math.max(0.35, 1 / (1 + 0.12 * (ahead - 2)));
      a.wait = ahead;
    }
  }
  if (Math.abs(d) <= sp) {
    a.pos = wp;
    if (next === null) {
      a.ti = a.pos;
      updateOcc(s, a);
      return true;
    }
    if (next === here.parent) {
      a.pos = here.parentIdx;
      a.path = next;
    } else {
      a.path = next;
      a.pos = 0;
    }
    updateOcc(s, a);
    return false;
  }
  a.pos += Math.sign(d) * sp;
  if (here.kind !== PathKind.Shaft) a.facing = Math.sign(d) * (here.kind === PathKind.Chamber ? here.side || 1 : 1);
  else a.facing = Math.sign(d);
  updateOcc(s, a);
  return false;
}

function randomSpot(s: SimState, pid: number): number {
  const p = s.paths[pid];
  return randRange(s.rng, Math.min(2, p.dug - 1), Math.max(1, p.dug - 2));
}

// ---------------------------------------------------------------------------
// Choosing jobs
// ---------------------------------------------------------------------------

export function ageDays(s: SimState, a: Ant): number {
  return (s.tick - a.born) / TICKS_PER_DAY;
}

function bell(x: number, mid: number, width: number): number {
  const t = (x - mid) / width;
  return Math.max(0, 1 - t * t);
}

/** Young workers stay deep with the brood; old ones live near the top [T04]. */
function restZone(s: SimState, a: Ant): number[] {
  const d = derived(s);
  const ae = ageDays(s, a) + a.bias;
  if (a.caste === Caste.Male || a.caste === Caste.Gyne) return d.rest.length ? d.rest : d.entry;
  if (ageDays(s, a) < 4) return d.nursery;
  // Each ant has a preferred depth that rises as she gets older.
  let f = 1 - Math.min(1, Math.max(0, (ae - 10) / 150));
  if (isWinter(s)) f = Math.max(f, 0.45); // everyone moves down in winter
  f = Math.min(1, Math.max(0, f + (rand(s.rng) - 0.5) * 0.3));
  const all = d.all;
  if (!all.length) return [];
  const idx = Math.round(f * (all.length - 1));
  const lo = Math.max(0, idx - 2);
  return all.slice(lo, Math.min(all.length, idx + 3));
}

function antDepth(s: SimState, a: Ant): number {
  const p = s.paths[a.path];
  if (!p || p.kind === PathKind.Surface) return 0;
  const i = Math.max(0, Math.min(p.ys.length - 1, Math.round(a.pos)));
  return p.ys[i] ?? 0;
}

const depthCache = new WeakMap<SimState, { t: number; d: number }>();
function nestDepthCached(s: SimState): number {
  let c = depthCache.get(s);
  if (!c || s.tick - c.t > 120) {
    c = { t: s.tick, d: nestDepth(s) };
    depthCache.set(s, c);
  }
  return c.d;
}

function canForage(s: SimState): boolean {
  return s.founded && isDaylight(s) && !isRainingNow(s) && timeOfDay(s) < 0.74;
}

function chooseTask(s: SimState, a: Ant): void {
  const d = derived(s);
  if (!d.all.length) {
    a.task = Task.Rest;
    a.timer = 200;
    return;
  }
  const age = ageDays(s, a);
  const ae = age + a.bias;
  const major = a.caste === Caste.Major;
  const winter = isWinter(s);
  const callow = age < 3;

  const nurses = d.byTask[Task.Nurse];
  const storers = d.byTask[Task.Store];
  const feeders = d.byTask[Task.Feed];
  const diggers = d.byTask[Task.Dig];
  const foragers = d.byTask[Task.Forage];
  const undertakers = d.byTask[Task.Undertake];

  const aff = {
    nurse: ae < 50 ? 1 : Math.max(0, 1 - (ae - 50) / 40),
    store: bell(ae, 70, 45) * (major ? 2.5 : 1),
    feed: bell(ae, 55, 45) * (major ? 2 : 1),
    // Older workers dig far more than young ones (82% vs 19%) [T04].
    dig: (ae < 20 ? 0.15 : Math.min(1, 0.3 + (ae - 20) / 60)) * (major ? 0.5 : 1),
    forage: (ae < 55 ? 0.03 : Math.min(1, (ae - 55) / 45)) * (major ? 0.15 : 1),
    undertake: bell(ae, 60, 50),
  };
  // In small young colonies there is no one else, so even young workers do every job.
  const small = Math.max(0, 1 - d.workers / 150);
  for (const k of Object.keys(aff) as (keyof typeof aff)[]) aff[k] = aff[k] * (1 - small) + 0.7 * small;
  const foodNeed = Math.max(0, 1 - d.seedsGranary / Math.max(60, d.workers * 1.5));
  const dem = {
    nurse: d.broodCount ? Math.min(2, (d.larvaeHungry * 1.5 + d.broodCount * 0.3 + d.misplacedBrood * 2) / (nurses * 5 + 1)) : 0,
    store: Math.min(2, d.seedsEntry / (storers * 4 + 1)),
    feed: d.seedsGranary > 0 ? Math.min(2, Math.max(0, d.larvaeHungry * 0.8 + 4 - d.seedsNursery) / (feeders * 3 + 1)) : 0,
    dig: d.jobTotal > 0 ? Math.min(1.2, (d.jobs.length * 3) / (diggers + 1)) : 0,
    forage: canForage(s) && !winter ? (0.45 + foodNeed) * Math.min(1, (d.workers * (0.12 + 0.15 * foodNeed)) / (foragers + 1)) : 0,
    undertake: d.corpses ? Math.min(2, (d.corpses * 2) / (undertakers + 1)) : 0,
  };
  // "Foraging for work": ants mostly pick up jobs found where they already are.
  // Old ants live near the top, so they become the foragers [T04].
  const y = antDepth(s, a);
  const df = y / Math.max(250, nestDepthCached(s));
  const nearTop = Math.min(1, Math.max(0.06, 1.35 - 3 * df));
  const inNursery = d.nursery.includes(a.path) ? 1 : 0.35;
  const tasks: [Task, number][] = [
    [Task.Nurse, aff.nurse * dem.nurse * inNursery],
    [Task.Store, aff.store * dem.store],
    [Task.Feed, aff.feed * dem.feed],
    [Task.Dig, aff.dig * dem.dig * (callow ? 0 : 1)],
    [Task.Forage, aff.forage * dem.forage * nearTop * (callow ? 0 : 1)],
    [Task.Undertake, aff.undertake * dem.undertake * (callow ? 0 : 1)],
  ];
  let best = Task.Rest;
  let bs = 0.28;
  for (const [t, sc] of tasks) {
    const v = sc * (0.6 + rand(s.rng) * 0.8) * (a.lastTask === t ? 1.4 : 1);
    if (v > bs) { bs = v; best = t; }
  }
  a.task = best;
  a.phase = 0;
  a.timer = 0;
  if (best === Task.Rest) {
    // Real colonies have many inactive workers at any moment.
    const zone = restZone(s, a);
    const room = pick(s.rng, zone.length ? zone : d.all);
    goTo(a, room, randomSpot(s, room));
    a.timer = randInt(s.rng, 300, 1400);
  } else {
    a.lastTask = best;
  }
}

// ---------------------------------------------------------------------------
// Ant behaviour
// ---------------------------------------------------------------------------

function brood(s: SimState, id: number): Brood | undefined {
  return s.brood.find((b) => b.id === id);
}

function dropCarried(s: SimState, a: Ant): void {
  if (a.carry === Carry.Seed && a.path > 0 && s.paths[a.path].kind === PathKind.Chamber) {
    s.paths[a.path].seeds++;
  } else if (a.carry === Carry.Seed && a.path === 0) {
    addSeed(s, Math.round(a.pos));
  } else if (a.carry === Carry.Egg || a.carry === Carry.Larva || a.carry === Carry.Pupa) {
    const b = brood(s, a.carryRef);
    if (b) {
      b.carried = 0;
      if (a.path > 0 && s.paths[a.path].kind === PathKind.Chamber) {
        b.path = a.path;
        b.s = a.pos;
      }
    }
  }
  a.carry = Carry.None;
  a.carryRef = 0;
}

function becomeIdle(a: Ant): void {
  a.task = Task.Idle;
  a.phase = 0;
  a.timer = 0;
  a.job = -1;
}

function surfaceTarget(s: SimState, a: Ant, x: number): void {
  goTo(a, 0, x);
  void s;
}

function updateAnt(s: SimState, a: Ant): void {
  switch (a.task) {
    case Task.Dead:
      return;
    case Task.Idle:
      if (a.caste === Caste.Male || a.caste === Caste.Gyne) {
        a.task = Task.Alate;
        a.phase = 0;
        return;
      }
      chooseTask(s, a);
      return;
    case Task.Rest:
      if (step(s, a)) {
        if (a.timer-- <= 0) becomeIdle(a);
        else if (chance(s.rng, 0.004)) {
          const p = s.paths[a.path];
          if (p.kind === PathKind.Chamber) goTo(a, a.path, randomSpot(s, a.path));
        }
      }
      return;
    case Task.Nurse:
      return nurse(s, a);
    case Task.Store:
      return carrySeeds(s, a, derived(s).entry.filter((id) => s.paths[id].role === Role.Entry || s.paths[id].role === Role.Rest), derived(s).granary);
    case Task.Feed:
      return carrySeeds(s, a, derived(s).granary, derived(s).nursery);
    case Task.Dig:
      return dig(s, a);
    case Task.Forage:
      return forage(s, a);
    case Task.Undertake:
      return undertake(s, a);
    case Task.Queen:
      return queen(s, a);
    case Task.Found:
      return found(s, a);
    case Task.Alate:
      return alate(s, a);
    case Task.Flying:
      return flying(s, a);
  }
}

function nurse(s: SimState, a: Ant): void {
  const d = derived(s);
  switch (a.phase) {
    case 0: {
      // Pick something to do for the brood.
      const nset = new Set(d.nursery);
      const hungry = d.larvaeHungry > 0 && d.seedsNursery > 0;
      if (hungry && chance(s.rng, 0.7)) {
        const food = d.nursery.filter((id) => s.paths[id].seeds > 0);
        if (food.length) {
          const room = pick(s.rng, food);
          a.job = room;
          a.phase = 1;
          goTo(a, room, s.paths[room].dug - 2);
          return;
        }
      }
      // Carry brood that is in the wrong room (for example after the queen moved).
      const stray = s.brood.find((b) => !b.carried && !nset.has(b.path));
      if (stray && chance(s.rng, 0.8)) {
        stray.carried = a.id;
        a.carryRef = stray.id;
        a.phase = 3;
        goTo(a, stray.path, stray.s);
        return;
      }
      // Spread brood out from the queen's room into other nursery rooms.
      if (d.nursery.length > 1 && chance(s.rng, 0.4)) {
        const inQ = s.brood.filter((b) => !b.carried && b.path === d.queenRoom);
        if (inQ.length > 25) {
          const b = pick(s.rng, inQ);
          b.carried = a.id;
          a.carryRef = b.id;
          a.phase = 3;
          goTo(a, b.path, b.s);
          return;
        }
      }
      // Otherwise lick and tend the brood for a while.
      const room = s.brood.length ? pick(s.rng, s.brood).path : pick(s.rng, d.nursery);
      goTo(a, room, randomSpot(s, room));
      a.phase = 6;
      a.timer = randInt(s.rng, 150, 400);
      return;
    }
    case 1: // walk to the food pile
      if (step(s, a)) {
        const p = s.paths[a.job];
        if (p.seeds > 0) {
          p.seeds--;
          a.carry = Carry.Seed;
          // Feed a hungry larva, preferring ones in this room.
          let larva: Brood | undefined;
          let fallback: Brood | undefined;
          let seen = 0;
          for (const b of s.brood) {
            if (b.stage !== Stage.Larva || b.carried || b.fed >= LARVA_FEEDS || b.age <= 2) continue;
            seen++;
            if (b.path === a.job) {
              if (!larva || rand(s.rng) < 1 / seen) larva = b;
            } else if (!fallback || rand(s.rng) < 0.2) fallback = b;
          }
          larva = larva ?? fallback;
          if (larva) {
            a.carryRef = larva.id;
            a.phase = 2;
            goTo(a, larva.path, larva.s);
            return;
          }
          p.seeds++;
          a.carry = Carry.None;
        }
        becomeIdle(a);
      }
      return;
    case 2: // feed the larva
      if (step(s, a)) {
        if (a.timer++ < 40) return;
        const b = brood(s, a.carryRef);
        if (b && b.stage === Stage.Larva) b.fed++;
        else if (a.path > 0) s.paths[a.path].seeds++;
        a.carry = Carry.None;
        a.carryRef = 0;
        becomeIdle(a);
      }
      return;
    case 3: // walk to a brood item to pick it up
      if (step(s, a)) {
        const b = brood(s, a.carryRef);
        if (!b || b.carried !== a.id) { a.carryRef = 0; becomeIdle(a); return; }
        a.carry = b.stage === Stage.Egg ? Carry.Egg : b.stage === Stage.Larva ? Carry.Larva : Carry.Pupa;
        const targets = d.nursery.filter((id) => id !== b.path || !d.nursery.includes(b.path));
        const room = targets.length ? pick(s.rng, targets) : d.queenRoom;
        a.phase = 4;
        goTo(a, room, randomSpot(s, room));
      }
      return;
    case 4: // carry brood to its new room
      if (step(s, a)) {
        dropCarried(s, a);
        becomeIdle(a);
      }
      return;
    case 6:
      if (step(s, a) && a.timer-- <= 0) becomeIdle(a);
      return;
  }
}

function carrySeeds(s: SimState, a: Ant, from: number[], to: number[]): void {
  switch (a.phase) {
    case 0: {
      const src = from.filter((id) => s.paths[id].seeds > 0 && !to.includes(id));
      if (!src.length || !to.length) { becomeIdle(a); return; }
      const room = pick(s.rng, src);
      a.job = room;
      a.phase = 1;
      goTo(a, room, s.paths[room].dug - 2);
      return;
    }
    case 1:
      if (step(s, a)) {
        const p = s.paths[a.job];
        if (p.seeds <= 0) { becomeIdle(a); return; }
        p.seeds--;
        a.carry = Carry.Seed;
        // Fill the emptiest destination room.
        let best = to[0];
        for (const id of to) if (s.paths[id].seeds < s.paths[best].seeds) best = id;
        if (chance(s.rng, 0.35)) best = pick(s.rng, to);
        a.phase = 2;
        goTo(a, best, s.paths[best].dug - 2 - rand(s.rng) * Math.min(20, s.paths[best].dug / 3));
      }
      return;
    case 2:
      if (step(s, a)) {
        dropCarried(s, a);
        becomeIdle(a);
      }
      return;
  }
}

function dig(s: SimState, a: Ant): void {
  const d = derived(s);
  switch (a.phase) {
    case 0: {
      if (!d.jobs.length) { becomeIdle(a); return; }
      let r = rand(s.rng) * d.jobTotal;
      let job = d.jobs[0];
      for (const j of d.jobs) { r -= j.w; if (r <= 0) { job = j; break; } }
      a.job = job.path;
      const p = s.paths[job.path];
      a.phase = 1;
      if (p.dug === 0) goTo(a, p.parent, p.parentIdx);
      else goTo(a, p.id, p.dug - 1);
      return;
    }
    case 1: {
      const p = s.paths[a.job];
      // The face may have moved on while we walked.
      if (p.dug > 0 && a.tp !== p.id) goTo(a, p.id, p.dug - 1);
      else if (p.dug > 0) a.ti = p.dug - 1;
      if (!step(s, a)) return;
      // Too many diggers at one face jam the tunnel; most ants back off [A18].
      let atFace = 0;
      for (const o of s.ants) if (o.task === Task.Dig && o.phase === 2 && o.job === a.job) atFace++;
      if (atFace >= FACE_CLOG && chance(s.rng, REVERSAL_P)) {
        a.task = Task.Rest;
        a.timer = randInt(s.rng, 200, 600);
        a.lastTask = Task.Rest;
        return;
      }
      a.phase = 2;
      a.timer = randInt(s.rng, 40, 70);
      return;
    }
    case 2:
      if (a.timer-- > 0) return;
      {
        const p = s.paths[a.job];
        const n = digStep(s, p);
        if (n < 0) { becomeIdle(a); return; }
        if (p.kind === PathKind.Chamber && p.dug >= 6 && !s.flags['room' + p.id] && !isLobe(s, p)) {
          s.flags['room' + p.id] = true;
          const c = rooms(s).length;
          if (c === 2) once(s, 'secondRoom', 'The workers dug a second room. The nest is growing!');
          else if (c % 10 === 0) log(s, `The nest now has ${c} rooms.`, 'info');
        }
        a.carry = Carry.Soil;
        a.phase = 3;
        // Sand is spread over a low disc around the entrance [UF].
        const side = chance(s.rng, 0.5) ? 1 : -1;
        surfaceTarget(s, a, s.entranceX + side * randInt(s.rng, 14, 70 + Math.min(260, s.ants.length / 4)));
      }
      return;
    case 3:
      if (step(s, a)) {
        // Only part of the sand stays in this slice of the world; the rest spreads around in 3D.
        if (chance(s.rng, 0.55)) dropSand(s.world, Math.round(a.pos), s.entranceX, 7);
        a.carry = Carry.None;
        becomeIdle(a);
      }
      return;
  }
}

function forage(s: SimState, a: Ant): void {
  const range = forageRange(s);
  switch (a.phase) {
    case 0: // walk out of the nest
      surfaceTarget(s, a, s.entranceX + randRange(s.rng, -3, 3));
      a.phase = 1;
      return;
    case 1:
      if (!step(s, a)) return;
      once(s, 'firstForager', 'A worker went outside to look for seeds for the first time.');
      {
        // Follow a trail if there is one, or go back to where food was found before.
        const left = pheromone(s, s.entranceX - 30) + pheromone(s, s.entranceX - 90);
        const right = pheromone(s, s.entranceX + 30) + pheromone(s, s.entranceX + 90);
        a.trail = 0;
        if (left + right > 0.4 && chance(s.rng, 0.85)) {
          a.dir = rand(s.rng) * (left + right) < left ? -1 : 1;
          a.trail = 1;
        } else if (a.memX !== 0 && chance(s.rng, 0.7)) {
          a.dir = Math.sign(a.memX - s.entranceX) || 1;
        } else {
          a.dir = chance(s.rng, 0.5) ? 1 : -1;
        }
        a.phase = 2;
        a.timer = randInt(s.rng, 2000, 3200);
        // Harvester ants head straight out along a route before searching around.
        a.job = a.trail ? range : a.memX !== 0 ? Math.abs(a.memX - s.entranceX) : randRange(s.rng, 120, range);
      }
      return;
    case 2: { // search
      if (!canForage(s) || a.timer-- <= 0) {
        a.phase = 4;
        surfaceTarget(s, a, s.entranceX);
        return;
      }
      const x = a.pos;
      if (a.trail && pheromone(s, x + a.dir * 15) < 0.15) {
        // End of the trail: search here.
        a.trail = 0;
        a.job = Math.abs(x - s.entranceX);
      }
      if (!a.trail && a.memX !== 0 && Math.abs(x - a.memX) < 40) a.memX = 0;
      const out = Math.abs(x - s.entranceX);
      const searching = !a.trail && out >= a.job - 1;
      if (searching && chance(s.rng, 0.012)) a.dir = -a.dir;
      if (searching && out < a.job - 160) a.dir = Math.sign(x - s.entranceX) || 1;
      if (Math.abs(x + a.dir - s.entranceX) > range) a.dir = Math.sign(s.entranceX - x);
      a.pos += a.dir * a.speed * 2.2;
      a.facing = a.dir;
      if ((s.tick + a.id) % 4 === 0) {
        const sx = findSeedNear(s, x, SEED_SENSE);
        if (sx !== null && takeSeed(s, sx)) {
          // Claim it so two ants do not race for the same seed.
          a.phase = 3;
          a.job = sx;
          a.timer = 25;
          goTo(a, 0, sx);
        }
      }
      return;
    }
    case 3: // pick up the seed
      if (!step(s, a)) return;
      if (a.timer-- > 0) return;
      {
        a.carry = Carry.Seed;
        s.totals.seedsGathered++;
        // Mass recruitment: mark the way home if more seeds are left here [AW].
        a.trail = seedsWithin(s, a.pos, 60) >= 2 ? 1 : 0;
        a.memX = a.trail ? a.pos : a.memX;
        a.phase = 4;
        surfaceTarget(s, a, s.entranceX);
      }
      return;
    case 4: // walk home
      if (a.trail && a.carry === Carry.Seed && a.path === 0) layPheromone(s, a.pos, 1.2);
      if (!step(s, a)) return;
      {
        // Seeds are dropped just inside the top room; storers carry them deeper.
        const d = derived(s);
        const room = d.entry[0] ?? d.queenRoom;
        a.phase = a.carry === Carry.Seed ? 5 : 6;
        goTo(a, room, Math.min(s.paths[room].dug - 1, randRange(s.rng, 2, 14)));
        a.timer = randInt(s.rng, 20, 90);
      }
      return;
    case 5:
      if (!step(s, a)) return;
      dropCarried(s, a);
      a.phase = 6;
      return;
    case 6:
      if (!step(s, a) || a.timer-- > 0) return;
      // Successful foragers head straight back out while it is still daytime.
      if (canForage(s) && a.memX !== 0 && chance(s.rng, 0.8)) a.phase = 0;
      else becomeIdle(a);
      return;
  }
}

function undertake(s: SimState, a: Ant): void {
  switch (a.phase) {
    case 0: {
      const corpse = s.ants.find((o) => o.task === Task.Dead && o.path > 0 && o.carryRef === 0);
      if (!corpse) { becomeIdle(a); return; }
      corpse.carryRef = a.id; // claimed
      a.job = corpse.id;
      a.phase = 1;
      goTo(a, corpse.path, corpse.pos);
      return;
    }
    case 1:
      if (!step(s, a)) return;
      {
        const c = antById(s, a.job);
        if (!c || c.task !== Task.Dead) { becomeIdle(a); return; }
        removeAnt(s, c);
        a.carry = Carry.Corpse;
        a.phase = 2;
        // Refuse goes to a midden at the edge of the nest disc [UF].
        const side = s.entranceX % 2 === 0 ? 1 : -1;
        surfaceTarget(s, a, s.entranceX + side * randInt(s.rng, 150, 200));
      }
      return;
    case 2:
      if (!step(s, a)) return;
      s.midden.push(Math.round(a.pos));
      if (s.midden.length > 120) s.midden.shift();
      a.carry = Carry.None;
      becomeIdle(a);
      return;
  }
}

function queen(s: SimState, a: Ant): void {
  const d = derived(s);
  if (d.queenRoom >= 0 && a.tp !== d.queenRoom) {
    goTo(a, d.queenRoom, randomSpot(s, d.queenRoom));
  }
  if (step(s, a) && chance(s.rng, 0.002)) goTo(a, a.path, randomSpot(s, a.path));
  // Egg laying
  if (a.path === d.queenRoom && a.path > 0) {
    s.eggDebt += eggRate(s) / TICKS_PER_DAY;
    while (s.eggDebt >= 1) {
      s.eggDebt -= 1;
      layEgg(s, a);
    }
  }
}

function eggRate(s: SimState): number {
  const d = derived(s);
  if (!s.founded) return 0;
  if (d.workers === 0) {
    return s.foundingLeft > 0 ? 3 : 0;
  }
  const doy = dayOfYear(s);
  if (isWinter(s)) return 0;
  // Laying ramps up in spring and slows in late fall.
  // Brood rearing tapers off through fall; colonies go into winter with few brood [T04].
  const seasonF = doy < 90 ? 0.5 : doy > 300 ? 0.15 : doy > 240 ? 1 - 0.85 * (doy - 240) / 60 : 1;
  const food = d.seedsGranary + d.seedsNursery;
  // Brood production follows the seed supply: every larva eats seeds, and the
  // colony must keep enough in the pantry to get the workers through winter.
  const foodF = Math.min(1, food / Math.max(20, d.workers * 1.2 + d.broodCount * 2));
  const fallF = doy > 220 ? foodF : 1;
  return Math.min(QUEEN_MAX_EGGS_PER_DAY, 1.5 + d.workers * 0.012) * seasonF * (0.15 + 0.85 * foodF) * fallF;
}

function layEgg(s: SimState, q: Ant): void {
  const d = derived(s);
  if (d.workers === 0) {
    if (s.foundingLeft <= 0) return;
    s.foundingLeft--;
  }
  s.brood.push({
    id: s.nextId++, stage: Stage.Egg, age: 0, path: q.path, s: q.pos + randRange(s.rng, -6, 6),
    fed: 0, carried: 0, nanitic: d.workers === 0, caste: Caste.Minor,
  });
  once(s, 'firstEgg', 'The queen laid her first eggs!');
}

function found(s: SimState, a: Ant): void {
  switch (a.phase) {
    case 0: // gliding down to land
      a.fy += 1.2;
      a.fx += 0.4;
      if (a.fy >= groundY(s.world, Math.round(a.fx)) - 1) {
        a.path = 0;
        a.pos = Math.round(a.fx);
        a.phase = 1;
        a.timer = 160;
        goTo(a, 0, a.pos);
      }
      return;
    case 1: // break off her wings
      if (a.timer-- > 0) return;
      once(s, 'wingsOff', 'The queen broke off her wings. She will never fly again.');
      a.phase = 2;
      goTo(a, 0, s.entranceX);
      return;
    case 2:
      if (!step(s, a)) return;
      {
        const shaft = createShaft(s, 0, s.entranceX, s.entranceX, 0, s.entranceX + randInt(s.rng, -10, 10), 0);
        s.series.push(shaft.id);
        a.job = shaft.id;
        a.phase = 3;
        a.timer = 50;
        once(s, 'digStart', 'The queen started digging a tunnel into the sand.');
      }
      return;
    case 3: { // dig the founding tunnel herself
      const shaft = s.paths[a.job];
      if (shaft.dug > 0 && (a.path !== shaft.id || Math.abs(a.pos - (shaft.dug - 1)) > 0.5)) {
        goTo(a, shaft.id, shaft.dug - 1);
        step(s, a);
        return;
      }
      if (a.timer-- > 0) return;
      a.timer = 30;
      digStep(s, shaft);
      digStep(s, shaft);
      digStep(s, shaft);
      for (let k = 0; k < 2; k++) dropSand(s.world, s.entranceX + (chance(s.rng, 0.5) ? 1 : -1) * randInt(s.rng, 8, 30), s.entranceX, 5);
      if (shaft.ys[shaft.dug - 1] >= 95 && shaft.sites.length) {
        const site = shaft.sites.findIndex((st) => st.idx < shaft.dug - 1);
        const room = createChamber(s, shaft, site >= 0 ? site : 0);
        if (room) {
          a.job = room.id;
          a.phase = 4;
        }
      }
      return;
    }
    case 4: { // dig the first little room
      const room = s.paths[a.job];
      const face = Math.max(0, room.dug - 1);
      if (room.dug === 0) goTo(a, room.parent, room.parentIdx);
      else goTo(a, room.id, face);
      if (!step(s, a)) return;
      if (a.timer-- > 0) return;
      a.timer = 30;
      digStep(s, room);
      digStep(s, room);
      if (room.dug >= 30) {
        s.founded = true;
        invalidateDerived(s);
        a.task = Task.Queen;
        a.phase = 0;
        log(s, 'The queen sealed herself into her first room. She lives on her stored body fat until her first daughters grow up.', 'milestone');
      }
      return;
    }
  }
}

function alate(s: SimState, a: Ant): void {
  // Winged males and young queens wait in the upper rooms until flight day.
  switch (a.phase) {
    case 0: {
      const d = derived(s);
      const zone = d.rest.length ? d.rest : d.entry;
      const room = pick(s.rng, zone.length ? zone : d.all);
      goTo(a, room, randomSpot(s, room));
      a.phase = 1;
      return;
    }
    case 1:
      if (step(s, a) && chance(s.rng, 0.003)) goTo(a, a.path, randomSpot(s, a.path));
      return;
  }
}

function flying(s: SimState, a: Ant): void {
  switch (a.phase) {
    case 0:
      goTo(a, 0, s.entranceX + randInt(s.rng, -40, 40));
      a.phase = 1;
      return;
    case 1:
      if (!step(s, a)) return;
      a.phase = 2;
      a.timer = randInt(s.rng, 20, 200);
      return;
    case 2:
      if (a.timer-- > 0) return;
      a.phase = 3;
      a.fx = a.pos;
      a.fy = groundY(s.world, Math.round(a.pos)) - 2;
      a.path = -1;
      updateOcc(s, a);
      return;
    case 3:
      a.fy -= 1.6;
      a.fx += Math.sin((s.tick + a.id * 13) * 0.05) * 1.2 + (a.id % 2 ? 0.5 : -0.5);
      if (a.fy < -1400) removeAnt(s, a);
      return;
  }
}

function removeAnt(s: SimState, a: Ant): void {
  if (a.op >= 0) {
    const arr = occCache.get(s)?.get(a.op);
    if (arr && arr[a.oi] > 0) arr[a.oi]--;
    a.op = -1;
  }
  const i = s.ants.indexOf(a);
  if (i >= 0) s.ants.splice(i, 1);
  if (a.carry) dropCarried(s, a);
  antIndex.delete(s);
}

function killAnt(s: SimState, a: Ant): void {
  s.totals.died++;
  if (a.carry) dropCarried(s, a);
  if (a.path <= 0) {
    removeAnt(s, a);
    return;
  }
  a.task = Task.Dead;
  a.diedAt = s.tick;
  a.carryRef = 0;
  if (a.op >= 0) {
    const arr = occCache.get(s)?.get(a.op);
    if (arr && arr[a.oi] > 0) arr[a.oi]--;
    a.op = -1;
  }
}

// ---------------------------------------------------------------------------
// Daily bookkeeping: growing up, food, weather, mating flights
// ---------------------------------------------------------------------------

function newDay(s: SimState): void {
  const day = dayOf(s);
  s.rainYesterday = s.rainToday;
  const doy = dayOfYear(s);
  const wet = doy > 150 && doy < 270 ? 0.42 : 0.16; // Florida summer storms
  s.rainToday = chance(s.rng, wet);
  const winter = isWinter(s);
  const d = derived(s);
  const devSpeed = winter ? 0.25 : 1;

  // Brood development
  const hatch: Brood[] = [];
  for (let i = s.brood.length - 1; i >= 0; i--) {
    const b = s.brood[i];
    b.age += devSpeed;
    if (d.workers === 0 && b.stage === Stage.Larva && b.fed < LARVA_FEEDS && s.queenReserves > 0) {
      // A founding queen feeds her first larvae from her own body reserves.
      b.fed++;
      s.queenReserves--;
    }
    if (b.stage === Stage.Egg && b.age >= EGG_DAYS) {
      b.stage = Stage.Larva;
      b.age = 0;
    } else if (b.stage === Stage.Larva) {
      if (b.fed >= LARVA_FEEDS && b.age >= LARVA_MIN_DAYS) {
        b.stage = Stage.Pupa;
        b.age = 0;
        b.caste = pickCaste(s, d.workers, b.nanitic);
      } else if (b.age > LARVA_STARVE_DAYS) {
        if (b.carried) {
          const c = antById(s, b.carried);
          if (c) { c.carry = Carry.None; c.carryRef = 0; }
        }
        s.brood.splice(i, 1);
      }
    } else if (b.stage === Stage.Pupa && b.age >= PUPA_DAYS && !b.carried) {
      hatch.push(b);
      s.brood.splice(i, 1);
    }
  }
  for (const b of hatch) {
    const a = makeAnt(s, b.caste, b.path, Math.max(0, Math.min(s.paths[b.path].dug - 1, b.s)));
    a.nanitic = b.nanitic;
    if (a.nanitic) {
      a.life *= 0.6;
      a.speed *= 0.9;
    }
    a.task = Task.Idle;
    s.totals.born++;
    if (b.caste === Caste.Minor || b.caste === Caste.Major) {
      once(s, 'firstWorkers', 'The first worker ants grew up! They are small "nanitic" workers who will open the nest and find food.');
    }
    if (b.caste === Caste.Major) once(s, 'firstMajor', 'A big-headed "major" worker was born. Majors crack open tough seeds.');
    if (b.caste === Caste.Male || b.caste === Caste.Gyne) once(s, 'firstAlate', 'Winged ants were born! They are young queens and males that will fly away to start new colonies.');
  }

  // Ageing and death
  for (const a of [...s.ants]) {
    if (a.task === Task.Dead) {
      if (a.path <= 0 || s.tick - a.diedAt > TICKS_PER_DAY * 20) removeAnt(s, a);
      continue;
    }
    if (a.caste === Caste.Queen) continue;
    const age = ageDays(s, a);
    let risk = 0;
    if (a.task === Task.Forage) risk += 0.006; // birds, lizards and heat outside
    if (age > a.life) risk += 0.25;
    if (s.flags.starving) risk += 0.02;
    if (chance(s.rng, risk)) killAnt(s, a);
  }

  // Grown-ups eat a little stored food every day.
  // Cold ants hardly move, so they eat much less in winter.
  let need = d.workers * 0.012 * (winter ? 0.35 : 1);
  const stores = [...d.granary, ...d.entry, ...d.rest, ...d.nursery];
  for (const id of stores) {
    const p = s.paths[id];
    const take = Math.min(p.seeds, Math.ceil(need));
    p.seeds -= take;
    need -= take;
    if (need <= 0) break;
  }
  const starving = need > 1 && d.workers > 0;
  if (starving && !s.flags.starving) log(s, 'The colony is running out of food! Ants may die if no seeds are found.', 'warn');
  s.flags.starving = starving;

  // Seeds on the ground get eaten by birds and mice or blow away.
  for (const [cx, arr] of s.seeds) {
    for (let i = arr.length - 1; i >= 0; i--) if (chance(s.rng, 0.05)) arr.splice(i, 1);
    if (!arr.length) s.seeds.delete(cx);
  }

  // Milestones
  const w = countWorkers(s);
  for (const m of [10, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 20000]) {
    if (w >= m) once(s, 'w' + m, `The colony has ${m.toLocaleString()} workers!`);
  }
  if (doy === 335) log(s, 'Winter is here. The ants stay deep in the nest, the queen stops laying eggs and work slows down.', 'info');
  if (doy === 60) log(s, 'Spring! The ants become busy again.', 'info');

  s.history.push({ day, workers: w, brood: s.brood.length, seeds: totalSeedsStored(s), depth: nestDepth(s) });
  if (s.history.length > 4000) s.history.splice(0, s.history.length - 4000);
}

function pickCaste(s: SimState, workers: number, nanitic: boolean): Caste {
  if (nanitic) return Caste.Minor;
  const doy = dayOfYear(s);
  // Big colonies raise winged queens and males in spring [UF, AW].
  if (workers >= 1100 && doy >= 60 && doy <= 165 && chance(s.rng, 0.18)) {
    return chance(s.rng, 0.55) ? Caste.Male : Caste.Gyne;
  }
  const majorFrac = Math.min(1, Math.max(0, (workers - 150) / 2500)) * 0.08;
  return chance(s.rng, majorFrac) ? Caste.Major : Caste.Minor;
}

function maybeFlight(s: SimState): void {
  const doy = dayOfYear(s);
  const t = timeOfDay(s);
  if (doy < FLIGHT_FIRST_DOY || doy > FLIGHT_LAST_DOY) return;
  // Flights happen in the afternoon, usually after rain [UF].
  if (!(s.rainYesterday || s.rainToday) || t < 0.6 || t > 0.62) return;
  if (s.tick % 20 !== 0) return;
  const alates = s.ants.filter((a) => (a.caste === Caste.Male || a.caste === Caste.Gyne) && a.task === Task.Alate);
  if (alates.length < 6) return;
  for (const a of alates) {
    a.task = Task.Flying;
    a.phase = 0;
  }
  s.totals.flights++;
  log(s, `Mating flight! ${alates.length} winged ants are leaving the nest to start new colonies.`, 'milestone');
}

// ---------------------------------------------------------------------------
// Main step
// ---------------------------------------------------------------------------

export function tick(s: SimState): void {
  occ(s);
  if (s.tick % TICKS_PER_DAY === 0 && s.tick > 0) newDay(s);
  seedRain(s);
  maybeFlight(s);
  const ants = s.ants;
  for (let i = 0; i < ants.length; i++) {
    const a = ants[i];
    updateAnt(s, a);
    if (ants[i] !== a) i--; // this ant was removed
  }
  s.tick++;
}

/** Position used for drawing and clicking. */
export function antXY(s: SimState, a: Ant, out: { x: number; y: number; ang: number }): void {
  if (a.path < 0) {
    out.x = a.fx;
    out.y = a.fy;
    out.ang = -Math.PI / 2;
    return;
  }
  const p = s.paths[a.path];
  if (p.kind === PathKind.Surface) {
    out.x = a.pos;
    out.y = groundY(s.world, Math.round(a.pos)) - 1;
    out.ang = a.facing >= 0 ? 0 : Math.PI;
    return;
  }
  const n = p.xs.length;
  const i = Math.max(0, Math.min(n - 1, Math.floor(a.pos)));
  const j = Math.min(n - 1, i + 1);
  const f = Math.max(0, Math.min(1, a.pos - i));
  const x = p.xs[i] + (p.xs[j] - p.xs[i]) * f;
  const y = p.ys[i] + (p.ys[j] - p.ys[i]) * f;
  if (p.kind === PathKind.Chamber) {
    out.x = x;
    // Rooms are drawn as a slice; spread ants over the room height to hint at depth.
    out.y = y - ((a.id % 3) * 3);
    out.ang = a.facing * (p.side || 1) >= 0 ? 0 : Math.PI;
    return;
  }
  // Shafts: look ahead a few points for a smooth heading.
  const k0 = Math.max(0, i - 3);
  const k1 = Math.min(n - 1, i + 3);
  let ang = Math.atan2(p.ys[k1] - p.ys[k0], p.xs[k1] - p.xs[k0]);
  if (a.facing < 0) ang += Math.PI;
  const lane = a.lane * 1.1;
  out.x = x - Math.sin(ang) * lane;
  out.y = y + Math.cos(ang) * lane;
  out.ang = ang;
}

export { hash1 };
