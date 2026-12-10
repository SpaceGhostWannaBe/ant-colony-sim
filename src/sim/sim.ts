import {
  CHUNK, DAYS_PER_YEAR, MONTH_START, FACE_CLOG, FARM_AIR, FARM_BIG_WORKERS, FARM_DEPTH, FARM_W, FORAGE_RANGE, LARVA_STARVE_DAYS,
  PHEROMONE_TAU, REVERSAL_P, SEED_SENSE, TICKS_PER_DAY, WALK_SPEED,
} from './constants';
import {
  assignRoles, chambers, createChamber, createShaft, digStep, domeX, isLobe, makeSurfacePath,
  maxDepth, nestDepth, planDigging, roomRadius, rooms, targetChamberLength, targetDepth, totalChamberLength, type DigJob,
} from './nest';
import { indoorDoy, sp, SPECIES, type SpeciesId } from './species';
import { chance, hash1, hash2, makeRng, pick, rand, randInt, randNormal, randRange } from './rng';
import {
  Carry, Caste, PathKind, Role, Stage, Task, type Ant, type Brood, type Path, type SimState,
} from './types';
import { clampToFarm, dropSand, groundY, makeWorld, shapeDome } from './world';
import { updateFalling } from './interact';
import { debrisAt, digEase, entrancePuddle, soilTick } from './soil';

/** Where the colony lives: open ground (the default) or a framed ant farm on a desk. */
export type Habitat = 'wild' | 'farm';

export function isFarm(s: SimState): boolean {
  return !!s.world.farm;
}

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
/**
 * The day of the year the ants' bodies feel: the calendar day outdoors, but in
 * an indoor ant farm always the species' best season (see indoorDoy).
 */
export function bioDoy(s: SimState): number {
  const d = s.world.farm ? indoorDoy(sp(s)) : -1;
  return d >= 0 ? d : dayOfYear(s);
}
export function isWinter(s: SimState): boolean {
  const d = bioDoy(s);
  return d >= 335 || d < 52;
}
/** The colony is sealed in and resting deep: winter for most ants, summer for winter ants. */
export function isDormant(s: SimState): boolean {
  // In a cold snap most ants shut down deep underground; winter ants are built for the cold [FCW].
  if (s.weather === 'cold') return sp(s).id !== 'winter';
  return sp(s).season.dormant(bioDoy(s));
}
/** A cold snap chosen by the class (natural winters are handled by the seasons). */
export function isColdSnap(s: SimState): boolean {
  return s.weather === 'cold';
}
/** How many real ants each simulated ant stands for. */
export function antScale(s: SimState): number {
  return s.scale ?? 1;
}
export function isDaylight(s: SimState): boolean {
  const t = timeOfDay(s);
  return t > 0.25 && t < 0.79;
}
export function isRainingNow(s: SimState): boolean {
  if (s.world.farm) return false; // indoors
  if (s.weather === 'rain') return true;
  if (s.weather === 'sun' || s.weather === 'cold') return false;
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
  /** Real colony size: simulated workers times the ant scale. */
  real: number;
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
  const feeds = sp(s).life.feeds;
  for (const b of s.brood) {
    if (b.stage === Stage.Larva) {
      larvae++;
      if (b.fed < feeds && b.age > 2) larvaeHungry++;
    }
    if (!b.carried && !nurserySet.has(b.path)) misplaced++;
  }
  const sum = (ids: number[]) => ids.reduce((t, id) => t + s.paths[id].seeds, 0);
  const entry = fallback(by(Role.Entry));
  const granary = fallback(by(Role.Granary));
  const real = workers * antScale(s);
  const jobs = s.founded ? planDigging(s, real, isDormant(s)) : [];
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
    real,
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

function baseState(seed: number, species: SpeciesId, habitat: Habitat = 'wild'): SimState {
  const pr = SPECIES[species];
  const s: SimState = {
    version: STATE_VERSION,
    species,
    scale: 1,
    seed,
    rng: makeRng(seed),
    tick: Math.floor(TICKS_PER_DAY * 0.3), // start at about 7 in the morning
    startDoy: pr.season.foundingDoy,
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
    foundingLeft: pr.life.foundingEggs,
    queenReserves: 45,
    eggDebt: 0,
    history: [],
    events: [],
    flags: {},
    totals: { born: 0, died: 0, seedsGathered: 0, flights: 0 },
    rainToday: false,
    rainYesterday: false,
  };
  s.world.charcoal = pr.nest.charcoal;
  if (habitat === 'farm') {
    s.world.farm = { x0: -FARM_W / 2, x1: FARM_W / 2, floor: FARM_DEPTH, lid: -FARM_AIR };
    // Ant farm colonies are started a little off centre, like a queen put in by hand.
    s.entranceX = Math.round(-FARM_W * 0.12);
  }
  return s;
}

export function makeAnt(s: SimState, caste: Caste, path: number, pos: number, ageDays = 0): Ant {
  const r = s.rng;
  const pr = sp(s);
  const [lm, ls] = caste === Caste.Major ? pr.life.majorLife : pr.life.workerLife;
  let life = Math.max(lm * 0.3, randNormal(r, lm, ls));
  const range = caste === Caste.Major ? pr.majorSize : pr.minorSize;
  const sz = caste === Caste.Minor || caste === Caste.Major ? randRange(r, range[0], range[1]) : 1;
  if (caste === Caste.Male) life = pr.life.maleLife;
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
    // Small ants take smaller steps.
    speed: WALK_SPEED * randRange(r, 0.85, 1.15) * (caste === Caste.Queen ? 0.6 : caste === Caste.Major ? 0.9 : 1) * (0.75 + 0.25 * Math.min(1.2, sz)),
    bias: randNormal(r, 0, 12),
    memX: 0,
    dir: 1,
    trail: 0,
    diedAt: 0,
    fx: 0,
    fy: 0,
    op: -1,
    oi: 0,
    sz,
  };
  s.ants.push(a);
  return a;
}

/** A brand-new colony: one young queen lands after her mating flight. */
/**
 * Start the calendar on a real date (the ant farm's desk clock shows it).
 * The sim's year has no leap day, so Feb 29 counts as Feb 28.
 */
function startOn(s: SimState, d: Date): void {
  const jan1 = new Date(d.getFullYear(), 0, 1);
  let doy = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() - jan1.getTime()) / 86400000);
  const leap = new Date(d.getFullYear(), 1, 29).getMonth() === 1;
  if (leap && doy >= 59) doy--;
  s.startDoy = Math.min(DAYS_PER_YEAR - 1, doy);
  s.calendarYear = d.getFullYear();
}

/** Calendar date of the colony's current day, when it was started on a real date. */
export function calendarDate(s: SimState): { year: number; month: number; day: number; weekday: number } | null {
  if (s.calendarYear === undefined) return null;
  const total = s.startDoy + dayOf(s);
  const year = s.calendarYear + Math.floor(total / DAYS_PER_YEAR);
  const doy = total % DAYS_PER_YEAR;
  let month = 11;
  while (MONTH_START[month] > doy) month--;
  const day = doy - MONTH_START[month] + 1;
  return { year, month, day, weekday: new Date(year, month, day).getDay() };
}

/** Diary note: why an ant farm has no winter. */
function logIndoor(s: SimState): void {
  if (indoorDoy(sp(s)) < 0) {
    log(s, 'Winter ants keep their own calendar even in a warm classroom: they gather food in the cool months and rest underground in summer, raising their young while they rest.', 'info');
    return;
  }
  log(s, 'This ant farm sits in a warm classroom, so for the ants it feels like their best time of year all year round: no winter rest. Ants living outdoors follow the seasons.', 'info');
}

export function newColony(seed: number, species: SpeciesId = 'harvester', habitat: Habitat = 'wild', startDate?: Date): SimState {
  const s = baseState(seed, species, habitat);
  if (startDate) startOn(s, startDate);
  const f = s.world.farm;
  if (!f) s.entranceX = 0;
  const q = makeAnt(s, Caste.Queen, 0, -420);
  q.task = Task.Found;
  q.phase = 0;
  // In a farm she is let in under the lid, a short way from where she will dig.
  q.fx = f ? s.entranceX - 40 : -420;
  q.fy = f ? f.lid + 4 : -260;
  q.path = -1;
  s.queenId = q.id;
  scatterInitialSeeds(s, f ? 60 : 260);
  log(s, f
    ? 'A young queen was put into the ant farm after her mating flight. She will start a new colony!'
    : 'A young queen landed after her mating flight. She will start a new colony!', 'milestone');
  if (f) logIndoor(s);
  return s;
}

/** A grown colony for classes that want to see a big nest right away. */
export function bigColony(seed: number, species: SpeciesId = 'harvester', workersReal?: number, habitat: Habitat = 'wild', startDate?: Date): SimState {
  const s = baseState(seed, species, habitat);
  const pr = SPECIES[species];
  // A farm holds far less than a wild nest, so a farm colony starts smaller.
  const W = workersReal ?? (habitat === 'farm' ? Math.min(pr.big.workers, FARM_BIG_WORKERS) : pr.big.workers);
  // Huge colonies are shown with each simulated ant standing for several real ones.
  let scale = 1;
  while (W / scale > 3500) scale *= 2;
  s.scale = scale;
  const workers = Math.round(W / scale);
  s.startDoy = pr.big.doy;
  s.startYear = pr.big.years + 1;
  if (startDate) startOn(s, startDate);
  s.founded = true;
  s.foundingLeft = 0;
  for (const f of ['firstWorkers', 'firstForager', 'firstEgg', 'secondRoom', 'firstMajor', 'wingsOff', 'digStart', 'startedBig']) s.flags[f] = true;
  for (const m of MILESTONES) if (W >= m) s.flags['w' + m] = true;
  const cx = pr.nest.mound === 'dome' ? domeX(s) : s.entranceX + randInt(s.rng, -8, 8);
  const shaft = createShaft(s, 0, s.entranceX, s.entranceX, 0, cx, 0);
  s.series.push(shaft.id);
  // Excavated soil forms the mound.
  buildMound(s, W);
  // Dig the nest a colony of this size would have, all at once.
  let guard = 0;
  for (;;) {
    if (guard++ > 20000) break;
    const jobs = planDigging(s, W, false);
    if (!jobs.length) break;
    for (const j of jobs) {
      const p = s.paths[j.path];
      for (let k = 0; k < 8; k++) if (digStep(s, p) < 0) break;
    }
  }
  assignRoles(s);
  const d = derived(s);
  const qroom = s.paths[d.queenRoom];
  const q = makeAnt(s, Caste.Queen, qroom.id, qroom.dug / 2, pr.big.years * 365 + 10);
  q.task = Task.Queen;
  s.queenId = q.id;
  const maxAge = Math.min(230, pr.life.workerLife[0] * 0.9);
  const majorFrac = Math.min(1, Math.max(0, (W - pr.majorFrom) / (pr.majorFrom * 16.7 + 1))) * pr.majorFrac;
  for (let i = 0; i < workers; i++) {
    const age = randRange(s.rng, 0, maxAge);
    const caste = chance(s.rng, majorFrac) ? Caste.Major : Caste.Minor;
    const a = makeAnt(s, caste, 0, 0, age);
    const zone = restZone(s, a);
    const room = s.paths[pick(s.rng, zone.length ? zone : d.all)];
    a.path = room.id;
    a.pos = randRange(s.rng, 1, Math.max(1.5, room.dug - 2));
    a.tp = a.path;
    a.ti = a.pos;
    a.timer = randInt(s.rng, 0, 600);
    a.task = Task.Rest;
  }
  // Stored food, in real loads.
  const store = pr.food.garden ? W * 0.15 : pr.food.living ? W * 1.4 : pr.food.kind === 'prey' ? W * 0.05 : 2200 * (W / 1400);
  for (const id of d.granary) s.paths[id].seeds += Math.round(store / d.granary.length);
  for (const id of d.nursery) s.paths[id].seeds += Math.round(12 * scale * (pr.food.garden ? 20 : 1));
  const nurseries = d.nursery;
  const addBrood = (stage: Stage, n: number) => {
    for (let i = 0; i < n; i++) {
      const room = s.paths[pick(s.rng, nurseries)];
      s.brood.push({
        id: s.nextId++, stage, age: randRange(s.rng, 0, 6), path: room.id,
        s: randRange(s.rng, 1, Math.max(1.5, room.dug - 2)), fed: stage === Stage.Larva ? randInt(s.rng, 0, 2) : 0,
        carried: 0, nanitic: false, caste: Caste.Minor,
      });
    }
  };
  const bf = pr.season.brood(bioDoy(s));
  addBrood(Stage.Egg, Math.round(workers * 0.065 * bf));
  addBrood(Stage.Larva, Math.round(workers * 0.1 * bf));
  addBrood(Stage.Pupa, Math.round(workers * 0.057 * bf));
  scatterInitialSeeds(s, habitat === 'farm' ? 80 : 320);
  // Rooms that came with the starting nest are not news.
  for (const p of s.paths) if (p.kind === PathKind.Chamber) s.flags['room' + p.id] = true;
  invalidateDerived(s);
  const yrs = pr.big.years;
  const name = pr.common.replace(/^(Winter|Red)\b/, (m) => m.toLowerCase());
  log(s, habitat === 'farm'
    ? `This ant farm holds a ${name} colony with about ${W.toLocaleString()} workers.`
    : `You are visiting a ${yrs}-year-old ${name} colony with about ${W.toLocaleString()} workers.`, 'milestone');
  if (scale > 1) log(s, `This colony is huge, so each ant you see stands for ${scale} real ants.`, 'info');
  if (habitat === 'farm') logIndoor(s);
  recordDayStat(s);
  return s;
}

const MILESTONES = [10, 50, 100, 250, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1000000, 2000000];

const DOME_MAX_R = 235;

/** Pile up the soil a colony of this size would have dug out. */
function buildMound(s: SimState, W: number): void {
  const pr = sp(s);
  const n = pr.nest;
  if (n.mound === 'dome') {
    // A rounded dome, about 46 cm across in a big colony [UCM].
    const R = Math.min(DOME_MAX_R, 30 + 0.7 * Math.sqrt(W));
    s.domeVol = 1.31 * R * R;
    shapeDome(s.world, domeX(s), s.domeVol, DOME_MAX_R);
    return;
  }
  const spread = n.mound === 'disc' ? 260 : pr.id === 'leafcutter' ? 200 + Math.min(1200, Math.sqrt(W) * 2) : 40;
  const grains = n.mound === 'disc' ? 2600 : pr.id === 'leafcutter' ? Math.min(60000, W * 0.25) : 300;
  for (let i = 0; i < grains; i++) {
    const side = chance(s.rng, 0.5) ? 1 : -1;
    dropSand(s.world, s.entranceX + side * randInt(s.rng, n.moundClear + 10, spread), s.entranceX, n.moundClear);
  }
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
  if (s.world.farm) return null; // nothing grows in an ant farm
  const h = hash2(cx, 991, s.seed);
  if (h > 0.75) return null;
  const x = cx * CHUNK + Math.floor(hash2(cx, 77, s.seed) * CHUNK);
  if (Math.abs(x - s.entranceX) < 170) return null; // the nest disc is kept clear
  return { x, kind: Math.floor(hash2(cx, 5, s.seed) * 4) };
}

export function addSeed(s: SimState, x: number, cap = 30): void {
  const cx = Math.floor(x / CHUNK);
  let arr = s.seeds.get(cx);
  if (!arr) s.seeds.set(cx, (arr = []));
  // A farm's small surface holds more food per column: the keeper drops it all in one place.
  if (arr.length >= (s.world.farm ? Math.max(cap, 90) : cap)) return;
  arr.push(x);
}

/** A random spot on the farm's sand where the keeper drops food. */
function farmFoodX(s: SimState): number {
  const f = s.world.farm!;
  return Math.round(randRange(s.rng, f.x0 + 20, f.x1 - 20));
}

function scatterInitialSeeds(s: SimState, n: number): void {
  const f = sp(s).food;
  for (let i = 0; i < n; i++) {
    if (s.world.farm) {
      spawnFood(s, farmFoodX(s), f.clump[0]);
      continue;
    }
    const x = s.entranceX + randRange(s.rng, -FORAGE_RANGE * f.range, FORAGE_RANGE * f.range);
    spawnFood(s, x, f.clump[0]);
  }
}

/** Put food on the ground near x: seeds, honeydew and leaves by plants; prey anywhere. */
function spawnFood(s: SimState, x: number, clump: number): void {
  const f = sp(s).food;
  let at = x;
  if (s.world.farm) {
    // Ant farm: the keeper sprinkles food on the sand (no plants, no prey running about).
    for (let k = 0; k < clump; k++) addSeed(s, clampToFarm(s.world, Math.round(at + (k ? randInt(s.rng, -14, 14) : 0)), 4));
    return;
  }
  if (f.kind !== 'prey') {
    const p = plantAt(s, Math.floor(x / CHUNK));
    if (!p) return;
    at = p.x + randInt(s.rng, -25, 25);
  } else if (Math.abs(x - s.entranceX) < 120) return;
  for (let k = 0; k < clump; k++) addSeed(s, Math.round(at + (k ? randInt(s.rng, -14, 14) : 0)));
}

/** Is food appearing on the ground at this time of year? */
function foodSeason(s: SimState): boolean {
  const pr = sp(s);
  const doy = bioDoy(s);
  // Harvesters: seeds ripen from spring to fall.
  if (pr.food.kind === 'seed') return doy > 90 && doy < 320;
  return pr.season.forageDays(doy);
}

export function surfaceSeedCount(s: SimState): number {
  let n = 0;
  for (const arr of s.seeds.values()) n += arr.length;
  return n;
}

export function forageRange(s: SimState): number {
  const f = sp(s).food.range;
  const farm = s.world.farm;
  // In a farm, foragers can only search as far as the frame.
  if (farm) return Math.max(40, Math.max(s.entranceX - farm.x0, farm.x1 - s.entranceX) - 8);
  return Math.min(FORAGE_RANGE * 3 * f, (1600 + 600 * Math.sqrt(derived(s).workers / 100)) * f);
}

function wildForageRange(s: SimState): number {
  const f = sp(s).food.range;
  return Math.min(FORAGE_RANGE * 3 * f, (1600 + 600 * Math.sqrt(derived(s).workers / 100)) * f);
}

function seedRain(s: SimState): void {
  // Each plant makes a few seeds (or honeydew, or leaves to cut) a day in the growing season.
  const f = sp(s).food;
  const growing = foodSeason(s) ? 1 : 0.12;
  // A farm keeper feeds about what the same colony would find in the wild.
  const range = (s.world.farm ? wildForageRange(s) : forageRange(s)) + 400;
  const plants = (2 * range) / CHUNK * 0.75;
  const clumpMean = (f.clump[0] + f.clump[1]) / 2;
  // In a farm every crumb lies within reach, so foragers find far more of it; the
  // keeper's ration is set so the colony gathers about what it would in the wild.
  const ration = s.world.farm ? 0.35 : 1;
  const perTick = (plants * f.rate * growing * ration) / clumpMean / TICKS_PER_DAY;
  if (rand(s.rng) < perTick % 1 || perTick >= 1) {
    const n = Math.max(1, Math.floor(perTick));
    for (let i = 0; i < n; i++) spawnFood(s, s.world.farm ? farmFoodX(s) : s.entranceX + randRange(s.rng, -range, range), randInt(s.rng, f.clump[0], f.clump[1]));
  }
}

export function findSeedNear(s: SimState, x: number, r: number): number | null {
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

export function takeSeed(s: SimState, x: number): boolean {
  const cx = Math.floor(x / CHUNK);
  const arr = s.seeds.get(cx);
  if (!arr) return false;
  const i = arr.indexOf(x);
  if (i < 0) return false;
  arr.splice(i, 1);
  if (s.drops?.length) noteDropTaken(s, x);
  return true;
}

/** Tell the class when ants find, and finish, the food they dropped. */
function noteDropTaken(s: SimState, x: number): void {
  const drops = s.drops!;
  const k = drops.findIndex((d) => Math.abs(d.x - x) <= 24 && d.left > 0);
  if (k < 0) return;
  const d = drops[k];
  d.left--;
  const name = sp(s).food.drop.name;
  if (!d.found) {
    d.found = true;
    log(s, `A scout found your ${name}! On her way home she lays a scent trail so her sisters can find it too.`, 'milestone');
  }
  if (d.left <= 0) {
    log(s, `Your ${name} is all gone. The ants carried ${d.n} loads home.`, 'info');
    drops.splice(k, 1);
  }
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

export function goTo(a: Ant, path: number, idx: number): void {
  a.tp = path;
  a.ti = idx;
  a.wait = 0;
}

/** Walk one step toward (a.tp, a.ti). Returns true on arrival. */
export function step(s: SimState, a: Ant): boolean {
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
  // Ants are cold-blooded: in a cold snap they crawl (except cold-loving winter ants).
  if (s.weather === 'cold' && s.species !== 'winter') sp *= 0.4;
  // Climbing over sand that fell from the ceiling is slow.
  if (s.debris?.length && debrisAt(s, a.path, a.pos)) sp *= 0.35;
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
function lifeFactor(s: SimState): number {
  return 260 / sp(s).life.workerLife[0];
}

function restZone(s: SimState, a: Ant): number[] {
  const d = derived(s);
  const ae = (ageDays(s, a) + a.bias) * lifeFactor(s);
  if (a.caste === Caste.Male || a.caste === Caste.Gyne) return d.rest.length ? d.rest : d.entry;
  if (ageDays(s, a) < 4) return d.nursery;
  // Each ant has a preferred depth that rises as she gets older.
  let f = 1 - Math.min(1, Math.max(0, (ae - 10) / 150));
  if (isDormant(s)) f = Math.max(f, 0.45); // everyone moves down while the nest is sealed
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

export function canForage(s: SimState): boolean {
  const pr = sp(s);
  const se = pr.season;
  const doy = bioDoy(s);
  if (!s.founded || isRainingNow(s)) return false;
  // Water standing in the entrance keeps everyone inside until it soaks away.
  if (entrancePuddle(s) > 2) return false;
  // Cold snap: winter ants still go out (they forage near freezing); others stay in.
  if (s.weather === 'cold') return pr.id === 'winter' && se.forageHours(doy, timeOfDay(s));
  return se.forageDays(doy) && !se.dormant(doy) && se.forageHours(doy, timeOfDay(s));
}

/** Take up to n loads from a room; returns how many were taken. */
function takeFood(p: Path, n: number): number {
  const k = Math.min(p.seeds, n);
  p.seeds -= k;
  return k;
}

function chooseTask(s: SimState, a: Ant): void {
  const d = derived(s);
  if (!d.all.length) {
    a.task = Task.Rest;
    a.timer = 200;
    return;
  }
  const age = ageDays(s, a);
  // Job ages are set for a harvester's ~260-day life; shorter-lived ants move through the same jobs faster.
  const ae = (age + a.bias) * lifeFactor(s);
  const major = a.caste === Caste.Major;
  const winter = isDormant(s);
  const callow = age < 3;
  const pr = sp(s);
  const sc = antScale(s);
  const sz = a.sz ?? 1;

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
  if (pr.id === 'leafcutter') {
    // Leafcutter jobs follow body size: tiny minims tend the garden and brood,
    // mid-sized workers cut leaves, the biggest soldiers guard [TAM].
    const minim = sz < 0.6 ? 1 : 0;
    aff.nurse *= minim ? 2 : 0.4;
    aff.feed *= minim ? 2 : 0.5;
    aff.forage *= minim ? 0.05 : 1.3;
    aff.dig *= minim ? 0.3 : 1;
  }
  if (pr.id === 'fire' && major) aff.forage *= 3; // fire ant majors forage too (they are not seed crackers)
  // When brood piles up with too few nurses, older ants pitch in (winter ants raise
  // their summer brood with last year's workers).
  if (d.broodCount > nurses * 8) aff.nurse = Math.max(aff.nurse, 0.35);
  // Hungry larvae and an empty nursery pantry: older ants bring food down too
  // (winter ant repletes feed the summer brood from the living pantry).
  if (d.larvaeHungry > feeders * 6 && d.seedsNursery < sc * 4) aff.feed = Math.max(aff.feed, 0.35);
  // In small young colonies there is no one else, so even young workers do every job.
  const small = Math.max(0, 1 - d.workers / 150);
  for (const k of Object.keys(aff) as (keyof typeof aff)[]) aff[k] = aff[k] * (1 - small) + 0.7 * small;
  const foodNeed = Math.max(0, 1 - d.seedsGranary / Math.max(60, d.real * 1.5));
  const dem = {
    nurse: d.broodCount ? Math.min(2, (d.larvaeHungry * 1.5 + d.broodCount * 0.3 + d.misplacedBrood * 2) / (nurses * 5 + 1)) : 0,
    store: Math.min(2, d.seedsEntry / sc / (storers * 4 + 1)),
    feed: d.seedsGranary > 0 ? Math.min(2, Math.max(0, d.larvaeHungry * 0.8 + 4 - d.seedsNursery / sc) / (feeders * 3 + 1)) : 0,
    dig: d.jobTotal > 0 || s.debris?.length ? Math.min(1.2, ((d.jobs.length + (s.debris?.length ?? 0) * 2) * 3) / (diggers + 1)) : 0,
    forage: canForage(s) && !winter ? (0.45 + foodNeed) * Math.min(1, (d.workers * (0.12 + 0.15 * foodNeed)) / (foragers + 1)) : 0,
    undertake: d.corpses ? Math.min(2, (d.corpses * 2) / (undertakers + 1)) : 0,
  };
  // "Foraging for work": ants mostly pick up jobs found where they already are.
  // Old ants live near the top, so they become the foragers [T04].
  const y = antDepth(s, a);
  // Depth is measured from the highest room, so a nest whose only rooms are deep
  // (a leafcutter nest squeezed into an ant farm) still has foragers.
  let top = Infinity;
  for (const id of d.entry) top = Math.min(top, s.paths[id].ys[0]);
  if (!isFinite(top)) top = 0;
  top = Math.min(top, 0.6 * nestDepthCached(s));
  const df = Math.max(0, y - top) / Math.max(250, nestDepthCached(s) - top);
  // (In a tiny young colony everyone lives in one or two rooms, so depth hardly matters.)
  const nearTop = Math.max(small, Math.min(1, Math.max(0.06, 1.35 - 3 * df)));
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

export function dropCarried(s: SimState, a: Ant): void {
  if (a.carry === Carry.Seed && a.path > 0 && s.paths[a.path].kind === PathKind.Chamber) {
    s.paths[a.path].seeds += antScale(s);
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

export function becomeIdle(a: Ant): void {
  a.task = Task.Idle;
  a.phase = 0;
  a.timer = 0;
  a.job = -1;
}

export function surfaceTarget(s: SimState, a: Ant, x: number): void {
  goTo(a, 0, clampToFarm(s.world, x));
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
        const feeds = sp(s).life.feeds;
        if (p.seeds > 0) {
          const took = takeFood(p, antScale(s));
          a.carry = Carry.Seed;
          // Feed a hungry larva, preferring ones in this room.
          let larva: Brood | undefined;
          let fallback: Brood | undefined;
          let seen = 0;
          for (const b of s.brood) {
            if (b.stage !== Stage.Larva || b.carried || b.fed >= feeds || b.age <= 2) continue;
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
          p.seeds += took; // put back only what she took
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
        else if (a.path > 0) s.paths[a.path].seeds += antScale(s);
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
        takeFood(p, antScale(s));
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
      // Fallen sand in a tunnel gets cleared first.
      if (s.debris?.length && chance(s.rng, 0.7)) {
        const deb = pick(s.rng, s.debris);
        const p = s.paths[deb.path];
        if (p && deb.idx < p.dug) {
          a.job = deb.path;
          a.phase = 10;
          goTo(a, deb.path, deb.idx);
          return;
        }
        s.debris.splice(s.debris.indexOf(deb), 1);
      }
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
      // Moist soil holds together and is quicker to dig than dry, loose sand [M15].
      {
        const p = s.paths[a.job];
        const k = Math.min(p.dug, p.xs.length - 1);
        a.timer = Math.round(randInt(s.rng, 40, 70) / digEase(s, p.xs[k], p.ys[k]));
      }
      return;
    }
    case 2:
      if (a.timer-- > 0) return;
      {
        const p = s.paths[a.job];
        // In a huge colony each digger stands for many ants, so it moves more soil.
        const reps = Math.min(16, Math.ceil(Math.pow(antScale(s), 0.9)));
        let n = digStep(s, p);
        for (let k = 1; k < reps && n >= 0; k++) if (digStep(s, p) < 0) break;
        if (n < 0) { becomeIdle(a); return; }
        a.job = p.id;
        a.timer = reps;
        if (p.kind === PathKind.Chamber && p.dug >= 6 && !s.flags['room' + p.id] && !isLobe(s, p)) {
          s.flags['room' + p.id] = true;
          const c = rooms(s).length;
          if (c === 2) once(s, 'secondRoom', 'The workers dug a second room. The nest is growing!');
          else if (c % (c < 50 ? 10 : c < 200 ? 50 : 100) === 0) log(s, `The nest now has ${c} rooms.`, 'info');
        }
        a.carry = Carry.Soil;
        a.phase = 3;
        surfaceTarget(s, a, soilDropX(s));
      }
      return;
    case 3:
      if (step(s, a)) {
        // Only part of the sand stays in this slice of the world; the rest spreads around in 3D.
        const n = sp(s).nest;
        if (n.mound === 'dome') s.domeVol = (s.domeVol ?? 0) + a.timer * 0.55;
        else for (let k = 0; k < a.timer; k++) if (chance(s.rng, 0.55)) dropSand(s.world, Math.round(a.pos), s.entranceX, n.moundClear);
        a.carry = Carry.None;
        becomeIdle(a);
      }
      return;
    case 10: // walk to fallen sand
      if (!step(s, a)) return;
      a.phase = 11;
      a.timer = randInt(s.rng, 25, 45);
      return;
    case 11: {
      if (a.timer-- > 0) return;
      const list = s.debris ?? [];
      const deb = list.find((o) => o.path === a.path && Math.abs(o.idx - a.pos) <= 3);
      if (!deb) { becomeIdle(a); return; }
      deb.loads -= 1;
      if (deb.loads <= 0) list.splice(list.indexOf(deb), 1);
      a.carry = Carry.Soil;
      a.timer = 1;
      a.phase = 3;
      surfaceTarget(s, a, soilDropX(s));
      return;
    }
  }
}

/** Where diggers dump soil: a low disc for harvesters [UF], a dome for fire ants, a big pile for leafcutters. */
function soilDropX(s: SimState): number {
  const pr = sp(s);
  const n = pr.nest;
  const side = chance(s.rng, 0.5) ? 1 : -1;
  if (n.mound === 'dome') return domeX(s) - Math.sign(n.domeOffset) * randInt(s.rng, 0, 20);
  if (n.mound === 'disc') return s.entranceX + side * randInt(s.rng, 14, 70 + Math.min(260, s.ants.length / 4));
  const far = pr.id === 'leafcutter' ? 80 + Math.min(1000, Math.sqrt(derived(s).real) * 2) : 30;
  return s.entranceX + side * randInt(s.rng, n.moundClear + 4, n.moundClear + far);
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
      once(s, 'firstForager', `A worker went outside to look for ${sp(s).food.items} for the first time.`);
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
      // Ant farm: turn back at the frame.
      if (s.world.farm && clampToFarm(s.world, x + a.dir * 4) !== x + a.dir * 4) a.dir = -a.dir;
      a.pos += a.dir * a.speed * 2.2;
      a.facing = a.dir;
      if ((s.tick + a.id) % 4 === 0) {
        const sx = findSeedNear(s, x, SEED_SENSE);
        if (sx !== null && takeSeed(s, sx)) {
          // Claim it so two ants do not race for the same seed.
          a.phase = 3;
          a.job = sx;
          // Cutting a piece of leaf takes much longer than picking up a seed.
          a.timer = sp(s).food.pickTime;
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
        s.totals.seedsGathered += antScale(s);
        // Mass recruitment: mark the way home if more seeds are left here [AW].
        a.trail = seedsWithin(s, a.pos, 60) >= 2 ? 1 : 0;
        a.memX = a.trail ? a.pos : a.memX;
        a.phase = 4;
        surfaceTarget(s, a, s.entranceX);
      }
      return;
    case 4: // walk home
      // Fire ants and leafcutters lay much stronger trails than harvesters.
      if (a.trail && a.carry === Carry.Seed && a.path === 0) layPheromone(s, a.pos, sp(s).food.kind === 'seed' ? 1.2 : 2);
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
  const pr = sp(s);
  const doy = bioDoy(s);
  // Laying follows the season: spring to fall for most ants, summer for winter ants [FCW].
  const seasonF = pr.season.brood(doy);
  if (seasonF <= 0) return 0;
  const food = d.seedsGranary + d.seedsNursery;
  const sc = antScale(s);
  // Brood production follows the food supply: every larva eats, and the colony
  // must keep enough stored to get the workers through the lean season.
  const f = pr.food;
  const foodF = Math.min(1, food / Math.max(20, d.real * f.eat * f.reserveDays + d.broodCount * sc * (f.reserveDays > 50 ? 2 : 0.5)));
  // Indoors there is no lean season ahead.
  const leanAhead = !(s.world.farm && indoorDoy(pr) >= 0) && pr.season.brood((doy + 70) % 365) < 0.5;
  // Fire ants store little food; their brood tracks the daily catch instead.
  const need = pr.food.kind === 'prey' ? Math.min(1, 0.1 + foodF) : 0.15 + 0.85 * foodF;
  let real = Math.min(pr.life.queenMax, 1.5 + d.real * pr.life.perWorker) * seasonF * need * (leanAhead ? foodF : 1);
  if (broodWhileResting(pr) && !(s.world.farm && indoorDoy(pr) >= 0)) {
    // Brood raised while the colony rests underground (winter ants in summer)
    // has no foragers bringing food in: every larva is fed from the store.
    // The queen lays only what the store can raise after the adults' own needs.
    const adults = 1.3 * d.real * f.eat * 0.35 * (daysToForage(pr, doy) + 10);
    const brood = d.broodCount * sc * pr.life.feeds;
    const spare = food - adults - brood;
    real = Math.min(real, Math.max(0, spare / pr.life.feeds / 10));
  }
  return (real / sc) * farmRoomFactor(s, d.real);
}

const restBrood = new Map<string, boolean>();
/** Does this species raise most of its brood during its resting season (winter ants in summer)? */
function broodWhileResting(pr: ReturnType<typeof sp>): boolean {
  let v = restBrood.get(pr.id);
  if (v === undefined) {
    let n = 0, r = 0;
    for (let d = 0; d < 365; d++) if (pr.season.brood(d) > 0) { n++; if (pr.season.dormant(d)) r++; }
    restBrood.set(pr.id, (v = r > n / 2));
  }
  return v;
}

/** Days until foragers can bring food in again (at most a year). */
function daysToForage(pr: ReturnType<typeof sp>, doy: number): number {
  let n = 0;
  while (n < 365 && (pr.season.dormant((doy + n) % 365) || !pr.season.forageDays((doy + n) % 365))) n++;
  return n;
}

/**
 * Ant farm only: once the nest has reached the frame and cannot grow, the
 * colony runs out of room and raises fewer young. Nest size tracks colony
 * size in nature [T04]; here the farm caps the nest, so it caps the colony.
 */
function farmRoomFactor(s: SimState, workers: number): number {
  if (!s.world.farm || !s.founded) return 1;
  // Only once the colony wants a deeper nest than the farm has.
  if (targetDepth(s, workers * 1.6) < maxDepth(s) - 8) return 1;
  const r = totalChamberLength(s) / targetChamberLength(s, workers);
  return r >= 0.75 ? 1 : Math.max(0.05, (r / 0.75) ** 2);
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
      once(s, 'wingsOff', 'The queen took off her wings. She does not need them underground.');
      a.phase = 2;
      goTo(a, 0, s.entranceX);
      return;
    case 2:
      if (!step(s, a)) return;
      {
        const cx = sp(s).nest.mound === 'dome' ? domeX(s) : s.entranceX + randInt(s.rng, -10, 10);
        const shaft = createShaft(s, 0, s.entranceX, s.entranceX, 0, cx, 0);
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
        const room = createChamber(s, shaft, site >= 0 ? site : 0, 1, 60);
        if (room) {
          a.job = room.id;
          a.phase = 4;
          // A leafcutter queen brings a pellet of fungus from her mother's garden [TAM].
          if (sp(s).food.garden) room.seeds += 6;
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
      if (room.dug >= Math.min(30, room.planned)) {
        s.founded = true;
        s.flags.sealed = true;
        invalidateDerived(s);
        a.task = Task.Queen;
        a.phase = 0;
        log(s, sp(s).food.garden
          ? 'The queen sealed herself in with a tiny fungus garden she carried from her old home. She tends it and lives on her body fat until her first daughters grow up.'
          : 'The queen sealed herself into her first room. She lives on her stored body fat until her first daughters grow up.', 'milestone');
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
      surfaceTarget(s, a, s.entranceX + randInt(s.rng, -40, 40));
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
      // In a farm the lid keeps them in: they flutter under it for a few days and die.
      a.timer = randInt(s.rng, 2, 5) * TICKS_PER_DAY;
      updateOcc(s, a);
      return;
    case 3: {
      const f = s.world.farm;
      if (f) {
        a.fy = Math.max(f.lid + 3, a.fy - 1.6);
        a.fx = clampToFarm(s.world, a.fx + Math.sin((s.tick + a.id * 13) * 0.05) * 1.2 + (a.id % 2 ? 0.5 : -0.5), 3);
        if (a.timer-- <= 0) removeAnt(s, a);
        return;
      }
      a.fy -= 1.6;
      a.fx += Math.sin((s.tick + a.id * 13) * 0.05) * 1.2 + (a.id % 2 ? 0.5 : -0.5);
      if (a.fy < -1400) removeAnt(s, a);
      return;
    }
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

/**
 * Release claims whose claimer is gone. A nurse claims brood (b.carried) when
 * she sets off to fetch it, and an undertaker claims a corpse (corpse.carryRef)
 * when she sets off to carry it out. If she dies, is removed when the colony is
 * rescaled, or is led away by a student first, nothing else clears the claim,
 * and claimed pupae would never hatch and claimed larvae never be fed.
 */
export function releaseStaleClaims(s: SimState): void {
  for (const b of s.brood) {
    if (!b.carried) continue;
    const c = antById(s, b.carried);
    const holding = !!c && c.carryRef === b.id && c.task !== Task.Dead &&
      ((c.carry >= Carry.Egg && c.carry <= Carry.Pupa) || (c.task === Task.Nurse && c.phase === 3));
    if (!holding) b.carried = 0;
  }
  for (const corpse of s.ants) {
    if (corpse.task !== Task.Dead || !corpse.carryRef) continue;
    const u = antById(s, corpse.carryRef);
    if (!u || u.task !== Task.Undertake || u.job !== corpse.id || u.phase !== 1) corpse.carryRef = 0;
  }
}

function newDay(s: SimState): void {
  releaseStaleClaims(s);
  const pr = sp(s);
  if (pr.nest.mound === 'dome' && s.domeVol) shapeDome(s.world, domeX(s), s.domeVol, DOME_MAX_R);
  const L = pr.life;
  s.rainYesterday = s.rainToday;
  const doy = dayOfYear(s);
  const wet = doy > 150 && doy < 270 ? 0.42 : 0.16; // summer storms
  // An ant farm sits indoors: it never rains on it.
  s.rainToday = !s.world.farm && chance(s.rng, wet);
  if (s.weather === 'rain' && !s.world.farm) s.rainToday = true;
  else if (s.weather === 'sun' || s.weather === 'cold') s.rainToday = false;
  // Forget dropped food that rotted or blew away.
  if (s.drops?.length) s.drops = s.drops.filter((dr) => seedsWithin(s, dr.x, 24) > 0);
  const dormant = isDormant(s);
  const d = derived(s);
  const sc = antScale(s);
  // Cold slows growing brood (winter ants raise theirs in summer).
  const devSpeed = (isWinter(s) || isColdSnap(s)) && pr.id !== 'winter' ? 0.25 : 1;

  // Brood development
  const hatch: Brood[] = [];
  for (let i = s.brood.length - 1; i >= 0; i--) {
    const b = s.brood[i];
    b.age += devSpeed;
    if (d.workers === 0 && b.stage === Stage.Larva && b.fed < L.feeds && s.queenReserves > 0) {
      // A founding queen feeds her first larvae from her own body reserves.
      b.fed++;
      s.queenReserves--;
    }
    if (b.stage === Stage.Egg && b.age >= L.egg) {
      b.stage = Stage.Larva;
      b.age = 0;
    } else if (b.stage === Stage.Larva) {
      if (b.fed >= L.feeds && b.age >= L.larva) {
        b.stage = Stage.Pupa;
        b.age = 0;
        b.caste = pickCaste(s, d.real, b.nanitic);
      } else if (b.age > LARVA_STARVE_DAYS) {
        if (b.carried) {
          const c = antById(s, b.carried);
          if (c) { c.carry = Carry.None; c.carryRef = 0; }
        }
        s.brood.splice(i, 1);
      }
    } else if (b.stage === Stage.Pupa && b.age >= L.pupa && !b.carried) {
      hatch.push(b);
      s.brood.splice(i, 1);
    }
  }
  for (const b of hatch) {
    const a = makeAnt(s, b.caste, b.path, Math.max(0, Math.min(s.paths[b.path].dug - 1, b.s)));
    a.nanitic = b.nanitic;
    if (a.nanitic) {
      // First workers are short-lived, except in winter ants, whose workers can live two years [FCW].
      if (pr.life.workerLife[0] < 300) a.life *= 0.6;
      a.speed *= 0.9;
      a.sz = Math.min(a.sz ?? 1, pr.minorSize[0] + 0.05);
    }
    a.task = Task.Idle;
    s.totals.born += sc;
    if (b.caste === Caste.Minor || b.caste === Caste.Major) {
      once(s, 'firstWorkers', `The first worker ants grew up! They are extra small, because the queen fed them all by herself. Scientists call them "${pr.id === 'fire' ? 'minim' : 'nanitic'}" workers. They will open the nest and find food.`);
    }
    if (b.caste === Caste.Major) once(s, 'firstMajor', MAJOR_NEWS[pr.id]);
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
    // Birds, lizards and heat outside. Winter ants forage in the cold months,
    // when most predators and rival ants are inactive (an estimate).
    if (a.task === Task.Forage) risk += pr.id === 'winter' ? 0.0025 : 0.006;
    if (age > a.life) risk += 0.25;
    if (s.flags.starving) risk += 0.02;
    if (chance(s.rng, risk)) {
      killAnt(s, a);
      s.totals.died += sc - 1;
    }
  }

  // Grown-ups eat a little stored food every day.
  // Resting ants in a sealed nest hardly move, so they eat much less, and so do
  // ants waiting out the cold months when no one forages (estimate).
  const idle = dormant || !pr.season.forageDays(bioDoy(s));
  let need = d.real * pr.food.eat * (idle ? 0.35 : 1);
  const stores = [...d.granary, ...d.entry, ...d.rest, ...d.nursery];
  for (const id of stores) {
    const p = s.paths[id];
    const take = Math.min(p.seeds, Math.ceil(need));
    p.seeds -= take;
    need -= take;
    if (need <= 0) break;
  }
  // Fire ants share food mouth to mouth and keep little in store, so a short gap is no famine.
  const starving = need > Math.max(1, pr.food.kind === 'prey' ? d.real * pr.food.eat * 0.8 : 1) && d.workers > 0;
  if (starving && !s.flags.starving) {
    const why = dormant || season(s) === 'Winter'
      ? 'Their stored food ran out before the cold months ended.'
      : isRainingNow(s) || s.weather === 'cold'
        ? 'The weather is keeping the foragers inside.'
        : `The foragers cannot find enough ${pr.food.items} near the nest.`;
    log(s, `The colony is running out of food! ${why} Hungry ants may die. You can help with the Drop food button.`, 'warn');
  }
  if (!starving && s.flags.starving && d.workers > 0) log(s, 'The colony has food again and is starting to recover.', 'info');
  s.flags.starving = starving;
  // Every worker is gone: say so calmly, once.
  if (d.workers === 0 && s.flags.firstWorkers && !s.flags.noWorkers) {
    s.flags.noWorkers = true;
    log(s, 'All the workers are gone, and the queen cannot raise new ones alone. In nature many young colonies do not survive. You can rewind to an earlier day, or start a new queen.', 'warn');
  }
  if (d.workers > 0) s.flags.noWorkers = false;
  // Stored prey spoils and fungus gardens are used up unless fed new leaves.
  if (pr.food.storeLoss > 0) {
    // Food keeps longer in the cold months.
    const loss = pr.food.storeLoss * (idle ? 0.4 : 1);
    for (const p of s.paths) if (p.seeds > 0) p.seeds -= Math.min(p.seeds, Math.round(p.seeds * loss + (chance(s.rng, 0.5) ? 1 : 0)));
  }

  // Food on the ground gets eaten by birds and mice, dries up or blows away.
  for (const [cx, arr] of s.seeds) {
    for (let i = arr.length - 1; i >= 0; i--) if (chance(s.rng, pr.food.surfaceLoss)) arr.splice(i, 1);
    if (!arr.length) s.seeds.delete(cx);
  }

  // Milestones (real colony size)
  const w = countWorkers(s) * sc;
  for (const m of MILESTONES) {
    if (w >= m) once(s, 'w' + m, `The colony has ${m.toLocaleString()} workers!`);
  }
  for (const [at, text] of SEASON_NEWS[pr.id]) if (doy === at) log(s, text, 'info');

  recordDayStat(s);
  rescale(s);
}

/** One point on the chart. Big colonies get one at the start so the graph is never empty. */
function recordDayStat(s: SimState): void {
  const day = dayOf(s);
  const sc = s.scale ?? 1;
  if (s.history.length && s.history[s.history.length - 1].day === day) s.history.pop();
  let eggs = 0, larvae = 0, pupae = 0;
  for (const b of s.brood) if (b.stage === Stage.Egg) eggs++; else if (b.stage === Stage.Larva) larvae++; else pupae++;
  s.history.push({ day, workers: countWorkers(s) * sc, brood: s.brood.length * sc, eggs: eggs * sc, larvae: larvae * sc, pupae: pupae * sc, seeds: totalSeedsStored(s), depth: nestDepth(s) });
  if (s.history.length > 4000) s.history.splice(0, s.history.length - 4000);
}

const MAJOR_NEWS: Record<SpeciesId, string> = {
  harvester: 'A big-headed "major" worker was born. Majors crack open tough seeds.',
  winter: 'A big worker was born.',
  fire: 'A big "major" worker was born. Majors help carry big food and guard the nest.',
  leafcutter: 'A giant soldier was born! Soldiers guard the nest with huge, strong jaws.',
};

const SEASON_NEWS: Record<SpeciesId, [number, string][]> = {
  harvester: [
    [335, 'Winter is here. The ants stay deep in the nest, the queen stops laying eggs and work slows down.'],
    [60, 'Spring! The ants become busy again.'],
  ],
  winter: [
    [130, 'It is getting hot. Winter ants close up their nest and rest deep underground until fall. The queen lays her eggs now.'],
    [305, 'Cool weather is back! The winter ants open their nest and go out to find food.'],
    [45, 'The winged ants are getting ready. Winter ants are the first ants of the year to fly.'],
  ],
  fire: [
    [345, 'Cold weather. Fire ants stay deep in the nest and the queen slows down.'],
    [60, 'Spring! On warm days the workers carry the brood up into the mound to warm it.'],
  ],
  leafcutter: [
    [150, 'Summer is hot, so leafcutters now go out to cut leaves at night.'],
    [355, 'Cool weather slows the colony down.'],
  ],
};

/** Keep huge colonies drawable: past ~5,000 simulated workers, each one stands for twice as many real ants. */
const SIM_CAP = 5000;
function rescale(s: SimState): void {
  const workers = s.ants.filter((a) => (a.caste === Caste.Minor || a.caste === Caste.Major) && a.task !== Task.Dead);
  if (workers.length <= SIM_CAP) return;
  for (const a of workers) if (chance(s.rng, 0.5) && !a.carry) removeAnt(s, a);
  for (let i = s.brood.length - 1; i >= 0; i--) if (!s.brood[i].carried && chance(s.rng, 0.5)) s.brood.splice(i, 1);
  for (const a of s.ants) if (a.carry && a.carryRef && !s.brood.some((b) => b.id === a.carryRef) && a.carry >= Carry.Egg && a.carry <= Carry.Pupa) { a.carry = Carry.None; a.carryRef = 0; }
  s.eggDebt = 0;
  s.scale = antScale(s) * 2;
  invalidateDerived(s);
  log(s, `The colony is so big that each ant you see now stands for ${s.scale} real ants.`, 'info');
}

function pickCaste(s: SimState, workers: number, nanitic: boolean): Caste {
  if (nanitic) return Caste.Minor;
  const pr = sp(s);
  const doy = bioDoy(s);
  // Big colonies raise winged queens and males in their season [UF, FCW, FCF, TAM].
  if (workers >= pr.life.alatesFrom && pr.season.alatesRaised(doy) && chance(s.rng, pr.life.alateChance)) {
    return chance(s.rng, 0.55) ? Caste.Male : Caste.Gyne;
  }
  const majorFrac = Math.min(1, Math.max(0, (workers - pr.majorFrom) / (pr.majorFrom * 16.7 + 1))) * pr.majorFrac;
  return chance(s.rng, majorFrac) ? Caste.Major : Caste.Minor;
}

function maybeFlight(s: SimState): void {
  const se = sp(s).season;
  const doy = bioDoy(s);
  const t = timeOfDay(s);
  if (!se.flightDays(doy)) return;
  if (se.flightNeedsRain && !(s.rainYesterday || s.rainToday)) return;
  if (t < se.flightTime || t > se.flightTime + 0.02) return;
  if (s.tick % 20 !== 0) return;
  if (s.lastFlight !== undefined && dayOf(s) - s.lastFlight < se.flightGap) return;
  const alates = s.ants.filter((a) => (a.caste === Caste.Male || a.caste === Caste.Gyne) && a.task === Task.Alate);
  if (alates.length < 6) return;
  for (const a of alates) {
    a.task = Task.Flying;
    a.phase = 0;
  }
  s.totals.flights++;
  s.lastFlight = dayOf(s);
  log(s, s.world.farm
    ? `Mating flight! ${(alates.length * antScale(s)).toLocaleString()} winged ants came out to fly away, but the lid of the ant farm keeps them in. They cannot start new colonies here.`
    : `Mating flight! ${(alates.length * antScale(s)).toLocaleString()} winged ants are leaving the nest to start new colonies.`, 'milestone');
}

// ---------------------------------------------------------------------------
// Main step
// ---------------------------------------------------------------------------

export function tick(s: SimState): void {
  occ(s);
  if (s.tick % TICKS_PER_DAY === 0 && s.tick > 0) newDay(s);
  seedRain(s);
  maybeFlight(s);
  soilTick(s, isRainingNow(s));
  updateFalling(s);
  const ants = s.ants;
  const guided = s.guide?.id ?? -1;
  for (let i = 0; i < ants.length; i++) {
    const a = ants[i];
    // The ant being led with the mouse walks at her own pace, driven by the app.
    if (a.id === guided) continue;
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
    const h = 2 * roomRadius(s, p, i);
    out.y = h > 14 ? y - ((a.id % 7) / 6) * (h - 6) : y - (a.id % 3) * Math.min(3, h / 3);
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
