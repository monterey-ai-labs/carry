import * as THREE from 'three';
import { CSM } from 'three/examples/jsm/csm/CSM.js';
import { FILES } from './files.js';
import { Course } from './course.js';
import { Terrain, patchShaderForMain as patchTerrain } from './terrain.js';
import { SkySystem } from './sky.js';
import { Ocean } from './water.js';
import { HUD } from './ui/hud.js';
import { Game, makeField } from './game.js';
import { Audio } from './audio.js';
import { loadBuildings } from './buildings.js';
import { Grass } from './grass.js';
import { Trees } from './vegetation.js';
import { Post, installGradeToneMapping } from './post.js';
import { Rocks } from './rocks.js';
import { Ground } from './ground.js';
import { loadFar } from './far.js';
import { Birds } from './birds.js';
import { installCloudShadows, attachCloudShadows, updateCloudShadows, CLOUD } from './cloudshadow.js';
installCloudShadows();
import { loadProps, attachProps, placeFurniture } from './props.js';
import { loadGolfer, Golfer } from './golfer.js';
import { Npcs } from './npcs.js';
import { Pads } from './gamepad.js';
import { Rain } from './rain.js';
import { GreenRead } from './greenread.js';
import { Menu, loadSettings, WIND, QUALITY, saveRound } from './ui/menu.js';

const ASSETS = FILES + '/assets';
const COURSE = FILES + '/course/pebble';

const canvas = document.getElementById('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.03, 60000);
window.__game = { THREE, scene, camera, renderer };
const params = new URLSearchParams(location.search);
// opening on the menu: hide the play HUD from the first frame (it used to fade out while the loader lifted)
if (!params.has('hole') && !params.has('cam') && !params.has('view')) document.body.classList.add('inmenu');
const debugView = params.get('view') || params.get('cam');
const hud = new HUD(document.getElementById('ui'));
if (debugView || params.has('nohud')) document.getElementById('ui').style.display = 'none';

async function boot() {
  hud.progress(0.05, 'Survey data');
  const course = await new Course(COURSE).load((f, m) => hud.progress(f * 0.5, m));
  const sky = new SkySystem(renderer, scene);
  hud.progress(0.55, 'Sky');
  const settings = loadSettings();
  let curSky = params.get('sky') || settings.sky || 'Partly cloudy';
  let rain = null;
  await sky.set(curSky, ASSETS, +(params.get('yaw') || 0));
  scene.fog = new THREE.FogExp2(sky.horizon.clone().multiplyScalar(0.9 * (sky.cfg.fogLift || 1)), sky.cfg.fog);
  renderer.toneMappingExposure = sky.exposure;
  console.log('sky E', sky.Esky.toFixed(2), 'sunI', sky.sunI.toFixed(2), 'exposure', sky.exposure.toFixed(3));

  const csm = new CSM({
    maxFar: 700, cascades: 3, mode: 'practical', parent: scene, shadowMapSize: 4096,
    lightDirection: sky.sunDir.clone().negate(), camera, lightIntensity: sky.sunI, lightNear: 1, lightFar: 3000, shadowBias: -0.0002,
  });
  csm.fade = true;
  for (const l of csm.lights) { l.color.copy(sky.sunColor); l.shadow.normalBias = 0.04; }

  hud.progress(0.65, 'Turf and terrain');
  const terrain = await new Terrain(course, renderer).init(ASSETS);
  csm.setupMaterial(terrain.material);
  const csmHook = terrain.material.onBeforeCompile;
  terrain.material.onBeforeCompile = (sh, r) => { csmHook(sh, r); Object.assign(sh.uniforms, terrain.uniforms); patchTerrain(sh); };
  scene.add(terrain.mesh);
  let farMesh = null;
  if (!params.has('nofar')) {
    try { scene.add(farMesh = await loadFar(COURSE, new THREE.Vector2(course.minX, course.minZ), new THREE.Vector2(course.maxX - course.minX, course.maxZ - course.minZ))); }
    catch (e) { console.warn('far terrain failed', e); }
  }

  // CSM replaces onBeforeCompile: chain it with the material's own patch
  const withCSM = (mat) => { const own = mat.onBeforeCompile; csm.setupMaterial(mat); const h = mat.onBeforeCompile; mat.onBeforeCompile = (sh, r) => { h(sh, r); if (own) own(sh, r); }; };
  window.__game.withCSM = withCSM;
  hud.progress(0.75, 'Houses of Pebble Beach');
  const buildings = await loadBuildings(COURSE);
  withCSM(buildings.material);
  scene.add(buildings);

  hud.progress(0.78, 'Monterey cypress');
  const trees = await new Trees(scene, course, withCSM, renderer).init(ASSETS, COURSE);
  hud.progress(0.81, 'Coastal rocks');
  const rocks = await new Rocks(scene, course, withCSM).init(ASSETS, COURSE);
  hud.progress(0.83, 'Iceplant and shrubs');
  const ground = new Ground(scene, course, withCSM);
  if (!params.has('noground')) await ground.init(ASSETS, COURSE).catch((e) => console.warn('ground cover failed', e));
  const grass = new Grass(terrain);
  for (const m of grass.meshes) { withCSM(m.material); scene.add(m); }

  hud.progress(0.85, 'Pacific Ocean');
  const ocean = await new Ocean(course, sky).init();
  ocean.uniforms.uFogColor.value.copy(scene.fog.color);
  ocean.uniforms.uFogDensity.value = scene.fog.density;
  ocean.uniforms.uSunI.value = sky.sunI * 10;
  scene.add(ocean.group);
  const birds = params.has('nobirds') ? null : new Birds(scene, course).init();

  if (params.has('ps')) window.__POSTSAMPLES = +params.get('ps');
  if (params.has('p8')) window.__POST8 = true;
  installGradeToneMapping();
  let post = null;
  const vignette = document.createElement('div'); vignette.className = 'vignette'; document.body.appendChild(vignette);
  // dynamic resolution: the quality sets the pixel-ratio ceiling; a fullscreen Retina window at 1.5x is ~2.3x the
  // pixels of the default window, and the frame is fragment-bound, so step the ratio down (to 1.0) when frames run
  // slow and back up when there is headroom. Off under automation (tests measure a fixed ratio) or with ?pr / ?nodynres.
  const dyn = { on: !navigator.webdriver && !params.has('pr') && !params.has('nodynres') || params.has('dynres'), max: 1.5, pr: 1.5, t: 0, samples: [], lastDown: -1e9, clock: 0 };
  function setPR(pr) {
    renderer.setPixelRatio(pr); renderer.setSize(window.innerWidth, window.innerHeight);
    post?.resize(window.innerWidth, window.innerHeight);
  }
  function tickDynRes(dt) {
    if (!dyn.on || dt <= 0 || dt > 0.25) return;
    dyn.clock += dt; dyn.t += dt; dyn.samples.push(dt);
    if (dyn.t < 3) return;
    const sm = dyn.samples.sort((a, b) => a - b), med = sm[sm.length >> 1] * 1000;
    dyn.t = 0; dyn.samples = [];
    const floor = Math.min(1, dyn.max);
    if (med > 25 && dyn.pr > floor + 0.01) { dyn.pr = Math.max(floor, dyn.pr - 0.125); dyn.lastDown = dyn.clock; setPR(dyn.pr); }
    else if (med < 14 && dyn.pr < dyn.max - 0.01 && dyn.clock - dyn.lastDown > 12) { dyn.pr = Math.min(dyn.max, dyn.pr + 0.125); setPR(dyn.pr); }
  }
  window.__dyn = dyn;
  function applyQuality(q) {
    const pr = Math.min(window.devicePixelRatio, +params.get('pr') || QUALITY[q] || 1.5);
    dyn.max = pr; dyn.pr = pr; dyn.samples = []; dyn.t = 0;
    renderer.setPixelRatio(pr); renderer.setSize(window.innerWidth, window.innerHeight);
    // Ultra: full HDR chain (MSAA, bloom, grade pass). Others: direct render, grade in the tone-mapping step.
    const wantPost = !params.has('nopost') && (q === 'Ultra' || params.has('post'));
    if (wantPost && !post) post = new Post(renderer, scene, camera);
    if (!wantPost) post = null;
    renderer.toneMapping = post ? THREE.NeutralToneMapping : (params.has('nopost') ? THREE.NeutralToneMapping : THREE.CustomToneMapping);
    vignette.style.display = post || params.has('nopost') ? 'none' : 'block';
    post?.resize(window.innerWidth, window.innerHeight);
    if (window.__game) window.__game.post = post;
  }
  applyQuality(settings.quality);
  const audio = new Audio();
  const game = new Game({ scene, camera, course, hud, sky, audio, settings: { windMph: +(params.get('wind') ?? WIND[settings.wind] ?? 6), player: settings.player, tees: settings.tees, tracer: settings.tracer, assist: settings.assist !== false } });
  game.treeCollider = trees.collider();
  game.trees = trees;
  game.noPreview = params.has('hole') && !params.has('preview');
  const props = await loadProps(ASSETS, withCSM);
  attachProps(game, props);
  await placeFurniture(game, props, COURSE);
  let golfer = null, npcs = null;
  if (!params.has('nogolfer')) {
    try {
      const gGltf = await loadGolfer(`${ASSETS}/glb/golfer.glb`);
      golfer = new Golfer(game, gGltf, withCSM); golfer.place(); golfer.mixer.update(0.01);
      if (!params.has('nonpc')) { try { npcs = new Npcs(scene, course, gGltf, withCSM); npcs.addBags(`${ASSETS}/glb/golf_bag.glb`, withCSM).catch(e => console.warn('bags', e)); } catch (e) { console.warn('npcs failed', e); } }
    }
    catch (e) { console.warn('golfer failed', e); }
  }
  const greenRead = new GreenRead(scene, course);
  let grOn = false;  // G shows / hides the green-reading dots (off by default: the caddie reads the putt; they read as confetti)
  window.addEventListener('keydown', (e) => { if (e.code === 'KeyG' && !e.repeat) grOn = !grOn; });
  let grKey = '';
  if (debugView) for (const o of [game.ball, game.glow, game.flag, game.holeDisc, game.target, game.targetDot, game.tracer, game.aimLine]) o.visible = false;
  // shadows for game objects
  // (the ball's GLB material already got CSM via loadProps' withCSM; setupMaterial again would drop its own patches)
  game.resize(window.innerWidth, window.innerHeight);

  const holeN = +(params.get('hole') || 1);
  // live sky change (menu)
  async function applySky(name) {
    curSky = name;
    rain?.set(name === 'Rain'); game.setWet(name === 'Rain'); terrain.uniforms.uWet.value = name === 'Rain' ? 0.7 : 0;
    if (window.__game.shadowCam) window.__game.shadowCam.force = true;
    await sky.set(name, ASSETS, sky.yaw || 0);
    scene.fog.color.copy(sky.horizon).multiplyScalar(0.9 * (sky.cfg.fogLift || 1)); scene.fog.density = sky.cfg.fog;
    renderer.toneMappingExposure = sky.exposure;
    csm.lightDirection.copy(sky.sunDir).negate();
    game.cupU?.uSunL.value.copy(sky.sunDir);
    game.fx?.setLight(sky.sunColor, sky.sunI);
    for (const l of csm.lights) { l.color.copy(sky.sunColor); l.intensity = sky.sunI; }
    ocean.uniforms.uFogColor.value.copy(scene.fog.color); ocean.uniforms.uFogDensity.value = scene.fog.density;
    ocean.uniforms.uSunI.value = sky.sunI * 10;
    if (farMesh) farMesh.visible = sky.cfg.fog < 0.001;   // the far shore is gone in a marine layer
    ocean.onSky?.(sky);
  }
  game.fx?.setLight(sky.sunColor, sky.sunI); game.cupU?.uSunL.value.copy(sky.sunDir);
  window.__game.applySky = applySky; window.__game.CLOUD = CLOUD;
  window.__game.applyQuality = applyQuality;
  let menu = null;
  const fly = { on: false, t: 0 };
  window.__fly = fly;
  if (debugView) setDebugCamera(course, holeN);
  else if (params.has('hole')) game.startHole(holeN);
  else {
    menu = new Menu(document.getElementById('ui'), course, {
      onPlay: (a, b, s) => {
        fly.on = false;
        game.settings.player = s.player; game.player = game.constructor.PLAYERS?.[s.player] || game.player;
        game.setPlayer?.(s.player);
        game.settings.tees = s.tees; game.settings.tracer = s.tracer; game.settings.assist = s.assist !== false;
        game.setWind?.(WIND[s.wind]);
        game.range = [a, b]; game.ctp = null; game.constructor.clearProgress?.();
        game.setupPlayers(menu.golfers());
        game.field = game.seats.length === 1 && b > a ? makeField(course.holes) : null;
        document.body.classList.remove('inmenu');
        game.startHole(a);
      },
      // pick a saved round up at the next hole, with every golfer's scores and stats
      onResume: (r, s) => {
        fly.on = false; game.ctp = null;
        game.setPlayer?.(s.player);
        game.settings.tees = r.tees ?? s.tees; game.settings.tracer = s.tracer; game.settings.assist = s.assist !== false;
        game.setWind?.(r.wind ?? WIND[s.wind]);
        game.range = r.range;
        game.setupPlayers(r.seats.map(x => ({ name: x.name, skill: x.skill, color: x.color })));
        game.seats.forEach((st, i) => { st.scores = r.seats[i].scores.slice(); st.stats = r.seats[i].stats || []; });
        if (r.teeOrder?.length === game.seats.length) game.teeOrder = r.teeOrder;
        game.field = r.field || null;
        game.scores = game.seats[0].scores;
        document.body.classList.remove('inmenu');
        game.startHole(r.next);
      },
      // closest to the pin: one golfer, five balls from the tee of a par 3
      onCtp: (n, s) => {
        fly.on = false;
        game.setPlayer?.(s.player);
        game.settings.tees = s.tees; game.settings.tracer = s.tracer; game.settings.assist = s.assist !== false;
        game.setWind?.(WIND[s.wind]);
        game.range = [n, n];
        game.setupPlayers(menu.golfers().slice(0, 1));
        game.field = null;
        game.ctp = { balls: 5, res: [] };
        document.body.classList.remove('inmenu');
        game.noPreview = true; game.startHole(n); game.noPreview = false;
        hud.flash('Closest to the pin', `${n}th hole · five balls · only balls on the green count`, 3000, 'good');
      },
      onSettings: (s, key) => { if (key === 'quality') applyQuality(s.quality); if (key === 'sky') applySky(s.sky); if (key === 'wind') game.setWind?.(WIND[s.wind]); },
    });
    document.body.classList.add('inmenu');
    fly.on = true; menu.show();
    game.state = 'menu';
  }
  window.__game.menu = menu;
  const pads = new Pads(game, menu);
  rain = new Rain(scene); rain.set(curSky === 'Rain'); game.setWet(curSky === 'Rain'); terrain.uniforms.uWet.value = curSky === 'Rain' ? 0.7 : 0;
  window.__game.rain = rain;
  window.__game.pads = pads;
  if (menu) {
    menu.inRound = () => (['menu', 'done', 'loading'].includes(game.state) || !game.hole) ? null : game.ctp ? `Closest to the pin · ${game.hole.n}th` : `Hole ${game.hole.n} · shot ${game.strokes + 1}`;
    menu.onBack = () => document.body.classList.remove('inmenu');
  }
  game.onSeat = (st) => golfer?.setShirt(st.color);
  game.onCtpDone = () => { hud.hideData?.(); game.tracer.visible = false; game.fx?.clear(); menu?.renderCtp(); document.body.classList.add('inmenu'); fly.on = true; fly.t = 0; menu?.show(); game.state = 'menu'; };
  game.onRound = (r) => { try { saveRound(r); } catch (e) { console.warn(e); } };
  // cinematic flyover behind the title menu: slow orbits of the famous ocean greens
  const FLY_HOLES = [7, 18, 8, 17, 6];
  function flyover(dt) {
    fly.t += dt;
    const seg = 22, k = Math.floor(fly.t / seg) % FLY_HOLES.length, f = (fly.t % seg) / seg;
    const h = course.holes[FLY_HOLES[k] - 1];
    const [px, pz] = h.pin;
    const py = course.height(px, pz);
    // orbit from the side with the most open water, so the shot is cliffs, surf and the green against the land
    // (the old arc started high over the tee side: flat rough and rectangular tee boxes for the first 15 s)
    if (h.flyC == null) {
      let bestC = 0, bestS = -1;
      for (let c = 0; c < Math.PI * 2; c += Math.PI / 18) {
        let sc = 0;
        for (let u = -0.7; u <= 0.7; u += 0.175) { const x = px + Math.cos(c + u) * 120, z = pz + Math.sin(c + u) * 120; if (course.height(x, z) < 1.5) sc++; }
        if (sc > bestS) { bestS = sc; bestC = c; }
      }
      h.flyC = bestC;
    }
    const a = h.flyC + 0.7 - f * 1.4;
    const r = 125 - f * 35, up = 30 - f * 10;
    const cx = px + Math.cos(a) * r, cz = pz + Math.sin(a) * r;
    camera.position.set(cx, Math.max(course.height(cx, cz) + 12, py + up), cz);
    camera.lookAt(px, py + 4, pz);
  }

  // keep the loading card up until textures and models have streamed in and the first frames have compiled their
  // shaders: the menu used to appear with bare flat-colour terrain for several seconds (Dec 12 audit)
  hud.progress(0.92, 'Final touches');
  const loadMgr = THREE.DefaultLoadingManager;
  const load = { done: 0, total: 0, t0: performance.now(), shown: false };
  const prevProg = loadMgr.onProgress;
  loadMgr.onProgress = (u, a, b) => { load.done = a; load.total = b; prevProg?.(u, a, b); };
  function maybeReveal() {
    if (load.shown) return;
    const idle = load.done >= load.total, wait = performance.now() - load.t0;
    if ((idle && frames > 45 && wait > 1500) || wait > 20000) { load.shown = true; hud.progress(1, 'Ready'); hud.hideLoading(); window.__game.revealed = true; }
  }

  // ---- input ----
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Tab') e.preventDefault();
    if (menu && e.code === 'Escape') {
      if (menu.visible && game.state !== 'menu') { menu.hide(); document.body.classList.remove('inmenu'); }
      else if (!menu.visible) { menu.show(); document.body.classList.add('inmenu'); }
      return;
    }
    if (menu?.visible) return;
    // in play, Space/Enter/arrows belong to the game: never 'click' a menu button that kept focus (Space on the focused
    // 'Play 18 holes' button restarted the round from the tee), never scroll, and a held key's auto-repeat is not a tap
    if (['Space', 'Enter', 'NumpadEnter', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat && (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter')) return;
    audio.ensure();
    game.key(e.code, true, e);
  });
  canvas.addEventListener('mousedown', (e) => { audio.ensure(); if (e.button === 0) game.key('Mouse', true); });
  window.addEventListener('mousemove', (e) => { if (e.buttons === 2 || document.pointerLockElement) game.mouseAim(e.movementX); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('wheel', (e) => { game.key(e.deltaY > 0 ? 'KeyS' : 'KeyW', true); }, { passive: true });

  const clock = new THREE.Timer();
  let frames = 0, hudT = 0, surfT = 0, csT = 0;
  const shadowCam = { p: new THREE.Vector3(1e9, 0, 0), q: new THREE.Quaternion(), fov: 0, force: true };
  for (let i = 1; i < csm.lights.length; i++) csm.lights[i].shadow.autoUpdate = false;
  window.__game.shadowCam = shadowCam;
  attachCloudShadows(scene);
  function frame() {
    requestAnimationFrame(frame);   // first, so one bad frame doesn't stop the game
    clock.update();
    const dt = Math.min(clock.getDelta(), 0.05);
    if (fly.on) flyover(dt);
    npcs?.update(dt, camera, game.holeIdx, fly.on || game.state === 'menu');
    if (golfer) golfer.root.visible = !fly.on && game.state !== 'card' && game.state !== 'done' && game.state !== 'replay';
    tickDynRes(dt);
    pads?.update(dt);
    rain?.update(dt, camera, game.env.wind);
    if (fly.on) {} else if (!debugView) { const gdt = dt * (+params.get('speed') || 1); golfer?.update(gdt); game.fx?.setScale(renderer, camera); game.update(gdt); game.updateTeePeg?.();
      const putting = grOn && game.state === 'aim' && game.club().putter;
      if (putting) {
        const mid = { x: (game.ballPos.x + game.pin.x) / 2, z: (game.ballPos.z + game.pin.z) / 2 };
        const key = `${game.ballPos.x.toFixed(2)},${game.ballPos.z.toFixed(2)}`;
        if (key !== grKey) { grKey = key; const d = Math.hypot(game.pin.x - game.ballPos.x, game.pin.z - game.ballPos.z); greenRead.build(mid, game.aimDir(), Math.max(6, d * 0.65 + 3)); }
      }
      greenRead.update(dt, putting);
    }
    if (!params.has('noclouds')) updateCloudShadows(dt, curSky, game.env.wind.dir, game.env.wind.speed);
    csT += dt; if (csT > 2) { csT = 0; attachCloudShadows(scene); }   // late-loaded materials (golfer, props)
    terrain.update(camera);
    trees.update(camera);
    rocks.update(camera);
    // surf loudness follows the distance from the camera to the nearest sea (sampled every ~0.7 s)
    surfT -= dt;
    if (surfT < 0 && audio.ctx) {
      surfT = 0.7;
      let dmin = 400;
      for (const r of [15, 40, 80, 150, 260]) for (let a = 0; a < 12; a++) {
        const x = camera.position.x + Math.cos(a * 0.5236) * r, z = camera.position.z + Math.sin(a * 0.5236) * r;
        if (course.surfaceName(x, z) === 'water' && r < dmin) dmin = r;
      }
      audio.ambience(0.05 + 0.35 * Math.exp(-dmin / 90));
      audio.wind(game.env.wind.speed * 2.237);
      if (audio.ctx) audio.rain(game.wet);
      // a gull near the camera calls now and then
      if (birds && Math.random() < 0.09) {
        let best = 1e9; for (const g of birds.gulls) best = Math.min(best, g.root.position.distanceTo(camera.position));
        if (best < 160) audio.gull(Math.max(0.25, 1 - best / 160));
      }
    }
    ground.update(camera);
    grass.update(dt, camera, game.env.wind.dir.map(v => v * game.env.wind.speed / 6), (game.state === 'flight' || game.state === 'rest' || game.state === 'replay') && game.ball ? game.ball.position : null);
    ocean.update(dt, camera);
    birds?.update(dt, camera);
    csm.update();
    // far shadow cascades hold only static scenery (the golfer, ball and flag sit in the near one): re-render them
    // when the camera, lens or sun moves, plus every 30 frames as a safety net
    {
      const q = camera.quaternion, cp = camera.position;
      const moved = cp.distanceToSquared(shadowCam.p) > 1e-4 || Math.abs(q.dot(shadowCam.q)) < 0.999999 || camera.fov !== shadowCam.fov || shadowCam.force;
      if (moved || frames % 30 === 0) { for (let i = 1; i < csm.lights.length; i++) csm.lights[i].shadow.needsUpdate = true; }
      if (moved) { shadowCam.p.copy(cp); shadowCam.q.copy(q); shadowCam.fov = camera.fov; shadowCam.force = false; }
    }
    if (post) post.render(); else renderer.render(scene, camera);
    frames++;
    maybeReveal();
    hudT += dt;
    if (hudT > 0.25 && !debugView && game.state === 'aim') { hudT = 0; game.updateHud(); }
    window.__game.frames = frames;
  }
  Object.assign(window.__game, { course, terrain, sky, ocean, csm, game, hud, trees, grass, post, rocks, golfer, ground, birds, audio, npcs });
  frame();
  window.__game.ready = true;
}

function setDebugCamera(course, holeN) {
  const hole = course.holes[holeN - 1];
  const tee = hole.tees[0];
  const pin = hole.pin;
  const tx = tee.pos[0], tz = tee.pos[1];
  const dir = new THREE.Vector2(pin[0] - tx, pin[1] - tz).normalize();
  const view = params.get('view') || 'tee';
  if (view === 'tee') {
    camera.position.set(tx - dir.x * 6, course.height(tx, tz) + 1.7, tz - dir.y * 6);
    const ahead = 140;
    camera.lookAt(tx + dir.x * ahead, course.height(tx + dir.x * ahead, tz + dir.y * ahead) + 2, tz + dir.y * ahead);
  } else if (view === 'green') {
    camera.position.set(pin[0] - dir.x * 25, course.height(pin[0], pin[1]) + 3, pin[1] - dir.y * 25);
    camera.lookAt(pin[0], course.height(pin[0], pin[1]), pin[1]);
  } else if (view === 'aerial') {
    camera.position.set(tx - dir.x * 120, course.height(tx, tz) + 120, tz - dir.y * 120);
    camera.lookAt(pin[0], course.height(pin[0], pin[1]), pin[1]);
  }
  if (params.get('cam')) {
    const [x, y, z, lx, ly, lz] = params.get('cam').split(',').map(Number);
    camera.position.set(x, y, z); camera.lookAt(lx, ly, lz);
  }
  camera.updateMatrixWorld();
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  window.__game.game?.resize(window.innerWidth, window.innerHeight);
  window.__game.post?.resize(window.innerWidth, window.innerHeight);
});
boot().catch(e => { console.error(e); window.__game.error = String(e.stack || e); });
