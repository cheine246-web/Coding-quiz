# gescannter Felsblock -> kleines Netz + Textur
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
import bpy,numpy as np,struct,json,glob
OUT=__import__('os').path.dirname(__import__('os').path.abspath(__file__))+'/../../models/'
bpy.ops.wm.read_factory_settings(use_empty=True); parts=[];meta=[]
for n in ('rock_09','rock_07'):
    bpy.ops.import_scene.gltf(filepath=glob.glob(f'{n}/*.gltf')[0]); o=[x for x in bpy.context.selected_objects if x.type=='MESH'][0]; bpy.context.view_layer.objects.active=o
    m=o.modifiers.new('d','DECIMATE'); m.ratio=min(1,1500/len(o.data.polygons)); bpy.ops.object.modifier_apply(modifier='d'); me=o.data; me.transform(o.matrix_world); me.calc_loop_triangles()
    L=np.array([l for t in me.loop_triangles for l in t.loops]); vi=np.array([l.vertex_index for l in me.loops]); co=np.array([v.co[:] for v in me.vertices],np.float32); no=np.array([v.normal[:] for v in me.vertices],np.float32); uv=np.array([u.uv[:] for u in me.uv_layers[0].data],np.float32)
    key=np.concatenate([vi[:,None],np.round(uv*4096)],1); u,first,inv=np.unique(key,axis=0,return_index=True,return_inverse=True); inv=inv.ravel()
    p=co[vi[first]]; p=p-[(p[:,0].max()+p[:,0].min())/2,(p[:,1].max()+p[:,1].min())/2,p[:,2].min()]; p/=max(np.ptp(p[:,0]),np.ptp(p[:,1])); nn=no[vi[first]]
    f=lambda a:np.stack([a[:,0],a[:,2],-a[:,1]],-1).astype(np.float32); meta.append([len(p),len(L)]); parts+=[f(p).tobytes(),f(nn).tobytes(),np.stack([uv[first][:,0],uv[first][:,1]],-1).astype(np.float32).tobytes(),inv[L].astype(np.uint32).tobytes()]; print(n,meta[-1],np.ptp(p,axis=0))
h=json.dumps(meta).encode(); h+=b' '*(-len(h)%4); open(OUT+'rocks.bin','wb').write(struct.pack('<I',len(h))+h+b''.join(parts))
from PIL import Image
for i,n in enumerate(('rock_09','rock_07')):
    d=[g for g in glob.glob(f'{n}/textures/*') if 'diff' in g][0]; k=[g for g in glob.glob(f'{n}/textures/*') if 'nor' in g][0]
    Image.open(d).convert('RGB').resize((1024,1024),3).save(OUT+f'rock{i}.webp',quality=80); Image.open(k).convert('RGB').resize((1024,1024),3).save(OUT+f'rock{i}_n.webp',quality=84)
# Schnee: Farbe nur als Helligkeit (Graustufen, Mittel 0.5) + Normalen; Hoehe im Blau-Ersatz
from scipy.ndimage import gaussian_filter
for t,name in (('snow_02','snow'),('snow_01','powder')):
    n=np.asarray(Image.open(f'{t}/nor_gl.jpg').convert('RGB').resize((1024,1024),3)).astype(float); d=np.asarray(Image.open(f'{t}/Diffuse.jpg').convert('L').resize((1024,1024),3)).astype(float); d=d-gaussian_filter(d,60,mode='wrap'); d=np.clip(128+d/(d.std()+1e-6)*26,0,255); a=np.dstack([n[...,0],n[...,1],d]).astype('u1'); Image.fromarray(a).save(OUT+name+'.webp',quality=86); print(name,n.std((0,1)))
