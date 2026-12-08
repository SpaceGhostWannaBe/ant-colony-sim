import { describe, expect, it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { History, cloneState } from '../src/app/history';
import { bigColony, tick } from '../src/sim/sim';
import { isOpen } from '../src/sim/world';
import { digStep } from '../src/sim/nest';

function openCells(s: ReturnType<typeof bigColony>): number {
  let n = 0;
  for (const c of s.world.chunks.values()) for (const v of c.data) n += v;
  return n;
}

describe('rewind snapshots', () => {
  it('snapshots do not change when the live colony keeps digging', () => {
    const s = bigColony(3, 'harvester', 400);
    const snap = cloneState(s);
    const before = openCells(snap);
    for (let i = 0; i < 60; i++) digStep(s, s.paths[s.series[0]]);
    for (let i = 0; i < TICKS_PER_DAY; i++) tick(s);
    expect(openCells(s)).toBeGreaterThan(before);
    expect(openCells(snap)).toBe(before);
    // Restoring from the snapshot and digging must not touch the snapshot either.
    const restored = cloneState(snap);
    for (let i = 0; i < 60; i++) digStep(restored, restored.paths[restored.series[0]]);
    expect(openCells(snap)).toBe(before);
    expect(isOpen(restored.world, restored.entranceX, 2)).toBe(true);
  }, 120_000);

  it('keeps recent days and thins out old ones', () => {
    const s = bigColony(4, 'harvester', 300);
    const h = new History();
    for (let d = 0; d < 60; d++) {
      s.tick += TICKS_PER_DAY; // fake time passing; we only test bookkeeping
      h.record(s);
    }
    const days = h.snaps.map((x) => Math.floor(x.tick / TICKS_PER_DAY));
    expect(days.length).toBeLessThan(40);
    expect(days[days.length - 1] - days[days.length - 2]).toBe(1);
    const back = h.before(s.tick);
    expect(back && back.tick).toBeLessThan(s.tick);
  });
});
