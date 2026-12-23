"""Scanned rocks for the island, from CC0 photogrammetry (Poly Haven), in two steps.

1. In Blender: every scan is cut down to three levels of detail that share one unwrapping, and its colour,
   its slopes and its occlusion are baked from the full scan onto the lightest mesh that carries them.
       Blender --background --factory-startup --disable-autoexec --python ground_rocks.py -- <scans> <work> <set>
2. In Python (numpy, Pillow): the bakes and meshes are packed into the files the site loads.
       python3 -I ground_rocks.py <work> <set>

<scans> holds one folder a model, as downloaded (glTF, 2k). <work> is a scratch folder, one for each set. The sets are `rocks`,
the stones that lie about, and `crags`: few and large, with four times the picture and three times the triangles, that are set
into the carved cliffs where somebody stands close to one.
"""
import json, sys
from pathlib import Path

# name of the shape, model, which of its objects (by size, largest first), triangles of the nearest level
SHAPES = [
    ('block',  'boulder_01',       0, 1500),
    ('slab',   'rock_moss_set_01', 0, 1500),
    ('wedge',  'rock_moss_set_01', 1, 1400),
    ('tooth',  'rock_moss_set_01', 3, 1400),
    ('hump',   'rock_moss_set_02', 0, 1400),
    ('split',  'rock_moss_set_02', 2, 1400),
    ('knob',   'rock_moss_set_02', 4, 1300),
    ('flag',   'rock_moss_set_02', 1, 1400),
    ('cobble', 'rock_07',          0, 1100),
    ('stone',  'stone_01',         0, 1000),
]
CRAGS = [
    ('crag',     'boulder_01',       0, 4800),
    ('bluff',    'coast_rocks_05',   0, 5000),
    ('prow',     'rock_moss_set_01', 5, 4200),
    ('buttress', 'rock_moss_set_02', 5, 4200),
]
# shapes; share of the triangles in each level; how large a picture is baked; for each size that is packed the quality of colour and
# of the rest; and the files of shapes: which levels go in (a small screen never comes to the finest)
SETS = {
    'rocks': (SHAPES, [1.0, 0.25, 0.06], 512, ((512, 512, 60, 36), (256, 256, 62, 40)), (('rocks.bin', (0, 1, 2)),)),
    'crags': (CRAGS, [1.0, 0.3, 0.09, 0.03], 1024, ((1024, 1024, 52, 30), (256, 512, 60, 28)), (('crags.bin', (0, 1, 2)), ('crags-small.bin', (1, 2, 3)))),
}


def bake(scans, work, which_set):
    import bpy, numpy as np
    from mathutils import Matrix
    SHAPES, LEVELS, SIZE = SETS[which_set][:3]
    work.mkdir(parents=True, exist_ok=True)
    bpy.context.preferences.edit.use_global_undo = False
    index = []
    for name, model, which, tris in SHAPES:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.use_denoising = False
        sc.render.threads_mode = 'FIXED'; sc.render.threads = 6
        w = bpy.data.worlds.new('w'); sc.world = w
        bpy.ops.import_scene.gltf(filepath=str(next((scans / model).glob('*.gltf'))))
        objs = sorted([o for o in sc.objects if o.type == 'MESH'], key=lambda o: -max(o.dimensions))
        high = objs[which]
        for o in list(sc.objects):
            if o != high and o.type == 'MESH': bpy.data.objects.remove(o)
        m = high.matrix_world.copy(); high.parent = None; high.data.transform(m); high.matrix_world = Matrix.Identity(4)
        co = np.empty(len(high.data.vertices) * 3, np.float32); high.data.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        lo, hi = co.min(0), co.max(0); mid = (lo + hi) / 2; r = max(hi[0] - lo[0], hi[1] - lo[1]) / 2
        # one unit is half the rock's longest side; it stands on nought
        high.data.transform(Matrix.Scale(1 / r, 4) @ Matrix.Translation((-mid[0], -mid[1], -lo[2])))
        high.select_set(True); bpy.context.view_layer.objects.active = high

        low = high.copy(); low.data = high.data.copy(); sc.collection.objects.link(low); low.data.materials.clear()
        n = sum(len(p.vertices) - 2 for p in low.data.polygons)
        for o in sc.objects: o.select_set(o == low)
        bpy.context.view_layer.objects.active = low
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.mesh.remove_doubles(threshold=1e-4); bpy.ops.object.mode_set(mode='OBJECT')
        d = low.modifiers.new('d', 'DECIMATE'); d.ratio = tris / n; d.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier='d')
        while low.data.uv_layers: low.data.uv_layers.remove(low.data.uv_layers[0])
        low.data.uv_layers.new(name='uv')
        # Cut into the six sides of a box as seen from its middle, and every side laid out flat in one piece. (A cut wherever the
        # surface turns, as Blender's own quick way has it, leaves a rugged rock in a thousand slivers: most of the picture is
        # then margins, and the coarser levels, whose triangles span several of them, show the wrong bits of stone.)
        me = low.data; bb = np.array(low.bound_box); mid, half = (bb.max(0) + bb.min(0)) / 2, (bb.max(0) - bb.min(0)) / 2
        at = np.empty(len(me.polygons) * 3, np.float32); me.polygons.foreach_get('center', at); at = (at.reshape(-1, 3) - mid) / half
        side = np.abs(at).argmax(1) * 2 + (at[np.arange(len(at)), np.abs(at).argmax(1)] > 0)
        by = {}
        for q in me.polygons:
            for e in q.edge_keys: by.setdefault(e, []).append(q.index)
        # (a few that stand alone among those of another side go with them)
        for _ in range(4):
            votes = np.zeros((len(side), 6))
            for f in by.values():
                if len(f) == 2: votes[f[0], side[f[1]]] += 1; votes[f[1], side[f[0]]] += 1
            side = np.where(votes.max(1) >= 2, votes.argmax(1), side)
        for e in me.edges:
            f = by.get(e.key, []); e.use_seam = bool(len(f) == 2 and side[f[0]] != side[f[1]])
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0.004); bpy.ops.uv.select_all(action='SELECT')
        bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(rotate=True, margin=0.006)
        bpy.ops.object.mode_set(mode='OBJECT')
        bpy.ops.object.shade_smooth()

        mat = bpy.data.materials.new('bake'); mat.use_nodes = True; low.data.materials.append(mat)
        img = bpy.data.images.new('bake', SIZE, SIZE, float_buffer=True); img.colorspace_settings.name = 'Non-Color'
        node = mat.node_tree.nodes.new('ShaderNodeTexImage'); node.image = img; mat.node_tree.nodes.active = node
        high.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low
        got = {}
        for kind, samples, opt in (('NORMAL', 4, dict(normal_space='OBJECT')), ('DIFFUSE', 4, dict(pass_filter={'COLOR'})), ('AO', 48, {})):
            sc.cycles.samples = samples
            bpy.ops.object.bake(type=kind, use_selected_to_active=True, cage_extrusion=0.06, max_ray_distance=0.2, margin=12, use_clear=True, **opt)
            px = np.empty(SIZE * SIZE * 4, np.float32); img.pixels.foreach_get(px); got[kind] = px.reshape(SIZE, SIZE, 4)[::-1, :, :3].copy()
        np.savez(work / f'{name}-maps.npz', **got)

        for k, share in enumerate(LEVELS):
            o = low.copy(); o.data = low.data.copy(); sc.collection.objects.link(o)
            for x in sc.objects: x.select_set(x == o)
            bpy.context.view_layer.objects.active = o
            if share < 1:
                d = o.modifiers.new('d', 'DECIMATE'); d.ratio = share; d.use_collapse_triangulate = True
                bpy.ops.object.modifier_apply(modifier='d')
                # (where a scan's skin is folded upon itself this stops far too early, and all are drawn with as many triangles as
                # the largest has: what lies close together is made one, until it goes on)
                near = 0.02
                while len(o.data.polygons) > tris * share * 1.15 and near < 0.3:
                    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
                    bpy.ops.mesh.remove_doubles(threshold=near); bpy.ops.object.mode_set(mode='OBJECT')
                    d = o.modifiers.new('d', 'DECIMATE'); d.ratio = min(1, tris * share / len(o.data.polygons)); d.use_collapse_triangulate = True
                    bpy.ops.object.modifier_apply(modifier='d'); near *= 1.5
            me = o.data; me.calc_loop_triangles()
            loops = np.empty(len(me.loop_triangles) * 3, np.int32); me.loop_triangles.foreach_get('loops', loops)
            vi = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', vi)
            v = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', v); v = v.reshape(-1, 3)
            t = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', t); t = t.reshape(-1, 2)
            np.savez(work / f'{name}-{k}.npz', pos=v[vi[loops]], uv=t[loops])
        index.append(name); print('ROCK', name, n, '->', [int(tris * s) for s in LEVELS], 'height', round(float((hi[2] - lo[2]) / r), 2), flush=True)
    (work / 'index.json').write_text(json.dumps(index))


def pack(work, out, which_set):
    import numpy as np
    from PIL import Image
    SHAPES, LEVELS, SIZE, PICTURES, FILES = SETS[which_set]
    names = [s[0] for s in SHAPES]; out.mkdir(parents=True, exist_ok=True)

    def filled(a, have):
        # what lies outside the unwrapping takes the colour of the nearest edge, so that small mips do not darken
        levels = [(a * have[..., None], have.astype(np.float32))]
        while levels[-1][0].shape[0] > 1:
            c, w = levels[-1]; h = c.shape[0] // 2
            levels.append((c.reshape(h, 2, h, 2, -1).sum((1, 3)), w.reshape(h, 2, h, 2).sum((1, 3))))
        low = levels[-1][0] / np.maximum(levels[-1][1], 1e-6)[..., None]
        for c, w in levels[-2::-1]:
            low = low.repeat(2, 0).repeat(2, 1); k = np.minimum(w, 1)[..., None]
            low = low * (1 - k) + c / np.maximum(w, 1e-6)[..., None] * k
        return low

    maps = []
    for n in names:
        m = np.load(work / f'{n}-maps.npz'); have = np.linalg.norm(m['NORMAL'], axis=2) > 0.2
        c = filled(m['DIFFUSE'], have); mean = m['DIFFUSE'][have].mean(0)
        # colour is kept as what it makes of the rock's average: where it lies decides what stone it is
        lum = c @ np.array([0.2126, 0.7152, 0.0722]); ml = mean @ np.array([0.2126, 0.7152, 0.0722])
        c = 0.35 * (0.45 * c / mean + 0.55 * (lum / ml)[..., None])
        # Blender's up is z, the site's is y
        v = m['NORMAL'] * 2 - 1; v = filled(np.stack([v[..., 0], v[..., 2], -v[..., 1]], -1), have); v /= np.linalg.norm(v, axis=2, keepdims=True) + 1e-6
        maps.append((c, v, filled(m['AO'], have)[..., 0]))
    grey = lambda a: Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8), 'L')
    srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 1e-6, None) ** (1 / 2.4) - 0.055)
    for tint, size, qc, qd in PICTURES:
        half = size // 2; C = Image.new('RGB', (tint, tint * len(names))); D = Image.new('L', (3 * size + half, size * len(names)), 200)
        for i, (c, v, a) in enumerate(maps):
            to = lambda x, w: x.reshape(w, SIZE // w, w, SIZE // w, -1).mean((1, 3)); small = lambda x: to(x, size)
            C.paste(Image.fromarray((np.clip(srgb(to(c, tint)), 0, 1) * 255 + 0.5).astype(np.uint8)), (0, i * tint))
            n = small(v); n /= np.linalg.norm(n, axis=2, keepdims=True)
            for j in range(3): D.paste(grey(n[..., j] * 0.5 + 0.5), (j * size, i * size))
            D.paste(grey(small(a)[..., 0]).resize((half, half), Image.BOX), (3 * size, i * size))
        for im, name, q in ((C, f'{which_set}-color-{tint}.webp', qc), (D, f'{which_set}-data-{size}.webp', qd)):
            im.save(out / name, quality=q, method=6); print(name, (out / name).stat().st_size // 1024, 'KB')

    # the shapes: how many shapes and levels, then for each its corners and triangles (u16, u16), then all of them:
    # corners as x, y, z (i16, 20000 to the unit) and u, v (u16), triangles as three u16
    for file, levels in FILES:
        head, body = [len(names), len(levels)], []
        for n, k in ((n, k) for n in names for k in levels):
            m = np.load(work / f'{n}-{k}.npz'); p, t = m['pos'], m['uv']
            p = np.round(np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1) * 20000).astype(np.int16)
            t = np.round(np.stack([t[:, 0], 1 - t[:, 1]], 1).clip(0, 1) * 65535).astype(np.uint16)
            rec = np.concatenate([p.view(np.uint16), t], 1); uniq, idx = np.unique(rec, axis=0, return_inverse=True)
            head += [len(uniq), len(idx) // 3]; body += [uniq.astype('<u2').tobytes(), idx.reshape(-1).astype('<u2').tobytes()]
        (out / file).write_bytes(np.array(head, '<u2').tobytes() + b''.join(body)); print(file, (out / file).stat().st_size // 1024, 'KB')


if __name__ == '__main__' and 'bpy' in sys.modules:
    a = sys.argv[sys.argv.index('--') + 1:]
    bake(Path(a[0]), Path(a[1]), a[2])
elif __name__ == '__main__':
    if len(sys.argv) < 3: sys.exit(__doc__)
    pack(Path(sys.argv[1]), Path(__file__).resolve().parents[3] / 'assets/island/ground', sys.argv[2])
