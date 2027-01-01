"""Baum (Poly Haven „tree_small_02“, CC0) aus vier Richtungen gerendert: python3 trees.py t.gltf himmel.npy -> world/trees.webp"""
import math, sys, bpy, numpy as np
from mathutils import Vector
from PIL import Image
from scipy.ndimage import gaussian_filter
W, H, RANGE = 448, 512, 1.6
SUN = np.array([-.75, 0, .66]); SUN = SUN / np.linalg.norm(SUN) * math.cos(math.radians(31)); SUN[1] = math.sin(math.radians(31))
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=sys.argv[1]); sc = bpy.context.scene; ob = [o for o in sc.objects if o.type == 'MESH']
P = np.array([o.matrix_world @ Vector(c) for o in ob for c in o.bound_box]); lo, hi = P.min(0), P.max(0); print('Größe', lo, hi, [(m.name) for o in ob for m in o.data.materials])
for o in ob:
    for m in o.data.materials:
        for n in m.node_tree.nodes:
            if n.type == 'BSDF_PRINCIPLED' and 'leaves' in m.name: n.inputs['Subsurface Weight'].default_value = .25; n.inputs['Roughness'].default_value = .6
sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.use_denoising = False; sc.cycles.max_bounces = 6; sc.cycles.transparent_max_bounces = 24; sc.render.film_transparent = True; sc.render.resolution_x, sc.render.resolution_y = W, H; sc.view_settings.view_transform = 'Raw'; sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_mode = 'RGBA'
wd = bpy.data.worlds.new('w'); wd.use_nodes = True; wd.node_tree.nodes['Background'].inputs[0].default_value = (.30, .42, .60, 1); sc.world = wd
li = bpy.data.lights.new('s', 'SUN'); li.energy = 4.2; li.color = (1, .82, .60); li.angle = .02; lo_ = bpy.data.objects.new('s', li); sc.collection.objects.link(lo_); lo_.rotation_euler = Vector((SUN[0], -SUN[2], SUN[1])).to_track_quat('Z', 'Y').to_euler()
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; h = (hi[2] - 0) * 1.03; cam.ortho_scale = max(h, h); cm = bpy.data.objects.new('c', cam); sc.collection.objects.link(cm); sc.camera = cm
tiles = []
for k in range(4):                                                         # Kamera steht in Richtung (sin a, -cos a): a = 0 -> Norden (-z im Spiel)
    a = k * math.pi / 2; d = Vector((math.sin(a), math.cos(a), 0)); cm.location = d * 60 + Vector((0, 0, h / 2)); cm.rotation_euler = d.to_track_quat('Z', 'Y').to_euler(); sc.render.filepath = bpy.app.tempdir + 'tree%d.exr' % k; bpy.ops.render.render(write_still=True)
    i = bpy.data.images.load(sc.render.filepath); px = np.empty(W * H * 4, 'f4'); i.pixels.foreach_get(px); tiles.append(px.reshape(H, W, 4)[::-1])
t = np.concatenate(tiles, 1); al = t[..., 3:].clip(0, 1); c = t[..., :3] / np.maximum(al, 1e-3); w = (al[..., 0] > .15).astype('f4')
for s in (1.5, 4, 12): g = gaussian_filter(w, s); h_ = (w < .5) & (g > 1e-3); f = np.stack([gaussian_filter(c[..., i] * w, s) for i in range(3)], -1); c[h_] = (f / np.maximum(g, 1e-6)[..., None])[h_]; w[h_] = 1
x = (c * .55 / RANGE).clip(0, 1) ** (1 / 2.2); o = (np.concatenate([x, al], -1) * 255).round().astype('u1'); Image.fromarray(o, 'RGBA').save('../world/trees.webp', quality=82, method=6, exact=True); print('Höhe', h, 'Breite', h * W / H)
