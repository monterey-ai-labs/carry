// GPU grass: blades generated from gl_InstanceID in camera-centred rings (world-stable hashing, no swimming),
// placed by the turf splats (rough, first cut, fringe), height from the lidar, wind sway, receives sun shadows.
import * as THREE from 'three';

const RINGS = [
  { spacing: 0.05, half: 170, inner: 0, scale: 1.0 },
  { spacing: 0.1, half: 170, inner: 85, scale: 1.55 },
  { spacing: 0.2, half: 170, inner: 85, scale: 2.4 },
  { spacing: 0.4, half: 170, inner: 85, scale: 3.6 },
];

function bladeGeometry() {
  // 3 segments + tip: x in [-0.5,0.5], y in [0,1]
  const ys = [0, 0.3, 0.62, 1];
  const pos = [], uv = [];
  for (let i = 0; i < 3; i++) { const w = 1 - ys[i] * 0.75; pos.push(-0.5 * w, ys[i], 0, 0.5 * w, ys[i], 0); uv.push(0, ys[i], 1, ys[i]); }
  pos.push(0, 1, 0); uv.push(0.5, 1);
  const idx = [0, 1, 2, 1, 3, 2, 2, 3, 4, 3, 5, 4, 4, 5, 6];
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
  return g;
}

export class Grass {
  constructor(terrain) {
    this.terrain = terrain;
    this.meshes = [];
    this.time = { value: 0 };
    this.wind = { value: new THREE.Vector2(1, 0) };
    const tu = terrain.uniforms;
    for (const r of RINGS) {
      const g = bladeGeometry();
      const side = r.half * 2;
      g.instanceCount = side * side;
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0, side: THREE.DoubleSide, envMapIntensity: 0.75 });
      const u = {
        uHeight: tu.uHeight, uHSize: tu.uHSize, uMin: tu.uMin, uSize: tu.uSize, uSplat0: tu.uSplat0, uSplat1: tu.uSplat1, uColor: tu.uColor,
        uCam: tu.uCam, uTime: this.time, uWind: this.wind,
        uSpacing: { value: r.spacing }, uHalf: { value: r.half }, uInner: { value: r.inner }, uScale: { value: r.scale },
        uOrigin: { value: new THREE.Vector2() },
      };
      mat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, u); patch(sh); };
      mat.customProgramCacheKey = () => 'grass-v2';
      const m = new THREE.Mesh(g, mat);
      m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false;
      m.userData.u = u; m.userData.ring = r;
      m.name = 'grass';
      this.meshes.push(m);
    }
  }
  update(dt, camera, windVec, focus = null) {
    this.time.value += dt;
    if (windVec) this.wind.value.set(windVec[0], windVec[1]);
    // ring centre: under a low camera; for a raised camera (landing, overhead, chase views) the ground point it looks
    // at, so the ball's lie gets the dense blades instead of the turf under the camera
    const c = this.terrain.course, cp = camera.position;
    const camH = this.terrain.uniforms.uCamH.value;
    let fx = cp.x, fz = cp.z, dist = camH;
    if (camH > 3 && focus && Math.hypot(focus.x - cp.x, focus.z - cp.z) < 120) {
      fx = focus.x; fz = focus.z; dist = cp.distanceTo(focus);
    } else if (camH > 3) {
      const d = camera.getWorldDirection(this._dir || (this._dir = new THREE.Vector3()));
      if (d.y < -0.12) {
        for (let t = 2; t < 160; t += 1.5) {
          const x = cp.x + d.x * t, y = cp.y + d.y * t, z = cp.z + d.z * t;
          if (y <= c.height(x, z)) { fx = x; fz = z; dist = t; break; }
        }
      }
    }
    for (const m of this.meshes) {
      const r = m.userData.ring;
      m.userData.u.uOrigin.value.set(Math.floor(fx / r.spacing) * r.spacing, Math.floor(fz / r.spacing) * r.spacing);
      m.visible = dist < r.spacing * r.half * 1.5;
    }
  }
}

function patch(sh) {
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', `#include <common>
uniform sampler2D uHeight; uniform vec2 uHSize; uniform vec2 uMin; uniform vec2 uSize;
uniform sampler2D uSplat0; uniform sampler2D uSplat1; uniform sampler2D uColor;
uniform vec3 uCam; uniform float uTime; uniform vec2 uWind;
uniform float uSpacing; uniform float uHalf; uniform float uInner; uniform float uScale; uniform vec2 uOrigin;
varying vec3 vGC; varying float vTip; varying vec3 vGW; varying float vSh; varying vec3 vBF;
float hT(ivec2 p){ p = clamp(p, ivec2(0), ivec2(uHSize) - 1); return texelFetch(uHeight, p, 0).r; }
float hB(vec2 w){ vec2 f = w - uMin - 0.5; vec2 i = floor(f); vec2 t = f - i; ivec2 p = ivec2(i);
  return mix(mix(hT(p), hT(p+ivec2(1,0)), t.x), mix(hT(p+ivec2(0,1)), hT(p+ivec2(1,1)), t.x), t.y); }
vec4 h42(vec2 p){ vec4 p4 = fract(vec4(p.xyxy) * vec4(.1031, .1030, .0973, .1099)); p4 += dot(p4, p4.wzxy + 33.33); return fract((p4.xxyz + p4.yzzw) * p4.zywx); }
`)
    .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3(0.0, 0.0, 1.0);')
    .replace('#include <begin_vertex>', `
  int side = int(uHalf * 2.0);
  int ii = gl_InstanceID % side; int jj = gl_InstanceID / side;
  vec2 cellI = vec2(float(ii), float(jj)) - uHalf;
  vec3 transformed = vec3(0.0);
  vGC = vec3(0.0); vTip = 0.0; vGW = vec3(0.0); vSh = 0.0;
  bool skip = uInner > 0.0 && abs(cellI.x) < uInner && abs(cellI.y) < uInner;
  vec2 cellW = floor(uOrigin / uSpacing + 0.5) + cellI;           // world cell index (stable)
  vec4 r = h42(cellW);
  vec4 r2 = h42(cellW + 71.3);
  vec2 wp = (cellW + r.xy) * uSpacing;
  vec2 muv = (wp - uMin) / uSize;
  vec4 s0 = texture(uSplat0, muv), s1 = texture(uSplat1, muv);
  float rough = clamp(1.0 - s0.r - s0.g - s0.b - s0.a - s1.r - s1.g - s1.b - s1.a, 0.0, 1.0);
  float fine = uInner > 0.0 ? 0.0 : 1.0;   // short turf blades only in the nearest ring
  float tee = 0.0;
  float dens = rough + s1.r * 0.85 + s0.a * 0.6 * fine + s0.r * 0.95 * fine + s0.g * 0.9 * fine;
  float hgt = rough * mix(0.06, 0.13, r.z) + s1.r * mix(0.03, 0.05, r.z) + s0.a * 0.014 * fine + s0.r * mix(0.011, 0.018, r.z) * fine + s0.g * mix(0.005, 0.008, r.z) * fine;
  hgt /= max(dens, 1e-3);
  // no blades in sand (after the height normalisation, which divides by dens): the terrain draws sand wherever the
  // noise re-thresholded bunker mask passes ~0.35, and the soft splat edge left rough blades all over bunker floors
  dens *= 1.0 - smoothstep(0.3, 0.42, s0.b + s1.g);
  // ring edge fade (shrink) to hide the LOD transition
  float edge = max(abs(cellI.x), abs(cellI.y)) / uHalf;
  float fade = 1.0 - smoothstep(0.78, 1.0, edge);
  if (uInner > 0.0) fade *= smoothstep(uInner / uHalf, uInner / uHalf + 0.12, edge);
  float camD = length(wp - uCam.xz);
  float shortT = (s0.r + s0.g + s0.a) * fine;
  hgt *= mix(1.0, 1.0 - smoothstep(4.0, 8.0, camD), shortT);
  if (skip || r.w > dens || hgt < 0.003) { gl_Position = vec4(0.0); return; }
  float ground = hB(wp);
  float ang = r2.x * 6.2831;
  vec2 fdir = vec2(cos(ang), sin(ang));
  float w = 0.0055 * uScale * mix(0.7, 1.3, r2.y);
  float h = hgt * fade * mix(0.75, 1.25, r2.z) * mix(1.0, 1.25, uScale - 1.0 > 0.0 ? 1.0 : 0.0);
  float y = position.y;
  // bend: random lean + wind gusts travelling across the course
  float gust = sin(dot(wp, uWind) * 0.35 - uTime * 2.2) * 0.5 + sin(dot(wp, vec2(-uWind.y, uWind.x)) * 0.9 + uTime * 1.3) * 0.25;
  vec2 lean = (vec2(r2.w - 0.5, r.y - 0.5) * 0.6 + uWind * (0.25 + 0.3 * gust)) * h;
  vec2 side2 = vec2(-fdir.y, fdir.x);
  vec2 off = side2 * position.x * w + lean * y * y;
  transformed = vec3(wp.x + off.x, ground + y * h * (1.0 - 0.15 * length(lean) / max(h, 1e-3)), wp.y + off.y);
  // colour: match terrain rough palette, lighter yellow tips, darker roots
  vec3 base = mix(vec3(0.040, 0.060, 0.019), vec3(0.068, 0.076, 0.030), r.z);
  base = mix(base, vec3(0.046, 0.076, 0.022), s1.r);
  base = mix(base, vec3(0.052, 0.09, 0.025), clamp(s0.r + s0.a, 0.0, 1.0) * fine);
  base = mix(base, vec3(0.046, 0.092, 0.03), s0.g * fine);
  vGC = base * mix(0.85, 1.2, r2.y);
  vTip = y;
  vSh = clamp(shortT, 0.0, 1.0);
  vGW = vec3(fdir.x, 0.0, fdir.y);
`)
    .replace('#include <project_vertex>', `
  vec4 mvPosition = viewMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mvPosition;`)
    .replace('#include <worldpos_vertex>', 'vec4 worldPosition = vec4(transformed, 1.0); vCSWorld = transformed;')
    .replace('vGW = vec3(fdir.x, 0.0, fdir.y);', `vGW = vec3(fdir.x, 0.0, fdir.y);
  // blade normal: facing direction tilted toward up near the tip, rounded across the width
  // short mown turf: shade close to the ground normal (a dense sward is lit like the surface; vertical cards read as black fins)
  float upW = mix(0.85 + 1.0 * position.y, 2.6, clamp(shortT, 0.0, 1.0));
  vec3 nW = normalize(vec3(fdir.x, 0.0, fdir.y) * mix(1.0, 0.45, clamp(shortT, 0.0, 1.0)) + vec3(-fdir.y, 0.0, fdir.x) * position.x * 1.2 + vec3(0.0, upW, 0.0));
  vNormal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
  vBF = normalize((viewMatrix * vec4(fdir.x, 0.0, fdir.y, 0.0)).xyz);`);
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\nvarying vec3 vGC; varying float vTip; varying vec3 vGW; varying float vSh; varying vec3 vBF;')
    // back faces: mirror only the facing component across the blade plane, so the blade keeps its upward tilt
    // (three's DOUBLE_SIDED flip negated the whole normal, which shaded every back-facing blade as facing the ground: black fins)
    .replace('#include <normal_fragment_begin>', `float faceDirection = gl_FrontFacing ? 1.0 : -1.0;
  vec3 normal = normalize(vNormal);
  if (!gl_FrontFacing) normal = normalize(normal - 2.0 * dot(normal, vBF) * vBF);
  vec3 nonPerturbedNormal = normal;`)
    .replace('#include <color_fragment>', `#include <color_fragment>
  diffuseColor.rgb = vGC * mix(mix(0.58, 0.72, vSh), mix(1.7, 0.9, vSh), vTip * vTip) + vec3(0.025, 0.02, 0.0) * vTip * vTip * (1.0 - vSh);`)
    // blades are matte and sit inside the sward: grazing-angle Fresnel off the sky turned long rough silver-grey
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  reflectedLight.indirectSpecular *= 0.25; reflectedLight.directSpecular *= 0.5;`);
}
