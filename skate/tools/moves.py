"""Überträgt echte Bewegungsaufnahmen (CMU Graphics Lab Motion Capture Database, frei nutzbar,
http://mocap.cs.cmu.edu, BVH-Fassung von B. Hahne) auf das Skelett der Skater: models/moves.bin

  python3 moves.py <ordner mit 134/134_02.bvh ...>
Koordinaten wie im Spiel: Board längs z (Spitze -z), Brust zeigt nach +x, linker Fuß vorn. Die Aufnahmen sind
„goofy“ (rechter Fuß vorn) und werden gespiegelt. Kanäle je Bild: siehe CH, identisch mit js/gfx/skater.js."""
import json, struct, sys
import numpy as np

CH = [('hip', 3), ('pel', 4), ('ch', 4), ('hd', 4), ('wF', 3), ('wB', 3), ('eF', 3), ('eB', 3), ('hF', 4), ('hB', 4), ('aF', 3), ('aB', 3), ('kF', 3), ('kB', 3), ('fF', 4), ('fB', 4)]
b = open('../models/skater.bin', 'rb').read(); J = {k: np.array(v) for k, v in json.loads(b[4:4 + struct.unpack('<I', b[:4])[0]])['models']['m']['joints'].items()}
nrm = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)

def rot(ax, a):
    a = np.radians(a); c, s = np.cos(a), np.sin(a); o, e = np.zeros_like(a), np.ones_like(a)
    return np.moveaxis(np.array({'X': [[e, o, o], [o, c, -s], [o, s, c]], 'Y': [[c, o, s], [o, e, o], [-s, o, c]], 'Z': [[c, -s, o], [s, c, o], [o, o, e]]}[ax]), 2, 0)
def load(p):
    L = open(p).read().split('\n'); i = 0; names, par, off, ch, st = [], [], [], [], []
    while 'MOTION' not in L[i]:
        w = L[i].split(); i += 1
        if not w: continue
        if w[0] in ('ROOT', 'JOINT', 'End'): names.append(w[1] if w[0] != 'End' else names[cur] + '_end'); par.append(st[-1] if st else -1); cur = len(names) - 1; off.append(None); ch.append([])
        elif w[0] == '{': st.append(cur)
        elif w[0] == '}': st.pop(); cur = st[-1] if st else -1
        elif w[0] == 'OFFSET': off[cur] = np.array(w[1:], float)
        elif w[0] == 'CHANNELS': ch[cur] = w[2:]
    n = int(L[i + 1].split()[1]); dt = float(L[i + 2].split()[2]); D = np.array([l.split() for l in L[i + 3:i + 3 + n]], float); k = 0; G, P = {}, {}
    for j, name in enumerate(names):
        R = np.tile(np.eye(3), (n, 1, 1)); t = np.tile(off[j], (n, 1))
        for c in ch[j]:
            if 'position' in c: t[:, 'XYZ'.index(c[0])] = D[:, k]
            else: R = R @ rot(c[0], D[:, k])
            k += 1
        q = names[par[j]] if par[j] >= 0 else None; G[name] = R if q is None else G[q] @ R; P[name] = t if q is None else P[q] + np.einsum('nij,nj->ni', G[q], t)
    return G, {a: v * .0564444 for a, v in P.items()}, dt

S = np.diag([1., 1, -1]); Y = np.array([[0., 0, 1], [0, 1, 0], [-1, 0, 0]])            # Spiegelung; Ruhehaltung (Blick +x) -> Blick -z
def quat(R):
    """(n,3,3) -> (n,4) x y z w"""
    q = np.empty((len(R), 4)); K = np.empty((len(R), 4, 4)); m = R
    K[:, 0] = np.stack([m[:, 0, 0] - m[:, 1, 1] - m[:, 2, 2], m[:, 1, 0] + m[:, 0, 1], m[:, 2, 0] + m[:, 0, 2], m[:, 2, 1] - m[:, 1, 2]], 1); K[:, 1] = np.stack([m[:, 1, 0] + m[:, 0, 1], m[:, 1, 1] - m[:, 0, 0] - m[:, 2, 2], m[:, 2, 1] + m[:, 1, 2], m[:, 0, 2] - m[:, 2, 0]], 1)
    K[:, 2] = np.stack([m[:, 2, 0] + m[:, 0, 2], m[:, 2, 1] + m[:, 1, 2], m[:, 2, 2] - m[:, 0, 0] - m[:, 1, 1], m[:, 1, 0] - m[:, 0, 1]], 1); K[:, 3] = np.stack([m[:, 2, 1] - m[:, 1, 2], m[:, 0, 2] - m[:, 2, 0], m[:, 1, 0] - m[:, 0, 1], m[:, 0, 0] + m[:, 1, 1] + m[:, 2, 2]], 1)
    for i in range(len(R)): w, v = np.linalg.eigh(K[i] / 3); q[i] = v[:, 3]
    for i in range(1, len(q)):
        if q[i] @ q[i - 1] < 0: q[i] = -q[i]
    return q if q[0, 3] >= 0 else -q
def mix(A, B, t):                                                                       # zwischen zwei Drehungen
    a, b_ = quat(A), quat(B); s = np.sign((a * b_).sum(1, keepdims=True)); q = nrm(a * (1 - t) + b_ * s * t); x, y, z, w = q.T
    return np.moveaxis(np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]), 2, 0)
ap = lambda R, v: np.einsum('nij,j->ni', R, v)

def clip(path, t0, t1, mode, fps=30, smooth=0):
    G, P, dt = load(path); idx = (np.arange(t0, t1 + 1e-6, 1 / fps) / dt).round().astype(int).clip(0, len(P['Hips']) - 1); G = {k: S @ v[idx] @ S for k, v in G.items()}; P = {k: v[idx] @ S for k, v in P.items()}
    side = {'L': 'Right', 'R': 'Left'}; rest = lambda n: G[n] @ Y
    l = lambda a, b_: np.linalg.norm(P[a] - P[b_], axis=1).mean(); dist = lambda a, b_: np.linalg.norm(J[a] - J[b_])
    kl = (dist('thighL', 'shinL') + dist('shinL', 'footL')) / (l('LeftUpLeg', 'LeftLeg') + l('LeftLeg', 'LeftFoot')); ka = (dist('uarmL', 'farmL') + dist('farmL', 'handL')) / (l('LeftArm', 'LeftForeArm') + l('LeftForeArm', 'LeftHand'))
    O = {}; pel, ch = rest('Hips'), rest('Spine1'); O['pel'], O['ch'], O['hd'] = quat(pel), quat(ch), quat(mix(rest('Neck1'), rest('Head'), .6))
    hip = (P['LeftUpLeg'] + P['RightUpLeg']) / 2 * kl - ap(pel, (J['thighL'] + J['thighR']) / 2 - J['pelvis'])
    sp1 = hip + ap(pel, J['spine1'] - J['pelvis']); sp2 = sp1 + ap(mix(pel, ch, .35), J['spine2'] - J['spine1']); che = sp2 + ap(mix(pel, ch, .7), J['chest'] - J['spine2'])
    for s, f in (('L', 'F'), ('R', 'B')):
        m = side[s]; sh = che + ap(ch, J['uarm' + s] - J['chest']); A, E, H = P[m + 'Arm'], P[m + 'ForeArm'], P[m + 'Hand']
        O['w' + f] = sh + (H - A) * ka - hip; O['e' + f] = nrm(E - (A + H) / 2)
        d = nrm(H - E); rd = nrm(J['hand' + s] - J['farm' + s]); up = np.einsum('nij,j->ni', rest(m + 'Hand'), [0., 1, 0])
        x = d; z = nrm(np.cross(x, up)); y = np.cross(z, x); rx = rd; rz = nrm(np.cross(rx, [0, 1, 0])); ry = np.cross(rz, rx); O['h' + f] = quat(np.stack([x, y, z], 2) @ np.stack([rx, ry, rz], 1).T)
        kn, an, th = P[m + 'Leg'], P[m + 'Foot'], P[m + 'UpLeg']; O['a' + f] = an * kl; O['k' + f] = nrm(kn - (th + an) / 2); O['f' + f] = quat(rest(m + 'Foot'))
    if mode == 'board':                                                                 # Ursprung = Mitte des Boards: vorderer Fuß steht an seinem Platz
        o = O['aF'] - np.array([-.03, .115 + J['footL'][1], -.20])
        if smooth: from scipy.ndimage import gaussian_filter1d; o = gaussian_filter1d(o, smooth, axis=0, mode='nearest')
    else:                                                                               # Aufstehen: am Ende steht man im Ursprung, Blick nach +x
        fl = min(np.quantile(O['aF'][:, 1], .05), np.quantile(O['aB'][:, 1], .05)) - J['footL'][1]; e = (O['aF'][-1] + O['aB'][-1]) / 2; o = np.array([[e[0], fl, e[2]]])
    hip = hip - o; O['aF'] = O['aF'] - o; O['aB'] = O['aB'] - o; O['hip'] = hip
    if mode != 'board':
        fw = ap(pel, np.array([1., 0, 0]))[-1]; a = np.arctan2(-fw[2], fw[0]); c, s = np.cos(-a), np.sin(-a); R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]); qy = np.array([0, np.sin(-a / 2), 0, np.cos(-a / 2)])
        def qm(q): x, y, z, w = q.T; X, YY, Z, W_ = qy; return np.stack([W_ * x + X * w + YY * z - Z * y, W_ * y - X * z + YY * w + Z * x, W_ * z + X * y - YY * x + Z * w, W_ * w - X * x - YY * y - Z * z], 1)
        for k, n in CH: O[k] = O[k] @ R.T if n == 3 else qm(O[k])
    return np.concatenate([O[k] for k, _ in CH], 1)

if __name__ == '__main__':
    D = sys.argv[1] + '/'; f = lambda n: D + '%03d/%s.bvh' % (int(n.split('_')[0]), n)
    C = {'push': clip(f('134_02'), .30, 1.50, 'board', 30, 3), 'push2': clip(f('134_07'), .36, 1.45, 'board', 30, 3)}
    for n, a, t in (('ride', '134_02', 1.95), ('ride2', '134_13', 3.6), ('crouch', '134_05', 1.80), ('load', '134_05', 2.02), ('pop', '134_05', 2.25), ('air', '134_05', 2.47), ('land', '134_05', 2.69), ('leanA', '134_15', .60), ('leanB', '134_03', 1.6), ('carve', '134_07', 1.88)): C[n] = clip(f(a), t, t, 'board')
    C['upFront'] = clip(f('140_01'), 1.6, 5.5, 'ground'); C['upBack'] = clip(f('140_08'), 1.25, 6.0, 'ground')
    head, blob = {'ch': CH, 'fps': 30, 'clips': {}}, b''
    for k, a in C.items(): head['clips'][k] = [len(blob) // 2, len(a)]; blob += np.round(a * 8000).clip(-32767, 32767).astype('<i2').tobytes(); print(k, a.shape, 'Hüfte', a[0, :3].round(2))
    j = json.dumps(head, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); open('../models/moves.bin', 'wb').write(struct.pack('<I', len(j)) + j + blob); print('moves.bin', len(blob) // 1024, 'KB')
