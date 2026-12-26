"""Buildings from OpenStreetMap footprints: walls + hip roofs, roof colour from the NAIP aerial photo, heights from the
lidar surface model when available (data/dsm/dsm.npy) else from footprint size.
Output: public/course/pebble/buildings.bin (Float32 interleaved: pos3 nrm3 uv2 col3 mat1) + buildings.json
"""
import json, os, sys
import numpy as np
from PIL import Image
from shapely.geometry import Polygon, LineString, Point, box
from shapely import affinity
from scipy.spatial import Delaunay
from osm_lib import T, X0, Y0, X1, Y1

ROOT = os.path.expanduser('~/carry-golf')
RAW = f'{ROOT}/data/raw'
OUT = f'{ROOT}/public/course/pebble'
CX, CY = (X0 + X1) / 2, (Y0 + Y1) / 2
Image.MAX_IMAGE_PIXELS = None
H = np.fromfile(f'{OUT}/height.bin', np.float32).reshape(2600, 3000)
DEM = np.load(f'{RAW}/dem.npy')
dsm_path = f'{ROOT}/data/dsm/dsm.npy'
DSM = np.load(dsm_path) if os.path.exists(dsm_path) else None
if DSM is not None:
    # tree crowns over roofs inflate heights: ignore vegetation cells
    vm_path = os.path.join(os.path.dirname(dsm_path), 'veg_mask.npy')
    if os.path.exists(vm_path):
        DSM = DSM.astype(np.float32).copy(); DSM[np.load(vm_path).astype(bool)] = np.nan
print('dsm', DSM is not None)
color = np.array(Image.open(f'{OUT}/color.jpg'))   # 0.5 m, row 0 north
cls = np.array(Image.open(f'{OUT}/surface.png'))

d = json.load(open(f'{RAW}/osm_more.json'))
nodes = {e['id']: T.transform(e['lon'], e['lat']) for e in d['elements'] if e['type'] == 'node' and 'lat' in e}
rng = np.random.default_rng(7)

def grid_rc(x, y, res=1.0):
    return int((Y1 - y) / res), int((x - X0) / res)

def sample_in(poly, arr, res=1.0, fn=np.median):
    minx, miny, maxx, maxy = poly.bounds
    r0, c0 = grid_rc(minx, maxy, res); r1, c1 = grid_rc(maxx, miny, res)
    r0, c0 = max(r0, 0), max(c0, 0); r1, c1 = min(r1 + 1, arr.shape[0]), min(c1 + 1, arr.shape[1])
    if r1 <= r0 or c1 <= c0: return None
    vals = []
    for r in range(r0, r1):
        for c in range(c0, c1):
            x = X0 + (c + 0.5) * res; y = Y1 - (r + 0.5) * res
            if poly.contains(Point(x, y)): vals.append(arr[r, c])
    if not vals: return None
    return fn(np.array(vals), axis=0)

verts = []   # rows of 12 floats

def W(x, y):  # utm -> world xz
    return x - CX, -(y - CY)

def add_tri(a, b, c, n, uvs, col, mat):
    for p, uv in zip((a, b, c), uvs):
        verts.append([p[0], p[1], p[2], n[0], n[1], n[2], uv[0], uv[1], col[0], col[1], col[2], mat])

def face_normal(a, b, c):
    n = np.cross(np.subtract(b, a), np.subtract(c, a)); l = np.linalg.norm(n)
    return n / l if l > 1e-9 else np.array([0, 1, 0])

def roof_halfplanes(poly, eave, pitch):
    """Hip roof faces for a convex-ish polygon: each edge owns points closer to its line than to any other edge line."""
    coords = list(poly.exterior.coords)[:-1]
    n = len(coords)
    lines = []
    for i in range(n):
        a = np.array(coords[i]); b = np.array(coords[(i + 1) % n])
        t = b - a; L = np.linalg.norm(t)
        if L < 1e-6: continue
        t /= L
        nin = np.array([-t[1], t[0]])  # inward for CCW
        lines.append((a, b, nin))
    big = 1e4
    faces = []
    for i, (a, b, ni) in enumerate(lines):
        region = poly
        for j, (a2, b2, nj) in enumerate(lines):
            if i == j: continue
            # half-plane: ni.(p-a) <= nj.(p-a2)  <=> (ni - nj).p <= ni.a - nj.a2
            w = ni - nj; c = ni @ a - nj @ a2
            if np.linalg.norm(w) < 1e-9:
                continue
            # build a big polygon for w.p <= c
            wn = w / np.linalg.norm(w); cn = c / np.linalg.norm(w)
            p0 = wn * cn
            tt = np.array([-wn[1], wn[0]])
            hp = Polygon([p0 + tt * big, p0 - tt * big, p0 - tt * big - wn * big, p0 + tt * big - wn * big])
            region = region.intersection(hp)
            if region.is_empty: break
        if region.is_empty or region.area < 1e-3: continue
        faces.append((region, a, ni))
    return faces

def add_roof_face(region, a, ni, eave, pitch, col):
    geoms = [region] if region.geom_type == 'Polygon' else [g for g in getattr(region, 'geoms', []) if g.geom_type == 'Polygon']
    for g in geoms:
        pts = list(g.exterior.coords)[:-1]
        if len(pts) < 3: continue
        def h(p): return eave + pitch * max(0.0, ni @ (np.array(p) - a))
        P = [(W(*p)[0], h(p), W(*p)[1]) for p in pts]
        # fan triangulation (faces are convex)
        for k in range(1, len(P) - 1):
            A, B, C = P[0], P[k], P[k + 1]
            nrm = face_normal(A, B, C)
            if nrm[1] < 0: B, C = C, B; nrm = -nrm
            # uv: along eave, up the slope
            def uv(p3):
                q = np.array([p3[0] + CX, -p3[2] + CY])
                return ((q - a) @ np.array([ni[1], -ni[0]]), ni @ (q - a))
            add_tri(A, B, C, nrm, [uv(A), uv(B), uv(C)], col, 1.0)

def add_roof_field(poly, eave, pitch, col):
    """Non-convex footprints: roof height = pitch * distance to the boundary (the straight-skeleton surface)."""
    minx, miny, maxx, maxy = poly.bounds
    pts = [p for p in poly.exterior.coords[:-1]]
    step = 1.7
    for x in np.arange(minx + step / 2, maxx, step):
        for y in np.arange(miny + step / 2, maxy, step):
            if poly.contains(Point(x, y)): pts.append((x, y))
    pts = np.array(pts)
    if len(pts) < 3: return
    tri = Delaunay(pts)
    bd = poly.exterior
    hts = np.array([eave + pitch * bd.distance(Point(p)) for p in pts])
    for s in tri.simplices:
        c = pts[s].mean(0)
        if not poly.contains(Point(c)): continue
        P = [(W(*pts[k])[0], hts[k], W(*pts[k])[1]) for k in s]
        nrm = face_normal(*P)
        if nrm[1] < 0: P = [P[0], P[2], P[1]]; nrm = -nrm
        add_tri(P[0], P[1], P[2], nrm, [(pts[k][0], pts[k][1]) for k in s], col, 1.0)

def add_walls(poly, base, eave, col, g0=0.0, style=0.0):
    coords = list(poly.exterior.coords)
    u = 0.0
    for i in range(len(coords) - 1):
        a, b = coords[i], coords[i + 1]
        L = float(np.hypot(b[0] - a[0], b[1] - a[1]))
        if L < 0.05: continue
        A0 = (W(*a)[0], base, W(*a)[1]); B0 = (W(*b)[0], base, W(*b)[1])
        A1 = (A0[0], eave, A0[2]); B1 = (B0[0], eave, B0[2])
        nrm = face_normal(A0, B0, B1)
        # outward for CCW polygon: (b-a) rotated clockwise
        t = np.array([b[0] - a[0], b[1] - a[1]]) / L
        out = np.array([t[1], -t[0]])
        want = np.array([out[0], 0, -out[1]])
        if nrm @ want < 0:
            A0, B0, A1, B1 = B0, A0, B1, A1
            nrm = face_normal(A0, B0, B1)
        # uv.y = height above the building's median ground, so storeys and doors line up per building
        b0, e0 = base - g0, eave - g0
        add_tri(A0, B0, B1, nrm, [(u, b0), (u + L, b0), (u + L, e0)], col, style)
        add_tri(A0, B1, A1, nrm, [(u, b0), (u + L, e0), (u, e0)], col, style)
        u += L

# (colour, style) style 0 = stucco, 0.2 = painted lap siding, 0.4 = cedar shingle. Monterey peninsula palette.
WALLS = [((0.62, 0.58, 0.50), 0.0), ((0.70, 0.67, 0.60), 0.0), ((0.56, 0.49, 0.39), 0.0), ((0.66, 0.64, 0.58), 0.2),
         ((0.42, 0.44, 0.42), 0.2), ((0.50, 0.47, 0.40), 0.2), ((0.26, 0.20, 0.14), 0.4), ((0.34, 0.31, 0.27), 0.4)]
count = 0; skipped = 0
heights = []
for e in d['elements']:
    if e['type'] != 'way' or 'building' not in e.get('tags', {}): continue
    c = [nodes[n] for n in e['nodes'] if n in nodes]
    if len(c) < 4: continue
    try:
        poly = Polygon(c).buffer(0)
    except Exception:
        continue
    if poly.geom_type != 'Polygon' or poly.area < 12: skipped += 1; continue
    bx = poly.bounds
    if bx[0] < X0 + 5 or bx[2] > X1 - 5 or bx[1] < Y0 + 5 or bx[3] > Y1 - 5: continue
    poly = poly.simplify(0.35, preserve_topology=True)
    from shapely.geometry.polygon import orient
    poly = orient(poly, 1.0)
    ground = sample_in(poly, H, 1.0, np.min)
    gmed = sample_in(poly, H, 1.0, np.median)
    if ground is None: continue
    tags = e['tags']
    lv = tags.get('building:levels')
    area = poly.area
    if DSM is not None:
        vals = sample_in(poly, DSM, 1.0, lambda a, axis=0: a)
        good = vals[np.isfinite(vals)] if vals is not None else np.array([])
        if len(good) >= max(4, 0.3 * (len(vals) if vals is not None else 0)):
            hgt = float(np.percentile(good, 85) - gmed)
        else:
            hgt = 3.0 * (1 if area < 140 else 2 if area < 900 else 3) + 1.5
        hgt = float(np.clip(hgt, 3.0, min(22.0, 1.4 * np.sqrt(area) + 3.0)))
        eave_h = max(2.8, hgt * 0.72)
    else:
        levels = int(lv) if lv and lv.isdigit() else (1 if area < 140 else 2 if area < 900 else 3)
        eave_h = 3.0 * levels + 0.4
    heights.append(eave_h)
    base = float(ground) - 0.6
    eave = float(gmed) + eave_h
    rc = sample_in(poly.buffer(-0.8) if poly.buffer(-0.8).area > 4 else poly, color, 0.5, np.median)
    roof_col = np.clip((np.array(rc[:3]) / 255.0) ** 2.2 * 0.75, 0.02, 0.35) if rc is not None else np.array([0.3, 0.15, 0.1])
    wall_col, style = WALLS[rng.integers(len(WALLS))]
    if area > 1500: wall_col, style = WALLS[rng.integers(2)]   # big lodge/clubhouse blocks: cream stucco
    add_walls(poly, base, eave, wall_col, float(gmed), style)
    roof_poly = poly.buffer(0.45, join_style=2)
    hull_ratio = poly.area / poly.convex_hull.area
    pitch = 0.42 if area < 900 else 0.3
    if hull_ratio > 0.93:
        for region, a, ni in roof_halfplanes(orient(roof_poly, 1.0), eave - 0.12, pitch):
            add_roof_face(region, a, ni, eave - 0.12, pitch, roof_col)
    else:
        add_roof_field(orient(roof_poly, 1.0), eave - 0.12, pitch, roof_col)
    count += 1

arr = np.array(verts, np.float32)
arr.tofile(f'{OUT}/buildings.bin')
json.dump({'count': count, 'verts': len(arr), 'stride': 12}, open(f'{OUT}/buildings.json', 'w'))
print('buildings', count, 'skipped', skipped, 'verts', len(arr), 'MB', arr.nbytes / 1e6, 'eave h median', np.median(heights))
