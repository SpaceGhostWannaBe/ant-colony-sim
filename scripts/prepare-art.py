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

from PIL import Image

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


def main():
    walk = raw('ant_walk.png')
    frames = walk.width // walk.height
    clean = Image.new('RGBA', walk.size)
    for i in range(frames):
        f = walk.crop((i * walk.height, 0, (i + 1) * walk.height, walk.height))
        clean.paste(despeckle(f), (i * walk.height, 0))
    save(clean, 'ant_walk.png')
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
