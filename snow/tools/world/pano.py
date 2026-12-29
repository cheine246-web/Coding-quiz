import sys; sys.path.insert(0,__file__.rsplit('/',1)[0])
import bpy,math,numpy as np
from common import *
OUT=sys.argv[1]; W=int(sys.argv[2]); SPP=int(sys.argv[3]); LO=float(sys.argv[4]); HI=float(sys.argv[5]); NT=int(sys.argv[6]); STEP=int(sys.argv[7])
bpy.ops.wm.read_factory_settings(use_empty=True); s=setup(SPP); s.render.film_transparent=True
h=np.load(HERE+'/mtn.npy')[::STEP,::STEP].astype(np.float32); N=h.shape[0]; C=8.0*STEP
yy,xx=np.mgrid[0:N,0:N].astype(np.float32); xx=(xx-N/2)*C; yy=(yy-N/2)*C
R2=xx**2+yy**2; VS=1.25; h=60+(h-60)*VS; h=h-R2/(2*6.4e6)*.86
co=np.stack([xx,yy,h],-1).reshape(-1,3); i=np.arange(N*N).reshape(N,N); q=np.stack([i[:-1,:-1],i[:-1,1:],i[1:,1:],i[1:,:-1]],-1).reshape(-1,4)
me=bpy.data.meshes.new('m'); me.vertices.add(len(co)); me.vertices.foreach_set('co',co.ravel()); me.loops.add(q.size); me.loops.foreach_set('vertex_index',q.ravel().astype(np.int32)); me.polygons.add(len(q)); me.polygons.foreach_set('loop_start',np.arange(0,q.size,4,dtype=np.int32)); me.polygons.foreach_set('use_smooth',np.ones(len(q),bool)); me.update(calc_edges=True)
o=bpy.data.objects.new('m',me); bpy.context.collection.objects.link(o)
m=bpy.data.materials.new('mtn'); m.use_nodes=True; n=m.node_tree.nodes; l=m.node_tree.links; bs=n['Principled BSDF']; bs.inputs['Roughness'].default_value=.9; bs.inputs['Specular IOR Level'].default_value=.1
def nd(t,**k):
    x=n.new(t)
    for a,b in k.items(): setattr(x,a,b)
    return x
def math_(op,a,b=None,c=None):
    x=nd('ShaderNodeMath',operation=op)
    for i_,v in enumerate((a,b,c)):
        if v is None: continue
        if isinstance(v,(int,float)): x.inputs[i_].default_value=v
        else: l.new(v,x.inputs[i_])
    return x.outputs[0]
geo=nd('ShaderNodeNewGeometry'); pos=geo.outputs['Position']
def mapv(sc):
    x=nd('ShaderNodeMapping'); x.inputs['Scale'].default_value=sc; l.new(pos,x.inputs['Vector']); return x.outputs[0]
def tex(i_,vec): x=nd('ShaderNodeTexImage',image=i_,projection='BOX',projection_blend=.3); l.new(vec,x.inputs[0]); return x.outputs[0]
def noise_(scale,det,vec=pos): x=nd('ShaderNodeTexNoise'); x.inputs['Scale'].default_value=scale; x.inputs['Detail'].default_value=det; x.inputs['Roughness'].default_value=.62; l.new(vec,x.inputs['Vector']); return x.outputs[0]
disp=img(HERE+'/rocky_terrain_02/Displacement.jpg','Non-Color'); diff=img(HERE+'/rocky_terrain_02/Diffuse.jpg')
d1=tex(disp,mapv((1/420,)*3)); d2=tex(disp,mapv((1/95,)*3)); strata=noise_(1,8,mapv((.0035,.0035,.03)))
hgt=math_('ADD',math_('MULTIPLY',d1,34),math_('ADD',math_('MULTIPLY',d2,8),math_('MULTIPLY',strata,13)))
bump=nd('ShaderNodeBump'); bump.inputs['Strength'].default_value=1; bump.inputs['Distance'].default_value=1; l.new(hgt,bump.inputs['Height'])
sepB=nd('ShaderNodeSeparateXYZ'); l.new(bump.outputs[0],sepB.inputs[0]); sepN=nd('ShaderNodeSeparateXYZ'); l.new(geo.outputs['Normal'],sepN.inputs[0]); sepP=nd('ShaderNodeSeparateXYZ'); l.new(pos,sepP.inputs[0])
f=math_('ADD',math_('MULTIPLY',sepN.outputs[2],.62),math_('MULTIPLY',sepB.outputs[2],.38)); f=math_('MULTIPLY_ADD',noise_(.006,8),.16,f)
snow=nd('ShaderNodeMapRange',interpolation_type='SMOOTHSTEP'); snow.inputs[1].default_value=.65; snow.inputs[2].default_value=.745; l.new(f,snow.inputs[0]); snow=snow.outputs[0]
rock=nd('ShaderNodeMix',data_type='RGBA',blend_type='MULTIPLY'); rock.inputs[0].default_value=.75; l.new(tex(diff,mapv((1/260,)*3)),rock.inputs[6])
ramp=nd('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position=.3; ramp.color_ramp.elements[0].color=(.30,.31,.35,1); ramp.color_ramp.elements[1].position=.72; ramp.color_ramp.elements[1].color=(1.0,.93,.86,1); l.new(strata,ramp.inputs[0]); l.new(ramp.outputs[0],rock.inputs[7])
hs=nd('ShaderNodeHueSaturation'); hs.inputs['Saturation'].default_value=.35; hs.inputs['Value'].default_value=1.15; l.new(rock.outputs[2],hs.inputs['Color'])
mix=nd('ShaderNodeMix',data_type='RGBA'); l.new(snow,mix.inputs[0]); l.new(hs.outputs[0],mix.inputs[6]); mix.inputs[7].default_value=(.86,.88,.92,1); l.new(mix.outputs[2],bs.inputs['Base Color'])
# Schnee glaettet: dort weniger Relief
b2=nd('ShaderNodeBump'); b2.inputs['Distance'].default_value=1; l.new(math_('SUBTRACT',1.0,math_('MULTIPLY',snow,.80)),b2.inputs['Strength']); l.new(hgt,b2.inputs['Height']); l.new(b2.outputs[0],bs.inputs['Normal'])
me.materials.append(m)
# ---------- Wald ----------
if NT:
    from scipy.ndimage import gaussian_filter,map_coordinates
    rng=np.random.default_rng(5); H0=np.load(HERE+'/mtn.npy'); H0=60+(H0-60)*1.25; gy,gx=np.gradient(gaussian_filter(H0,1.5),8.0); sl=np.hypot(gx,gy)
    nz=gaussian_filter(rng.standard_normal(H0.shape),14); nz/=nz.std(); nf=gaussian_filter(rng.standard_normal(H0.shape),4); nf/=nf.std()
    M=NT*3; r=250+np.sqrt(rng.random(M))*5600; a=rng.random(M)*2*np.pi; px,py=r*np.sin(a),r*np.cos(a); ij=(py/8+1024,px/8+1024)
    z=map_coordinates(H0,ij,order=1); S_=map_coordinates(sl,ij,order=1); Z=map_coordinates(nz,ij,order=1)+.6*map_coordinates(nf,ij,order=1)
    pz=np.clip((820+Z*190-z)/260,0,1)*np.clip((1.25-S_)/.3,0,1)*np.clip((Z+1.15)/.5,.02,1); ok=rng.random(M)<pz; px,py,z=px[ok][:NT],py[ok][:NT],z[ok][:NT]; z=z-(px**2+py**2)/(2*6.4e6)*.86; print('baeume',len(px))
    sp=bpy.data.materials.new('sp'); sp.use_nodes=True; sn=sp.node_tree.nodes; sll=sp.node_tree.links; sb=sn['Principled BSDF']; sb.inputs['Roughness'].default_value=1; sb.inputs['Specular IOR Level'].default_value=0
    ge=sn.new('ShaderNodeNewGeometry'); se=sn.new('ShaderNodeSeparateXYZ'); sll.new(ge.outputs['True Normal'],se.inputs[0]); rp=sn.new('ShaderNodeValToRGB'); rp.color_ramp.elements[0].position=.50; rp.color_ramp.elements[0].color=(.018,.032,.022,1); rp.color_ramp.elements[1].position=.72; rp.color_ramp.elements[1].color=(.55,.60,.66,1); sll.new(se.outputs[2],rp.inputs[0]); sll.new(rp.outputs[0],sb.inputs['Base Color'])
    for v in range(3):
        rg=np.random.default_rng(v); vs=[];fs=[]
        for t in range(9):
            zf=t/9; rad=(1-zf)**.9*(2.5+.3*v); z0=1+zf*(15+v); k=9
            ring=[(math.cos(j/k*6.28+t)*rad*rg.uniform(.65,1.2),math.sin(j/k*6.28+t)*rad*rg.uniform(.65,1.2),z0-rg.uniform(.2,1.1)) for j in range(k)]; b=len(vs); vs+=ring+[(0,0,z0+2.6)]; fs+=[(b+j,b+(j+1)%k,b+k) for j in range(k)]
        tm=bpy.data.meshes.new('t%d'%v); tm.from_pydata(vs,[],fs); tm.materials.append(sp); to=bpy.data.objects.new('t%d'%v,tm); bpy.context.collection.objects.link(to)
        sel=slice(v,None,3); cnt=len(px[sel]); ca=np.cos(rng.random(cnt)*6.28); sa=np.sqrt(1-ca**2); k=np.sqrt(rng.uniform(.5,1.5,cnt))
        tri=np.array([[1,0],[-.5,.866],[-.5,-.866]])*.877          # Flaeche 1 -> Skalierung 1
        P=np.stack([np.stack([px[sel]+(t_[0]*ca-t_[1]*sa)*k,py[sel]+(t_[0]*sa+t_[1]*ca)*k,z[sel]-.6],-1) for t_ in tri],1).reshape(-1,3).astype(np.float32)
        pm=bpy.data.meshes.new('p%d'%v); pm.vertices.add(len(P)); pm.vertices.foreach_set('co',P.ravel()); pm.loops.add(len(P)); pm.loops.foreach_set('vertex_index',np.arange(len(P),dtype=np.int32)); pm.polygons.add(cnt); pm.polygons.foreach_set('loop_start',np.arange(0,len(P),3,dtype=np.int32)); pm.update(calc_edges=True)
        po=bpy.data.objects.new('p%d'%v,pm); bpy.context.collection.objects.link(po); to.parent=po; po.instance_type='FACES'; po.use_instance_faces_scale=True; po.show_instancer_for_render=False
cd=bpy.data.cameras.new('c'); cam=bpy.data.objects.new('c',cd); bpy.context.collection.objects.link(cam); s.camera=cam; cd.type='PANO'; cd.clip_end=30000
cd.panorama_type='EQUIRECTANGULAR'; cd.latitude_min=math.radians(LO); cd.latitude_max=math.radians(HI)
cam.location=(0,0,float(sys.argv[8]) if len(sys.argv)>8 else 560); cam.rotation_euler=(math.pi/2,0,-math.radians(YAW))      # Bildmitte = +Y
s.render.resolution_x=W; s.render.resolution_y=round(W*(HI-LO)/360); vl=s.view_layers[0]; vl.use_pass_z=True
s.render.image_settings.media_type='MULTI_LAYER_IMAGE' if hasattr(s.render.image_settings,'media_type') else 'IMAGE'; s.render.image_settings.file_format='OPEN_EXR_MULTILAYER'; s.render.image_settings.color_depth='32'
s.render.filepath=OUT; bpy.ops.render.render(write_still=True)
