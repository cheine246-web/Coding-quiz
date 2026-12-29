import numpy as np,subprocess,glob,imageio_ffmpeg
from scipy.signal import butter,sosfilt,sosfiltfilt,resample_poly,fftconvolve
FF=imageio_ffmpeg.get_ffmpeg_exe(); SR=44100; OUT=__import__('os').path.dirname(__import__('os').path.abspath(__file__))+'/../audio/'; rng=np.random.default_rng(4)
def load(p,ch=1): 
    r=subprocess.run([FF,'-v','error','-i',p,'-f','f32le','-ac',str(ch),'-ar',str(SR),'-'],capture_output=True).stdout; a=np.frombuffer(r,np.float32).astype(float); return a if ch==1 else a.reshape(-1,ch)
def filt(x,kind,f,o=4): return sosfiltfilt(butter(o,np.array(f)/(SR/2),kind,output='sos'),x,axis=0)
def lp(x,f,o=4): return filt(x,'low',f,o)
def hp(x,f,o=2): return filt(x,'high',f,o)
def norm(x,p=.9): return x/(np.abs(x).max()+1e-9)*p
def rms(x,t): return x/(np.sqrt((x**2).mean())+1e-9)*t
def pitch(x,k): n=int(len(x)/k); return np.interp(np.linspace(0,len(x)-1,n),np.arange(len(x)),x)
def loopify(x,n,f=int(.6*SR)):                      # nahtlose Schleife mit Ueberblendung
    y=x[:n].copy(); t=np.linspace(0,1,f); y[:f]=x[n:n+f]*np.cos(t*np.pi/2)+x[:f]*np.sin(t*np.pi/2); return y
def save(name,x,br='96k'):
    x=np.clip(x,-1,1).astype(np.float32); ch=1 if x.ndim==1 else x.shape[1]
    subprocess.run([FF,'-v','error','-y','-f','f32le','-ar',str(SR),'-ac',str(ch),'-i','-','-c:a','libmp3lame','-b:a',br,OUT+name+'.mp3'],input=x.tobytes(),check=True)
    m=x if ch==1 else x.mean(1); S=np.abs(np.fft.rfft(m))**2; fr=np.fft.rfftfreq(len(m),1/SR); print(f'{name:9s} {len(m)/SR:5.2f}s schwerpunkt {int((S*fr).sum()/S.sum())} Hz  anteil>3k {S[fr>3000].sum()/S.sum():.3f}')
def saveloop(name,x): save(name,np.concatenate([x,x[:int(.4*SR)]]))
def trim(x,th=.05): 
    i=np.where(np.abs(x)>np.abs(x).max()*th)[0]; return x[max(0,i[0]-200):i[-1]+400]
steps=[norm(trim(load(f))) for f in sorted(glob.glob('x/*steps/*/*.flac'))]
wet=[norm(trim(load(f))) for f in sorted(glob.glob('x/9*/*/*.flac'))]; dry=[norm(trim(load(f))) for f in sorted(glob.glob('x/4-*/*/*.flac'))]
sw=[norm(trim(load(f))) for f in sorted(glob.glob('x/swishes/swishes/*.wav'))]
print('schritte',len(steps),[round(len(s)/SR,2) for s in steps[:6]],'wisch',[round(len(s)/SR,2) for s in sw])
def cloud(src,dur,rate,glen,pmin,pmax):              # Koerner echter Schneegeraeusche dicht ueberlagern
    out=np.zeros(int((dur+1)*SR))
    for _ in range(int(rate*dur)):
        s=src[rng.integers(len(src))]; g=int(glen*SR*rng.uniform(.6,1.4))
        if len(s)<=g+10: continue
        i=rng.integers(len(s)-g); x=pitch(s[i:i+g],rng.uniform(pmin,pmax)); x=x/(np.sqrt((x**2).mean())+.02)*np.hanning(len(x)); p=rng.integers(len(out)-len(x)); out[p:p+len(x)]+=x*rng.uniform(.4,1)
    return out
n=3*SR
c=cloud(steps,4,420,.09,.55,.95); c=lp(hp(c,140),3600,2); c*=1+.18*lp(rng.standard_normal(len(c)),7,2)*60; saveloop('carve',rms(loopify(c,n),.16))
g=cloud(steps,4,520,.16,.32,.5); g=lp(hp(g,70),1300,2); saveloop('glide',rms(loopify(g,n),.15))
w=load(glob.glob('wind1--*')[0]); w=lp(hp(w,60),1500,2); w=w[5*SR:]; saveloop('wind',rms(loopify(w,6*SR),.15))
# Rail: Board gleitet auf Box – dumpfes Rauschen mit Metall-/Kunststoffresonanzen
e=rng.standard_normal(4*SR); r=sum(a*filt(e,'band',(f*.93,f*1.07),2) for f,a in ((210,3.2),(395,2.4),(640,1.5),(1080,.7))); r+=.35*lp(cloud(steps,3,300,.06,.8,1.2)[:4*SR],2200)*.2; r*=1+.25*np.sin(2*np.pi*np.arange(len(r))/SR*23); saveloop('grind',rms(loopify(r,int(2.4*SR)),.17))
def env(n,a,d): t=np.arange(n)/SR; return np.minimum(t/a,1)*np.exp(-t/d)
def mixin(o,x,at,k): i=int(at*SR); m=min(len(x),len(o)-i); o[i:i+m]+=x[:m]*k
def boom(f0,f1,d,n): t=np.arange(n)/SR; f=f1+(f0-f1)*np.exp(-t/.05); return np.sin(2*np.pi*np.cumsum(f)/SR)*env(n,.003,d)
for k in range(3):
    o=np.zeros(int(.75*SR)); mixin(o,boom(105,48,.11,len(o)),0,.75); mixin(o,lp(pitch(wet[k*3%len(wet)],.62),2600),0,.8); mixin(o,lp(pitch(dry[k%len(dry)],.75),3000),.03,.5); s=lp(cloud(steps,.7,300,.07,.6,.9)[:len(o)],2600); mixin(o,rms(s,.3)*env(len(s),.01,.16),0,.35); save('land%d'%(k+1),norm(o,.85)*np.minimum(1,np.arange(len(o))[::-1]/2000))
o=np.zeros(int(.45*SR)); t=np.arange(len(o))/SR; mixin(o,(np.sin(2*np.pi*165*t)+.5*np.sin(2*np.pi*310*t)+.2*np.sin(2*np.pi*540*t))*np.exp(-t/.028),0,.6); mixin(o,lp(pitch(sw[5],.62),1700),.01,.55); mixin(o,lp(pitch(dry[1],.9),2400)*1,0,.35); save('pop',norm(o,.8))
o=np.zeros(int(1.7*SR)); 
for at,kk in ((0,1),(.28,.7),(.55,.6),(.8,.4),(1.05,.25)): mixin(o,boom(95,42,.12,int(.5*SR)),at,.7*kk); mixin(o,lp(pitch(wet[rng.integers(len(wet))],rng.uniform(.5,.7)),2400),at,.9*kk); mixin(o,lp(pitch(steps[rng.integers(len(steps))],.6),2400),at+.06,.6*kk)
s=lp(cloud(steps,1.6,260,.1,.5,.8)[:len(o)],2200); mixin(o,rms(s,.3)*env(len(s),.02,.5),0,.5); save('crash',norm(o,.9)*np.minimum(1,np.arange(len(o))[::-1]/6000))
for k,(i,p) in enumerate(((0,.55),(3,.6),(8,.5))): save('swish%d'%(k+1),norm(lp(hp(pitch(sw[i],p),90),1500,2),.7))
t=np.arange(int(.09*SR))/SR; save('tick',norm((np.sin(2*np.pi*240*t)+.4*np.sin(2*np.pi*480*t))*np.exp(-t/.014)*np.minimum(1,t/.001),.5))
a=load(glob.glob('applause*')[0]); cs=load(glob.glob('crowd*')[0]); oo=load(glob.glob('ooo*')[0]); L=int(4.5*SR); o=np.zeros(L); mixin(o,rms(lp(a[3*SR:3*SR+L],4200,2),.13),0,1); mixin(o,rms(lp(cs[:L],3000,2),.12),0,.8); mixin(o,rms(lp(oo,2500,2),.12),.0,.4); q=np.arange(L)/SR; save('cheer',norm(o*np.minimum(1,q/.35)*np.minimum(1,(L/SR-q)/2.2),.8))
# Tonart der Musik bestimmen, damit die Punkte-Klaenge dazu passen
m=load(glob.glob('black*')[0],2); mono=m.mean(1); print('musik',len(mono)/SR); N=16384; ch=np.zeros(12)
for i in range(10*SR,len(mono)-N,N*2):
    S=np.abs(np.fft.rfft(mono[i:i+N]*np.hanning(N))); f=np.fft.rfftfreq(N,1/SR); q=(f>110)&(f<1500); np.add.at(ch,np.round(12*np.log2(f[q]/440)+69).astype(int)%12,S[q])
print(dict(zip('C C# D D# E F F# G G# A A# B'.split(),(ch/ch.max()).round(2)))); np.save('chroma.npy',ch)
MA=np.array([6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88]); MI=np.array([6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17]); sc=[(np.corrcoef(np.roll(p,k),ch)[0,1],k,n_) for k in range(12) for p,n_ in ((MA,'dur'),(MI,'moll'))]; b=max(sc); print('tonart',b); root=b[1]; minor=b[2]=='moll'
penta=[0,3,7,10,12] if minor else [0,4,7,9,12]; base=57+(root-57)%12                 # A3..G#4
if base>62: base-=12
for k,iv in enumerate(penta):                       # weiches Marimba/E-Piano, hoechstens ~500 Hz Grundton
    f=440*2**((base+iv-69)/12); t=np.arange(int(.95*SR))/SR; x=np.sin(2*np.pi*f*t)*np.exp(-t/.24)+.35*np.sin(2*np.pi*f*2*t)*np.exp(-t/.12)+.10*np.sin(2*np.pi*f*4*t)*np.exp(-t/.03)+.5*np.sin(2*np.pi*f/2*t)*np.exp(-t/.2); x*=np.minimum(1,t/.004); d=int(.16*SR); y=x.copy(); y[d:]+=.25*x[:-d]; save('note%d'%(k+1),norm(y,.6)*np.minimum(1,np.arange(len(y))[::-1]/3000)); print('   grundton',round(f))
