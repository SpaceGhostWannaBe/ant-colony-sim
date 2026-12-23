import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { chambers, nestDepth, roomRadius } from '../src/sim/nest';
import { bigColony, countWorkers, dayOfYear, derived, invalidateDerived, newColony, tick } from '../src/sim/sim';
import { SPECIES } from '../src/sim/species';
import { Role, type SimState } from '../src/sim/types';
import { isOpen } from '../src/sim/world';

function runDays(s: SimState, days: number) {
  for (let t = 0; t < days * TICKS_PER_DAY; t++) tick(s);
}

describe('new colony', () => {
  it('queen founds a nest and raises workers', () => {
    const s = newColony(42);
    runDays(s, 120);
    expect(s.founded).toBe(true);
    expect(countWorkers(s)).toBeGreaterThan(5);
    expect(chambers(s).length).toBeGreaterThan(0);
    // The day the first workers hatch is no day of mourning.
    expect(s.events.filter((e) => e.text.startsWith('All the workers are gone'))).toEqual([]);
  }, 120_000);

  it('fire ants keep digging below their first sloping tunnel', () => {
    const s = newColony(5, 'fire');
    runDays(s, 60);
    expect(chambers(s).length).toBeGreaterThan(1);
  }, 120_000);
});

describe('big colony', () => {
  it('starts with a deep nest and keeps running', () => {
    const s = bigColony(7);
    expect(nestDepth(s)).toBeGreaterThan(900);
    const w0 = countWorkers(s);
    runDays(s, 10);
    expect(countWorkers(s)).toBeGreaterThan(w0 * 0.8);
  }, 120_000);

  it('carries on the food in a top room that became a resting room', () => {
    const s = bigColony(7);
    const room = chambers(s).find((p) => p.role === Role.Rest)!;
    invalidateDerived(s);
    const before = derived(s).seedsEntry;
    room.seeds += 9;
    invalidateDerived(s);
    expect(derived(s).seedsEntry).toBe(before + 9);
  });
});

describe('diary', () => {
  /** The season notes in the diary after one morning on each of the days that have one. */
  const notes = (habitat: 'wild' | 'farm') => {
    const s = newColony(3, 'harvester', habitat, new Date(2026, 0, 10));
    const { seasons } = SPECIES.harvester.news;
    for (let day = 1; day < 370; day++) {
      if (!seasons.some(([doy]) => doy === dayOfYear(s, day))) continue;
      s.tick = day * TICKS_PER_DAY;
      tick(s);
    }
    return s.events.filter((e) => seasons.some(([, text]) => text === e.text)).length;
  };
  it('tells of the seasons outdoors, but not in a warm ant farm', () => {
    expect(notes('wild')).toBeGreaterThan(0);
    expect(notes('farm')).toBe(0);
  });
});

describe('every species', () => {
  for (const id of ['winter', 'fire', 'leafcutter'] as const) {
    it(`${id}: big colony builds a nest and runs a few days`, () => {
      const s = bigColony(11, id);
      expect(s.species).toBe(id);
      expect(chambers(s).length).toBeGreaterThan(3);
      // Every dug room is really open ground, not only marked as dug.
      for (const p of chambers(s)) {
        const mid = p.dug >> 1;
        expect(isOpen(s.world, p.xs[mid], Math.round(p.ys[mid] - roomRadius(s, p, mid)))).toBe(true);
      }
      const w0 = countWorkers(s);
      runDays(s, 3);
      expect(countWorkers(s)).toBeGreaterThan(w0 * 0.7);
    }, 120_000);
    it(`${id}: new queen founds a nest`, () => {
      const s = newColony(5, id);
      runDays(s, 5);
      expect(chambers(s).length).toBeGreaterThan(0);
    }, 60_000);
  }
});
