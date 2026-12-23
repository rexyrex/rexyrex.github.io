# Two scans made light enough to send: the sea rock the speakers stand on (coast_rocks_05) and the driftwood log at
# the camp (dead_tree_trunk). Each is cut down to a few thousand triangles, and what that loses is kept as a
# picture of the full scan's normals. The normals are in the object's own space, not in the surface's: nothing
# has to be known about how the pictures are wrapped round it, and the two sizes of the mesh can share them.
#   blender --background --factory-startup --disable-autoexec --python models.py -- <ph folder> <out folder>
import sys

import bmesh
import bpy
import numpy as np

ph, out = sys.argv[sys.argv.index('--') + 1:][:2]


def fresh(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=f'{ph}/{name}/{name}_2k.gltf')
    ms = [o for o in bpy.data.objects if o.type == 'MESH']
    bpy.ops.object.select_all(action='DESELECT')
    for o in ms:
        o.select_set(True)
    bpy.context.view_layer.objects.active = ms[0]
    if len(ms) > 1:
        bpy.ops.object.join()
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    return bpy.context.view_layer.objects.active


def smooth01(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def get(o):
    v = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', v); return v.reshape(-1, 3)


def put(o, v):
    o.data.vertices.foreach_set('co', v.astype(np.float32).ravel()); o.data.update()


def skirt(o, down, wide):
    """The scan ends in a ragged edge: it is carried on down, out of sight under the water."""
    bm = bmesh.new(); bm.from_mesh(o.data); uv = bm.loops.layers.uv.active
    edge = [e for e in bm.edges if e.is_boundary]
    at = {v: v.link_loops[0][uv].uv.copy() for e in edge for v in e.verts}
    r = bmesh.ops.extrude_edge_only(bm, edges=edge)['geom']
    # (the new faces carry the colour of the edge they hang from)
    for v in [g for g in r if isinstance(g, bmesh.types.BMVert)]:
        at[v] = next(at[k.other_vert(v)] for k in v.link_edges if k.other_vert(v) in at)
        l = (v.co.x ** 2 + v.co.y ** 2) ** .5 or 1
        v.co.x += v.co.x / l * wide; v.co.y += v.co.y / l * wide; v.co.z -= down
    for f in [g for g in r if isinstance(g, bmesh.types.BMFace)]:
        for lp in f.loops:
            lp[uv].uv = at[lp.vert]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data); bm.free()


def lighter(src, tris):
    o = src.copy(); o.data = src.data.copy(); bpy.context.collection.objects.link(o)
    m = o.modifiers.new('d', 'DECIMATE'); m.ratio = tris / sum(len(p.vertices) - 2 for p in o.data.polygons); m.use_collapse_triangulate = True
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier='d')
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def bake(src, low, name, size, reach):
    im = bpy.data.images.new('bake', size, size, float_buffer=True); im.colorspace_settings.name = 'Non-Color'
    m = bpy.data.materials.new('bake'); m.use_nodes = True; n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = im; m.node_tree.nodes.active = n
    keep = [s.material for s in low.material_slots]
    low.data.materials.clear(); low.data.materials.append(m)
    s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.samples = 4
    b = s.render.bake; b.use_selected_to_active = True; b.cage_extrusion = reach; b.max_ray_distance = reach * 2; b.normal_space = 'OBJECT'; b.margin = 12
    bpy.ops.object.select_all(action='DESELECT'); src.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low
    bpy.ops.object.bake(type='NORMAL')
    a = np.array(im.pixels[:], np.float32).reshape(size, size, 4)[::-1, :, :3]          # (top row first)
    np.save(f'{out}/{name}_n.npy', a)
    low.data.materials.clear()
    for k in keep:
        low.data.materials.append(k)


def dump(o, name):
    """position (x, up, z as the island has them), uv, index: one row a corner that differs"""
    me = o.data; me.calc_loop_triangles(); v = get(o); uv = me.uv_layers.active.data
    tri = np.array([t.loops[:] for t in me.loop_triangles]); lv = np.array([l.vertex_index for l in me.loops])
    u = np.empty(len(uv) * 2, np.float32); uv.foreach_get('uv', u); u = u.reshape(-1, 2)
    key = np.concatenate([lv[:, None].astype(np.float64), np.round(u * 4096)], 1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel()
    p = v[lv[first]]; np.savez(f'{out}/{name}.npz', p=np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1), uv=np.stack([u[first, 0], 1 - u[first, 1]], 1), ix=inv[tri])
    print('MODEL', name, len(first), len(tri))


# ---- the sea rock: its top is worn level where the stack stands (Blender's y is the island's -z)
rock = fresh('coast_rocks_05'); v = get(rock)
SEAT, HX, HY, CX, CY = 0.985, 0.80, 0.62, -0.15, 0.62
d = np.hypot(np.maximum(np.abs(v[:, 0] - CX) - HX, 0), np.maximum(np.abs(v[:, 1] - CY) - HY, 0))
on = (1 - smooth01(0, 0.16, d)) * smooth01(0.62, 0.74, v[:, 2])
v[:, 2] = v[:, 2] * (1 - on) + (SEAT + (v[:, 2] - SEAT) * 0.05) * on
v[:, 0] -= CX; v[:, 1] -= CY; put(rock, v)
skirt(rock, 0.42, 0.16)
hi = lighter(rock, 11000); bake(rock, hi, 'rock', 1024, 0.03); dump(hi, 'rock-2'); dump(lighter(rock, 3600), 'rock-1')

# ---- the log
log = fresh('dead_tree_trunk'); v = get(log); v -= (v.min(0) + v.max(0)) / 2; put(log, v)
hi = lighter(log, 5200); bake(log, hi, 'log', 1024, 0.012); dump(hi, 'log-2'); dump(lighter(log, 1500), 'log-1')
