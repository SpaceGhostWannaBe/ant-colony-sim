import { STATE_VERSION, dayOf } from '../sim/sim';
import { sp } from '../sim/species';
import type { SimState } from '../sim/types';
import type { Snapshot } from './history';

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
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** Run one request against the store and wait until it is safely done. */
async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = run(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result);
      // A full disk ends the transaction with "abort", not "error".
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const put = (key: string, v: unknown) => withStore('readwrite', (st) => st.put(v, key));
const get = <T>(key: string) => withStore<T | undefined>('readonly', (st) => st.get(key));
const del = (key: string) => withStore('readwrite', (st) => st.delete(key));

/** Names of the saved colonies' records, newest first (the time saved is part of the name). */
async function slotKeys(): Promise<string[]> {
  const keys = (await withStore('readonly', (st) => st.getAllKeys())).map(String).filter((k) => k.startsWith(SLOT));
  const savedAt = (k: string) => Number(k.slice(SLOT.length).split('-')[0]) || 0;
  return keys.sort((a, b) => savedAt(b) - savedAt(a));
}

/** A short name for lists and file names: "Winter ant, day 42" or "Winter ant farm, day 42". */
export function colonyName(s: SimState): string {
  return `${sp(s).common}${s.world.farm ? ' farm' : ''}, day ${dayOf(s)}`;
}

/** The colony without what is rebuilt after loading: soil water settles within a day, and nobody is being led. */
function persistent(s: SimState): SimState {
  return { ...s, soil: undefined, guide: undefined };
}

/**
 * Bring a save from an older version of the app up to date: fill in the parts
 * added since version 1.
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
  s.version = STATE_VERSION;
  return persistent(s);
}

export async function saveColony(s: SimState): Promise<void> {
  try {
    await put(CURRENT, { savedAt: Date.now(), state: persistent(s), name: colonyName(s) } satisfies Saved);
  } catch (e) {
    console.warn('Autosave failed', e);
  }
}

export function loadColony(): Promise<Saved | null> {
  return loadSlot(CURRENT);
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
interface RewindRecord { seed: number; species: string; snaps: Snapshot[] }

export async function saveRewind(s: SimState, snaps: Snapshot[]): Promise<void> {
  try {
    await put(REWIND, { seed: s.seed, species: s.species, snaps } satisfies RewindRecord);
  } catch {
    /* storage full or private browsing: rewind just starts from today next time */
  }
}

/** The stored rewind days, if they belong to this colony. */
export async function loadRewind(s: SimState): Promise<Snapshot[]> {
  try {
    const r = await get<RewindRecord>(REWIND);
    if (!r || r.seed !== s.seed || r.species !== s.species) return [];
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
      if (v?.state) out.push({ key, name: v.name ?? colonyName(v.state), savedAt: v.savedAt });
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
  for (const key of (await slotKeys()).slice(MAX_SLOTS)) await del(key);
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
