import sys; sys.path.insert(0,'assets-src')
from treelib import *
args=sys.argv[sys.argv.index('--')+1:]
VAR=args[0]
P={
 'a':dict(seed=11,H=13.0,W=17.0,stems=3,lean=0.55,crotch=(0.28,0.42),npads=26,wind=0.55),
 'b':dict(seed=23,H=9.5,W=13.0,stems=2,lean=0.75,crotch=(0.25,0.38),npads=20,wind=0.45),
 'c':dict(seed=37,H=16.5,W=19.0,stems=4,lean=0.35,crotch=(0.32,0.5),npads=30,wind=0.65,ps=1.25),
}[VAR]
reset()
rnd=random.Random(P['seed'])
H,W=P['H'],P['W']; R=W/2
TEX=ROOT+'/assets-src/tex/'
UP=Vector((0,0,1))
def nz(v,s=1.0,o=0.0): return noise.noise_vector(Vector(v)*s+Vector((o,o*1.7,o*2.3)))

# ---- crown pads -------------------------------------------------------------
lean_dx=P['lean']*H*0.35          # crown centre shifted downwind (+X)
cc=Vector((lean_dx,0,0))
def htop(x,y):
    r=math.hypot((x-cc.x)/R,(y-cc.y)/R)
    # flat table top, windward side (-X) sheared lower
    shear=max(0,-(x-cc.x)/R)*P['wind']*0.25*H
    return H-0.10*H*r*r-shear
pads=[]
tries=0
while len(pads)<P['npads'] and tries<20000:
    tries+=1
    a=rnd.uniform(0,2*math.pi); r=math.sqrt(rnd.uniform(0,1))
    ex=R*(1.0 if math.cos(a)>0 else 1.0-0.35*P['wind'])   # less reach to windward
    x=cc.x+math.cos(a)*r*ex; y=cc.y+math.sin(a)*r*R*0.85
    prx=rnd.uniform(1.8,3.2)*P.get('ps',1.0); 
    if any(math.hypot(x-p['c'].x,y-p['c'].y)<(prx+p['rx'])*0.5 and abs(0)<1 for p in pads if p['tier']==0): continue
    pads.append(dict(c=Vector((x,y,0)),rx=prx,ry=prx*rnd.uniform(0.7,1.0),rz=rnd.uniform(0.8,1.25),tier=0,rr=r))
# layering: outer pads step down into shelves
for p in pads:
    rr=p['rr']
    drop=0
    q=rnd.random()
    if rr>0.55 and q<0.55: drop=rnd.uniform(0.12,0.22)*H
    elif rr>0.35 and q<0.3: drop=rnd.uniform(0.08,0.15)*H
    p['c'].z=htop(p['c'].x,p['c'].y)-p['rz']-drop
# a few lower interior shelves under the crown
for k in range(max(3,P['npads']//6)):
    a=rnd.uniform(0,2*math.pi); r=rnd.uniform(0.3,0.75)*R
    x=cc.x*0.7+math.cos(a)*r; y=math.sin(a)*r*0.8
    pads.append(dict(c=Vector((x,y,H*rnd.uniform(0.45,0.62))),rx=rnd.uniform(1.4,2.4),ry=rnd.uniform(1.2,2.0),rz=rnd.uniform(0.6,0.95),tier=1,rr=r/R))
print('pads',len(pads))

# ---- stems ------------------------------------------------------------------
def bark_mat(sfx=''):
    return make_pbr('cypress_bark'+sfx,load_img(TEX+f'cypress_bark_diff{sfx}.jpg'),load_img(TEX+f'pine_bark_arm{sfx}.jpg',True),load_img(TEX+f'pine_bark_nor{sfx}.jpg',True),nor_strength=1.5)
bark=bark_mat(); bark1=bark_mat('_256')
wood=MeshBuf(); wood1=MeshBuf()
stems=[]
for s in range(P['stems']):
    a=2*math.pi*s/P['stems']+rnd.uniform(-0.5,0.5)
    base=Vector((math.cos(a)*0.4,math.sin(a)*0.4,-0.4))*(1 if P['stems']>1 else 0)
    ch=H*rnd.uniform(*P['crotch'])
    top=Vector((lean_dx*rnd.uniform(0.35,0.8)+math.cos(a)*R*0.22,math.sin(a)*R*0.25,ch))
    stems.append(dict(base=base,top=top,a=a))
for p in pads:
    p['stem']=min(range(len(stems)),key=lambda i:(stems[i]['top'].xy-p['c'].xy).length+rnd.uniform(0,2.5))
BR=0.13
def gnarl(pts,amp,seed):
    out=[]; n=len(pts)
    for i,p in enumerate(pts):
        t=i/(n-1); w=math.sin(math.pi*t)
        out.append(p+nz(p,0.3,seed)*amp*w)
    return out
def taper(n,r0,r1,pw=1.0): return [r0+(r1-r0)*((i/(n-1))**pw) for i in range(n)]
def bark_lobes(seed,k=0.09):
    return lambda i,th:1+k*1.4*math.sin(3*th+seed+i*0.5)+k*0.8*math.sin(5*th+2*seed-i*0.4)
for si,st in enumerate(stems):
    mine=[p for p in pads if p['stem']==si]
    if not mine: continue
    k=min(len(mine),rnd.randint(3,4))
    angs=sorted(mine,key=lambda p:math.atan2(p['c'].y-st['top'].y,p['c'].x-st['top'].x))
    groups=[angs[i*len(angs)//k:(i+1)*len(angs)//k] for i in range(k)]
    limb_r=[]
    for gi,g in enumerate(groups):
        if not g: continue
        gc=sum((p['c'] for p in g),Vector())/len(g)
        rl=max(0.2,math.sqrt(len(g))*BR*1.4)
        start=st['top']-Vector((0,0,rnd.uniform(0,0.8)))
        end=start.lerp(gc,rnd.uniform(0.55,0.75)); end.z=min(gc.z-1.3,start.z+(gc.z-start.z)*0.6)
        d=end-start; hd=Vector((d.x,d.y,0))
        pts=bezier(start,start+hd*0.35+Vector((0,0,max(0.8,d.z*0.9))),end-hd*0.3+Vector((0,0,-0.2)),end,14)
        pts=gnarl(pts,0.45,si*7+gi)
        tube(wood,pts,taper(14,rl*1.1,rl*0.75),10,lobes=bark_lobes(gi))
        tube(wood1,pts[::4]+[pts[-1]],taper(len(pts[::4])+1,rl*1.1,rl*0.75),5)
        limb_r.append(rl)
        for p in g:
            tgt=p['c']-Vector((0,0,p['rz']*0.45))
            # attach to the limb point nearest the pad (past 40% of its length)
            j=min(range(len(pts)*2//5,len(pts)),key=lambda j:(pts[j].xy-tgt.xy).length+abs(pts[j].z-tgt.z)*0.3)
            a0=pts[j]; dd=tgt-a0; hd=Vector((dd.x,dd.y,0))
            n=9
            pp=bezier(a0,a0+hd*0.3+Vector((0,0,max(0.3,dd.z*0.8))),tgt-hd*0.3,tgt,n)
            pp=gnarl(pp,0.3,p['c'].x*3.1+p['c'].y)
            r0=min(rl*0.8,BR*1.6)
            tube(wood,pp,taper(n,r0,BR*0.7,0.8),7,lobes=bark_lobes(j,0.06))
            if dd.length>2.5: tube(wood1,[pp[0],pp[n//2],pp[-1]],[r0,BR,BR*0.7],4)
            for t in range(4):
                ta=rnd.uniform(0,2*math.pi)
                e=p['c']+Vector((math.cos(ta)*p['rx']*0.85,math.sin(ta)*p['ry']*0.85,rnd.uniform(-0.3,0.1)))
                tube(wood,[tgt,tgt.lerp(e,0.5)+Vector((0,0,0.15)),e],[BR*0.55,0.035,0.012],4)
    rs=max(0.32,math.sqrt(sum(r*r for r in limb_r))*1.05)
    n=24
    b=st['base']; t=st['top']
    t2=t+Vector((0,0,0.6))+(t-b).normalized()*0.3     # short closing stub above the crotch
    pts=bezier(b,b+Vector((0,0,(t.z-b.z)*0.45)),t-(t-b)*0.3+Vector((0,0,0.4)),t,n-3)+[t.lerp(t2,0.4),t.lerp(t2,0.75),t2]
    pts=gnarl(pts,0.5,si*13.0)
    radii=taper(n-3,rs*1.2,rs*0.85,0.6)+[rs*0.7,rs*0.45,rs*0.12]
    def lob(i,th,si=si):
        z=pts[i].z
        flare=1+1.0*math.exp(-max(0,z+0.4)/0.6)
        return flare*(1+0.2*math.sin(4*th+si+z*0.9)+0.1*math.sin(7*th+2*si-z*1.3)+0.08*noise.noise(Vector((th*2,z*1.5,si))))
    tube(wood,pts,radii,16,lobes=lob,tile=0.9)
    sub=pts[::4]; 
    if sub[-1]!=pts[-1]: sub.append(pts[-1])
    rsub=radii[::4]
    if len(rsub)<len(sub): rsub.append(radii[-1])
    tube(wood1,sub,rsub,6,lobes=lambda i,th:(1.6 if i==0 else 1))
print('wood tris',wood.tris(),'lod1',wood1.tris())

# ---- foliage ----------------------------------------------------------------
leaf=foliage_mat('cypress_foliage',load_img(TEX+'cypress_leaf_diff.png'),load_img(TEX+'cypress_leaf_nor.png',True),rough=0.8,cutoff=0.4)
leaf1=foliage_mat('cypress_foliage_lod1',load_img(TEX+'cypress_leaf_diff_512.png'),load_img(TEX+'cypress_leaf_nor_512.png',True),rough=0.8,cutoff=0.4)
fol=MeshBuf(); fol1=MeshBuf()
FOL_BUDGET=min(28000,39200-wood.tris())
# blobs: each pad = 3..6 lumpy sub-blobs
blobs=[]
for p in pads:
    nb=rnd.randint(3,6)
    for b in range(nb):
        a=rnd.uniform(0,2*math.pi); r=rnd.uniform(0.2,0.6)
        c=p['c']+Vector((math.cos(a)*p['rx']*r,math.sin(a)*p['ry']*r,rnd.uniform(-0.15,0.25)*p['rz']))
        s=rnd.uniform(0.55,0.8)
        blobs.append(dict(c=c,rx=p['rx']*s,ry=p['ry']*s,rz=p['rz']*rnd.uniform(0.8,1.15),pad=p))
vol=sum(b['rx']*b['ry'] for b in blobs)
def covered(c):
    # how many other blobs lie above this point (crude occlusion)
    k=0
    for b in blobs:
        if b['c'].z>c.z+0.8 and (b['c'].xy-c.xy).length<b['rx']*1.1: k+=1
    return k
for b in blobs:
    b['occ']=covered(b['c'])
ncards=FOL_BUDGET//2
for b in blobs:
    n=max(8,int(ncards*b['rx']*b['ry']/vol))
    occ=0.62**min(b['occ'],3)
    for i in range(n):
        # point near the upper/outer surface of the ellipsoid
        while True:
            d=Vector((rnd.gauss(0,1),rnd.gauss(0,1),rnd.gauss(0,1)*0.9+0.35))
            if d.length>1e-3: break
        d.normalize()
        f=rnd.uniform(0.45,0.92)**0.6
        loc=b['c']+Vector((d.x*b['rx'],d.y*b['ry'],d.z*b['rz']))*f
        sn=Vector((d.x/b['rx'],d.y/b['ry'],d.z/b['rz'])).normalized()   # ellipsoid normal
        cardn=(sn+UP*0.15+Vector((rnd.uniform(-.45,.45),rnd.uniform(-.45,.45),rnd.uniform(-.45,.45)))).normalized()
        shade_n=(sn*0.75+UP*0.35).normalized()
        h=(d.z*f+1)/2
        ao=(0.28+0.62*h**1.3)*(0.55+0.45*occ)
        tint=rnd.uniform(0.88,1.1); yel=rnd.uniform(0.95,1.08)
        col=(ao*tint*yel,ao*tint,ao*tint*0.95,1.0)
        size=rnd.uniform(0.65,1.1)*(0.85+0.3*min(b['rx'],2.5)/2.5)
        card(fol,loc,cardn,size,rnd.uniform(0,6.28),rnd.random()<0.5,shade_n,col)
    # lod1: one cap card + 4 outward-tilted side cards per blob
    r=max(b['rx'],b['ry']); a0=rnd.uniform(0,6.28)
    card(fol1,b['c']+Vector((0,0,b['rz']*0.35)),(UP+Vector((rnd.uniform(-.2,.2),rnd.uniform(-.2,.2),0))).normalized(),r*1.5,rnd.uniform(0,6.28),rnd.random()<0.5,UP,(0.85*(0.6+0.4*occ),)*2+(0.8*(0.6+0.4*occ),1))
    for q in range(4):
        a=a0+q*math.pi/2; d=Vector((math.cos(a),math.sin(a),0))
        loc=b['c']+Vector((d.x*b['rx']*0.55,d.y*b['ry']*0.55,-b['rz']*0.1))
        cn=(d+UP*0.45).normalized()
        ao=0.6*(0.6+0.4*occ)
        card(fol1,loc,cn,r*1.4,rnd.uniform(0,6.28),rnd.random()<0.5,(d*0.7+UP*0.3).normalized(),(ao,ao,ao*0.95,1))
print('fol tris',fol.tris(),'lod1',fol1.tris())

objs=[wood.build(f'cypress_{VAR}_trunk',bark),fol.build(f'cypress_{VAR}_foliage',leaf)]
objs1=[wood1.build(f'cypress_{VAR}_lod1_trunk',bark1),fol1.build(f'cypress_{VAR}_lod1_foliage',leaf1)]
# trunk normals: plain smooth (no custom), foliage custom
for o in objs1: o.hide_set(True)
export_glb(objs,f'cypress_{VAR}')
for o in objs1: o.hide_set(False)
export_glb(objs1,f'cypress_{VAR}_lod1')
mn,mx=bbox(objs)
preview_views(objs,f'cypress_{VAR}',[('',8,30,0.55),('_top',50,120,0.5),('_close',4,250,0.22,(2,0,4))],hide=objs1)
preview_views(objs1,f'cypress_{VAR}_lod1',[('',8,30,0.55)],hide=objs)
print('RESULT',VAR,'tris',tris(objs),'lod1',tris(objs1),'bbox',[round(v,2) for v in mn],[round(v,2) for v in mx])
