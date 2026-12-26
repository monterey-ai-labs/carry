# Stage 3: author all golfer actions (parametric, solved per frame, keyed every frame), save golfer_anim.blend
# run: blender -b --python golfer_anim.py [-- only=swing,address]
import bpy, sys, os, math, json
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
for m in ('golfer_rigmath', 'golfer_motion'):
    if m in sys.modules: del sys.modules[m]
from golfer_rigmath import *
from golfer_motion import *

ARGS = dict(a.split('=') for a in (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []))
bpy.ops.wm.open_mainfile(filepath=HERE + '/golfer_rig.blend')
arm = bpy.data.objects['golfer']

# ---- club_grip rest: right-hand frame -> club frame (shaft along local -Y, face normal local +Z)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
Lrh = arm.data.bones['RightHand'].matrix_local.copy()
Mcg = Lrh @ Matrix.Translation(OFF_R) @ O_R.transposed().to_4x4()
cg = eb['club_grip']; cg.matrix = Mcg; cg.length = 0.10
bpy.ops.object.mode_set(mode='OBJECT')

rig = Rig(arm); body = Body(rig)
FPS = 30
bpy.context.scene.render.fps = FPS; bpy.context.scene.render.fps_base = 1.0
print('ARM LEN', body.arm_len)

# ------------------------------------------------------------------ motion definitions
CLUBS = {'driver': 1.15, 'iron': 0.95, 'wedge': 0.90, 'putter': 0.88}

def swing_channels(kind):
    A, T0, P2, P3, TOPH, TOP, P5, P6, IMP, P8, P9, FIN, END = 0, 3, 10, 16, 25, 27, 30, 33, 35, 38, 42, 50, 57
    drv = kind == 'driver'
    ch = {
        'p_bend': [(A, 22 if drv else 24), (IMP, 20), (P9, 10), (FIN, 3)],
        'p_turn': [(A, 0), (T0, 0), (P2, 8), (P3, 22), (TOPH, 45), (TOP, 43), (P5, 25), (P6, 0), (IMP, -38), (P8, -55), (P9, -72), (FIN, -88)],
        'p_side': [(A, 4 if drv else 2), (TOP, 0), (IMP, 10), (FIN, 5)],
        'p_x': [(A, 0.07), (IMP, 0.08), (FIN, 0.04)],
        'p_y': [(A, 0.02 if drv else 0.0), (T0, 0.02 if drv else 0.0), (TOP, 0.035), (P6, -0.03), (IMP, -0.065), (P9, -0.09), (FIN, -0.09)],
        'p_z': [(A, -0.06), (TOP, -0.055), (P6, -0.075), (IMP, -0.065), (P8, -0.062), (P9, -0.05), (FIN, -0.045)],
        'c_bend': [(A, 40 if drv else 42), (TOP, 37), (IMP, 38), (P8, 34), (P9, 25), (FIN, 10)],
        'c_turn': [(A, 0), (T0, 0), (P2, 22), (P3, 55), (TOP, 92), (P5, 65), (P6, 35), (IMP, -12), (P8, -45), (P9, -80), (FIN, -105)],
        'c_side': [(A, 9 if drv else 7), (P3, 4), (TOP, 0), (P5, 10), (P6, 20), (IMP, 26), (P8, 28), (P9, 25), (FIN, 18)],
        'heel_l': [(A, 0)], 'pivot_l': [(A, 0)], 'roll_l': [(A, 0), (IMP, 0), (FIN, 6)],
        'heel_r': [(A, 0), (P6, 0), (IMP, 8), (P8, 25), (P9, 50), (FIN, 75)],
        'pivot_r': [(A, 0), (IMP, 0), (P9, 25), (FIN, 40)], 'roll_r': [(A, 0)],
        'knee_in_l': [(A, 0.15), (TOP, 0.3), (IMP, 0.0), (FIN, -0.1)],
        'knee_in_r': [(A, 0.15), (TOP, 0.0), (IMP, 0.4), (FIN, 0.6)],
        'e': [(A, 45), (T0, 45), (P2, 52), (P3, 88), (TOP, 106), (P5, 96), (P6, 70), (IMP, 45), (P8, 70), (P9, 102), (FIN, 110)],
        'h': [(A, 18), (T0, 18), (P2, 28), (P3, 45), (TOP, 62), (P5, 44), (P6, 26), (IMP, 15), (P8, -3), (P9, -10), (FIN, -10)],
        'reach': [(A, 0.985), (IMP, 0.985), (P8, 0.95), (P9, 0.88), (FIN, 0.72)],
        'omega': [(A, -4 if drv else 4), (T0, -4 if drv else 4), (P2, 85), (P3, 178), (TOP, 262), (P5, 222), (P6, 100), (IMP, -2 if drv else 8), (P8, -90), (P9, -178), (FIN, -255)],
        'lam': [(A, 46 if drv else 56), (P3, 52), (TOP, 55), (P5, 47), (P6, 44), (IMP, 46 if drv else 56), (P8, 50), (P9, 62), (FIN, 72)],
        'look': [(A, 0), (IMP + 2, 0), (P9 + 3, 1)],
    }
    spec = dict(kind=kind, stance=0.25 if drv else 0.21, flare_l=22, flare_r=-8, club=CLUBS['driver' if drv else 'iron'],
                frames=(A, END), impact=IMP, keys=dict(A=A, T0=T0, TOP=TOP, IMP=IMP, FIN=FIN, END=END),
                ball_y=-0.13 if drv else -0.03, head_z=0.012 if drv else 0.0, addr_unknowns=['e', 'h'] if drv else ['e', 'h', 'c_bend'])
    return Channels(ch), spec

def eval_swing(c, spec, t, ball=None):
    pose = Pose(rig)
    Dp, Dc = solve_body(pose, body, c, t, spec)
    a = arm_dir(Dc, c('e', t), c('h', t))
    if spec.get('rigid'):   # putting: the arms-club triangle rocks with the shoulders, no wrist action
        Dc0 = body_delta(c('c_bend', 0), c('c_turn', 0), c('c_side', 0))
        d = Dc @ Dc0.inverted() @ shaft_dir(c('omega', 0), c('lam', 0))
    else:
        d = shaft_dir(c('omega', t), c('lam', t))
    club = solve_club_arms(pose, body, Dc, a, d, c('reach', t), spec['club'])
    if ball is None: ball = club['head']
    far = ball + TGT * 18 + UP * 5
    look_head(pose, ball.lerp(far, c('look', t)))
    grip_fingers(pose, 'L'); grip_fingers(pose, 'R')
    pose.finish()
    return pose, club

def solve_frame(evalf, c, spec, t, unknowns, target, ball=None, iters=25):
    """Newton on channel keys at frame t so that club head == target (components that are not None)."""
    comps = [i for i in range(3) if target[i] is not None]
    for it in range(iters):
        _, club = evalf(c, spec, t, ball)
        r = [club['head'][i] - target[i] for i in comps]
        if max(abs(x) for x in r) < 2e-4: break
        J = []
        for k in unknowns:
            v0 = c(k, t); hstep = 0.2 if k in ('e', 'h', 'omega', 'c_bend', 'lam') else 0.002
            c.set_key(k, t, v0 + hstep)
            _, c2 = evalf(c, spec, t, ball)
            c.set_key(k, t, v0)
            J.append([(c2['head'][i] - club['head'][i]) / hstep for i in comps])
        # least squares J^T
        import numpy as np
        Jm = np.array(J).T; rv = np.array(r)
        dx = np.linalg.lstsq(Jm, -rv, rcond=None)[0]
        for k, dv in zip(unknowns, dx):
            c.set_key(k, t, c(k, t) + float(dv) * 0.8)
    return club

def build_swing(kind, chf=None):
    c, spec = (chf or swing_channels)(kind)
    A, T0, IMP = spec['keys']['A'], spec['keys']['T0'], spec['impact']
    target = (None, spec['ball_y'], spec['head_z'])
    club = solve_frame(eval_swing, c, spec, A, spec.get('addr_unknowns', ['e', 'h']), target)
    if T0 != A:
        c.set_key('e', T0, c('e', A)); c.set_key('h', T0, c('h', A))
    addr_head = club['head'].copy()
    if not spec.get('rigid'):
        tgt = (addr_head.x, addr_head.y - spec.get('imp_dy', 0.01), spec['head_z'])
        club_i = solve_frame(eval_swing, c, spec, IMP, ['e', 'h', 'c_bend'], tgt)
    else:
        _, club_i = eval_swing(c, spec, IMP, addr_head)
    return c, spec, addr_head, club_i

def chip_channels(kind='wedge'):
    A, T0, TOP, IMP, FIN, END = 0, 6, 20, 29, 40, 48
    ch = {
        'p_bend': [(A, 24)], 'p_turn': [(A, -8), (T0, -8), (TOP, 6), (IMP, -22), (FIN, -40)], 'p_side': [(A, 0)],
        'p_x': [(A, 0.06)], 'p_y': [(A, -0.03), (TOP, -0.025), (IMP, -0.04), (FIN, -0.05)],
        'p_z': [(A, -0.07), (FIN, -0.06)],
        'c_bend': [(A, 42), (TOP, 41), (IMP, 41), (FIN, 36)],
        'c_turn': [(A, -4), (T0, -4), (TOP, 42), (IMP, -12), (FIN, -45)],
        'c_side': [(A, 4), (TOP, 2), (IMP, 8), (FIN, 8)],
        'heel_l': [(A, 0)], 'pivot_l': [(A, 0)], 'roll_l': [(A, 0)],
        'heel_r': [(A, 0), (IMP, 4), (FIN, 18)], 'pivot_r': [(A, 0)], 'roll_r': [(A, 0)],
        'knee_in_l': [(A, 0.1)], 'knee_in_r': [(A, 0.1), (IMP, 0.25), (FIN, 0.35)],
        'e': [(A, 45), (T0, 45), (TOP, 66), (IMP, 45), (FIN, 62)],
        'h': [(A, 15), (T0, 15), (TOP, 32), (IMP, 15), (FIN, -6)],
        'reach': [(A, 0.985), (FIN, 0.95)],
        'omega': [(A, 6), (T0, 6), (TOP, 118), (IMP, 8), (FIN, -95)],
        'lam': [(A, 60), (TOP, 60), (IMP, 60), (FIN, 64)],
        'look': [(A, 0), (IMP + 3, 0), (FIN, 0.6)],
    }
    spec = dict(kind='chip', stance=0.13, flare_l=32, flare_r=-2, club=CLUBS['wedge'], frames=(A, END), impact=IMP,
                keys=dict(A=A, T0=T0, TOP=TOP, IMP=IMP, FIN=FIN, END=END), ball_y=0.02, head_z=0.0, imp_dy=0.012)
    return Channels(ch), spec

def putt_channels(kind='putter'):
    A, T0, TOP, IMP, FIN, END = 0, 12, 30, 42, 50, 60
    ch = {
        'p_bend': [(A, 26)], 'p_turn': [(A, 0)], 'p_side': [(A, 0)], 'p_x': [(A, 0.07)], 'p_y': [(A, -0.01)], 'p_z': [(A, -0.06)],
        'c_bend': [(A, 50)], 'c_turn': [(A, 0), (T0, 0), (TOP, 8), (IMP, 0), (FIN, -9)], 'c_side': [(A, 3)],
        'heel_l': [(A, 0)], 'pivot_l': [(A, 0)], 'roll_l': [(A, 0)], 'heel_r': [(A, 0)], 'pivot_r': [(A, 0)], 'roll_r': [(A, 0)],
        'knee_in_l': [(A, 0.1)], 'knee_in_r': [(A, 0.1)],
        'e': [(A, 58)], 'h': [(A, 14)], 'reach': [(A, 0.93)],
        'omega': [(A, 0)], 'lam': [(A, 72)], 'look': [(A, 0)],
    }
    spec = dict(kind='putt', stance=0.17, flare_l=8, flare_r=-4, club=CLUBS['putter'], frames=(A, END), impact=IMP, rigid=True,
                keys=dict(A=A, T0=T0, TOP=TOP, IMP=IMP, FIN=FIN, END=END), ball_y=-0.04, head_z=0.0, addr_unknowns=['c_bend', 'h'])
    return Channels(ch), spec

def address_loop(c_sw, spec_sw, name, n=60):
    """address hold with breathing + a small waggle; frame 0 and n are the swing's address frame exactly."""
    ch = {}
    for k in c_sw.spec:
        ch[k] = [(0, c_sw(k, 0)), (n, c_sw(k, 0))]
    v = lambda k: c_sw(k, 0)
    ch['omega'] = [(0, v('omega')), (14, v('omega')), (22, v('omega') + 14), (30, v('omega') - 2), (38, v('omega') + 8), (46, v('omega')), (n, v('omega'))]
    ch['e'] = [(0, v('e')), (14, v('e')), (22, v('e') + 3), (30, v('e')), (38, v('e') + 1.5), (46, v('e')), (n, v('e'))]
    ch['c_bend'] = [(0, v('c_bend')), (15, v('c_bend') - 0.8), (30, v('c_bend')), (45, v('c_bend') - 0.8), (n, v('c_bend'))]
    ch['p_y'] = [(0, v('p_y')), (20, v('p_y') + 0.006), (40, v('p_y') - 0.004), (n, v('p_y'))]
    spec = dict(spec_sw); spec['frames'] = (0, n)
    return Channels(ch), spec

# ------------------------------------------------------------------ standing motions (idle, celebrate): club held in the right hand
def stand_channels(kind):
    if kind == 'idle':
        n = 90
        ch = {
            'p_bend': [(0, 2)], 'p_turn': [(0, -4), (45, -1), (n, -4)], 'p_side': [(0, 1), (45, -1.5), (n, 1)],
            'p_x': [(0, 0.0)], 'p_y': [(0, 0.012), (45, -0.012), (n, 0.012)], 'p_z': [(0, -0.008), (45, -0.004), (n, -0.008)],
            'c_bend': [(0, 3), (22, 2.2), (45, 3), (67, 2.2), (n, 3)], 'c_turn': [(0, -6), (45, -3), (n, -6)], 'c_side': [(0, 0), (45, 1.5), (n, 0)],
            'heel_l': [(0, 0)], 'pivot_l': [(0, 0)], 'roll_l': [(0, 0)], 'heel_r': [(0, 0)], 'pivot_r': [(0, 0)], 'roll_r': [(0, 0)],
            'knee_in_l': [(0, 0.0)], 'knee_in_r': [(0, 0.0)],
            # right hand (club) in chest-relative offsets from the right shoulder: fwd, right, up
            'rf': [(0, 0.16), (45, 0.15), (n, 0.16)], 'rr': [(0, 0.10)], 'ru': [(0, -0.50)],
            'cd_fwd': [(0, 0.50)], 'cd_out': [(0, 0.22)], 'cd_down': [(0, 0.84), (45, 0.83), (n, 0.84)],
            'lf': [(0, 0.06)], 'lr': [(0, -0.07)], 'lu': [(0, -0.555)], 'fist': [(0, 0)], 'relax': [(0, 1)],
            'look_x': [(0, -8)], 'look_y': [(0, 0.0), (30, -1.5), (60, 1.0), (n, 0.0)], 'look_z': [(0, 1.6)],
        }
        return Channels(ch), dict(kind='idle', stance=0.13, flare_l=12, flare_r=-12, club=CLUBS['iron'], frames=(0, n), impact=None)
    # celebrate: left-hand fist pump (club stays in the right hand, down by his side)
    n = 60
    ch = {
        'p_bend': [(0, 2), (18, 6), (26, 10), (34, 7), (42, 10), (52, 3), (n, 2)], 'p_turn': [(0, -10), (n, -10)], 'p_side': [(0, 0)],
        'p_x': [(0, 0.0), (26, 0.03), (n, 0.0)], 'p_y': [(0, 0.0)], 'p_z': [(0, -0.01), (26, -0.07), (34, -0.05), (42, -0.07), (n, -0.01)],
        'c_bend': [(0, 3), (14, -6), (26, 18), (34, 10), (42, 20), (54, 4), (n, 3)], 'c_turn': [(0, -12), (14, -4), (26, -18), (42, -18), (n, -12)],
        'c_side': [(0, 0), (14, 6), (26, -2), (n, 0)],
        'heel_l': [(0, 0)], 'pivot_l': [(0, 0)], 'roll_l': [(0, 0)], 'heel_r': [(0, 0)], 'pivot_r': [(0, 0)], 'roll_r': [(0, 0)],
        'knee_in_l': [(0, 0.1)], 'knee_in_r': [(0, 0.1)],
        'rf': [(0, 0.16)], 'rr': [(0, 0.10)], 'ru': [(0, -0.50)],
        'cd_fwd': [(0, 0.50)], 'cd_out': [(0, 0.22)], 'cd_down': [(0, 0.84)],
        # left wrist: hanging -> cocked up by the ear -> pump down to the hip twice
        'lf': [(0, 0.06), (12, 0.26), (16, 0.30), (24, 0.14), (30, 0.24), (37, 0.12), (44, 0.12), (52, 0.08), (n, 0.06)],
        'lr': [(0, -0.07), (12, -0.16), (16, -0.17), (24, -0.10), (30, -0.15), (37, -0.10), (44, -0.10), (n, -0.07)],
        'lu': [(0, -0.555), (12, -0.08), (16, -0.02), (24, -0.44), (30, -0.22), (37, -0.45), (44, -0.45), (52, -0.52), (n, -0.555)],
        'fist': [(0, 0), (8, 1), (50, 1), (n, 0)], 'relax': [(0, 1), (8, 0), (50, 0), (n, 1)],
        'look_x': [(0, -8)], 'look_y': [(0, -3), (16, -6), (n, -3)], 'look_z': [(0, 1.9), (16, 2.6), (26, 1.4), (n, 1.8)],
    }
    return Channels(ch), dict(kind='celebrate', stance=0.13, flare_l=12, flare_r=-12, club=CLUBS['iron'], frames=(0, n), impact=None)

def eval_stand(c, spec, t, ball=None):
    pose = Pose(rig)
    Dp, Dc = solve_body(pose, body, c, t, spec)
    f = Dc @ FWD; r = Dc @ RIGHT; u = Dc @ UP
    # right hand carries the club: wrist from chest-relative offsets, shaft pointing down / forward / out
    S_R = pose.carried('RightArm').translation
    G0 = S_R + f * c('rf', t) + r * c('rr', t) + u * c('ru', t)
    d = (FWD * c('cd_fwd', t) + RIGHT * c('cd_out', t) - UP * c('cd_down', t)).normalized()
    a_ref = (G0 - S_R).normalized()
    Rc = club_frame(d, a_ref)
    R_hR = Rc @ O_R
    W_R = G0 - R_hR @ OFF_R
    pose.fk('RightShoulder'); pose.fk('LeftShoulder')
    pole_R = S_R + (-u - f * 0.6 + r * 0.6).normalized() * 0.5
    pose.two_bone('RightArm', 'RightForeArm', 'RightHand', W_R, pole_R, tag='RightArm')
    pose.twist_to('RightForeArm', 'RightHand', R_hR, 0.6)
    grip_fingers(pose, 'R')
    # left arm: relaxed hang or fist pump (wrist from chest-relative offsets)
    S_L = pose.carried('LeftArm').translation
    W_L = S_L + f * c('lf', t) + r * c('lr', t) + u * c('lu', t)
    pole_L = S_L + (-u * 0.8 - (r * -1) * 0.5 + f * -0.3).normalized() * 0.5 if c('fist', t) < 0.5 else S_L + (-u - r * 0.7 - f * 0.2).normalized() * 0.5
    pose.two_bone('LeftArm', 'LeftForeArm', 'LeftHand', W_L, pole_L, tag='LeftArm')
    fa = pose.P['LeftForeArm'].to_3x3()
    Rh = fa @ rig.rel('LeftHand').to_3x3()
    if c('fist', t) > 0.01:   # turn the fist so the knuckles face forward-out
        Rh = Matrix.Rotation(math.radians(-60 * c('fist', t)), 3, (pose.P['LeftHand'].translation - pose.P['LeftForeArm'].translation).normalized() if 'LeftHand' in pose.P else u) @ Rh
    pose.set_world_rot('LeftHand', Rh)
    if c('fist', t) > 0.01: fist(pose, 'L', c('fist', t))
    else: grip_fingers(pose, 'L', curl=0.0, relax=1.0)
    look_head(pose, Vector((c('look_x', t), c('look_y', t), c('look_z', t))), neck_share=0.5)
    pose.finish()
    club = dict(G=G0, Rc=Rc, head=G0 + d * (spec['club'] - GRIP_BELOW_BUTT), d=d, shift=0.0)
    return pose, club

# ------------------------------------------------------------------ keying
KEY_BONES = [b.name for b in arm.data.bones]
def key_action(name, frames, evalf, c, spec, ball):
    act = bpy.data.actions.new(name); act.use_fake_user = True
    arm.animation_data_create(); arm.animation_data.action = act
    info = []
    for fr in range(frames[0], frames[1] + 1):
        pose, club = evalf(c, spec, fr, ball)
        for n in KEY_BONES:
            pb = arm.pose.bones[n]
            pb.rotation_mode = 'QUATERNION'
            pb.rotation_quaternion = pose.Q.get(n, Quaternion())
            pb.location = pose.loc.get(n, Vector())
            pb.keyframe_insert('rotation_quaternion', frame=fr, group=n)
            if n == 'Hips': pb.keyframe_insert('location', frame=fr, group=n)
        info.append(dict(frame=fr, head=[round(v, 4) for v in club['head']], G=[round(v, 4) for v in club['G']],
                         err=[(e[0], round(e[2], 4)) for e in pose.err]))
    # make every key linear (sampled every frame)
    try:
        fcs = act.fcurves
    except AttributeError:
        fcs = [fc for l in act.layers for s in l.strips for cb in s.channelbags for fc in cb.fcurves]
    for fc in fcs:
        for kp in fc.keyframe_points: kp.interpolation = 'LINEAR'
    arm.animation_data.action = None
    return act, info

def rnd(v): return [round(x, 4) for x in v]

def run():
    meta = {}
    todo = ARGS.get('only', 'swing,swing_iron,address,address_iron,chip,putt,idle,celebrate').split(',')
    def do_swing(name, kind, chf=None, addr_name=None):
        c, spec, ah, ci = build_swing(kind, chf)
        act, info = key_action(name, spec['frames'], eval_swing, c, spec, ah)
        meta[name] = dict(club=spec['club'], frames=list(spec['frames']), keys=spec['keys'], impact_frame=spec['impact'],
                          impact_time=spec['impact'] / FPS, duration=(spec['frames'][1] - spec['frames'][0]) / FPS,
                          address_head=rnd(ah), impact_head=rnd(ci['head']), stance=spec['stance'], info=info)
        print('ACTION', name, 'impact', spec['impact'], 'addr head', rnd(ah), 'impact head', rnd(ci['head']),
              'max err', max([e[1] for i in info for e in i['err']] + [0]))
        if addr_name:
            ca, sa = address_loop(c, spec, addr_name)
            act2, info2 = key_action(addr_name, sa['frames'], eval_swing, ca, sa, ah)
            meta[addr_name] = dict(club=spec['club'], frames=list(sa['frames']), duration=sa['frames'][1] / FPS, address_head=rnd(ah), loop=True, info=info2)
    if 'swing' in todo: do_swing('swing', 'driver', None, 'address' if 'address' in todo else None)
    if 'swing_iron' in todo: do_swing('swing_iron', 'iron', None, 'address_iron' if 'address_iron' in todo else None)
    if 'chip' in todo: do_swing('chip', 'wedge', chip_channels)
    if 'putt' in todo: do_swing('putt', 'putter', putt_channels)
    for k in ('idle', 'celebrate'):
        if k in todo:
            c, spec = stand_channels(k)
            act, info = key_action(k, spec['frames'], eval_stand, c, spec, None)
            meta[k] = dict(club=spec['club'], frames=list(spec['frames']), duration=spec['frames'][1] / FPS, loop=(k == 'idle'), info=info)
            print('ACTION', k, 'max err', max([e[1] for i in info for e in i['err']] + [0]))
    old = {}
    if os.path.exists(HERE + '/golfer_anim_meta.json') and ARGS.get('only'):
        old = json.load(open(HERE + '/golfer_anim_meta.json'))
    old.update(meta)
    json.dump(old, open(HERE + '/golfer_anim_meta.json', 'w'), indent=1, default=str)
    bpy.ops.wm.save_as_mainfile(filepath=HERE + '/golfer_anim.blend')

if __name__ == "__main__" and not ARGS.get("norun"): run()
