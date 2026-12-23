import { SPEEDS } from '../sim/constants';
import { pref, setPref } from './prefs';

// Teacher settings. Saved in this browser, and every one can also be set from a
// link, so a teacher can hand out one URL that opens the sim the same way on
// every computer. Link values win over saved values, and are not saved. What a
// link leaves out keeps the value saved on that computer.
//
//   ?start=story|new|big     skip the start screen (story = new queen with the narrated story)
//   &species=harvester|winter|fire|leafcutter
//   &habitat=wild|farm
//   &mode=k2|full            the simple screen for young children, or the full one
//   &rewind=off              hide rewind (no going back in time)
//   &tools=off               hide Drop food, Weather and Lead an ant
//   &sound=on                start with the sound on (the app always launches muted otherwise; older links say narration=on)
//   &maxspeed=15             fastest speed allowed: 1, 2, 5, 15 or 40
//   &stopday=60              pause the colony when it reaches this day (0 = never)
//   &outline=off             no light rim around the ants
//   &calm=on                 steady light: no day and night (for light-sensitive viewers)

export interface Settings {
  /** Simple screen for K-2: fewer buttons, bigger text. */
  k2: boolean;
  rewind: boolean;
  tools: boolean;
  /** Start with the sound on. Off by default: the app launches muted. */
  sound: boolean;
  /** Fastest speed allowed, as a multiple (1, 2, 5, 15 or 40). */
  maxSpeed: number;
  /** Pause when the colony reaches this day (0 = never). */
  stopDay: number;
  /** High-visibility ants: a light rim so ants stand out on projectors and for colour-blind viewers. */
  outline: boolean;
  /** Steady light, no day and night flicker. Also on when the computer asks for reduced motion. */
  calm: boolean;
}

export const DEFAULTS: Settings = { k2: false, rewind: true, tools: true, sound: false, maxSpeed: 40, stopDay: 0, outline: true, calm: false };

const KEY = 'antTeacherSettings';

function saved(): Partial<Settings> {
  try {
    // Older saves kept 'narration' (on by default); it is ignored, so the app launches muted.
    const o = JSON.parse(pref(KEY) ?? '{}') as Partial<Settings> & { narration?: boolean };
    delete o.narration;
    return o;
  } catch {
    return {};
  }
}

export interface LinkStart {
  start?: 'story' | 'new' | 'big';
  species?: string;
  habitat?: 'wild' | 'farm';
}

const params = new URLSearchParams(location.search);
const param = (k: string) => params.get(k)?.toLowerCase();

/** Settings that a link turns on or off by their own name. */
const FLAGS = ['rewind', 'tools', 'sound', 'outline', 'calm'] as const;

function fromLink(): Partial<Settings> {
  const o: Partial<Settings> = {};
  const mode = param('mode');
  if (mode === 'k2' || mode === 'full') o.k2 = mode === 'k2';
  const isOn = (k: string) => !['off', '0', 'false'].includes(param(k)!);
  if (params.has('narration')) o.sound = isOn('narration');
  for (const k of FLAGS) if (params.has(k)) o[k] = isOn(k);
  const ms = Number(params.get('maxspeed'));
  if (ms && (SPEEDS as readonly number[]).includes(ms)) o.maxSpeed = ms;
  const sd = Number(params.get('stopday') ?? NaN);
  if (sd >= 0) o.stopDay = Math.round(sd);
  return o;
}

let current: Settings = { ...DEFAULTS, ...saved(), ...fromLink() };

export function settings(): Settings {
  return current;
}

/**
 * The settings in `next` that differ from `cur`. The teacher panel sends the
 * whole form, which also holds values that came from the link; only the ones
 * the teacher actually changed may be saved.
 */
export function changedSettings(cur: Settings, next: Partial<Settings>): Partial<Settings> {
  const out: Partial<Settings> = {};
  for (const k of Object.keys(next) as (keyof Settings)[]) {
    if (next[k] !== undefined && next[k] !== cur[k]) (out as Record<string, unknown>)[k] = next[k];
  }
  return out;
}

/** Change and save settings from the teacher panel. Values that came from the link stay unsaved unless changed. */
export function saveSettings(next: Partial<Settings>): void {
  const changed = changedSettings(current, next);
  current = { ...current, ...next };
  if (!Object.keys(changed).length) return;
  setPref(KEY, JSON.stringify({ ...saved(), ...changed }));
}

/** Back to the defaults, also for what is saved on this computer but hidden by a link. */
export function resetSettings(): void {
  current = { ...DEFAULTS };
  setPref(KEY, '{}');
}

/** How to start, when a link asks to skip the start screen. */
export function linkStart(): LinkStart {
  const st = param('start');
  const hb = param('habitat');
  return {
    start: st === 'story' || st === 'new' || st === 'big' ? st : undefined,
    species: param('species'),
    habitat: hb === 'farm' || hb === 'wild' ? hb : undefined,
  };
}

function speedIdxUpTo(max: number): number {
  let i = SPEEDS.length - 1;
  while (i > 0 && SPEEDS[i] > max) i--;
  return i;
}
/** Highest speed index the teacher allows. Story mode uses it between chapters. */
export function maxSpeedIdx(): number {
  return speedIdxUpTo(current.maxSpeed);
}
/** Highest speed index the class can choose: the simple K-2 screen stops at 5x. */
export function maxPickIdx(): number {
  return speedIdxUpTo(current.k2 ? Math.min(5, current.maxSpeed) : current.maxSpeed);
}
/** Looking back at past days is left out of the K-2 screen, or by the teacher. */
export function canRewind(): boolean {
  return current.rewind && !current.k2;
}

/**
 * A link that opens the sim with the given settings (for the teacher panel). It
 * names every setting, so that a choice saved on a shared computer does not
 * change the lesson. Only a calm screen that is off here is left out: a student
 * who needs it on their computer keeps it.
 */
export function settingsLink(base: string, s: Settings, start: LinkStart): string {
  const p = new URLSearchParams();
  if (start.start) p.set('start', start.start);
  if (start.species) p.set('species', start.species);
  if (start.habitat && start.habitat !== 'wild') p.set('habitat', start.habitat);
  p.set('mode', s.k2 ? 'k2' : 'full');
  for (const k of FLAGS) if (k !== 'calm' || s.calm) p.set(k, s[k] ? 'on' : 'off');
  p.set('maxspeed', String(s.maxSpeed));
  p.set('stopday', String(s.stopDay));
  return `${base}?${p}`;
}
