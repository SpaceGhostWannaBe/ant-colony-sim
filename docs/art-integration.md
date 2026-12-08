# SpriteCook art integration plan

Assets and their uses are listed in `src/art/spritecook-assets.json`. The raw downloads
(exactly as SpriteCook served them) are in `art-raw/`; `scripts/prepare-art.py` turns them
into the game files in `src/art/`.

## Status (2026-12-08)

Done:
- **Ants**: the 8-frame walk cycle draws every minor worker at zoom 4 and up
  (`ART_ZOOM` in `src/render/renderer.ts`), scaled so the body is 7 mm, rotated to the
  travel direction and flipped to stay upright when heading left. Callow workers get a
  pale tint and dead ones a dark tint, lying on their backs. Art is keyed
  `species -> caste` in `src/render/art.ts` and only the `harvester` profile has an entry.
  Other species never borrow it (a red harvester drawn as a fire ant would teach the wrong
  thing), so they, and harvester queens, majors, males and gynes, stay procedural. A reskin
  only needs a new entry there. The body is scaled to the profile's worker length times
  each ant's size factor.
- **Props** (zoom 3 and up): for seed-storing species, seeds on the ground, carried seeds and
  seed piles in pantries use the seed sprite (2.4 mm); surface grass tufts use the tuft sprite.
- **HUD**: riveted wooden panel (9-slice, slices `80 65 55 50` on the half-size panel so the
  rivets stay in the corners), cream text, kit icons for workers/eggs/seeds/depth/colony age,
  the other pixel icons on a light disc so dark ones stay visible, and kit image buttons for rewind,
  play/pause, fast forward and zoom in/out.
- Everything falls back to the old procedural drawing if a file is missing.

Changed from the plan:
- **Soil and tunnel tilesets are not used.** Both came out as stone-brick walls (mortar
  lines, rectangular blocks), not sand or packed earth. Laying them over the soil would show
  bricks underground, which is wrong for a science class. Kept in `art-raw/` only. A
  seamless sand texture (not an autotile set) would fit the hi-res terrain plan below.
- **Workers icon**: the kit's ant icon is a four-eyed beetle. The HUD uses the real worker
  sprite on the kit's disc instead (built by the prepare script).
- The wide panel is not used yet (spare for dialogs).

Next art, if credits allow: queen, major, male and winged-queen reskins of the walk cycle;
brood (egg, larva, pupa) sprites; a seamless sand texture.

## Original plan

## Plan

1. **Load**: `src/render/art.ts` uses `import.meta.glob('../art/**/*.png', { eager: true, query: '?url', import: 'default' })`
   so a missing file never breaks the build, and vite-plugin-singlefile inlines them.
   Everything falls back to the current procedural drawing.
2. **Terrain (close zoom only, z >= 4, fade in to z = 5)**: keep the procedural per-cell
   tiles. Add a hi-res tile cache (4 px per cell, 256x256 per 64-cell chunk): draw the
   base tile scaled up, then soft-light the soil texture on soil cells and multiply the
   tunnel texture on open cells (mask from `openAt`). Align the pattern to world coords
   so chunks are seamless. Mark hi-res tiles dirty from `markDirty`.
   Pick the texture tile as the 4x4 atlas cell with the most opaque pixels.
3. **Ants (z >= ~5)**: walk sheet frames; scale so the opaque bbox width equals
   the caste's body length (minor 7 mm). Draw with `rotate(ang)` then
   `scale(1, -1)` when `cos(ang) < 0` so ants walking left on floors stay upright.
   Keep `buildAntSprites()` for far zoom and for castes without art.
   Key art as `species -> caste -> anim` with a default fallback so species reskins
   from the profiles refactor (PR 1) plug in later.
4. **Props**: seed sprite for surface/carried/stored seeds and grass tuft for surface
   tufts, both at z >= 3.
5. **HUD**: stats panel as CSS `border-image` (slice 56), image buttons for
   rewind/play/pause/ff/zoom, stat icons after a visual check.
6. Build, then republish the artifact (slug 73db563d-5eac-42b7-a02d-39ece73b3bd4) from `dist/index.html`.
