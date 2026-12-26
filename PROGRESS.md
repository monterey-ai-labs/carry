# Carry: progress log

Original golf game for macOS. Its first course is Pebble Beach, built from public data: USGS lidar (bare earth plus a 2018 point cloud), NAIP aerial photos and OSM.
Run the dev server with `npx vite` from ~/carry-golf (http://127.0.0.1:5199). Headless screenshots: `node tools/shot.mjs "hole=1&view=tee" out.png 1600 900 3000`.

## Dec 11 23:12 → Dec 12
- **Data and course.** Built the course from lidar, aerial photos and OSM (tools/build_course.py), with all 18 holes and tees matched to the scorecard.
- **Physics.** Ball flight fitted to TrackMan tour averages, Penner bounce, roll based on stimp, cup capture, D-plane launch.
- **Terrain renderer.** CDLOD terrain, HDRI sky with shadows, scanned PBR detail textures, mowing stripes.
- **3D buildings.** 1342 buildings built from OSM outlines (tools/build_city.py): hip roofs, roof colour from the aerial photo, heights from the lidar surface model.
- **Lidar data.** Surface model done (data/dsm/): 23.5k real tree tops with heights and crown radii.
- **Trees.** Blender-built Monterey cypress and pine (public/assets/glb) placed at the real tree positions (tools/build_trees.py). Three detail levels: full mesh, lod1, baked impostor. Ball-vs-tree collisions work.
- **GPU grass.** Rough and first-cut blades, plus short fairway, fringe and green blades near the camera.
- **Post-processing.** HDR with MSAA, subtle bloom, split-tone grade and vignette (src/post.js).
- **In progress (background agents).** Photoreal ocean (src/water.js); an animated golfer GLB.

## Dec 12, 00:05 to 00:40
- **Shoreline rocks.** 5k scanned boulders and tidal shelves (tools/build_rocks.py, src/rocks.js).
- **Menu.** Title menu over a flyover; Play, Holes and Settings tabs (tees, player, sky, wind, tracer). Esc toggles it.
- **AI caddie.** Searches the real physics across clubs (autoShot); used by tools/autoplay.mjs.
- **Full 18-hole autoplay.** 74 strokes (par 72), 0 errors.
- **Gameplay.** Mulligan (M). Sloped lies change launch angle and direction. Green-read grid while putting. Dimpled ball, tee peg, tee markers.
- **Trees.** Canopy collision is porous per metre travelled; the old dense test sent the hole 4 drive 30 yd into OB 3 times.
- **Turf.** Specular cut on all vegetated ground, which removed grey sky-reflection streaks on the rough.
- **Furniture (tools/build_props.py).** Rakes in 129 bunkers, a bench and ball washer at each tee, flags on every green.
- **Buildings.** UVs measured from each building's own ground. Three wall styles (stucco, lap siding, cedar shingle). Cased windows with mullions and room interiors, doors, base course, grime and warm ground-bounce light.
- **Golfer (src/golfer.js).** Skinned GLB with procedural clubs on club_grip. Address loop, then the swing; the ball launches on the impact frame. Kinds: driver, iron, chip and putt.
- **Ocean (agent).** Within the 2.5 ms budget; surf on the rocks, kelp, a Carmel beach surf zone. The white column bug is fixed.
- **Electron app.** Builds with tools/build_app.sh and runs a hidden self-test.

## Dec 12, 00:40 to 01:00
- **Canopy-floor fix.** Removed the teal patches on the rough: where an area is classed as trees but no 3D tree is drawn, the dark aerial canopy colour now becomes rough.
- **Cliffs.** Triplanar rock with strata. Boulders only on gentle slopes, none hanging on cliff faces.
- **Ground cover (src/ground.js, tools/build_ground.py).** 24k instanced iceplant, grass tussocks, coastal shrubs and ferns.
- **Graphics setting.** Ultra, High and Balanced (pixel ratio 2, 1.5 or 1).
- **Broadcast camera.** The landing camera searches candidate spots until it is clear of every tree crown (vegetation.inCrown); it used to sit inside a pine. The tracer stops at the first landing, and the ball glow is smaller and white.
- **Hole preview flyover.** On each new hole the camera flies tee to green along the hole line, eased and descending; Space skips it. ?hole=N skips it (add &preview to see it).
- **Buildings.** Heights ignore lidar cells classed as vegetation and are capped by footprint, so tree crowns no longer make 15 m towers. Roofs desaturated so they stop reading salmon.
- **Far terrain (tools/build_far.py, src/far.js).** USGS 3DEP and USGS imagery over a 24 km box: the Carmel hills, Point Lobos and Del Monte Forest on the horizon. Same earth curvature as the ocean. Sea cells, surf and no-data specks dropped by keeping only the mainland, plus marine haze.
- **Audio.** Surf volume follows the distance to the nearest sea.
- **Checks.** Full 18 autoplay scored 74 with 0 errors. App rebuilt; self-test ready with 0 errors.

## Dec 12, 01:00 to 01:15
- **Local stroke play for 1-4 golfers.** Pick golfers and edit names on the Play tab. Each golfer gets their own shirt colour, and the polo keeps its fabric shading under a hue swap.
  - Turn order follows the rules of golf: tee off in honour order, then whoever is farthest from the hole plays next. Other golfers' balls show as markers.
  - A banner names the player whose turn it is, and their name sits under the hole card.
  - Max score is double par (pick up).
  - The scorecard has a row per golfer and a to-par summary. The round ends with "X wins" or "All square".
- **Rounds tab.** Every finished round is saved in localStorage with each hole's score. The tab shows the best 18 and the 12 most recent rounds.
- **Foliage grade.** Strongly green pixels drift toward olive and lose a little chroma, like film; turf looks less like a video game.
- **Credits** on the Settings page, including the CC-BY trousers.
- **Checks.** tools/mptest.mjs plays the real menu flow: 3 golfers on holes 7-8 and 2 golfers on 17-18, correct turn order, round saved, 0 errors. The single-player autoplay of holes 4-5 also had 0 errors.

## Dec 12, 01:15 to 01:35
- **Bunkers.** Sand darkens under the turf lip, using a wider 1.3 m sample of the bunker mask. Fine rake furrows within about 45 m, and a darker ring of turf on the lip.
- **Hole 18 tee.** OSM tee points that sit on the tee outline (hole 18 was on the seawall) move to the nearest spot at least 3.5 m inside it (Game.safeTee).
- **Iceplant.** The scan's yellow flowers read as flat yellow slabs at range. Now matte, dull green succulent mats.
- **Performance (tools/perf.mjs measures frame times at Retina scale on the real GPU, an M5 Pro).** Before: High 17 fps, Balanced 19.
  - Cause 1: the offscreen HDR target stalled the GPU, costing about 18 ms a frame whatever the format or MSAA. High and Balanced now render straight to the canvas. The colour grade runs inside every material's tone-mapping step (CustomToneMapping), and the vignette is a CSS overlay; the image matches the old path within one RGB level.
  - Ultra keeps the full composer: MSAA HDR, bloom and the grade pass.
  - Cause 2: the terrain shader ran every surface's texture work on every pixel. Rock triplanar (6 detail lookups), sand, beach, forest floor and detail normals now run only where that surface has weight.
  - After: High 29 fps on hole 18 and 39 on hole 7; Balanced 37. Shadows still cost about 10 ms.

- **Gulls (src/birds.js).** 20 procedural western gulls glide in banked loops over the water beside the seaside holes, with short bursts of wingbeats. They drift toward water near the camera, so they follow the play. ?nobirds turns them off.
- **Narrow windows.** The help bar shrinks below 1350 px and hides below 1050 px. Quality switches at runtime between the composer and the direct path without errors.
- **Checks.** Full 18 autoplay scored 69 with 0 errors after the performance changes.

## Dec 12, 01:35 to 01:55
- **Marine layer.** A new weather option: Monterey's summer fog, with an overcast sky, soft light, dense fog and a blurred sky, and the far shore hidden.
- **Round stats.** The game tracks fairway hit (par 4 and 5 tee shots), green in regulation and putts for each golfer and hole. The solo scorecard shows Putts, Fairway and GIR rows, and the Rounds tab shows FIR, GIR and putts for each saved round. Checked with 1 golfer on holes 1-3 and 2 golfers on holes 9-10: 0 errors.

## Dec 12, 01:55 to 02:10
- **Smooth surface edges.** Near the camera, the 0.5 m surface masks are sampled with a B-spline bicubic (4 bilinear taps, within 140 m). This removed the saw-tooth diamond pattern along bunker and green edges.
- **Bunker shape v2 (tools/bunker_lips.py, used by build_course.py).** The bowl is 0.8 m deep, with a steeper face reached in about 2 m, and a raised grass lip ring up to about 0.2 m. The lip fades out near greens, tees and water. Patched into the existing height.bin; the original is backed up as data/backup/height.prelip.bin. The bunkers now read as real bowls with shaded faces.

## Dec 12, 02:10 to 02:30
- **No bare rock on inland slopes.** Steep-slope rock now appears only within about 30-60 m of the sea (distance from water.png). Inland hills and ravines stay vegetated. Dry reddish scrub in the aerial photo is pulled toward olive instead of being saturated into maroon.
- **Shoreline sound.** The surf hum is replaced with individual breaking waves at random intervals and stereo positions (swell, crash, wash fizzing up the beach, drain through pebbles) over a low rumble. A wind bed follows the course wind speed, and nearby gulls give western-gull 'kee-ow' calls.
- **Gulls are cheaper.** Each bird is one merged vertex-coloured body plus two wings (3 draw calls instead of 7, with a shared material).
- **No trees in the sea.** 85 LiDAR canopy points that leaked onto water, beach or wave-washed rock are dropped at load.
- **Checks.** Full 18 after the bunker reshape: 64, 0 errors; four bunker shots all came out onto the green. Hole 18 High runs at 36.9 ms and hole 7 at 25.5 ms.

## Dec 12, 01:55 to 02:15
- **Turf blades fixed (the biggest close-up flaw).** Short mown blades on tees, fairways and greens were near-vertical cards. They caught far less light than the ground, so every tee showed black shark fins in close-ups and dark specks in the normal view. Short-turf blades now shade with a normal close to the ground's, matched to the terrain palette and matte (roughness 0.9, env 0.75). Back faces mirror only the across-blade part of the normal.
- **Real club heads.** The driver is a 460 cc head with a flat face plate, a gloss clearcoat crown with an alignment dot, a silver sole and a hosel. The irons are an extruded forged-blade profile with a rounded toe, a muscle back, 7 face grooves and a hosel. Both pivot at the shaft tip by the measured lie angle (rig frame at address: +z = target, +y = shaft, -x = toe; 0.77 rad driver, 0.59 rad iron), so the sole sits flat on the turf. The toe points away from the golfer, and the face rests about 6 mm behind the ball (measured in the head frame at steady address). The driver and iron shafts are 5.5 cm and 3 cm shorter, so the heads no longer sink into the ground.
- **Woods teed high.** With a driver or fairway wood on the tee, the ball and peg sit 2.2 cm higher, so half the ball shows above the crown. This is visual only.
- Checks: holes 1-2 autoplay, 0 errors.

## Dec 12, 02:15 to 02:25
- **Tree colours.** The loader was brightening bark ×1.9/1.75/1.55, giving pinkish-tan trunks, and foliage ×1.15, giving saturated leaf green. Bark is now grey-brown (×1.15/1.08/1.04). Foliage is a darker olive (×0.8/0.86/0.76) with 28% desaturation in the shader. The impostors pick this up at bake time.

## Dec 12, 02:25 to 02:45
- **Driver flight refit.** The aero fit matched carry but the driver landed at 46° against TrackMan's PGA Tour average of 38°, and the drive arrived too steep. I refit the 9 aero parameters plus the drag-crisis width, weighting the driver 3x and starting from the current fit. Driver: carry 271 (table 275), apex 33 yd (32), landing 44°. Irons: within 1-3 yd of carry; landing angles 1-5° shallower than the table, the cost of the change. In game conditions (15°C, calm, flat fairway), a full drive carries 273 and rolls about 21 yd. In rough it stops within 2 yd. Slopes in either direction change the roll as they should.
- Checks: full 18 after the club/tree/grass changes 64, 0 errors; holes 1-4 after the refit, 0 errors.

## Dec 12, 02:45 to 03:20
- **Cliff "bunkers" on the 8th.** The autoplay took 13 on hole 8: 8 lob wedges from "bunker" carried 0-2 yd. They were sand cells at sea level (0.5 m) under a 2.3 m vertical wall, where OSM bunker outlines spill over the cliff edge. 69 cells (0.5 m grid) with height < 1.6 m are now beach. The rule is in tools/build_course.py, with a one-off patch in tools/fix_cliff_bunkers.py; backups are data/backup/*.precliff.*. A probe of every bunker cell 6-60 m from every pin finds the planner escaping in all but 3 cells (two are real steep faces on 18). Holes 7-8 now play 3 and 3.
- **Putter.** The blade putter now has a flange, sight line and neck. It has the measured 0.48 rad lie, is centre-shafted, and sits 0.12 rad leaned back, so the sole is flush with the turf (measured bottom 0.000 m) and the ball is on the face centre.
- **Greens up close.** Fine velvet grain and sub-cm speckle out to 45 m; stronger mowing bands.
- **Fairways and tees.** Mottled density at 0.15-1.5 m, drier yellow patches, and divot scars (5% of 0.9 m cells, 16x9 cm, mostly sand-seed filled) out to 70 m. Turf grain streaks run along the mowing direction, kept only while a pixel covers < 3 cm, so they can't alias. Perf on hole 18 High is unchanged (35 ms median).
- **Surf foam.** It was clipping to flat white with stair-stepped edges. Now: albedo 0.47 x light, blue-grey hollows between lit bubble tops, and edges softened to the pixel footprint (fwidth).

## Dec 12, 02:35 to 02:50
- **Natural ground.** Off-course ground (OOB/trees/urban: the aerial photo) showed as bright yellow blotches, because the photo bakes in dry-season sun and glare. It now uses a fixed forest-floor albedo (0.035-0.11 by photo brightness) with 30% of the turf hue (winter green), keeping the photo's pattern. Debug note: painting natC red proved it was this path; brightness scaled with the photo's own value was the bug.
- **Roofs.** Real albedos: asphalt/cedar shingle 0.065-0.17 with staggered tabs and course shadows; clay barrel tile only where the photo is red. Moss/lichen streaks. Cache key bldg-v5.
- **Grass rings follow the subject.** In flight/rest with a raised camera, the blade rings centre on the ball (else on the ground point under the view ray), so the lie the camera looks at gets dense blades. Ring visibility is by camera-to-focus distance.
- **Divots.** Sparser (3.5%) and gone by 45 m, so they don't read as dots from the landing camera.
- Checks: full 18 = 67, 0 errors (before the ground/roof change); holes 16-18 after = 11, 0 errors. App rebuilt, self-test frames 59, 0 errors, installed.

## Dec 12, 02:50 to 03:15
- **Wedge spin-back.** Full wedges spun back 7-9 yd on greens (PW -3.8, SW -7.3, LW -9.1). Tracing a SW: the first impact alone reversed it (fwd 11.7 -> -2.7 m/s). Penner's crater tilt (21 deg) plus 7950 rpm, in the grip regime, so mu and a grip factor barely mattered, and a firmer crater made the 5-iron release 23 yd. New per-surface `back` (green/fringe 0.5, fairway/tee 0.65, first cut 0.7) keeps only that fraction of a reversed tangential exit speed (the ball climbing out of its pitch mark). Forward-releasing impacts are untouched. Now on a flat green: DR +24, 5i +13, 7i +1, 9i -0.4, PW -1.5, SW -4.0, LW -4.9 yd; partial wedges +0.2..+1.1 (tour-like).
- **Carry labels from the physics.** shot.js now measures each club's full-power carry from the sim at load (tour, calm, 16 C, flat), so the HUD "yds carry", the caddie and the flight agree (the table said SW 100, the sim flew 93). Wedge ball speeds were our own numbers (no TrackMan row), raised: GW 97, SW 89, LW 80 mph. Carries: DR 273, 3W 253, 5W 240, HY 226, 4i 206 ... 9i 145, PW 128, GW 116, SW 100, LW 84.
- **Wind check** (10 mph, flat): DR head -10/down +6/cross 17 yd; 7i -15/+8/15; PW -15/+10/14. Physics-driven (log-law profile + drag/lift at relative airspeed), within a few yd of rules of thumb. Left as is.
- **Foliage.** From under a canopy, leaf cards read as grey paper (Fresnel sky reflection on glossy GLB leaf materials). Foliage is now roughness >= 0.88, metalness 0, env 0.6, direct specular x0.3, indirect specular x0.15.

## Dec 12, 03:00 to 03:20 (drops, tees, cloud shadows)
- Penalty drops: `dropNear()` in game.js finds a playable spot within 2.2-20 m of the reference point (not water, hazard,
  rock, beach, bunker, oob or urban; slope < 14 deg and < 24 deg within 1.5 m; no nearer the hole) and places the ball
  at ground + radius. Before, a hole 4 drop sat 2 cm under a steep bank and the next wedge carried 0 yd.
- Tees: course.js drops OSM tee polygons more than 25 m off the routing line. Hole 4's two longest tees sat 39-59 m
  left, behind houses and trees, so every drive hit branches 26-31 yd out and went in the water (52-73 yd carries).
  Hole 4 now plays from the 333 yd tee; full round 66, 0 errors.
- Drifting cloud shadows (src/cloudshadow.js): one world-space fBm field (~100-400 m cumulus, soft edges) moving with
  2.5x the wind, applied to direct light on every standard material through a global ShaderChunk change plus a
  wrapped onBeforeCompile. Strength per sky (Partly cloudy 0.85, Late afternoon 0.6, Sunset 0.35, none for clear or
  overcast). `?noclouds` turns it off. Cost not measurable (hole 18 High 36.3 vs 36.4 ms).
  The shader uses an integer hash (no sin-hash precision risk). Visible only where a cloud is over the view: hole 6 sat
  in a clear gap in the first checks.

## Dec 12, 03:20 to 03:50 (trees, cameras)
- Tree crowns (vegetation.js): foliage normals blend toward the direction from the crown centre (bbox of the model's
  foliage), so a crown is lit as one soft volume; inner and lower foliage get occlusion (indirect x AO, direct x
  mix(1, AO, 0.3)). Bark gets a warm ground-bounce fill: backlit trunks read grey-brown, not purple-black.
- Landing camera (game.js tickCamera): candidates must see the landing spot and the last 1.2 s of the descent over the
  terrain (36-step raymarch, tree crowns every 3rd step); cameras standing on land first, then over water, then a
  high fallback behind the landing spot. Before, hole 7's camera sat 7 m above the sea below the clifftop green and
  showed only the cliff face for the whole descent.
- Putt camera: holds the address spot, pans and zooms (fov 50 * 7 / distance, 16-50) like TV coverage; it used to
  slide forward through the golfer's legs and arms.
- tools/shotseq.mjs <hole> <dir> [ms] [n]: headless frame grabs of the first two shots at real speed for contact sheets.

## Dec 12, 03:50 to 04:20 (rough, grass sheen, perf, cap)
- Rough gets 40-60 m drifts of lusher and drier, straw-tinted colour (terrain.js macR); from the air it no longer
  reads as one flat olive.
- Grass blades: indirect specular x0.25, direct x0.5. Grazing-angle Fresnel off the sky had turned long rough
  silver-grey.
- Perf: far-rock instances are frustum-culled per instance (refreshed on a 5 m move, ~1.8 deg turn or a zoom, planes
  widened 40 m). The far two shadow cascades re-render only when the camera, lens or sun changes (and every 30 frames);
  the near cascade, which holds the golfer, ball and flag, still renders every frame. Hole 18 High ~36 -> ~33 ms.
  JS is 2-4 ms a frame (tools/cpuprof.mjs); the rest is fragment shading.
- Cloud shadows now also cross the ocean: cloudshadow.js exports CLOUD_GLSL (uniforms + noise field), which the ocean
  ShaderMaterial prepends; sunE (body light and glint) is scaled by cloudShadow(vW).
- The cup: the black disc is now a ray-traced 108 mm hole (game.js cupMat): 1 in soil collar, white liner, dark floor
  127 mm down, the flagstick standing on the floor, a holed ball, direct sun only where the rim does not shade, and sky
  light by view factor through the opening. Also removed an old open white cylinder that stuck 2 cm out of the turf
  as a white collar round every hole.
- Distant sea cliffs (e.g. Stillwater Cove seen from 18): green/brown sawtooth triangles along the bluff. The lidar is
  clean (a 1-3 m wide steep band in plan; checked with a slope map of height.bin); the cause is LOD: at 200-250 m the
  terrain is level 4 (4 m vertex spacing), big triangles span the cliff, and fragments coloured from the 1 m maps by
  xz zigzag across the thin rock band. Fixes: (1) a rendered face that is steep near the sea, past 60-120 m, is rock
  (face normal from dFdx/dFdy of the world position); (2) RANGE_K 2.2 -> 2.7 (one more level of detail at range;
  cost within the +-2 ms noise on hole 18 High, 3.2 cost ~4 ms). Not the fix: box-filtering heights per vertex
  (no change) or an 8-32 m blurred slope (the band is too thin).
- Building windows: interior mapping (buildings.js). Each pane traces the view ray into a room the bay's width, the
  storey's height and 3.5 m deep (floor, ceiling, side and back walls, a dark picture/TV panel, curtains in some),
  lit brighter near the window. Panes get parallax depth instead of flat dark fills.
- Ball: now rolls (rotation by distance / radius about the horizontal axis whenever it is on the ground) and carries
  a printed alignment arc (generic, no logo) so the roll reads on putts. Bug found on the way: main.js re-ran
  csm.setupMaterial on the ball's GLB material after props.js had patched it; three's CSM overwrites onBeforeCompile,
  so any ball-material patch was silently dropped. Removed (loadProps' withCSM had already set it up).
- Impact effects (new src/fx.js: one Points cloud of soft sprites, ballistic with drag, stops on the ground):
  bunker shots blast sand forward with a dust cloud; irons and wedges off fairway/first cut/tee throw clippings and
  soil plus a tumbling divot slab that lands and stays for the hole; rough gives clippings only; first landing in a
  bunker kicks a small puff; water landings get a crown of droplets, a ~1 m jet, a ring of foam flecks and faint mist.
  Sprites are lit by a daylight level from the sky (FX.setLight, also called at startup). Tests: tools/fxtest.mjs
  <hole> <surface> <dir> <club> (puts the ball on that surface near the pin and grabs frames after the strike) and
  tools/splashtest.mjs <dir> (debug camera over the sea, fx stepped by hand).
  Full round after: 66, 0 errors.
- Removed the random offshore 'tidal shelf' rocks (rocks.json types 2-3, build_rocks.py step 3; filtered in
  rocks.js). Not from real data; from above (Map view, flyovers) they were grey arrowheads on the water and from low
  angles smooth grey whales. Shoreline boulders (types 0-1) and the real lidar shelves stay.
- Dynamic resolution (main.js tickDynRes): the quality preset is now the pixel-ratio CEILING. Every 3 s, median frame
  > 25 ms steps the ratio down 0.125 (floor 1.0); < 14 ms steps it back up (not within 12 s of a step down). Reason:
  fullscreen on the built-in Retina (dpr 2) at High 1.5x is ~2.3x the pixels of the default window and the frame is
  fragment-bound. Off under automation (navigator.webdriver), with ?pr or ?nodynres; ?dynres forces it on.
  tools/dyntest.mjs (deviceScaleFactor 2, hole 18): 1.5 -> 1.125 in ~10 s, then steady.
- Rough blades: at full resolution the long rough read as black hatching on a lighter ground (blade normals near
  horizontal under a high sun, roots at 0.45x). grass.js: rough normals tilt more to up (0.85 + 1.0*y), roots 0.58x,
  tips 1.7x on y^2. Shadows were ruled out (receiveShadow off: identical). tools/lieshot.mjs <hole> <surface> <dir>
  <club> saves an address frame with the ball on that surface.
- Buildings: per-triangle wall-top attribute (aTop, built at load: the mesh is non-indexed) so walls get a painted
  fascia board at the roof line and the overhang's shade band below it (cache key bldg-v7).
- Shot replay (V at address; any key skips): the last shot on this hole replays through the same broadcast cameras
  from a low down-the-line angle, with its tracer, sounds and impact effects; scoring, ball and stroke count are
  untouched (game.js startReplay/endReplay, state 'replay'; golfer hidden; REPLAY tag in hud.js). Test:
  tools/replaytest.mjs <hole> <dir> (state back to aim, ball restored, stroke count unchanged, skip works).
- Landing camera framing (live and replay): after the cut it no longer tilts up to 28 deg after the ball (several
  seconds of pure sky on high irons). It frames the vertical span from the landing spot to the ball and widens the
  lens to fit (up to 62 deg), so the green stays in shot while the ball drops onto it.
- Landing camera choice now requires a clear line (terrain and every tree crown, checked at every step) to the
  landing spot AND five points of the descent from the cut to the landing; before, one sample let a cypress sit
  across the ball's path on the hole 1 drive (autoplay frame).
- Replay from the scorecard: V on the card after holing out replays the holing shot and returns to the card
  (footer says so). Putt replays use a low, tight TV putting camera (0.7 m up, 2.4 m back, 30 deg lens narrowing as
  the ball rolls away) so ball and cup both read. replaytest.mjs takes SHOTS=n.
- Golfer shoes: the stock texture had three side stripes (a real brand's mark); now plain white leather (no map).
- Menu subtitle no longer wraps ('PENINSULA' alone on a line): 12 px, nowrap.
- 'Late afternoon' sky: its HDRI sun clips to white, so the light read flat and neutral; sky.js presets take a sun tint (late afternoon 1.0/0.84/0.64, sun ratio 3.8).
- Perf, hole 18 at pr=1 (1512x945): 26.2 ms; hiding rocks 21.3, terrain 21.3, trees 24.7, grass 25.2. Rock
  instances near the camera were never frustum-culled (full detail behind the camera, in the main pass and every
  shadow cascade): now culled to the widened view, full detail inside 14 + 50*scale m: 25.5 ms. Near and far rocks
  are ~2 ms each, near-rock shadows ~0.6 ms. Draw: ~195 calls, ~10.9M triangles (rocks 2.5M, grass 2.3M).
- Terrain noise: the three 5-octave value-noise fbm calls per terrain pixel (~2.5 ms at pr=1) now read a
  precomputed tiling 2048^2 R8 texture (terrain.js fbmTexture, 128 lattice cells per tile; same look in A/B frames).
  Hole 18 High at 1.5x: 34.1 -> 28.7 ms; hole 1: 32.5 -> 28.4 ms. Ocean ~1 ms, buildings ~0, grass ~1.3 ms.
- Other groups on the course (src/npcs.js): pairs of golfers idling on a fairway spot 55-75% along 12 of the other
  holes (clones of the golfer GLB, own materials: shirt/trouser/cap colours, no club, no collisions). Drawn and
  animated only 35-420 m from the camera and never on the hole being played; hidden in the menu and flyover.
  ~0.8 ms on hole 3. ?nonpc turns them off.
  Each golfer's bag (the unused public/assets/glb/golf_bag.glb) stands on its stand 2 m behind them.
- Closest to the pin (menu Play page: 5th, 7th, 12th, 17th): five balls from the tee, only balls on the green count,
  distance in ft/in per ball, HUD shows BALL n/5 and BEST, best per hole saved in localStorage carry.ctp.v1 and shown
  on the menu button; back to the menu after the result. Test: node tools/ctptest.mjs <hole> <outdir>.
- Resume round: a 9/18-hole round saves after every hole (localStorage carry.resume.v1: range, next hole, tees, wind,
  every golfer's scores, stats and honour order), cleared when the round finishes or a new one starts. The menu then
  leads with 'Resume round · Front nine · hole 3 next · -1 thru 2'. Test: node tools/resumetest.mjs <outdir> [golfers]
  (1 and 2 golfers: hole 3, scores identical, 0 errors).
- Scorecard yardage row now shows the tees being played (Championship = the real back tee boxes, e.g. 445 on 3,
  6978 total) instead of always the blue card, so it matches the HUD.
- Other-group golfers cost 2.3 ms + p90 39 -> 54 ms on hole 18: skinned meshes have frustumCulled off, so every group
  within 420 m was animated and drawn (shadow passes too) even behind the camera. npcs.js now culls whole groups to the
  view, casts shadows only within 110 m and animates groups past 150 m every 3rd frame: hole 18 29.4 ms vs 29.8 without.
- Terrain from the air (menu flyover): natural ground past the near detail gets scrub clumps and gaps from two fbm
  octaves (the 1 m photo alone smeared on cliff-top slopes); rock starts at slope 0.26 (was 0.32) along the shore, and
  mapped beach on a steep face (> ~12 deg, near the sea) turns to rock. Hole 18's beach and greens unchanged.
- Putting camera: it sat dead on the line 2.6 m back, so the golfer bent over the ball hid the hole. Now 3.4 m back,
  1.45 m up, 0.55 m right of the line (away from a right-handed golfer), like the full-swing camera's offset. The flag
  stays in until 3 m (was pulled inside 8 m, leaving a 2-3 px cup as the only target on a 20 ft putt).
- Distant rough: faint 2-4 m clump mottling fading in from 40-120 m (was flat felt from the air).
- Flags on every green: the other 17 pins carry a flag (shared stick/cloth geometry and the waving material, turned
  downwind with the hole's own), hidden only on the hole being played. Seen e.g. on the 9th green from the 10th tee.
- Far hills (Carmel Highlands / Point Lobos, far.js) read chalky white: the photo's baked shading under full scene sun,
  desaturated 30%, then mixed 60% to near-white haze. Now albedo x0.55, desaturation 15%, extra haze blue-grey and
  capped at 22%: green chaparral with shading under a light veil.
- Tour field (solo 9/18-hole rounds from the menu): 11 fictional golfers play the same holes, scores drawn at the start
  (seeded per-hole birdie/bogey odds by par and form, ~66-75 for 18). A leaderboard (top 8 + you, ties as T4, 'thru N')
  sits beside the scorecard after every hole; the end flash says 'Finished T3' / 'Winner'; the round record keeps the
  position ('T3 of 12' in the Rounds tab); resume keeps the field. Test: node tools/fieldtest.mjs <outdir> [holes].
- Full-round regression after the flags/haze/putting-camera changes (Dec 12 06:30 EST): 70 (par 72), 0 errors.
- Esc during play: the menu's first button is 'Back to the round · Hole 1 · shot 2' and just closes the menu (it had
  offered 'Resume round', which would reload the last saved hole). Test: node tools/esctest.mjs <outprefix>.
- Scorecard background fully opaque (the flagstick showed through it at .96).
- Rounds tab: career line under Best 18 (the Settings golfer's full rounds): average, fairways %, greens %, putts per
  round, rounds played; each round shows its field finish ('T3 of 12', 'Won of 12') on its own line.
- Impact sounds by surface: tree = woody knock + leaf rustle, rock/paths/urban = hard click, green = muffled thump
  (all used one generic thud before).
- Game controllers (src/gamepad.js, standard mapping): A swing, B mulligan, X replay, Y camera, D-pad club/aim nudge,
  LB/RB shape, LT/RT spin, View map, Menu = Esc; left stick aims (squared response); A on the menu picks its first
  button. Test: node tools/padtest.mjs (fake pad: aim +0.19 rad, DR->3W->DR, A x3 hits the shot, 0 errors).
- Holes tab: a yardage-book diagram on every card, drawn in the menu from the course surface map (tee at the bottom,
  green at the top, rough/cut/fairway/green/sand/water/trees, dashed line of play, flag), ground > 45 m off the line
  dimmed so the hole stands out; ~90 ms for all 18 on first open. (Rendered aerial thumbnails were tried first: too
  busy to read at 44 px.) Test: node tools/holestab.mjs <outprefix>.
- G hides / shows the green-reading dots (hint bar: 'Slopes G').
- Address camera vs trunks (Trees.trunkNear): when a trunk stands between the camera and the ball (or the camera would
  sit inside it), the camera slides sideways / comes closer and turns its view halfway toward the golfer so he stays
  in frame. Checked with a ball 3 m in front of a trunk on 14. Regression 1-9: 31 (par 36), 0 errors.
- Rain (Settings > Conditions > Rain): a Pacific storm sky (overcast HDRI, exposure .8, fog .0027 with its colour lifted
  x1.14 to match the white sky, so the far hills fade instead of standing out as a blue silhouette); rain streaks in a
  box following the camera, blown by the course wind (src/rain.js, 9000 lines, no measurable cost: hole 18 21.7 ms vs
  23.7 dry); a rain hiss + patter in the audio bed; HUD shows '54°F · WET'. Physics (env.wet, shot.js wetSurf): ball
  checks up (restitution x.8, crater x1.2), fairway/rough run x1.45 resistance, greens x1.15 (about 1.5 ft slower on the
  stimp); air 12 C / 97 % humidity. Flat-ground check: driver 273 carry, total 294 dry vs 284 wet; 7-iron 172 vs 170;
  the same putt stroke 52 ft dry vs 45 ft wet. puttPowerFor scales with it. far.js extra blue haze is off under
  dense-fog skies. Regression 16-18 (dry): 11 (par 12), 0 errors.
- End of round: the final card's footer gives the round's fairways / greens / putts (solo rounds); par, total and
  stats count only the holes actually played. Hint bar shortened ('Aim A/D, mouse') so it stays on one line with
  'Slopes G'. autoplay.mjs and fieldtest.mjs now save final.png (the end-of-round card).
- Rain also sets the terrain's (previously unused) uWet = 0.7: turf takes the grey sky sheen and reads soaked.
- Full 18-hole regression after rain / trunk camera / end-of-round stats (Dec 12 07:19 EST): 64 (par 72), 0 errors.
- Rain: a ball landing faster than 3 m/s on soaked turf kicks up a low forward fan of droplets (fx.wetSpray).
  Rain regression 13-18 (EXTRA='&sky=Rain' node tools/autoplay.mjs): 25 (par 25), 0 errors; drives carry ~= total.
- HUD fixes: (1) multiplayer showed golfer 1's TOTAL on every golfer's turn (updateHud read this.scores = seat 0);
  now the current golfer's (mptest 2 golfers 7-9 logs the HUD total per turn: Graham/Ana each their own). (2) TOTAL
  lagged a hole behind after holing out (no updateHud after the score was set) and SHOT showed strokes+1 once holed.
  (3) With a scorecard up, the result banner sits above it (8 %) and the club / distance panels and meter fade out.
  Tests: mptest 2 7-8 / 7-9, resumetest 2 (MATCH true), autoplay 1-4 16 (par 17), all 0 errors.
- Scorecard header: to-par in red only when under par (E and over par were red too).
- Startup: body.inmenu is set on the first line when the game opens to the menu, so the play HUD (hint bar, empty
  corner panels, meter) no longer shows through for ~0.4 s as the loader lifts (seen in mptest's menu.png).
- 10X PASS, batch 3: CADDIE YOU CAN TRUST (found by tools/playsheet.mjs: real Space presses, a frame per phase).
  * 'Perfect' 8 iron into the Pacific on 8: the caddie scored each plan from ONE random simulation (random bounce
    jitter, random tree-canopy hits), so a lucky sample picked a plan on the edge. evalShot now passes rng 0.5 and a
    cautious tree test (canopy counts as a hit at 15 %); full shots (>= 55 m) re-test the 6 best plans with power +-3 %
    and aim +-0.012 rad and keep the best 0.5*nominal + 0.5*worst. Holes 6-10, careful player (sd .04): 0 penalties,
    16 (par 20); was a water ball on 8 every run. Sloppy player (sd .1) holes 1-5: 21 (par 20).
  * Perfect putts finished 2 ft out: putt grid widened (11 aims to +-0.09 rad, 11 powers 0.5-2x) plus coordinate
    descent on power and aim (12 rounds) for putts and chips. Perfect putts now drop nearly always (holes 7/9/17
    sweep). To keep putting a skill (no 'too easy' again): putt snap zone narrowed 0.12 -> 0.05, soft pull 0.55.
  * Penalty drop on a cliff-face bunker (then shots that went nowhere): findDrop walks back along the flight until
    dropNear(strict) finds fair, flat, non-bunker ground; none = replay from the previous spot.
  * Last shot's data panel cleared at the next address; putt camera drifts up behind the ball once it is 2.5 m away
    and no longer zooms tighter than 34 deg (the golfer filled half the frame).
- 10X PASS, batch 2: RECORDED SOUND. All sound was synthesized (the cup played musical beeps). 11 Mixkit clips
  (free licence, no attribution needed; credited anyway) in public/assets/audio: drive1/2 (Powerful golf shot, Golf ball
  hard hit) for DR/3W/5W/HY, iron1/2 (Golf metal shot, Sharp golf hit), chip (Short golf shot, irons under 55 % power),
  putt (Game ball tap), cup (first 0.9 s of Golf ball bouncing), gallery: crowd_birdie (small group cheer), crowd_big
  (small crowd ovation: eagle or better, aces), crowd_polite (light applause: par/bogey, close shots), crowd_groan
  (lip-outs, water). Trimmed to the transient (hits start 4 ms before onset, since the game plays them on the impact
  frame), loudnorm'd. audio.sample() with the old synth as fallback. Picked by measurement (spectral centroid, decay),
  not by ear: Graham to judge. Sources: mixkit.co/free-sound-effects/golf, /applause, /ball.
- 10X PASS, batch 1 (Graham, Dec 12: 'make every aspect about the game 10x better'):
  menu flyover orbits from the side with the most open water at 30 m (cliffs, surf, town behind) instead of high over
  the tee side (flat rough, rectangular tees for 15 s); the loading card waits for streamed assets + 45 frames
  (tools/revealtest.mjs); shot data clears when the next swing starts; the power bar fades out in flight; putting
  camera 5.6 m back and lower so the hole and line are clear past the golfer; slope dots off by default (G shows them);
  greens get a clear double-cut checkerboard and poa mottling. Perf: old vs new terrain both ~30 ms at pr=1 with
  Graham's app open on the same GPU (the 23.7 ms baseline was measured with nothing else running).
- CADDIE HELP, ON BY DEFAULT (Graham, Dec 12: 'too hard ... putting needs to be 10x easier and so does the chipping
  ... knowing how much power to use on each swing similar to how gl golf lite does it'). Settings > Caddie help On/Off
  (settings.assist; off in Closest to the pin). game.js caddieJob is a generator: at each new shot it simulates
  neighbouring clubs x aims x powers with the real physics, 8 ms per frame (~1-2 s, no hitch), then sets club and aim
  (putts: reads the break) and puts a GREEN MARK on the power bar. Any club/aim change re-finds the power for the
  player's choice. Second tap within 0.07 of the mark (0.10 inside 55 m, 0.12 putts) = exactly the mark, no error
  ('Perfect'); outside, only 60 % of the gap counts (40 % on putts/chips); overswing push x0.4; bar 28 % slower.
  Gimme was tried and REMOVED the same day (Graham: 'too easy ... messed up ... I don't like that'). Never add gimmes.
  Test: node tools/humanplay.mjs <a-b> <sd> (taps near the mark with bar error sd): sd .05 holes 1-4 15 (par 17);
  sd .12 holes 5-9 18 (par 19), was 24 before the soft pull + wider gimme.
- SHOT 'HIT FROM THE TEE' BUG (Graham, Dec 12, screenshot: golfer mid-fairway, shot 1 again): the 'Play 18 holes'
  menu button kept keyboard focus after the menu hid, so Space also 'clicked' it and restarted the round from the tee.
  Fix: menu.hide() blurs its focused element; in play, main.js preventDefaults Space/Enter/arrows and ignores held-key
  auto-repeat. Test: node tools/posetest.mjs <prefix> (golfer at the ball after shot, mulligan and replay from menu).
- SMOOTH SWING (Graham: 'needs to feel super smooth'): the golfer's backswing now follows the power bar (club up as
  the bar rises, eased), and the second tap starts the downswing from that point, so the ball leaves ~0.25 s after the
  tap instead of a full 1.2 s clip from address. Clip tops measured: full swing 0.9 s, chip 0.667 s, putt 1.0 s
  (golfer.js KIND.top). The 'Hole N · Space to skip' card now clears when the flyover is skipped.
- SIMPLE CONTROLS (Graham: 'controls need to be super simple and easy'): a pill above the bar says what Space does
  next ('Press Space to swing' / 'to putt' / 'to hit'); the top hint shows only Swing, Aim, Club, Menu, and H for the
  rest. Tools: swingseq.mjs (frames of a real tee shot), swingtest.mjs.
- TWO-TAP SWING (Graham, Dec 12: 'the controls are super confusing it should be tap space to swing ... and then tap
  space to release it'): Space starts the power bar, Space again sets the power and hits at once. The bar rises to
  110 %, holds 0.3 s, falls and keeps bouncing until the second tap; over 100 % pushes the ball right (err (p-1)/0.1).
  The accuracy mark and the down-swing phase are gone. Hint bar / menu footer say it in words; controller A twice.
  Tests: node tools/swingtest.mjs <png> [ms] (real Space presses), padtest, autoplay 1-3 12 (par 13), 0 errors.
- Camera jumps between shots (next shot, replay start/end) come in through a short dip from black (hud.dip).
- Full round after replay + framing: 62, 0 errors.
- tools/previewseq.mjs <hole> <dir>: frames of the intro flyover.
- Golfer cap: charcoal twill instead of untextured white, which read as a helmet.
- Golfer pose bug: on a change of shot kind (full -> chip/putt) place() dropped `current` without stopping the old
  action, so the clamped full-swing finish (weight 1) blended into the putting address: putts were addressed with the
  arms up. Now mixer.stopAllAction() on a kind change (the camera cuts there anyway).

## Next
- Tree foliage up close: cards still read as cards within ~10 m.
  Seen from below (Dec 12): soft painterly crowns, and the tall pine's bare branch tips poke out of its crown top.
  From gameplay cameras (ball under trees on 14) they hold up.
- Rain: no puddles or wet-ball streaks yet; the rain hiss is untested by ear (headless checks only).
- Final regressions Dec 12 ~07:37 EST: full 18 = 64 (par 72), rain 13-18 = 25 (par 25), mptest 2 golfers, resumetest,
  ctptest 12, esctest, padtest, all 0 errors; app self-test ready with no errors.

## Dec 12 — batch 4 (Graham: pin hard to see, where to aim, see where the ball goes, wind too strong, club under grass/green)
- Pin marker: HUD flag pill with yards over the hole whenever it is >23 m away; pinned to the screen edge with an arrow
  when the hole is out of view (`updatePinMark`, `hud.pinMark`, `.pinmark`).
- Predicted path: solid bright arc drawn over terrain (depthTest off), now WITH the wind (steady, rng 0.5), plus a
  dotted roll-out to a stop dot. With caddie help it shows the green-mark (planned) power, not the meter's 100%
  (it was showing a full-power arc that landed 20 yds past the pin). Hidden until the caddie finishes so it never jumps.
- Far landing: HUD ring + carry yards (the ground ring is an edge-on sliver past ~70 m); ground ring for near ones.
- Putt line: real simulated roll (curves with the break, ends at the stop dot or in the cup) instead of a straight line.
- Wind softened: Light 3, Breezy 6 (default, was 11), Strong 11, Monterey gale 17 mph.
- Club/putter under the turf: `golfer.soleToGround` measures the head's lowest vertex at address and lifts/lowers the
  golfer so the sole rests on the ground at the ball. tools/clubtest.mjs: was -1 to -4 cm (fringe/rough/slopes,
  putter -0.9 cm), now within ±1 cm for every club and lie.
- Graphics: no grass blades on bunker floors (grass density cut by the sand mask, after the height normalisation;
  doing it before made a few blades metres tall); crisp bunker lip (dark cut-face band + tight darker turf rim instead
  of a 1-2 m smear); sky rim light on the golfer; scorecard dims the course and hides the key hints / markers.
- Checks: posetest ok, padtest ok, humanplay 1-4 sd .08 = 20 (par 17) 0 penalties, autoplay 1-3 = 12 (par 13),
  ctptest ok, clubtest ok, 0 page errors. App self-test 46 ready, errors []. Installed (PID 16755).

## Dec 15-16 — batch 5 (Graham: every aspect 10x better; putting 'super weird and terrible'; then 'a little bit too easy')
- Putting bar: scaled to each putt and labelled in feet (linear in roll distance on a flat green). After the caddie
  plans, the scale is picked from a ladder (0.5 ft .. 250 ft) so the green mark sits at ~50-70 % of the bar; it was
  at ~20 % of a 250 ft bar (tap-ins at 2 %). `puttMax/puttFromBar/puttToBar/sweetBar` in game.js.
- Putting camera: straight down the line from behind the ball, raised and pulled back with putt length; cup ring
  (white circle) while putting; putter backswing size follows putt length.
- Caddie putt reads: aims centred on the hole across a length-scaled borrow range (0.36 rad at 2 m .. 0.08), best
  12 plans re-scored over 5 stroke variations (centre of the cup, not the lip); plans 75 %+ of flat speed and never
  past the bar. puttsweep: perfect taps 48/57 holed (all 2-6 m on 7/9/18). Caddie plans a 30 ft putt in ~1.3 s.
- Then made harder (Graham: 'too easy, approach shots and putting ... like GL Golf Lite'): Perfect window 2.5 % of
  the bar on putts, 3.5 % on approaches (<150 yds), 85 % of a miss counts, bar faster on those shots; putt line shows
  only the first 45 % of the roll; approaches show the landing spot but not the roll-out/stop dot.
- Space after a shot fast-forwards a moving ball (x3) and skips the rest / holed pauses ('Press Space to continue').
- Camera never inside the golfer (1 m column); putt follow goes around him. Holed par-or-better: cut to a front-on
  shot of the golfer's reaction, held under the scorecard.
- Tests added: tools/skiptest.mjs, celebtest.mjs, puttsweep.mjs. Shortest putt scale 1.5 ft (a 0.5 ft scale missed a 3 in tap-in).
- After the difficulty change: humanplay 1-6 sd .05 = 24 (par 25, three-putts happen; was ~15 on par 17 before),
  posetest/ctptest/skiptest (17.4 s -> 7.2 s)/autoplay ok, 0 page errors. Self-test 47 ready, errors []. Installed.
