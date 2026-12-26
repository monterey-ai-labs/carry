// Distant terrain (24 km box, 80 m grid, USGS imagery) for the Carmel Bay / Point Lobos / Del Monte Forest horizon.
// Draws only outside the detailed course map (hole cut in the shader); sits 1.5 m low so the seams tuck under.
import * as THREE from 'three';

export async function loadFar(base, mapMin, mapSize) {
  const meta = await (await fetch(`${base}/far.json`)).json();
  const h = new Float32Array(await (await fetch(`${base}/far.bin`)).arrayBuffer());
  const n = meta.n, size = meta.size;
  const g = new THREE.PlaneGeometry(size, size, n - 1, n - 1);
  g.rotateX(-Math.PI / 2);                 // plane now in xz; vertex order row 0 = -z (north), matches the grid
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) pos.setY(i, h[i] - 1.5);
  g.computeVertexNormals();
  const tex = await new THREE.TextureLoader().loadAsync(`${base}/far.jpg`);
  tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uMapMin = { value: new THREE.Vector2(mapMin.x + 30, mapMin.y + 30) };
    sh.uniforms.uMapMax = { value: new THREE.Vector2(mapMin.x + mapSize.x - 30, mapMin.y + mapSize.y - 30) };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFW;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  vFW = (modelMatrix * vec4(transformed, 1.0)).xyz;
  vSea = transformed.y < -2.0 ? 1.0 : 0.0;
  // same earth-curvature drop as the ocean grid, so far hills meet the curved sea correctly
  { float dc = max(length(vFW.xz - cameraPosition.xz) - 1500.0, 0.0); transformed.y -= dc * dc / 12742000.0; }`)
      .replace('#include <common>', '#include <common>\nvarying float vSea;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vFW; varying float vSea; uniform vec2 uMapMin; uniform vec2 uMapMax;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
  if (all(greaterThan(vFW.xz, uMapMin)) && all(lessThan(vFW.xz, uMapMax))) discard;
  if (vSea > 0.5) discard;   // the ocean grid draws the sea`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  // the photo has baked shading and a blue haze; flatten it a bit so scene lighting reads, keep vegetation green
  diffuseColor.rgb = pow(diffuseColor.rgb, vec3(1.15)) * vec3(0.95, 1.0, 0.85);
  { float l = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)); diffuseColor.rgb = mix(vec3(l), diffuseColor.rgb, 0.85); }
  // the photo's own sun shading is baked in, so full scene sun on top double-lights it: hills went chalky
  diffuseColor.rgb *= 0.55;`)
      .replace('#include <fog_fragment>', `#include <fog_fragment>
  // extra aerial perspective: coastal marine haze over kilometres
  { float dk = length(vFW.xz - cameraPosition.xz) / 1000.0;
    // (blue-grey, not white: Carmel Highlands at 5-10 km read as dark chaparral under a blue veil, never chalky)
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * vec3(0.72, 0.84, 1.0), clamp(1.0 - exp(-dk * 0.06), 0.0, 0.22) * (1.0 - smoothstep(0.0012, 0.0025, fogDensity))); }`);   // dense-fog skies (marine layer, rain) already hide the hills
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.name = 'far-terrain';
  mesh.receiveShadow = false; mesh.castShadow = false;
  mesh.renderOrder = -1;
  return mesh;
}
