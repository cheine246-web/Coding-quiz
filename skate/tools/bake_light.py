"""Backt das Licht des Parks mit Blender (Cycles) in zwei Karten:
  world/light.webp  = Himmelslicht und Streulicht (Wurzel-kodiert, 1.0 = 2.5)
  world/sun.webp    = wie viel Sonne ankommt (weiche Schatten)
node export_park.mjs park.json && python3 bake_light.py park.json <himmel.npy> <Strahlen je Texel> [Größe]
himmel.npy = Poly Haven „shanghai_riverside“ (CC0) als Gleitkommafeld."""
import json, math, sys, time
import bpy, numpy as np
from mathutils import Vector
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt

park, sky, spp = json.load(open(sys.argv[1])), np.load(sys.argv[2]), int(sys.argv[3]); SIZE = int(sys.argv[4]) if len(sys.argv) > 4 else park['atlas']
SUN = np.array([-.75, 0, .66]); SUN = SUN / np.linalg.norm(SUN) * math.cos(math.radians(31)); SUN[1] = math.sin(math.radians(31))      # wie js/gfx/sky.js
POWER, COLOR, TURN, RANGE = 3.7, (1, .82, .60), .4648, 2.5
ALB = dict(ground=(.34, .33, .31), ramp=(.52, .50, .47), bowl=(.25, .47, .58), deck=(.42, .40, .37), wall=(.40, .39, .37), mural=(.45, .30, .33), ledge=(.20, .20, .21), metal=(.45, .45, .47), stairs=(.42, .40, .38), wood=(.40, .28, .17), outer=(.30, .29, .26), soil=(.10, .07, .05), dark=(.03, .03, .035), banner=(.15, .12, .25))
t0 = time.time(); log = lambda *a: print('%6.1fs' % (time.time() - t0), *a, flush=True)
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.max_bounces = 4; sc.cycles.diffuse_bounces = 4
V, F, UV, MI, mats, key, n = [], [], [], [], [], {}, 0
ids = []
for k, p in enumerate(park['patches']):
    q = np.array(p['pos']).reshape(-1, 3); V.append(np.stack([q[:, 0], -q[:, 2], q[:, 1]], 1)); t = np.array(p['idx']).reshape(-1, 3); F.append(t + n); UV.append(np.array(p['uv2']).reshape(-1, 2)); n += len(q)
    c = ALB.get(p['mat'], tuple(v ** 1.6 * .6 for v in p['col'])); key.setdefault(c, len(key)); MI += [key[c]] * len(t); ids += [k + 1] * len(t)
V, F, UV = np.concatenate(V), np.concatenate(F), np.concatenate(UV)
me = bpy.data.meshes.new('park'); me.from_pydata(V.tolist(), [], F.tolist()); me.update(); ob = bpy.data.objects.new('park', me); sc.collection.objects.link(ob)
me.polygons.foreach_set('material_index', MI); me.polygons.foreach_set('use_smooth', [False] * len(F)); ul = me.uv_layers.new(name='lm'); L = np.empty(len(me.loops), int); me.loops.foreach_get('vertex_index', L); uv = UV[L].copy(); uv[:, 1] = 1 - uv[:, 1]; ul.data.foreach_set('uv', uv.ravel())
im = bpy.data.images.new('lm', SIZE, SIZE, float_buffer=True, is_data=True)
for c in key:
    m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); d = nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (*c, 1); o = nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(d.outputs[0], o.inputs[0])
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; nt.nodes.active = t; me.materials.append(m)
# Baumkronen: lockere Blattwolken als Schattenwerfer
rng = np.random.default_rng(3)
for x, y, z, k in park['trees']:
    v, f = [], []
    for _ in range(1500):
        d = rng.normal(size=3); d /= np.linalg.norm(d); c = np.array([x, -z, y + 3.9 * k]) + d * np.array([1.75, 1.75, 1.35]) * k * rng.uniform(.35, 1) ; a, b = rng.normal(size=(2, 3)) * .13 * k; i = len(v); v += [c - a, c + a, c + b]; f.append((i, i + 1, i + 2))
    for r0, h0, h1 in ((.085, 0, 3.2),):
        for s in range(6): a0, a1 = s * math.pi / 3, (s + 1) * math.pi / 3; i = len(v); v += [np.array([x + math.cos(a) * r0 * k, -z + math.sin(a) * r0 * k, y + h * k]) for a, h in ((a0, h0), (a1, h0), (a1, h1), (a0, h1))]; f.append((i, i + 1, i + 2, i + 3))
    tm = bpy.data.meshes.new('t'); tm.from_pydata([tuple(q) for q in v], [], f); tm.materials.append(bpy.data.materials.new('leaf')); tm.materials[0].diffuse_color = (.1, .2, .05, 1); sc.collection.objects.link(bpy.data.objects.new('t', tm))
# Himmel ohne Sonnenscheibe
h, w = sky.shape[:2]; s = sky[:h // 4 * 4, :w // 4 * 4].reshape(h // 4, 4, w // 4, 4, 3).mean((1, 3)).clip(0, 3.5); u = (np.arange(w // 4) + .5) / (w // 4)
wi = bpy.data.images.new('sky', w // 4, h // 4, float_buffer=True, is_data=True); px = np.ones((h // 4, w // 4, 4), 'f4'); px[..., :3] = s[::-1]; wi.pixels.foreach_set(px.ravel())
wd = bpy.data.worlds.new('w'); wd.use_nodes = True; nt = wd.node_tree; bg = nt.nodes['Background']; tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = wi; tx.interpolation = 'Linear'
# Richtung -> Bildlage wie im Spiel: u = atan2(x, -z)/2pi + .5 + TURN  (Blender: x, y=-z, z=y)
g = nt.nodes.new('ShaderNodeTexCoord'); sp = nt.nodes.new('ShaderNodeSeparateXYZ'); nt.links.new(g.outputs['Generated'], sp.inputs[0])
def M(op, a, b=None):
    x = nt.nodes.new('ShaderNodeMath'); x.operation = op
    for i, q in enumerate((a, b)):
        if q is None: continue
        if isinstance(q, (int, float)): x.inputs[i].default_value = q
        else: nt.links.new(q, x.inputs[i])
    return x.outputs[0]
uu = M('FRACT', M('ADD', M('DIVIDE', M('ARCTAN2', sp.outputs[0], sp.outputs[1]), 2 * math.pi), .5 + TURN)); vv = M('ADD', M('DIVIDE', M('ARCSINE', sp.outputs[2]), math.pi), .5)
cb = nt.nodes.new('ShaderNodeCombineXYZ'); nt.links.new(uu, cb.inputs[0]); nt.links.new(vv, cb.inputs[1]); nt.links.new(cb.outputs[0], tx.inputs[0]); nt.links.new(tx.outputs[0], bg.inputs[0]); sc.world = wd
li = bpy.data.lights.new('sun', 'SUN'); li.energy = POWER; li.color = COLOR; li.angle = math.radians(1.1); lo = bpy.data.objects.new('sun', li); lo.rotation_euler = Vector((SUN[0], -SUN[2], SUN[1])).to_track_quat('Z', 'Y').to_euler(); sc.collection.objects.link(lo)
bpy.context.view_layer.objects.active = ob; ob.select_set(True); bk = sc.render.bake; bk.margin = 2; bk.use_pass_color = False; bk.use_pass_direct = True
def bake(indirect, samples):
    bk.use_pass_indirect = indirect; sc.cycles.samples = samples; bpy.ops.object.bake(type='DIFFUSE', pass_filter={'DIRECT', 'INDIRECT'} if indirect else {'DIRECT'}); a = np.empty(SIZE * SIZE * 4, 'f4'); im.pixels.foreach_get(a); return a.reshape(SIZE, SIZE, 4)[::-1, :, :3].astype('f4').copy()
log('Szene', len(F)); bg.inputs[1].default_value = 0; B = bake(False, max(16, spp // 4)) * math.pi; log('Sonne'); bg.inputs[1].default_value = 1; A = bake(True, spp) * math.pi; log('Himmel und Streulicht')
# Stücknummer und Normale je Texel
idm = np.zeros((SIZE, SIZE), int); cosn = np.ones((SIZE, SIZE), 'f4'); N = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12; sd = np.array([SUN[0], -SUN[2], SUN[1]]); nl = (N @ sd).clip(0)
P = UV[F] * SIZE
from PIL import ImageDraw
di = Image.new('I', (SIZE, SIZE)); dr = ImageDraw.Draw(di); dn = Image.new('F', (SIZE, SIZE)); dq = ImageDraw.Draw(dn)
for t in range(len(F)): q = [tuple(v - .5) for v in P[t]]; dr.polygon(q, fill=int(ids[t]), outline=int(ids[t])); dq.polygon(q, fill=float(nl[t]), outline=float(nl[t]))
idm = np.array(di); cosn = np.array(dn); hit = idm > 0
vis = np.where(cosn > .03, B.mean(-1) / (POWER * np.mean(COLOR) * np.maximum(cosn, .03)), 0).clip(0, 1); vis = np.where(cosn < .12, vis * (cosn / .12), vis)
sky_ = (A - B).clip(0)
# nur innerhalb eines Stücks glätten
import scipy.ndimage as nd
for k, sl in enumerate(nd.find_objects(idm), 1):
    if sl is None: continue
    m = (idm[sl] == k).astype('f4')
    for arr, sig in ((sky_, 1.5), (vis[..., None], .5)):
        g = np.stack([gaussian_filter(arr[sl][..., c] * m, sig, truncate=3) for c in range(arr.shape[-1])], -1) / np.maximum(gaussian_filter(m, sig, truncate=3), 1e-4)[..., None]; arr[sl] = np.where(m[..., None] > 0, g, arr[sl])
i = distance_transform_edt(~hit, return_distances=False, return_indices=True); sky_ = sky_[i[0], i[1]]; vis = vis[i[0], i[1]]
print('Himmel', sky_[hit].mean(0), np.quantile(sky_[hit], [.01, .5, .99]), 'Sonne', vis[hit].mean())
Image.fromarray((np.sqrt(sky_ / RANGE).clip(0, 1) * 255).round().astype('u1')).save('../world/light.webp', quality=88, method=6); Image.fromarray((vis * 255).round().astype('u1')).convert('L').save('../world/sun.webp', quality=82, method=6); log('fertig')
