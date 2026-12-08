import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { chambers } from '../src/sim/nest';
import { antXY, bigColony, bioDoy, calendarDate, dayOfYear, countWorkers, newColony, tick } from '../src/sim/sim';
import { PathKind, type SimState } from '../src/sim/types';
import { CHUNK } from '../src/sim/constants';
import { keyToChunk, moundHeight } from '../src/sim/world';

function runDays(s: SimState, days: number) {
  for (let i = 0; i < days * TICKS_PER_DAY; i++) tick(s);
}

/** Every dug cell, every ant and every crumb of food stays inside the frame. */
function expectInsideFrame(s: SimState) {
  const f = s.world.farm!;
  for (const [k, c] of s.world.chunks) {
    const [cx, cy] = keyToChunk(k);
    for (let i = 0; i < c.data.length; i++) {
      if (!c.data[i]) continue;
      const x = cx * CHUNK + (i % CHUNK);
      const y = cy * CHUNK + Math.floor(i / CHUNK);
      expect(x).toBeGreaterThanOrEqual(f.x0);
      expect(x).toBeLessThan(f.x1);
      expect(y).toBeLessThan(f.floor);
      expect(y).toBeGreaterThan(f.lid);
    }
  }
  const p = { x: 0, y: 0, ang: 0 };
  for (const a of s.ants) {
    antXY(s, a, p);
    expect(p.x).toBeGreaterThanOrEqual(f.x0 - 1);
    expect(p.x).toBeLessThanOrEqual(f.x1 + 1);
    expect(p.y).toBeGreaterThanOrEqual(f.lid - 1);
    expect(p.y).toBeLessThanOrEqual(f.floor);
  }
  for (const arr of s.seeds.values()) for (const x of arr) {
    expect(x).toBeGreaterThanOrEqual(f.x0);
    expect(x).toBeLessThan(f.x1);
  }
  for (let x = f.x0 - 200; x < f.x1 + 200; x++) {
    const h = moundHeight(s.world, x);
    if (x < f.x0 || x >= f.x1) expect(h).toBe(0);
    else expect(h).toBeLessThan(-f.lid);
  }
  for (const path of s.paths) {
    if (path.kind === PathKind.Surface) continue;
    for (let i = 0; i < path.dug; i++) expect(path.ys[i]).toBeLessThan(f.floor);
  }
}

describe('ant farm', () => {
  it('a new queen founds a nest that stays inside the frame', () => {
    const s = newColony(5, 'harvester', 'farm');
    runDays(s, 140);
    expect(s.founded).toBe(true);
    expect(countWorkers(s)).toBeGreaterThan(5);
    expectInsideFrame(s);
  }, 120_000);

  for (const id of ['harvester', 'winter', 'fire', 'leafcutter'] as const) {
    it(`${id}: a big farm colony fills the farm but not past the glass`, () => {
      const s = bigColony(11, id, undefined, 'farm');
      // 1,200 workers is a young colony for fire ants and leafcutters, with only a few rooms.
      expect(chambers(s).length).toBeGreaterThan(id === 'harvester' || id === 'winter' ? 3 : 0);
      const w0 = countWorkers(s);
      runDays(s, 4);
      expect(countWorkers(s)).toBeGreaterThan(w0 * 0.7);
      expectInsideFrame(s);
    }, 120_000);
  }

  it('a farm started today shows today on the desk clock', () => {
    const s = newColony(5, 'harvester', 'farm', new Date(2026, 11, 8, 10, 44));
    expect(calendarDate(s)).toEqual({ year: 2026, month: 11, day: 8, weekday: 2 });
    runDays(s, 30);
    expect(calendarDate(s)).toEqual({ year: 2027, month: 0, day: 7, weekday: 4 });
  });

  it('indoors there is no winter: a queen started in December raises workers by spring', () => {
    const s = newColony(5, 'harvester', 'farm', new Date(2026, 11, 8));
    runDays(s, 90);
    expect(countWorkers(s)).toBeGreaterThan(5);
  }, 120_000);

  it('winter ants keep their own yearly cycle in a farm', () => {
    const s = newColony(5, 'winter', 'farm', new Date(2026, 11, 8));
    expect(bioDoy(s)).toBe(dayOfYear(s));
    const h = newColony(5, 'harvester', 'farm', new Date(2026, 11, 8));
    expect(bioDoy(h)).not.toBe(dayOfYear(h));
  });

  it('wild colonies are unchanged (no frame)', () => {
    expect(bigColony(7).world.farm).toBeUndefined();
  });
});
