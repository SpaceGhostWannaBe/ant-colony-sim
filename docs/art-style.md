# Art style guide

Every picture in the sim follows one house style, so art made at different
times, by different SpriteCook models, and drawn by code reads as one set.

![Master palette](palette.png)

| Rule | What it means | Where it is enforced |
| --- | --- | --- |
| **One palette** | 64 colours (`src/art/palette.json`), nearest colour, no dithering. | `unify()` in `scripts/prepare-art.py` |
| **Hard edges** | A pixel is fully solid or fully clear. Only wing membranes are see-through, all at the same level (150/255). | `harden()` |
| **Dark rims** | Pale edge pixels (eggs, larvae, pupae, sugar, seeds) become a dark shade of their own colour, so they get an outline like the ants. The farm frame has a 1 px outline in the UI's dark brown `#2b1a10`. | `unify()`, `farm.ts` |
| **Light from the upper left** | Highlights on top and left, shadows bottom and right. Tunnels: the ceiling casts a short shadow, the floor catches a bright lip, and every wall has a dark crust. | prompts, `hires.ts` |
| **World pixel density** | At most 12 sprite pixels per millimetre of ant, which is one sprite pixel per screen pixel at the closest zoom (12 px/mm). Brood: egg 1.6 mm, larva 2.6 mm, pupa and cocoon 3.6 mm wide. | `prepare_ants()`, `BROOD_MM` |
| **Scene and UI pixel density** | 2 screen pixels per art pixel: desk scene (1 art px = 2 mm at the fitted view), UI panel and buttons (drawn at 2x with `image-rendering: pixelated`). | `prepare-art.py`, `styles.css` |
| **Fonts** | Pixelify Sans for titles and buttons, from 18 px up; Atkinson Hyperlegible for all digits, the capital C and reading text. The rest of the interface is described in [DESIGN.md](../DESIGN.md). | `src/ui/fonts.ts`, `src/ui/styles.css` |

## Making new art

1. Prompt SpriteCook with: `pixel art, limited palette, 1px dark outline, light from top-left, no anti-aliasing, transparent background` (plus `no face` for ants and brood).
2. For a new caste or species, edit an existing sprite of the same species with `edit_asset_id` (keeps the look), or pass it as `reference_asset_id`. `gpt-image-2.5-flare` at medium quality, 256 px hint, gave the sharpest ants.
3. Put the download in `art-raw/` and add it to `scripts/prepare-art.py`.
4. Run `python3 -I scripts/prepare-art.py`. It keeps the palette in `src/art/palette.json`; add `--palette` only to rebuild the palette from every sprite (this shifts colours on everything, so check the whole set after).

## Moving art: the desk lamp

The desk lamp is posable, so it is not one picture. `src/render/lamp.ts` cuts the
lamp sprite into four rigid parts (base, lower arm, upper arm, head) along
hand-placed outlines, and redraws a pose at the desk scene's pixel size (1 art px
= 2 mm), snapped to the scene's pixel grid. Parts are turned RotSprite-style
(Scale2x three times, rotate, sample back down), so outlines stay one pixel and
unbroken at any angle. With the lamp off, the warm inside of the shade turns grey.
The rig (joint positions, limits, IK) is in `src/render/lampRig.ts`; the joint
points are read off the sprite, so if the lamp is redrawn, update `LAMP_SPRITE`.
The lamp's circle of light is drawn on the same pixel grid, in three hard steps.
