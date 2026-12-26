import sys; sys.path.insert(0,'assets-src')
from treelib import *
import bmesh
TEX=ROOT+'/assets-src/tex/'; DL=ROOT+'/assets-src/dl/'
WHICH=sys.argv[sys.argv.index('--')+1:]

def lathe(name,prof,seg,mat,v_scale=1.0,u_tiles=1.0,smooth=True,flip=False):
    """prof: list of (r,z) from bottom to top. UV: u around, v along profile length."""
    buf=MeshBuf()
    L=[0.0]
    for i in range(1,len(prof)): L.append(L[-1]+math.hypot(prof[i][0]-prof[i-1][0],prof[i][1]-prof[i-1][1]))
    verts=[];idx={}
    for i,(r,z) in enumerate(prof):
        for j in range(seg+1):
            a=2*math.pi*j/seg
            verts.append(Vector((r*math.cos(a),r*math.sin(a),z)))
    faces=[];uvs=[]
    S=seg+1
    for i in range(len(prof)-1):
        for j in range(seg):
            a=i*S+j;b=i*S+j+1;c=(i+1)*S+j+1;d=(i+1)*S+j
            f=(a,b,c,d) if not flip else (a,d,c,b)
            uv={a:(j/seg*u_tiles,L[i]*v_scale),b:((j+1)/seg*u_tiles,L[i]*v_scale),c:((j+1)/seg*u_tiles,L[i+1]*v_scale),d:(j/seg*u_tiles,L[i+1]*v_scale)}
            if prof[i][0]<1e-6 and prof[i+1][0]<1e-6: continue
            faces.append(f); uvs.append([uv[k] for k in f])
    buf.add(verts,faces,uvs)
    o=buf.build(name,mat,smooth)
    weld(o)
    return o

def weld(o,d=1e-6):
    bm=bmesh.new(); bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=d)
    # delete degenerate faces
    bmesh.ops.dissolve_degenerate(bm,edges=bm.edges,dist=1e-7)
    bm.to_mesh(o.data); bm.free()

def mat_color(name,color,rough=0.5,metal=0.0,nor=None,nor_strength=1.0,coat=0.0,double=False):
    m=make_pbr(name,None,None,nor,color=color,rough=rough,metal=metal,nor_strength=nor_strength,double=double)
    if coat: 
        b=m.node_tree.nodes['Principled BSDF']; b.inputs['Coat Weight'].default_value=coat; b.inputs['Coat Roughness'].default_value=0.08
    return m

def tex_mapping(m,scale):
    """insert a mapping node scaling UVs for all image nodes (exported as KHR_texture_transform)"""
    nt=m.node_tree
    uv=nt.nodes.new('ShaderNodeTexCoord'); mp=nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value=(scale[0],scale[1],1)
    nt.links.new(uv.outputs['UV'],mp.inputs['Vector'])
    for n in nt.nodes:
        if n.type=='TEX_IMAGE': nt.links.new(mp.outputs['Vector'],n.inputs['Vector'])

def obj_box(name,size,loc,mat,bevel=0.0,segs=2):
    bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
    o=bpy.context.active_object; o.name=name; o.scale=size
    bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    if bevel>0:
        m=o.modifiers.new('bv','BEVEL'); m.width=bevel; m.segments=segs; m.limit_method='ANGLE'
        bpy.ops.object.modifier_apply(modifier='bv')
    o.data.materials.append(mat)
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.cube_project(cube_size=1.0); bpy.ops.object.mode_set(mode='OBJECT')
    return o

def finish(objs,name,views,join=False,ground_color=(0.12,0.22,0.07,1),extra=None):
    for o in objs:
        bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active=o
        bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
    export_glb(objs,name,extra)
    mn,mx=bbox(objs)
    print('RESULT',name,'tris',tris(objs),'size',[round(v,4) for v in (mx-mn)],'min',[round(v,4) for v in mn])
    preview_views(objs,name,views,ground_color=ground_color)

# ---------------------------------------------------------------- flagstick
def flagstick():
    reset()
    H=2.1336; r=0.0127/2
    pinm=mat_color('pin_fibreglass',(0.93,0.92,0.86,1),rough=0.28,coat=0.6)
    ferm=mat_color('pin_ferrule',(0.8,0.8,0.82,1),rough=0.25,metal=1.0)
    pin=lathe('pin',[(0,0.04),(r,0.04),(r,H-0.004),(r*0.8,H-0.0005),(0,H)],16,pinm)
    fer=lathe('ferrule',[(0,0),(0.004,0.0),(0.0085,0.006),(0.0085,0.04),(r,0.042),(0,0.042)],16,ferm)
    pin.data.materials.append(ferm)
    # join ferrule into pin mesh as second material
    bpy.ops.object.select_all(action='DESELECT'); fer.select_set(True); pin.select_set(True); bpy.context.view_layer.objects.active=pin
    bpy.ops.object.join(); pin.name='pin'; pin.data.name='pin'
    # flag: 0.5 x 0.35 grid, X away from pole, top edge at H-0.01
    fw,fh=0.50,0.35; nx,nz=26,18
    fm=make_pbr('flag_cloth',load_img(TEX+'flag_diff.jpg'),None,load_img(TEX+'flag_nor.jpg',True),rough=0.75,double=True,nor_strength=0.6)
    buf=MeshBuf(); verts=[];faces=[];uvs=[]
    x0=r+0.002
    for j in range(nz+1):
        for i in range(nx+1):
            u=i/nx; v=j/nz
            # gentle static drape so the silhouette is not a perfect plane
            y=0.012*math.sin(u*math.pi*1.5)*u
            verts.append(Vector((x0+u*fw,y,-fh+v*fh)))
    for j in range(nz):
        for i in range(nx):
            a=j*(nx+1)+i; b=a+1; c=a+nx+2; d=a+nx+1
            faces.append((a,b,c,d)); uvs.append([(i/nx,j/nz),((i+1)/nx,j/nz),((i+1)/nx,(j+1)/nz),(i/nx,(j+1)/nz)])
    buf.add(verts,faces,uvs)
    flag=buf.build('flag',fm,True)
    flag.location=(0,0,H-0.012)
    # weight attribute (0 at the pole -> 1 at the fly end), exported as _WEIGHT
    me=flag.data; at=me.attributes.new('_weight','FLOAT','POINT')
    for v in me.vertices: at.data[v.index].value=max(0.0,(v.co.x-x0)/fw)
    finish([pin,flag],'flagstick',[('',8,40,0.12,(0.2,0,1.9)),('_full',5,30,0.68,(0.15,0,1.35))],extra=dict(export_attributes=True))

# ---------------------------------------------------------------- cup
def cup():
    reset()
    R=0.054; Rl=0.0525; top=-0.0254; bot=-0.0254-0.1016
    soil=make_pbr('cup_soil',load_img(DL+'excavated_soil_wall/diff.jpg'),load_img(DL+'excavated_soil_wall/arm.jpg',True),load_img(DL+'excavated_soil_wall/nor.jpg',True))
    tex_mapping(soil,(0.34,1.0))
    liner=mat_color('cup_liner',(0.9,0.9,0.88,1),rough=0.35)
    dark=mat_color('cup_socket',(0.05,0.05,0.05,1),rough=0.6)
    # soil wall, faces inward (flip)
    s=lathe('cup_soil_wall',[(R,top-0.002),(R,-0.008),(R*1.008,-0.003),(R*1.02,0.0)],48,soil,flip=True,u_tiles=1.0,v_scale=1.0)
    l=lathe('cup_liner',[(0.012,bot+0.001),(Rl-0.004,bot+0.001),(Rl,bot+0.006),(Rl,top),(R,top+0.0012),(R,top-0.004)],48,liner,flip=True)
    l2=lathe('cup_socket',[(0,bot-0.02),(0.012,bot-0.02),(0.012,bot+0.001)],24,dark,flip=True)
    bpy.ops.object.select_all(action='DESELECT')
    export_glb([s,l,l2],'cup'); mn,mx=bbox([s,l,l2]); print('RESULT cup tris',tris([s,l,l2]),'size',[round(v,4) for v in (mx-mn)])
    turf=lathe('__turf',[(R*1.02,0.0),(3.0,0.0)],48,mat_color('turf',(0.08,0.22,0.04,1),rough=0.9),flip=True)
    setup_world()
    for tag,el,az in (('',55,30),('_top',82,10)):
        render([s,l,l2],f'{PREV}/cup{tag}.png',elev=el,azim=az,fill=0.85)

# ---------------------------------------------------------------- tee marker
def tee_marker():
    reset()
    Rb=0.05
    m=make_pbr('tee_marker_resin',None,None,load_img(ROOT+'/assets-src/bake/golf_ball_nor.png',True),color=(0.86,0.86,0.84,1),rough=0.35)
    b=m.node_tree.nodes['Principled BSDF']; b.inputs['Coat Weight'].default_value=0.5; b.inputs['Coat Roughness'].default_value=0.1
    base=mat_color('tee_marker_base',(0.05,0.05,0.05,1),rough=0.45)
    bpy.ops.mesh.primitive_cube_add(size=2*Rb)
    lo=bpy.context.active_object; lo.name='tee_marker'
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.subdivide(number_cuts=11); bpy.ops.object.mode_set(mode='OBJECT')
    me2=lo.data; uvl=me2.uv_layers[0]
    cells={(0,1):(0,0),(0,-1):(1,0),(1,1):(2,0),(1,-1):(0,1),(2,1):(1,1),(2,-1):(2,1)}
    for poly in me2.polygons:
        c=poly.center; ax=max(range(3),key=lambda i:abs(c[i])); sg=1 if c[ax]>0 else -1
        cx,cy=cells[(ax,sg)]; o=[i for i in range(3) if i!=ax]
        for li in poly.loop_indices:
            v=me2.vertices[me2.loops[li].vertex_index].co
            u=(v[o[0]]/abs(v[ax])*0.5+0.5); w=(v[o[1]]/abs(v[ax])*0.5+0.5); mm=0.012
            uvl.data[li].uv=((cx+mm+u*(1-2*mm))/3,(cy+mm+w*(1-2*mm))/2)
    for v in me2.vertices: v.co=v.co.normalized()*Rb+Vector((0,0,0.03+Rb*0.92))
    for p in me2.polygons: p.use_smooth=True
    lo.data.materials.append(m)
    col=lathe('collar',[(0,-0.07),(0.002,-0.068),(0.005,-0.05),(0.005,0.0),(0.028,0.0),(0.03,0.003),(0.024,0.034),(0,0.036)],24,base)
    lo.data.materials.append(base)
    bpy.ops.object.select_all(action='DESELECT'); col.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active=lo
    bpy.ops.object.join()
    finish([lo],'tee_marker',[('',15,30,0.6)])

# ---------------------------------------------------------------- golf tee
def golf_tee():
    reset()
    m=make_pbr('tee_wood',None,None,load_img(DL+'fine_grained_wood/nor.jpg',True),color=(0.80,0.64,0.44,1),rough=0.55,nor_strength=0.5)
    tex_mapping(m,(0.05,0.4))
    b=m.node_tree.nodes['Principled BSDF']
    prof=[(0,0),(0.0006,0.0015),(0.0016,0.008),(0.0021,0.03),(0.0024,0.044),(0.0035,0.049),(0.0052,0.0525),(0.0056,0.054),(0.0046,0.0541),(0.0025,0.0528),(0,0.0524)]
    o=lathe('golf_tee',prof,20,m)
    finish([o],'golf_tee',[('',25,30,1.2,(0,0,0.03))])

# ---------------------------------------------------------------- rake
def rake():
    reset()
    head=mat_color('rake_head_plastic',(0.03,0.03,0.03,1),rough=0.55)
    hm=mat_color('rake_handle',(0.9,0.9,0.88,1),rough=0.3,coat=0.3)
    capm=mat_color('rake_grip',(0.04,0.04,0.04,1),rough=0.7)
    parts=[]
    W=0.55
    # head bar lying on ground, teeth pointing down-ish (rake lying flat on its back is also common)
    parts.append(obj_box('rake_bar',(0.035,W,0.032),(0,0,0.045),head,bevel=0.004))
    n=20
    for i in range(n):
        y=-W/2+0.015+i*(W-0.03)/(n-1)
        bpy.ops.mesh.primitive_cone_add(vertices=6,radius1=0.0055,radius2=0.003,depth=0.045,location=(0.006,y,0.0225))
        t=bpy.context.active_object; t.data.materials.append(head); parts.append(t)
    # handle socket + handle along +X, slightly raised off ground by the head
    L=1.55
    hb=MeshBuf(); tube(hb,[Vector((0.02,0,0.05)),Vector((0.12,0,0.045))],[0.016,0.0135],12)
    parts.append(hb.build('rake_socket',head))
    hb=MeshBuf(); pts=[Vector((0.1+i*(L/12),0,0.045-i*(0.03/12))) for i in range(13)]
    tube(hb,pts,[0.0125]*13,14); parts.append(hb.build('rake_handle',hm))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=14,ring_count=8,radius=0.0135,location=pts[-1]); c=bpy.context.active_object; c.data.materials.append(capm); parts.append(c)
    hb=MeshBuf(); tube(hb,[pts[-1]-Vector((0.12,0,-0.0024)),pts[-1]],[0.0138,0.0138],14); parts.append(hb.build('rake_grip',capm))
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active=parts[0]; bpy.ops.object.join()
    o=parts[0]; o.name='rake'; o.data.name='rake'
    for p in o.data.polygons: p.use_smooth=True
    origin_base_center([o])
    finish([o],'rake',[('',30,35,0.75),('_head',20,60,0.2,(-0.75,0,0.03))])


# ---------------------------------------------------------------- bench
def bench():
    reset()
    wood=make_pbr('bench_teak',load_img(TEX+'teak_diff.jpg'),load_img(DL+'fine_grained_wood/arm.jpg',True),load_img(DL+'fine_grained_wood/nor.jpg',True))
    iron=mat_color('bench_cast_iron',(0.025,0.035,0.028,1),rough=0.45,metal=0.6)
    parts=[]
    L=1.8
    def slat(name,w,t,y,z,tilt=0.0):
        o=obj_box(name,(L,w,t),(0,y,z),wood,bevel=0.006,segs=2)
        o.rotation_euler=(tilt,0,0)
        # uv: grain along length (cube_project already roughly ok); rescale u
        return o
    for i in range(5):
        parts.append(slat(f'seat{i}',0.068,0.032,-0.2+i*0.078,0.445))
    for i in range(3):
        a=math.atan(0.283)
        z=0.58+i*0.11; y=0.22+(z-0.42)*0.283-0.04
        parts.append(slat(f'back{i}',0.09,0.026,y,z,-a))
    # side frames (x=±0.86): legs, seat rail, arm, back support
    for sx in (-1,1):
        x=sx*0.86
        def bar(p0,p1,r,name):
            b=MeshBuf(); tube(b,[Vector(p0),Vector(p1)],[r,r],10,lobes=lambda i,th:1+0.25*math.cos(2*th))
            parts.append(b.build(name,iron))
        bar((x,-0.24,0.0),(x,-0.22,0.64),0.026,'leg_f')
        bar((x,0.2,0.0),(x,0.22,0.42),0.026,'leg_r')
        bar((x,0.22,0.42),(x,0.37,0.95),0.022,'back_post')
        bar((x,-0.26,0.425),(x,0.25,0.425),0.022,'seat_rail')
        bar((x,-0.3,0.64),(x,0.28,0.66),0.024,'arm')
        bar((x,-0.24,0.12),(x,0.2,0.12),0.016,'stretcher')
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12,ring_count=8,radius=0.036,location=(x,-0.31,0.64))
        s=bpy.context.active_object; s.scale=(0.8,1,0.8); s.data.materials.append(iron); parts.append(s)
        for fy in (-0.24,0.2):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12,radius=0.045,depth=0.02,location=(x,fy,0.01))
            f=bpy.context.active_object; f.data.materials.append(iron); parts.append(f)
    for p in parts:
        bpy.ops.object.select_all(action='DESELECT'); p.select_set(True); bpy.context.view_layer.objects.active=p
        bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active=parts[0]; bpy.ops.object.join()
    o=parts[0]; o.name='bench'; o.data.name='bench'
    origin_base_center([o])
    finish([o],'bench',[('',15,-35,0.75),('_close',20,-60,0.3,(0.6,-0.1,0.5))])

# ---------------------------------------------------------------- golf bag
def golf_bag():
    reset()
    navy=make_pbr('bag_nylon_navy',None,None,load_img(TEX+'nylon_nor.jpg',True),color=(0.012,0.025,0.07,1),rough=0.55,nor_strength=0.6); tex_mapping(navy,(8,8))
    white=make_pbr('bag_nylon_white',None,None,load_img(TEX+'nylon_nor.jpg',True),color=(0.85,0.85,0.83,1),rough=0.5,nor_strength=0.6); tex_mapping(white,(8,8))
    red=mat_color('bag_accent_red',(0.5,0.02,0.02,1),rough=0.45)
    rubber=mat_color('bag_rubber',(0.015,0.015,0.015,1),rough=0.75)
    steel=mat_color('club_steel',(0.75,0.75,0.77,1),rough=0.22,metal=1.0)
    chrome=mat_color('club_chrome',(0.8,0.8,0.82,1),rough=0.12,metal=1.0)
    grip=make_pbr('club_grip',None,None,load_img(TEX+'grip_nor.jpg',True),color=(0.02,0.02,0.02,1),rough=0.8)
    knitw=make_pbr('headcover_knit_white',None,None,load_img(TEX+'knit_nor.jpg',True),color=(0.8,0.8,0.78,1),rough=0.9); tex_mapping(knitw,(6,6))
    knitn=make_pbr('headcover_knit_navy',None,None,load_img(TEX+'knit_nor.jpg',True),color=(0.015,0.03,0.08,1),rough=0.9); tex_mapping(knitn,(6,6))
    lining=mat_color('bag_lining',(0.01,0.01,0.012,1),rough=0.8)
    mats=[navy,white,red,rubber,lining]
    parts=[]
    # --- body (oval), material by height band
    H=0.86
    prof=[(0,0.0),(0.1,0.0),(0.114,0.012),(0.116,0.07),(0.12,0.35),(0.125,0.6),(0.127,0.74),(0.136,0.75),(0.138,0.83),(0.13,0.845),(0.12,0.845)]
    body=lathe('bag_body',prof,32,navy)
    for m in mats[1:]: body.data.materials.append(m)
    for p in body.data.polygons:
        z=p.center.z
        p.material_index=3 if z<0.07 else (1 if 0.52<z<0.6 else (2 if 0.6<=z<0.615 else (3 if z>0.745 else 0)))
    body.scale=(1.12,1,1)
    parts.append(body)
    # top: dark divider well with cross dividers
    top=lathe('bag_top',[(0,0.80),(0.12,0.80)],32,lining); top.scale=(1.12,1,1); parts.append(top)
    for (sx,sy) in ((0.26,0.012),(0.012,0.24)):
        parts.append(obj_box('divider',(sx,sy,0.04),(0,0,0.82),rubber,bevel=0.004))
    # pockets (front = +Y)
    for (z,sx,sz,dep,mat) in ((0.34,0.16,0.22,0.06,navy),(0.16,0.12,0.09,0.05,navy)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20,ring_count=12,radius=1,location=(0,0.115,z))
        pk=bpy.context.active_object; pk.scale=(sx/2*1.1,dep,sz/2); pk.data.materials.append(mat)
        bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.sphere_project(); bpy.ops.object.mode_set(mode='OBJECT')
        parts.append(pk)
        # zip line
        zb=MeshBuf(); pts=[Vector((math.sin(a)*sx/2*1.05,0.115+dep*math.cos(a)*0.95,z+sz/2*0.75)) for a in [i*0.2-1.0 for i in range(11)]]
        tube(zb,pts,[0.004]*len(pts),5); parts.append(zb.build('zip',rubber))
    # dual padded straps on the back (-Y)
    for sx in (-0.045,0.045):
        pts=[Vector((sx,-0.128-0.07*math.sin(math.pi*t),0.73-0.48*t)) for t in [i/10 for i in range(11)]]
        for k in range(10):
            a,b=pts[k],pts[k+1]; d=b-a; mid=(a+b)/2
            bx=obj_box('strap',(0.05,0.016,d.length+0.01),mid,rubber,bevel=0.005)
            bx.rotation_euler=(math.atan2(-d.y,d.z),0,0)
            parts.append(bx)
    # carry handle
    hb=MeshBuf(); pts=[Vector((0.0,-0.14,0.62+0.1*t)) + Vector((0,-0.03*math.sin(math.pi*t),0)) for t in [i/8 for i in range(9)]]
    tube(hb,pts,[0.012]*9,6); parts.append(hb.build('handle',rubber))
    # --- clubs, heads up
    def club(x,y,h,kind):
        sb=MeshBuf(); base=Vector((x,y,0.3)); top=Vector((x*1.15,y*1.15,0.845+h))
        tube(sb,[base,top],[0.0058,0.0048],8); parts.append(sb.build('shaft',steel))
        if kind=='iron':
            d=(top-base).normalized()
            hb=obj_box('iron_head',(0.076,0.011,0.046),(0,0,0),chrome,bevel=0.004,segs=3)
            hb.rotation_euler=(math.radians(-25),0,math.atan2(y,x)+math.pi/2+0.2)
            hb.location=top+Vector((0,0,0.02)); parts.append(hb)
            ho=MeshBuf(); tube(ho,[top-d*0.05,top+Vector((0,0,0.01))],[0.0075,0.0068],8); parts.append(ho.build('hosel',chrome))
        else:
            sz={'driver':(0.075,0.065,0.1),'wood':(0.06,0.055,0.085),'hybrid':(0.052,0.05,0.078),'putter':(0.06,0.03,0.07)}[kind]
            neck=MeshBuf(); tube(neck,[top-Vector((0,0,0.1)),top+Vector((0,0,0.06))],[0.03,0.032],12)
            km=knitn if kind!='hybrid' else knitw
            parts.append(neck.build('cover_neck',km))
            bpy.ops.mesh.primitive_uv_sphere_add(segments=28,ring_count=18,radius=1,location=top+Vector((0,0,0.06+sz[2]*0.8)))
            c=bpy.context.active_object
            for v in c.data.vertices:
                zz=v.co.z
                if zz<0: v.co.x*=0.55+0.45*(1+zz); v.co.y*=0.55+0.45*(1+zz)   # taper into the sock neck
            c.scale=sz; c.rotation_euler=(0,0.3,math.atan2(y,x)); c.data.materials.append(km if kind!='driver' else knitw)
            bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.sphere_project(); bpy.ops.object.mode_set(mode='OBJECT')
            parts.append(c)
            # pom-pom
            if kind in ('driver','wood'):
                bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=0.022,location=top+Vector((0,0,0.06+sz[2]*1.7)))
                pp=bpy.context.active_object; pp.data.materials.append(red); parts.append(pp)
    club(-0.05,-0.06,0.16,'driver'); club(0.04,-0.065,0.13,'wood'); club(0.085,-0.03,0.1,'hybrid'); club(-0.085,-0.02,0.08,'putter')
    k=0
    for row,yy in enumerate((0.0,0.05)):
        for i in range(5 if row==0 else 4):
            xx=-0.075+i*0.0375+(0.018 if row else 0)
            club(xx,yy+0.01,0.06+0.02*((i+row)%3)+0.035*(1-row),'iron'); k+=1
    # stand legs: bag is tilted back on its stand
    for p in parts:
        bpy.ops.object.select_all(action='DESELECT'); p.select_set(True); bpy.context.view_layer.objects.active=p
        bpy.ops.object.transform_apply(location=False,rotation=True,scale=True)
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    for p in parts:
        if not p.name.startswith(('divider','strap','iron_head')):
            for f in p.data.polygons: f.use_smooth=True
    bpy.context.view_layer.objects.active=body; bpy.ops.object.join()
    tilt=math.radians(-17)
    body.data.transform(Matrix.Translation((0,0.115,0)))
    body.data.transform(Matrix.Rotation(tilt,4,'X'))
    body.data.transform(Matrix.Translation((0,-0.115,0)))
    legs=[]
    top_pt=Matrix.Rotation(tilt,4,'X')@Vector((0,-0.13+0.115,0.66))+Vector((0,-0.115,0))
    for sx in (-1,1):
        foot=Vector((sx*0.2,-0.5,0.0))
        lb=MeshBuf(); tube(lb,[top_pt+Vector((sx*0.03,0,0)),foot+Vector((0,0,0.03))],[0.0075,0.0075],8)
        legs.append(lb.build('leg',steel))
        bpy.ops.mesh.primitive_cylinder_add(vertices=10,radius=0.014,depth=0.04,location=foot+Vector((0,0,0.02)))
        f=bpy.context.active_object; f.data.materials.append(rubber); legs.append(f)
    bpy.ops.object.select_all(action='DESELECT')
    for p in legs: p.select_set(True)
    body.select_set(True); bpy.context.view_layer.objects.active=body; bpy.ops.object.join()
    body.name='golf_bag'; body.data.name='golf_bag'
    origin_base_center([body])
    finish([body],'golf_bag',[('',12,40,0.8),('_back',15,200,0.8),('_top',35,20,0.45,(0,0.1,0.95))])

# ---------------------------------------------------------------- ball washer
def ball_washer():
    reset()
    green=mat_color('washer_green',(0.02,0.08,0.03,1),rough=0.35,coat=0.5)
    black=mat_color('washer_black',(0.02,0.02,0.02,1),rough=0.5)
    steel=mat_color('washer_steel',(0.7,0.7,0.72,1),rough=0.3,metal=1.0)
    towel=make_pbr('washer_towel',None,None,load_img(TEX+'knit_nor.jpg',True),color=(0.05,0.16,0.07,1),rough=0.95,double=True,nor_strength=1.5); tex_mapping(towel,(14,14))
    parts=[]
    pb=MeshBuf(); tube(pb,[Vector((0,0,-0.3)),Vector((0,0,0.82))],[0.03,0.03],14); parts.append(pb.build('post',green))
    parts.append(obj_box('housing',(0.2,0.11,0.24),(0,0,0.94),green,bevel=0.025,segs=4))
    parts.append(obj_box('lid',(0.21,0.12,0.02),(0,0,1.065),black,bevel=0.008))
    rb=MeshBuf(); tube(rb,[Vector((0,0,1.07)),Vector((0,0,1.18))],[0.008,0.008],8); parts.append(rb.build('rod',steel))
    hb=MeshBuf(); tube(hb,[Vector((-0.06,0,1.19)),Vector((0.06,0,1.19))],[0.015,0.015],10); parts.append(hb.build('handle',black))
    # towel draped over a hook on the side
    tb=MeshBuf(); verts=[];faces=[];uvs=[]
    nu,nv=24,14
    for j in range(nv+1):
        for i in range(nu+1):
            u=i/nu; v=j/nv
            x=-0.11-0.004; y=-0.12+u*0.24
            z=0.86-v*0.38
            x-= 0.015*math.sin(v*math.pi)+0.008*math.sin(u*31+v*2)*min(1,v*3)
            verts.append(Vector((x,y,z)))
    for j in range(nv):
        for i in range(nu):
            a=j*(nu+1)+i; faces.append((a,a+nu+1,a+nu+2,a+1)); uvs.append([(i/nu,j/nv),(i/nu,(j+1)/nv),((i+1)/nu,(j+1)/nv),((i+1)/nu,j/nv)])
    tb.add(verts,faces,uvs); parts.append(tb.build('towel',towel))
    parts.append(obj_box('hook',(0.02,0.24,0.015),(-0.105,0,0.865),steel,bevel=0.004))
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts: p.select_set(True)
    bpy.context.view_layer.objects.active=parts[0]; bpy.ops.object.join()
    o=parts[0]; o.name='ball_washer'; o.data.name='ball_washer'
    for p in o.data.polygons: p.use_smooth=True
    # ground at z=0: post goes 0.3 m into the ground (kept so it can be planted)
    finish([o],'ball_washer',[('',10,-50,0.6,(0,0,0.7))])

for w in WHICH: globals()[w]()
