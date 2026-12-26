// Coastal rocks: scanned Poly Haven rock GLBs (baked by the Blender pipeline) instanced along the real shoreline.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadParts } from './vegetation.js';
import { SEA_LEVEL } from './water.js';

const TYPES = ['rock_coast_rocks_05', 'rock_coast_land_rocks_03', 'rock_coast_rocks_01', 'rock_coast_rocks_02'];
const NEAR = 70, FAR = [380, 800, 3000, 3000];

export class Rocks {
  constructor(scene, course, withCSM) {
    this.scene = scene; this.course = course; this.withCSM = withCSM;
    this.last = new THREE.Vector3(1e9, 0, 0); this.lastDir = new THREE.Vector3(); this.lastFov = 0;
    this.frustum = new THREE.Frustum(); this.pv = new THREE.Matrix4(); this.sph = new THREE.Sphere();
  }
  async init(assetBase, coursePath) {
    const data = await (await fetch(`${coursePath}/rocks.json`)).json();
    // types 2-3 were offshore tidal shelves scattered at random 3-25 m out (build_rocks.py step 3): not from real data,
    // and from above (map, flyover) they read as flat grey arrowheads on the water. Keep only the shoreline boulders.
    this.list = data.rocks.filter(r => r[5] < 2);
    const loader = new GLTFLoader();
    const dummy = new THREE.Object3D();
    this.mats = this.list.map((r) => {
      const [x, z, , sc, rot, t] = r;
      const gy = this.course.height(x, z);
      let y = gy;
      const tall = t === 0 ? 1.7 : t === 1 ? 1.5 : 1.0;
      if (gy < SEA_LEVEL) y = Math.max(gy, SEA_LEVEL - (t >= 2 ? 1.6 : 0.5) * sc * tall);
      else y = gy - 0.25 * sc;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(sc, sc * tall, sc);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    });
    // per-instance bounding spheres (generous: model radius ~1.2 m before scaling) for far-rock frustum culling
    this.spheres = this.list.map((r, i) => { const e = this.mats[i].elements; return [e[12], e[13], e[14], 1.6 * r[3] * 1.8]; });
    this.groups = [];
    for (let t = 0; t < TYPES.length; t++) {
      const [l0, l1] = await Promise.all([loadParts(loader, `${assetBase}/glb/${TYPES[t]}_lod0.glb`), loadParts(loader, `${assetBase}/glb/${TYPES[t]}_lod1.glb`)]);
      const members = this.list.map((r, i) => i).filter(i => this.list[i][5] === t);
      const mk = (parts, cap) => parts.map(({ geo, mat }) => {
        for (const m of (Array.isArray(mat) ? mat : [mat])) { m.side = THREE.FrontSide; m.color?.multiplyScalar(t >= 2 ? 0.42 : 0.72); if (t >= 2) { m.roughness = 0.5; m.color?.multiply(new THREE.Color(0.9, 0.95, 1.0)); } if (!m.userData.csm) { m.userData.csm = true; this.withCSM(m); } }
        const im = new THREE.InstancedMesh(geo, mat, cap);
        im.count = 0; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false; im.name = 'rocks';
        this.scene.add(im); return im;
      });
      const far = mk(l1, members.length); for (const im of far) im.castShadow = false;
      this.groups.push({ t, members, near: mk(l0, Math.min(members.length, t >= 2 ? 6 : 60)), far });
    }
    return this;
  }
  update(camera) {
    const c = camera.position;
    const dir = camera.getWorldDirection(new THREE.Vector3());
    // far rocks are culled to the view, so refresh on a turn or zoom as well as a move
    if (c.distanceTo(this.last) < 5 && dir.dot(this.lastDir) > 0.9995 && Math.abs(camera.fov - this.lastFov) < 2) return;
    this.last.copy(c); this.lastDir.copy(dir); this.lastFov = camera.fov;
    camera.updateMatrixWorld();
    this.pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.pv);
    // widen a little so a quick pan between refreshes never shows a missing rock at the frame edge
    for (const pl of this.frustum.planes) pl.constant += 40;
    for (const g of this.groups) {
      let nn = 0, nf = 0;
      const cap = g.near[0]?.instanceMatrix.count ?? 0;
      const near = g.t >= 2 ? 250 : NEAR;
      for (const i of g.members) {
        const r = this.list[i];
        const d = Math.hypot(r[0] - c.x, r[1] - c.z);
        if (d >= FAR[g.t]) continue;
        // everything (near detail too) is culled to the widened view: near rocks behind the camera were drawn
        // at full detail in the main pass and every shadow cascade (~1.7M triangles on hole 18, ~5 ms)
        const sp = this.spheres[i]; this.sph.center.set(sp[0], sp[1], sp[2]); this.sph.radius = sp[3];
        if (!this.frustum.intersectsSphere(this.sph)) continue;
        // full detail only where a rock is big on screen: radius grows with the rock's size
        const nearR = g.t >= 2 ? near : Math.min(near, 14 + 50 * r[3]);
        if (d < nearR && nn < cap) { for (const im of g.near) im.setMatrixAt(nn, this.mats[i]); nn++; }
        else {
          for (const im of g.far) im.setMatrixAt(nf, this.mats[i]); nf++;
        }
      }
      for (const im of g.near) { im.count = nn; im.instanceMatrix.needsUpdate = true; }
      for (const im of g.far) { im.count = nf; im.instanceMatrix.needsUpdate = true; }
    }
  }
}
