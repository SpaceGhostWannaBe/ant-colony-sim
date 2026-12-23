import 'fake-indexeddb/auto';
import { IDBFactory, IDBObjectStore } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { newColony, tick } from '../src/sim/sim';
import type { SimState } from '../src/sim/types';

// Colonies on this computer: whatever happens, a colony that lived is never lost.

type Save = typeof import('../src/app/save');

/** The app in a new window (or opened again later): it shares only the storage. */
async function open(): Promise<Save> {
  vi.resetModules();
  return import('../src/app/save');
}

/** A colony a few days old. */
function grown(seed: number, days = 2): SimState {
  const s = newColony(seed);
  for (let i = 0; i < days * TICKS_PER_DAY; i++) tick(s);
  return s;
}
const seeds = async (app: Save) => {
  const slots = await app.listSlots();
  return Promise.all(slots.map(async (sl) => (await app.loadSlot(sl.key))!.state.seed));
};

beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
afterEach(() => { vi.restoreAllMocks(); });

describe('colonies on this computer', () => {
  it('keeps the old colony when a new one starts, and carries on with the last one', async () => {
    const a = await open();
    a.follow();
    expect(await a.saveColony(grown(1))).toBe(true);
    a.follow();
    expect(await a.saveColony(grown(2))).toBe(true);
    expect(await seeds(a)).toEqual([1]);
    const later = await open();
    const last = (await later.loadColony())!;
    expect(last.state.seed).toBe(2);
    later.follow(last);
    await later.saveColony(last.state);
    expect(await seeds(later)).toEqual([1]);
  });

  it('does not fill the list with colonies that never lived a day', async () => {
    const a = await open();
    a.follow();
    await a.saveColony(grown(1));
    for (let i = 0; i < a.MAX_SLOTS + 5; i++) {
      a.follow();
      await a.saveColony(newColony(100 + i));
    }
    expect(await seeds(a)).toEqual([1]);
  });

  it('swaps places when a colony from the list is opened', async () => {
    const a = await open();
    for (const seed of [1, 2, 3]) {
      a.follow();
      await a.saveColony(grown(seed));
    }
    const [two] = await a.listSlots();
    const v = (await a.loadSlot(two.key))!;
    expect(v.state.seed).toBe(2);
    a.follow(v);
    expect((await seeds(a)).sort()).toEqual([1, 2]); // still in the list until it is stored again
    await a.saveColony(v.state);
    expect((await seeds(a)).sort()).toEqual([1, 3]);
    expect((await a.loadColony())!.state.seed).toBe(2);
  });

  it('changes nothing when a save fails', async () => {
    const a = await open();
    a.follow();
    await a.saveColony(grown(1));
    a.follow();
    const put = IDBObjectStore.prototype.put;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, v: unknown, key?: IDBValidKey) {
      if (key === 'current') throw new DOMException('full', 'QuotaExceededError');
      return put.call(this, v, key);
    });
    expect(await a.saveColony(grown(2))).toBe(false);
    vi.restoreAllMocks();
    expect((await a.loadColony())!.state.seed).toBe(1);
    expect(await seeds(a)).toEqual([]);
  });

  it('keeps both when two windows carry on with the same colony', async () => {
    const a = await open();
    a.follow();
    await a.saveColony(grown(1));
    const [w1, w2] = [await open(), await open()];
    const [c1, c2] = [(await w1.loadColony())!, (await w2.loadColony())!];
    w1.follow(c1);
    w2.follow(c2);
    c1.state.events.push({ day: 2, text: 'one', kind: 'info' });
    c2.state.events.push({ day: 2, text: 'two', kind: 'info' });
    await w1.saveColony(c1.state);
    await new Promise((r) => setTimeout(r, 5));
    await w2.saveColony(c2.state);
    await new Promise((r) => setTimeout(r, 5));
    await w1.saveColony(c1.state);
    const last = (s: SimState) => s.events[s.events.length - 1].text;
    const all = await Promise.all((await a.listSlots()).map(async (sl) => last((await a.loadSlot(sl.key))!.state)));
    expect([last((await a.loadColony())!.state), ...all].sort()).toEqual(['one', 'two']);
  });

  it('stays usable when the last save is damaged', async () => {
    const a = await open();
    a.follow();
    const bad = grown(1);
    await a.saveColony({ ...bad, species: 'dragon' as SimState['species'] }).catch(() => false);
    await a.saveColony({ ...bad, paths: [] });
    expect(await a.loadColony()).toBeNull();
    a.follow();
    expect(await a.saveColony(grown(2))).toBe(true);
    expect((await a.loadColony())!.state.seed).toBe(2);
  });
});
