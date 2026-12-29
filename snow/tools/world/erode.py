# Gebirge: Grate + Hebung, dann hydraulische Erosion (Tropfen) und Hangrutsch
import numpy as np, numba as nb, time
from scipy.ndimage import gaussian_filter, zoom
rng=np.random.default_rng(12); N=2048; CELL=8.0          # 16 km
def noise(cells,seed):
    r=np.random.default_rng(seed); g=r.random((cells+3,cells+3)); k=N/cells
    return zoom(g,k,order=3,mode='wrap')[int(k):int(k)+N,int(k):int(k)+N]
def ridged(c0,octs,seed):
    a,s,prev,t=1.,0,1,0
    for o in range(octs):
        n=1-np.abs(noise(c0*2**o,seed+o)*2-1); n=n**2; s=s+a*n*prev; prev=np.clip(n*1.5,0,1); t+=a; a*=.5
    return s/t
def fbm(c0,octs,seed): return sum(noise(c0*2**o,seed+o)*.5**(o+1) for o in range(octs))
y,x=np.mgrid[0:N,0:N]; x=(x-N/2)*CELL; y=(y-N/2)*CELL; r=np.hypot(x,y); ang=np.arctan2(x,y)   # y nach vorn
wx,wy=(noise(6,70)-.5)*900,(noise(6,80)-.5)*900
rr=np.hypot(x+wx,y+wy)
S=lambda a,b,v:(lambda t:t*t*(3-2*t))(np.clip((v-a)/(b-a),0,1))
env=S(900,3600,rr)*(1-.35*S(5200,8000,rr))
h=env*(ridged(5,7,1)*1750+fbm(4,3,30)*900)+fbm(10,5,50)*140
# ein markanter Hauptgipfel geradeaus, Nebengipfel links/rechts
for px,py,ph,pw in ((500,4700,900,1100),(-2600,4300,520,900),(3300,3900,560,950),(-4700,1500,500,1100),(4900,900,520,1100),(200,-5200,600,1200)):
    d=np.hypot(x-px+wx*.4,y-py+wy*.4); h+=ph*np.exp(-(d/pw)**1.35)*(0.6+.6*ridged(14,4,90))
@nb.njit(fastmath=True)
def drops(h,n,seed):
    np.random.seed(seed); N=h.shape[0]
    for _ in range(n):
        px=np.random.random()*(N-3)+1; py=np.random.random()*(N-3)+1; dx=dy=0.; sp=1.; w=1.; sed=0.
        for _s in range(64):
            ix=int(px); iy=int(py); fx=px-ix; fy=py-iy
            a=h[iy,ix];b=h[iy,ix+1];c=h[iy+1,ix];d=h[iy+1,ix+1]
            gx=(b-a)*(1-fy)+(d-c)*fy; gy=(c-a)*(1-fx)+(d-b)*fx; h0=a*(1-fx)*(1-fy)+b*fx*(1-fy)+c*(1-fx)*fy+d*fx*fy
            dx=dx*.06-gx*.94; dy=dy*.06-gy*.94; l=(dx*dx+dy*dy)**.5
            if l<1e-6: break
            dx/=l; dy/=l; px+=dx; py+=dy
            if px<1 or py<1 or px>=N-2 or py>=N-2: break
            jx=int(px); jy=int(py); ux=px-jx; uy=py-jy
            h1=h[jy,jx]*(1-ux)*(1-uy)+h[jy,jx+1]*ux*(1-uy)+h[jy+1,jx]*(1-ux)*uy+h[jy+1,jx+1]*ux*uy
            dh=h1-h0; cap=max(-dh,.4)*sp*w*1.6
            if sed>cap or dh>0:
                m=min(dh,sed) if dh>0 else (sed-cap)*.25
                sed-=m; h[iy,ix]+=m*(1-fx)*(1-fy); h[iy,ix+1]+=m*fx*(1-fy); h[iy+1,ix]+=m*(1-fx)*fy; h[iy+1,ix+1]+=m*fx*fy
            else:
                m=min((cap-sed)*.28,-dh); sed+=m
                for oy in range(-1,3):
                    for ox in range(-1,3):
                        qx=ix+ox;qy=iy+oy
                        if 0<=qx<N and 0<=qy<N:
                            dd=((qx-px+dx)**2+(qy-py+dy)**2)**.5; ww=max(0.,2.-dd)
                            h[qy,qx]-=m*ww/8.2
            sp=min((max(sp*sp-dh*.35,.05))**.5,6.); w*=.985
@nb.njit
def talus(h,it,mx):
    N=h.shape[0]
    for _ in range(it):
        for y in range(1,N-1):
            for x in range(1,N-1):
                for oy,ox in ((0,1),(1,0),(0,-1),(-1,0)):
                    d=h[y,x]-h[y+oy,x+ox]
                    if d>mx: h[y,x]-=(d-mx)*.22; h[y+oy,x+ox]+=(d-mx)*.22
t=time.time(); h=h.astype(np.float64)/CELL
for k in range(6): drops(h,700000,k); talus(h,3,1.75); print(k,round(time.time()-t),flush=True)
h*=CELL; h=h*.93+gaussian_filter(h,1)*.07
np.save('mtn.npy',h.astype(np.float32)); print(h.min(),h.max(),h[N//2,N//2])
from PIL import Image
gy,gx=np.gradient(h,CELL); sh=np.clip((-gx*-.85+ .5+gy*.15)/np.sqrt(1+gx**2+gy**2),0,1); Image.fromarray((sh[::2,::2]*255).astype('u1')).save('mtn.png')
