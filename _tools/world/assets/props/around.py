"""What the roadster mirrors, made from around.mjs's picture of all directions: around.webp, the land alone (its colour carried on
upward past the tree tops, so that a blurred reading of it stays green), and src/around.js, how high the land stands in each of
512 directions, from which the shader draws the line between it and the sky as sharp as the screen is.

    python3 -I around.py <around.bin> <around.webp> <around.js>"""
import base64
import sys
import numpy as np
from PIL import Image

src, out, js = sys.argv[1:4]
H, W, TOP = 1024, 2048, 1.4
a = np.fromfile(src, np.float32).reshape(H, W, 4)
rgb, cover = np.clip(a[..., :3], 0, None), np.clip(a[..., 3], 0, 1) * (a[..., :3].max(-1) > 1e-4)


def ring(x, s, axis):                               # a Gaussian; round the ring across, stopped at the edges upright
    n = int(s * 3) + 1; k = np.exp(-(np.arange(-n, n + 1) / s) ** 2 / 2); k /= k.sum()
    p = np.pad(x, [(n, n) if i == axis else (0, 0) for i in range(x.ndim)], mode='wrap' if axis == 1 else 'edge')
    return np.apply_along_axis(lambda v: np.convolve(v, k, 'valid'), axis, p)


# the land's outline: from the level upward until there is more sky than leaves (what stands clear above that, a smoke, is not land)
soft = ring(ring(cover, 5, 1), 3, 0)
level = H // 2 + 8
top = np.array([level - int(np.argmax(soft[level::-1, i] < 0.5)) for i in range(W)], float)
el = 45 - top / H * 90
el[int(W * 0.75):int(W * 0.84)] = np.minimum(el[int(W * 0.75):int(W * 0.84)], 28)   # (the volcano ends at its rim: its smoke is sky)
n = 24; k = np.exp(-(np.arange(-n, n + 1) / 7.0) ** 2 / 2); k /= k.sum()
el = np.convolve(np.pad(el, n, mode='wrap'), k, 'valid').reshape(512, -1).mean(1)
print('outline', el.min().round(1), el.max().round(1), 'degrees')
q = np.clip(np.round(el * 5), 0, 255).astype('u1')
open(js, 'w').write("// How high the land stands round the bend the roadster takes, in fifths of a degree, from east by south round to east again\n// (assets/props/around.py)\nexport const AT = [-8.17, 16.17, 192.81];\nexport const OUTLINE = '" + base64.b64encode(q.tobytes()).decode() + "';\n")

# colour: whatever is sky is filled from the land round it, from near to far
w = cover * (np.arange(H)[:, None] > top[None] - 6); c = rgb * w[..., None]; done = c.copy(); have = w.copy()
for s in (3, 9, 27, 81):
    ws = ring(ring(w, s, 1), s, 0); cs = np.stack([ring(ring(c[..., i], s, 1), s, 0) for i in range(3)], -1)
    miss = np.clip(1 - have, 0, 1); part = np.clip(ws * 4, 0, 1) * miss
    done += cs / np.maximum(ws, 1e-5)[..., None] * part[..., None]; have += part
done /= np.maximum(have, 1e-5)[..., None]
done[have < 0.02] = np.array([0.1, 0.13, 0.07])
x = np.clip(done / TOP, 0, 1); x = np.where(x <= 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)
im = Image.fromarray((x * 255 + 0.5).astype('u1')).resize((1536, 384), Image.LANCZOS)
im.save(out, quality=62, method=6)
im.save(sys.argv[4]) if len(sys.argv) > 4 else None
