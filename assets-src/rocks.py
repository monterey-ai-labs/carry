import sys; sys.path.insert(0,'assets-src')
from lib import *
from bakelib import *
args=sys.argv[sys.argv.index('--')+1:]
name=args[0]; T0=int(args[1]) if len(args)>1 else 16000; T1=int(args[2]) if len(args)>2 else 2500
reset()
objs=[o for o in import_gltf(f'{MODELS}/{name}/{name}.gltf') if o.type=='MESH']
apply_all(objs); high=objs[0]
import bmesh
bm=bmesh.new(); bm.from_mesh(high.data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=0.0001); bm.to_mesh(high.data); bm.free()
origin_base_center([high])
out={}
for lod,T,res in ((0,T0,2048),(1,T1,1024)):
    low=high.copy(); low.data=high.data.copy(); bpy.context.scene.collection.objects.link(low)
    decimate(low,T); unwrap(low)
    nm=f'rock_{name}' + ('' if lod==0 else '_lod1')
    bake_set(high,low,res,nm)
    low.name=nm; low.data.name=nm
    bpy.ops.object.select_all(action='DESELECT'); low.select_set(True); bpy.context.view_layer.objects.active=low
    bpy.ops.object.shade_smooth()
    export_glb([low],f'rock_{name}_lod{lod}',dict(export_tangents=True,export_image_format='JPEG'))
    out[lod]=tris([low])
    low.hide_render=True; low.hide_set(True)
mn,mx=bbox([high])
print('RESULT',name,out,'size',[round(v,2) for v in (mx-mn)])
