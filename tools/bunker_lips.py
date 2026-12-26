"""Bunker shape v2: deeper bowl with a steeper face and a raised grass lip ring around each bunker.
Shared by build_course.py; run directly to patch an existing height.bin in place (applies new minus old shape)."""
import numpy as np
from scipy import ndimage as ndi

def old_shape(bk):
    inner = ndi.distance_transform_edt(bk > 0.5)
    return -np.clip(inner / 3.0, 0, 1) ** 0.7 * 0.55

def new_shape(bk, protect):
    """bk: 1 m bunker fraction; protect: cells never raised (greens, tees, water)."""
    m = bk > 0.5
    inner = ndi.distance_transform_edt(m)
    bowl = -np.clip(inner / 2.2, 0, 1) ** 0.55 * 0.8
    outer = ndi.distance_transform_edt(~m)
    lip = 0.32 * np.clip(1 - (outer - 0.5) / 2.6, 0, 1) ** 1.6 * (~m)
    lip *= np.clip(ndi.distance_transform_edt(~protect) / 2.0, 0, 1)   # fade out before greens/tees/water
    lip = ndi.gaussian_filter(lip, 0.6)
    return bowl + lip

if __name__ == '__main__':
    import json
    from PIL import Image
    D = 'public/course/pebble'
    meta = json.load(open(f'{D}/course.json'))
    W, H = meta['height']['w'], meta['height']['h']
    cls = np.asarray(Image.open(f'{D}/surface.png'))
    names = meta['classes']
    C = {n: i for i, n in enumerate(names)}
    down = lambda mask: mask.reshape(H, 2, W, 2).mean((1, 3))
    bk = down(cls == C['bunker'])
    protect = down(np.isin(cls, [C['green'], C['tee'], C['water']])) > 0.25
    Hs = np.fromfile(f'{D}/height.bin', dtype=np.float32).reshape(H, W)
    d = new_shape(bk, protect) - old_shape(bk)
    print('delta min/max', d.min(), d.max(), 'cells changed', int((np.abs(d) > 0.01).sum()))
    (Hs + d).astype(np.float32).tofile(f'{D}/height.bin')
