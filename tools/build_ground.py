"""Ground cover scatter: iceplant mats on the coastal bluffs, shrubs, ferns and grass tussocks in the natural areas
seen from the course. Positions follow the aerial photo (only where it is green) and avoid play areas, buildings, paths.
Output public/course/pebble/ground.bin Float32 [x, z, rot, scale, type] (type 0 iceplant, 1 grass, 2 shrub_a, 3 shrub_b,
4 shrub_c, 5 fern)
"""
import os, json
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from osm_lib import X0, Y0, X1, Y1

ROOT = os.path.expanduser('~/carry-golf'); OUT = f'{ROOT}/public/course/pebble'
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2
cls = np.array(Image.open(f'{OUT}/surface.png'))          # 0.5 m, row 0 north
col = np.array(Image.open(f'{OUT}/color.jpg').convert('RGB')).astype(np.float32)
if col.shape[:2] != cls.shape:
    col = np.array(Image.fromarray(col.astype(np.uint8)).resize(cls.shape[::-1], Image.BILINEAR)).astype(np.float32)
rng = np.random.default_rng(11)
S = 0.5
play = np.isin(cls, [1, 2, 3, 4, 5, 6, 10, 11])
water = cls == 7
bldg = cls == 14
try:
    bm = np.load(f'{ROOT}/data/dsm/bldg_mask.npy')
    bm = np.array(Image.fromarray(bm.astype(np.uint8) * 255).resize(cls.shape[::-1], Image.NEAREST)) > 0
    bldg = bm
except Exception as e:
    print('no bldg mask', e)
d_play = ndi.distance_transform_edt(~play) * S
d_water = ndi.distance_transform_edt(~water) * S
d_bldg = ndi.distance_transform_edt(~bldg) * S
r, g, b = col[..., 0], col[..., 1], col[..., 2]
green = (g > r * 1.02) & (g > b * 1.05)
natural = np.isin(cls, [0, 12, 13, 14]) & ~water & (d_bldg > 2.5) & (d_play > 1.5)

def scatter(mask, per_m2, types, probs, smin, smax):
    idx = np.flatnonzero(mask)
    n = rng.poisson(len(idx) * S * S * per_m2)
    if n == 0 or len(idx) == 0: return np.zeros((0, 5), np.float32)
    pick = rng.choice(idx, n)
    rr, cc = np.unravel_index(pick, mask.shape)
    x = X0 + (cc + rng.random(n)) * S - CX
    z = -((Y1 - (rr + rng.random(n)) * S) - CY)
    t = rng.choice(types, n, p=probs)
    return np.stack([x, z, rng.random(n) * 6.283, rng.uniform(smin, smax, n), t], 1).astype(np.float32)

parts = []
# iceplant: the band of land just above the sea, densest at the edge
ice = natural & (d_water < 22) & (cls != 9) & ~(np.isin(cls, [8]))
edge = ice & (d_water < 10)
parts.append(scatter(edge, 0.55, [0], [1.0], 0.9, 1.6))
parts.append(scatter(ice & ~edge, 0.18, [0, 1], [0.7, 0.3], 0.8, 1.4))
# shrubs, ferns and tussocks where the photo is green, in the strip visible from play
vis = natural & green & (d_play < 90) & (d_water >= 8)
near = vis & (d_play < 25)
parts.append(scatter(near, 0.10, [1, 2, 3, 4, 5], [0.35, 0.2, 0.15, 0.2, 0.1], 0.8, 1.5))
parts.append(scatter(vis & ~near, 0.04, [1, 2, 3, 4], [0.25, 0.25, 0.25, 0.25], 0.9, 1.7))
# tussocks along the rough's outer edge (native grass fringe)
fringe = natural & (d_play < 4) & green
parts.append(scatter(fringe, 0.25, [1], [1.0], 0.9, 1.6))
arr = np.concatenate(parts)
arr.tofile(f'{OUT}/ground.bin')
print('ground cover', len(arr), 'by type', np.bincount(arr[:, 4].astype(int), minlength=6))
