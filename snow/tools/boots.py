"""Snowboard-Boot als glatte Volumenform: Sohle, Fußteil, hoher Schaft, Zunge, Drehverschluss."""
import numpy as np
from scipy.ndimage import gaussian_filter
from skimage.measure import marching_cubes

def smin(a, b, k): h = np.clip(.5 + .5 * (b - a) / k, 0, 1); return b * (1 - h) + a * h - k * h * (1 - h)
def rbox(p, c, r, k): q = np.abs(p - c) - (np.asarray(r) - k); return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - k
def cone(p, a, b, ra, rb, sx=1.0):
    """Kegelstumpf mit runden Enden, in x um sx gestreckt"""
    a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; t = np.clip(((p - a) @ d) / (d @ d), 0, 1); q = p - a - t[..., None] * d; q = q / np.array([sx, 1, 1]); return np.linalg.norm(q, axis=-1) - (ra + (rb - ra) * t)

_cache = {}
def shape(h=.0055):
    """lokal: x = Fußspitze, y = hoch (0 = Sohle), z = quer; Knöchel bei x = 0"""
    if h in _cache: return _cache[h]
    lo, hi = np.array([-.13, -.02, -.09]), np.array([.25, .36, .09]); n = np.ceil((hi - lo) / h).astype(int) + 1
    p = np.stack(np.meshgrid(*[lo[k] + np.arange(n[k]) * h for k in range(3)], indexing='ij'), -1)
    top = np.array([.022, .315, 0])                                                     # Schaft leicht nach vorn geneigt
    foot = rbox(p, np.array([.055, .058, 0]), [.143, .044, .053], .040)
    toe = np.linalg.norm((p - [.145, .055, 0]) / [.068, .050, .053], axis=-1) * .052 - .052
    inst = cone(p, [.02, .10, 0], [.13, .062, 0], .058, .040, 1.0)
    shaft = cone(p, [-.012, .09, 0], top, .062, .070, 1.12)
    f = smin(smin(smin(foot, toe, .03), inst, .035), shaft, .035)
    f = np.maximum(f, (p[..., 1] - .335) + .15 * (p[..., 0] - .02))                    # Schaftkante
    f = np.minimum(f, np.maximum(cone(p, [.045, .16, 0], [.066, .35, 0], .040, .034), np.abs(p[..., 2]) - .034))      # Zunge
    x = p[..., 0]; wide = .056 + .006 * np.sin(np.clip((x + .09) / .28, 0, 1) * np.pi) - .02 * np.clip((x - .13) / .07, 0, 1) ** 2 - .012 * np.clip((-.05 - x) / .05, 0, 1) ** 2 - .006 * np.exp(-((x - .03) / .035) ** 2)
    sole = np.maximum(np.maximum(np.abs(p[..., 2]) - wide, np.abs(x - .055) - .158), np.abs(p[..., 1] - .015) - .015)
    f = np.minimum(gaussian_filter(f, .8), sole)
    f = np.minimum(f, np.maximum(np.linalg.norm(p[..., [0, 1]] - [.060, .245], axis=-1) - .021, np.abs(p[..., 2]) - .040) if False else f)
    f = np.minimum(f, np.maximum(np.linalg.norm((p - [.098, .205, 0])[..., [1, 2]], axis=-1) - .020, np.abs(x - .092) - .014))     # Drehverschluss
    V, F, _, _ = marching_cubes(f, 0, spacing=(h, h, h)); V = V + lo; F = F if np.einsum('ij,ij->', V[F[:, 0]], np.cross(V[F[:, 1]], V[F[:, 2]])) > 0 else F[:, ::-1]
    col = np.ones((len(V), 3)); y = V[:, 1]
    col[y < .031] = .55                                                                   # Sohle
    band = lambda a, b: (y > a) & (y < b)
    col[(V[:, 0] > .135) & (y > .031) & (y < .075)] = .42                                   # Zehenkappe
    col[(V[:, 0] < -.055) & band(.031, .12)] = .42                                          # Fersenkappe
    col[(np.abs(V[:, 2]) < .032) & (V[:, 0] > .03) & (y > .13)] = .62                       # Zunge
    col[(np.linalg.norm(V[:, 1:] - [.205, 0], axis=1) < .023) & (V[:, 0] > .083)] = .22
    col[band(.262, .285)] *= .5                                                            # oberes Band
    _cache[h] = V, F, col
    return _cache[h]

def boot_mesh(J, s, h=.0055):
    """In Ruhepose an den Knöchel gesetzt; Füße zeigen dort leicht nach außen"""
    V, F, col = shape(h); a = J['foot' + s]; yaw = np.radians(2) * (-1 if s == 'R' else 1); c, q = np.cos(yaw), np.sin(yaw)
    R = np.stack([V[:, 0] * c - V[:, 2] * q, V[:, 1], V[:, 0] * q + V[:, 2] * c], 1)
    return R + [a[0], 0, a[2]], F, col
