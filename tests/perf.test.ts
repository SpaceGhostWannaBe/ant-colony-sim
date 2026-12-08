import { it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { chambers, nestDepth } from '../src/sim/nest';
import { bigColony, countWorkers, newColony, tick, totalSeedsStored, derived } from '../src/sim/sim';
import { Task } from '../src/sim/types';

const on = !!process.env.REPORT;
it.runIf(on)('report', () => {
  const kind = process.env.KIND || 'new';
  const days = +(process.env.DAYS || 200);
  const s = kind === 'big' ? bigColony(7) : newColony(42);
  const t0 = performance.now();
  for (let d = 0; d < days; d++) {
    for (let t = 0; t < TICKS_PER_DAY; t++) tick(s);
    if (d % (+(process.env.EVERY || 10)) === 0) {
      const bt = derived(s).byTask;
      console.log(`day ${d} w ${countWorkers(s)} brood ${s.brood.length} seeds ${totalSeedsStored(s)} depth ${nestDepth(s)} rooms ${chambers(s).length} | rest ${bt[Task.Rest]} nurse ${bt[Task.Nurse]} store ${bt[Task.Store]} feed ${bt[Task.Feed]} dig ${bt[Task.Dig]} forage ${bt[Task.Forage]} und ${bt[Task.Undertake]} dead ${bt[Task.Dead]} | ${((performance.now()-t0)/1000).toFixed(1)}s`);
    }
  }
}, 3_600_000);
