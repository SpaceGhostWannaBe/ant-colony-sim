import { it } from 'vitest';
import { TICKS_PER_DAY } from '../src/sim/constants';
import { bigColony, tick, surfaceSeedCount } from '../src/sim/sim';
import { Task } from '../src/sim/types';
it.runIf(!!process.env.DBG)('dbg', () => {
  const s = bigColony(7);
  for (let d = 0; d < 40; d++) {
    const g0 = s.totals.seedsGathered;
    const phases: Record<number, number> = {};
    for (let t = 0; t < TICKS_PER_DAY; t++) { tick(s); if (t % 240 === 0) for (const a of s.ants) if (a.task === Task.Forage) phases[a.phase] = (phases[a.phase] || 0) + 1; }
    if (d % 5 === 0) console.log(d, 'gathered', s.totals.seedsGathered - g0, 'surface', surfaceSeedCount(s), 'phases/10', JSON.stringify(phases), 'eggs', s.brood.filter(b=>b.stage===0).length, 'larvae', s.brood.filter(b=>b.stage===1).length, 'pupae', s.brood.filter(b=>b.stage===2).length);
  }
}, 600000);
