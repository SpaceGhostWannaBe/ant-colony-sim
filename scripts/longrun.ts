import { TICKS_PER_DAY } from '../src/sim/constants';
import { chambers, nestDepth } from '../src/sim/nest';
import { bigColony, countWorkers, newColony, tick, totalSeedsStored, derived, dayOfYear } from '../src/sim/sim';
import { Task } from '../src/sim/types';
const kind = process.argv[2] || 'big';
const days = +(process.argv[3] || 365);
const every = +(process.argv[4] || 30);
const species = (process.argv[5] || 'harvester') as Parameters<typeof newColony>[1];
const habitat = (process.argv[6] || 'wild') as 'wild' | 'farm';
const start = process.argv[7] ? new Date(process.argv[7] + 'T12:00:00') : undefined;
const s = kind === 'big' ? bigColony(11, species, undefined, habitat, start) : newColony(5, species, habitat, start);
let t0 = performance.now();
for (let d = 0; d < days; d++) {
  for (let t = 0; t < TICKS_PER_DAY; t++) tick(s);
  if (d % every === 0) {
    const bt = derived(s).byTask;
    const ms = (performance.now() - t0) / (every * TICKS_PER_DAY);
    t0 = performance.now();
    console.log(`day ${d} doy ${dayOfYear(s)} w ${countWorkers(s) * (s.scale ?? 1)} sim ${countWorkers(s)} brood ${s.brood.length} seeds ${totalSeedsStored(s)} depth ${nestDepth(s)} rooms ${chambers(s).length} series ${s.series.length} | rest ${bt[Task.Rest]} nurse ${bt[Task.Nurse]} dig ${bt[Task.Dig]} forage ${bt[Task.Forage]} alate ${bt[Task.Alate]} | ${ms.toFixed(3)} ms/tick | flights ${s.totals.flights} gathered ${s.totals.seedsGathered}`);
  }
}
