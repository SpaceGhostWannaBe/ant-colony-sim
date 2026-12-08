import { CHUNK } from '../sim/constants';
import { hash2 } from '../sim/rng';
import type { WorldState } from '../sim/types';
import { chunkKey } from '../sim/world';
import type { Art } from './art';
import { openAt, packRGB, resetOpenCache, soilColor, TUNNEL } from './terrain';

// Close-zoom terrain: each 64-cell terrain tile redrawn at 4 px per cell with the
// SpriteCook sand texture over the soil, the packed-earth texture over tunnels,
// and pebble sprites where the procedural soil has pebbles. Both textures are
// blended with 'overlay', so the soil keeps its own layer colours and only gains
// grain. Textures repeat every 32 mm and line up across tiles.
//
// Tunnel outlines are redrawn at 4 px per cell instead of square cells: the
// cell grid is smoothed (bilinear between cell centres) so walls round off,
// then shaded in the house style (docs/art-style.md): light from the upper
// left, so the ceiling casts a short shadow into the tunnel and the floor
// catches a bright lip; and a one-pixel dark crust outlines every wall.

/** Pixels per cell on a hi-res tile. */
const R = 4;
const SIZE = CHUNK * R;
/** Texture pixels per tile pixel (0.5: a 256 px texture covers 128 tile px = 32 mm). */
const TEX_SCALE = 0.5;
/** Margin in tile px around a tile for the smoothed mask (shadows look up to 3 px away). */
const M = 4;
const OW = SIZE + 2 * M;
const CW = CHUNK + 4;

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
  private smoothImg = new ImageData(SIZE, SIZE);
  /** Smoothed open/solid at tile px, with an M px margin on every side. */
  private open = new Uint8Array((SIZE + 2 * M) * (SIZE + 2 * M));
  /** Cell openness with a 2-cell margin. */
  private cells = new Uint8Array((CHUNK + 4) * (CHUNK + 4));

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

  private smoothCanvas: HTMLCanvasElement | null = null;

  /** The smoothed tunnel mask of the last reshape(), as a SIZE x SIZE canvas. */
  private tmpMask(): HTMLCanvasElement {
    if (!this.smoothCanvas) {
      this.smoothCanvas = document.createElement('canvas');
      this.smoothCanvas.width = this.smoothCanvas.height = SIZE;
    }
    const d = this.smoothImg.data;
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) d[(y * SIZE + x) * 4 + 3] = this.open[(y + M) * OW + x + M] ? 255 : 0;
    this.smoothCanvas.getContext('2d')!.putImageData(this.smoothImg, 0, 0);
    return this.smoothCanvas;
  }

  /**
   * Redraw tunnel walls of tile (tx, ty) on g (already holding the blocky base at R px per cell):
   * rounded outlines, ceiling shadow, floor lip and a dark crust, all on the R px grid.
   */
  private reshape(w: WorldState, tx: number, ty: number, g: CanvasRenderingContext2D): void {
    const x0 = tx * CHUNK, y0 = ty * CHUNK;
    resetOpenCache();
    const cells = this.cells;
    for (let cy = 0; cy < CW; cy++) for (let cx = 0; cx < CW; cx++) cells[cy * CW + cx] = openAt(w, x0 + cx - 2, y0 + cy - 2) ? 1 : 0;
    // Smoothed mask: bilinear openness between cell centres, cut at a little under one half
    // so narrow passages never pinch shut.
    const open = this.open;
    for (let py = -M; py < SIZE + M; py++) {
      const fy = (py + 0.5) / R - 0.5 + 2;
      const iy = Math.floor(fy), ty_ = fy - iy;
      for (let px = -M; px < SIZE + M; px++) {
        const fx = (px + 0.5) / R - 0.5 + 2;
        const ix = Math.floor(fx), tx_ = fx - ix;
        const i = iy * CW + ix;
        const a = cells[i], b = cells[i + 1], c = cells[i + CW], d = cells[i + CW + 1];
        let v: number;
        if (a === b && b === c && c === d) v = a;
        else v = (a * (1 - tx_) + b * tx_) * (1 - ty_) + (c * (1 - tx_) + d * tx_) * ty_;
        open[(py + M) * OW + px + M] = v >= 0.45 ? 1 : 0;
      }
    }
    const img = g.getImageData(0, 0, SIZE, SIZE);
    const out = new Uint32Array(img.data.buffer);
    const seed = w.seed, farm = !!w.farm;
    const at = (px: number, py: number): number => open[(py + M) * OW + px + M];
    for (let cy = 0; cy < CHUNK; cy++) {
      for (let cx = 0; cx < CHUNK; cx++) {
        // Only cells at or next to a tunnel change.
        const ci = (cy + 2) * CW + cx + 2;
        if (!cells[ci] && !cells[ci - 1] && !cells[ci + 1] && !cells[ci - CW] && !cells[ci + CW] && !cells[ci - CW - 1] && !cells[ci - CW + 1] && !cells[ci + CW - 1] && !cells[ci + CW + 1]) continue;
        const wx = x0 + cx, wy = y0 + cy;
        const soil = soilColor(wx, wy, seed, farm);
        const sr = soil & 255, sg = (soil >> 8) & 255, sb = (soil >> 16) & 255;
        const grain = (hash2(wx, wy, seed + 3) - 0.5) * 8;
        for (let sy = 0; sy < R; sy++) {
          const py = cy * R + sy;
          for (let sx = 0; sx < R; sx++) {
            const px = cx * R + sx;
            let col: number;
            if (at(px, py)) {
              // Inside: ceiling shadow (solid within 3 px above), floor lip (solid just below).
              let k = 1.3;
              if (!at(px, py - 1) || !at(px, py - 2) || !at(px - 1, py - 1)) k = 0.6;
              else if (!at(px, py - 3)) k = 0.9;
              else if (!at(px, py + 1)) k = 2.3;
              else if (!at(px, py + 2) || !at(px + 1, py + 1)) k = 1.75;
              col = packRGB((TUNNEL[0] + grain) * k, (TUNNEL[1] + grain) * k, (TUNNEL[2] + grain) * k);
            } else {
              // Wall: a dark crust where it meets the tunnel, then a band of packed, darker soil.
              const n1 = at(px - 1, py) || at(px + 1, py) || at(px, py - 1) || at(px, py + 1);
              let k = 1;
              if (n1) k = 0.5;
              else if (at(px - 2, py) || at(px + 2, py) || at(px, py - 2) || at(px, py + 2) || at(px - 1, py - 1) || at(px + 1, py + 1) || at(px + 1, py - 1) || at(px - 1, py + 1)) k = 0.74;
              else if (at(px - 3, py) || at(px + 3, py) || at(px, py - 3) || at(px, py + 3)) k = 0.88;
              col = packRGB(sr * k, sg * k * 0.97, sb * k * 0.95);
            }
            out[py * SIZE + px] = col;
          }
        }
      }
    }
    g.putImageData(img, 0, 0);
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
    let maskSrc: HTMLCanvasElement = this.mask;
    if (data && ty >= 0) {
      this.reshape(w, tx, ty, g);
      maskSrc = this.tmpMask();
    } else {
      const md = this.maskImg.data;
      for (let i = 0; i < CHUNK * CHUNK; i++) md[i * 4 + 3] = data && data[i] === 1 ? 255 : 0;
      this.mask.getContext('2d')!.putImageData(this.maskImg, 0, 0);
    }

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
    t.drawImage(maskSrc, 0, 0, SIZE, SIZE);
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
      t.drawImage(maskSrc, 0, 0, SIZE, SIZE);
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
        t.drawImage(maskSrc, 0, 0, SIZE, SIZE);
        g.drawImage(this.tmp, 0, 0);
      }
    }
  }
}
