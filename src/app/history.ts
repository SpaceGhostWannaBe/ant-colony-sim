import { TICKS_PER_DAY } from '../sim/constants';
import type { SimState } from '../sim/types';

// Rewind: the sim keeps a snapshot every in-game day. Old snapshots are
// thinned out (daily for the last 3 weeks, weekly for ~4 months, then
// monthly) so memory stays bounded however long the colony runs.
//
// Dug soil is shared between snapshots copy-on-write (see sim/world.ts), so a
// snapshot costs only the ants, brood and tunnel plans, not the whole world.

let genCounter = 1_000_000;

function freshGen(): number {
  return ++genCounter;
}

/** Deep copy of a state. Soil chunks are shared, and both sides switch to new generations. */
export function cloneState(s: SimState): SimState {
  // Soil moisture is left out: it is big, and it settles again within a day.
  const { world, soil: _soil, ...rest } = s;
  void _soil;
  const c = structuredClone(rest) as Omit<SimState, 'world'>;
  const copy: SimState = {
    ...c,
    world: { ...world, gen: freshGen(), chunks: new Map(world.chunks), mound: new Map(world.mound) },
  };
  world.gen = freshGen();
  return copy;
}

/** After loading a saved game, make sure new generations are above any stored one. */
export function noteLoadedGen(s: SimState): void {
  let max = s.world.gen;
  for (const c of s.world.chunks.values()) max = Math.max(max, c.gen);
  for (const m of s.world.mound.values()) max = Math.max(max, m.gen);
  genCounter = Math.max(genCounter, max + 1);
  s.world.gen = freshGen();
}

export interface Snapshot {
  tick: number;
  state: SimState;
}

export class History {
  snaps: Snapshot[] = [];

  clear(): void {
    this.snaps = [];
  }

  /** Store a snapshot of the current moment, dropping any "future" left over from a rewind. */
  record(s: SimState): void {
    while (this.snaps.length && this.snaps[this.snaps.length - 1].tick >= s.tick) this.snaps.pop();
    this.snaps.push({ tick: s.tick, state: cloneState(s) });
    this.thin(s.tick);
  }

  private thin(now: number): void {
    const day = (t: number) => Math.floor(t / TICKS_PER_DAY);
    const today = day(now);
    const keep: Snapshot[] = [];
    let lastBucket = '';
    for (const sn of this.snaps) {
      const age = today - day(sn.tick);
      let bucket: string;
      if (age <= 21) bucket = 'd' + day(sn.tick);
      else if (age <= 120) bucket = 'w' + Math.floor(day(sn.tick) / 7);
      else bucket = 'm' + Math.floor(day(sn.tick) / 30);
      if (bucket === lastBucket) continue;
      lastBucket = bucket;
      keep.push(sn);
    }
    // Always keep the very first moment so a class can rewind to the start.
    if (this.snaps.length && keep[0] !== this.snaps[0]) keep.unshift(this.snaps[0]);
    this.snaps = keep;
  }

  /** The newest snapshot strictly earlier than `tick - grace`. */
  before(tick: number, grace = TICKS_PER_DAY * 0.15): Snapshot | null {
    for (let i = this.snaps.length - 1; i >= 0; i--) {
      if (this.snaps[i].tick < tick - grace) return this.snaps[i];
    }
    return this.snaps[0] ?? null;
  }

  nearest(tick: number): Snapshot | null {
    let best: Snapshot | null = null;
    for (const sn of this.snaps) if (!best || Math.abs(sn.tick - tick) < Math.abs(best.tick - tick)) best = sn;
    return best;
  }

  /** Forget everything after `tick` (the class chose to carry on from a past day). */
  dropAfter(tick: number): void {
    while (this.snaps.length > 1 && this.snaps[this.snaps.length - 1].tick > tick) this.snaps.pop();
  }

  /** Up to `max` snapshots to keep between lessons: the first day, the newest, and evenly spread days between. */
  keepers(max = 12): Snapshot[] {
    const n = this.snaps.length;
    if (n <= max) return [...this.snaps];
    const out: Snapshot[] = [];
    for (let i = 0; i < max; i++) out.push(this.snaps[Math.round((i * (n - 1)) / (max - 1))]);
    return out;
  }

  /** Put back snapshots kept from an earlier lesson (oldest first). */
  restore(snaps: Snapshot[]): void {
    for (const sn of snaps) noteLoadedGen(sn.state);
    this.snaps = [...snaps].sort((a, b) => a.tick - b.tick);
  }

  get lastTick(): number {
    return this.snaps[this.snaps.length - 1]?.tick ?? 0;
  }

  get firstTick(): number {
    return this.snaps[0]?.tick ?? 0;
  }
}
