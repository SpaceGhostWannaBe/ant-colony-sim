// Food balance check: how often a colony is starving, and how it grows.
// Usage: node balance.mjs <species> <new|big> [days=365] [bigWorkers]
import { TICKS_PER_DAY } from '../src/sim/constants';
import { bigColony, countWorkers, newColony, surfaceSeedCount, tick, totalSeedsStored } from '../src/sim/sim';
import { SPECIES, type SpeciesId } from '../src/sim/species';
const species = (process.argv[2] || 'fire') as SpeciesId;
const kind = process.argv[3] || 'new';
const days = +(process.argv[4] || 365);
const W = process.argv[5] ? +process.argv[5] : undefined;
const seed = +(process.argv[6] || 5);
// Optional overrides for tuning: food rate and daily store loss.
if (process.argv[7]) SPECIES[species].food.rate = +process.argv[7];
if (process.argv[8]) SPECIES[species].food.storeLoss = +process.argv[8];
const s = kind === 'big' ? bigColony(seed, species, W) : newColony(seed, species);
let starving = 0;
let minFood = Infinity;
const line: string[] = [];
for (let d = 0; d < days; d++) {
  for (let t = 0; t < TICKS_PER_DAY; t++) tick(s);
  if (s.flags.starving) starving++;
  minFood = Math.min(minFood, totalSeedsStored(s));
  if (d % 30 === 29) line.push(`${d + 1}:${countWorkers(s) * (s.scale ?? 1)}/${totalSeedsStored(s)}${process.env.G ? "g" + s.totals.seedsGathered + "b" + s.brood.length + "s" + surfaceSeedCount(s) : ""}`);
}
console.log(`${species} ${kind}${W ? ' ' + W : ''} seed ${seed}: starving ${starving}/${days} days | ${line.join(' ')}`);
