#!/usr/bin/env python3
"""Turns scanned ground (CC0, polyhaven.com, 2k: Diffuse, nor_gl, Rough, AO, Displacement of each)
into what the island's ground shader reads, in /assets/island/ground/:

  color-1024.webp / color-512.webp   the materials' colour, one square above the other
  data-1024.webp  / data-512.webp    beside each other, in grey: normal x, normal y (full size), then a
                                     narrow column of height, roughness and occlusion at half size

    python3 -I _tools/world/assets/ground.py <folder holding tex_<name>/…> [layer …]

Every colour is brought to the average written in LAYERS (linear reflectance, what such ground
really reflects), so the shader can use the scan as it is; slow drifts of brightness across a square
are taken out, because they are what makes a repeat show. Greys go in as brightness only: a picture
format keeps that sharp and throws half of the rest away.

Needs Pillow and numpy.
"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image

SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else None
OUT = Path(__file__).resolve().parents[3] / 'assets' / 'island' / 'ground'
# keep in step with LAYER in src/ground.js
#   name         source                 average reflectance      flatten  saturation
LAYERS = [
    ('litter',   'forest_leaves_03',    (0.085, 0.063, 0.038),   0.5,     0.9),
    ('soil',     'burned_ground_01',    (0.100, 0.076, 0.049),   0.9,     0.9),
    ('grass',    'forrest_ground_01',   (0.105, 0.098, 0.048),   0.6,     0.85),
    ('gravel',   'rocky_trail',         (0.205, 0.175, 0.140),   0.7,     1.0),
    ('sand',     'coast_sand_01',       (0.390, 0.325, 0.237),   0.95,    0.9),
    ('mud',      'coast_sand_04',       (0.110, 0.092, 0.066),   0.75,    0.8),
    ('pebbles',  'ganges_river_pebbles', (0.170, 0.160, 0.145),  0.6,     0.9),
    ('rock',     'rock_face_03',        (0.195, 0.168, 0.140),   0.6,     0.75),
    ('strata',   'cliff_side',          (0.290, 0.205, 0.132),   0.35,    0.72),
    ('basalt',   'dry_riverbed_rock',   (0.078, 0.071, 0.067),   0.6,     0.55),
]


LUMA = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)


def lin(v): return np.where(v <= 0.04045, v / 12.92, ((v + 0.055) / 1.055) ** 2.4)
def srgb(v): v = np.clip(v, 0, 1); return np.where(v <= 0.0031308, v * 12.92, 1.055 * v ** (1 / 2.4) - 0.055)


def slow(a, radius):
    """A wide blur that runs over the edges, as the square will when it is laid."""
    n = a.shape[0]; f = np.fft.fftfreq(n)[:, None] ** 2 + np.fft.rfftfreq(n)[None, :] ** 2
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * radius) ** 2 * f), s=a.shape)


def load(folder, name, mode='RGB'):
    im = Image.open(folder / f'{name}.jpg')
    if im.mode in ('I;16', 'I'): im = im.point(lambda v: v / 256).convert('L')
    return np.asarray(im.convert(mode), dtype=np.float32) / 255


def fit(a, n):
    k = a.shape[0] // n
    return a.reshape(n, k, n, k, -1).mean((1, 3)).squeeze()


def layer(spec):
    name, src, target, flat, sat = spec
    d = SRC / f'tex_{src}'
    c = lin(load(d, 'Diffuse')); lum = c @ LUMA
    drift = slow(np.log(lum + 0.01), lum.shape[0] / 9); drift -= drift.mean()
    c = c * np.exp(-flat * drift)[..., None]
    lum = (c @ LUMA)[..., None]
    c = lum + (c - lum) * sat
    if name == 'soil':
        # a wood after a fire: loose crumbs of earth with fallen needles and small stones on them. What is charred
        # is turned to brown earth, as light as it is dark there; the needles and the stones keep their own colour
        y = np.maximum(c @ LUMA, 1e-4)[..., None]; y = y / y.mean()
        straw = np.clip((y - 1.5) / 1.6, 0, 1)
        earth = y ** 0.85 * np.array([1.3, 0.97, 0.62]) * 0.06
        c = earth * (1 - straw) + np.minimum(c / c.mean() * 0.06, 0.32) * np.array([1.0, 0.95, 0.8]) * straw
        return finish(c, target, d, tilt=1.35)
    if name == 'sand':
        # Coarse beach earth, made what the wind and the tide leave of it: fine and even, with a scrap of shell here
        # and there. Its stains are taken out, its dark crumbs are few, and it lies in the soft hollows that feet
        # and wind leave in dry sand.
        y = np.maximum(c @ LUMA, 1e-4); y = y / np.exp(slow(np.log(y), y.shape[0] / 40))
        rnd = np.random.default_rng(5); n = y.shape[0]
        y = np.clip(y, 0.72, 1.9) ** 0.5 * (1 + 0.05 * rnd.standard_normal((n, n)))
        hue = c / np.maximum(c @ LUMA, 1e-4)[..., None]; hue = hue.mean((0, 1)) * 0.85 + hue * 0.15
        return finish(y[..., None] * hue, target, d, tilt=0.42, bed=hollows(n, 3.0, rnd))
    return finish(c, target, d)


def hollows(n, metres, rnd):
    """Trodden dry sand, in metres of height: hollows pressed over each other, all their edges fallen in.

    No two alike, and not everywhere: a few as long as a stride, many no longer than a hand, all shallow, crowded
    here and missing there. Alike and evenly strewn they are an egg box."""
    x = np.arange(n) / n * metres; X, Z = np.meshgrid(x, x); H = np.zeros((n, n))
    spots = rnd.random((5, 2)) * metres
    for _ in range(190):
        cx, cz = spots[rnd.integers(5)] + rnd.standard_normal(2) * 0.42 if rnd.random() < 0.6 else rnd.random(2) * metres
        a, long = rnd.random() * np.pi, 0.045 + 0.25 * rnd.random() ** 2.6
        deep, slim = (0.02 + 0.06 * rnd.random()) * long ** 0.75, 0.38 + 0.6 * rnd.random()
        dx = (X - cx + metres / 2) % metres - metres / 2; dz = (Z - cz + metres / 2) % metres - metres / 2
        u, v = dx * np.cos(a) + dz * np.sin(a), dz * np.cos(a) - dx * np.sin(a)
        q = (u / long) ** 2 + (v / (long * slim)) ** 2; w = np.exp(-q)
        # (pressed in, what lay there smoothed away; what was pushed out stands round it)
        H = H * (1 - 0.7 * w) - deep * w * (1 - 0.55 * q)
    f = np.hypot(np.fft.fftfreq(n)[:, None], np.fft.rfftfreq(n)[None, :]) * n / metres      # waves to a metre
    spec = np.fft.rfft2(rnd.standard_normal((n, n))) * np.where(f > 0, 1 / np.maximum(f, 0.3) ** 1.7, 0) * np.exp(-(f / 26) ** 2)
    rough = np.fft.irfft2(spec, s=(n, n)); H += rough / rough.std() * 0.005
    return H, metres


def finish(c, target, d, tilt=1.0, bed=None):
    # (twice: what is clipped the first time is made up the second)
    for _ in range(2):
        k = np.array(target) / c.mean((0, 1)) if target else 0.075 / c.mean()
        c = np.clip(c * k, 0, 1)
    n = load(d, 'nor_gl') * 2 - 1
    # (a scan tilted as a whole leans every stone one way)
    n[..., 0] -= n[..., 0].mean(); n[..., 1] -= n[..., 1].mean()
    n[..., :2] *= tilt
    h = load(d, 'Displacement', 'L'); h = h - slow(h, h.shape[0] / 5) * 0.5
    if bed:
        # (the picture's x runs right and its y down; a normal's green points up)
        H, metres = bed; k = H.shape[0] / metres / 2
        n[..., 0] -= (np.roll(H, -1, 1) - np.roll(H, 1, 1)) * k * n[..., 2]; n[..., 1] += (np.roll(H, -1, 0) - np.roll(H, 1, 0)) * k * n[..., 2]
        h = (h - h.mean()) * 0.012 + H
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    lo, hi = np.percentile(h, [0.5, 99.5]); h = np.clip((h - lo) / (hi - lo), 0, 1)
    r = load(d, 'Rough', 'L')
    # (ash shines; the earth it is turned into does not)
    if r.mean() < 0.6 and tilt > 1: r = 0.62 + 0.45 * r
    return c, n, h, np.clip(r, 0, 1), load(d, 'AO', 'L')


def main():
    if not SRC or not SRC.is_dir(): sys.exit(__doc__)
    OUT.mkdir(parents=True, exist_ok=True)
    got = []
    for spec in LAYERS:
        got.append(layer(spec)); c, n, h, r, a = got[-1]
        print(f'{spec[0]:8s} rough {r.mean():.2f}  ao {a.mean():.2f}  height {h.mean():.2f}±{h.std():.2f}  tilt {np.hypot(n[..., 0], n[..., 1]).mean():.2f}')
    for size, qc, qd in ((1024, 66, 40), (512, 64, 38)):
        half = size // 2; k = len(got)
        color = np.zeros((size * k, size, 3), np.uint8); data = np.zeros((size * k, size * 2 + half // 2 * 2, 1), np.uint8)
        for i, (c, n, h, r, a) in enumerate(got):
            y = i * size
            color[y:y + size] = np.round(srgb(fit(c, size)) * 255)
            m = fit(n, size)
            data[y:y + size, 0:size, 0] = np.round((m[..., 0] * 0.5 + 0.5) * 255)
            data[y:y + size, size:2 * size, 0] = np.round((m[..., 1] * 0.5 + 0.5) * 255)
            # the narrow column: height (half size), then roughness and occlusion (a quarter) side by side
            q = size // 4
            data[y:y + half, 2 * size:2 * size + half, 0] = np.round(fit(h, half) * 255)
            data[y + half:y + half + q, 2 * size:2 * size + q, 0] = np.round(fit(r, q) * 255)
            data[y + half:y + half + q, 2 * size + q:2 * size + half, 0] = np.round(fit(a, q) * 255)
        Image.fromarray(color).save(OUT / f'color-{size}.webp', quality=qc, method=6)
        Image.fromarray(np.repeat(data, 3, 2)).save(OUT / f'data-{size}.webp', quality=qd, method=6)
    for f in sorted(OUT.glob('*.webp')): print(f'{f.name:18s} {f.stat().st_size / 1024:7.0f} KB  {Image.open(f).size}')


if __name__ == '__main__':
    main()
