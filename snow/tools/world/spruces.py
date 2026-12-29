import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
import spruce_model as spruce; from spruce_model import *; from common import *
OUT=sys.argv[1]; VIEWS=int(sys.argv[2]); PX=int(sys.argv[3]); SPP=int(sys.argv[4]); which=[int(c) for c in sys.argv[5].split(',')]; only=range(VIEWS) if len(sys.argv)<7 else [int(c) for c in sys.argv[6].split(',')]
tw=load()
for n,o in tw.items(): spruce.dims[n]=max(c[1] for c in o.bound_box)
SPEC=[(3,9.6,1.72,1.15),(8,8.0,1.5,1.2),(21,10.6,1.8,1.1)]
trees={i:realize(tw,build(tw,*SPEC[i]),SPEC[i][1],'s%d'%i) for i in which}
for o in list(bpy.data.objects):
    if o not in trees.values(): bpy.data.objects.remove(o)
s=setup(SPP); s.render.film_transparent=True; s.cycles.transparent_max_bounces=40
m=bpy.data.materials['fir_tree_01_twig']; nt=m.node_tree; n=nt.nodes; l=nt.links
out=[x for x in n if x.type=='OUTPUT_MATERIAL'][0]; src=out.inputs['Surface'].links[0].from_socket
al=[x for x in n if x.type=='TEX_IMAGE' and x.image and 'alpha' in x.image.name.lower()]; al=al[0].outputs[0] if al else [x for x in n if x.type=='BSDF_PRINCIPLED'][0].inputs['Alpha'].links[0].from_socket
def M(op,a,b,c=None):
    x=n.new('ShaderNodeMath'); x.operation=op
    for i,v in enumerate((a,b,c)):
        if v is None: continue
        if isinstance(v,(int,float)): x.inputs[i].default_value=v
        else: l.new(v,x.inputs[i])
    return x.outputs[0]
geo=n.new('ShaderNodeNewGeometry'); no=n.new('ShaderNodeTexNoise'); no.inputs['Scale'].default_value=1.5; no.inputs['Detail'].default_value=6; no.inputs['Roughness'].default_value=.6; l.new(geo.outputs['Position'],no.inputs['Vector'])
fine=n.new('ShaderNodeTexNoise'); fine.inputs['Scale'].default_value=9; fine.inputs['Detail'].default_value=3; l.new(geo.outputs['Position'],fine.inputs['Vector'])
snowf=M('MULTIPLY_ADD',fine.outputs[0],.5,no.outputs[0]); mr=n.new('ShaderNodeMapRange'); mr.interpolation_type='SMOOTHSTEP'; mr.inputs[1].default_value=.745; mr.inputs[2].default_value=.84; l.new(snowf,mr.inputs[0])
sd=n.new('ShaderNodeBsdfDiffuse'); sd.inputs[0].default_value=(.88,.905,.95,1); tr=n.new('ShaderNodeBsdfTransparent')
sm=n.new('ShaderNodeMixShader'); l.new(al,sm.inputs[0]); l.new(tr.outputs[0],sm.inputs[1]); l.new(sd.outputs[0],sm.inputs[2])
f=n.new('ShaderNodeMixShader'); l.new(M('MULTIPLY',mr.outputs[0],.82),f.inputs[0]); l.new(src,f.inputs[1]); l.new(sm.outputs[0],f.inputs[2]); l.new(f.outputs[0],out.inputs['Surface'])
# Schneepolster: dieselben Zweige leicht angehoben
sh=m.copy(); nt2=sh.node_tree; o2=[x for x in nt2.nodes if x.type=='OUTPUT_MATERIAL'][0]; f2=o2.inputs['Surface'].links[0].from_node
fac2=f2.inputs[0].links[0].from_node; fac2.inputs[1].default_value=1.0
for lk in list(f2.inputs[1].links): nt2.links.remove(lk)
t2=nt2.nodes.new('ShaderNodeBsdfTransparent'); nt2.links.new(t2.outputs[0],f2.inputs[1])
grp={}
for i,o in trees.items():
    grp[i]=[o]
    for dz in (.035,.07):
        c=o.copy(); c.data=o.data.copy(); c.location.z+=dz; bpy.context.collection.objects.link(c); c.data.materials[0]=sh; grp[i].append(c)
    me=bpy.data.meshes.new('trunk'); H=SPEC[i][1]; k=10; vs=[(math.cos(j/k*6.28)*r,math.sin(j/k*6.28)*r,z) for z,r in ((-.2,.20),(H*.5,.10),(H*.97,.015)) for j in range(k)]; me.from_pydata(vs,[],[(a*k+j,a*k+(j+1)%k,(a+1)*k+(j+1)%k,(a+1)*k+j) for a in range(2) for j in range(k)]); tm=bpy.data.materials.new('tr'); tm.use_nodes=True; tm.node_tree.nodes['Principled BSDF'].inputs[0].default_value=(.05,.035,.025,1); me.materials.append(tm); t=bpy.data.objects.new('trunk',me); bpy.context.collection.objects.link(t); grp[i].append(t)
bpy.ops.mesh.primitive_plane_add(size=120,location=(0,0,0)); g=bpy.context.object; g.visible_camera=False
gm=bpy.data.materials.new('g'); gm.use_nodes=True; gm.node_tree.nodes['Principled BSDF'].inputs[0].default_value=(.86,.88,.92,1); g.data.materials.append(gm)
cam=bpy.data.objects.new('c',bpy.data.cameras.new('c')); bpy.context.collection.objects.link(cam); s.camera=cam; cam.data.type='ORTHO'; cam.data.clip_end=200
s.render.resolution_x=round(PX*.4); s.render.resolution_y=PX; s.render.image_settings.file_format='OPEN_EXR'; s.render.image_settings.color_mode='RGBA'; s.render.image_settings.color_depth='16'
for i in trees:
    for j,gr in grp.items():
        for o in gr: o.hide_render=(j!=i)
    H=SPEC[i][1]; size=H*1.04; cam.data.ortho_scale=size
    for k in only:
        a=2*math.pi*k/VIEWS; e=math.radians(6); d=Vector((math.sin(a)*math.cos(e),math.cos(a)*math.cos(e),-math.sin(e)))
        cam.location=Vector((0,0,size/2-.015*H))-d*60; cam.rotation_mode='QUATERNION'; cam.rotation_quaternion=d.to_track_quat('-Z','Y')
        s.render.filepath=f'{OUT}/s{i}_{k:02d}.exr'; bpy.ops.render.render(write_still=True)
