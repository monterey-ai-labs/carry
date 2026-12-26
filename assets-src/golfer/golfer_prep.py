# Stage 2: clean the MPFB human into a game-ready golfer: bake shape keys, cut hidden skin, left glove only,
# scale to 1.83 m, cap + belt, PBR materials, rename bones, add Root + club_grip. Saves golfer_rig.blend
import bpy, bmesh, os, math
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__))
DATA = HERE + '/bl_user/extensions/.user/user_default/mpfb/data'
bpy.ops.wm.open_mainfile(filepath=HERE + '/golfer_base.blend')
arm = bpy.data.objects['golfer']
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
def ob(suffix):
    return next(o for o in meshes if o.name.endswith(suffix))
body = ob('.body'); polo = ob('polo_shirt'); trou = ob('male_trouser'); shoes = ob('shoes05')
glove = ob('gloves_short'); hair = ob('short02'); eyes = ob('high-poly'); brows = ob('eyebrow001'); lashes = ob('eyelashes01')

def activate(o):
    bpy.ops.object.mode_set(mode='OBJECT') if bpy.context.object and bpy.context.object.mode != 'OBJECT' else None
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o

# 1. bake shape keys + apply mask modifiers (except the glove delete mask: only the LEFT hand is gloved)
for o in meshes:
    activate(o)
    if o.data.shape_keys:
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
activate(body)
glove_group = None
for m in list(body.modifiers):
    if m.type == 'MASK':
        if 'gloves' in m.name:
            glove_group = m.vertex_group; body.modifiers.remove(m); continue
        bpy.ops.object.modifier_apply(modifier=m.name)

# 2. cut body skin hidden under polo / trousers / shoes / left glove (ray test along the normal, rest pose)
def bvh_of(o):
    bm = bmesh.new(); bm.from_mesh(o.data); bm.transform(o.matrix_world)
    t = BVHTree.FromBMesh(bm); bm.free(); return t
covers = [bvh_of(o) for o in (polo, trou, shoes)]
mw = body.matrix_world
bm = bmesh.new(); bm.from_mesh(body.data); bm.verts.ensure_lookup_table()
gidx = body.vertex_groups[glove_group].index if glove_group else None
dl = body.data.deform_layers if False else None
deform = bm.verts.layers.deform.verify()
covered = set()
for v in bm.verts:
    p = mw @ v.co; n = (mw.to_3x3() @ v.normal).normalized()
    hit = False
    for t in covers:
        loc, nor, i, d = t.ray_cast(p - n * 0.002, n, 0.06)
        if loc is not None:
            hit = True; break
    if not hit and gidx is not None and gidx in v[deform] and p.x > 0.0:
        hit = True  # left hand under the glove
    if hit: covered.add(v.index)
# keep a 2-ring margin of skin under every garment edge (no gaps at sleeves, collar, cuffs)
for _ in range(2):
    edge = set()
    for i in covered:
        for e in bm.verts[i].link_edges:
            if e.other_vert(bm.verts[i]).index not in covered: edge.add(i); break
    covered -= edge
dele = [bm.verts[i] for i in covered]
bmesh.ops.delete(bm, geom=dele, context='VERTS')
bm.to_mesh(body.data); bm.free()
print('BODY cut', len(covered), 'verts; faces now', len(body.data.polygons))

# 3. glove: keep only the left-hand glove
bm = bmesh.new(); bm.from_mesh(glove.data)
bmesh.ops.delete(bm, geom=[v for v in bm.verts if (glove.matrix_world @ v.co).x < 0], context='VERTS')
bm.to_mesh(glove.data); bm.free()

# 4. scale so the top of the head (barefoot) is 1.83 m: ground stays at the sole of the shoes
def zmax(o): return max((o.matrix_world @ v.co).z for v in o.data.vertices)
def zmin(o): return min((o.matrix_world @ v.co).z for v in o.data.vertices)
head_top = zmax(body); sole = zmin(shoes); foot = zmin(body) if len(body.data.vertices) else sole
print('HEIGHT raw head_top', head_top, 'shoe sole', sole)
s = 1.83 / head_top
bpy.ops.object.select_all(action='DESELECT')
arm.select_set(True)
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = arm
arm.scale = (s, s, s)
bpy.context.view_layer.update()
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
# put shoe soles on the ground
dz = -zmin(shoes)
arm.location.z += dz
bpy.context.view_layer.update()
bpy.ops.object.select_all(action='DESELECT'); arm.select_set(True)
for o in meshes: o.select_set(True)
bpy.ops.object.transform_apply(location=True, rotation=False, scale=False)
print('HEIGHT final head', zmax(body), 'hair', zmax(hair), 'sole', zmin(shoes))

# 5. rename bones (drop the mixamorig: prefix), add Root (at the feet) and club_grip (right hand)
activate(arm)
for b in arm.data.bones:
    b.name = b.name.replace('mixamorig:', '')
bpy.ops.object.mode_set(mode='EDIT')
eb = arm.data.edit_bones
root = eb.new('Root'); root.head = (0, 0, 0); root.tail = (0, 0.25, 0)
eb['Hips'].parent = root
rh = eb['RightHand']
grip = eb.new('club_grip'); grip.parent = rh; grip.use_deform = False
# placeholder; the grip pose is set precisely in the animation stage (golfer_anim.py) from the finger geometry
grip.head = rh.head + (rh.tail - rh.head) * 1.2; grip.tail = grip.head + Vector((0, 0, -0.1))
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- 6. textures (tinted / cleaned, saved as golfer_tex_*)
import numpy as np
TEX = HERE + '/golfer_tex'; os.makedirs(TEX, exist_ok=True)
C = DATA + '/clothes/'
def load_np(path):
    im = bpy.data.images.load(path, check_existing=False); w, h = im.size
    a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4); bpy.data.images.remove(im); return a
def save_np(a, path, fmt='PNG', size=None):
    h, w = a.shape[:2]
    im = bpy.data.images.new(os.path.basename(path), w, h, alpha=True)
    im.pixels = np.clip(a, 0, 1).ravel()
    if size and (w > size or h > size): im.scale(min(w, size), min(h, size))
    im.filepath_raw = path; im.file_format = fmt
    if fmt == 'JPEG': bpy.context.scene.render.image_settings.quality = 90
    im.save(); bpy.data.images.remove(im); return path
rng = np.random.default_rng(7)
def fabric(h, w, base, amp=0.05, scale=3):
    n = rng.normal(0, 1, (h // scale + 1, w // scale + 1)).astype(np.float32)
    n = np.kron(n, np.ones((scale, scale), np.float32))[:h, :w]
    a = np.ones((h, w, 4), np.float32)
    for i in range(3): a[..., i] = base[i] * (1 + amp * n)
    return a
# polo: navy pique, texture defects (black blotch, white label) removed by using the luminance-normalised base
pb = load_np(C + 'namuhekam_male_polo_shirt/Polo_Base_Color.png')
lum = pb[..., :3].mean(axis=2); med = np.median(lum)
detail = np.clip(lum / med, 0.85, 1.15)
navy = (0.10, 0.155, 0.32)
polo_a = np.ones_like(pb)
for i in range(3): polo_a[..., i] = navy[i] * detail
save_np(polo_a, TEX + '/golfer_tex_polo.jpg', 'JPEG', 1024)
save_np(fabric(1024, 1024, (0.74, 0.70, 0.61), 0.05, 2), TEX + '/golfer_tex_trousers.jpg', 'JPEG')
gl = load_np(C + 'toigo_gloves_short/Gloves03UV.png'); gl_l = gl[..., :3].mean(axis=2)
glove_a = np.ones_like(gl)
for i, c in enumerate((0.86, 0.85, 0.82)): glove_a[..., i] = c * np.clip(gl_l / max(np.median(gl_l), 1e-3), 0.8, 1.1)
save_np(glove_a, TEX + '/golfer_tex_glove.jpg', 'JPEG', 1024)
sk = load_np(DATA + '/skins/young_caucasian_male/young_lightskinned_male_diffuse.png')
sk[..., 0] *= 1.03; sk[..., 2] *= 0.95   # a touch of sun on a tour pro
save_np(sk, TEX + '/golfer_tex_skin.jpg', 'JPEG', 2048)
shz = load_np(C + 'shoes05/shoes05_diffuse.png'); save_np(shz, TEX + '/golfer_tex_shoes.jpg', 'JPEG', 1024)
save_np(load_np(C + 'namuhekam_male_polo_shirt/Polo_Normal_OpenGL.png'), TEX + '/golfer_tex_polo_normal.png', 'PNG', 1024)
save_np(load_np(DATA + '/hair/short02/short02_diffuse.png'), TEX + '/golfer_tex_hair.png', 'PNG', 1024)
save_np(load_np(DATA + '/hair/short02/short02_normal.png'), TEX + '/golfer_tex_hair_normal.png', 'PNG', 1024)
save_np(load_np(DATA + '/eyes/materials/brown_eye.png'), TEX + '/golfer_tex_eyes.png', 'PNG', 512)

# ---------------------------------------------------------------- 6b. taper the trouser legs below mid-thigh (tailored)
def leg_axis(side, z):
    up = arm.data.bones[side + 'UpLeg']; lo = arm.data.bones[side + 'Leg']
    for b in (up, lo):
        h = arm.matrix_world @ b.head_local; t = arm.matrix_world @ b.tail_local
        if t.z <= z <= h.z:
            f = (z - h.z) / (t.z - h.z); return h.lerp(t, f)
    b = lo; return arm.matrix_world @ (b.tail_local if z < (arm.matrix_world @ b.tail_local).z else up.head_local)
for v in trou.data.vertices:
    co = trou.matrix_world @ v.co
    if co.z > 0.75: continue
    side = 'Left' if co.x > 0 else 'Right'
    c = leg_axis(side, co.z)
    f = 1.0 - 0.16 * min(1.0, (0.75 - co.z) / 0.55)
    v.co.x = c.x + (co.x - c.x) * f; v.co.y = c.y + (co.y - c.y) * f

# ---------------------------------------------------------------- 7. belt from the trousers waistband, polo tucked in
def verts_w(o): return [o.matrix_world @ v.co for v in o.data.vertices]
tw = verts_w(trou)
bmT = bmesh.new(); bmT.from_mesh(trou.data); bmT.verts.ensure_lookup_table()
bnd = [v for v in bmT.verts if v.is_boundary and v.co.z > 0.95]
cx = sum(v.co.x for v in bnd) / len(bnd); cy = sum(v.co.y for v in bnd) / len(bnd)
def ang(co): return math.atan2(co.y - cy, co.x - cx)
bins = {}
for v in bnd:
    k = int((ang(v.co) + math.pi) / (2 * math.pi) * 72) % 72
    bins[k] = max(bins.get(k, -1), v.co.z)
for k in range(72):
    if k not in bins:
        j = min(bins, key=lambda q: min(abs(q - k), 72 - abs(q - k))); bins[k] = bins[j]
def topz(co): return bins[int((ang(co) + math.pi) / (2 * math.pi) * 72) % 72]
BELT_W = 0.036
belt_faces = [f for f in bmT.faces if all(v.co.z > topz(v.co) - BELT_W for v in f.verts)]
bmB = bmesh.new()
vmap = {}
for f in belt_faces:
    vs = []
    for v in f.verts:
        if v.index not in vmap:
            nv = bmB.verts.new(v.co + v.normal * 0.0035); vmap[v.index] = nv
        vs.append(vmap[v.index])
    bmB.faces.new(vs)
belt_me = bpy.data.meshes.new('golfer_belt'); bmB.to_mesh(belt_me); bmB.free()
belt = bpy.data.objects.new('golfer_belt', belt_me); bpy.context.scene.collection.objects.link(belt)
belt.parent = arm
sol = belt.modifiers.new('sol', 'SOLIDIFY'); sol.thickness = 0.004; sol.offset = 1
activate(belt); bpy.ops.object.modifier_apply(modifier='sol')
front = min(bnd, key=lambda v: v.co.y)  # front of the waist (character faces -Y before the turn)
fz = topz(front.co) - BELT_W / 2
bpy.ops.mesh.primitive_cube_add(size=1, location=(front.co.x, front.co.y - 0.009, fz))
buckle = bpy.context.object; buckle.name = 'golfer_buckle'; buckle.scale = (0.044, 0.005, BELT_W * 0.8)
bpy.ops.object.transform_apply(scale=True)
bev = buckle.modifiers.new('bev', 'BEVEL'); bev.width = 0.0015; bev.segments = 2
bpy.ops.object.modifier_apply(modifier='bev')
# join buckle into the belt (two materials)
bpy.ops.object.select_all(action='DESELECT'); buckle.select_set(True); belt.select_set(True)
bpy.context.view_layer.objects.active = belt
leather_slot = None
bpy.ops.object.join()
bmT.free()
# skin weights for the belt: copy from the trousers
def transfer_weights(dst, src):
    dst.vertex_groups.clear()
    for g in src.vertex_groups: dst.vertex_groups.new(name=g.name)
    dt = dst.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = src
    dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}; dt.vert_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
    activate(dst); bpy.ops.object.modifier_apply(modifier='dt')
    am = dst.modifiers.new('Armature', 'ARMATURE'); am.object = arm
transfer_weights(belt, trou)
# polo: cut below the belt top, pull the last 4 cm in onto the trousers so the shirt reads as tucked in
bmP = bmesh.new(); bmP.from_mesh(polo.data)
cut = [v for v in bmP.verts if v.co.z < topz(v.co) - 0.012]
bmesh.ops.delete(bmP, geom=cut, context='VERTS'); bmP.to_mesh(polo.data); bmP.free()
vg = polo.vertex_groups.new(name='tuck')
for v in polo.data.vertices:
    d = v.co.z - (topz(v.co) - 0.012)
    if d < 0.05: vg.add([v.index], max(0.0, 1 - d / 0.05) ** 1.5, 'REPLACE')
sw = polo.modifiers.new('tuck', 'SHRINKWRAP'); sw.target = trou; sw.vertex_group = 'tuck'; sw.offset = 0.0015
sw.wrap_method = 'NEAREST_SURFACEPOINT'
activate(polo)
while polo.modifiers[0].name != 'tuck': bpy.ops.object.modifier_move_up(modifier='tuck')
bpy.ops.object.modifier_apply(modifier='tuck')

# ---------------------------------------------------------------- 8. cap (modelled here: crown + curved brim), rigid on Head
headb = arm.data.bones['Head']
brow_z = sum(v.co.z for v in brows.data.vertices) / len(brows.data.vertices)
hb = [body.matrix_world @ v.co for v in body.data.vertices if (body.matrix_world @ v.co).z > brow_z - 0.02]
hcx = (max(p.x for p in hb) + min(p.x for p in hb)) / 2
hfront = min(p.y for p in hb if p.z > brow_z + 0.015)
hback = max(p.y for p in hb if p.z > brow_z + 0.015)
hcy = (hfront + hback) / 2
htop = max(p.z for p in hb)
TILT = math.radians(10)      # rim higher at the front
rim_front_z = brow_z + 0.020
def rim_z(y):  # rim plane: front higher, back lower
    return rim_front_z - (y - hfront) * math.tan(TILT)
inside = [p for p in hb if p.z > rim_z(p.y) - 0.002]
# fit an ellipsoid centred over the rim: radii from the skull points + a cotton margin
cz0 = rim_z(hcy)
NE = 2.7   # superellipse exponent: fuller, cap-like crown instead of a bowl
rx = max(abs(p.x - hcx) for p in inside) + 0.009
ry = max(abs(p.y - hcy) for p in inside) + 0.009
rz = 0.0
for p in inside:
    exy = ((p.x - hcx) / rx) ** 2 + ((p.y - hcy) / ry) ** 2
    if exy < 0.98: rz = max(rz, (p.z - rim_z(p.y)) / (1 - exy ** (NE / 2)) ** (1 / NE))
rz += 0.006
bm = bmesh.new()
seg, rings = 40, 12
grid = []
for i in range(rings + 1):
    phi = (math.pi / 2) * i / rings        # 0 = rim, pi/2 = top
    cr = math.cos(phi) ** (2 / NE) if i < rings else 0.0
    sz = math.sin(phi) ** (2 / NE)
    row = []
    for j in range(seg):
        a = 2 * math.pi * j / seg
        x = hcx + rx * cr * math.cos(a)
        y = hcy + ry * cr * math.sin(a)
        z = rim_z(y) + rz * sz
        row.append(bm.verts.new((x, y, z)) if i < rings else None)
    grid.append(row)
topv = bm.verts.new((hcx, hcy, cz0 + rz))
for i in range(rings - 1):
    for j in range(seg):
        bm.faces.new((grid[i][j], grid[i][(j + 1) % seg], grid[i + 1][(j + 1) % seg], grid[i + 1][j]))
for j in range(seg):
    bm.faces.new((grid[rings - 1][j], grid[rings - 1][(j + 1) % seg], topv))
# brim: front half of the rim (front = -Y), 7.5 cm deep, curved down at the sides, tipped down 8 deg
bseg = 16; inner = []; outer = []
for j in range(bseg + 1):
    a = -math.pi / 2 + (j / bseg - 0.5) * math.radians(150)   # around the front (-Y)
    xi = hcx + (rx + 0.002) * math.cos(a); yi = hcy + (ry + 0.002) * math.sin(a); zi = rim_z(yi)
    s = (j / bseg - 0.5) * 2                                     # -1..1 across the brim
    depth = 0.075 * math.sqrt(max(0.0, 1 - s * s)) + 0.004
    xo = xi + depth * math.cos(a) * 0.55; yo = yi + depth * (math.sin(a) * 1.0)
    zo = zi - depth * math.tan(math.radians(8)) - 0.014 * s * s
    inner.append(bm.verts.new((xi, yi, zi))); outer.append(bm.verts.new((xo, yo, zo)))
for j in range(bseg):
    bm.faces.new((inner[j], inner[j + 1], outer[j + 1], outer[j]))
bm.normal_update()
cap_me = bpy.data.meshes.new('golfer_cap'); bm.to_mesh(cap_me); bm.free()
cap = bpy.data.objects.new('golfer_cap', cap_me); bpy.context.scene.collection.objects.link(cap); cap.parent = arm
activate(cap)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
sol = cap.modifiers.new('sol', 'SOLIDIFY'); sol.thickness = 0.004; sol.offset = -1
bpy.ops.object.modifier_apply(modifier='sol')
for p in cap.data.polygons: p.use_smooth = True
cap.vertex_groups.new(name='Head').add(list(range(len(cap.data.vertices))), 1.0, 'REPLACE')
cap.modifiers.new('Armature', 'ARMATURE').object = arm
# hair: drop the hair inside the crown (keeps the sides/back below the rim)
bmH = bmesh.new(); bmH.from_mesh(hair.data)
def inside_cap(co):
    return co.z > rim_z(co.y) - 0.003 and ((co.x - hcx) / rx) ** 2 + ((co.y - hcy) / ry) ** 2 < 1.0
bmesh.ops.delete(bmH, geom=[f for f in bmH.faces if all(inside_cap(v.co) for v in f.verts)], context='FACES')
# push any hair still poking through the crown back inside it
for v in bmH.verts:
    co = v.co
    if co.z > rim_z(co.y) - 0.003:
        e = (((co.x - hcx) / rx) ** 2 + ((co.y - hcy) / ry) ** 2) ** (NE / 2) + (max(0.0, co.z - rim_z(co.y)) / rz) ** NE
        if e > 0.92 and e < 1.6:
            k = math.sqrt(0.92 / e)
            v.co.x = hcx + (co.x - hcx) * k; v.co.y = hcy + (co.y - hcy) * k
bmH.to_mesh(hair.data); bmH.free()
print('CAP rx ry rz', rx, ry, rz, 'rim front z', rim_front_z)

# ---------------------------------------------------------------- 9. turn the whole character to face -X (three.js: faces -X, target +Z on his left)
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o.type in ('MESH', 'ARMATURE'): o.select_set(True)
bpy.context.view_layer.objects.active = arm
arm.rotation_euler = (0, 0, math.radians(-90))
bpy.context.view_layer.update()
for o in bpy.data.objects:
    if o.type == 'MESH' and o.parent is None: o.parent = arm
bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
# re-point the Root bone so it lies along the target line (+Y bone axis = away from the target? keep simple: forward)
bpy.ops.object.mode_set(mode='EDIT')
r = arm.data.edit_bones['Root']; r.head = (0, 0, 0); r.tail = (-0.25, 0, 0); r.roll = 0
bpy.ops.object.mode_set(mode='OBJECT')

# ---------------------------------------------------------------- 10. materials -> clean Principled PBR (glTF friendly)
def tex(path, nt, colorspace='sRGB', maxsize=2048):
    img = bpy.data.images.load(path, check_existing=True)
    img.colorspace_settings.name = colorspace
    if max(img.size) > maxsize: img.scale(min(img.size[0], maxsize), min(img.size[1], maxsize))
    n = nt.nodes.new('ShaderNodeTexImage'); n.image = img; return n
def pbr(name, base=None, normal=None, rough=None, rough_val=0.6, alpha=None, metallic=0.0, color=None, nstrength=1.0, blend='HASHED'):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); b = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(b.outputs[0], out.inputs[0])
    b.inputs['Roughness'].default_value = rough_val; b.inputs['Metallic'].default_value = metallic
    if color: b.inputs['Base Color'].default_value = (*color, 1)
    if base:
        t = tex(base, nt); nt.links.new(t.outputs['Color'], b.inputs['Base Color'])
        if alpha:
            nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
            try: m.surface_render_method = 'DITHERED' if blend == 'HASHED' else 'BLENDED'
            except Exception: pass
    if normal:
        t = tex(normal, nt, 'Non-Color', 1024); nm = nt.nodes.new('ShaderNodeNormalMap'); nm.inputs['Strength'].default_value = nstrength
        nt.links.new(t.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs[0], b.inputs['Normal'])
    if rough:
        t = tex(rough, nt, 'Non-Color', 1024); nt.links.new(t.outputs['Color'], b.inputs['Roughness'])
    return m
def setmat(o, *ms):
    o.data.materials.clear()
    for m in ms: o.data.materials.append(m)
setmat(body, pbr('golfer_skin', TEX + '/golfer_tex_skin.jpg', rough_val=0.52))
setmat(polo, pbr('golfer_polo', TEX + '/golfer_tex_polo.jpg', TEX + '/golfer_tex_polo_normal.png', rough_val=0.85))
setmat(trou, pbr('golfer_trousers', TEX + '/golfer_tex_trousers.jpg', rough_val=0.8))
setmat(shoes, pbr('golfer_shoes', TEX + '/golfer_tex_shoes.jpg', rough_val=0.4))
setmat(glove, pbr('golfer_glove', TEX + '/golfer_tex_glove.jpg', rough_val=0.55))
setmat(hair, pbr('golfer_hair', TEX + '/golfer_tex_hair.png', TEX + '/golfer_tex_hair_normal.png', rough_val=0.5, alpha=True))
setmat(eyes, pbr('golfer_eyes', TEX + '/golfer_tex_eyes.png', rough_val=0.08, alpha=True, blend='BLEND'))
setmat(brows, pbr('golfer_brows', DATA + '/eyebrows/eyebrow001/eyebrow001.png', alpha=True, rough_val=0.7))
setmat(lashes, pbr('golfer_lashes', DATA + '/eyelashes/eyelashes01/eyelashes01.png', alpha=True, rough_val=0.7))
setmat(cap, pbr('golfer_cap', color=(0.82, 0.82, 0.80), rough_val=0.85))
belt_m = pbr('golfer_belt', color=(0.025, 0.02, 0.018), rough_val=0.45)
buckle_m = pbr('golfer_buckle', color=(0.75, 0.75, 0.74), rough_val=0.25, metallic=1.0)
belt.data.materials.clear(); belt.data.materials.append(belt_m); belt.data.materials.append(buckle_m)
# buckle faces = the part that came from the cube (front-most, small) -> material 1
bx = min((belt.matrix_world @ v.co).x for v in belt.data.vertices)
for p in belt.data.polygons:
    c = belt.matrix_world @ p.center
    p.material_index = 1 if c.x < bx + 0.012 and abs(c.y) < 0.03 else 0
    p.use_smooth = True

for o, n in ((body, 'golfer_body'), (polo, 'golfer_polo'), (trou, 'golfer_trousers'), (shoes, 'golfer_shoes'),
             (glove, 'golfer_glove'), (hair, 'golfer_hair'), (eyes, 'golfer_eyes'), (brows, 'golfer_brows'), (lashes, 'golfer_lashes')):
    o.name = n; o.data.name = n
for m in bpy.data.materials:
    if m.name in ('golfer_skin', 'golfer_eyes', 'golfer_shoes', 'golfer_belt', 'golfer_buckle', 'golfer_glove'): m.use_backface_culling = True
arm.name = 'golfer'; arm.data.name = 'golfer_skeleton'
bpy.ops.wm.save_as_mainfile(filepath=HERE + '/golfer_rig.blend')
tot = 0
for o in bpy.data.objects:
    if o.type == 'MESH':
        t = sum(len(p.vertices) - 2 for p in o.data.polygons); tot += t
        print('TRIS', o.name, t)
print('TRIS total', tot, 'bones', len(arm.data.bones))
