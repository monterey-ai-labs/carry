"""Build the Pebble Beach course data for the game from public sources.

Inputs (data/raw): dem.npy (USGS 3DEP 1 m lidar bare earth), naip/ tiles (USGS NAIP 0.5 m RGB + 1 m NIR),
golf.json (OpenStreetMap golf features).
Outputs (public/course/pebble): height.bin (Float32, 1 m), surface.png (class ids, 0.5 m), splat0/1.png (soft
material weights, 0.5 m), color.jpg (aerial colour, 0.5 m), water.png (shore distance), course.json (holes).
World frame used by the game: x = east - CX, y = height, z = -(north - CY). Metres.
"""
import json, os, glob
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
from shapely.geometry import Point, LineString, Polygon, MultiPolygon
from osm_lib import load, features, way_coords, PEBBLE_HOLES, X0, Y0, X1, Y1

Image.MAX_IMAGE_PIXELS = None
ROOT = os.path.expanduser('~/carry-golf')
RAW = f'{ROOT}/data/raw'
OUT = f'{ROOT}/public/course/pebble'
os.makedirs(OUT, exist_ok=True)
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2
W1, H1 = X1 - X0, Y1 - Y0          # 3000 x 2600 at 1 m
RES = 0.5
W2, H2 = int(W1 / RES), int(H1 / RES)  # 6000 x 5200 at 0.5 m

# surface classes (physics + rendering)
OOB, ROUGH, FAIRWAY, GREEN, TEE, BUNKER, PATH, WATER, BEACH, ROCK, FRINGE, FIRSTCUT, HAZARD, TREES, URBAN = range(15)

def px(x, y, res=RES):
    return ((x - X0) / res, (Y1 - y) / res)

def draw_geom(draw, g, val, res=RES):
    if g.is_empty: return
    if isinstance(g, (MultiPolygon,)) or g.geom_type == 'GeometryCollection':
        for p in g.geoms: draw_geom(draw, p, val, res)
        return
    if g.geom_type == 'Polygon':
        draw.polygon([px(x, y, res) for x, y in g.exterior.coords], fill=val)
        for i in g.interiors:
            draw.polygon([px(x, y, res) for x, y in i.coords], fill=0 if val else 0)
    elif g.geom_type in ('LineString', 'MultiLineString'):
        draw_geom(draw, g.buffer(1.3), val, res)

def mask_of(geoms, res=RES):
    im = Image.new('L', (int(W1 / res), int(H1 / res)), 0)
    d = ImageDraw.Draw(im)
    for g in geoms:
        if g.geom_type == 'Polygon':
            d.polygon([px(x, y, res) for x, y in g.exterior.coords], fill=255)
            for i in g.interiors:
                d.polygon([px(x, y, res) for x, y in i.coords], fill=0)
        elif g.geom_type in ('MultiPolygon', 'GeometryCollection'):
            for p in g.geoms:
                if p.geom_type == 'Polygon':
                    d.polygon([px(x, y, res) for x, y in p.exterior.coords], fill=255)
                    for i in p.interiors:
                        d.polygon([px(x, y, res) for x, y in i.coords], fill=0)
        elif g.geom_type in ('LineString', 'MultiLineString'):
            gg = g.buffer(1.3)
            d.polygon([px(x, y, res) for x, y in gg.exterior.coords], fill=255)
    return np.array(im) > 127

def mosaic(prefix, tile_px):
    n = 6
    big = np.zeros((n * tile_px, n * tile_px, 3), np.uint8)
    for f in glob.glob(f'{RAW}/naip/{prefix}_*.jpg'):
        i, j = map(int, os.path.basename(f)[:-4].split('_')[1:])
        a = np.array(Image.open(f).convert('RGB').resize((tile_px, tile_px)))
        r0 = (n - 1 - j) * tile_px
        big[r0:r0 + tile_px, i * tile_px:(i + 1) * tile_px] = a
    # mosaic covers y 4045800..4048800 (3000 m), x 593400..596400; crop north 400 m
    crop = int(400 / 500 * tile_px)
    return big[crop:, :]

print('loading')
H = np.load(f'{RAW}/dem.npy').astype(np.float32)        # (2600, 3000), row 0 = north
rgb = mosaic('rgb', 1000)                                # 0.5 m (5200, 6000, 3)
nir3 = mosaic('nir', 500)                                # 1 m: channels NIR, R, G
assert rgb.shape[:2] == (H2, W2), rgb.shape
nir = nir3[..., 0].astype(np.float32); red = nir3[..., 1].astype(np.float32)
ndvi1 = (nir - red) / (nir + red + 1)
ndvi = np.kron(ndvi1, np.ones((2, 2), np.float32))
lum = rgb.astype(np.float32).mean(-1)

fs, nodes, ways, ntags = features()
course = [f for f in fs if f[3] == ('rel', 3741806)][0][2]
inside = [f for f in fs if f[2].intersects(course.buffer(30)) and f[3] != ('rel', 3741806)]

def geoms(kind):
    return [f[2] for f in inside if f[0] == kind]

# greens: tagged greens + inner rings of fairway relations that contain a pin
pins = {nid: Point(nodes[nid]) for nid, t in ntags.items() if t.get('golf') == 'pin'}
d_, nodes_, ways_, rels_, _ = load()
greens = geoms('green')
for f in inside:
    if f[0] == 'fairway' and f[3][0] == 'rel':
        for m in rels_[f[3][1]]['members']:
            if m.get('role') == 'inner' and m['ref'] in ways_:
                c = way_coords(ways_[m['ref']], nodes_)
                if len(c) >= 4:
                    p = Polygon(c).buffer(0)
                    if any(p.contains(pp) for pp in pins.values()) and not any(g.intersects(p) for g in greens):
                        greens.append(p)
print('greens', len(greens))

cls = np.full((H2, W2), OOB, np.uint8)
m_course = mask_of([course])
cls[m_course] = ROUGH
for k in ('rough',):
    cls[mask_of(geoms(k)) & m_course] = ROUGH
m_fair = mask_of(geoms('fairway'))
m_green = mask_of(greens)
m_tee = mask_of(geoms('tee'))
m_bunk = mask_of(geoms('bunker'))
m_path = mask_of(geoms('cartpath') + geoms('path'))
m_haz = mask_of(geoms('lateral_water_hazard') + geoms('water_hazard'))
# fairway polygons that contain greens: remove green from fairway
cls[m_fair] = FAIRWAY
firstcut = ndi.binary_dilation(m_fair, iterations=4) & ~m_fair & (cls == ROUGH)
cls[firstcut] = FIRSTCUT
fringe = ndi.binary_dilation(m_green, iterations=3) & ~m_green
cls[fringe & ~m_bunk] = FRINGE
cls[m_tee] = TEE
cls[m_green] = GREEN
cls[m_path & ~m_green] = PATH
cls[m_bunk & ~m_green] = BUNKER

# ocean: low elevation + water-looking aerial pixel, connected to the map's sea edge
H2x = np.kron(H, np.ones((2, 2), np.float32))
b = rgb[..., 2].astype(np.float32); g = rgb[..., 1].astype(np.float32); r = rgb[..., 0].astype(np.float32)
waterlike = (ndvi < 0.02) & (b >= r - 4) & (H2x < 3.0)
low = H2x < 1.6
sea = ndi.binary_opening(waterlike | low, iterations=2)
lab, n = ndi.label(sea)
sizes = ndi.sum(sea, lab, range(1, n + 1))
keep = np.zeros(n + 1, bool); keep[1:] = sizes > 20000
sea = keep[lab]
sea = ndi.binary_closing(sea, iterations=3)
cls[sea & (cls != GREEN)] = WATER
cls[m_haz & (cls == ROUGH)] = HAZARD

# coastline features outside the playing surfaces
gy, gx = np.gradient(H, 1.0)
slope = np.degrees(np.arctan(np.hypot(gx, gy)))
slope2 = np.kron(slope, np.ones((2, 2), np.float32))
dist_sea = ndi.distance_transform_edt(~sea) * RES
near_sea = dist_sea < 60
free = np.isin(cls, [OOB, ROUGH, HAZARD])
cls[free & near_sea & (slope2 > 38)] = ROCK
beachlike = (lum > 150) & (ndvi < 0.08) & (H2x < 7) & (dist_sea < 40)
cls[np.isin(cls, [OOB, ROUGH, HAZARD]) & beachlike] = BEACH
rocklike = (ndvi < 0.06) & (lum < 150) & (dist_sea < 25) & (H2x < 8)
cls[np.isin(cls, [OOB, ROUGH, HAZARD]) & rocklike] = ROCK
# OSM bunker outlines that spill over a sea cliff onto sand at sea level are beach, not bunker (8th hole cliff, Dec 12)
cls[(cls == BUNKER) & (H2x < 1.6)] = BEACH

# trees: dark, vegetated canopy outside managed turf
canopy = (ndvi > 0.12) & (lum < 95)
canopy = ndi.binary_opening(canopy, iterations=2)
canopy &= np.isin(cls, [OOB, ROUGH, HAZARD, FIRSTCUT])
canopy &= ~ndi.binary_dilation(np.isin(cls, [FAIRWAY, GREEN, TEE, BUNKER]), iterations=4)
cls[canopy] = TREES
urban = (cls == OOB) & (ndvi < 0.05) & ~sea
cls[urban] = URBAN
print('class counts', np.bincount(cls.ravel(), minlength=15))

# ---------- heightfield edits (1 m grid) ----------
def down(mask):  # 0.5 m mask -> 1 m fraction
    return mask.reshape(H1, 2, W1, 2).mean((1, 3))

Hs = H.copy()
g1 = down(cls == GREEN) > 0.25
# smooth greens to remove lidar noise but keep real contours
Hg = ndi.gaussian_filter(H, 1.6)
wg = ndi.gaussian_filter(g1.astype(np.float32) * 1.0, 1.5)
wg = np.clip(wg * 1.6, 0, 1)
Hs = Hs * (1 - wg) + Hg * wg
# fairways/tees lightly smoothed
ft = down(np.isin(cls, [FAIRWAY, TEE, FRINGE, FIRSTCUT])) > 0.5
Hf = ndi.gaussian_filter(Hs, 1.0)
wf = ndi.gaussian_filter(ft.astype(np.float32), 1.0) * (1 - wg)
Hs = Hs * (1 - wf) + Hf * wf
# tee boxes: flat, slightly raised plates
lab_t, nt = ndi.label(down(cls == TEE) > 0.5)
for i in range(1, nt + 1):
    mm = lab_t == i
    if mm.sum() < 6: continue
    level = np.median(Hs[mm]) + 0.12
    soft = np.clip(ndi.gaussian_filter(mm.astype(np.float32), 1.2) * 2, 0, 1)
    Hs = Hs * (1 - soft) + level * soft
# bunkers: carved bowl with a lip
bk = down(cls == BUNKER)
from bunker_lips import new_shape
Hs += new_shape(bk, down(np.isin(cls, [GREEN, TEE, WATER])) > 0.25)
# ocean floor: shelve away from shore so the water shader gets depth
sea1 = down(sea) > 0.5
dsea = ndi.distance_transform_edt(sea1)
Hs = np.where(sea1, np.minimum(Hs, 0.6) - np.clip(dsea * 0.08, 0, 18), Hs)
Hs = Hs.astype(np.float32)
Hs.tofile(f'{OUT}/height.bin')
print('height', Hs.min(), Hs.max())

# ---------- render maps ----------
Image.fromarray(cls).save(f'{OUT}/surface.png')
def soft(mask, s=0.7):
    return np.clip(ndi.gaussian_filter(mask.astype(np.float32), s) * 255, 0, 255).astype(np.uint8)
splat0 = np.stack([soft(np.isin(cls, [FAIRWAY, TEE])), soft(cls == GREEN, 0.5), soft(cls == BUNKER, 0.5), soft(cls == FRINGE)], -1)
splat1 = np.stack([soft(cls == FIRSTCUT), soft(cls == BEACH, 1.2), soft(cls == ROCK, 1.2), soft(np.isin(cls, [TREES, OOB, URBAN]), 1.5)], -1)
Image.fromarray(splat0, 'RGBA').save(f'{OUT}/splat0.png')
Image.fromarray(splat1, 'RGBA').save(f'{OUT}/splat1.png')
Image.fromarray(rgb).save(f'{OUT}/color.jpg', quality=90)
land = ~sea
dist_land = ndi.distance_transform_edt(sea) * RES
wtr = np.stack([np.clip(dist_land * 2, 0, 255), np.clip(dist_sea * 2, 0, 255), sea * 255], -1).astype(np.uint8)
Image.fromarray(wtr).resize((W2 // 2, H2 // 2), Image.BILINEAR).save(f'{OUT}/water.png')

# ---------- holes ----------
def to_world(x, y):
    return [round(x - CX, 2), round(-(y - CY), 2)]

def height_at(x, y):
    c = (x - X0); r = (Y1 - y)
    c0, r0 = int(c), int(r)
    fx, fy = c - c0, r - r0
    h = Hs
    return float(h[r0, c0] * (1 - fx) * (1 - fy) + h[r0, c0 + 1] * fx * (1 - fy) + h[r0 + 1, c0] * (1 - fx) * fy + h[r0 + 1, c0 + 1] * fx * fy)

tees_all = geoms('tee')
holes = []
for n, wid in PEBBLE_HOLES.items():
    w = ways[wid]; t = w['tags']
    line = way_coords(w, nodes)
    start, end = Point(line[0]), Point(line[-1])
    pin = min(pins.values(), key=lambda p: p.distance(end))
    green = min(greens, key=lambda gg: gg.distance(pin))
    cands = [tp for tp in tees_all if tp.distance(start) < 60 and tp.distance(pin) > 60]
    cands.sort(key=lambda tp: -tp.centroid.distance(pin))
    tee_list = []
    for tp in cands:
        c = tp.centroid
        tee_list.append({'pos': to_world(c.x, c.y), 'y': round(height_at(c.x, c.y), 2),
                         'yards': round(c.distance(pin) / 0.9144), 'shape': [to_world(x, y) for x, y in tp.exterior.coords]})
    if not tee_list:
        tee_list.append({'pos': to_world(start.x, start.y), 'y': round(height_at(start.x, start.y), 2), 'yards': round(start.distance(pin) / 0.9144), 'shape': []})
    yards = {k.split(':')[1]: int(v.split()[0]) for k, v in t.items() if k.startswith('dist:')}
    holes.append({
        'n': n, 'par': int(t['par']), 'hcp': int(t.get('handicap:men', 0)), 'yards': yards,
        'tees': tee_list,
        'pin': to_world(pin.x, pin.y), 'pinY': round(height_at(pin.x, pin.y), 3),
        'line': [to_world(x, y) for x, y in line],
        'green': [to_world(x, y) for x, y in green.exterior.coords],
        'greenArea': round(green.area, 1),
    })
    print(n, t['par'], yards.get('blue'), 'tees', [tt['yards'] for tt in tee_list], 'green m2', round(green.area))

meta = {
    'name': 'Pebble Beach Golf Links', 'location': 'Pebble Beach, California',
    'sources': ['USGS 3DEP 1 m lidar (public domain)', 'USGS NAIP aerial imagery (public domain)', 'OpenStreetMap contributors (ODbL)'],
    'utm': {'zone': '10N', 'cx': CX, 'cy': CY},
    'extent': {'minX': X0 - CX, 'maxX': X1 - CX, 'minZ': -(Y1 - CY), 'maxZ': -(Y0 - CY)},
    'height': {'file': 'height.bin', 'w': W1, 'h': H1, 'res': 1.0},
    'maps': {'w': W2, 'h': H2, 'res': RES},
    'classes': ['oob', 'rough', 'fairway', 'green', 'tee', 'bunker', 'path', 'water', 'beach', 'rock', 'fringe', 'firstcut', 'hazard', 'trees', 'urban'],
    'holes': holes,
}
json.dump(meta, open(f'{OUT}/course.json', 'w'))
# preview
pal = np.array([[60, 70, 50], [70, 120, 50], [90, 170, 70], [120, 210, 90], [100, 190, 80], [235, 220, 180], [150, 150, 150],
                [30, 70, 120], [220, 200, 160], [110, 100, 90], [100, 190, 80], [80, 150, 60], [200, 60, 60], [20, 60, 20], [170, 160, 160]], np.uint8)
Image.fromarray(pal[cls]).resize((W2 // 4, H2 // 4), Image.NEAREST).save(f'{ROOT}/data/preview_surface.png')
print('done')
