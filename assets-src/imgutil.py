import numpy as np
def box(a,r):
    # separable box blur, edge-clamped, works on 2D float
    k=2*r+1
    p=np.pad(a,((r+1,r),(0,0)),mode='edge'); c=np.cumsum(p,0); a=(c[k:]-c[:-k])/k
    p=np.pad(a,((0,0),(r+1,r)),mode='edge'); c=np.cumsum(p,1); return (c[:,k:]-c[:,:-k])/k
def bleed(rgb,mask):
    """fill rgb where mask==0 with nearby colours (avoid dark alpha fringes)"""
    m=(mask>0).astype(np.float32)
    acc=rgb*m[...,None]; w=m.copy(); out=rgb.copy(); done=m>0
    for r in (1,2,4,8,16,32,64):
        bw=box(w,r)
        bc=np.stack([box(acc[...,c],r) for c in range(3)],-1)
        new=(~done)&(bw>1e-3)
        out[new]=bc[new]/bw[new][...,None]
        done|=new
    return out
