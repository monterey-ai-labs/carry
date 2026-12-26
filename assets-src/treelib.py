import bpy, bmesh, math, random
from mathutils import Vector, Matrix, noise
from lib import *

class MeshBuf:
    def __init__(s): s.v=[]; s.f=[]; s.uv=[]; s.n=[]; s.col=[]
    def add(s,verts,faces,uvs,norms=None,cols=None):
        """faces: tuples of local vertex idx; uvs: per face-corner list aligned with faces"""
        o=len(s.v); s.v+=verts
        for fi,f in enumerate(faces):
            s.f.append(tuple(o+i for i in f)); s.uv.append(uvs[fi])
            s.n.append([norms[i] for i in f] if norms else None)
            s.col.append([cols[i] for i in f] if cols else None)
    def tris(s): return sum(len(f)-2 for f in s.f)
    def build(s,name,mat,smooth=True):
        me=bpy.data.meshes.new(name)
        me.from_pydata([tuple(x) for x in s.v],[],s.f)
        uvl=me.uv_layers.new(name='UVMap')
        li=0
        for fi,p in enumerate(me.polygons):
            for k,l in enumerate(p.loop_indices):
                uvl.data[l].uv=s.uv[fi][k]
        if any(c is not None for c in s.col):
            ca=me.color_attributes.new('Col','FLOAT_COLOR','CORNER')
            for fi,p in enumerate(me.polygons):
                for k,l in enumerate(p.loop_indices):
                    c=s.col[fi][k] if s.col[fi] else (1,1,1,1)
                    ca.data[l].color=c
        for p in me.polygons: p.use_smooth=smooth
        me.validate(clean_customdata=False)
        if any(n is not None for n in s.n):
            ln=[]
            for fi,p in enumerate(me.polygons):
                for k,l in enumerate(p.loop_indices):
                    ln.append(tuple(s.n[fi][k]) if s.n[fi] else tuple(p.normal))
            me.normals_split_custom_set(ln)
        me.materials.append(mat)
        o=bpy.data.objects.new(name,me); bpy.context.scene.collection.objects.link(o)
        return o

def frames(pts):
    """parallel transport frames along polyline"""
    T=[]
    for i in range(len(pts)):
        a=pts[max(0,i-1)]; b=pts[min(len(pts)-1,i+1)]
        t=(b-a); t.normalize(); T.append(t)
    up=Vector((0,0,1)) if abs(T[0].z)<0.9 else Vector((1,0,0))
    N=[T[0].cross(up).normalized()]
    for i in range(1,len(pts)):
        n=N[-1]-T[i]*N[-1].dot(T[i])
        if n.length<1e-6: n=N[-1]
        N.append(n.normalized())
    Bn=[T[i].cross(N[i]) for i in range(len(pts))]
    return T,N,Bn

def tube(buf,pts,radii,sides,tile=0.8,lobes=None,seed=0,cap=False,vscale=0.6):
    """lobes: function(i,theta)->radius multiplier"""
    T,N,Bn=frames(pts)
    circ=2*math.pi*max(radii)
    ut=max(1,round(circ/tile))
    verts=[];uv=[]
    L=0.0; vs=[]
    for i,p in enumerate(pts):
        if i>0: L+=(pts[i]-pts[i-1]).length
        vs.append(L/tile*vscale)
    ring=[]
    for i,p in enumerate(pts):
        r=radii[i]
        for j in range(sides+1):
            th=2*math.pi*j/sides
            m=lobes(i,th) if lobes else 1.0
            jj=j%sides
            d=N[i]*math.cos(th)+Bn[i]*math.sin(th)
            verts.append(p+d*r*m)
    faces=[];fuv=[]
    S=sides+1
    for i in range(len(pts)-1):
        for j in range(sides):
            a=i*S+j; b=i*S+j+1; c=(i+1)*S+j+1; d=(i+1)*S+j
            faces.append((a,b,c,d))
            fuv.append([(j/sides*ut,vs[i]),((j+1)/sides*ut,vs[i]),((j+1)/sides*ut,vs[i+1]),(j/sides*ut,vs[i+1])])
    buf.add(verts,faces,fuv)
    # weld seam by duplicating: positions identical at j=0 and j=sides (seam), fine for shading since normals recomputed per vertex position? keep split.

def bezier(p0,p1,p2,p3,n):
    out=[]
    for k in range(n):
        t=k/(n-1); u=1-t
        out.append(p0*u*u*u+p1*3*u*u*t+p2*3*u*t*t+p3*t*t*t)
    return out

def card(buf,c,normal,size,rot,uvflip,cnorm,col,aspect=1.0,uvrect=(0,0,1,1),xaxis=None):
    n=normal.normalized()
    a=Vector((1,0,0)) if abs(n.x)<0.9 else Vector((0,1,0))
    if xaxis is None:
        x=n.cross(a).normalized(); y=n.cross(x)
        x,y=x*math.cos(rot)+y*math.sin(rot), -x*math.sin(rot)+y*math.cos(rot)
    else:
        x=xaxis.normalized(); y=n.cross(x).normalized()
    hx=x*size*0.5*aspect; hy=y*size*0.5
    vs=[c-hx-hy,c+hx-hy,c+hx+hy,c-hx+hy]
    u0,v0,u1,v1=uvrect
    uvs=[(u0,v0),(u1,v0),(u1,v1),(u0,v1)]
    if uvflip: uvs=[(u0+u1-u,v) for u,v in uvs]
    buf.add(vs,[(0,1,2),(0,2,3)],[[uvs[0],uvs[1],uvs[2]],[uvs[0],uvs[2],uvs[3]]],norms=[cnorm]*4,cols=[col]*4)

def load_img(path,noncolor=False):
    im=bpy.data.images.load(path)
    if noncolor: im.colorspace_settings.name='Non-Color'
    return im

def foliage_mat(name,diff,nor,rough=0.85,cutoff=0.45,vcol=True,nor_strength=1.0,spec=0.25):
    m=bpy.data.materials.new(name); m.use_nodes=True; nt=m.node_tree
    b=nt.nodes['Principled BSDF']
    t=nt.nodes.new('ShaderNodeTexImage'); t.image=diff
    if vcol:
        va=nt.nodes.new('ShaderNodeVertexColor'); va.layer_name='Col'
        mx=nt.nodes.new('ShaderNodeMix'); mx.data_type='RGBA'; mx.blend_type='MULTIPLY'; mx.inputs['Factor'].default_value=1.0
        nt.links.new(t.outputs['Color'],mx.inputs[6]); nt.links.new(va.outputs['Color'],mx.inputs[7])
        nt.links.new(mx.outputs[2],b.inputs['Base Color'])
    else:
        nt.links.new(t.outputs['Color'],b.inputs['Base Color'])
    alpha_clip_link(nt,t.outputs['Alpha'],b.inputs['Alpha'],cutoff)
    b.inputs['Roughness'].default_value=rough
    try: b.inputs['Specular IOR Level'].default_value=spec
    except: pass
    if nor is not None:
        tn=nt.nodes.new('ShaderNodeTexImage'); tn.image=nor
        nm=nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value=nor_strength
        nt.links.new(tn.outputs['Color'],nm.inputs['Color']); nt.links.new(nm.outputs['Normal'],b.inputs['Normal'])
    try: m.blend_method='CLIP'
    except: pass
    try: m.alpha_threshold=cutoff
    except: pass
    try: m.surface_render_method='DITHERED'
    except: pass
    m.use_backface_culling=False
    return m
