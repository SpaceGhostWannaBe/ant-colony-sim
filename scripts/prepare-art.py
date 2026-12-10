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
                  'queen': ('ants/harvester_queen.png', 1), 'male': ('ants/harvester_male.png', 1)},
    'winter': {'minor': ('ants/winter_minor_walk.png', 8), 'fat': ('ants/winter_replete.png', 1),
               'queen': ('ants/winter_queen.png', 1), 'male': ('ants/winter_male.png', 1)},
    'fire': {'minor': ('ants/fire_minor_walk.png', 8), 'major': ('ants/fire_major_walk.png', 8),
             'queen': ('ants/fire_queen.png', 1), 'male': ('ants/fire_male.png', 1)},
    'leafcutter': {'minor': ('ants/leafcutter_minor_walk.png', 8), 'major': ('ants/leafcutter_major_walk.png', 8),
                   'queen': ('ants/leafcutter_queen.png', 1), 'male': ('ants/leafcutter_male.png', 1)},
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
                if px[f * w + x, y][3] > 0:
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
    for sp, castes in ANTS.items():
        for caste, (src, frames) in castes.items():
            if not os.path.exists(os.path.join(RAW, src)):
                print(f'missing {src}, {sp} {caste} stays procedural')
                continue
            im = raw(src)
            if frames == 1 and im.width > 160:
                # Some stills came back at 2x their pixel grid; halve them to keep the build small.
                im = im.resize((im.width // 2, im.height // 2), Image.NEAREST)
            w = im.width // frames
            clean = Image.new('RGBA', (w * frames, im.height))
            for i in range(frames):
                clean.paste(despeckle(im.crop((i * w, 0, (i + 1) * w, im.height))), (i * w, 0))
            if sp == 'winter':
                # SpriteCook drew Prenolepis a little too red; real ones are glossy mid-brown [FCW].
                a = clean.split()[3]
                clean = ImageEnhance.Color(clean.convert('RGB')).enhance(0.7).convert('RGBA')
                clean.putalpha(a)
            name = 'ant_walk.png' if src == 'ant_walk.png' else f'ants/{sp}_{caste}.png'
            save(clean, name)
            m = body_metrics(clean, frames)
            m['file'] = name
            meta.setdefault(sp, {})[caste] = m
    with open(os.path.join(OUT, 'ants.json'), 'w') as f:
        json.dump(meta, f, indent=1)
        f.write('\n')


def prepare_brood_props():
    egg = raw('brood/egg.png')
    egg = egg.crop(egg.getbbox())
    # Ant eggs are oval, about 1.4 times as long as wide.
    save(egg.resize((round(egg.height * 1.4), egg.height), Image.NEAREST), 'brood/egg.png')
    for n in ('larva', 'pupa', 'cocoon'):
        im = raw(f'brood/{n}.png')
        save(im.crop(im.getbbox()), f'brood/{n}.png')
    for n in ('leaf', 'pebble', 'sugar_drop', 'cricket'):
        im = raw(f'props/{n}.png')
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

    panel = raw('ui/stats_panel.png')
    save(panel.resize((panel.width // 2, panel.height // 2), Image.LANCZOS), 'ui/stats_panel.png')
    for b in ('rewind_button', 'play_button', 'pause_button', 'fast_forward_button', 'zoom_in_button', 'zoom_out_button'):
        save(fit_height(raw(f'ui/{b}.png'), 96), f'ui/{b}.png')
    for ic in ('brood_icon', 'seed_icon', 'clock_icon', 'depth_icon'):
        save(raw(f'ui/{ic}.png').resize((48, 48), Image.LANCZOS), f'ui/{ic}.png')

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
    save(icon.resize((48, 48), Image.LANCZOS), 'ui/ant_icon.png')


if __name__ == '__main__':
    sys.exit(main())
