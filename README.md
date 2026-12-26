# carry

Play all 18 holes at Pebble Beach. Start on the seventh, 108 yards downhill with the Pacific behind the pin.

**[Play it](https://monterey-ai-labs.github.io/carry/)** · **[On OpenToken](https://opentoken2.vercel.app/p/carry)**

This is the full game by [Graham Goodhart](https://github.com/bggprogramming): the course, the ball physics, the golfer, local play for up to four people and the Mac app. The page here is made for a computer with a keyboard and downloads about 230 MB. Phones are sent to the touch version on OpenToken.

Want to change something? Fork it and open a pull request. If it works in the browser, it merges by itself and is live a couple of minutes later. More in [AGENTS.md](AGENTS.md).

Press Space to swing and Space again to hit. A and D aim, W and S change clubs, Esc opens the menu. Add `?hole=7` to the address to start on a hole.

## Where things are

Plain JavaScript and three.js. No build step.

| | |
|---|---|
| `src/game.js` | the round: aiming, swinging, cameras, scoring |
| `src/physics/` | how the ball flies, bounces and rolls |
| `src/terrain.js`, `water.js`, `grass.js`, `vegetation.js`, `sky.js` | the look of the course |
| `src/golfer.js`, `audio.js`, `ui/` | the golfer, the sounds and the menus |
| `public/course/pebble/` | the course: heights, turf, trees, buildings |
| `public/assets/` | skies, ground textures, models and sounds |
| `tools/build_*.py` | how the course was made from the survey data |
| `assets-src/` | the Blender scripts behind the trees, rocks, golfer and props |
| `tools/web/` | the phone version on OpenToken, with touch buttons |
| `electron/`, `tools/build_app.sh` | the Mac app |
| `PROGRESS.md` | Graham’s working notes |

The raw survey data and the original 3D scans, about 2 GB, aren’t here, so the course can’t be rebuilt from scratch without downloading them again. [data/dsm/README.md](data/dsm/README.md) and [assets-src/ASSETS.md](assets-src/ASSETS.md) say where they came from.

To make the Mac app, run `npm install` and then `bash tools/build_app.sh`. To make the phone version in `web/`:

```sh
npm install
npm install --no-save esbuild
node tools/web/pack.mjs
node tools/web/build.mjs
```

## Sources

The code is [ISC](LICENSE). These keep their own licenses:

- Course heights and aerial colors: USGS 3DEP lidar and USGS NAIP imagery, public domain.
- Holes, buildings and roads: © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL. Data you make from it has to stay under ODbL.
- Skies, ground and rock scans: [Poly Haven](https://polyhaven.com/license), CC0.
- Golfer: MakeHuman and MPFB assets, CC0. The trousers are “elvs male trouser” by Elvaerwyn, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Club, cup and crowd sounds: [Mixkit](https://mixkit.co/license/). Use them as part of the game, not on their own.
- `lib/three/`: [three.js](https://threejs.org), MIT.

Not affiliated with Pebble Beach Company.
