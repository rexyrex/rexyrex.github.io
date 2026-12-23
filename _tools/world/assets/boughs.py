# The last hand on the conifers, done to the packed file itself (after models.py): python3 -I boughs.py <plants.bin in> <plants.bin out>
#
# A scanned fir comes as a trunk, some boughs and a few hundred sprays, and it shows: the bole is a pole as thick at ten
# metres as at two, some boughs are bare from end to end while their neighbours carry three sprays on one spot, the topmost
# sprays hang above the end of the trunk, and every bough is a straight line. A real one tapers from the ground to a thin
# leader, its boughs sag under their own weight and lift again at the tip, and they carry needles along the whole outer
# half. All of it is moved about here and nothing is added: as many triangles as before, and as many bytes.
import gzip, json, struct, sys
import numpy as np

raw = bytearray(gzip.open(sys.argv[1]).read()); magic, n = struct.unpack('<II', raw[:8]); head = json.loads(raw[8:8 + n]); at = 8 + n
def get(t, o, k): return np.frombuffer(raw, t, k, at + o).copy()
def put(a, t, o): b = a.astype(t).tobytes(); raw[at + o:at + o + len(b)] = b
def rot(q, v): u = q[:, :3]; return v + 2 * np.cross(u, np.cross(u, v) + q[:, 3:4] * v)
def quat(R):
    out = np.empty((len(R), 4))
    for i, m in enumerate(R):
        t = np.trace(m)
        if t > 0: s = np.sqrt(t + 1) * 2; q = [(m[2, 1] - m[1, 2]) / s, (m[0, 2] - m[2, 0]) / s, (m[1, 0] - m[0, 1]) / s, s / 4]
        else:
            a = int(np.argmax(np.diag(m))); b, c = (a + 1) % 3, (a + 2) % 3; s = np.sqrt(max(1e-9, 1 + m[a, a] - m[b, b] - m[c, c])) * 2; q = [0, 0, 0, (m[c, b] - m[b, c]) / s]; q[a] = s / 4; q[b] = (m[b, a] + m[a, b]) / s; q[c] = (m[c, a] + m[a, c]) / s
        out[i] = q
    return out / np.linalg.norm(out, axis=1, keepdims=True)
unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)
TOP = [max(c['p'][1::3]) for s in head['sprites'] for c in s['cards'][:1]]          # how long each photographed spray is

def pieces(count, tris):
    """which vertices hang together"""
    root = np.arange(count)
    while True:
        low = np.minimum(np.minimum(root[tris[:, 0]], root[tris[:, 1]]), root[tris[:, 2]]); new = root.copy()
        for k in range(3): np.minimum.at(new, tris[:, k], low)
        new = new[new]
        if (new == root).all(): return root
        root = new

for name, H in head['plants'].items():
    fir, grown, snag = name.startswith('fir'), name in ('spruce0', 'spruce1', 'giant', 'shore0', 'shore1'), name == 'snag'
    if not (fir or grown or snag): continue
    x0 = H['x']; x1 = x0 * 1.04; tall, wide = H['h'], H['r']; rng = np.random.default_rng(7); axis = None
    for l, L in enumerate(H['lods']):
        if 'wood' not in L: continue
        w = L['wood']; p = get('<i2', w['p'], w['v'] * 3).reshape(-1, 3) / 32767 * x0; tri = get('<u2', w['i'], w['n']).reshape(-1, 3).astype(int); part = pieces(w['v'], tri); bole = part == part[0]
        rings = [(y, bole & (np.abs(p[:, 1] - y) < 1e-3 * tall)) for y in np.unique(np.round(p[bole, 1], 2))]; mids = np.array([[p[r].mean(0)[0], y, p[r].mean(0)[2]] for y, r in rings if r.sum()]); size = np.array([np.hypot(*(p[r] - p[r].mean(0))[:, [0, 2]].T).mean() for y, r in rings if r.sum()])
        if axis is None: axis = mids; girth = np.interp(1.3, mids[:, 1], size)
        stem = lambda y: np.stack([np.interp(y, axis[:, 1], axis[:, 0]), np.interp(y, axis[:, 1], axis[:, 2])], -1)
        c = L.get('cards')
        if c: cp = get('<i2', c['p'], c['n'] * 3).reshape(-1, 3) / 32767 * x0; cq = get('i1', c['q'], c['n'] * 4).reshape(-1, 4) / 127.; cq /= np.linalg.norm(cq, axis=1, keepdims=True); cs = get('<u2', c['s'], c['n']) / 65535 * c['sm']; ck = get('u1', c['k'], c['n']); ca = get('u1', c['a'], c['n'] * 2).reshape(-1, 2); size_ = np.array(TOP)[ck] * cs; mid = cp + rot(cq, np.stack([0 * cs, 0.5 * size_, 0 * cs], 1))
        # ---- the bole: thinner and thinner to the top, and as far up as anything grows on it
        if fir:
            new = girth * np.clip(0.94 * (1 - np.clip(p[bole, 1] / tall, 0, 1)) ** 0.75 + 0.05, 0, 9); y = p[bole, 1]; old = np.interp(y, mids[:, 1], size); foot = np.clip(1.6 - y, 0, 1.6) / 1.6; k = np.clip(new / np.maximum(old, 1e-3), 0.25, 1.35) * (1 - foot) + foot * 1.12; o = stem(y); p[bole, 0] = o[:, 0] + (p[bole, 0] - o[:, 0]) * k; p[bole, 2] = o[:, 1] + (p[bole, 2] - o[:, 1]) * k
        if fir and c:
            high = mid[mid[:, 1] > np.quantile(mid[:, 1], 0.985)]; end = np.r_[high.mean(0)[0], cp[:, 1].max() + 0.25, high.mean(0)[2]]; last = bole & (p[:, 1] > mids[-1, 1] - 0.02); lift = end - p[last].mean(0)
            if lift[1] > 0: up = np.clip((p[bole, 1] - 0.8 * tall) / (mids[-1, 1] - 0.8 * tall), 0, 1); p[bole] += up[:, None] * lift
        # ---- boughs that carry nothing get what hangs three deep elsewhere
        if fir and c and l == 0:
            spare = np.argsort(ca[:, 0] + rng.uniform(0, 12, len(ca))); used = 0; most = int(c['n'] * 0.24); bare = []
            for q in np.unique(part[~bole]):
                v = np.where(part == q)[0]; d = np.hypot(*(p[v][:, [0, 2]] - stem(p[v][:, 1])).T); a, b = p[v][d < np.quantile(d, 0.15) + 1e-6].mean(0), p[v][d > np.quantile(d, 0.85) - 1e-6].mean(0); far = np.linalg.norm(b - a)
                if far < 0.7 or a[1] < 0.12 * tall: continue
                pts = a + (b - a) * np.linspace(0.3, 1, 7)[:, None]; pts = np.array([p[v][np.linalg.norm(p[v] - z, axis=1).argmin()] for z in pts]); near = np.array([np.linalg.norm(mid - z, axis=1).min() for z in pts]); bare.append((near.mean() * far, far, pts, near))
            for _, far, pts, near in sorted(bare, key=lambda b: -b[0]):
                along = unit(pts[-1] - pts[0]); side = unit(np.cross(along, [0, 1, 0])); steps = max(2, int(far / 0.34))
                if near.mean() < 0.42: continue
                for j in range(steps):
                    if used >= most: break
                    t = (j + rng.uniform(0.2, 0.8)) / steps * 6; z = pts[int(t)] + (pts[min(6, int(t) + 1)] - pts[int(t)]) * (t % 1)
                    if np.linalg.norm(mid - z, axis=1).min() < 0.3: continue
                    s = spare[used]; used += 1; e = 1 if j % 2 else -1; Y = unit(along * 0.8 + side * e * rng.uniform(0.4, 0.95) + np.array([0, -0.25, 0]) * rng.uniform(0.2, 1.2)); X = unit(np.cross(Y, [0, 1, 0] + side * e * rng.uniform(-0.3, 0.4))); Z = np.cross(X, Y); cp[s] = z; cq[s] = quat(np.stack([X, Y, Z], 1)[None])[0]; cs[s] = np.median(cs) * rng.uniform(0.75, 1.1); ca[s, 0] = 190; mid[s] = z + Y * 0.5 * np.array(TOP)[ck[s]] * cs[s]
            print(name, 'bare boughs', sum(b[3].mean() >= 0.42 for b in bare), 'of', len(bare), '; sprays moved', used, 'of', c['n'])
        # (and what is bare still has snapped off, close to the bole)
        if fir:
            if l == 0: green = mid.copy()
            for q in np.unique(part[~bole]):
                v = np.where(part == q)[0]; d = np.hypot(*(p[v][:, [0, 2]] - stem(p[v][:, 1])).T); a = p[v][d < np.quantile(d, 0.15) + 1e-6].mean(0); b = p[v][d > np.quantile(d, 0.85) - 1e-6].mean(0)
                if np.linalg.norm(b - a) > 0.7 and np.mean([np.linalg.norm(green - (a + (b - a) * t), axis=1).min() for t in (0.45, 0.6, 0.75, 0.9, 1)]) > 0.5: p[v] = a + (p[v] - a) * rng.uniform(0.16, 0.4)
        # ---- a spruce is green in to its bole: seen bare through every gap between the boughs it is a pole that stands in front of
        # them. Short sprays off the stem itself, all the way up and all the way round, taken from where the crown is thickest
        if name.startswith('spruce') and c:
            dice = np.random.default_rng(11); n = int(c['n'] * 0.06); low, high = np.quantile(mid[:, 1], [0.05, 0.93])
            for i, s in enumerate(np.argsort(ca[:, 0] + dice.uniform(0, 12, len(ca)))[:n]):
                y = low + (high - low) * (i + dice.uniform()) / n; az = i * 2.39996 + dice.uniform(-0.4, 0.4); out = np.array([np.cos(az), 0, np.sin(az)]); o = stem(np.array([y]))[0]
                Y = unit(out + np.array([0, dice.uniform(-0.45, 0.1), 0])); side = unit(np.cross(Y, [0, 1, 0])); X = unit(side + np.array([0, dice.uniform(-0.5, 0.5), 0])); X = unit(X - Y * (X @ Y)); Z = np.cross(X, Y)
                cp[s] = np.array([o[0], y, o[1]]) + out * 0.1; cq[s] = quat(np.stack([X, Y, Z], 1)[None])[0]; cs[s] = np.median(cs) * dice.uniform(0.6, 0.95) * (1.1 - 0.5 * y / tall); ca[s, 0] = 110; mid[s] = cp[s] + Y * 0.5 * np.array(TOP)[ck[s]] * cs[s]
            print(name, l, 'sprays off the stem', n, 'of', c['n'])
        # ---- they sag, and lift again at the tip
        def sag(q, wood):
            o = stem(q[:, 1]); d = np.hypot(q[:, 0] - o[:, 0], q[:, 2] - o[:, 1]); r = np.interp(q[:, 1] / tall, [0, 0.35, 1], [1, 1, 0.35]) * wide; t = np.clip(d / r, 0, 1.3); dy = -np.sin(np.pi * np.clip(t, 0, 1.15)) * 0.085 * r * np.clip(q[:, 1] / 2, 0, 1); return dy if not wood else np.where(bole, 0, dy)
        if fir or grown: k = 0.6 if name.startswith('shore') else 1; p[:, 1] += k * sag(p, True)
        if (fir or grown) and c: cp[:, 1] += k * sag(cp, False)
        # ---- a dead one is no flagpole: it stands bent, thicker here and thinner there, and has lost its top
        if snag:
            y = np.clip(p[:, 1], 0, tall); p[:, 0] += 1.5 * (y / tall) ** 2 + 0.16 * np.sin(y * 0.55) * np.clip(y / 3, 0, 1); p[:, 2] += 0.75 * np.sin(y / tall * 3.0) + 0.12 * np.sin(y * 0.8 + 1)
        put(np.clip(np.round(p / x1 * 32767), -32767, 32767).ravel(), '<i2', w['p'])
        if c:
            # (the wind-bitten ones are all wood from a little way off: larger sprays, not more)
            if name.startswith('shore'): c['sm'] *= 1.2
            put(np.clip(np.round(cp / x1 * 32767), -32767, 32767).ravel(), '<i2', c['p']); put(np.round(cq * 127).ravel(), 'i1', c['q']); put(np.clip(np.round(cs / (c['sm'] / (1.2 if name.startswith('shore') else 1)) * 65535), 0, 65535), '<u2', c['s']); put(ca.ravel(), 'u1', c['a'])
    H['x'] = x1
new = json.dumps(head, separators=(',', ':')).encode(); new += b' ' * (-(len(new) + 8) % 4); body = bytes(raw[at:])
with open(sys.argv[2], 'wb') as f: f.write(gzip.compress(struct.pack('<II', magic, len(new)) + new + body, 9, mtime=0))
