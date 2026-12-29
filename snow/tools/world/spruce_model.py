# Verschneite Fichte aus den gescannten Zweigen: Astquirle, unten breit, Aeste haengen
import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
import bpy,math,random,numpy as np
from mathutils import Vector,Matrix,Quaternion,noise
D=__file__.rsplit('/',1)[0]
def load():
    bpy.ops.wm.open_mainfile(filepath=D+'/fir_tree_01/fir_tree_01_1k.blend')
    tw={}
    for n in ('main_a','main_b','main_c','tip_a','tip_b','tip_c','tip_d'):
        o=bpy.data.objects['fir_tree_01_twig_'+n+'_LOD1']; tw[n]=o
    return tw
def build(tw,seed,H,R,dens=1.0,lod=False):
    rnd=random.Random(seed); parts=[]
    def add(name,m): parts.append((name,m))
    z=.45
    while z<H*.85:
        f=z/H; L=R*(1-f)**.86*(1+.16*math.sin(z*2.3+seed))+.12
        n=max(3,round((5+4*(1-f))*dens)); a0=rnd.random()*6.28
        for b in range(n):
            a=a0+b*6.283/n+rnd.uniform(-.3,.3); l=L*rnd.uniform(.72,1.12); droop=math.radians(8+26*(1-f)+rnd.uniform(-7,7)) if f<.86 else math.radians(-14)
            # Ast = Kette aus Zweigen nach aussen, seitlich gefaechert
            step=.52; k=0; r=.10
            while r<l:
                u=r/l; rest=l-r
                want=min(1.5,.42+rest*.8)
                nm=rnd.choice(('main_a','main_b','main_c') if want>.9 else ('tip_b','tip_d','tip_a'))
                size=dims[nm]; sc=want/size*rnd.uniform(.9,1.15)
                side=0 if k==0 or rest<.5 else rnd.choice((-1,1))*rnd.uniform(.25,.7)
                p=Vector((math.cos(a)*r,math.sin(a)*r,z-math.tan(droop)*r*(.75+.35*u)+.10*u*u*l))
                yaw=a+side
                m=Matrix.Translation(p)@Matrix.Rotation(yaw-math.pi/2,4,'Z')@Matrix.Rotation(-droop*rnd.uniform(.7,1.25)+rnd.uniform(-.1,.1),4,'X')@Matrix.Rotation(rnd.uniform(-.35,.35),4,'Y')@Matrix.Scale(sc,4)
                add(nm,m); r+=step*(.75 if side else .5); k+=1
        z+=(.17+.40*(1-f))/dens**.5
    for q in range(26):
        g=q/25; add(('tip_b','tip_d','main_b')[q%3],Matrix.Translation((0,0,H*(.82+.16*g)))@Matrix.Rotation(q*2.4,4,'Z')@Matrix.Rotation(math.radians(-4+72*g**1.6),4,'X')@Matrix.Scale((.60-.36*g)/dims[('tip_b','tip_d','main_b')[q%3]],4))
    return parts
dims={}
def realize(tw,parts,H,name):
    # alles zu einem Netz verbinden (numpy, schnell)
    dg=bpy.context.evaluated_depsgraph_get(); src={}
    for n,o in tw.items():
        me=o.data; me.calc_loop_triangles(); v=np.empty(len(me.vertices)*3,np.float32); me.vertices.foreach_get('co',v); t=np.empty(len(me.loop_triangles)*3,np.int32); me.loop_triangles.foreach_get('vertices',t); lt=np.empty(len(me.loop_triangles)*3,np.int32); me.loop_triangles.foreach_get('loops',lt)
        uv=np.empty(len(me.loops)*2,np.float32); me.uv_layers[0].data.foreach_get('uv',uv); src[n]=(v.reshape(-1,3),t,uv.reshape(-1,2)[lt])
    V=[];T=[];U=[];o=0
    for n,m in parts:
        v,t,uv=src[n]; M=np.array(m); V.append(v@M[:3,:3].T+M[:3,3]); T.append(t+o); U.append(uv); o+=len(v)
    V=np.concatenate(V);T=np.concatenate(T);U=np.concatenate(U)
    me=bpy.data.meshes.new(name); me.vertices.add(len(V)); me.vertices.foreach_set('co',V.astype(np.float32).ravel()); me.loops.add(len(T)); me.loops.foreach_set('vertex_index',T.astype(np.int32)); me.polygons.add(len(T)//3); me.polygons.foreach_set('loop_start',np.arange(0,len(T),3,dtype=np.int32)); 
    me.uv_layers.new(name='UVMap').data.foreach_set('uv',U.astype(np.float32).ravel()); me.update(calc_edges=True); me.materials.append(bpy.data.materials['fir_tree_01_twig'])
    ob=bpy.data.objects.new(name,me); bpy.context.collection.objects.link(ob); print(name,'dreiecke',len(T)//3,'zweige',len(parts)); return ob
