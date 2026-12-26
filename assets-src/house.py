import sys; sys.path.insert(0,'assets-src')
from treelib import *
import bmesh
TEX=ROOT+'/assets-src/tex/'; DL=ROOT+'/assets-src/dl/'
VAR=sys.argv[sys.argv.index('--')+1]
reset()
rnd=random.Random(7 if VAR=='a' else 13)
# ---------------- materials
stucco=make_pbr('stucco_white',load_img(TEX+'stucco_diff.jpg'),load_img(TEX+'stucco_arm.jpg',True),load_img(TEX+'stucco_nor.jpg',True),color=(0.96,0.92,0.85,1),nor_strength=1.6)
plinth=make_pbr('stucco_plinth',load_img(TEX+'stucco_diff.jpg'),load_img(TEX+'stucco_arm.jpg',True),load_img(TEX+'stucco_nor.jpg',True),color=(0.78,0.7,0.6,1))
roof=make_pbr('clay_roof_tiles',load_img(TEX+'rooftile_diff.jpg'),load_img(TEX+'rooftile_arm.jpg',True),load_img(TEX+'rooftile_nor.jpg',True))
frame=mat_c=make_pbr('window_frame',None,None,None,color=(0.06,0.045,0.035,1),rough=0.5) if VAR=='a' else make_pbr('window_frame',None,None,None,color=(0.03,0.035,0.035,1),rough=0.4,metal=0.3)
glass=make_pbr('window_glass',None,None,None,color=(0.03,0.04,0.05,1),rough=0.04)
glass.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value=0.5
door=make_pbr('door_wood',load_img(DL+'fine_grained_wood/diff.jpg'),load_img(DL+'fine_grained_wood/arm.jpg',True),load_img(DL+'fine_grained_wood/nor.jpg',True))
stone=make_pbr('stone_sill',load_img(TEX+'stucco_diff.jpg'),None,load_img(TEX+'stucco_nor.jpg',True),color=(0.8,0.74,0.64,1),rough=0.8)
iron=make_pbr('wrought_iron',None,None,None,color=(0.02,0.02,0.02,1),rough=0.45,metal=0.7)
shutter=make_pbr('shutter_paint',load_img(DL+'fine_grained_wood/diff.jpg'),None,load_img(DL+'fine_grained_wood/nor.jpg',True),color=(0.25,0.42,0.36,1),rough=0.6)
MATS=[stucco,plinth,roof,frame,glass,door,stone,iron,shutter]
parts=[]
def cube_uv(o,size=2.0):
    me=o.data
    uvl=me.uv_layers[0] if me.uv_layers else me.uv_layers.new(name='UVMap')
    W=o.matrix_world
    for p in me.polygons:
        n=p.normal; ax=max(range(3),key=lambda i:abs(n[i]))
        for li in p.loop_indices:
            v=W@me.vertices[me.loops[li].vertex_index].co
            if ax==2: uv=(v.x,v.y)
            elif ax==0: uv=(v.y*(1 if n.x>0 else -1),v.z)
            else: uv=(v.x*(-1 if n.y>0 else 1),v.z)
            uvl.data[li].uv=(uv[0]/size,uv[1]/size)
def box(name,c,s,mat,uv=2.0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=c); o=bpy.context.active_object; o.name=name
    o.scale=s; bpy.ops.object.transform_apply(location=True,rotation=False,scale=True)
    o.data.materials.append(mat); cube_uv(o,uv); return o
def cyl(name,c,r,depth,axis,mat,verts=24):
    rot={'X':(0,math.pi/2,0),'Y':(math.pi/2,0,0),'Z':(0,0,0)}[axis]
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts,radius=r,depth=depth,location=c,rotation=rot)
    o=bpy.context.active_object; o.name=name; bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
    o.data.materials.append(mat); return o
def boolean_cut(target,cutters):
    if not cutters: return
    bpy.ops.object.select_all(action='DESELECT')
    for c in cutters: c.select_set(True)
    bpy.context.view_layer.objects.active=cutters[0]; bpy.ops.object.join(); cu=cutters[0]
    m=target.modifiers.new('b','BOOLEAN'); m.operation='DIFFERENCE'; m.object=cu; m.solver='EXACT'; m.use_self=True; m.use_hole_tolerant=True
    bpy.context.view_layer.objects.active=target; bpy.ops.object.modifier_apply(modifier='b')
    bpy.data.objects.remove(cu)
    cube_uv(target,2.0)

def opening_frame(center,normal,w,h,arch,kind='window',depth=0.22):
    """window/door unit set into a recess. normal: outward unit vector (axis aligned). center = point on wall face at bottom centre of opening."""
    n=Vector(normal); t=Vector((-n.y,n.x,0))  # along wall
    back=center-n*depth
    out=[]
    ft=0.06
    def oriented_box(name,c,along,up,thick,mat):
        o=box(name,(0,0,0),(1,1,1),mat,1.0)
        # scale to (along,thick,up) in local wall frame then rotate
        M=Matrix(((t.x,-n.x,0),(t.y,-n.y,0),(0,0,1))).to_4x4()
        o.data.transform(Matrix.Diagonal((along,thick,up,1)))
        o.data.transform(M); o.location=c; return o
    hh=h-(w/2 if arch else 0)
    if kind=='window':
        # glass pane slightly in front of the recess back
        out.append(oriented_box('glass',back+n*0.03+Vector((0,0,h/2)),w,h,0.01,glass))
        out.append(oriented_box('frame_l',back+n*0.05+t*(w/2-ft/2)+Vector((0,0,hh/2)),ft,hh,0.06,frame))
        out.append(oriented_box('frame_r',back+n*0.05-t*(w/2-ft/2)+Vector((0,0,hh/2)),ft,hh,0.06,frame))
        out.append(oriented_box('frame_b',back+n*0.05+Vector((0,0,ft/2)),w,ft,0.06,frame))
        if not arch: out.append(oriented_box('frame_t',back+n*0.05+Vector((0,0,h-ft/2)),w,ft,0.06,frame))
        # mullions: casement centre + transom bars
        out.append(oriented_box('mull_v',back+n*0.05+Vector((0,0,hh/2)),0.045,hh,0.05,frame))
        for k in (1,2):
            out.append(oriented_box('mull_h',back+n*0.05+Vector((0,0,hh*k/3)),w,0.03,0.04,frame))
        if arch:
            out.append(oriented_box('mull_ha',back+n*0.05+Vector((0,0,hh)),w,0.05,0.05,frame))
        # stone sill
        out.append(oriented_box('sill',center+n*0.04-Vector((0,0,0.04)),w+0.16,0.08,0.3,stone))
    else:
        # door: two leaves of planked wood, set back in the recess
        out.append(oriented_box('door',back+n*0.03+Vector((0,0,h/2)),w,h,0.06,door))
        out.append(oriented_box('step',center+n*0.25-Vector((0,0,0.08)),w+0.5,0.16,0.6,stone))
    return out

def wall_block(x0,x1,y0,y1,z0,z1,openings,name='walls'):
    """openings: list of (face,u,zb,w,h,arch,kind) face in 'S','N','W','E' (S=-Y front)"""
    W=box(name,((x0+x1)/2,(y0+y1)/2,(z0+z1)/2),(x1-x0,y1-y0,z1-z0),stucco)
    cut=[]; extra=[]
    for (face,u,zb,w,h,arch,kind) in openings:
        if face=='S': c=Vector((x0+u,y0,zb)); n=(0,-1,0)
        elif face=='N': c=Vector((x1-u,y1,zb)); n=(0,1,0)
        elif face=='W': c=Vector((x0,y1-u,zb)); n=(-1,0,0)
        else: c=Vector((x1,y0+u,zb)); n=(1,0,0)
        nn=Vector(n); dep=0.22 if kind=='window' else 0.3
        hh=h-(w/2 if arch else 0)
        size=(w,0.6,hh) if face in 'SN' else (0.6,w,hh)
        cut.append(box('cut',c+Vector((0,0,hh/2)),size,stucco))
        # move cutter so it only goes dep deep
        cut[-1].location+=nn*(0.3-dep); bpy.ops.object.select_all(action='DESELECT')
        cut[-1].select_set(True); bpy.context.view_layer.objects.active=cut[-1]; bpy.ops.object.transform_apply(location=True)
        if arch:
            cc=cyl('cuta',c+Vector((0,0,hh))+nn*(0.3-dep),w/2,0.6,'Y' if face in 'SN' else 'X',stucco,32)
            cut.append(cc)
        extra+=opening_frame(c,n,w,h,arch,kind,dep)
    boolean_cut(W,cut)
    return [W]+extra

def hip_roof(x0,x1,y0,y1,ze,pitch,ov,name='roof',gable=False):
    X0,X1,Y0,Y1=x0-ov,x1+ov,y0-ov,y1+ov
    W=X1-X0; D=Y1-Y0
    along_x=W>=D
    half=min(W,D)/2; h=half*math.tan(math.radians(pitch))
    zr=ze+h
    if along_x:
        r0=Vector((X0+(0 if gable else half),(Y0+Y1)/2,zr)); r1=Vector((X1-(0 if gable else half),(Y0+Y1)/2,zr))
    else:
        r0=Vector(((X0+X1)/2,Y0+(0 if gable else half),zr)); r1=Vector(((X0+X1)/2,Y1-(0 if gable else half),zr))
    c00=Vector((X0,Y0,ze)); c10=Vector((X1,Y0,ze)); c11=Vector((X1,Y1,ze)); c01=Vector((X0,Y1,ze))
    if along_x: faces=[(c00,c10,r1,r0),(c11,c01,r0,r1)]; tris_=[] if gable else [(c10,c11,r1),(c01,c00,r0)]
    else: faces=[(c10,c11,r1,r0),(c01,c00,r0,r1)]; tris_=[] if gable else [(c11,c01,r1),(c00,c10,r0)]
    buf=MeshBuf()
    def add_face(pts):
        e=(pts[1]-pts[0]); e.z=0; e.normalize()
        # slope direction: from eave up
        nrm=(pts[1]-pts[0]).cross(pts[2]-pts[0]).normalized()
        up=nrm.cross(e).normalized()
        if up.z<0: up=-up
        uvs=[((p-pts[0]).dot(e)/2.2,(p-pts[0]).dot(up)/2.2) for p in pts]
        f=tuple(range(len(pts)))
        buf.add(list(pts),[f],[uvs])
    for f in faces: add_face(f)
    for t in tris_: add_face(t)
    # fascia band (tile edge) and soffit
    th=0.14
    ring=[c00,c10,c11,c01]
    for i in range(4):
        a=ring[i]; b=ring[(i+1)%4]
        if gable and ((along_x and i in (1,3)) or (not along_x and i in (0,2))): continue
        buf.add([a,b,b-Vector((0,0,th)),a-Vector((0,0,th))],[(3,2,1,0)],[[(0,0),((b-a).length/2.2,0),((b-a).length/2.2,0.07),(0,0.07)]])
    o=buf.build(name,roof,False)
    # soffit as a separate flat ring in stucco
    sb=MeshBuf(); inner=[Vector((x0,y0,ze-th)),Vector((x1,y0,ze-th)),Vector((x1,y1,ze-th)),Vector((x0,y1,ze-th))]
    outer=[p-Vector((0,0,th)) for p in ring]
    for i in range(4):
        a,b=outer[i],outer[(i+1)%4]; c,d=inner[(i+1)%4],inner[i]
        sb.add([a,b,c,d],[(0,1,2,3)],[[(a.x/2,a.y/2),(b.x/2,b.y/2),(c.x/2,c.y/2),(d.x/2,d.y/2)]])
    so=sb.build(name+'_soffit',stucco,False)
    # ridge + hip caps (barrel tiles)
    cb=MeshBuf()
    lines=[(r0,r1)]+([] if gable else [(c00,r0),(c01,r0),(c10,r1),(c11,r1)] if along_x else [(c00,r0),(c10,r0),(c01,r1),(c11,r1)])
    for a,b in lines:
        n=max(2,int((b-a).length/0.4))
        pts=[a.lerp(b,k/n)+Vector((0,0,0.05)) for k in range(n+1)]
        tube(cb,pts,[0.11]*(n+1),8,tile=1.0)
    co=cb.build(name+'_caps',roof,True)
    out=[o,so,co]
    if gable:
        # stucco gable triangles
        gb=MeshBuf()
        if along_x:
            for xg,sgn in ((x0,-1),(x1,1)):
                p=[Vector((xg,y0,ze-th)),Vector((xg,y1,ze-th)),Vector((xg,(y0+y1)/2,zr-0.05))]
                f=(0,1,2) if sgn>0 else (0,2,1)
                gb.add(p,[f],[[(q.y/2,q.z/2) for q in [p[i] for i in f]]])
        else:
            for yg,sgn in ((y0,-1),(y1,1)):
                p=[Vector((x0,yg,ze-th)),Vector((x1,yg,ze-th)),Vector(((x0+x1)/2,yg,zr-0.05))]
                f=(0,2,1) if sgn>0 else (0,1,2)
                gb.add(p,[f],[[(q.x/2,q.z/2) for q in [p[i] for i in f]]])
        out.append(gb.build(name+'_gables',stucco,False))
    return out,zr

FL=3.2   # storey height
def win_row(face,length,zb,w,h,n,arch=False,skip=()):
    sp=length/(n+1); return [(face,sp*(i+1),zb,w,h,arch,'window') for i in range(n) if i not in skip]

if VAR=='a':
    # main two-storey block 15 x 9, single-storey arcaded loggia across the front
    x0,x1,y0,y1=-7.5,7.5,-1.5,7.5
    ops=[]
    ops+=[(f,u,0.9,1.3,2.0,True,'window') for f,u in (('S',2.0),('S',4.3),('S',10.7),('S',13.0))]
    ops+=[('S',7.5,0.0,1.6,2.6,True,'door')]
    ops+=win_row('S',15,FL+0.9,1.1,1.5,5)
    ops+=win_row('N',15,0.9,1.2,1.6,4)+win_row('N',15,FL+0.9,1.1,1.5,4)
    ops+=win_row('W',9,0.9,1.2,1.6,2)+win_row('W',9,FL+0.9,1.1,1.5,2)
    ops+=win_row('E',9,0.9,1.2,1.6,2)+win_row('E',9,FL+0.9,1.1,1.5,2)
    parts+=wall_block(x0,x1,y0,y1,0,2*FL+0.3,ops)
    parts.append(box('plinth',((x0+x1)/2,(y0+y1)/2,0.2),(x1-x0+0.08,y1-y0+0.08,0.4),plinth))
    r,zr=hip_roof(x0,x1,y0,y1,2*FL+0.3,24,0.6); parts+=r
    # loggia: 3 arches, 9 m wide, 3 m deep in front (-Y)
    lx0,lx1,ly0,ly1=-4.5,4.5,-4.5,-1.5
    fw=box('loggia_front',(0,ly0+0.2,1.7),(lx1-lx0,0.4,3.4),stucco)
    cuts=[]
    for i in range(3):
        cx=lx0+1.5+i*3.0
        cuts.append(box('c',(cx,ly0+0.2,1.1),(2.2,1.0,2.2),stucco)); cuts.append(cyl('ca',(cx,ly0+0.2,2.2),1.1,1.0,'Y',stucco,32))
    boolean_cut(fw,cuts); parts.append(fw)
    for sx in (lx0,lx1):
        parts.append(box('loggia_side',(sx+(0.2 if sx<0 else -0.2),(ly0+ly1)/2,1.7),(0.4,ly1-ly0,3.4),stucco))
    r2,_=hip_roof(lx0,lx1,ly0,ly1+0.3,3.4,18,0.45,'loggia_roof'); parts+=r2
    parts.append(box('loggia_ceiling',(0,(ly0+ly1)/2,3.33),(lx1-lx0,ly1-ly0,0.14),stucco))
    parts.append(box('loggia_floor',(0,(ly0+ly1)/2,0.06),(lx1-lx0,ly1-ly0,0.12),stone))
    # chimney
    parts.append(box('chimney',(5.2,5.5,2*FL+2.1),(0.9,0.7,3.6),stucco))
    rc,_=hip_roof(4.75,5.65,5.15,5.85,2*FL+3.95,25,0.12,'chimney_cap'); parts+=rc
else:
    # L-shape: two-storey gabled block 10 x 12 + single-storey hipped wing 5 x 7, balcony with iron railing
    x0,x1,y0,y1=-7.5,2.5,-4.5,7.5
    ops=[]
    ops+=[('S',2.0,0.9,1.3,2.1,True,'window'),('S',8.0,0.9,1.3,2.1,True,'window'),('S',5.0,0.0,1.5,2.5,True,'door')]
    ops+=[('S',2.2,FL+0.9,1.1,1.5,False,'window'),('S',5.0,FL+0.1,1.4,2.4,False,'window'),('S',7.8,FL+0.9,1.1,1.5,False,'window')]
    ops+=win_row('W',12,0.9,1.2,1.6,3)+win_row('W',12,FL+0.9,1.1,1.5,3)
    ops+=win_row('N',10,0.9,1.2,1.6,2)+win_row('N',10,FL+0.9,1.1,1.5,2)
    ops+=[('E',9.5,0.9,1.2,1.6,False,'window'),('E',9.5,FL+0.9,1.1,1.5,False,'window'),('E',3.0,FL+0.9,1.1,1.5,False,'window')]
    parts+=wall_block(x0,x1,y0,y1,0,2*FL+0.2,ops)
    parts.append(box('plinth',((x0+x1)/2,(y0+y1)/2,0.2),(x1-x0+0.08,y1-y0+0.08,0.4),plinth))
    r,zr=hip_roof(x0,x1,y0,y1,2*FL+0.2,26,0.55,'roof',gable=True); parts+=r
    # wing
    wx0,wx1,wy0,wy1=2.5,7.5,-2.5,4.5
    ops2=win_row('S',5,0.9,1.3,2.1,2,arch=True)+win_row('E',7,0.9,1.2,1.6,3)+win_row('N',5,0.9,1.2,1.6,1)
    parts+=wall_block(wx0-0.2,wx1,wy0,wy1,0,3.6,ops2,'wing_walls')
    parts.append(box('plinth2',((wx0+wx1)/2,(wy0+wy1)/2,0.2),(wx1-wx0+0.08,wy1-wy0+0.08,0.4),plinth))
    r2,_=hip_roof(wx0,wx1,wy0,wy1,3.6,22,0.5,'wing_roof'); parts+=r2
    # balcony on the front upper door
    bx=x0+5.0
    parts.append(box('balcony_slab',(bx,y0-0.55,FL+0.02),(2.6,1.1,0.16),stone))
    for k in range(3):
        parts.append(box('corbel',(bx-1.0+k*1.0,y0-0.35,FL-0.15),(0.18,0.7,0.2),stone))
    rb=MeshBuf()
    top=FL+1.05
    for (a,b) in ((Vector((bx-1.25,y0-1.05,top)),Vector((bx+1.25,y0-1.05,top))),(Vector((bx-1.25,y0,top)),Vector((bx-1.25,y0-1.05,top))),(Vector((bx+1.25,y0,top)),Vector((bx+1.25,y0-1.05,top)))):
        tube(rb,[a,b],[0.025,0.025],6)
    for k in range(21):
        x=bx-1.25+k*0.125
        tube(rb,[Vector((x,y0-1.05,FL+0.1)),Vector((x,y0-1.05,top))],[0.01,0.01],4)
    for k in range(1,8):
        y=y0-k*0.13
        for x in (bx-1.25,bx+1.25): tube(rb,[Vector((x,y,FL+0.1)),Vector((x,y,top))],[0.01,0.01],4)
    parts.append(rb.build('railing',iron))
    # shutters on upper windows
    for u in (2.2,7.8):
        for s in (-1,1):
            parts.append(box('shutter',(x0+u+s*(0.55+0.33),y0-0.04,FL+0.9+0.75),(0.6,0.05,1.55),shutter,1.0))
    parts.append(box('chimney',(-6.2,6.0,2*FL+1.9),(0.9,0.7,3.4),stucco))
    rc,_=hip_roof(-6.65,-5.75,5.65,6.35,2*FL+3.6,25,0.12,'chimney_cap'); parts+=rc

# join into one object per material for few draw calls
bpy.ops.object.select_all(action='DESELECT')
for p in parts: p.select_set(True)
bpy.context.view_layer.objects.active=parts[0]; bpy.ops.object.join()
o=parts[0]; o.name=f'house_{VAR}'; o.data.name=o.name
# clean up
bm=bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=1e-5); bm.to_mesh(o.data); bm.free()
for p in o.data.polygons: p.use_smooth=False
origin_base_center([o])
export_glb([o],f'house_{VAR}')
mn,mx=bbox([o])
print('RESULT',f'house_{VAR}','tris',tris([o]),'size',[round(v,2) for v in (mx-mn)])
preview_views([o],f'house_{VAR}',[('',12,-30,0.6),('_back',18,150,0.6),('_close',8,-15,0.25,(0,-3,2.5))],ground_color=(0.15,0.25,0.08,1))
