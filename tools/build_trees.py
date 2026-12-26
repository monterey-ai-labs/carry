"""Tree instances for the game: from lidar tree tops (data/dsm/trees.json) when available, else from the aerial canopy mask.
Output public/course/pebble/trees.json: {"trees": [[x, z, ground_y, height, crown_r, species, rot], ...]}
species: 0-2 cypress a/b/c, 3-4 pine a/b. World frame x = E - CX, z = -(N - CY).
"""
import json, os
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from osm_lib import X0, Y0, X1, Y1
ROOT = os.path.expanduser('~/carry-golf'); OUT = f'{ROOT}/public/course/pebble'
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2
H = np.fromfile(f'{OUT}/height.bin', np.float32).reshape(2600, 3000)
cls = np.array(Image.open(f'{OUT}/surface.png'))
sea = cls == 7
dist_sea = ndi.distance_transform_edt(~sea) * 0.5
# direction away from the sea (for the windswept lean)
gy, gx = np.gradient(ndi.gaussian_filter(dist_sea, 20))
rng = np.random.default_rng(3)
src = f'{ROOT}/data/dsm/trees.json'
trees = []
PLAY = {2, 3, 4, 5, 6, 10}  # fairway green tee bunker path fringe: never put a tree here
def h_at(x, z):
    c = int(np.clip(x - (X0 - CX), 0, 2999)); r = int(np.clip(z + (Y1 - CY), 0, 2599)); return float(H[r, c])
if os.path.exists(src):
    raw = json.load(open(src))
    pts = raw['trees'] if isinstance(raw, dict) else raw
    for t in pts:
        xu, yu, gz, ht, cr = t[:5]
        x, z = xu - CX, -(yu - CY)
        r2, c2 = int((Y1 - yu) / 0.5), int((xu - X0) / 0.5)
        if not (0 <= r2 < 5200 and 0 <= c2 < 6000): continue
        if cls[r2, c2] in PLAY: continue
        trees.append((x, z, r2, c2, float(ht), float(cr)))
    print('lidar trees', len(trees))
else:
    canopy = (cls == 13)
    # one tree per ~6 m cell where the cell is mostly canopy
    step = 12  # px at 0.5 m = 6 m
    for r in range(0, 5200 - step, step):
        for c in range(0, 6000 - step, step):
            blk = canopy[r:r + step, c:c + step]
            f = blk.mean()
            if f < 0.45 or rng.random() > f: continue
            rr = r + rng.integers(step); cc = c + rng.integers(step)
            if cls[rr, cc] in PLAY: continue
            x = X0 + cc * 0.5 - CX; z = -((Y1 - rr * 0.5) - CY)
            ht = rng.uniform(8, 17) * (0.75 + 0.5 * f)
            trees.append((x, z, rr, cc, ht, ht * 0.55))
    print('canopy trees', len(trees))
outl = []
for x, z, r2, c2, ht, cr in trees:
    ds = dist_sea[r2, c2]
    p_cyp = 0.85 if ds < 120 else 0.45 if ds < 400 else 0.15
    sp = int(rng.integers(0, 3)) if rng.random() < p_cyp else 3 + int(rng.integers(0, 2))
    # +X of the model = crown reach; point it away from the sea (downwind of the onshore breeze)
    ax, az = gx[r2, c2], gy[r2, c2]
    rot = float(np.arctan2(az, ax)) if (ax * ax + az * az) > 1e-8 else rng.uniform(0, 6.28)
    rot += rng.normal(0, 0.35)
    outl.append([round(x, 2), round(z, 2), round(h_at(x, z), 2), round(ht, 1), round(cr, 1), sp, round(rot, 3)])
json.dump({'trees': outl}, open(f'{OUT}/trees.json', 'w'))
print('wrote', len(outl), 'species', np.bincount([t[5] for t in outl]))
