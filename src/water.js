// Pacific ocean off Pebble Beach.
//  - one camera-centred polar grid out past the true (earth-curved) horizon, so the sea ends in a crisp line
//  - a randomized directional Gerstner spectrum (WNW groundswell, NW wind sea, short chop): the long components
//    displace the grid, every component shades per pixel, filtered by the pixel footprint (no shimmer at range),
//    the filtered-out slope variance widens the sun glint and blurs the sky reflection instead
//  - a shore-parallel breaking swell, surf on the rocks, white water trails, swash and shoreline lace, all driven
//    by an exact distance-to-land field computed from the sea mask in a worker (src/ocean/fields.worker.js)
//  - Fresnel reflection of the PMREM sky (roughness-aware), depth-absorbed body colour, light through crests,
//    kelp canopy from the aerial photo, transparency over the lidar sea floor in the shallows, horizon haze
import * as THREE from 'three';
import { makeSpectrum, NW, NS } from './ocean/spectrum.js';
import { VS, FS, TILE_VS, TILE_FS } from './ocean/shaders.js';
import { CLOUD, CLOUD_GLSL } from './cloudshadow.js';

export const SEA_LEVEL = 0.95;

const NA = 320;              // angular segments of the polar grid
const R_MAX = 52000;         // metres; beyond the horizon for any camera under ~150 m

function polarGrid() {
  const q = 1 + (Math.PI * 2) / NA;
  const radii = [0];
  let r = 0.25;
  while (r < R_MAX) { radii.push(r); r = r * q + 0.25; }
  radii.push(R_MAX);
  const nr = radii.length;
  const pos = new Float32Array(nr * NA * 3);
  for (let i = 0; i < nr; i++) for (let j = 0; j < NA; j++) {
    const a = (j / NA) * Math.PI * 2, k = (i * NA + j) * 3;
    pos[k] = Math.cos(a) * radii[i]; pos[k + 1] = 0; pos[k + 2] = Math.sin(a) * radii[i];
  }
  const idx = new Uint32Array((nr - 1) * NA * 6);
  let n = 0;
  for (let i = 0; i < nr - 1; i++) for (let j = 0; j < NA; j++) {
    const a = i * NA + j, b = i * NA + (j + 1) % NA, c = (i + 1) * NA + j, d = (i + 1) * NA + (j + 1) % NA;
    idx[n++] = a; idx[n++] = b; idx[n++] = c; idx[n++] = b; idx[n++] = d; idx[n++] = c;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), R_MAX);
  return g;
}

function buildFields(course) {
  const abs = (f) => new URL(`${course.base}/${f}`, location.href).href;
  return new Promise((resolve, reject) => {
    const wk = new Worker(new URL('./ocean/fields.worker.js', import.meta.url), { type: 'module' });
    wk.onmessage = (e) => { wk.terminate(); e.data.error ? reject(new Error(e.data.error)) : resolve(e.data); };
    wk.onerror = (e) => { wk.terminate(); reject(new Error(e.message || 'ocean field worker failed')); };
    wk.postMessage({ waterUrl: abs('water.png'), surfaceUrl: abs('surface.png'), colorUrl: abs('color.jpg'), w: course.hw, h: course.hh });
  });
}

export class Ocean {
  constructor(course, sky) {
    this.course = course; this.sky = sky;
    this.time = 0;
  }

  async init() {
    const c = this.course;
    const { field, foam } = await buildFields(c);
    const fieldTex = new THREE.DataTexture(field, c.hw, c.hh, THREE.RGBAFormat);
    fieldTex.minFilter = THREE.LinearFilter; fieldTex.magFilter = THREE.LinearFilter;
    fieldTex.wrapS = fieldTex.wrapT = THREE.ClampToEdgeWrapping; fieldTex.needsUpdate = true;
    const foamTex = new THREE.DataTexture(foam, 512, 512, THREE.RGBAFormat);
    foamTex.wrapS = foamTex.wrapT = THREE.RepeatWrapping;
    foamTex.minFilter = THREE.LinearMipmapLinearFilter; foamTex.magFilter = THREE.LinearFilter;
    foamTex.generateMipmaps = true; foamTex.anisotropy = 8; foamTex.needsUpdate = true;

    // tileable smooth value-noise lattice: random values blurred so a bilinear fetch has no visible creases
    // four independent channels (wave-group fields use all four, other noise uses R)
    const N = 256, nz = new Uint8Array(N * N * 4);
    let sd = 977;
    for (let ch = 0; ch < 4; ch++) {
      const raw = new Float32Array(N * N), blur = new Float32Array(N * N);
      for (let i = 0; i < N * N; i++) { sd = (sd * 1664525 + 1013904223) >>> 0; raw[i] = sd / 4294967296; }
      let lo = 1, hi = 0;
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        let s = 0, w = 0;
        for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
          const k = (i === 0 ? 2 : 1) * (j === 0 ? 2 : 1);
          s += raw[((y + j + N) % N) * N + ((x + i + N) % N)] * k; w += k;
        }
        blur[y * N + x] = s / w; lo = Math.min(lo, s / w); hi = Math.max(hi, s / w);
      }
      for (let i = 0; i < N * N; i++) nz[i * 4 + ch] = Math.round((blur[i] - lo) / (hi - lo) * 255);
    }
    const noiseTex = new THREE.DataTexture(nz, N, N, THREE.RGBAFormat);
    noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
    noiseTex.minFilter = noiseTex.magFilter = THREE.LinearFilter; noiseTex.needsUpdate = true;

    const spec = makeSpectrum();
    this.waves = spec.long;
    this.short = spec.short;
    const WA = this.waves.map(w => new THREE.Vector4(w.dx, w.dz, w.k, w.A));
    const WB = this.waves.map(w => new THREE.Vector4(w.omega, 0, w.Q, 0));

    // short-wave slope tile: re-rendered every frame, mipmapped + anisotropic, sampled by the ocean
    this.tileRT = new THREE.WebGLRenderTarget(512, 512, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false,
      generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8,
    });
    this.tileU = {
      uSA: { value: this.short.map(w => new THREE.Vector4(w.dx, w.dz, w.k, w.A)) },
      uSB: { value: this.short.map(w => new THREE.Vector4(w.omega, 0, w.Q, 0)) },
    };
    this.tileScene = new THREE.Scene();
    this.tileCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: this.tileU, vertexShader: TILE_VS, fragmentShader: TILE_FS, depthTest: false, depthWrite: false,
    }));
    quad.frustumCulled = false;
    this.tileScene.add(quad);

    this.uniforms = {
      uTime: { value: 0 },
      uHeight: { value: c.heightTexture() },
      uHSize: { value: new THREE.Vector2(c.hw, c.hh) },
      uMin: { value: new THREE.Vector2(c.minX, c.minZ) },
      uSize: { value: new THREE.Vector2(c.maxX - c.minX, c.maxZ - c.minZ) },
      uField: { value: fieldTex },
      uFoamTex: { value: foamTex },
      uNoise: { value: noiseTex },
      uTile: { value: this.tileRT.texture },
      uWA: { value: WA },
      uWB: { value: WB },
      uOrigin: { value: new THREE.Vector2() },
      uCenter: { value: new THREE.Vector2() },
      uEnv: { value: this.sky.envRT ? this.sky.envRT.texture : null },
      uEnvRot: { value: 0 },
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uSunColor: { value: new THREE.Color(1, 1, 1) },
      uSunI: { value: 40 },
      uSunE: { value: 4 },
      uCam: { value: new THREE.Vector3() },
      uSea: { value: SEA_LEVEL },
      uSwell: { value: 1.0 },
      uFogColor: { value: new THREE.Color(0.7, 0.8, 0.9) },
      uFogDensity: { value: 0.0001 },
      uExposure: { value: 1 },
    };
    this.material = new THREE.ShaderMaterial({
      uniforms: Object.assign(this.uniforms, CLOUD), vertexShader: VS, fragmentShader: CLOUD_GLSL + FS,
      transparent: true, depthWrite: true,
    });
    this.mesh = new THREE.Mesh(polarGrid(), this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.name = 'ocean-surface';
    this.group = new THREE.Group();
    this.group.add(this.mesh);
    this.group.name = 'ocean';
    return this;
  }

  update(dt, camera) {
    const u = this.uniforms;
    this.time += dt;
    u.uTime.value = this.time;
    u.uCam.value.copy(camera.position);
    u.uCenter.value.set(camera.position.x, camera.position.z);
    // wave phases at a snapped origin, in double precision on the CPU (no float drift over time or distance)
    const ox = Math.round(camera.position.x / 256) * 256, oz = Math.round(camera.position.z / 256) * 256;
    u.uOrigin.value.set(ox, oz);
    const TAU = Math.PI * 2;
    for (let i = 0; i < NW; i++) {
      const w = this.waves[i];
      let ph = (w.k * (w.dx * ox + w.dz * oz) - w.omega * this.time + w.phase0) % TAU;
      if (ph < 0) ph += TAU;
      u.uWB.value[i].y = ph;
    }
    for (let i = 0; i < NS; i++) {
      const w = this.short[i];
      let ph = (w.phase0 - w.omega * this.time) % TAU;
      if (ph < 0) ph += TAU;
      this.tileU.uSB.value[i].y = ph;
    }
    const r = this.sky.renderer;
    if (r) {
      const prev = r.getRenderTarget(), ac = r.autoClear, xr = r.xr.enabled;
      r.xr.enabled = false; r.autoClear = true;
      r.setRenderTarget(this.tileRT);
      r.render(this.tileScene, this.tileCam);
      r.setRenderTarget(prev);
      r.autoClear = ac; r.xr.enabled = xr;
    }
    u.uSunDir.value.copy(this.sky.sunDir);
    u.uSunColor.value.copy(this.sky.sunColor);
    u.uSunE.value = this.sky.sunI ?? (this.sky.cfg ? this.sky.cfg.sun : 4);
    if (this.sky.envRT) u.uEnv.value = this.sky.envRT.texture;
    u.uEnvRot.value = this.sky.yaw || 0;
  }
}
