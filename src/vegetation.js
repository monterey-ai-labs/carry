// Trees: instanced Blender-built Monterey cypress / Monterey pine GLBs with distance LOD; ball-tree collisions.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const SPECIES = [
  { name: 'cypress_a', h: 14.1, w: 19.7 }, { name: 'cypress_b', h: 10.5, w: 16.8 }, { name: 'cypress_c', h: 17.5, w: 23.7 },
  { name: 'pine_a', h: 23.5, w: 13.2 }, { name: 'pine_b', h: 21.5, w: 19.4 },
];
const NEAR = 60, MID = 330, FAR = 3200, MAX_NEAR = 110, MAX_MID = 1100, SHADOW_MID = 200;

// Impostor: the LOD1 tree rendered from 8 azimuths into an atlas; drawn as a camera-facing quad picking the nearest view.
function bakeImpostor(renderer, parts, sp) {
  const N = 8, S = 256;
  const rt = new THREE.WebGLRenderTarget(S * N, S, { samples: 4 });
  const scene = new THREE.Scene();
  const grp = new THREE.Group();
  for (const { geo, mat } of parts) grp.add(new THREE.Mesh(geo, mat));
  scene.add(grp);
  scene.add(new THREE.HemisphereLight(0xcfe3ff, 0x3a3020, 1.6));
  const d = new THREE.DirectionalLight(0xfff1dd, 2.2); d.position.set(0.5, 1, 0.3); scene.add(d);
  const box = new THREE.Box3().setFromObject(grp);
  const half = Math.max(box.max.x - box.min.x, box.max.z - box.min.z, box.max.y - box.min.y) * 0.55;
  const cy = (box.max.y + box.min.y) / 2;
  const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 200);
  const prevT = renderer.getRenderTarget(), prevC = new THREE.Color(); renderer.getClearColor(prevC); const prevA = renderer.getClearAlpha();
  const prevTM = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping;
  renderer.setRenderTarget(rt); renderer.setClearColor(0x2a3a20, 0); renderer.clear();
  rt.scissorTest = true;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    cam.position.set(Math.sin(a) * 80, cy, Math.cos(a) * 80); cam.lookAt(0, cy, 0);
    rt.viewport.set(i * S, 0, S, S); rt.scissor.set(i * S, 0, S, S);
    renderer.setRenderTarget(rt);
    renderer.render(scene, cam);
  }
  rt.scissorTest = false;
  renderer.setRenderTarget(prevT); renderer.setClearColor(prevC, prevA); renderer.toneMapping = prevTM;
  rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
  return { tex: rt.texture, half, cy, N };
}

function impostorMesh(imp, cap) {
  const g = new THREE.PlaneGeometry(1, 1);
  const mat = new THREE.MeshBasicMaterial({ map: imp.tex, alphaTest: 0.45, transparent: false, side: THREE.DoubleSide, fog: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uN = { value: imp.N }; sh.uniforms.uHalf = { value: imp.half }; sh.uniforms.uCy = { value: imp.cy };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uN; uniform float uHalf; uniform float uCy; varying float vTile;')
      .replace('#include <begin_vertex>', `
  vec3 org = (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float sc = length(instanceMatrix[0].xyz); float scy = length(instanceMatrix[1].xyz);
  vec3 toCam = cameraPosition - org; toCam.y = 0.0; toCam = normalize(toCam);
  vec3 ax = normalize(instanceMatrix[0].xyz); vec3 az = normalize(instanceMatrix[2].xyz);
  float ang = atan(dot(toCam, ax), dot(toCam, az));
  vTile = mod(floor(ang / 6.2831853 * uN + 0.5), uN);
  vec3 right = vec3(toCam.z, 0.0, -toCam.x);
  vec3 transformed = org + right * position.x * 2.0 * uHalf * sc + vec3(0.0, (uCy + position.y * 2.0 * uHalf) * scy, 0.0);`)
      .replace('#include <project_vertex>', 'vec4 mvPosition = viewMatrix * vec4(transformed, 1.0); gl_Position = projectionMatrix * mvPosition;')
      .replace('#include <worldpos_vertex>', '');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uN; varying float vTile;')
      .replace('#include <map_fragment>', 'vec4 sampledDiffuseColor = texture2D(map, vec2((vTile + vMapUv.x) / uN, vMapUv.y)); diffuseColor *= sampledDiffuseColor;');
  };
  mat.customProgramCacheKey = () => 'imp' + imp.N;
  const im = new THREE.InstancedMesh(g, mat, cap);
  im.count = 0; im.frustumCulled = false; im.castShadow = false;
  return im;
}

export async function loadParts(loader, url, opts = {}) {
  const g = await loader.loadAsync(url);
  g.scene.updateMatrixWorld(true);
  const parts = [];
  // crown volume (all foliage meshes of this model): drives the crown normal + inner-crown occlusion below
  const crown = { c: new THREE.Vector3(), r: new THREE.Vector3(1, 1, 1), box: new THREE.Box3() };
  g.scene.traverse((o) => {
    if (!o.isMesh) return;
    const geo = o.geometry.clone();
    geo.applyMatrix4(o.matrixWorld);
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    for (const m of mats) {
      if (m.alphaTest > 0 || m.transparent || m.alphaMap || (m.map && m.name.toLowerCase().includes('leaf'))) {
        m.alphaToCoverage = true; m.transparent = false; m.alphaTest = Math.max(m.alphaTest, 0.35);
        if (!m.userData.foliage) {
          m.userData.foliage = true;
          m.userData.crown = crown;
          m.color.multiply(new THREE.Color(0.8, 0.86, 0.76));   // Monterey cypress / pine: dark olive foliage
          // needles/scale leaves are matte: glossy cards Fresnel-reflect the sky and read as grey paper from below
          m.roughness = Math.max(m.roughness ?? 1, 0.88); m.metalness = 0; m.envMapIntensity = 0.6;
          const prev = m.onBeforeCompile;
          m.onBeforeCompile = (sh, r) => {
            prev?.call(m, sh, r);
            const cr = m.userData.crown;
            sh.uniforms.uCrownC = { value: cr.c }; sh.uniforms.uCrownR = { value: cr.r };
            // a crown is lit like one soft volume: blend each card's normal toward the direction from the crown
            // centre (sun side bright, far side falling off), and darken foliage deep inside and low in the crown
            sh.vertexShader = sh.vertexShader
              .replace('#include <common>', '#include <common>\nuniform vec3 uCrownC; uniform vec3 uCrownR; varying vec3 vCrownN; varying float vCrownAO;')
              .replace('#include <defaultnormal_vertex>', `#include <defaultnormal_vertex>
  {
    vec3 rel = (position - uCrownC) / uCrownR;
    vec3 cn = rel; cn.y = cn.y * 0.8 + 0.25;
    #ifdef USE_INSTANCING
      cn = mat3(instanceMatrix) * cn;
    #endif
    vCrownN = normalize(normalMatrix * cn);
    float rr = length(rel);
    vCrownAO = mix(0.42, 1.0, smoothstep(0.25, 0.95, rr)) * mix(0.72, 1.0, smoothstep(-0.9, 0.5, rel.y));
  }`);
            sh.fragmentShader = sh.fragmentShader
              .replace('#include <common>', '#include <common>\nvarying vec3 vCrownN; varying float vCrownAO;')
              .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
  { vec3 cnf = normalize(vCrownN); normal = normalize(cnf + 0.6 * normal * sign(dot(normal, cnf) + 0.001)); }`);
            // dense conifer foliage is a muted olive, not the texture's saturated leaf green
            sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11))), diffuseColor.rgb, 0.72) * vec3(0.95, 1.0, 0.92);`);
            // leaves transmit sunlight: light the side facing away from the sun too, and lift the sky fill
            sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  #if NUM_DIR_LIGHTS > 0
  {
    vec3 sd = directionalLights[0].direction;
    float back = max(0.0, dot(-normal, sd));
    float vs = pow(max(0.0, dot(normalize(vViewPosition), sd)), 4.0);   // looking toward the sun through the leaves
    reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.0, 1.05, 0.7) * directionalLights[0].color * (0.22 * back + 0.5 * vs);
  }
  #endif
  reflectedLight.indirectDiffuse *= 1.45 * vCrownAO;
  reflectedLight.directDiffuse *= mix(1.0, vCrownAO, 0.3) * 1.12;
  reflectedLight.directSpecular *= 0.3; reflectedLight.indirectSpecular *= 0.15;`);
          };
        }
      }
      else if (opts.tree && !m.userData.bark) {
        m.userData.bark = true; m.color.multiply(new THREE.Color(1.15, 1.08, 1.04));   // grey-brown fibrous bark
        // shaded bark is lit by the turf and the canopy, not only blue sky: warm, green-tinted fill so backlit
        // trunks read grey-brown, not purple-black
        const prevB = m.onBeforeCompile;
        m.onBeforeCompile = (sh, r) => {
          prevB?.call(m, sh, r);
          sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.indirectDiffuse *= vec3(1.2, 1.22, 0.95);`);
        };
      }
      m.side = THREE.DoubleSide;
    }
    if (mats.some(m => m.userData.foliage)) { geo.computeBoundingBox(); crown.box.union(geo.boundingBox); }
    parts.push({ geo, mat: mats.length > 1 ? mats : mats[0] });
  });
  if (!crown.box.isEmpty()) {
    crown.box.getCenter(crown.c);
    crown.box.getSize(crown.r).multiplyScalar(0.5).max(new THREE.Vector3(0.3, 0.3, 0.3));
  }
  return parts;
}

export class Trees {
  constructor(scene, course, withCSM, renderer) { this.renderer = renderer; this.scene = scene; this.course = course; this.withCSM = withCSM; this.lastCam = new THREE.Vector3(1e9, 0, 0); }

  async init(assetBase, coursePath) {
    const data = await (await fetch(`${coursePath}/trees.json`)).json();
    // [x, z, y, height, crownR, species, rot]; drop canopy points that leaked onto the sea, the beach or wave-washed rock
    this.list = data.trees.filter(t => {
      const s = this.course.surfaceName(t[0], t[1]);
      return !(s === 'water' || s === 'beach' || (s === 'rock' && this.course.height(t[0], t[1]) < 3));
    });
    const loader = new GLTFLoader();
    this.groups = [];
    const dummy = new THREE.Object3D();
    for (let s = 0; s < SPECIES.length; s++) {
      const sp = SPECIES[s];
      const [lod0, lod1] = await Promise.all([loadParts(loader, `${assetBase}/glb/${sp.name}.glb`, { tree: true }), loadParts(loader, `${assetBase}/glb/${sp.name}_lod1.glb`, { tree: true })]);
      const members = this.list.map((t, i) => i).filter(i => this.list[i][5] === s);
      const mk = (parts, cap) => parts.map(({ geo, mat }) => {
        const im = new THREE.InstancedMesh(geo, mat, cap);
        im.count = 0; im.castShadow = true; im.receiveShadow = true; im.frustumCulled = false;
        for (const m of (Array.isArray(mat) ? mat : [mat])) if (!m.userData.csm) { m.userData.csm = true; this.withCSM(m); }
        this.scene.add(im);
        return im;
      });
      const imp = bakeImpostor(this.renderer, lod1, sp);
      const far = impostorMesh(imp, members.length); this.scene.add(far);
      this.groups.push({ sp, members, near: mk(lod0, Math.min(MAX_NEAR, members.length)), mid: mk(lod1, Math.min(500, members.length)), midN: mk(lod1, Math.min(MAX_MID, members.length)), far: [far] });
      for (const im of this.groups[this.groups.length - 1].midN) im.castShadow = false;
    }
    // matrices per tree
    this.mats = this.list.map((t) => {
      const sp = SPECIES[t[5]];
      const sc = t[3] / sp.h;
      const sxz = THREE.MathUtils.clamp((t[4] * 2) / sp.w, sc * 0.6, sc * 1.5);
      dummy.position.set(t[0], this.course.height(t[0], t[1]), t[1]);
      dummy.rotation.set(0, -t[6], 0);
      dummy.scale.set(sxz, sc, sxz);
      dummy.updateMatrix();
      return dummy.matrix.clone();
    });
    // spatial hash for collisions (10 m cells)
    this.hash = new Map();
    this.list.forEach((t, i) => {
      const r = t[4] + 0.5;
      for (let a = Math.floor((t[0] - r) / 10); a <= Math.floor((t[0] + r) / 10); a++)
        for (let b = Math.floor((t[1] - r) / 10); b <= Math.floor((t[1] + r) / 10); b++) {
          const k = `${a},${b}`;
          if (!this.hash.has(k)) this.hash.set(k, []);
          this.hash.get(k).push(i);
        }
    });
    return this;
  }

  update(camera, force = false) {
    const c = camera.position;
    if (!force && c.distanceTo(this.lastCam) < 6) return;
    this.lastCam.copy(c);
    for (const g of this.groups) {
      let nn = 0, nm = 0, nm2 = 0, nf = 0;
      const nearCap = g.near[0]?.instanceMatrix.count ?? 0, midCap = g.mid[0]?.instanceMatrix.count ?? 0, mid2Cap = g.midN[0]?.instanceMatrix.count ?? 0;
      for (const i of g.members) {
        const t = this.list[i];
        const dx = t[0] - c.x, dz = t[1] - c.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < NEAR * NEAR && nn < nearCap) { for (const im of g.near) im.setMatrixAt(nn, this.mats[i]); nn++; }
        else if (d2 < SHADOW_MID * SHADOW_MID && nm < midCap) { for (const im of g.mid) im.setMatrixAt(nm, this.mats[i]); nm++; }
        else if (d2 < MID * MID && nm2 < mid2Cap) { for (const im of g.midN) im.setMatrixAt(nm2, this.mats[i]); nm2++; }
        else if (d2 < FAR * FAR) { for (const im of g.far) im.setMatrixAt(nf, this.mats[i]); nf++; }
      }
      for (const im of g.near) { im.count = nn; im.instanceMatrix.needsUpdate = true; }
      for (const im of g.mid) { im.count = nm; im.instanceMatrix.needsUpdate = true; }
      for (const im of g.midN) { im.count = nm2; im.instanceMatrix.needsUpdate = true; }
      for (const im of g.far) { im.count = nf; im.instanceMatrix.needsUpdate = true; }
    }
  }

  // does a trunk stand within r of the ground segment a->b (camera to golfer)? keeps the address camera from
  // looking through or sitting inside a trunk
  trunkNear(ax, az, bx, bz, r = 0.9) {
    const mx = (ax + bx) / 2, mz = (az + bz) / 2, dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const cell = this.hash.get(`${Math.floor(mx / 10) + a},${Math.floor(mz / 10) + b}`);
      if (!cell) continue;
      for (const i of cell) {
        const t = this.list[i];
        const f = Math.max(0, Math.min(1, ((t[0] - ax) * dx + (t[1] - az) * dz) / l2));
        const ex = ax + dx * f - t[0], ez = az + dz * f - t[1], tr = 0.25 + t[3] * 0.03;   // trunk radius grows with height
        if (ex * ex + ez * ez < (tr + r) ** 2) return true;
      }
    }
    return false;
  }

  // is a point inside (or within margin of) any drawn crown? used to keep cameras out of foliage
  inCrown(x, y, z, margin = 1.5) {
    const k = `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const cell = this.hash.get(`${Math.floor(x / 10) + a},${Math.floor(z / 10) + b}`);
      if (!cell) continue;
      for (const i of cell) {
        const t = this.list[i];
        const r = t[4] * 1.15 + margin, h = t[3];
        const dx = x - t[0], dz = z - t[1], yy = y - t[2];
        if (yy > h + margin) continue;
        const cy = h * 0.62, ry = h * 0.45 + margin;
        if ((dx * dx + dz * dz) / (r * r) + ((yy - cy) * (yy - cy)) / (ry * ry) < 1) return true;
        if (yy < h * 0.5 && dx * dx + dz * dz < (0.8 + margin) ** 2) return true;
      }
    }
    return false;
  }

  // Ball vs trees during flight. Crown = ellipsoid of branches (porous): chance to hit per metre travelled.
  collider() {
    return (s, rng) => {
      const x = s.p[0], z = s.p[2];
      const k = `${Math.floor(x / 10)},${Math.floor(z / 10)}`;
      const cell = this.hash.get(k);
      if (!cell) return null;
      for (const i of cell) {
        const t = this.list[i];
        const gy = t[2];
        const h = t[3], r = t[4] * 0.82;
        const dx = x - t[0], dz = z - t[1];
        const y = s.p[1] - gy;
        // trunk: solid cylinder r 0.25 m up to 35% height
        if (y < h * 0.4 && dx * dx + dz * dz < 0.09) {
          const n = [dx, 0, dz]; const l = Math.hypot(dx, dz) || 1; n[0] /= l; n[2] /= l;
          const vn = s.v[0] * n[0] + s.v[2] * n[2];
          if (vn < 0) { s.v[0] -= 1.5 * vn * n[0]; s.v[2] -= 1.5 * vn * n[2]; s.v[0] *= 0.6; s.v[1] *= 0.6; s.v[2] *= 0.6; return 'trunk'; }
        }
        // crown: flattened ellipsoid centred at 70% height
        const cy = h * 0.68, ry = h * 0.32;
        const e = (dx * dx + dz * dz) / (r * r) + ((y - cy) * (y - cy)) / (ry * ry);
        if (e < 1) {
          const sp = Math.hypot(s.v[0], s.v[1], s.v[2]);
          // porous canopy: chance of striking a branch per metre travelled, denser toward the crown centre
          const ds = sp * 0.002;
          const pHit = 1 - Math.exp(-0.22 * ds * (1.05 - e) * (1.05 - e));
          if (rng() < pHit) {
            // branch strike: lose speed, random deflection, spin killed
            const k2 = 0.25 + 0.45 * rng();
            s.v[0] = s.v[0] * k2 + (rng() - 0.5) * sp * 0.3; s.v[2] = s.v[2] * k2 + (rng() - 0.5) * sp * 0.3;
            s.v[1] = s.v[1] * k2 * 0.5 - rng() * 2;
            s.w[0] *= 0.3; s.w[1] *= 0.3; s.w[2] *= 0.3;
            return 'branch';
          }
        }
      }
      return null;
    };
  }
}
