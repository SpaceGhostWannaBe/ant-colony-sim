import { TICKS_PER_DAY } from '../src/sim/constants';
import { bigColony, countWorkers, newColony, tick } from '../src/sim/sim';
const kind = process.argv[2] || 'big';
const days = +(process.argv[3] || 3);
const s = kind === 'big' ? bigColony(7) : newColony(42);
const t0 = performance.now();
for (let i = 0; i < days * TICKS_PER_DAY; i++) tick(s);
const ms = performance.now() - t0;
console.log(`${kind}: ${days} days, ${countWorkers(s)} workers, ${(ms / (days * TICKS_PER_DAY)).toFixed(3)} ms/tick`);
