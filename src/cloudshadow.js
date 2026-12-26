// Drifting cloud shadows: one world-space noise field that dims the sun on every lit surface (terrain, grass, trees,
// buildings, golfer), moving with the wind. Installed as a global ShaderChunk change, so every standard material
// shares the same field; materials get the uniforms through a wrapped onBeforeCompile that keeps their own program
// cache key (a bare wrapper would make unrelated materials share a program).
import * as THREE from 'three';

export const CLOUD = {
  uCloudT: { value: 0 },
  uCloudAmt: { value: 0 },
  uCloudDir: { value: new THREE.Vector2(1, 0) },
};

// how much each sky's clouds shade the ground (0 = no moving shadows: clear, or already diffuse)
export const CLOUD_AMOUNT = { 'Partly cloudy': 0.85, 'Clear': 0, 'Late afternoon': 0.6, 'Sunset': 0.35, 'Overcast': 0, 'Marine layer': 0, 'Rain': 0 };

// uniforms + field, for any shader (custom ShaderMaterials such as the ocean prepend it themselves)
export const CLOUD_GLSL = `
uniform float uCloudT; uniform float uCloudAmt; uniform vec2 uCloudDir;
float csHash(vec2 p) {
  uvec2 u = uvec2(ivec2(p) + ivec2(4096));
  uint h = u.x * 1597334677u ^ u.y * 3812015801u;
  h = (h ^ (h >> 16u)) * 2246822519u; h ^= h >> 13u;
  return float(h) * (1.0 / 4294967295.0);
}
float csNoise(vec2 p) {
  vec2 ci = floor(p);
  vec2 cf = p - ci;
  vec2 cu = cf * cf * (3.0 - 2.0 * cf);
  float a = csHash(ci);
  float b = csHash(ci + vec2(1.0, 0.0));
  float c = csHash(ci + vec2(0.0, 1.0));
  float d = csHash(ci + vec2(1.0, 1.0));
  return mix(mix(a, b, cu.x), mix(c, d, cu.x), cu.y);
}
float cloudShadow(vec3 wp) {
  if (uCloudAmt <= 0.001) return 1.0;
  // cumulus shadows ~100-400 m across with soft 20-40 m penumbrae, drifting downwind
  vec2 q = wp.xz / 230.0 - uCloudDir * uCloudT;
  float n = csNoise(q) * 0.5 + csNoise(q * 2.13 + 7.1) * 0.3 + csNoise(q * 4.7 + 3.7) * 0.2;
  return 1.0 - uCloudAmt * smoothstep(0.5, 0.6, n);
}
`;

let installed = false;
export function installCloudShadows() {
  if (installed) return;
  installed = true;
  const C = THREE.ShaderChunk;
  C.common += '\nvarying vec3 vCSWorld;\n' + CLOUD_GLSL;
  C.worldpos_vertex += `
#if defined( USE_ENVMAP ) || defined( DISTANCE ) || defined ( USE_SHADOWMAP ) || defined ( USE_TRANSMISSION ) || NUM_SPOT_LIGHT_COORDS > 0
  vCSWorld = worldPosition.xyz;
#else
  vCSWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
#endif
`;
  C.lights_fragment_end += `
  { float csF = cloudShadow(vCSWorld); reflectedLight.directDiffuse *= csF; reflectedLight.directSpecular *= csF;
    reflectedLight.indirectDiffuse *= mix(1.0, csF, 0.3); reflectedLight.indirectSpecular *= mix(1.0, csF, 0.5); }
`;
}

// give every lit material in the scene the shared uniforms (call after loading; cheap to call again for new objects)
export function attachCloudShadows(root) {
  root.traverse((o) => {
    if (!o.material) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (!m || m.userData.cloud || !(m.isMeshStandardMaterial || m.isMeshPhysicalMaterial || m.isMeshLambertMaterial || m.isMeshPhongMaterial)) continue;
      m.userData.cloud = true;
      const key0 = m.customProgramCacheKey();
      const prev = m.onBeforeCompile;
      m.onBeforeCompile = function (sh, r) { prev?.call(this, sh, r); Object.assign(sh.uniforms, CLOUD); };
      m.customProgramCacheKey = () => key0 + '|cs';
      m.needsUpdate = true;
    }
  });
}

export function updateCloudShadows(dt, skyName, windDir, windSpeed) {
  CLOUD.uCloudAmt.value = CLOUD_AMOUNT[skyName] ?? 0;
  // cloud level wind ~2.5x the 10 m wind, at least a slow drift
  const sp = Math.max(4, (windSpeed || 0) * 2.5);
  CLOUD.uCloudDir.value.set(windDir?.[0] ?? 1, windDir?.[1] ?? 0);
  CLOUD.uCloudT.value += dt * sp / 230;
}
