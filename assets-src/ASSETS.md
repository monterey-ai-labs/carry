# Carry Golf: 3D assets (Pebble Beach set)

All files are in `public/assets/glb/`. Each is a single self-contained binary glTF with embedded JPEG/PNG textures (1024 px or less, 2048 px for rock lod0).
Units are metres, +Y is up, and transforms are applied. Source scripts are in `assets-src/` (Blender 5.3 headless). Previews are in `assets-src/previews/`.

Sizes below are W (x) x H (y) x D (z) in metres, read from the GLB accessor bounds.

## 1. Coast rocks

Pipeline (`rocks.py`, `bakelib.py`): weld the photoscan (it is split into tiles at UV seams), collapse-decimate, unwrap fresh UVs, then bake diffuse, tangent-space normal (OpenGL +Y) and ARM (R = AO, G = roughness, B = metal) from the full-resolution Poly Haven mesh in Cycles.
I re-unwrapped instead of keeping the scan UVs: decimating with the original UVs made triangles cross UV islands, which showed up as blue-grey smears, and the unwelded scan tiles opened cracks. The baked normal map carries the lost geometric detail, so close views still read as rough rock.
lod0 has 2048 px maps; lod1 has 1024 px maps. Tangents are exported. Materials are opaque and single-sided. The origin is at the base centre of the scan.
- `rock_coast_rocks_01`: Flat tidal rock shelf scan (60 x 43 m, 3 m relief). One continuous scan, not separate rocks, so not split.
- `rock_coast_rocks_02`: Tidal shelf with a stepped boulder edge (46 x 49 m). One continuous scan.
- `rock_coast_rocks_05`: Boulder pile on a rock/sand patch (4 x 3.7 m). Best single "rock" for close views.
- `rock_coast_land_rocks_03`: Gravel patch with about 10 embedded boulders (9 x 5.6 m). The boulders are fused into the ground scan, so not split.

| file | tris | size (m) | MB |
|---|---:|---|---:|
| rock_coast_rocks_01_lod0.glb | 20000 | 59.496x3.283x42.517 | 4.35 |
| rock_coast_rocks_01_lod1.glb | 2999 | 59.471x3.325x42.599 | 0.72 |
| rock_coast_rocks_02_lod0.glb | 19999 | 45.975x3.227x49.468 | 4.65 |
| rock_coast_rocks_02_lod1.glb | 3000 | 45.829x3.092x49.465 | 0.93 |
| rock_coast_rocks_05_lod0.glb | 16000 | 4.038x1.325x3.749 | 4.84 |
| rock_coast_rocks_05_lod1.glb | 2499 | 4.03x1.347x3.759 | 1.41 |
| rock_coast_land_rocks_03_lod0.glb | 18000 | 8.98x1.537x5.631 | 4.77 |
| rock_coast_land_rocks_03_lod1.glb | 3000 | 8.983x1.493x5.623 | 1.29 |

## 2. Monterey cypress

Procedural (`cypress.py`, `treelib.py`). The trees have thick, gnarled multi-stem trunks (2-4 stems) with flared, fluted bases, plus sinuous limbs running out to flat, layered foliage pads.
The crowns are flat-topped and windswept: the windward side (-X) is sheared lower and shorter, and the crown leans and reaches downwind (+X). Rotate each instance so +X points away from the ocean.
- a: 13.5 m tall, 3 stems. b: 10 m, 2 stems, strong lean. c: 17 m, 4 stems, widest.
- The origin is at the trunk base on the ground. The trunk runs about 0.5 m below y = 0 so it can sit on slopes.
- Foliage is about 14k alpha-tested cards (`alphaMode MASK`, cutoff 0.4, double-sided). They carry custom normals bent outward from each foliage clump (soft, volumetric lighting) and a `COLOR_0` vertex AO (darker under and inside pads). GLTFLoader multiplies `COLOR_0` into the base colour automatically.
- The leaf texture is a procedural cypress scale-leaf spray cluster (`gen_cypress_tex.py`), 1024 px RGBA plus a normal map. The bark is `pine_bark` graded to grey-brown and stretched vertically for a fibrous look.
- lod1 is the trunk, main limbs and 5 large cards per clump, with 512 px foliage and 256 px bark textures.

| file | tris | size (m) | MB |
|---|---:|---|---:|
| cypress_a.glb | 38224 | 19.721x14.07x19.548 | 6.06 |
| cypress_a_lod1.glb | 2342 | 19.629x14.54x19.774 | 0.79 |
| cypress_b.glb | 35492 | 16.753x10.549x14.252 | 5.99 |
| cypress_b_lod1.glb | 1728 | 16.351x10.963x14.322 | 0.76 |
| cypress_c.glb | 39082 | 23.724x17.507x19.061 | 6.03 |
| cypress_c_lod1.glb | 2418 | 23.199x18.789x19.637 | 0.78 |

## 3. Monterey pine

Procedural (`pine.py`). The trunk is straight to slightly leaning, with whorled ascending branches, sub-branches and an open, irregular crown. a is 23 m with a rounded crown; b is 21 m, wider and flatter, with 3 leaders.
The needle cards use a procedural foxtail texture (`gen_pine_tex.py`): twigs with long needles and starburst terminal tufts. Each card's +V axis points along the shoot. Custom crown normals and vertex AO work as on the cypress. The bark is `pine_bark` (darkened).
Note: thin needles blur into solid tuft silhouettes in the lower mip levels. Set `material.alphaToCoverage = true` (with MSAA) on the foliage materials in three.js for the best look.

| file | tris | size (m) | MB |
|---|---:|---|---:|
| pine_a.glb | 33980 | 13.177x23.461x14.626 | 5.77 |
| pine_a_lod1.glb | 1886 | 13.925x23.154x14.587 | 0.86 |
| pine_b.glb | 34638 | 19.435x21.499x19.1 | 5.80 |
| pine_b_lod1.glb | 2026 | 19.832x21.571x19.543 | 0.87 |

## 4. Golf props

- **flagstick**: 2.1336 m (7 ft) white fibreglass pin, 12.7 mm diameter, with a chrome ferrule. The origin is at the pin's bottom tip, so place it at the cup bottom (y = -0.127 relative to the cup) or at ground level. The flag is a separate node named `flag`: 0.50 x 0.35 m, 26 x 18 grid, yellow woven-nylon texture with hems, double-sided. Its node origin is at the pole near the top.
  Animation weight: the custom vertex attribute `_WEIGHT` (three.js `geometry.attributes._weight`) runs from 0 at the pole edge to 1 at the fly edge. `uv.x` carries the same value.
- **cup**: 108 mm hole. The top 25.4 mm is the soil wall (excavated soil texture). Below it is a 101.6 mm deep white liner with a bottom lip and a dark ferrule socket. The origin is at the green surface (y = 0), and the geometry extends down to -0.147. The green mesh needs its own 108 mm hole.
- **tee_marker**: an oversize dimpled ball (100 mm) on a black collar, with a 7 cm ground spike below y = 0. The resin material is near-white, so tint it with `material.color`.
- **golf_ball**: 42.67 mm. It is a cube-sphere (3k tris) with a baked 1024 px dimple normal map (362 geodesic dimples) and baked dimple AO. The urethane uses clearcoat (`KHR_materials_clearcoat`). The origin is at the ball **centre** (physics friendly).
- **golf_tee**: 54 mm wooden tee, lathed, light birch.
- **rake**: bunker rake lying flat (black plastic head 55 cm with 20 teeth, white 1.55 m handle, black grip).
- **bench**: 1.8 m teak-slat bench with cast-iron frames.
- **golf_bag**: navy stand bag leaning on its deployed stand legs. It has a cuff, dividers, pockets with zips, dual straps, knit headcovers with pom-poms on the woods and a hybrid, chrome irons, and a putter cover.
- **ball_washer**: green paddle-type washer on a post (the post runs 0.3 m below ground), with a towel on a hook.

| file | tris | size (m) | MB |
|---|---:|---|---:|
| flagstick.glb | 1160 | 0.517x2.134x0.021 | 0.86 |
| cup.glb | 840 | 0.11x0.147x0.11 | 2.68 |
| tee_marker.glb | 2016 | 0.1x0.196x0.1 | 0.92 |
| golf_ball.glb | 3072 | 0.043x0.043x0.043 | 1.39 |
| golf_tee.glb | 360 | 0.011x0.054x0.011 | 0.20 |
| rake.glb | 1092 | 1.681x0.066x0.55 | 0.04 |
| bench.glb | 1616 | 1.81x0.959x0.742 | 0.79 |
| golf_bag.glb | 10404 | 0.427x1.252x0.884 | 0.66 |
| ball_washer.glb | 1252 | 0.242x1.504x0.24 | 0.18 |

## 5. Ground cover

Made from the Poly Haven models (`groundcover.py`). Poly Haven's glTF downloads ship the diffuse as JPEG with **no alpha**, so I downloaded the separate 2k alpha masks (`assets-src/alpha/`) and packed them into 1024 px RGBA PNGs. Materials are `MASK` 0.5 and double-sided.
- iceplant_clump: 8 crystalline-iceplant rosettes arranged into a ~1 m mat, decimated 16.4k to 3.2k.
- grass_clump_a: large tussock plus 2 seed stalks, decimated 7k to 3.5k.
- shrub_a: 4 plants from shrub_01 (that file is a row of 8 seedlings), clustered and scaled up, 56k to 8k.
- shrub_b: shrub_02_b, a twiggy 1.5 m shrub (5.2k, no decimation).
- shrub_c: the 4 small plants from shrub_04 clustered and scaled 3.2-4x into a 0.85 m leafy bush, 27k to 8k.
- fern: fern_02 b + a, 3.2k.

| file | tris | size (m) | MB |
|---|---:|---|---:|
| iceplant_clump.glb | 3199 | 0.951x0.182x1.265 | 2.33 |
| grass_clump_a.glb | 3500 | 0.317x0.355x0.327 | 2.35 |
| shrub_a.glb | 8000 | 0.648x0.558x0.778 | 1.90 |
| shrub_b.glb | 5242 | 1.11x1.506x1.28 | 1.32 |
| shrub_c.glb | 7998 | 0.939x0.855x0.808 | 1.47 |
| fern.glb | 3168 | 1.193x0.428x1.023 | 1.18 |

## 6. Houses

Parametric (`house.py`), with white stucco (Poly Haven `white_stucco`, warm tint) and red clay barrel-tile roofs (`clay_roof_tiles_02`).
Windows are cut into the walls by boolean (22 cm deep), with dark frames, casement mullions, reflective dark glass and stone sills. The origin is at the base centre. All parts are joined into one mesh per house with 9 materials.
- house_a: 15 x 9 m two-storey block with a hipped roof, a single-storey 3-arch loggia across the front, arched ground-floor windows and an arched door, and a chimney.
- house_b: L-plan. A 10 x 12 m two-storey gabled block plus a 5 x 7 m single-storey hipped wing, an iron-railed balcony on corbels in front of French doors, wooden shutters and a chimney.

| file | tris | size (m) | MB |
|---|---:|---|---:|
| house_a.glb | 6114 | 16.356x10.889x13.206 | 3.51 |
| house_b.glb | 5494 | 16.128x10.539x13.65 | 3.50 |

## Known limits
- The coast-rock sources are photoscanned patches (shelves and gravel with fused boulders), not loose rocks, so none was split into rock_a/b. For free-standing boulders, use rock_coast_rocks_05 or crop the boulders out of coast_land_rocks_03.
- The crystalline iceplant is a rosette species, not the finger-leaved Carpobrotus "ice plant" that carpets the Pebble Beach bluffs. It was the only iceplant source available.
- Previews are Eevee renders with the kloofendal partly-cloudy HDRI and a sun. Previews of procedural assets are rendered from the Blender scene with the same data that was exported.
