# Procedural Monterey cypress foliage card: dense cluster of cord-like scale-leaf sprays.
import numpy as np, math, random, sys
from PIL import Image, ImageDraw, ImageFilter
SEED=int(sys.argv[1]) if len(sys.argv)>1 else 3
OUTN=sys.argv[2] if len(sys.argv)>2 else 'cypress_leaf'
random.seed(SEED); np.random.seed(SEED)
S=2048  # supersample, downsample to 1024
col=Image.new('RGBA',(S,S),(0,0,0,0)); hgt=Image.new('L',(S,S),0)
dc=ImageDraw.Draw(col); dh=ImageDraw.Draw(hgt)
cx,cy=S/2,S/2
R=S*0.47
def inside(x,y): 
    return (x-cx)**2+(y-cy)**2 < R*R
def scale(x,y,ang,w,l,base,tip,depth):
    # one scale leaf: elongated ellipse drawn as polygon, plus lighter inner highlight
    ca,sa=math.cos(ang),math.sin(ang)
    pts=[];pts2=[]
    for k in range(14):
        t=2*math.pi*k/14
        u=math.cos(t)*l*0.5; v=math.sin(t)*w*0.5
        pts.append((x+u*ca-v*sa,y+u*sa+v*ca))
        pts2.append((x+(u*0.6+l*0.08)*ca-v*0.55*sa,y+(u*0.6+l*0.08)*sa+v*0.55*ca))
    c=tuple(int(base[i]*(1-tip)+TIP[i]*tip) for i in range(3))
    jit=random.uniform(0.85,1.12)
    c=tuple(min(255,int(v*jit)) for v in c)
    dc.polygon(pts,fill=c+(255,))
    hi=tuple(min(255,int(v*1.25+6)) for v in c)
    dc.polygon(pts2,fill=hi+(255,))
    hv=int(90+depth*25+random.uniform(-10,10))
    dh.polygon(pts,fill=max(0,hv-35)); dh.polygon(pts2,fill=min(255,hv+15))
BASES=[(30,52,24),(36,60,26),(26,46,22),(40,64,28)]
TIP=(92,118,48)
def spray(x,y,ang,length,w,depth,base):
    step=w*0.55; n=int(length/step); side=1
    curv=random.uniform(-0.004,0.004)*(3 if depth<2 else 1)
    for i in range(n):
        t=i/max(1,n-1)
        ang+=curv*step+random.uniform(-0.03,0.03)
        x+=math.cos(ang)*step; y+=math.sin(ang)*step
        if not inside(x,y): return
        ww=w*(1-0.45*t)
        # paired decussate scales on a cord: centre + 2 sides
        tipness=max(0,(t-0.55)/0.45)*0.8 + (0.25 if depth==0 else 0)
        for s in (-1,1):
            scale(x+math.cos(ang+s*1.57)*ww*0.22,y+math.sin(ang+s*1.57)*ww*0.22,ang+s*0.35,ww*0.55,ww*1.25,base,tipness,depth)
        scale(x,y,ang,ww*0.6,ww*1.1,base,tipness,depth)
        if depth>0 and i>2 and i%max(2,int(5-depth))==0 and random.random()<0.85:
            side=-side
            a2=ang+side*random.uniform(0.5,0.95)
            spray(x,y,a2,length*(1-t)*random.uniform(0.45,0.7),w*0.78,depth-1,base)
# draw many sprays from the centre region outward, back to front
sprays=[]
for k in range(int(sys.argv[3]) if len(sys.argv)>3 else 70):
    a=random.uniform(0,2*math.pi)
    r0=random.uniform(0,R*0.35)
    x=cx+math.cos(a)*r0; y=cy+math.sin(a)*r0
    sprays.append((x,y,a+random.uniform(-0.5,0.5)))
random.shuffle(sprays)
# under-layer filling the centre
for k in range(30):
    a=random.uniform(0,2*math.pi); r0=random.uniform(R*0.05,R*0.3)
    spray(cx-math.cos(a)*r0,cy-math.sin(a)*r0,a,random.uniform(R*0.35,R*0.6),random.uniform(16,20),2,BASES[2])
for (x,y,a) in sprays:
    spray(x,y,a,random.uniform(R*0.4,R*0.8),random.uniform(17,23),3,random.choice(BASES))
col=col.resize((1024,1024),Image.LANCZOS); hgt=hgt.filter(ImageFilter.GaussianBlur(2)).resize((1024,1024),Image.LANCZOS)
a=np.array(col).astype(np.float32)
# darken colour towards cluster centre (self-shadowing) and dilate colour into transparent area to avoid fringe
yy,xx=np.mgrid[0:1024,0:1024]; rr=np.sqrt((xx-512)**2+(yy-512)**2)/(512*0.94)
shade=(0.80+0.20*np.clip(rr,0,1))*0.82
a[...,:3]*=shade[...,None]
alpha=a[...,3]
rgb=a[...,:3]
import sys as _s; _s.path.insert(0,'assets-src')
from imgutil import bleed
rgb=bleed(rgb,alpha>8)
from PIL import Image as I
out=np.dstack([np.clip(rgb,0,255),alpha]).astype(np.uint8)
I.fromarray(out,'RGBA').save(f'tex/{OUTN}_diff.png',optimize=True)
# normal map from height
h=np.array(hgt).astype(np.float32)/255.0
gx=np.zeros_like(h); gy=np.zeros_like(h)
gx[:,1:-1]=(h[:,2:]-h[:,:-2]); gy[1:-1,:]=(h[2:,:]-h[:-2,:])
st=6.0
n=np.dstack([-gx*st,gy*st,np.ones_like(h)])   # OpenGL convention: +Y up (image rows go down)
n/=np.linalg.norm(n,axis=2,keepdims=True)
nm=((n*0.5+0.5)*255).astype(np.uint8)
I.fromarray(nm,'RGB').save(f'tex/{OUTN}_nor.png')
print('ok', (alpha>128).mean())
