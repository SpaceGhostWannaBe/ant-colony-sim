import { smooth } from '../sim/rng';

// The sky by time of day: one set of formulas for the sky over the nest, the
// window behind the ant farm and the clock panel's little dial. Times run
// from 0 (midnight) to 1; the sun is up from about 6 AM to 7 PM.

export type RGB = [number, number, number];

export function mix(a: RGB, b: RGB, t: number): RGB {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
export function rgb(c: RGB): string {
  return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
}

export interface SkyLight {
  /** 0 at night, 1 by day. */
  day: number;
  /** Glow of sunrise and sunset, 0 to 1. */
  dusk: number;
  /** How dark it gets on the ground, 0 to 1. */
  night: number;
}

export const DAYLIGHT: SkyLight = { day: 1, dusk: 0, night: 0 };

export function skyLight(t: number): SkyLight {
  const sun = Math.sin(((t - 0.25) / 0.54) * Math.PI); // above 0 while the sun is up
  return {
    day: Math.max(0, Math.min(1, sun * 2 + 0.2)),
    dusk: t > 0.15 && t < 0.9 ? Math.max(0, 1 - Math.abs(sun) * 4) : 0,
    night: Math.max(0, Math.min(1, (0.05 - sun * 0.6) / 0.45)),
  };
}

export function skyTop(l: SkyLight): RGB {
  return mix([18, 22, 52], [92, 158, 222], l.day);
}
/** The sky from `y0` down to the horizon at `y1`, ready to fill with. */
export function skyGradient(g: CanvasRenderingContext2D, y0: number, y1: number, l: SkyLight): CanvasGradient {
  const grad = g.createLinearGradient(0, y0, 0, y1);
  grad.addColorStop(0, rgb(skyTop(l)));
  grad.addColorStop(1, rgb(mix(mix([40, 44, 86], [178, 214, 238], l.day), [236, 150, 96], l.dusk * 0.7)));
  return grad;
}

/** What is in the sky, and how far it has come on its arc from left (0) to right (1). */
export function sunOrMoon(t: number): { sun: boolean; p: number } {
  const sun = t > 0.22 && t < 0.82;
  return { sun, p: sun ? (t - 0.22) / 0.6 : ((t + 0.18) % 1) / 0.4 };
}

/** How brightly the farm's desk lamp shines on automatic: off by day, on by night, with a slow change between. */
export function lampLevel(night: number): number {
  return smooth(Math.max(0, Math.min(1, (night - 0.2) / 0.4)));
}
