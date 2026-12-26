// Instanced ground cover (iceplant, tussocks, shrubs, ferns) placed by tools/build_ground.py; only the nearest few
// hundred of each type are drawn, refreshed when the camera moves.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadParts } from './vegetation.js';

const TYPES = [
  { name: 'iceplant_clump', range: 110, cap: 700 },
  { name: 'grass_clump_a', range: 70, cap: 700, sy: 1.6 },
  { name: 'shrub_a', range: 140, cap: 180, sy: 1.4 },
  { name: 'shrub_b', range: 160, cap: 160 },
  { name: 'shrub_c', range: 140, cap: 180, sy: 1.2 },
  { name: 'fern', range: 80, cap: 120 },
];
const CELL = 25;

export class Ground {
  constructor(scene, course, withCSM) { this.scene = scene; this.course = course; this.withCSM = withCSM; this.last = new THREE.Vector3(1e9, 0, 0); }

  async init(assetBase, coursePath) {
    const buf = await (await fetch(`${coursePath}/ground.bin`)).arrayBuffer();
    const a = new Float32Array(buf);
    const n = a.length / 5;
    this.items = [];
    this.grid = new Map();
    for (let i = 0; i < n; i++) {
      const x = a[i * 5], z = a[i * 5 + 1];
      const it = { x, z, y: this.course.height(x, z), rot: a[i * 5 + 2], s: a[i * 5 + 3], t: a[i * 5 + 4] | 0 };
      this.items.push(it);
      const k = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
      if (!this.grid.has(k)) this.grid.set(k, []);
      this.grid.get(k).push(it);
    }
    const loader = new GLTFLoader();
    this.meshes = [];
    for (let t = 0; t < TYPES.length; t++) {
      const parts = await loadParts(loader, `${assetBase}/glb/${TYPES[t].name}.glb`);
      const ms = parts.map((p) => {
        const mats = Array.isArray(p.mat) ? p.mat : [p.mat];
        mats.forEach((m) => this.withCSM?.(m));
        if (t === 0) mats.forEach((m) => {
          // the scan's yellow flowers read as flat yellow slabs at range: keep only a few, the rest become red-tinged leaf
          const prev = m.onBeforeCompile;
          m.onBeforeCompile = (sh, r) => {
            prev?.call(m, sh, r);
            // Carpobrotus on the Monterey bluffs: dull blue-green succulent mats, red-tipped, rarely in flower
            sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', `
  { vec3 c = diffuseColor.rgb; float l = dot(c, vec3(0.3, 0.59, 0.11));
    vec3 leaf = vec3(0.034, 0.056, 0.022) * (0.6 + 1.4 * l);
    float tip = smoothstep(0.55, 0.85, vnoiseIce(vViewPosition.xy * 0.0 + gl_FragCoord.xy * 0.002));
    diffuseColor.rgb = mix(leaf, leaf * vec3(1.6, 0.8, 0.8), tip * 0.35); }
#include <alphatest_fragment>`).replace('#include <common>', `#include <common>
float vnoiseIce(vec2 p){ return fract(sin(dot(floor(p), vec2(12.9898, 78.233))) * 43758.5453); }`);
          };
          m.roughnessMap = null; m.metalnessMap = null; m.roughness = 0.92; m.metalness = 0; m.envMapIntensity = 0.45;
          m.needsUpdate = true;
        });
        const im = new THREE.InstancedMesh(p.geo, p.mat, TYPES[t].cap);
        im.count = 0; im.frustumCulled = false; im.castShadow = t >= 2 && t <= 4; im.receiveShadow = true;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.scene.add(im);
        return im;
      });
      this.meshes.push(ms);
    }
    this.count = n;
  }

  update(camera) {
    if (!this.meshes) return;
    const c = camera.position;
    if (c.distanceToSquared(this.last) < 16) return;
    this.last.copy(c);
    const maxR = 160;
    const cx = Math.floor(c.x / CELL), cz = Math.floor(c.z / CELL), rc = Math.ceil(maxR / CELL);
    const lists = TYPES.map(() => []);
    for (let i = -rc; i <= rc; i++) for (let j = -rc; j <= rc; j++) {
      const cell = this.grid.get(`${cx + i},${cz + j}`);
      if (!cell) continue;
      for (const it of cell) {
        const d2 = (it.x - c.x) ** 2 + (it.z - c.z) ** 2;
        const R = TYPES[it.t].range;
        if (d2 < R * R) lists[it.t].push([d2, it]);
      }
    }
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let t = 0; t < TYPES.length; t++) {
      const L = lists[t].sort((a, b) => a[0] - b[0]).slice(0, TYPES[t].cap);
      for (const im of this.meshes[t]) {
        for (let k = 0; k < L.length; k++) {
          const it = L[k][1];
          q.setFromAxisAngle(up, it.rot); p.set(it.x, it.y - 0.04, it.z); sc.set(it.s, it.s * (TYPES[t].sy || 1), it.s);
          m.compose(p, q, sc); im.setMatrixAt(k, m);
        }
        im.count = L.length; im.instanceMatrix.needsUpdate = true;
      }
    }
  }
}
