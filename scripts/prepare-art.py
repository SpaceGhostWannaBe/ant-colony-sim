"""Turn the raw SpriteCook downloads in art-raw/ into the game-ready files in src/art/.

Run with:  python3 -I scripts/prepare-art.py
Needs Pillow. The raw files are the masters exactly as SpriteCook served them;
everything in src/art/ is derived from them by this script.

What it does:
- ant_walk.png: removes stray specks (tiny disconnected pixel islands) per frame.
- UI kit pieces: downscales to 2x their on-screen size so the single-file build stays small.
- ui/ant_icon.png: the kit's "ant" icon came out as a four-eyed beetle, which is wrong for a
  science class, so the workers icon is the real worker sprite (ant_base) on an empty kit
  disc (the brood icon with its egg painted out).
"""
import os
import random
import sys
from collections import deque

import json

from PIL import Image, ImageEnhance

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art-raw')
OUT = os.path.join(ROOT, 'src', 'art')



# ---------------------------------------------------------------------------
# House style (docs/art-style.md). Every sprite goes through the same steps so
# SpriteCook art from different jobs and models reads as one set:
#   - one master palette (src/art/palette.json), nearest colour, no dithering;
#   - hard alpha: a pixel is fully opaque or fully clear, except wing membranes,
#     which share one fixed see-through level (WING_ALPHA);
#   - a selective outline: pale edge pixels are swapped for a dark shade of their
#     own colour, so pale things (eggs, larvae, sugar) get a rim like the ants;
#   - world sprites at no more than TEXELS_PER_MM sheet pixels per millimetre,
#     which is one sheet pixel per screen pixel at the closest zoom (12 px/mm);
#   - UI art on a 2 CSS px grid, the same grid as the desk scene.
# ---------------------------------------------------------------------------
import numpy as np

TEXELS_PER_MM = 12
WING_ALPHA = 150
PALETTE_SIZE = 64
PALETTE_FILE = os.path.join(OUT, 'palette.json')

# Real body lengths in mm (gaster tip to mandibles), as in src/sim/species.ts `len`.
# Gynes are as long as queens; 'fat' (the winter ant replete) reuses the worker sheet's scale.
LEN_MM = {
    'harvester': {'minor': 7, 'major': 9, 'queen': 11, 'male': 8, 'gyne': 11},
    'winter': {'minor': 3.8, 'queen': 8, 'male': 3.5, 'gyne': 8},
    'fire': {'minor': 3, 'major': 5.5, 'queen': 7, 'male': 6, 'gyne': 7},
    'leafcutter': {'minor': 6, 'major': 12, 'queen': 19, 'male': 14, 'gyne': 19},
}


def harden(im, wings=False):
    """Hard alpha. With wings=True, see-through pixels become WING_ALPHA instead of solid."""
    a = np.array(im)
    al = a[..., 3]
    out = np.where(al < 64, 0, 255)
    if wings:
        out = np.where((al >= 64) & (al < 224), WING_ALPHA, out)
    a[..., 3] = out
    a[out == 0, :3] = 0
    return Image.fromarray(a.astype(np.uint8), 'RGBA')


def resample(im, k, wings=False):
    """Scale pixel art by k (< 1) with premultiplied box filtering, then re-harden."""
    w, h = max(1, round(im.width * k)), max(1, round(im.height * k))
    return harden(im.convert('RGBa').resize((w, h), Image.BOX).convert('RGBA'), wings)


def _weights():
    return np.array([2.0, 4.0, 3.0])


def load_palette():
    with open(PALETTE_FILE) as f:
        return np.array([[int(c[i:i + 2], 16) for i in (1, 3, 5)] for c in json.load(f)['colors']], dtype=float)


def build_palette(paths):
    """Median cut + k-means over the opaque pixels of every sprite, each sprite weighted equally."""
    rng = random.Random(3)
    px = []
    for p in paths:
        a = np.array(Image.open(p).convert('RGBA')).reshape(-1, 4)
        a = a[a[:, 3] > 128][:, :3]
        if len(a) == 0:
            continue
        idx = [rng.randrange(len(a)) for _ in range(min(len(a), 4000))]
        px.append(a[idx])
    allpx = np.concatenate(px).astype(np.uint8)
    strip = Image.fromarray(allpx.reshape(1, -1, 3), 'RGB')
    q = strip.quantize(colors=PALETTE_SIZE, method=Image.Quantize.MEDIANCUT, kmeans=8)
    pal = np.array(q.getpalette()[:PALETTE_SIZE * 3]).reshape(-1, 3)
    # Sort dark to light so the swatch reads as ramps.
    pal = pal[np.argsort(pal @ np.array([0.3, 0.59, 0.11]))]
    with open(PALETTE_FILE, 'w') as f:
        json.dump({'note': 'Master palette: every sprite in src/art is quantized to these colours by scripts/prepare-art.py. '
                   'Rebuild with `python3 -I scripts/prepare-art.py --palette`.',
                   'colors': ['#%02x%02x%02x' % tuple(int(v) for v in c) for c in pal]}, f, indent=1)
        f.write('\n')
    sw = Image.new('RGB', (16 * 8, 16 * (PALETTE_SIZE // 8)))
    for i, c in enumerate(pal):
        sw.paste(tuple(int(v) for v in c), ((i % 8) * 16, (i // 8) * 16, (i % 8) * 16 + 16, (i // 8) * 16 + 16))
    sw.save(os.path.join(ROOT, 'docs', 'palette.png'))
    print(f'palette: {len(pal)} colours from {len(paths)} sprites')


def nearest(rgb, pal):
    """Index of the nearest palette colour for each row of rgb (weighted RGB distance)."""
    w = _weights()
    out = np.empty(len(rgb), dtype=int)
    for i in range(0, len(rgb), 65536):
        d = (((rgb[i:i + 65536, None, :] - pal[None, :, :]) ** 2) * w).sum(-1)
        out[i:i + 65536] = d.argmin(1)
    return out


def unify(path, pal, outline=True):
    """Quantize a saved sprite to the palette and give pale edges a dark rim, in place."""
    im = Image.open(path).convert('RGBA')
    a = np.array(im).astype(float)
    h, w = a.shape[:2]
    al = a[..., 3]
    a[..., 3] = np.where(al < 64, 0, np.where(al == WING_ALPHA, WING_ALPHA, 255))
    op = a[..., 3] > 0
    flat = a[..., :3].reshape(-1, 3)
    idx = nearest(flat, pal)
    rgb = pal[idx].reshape(h, w, 3)
    if outline:
        pad = np.pad(op, 1)
        edge = op & ~(pad[:-2, 1:-1] & pad[2:, 1:-1] & pad[1:-1, :-2] & pad[1:-1, 2:])
        lum = rgb @ np.array([0.3, 0.59, 0.11])
        pale = edge & (lum > 105) & (a[..., 3] == 255)
        if pale.any():
            dark = rgb[pale] * np.array([0.42, 0.36, 0.34])
            rgb[pale] = pal[nearest(dark, pal)]
    a[..., :3] = np.where(op[..., None], rgb, 0)
    Image.fromarray(a.astype(np.uint8), 'RGBA').save(path, optimize=True)


def raw(name):
    return Image.open(os.path.join(RAW, name)).convert('RGBA')


def save(im, name):
    path = os.path.join(OUT, name)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path, optimize=True)
    print(f'{name:28s} {im.width}x{im.height}  {os.path.getsize(path):>7d} B')


def despeckle(im, min_size=8):
    """Clear connected opaque regions smaller than min_size pixels."""
    w, h = im.size
    px = im.load()
    seen = set()
    for y in range(h):
        for x in range(w):
            if (x, y) in seen or px[x, y][3] == 0:
                continue
            comp = []
            q = deque([(x, y)])
            seen.add((x, y))
            while q:
                cx, cy = q.popleft()
                comp.append((cx, cy))
                for dx in (-1, 0, 1):
                    for dy in (-1, 0, 1):
                        nx, ny = cx + dx, cy + dy
                        if 0 <= nx < w and 0 <= ny < h and (nx, ny) not in seen and px[nx, ny][3] > 0:
                            seen.add((nx, ny))
                            q.append((nx, ny))
            if len(comp) < min_size:
                for cx, cy in comp:
                    px[cx, cy] = (0, 0, 0, 0)
    return im


def fit_height(im, h):
    w = round(im.width * h / im.height)
    return im.resize((w, h), Image.LANCZOS)


def blank_disc():
    """The brood icon with its egg painted over in the disc's own brown."""
    im = raw('ui/brood_icon.png')
    px = im.load()
    cx, cy = im.width / 2, im.height / 2
    rnd = random.Random(7)
    for y in range(im.height):
        for x in range(im.width):
            if (x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= 128 ** 2:
                n = rnd.randint(-2, 2)
                px[x, y] = (79 + n, 49 + n, 27 + n, 255)
    return im


# Ant art: species -> caste -> raw file and frame count. Walk cycles have 8 frames;
# queens, males and winter ant repletes (who mostly sit still) are single stills.
# 'fat' is the winter ant replete, drawn for workers resting in the living pantry.
ANTS = {
    'harvester': {'minor': ('ant_walk.png', 8), 'major': ('ants/harvester_major_walk.png', 8),
                  'queen': ('ants/harvester_queen.png', 1), 'male': ('ants/harvester_male.png', 1),
                  'gyne': ('ants/harvester_gyne.png', 1)},
    'winter': {'minor': ('ants/winter_minor_walk.png', 8), 'fat': ('ants/winter_replete.png', 1),
               'queen': ('ants/winter_queen.png', 1), 'male': ('ants/winter_male.png', 1),
               'gyne': ('ants/winter_gyne.png', 1)},
    'fire': {'minor': ('ants/fire_minor_walk.png', 8), 'major': ('ants/fire_major_walk.png', 8),
             'queen': ('ants/fire_queen.png', 1), 'male': ('ants/fire_male.png', 1),
             'gyne': ('ants/fire_gyne.png', 1)},
    'leafcutter': {'minor': ('ants/leafcutter_minor_walk.png', 8), 'major': ('ants/leafcutter_major_walk.png', 8),
                   'queen': ('ants/leafcutter_queen.png', 1), 'male': ('ants/leafcutter_male.png', 1),
                   'gyne': ('ants/leafcutter_gyne.png', 1)},
}


def body_metrics(im, frames):
    """Measure the body in a sheet of equal frames (ant faces +x, feet down).

    Legs and antennae are thin, so body columns are the ones at least 28% as
    tall as the tallest column (averaged over frames). Returns frame size, body
    length (gaster tip to mandibles), body centre and mandible tip, in sheet px.
    """
    w, h = im.width // frames, im.height
    px = im.load()
    cols = [0.0] * w
    rows = [0.0] * w
    for f in range(frames):
        for x in range(w):
            for y in range(h):
                if px[f * w + x, y][3] == 255:  # wing membranes don't count as body
                    cols[x] += 1
                    rows[x] += y
    top = max(cols)
    thick = [x for x in range(w) if cols[x] >= 0.28 * top]
    x0, x1 = min(thick), max(thick)
    cy = sum(rows[x] for x in thick) / sum(cols[x] for x in thick)
    return {'frames': frames, 'w': w, 'h': h, 'bodyPx': x1 - x0 + 1, 'cx': round((x0 + x1) / 2, 1),
            'cy': round(cy - 2, 1), 'mouthPx': x1 + 2}


def prepare_ants():
    meta = {}
    scale = {}
    for sp, castes in ANTS.items():
        for caste, (src, frames) in castes.items():
            if not os.path.exists(os.path.join(RAW, src)):
                print(f'missing {src}, {sp} {caste} stays procedural')
                continue
            im = raw(src)
            wings = caste in ('male', 'gyne')
            w = im.width // frames
            clean = Image.new('RGBA', (w * frames, im.height))
            for i in range(frames):
                clean.paste(despeckle(harden(im.crop((i * w, 0, (i + 1) * w, im.height)), wings)), (i * w, 0))
            if sp == 'winter':
                # SpriteCook drew Prenolepis a little too red; real ones are glossy mid-brown [FCW].
                a = clean.split()[3]
                clean = ImageEnhance.Color(clean.convert('RGB')).enhance(0.7).convert('RGBA')
                clean.putalpha(a)
            # House pixel density: no more than TEXELS_PER_MM sheet px per mm of body.
            # The replete ('fat') is drawn at the worker sheet's scale, so it shares the worker's factor.
            if caste == 'fat':
                k = scale.get((sp, 'minor'), 1)
            else:
                body = body_metrics(clean, frames)['bodyPx']
                k = min(1.0, TEXELS_PER_MM * LEN_MM[sp][caste] / body)
            scale[(sp, caste)] = k
            if k < 0.97:
                fw = round(w * k)
                small = Image.new('RGBA', (fw * frames, round(im.height * k)))
                for i in range(frames):
                    small.paste(resample(clean.crop((i * w, 0, (i + 1) * w, clean.height)), k, wings), (i * fw, 0))
                clean = small
            name = 'ant_walk.png' if src == 'ant_walk.png' else f'ants/{sp}_{caste}.png'
            save(clean, name)
            m = body_metrics(clean, frames)
            m['file'] = name
            meta.setdefault(sp, {})[caste] = m
    with open(os.path.join(OUT, 'ants.json'), 'w') as f:
        json.dump(meta, f, indent=1)
        f.write('\n')


# On-screen widths of brood in mm (renderer.ts drawBrood: 1.6, 2.6 and 3.6 mm for a 7 mm ant).
BROOD_MM = {'egg': 1.6, 'larva': 2.6, 'pupa': 3.6, 'cocoon': 3.6}


def fit_width(im, width_px):
    """Shrink a cropped sprite to width_px (never enlarge), house style."""
    im = harden(im.crop(im.getbbox()))
    return resample(im, width_px / im.width) if width_px < im.width * 0.97 else im


def prepare_brood_props():
    egg = harden(raw('brood/egg.png'))
    egg = egg.crop(egg.getbbox())
    # Ant eggs are oval, about 1.4 times as long as wide.
    egg = egg.resize((round(egg.height * 1.4), egg.height), Image.NEAREST)
    save(fit_width(egg, round(BROOD_MM['egg'] * TEXELS_PER_MM)), 'brood/egg.png')
    for n in ('larva', 'pupa', 'cocoon'):
        save(fit_width(raw(f'brood/{n}.png'), round(BROOD_MM[n] * TEXELS_PER_MM)), f'brood/{n}.png')
    for n in ('leaf', 'pebble', 'sugar_drop', 'cricket'):
        im = harden(raw(f'props/{n}.png'))
        save(im.crop(im.getbbox()), f'props/{n}.png')
    for n in ('sand', 'tunnel_wall'):
        save(raw(f'textures/{n}.png'), f'textures/{n}.png')


def flatten(im, radius=24, strength=1.0):
    """Remove slow light-to-dark drifts (they show as seams when a texture repeats),
    keeping only the fine detail around the image's mean colour."""
    from PIL import ImageFilter, ImageStat
    rgb = im.convert('RGB')
    blur = rgb.filter(ImageFilter.GaussianBlur(radius))
    mean = ImageStat.Stat(rgb).mean
    a, b = rgb.load(), blur.load()
    out = Image.new('RGB', rgb.size)
    o = out.load()
    for y in range(rgb.height):
        for x in range(rgb.width):
            o[x, y] = tuple(max(0, min(255, round(mean[i] + (a[x, y][i] - b[x, y][i]) * strength))) for i in range(3))
    return out


def prepare_desk():
    """Ant farm desk scene (src/render/farm.ts): textures, desk things, and where the
    clock's screen and the lamp's bulb are inside their sprites (src/art/desk.json)."""
    meta = {}
    for n in ('wood', 'wall'):
        save(flatten(raw(f'desk/{n}.png')), f'desk/{n}.png')
    lamp = raw('desk/lamp.png')
    lamp = lamp.crop(lamp.getbbox()).transpose(Image.FLIP_LEFT_RIGHT)  # shade toward the farm, on its left
    px = lamp.load()
    warm = [(x, y) for y in range(lamp.height) for x in range(lamp.width)
            if px[x, y][3] > 0 and px[x, y][0] > 200 and px[x, y][1] > 150 and px[x, y][2] < 160]
    meta['lamp'] = {'bulb': [round(sum(p[0] for p in warm) / len(warm)), round(sum(p[1] for p in warm) / len(warm))]}
    save(lamp, 'desk/lamp.png')
    clock = raw('desk/clock.png')
    clock = clock.crop(clock.getbbox())
    px = clock.load()
    scr = [(x, y) for y in range(clock.height) for x in range(clock.width)
           if px[x, y][3] > 0 and px[x, y][1] >= px[x, y][0] + 8 and px[x, y][1] > px[x, y][2] + 8]
    xs, ys = [p[0] for p in scr], [p[1] for p in scr]
    meta['clock'] = {'screen': [min(xs), min(ys), max(xs) - min(xs) + 1, max(ys) - min(ys) + 1]}
    save(clock, 'desk/clock.png')
    for n, w, h in (('pencil_cup', None, 110), ('magnifier', 100, None), ('cork_board', 250, None)):
        im = raw(f'desk/{n}.png')
        im = im.crop(im.getbbox())
        if h:
            im = im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
        else:
            im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        save(im, f'desk/{n}.png')
    for n in ('lamp', 'clock', 'pencil_cup', 'magnifier', 'cork_board'):
        im = Image.open(os.path.join(OUT, f'desk/{n}.png'))
        meta.setdefault(n, {})['size'] = [im.width, im.height]
    with open(os.path.join(OUT, 'desk.json'), 'w') as f:
        json.dump(meta, f, indent=1)
        f.write('\n')


def main():
    prepare_ants()
    prepare_brood_props()
    prepare_desk()
    save(raw('ant_base.png'), 'ant_base.png')
    save(raw('seed.png'), 'seed.png')
    save(raw('grass_tuft.png'), 'grass_tuft.png')

    # UI kit on the 2 CSS px grid: the panel is drawn at 2x in CSS (styles.css border-image),
    # buttons at 54 px tall from 27 px art, icons about 1:1.
    panel = raw('ui/stats_panel.png')
    save(resample(panel, 1 / 8), 'ui/stats_panel.png')
    for b in ('rewind_button', 'play_button', 'pause_button', 'fast_forward_button', 'zoom_in_button', 'zoom_out_button'):
        im = harden(raw(f'ui/{b}.png'))
        save(resample(im, 27 / im.height), f'ui/{b}.png')
    for ic in ('brood_icon', 'seed_icon', 'clock_icon', 'depth_icon'):
        im = harden(raw(f'ui/{ic}.png'))
        save(resample(im, 24 / im.height), f'ui/{ic}.png')

    disc = blank_disc()
    ant = raw('ant_base.png')
    ant = ant.crop(ant.getbbox())
    ant = ant.resize((ant.width * 3, ant.height * 3), Image.NEAREST)
    # A pale halo so the dark red ant reads against the brown disc at 22 px.
    from PIL import ImageFilter
    halo_mask = ant.split()[3].point(lambda a: 255 if a > 0 else 0).filter(ImageFilter.MaxFilter(13))
    halo = Image.new('RGBA', ant.size, (240, 221, 190, 255))
    halo.putalpha(halo_mask)
    halo.alpha_composite(ant)
    ant = halo
    icon = disc.copy()
    icon.alpha_composite(ant, ((icon.width - ant.width) // 2, (icon.height - ant.height) // 2 + 6))
    save(resample(icon, 24 / icon.height), 'ui/ant_icon.png')

    # Last: the whole set onto one palette, with selective outlines on world sprites.
    sprites = []
    for d, _, fs in os.walk(OUT):
        for f in fs:
            rel = os.path.relpath(os.path.join(d, f), OUT).replace(os.sep, '/')
            if f.endswith('.png') and not rel.startswith('textures/') and rel not in ('desk/wood.png', 'desk/wall.png'):
                sprites.append(rel)
    sprites.sort()
    if '--palette' in sys.argv or not os.path.exists(PALETTE_FILE):
        build_palette([os.path.join(OUT, r) for r in sprites])
    pal = load_palette()
    for rel in sprites:
        unify(os.path.join(OUT, rel), pal, outline=not rel.startswith(('ui/', 'desk/')))
    print(f'unified {len(sprites)} sprites to {len(pal)} colours')


if __name__ == '__main__':
    sys.exit(main())
