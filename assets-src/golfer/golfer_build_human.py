# Stage 1: build the MPFB2 human (CC0 MakeHuman assets), rig it (mixamo skeleton), dress it, save golfer_base.blend
# run: BLENDER_USER_RESOURCES=$PWD/bl_user blender -b --python golfer_build_human.py
import bpy, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
import addon_utils
try:
    from bl_ext.user_default.mpfb.services.humanservice import HumanService
except Exception as e:
    print("MPFB import failed", e); raise

human_info = {
    "phenotype": {
        "gender": 1.0, "age": 0.5, "muscle": 0.62, "weight": 0.52, "proportions": 0.75, "height": 0.62,
        "cupsize": 0.5, "firmness": 0.5,
        "race": {"asian": 0.0, "caucasian": 1.0, "african": 0.0},
    },
    "rig": "mixamo",
    "eyes": "high-poly.mhclo",
    "eyebrows": "eyebrow001.mhclo",
    "eyelashes": "eyelashes01.mhclo",
    "teeth": "",
    "tongue": "",
    "hair": "short02.mhclo",
    "proxy": "",
    "targets": [{"target": "measure-upperarm-length-incr", "value": 0.4}, {"target": "measure-lowerarm-length-incr", "value": 0.3}],
    "clothes": [
        "namuhekam_male_polo_shirt.mhclo",
        "elvs_male_trouser.mhclo",
        "shoes05.mhclo",
        "toigo_gloves_short.mhclo",
    ],
    "skin_mhmat": "young_caucasian_male/young_caucasian_male.mhmat",
    "skin_material_type": "MAKESKIN",
    "eyes_material_type": "MAKESKIN",
    "skin_material_settings": {},
    "eyes_material_settings": {},
    "expressions": [],
    "name": "golfer",
}
settings = HumanService.get_default_deserialization_settings()
settings["subdiv_levels"] = 0
settings["material_instances"] = "NEVER"

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)

basemesh = HumanService.deserialize_from_dict(human_info, settings)
print("BASEMESH", basemesh.name)
for o in bpy.data.objects:
    print("OBJ", o.name, o.type, o.parent.name if o.parent else None,
          len(o.data.polygons) if o.type == 'MESH' else '', [m.type + ':' + m.name for m in getattr(o, 'modifiers', [])])
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "golfer_base.blend"))
