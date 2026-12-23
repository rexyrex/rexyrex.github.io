# Takes the meshes this pipeline needs out of fir_tree_01's .blend (Poly Haven, CC0) and leaves them as plain arrays.
#   Blender --background --factory-startup --disable-autoexec <fir_tree_01_2k.blend> --python fir.py -- <work-dir>
# Everything is turned from Blender's axes (z up) to three.js's (y up).
import bpy, sys, numpy as np
OUT = sys.argv[sys.argv.index('--') + 1]
dg = bpy.context.evaluated_depsgraph_get()

def arrays(o, evaluated=False):
    if evaluated:
        o.hide_viewport = False
        # (an object outside the scene is never evaluated: its nodes have to be run in a scene of their own)
        if o.name not in bpy.context.scene.collection.all_objects: bpy.context.scene.collection.objects.link(o)
        bpy.context.view_layer.update()
        o = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
        me = o.to_mesh()
    else: me = o.data
    me.calc_loop_triangles()
    nt = len(me.loop_triangles); nl = len(me.loops); nv = len(me.vertices)
    co = np.empty(nv * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('loops', tl)
    mat = np.empty(nt, np.int32); me.loop_triangles.foreach_get('material_index', mat)
    lv = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', lv)
    ln = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get('vector', ln); ln = ln.reshape(-1, 3)
    uv = np.zeros((nl, 2), np.float32)
    a = me.attributes.get('UVMap')              # (made by geometry nodes, the trees carry it as a plain vector and not as a uv layer)
    if a and a.data_type == 'FLOAT_VECTOR':
        u = np.empty(nl * 3, np.float32); a.data.foreach_get('vector', u); uv = u.reshape(-1, 3)[:, :2]
    elif me.uv_layers.active:
        u = np.empty(nl * 2, np.float32); me.uv_layers.active.data.foreach_get('uv', u); uv = u.reshape(-1, 2)
    # one vertex for every different (corner position, normal, uv), in the order they first appear
    key = np.concatenate([lv[:, None].astype(np.float64), np.round(uv * 65536), np.round(ln * 512)], 1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first); rank = np.empty_like(order); rank[order] = np.arange(len(order))
    f = first[order]; inv = rank[inv.ravel()]
    y = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1)
    return dict(p=y(co[lv[f]]), n=y(ln[f]), uv=uv[f], i=inv[tl].reshape(-1, 3), m=mat, v=lv[f], mats=np.array([s.material.name if s.material else '' for s in o.material_slots]))

for k in 'abc':
    for l in (0, 2):
        o = bpy.data.objects[f'fir_tree_01_{k}_LOD{l}']; d = arrays(o)
        if l == 0:
            keep = ~np.isin(d['m'], [i for i, n in enumerate(d['mats']) if n.endswith('twig')])     # bark and dead wood only
            d['i'] = d['i'][keep]; d['m'] = d['m'][keep]
        np.savez(f'{OUT}/fir_{k}_{l}.npz', **d); print('FIR', k, l, d['p'].shape, d['i'].shape, list(d['mats']))
for o in bpy.data.objects:
    if 'twig_' not in o.name: continue
    d = arrays(o, evaluated='LOD' not in o.name); np.savez(f'{OUT}/{o.name}.npz', **d); print('TWIG', o.name, d['p'].shape, d['i'].shape, list(d['mats']), d['p'].min(0), d['p'].max(0))
