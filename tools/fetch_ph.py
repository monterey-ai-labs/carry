import json, os, sys, urllib.request
OUT = os.path.expanduser('~/carry-golf/public/assets')
def get(u):
    return json.load(urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'carry-golf-dev'})))
def dl(u, p):
    if os.path.exists(p): return
    os.makedirs(os.path.dirname(p), exist_ok=True)
    urllib.request.urlretrieve(u, p)
TEX = sys.argv[1].split(',') if len(sys.argv) > 1 else []
HDR = sys.argv[2].split(',') if len(sys.argv) > 2 else []
MOD = sys.argv[3].split(',') if len(sys.argv) > 3 else []
for t in filter(None, TEX):
    f = get(f'https://api.polyhaven.com/files/{t}')
    for key, kind in [('Diffuse', 'diff'), ('nor_gl', 'nor'), ('Rough', 'rough'), ('AO', 'ao'), ('Displacement', 'disp')]:
        if key in f and '2k' in f[key] and 'jpg' in f[key]['2k']:
            dl(f[key]['2k']['jpg']['url'], f'{OUT}/tex/{t}/{kind}.jpg')
    print('tex', t, flush=True)
for h in filter(None, HDR):
    f = get(f'https://api.polyhaven.com/files/{h}')
    dl(f['hdri']['4k']['hdr']['url'], f'{OUT}/hdri/{h}_4k.hdr')
    print('hdri', h, flush=True)
for m in filter(None, MOD):
    f = get(f'https://api.polyhaven.com/files/{m}')
    g = f['gltf']['2k']['gltf']
    base = f'{OUT}/models/{m}'
    dl(g['url'], f'{base}/{m}.gltf')
    for rel, inc in g.get('include', {}).items():
        dl(inc['url'], f'{base}/{rel}')
    print('model', m, flush=True)
