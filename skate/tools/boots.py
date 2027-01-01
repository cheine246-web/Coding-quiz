"""Skateschuh als glatte Volumenform: flache Gummisohle, Zehenkappe, gepolsterter Kragen, Zunge, Schnürung."""
import numpy as np
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes

def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def cone(p, a, b, ra, rb, sx=1.0):
    a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; t = np.clip(((p - a) @ d) / (d @ d), 0, 1); q = p - a - t[..., None] * d; q = q / np.array([sx, 1, 1]); return np.linalg.norm(q, axis=-1) - (ra + (rb - ra) * t)

def halfwidth(x):
    """Sohlenumriss von oben: Ferse schmal, Ballen breit, Spitze rund"""
    t = np.clip((x + .088) / .290, 0, 1)
    w = .036 + .0155 * np.sin(np.clip((t - .25) / .75, 0, 1) * np.pi) ** .8 - .004 * np.exp(-((t - .42) / .10) ** 2)
    end = np.sqrt(np.clip(1 - np.clip((t - .76) / .24, 0, 1) ** 2, 0, 1)) * np.sqrt(np.clip(1 - np.clip((.14 - t) / .14, 0, 1) ** 2, 0, 1))
    return w * end

_cache = {}
def shape(h=.0036):
    """lokal: x = Fußspitze, y = hoch (0 = Sohle), z = quer; Knöchel bei x = 0"""
    if h in _cache: return _cache[h]
    lo, hi = np.array([-.11, -.012, -.072]), np.array([.222, .150, .072]); n = np.ceil((hi - lo) / h).astype(int) + 1
    p = np.stack(np.meshgrid(*[lo[k] + np.arange(n[k]) * h for k in range(3)], indexing='ij'), -1); x, y, z = p[..., 0], p[..., 1], p[..., 2]
    hw = halfwidth(x); az = np.abs(z)
    sole = np.maximum(az - hw, np.abs(y - .014) - .0145)
    sole = np.maximum(sole, -(.5 * ((x + .088) * (.202 - x))) * 10)
    top = np.interp(x, [-.09, -.07, -.03, .03, .07, .11, .15, .19, .205], [.088, .098, .090, .098, .088, .072, .058, .047, .030])     # Höhenlinie des Schafts
    up = np.clip((y - .024) / np.maximum(top - .024, .01), 0, 1.2); hu = (hw - .0025) * np.sqrt(np.clip(1 - (up * .93) ** 3.4, 0, 1)) + .0008
    upper = np.maximum((az - hu) * .85, np.maximum(y - top, .018 - y))
    collar = np.minimum(1e9, np.sqrt((np.hypot((x + .018) / 1.38, z) - .0375) ** 2 + ((y - (.093 + .10 * np.clip(x - .01, 0, 1) + .05 * np.clip(-x - .05, 0, 1))) * .8) ** 2) - .0105)
    tongue = np.maximum(np.maximum(cone(p, [.095, .070, 0], [.020, .128, 0], .022, .020), az - .030), -(cone(p, [.083, .050, 0], [.002, .118, 0], .0265, .030)))
    f = smin(gaussian_filter(upper, .8), collar, .012); f = smin(f, tongue, .004)
    for k in range(5):                                                                     # Schnürsenkel
        cx = .050 + k * .0165; cy = np.interp(cx, [.03, .07, .11, .15], [.1155, .0955, .0775, .0620])
        f = np.minimum(f, np.maximum(np.hypot(x - cx - .10 * az * (1 if k % 2 else .4), (y - cy + 6.5 * z * z)) - .0034, az - .026))
    hole = cone(p, [-.016, .070, 0], [-.020, .165, 0], .026, .034, 1.25); f = np.maximum(f, -hole)          # Einstieg
    f = np.minimum(f, sole)
    V, F, _, _ = marching_cubes(f, 0, spacing=(h, h, h)); V = V + lo; F = F if np.einsum('ij,ij->', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]])) > 0 else F[:, ::-1]
    X, Y, Z = V.T; col = np.ones((len(V), 3)) * [1, 0, 0]                                  # R = Obermaterial, G = Sohle/Zehenkappe weiß, B = Zweitfarbe
    so = Y < .0295; col[so] = [0, 1, 0]; col[so & (Y > .019) & (Y < .0235)] = [0, .25, .6]                 # Sohle mit Zierstreifen
    col[Y < .003] = [0, .45, .1]
    st = np.abs((Y - .060) - .32 * (X + .005) * np.where(X < .03, -1, .2)) < .0075; col[(~so) & st & (X > -.075) & (X < .085) & (np.abs(Z) > .022)] = [0, .85, 0]   # Seitenstreifen
    lace = (X > .035) & (X < .125) & (np.abs(Z) < .027) & (Y > .066); ring = np.zeros(len(V), bool)
    for k in range(5):
        cx = .050 + k * .0165; cy = np.interp(cx, [.03, .07, .11, .15], [.1155, .0955, .0775, .0620]); ring |= np.hypot(X - cx - .10 * np.abs(Z) * (1 if k % 2 else .4), Y - cy + 6.5 * Z * Z) < .0046
    col[lace & ring & ~so] = [0, .95, 0]; col[(~so) & (X < -.055) & (Y > .062)] = [.25, 0, .6]
    _cache[h] = V, F, col
    return _cache[h]

def boot_mesh(J, s, h=.0036):
    V, F, col = shape(h); a = J['foot' + s]; yaw = np.radians(2) * (-1 if s == 'R' else 1); c, q = np.cos(yaw), np.sin(yaw)
    R = np.stack([V[:, 0] * c - V[:, 2] * q, V[:, 1], V[:, 0] * q + V[:, 2] * c], 1)
    return R + [a[0], 0, a[2]], F, col
