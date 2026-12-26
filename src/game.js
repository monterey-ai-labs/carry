// Round controller: aiming, 3-press swing meter, shot playback with a broadcast camera, rules (penalties, holing out),
// scoring. Visuals: ball, flagstick + cup, aim marker, shot tracer.
import * as THREE from 'three';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { CLUBS, PLAYERS, launchFor, simulateShot, expectedCarry, weather, YD, MPH } from './physics/shot.js';
import { SEA_LEVEL } from './water.js';
import { FX } from './fx.js';
import { ftIn } from './ui/menu.js';

// A fictional tour field that plays the same holes alongside a solo round (their scores are drawn at the start,
// seeded, from per-hole birdie/bogey odds that depend on par and each golfer's form). Shown beside the scorecard.
const FIELD_NAMES = ['Ansel Marlowe', 'Tobias Lindqvist', 'Rafa Castellanos', 'Kenji Arakawa', 'Mathis Delacroix', 'Sean Brennan',
  'Duncan Haldane', 'Luc Moreau', 'Callum Ashby', 'Piero Rinaldi', 'Nate Okafor'];
export function makeField(holes, seed = Date.now()) {
  let s = (seed % 2147483646) + 1; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  return FIELD_NAMES.map((name) => {
    const form = -0.09 + rnd() * 0.22;          // strokes over par per hole: about 66.5 to 74.5 for 18 at Pebble
    const scores = holes.map((h) => {
      const pB = Math.max(0.03, (h.par === 5 ? 0.38 : h.par === 3 ? 0.13 : 0.16) - form * 0.9);
      const pE = h.par === 5 ? 0.04 : 0.003;
      const pBo = Math.max(0.03, (h.par === 3 ? 0.17 : 0.14) + form * 0.9), pD = 0.025 + Math.max(0, form) * 0.1;
      const r = rnd();
      return r < pE ? h.par - 2 : r < pE + pB ? h.par - 1 : r < pE + pB + pBo ? h.par + 1 : r < pE + pB + pBo + pD ? h.par + 2 : h.par;
    });
    return { name, scores };
  });
}


const LIE_NAMES = { tee: 'Tee box', fairway: 'Fairway', green: 'Green', fringe: 'Fringe', firstcut: 'First cut', rough: 'Rough', bunker: 'Bunker', beach: 'Beach', hazard: 'Penalty area', trees: 'Under the trees', path: 'Cart path', rock: 'Rocks', oob: 'Out of bounds', urban: 'Out of bounds', water: 'Water' };
const FT = 0.3048;

function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export class Game {
  constructor({ scene, camera, course, hud, sky, audio, settings }) {
    Object.assign(this, { scene, camera, course, hud, sky, audio });
    this.settings = Object.assign({ player: 'tour', tees: 0, windMph: 6, flag: true }, settings || {});
    this.player = PLAYERS[this.settings.player];
    this.scores = new Array(18).fill(null);
    this.state = 'loading';
    this.meter = { phase: 'idle', pos: 0, power: 0, t: 0 };
    this.shape = 0; this.spinAdj = 0;
    this.camMode = 0;
    this.camPos = new THREE.Vector3(); this.camLook = new THREE.Vector3();
    this.camPosT = new THREE.Vector3(); this.camLookT = new THREE.Vector3();
    this.buildObjects();
    // wind: prevailing onshore WNW breeze off the Pacific
    const ang = (-70 + (Math.random() - 0.5) * 50) * Math.PI / 180; // blowing toward ESE
    this.env = weather({ tempC: this.wet ? 12 : 16, humidity: this.wet ? 0.97 : 0.78, wind: { speed: this.settings.windMph * 0.44704, dir: [Math.cos(ang + Math.PI / 2), Math.sin(ang + Math.PI / 2)] } }); this.env.wet = !!this.wet;
  }

  buildObjects() {
    const ballGeo = new THREE.SphereGeometry(0.02134, 48, 32);
    const ballMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 });
    this.ball = new THREE.Mesh(ballGeo, ballMat);
    this.lastBallP = new THREE.Vector3();
    this.fx = new FX(this.scene, this.course, SEA_LEVEL);
    this.ball.castShadow = true;
    this.scene.add(this.ball);
    // far-visibility glow sprite for the ball in flight
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.7)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    this.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthWrite: false, transparent: true, sizeAttenuation: false }));
    this.glow.scale.set(0.009, 0.009, 1); this.glow.material.color.setRGB(0.85, 0.9, 1.0);
    this.scene.add(this.glow);
    // flagstick + flag + cup
    this.flag = new THREE.Group();
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.0064, 0.0064, 2.13, 12), new THREE.MeshStandardMaterial({ color: 0xf3f1e8, roughness: 0.35 }));
    stick.position.y = 1.065; stick.castShadow = true;
    const flagGeo = new THREE.PlaneGeometry(0.5, 0.35, 16, 8); flagGeo.translate(0.25, 0, 0);
    this.flagMat = new THREE.MeshStandardMaterial({ color: 0xf2c418, roughness: 0.75, side: THREE.DoubleSide });
    this.flagMat.onBeforeCompile = (sh) => {
      sh.uniforms.uT = this.flagT = { value: 0 };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;').replace('#include <begin_vertex>',
        `vec3 transformed = position; float a = position.x / 0.5; transformed.z += a * (0.06 * sin(uT * 7.0 - position.x * 9.0) + 0.03 * sin(uT * 13.0 - position.x * 17.0 + position.y * 5.0)); transformed.x *= 1.0 - 0.06 * a * (0.5 + 0.5 * sin(uT * 5.0));`);
    };
    const cloth = new THREE.Mesh(flagGeo, this.flagMat); cloth.position.y = 1.95; cloth.castShadow = true;
    this.flagCloth = cloth;
    // (the cup itself is drawn by holeDisc below; an old open cylinder here poked 2 cm above the turf as a white collar)
    this.flag.add(stick, cloth);
    this.scene.add(this.flag);
    // every other green has its flag in too (seen from tees, fairways and the flyover); shared geometry and materials
    this.otherFlags = this.course.holes.map((h) => {
      const f = new THREE.Group();
      const st = new THREE.Mesh(stick.geometry, stick.material); st.position.copy(stick.position); st.castShadow = true;
      const cl = new THREE.Mesh(flagGeo, this.flagMat); cl.position.copy(cloth.position); cl.castShadow = true;
      f.add(st, cl);
      f.position.set(h.pin[0], this.course.height(h.pin[0], h.pin[1]), h.pin[1]);
      this.scene.add(f);
      return f;
    });
    // hole "cut" disc drawn over the turf (dark), slightly above to avoid z-fight
    // The cup, ray-traced inside a disc on the turf: a 4.25 in (108 mm) hole with a 1 in soil collar above a white
    // liner, the flagstick standing on the floor, the sun reaching in past the rim, and darkening with depth.
    const cupMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.cupU = { uCup: { value: new THREE.Vector3() }, uSunL: { value: new THREE.Vector3(0.3, 0.8, 0.2) }, uStick: { value: 1 }, uBall: { value: new THREE.Vector4() } };
    cupMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.cupU);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCupW;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vCupW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform vec3 uCup; uniform vec3 uSunL; uniform float uStick; uniform vec4 uBall; varying vec3 vCupW;
float cupLight; vec3 cupAlb;
void cupTrace() {
  const float R = 0.054, FLOOR = -0.127, RS = 0.0064;
  vec3 p = vCupW - uCup; p.y = 0.0;
  vec3 d = normalize(vCupW - cameraPosition);
  float a = max(dot(d.xz, d.xz), 1e-6), b = dot(p.xz, d.xz), c = dot(p.xz, p.xz) - R * R;
  float t = (-b + sqrt(max(b * b - a * c, 0.0))) / a;           // exit through the wall (we start inside the rim)
  vec3 h = p + d * t; vec3 n = vec3(-h.x / R, 0.0, -h.z / R);
  float fl = 0.0;
  if (h.y < FLOOR) { t = FLOOR / d.y; h = p + d * t; n = vec3(0.0, 1.0, 0.0); fl = 1.0; }
  float dep = -h.y;
  vec3 alb = fl > 0.5 ? vec3(0.02, 0.016, 0.012) : mix(vec3(0.045, 0.03, 0.018), vec3(0.42, 0.42, 0.4), smoothstep(0.022, 0.027, dep));
  // the flagstick, centred, from the floor up
  if (uStick > 0.5) {
    float cs = dot(p.xz, p.xz) - RS * RS, dis = b * b - a * cs;
    if (dis > 0.0) { float ts = (-b - sqrt(dis)) / a; if (ts > 0.0 && ts < t) { t = ts; h = p + d * ts; n = normalize(vec3(h.x, 0.0, h.z)); dep = -h.y; alb = vec3(0.6, 0.6, 0.57); } }
  }
  // a holed ball
  if (uBall.w > 0.5) {
    vec3 oc = p - (uBall.xyz - uCup); float bb = dot(oc, d), cc = dot(oc, oc) - 0.02135 * 0.02135, db = bb * bb - cc;
    if (db > 0.0) { float tb = -bb - sqrt(db); if (tb > 0.0 && tb < t) { t = tb; h = p + d * tb; n = normalize(oc + d * tb); dep = max(-h.y, 0.0); alb = vec3(0.75, 0.75, 0.73); } }
  }
  // direct sun only where the rim does not shade the point; sky light falls off with depth
  vec3 L = normalize(uSunL);
  float tu = dep / max(L.y, 0.05); vec2 q = h.xz + L.xz * tu;
  float vis = smoothstep(R + 0.002, R - 0.004, length(q)) * step(0.0, dot(n, L));
  float sun = vis * max(dot(n, L), 0.0) / max(L.y, 0.2);
  // sky seen through the opening: a wall strip sees ~0.5(1 - d/sqrt(d^2 + 4R^2)) of it, the floor centre sin^2(atan(R/d));
  // plus a little bounce off the white liner
  float sv = R / sqrt(R * R + dep * dep);
  float amb = (fl > 0.5 ? sv * sv : 0.5 * (1.0 - dep / sqrt(dep * dep + 4.0 * R * R))) * 0.85 + 0.04;
  amb = mix(amb, 1.0, exp(-dep * 120.0));
  cupLight = 0.6 * min(sun, 1.6) + 0.4 * amb;
  cupAlb = alb;
}`).replace('#include <map_fragment>', '#include <map_fragment>\n  cupTrace(); diffuseColor.rgb = cupAlb;')
        .replace('#include <opaque_fragment>', 'outgoingLight *= cupLight;\n#include <opaque_fragment>');
    };
    this.holeDisc = new THREE.Mesh(new THREE.CircleGeometry(0.054, 40).rotateX(-Math.PI / 2), cupMat);
    this.holeDisc.receiveShadow = true;
    this.scene.add(this.holeDisc);
    // cup ring while putting: a thin white circle around the hole so it reads at any putt length (Dec 16)
    this.cupRing = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.235, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
    this.cupRing.renderOrder = 8; this.cupRing.visible = false;
    this.scene.add(this.cupRing);
    // aim marker: ring on the ground at the predicted landing point
    const ringGeo = new THREE.RingGeometry(0.8, 1.0, 64).rotateX(-Math.PI / 2);
    this.target = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0.95, depthTest: false }));
    this.target.renderOrder = 10;
    this.scene.add(this.target);
    const dotGeo = new THREE.CircleGeometry(0.18, 24).rotateX(-Math.PI / 2);
    this.targetDot = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0.95, depthTest: false }));
    this.targetDot.renderOrder = 10;
    this.scene.add(this.targetDot);
    // tracer + aim line
    this.tracerMat = new LineMaterial({ color: 0xffffff, linewidth: 3.0, transparent: true, opacity: 0.95, depthTest: true, worldUnits: false, vertexColors: true });
    this.tracer = new Line2(new LineGeometry(), this.tracerMat);
    this.tracer.frustumCulled = false; this.tracer.visible = false; this.tracer.renderOrder = 9;
    this.scene.add(this.tracer);
    // predicted flight: a solid bright arc drawn over the terrain, so it reads against sky, sea and fairway
    this.aimMat = new LineMaterial({ color: 0xfff6c8, linewidth: 3.2, transparent: true, opacity: 0.92, depthTest: false, worldUnits: false });
    this.aimLine = new Line2(new LineGeometry(), this.aimMat);
    this.aimLine.frustumCulled = false; this.aimLine.renderOrder = 9;
    this.scene.add(this.aimLine);
    this.rollMat = new LineMaterial({ color: 0xfff6c8, linewidth: 2.2, transparent: true, opacity: 0.8, dashed: true, dashSize: 0.9, gapSize: 0.9, depthTest: false, worldUnits: false });
    this.rollLine = new Line2(new LineGeometry(), this.rollMat);
    this.rollLine.frustumCulled = false; this.rollLine.renderOrder = 9; this.rollLine.visible = false;
    this.scene.add(this.rollLine);
    this.restDot = new THREE.Mesh(new THREE.CircleGeometry(0.32, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xfff6c8, transparent: true, opacity: 0.95, depthTest: false }));
    this.restDot.renderOrder = 10; this.restDot.visible = false;
    this.scene.add(this.restDot);
  }

  resize(w, h) { this.tracerMat.resolution.set(w, h); this.aimMat.resolution.set(w, h); this.rollMat.resolution.set(w, h); }

  // ---------------- hole flow ----------------
  startHole(n) {
    this.celeb = null;
    this.fx?.clear();
    this.holeIdx = n - 1;
    this.hole = this.course.holes[n - 1];
    this.strokes = 0;
    this.hud.teeSel = this.settings.tees;
    const teeI = Math.min(this.settings.tees, this.hole.tees.length - 1);
    const tee = this.hole.tees[teeI];
    const tp = this.safeTee(tee);
    this.ballPos = new THREE.Vector3(tp[0], this.course.height(tp[0], tp[1]) + 0.03, tp[1]);
    this.onTee = true;
    if (this.seats) this.teeUpSeats();
    const pin = this.hole.pin;
    this.pin = { x: pin[0], z: pin[1], y: this.course.height(pin[0], pin[1]) };
    this.flag.position.set(this.pin.x, this.pin.y, this.pin.z);
    this.holeDisc.position.set(this.pin.x, this.pin.y + 0.004, this.pin.z);
    this.cupU.uCup.value.set(this.pin.x, this.pin.y + 0.004, this.pin.z);
    this.flag.visible = true;
    this.otherFlags?.forEach((f, i) => { f.visible = i !== this.holeIdx; });
    this.aimAtPin();
    this.pickClub();
    this.caddieStart(true);
    this.previewDirty = true;
    this.state = 'aim';
    this.tracer.visible = false;
    this.hud.hideData();
    this.hud.flash(`Hole ${n}`, `Par ${this.hole.par} · ${this.yardsToPin()} yards`, 2600, 'good');
    this.snapCamera();
    if (this.settings.preview !== false && !this.noPreview) this.startPreview();
    this.updateHud();
  }

  // OSM tee points can sit on the outline (hole 18: on the seawall). Keep the ball, golfer and markers >= 3.5 m inside.
  safeTee(tee) {
    const P = tee.shape; if (!P || P.length < 3) return tee.pos;
    const inside = (x, z) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, zi] = P[i], [xj, zj] = P[j]; if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) c = !c; } return c; };
    const edgeD = (x, z) => { let m = 1e9; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [ax, az] = P[j], [bx, bz] = P[i]; const dx = bx - ax, dz = bz - az; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - ax - t * dx, z - az - t * dz)); } return m; };
    const [x0, z0] = tee.pos;
    if (inside(x0, z0) && edgeD(x0, z0) >= 3.5) return tee.pos;
    let best = null, bd = 1e9, deep = null, dd = -1;
    for (let gx = -25; gx <= 25; gx += 0.75) for (let gz = -25; gz <= 25; gz += 0.75) {
      const x = x0 + gx, z = z0 + gz; if (!inside(x, z)) continue;
      const e = edgeD(x, z), d = Math.hypot(gx, gz);
      if (e >= 3.5 && d < bd) { bd = d; best = [x, z]; }
      if (e > dd) { dd = e; deep = [x, z]; }
    }
    return best || deep || tee.pos;
  }
  yardsToPin() { return Math.round(Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z) / YD); }
  lie() {
    if (this.onTee) return 'tee';
    return this.course.surfaceName(this.ballPos.x, this.ballPos.z);
  }
  aimAtPin() {
    // aim at the pin, or along the hole line on a dogleg if the pin is out of range
    const toPin = new THREE.Vector2(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z);
    this.aimAngle = Math.atan2(toPin.y, toPin.x);
    const d = toPin.length();
    const best = expectedCarry(CLUBS[0], 1, this.player) * YD;
    if (d > best * 1.1 && this.hole.line.length > 2) {
      // aim at the hole line point at driving distance
      const L = this.hole.line;
      let bestP = null, bestErr = 1e9;
      for (let i = 0; i < L.length - 1; i++) for (let t = 0; t <= 1; t += 0.05) {
        const x = L[i][0] + (L[i + 1][0] - L[i][0]) * t, z = L[i][1] + (L[i + 1][1] - L[i][1]) * t;
        const dd = Math.hypot(x - this.ballPos.x, z - this.ballPos.z);
        const err = Math.abs(dd - Math.min(best * 0.95, d));
        const ahead = Math.hypot(x - this.pin.x, z - this.pin.z) < d;
        if (ahead && err < bestErr) { bestErr = err; bestP = [x, z]; }
      }
      if (bestP) this.aimAngle = Math.atan2(bestP[1] - this.ballPos.z, bestP[0] - this.ballPos.x);
    }
  }
  aimDir() { return [Math.cos(this.aimAngle), Math.sin(this.aimAngle)]; }
  // slope of the stance in degrees: along = uphill toward the target (+), side = ball above the feet (+, RH golfer)
  lieSlope() {
    const a = this.aimDir(), b = this.ballPos, h = (x, z) => this.course.height(x, z), e = 0.6;
    const along = Math.atan2(h(b.x + a[0] * e, b.z + a[1] * e) - h(b.x - a[0] * e, b.z - a[1] * e), 2 * e) * 180 / Math.PI;
    const rx = -a[1], rz = a[0];
    const side = Math.atan2(h(b.x + rx * e, b.z + rz * e) - h(b.x - rx * e, b.z - rz * e), 2 * e) * 180 / Math.PI;
    return { along, side };
  }

  pickClub() {
    const lie = this.lie();
    const d = Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z);
    if (lie === 'green' || (lie === 'fringe' && d < 25)) { this.clubIdx = CLUBS.length - 1; this.power = Math.min(1, this.puttPowerFor(d)); return; }
    let idx = CLUBS.length - 2;
    for (let i = 0; i < CLUBS.length - 1; i++) {
      if (CLUBS[i].id === 'DR' && !this.onTee) continue;
      if (expectedCarry(CLUBS[i], 1, this.player) * YD <= d * 1.02) { idx = i; break; }
    }
    this.clubIdx = idx;
    this.power = 1;
  }
  puttPowerFor(d) { return Math.sqrt(2 * 0.515 * (this.env?.wet ? 1.15 : 1) * d) / 9.0; }
  // Putting bar (Graham, Dec 16: 'putting still feels super weird and terrible'). The bar used to span the putter's
  // whole range (~250 ft), so a 20 ft putt was a tap in its first fifth. Now it is scaled to each putt and reads in
  // feet of roll on a flat green: linear in distance, the mark near two thirds, uphill putts get a longer scale.
  puttMax() {
    if (this.puttMaxFix && this.club().putter) return this.puttMaxFix;
    const d = Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z);
    const rise = (this.pin.y - this.ballPos.y) || 0;
    const deff = Math.max(d * 0.45, d + 19 * rise);   // climbing h metres costs ~h*g/decel of flat roll
    const want = deff * 1.5 / FT;
    return this.puttLadder(want);
  }
  puttLadder(ft) {
    const ladder = [1.5, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 25, 30, 40, 50, 60, 75, 90, 110, 130, 160, 200, 250];
    return (ladder.find(f => f >= ft) || 250) * FT;
  }
  puttFromBar(b) { return this.puttPowerFor(Math.max(0, b) * this.puttMax()); }
  puttToBar(p) { return Math.pow(p * 9.0, 2) / (2 * 0.515 * (this.env?.wet ? 1.15 : 1)) / this.puttMax(); }
  // putter backswing size follows the putt length, not just the bar position
  puttSwingScale() { return THREE.MathUtils.clamp(Math.sqrt(this.puttMax() / 15), 0.35, 1.15); }
  club() { return CLUBS[this.clubIdx]; }

  updateHud() {
    const h = this.hole;
    const toPar = (this.seat()?.scores || this.scores).reduce((a, s, i) => a + (s == null ? 0 : s - this.course.holes[i].par), 0);   // the golfer whose turn it is
    const teeY = h.tees[Math.min(this.settings.tees, h.tees.length - 1)]?.yards;
    let ctp = null;
    if (this.ctp) { const ok = this.ctp.res.filter(x => x != null); ctp = { ball: Math.min(this.ctp.balls, this.ctp.res.length + 1), of: this.ctp.balls, best: ok.length ? ftIn(Math.min(...ok)).replace(' in', '"').replace(' ft ', "' ").replace(' ft', "'") : '–' }; }
    this.hud.setHole(h, (this.seat()?.scores || this.scores)[this.holeIdx] != null ? this.strokes : this.strokes + 1, toPar, teeY || h.yards.blue || this.yardsToPin(), this.seats?.length > 1 ? this.seat().name : null, ctp);
    const lie = this.lie();
    const club = this.club();
    this.hud.setClub(club, Math.round(expectedCarry(club, this.power || 1, this.player)), { name: LIE_NAMES[lie] || lie, cls: lie }, this.shape, this.spinAdj);
    const dElev = (this.pin.y - this.ballPos.y);
    const d = Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z);
    const plays = Math.round((d + dElev * 1.0) / YD);
    if (club.putter) this.hud.setDist(0, dElev / 0.0254, 0, true, (d / FT).toFixed(d < 3 ? 1 : 0));
    else this.hud.setDist(this.yardsToPin(), dElev / FT, plays, false);
    // wind relative to camera view
    const w = this.env.wind;
    const camF = new THREE.Vector3(); this.camera.getWorldDirection(camF);
    const camAng = Math.atan2(camF.z, camF.x), windAng = Math.atan2(w.dir[1], w.dir[0]);
    this.hud.setWind(w.speed / 0.44704, (windAng - camAng) * 180 / Math.PI + 90, `${Math.round(this.env.tempC * 9 / 5 + 32)}°F${this.env.wet ? ' · WET' : ''}`);
  }

  // ---------------- input ----------------
  key(code, down) {
    if (!down) return;
    if (this.state === 'card') {
      if (code === 'Space' || code === 'Enter') this.nextHole();
      // watch the holing shot again from the scorecard, then come back to it
      else if (code === 'KeyV' && this.replayShot && this.replayShot.hole === this.holeIdx) { this.hud.scorecard(null, null, false); this.startReplay(true); }
      return;
    }
    if (this.state === 'preview') { this.endPreview(); return; }
    if (this.state === 'replay') { this.endReplay(); return; }
    if (code === 'KeyV' && this.state === 'aim' && this.replayShot && this.replayShot.hole === this.holeIdx) { this.startReplay(); return; }
    if (code === 'KeyM' && this.undo && (this.state === 'aim' || this.state === 'rest')) {
      // mulligan: replay the last shot from where it was played, stroke not counted
      clearTimeout(this.restTimer);
      Object.assign(this, { strokes: this.undo.strokes, onTee: this.undo.onTee });
      this.ballPos.copy(this.undo.pos);
      this.undo = null; this.state = 'rest'; this.nextShot();
      this.hud.note('Mulligan');
      return;
    }
    if (this.state === 'aim' || this.state === 'swing') {
      if (code === 'Space' || code === 'Enter' || code === 'Mouse') return this.swingPress();
    }
    // Space after the shot: fast-forward a ball still moving, skip the wait once it has stopped
    if ((code === 'Space' || code === 'Enter') && !this.ctp) {
      if (this.state === 'flight' && performance.now() - (this.flightAt || 0) > 700) { this.ffwd = true; return; }
      if (this.state === 'rest' && this.restTimer && this.restReady) { clearTimeout(this.restTimer); this.restTimer = null; this.restReady = false; this.hud.banner.className = 'banner'; this.seats ? this.nextTurn() : this.nextShot(); return; }
      if (this.state === 'holed' && this.holedSkip) { this.holedSkip(); return; }
    }
    if (this.state !== 'aim') return;
    const fine = 0.0035;
    switch (code) {
      case 'KeyA': case 'ArrowLeft': this.aimAngle -= fine * (this.club().putter ? 0.4 : 1) * 3; break;
      case 'KeyD': case 'ArrowRight': this.aimAngle += fine * (this.club().putter ? 0.4 : 1) * 3; break;
      case 'KeyW': case 'ArrowUp': this.clubIdx = Math.max(0, this.clubIdx - 1); if (this.club().id === 'DR' && !this.onTee) this.clubIdx = 1; this.power = this.club().putter ? this.power : 1; break;
      case 'KeyS': case 'ArrowDown': this.clubIdx = Math.min(CLUBS.length - 1, this.clubIdx + 1); if (this.club().putter) this.power = Math.min(1, this.puttPowerFor(Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z))); else this.power = 1; break;
      case 'KeyQ': this.shape = Math.max(-1, this.shape - 1); break;
      case 'KeyE': this.shape = Math.min(1, this.shape + 1); break;
      case 'KeyR': this.spinAdj = Math.min(1, this.spinAdj + 1); break;
      case 'KeyF': this.spinAdj = Math.max(-1, this.spinAdj - 1); break;
      case 'KeyC': this.camMode = (this.camMode + 1) % 3; break;
      case 'Tab': this.camMode = this.camMode === 3 ? 0 : 3; break;
      case 'KeyP': this.aimAtPin(); break;
    }
    if (/^(Key[ADWSQERFP]|Arrow)/.test(code)) this.caddieStart(false);
    this.previewDirty = true;
    this.updateHud();
  }
  mouseAim(dx) { if (this.state === 'aim') { this.aimAngle += dx * 0.0012 * (this.club().putter ? 0.35 : 1); this.previewDirty = true; this.caddieStart(false); } }

  swingPress() {
    const m = this.meter;
    // two taps: the first starts the power bar (it rises and falls until the second), the second sets the power and
    // hits. Over 100 % is an overswing: up to 110 % it pushes the ball right, the price of the extra yards.
    if (this.state === 'aim') { this.hud.hideData(); this.state = 'swing'; m.phase = 'back'; m.pos = 0; m.dir = 1; m.t = 0; this.audio?.play('tick'); return; }
    if (m.phase === 'back') {
      m.power = Math.max(0.05, Math.min(1.1, m.pos)); m.phase = 'idle';
      let err = m.power > 1 ? (m.power - 1) / 0.1 : 0;
      if (this.club().putter) {
        // bar position -> putter power; the caddie's mark is compared on the bar (feet), then converted
        const bar = Math.max(0.02, Math.min(1.1, m.pos)), s = this.caddie?.sweet;
        err = bar > 1 ? (bar - 1) / 0.1 : 0;
        let b = bar;
        if (this.assist() && s != null) {
          const sb = this.puttToBar(s);
          // GL-style: the mark is a target, not a magnet (Graham, Dec 16: 'a little bit too easy ... approach shots
          // and putting'): only a tap right on it is Perfect, and most of a miss counts
          if (Math.abs(bar - sb) <= 0.025) { b = sb; err = 0; this.hud.note?.('Perfect'); }
          else { b = sb + (bar - sb) * 0.85; err *= 0.6; }
        }
        m.power = this.puttFromBar(b);
        this.caddieSweet(null);
        this.audio?.play('tick');
        this.hit(m.power, err);
        return;
      }
      if (this.assist()) {
        err *= 0.4;
        // caddie help: a tap near the green mark counts as right on it
        // wide snap for putts and short chips, where the feel is hardest
        const near = this.approach();
        const s = this.caddie?.sweet, tol = near ? 0.035 : 0.07;
        if (s != null && Math.abs(m.power - s) <= tol) { m.power = s; err = 0; this.hud.note?.('Perfect'); }
        // outside it the miss is softened: only part of the gap to the mark counts (most on putts and short chips)
        else if (s != null) m.power = Math.max(0.05, s + (m.power - s) * (near ? 0.85 : 0.6));
      }
      this.caddieSweet(null);
      this.audio?.play('tick');
      this.hit(m.power, err);
    }
  }

  meterLabels() {
    if (!this.hud.meterLabels) return;
    if (this.club().putter) { const mx = Math.round(this.puttMax() / FT); this.hud.meterLabels(['0', `${Math.round(mx / 2)} ft`, `${mx} ft`], true); }
    else this.hud.meterLabels(['0', '50', '100'], false);
  }
  tickMeter(dt) {
    const m = this.meter;
    const club = this.club();
    const speed = (club.putter ? 0.75 : 0.95) * (this.assist() ? (club.putter || this.approach() ? 0.85 : 0.72) : 1); // meter units / s (slower with caddie help)
    if (m.phase === 'back') {
      if (m.hold > 0) m.hold -= dt;   // a short hold at the top so a slightly late tap still gets a full swing
      else m.pos += dt * speed * (m.dir || 1);
      if (m.pos >= 1.1 && m.dir !== -1) { m.pos = 1.1; m.dir = -1; m.hold = 0.3; }
      else if (m.pos <= 0) { m.pos = 0; m.dir = 1; }
    }
    this.hud.meterState(m);
    this.meterLabels();
  }

  // ---------------- shot ----------------
  hit(power, err) {
    this.undo = { pos: this.ballPos.clone(), strokes: this.strokes, onTee: this.onTee };
    this.hitLie = this.lie(); this.hitPutter = !!this.club().putter;
    const club = this.club();
    const lie = this.lie();
    let p = power;
    if (club.putter) p = power * (this.puttScale || 1);
    const launch = launchFor(club, { power: p, err: err * (club.putter ? 0.35 : 1), shape: this.shape, spinAdj: this.spinAdj, slope: this.onTee ? null : this.lieSlope() }, lie, this.player);
    const start = [this.ballPos.x, this.ballPos.y - 0.021, this.ballPos.z];
    if (this.onTee && !club.putter) start[1] += 0.03;
    const res = simulateShot(this.course, start, this.aimDir(), launch, this.env, { pin: this.pin, flagIn: !club.putter, seaLevel: SEA_LEVEL, trees: this.treeCollider });
    this.shot = res; this.shotT = 0;
    this.shotStart = new THREE.Vector3(...start);
    this.inSand = false;
    // impact effects: sand from a bunker, turf and a divot from irons/wedges off the short grass, clippings from rough
    if (!club.putter) {
      const d = this.aimDir(), bp = [this.ballPos.x, this.ballPos.y - 0.021, this.ballPos.z];
      const ironish = /^\d+i$|^[A-Z]W$/.test(club.id);
      if (lie === 'bunker') this.fx.sand(bp, d, power);
      else if (ironish && ['fairway', 'firstcut', 'fringe', 'tee'].includes(lie)) this.fx.turf(bp, d, power, lie !== 'fringe');
      else if (lie === 'rough') this.fx.turf(bp, d, power * 0.7, false);
    }
    this.strokes++;
    this.state = 'flight'; this.ffwd = false; this.flightAt = performance.now();
    this.flightCam = { cut: false }; this.flightFov = 0;
    this.audio?.play(club.putter ? 'putt' : /^(DR|3W|5W|HY)$/.test(club.id) ? 'drive' : 'iron', Math.min(1, power));
    this.tracer.visible = !club.putter && this.settings.tracer !== false;
    this.trPts = []; this.trDone = false;
    this.target.visible = this.targetDot.visible = this.aimLine.visible = this.rollLine.visible = this.restDot.visible = false;
    this.hud.hideData();
    this.lastLaunch = launch;
    this.shapeAtHit = this.shape;
    this.shape = 0; this.spinAdj = 0;
  }

  // Caddie / AI: search power and aim with the real physics (zero wind error on the simulation), return the best plan.
  planShot() {
    const club = this.club();
    const lie = this.lie();
    const start = [this.ballPos.x, this.ballPos.y - 0.021 + (this.onTee && !club.putter ? 0.03 : 0), this.ballPos.z];
    const a0 = this.aimAngle;
    const toPin = Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z);
    let best = null;
    const powers = club.putter ? [0.6, 0.75, 0.85, 0.95, 1.0, 1.05, 1.15, 1.3, 1.5].map(k => Math.min(1.1, this.puttPowerFor(toPin) * k)) : [1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.62, 0.55, 0.47, 0.4, 0.33, 0.26];
    const aims = club.putter ? [-0.03, -0.015, -0.007, 0, 0.007, 0.015, 0.03] : [-0.06, -0.03, 0, 0.03, 0.06];
    for (const pw of powers) for (const da of aims) {
      const ang = a0 + da;
      let p = pw; if (club.putter) p = pw * (this.puttScale || 1);
      const L = launchFor(club, { power: p, err: 0, shape: 0, spinAdj: 0, slope: this.onTee ? null : this.lieSlope() }, lie, this.player);
      const r = simulateShot(this.course, start, [Math.cos(ang), Math.sin(ang)], L, this.env, { pin: this.pin, flagIn: !club.putter, seaLevel: SEA_LEVEL, trees: this.treeCollider });
      const rp = r.rest.p;
      const dpin = Math.hypot(this.pin.x - rp[0], this.pin.z - rp[2]);
      const surf = r.rest.penalty ? 'pen' : this.course.surfaceName(rp[0], rp[2]);
      const pen = { pen: 400, bunker: 25, trees: 40, rough: 8, beach: 60, rock: 80, oob: 400, urban: 300, firstcut: 2, hazard: 200 }[surf] || 0;
      const score = r.rest.holed ? -1 : dpin + pen + (club.putter ? 0 : Math.max(0, dpin - toPin) * 0);
      if (!best || score < best.score) best = { score, power: pw, ang, dpin, surf };
    }
    return best;
  }
  // approach: a shot into the green from inside ~150 yds (help is lighter there, Dec 16)
  approach() { return !this.club().putter && !!this.pin && Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z) < 137; }
  assist() { return this.settings.assist !== false && !this.ctp; }
  // ---- caddie help: finds club, aim and power with the real physics, a few simulations per frame so nothing stalls.
  // full = new shot: try neighbouring clubs and aims, then set them; otherwise only the power for the player's choice.
  caddieStart(full) {
    if (!this.assist() || !this.pin || !this.ballPos) { this.caddie = null; this.caddieSweet(null); return; }
    const keep = this.caddie && !full && this.caddie.full && !this.caddie.done ? false : true;
    this.caddie = { job: this.caddieJob(full), full, done: false, sweet: null };
    this.puttMaxFix = null;
    if (keep) this.caddieSweet(null);
  }
  evalShot(club, pw, ang, start, lie, slope) {
    // putts: score the plan over a slightly firmer/softer and left/right stroke too, so the caddie picks the line
    // through the middle of the cup at a speed that drops, not one that just catches the lip ('Perfect' putts lipped out)
    if (club.putter && !this._evalInner) {
      this._evalInner = true;
      let t = 0;
      for (const [k, da] of [[1, 0], [1.03, 0.0035], [0.97, -0.0035], [1.015, -0.0045], [0.985, 0.0045]]) t += this.evalShot(club, pw * k, ang + da, start, lie, slope);
      this._evalInner = false;
      return t / 5;
    }
    const L = launchFor(club, { power: club.putter ? pw * (this.puttScale || 1) : pw, err: 0, shape: this.shape, spinAdj: this.spinAdj, slope }, lie, this.player, () => 0.5);
    // deterministic and cautious: average bounces, and tree canopies that stop the ball 15 %+ of the time count as a hit
    // (a random bounce per test let a lucky sample pick a risky plan; real shots keep their randomness)
    const tc = this.treeCollider, trees = tc ? (st, _r) => tc(st, () => 0.15) : undefined;
    const r = simulateShot(this.course, start, [Math.cos(ang), Math.sin(ang)], L, this.env, { pin: this.pin, flagIn: !club.putter, seaLevel: SEA_LEVEL, trees, rng: () => 0.5 });
    const rp = r.rest.p, dpin = Math.hypot(this.pin.x - rp[0], this.pin.z - rp[2]);
    const surf = r.rest.penalty ? 'pen' : this.course.surfaceName(rp[0], rp[2]);
    const pen = { pen: 400, bunker: 25, trees: 40, rough: 8, beach: 60, rock: 80, oob: 400, urban: 300, firstcut: 2, hazard: 200 }[surf] || 0;
    return r.rest.holed ? -1 : dpin + pen;
  }
  *caddieJob(full) {
    const lie = this.lie(), slope = this.onTee ? null : this.lieSlope();
    const base = this.clubIdx, putt = this.club().putter;
    const toPin = Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z);
    // putts read the break from the hole's direction: a sidehill putt can need 0.15 rad+ of borrow (hole 17)
    const a0 = putt && full ? Math.atan2(this.pin.z - this.ballPos.z, this.pin.x - this.ballPos.x) : this.aimAngle;
    const cands = full && !putt ? [base - 1, base, base + 1, base + 2].filter(i => i >= 0 && i < CLUBS.length - 1 && !(CLUBS[i].id === 'DR' && !this.onTee)) : [base];
    let best = null;
    const all = [];
    for (const ci of cands) {
      const club = CLUBS[ci];
      const start = [this.ballPos.x, this.ballPos.y - 0.021 + (this.onTee && !club.putter ? 0.03 : 0), this.ballPos.z];
      // putts: the borrow angle needed shrinks with length (0.36 rad at 2 m, ~0.1 at 25 m): 19 aims across that range
      const aimR = club.putter ? THREE.MathUtils.clamp(0.5 / Math.sqrt(Math.max(toPin, 1)), 0.08, 0.36) : 0;
      const aims = !full ? [0] : club.putter ? Array.from({ length: 19 }, (_, i) => -aimR + i * aimR / 9) : [-0.035, 0, 0.035];
      // putts: never plan one to die short at the lip (the mark sat at 2 % of the bar on tap-ins), never past the bar
      const powers = club.putter ? [0.75, 0.85, 0.95, 1.05, 1.15, 1.3, 1.5, 1.75, 2.0].map(k => Math.min(1, this.puttFromBar(1.0), this.puttPowerFor(toPin) * k)) : [1, 0.94, 0.88, 0.82, 0.76, 0.7, 0.62, 0.55, 0.47, 0.4, 0.33, 0.26, 0.2];
      for (const pw of powers) for (const da of aims) {
        // putts: a quick nominal scan first; the best few are then scored over stroke variations (below)
        if (club.putter) this._evalInner = true;
        const score = this.evalShot(club, pw, a0 + da, start, lie, slope);
        this._evalInner = false;
        all.push({ score, power: pw, ang: a0 + da, ci, start });
        if (!best || score < best.score - (ci === base ? 0 : 0.5)) best = { score, power: pw, ang: a0 + da, ci, start };
        yield;
      }
    }
    // full shots: a 'perfect' tap is still a real swing (lie spread, a little timing): re-test the best plans with the
    // strike slightly off and keep the one whose worst case is still good, so the green mark never means 'just
    // carries the chasm' (Dec 12, hole 8: a Perfect 8 iron went into the Pacific)
    // putts: re-score the best dozen nominal plans over stroke variations; keep the one that drops most reliably
    if (putt && full && all.length) {
      all.sort((a, b) => a.score - b.score);
      const top = all.slice(0, 12);
      for (const c of top) { c.robust = this.evalShot(CLUBS[c.ci], c.power, c.ang, c.start, lie, slope); yield; }
      top.sort((a, b) => a.robust - b.robust);
      best = { ...top[0], score: top[0].robust };
    }
    if (!putt && toPin >= 55) {
      const robust = function* (c) {
        let worst = c.score;
        for (const [kp, da] of [[1.03, 0], [0.97, 0], [1, 0.012], [1, -0.012]]) {
          const sc = this.evalShot(CLUBS[c.ci], Math.min(1, c.power * kp), c.ang + da, c.start, lie, slope);
          worst = Math.max(worst, sc); yield;
        }
        c.robust = 0.5 * c.score + 0.5 * worst;
      }.bind(this);
      all.sort((a, b) => a.score - b.score);
      const top = all.slice(0, 6);
      for (const c of top) yield* robust(c);
      top.sort((a, b) => a.robust - b.robust);
      best = top[0];
    }
    // fine-tune: coordinate descent on power and aim with shrinking steps (the coarse grid alone left 'perfect'
    // putts 2 ft out: Dec 12 playsheet, 13 ft -> 1.9 ft). Putts and chips also search aim; full shots power only.
    const club = CLUBS[best.ci], short = club.putter || toPin < 55;
    let sp = club.putter ? 0.012 : 0.015, sa = short && full ? 0.006 : 0;
    for (let it = 0; it < (short ? 12 : 0) && best.score > -1; it++) {
      let moved = false;
      for (const [dp, da] of [[sp, 0], [-sp, 0], [0, sa], [0, -sa]]) {
        if (!dp && !da) continue;
        const pw = club.putter ? Math.max(this.puttPowerFor(toPin) * 0.75, Math.min(1, this.puttFromBar(1.0), best.power + dp)) : Math.max(0.05, Math.min(1, best.power + dp)), ang = best.ang + da;
        const score = this.evalShot(club, pw, ang, best.start, lie, slope);
        if (score < best.score) { best = { ...best, score, power: pw, ang }; moved = true; }
        yield;
      }
      if (!moved) { sp *= 0.5; sa *= 0.5; }
    }
    return best;
  }
  runCaddie() {
    const c = this.caddie;
    if (!c || c.done || !(this.state === 'aim' || this.state === 'preview')) return;
    const t0 = performance.now();
    while (performance.now() - t0 < 8) {
      const r = c.job.next();
      if (!r.done) continue;
      c.done = true;
      const b = r.value;
      if (!b) return;
      if (c.full) { this.clubIdx = b.ci; this.aimAngle = b.ang; this.previewDirty = true; this.updateHud(); }
      c.sweet = b.power; c.score = b.score;
      // putts: scale the bar to the planned roll so the mark always sits near two thirds (tap-ins had it at 2 %)
      if (CLUBS[b.ci ?? this.clubIdx]?.putter) { this.puttMaxFix = null; const flat = this.puttToBar(b.power) * this.puttMax(); this.puttMaxFix = this.puttLadder(flat / 0.7 / FT); }
      this.caddieSweet(b.power);
      this.previewDirty = true;   // the preview shows the planned (green mark) shot
      return;
    }
  }
  // where the green mark sits on the bar (putts: in the bar's feet scale)
  sweetBar() { const v = this.caddie?.sweet; return v == null ? null : this.club().putter ? Math.min(1.1, this.puttToBar(v)) : v; }
  caddieSweet(v) { this.hud.sweetAt?.(v != null && this.club().putter ? Math.min(1.1, this.puttToBar(v)) : v); }

  autoShot(skill = 0.0) {
    // try the caddie's club and its neighbours; keep the best plan
    const base = this.clubIdx;
    let b = null, bi = base;
    const cands = this.club().putter ? [base] : [base - 1, base, base + 1, base + 2, base + 3].filter(i => i >= 0 && i < CLUBS.length - 1 && !(CLUBS[i].id === 'DR' && !this.onTee));
    for (const i of cands) { this.clubIdx = i; const p = this.planShot(); if (!b || p.score < b.score - 0.5) { b = p; bi = i; } }
    this.clubIdx = bi;
    this.aimAngle = b.ang;
    this.hit(b.power, (Math.random() - 0.5) * 2 * skill);
    return b;
  }

  sampleAt(t) {
    const S = this.shot.samples;
    let lo = 0, hi = S.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (S[mid].t < t) lo = mid; else hi = mid; }
    const a = S[lo], b = S[hi];
    const f = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
    return { p: [a.p[0] + (b.p[0] - a.p[0]) * f, a.p[1] + (b.p[1] - a.p[1]) * f, a.p[2] + (b.p[2] - a.p[2]) * f], v: b.v, mode: b.mode };
  }

  tickShot(dt) {
    const sh = this.shot;
    // Space while the ball is still going: fast-forward it (x3) to where it stops (Dec 15: no dead time)
    const speedUp = this.ffwd && this.state === 'flight' ? 3 : 1;
    this.shotT += dt * speedUp;
    const s = this.sampleAt(this.shotT);
    this.ball.position.set(s.p[0], s.p[1], s.p[2]);
    // rolling without slipping on the ground: turn the ball by distance / radius about the horizontal axis
    if (s.mode !== 'flight') {
      const dx = s.p[0] - this.lastBallP.x, dz = s.p[2] - this.lastBallP.z, dl = Math.hypot(dx, dz);
      if (dl > 1e-5 && dl < 2) this.ball.rotateOnWorldAxis(new THREE.Vector3(dz / dl, 0, -dx / dl), dl / 0.02134);
    }
    this.lastBallP.set(s.p[0], s.p[1], s.p[2]);
    // events (sounds)
    for (const ev of sh.events) {
      if (!ev.done && ev.t <= this.shotT) {
        ev.done = true;
        if (ev.type === 'bounce' && ev.speed > 1.5) this.audio?.play('land', Math.min(1, ev.speed / 15), ev.surf);
        if (ev.type === 'bounce' && this.env.wet && ev.speed > 3 && ['fairway', 'rough', 'green', 'fringe', 'firstcut', 'tee', 'oob', 'trees', 'hazard'].includes(ev.surf)) {
          const S = this.shot.samples, k = S.findIndex(q => q.t >= ev.t), q0 = S[Math.max(0, k - 1)], q1 = S[Math.max(0, k)];
          const dx = q1.p[0] - q0.p[0], dz = q1.p[2] - q0.p[2], l = Math.hypot(dx, dz) || 1;
          this.fx.wetSpray(ev.p, [dx / l, dz / l], ev.speed);
        }
        if (ev.type === 'splash') { this.audio?.play('splash'); this.fx.splash(ev.p, typeof s.v === 'number' ? s.v : Array.isArray(s.v) ? Math.hypot(...s.v) : 15); }
        if (ev.type === 'bounce' && ev.surf === 'bunker' && !this.inSand) {
          this.inSand = true;
          const S = this.shot.samples, k = S.findIndex(q => q.t >= ev.t), q0 = S[Math.max(0, k - 1)], q1 = S[Math.max(0, k)];
          let dx = q1.p[0] - q0.p[0], dz = q1.p[2] - q0.p[2]; const l = Math.hypot(dx, dz) || 1;
          this.fx.sand(ev.p, [dx / l, dz / l], 0.5, true);
        }
        if (ev.type === 'holed') this.audio?.play('cup');
        if (ev.type === 'lip') this.audio?.play('lip');
        if (ev.type === 'branch' || ev.type === 'trunk') this.audio?.play('land', 0.6, 'tree');
      }
    }
    // tracer during flight
    if (s.mode !== 'flight' && this.trPts.length > 2) this.trDone = true;   // broadcast tracers end at the first landing
    if (this.tracer.visible && s.mode === 'flight' && !this.trDone) {
      const last = this.trPts[this.trPts.length - 1];
      if (!last || Math.hypot(last[0] - s.p[0], last[1] - s.p[1], last[2] - s.p[2]) > 0.6) {
        this.trPts.push([...s.p]);
        if (this.trPts.length > 1) {
          const pos = [], col = [];
          const n = this.trPts.length;
          this.trPts.forEach((p, i) => { pos.push(...p); const f = i / Math.max(1, n - 1); col.push(1, 1 - 0.25 * f, 1 - 0.55 * f); });
          const g = new LineGeometry(); g.setPositions(pos); g.setColors(col);
          this.tracer.geometry.dispose(); this.tracer.geometry = g;
        }
      }
    }
    if (this.shotT >= sh.time) { if (this.state === 'replay') this.endReplay(); else this.finishShot(); }
  }

  // ---------------- replay ----------------
  // V at address: watch the last shot on this hole again through the same broadcast cameras, from a low
  // down-the-line angle at the start; any key skips. The ball, tracer, sounds and impact effects replay; scoring does not.
  startReplay(fromCard = false) {
    const R = this.replayShot;
    this.replay = { saved: this.ballPos.clone(), club: this.clubIdx, fromCard, ballVis: this.ball.visible };
    this.ball.visible = true;
    this.shot = R.sh; this.shotStart = R.start.clone(); this.shotT = -0.5;
    for (const ev of R.sh.events) ev.done = false;
    this.lastBallP.copy(R.start); this.inSand = false;
    this.flightCam = { cut: false }; this.flightFov = 0; this.replayPutt = R.putter;
    const d = R.dir, side = 0.7;
    const cx = R.start.x - d[0] * (R.putter ? 2.4 : 6.5) - d[1] * side * (R.putter ? 0.3 : 3.2);
    const cz = R.start.z - d[1] * (R.putter ? 2.4 : 6.5) + d[0] * side * (R.putter ? 0.3 : 3.2);
    this.camPos.set(cx, Math.max(this.course.height(cx, cz), R.start.y) + (R.putter ? 0.7 : 1.6), cz);
    if (R.putter) {
      // as at address on the green: look down the line at the ground part-way to where the putt finished
      const rp = R.sh.rest.p, len = Math.hypot(rp[0] - R.start.x, rp[2] - R.start.z), ah = Math.min(12, Math.max(3, len * 0.6));
      const lx = R.start.x + d[0] * ah, lz = R.start.z + d[1] * ah;
      this.camLook.set(lx, this.course.height(lx, lz), lz);
    } else this.camLook.set(R.start.x + d[0] * 20, R.start.y + 1.5, R.start.z + d[1] * 20);
    this.camera.fov = R.putter ? 30 : 50;
    this.ball.position.copy(R.start);
    // the live shot's finished tracer is still in the line geometry: keep it hidden until the replay draws its own
    this.tracer.visible = false; this.replayTracer = !R.putter && this.settings.tracer !== false;
    this.trPts = []; this.trDone = false;
    this.target.visible = this.targetDot.visible = this.aimLine.visible = this.rollLine.visible = this.restDot.visible = false;
    if (this.greenRead) this.greenRead.visible = false;
    this.hud.hideData?.();
    this.hud.replay?.(true); this.hud.dip?.(320);
    this.state = 'replay';
  }
  endReplay() {
    if (this.state !== 'replay') return;
    this.hud.replay?.(false); this.hud.dip?.(320);
    this.tracer.visible = false; this.replayPutt = undefined;
    this.ballPos.copy(this.replay.saved); this.ball.position.copy(this.ballPos);
    if (this.replay.fromCard) {
      this.ball.visible = this.replay.ballVis;
      this.state = 'card'; this.hud.scorecard(this.course.holes, this.scores, true, this.seats, undefined, this.fieldBoard());
      return;
    }
    this.state = 'aim';
    this.previewDirty = true;
    this.snapCamera();
    this.camera.fov = 50; this.camera.updateProjectionMatrix();
  }

  // per-hole stats for the current golfer: fairway in regulation (par 4/5 tee shots), green in regulation, putts
  statShot(restLie, holed, penalty) {
    const st = this.seat(); if (!st) return;
    st.stats = st.stats || [];
    const h = this.holeIdx, par = this.hole.par;
    const S = st.stats[h] || (st.stats[h] = { fw: null, gir: false, putts: 0 });
    if (this.hitPutter && this.hitLie === 'green') S.putts++;
    if (this.strokes === 1 && par >= 4 && this.hitLie === 'tee') S.fw = !penalty && (restLie === 'fairway' || restLie === 'green' || holed);
    if (!penalty && (restLie === 'green' || holed) && this.strokes <= par - 2) S.gir = true;
  }

  finishShot() {
    const sh = this.shot;
    const r = sh.rest;
    {
      const dx = (sh.land || r.p)[0] - this.shotStart.x, dz = (sh.land || r.p)[2] - this.shotStart.z, dl = Math.hypot(dx, dz) || 1;
      this.replayShot = { sh, start: this.shotStart.clone(), hole: this.holeIdx, putter: !!this.club().putter, dir: [dx / dl, dz / dl] };
    }
    this.state = 'rest';
    const club = this.club();
    // shot data panel
    if (!club.putter) {
      const L = sh.launch;
      this.hud.showData([
        ['BALL SPEED', (L.ballSpeed / MPH).toFixed(1), ' MPH'], ['LAUNCH', L.launch.toFixed(1), '°'],
        ['SPIN', Math.round(L.spin).toLocaleString(), ' RPM'], ['SPIN AXIS', `${L.axis >= 0 ? 'R' : 'L'} ${Math.abs(L.axis).toFixed(1)}`, '°'],
        ['CARRY', (sh.carry / YD).toFixed(0), ' YDS'], ['TOTAL', (sh.total / YD).toFixed(0), ' YDS'],
        ['APEX', (sh.apex / FT).toFixed(0), ' FT'], ['LAND', (sh.landAngle || 0).toFixed(0), '°'],
      ]);
    }
    if (this.ctp) { this.ctpShot(sh, r); return; }
    const prev = this.ballPos.clone();
    let msg = null, sub = '', cls = 'good', delay = 2200;
    // no gimmes (Graham, Dec 12: 'too easy ... I don't like that'): every putt is holed for real
    if (r.holed) {
      this.statShot('green', true, false);
      const s = this.strokes, d = s - this.hole.par;
      const names = { '-3': 'Albatross', '-2': 'Eagle', '-1': 'Birdie', '0': 'Par', '1': 'Bogey', '2': 'Double Bogey', '3': 'Triple Bogey' };
      msg = s === 1 ? 'Hole in One' : (names[d] || `${d > 0 ? '+' : ''}${d}`);
      sub = `${s} stroke${s > 1 ? 's' : ''}`;
      this.scores[this.holeIdx] = s; this.undo = null; this.updateHud();
      if (this.seat()) { this.seat().holed = true; if (this.seats.length > 1) msg = `${this.seat().name}: ${msg}`; }
      this.hud.flash(msg, sub, 3200, d <= 0 ? 'good' : 'bad');
      this.audio?.play(d < 0 ? 'cheer' : 'clap', d <= -2 || s === 1 ? 2 : 1);
      this.onHoled?.(d);
      // par or better holed from close by: cut to the golfer's reaction (he fist-pumps) as TV does
      const gp = this.golferRef?.root;
      this.celeb = gp?.visible && d <= 0 && Math.hypot(gp.position.x - this.pin.x, gp.position.z - this.pin.z) < 40 ? { at: performance.now() + 650, set: false } : null;
      this.endOfTurn(3400);
      return;
    }
    if (r.penalty === 'water' || r.penalty === 'hazard') {
      // penalty area: drop near where it crossed (simplified: last land point before the hazard), one stroke
      this.strokes += 1;
      const drop = this.findDrop(sh, prev);
      this.ballPos.copy(drop);
      msg = r.penalty === 'water' ? 'In the Pacific' : 'Penalty area'; sub = 'One stroke penalty · drop'; cls = 'bad';
    } else if (r.penalty === 'oob') {
      this.strokes += 1;
      this.ballPos.copy(prev);
      msg = 'Out of bounds'; sub = 'Stroke and distance'; cls = 'bad';
    } else {
      this.ballPos.set(r.p[0], r.p[1] - 0.021 + 0.021, r.p[2]);
      this.onTee = false;
      const lie = this.lie();
      const d = Math.hypot(this.pin.x - r.p[0], this.pin.z - r.p[2]);
      if (lie === 'green') { msg = d < 1 ? 'Tap-in' : `${(d / FT).toFixed(0)} ft`; sub = 'On the green'; }
      else { msg = LIE_NAMES[lie] || lie; sub = `${(sh.total / YD).toFixed(0)} yards · ${Math.round(d / YD)} to go`; if (['bunker', 'rough', 'trees', 'beach', 'rock'].includes(lie)) cls = 'bad'; }
    }
    if (r.penalty) this.onTee = false;
    this.statShot(r.penalty ? null : this.lie(), false, !!r.penalty);
    if (this.strokes >= this.hole.par * 2 && this.seats) {
      // max score is double par: pick up
      this.scores[this.holeIdx] = this.hole.par * 2; this.undo = null; this.seat().holed = true; this.updateHud();
      this.hud.flash(this.seats.length > 1 ? `${this.seat().name}: picked up` : 'Picked up', `Double par · ${this.hole.par * 2}`, 2600, 'bad');
      this.endOfTurn(2800);
      return;
    }
    this.hud.flash(msg, sub, delay, cls);
    this.restReady = false; setTimeout(() => { this.restReady = true; }, 450);   // let the result register first
    this.restTimer = setTimeout(() => { this.restTimer = null; this.seats ? this.nextTurn() : this.nextShot(); }, delay);
  }

  // ---------------- closest to the pin: five balls from the tee of a par 3, only balls on the green count ----------------
  ctpShot(sh, r) {
    const C = this.ctp, n = C.res.length + 1;
    const onGreen = !r.penalty && (r.holed || this.course.surfaceName(r.p[0], r.p[2]) === 'green');
    const d = r.holed ? 0 : onGreen ? Math.hypot(this.pin.x - r.p[0], this.pin.z - r.p[2]) : null;
    C.res.push(d);
    const ok = C.res.filter(x => x != null), best = ok.length ? Math.min(...ok) : null;
    const msg = r.holed ? 'Hole in One' : d != null ? ftIn(d) : r.penalty === 'water' ? 'In the Pacific' : 'Missed the green';
    const sub = `Ball ${n} of ${C.balls}` + (best != null ? ` · best ${ftIn(best)}` : '');
    this.hud.flash(msg, sub, 2600, d != null && d < 6 ? 'good' : d == null ? 'bad' : 'good');
    if (r.holed) this.audio?.play('cheer', 2); else if (d != null && d < 3) this.audio?.play('clap');
    this.restTimer = setTimeout(() => {
      if (C.res.length < C.balls) {
        // back to the tee for the next ball; the last ball stays on the green as a marker until the next one lands
        const teeI = Math.min(this.settings.tees, this.hole.tees.length - 1), tp = this.safeTee(this.hole.tees[teeI]);
        this.ballPos = new THREE.Vector3(tp[0], this.course.height(tp[0], tp[1]) + 0.03, tp[1]);
        this.onTee = true; this.strokes = 0; this.undo = null;
        if (this.seat()) { const st = this.seat(); st.onTee = true; st.strokes = 0; }
        this.hud.hideData();
        this.nextShot();
        return;
      }
      let saved = {}; try { saved = JSON.parse(localStorage.getItem('carry.ctp.v1') || '{}'); } catch (e) { /* none */ }
      const prevBest = saved[this.hole.n];
      const record = best != null && (prevBest == null || best < prevBest);
      if (record) { saved[this.hole.n] = best; try { localStorage.setItem('carry.ctp.v1', JSON.stringify(saved)); } catch (e) { /* private mode */ } }
      this.state = 'done';
      this.hud.hideData();
      this.hud.flash(best == null ? 'No ball on the green' : record ? `New best · ${ftIn(best)}` : `Best ${ftIn(best)}`,
        `Closest to the pin · ${this.hole.n}th · ${ok.length} of ${C.balls} on the green` + (!record && prevBest != null ? ` · record ${ftIn(prevBest)}` : ''), 4600, best == null ? 'bad' : 'good');
      if (record) this.audio?.play('cheer');
      this.restTimer = setTimeout(() => { this.ctp = null; this.onCtpDone?.(); }, 4800);
    }, 2800);
  }

  findDrop(sh, prev) {
    // walk back along the flight path to the last point over a playable surface
    // keep walking back until a fair drop exists (a cliff-face bunker near the entry point used to be the 'drop':
    // Dec 12 hole 8, two bunker shots that went nowhere); none on the whole line = replay from the previous spot
    const S = sh.samples;
    let lastTry = null;
    for (let i = S.length - 1; i >= 0; i--) {
      const p = S[i].p;
      const s = this.course.surfaceName(p[0], p[2]);
      if (['water', 'hazard', 'rock', 'beach', 'oob', 'urban', 'bunker'].includes(s)) continue;
      if (lastTry && Math.hypot(p[0] - lastTry[0], p[2] - lastTry[1]) < 6) continue;
      lastTry = [p[0], p[2]];
      const d = this.dropNear(p[0], p[2], true);
      if (d) return d;
    }
    return prev.clone();
  }

  // a fair drop near (x, z): within two club-lengths (then wider), playable turf, no nearer the hole, and the flattest
  // such spot, so a penalty never leaves the ball on a sea-cliff face it cannot be played from
  dropNear(x0, z0, strict = false) {
    const c = this.course, n = [0, 1, 0], bad = ['water', 'hazard', 'rock', 'beach', 'oob', 'urban', 'bunker'];
    const d0 = Math.hypot(this.pin.x - x0, this.pin.z - z0);
    for (const R of [2.2, 5, 10, 20]) {
      let best = null;
      for (let dx = -R; dx <= R; dx += R / 8) for (let dz = -R; dz <= R; dz += R / 8) {
        if (dx * dx + dz * dz > R * R) continue;
        const x = x0 + dx, z = z0 + dz;
        if (bad.includes(c.surfaceName(x, z))) continue;
        if (Math.hypot(this.pin.x - x, this.pin.z - z) < d0 - 0.05) continue;
        c.normal(x, z, n);
        const slope = Math.acos(Math.min(1, n[1])) * 180 / Math.PI;
        // and its surroundings must be playable too (no cliff edge within 1.5 m)
        let edge = 0;
        for (const [ex, ez] of [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) { c.normal(x + ex, z + ez, n); edge = Math.max(edge, Math.acos(Math.min(1, n[1])) * 180 / Math.PI); }
        const score = slope + 0.5 * edge + Math.hypot(dx, dz) * 0.3;
        if (slope < 14 && edge < 24 && (!best || score < best.score)) best = { x, z, score };
      }
      if (best) return new THREE.Vector3(best.x, c.height(best.x, best.z) + 0.021, best.z);
    }
    if (strict) return null;
    return new THREE.Vector3(x0, c.height(x0, z0) + 0.021, z0);
  }

  nextShot() {
    if (this.state !== 'rest') return;
    this.celeb = null;
    this.state = 'aim';
    this.hud.hideData();   // the last shot's numbers covered the next address view
    this.aimAtPin();
    this.pickClub();
    this.caddieStart(true);
    this.tracer.visible = false;
    this.ball.position.copy(this.ballPos);
    this.showMarkers();
    this.previewDirty = true;
    this.snapCamera();
    this.hud.dip?.();
    this.updateHud();
  }
  // ---------------- local stroke play: seats take turns, farthest from the hole plays next ----------------
  setupPlayers(list) {
    for (const st of this.seats || []) this.scene.remove(st.marker);
    this.seats = list.map((p) => ({ name: p.name, skill: p.skill, color: p.color, scores: new Array(18).fill(null), ballPos: new THREE.Vector3(), onTee: true, strokes: 0, holed: false, undo: null, marker: null }));
    for (const st of this.seats) {
      st.marker = this.ball.clone(); st.marker.visible = false; this.scene.add(st.marker);
    }
    this.cur = 0; this.teeOrder = this.seats.map((_, i) => i);
    this.scores = this.seats[0].scores;
  }
  seat() { return this.seats?.[this.cur]; }
  saveSeat() { const st = this.seat(); if (!st) return; st.ballPos.copy(this.ballPos); st.onTee = this.onTee; st.strokes = this.strokes; st.undo = this.undo; }
  loadSeat(i) {
    this.cur = i; const st = this.seats[i];
    this.ballPos = st.ballPos.clone(); this.onTee = st.onTee; this.strokes = st.strokes; this.undo = st.undo; this.scores = st.scores;
    this.setPlayer(st.skill);
    this.onSeat?.(st);
    this.showMarkers();
  }
  showMarkers() {
    if (!this.seats) return;
    this.seats.forEach((st, i) => { st.marker.visible = i !== this.cur && !st.holed && this.seats.length > 1; if (st.marker.visible) st.marker.position.set(st.ballPos.x, st.ballPos.y, st.ballPos.z); });
  }
  teeUpSeats() {
    // honour: lowest score on the last hole played tees off first (ties keep the previous order)
    const prev = this.holeIdx - 1;
    if (prev >= 0 && this.seats.every(st => st.scores[prev] != null)) this.teeOrder = [...this.teeOrder].sort((a, b) => this.seats[a].scores[prev] - this.seats[b].scores[prev]);
    for (const st of this.seats) { st.ballPos.copy(this.ballPos); st.onTee = true; st.strokes = 0; st.holed = false; st.undo = null; }
    this.loadSeat(this.teeOrder[0]);
  }
  // the field's standings through the holes the player has finished (solo rounds only)
  fieldBoard() {
    if (!this.field || !this.range) return null;
    const [a] = this.range;
    const done = [];
    for (let n = a; n <= this.range[1]; n++) if (this.scores[n - 1] != null) done.push(n); else break;
    const par = done.reduce((t, n) => t + this.course.holes[n - 1].par, 0);
    const me = this.seats?.[0]?.name || 'You';
    const rows = [{ name: me, you: true, tp: done.reduce((t, n) => t + this.scores[n - 1], 0) - par },
      ...this.field.map(f => ({ name: f.name, tp: done.reduce((t, n) => t + f.scores[n - 1], 0) - par }))];
    rows.sort((x, y) => x.tp - y.tp || (x.you ? -1 : y.you ? 1 : 0));
    rows.forEach((r) => { const ahead = rows.filter(o => o.tp < r.tp).length, tied = rows.filter(o => o.tp === r.tp).length; r.pos = (tied > 1 ? 'T' : '') + (ahead + 1); });
    return { thru: done.length, rows, of: rows.length };
  }
  endOfTurn(ms) {
    clearTimeout(this.restTimer);
    this.state = 'holed';
    const go = () => {
      clearTimeout(this.restTimer); this.holedSkip = null;
      if (this.state !== 'holed') return;
      if (this.seats && this.seats.some(st => !st.holed)) { this.state = 'rest'; this.nextTurn(); return; }
      this.state = 'card'; this.hud.scorecard(this.course.holes, this.scores, true, this.seats, undefined, this.fieldBoard());
    };
    this.holedSkip = null; setTimeout(() => { if (this.state === 'holed') this.holedSkip = go; }, 1200);   // enjoy the moment first
    this.restTimer = setTimeout(go, ms);
  }
  nextTurn() {
    if (this.state !== 'rest') return;
    this.saveSeat();
    const pinD = (st) => Math.hypot(this.pin.x - st.ballPos.x, this.pin.z - st.ballPos.z);
    let nxt = -1;
    // anyone still to tee off goes in honour order; otherwise farthest from the hole
    for (const i of this.teeOrder) { const st = this.seats[i]; if (!st.holed && st.onTee && st.strokes === 0) { nxt = i; break; } }
    if (nxt < 0) { let far = -1; this.seats.forEach((st, i) => { if (!st.holed && pinD(st) > far) { far = pinD(st); nxt = i; } }); }
    if (nxt < 0) return;
    const changed = nxt !== this.cur;
    if (changed) this.hud.hideData();
    this.loadSeat(nxt);
    this.nextShot();
    if (changed && this.seats.length > 1) {
      const st = this.seat();
      this.hud.flash(st.name, st.strokes === 0 ? 'On the tee' : `${this.yardsToPin()} yards to go · shot ${st.strokes + 1}`, 1800, 'good');
    }
  }
  finishRound() {
    this.state = 'done';
    Game.clearProgress?.();
    const [a, b] = this.range || [1, 18];
    const seats = this.seats || [{ name: 'Player', scores: this.scores }];
    // par and stats over the holes actually played (a round started mid-way never counts the unplayed holes)
    const holes = this.course.holes.slice(a - 1, b).filter(h => seats.some(st => st.scores[h.n - 1] != null));
    const tot = (st) => holes.reduce((t, h) => t + (st.scores[h.n - 1] || 0), 0);
    const par = holes.reduce((t, h) => t + h.par, 0);
    const ranked = [...seats].sort((x, y) => tot(x) - tot(y));
    const fmt = (v) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);
    const w = ranked[0];
    const tie = seats.length > 1 && tot(ranked[1]) === tot(w);
    const myPos = this.field ? this.fieldBoard()?.rows.find(r => r.you)?.pos : null;
    this.hud.flash(seats.length > 1 ? (tie ? 'All square' : `${w.name} wins`) : myPos ? (myPos === '1' ? 'Winner' : `Finished ${myPos}`) : 'Round complete',
      `${tot(w)} · ${fmt(tot(w) - par)} · Pebble Beach Golf Links` + (myPos ? ` · field of ${this.field.length + 1}` : ''), 6000, 'good');
    const fb = this.fieldBoard();
    let foot = 'Round complete · Esc for menu';
    if (seats.length === 1) {
      const S = this.statSummary(seats[0], holes);
      if (S.fwN || S.gir || S.putts) foot = `Fairways ${S.fw}/${S.fwN} · Greens ${S.gir}/${S.girN} · Putts ${S.putts} · Esc for menu`;
    }
    this.hud.scorecard(this.course.holes, this.scores, true, this.seats, foot, fb);
    this.onRound?.({ t: Date.now(), range: [a, b], tees: this.settings.tees, par, pos: myPos || undefined, field: this.field ? this.field.length + 1 : undefined, players: seats.map(st => ({ name: st.name, scores: st.scores.slice(), total: tot(st), stats: this.statSummary(st, holes) })) });
  }
  statSummary(st, holes) {
    const S = (st.stats || []);
    let fw = 0, fwN = 0, gir = 0, putts = 0;
    for (const h of holes) { const x = S[h.n - 1]; if (!x) continue; if (x.fw != null) { fwN++; if (x.fw) fw++; } if (x.gir) gir++; putts += x.putts; }
    return { fw, fwN, gir, girN: holes.length, putts };
  }
  setPlayer(k) { this.settings.player = k; this.player = PLAYERS[k] || this.player; }
  // rain sky: wet course + cool, humid air (the wind is kept)
  setWet(on) {
    this.wet = !!on;
    this.env = Object.assign(weather({ tempC: on ? 12 : 16, humidity: on ? 0.97 : 0.78, wind: this.env?.wind }), { wet: this.wet });
    this.previewDirty = true;
  }
  setWind(mph) {
    const ang = (-70 + (Math.random() - 0.5) * 50) * Math.PI / 180;
    this.settings.windMph = mph;
    this.env = weather({ tempC: this.wet ? 12 : 16, humidity: this.wet ? 0.97 : 0.78, wind: { speed: mph * 0.44704, dir: [Math.cos(ang + Math.PI / 2), Math.sin(ang + Math.PI / 2)] } }); this.env.wet = !!this.wet;
  }
  nextHole() {
    this.hud.scorecard(null, null, false);
    const n = this.holeIdx + 2;
    if (n > (this.range ? this.range[1] : 18)) { this.finishRound(); return; }
    this.saveProgress(n);
    this.startHole(n);
  }
  // a round in progress survives quitting the app: saved at every hole change (localStorage carry.resume.v1)
  saveProgress(next) {
    if (this.ctp || !this.seats || !this.range || this.range[0] === this.range[1]) return;
    const [a, b] = this.range;
    const par = this.course.holes.slice(a - 1, next - 1).reduce((t, h) => t + h.par, 0);
    const data = { t: Date.now(), range: this.range, next, tees: this.settings.tees, wind: this.settings.windMph, par,
      seats: this.seats.map(st => ({ name: st.name, skill: st.skill, color: st.color, scores: st.scores, stats: st.stats || [] })), teeOrder: this.teeOrder, field: this.field || null };
    try { localStorage.setItem('carry.resume.v1', JSON.stringify(data)); } catch (e) { /* storage full or private */ }
  }
  static clearProgress() { try { localStorage.removeItem('carry.resume.v1'); } catch (e) { /* none */ } }

  // pin marker: shown while aiming whenever the hole is more than ~25 yds away; clamped to the screen edge when off view
  updatePinMark() {
    // landing ring and stop dot keep a readable size on screen at any distance (a 1 m ring vanished at 270 yds)
    // near landings use the ground ring; far ones the HUD marker (a ground ring is an edge-on sliver past ~70 m)
    const farLand = this.previewLand && this.camera.position.distanceTo(this.target.position) > 70;
    if (this.target.visible || this.targetDot.visible) { const k = Math.max(1, this.camera.position.distanceTo(this.target.position) * 0.03); this.target.scale.set(k, 1, k); this.targetDot.scale.set(k, 1, k);
      this.target.material.opacity = this.targetDot.material.opacity = farLand ? 0 : 0.95; }
    if (this.restDot.visible) { const dd = this.camera.position.distanceTo(this.restDot.position); this.restDot.scale.setScalar(this.club().putter ? Math.max(0.28, dd * 0.01) : Math.max(1, dd * 0.022)); }
    this.rollMat.dashSize = this.rollMat.gapSize = Math.max(0.6, (this.restDot.visible ? this.camera.position.distanceTo(this.restDot.position) : 30) * 0.03);
    const hud = this.hud; if (!hud.pinMark) return;
    if (hud.landMark) {
      const showL = (this.state === 'aim' || this.state === 'swing') && this.target.visible && farLand;
      if (showL) {
        const lv = (this._lmv || (this._lmv = new THREE.Vector3())).set(this.previewLand[0], this.previewLand[1] + 0.05, this.previewLand[2]).project(this.camera);
        const carry = Math.hypot(this.previewLand[0] - this.ballPos.x, this.previewLand[2] - this.ballPos.z) * 1.09361;
        if (lv.z < 1 && Math.abs(lv.x) < 1.05 && Math.abs(lv.y) < 1.05) hud.landMark((lv.x * 0.5 + 0.5) * window.innerWidth, (-lv.y * 0.5 + 0.5) * window.innerHeight, true, `${Math.round(carry)}`);
        else hud.landMark(0, 0, false);
      } else hud.landMark(0, 0, false);
    }
    const dist = Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z);
    const show = (this.state === 'aim' || this.state === 'swing' || this.state === 'flight') && dist > 23;
    if (!show) { hud.pinMark(0, 0, false); return; }
    const v = this._pmv || (this._pmv = new THREE.Vector3());
    v.set(this.pin.x, this.pin.y + 2.6, this.pin.z).project(this.camera);
    const W = window.innerWidth, H = window.innerHeight;
    let x = (v.x * 0.5 + 0.5) * W, y = (-v.y * 0.5 + 0.5) * H;
    const behind = v.z > 1;
    const m = 70, inView = !behind && x > m && x < W - m && y > 90 && y < H - 150;
    let ang = null;
    if (!inView) {
      let dx = x - W / 2, dy = y - H / 2; if (behind) { dx = -dx; dy = -dy; }
      const s = Math.min((W / 2 - m) / Math.max(1e-3, Math.abs(dx)), (H / 2 - 120) / Math.max(1e-3, Math.abs(dy)));
      x = W / 2 + dx * s; y = H / 2 + dy * s; ang = Math.atan2(dy, dx);
    }
    hud.pinMark(x, y, true, Math.round(dist * 1.09361), ang);
  }

  // ---------------- preview (aim marker) ----------------
  updatePreview() {
    if (!this.previewDirty) return;
    this.previewDirty = false;
    const club = this.club();
    const aim = this.aimDir();
    // with caddie help the arc shows the shot you get on the green mark; hidden for the moment the caddie is still
    // working, so it never jumps from a full-power arc to the planned one
    const helped = this.assist() && this.caddie;
    const pw = helped && this.caddie.sweet != null ? this.caddie.sweet : this.power;
    if (club.putter) {
      // the real roll at this power: it curves with the break and ends where the ball stops (Graham, Dec 12: 'u like
      // want to see where the ball will go'); the old line was straight at a flat-green length
      const d = Math.pow(pw * 9.0, 2) / (2 * 0.515);
      this.puttLen = d;
      const pl = launchFor(club, { power: pw, err: 0, shape: 0, spinAdj: 0, slope: null }, this.lie(), this.player, () => 0.5);
      const pr = simulateShot(this.course, [this.ballPos.x, this.ballPos.y, this.ballPos.z], aim, pl, { rho: this.env.rho, wind: this.env.wind }, { pin: this.pin, flagIn: false, rng: () => 0.5, seaLevel: SEA_LEVEL });
      // only the first part of the roll: enough to read the start line and the break, not where it finishes (Dec 16:
      // the full line into the cup made putting too easy)
      const pts = [];
      const toPinP = Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z), showLen = Math.max(0.8, toPinP * 0.45);
      for (const sm of pr.samples) { if (Math.hypot(sm.p[0] - this.ballPos.x, sm.p[2] - this.ballPos.z) > showLen) break; pts.push(sm.p[0], this.course.height(sm.p[0], sm.p[2]) + 0.012, sm.p[2]); }
      const E = pr.rest.p;
      if (pts.length >= 6) { const g = new LineGeometry(); g.setPositions(pts); this.aimLine.geometry.dispose(); this.aimLine.geometry = g; this.aimLine.computeLineDistances(); }
      this.aimLine.visible = pts.length >= 6; this.target.visible = this.targetDot.visible = this.rollLine.visible = false;
      this.restDot.position.set(E[0], this.course.height(E[0], E[2]) + 0.012, E[2]); this.restDot.visible = false;
      if (helped && !this.caddie.done) this.aimLine.visible = this.restDot.visible = false;
      return;
    }
    const launch = launchFor(club, { power: pw, err: 0, shape: this.shape, spinAdj: this.spinAdj, slope: this.onTee ? null : this.lieSlope() }, this.lie(), this.player, () => 0.5);
    const start = [this.ballPos.x, this.ballPos.y, this.ballPos.z];
    // with the wind (steady, no gusts): the arc shows where the ball will really go (Graham, Dec 12)
    const res = simulateShot(this.course, start, aim, launch, { rho: this.env.rho, wind: this.env.wind }, { pin: null, rng: () => 0.5, seaLevel: SEA_LEVEL });
    const L = res.land || res.rest.p;
    const y = this.course.height(L[0], L[2]);
    this.target.position.set(L[0], y + 0.05, L[2]);
    const sc = Math.max(1, res.carry / 40);
    this.target.scale.set(sc, 1, sc);
    this.targetDot.position.set(L[0], y + 0.05, L[2]);
    this.targetDot.scale.set(sc, 1, sc);
    this.target.visible = this.targetDot.visible = true;
    const pts = [], roll = [];
    for (const s of res.samples) { if (s.mode === 'flight') { if (!roll.length) pts.push(...s.p); } else roll.push(s.p[0], this.course.height(s.p[0], s.p[2]) + 0.06, s.p[2]); }
    if (pts.length > 6) { const g = new LineGeometry(); g.setPositions(pts); this.aimLine.geometry.dispose(); this.aimLine.geometry = g; this.aimLine.computeLineDistances(); this.aimLine.visible = true; }
    // roll-out after landing: dotted line to a small dot where the ball should stop
    const R = res.rest.p;
    if (roll.length >= 6 && Math.hypot(R[0] - L[0], R[2] - L[2]) > 1.5 && !this.approach()) {
      const g = new LineGeometry(); g.setPositions(roll); this.rollLine.geometry.dispose(); this.rollLine.geometry = g; this.rollLine.computeLineDistances(); this.rollLine.visible = true;
      this.restDot.position.set(R[0], this.course.height(R[0], R[2]) + 0.06, R[2]); this.restDot.scale.setScalar(sc * 0.8); this.restDot.visible = true;
    } else this.rollLine.visible = this.restDot.visible = false;
    this.previewLand = L;
    // the camera framing uses previewLand at once; the markers wait for the caddie's planned power (it re-dirties)
    if (helped && !this.caddie.done) this.target.visible = this.targetDot.visible = this.aimLine.visible = this.rollLine.visible = this.restDot.visible = false;
  }

  // ---------------- hole preview flyover ----------------
  startPreview() {
    const h = this.hole;
    const pts = [[this.ballPos.x, this.ballPos.z], ...h.line.slice(1, -1), [this.pin.x, this.pin.z]];
    // cumulative length along tee -> corners -> pin
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const L = cum[cum.length - 1];
    this.preview = { t: 0, dur: THREE.MathUtils.clamp(3.5 + L / 90, 4.5, 9), pts, cum, L };
    this.state = 'preview';
    this.hud.flash(`Hole ${this.holeIdx + 1}`, `Par ${h.par} · ${this.yardsToPin()} yards · Space to skip`, 3000, 'good');
  }
  previewAt(d) {
    const { pts, cum } = this.preview;
    let i = 1; while (i < cum.length - 1 && cum[i] < d) i++;
    const f = THREE.MathUtils.clamp((d - cum[i - 1]) / Math.max(1e-3, cum[i] - cum[i - 1]), 0, 1);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f];
  }
  tickPreview(dt) {
    const P = this.preview;
    P.t += dt;
    const u = Math.min(1, P.t / P.dur);
    const e = u * u * (3 - 2 * u);                       // ease in/out
    const d = -40 + (P.L + 10) * e;                      // start behind the tee, finish just short of the pin
    const lead = 70;
    const c = this.previewAt(Math.max(0, d)), ahead = this.previewAt(Math.min(P.L, Math.max(0, d) + lead));
    let dx = ahead[0] - c[0], dz = ahead[1] - c[1]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    const back = d < 0 ? -d : 0;
    const x = c[0] - dx * back, z = c[1] - dz * back;
    const alt = 45 - 30 * e;                             // descend toward the green
    const gy = Math.max(this.course.height(x, z), SEA_LEVEL);
    this.camPos.set(x, gy + alt, z);
    this.camLook.set(ahead[0], this.course.height(ahead[0], ahead[1]) + 2, ahead[1]);
    if (u >= 1) this.endPreview();
  }
  endPreview() {
    this.preview = null;
    this.state = 'aim';
    // the 'Hole N · Space to skip' card goes with the flyover, not over the first swing
    if (this.hud.banner?.innerHTML.includes('Space to skip')) { clearTimeout(this.hud._bt); this.hud.banner.className = 'banner'; }
    this.snapCamera();
  }

  // ---------------- camera ----------------
  addressCam(out, look) {
    const aim = this.aimDir();
    const putt = this.club().putter;
    // putts: further back and lower, down the line, so the hole and the line to it are clear past the golfer
    const b = this.ballPos;
    const pd = putt ? Math.hypot(this.pin.x - b.x, this.pin.z - b.z) : 0;
    // putts: straight down the line from behind the ball, raised with the putt length so the whole roll, the break
    // and the hole are in view and the golfer stands beside the ball, not between the camera and the hole (Dec 16)
    const back = putt ? THREE.MathUtils.clamp(3.4 + pd * 0.3, 5.0, 10) : 4.4, up = putt ? THREE.MathUtils.clamp(1.55 + pd * 0.12, 2.1, 4.4) : 1.75;
    // slightly right of the line, away from a right-handed golfer: the flight arc reads as a curve, and on the green
    // he stands to one side of the putt instead of across it
    const side = putt ? 0.45 : 0.85;
    out.set(b.x - aim[0] * back - aim[1] * side, 0, b.z - aim[1] * back + aim[0] * side);
    // a trunk between the camera and the golfer (or the camera inside one): slide sideways, then come closer
    let moved = false;
    if (this.trees?.trunkNear && !putt && this.trees.trunkNear(out.x, out.z, b.x, b.z)) {
      for (const [bk, sd] of [[back, 2.2], [back, -1.4], [3.0, 1.6], [back, 3.6], [3.0, -2.4], [2.4, 0.6]]) {
        const x = b.x - aim[0] * bk - aim[1] * sd, z = b.z - aim[1] * bk + aim[0] * sd;
        if (!this.trees.trunkNear(x, z, b.x, b.z)) { out.set(x, 0, z); moved = true; break; }
      }
    }
    out.y = Math.max(this.course.height(out.x, out.z), b.y) + up;
    const ahead = putt ? Math.min(12, Math.max(4, this.puttLen || 6)) : 70;
    let lx = b.x + aim[0] * ahead, lz = b.z + aim[1] * ahead;
    if (moved) {   // moved off the line: turn the view partway toward the golfer so he stays in frame
      let bx = b.x - out.x, bz = b.z - out.z; const bl = Math.hypot(bx, bz) || 1; bx /= bl; bz /= bl;
      let vx = aim[0] * 0.5 + bx * 0.5, vz = aim[1] * 0.5 + bz * 0.5; const vl = Math.hypot(vx, vz) || 1;
      lx = out.x + vx / vl * ahead; lz = out.z + vz / vl * ahead;
    }
    look.set(lx, (putt ? this.course.height(lx, lz) : b.y + up - ahead * 0.12), lz);
    if (putt && !moved) {   // look at a point just short of the hole, along the line toward it
      const tx = b.x + (this.pin.x - b.x) * 0.62, tz = b.z + (this.pin.z - b.z) * 0.62;
      look.set(tx, this.course.height(tx, tz), tz);
    }
    if (this.camMode === 3) { // overhead map view
      const d = this.previewLand ? Math.hypot(this.previewLand[0] - b.x, this.previewLand[2] - b.z) : 150;
      out.set(b.x + aim[0] * d * 0.5, b.y + d * 1.3 + 30, b.z + aim[1] * d * 0.5 + 1);
      look.set(b.x + aim[0] * d * 0.55, b.y, b.z + aim[1] * d * 0.55);
    } else if (this.camMode === 1) { // low behind the ball
      out.set(b.x - aim[0] * 1.6, b.y + 0.35, b.z - aim[1] * 1.6);
    } else if (this.camMode === 2 && this.previewLand) { // look back from the target
      const L = this.previewLand;
      out.set(L[0] + aim[0] * 30, this.course.height(L[0], L[2]) + 12, L[2] + aim[1] * 30);
      look.set(b.x, b.y, b.z);
    }
  }
  snapCamera() {
    this.addressCam(this.camPosT, this.camLookT);
    this.camPos.copy(this.camPosT); this.camLook.copy(this.camLookT);
    this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
  }
  tickCamera(dt) {
    if ((this.state === 'holed' || this.state === 'card') && this.celeb && performance.now() > this.celeb.at) {
      const gp = this.golferRef.root.position, c = this.celeb;
      if (!c.set) {
        // in front of him, well off his line to the hole (the flagstick stayed out of shot), on the sunny side so his
        // face is lit; the shot is framed so he stands left of centre, under the result banner
        const hx = this.pin.x - gp.x, hz = this.pin.z - gp.z, hl = Math.hypot(hx, hz) || 1, ux = hx / hl, uz = hz / hl;
        const sun = this.cupU?.uSunL.value;
        // he faces the ball he just hit (a golfer stands side-on to the hole): camera in front of his chest, turned
        // partway toward the hole
        const fx = this.shotStart.x - gp.x, fz = this.shotStart.z - gp.z;
        const fa = Math.atan2(fz, fx), ha = Math.atan2(uz, ux);
        let dha = ha - fa; while (dha > Math.PI) dha -= 2 * Math.PI; while (dha < -Math.PI) dha += 2 * Math.PI;
        const cands = [];
        for (const [k, bonus] of [[0.35, 0.5], [0.15, 0.4], [0.55, 0.3], [-0.15, 0.2], [0.75, 0]]) {
          const a = fa + dha * k, cx = gp.x + Math.cos(a) * 4.0, cz = gp.z + Math.sin(a) * 4.0;
          const cy = Math.max(this.course.height(cx, cz), gp.y) + 1.25;
          if (this.trees?.inCrown(cx, cy, cz, 0.8)) continue;
          const lit = sun ? (Math.cos(a) * sun.x + Math.sin(a) * sun.z) : 0;
          cands.push([lit * 0.5 + bonus, cx, cy, cz]);
        }
        cands.sort((p, q) => q[0] - p[0]);
        const best = cands[0] ? cands[0].slice(1) : null;
        if (!best) { this.celeb = null; } else { this.camPos.set(...best); c.set = true; }
      }
      if (this.celeb) {
        // look a little to his left (screen right) so he sits left of centre, and below head height so the banner is
        // over the sky above him
        const vx = gp.x - this.camPos.x, vz = gp.z - this.camPos.z, vl = Math.hypot(vx, vz) || 1;
        this.camLook.set(gp.x - vz / vl * 0.55, gp.y + 1.3, gp.z + vx / vl * 0.55);
        this.camPos.y += dt * 0.06;   // slow drift: a held, living shot
        this.camera.position.copy(this.camPos); this.camera.lookAt(this.camLook);
        this.camera.fov += (38 - this.camera.fov) * (1 - Math.exp(-dt * 6)); this.camera.updateProjectionMatrix();
        return;
      }
    }
    if (this.state === 'preview') {
      this.tickPreview(dt);
    } else if (this.state === 'aim' || this.state === 'swing' || this.state === 'swinging') {
      this.addressCam(this.camPosT, this.camLookT);
      const k = 1 - Math.exp(-dt * 6);
      this.camPos.lerp(this.camPosT, k); this.camLook.lerp(this.camLookT, k);
    } else if (this.state === 'flight' || this.state === 'rest' || this.state === 'holed' || this.state === 'replay') {
      const b = this.ball.position;
      const sh = this.shot;
      const putt = this.state === 'replay' ? this.replayPutt : this.club().putter;
      const total = sh.total;
      if (putt || total < 40) {
        // follow from behind
        const dir = new THREE.Vector3(b.x - this.shotStart.x, 0, b.z - this.shotStart.z);
        if (dir.lengthSq() < 0.01) { const a = this.aimDir(); dir.set(a[0], 0, a[1]); } else dir.normalize();
        // putts: the camera holds its address spot and pans + zooms with the ball (as TV does), so it never
        // slides past the golfer standing beside the ball; short chips follow from behind
        if (putt) {
          // hold the address spot; once the ball is well away from the golfer, drift up behind it so the golfer
          // slides out of frame instead of filling half the screen as the lens follows the ball (Dec 12 playsheet)
          const away = Math.hypot(b.x - this.shotStart.x, b.z - this.shotStart.z);
          if (away > 2.5) {
            // behind the ball and to the side away from the golfer, so the glide never passes through him
            const gp = this.golferRef?.root.position;
            const sideG = gp ? Math.sign(dir.x * (gp.z - this.shotStart.z) - dir.z * (gp.x - this.shotStart.x)) || 1 : 1;
            const ox = dir.z * sideG * 1.3, oz = -dir.x * sideG * 1.3;   // perpendicular, opposite the golfer
            this.camPosT.set(b.x - dir.x * 4.2 + ox, 0, b.z - dir.z * 4.2 + oz);
            this.camPosT.y = Math.max(this.course.height(this.camPosT.x, this.camPosT.z), b.y) + 1.1;
          } else this.camPosT.copy(this.camPos);
        }
        else {
          this.camPosT.set(b.x - dir.x * 6, 0, b.z - dir.z * 6);
          this.camPosT.y = Math.max(this.course.height(this.camPosT.x, this.camPosT.z), b.y) + 2.5;
        }
        this.camLookT.set(b.x + dir.x * 2, b.y, b.z + dir.z * 2);
        const k = 1 - Math.exp(-dt * (putt ? 1.2 : 3));
        this.camPos.lerp(this.camPosT, k); this.camLook.lerp(this.camLookT, 1 - Math.exp(-dt * 8));
      } else {
        const L = sh.land || sh.rest.p;
        const t = this.shotT;
        const landT = (sh.events.find(e => e.type === 'bounce') || { t: sh.time }).t;
        if (!this.flightCam.cut && t > Math.min(1.6, landT * 0.35)) {
          // cut to a broadcast camera off to the side of the landing area, looking back up the line
          this.flightCam.cut = true;
          const dx = L[0] - this.shotStart.x, dz = L[2] - this.shotStart.z; const dl = Math.hypot(dx, dz) || 1;
          const fx = dx / dl, fz = dz / dl; const side = (this.shapeAtHit || 0) >= 0 ? -1 : 1;
          // first candidate spot that is clear of tree crowns AND sees the landing spot and the last second of the
          // descent over the terrain (a camera over the sea below a clifftop green sees only the cliff: hole 7);
          // cameras standing on land first, then over water, then a high fallback behind the landing spot
          // the camera must see the landing spot and the whole descent it will be showing (from the cut to the
          // landing), not just one point: a single sample let a cypress sit across the ball's path (hole 1 drive)
          const smp = sh.samples, at = (tq) => (smp.find(q => q.t >= tq) || smp[smp.length - 1]).p;
          const targets = [[L[0], L[1] + 0.8, L[2]]];
          for (const f of [0.15, 0.35, 0.55, 0.75, 0.9]) targets.push(at(t + (landT - t) * f));
          const sees = (cx, cy, cz) => targets.every(([tx, ty, tz]) => {
            const n = 40;
            for (let i = 1; i < n; i++) {
              const u = i / n, x = cx + (tx - cx) * u, y = cy + (ty - cy) * u, z = cz + (tz - cz) * u;
              if (this.course.height(x, z) > y - 0.4) return false;
              if (this.trees?.inCrown(x, y, z, 0.6)) return false;
            }
            return true;
          });
          const cands = [];
          for (const [sd, fw, sw, up] of [[side, 28, 22, 7], [-side, 28, 22, 7], [side, 20, 14, 9], [-side, 20, 14, 9], [side, 28, 22, 14], [-side, 14, 10, 12],
            [side, 0, 30, 10], [-side, 0, 30, 10], [side, -15, 25, 12], [-side, -15, 25, 12], [side, 10, 6, 22], [side, -30, 12, 18]]) {
            const cx = L[0] + fx * fw + -fz * sw * sd, cz = L[2] + fz * fw + fx * sw * sd;
            const gh = this.course.height(cx, cz);
            cands.push([cx, Math.max(gh, SEA_LEVEL) + up, cz, gh > SEA_LEVEL + 0.5 && this.course.surfaceName(cx, cz) !== 'water']);
          }
          let best = null;
          for (const pass of [0, 1]) {
            for (const [cx, cy, cz, land] of cands) {
              if (pass === 0 && !land) continue;
              if (this.trees?.inCrown(cx, cy, cz, 2) || !sees(cx, cy, cz)) continue;
              best = [cx, cy, cz]; break;
            }
            if (best) break;
          }
          if (!best) best = [L[0] - fx * 35, Math.max(this.course.height(L[0] - fx * 35, L[2] - fz * 35), L[1]) + 28, L[2] - fz * 35];
          this.camPos.set(best[0], best[1], best[2]);
          this.camLook.copy(b);
        }
        // look at the ball, but never tilt so far up that the course leaves the frame
        const clampPitch = (maxDeg) => {
          const c = this.camPos;
          const hx = this.camLookT.x - c.x, hz = this.camLookT.z - c.z; const hd = Math.hypot(hx, hz) || 1;
          const maxY = c.y + hd * Math.tan(maxDeg * Math.PI / 180);
          if (this.camLookT.y > maxY) this.camLookT.y = maxY;
        };
        if (!this.flightCam.cut) {
          // behind-the-golfer view tracking the ball up toward the landing area
          this.camLookT.copy(b);
          clampPitch(14);
          this.camLook.lerp(this.camLookT, 1 - Math.exp(-dt * 10));
        } else {
          // tilt only as far as it takes to keep the ball inside the top of the frame (TV framing): the landing area
          // stays in shot instead of several seconds of sky while a high shot hangs at its apex
          const c = this.camPos, hx = b.x - c.x, hz = b.z - c.z, hb = Math.hypot(hx, hz) || 1;
          const R2D = 180 / Math.PI, ballElev = Math.atan2(b.y - c.y, hb) * R2D;
          const hL = Math.hypot(L[0] - c.x, L[2] - c.z) || 1, landElev = Math.atan2(L[1] - c.y, hL) * R2D;
          const narrow = THREE.MathUtils.clamp(40 * 60 / Math.max(this.camera.position.distanceTo(b), 1), 18, 45);
          const span = Math.max(0, ballElev - landElev) + 14;
          let pitch;
          if (span <= narrow) { pitch = Math.min(ballElev, landElev + narrow * 0.5); this.flightFov = narrow; }
          else { this.flightFov = Math.min(62, span); pitch = Math.min((ballElev + landElev) / 2, ballElev - (this.flightFov * 0.5 - 6)); pitch = Math.max(pitch, ballElev - (this.flightFov * 0.5 - 6)); }
          this.camLookT.set(c.x + hx, c.y + Math.tan(pitch / R2D) * hb, c.z + hz);
          this.camLook.lerp(this.camLookT, 1 - Math.exp(-dt * 7));
        }
      }
    }
    // never inside the golfer: push the camera out of a 1 m column around him (the putt follow camera slid from the
    // address spot through his body and filled the screen with an arm: Dec 15 playsheet)
    const gr = this.golferRef?.root;
    if (gr?.visible && this.state !== 'preview') {
      const dx = this.camPos.x - gr.position.x, dz = this.camPos.z - gr.position.z, dh = Math.hypot(dx, dz);
      const R = 1.05;
      if (dh < R && this.camPos.y < gr.position.y + 2.1) {
        const ux = dh > 1e-3 ? dx / dh : -(this.camLook.x - this.camPos.x), uz = dh > 1e-3 ? dz / dh : -(this.camLook.z - this.camPos.z);
        const ul = Math.hypot(ux, uz) || 1;
        this.camPos.x = gr.position.x + ux / ul * R; this.camPos.z = gr.position.z + uz / ul * R;
      }
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    const dist = this.camera.position.distanceTo(this.ball.position);
    // keep the field of view broadcast-like, tighten on far ball
    const puttCam = this.state === 'replay' ? this.replayPutt : (this.state === 'flight' || this.state === 'rest' || this.state === 'holed') && this.club().putter;
    const targetFov = puttCam ? (this.state === 'replay' ? THREE.MathUtils.clamp(30 * 4 / Math.max(dist, 1), 12, 30) : THREE.MathUtils.clamp(50 * 7 / Math.max(dist, 1), 34, 50))
      : (this.state === 'flight' || this.state === 'replay') && this.flightCam?.cut ? (this.flightFov || THREE.MathUtils.clamp(40 * 60 / Math.max(dist, 1), 18, 45)) : 50;
    this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-dt * 3));
    this.camera.updateProjectionMatrix();
  }

  update(dt) {
    this.fx.update(dt);
    if (this.flagT) this.flagT.value += dt * (0.6 + this.env.wind.speed * 0.12);
    // flag points downwind
    const w = this.env.wind.dir;
    this.flagCloth.rotation.y = -Math.atan2(w[1], w[0]);
    if (this.otherFlags) for (const f of this.otherFlags) f.children[1].rotation.y = this.flagCloth.rotation.y;
    // one plain prompt above the power bar: what Space does next; the bar itself only while a shot is being played
    this.hud.meter.classList.toggle('away', !(this.state === 'aim' || this.state === 'swing'));
    const onMark = this.caddie?.sweet != null;
    this.hud.swingPrompt?.(this.state === 'aim' ? (this.ctp || !this.club().putter ? 'Press <b>Space</b> to swing' : 'Press <b>Space</b> to putt') + (onMark ? ', again on the <i>green mark</i>' : '')
      : this.state === 'swing' ? (onMark ? 'Press <b>Space</b> on the <i>green mark</i>' : 'Press <b>Space</b> to hit')
      : this.state === 'rest' && this.restReady && this.restTimer && !this.ctp ? 'Press <b>Space</b> to continue' : '');
    if (this.state === 'aim' || this.state === 'swing') {
      this.ball.position.copy(this.ballPos);
      this.updatePreview();
      if (this.state === 'swing') this.tickMeter(dt);
      else { this.runCaddie(); this.meterLabels(); }
    } else if (this.state === 'flight') this.tickShot(dt);
    else if (this.state === 'replay') { if (this.shotT < 0) { this.shotT += dt; this.ball.position.copy(this.shotStart); } else { if (this.replayTracer) { this.tracer.visible = true; this.replayTracer = false; } this.tickShot(dt); } }
    this.tickCamera(dt);
    this.updatePinMark();
    {
      const show = (this.state === 'aim' || this.state === 'swing') && this.club().putter && !!this.pin;
      this.cupRing.visible = show;
      if (show) {
        this.cupRing.position.set(this.pin.x, this.course.height(this.pin.x, this.pin.z) + 0.006, this.pin.z);
        const k = Math.max(1, this.camera.position.distanceTo(this.cupRing.position) / 9); this.cupRing.scale.set(k, 1, k);
      }
    }
    // ball glow when far
    const d = this.camera.position.distanceTo(this.ball.position);
    this.glow.position.copy(this.ball.position);
    this.glow.material.opacity = THREE.MathUtils.clamp((d - 25) / 60, 0, 0.9) * (this.state === 'flight' || this.state === 'replay' ? 0.85 : 0.3);
    this.glow.visible = this.glow.material.opacity > 0.01;
    // the flag stays in (allowed since 2019) until a short putt, where the cup itself reads clearly from the address camera
    this.flag.children[0].visible = this.flag.children[1].visible = !(this.club().putter && Math.hypot(this.pin.x - this.ballPos.x, this.pin.z - this.ballPos.z) < 3);
    this.cupU.uStick.value = this.flag.children[0].visible ? 1 : 0;
    const bp = this.ball.position;
    this.cupU.uBall.value.set(bp.x, bp.y, bp.z, this.ball.visible && bp.y < this.pin.y - 0.004 && Math.hypot(bp.x - this.pin.x, bp.z - this.pin.z) < 0.07 ? 1 : 0);
  }
}
