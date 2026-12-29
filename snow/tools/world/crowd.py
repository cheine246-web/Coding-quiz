import numpy as np
from PIL import Image
im=Image.open('crowd.png').convert('RGBA');W,H=im.size;print(W,H)
im=im.resize((W//2,H//2),Image.BOX); a=np.asarray(im).astype(float); al=a[...,3:]/255
from scipy.ndimage import gaussian_filter
acc=a[...,:3].copy(); w=(al[...,0]>.3).astype(float)
for s in (2,6):
    g=np.dstack([gaussian_filter(acc[...,i]*w,s) for i in range(3)]);gw=gaussian_filter(w,s);h=(w<.5)&(gw>1e-3);acc[h]=(g/np.maximum(gw,1e-6)[...,None])[h];w[h]=1
o=np.dstack([acc,a[...,3]]).round().clip(0,255).astype('u1')
Image.fromarray(o,'RGBA').save(__import__('os').path.dirname(__import__('os').path.abspath(__file__))+'/../../world/crowd.webp',quality=84,exact=True,method=6)
b=Image.new('RGBA',im.size,(120,140,170,255));b.alpha_composite(im);b.convert('RGB').save('crowd_v.png')
