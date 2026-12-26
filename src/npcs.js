// Other groups out on the course: pairs of golfers standing on other holes' fairways, idling, so the course is not
// empty. Clones of the player's golfer model with their own materials (shirt colours), no club, no collisions.
// Only groups 35-420 m from the camera and not on the hole being played are drawn and animated.
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const SHIRTS = [0xf2f2ee, 0xb3262b, 0x8fb7d9, 0x23272c, 0x3f6e4a, 0xe8c7a0, 0x5a3d7a, 0xf2f2ee, 0x2d5c9a, 0xd8d0b8];
const TROUSERS = [0x2a2c30, 0xd9d2c0, 0x4a4f57, 0x1d2433, 0xbfb8a6];

export class Npcs {
  constructor(scene, course, gltf, withCSM, seed = 7) {
    this.scene = scene; this.course = course; this.groups = [];
    let s = seed; const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const idle = gltf.animations.find(c => c.name === 'idle');
    let k = 0;
    course.holes.forEach((h, hi) => {
      if (hi % 3 === 1) return;               // not every hole has a group out on it
      const L = h.line; if (!L || L.length < 2) return;
      // a spot 55-75% of the way along the hole's line that is on its fairway
      let lenT = 0; const seg = [];
      for (let i = 1; i < L.length; i++) { const d = Math.hypot(L[i][0] - L[i - 1][0], L[i][1] - L[i - 1][1]); seg.push(d); lenT += d; }
      let spot = null, dir = null;
      for (let tries = 0; tries < 12 && !spot; tries++) {
        let want = lenT * (0.55 + 0.2 * rnd()), i = 0;
        while (i < seg.length - 1 && want > seg[i]) { want -= seg[i]; i++; }
        const u = Math.min(1, want / seg[i]), a = L[i], b = L[i + 1];
        const dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz) || 1;
        const off = (rnd() - 0.5) * 16;
        const x = a[0] + dx * u - dz / dl * off, z = a[1] + dz * u + dx / dl * off;
        if (course.surfaceName(x, z) === 'fairway') { spot = [x, z]; dir = [dx / dl, dz / dl]; }
      }
      if (!spot) return;
      const g = new THREE.Group(); g.name = `npc-group-${h.n}`;
      const mixers = [];
      for (let m = 0; m < 2; m++) {
        const root = SkeletonUtils.clone(gltf.scene);
        root.traverse((o) => {
          if (!o.isMesh) return;
          o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
          const mat = o.material.clone();
          const nm = mat.name || '';
          if (/polo/i.test(nm)) { mat.map = null; mat.color.setHex(SHIRTS[(k + m * 3) % SHIRTS.length]).convertSRGBToLinear().multiplyScalar(0.8); }
          if (/trouser/i.test(nm)) { mat.map = null; mat.color.setHex(TROUSERS[(k + m) % TROUSERS.length]).convertSRGBToLinear(); mat.roughness = 0.9; }
          if (/cap/i.test(nm)) { mat.color.setHex(m === 0 ? 0xeeeeea : 0x22262c).convertSRGBToLinear(); mat.roughness = 0.9; }
          if (/shoe/i.test(nm)) { mat.map = null; mat.color.setRGB(0.62, 0.62, 0.6); }
          o.material = mat; withCSM?.(mat);
        });
        // two golfers a few metres apart, both looking up the hole toward the green
        const side = m === 0 ? -1.6 : 1.8, back = m === 0 ? 0 : -1.2;
        const px = spot[0] - dir[1] * side + dir[0] * back, pz = spot[1] + dir[0] * side + dir[1] * back;
        root.position.set(px, course.height(px, pz), pz);
        root.rotation.y = Math.atan2(dir[0], dir[1]) + (rnd() - 0.5) * 0.6;
        const mixer = new THREE.AnimationMixer(root);
        if (idle) { const a = mixer.clipAction(idle); a.play(); a.time = rnd() * idle.duration; a.timeScale = 0.85 + rnd() * 0.3; }
        mixer.update(0.01);
        mixers.push(mixer); g.add(root);
      }
      g.visible = false; scene.add(g);
      this.groups.push({ g, hole: hi, mixers, x: spot[0], z: spot[1], dir });
      k++;
    });
  }
  // each golfer's bag stands on its stand a couple of metres off, behind them
  async addBags(url, withCSM) {
    const gl = await new GLTFLoader().loadAsync(url);
    gl.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; withCSM?.(o.material); } });
    for (const G of this.groups) {
      G.g.children.slice(0, 2).forEach((root, m) => {
        const bag = gl.scene.clone();
        const d = G.dir, sx = m === 0 ? -1 : 1;
        const x = root.position.x - d[0] * 2.2 + -d[1] * sx * 1.1, z = root.position.z - d[1] * 2.2 + d[0] * sx * 1.1;
        bag.position.set(x, this.course.height(x, z), z);
        bag.rotation.y = Math.atan2(d[0], d[1]) + Math.PI + sx * 0.5;
        G.g.add(bag);
      });
    }
  }
  // skinned meshes skip three's per-mesh culling (their bind-pose boxes are wrong), so cull whole groups here: only
  // groups in view are drawn and animated (far ones at a lower rate), and only near ones cast shadows
  update(dt, camera, holeIdx, hidden = false) {
    const c = camera.position;
    if (!this.fr) { this.fr = new THREE.Frustum(); this.pv = new THREE.Matrix4(); this.sph = new THREE.Sphere(new THREE.Vector3(), 5); this.n = 0; }
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this.fr.setFromProjectionMatrix(this.pv);
    this.n++;
    for (const G of this.groups) {
      const d = Math.hypot(G.x - c.x, G.z - c.z);
      let on = !hidden && G.hole !== holeIdx && d > 35 && d < 420;
      if (on) { this.sph.center.set(G.x, this.course.height(G.x, G.z) + 1, G.z); on = this.fr.intersectsSphere(this.sph); }
      G.g.visible = on;
      if (!on) { G.acc = 0; continue; }
      const sh = d < 110;
      if (G.sh !== sh) { G.sh = sh; G.g.traverse(o => { if (o.isMesh) o.castShadow = sh; }); }
      G.acc = (G.acc || 0) + dt;
      const every = d < 150 ? 1 : 3;
      if (this.n % every === 0) { for (const m of G.mixers) m.update(G.acc); G.acc = 0; }
    }
  }
}
