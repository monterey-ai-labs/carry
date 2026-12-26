import sys; sys.path.insert(0,'assets-src')
from lib import *
a=sys.argv[sys.argv.index('--')+1:]
path=a[0]; png=a[1]; elev=float(a[2]) if len(a)>2 else 25; azim=float(a[3]) if len(a)>3 else 35; fill=float(a[4]) if len(a)>4 else 0.55
engine=a[5] if len(a)>5 else 'EEVEE'
reset(); objs=[o for o in import_gltf(path) if o.type=='MESH']
setup_world(); ground(color=(0.18,0.22,0.12,1))
render(objs,png,elev=elev,azim=azim,fill=fill,engine=engine)
