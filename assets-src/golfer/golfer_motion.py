# Parametric golf motions -> per-frame Pose (golfer_rigmath). Each motion = keyed scalar channels (PCHIP) + solver.
import math
from mathutils import Vector, Matrix, Quaternion
from golfer_rigmath import *

# ------------------------------------------------------------------ PCHIP (monotone cubic: no overshoot, flat at extrema)
def pchip(keys):
    xs = [k[0] for k in keys]; ys = [k[1] for k in keys]; n = len(xs)
    if n == 1: return lambda x: ys[0]
    h = [xs[i + 1] - xs[i] for i in range(n - 1)]
    dl = [(ys[i + 1] - ys[i]) / h[i] for i in range(n - 1)]
    m = [0.0] * n
    m[0] = dl[0] if n > 1 else 0; m[-1] = dl[-1]
    for i in range(1, n - 1):
        if dl[i - 1] * dl[i] <= 0: m[i] = 0.0
        else:
            w1 = 2 * h[i] + h[i - 1]; w2 = h[i] + 2 * h[i - 1]
            m[i] = (w1 + w2) / (w1 / dl[i - 1] + w2 / dl[i])
    # flat ends (holds)
    m[0] = 0.0; m[-1] = 0.0
    def f(x):
        if x <= xs[0]: return ys[0]
        if x >= xs[-1]: return ys[-1]
        i = 0
        while xs[i + 1] < x: i += 1
        t = (x - xs[i]) / h[i]
        h00 = 2 * t ** 3 - 3 * t ** 2 + 1; h10 = t ** 3 - 2 * t ** 2 + t
        h01 = -2 * t ** 3 + 3 * t ** 2; h11 = t ** 3 - t ** 2
        return h00 * ys[i] + h10 * h[i] * m[i] + h01 * ys[i + 1] + h11 * h[i] * m[i + 1]
    return f

class Channels:
    def __init__(self, spec):
        self.spec = {k: list(v) for k, v in spec.items()}
        self.f = {k: pchip(sorted(v)) for k, v in self.spec.items()}
    def __call__(self, k, t):
        return self.f[k](t)
    def set_key(self, k, frame, value):
        self.spec[k] = [kv for kv in self.spec[k] if kv[0] != frame] + [(frame, value)]
        self.f[k] = pchip(sorted(self.spec[k]))

FINGERS = ('Index', 'Middle', 'Ring', 'Pinky')

def grip_fingers(pose, side, curl=1.0, relax=0.0):
    """curl the fingers around a grip (curl=1) or relax them (relax=1 -> loose open hand)."""
    S = 'Left' if side == 'L' else 'Right'
    base = {'Index': (55, 75, 45), 'Middle': (62, 80, 45), 'Ring': (66, 80, 45), 'Pinky': (70, 78, 40)}
    loose = (12, 18, 10)
    for f in FINGERS:
        for j in range(3):
            ang = base[f][j] * curl * (1 - relax) + loose[j] * relax
            pose.set_local('%sHand%s%d' % (S, f, j + 1), Quaternion((1, 0, 0), math.radians(ang)))
    th = (22, 25, 20) if curl > 0 else (5, 8, 5)
    for j in range(3):
        pose.set_local('%sHandThumb%d' % (S, j + 1), Quaternion((1, 0, 0), math.radians(th[j] * (1 - relax) + 4 * relax)))

def fist(pose, side, k=1.0):
    S = 'Left' if side == 'L' else 'Right'
    for f in FINGERS:
        for j, a in enumerate((80, 95, 60)):
            pose.set_local('%sHand%s%d' % (S, f, j + 1), Quaternion((1, 0, 0), math.radians(a * k)))
    for j, a in enumerate((20, 35, 40)):
        pose.set_local('%sHandThumb%d' % (S, j + 1), Quaternion((1, 0, 0), math.radians(a * k)))

class Body:
    """static data about the rig needed by the motions"""
    def __init__(self, rig):
        self.rig = rig
        L = rig.L
        self.hips_rest = L['Hips'].copy()
        self.arm_len = (rig.head['LeftForeArm'] - rig.head['LeftArm']).length + (rig.head['LeftHand'] - rig.head['LeftForeArm']).length
        self.ankle_rest = {s: rig.head[s + 'Foot'].copy() for s in ('Left', 'Right')}
        self.toe_rest = {s: rig.head[s + 'ToeBase'].copy() for s in ('Left', 'Right')}

def foot_world(body, side, stance_y, flare, heel_lift=0.0, pivot=0.0, fx=0.0, roll=0.0):
    """returns (ankle position, foot 3x3, toe 3x3). side 'Left' is the lead foot (toward the target, -Y)."""
    rig = body.rig
    a0 = body.ankle_rest[side]; t0 = body.toe_rest[side]
    # stance: move the rest foot so the ankle sits at (fx, stance_y) keeping its height, then flare about the ankle
    off = Vector((fx - a0.x, stance_y - a0.y, 0))
    Rf = rot(UP, flare)
    ankle = a0 + off; toe = ankle + Rf @ (t0 - a0)
    Rfoot = Rf @ rig.L[side + 'Foot'].to_3x3(); Rtoe = Rf @ rig.L[side + 'ToeBase'].to_3x3()
    if heel_lift or pivot or roll:
        fdir = (toe - ankle); fdir.z = 0; fdir.normalize()
        lat = UP.cross(fdir).normalized()
        R = rot(UP, pivot) @ Matrix.Rotation(math.radians(heel_lift), 3, lat) @ Matrix.Rotation(math.radians(roll), 3, fdir)
        ankle = toe + R @ (ankle - toe)
        Rfoot = R @ Rfoot
        Rtoe = rot(UP, pivot) @ Matrix.Rotation(math.radians(roll), 3, fdir) @ Rtoe
    return ankle, Rfoot, Rtoe

def solve_body(pose, body, c, t, spec):
    """common lower body + torso + head for every motion. c: Channels. spec: motion constants."""
    rig = body.rig
    pose.set_local('Root', Quaternion())
    # pelvis
    Dp = body_delta(c('p_bend', t), c('p_turn', t), c('p_side', t))
    hp = rig.head['Hips']
    ppos = Vector((hp.x + c('p_x', t), hp.y + c('p_y', t), hp.z + c('p_z', t)))
    M = Matrix.Translation(ppos) @ (Dp @ rig.L['Hips'].to_3x3()).to_4x4()
    pose.set_world('Hips', M)
    # legs
    for side, sgn in (('Left', -1), ('Right', 1)):
        k = 'l' if side == 'Left' else 'r'
        ankle, Rfoot, Rtoe = foot_world(body, side, sgn * spec['stance'], spec['flare_' + k],
                                        c('heel_' + k, t), c('pivot_' + k, t), spec.get('foot_x', 0.0), c('roll_' + k, t))
        hipj = pose.carried(side + 'UpLeg').translation
        knee_dir = (Dp @ FWD) * 1.0 + Vector((0, -sgn * c('knee_in_' + k, t), 0))
        pole = (hipj + ankle) / 2 + knee_dir.normalized() * 0.6
        pose.two_bone(side + 'UpLeg', side + 'Leg', side + 'Foot', ankle, pole, tag=side + 'Leg')
        pose.set_world_rot(side + 'Foot', Rfoot)
        pose.set_world_rot(side + 'ToeBase', Rtoe)
    # spine: distribute chest delta over Spine, Spine1, Spine2
    Dc = body_delta(c('c_bend', t), c('c_turn', t), c('c_side', t))
    Delta = Dc @ Dp.inverted()
    for n, share in (('Spine', 0.30), ('Spine1', 0.35), ('Spine2', 0.35)):
        pose.set_world_rot(n, slerp_pow(Delta, share) @ pose.carried(n).to_3x3())
    for side in ('Left', 'Right'):
        pose.fk(side + 'Shoulder')
    return Dp, Dc

def look_head(pose, P, roll=0.0, neck_share=0.4):
    rig = pose.rig; Z = Vector((0, 0, 1))
    def eye_of(M): return M.translation + M.to_3x3() @ Vector((0, 0.09, 0.07))
    pose.fk('Neck') if 'Neck' not in pose.P else None
    cn = pose.carried('Neck')
    hc = cn @ rig.rel('Head')
    q = (hc.to_3x3() @ Z).rotation_difference((P - eye_of(hc)).normalized())
    pose.set_world_rot('Neck', Quaternion().slerp(q, neck_share).to_matrix() @ cn.to_3x3())
    ch = pose.carried('Head')
    g = (P - eye_of(ch)).normalized()
    q2 = (ch.to_3x3() @ Z).rotation_difference(g)
    if roll: q2 = Quaternion(g, math.radians(roll)) @ q2
    pose.set_world_rot('Head', q2.to_matrix() @ ch.to_3x3())

def arm_dir(Dc, e, h):
    f = Dc @ FWD; u = Dc @ UP; r = Dc @ RIGHT
    e = math.radians(e); h = math.radians(h)
    return (-math.cos(e) * u + math.sin(e) * (math.cos(h) * f + math.sin(h) * r)).normalized()

def shaft_dir(omega, lam):
    m1 = (FWD * math.cos(math.radians(lam)) - UP * math.sin(math.radians(lam)))
    m2 = RIGHT.copy()
    w = math.radians(omega)
    return (m1 * math.cos(w) + m2 * math.sin(w)).normalized()

def solve_club_arms(pose, body, Dc, a, d, reach, club_len, roll_face=0.0, right_pole_extra=Vector(), clav=(0.15, 0.3)):
    """lead arm along a (from the lead shoulder), club along d; both hands on the grip. returns club info."""
    Rc = club_frame(d, a)
    if roll_face: Rc = Matrix.Rotation(math.radians(roll_face), 3, Rc.col[1]) @ Rc
    R_hL = Rc @ O_L; R_hR = Rc @ O_R; cy = Rc.col[1]
    def grip(S_L):
        W_L = S_L + a * (body.arm_len * reach)
        P_L = W_L + R_hL @ OFF_L
        G = P_L - cy * HAND_SEP
        return W_L, G, G - R_hR @ OFF_R
    W_L, G, W_R = grip(pose.carried('LeftArm').translation)
    # shoulder girdle: let each clavicle swing its shoulder joint a little toward its hand (protraction / depression)
    for side, W, k in (('Left', W_L, clav[0]), ('Right', W_R, clav[1])):
        cn = side + 'Shoulder'; C = pose.P[cn].translation; J = pose.carried(side + 'Arm').translation
        q = (J - C).rotation_difference(W - C)
        pose.set_world_rot(cn, Quaternion().slerp(q, k).to_matrix() @ pose.P[cn].to_3x3())
    S_L = pose.carried('LeftArm').translation
    W_L, G, W_R = grip(S_L)
    # keep both hands on the grip: if the trail arm cannot reach, slide the whole grip toward the trail shoulder
    S_R = pose.carried('RightArm').translation
    maxR = body.arm_len * 0.985
    shift = Vector()
    for _ in range(3):
        dv = (W_R + shift) - S_R
        if dv.length <= maxR: break
        shift -= dv.normalized() * (dv.length - maxR)
    W_L = W_L + shift; G = G + shift; W_R = W_R + shift
    u = Dc @ UP; f = Dc @ FWD
    # elbows: lead points to the lead hip, trail elbow points down / at the trail hip
    pole_L = S_L + (-u * 1.0 - f * 0.25 + (Dc @ RIGHT) * 0.25) * 0.5
    S_R = pose.carried('RightArm').translation
    pole_R = S_R + (-u * 1.0 - f * 0.1 - (Dc @ RIGHT) * 0.15 + right_pole_extra).normalized() * 0.5
    pose.two_bone('LeftArm', 'LeftForeArm', 'LeftHand', W_L, pole_L, tag='LeftArm')
    pose.twist_to('LeftForeArm', 'LeftHand', R_hL, 0.7)
    pose.two_bone('RightArm', 'RightForeArm', 'RightHand', W_R, pole_R, tag='RightArm')
    pose.twist_to('RightForeArm', 'RightHand', R_hR, 0.7)
    head = G + d * (club_len - GRIP_BELOW_BUTT)
    return dict(G=G, Rc=Rc, head=head, W_L=W_L, W_R=W_R, d=d, shift=shift.length)
