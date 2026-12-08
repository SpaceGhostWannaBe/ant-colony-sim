import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { chambers, nestDepth } from '../src/sim/nest';
import { bigColony, countWorkers, newColony, tick, totalSeedsStored } from '../src/sim/sim';

function runDays(s: ReturnType<typeof newColony>, days: number, report = false) {
  for (let d = 0; d < days; d++) {
    for (let t = 0; t < TICKS_PER_DAY; t++) tick(s);
    if (report && d % 10 === 0)
      console.log(`day ${d} workers ${countWorkers(s)} brood ${s.brood.length} seeds ${totalSeedsStored(s)} depth ${nestDepth(s)} rooms ${chambers(s).length}`);
  }
}

describe('new colony', () => {
  it('queen founds a nest and raises workers', () => {
    const s = newColony(42);
    runDays(s, 120, !!process.env.REPORT);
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
    runDays(s, 10, !!process.env.REPORT);
    expect(countWorkers(s)).toBeGreaterThan(w0 * 0.8);
  }, 120_000);
});
