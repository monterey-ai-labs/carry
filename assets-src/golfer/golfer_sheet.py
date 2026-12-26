# contact sheets: blender -b golfer_anim.blend --python golfer_sheet.py -- action=swing frames=0,10,16,27,31,35,38,42,50 club=1.15 ball=x,y,z
import bpy, sys, os, math
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import golfer_renderlib as R
from mathutils import Vector, Matrix
ARGS = dict(a.split('=') for a in (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []))
act = ARGS.get('action', 'swing'); frames = [int(x) for x in ARGS.get('frames', '0').split(',')]
club_len = float(ARGS.get('club', '1.15')); res = int(ARGS.get('res', '384'))
views = ARGS.get('views', 'face,dtl').split(',')
tag = ARGS.get('tag', act)
arm = bpy.data.objects['golfer']
arm.animation_data.action = bpy.data.actions[act]
R.setup(res)
bpy.context.scene.eevee.taa_render_samples = 16 if hasattr(bpy.context.scene, 'eevee') else None
ball = bpy.data.objects['golfer_ballmarker']
if 'ball' in ARGS:
    ball.location = Vector([float(v) for v in ARGS['ball'].split(',')])
else:
    ball.hide_render = True
# visual club (not exported): shaft from butt (+0.13 along +Y) to head (-Y), plus a head block, on the club_grip bone
import bmesh
bm = bmesh.new()
L = club_len - 0.13
bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.006, radius2=0.012, depth=club_len,
                      matrix=Matrix.Translation((0, 0.13 - club_len / 2, 0)) @ Matrix.Rotation(math.radians(90), 4, 'X'))
hs = (0.11, 0.05, 0.06) if club_len > 1.05 else ((0.08, 0.02, 0.05) if club_len > 0.89 else (0.11, 0.02, 0.025))
bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((-(hs[0] / 2 - 0.01), -L, 0.0)) @ Matrix.Diagonal((hs[0], 0.03, hs[2], 1)))
me = bpy.data.meshes.new('vis_club'); bm.to_mesh(me); bm.free()
club = bpy.data.objects.new('vis_club', me); bpy.context.scene.collection.objects.link(club)
m = bpy.data.materials.new('vis_club_m'); m.use_nodes = True
m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.05, 0.05, 0.05, 1)
m.node_tree.nodes['Principled BSDF'].inputs['Metallic'].default_value = 0.8
me.materials.append(m)
club.parent = arm; club.parent_type = 'BONE'; club.parent_bone = 'club_grip'
sc = bpy.context.scene
paths = []
cams = {'face': ((-4.6, -0.25, 1.0), (0, -0.25, 0.95), 45), 'dtl': ((-0.45, 5.2, 1.25), (-0.45, 0, 0.95), 45),
        'back': ((4.5, -0.3, 1.2), (0, -0.3, 0.95), 45), 'top': ((-0.3, 0.0, 6.0), (-0.3, -0.01, 0), 35),
        'hands': ((-1.3, -0.5, 1.1), (-0.4, -0.1, 0.8), 50), 'face_close': ((-1.6, -0.6, 1.6), (0, 0, 1.6), 40)}
out = HERE + '/golfer_sheets/'
for fr in frames:
    sc.frame_set(fr)
    pb = arm.pose.bones['club_grip']
    club.matrix_world = arm.matrix_world @ pb.matrix
    for v in views:
        p = out + 'tmp_%s_%s_%03d.png' % (tag, v, fr)
        pos, tgt, lens = cams[v] if v in cams else (None, None, 45)
        if v.startswith('grip'):
            g = (arm.matrix_world @ pb.matrix).translation
            off = {'grip': Vector((-0.55, -0.35, 0.25)), 'gripb': Vector((0.2, 0.6, 0.2)), 'gripf': Vector((-0.6, 0.1, 0.0))}[v]
            pos, tgt, lens = tuple(g + off), tuple(g), 45
        R.render(p, pos, tgt, lens); paths.append(p)
# sheet: one row per view
ordered = []
for v in views:
    ordered += [out + 'tmp_%s_%s_%03d.png' % (tag, v, fr) for fr in frames]
R.sheet(ordered, out + 'golfer_%s_sheet.png' % tag, len(frames))
for p in ordered: os.remove(p)
print('SHEET', out + 'golfer_%s_sheet.png' % tag)
