# The surfaces the props are made of, as squares that repeat: each has its colour and, as three grey pictures, its
# slope along u, its slope along v and its height. Slopes are kept as grey pictures and not as a normal map
# because WebP halves the resolution of colour differences, which is exactly where a normal map keeps its detail.
#
#   python3 -I tiles.py <ph folder> <folder with moss.py's pictures> <out folder>
#
# writes tiles-768.webp (colour, one square under the other), tiles-768-n.webp (slope u | slope v | height) and the
# same at 384. The sawn face of the felled tree is drawn here too and left for pack.py. Needs numpy and Pillow (with WebP).
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ph, moss, out = (Path(p) for p in sys.argv[1:4])
out.mkdir(parents=True, exist_ok=True)
N = 768
Image.MAX_IMAGE_PIXELS = None


def read(p, mode='RGB'):
    return Image.open(p).convert(mode)


def arr(im):
    return np.asarray(im, np.float32) / 255


def img(a):
    return Image.fromarray(np.clip(np.round(a * 255), 0, 255).astype(np.uint8))


def blur(a, s):
    """A Gaussian that wraps round the edges (s in pixels)."""
    if a.ndim == 3:
        return np.stack([blur(a[..., i], s) for i in range(a.shape[2])], -1)
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * s) ** 2 * (fx * fx + fy * fy)), a.shape).astype(np.float32)


def noise(n, scale, seed, power=1.6, aspect=1.0):
    """Tileable noise: everything coarser than `scale` cycles a tile is left out, finer falls off with `power`."""
    r = np.random.default_rng(seed)
    fy, fx = np.fft.fftfreq(n)[:, None] * n * aspect, np.fft.rfftfreq(n)[None] * n
    f = np.hypot(fx, fy); f[0, 0] = 1
    a = np.where(f < scale, (f / scale) ** 2, (f / scale) ** -power) * (f < n * 0.35)
    a[0, 0] = 0
    w = np.fft.irfft2(np.fft.rfft2(r.standard_normal((n, n))) * a, (n, n))
    return (w / w.std()).astype(np.float32)


def slopes(h, k):
    """d/du and d/dv of a wrapped height, as the x and y of a unit normal."""
    du, dv = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k, (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    l = np.sqrt(du * du + dv * dv + 1)
    return -du / l, -dv / l


def seamless(a, edge=0.18):
    """Each border is cross-faded with the picture moved by half its size."""
    for ax in (1, 0):
        n = a.shape[ax]; d = np.minimum(np.arange(n), n - 1 - np.arange(n)) / (n * edge)
        t = np.clip(d, 0, 1); t = t * t * (3 - 2 * t)
        t = t.reshape((1, n) + (1,) * (a.ndim - 2) if ax else (n, 1) + (1,) * (a.ndim - 2))
        a = a * t + np.roll(a, n // 2, ax) * (1 - t)
    return a


def norm01(h, lo=1, hi=99):
    a, b = np.percentile(h, [lo, hi]); return np.clip((h - a) / (b - a), 0, 1)


def even(c, k, s=0.16):
    """Takes out a share `k` of the slow drift in tone that gives a repeat away."""
    slow = blur(c, c.shape[0] * s); return np.clip(c - k * (slow - slow.mean((0, 1))), 0, 1)


def scan(name, drift=0.5):
    d = ph / name; box = (0, 0, 2048, 2048)
    get = lambda f, m: arr(read(d / f, m).crop(box).resize((N, N), Image.LANCZOS))
    n = arr(read(d / 'nor_gl.jpg').crop(box)) * 2 - 1
    # (pictures are stored from the top down, so the slope along v is the green channel turned over)
    nu, nv = (arr(img(x * .5 + .5).resize((N, N), Image.LANCZOS)) * 2 - 1 for x in (n[..., 0], -n[..., 1]))
    return even(get('Diffuse.jpg', 'RGB') * (0.55 + 0.45 * get('AO.jpg', 'L'))[..., None], drift), nu, nv, norm01(get('Displacement.jpg', 'L'))


def wood():
    # the bare flank of a fallen trunk, its grain running up the picture
    box = (270, 880, 810, 1900); d = ph / 'dead_tree_trunk/textures'
    c = seamless(arr(read(d / 'dead_tree_trunk_diff_2k.jpg').crop(box).resize((N, N), Image.LANCZOS)))
    n = seamless(arr(read(d / 'dead_tree_trunk_nor_gl_2k.jpg').crop(box).resize((N, N), Image.LANCZOS)) * 2 - 1)
    ao = seamless(arr(read(d / 'dead_tree_trunk_arm_2k.jpg').crop(box).resize((N, N), Image.LANCZOS)))[..., 0]
    n -= blur(n, 30)                                        # (the trunk is round: its own curve is taken out)
    nu, nv = n[..., 0] * 1.3, -n[..., 1] * 1.3
    return even(c, 0.8), nu, nv, norm01(ao * 0.5 + blur(c.mean(-1), 1.0))


def moss_tile():
    c = arr(read(moss / 'moss_colour.png').resize((N, N), Image.LANCZOS))
    h = arr(read(moss / 'moss_height.png', 'L').resize((N, N), Image.LANCZOS)); s = arr(read(moss / 'moss_slope.png').resize((N, N), Image.LANCZOS)) * 2 - 1
    # the cushions give the shape, the sprigs only roughen it: their cards stand upright and would shade as cliffs
    a, b = slopes(blur(h, 2.2), 22); s = s - blur(s, 6)
    return c, np.clip(a + 0.22 * s[..., 0], -.95, .95), np.clip(b - 0.22 * s[..., 1], -.95, .95), norm01(h)


def crust():
    # The skin on a lava lake: folded into ropes where it was pushed together, stretched smooth and torn elsewhere
    y, x = np.mgrid[0:N, 0:N].astype(np.float32) / N
    w1, w2 = noise(N, 2.2, 1, 2.6), noise(N, 2.2, 2, 2.6)
    ang = 0.9 * noise(N, 1.6, 3, 3)
    ph1 = 2 * np.pi * 22 * y + 7.0 * w1 + 0.5 * noise(N, 7, 7, 2.6)
    ph2 = 2 * np.pi * (14 * x + 11 * y) + 7.5 * w2 + 0.5 * noise(N, 9, 8, 2.6)
    rope = lambda p: np.abs(np.sin(p / 2)) ** 0.6
    k = norm01(ang, 20, 80); where = norm01(noise(N, 2.0, 5, 2.4), 30, 75)
    ropes = (rope(ph1) * k + rope(ph2) * (1 - k)) * (0.12 + 0.88 * where)
    fine = noise(N, 14, 11, 1.9); blister = np.clip(noise(N, 22, 12, 3.4) - 1.2, 0, 1.5)
    # tears: thin lines where a slow noise changes sign
    t1, t2 = noise(N, 3.4, 21, 2.0), noise(N, 6.0, 22, 1.9)
    g = lambda t: np.hypot(np.roll(t, -1, 1) - np.roll(t, 1, 1), np.roll(t, -1, 0) - np.roll(t, 1, 0)) / 2 + 1e-4
    tear = np.exp(-(np.abs(t1) / g(t1) / 2.2) ** 2) * (where < 0.55) + 0.6 * np.exp(-(np.abs(t2) / g(t2) / 1.5) ** 2) * (w1 > 0.4)
    tear = np.clip(blur(tear.astype(np.float32), 0.7), 0, 1)
    h = 0.5 * blur(ropes.astype(np.float32), 1.0) + 0.022 * fine + 0.10 * blister + 0.10 * noise(N, 4, 13, 2.6) - 0.30 * tear
    a, b = slopes(h.astype(np.float32), 11)
    tone = norm01(0.5 * h + 0.10 * noise(N, 3, 31, 2) + 0.06 * fine)
    # colour: the tone of the skin (red), and where it is torn (green)
    return np.stack([tone, tear, norm01(where)], -1), a, b, norm01(h)


def stump():
    # The sawn face: pith off the middle, rings that bulge round old knots and narrow toward the bark, a band of
    # paler sapwood, checks opened along the rays as it dried, and the saw's tooth marks swept across all of it
    S = 1024; y, x = np.mgrid[0:S, 0:S].astype(np.float32) / S * 2 - 1
    px, py = x - 0.07, y + 0.05; r0 = np.hypot(px, py); a = np.arctan2(py, px)
    wob = 0.025 * np.sin(2 * a + 1) + 0.018 * np.sin(3 * a + 2.2) + 0.011 * np.sin(5 * a) + 0.006 * np.sin(9 * a + 1) + 0.004 * np.sin(17 * a)
    r = r0 * (1 + wob * np.clip(r0 * 1.4, 0, 1)) + 0.0016 * noise(S, 9, 41, 2)
    # (each year its own width)
    rng = np.random.default_rng(9); widths = np.clip(rng.lognormal(0, 0.38, 170) * np.linspace(1.5, 0.62, 170), 0.25, 3); edges = np.concatenate([[0], np.cumsum(widths)]); edges *= 1.12 / edges[-1]
    yr = np.interp(r, edges, np.arange(len(edges))); f = yr - np.floor(yr); i = np.floor(yr).astype(int) % 170
    late = np.clip((f - 0.45) / 0.45, 0, 1) ** 2 * (f < 0.985)                         # pale spring wood darkening to a hard line of late wood
    tone = rng.uniform(0.82, 1.08, 170)[i]
    heart = 1 / (1 + np.exp((r - 0.74 + 0.03 * np.sin(4 * a + 1)) * 60))
    spring = np.array([0.66, 0.50, 0.33]) * (1 - heart[..., None]) + np.array([0.52, 0.345, 0.205]) * heart[..., None]
    dark = np.array([0.40, 0.27, 0.16]) * (1 - heart[..., None]) + np.array([0.27, 0.155, 0.085]) * heart[..., None]
    c = spring * (1 - 0.72 * late[..., None]) + dark * 0.72 * late[..., None]
    # rays: hair-fine pale lines from the middle out
    ray = noise(S, 60, 43, 1.0); u = np.clip(((a / (2 * np.pi)) % 1) * S, 0, S - 1).astype(int)
    rays = ray[(r0 * 40).astype(int) % S, u]; c *= (tone * (1 + 0.035 * rays))[..., None]
    h = 0.05 * late + 0.01 * rays
    # checks: wedges that open toward the bark, each on its own bearing, running a little crooked
    crack = np.zeros((S, S), np.float32)
    for k in range(34):
        big = k < 7; a0 = rng.uniform(-np.pi, np.pi); r1 = rng.uniform(0.02, 0.35) if big else rng.uniform(0.35, 0.9); r2 = 1.2 if big else min(1.2, r1 + rng.uniform(0.12, 0.5)); wd = rng.uniform(0.006, 0.013) if big else rng.uniform(0.0015, 0.004)
        jag = np.interp(r0, np.linspace(0, 1.3, 26), np.cumsum(rng.normal(0, 0.016, 26))) + np.interp(r0, np.linspace(0, 1.3, 160), blur(np.cumsum(rng.normal(0, 0.006, 160))[None].astype(np.float32), 0.8)[0])
        d = np.abs(((a - a0 - jag + np.pi) % (2 * np.pi)) - np.pi) * r0
        t = np.clip((r0 - r1) / max(r2 - r1, 1e-3), 0, 1); w = wd * (t ** 0.6 if big else np.clip(np.sin(np.pi * t), 0, 1) ** 0.5) + 1e-5
        crack = np.maximum(crack, np.clip(1.3 - d / w, 0, 1) * (t > 0) * (t < 1))
    # the saw: long shallow arcs, finer ones between them, and a step where the two cuts met
    ax, ay = x * 0.92 + y * 0.39, y * 0.92 - x * 0.39; arc = ay + 0.09 * ax * ax
    saw = 0.5 * np.sin(arc * 150 + 2 * noise(S, 3, 45, 2)) + 0.35 * np.sin(arc * 410 + noise(S, 4, 46, 2)) + 0.5 * noise(S, 30, 47, 1.4, 0.16)
    step = 1 / (1 + np.exp(np.clip(-(ay - 0.31 + 0.05 * ax + 0.008 * noise(S, 8, 48, 2)) * 420, -50, 50)))
    tornline = np.exp(-((ay - 0.31 + 0.05 * ax) / 0.012) ** 2) * np.clip(noise(S, 12, 49, 1.5), 0, 2)
    # weather: greyed, stained dark from the rim in and round the checks, green where water stands
    stain = norm01(noise(S, 3, 51, 1.8), 25, 95); rim = np.clip((r0 - 0.80) / 0.2, 0, 1) ** 2
    grey = (c @ np.array([0.3, 0.55, 0.15]))[..., None] * np.array([1.02, 0.98, 0.9]); k = (0.30 + 0.42 * stain)[..., None]
    c = c * (1 - k) + grey * k
    c *= (1 - 0.42 * rim * (0.5 + stain))[..., None]; near = blur(crack, 7); c *= (1 - 0.55 * np.clip(near * 2.2, 0, 1))[..., None]
    c *= (1 + 0.055 * saw)[..., None]; c = c * (1 - 0.94 * crack[..., None])
    g = np.clip(norm01(noise(S, 4, 52, 1.7), 55, 97) * (0.25 + rim) + 0.5 * rim * stain, 0, 1)[..., None] * 0.42
    c = c * (1 - g) + np.array([0.155, 0.17, 0.06]) * g
    h = h + 0.035 * saw + 0.22 * step + 0.1 * tornline - 1.1 * crack
    return np.clip(c, 0, 1), blur(h.astype(np.float32), 0.6)


layers = [scan('tex_mossy_rock', 0.25), scan('tex_rock_face_03', 0.6), scan('tex_bark_brown_02', 0.7), wood(), moss_tile(), scan('tex_rocky_trail', 0.6), crust()]
colour = np.concatenate([l[0] for l in layers], 0)
planes = np.concatenate([np.concatenate([l[1] * .5 + .5, l[2] * .5 + .5, l[3]], 1) for l in layers], 0)
C, D = img(colour), img(planes)
for size, qc, qn in ((768, 72, 62), (384, 66, 44)):
    s = size / N
    C.resize((size, round(C.height * s)), Image.LANCZOS).save(out / f'tiles-{size}.webp', quality=qc, method=6)
    D.resize((size * 3, round(D.height * s)), Image.LANCZOS).save(out / f'tiles-{size}-n.webp', quality=qn, method=6)
sc, sh = stump(); hu, hv = slopes(sh, 3.4)
np.savez(moss / 'stump.npz', c=sc, u=hu, v=hv)                                       # (goes into the sheet pack.py makes)
for f in sorted(out.glob('tiles-*.webp')):
    print(f'{f.name:22s}{f.stat().st_size / 1024:7.0f} KB  {Image.open(f).size}')
# (what each surface looks like on average, for the notes in kit.js)
print([[round(float(v), 3) for v in np.where(l[0] <= .04045, l[0] / 12.92, ((l[0] + .055) / 1.055) ** 2.4).mean((0, 1))] for l in layers])
