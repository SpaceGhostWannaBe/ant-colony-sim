import type { SpeciesId } from '../sim/species';
import { Caste } from '../sim/types';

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

/** One animation strip: equal square frames laid out left to right. */
export interface AntAnim {
  sheet: Img;
  frames: number;
  /** Frame size in sheet pixels. */
  size: number;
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
export type AntArt = Partial<Record<SpeciesId, Partial<Record<Caste, { walk: AntAnim }>>>>;

function walkAnim(path: string, frames: number, size: number, bodyPx: number, cx: number, cy: number, mouthPx: number): AntAnim | null {
  const sheet = load(path);
  if (!sheet) return null;
  const a: AntAnim = { sheet, frames, size, bodyPx, cx, cy, mouthPx: mouthPx - cx };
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
}

let art: Art | null = null;

export function getArt(): Art {
  if (art) return art;
  // Florida harvester (Pogonomyrmex badius) minor worker walk cycle: 8 frames
  // of 96 px. The body (gaster tip to mandibles, without antennae) spans
  // x 10..83 at rows 64-68 in every frame; the renderer scales that to the
  // species' worker length. The body's middle row is about y 66 and the feet
  // rest on the bottom row.
  const walk = walkAnim('ant_walk.png', 8, 96, 73, 46, 66, 85);
  art = {
    ants: walk ? { harvester: { [Caste.Minor]: { walk } } } : {},
    seed: load('seed.png'),
    grass: load('grass_tuft.png'),
  };
  return art;
}

export function antAnim(species: SpeciesId, caste: Caste): AntAnim | null {
  const anim = getArt().ants[species]?.[caste];
  return anim && anim.walk.sheet.ready ? anim.walk : null;
}

/** Whether a species and caste has SpriteCook art (loaded or not). */
export function hasAntArt(species: SpeciesId, caste: Caste): boolean {
  return !!getArt().ants[species]?.[caste];
}
