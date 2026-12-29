# Panorama + Fichten-Atlas -> webp fuers Spiel
import sys,glob,os,numpy as np
from PIL import Image
from comp import compose,rd,pick,sky
OUT=__import__('os').path.dirname(__import__('os').path.abspath(__file__))+'/../../world/'; RANGE=1.6
def enc(x): x=np.clip(x/RANGE,0,1); return np.round(np.where(x<=.0031308,x*12.92,1.055*x**(1/2.4)-.055)*255).astype('u1')
def resize(a,w,h): return np.dstack([np.asarray(Image.fromarray(a[...,i].astype(np.float32),'F').resize((w,h),Image.LANCZOS if a.shape[1]>=w else Image.BICUBIC)) for i in range(a.shape[2])])
def pano(p,lo,hi):
    o=compose(p,lo,hi); H,W=o.shape[:2]; n=round((28+20)/(hi-lo)*H); top=round((hi-28)/(hi-lo)*H); b=np.maximum(o[top:top+n],0); print('band',b.shape,np.percentile(b,[1,50,99,99.9]).round(2))
    Image.fromarray(enc(b if W==8192 else resize(b,8192,1092))).save(OUT+'panorama.webp',quality=82,method=6); Image.fromarray(enc(resize(b,4096,546))).save(OUT+'panorama_s.webp',quality=82,method=6)
    w,h=2048,1024; lat=(.5-(np.arange(h)+.5)/h)[:,None]*np.pi; lon=((np.arange(w)+.5)/w-.5)[None]*2*np.pi; Z=np.sin(lat)*np.ones_like(lon); f=sky(np.cos(lat)*np.sin(lon),np.cos(lat)*np.cos(lon),np.maximum(Z,.012))
    bh=round(48/180*h); y0=round((90-28)/180*h); s=np.maximum(resize(b,w,bh),0); t=np.clip(np.arange(bh)/20,0,1)[:,None,None]; f[y0:y0+bh]=f[y0:y0+bh]*(1-t)+s*t
    low=s[-12:].mean((0,1)); f[y0+bh:]=np.array([.62,.68,.78])*.9; q=np.clip(np.arange(60)/60,0,1)[:,None,None]; f[y0+bh:y0+bh+60]=s[-1:]*(1-q)+f[y0+bh:y0+bh+60]*q
    Image.fromarray(enc(f)).save(OUT+'sky.webp',quality=86,method=6); print('mittel Himmel',f[:h//2].mean((0,1)).round(3),'unten',low.round(3))
def atlas(d):
    cw,ch=256,640; A=np.zeros((ch*3,cw*16,4),np.float32)
    for v in range(3):
        for k in range(16):
            f=f'{d}/s{v}_{k:02d}.exr'
            if not os.path.exists(f): f=sorted(glob.glob(f'{d}/s{v}_*.exr') or glob.glob(f'{d}/*.exr'))[0]
            r=rd(f); c=r.get('RGBA'); c=c if c is not None else pick(r,'RGBA'); A[v*ch:(v+1)*ch,k*cw:(k+1)*cw]=np.maximum(resize(c,cw,ch),0)
    a=np.clip(A[...,3:],0,1); rgb=A[...,:3]/np.maximum(a,1e-3)*(a>.02); w=(a>.02).astype(np.float32); acc=rgb*w; 
    from scipy.ndimage import gaussian_filter
    for s in (2,6,18):                                 # Farbe ueber den Rand hinausziehen (keine dunklen Saeume)
        g=np.dstack([gaussian_filter(acc[...,i],s) for i in range(3)]); gw=gaussian_filter(w[...,0],s)[...,None]; hole=(w<.5)&(gw>1e-3); acc=np.where(hole,g/np.maximum(gw,1e-6),acc); w=np.where(hole,1,w)
    im=Image.fromarray(np.dstack([enc(acc),(a*255).round().astype('u1')]),'RGBA'); im.save(OUT+'trees.webp',quality=66,alpha_quality=80,method=5,exact=True); im.resize((2048,960),Image.LANCZOS).save(OUT+'trees_s.webp',quality=72,alpha_quality=80,method=5,exact=True); print('atlas',im.size)
if sys.argv[1]=='pano': pano(sys.argv[2],float(sys.argv[3]),float(sys.argv[4]))
else: atlas(sys.argv[2])
