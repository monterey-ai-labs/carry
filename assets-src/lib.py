import bpy, bmesh, math, os, sys
from mathutils import Vector, Matrix
HOME=os.path.expanduser('~')
ROOT=HOME+'/carry-golf'
MODELS=ROOT+'/public/assets/models'
OUT=ROOT+'/public/assets/glb'
PREV=ROOT+'/assets-src/previews'
HDRI=ROOT+'/public/assets/hdri/kloofendal_48d_partly_cloudy_puresky_4k.hdr'

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def import_gltf(path):
    before=set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    return [o for o in bpy.data.objects if o not in before]

def tris(objs):
    n=0
    for o in objs:
        if o.type!='MESH': continue
        for p in o.data.polygons: n+=len(p.vertices)-2
    return n

def bbox(objs):
    pts=[]
    for o in objs:
        if o.type!='MESH': continue
        for c in o.bound_box: pts.append(o.matrix_world@Vector(c))
    mn=Vector([min(p[i] for p in pts) for i in range(3)])
    mx=Vector([max(p[i] for p in pts) for i in range(3)])
    return mn,mx

def apply_all(objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]
    bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)

def origin_base_center(objs):
    """move geometry so bbox base centre is at world origin (Blender Z-up)."""
    mn,mx=bbox(objs)
    off=Vector(((mn.x+mx.x)/2,(mn.y+mx.y)/2,mn.z))
    for o in objs:
        if o.type=='MESH':
            o.data.transform(Matrix.Translation(-(o.matrix_world.inverted().to_3x3()@off)))
    return off

def export_glb(objs,name,extra=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active=objs[0]
    path=OUT+'/'+name+'.glb'
    kw=dict(filepath=path,export_format='GLB',use_selection=True,export_apply=True,
            export_yup=True,export_texcoords=True,export_normals=True,export_tangents=False,
            export_materials='EXPORT',export_image_format='AUTO',export_jpeg_quality=90,export_animations=False,
            export_skins=False,export_morph=False,export_cameras=False,export_lights=False)
    if extra: kw.update(extra)
    bpy.ops.export_scene.gltf(**kw)
    return path

def setup_world(strength=1.0,sun=True,sun_energy=4.0,sun_dir=(50,0,140)):
    sc=bpy.context.scene
    w=bpy.data.worlds.new('W'); sc.world=w; w.use_nodes=True
    nt=w.node_tree; nt.nodes.clear()
    env=nt.nodes.new('ShaderNodeTexEnvironment'); env.image=bpy.data.images.load(HDRI)
    bg=nt.nodes.new('ShaderNodeBackground'); bg.inputs[1].default_value=strength
    out=nt.nodes.new('ShaderNodeOutputWorld')
    nt.links.new(env.outputs[0],bg.inputs[0]); nt.links.new(bg.outputs[0],out.inputs[0])
    if sun:
        L=bpy.data.lights.new('Sun','SUN'); L.energy=sun_energy; L.angle=math.radians(1.0)
        L.color=(1.0,0.96,0.9)
        so=bpy.data.objects.new('Sun',L); sc.collection.objects.link(so)
        so.rotation_euler=[math.radians(a) for a in sun_dir]

def ground(size=200,color=(0.32,0.30,0.25,1),z=0.0):
    bpy.ops.mesh.primitive_plane_add(size=size,location=(0,0,z))
    g=bpy.context.active_object; g.name='__ground'
    m=bpy.data.materials.new('__groundmat'); m.use_nodes=True
    b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=color; b.inputs['Roughness'].default_value=0.9
    g.data.materials.append(m)
    return g

def render(objs,png,res=768,engine='EEVEE',elev=22,azim=35,fill=1.15,samples=64,target=None,dist_scale=None):
    sc=bpy.context.scene
    mn,mx=bbox(objs)
    c=(mn+mx)/2 if target is None else Vector(target)
    size=(mx-mn).length
    cam=bpy.data.cameras.new('C'); cam.lens=50; cam.clip_start=0.001; cam.clip_end=10000
    co=bpy.data.objects.new('C',cam); sc.collection.objects.link(co); sc.camera=co
    d=size*fill*1.9 if dist_scale is None else dist_scale
    e=math.radians(elev); a=math.radians(azim)
    co.location=c+Vector((math.cos(e)*math.sin(a),-math.cos(e)*math.cos(a),math.sin(e)))*d
    co.rotation_euler=(c-co.location).to_track_quat('-Z','Y').to_euler()
    sc.render.resolution_x=res; sc.render.resolution_y=res
    if engine=='CYCLES':
        sc.render.engine='CYCLES'; sc.cycles.samples=samples; sc.cycles.use_denoising=True
        try:
            prefs=bpy.context.preferences.addons['cycles'].preferences
            prefs.compute_device_type='METAL'; prefs.get_devices()
            for dv in prefs.devices: dv.use=True
            sc.cycles.device='GPU'
        except Exception as ex: print('gpu fail',ex)
    else:
        sc.render.engine='BLENDER_EEVEE'
        try: sc.eevee.taa_render_samples=samples
        except: pass
    sc.view_settings.view_transform='AgX'
    sc.view_settings.look='None'
    sc.render.filepath=png
    bpy.ops.render.render(write_still=True)
    bpy.data.objects.remove(co)

def gltf_out_group():
    g=bpy.data.node_groups.get('glTF Material Output')
    if g: return g
    g=bpy.data.node_groups.new('glTF Material Output','ShaderNodeTree')
    g.interface.new_socket('Occlusion',in_out='INPUT',socket_type='NodeSocketFloat')
    g.interface.new_socket('Thickness',in_out='INPUT',socket_type='NodeSocketFloat')
    return g

def make_pbr(name,diff=None,arm=None,nor=None,color=(0.8,0.8,0.8,1),rough=0.6,metal=0.0,alpha_clip=None,double=False,nor_strength=1.0,use_ao=True,rough_img=None):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree
    b=nt.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value=color; b.inputs['Roughness'].default_value=rough; b.inputs['Metallic'].default_value=metal
    if diff is not None:
        t=nt.nodes.new('ShaderNodeTexImage'); t.image=diff; nt.links.new(t.outputs['Color'],b.inputs['Base Color'])
        if alpha_clip is not None:
            alpha_clip_link(nt,t.outputs['Alpha'],b.inputs['Alpha'],alpha_clip)
            try: m.surface_render_method='DITHERED'
            except: pass
    if arm is not None:
        t=nt.nodes.new('ShaderNodeTexImage'); t.image=arm; t.image.colorspace_settings.name='Non-Color'
        s=nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(t.outputs['Color'],s.inputs[0])
        nt.links.new(s.outputs['Green'],b.inputs['Roughness']); nt.links.new(s.outputs['Blue'],b.inputs['Metallic'])
        if use_ao:
            g=nt.nodes.new('ShaderNodeGroup'); g.node_tree=gltf_out_group()
            nt.links.new(s.outputs['Red'],g.inputs['Occlusion'])
    elif rough_img is not None:
        t=nt.nodes.new('ShaderNodeTexImage'); t.image=rough_img; t.image.colorspace_settings.name='Non-Color'
        nt.links.new(t.outputs['Color'],b.inputs['Roughness'])
    if nor is not None:
        t=nt.nodes.new('ShaderNodeTexImage'); t.image=nor; t.image.colorspace_settings.name='Non-Color'
        n=nt.nodes.new('ShaderNodeNormalMap'); n.inputs['Strength'].default_value=nor_strength
        nt.links.new(t.outputs['Color'],n.inputs['Color']); nt.links.new(n.outputs['Normal'],b.inputs['Normal'])
    m.use_backface_culling=not double
    return m

def alpha_clip_link(nt,src,dst,cutoff=0.5):
    lt=nt.nodes.new('ShaderNodeMath'); lt.operation='LESS_THAN'; lt.inputs[1].default_value=cutoff
    sb=nt.nodes.new('ShaderNodeMath'); sb.operation='SUBTRACT'; sb.inputs[0].default_value=1.0
    nt.links.new(src,lt.inputs[0]); nt.links.new(lt.outputs[0],sb.inputs[1]); nt.links.new(sb.outputs[0],dst)

def preview_views(objs,name,views,engine='EEVEE',ground_color=(0.16,0.2,0.1,1),hide=()):
    """views: list of (tag,elev,azim,fill[,target]) ; renders into PREV/name_tag.png"""
    for o in hide: o.hide_render=True
    if not bpy.data.objects.get('Sun'): setup_world()
    if not bpy.data.objects.get('__ground'): ground(color=ground_color)
    for v in views:
        tag,el,az,fi=v[:4]; tg=v[4] if len(v)>4 else None
        render(objs,f'{PREV}/{name}{tag}.png',elev=el,azim=az,fill=fi,engine=engine,target=tg)
    for o in hide: o.hide_render=False
