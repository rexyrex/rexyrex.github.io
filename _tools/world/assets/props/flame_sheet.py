# The film of the camp fire: 96 moments of flame.py's gas seen from the side, twelve to a row, each on 128 x 176 pixels
# (1.5 x 2.06 metres), and the end of them blended into the beginning. Grey is how much glowing soot a line of sight
# goes through: 1 - exp(-k thickness).
#   python3 -I flame_sheet.py <scratch folder> <out folder>
import sys

import numpy as np
from PIL import Image

bake, out = sys.argv[1:3]
CW, CH, COLS, ROWS, FADE, K = 128, 176, 12, 8, 14, 0.062
F = np.load(bake + '/flame.npz')['F'].astype(np.float32)
L = COLS * ROWS

# Soot glows in a thin skin between the fuel and the air. How much of that skin a line crosses is the integral of a bell
# over how far the fuel has burnt, taken exactly from one cell to the next: a skin thinner than a cell counts too.
g = np.linspace(-0.2, 1.2, 1401)
bell = np.where(g < 0.02, 0, np.exp(-((g - 0.34) / 0.2) ** 2) + 0.04 * (g > 0.3) * np.clip((g - 0.3) / 0.3, 0, 1))
total = np.concatenate([[0], np.cumsum((bell[1:] + bell[:-1]) / 2) * (g[1] - g[0])])


def crossing(a):
    p, q = a[:, :-1], a[:, 1:]
    d = q - p
    flat = np.abs(d) < 1e-3
    return np.where(flat, np.interp((p + q) / 2, g, bell), (np.interp(q, g, total) - np.interp(p, g, total)) / np.where(flat, 1, d))


def finer(a):
    for ax in (0, 2):
        n = a.shape[ax]
        p = (np.arange(n * 2) + 0.5) / 2 - 0.5
        i = np.clip(np.floor(p).astype(int), 0, n - 2)
        sh = [1, 1, 1]
        sh[ax] = -1
        f = np.clip(p - i, 0, 1).reshape(sh)
        a = np.take(a, i, ax) * (1 - f) + np.take(a, i + 1, ax) * f
    return a


def soft(a, k):                      # three passes of a box: near enough a bell
    for ax in (1, 2):
        for _ in range(3):
            c, n = np.cumsum(np.pad(a, [(0, 0)] + [(k + 1, k) if q == ax else (0, 0) for q in (1, 2)]), ax), a.shape[ax]
            a = (np.take(c, np.arange(2 * k + 1, n + 2 * k + 1), ax) - np.take(c, np.arange(0, n), ax)) / (2 * k + 1)
    return a


seen = np.stack([(crossing(finer(F[i])).sum(1) * (96 / F.shape[1])).T[::-1] for i in range(L + FADE)])[:, 48:312, 17:209]
s = seen[:L].copy()
for i in range(FADE):
    s[i] = s[i] * i / FADE + seen[L + i] * (1 - i / FADE)
# (the folds are drawn out: where more of the skin lies in line than round about it is brighter still)
s *= np.clip(s / (soft(s, 5) + 0.4), 0.15, 2.4) ** 1.15
v = 1 - np.exp(-s * K)
rim = np.minimum(1, np.minimum(np.arange(CW), np.arange(CW)[::-1]) / 5)[None, :] * np.minimum(1, np.arange(CH) / 6)[:, None]
sheet = np.zeros((CH * ROWS, CW * COLS), np.float32)
for i in range(L):
    y, x = divmod(i, COLS)
    sheet[y * CH:(y + 1) * CH, x * CW:(x + 1) * CW] = np.clip(np.asarray(Image.fromarray(v[i]).resize((CW, CH), Image.LANCZOS)), 0, 1) * rim
im = Image.fromarray((sheet * 255 + 0.5).astype(np.uint8))
im.save(out + '/flame-2.webp', quality=72, method=6)
im.resize((im.width // 2, im.height // 2), Image.LANCZOS).save(out + '/flame-1.webp', quality=74, method=6)
