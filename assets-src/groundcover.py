import sys; sys.path.insert(0,'assets-src')
from treelib import *
from bakelib import decimate
import json
TEX=ROOT+'/assets-src/tex/'
spec=json.loads(sys.argv[sys.argv.index('--')+1])
# spec: {"out":..,"src":..,"objs":[[name,dx,dy,rotdeg,scale],...],"target":N,"cutoff":0.5,"views":[...]}
reset()
src=spec['src']
objs=[o for o in import_gltf(f'{MODELS}/{src}/{src}.gltf') if o.type=='MESH']
byname={o.name:o for o in objs}
if spec.get('rowsplit'):
    # split a row of plants stored in one mesh into one object per plant (gap detection along X)
    nm,count=spec['rowsplit']
    o=byname[nm]; apply_all([o])
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.separate(type='LOOSE'); bpy.ops.object.mode_set(mode='OBJECT')
    pieces=[x for x in bpy.context.selected_objects]
    cx=sorted(((sum((x.matrix_world@Vector(c)).x for c in x.bound_box)/8,x) for x in pieces),key=lambda t:t[0])
    xs=[c for c,_ in cx]
    gaps=sorted(range(1,len(xs)),key=lambda i:xs[i]-xs[i-1],reverse=True)[:count-1]
    cuts=sorted(xs[i] for i in gaps)
    groups=[[] for _ in range(count)]
    for c,x in cx:
        k=sum(1 for t in cuts if c>=t); groups[k].append(x)
    for k,g in enumerate(groups):
        bpy.ops.object.select_all(action='DESELECT')
        for x in g: x.select_set(True)
        bpy.context.view_layer.objects.active=g[0]; bpy.ops.object.join()
        g[0].name=f'plant_{k}'; print('plant',k,tris([g[0]]))
    objs=[x for x in bpy.data.objects if x.type=='MESH']
    byname={x.name:x for x in objs}
mat=make_pbr(spec['out'],load_img(TEX+f'{src}_diffa.png'),load_img(TEX+f'{src}_arm_1k.jpg',True),load_img(TEX+f'{src}_nor_gl_1k.jpg',True),alpha_clip=spec.get('cutoff',0.5),double=True,use_ao=spec.get('ao',True))
keep=[]
for (nm,dx,dy,rot,sc) in spec['objs']:
    o=byname[nm]
    if o in keep:
        o2=o.copy(); o2.data=o.data.copy(); bpy.context.scene.collection.objects.link(o2); o=o2
    keep.append(o)
    # centre this piece on its own base centre, then place
    apply_all([o]); origin_base_center([o])
    o.location=(dx,dy,0); o.rotation_euler=(0,0,math.radians(rot)); o.scale=(sc,sc,sc)
for o in objs:
    if o not in keep: bpy.data.objects.remove(o)
apply_all(keep)
bpy.ops.object.select_all(action='DESELECT')
for o in keep: o.select_set(True)
bpy.context.view_layer.objects.active=keep[0]; bpy.ops.object.join()
o=keep[0]; o.name=spec['out']; o.data.name=spec['out']
o.data.materials.clear(); o.data.materials.append(mat)
n0=tris([o])
if spec.get('target') and n0>spec['target']:
    if spec.get('planar'):
        m=o.modifiers.new('d','DECIMATE'); m.decimate_type='DISSOLVE'; m.angle_limit=math.radians(spec['planar'])
        bpy.ops.object.modifier_apply(modifier='d')
    if tris([o])>spec['target']: decimate(o,spec['target'])
origin_base_center([o])
export_glb([o],spec['out'])
mn,mx=bbox([o])
print('RESULT',spec['out'],'tris',n0,'->',tris([o]),'size',[round(v,3) for v in (mx-mn)])
preview_views([o],spec['out'],spec.get('views',[('',25,30,0.7)]),ground_color=(0.25,0.2,0.12,1))
