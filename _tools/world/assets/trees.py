# The scanned trees taken apart: twigs (one mesh each, with every place it grows) and wood.
#   python3 -I trees.py <ph-dir> <work-dir>      (after fir.py has emptied the fir's .blend into the work dir)
import os, sys, pickle, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import scan
PH, W = sys.argv[1:3]
trees = {}

def layers(T, n):
    """a thick twig as `n` sheets, back to front, so that its card has depth: each leaf goes whole into one of them"""
    if n < 2: return [T]
    cut, _, inv = scan.components(T); z = np.array([T['p'][c][:, 2].mean() for c in cut]); area = np.array([len(c) for c in cut], float)
    o = np.argsort(z); cum = np.cumsum(area[o]) / area.sum(); lay = np.empty(len(cut), int); lay[o] = np.minimum(n - 1, (cum * n - 1e-9).astype(int))
    return [scan.submesh(T, np.concatenate([cut[k] for k in range(len(cut)) if lay[k] == l])) for l in range(n)]

def pack(name, got, wood, sheets=1, scale=1.0):
    types, places = [], []
    for T, L in got:
        T2, L2 = scan.frame(T, L); k0 = len(types)
        for t in layers(T2, sheets): types.append(t)
        for M in L2:
            for l in range(len(types) - k0): places.append((k0 + l, M))
    trees[name] = dict(types=types, type=np.array([t for t, _ in places]), M=np.array([m for _, m in places]), wood=wood)
    P = trees[name]; print(name, 'twigs', len(places), 'types', len(types), [np.round(np.ptp(t['p'], axis=0), 3).tolist() for t in types], 'wood', [(w['mat'], len(w['i'])) for w in wood], flush=True)

def merged(a, b):
    n = len(a['p']); return dict(p=np.concatenate([a['p'], b['p']]), n=np.concatenate([a['n'], b['n']]), uv=np.concatenate([a['uv'], b['uv']]), i=np.concatenate([a['i'], b['i'] + n]), mat=a['mat'], part=np.concatenate([np.zeros(len(a['i']), int), np.ones(len(b['i']), int)]), mats=[a['mat'], b['mat']])

# ---- tree_small_02: 2437 leafy twigs of four kinds
m = {x['mat']: x for x in scan.load(PH, 'tree_small_02')}
got, odd = scan.units(m['tree_small_02_leaves'], [0, 9, 12, 14]); print('left over', len(odd))
pack('ash', list(got.values()), [m['tree_small_02_trunk'], m['tree_small_02_branches']])

# ---- island trees: branchlets in one mesh, their leaves in another. The leaves that belong to a branchlet are the
# ones found at the same place beside every copy of it.
for name in ('island_tree_01', 'island_tree_02'):
    m = {x['mat'].replace(name, ''): x for x in scan.load(PH, name)}
    got, odd = scan.units(m['_branches'], [0, 6, 20]); lv = m['_leaves']; cut, seq, _ = scan.components(lv)
    cen = np.array([lv['p'][c].mean(0) for c in cut]); out = []
    grid = {}; cell = 0.03
    for k, c in enumerate(np.floor(cen / cell).astype(int)): grid.setdefault(tuple(c), []).append(k)
    def near(q, tol):
        a = np.floor(q / cell).astype(int); best, bd = -1, tol
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    for k in grid.get((a[0] + dx, a[1] + dy, a[2] + dz), ()):
                        d = np.linalg.norm(cen[k] - q)
                        if d < bd: best, bd = k, d
        return best
    for s, (T, L) in got.items():
        ref = L[0]; Ri = np.linalg.inv(ref[:, :3]); local = (cen - ref[:, 3]) @ Ri.T
        lo, hi = T['p'].min(0) - 0.08, T['p'].max(0) + 0.08; cand = np.where(((local > lo) & (local < hi)).all(1))[0]; keep = []
        test = L[1:26]
        for k in cand:
            hit = 0
            for M in test:
                j = near(scan.apply(M, local[k]), 0.012 * np.cbrt(np.linalg.det(M[:, :3])))
                hit += j >= 0 and seq[j] == seq[k]
            if hit > 0.7 * len(test): keep.append(k)
        v = np.concatenate([cut[k] for k in keep]); leaf = scan.submesh(lv, v)
        leaf['p'] = (leaf['p'] - ref[:, 3]) @ Ri.T; q = leaf['n'] @ np.linalg.inv(Ri).T.T if False else leaf['n'] @ Ri.T; leaf['n'] = q / (np.linalg.norm(q, axis=1, keepdims=True) + 1e-9)
        print(' branchlet', s, 'copies', len(L), 'leaves', len(keep), 'of', len(cand), flush=True)
        out.append((merged(T, leaf), L))
    rest = scan.submesh(m['_branches'], np.concatenate(odd)) if odd else None
    pack({'island_tree_01': 'fig', 'island_tree_02': 'olive'}[name], out, [m['']] + ([rest] if rest else []), sheets=1)

# ---- fir saplings: boughs of three kinds
for x in 'abc':
    ms = {q['mat'].replace('fir_sapling_medium_', ''): q for q in scan.load(PH, 'fir_sapling_medium') if f'_{x}_LOD0' in q['name']}
    got = scan.blocks(ms['twigs'], {0: 4993, 13: 1911, 21: 5332}, 4008)
    pack('sapling_' + x, list(got.values()), [ms['branches'], ms['branches_dead']])

# ---- the big firs: their twigs are separate objects in the .blend, found again in the trees by their texture coordinates
down = lambda uv: np.stack([uv[:, 0], 1 - uv[:, 1]], 1).astype(float)          # (Blender counts v upwards, glTF downwards; glTF's way from here on)
def pervert(d):
    nv = d['v'].max() + 1; p = np.zeros((nv, 3)); p[d['v']] = d['p']; u = np.full((nv, 2), 9.0); np.minimum.at(u, d['v'], d['uv']); return p, u
kinds = [f'main_{k}' for k in 'abc'] + [f'tip_{k}' for k in 'abcd']
for x in 'abc':
    d = np.load(f'{W}/fir_{x}_2.npz', allow_pickle=True); p, u = pervert(d); got = []
    for k in kinds:
        q = np.load(f'{W}/fir_tree_01_twig_{k}_LOD2.npz', allow_pickle=True); p2, u2 = pervert(q); n = len(p2); ok = np.ones(len(p) - n + 1, bool)
        for j in range(n): ok &= np.abs(u[j:len(p) - n + 1 + j] - u2[j]).max(1) < 2e-4
        L = []
        for a in np.where(ok)[0]:
            M, e = scan.fit(p2.astype(float), p[a:a + n].astype(float))
            if e < 0.1: L.append(M)
        if not L: continue
        t = np.load(f'{W}/fir_tree_01_twig_{k}.npz', allow_pickle=True)
        got.append((dict(p=t['p'].astype(float), n=t['n'].astype(float), uv=down(t['uv']), i=t['i'].astype(int), mat='fir_tree_01_twig', kind=k), L))
    d0 = np.load(f'{W}/fir_{x}_0.npz', allow_pickle=True); wood = []
    for j, nm in enumerate(d0['mats']):
        i = d0['i'][d0['m'] == j]
        if not len(i) or not str(nm): continue
        v = np.unique(i); back = np.zeros(len(d0['p']), int); back[v] = np.arange(len(v)); wood.append(dict(p=d0['p'][v].astype(float), n=d0['n'][v].astype(float), uv=down(d0['uv'][v]), i=back[i], mat=str(nm)))
    # their own axes are already right: they grow along -z with their upper side to +y
    types, places = [], []
    for T, L in got:
        T2, L2 = scan.frame(T, L, towards=(np.array([0., 1, 0]), np.array([0., 0, -1])))
        types.append(T2); places += [(len(types) - 1, M) for M in L2]
    c = np.median(np.concatenate([w['p'] for w in wood if 'trunk' in w['mat']]), 0) if any('trunk' in w['mat'] for w in wood) else np.zeros(3)
    trees['fir_' + x] = dict(types=types, type=np.array([t for t, _ in places]), M=np.array([m for _, m in places]), wood=wood)
    print('fir_' + x, 'twigs', len(places), 'types', [t['kind'] for t in types], 'wood', [(w['mat'], len(w['i']), np.round(w['p'].min(0), 2).tolist(), np.round(w['p'].max(0), 2).tolist()) for w in wood], flush=True)

pickle.dump(trees, open(f'{W}/trees.pkl', 'wb'))
