# Pure-math posing for the golfer rig: FK, analytic 2-bone IK, club frame, hand grips.
# World frame (Blender, after the prep turn): golfer faces -X (FWD), target is -Y (TGT), up +Z.
# three.js after glTF export (x, y, z)_three = (x, z, -y)_blender: golfer faces -X, target +Z.
import math
from mathutils import Vector, Matrix, Quaternion

FWD = Vector((-1, 0, 0)); TGT = Vector((0, -1, 0)); UP = Vector((0, 0, 1)); RIGHT = -TGT
GRIP_BELOW_BUTT = 0.13          # club_grip origin sits 13 cm down the shaft from the butt end
HAND_SEP = 0.075                # lead hand centre is 9 cm up the shaft from the trail hand centre
OFF_L = Vector((0.0, 0.068, 0.030))   # shaft axis point in the lead-hand bone frame (along hand, palm side)
OFF_R = Vector((0.0, 0.075, 0.030))
BETA_L = math.radians(48)       # angle between hand axis and the shaft (diagonal across palm / fingers)
BETA_R = math.radians(62)

def rot(axis, deg):
    return Matrix.Rotation(math.radians(deg), 3, Vector(axis))
def Bend(d): return rot(TGT, d)         # tip the top toward the ball
def Turn(d): return rot(UP, -d)         # + = turn away from the target (backswing)
def Side(d): return rot(FWD, d)         # + = top leans away from the target
def body_delta(bend, turn, side):
    return Bend(bend) @ Turn(turn) @ Side(side)

def hand_offset(side):
    """hand bone orientation expressed in the club frame (columns = hand X,Y,Z in club coords)."""
    if side == 'R':
        b = BETA_R; c, s = math.cos(b), math.sin(b)
        X = Vector((-c, -s, 0)); Y = Vector((s, -c, 0)); Z = Vector((0, 0, 1))
    else:
        b = BETA_L; c, s = math.cos(b), math.sin(b)
        X = Vector((c, s, 0)); Y = Vector((s, -c, 0)); Z = Vector((0, 0, -1))
    M = Matrix((X, Y, Z)).transposed()
    return M
O_L = hand_offset('L'); O_R = hand_offset('R')

def club_frame(d, a):
    """d: shaft dir (grip -> head), a: lead arm dir. returns 3x3 with columns cx, cy(=-d, toward butt), cz(face normal)."""
    cy = (-d).normalized()
    cz = d.cross(a)
    if cz.length < 1e-6: cz = TGT.copy()
    cz.normalize()
    cz = (cz - cy * cz.dot(cy)).normalized()
    cx = cy.cross(cz)
    return Matrix((cx, cy, cz)).transposed()

def frame_from(cx, cy, cz):
    return Matrix((cx, cy, cz)).transposed()

def slerp_pow(M3, f):
    q = M3.to_quaternion()
    return Quaternion().slerp(q, f).to_matrix()

class Rig:
    def __init__(self, arm):
        self.arm = arm
        self.L = {b.name: b.matrix_local.copy() for b in arm.data.bones}
        self.PAR = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
        self.order = []
        def visit(b):
            self.order.append(b.name)
            for c in b.children: visit(c)
        for b in arm.data.bones:
            if b.parent is None: visit(b)
        self.head = {n: self.L[n].translation.copy() for n in self.L}

    def rel(self, n):
        p = self.PAR[n]
        return self.L[p].inverted() @ self.L[n] if p else self.L[n].copy()

class Pose:
    def __init__(self, rig):
        self.rig = rig; self.Q = {}; self.loc = {}; self.P = {}
        self.err = []

    def carried(self, n):
        p = self.rig.PAR[n]
        return (self.P[p] @ self.rig.rel(n)) if p else self.rig.L[n].copy()

    def basis(self, n):
        q = self.Q.get(n, Quaternion()); l = self.loc.get(n, Vector())
        return Matrix.Translation(l) @ q.to_matrix().to_4x4()

    def fk(self, n):
        self.P[n] = self.carried(n) @ self.basis(n)
        return self.P[n]

    def set_world_rot(self, n, R3):
        c = self.carried(n)
        Rb = c.to_3x3().inverted() @ R3
        self.Q[n] = Rb.to_quaternion().normalized()
        return self.fk(n)

    def set_world(self, n, M4):
        c = self.carried(n)
        B = c.inverted() @ M4
        self.loc[n] = B.translation.copy(); self.Q[n] = B.to_quaternion().normalized()
        return self.fk(n)

    def set_local(self, n, q):
        self.Q[n] = q; return self.fk(n)

    def pos(self, n):
        return self.P[n].translation.copy() if n in self.P else self.carried(n).translation.copy()

    def finish(self):
        for n in self.rig.order:
            if n not in self.P: self.fk(n)

    def two_bone(self, up, lo, end, W, pole, tag=''):
        rig = self.rig
        c_up = self.carried(up); S = c_up.translation.copy()
        Sr, Er, Wr = rig.head[up], rig.head[lo], rig.head[end]
        a = (Er - Sr).length; b = (Wr - Er).length
        d = W - S; dist = d.length
        lo_lim, hi_lim = abs(a - b) + 1e-4, (a + b) * 0.9995
        if dist > hi_lim:
            self.err.append((tag, 'reach', dist - hi_lim)); dist = hi_lim
        if dist < lo_lim: dist = lo_lim
        u = d.normalized(); pv = pole - S; v = pv - u * u.dot(pv)
        if v.length < 1e-6: v = u.orthogonal()
        v.normalize()
        cosA = max(-1, min(1, (a * a + dist * dist - b * b) / (2 * a * dist)))
        E = S + (u * cosA + v * math.sqrt(1 - cosA * cosA)) * a
        W2 = S + u * dist
        ur = (Wr - Sr).normalized(); vr = (Er - Sr) - ur * ur.dot(Er - Sr); vr.normalize()
        hr = ur.cross(vr).normalized(); h = u.cross(v).normalized()
        y_r = (Er - Sr).normalized(); y = (E - S).normalized()
        Rd = frame_from(y, h, y.cross(h)) @ frame_from(y_r, hr, y_r.cross(hr)).transposed()
        self.set_world_rot(up, Rd @ rig.L[up].to_3x3())
        y2_r = (Wr - Er).normalized(); y2 = (W2 - E).normalized()
        Rd2 = frame_from(y2, h, y2.cross(h)) @ frame_from(y2_r, hr, y2_r.cross(hr)).transposed()
        self.set_world_rot(lo, Rd2 @ rig.L[lo].to_3x3())
        return E, W2

    def twist_to(self, lo, hand, Rh, k=0.7):
        """put a share k of the hand's twist (about the forearm axis) into the forearm, then set the hand."""
        Rfa = self.P[lo].to_3x3()
        carried_h = Rfa @ self.rig.rel(hand).to_3x3()
        rel = (carried_h.inverted() @ Rh).to_quaternion()
        ang = 2 * math.atan2(rel.y, rel.w)
        if ang > math.pi: ang -= 2 * math.pi
        if ang < -math.pi: ang += 2 * math.pi
        self.set_world_rot(lo, Rfa @ Matrix.Rotation(k * ang, 3, 'Y'))
        self.set_world_rot(hand, Rh)
