import type { SpeciesId } from '../sim/species';
import { Caste } from '../sim/types';
import ANTS from '../art/ants.json';

// SpriteCook art, loaded as a separate layer on top of the procedural renderer.
// Files are picked up with a glob, so a missing file never breaks the build;
// anything without art falls back to the procedural drawing.
// Source files and how they were processed: scripts/prepare-art.py,
// src/art/spritecook-assets.json, docs/art-integration.md.

const FILES = import.meta.glob('../art/**/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** URL of an art file by its path under src/art, e.g. "ui/play_button.png". */
export function artURL(path: string): string | undefined {
  return FILES[`../art/${path}`];
}

export interface Img {
  img: HTMLImageElement;
  ready: boolean;
}

function load(path: string): Img | null {
  const url = artURL(path);
  if (!url || typeof Image === 'undefined') return null;
  const img = new Image();
  const r: Img = { img, ready: false };
  img.onload = () => (r.ready = true);
  img.src = url;
  return r;
}

/** One animation strip: equal frames laid out left to right (a still is one frame). */
export interface AntAnim {
  sheet: Img;
  frames: number;
  /** Frame width and height in sheet pixels. */
  size: number;
  h: number;
  /** Body length in sheet pixels (gaster tip to mandibles, no antennae); scaled to the species' real length. */
  bodyPx: number;
  /** Body centre inside a frame, in sheet pixels. The ant faces +x, feet down. */
  cx: number;
  cy: number;
  /** Mandible tip, in sheet pixels ahead of the body centre (where carried items go). */
  mouthPx: number;
  /** Pale and dark variants for callow (newly hatched) and dead ants, built on load. */
  callow?: HTMLCanvasElement;
  dead?: HTMLCanvasElement;
}

/**
 * Ant art keyed by species, then caste. A species or caste with no entry is
 * drawn procedurally: art is never borrowed from another species, because a
 * red harvester drawn as a fire ant or leafcutter would teach the wrong thing.
 */
export type AntArt = Partial<Record<SpeciesId, Partial<Record<Caste, { walk: AntAnim }>> & { fat?: AntAnim }>>;

interface AntMeta {
  file: string;
  frames: number;
  w: number;
  h: number;
  bodyPx: number;
  cx: number;
  cy: number;
  mouthPx: number;
}

function walkAnim(m: AntMeta): AntAnim | null {
  const sheet = load(m.file);
  if (!sheet) return null;
  const a: AntAnim = { sheet, frames: m.frames, size: m.w, h: m.h, bodyPx: m.bodyPx, cx: m.cx, cy: m.cy, mouthPx: m.mouthPx - m.cx };
  sheet.img.addEventListener('load', () => {
    a.callow = tinted(sheet.img, 'rgba(244,214,180,0.62)');
    a.dead = tinted(sheet.img, 'rgba(40,30,26,0.7)');
  });
  return a;
}

function tinted(img: HTMLImageElement, col: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = col;
  g.fillRect(0, 0, c.width, c.height);
  return c;
}

export interface Art {
  ants: AntArt;
  seed: Img | null;
  grass: Img | null;
  egg: Img | null;
  larva: Img | null;
  pupa: Img | null;
  cocoon: Img | null;
  leaf: Img | null;
  pebble: Img | null;
  sugar: Img | null;
  cricket: Img | null;
  sand: Img | null;
  wall: Img | null;
  /** Ant farm desk scene (src/render/farm.ts). */
  desk: Record<'wood' | 'wall' | 'lamp' | 'clock' | 'pencil_cup' | 'magnifier' | 'cork_board', Img | null>;
}

const CASTE_KEYS: Record<string, Caste> = { minor: Caste.Minor, major: Caste.Major, queen: Caste.Queen, male: Caste.Male, gyne: Caste.Gyne };

let art: Art | null = null;

export function getArt(): Art {
  if (art) return art;
  // Sheets and their measurements (body length, centre, mandible tip) come from
  // scripts/prepare-art.py, which writes src/art/ants.json. Each species only gets
  // art drawn for it: no species or caste borrows another's.
  const ants: AntArt = {};
  for (const [sp, castes] of Object.entries(ANTS as Record<string, Record<string, AntMeta>>)) {
    const entry: NonNullable<AntArt[SpeciesId]> = {};
    for (const [key, m] of Object.entries(castes)) {
      const walk = walkAnim(m);
      if (!walk) continue;
      if (key === 'fat') entry.fat = walk;
      else if (key in CASTE_KEYS) entry[CASTE_KEYS[key]] = { walk };
    }
    ants[sp as SpeciesId] = entry;
  }
  art = {
    ants,
    seed: load('seed.png'),
    grass: load('grass_tuft.png'),
    egg: load('brood/egg.png'),
    larva: load('brood/larva.png'),
    pupa: load('brood/pupa.png'),
    cocoon: load('brood/cocoon.png'),
    leaf: load('props/leaf.png'),
    pebble: load('props/pebble.png'),
    sugar: load('props/sugar_drop.png'),
    cricket: load('props/cricket.png'),
    sand: load('textures/sand.png'),
    wall: load('textures/tunnel_wall.png'),
    desk: {
      wood: load('desk/wood.png'),
      wall: load('desk/wall.png'),
      lamp: load('desk/lamp.png'),
      clock: load('desk/clock.png'),
      pencil_cup: load('desk/pencil_cup.png'),
      magnifier: load('desk/magnifier.png'),
      cork_board: load('desk/cork_board.png'),
    },
  };
  return art;
}

export function antAnim(species: SpeciesId, caste: Caste, fat = false): AntAnim | null {
  const sp = getArt().ants[species];
  if (fat && sp?.fat?.sheet.ready) return sp.fat;
  const anim = sp?.[caste];
  return anim && anim.walk.sheet.ready ? anim.walk : null;
}

/** Whether a species and caste has SpriteCook art (loaded or not). */
export function hasAntArt(species: SpeciesId, caste: Caste): boolean {
  return !!getArt().ants[species]?.[caste];
}
