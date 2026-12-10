import { CHUNK } from '../sim/constants';
import { hash2 } from '../sim/rng';
import type { WorldState } from '../sim/types';
import { chunkKey } from '../sim/world';
import type { Art } from './art';

// Close-zoom terrain: each 64-cell terrain tile redrawn at 4 px per cell with the
// SpriteCook sand texture over the soil, the packed-earth texture over tunnels,
// and pebble sprites where the procedural soil has pebbles. Both textures are
// blended with 'overlay', so the soil keeps its own layer colours and only gains
// grain. Textures repeat every 32 mm and line up across tiles.

/** Pixels per cell on a hi-res tile. */
const R = 4;
const SIZE = CHUNK * R;
/** Texture pixels per tile pixel (0.5: a 256 px texture covers 128 tile px = 32 mm). */
const TEX_SCALE = 0.5;

interface HiTile {
  canvas: HTMLCanvasElement;
  ver: number;
  used: number;
}

export class HiResTerrain {
  private tiles = new Map<string, HiTile>();
  private mask = document.createElement('canvas');
  private tmp = document.createElement('canvas');
  private maskImg = new ImageData(CHUNK, CHUNK);

  constructor(private art: Art) {
    this.mask.width = this.mask.height = CHUNK;
    this.tmp.width = this.tmp.height = SIZE;
  }

  ready(): boolean {
    return !!this.art.sand?.ready && !!this.art.wall?.ready;
  }

  clear(): void {
    this.tiles.clear();
  }

  /**
   * The hi-res version of terrain tile (tx, ty) at level 0, rebuilt when the base
   * tile's version changes. Returns null when over this frame's build budget.
   */
  get(w: WorldState, tx: number, ty: number, base: HTMLCanvasElement, ver: number, frame: number, budget: { n: number }): HTMLCanvasElement | null {
    const key = `${tx}:${ty}`;
    let t = this.tiles.get(key);
    if (t && t.ver === ver) {
      t.used = frame;
      return t.canvas;
    }
    if (budget.n <= 0) return t ? t.canvas : null;
    budget.n--;
    if (!t) {
      const c = document.createElement('canvas');
      c.width = c.height = SIZE;
      t = { canvas: c, ver, used: frame };
      this.tiles.set(key, t);
      this.evict();
    }
    this.paint(w, tx, ty, base, t.canvas);
    t.ver = ver;
    t.used = frame;
    return t.canvas;
  }

  private evict(): void {
    if (this.tiles.size < 220) return;
    const arr = [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used);
    for (let i = 0; i < arr.length - 160; i++) this.tiles.delete(arr[i][0]);
  }

  private pattern(g: CanvasRenderingContext2D, img: HTMLImageElement): CanvasPattern {
    const p = g.createPattern(img, 'repeat')!;
    p.setTransform(new DOMMatrix().scale(TEX_SCALE));
    return p;
  }

  private paint(w: WorldState, tx: number, ty: number, base: HTMLCanvasElement, out: HTMLCanvasElement): void {
    const g = out.getContext('2d')!;
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, SIZE, SIZE);
    g.drawImage(base, 0, 0, SIZE, SIZE);

    // Open (dug) cells of this chunk. A level-0 tile is exactly one chunk.
    const data = w.chunks.get(chunkKey(tx, ty))?.data;
    const md = this.maskImg.data;
    for (let i = 0; i < CHUNK * CHUNK; i++) md[i * 4 + 3] = data && data[i] === 1 ? 255 : 0;
    this.mask.getContext('2d')!.putImageData(this.maskImg, 0, 0);

    const t = this.tmp.getContext('2d')!;
    t.imageSmoothingEnabled = false;
    // Sand grain on solid ground (not sky, not tunnels).
    t.globalCompositeOperation = 'source-over';
    t.clearRect(0, 0, SIZE, SIZE);
    t.fillStyle = this.pattern(t, this.art.sand!.img);
    t.fillRect(0, 0, SIZE, SIZE);
    t.globalCompositeOperation = 'destination-in';
    t.drawImage(base, 0, 0, SIZE, SIZE);
    t.globalCompositeOperation = 'destination-out';
    t.drawImage(this.mask, 0, 0, SIZE, SIZE);
    g.globalCompositeOperation = 'overlay';
    g.globalAlpha = 0.5;
    g.drawImage(this.tmp, 0, 0);

    // Packed-earth texture on the back wall of tunnels and rooms.
    if (data) {
      t.globalCompositeOperation = 'source-over';
      t.clearRect(0, 0, SIZE, SIZE);
      t.fillStyle = this.pattern(t, this.art.wall!.img);
      t.fillRect(0, 0, SIZE, SIZE);
      t.globalCompositeOperation = 'destination-in';
      t.drawImage(this.mask, 0, 0, SIZE, SIZE);
      g.globalAlpha = 0.7;
      g.drawImage(this.tmp, 0, 0);
    }
    g.globalCompositeOperation = 'source-over';
    g.globalAlpha = 1;

    // Pebble sprites over the procedural pebbles (same placement as soilColor in terrain.ts).
    const peb = this.art.pebble;
    if (!w.farm && peb?.ready && ty >= 0) {
      t.globalCompositeOperation = 'source-over';
      t.clearRect(0, 0, SIZE, SIZE);
      let any = false;
      const x0 = tx * CHUNK, y0 = ty * CHUNK;
      for (let gy = (y0 >> 3) - 1; gy <= ((y0 + CHUNK) >> 3); gy++) {
        for (let gx = (x0 >> 3) - 1; gx <= ((x0 + CHUNK) >> 3); gx++) {
          if (hash2(gx, gy, w.seed + 101) > 0.035) continue;
          const px = gx * 8 + hash2(gx, gy, w.seed + 5) * 8;
          const py = gy * 8 + hash2(gx, gy, w.seed + 6) * 8;
          if (py <= 20) continue;
          const r = 1.2 + hash2(gx, gy, w.seed + 8) * 2.6;
          const pw = 2 * r * 1.18 * R, ph = 2 * r * R;
          t.drawImage(peb.img, (px - x0) * R - pw / 2, (py - y0) * R - ph / 2, pw, ph);
          any = true;
        }
      }
      if (any) {
        // Tunnels cut through pebbles.
        t.globalCompositeOperation = 'destination-out';
        t.drawImage(this.mask, 0, 0, SIZE, SIZE);
        g.drawImage(this.tmp, 0, 0);
      }
    }
  }
}
