"""Liest die CC0-Körperdaten von MakeHuman (npm-Paket ara3d-data, Ordner assets/)."""
import gzip, json, os, struct
import numpy as np
A = os.path.join(os.environ.get('MH_ASSETS', 'assets'), '')

def load(path):
    b = open(path, 'rb').read()
    if b[:2] == b'\x1f\x8b': b = gzip.decompress(b)
    assert b[:4] == b'MHP1'
    n = struct.unpack('<I', b[4:8])[0]
    return json.loads(b[8:8 + n]), b[8 + n:]

def arrays(path):
    h,d=load(A+path)
    out={}
    for a in h['arrays']:
        dt={'Uint32Array':'<u4','Uint8Array':'u1','Float32Array':'<f4','Uint16Array':'<u2'}[a['type']]
        out[a['name']]=np.frombuffer(d,dt,a['length'],a['offset']).copy()
    return h['meta'],out
class Body:
    def __init__(s, mix):
        s.meta,s.a=arrays('base.pack')
        s.pos=s.a['positions'].reshape(-1,3).astype(float)
        tm,ta=arrays('targets.pack')
        for name,w in mix.items():
            off,n,scale=tm['targets'][name]
            if n==0: continue
            i=np.cumsum(ta['idx'][off:off+n].astype(int))        # Indizes und Werte sind differenzkodiert
            def ax(c):
                raw=ta[c+'lo'][off:off+n].astype(np.int64)|(ta[c+'hi'][off:off+n].astype(np.int64)<<8)
                return (np.cumsum(raw)&65535).astype(np.uint16).astype(np.int16)*scale
            s.pos[i]+=np.stack([ax('x'),ax('y'),ax('z')],1)*w
        off=s.a['wOff']
        s.W=[(s.a['wBone'][off[v]:off[v+1]],s.a['wVal'][off[v]:off[v+1]]) for v in range(len(off)-1)]
    def joint(s,name): return s.pos[s.meta['joints'][name]].mean(0)
    def proxy(s,path):
        m,a=arrays(path)
        refs=a['refs'].reshape(-1,3); w=a['weights'].reshape(-1,3); o=a['offsets'].reshape(-1,3)
        sc=np.array([abs(s.pos[p][k]-s.pos[q][k])/d for k,(p,q,d) in enumerate(m['scale'])])
        P=(s.pos[refs]*w[:,:,None]).sum(1)+o*sc
        return m,a,P,refs,w
def tris(faceSizes,faceVerts,faceUVs):
    T=[];U=[];k=0
    for n in faceSizes.astype(int):
        v=faceVerts[k:k+n];u=faceUVs[k:k+n];k+=n
        for i in range(1,n-1): T.append((v[0],v[i],v[i+1]));U.append((u[0],u[i],u[i+1]))
    return np.array(T),np.array(U)
MALE={'macrodetails/caucasian-male-young':1,'macrodetails/universal-male-young-averagemuscle-averageweight':1,'macrodetails/proportions/male-young-averagemuscle-averageweight-idealproportions':0.6}
FEMALE={k.replace('male-young','female-young'):v for k,v in MALE.items()}
