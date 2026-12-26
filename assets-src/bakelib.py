import bpy, bmesh, os, time
from mathutils import Vector
from lib import *

def gpu_cycles(samples=4):
    sc=bpy.context.scene; sc.render.engine='CYCLES'
    try:
        prefs=bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type='METAL'; prefs.get_devices()
        for dv in prefs.devices: dv.use=True
        sc.cycles.device='GPU'
    except Exception as ex: print('gpu fail',ex)
    sc.cycles.samples=samples

def remove_small_parts(o,frac=0.002):
    bm=bmesh.new(); bm.from_mesh(o.data); bm.verts.ensure_lookup_table()
    seen=set(); parts=[]
    for v in bm.verts:
        if v.index in seen: continue
        st=[v]; seen.add(v.index); vs=[]
        while st:
            x=st.pop(); vs.append(x)
            for e in x.link_edges:
                y=e.other_vert(x)
                if y.index not in seen: seen.add(y.index); st.append(y)
        parts.append(vs)
    N=len(bm.verts); kill=[]
    for vs in parts:
        if len(vs)<N*frac: kill+=vs
    bmesh.ops.delete(bm,geom=kill,context='VERTS')
    bm.to_mesh(o.data); bm.free()
    print('removed small parts verts',len(kill))

def decimate(o,target):
    cur=tris([o]); r=min(1.0,target/cur)
    m=o.modifiers.new('dec','DECIMATE'); m.decimate_type='COLLAPSE'; m.ratio=r; m.use_collapse_triangulate=True
    bpy.context.view_layer.objects.active=o
    bpy.ops.object.modifier_apply(modifier='dec')
    print('decimated',cur,'->',tris([o]))

def unwrap(o,margin=0.003):
    me=o.data
    while me.uv_layers: me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='UVMap')
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=1.15,island_margin=margin,area_weight=0.0,correct_aspect=True,scale_to_bounds=False)
    try: bpy.ops.uv.pack_islands(rotate=True,margin=margin)
    except Exception as ex: print('pack fail',ex)
    bpy.ops.object.mode_set(mode='OBJECT')

def _bake(high,low,img,btype,size,**kw):
    mat=low.active_material; nt=mat.node_tree
    n=nt.nodes.new('ShaderNodeTexImage'); n.image=img
    for x in nt.nodes: x.select=False
    n.select=True; nt.nodes.active=n
    bpy.ops.object.select_all(action='DESELECT'); high.select_set(True); low.select_set(True)
    bpy.context.view_layer.objects.active=low
    t=time.time()
    bpy.ops.object.bake(type=btype,use_selected_to_active=True,cage_extrusion=size*0.004,max_ray_distance=size*0.03,margin=16,**kw)
    print('bake',btype,round(time.time()-t,1))
    nt.nodes.remove(n)

def save_img(img,path,quality=90):
    sc=bpy.context.scene
    s=sc.render.image_settings; s.file_format='JPEG'; s.quality=quality; s.color_mode='RGB'
    img.save_render(path,scene=sc)
    im=bpy.data.images.load(path); return im

def bake_set(high,low,res,prefix):
    """high: object with poly haven material (diffuse, arm, normal). low: new uvs. returns material for low with baked maps."""
    gpu_cycles(4)
    mn,mx=bbox([high]); size=(mx-mn).length
    srcmat=high.active_material
    # low gets temp material
    tmp=bpy.data.materials.new('__tmp'); tmp.use_nodes=True
    low.data.materials.clear(); low.data.materials.append(tmp)
    sc=bpy.context.scene
    sc.view_settings.view_transform='Standard'
    # diffuse
    dimg=bpy.data.images.new(prefix+'_diff',res,res); dimg.colorspace_settings.name='sRGB'
    _bake(high,low,dimg,'DIFFUSE',size,pass_filter={'COLOR'})
    # normal
    nimg=bpy.data.images.new(prefix+'_nor',res,res); nimg.colorspace_settings.name='Non-Color'
    _bake(high,low,nimg,'NORMAL',size,normal_space='TANGENT')
    # arm via emission on a copy of high material
    arm=None
    for nd in srcmat.node_tree.nodes:
        if nd.type=='SEPARATE_COLOR' and nd.inputs[0].links: arm=nd.inputs[0].links[0].from_node.image
    hm=srcmat.copy(); high.data.materials[0]=hm
    nt=hm.node_tree
    for nd in list(nt.nodes):
        if nd.type=='OUTPUT_MATERIAL': out=nd
    tx=nt.nodes.new('ShaderNodeTexImage'); tx.image=arm
    # keep same uv as other tex nodes
    em=nt.nodes.new('ShaderNodeEmission'); nt.links.new(tx.outputs[0],em.inputs[0])
    nt.links.new(em.outputs[0],out.inputs[0])
    aimg=bpy.data.images.new(prefix+'_arm',res,res); aimg.colorspace_settings.name='Non-Color'
    _bake(high,low,aimg,'EMIT',size)
    high.data.materials[0]=srcmat
    W=ROOT+'/assets-src/bake'; os.makedirs(W,exist_ok=True)
    sc.view_settings.view_transform='Standard'
    D=save_img(dimg,f'{W}/{prefix}_diff.jpg',90)
    sc.display_settings.display_device='sRGB'
    # non-color: save with no view transform: use image.save to keep raw
    for im,p in ((nimg,f'{W}/{prefix}_nor.jpg'),(aimg,f'{W}/{prefix}_arm.jpg')):
        im.filepath_raw=p; im.file_format='JPEG'; im.save()
    N=bpy.data.images.load(f'{W}/{prefix}_nor.jpg'); N.colorspace_settings.name='Non-Color'
    A=bpy.data.images.load(f'{W}/{prefix}_arm.jpg'); A.colorspace_settings.name='Non-Color'
    D=bpy.data.images.load(f'{W}/{prefix}_diff.jpg') if D is None else D
    fm=make_pbr(prefix,D,A,N)
    low.data.materials.clear(); low.data.materials.append(fm)
    bpy.data.materials.remove(tmp)
    return fm
