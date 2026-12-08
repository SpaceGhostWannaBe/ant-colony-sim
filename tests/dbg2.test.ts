import { it } from 'vitest';
import { bigColony, tick, timeOfDay, derived } from '../src/sim/sim';
import { Task } from '../src/sim/types';
it.runIf(!!process.env.DBG)('trace', () => {
  const s = bigColony(7);
  for (let t = 0; t < 2400*3; t++) tick(s);
  const a = s.ants.find(a => a.task === Task.Forage && a.phase === 1)!;
  let last = '';
  console.log('entry', derived(s).entry, 'p2 parentIdx', s.paths[derived(s).entry[0]].parentIdx);
  for (let t = 0; t < 4800; t++) {
    tick(s);
    const k = `${a.task}/${a.phase}`;
    if (k !== last) { console.log(t, timeOfDay(s).toFixed(2), k, `p${a.path}@${a.pos.toFixed(0)} -> p${a.tp}@${a.ti.toFixed(0)} spd ${a.speed.toFixed(2)} crowd ${a.wait}`); last = k; }
  }
}, 600000);
