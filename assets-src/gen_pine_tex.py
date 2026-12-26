# Monterey pine foliage card: twigs carrying dense starburst tufts of long needles (foxtail look).
import numpy as np, math, random, sys
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0,'assets-src')
from imgutil import bleed
random.seed(11)
S=2048
col=Image.new('RGBA',(S,S),(0,0,0,0)); hgt=Image.new('L',(S,S),0)
dc=ImageDraw.Draw(col); dh=ImageDraw.Draw(hgt)
NEED=[(36,60,25),(46,72,29),(32,54,23),(58,86,34),(42,66,27)]
def needle(x,y,ang,L,w,lt):
    pts=[];c=random.uniform(-0.2,0.2)/L;a=ang
    for k in range(6):
        pts.append((x,y)); x+=math.cos(a)*L/5; y+=math.sin(a)*L/5; a+=c*L/5
    base=random.choice(NEED); j=random.uniform(0.75,1.15)*lt
    cc=tuple(min(255,int(v*j)) for v in base)
    dc.line(pts,fill=cc+(255,),width=w)
    dc.line(pts[2:],fill=tuple(min(255,int(v*1.3)) for v in cc)+(255,),width=max(1,w//2))
    hv=random.randint(140,230); dh.line(pts,fill=hv-60,width=w); dh.line(pts[2:],fill=hv,width=max(1,w//2))
def tuft(x,y,ang,L,n):
    # needles in a forward fan; back ones first (darker) then front
    for q in range(n):
        f=q/n
        spread=random.gauss(0,0.75)
        needle(x,y,ang+spread,L*random.uniform(0.7,1.05),random.choice((8,9,10)),0.55+0.6*f)
def twig(x,y,ang,L):
    pts=[];a=ang;n=24
    for k in range(n+1):
        pts.append((x,y)); x+=math.cos(a)*L/n; y+=math.sin(a)*L/n; a+=random.uniform(-0.04,0.04)
    dc.line(pts,fill=(70,52,36,255),width=14); dh.line(pts,fill=110,width=14)
    # needles all along the shoot pointing forward, then terminal tuft
    for k in range(4,n+1,2):
        px,py=pts[k]
        for q in range(7):
            side=random.choice((-1,1))
            needle(px,py,ang+side*random.uniform(0.35,0.9),random.uniform(220,300),random.choice((7,8)),0.55+0.4*k/n)
    tuft(pts[-1][0],pts[-1][1],ang,340,45)
base=(S/2,S*0.98)
for i in range(8):
    a=-math.pi/2+random.uniform(-1.15,1.15)
    twig(base[0]+random.uniform(-80,80),base[1],a,random.uniform(S*0.42,S*0.62))
col=col.resize((1024,1024),Image.LANCZOS); hgt=hgt.filter(ImageFilter.GaussianBlur(1.5)).resize((1024,1024),Image.LANCZOS)
a=np.array(col).astype(np.float32); alpha=a[...,3]
rgb=bleed(a[...,:3],alpha>8)
Image.fromarray(np.dstack([np.clip(rgb,0,255),alpha]).astype(np.uint8),'RGBA').save('tex/pine_needles_diff.png',optimize=True)
h=np.array(hgt).astype(np.float32)/255
gx=np.zeros_like(h); gy=np.zeros_like(h)
gx[:,1:-1]=h[:,2:]-h[:,:-2]; gy[1:-1,:]=h[2:,:]-h[:-2,:]
n=np.dstack([-gx*5,gy*5,np.ones_like(h)]); n/=np.linalg.norm(n,axis=2,keepdims=True)
Image.fromarray(((n*0.5+0.5)*255).astype(np.uint8)).save('tex/pine_needles_nor.png')
for nm in ['pine_needles_diff.png','pine_needles_nor.png']:
    Image.open('tex/'+nm).resize((512,512),Image.LANCZOS).save('tex/'+nm.replace('.png','_512.png'),optimize=True)
print('cov',(alpha>128).mean())
