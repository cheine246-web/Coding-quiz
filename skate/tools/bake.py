"""Vereinfacht die simulierten Teile, legt Texturkoordinaten an und backt Falten (Normalen) und Schatten;
dazu Nähte, Taschen, Bündchen und Farbflächen als Masken.

  MH_ASSETS=... python3 bake.py jacket|tee|pants <bind.json> <ordner>    -> <ordner>/<teil>.npz, <teil>.png, <teil>_n.png
Textur: R = Helligkeit (Schatten, Falten, Nähte), G = zweite Farbe, B = Zierfarbe
"""
import json, os, sys
import numpy as np
import bpy, bmesh
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt
from wear import I, log, mesh_obj, nearest, ramp, read, setup, boots_posed, hood, boundary, clean_hems, TEE_HEM, HOOD_HEM, SLEEVE
from build_skater import BONES, SIDES, smooth, unskin, skin, vnormals

SIZE = 1024
def low(name, V, F, tris):
    o = mesh_obj(name, V, F); m = o.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, tris / len(F)); m.use_symmetry = False
    v, f = read(o, True); bpy.data.objects.remove(o); return v, f

def raster(uv, UT, vals, size):
    """vals je Eckpunkt (T,3,k) in die Textur schreiben"""
    out = np.zeros((size, size, vals.shape[-1])); hit = np.zeros((size, size), bool); q = uv[UT] * size; q[..., 1] = size - q[..., 1]
    for t in range(len(UT)):
        a, b, c = q[t]; x0, y0 = np.floor(q[t].min(0) - 1.5).astype(int).clip(0, size - 1); x1, y1 = np.ceil(q[t].max(0) + 1.5).astype(int).clip(0, size)
        X, Y = np.meshgrid(np.arange(x0, x1) + .5, np.arange(y0, y1) + .5); d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(d) < 1e-9: continue
        w1 = ((X - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (Y - a[1])) / d; w2 = ((b[0] - a[0]) * (Y - a[1]) - (X - a[0]) * (b[1] - a[1])) / d; w0 = 1 - w1 - w2
        e = -.12; m = (w0 >= e) & (w1 >= e) & (w2 >= e); inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
        s = np.s_[y0:y1, x0:x1]; put = m & (inside | ~hit[s]); val = w0[..., None] * vals[t, 0] + w1[..., None] * vals[t, 1] + w2[..., None] * vals[t, 2]
        out[s][put] = val[put]; hit[s] |= inside & m
    return out, hit

def vnormals_face(P, T): n = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)

def dilate(img, hit):
    i = distance_transform_edt(~hit, return_distances=False, return_indices=True); return img[i[0], i[1]]

def bake(lo, his, size, others):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.render.bake.use_selected_to_active = True; sc.render.bake.cage_extrusion = .022; sc.render.bake.max_ray_distance = .05; sc.render.bake.margin = 6
    w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = .22
    mat = bpy.data.materials.new('b'); mat.use_nodes = True; lo.data.materials.append(mat); nt = mat.node_tree; res = {}
    for kind, spp in (('NORMAL', 4), ('AO', 48)):
        im = bpy.data.images.new(kind, size, size, float_buffer=True, is_data=True); im.generated_color = (.5, .5, 1, 1)
        n = nt.nodes.new('ShaderNodeTexImage'); n.image = im; nt.nodes.active = n; sc.cycles.samples = spp
        for o in sc.collection.objects: o.select_set(False)
        for h in his: h.select_set(True)
        lo.select_set(True); bpy.context.view_layer.objects.active = lo; lo.hide_render = kind == 'AO'
        lo.hide_render = False; bpy.ops.object.bake(type=kind); a = np.empty(size * size * 4, 'f4'); im.pixels.foreach_get(a); res[kind] = a.reshape(size, size, 4)[::-1, :, :3].astype(float); log(kind)
    return res

# ---------------------------------------------------------------- Muster: X = Lage in der Ruhepose
def line(d, w, soft): return np.clip((w + soft - np.abs(d)) / soft, 0, 1)
def step(d, soft): return np.clip(.5 + d / soft, 0, 1)

class Mask:
    """Sammelt Höhe, Schattierung, zweite Farbe (B) und Zierfarbe (C)"""
    def __init__(s, X, texel): s.H = np.zeros(X.shape[:-1]); s.shade = np.ones(X.shape[:-1]); s.B = np.zeros(X.shape[:-1]); s.C = np.zeros(X.shape[:-1]); s.s = texel * 1.4
    def seam(s, d, on, stitch=.0045, trim=0):                              # Kappnaht: Rille mit Steppstich daneben
        s.H = s.H - .0016 * np.exp(-(d / .0022) ** 2) * on - .0006 * np.exp(-((np.abs(d) - stitch) / .0012) ** 2) * on
        st = np.exp(-((np.abs(d) - stitch) / .0011) ** 2) * on
        s.shade = s.shade * (1 - .40 * np.exp(-(d / .0020) ** 2) * on) * (1 - .15 * st * (1 - trim)); s.C = np.maximum(s.C, st * trim)
    def flap(s, d, on, up=.0022, trim=0):                                  # aufgesetzte Fläche, d < 0 innen
        s.H = s.H + up * np.clip(-d / .004, 0, 1) * on; st = np.exp(-((d + .005) / .0011) ** 2) * on
        s.shade = s.shade * (1 - .42 * np.exp(-(np.maximum(d, 0) / .004) ** 2) * (d > 0) * on) * (1 - .16 * st * (1 - trim)); s.C = np.maximum(s.C, st * trim)
    def rib(s, t, on, per=.0052): s.H = s.H + .0011 * np.sin(t * 2 * np.pi / per) * on; s.shade = s.shade * (1 - .10 * (.5 - .5 * np.sin(t * 2 * np.pi / per)) * on)
    def out(s): return s.shade, s.H, s.B.clip(0, 1), s.C.clip(0, 1)

def sleeves(X, w, J):
    """Weg entlang des Arms ab der Schulter, Weg vor dem Handgelenk, Winkel um den Arm"""
    z = X[..., 2]; A = np.zeros(z.shape); wr = np.full(z.shape, 9.); ang = np.zeros(z.shape)
    for q in SIDES:
        side = (z < 0) == (q == 'L'); a, b, h = J['uarm' + q], J['farm' + q], J['hand' + q]; d1 = (b - a) / np.linalg.norm(b - a); d2 = (h - b) / np.linalg.norm(h - b); far = w[..., I['farm' + q]] + w[..., I['hand' + q]] > .5
        A = np.where(side, np.where(far, np.linalg.norm(b - a) + (X - b) @ d2, (X - a) @ d1), A); wr = np.where(side, (h - X) @ d2, wr)
        c = a + ((X - a) @ d1)[..., None] * d1; e = X - c; ang = np.where(side, np.arctan2(e[..., 0], e[..., 1]), ang)
    return A, wr, ang

def pattern_tee(X, w, J, isHood, texel, facing):
    x, y, z = X[..., 0], X[..., 1], X[..., 2]; m = Mask(X, texel); arm = sum(w[..., I[n + q]] for q in SIDES for n in ('uarm', 'farm', 'hand')); ar = (arm > .5) * 1.; body = 1 - ar
    A, wr, ang = sleeves(X, w, J); hipY = J['thighL'][1]; up = np.linalg.norm(J['farmL'] - J['uarmL']) * SLEEVE
    m.seam(A - .012, ar); m.seam(up - .024 - A, ar); m.B = np.maximum(m.B, step(A - .012, m.s) * ar)
    m.seam(y - (hipY + TEE_HEM + .022), body); ne = np.linalg.norm((X - (J['neck'] + [.012, .004, 0])) * [1, 1.25, 1], axis=-1) - .098; col = step(-ne, m.s) * body; m.B = np.maximum(m.B, col); m.seam(ne, body); m.rib(np.arctan2(z, x) * .075, col, .0045)
    return m.out()

def pattern_jacket(X, w, J, isHood, texel, facing):
    x, y, z = X[..., 0], X[..., 1], X[..., 2]; az = np.abs(z); m = Mask(X, texel); arm = sum(w[..., I[n + q]] for q in SIDES for n in ('uarm', 'farm', 'hand')); ar = (arm > .5) & ~isHood; body = (arm <= .5) & ~isHood; fr = (body & (facing > .05)) * 1.
    A, wr, ang = sleeves(X, w, J); hipY, neckY = J['thighL'][1], J['neck'][1]; ar = ar * 1.; bo = body * 1.
    m.seam(A - .020, ar); cuff = step(.062 - wr, m.s) * ar; m.seam(wr - .062, ar); m.rib(ang * .045, cuff); hb = hipY + HOOD_HEM + .062; hem = step(hb - y, m.s) * bo; m.seam(y - hb, bo); m.rib(np.arctan2(z, x) * .17, hem)
    m.B = np.maximum(m.B, np.maximum(cuff, hem))
    v = y - (hipY + .125); d = np.maximum(np.maximum(az - .125, np.abs(v) - .085), (az * .80 + v * .60) - .118); m.flap(d, fr, .0032)          # Kängurutasche
    hd = isHood * 1.; m.B = np.maximum(m.B, hd * 0); m.seam(az - .002, hd * (x < J['neck'][0] - .05)); m.seam(np.linalg.norm(X - J['neck'], axis=-1) - .125, hd * 0)
    for q in (-1, 1):                                                       # Kordeln
        k = z * q - .034 - .006 * np.sin((y - neckY) * 30); on = fr * (y < neckY - .035) * (y > neckY - .185); m.C = np.maximum(m.C, line(k, .0032, m.s) * on); m.H = m.H + .003 * np.clip(1 - (k / .0038) ** 2, 0, 1) * on; m.shade = m.shade * (1 - .35 * np.exp(-((np.abs(k) - .006) / .003) ** 2) * on)
    return m.out()

def pattern_pants(X, w, J, isHood, texel, facing):
    x, y, z = X[..., 0], X[..., 1], X[..., 2]; az = np.abs(z); m = Mask(X, texel); hipY, kneeY, ankY = J['thighL'][1], J['shinL'][1], J['footL'][1]
    t = ramp(hipY - y, 0, hipY - ankY); lx = J['thighL'][0] + (J['footL'][0] - J['thighL'][0]) * t; lz = np.abs(J['thighL'][2]) + (np.abs(J['footL'][2]) - np.abs(J['thighL'][2])) * t; dx, dz = x - lx, az - lz
    leg = (y < hipY - .05) * 1.; ang = np.degrees(np.arctan2(dx, dz)); R = np.hypot(dx, dz); back = (x < lx) * 1.; front = 1 - back
    m.seam(ang * np.pi / 180 * R, (dz > 0) * 1., trim=.8); m.seam((np.abs(ang) - 180) * np.pi / 180 * R, leg * (dz < 0))
    for q, c in ((1, .0), ):                                                # Gesäßtaschen mit Ziernaht
        v = y - (hipY - .035); u = az - .088; d = np.maximum(np.maximum(np.abs(u) - .060 - .05 * v, v - .060), -v - .085 + np.abs(u) * .30); m.flap(d, back, .0026, .9); m.seam(v - .046, back * (d < -.004), trim=.8)
        arc = v + .008 - .020 * np.cos(u * 75); m.C = np.maximum(m.C, line(arc, .0008, m.s) * back * (d < -.008) * .7)
    pk = np.hypot(az - .175, (y - (hipY + .055)) * .9) - .088; m.seam(pk, front * (y < hipY + .07) * (az < .18), trim=.9)        # Eingriffstaschen
    m.seam(az, (y > hipY - .10) * 1., trim=.5); fly = np.maximum(z - .040, -(z + .004)); m.seam(np.hypot(np.maximum(z, 0) / .042, np.minimum(y - (hipY - .020), 0) / .05) * .04 - .04, front * (z > 0) * (z < .05) * (y > hipY - .075) * (y < hipY + .09), trim=.8)
    e = y - (ankY - .012); m.seam(e, leg, trim=.8); m.shade = m.shade * np.where((e < 0) & (leg > 0), .90, 1)
    # Waschung: Oberschenkel vorn, Knie und Gesäß heller (zweite Farbe als Verlauf)
    w1 = np.exp(-((ang - 88) / 42) ** 2) * np.exp(-((y - (kneeY + .17)) / .20) ** 2); w2 = np.exp(-((ang - 88) / 38) ** 2) * np.exp(-((y - kneeY + .02) / .07) ** 2); w3 = back * np.exp(-((az - .09) / .06) ** 2) * np.exp(-((y - hipY + .06) / .09) ** 2)
    m.B = np.maximum(m.B, np.clip(.62 * w1 + .5 * w2 + .5 * w3, 0, .8))
    return m.out()

# ---------------------------------------------------------------- Zusammenbau
if __name__ == '__main__':
    what, bind, out = sys.argv[1:4]; sex = sys.argv[4] if len(sys.argv) > 4 else 'm'; bpy.ops.wm.read_factory_settings(use_empty=True)
    ctx = setup(json.load(open(bind)), sex); B, BF, W, J, M, P, N = ctx
    sim = lambda n: (lambda d: (d['V'], d['F']))(np.load('%s/%s_sim.npz' % (out, n)))
    V, F = sim(what); V = smooth(V, F, len(V), 2, .4) ; parts = [(V, F, dict(jacket=7600, tee=5200, pants=6400)[what])]
    if what == 'jacket': hv, hf, hw = hood(ctx, .006); parts.append((skin(hv, hw, M), hf, 1700))
    his = []; LV = []; LF = []; hoodflag = []; n = 0
    for k, (v, f, t) in enumerate(parts):
        h = mesh_obj('hi%d' % k, v, f); h.data.polygons.foreach_set('use_smooth', [True] * len(f)); h.modifiers.new('s', 'SUBSURF').render_levels = 1; his.append(h)
        a, b = low('lo%d' % k, v, f, t); a = clean_hems(a, b, reach=3) if k == 0 else a; LV.append(a); LF.append(b + n); hoodflag.append(np.full(len(a), k)); n += len(a)
    LV, LF, hoodflag = np.concatenate(LV), np.concatenate(LF), np.concatenate(hoodflag); log('vereinfacht', len(LV), len(LF))
    # Gewichte: vom Körper übernommen, am Stoff geglättet
    src = W.copy()
    if what != 'pants':
        # Schoß hängt am Becken und legt sich über die Oberschenkel, wenn die Knie hochkommen; Hände und Kopf zählen nicht
        for s in SIDES: src[:, I['pelvis']] += .55 * src[:, I['thigh' + s]]; src[:, I['thigh' + s]] *= .45; src[:, I['farm' + s]] += src[:, I['hand' + s]]; src[:, I['hand' + s]] = 0
        src[:, I['neck']] += src[:, I['head']]; src[:, I['head']] = 0
    else:
        for s in SIDES: src[:, I['shin' + s]] += src[:, I['foot' + s]]; src[:, I['foot' + s]] = 0
        for a in ('uarm', 'farm', 'hand', 'clav'):
            for s in SIDES: src[:, I['pelvis']] += src[:, I[a + s]]; src[:, I[a + s]] = 0
    w = nearest(LV, P, src, 10); w = smooth(w, LF, len(LV), 9 if what == 'pants' else 14, .5)
    if what == 'jacket': m = hoodflag == 1; q = nearest(LV[m], skin(hv, hw, M), hw, 4); w[m] = q
    w = w.clip(0); w /= w.sum(1, keepdims=True); rest = unskin(LV, w, M); log('Gewichte')
    # Schnittteile wie beim Schneider: Kanten zwischen den Teilen werden Nähte der Texturaufteilung
    fc, fw = rest[LF].mean(1), w[LF].mean(1); fn = vnormals_face(rest, LF); lab = np.zeros(len(LF), int); G = lambda *n: sum(fw[:, I[x]] for x in n)
    if what != 'pants':
        hoodF = hoodflag[LF[:, 0]] == 1
        for k, s in enumerate(SIDES):
            a, e, h = J['uarm' + s], J['farm' + s], J['hand' + s]; m = (G('uarm' + s, 'farm' + s, 'hand' + s) > .5) & ~hoodF; far = G('farm' + s, 'hand' + s) > .5; t = np.where(far, 1 + (fc - e) @ (h - e) / ((h - e) @ (h - e)), np.clip((fc - a) @ (e - a) / ((e - a) @ (e - a)), 0, 1)); mid = np.where(far[:, None], e + (t[:, None] - 1) * (h - e), a + t[:, None] * (e - a)); lab[m] = 2 + 2 * k + (fc[m, 0] > mid[m, 0])
        m = lab == 0; lab[m] = fc[m, 0] > J['chest'][0] + .005
        lab[hoodF] = 6 + (fn[hoodF] @ np.array([-.75, -.45, 0]) > .05) + 2 * (np.abs(fc[hoodF, 2]) > .075) * (fc[hoodF, 0] > J['neck'][0] - .02) * (1 + (fc[hoodF, 2] > 0))
    else:
        t = ramp(-fc[:, 1], -J['thighL'][1], -J['footL'][1]); lx = J['thighL'][0] + (J['footL'][0] - J['thighL'][0]) * t; lab = 2 * (fc[:, 2] > 0) + (fc[:, 0] > lx)
    E = {}
    for f, t in enumerate(LF):
        for i in range(3): E.setdefault(tuple(sorted((t[i], t[(i + 1) % 3]))), []).append(f)
    pr = np.array([q for q in E.values() if len(q) == 2]); S1 = np.eye(lab.max() + 1)[lab]
    for _ in range(14): q = S1.copy(); np.add.at(q, pr[:, 0], S1[pr[:, 1]]); np.add.at(q, pr[:, 1], S1[pr[:, 0]]); S1 = q / q.sum(1, keepdims=True)
    lab = S1.argmax(1); cutE = {k for k, q in E.items() if len(q) == 2 and lab[q[0]] != lab[q[1]]}
    lo = mesh_obj('low', LV, LF); lo.data.polygons.foreach_set('use_smooth', [True] * len(lo.data.polygons)); lo.data.uv_layers.new(name='uv')
    for e in lo.data.edges: e.use_seam = tuple(sorted(e.vertices)) in cutE
    bpy.context.view_layer.objects.active = lo; lo.select_set(True); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.unwrap(method='MINIMUM_STRETCH', iterations=60, fill_holes=True, margin=.004); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.uv.pack_islands(shape_method='CONCAVE', margin=.006, rotate=True); bpy.ops.object.mode_set(mode='OBJECT')
    uv = np.empty(len(LF) * 6, 'f4'); lo.data.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2).astype(float); UT = np.arange(len(uv)).reshape(-1, 3); LF = np.array([p.vertices[:] for p in lo.data.polygons]); log('UV', lab.max() + 1, 'Teile', uv.min(), uv.max())
    # Körper, Boots und Nachbarteile werfen Schatten
    for v, f in [(P, BF)] + boots_posed(W, J, M): mesh_obj('occ', v, f)
    for o in dict(jacket=['pants'], tee=['pants'], pants=[])[what]:
        if o != what and os.path.exists('%s/%s_sim.npz' % (out, o)): mesh_obj('occ', *sim(o))
    r = bake(lo, his, SIZE, None)
    vals = np.concatenate([rest, w, hoodflag[:, None], smooth(vnormals(rest, LF), LF, len(LV), 25, .5)[:, :1]], 1)[LF]; img, hit = raster(uv, UT, vals, SIZE); log('gerastert', hit.mean().round(3))
    area = np.linalg.norm(np.cross(rest[LF][:, 1] - rest[LF][:, 0], rest[LF][:, 2] - rest[LF][:, 0]), axis=1).sum() / 2; texel = np.sqrt(area / hit.sum()); print('Texel', round(texel * 1000, 2), 'mm')
    shade, H, zone, trim = dict(jacket=pattern_jacket, tee=pattern_tee, pants=pattern_pants)[what](img[..., :3], img[..., 3:23], J, img[..., 23] > .5, texel, img[..., 24])
    ao = r['AO'].mean(-1); nrm = r['NORMAL'] * 2 - 1; bad = nrm[..., 2] < .35; bad = gaussian_filter(bad.astype(float), 2) > .02; nrm[bad] = [0, 0, 1]
    H = dilate(H, hit); gy, gx = np.gradient(gaussian_filter(H, .6), texel); add = np.stack([-gx, gy, 0 * gx], -1) * .9
    nn = nrm + add; nn /= np.linalg.norm(nn, axis=-1, keepdims=True) + 1e-9; nn = dilate(nn, hit)
    curv = gaussian_filter(nrm[..., 0], 1) * 0                                              # (Falten zeigt die Normalenkarte)
    base = .44 if what != 'pants' else .52; R = (base + (1 - base) * np.clip(ao, 0, 1) ** .9) * shade * .92; R = R / np.quantile(R[hit], .9) * .84
    tex = dilate(np.stack([R, zone, trim], -1).clip(0, 1), hit)
    Image.fromarray((tex * 255).round().astype('u1')).save('%s/%s.png' % (out, what)); Image.fromarray(((nn * .5 + .5) * 255).round().clip(0, 255).astype('u1')).save('%s/%s_n.png' % (out, what))
    b = boundary(LF, len(LV)); loose = np.zeros(len(LV)); d = np.sqrt(((LV[:, None] - P[None, ::7]) ** 2).sum(-1).min(1)); loose = np.clip((d - .02) / .05, 0, 1)
    np.savez('%s/%s.npz' % (out, what), V=LV, F=LF, uv=uv, UT=UT, W=w, rest=rest, hood=hoodflag, loose=loose); log('fertig')
