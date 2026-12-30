"""Baut models/rider.bin und die Texturen aus den CC0-Daten von MakeHuman und der genähten Kleidung.

  npm pack ara3d-data@1.4.0 && tar xzf ara3d-data-1.4.0.tgz && export MH_ASSETS=package/assets
  python3 wear.py pants bind.json W && python3 wear.py jacket bind.json W     (Stoff simulieren, je ~1 min)
  python3 bake.py pants bind.json W && python3 bake.py jacket bind.json W     (Falten und Schatten backen)
  python3 build_rider.py W          (braucht numpy, scipy, scikit-image, pillow, bpy)
Alle Teile liegen in der Bindehaltung aus bind.json (Fahrhaltung), nicht in der Ruhepose.
"""
import json, struct, sys
import numpy as np
from scipy.ndimage import gaussian_filter, gaussian_filter1d
from scipy.sparse import coo_matrix
from PIL import Image
from body import A, Body, MALE, FEMALE, tris

OUT = '../models/'
S = 0.1                                      # Dezimeter -> Meter
SIDES = ('L', 'R')
BONES = ['pelvis', 'spine1', 'spine2', 'chest', 'neck', 'head'] + [n + s for s in SIDES for n in ('clav', 'uarm', 'farm', 'hand', 'thigh', 'shin', 'foot')]
HEADS = {'pelvis': 'root', 'spine1': 'spine05', 'spine2': 'spine03', 'chest': 'spine02', 'neck': 'neck01', 'head': 'head'}
for s in SIDES: HEADS.update({'clav' + s: 'clavicle.' + s, 'uarm' + s: 'upperarm01.' + s, 'farm' + s: 'lowerarm01.' + s, 'hand' + s: 'wrist.' + s, 'thigh' + s: 'upperleg01.' + s, 'shin' + s: 'lowerleg01.' + s, 'foot' + s: 'foot.' + s})

def our_bone(name, parents):
    direct = {'root': 'pelvis', 'pelvis.L': 'pelvis', 'pelvis.R': 'pelvis', 'spine05': 'spine1', 'spine04': 'spine1', 'spine03': 'spine2', 'spine02': 'chest', 'spine01': 'chest', 'neck01': 'neck', 'neck02': 'neck', 'neck03': 'neck', 'head': 'head'}
    for s in SIDES: direct.update({'clavicle.' + s: 'clav' + s, 'shoulder01.' + s: 'clav' + s, 'upperarm01.' + s: 'uarm' + s, 'lowerarm01.' + s: 'farm' + s, 'wrist.' + s: 'hand' + s, 'upperleg01.' + s: 'thigh' + s, 'lowerleg01.' + s: 'shin' + s, 'foot.' + s: 'foot' + s})
    while name not in direct: name = parents[name]
    return BONES.index(direct[name])

local = lambda P: np.stack([P[:, 2], P[:, 1], -P[:, 0]], 1) * S       # Gesicht nach +x, links = -z (vorn am Board)

def vnormals(P, T):
    n = np.zeros_like(P); f = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    for k in range(3): np.add.at(n, T[:, k], f)
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)

def smooth(X, T, n, it, lam=0.6):
    i = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]); i = np.concatenate([i, i[:, ::-1]])
    M = coo_matrix((np.ones(len(i)), (i[:, 0], i[:, 1])), (n, n)).tocsr(); M.data[:] = 1
    d = np.maximum(np.asarray(M.sum(1)).ravel(), 1)[:, None]
    for _ in range(it): X = X + lam * (M @ X / d - X)
    return X

def inflate(P, T, amount, it=6):
    n = smooth(vnormals(P, T), T, len(P), it); n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-9
    return P + n * (amount[:, None] if np.ndim(amount) else amount)

class Out:
    def __init__(s): s.parts = {}
    def add(s, name, P, T, uv, UT, W, extra=None):
        """P: Punkte (lokal, m) · T: Dreiecke · uv/UT: Texturkoordinaten · W: (n,20) Gewichte"""
        N = vnormals(P, T)
        key = np.stack([T.reshape(-1), UT.reshape(-1)], 1)
        u, inv = np.unique(key, axis=0, return_inverse=True)
        w = W[u[:, 0]]; o = np.argsort(-w, axis=1)[:, :4]; ww = np.take_along_axis(w, o, 1); ww /= ww.sum(1, keepdims=True)
        q = np.round(ww * 255).astype(int); q[:, 0] += 255 - q.sum(1)
        s.parts[name] = dict(pos=P[u[:, 0]].astype('<f4'), nor=np.round(N[u[:, 0]] * 127).astype('i1'), uv=uv[u[:, 1]].astype('<f4'), si=o.astype('u1'), sw=q.astype('u1'), idx=inv.reshape(-1).astype('<u2'))
        for k, a in (extra or {}).items(): s.parts[name][k] = a[u[:, 0]]
        print('  ', name, len(u), 'Punkte', len(T), 'Dreiecke')

def curl_fingers(b):
    """Finger zu einer lockeren Faust beugen (wird in die Ruhepose eingebacken)."""
    P = b.pos; M = {}
    j = b.joint
    for s in SIDES:
        wr = j('wrist.%s____head' % s); idx = j('finger2-1.%s____head' % s); pk = j('finger5-1.%s____head' % s); mid = j('finger3-1.%s____head' % s)
        palm = np.cross(idx - wr, pk - wr); palm /= np.linalg.norm(palm)
        if np.dot(palm, j('finger1-3.%s____tail' % s) - mid) < 0: palm = -palm      # Daumen liegt auf der Handflächenseite
        for f, angs in ((1, (8, 14, 14)), (2, (38, 48, 30)), (3, (44, 52, 32)), (4, (48, 54, 34)), (5, (50, 56, 36))):
            A4 = np.eye(4)
            for k, ang in enumerate(angs, 1):
                n = 'finger%d-%d.%s' % (f, k, s)
                h, t = j(n + '____head'), j(n + '____tail'); d = (t - h) / np.linalg.norm(t - h)
                ax = np.cross(d, palm); ax /= np.linalg.norm(ax); a = np.radians(ang)
                K = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]]); R = np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
                L = np.eye(4); L[:3, :3] = R; L[:3, 3] = h - R @ h
                A4 = A4 @ L; M[n] = A4
    names = [x['name'] for x in b.meta['bones']]
    new = P.copy()
    for v in range(len(P)):
        bs, ws = b.W[v]
        if any(names[k] in M for k in bs):
            h = np.append(P[v], 1); new[v] = sum(w * ((M[names[k]] @ h)[:3] if names[k] in M else P[v]) for k, w in zip(bs, ws)) / ws.sum()
    b.pos = new

def base_body(kind):
    """Körper mit Gewichten je Knochen: Punkte, Dreiecke, Gewichte (n,20), Gelenke – Ruhepose, Meter"""
    b = Body(MALE if kind == 'm' else FEMALE); parents = {x['name']: x['parent'] for x in b.meta['bones']}
    order = [our_bone(x['name'], parents) for x in b.meta['bones']]
    curl_fingers(b); W = np.zeros((len(b.pos), len(BONES)))
    for v, (bs, ws) in enumerate(b.W):
        for k, w in zip(bs, ws): W[v, order[k]] += w
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9); foot = b.pos[:13380, 1].min(); lift = lambda P: local(P - np.array([0, foot, 0]))
    F = b.a['faceVerts'].reshape(-1, 4); F = np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]]); F = F[(F < 13380).all(1)]
    return lift(b.pos)[:13380], F, W[:13380], {n: lift(b.joint(HEADS[n] + '____head')[None])[0] for n in BONES}

# ---- Haltung, in der alles gebunden ist: M = 4x4 je Knochen, Ruhepose -> Haltung
def bind_matrices(bones):
    M = np.zeros((len(BONES), 4, 4))
    for i, n in enumerate(BONES):
        x, y, z, w = bones[n]['q']; R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
        M[i, :3, :3] = R; M[i, :3, 3] = np.array(bones[n]['p']) - R @ np.array(bones[n]['j']); M[i, 3, 3] = 1
    return M
def skin(P, W, M):
    A = np.einsum('vb,bij->vij', W, M); return np.einsum('vij,vj->vi', A[:, :3, :3], P) + A[:, :3, 3]
def unskin(P, W, M):
    A = np.linalg.inv(np.einsum('vb,bij->vij', W, M)); return np.einsum('vij,vj->vi', A[:, :3, :3], P) + A[:, :3, 3]

def region(uvs, U, rects):
    c = uvs[U].mean(1); c = np.stack([c[:, 0], 1 - c[:, 1]], 1)           # Bildkoordinaten, y nach unten
    return np.any([(c[:, 0] > x0) & (c[:, 0] < x1) & (c[:, 1] > y0) & (c[:, 1] < y1) for x0, y0, x1, y1 in rects], 0)

MALE_POSED = None
def build(mix, female, bind, wear):
    global MALE_POSED
    M = bind_matrices(bind)
    b = Body(mix); parents = {x['name']: x['parent'] for x in b.meta['bones']}
    order = [our_bone(x['name'], parents) for x in b.meta['bones']]
    curl_fingers(b)
    W = np.zeros((len(b.pos), len(BONES)))
    for v, (bs, ws) in enumerate(b.W):
        for k, w in zip(bs, ws): W[v, order[k]] += w
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    foot = b.pos[:13380, 1].min()
    out = Out()
    lift = lambda P: local(P - np.array([0, foot, 0]))
    B = lift(b.pos)
    joints = {n: lift(b.joint(HEADS[n] + '____head')[None])[0] for n in BONES}
    I = {n: i for i, n in enumerate(BONES)}
    H = B[:13380, 1].max()

    def cloth(name): 
        m, a, P, refs, w = b.proxy(name); T, U = tris(a['faceSizes'], a['faceVerts'], a['faceUVs'])
        return lift(P), T, a['uvs'].reshape(-1, 2), U, (W[refs] * w[:, :, None]).sum(1).clip(0)

    # Bindehaltung: alles wird mit M hineingedreht
    f0 = b.a['faceVerts'].reshape(-1, 4); BF0 = np.concatenate([f0[:, [0, 1, 2]], f0[:, [0, 2, 3]]]); BF0 = BF0[(BF0 < 13380).all(1)]
    PB = skin(B[:13380], W[:13380], M); NB = vnormals(PB, BF0)
    pose = lambda P, w: skin(P, w / np.maximum(w.sum(1, keepdims=True), 1e-9), M)

    # ---- Jacke mit Kapuze, Hose: in wear.py/bake.py am Männerkörper genäht; für den Frauenkörper mit der Hautverschiebung angepasst ----
    from scipy.spatial import cKDTree
    for part in ('jacket', 'pants'):
        d = np.load(wear + '/' + part + '.npz'); V, T, uv, U, w, rest = d['V'].copy(), d['F'], d['uv'], d['UT'], d['W'], d['rest']; uv, U = np.unique(np.round(uv, 6), axis=0, return_inverse=True); U = U.reshape(-1, 3)
        if female:
            q, i = cKDTree(MALE_POSED).query(V, k=24); k = 1 / (q + .03) ** 2; k /= k.sum(1, keepdims=True); V = V + ((PB - MALE_POSED)[i] * k[..., None]).sum(1)
        if part == 'pants': keep = rest[T][:, :, 1].min(1) < joints['thighL'][1] + .02; T, U = T[keep], U[keep]           # unter der Jacke verborgen
        aux = np.stack([rest[:, 2], rest[:, 1] / 2, d['loose'] * (1 - .8 * d['hood']), (rest[:, 0] < joints['chest'][0]) & (d['hood'] == 0)], 1)
        out.add(part, V, T, uv, U, w, {'aux': np.round(aux.clip(-1, 1) * 32767).astype('<i2')})

    if not female: MALE_POSED = PB

    # ---- Körperteile: Gesicht, Halstuch, Handschuhe ----
    F = b.a['faceVerts'].reshape(-1, 4); FU = b.a['faceUVs'].reshape(-1, 4); buv = b.a['uvs'].reshape(-1, 2)
    BT = np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]]); BU = np.concatenate([FU[:, [0, 1, 2]], FU[:, [0, 2, 3]]])
    k = (BT < 13380).all(1); BT, BU = BT[k], BU[k]
    HB = joints['head']; ey = b.joint('eye.L____head'); ey = lift(ey[None])[0]
    headw = W[:, I['head']]; neckw = W[:, I['neck']]
    crop = (.63, .17, 1.0, .86)
    fk = region(buv, BU, [crop]) & (headw[BT].mean(1) > .3) & (B[BT][:, :, 1].min(1) < ey[1] + .03)     # Kopfhaut steckt im Helm
    cu = buv.copy(); cu[:, 0] = (cu[:, 0] - crop[0]) / (crop[2] - crop[0]); cu[:, 1] = 1 - ((1 - cu[:, 1]) - crop[1]) / (crop[3] - crop[1])
    PA = pose(B, W); out.add('face', PA, BT[fk], cu, BU[fk], W)
    chin = B[:13380][(headw[:13380] > .5) & (np.abs(B[:13380, 2]) < .02) & (B[:13380, 0] > ey[0] - .03)]; chin = chin[:, 1].min()
    from wear import envelope, cut, nearest, point, direction
    from bake import low
    from boots import boot_mesh
    I_ = lambda *n: [I[k] for k in n]
    def part(name, V, F, tris, w, col=None):
        a, f = low(name, V, F, tris); uvb = np.stack([a[:, 2], a[:, 1]], 1) * 4; ww = nearest(a, *w, 6); ww /= ww.sum(1, keepdims=True)
        out.add(name, a, f, uvb, f, ww, {'col': (nearest(a, V, col, 3).clip(0, 1) * 255).round().astype('u1')} if col is not None else None)
    W0 = W[:13380]; hn = W0[:, I_('neck', 'head', 'chest', 'clavL', 'clavR')].sum(1) > .5; nb = joints['neck']; who = lambda X: X[:, 1] > -9
    # Halstuch (nur Hals) und Sturmmaske (bis über die Nase), mit lockeren Querfalten
    for name, topY, count in (('gaiter', chin - .012, 700), ('mask', ey[1] - .012, 1100)):
        y = B[:13380, 1]; lowr = np.clip((chin + .01 - y) / .05, 0, 1); off = .0045 + .012 * lowr + lowr * .0045 * np.sin(y * 165 + 3 * np.sin(B[:13380, 2] * 14 + 1))
        m = hn & (y > nb[1] - .07); lo_, hi_ = PB[m].min(0) - .05, PB[m].max(0) + .05
        V, F = envelope(PB, NB, off, lo_, hi_, h=.0065, blur=.8)
        V, F = cut(V, F, [(who, point(M, 'chest', nb + [0, -.035, 0]), direction(M, 'chest', [0, -1, 0])), (who, point(M, 'head', [ey[0], topY, 0]), direction(M, 'head', [-.35 if name == 'mask' else .5, 1, 0]))])
        part(name, V, F, count, (PB, W0 * np.isin(np.arange(20), I_('neck', 'head', 'chest'))))
    # Handschuhe: gepolstert, mit Stulpe über dem Handgelenk
    for s in SIDES:
        ids = I_('hand' + s, 'farm' + s); wr, fa = joints['hand' + s], joints['farm' + s]; ax = (fa - wr) / np.linalg.norm(fa - wr); d = (B[:13380] - wr) @ ax
        m = (W0[:, ids].sum(1) > .6) & (d < .13); off = .0075 + .014 * np.clip((d + .015) / .05, 0, 1); lo_, hi_ = PB[m].min(0) - .04, PB[m].max(0) + .04
        V, F = envelope(PB, NB, off, lo_, hi_, h=.0055, blur=.75); V, F = cut(V, F, [(who, point(M, 'farm' + s, wr + ax * .085), direction(M, 'farm' + s, ax))])
        hd = nearest(V, PB, np.concatenate([B[:13380], d[:, None]], 1), 3); dist = hd[:, 3]; col = np.ones((len(V), 3)); col[(dist > .004) & (dist < .016)] = .5; col[dist > .072] = .55
        inner = (hd[:, 2] - wr[2]) * (1 if s == 'L' else -1) > .004; col[inner & (dist < 0)] = .62
        part('glove' + s, V, F, 1000, (PB, W0 * np.isin(np.arange(20), ids)), col)
    # Boots
    VV, FF, CC, WW = [], [], [], []; n = 0
    for s in SIDES:
        V, F, col = boot_mesh(joints, s); a, f = low('boot', V, F, 1500); w = np.zeros((len(a), 20)); w[:, I['foot' + s]] = 1
        t = np.clip((a[:, 1] - .20) / .16, 0, .45); w[:, I['foot' + s]] = 1 - t; w[:, I['shin' + s]] = t
        VV.append(a); FF.append(f + n); CC.append(nearest(a, V, col, 2)); WW.append(w); n += len(a)
    VV, FF, CC, WW = map(np.concatenate, (VV, FF, CC, WW)); out.add('boots', pose(VV, WW), FF, VV[:, [2, 1]] * 4, FF, WW, {'col': (CC.clip(0, 1) * 255).round().astype('u1')})

    # ---- Helm, Brille, Band: glatte Flächen, an den echten Kopf angepasst ----
    hv = B[:13380][headw[:13380] > .6]
    top = hv[:, 1].max(); C = np.array([hv[:, 0].mean() * .5 + (hv[:, 0].max() + hv[:, 0].min()) * .25, ey[1] + .045, 0])
    scalp = hv[(hv[:, 1] > ey[1] + .02)]
    ears = hv[np.abs(hv[:, 2]) > np.abs(hv[:, 2]).max() - .012]
    HW = lambda n: np.eye(len(BONES))[[I['head']] * n]; add0 = out.add; out.add = lambda name, P, *a: add0(name, pose(P, a[3]), *a)       # ab hier: Ruhepose -> Bindehaltung
    def grid(nu, nv, fn, wrap=False):
        P = np.array([fn(i / (nu - 1), j / (nv - 1)) for j in range(nv) for i in range(nu)]); uv = np.array([(i / (nu - 1), j / (nv - 1)) for j in range(nv) for i in range(nu)])
        T = np.array([t for j in range(nv - 1) for i in range(nu - 1) for t in ((j * nu + i, j * nu + i + 1, (j + 1) * nu + i), (j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i))])
        return P, uv, T
    def support(d): return ((scalp - C) @ d).max()                       # glatte Hülle des Schädels
    def shell(az, el, off):
        d = np.array([np.cos(el) * np.cos(az), np.sin(el), np.cos(el) * np.sin(az)]); return C + d * (support(d) + off)
    def edge(az):                                                        # Unterkante: Stirn hoch, Ohren und Nacken tief
        f = np.cos(az); front = np.clip((f - .15) / .55, 0, 1); front = front * front * (3 - 2 * front)
        return np.radians(-34 * (1 - front) + 9 * front + (10 if f < -.6 else 0) * np.clip((-f - .6) / .4, 0, 1))
    def helmet(u, v):
        az = u * 2 * np.pi + np.pi; n = .86
        if v <= n: el = np.pi / 2 + (edge(az) - np.pi / 2) * (v / n) ** .85; return shell(az, el, .030)
        q = (v - n) / (1 - n); e = edge(az); a = q * np.pi                   # Kante nach innen umschlagen
        return shell(az, e - np.radians(3.2) * np.sin(a), .030 - .021 * (1 - np.cos(a)) / 2 - .004 * q)
    P, uv2, T = grid(97, 44, helmet)
    # Naht am Hinterkopf verschweißen
    for j in range(44): P[j * 97 + 96] = P[j * 97]
    out.add('helmet', P, T[:, ::-1], uv2, T[:, ::-1], HW(len(P)))

    fv = hv[hv[:, 0] > C[0] - .02]; G = np.array([C[0] - .01, ey[1] + .006, 0])
    ang = np.degrees(np.arctan2(fv[:, 2], fv[:, 0] - G[0])); rad = np.hypot(fv[:, 0] - G[0], fv[:, 2])
    A_, Y_ = np.linspace(-80, 80, 81), np.linspace(-.05, .05, 21); R = np.zeros((21, 81))
    for iy, yy in enumerate(Y_):
        for ia, aa in enumerate(A_):
            m = (np.abs(ang - aa) < 7) & (np.abs(fv[:, 1] - G[1] - yy) < .016); R[iy, ia] = rad[m].max() if m.any() else np.nan
    for iy in range(21):
        ok = ~np.isnan(R[iy]); R[iy] = np.interp(A_, A_[ok], R[iy, ok]) if ok.any() else 0
    R = gaussian_filter((R + R[:, ::-1]) / 2, (2.5, 5)); 
    def rface(a, yy): 
        x = np.clip((a + 80) / 2, 0, 79.999); yv = np.clip((yy + .05) / .005, 0, 19.999); i, j = int(x), int(yv); fx, fy = x - i, yv - j
        return (R[j, i] * (1 - fx) + R[j, i + 1] * fx) * (1 - fy) + (R[j + 1, i] * (1 - fx) + R[j + 1, i + 1] * fx) * fy
    WIDE = 63.0
    def outline(t):                                                       # Rahmenform: breites Rechteck mit Nasenausschnitt
        a = t * 2 * np.pi; c, s_ = np.cos(a), np.sin(a); p = 2 / 4.2
        x = np.sign(c) * abs(c) ** p; yv = np.sign(s_) * abs(s_) ** p
        yy = yv * (.041 if yv > 0 else .038); 
        if yv < 0: yy += .021 * np.exp(-(x * WIDE / 13) ** 2)
        return x * WIDE, yy - .003
    def pt(a, yy, off): r = rface(a, yy) + off; an = np.radians(a); return np.array([G[0] + np.cos(an) * r, G[1] + yy, np.sin(an) * r])
    def lens(u, v): x, yy = outline(u); q = 1 - v; return pt(x * q, yy * q - .003 * (1 - q), .021 + .009 * (1 - q ** 2.4))
    P, uv2, T = grid(73, 12, lens); P[-73:] = P[-73:].mean(0)
    x = np.degrees(np.arctan2(P[:, 2], P[:, 0] - G[0])) / 130 + .5; uv2 = np.stack([x, (P[:, 1] - G[1]) / .1 + .5], 1)
    out.add('lens', P, T[:, ::-1], uv2, T[:, ::-1], HW(len(P)))
    def frame(u, v):
        a = v * 2 * np.pi; x, yy = outline(u); k = 1 + .10 * np.cos(a) + .05; depth = .013 + .013 * np.sin(a)
        return pt(np.clip(x * k, -79, 79), yy * (k + .02 * np.cos(a)), depth)
    P, uv2, T = grid(73, 13, frame); out.add('frame', P, T, uv2, T, HW(len(P)))
    def strap(u, v):
        az = np.radians(WIDE + 2 + u * (360 - 2 * WIDE - 4)); hgt = (v - .5) * .040; f = min(u, 1 - u) * 9
        d = np.array([np.cos(az), 0, np.sin(az)]); yy = G[1] + .012 * min(1, f) + hgt
        q = np.array([np.cos(az), (yy - C[1]) / .11, np.sin(az)]); q /= np.linalg.norm(q); hr = shell(np.arctan2(q[2], q[0]), np.arcsin(q[1]), .0315)
        r1 = np.hypot(hr[0] - G[0], hr[2]); aa = np.degrees(az); aa = aa if aa < 180 else aa - 360; r0 = rface(np.clip(aa, -80, 80), hgt) + .017
        k = np.clip(f, 0, 1); r = r0 * (1 - k) + r1 * k; return np.array([G[0] + np.cos(az) * r, yy, np.sin(az) * r])
    P, uv2, T = grid(65, 4, strap); out.add('strap', P, T[:, ::-1], uv2, T[:, ::-1], HW(len(P)))

    if female:                                                            # lange Haare unter dem Helm
        P, T, uv, U, w = cloth('proxies/hair_long01.pack')
        k = P[T][:, :, 1].max(1) < ey[1] - .012; front = P[T][:, :, 0].mean(1) > ey[0] - .035
        T, U = T[k & ~front], U[k & ~front]
        P = inflate(P, T, .004, 2); back = np.clip((ey[1] - .1 - P[:, 1]) / .1, 0, 1) * (P[:, 0] < 0); P[:, 0] -= .03 * back      # über den Jackenkragen legen
        out.add('hair', P, T, uv, U, w)
    return out.parts, joints, {'height': float(H), 'eye': ey.tolist(), 'headC': C.tolist()}

if __name__ == '__main__':
    wear = sys.argv[1]; bind = json.load(open('bind.json')); head = {'bones': BONES, 'models': {}}; blob = b''
    for name, mix in (('m', MALE), ('f', FEMALE)):
        print(name); parts, joints, info = build(mix, name == 'f', bind[name], wear)
        mp = {}
        for pn, d in parts.items():
            mp[pn] = {}
            for k, a in d.items():
                blob += b'\0' * (-len(blob) % 4); mp[pn][k] = [len(blob), int(a.size)]; blob += a.tobytes()
        head['models'][name] = {'parts': mp, 'joints': {k: np.round(v, 5).tolist() for k, v in joints.items()}, 'bind': {k: np.round(v['p'] + v['q'], 6).tolist() for k, v in bind[name].items()}, 'info': info}
    j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
    open(OUT + 'rider.bin', 'wb').write(struct.pack('<I', len(j)) + j + blob)
    print('rider.bin', len(blob) // 1024, 'KB')

    tex = lambda f, m='RGB': Image.open(A + 'textures/' + f).convert(m)
    def save(im, name, size, q=84): im.resize((size, size), Image.LANCZOS).save(OUT + name, quality=q, method=6)
    for n in ('jacket', 'pants'): Image.open(wear + '/' + n + '.png').save(OUT + n + '.webp', quality=88, method=6); Image.open(wear + '/' + n + '_n.png').save(OUT + n + '_n.webp', quality=88, method=6)
    for f, n in (('skin_young_caucasian_male.jpg', 'face_m'), ('skin_young_caucasian_female.jpg', 'face_f')):
        im = tex(f); w, h = im.size; im.crop((int(w * .63), int(h * .17), w, int(h * .86))).resize((512, 1024), Image.LANCZOS).save(OUT + n + '.webp', quality=86, method=6)
    save(tex('hair_long01.png', 'RGBA'), 'hair.webp', 1024, 80)
