import sys; sys.path.insert(0,'assets-src')
from treelib import *
args=sys.argv[sys.argv.index('--')+1:]
VAR=args[0]
P={
 'a':dict(seed=5,H=21.0,Rc=6.5,cb=0.42,lean=0.12,rbase=0.48,leaders=2,flat=0.0),
 'b':dict(seed=19,H=16.5,Rc=8.0,cb=0.38,lean=0.3,rbase=0.55,leaders=3,flat=0.35),
}[VAR]
reset()
rnd=random.Random(P['seed'])
H=P['H']; Rc=P['Rc']; TEX=ROOT+'/assets-src/tex/'; UP=Vector((0,0,1))
def nz(v,s=1.0,o=0.0): return noise.noise_vector(Vector(v)*s+Vector((o,o*1.7,o*2.3)))
def taper(n,r0,r1,pw=1.0): return [r0+(r1-r0)*((i/(n-1))**pw) for i in range(n)]
def gnarl(pts,amp,seed,sc=0.4):
    n=len(pts); return [p+nz(p,sc,seed)*amp*math.sin(math.pi*i/(n-1)) for i,p in enumerate(pts)]
def bark_mat(sfx=''):
    return make_pbr('pine_bark'+sfx,load_img(TEX+f'pine_bark_diff{sfx}.jpg'),load_img(TEX+f'pine_bark_arm{sfx}.jpg',True),load_img(TEX+f'pine_bark_nor{sfx}.jpg',True),nor_strength=1.6)
bark=bark_mat(); bark1=bark_mat('_256')
wood=MeshBuf(); wood1=MeshBuf()
lean=Vector((P['lean']*H*0.25,0,0))
# trunk
zb=H*P['cb']; ztop=H*0.78
b0=Vector((0,0,-0.4)); t0=Vector((lean.x,0,ztop))
tr=bezier(b0,Vector((0,0,ztop*0.4)),Vector((lean.x*0.6,0,ztop*0.75)),t0,26)
tr=gnarl(tr,0.25,1.0,0.3)
trr=taper(26,P['rbase'],P['rbase']*0.45,0.8)
def tlob(i,th):
    z=tr[i].z; return (1+0.7*math.exp(-max(0,z+0.4)/0.5))*(1+0.06*math.sin(5*th+z)+0.04*noise.noise(Vector((th*3,z,0))))
tube(wood,tr,trr,14,lobes=tlob,tile=0.7)
tube(wood1,tr[::5]+[tr[-1]],[trr[i] for i in range(0,26,5)]+[trr[-1]],6,lobes=lambda i,th:(1.5 if i==0 else 1))
def trunk_at(z):
    for i in range(len(tr)-1):
        if tr[i].z<=z<=tr[i+1].z:
            f=(z-tr[i].z)/(tr[i+1].z-tr[i].z+1e-9); return tr[i].lerp(tr[i+1],f),trr[i]+(trr[i+1]-trr[i])*f
    return tr[-1],trr[-1]
# leaders above the fork
tips=[]  # (pos, dir, size)
axes=[]  # (polyline) for branch attach
crown_c=Vector((lean.x,0,H*0.72))
for l in range(P['leaders']):
    a=2*math.pi*l/P['leaders']+rnd.uniform(-0.4,0.4)
    out=Vector((math.cos(a),math.sin(a),0))*Rc*rnd.uniform(0.25,0.45)*(1+P['flat'])
    e=t0+out+Vector((0,0,H-ztop-rnd.uniform(0,1.5)-P['flat']*2))
    pts=bezier(t0,t0+Vector((0,0,1.5)),e-out*0.3-Vector((0,0,0.5)),e,12)
    pts=gnarl(pts,0.3,l*5.0)
    r0=trr[-1]*0.85
    tube(wood,pts,taper(12,r0,0.06),9)
    tube(wood1,pts[::4]+[pts[-1]],taper(4,r0,0.06),5)
    axes.append((pts,taper(12,r0,0.06)))
    tips.append((e,(e-t0).normalized(),1.2))
axes.append((tr,trr))
# whorled branches
def prof(t): return (0.6+0.4*math.sin(math.pi*min(1,t*1.25)))*(1-t**5)**0.6
branches=0
for (ax,axr) in axes:
    zs=ax[0].z; ze=ax[-1].z
    z=max(zb,zs+0.5)
    while z<ze-0.4:
        # find point on axis at height z
        i=min(range(len(ax)),key=lambda k:abs(ax[k].z-z)); p0=ax[i]; r0=axr[i]
        n=rnd.randint(3,5)
        a0=rnd.uniform(0,6.28)
        for k in range(n):
            if rnd.random()<0.2: continue
            a=a0+2*math.pi*k/n+rnd.uniform(-0.4,0.4)
            t=(z-zb)/(H-zb)
            L=Rc*prof(t)*rnd.uniform(0.75,1.1)*(1+P['flat']*0.4*t)
            # wind: longer downwind (+X)
            L*=1+0.25*P['lean']*math.cos(a)
            el=math.radians(rnd.uniform(25,55) if t>0.45 else rnd.uniform(5,30))
            d=Vector((math.cos(a)*math.cos(el),math.sin(a)*math.cos(el),math.sin(el)))
            e=p0+d*L+Vector((0,0,L*0.22))
            mid=p0+d*L*0.5-Vector((0,0,L*0.06))
            pts=bezier(p0,p0+d*L*0.3,mid+d*L*0.2,e,9)
            pts=gnarl(pts,0.15*L/4,a*3+z)
            br=min(r0*0.55,0.05+0.022*L)
            tube(wood,pts,taper(9,br,0.025),6)
            if L>2.5: tube(wood1,[pts[0],pts[4],pts[-1]],[br,br*0.6,0.03],4)
            branches+=1
            tips.append((e,(e-pts[-3]).normalized(),1.0))
            # sub-branches
            for s in range(rnd.randint(3,5)):
                j=rnd.randint(3,7); q=pts[j]
                sa=a+rnd.choice((-1,1))*rnd.uniform(0.5,1.0)
                sl=L*rnd.uniform(0.25,0.45)
                sd=Vector((math.cos(sa),math.sin(sa),rnd.uniform(0.2,0.6))).normalized()
                se=q+sd*sl
                tube(wood,[q,q.lerp(se,0.5)+Vector((0,0,0.1)),se],[br*0.5,0.03,0.018],4)
                tips.append((se,sd,0.85))
        z+=rnd.uniform(0.8,1.25)
print('branches',branches,'tips',len(tips),'wood',wood.tris())
# foliage
leaf=foliage_mat('pine_needles',load_img(TEX+'pine_needles_diff.png'),load_img(TEX+'pine_needles_nor.png',True),rough=0.75,cutoff=0.45)
leaf1=foliage_mat('pine_needles_lod1',load_img(TEX+'pine_needles_diff_512.png'),load_img(TEX+'pine_needles_nor_512.png',True),rough=0.75,cutoff=0.35)
fol=MeshBuf(); fol1=MeshBuf()
budget=min(27000,39400-wood.tris())//2
per=max(6,budget//len(tips))
crad=Vector((Rc*1.1,Rc*1.1,(H-zb)*0.55))
for (p,d,sz) in tips:
    rel=p-crown_c; en=Vector((rel.x/crad.x,rel.y/crad.y,rel.z/crad.z))
    depth=min(1.0,en.length)
    sn=Vector((rel.x/crad.x**2,rel.y/crad.y**2,rel.z/crad.z**2)).normalized()
    for k in range(per):
        dd=(d+Vector((rnd.gauss(0,0.55),rnd.gauss(0,0.55),rnd.gauss(0,0.45)+0.25))).normalized()
        base=p-d*rnd.uniform(0,0.9)+Vector((rnd.gauss(0,0.2),rnd.gauss(0,0.2),rnd.gauss(0,0.12)))
        size=rnd.uniform(0.7,1.1)*sz
        # card normal perpendicular to dd with random roll
        ref=Vector((0,0,1)) if abs(dd.z)<0.9 else Vector((1,0,0))
        n0=dd.cross(ref).normalized(); n1=dd.cross(n0)
        facing=(sn*0.7+UP*0.3); facing=facing-dd*facing.dot(dd)
        if facing.length<1e-3: facing=n0
        facing.normalize(); side=dd.cross(facing)
        roll=rnd.gauss(0,0.7); n=(facing*math.cos(roll)+side*math.sin(roll)).normalized()
        c=base+dd*size*0.45
        x=dd.cross(n)   # card x such that card y == dd  (y = n × x)
        shade_n=(sn*0.55+dd*0.25+UP*0.3).normalized()
        h=max(0,min(1,(c.z-zb)/(H-zb)))
        ao=(0.35+0.6*depth**1.5)*(0.7+0.3*h)
        tint=rnd.uniform(0.9,1.1)
        card(fol,c,n,size,0,rnd.random()<0.5,shade_n,(ao*tint,ao*tint,ao*tint*0.95,1),xaxis=-x)
    # lod1: 3 big cards per tip, facing outward from the crown
    for k in range(3):
        n=(sn+Vector((rnd.gauss(0,0.5),rnd.gauss(0,0.5),rnd.gauss(0,0.4)+0.3))).normalized()
        size=2.0*sz; c=p+d*0.3
        ao=(0.38+0.45*depth)*(0.75+0.25*max(0,min(1,(c.z-zb)/(H-zb))))
        card(fol1,c,n,size,rnd.uniform(0,6.28),k==1,(sn*0.6+UP*0.4).normalized(),(ao,ao,ao*0.95,1))
print('fol',fol.tris(),'lod1',fol1.tris())
objs=[wood.build(f'pine_{VAR}_trunk',bark),fol.build(f'pine_{VAR}_foliage',leaf)]
objs1=[wood1.build(f'pine_{VAR}_lod1_trunk',bark1),fol1.build(f'pine_{VAR}_lod1_foliage',leaf1)]
for o in objs1: o.hide_set(True)
export_glb(objs,f'pine_{VAR}')
for o in objs1: o.hide_set(False)
for o in objs: o.hide_set(True)
export_glb(objs1,f'pine_{VAR}_lod1')
for o in objs: o.hide_set(False)
preview_views(objs,f'pine_{VAR}',[('',6,30,0.62),('_close',10,200,0.2,(lean.x,0,H*0.6))],hide=objs1)
preview_views(objs1,f'pine_{VAR}_lod1',[('',6,30,0.62)],hide=objs)
mn,mx=bbox(objs)
print('RESULT',VAR,'tris',tris(objs),'lod1',tris(objs1),'bbox',[round(v,2) for v in mn],[round(v,2) for v in mx])
