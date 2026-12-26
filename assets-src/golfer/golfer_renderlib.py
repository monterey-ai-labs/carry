# render helpers for golfer contact sheets (Eevee, headless)
import bpy, os, math
from mathutils import Vector
HOME = os.path.expanduser('~')
HDRI = HOME + '/carry-golf/public/assets/hdri/kloofendal_48d_partly_cloudy_puresky_4k.hdr'

def setup(res=512):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in [e.identifier for e in bpy.types.RenderSettings.bl_rna.properties['engine'].enum_items] else 'BLENDER_EEVEE_NEXT'
    sc.render.resolution_x = res; sc.render.resolution_y = res
    sc.render.film_transparent = False
    sc.render.image_settings.file_format = 'PNG'
    w = bpy.data.worlds.new('golfer_world') if not sc.world else sc.world
    sc.world = w; w.use_nodes = True; nt = w.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputWorld'); bg = nt.nodes.new('ShaderNodeBackground')
    if os.path.exists(HDRI):
        env = nt.nodes.new('ShaderNodeTexEnvironment'); env.image = bpy.data.images.load(HDRI, check_existing=True)
        nt.links.new(env.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = 1.0
    nt.links.new(bg.outputs[0], out.inputs[0])
    if 'golfer_sun' not in bpy.data.objects:
        l = bpy.data.lights.new('golfer_sun', 'SUN'); l.energy = 3.0
        lo = bpy.data.objects.new('golfer_sun', l); sc.collection.objects.link(lo)
        lo.rotation_euler = (math.radians(50), 0, math.radians(30))
    if 'golfer_ground' not in bpy.data.objects:
        bpy.ops.mesh.primitive_plane_add(size=8)
        g = bpy.context.object; g.name = 'golfer_ground'
        m = bpy.data.materials.new('golfer_groundmat'); m.use_nodes = True
        m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.12, 0.25, 0.08, 1)
        g.data.materials.append(m)
        # ball marker at origin
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.0214, location=(0, 0, 0.0214))
        b = bpy.context.object; b.name = 'golfer_ballmarker'
    if 'golfer_cam' not in bpy.data.objects:
        c = bpy.data.cameras.new('golfer_cam'); c.lens = 50
        co = bpy.data.objects.new('golfer_cam', c); sc.collection.objects.link(co); sc.camera = co

def look(cam, pos, target):
    cam.location = Vector(pos)
    d = Vector(target) - Vector(pos)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()

def render(path, pos, target, lens=50):
    cam = bpy.data.objects['golfer_cam']; cam.data.lens = lens
    look(cam, pos, target)
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)

def sheet(paths, out, cols, labels=None):
    # stitch with Blender images (no PIL inside blender python)
    import numpy as np
    ims = []
    for p in paths:
        im = bpy.data.images.load(p); w, h = im.size
        a = np.array(im.pixels[:], dtype=np.float32).reshape(h, w, 4); ims.append(a); bpy.data.images.remove(im)
    h, w = ims[0].shape[:2]; rows = (len(ims) + cols - 1) // cols
    S = np.ones((rows * h, cols * w, 4), dtype=np.float32)
    for i, a in enumerate(ims):
        r = rows - 1 - i // cols; c = i % cols
        S[r * h:(r + 1) * h, c * w:(c + 1) * w] = a
    img = bpy.data.images.new('golfer_sheet', cols * w, rows * h)
    img.pixels = S.ravel(); img.filepath_raw = out; img.file_format = 'PNG'; img.save()
    bpy.data.images.remove(img)
