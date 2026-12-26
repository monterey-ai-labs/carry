// Course props from the Blender pipeline: dimpled ball, wooden tee peg, tee markers (tinted by tee colour).
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export async function loadProps(assets, withCSM) {
  const L = new GLTFLoader();
  const get = async (n) => { const g = await L.loadAsync(`${assets}/glb/${n}.glb`); g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; withCSM?.(o.material); } }); return g.scene; };
  const [ball, tee, marker, rake, bench, washer] = await Promise.all(['golf_ball', 'golf_tee', 'tee_marker', 'rake', 'bench', 'ball_washer'].map(get));
  return { ball, tee, marker, rake, bench, washer };
}
const TEE_COLORS = [0x1b4fa8, 0xd9b21c, 0xf4f4f0];   // championship blue, middle gold, forward white

export function attachProps(game, props) {
  // dimpled ball replaces the sphere (keep the same object so physics/camera code is unchanged)
  props.ball.traverse(o => { if (o.isMesh && !game._ballSwapped) { game.ball.geometry = o.geometry; game.ball.material = o.material; game._ballSwapped = true; } });
  // a printed alignment arc (generic, no logo) so the ball's roll reads on the green
  {
    const m = game.ball.material, prev = m.onBeforeCompile;
    m.onBeforeCompile = (sh, r) => {
      prev?.call(m, sh, r);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBallP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n  vBallP = position;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vBallP;')
        .replace('#include <map_fragment>', `#include <map_fragment>
  { vec3 bp = normalize(vBallP); if (abs(bp.x) < 0.024 && abs(atan(bp.z, bp.y)) < 0.85) diffuseColor.rgb = vec3(0.02, 0.02, 0.025); }`);
    };
    const key = m.customProgramCacheKey?.bind(m);
    m.customProgramCacheKey = () => (key ? key() : '') + '|arc';
    m.needsUpdate = true;
  }
  game.teePeg = props.tee; game.scene.add(game.teePeg);
  game.teeMarkers = [props.marker, props.marker.clone(true)];
  for (const m of game.teeMarkers) {
    m.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.color.set(TEE_COLORS[0]); } });
    game.scene.add(m);
  }
  const orig = game.startHole.bind(game);
  game.startHole = (n) => {
    orig(n);
    const ti = Math.min(game.settings.tees, game.hole.tees.length - 1);
    const aim = game.aimDir();
    const side = [-aim[1], aim[0]];
    const b = game.ballPos;
    game.teeMarkers.forEach((m, i) => {
      const s = i ? 1 : -1;
      const x = b.x + side[0] * 3.2 * s + aim[0] * 1.2, z = b.z + side[1] * 3.2 * s + aim[1] * 1.2;
      m.position.set(x, game.course.height(x, z), z);
      m.visible = true;
      m.traverse(o => { if (o.isMesh) o.material.color.set(TEE_COLORS[Math.min(ti, 2)]); });
    });
  };
  // tee peg under the ball while it is on the tee
  game.updateTeePeg = () => {
    const on = game.onTee && game.state !== 'flight' && !game.club().putter;
    game.teePeg.visible = on;
    // woods are teed high (half the ball above the crown); irons low. Visual only: launch already starts tee shots raised.
    const lift = on && /^(DR|\dW)$/.test(game.club().id) ? 0.022 : 0;
    if (on) game.teePeg.position.set(game.ballPos.x, game.ballPos.y - 0.0213 - 0.054 + lift, game.ballPos.z);
    if (game.state === 'aim' || game.state === 'swing') game.ball.position.y = game.ballPos.y + lift;
  };
}

// Static furniture: a rake in every bunker, bench + ball washer at each back tee, and a flag on every green.
export async function placeFurniture(game, props, coursePath) {
  const data = await (await fetch(`${coursePath}/props.json`)).json();
  const c = game.course, sc = game.scene;
  const grp = new THREE.Group(); grp.name = 'furniture'; sc.add(grp);
  for (const [x, z, rot] of data.rakes) {
    const m = props.rake.clone(); m.position.set(x, c.height(x, z) + 0.01, z); m.rotation.y = -rot; grp.add(m);
  }
  for (const [x, z, rot, kind] of data.tees) {
    const m = (kind ? props.washer : props.bench).clone(); m.position.set(x, c.height(x, z), z); m.rotation.y = -rot + (kind ? 0 : Math.PI / 2); grp.add(m);
  }
  // flags on all greens (the current hole's own flag is the game's animated one)
  game.otherFlags = c.holes.map((h) => {
    const f = new THREE.Group();
    for (const ch of game.flag.children.slice(0, 2)) f.add(ch.clone());
    const [x, z] = h.pin; f.position.set(x, c.height(x, z), z);
    grp.add(f); return f;
  });
  const orig = game.startHole;
  game.startHole = (n) => { orig(n); game.otherFlags.forEach((f, i) => { f.visible = i !== n - 1; }); };
  game.otherFlagsWind = () => { const w = game.env.wind.dir; for (const f of game.otherFlags) f.children[1].rotation.y = -Math.atan2(w[1], w[0]); };
  game.otherFlagsWind();
}
