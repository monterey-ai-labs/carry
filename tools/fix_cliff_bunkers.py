"""Patch an existing build: bunker cells at sea level (below a cliff) become beach; re-derive their height shaping and splats.
Same rule as build_course.py (cls BUNKER & height < 1.6 m -> BEACH). Run with a python that has scipy."""
import json, numpy as np
from PIL import Image
from scipy import ndimage as ndi
from bunker_lips import new_shape
D = 'public/course/pebble'
meta = json.load(open(f'{D}/course.json')); W, H = meta['height']['w'], meta['height']['h']
C = {n: i for i, n in enumerate(meta['classes'])}
cls = np.array(Image.open(f'{D}/surface.png'))
Hs = np.fromfile(f'{D}/height.bin', dtype=np.float32).reshape(H, W)
hz = np.kron(Hs, np.ones((2, 2), np.float32))
down = lambda m: m.reshape(H, 2, W, 2).mean((1, 3))
protect = down(np.isin(cls, [C['green'], C['tee'], C['water']])) > 0.25
bad = (cls == C['bunker']) & (hz < 1.6)
print('cells reclassified', int(bad.sum()))
old = new_shape(down(cls == C['bunker']), protect)
cls[bad] = C['beach']
d = new_shape(down(cls == C['bunker']), protect) - old
print('height delta', float(d.min()), float(d.max()))
(Hs + d).astype(np.float32).tofile(f'{D}/height.bin')
Image.fromarray(cls).save(f'{D}/surface.png')
def soft(mask, s=0.7):
    return np.clip(ndi.gaussian_filter(mask.astype(np.float32), s) * 255, 0, 255).astype(np.uint8)
s0 = np.array(Image.open(f'{D}/splat0.png')); s1 = np.array(Image.open(f'{D}/splat1.png'))
s0[..., 2] = soft(cls == C['bunker'], 0.5); s1[..., 1] = soft(cls == C['beach'], 1.2)
Image.fromarray(s0, 'RGBA').save(f'{D}/splat0.png'); Image.fromarray(s1, 'RGBA').save(f'{D}/splat1.png')
