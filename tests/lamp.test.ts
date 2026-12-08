import { describe, expect, it } from 'vitest';
import { BEAM_THROW, LAMP_LIMITS, wrap, LampRig, REST, clampPose, fitsAboveDesk, fk, joints, type Pose } from '../src/render/lampRig';

const DEG = Math.PI / 180;
const S = { x: 0, y: -100 };
const DESK = 0;

function within(p: Pose): boolean {
  const j = joints(p);
  const ok = (a: number, [lo, hi]: [number, number]) => a >= lo * DEG - 1e-9 && a <= hi * DEG + 1e-9;
  return ok(j.shoulder, LAMP_LIMITS.shoulder) && ok(j.elbow, LAMP_LIMITS.elbow) && ok(j.head, LAMP_LIMITS.head);
}

/** Small deterministic random numbers. */
function rng(seed: number) {
  return () => ((seed = (seed * 1103515245 + 12345) >>> 0) / 2 ** 32);
}

function rig(): LampRig {
  const r = new LampRig();
  r.S = { ...S };
  r.deskY = DESK;
  return r;
}

function randomValidPose(rand: () => number): Pose {
  for (;;) {
    const a1 = (LAMP_LIMITS.shoulder[0] + rand() * (LAMP_LIMITS.shoulder[1] - LAMP_LIMITS.shoulder[0])) * DEG;
    const a2 = a1 + (LAMP_LIMITS.elbow[0] + rand() * (LAMP_LIMITS.elbow[1] - LAMP_LIMITS.elbow[0])) * DEG;
    const a3 = a2 + (LAMP_LIMITS.head[0] + rand() * (LAMP_LIMITS.head[1] - LAMP_LIMITS.head[0])) * DEG;
    const p = { a1, a2, a3, throw: BEAM_THROW[0] + rand() * (BEAM_THROW[1] - BEAM_THROW[0]) };
    if (fitsAboveDesk(S, p, DESK)) return p;
  }
}

describe('desk lamp rig', () => {
  it('the sprite pose is a legal pose', () => {
    expect(within(REST)).toBe(true);
    expect(fitsAboveDesk(S, REST, DESK)).toBe(true);
  });

  it('clamping keeps every joint inside its limits', () => {
    const rand = rng(1);
    for (let i = 0; i < 500; i++) {
      const p = clampPose({ a1: (rand() - 0.5) * 20, a2: (rand() - 0.5) * 20, a3: (rand() - 0.5) * 20, throw: rand() * 3000 });
      expect(within(p)).toBe(true);
    }
  });

  it('two-bone IK puts the wrist on any reachable target', () => {
    const rand = rng(2);
    for (let i = 0; i < 200; i++) {
      const goal = randomValidPose(rand);
      const T = fk(S, goal).W;
      const r = rig();
      // Keep the goal's head direction: with another one the shade might touch the desk.
      r.moveWrist(T, goal.a3);
      const W = r.fk().W;
      expect(within(r.pose)).toBe(true);
      expect(Math.hypot(W.x - T.x, W.y - T.y)).toBeLessThan(1);
    }
  });

  it('aiming the circle of light reaches spots a legal pose can light', () => {
    const rand = rng(3);
    let close = 0;
    const n = 200;
    for (let i = 0; i < n; i++) {
      const T = fk(S, randomValidPose(rand)).spot;
      const r = rig();
      r.spotTo(T);
      const k = r.fk();
      expect(within(r.pose)).toBe(true);
      if (Math.hypot(k.spot.x - T.x, k.spot.y - T.y) < 10) close++;
    }
    // CCD with limits can stop in a corner; nearly every target is still reached.
    expect(close / n).toBeGreaterThan(0.9);
  });

  it('no drag can push the lamp through the desk or past a joint stop', () => {
    const rand = rng(4);
    const r = rig();
    for (let i = 0; i < 2000; i++) {
      const T = { x: (rand() - 0.5) * 1600, y: -800 + rand() * 1000 };
      const start = { ...r.pose };
      switch (i % 4) {
        case 0: r.moveWrist(T); break;
        case 1: r.spotTo(T); break;
        case 2: r.swingLower(start, (rand() - 0.5) * 4); break;
        case 3: r.tiltHead(start, (rand() - 0.5) * 4); break;
      }
      expect(within(r.pose)).toBe(true);
      expect(fitsAboveDesk(S, r.pose, DESK)).toBe(true);
    }
  });

  it('swinging the lower arm keeps the upper arm and head pointing the same way (balanced-arm linkage)', () => {
    const r = rig();
    const before = { ...r.pose };
    r.swingLower(before, -10 * DEG);
    expect(wrap(r.pose.a1 - before.a1 + 10 * DEG)).toBeCloseTo(0);
    expect(wrap(r.pose.a2 - before.a2)).toBeCloseTo(0);
    expect(wrap(r.pose.a3 - before.a3)).toBeCloseTo(0);
  });
});
