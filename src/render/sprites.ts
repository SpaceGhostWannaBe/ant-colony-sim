import { Caste } from '../sim/types';

// Ant sprites are drawn pixel by pixel from simple body shapes, one per
// direction (8 directions) and leg pose (2 frames). One sprite pixel equals
// one world cell (1 mm), so a minor worker is about 7 mm long, like a real
// Florida harvester ant (1/4 to 3/8 inch) [UF].

export type Sprite = HTMLCanvasElement | OffscreenCanvas;

interface AntLook {
  len: number;
  head: number; // head radius
  thorax: number;
  gaster: number;
  body: string;
  dark: string;
  light: string;
  gasterCol: string;
  wings: boolean;
  legs: string;
}

const LOOKS: Record<number, AntLook> = {
  [Caste.Minor]: { len: 7, head: 1.25, thorax: 0.95, gaster: 1.5, body: '#9a3a20', dark: '#5c1e10', light: '#c8613a', gasterCol: '#7a2a18', wings: false, legs: '#4a180c' },
  [Caste.Major]: { len: 9, head: 2.1, thorax: 1.1, gaster: 1.7, body: '#93361d', dark: '#55190c', light: '#c45a32', gasterCol: '#74281a', wings: false, legs: '#45160b' },
  [Caste.Queen]: { len: 11, head: 1.7, thorax: 1.6, gaster: 2.4, body: '#8a321b', dark: '#4e170b', light: '#bf5a35', gasterCol: '#6a2414', wings: false, legs: '#3f140a' },
  [Caste.Male]: { len: 8, head: 1.1, thorax: 1.3, gaster: 1.5, body: '#2c2422', dark: '#151010', light: '#5a4a44', gasterCol: '#3a2e2a', wings: true, legs: '#120d0c' },
  [Caste.Gyne]: { len: 11, head: 1.7, thorax: 1.6, gaster: 2.4, body: '#8a321b', dark: '#4e170b', light: '#bf5a35', gasterCol: '#6a2414', wings: true, legs: '#3f140a' },
};
const CALLOW: Partial<AntLook> = { body: '#d9a27a', dark: '#a86c48', light: '#f0c9a6', gasterCol: '#c88d66', legs: '#a0603c' };

function makeCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

const SIZE = 17; // sprite size in world cells; ant centred at (8.5, 8.5)
/** Sprite pixels per world cell. Ants get twice the detail of the soil so they read clearly. */
const RES = 2;

function drawAnt(look: AntLook, dir: number, frame: number, flying: boolean): Sprite {
  const N = SIZE * RES;
  const c = makeCanvas(N, N);
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const ang = (dir * Math.PI) / 4;
  const ca = Math.cos(ang);
  const sa = Math.sin(ang);
  const L = look.len;
  // Segment centres along the body axis (head forward = +x), in cells.
  const hx = L / 2 - look.head;
  const tx = hx - look.head - look.thorax * 0.95;
  const gx = -L / 2 + look.gaster;
  const pix = new Map<number, string>();
  const put = (lx: number, ly: number, col: string, over = true) => {
    const X = Math.round(N / 2 - 0.5 + (lx * ca - ly * sa) * RES);
    const Y = Math.round(N / 2 - 0.5 + (lx * sa + ly * ca) * RES);
    if (X < 0 || Y < 0 || X >= N || Y >= N) return;
    const k = Y * N + X;
    if (!over && pix.has(k)) return;
    pix.set(k, col);
  };
  const line = (x0: number, y0: number, x1: number, y1: number, col: string, over = false) => {
    const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) * RES * 2) + 1;
    for (let i = 0; i <= n; i++) put(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, col, over);
  };
  const blob = (cx: number, rx: number, ry: number, col: string, shade: string, hi: string) => {
    const st = 0.5 / RES;
    for (let ly = -ry; ly <= ry + 0.01; ly += st) {
      for (let lx = -rx; lx <= rx + 0.01; lx += st) {
        const d = (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry);
        if (d > 1.05) continue;
        let col2 = col;
        if (d > 0.62 && ly > 0) col2 = shade;
        else if (ly < -ry * 0.35 && lx > -rx * 0.35 && d < 0.6) col2 = hi;
        put(cx + lx, ly, col2);
      }
    }
  };
  // Legs (3 pairs) with a knee, swinging in a tripod gait.
  const swingA = frame ? 0.7 : -0.7;
  for (let i = 0; i < 3; i++) {
    const baseX = tx + (i - 1) * look.thorax * 0.55;
    for (const side of [-1, 1]) {
      const sw = (i % 2 === 0 ? swingA : -swingA) * side;
      const kneeX = baseX + (i - 1) * 0.9 + sw * 0.4;
      const kneeY = side * (look.thorax * 0.6 + 1.1);
      const footX = baseX + (i - 1) * 2.0 + sw;
      const footY = side * (look.thorax * 0.6 + 2.3);
      line(baseX, side * look.thorax * 0.4, kneeX, kneeY, look.legs);
      line(kneeX, kneeY, footX, footY, look.legs);
    }
  }
  // Elbowed antennae
  for (const side of [-1, 1]) {
    const ex = hx + look.head * 0.7 + 0.9;
    const ey = side * (look.head * 0.6 + 0.7);
    line(hx + look.head * 0.5, side * look.head * 0.4, ex, ey, look.legs);
    line(ex, ey, ex + 1.3, ey - side * 0.2 + side * 0.5, look.legs);
  }
  // Wings go under the body.
  if (look.wings) {
    const spread = flying ? (frame ? 2.6 : 1.4) : 0.5;
    for (const side of [-1, 1]) {
      const wl = L * 0.85;
      for (let t = 0; t <= 1; t += 0.04) {
        const x = tx - t * wl;
        const w = Math.sin(t * Math.PI) * 1.4 + 0.3;
        for (let k = 0; k <= w; k += 0.25) put(x, side * (0.4 + spread * t + k), k > w - 0.4 ? 'rgba(150,170,190,0.85)' : 'rgba(225,238,250,0.7)');
      }
    }
  }
  blob(gx, look.gaster, look.gaster * 0.8, look.gasterCol, look.dark, look.light);
  // Two-part waist (petiole and postpetiole), typical of this ant subfamily.
  blob(gx + look.gaster + 0.45, 0.45, 0.4, look.body, look.dark, look.light);
  blob(gx + look.gaster + 1.15, 0.4, 0.38, look.body, look.dark, look.light);
  blob(tx, look.thorax, look.thorax * 0.62, look.body, look.dark, look.light);
  blob(hx, look.head, look.head * 0.85, look.body, look.dark, look.light);
  // Mandibles and eye
  line(hx + look.head * 0.8, -0.45, hx + look.head + 0.55, -0.15, look.dark, true);
  line(hx + look.head * 0.8, 0.45, hx + look.head + 0.55, 0.15, look.dark, true);
  put(hx + look.head * 0.25, -look.head * 0.45, '#140806');
  put(hx + look.head * 0.25, look.head * 0.45, '#140806');
  for (const [k, col] of pix) {
    g.fillStyle = col;
    g.fillRect(k % N, Math.floor(k / N), 1, 1);
  }
  return c;
}

export interface AntSprites {
  get(caste: Caste, callow: boolean, dir: number, frame: number, flying: boolean): Sprite;
  size: number;
}

export function buildAntSprites(): AntSprites {
  const cache = new Map<string, Sprite>();
  return {
    size: SIZE,
    get(caste, callow, dir, frame, flying) {
      const k = `${caste}:${callow ? 1 : 0}:${dir}:${frame}:${flying ? 1 : 0}`;
      let sp = cache.get(k);
      if (!sp) {
        const look = { ...LOOKS[caste], ...(callow ? CALLOW : {}) };
        sp = drawAnt(look, dir, frame, flying);
        cache.set(k, sp);
      }
      return sp;
    },
  };
}

// ---------- Plants ----------

export interface PlantSprite {
  img: Sprite;
  w: number;
  h: number;
}

/** Simple pixel plants: bunch grass, wiregrass, ragweed and sedge, with and without seed heads. */
export function buildPlant(kind: number, variant: number, seeds: boolean): PlantSprite {
  const rnd = mulberry(kind * 1000 + variant * 17 + (seeds ? 3 : 0));
  const w = 48;
  const h = kind === 1 ? 150 : kind === 2 ? 110 : 90;
  const c = makeCanvas(w, h);
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  const greens = ['#4f7a2e', '#6a9638', '#3d6326', '#7fa848', '#5b8a33'];
  const px = (x: number, y: number, col: string) => {
    g.fillStyle = col;
    g.fillRect(Math.round(x), Math.round(y), 1, 1);
  };
  const blade = (x0: number, len: number, lean: number, col: string, thick: number) => {
    for (let t = 0; t < len; t++) {
      const f = t / len;
      const x = x0 + lean * f * f * len * 0.5;
      for (let k = 0; k < thick; k++) px(x + k, h - 1 - t, col);
    }
    return [x0 + lean * len * 0.5, h - len] as const;
  };
  if (kind === 2) {
    // Ragweed-like: a stem with leaves and seed spikes.
    const stemH = h - 10 - rnd() * 20;
    for (let t = 0; t < stemH; t++) px(w / 2 + Math.sin(t / 15) * 1.5, h - 1 - t, '#4b6e2a');
    for (let i = 0; i < 9; i++) {
      const y = h - 12 - i * (stemH / 10);
      const dir = i % 2 ? 1 : -1;
      for (let k = 0; k < 9; k++) {
        px(w / 2 + dir * k, y - k * 0.35 + Math.sin(k) * 0.6, greens[(i + k) % greens.length]);
        px(w / 2 + dir * k, y - k * 0.35 + 1, greens[(i + k + 2) % greens.length]);
      }
      if (seeds && i > 4) for (let k = 0; k < 5; k++) px(w / 2 + dir * (3 + k), y - 3 - (k % 2), '#c9a35a');
    }
  } else {
    const blades = kind === 1 ? 7 : kind === 3 ? 8 : 12;
    for (let i = 0; i < blades; i++) {
      const len = (kind === 1 ? 90 : 50) + rnd() * (h - (kind === 1 ? 95 : 55));
      const lean = (rnd() - 0.5) * (kind === 3 ? 0.6 : 1.2);
      const [tx, ty] = blade(w / 2 - 3 + rnd() * 6, len, lean, greens[i % greens.length], kind === 3 ? 2 : 1);
      if (seeds && (kind === 0 || kind === 1) && i % 2 === 0) {
        for (let k = 0; k < 10; k++) px(tx + (k % 2) * (lean > 0 ? 1 : -1), ty + k, k % 3 ? '#d4b46a' : '#a8853f');
      }
      if (seeds && kind === 3 && i % 3 === 0) {
        for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) px(tx - 1 + j, ty + k, '#8a6a3a');
      }
    }
  }
  return { img: c, w, h };
}

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Small icons for the HUD (drawn as pixel art, returned as data URLs) ----------

export function iconURL(draw: (px: (x: number, y: number, c: string) => void) => void, size = 12): string {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  draw((x, y, col) => {
    g.fillStyle = col;
    g.fillRect(x, y, 1, 1);
  });
  return c.toDataURL();
}

export function antIconURL(caste: Caste, callow = false): string {
  const sp = drawAnt({ ...LOOKS[caste], ...(callow ? CALLOW : {}) }, 0, 0, false) as HTMLCanvasElement | OffscreenCanvas;
  const c = document.createElement('canvas');
  c.width = SIZE * RES;
  c.height = SIZE * RES;
  c.getContext('2d')!.drawImage(sp as CanvasImageSource, 0, 0);
  return c.toDataURL();
}
