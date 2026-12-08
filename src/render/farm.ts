import { hash1, hash2 } from '../sim/rng';
import { MONTH_START } from '../sim/constants';
import { calendarDate, dayOfYear, timeOfDay } from '../sim/sim';
import { sp } from '../sim/species';
import type { Farm, SimState } from '../sim/types';
import { getArt, type Img } from './art';
import DESK from '../art/desk.json';

// Ant farm mode: the colony lives in a big glass-fronted farm standing on a
// classroom desk. The room (wall, window, desk, farm frame and the things on
// the desk) is painted once into an off-screen picture at 1 art pixel = 2 mm,
// then scaled up without smoothing, so it stays chunky pixel art at every zoom.

/** World mm per art pixel. */
const P = 2;
/** Frame rail thickness (mm). */
export const RAIL = 36;
/** The bottom rail is a little deeper: it is the farm's base. */
const BASE = 44;
/** Height of the feet that hold the farm up off the desk. */
const FEET = 30;

type RGB = [number, number, number];

export interface FarmLayout {
  /** Outer edges of the wooden frame. */
  ox0: number;
  ox1: number;
  oy0: number;
  oy1: number;
  /** Top of the desk. */
  desk: number;
  /** The box the camera fits on screen at the widest zoom. */
  fit: { x0: number; y0: number; x1: number; y1: number };
}

export function farmLayout(f: Farm): FarmLayout {
  const ox0 = f.x0 - RAIL;
  const ox1 = f.x1 + RAIL;
  const oy0 = f.lid - RAIL;
  const oy1 = f.floor + BASE;
  const desk = oy1 + FEET;
  return { ox0, ox1, oy0, oy1, desk, fit: { x0: ox0 - 24, y0: oy0 - 16, x1: ox1 + 24, y1: desk + 34 } };
}

// Scene extent painted into the picture (world mm, relative to the farm).
const SX0 = -1700;
const SX1 = 1700;
const SY0 = -1000;
const SY1 = 1500;

type Box = { x: number; y: number; w: number; h: number };

/** Where the desk clock stands, right of the farm, and its screen (where the time is drawn). */
function clockBox(L: FarmLayout, art: boolean): Box & { screen: Box } {
  if (art) {
    // SpriteCook clock, 1 sprite pixel = 1 art pixel (P mm), standing on the desk.
    const [sw, sh] = DESK.clock.size;
    const [qx, qy, qw, qh] = DESK.clock.screen;
    const x = L.ox1 + 46, y = L.desk - sh * P;
    return { x, y, w: sw * P, h: sh * P, screen: { x: x + qx * P, y: y + qy * P, w: qw * P, h: qh * P } };
  }
  const w = 150, h = 84;
  const x = L.ox1 + 46, y = L.desk - 8 - h;
  return { x, y, w, h, screen: { x: x + 8, y: y + 8, w: w - 16, h: h - 16 } };
}

type DeskArt = Record<keyof ReturnType<typeof getArt>['desk'], Img>;

/** The SpriteCook desk scene, once every piece has loaded (else the pixel drawing is used). */
function deskArt(): DeskArt | null {
  const d = getArt().desk;
  for (const v of Object.values(d)) if (!v?.ready) return null;
  return d as DeskArt;
}

const lumCache = new WeakMap<HTMLImageElement, { w: number; h: number; k: Float32Array }>();

/**
 * A texture as a brightness multiplier around 1, so the scene keeps its own colours and
 * only takes the texture's detail (wood grain, wall plaster). `strength` scales the detail.
 */
function texture(im: Img, strength: number, vertical = false): (px: number, py: number) => number {
  let t = lumCache.get(im.img);
  if (!t) {
    const c = document.createElement('canvas');
    c.width = im.img.width;
    c.height = im.img.height;
    const g = c.getContext('2d')!;
    g.drawImage(im.img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    const k = new Float32Array(c.width * c.height);
    let sum = 0;
    for (let i = 0; i < k.length; i++) sum += k[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.55 + d[i * 4 + 2] * 0.15;
    const mean = sum / k.length || 1;
    for (let i = 0; i < k.length; i++) k[i] /= mean;
    t = { w: c.width, h: c.height, k };
    lumCache.set(im.img, t);
  }
  const { w, h, k } = t;
  return (px, py) => {
    const a = vertical ? py : px;
    const b = vertical ? px : py;
    return 1 + (k[(((b % h) + h) % h) * w + (((a % w) + w) % w)] - 1) * strength;
  };
}

const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_ABBR = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const WALL: RGB = [196, 214, 196];
const WALL_STRIPE: RGB = [184, 204, 186];
const DESK_TOP: RGB = [176, 118, 66];
const DESK_EDGE: RGB = [204, 146, 88];
const DESK_FRONT: RGB = [140, 88, 48];
const WOOD: RGB = [160, 102, 54];
const WOOD_DARK: RGB = [118, 72, 36];
const WOOD_LIGHT: RGB = [196, 136, 78];

function pack(c: RGB, a = 255): number {
  const cl = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return ((a << 24) | (cl(c[2]) << 16) | (cl(c[1]) << 8) | cl(c[0])) >>> 0;
}
function shade(c: RGB, k: number): RGB {
  return [c[0] * k, c[1] * k, c[2] * k];
}

class Painter {
  readonly w: number;
  readonly h: number;
  readonly buf: Uint32Array;
  readonly img: ImageData;
  constructor(readonly cx: number) {
    this.w = (SX1 - SX0) / P;
    this.h = (SY1 - SY0) / P;
    this.img = new ImageData(this.w, this.h);
    this.buf = new Uint32Array(this.img.data.buffer);
  }
  /** Fill a world-space rectangle (mm). `tex` can vary each pixel's colour. */
  rect(x: number, y: number, w: number, h: number, c: RGB, tex?: (px: number, py: number) => number): void {
    const px0 = Math.max(0, Math.floor((x - this.cx - SX0) / P));
    const py0 = Math.max(0, Math.floor((y - SY0) / P));
    const px1 = Math.min(this.w, Math.floor((x + w - this.cx - SX0) / P));
    const py1 = Math.min(this.h, Math.floor((y + h - SY0) / P));
    for (let py = py0; py < py1; py++) {
      for (let px = px0; px < px1; px++) {
        const k = tex ? tex(px, py) : 1;
        if (k < 0) continue;
        this.buf[py * this.w + px] = pack(k === 1 ? c : shade(c, k));
      }
    }
  }
  /** Clear a rectangle to transparent (window glass, so the sky shows through). */
  clear(x: number, y: number, w: number, h: number): void {
    const px0 = Math.max(0, Math.floor((x - this.cx - SX0) / P));
    const py0 = Math.max(0, Math.floor((y - SY0) / P));
    const px1 = Math.min(this.w, Math.floor((x + w - this.cx - SX0) / P));
    const py1 = Math.min(this.h, Math.floor((y + h - SY0) / P));
    for (let py = py0; py < py1; py++) for (let px = px0; px < px1; px++) this.buf[py * this.w + px] = 0;
  }
  /** A filled circle. */
  disc(x: number, y: number, r: number, c: RGB): void {
    this.rect(x - r, y - r, 2 * r, 2 * r, c, (px, py) => {
      const wx = px * P + SX0 + this.cx + P / 2 - x;
      const wy = py * P + SY0 + P / 2 - y;
      return wx * wx + wy * wy <= r * r ? 1 : -1;
    });
  }
  /** A thick line made of square dabs. */
  line(x0: number, y0: number, x1: number, y1: number, r: number, c: RGB): void {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / P);
    for (let i = 0; i <= n; i++) {
      const t = i / Math.max(1, n);
      this.rect(Math.round(x0 + (x1 - x0) * t - r), Math.round(y0 + (y1 - y0) * t - r), 2 * r, 2 * r, c);
    }
  }
}

/** Wood grain: long streaks along the board, with a few knots. */
function grain(seed: number, vertical: boolean): (px: number, py: number) => number {
  return (px, py) => {
    const a = vertical ? px : py;
    const b = vertical ? py : px;
    const streak = hash1(a, seed) < 0.22 ? 0.86 : hash1(a, seed + 1) < 0.15 ? 1.08 : 1;
    const wobble = hash2(a, b >> 3, seed + 2) < 0.08 ? 0.92 : 1;
    const knot = hash2(a >> 1, b >> 2, seed + 3) < 0.003 ? 0.8 : 1;
    return streak * wobble * knot * (0.97 + hash2(px, py, seed) * 0.06);
  };
}

export class FarmScene {
  private back: HTMLCanvasElement | null = null;
  private front: HTMLCanvasElement | null = null;
  private key = '';

  /** Paint the room once per farm (cheap to redraw every frame after that). */
  private build(f: Farm): void {
    const art = deskArt();
    const key = `${f.x0},${f.x1},${f.floor},${f.lid},${art ? 1 : 0}`;
    if (key === this.key) return;
    this.key = key;
    const L = farmLayout(f);
    const cx = (f.x0 + f.x1) / 2;
    const toCanvas = (p: Painter) => {
      const c = document.createElement('canvas');
      c.width = p.w;
      c.height = p.h;
      c.getContext('2d')!.putImageData(p.img, 0, 0);
      return c;
    };

    // ---------- back: wall, window, cork board, desk ----------
    const b = new Painter(cx);
    // With SpriteCook art: plaster wall and real wood grain as textures, and sprites
    // for the cork board, lamp, clock, pencil cup and magnifying glass.
    const woodH = (seed: number, vertical: boolean) => (art ? texture(art.wood, 0.9, vertical) : grain(seed, vertical));
    const wallTex = art ? texture(art.wall, 1.2) : (px: number, py: number) => {
      const stripe = Math.floor((px * P) / 40) % 2 === 0;
      return (stripe ? 1 : WALL_STRIPE[1] / WALL[1]) * (0.985 + hash2(px, py, 5) * 0.03);
    };
    b.rect(cx + SX0, SY0, SX1 - SX0, L.desk - SY0, WALL, wallTex);
    // Skirting shadow just above the desk.
    b.rect(cx + SX0, L.desk - 8, SX1 - SX0, 8, shade(WALL, 0.86));
    // Window on the left, showing the sky (drawn under this picture).
    const wx0 = L.ox0 - 760, wx1 = L.ox0 - 220, wy0 = -820, wy1 = 40;
    b.rect(wx0 - 28, wy0 - 28, wx1 - wx0 + 56, wy1 - wy0 + 56, [236, 232, 220]);
    b.rect(wx0 - 28, wy1 + 12, wx1 - wx0 + 56, 16, [214, 208, 194]);
    b.rect(wx0 - 44, wy1 + 28, wx1 - wx0 + 88, 18, [242, 238, 228]); // sill
    b.rect(wx0 - 44, wy1 + 46, wx1 - wx0 + 88, 6, shade(WALL, 0.8));
    b.clear(wx0, wy0, wx1 - wx0, wy1 - wy0);
    const mx = (wx0 + wx1) / 2;
    const my = (wy0 + wy1) / 2;
    b.rect(mx - 8, wy0, 16, wy1 - wy0, [236, 232, 220]);
    b.rect(wx0, my - 8, wx1 - wx0, 16, [236, 232, 220]);
    // Cork board with pinned worksheets on the right.
    const kx0 = L.ox1 + 240, kx1 = L.ox1 + 740, ky0 = -760, ky1 = -300;
    b.rect(kx0 - 16, ky0 - 16, kx1 - kx0 + 32, ky1 - ky0 + 32, WOOD, woodH(11, false));
    b.rect(kx0, ky0, kx1 - kx0, ky1 - ky0, [196, 150, 98], (px, py) => (hash2(px, py, 21) < 0.25 ? 0.88 : hash2(px, py, 22) < 0.1 ? 1.1 : 1));
    const papers: [number, number, number, number, RGB, RGB][] = [
      [kx0 + 30, ky0 + 34, 150, 196, [250, 248, 236], [120, 150, 200]],
      [kx0 + 210, ky0 + 60, 120, 150, [255, 236, 150], [200, 120, 60]],
      [kx0 + 352, ky0 + 26, 118, 170, [236, 246, 255], [90, 160, 90]],
      [kx0 + 190, ky0 + 250, 170, 120, [255, 255, 255], [220, 90, 80]],
    ];
    for (const [x, y, w, h, paper, ink] of art ? [] : papers) {
      b.rect(x + 6, y + 6, w, h, shade([196, 150, 98], 0.7));
      b.rect(x, y, w, h, paper);
      for (let ly = y + 28; ly < y + h - 14; ly += 16) b.rect(x + 14, ly, (w - 28) * (0.55 + hash1(ly, x) * 0.45), 4, ink);
      b.rect(x + 14, y + 10, w * 0.5, 8, shade(ink, 0.7));
      b.disc(x + w / 2, y + 4, 7, [220, 50, 50]);
    }
    // Desk: top board, front edge, drawer.
    b.rect(cx + SX0, L.desk, SX1 - SX0, 26, DESK_TOP, woodH(31, false));
    b.rect(cx + SX0, L.desk, SX1 - SX0, 4, DESK_EDGE);
    b.rect(cx + SX0, L.desk + 26, SX1 - SX0, 10, shade(DESK_TOP, 0.75));
    b.rect(cx + SX0, L.desk + 36, SX1 - SX0, SY1 - L.desk - 36, DESK_FRONT, woodH(37, false));
    for (const dx of [-760, 160]) {
      const x = cx + dx;
      b.rect(x, L.desk + 70, 600, 220, shade(DESK_FRONT, 0.86));
      b.rect(x + 6, L.desk + 76, 588, 208, DESK_FRONT, woodH(41 + dx, false));
      b.rect(x + 260, L.desk + 160, 80, 18, [210, 196, 160]);
      b.rect(x + 260, L.desk + 174, 80, 4, [140, 128, 100]);
    }
    // Soft shadow of the farm on the wall and desk.
    b.rect(L.ox0 + 18, L.oy0 + 18, L.ox1 - L.ox0, L.desk - L.oy0 - 18, shade(WALL, 0.88));
    b.rect(L.ox0 + 10, L.desk + 2, L.ox1 - L.ox0 + 20, 8, shade(DESK_TOP, 0.7));
    // Behind the glass: the farm's back is open glass, so the wall shows through,
    // slightly cooler.
    b.rect(f.x0, f.lid, f.x1 - f.x0, f.floor - f.lid, [178, 200, 200], (px, py) => 0.98 + hash2(px, py, 9) * 0.03);
    this.back = toCanvas(b);
    if (art) {
      // The cork board sprite over the plain board (its own frame and pinned papers).
      const bw = DESK.cork_board.size[0] * P, bh = DESK.cork_board.size[1] * P;
      this.sprite(this.back, art.cork_board, cx, (kx0 + kx1) / 2 - bw / 2, (ky0 + ky1) / 2 - bh / 2);
    }

    // ---------- front: farm frame, feet, desk things ----------
    const fr = new Painter(cx);
    // Feet.
    for (const fx of [L.ox0 + 70, L.ox1 - 70 - 120]) {
      fr.rect(fx, L.oy1, 120, FEET, WOOD_DARK, woodH(51 + fx, false));
      fr.rect(fx - 20, L.desk - 10, 160, 10, WOOD, woodH(53 + fx, false));
    }
    // Rails: left, right, top (lid), bottom (base). Vertical grain on the sides.
    fr.rect(L.ox0, L.oy0, RAIL, L.oy1 - L.oy0, WOOD, woodH(61, true));
    fr.rect(f.x1, L.oy0, RAIL, L.oy1 - L.oy0, WOOD, woodH(62, true));
    fr.rect(L.ox0, L.oy0, L.ox1 - L.ox0, RAIL, WOOD, woodH(63, false));
    fr.rect(L.ox0, f.floor, L.ox1 - L.ox0, BASE, WOOD, woodH(64, false));
    // Bevels: light on top/left edges, dark on bottom/right, and an inner lip.
    fr.rect(L.ox0, L.oy0, L.ox1 - L.ox0, 4, WOOD_LIGHT);
    fr.rect(L.ox0, L.oy0, 4, L.oy1 - L.oy0, WOOD_LIGHT);
    fr.rect(L.ox0, L.oy1 - 4, L.ox1 - L.ox0, 4, WOOD_DARK);
    fr.rect(L.ox1 - 4, L.oy0, 4, L.oy1 - L.oy0, WOOD_DARK);
    fr.rect(f.x0 - 4, f.lid - 4, f.x1 - f.x0 + 8, 4, WOOD_DARK);
    fr.rect(f.x0 - 4, f.lid - 4, 4, f.floor - f.lid + 8, WOOD_DARK);
    fr.rect(f.x0 - 4, f.floor, f.x1 - f.x0 + 8, 4, WOOD_LIGHT);
    fr.rect(f.x1, f.lid - 4, 4, f.floor - f.lid + 8, WOOD_LIGHT);
    // House style: a one-pixel dark outline (the UI kit's #2b1a10) around the whole frame.
    const INK: [number, number, number] = [43, 26, 16];
    fr.rect(L.ox0 - P, L.oy0 - P, L.ox1 - L.ox0 + 2 * P, P, INK);
    fr.rect(L.ox0 - P, L.oy1, L.ox1 - L.ox0 + 2 * P, P, INK);
    fr.rect(L.ox0 - P, L.oy0, P, L.oy1 - L.oy0, INK);
    fr.rect(L.ox1, L.oy0, P, L.oy1 - L.oy0, INK);
    // Air holes in the lid (covered with fine mesh so ants cannot get out).
    for (let x = f.x0 + 60; x < f.x1 - 40; x += 90) {
      fr.disc(x, L.oy0 + RAIL / 2, 7, [60, 40, 24]);
      fr.disc(x, L.oy0 + RAIL / 2, 4, [110, 110, 110]);
    }
    // Brass corner screws.
    for (const [x, y] of [[L.ox0 + 18, L.oy0 + 18], [L.ox1 - 18, L.oy0 + 18], [L.ox0 + 18, L.oy1 - 22], [L.ox1 - 18, L.oy1 - 22]]) {
      fr.disc(x, y, 7, [150, 120, 50]);
      fr.disc(x - 1, y - 1, 5, [222, 190, 96]);
      fr.rect(x - 4, y - 1, 8, 2, [120, 92, 36]);
    }
    // Brass name plate on the base (text is drawn on top, so it stays sharp).
    const plateW = 300;
    fr.rect(cx - plateW / 2 - 4, f.floor + 6, plateW + 8, BASE - 12, [120, 92, 36]);
    fr.rect(cx - plateW / 2, f.floor + 8, plateW, BASE - 16, [214, 180, 90], (px, py) => (hash2(px >> 1, py, 71) < 0.1 ? 1.08 : 1));
    if (!art) {
      // Desk lamp, right of the farm: base, two arm pieces, and the shade
      // turned toward the glass.
      const lx = L.ox1 + 380;
      const elbowX = lx + 30, elbowY = L.desk - 250;
      const shx = L.ox1 + 250, shy = L.desk - 330;
      fr.rect(lx - 50, L.desk - 14, 100, 14, [60, 70, 90]);
      fr.rect(lx - 40, L.desk - 20, 80, 6, [80, 92, 116]);
      fr.line(lx, L.desk - 20, elbowX, elbowY, 5, [70, 82, 104]);
      fr.disc(elbowX, elbowY, 9, [50, 58, 74]);
      fr.line(elbowX, elbowY, shx + 30, shy - 10, 5, [70, 82, 104]);
      for (let i = 0; i < 50; i += P) {
        const half = 16 + i * 0.8;
        fr.rect(shx - half - i * 0.6, shy - 20 + i, 2 * half, P, i < 4 ? [110, 130, 170] : [74, 96, 148]);
      }
      fr.rect(shx - 70, shy + 28, 64, 6, [250, 236, 170]); // bulb
      this.lampShade = { x: shx - 40, y: shy + 30 };
      // Desk clock, right next to the farm (time and date are drawn on its screen each frame).
      const c = clockBox(L, false);
      fr.rect(c.x - 6, L.desk - 8, 18, 8, [40, 40, 48]);
      fr.rect(c.x + c.w - 12, L.desk - 8, 18, 8, [40, 40, 48]);
      fr.rect(c.x, c.y, c.w, c.h, [58, 62, 74]);
      fr.rect(c.x, c.y, c.w, 4, [92, 98, 116]);
      fr.rect(c.x + c.w - 4, c.y, 4, c.h, [40, 42, 52]);
      fr.rect(c.x + 8, c.y + 8, c.w - 16, c.h - 16, [24, 30, 26]);
      fr.rect(c.x + c.w / 2 - 14, c.y - 6, 28, 6, [190, 60, 50]); // snooze button
      // Pencil cup and pencils, right of the farm.
      const px0 = L.ox1 + 220;
      const pencils: [number, number, RGB][] = [[12, 130, [240, 196, 40]], [30, 150, [220, 60, 50]], [48, 120, [60, 120, 210]], [62, 140, [80, 170, 80]]];
      for (const [dx, h, c] of pencils) {
        fr.rect(px0 + dx, L.desk - h, 10, h - 40, c);
        fr.rect(px0 + dx, L.desk - h, 10, 10, [236, 206, 160]);
        fr.rect(px0 + dx + 3, L.desk - h - 6, 4, 6, [60, 50, 40]);
      }
      fr.rect(px0, L.desk - 90, 84, 90, [200, 70, 60]);
      fr.rect(px0, L.desk - 90, 84, 8, [230, 110, 96]);
      fr.rect(px0 + 66, L.desk - 82, 18, 82, [160, 50, 44]);
      // A magnifying glass lying on the desk: for looking closely at the ants.
      const mgx = L.ox0 - 300;
      fr.line(mgx, L.desk - 6, mgx + 60, L.desk - 8, 6, [90, 50, 30]);
      fr.disc(mgx + 100, L.desk - 22, 22, [70, 70, 80]);
      fr.disc(mgx + 100, L.desk - 22, 17, [200, 226, 240]);
      fr.rect(mgx + 90, L.desk - 34, 6, 6, [250, 255, 255]);
    }
    this.front = toCanvas(fr);
    if (art) {
      const lampX = L.ox1 + 170, lampY = L.desk - DESK.lamp.size[1] * P;
      this.sprite(this.front, art.lamp, cx, lampX, lampY);
      this.lampShade = { x: lampX + DESK.lamp.bulb[0] * P, y: lampY + DESK.lamp.bulb[1] * P };
      const c = clockBox(L, true);
      this.sprite(this.front, art.clock, cx, c.x, c.y);
      this.sprite(this.front, art.pencil_cup, cx, L.ox0 - 170, L.desk - DESK.pencil_cup.size[1] * P);
      this.sprite(this.front, art.magnifier, cx, L.ox0 - 320, L.desk - DESK.magnifier.size[1] * P + 4);
    }
  }

  /** Draw a sprite into a scene picture at world (x, y), 1 sprite pixel = 1 art pixel. */
  private sprite(c: HTMLCanvasElement, im: Img, cx: number, x: number, y: number): void {
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.drawImage(im.img, Math.round((x - cx - SX0) / P), Math.round((y - SY0) / P));
  }

  /** Where the lamp's bulb is, for the night glow. */
  private lampShade = { x: 0, y: 0 };

  /** Paint the picture on screen (world-space rectangle scaled by the camera). */
  private blit(g: CanvasRenderingContext2D, c: HTMLCanvasElement, f: Farm, toScreen: (x: number, y: number) => [number, number], z: number): void {
    const cx = (f.x0 + f.x1) / 2;
    const [sx, sy] = toScreen(cx + SX0, SY0);
    g.drawImage(c, Math.floor(sx), Math.floor(sy), Math.ceil((SX1 - SX0) * z), Math.ceil((SY1 - SY0) * z));
  }

  /** The room behind the farm. `day` is 0 at night, 1 at noon. */
  drawBack(g: CanvasRenderingContext2D, s: SimState, W: number, H: number, toScreen: (x: number, y: number) => [number, number], z: number, day: number, dusk: number): void {
    const f = s.world.farm!;
    this.build(f);
    const L = farmLayout(f);
    // Beyond the picture: plain wall above the desk, desk below.
    const deskY = toScreen(0, L.desk)[1];
    g.fillStyle = rgb(WALL);
    g.fillRect(0, 0, W, Math.max(0, deskY));
    g.fillStyle = rgb(DESK_FRONT);
    g.fillRect(0, Math.max(0, deskY), W, H);
    // Sky through the window.
    const wx0 = L.ox0 - 760, wx1 = L.ox0 - 220, wy0 = -820, wy1 = 40;
    const [ax, ay] = toScreen(wx0, wy0);
    const [bx, by] = toScreen(wx1, wy1);
    const top = mix([18, 22, 52], [92, 158, 222], day);
    const bot = mix(mix([40, 44, 86], [178, 214, 238], day), [236, 150, 96], dusk * 0.7);
    const grad = g.createLinearGradient(0, ay, 0, by);
    grad.addColorStop(0, rgb(top));
    grad.addColorStop(1, rgb(bot));
    g.fillStyle = grad;
    g.fillRect(ax, ay, bx - ax, by - ay);
    if (day > 0.3) {
      // A tree outside.
      g.fillStyle = `rgba(70,120,60,${0.5 + 0.4 * day})`;
      const [tx, ty] = toScreen(wx0 + 120, wy1 - 300);
      g.fillRect(tx, ty, 260 * z, 300 * z);
      g.fillRect(tx + 60 * z, ty - 80 * z, 160 * z, 80 * z);
    } else {
      g.fillStyle = 'rgba(255,255,240,0.8)';
      for (let i = 0; i < 14; i++) {
        const [px, py] = toScreen(wx0 + hash1(i, 3) * (wx1 - wx0), wy0 + hash1(i, 4) * (wy1 - wy0) * 0.7);
        g.fillRect(Math.floor(px), Math.floor(py), Math.max(1, 2 * z), Math.max(1, 2 * z));
      }
    }
    this.blit(g, this.back!, f, toScreen, z);
  }

  /** The frame, glass and desk things in front of the sand. */
  drawFront(g: CanvasRenderingContext2D, s: SimState, toScreen: (x: number, y: number) => [number, number], z: number): void {
    const f = s.world.farm!;
    const L = farmLayout(f);
    // Glass: faint diagonal glare and a bright edge along the top.
    const [gx0, gy0] = toScreen(f.x0, f.lid);
    const [gx1, gy1] = toScreen(f.x1, f.floor);
    g.save();
    g.beginPath();
    g.rect(gx0, gy0, gx1 - gx0, gy1 - gy0);
    g.clip();
    g.fillStyle = 'rgba(255,255,255,0.07)';
    for (const [o, w] of [[0.08, 0.05], [0.16, 0.015], [0.62, 0.07], [0.72, 0.02]]) {
      const x = gx0 + (gx1 - gx0) * o;
      const ww = (gx1 - gx0) * w;
      g.beginPath();
      g.moveTo(x, gy0);
      g.lineTo(x + ww, gy0);
      g.lineTo(x + ww - (gy1 - gy0) * 0.5, gy1);
      g.lineTo(x - (gy1 - gy0) * 0.5, gy1);
      g.closePath();
      g.fill();
    }
    g.fillStyle = 'rgba(255,255,255,0.18)';
    g.fillRect(gx0, gy0, gx1 - gx0, Math.max(1, 2 * z));
    g.restore();
    this.blit(g, this.front!, f, toScreen, z);
    // Ruler printed on the left rail, in centimetres from the sand surface.
    const rx = toScreen(L.ox0 + RAIL - 2, 0)[0];
    g.fillStyle = 'rgba(40,24,10,0.85)';
    g.font = `${Math.max(9, Math.min(14, 11 * z))}px AntDigits, "Pixelify Sans", monospace`;
    g.textBaseline = 'middle';
    g.textAlign = 'right';
    const tickEvery = z >= 0.9 ? 1 : 5;
    const labelEvery = z >= 4 ? 1 : z >= 1.5 ? 5 : 10;
    const k = Math.min(1.5, z);
    for (let cm = 0; cm * 10 < f.floor; cm += tickEvery) {
      const sy = toScreen(0, cm * 10)[1];
      const long = cm % 10 === 0 ? 14 : cm % 5 === 0 ? 9 : 5;
      g.fillRect(rx - long * k, Math.round(sy), Math.max(1, long * k), Math.max(1, Math.min(2, z)));
      if (cm % labelEvery === 0) g.fillText(cm ? `${cm} cm` : '0', rx - 16 * k, sy + 1);
    }
    g.textAlign = 'left';
    // Name plate.
    const [nx, ny] = toScreen((f.x0 + f.x1) / 2, f.floor + BASE / 2);
    const name = `ANT FARM · ${sp(s).common}`;
    g.font = `600 ${Math.max(8, 13 * z)}px AntDigits, "Pixelify Sans", monospace`;
    g.textAlign = 'center';
    g.fillStyle = '#4a3410';
    g.fillText(name, nx, ny + 1);
    g.textAlign = 'left';
    this.drawClock(g, s, L, toScreen, z);
  }

  /** The desk clock shows the colony's time of day and date (a real date when the farm was started today). */
  private drawClock(g: CanvasRenderingContext2D, s: SimState, L: FarmLayout, toScreen: (x: number, y: number) => [number, number], z: number): void {
    const c = clockBox(L, !!deskArt()).screen;
    const [sx, sy] = toScreen(c.x, c.y);
    const w = c.w * z;
    const h = c.h * z;
    if (w < 24) return;
    const mins = Math.floor(timeOfDay(s) * 24 * 60);
    const hh = Math.floor(mins / 60);
    const mm = mins % 60;
    const time = `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')}`;
    const cal = calendarDate(s);
    let date: string;
    if (cal) date = `${DAY_NAMES[cal.weekday]} ${MONTH_ABBR[cal.month]} ${cal.day} ${cal.year}`;
    else {
      const doy = dayOfYear(s);
      let m = 11;
      while (MONTH_START[m] > doy) m--;
      date = `${MONTH_ABBR[m]} ${doy - MONTH_START[m] + 1}`;
    }
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#ff5a3c';
    g.font = `600 ${Math.round(h * 0.5)}px AntDigits, "Pixelify Sans", monospace`;
    g.fillText(time, sx + w / 2 - h * 0.12, sy + h * 0.36);
    g.font = `600 ${Math.max(6, Math.round(h * 0.18))}px AntDigits, "Pixelify Sans", monospace`;
    g.fillText(hh < 12 ? 'AM' : 'PM', sx + w - h * 0.24, sy + h * 0.22);
    g.fillStyle = '#ffb08a';
    g.font = `${Math.max(6, Math.round(h * 0.22))}px AntDigits, "Pixelify Sans", monospace`;
    g.fillText(date, sx + w / 2, sy + h * 0.8);
    g.restore();
  }

  /** At night the desk lamp is on: a warm pool of light over the top of the farm. */
  drawLamp(g: CanvasRenderingContext2D, toScreen: (x: number, y: number) => [number, number], z: number, night: number): void {
    if (night > 0.05) {
      const [lx, ly] = toScreen(this.lampShade.x, this.lampShade.y);
      const r = 520 * z;
      const glow = g.createRadialGradient(lx, ly, 0, lx, ly, r);
      glow.addColorStop(0, `rgba(255,226,150,${0.35 * night})`);
      glow.addColorStop(1, 'rgba(255,226,150,0)');
      g.fillStyle = glow;
      g.fillRect(lx - r, ly - r, 2 * r, 2 * r);
    }
  }
}

function mix(a: number[], b: number[], t: number): number[] {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
function rgb(c: number[]): string {
  return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
}
