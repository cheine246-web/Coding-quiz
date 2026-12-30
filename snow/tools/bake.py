"""Vereinfacht die simulierten Teile, legt Texturkoordinaten an und backt Falten (Normalen) und Schatten;
dazu Nähte, Taschen, Reißverschluss und Farbflächen als Masken.

  MH_ASSETS=... python3 bake.py jacket|pants <bind.json> <ordner>    -> <ordner>/<teil>.npz, <teil>.png, <teil>_n.png
Textur: R = Helligkeit (Schatten, Falten, Nähte), G = zweite Farbe, B = Zierfarbe
"""
import json, os, sys
import numpy as np
import bpy, bmesh
from PIL import Image
from scipy.ndimage import gaussian_filter, distance_transform_edt
from wear import I, log, mesh_obj, nearest, ramp, read, setup, boots_posed, hood, boundary
from build_rider import BONES, SIDES, smooth, unskin, skin, vnormals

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

def pattern_jacket(X, w, J, isHood, texel, facing):
    x, y, z = X[..., 0], X[..., 1], X[..., 2]; az = np.abs(z); s = texel * 1.4; W = lambda n: w[..., I[n]]
    arm = sum(W(n + q) for q in SIDES for n in ('uarm', 'farm', 'hand')); body = (arm < .5) & ~isHood; front = body & (facing > .05); back = body & ~front
    H = np.zeros(x.shape); shade = np.ones(x.shape); B = np.zeros(x.shape); C = np.zeros(x.shape)
    def seam(d, on, stitch=.0045):                                         # Kappnaht: Rille mit Steppstich daneben
        nonlocal H, shade
        H = H - .0016 * np.exp(-(d / .0022) ** 2) * on - .0006 * np.exp(-((np.abs(d) - stitch) / .0012) ** 2) * on
        shade = shade * (1 - .42 * np.exp(-(d / .0020) ** 2) * on) * (1 - .16 * np.exp(-((np.abs(d) - stitch) / .0010) ** 2) * on)
    def flap(u, v, a, b, on, r=.006, up=.0022):                            # aufgesetzte Fläche |u|<a, |v|<b
        nonlocal H, shade
        d = np.maximum(np.abs(u) - a, np.abs(v) - b); H = H + up * np.clip(-d / .004, 0, 1) * on
        shade = shade * (1 - .45 * np.exp(-(np.maximum(d, 0) / .004) ** 2) * (d > 0) * on) * (1 - .18 * np.exp(-((d + .005) / .001) ** 2) * on)
        return d
    neckY, hipY, shY = J['neck'][1], J['thighL'][1], J['uarmL'][1]
    # Sattel: Brust und Schultern in der zweiten Farbe, Kante läuft schräg über Brust, Rücken und Ärmel
    # Weg entlang des Arms ab der Schulter
    armS = np.zeros(x.shape); fromW = np.full(x.shape, 9.)
    for q in SIDES:
        side = (z < 0) == (q == 'L'); a, b, h = J['uarm' + q], J['farm' + q], J['hand' + q]; d1 = (b - a) / np.linalg.norm(b - a); d2 = (h - b) / np.linalg.norm(h - b)
        t = np.where(W('farm' + q) + W('hand' + q) > .5, np.linalg.norm(b - a) + (X - b) @ d2, (X - a) @ d1); armS = np.where(side, t, armS); fromW = np.where(side & (arm > .5), (h - X) @ d2, fromW)
    yoke = np.where(arm > .5, .125 - armS, y - (shY - .115 + az * .10))
    on = (~isHood).astype(float); B = np.maximum(B, step(yoke, s) * on); C = np.maximum(C, line(yoke + .012, .0055, s) * on); seam(yoke, on)
    # Reißverschluss mit Blende
    zf = front * 1.; dz = np.abs(z - .004); shade = shade * (1 - .80 * line(z - .004, .0042, s) * zf); teeth = .5 + .5 * np.sin(y * 2 * np.pi / .0042)
    shade = shade * (1 + 1.6 * teeth * line(z - .004, .0016, s) * zf); H = H + .0022 * np.clip((dz - .005) / .003, 0, 1) * np.clip((.030 - dz) / .003, 0, 1) * zf; seam(dz - .030, zf, .004)
    # Brusttasche mit Schrägreißverschluss, zwei Klappentaschen, Handwärmer
    u, v = z + .092, y - (shY - .185); r = (u * .94 - v * .34, u * .34 + v * .94); zp = (np.abs(r[0]) < .046) * zf; shade = shade * (1 - .72 * line(r[1], .0030, s) * zp); H = H + .0012 * line(r[1], .0085, .003) * zp; seam(np.abs(r[1]) - .0095, zp, .0)
    C = np.maximum(C, ((np.abs(r[0] - .050) < .005) & (np.abs(r[1] + .010) < .014)) * zf)
    for q in (-1, 1):
        u = z * q - .102; v = y - (hipY + .062); flap(u, v + .004, .052, .066, zf); d = flap(u, v - .058, .055, .022, zf, up=.0030); B = np.maximum(B, step(-d, s) * zf)
        shade = shade * (1 - .75 * (((u) ** 2 + (v - .046) ** 2) < .0040 ** 2) * zf)
    # Rücken: Mittelnaht unter dem Sattel, Taillenzug, Saum
    bk = back * 1.; seam(az - (.118 + .18 * np.clip(y - hipY, 0, .3) ** 1.4), bk * (yoke < -.02)); seam(y - (hipY + .165), body * (dz > .03) * 1.)
    hemd = y - (hipY - .073); seam(hemd, body * 1.); shade = shade * np.where(body & (hemd < -.004), .90, 1)
    C = np.maximum(C, ((np.abs(az - .165) < .010) & (np.abs(y - (hipY + .165)) < .007)) * body)
    # Ärmel: Ellbogennaht, Bündchen mit Klettriegel, Logo-Band am Oberarm
    ar = (arm > .5) * (~isHood) * 1.; seam(fromW - .058, ar); B = np.maximum(B, step(.056 - fromW, s) * ar); seam(armS - .285, ar); low_ = x - J['farmL'][0]
    flap(fromW - .030, low_ - .012, .015, .026, ar); C = np.maximum(C, line(fromW - .068, .0045, s) * ar)
    # Kapuze: Mittelnähte, Kante
    hd = isHood * 1.; B = np.maximum(B, hd * 1.); seam(az - .040, hd * (x < J['neck'][0] - .10)); C = np.maximum(C, line(az, .0065, s) * hd * (x < J['neck'][0] - .155))
    return shade, H, B, C

def pattern_pants(X, w, J, isHood, texel, facing):
    x, y, z = X[..., 0], X[..., 1], X[..., 2]; az = np.abs(z); s = texel * 1.4; H = np.zeros(x.shape); shade = np.ones(x.shape); B = np.zeros(x.shape); C = np.zeros(x.shape)
    hipY, kneeY, ankY = J['thighL'][1], J['shinL'][1], J['footL'][1]
    t = ramp(hipY - y, 0, hipY - ankY); lx = J['thighL'][0] + (J['footL'][0] - J['thighL'][0]) * t; lz = np.abs(J['thighL'][2]) + (np.abs(J['footL'][2]) - np.abs(J['thighL'][2])) * t; dx, dz = x - lx, az - lz
    leg = (y < hipY - .05) * 1.; ang = np.degrees(np.arctan2(dx, dz)); R = np.hypot(dx, dz)                      # 0 = außen, 90 = vorn
    def seam(d, on, stitch=.0045):
        nonlocal H, shade
        H = H - .0016 * np.exp(-(d / .0022) ** 2) * on - .0006 * np.exp(-((np.abs(d) - stitch) / .0012) ** 2) * on
        shade = shade * (1 - .42 * np.exp(-(d / .0020) ** 2) * on) * (1 - .16 * np.exp(-((np.abs(d) - stitch) / .0010) ** 2) * on)
    out = np.exp(-((ang + 0) / 60) ** 2) > .4
    seam(ang * np.pi / 180 * R, leg * (dz > 0)); seam((np.abs(ang) - 180) * np.pi / 180 * R, leg * (dz < 0))        # Außen- und Innennaht
    # Knie: vorgeformt, abgesetzte Partie darunter
    fr = ((ang > 12) & (ang < 168)) * leg; k1 = y - (kneeY + .115 + .0012 * (ang - 90) * .2); k2 = y - (kneeY - .115); seam(k1, fr); seam(k2, fr); seam(y - kneeY - .0, fr * (np.abs(ang - 90) < 26) * 0)
    shinp = y - (kneeY - .155 + .00075 * (ang - 60)); B = np.maximum(B, step(-shinp, s) * leg); C = np.maximum(C, line(shinp - .010, .0045, s) * leg); seam(shinp, leg)
    # Cargotasche außen am Oberschenkel
    u, v = ang * np.pi / 180 * R - .012, y - (kneeY + .215); on = leg * (dz > 0)
    for a, b, c, up in ((.062, .078, 0, .0026), (.066, .024, .066, .0036)):
        d = np.maximum(np.abs(u) - a, np.abs(v - c) - b); H = H + up * np.clip(-d / .004, 0, 1) * on; shade = shade * (1 - .45 * np.exp(-(np.maximum(d, 0) / .004) ** 2) * (d > 0) * on) * (1 - .18 * np.exp(-((d + .005) / .001) ** 2) * on)
    B = np.maximum(B, step(-d, s) * on); C = np.maximum(C, ((np.abs(u - .046) < .007) & (np.abs(v - .066) < .012)) * on)
    # Lüftungsreißverschluss innen/hinten, Saumverstärkung, Schritt- und Gesäßnaht
    seam(az, (y > hipY - .09) * 1.); e = y - (ankY + .035); seam(e, leg); shade = shade * np.where((e < 0) & (leg > 0), .72, 1)
    return shade, H, B, C

# ---------------------------------------------------------------- Zusammenbau
if __name__ == '__main__':
    what, bind, out = sys.argv[1:4]; bpy.ops.wm.read_factory_settings(use_empty=True)
    ctx = setup(json.load(open(bind))); B, BF, W, J, M, P, N = ctx
    sim = lambda n: (lambda d: (d['V'], d['F']))(np.load('%s/%s_sim.npz' % (out, n)))
    V, F = sim(what); V = smooth(V, F, len(V), 2, .4) ; parts = [(V, F, 8200 if what == 'jacket' else 6200)]
    if what == 'jacket': hv, hf, hw = hood(ctx, .006); parts.append((skin(hv, hw, M), hf, 1700))
    his = []; LV = []; LF = []; hoodflag = []; n = 0
    for k, (v, f, t) in enumerate(parts):
        h = mesh_obj('hi%d' % k, v, f); h.data.polygons.foreach_set('use_smooth', [True] * len(f)); h.modifiers.new('s', 'SUBSURF').render_levels = 1; his.append(h)
        a, b = low('lo%d' % k, v, f, t); LV.append(a); LF.append(b + n); hoodflag.append(np.full(len(a), k)); n += len(a)
    LV, LF, hoodflag = np.concatenate(LV), np.concatenate(LF), np.concatenate(hoodflag); log('vereinfacht', len(LV), len(LF))
    # Gewichte: vom Körper übernommen, am Stoff geglättet
    src = W.copy()
    if what == 'jacket':
        # Schoß hängt am Becken und legt sich über die Oberschenkel, wenn die Knie hochkommen; Hände und Kopf zählen nicht
        for s in SIDES: src[:, I['pelvis']] += .30 * src[:, I['thigh' + s]]; src[:, I['thigh' + s]] *= .70; src[:, I['farm' + s]] += src[:, I['hand' + s]]; src[:, I['hand' + s]] = 0
        src[:, I['neck']] += src[:, I['head']]; src[:, I['head']] = 0
    else:
        for s in SIDES: src[:, I['shin' + s]] += src[:, I['foot' + s]]; src[:, I['foot' + s]] = 0
        for a in ('uarm', 'farm', 'hand', 'clav'):
            for s in SIDES: src[:, I['pelvis']] += src[:, I[a + s]]; src[:, I[a + s]] = 0
    w = nearest(LV, P, src, 10); w = smooth(w, LF, len(LV), 14 if what == 'jacket' else 9, .5)
    if what == 'jacket': m = hoodflag == 1; q = nearest(LV[m], skin(hv, hw, M), hw, 4); w[m] = q
    w = w.clip(0); w /= w.sum(1, keepdims=True); rest = unskin(LV, w, M); log('Gewichte')
    # Schnittteile wie beim Schneider: Kanten zwischen den Teilen werden Nähte der Texturaufteilung
    fc, fw = rest[LF].mean(1), w[LF].mean(1); fn = vnormals_face(rest, LF); lab = np.zeros(len(LF), int); G = lambda *n: sum(fw[:, I[x]] for x in n)
    if what == 'jacket':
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
    for o in ('jacket', 'pants'):
        if o != what and os.path.exists('%s/%s_sim.npz' % (out, o)): mesh_obj('occ', *sim(o))
    r = bake(lo, his, SIZE, None)
    vals = np.concatenate([rest, w, hoodflag[:, None], smooth(vnormals(rest, LF), LF, len(LV), 25, .5)[:, :1]], 1)[LF]; img, hit = raster(uv, UT, vals, SIZE); log('gerastert', hit.mean().round(3))
    area = np.linalg.norm(np.cross(rest[LF][:, 1] - rest[LF][:, 0], rest[LF][:, 2] - rest[LF][:, 0]), axis=1).sum() / 2; texel = np.sqrt(area / hit.sum()); print('Texel', round(texel * 1000, 2), 'mm')
    shade, H, zone, trim = dict(jacket=pattern_jacket, pants=pattern_pants)[what](img[..., :3], img[..., 3:23], J, img[..., 23] > .5, texel, img[..., 24])
    ao = r['AO'].mean(-1); nrm = r['NORMAL'] * 2 - 1; bad = nrm[..., 2] < .35; bad = gaussian_filter(bad.astype(float), 2) > .02; nrm[bad] = [0, 0, 1]
    H = dilate(H, hit); gy, gx = np.gradient(gaussian_filter(H, .6), texel); add = np.stack([-gx, gy, 0 * gx], -1) * .9
    nn = nrm + add; nn /= np.linalg.norm(nn, axis=-1, keepdims=True) + 1e-9; nn = dilate(nn, hit)
    curv = gaussian_filter(nrm[..., 0], 1) * 0                                              # (Falten zeigt die Normalenkarte)
    base = .34 if what == 'jacket' else .52; R = (base + (1 - base) * np.clip(ao, 0, 1) ** .9) * shade * .92; R = R / np.quantile(R[hit], .9) * .84
    tex = dilate(np.stack([R, zone, trim], -1).clip(0, 1), hit)
    Image.fromarray((tex * 255).round().astype('u1')).save('%s/%s.png' % (out, what)); Image.fromarray(((nn * .5 + .5) * 255).round().clip(0, 255).astype('u1')).save('%s/%s_n.png' % (out, what))
    b = boundary(LF, len(LV)); loose = np.zeros(len(LV)); d = np.sqrt(((LV[:, None] - P[None, ::7]) ** 2).sum(-1).min(1)); loose = np.clip((d - .02) / .05, 0, 1)
    np.savez('%s/%s.npz' % (out, what), V=LV, F=LF, uv=uv, UT=UT, W=w, rest=rest, hood=hoodflag, loose=loose); log('fertig')
