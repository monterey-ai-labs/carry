// Western gulls working the shoreline: small procedural birds gliding in banked loops over the water beside the
// seaside holes, flapping now and then. Purely visual (no collision with the ball).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

function gullGeometry() {
  // body + head (white), wings as two-part panels (grey with black tips), built along +Z (forward), wings on X
  const parts = [];
  const body = new THREE.SphereGeometry(0.11, 10, 8); body.scale(1, 0.95, 2.6); parts.push([body, 0xf2f2ee]);
  const head = new THREE.SphereGeometry(0.075, 10, 8); head.translate(0, 0.05, 0.3); parts.push([head, 0xf6f6f2]);
  const beak = new THREE.ConeGeometry(0.018, 0.09, 6); beak.rotateX(Math.PI / 2); beak.translate(0, 0.04, 0.4); parts.push([beak, 0xe8b31c]);
  const tail = new THREE.PlaneGeometry(0.16, 0.16); tail.rotateX(-Math.PI / 2); tail.translate(0, 0, -0.33); parts.push([tail, 0xf2f2ee]);
  return parts;
}

function wingGeometry(side) {
  // inner panel (grey) and outer panel with a black tip, hinged at the body (x = 0)
  const g = new THREE.BufferGeometry();
  const s = side;
  const P = [
    [0, 0, 0.1], [0.45 * s, 0, 0.06], [0.45 * s, 0, -0.12], [0, 0, -0.08],      // inner
    [0.45 * s, 0, 0.06], [0.75 * s, 0, -0.02], [0.72 * s, 0, -0.13], [0.45 * s, 0, -0.12], // outer
  ];
  const pos = [], col = [];
  const grey = new THREE.Color(0x7d868f), tip = new THREE.Color(0x1d1d1f), white = new THREE.Color(0xe9ebec);
  const quad = (a, b, c, d, ca, cb, cc, cd) => { for (const [p, k] of [[a, ca], [b, cb], [c, cc], [a, ca], [c, cc], [d, cd]]) { pos.push(...p); col.push(k.r, k.g, k.b); } };
  quad(P[0], P[1], P[2], P[3], grey, grey, white, white);
  quad(P[4], P[5], P[6], P[7], grey, tip, tip, white);
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

export class Birds {
  constructor(scene, course) { this.scene = scene; this.course = course; this.gulls = []; this.t = 0; }

  init(count = 20) {
    const c = this.course;
    // loop centres: over water within ~120 m of the seaside greens
    const centres = [];
    for (const h of c.holes) {
      const [px, pz] = h.pin;
      for (let a = 0; a < 16; a++) {
        const ang = a / 16 * Math.PI * 2;
        for (const r of [60, 90, 120]) {
          const x = px + Math.cos(ang) * r, z = pz + Math.sin(ang) * r;
          if (c.surfaceName(x, z) === 'water') { centres.push([x, z]); a = 99; break; }
        }
      }
    }
    if (!centres.length) return this;
    this.centres = centres;
    const bodyMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
    const wingMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    // one merged, vertex-coloured body geometry shared by every gull (3 draw calls per bird)
    const bodyGeo = mergeGeometries(gullGeometry().map(([g, color]) => {
      const gg = g.index ? g.toNonIndexed() : g; gg.deleteAttribute('uv');
      const c = new THREE.Color(color), n = gg.attributes.position.count, a = new Float32Array(n * 3);
      for (let k = 0; k < n; k++) { a[k * 3] = c.r; a[k * 3 + 1] = c.g; a[k * 3 + 2] = c.b; }
      gg.setAttribute('color', new THREE.BufferAttribute(a, 3)); return gg;
    }));
    const wingL = wingGeometry(-1), wingR = wingGeometry(1);
    for (let i = 0; i < count; i++) {
      const root = new THREE.Group();
      const tilt = new THREE.Group(); root.add(tilt);
      tilt.add(new THREE.Mesh(bodyGeo, bodyMat));
      const wl = new THREE.Mesh(wingL, wingMat), wr = new THREE.Mesh(wingR, wingMat);
      tilt.add(wl, wr);
      const s = 1.0 + Math.random() * 0.25; root.scale.setScalar(s);
      root.traverse(o => { if (o.isMesh) o.castShadow = false; });
      const ctr = centres[(i * 7 + 3) % centres.length];
      this.gulls.push({
        root, tilt, wl, wr,
        cx: ctr[0] + (Math.random() - 0.5) * 40, cz: ctr[1] + (Math.random() - 0.5) * 40,
        r: 30 + Math.random() * 50, alt: 6 + Math.random() * 14, sp: 8 + Math.random() * 3,
        ph: Math.random() * Math.PI * 2, dir: Math.random() < 0.5 ? 1 : -1,
        flapT: Math.random() * 6, drift: (Math.random() - 0.5) * 0.4,
      });
      this.scene.add(root);
    }
    return this;
  }

  update(dt, camera) {
    this.t += dt;
    // gulls follow the play: every few seconds, a bird working water far from the camera heads for water near it
    this.retarget = (this.retarget || 0) - dt;
    if (this.retarget < 0 && this.centres) {
      this.retarget = 3;
      const cp = camera.position;
      const near = this.centres.filter(([x, z]) => Math.hypot(x - cp.x, z - cp.z) < 260);
      if (near.length) for (const g of this.gulls) {
        const tx = g.tx ?? g.cx, tz = g.tz ?? g.cz;
        if (Math.hypot(tx - cp.x, tz - cp.z) > 300) { const c = near[(Math.random() * near.length) | 0]; g.tx = c[0] + (Math.random() - 0.5) * 60; g.tz = c[1] + (Math.random() - 0.5) * 60; }
      }
    }
    for (const g of this.gulls) {
      if (g.tx != null) {   // drift the loop centre toward its new water at gull cruising speed
        const dx = g.tx - g.cx, dz = g.tz - g.cz, d = Math.hypot(dx, dz);
        if (d < 1) { g.tx = g.tz = null; } else { const st = Math.min(d, 9 * dt) / d; g.cx += dx * st; g.cz += dz * st; }
      }
      // banked loop with a slow wander of the centre and altitude
      const w = g.sp / g.r * g.dir;
      g.ph += w * dt;
      const wob = Math.sin(this.t * 0.13 + g.r) * 12;
      const x = g.cx + Math.cos(g.ph) * (g.r + wob) + Math.sin(this.t * 0.05 + g.alt) * 20;
      const z = g.cz + Math.sin(g.ph) * (g.r + wob);
      const y = Math.max(this.course.height(x, z), 0) + g.alt + Math.sin(this.t * 0.4 + g.r) * 2.5;
      const prev = g.root.position.clone();
      g.root.position.set(x, y, z);
      const v = g.root.position.clone().sub(prev);
      if (v.lengthSq() > 1e-6) g.root.rotation.y = Math.atan2(v.x, v.z);
      g.tilt.rotation.z = -g.dir * 0.42;   // bank into the turn
      g.tilt.rotation.x = -v.y / Math.max(dt, 1e-3) * 0.04;
      // mostly gliding with a short burst of wingbeats every few seconds
      g.flapT -= dt;
      let flap = 0;
      if (g.flapT < 0) { flap = Math.sin(-g.flapT * 14) * 0.5; if (g.flapT < -1.4) g.flapT = 4 + Math.random() * 7; }
      const dihedral = 0.12 + Math.sin(this.t * 1.3 + g.r) * 0.04;
      g.wl.rotation.z = -(dihedral + flap); g.wr.rotation.z = dihedral + flap;
      // hide birds too far to matter
      g.root.visible = camera.position.distanceTo(g.root.position) < 900;
    }
  }
}
