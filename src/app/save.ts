import { STATE_VERSION, dayOf, tick } from '../sim/sim';
import { sp, SPECIES } from '../sim/species';
import type { SimState } from '../sim/types';
import type { Snapshot } from './history';

// Saving. The colony in use autosaves to IndexedDB (in the browser, or the
// desktop app's own storage), so a class can close the computer and carry on
// next lesson. Colonies are never thrown away silently:
//  - a colony is only written over by a newer save of itself. When another one
//    takes its place (a new colony, a class link, a second window), the same
//    step moves it to "Saved colonies",
//  - a save that fails changes nothing, and the class is told,
//  - saves from older versions of the app are upgraded, not dropped,
//  - any colony can be saved to a file and opened on another computer.

const DB = 'ant-colony-sim';
const STORE = 'saves';
const CURRENT = 'current';
/** Whose save CURRENT is (id, window and time), so that a save need not read the whole colony back. */
const OWNER = 'owner';
const REWIND = 'rewind';
const SLOT = 'slot:';
/** Saved colonies kept per computer; the oldest goes when there are more. */
export const MAX_SLOTS = 24;

export interface Saved {
  savedAt: number;
  state: SimState;
  /** Shown in lists, like "Florida harvester ant, day 42". */
  name?: string;
  /** Which colony this is: all saves of one colony share it (saves from before 0.9.1 have none). */
  id?: string;
  /** Where it was read from. */
  key?: string;
}
interface Owner { id: string; window: string; savedAt: number }

export interface SlotInfo {
  key: string;
  name: string;
  savedAt: number;
}

/** The database, opened once and kept open: a save made while the page closes has no time to open it. */
let db: Promise<IDBDatabase> | null = null;
function open(): Promise<IDBDatabase> {
  db ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => {
      req.result.onclose = () => (db = null);
      req.result.onversionchange = () => { req.result.close(); db = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => { db = null; throw e; });
  return db;
}

/** Work with the store in one step that is done completely or not at all. */
async function inStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const tx = (await open()).transaction(STORE, mode);
  return new Promise<T>((resolve, reject) => {
    const req = run(tx.objectStore(STORE));
    tx.oncomplete = () => resolve(req ? req.result : (undefined as T));
    // A full disk ends the transaction with "abort", not "error".
    tx.onabort = tx.onerror = () => reject(tx.error);
  });
}

const get = <T>(key: string) => inStore<T | undefined>('readonly', (st) => st.get(key));
const del = (key: string) => inStore('readwrite', (st) => st.delete(key));

/** The saved colonies' records, newest first. Their names are "slot:<time saved>-<colony id>". */
function slotsIn(keys: IDBValidKey[]): string[] {
  const savedAt = (k: string) => Number(k.slice(SLOT.length).split('-')[0]) || 0;
  return keys.map(String).filter((k) => k.startsWith(SLOT)).sort((a, b) => savedAt(b) - savedAt(a));
}
const slotId = (key: string) => key.slice(key.indexOf('-') + 1);
const slotKeys = async () => slotsIn(await inStore('readonly', (st) => st.getAllKeys()));

/** A short name for lists and file names: "Winter ant, day 42" or "Winter ant farm, day 42". */
export function colonyName(s: SimState): string {
  return `${sp(s).common}${s.world.farm ? ' farm' : ''}, day ${dayOf(s)}`;
}

/** The colony without what is rebuilt after loading: soil water settles within a day. */
function persistent(s: SimState): SimState {
  return { ...s, soil: undefined };
}

/** Whether every part the simulation counts on is there. A damaged or hand-edited file must not reach the screen. */
function complete(s: SimState): boolean {
  const { world: w, paths } = s;
  const numbers = (...xs: unknown[]) => xs.every(Number.isFinite);
  const onPath = (i: number) => Number.isInteger(i) && i >= 0 && i < paths.length;
  return s.species in SPECIES
    && numbers(s.tick, s.seed, s.scale, s.rng?.s, s.startDoy, s.startYear, s.entranceX, s.nextId, s.queenId, w.seed, w.gen)
    && [w.chunks, w.mound, s.seeds, s.pher, s.pherT].every((m) => m instanceof Map)
    && [paths, s.brood, s.series, s.midden, s.events, s.history, s.drops, s.falling].every(Array.isArray)
    && paths.length > 0
    && paths.every((p, i) => p.id === i && numbers(p.dug, p.planned, p.seeds, ...p.xs, ...p.ys) && p.xs.length === p.ys.length && p.dug <= p.xs.length)
    && s.ants.every((a) => numbers(a.id, a.caste, a.born, a.sz) && (a.path < 0 || (onPath(a.path) && onPath(a.tp))))
    && s.brood.every((b) => numbers(b.id, b.stage, b.age, b.s) && onPath(b.path))
    && s.events.every((e) => numbers(e.day) && typeof e.text === 'string')
    && s.history.every((h) => numbers(h.day, h.workers, h.brood, h.seeds, h.depth));
}

/**
 * Bring a save from an older version of the app up to date: fill in the parts
 * added since version 1. (Raise STATE_VERSION when older apps could not run a
 * new save, for example one with a new kind of ant.)
 * Returns null for a save that is damaged or made by a newer app than this one.
 */
export function migrateState(s: SimState): SimState | null {
  if (!s || typeof s !== 'object' || !s.world || !Array.isArray(s.ants)) return null;
  const v = s.version ?? 1;
  if (v > STATE_VERSION) return null;
  s.species ??= 'harvester';
  s.scale ??= 1;
  for (const a of s.ants) a.sz ??= 1;
  s.flags ??= {};
  s.events ??= [];
  s.history ??= [];
  s.totals ??= { born: 0, died: 0, seedsGathered: 0, flights: 0 };
  s.drops ??= [];
  s.falling ??= [];
  s.weather ??= 'auto';
  s.version = STATE_VERSION;
  try {
    return complete(s) ? persistent(s) : null;
  } catch {
    return null; // a part that is missing altogether
  }
}

// --- The colony on screen -----------------------------------------------------

const newId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const idOf = (v: Saved) => v.id ?? `old${v.savedAt}`;
const WINDOW = newId();
/** The colony on screen in this window: its id, when it was last saved or loaded, and the slot it was opened from. */
let mine = { id: newId(), at: 0, slot: '' };

/** From now on the saves are of this colony: one that was loaded, or a new one. */
export function follow(saved?: Saved): void {
  mine = saved ? { id: idOf(saved), at: saved.savedAt, slot: saved.key?.startsWith(SLOT) ? saved.key : '' } : { id: newId(), at: 0, slot: '' };
}

/** A colony that has not lived through a day since it was started is not worth a place in the list. */
export function worthKeeping(s: SimState): boolean {
  return (s.history?.length ?? 2) > 1;
}

/** What a saved colony is called in lists, whatever state it is in. */
function nameOf(v: Saved): string {
  if (v.name) return v.name;
  return v.state.species in SPECIES ? colonyName(v.state) : 'Ant colony';
}

/** Save the colony on screen. False if it could not be stored; then the older save is still there. */
export async function saveColony(s: SimState): Promise<boolean> {
  const me = mine;
  const savedAt = Date.now();
  const write = () => inStore('readwrite', (st) => {
    const owner = st.get(OWNER) as IDBRequest<Owner | undefined>;
    owner.onsuccess = () => {
      const o = owner.result;
      // Another window carried on with this same colony: from here on they are two colonies.
      if (o && o.id === me.id && o.window !== WINDOW && o.savedAt > me.at) me.id = newId();
      if (o?.id === me.id) { replace(st, me, s, savedAt); return; }
      const old = st.get(CURRENT) as IDBRequest<Saved | undefined>;
      old.onsuccess = () => {
        const v = old.result;
        if (v?.state && idOf(v) !== me.id) {
          if (worthKeeping(v.state)) st.put({ ...v, id: idOf(v), name: nameOf(v) }, `${SLOT}${v.savedAt}-${idOf(v)}`);
          st.delete(REWIND); // the other colony's days
        }
        replace(st, me, s, savedAt);
      };
    };
  });
  try {
    // No room: the rewind days are the first thing to let go.
    await write().catch(async () => { await del(REWIND); await write(); });
    me.at = savedAt;
    return true;
  } catch (e) {
    console.warn('The colony could not be saved', e);
    return false;
  }
}

/** Store the colony on screen as the current one, and tidy the list of saved colonies. */
function replace(st: IDBObjectStore, me: typeof mine, s: SimState, savedAt: number): void {
  st.put({ id: me.id, savedAt, state: persistent(s), name: colonyName(s) } satisfies Saved, CURRENT);
  st.put({ id: me.id, window: WINDOW, savedAt } satisfies Owner, OWNER);
  const all = st.getAllKeys();
  all.onsuccess = () => {
    const seen = new Set([me.id]);
    let kept = 0;
    for (const key of slotsIn(all.result)) {
      // Gone from the list: the colony now on screen, older saves of a listed colony, and the oldest past the limit.
      if (key === me.slot || seen.has(slotId(key)) || kept >= MAX_SLOTS) st.delete(key);
      else { seen.add(slotId(key)); kept++; }
    }
  };
}

export function loadColony(): Promise<Saved | null> {
  return loadSlot(CURRENT);
}

// Rewind days kept between lessons. Up to 12 past days of the colony in use are
// stored in one record, so soil that did not change between days is stored once.
interface RewindRecord { id?: string; seed: number; species: string; snaps: Snapshot[] }

export async function saveRewind(s: SimState, snaps: Snapshot[]): Promise<void> {
  try {
    const record: RewindRecord = { id: mine.id, seed: s.seed, species: s.species, snaps };
    await inStore('readwrite', (st) => st.put(record, REWIND));
  } catch {
    /* storage full or private browsing: rewind just starts from today next time */
  }
}

/** The stored rewind days, if they belong to this colony. */
export async function loadRewind(s: SimState): Promise<Snapshot[]> {
  try {
    const r = await get<RewindRecord>(REWIND);
    if (!r || r.seed !== s.seed || r.species !== s.species || (r.id && r.id !== mine.id)) return [];
    return r.snaps
      .filter((sn) => sn.tick <= s.tick)
      .map((sn) => ({ tick: sn.tick, state: migrateState(sn.state) }))
      .filter((sn): sn is Snapshot => !!sn.state);
  } catch {
    return [];
  }
}

export async function countSlots(): Promise<number> {
  try {
    return (await slotKeys()).length;
  } catch {
    return 0;
  }
}

/** The saved colonies, newest first. */
export async function listSlots(): Promise<SlotInfo[]> {
  try {
    const out: SlotInfo[] = [];
    for (const key of await slotKeys()) {
      const v = await get<Saved>(key);
      if (v?.state) out.push({ key, name: nameOf(v), savedAt: v.savedAt });
    }
    return out;
  } catch {
    return [];
  }
}

export async function loadSlot(key: string): Promise<Saved | null> {
  try {
    const v = await get<Saved>(key);
    if (!v) return null;
    const state = migrateState(v.state);
    return state ? { ...v, state, key } : null;
  } catch {
    return null;
  }
}

export async function deleteSlot(key: string): Promise<void> {
  try {
    await del(key);
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Colony files: move a colony between computers, or keep a backup.
// ---------------------------------------------------------------------------

const FILE_KIND = 'ant-colony-sim';

function encode(_k: string, v: unknown): unknown {
  if (v instanceof Map) return { $map: [...v.entries()] };
  if (ArrayBuffer.isView(v) && !(v instanceof DataView)) {
    const bytes = new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { $ta: v.constructor.name, b64: btoa(bin) };
  }
  return v;
}

const TYPED: Record<string, new (b: ArrayBuffer) => ArrayBufferView> = {
  Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array,
};

function decode(_k: string, v: unknown): unknown {
  if (v && typeof v === 'object') {
    const o = v as { $map?: [unknown, unknown][]; $ta?: string; b64?: string };
    if (o.$map) return new Map(o.$map);
    if (o.$ta && typeof o.b64 === 'string' && TYPED[o.$ta]) {
      const bin = atob(o.b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TYPED[o.$ta](bytes.buffer);
    }
  }
  return v;
}

/** The colony as a JSON file. (Older gzip-compressed files still open.) */
export async function colonyFile(s: SimState): Promise<Blob> {
  const json = JSON.stringify({ kind: FILE_KIND, savedAt: Date.now(), name: colonyName(s), state: persistent(s) }, encode);
  return new Blob([json], { type: 'application/json' });
}

export async function readColonyFile(file: Blob): Promise<Saved | 'newer' | null> {
  try {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    const gz = head[0] === 0x1f && head[1] === 0x8b;
    const text = gz ? await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text() : await file.text();
    const o = JSON.parse(text, decode) as { kind?: string; state?: SimState };
    if (o.kind !== FILE_KIND || !o.state) return null;
    if ((o.state.version ?? 1) > STATE_VERSION) return 'newer';
    const state = migrateState(o.state);
    if (!state) return null;
    // Try it out on a copy first: a file that cannot run must not replace the colony in use.
    const copy = structuredClone(state);
    for (let i = 0; i < 20; i++) tick(copy);
    return { savedAt: Date.now(), state };
  } catch {
    return null;
  }
}

type SaveFn = (r: { filename: string; data: Blob }) => Promise<unknown>;

/** The Claude artifact viewer's download helper, when the app runs inside it. */
async function viewerDownloads(): Promise<{ save: SaveFn } | null> {
  const use = (window as unknown as { claude?: { use?: (n: string) => Promise<unknown> } }).claude?.use;
  if (typeof use !== 'function') return null;
  try {
    return (await use('downloads')) as { save: SaveFn } | null;
  } catch {
    return null;
  }
}

/**
 * Download a colony file, named after the colony. Returns false if the
 * download could not be offered (for example, the viewer said no).
 */
export async function downloadColony(s: SimState): Promise<boolean> {
  const blob = await colonyFile(s);
  return saveBlob(fileSafe(colonyName(s), 'ant-colony-') + '.json', blob);
}

/** A file name made from a colony name: "ant-colony-harvester-day-42". */
export function fileSafe(name: string, prefix = ''): string {
  return prefix + name.replace(/[^\w ,-]+/g, '').replace(/[ ,]+/g, '-').toLowerCase();
}

/** Save a file for the class: through the Claude viewer when the sim runs inside it, else a normal browser download. */
export async function saveBlob(filename: string, blob: Blob): Promise<boolean> {
  const dl = await viewerDownloads();
  if (dl) {
    try {
      await dl.save({ filename, data: blob });
      return true;
    } catch {
      return false;
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  return true;
}
