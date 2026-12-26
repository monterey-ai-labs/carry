// CDLOD terrain: one instanced grid, quadtree node selection by distance, geomorphing (no cracks), heights from the
// 1 m lidar texture (bicubic near the camera), shading from turf splats + aerial colour + scanned PBR detail arrays.
import * as THREE from 'three';

const G = 32;              // quads per node side
const LEAF = 8;            // leaf node size (m) -> 0.25 m spacing
const LEVELS = 12;         // root = 8 * 2^11 = 16 km
const RANGE_K = 2.7;

export const DETAIL_LAYERS = ['sand_01', 'coast_sand_01', 'cliff_side', 'forest_ground_04', 'leafy_grass', 'asphalt_02', 'seaside_rock', 'sparse_grass'];

async function loadImg(url) { const i = new Image(); i.src = url; await i.decode(); return i; }

export async function buildArray(urls, size = 1024, flipNormalGreen = false) {
  const data = new Uint8Array(size * size * 4 * urls.length);
  const cv = document.createElement('canvas'); cv.width = cv.height = size;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  for (let i = 0; i < urls.length; i++) {
    const img = await loadImg(urls[i]);
    ctx.clearRect(0, 0, size, size);
    ctx.drawImage(img, 0, 0, size, size);
    data.set(ctx.getImageData(0, 0, size, size).data, i * size * size * 4);
  }
  const t = new THREE.DataArrayTexture(data, size, size, urls.length);
  t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

export class Terrain {
  constructor(course, renderer) {
    this.course = course;
    this.renderer = renderer;
    this.ranges = [];
    for (let l = 0; l < LEVELS; l++) this.ranges.push(LEAF * Math.pow(2, l) * RANGE_K);
  }

  async init(assetBase) {
    const c = this.course;
    const loader = new THREE.TextureLoader();
    const load = (u, srgb) => new Promise(res => loader.load(u, t => {
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 8; t.flipY = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; res(t);
    }));
    const [splat0, splat1, color, waterT] = await Promise.all([
      load(`${c.base}/splat0.png`), load(`${c.base}/splat1.png`), load(`${c.base}/color.jpg`, true), load(`${c.base}/water.png`)]);
    this.diffArr = await buildArray(DETAIL_LAYERS.map(n => `${assetBase}/tex/${n}/diff.jpg`), 1024);
    this.diffArr.colorSpace = THREE.SRGBColorSpace;
    this.nrmArr = await buildArray(DETAIL_LAYERS.map(n => `${assetBase}/tex/${n}/nor.jpg`), 1024);
    this.mowTex = this.buildMowTexture();

    const geo = new THREE.InstancedBufferGeometry();
    const base = new THREE.PlaneGeometry(1, 1, G, G);
    base.rotateX(-Math.PI / 2);
    base.translate(0.5, 0, 0.5);
    geo.index = base.index;
    geo.setAttribute('position', base.getAttribute('position'));
    geo.setAttribute('uv', base.getAttribute('uv'));
    geo.setAttribute('normal', base.getAttribute('normal'));
    this.maxNodes = 4096;
    this.nodeAttr = new THREE.InstancedBufferAttribute(new Float32Array(this.maxNodes * 4), 4);
    this.nodeAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aNode', this.nodeAttr);
    geo.instanceCount = 0;
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    geo.boundingBox = new THREE.Box3(new THREE.Vector3(-1e6, -100, -1e6), new THREE.Vector3(1e6, 400, 1e6));
    this.geometry = geo;

    this.uniforms = {
      uHeight: { value: c.heightTexture() },
      uNrm: { value: c.normalTexture() },
      uSplat0: { value: splat0 }, uSplat1: { value: splat1 }, uColor: { value: color }, uWaterT: { value: waterT },
      uDiff: { value: this.diffArr }, uDNrm: { value: this.nrmArr }, uMow: { value: this.mowTex }, uFbm: { value: fbmTexture() },
      uHSize: { value: new THREE.Vector2(c.hw, c.hh) },
      uMin: { value: new THREE.Vector2(c.minX, c.minZ) },
      uSize: { value: new THREE.Vector2(c.maxX - c.minX, c.maxZ - c.minZ) },
      uCam: { value: new THREE.Vector3() },
      uCamH: { value: 2 },
      uRanges: { value: this.ranges },
      uSeason: { value: 0 },
      uWet: { value: 0 },
    };
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 });
    mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, this.uniforms); patchShader(sh, false); };
    mat.customProgramCacheKey = () => 'terrain-v1';
    this.material = mat;
    const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    depth.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, this.uniforms); patchShader(sh, true); };
    depth.customProgramCacheKey = () => 'terrain-depth-v1';
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.customDepthMaterial = depth;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = true;
    this.mesh.name = 'terrain';
    return this;
  }

  buildMowTexture() {
    // direction of the nearest hole centre line (fairway stripes follow the hole), 4 m grid
    const c = this.course;
    const res = 4, w = Math.ceil((c.maxX - c.minX) / res), h = Math.ceil((c.maxZ - c.minZ) / res);
    const segs = [];
    for (const hole of c.holes) {
      const L = hole.line;
      for (let i = 0; i < L.length - 1; i++) segs.push([L[i][0], L[i][1], L[i + 1][0], L[i + 1][1]]);
    }
    const data = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const x = c.minX + (i + 0.5) * res, z = c.minZ + (j + 0.5) * res;
      let best = 1e18, bd = [1, 0];
      for (const s of segs) {
        const dx = s[2] - s[0], dz = s[3] - s[1];
        const L2 = dx * dx + dz * dz;
        let t = ((x - s[0]) * dx + (z - s[1]) * dz) / L2; t = Math.max(0, Math.min(1, t));
        const px = s[0] + dx * t - x, pz = s[1] + dz * t - z;
        const d = px * px + pz * pz;
        if (d < best) { best = d; const l = Math.sqrt(L2); bd = [dx / l, dz / l]; }
      }
      const k = (j * w + i) * 4;
      data[k] = (bd[0] * 0.5 + 0.5) * 255; data[k + 1] = (bd[1] * 0.5 + 0.5) * 255; data[k + 2] = 0; data[k + 3] = 255;
    }
    const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
    t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.needsUpdate = true;
    return t;
  }

  update(camera) {
    const cam = camera.position;
    const camH = Math.max(1.5, cam.y - this.course.height(cam.x, cam.z));
    this.uniforms.uCam.value.copy(cam);
    this.uniforms.uCamH.value = camH;
    const arr = this.nodeAttr.array;
    let n = 0;
    const ranges = this.ranges;
    const rootSize = LEAF * Math.pow(2, LEVELS - 1);
    const dist = (x0, z0, size) => {
      const dx = Math.max(x0 - cam.x, 0, cam.x - (x0 + size));
      const dz = Math.max(z0 - cam.z, 0, cam.z - (z0 + size));
      return Math.hypot(dx, dz, camH);
    };
    const select = (x0, z0, size, level) => {
      if (n >= this.maxNodes) return;
      if (level === 0 || dist(x0, z0, size) > ranges[level - 1]) {
        arr[n * 4] = x0; arr[n * 4 + 1] = z0; arr[n * 4 + 2] = size; arr[n * 4 + 3] = level; n++;
        return;
      }
      const h = size / 2;
      select(x0, z0, h, level - 1); select(x0 + h, z0, h, level - 1);
      select(x0, z0 + h, h, level - 1); select(x0 + h, z0 + h, h, level - 1);
    };
    // root grid centred near the course; 3x3 roots so the horizon reaches ~24 km
    const ox = Math.floor(cam.x / rootSize) * rootSize, oz = Math.floor(cam.z / rootSize) * rootSize;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) select(ox + a * rootSize, oz + b * rootSize, rootSize, LEVELS - 1);
    this.geometry.instanceCount = n;
    this.nodeAttr.needsUpdate = true;
    this.nodeCount = n;
  }
}

const COMMON = /* glsl */`
uniform sampler2D uHeight; uniform vec2 uHSize; uniform vec2 uMin; uniform vec2 uSize;
float hTexel(ivec2 p){ p = clamp(p, ivec2(0), ivec2(uHSize) - 1); return texelFetch(uHeight, p, 0).r; }
float hBilinear(vec2 w){ vec2 f = w - uMin - 0.5; vec2 i = floor(f); vec2 t = f - i; ivec2 p = ivec2(i);
  float a = hTexel(p), b = hTexel(p + ivec2(1,0)), c = hTexel(p + ivec2(0,1)), d = hTexel(p + ivec2(1,1));
  return mix(mix(a,b,t.x), mix(c,d,t.x), t.y); }
float crm(float p0, float p1, float p2, float p3, float t){ return p1 + 0.5*t*(p2 - p0 + t*(2.0*p0 - 5.0*p1 + 4.0*p2 - p3 + t*(3.0*(p1 - p2) + p3 - p0))); }
float hBicubic(vec2 w){ vec2 f = w - uMin - 0.5; vec2 i = floor(f); vec2 t = f - i; ivec2 p = ivec2(i);
  float r[4];
  for (int j = -1; j <= 2; j++) r[j+1] = crm(hTexel(p+ivec2(-1,j)), hTexel(p+ivec2(0,j)), hTexel(p+ivec2(1,j)), hTexel(p+ivec2(2,j)), t.x);
  return crm(r[0], r[1], r[2], r[3], t.y); }
float outsideFade(vec2 w){ vec2 lo = uMin, hi = uMin + uSize; vec2 d = max(lo - w, w - hi); return clamp(max(d.x, d.y) / 1500.0, 0.0, 1.0); }
`;

// tiling 5-octave value-noise fbm (2048^2, R8, 128 lattice cells per tile, octave periods 128..2048 cells)
let _fbmTex = null;
function fbmTexture() {
  if (_fbmTex) return _fbmTex;
  const N = 2048, P = 128, data = new Uint8Array(N * N);
  const acc = new Float32Array(N * N);
  const h = (x, y) => { let n = (x * 374761393 + y * 668265263) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
  let amp = 0.5, norm = 0;
  for (let o = 0; o < 5; o++) {
    const cells = P << o, tpc = N / cells;   // texels per lattice cell
    const lat = new Float32Array(cells * cells);
    for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) lat[j * cells + i] = h(i + o * 7919, j + o * 104729);
    for (let y = 0; y < N; y++) {
      const fy = y / tpc, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty), y0 = (iy % cells) * cells, y1 = ((iy + 1) % cells) * cells;
      for (let x = 0; x < N; x++) {
        const fx = x / tpc, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx), x0 = ix % cells, x1 = (ix + 1) % cells;
        const a = lat[y0 + x0] + (lat[y0 + x1] - lat[y0 + x0]) * sx, b = lat[y1 + x0] + (lat[y1 + x1] - lat[y1 + x0]) * sx;
        acc[y * N + x] += amp * (a + (b - a) * sy);
      }
    }
    norm += amp; amp *= 0.5;
  }
  const k = 0.96875 / norm;   // same range as the shader's fbm
  for (let i = 0; i < N * N; i++) data[i] = Math.min(255, Math.round(acc[i] * k * 255));
  const t = new THREE.DataTexture(data, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.needsUpdate = true;
  return (_fbmTex = t);
}

function patchShader(sh, depthOnly) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
attribute vec4 aNode; uniform vec3 uCam; uniform float uCamH; uniform float uRanges[${LEVELS}];
varying vec3 vTW; varying float vMorph;
${COMMON}`)
    .replace('#include <begin_vertex>', `
  float size = aNode.z; int lev = int(aNode.w + 0.5);
  float sp = size / ${G}.0;
  vec2 gi = floor(position.xz * ${G}.0 + 0.5);
  vec2 wp = aNode.xy + gi * sp;
  float d = length(vec3(wp - uCam.xz, uCamH));
  float range = uRanges[lev];
  float k = clamp((d - range * 0.62) / (range * 0.33), 0.0, 1.0);
  vec2 odd = mod(gi, 2.0);
  wp -= odd * sp * k;
  float hh = lev < 3 ? hBicubic(wp) : hBilinear(wp);
  // beyond the survey: land falls away, sea floor stays deep
  float of = outsideFade(wp);
  hh = mix(hh, min(hh, -25.0), of);
  vec3 transformed = vec3(wp.x, hh, wp.y);
  vTW = transformed; vMorph = k;`)
    .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);');
  if (!sh.vertexShader.includes('vTW = transformed')) console.warn('terrain vertex patch failed');
  if (depthOnly) {
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTW;');
    return;
  }
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', `#include <common>
varying vec3 vTW; varying float vMorph;
uniform sampler2D uWaterT; uniform sampler2D uNrm; uniform sampler2D uSplat0; uniform sampler2D uSplat1; uniform sampler2D uColor; uniform sampler2D uMow; uniform sampler2D uFbm;
uniform mediump sampler2DArray uDiff; uniform mediump sampler2DArray uDNrm;
uniform vec2 uMin; uniform vec2 uSize; uniform vec3 uCam; uniform float uSeason; uniform float uWet;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
// smooth B-spline bicubic sample from 4 bilinear taps: removes the diamond/staircase pattern of a magnified 0.5 m mask
vec4 texCubic(sampler2D t, vec2 uv) {
  vec2 ts = vec2(textureSize(t, 0));
  vec2 p = uv * ts - 0.5; vec2 f = fract(p); vec2 i = p - f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - 3.0*f + 3.0*f2 - f3) / 6.0, w1 = (4.0 - 6.0*f2 + 3.0*f3) / 6.0, w2 = (1.0 + 3.0*f + 3.0*f2 - 3.0*f3) / 6.0, w3 = f3 / 6.0;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (w1 / g0 - 1.0 + i + 0.5) / ts, h1 = (w3 / g1 + 1.0 + i + 0.5) / ts;
  return g0.y * (g0.x * texture(t, vec2(h0.x, h0.y)) + g1.x * texture(t, vec2(h1.x, h0.y)))
       + g1.y * (g0.x * texture(t, vec2(h0.x, h1.y)) + g1.x * texture(t, vec2(h1.x, h1.y)));
}
float vnoise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++){ s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }
// the same 5-octave value noise, precomputed into a tiling texture (128 lattice cells per tile): ~2.5 ms/frame cheaper
float fbmT(vec2 p){ return texture(uFbm, p / 128.0).r; }
// tiling breaker: two rotated lookups blended by noise
vec4 detail(int layer, vec2 p, float scale){
  vec2 uv = p / scale;
  float n = vnoise(p / (scale * 3.7));
  vec2 uv2 = mat2(0.8, -0.6, 0.6, 0.8) * uv * 0.87 + 0.37;
  return mix(texture(uDiff, vec3(uv, float(layer))), texture(uDiff, vec3(uv2, float(layer))), smoothstep(0.3, 0.7, n));
}
vec3 detailN(int layer, vec2 p, float scale){
  vec3 t = texture(uDNrm, vec3(p / scale, float(layer))).xyz * 2.0 - 1.0;
  return t;
}
vec3 sat(vec3 c, float s){ float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); return mix(vec3(l), c, s); }
`)
    .replace('#include <map_fragment>', `
  vec2 wxz = vTW.xz;
  vec2 muv = (wxz - uMin) / uSize;
  float inMap = step(0.0, muv.x) * step(muv.x, 1.0) * step(0.0, muv.y) * step(muv.y, 1.0);
  { vec2 od = max(uMin - wxz, wxz - (uMin + uSize)); if (max(od.x, od.y) > 60.0) discard; }   // beyond: far terrain mesh
  float camD0 = length(vTW - uCam);
  vec4 s0 = (camD0 < 140.0 ? texCubic(uSplat0, muv) : texture(uSplat0, muv)) * inMap;   // fairway/tee, green, bunker, fringe
  vec4 s1 = (camD0 < 140.0 ? texCubic(uSplat1, muv) : texture(uSplat1, muv)) * inMap;   // first cut, beach, rock, natural
  // wide bunker mask (taps ~1.3 m away): how deep inside a bunker this point is; drives lip shadow and the turf lip
  float bWide = 0.0;
  if (length(vTW - uCam) < 260.0) { vec2 o = 1.3 / uSize;
    bWide = 0.25 * (texture(uSplat0, muv + vec2(o.x, 0.0)).b + texture(uSplat0, muv - vec2(o.x, 0.0)).b
                  + texture(uSplat0, muv + vec2(0.0, o.y)).b + texture(uSplat0, muv - vec2(0.0, o.y)).b) * inMap; }
  // crisp, organic edges: re-threshold the soft 0.5 m masks with small-scale noise (cut lines, bunker lips)
  float bRaw = 0.0;
  {
    float en = (vnoise(vTW.xz * 0.9) - 0.5) * 0.2 + (vnoise(vTW.xz * 2.6) - 0.5) * 0.06;
    float ew = 0.035 + 0.25 * smoothstep(60.0, 900.0, length(vTW - uCam));
    bRaw = s0.b + en;   // un-thresholded: bands just either side of the cut edge (bunker face, turf rim)
    s0.b = smoothstep(0.5 - ew, 0.5 + ew, s0.b + en);
    s0.g = smoothstep(0.5 - ew, 0.5 + ew, s0.g + en * 0.4);
    s0.r = smoothstep(0.5 - ew * 1.6, 0.5 + ew * 1.6, s0.r + en * 0.5);
    s0.a = smoothstep(0.5 - ew * 2.0, 0.5 + ew * 2.0, s0.a + en * 0.5);
    s1.r = smoothstep(0.5 - ew * 2.5, 0.5 + ew * 2.5, s1.r + en * 0.6);
  }
  vec3 aerial = texture(uColor, muv).rgb;
  float camDist = length(vTW - uCam);
  vec3 Nmap = normalize(texture(uNrm, muv).xyz * 2.0 - 1.0);
  float slope = 1.0 - Nmap.y;
  // low-frequency real colour variation from the aerial photo (keeps genuine dry patches etc.)
  float aL = dot(aerial, vec3(0.299, 0.587, 0.114));
  float patchv = clamp(aL / 0.16, 0.55, 1.5);
  float n1 = fbmT(wxz * 0.11), n2 = fbmT(wxz * 0.9 + 3.0), n3 = vnoise(wxz * 7.0);
  // ---- turf colours (linear) ----
  vec3 roughC = mix(vec3(0.040, 0.060, 0.019), vec3(0.066, 0.072, 0.028), n1) * mix(0.85, 1.15, n2);
  roughC = mix(roughC, roughC * vec3(1.25, 1.1, 0.8), smoothstep(0.55, 0.9, n1) * 0.6);
  // 40-60 m drifts of lusher and drier, straw-tinted rough (seen from the fairway and the air)
  float macR = fbmT(wxz * 0.019 + 11.0);
  roughC *= mix(vec3(0.86, 0.92, 0.96), vec3(1.2, 1.08, 0.8), smoothstep(0.3, 0.75, macR));
  // seen from range or the air (past the grass blades), rough is clumpy: 2-4 m tufts and thinner, darker patches
  float farR = smoothstep(40.0, 120.0, camDist);
  if (farR > 0.0) { float m1 = fbmT(wxz * 0.42 + 23.0), m2 = fbmT(wxz * 1.6 + 5.0); roughC *= mix(1.0, mix(0.8, 1.16, smoothstep(0.3, 0.7, m1 * 0.7 + m2 * 0.3)), farR); }
  vec3 cutC = vec3(0.044, 0.072, 0.022) * mix(0.88, 1.1, n2);
  vec3 fairC = vec3(0.047, 0.082, 0.023) * mix(0.9, 1.1, n2);
  vec3 greenC = vec3(0.040, 0.084, 0.027) * mix(0.95, 1.05, n3 * 0.5 + n2 * 0.5);
  vec3 fringeC = vec3(0.044, 0.078, 0.023) * mix(0.95, 1.05, n2);
  // mowing stripes: bands across the hole direction, brightness from view vs mowing direction
  vec2 md = texture(uMow, muv).xy * 2.0 - 1.0;
  vec2 mperp = vec2(-md.y, md.x);
  float bph = dot(wxz, mperp) / 7.5; float band = (smoothstep(0.0, 0.06, fract(bph)) - smoothstep(0.5, 0.56, fract(bph))) * 2.0 - 1.0;
  vec2 vdir = normalize(wxz - uCam.xz + 1e-4);
  float sheen = band * dot(vdir, md);
  fairC *= 1.0 + 0.13 * sheen;
  cutC *= 1.0 + 0.05 * sheen;
  float gband = (mod(floor(dot(wxz, mperp) / 1.4), 2.0) * 2.0 - 1.0) * dot(vdir, md);
  float gband2 = (mod(floor(dot(wxz, md) / 1.4), 2.0) * 2.0 - 1.0) * dot(vdir, mperp);
  // greens: a clear double-cut checkerboard (Dec 12: the putting surface read as one flat colour)
  greenC *= 1.0 + 0.11 * gband + 0.06 * gband2;
  // poa annua mottling: paler, yellower patches 0.4-2 m across (greens only)
  if (s0.g > 0.001) {
    float poa = smoothstep(0.55, 0.8, vnoise(wxz * 0.9 + 3.0) * 0.65 + vnoise(wxz * 2.6 + 9.0) * 0.35);
    greenC = mix(greenC, greenC * vec3(1.18, 1.12, 0.78), poa * 0.55);
  }
  // putting surface up close: fine velvet grain (grass detail at a small scale) + sub-cm speckle, fading by 45 m
  if (s0.g > 0.001 && camDist < 45.0) {
    float gf = 1.0 - smoothstep(12.0, 45.0, camDist);
    float fine = dot(detail(4, wxz, 0.55).rgb, vec3(0.33));
    float speck = vnoise(wxz * 70.0) - 0.5;
    greenC *= 1.0 + gf * ((fine * 1.8 - 0.9) * 0.16 + speck * 0.10);
  }
  // turf clumping: 0.3-4 m patches of slightly different density/hue (real turf is never one flat colour)
  float cl1 = vnoise(wxz * 0.33), cl2 = vnoise(wxz * 1.7 + 11.0), cl3 = vnoise(wxz * 5.3 + 7.0);
  float clump = (cl1 - 0.5) * 0.55 + (cl2 - 0.5) * 0.35 + (cl3 - 0.5) * 0.2;
  vec3 clumpTint = mix(vec3(1.06, 1.0, 0.86), vec3(0.92, 1.0, 1.08), cl1);
  float cfade = 1.0 - smoothstep(60.0, 400.0, camDist) * 0.6;
  fairC *= (1.0 + clump * 0.32 * cfade) * clumpTint;
  cutC *= (1.0 + clump * 0.36 * cfade) * clumpTint;
  fringeC *= (1.0 + clump * 0.28 * cfade) * clumpTint;
  greenC *= (1.0 + clump * 0.24 * cfade);
  // grass micro texture
  vec4 gd = detail(4, wxz, 2.3);
  vec4 sg = detail(7, wxz, 3.1);
  float gdl = dot(gd.rgb, vec3(0.33));
  roughC *= mix(0.65, 1.35, dot(sg.rgb, vec3(0.33)) * 1.6);
  fairC *= mix(0.88, 1.12, gdl * 1.8);
  // turf grain: leaf-scale (2-4 cm) streaks along the mowing direction, kept only while a pixel covers < ~3 cm (no aliasing)
  float pxW = length(fwidth(wxz));
  float grainF = 1.0 - smoothstep(0.012, 0.035, pxW);
  if (grainF > 0.001) {
    vec2 gq = vec2(dot(wxz, md), dot(wxz, vec2(-md.y, md.x)));
    float grain = vnoise(gq * vec2(18.0, 55.0)) * 0.6 + vnoise(gq * vec2(40.0, 120.0) + 5.0) * 0.4;
    float gk = (grain - 0.5) * grainF;
    fairC *= 1.0 + gk * 0.32; cutC *= 1.0 + gk * 0.38; fringeC *= 1.0 + gk * 0.3;
  }
  // close-mown turf up to ~150 m: mottled density (0.15-1.5 m), a few clover/weed specks, and divot scars on fairways and tees
  float mf = 1.0 - smoothstep(40.0, 150.0, camDist);
  if (mf > 0.001 && s0.r > 0.001) {
    float mott = vnoise(wxz * 0.9 + 3.0) * 0.45 + vnoise(wxz * 2.7 + 9.0) * 0.35 + vnoise(wxz * 7.1) * 0.2;
    fairC *= 1.0 + (mott - 0.5) * 0.30 * mf;
    fairC *= mix(vec3(1.0), vec3(1.07, 1.02, 0.82), smoothstep(0.62, 0.8, vnoise(wxz * 0.45 + 17.0)) * 0.6 * mf);   // drier, yellower patches
    // divots: on a 0.9 m lattice, ~4% of cells hold a 9x5 cm scar (sand-filled or bare) facing the play line
    vec2 dg = wxz / 0.9; vec2 di = floor(dg); vec2 dfc = fract(dg) - 0.5;
    float dr = hash12(di + 41.0);
    float df = 1.0 - smoothstep(15.0, 45.0, camDist);
    if (dr < 0.035 && df > 0.001) {
      vec2 o = (vec2(hash12(di + 7.0), hash12(di + 13.0)) - 0.5) * 0.5;
      vec2 q = dfc - o; float ca = md.x, sa = md.y;
      vec2 qr = vec2(q.x * ca + q.y * sa, -q.x * sa + q.y * ca) / vec2(0.08, 0.045);
      float e = dot(qr, qr);
      float scar = 1.0 - smoothstep(0.55, 1.0, e);
      float rim = smoothstep(0.55, 0.85, e) * (1.0 - smoothstep(0.85, 1.25, e));
      vec3 scarC = mix(vec3(0.22, 0.19, 0.13), vec3(0.11, 0.085, 0.05), step(0.025, dr));   // sand-seed mix (most) or bare soil
      fairC = mix(fairC, scarC, scar * df);
      fairC *= 1.0 - rim * 0.25 * df;
    }
  }
  cutC *= mix(0.8, 1.2, gdl * 1.8);
  // natural ground (out of play): aerial photo with contrast, blended with forest floor detail up close
  vec3 aer = pow(max(aerial, 0.0), vec3(1.2)) * 0.75;
  aer.b = min(aer.b, max(aer.r, aer.g) * 0.92);   // no blue-grey cast from roofs/haze in the photo
  // dry reddish ice plant / bare scrub in the photo: no saturation boost, pulled toward olive coastal scrub
  float redness = clamp((aerial.r - aerial.g) * 9.0, 0.0, 1.0);
  aer = sat(aer, mix(1.45, 0.75, redness)) * 0.88;
  aer = mix(aer, mix(roughC * vec3(1.1, 0.95, 0.8), vec3(0.07, 0.058, 0.035), 0.45) * (0.75 + 0.5 * patchv), redness * 0.55);
  // vegetated pixels in the photo read as turf/ground cover rather than a flat photo
  float gness = clamp((aerial.g - max(aerial.r, aerial.b)) * 12.0, 0.0, 1.0);
  aer = mix(aer, roughC * (0.8 + 0.6 * patchv), gness * 0.6);
  // tree canopy in the photo (dark blue-green) where no 3D tree stands: show leaf-littered ground instead
  float canopy = clamp((aerial.b - aerial.r) * 10.0 + (0.12 - aL) * 4.0, 0.0, 1.0);
  aer = mix(aer, roughC * vec3(1.15, 1.0, 0.85) * 0.9, canopy);
  // the photo bakes in its own sun and dry-season glare: compress its brightness toward a forest-floor value so the
  // natural ground does not read as yellow blotches under our lighting (keeps hue and pattern, halves the contrast)
  float aerL = dot(aer, vec3(0.3, 0.55, 0.15));
  aer *= clamp(0.062 + 0.16 * (aerL - 0.25), 0.035, 0.11) / max(aerL, 0.01);
  // winter on the Monterey peninsula: the rains have greened the dry-season gold in the photo a little
  float aL2 = dot(aer, vec3(0.3, 0.55, 0.15));
  aer = mix(aer, roughC * (aL2 / max(dot(roughC, vec3(0.3, 0.55, 0.15)), 0.01)), 0.3 * (1.0 - redness));
  float near = 1.0 - smoothstep(30.0, 140.0, camDist);
  vec3 natC = aer;
  if (s1.a > 0.001 && near > 0.0) { vec3 forest = detail(3, wxz, 4.0).rgb * 0.8; natC = mix(aer, mix(aer, forest * clamp(aL / 0.18, 0.5, 1.2) * 0.7, 0.45), near); }
  // past the near detail the 1 m photo alone is a soft smear (worst on cliff-top slopes, where one pixel covers 2-3 m):
  // break it into scrub clumps and dark gaps, darker in the hollows of steep ground
  if (s1.a > 0.001 && near < 1.0) {
    float c1 = fbmT(wxz * 0.55 + 7.0), c2 = fbmT(wxz * 2.1 + 19.0);
    float clump = smoothstep(0.35, 0.62, c1 * 0.65 + c2 * 0.35);
    vec3 scrub = natC * mix(0.62, 1.18, clump) * mix(vec3(1.0), vec3(0.92, 1.04, 0.9), clump);
    natC = mix(natC, scrub, (1.0 - near) * (0.7 + 0.3 * smoothstep(0.15, 0.4, slope)));
  }
  // sand
  // (each surface's texture work only runs where that surface has weight: big win on the GPU)
  vec3 bunkerC = vec3(0.0);
  if (s0.b > 0.001) bunkerC = sat(detail(0, wxz, 2.2).rgb, 0.7) * vec3(1.0, 0.97, 0.92) * 0.92;
  vec3 beachC = vec3(0.0);
  if (s1.g > 0.001) beachC = detail(1, wxz, 5.0).rgb * vec3(1.0, 0.97, 0.9);
  // rock on steep slopes and on rock class
  // bare rock on steep ground only along the shore (sea cliffs); inland slopes (hole 6 hill, ravines) stay vegetated
  float dSea = texture(uWaterT, muv).g * 127.5;
  // at range (4-8 m LOD vertex spacing) a 1-3 m wide sea cliff is spanned by big triangles: coloured from the
  // 1 m maps alone, the thin rock band zigzags across them as green/brown sawteeth. A RENDERED face that is steep
  // near the sea stands for that cliff, so it is rock too.
  vec3 fN = normalize(cross(dFdx(vTW), dFdy(vTW)));
  float faceSlope = 1.0 - abs(fN.y);
  float steep = max(smoothstep(0.26, 0.48, slope), smoothstep(0.22, 0.4, faceSlope) * smoothstep(60.0, 120.0, camDist)) * (1.0 - s0.g) * (1.0 - s0.r) * (1.0 - smoothstep(30.0, 60.0, dSea));
  // mapped beach on a steep face is the cliff above the sand, not sand: it turns to rock from ~12 deg
  float wRock = max(max(s1.b, steep), s1.g * smoothstep(0.03, 0.12, slope) * (1.0 - smoothstep(30.0, 60.0, dSea)));
  vec3 rockC = vec3(0.0);
  vec3 an = vec3(0.0, 1.0, 0.0);
  if (wRock > 0.001) {
    // rock: triplanar so steep bluff faces are not smeared; sandstone strata and dark wet crevices on the cliffs
    an = pow(abs(Nmap), vec3(4.0)); an /= (an.x + an.y + an.z);
    vec3 rTop = mix(detail(2, wxz, 6.0).rgb, detail(6, wxz * 1.3, 4.0).rgb, n1);
    vec3 rX = mix(detail(2, vec2(vTW.z, vTW.y), 5.0).rgb, detail(6, vec2(vTW.z, vTW.y) * 1.3, 3.5).rgb, n1);
    vec3 rZ = mix(detail(2, vec2(vTW.x, vTW.y), 5.0).rgb, detail(6, vec2(vTW.x, vTW.y) * 1.3, 3.5).rgb, n1);
    rockC = (rTop * an.y + rX * an.x + rZ * an.z) * 0.85;
    float strata = vnoise(vec2(vTW.y * 1.7 + vnoise(wxz * 0.05) * 3.0, 0.5));
    rockC *= mix(1.0, mix(0.72, 1.15, strata), 1.0 - an.y);
    rockC *= mix(1.0, 0.75, smoothstep(2.5, 0.0, vTW.y) * (1.0 - an.y));   // wet, darker near the waterline
  }
  // turf follows the real photo's brightness a little (worn, dry, shaded patches)
  float turfVar = mix(1.0, patchv, 0.35);
  // compose: rough everywhere inside, then layers
  vec3 col = roughC * turfVar;
  float wNat = s1.a;
  col = mix(col, natC, wNat);
  col = mix(col, cutC * turfVar, s1.r);
  col = mix(col, fairC * turfVar, s0.r);
  col = mix(col, fringeC, s0.a);
  col = mix(col, greenC, s0.g);
  col = mix(col, beachC, s1.g);
  if (s0.b > 0.001) {
    // rake furrows: parallel lines, direction varies per bunker area, fading out past ~45 m
    float ra = vnoise(wxz * 0.05) * 3.14159;
    vec2 rd = vec2(cos(ra), sin(ra));
    float fur = sin(dot(wxz, rd) * 52.0 + vnoise(wxz * 1.7) * 3.0);
    float rakeFade = 1.0 - smoothstep(12.0, 45.0, camDist);
    bunkerC *= 1.0 + fur * 0.055 * rakeFade;
    // lip shadow: sand near the edge sits under the turf face (gentler and narrower than before)
    float lip = 1.0 - smoothstep(0.45, 0.95, bWide);
    bunkerC *= mix(1.0, 0.82, lip);
    // the cut face: a narrow band of shadowed, darker sand/soil just inside the turf edge, so the lip reads as a
    // crisp step instead of grass fading into sand (Dec 12 audit: bunker edges were a soft blur)
    float face = (smoothstep(0.5, 0.56, bRaw) - smoothstep(0.6, 0.74, bRaw)) * (1.0 - smoothstep(25.0, 90.0, camDist));
    bunkerC = mix(bunkerC, bunkerC * vec3(0.5, 0.45, 0.38), face * 0.85);
  }
  // turf rim: the grass right at the edge is longer and darker, a tight band rather than a 1-2 m smear
  float rim = smoothstep(0.28, 0.48, bRaw) * (1.0 - s0.b);
  col *= mix(1.0, 0.78, rim);
  col *= mix(1.0, 0.93, clamp(bWide * 2.2, 0.0, 1.0) * (1.0 - s0.b));
  col = mix(col, bunkerC, s0.b);
  col = mix(col, rockC, wRock);
  // living ground never goes blue: clamp the blue channel under green on all vegetated surfaces
  float vegW = clamp(1.0 - s0.b - s1.g - wRock, 0.0, 1.0);
  col.b = mix(col.b, min(col.b, col.g * 0.62), vegW);
  col.r = mix(col.r, max(col.r, col.g * 0.5), vegW);
  // outside the survey: aerial-less distant land
  col = mix(col, vec3(0.05, 0.07, 0.04), 1.0 - inMap);
  // seasonal tint (0 = summer, 1 = autumn dry)
  col = mix(col, col * vec3(1.25, 1.05, 0.7), uSeason * (1.0 - s0.g) * (1.0 - s0.b));
  diffuseColor.rgb = col;
  float roughTurf = mix(0.92, 0.80, s0.g);
  float tRough = mix(roughTurf, 0.98, s0.b + s1.g);
  tRough = mix(tRough, 0.85, wRock);
  tRough = mix(tRough, 0.4, uWet * (1.0 - s0.b));
`)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = tRough; float turfW = clamp(1.0 - s0.b - s1.g - wRock, 0.0, 1.0);')
    .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n  reflectedLight.indirectSpecular *= mix(1.0, 0.1 + 0.5 * uWet, turfW);\n  reflectedLight.directSpecular *= mix(1.0, 0.45, turfW);\n  reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.06, 1.02, 0.78), turfW);   // green/earth bounce, not blue sky, fills turf')
    .replace('#include <normal_fragment_begin>', `
  // world normal from smoothed lidar normal map + scanned detail normals
  vec3 nW = Nmap;
  vec3 dn = vec3(0.0);
  float fineFade = 1.0 - smoothstep(20.0, 90.0, camDist);
  if (s0.b > 0.001) dn += detailN(0, wxz, 2.2) * s0.b * 0.9;
  if (s1.g > 0.001) dn += detailN(1, wxz, 5.0) * s1.g * 0.8;
  if (wRock > 0.001) dn += detailN(2, wxz + vTW.y * 0.7, 6.0) * wRock * 1.2;
  if (fineFade > 0.001) dn += detailN(4, wxz, 2.3) * (1.0 - s0.g) * (1.0 - s0.b) * 0.35 * fineFade;
  if (wNat * fineFade > 0.001) dn += detailN(3, wxz, 4.0) * wNat * 0.6 * fineFade;
  nW = normalize(nW + vec3(dn.x, 0.0, -dn.y) * 0.5);
  vec3 normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  vec3 nonPerturbedNormal = normal;
  float faceDirection = 1.0;
`);
  if (!sh.fragmentShader.includes('tRough')) console.warn('terrain fragment patch failed');
}

export function patchShaderForMain(sh) { patchShader(sh, false); }
