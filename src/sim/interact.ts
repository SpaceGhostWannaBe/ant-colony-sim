// Things the class can do to the colony: drop food, change the weather, and
// lead one ant around with the mouse.

import { randInt } from './rng';
import {
  addSeed, antById, becomeIdle, canForage, dropCarried, forageRange, goTo, log, step,
  surfaceTarget,
} from './sim';
import { sp } from './species';
import { Carry, PathKind, Task, type Ant, type SimState, type Weather } from './types';
import { groundY } from './world';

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
  return true;
}

/** The nest point nearest to the mouse that an ant can walk to. */
export function nearestSpot(s: SimState, wx: number, wy: number): { path: number; idx: number } {
  const gx = Math.round(wx);
  const ground = groundY(s.world, gx);
  if (wy <= ground + 4) return { path: 0, idx: gx };
  let best = { path: 0, idx: gx };
  let bd = (wy - ground) * (wy - ground) * 1.5; // the surface is an option too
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
  const t = nearestSpot(s, wx, wy);
  s.guide.tp = t.path;
  s.guide.ti = t.idx;
}

/** Walk the led ant one step toward the mouse. */
export function guideStep(s: SimState): void {
  const g = s.guide;
  if (!g) return;
  const a = antById(s, g.id);
  if (!a || !canGuide(s, a)) { s.guide = undefined; return; }
  goTo(a, g.tp, g.ti);
  step(s, a);
}

/** Let go: the ant picks up her normal life where it makes sense. */
export function endGuide(s: SimState): void {
  const g = s.guide;
  s.guide = undefined;
  if (!g) return;
  const a = antById(s, g.id);
  if (!a || a.task === Task.Dead) return;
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
