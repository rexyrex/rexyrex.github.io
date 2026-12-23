# Builds the plants themselves, each in up to three weights, and packs them into one small file.
#   python3 -I models.py <ph-dir> <work-dir> <web-dir>       (after trees, jobs, shoot, atlas and trim)
#
# A tree is wood (tubes and trimmed trunks) and sprays: cards that carry a photographed twig, placed exactly
# where the scan had one. Lighter weights keep fewer sprays and make each one larger, so the crown stays as full.
# Small plants are the scans' own leaves, every leaf bent out of a few triangles along the shape it had.
import os, sys, json, gzip, pickle, heapq, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scan
PH, W, OUT = sys.argv[1:4]; STAGE = sys.argv[4] if len(sys.argv) > 4 else 'pack'
T = pickle.load(open(f'{W}/trees.pkl', 'rb')); rng = np.random.default_rng(11)
unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)

# ---------------------------------------------------------------- wood
def weld(w):
    k = np.round(w['p'] * 20000).astype(np.int64); _, f, inv = np.unique(k, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); i = inv[w['i']]
    ok = (i[:, 0] != i[:, 1]) & (i[:, 1] != i[:, 2]) & (i[:, 0] != i[:, 2]); return dict(p=w['p'][f], n=w['n'][f], uv=w['uv'][f], i=i[ok], mat=w['mat'])
def spines(w, longer):
    """every branch of a mesh of tubes as a line with a thickness: [(points, radii)]"""
    q = weld(w); cut, _, inv = scan.components(q); at = np.empty(len(q['p']), int)
    nb = [[] for _ in q['p']]
    for a, b, c in q['i']: nb[a] += [b, c]; nb[b] += [a, c]; nb[c] += [a, b]
    out = []
    for c in cut:
        P = q['p'][c]
        if np.ptp(P, axis=0).max() < longer or len(c) < 6: continue
        def reach(s):
            d = {s: 0.0}; h = [(0.0, s)]
            while h:
                x, u = heapq.heappop(h)
                if x > d[u]: continue
                for v in nb[u]:
                    y = x + np.linalg.norm(q['p'][u] - q['p'][v])
                    if y < d.get(v, 1e9): d[v] = y; heapq.heappush(h, (y, v))
            return d
        a = max(reach(c[0]).items(), key=lambda t: t[1])[0]; d = reach(a); D = np.array([d.get(v, 0) for v in c]); L = D.max(); n = int(np.clip(round(L / (longer * 0.8)), 3, 9)); pts, rad = [], []
        for k in range(n):
            t = L * k / (n - 1); near = np.abs(D - t) < L / (n - 1) * 0.5
            if near.sum() < 3: continue
            m = P[near].mean(0); ax = P[np.abs(D - t) < L / (n - 1)]; ax = unit(np.linalg.eigh((ax - ax.mean(0)).T @ (ax - ax.mean(0)))[1][:, 2]); o = P[near] - m; o -= np.outer(o @ ax, ax); pts.append(m); rad.append(np.linalg.norm(o, axis=1).mean())
        if len(pts) < 2: continue
        pts, rad = np.array(pts), np.array(rad)
        if rad[0] < rad[-1]: pts, rad = pts[::-1], rad[::-1]
        out.append((pts, rad, L))
    return out
def tube(pts, rad, sides, tile, cap=False):
    n = len(pts); d = unit(np.gradient(pts, axis=0)); L = np.r_[0, np.cumsum(np.linalg.norm(np.diff(pts, axis=0), axis=1))]; P, N, U, I = [], [], [], []; turns = max(1, round(2 * np.pi * rad.max() / tile)); a = unit(np.cross(d[0], [0.31, 0.2, 0.93]))
    for k in range(n):
        a = unit(a - d[k] * (a @ d[k])); b = np.cross(d[k], a)
        for s in range(sides + 1):
            q = s / sides * 2 * np.pi; o = np.cos(q) * a + np.sin(q) * b; P.append(pts[k] + o * rad[k]); N.append(o); U.append([s / sides * turns, L[k] / tile])
    for k in range(n - 1):
        for s in range(sides): e = k * (sides + 1) + s; I += [[e, e + 1, e + sides + 1], [e + 1, e + sides + 2, e + sides + 1]]
    return dict(p=np.array(P), n=np.array(N), uv=np.array(U), i=np.array(I, int))
def pole(w, S, rings, sides, tile):
    """a straight trunk as a tube whose outline follows the scan's, flared foot and all"""
    p = w['p'] * S; H = p[:, 1].max(); P, N, U, I = [], [], [], []; hs = np.array([H * (k / (rings - 1)) ** 1.9 for k in range(rings)]); R = np.zeros((rings, sides)); C = np.zeros((rings, 3))
    for k, y in enumerate(hs):
        band = max(0.05 * S, 0.5 * min(hs[min(k + 1, rings - 1)] - hs[max(k - 1, 0)], 0.8 * S)) * 0.5; q = p[np.abs(p[:, 1] - np.clip(y, 0.04 * S, H - 0.05)) < max(band, 0.06 * S)]
        if len(q) < 8: C[k] = C[k - 1]; R[k] = R[k - 1] * 0.8; continue
        c = (np.percentile(q, 4, axis=0) + np.percentile(q, 96, axis=0)) / 2; C[k] = [c[0], 0, c[2]]; o = q - c; ang = np.arctan2(o[:, 2], o[:, 0]); r = np.hypot(o[:, 0], o[:, 2]); med = np.median(r)
        for s in range(sides):
            e = np.abs((ang - s / sides * 2 * np.pi + np.pi) % (2 * np.pi) - np.pi) < np.pi / sides * 1.2; R[k, s] = np.median(r[e]) if e.sum() > 2 else med
    R[-1] = np.minimum(R[-1], 0.02); C[:, 1] = hs
    # Roots: five ridges that run out from the foot and down into the soil. The scan's own foot was cut off flat, and
    # a trunk that ends in a smooth cone looks stood on the ground, not grown out of it.
    a_ = np.arange(sides) / sides * 2 * np.pi
    # (the scan's foot is a mound of soil and moss as much as it is trunk: held to half as wide again as the bole)
    bole = R[np.abs(hs - 1.3).argmin()].mean()
    for k in range(rings): R[k] = np.minimum(R[k], bole * (1.08 + 0.42 * np.exp(-hs[k] / 0.6)))
    # (on the lighter weights, with few sides to show them, ridges would swell into a cone: there it only goes in)
    if sides > 9:
        for k in range(rings): R[k] = R[k] * (1 + np.exp(-hs[k] / (0.16 * S)) * (0.12 + 0.85 * np.clip(0.5 + 0.5 * np.cos(5 * a_ + 0.9 * np.sin(2 * a_ + 1)), 0, 1) ** 1.6))
    else: R[0] = np.minimum(R[0], R[1] * 1.15); R[:2] *= 0.9
    R[0] *= 1.2 if sides > 9 else 1.0; C[0, 1] = -0.4; turns = max(1, round(2 * np.pi * R[rings // 3].mean() / tile))
    for k in range(rings):
        for s in range(sides + 1):
            q = s / sides * 2 * np.pi; P.append([C[k][0] + np.cos(q) * R[k, s % sides], C[k][1], C[k][2] + np.sin(q) * R[k, s % sides]]); g = min(k + 1, rings - 1); N.append(unit(np.array([np.cos(q), np.clip((R[max(k - 1, 0), s % sides] - R[g, s % sides]) / (C[g][1] - C[max(k - 1, 0)][1] + 1e-6), -0.3, 1.2), np.sin(q)]))); U.append([s / sides * turns, C[k][1] / tile])
    for k in range(rings - 1):
        for s in range(sides): e = k * (sides + 1) + s; I += [[e, e + sides + 1, e + 1], [e + 1, e + sides + 1, e + sides + 2]]
    return dict(p=np.array(P), n=np.array(N), uv=np.array(U), i=np.array(I, int))
def merge(ms):
    ms = [m for m in ms if m is not None and len(m['i'])]; o = np.cumsum([0] + [len(m['p']) for m in ms]); return dict(p=np.concatenate([m['p'] for m in ms]), n=np.concatenate([m['n'] for m in ms]), uv=np.concatenate([m['uv'] for m in ms]), i=np.concatenate([m['i'] + a for m, a in zip(ms, o)]))
FORKED = {'ash': ('tree_small_02_trunk', 3.9, (2600, 520, 90)), 'fig': ('island_tree_01', 2.8, (3000, 560, 100)), 'olive': ('island_tree_02', 2.6, (2600, 520, 90))}
if STAGE == 'cut':                                          # what trim.py is to thin
    for k, (mat, S, tg) in FORKED.items():
        w = [x for x in T[k]['wood'] if x['mat'] == mat][0]; np.savez(f'{W}/cut_{k}.npz', p=w['p'], i=w['i'], uv=w['uv'], targets=np.array(tg))
    w = scan.load(PH, 'dead_tree_trunk')[0]; np.savez(f'{W}/cut_log.npz', p=w['p'], i=w['i'], uv=w['uv'], targets=np.array((1500, 300)))
    sys.exit()

# ---------------------------------------------------------------- sprays
ATLAS = json.load(open(f'{W}/atlas.json')); SH = np.load(f'{W}/shapes.npz')
def shape(name, rows):
    """a card cut to its picture: left edge, stem and right edge at every height, and how far each stands out"""
    a, z = SH[name + '_a'], SH[name + '_z']; h, w = a.shape; x0, x1, y0, y1 = ATLAS[name]['rect']; X = x0 + (np.arange(w) + 0.5) / w * (x1 - x0); Y = y1 - (np.arange(h) + 0.5) / h * (y1 - y0); out = []
    lo, hi = np.full(h, 1e9), np.full(h, -1e9)
    for r in range(h):
        q = np.where(a[r] > 0.12)[0]
        if len(q): lo[r], hi[r] = X[q[0]], X[q[-1]]
    ys = np.where(hi > -1e8)[0]; ya, yb = Y[ys[-1]], Y[ys[0]]; ks = np.linspace(ya, yb, rows + 1); half = (yb - ya) / rows; pad = (x1 - x0) * 0.01
    L, R = [], []
    for y in ks: m = np.abs(Y - y) <= half * 0.75; L.append(lo[m].min() - pad); R.append(hi[m].max() + pad)
    for k, y in enumerate(ks):
        for x in (L[k], 0.0, R[k]):
            g = a * np.exp(-((X[None, :] - x) / (0.16 * (x1 - x0))) ** 2 - ((Y[:, None] - y) / (0.16 * (y1 - y0))) ** 2); zz = (g * z).sum() / (g.sum() + 1e-9); out.append([x, y, zz])
    out = np.array(out); ax, ay, aw, ah = ATLAS[name]['at']; uv = np.stack([ax + (out[:, 0] - x0) / (x1 - x0) * aw, ay + (y1 - out[:, 1]) / (y1 - y0) * ah], 1); return dict(p=out, uv=uv, rows=rows)
SPR = [n for n in ATLAS if 'rect' in ATLAS[n]]; SIZE = {n: (lambda a, r: np.sqrt(a.mean() * (r[1] - r[0]) * (r[3] - r[2])))(SH[n + '_a'], ATLAS[n]['rect']) for n in SPR}
BOX = {n: np.sqrt((ATLAS[n]['rect'][1] - ATLAS[n]['rect'][0]) * (ATLAS[n]['rect'][3] - ATLAS[n]['rect'][2])) for n in SPR}

def openness(P, A, k=1.0):
    """how much of the sky every spray sees through the rest of the crown"""
    lo, hi = P.min(0) - 0.5, P.max(0) + 0.5; c = max((hi - lo).max() / 34, 0.12); dim = np.ceil((hi - lo) / c).astype(int) + 1; V = np.zeros(dim); g = ((P - lo) / c).astype(int); np.add.at(V, tuple(g.T), A / c ** 3)
    for ax in range(3): V = (np.roll(V, 1, ax) + 2 * V + np.roll(V, -1, ax)) / 4
    n = 56; i = np.arange(n) + 0.5; y = 1 - 1.35 * i / n; th = i * 2.39996; D = np.stack([np.cos(th) * np.sqrt(1 - y * y), y, np.sin(th) * np.sqrt(1 - y * y)], 1); wt = 0.35 + 0.65 * np.clip(y, 0, 1); ao = np.zeros(len(P))
    for d, w in zip(D, wt):
        tau = np.zeros(len(P))
        for s in np.arange(1.0, 40): q = ((P + d * s * c - lo) / c).astype(int); ok = ((q >= 0) & (q < dim)).all(1); tau[ok] += V[tuple(q[ok].T)] * c * 0.5 * k
        ao += w * np.exp(-tau)
    ao /= wt.sum(); return ao
def fewer(P, n, seed=0):
    """n places that stand for all of them: (members, how many each stands for)"""
    r = np.random.default_rng(seed); C = P[r.choice(len(P), n, replace=False)]
    for _ in range(12):
        l = np.empty(len(P), int)
        for a in range(0, len(P), 512): l[a:a + 512] = ((P[a:a + 512, None] - C[None]) ** 2).sum(2).argmin(1)
        for k in range(n):
            if (l == k).any(): C[k] = P[l == k].mean(0)
    pick, cnt = [], []
    for k in range(n):
        q = np.where(l == k)[0]
        if len(q): pick.append(q[((P[q] - C[k]) ** 2).sum(1).argmin()]); cnt.append(len(q))
    return np.array(pick), np.array(cnt)
def quat(R):
    """rotation matrices to quaternions (x, y, z, w)"""
    m = R; q = np.empty((len(m), 4)); t = np.stack([m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2], m[:, 1, 1] - m[:, 0, 0] - m[:, 2, 2], m[:, 2, 2] - m[:, 0, 0] - m[:, 1, 1], m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]], 1); k = t.argmax(1)
    for j in range(len(m)):
        M = m[j]; s = np.sqrt(max(1 + t[j, k[j]], 1e-9)) * 2
        q[j] = {0: [s / 4, (M[0, 1] + M[1, 0]) / s, (M[0, 2] + M[2, 0]) / s, (M[2, 1] - M[1, 2]) / s], 1: [(M[0, 1] + M[1, 0]) / s, s / 4, (M[1, 2] + M[2, 1]) / s, (M[0, 2] - M[2, 0]) / s], 2: [(M[0, 2] + M[2, 0]) / s, (M[1, 2] + M[2, 1]) / s, s / 4, (M[1, 0] - M[0, 1]) / s], 3: [(M[2, 1] - M[1, 2]) / s, (M[0, 2] - M[2, 0]) / s, (M[1, 0] - M[0, 1]) / s, s / 4]}[k[j]]
    return unit(q)

PLANTS = {}
def crown(pos, S):
    """away from the middle of the crown, softly: the way light sees a mass of leaves rather than one leaf"""
    lo, hi = np.percentile(pos, 3, axis=0), np.percentile(pos, 97, axis=0); c = (lo + hi) / 2; c[1] = lo[1] + (hi[1] - lo[1]) * 0.38; r = (hi - lo) / 2 + 1e-6; return c, r
def sprays(M, names, S, boost=1.0):
    """placements of a tree's twigs turned into placements of pictures: position, turn, size, picture"""
    s = np.cbrt(np.abs(np.linalg.det(M[:, :, :3]))); R = M[:, :, :3] / s[:, None, None]; return dict(pos=M[:, :, 3] * S, q=quat(R), s=s * S * boost, k=names)
def cards(sp, ao, c, r, tall):
    d = np.hypot(sp['pos'][:, 0], sp['pos'][:, 2]); return dict(pos=sp['pos'], q=sp['q'], s=sp['s'], k=np.array([SPR.index(n) for n in sp['k']]), ao=ao, sway=np.clip(d / (r[[0, 2]].max() * 1.15), 0, 1))
def wooden(m, c, r, H, ao_of=None):
    p = m['p']; m['ao'] = np.clip(ao_of(p) if ao_of else np.ones(len(p)), 0, 1) * np.clip(0.55 + 0.45 * np.clip((p[:, 1] + 0.1) / 0.9, 0, 1), 0, 1); m['sway'] = np.clip(np.hypot(p[:, 0], p[:, 2]) / (r[[0, 2]].max() * 1.15), 0, 1) * np.clip(p[:, 1] / (H * 0.25), 0, 1); return m

BOUGH = {'spray': ['firbough'], 'ash': ['ashbough_0', 'ashbough_1'], 'laurel': ['laurelbough_0', 'laurelbough_1']}
def heavier(s2, mid, g, l):
    """sprays that each stand for several: larger, their middles where they were, and of a whole bough and not of one twig"""
    s = s2['s'] * g; k = s2['k'].copy().astype('<U20')
    if l:
        for j, n in enumerate(s2['k']):
            if g[j] > 1.3: b = BOUGH[n.split('_')[0]]; k[j] = b[j % len(b)]; s[j] *= SIZE[n] / SIZE[k[j]]
    up = np.array([rot(q, np.array([0, 0.5 * BOX[n], 0])) for q, n in zip(s2['q'], k)]); return dict(pos=mid - up * s[:, None], q=s2['q'], s=s, k=k)
def tree(name, src, S, kinds, bark, tile, n1, n2, trunk, grow=1.0, dens=1.0, branch=0.32, cuts=(260, 60, 10)):
    t = T[src]; M = t['M']; names = []; f = np.empty(len(M)); seen = {}
    for j, k in enumerate(t['type']):
        nm = kinds[k][seen.get(k, 0) % len(kinds[k])]; seen[k] = seen.get(k, 0) + 1; names.append(nm); q = np.ptp(t['types'][k]['p'], axis=0); f[j] = np.sqrt(q[0] * q[1]) / BOX[nm] * grow
    names = np.array(names); sp = sprays(M, names, S); sp['s'] = sp['s'] * f
    # (a trunk's foot stands at the origin)
    tr = [w for w in t['wood'] if w['mat'] == trunk][0]; foot = tr['p'][tr['p'][:, 1] < tr['p'][:, 1].min() + 0.25].mean(0) * S; foot[1] = 0; sp['pos'] = sp['pos'] - foot
    mid = sp['pos'] + np.array([rot(q, np.array([0, 0.5 * BOX[n], 0])) for q, n in zip(sp['q'], names)]) * sp['s'][:, None]
    area = (sp['s'] * np.array([SIZE[n] for n in names])) ** 2; ao = openness(mid, area, dens); c, r = crown(mid, S); H = float((mid[:, 1]).max())
    look = lambda P: np.array([ao[((mid - p) ** 2).sum(1).argmin()] if ((mid - p) ** 2).sum(1).min() < (0.09 * H) ** 2 else 0.9 for p in P])
    br = sorted([b for w in t['wood'] if w['mat'] != trunk for b in spines(w, branch)], key=lambda b: -b[2] * b[1].max() ** 0.5); lods = []
    for l in range(3):
        if l == 0: idx = np.arange(len(M)); g = np.ones(len(M))
        else: idx, cnt = fewer(mid, (0, n1, n2)[l], l); g = np.minimum(np.sqrt(cnt * (0.72 if l == 1 else 0.62)), (0, 2.3, 4.6)[l]); g = np.maximum(g, 1)
        s2 = {k: sp[k][idx] for k in ('pos', 'q', 's', 'k')}
        s2 = heavier(s2, mid[idx], g, l)
        if os.path.exists(f'{W}/cut_{src}_{l}.npz'): d = np.load(f'{W}/cut_{src}_{l}.npz'); wood = [dict(p=d['p'].astype(float) * S - foot, n=d['n'].astype(float), uv=d['uv'].astype(float) * {'ash': 2.09, 'fig': 3.97, 'olive': 3.28}[src] * S / tile, i=d['i'].astype(int))]; wood[0]['p'][:, 1] -= np.clip(0.12 - wood[0]['p'][:, 1], 0, 1) * 1.5
        else: wood = [pole(tr, S, (20, 9, 4)[l], (15, 7, 4)[l], tile)]; wood[0]['p'] -= foot
        near = lambda P: np.sqrt(((mid[idx] - P) ** 2).sum(1)).min()
        for pts, rad, L in br[:cuts[l]]:
            if rad.max() * S < 0.06 and max(near(pts[0] * S - foot), near(pts[-1] * S - foot)) > (0.055, 0.075, 0.1)[l] * H: continue
            k = [slice(None), slice(None, None, 2), slice(None, None, max(1, len(pts) - 1))][l]; wood.append(tube(pts[k] * S - foot, np.maximum(rad[k] * S, 0.004), (5 if rad.max() * S > 0.04 else 3, 3, 3)[l], tile))
        w = wooden(merge(wood), c, r, H, lambda P: look(P) * (1 - 0.5 * np.clip((P[:, 1] / H - 0.35) / 0.25, 0, 1))); lods.append(dict(cards=cards(s2, ao[idx], c, r, H), rows=(2, 1, 1)[l], wood=w))
    PLANTS[name] = dict(h=H, r=float(np.percentile(np.hypot(mid[:, 0], mid[:, 2]), 97)), c=c, e=r, bark=bark, lods=lods)
def rot(q, v): u = q[:3]; return v + 2 * np.cross(u, np.cross(u, v) + q[3] * v)

SP = [f'spray_{k}' for k in range(2)]; FIRK = lambda n: {k: [SP[k % 2], SP[(k + 1) % 2]] for k in range(n)}
tree('fir0', 'fir_a', 1.62, FIRK(4), 0, 1.3, 620, 120, 'fir_tree_01_trunk_a', 1.12)
tree('fir1', 'fir_b', 1.75, FIRK(7), 0, 1.3, 430, 90, 'fir_tree_01_trunk_b', 1.12)
tree('fir2', 'fir_c', 1.85, FIRK(5), 0, 1.3, 210, 60, 'fir_tree_01_trunk_c', 1.35)
AS = [f'ash_{k}' for k in range(2)]; LA = [f'laurel_{k}' for k in range(2)]
tree('ash', 'ash', 3.9, {k: [AS[k % 2], AS[(k + 1) % 2]] for k in range(4)}, 1, 1.1, 760, 130, 'tree_small_02_trunk', 1.45, branch=0.2)
tree('laurel', 'fig', 2.8, {k: [LA[k % 2], LA[(k + 1) % 2]] for k in range(3)}, 1, 1.1, 330, 100, 'island_tree_01', 1.35, branch=0.3)
tree('gnarl', 'olive', 2.6, {k: [LA[k % 2], AS[(k + 1) % 2]] for k in range(3)}, 1, 1.1, 190, 64, 'island_tree_02', 1.4, branch=0.3)

# ---- young firs: tiers of boughs round a stem, long at the ground and short at the top, each hanging a little.
# (The scanned saplings carry some sixty sprays apiece: a pole with a few flags on it, from any distance.)
def youngfir(name, H, reach, tiers, n1, n2, seed):
    r = np.random.default_rng(seed); pos, q, s, k = [], [], [], []; lean = r.normal(0, 0.025, 2); stem = lambda y: np.array([lean[0] * y * y / H, y, lean[1] * y * y / H])
    def add_(at, out, up, L):
        y = unit(out); z = unit(np.cross(np.cross(y, up), y)); pos.append(at); q.append(np.stack([np.cross(y, z), y, z], 1)); s.append(L); k.append(SP[len(s) % len(SP)])
    for t in range(tiers):
        u = (t + r.uniform(-0.25, 0.25)) / tiers; y = H * (0.05 + 0.9 * max(u, 0) ** 0.8); L = reach * (1 - max(u, 0)) ** 0.75 + 0.28; n = 6 if u < 0.7 else 5; a0 = r.uniform(0, 6.28)
        for j in range(n):
            a = a0 + (j + r.normal(0, 0.14)) / n * 6.283; l = L * r.uniform(0.72, 1.12); d = np.array([np.cos(a), -0.28 + 0.75 * max(u, 0) + r.normal(0, 0.07), np.sin(a)]); side = np.array([-np.sin(a), 0, np.cos(a)])
            # two sprays to a bough, turned about it like the leaves of an open book, so that it has a side from every side
            for e in (-1, 1): add_(stem(y) + unit(d) * l * 0.04, d + side * e * 0.16, np.array([0, 1, 0]) + side * e * r.uniform(0.45, 0.8), l * r.uniform(0.85, 1.0))
    for j in range(4): a = j * 1.6; add_(stem(H * 0.93), np.array([np.cos(a) * 0.25, 1, np.sin(a) * 0.25]), np.array([np.cos(a), 0, np.sin(a)]), 0.09 * H * (1.25 if j == 0 else 0.8))
    sp = dict(pos=np.array(pos), q=quat(np.array(q)), s=np.array(s) / 1.85, k=np.array(k)); mid = sp['pos'] + np.array([rot(a, np.array([0, 0.5 * BOX[b], 0])) for a, b in zip(sp['q'], k)]) * sp['s'][:, None]
    area = (sp['s'] * SIZE['spray_0']) ** 2; ao = openness(mid, area, 1.0); c, e = crown(mid, 1); lods = []
    for l in range(3):
        if l == 0: idx = np.arange(len(mid)); g = np.ones(len(mid))
        else: idx, cnt = fewer(mid, (0, n1, n2)[l], l); g = np.maximum(1, np.minimum(np.sqrt(cnt * 0.8), 3.4))
        s2 = heavier({a: sp[a][idx] for a in sp}, mid[idx], g, l); m = (9, 5, 3)[l]; y = np.linspace(-0.05, 0.97, m) * H
        lods.append(dict(cards=cards(s2, ao[idx], c, e, H), rows=(2, 1, 1)[l], wood=wooden(tube(np.array([stem(v) for v in y]), np.linspace(0.011, 0.002, m) * H + 0.012 * np.exp(-np.linspace(0, 1, m) * 14) * H, (7, 4, 3)[l], 0.8), c, e, H, lambda p: 0.35 + 0.4 * np.clip(p[:, 1] / H, 0, 1))))
    PLANTS[name] = dict(h=H, r=float(np.percentile(np.hypot(mid[:, 0], mid[:, 2]), 97)), c=c, e=e, bark=0, lods=lods)
youngfir('young0', 6.1, 1.75, 15, 58, 20, 61); youngfir('young1', 3.9, 1.35, 11, 46, 16, 62)

# ---- conifers grown and not scanned. The three scanned firs are of an age and of a shape, and a wood of nothing else is
# a plantation; what makes an old one is the difference: giants with broken heads that stand out over all the others,
# spruces clothed to the ground, dead poles, and on the wind's edge pines that lean and carry their green in flat shelves.
# Every bough is a line that leaves the stem at some slope and sags; sprays sit along it to both sides, and hang.
def grown(name, H, seed, boughs, lean=(0.0, 0.0), girth=0.012, n1=300, n2=80, bark=0, tip=True, spray=1.2, hang=0.35, r0=None, loose=0.12):
    r = np.random.default_rng(seed); pos, q, s, k = [], [], [], []; stem = lambda y: np.array([lean[0] * (y / H) ** 1.7 * H, y, lean[1] * (y / H) ** 1.7 * H])
    def add_(at, out, up, L):
        y = unit(out); z = unit(np.cross(np.cross(y, up), y)); pos.append(at); q.append(np.stack([np.cross(y, z), y, z], 1)); s.append(L); k.append(SP[len(s) % len(SP)])
    lines = []
    for y, a, l, rise, sag, full in boughs(r):
        side = np.array([-np.sin(a), 0, np.cos(a)]); go = np.array([np.cos(a), 0, np.sin(a)]); bend = r.normal(0, 0.12); path = lambda t: stem(y) + go * l * t + side * bend * l * t * t + np.array([0, (rise * t - sag * t * t + 0.35 * sag * t ** 3) * l, 0]); lines.append(([path(t) for t in np.linspace(0, 0.94, 5)], (0.006 + 0.0095 * l ** 0.9) * (1 if full else 3.2), l))
        if not full: continue
        n = int(max(2, round(full * l / (spray * 0.36))))
        for j in range(n):
            # (none against the stem: no light gets there, and one sees in between the boughs to the wood)
            t = 0.2 + 0.8 * ((j + r.uniform(0.2, 0.8)) / n) ** 0.8; e = 1 if j % 2 else -1; along = unit(path(min(t + 0.05, 1.05)) - path(t - 0.05)); big = spray * r.uniform(0.7, 1.15) * (1.0 - 0.25 * t) * min(1, 0.55 + 0.18 * l)
            add_(path(t), along * 0.75 + side * e * r.uniform(0.45, 0.95) + np.array([0, -hang * r.uniform(0.3, 1.2), 0]), np.array([0, 1, 0]) + side * e * r.uniform(-0.25, 0.5) + r.normal(0, loose, 3), big)
        add_(path(0.92), unit(path(1.0) - path(0.85)) + np.array([0, -hang * 0.25, 0]), np.array([0, 1, 0]) + side * r.normal(0, 0.3), spray * min(1, 0.5 + 0.15 * l))
    if tip:
        # (one thin leader, and the last boughs lie close to it: a tuft at the very top is a ball on a stick)
        for j in range(3): a = j * 2.1; add_(stem(H * (0.955 if j else 0.965)), np.array([np.cos(a) * 0.16 * j, 1, np.sin(a) * 0.16 * j]), np.array([np.cos(a), 0, np.sin(a)]), 0.75 if j == 0 else 0.6)
    has = len(pos) > 0; lods = []; R0 = girth * H if r0 is None else r0
    if has:
        sp = dict(pos=np.array(pos), q=quat(np.array(q)), s=np.array(s) / 1.85, k=np.array(k)); mid = sp['pos'] + np.array([rot(a, np.array([0, 0.5 * BOX[b], 0])) for a, b in zip(sp['q'], k)]) * sp['s'][:, None]; area = (sp['s'] * SIZE['spray_0']) ** 2; ao = openness(mid, area, 1.0); c, e = crown(mid, 1)
    else: c, e = np.array([0, H * 0.5, 0]), np.array([1.5, H * 0.5, 1.5])
    lines.sort(key=lambda b: -b[2]); top = 0.985 if tip else 1.0
    for l in range(3):
        m = (16, 7, 4)[l]; y = np.r_[-0.05, np.linspace(0, 1, m - 1) ** 1.5 * top] * H; u = np.clip(y / H, 0, 1); rad = R0 * ((1 - u) ** 0.85 * 0.9 + (0.03 if tip else 0.3)) + R0 * 0.75 * np.exp(-np.clip(y, 0, None) / (1.3 * R0 + 0.3)); wood = [tube(np.array([stem(max(v, 0)) + [0, min(v, 0), 0] for v in y]), rad, (11, 6, 4)[l], 1.3)]
        for pts, rr, L in lines[:(400, 70, 12)[l]]: p = np.array(pts)[[[0, 1, 2, 4], [0, 2, 4], [0, 4]][l]]; wood.append(tube(p, rr * np.linspace(1, 0.22, len(p)) * (1, 1.1, 1.3)[l], 3, 1.3))
        near = (lambda P: np.array([ao[((mid - p) ** 2).sum(1).argmin()] if ((mid - p) ** 2).sum(1).min() < (0.07 * H) ** 2 else 0.85 for p in P])) if has else (lambda P: np.full(len(P), 0.95)); w = wooden(merge(wood), c, e, H, near)
        if not has: lods.append(dict(wood=w)); continue
        if l == 0: idx = np.arange(len(mid)); g = np.ones(len(mid))
        else: idx, cnt = fewer(mid, (0, n1, n2)[l], l); g = np.maximum(1, np.minimum(np.sqrt(cnt * 0.75), (0, 2.4, 4.4)[l]))
        lods.append(dict(cards=cards(heavier({a: sp[a][idx] for a in sp}, mid[idx], g, l), ao[idx], c, e, H), rows=(2, 1, 1)[l], wood=w))
    far = mid if has else np.concatenate([np.array(p) for p, _, _ in lines]); PLANTS[name] = dict(h=H, r=float(np.percentile(np.hypot(far[:, 0], far[:, 2]), 97)), c=c, e=e, bark=bark, lods=lods)
# clothed to the ground, every shelf a little lower at its end than where it leaves the stem
def spruce(H, reach, tiers, foot=0.04, ragged=0.16):
    def f(r):
        for t in range(tiers):
            u = (t + r.uniform(-0.35, 0.35)) / tiers; u = min(max(u, 0), 1); y = H * (foot + (0.975 - foot) * u ** 0.92); n = 6 if u < 0.7 else 5; a0 = t * 2.4 + r.uniform(0, 0.8)
            for j in range(n):
                if r.random() < 0.07: continue
                yield y + r.normal(0, 0.012) * H, a0 + (j + r.normal(0, 0.18)) / n * 6.283, (reach * (1 - u) ** 0.8 * (0.86 + 0.14 * min(1, u * 6)) + 0.45) * r.uniform(1 - 2 * ragged, 1 + ragged), 0.42 * u - 0.1 + r.normal(0, 0.05), 0.42 - 0.3 * u, 1.0
    return f
# old: bare for a third of its height, then limbs of every length, whole sides of it gone, and a head that has broken and grown on
def giant(H, reach, seed):
    s = np.random.default_rng(seed); gone = [(s.uniform(0.38, 0.85), s.uniform(0, 6.28)) for _ in range(5)]
    def f(r):
        for j in range(165):
            u = 0.36 + 0.61 * r.uniform(0, 1) ** 0.85; a = j * 2.39996 + r.normal(0, 0.35)
            if any(abs(u - g) < 0.07 and np.cos(a - b) > 0.1 for g, b in gone): continue
            wide = np.interp(u, [0.34, 0.5, 0.72, 0.88, 0.97], [0.55, 0.95, 1.0, 0.72, 0.4]); yield H * u, a, reach * wide * r.uniform(0.45, 1.15) + 0.4, 0.6 * (u - 0.45) + r.normal(0.05, 0.12), 0.3, 1.25
        for j in range(4): yield H * r.uniform(0.18, 0.33), r.uniform(0, 6.28), r.uniform(0.8, 1.9), -0.15, 0.3, 0.7
    return f
# few limbs, long and rising, and the green in shelves at the ends of them, combed over to the side the wind goes
def shore(H, reach, seed, to):
    def f(r):
        for j in range(19):
            u = 0.42 + 0.56 * (j + r.uniform(0, 0.6)) / 19; a = j * 2.39996 + r.normal(0, 0.3); lee = 1 + 0.45 * np.cos(a - to); l = reach * lee * np.interp(u, [0.42, 0.6, 0.98], [0.75, 1.0, 0.62]) * r.uniform(0.7, 1.1)
            yield H * u, a, l, 0.3 + r.normal(0, 0.08), 0.3, 0.9
            for e in (-1, 1): yield H * u + 0.1 * l, a + e * r.uniform(0.25, 0.5), l * r.uniform(0.62, 0.95), 0.28, 0.24, 1.5
    return f
def dead(H):
    def f(r):
        for j in range(34):
            u = 0.22 + 0.76 * r.uniform(0, 1) ** 0.8; yield H * u, j * 2.4 + r.normal(0, 0.5), (0.5 + 3.6 * r.uniform(0, 1) ** 1.8) * (1.15 - 0.75 * u), 0.05 + r.normal(0, 0.2), r.uniform(0.0, 0.6), 0
    return f
grown('spruce0', 31.0, 71, spruce(31.0, 5.0, 40), spray=1.6, hang=0.45, girth=0.012, n1=360, n2=90)
grown('spruce1', 19.0, 72, spruce(19.0, 3.9, 27, ragged=0.2), spray=1.4, hang=0.4, girth=0.012, lean=(0.02, -0.015), n1=200, n2=60)
grown('giant', 43.0, 73, giant(43.0, 6.6, 5), spray=1.6, hang=0.75, girth=0.0125, lean=(0.03, 0.02), n1=380, n2=100, loose=0.42)
grown('shore0', 12.5, 74, shore(12.5, 4.9, 6, 0.0), spray=1.2, hang=0.12, loose=0.4, girth=0.016, lean=(0.24, 0.05), n1=200, n2=60)
grown('snag', 21.0, 76, dead(21.0), tip=False, girth=0.0125, bark=0, lean=(0.02, 0.01))
grown('shore1', 16.5, 75, shore(16.5, 5.4, 8, 0.4), spray=1.3, hang=0.12, loose=0.4, girth=0.0135, lean=(0.13, -0.05), n1=200, n2=60)

# ---- bushes: boughs out of one root, leaning every way. The skirt of the forest's edge.
def bush(name, pics, n, R, H, size, seed, spread_=1.0):
    r = np.random.default_rng(seed); pos, q, s, k = [], [], [], []
    for j in range(n):
        u = (j + 0.5) / n; el = np.arcsin(np.clip(1 - 1.02 * u, -0.05, 1)) if n > 4 else 0.8; az = j * 2.39996 + r.normal(0, 0.3); d = np.array([np.cos(az) * np.cos(el), np.sin(el), np.sin(az) * np.cos(el)]); inner = r.uniform(0.25, 0.8) ** 0.7
        at = d * [R, H, R] * inner * r.uniform(0.85, 1.1); at[1] = max(at[1], 0.05)
        y = unit(d * [1, 0.9, 1] + [0, 0.45, 0] + r.normal(0, 0.28, 3)); z = unit(np.cross(np.cross(y, d + [0, 0.8, 0] + r.normal(0, 0.35, 3)), y)); x = np.cross(y, z); pos.append(at - y * size * 0.3); q.append(np.stack([x, y, z], 1)); s.append(size * r.uniform(0.75, 1.2)); k.append(pics[j % len(pics)])
    sp = dict(pos=np.array(pos), q=quat(np.array(q)), s=np.array(s) / np.array([BOX[x] for x in k]), k=np.array(k)); mid = sp['pos'] + np.array([rot(a, np.array([0, 0.5 * BOX[b], 0])) for a, b in zip(sp['q'], k)]) * sp['s'][:, None]
    area = (sp['s'] * np.array([SIZE[x] for x in k])) ** 2; ao = openness(mid, area, 0.8); c, e = crown(mid, 1); lods = []
    for l in range(3):
        if l == 0: idx = np.arange(n); g = np.ones(n)
        else: idx, cnt = fewer(mid, max(5, n // (3, 9)[l - 1]), l); g = np.maximum(1, np.sqrt(cnt * 0.7))
        s2 = heavier({a: sp[a][idx] for a in sp}, mid[idx], g, l)
        stems = [tube(np.array([[0, -0.1, 0], m * [0.45, 0.5, 0.45], m]), np.array([0.018, 0.012, 0.006]) * R, 3, 0.5) for m in mid[: (14, 4, 1)[l]]]
        lods.append(dict(cards=cards(s2, ao[idx], c, e, H), rows=(2, 1, 1)[l], wood=wooden(merge(stems), c, e, H)))
    PLANTS[name] = dict(h=float(mid[:, 1].max()), r=float(R), c=c, e=e, bark=1, lods=lods)
bush('bush0', LA, 74, 1.25, 1.9, 0.95, 3); bush('bush1', AS, 80, 1.15, 1.5, 0.8, 4); bush('bush2', LA + AS[:1], 44, 0.75, 1.0, 0.62, 5)

# ---------------------------------------------------------------- fronds: palms, tree ferns, cycads, big ferns
def sweep(name, spine, segs, width=1.0, fold=0.2, up=(0, 1, 0), cols=3, roll=0.0, ao=(0.4, 1.0)):
    """a photographed frond laid along a curve"""
    x0, x1, y0, y1 = ATLAS[name]['rect']; ax, ay, aw, ah = ATLAS[name]['at']; sh = shape(name, segs); L = y1 - y0; t = np.clip((sh['p'][::3, 1] - y0) / L, 0, 1); C = np.array([spine(q) for q in t]); e = 1e-3; d = unit(np.array([spine(min(q + e, 1)) - spine(max(q - e, 0)) for q in t])); s = unit(np.cross(d, np.array(up, float))); n = np.cross(s, d)
    s, n = s * np.cos(roll) + n * np.sin(roll), n * np.cos(roll) - s * np.sin(roll); P, N, Tn, U, I, AO, FL = [], [], [], [], [], [], []
    ln = np.linalg.norm(np.diff(np.array([spine(q) for q in np.linspace(0, 1, 20)]), axis=0), axis=1).sum(); k = ln / L * width; xs = (0, 1, 2) if cols == 3 else (0, 2)
    for j in range(segs + 1):
        for c in xs:
            x = sh['p'][j * 3 + c][0]; P.append(C[j] + s[j] * x * k - n[j] * abs(x) * k * fold); m = unit(n[j] + s[j] * np.sign(x) * fold); N.append(m); Tn.append(unit(s[j] - n[j] * np.sign(x) * fold)); U.append(sh['uv'][j * 3 + c]); AO.append(ao[0] + (ao[1] - ao[0]) * t[j]); FL.append(t[j])
    w = len(xs)
    for j in range(segs):
        for c in range(w - 1): a = j * w + c; I += [[a, a + 1, a + w], [a + 1, a + w + 1, a + w]]
    return dict(p=np.array(P), n=np.array(N), t=np.array(Tn), uv=np.array(U), i=np.array(I), ao=np.array(AO), sway=np.array(FL), ph=np.full(len(P), rng.random()))
def leaves(ms):
    ms = [m for m in ms if m is not None]; o = np.cumsum([0] + [len(m['p']) for m in ms]); return {**{k: np.concatenate([m[k] for m in ms]) for k in ('p', 'n', 't', 'uv', 'ao', 'sway', 'ph')}, 'i': np.concatenate([m['i'] + a for m, a in zip(ms, o)])}
def arch(o, az, L, rise, droop):
    o = np.array(o, float); return lambda t: o + np.array([np.cos(az) * np.cos(rise) * L * t * (1 - 0.18 * droop * t * t), np.sin(rise) * L * t - droop * L * 0.62 * t ** 2.1, np.sin(az) * np.cos(rise) * L * t * (1 - 0.18 * droop * t * t)])
def rosette(name, pic, trunk, crownf, segs, h, r, bark=2, tile=0.55, dead=None):
    lods = []
    for l in range(3):
        fr = crownf(l); fs = [sweep(pic, *a, **k) for a, k in fr]; w = trunk(l); p = np.concatenate([f['p'] for f in fs]); c, e = crown(p, 1); neck = lambda P: 1 - 0.65 * np.clip(1 - (w['p'][:, 1].max() - P[:, 1]) / (0.35 * w['p'][:, 1].max() + 0.1), 0, 1)
        lods.append(dict(leaf=leaves(fs), wood=wooden(w, c, e, h, neck) if w is not None else None))
    PLANTS[name] = dict(h=h, r=r, c=c, e=e, bark=bark, lods=lods)

def palm(name, H, n, L, seed, lean):
    r = np.random.default_rng(seed); az0 = r.uniform(0, 6.28); bow = lambda t: np.array([np.cos(az0) * lean * t ** 1.8, H * t, np.sin(az0) * lean * t ** 1.8]); top = bow(1.0); spec = []
    for j in range(n):
        u = (j + 0.5) / n; az = j * 2.39996 + r.normal(0, 0.12); rise = 1.32 - 1.75 * u ** 0.9 + r.normal(0, 0.08); spec.append((az, L * r.uniform(0.88, 1.08) * (0.72 + 0.28 * min(1, u * 3.5)), rise, 0.32 + 0.55 * u + r.normal(0, 0.05), r.normal(0, 0.25), u))
    def trunk(l):
        k = (11, 5, 4)[l]; t = np.r_[-0.02, np.linspace(0, 1, k - 1) ** 1.7] if l < 2 else np.array([-0.02, 0.07, 0.55, 1]); rad = 0.15 + 0.10 * np.exp(-np.clip(t, 0, 1) * H / 0.3) + 0.05 * np.exp(-(1 - t) * H / 0.5); pts = np.array([bow(max(q, 0)) for q in t]); pts[0, 1] = -0.3; return tube(pts, rad, (10, 6, 4)[l], 0.7)
    def crownf(l):
        out = []
        for j, (az, ll, rise, dr, ro, u) in enumerate(spec):
            if l == 1 and j % 5 == 4 or l == 2 and j % 2: continue
            g = (1, 1.1, 1.5)[l]; out.append(((arch(top + [0, 0.1 - 0.35 * u, 0], az, ll, rise, dr), (9, 5, 3)[l]), dict(width=g, fold=0.42 - 0.12 * l, cols=3, roll=ro, ao=(0.28 + 0.2 * (1 - u), 1.0 - 0.35 * u))))
        return out
    rosette(name, 'palm', trunk, crownf, 9, H + 2.0, L * 0.85)
palm('palm0', 9.5, 30, 4.1, 21, 1.5); palm('palm1', 13.0, 32, 4.4, 22, 2.6); palm('palm2', 3.2, 22, 3.2, 23, 0.25)

def treefern(name, H, n, L, seed, lean):
    r = np.random.default_rng(seed); az0 = r.uniform(0, 6.28); bow = lambda t: np.array([np.cos(az0) * lean * t ** 1.6, H * t, np.sin(az0) * lean * t ** 1.6]); top = bow(1.0); spec = []
    for j in range(n):
        u = (j + 0.5) / n; spec.append((j * 2.39996 + r.normal(0, 0.12), L * r.uniform(0.85, 1.1) * (0.7 + 0.3 * min(1, u * 3)), 1.05 - 1.15 * u + r.normal(0, 0.07), 0.45 + 0.4 * u, r.normal(0, 0.16), u))
    def trunk(l):
        k = (8, 4, 3)[l]; t = np.r_[-0.02, np.linspace(0, 1, k - 1) ** 1.6]; rad = 0.1 + 0.08 * np.exp(-np.clip(t, 0, 1) * H / 0.25) + 0.05 * np.exp(-(1 - t) * H / 0.45); pts = np.array([bow(max(q, 0)) for q in t]); pts[0, 1] = -0.3; return tube(pts, rad, (9, 5, 4)[l], 0.7)
    def crownf(l):
        out = []
        for j, (az, ll, rise, dr, ro, u) in enumerate(spec):
            if l == 2 and j % 2: continue
            out.append(((arch(top + [0, 0.05 - 0.2 * u, 0], az, ll, rise, dr), (8, 4, 2)[l]), dict(width=(1, 1, 1.4)[l], fold=0.16, cols=3 if l < 2 else 2, roll=ro, ao=(0.3, 1.0 - 0.3 * u))))
        # last year's, hanging round the neck
        for j in range((7, 4, 0)[l]): out.append(((arch(top - [0, 0.25, 0], j * 1.9 + 0.4, L * r.uniform(0.45, 0.65), -0.75, 0.45), (4, 2, 2)[l]), dict(width=0.8, fold=0.2, roll=r.normal(0, 0.4), ao=(0.15, 0.4))))
        return out
    rosette(name, 'treefern', trunk, crownf, 8, H + 0.9, L * 0.9, bark=1)
treefern('fern0', 3.6, 19, 2.9, 31, 0.45); treefern('fern1', 5.8, 22, 3.2, 32, 1.0); treefern('fern2', 0.9, 18, 2.3, 33, 0.1)

def cycad(name, H, n, L, seed):
    r = np.random.default_rng(seed); spec = [(j * 2.39996 + r.normal(0, 0.1), L * r.uniform(0.85, 1.08), 1.35 - 1.75 * ((j + 0.5) / n) ** 0.85, 0.12 + 0.4 * (j + 0.5) / n, r.normal(0, 0.2), (j + 0.5) / n) for j in range(n)]
    def trunk(l): return tube(np.array([[0, -0.15, 0], [0.01, H * 0.5, 0], [0, H, 0]]), np.array([0.19, 0.2, 0.15]), (9, 6, 4)[l], 0.45)
    def crownf(l): return [((arch([0, H - 0.03, 0], az, ll, rise, dr), (6, 3, 2)[l]), dict(width=(1, 1.15, 1.7)[l], fold=0.4, cols=3 if l < 2 else 2, roll=ro, ao=(0.3, 1.0 - 0.25 * u))) for j, (az, ll, rise, dr, ro, u) in enumerate(spec) if l < 2 and (l == 0 or j % 4) or l == 2 and j % 2 == 0]
    rosette(name, 'cycad', trunk, crownf, 6, H + L * 0.8, L * 0.9, bark=1)
cycad('cycad0', 0.4, 36, 1.5, 41); cycad('cycad1', 0.85, 44, 1.75, 42)
def bracken(name, n, L, seed):
    r = np.random.default_rng(seed); spec = [(j / n * 6.283 + r.normal(0, 0.22), L * r.uniform(0.7, 1.1), r.uniform(0.75, 1.2), r.uniform(0.42, 0.75), r.normal(0, 0.2)) for j in range(n)]
    rosette(name, 'treefern', lambda l: None, lambda l: [((arch([np.cos(az) * 0.05, -0.03, np.sin(az) * 0.05], az, ll, rise, dr), (6, 3, 2)[l]), dict(width=(1, 1.1, 1.5)[l], fold=0.16, cols=3 if l < 1 else 2, roll=ro, ao=(0.25, 1.0))) for j, (az, ll, rise, dr, ro) in enumerate(spec) if l < 2 or j % 2 == 0], 6, L * 0.75, L * 0.85)
bracken('bracken0', 10, 1.25, 51); bracken('bracken1', 7, 0.85, 52)

# ---------------------------------------------------------------- small plants from their own leaves
def flat(meshes, tile, S, segs=3, cols=3, keep=1.0, fat=1.0, skip=lambda m, c: False):
    """every leaf of a scan as a small grid bent the way the leaf was"""
    ax, ay, aw, ah = ATLAS[tile]['at']; u0, v0, u1, v1 = ATLAS[tile]['crop']; out = []; allp = np.concatenate([m['p'] for m in meshes]) * S; H = allp[:, 1].max(); R = np.hypot(allp[:, 0], allp[:, 2]).max()
    for m in meshes:
        cut, seq, _ = scan.components(m); sizes = np.array([np.ptp(m['p'][c], axis=0).max() for c in cut]); lim = np.quantile(sizes, 1 - keep) if keep < 1 else 0
        for c, sz in zip(cut, sizes):
            if sz < lim or skip(m, c): continue
            p, uv = m['p'][c] * S, m['uv'][c]
            if len(c) < 3: continue
            mu = uv.mean(0); w, E = np.linalg.eigh((uv - mu).T @ (uv - mu)); a, b = E[:, 1], E[:, 0]; s, t = (uv - mu) @ a, (uv - mu) @ b; lo, hi = s.min(), s.max()
            if hi - lo < 1e-6: continue
            # the foot of a leaf is the end nearer the plant's middle
            if np.hypot(*p[s > hi - 0.1 * (hi - lo)].mean(0)[[0, 2]]) + p[s > hi - 0.1 * (hi - lo)].mean(0)[1] < np.hypot(*p[s < lo + 0.1 * (hi - lo)].mean(0)[[0, 2]]) + p[s < lo + 0.1 * (hi - lo)].mean(0)[1]: a = -a; s = -s; lo, hi = -hi, -lo
            q = (s - lo) / (hi - lo); wd = max(np.abs(t).max(), 1e-6); g = t / wd; n = int(np.clip(segs, 1, 6))
            basis = lambda q, g: np.stack([np.ones_like(q), q, q * q, q ** 3, g, g * q, g * q * q, g * g, g * g * q], 1); B = basis(q, g); K = np.linalg.solve(B.T @ B + 1e-4 * len(q) * np.eye(9) * np.array([0, 0.1, 1, 1, 0.1, 1, 1, 1, 1]), B.T @ p)
            ks = np.linspace(0, 1, n + 1); xs = (-1, 0, 1) if cols == 3 else (-1, 1); P, U = [], []; lim2 = []
            for k in ks:
                near = np.abs(q - k) <= 0.62 / n; e = t[near] if near.sum() > 1 else t; lim2.append((e.min() - 0.004, e.max() + 0.004))
            for k, (l, h) in zip(ks, lim2):
                for x in xs: tt = l if x < 0 else h if x > 0 else (l + h) / 2; P.append(basis(np.array([k]), np.array([tt / wd]))[0] @ K); U.append(mu + a * (lo + (hi - lo) * k) + b * tt)
            P, U = np.array(P), np.array(U); w_ = len(xs)
            if fat != 1: mid = P.mean(0); P = mid + (P - mid) * fat
            J = P.reshape(n + 1, w_, 3); V = U.reshape(n + 1, w_, 2); dl = np.gradient(J, axis=0) if n else J; dx = np.repeat((J[:, -1:] - J[:, :1]), w_, 1) if w_ == 2 else np.gradient(J, axis=1); N = unit(np.cross(dx, dl))
            # tangent: which way u grows
            du = np.repeat((V[:, -1:] - V[:, :1]), w_, 1); dv = np.gradient(V, axis=0); dt = du[..., 0] * dv[..., 1] - du[..., 1] * dv[..., 0]; dt = np.where(np.abs(dt) < 1e-9, 1e-9, dt); dxx = np.repeat((J[:, -1:] - J[:, :1]), w_, 1); Tn = unit((dxx * dv[..., 1:2] - dl * du[..., 1:2]) / dt[..., None]); Bn = unit((dl * du[..., 0:1] - dxx * dv[..., 0:1]) / dt[..., None])
            # (v runs down the picture and the normal maps count y upwards: the surface faces T x -B)
            N2 = unit(np.cross(Tn, -Bn)); I = []
            for j in range(n):
                for k in range(w_ - 1): z = j * w_ + k; I += [[z, z + 1, z + w_], [z + 1, z + w_ + 1, z + w_]]
            P = J.reshape(-1, 3); out.append(dict(p=P, n=N2.reshape(-1, 3), t=Tn.reshape(-1, 3), uv=np.stack([ax + (U[:, 0] - u0) / (u1 - u0) * aw, ay + (U[:, 1] - v0) / (v1 - v0) * ah], 1), i=np.array(I), ao=np.clip(0.35 + 0.65 * np.maximum(np.hypot(P[:, 0], P[:, 2]) / R, P[:, 1] / H) ** 0.7, 0, 1), sway=np.repeat(ks, w_) * 0.7 + 0.3 * np.clip(P[:, 1] / H, 0, 1), ph=np.full(len(P), rng.random())))
    return leaves(out)
def herb(name, asset, pick, tile, S, segs=(4, 2, 1), cols=(3, 2, 2), keep=(1, 0.7, 0.4), fat=(1, 1.15, 1.5), wood=None, bark=1, skip=lambda m, c: False, root=None):
    ms = [m for m in scan.load(PH, asset) if pick(m)]; foot = np.concatenate([m['p'] for m in ms]); foot = np.array([np.median(foot[:, 0]), foot[:, 1].min(), np.median(foot[:, 2])])
    ms = [dict(m, p=m['p'] - foot) for m in ms]; lods = []
    for l in range(3): f = flat(ms, tile, S, segs[l], cols[l], keep[l], fat[l], skip); f['ao'] = f['ao'] if root is None else root + (1 - root) * np.clip(f['p'][:, 1] / f['p'][:, 1].max() * 1.5, 0, 1) ** 0.9; c, e = crown(f['p'], 1); lods.append(dict(leaf=f, wood=None))
    P = lods[0]['leaf']['p']; PLANTS[name] = dict(h=float(P[:, 1].max()), r=float(np.hypot(P[:, 0], P[:, 2]).max()), c=c, e=e, bark=bark, lods=lods)
for k, x in enumerate('abcd'): herb(f'sword{k}', 'fern_02', lambda m: m['name'].endswith(x), 'fern_02', 1.15, segs=(5, 3, 2))
for k, x in enumerate('abd'): herb(f'willow{k}', 'shrub_02', lambda m: m['name'].endswith(x), 'shrub_02', 1.25, segs=(3, 2, 1), keep=(1, 0.75, 0.45), fat=(1, 1.2, 1.6))
for k, x in enumerate('bcd'): herb(f'money{k}', 'pachira_aquatica_01', lambda m: m['name'].endswith('_' + x) and 'bark' not in m['mat'], 'pachira_aquatica_01', (1.2, 1.35, 1.45)[k], segs=(3, 2, 1), keep=(1, 0.8, 0.5), fat=(1, 1.1, 1.45))
for k, x in enumerate(['tall_a', 'tall_b', 'medium_a']): herb(f'nettle{k}', 'nettle_plant', lambda m: x in m['name'], 'nettle_plant', 3.0, segs=(2, 1, 1))
for k, x in enumerate('abd'): herb(f'dock{k}', 'weed_plant_02', lambda m: f'_{x}_' in m['name'], 'weed_plant_02', 1.7, segs=(3, 2, 1))
for k, x in enumerate(['large_a', 'large_b', 'mid_a', 'tall_a', 'small_a']): herb(f'grass{k}', 'grass_medium_01', lambda m: x in m['name'], 'grass_medium_01', 1.5, segs=(3, 2, 1), cols=(2, 2, 2), keep=(1, 0.55, 0.3), fat=(1, 1.25, 1.6), root=0.12)
for k, x in enumerate('de'): herb(f'sedge{k}', 'grass_medium_02', lambda m: m['name'].endswith('_' + x), 'grass_medium_02', 1.7, segs=(4, 2, 1), cols=(2, 2, 2), keep=(1, 0.8, 0.5), fat=(1, 1.15, 1.5), root=0.12)
# (its flower spikes are left out: they were photographed as solid rods, and a flat card of one is a grey smear)
spike = lambda m, c: (lambda u: u[0] > 0.755 or u[1] > 0.915 or (u[0] > 0.61 and u[1] < 0.25))(m['uv'][c].mean(0))
for k, x in enumerate('ab'): herb(f'herb{k}', 'shrub_03', lambda m: m['name'].endswith('_' + x), 'shrub_03', 1.6, segs=(2, 1, 1), skip=spike)
# grass for the middle distance: its picture from the side, on cards that cross. Black at the foot, where no light gets in.
def tuft(name, pic, seed):
    x0, x1, y0, y1 = ATLAS[pic]['rect']; ax, ay, aw, ah = ATLAS[pic]['at']; lods = []
    for n, rows in ((3, 2), (2, 1), (2, 1)):
        r = np.random.default_rng(seed); ms = []
        for j in range(n):
            a = np.pi * j / n + r.normal(0, 0.12); d = np.array([np.cos(a), 0, np.sin(a)]); nn = np.array([-np.sin(a), 0, np.cos(a)]); o = nn * r.normal(0, 0.07); lean = nn * r.normal(0, 0.12); P, U, A = [], [], []
            for q in np.linspace(0, 1, rows + 1):
                for e in (0, 1): P.append(o + d * (x0 + (x1 - x0) * e) + np.array([0, y0 + (y1 - y0) * q - 0.015, 0]) + lean * q); U.append([ax + aw * e, ay + ah * (1 - q)]); A.append((0.12 if rows > 1 else 0.36) + (0.88 if rows > 1 else 0.64) * min(1, q * 1.7))
            k = len(P); ms.append(dict(p=np.array(P), n=np.tile(nn, (k, 1)), t=np.tile(d, (k, 1)), uv=np.array(U), i=np.array([t for q in range(rows) for t in ([2 * q, 2 * q + 1, 2 * q + 2], [2 * q + 1, 2 * q + 3, 2 * q + 2])]), ao=np.array(A), sway=np.repeat(np.linspace(0, 1, rows + 1), 2), ph=np.full(k, r.random())))
        lods.append(dict(leaf=leaves(ms), wood=None))
    PLANTS[name] = dict(h=y1, r=x1, c=np.array([0, -0.6, 0]), e=np.ones(3), bark=1, lods=lods)
tuft('tuft0', 'tuft_0', 5); tuft('tuft1', 'tuft_1', 6)
# the money trees' stems
for k, x in enumerate('bcd'):
    ms = scan.load(PH, 'pachira_aquatica_01'); lf = np.concatenate([m['p'] for m in ms if m['name'].endswith('_' + x) and 'bark' not in m['mat']]); foot = np.array([np.median(lf[:, 0]), lf[:, 1].min(), np.median(lf[:, 2])]); S = (1.2, 1.35, 1.45)[k]
    b = [m for m in ms if m['name'].endswith('_' + x) and 'bark' in m['mat']][0]; sp = spines(b, 0.05); low = min(p[:, 1].min() for p, _, _ in sp); drop = foot[1] - low; P = PLANTS[f'money{k}']
    for l in range(3):
        tb = [tube((p - foot) * S + [0, drop * S, 0], np.maximum(r * S, 0.004), (5, 4, 3)[l], 0.25) for p, r, L in sorted(sp, key=lambda q: -q[2])[:(20, 6, 1)[l]]]; P['lods'][l]['leaf']['p'][:, 1] += drop * S; P['lods'][l]['wood'] = wooden(merge(tb), P['c'], P['e'], P['h'])
    P['h'] += drop * S; P['c'][1] += drop * S

# ---------------------------------------------------------------- what lies on the ground
def mat(name, pic, n, lift, seed):
    """a picture of the ground seen from above, laid down as a slightly uneven sheet"""
    r = np.random.default_rng(seed); x0, x1, y0, y1 = ATLAS[pic]['rect']; ax, ay, aw, ah = ATLAS[pic]['at']; lods = []
    for g in (n, max(1, n // 2), 1):
        P, U, I, A = [], [], [], []
        for j in range(g + 1):
            for i in range(g + 1): x, y = x0 + (x1 - x0) * i / g, y0 + (y1 - y0) * j / g; q = min(1, np.hypot(x / x1, y / y1)); P.append([x, lift * (1 - q ** 2) * r.uniform(0.6, 1.3) + 0.006, -y]); U.append([ax + aw * i / g, ay + ah * (1 - j / g)]); A.append(1 - 0.15 * q)
        for j in range(g):
            for i in range(g): a = j * (g + 1) + i; I += [[a, a + 1, a + g + 1], [a + 1, a + g + 2, a + g + 1]]
        k = len(P); lods.append(dict(leaf=dict(p=np.array(P), n=np.tile([0., 1, 0], (k, 1)), t=np.tile([1., 0, 0], (k, 1)), uv=np.array(U), i=np.array(I), ao=np.array(A), sway=np.zeros(k), ph=np.zeros(k)), wood=None))
    PLANTS[name] = dict(h=0.06, r=0.6, c=np.array([0, -1., 0]), e=np.ones(3), bark=1, lods=lods)
mat('moss', 'moss', 4, 0.05, 1); mat('litter0', 'litter_0', 2, 0.02, 2); mat('litter1', 'litter_1', 2, 0.02, 3)
lods = []
for l in (0, 1, 1): d = np.load(f'{W}/cut_log_{l}.npz'); p = d['p'].astype(float); p = (p - [np.mean([p[:, 0].min(), p[:, 0].max()]), p[:, 1].min(), np.median(p[:, 2])]) * 2.1; lods.append(dict(wood=dict(p=p, n=d['n'].astype(float), uv=d['uv'].astype(float), i=d['i'].astype(int), ao=np.clip(0.35 + p[:, 1] * 2.2, 0, 1), sway=np.zeros(len(p)))))
PLANTS['log'] = dict(h=0.6, r=3.2, c=np.array([0, 0.3, 0]), e=np.ones(3), bark=3, lods=lods)

# ---------------------------------------------------------------- packing
buf = bytearray(); head = {'tiles': [[round(v, 6) for v in ATLAS[n]['at']] for n in ATLAS], 'sprites': [], 'plants': {}}
def put(a, t):
    while len(buf) % 4: buf.append(0)
    o = len(buf); buf.extend(np.ascontiguousarray(a).astype(t).tobytes()); return o
i8 = lambda v: np.clip(np.round(v * 127), -127, 127); u8 = lambda v: np.clip(np.round(v * 255), 0, 255)
for n in SPR:
    e = []
    for rows in (2, 1): s = shape(n, rows); e.append(dict(p=[round(float(v), 4) for v in s['p'].ravel()], uv=[round(float(v), 5) for v in s['uv'].ravel()]))
    head['sprites'].append(dict(name=n, cards=e))
tot = 0
for name, P in PLANTS.items():
    ex = max(np.abs(q['pos'] if 'pos' in q else q['p']).max() for l in P['lods'] for q in (l.get('cards'), l.get('leaf'), l.get('wood')) if q is not None) * 1.001; H = dict(h=round(P['h'], 3), r=round(P['r'], 3), c=[round(float(v), 3) for v in P['c']], e=[round(float(v), 3) for v in P['e']], bark=P['bark'], x=float(ex), lods=[]); line = []
    # (what has many sprays is drawn with all of them, on fewer triangles, further off: see `mid` in plants.js)
    many = P['lods'][0].get('cards') is not None and len(P['lods'][0]['cards']['s']) > 60
    for l, L in enumerate(P['lods']):
        o = {}; tris = 0
        if many and l == 1: L = dict(L, cards=None)
        if L.get('cards'):
            c = L['cards']; m = len(c['s']); o['cards'] = dict(n=m, rows=L['rows'], p=put(c['pos'] / ex * 32767, np.int16), q=put(i8(c['q']), np.int8), s=put(np.clip(c['s'] / c['s'].max() * 65535, 0, 65535), np.uint16), sm=float(c['s'].max()), k=put(c['k'], np.uint8), a=put(np.stack([u8(c['ao']), u8(c['sway'])], 1), np.uint8)); tris += m * 4 * L['rows']
        if L.get('leaf'):
            c = L['leaf']; m = len(c['p']); o['leaf'] = dict(v=m, n=len(c['i']) * 3, p=put(c['p'] / ex * 32767, np.int16), f=put(i8(np.concatenate([c['n'], c['t']], 1)), np.int8), uv=put(np.clip(c['uv'], 0, 1) * 65535, np.uint16), a=put(np.stack([u8(c['ao']), u8(c['sway']), u8(c['ph'])], 1), np.uint8), i=put(c['i'], np.uint16)); assert m < 65536; tris += len(c['i'])
        if L.get('wood') is not None and L.get('wood'):
            c = L['wood']; m = len(c['p']); um = float(np.abs(c['uv']).max()) or 1; o['wood'] = dict(v=m, n=len(c['i']) * 3, p=put(c['p'] / ex * 32767, np.int16), f=put(i8(c['n']), np.int8), uv=put(c['uv'] / um * 32767, np.int16), um=um, a=put(np.stack([u8(c['ao']), u8(c['sway'])], 1), np.uint8), i=put(c['i'], np.uint16)); assert m < 65536; tris += len(c['i'])
        H['lods'].append(o); line.append(tris)
    head['plants'][name] = H; print(f'{name:9s} h {P["h"]:5.2f} r {P["r"]:5.2f} tris', line)
j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); raw = np.array([0x504c4e54, len(j)], np.uint32).tobytes() + j + bytes(buf); z = gzip.compress(raw, 9, mtime=0); open(f'{OUT}/plants.bin', 'wb').write(z); print('plants.bin', len(raw) // 1024, 'KB, packed', len(z) // 1024, 'KB')
