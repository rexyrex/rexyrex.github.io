# Takes the pictures: every sprite is a little arrangement of scanned geometry, photographed straight from above
# by an orthographic camera, three times over: its colour, the way its surface faces, and how deep it lies.
#   Blender --background --factory-startup --disable-autoexec --python shoot.py -- <work-dir> [name,name…]
# Reads <work-dir>/jobs.json and <work-dir>/job_<name>_<k>.npz, writes <work-dir>/shot_<name>.npz.
import bpy, sys, json, os, time, numpy as np
a = sys.argv[sys.argv.index('--') + 1:]; W = a[0]; only = a[1].split(',') if len(a) > 1 else None
jobs = json.load(open(f'{W}/jobs.json'))
sc = bpy.context.scene
for o in list(sc.objects): bpy.data.objects.remove(o)
sc.render.engine = 'CYCLES'
pr = bpy.context.preferences.addons['cycles'].preferences; pr.compute_device_type = 'METAL'; pr.get_devices()
for d in pr.devices: d.use = True
sc.cycles.device = 'GPU'; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 1; sc.cycles.transparent_max_bounces = 48; sc.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'; sc.cycles.filter_width = 1.2
sc.render.film_transparent = True; sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.image_settings.color_depth = '32'; sc.render.resolution_percentage = 100
sc.world = bpy.data.worlds.new('w')
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.type = 'ORTHO'; cam.location = (0, 0, 50); cam.data.clip_end = 200

mode = bpy.data.node_groups.new('mode', 'ShaderNodeTree')            # one value every material reads: which of the three pictures this is
mode.interface.new_socket('v', in_out='OUTPUT', socket_type='NodeSocketFloat')
val = mode.nodes.new('ShaderNodeValue'); go = mode.nodes.new('NodeGroupOutput'); mode.links.new(val.outputs[0], go.inputs[0])
mats = {}
def image(path, color):
    im = bpy.data.images.load(path, check_existing=True); im.colorspace_settings.name = 'sRGB' if color else 'Non-Color'; return im
def material(m):
    key = json.dumps(m, sort_keys=True)
    if key in mats: return mats[key]
    mt = bpy.data.materials.new('m'); mt.use_nodes = True; nt = mt.node_tree; nt.nodes.clear(); N = nt.nodes.new; L = nt.links.new
    def tex(path, color):
        t = N('ShaderNodeTexImage'); t.image = image(path, color); return t
    diff = tex(m['diff'], True); nor = tex(m['nor'], False)
    nm = N('ShaderNodeNormalMap'); L(nor.outputs[0], nm.inputs['Color'])
    # the side one sees faces the camera, whatever the scan's winding says
    sep = N('ShaderNodeSeparateXYZ'); L(nm.outputs[0], sep.inputs[0])
    sg = N('ShaderNodeMath'); sg.operation = 'SIGN'; L(sep.outputs[2], sg.inputs[0])
    sc_ = N('ShaderNodeVectorMath'); sc_.operation = 'SCALE'; L(nm.outputs[0], sc_.inputs[0]); L(sg.outputs[0], sc_.inputs['Scale'])
    half = N('ShaderNodeVectorMath'); half.operation = 'MULTIPLY_ADD'; L(sc_.outputs[0], half.inputs[0]); half.inputs[1].default_value = (0.5, 0.5, 0.5); half.inputs[2].default_value = (0.5, 0.5, 0.5)
    ao = N('ShaderNodeAmbientOcclusion'); ao.samples = 1; ao.inputs['Distance'].default_value = m.get('ao', 0.15)
    geo = N('ShaderNodeNewGeometry'); L(geo.outputs['Normal'], ao.inputs['Normal'])
    pz = N('ShaderNodeSeparateXYZ'); L(geo.outputs['Position'], pz.inputs[0])
    comb = N('ShaderNodeCombineXYZ'); L(ao.outputs['AO'], comb.inputs[0]); comb.inputs[1].default_value = m.get('leaf', 1.0); L(pz.outputs[2], comb.inputs[2])
    md = N('ShaderNodeGroup'); md.node_tree = mode
    is1 = N('ShaderNodeMath'); is1.operation = 'COMPARE'; is1.inputs[1].default_value = 1; is1.inputs[2].default_value = 0.1; L(md.outputs[0], is1.inputs[0])
    is2 = N('ShaderNodeMath'); is2.operation = 'COMPARE'; is2.inputs[1].default_value = 2; is2.inputs[2].default_value = 0.1; L(md.outputs[0], is2.inputs[0])
    def mix(f, x, y):
        k = N('ShaderNodeMix'); k.data_type = 'VECTOR'; L(f, k.inputs['Factor']); L(x, [s for s in k.inputs if s.name == 'A' and s.type == 'VECTOR'][0]); L(y, [s for s in k.inputs if s.name == 'B' and s.type == 'VECTOR'][0]); return [s for s in k.outputs if s.type == 'VECTOR'][0]
    gain = N('ShaderNodeVectorMath'); gain.operation = 'MULTIPLY'; L(diff.outputs[0], gain.inputs[0]); gain.inputs[1].default_value = m.get('gain', (1, 1, 1))
    em = N('ShaderNodeEmission'); L(mix(is2.outputs[0], mix(is1.outputs[0], gain.outputs[0], half.outputs[0]), comb.outputs[0]), em.inputs[0])
    out = N('ShaderNodeOutputMaterial'); surf = em.outputs[0]
    if m.get('alpha'):
        al = tex(m['alpha'], False); tr = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader')
        st = N('ShaderNodeMath'); st.operation = 'GREATER_THAN'; st.inputs[1].default_value = 0.5; L(al.outputs[0], st.inputs[0])
        L(st.outputs[0], mx.inputs[0]); L(tr.outputs[0], mx.inputs[1]); L(surf, mx.inputs[2]); surf = mx.outputs[0]
    L(surf, out.inputs[0]); mats[key] = mt; return mt

for name, j in jobs.items():
    if only and name not in only: continue
    t0 = time.time(); objs = []
    for k, m in enumerate(j['mats']):
        d = np.load(f'{W}/job_{name}_{k}.npz'); p, uv, i = d['p'], d['uv'], d['i']
        me = bpy.data.meshes.new('x'); me.vertices.add(len(p)); me.vertices.foreach_set('co', p.astype(np.float32).ravel())
        me.loops.add(i.size); me.loops.foreach_set('vertex_index', i.astype(np.int32).ravel()); me.polygons.add(len(i)); me.polygons.foreach_set('loop_start', np.arange(0, i.size, 3, dtype=np.int32))
        me.polygons.foreach_set('use_smooth', np.ones(len(i), bool)); me.update()
        ul = me.uv_layers.new(name='UVMap'); u2 = uv[i.ravel()].copy(); u2[:, 1] = 1 - u2[:, 1]; ul.data.foreach_set('uv', u2.astype(np.float32).ravel())
        me.normals_split_custom_set_from_vertices(d['n'].astype(np.float32)); me.materials.append(material(m))
        o = bpy.data.objects.new('x', me); sc.collection.objects.link(o); objs.append(o)
    x0, x1, y0, y1 = j['rect']; w, h = j['px']; sc.render.resolution_x = w; sc.render.resolution_y = h
    # (the picture's two sides are scaled apart to fill the tile: the camera is told so through the pixel's shape)
    sx, sy = (x1 - x0) / w, (y1 - y0) / h; q = sx / sy
    sc.render.pixel_aspect_x = max(1, q); sc.render.pixel_aspect_y = max(1, 1 / q)
    cam.location.x, cam.location.y = (x0 + x1) / 2, (y0 + y1) / 2
    ax, ay = w * sc.render.pixel_aspect_x, h * sc.render.pixel_aspect_y; cam.data.sensor_fit = 'HORIZONTAL'; cam.data.ortho_scale = x1 - x0
    res = {}
    for k, (nm, n) in enumerate((('color', 64), ('normal', 64), ('deep', 128))):
        val.outputs[0].default_value = k; mode.update_tag(); sc.cycles.samples = n; f = f'{W}/_shot.exr'; sc.render.filepath = f; bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(f); im.colorspace_settings.name = 'Non-Color'; px = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(px); bpy.data.images.remove(im); res[nm] = px.reshape(h, w, 4)[::-1]
    np.savez(f'{W}/shot_{name}.npz', **res)
    for o in objs: me = o.data; bpy.data.objects.remove(o); bpy.data.meshes.remove(me)
    print('SHOT', name, w, h, 'cover', round(float(res['color'][..., 3].mean()), 3), round(time.time() - t0, 1), 's', flush=True)
