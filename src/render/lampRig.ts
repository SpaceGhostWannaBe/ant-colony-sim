// Desk lamp rig: a balanced-arm (Anglepoise-style) lamp with a base, a lower
// arm, an upper arm and a tilting head. Pure maths, no drawing, so it can be
// tested. World units are mm, angles are radians measured on screen (y down,
// so -90 deg points straight up).
//
// Joint positions come from the lamp sprite (src/art/desk/lamp.png, 1 sprite
// pixel = 2 mm), so the drawn arms and the rig always agree.
//
// Like a real balanced-arm lamp, the springs hold any pose (no gravity), and the
// arm linkage keeps the upper arm's and the head's direction when you move the
// lower arm. Joint limits are estimates from photos of a classic 1227-style lamp:
// the lower arm leans back a little and forward a lot, the elbow folds from
// nearly closed to nearly straight but only one way, and the head nods through
// about 130 degrees without pointing back into its own arm.

const DEG = Math.PI / 180;

/** World mm per sprite pixel (same as the desk scene). */
export const LAMP_PX = 2;

/** Joint and shade points in lamp-sprite pixels. */
export const LAMP_SPRITE = {
  shoulder: [68, 118] as const,
  elbow: [85, 58] as const,
  wrist: [47, 23] as const,
  /** The two ends of the shade's opening (its rim). */
  rimA: [1, 35] as const,
  rimB: [44, 53] as const,
};

/** Joint limits in degrees. */
export const LAMP_LIMITS = {
  /** Lower arm direction: -90 is straight up, smaller leans toward the farm (left). */
  shoulder: [-160, -60] as [number, number],
  /** Upper arm turn relative to the lower arm (one way only: -180 folded flat, 0 straight). */
  elbow: [-155, -15] as [number, number],
  /** Head axis turn relative to the upper arm. */
  head: [-150, -25] as [number, number],
};

/**
 * How far the beam travels to the glass and wall behind it (mm), and its half-angle.
 * The lamp stands a little in front of the farm, so besides the nod you see, the
 * head also leans toward the glass; that lean is the throw. Aiming farther away
 * makes a bigger circle. Range and cone angle are estimates for a 1227-style shade.
 */
export const BEAM_THROW: [number, number] = [200, 950];
export const BEAM_HALF_ANGLE = 14 * DEG;
/** The arms and shade stay this far above the desk top (mm). */
const DESK_CLEAR = 4;

export interface Pose {
  /** Lower arm direction (absolute). */
  a1: number;
  /** Upper arm direction (absolute). */
  a2: number;
  /** Head beam direction (absolute). */
  a3: number;
  /** Distance from the shade to the circle of light (mm). */
  throw: number;
}

export interface Vec { x: number; y: number }

export interface LampFK {
  S: Vec; E: Vec; W: Vec;
  /** Middle of the shade's opening: where the beam starts. */
  O: Vec;
  /** Ends of the shade opening. */
  A: Vec; B: Vec;
  /** Beam direction (unit). */
  dir: Vec;
  /** Centre and radius of the circle of light. */
  spot: Vec;
  r: number;
}

const sub = (a: readonly number[], b: readonly number[]) => [a[0] - b[0], a[1] - b[1]];
const len = (v: number[]) => Math.hypot(v[0], v[1]);
const ang = (v: number[]) => Math.atan2(v[1], v[0]);

/** Arm lengths (mm). */
export const L1 = len(sub(LAMP_SPRITE.elbow, LAMP_SPRITE.shoulder)) * LAMP_PX;
export const L2 = len(sub(LAMP_SPRITE.wrist, LAMP_SPRITE.elbow)) * LAMP_PX;

const rimMid = [(LAMP_SPRITE.rimA[0] + LAMP_SPRITE.rimB[0]) / 2, (LAMP_SPRITE.rimA[1] + LAMP_SPRITE.rimB[1]) / 2];
const rimEdge = sub(LAMP_SPRITE.rimB, LAMP_SPRITE.rimA);

/** The pose drawn in the sprite. */
export const REST: Pose = {
  throw: 600,
  a1: ang(sub(LAMP_SPRITE.elbow, LAMP_SPRITE.shoulder)),
  a2: ang(sub(LAMP_SPRITE.wrist, LAMP_SPRITE.elbow)),
  // Normal of the rim, pointing out of the shade.
  a3: ang([-rimEdge[1], rimEdge[0]]),
};

/** Angle in (-pi, pi]. */
export function wrap(a: number): number {
  a = (a + Math.PI) % (2 * Math.PI);
  if (a < 0) a += 2 * Math.PI;
  return a - Math.PI;
}
const clampDeg = (a: number, [lo, hi]: [number, number]) => Math.max(lo * DEG, Math.min(hi * DEG, a));

/** Relative joint angles of a pose (radians). */
export function joints(p: Pose): { shoulder: number; elbow: number; head: number } {
  return { shoulder: wrap(p.a1), elbow: wrap(p.a2 - p.a1), head: wrap(p.a3 - p.a2) };
}

/** Bring every joint inside its limits, outward from the base. */
export function clampPose(p: Pose): Pose {
  const a1 = clampDeg(wrap(p.a1), LAMP_LIMITS.shoulder);
  const a2 = a1 + clampDeg(wrap(p.a2 - a1), LAMP_LIMITS.elbow);
  const a3 = a2 + clampDeg(wrap(p.a3 - a2), LAMP_LIMITS.head);
  const throw_ = Math.max(BEAM_THROW[0], Math.min(BEAM_THROW[1], isFinite(p.throw) ? p.throw : REST.throw));
  return { a1, a2, a3, throw: throw_ };
}

/** A sprite point carried by the head, placed in the world. */
function headPoint(sp: readonly number[], W: Vec, a3: number): Vec {
  const d = sub(sp, LAMP_SPRITE.wrist);
  const t = a3 - REST.a3;
  const c = Math.cos(t), s = Math.sin(t);
  return { x: W.x + (d[0] * c - d[1] * s) * LAMP_PX, y: W.y + (d[0] * s + d[1] * c) * LAMP_PX };
}

/** Forward kinematics from the shoulder pivot S. */
export function fk(S: Vec, p: Pose): LampFK {
  const E = { x: S.x + Math.cos(p.a1) * L1, y: S.y + Math.sin(p.a1) * L1 };
  const W = { x: E.x + Math.cos(p.a2) * L2, y: E.y + Math.sin(p.a2) * L2 };
  const O = headPoint(rimMid, W, p.a3);
  const A = headPoint(LAMP_SPRITE.rimA, W, p.a3);
  const B = headPoint(LAMP_SPRITE.rimB, W, p.a3);
  const dir = { x: Math.cos(p.a3), y: Math.sin(p.a3) };
  const spot = { x: O.x + dir.x * p.throw, y: O.y + dir.y * p.throw };
  return { S, E, W, O, A, B, dir, spot, r: p.throw * Math.tan(BEAM_HALF_ANGLE) };
}

/** The lamp may not pass through the desk. The shade's top (the loop) is near the wrist, so the wrist, elbow and rim cover it. */
export function fitsAboveDesk(S: Vec, p: Pose, deskY: number): boolean {
  const k = fk(S, p);
  const top = deskY - DESK_CLEAR;
  return k.E.y <= top && k.W.y <= top && k.A.y <= top && k.B.y <= top && k.O.y <= top;
}

const lerpAngle = (a: number, b: number, t: number) => a + wrap(b - a) * t;

export class LampRig {
  pose: Pose = { ...REST };
  /** Shoulder pivot (world mm) and the desk top under it. */
  S: Vec = { x: 0, y: 0 };
  deskY = 0;

  fk(): LampFK {
    return fk(this.S, this.pose);
  }

  /**
   * Move toward `next`: clamp it to the joint limits, then, if it would hit the
   * desk, go as far along the way as fits (so the lamp slides along the desk
   * instead of freezing). Returns true if the pose changed.
   */
  set(next: Pose): boolean {
    const want = clampPose(next);
    const cur = this.pose;
    let best: Pose | null = null;
    if (fitsAboveDesk(this.S, want, this.deskY)) best = want;
    else {
      let lo = 0, hi = 1;
      for (let i = 0; i < 10; i++) {
        const t = (lo + hi) / 2;
        const p = clampPose({ a1: lerpAngle(cur.a1, want.a1, t), a2: lerpAngle(cur.a2, want.a2, t), a3: lerpAngle(cur.a3, want.a3, t), throw: cur.throw + (want.throw - cur.throw) * t });
        if (fitsAboveDesk(this.S, p, this.deskY)) { lo = t; best = p; } else hi = t;
      }
    }
    if (!best) return false;
    const changed = best.a1 !== cur.a1 || best.a2 !== cur.a2 || best.a3 !== cur.a3 || best.throw !== cur.throw;
    this.pose = best;
    return changed;
  }

  /** Swing the lower arm by `da` around the base. The linkage keeps the upper arm's and head's directions. */
  swingLower(start: Pose, da: number): boolean {
    return this.set({ ...start, a1: start.a1 + da });
  }

  /** Tilt the head by `da` around its knuckle. */
  tiltHead(start: Pose, da: number): boolean {
    return this.set({ ...start, a3: start.a3 + da });
  }

  /**
   * Two-bone IK: put the wrist at T (the elbow bends only its own way), within the
   * joint limits. The head keeps pointing the same way, unless its own stop pushes it.
   */
  moveWrist(T: Vec, keepHead = this.pose.a3): boolean {
    const S = this.S;
    const dx = T.x - S.x, dy = T.y - S.y;
    const d = Math.max(Math.abs(L1 - L2) + 1e-3, Math.min(L1 + L2 - 1e-3, Math.hypot(dx, dy)));
    const phi = Math.atan2(dy, dx);
    const alpha = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
    // Elbow bends one way (negative relative turn): the lower arm sits clockwise of the line S->T.
    const th = this.pose.throw;
    let p: Pose = { a1: phi + alpha, a2: 0, a3: keepHead, throw: th };
    const E = { x: S.x + Math.cos(p.a1) * L1, y: S.y + Math.sin(p.a1) * L1 };
    p.a2 = Math.atan2(S.y + Math.sin(phi) * d - E.y, S.x + Math.cos(phi) * d - E.x);
    p = clampPose(p);
    // If a limit was hit, a few rounds of limited CCD get as close as the joints allow.
    for (let i = 0; i < 8; i++) {
      const k = fk(S, p);
      const e = Math.atan2(T.y - k.E.y, T.x - k.E.x) - p.a2;
      p = clampPose({ a1: p.a1, a2: p.a2 + wrap(e), a3: keepHead, throw: th });
      const k2 = fk(S, p);
      const s = Math.atan2(T.y - S.y, T.x - S.x) - Math.atan2(k2.W.y - S.y, k2.W.x - S.x);
      p = clampPose({ a1: p.a1 + wrap(s), a2: p.a2 + wrap(s), a3: keepHead, throw: th });
    }
    return this.set(p);
  }

  /**
   * Put the circle of light at T: aim the head first, and only move the arms when
   * the head reaches its stop (cyclic coordinate descent, limits on every joint).
   * CCD can get stuck folded the wrong way, so if the current pose cannot reach T,
   * a few other starting poses are tried and the closest legal answer wins.
   */
  spotTo(T: Vec): boolean {
    const err = (p: Pose) => {
      const k = fk(this.S, p);
      return Math.hypot(k.spot.x - T.x, k.spot.y - T.y);
    };
    let best = this.ccd(this.pose, T);
    let bestErr = err(best);
    if (bestErr > 2 || !fitsAboveDesk(this.S, best, this.deskY)) {
      if (!fitsAboveDesk(this.S, best, this.deskY)) bestErr = Infinity;
      for (const [s1, el, hd] of SEEDS) {
        const a1 = s1 * DEG, a2 = a1 + el * DEG;
        const p = this.ccd({ a1, a2, a3: a2 + hd * DEG, throw: this.pose.throw }, T);
        const e = err(p);
        if (e < bestErr - 1 && fitsAboveDesk(this.S, p, this.deskY)) { best = p; bestErr = e; }
      }
    }
    return this.set(best);
  }

  private ccd(start: Pose, T: Vec): Pose {
    const S = this.S;
    let p = clampPose(start);
    for (let i = 0; i < 24; i++) {
      // Head: turn about the wrist so the beam axis passes through T, and lean
      // toward the glass so the beam lands there.
      for (let j = 0; j < 3; j++) {
        const k = fk(S, p);
        p = clampPose({ ...p, a3: Math.atan2(T.y - k.O.y, T.x - k.O.x), throw: Math.hypot(T.x - k.O.x, T.y - k.O.y) });
      }
      // Elbow, then shoulder: turn the rest of the chain about that joint.
      let done = false;
      for (const joint of ['E', 'S'] as const) {
        const k = fk(S, p);
        const J = joint === 'E' ? k.E : S;
        if (Math.hypot(k.spot.x - T.x, k.spot.y - T.y) < 0.5) { done = true; break; }
        const t = wrap(Math.atan2(T.y - J.y, T.x - J.x) - Math.atan2(k.spot.y - J.y, k.spot.x - J.x));
        p = joint === 'E'
          ? clampPose({ ...p, a2: p.a2 + t, a3: p.a3 + t })
          : clampPose({ ...p, a1: p.a1 + t, a2: p.a2 + t, a3: p.a3 + t });
      }
      if (done) break;
    }
    return p;
  }
}

/** Starting poses for spotTo when the current one is stuck: [shoulder, elbow, head] degrees. */
const SEEDS: [number, number, number][] = [
  [-75, -60, -110], [-75, -120, -60], [-100, -40, -140], [-130, -90, -40], [-70, -30, -30], [-150, -140, -100], [-65, -150, -140],
];
