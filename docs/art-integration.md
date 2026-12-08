# SpriteCook art integration plan

Assets and their uses are listed in `src/art/spritecook-assets.json`. None have been
downloaded or visually checked yet: the first session's network policy blocked
`api.spritecook.ai`.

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
