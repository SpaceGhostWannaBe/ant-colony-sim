// Drawing the posable desk lamp: the lamp sprite is cut into its four rigid
// parts (base, lower arm, upper arm, head) once, and each pose is redrawn at the
// desk scene's pixel size (1 art pixel = 2 mm). Parts are turned with a
// RotSprite-style method (enlarge 8x with Scale2x, rotate, sample back down),
// which keeps the 1 px outlines unbroken instead of the ragged edges of a plain
// nearest-neighbour turn.

import type { Img } from './art';
import { LAMP_PX as P, LAMP_SPRITE, LampRig, REST, L1, L2, type Pose } from './lampRig';

export const enum LampPart { None = 0, Base = 1, Lower = 2, Upper = 3, Head = 4 }

interface Piece {
  /** Cropped pixels, enlarged 8x (RGBA packed in a Uint32Array). */
  hi: Uint32Array;
  hw: number;
  hh: number;
  /** Crop origin in sprite pixels. */
  ox: number;
  oy: number;
  w: number;
  h: number;
  /** Pivot in sprite pixels, and the part's direction in the sprite. */
  pivot: readonly [number, number];
  rest: number;
}

const UP = 8;

function inPoly(x: number, y: number, poly: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segDist(px: number, py: number, a: readonly number[], b: readonly number[]): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}

/** Which rigid part a sprite pixel belongs to. Hand-placed outlines from the sprite. */
function partOf(x: number, y: number): LampPart {
  const { shoulder: S, elbow: E, wrist: W } = LAMP_SPRITE;
  if (y >= 124) return LampPart.Base;
  // The shade, its hanging loop, and the bulb (not the wrist knuckle, which is on the arm).
  const shade = [[0, 30], [30, 3], [37, 0], [54, 0], [54, 15], [41, 17], [40, 28], [46, 31], [47, 57], [0, 57]];
  if (inPoly(x + 0.5, y + 0.5, shade)) return LampPart.Head;
  // Elbow and wrist knuckles ride on the upper arm (drawn over the lower one).
  if (Math.hypot(x + 0.5 - E[0], y + 0.5 - E[1]) < 8 || Math.hypot(x + 0.5 - W[0], y + 0.5 - W[1]) < 7) return LampPart.Upper;
  return segDist(x + 0.5, y + 0.5, S, E) <= segDist(x + 0.5, y + 0.5, E, W) ? LampPart.Lower : LampPart.Upper;
}

/** Scale2x (EPX): doubles pixel art without blurring, rounding diagonal steps. */
function scale2x(src: Uint32Array, w: number, h: number): Uint32Array {
  const out = new Uint32Array(w * h * 4);
  const at = (x: number, y: number) => src[Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = at(x, y), a = at(x, y - 1), b = at(x + 1, y), c = at(x - 1, y), d = at(x, y + 1);
      let e0 = p, e1 = p, e2 = p, e3 = p;
      if (c === a && c !== d && a !== b) e0 = a;
      if (a === b && a !== c && b !== d) e1 = b;
      if (d === c && d !== b && c !== a) e2 = c;
      if (b === d && b !== a && d !== c) e3 = d;
      const o = y * 2 * w * 2 + x * 2;
      out[o] = e0;
      out[o + 1] = e1;
      out[o + 2 * w] = e2;
      out[o + 2 * w + 1] = e3;
    }
  }
  return out;
}

/** The lamp turned off: the warm inside of the shade and the bulb go dim grey. */
function unlit(c: number): number {
  const r = c & 255, g = (c >>> 8) & 255, b = (c >>> 16) & 255, a = c >>> 24;
  if (!(r > 140 && r - b > 50 && r >= g)) return c;
  const l = r * 0.3 + g * 0.55 + b * 0.15;
  const k = l > 200 ? 0.62 : 0.4;
  return ((a << 24) | (Math.round(l * k * 0.95) << 16) | (Math.round(l * k * 0.85) << 8) | Math.round(l * k * 0.8)) >>> 0;
}

function piece(data: Uint32Array, sw: number, sh: number, part: LampPart, pivot: readonly [number, number], rest: number, recolor?: (c: number) => number): Piece {
  let x0 = sw, y0 = sh, x1 = -1, y1 = -1;
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
    if (data[y * sw + x] >>> 24 && partOf(x, y) === part) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  }
  // One clear pixel of margin so Scale2x sees the outside.
  x0 = Math.max(0, x0 - 1); y0 = Math.max(0, y0 - 1); x1 = Math.min(sw - 1, x1 + 1); y1 = Math.min(sh - 1, y1 + 1);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  let px: Uint32Array = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = data[(y + y0) * sw + x + x0];
    if (c >>> 24 && partOf(x + x0, y + y0) === part) px[y * w + x] = recolor ? recolor(c) : c;
  }
  let hw = w, hh = h;
  for (let s = 1; s < UP; s *= 2) { px = scale2x(px, hw, hh); hw *= 2; hh *= 2; }
  return { hi: px, hw, hh, ox: x0, oy: y0, w, h, pivot, rest };
}

/** Half the size of the lamp picture, in art pixels around the shoulder. */
const R = Math.ceil((L1 + L2) / P) + 72;

export class LampView {
  readonly rig = new LampRig();
  private pieces: { base: Piece; lower: Piece; upper: Piece; head: Piece; headOff: Piece } | null = null;
  private src: HTMLImageElement | null = null;
  readonly canvas: HTMLCanvasElement = document.createElement('canvas');
  /** Which part covers each art pixel of the picture (for picking). */
  private ids = new Uint8Array(4 * R * R);
  /** World position of the picture's top-left corner. */
  origin = { x: 0, y: 0 };
  private drawn = '';

  constructor() {
    this.canvas.width = this.canvas.height = 2 * R;
  }

  private load(im: Img): void {
    if (this.src === im.img) return;
    this.src = im.img;
    const c = document.createElement('canvas');
    c.width = im.img.width;
    c.height = im.img.height;
    const g = c.getContext('2d')!;
    g.drawImage(im.img, 0, 0);
    const d = new Uint32Array(g.getImageData(0, 0, c.width, c.height).data.buffer.slice(0));
    const { shoulder, elbow, wrist } = LAMP_SPRITE;
    const sw = c.width, sh = c.height;
    this.pieces = {
      base: piece(d, sw, sh, LampPart.Base, shoulder, 0),
      lower: piece(d, sw, sh, LampPart.Lower, shoulder, REST.a1),
      upper: piece(d, sw, sh, LampPart.Upper, elbow, REST.a2),
      head: piece(d, sw, sh, LampPart.Head, wrist, REST.a3),
      headOff: piece(d, sw, sh, LampPart.Head, wrist, REST.a3, unlit),
    };
    this.drawn = '';
  }

  /**
   * Redraw the lamp picture if the pose or light changed. `grid` is the world x/y of
   * any desk-scene pixel corner, so the lamp's pixels line up with the scene's.
   */
  update(im: Img | null, on: boolean, grid: { x: number; y: number }): boolean {
    if (!im?.ready) return false;
    this.load(im);
    const S = this.rig.S;
    this.origin = {
      x: grid.x + Math.round((S.x - R * P - grid.x) / P) * P,
      y: grid.y + Math.round((S.y - R * P - grid.y) / P) * P,
    };
    const p = this.rig.pose;
    const key = `${p.a1},${p.a2},${p.a3},${on},${this.origin.x},${this.origin.y}`;
    if (key === this.drawn) return true;
    this.drawn = key;
    const n = 2 * R;
    const out = new ImageData(n, n);
    const px = new Uint32Array(out.data.buffer);
    this.ids.fill(0);
    const k = this.rig.fk();
    const P_ = this.pieces!;
    this.stamp(px, P_.base, S, 0, LampPart.Base);
    this.stamp(px, P_.lower, S, p.a1 - REST.a1, LampPart.Lower);
    this.stamp(px, P_.upper, k.E, p.a2 - REST.a2, LampPart.Upper);
    this.stamp(px, on ? P_.head : P_.headOff, k.W, p.a3 - REST.a3, LampPart.Head);
    this.canvas.getContext('2d')!.putImageData(out, 0, 0);
    return true;
  }

  /** Turn a piece by `t` about its pivot, placed with the pivot at world point J. */
  private stamp(px: Uint32Array, pc: Piece, J: { x: number; y: number }, t: number, id: LampPart): void {
    const n = 2 * R;
    const c = Math.cos(t), s = Math.sin(t);
    // Bounding box of the turned piece, in picture pixels.
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    for (const [u, v] of [[pc.ox, pc.oy], [pc.ox + pc.w, pc.oy], [pc.ox, pc.oy + pc.h], [pc.ox + pc.w, pc.oy + pc.h]]) {
      const dx = (u - pc.pivot[0]) * P, dy = (v - pc.pivot[1]) * P;
      const wx = J.x + dx * c - dy * s, wy = J.y + dx * s + dy * c;
      const ix = (wx - this.origin.x) / P, iy = (wy - this.origin.y) / P;
      bx0 = Math.min(bx0, ix); by0 = Math.min(by0, iy); bx1 = Math.max(bx1, ix); by1 = Math.max(by1, iy);
    }
    const x0 = Math.max(0, Math.floor(bx0)), y0 = Math.max(0, Math.floor(by0));
    const x1 = Math.min(n - 1, Math.ceil(bx1)), y1 = Math.min(n - 1, Math.ceil(by1));
    for (let iy = y0; iy <= y1; iy++) {
      for (let ix = x0; ix <= x1; ix++) {
        // Pixel centre in the world, turned back into sprite pixels.
        const dx = this.origin.x + (ix + 0.5) * P - J.x, dy = this.origin.y + (iy + 0.5) * P - J.y;
        const u = (dx * c + dy * s) / P + pc.pivot[0] - pc.ox;
        const v = (-dx * s + dy * c) / P + pc.pivot[1] - pc.oy;
        if (u < 0 || v < 0 || u >= pc.w || v >= pc.h) continue;
        const col = pc.hi[Math.floor(v * UP) * pc.hw + Math.floor(u * UP)];
        if (col >>> 24) {
          px[iy * n + ix] = col;
          this.ids[iy * n + ix] = id;
        }
      }
    }
  }

  /** Which part of the lamp is drawn at world point (x, y). */
  partAt(x: number, y: number): LampPart {
    if (!this.pieces) return LampPart.None;
    const ix = Math.floor((x - this.origin.x) / P), iy = Math.floor((y - this.origin.y) / P);
    const n = 2 * R;
    if (ix < 0 || iy < 0 || ix >= n || iy >= n) return LampPart.None;
    // A little slack: thin arms are hard to hit, so look one pixel around too.
    let best = this.ids[iy * n + ix];
    if (!best) {
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const jx = ix + ox, jy = iy + oy;
        if (jx >= 0 && jy >= 0 && jx < n && jy < n && this.ids[jy * n + jx]) { best = this.ids[jy * n + jx]; break; }
      }
    }
    return best as LampPart;
  }

  /** The picture's size in world mm. */
  get size(): number {
    return 2 * R * P;
  }
}

export type { Pose };
