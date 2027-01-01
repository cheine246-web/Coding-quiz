"""Himmel für das Spiel aus dem HDRI „shanghai_riverside“ (Poly Haven, CC0):
python3 sky.py <4k als .npy> <8k tonemapped .jpg>  ->  world/sky.webp, panorama.webp, panorama_s.webp
Farbwerte: sRGB-kodiert, Weiß = Strahldichte RANGE (js/gfx/sky.js)."""
import sys, numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
Image.MAX_IMAGE_PIXELS = None
RANGE, LO, HI = 1.6, -14, 42
a = np.load(sys.argv[1]).astype('f4'); h, w = a.shape[:2]; O = '../world/'
enc = lambda x: np.where((x := (x / RANGE).clip(0, 1)) <= .0031308, x * 12.92, 1.055 * np.maximum(x, 1e-9) ** (1 / 2.4) - .055)
soft = lambda x: np.where(x > .9, .9 + (RANGE - .9) * np.tanh((x - .9) / (RANGE - .9)), x)               # Glanzlichter weich auslaufen lassen
img = lambda x: Image.fromarray((enc(soft(x)) * 255).round().astype('u1'))
b = a.reshape(h // 2, 2, w // 2, 2, 3).mean((1, 3)); img(b).save(O + 'sky.webp', quality=80, method=6)
e0, e1 = int((90 - HI) / 180 * h), int((90 - LO) / 180 * h); band = a[e0:e1]; img(band).save(O + 'panorama_s.webp', quality=78, method=6)
# 8k: feine Zeichnung aus dem JPG über die echten Helligkeiten legen
j = Image.open(sys.argv[2]).crop((0, e0 * 2, w * 2, e1 * 2)); L = np.asarray(j).astype('f4') / 255; L = L ** 2.2 + .004; up = np.stack([np.asarray(Image.fromarray(band[..., c]).resize((w * 2, (e1 - e0) * 2), Image.BICUBIC)) for c in range(3)], -1)
g = L.mean(-1); d = (g / np.maximum(gaussian_filter(g, 1.6, mode=('nearest', 'wrap')), 1e-4)).clip(.4, 2.2); u2 = up.mean(-1); k = gaussian_filter(u2, 1.6, mode=('nearest', 'wrap')) / np.maximum(u2, 1e-4)
img(up.clip(0) * (k * d)[..., None].clip(.3, 3)).save(O + 'panorama.webp', quality=82, method=6)
print('Band', e0, e1, 'LO/HI genau', 90 - e1 / h * 180, 90 - e0 / h * 180)
