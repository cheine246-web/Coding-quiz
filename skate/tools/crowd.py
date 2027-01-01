# Zuschauerbild verkleinern und Farben über den Rand hinaus ausdehnen: python3 crowd.py crowd.png
import sys, os
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
im = Image.open(sys.argv[1]).convert('RGBA'); W, H = im.size; im = im.resize((W // 2, H // 2), Image.BOX); a = np.asarray(im).astype(float); al = a[..., 3] / 255
acc = a[..., :3].copy(); w = (al > .3).astype(float)
for s in (2, 6):
    g = np.dstack([gaussian_filter(acc[..., i] * w, s) for i in range(3)]); gw = gaussian_filter(w, s); h = (w < .5) & (gw > 1e-3); acc[h] = (g / np.maximum(gw, 1e-6)[..., None])[h]; w[h] = 1
Image.fromarray(np.dstack([acc, a[..., 3]]).round().clip(0, 255).astype('u1'), 'RGBA').save(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../world/crowd.webp'), quality=84, exact=True, method=6)
