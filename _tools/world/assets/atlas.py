# One atlas for every leaf on the island, and one stack of barks.
#   python3 -I atlas.py <ph-dir> <work-dir> <web-dir>
# leaves.webp   colour, carried out past every outline so the smaller mips draw no rims
# mask.webp     how much of a texel is leaf (grey: a picture's colour channels are stored at half the sharpness)
# relief.webp   four grey pictures at half size, two by two: the normal's x and y, how open the place is, how much light the leaf lets through
# bark.webp     the barks one under another; barkrelief.webp their normals' x and y and roughness side by side
# (every file again with an s for phones, at half the size)
import os, sys, json, numpy as np
from PIL import Image, ImageFilter
PH, W, OUT = sys.argv[1:4]
AW, AH, PAD = 4096, 2048, 8
jobs = json.load(open(f'{W}/jobs.json')); s2l = lambda x: np.where(x <= 0.04045, x / 12.92, ((x + 0.055) / 1.055) ** 2.4); l2s = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - 0.055)

def spread(c, w):
    """fill what is empty from what is near, coarser the further away"""
    pyr = [(c * w[..., None], w)]
    while min(pyr[-1][1].shape) > 1 and all(s % 2 == 0 for s in pyr[-1][1].shape):
        x, y = pyr[-1]; h, k = y.shape; pyr.append((x.reshape(h // 2, 2, k // 2, 2, -1).sum((1, 3)), y.reshape(h // 2, 2, k // 2, 2).sum((1, 3))))
    x, y = pyr[-1]; cur = np.where(y[..., None] > 1e-6, x / np.maximum(y, 1e-6)[..., None], x.sum((0, 1)) / max(y.sum(), 1e-6))
    for x, y in pyr[-2::-1]:
        up = cur.repeat(2, 0).repeat(2, 1); k = np.clip(y * 1.5, 0, 1)[..., None]; cur = up * (1 - k) + k * x / np.maximum(y, 1e-6)[..., None]
    return cur

tiles = {}
for n, j in jobs.items():
    d = np.load(f'{W}/shot_{n}.npz'); a = d['color'][..., 3].astype(float); k = np.maximum(a, 1e-3)[..., None]
    q = d['deep'][..., :3] / np.maximum(d['deep'][..., 3:4], 1e-3)
    tiles[n] = dict(c=l2s(np.clip(d['color'][..., :3] / k, 0, 1)), a=a, n=np.clip(d['normal'][..., :3] / np.maximum(d['normal'][..., 3:4], 1e-3), 0, 1)[..., :2], ao=np.clip(q[..., 0], 0, 1), leaf=np.clip(q[..., 1], 0, 1), z=q[..., 2], rect=j['rect'])
# leaves that lie flat in their own textures: [asset, normal map, crop in uv, size, gain]
FLAT = {'fern_02': (None, [0.06, 0.0, 0.88, 1.0], (544, 656), (0.62, 0.78, 0.7)), 'shrub_02': (None, [0.05, 0.0, 0.97, 0.88], (512, 512), (0.55, 0.78, 0.5)), 'shrub_03': (None, [0.0, 0.0, 1.0, 1.0], (384, 384), (0.42, 0.52, 0.6)),
        'nettle_plant': (None, [0.0, 0.0, 1.0, 1.0], (400, 400), (0.72, 0.8, 0.72)), 'weed_plant_02': (None, [0.0, 0.0, 1.0, 1.0], (416, 416), (0.75, 0.85, 0.75)), 'grass_medium_01': (None, [0.0, 0.0, 1.0, 1.0], (608, 608), (0.62, 0.75, 0.6)),
        'grass_medium_02': (None, [0.02, 0.0, 1.0, 1.0], (384, 512), (0.36, 0.52, 0.34)), 'pachira_aquatica_01': ('pachira_aquatica_01_leaves', [0.0, 0.0, 1.0, 1.0], (480, 480), (0.8, 0.9, 0.8))}
for n, (src, r, (w, h), gain) in FLAT.items():
    src = src or n; box = [r[0] * 2048, r[1] * 2048, r[2] * 2048, r[3] * 2048]
    g = lambda f, m='RGB': np.asarray(Image.open(f).convert(m).resize((w, h), Image.LANCZOS, box=box), float) / 255
    c = l2s(np.clip(s2l(g(f'{W}/tex_{n}.png')) * gain, 0, 1)); nr = g(f'{PH}/{n}/textures/{src}_nor_gl_2k.jpg')[..., :2]; ao = g(f'{PH}/{n}/textures/{src}_arm_2k.jpg')[..., 0]
    tiles[n] = dict(c=c, a=g(f'{W}/alpha_{n}.png', 'L'), n=nr, ao=ao, leaf=np.ones((h, w)), crop=r)

# The scans come from many places and many cameras; side by side in one meadow some looked mint, some teal, some grey.
# Every leaf is brought to about the green of the grass it stands in: how bright it is on the whole (linear), its red
# and its blue against its green, and how much of the picture's own contrast is kept. (Trees are seen against each
# other and not in the grass: they keep a green of their own, bluer for the firs, fresher for the ash.)
GREEN = {'grass_medium_01': (0.096, 0.70, 0.22, 0.85), 'grass_medium_02': (0.090, 0.70, 0.21, 0.8), 'tuft': (0.092, 0.70, 0.21, 0.9), 'treefern': (0.056, 0.66, 0.18), 'fern_02': (0.052, 0.66, 0.18, 0.85), 'cycad': (0.070, 0.69, 0.2), 'pachira_aquatica_01': (0.056, 0.64, 0.18),
         'shrub_02': (0.064, 0.70, 0.2, 0.7), 'shrub_03': (0.064, 0.72, 0.18, 0.8), 'nettle_plant': (0.060, 0.70, 0.2), 'weed_plant_02': (0.060, 0.70, 0.18),
         'palm': (0.078, 0.64, 0.2), 'ash_': (0.080, 0.58, 0.19), 'ashbough': (0.080, 0.58, 0.19), 'laurel': (0.066, 0.66, 0.2), 'spray': (0.056, 0.70, 0.28), 'firbough': (0.056, 0.70, 0.28), 'moss': (0.046, 0.80, 0.2, 0.9), 'litter': (0.078, 1.26, 0.6, 0.8)}
for n, t in tiles.items():
    g = next((v for k, v in GREEN.items() if n.startswith(k)), None)
    if g is None: continue
    c = s2l(t['c']); brown = n.startswith('litter'); k = (t['a'] > 0.6) & (brown | (t['leaf'] > 0.3)); m = c[k].mean(0); W3 = np.array([0.2126, 0.7152, 0.0722]); hue = np.array([g[1], 1, g[2]]); hue = hue / (hue @ W3); l = (c @ W3)[..., None]; q = c * (hue * (m @ W3) / m)
    keep = g[3] if len(g) > 3 else 1.0; q = q * (np.maximum(l, 1e-4) / (m @ W3)) ** (keep - 1); q *= g[0] / (q[k] @ W3).mean(); w = np.ones_like(l) if brown else np.clip(t['leaf'] * 1.6, 0, 1)[..., None]; t['c'] = l2s(np.clip(c * (1 - w) + q * w, 0, 1))

# ---- packing: tallest first, along shelves
def pack(order):
    sky = np.zeros(AW, int); place = {}
    for n in order:
        h, w = tiles[n]['a'].shape; h += 2 * PAD; w += 2 * PAD; best = None
        for x in range(0, AW - w + 1, 16):
            y = sky[x:x + w].max(); waste = (y - sky[x:x + w]).sum()
            if y + h <= AH and (best is None or (waste / h + y * 0.3, x) < best[0]): best = ((waste / h + y * 0.3, x), x, y)
        if best is None: return None, sky
        _, x, y = best; sky[x:x + w] = y + h; place[n] = (int(x + PAD), int(y + PAD), int(w - 2 * PAD), int(h - 2 * PAD))
    return place, sky
order = sorted(tiles, key=lambda n: (-tiles[n]['a'].shape[0], -tiles[n]['a'].shape[1])); rng = np.random.default_rng(1); place, sky = pack(order)
for _ in range(400):
    if place: break
    o = sorted(tiles, key=lambda n: -tiles[n]['a'].shape[0] * rng.uniform(0.6, 1.4)); place, sky = pack(o)
if not place: print('NO ROOM'); sys.exit(1)
print('atlas filled', round(sum(w * h for _, _, w, h in place.values()) / AW / AH, 2), 'highest', sky.max())
C = np.zeros((AH, AW, 3)); A = np.zeros((AH, AW)); R = np.zeros((AH, AW, 4)); meta = {}
for n, (x, y, w, h) in place.items():
    t = tiles[n]; s = np.s_[y:y + h, x:x + w]; C[s] = t['c']; A[s] = t['a']; R[s] = np.stack([t['n'][..., 0], t['n'][..., 1], t['ao'], t['leaf']], -1)
    meta[n] = dict(at=[x / AW, y / AH, w / AW, h / AH], **({'rect': t['rect']} if 'rect' in t else {'crop': t['crop']}))
C = spread(C, (A > 0.5) * A); R = spread(R, (A > 0.5) * A)
E8 = lambda x: (np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8)
json.dump(meta, open(f'{W}/atlas.json', 'w'), indent=1); np.savez(f'{W}/shapes.npz', **{f'{n}_a': t['a'] for n, t in tiles.items() if 'z' in t}, **{f'{n}_z': t['z'] for n, t in tiles.items() if 'z' in t})
os.makedirs(OUT, exist_ok=True)
def out(name, im, q, small, sq=None, **k):
    im.save(f'{OUT}/{name}.webp', quality=q, method=6, **k); s = im.resize((im.width // small, im.height // small), Image.BOX); s.save(f'{OUT}/{name}-s.webp', quality=sq or q, method=6, **k)
    print(name, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'KB;', 'small', os.path.getsize(f'{OUT}/{name}-s.webp') // 1024, 'KB')
out('leaves', Image.fromarray(E8(C)), 92, 2, 86); out('mask', Image.fromarray(E8(A)), 86, 2, 80)
H = Image.new('L', (AW, AH))
for k in range(4): H.paste(Image.fromarray(E8(R[..., k])).resize((AW // 2, AH // 2), Image.BOX), (k % 2 * AW // 2, k // 2 * AH // 2))
out('relief', H, 84, 2, 72)

# ---- barks: 1024 square each (the palm's picture is two squares tall, and is laid down that way)
B = [('tex_pine_bark/Diffuse.jpg', 'tex_pine_bark/nor_gl.jpg', 'tex_pine_bark/Rough.jpg', (0.46, 0.54, 0.62)), ('tex_bark_brown_02/Diffuse.jpg', 'tex_bark_brown_02/nor_gl.jpg', 'tex_bark_brown_02/Rough.jpg', (0.7, 0.68, 0.64)), ('tex_palm_tree_bark/Diffuse.jpg', 'tex_palm_tree_bark/nor_gl.jpg', 'tex_palm_tree_bark/Rough.jpg', (0.33, 0.31, 0.28)), ('dead_tree_trunk/textures/dead_tree_trunk_diff_2k.jpg', 'dead_tree_trunk/textures/dead_tree_trunk_nor_gl_2k.jpg', 'dead_tree_trunk/textures/dead_tree_trunk_arm_2k.jpg', (1.1, 1.1, 1.1))]
S = 1024; bc = Image.new('RGB', (S, S * len(B))); br = Image.new('L', (S * 3 // 2, S * len(B) // 2))
for k, (d, n, r, gain) in enumerate(B):
    c = np.asarray(Image.open(f'{PH}/{d}').convert('RGB').resize((S, S), Image.LANCZOS), float) / 255; c = l2s(np.clip(s2l(c) * gain, 0, 1)); print(d, 'albedo', np.round(s2l(c).mean((0, 1)), 3)); bc.paste(Image.fromarray(E8(c)), (0, k * S))
    q = Image.open(f'{PH}/{n}').convert('RGB').resize((S // 2, S // 2), Image.LANCZOS).split(); ro = Image.open(f'{PH}/{r}').convert('RGB').resize((S // 2, S // 2)).split()[1 if 'arm' in r else 0]
    for i, p in enumerate((q[0], q[1], ro)): br.paste(p, (i * S // 2, k * S // 2))
out('bark', bc, 82, 2, 74); out('barkrelief', br, 78, 2, 66)
