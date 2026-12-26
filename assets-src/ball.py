import sys; sys.path.insert(0,'assets-src')
from lib import *
from bakelib import gpu_cycles
import bmesh, math
from mathutils import kdtree
reset()
R=0.042672/2
# geodesic dimple centres (freq 6 -> 362)
t=(1+5**0.5)/2
V=[(-1,t,0),(1,t,0),(-1,-t,0),(1,-t,0),(0,-1,t),(0,1,t),(0,-1,-t),(0,1,-t),(t,0,-1),(t,0,1),(-t,0,-1),(-t,0,1)]
F=[(0,11,5),(0,5,1),(0,1,7),(0,7,10),(0,10,11),(1,5,9),(5,11,4),(11,10,2),(10,7,6),(7,1,8),(3,9,4),(3,4,2),(3,2,6),(3,6,8),(3,8,9),(4,9,5),(2,4,11),(6,2,10),(8,6,7),(9,8,1)]
V=[Vector(v).normalized() for v in V]
f=6; pts=[]
for a,b,c in F:
    for i in range(f+1):
        for j in range(f+1-i):
            k=f-i-j
            p=(V[a]*i+V[b]*j+V[c]*k)/f
            pts.append(p.normalized())
kd=kdtree.KDTree(len(pts))
for i,p in enumerate(pts): kd.insert(p,i)
kd.balance()
uniq=[]
for p in pts:
    if all((p-q).length>1e-4 for q in uniq[-400:]) and not any((p-q).length<1e-4 for q in uniq): uniq.append(p)
print('dimples',len(uniq))
kd=kdtree.KDTree(len(uniq))
for i,p in enumerate(uniq): kd.insert(p,i)
kd.balance()
mins=[]
for p in uniq:
    r=kd.find_n(p,2); mins.append(r[1][2])
NN=mins
sp=min(mins); rho=sp*0.5*0.93
print('spacing',sp,'rho',rho, 'dimple diam mm',2*rho*R*1000)
D=0.00028
# high mesh
bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=8,radius=R)
hi=bpy.context.active_object; hi.name='hi'
me=hi.data
for v in me.vertices:
    n=v.co.normalized()
    co,idx,dist=kd.find(n)
    th=2*math.asin(min(1,dist/2))
    dep=0
    # use also second nearest for the smaller-dimple pentagon neighbourhoods
    d0=NN[idx]; dd=2*math.asin(min(1,d0/2)); rr=dd*0.5*0.97
    if th<rr:
        u=th/rr; dep=D*(1-u*u)**1.2
    v.co=n*(R-dep)
me.update()
for p in me.polygons: p.use_smooth=True
mat=bpy.data.materials.new('hi'); hi.data.materials.append(mat)
# low mesh: cube sphere
bpy.ops.mesh.primitive_cube_add(size=2*R)
lo=bpy.context.active_object; lo.name='golf_ball'
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.subdivide(number_cuts=15)
bpy.ops.transform.tosphere(value=1.0)
bpy.ops.object.mode_set(mode='OBJECT')
# cube-face UV layout: 3x2 grid filling the texture
me2=lo.data; uvl=me2.uv_layers.new(name='UVMap') if not me2.uv_layers else me2.uv_layers[0]
cells={(0,1):(0,0),(0,-1):(1,0),(1,1):(2,0),(1,-1):(0,1),(2,1):(1,1),(2,-1):(2,1)}
for poly in me2.polygons:
    c=poly.center; ax=max(range(3),key=lambda i:abs(c[i])); sg=1 if c[ax]>0 else -1
    cx,cy=cells[(ax,sg)]; o=[i for i in range(3) if i!=ax]
    for li in poly.loop_indices:
        v=me2.vertices[me2.loops[li].vertex_index].co
        u=(v[o[0]]/abs(v[ax])*0.5+0.5); w=(v[o[1]]/abs(v[ax])*0.5+0.5)
        m=0.012
        uvl.data[li].uv=((cx+m+u*(1-2*m))/3,(cy+m+w*(1-2*m))/2)
for v in lo.data.vertices: v.co=v.co.normalized()*R
for p in lo.data.polygons: p.use_smooth=True
lo.data.update()
# bake normal + AO
gpu_cycles(64)
tmp=bpy.data.materials.new('tmp'); tmp.use_nodes=True; lo.data.materials.append(tmp)
res=1024
def bake(btype,name,**kw):
    img=bpy.data.images.new(name,res,res); img.colorspace_settings.name='Non-Color'
    nt=tmp.node_tree; n=nt.nodes.new('ShaderNodeTexImage'); n.image=img; nt.nodes.active=n
    bpy.ops.object.select_all(action='DESELECT'); hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active=lo
    bpy.ops.object.bake(type=btype,use_selected_to_active=True,cage_extrusion=0.0006,max_ray_distance=0.002,margin=16,**kw)
    p=f'{ROOT}/assets-src/bake/{name}.png'; img.filepath_raw=p; img.file_format='PNG'; img.save()
    nt.nodes.remove(n); return p
os.makedirs(ROOT+'/assets-src/bake',exist_ok=True)
pn=bake('NORMAL','golf_ball_nor',normal_space='TANGENT')
bpy.context.scene.world=bpy.data.worlds.new('w')
pa=bake('AO','golf_ball_ao')
# ARM: R=AO, G=rough, B=0
import numpy as np
ao=bpy.data.images.load(pa); a=np.array(ao.pixels[:]).reshape(res,res,4)
arm=np.ones((res,res,4)); arm[...,0]=0.35+0.65*a[...,0]; arm[...,1]=0.42; arm[...,2]=0.0
im=bpy.data.images.new('golf_ball_arm',res,res); im.pixels[:]=arm.ravel()
im.filepath_raw=f'{ROOT}/assets-src/bake/golf_ball_arm.png'; im.file_format='PNG'; im.save()
lo.data.materials.clear()
m=make_pbr('golf_ball_urethane',None,load_img_nc:=bpy.data.images.load(f'{ROOT}/assets-src/bake/golf_ball_arm.png'),bpy.data.images.load(pn),color=(0.86,0.86,0.84,1),nor_strength=1.0)
b=m.node_tree.nodes['Principled BSDF']
b.inputs['Coat Weight'].default_value=1.0; b.inputs['Coat Roughness'].default_value=0.06
try: b.inputs['Subsurface Weight'].default_value=0.0
except: pass
lo.data.materials.append(m)
bpy.data.objects.remove(hi)
export_glb([lo],'golf_ball')
print('RESULT tris',tris([lo]))
lo.location.z=R
preview_views([lo],'golf_ball',[('',20,30,0.5),('_macro',10,60,0.32)],ground_color=(0.1,0.25,0.06,1))
