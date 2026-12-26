# inspect / patch golfer.glb without Blender:  python3 golfer_glbinfo.py [--patch]
import json, struct, sys, os
P = os.path.expanduser('~/carry-golf/public/assets/glb/golfer.glb')
data = open(P, 'rb').read()
magic, ver, length = struct.unpack_from('<III', data, 0)
jl, jt = struct.unpack_from('<II', data, 12)
J = json.loads(data[20:20 + jl])
binoff = 20 + jl
bl, bt = struct.unpack_from('<II', data, binoff)
BIN = data[binoff + 8: binoff + 8 + bl]
print('size %.2f MB' % (len(data) / 1e6))
acc = J['accessors']
tris = 0
for m in J['meshes']:
    for p in m['primitives']:
        tris += acc[p['indices']]['count'] // 3
print('meshes', [m['name'] for m in J['meshes']], 'triangles', tris)
sk = J['skins'][0]
print('skins', len(J['skins']), 'joints', len(sk['joints']))
names = [J['nodes'][j]['name'] for j in sk['joints']]
print('joint names', names)
print('has club_grip', 'club_grip' in names)
for im in J.get('images', []):
    bv = J['bufferViews'][im['bufferView']]
    print('image', im.get('name'), im.get('mimeType'), '%.2f MB' % (bv['byteLength'] / 1e6))
for m in J['materials']:
    print('material', m['name'], m.get('alphaMode', 'OPAQUE'), m.get('alphaCutoff', ''), m.get('doubleSided', False))
for a in J['animations']:
    tmax = 0
    for s in a['samplers']:
        tmax = max(tmax, acc[s['input']]['max'][0])
    print('animation', a['name'], 'duration %.3f s' % tmax, 'channels', len(a['channels']))
if '--patch' in sys.argv:
    for m in J['materials']:
        if m['name'] == 'golfer_hair': m['alphaMode'] = 'MASK'; m['alphaCutoff'] = 0.35; m['doubleSided'] = True
        if m['name'] in ('golfer_brows', 'golfer_lashes'): m['alphaMode'] = 'BLEND'; m['doubleSided'] = True
        if m['name'] == 'golfer_cap': m['doubleSided'] = True
    js = json.dumps(J, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    out = struct.pack('<III', magic, ver, 12 + 8 + len(js) + 8 + len(BIN)) + struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(BIN), 0x004E4942) + BIN
    open(P, 'wb').write(out)
    print('patched alpha modes')
