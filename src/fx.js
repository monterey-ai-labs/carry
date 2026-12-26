// Impact effects: water splashes, bunker sand explosions, turf spray with a flying divot, sand puffs on landing.
// One Points cloud (soft round sprites, per-particle colour/alpha/size), ballistic with drag, ground-aware.
import * as THREE from 'three';

const MAX = 1400;

export class FX {
  constructor(scene, course, seaLevel) {
    this.course = course; this.sea = seaLevel;
    this.n = 0;
    this.p = new Float32Array(MAX * 3); this.v = new Float32Array(MAX * 3);
    this.age = new Float32Array(MAX); this.life = new Float32Array(MAX);
    this.kind = new Uint8Array(MAX);              // 0 grain (falls, stops on ground), 1 dust/mist (drifts, grows), 2 foam ring
    this.size0 = new Float32Array(MAX); this.drag = new Float32Array(MAX);
    const g = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(new Float32Array(MAX * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(new Float32Array(MAX), 1).setUsage(THREE.DynamicDrawUsage);
    this.col = new Float32Array(MAX * 4);
    g.setAttribute('position', this.aPos); g.setAttribute('aCol', this.aCol); g.setAttribute('aSize', this.aSize);
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.uLight = { value: new THREE.Color(1, 1, 1) };
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 800 }, uLight: this.uLight },
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vCol;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(aSize * uScale / max(-mv.z, 0.05), 1.0, 256.0); vCol = aCol; }`,
      fragmentShader: `uniform vec3 uLight; varying vec4 vCol;
        void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard;
          float a = vCol.a * (1.0 - smoothstep(0.35, 1.0, r));
          gl_FragColor = vec4(vCol.rgb * uLight, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true, depthWrite: false, toneMapped: true,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
    // the divot: a small turf slab that tumbles out and lands
    const dg = new THREE.BoxGeometry(0.1, 0.018, 0.055);
    const dm = new THREE.MeshStandardMaterial({ color: 0x2f4a1a, roughness: 0.95 });
    const soil = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 1 });
    this.divot = new THREE.Mesh(dg, [soil, soil, dm, soil, soil, soil]);
    this.divot.castShadow = true; this.divot.visible = false;
    scene.add(this.divot);
    this.dv = null;
  }
  setLight(sunColor, sunI, exposureish = 1) {
    // particles are unlit sprites: scale their albedo by a rough daylight level so they sit in the frame
    // ~1.0 under the default midday sun (sunI ~5), dimmer at sunset or under overcast
    this.uLight.value.copy(sunColor).multiplyScalar(0.15 * sunI * exposureish).addScalar(0.25);
  }
  setScale(renderer, camera) {
    const h = renderer.domElement.height;
    this.points.material.uniforms.uScale.value = h / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }
  emit(x, y, z, vx, vy, vz, life, size, r, g, b, a, kind = 0, drag = 0.4) {
    let i = this.n < MAX ? this.n++ : Math.floor(Math.random() * MAX);
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z;
    this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz;
    this.age[i] = 0; this.life[i] = life; this.size0[i] = size; this.kind[i] = kind; this.drag[i] = drag;
    this.col[i * 4] = r; this.col[i * 4 + 1] = g; this.col[i * 4 + 2] = b; this.col[i * 4 + 3] = a;
  }
  // ball lands in the sea or a pond: a crown of droplets, a central jet and a foam ring
  // ball landing on soaked turf: a low fan of fine droplets kicked forward, more for a faster impact
  wetSpray(p, dir, speed = 10) {
    const [x, y, z] = p, n = Math.min(70, 10 + speed * 3), k = Math.min(1.2, speed / 18);
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(dir[1], dir[0]) + (Math.random() - 0.5) * 1.8, s = (0.4 + Math.random() * 1.6) * k;
      const w = 0.8 + Math.random() * 0.15;
      this.emit(x, y + 0.03, z, Math.cos(a) * s, (0.6 + Math.random() * 1.3) * k, Math.sin(a) * s, 0.45 + Math.random() * 0.35, 0.005 + Math.random() * 0.007, w * 0.88, w * 0.93, w, 0.7, 0, 0.5);
    }
  }
  splash(p, speed = 15) {
    const [x, , z] = p, y = this.sea;
    const k = Math.min(1.3, 0.6 + speed / 40);
    // crown: a ring of droplets thrown up and out (~0.3-0.6 m high)
    for (let i = 0; i < 150; i++) {
      const a = Math.random() * Math.PI * 2, s = (0.5 + Math.random() * 1.4) * k, up = (1.6 + Math.random() * 1.8) * k;
      const w = 0.78 + Math.random() * 0.2;
      this.emit(x + Math.cos(a) * 0.05, y + 0.02, z + Math.sin(a) * 0.05, Math.cos(a) * s, up, Math.sin(a) * s, 0.8 + Math.random() * 0.5, 0.008 + Math.random() * 0.012, w * 0.86, w * 0.92, w, 0.85, 0, 0.3);
    }
    // the Worthington jet rising from the cavity (~1 m)
    for (let i = 0; i < 36; i++) this.emit(x + (Math.random() - 0.5) * 0.04, y + 0.03, z + (Math.random() - 0.5) * 0.04, (Math.random() - 0.5) * 0.25, (3.2 + Math.random() * 1.8) * k, (Math.random() - 0.5) * 0.25, 1.0, 0.012 + Math.random() * 0.012, 0.86, 0.92, 0.97, 0.85, 0, 0.2);
    // foam ring spreading on the surface: many small flecks, not one big sprite
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2, s = 0.35 + Math.random() * 0.35;
      this.emit(x + Math.cos(a) * 0.1, y + 0.02, z + Math.sin(a) * 0.1, Math.cos(a) * s, 0, Math.sin(a) * s, 2.2 + Math.random(), 0.05 + Math.random() * 0.04, 0.82, 0.86, 0.88, 0.45, 2, 0.9);
    }
    // faint spray mist
    for (let i = 0; i < 8; i++) this.emit(x + (Math.random() - 0.5) * 0.3, y + 0.25, z + (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5, 0.3 + Math.random() * 0.4, (Math.random() - 0.5) * 0.5, 1.4, 0.3, 0.9, 0.92, 0.95, 0.08, 1, 1.5);
  }
  // a bunker shot: sand blasted forward and up out of the face, with a drifting dust cloud
  sand(p, dir, power = 1, landing = false) {
    const [x, y, z] = p; const n = landing ? 90 : 340; const k = landing ? 0.5 : 0.7 + power * 0.6;
    const SC = [0.56, 0.5, 0.39];   // wet-ish bunker sand albedo
    for (let i = 0; i < n; i++) {
      const spread = (Math.random() - 0.5) * (landing ? 3.0 : 1.3), fwd = landing ? Math.random() * 1.2 : 2 + Math.random() * 5;
      const ca = Math.cos(spread), sa = Math.sin(spread);
      const dx = dir[0] * ca - dir[1] * sa, dz = dir[0] * sa + dir[1] * ca;
      const s = fwd * k, up = (1.5 + Math.random() * (landing ? 2 : 4.5)) * k;
      const sh = 0.75 + Math.random() * 0.35;
      this.emit(x, y + 0.02, z, dx * s, up, dz * s, 1.2 + Math.random() * 0.6, 0.014 + Math.random() * 0.022, SC[0] * sh, SC[1] * sh, SC[2] * sh, 0.95, 0, 0.8);
    }
    const nd = landing ? 10 : 40;
    for (let i = 0; i < nd; i++) this.emit(x + dir[0] * Math.random() * (landing ? 0.2 : 1.2), y + 0.15, z + dir[1] * Math.random() * (landing ? 0.2 : 1.2),
      dir[0] * (landing ? 0.3 : 1.4) * Math.random() + (Math.random() - 0.5) * 0.6, 0.3 + Math.random() * 0.8, dir[1] * (landing ? 0.3 : 1.4) * Math.random() + (Math.random() - 0.5) * 0.6,
      2.4 + Math.random() * 1.8, landing ? 0.3 : 0.7, 0.52, 0.47, 0.38, landing ? 0.24 : 0.3, 1, 1.6);
  }
  // an iron struck from turf: grass clippings and soil, and a divot slab
  turf(p, dir, power = 1, divot = true) {
    const [x, y, z] = p; const k = 0.6 + power * 0.6;
    for (let i = 0; i < 70; i++) {
      const spread = (Math.random() - 0.5) * 0.9; const ca = Math.cos(spread), sa = Math.sin(spread);
      const dx = dir[0] * ca - dir[1] * sa, dz = dir[0] * sa + dir[1] * ca;
      const s = (1.5 + Math.random() * 4) * k, up = (1 + Math.random() * 2.5) * k;
      const soilB = Math.random() < 0.35;
      const c = soilB ? [0.2, 0.14, 0.08] : [0.14 + Math.random() * 0.06, 0.24 + Math.random() * 0.08, 0.06];
      this.emit(x, y + 0.02, z, dx * s, up, dz * s, 1.0 + Math.random() * 0.6, 0.014 + Math.random() * 0.016, c[0], c[1], c[2], 1, 0, 1.2);
    }
    for (let i = 0; i < 6; i++) this.emit(x + dir[0] * 0.3, y + 0.08, z + dir[1] * 0.3, dir[0] * 0.8, 0.3, dir[1] * 0.8, 1.2, 0.2, 0.4, 0.33, 0.22, 0.07, 1, 2);
    if (divot) {
      this.divot.visible = true;
      this.divot.position.set(x + dir[0] * 0.05, y + 0.01, z + dir[1] * 0.05);
      this.divot.rotation.set(0, -Math.atan2(dir[1], dir[0]), 0);
      const s = (2.5 + Math.random() * 2) * k;
      this.dv = { v: [dir[0] * s, (1.6 + Math.random()) * k, dir[1] * s], w: [8 + Math.random() * 6, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 6], t: 0, rest: false };
    }
  }
  update(dt) {
    if (dt <= 0) return;
    dt = Math.min(dt, 0.05);
    const C = this.course;
    let live = 0;
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) continue;
      live++;
      const kd = this.kind[i], d = Math.exp(-this.drag[i] * dt);
      const vi = i * 3;
      if (kd === 0) this.v[vi + 1] -= 9.81 * dt;
      else if (kd === 1) this.v[vi + 1] += (0.15 - this.v[vi + 1]) * dt;
      this.v[vi] *= d; this.v[vi + 1] *= kd === 0 ? 1 : d; this.v[vi + 2] *= d;
      this.p[vi] += this.v[vi] * dt; this.p[vi + 1] += this.v[vi + 1] * dt; this.p[vi + 2] += this.v[vi + 2] * dt;
      if (kd === 0) {
        const gy = Math.max(C.height(this.p[vi], this.p[vi + 2]), this.sea);
        if (this.p[vi + 1] < gy) { this.p[vi + 1] = gy; this.v[vi] = this.v[vi + 1] = this.v[vi + 2] = 0; if (this.life[i] - this.age[i] > 0.6) this.life[i] = this.age[i] + 0.6; }
      }
    }
    // compact dead particles away
    if (live === 0) this.n = 0;
    const pos = this.aPos.array, col = this.aCol.array, sz = this.aSize.array;
    for (let i = 0; i < this.n; i++) {
      const t = this.age[i] / this.life[i];
      pos[i * 3] = this.p[i * 3]; pos[i * 3 + 1] = this.p[i * 3 + 1]; pos[i * 3 + 2] = this.p[i * 3 + 2];
      const alive = t < 1 ? 1 : 0;
      const kd = this.kind[i];
      const fade = kd === 0 ? 1 - Math.max(0, (t - 0.7) / 0.3) : (1 - t) * Math.min(1, t * 8);
      col[i * 4] = this.col[i * 4]; col[i * 4 + 1] = this.col[i * 4 + 1]; col[i * 4 + 2] = this.col[i * 4 + 2];
      col[i * 4 + 3] = this.col[i * 4 + 3] * fade * alive;
      sz[i] = this.size0[i] * (kd === 0 ? 1 : 1 + t * (kd === 2 ? 1.2 : 3)) * alive;
    }
    this.aPos.needsUpdate = this.aCol.needsUpdate = this.aSize.needsUpdate = true;
    this.points.geometry.setDrawRange(0, this.n);
    // divot
    const D = this.dv;
    if (D && !D.rest) {
      D.t += dt; D.v[1] -= 9.81 * dt;
      const o = this.divot;
      o.position.x += D.v[0] * dt; o.position.y += D.v[1] * dt; o.position.z += D.v[2] * dt;
      o.rotation.x += D.w[0] * dt; o.rotation.y += D.w[1] * dt; o.rotation.z += D.w[2] * dt;
      const gy = C.height(o.position.x, o.position.z) + 0.009;
      if (o.position.y < gy && D.v[1] < 0) {
        o.position.y = gy;
        if (Math.abs(D.v[1]) > 1.2) { D.v[1] *= -0.25; D.v[0] *= 0.4; D.v[2] *= 0.4; D.w = D.w.map(w => w * 0.4); }
        else { D.rest = true; o.rotation.x = Math.round(o.rotation.x / Math.PI) * Math.PI; o.rotation.z = Math.round(o.rotation.z / Math.PI) * Math.PI; }
      }
    }
  }
  clear() { this.n = 0; this.points.geometry.setDrawRange(0, 0); this.divot.visible = false; this.dv = null; }
}
