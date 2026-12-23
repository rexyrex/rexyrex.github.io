# Lay the skin out flat: each piece on its own, with as little stretching as can be had, then packed into a square.
# blender --background --factory-startup --python unwrap.py -- <dir>
import sys, os
import bpy, bmesh
import numpy as np
d = sys.argv[sys.argv.index('--') + 1]
P = np.fromfile(d + '/p.f32', np.float32).reshape(-1, 3); I = np.fromfile(d + '/i.u32', np.uint32).reshape(-1, 3).astype(int); isle = np.fromfile(d + '/isle.i32', np.int32); want = np.fromfile(d + '/want.f32', np.float32)
me = bpy.data.meshes.new('m'); me.from_pydata(P.tolist(), [], I.tolist()); me.update(); ob = bpy.data.objects.new('m', me); bpy.context.collection.objects.link(ob); bpy.context.view_layer.objects.active = ob; ob.select_set(True)
assert len(me.polygons) == len(I), 'faces were lost'
bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table()
for e in bm.edges: e.seam = bool(len(e.link_faces) == 2 and isle[e.link_faces[0].index] != isle[e.link_faces[1].index])
bm.to_mesh(me); bm.free(); me.uv_layers.new(name='uv')
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.unwrap(method='ANGLE_BASED', fill_holes=True, margin=0)
try: bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', fill_holes=True, iterations=250, no_flip=True, use_weights=False, margin=0)
except Exception as e: print('minimum stretch:', e)
bpy.ops.object.mode_set(mode='OBJECT')
def get(): a = np.empty(len(me.loops) * 2, np.float32); me.uv_layers[0].data.foreach_get('uv', a); return a.reshape(-1, 3, 2)
uv = get().astype(np.float64); order = np.empty(len(me.loops), np.int32); me.loops.foreach_get('vertex_index', order); assert (order.reshape(-1, 3) == I).all(), 'corners were turned'
E1 = P[I[:, 1]] - P[I[:, 0]]; E2 = P[I[:, 2]] - P[I[:, 0]]; A3 = np.linalg.norm(np.cross(E1, E2), axis=1) / 2
def area(uv): a = uv[:, 1] - uv[:, 0]; b = uv[:, 2] - uv[:, 0]; return (a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]) / 2
A2 = area(uv)
for i in np.unique(isle):
    m = isle == i; s = np.sign(A2[m].sum()) or 1; k = np.sqrt((A3[m] * want[m] ** 2).sum() / max(1e-12, np.abs(A2[m]).sum())); uv[m] *= k; 
    if s < 0: uv[m, :, 0] *= -1
    r = np.sqrt(np.maximum(1e-12, np.abs(area(uv)[m])) / (A3[m] * want[m] ** 2)); print('piece %d: %d triangles, density p5 %.2f p50 %.2f p95 %.2f, flipped %d' % (i, m.sum(), *np.percentile(r, [5, 50, 95]), (area(uv)[m] < 0).sum()))
me.uv_layers[0].data.foreach_set('uv', uv.astype(np.float32).ravel()); me.update()
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.select_all(action='SELECT') if bpy.ops.uv.select_all.poll() else None
print(bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, rotate_method='ANY', scale=True, merge_overlap=False, margin_method='FRACTION', margin=0.004, shape_method='CONCAVE'))
bpy.ops.object.mode_set(mode='OBJECT'); out = get(); a = area(out.astype(np.float64)); print('used %.1f %% of the picture, range' % (100 * np.abs(a).sum()), out.reshape(-1, 2).min(0), out.reshape(-1, 2).max(0), 'flipped', (a < 0).sum())
out.astype(np.float32).tofile(d + '/uv.f32')
