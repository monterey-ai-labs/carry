import json,urllib.request,os
OUT=os.path.expanduser('~/carry-golf/assets-src/alpha')
for m in ['shrub_01','shrub_02','shrub_04','fern_02','grass_medium_01','crystalline_iceplant','grass_bermuda_01','island_tree_01','island_tree_02','island_tree_03']:
    f=json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{m}',headers={'User-Agent':'asset-fetch'})))
    ks=[k for k in f if 'alpha' in k.lower()]
    for k in ks:
        u=f[k]['2k']['jpg']['url']; p=f'{OUT}/{m}_{k}.jpg'
        urllib.request.urlretrieve(u,p); print(m,k,u.split('/')[-1])
    if not ks: print(m,'NO ALPHA',list(f.keys()))
