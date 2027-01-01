"""Schneidert T-Shirt, Kapuzenpulli und Hose: weite Hülle um den Körper in Fahrhaltung legen, mit Blender als
Stoff simulieren (Falten), danach vereinfachen und Falten/Schatten in Texturen backen.

  MH_ASSETS=... python3 wear.py jacket|tee|pants <bind.json> <ausgabeordner>      (braucht bpy, scikit-image, scipy)
bind.json = Knochenlage der Haltung, in der genäht wird (rider.js: POSE.bind).
"""
import json, sys, time
import numpy as np
import bpy, bmesh
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree
from skimage.measure import marching_cubes
from build_skater import BONES, SIDES, base_body, vnormals, smooth, bind_matrices, skin, unskin
from boots import boot_mesh, shape

I = {n: i for i, n in enumerate(BONES)}
T0 = time.time()
log = lambda *a: print('%5.1fs' % (time.time() - T0), *a, flush=True)

# ---------------------------------------------------------------- Hülle
def envelope(P, N, offset, lo, hi, h=.0125, blur=1.15):
    """Glatte Hülle im Abstand offset(v) um die Punktwolke P"""
    n = np.ceil((hi - lo) / h).astype(int) + 1
    g = np.stack(np.meshgrid(*[lo[k] + np.arange(n[k]) * h for k in range(3)], indexing='ij'), -1).reshape(-1, 3)
    d, i = cKDTree(P).query(g, k=5, workers=-1)
    w = 1 / (d + .004) ** 2; w /= w.sum(1, keepdims=True)
    q = (P[i] * w[..., None]).sum(1); m = (N[i] * w[..., None]).sum(1); m /= np.linalg.norm(m, axis=1, keepdims=True) + 1e-9
    s = ((g - q) * m).sum(1); near = np.sign(s) * np.minimum(d[:, 0], 9)
    f = np.where(d[:, 0] < .02, s, near) - (offset[i] * w).sum(1)
    f = gaussian_filter(f.reshape(n).clip(-.12, .12), blur)
    V, F, _, _ = marching_cubes(f, 0, spacing=(h, h, h))
    V = V + lo; F = F if np.einsum('ij,ij->', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]])) > 0 else F[:, ::-1]
    return smooth(V, F, len(V), 4, .5), F

def nearest(V, P, W, k=8):
    d, i = cKDTree(P).query(V, k=k, workers=-1); w = 1 / (d + .006) ** 2; w /= w.sum(1, keepdims=True)
    return (W[i] * w[..., None]).sum(1)

def mesh_obj(name, V, F):
    me = bpy.data.meshes.new(name); me.from_pydata(np.asarray(V, float).tolist(), [], np.asarray(F, int).tolist()); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o); return o

def read(o, dep=False):
    if dep: o = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = o.data; V = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', V)
    me.calc_loop_triangles(); F = np.empty(len(me.loop_triangles) * 3, int); me.loop_triangles.foreach_get('vertices', F)
    return V.reshape(-1, 3), F.reshape(-1, 3)

def cut(V, F, cuts):
    """cuts: (Flächenauswahl(V)->bool je Punkt, Punkt, Normale nach außen)"""
    o = mesh_obj('cut', V, F)
    for sel, co, no in cuts:
        bm = bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
        X = np.array([v.co[:] for v in bm.verts]); s = sel(X)
        fs = [f for f in bm.faces if any(s[v.index] for v in f.verts)]
        geom = list({*fs, *(e for f in fs for e in f.edges), *(v for f in fs for v in f.verts)})
        bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_outer=True, dist=1e-4)
        bm.to_mesh(o.data); bm.free()
    # nur das größte zusammenhängende Stück behalten
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0008); seen = set(); best = []
    for v in bm.verts:
        if v in seen: continue
        st = [v]; seen.add(v); part = []
        while st:
            a = st.pop(); part.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if b not in seen: seen.add(b); st.append(b)
        if len(part) > len(best): best = part
    keep = set(best); bmesh.ops.delete(bm, geom=[v for v in bm.verts if v not in keep], context='VERTS')
    bm.to_mesh(o.data); bm.free(); V, F = read(o); bpy.data.objects.remove(o); return V, F

def boundary(F, n):
    e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), 1); u, c = np.unique(e, axis=0, return_counts=True)
    b = np.zeros(n, bool); b[u[c == 1].ravel()] = True; return b

def sew(name, V, F, colliders, pin, frames, **kw):
    """Stoff fallen lassen. kw: Stoffwerte"""
    sc = bpy.context.scene; sc.gravity = (0, -9.81, 0); sc.frame_start = 1; sc.frame_end = frames
    for k, (cv, cf) in enumerate(colliders):
        c = mesh_obj('col%d' % k, cv, cf); c.modifiers.new('c', 'COLLISION'); c.collision.thickness_outer = .004; c.collision.thickness_inner = .02; c.collision.cloth_friction = 12
    o = mesh_obj(name, V, F); g = o.vertex_groups.new(name='pin')
    for w in np.unique(np.round(pin, 2)):
        if w > 0: g.add(np.nonzero(np.round(pin, 2) == w)[0].tolist(), float(w), 'REPLACE')
    m = o.modifiers.new('cloth', 'CLOTH'); s = m.settings; s.vertex_group_mass = 'pin'; s.quality = 5; s.mass = .35
    s.tension_stiffness = s.compression_stiffness = 18; s.shear_stiffness = 6; s.bending_stiffness = .8; s.air_damping = 3; s.pin_stiffness = 1
    for k, v in kw.items(): setattr(s, k, v)
    m.collision_settings.distance_min = .006; m.collision_settings.collision_quality = 2
    m.collision_settings.use_self_collision = True; m.collision_settings.self_distance_min = .006
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    for f in range(1, frames + 1):
        sc.frame_set(f)
        if f % 10 == 0: log(name, 'Bild', f)
    V2, F2 = read(o, True); bpy.data.objects.remove(o); return V2, F2

# ---------------------------------------------------------------- Kleidungsstücke
def setup(bind):
    B, BF, W, J = base_body('m'); M = bind_matrices(bind['m']); P = skin(B, W, M); N = vnormals(P, BF)
    return B, BF, W, J, M, P, N

def point(M, b, p): return (M[I[b]] @ np.append(p, 1))[:3]
def direction(M, b, d): return M[I[b]][:3, :3] @ np.asarray(d, float)
ramp = lambda x, a, b: np.clip((x - a) / (b - a), 0, 1)

def boots_posed(W, J, M):
    out = []
    for s in SIDES:
        V, F, _ = boot_mesh(J, s, .011); w = np.zeros((len(V), len(BONES))); w[:, I['foot' + s]] = 1
        out.append((skin(V, w, M), F))
    return out

def jacket(ctx, pants=None):
    B, BF, W, J, M, P, N = ctx
    y, arm = B[:, 1], W[:, [I[n + s] for s in SIDES for n in ('uarm', 'farm')]].sum(1)
    farm = W[:, [I['farmL'], I['farmR']]].sum(1); hand = W[:, [I['handL'], I['handR']]].sum(1); head = W[:, I['head']] + W[:, I['neck']]
    waist = J['thighL'][1]; hem = waist - .10
    off = .034 + .014 * arm + .008 * farm + .046 * ramp(y, waist + .26, waist - .02) * (1 - arm)          # nach unten weiter
    off = np.where(y > J['uarmL'][1] - .02, off - .010 * (1 - farm), off)
    off = off * (1 - hand) * (1 - .55 * head) * ramp(y, hem - .16, hem - .05) + .02 * hand
    V, F = envelope(P, N, off, np.array([-.62, .42, -.80]), np.array([.62, 1.66, .80])); log('Hülle', len(V))
    who = lambda X: nearest(X, P, W, 4)
    A = [I[n + s] for s in SIDES for n in ('uarm', 'farm', 'hand')]
    cuts = [(lambda X: who(X)[:, A].sum(1) < .5, point(M, 'pelvis', [0, hem, 0]), direction(M, 'pelvis', [.10, -1, 0]))]
    for k, s in enumerate(SIDES):
        ax = J['hand' + s] - J['farm' + s]; ax /= np.linalg.norm(ax); ids = [I['farm' + s], I['hand' + s]]
        cuts.append((lambda X, ids=ids: who(X)[:, ids].sum(1) > .5, point(M, 'farm' + s, J['hand' + s] + ax * .005), direction(M, 'farm' + s, ax)))
    cuts.append((lambda X: who(X)[:, [I['neck'], I['head']]].sum(1) > .25, point(M, 'neck', J['neck'] + [0, .052, 0]), direction(M, 'neck', [.30, 1, 0])))
    V, F = cut(V, F, cuts); w = who(V); b = boundary(F, len(V)); log('Schnitt', len(V), len(F))
    neck = w[:, [I['neck'], I['head']]].sum(1); hnd = w[:, [I['handL'], I['handR']]].sum(1)
    pin = np.where(neck > .22, 1, 0.); pin = np.maximum(pin, np.where(b & (w[:, A].sum(1) > .5), 1, 0))
    pin = np.maximum(pin, .02 * (w[:, I['chest']] + w[:, I['clavL']] + w[:, I['clavR']]))
    return V, F, pin, dict(shrink_min=-.09, bending_stiffness=60), 40

def tee(ctx):
    """Weites T-Shirt: halbe Ärmel, runder Ausschnitt"""
    B, BF, W, J, M, P, N = ctx
    y, arm = B[:, 1], W[:, [I[n + s] for s in SIDES for n in ('uarm', 'farm', 'hand')]].sum(1); head = W[:, I['head']] + W[:, I['neck']]
    waist = J['thighL'][1]; hem = waist - .115
    off = .019 + .026 * arm + .050 * ramp(y, waist + .30, waist - .02) * (1 - arm); off = np.where(y > J['uarmL'][1] - .01, off - .011, off)
    off = off * (1 - .7 * head) * ramp(y, hem - .16, hem - .05)
    V, F = envelope(P, N, off, np.array([-.62, .40, -.80]), np.array([.62, 1.66, .80])); log('Hülle', len(V))
    who = lambda X: nearest(X, P, W, 4); A = [I[n + s] for s in SIDES for n in ('uarm', 'farm', 'hand')]
    cuts = [(lambda X: who(X)[:, A].sum(1) < .5, point(M, 'pelvis', [0, hem, 0]), direction(M, 'pelvis', [.06, -1, 0]))]
    for s in SIDES:
        ax = J['farm' + s] - J['uarm' + s]; ids = [I[n + s] for n in ('uarm', 'farm', 'hand')]
        cuts.append((lambda X, ids=ids: who(X)[:, ids].sum(1) > .5, point(M, 'uarm' + s, J['uarm' + s] + ax * .80), direction(M, 'uarm' + s, ax / np.linalg.norm(ax))))
    cuts.append((lambda X: who(X)[:, [I['neck'], I['head']]].sum(1) > .10, point(M, 'chest', J['neck'] + [.005, -.006, 0]), direction(M, 'chest', [.42, 1, 0])))
    V, F = cut(V, F, cuts); w = who(V); b = boundary(F, len(V)); log('Schnitt', len(V), len(F))
    top = unskin(V, w, M)[:, 1] > J['neck'][1] - .09
    pin = np.where(b & top & (w[:, A].sum(1) < .3), 1, 0.); pin = np.maximum(pin, .015 * (w[:, I['chest']] + w[:, I['clavL']] + w[:, I['clavR']]))
    return V, F, pin, dict(shrink_min=-.05, bending_stiffness=12), 42

def pants(ctx):
    B, BF, W, J, M, P, N = ctx
    y = B[:, 1]; waist = J['thighL'][1]; knee = J['shinL'][1]; ank = J['footL'][1]
    leg = W[:, [I[n + s] for s in SIDES for n in ('thigh', 'shin', 'foot')]].sum(1)
    arm = W[:, [I[n + s] for s in SIDES for n in ('uarm', 'farm', 'hand')]].sum(1)
    off = .009 + .050 * ramp(y, waist - .04, waist - .26) + .020 * ramp(y, knee + .08, ank + .05)
    off = np.where(arm > .3, -.02, off)
    boots = boots_posed(W, J, M); foot = W[:, [I['footL'], I['footR']]].sum(1); off = off * (1 - foot)
    BL = shape(.011)[0]; shaft = .040 * ramp(BL[:, 1] - .55 * BL[:, 0], .035, .075)
    CP = np.concatenate([P] + [v for v, _ in boots]); CN = np.concatenate([N] + [vnormals(v, f) for v, f in boots])
    CO = np.concatenate([off] + [shaft for _ in boots]); CW = np.concatenate([W] + [np.eye(len(BONES))[[I['foot' + s]] * len(v)] for s, (v, _) in zip(SIDES, boots)])
    V, F = envelope(CP, CN, CO, np.array([-.60, -.02, -.55]), np.array([.62, 1.12, .55])); log('Hülle', len(V))
    who = lambda X: nearest(X, CP, CW, 4)
    cuts = [(lambda X: who(X)[:, [I['shinL'], I['shinR'], I['footL'], I['footR']]].sum(1) < .5, point(M, 'pelvis', [0, waist + .09, 0]), direction(M, 'pelvis', [0, 1, 0]))]
    for s in SIDES:
        up = J['foot' + s] - J['shin' + s]; up /= np.linalg.norm(up); ids = [I['shin' + s], I['foot' + s]]
        cuts.append((lambda X, ids=ids: who(X)[:, ids].sum(1) > .5, point(M, 'foot' + s, [J['foot' + s][0], .050, J['foot' + s][2]]), direction(M, 'foot' + s, [.50, -1, 0])))
    V, F = cut(V, F, cuts); w = who(V); b = boundary(F, len(V)); log('Schnitt', len(V), len(F))
    shin = w[:, [I['shinL'], I['shinR'], I['footL'], I['footR']]].sum(1)
    pin = np.where((shin < .3) & (w[:, I['spine1']] + w[:, I['spine2']] > .12), 1, 0.); pin = np.maximum(pin, np.where(b, np.where(shin > .5, .9, 1), 0))
    return V, F, pin, dict(shrink_min=-.12, bending_stiffness=60), 45

def hood(ctx, h=.009):
    """Kapuze, die im Nacken liegt: Wulst um den Kragen, hinten ein hängender Beutel mit Öffnung"""
    B, BF, W, J, M, P, N = ctx; n = J['neck']; lo, hi = n + [-.25, -.26, -.20], n + [.17, .12, .20]
    c = np.ceil((hi - lo) / h).astype(int) + 1; p = np.stack(np.meshgrid(*[lo[k] + np.arange(c[k]) * h for k in range(3)], indexing='ij'), -1) - n
    x, y, z = p[..., 0], p[..., 1], p[..., 2]; a = np.arctan2(z, -(x - .015))                        # 0 = hinten
    f = np.abs(a) / np.pi; k = np.clip(1 - f / .80, 0, 1)
    rad = .118 + .010 * k; cy = -.012 + .020 * k - .085 * ramp(f, .42, .80)
    r = .016 + .026 * k ** .8; q = np.hypot((np.hypot((x - .015) * 1.0, z * .94) - rad), (y - cy) * .85)
    tube = q - r + .04 * ramp(f, .74, .82)
    ell = lambda c, s: (np.linalg.norm((p - np.array(c)) / np.array(s), axis=-1) - 1) * min(s)
    bag = ell([-.150, -.075, 0], [.046, .115, .118]); tip = ell([-.165, -.150, 0], [.030, .060, .050])
    from boots import smin
    g = smin(smin(tube, bag, .035), tip, .03)
    fold = .0045 * np.sin(z * 62 + 2.5 * np.sin(y * 28)) * np.exp(-((y + .09) / .07) ** 2) + .004 * np.sin(y * 85 + np.abs(z) * 40) * ramp(f, .1, .3)
    g = np.maximum(g + fold, -ell([-.098, .034, 0], [.030, .062, .070]))
    V, F, _, _ = marching_cubes(gaussian_filter(g, .7), 0, spacing=(h, h, h)); V = V + lo
    if np.einsum('ij,ij->', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]])) < 0: F = F[:, ::-1]
    w = np.zeros((len(V), len(BONES))); t = .25 * ramp(V[:, 1], n[1] - .05, n[1] + .05); w[:, I['chest']] = 1 - t; w[:, I['neck']] = t
    return V, F, w

if __name__ == '__main__':
    what, bind, out = sys.argv[1:4]
    bpy.ops.wm.read_factory_settings(use_empty=True)
    ctx = setup(json.load(open(bind))); B, BF, W, J, M, P, N = ctx
    if what == 'hood': hv, hf, hw = hood(ctx); np.savez(out + '/hood_sim.npz', V=skin(hv, hw, M), F=hf); sys.exit()
    V, F, pin, kw, frames = dict(jacket=jacket, tee=tee, pants=pants)[what](ctx)
    col = [(P, BF)] + (boots_posed(W, J, M) if what == 'pants' else [])
    if what != 'pants': d = np.load(out + '/pants_sim.npz'); col.append((d['V'], d['F']))
    V2, F2 = sew(what, V, F, col, pin, frames, **kw)
    assert np.isfinite(V2).all(); np.savez(out + '/' + what + '_sim.npz', V=V2, F=F2, V0=V); log('fertig', V2.min(0), V2.max(0))
