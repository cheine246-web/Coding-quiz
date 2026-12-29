# Nachtpanorama: Mondlicht-Render + Sterne, Milchstrasse, Polarlicht, Mond und Lichter im Tal
import sys,numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from comp import rd,pick
OUT=__import__('os').path.dirname(__import__('os').path.abspath(__file__))+'/../../world/'
RANGE=1.6; MAZ=np.radians(-35); MEL=np.radians(22); rng=np.random.default_rng(8)
def enc(x): x=np.clip(x/RANGE,0,1); return np.round(np.where(x<=.0031308,x*12.92,1.055*x**(1/2.4)-.055)*255).astype('u1')
def fbm1(x,seed):                                  # periodisches 1D-Rauschen ueber den Azimut
    r=np.random.default_rng(seed); o=np.zeros_like(x)
    for f in (2,3,5,7,11,17,29,47,83): o+=np.sin(x*f+r.uniform(0,7))/f**.75
    return o/2.2
def night_sky(lon,lat):
    e=np.degrees(lat); up=np.clip(e/90,0,1); c=np.array([.030,.055,.115])*(1-up[...,None])**2.2+np.array([.006,.011,.030])
    c=c+np.array([.05,.05,.045])*np.exp(-np.maximum(e,0)/4.)[...,None]*.6
    D=np.stack([np.cos(lat)*np.sin(lon),np.cos(lat)*np.cos(lon),np.sin(lat)],-1); M=np.array([np.cos(MEL)*np.sin(MAZ),np.cos(MEL)*np.cos(MAZ),np.sin(MEL)]); a=np.degrees(np.arccos(np.clip(D@M,-1,1)))
    c=c+np.array([.32,.42,.62])*(np.exp(-a/2.2)*.55+np.exp(-a/11)*.16)[...,None]
    # Polarlicht: Vorhaenge ueber dem Tal, unten scharf, nach oben auslaufend
    for (base,amp,h,s1,k,cl,cu) in ((13,5,17,3,1.0,(.10,.95,.45),(.30,.18,.75)),(20,6,20,9,.6,(.08,.80,.55),(.55,.15,.60))):
        b=base+amp*fbm1(lon,s1); d=(e-b)/h; ray=.55+.45*fbm1(lon*1.0+.02*e/10,s1+1)+.30*fbm1(lon*9.0,s1+2)*np.clip(1-d,0,1)
        env=np.clip(.35+.65*np.cos((lon-.25)*.9),0,1)**1.5*np.clip(.55+.6*fbm1(lon,s1+4),0.05,1.3); I=np.where(d>0,np.exp(-d*2.4),np.exp(d*16))*np.clip(ray,0.1,1.6)*env*k*.42
        t=np.clip(d*1.1,0,1)[...,None]; c=c+I[...,None]*(np.array(cl)*(1-t)+np.array(cu)*t)
    return c,a
def stars(W,H,lo,hi,n,big):
    S=np.zeros((H,W,3),np.float32); x=rng.integers(0,W,n); la=np.degrees(np.arcsin(rng.uniform(np.sin(np.radians(max(lo,1))),np.sin(np.radians(hi)),n))); y=((hi-la)/(hi-lo)*H).astype(int).clip(0,H-1); m=rng.pareto(1.6,n)*.10+.05; m=np.minimum(m,2.2); tint=np.array([1,.95,.88])+(np.array([.75,.88,1.1])-np.array([1,.95,.88]))*rng.random((n,1))
    np.add.at(S,(y,x),m[:,None]*tint); 
    if big: b=np.where(S.max(-1,keepdims=True)>.7,S,0); S+=gaussian_filter(b,(1.0,1.0,0))*4
    return S
def compose(p,lo,hi):
    d=rd(p); c=pick(d,'Combined.RGBA','Combined','RGBA'); z=pick(d,'Depth.V','Depth.Z','Z','Depth','.V'); z=z if z.ndim==2 else z[...,0]; H,W=z.shape
    lat=np.radians(hi-(np.arange(H)+.5)/H*(hi-lo))[:,None]*np.ones((1,W)); lon=((np.arange(W)+.5)/W-.5)[None]*2*np.pi*np.ones((H,1))
    sk,ang=night_sky(lon,lat); moon=np.clip((.62-ang)/.05,0,1)[...,None]; f=gaussian_filter(rng.standard_normal((H,W)),W/8192*5); f/=f.std(); sk=sk+stars(W,H,lo,hi,int(5200*(hi-1)/90*W/2048),W>4000)*np.clip(1-sk.sum(-1,keepdims=True)*1.2,.1,1)*(1-moon)
    sk=sk*(1-moon)+moon*np.array([1.5,1.5,1.4])*(1+.10*f[...,None])
    a=np.clip(c[...,3:4],0,1); z=np.where(z>1e6,0,z); hzc,_=night_sky(lon,np.full_like(lat,np.radians(3))); t=np.exp(-z[...,None]/np.array([24000,21000,17000.])); land=c[...,:3]/np.maximum(a,1e-3)*.36*np.array([.80,.95,1.15]); green=np.array([.02,.10,.06])*np.clip(np.cos((lon-.25)*.9),0,1)[...,None]*land.mean(-1,keepdims=True)*4
    o=(land+green)*t+hzc*(1-t)*.8; o=o*a+sk*(1-a)
    # Doerfer im Tal: Haufen warmer Lichter, je weiter weg, desto kleiner
    hgt=np.sin(lat)*z; L=np.zeros((H,W,3),np.float32); ok=(a[...,0]>.9)&(z>1800)&(z<9000)&(np.degrees(lat)<-3.2)&(np.degrees(lat)>-14); ys,xs=np.nonzero(ok)
    for _ in range(46):
        k=rng.integers(len(ys)); cy,cx=ys[k],xs[k]; 
        if abs(lon[0,cx])>1.6 and rng.random()<.6: continue
        dist=z[cy,cx]; sp=W/6.283*260/dist; m=int(rng.integers(14,70)); px=(cx+rng.standard_normal(m)*sp).astype(int)%W; py=(cy+rng.standard_normal(m)*sp*.16).astype(int).clip(0,H-1); good=a[py,px,0]>.9; col=np.where(rng.random((m,1))<.8,np.array([[1,.62,.25]]),np.array([[.9,.95,1]]))
        np.add.at(L,(py[good],px[good]),(col*rng.uniform(.8,3.2,(m,1)))[good])
    q=W/8192; L*=q*q; o=o+gaussian_filter(L,(.8*q+.15,.8*q+.15,0))*3.0+gaussian_filter(L,(5*q,7*q,0))*8+gaussian_filter(L,(22*q,34*q,0))*26
    return o
def resize(a,w,h): return np.dstack([np.asarray(Image.fromarray(a[...,i].astype(np.float32),'F').resize((w,h),Image.LANCZOS)) for i in range(3)])
o=np.maximum(compose(sys.argv[1],-20,28),0); H,W=o.shape[:2]; print(o.shape,np.percentile(o,[1,50,90,99.9]).round(3))
if len(sys.argv)>2: Image.fromarray(enc(o*2.2)).save(sys.argv[2]); sys.exit()
Image.fromarray(enc(o)).save(OUT+'night_panorama.webp',quality=84,method=6); Image.fromarray(enc(resize(o,4096,546))).save(OUT+'night_panorama_s.webp',quality=84,method=6)
w,h=2048,1024; lat=(.5-(np.arange(h)+.5)/h)[:,None]*np.pi*np.ones((1,w)); lon=((np.arange(w)+.5)/w-.5)[None]*2*np.pi*np.ones((h,1)); f,_=night_sky(lon,np.maximum(lat,.01)); f[:h//2]+=stars(w,h//2,0.,90,7000,False)*np.clip(1-f[:h//2].sum(-1,keepdims=True)*1.2,.1,1)
bh=round(48/180*h); y0=round((90-28)/180*h); s=np.maximum(resize(o,w,bh),0); t=np.clip(np.arange(bh)/20,0,1)[:,None,None]; f[y0:y0+bh]=f[y0:y0+bh]*(1-t)+s*t; q=np.clip(np.arange(60)/60,0,1)[:,None,None]; f[y0+bh:]=np.array([.05,.07,.12]); f[y0+bh:y0+bh+60]=s[-1:]*(1-q)+f[y0+bh:y0+bh+60]*q
Image.fromarray(enc(f)).save(OUT+'night_sky.webp',quality=88,method=6)
