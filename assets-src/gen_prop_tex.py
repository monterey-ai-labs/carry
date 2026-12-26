import numpy as np, sys
from PIL import Image, ImageDraw, ImageFilter
sys.path.insert(0,'assets-src')
from imgutil import box
rng=np.random.default_rng(4)
def normal_from_h(h,st):
    gx=np.zeros_like(h); gy=np.zeros_like(h)
    gx[:,1:-1]=h[:,2:]-h[:,:-2]; gy[1:-1,:]=h[2:,:]-h[:-2,:]
    n=np.dstack([-gx*st,gy*st,np.ones_like(h)]); n/=np.linalg.norm(n,axis=2,keepdims=True)
    return ((n*0.5+0.5)*255).astype(np.uint8)
# ---- flag: 1024 x 717 mapped to 0.5 x 0.35 m. weave + hems + soft wrinkles
W,H=1024,1024
y,x=np.mgrid[0:H,0:W].astype(np.float32)
P=3.0  # weave period px
warp=np.sin(x*2*np.pi/P); weft=np.sin(y*2*np.pi/P)
chk=np.sign(np.sin(x*np.pi/P))*np.sign(np.sin(y*np.pi/P))
weave=(0.5+0.5*warp*(chk>0)+0.5*weft*(chk<0))
noise=box(rng.random((H,W)).astype(np.float32),6)
wr=box(rng.random((H,W)).astype(np.float32)*1.0,40); wr=(wr-wr.mean())/wr.std()
h=weave*0.25+wr*0.35
# hems: sleeve at x<60 (pole side), hem at fly edge x>990, top/bottom hems 14px
hem=np.zeros((H,W),np.float32)
hem[:, :62]=1; hem[:, -26:]=1; hem[:18,:]=1; hem[-18:,:]=1
stitch=((np.abs(x-58)<1.2)|(np.abs(x-(W-24))<1.2)|(np.abs(y-16)<1.2)|(np.abs(y-(H-16))<1.2))&((x+y)%9<5)
h+=hem*0.6
base=np.array([1.0,0.84,0.0])*255
col=np.ones((H,W,3))*base*(0.93+0.07*weave[...,None])*(0.97+0.06*(noise[...,None]-0.5))
col*=1-0.08*hem[...,None]
col[stitch]=col[stitch]*0.82
Image.fromarray(np.clip(col,0,255).astype(np.uint8)).save('tex/flag_diff.jpg',quality=92)
Image.fromarray(normal_from_h(h.astype(np.float32),2.0)).save('tex/flag_nor.jpg',quality=92)
# ---- nylon (golf bag) tileable 512: ripstop grid + fine weave
N=512
y,x=np.mgrid[0:N,0:N].astype(np.float32)
fine=0.5+0.25*np.sin(x*2*np.pi/2.0)+0.25*np.sin(y*2*np.pi/2.0)
rip=((x%32<2)|(y%32<2)).astype(np.float32)
h=fine*0.3+rip*0.8
Image.fromarray(normal_from_h(h,1.5)).save('tex/nylon_nor.jpg',quality=92)
# ---- knit (headcovers) 512 tileable: rows of V stitches
k=np.abs(((x%16)-8))/8.0; row=(y+k*8)%16/16.0
h=np.sin(row*np.pi)**0.5
Image.fromarray(normal_from_h(h.astype(np.float32),3.0)).save('tex/knit_nor.jpg',quality=92)
# ---- rubber grip 256 tileable: diamond knurl
G=256
y,x=np.mgrid[0:G,0:G].astype(np.float32)
h=np.abs(np.sin((x+y)*2*np.pi/16))*np.abs(np.sin((x-y)*2*np.pi/16))
Image.fromarray(normal_from_h(h.astype(np.float32),3.0)).save('tex/grip_nor.jpg',quality=92)
print('ok')
