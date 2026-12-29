import bpy,math,numpy as np,os
HERE=os.path.dirname(os.path.abspath(__file__))
NIGHT=bool(os.environ.get('GK_NIGHT')); YAW=49 if NIGHT else 0        # Nachtlevel: Blick 49 Grad weiter rechts, Mond vorn links
AZ=math.radians(14 if NIGHT else 113); EL=math.radians(22 if NIGHT else 33)          # Sonne: rechts vorn; Blender: +Y = Fahrtrichtung
SUN=(math.sin(AZ)*math.cos(EL),math.cos(AZ)*math.cos(EL),math.sin(EL))
SUN_E=3.4; SKY_K=0.62
def sky_image():
    p=HERE+'/sky_soft.exr'
    if not os.path.exists(p):
        im=bpy.data.images.load(HERE+'/autumn.hdr'); w,h=im.size
        a=np.empty(w*h*4,np.float32); im.pixels.foreach_get(a); a=a.reshape(h,w,4)
        lum=a[...,:3].max(-1); y,x=np.unravel_index(lum.argmax(),lum.shape); print('sun px',x/w,y/h,'max',lum.max(),'median',np.median(a[h//2:,:,:3],axis=(0,1)))
        cap=np.percentile(lum[h//2:],99.3); s=np.minimum(1,cap/np.maximum(lum,1e-6)); a[...,:3]*=s[...,None]
        want=0.25+0  # Sonne in Bildmitte schieben (u=.25 wird unten per Mapping auf Azimut gedreht)
        a=np.roll(a,int(round((0.5-x/w)*w)),axis=1)
        o=bpy.data.images.new('soft',w,h,float_buffer=True,alpha=False); o.pixels.foreach_set(a.ravel()); o.filepath_raw=p; o.file_format='OPEN_EXR'; o.save()
    return bpy.data.images.load(p,check_existing=True)
def setup(samples):
    s=bpy.context.scene; s.render.engine='CYCLES'; c=s.cycles; c.device='CPU'; c.samples=samples; c.use_denoising=True; c.denoiser='OPENIMAGEDENOISE'
    c.max_bounces=5; c.diffuse_bounces=3; c.transparent_max_bounces=24; c.use_adaptive_sampling=True; c.adaptive_threshold=.03; c.sample_clamp_indirect=6
    s.view_settings.view_transform='Raw'; s.render.use_persistent_data=True
    w=bpy.data.worlds.new('w'); s.world=w; w.use_nodes=True; n=w.node_tree.nodes; l=w.node_tree.links
    if NIGHT: n['Background'].inputs[0].default_value=(.16,.26,.50,1); n['Background'].inputs[1].default_value=.42
    e=n.new('ShaderNodeTexEnvironment'); e.image=sky_image(); m=n.new('ShaderNodeMapping'); t=n.new('ShaderNodeTexCoord')
    # Equirect-Mitte liegt in Blender bei Richtung +X?  -> Kalibrierung: Mitte = -Y ... siehe rot
    m.inputs['Rotation'].default_value[2]=ROT
    l.new(t.outputs['Generated'],m.inputs['Vector']); l.new(m.outputs[0],e.inputs[0]); 
    if not NIGHT: l.new(e.outputs[0],n['Background'].inputs[0]); n['Background'].inputs[1].default_value=SKY_K
    d=bpy.data.lights.new('sun','SUN'); d.energy=SUN_E; d.color=(.72,.84,1) if NIGHT else (1,.93,.82); d.angle=.012; o=bpy.data.objects.new('sun',d); bpy.context.collection.objects.link(o)
    from mathutils import Vector
    o.rotation_mode='QUATERNION'; o.rotation_quaternion=Vector(SUN).to_track_quat('Z','Y')
    return s
# Blender-Equirect: u = atan2(y,-x)/2pi+.5 -> Bildmitte u=.5 = Richtung -x... (atan2(0,+)=0 bei x<0)
# Gesucht: gedrehter Vektor von SUN zeigt auf Bildmitte. Winkel(SUN)=pi/2-AZ ; Ziel = pi
ROT=math.pi-(math.pi/2-AZ)
def img(p,cs='sRGB'):
    i=bpy.data.images.load(p,check_existing=True); i.colorspace_settings.name=cs; return i
