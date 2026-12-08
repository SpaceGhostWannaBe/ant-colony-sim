// Things the class can do to the colony: drop food, change the weather, and
// lead one ant around with the mouse.

import { randInt } from './rng';
import {
  addSeed, antById, becomeIdle, canForage, dropCarried, findSeedNear, forageRange, goTo, isRainingNow, log, step,
  surfaceTarget, takeSeed,
} from './sim';
import { roleName } from './nest';
import { sp } from './species';
import { Carry, Caste, PathKind, Role, Task, type Ant, type SimState, type Weather } from './types';
import { groundY, isOpen } from './world';
import { addDebris } from './soil';
import { adventureLines, type AdventureKey } from '../narration/lines';

// ---------------------------------------------------------------------------
// Food
// ---------------------------------------------------------------------------

export type DropResult = 'ok' | 'underground' | 'far' | 'nest';

/**
 * Drop the species' food at a point in the world (it falls to the ground first).
 * Returns why it was refused, so the app can explain.
 */
export function dropFood(s: SimState, wx: number, wy: number): DropResult {
  const x = Math.round(wx);
  const ground = groundY(s.world, x);
  if (wy > ground + 30) return 'underground';
  if (Math.abs(x - s.entranceX) > forageRange(s)) return 'far';
  const farm = s.world.farm;
  if (farm && (x < farm.x0 + 4 || x > farm.x1 - 4)) return 'far';
  if (Math.abs(x - s.entranceX) < 12) return 'nest';
  const loads = sp(s).food.drop.loads;
  (s.falling ??= []).push({ x, y: Math.min(wy, ground - 1), vy: 0, loads });
  return 'ok';
}

/** Gravity for falling things, in mm per step per step (about 1 g at 1x speed). */
const G = 9810 / 30 / 30;

/** Move falling food; when it lands it spreads into a little pile. */
export function updateFalling(s: SimState): void {
  const f = s.falling;
  if (!f?.length) return;
  for (let i = f.length - 1; i >= 0; i--) {
    const o = f[i];
    // Light things reach their top speed fast (air drag); ~1.5 m/s here.
    o.vy = Math.min(o.vy + G, 50);
    o.y += o.vy;
    if (o.soil) {
      // Sand from a cave-in stops on the tunnel floor.
      const yy = Math.round(o.y);
      if (isOpen(s.world, o.x, yy + 1) && o.y < 4000) continue;
      f.splice(i, 1);
      addDebris(s, o.soil, o.loads);
      continue;
    }
    const ground = groundY(s.world, o.x) - 1;
    if (o.y < ground) continue;
    f.splice(i, 1);
    land(s, o.x, o.loads);
  }
}

function land(s: SimState, x: number, loads: number): void {
  // A dropped pile spreads a little as it hits the ground.
  for (let k = 0; k < loads; k++) addSeed(s, x + randInt(s.rng, -4, 4) + (k % 3 === 0 ? randInt(s.rng, -5, 5) : 0), 120);
  (s.drops ??= []).push({ x, n: loads, left: loads, found: false });
  const name = sp(s).food.drop.name;
  if (!canForage(s)) {
    log(s, `You dropped a ${name}. The ants are not out looking for food right now, so it will wait for them.`, 'info');
  } else {
    log(s, `You dropped a ${name}. Watch for a scout to find it!`, 'info');
  }
}

// ---------------------------------------------------------------------------
// Weather
// ---------------------------------------------------------------------------

export function setWeather(s: SimState, w: Weather): void {
  if ((s.weather ?? 'auto') === w) return;
  s.weather = w;
  const winterAnt = sp(s).id === 'winter';
  if (w === 'rain') s.rainToday = true;
  if (w === 'sun' || w === 'cold') s.rainToday = false;
  const msg: Record<Weather, string> = {
    auto: 'The weather follows the seasons again.',
    sun: 'Sunny and dry. Good weather for foraging.',
    rain: 'Rain! Foragers hurry home, and no one goes out until it stops. Rain soaks into the soil and makes it easier to dig.',
    cold: winterAnt
      ? 'A cold snap! Most ants slow down and hide deep underground, but winter ants love the cold and keep foraging.'
      : 'A cold snap! Ants are cold-blooded, so they slow down, stop foraging and move deep underground where it is warmer.',
  };
  log(s, msg[w], 'info');
}

// ---------------------------------------------------------------------------
// Leading an ant
// ---------------------------------------------------------------------------

/** Ants the class may lead: any living ant inside the nest or on the ground. */
export function canGuide(s: SimState, a: Ant): boolean {
  if (a.path < 0) return false;
  return a.task !== Task.Dead && a.task !== Task.Found && a.task !== Task.Flying && s.founded;
}

export function startGuide(s: SimState, a: Ant): boolean {
  if (!canGuide(s, a)) return false;
  s.guide = { id: a.id, tp: a.path, ti: Math.round(a.pos) };
  const t: Track = { steps: 0, lastPath: a.path, onSurface: a.path === 0, said: new Set(), far: 0, farSteps: 0, walked: 0, lastPos: a.pos, crowdAt: -1e9, rooms: new Set() };
  tracks.set(s, t);
  emit(s, a, 'start', line(s, a.caste === Caste.Queen ? 'startQueen' : a.caste === Caste.Major ? 'startBig' : 'start'), { caste: a.caste, task: a.task });
  return true;
}

/** The nest point nearest to the mouse that an ant can walk to. */
export function nearestSpot(s: SimState, wx: number, wy: number, indoors = false): { path: number; idx: number } {
  const gx = Math.round(wx);
  const ground = groundY(s.world, gx);
  if (wy <= ground + 4 && !indoors) return { path: 0, idx: gx };
  let best = { path: 0, idx: gx };
  let bd = indoors ? Infinity : (wy - ground) * (wy - ground) * 1.5; // the surface is an option too
  for (const p of s.paths) {
    if (p.kind === PathKind.Surface) continue;
    const n = Math.min(p.dug, p.xs.length);
    for (let i = 0; i < n; i++) {
      const dx = p.xs[i] - wx;
      const dy = p.ys[i] - wy;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = { path: p.id, idx: i }; }
    }
  }
  return best;
}

export function setGuideTarget(s: SimState, wx: number, wy: number): void {
  if (!s.guide) return;
  const led = antById(s, s.guide.id);
  // The queen and winged ants stay inside the nest while they are led.
  const indoors = !!led && (led.caste === Caste.Queen || led.task === Task.Alate);
  const t = nearestSpot(s, wx, wy, indoors);
  if (indoors && wy < groundY(s.world, Math.round(wx)) && led) {
    const tr0 = tracks.get(s);
    if (tr0) once(s, led, tr0, 'queenStays', 'stuck', line(s, 'queenStays'));
  }
  s.guide.tp = t.path;
  s.guide.ti = t.idx;
  // How far the mouse is from anywhere she can walk (pointing into solid soil).
  const p = s.paths[t.path];
  const tx = p.kind === PathKind.Surface ? t.idx : p.xs[t.idx];
  const ty = p.kind === PathKind.Surface ? groundY(s.world, t.idx) : p.ys[t.idx];
  const tr = tracks.get(s);
  if (tr) tr.far = Math.hypot(tx - wx, ty - wy);
}

/** Walk the led ant one step toward the mouse. */
export function guideStep(s: SimState): void {
  const g = s.guide;
  if (!g) return;
  const a = antById(s, g.id);
  if (!a || !canGuide(s, a)) { s.guide = undefined; return; }
  goTo(a, g.tp, g.ti);
  step(s, a);
  noticeThings(s, a);
}

/** Let go: the ant picks up her normal life where it makes sense. */
export function endGuide(s: SimState): void {
  const g = s.guide;
  s.guide = undefined;
  if (!g) return;
  const a = antById(s, g.id);
  const tr = tracks.get(s);
  tracks.delete(s);
  if (!a || a.task === Task.Dead) return;
  emit(s, a, 'end', line(s, a.carry === Carry.Seed ? 'endFood' : 'end'), { walkedMm: Math.round(tr?.walked ?? 0), rooms: tr?.rooms.size ?? 0 });
  if (a.task === Task.Queen || a.task === Task.Alate) {
    // The queen heads back to laying eggs; winged ants wait for their flight.
    a.phase = 0;
    a.timer = 0;
    return;
  }
  if (a.carry === Carry.Seed) {
    // Still holding food: take it home.
    a.task = Task.Forage;
    a.phase = 4;
    a.trail = 0;
    surfaceTarget(s, a, s.entranceX);
    return;
  }
  if (a.carry !== Carry.None) dropCarried(s, a);
  becomeIdle(a);
}

export function guidedId(s: SimState): number {
  return s.guide?.id ?? 0;
}

// ---------------------------------------------------------------------------
// Adventure events: what the led ant runs into, for captions and narration.
// ---------------------------------------------------------------------------

export type GuideEventType =
  | 'start' | 'end' | 'enterRoom' | 'reachSurface' | 'enterNest' | 'foundFood'
  | 'nearQueen' | 'nearBrood' | 'metAnts' | 'stuck' | 'farFromHome' | 'deep' | 'rain' | 'cold';

export interface GuideEvent {
  type: GuideEventType;
  antId: number;
  tick: number;
  /** A ready-made story line, suitable for a caption or text-to-speech. */
  text: string;
  data?: Record<string, unknown>;
}

interface Track {
  steps: number;
  lastPath: number;
  onSurface: boolean;
  said: Set<string>;
  /** Distance from the mouse to the nearest walkable spot, and how long it has been large. */
  far: number;
  farSteps: number;
  walked: number;
  lastPos: number;
  crowdAt: number;
  rooms: Set<number>;
}

const tracks = new WeakMap<SimState, Track>();
const listeners = new Set<(e: GuideEvent) => void>();

/** Listen for adventure events; returns a function that stops listening. */
export function onGuideEvent(fn: (e: GuideEvent) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(s: SimState, a: Ant, type: GuideEventType, text: string, data?: Record<string, unknown>): void {
  const e: GuideEvent = { type, antId: a.id, tick: s.tick, text, data };
  for (const fn of listeners) fn(e);
}

/** Say something once per adventure (or once per key). */
function once(s: SimState, a: Ant, t: Track, key: string, type: GuideEventType, text: string, data?: Record<string, unknown>): void {
  if (t.said.has(key)) return;
  t.said.add(key);
  emit(s, a, type, text, data);
}

const ROOM_KEY: Record<number, AdventureKey> = {
  [Role.Entry]: 'room:entry',
  [Role.Rest]: 'room:rest',
  [Role.Granary]: 'room:granary',
  [Role.Nursery]: 'room:nursery',
  [Role.Queen]: 'room:queen',
};

/** Recently used lines, so a child who repeats something hears a new version. */
const recent: string[] = [];

/** Pick a version of an adventure line, avoiding the last three said. */
export function line(s: SimState, key: AdventureKey): string {
  const opts = adventureLines(sp(s).id)[key];
  const fresh = opts.filter((o) => !recent.includes(o));
  const pickFrom = fresh.length ? fresh : opts;
  const out = pickFrom[Math.floor(Math.random() * pickFrom.length)];
  recent.push(out);
  if (recent.length > 3) recent.shift();
  return out;
}

function noticeThings(s: SimState, a: Ant): void {
  const t = tracks.get(s);
  if (!t) return;
  t.steps++;
  if (a.path === t.lastPath) t.walked += Math.abs(a.pos - t.lastPos);
  t.lastPos = a.pos;
  const p = s.paths[a.path];
  const pr = sp(s);
  // Where is she?
  if (a.path !== t.lastPath) {
    t.lastPath = a.path;
    if (a.path === 0 && !t.onSurface) {
      t.onSurface = true;
      once(s, a, t, 'surface', 'reachSurface', line(s, 'surface'));
    } else if (a.path !== 0 && t.onSurface) {
      t.onSurface = false;
      once(s, a, t, 'nest', 'enterNest', line(s, 'nest'));
    }
    if (p.kind === PathKind.Chamber && !t.rooms.has(p.id)) {
      t.rooms.add(p.id);
      const name = roleName(s, p.role).toLowerCase();
      if (!t.said.has('role' + p.role)) once(s, a, t, 'role' + p.role, 'enterRoom', line(s, ROOM_KEY[p.role] ?? 'room:other'), { role: p.role, room: name, pathId: p.id });
    }
  }
  // Out on the ground: food, and wandering far from home.
  if (a.path === 0) {
    if (a.carry === Carry.None && a.caste !== Caste.Queen && a.caste !== Caste.Male) {
      const fx = findSeedNear(s, a.pos, 4);
      if (fx !== null && takeSeed(s, fx)) {
        a.carry = Carry.Seed;
        s.totals.seedsGathered += 1;
        once(s, a, t, 'food', 'foundFood', line(s, 'food'));
      }
    }
    if (Math.abs(a.pos - s.entranceX) > 250) once(s, a, t, 'far', 'farFromHome', line(s, 'far'));
    if (isRainingNow(s)) once(s, a, t, 'rain', 'rain', line(s, 'rain'));
    if (s.weather === 'cold' && pr.id !== 'winter') once(s, a, t, 'cold', 'cold', line(s, 'cold'));
  } else {
    const depth = p.ys[Math.max(0, Math.min(p.ys.length - 1, Math.round(a.pos)))];
    if (depth > 400) once(s, a, t, 'deep', 'deep', line(s, 'deep'), { depthMm: depth });
  }
  // Who is nearby?
  if ((t.steps & 7) === 0) {
    const q = antById(s, s.queenId);
    if (q && q.id !== a.id && q.path === a.path && Math.abs(q.pos - a.pos) < 12) {
      once(s, a, t, 'queen', 'nearQueen', line(s, 'queen'));
    }
    if (p.kind === PathKind.Chamber && s.brood.some((b) => b.path === a.path && Math.abs(b.s - a.pos) < 10)) {
      once(s, a, t, 'brood', 'nearBrood', line(s, 'brood'));
    }
    let crowd = 0;
    for (const o of s.ants) if (o !== a && o.path === a.path && Math.abs(o.pos - a.pos) < 5) crowd++;
    if (crowd >= 6 && t.steps - t.crowdAt > 600) {
      t.crowdAt = t.steps;
      emit(s, a, 'metAnts', line(s, 'crowd'), { count: crowd });
    }
  }
  // Pointing into solid soil for a while: she cannot dig through by herself.
  t.farSteps = t.far > 30 ? t.farSteps + 1 : 0;
  if (t.farSteps === 45) {
    t.said.delete('stuck');
    once(s, a, t, 'stuck', 'stuck', line(s, 'stuck'));
  }
}
