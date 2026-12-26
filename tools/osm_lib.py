import json, os
from pyproj import Transformer
from shapely.geometry import Polygon, LineString, Point, MultiPolygon
from shapely.ops import unary_union, linemerge, polygonize
RAW = os.path.expanduser('~/carry-golf/data/raw')
X0, Y0, X1, Y1 = 593400, 4045800, 596400, 4048400
T = Transformer.from_crs(4326, 32610, always_xy=True)
PEBBLE_HOLES = {1:671717506,2:697017037,3:697018630,4:697017030,5:697017031,6:697017032,7:697017033,8:697017034,9:697017035,10:671717503,11:671717505,12:697017025,13:697017026,14:697017027,15:697017028,16:697017029,17:697848719,18:671717507}
def load():
    d = json.load(open(f'{RAW}/golf.json'))
    nodes = {e['id']: T.transform(e['lon'], e['lat']) for e in d['elements'] if e['type'] == 'node' and 'lat' in e}
    ways = {e['id']: e for e in d['elements'] if e['type'] == 'way'}
    rels = {e['id']: e for e in d['elements'] if e['type'] == 'relation'}
    ntags = {e['id']: e.get('tags', {}) for e in d['elements'] if e['type'] == 'node' and e.get('tags')}
    return d, nodes, ways, rels, ntags
def way_coords(w, nodes):
    return [nodes[n] for n in w['nodes'] if n in nodes]
def rel_poly(r, ways, nodes):
    outers, inners = [], []
    for m in r['members']:
        if m['type'] != 'way' or m['ref'] not in ways: continue
        ls = LineString(way_coords(ways[m['ref']], nodes))
        (inners if m.get('role') == 'inner' else outers).append(ls)
    def build(lines):
        if not lines: return None
        ps = list(polygonize(unary_union(lines)))
        return unary_union(ps) if ps else None
    o = build(outers); i = build(inners)
    if o is None: return None
    return o.difference(i) if i is not None else o
def features(kind_filter=None):
    d, nodes, ways, rels, ntags = load()
    out = []
    for w in ways.values():
        t = w.get('tags', {})
        g = t.get('golf') or t.get('leisure') or t.get('natural') or t.get('landuse')
        if not g: continue
        c = way_coords(w, nodes)
        if len(c) >= 4 and w['nodes'][0] == w['nodes'][-1]:
            geom = Polygon(c).buffer(0)
        elif len(c) >= 2:
            geom = LineString(c)
        else: continue
        out.append((g, t, geom, ('way', w['id'])))
    for r in rels.values():
        t = r.get('tags', {})
        g = t.get('golf') or t.get('leisure')
        if not g: continue
        p = rel_poly(r, ways, nodes)
        if p is not None: out.append((g, t, p, ('rel', r['id'])))
    return out, nodes, ways, ntags
