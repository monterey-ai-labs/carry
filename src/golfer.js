// The player's golfer: skinned GLB (assets-src/golfer), procedural clubs on the club_grip bone, address/swing
// animations, and the ball launched on the swing's impact frame.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

// ball position relative to the golfer root (golfer faces -X, target +Z), from assets-src/golfer/NOTES.md
const BALL = {
  driver: new THREE.Vector3(-1.131, 0.045, 0.162),
  iron: new THREE.Vector3(-0.646, 0.021, 0.061),
  chip: new THREE.Vector3(-0.659, 0.021, 0.014),
  putt: new THREE.Vector3(-0.585, 0.021, 0.061),
};
const KIND = {
  // top = top of the backswing (hands highest, measured from the clips): the power bar drives the backswing up to it
  driver: { address: 'address', swing: 'swing', impact: 35 / 30, top: 0.9, len: 1.095 },
  iron: { address: 'address_iron', swing: 'swing_iron', impact: 35 / 30, top: 0.9, len: 0.92 },
  chip: { address: null, swing: 'chip', impact: 29 / 30, top: 0.667, len: 0.87 },
  putt: { address: null, swing: 'putt', impact: 42 / 30, top: 1.0, len: 0.88 },
};

// heads are modelled sole-level; the shaft meets them at the lie angle, so pivot at the hosel (shaft tip).
// Rig frame at address (measured): +z = target, +y = shaft (leans toward the golfer), -x = toe (away from the golfer).
function lieGroup(head, hy, a, hosel, lift, roll = 0) {
  const p = new THREE.Group(); p.position.set(0, hy + lift, 0); p.rotation.y = roll;
  const r = new THREE.Group(); r.rotation.z = a; r.add(head); p.add(r);
  if (hosel) { hosel.position.set(0, 0.012, 0); hosel.rotation.set(0, 0, 0); p.add(hosel); }   // hosel stays on the shaft line
  return p;
}

// 460 cc driver: flat face, gloss black crown, silver sole, hosel. Frame: x heel->toe, y up, +z out of the face.
function driverHead(hy) {
  const grp = new THREE.Group();
  const geo = new THREE.SphereGeometry(1, 40, 24), P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    let x = P.getX(i), y = P.getY(i), z = P.getZ(i);
    if (z > 0.5) z = 0.5 + (z - 0.5) * 0.12;                  // flat face
    if (y < -0.55) y = -0.55 + (y + 0.55) * 0.25;             // flat sole
    x *= 1 - 0.12 * Math.max(0, -z);                          // pear shape: narrower toward the back
    P.setXYZ(i, x * 0.062, y * 0.034, z * 0.058);
  }
  geo.computeVertexNormals();
  const crown = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ color: 0x0d0e10, roughness: 0.32, metalness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08 }));
  grp.add(crown);
  const sole = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 10, 0, Math.PI * 2, Math.PI * 0.62, Math.PI * 0.38), new THREE.MeshStandardMaterial({ color: 0xb9bdc3, roughness: 0.28, metalness: 1 }));
  sole.scale.set(0.058, 0.032, 0.05); sole.position.set(0, -0.0015, -0.006); grp.add(sole);
  const face = new THREE.Mesh(new THREE.BoxGeometry(0.098, 0.044, 0.003), new THREE.MeshStandardMaterial({ color: 0x3a3d42, roughness: 0.45, metalness: 1 }));
  face.position.set(0.002, -0.003, 0.058 * 0.5 + 0.0016); grp.add(face);
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.0035, 12), new THREE.MeshBasicMaterial({ color: 0xdedede }));
  dot.rotation.x = -Math.PI / 2; dot.position.set(0, 0.0342, 0.012); grp.add(dot);
  const hosel = new THREE.Mesh(new THREE.CylinderGeometry(0.0075, 0.009, 0.055, 14), new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.3, metalness: 0.6 }));
  grp.position.set(-0.058, -0.022, -0.035);
  grp.scale.x = -1;   // toe away from the golfer in this rig
  return lieGroup(grp, hy, 0.77, hosel, 0);
}

// blade putter: milled steel head with a sight line and a plumber's-neck hosel
function putterHead(hy) {
  const grp = new THREE.Group();
  const steel = new THREE.MeshStandardMaterial({ color: 0xb8bcc2, roughness: 0.32, metalness: 1.0 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.024, 0.026), steel); body.name = 'putterHead';
  body.position.set(0.0525, 0.012, -0.013); grp.add(body);
  const flange = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.008, 0.02), steel); flange.position.set(0.0525, 0.004, -0.034); grp.add(flange);
  const sight = new THREE.Mesh(new THREE.PlaneGeometry(0.0016, 0.04), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  sight.rotation.x = -Math.PI / 2; sight.position.set(0.0525, 0.0242, -0.022); grp.add(sight);
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.04, 10), steel);
  grp.position.set(-0.066, -0.04, 0.0);   // centre-shafted: the ball sits on the middle of the face (measured at address)
  const m = new THREE.Group(); m.scale.x = -1; m.add(grp);
  return lieGroup(m, hy, 0.48, neck, 0.007);
}

// forged iron: blade profile (rounded toe, sloping top line), cavity back, grooves, hosel
function ironHead(hy) {
  const grp = new THREE.Group();
  const sh = new THREE.Shape();
  sh.moveTo(0.0, 0.0); sh.lineTo(0.068, -0.002);
  sh.bezierCurveTo(0.082, -0.001, 0.086, 0.02, 0.083, 0.036);
  sh.bezierCurveTo(0.08, 0.05, 0.072, 0.052, 0.064, 0.05);
  sh.lineTo(0.008, 0.03); sh.bezierCurveTo(0.002, 0.028, -0.002, 0.02, 0.0, 0.0);
  const geo = new THREE.ExtrudeGeometry(sh, { depth: 0.008, bevelEnabled: true, bevelThickness: 0.002, bevelSize: 0.0015, bevelSegments: 2, curveSegments: 10 });
  geo.translate(0, 0, -0.008);
  const steel = new THREE.MeshStandardMaterial({ color: 0xd4d7da, roughness: 0.2, metalness: 1.0 });
  const blade = new THREE.Mesh(geo, steel); grp.add(blade);
  // thicker sole/muscle at the back bottom
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.062, 0.016, 0.012), new THREE.MeshStandardMaterial({ color: 0xa9aeb4, roughness: 0.35, metalness: 1.0 }));
  back.position.set(0.036, 0.008, -0.014); grp.add(back);
  // face grooves
  const gm = new THREE.MeshBasicMaterial({ color: 0x55585c });
  for (let k = 0; k < 7; k++) {
    const gr = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.0009), gm);
    gr.position.set(0.04, 0.007 + k * 0.0042, 0.0021); grp.add(gr);
  }
  const hosel = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0085, 0.05, 12), steel);
  grp.position.set(0.004, -0.03, 0.018); grp.rotation.x = -0.35;   // mirrored below
  const m = new THREE.Group(); m.scale.x = -1; m.add(grp);
  return lieGroup(m, hy, 0.59, hosel, 0);
}

function clubMesh(kind, isWood) {
  const g = new THREE.Group();
  const L = KIND[kind].len;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.0125, 0.011, 0.27, 12), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.85 }));
  grip.position.y = 0.13 - 0.135; g.add(grip);
  const shaftLen = L - 0.27;
  const shaftMat = isWood ? new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.35, metalness: 0.2 })
    : new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.22, metalness: 1.0 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.0062, 0.0045, shaftLen, 10), shaftMat);
  shaft.position.y = -0.14 - shaftLen / 2; g.add(shaft);
  const hy = -(L - 0.13);
  let head;
  if (kind === 'driver' && isWood) head = driverHead(hy);
  else if (kind === 'putt') head = putterHead(hy); else head = ironHead(hy);
  g.add(head);
  g.userData.head = head;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  if (kind === 'putt') {
    // the putting clip holds the shaft tip ~7 cm ahead of the ball: lean the putter back about the hands
    const lean = new THREE.Group(); lean.rotation.x = 0.12;
    for (const c of [...g.children]) lean.add(c);
    g.add(lean);
  }
  return g;
}

export async function loadGolfer(url) {
  return new GLTFLoader().loadAsync(url);
}

// fabric micro-normals, generated once: a pique knit for the polo, a 2/1 twill for trousers and cap (the clothes had
// colour maps only and read as smooth plastic)
function fabricNormal(kind) {
  const N = 128, h = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let v;
    if (kind === 'pique') {   // offset rows of small cells (honeycomb-like knit)
      const cy = y / 8, row = Math.floor(cy), cx = x / 8 + (row % 2) * 0.5;
      const fx = cx - Math.floor(cx) - 0.5, fy = cy - row - 0.5;
      v = Math.max(0, 1 - (fx * fx + fy * fy) * 4.2);
    } else {                  // diagonal ribs
      const d = ((x + y * 2) % 16) / 16; v = 0.5 + 0.5 * Math.sin(d * Math.PI * 2);
      v *= 0.85 + 0.15 * Math.sin(x * 0.8);
    }
    h[y * N + x] = v + (Math.random() - 0.5) * 0.08;
  }
  const c = document.createElement('canvas'); c.width = c.height = N;
  const ctx = c.getContext('2d'), img = ctx.createImageData(N, N);
  const at = (x, y) => h[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = (at(x + 1, y) - at(x - 1, y)) * 1.6, dy = (at(x, y + 1) - at(x, y - 1)) * 1.6;
    const l = Math.hypot(dx, dy, 1), i = (y * N + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

export class Golfer {
  constructor(game, gltf, withCSM) {
    game.golferRef = this;
    this.game = game;
    this.root = SkeletonUtils.clone(gltf.scene);
    this.root.name = 'golfer';
    this.root.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        // white cotton cap and shoes read too hot under bloom: pull them down to real fabric albedo
        // the stock shoe texture carries three side stripes (reads as a real brand's mark): plain white leather instead
        if (/shoe/i.test(o.name + (o.material?.name || ''))) { o.material.map = null; o.material.color.setRGB(0.62, 0.62, 0.6); o.material.roughness = 0.5; o.material.needsUpdate = true; }
        // an untextured white cap reads as a flat helmet: charcoal cotton twill instead (common on tour)
        if (/cap/i.test(o.material?.name || '')) { o.material.color.setRGB(0.045, 0.048, 0.055); o.material.roughness = 0.92; }
        if (/polo/i.test(o.material?.name || '')) this.polo = o.material;
        const mn = o.material?.name || '';
        const fab = /polo/i.test(mn) ? ['pique', 34, 0.55, 0.88] : /trouser/i.test(mn) ? ['twill', 46, 0.4, 0.8] : /cap/i.test(mn) ? ['twill', 30, 0.45, 0.92] : null;
        if (fab) {
          const nm = (Golfer._fab ||= {})[fab[0]] ||= fabricNormal(fab[0]);
          const t = nm.clone(); t.repeat.set(fab[1], fab[1]); t.needsUpdate = true;
          o.material.normalMap = t; o.material.normalScale = new THREE.Vector2(fab[2], fab[2]); o.material.roughness = fab[3];
          o.material.needsUpdate = true;
        }
        if (withCSM) withCSM(o.material);
      }
    });
    // per-player shirt colour: keep the fabric's shading (luminance), replace its hue
    if (this.polo) {
      this.shirtU = { value: new THREE.Color(0x1d2c5a) }; this.shirtOn = { value: 0 };
      const prevOBC = this.polo.onBeforeCompile;
      this.polo.onBeforeCompile = (sh, r) => {
        prevOBC?.call(this.polo, sh, r);
        sh.uniforms.uShirt = this.shirtU; sh.uniforms.uShirtOn = this.shirtOn;
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uShirt; uniform float uShirtOn;')
          .replace('#include <map_fragment>', `#include <map_fragment>
  { float pl = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(diffuseColor.rgb, uShirt * clamp(pl / 0.04, 0.0, 1.6), uShirtOn); }`);
      };
      this.polo.needsUpdate = true;
    }
    // sky rim light: a soft fresnel lift on the silhouette (skin and clothes), so the golfer separates from the turf
    // behind him the way he does on TV instead of reading as a flat cut-out (Dec 12 audit)
    this.root.traverse((o) => {
      if (!o.isMesh || !o.material || o.material.userData.rim) return;
      const m = o.material; m.userData.rim = true;
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = (sh, r) => {
        prev?.call(m, sh, r);
        sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `{
  float fr = 1.0 - clamp(dot(normalize(normal), normalize(vViewPosition)), 0.0, 1.0);
  outgoingLight += vec3(0.62, 0.70, 0.82) * pow(fr, 3.0) * 0.16 * (0.35 + diffuseColor.rgb);
}
#include <opaque_fragment>`);
      };
      const key = m.customProgramCacheKey?.bind(m);
      m.customProgramCacheKey = () => (key ? key() : '') + '|rim';
      m.needsUpdate = true;
    });
    this.grip = this.root.getObjectByName('club_grip');
    this.mixer = new THREE.AnimationMixer(this.root);
    this.clips = Object.fromEntries(gltf.animations.map((c) => [c.name, c]));
    this.actions = {};
    for (const [n, c] of Object.entries(this.clips)) {
      const a = this.mixer.clipAction(c);
      if (/^swing|^chip|^putt|^celebrate/.test(n)) { a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; }
      this.actions[n] = a;
    }
    this.clubs = {};
    for (const k of ['driver', 'iron', 'chip', 'putt']) {
      for (const wood of k === 'driver' ? [true] : [false]) {
        const m = clubMesh(k, wood); m.visible = false; this.grip.add(m); this.clubs[k] = m;
      }
    }
    game.scene.add(this.root);
    this.current = null; this.kind = null;
    this.pending = null;
    this.hold = 0;
    this.install();
  }

  kindFor() {
    const g = this.game, c = g.club();
    if (c.putter) return 'putt';
    const toPin = Math.hypot(g.pin.x - g.ballPos.x, g.pin.z - g.ballPos.z);
    if (/^(PW|GW|SW|LW)$/.test(c.id) && toPin < 55) return 'chip';
    if (/^(DR|3W|5W)$/.test(c.id)) return 'driver';
    return 'iron';
  }

  setShirt(hex) {
    if (!this.shirtU) return;
    if (hex == null) { this.shirtOn.value = 0; return; }
    this.shirtU.value.set(hex); this.shirtOn.value = 1;
  }
  play(name, fade = 0.25, at = 0, timeScale = 1, force = false) {
    const a = this.actions[name];
    if (!a) return;
    if (this.current === a && !force) return;
    if (this.current === a) { a.reset(); a.time = at; a.timeScale = timeScale; a.play(); return; }
    a.reset(); a.time = at; a.timeScale = timeScale; a.enabled = true; a.setEffectiveWeight(1);
    if (this.current) a.crossFadeFrom(this.current, fade, false);
    a.play();
    this.current = a;
  }

  place(poseOnly = false) {
    const g = this.game;
    if (!g.club?.() || !g.ballPos || !g.pin) return;
    const kind = this.kindFor();
    const aim = g.aimDir();
    const th = Math.atan2(aim[0], aim[1]);
    this.root.rotation.set(0, th, 0);
    const off = BALL[kind].clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), th);
    const x = g.ballPos.x - off.x, z = g.ballPos.z - off.z;
    this.root.position.set(x, g.course.height(x, z), z);
    if (kind !== this.kind) {
      for (const [k, m] of Object.entries(this.clubs)) m.visible = k === kind;
      this.kind = kind;
      // drop the previous kind's clamped finish: left enabled at weight 1 it blended into the new address pose
      // (a putt addressed from the full-swing finish, arms up)
      this.mixer.stopAllAction();
      this.current = null;
    }
    if (poseOnly) return;
    // address pose: a breathing loop, or the swing's first frame held still for chips and putts
    const K = KIND[kind];
    const fresh = this.swung; this.swung = false;
    if (K.address) this.play(K.address, 0.3, 0, 1, fresh && this.current === this.actions[K.address]);
    else this.play(K.swing, 0.3, 0, 0, fresh);
  }

  install() {
    const g = this.game;
    const realHit = g.hit.bind(g);
    g.hit = (power, err) => {
      if (this.pending || !this.root.visible) return realHit(power, err);
      const K = KIND[this.kind];
      // the backswing already followed the power bar: the downswing starts from where the club is now
      const from = this.bs > 0.02 && this.current === this.actions[K.swing] ? this.bs : 0;
      this.bs = 0;
      if (!from) this.place();
      this.pending = { power, err, t: K.impact - from };
      g.state = 'swinging';
      g.target.visible = g.targetDot.visible = g.aimLine.visible = g.rollLine.visible = g.restDot.visible = false;
      if (from) { const a = this.current; a.time = from; a.timeScale = 1; } else this.play(K.swing, 0.12, 0, 1);
      this.swung = true;
      // chips and putts are held on frame 0 at address; they now run in real time
      this.current.timeScale = 1;
    };
    this.realHit = realHit;
    g.onHoled = (d) => {
      // fist pump when a putt or chip drops close by; long holed shots are celebrated by the crowd only
      if (Math.hypot(this.root.position.x - g.pin.x, this.root.position.z - g.pin.z) < 40 && d <= 0) {
        setTimeout(() => this.play('celebrate', 0.3, 0, 1, true), 500);
      }
    };
  }

  update(dt) {
    const g = this.game;
    if (!this.root.visible) return;
    if (this.pending) {
      this.pending.t -= dt;
      if (this.pending.t <= 0) {
        const p = this.pending; this.pending = null;
        this.realHit(p.power, p.err);
        this.hold = 2.5;
      }
    } else if (g.state === 'swing' && g.meter?.phase === 'back') {
      // backswing in step with the power bar: club up as the bar rises, down if it falls back; eased, never jumpy
      this.place(true);
      this.root.position.y += this.lift || 0;
      const K = KIND[this.kind], a = this.actions[K.swing];
      if (this.current !== a) { this.play(K.swing, 0.18, 0, 0, true); this.bs = 0; }
      const target = K.top * Math.min(1.04, Math.max(0, g.meter.pos) / 1.0) * (this.kind === 'putt' ? Math.min(1, g.puttSwingScale?.() ?? 1) : 1);
      this.bs += (target - this.bs) * Math.min(1, dt * 12);
      a.timeScale = 0; a.time = Math.min(this.bs, K.top * 1.04);
    } else if (g.state === 'aim' || g.state === 'swing' || g.state === 'preview') {
      this.bs = 0;
      this.place();
      this.root.position.y += this.lift || 0;
      this.mixer.update(dt);
      this.soleToGround(dt);
      return;
    }
    this.mixer.update(dt);
  }

  // the clips are authored on flat ground: on a slope, the fringe or in rough the club sole sat 1-4 cm under the turf
  // (and the putter under the green). At address, measure the head's lowest point and lift or lower the whole golfer
  // so the sole rests on the ground at the ball (Graham, Dec 12: 'the club being under the grass ... same for putting').
  soleToGround(dt) {
    const g = this.game, club = this.clubs?.[this.kind], head = club?.userData.head;
    if (!head || !club.visible) return;
    club.updateWorldMatrix(true, true);
    let minY = Infinity, mx = 0, mz = 0; const v = this._sv || (this._sv = new THREE.Vector3());
    head.traverse((o) => {
      if (!o.isMesh) return;
      const P = o.geometry.attributes.position, step = Math.max(1, Math.floor(P.count / 300));
      for (let i = 0; i < P.count; i += step) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld); if (v.y < minY) { minY = v.y; mx = v.x; mz = v.z; } }
    });
    if (!isFinite(minY)) return;
    const want = g.course.height(mx, mz) + 0.003;
    const lift = THREE.MathUtils.clamp((this.lift || 0) + (want - minY), -0.04, 0.1);
    const k = this.liftReady ? Math.min(1, dt * 10) : 1;
    const dl = (lift - (this.lift || 0)) * k;
    this.lift = (this.lift || 0) + dl; this.root.position.y += dl; this.liftReady = true;
  }
}
