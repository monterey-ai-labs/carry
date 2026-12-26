import sys; sys.path.insert(0,'assets-src')
from lib import *
name=sys.argv[sys.argv.index('--')+1]
reset(); objs=import_gltf(f'{MODELS}/{name}/{name}.gltf')
setup_world(); 
mn,mx=bbox([o for o in objs if o.type=='MESH']); ground(z=mn.z+0.02*(mx.z-mn.z))
render([o for o in objs if o.type=='MESH'],f'{PREV}/src_{name}.png',elev=40)
