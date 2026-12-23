# Puts what models.py and tiles.py left behind into the files the page loads, in two sizes (2: ultra and high,
# 1: medium):
#   scans-N.webp    colour of the sea rock, the sawn face and the log, one under the other
#   scans-N-n.webp  the same squares as grey pictures: the rock's normal x | y | z, the face's slope u | v, the log's x | y | z
#   scans-N.bin     the meshes: a line of JSON padded to 4 bytes (its length first), then for each mesh its corners
#                   as 16 bit fractions of its box (x, y, z, u, v) and its triangles
#   python3 -I pack.py <ph folder> <bake folder> <out folder>
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ph, bake, out = (Path(p) for p in sys.argv[1:4])
S = 1024
img = lambda a: Image.fromarray(np.clip(np.round(a * 255), 0, 255).astype(np.uint8))


def colour(name, k):
    d = ph / name / 'textures'
    c = np.asarray(Image.open(d / f'{name}_diff_2k.jpg').convert('RGB'), np.float32) / 255
    ao = np.asarray(Image.open(d / f'{name}_arm_2k.jpg').convert('RGB'), np.float32)[..., :1] / 255
    return img(c * (1 - k + k * ao))


def planes(name):
    a = np.load(bake / f'{name}_n.npy')                      # Blender's x, y, z; the island's are x, z, -y
    return [img(p) for p in (a[..., 0], a[..., 2], 1 - a[..., 1])]


st = np.load(bake / 'stump.npz')
rows = [(colour('coast_rocks_05', .5), planes('rock'), 1), (img(st['c']), [img(st['u'] * .5 + .5), img(st['v'] * .5 + .5)], 1), (colour('dead_tree_trunk', .4), planes('log'), .5)]
H = int(sum(r[2] for r in rows) * S)
C, D = Image.new('RGB', (S, H)), Image.new('L', (S * 3, H), 128)
y = 0
for c, ps, k in rows:
    n = int(S * k); C.paste(c.resize((n, n), Image.LANCZOS), (0, y))
    for i, p in enumerate(ps):
        D.paste(p.resize((n, n), Image.LANCZOS), (i * n, y))
    y += n
for lod, scale, qc, qn in ((2, 1, 72, 58), (1, .5, 68, 56)):
    C.resize((int(S * scale), int(H * scale)), Image.LANCZOS).save(out / f'scans-{lod}.webp', quality=qc, method=6)
    D.resize((int(S * 3 * scale), int(H * scale)), Image.LANCZOS).save(out / f'scans-{lod}-n.webp', quality=qn, method=6)
    head, body = [], b''
    for name in ('rock', 'log'):
        m = np.load(bake / f'{name}-{lod}.npz'); p, uv, ix = m['p'], m['uv'], m['ix']
        lo, hi = p.min(0), p.max(0); q = np.concatenate([(p - lo) / (hi - lo), np.clip(uv, 0, 1)], 1)
        v = np.round(q * 65535).astype('<u2'); t = ix.astype('<u2'); assert len(v) < 65536
        head.append({'name': name, 'lo': [round(float(x), 5) for x in lo], 'hi': [round(float(x), 5) for x in hi], 'verts': len(v), 'index': int(t.size), 'at': len(body)})
        body += v.tobytes() + t.tobytes()
    j = json.dumps(head).encode(); j += b' ' * (-len(j) % 4)
    (out / f'scans-{lod}.bin').write_bytes(struct.pack('<I', len(j)) + j + body)
for f in sorted(out.glob('*')):
    print(f'{f.name:22s}{f.stat().st_size / 1024:7.0f} KB')
for lod, t in ((2, '768'), (1, '384')):
    print('tier', lod, round(sum(f.stat().st_size for f in list(out.glob(f'scans-{lod}*')) + list(out.glob(f'tiles-{t}*'))) / 1024), 'KB')
