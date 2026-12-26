import bpy, sys, os
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE)
import golfer_renderlib as R
bpy.ops.wm.open_mainfile(filepath=HERE+'/golfer_rig.blend')
R.setup(512)
bpy.data.objects['golfer_ballmarker'].hide_render=True
o=HERE+'/golfer_sheets/'
ps=[]
for i,(pos,tgt,lens) in enumerate([((-4.5,0,1.0),(0,0,0.95),50),((0,4.5,1.0),(0,0,0.95),50),((3.2,-3.2,1.0),(0,0,0.95),50),((-0.75,-0.35,1.72),(0,0,1.7),50),((-0.75,0.0,1.1),(0,0,1.1),50),((-0.6,-0.7,1.2),(-0.2,-0.5,1.05),50)]):
    p=o+'golfer_rest_%d.png'%i; R.render(p,pos,tgt,lens); ps.append(p)
R.sheet(ps,o+'golfer_rest_sheet.png',3)
