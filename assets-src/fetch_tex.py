import json,urllib.request,os,sys
OUT=os.path.expanduser('~/carry-golf/assets-src/dl')
for spec in sys.argv[1:]:
    t,res=spec.split(':')
    f=json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{t}',headers={'User-Agent':'asset-fetch'})))
    os.makedirs(f'{OUT}/{t}',exist_ok=True)
    for key,kind in [('Diffuse','diff'),('nor_gl','nor'),('arm','arm'),('Rough','rough'),('AO','ao'),('Displacement','disp')]:
        if key in f and res in f[key] and 'jpg' in f[key][res]:
            urllib.request.urlretrieve(f[key][res]['jpg']['url'],f'{OUT}/{t}/{kind}.jpg')
    print(t,os.listdir(f'{OUT}/{t}'))
