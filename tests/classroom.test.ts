import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { bigColony, newColony, tick } from '../src/sim/sim';
import { chartCSV, restingOn } from '../src/ui/chart';
import { questionsFor } from '../src/ui/content';
import { History } from '../src/app/history';
import { SPECIES_LIST } from '../src/sim/species';

describe('chart data', () => {
  it('records brood by stage and exports a CSV row per day', () => {
    const s = bigColony(4, 'harvester');
    for (let i = 0; i < 3 * TICKS_PER_DAY; i++) tick(s);
    const last = s.history[s.history.length - 1];
    expect(last.eggs! + last.larvae! + last.pupae!).toBe(last.brood);
    const csv = chartCSV(s).trim().split('\n');
    expect(csv[0]).toMatch(/^day,day_of_year,resting,workers,eggs,larvae,pupae/);
    expect(csv.length).toBe(s.history.length + 1);
    // Older saved colonies have no per-stage numbers: their cells stay empty.
    delete last.eggs;
    expect(chartCSV(s).trim().split('\n').at(-1)!.split(',')[4]).toBe('');
  });

  it('shades the right resting season', () => {
    const h = newColony(1, 'harvester');
    const w = newColony(1, 'winter');
    // Harvesters rest in winter, winter ants in summer.
    const dayFor = (s: typeof h, doy: number) => (doy - s.startDoy + 365) % 365;
    expect(restingOn(h, dayFor(h, 15))).toBe(true);
    expect(restingOn(w, dayFor(w, 200))).toBe(true);
    expect(restingOn(w, dayFor(w, 15))).toBe(false);
  });
});

describe('questions', () => {
  it('every species has its own questions', () => {
    const seen = new Set<string>();
    for (const id of SPECIES_LIST) {
      const q = questionsFor(id);
      expect(q.length).toBeGreaterThanOrEqual(8);
      seen.add(q.at(-1)!);
    }
    expect(seen.size).toBe(SPECIES_LIST.length);
  });
});

describe('rewind kept between lessons', () => {
  it('keeps the first and newest day and spreads the rest', () => {
    const s = newColony(2, 'harvester');
    const h = new History();
    for (let d = 0; d < 60; d++) {
      for (let i = 0; i < TICKS_PER_DAY; i++) tick(s);
      h.record(s);
    }
    const k = h.keepers(12);
    expect(k.length).toBe(12);
    expect(k[0].tick).toBe(h.firstTick);
    expect(k[11].tick).toBe(h.lastTick);
    const h2 = new History();
    h2.restore([...k].reverse());
    expect(h2.firstTick).toBe(k[0].tick);
    expect(h2.lastTick).toBe(k[11].tick);
  });
});
