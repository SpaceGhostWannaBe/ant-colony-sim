import { STATE_VERSION, dayOf } from '../sim/sim';
import { sp } from '../sim/species';
import type { SimState } from '../sim/types';

// Saving. The colony in use autosaves to IndexedDB (in the browser, or the
// desktop app's own storage), so a class can close the computer and carry on
// next lesson. Colonies are never thrown away silently:
//  - starting a new colony moves the old one to "Saved colonies",
//  - saves from older versions of the app are upgraded, not dropped,
//  - any colony can be saved to a file and opened on another computer.

const DB = 'ant-colony-sim';
const STORE = 'saves';
const CURRENT = 'current';
const SLOT = 'slot:';
/** Saved colonies kept per computer; the oldest goes when there are more. */
export const MAX_SLOTS = 24;

export interface Saved {
  savedAt: number;
  state: SimState;
  /** Shown in lists, like "Florida harvester ant, day 42". */
  name?: string;
}

export interface SlotInfo {
  key: string;
  name: string;
  savedAt: number;
  day: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function put(key: string, v: unknown): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(v, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function get<T>(key: string): Promise<T | undefined> {
  const db = await open();
  const v = await new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return v;
}

async function del(key: string): Promise<void> {
  const db = await open();
  await new Promise<void>((resolve) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => resolve();
  });
  db.close();
}

async function keys(): Promise<string[]> {
  const db = await open();
  const v = await new Promise<string[]>((resolve) => {
    const tx = db.transaction(STORE, 'readonly');
    const req = tx.objectStore(STORE).getAllKeys();
    req.onsuccess = () => resolve(req.result.map(String));
    req.onerror = () => resolve([]);
  });
  db.close();
  return v;
}

/** A short name for lists and file names: "Winter ant, day 42" or "Winter ant farm, day 42". */
export function colonyName(s: SimState): string {
  return `${sp(s).common}${s.world.farm ? ' farm' : ''}, day ${dayOf(s)}`;
}

/**
 * Bring a save from an older version of the app up to date. Every field added
 * since version 1 is optional, so old saves only need missing parts filled in.
 * Returns null for a save made by a newer app than this one.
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
  s.guide = undefined;
  // Soil water is rebuilt from scratch; it settles within a day.
  s.soil = undefined;
  s.version = STATE_VERSION;
  return s;
}

export async function saveColony(s: SimState): Promise<void> {
  try {
    await put(CURRENT, { savedAt: Date.now(), state: s, name: colonyName(s) } satisfies Saved);
  } catch (e) {
    console.warn('Autosave failed', e);
  }
}

export async function loadColony(): Promise<Saved | null> {
  try {
    const v = await get<Saved>(CURRENT);
    if (!v) return null;
    const state = migrateState(v.state);
    return state ? { ...v, state } : null;
  } catch {
    return null;
  }
}

/** Move the colony in use to the saved list (used before starting a new one). */
export async function archiveCurrent(): Promise<void> {
  try {
    const v = await get<Saved>(CURRENT);
    if (v?.state) {
      await put(SLOT + v.savedAt + '-' + Math.floor(Math.random() * 1e6), { ...v, name: v.name ?? colonyName(v.state) });
      await trimSlots();
    }
    await del(CURRENT);
    await del(REWIND);
  } catch {
    /* ignore */
  }
}

// Rewind days kept between lessons. Up to 12 past days of the colony in use are
// stored in one record, so soil that did not change between days is stored once.
const REWIND = 'rewind';
interface RewindRecord { seed: number; species: string; snaps: { tick: number; state: SimState }[] }

export async function saveRewind(s: SimState, snaps: { tick: number; state: SimState }[]): Promise<void> {
  try {
    await put(REWIND, { seed: s.seed, species: s.species, snaps } satisfies RewindRecord);
  } catch {
    /* storage full or private browsing: rewind just starts from today next time */
  }
}

/** The stored rewind days, if they belong to this colony. */
export async function loadRewind(s: SimState): Promise<{ tick: number; state: SimState }[]> {
  try {
    const r = await get<RewindRecord>(REWIND);
    if (!r || r.seed !== s.seed || r.species !== s.species) return [];
    return r.snaps
      .filter((sn) => sn.tick <= s.tick)
      .map((sn) => ({ tick: sn.tick, state: migrateState(sn.state) }))
      .filter((sn): sn is { tick: number; state: SimState } => !!sn.state);
  } catch {
    return [];
  }
}

/** Keep a named copy of a colony without changing the one in use. */
export async function saveCopy(s: SimState, name = colonyName(s)): Promise<void> {
  await put(SLOT + Date.now() + '-' + Math.floor(Math.random() * 1e6), { savedAt: Date.now(), state: s, name } satisfies Saved);
  await trimSlots();
}

export async function listSlots(): Promise<SlotInfo[]> {
  try {
    const out: SlotInfo[] = [];
    for (const k of await keys()) {
      if (!k.startsWith(SLOT)) continue;
      const v = await get<Saved>(k);
      if (!v?.state) continue;
      out.push({ key: k, name: v.name ?? colonyName(v.state), savedAt: v.savedAt, day: dayOf(v.state) });
    }
    return out.sort((a, b) => b.savedAt - a.savedAt);
  } catch {
    return [];
  }
}

export async function loadSlot(key: string): Promise<Saved | null> {
  try {
    const v = await get<Saved>(key);
    if (!v) return null;
    const state = migrateState(v.state);
    return state ? { ...v, state } : null;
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

async function trimSlots(): Promise<void> {
  const all = await listSlots();
  for (const s of all.slice(MAX_SLOTS)) await del(s.key);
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
  const { soil: _soil, guide: _guide, ...rest } = s;
  void _soil; void _guide;
  const json = JSON.stringify({ kind: FILE_KIND, savedAt: Date.now(), name: colonyName(s), state: rest }, encode);
  return new Blob([json], { type: 'application/json' });
}

export async function readColonyFile(file: Blob): Promise<Saved | 'newer' | null> {
  try {
    const head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    const gz = head[0] === 0x1f && head[1] === 0x8b;
    const text = gz ? await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text() : await file.text();
    const o = JSON.parse(text, decode) as { kind?: string; savedAt?: number; name?: string; state?: SimState };
    if (o.kind !== FILE_KIND || !o.state) return null;
    if ((o.state.version ?? 1) > STATE_VERSION) return 'newer';
    const state = migrateState(o.state);
    return state ? { savedAt: o.savedAt ?? Date.now(), state, name: o.name } : null;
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
