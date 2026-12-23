# Lays out what the camera of shoot.py photographs: every sprite of the atlas that is a picture of an
# arrangement (twigs, boughs, fronds, litter). Leaves that are flat already come straight from their own textures.
#   python3 -I jobs.py <ph-dir> <work-dir>
import os, sys, json, pickle, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scan
PH, W = sys.argv[1:3]
T = pickle.load(open(f'{W}/trees.pkl', 'rb')); rng = np.random.default_rng(7)
ph = lambda a, f: os.path.abspath(f'{PH}/{a}/textures/{f}')
std = lambda a, k='', **o: dict(diff=ph(a, f'{a}{k}_diff_2k.jpg'), nor=ph(a, f'{a}{k}_nor_gl_2k.jpg'), **o)
FIR = dict(diff=ph('fir_tree_01', 'fir_tree_01_twig_diff_2k.png'), nor=ph('fir_tree_01', 'fir_tree_01_twig_nor_gl_2k.png'), alpha=ph('fir_tree_01', 'fir_tree_01_twig_alpha_2k.png'), leaf=0.35, ao=0.2)
MAT = {'fir_tree_01_twig': FIR,
       'fir_sapling_medium_twigs': dict(diff=ph('fir_sapling_medium', 'fir_sapling_medium_twigs_diff_2k.jpg'), nor=ph('fir_sapling_medium', 'fir_sapling_medium_twigs_nor_gl_2k.jpg'), alpha=FIR['alpha'], leaf=0.35, ao=0.12),
       'tree_small_02_leaves': std('tree_small_02', '_leaves'), 'tree_small_02_branches': std('tree_small_02', '_branch', leaf=0.0),
       'island_tree_01_leaves': std('island_tree_01', '_leaves'), 'island_tree_01_branches': std('island_tree_01', '_branches', leaf=0.0),
       'island_tree_02_leaves': std('island_tree_02', '_leaves'), 'island_tree_02_branches': std('island_tree_02', '_branches', leaf=0.0)}
own = lambda a, src=None, **o: dict(diff=f'{W}/tex_{a}.png', alpha=f'{W}/alpha_{a}.png', nor=ph(a, src or f'{a}_nor_gl_2k.jpg'), **o)       # (cleaned by prep.py)
MAT['island_tree_01_branches']['gain'] = (0.42, 0.4, 0.36)
MAT['fir_tree_01_twig']['gain'] = (0.5, 0.52, 0.5)
MAT['tree_small_02_leaves']['gain'] = (0.62, 0.74, 0.66)
MAT['island_tree_01_leaves'] = own('island_tree_01', 'island_tree_01_leaves_nor_gl_2k.jpg', gain=(0.55, 0.78, 1.2))
MAT.update(fern=own('fern_02', gain=(0.62, 0.78, 0.7), leaf=0.9), willow=own('shrub_02', gain=(0.5, 0.72, 0.42)), willow_dead=own('shrub_02', gain=(0.75, 0.62, 0.5), leaf=0.2), blade=own('grass_medium_02', gain=(0.30, 0.47, 0.27)),
    moss=own('moss_01', gain=(0.62, 0.72, 0.5), leaf=0.4), dock_dead=own('weed_plant_02', gain=(0.42, 0.36, 0.42), leaf=0.2), fig_dead=own('island_tree_01', 'island_tree_01_leaves_nor_gl_2k.jpg', gain=(0.62, 0.36, 0.7), leaf=0.2), shrub_dead=own('shrub_01', gain=(0.34, 0.24, 0.3), leaf=0.2),
    grass=own('grass_medium_01', gain=(0.62, 0.75, 0.6)), sedge=own('grass_medium_02', gain=(0.36, 0.52, 0.34)), straw=own('grass_medium_02', gain=(0.75, 0.62, 0.42), leaf=0.6),
    rachis=dict(MAT['tree_small_02_branches'], gain=(0.55, 0.62, 0.35)), stick=dict(MAT['tree_small_02_branches'], gain=(0.6, 0.55, 0.5)), limb=dict(MAT['tree_small_02_branches'], gain=(0.3, 0.27, 0.23)))
jobs = {}

def place(m, M):
    n = m['n'] @ M[:, :3].T; return dict(m, p=scan.apply(M, m['p']), n=n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12))
def turn(ax, ay, az, s, at):
    cx, sx, cy, sy, cz, sz = np.cos(ax), np.sin(ax), np.cos(ay), np.sin(ay), np.cos(az), np.sin(az)
    X = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); Y = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Z = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return np.concatenate([(Z @ X @ Y) * s, np.array(at, float)[:, None]], 1)
def split(m):
    """a mesh of leaves and wood back into one mesh for each"""
    if 'part' not in m: return [m]
    out = []
    for k, mat in enumerate(m['mats']):
        t = m['i'][m['part'] == k]; v, inv = np.unique(t, return_inverse=True); out.append(dict(p=m['p'][v], n=m['n'][v], uv=m['uv'][v], i=inv.reshape(-1, 3), mat=mat))
    return out
def join(ms):
    by = {}
    for m in ms: by.setdefault(m['mat'], []).append(m)
    out = []
    for mat, l in by.items():
        o = np.cumsum([0] + [len(m['p']) for m in l]); out.append(dict(p=np.concatenate([m['p'] for m in l]), n=np.concatenate([m['n'] for m in l]), uv=np.concatenate([m['uv'] for m in l]), i=np.concatenate([m['i'] + a for m, a in zip(l, o)]), mat=mat))
    return out
def tube(pts, rad, mat, sides=6, vlen=0.25, u0=0.0):
    pts = np.array(pts, float); n = len(pts); d = np.gradient(pts, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]
    P, N, U, I = [], [], [], []
    for k in range(n):
        a = np.cross(d[k], [0.3, 0.1, 1.0]); a /= np.linalg.norm(a); b = np.cross(d[k], a)
        for s in range(sides + 1):
            q = s / sides * 2 * np.pi; o = np.cos(q) * a + np.sin(q) * b; P.append(pts[k] + o * rad[k]); N.append(o); U.append([u0 + s / sides * 0.06, L[k] / vlen % 8])
    for k in range(n - 1):
        for s in range(sides): a = k * (sides + 1) + s; I += [[a, a + 1, a + sides + 1], [a + 1, a + sides + 2, a + sides + 1]]
    return dict(p=np.array(P), n=np.array(N), uv=np.array(U), i=np.array(I), mat=mat)

def job(name, meshes, px, pad=0.02, rect=None, over={}):
    ms = join([q for m in meshes for q in split(m)]); P = np.concatenate([m['p'] for m in ms]); lo, hi = P.min(0), P.max(0); d = (hi - lo) * pad
    r = rect or [lo[0] - d[0], hi[0] + d[0], lo[1] - d[1], hi[1] + d[1]]
    for k, m in enumerate(ms): np.savez(f'{W}/job_{name}_{k}.npz', p=m['p'], n=m['n'], uv=m['uv'], i=m['i'])
    jobs[name] = dict(rect=[float(v) for v in r], z=[float(lo[2]), float(hi[2])], px=px, mats=[dict(MAT[m['mat']], **over) for m in ms])

def strip(spine, width, base, tip, half, mat, fold=0.0, roll=0.0, segs=6, up=(0, 0, 1)):
    """a leaf along a curve, its picture taken from a leaf lying in a texture between `base` and `tip`, `half` as wide"""
    t = np.linspace(0, 1, segs + 1); C = np.array([spine(q) for q in t]); d = np.gradient(C, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
    s = np.cross(d, up); s /= np.linalg.norm(s, axis=1, keepdims=True) + 1e-9; n = np.cross(s, d); s, n = s * np.cos(roll) + n * np.sin(roll), n * np.cos(roll) - s * np.sin(roll)
    base, tip = np.array(base, float), np.array(tip, float); ax = tip - base; side = np.array([-ax[1], ax[0]]) / np.linalg.norm(ax); P, N, U, I = [], [], [], []
    for k in range(segs + 1):
        w = width(t[k]) if callable(width) else width
        for e in (-1, 0, 1):
            P.append(C[k] + s[k] * e * w - n[k] * abs(e) * fold * w); m = n[k] + s[k] * e * fold; N.append(m / np.linalg.norm(m)); U.append(base + ax * t[k] + side * e * half)
    for k in range(segs):
        for e in (0, 1): a = k * 3 + e; I += [[a, a + 1, a + 3], [a + 1, a + 4, a + 3]]
    return dict(p=np.array(P), n=np.array(N), uv=np.array(U), i=np.array(I), mat=mat)
bend = lambda o, a, L, droop, lift=0.0: (lambda t: np.array([o[0] + np.cos(a) * L * t, o[1] + np.sin(a) * L * t, o[2] + lift * L * t - droop * L * t * t]))

# ---- conifer: sprays made of the fir's own twigs. A tree of thirty metres is the scan at almost twice its size;
# built of smaller twigs its needles stay needles.
fir = {t['kind']: t for t in T['fir_b']['types']}
for v in range(2):
    L = 1.75; bow = [0.05, -0.07, 0.02][v]; stem = lambda t: np.array([bow * np.sin(t * 3.1), L * t, -0.10 * t * t])
    ms = [tube([stem(t) for t in np.linspace(0, 0.97, 7)], np.linspace(0.016, 0.005, 7), 'stick')]; n = [15, 16, 14][v]
    for i in range(n):
        t = 0.06 + 0.86 * (i + rng.uniform(0, 0.4)) / n; side = 1 if i % 2 else -1; s = (0.52 * np.sin(np.pi * min(1, (t + 0.16) ** 0.8)) + 0.16) * rng.uniform(0.86, 1.12)
        ms.append(place(fir[['main_a', 'main_c', 'main_b', 'tip_d', 'main_a'][(i * 2 + v) % 5]], turn(rng.normal(-0.1, 0.12), rng.normal(0, 0.3), -side * (1.05 - 0.45 * t + rng.normal(0, 0.08)), s * 0.86, stem(t))))
    ms.append(place(fir['main_a'], turn(-0.1, 0, rng.normal(0, 0.05), 0.36, stem(0.86)))); job(f'spray_{v}', ms, (512, 576))

# ---- ash: boughs made of its own twigs along a stem, for the same reason
ash = T['ash']['types']
for v in range(2):
    L = 0.5; ms = [tube([[0, 0, 0], [0.012, L * 0.35, 0.01], [-0.012, L * 0.7, 0.0], [0, L * 0.98, -0.02]], [0.006, 0.005, 0.0035, 0.002], 'stick')]
    n = 12
    for i in range(n):
        t = (i + 0.7) / n; side = 1 if i % 2 else -1; a = side * (1.05 - 0.55 * t) + rng.normal(0, 0.13)
        ms.append(place(ash[[1, 2, 3, 1][(i + v) % 4]], turn(rng.normal(0, 0.28), rng.normal(0, 0.35), -a, (0.95 - 0.25 * abs(t - 0.45)) * rng.uniform(0.88, 1.1), [0, L * t, rng.uniform(-0.025, 0.025)])))
    ms.append(place(ash[2], turn(0.1, 0, rng.normal(0, 0.1), 1.0, [0, L * 0.93, 0]))); job(f'ash_{v}', ms, (448, 512))

# ---- laurel: large glossy leaves in whorls, from the island trees' branchlets
lau = T['fig']['types']
for v in range(2):
    L = 0.62; ms = [tube([[0, 0, 0], [0.02, L * 0.35, 0.01], [-0.02, L * 0.7, 0.0], [0, L * 0.98, -0.02]], [0.009, 0.0075, 0.006, 0.004], 'stick')]
    n = 13
    for i in range(n):
        t = (i + 0.8) / n; side = 1 if i % 2 else -1; a = side * (1.0 - 0.5 * t) + rng.normal(0, 0.14)
        ms.append(place(lau[[0, 2, 2, 0, 2][(i + v) % 5]], turn(rng.normal(0, 0.3), rng.normal(0, 0.5), -a, (1.0 - 0.3 * abs(t - 0.4)) * rng.uniform(0.85, 1.1), [0, L * t, rng.uniform(-0.03, 0.03)])))
    ms.append(place(lau[0], turn(0.1, 0, rng.normal(0, 0.1), 1.0, [0, L * 0.9, 0]))); job(f'laurel_{v}', ms, (448, 512))

# ---- whole boughs, for the lighter weights of a tree. Those keep few cards and make each one large: with a single
# twig on it such a card shows leaves a metre long. Here the leaves stay the size they are, and there is air between them.
def bough(name, twigs, L, n, size, px, droop=0.0, flat=0.35, seed=0, wide=0.4):
    r = np.random.default_rng(100 + seed); stem = lambda t: np.array([0.09 * L * np.sin(t * 2.9 + seed), L * 0.88 * t, -droop * L * t * t]); ms = [tube([stem(t) for t in np.linspace(0, 1, 9)], np.linspace(0.0085, 0.0025, 9) * L, 'limb')]
    for i in range(n):
        t = 0.06 + 0.9 * (i + r.uniform(0, 0.8)) / n; side = 1 if i % 2 else -1; a = side * (1.25 - 0.8 * t + r.normal(0, 0.2)); out = L * wide * np.sin(np.pi * min(1, 0.24 + 0.74 * t)) ** 0.8 * r.uniform(0.4, 1.1); o = stem(t); e = o + [np.sin(a) * out, np.cos(a) * out, r.normal(0, 0.06) * L]
        ms.append(tube([o, (o + e) / 2 + [0, r.normal(0.015, 0.02) * L, 0], e], [0.0042 * L, 0.003 * L, 0.0018 * L], 'limb', sides=4))
        # (its twigs sit towards its end, which leaves gaps between one side branch and the next)
        for q in (0.3, 0.62, 0.98): ms += [place(m, turn(r.normal(0, flat), r.normal(0, flat), -a * r.uniform(0.5, 1.2) + r.normal(0, 0.45), size * r.uniform(0.75, 1.15), o + (e - o) * q)) for m in twigs(r)]
    ms += [place(m, turn(0.1, 0, r.normal(0, 0.1), size, stem(0.95))) for m in twigs(r)]; job(name, ms, px)
for v in range(2):
    bough(f'ashbough_{v}', lambda r: [ash[r.integers(1, 4)]], 1.35, 19, 1.3, (512, 512), seed=v)
    bough(f'laurelbough_{v}', lambda r: [lau[(0, 2)[r.integers(2)]]], 1.5, 17, 1.3, (512, 512), seed=v + 3)
bough('firbough', lambda r: [fir[('main_a', 'main_b', 'main_c')[r.integers(3)]]], 3.6, 13, 0.72, (512, 576), droop=0.08, flat=0.22, seed=5, wide=0.34)

# ---- grass from the side: a yard of it, for where single blades would be thinner than a pixel
gr = {k: [m for m in scan.load(PH, a) if k in m['name']] for a, ks in (('grass_medium_01', ('large', 'mid', 'small', 'tall')), ('grass_medium_02', ('_a', '_d', '_e'))) for k in ks}
def tuft(name, parts, R, px, seed):
    r = np.random.default_rng(seed); ms = []
    for kind, n, lo, hi, mat in parts:
        for i in range(n):
            m = gr[kind][r.integers(len(gr[kind]))]; c = np.r_[np.median(m['p'][:, 0]), m['p'][:, 1].min(), np.median(m['p'][:, 2])]; a = r.uniform(0, 6.28); k, q = np.cos(a), np.sin(a); s = r.uniform(lo, hi); x = R * (2 * (i + r.uniform(0, 1)) / n - 1); s *= 1 - 0.45 * abs(x / R) ** 2
            ms.append(dict(place(dict(m, p=m['p'] - c), np.array([[k * s, r.normal(0, 0.12), q * s, x], [0, s, 0, -0.03], [-q * s, 0, k * s, r.uniform(-0.2, 0.2)]])), mat=mat))
    job(name, ms, px, rect=[-R - 0.12, R + 0.12, 0.0, max(np.percentile(m['p'][:, 1], 99.5) for m in ms) + 0.02])
tuft('tuft_0', [('large', 5, 1.5, 2.2, 'grass'), ('mid', 6, 1.6, 2.4, 'grass'), ('tall', 5, 1.3, 1.9, 'grass'), ('_a', 3, 1.6, 2.4, 'sedge')], 0.5, (640, 288), 71)
tuft('tuft_1', [('large', 3, 1.3, 1.9, 'grass'), ('tall', 9, 1.5, 2.3, 'grass'), ('_e', 2, 1.0, 1.4, 'sedge'), ('_d', 2, 1.1, 1.5, 'straw'), ('small', 4, 1.8, 2.6, 'grass')], 0.5, (640, 352), 72)

# ---- fronds
def frond(L, n, half, angle, leaflet, stalk=0.12, rad=0.02):
    ms = [tube([[0, L * t, 0] for t in np.linspace(0, 1, 9)], np.linspace(rad, rad * 0.15, 9), 'rachis')]
    for i in range(n):
        t = stalk + (1 - stalk) * (i + 0.5) / n; q = (t - stalk) / (1 - stalk)
        for side in (-1, 1): ms.append(leaflet(np.array([side * rad * 0.6 * (1 - q), L * t, 0.004]), np.pi / 2 - side * (angle(q) + rng.normal(0, 0.035)), half(q) * rng.uniform(0.93, 1.05), q, side, i))
    ms.append(leaflet(np.array([0, L * 0.985, 0.004]), np.pi / 2, half(0.97), 1.0, 1, n))
    return ms
# a palm's: long blades folded along the middle, drooping at their ends
job('palm', frond(3.6, 58, lambda q: 0.92 * (np.sin(np.pi * (0.13 + 0.85 * q) ** 0.85)) ** 0.6 + 0.04, lambda q: 1.12 - 0.86 * q ** 1.4, lambda o, a, L, q, side, i:
    strip(bend(o, a + rng.normal(0, 0.03), L, rng.uniform(0.18, 0.5), 0.12), lambda t: 0.021 * np.sin(np.pi * min(1, 0.12 + 0.88 * t) ** 0.7) + 0.0015, (0.948, 0.97), (0.931, 0.14), 0.017, 'blade', fold=0.55, roll=side * 0.45, segs=5), rad=0.026), (448, 1024))
# a cycad's: stiff, short, close-set
job('cycad', frond(1.7, 52, lambda q: 0.27 * np.sin(np.pi * (0.1 + 0.88 * q) ** 0.9) ** 0.55 + 0.015, lambda q: 1.18 - 0.85 * q ** 1.6, lambda o, a, L, q, side, i:
    strip(bend(o, a, L, 0.08, 0.2), lambda t: 0.0125 * np.sin(np.pi * min(1, 0.16 + 0.84 * t) ** 0.8) + 0.0008, (0.566, 0.848), (0.561, 0.318), 0.05, 'willow', fold=0.35, roll=side * 0.3, segs=3), rad=0.014), (256, 768))
# a tree fern's (and, smaller, the bracken's): every leaflet a whole fern frond
FR = [((0.166, 0.946), (0.18, 0.11), 0.072), ((0.405, 0.764), (0.371, 0.027), 0.068), ((0.796, 0.89), (0.776, 0.11), 0.062), ((0.578, 0.962), (0.573, 0.51), 0.058)]
job('treefern', frond(3.0, 27, lambda q: 0.68 * np.sin(np.pi * (0.16 + 0.815 * q) ** 0.8) ** 0.8 + 0.06, lambda q: 1.32 - 0.85 * q ** 1.5, lambda o, a, L, q, side, i:
    strip(bend(o, a + rng.normal(0, 0.03), L, rng.uniform(0.02, 0.2), 0.05), lambda t: L * 0.118, *FR[(i * 2 + (side > 0)) % 4], 'fern', fold=0.12, roll=rng.normal(0, 0.18), segs=5), stalk=0.08, rad=0.02), (512, 1024))

# ---- what lies on the ground, seen from above
def scatter(n, fn, R=0.5):
    ms = []
    while len(ms) < n:
        x, y = rng.uniform(-R, R, 2); r = np.hypot(x, y) / R
        if r < 1 and rng.random() < (1 - r ** 2.5) * (0.45 + 0.55 * np.sin(x * 9 + 1) * np.cos(y * 8)): ms.append(fn(x, y))
    return ms
sprigs = [scan.submesh(m, np.arange(len(m['p']))) for m in scan.load(PH, 'moss_01') if 'tall' not in m['name']]
def sprig(x, y):
    m = sprigs[rng.integers(len(sprigs))]; c = np.r_[m['p'].mean(0)[0], 0, m['p'].mean(0)[2]]; q = dict(m, p=m['p'] - c, mat='moss')
    up = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float); q['p'] = q['p'] @ up.T; q['n'] = q['n'] @ up.T
    return place(q, turn(rng.normal(-0.7, 0.4), rng.normal(0, 0.4), rng.uniform(0, 6.28), rng.uniform(1.6, 2.6), [x, y, rng.uniform(0, 0.012)]))
job('moss', scatter(1900, sprig, 0.3), (384, 384), rect=[-0.33, 0.33, -0.33, 0.33])
DEAD = [('shrub_dead', (0.16, 0.92), (0.14, 0.60), 0.11, 0.55), ('shrub_dead', (0.135, 0.33), (0.10, 0.09), 0.07, 0.5), ('dock_dead', (0.105, 0.12), (0.125, 0.575), 0.115, 0.5), ('willow_dead', (0.36, 0.42), (0.35, 0.09), 0.028, 0.17), ('willow_dead', (0.40, 0.79), (0.385, 0.40), 0.035, 0.18), ('willow_dead', (0.89, 0.37), (0.876, 0.03), 0.03, 0.17), ('fig_dead', (0.41, 0.35), (0.41, 0.03), 0.06, 0.4), ('fig_dead', (0.76, 0.41), (0.71, 0.02), 0.06, 0.36), ('fig_dead', (0.275, 0.39), (0.275, 0.02), 0.085, 0.45)]
def fallen(x, y):
    m, b, t, h, asp = DEAD[rng.integers(len(DEAD))]; L = rng.uniform(0.05, 0.11) * (1.3 if asp < 0.2 else 1); a = rng.uniform(0, 6.28); z = rng.uniform(0, 0.03); cur = rng.normal(0, 0.35)
    return strip(lambda q: np.array([x + np.cos(a) * L * (q - 0.5), y + np.sin(a) * L * (q - 0.5), z + cur * L * (q - 0.5) ** 2 * 2 + 0.2 * L * (q - 0.5) * np.sin(a * 7)]), L * asp / 2, b, t, h, m, fold=rng.normal(0, 0.35), roll=rng.normal(0, 0.3), segs=4)
def twig(x, y):
    a = rng.uniform(0, 6.28); L = rng.uniform(0.08, 0.42); k = rng.normal(0, 0.25); z = rng.uniform(0.005, 0.035); r = rng.uniform(0.0015, 0.005)
    return tube([[x + np.cos(a + k * t) * L * (t - 0.5), y + np.sin(a + k * t) * L * (t - 0.5), z] for t in np.linspace(0, 1, 6)], np.linspace(r, r * 0.5, 6), 'stick')
for v in range(2): job(f'litter_{v}', scatter([260, 170][v], fallen, 0.48) + scatter([5, 22][v], twig, 0.36), (416, 416), rect=[-0.5, 0.5, -0.5, 0.5])
json.dump(jobs, open(f'{W}/jobs.json', 'w'), indent=1); print(len(jobs), 'pictures', sum(j['px'][0] * j['px'][1] for j in jobs.values()) / 1e6, 'Mpix')
