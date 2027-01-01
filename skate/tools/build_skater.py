"""Baut models/skater.bin und die Texturen aus den CC0-Daten von MakeHuman und der genähten Kleidung.

  npm pack ara3d-data@1.4.0 && tar xzf ara3d-data-1.4.0.tgz && export MH_ASSETS=package/assets
  for t in pants tee jacket; do python3 wear.py $t bind.json W; python3 bake.py $t bind.json W; done      (je ~1 min)
  python3 build_skater.py W          (braucht numpy, scipy, scikit-image, pillow, bpy)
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

def _region(uvs, U, rects):
    c = uvs[U].mean(1); c = np.stack([c[:, 0], 1 - c[:, 1]], 1)           # Bildkoordinaten, y nach unten
    return np.any([(c[:, 0] > x0) & (c[:, 0] < x1) & (c[:, 1] > y0) & (c[:, 1] < y1) for x0, y0, x1, y1 in rects], 0)

MALE_POSED = None
def build(mix, female, bind, wear):
    global MALE_POSED
    from scipy.spatial import cKDTree
    from wear import envelope, nearest
    from bake import low
    from boots import boot_mesh
    M = bind_matrices(bind); b = Body(mix); parents = {x['name']: x['parent'] for x in b.meta['bones']}; order = [our_bone(x['name'], parents) for x in b.meta['bones']]
    curl_fingers(b); W = np.zeros((len(b.pos), len(BONES)))
    for v, (bs, ws) in enumerate(b.W):
        for k, w in zip(bs, ws): W[v, order[k]] += w
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9); foot = b.pos[:13380, 1].min(); out = Out(); lift = lambda P: local(P - np.array([0, foot, 0])); B = lift(b.pos)
    J = {n: lift(b.joint(HEADS[n] + '____head')[None])[0] for n in BONES}; I = {n: i for i, n in enumerate(BONES)}; H = B[:13380, 1].max()
    def proxy(name):
        m, a, P, refs, w = b.proxy('proxies/' + name + '.pack'); T, U = tris(a['faceSizes'], a['faceVerts'], a['faceUVs']); return lift(P), T, a['uvs'].reshape(-1, 2), U, (W[refs] * w[:, :, None]).sum(1).clip(0)
    F = b.a['faceVerts'].reshape(-1, 4); FU = b.a['faceUVs'].reshape(-1, 4); BT = np.concatenate([F[:, [0, 1, 2]], F[:, [0, 2, 3]]]); BU = np.concatenate([FU[:, [0, 1, 2]], FU[:, [0, 2, 3]]]); k = (BT < 13380).all(1); BT, BU = BT[k], BU[k]; buv = b.a['uvs'].reshape(-1, 2)
    pose = lambda P, w: skin(P, w / np.maximum(w.sum(1, keepdims=True), 1e-9), M); PB = pose(B[:13380], W[:13380])
    # ---- Kleidung: am Männerkörper genäht, für den Frauenkörper mit der Hautverschiebung angepasst ----
    for part in ('pants', 'jacket', 'tee'):
        d = np.load(wear + '/' + part + '.npz'); V, T, uv, U, w, rest = d['V'].copy(), d['F'], d['uv'], d['UT'], d['W'], d['rest']; uv, U = np.unique(np.round(uv, 6), axis=0, return_inverse=True); U = U.reshape(-1, 3)
        if female: q, i = cKDTree(MALE_POSED).query(V, k=24); k = 1 / (q + .03) ** 2; k /= k.sum(1, keepdims=True); V = V + ((PB - MALE_POSED)[i] * k[..., None]).sum(1)
        # Schnitt: Hose etwas enger, Shirt und Hoodie am Saum kürzer
        pb = PB; q, i = cKDTree(pb).query(V, k=12); k = 1 / (q + .01) ** 2; k /= k.sum(1, keepdims=True); base = (pb[i] * k[..., None]).sum(1); ss = lambda a, b_, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b_ - a), 0, 1))
        if part == 'pants': g_ = .44 * ss(J['thighL'][1] + .02, J['thighL'][1] - .25, rest[:, 1]); off = V - base; V = V - off * g_[:, None]
        else:
            lo = rest[d['hood'] == 0][:, 1].min(); g_ = (1 - ss(lo, J['chest'][1] - .02, rest[:, 1])) * (d['hood'] == 0) * (w[:, [I[x] for x in ('uarmL', 'uarmR', 'farmL', 'farmR')]].sum(1) < .3); up = M['pelvis'][:3, :3] @ np.array([0, 1., 0]) if isinstance(M, dict) else np.array([0, 1., 0]); V = V + up * (g_ * (.085 if part == 'tee' else .05))[:, None]; V = V - (V - base) * (.10 * g_)[:, None]
            # Der Saum hängt am Becken und folgt den Beinen nur halb
            for x in SIDES: m_ = w[:, I['thigh' + x]] * .6; w = w.copy(); w[:, I['thigh' + x]] -= m_; w[:, I['pelvis']] += m_
            # Saum glätten: Randpunkte nur entlang des Randes, der Rest nach allen Nachbarn
            E = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); E, cnt = np.unique(E, axis=0, return_counts=True); rand = np.zeros(len(V), bool); rand[E[cnt == 1]] = True
            hem = (1 - ss(lo + .02, lo + .24, rest[:, 1])) * (d['hood'] == 0)
            for it in range(26):
                A, C = np.zeros_like(V), np.zeros(len(V))
                for x, y in ((0, 1), (1, 0)):
                    m_ = (cnt == 1) | ~rand[E[:, x]]; np.add.at(A, E[m_, x], V[E[m_, y]]); np.add.at(C, E[m_, x], 1)
                amt = np.where(C > 0, .5 * hem + (.35 * (d['hood'] == 0) if it < 3 else 0), 0).clip(0, .6); V = V + (A / np.maximum(C, 1)[:, None] - V) * amt[:, None]
            # Saumbereich ruhig halten: statt der Zipfel aus der Stoffsimulation der glatte Schnitt mit glatten Gewichten, über die Hose geschoben
            y, arm = rest[:, 1], w[:, [I[x] for x in ('uarmL', 'uarmR', 'farmL', 'farmR')]].sum(1) < .3; a_ = (1 - ss(lo + .16, lo + .42, y)) * (d['hood'] == 0) * arm
            th = .30 * (1 - ss(lo, lo + .20, y)); sl = ss(-.10, .10, rest[:, 2] * np.sign(J['thighL'][2])); sp = ss(J['pelvis'][1] - .02, J['pelvis'][1] + .22, y); n_ = np.zeros_like(w); n_[:, I['thighL']] = th * sl; n_[:, I['thighR']] = th * (1 - sl); n_[:, I['pelvis']] = (1 - th) * (1 - sp); n_[:, I['spine1']] = (1 - th) * sp
            w = w / np.maximum(w.sum(1, keepdims=True), 1e-9); w = w + (n_ - w) * a_[:, None]; cx = np.array([rest[a_ > .5][:, 0].mean(), 0, 0]); hs = np.arange(lo + .12, lo + .46, .03); ba = [np.ptp(rest[(abs(y - h) < .025) & arm & (d['hood'] == 0)], 0) for h in hs]
            sz, sx = (np.interp(y, hs, [min(1, g_ / b_[c_]) for b_ in ba]) for c_, g_ in ((2, .455 if part == 'tee' else .475), (0, .30 if part == 'tee' else .33))); R_ = (rest - cx) * np.stack([1 + (sx - 1) * a_ ** .4, np.ones_like(y), 1 + (sz - 1) * a_ ** .4], 1) + cx; R_[:, 1] = y + a_ * ((.045 if female else .07) if part == 'tee' else .06)
            G = pose(R_, w); pv, pn = PANTS; tree = cKDTree(pv); ax = M[I['pelvis']][:3, :3] @ np.array([0, 1., 0]); cp = M[I['pelvis']][:3, 3]
            ra = lambda P: (lambda o: o / np.maximum(np.linalg.norm(o, axis=1, keepdims=True), 1e-6))((P - cp) - ((P - cp) @ ax)[:, None] * ax); ok = (pn * ra(pv)).sum(1) > .35; pv, pn = pv[ok], pn[ok]; tree = cKDTree(pv)
            tot = np.zeros(len(G))
            for it in range(8):
                q, i = tree.query(G, k=10); rd = ra(G); dist = ((G[:, None] - pv[i]) * rd[:, None]).sum(2); dist = np.sort(dist, 1)[:, 2]; push = np.minimum(np.clip(.008 - dist, 0, .012) * (a_ > 0) * (q[:, 0] < .07), .022 - tot); tot += push; G = G + rd * push[:, None]
                A, C = np.zeros_like(G), np.zeros(len(G))
                for x, y_ in ((0, 1), (1, 0)): m_ = (cnt == 1) | ~rand[E[:, x]]; np.add.at(A, E[m_, x], G[E[m_, y_]]); np.add.at(C, E[m_, x], 1)
                G = G + (A / np.maximum(C, 1)[:, None] - G) * (.5 * (a_ > 0))[:, None]
            V = V + (G - V) * (a_ ** .6)[:, None]
        if part == 'pants': keep = rest[T][:, :, 1].min(1) < J['thighL'][1] + .02; T, U = T[keep], U[keep]
        if part == 'pants': PANTS = (V, vnormals(V, T))
        aux = np.stack([rest[:, 2], rest[:, 1] / 2, d['loose'] * (1 - .8 * d['hood']), (rest[:, 0] < J['chest'][0]) & (d['hood'] == 0)], 1); out.add(part, V, T, uv, U, w, {'aux': np.round(aux.clip(-1, 1) * 32767).astype('<i2')})
    if not female: MALE_POSED = PB
    # ---- Haut: Kopf mit Hals, Unterarme, Hände ----
    c = B[BT].mean(1); w = W[BT].mean(1); g = lambda *n: sum(w[:, I[x]] for x in n); hands = g('handL', 'handR') > .5; farm = (g('farmL', 'farmR') > .45) & ~hands; ua = np.zeros(len(BT), bool)
    for s in SIDES: a, e = J['uarm' + s], J['farm' + s]; t = (c - a) @ (e - a) / ((e - a) @ (e - a)); ua |= (g('uarm' + s) > .5) & (t > .42)
    near = np.linalg.norm((c - J['neck']) * [1, 1, .8], axis=1) < .135; head = (g('head', 'neck') > .3) | (near & (c[:, 1] > J['neck'][1] - .10) & (g('uarmL', 'uarmR') < .2)); PA = pose(B, W)
    out.add('head', PA, BT[head], buv, BU[head], W); out.add('arms', PA, BT[(farm | ua) & ~head], buv, BU[(farm | ua) & ~head], W); out.add('hands', PA, BT[hands], buv, BU[hands], W)
    # ---- kurz geschorenes Haar: Kopfhaut oberhalb des Haaransatzes, minimal nach außen gesetzt; Farbe R = Dichte ----
    ey0 = lift(b.joint('eye.L____head')[None])[0]; nb = vnormals(B, BT); top = B[:13380][W[:13380, I['head']] > .6]; mid = np.array([(top[:, 0].max() + top[:, 0].min()) / 2, ey0[1], 0]); rel = B - mid; azh = np.abs(np.degrees(np.arctan2(rel[:, 2], rel[:, 0])))
    line = np.interp(azh, [0, 35, 55, 72, 84, 100, 125, 150, 180], [.073, .070, .050, .022, .016, .012, -.045, -.072, -.080]); dens = np.clip((rel[:, 1] - line) / .012 + .5, 0, 1); ear = (np.abs(B[:, 2]) > .0765) & (rel[:, 1] < .035) & (rel[:, 1] > -.05) & (azh > 70) & (azh < 125); dens[ear] = 0; hd_ = (dens[BT].max(1) > 0) & head & (c[:, 1] > ey0[1] - .1)
    out.add('buzz', pose(B[:13380] + nb[:13380] * .0028, W[:13380]), BT[hd_], buv, BU[hd_], W[:13380], {'col': (np.stack([dens[:13380]] * 3, 1) * 255).round().astype('u1')})
    ey = lift(b.joint('eye.L____head')[None])[0]
    for name, src in (('eyes', 'eyes_low-poly'), ('brows', 'eyebrows_eyebrow012' if female else 'eyebrows_eyebrow001'), ('lashes', 'eyelashes_eyelashes01')): P, T, uv, U, w = proxy(src); out.add(name, pose(P, w), T, uv, U, w)
    # ---- Schuhe ----
    VV, FF, CC, WW = [], [], [], []; n = 0
    for s in SIDES: V, T, col = boot_mesh(J, s); a, f = low('shoe', V, T, 2600); w = np.zeros((len(a), 20)); w[:, I['foot' + s]] = 1; VV.append(a); FF.append(f + n); CC.append(nearest(a, V, col, 2)); WW.append(w); n += len(a)
    VV, FF, CC, WW = map(np.concatenate, (VV, FF, CC, WW)); out.add('shoes', pose(VV, WW), FF, VV[:, [2, 1]] * 4, FF, WW, {'col': (CC.clip(0, 1) * 255).round().astype('u1')})
    # ---- Kopfbedeckungen: glatte Hülle des echten Kopfes ----
    hv = B[:13380][W[:13380, I['head']] > .6]; C = np.array([(hv[:, 0].max() + hv[:, 0].min()) / 2 - .012, ey[1] + .035, 0]); scalp = hv[hv[:, 1] > ey[1] + .01]; HW = lambda n: np.eye(len(BONES))[[I['head']] * n]
    def shell(az, el, off): d = np.array([np.cos(el) * np.cos(az), np.sin(el), np.cos(el) * np.sin(az)]); return C + d * (((scalp - C) @ d).max() + off)
    def grid(nu, nv, fn):
        P = np.array([fn(i / (nu - 1), j / (nv - 1)) for j in range(nv) for i in range(nu)]); uv = np.array([(i / (nu - 1), j / (nv - 1)) for j in range(nv) for i in range(nu)]); T = np.array([t for j in range(nv - 1) for i in range(nu - 1) for t in ((j * nu + i, j * nu + i + 1, (j + 1) * nu + i), (j * nu + i + 1, (j + 1) * nu + i + 1, (j + 1) * nu + i))]); return P, uv, T
    def weld(P, nu): P.reshape(-1, nu, 3)[:, -1] = P.reshape(-1, nu, 3)[:, 0]; return P
    rim = lambda az, lo, hi: np.radians(lo + (hi - lo) * np.clip((np.cos(az) + .25) / 1.1, 0, 1))
    def cap(u, v):                                                           # v: Scheitel -> Kante -> nach innen
        az = u * 2 * np.pi; e = rim(az, 2, 17); n = .88; el = np.pi / 2 + (e - np.pi / 2) * min(1, v / n); off = .013 + .006 * np.exp(-((el - .9) / .35) ** 2) + .0012 * np.cos(az * 6) ** 12
        return shell(az, el, off if v <= n else off - .010 * (v - n) / (1 - n))
    P, uv, T = grid(61, 22, cap); P = weld(P, 61); out.add('cap', pose(P, HW(len(P))), T[:, ::-1], uv, T[:, ::-1], HW(len(P)))
    def visor(u, v):                                                         # Schirm, oben und unten
        a = np.radians(-62 + 124 * u); q = 1 - abs(2 * v - 1); base = shell(a, rim(a, 2, 17), .010); reach = .068 * np.cos(a * 1.25) ** .55 if abs(a * 1.25) < np.pi / 2 else 0
        p = base + np.array([1, 0, 0]) * reach * q + np.array([0, -1, 0]) * (.030 * q ** 1.6 * reach / .068 + .012 * q * np.sin(a) ** 2) ; p[1] += (-.0022 if v > .5 else .0022) * (q < .999); return p
    P, uv, T = grid(25, 13, visor); out.add('visor', pose(P, HW(len(P))), T, uv, T, HW(len(P)))
    def beanie(u, v):                                                        # Strickmütze mit Umschlag
        az = u * 2 * np.pi; e = rim(az, -12, 15); tip = .030 * np.clip(-np.cos(az), 0, 1); rib = .0011 * np.cos(az * 44)
        if v < .62: k = v / .62; el = np.pi / 2 + (e + .30 - np.pi / 2) * k; sl = .016 + .022 * np.sin(k * np.pi) ** 2 * (1 + .6 * np.clip(-np.cos(az), 0, 1)) ; return shell(az, el, sl + rib) - [tip * (1 - k), 0, 0]
        k = (v - .62) / .38; el = e + .30 - .30 * min(1, k * 1.25); roll = .0145 + .0075 * np.sin(min(1, k * 1.25) * np.pi) ** .6; return shell(az, el, roll + rib - .016 * max(0, k - .8) / .2)
    P, uv, T = grid(133, 30, beanie); P = weld(P, 133); out.add('beanie', pose(P, HW(len(P))), T[:, ::-1], uv, T[:, ::-1], HW(len(P)))
    # ---- Haare (einige Frisuren auch unter der Mütze: alles oberhalb der Kante entfernt) ----
    def hair(name, src, under=False, grow=.0):
        P, T, uv, U, w = proxy(src); w = W[:13380][cKDTree(B[:13380]).query(P)[1]] * .25 + w * .75 if w.sum() else w
        w[:, I['head']] += w[:, [I['neck'], I['chest'], I['clavL'], I['clavR'], I['spine2'], I['uarmL'], I['uarmR']]].sum(1) * .55; w /= w.sum(1, keepdims=True)
        if grow: P = inflate(P, T, grow, 2)
        if under:
            q = P - C; az = np.arctan2(q[:, 2], q[:, 0]); el = np.arctan2(q[:, 1], np.hypot(q[:, 0], q[:, 2])); k = (el - rim(az, -4, 14))[T].max(1) < .04; T, U = T[k], U[k]
        out.add(name, pose(P, w), T, uv, U, w)
    if female: hair('hairLongHat', 'hair_long01', True, -.002); hair('hairTail', 'hair_ponytail01')
    return out.parts, J, {'height': float(H), 'eye': ey.tolist(), 'headC': C.tolist()}

if __name__ == '__main__':
    wear = sys.argv[1]; bind = json.load(open('bind.json')); head = {'bones': BONES, 'models': {}}; blob = b''
    for name, mix in (('m', MALE), ('f', FEMALE)):
        print(name); parts, joints, info = build(mix, name == 'f', bind[name], wear); mp = {}
        for pn, d in parts.items():
            mp[pn] = {}
            for k, a in d.items(): blob += b'\0' * (-len(blob) % 4); mp[pn][k] = [len(blob), int(a.size)]; blob += a.tobytes()
        head['models'][name] = {'parts': mp, 'joints': {k: np.round(v, 5).tolist() for k, v in joints.items()}, 'bind': {k: np.round(v['p'] + v['q'], 6).tolist() for k, v in bind[name].items()}, 'info': info}
    j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); open(OUT + 'skater.bin', 'wb').write(struct.pack('<I', len(j)) + j + blob); print('skater.bin', len(blob) // 1024, 'KB')
    tex = lambda f, m='RGB': Image.open(A + 'textures/' + f).convert(m)
    def save(im, name, size, q=84): im.resize((size, size), Image.LANCZOS).save(OUT + name, quality=q, method=6)
    for n in ('jacket', 'tee', 'pants'): Image.open(wear + '/' + n + '.png').save(OUT + n + '.webp', quality=88, method=6); Image.open(wear + '/' + n + '_n.png').save(OUT + n + '_n.webp', quality=88, method=6)
    for f, n in (('skin_young_caucasian_male', 'skin_m0'), ('skin_young_african_male', 'skin_m1'), ('skin_young_caucasian_female', 'skin_f0'), ('skin_young_asian_female', 'skin_f1')): save(tex(f + '.jpg'), n + '.webp', 2048, 80)
    for f, n, z in (('hair_long01', 'hair_long', 1024), ('hair_ponytail01', 'hair_tail', 1024), ('eyes_brown', 'eyes', 256), ('eyebrows_eyebrow001', 'brow_m', 256), ('eyebrows_eyebrow012', 'brow_f', 256), ('eyelashes_eyelashes01', 'lash', 256)): save(tex(f + '.png', 'RGBA'), n + '.webp', z, 82)
