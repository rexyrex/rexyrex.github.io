# Reads the photoscanned plants (Poly Haven, CC0) as plain arrays and finds out how each was put together.
#
# A scanned tree of a million triangles is a few hundred copies of three or four twigs. Knowing which twig sits
# where, every copy can be swapped for a small curved card that carries a picture of that very twig, and the tree
# keeps its branching, its gaps and its outline for a hundredth of the triangles.
import json, os, numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}

def load(root, name):
    """every primitive of a glTF: dict(name, mat, p, n, uv, i), in metres, y up, in its node's own space"""
    d = f'{root}/{name}'; g = json.load(open(f'{d}/{name}_2k.gltf')); b = np.fromfile(f"{d}/{g['buffers'][0]['uri']}", np.uint8)
    def acc(k):
        a = g['accessors'][k]; v = g['bufferViews'][a['bufferView']]; t = np.dtype(CT[a['componentType']]); n = NC[a['type']]
        o = v.get('byteOffset', 0) + a.get('byteOffset', 0); assert v.get('byteStride', 0) in (0, t.itemsize * n)
        return b[o:o + t.itemsize * n * a['count']].view(t).reshape(-1, n)
    out = []
    for nd in g['nodes']:
        if 'mesh' not in nd: continue
        for pr in g['meshes'][nd['mesh']]['primitives']:
            at = pr['attributes']
            out.append(dict(name=nd['name'], mat=g['materials'][pr['material']]['name'], p=acc(at['POSITION']).astype(np.float64), n=acc(at['NORMAL']).astype(np.float64), uv=acc(at['TEXCOORD_0']).astype(np.float64), i=acc(pr['indices']).reshape(-1, 3).astype(np.int64)))
    return out

def components(m):
    """connected pieces: (list of vertex lists in order, signature of each)"""
    V, I = len(m['p']), m['i']; par = np.arange(V)
    while True:
        old = par.copy(); mn = np.minimum(np.minimum(par[I[:, 0]], par[I[:, 1]]), par[I[:, 2]])
        for k in range(3): np.minimum.at(par, I[:, k], mn)
        par = par[par]
        if (par == old).all(): break
    _, inv, c = np.unique(par, return_inverse=True, return_counts=True)
    s = np.zeros((len(c), 2)); np.add.at(s, inv, m['uv'] * 4096)
    order = np.argsort(inv, kind='stable'); cut = np.split(order, np.cumsum(c)[:-1])
    ids = {}; seq = [ids.setdefault((int(n), int(round(a / n)), int(round(b / n))), len(ids)) for n, (a, b) in zip(c, s)]
    return cut, seq, inv

def fit(A, B):
    """the turn, size and shift that carry points A onto points B (Umeyama): 3x4 matrix and what is left over"""
    ma, mb = A.mean(0), B.mean(0); a, b = A - ma, B - mb
    U, S, Vt = np.linalg.svd(b.T @ a); d = np.sign(np.linalg.det(U @ Vt)); D = np.diag([1, 1, d])
    R = U @ D @ Vt; s = (S * [1, 1, d]).sum() / (a * a).sum()
    M = np.concatenate([R * s, (mb - s * R @ ma)[:, None]], 1)
    return M, np.sqrt(((A @ M[:, :3].T + M[:, 3] - B) ** 2).sum(1).mean()) / max(np.sqrt((b * b).sum(1).mean()), 1e-9)

apply = lambda M, p: p @ M[:, :3].T + M[:, 3]
def mul(A, B):
    """A after B, both 3x4"""
    return np.concatenate([A[:, :3] @ B[:, :3], (A[:, :3] @ B[:, 3] + A[:, 3])[:, None]], 1)

def submesh(m, verts):
    """the part of a mesh whose vertices are `verts`, in that order"""
    back = np.full(len(m['p']), -1); back[verts] = np.arange(len(verts)); t = back[m['i']]; t = t[(t >= 0).all(1)]
    return dict(p=m['p'][verts], n=m['n'][verts], uv=m['uv'][verts], i=t, mat=m['mat'])

def units(m, starts):
    """copies of the same twig: {start token: (template mesh, [3x4 placements])}, and the vertices of everything that is no copy"""
    cut, seq, _ = components(m); runs = []
    for k, t in enumerate(seq):
        if t in starts or not runs: runs.append([])
        runs[-1].append(k)
    pats = {}
    for r in runs: pats.setdefault(tuple(seq[k] for k in r), []).append(r)
    out, odd = {}, []
    for s in starts:
        mine = sorted([(len(l), p) for p, l in pats.items() if p[0] == s], reverse=True)
        for rank, (cnt, p) in enumerate(mine):
            if rank or cnt < 8:
                for r in pats[p]: odd.append(np.concatenate([cut[k] for k in r]))
                continue
            vs = [np.concatenate([cut[k] for k in r]) for r in pats[p]]; T = submesh(m, vs[0]); L = []
            for v in vs:
                M, e = fit(T['p'], m['p'][v])
                if e < 0.12: L.append(M)
                else: odd.append(v)
            out[s] = (T, L)
    return out, odd

def blocks(m, heads, tail):
    """the same for a mesh whose copies are plain runs of vertices: heads {first piece: vertices}, any of them followed by copies of `tail` vertices"""
    cut, seq, _ = components(m); st = [(t, int(cut[k][0])) for k, t in enumerate(seq) if t in heads] + [(None, len(m['p']))]; at = {}
    for (t, a), (_, b) in zip(st, st[1:]):
        n = heads[t]
        if b - a < n: continue
        at.setdefault(t, []).append(a); a += n
        while b - a >= tail: at.setdefault('tail', []).append(a); a += tail
    out = {}
    for t, l in at.items():
        n = heads.get(t, tail); T = submesh(m, np.arange(l[0], l[0] + n)); L = []
        for a in l:
            M, e = fit(T['p'], m['p'][a:a + n])
            if e < 0.12: L.append(M)
        out[t] = (T, L)
    return out

def frame(T, L, towards=None):
    """turn a twig so that it lies in the xy plane, growing along +y, its upper side to +z; its placements follow"""
    p = T['p']; c = p.mean(0); w, E = np.linalg.eigh((p - c).T @ (p - c)); z, y = E[:, 0], E[:, 2]
    if towards is not None: z, y = towards
    P = np.array(L)
    # it grows away from what carries it: outwards and up, over all its copies
    cen = P[:, :, :3] @ c + P[:, :, 3]; axis = np.stack([cen[:, 0], 0.4 * (cen[:, 1] - np.median(cen[:, 1])), cen[:, 2]], 1); axis /= np.linalg.norm(axis, axis=1, keepdims=True) + 1e-9
    if towards is None and (np.einsum('nij,j->ni', P[:, :, :3], y) * axis).sum(1).mean() < 0: y = -y
    if towards is None and np.einsum('nij,j->ni', P[:, :, :3], z)[:, 1].mean() < 0: z = -z
    x = np.cross(y, z); B = np.stack([x, y, z], 1)                       # columns: the new axes in the old space
    q = (p - c) @ B; o = np.array([0, q[:, 1].min(), 0]); q = q - o; base = c + B @ o
    F = np.concatenate([B, base[:, None]], 1)                            # new space -> old space
    T2 = dict(T, p=q, n=T['n'] @ B)
    return T2, [mul(M, F) for M in L]
