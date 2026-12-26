# Stage 4: export golfer.glb (skinned mesh + all actions) from golfer_anim.blend
import bpy, os
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.expanduser('~/carry-golf/public/assets/glb/golfer.glb')
bpy.ops.wm.open_mainfile(filepath=HERE + '/golfer_anim.blend')
arm = bpy.data.objects['golfer']
if arm.animation_data: arm.animation_data.action = None
for pb in arm.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
bpy.ops.object.select_all(action='DESELECT')
objs = [arm] + [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == arm]
for o in objs: o.select_set(True)
bpy.context.view_layer.objects.active = arm
print('EXPORT objects', [o.name for o in objs])
print('ACTIONS', [a.name for a in bpy.data.actions])
bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', use_selection=True, export_yup=True,
    export_apply=False, export_texcoords=True, export_normals=True, export_tangents=False,
    export_materials='EXPORT', export_image_format='AUTO', export_jpeg_quality=88,
    export_skins=True, export_all_influences=False, export_def_bones=False,
    export_animations=True, export_animation_mode='ACTIONS', export_frame_range=False,
    export_force_sampling=True, export_frame_step=1, export_anim_single_armature=True,
    export_optimize_animation_size=True, export_optimize_animation_keep_anim_armature=True,
    export_reset_pose_bones=True, export_morph=False, export_cameras=False, export_lights=False,
    export_extras=False)
print('WROTE', OUT, os.path.getsize(OUT))
