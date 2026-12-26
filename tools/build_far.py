"""Distant terrain ring: USGS 3DEP (~20 m) and USGS imagery over a 24 km box around the course, for the Carmel Bay /
Point Lobos / Del Monte Forest horizon. Output public/course/pebble/far.bin (Float32 300x300 heights, row 0 north,
80 m spacing, centre at the course origin) and far.jpg (2048 px)."""
import os, json
import numpy as np
from PIL import Image
D = os.path.expanduser('~/carry-golf/data/raw/far'); OUT = os.path.expanduser('~/carry-golf/public/course/pebble')
dem = np.array(Image.open(f'{D}/dem30.tif'), np.float32)          # 1200x1200, 20 m, bbox 582900..606900 / 4035100..4059100
dem[~np.isfinite(dem) | (dem > 2000) | (dem < -100)] = -5
dem = np.where(dem < 0.3, -4.0, dem)                               # sea stays under the ocean surface
N = 300
small = dem.reshape(N, 4, N, 4).mean(axis=(1, 3)).astype(np.float32)
from scipy import ndimage
im = np.asarray(Image.open(f'{D}/img.jpg').convert('RGB').resize((N, N), Image.BOX), np.float32)
r, g, b = im[..., 0], im[..., 1], im[..., 2]
seaimg = ((r > 225) & (g > 225) & (b > 225)) | ((b > g + 8) & (b > r + 15))
print('sea by image', int((seaimg & (small > 0.5)).sum()))
small[seaimg & (small < 25)] = -4.0
land = small > 0.5
lab, n = ndimage.label(land)
sizes = ndimage.sum(land, lab, range(1, n + 1))
keep = 1 + int(np.argmax(sizes))                   # at 80 m all real land joins the mainland; the rest is surf/no-data
print('land components', n, 'dropped cells', int(land.sum() - sizes.max()))
small[land & (lab != keep)] = -4.0
# lone spikes: more than 60 m above the median of their 3x3
med = ndimage.median_filter(small, 3)
sp = small - med > 60; print('spikes', int(sp.sum())); small[sp] = med[sp]
small = small.astype(np.float32)
small.tofile(f'{OUT}/far.bin')
Image.open(f'{D}/img.jpg').convert('RGB').resize((2048, 2048), Image.LANCZOS).save(f'{OUT}/far.jpg', quality=88)
# course origin = UTM (594900, 4047100); box centre = (594900, 4047100): already centred
json.dump({'n': N, 'size': 24000, 'center': [0, 0]}, open(f'{OUT}/far.json', 'w'))
print('far', small.shape, float(small.min()), float(small.max()))
