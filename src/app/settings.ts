import { SPEEDS } from '../sim/constants';

// Teacher settings. Saved in this browser, and every one can also be set from a
// link, so a teacher can hand out one URL that opens the sim the same way on
// every computer. Link values win over saved values, and are not saved.
//
//   ?start=story|new|big     skip the start screen (story = new queen with the narrated story)
//   &species=harvester|winter|fire|leafcutter
//   &habitat=wild|farm
//   &mode=k2                 the simple screen for young children
//   &rewind=off              hide rewind (no going back in time)
//   &tools=off               hide Drop food, Weather and Lead an ant
//   &narration=on            start with the sound on (the app always launches muted otherwise)
//   &maxspeed=15             fastest speed allowed: 1, 2, 5, 15 or 40
//   &stopday=60              pause the colony when it reaches this day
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
    const o = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings> & { narration?: boolean };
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
const off = (k: string) => params.get(k)?.toLowerCase() === 'off' || params.get(k) === '0' || params.get(k)?.toLowerCase() === 'false';

function fromLink(): Partial<Settings> {
  const o: Partial<Settings> = {};
  if (params.get('mode')?.toLowerCase() === 'k2') o.k2 = true;
  if (params.has('rewind')) o.rewind = !off('rewind');
  if (params.has('tools')) o.tools = !off('tools');
  if (params.has('narration')) o.sound = !off('narration');
  if (params.has('sound')) o.sound = !off('sound');
  if (params.has('outline')) o.outline = !off('outline');
  if (params.has('calm')) o.calm = !off('calm');
  const ms = Number(params.get('maxspeed'));
  if (ms && (SPEEDS as readonly number[]).includes(ms)) o.maxSpeed = ms;
  const sd = Number(params.get('stopday'));
  if (sd > 0) o.stopDay = Math.round(sd);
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
  const store = { ...saved(), ...changed };
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    /* private browsing */
  }
}

/** How to start, when a link asks to skip the start screen. */
export function linkStart(): LinkStart {
  const st = params.get('start')?.toLowerCase();
  const hb = params.get('habitat')?.toLowerCase();
  return {
    start: st === 'story' || st === 'new' || st === 'big' ? st : undefined,
    species: params.get('species')?.toLowerCase() ?? undefined,
    habitat: hb === 'farm' || hb === 'wild' ? hb : undefined,
  };
}

/** Highest speed index allowed by the teacher. */
export function maxSpeedIdx(): number {
  let i = SPEEDS.length - 1;
  while (i > 0 && SPEEDS[i] > current.maxSpeed) i--;
  return i;
}

/** A link that opens the sim with the given settings (for the teacher panel). */
export function settingsLink(base: string, s: Settings, start: LinkStart): string {
  const p = new URLSearchParams();
  if (start.start) p.set('start', start.start);
  if (start.species) p.set('species', start.species);
  if (start.habitat && start.habitat !== 'wild') p.set('habitat', start.habitat);
  if (s.k2) p.set('mode', 'k2');
  if (!s.rewind) p.set('rewind', 'off');
  if (!s.tools) p.set('tools', 'off');
  if (s.sound) p.set('sound', 'on');
  if (s.maxSpeed !== 40) p.set('maxspeed', String(s.maxSpeed));
  if (s.stopDay) p.set('stopday', String(s.stopDay));
  if (!s.outline) p.set('outline', 'off');
  if (s.calm) p.set('calm', 'on');
  const q = p.toString();
  return q ? `${base}?${q}` : base;
}
