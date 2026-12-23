# A square of moss, seen from straight above: a few thousand scanned sprigs (moss_01) stood close together and
# photographed three times, as colour, as slope and as height. It repeats: whatever leans over one edge comes
# in at the other.
#   blender --background --factory-startup --disable-autoexec --python moss.py -- <ph folder> <out folder>
import math
import random
import sys

import bpy
from mathutils import Euler, Matrix, Vector

ph, out = sys.argv[sys.argv.index('--') + 1:][:2]
TILE, SIZE, COUNT = 0.16, 1024, 9000
random.seed(5)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=f'{ph}/moss_01/moss_01_2k.gltf')
sprigs = [o for o in bpy.data.objects if o.type == 'MESH' and 'tall' not in o.name]
img = next(i for i in bpy.data.images if 'diff' in i.name)
scene = bpy.context.scene
for o in sprigs:
    o.data.materials.clear()


def material(kind):
    m = bpy.data.materials.new(kind)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    n.clear()
    tex = n.new('ShaderNodeTexImage'); tex.image = img
    geo = n.new('ShaderNodeNewGeometry')
    sep = n.new('ShaderNodeSeparateXYZ'); l.new(geo.outputs['Position'], sep.inputs[0])
    high = n.new('ShaderNodeMapRange'); high.inputs[1].default_value = -0.002; high.inputs[2].default_value = 0.034; l.new(sep.outputs[2], high.inputs[0])
    emit = n.new('ShaderNodeEmission'); clear = n.new('ShaderNodeBsdfTransparent'); mix = n.new('ShaderNodeMixShader'); done = n.new('ShaderNodeOutputMaterial')
    if kind == 'colour':
        # each sprig its own shade; what lies deep between them is in the dark
        info = n.new('ShaderNodeObjectInfo')
        hsv = n.new('ShaderNodeHueSaturation')
        hue = n.new('ShaderNodeMapRange'); hue.inputs[3].default_value = 0.485; hue.inputs[4].default_value = 0.515; l.new(info.outputs['Random'], hue.inputs[0])
        val = n.new('ShaderNodeMapRange'); val.inputs[3].default_value = 0.75; val.inputs[4].default_value = 1.2; l.new(info.outputs['Random'], val.inputs[0])
        deep = n.new('ShaderNodeMapRange'); deep.inputs[3].default_value = 0.16; deep.inputs[4].default_value = 1.05; l.new(high.outputs[0], deep.inputs[0])
        mul = n.new('ShaderNodeMath'); mul.operation = 'MULTIPLY'; l.new(val.outputs[0], mul.inputs[0]); l.new(deep.outputs[0], mul.inputs[1])
        l.new(hue.outputs[0], hsv.inputs['Hue']); l.new(mul.outputs[0], hsv.inputs['Value']); l.new(tex.outputs['Color'], hsv.inputs['Color'])
        l.new(hsv.outputs[0], emit.inputs[0])
    elif kind == 'slope':
        # (a leaf seen from its back is lit as if it faced up)
        sn = n.new('ShaderNodeSeparateXYZ'); l.new(geo.outputs['Normal'], sn.inputs[0])
        sgn = n.new('ShaderNodeMath'); sgn.operation = 'SIGN'; l.new(sn.outputs[2], sgn.inputs[0])
        s = n.new('ShaderNodeVectorMath'); s.operation = 'SCALE'; l.new(geo.outputs['Normal'], s.inputs[0]); l.new(sgn.outputs[0], s.inputs['Scale'])
        a = n.new('ShaderNodeVectorMath'); a.operation = 'MULTIPLY_ADD'; l.new(s.outputs[0], a.inputs[0]); a.inputs[1].default_value = (.5, .5, .5); a.inputs[2].default_value = (.5, .5, .5)
        l.new(a.outputs[0], emit.inputs[0])
    else:
        l.new(high.outputs[0], emit.inputs[0])
    # (the scan's picture has no mask of its own: its ground is black, so whatever has colour is leaf)
    lum = n.new('ShaderNodeSeparateColor'); lum.mode = 'HSV'; l.new(tex.outputs['Color'], lum.inputs[0])
    leaf = n.new('ShaderNodeMath'); leaf.operation = 'GREATER_THAN'; leaf.inputs[1].default_value = 0.012; l.new(lum.outputs[2], leaf.inputs[0])
    l.new(leaf.outputs[0], mix.inputs[0]); l.new(clear.outputs[0], mix.inputs[1]); l.new(emit.outputs[0], mix.inputs[2]); l.new(mix.outputs[0], done.inputs[0])
    return m


# cushions: the moss stands higher in some places than others
hump = [(random.random() * TILE, random.random() * TILE, random.uniform(0.02, 0.045), random.uniform(0.3, 1)) for _ in range(26)]


def lift(x, y):
    h = 0
    for hx, hy, r, a in hump:
        dx = (x - hx + TILE / 2) % TILE - TILE / 2; dy = (y - hy + TILE / 2) % TILE - TILE / 2
        h = max(h, a * math.exp(-(dx * dx + dy * dy) / (r * r)))
    return h


stood = []
for _ in range(COUNT):
    src = random.choice(sprigs)
    x, y = random.random() * TILE, random.random() * TILE
    k = random.uniform(0.6, 0.95)
    # (the scans stand along +y in glTF, which the importer has turned to +z; they lean every way)
    rot = Euler((random.gauss(0, 0.5), random.gauss(0, 0.5), random.random() * 6.283), 'XYZ').to_matrix().to_4x4()
    z = lift(x, y) * 0.012 - 0.002
    for ox in (-1, 0, 1):
        for oy in (-1, 0, 1):
            px, py = x + ox * TILE, y + oy * TILE
            if -0.03 < px < TILE + 0.03 and -0.03 < py < TILE + 0.03:
                o = bpy.data.objects.new('s', src.data); scene.collection.objects.link(o)
                o.matrix_world = Matrix.Translation((px, py, z)) @ rot @ Matrix.Scale(k, 4)
                stood.append(o)
for o in [q for q in bpy.data.objects if q.type == 'MESH' and q not in stood]:
    o.hide_render = True
bed = bpy.data.meshes.new('bed'); bed.from_pydata([(-1, -1, -0.002), (1, -1, -0.002), (1, 1, -0.002), (-1, 1, -0.002)], [], [(0, 1, 2, 3)])
floor = bpy.data.objects.new('bed', bed); scene.collection.objects.link(floor)


def plain(col):
    m = bpy.data.materials.new('p'); m.use_nodes = True; n = m.node_tree.nodes; n.clear()
    e = n.new('ShaderNodeEmission'); e.inputs[0].default_value = (*col, 1); o = n.new('ShaderNodeOutputMaterial'); m.node_tree.links.new(e.outputs[0], o.inputs[0]); return m


cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); scene.collection.objects.link(cam); scene.camera = cam
cam.data.type = 'ORTHO'; cam.data.ortho_scale = TILE; cam.location = (TILE / 2, TILE / 2, 1)
scene.render.engine = 'CYCLES'; scene.cycles.samples = 24; scene.cycles.use_denoising = False; scene.cycles.transparent_max_bounces = 48
scene.render.resolution_x = scene.render.resolution_y = SIZE
scene.view_settings.view_transform = 'Raw'
for kind, under in (('colour', (0.012, 0.010, 0.006)), ('slope', (0.5, 0.5, 1)), ('height', (0, 0, 0))):
    scene.view_settings.view_transform = 'Standard' if kind == 'colour' else 'Raw'
    m = material(kind)
    for s in sprigs:
        s.data.materials.clear(); s.data.materials.append(m)
    floor.data.materials.clear(); floor.data.materials.append(plain(under))
    scene.render.filepath = f'{out}/moss_{kind}.png'
    bpy.ops.render.render(write_still=True)
