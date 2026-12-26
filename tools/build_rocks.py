"""Coastal rocks: instances of the scanned rock GLBs along the Pebble Beach shoreline (seawall boulders, shelves).
Output public/course/pebble/rocks.json {"rocks": [[x, z, y, scale, rotY, type], ...]}
types: 0 rock_coast_rocks_05 (4 m boulder), 1 rock_coast_land_rocks_03 (9 m), 2 rock_coast_rocks_01 (60 m shelf), 3 rock_coast_rocks_02 (46 m shelf)
"""
import json, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from osm_lib import X0, Y0, X1, Y1
ROOT = os.path.expanduser('~/carry-golf'); OUT = f'{ROOT}/public/course/pebble'
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2
H = np.fromfile(f'{OUT}/height.bin', np.float32).reshape(2600, 3000)
cls = np.array(Image.open(f'{OUT}/surface.png'))[::2, ::2]   # 1 m
sea = cls == 7
land = ~sea
d_sea = ndi.distance_transform_edt(land)      # m from sea for land cells
d_land = ndi.distance_transform_edt(sea)      # m from land for sea cells
PLAY = np.isin(cls, [2, 3, 4, 5, 6, 10, 11])
d_play = ndi.distance_transform_edt(~PLAY)
slope = np.hypot(*np.gradient(ndi.gaussian_filter(H, 1.0)))
rng = np.random.default_rng(11)
rocks = []
def add(r, c, typ, sc):
    x = X0 + c + 0.5 - CX; z = -((Y1 - r - 0.5) - CY)
    rocks.append([round(x, 2), round(z, 2), round(float(H[r, c]), 2), round(sc, 2), round(rng.uniform(0, 6.283), 3), typ])
# 1) boulders in the surf band and up the bluff face: land within 7 m of the sea or sea within 4 m of land, low elevation
band = ((land & (d_sea <= 7)) | (sea & (d_land <= 4))) & (H < 9) & (d_play > 2.5)
rr, cc = np.nonzero(band)
sel = rng.random(len(rr)) < 0.055
for r, c in zip(rr[sel], cc[sel]):
    s = slope[r, c]
    if land[r, c] and s > 0.9: continue          # a boulder on a near-vertical face would hang in the air
    if rng.random() < 0.75: add(r, c, 0, rng.uniform(0.35, 1.0) * (1.2 if s > 0.5 else 1.0))
    else: add(r, c, 1, rng.uniform(0.25, 0.6))
# 2) rock class (9) and steep bluff faces near the sea: larger boulders
rock_area = ((cls == 9) | ((slope > 0.6) & (d_sea < 25) & land)) & (d_play > 3)
rr, cc = np.nonzero(rock_area)
sel = rng.random(len(rr)) < 0.02
for r, c in zip(rr[sel], cc[sel]):
    if slope[r, c] > 1.1: continue
    add(r, c, 1, rng.uniform(0.4, 0.9))
# 3) flat tidal shelves offshore near land
shelf = sea & (d_land > 3) & (d_land < 25)
rr, cc = np.nonzero(shelf)
sel = rng.random(len(rr)) < 0.0012
for r, c in zip(rr[sel], cc[sel]):
    add(r, c, 2 + int(rng.integers(0, 2)), rng.uniform(0.15, 0.35))
json.dump({'rocks': rocks}, open(f'{OUT}/rocks.json', 'w'))
print('rocks', len(rocks), np.bincount([r[5] for r in rocks]))
