import { TICKS_PER_DAY } from '../sim/constants';
import { isDormant, seasonRest } from '../sim/sim';
import { sp } from '../sim/species';
import { Stage, Task, type SimState } from '../sim/types';
import { MEANWHILE, storyBeats, type Beat, type BeatId } from '../narration/lines';
import type { Narrator } from './narrator';

// Story mode: a new colony, told by the narrator. The sim runs as fast as it
// may between beats and slows to 1x while each beat is read. Beats are paced
// by events in the sim, not by the clock, so a slow computer just takes
// longer between beats instead of narrating things that have not happened.

export interface StoryHost {
  sim(): SimState;
  /** Run at a speed index (0 = 1x), unless the class has paused. */
  setSpeed(idx: number): void;
  fastIdx(): number;
  paused(): boolean;
  followAnt(id: number, zoom: number): void;
  showNest(): void;
  /** Hurry through the resting season. */
  skipRest(): void;
  skipping(): boolean;
  /** The story finished or was stopped. */
  ended(finished: boolean): void;
}

type Cond = (s: SimState, done: Set<BeatId>) => boolean;

const WHEN: Record<BeatId, Cond> = {
  intro: () => true,
  wingsOff: (s) => !!s.flags.wingsOff,
  digStart: (s) => !!s.flags.digStart,
  sealed: (s) => !!s.flags.sealed,
  firstEgg: (s) => !!s.flags.firstEgg,
  firstLarva: (s) => s.brood.some((b) => b.stage === Stage.Larva),
  firstPupa: (s) => s.brood.some((b) => b.stage === Stage.Pupa),
  firstWorkers: (s) => !!s.flags.firstWorkers,
  firstForager: (s) => !!s.flags.firstForager,
  secondRoom: (s) => !!s.flags.secondRoom,
  w50: (s) => !!s.flags.w50,
  rest: (s) => !!s.flags.firstWorkers && seasonRest(s),
  wake: (s, d) => d.has('rest') && !isDormant(s),
  w100: (s) => !!s.flags.w100,
  end: (s, d) => d.has('wake') || (d.has('firstForager') && s.tick > 400 * TICKS_PER_DAY),
};

export class Story {
  active = false;
  private beats: Beat[] = [];
  /** Beats told so far (exposed for tests). */
  readonly done = new Set<BeatId>();
  private reading = false;
  /** The resting-time line was read: hurry through it as soon as the colony may run. */
  private skipDue = false;
  private calmUntil = 0;
  private lastBeatAt = 0;
  private meanwhile = 0;

  constructor(private host: StoryHost, private narrator: Narrator) {}

  start(): void {
    const s = this.host.sim();
    this.beats = storyBeats(sp(s).id, !!s.world.farm);
    this.done.clear();
    this.active = true;
    this.reading = false;
    this.skipDue = false;
    this.lastBeatAt = performance.now();
    this.meanwhile = 0;
  }

  /** Stop the story (the class took over, or started another colony). */
  stop(): void {
    if (!this.active) return;
    this.active = false;
    this.narrator.clear();
    this.host.ended(false);
  }

  update(now: number): void {
    if (!this.active) return;
    const s = this.host.sim();
    if (this.host.paused() || this.host.skipping()) return;
    if (this.skipDue) {
      this.skipDue = false;
      this.host.skipRest();
      return;
    }
    if (!this.reading) {
      const next = this.beats.find((b) => !this.done.has(b.id) && WHEN[b.id](s, this.done));
      if (next) {
        void this.play(next);
        return;
      }
      if (now < this.calmUntil) {
        this.host.setSpeed(0);
        return;
      }
      this.host.setSpeed(this.host.fastIdx());
      // A long stretch with nothing new: a quiet "meanwhile" line, without slowing down.
      if (now - this.lastBeatAt > 25_000 && !this.narrator.busy) {
        this.lastBeatAt = now;
        void this.narrator.say(MEANWHILE[this.meanwhile++ % MEANWHILE.length], 'story');
      }
    }
  }

  private async play(b: Beat): Promise<void> {
    this.done.add(b.id);
    this.reading = true;
    this.host.setSpeed(0);
    this.aim(b);
    for (const line of b.lines) {
      if (!this.active) return;
      await this.narrator.say(line, 'story');
    }
    if (!this.active) return;
    this.reading = false;
    this.lastBeatAt = performance.now();
    // Let the picture sink in for a moment before speeding up again.
    this.calmUntil = performance.now() + 1500;
    if (b.id === 'rest') this.skipDue = true;
    if (b.id === 'end') {
      this.active = false;
      this.host.ended(true);
    }
  }

  private aim(b: Beat): void {
    const s = this.host.sim();
    switch (b.camera) {
      case 'queen': this.host.followAnt(s.queenId, 3); break;
      case 'brood': this.host.followAnt(s.queenId, 4.5); break;
      case 'forager': {
        const f = s.ants.find((a) => a.task === Task.Forage && a.path === 0) ?? s.ants.find((a) => a.task === Task.Forage);
        if (f) this.host.followAnt(f.id, 3);
        else this.host.showNest();
        break;
      }
      case 'nest': this.host.showNest(); break;
    }
  }
}
