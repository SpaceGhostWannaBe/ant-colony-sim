import { antById, isCallow } from '../sim/sim';
import { Role, type SimState } from '../sim/types';

// Small goals for a 30-45 minute session, so students have something to look
// for and do while the colony grows. Progress is stored in the colony's flags,
// so it saves with the colony.

export interface Challenge {
  id: string;
  text: string;
  /** Done when this returns true (checked a few times a second). */
  done: (s: SimState, ui: { selected: number; room: number; nearQueen: boolean }) => boolean;
  /** Only offered for some starts. */
  when?: (s: SimState) => boolean;
  /** Needs the "Try it" tools, which a teacher can switch off. */
  tool?: true;
}

export const CHALLENGES: Challenge[] = [
  { id: 'grow100', text: 'Help the colony grow to 100 workers.', done: (s) => !!s.flags.w100, when: (s) => !s.flags.startedBig },
  { id: 'pale', text: 'Find a pale new ant. (Click on ants and read about them.)', done: (s, u) => { const a = antById(s, u.selected); return !!a && isCallow(s, a); } },
  { id: 'pantry', text: 'Find the room where the colony keeps its food.', done: (s, u) => u.room > 0 && s.paths[u.room]?.role === Role.Granary },
  { id: 'food', text: 'Drop some food, and watch a scout find it.', done: (s) => !!s.drops?.some((d) => d.found), tool: true },
  { id: 'queen', text: 'Lead an ant all the way to the queen.', done: (_s, u) => u.nearQueen, tool: true },
  { id: 'flight', text: 'See a mating flight, when winged ants fly away.', done: (s) => s.totals.flights > 0 },
];

export function activeChallenges(s: SimState, tools: boolean): Challenge[] {
  return CHALLENGES.filter((c) => (!c.when || c.when(s)) && (!c.tool || tools));
}

/** Check for newly finished challenges; returns them and marks them done. */
export function checkChallenges(s: SimState, ui: { selected: number; room: number; nearQueen: boolean }): Challenge[] {
  const out: Challenge[] = [];
  for (const c of activeChallenges(s, true)) {
    if (s.flags['ch:' + c.id]) continue;
    if (c.done(s, ui)) {
      s.flags['ch:' + c.id] = true;
      out.push(c);
    }
  }
  return out;
}

export function isDone(s: SimState, c: Challenge): boolean {
  return !!s.flags['ch:' + c.id];
}
