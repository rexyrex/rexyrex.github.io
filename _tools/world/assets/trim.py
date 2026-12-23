# Forked trunks, thinned to a few thousand, a few hundred and a few dozen triangles by Blender's Decimate.
#   Blender --background --factory-startup --disable-autoexec --python trim.py -- <work-dir>
# Reads <work-dir>/cut_<name>.npz (p, i, uv, targets), writes <work-dir>/cut_<name>_<k>.npz (p, n, uv, i).
import bpy, sys, glob, os, numpy as np
W = sys.argv[sys.argv.index('--') + 1]
for f in sorted(glob.glob(f'{W}/cut_*.npz')):
    if f[-6] == '_' and f[-5].isdigit(): continue
    d = np.load(f); p, i, uv = d['p'], d['i'], d['uv']; name = os.path.basename(f)[4:-4]
    for k, target in enumerate(d['targets']):
        me = bpy.data.meshes.new('t'); me.vertices.add(len(p)); me.vertices.foreach_set('co', p.astype(np.float32).ravel()); me.loops.add(i.size); me.loops.foreach_set('vertex_index', i.astype(np.int32).ravel())
        me.polygons.add(len(i)); me.polygons.foreach_set('loop_start', np.arange(0, i.size, 3, dtype=np.int32)); me.polygons.foreach_set('use_smooth', np.ones(len(i), bool)); me.update(); me.validate()
        ul = me.uv_layers.new(name='UVMap'); ul.data.foreach_set('uv', uv[i.ravel()].astype(np.float32).ravel())
        o = bpy.data.objects.new('t', me); bpy.context.scene.collection.objects.link(o)
        w = o.modifiers.new('w', 'WELD'); w.merge_threshold = 1e-5
        m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, float(target) / len(i)); m.use_collapse_triangulate = True
        bpy.context.view_layer.update(); e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); q = e.to_mesh(); q.calc_loop_triangles()
        nl, nv, nt = len(q.loops), len(q.vertices), len(q.loop_triangles)
        co = np.empty(nv * 3, np.float32); q.vertices.foreach_get('co', co); co = co.reshape(-1, 3); tl = np.empty(nt * 3, np.int32); q.loop_triangles.foreach_get('loops', tl)
        lv = np.empty(nl, np.int32); q.loops.foreach_get('vertex_index', lv); ln = np.empty(nl * 3, np.float32); q.corner_normals.foreach_get('vector', ln); u = np.empty(nl * 2, np.float32); q.uv_layers.active.data.foreach_get('uv', u); u = u.reshape(-1, 2); ln = ln.reshape(-1, 3)
        key = np.concatenate([lv[:, None].astype(float), np.round(u * 4096)], 1); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True)
        np.savez(f'{W}/cut_{name}_{k}.npz', p=co[lv[first]], n=ln[first], uv=u[first], i=inv.ravel()[tl].reshape(-1, 3)); print('CUT', name, k, nt, 'tris', len(first), 'verts', flush=True)
        e.to_mesh_clear(); bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
