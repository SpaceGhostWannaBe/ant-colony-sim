import { CHUNK, TICKS_PER_DAY } from '../sim/constants';
import { isLobe, roleName, roomRadius } from '../sim/nest';
import { sp as speciesOf } from '../sim/species';
import { hash1, hash2 } from '../sim/rng';
import {
  antById, antXY, dayOfYear, isCallow, isRainingNow, pheromone, plantAt, timeOfDay,
} from '../sim/sim';
import { Carry, Caste, PathKind, Role, Stage, Task, type Ant, type Path, type SimState, type SoilWater, type WorldState } from '../sim/types';
import { chunkKey, dirtyChunks, groundY, keyToChunk } from '../sim/world';
import { paintTile } from './terrain';
import { background, SOIL_CELL, tooSteep } from '../sim/soil';
import { newCanvas } from './canvas';
import { DAYLIGHT, skyGradient, skyLight, sunOrMoon, type SkyLight } from './sky';
import { buildAntSprites, buildPlant, casteLength, type PlantSprite } from './sprites';
import { FarmScene, farmLayout } from './farm';
import { antAnim, getArt, type AntAnim, type Img } from './art';
import { HiResTerrain } from './hires';
import { uiScale } from '../ui/dom';
import { PIXEL_STACK } from '../ui/fonts';

/** Zoom at which SpriteCook sprites replace the procedural ants and props. */
export const ART_ZOOM = 4;
export const PROP_ZOOM = 3;

/** Painting new or changed ground in one frame: always a few pictures, so that a slow computer gets there too, then as many as fit in this time. */
const PAINT_MIN = 6;
const PAINT_MS = 6;

/** What may still be painted in this frame. Only the painting itself is counted, not the drawing in between. */
export class PaintBudget {
  private n = 0;
  private ms = 0;
  /** Paint now if there is room for it. A picture that costs more than usual counts for `weight` pictures. */
  spend(weight: number, paint: () => void): boolean {
    if (this.n >= PAINT_MIN && this.ms >= PAINT_MS) return false;
    const t0 = performance.now();
    paint();
    this.ms += performance.now() - t0;
    this.n += weight;
    return true;
  }
}

/** Colours of food on the ground and in jaws, by food kind. */
const FOOD_COL: Record<string, [string, string]> = {
  seed: ['#b08440', '#e0bb72'],
  honeydew: ['#d99a2b', '#ffd27a'],
  prey: ['#3e2a1e', '#7a5a3a'],
  leaf: ['#4f8f2f', '#8cc04a'],
};

/** Highest row of chunks that a mound can reach. */
const MOUND_TOP = -7;

interface Box { x0: number; x1: number; y0: number; y1: number }

export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.12;
export const MAX_ZOOM = 12;

interface Tile {
  canvas: HTMLCanvasElement;
  dirty: boolean;
  used: number;
  /** Another number for every painting, so the hi-res copy knows when to rebuild. */
  ver: number;
}

export interface ViewOptions {
  labels: boolean;
  trails: boolean;
  /** The colony stands still. */
  paused: boolean;
  selected: number;
  hoverRoom: number;
  /** The ant being led with the mouse, and the spot she is heading for. */
  guided?: number;
  guideTo?: { x: number; y: number } | null;
  /** Food tool: where the food would be dropped (world coordinates). */
  dropAt?: { x: number; y: number; ok: boolean } | null;
  /** High-visibility ants: a light rim around every ant (for projectors and colour-blind viewers). */
  outline?: boolean;
  /** The ant under the mouse, with a name tag to show above her. */
  hover?: { id: number; text: string } | null;
}

/** Rim colour for high-visibility ants: a pale cream that stands out on sand and tunnels. */
const RIM = 'rgba(255, 246, 214, 0.75)';
const RIM_OFFSETS = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;

export class Renderer {
  readonly canvas: HTMLCanvasElement;
  readonly g: CanvasRenderingContext2D;
  cam: Camera = { x: 0, y: 250, zoom: 2 };
  /** Keep the light steady (no day-night flashing). Set by the app at high speed or with reduced motion. */
  calm = false;
  private tiles = new Map<string, Tile>();
  private img = new ImageData(CHUNK, CHUNK);
  private buf = new Uint32Array(this.img.data.buffer);
  private ants = buildAntSprites();
  private art = getArt();
  private hires = new HiResTerrain(this.art);
  private plants = new Map<string, PlantSprite>();
  private frame = 0;
  private paintings = 0;
  /** Milliseconds since the start, for anything that moves by itself, whatever the screen's frame rate... */
  private clock = 0;
  /** ...and the same without the time the colony was paused, for walking ants, rain and wings. */
  private walkClock = 0;
  private lastDraw = performance.now();
  private tmp = { x: 0, y: 0, ang: 0 };
  /** The desk scene: room light switch and posable lamp are driven from main.ts. */
  readonly farm = new FarmScene();
  /** The interface is drawn this much bigger on very large monitors. */
  private uiScale = 1;
  W = 0;
  H = 0;
  dpr = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.g = canvas.getContext('2d', { alpha: false })!;
    this.resize();
  }

  resize(): void {
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.W = window.innerWidth;
    this.H = window.innerHeight;
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.canvas.style.width = this.W + 'px';
    this.canvas.style.height = this.H + 'px';
    this.uiScale = uiScale();
  }

  /** Another ground is on screen. The same colony on another day keeps the pictures of what did not change. */
  changeWorld(from: WorldState, to: WorldState): void {
    if (from.seed !== to.seed || from.charcoal !== to.charcoal || !from.farm !== !to.farm) {
      this.tiles.clear();
      this.hires.clear();
      dirtyChunks.clear();
      return;
    }
    // Soil is copied before it is changed (see sim/world.ts), so the same object means the same soil.
    const changed = <T>(a: Map<number, T>, b: Map<number, T>) => new Set([...a.keys(), ...b.keys()].filter((k) => a.get(k) !== b.get(k)));
    for (const k of changed(from.chunks, to.chunks)) {
      const [cx, cy] = keyToChunk(k);
      for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) dirtyChunks.add(chunkKey(cx + dx, cy + dy));
    }
    for (const cx of changed(from.mound, to.mound)) for (let cy = MOUND_TOP; cy < 0; cy++) dirtyChunks.add(chunkKey(cx, cy));
  }

  toScreen(wx: number, wy: number): [number, number] {
    const c = this.cam;
    return [(wx - c.x) * c.zoom + this.W / 2, (wy - c.y) * c.zoom + this.H / 2];
  }

  toWorld(sx: number, sy: number): [number, number] {
    const c = this.cam;
    return [(sx - this.W / 2) / c.zoom + c.x, (sy - this.H / 2) / c.zoom + c.y];
  }

  private level(): number {
    const z = this.cam.zoom;
    if (z >= 0.9) return 0;
    if (z >= 0.45) return 1;
    if (z >= 0.22) return 2;
    return 3;
  }

  private markDirty(): void {
    if (!dirtyChunks.size) return;
    for (const k of dirtyChunks) {
      const [cx, cy] = keyToChunk(k);
      for (let L = 0; L <= 3; L++) {
        const t = this.tiles.get(`${L}:${cx >> L}:${cy >> L}`);
        if (t) t.dirty = true;
      }
    }
    dirtyChunks.clear();
  }

  /** A tile's picture, repainted if the ground changed and there is still room for it in this frame. */
  private tile(s: SimState, L: number, tx: number, ty: number, budget: PaintBudget): Tile | null {
    const key = `${L}:${tx}:${ty}`;
    let t = this.tiles.get(key);
    if (!t || t.dirty) {
      budget.spend(1, () => {
        if (!t) this.tiles.set(key, (t = { canvas: newCanvas(CHUNK, CHUNK), dirty: true, used: 0, ver: 0 }));
        paintTile(s.world, tx, ty, L, this.buf);
        t.canvas.getContext('2d')!.putImageData(this.img, 0, 0);
        t.dirty = false;
        t.ver = ++this.paintings;
      });
    }
    if (t) t.used = this.frame;
    return t ?? null;
  }

  private evict(): void {
    if (this.tiles.size < 2500) return;
    const arr = [...this.tiles.entries()].sort((a, b) => a[1].used - b[1].used);
    for (let i = 0; i < arr.length - 1800; i++) this.tiles.delete(arr[i][0]);
  }

  draw(s: SimState, opt: ViewOptions): void {
    this.frame++;
    const now = performance.now();
    const passed = Math.min(100, now - this.lastDraw);
    this.lastDraw = now;
    this.clock += passed;
    if (!opt.paused) this.walkClock += passed;
    this.markDirty();
    const g = this.g;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.imageSmoothingEnabled = false;
    const z = this.cam.zoom;

    const sky = this.calm ? DAYLIGHT : skyLight(timeOfDay(s));
    const farm = s.world.farm;
    const toScreen = (x: number, y: number) => this.toScreen(x, y);
    if (farm) {
      this.farm.drawBack(g, s, this.W, this.H, toScreen, z, sky);
      // Everything inside the farm is clipped to the glass.
      const [cx0, cy0] = this.toScreen(farm.x0, farm.lid);
      const [cx1, cy1] = this.toScreen(farm.x1, farm.floor);
      g.save();
      g.beginPath();
      g.rect(cx0, cy0, cx1 - cx0, cy1 - cy0);
      g.clip();
    } else this.drawSky(s, sky);

    // ---- terrain tiles ----
    const L = this.level();
    const span = CHUNK << L;
    const [wx0, wy0] = this.toWorld(0, 0);
    const [wx1, wy1] = this.toWorld(this.W, this.H);
    const tx0 = Math.floor(wx0 / span);
    const tx1 = Math.floor(wx1 / span);
    const ty0 = Math.floor(wy0 / span);
    const ty1 = Math.floor(wy1 / span);
    const budget = new PaintBudget();
    // Close up, terrain gets the sand and tunnel-wall textures (see hires.ts).
    const hi = L === 0 && z >= ART_ZOOM && this.hires.ready();
    for (let ty = ty0; ty <= ty1; ty++) {
      // Tiles fully above the mound zone are pure sky.
      if ((ty + 1) * span <= MOUND_TOP * CHUNK) continue;
      for (let tx = tx0; tx <= tx1; tx++) {
        if (farm && ((tx + 1) * span <= farm.x0 || tx * span >= farm.x1 || ty * span >= farm.floor)) continue;
        const t = this.tile(s, L, tx, ty, budget);
        const c = t && hi ? this.hires.get(s.world, tx, ty, t.canvas, t.ver, this.frame, budget) ?? t.canvas : t?.canvas;
        const [sx, sy] = this.toScreen(tx * span, ty * span);
        const sz = span * z;
        if (c) g.drawImage(c, Math.floor(sx), Math.floor(sy), Math.ceil(sz) + 1, Math.ceil(sz) + 1);
        else if (ty >= 0) {
          g.fillStyle = '#b9966a';
          g.fillRect(Math.floor(sx), Math.floor(sy), Math.ceil(sz) + 1, Math.ceil(sz) + 1);
        }
      }
    }
    this.evict();

    this.drawWetSoil(s);
    this.drawSurface(s, opt, wx0, wx1);
    this.drawPuddles(s);
    this.drawRooms(s, opt, wx0, wx1, wy0, wy1);
    this.drawDebris(s);
    this.drawAnts(s, opt, wx0, wx1, wy0, wy1);
    this.drawFalling(s);
    this.drawGuide(s, opt);
    this.drawDropCursor(s, opt);
    if (farm) {
      g.restore();
      this.farm.drawFront(g, s, toScreen, z);
      // Indoors: the ceiling light goes off at night (or when the class flips the
      // wall switch), the room dims, and the desk lamp lights its circle.
      this.farm.drawLighting(g, this.W, this.H, toScreen, z, sky.night);
    } else {
      this.drawNightTint(sky);
      this.drawCold(s);
      this.drawRain(s);
      this.drawRuler();
    }
    if (opt.labels) this.drawLabels(s, opt);
    this.drawHoverTag(s, opt);
  }

  // ---------------------------------------------------------------------------
  // Ant farm camera: the farm fills the screen at the widest zoom; zooming in
  // lets you look closer, but the view never leaves that framed picture.
  // ---------------------------------------------------------------------------

  /** Camera that shows the whole farm, or null in open-ground mode. */
  farmFit(s: SimState): Camera | null {
    const f = s.world.farm;
    if (!f) return null;
    return this.fit(farmLayout(f).fit, { left: 24, right: 392, top: 66, bottom: 12 });
  }

  /** Camera that shows a box of the world between the panels (margins in the interface's own pixels). */
  private fit(box: Box, margin: { left: number; right: number; top: number; bottom: number }, maxZoom = MAX_ZOOM): Camera {
    const k = this.uiScale;
    const aw = Math.max(200, this.W - (margin.left + margin.right) * k);
    const ah = Math.max(200, this.H - (margin.top + margin.bottom) * k);
    const zoom = Math.max(MIN_ZOOM, Math.min(maxZoom, aw / (box.x1 - box.x0), ah / (box.y1 - box.y0)));
    // Centre the box in the free area, then work out where the camera sits.
    const sx = margin.left * k + aw / 2;
    const sy = margin.top * k + ah / 2;
    return {
      x: (box.x0 + box.x1) / 2 + (this.W / 2 - sx) / zoom,
      y: (box.y0 + box.y1) / 2 + (this.H / 2 - sy) / zoom,
      zoom,
    };
  }

  /** Camera that shows the whole nest, or the whole ant farm. */
  wholeNest(s: SimState): Camera {
    const farm = this.farmFit(s);
    if (farm) return farm;
    const box = { x0: s.entranceX - 200, x1: s.entranceX + 200, y0: -160, y1: 200 };
    for (const p of s.paths) {
      for (let i = 0; i < p.dug; i += 8) {
        box.x0 = Math.min(box.x0, p.xs[i]);
        box.x1 = Math.max(box.x1, p.xs[i]);
        box.y1 = Math.max(box.y1, p.ys[i]);
      }
    }
    return this.fit({ x0: box.x0 - 60, x1: box.x1 + 60, y0: box.y0, y1: box.y1 + 60 }, { left: 66, right: 384, top: 60, bottom: 10 }, 4);
  }

  /** Smallest zoom allowed for this colony. */
  minZoom(s: SimState): number {
    return this.farmFit(s)?.zoom ?? MIN_ZOOM;
  }

  /** Keep the ant farm view inside the framed picture. No-op in open ground. */
  clampFarmCamera(s: SimState): void {
    const fit = this.farmFit(s);
    if (!fit) return;
    const c = this.cam;
    c.zoom = Math.max(fit.zoom, Math.min(MAX_ZOOM, c.zoom));
    // World rectangle visible at the fitted zoom.
    const vx0 = fit.x - this.W / 2 / fit.zoom;
    const vx1 = fit.x + this.W / 2 / fit.zoom;
    const vy0 = fit.y - this.H / 2 / fit.zoom;
    const vy1 = fit.y + this.H / 2 / fit.zoom;
    const hw = this.W / 2 / c.zoom;
    const hh = this.H / 2 / c.zoom;
    c.x = hw * 2 >= vx1 - vx0 - 0.01 ? fit.x : Math.max(vx0 + hw, Math.min(vx1 - hw, c.x));
    c.y = hh * 2 >= vy1 - vy0 - 0.01 ? fit.y : Math.max(vy0 + hh, Math.min(vy1 - hh, c.y));
  }

  private drawSky(s: SimState, sky: SkyLight): void {
    const g = this.g;
    const ground = this.toScreen(0, 0)[1];
    // Underground base colour first, then the sky above the ground line.
    g.fillStyle = '#7a5c40';
    g.fillRect(0, 0, this.W, this.H);
    if (ground <= 0) return;
    const { day } = sky;
    g.fillStyle = skyGradient(g, 0, ground, sky);
    g.fillRect(0, 0, this.W, Math.ceil(ground));

    // Stars
    if (day < 0.6) {
      g.fillStyle = `rgba(255,255,240,${(0.6 - day) * 1.4})`;
      for (let i = 0; i < 90; i++) {
        const x = hash1(i, 3) * this.W;
        const y = hash1(i, 9) * ground * 0.8;
        const s2 = hash1(i, 5) < 0.15 ? 2 : 1;
        g.fillRect(Math.floor(x), Math.floor(y), s2, s2);
      }
    }
    // Sun / moon travel across the sky (screen space, like a far backdrop).
    const { sun, p } = sunOrMoon(this.calm ? 0.5 : timeOfDay(s));
    const x = this.W * (0.1 + 0.8 * p);
    const y = ground - Math.sin(p * Math.PI) * Math.min(ground * 0.85, 420) - 10;
    if (sun) pixelDisc(g, x, y, 14, '#ffe27a', '#fff3b8');
    else if (p <= 1) {
      pixelDisc(g, x, y, 11, '#e8e8f0', '#ffffff');
      g.fillStyle = 'rgba(160,160,190,0.7)';
      g.fillRect(Math.floor(x) - 4, Math.floor(y) - 2, 3, 3);
      g.fillRect(Math.floor(x) + 2, Math.floor(y) + 3, 2, 2);
    }
    // Clouds drift slowly with time, in the calm view by the real clock.
    const drift = this.calm ? this.clock / 80_000 : s.tick / TICKS_PER_DAY;
    const clouds = s.rainToday ? 9 : 5;
    for (let i = 0; i < clouds; i++) {
      const speed = 6 + hash1(i, 21) * 10;
      const x = ((hash1(i, 11) * this.W * 1.6 + drift * speed * 60) % (this.W * 1.6)) - this.W * 0.3;
      const y = ground * (0.12 + hash1(i, 13) * 0.4);
      const shade = s.rainToday ? 150 : 245;
      pixelCloud(g, x, y, 40 + hash1(i, 17) * 50, `rgba(${shade},${shade},${shade + 8},${0.55 + 0.35 * day})`);
    }
  }

  private plantSprite(kind: number, variant: number, seeds: boolean): PlantSprite {
    const k = `${kind}:${variant}:${seeds}`;
    let p = this.plants.get(k);
    if (!p) {
      p = buildPlant(kind, variant, seeds);
      this.plants.set(k, p);
    }
    return p;
  }

  private drawSurface(s: SimState, opt: ViewOptions, wx0: number, wx1: number): void {
    const g = this.g;
    const z = this.cam.zoom;
    const doy = dayOfYear(s);
    const seedy = doy > 150 && doy < 320;
    // Plants (each surface chunk may have one).
    const c0 = Math.floor(wx0 / CHUNK) - 1;
    const c1 = Math.floor(wx1 / CHUNK) + 1;
    for (let cx = c0; cx <= c1; cx++) {
      const p = plantAt(s, cx);
      if (!p) continue;
      const sp = this.plantSprite(p.kind, Math.floor(hash1(cx, 4) * 3), seedy);
      const gy = groundY(s.world, p.x);
      const [sx, sy] = this.toScreen(p.x - sp.w / 2, gy - sp.h);
      g.drawImage(sp.img, Math.floor(sx), Math.floor(sy), sp.w * z, sp.h * z);
    }
    // Small grass tufts, only when zoomed in enough to see them.
    if (z >= 0.8 && !s.world.farm) {
      const step = 9;
      const x0 = Math.floor(wx0 / step) * step;
      for (let x = x0; x <= wx1; x += step) {
        const h = hash1(x, 41);
        if (Math.abs(x - s.entranceX) < 150 || h < 0.45) continue;
        const gx = x + Math.floor(hash1(x, 2) * 6);
        const gy = groundY(s.world, gx);
        const tall = 3 + Math.floor(h * 9);
        if (z >= PROP_ZOOM && this.art.grass?.ready) {
          // Sprite is 48 px with its base on the bottom row; scale to the tuft's height.
          const k = (tall * 1.25) / 48;
          const [sx, sy] = this.toScreen(gx - 24 * k, gy - 46 * k);
          g.drawImage(this.art.grass.img, Math.floor(sx), Math.floor(sy), 48 * k * z, 48 * k * z);
          continue;
        }
        g.fillStyle = h > 0.8 ? '#6f9a3a' : '#567d2e';
        const [sx, sy] = this.toScreen(gx, gy - tall);
        g.fillRect(sx, sy, z, tall * z);
        g.fillRect(sx + z, sy + 2 * z, z, (tall - 2) * z);
        g.fillRect(sx - z, sy + 3 * z, z, (tall - 3) * z);
      }
    }
    // Scent trails (optional classroom view)
    if (opt.trails) {
      g.fillStyle = 'rgba(200,80,255,0.55)';
      const step = Math.max(1, Math.floor(2 / z));
      for (let x = Math.floor(wx0); x <= wx1; x += step) {
        const v = pheromone(s, x);
        if (v < 0.1) continue;
        const gy = groundY(s.world, x);
        const [sx, sy] = this.toScreen(x, gy - 1);
        const h = Math.min(4, 1 + v * 0.4) * Math.max(1, z);
        g.globalAlpha = Math.min(0.9, v / 3);
        g.fillRect(sx, sy - h + z, Math.max(1, step * z), h);
      }
      g.globalAlpha = 1;
    }
    // Food on the ground
    const kind = speciesOf(s).food.kind;
    const col = FOOD_COL[kind];
    const fw = kind === 'leaf' ? 3 : kind === 'prey' ? 2.5 : 2;
    const seedArt = this.seedArt(s);
    const food = this.foodArt(s);
    // The whole dropped item (a cricket, a sugar-water drop) shrinks as the ants carry it off.
    const whole = kind === 'prey' ? this.prop('cricket') : kind === 'honeydew' ? this.prop('sugar') : null;
    if (whole && s.drops?.length) {
      for (const d of s.drops) {
        if (d.left <= 0 || d.x < wx0 - 30 || d.x > wx1 + 30) continue;
        const k = Math.sqrt(d.left / Math.max(1, d.n));
        const w = (kind === 'prey' ? 20 : 7) * Math.max(0.35, k);
        const h = (w * whole.img.height) / whole.img.width;
        this.drawProp(whole, d.x, groundY(s.world, Math.round(d.x)) - h / 2 + 0.5, w, d.x % 2 === 1);
      }
    }
    const cs0 = Math.floor(wx0 / CHUNK);
    const cs1 = Math.floor(wx1 / CHUNK);
    for (let cx = cs0; cx <= cs1; cx++) {
      const arr = s.seeds.get(cx);
      if (!arr) continue;
      const stack = new Map<number, number>();
      for (const x of arr) {
        // Items dropped on the same spot pile up instead of overlapping.
        const n = stack.get(x) ?? 0;
        stack.set(x, n + 1);
        const gy = groundY(s.world, x) - Math.floor(n / 2) * 1.5;
        if (seedArt) {
          this.drawSeed(seedArt, x + (n % 2), gy - 1, x);
          continue;
        }
        if (food) {
          const w = kind === 'leaf' ? 3.2 : 1.8;
          this.drawProp(food, x + (n % 2), gy - w * 0.35, w, hash1(x + n, 61) < 0.5);
          continue;
        }
        const [sx, sy] = this.toScreen(x - 1 + (n % 2), gy - 2);
        g.fillStyle = col[0];
        g.fillRect(sx, sy, Math.max(1.5, fw * z), Math.max(1.5, 2 * z));
        if (z >= 3) {
          g.fillStyle = col[1];
          g.fillRect(sx, sy, z, z);
        }
      }
    }
    // Midden: the colony's refuse pile.
    g.fillStyle = '#3b2f28';
    for (const x of s.midden) {
      const gy = groundY(s.world, x);
      const [sx, sy] = this.toScreen(x - 1, gy - 2);
      g.fillRect(sx, sy, Math.max(1, 3 * z), Math.max(1, 2 * z));
    }
  }

  private drawRooms(s: SimState, opt: ViewOptions, wx0: number, wx1: number, wy0: number, wy1: number): void {
    const g = this.g;
    const z = this.cam.zoom;
    // Seed piles in rooms
    for (const p of s.paths) {
      if (p.kind !== PathKind.Chamber || p.dug < 2) continue;
      const minX = Math.min(p.xs[0], p.xs[p.dug - 1]);
      const maxX = Math.max(p.xs[0], p.xs[p.dug - 1]);
      if (maxX < wx0 - 10 || minX > wx1 + 10) continue;
      const rh = 2 * roomRadius(s, p, Math.floor(p.planned / 2));
      if (p.ys[0] < wy0 - 20 || p.ys[0] - rh > wy1 + 20) continue; // from floor to ceiling
      if (opt.hoverRoom === p.id) {
        g.fillStyle = 'rgba(255,240,160,0.18)';
        const [ax, ay] = this.toScreen(minX - 5, p.ys[0] - rh - 1);
        g.fillRect(ax, ay, (maxX - minX + 10) * z, (rh + 3) * z);
      }
      if (p.seeds > 0) this.drawStore(s, p);
    }
    // Brood, drawn at the species' size (harvester brood is the 1.0 size).
    const bk = Math.max(0.5, Math.min(1.6, speciesOf(s).len.minor / 7));
    for (const b of s.brood) {
      if (b.carried) continue;
      const p = s.paths[b.path];
      if (!p || p.dug < 1) continue;
      const i = Math.max(0, Math.min(p.dug - 1, Math.round(b.s)));
      const x = p.xs[i];
      if (x < wx0 - 5 || x > wx1 + 5) continue;
      const stack = (b.id * 7) % 3;
      const y = p.ys[i] - stack * (b.stage === Stage.Egg ? 1 : 2);
      if (y < wy0 - 5 || y > wy1 + 5) continue;
      const bx = x + ((b.id * 13) % 5) - 2;
      const plump = b.stage === Stage.Larva && b.fed >= 3;
      const im = this.broodArt(s, b.stage);
      if (im) {
        // Same sizes as the pixel brood: eggs 2 mm, larvae 3-4 mm, pupae 5 mm (harvester scale).
        const w = (b.stage === Stage.Egg ? 2 : b.stage === Stage.Larva ? (plump ? 4 : 3) : 5) * bk;
        const h = (w * im.img.height) / im.img.width;
        this.drawProp(im, bx + w / 2, y - h / 2, w, b.id % 2 === 1);
      } else this.drawBrood(b.stage, bx, y, plump, bk);
    }
  }

  /** Stored food: seed piles, food scraps, or a fungus garden. Winter ants store fat in their bodies instead. */
  private drawStore(s: SimState, p: Path): void {
    const f = speciesOf(s).food;
    if (f.living) return;
    if (f.garden) return this.drawGarden(s, p);
    this.drawSeedPile(p, f.kind === 'prey' ? ['#5a3d28', '#8a6442', '#3a2618'] : ['#c29a55', '#e2bf78', '#9a7438'], s.scale, this.seedArt(s));
  }

  /** A leafcutter fungus garden: a grey-white sponge that fills the room as it grows. */
  private drawGarden(s: SimState, p: Path): void {
    const g = this.g;
    const z = this.cam.zoom;
    const fill = Math.min(1, p.seeds / Math.max(1, p.dug * 40));
    if (fill <= 0.01) return;
    const step = Math.max(2, Math.round(2 / z));
    for (let i = 2; i < p.dug - 2; i += step) {
      const r = roomRadius(s, p, i);
      const h = Math.max(1, (2 * r - 3) * fill);
      const x = p.xs[i];
      const y = p.ys[i];
      for (let k = 0; k < h; k += step) {
        const hv = hash2(x, Math.round(y - k), 77);
        g.fillStyle = hv < 0.18 ? '#a39b82' : hv < 0.55 ? '#d8d2bf' : '#ece7d6';
        const [sx, sy] = this.toScreen(x, y - k - step);
        g.fillRect(sx, sy, step * z + 0.5, step * z + 0.5);
      }
    }
  }

  /** The seed sprite, when zoomed in close and this species stores seeds. */
  private seedArt(s: SimState): Img | null {
    return this.cam.zoom >= PROP_ZOOM && this.art.seed?.ready && speciesOf(s).food.kind === 'seed' ? this.art.seed : null;
  }

  /** One seed sprite (about 2.4 mm, a Florida sandhill grass seed) centred on x, y. */
  private drawSeed(seed: Img, x: number, y: number, salt: number, size = 2.4): void {
    const g = this.g;
    const z = this.cam.zoom;
    const [sx, sy] = this.toScreen(x, y);
    const d = size * z;
    if (hash1(salt, 61) < 0.5) {
      g.save();
      g.translate(sx, sy);
      g.scale(-1, 1);
      g.drawImage(seed.img, -d / 2, -d / 2, d, d);
      g.restore();
    } else g.drawImage(seed.img, sx - d / 2, sy - d / 2, d, d);
  }

  /** A prop sprite (ready) centred on world x, y, `w` mm wide, height from its aspect. */
  private drawProp(im: Img, x: number, y: number, w: number, flip = false, ang = 0): void {
    const g = this.g;
    const z = this.cam.zoom;
    const [sx, sy] = this.toScreen(x, y);
    const dw = w * z;
    const dh = (dw * im.img.height) / im.img.width;
    g.save();
    g.translate(sx, sy);
    if (ang) g.rotate(ang);
    if (flip) g.scale(-1, 1);
    g.imageSmoothingEnabled = dw < im.img.width;
    g.drawImage(im.img, -dw / 2, -dh / 2, dw, dh);
    g.restore();
    g.imageSmoothingEnabled = false;
  }

  /** A sprite from the art set when zoomed in close and loaded, else null. */
  private prop(key: 'egg' | 'larva' | 'pupa' | 'cocoon' | 'leaf' | 'pebble' | 'sugar' | 'cricket'): Img | null {
    const im = this.art[key];
    return this.cam.zoom >= PROP_ZOOM && im?.ready ? im : null;
  }

  /** Brood sprite for a stage. Formicines like the winter ant spin silk cocoons; myrmicine pupae are naked. */
  private broodArt(s: SimState, stage: Stage): Img | null {
    if (stage === Stage.Egg) return this.prop('egg');
    if (stage === Stage.Larva) return this.prop('larva');
    return speciesOf(s).nodes === 1 ? this.prop('cocoon') : this.prop('pupa');
  }

  /** Food item sprite for a species' food kind (single pieces on the ground or in jaws). */
  private foodArt(s: SimState): Img | null {
    const k = speciesOf(s).food.kind;
    return k === 'leaf' ? this.prop('leaf') : k === 'honeydew' ? this.prop('sugar') : null;
  }

  private drawSeedPile(p: Path, cols: string[], scale: number, seed: Img | null = null): void {
    const g = this.g;
    const z = this.cam.zoom;
    const n = Math.min(Math.round(p.seeds / scale), 400);
    const end = p.dug - 2;
    const dir = -(p.side || 1); // pile grows from the far end of the room back toward the entrance
    const baseX = p.xs[Math.max(0, end)];
    const baseY = p.ys[Math.max(0, end)];
    if (z < 0.9) {
      const w = Math.min(p.dug - 4, 4 + Math.sqrt(n) * 2.4);
      const h = Math.min(8, 1 + Math.sqrt(n) * 0.5);
      const [sx, sy] = this.toScreen(dir > 0 ? baseX : baseX - w, baseY - h + 1);
      g.fillStyle = cols[0];
      g.fillRect(sx, sy, Math.max(1, w * z), Math.max(1, h * z));
      return;
    }
    const width = Math.max(3, Math.min(p.dug - 4, Math.ceil(Math.sqrt(n) * 2.2)));
    let i = 0;
    for (let row = 0; i < n && row < 8; row++) {
      const rowW = Math.max(1, width - row * 2);
      for (let k = 0; k < rowW && i < n; k += 2, i++) {
        const x = baseX + dir * (row + k);
        const y = baseY - row * 1.2;
        if (seed) {
          this.drawSeed(seed, x + 1, y - 0.6, p.id * 131 + i);
          continue;
        }
        const [sx, sy] = this.toScreen(x, y - 1);
        g.fillStyle = (i * 7) % 5 === 0 ? cols[1] : (i * 3) % 4 === 0 ? cols[2] : cols[0];
        g.fillRect(sx, sy, 2 * z, 1.6 * z);
      }
    }
  }

  private drawBrood(stage: Stage, x: number, y: number, plump: boolean, bk = 1): void {
    const g = this.g;
    const z = this.cam.zoom * bk;
    const [sx, sy] = this.toScreen(x, y);
    if (z < 0.9) {
      g.fillStyle = '#f4ead2';
      g.fillRect(sx, sy - z, Math.max(1, 2 * z), Math.max(1, 2 * z));
      return;
    }
    if (stage === Stage.Egg) {
      g.fillStyle = '#f7f2e4';
      g.fillRect(sx, sy - 1 * z, 2 * z, 1 * z);
      g.fillRect(sx + 0.5 * z, sy - 1.5 * z, 1 * z, 0.5 * z);
    } else if (stage === Stage.Larva) {
      const w = plump ? 4 : 3;
      g.fillStyle = '#efe2c2';
      g.fillRect(sx, sy - 2 * z, w * z, 2 * z);
      g.fillStyle = '#d8c79f';
      g.fillRect(sx + z, sy - 2 * z, 0.5 * z, 2 * z);
      g.fillRect(sx + 2 * z, sy - 2 * z, 0.5 * z, 2 * z);
    } else {
      g.fillStyle = '#ead7b4';
      g.fillRect(sx, sy - 2 * z, 5 * z, 2 * z);
      g.fillStyle = '#c9ab80';
      g.fillRect(sx + 3.5 * z, sy - 2.5 * z, 1.5 * z, 2.5 * z);
      g.fillRect(sx + z, sy, 3 * z, 0.5 * z);
    }
  }

  private drawAnts(s: SimState, opt: ViewOptions, wx0: number, wx1: number, wy0: number, wy1: number): void {
    const g = this.g;
    const z = this.cam.zoom;
    const t = this.tmp;
    const big = z >= 1.6;
    const pr = speciesOf(s);
    const dotK = Math.max(0.6, pr.len.minor / 7);
    // The slice is flat, so a real 3D crowd piles up on screen. Close up, draw at most
    // two still ants per ant-length of tunnel; the rest are "in rooms outside this slice".
    // Moving, carrying, selected and led ants and the queen are always drawn.
    const cell = Math.max(3, pr.len.minor * 0.9);
    const crowd = big ? new Map<number, number>() : null;
    this.drawn.clear();
    for (const a of s.ants) {
      antXY(s, a, t);
      if (t.x < wx0 - 10 || t.x > wx1 + 10 || t.y < wy0 - 10 || t.y > wy1 + 10) continue;
      if (crowd && a.caste !== Caste.Queen && !a.carry && a.id !== opt.selected && a.id !== opt.guided && a.path === a.tp && a.pos === a.ti) {
        const key = Math.floor(t.x / cell) * 100003 + Math.floor(t.y / cell);
        const n = crowd.get(key) ?? 0;
        if (n >= 2) continue;
        crowd.set(key, n + 1);
      }
      this.drawn.add(a.id);
      const callow = isCallow(s, a);
      if (!big) {
        const sz = Math.max(1.5, (a.caste === Caste.Queen ? 4 : 2.5) * z * dotK * a.sz);
        const [sx, sy] = this.toScreen(t.x, t.y - 1);
        if (opt.outline && a.task !== Task.Dead) {
          g.fillStyle = RIM;
          g.fillRect(sx - sz / 2 - 1, sy - sz / 2 - 1, sz + 2, sz + 2);
        }
        g.fillStyle = a.task === Task.Dead ? '#3a2a22' : a.caste === Caste.Queen ? '#ffd23f' : callow ? '#f0c9a6' : a.caste === Caste.Male ? '#222' : '#e0522a';
        g.fillRect(sx - sz / 2, sy - sz / 2, sz, sz);
        if (a.id === opt.selected) this.drawSelection(sx, sy, 8);
        continue;
      }
      const ang = t.ang;
      // Winter ants resting in the living pantry are swollen with stored fat [FCW].
      const room = a.path > 0 ? s.paths[a.path] : null;
      const fat = pr.food.living && a.task === Task.Rest && !!room && room.role === Role.Granary && room.seeds > 0 && a.id % 3 !== 0;
      const anim = z >= ART_ZOOM ? antAnim(pr.id, a.caste, fat && a.caste === Caste.Minor) : null;
      if (anim) {
        this.drawAntArt(s, a, anim, callow, opt);
        continue;
      }
      // Sprites sit on the floor of rooms and on the ground; tilt in shafts.
      let dir = Math.round(ang / (Math.PI / 4));
      dir = ((dir % 8) + 8) % 8;
      const moving = a.path !== a.tp || a.pos !== a.ti || a.path < 0;
      const frame = moving ? ((s.tick >> 2) + a.id) & 1 : 0;
      const flying = a.task === Task.Flying && a.path < 0;
      const sp = this.ants.get(pr.id, a.caste, callow, dir, frame, flying, fat);
      const k = a.sz;
      const size = sp.size * k;
      // Lift so feet touch the floor line.
      const lift = a.path >= 0 && s.paths[a.path]?.kind !== PathKind.Shaft ? 2 * Math.min(1, pr.len.minor / 7) * k : 0;
      const [sx, sy] = this.toScreen(t.x - size / 2, t.y - size / 2 - lift);
      if (a.task === Task.Dead) {
        g.globalAlpha = 0.55;
        g.drawImage(sp.img, sx, sy, size * z, size * z);
        g.globalAlpha = 1;
        continue;
      }
      if (opt.outline) {
        const pic = this.rimmedAt(sp.img, size * z);
        g.drawImage(pic, sx - 1, sy - 1, pic.width / this.dpr, pic.height / this.dpr);
      } else g.drawImage(sp.img, sx, sy, size * z, size * z);
      const reach = (pr.len.minor * 0.64) * k;
      if (a.carry) this.drawCarry(s, a, t.x + Math.cos(ang) * reach, t.y - lift + Math.sin(ang) * reach - 1);
      if (a.id === opt.selected) {
        const [cx, cy] = this.toScreen(t.x, t.y - lift);
        this.drawSelection(cx, cy, 9 * z);
      }
    }
  }

  /** Beating wings over a flying ant, in the sprite's own frame (body along +x, centre at 0, 0). */
  private drawWingBeat(bodyLen: number, salt: number): void {
    const g = this.g;
    const up = (Math.floor(this.walkClock / 33) + salt) % 2 === 0;
    const len = bodyLen * 0.62;
    for (const [ang, a] of up ? [[-1.75, 0.5], [-2.05, 0.35]] : [[-2.75, 0.5], [-2.95, 0.35]]) {
      g.save();
      g.translate(bodyLen * 0.08, -bodyLen * 0.1);
      g.rotate(ang);
      g.fillStyle = `rgba(236, 230, 214, ${a})`;
      g.strokeStyle = 'rgba(70, 48, 36, 0.55)';
      g.lineWidth = Math.max(1, bodyLen / 60);
      g.beginPath();
      g.ellipse(len / 2, 0, len / 2, len * 0.16, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.restore();
    }
  }

  /** A SpriteCook ant: walk-cycle frame rotated to the travel direction, kept upright when heading left. */
  private drawAntArt(s: SimState, a: Ant, anim: AntAnim, callow: boolean, opt: ViewOptions): void {
    const g = this.g;
    const z = this.cam.zoom;
    const t = this.tmp;
    const pr = speciesOf(s);
    const size = a.sz;
    const lift = a.path >= 0 && s.paths[a.path]?.kind !== PathKind.Shaft ? 2 * Math.min(1, pr.len.minor / 7) * size : 0;
    const dead = a.task === Task.Dead;
    const moving = !dead && (a.path !== a.tp || a.pos !== a.ti || a.path < 0);
    // About 8 frames a second on screen, whatever the sim speed, offset per ant so they don't march in step.
    const f = anim.frames === 1 ? 0 : moving ? (Math.floor((a.id === opt.guided ? this.clock : this.walkClock) / 125) + a.id) % anim.frames : (a.id % 2) * 2;
    const src = dead ? anim.dead : callow ? anim.callow : null;
    const img = src ?? anim.sheet.img;
    const [sx, sy] = this.toScreen(t.x, t.y - lift);
    const len = casteLength(pr.id, a.caste);
    // A replete is a worker with a swollen gaster: scale it like the walking worker, so only the gaster grows.
    const ref = anim.frames === 1 && a.caste === Caste.Minor ? antAnim(pr.id, Caste.Minor) ?? anim : anim;
    const mmPerPx = (len * size) / ref.bodyPx;
    const k = z * mmPerPx; // screen px per sheet px
    const ang = t.ang;
    g.save();
    g.translate(sx, sy);
    g.rotate(ang);
    // Keep ants heading left upright; dead ants lie on their backs.
    if ((Math.cos(ang) < -0.01) !== dead) g.scale(1, -1);
    g.imageSmoothingEnabled = k < 1;
    if (opt.outline && !dead) {
      const rim = this.rimOf(img);
      for (const [dx, dy] of RIM_OFFSETS) g.drawImage(rim, f * anim.size, 0, anim.size, anim.h, -anim.cx * k + dx, -anim.cy * k + dy, anim.size * k, anim.h * k);
    }
    g.drawImage(img, f * anim.size, 0, anim.size, anim.h, -anim.cx * k, -anim.cy * k, anim.size * k, anim.h * k);
    // In flight the folded wings of the still open into a fast beat, drawn as two see-through blades.
    if (a.task === Task.Flying && a.path < 0) this.drawWingBeat(anim.bodyPx * k, a.id);
    g.restore();
    g.imageSmoothingEnabled = false;
    if (dead) return;
    if (a.carry) {
      const m = anim.mouthPx * mmPerPx;
      this.drawCarry(s, a, t.x + Math.cos(ang) * m, t.y - lift + Math.sin(ang) * m + 0.4);
    }
    if (a.id === opt.selected) this.drawSelection(sx, sy, Math.max(6, len * size * 0.6) * z);
  }

  private drawCarry(s: SimState, a: Ant, x: number, y: number): void {
    const g = this.g;
    const z = this.cam.zoom;
    const seedArt = a.carry === Carry.Seed ? this.seedArt(s) : null;
    if (seedArt) {
      this.drawSeed(seedArt, x, y, a.id);
      return;
    }
    const [sx, sy] = this.toScreen(x - 1, y - 1);
    switch (a.carry) {
      case Carry.Seed: {
        const kind = speciesOf(s).food.kind;
        const col = FOOD_COL[kind];
        const leaf = kind === 'leaf' ? this.prop('leaf') : null;
        if (leaf) {
          // Leafcutters hold their leaf piece up high, like a sail.
          this.drawProp(leaf, x, y - 3, 5, a.id % 2 === 1, -0.5);
          break;
        }
        if (kind === 'leaf') {
          // Leafcutters hold their leaf piece up high, like a sail.
          const [lx, ly] = this.toScreen(x - 2, y - 6);
          g.fillStyle = col[0];
          g.fillRect(lx, ly, 5 * z, 4 * z);
          g.fillStyle = col[1];
          g.fillRect(lx + z, ly + z, 3 * z, 2 * z);
          g.fillRect(lx + 2 * z, ly - z, 2 * z, z);
          break;
        }
        if (kind === 'honeydew') break; // honeydew is carried inside the ant's crop
        g.fillStyle = col[0];
        g.fillRect(sx, sy, 2.5 * z, 2 * z);
        g.fillStyle = col[1];
        g.fillRect(sx, sy, z, z);
        break;
      }
      case Carry.Soil:
        g.fillStyle = '#d9bf8f';
        g.fillRect(sx, sy, 2 * z, 2 * z);
        g.fillStyle = '#a88a5c';
        g.fillRect(sx + z, sy + z, z, z);
        break;
      case Carry.Corpse:
        g.fillStyle = '#3a2a22';
        g.fillRect(sx - z, sy, 4 * z, 2 * z);
        break;
      default: {
        const stage = a.carry === Carry.Egg ? Stage.Egg : a.carry === Carry.Larva ? Stage.Larva : Stage.Pupa;
        const im = this.broodArt(s, stage);
        const bk = Math.max(0.5, Math.min(1.6, speciesOf(s).len.minor / 7));
        if (im) {
          this.drawProp(im, x, y, (stage === Stage.Egg ? 1.6 : stage === Stage.Larva ? 2.6 : 3.6) * bk);
          break;
        }
        g.fillStyle = '#f4ead2';
        g.fillRect(sx, sy, (a.carry === Carry.Egg ? 1.5 : 3) * z, 2 * z);
      }
    }
  }

  /** A cream silhouette of a sprite image, used to draw the high-visibility rim. */
  private rims = new WeakMap<HTMLCanvasElement | HTMLImageElement, HTMLCanvasElement>();
  private rimOf(img: HTMLCanvasElement | HTMLImageElement): HTMLCanvasElement {
    let c = this.rims.get(img);
    if (c) return c;
    c = newCanvas(img.width, img.height);
    const x = c.getContext('2d')!;
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = RIM;
    x.fillRect(0, 0, c.width, c.height);
    this.rims.set(img, c);
    return c;
  }

  /**
   * An ant sprite `w` pixels wide with the rim around it, as one picture: a crowd of
   * thousands is then drawn once instead of five times. Kept until the zoom changes.
   */
  private rimmed = { zoom: 0, pics: new Map<HTMLCanvasElement, Map<number, HTMLCanvasElement>>() };
  private rimmedAt(img: HTMLCanvasElement, w: number): HTMLCanvasElement {
    if (this.rimmed.zoom !== this.cam.zoom) this.rimmed = { zoom: this.cam.zoom, pics: new Map() };
    let sizes = this.rimmed.pics.get(img);
    if (!sizes) this.rimmed.pics.set(img, (sizes = new Map()));
    const px = Math.round(w * this.dpr);
    let c = sizes.get(px);
    if (c) return c;
    const b = this.dpr; // the rim is one pixel of the page
    c = newCanvas(Math.ceil(px + 2 * b), Math.ceil(px + 2 * b));
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    const rim = this.rimOf(img);
    for (const [dx, dy] of RIM_OFFSETS) g.drawImage(rim, b + dx * b, b + dy * b, px, px);
    g.drawImage(img, b, b, px, px);
    sizes.set(px, c);
    return c;
  }

  /** A name tag above the ant under the mouse ("Queen", "Major worker"…), so every kind of ant is easy to tell apart. */
  private drawHoverTag(s: SimState, opt: ViewOptions): void {
    if (!opt.hover) return;
    const a = antById(s, opt.hover.id);
    if (!a) return;
    antXY(s, a, this.tmp);
    const g = this.g;
    const [sx, sy] = this.toScreen(this.tmp.x, this.tmp.y);
    const r = Math.max(14, 8 * this.cam.zoom);
    g.font = `16px ${PIXEL_STACK}`;
    g.textBaseline = 'middle';
    const w = g.measureText(opt.hover.text).width + 14;
    const bx = Math.round(sx - w / 2), by = Math.round(sy - r - 26);
    g.fillStyle = 'rgba(43,26,16,0.92)';
    g.fillRect(bx, by, w, 22);
    g.fillStyle = '#fff3d6';
    g.fillText(opt.hover.text, bx + 7, by + 12);
  }

  private drawSelection(sx: number, sy: number, r: number): void {
    const g = this.g;
    const pulse = 1 + 0.15 * Math.sin(this.clock * 0.009);
    const R = Math.max(10, r) * pulse;
    g.strokeStyle = '#ffe14d';
    g.lineWidth = 2;
    const k = R * 0.45;
    g.beginPath();
    for (const [dx, dy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      g.moveTo(sx + dx * R, sy + dy * R - dy * k);
      g.lineTo(sx + dx * R, sy + dy * R);
      g.lineTo(sx + dx * R - dx * k, sy + dy * R);
    }
    g.stroke();
  }

  /** A glowing ring under the ant the class is leading. */
  private drawGuideRing(sx: number, sy: number, r: number): void {
    const g = this.g;
    const R = Math.max(9, r) * (1 + 0.1 * Math.sin(this.clock * 0.012));
    g.beginPath();
    g.arc(sx, sy, R, 0, Math.PI * 2);
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.lineWidth = 5;
    g.stroke();
    g.strokeStyle = '#7dff8c';
    g.lineWidth = 2.5;
    g.stroke();
  }

  /** Where the led ant is heading: a small flag at the nearest walkable spot. */
  private drawGuide(s: SimState, opt: ViewOptions): void {
    if (!opt.guided || !opt.guideTo) return;
    const g = this.g;
    const a = antById(s, opt.guided);
    if (a) {
      // Drawn after all ants so she stands out in a crowd.
      antXY(s, a, this.tmp);
      const [ax, ay] = this.toScreen(this.tmp.x, this.tmp.y - 1);
      this.drawGuideRing(ax, ay, 7 * this.cam.zoom * a.sz * Math.max(0.7, speciesOf(s).len.minor / 7));
      // Off screen (the tunnel route can be long): point to her from the edge.
      const m = 24;
      if (ax < 0 || ay < 0 || ax > this.W || ay > this.H) {
        const cx = Math.max(m, Math.min(this.W - m, ax));
        const cy = Math.max(m, Math.min(this.H - m, ay));
        const ang = Math.atan2(ay - this.H / 2, ax - this.W / 2);
        g.save();
        g.translate(cx, cy);
        g.rotate(ang);
        g.beginPath();
        g.moveTo(14, 0);
        g.lineTo(-8, -10);
        g.lineTo(-8, 10);
        g.closePath();
        g.fillStyle = '#7dff8c';
        g.strokeStyle = 'rgba(0,0,0,0.6)';
        g.lineWidth = 3;
        g.stroke();
        g.fill();
        g.restore();
      }
    }
    const [sx, sy] = this.toScreen(opt.guideTo.x, opt.guideTo.y);
    g.fillStyle = '#7dff8c';
    g.fillRect(Math.floor(sx), Math.floor(sy) - 14, 2, 14);
    g.fillRect(Math.floor(sx) + 2, Math.floor(sy) - 14, 7, 5);
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(Math.floor(sx) - 2, Math.floor(sy), 6, 2);
  }

  /** Damp soil is darker: an overlay built from the soil-water grid. */
  private wet = { canvas: newCanvas(1, 1), version: -1, any: false };
  private drawWetSoil(s: SimState): void {
    const soil = s.soil;
    if (!soil) return;
    const { cols, rows } = soil;
    if (this.wet.canvas.width !== cols || this.wet.canvas.height !== rows) this.wet = { canvas: newCanvas(cols, rows), version: -1, any: false };
    if (this.wet.version !== soil.version) this.paintWetSoil(soil);
    if (!this.wet.any) return;
    const [sx, sy] = this.toScreen(soil.x0, 0);
    const z = this.cam.zoom;
    this.g.drawImage(this.wet.canvas, sx, sy, cols * SOIL_CELL * z, rows * SOIL_CELL * z);
  }

  private paintWetSoil(soil: SoilWater): void {
    const wet = this.wet;
    const g = wet.canvas.getContext('2d')!;
    const img = g.createImageData(soil.cols, soil.rows);
    wet.version = soil.version;
    wet.any = false;
    for (let r = 0; r < soil.rows; r++) {
      const usual = background(r);
      for (let i = r * soil.cols; i < (r + 1) * soil.cols; i++) {
        // Show only the water the rain added on top of the usual dampness.
        const extra = soil.w[i] - usual;
        if (soil.open[i] || extra <= 0.02) continue;
        img.data.set([52, 32, 18, Math.round(Math.min(0.5, Math.sqrt(extra / 0.6) * 0.5) * 255)], i * 4);
        wet.any = true;
      }
    }
    g.putImageData(img, 0, 0);
  }

  /** Water standing on the ground: each pond is drawn with a flat surface. */
  private drawPuddles(s: SimState): void {
    const soil = s.soil;
    if (!soil) return;
    const g = this.g;
    const z = this.cam.zoom;
    const ground = (c: number) => groundY(s.world, soil.x0 + c * SOIL_CELL + 2);
    // Thin sheets of runoff on steep slopes are not ponds.
    const steep = (c: number) => c > 0 && c < soil.cols - 1 && tooSteep(ground(c - 1), ground(c + 1));
    let c = 0;
    while (c < soil.cols) {
      if (soil.pud[c] < 0.6 || steep(c)) { c++; continue; }
      // A run of wet columns forms one pond; its surface sits at the average water level.
      let e = c;
      let level = 0;
      while (e < soil.cols && soil.pud[e] >= 0.6 && !steep(e)) { level += ground(e) - soil.pud[e]; e++; }
      level /= e - c;
      for (let k = c; k < e; k++) {
        const gy = ground(k);
        if (gy <= level) continue;
        const [sx, sy] = this.toScreen(soil.x0 + k * SOIL_CELL, level);
        const w = SOIL_CELL * z + 1;
        g.fillStyle = 'rgba(64,120,190,0.72)';
        g.fillRect(sx, sy, w, (gy - level) * z + z * 0.5);
        g.fillStyle = 'rgba(190,225,255,0.85)';
        g.fillRect(sx, sy, w, Math.max(1, z * 0.6));
      }
      c = e;
    }
  }

  /** Sand that fell from a tunnel ceiling, waiting for the diggers. */
  private drawDebris(s: SimState): void {
    if (!s.debris?.length) return;
    const g = this.g;
    const z = this.cam.zoom;
    for (const d of s.debris) {
      const p = s.paths[d.path];
      if (!p || d.idx >= p.xs.length) continue;
      const x = p.xs[d.idx];
      const y = p.ys[d.idx] + (p.kind === PathKind.Chamber ? 1 : 3);
      const hgt = Math.min(5, 1 + d.loads * 0.6);
      for (let k = 0; k < hgt; k++) {
        const half = (hgt - k) * 1.2;
        const [sx, sy] = this.toScreen(x - half, y - k);
        g.fillStyle = k % 2 ? '#c9a26b' : '#b48d58';
        g.fillRect(sx, sy, half * 2 * z, z);
      }
    }
  }

  /** Dropped food falling to the ground. */
  private drawFalling(s: SimState): void {
    if (!s.falling?.length) return;
    const g = this.g;
    const z = this.cam.zoom;
    const col = FOOD_COL[speciesOf(s).food.kind];
    for (const o of s.falling) {
      if (o.soil) {
        // A crumb of sand from a tunnel ceiling.
        const [sx, sy] = this.toScreen(o.x - 0.5, o.y - 0.5);
        g.fillStyle = '#c9a26b';
        g.fillRect(sx, sy, Math.max(2, 1.2 * z), Math.max(2, 1.2 * z));
        continue;
      }
      const im = this.dropArt(s);
      if (im) {
        this.drawProp(im, o.x, o.y - 3, this.dropWidth(s));
        continue;
      }
      const [sx, sy] = this.toScreen(o.x - 3, o.y - 4);
      const w = Math.max(4, 6 * z);
      g.fillStyle = col[0];
      g.fillRect(sx, sy, w, w * 0.7);
      g.fillStyle = col[1];
      g.fillRect(sx + w * 0.2, sy + w * 0.1, w * 0.3, w * 0.25);
    }
  }

  /** Sprite of a whole food drop (cricket, sugar-water drop, leaf, seed) and its width in mm. */
  private dropArt(s: SimState): Img | null {
    const k = speciesOf(s).food.kind;
    return k === 'prey' ? this.prop('cricket') : k === 'honeydew' ? this.prop('sugar') : k === 'leaf' ? this.prop('leaf') : this.seedArt(s);
  }

  private dropWidth(s: SimState): number {
    const k = speciesOf(s).food.kind;
    return k === 'prey' ? 20 : k === 'honeydew' ? 7 : k === 'leaf' ? 8 : 4;
  }

  /** Food tool: a ghost pile under the pointer and a line down to where it will land. */
  private drawDropCursor(s: SimState, opt: ViewOptions): void {
    const d = opt.dropAt;
    if (!d) return;
    const g = this.g;
    const z = this.cam.zoom;
    const gy = groundY(s.world, Math.round(d.x));
    const [sx, sy] = this.toScreen(d.x, Math.min(d.y, gy - 1));
    const [, gsy] = this.toScreen(d.x, gy);
    g.strokeStyle = d.ok ? 'rgba(255,255,255,0.8)' : 'rgba(255,90,70,0.9)';
    g.setLineDash([4, 4]);
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(sx, gsy);
    g.stroke();
    g.setLineDash([]);
    const col = FOOD_COL[speciesOf(s).food.kind];
    const w = Math.max(6, 6 * z);
    const im = d.ok ? this.dropArt(s) : null;
    if (im) {
      g.globalAlpha = 0.85;
      this.drawProp(im, d.x, Math.min(d.y, gy - 1) - 3, this.dropWidth(s));
      g.globalAlpha = 1;
      return;
    }
    g.globalAlpha = 0.85;
    g.fillStyle = d.ok ? col[0] : '#c0392b';
    g.fillRect(sx - w / 2, sy - w, w, w * 0.7);
    g.globalAlpha = 1;
  }

  /** Cold snap: a pale, frosty sky and frost on the ground. */
  private drawCold(s: SimState): void {
    if (s.weather !== 'cold') return;
    const g = this.g;
    const ground = Math.min(this.H, this.toScreen(0, 0)[1]);
    if (ground > 0) {
      g.fillStyle = 'rgba(215,232,255,0.28)';
      g.fillRect(0, 0, this.W, ground);
    }
    const z = this.cam.zoom;
    const [wx0] = this.toWorld(0, 0);
    const [wx1] = this.toWorld(this.W, 0);
    const step = Math.max(2, Math.ceil(3 / z));
    g.fillStyle = 'rgba(245,250,255,0.9)';
    for (let x = Math.floor(wx0 / step) * step; x <= wx1; x += step) {
      if (hash1(x, 77) < 0.45) continue;
      const [sx, sy] = this.toScreen(x, groundY(s.world, x));
      g.fillRect(Math.floor(sx), Math.floor(sy) - Math.max(1, z), Math.max(1, z * 1.5), Math.max(1, z));
    }
  }

  private drawNightTint({ night }: SkyLight): void {
    if (night <= 0.02) return;
    const ground = this.toScreen(0, 30)[1];
    if (ground <= 0) return;
    this.g.fillStyle = `rgba(10,16,50,${night * 0.45})`;
    this.g.fillRect(0, 0, this.W, Math.min(this.H, ground));
  }

  private drawRain(s: SimState): void {
    if (!isRainingNow(s)) return;
    const g = this.g;
    const ground = Math.min(this.H, this.toScreen(0, 0)[1]);
    if (ground <= 0) return;
    // A grey, stormy sky (not in the calm view: at high speed it would flash) with streaks of rain.
    if (!this.calm) {
      g.fillStyle = 'rgba(70,80,100,0.35)';
      g.fillRect(0, 0, this.W, ground);
    }
    g.fillStyle = 'rgba(225,235,255,0.75)';
    const n = 220;
    const t = this.walkClock / 16.7;
    for (let i = 0; i < n; i++) {
      const x = (hash1(i, 1) * this.W + t * 2) % this.W;
      const y = (hash1(i, 2) * ground + t * 14 + i * 13) % ground;
      g.fillRect(Math.floor(x), Math.floor(y), 2, 9);
    }
  }

  private drawRuler(): void {
    const g = this.g;
    const z = this.cam.zoom;
    // Choose a tick spacing (in mm) that keeps labels apart.
    const steps = [10, 50, 100, 250, 500, 1000];
    let st = steps[steps.length - 1];
    for (const v of steps) if (v * z >= 60) { st = v; break; }
    const [, wy0] = this.toWorld(0, 0);
    const [, wy1] = this.toWorld(0, this.H);
    const start = Math.max(0, Math.ceil(wy0 / st) * st);
    g.font = `16px ${PIXEL_STACK}`;
    g.textBaseline = 'middle';
    const x = 0;
    g.fillStyle = 'rgba(30,20,14,0.55)';
    g.fillRect(x, Math.max(0, this.toScreen(0, 0)[1]), 64, this.H);
    for (let y = start; y <= wy1; y += st) {
      const sy = this.toScreen(0, y)[1];
      g.fillStyle = '#fff4d6';
      g.fillRect(x, Math.round(sy), y % (st * 2) === 0 ? 14 : 8, 2);
      const label = y >= 1000 ? `${String(+(y / 1000).toFixed(2))} m` : `${y / 10} cm`;
      g.fillText(label, x + 17, sy + 1);
    }
  }

  private drawLabels(s: SimState, opt: ViewOptions): void {
    const z = this.cam.zoom;
    if (z < 0.2) return;
    const g = this.g;
    g.font = `16px ${PIXEL_STACK}`;
    g.textBaseline = 'middle';
    const placed: [number, number, number, number][] = [];
    for (const p of s.paths) {
      if (p.kind !== PathKind.Chamber || p.dug < 6 || isLobe(s, p)) continue;
      const mid = Math.floor(p.dug / 2);
      const [sx, sy] = this.toScreen(p.xs[mid], p.ys[mid] - 2 * roomRadius(s, p, mid) - 6);
      if (sx < -80 || sx > this.W + 80 || sy < -20 || sy > this.H + 20) continue;
      const text = roleName(s, p.role);
      const w = g.measureText(text).width + 12;
      const box: [number, number, number, number] = [sx - w / 2, sy - 10, w, 20];
      if (placed.some((b) => b[0] < box[0] + box[2] && box[0] < b[0] + b[2] && b[1] < box[1] + box[3] && box[1] < b[1] + b[3])) continue;
      placed.push(box);
      g.fillStyle = opt.hoverRoom === p.id ? 'rgba(255,236,150,0.95)' : 'rgba(255,248,230,0.88)';
      g.fillRect(box[0], box[1], box[2], box[3]);
      g.fillStyle = '#3a2414';
      g.fillRect(box[0], box[1] + box[3], box[2], 2);
      g.fillText(text, box[0] + 6, sy + 1);
    }
  }

  /** Ants drawn in the last frame (crowded still ants are skipped close up). */
  private drawn = new Set<number>();

  /** Find the ant under a screen point. */
  pickAnt(s: SimState, sx: number, sy: number): Ant | null {
    const [wx, wy] = this.toWorld(sx, sy);
    // A generous 24-pixel reach, so small hands can pick a moving ant.
    const r = Math.max(6, 24 / this.cam.zoom);
    let best: Ant | null = null;
    let bd = r * r;
    const { len } = speciesOf(s);
    const shown = this.drawn.size > 0;
    for (const a of s.ants) {
      if (a.task === Task.Dead || (shown && !this.drawn.has(a.id))) continue;
      antXY(s, a, this.tmp);
      // The nearest point of her body, which matters for a big queen.
      const half = a.caste === Caste.Queen ? casteLength(s.species, a.caste) / 2 : len.minor * 0.2;
      const ux = Math.cos(this.tmp.ang), uy = Math.sin(this.tmp.ang);
      const along = Math.max(-half, Math.min(half, (wx - this.tmp.x) * ux + (wy - this.tmp.y + 2) * uy));
      const dx = this.tmp.x + ux * along - wx;
      const dy = this.tmp.y - 2 + uy * along - wy;
      const d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  /** Find the room under a screen point. A side lobe belongs to the room it opens into. */
  pickRoom(s: SimState, sx: number, sy: number): Path | null {
    const [wx, wy] = this.toWorld(sx, sy);
    for (const p of s.paths) {
      if (p.kind !== PathKind.Chamber || p.dug < 4) continue;
      const minX = Math.min(p.xs[0], p.xs[p.dug - 1]) - 4;
      const maxX = Math.max(p.xs[0], p.xs[p.dug - 1]) + 4;
      if (wx < minX || wx > maxX) continue;
      const i = Math.max(0, Math.min(p.dug - 1, Math.round(Math.abs(wx - p.xs[0]))));
      const fy = p.ys[i];
      if (wy <= fy + 3 && wy >= fy - 2 * roomRadius(s, p, i) - 4) return isLobe(s, p) ? s.paths[p.parent] : p;
    }
    return null;
  }
}

function pixelDisc(g: CanvasRenderingContext2D, x: number, y: number, r: number, col: string, hi: string): void {
  const p = 2;
  for (let dy = -r; dy <= r; dy += p) {
    for (let dx = -r; dx <= r; dx += p) {
      if (dx * dx + dy * dy <= r * r) {
        g.fillStyle = dx < -r * 0.2 && dy < -r * 0.2 ? hi : col;
        g.fillRect(Math.floor(x + dx), Math.floor(y + dy), p, p);
      }
    }
  }
}

function pixelCloud(g: CanvasRenderingContext2D, x: number, y: number, w: number, col: string): void {
  g.fillStyle = col;
  const p = 4;
  for (let i = 0; i < w; i += p) {
    const h = Math.sin((i / w) * Math.PI) * w * 0.35;
    const top = Math.round(h / p) * p;
    g.fillRect(Math.floor(x + i), Math.floor(y - top), p, top + p * 2);
  }
}
