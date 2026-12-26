"""Course furniture: rakes at bunker edges, bench + ball washer beside each hole's back tee.
Output public/course/pebble/props.json {rakes: [[x,z,rot]], tees: [[x,z,rot,kind]]}  kind 0 bench, 1 ball washer
"""
import json, os, math
import numpy as np
from PIL import Image
from scipy import ndimage as ndi
from osm_lib import X0, Y0, X1, Y1
ROOT = os.path.expanduser('~/carry-golf'); OUT = f'{ROOT}/public/course/pebble'
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2
cls = np.array(Image.open(f'{OUT}/surface.png'))   # 0.5 m
course = json.load(open(f'{OUT}/course.json'))
rng = np.random.default_rng(5)
def w2px(x, z): return int((Y1 - (CY - z)) / 0.5), int((x + CX - X0) / 0.5)
def px2w(r, c): return X0 + (c + 0.5) * 0.5 - CX, -((Y1 - (r + 0.5) * 0.5) - CY)
bunker = cls == 5
lab, n = ndi.label(bunker)
sizes = ndi.sum(bunker, lab, range(1, n + 1))
rakes = []
edge = bunker & ~ndi.binary_erosion(bunker, iterations=2)
for i in range(1, n + 1):
    if sizes[i - 1] < 40: continue      # < 10 m2
    rr, cc = np.nonzero(edge & (lab == i))
    if len(rr) == 0: continue
    k = rng.integers(len(rr))
    r, c = rr[k], cc[k]
    cy, cx = ndi.center_of_mass(lab == i)
    x, z = px2w(r, c); mx, mz = px2w(cy, cx)
    rot = math.atan2(mz - z, mx - x)   # handle points into the bunker
    rakes.append([round(x, 2), round(z, 2), round(rot, 3)])
tees = []
for h in course['holes']:
    t = h['tees'][0]['pos']
    nxt = h['line'][1] if len(h['line']) > 1 else h['pin']
    ax, az = nxt[0] - t[0], nxt[1] - t[1]; L = math.hypot(ax, az) or 1; ax /= L; az /= L
    for kind, side, back in ((0, -9.0, -4.0), (1, -7.5, -6.5)):
        x = t[0] + ax * back - az * side; z = t[1] + az * back + ax * side
        r, c = w2px(x, z)
        if 0 <= r < cls.shape[0] and 0 <= c < cls.shape[1] and cls[r, c] in (1, 11, 13, 10):
            tees.append([round(x, 2), round(z, 2), round(math.atan2(az, ax), 3), kind])
json.dump({'rakes': rakes, 'tees': tees}, open(f'{OUT}/props.json', 'w'))
print('rakes', len(rakes), 'tee props', len(tees))
