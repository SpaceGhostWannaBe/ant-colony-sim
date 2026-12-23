import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { chambers, nestDepth, roomRadius } from '../src/sim/nest';
import { bigColony, countWorkers, newColony, tick } from '../src/sim/sim';
import type { SimState } from '../src/sim/types';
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
