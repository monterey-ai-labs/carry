# golfer.glb

File: `public/assets/glb/golfer.glb` (6.4 MB, textures embedded, glTF 2.0, Y-up, metres, 30 fps).
Rebuild (headless): `cd assets-src/golfer; export BLENDER_USER_RESOURCES=$PWD/bl_user`, then
`blender -b --python golfer_build_human.py`, `golfer_prep.py`, `golfer_anim.py`, `golfer_export.py`,
then `python3 golfer_glbinfo.py --patch` (sets hair to alpha MASK and brows/lashes to BLEND, then prints a summary).

## Character
- Male tour pro, 1.83 m without shoes (cap top 1.85 m with shoes). Navy polo, stone trousers, black belt with buckle,
  white golf shoes, white cap, white glove on the LEFT hand.
- 33,866 triangles in 11 skinned meshes, all sharing one skin. 54 joints, all named in Mixamo style with no prefix:
  `Root > Hips > Spine/Spine1/Spine2/Neck/Head`, `Left|RightShoulder/Arm/ForeArm/Hand`, the fingers
  (`...HandIndex1-3`, Middle, Ring, Pinky, Thumb), `Left|RightUpLeg/Leg/Foot/ToeBase`, and `club_grip`.
- Root sits on the ground between the feet. The golfer faces -X; the target line is +Z.
  Shots go toward +Z, and the ball lies in front of him at negative x.

## Attaching a club
`club_grip` is a child of `RightHand`, at the grip point. Each club animates in its local frame:
- -Y is the shaft direction, from the hands to the clubhead. Put the club mesh's origin 13 cm below the butt end,
  so the clubhead or hosel lies at local y = -(club length - 0.13).
- +Z is the club face normal (it points down the target line at address and at impact). +X points toward the toe.
- The swings were solved for these club lengths: driver 1.15 m, irons 0.95 m, chip wedge 0.90 m, putter 0.88 m.
  A different length shifts the clubhead along -Y. For example, a 0.90 m 9-iron used with `swing_iron` comes in
  5 cm short of the ball: move the ball 5 cm toward the golfer, or scale the club.
- The re-imported GLB was checked: at each impact frame, club_grip plus (L - 0.13) along -Y lands on the solved
  clubhead within 1 mm.

## Animations (30 fps; all loop cleanly where marked)
| name | frames | duration | impact | club |
|---|---|---|---|---|
| `idle` | 0-90 | 3.0 s | - | iron held in right hand, loop |
| `address` | 0-60 | 2.0 s | - | driver, loop: breathing + waggle; frame 0 = `swing` frame 0 |
| `address_iron` | 0-60 | 2.0 s | - | iron, loop; frame 0 = `swing_iron` frame 0 |
| `swing` | 0-57 | 1.90 s | frame 35 = **1.167 s** | driver / woods |
| `swing_iron` | 0-57 | 1.90 s | frame 35 = **1.167 s** | irons / hybrids / full wedges |
| `chip` | 0-48 | 1.60 s | frame 29 = **0.967 s** | wedge (half swing) |
| `putt` | 0-60 | 2.0 s | frame 42 = **1.400 s** | putter |
| `celebrate` | 0-60 | 2.0 s | - | left-hand fist pump, club in right hand |

Swing key frames: takeaway starts at 3, shaft parallel at 10, top at 27, impact at 35, finish at 50, hold to 57.
Crossfade `address*` into `swing*` at frame 0; they share the same pose.

## Ball position relative to the golfer root (three.js coordinates, metres)
At impact the face centre meets the ball. Face centre = hosel plus a toe offset (driver 5 cm, irons/wedge/putter 3 cm).
| shot | ball (x, y, z) | clubhead (hosel) at impact |
|---|---|---|
| driver (`swing`, teed) | (-1.131, 0.045, 0.162) | (-1.081, 0.012, 0.140) |
| iron (`swing_iron`) | (-0.646, 0.021, 0.061) | (-0.616, 0.000, 0.040) |
| chip (`chip`) | (-0.659, 0.021, 0.014) | (-0.629, 0.000, -0.008) |
| putt (`putt`) | (-0.585, 0.021, 0.061) | (-0.555, 0.000, 0.040) |
The driver ball sits forward in the stance (+z, toward the target), irons in the middle, and the chip in the
middle-back. To place the golfer, put his root so that the ball is at this offset and rotate it about Y so that
+Z points down the target line. Ball radius is 0.0214 m. The driver's y value assumes a ball teed about 2.5 cm up.
The exact numbers per frame are in `golfer_anim_meta.json`.

## Credits / licences
- Base body, skin (young caucasian male), eyes, eyebrow001, eyelashes01, hair short02 and shoes05: MakeHuman / MPFB2
  system assets, CC0 (makehuman.org / static.makehuman.org asset packs).
- Polo: "namuhekam male polo shirt", CC0 (MakeHuman community asset pack shirts01).
- Glove: "toigo gloves short", CC0 (MakeHuman community gloves01).
- Trousers: "elvs male trouser" by **Elvaerwyn**, **CC-BY 4.0**. Attribution is required; please credit it in the
  game credits.
- Rig: MPFB2 Mixamo-style skeleton (GPL tool; its output assets are CC0). The cap, belt and buckle were modelled in
  code (golfer_prep.py). All animation was solved procedurally (golfer_motion.py / golfer_anim.py). No mocap was used.

## Files
- `golfer_build_human.py`: MPFB2 human. `golfer_prep.py`: clothes fit, cap, belt, textures, materials.
- `golfer_rigmath.py`, `golfer_motion.py`, `golfer_anim.py`: pose solver and actions.
- `golfer_export.py`: GLB export. `golfer_glbinfo.py`: GLB summary and material patch.
  `golfer_sheet.py`, `golfer_renderlib.py`: Eevee contact sheets, written to `golfer_sheets/`.
