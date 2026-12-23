# Cleans the scans' leaf textures: how much of every texel is leaf, and leaf colour carried a little way out past
# every edge (several of them lie on black, which would draw a dark rim round each leaf).
#   python3 -I prep.py <ph-dir> <work-dir>    writes <work-dir>/tex_<name>.png (colour), alpha_<name>.png
import os, sys, numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scan
PH, W = sys.argv[1:3]
N = 2048

def coverage(meshes):
    im = Image.new('L', (N * 2, N * 2)); d = ImageDraw.Draw(im)
    for m in meshes:
        t = (m['uv'][m['i']] % 1.0000001) * N * 2
        for a, b, c in t: d.polygon([tuple(a), tuple(b), tuple(c)], fill=255)
    return np.asarray(im.resize((N, N), Image.BOX), float) / 255
def grow(c, a, steps=9):
    """colour of the texels under `a` spread outwards, wider at every step"""
    out = c.copy(); w = (a > 0.98).astype(float); keep = w[..., None]; acc = c * keep
    lo_c, lo_w = acc, w; got = w.copy(); res = acc.copy()
    pyr = [(acc, w)]
    for _ in range(steps):
        x, y = pyr[-1]; h = x.shape[0] // 2; pyr.append((x.reshape(h, 2, h, 2, 3).sum((1, 3)), y.reshape(h, 2, h, 2).sum((1, 3))))
    cur = pyr[-1][0] / np.maximum(pyr[-1][1], 1e-9)[..., None]
    for x, y in pyr[-2::-1]:
        up = np.asarray(cur).repeat(2, 0).repeat(2, 1); k = np.minimum(y, 1)[..., None]; cur = np.where(y[..., None] > 0, x / np.maximum(y, 1e-9)[..., None], up)
    return cur * (1 - keep) + c * keep
def erode(a, r):
    im = Image.fromarray((a * 255).astype(np.uint8)); from PIL import ImageFilter
    return np.asarray(im.filter(ImageFilter.MinFilter(2 * r + 1)), float) / 255
def rgb(a, f): return np.asarray(Image.open(f'{PH}/{a}/textures/{f}').convert('RGB').resize((N, N)), float) / 255
def save(n, c, a):
    Image.fromarray((np.clip(c, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{W}/tex_{n}.png', compress_level=1); Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(f'{W}/alpha_{n}.png', compress_level=1); print(n, 'leaf', round(float(a.mean()), 3), flush=True)

for a, sub, pick in [('island_tree_01', '_leaves', 'leaves'), ('shrub_02', '', ''), ('shrub_03', '', ''), ('nettle_plant', '', ''), ('weed_plant_02', '', ''), ('grass_medium_02', '', ''), ('pachira_aquatica_01', '_leaves', 'leaves'), ('shrub_01', '', '')]:
    c = rgb(a, f'{a}{sub}_diff_2k.jpg'); al = coverage([m for m in scan.load(PH, a) if pick in m['mat']]); lum = c.max(2)
    if a in ('island_tree_01', 'nettle_plant', 'weed_plant_02', 'grass_medium_02'): al = al * np.clip((lum - 0.05) / 0.08, 0, 1)
    save(a, grow(c, erode(al, 3 if a == 'island_tree_01' else 1)), al)
# grass_medium_01: whole clumps photographed on black among its single blades
c = rgb('grass_medium_01', 'grass_medium_01_diff_2k.jpg'); al = coverage(scan.load(PH, 'grass_medium_01')) * np.clip((c.max(2) - 0.07) / 0.1, 0, 1); save('grass_medium_01', grow(c, al), al)
# fern_02 keeps its outline in the roughness of what is not fern
c = rgb('fern_02', 'fern_02_diff_2k.jpg'); q = rgb('fern_02', 'fern_02_arm_2k.jpg'); al = np.clip((0.985 - q[..., 1]) / 0.05, 0, 1); al[int(N * 0.87):, int(N * 0.7):] = 0; save('fern_02', grow(c, erode(al, 1)), al)
c = rgb('moss_01', 'moss_01_diff_2k.jpg'); al = np.clip((c.max(2) - 0.06) / 0.08, 0, 1); save('moss_01', grow(c, al), al)
