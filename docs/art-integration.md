# SpriteCook art integration plan

Assets and their uses are listed in `src/art/spritecook-assets.json`. The raw downloads
(exactly as SpriteCook served them) are in `art-raw/`; `scripts/prepare-art.py` turns them
into the game files in `src/art/`.

## Status (2026-12-08, second art pass)

Every species and caste now has its own art, drawn for that species (no recolours of the
harvester): side view, facing right, keyed `species -> caste` in `src/art/ants.json`.

| Species | Walk cycles (8 frames) | Stills |
|---|---|---|
| Florida harvester | minor, major | queen, male |
| Winter ant | worker (one waist node) | replete (swollen gaster), queen, male |
| Fire ant | minor, major | queen, male |
| Leafcutter | worker (minima to media, scaled by size), soldier | queen, male |

- **How they were made**: SpriteCook's reskin tool only recolours the anchor walk cycle and
  failed every time it was asked for a new shape (bigger head, one waist node), so each new
  caste is a still drawn with the anchor ant as a style reference, then animated into a walk
  cycle. Queens, males and repletes mostly sit still, so they are single stills.
- **Measuring**: `scripts/prepare-art.py` finds the body in each sheet (columns at least 28%
  as tall as the tallest one, so thin legs and antennae don't count) and writes body length,
  centre and mandible tip to `src/art/ants.json`. On the original harvester sheet it gives
  the same numbers as the hand measurement (73 px body, centre x 46).
- **Scale**: each sprite is scaled to its caste's real length from the species profile
  (`len.minor/major/queen/male`) times the ant's size factor. A replete is scaled like the
  walking worker, so only the gaster is bigger.
- **Winter ant colour**: SpriteCook drew it a little too red; the prepare script lowers the
  saturation by 30% for a glossy mid-brown.
- Winged young queens (gynes) and flying ants stay procedural.
- **Brood** (zoom 3 and up, same sizes as the pixel brood): egg, larva, and a naked pupa for
  the myrmicines (harvester, fire ant, leafcutter); winter ants (formicines) get a silk
  cocoon instead. Carried brood uses the same sprites.
- **Food and props** (zoom 3 and up): leaf pieces on the ground, in jaws and as the dropped
  pile; the dropped cricket and sugar-water drop are drawn whole where they land and shrink
  as the ants carry loads away; falling food and the drop-tool ghost use the same sprites.
  Pebble sprites sit over the procedural pebbles in the soil (not in the ant farm).
- **Terrain textures** (zoom 4 and up, `src/render/hires.ts`): each terrain tile is redrawn at
  4 px per cell with a seamless granular sand texture blended ('overlay') over solid ground
  and a packed-earth texture over tunnels and rooms, so the soil keeps its layer colours.
  These are plain textures, not the brick-wall autotile sets from the first pass.

- **Ant farm desk** (`src/render/farm.ts`): SpriteCook lamp, clock, pencil cup, magnifying
  glass and cork board, drawn 1 sprite pixel = 1 scene pixel (2 mm); wood grain and wall
  plaster textures are used as brightness detail on the scene's own colours (desk, drawers,
  farm frame, wall). The clock's screen and the lamp's bulb positions come from
  `src/art/desk.json`. Falls back to the pixel drawing until every piece has loaded.

## Status (2026-12-08, first pass)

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

(Superseded by the second pass above.)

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
