import OpenEXR,numpy as np,sys,math
from PIL import Image
from scipy.ndimage import map_coordinates
from common import SKY_K,AZ,EL,HERE
def rd(p):
    f=OpenEXR.File(p); d={}
    for part in f.parts:
        for k,c in part.channels.items(): d[k]=c.pixels
    return d
def pick(d,*names):
    for k in d:
        if any(k.endswith(n) for n in names): return d[k]
    raise KeyError(list(d))
_sky=None
def sky(dirx,diry,dirz):                          # Blender-Richtungen -> Himmel (linear)
    global _sky
    if _sky is None: _sky=pick(rd(HERE+'/sky_soft.exr'),'RGB','RGBA','')[...,:3]
    h,w=_sky.shape[:2]; az=np.arctan2(dirx,diry)  # 0 = vorn, + rechts
    u=.5+(AZ-az)/(2*np.pi)*-1; v=.5-np.arcsin(np.clip(dirz,-1,1))/np.pi
    c=[map_coordinates(_sky[...,i],[np.clip(v*h-.5,0,h-1),(u*w-.5)%w],order=1,mode='wrap') for i in range(3)]
    return np.stack(c,-1)*SKY_K
HAZE=np.array([.46,.62,.90])
def compose(p,lo,hi,L=26000.):
    d=rd(p); c=pick(d,'Combined.RGBA','Combined','RGBA'); z=pick(d,'Depth.V','Depth.Z','Z','Depth','.V'); z=z if z.ndim==2 else z[...,0]
    H,W=z.shape; lat=np.radians(hi-(np.arange(H)+.5)/H*(hi-lo))[:,None]; lon=((np.arange(W)+.5)/W-.5)[None]*2*np.pi
    X=np.cos(lat)*np.sin(lon);Y=np.cos(lat)*np.cos(lon);Z=np.sin(lat)*np.ones_like(lon)
    s=sky(X,Y,np.maximum(Z,.012)); hz=sky(X,Y,np.full_like(Z,.05)); hz=.55*hz+.45*hz.mean((0,1))
    a=np.clip(c[...,3:4],0,1); z=np.where(z>1e6,0,z)[...,None]
    zz=Z[...,None]*z                                 # Hoehe relativ: Dunst liegt im Tal
    k=np.exp(-np.maximum(zz+900,0)/900); t=np.exp(-(z/L)*(.35+1.5*k)); t3=np.concatenate([t**.85,t,t**1.25],-1)
    land=c[...,:3]/np.maximum(a,1e-3)*t3+hz*(1-t3)
    return land*a+s*(1-a)
def tone(x,e=.62):
    x=np.maximum(x*e/.6,0); return (np.clip(x*(2.51*x+.03)/(x*(2.43*x+.59)+.14),0,1)**(1/2.2)*255).astype('u1')
if __name__=='__main__':
    lo,hi=float(sys.argv[2]),float(sys.argv[3]); o=compose(sys.argv[1],lo,hi); print(o.shape,np.percentile(o,[1,50,99])); 
    im=Image.fromarray(tone(o)); im.save(sys.argv[4]); w,h=im.size; im.crop((w//2-w//6,0,w//2+w//6,h)).resize((1500,int(1500*h/(w/3)))).save('front.png')
