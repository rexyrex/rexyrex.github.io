# The camp fire worked out as burning gas: eight smouldering spots in a hearth, hot gas climbing from them through a
# fitful wind, a little under five seconds of it. What is kept of every moment is how far the fuel has burnt at each
# place; flame_sheet.py makes the picture from that.
#   blender --background --factory-startup --disable-autoexec --python flame.py -- <out folder>
import math
import random
import sys

import bpy
import numpy as np
import openvdb

out = sys.argv[sys.argv.index('--') + 1]
CELLS, FRAMES, FIRST, W, H = 160, 144, 30, 1.8, 2.5
random.seed(5)
rnd = random.Random(5)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.frame_start, scene.frame_end, scene.render.fps = 1, FRAMES, 30
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, H / 2 - 0.1))
box = bpy.context.object
box.scale = (W, W, H)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
m = box.modifiers.new('gas', 'FLUID')
m.fluid_type = 'DOMAIN'
d = m.domain_settings
d.domain_type, d.resolution_max, d.use_adaptive_domain, d.use_noise = 'GAS', CELLS, False, False
d.cache_directory, d.cache_type, d.cache_data_format = out + '/flame', 'ALL', 'OPENVDB'
d.cache_frame_start, d.cache_frame_end = 1, FRAMES
d.time_scale, d.cfl_condition, d.use_adaptive_timesteps, d.timesteps_max, d.timesteps_min = 1.5, 3, True, 6, 2
d.alpha, d.beta, d.vorticity = 0.0, 9.0, 0.12
d.burning_rate, d.flame_smoke, d.flame_vorticity, d.flame_ignition, d.flame_max_temp = 0.8, 0.3, 0.35, 1.4, 2.6
for s in ('front', 'back', 'left', 'right', 'top', 'bottom'):
    setattr(d, f'use_collision_border_{s}', s == 'bottom')
for i in range(8):
    a, r = i * 2.4, 0.06 if i == 0 else 0.24 + 0.17 * rnd.random()
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=1, location=(math.cos(a) * r, math.sin(a) * r, 0.09))
    o, k = bpy.context.object, 0.065 + 0.07 * rnd.random()
    o.scale, o.rotation_euler = (k * 1.25, k * 0.8, 0.06), (0, 0, a)
    f = o.modifiers.new('gas', 'FLUID')
    f.fluid_type = 'FLOW'
    q = f.flow_settings
    q.flow_type, q.flow_behavior, q.temperature, q.surface_distance = 'FIRE', 'INFLOW', 1.2, 1.0
    q.fuel_amount = 1.0 + 0.5 * rnd.random()
    q.use_initial_velocity, q.velocity_coord = True, (0, 0, 0.35)
    # (each flares and sinks by itself)
    for fr in range(1, FRAMES + 1, 5):
        q.fuel_amount = max(0.15, 0.95 + 0.55 * math.sin(fr * 0.19 * (0.8 + 0.5 * rnd.random()) + i * 2.1) + 0.35 * (rnd.random() - 0.5))
        q.keyframe_insert('fuel_amount', frame=fr)
bpy.ops.object.effector_add(type='TURBULENCE', location=(0, 0, 0.4))
o = bpy.context.object
w = o.field
w.strength, w.size, w.noise, w.flow = 1.8, 0.55, 0.6, 0.2
o.keyframe_insert('location', frame=1)
o.location = (0.4, 0.2, 3.5)
o.keyframe_insert('location', frame=FRAMES)
bpy.context.view_layer.objects.active = box
box.select_set(True)
bpy.ops.fluid.bake_all()

kept = []
for fr in range(FIRST, FRAMES):
    grids = {g.name: g for g in openvdb.readAll(f'{out}/flame/data/fluid_data_{fr:04d}.vdb')[0]}
    a = np.zeros(tuple(grids['density'].metadata['file_base_resolution']), np.float32)
    grids['flame'].copyToArray(a)
    kept.append(a.astype(np.float16))
np.savez(out + '/flame.npz', F=np.stack(kept))
