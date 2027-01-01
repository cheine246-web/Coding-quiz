"""Oberflächen aus Poly Haven (CC0) verkleinern, Farbstich neutralisieren: python3 textures.py <ordner mit jpg>"""
import sys, numpy as np
from PIL import Image
for src, out, sat, mean in (('concrete_floor_worn_02', 'ground', .35, .30), ('brushed_concrete_2', 'ramp', .4, .46), ('concrete_wall_008', 'wall', .5, .40), ('concrete_pavement', 'deck', .4, .38), ('box_profile_metal_sheet', 'sheet', 0, .5), ('plywood', 'wood', .9, .30)):
    a = np.asarray(Image.open(f'{sys.argv[1]}/{src}_diff.jpg').convert('RGB')).astype('f4') / 255; a = a ** 2.2; g = a.mean(-1, keepdims=True); m = a.mean((0, 1)); a = a / m * m.mean(); a = g + (a - g) * sat; a = a / a.mean() * mean; b = np.asarray(Image.open(f'{sys.argv[1]}/{src}_rough.jpg').convert('L').resize((1024, 1024)))
    Image.fromarray((a.clip(0, 1) ** (1 / 2.2) * 255).round().astype('u1')).save(f'../world/{out}.webp', quality=80, method=6); n = Image.open(f'{sys.argv[1]}/{src}_nor_gl.jpg').convert('RGB').resize((512, 512), Image.LANCZOS); n.save(f'../world/{out}_n.webp', quality=84, method=6); print(out, b.mean() / 255)
