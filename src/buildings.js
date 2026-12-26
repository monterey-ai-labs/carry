// OSM buildings: one draw call, stucco walls with procedural windows/doors, clay/shingle roofs coloured from the aerial.
import * as THREE from 'three';
import { unzipped } from './files.js';

export async function loadBuildings(base) {
  const meta = await (await fetch(`${base}/buildings.json`)).json();
  const buf = await (await unzipped(`${base}/buildings.bin.gz`)).arrayBuffer();
  const arr = new Float32Array(buf);
  const ib = new THREE.InterleavedBuffer(arr, 12);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.InterleavedBufferAttribute(ib, 3, 0));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(ib, 3, 3));
  g.setAttribute('uv', new THREE.InterleavedBufferAttribute(ib, 2, 6));
  g.setAttribute('color', new THREE.InterleavedBufferAttribute(ib, 3, 8));
  g.setAttribute('aMat', new THREE.InterleavedBufferAttribute(ib, 1, 11));
  // wall top per triangle (the geometry is non-indexed; every wall triangle has a top vertex): lets the shader draw
  // the fascia trim and the band the roof overhang shades just under the eaves
  const nv = arr.length / 12, top = new Float32Array(nv);
  for (let t = 0; t + 2 < nv; t += 3) {
    const m = Math.max(arr[t * 12 + 7], arr[(t + 1) * 12 + 7], arr[(t + 2) * 12 + 7]);
    top[t] = top[t + 1] = top[t + 2] = m;
  }
  g.setAttribute('aTop', new THREE.BufferAttribute(top, 1));
  g.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMat; attribute float aTop; varying float vTop; varying float vMat; varying vec2 vUv2; varying vec3 vWP; varying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTop = aTop; vMat = aMat; vUv2 = uv; vWP = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vTop; varying float vMat; varying vec2 vUv2; varying vec3 vWP; varying vec3 vWN;
float bh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float bn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(bh(i), bh(i+vec2(1,0)), f.x), mix(bh(i+vec2(0,1)), bh(i+vec2(1,1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
  float wRough = 0.85; float wMetal = 0.0; float glass = 0.0;
  if (vMat < 0.9) {
    float h = vUv2.y;                       // metres above the building's ground
    float style = vMat;                     // 0 stucco, 0.2 lap siding, 0.4 cedar shingle
    float bseed = bh(floor(vWP.xz * 0.05) + 3.1);
    if (style < 0.1) {
      float n = bn(vUv2 * 1.3) * 0.5 + bn(vUv2 * 7.0) * 0.35 + bn(vUv2 * 31.0) * 0.15;
      diffuseColor.rgb *= 0.88 + 0.2 * n;
    } else if (style < 0.3) {
      float course = fract(h / 0.2);
      diffuseColor.rgb *= 0.8 + 0.2 * smoothstep(0.0, 0.18, course);   // shadow line under each board
      diffuseColor.rgb *= 0.95 + 0.08 * bn(vec2(vUv2.x * 0.3, floor(h / 0.2)));
    } else {
      float row = floor(h / 0.18);
      float sx = vUv2.x / 0.17 + bh(vec2(row, 1.0)) * 3.0;
      float shingle = bh(vec2(floor(sx), row));
      diffuseColor.rgb *= 0.7 + 0.45 * shingle;
      diffuseColor.rgb *= 0.78 + 0.22 * smoothstep(0.0, 0.2, fract(h / 0.18)) * smoothstep(0.0, 0.06, fract(sx));
    }
    // weathering: darker and dirtier toward the ground, streaks below windows
    diffuseColor.rgb *= mix(0.72, 1.0, smoothstep(0.0, 0.9, h));
    // under the eaves: the overhang shades a band below the roof line, and a painted fascia board caps the wall
    float dTop = vTop - h;
    if (vTop > 2.2) {
      diffuseColor.rgb *= mix(0.5, 1.0, smoothstep(0.16, 0.75, dTop)) * mix(0.86, 1.0, smoothstep(0.6, 1.8, dTop));
      if (dTop < 0.16) { diffuseColor.rgb = vec3(0.74, 0.72, 0.67) * (0.9 + 0.1 * bn(vUv2 * 5.0)); wRough = 0.55; }
      else if (dTop < 0.2) diffuseColor.rgb *= 0.45;
    }
    // base course / foundation
    if (h < 0.45) { diffuseColor.rgb = vec3(0.24, 0.22, 0.19) * (0.85 + 0.3 * bn(vUv2 * 9.0)); wRough = 0.95; }
    // windows: bays 3.4 m wide, storeys 3.0 m from the ground; ground floor gets a door in some bays
    float bayW = 3.4 + 0.8 * bseed;
    vec2 cell = vec2(mod(vUv2.x, bayW), mod(h - 0.45, 3.0));
    float bay = floor(vUv2.x / bayW), storey = floor((h - 0.45) / 3.0);
    float r = bh(vec2(bay, storey) + bseed * 17.0);
    float hasWin = step(0.22, r) * step(0.45, h);
    float isDoor = step(storey, 0.5) * step(r, 0.12) * step(0.45, h);
    float cx = bayW * 0.5;
    float hw = mix(0.62, 0.85, bseed);      // window half width
    float x0 = cx - (isDoor > 0.5 ? 0.5 : hw), x1 = cx + (isDoor > 0.5 ? 0.5 : hw);
    float y0 = isDoor > 0.5 ? 0.0 : 0.95, y1 = isDoor > 0.5 ? 2.2 : 2.35;
    float inX = step(x0 - 0.1, cell.x) * step(cell.x, x1 + 0.1);
    float inY = step(y0 - 0.1, cell.y) * step(cell.y, y1 + 0.1);
    float inPX = step(x0, cell.x) * step(cell.x, x1);
    float inPY = step(y0, cell.y) * step(cell.y, y1);
    float open = max(hasWin, isDoor);
    if (open > 0.5 && inX * inY > 0.5) {
      if (inPX * inPY > 0.5) {
        if (isDoor > 0.5) {
          diffuseColor.rgb = mix(vec3(0.16, 0.09, 0.05), vec3(0.08, 0.12, 0.1), step(0.5, bseed)) * (0.85 + 0.15 * step(0.04, abs(fract((cell.x - x0) / 0.33) - 0.5)));
          wRough = 0.55;
        } else {
          float mull = step(abs(cell.x - cx), 0.025) + step(abs(cell.y - (y0 + y1) * 0.5 - 0.1), 0.025);
          // interior: a dim room with a lit or curtained look, seen through glass
          // interior mapping: trace the view ray into a room behind the glass (bay wide, storey high, 3.5 m deep)
          vec3 Nw = normalize(vWN); vec3 Tw = normalize(cross(vec3(0.0, 1.0, 0.0), Nw)); if (dot(Tw, Tw) < 0.5) Tw = vec3(1.0, 0.0, 0.0);
          vec3 Vw = normalize(vWP - cameraPosition);
          vec3 rd = vec3(dot(Vw, Tw), Vw.y, -dot(Vw, Nw));           // x along the wall, y up, z into the room
          // uv.x may run either way along the wall: match its sign to the tangent
          float sgn = sign(dot(dFdx(vWP), Tw) * dFdx(vUv2.x) + dot(dFdy(vWP), Tw) * dFdy(vUv2.x) + 1e-6);
          rd.x *= sgn;
          vec3 ro = vec3(cell.x, cell.y, 0.0);
          const float DEPTH = 3.5;
          vec3 tb = (vec3(rd.x > 0.0 ? bayW : 0.0, rd.y > 0.0 ? 3.0 : 0.0, DEPTH) - ro) / (abs(rd) + 1e-5) * vec3(sign(rd.x) == 0.0 ? 1.0 : 1.0);
          tb = vec3((rd.x > 0.0 ? bayW - ro.x : ro.x) / max(abs(rd.x), 1e-4), (rd.y > 0.0 ? 3.0 - ro.y : ro.y) / max(abs(rd.y), 1e-4), DEPTH / max(rd.z, 1e-4));
          float tr = min(tb.x, min(tb.y, tb.z));
          vec3 hp = ro + rd * tr;
          float rs = bh(vec2(bay * 3.0, storey + bseed));
          vec3 wallC = mix(vec3(0.42, 0.38, 0.32), vec3(0.3, 0.33, 0.32), step(0.6, rs));
          vec3 room;
          if (tr == tb.y) room = rd.y < 0.0 ? mix(vec3(0.16, 0.1, 0.06), vec3(0.2, 0.18, 0.15), step(0.5, rs)) * (0.8 + 0.2 * step(0.5, fract(hp.x * 1.4))) : vec3(0.5, 0.48, 0.44);
          else if (tr == tb.x) room = wallC * 0.75;
          else { room = wallC; float pic = step(abs(hp.x - bayW * 0.5), 0.45) * step(abs(hp.y - 1.6), 0.3) * step(0.35, rs); room = mix(room, vec3(0.12, 0.14, 0.1), pic); }
          // light falls off away from the window; curtains drawn at the sides in some rooms
          room *= 0.9 * (0.35 + 0.65 * exp(-hp.z * 0.45));
          float cw = mix(0.12, 0.38, bh(vec2(bay, storey * 7.0)));
          float curt = step(0.3, rs) * (1.0 - step(x0 + (x1 - x0) * cw, cell.x) * step(cell.x, x1 - (x1 - x0) * cw));
          room = mix(room, vec3(0.5, 0.47, 0.4) * (0.8 + 0.2 * sin(cell.x * 40.0)), curt);
          diffuseColor.rgb = mull > 0.5 ? vec3(0.82, 0.8, 0.74) : room;
          glass = 1.0 - min(mull, 1.0);
          wRough = mull > 0.5 ? 0.5 : 0.06;
        }
      } else {
        diffuseColor.rgb = vec3(0.84, 0.82, 0.76); wRough = 0.5;        // white trim casing
      }
    }
    // sill shadow + stain below windows
    float below = hasWin * step(x0, cell.x) * step(cell.x, x1) * step(cell.y, y0 - 0.1) * step(y0 - 0.9, cell.y);
    diffuseColor.rgb *= 1.0 - below * (0.25 * step(y0 - 0.2, cell.y) + 0.06 * bn(vec2(cell.x * 8.0, cell.y)));
    // corner boards on siding/shingle houses: lighter vertical trim every wall run start
    if (style > 0.1 && fract(vUv2.x / 41.0) < 0.004) diffuseColor.rgb = vec3(0.8, 0.78, 0.72);
  } else {
    // aerial-sampled roof colour is lit and hazy (too pale): keep its hue but set a real roof albedo (0.1-0.25)
    float rl = dot(diffuseColor.rgb, vec3(0.3, 0.55, 0.15));
    vec3 hue = diffuseColor.rgb / max(rl, 0.02);
    float rseed = bh(floor(vWP.xz * 0.08) + 7.3);
    bool clay = diffuseColor.r > diffuseColor.g * 1.18 && rseed > 0.35;
    vec3 shingleC = mix(vec3(0.065, 0.066, 0.068), vec3(0.17, 0.14, 0.11), rseed) * mix(vec3(1.0), hue, 0.25);
    vec3 clayC = vec3(0.36, 0.17, 0.11) * mix(0.8, 1.1, rseed);
    diffuseColor.rgb = clay ? clayC : shingleC;
    float rowv = fract(vUv2.y / (clay ? 0.32 : 0.14));
    if (clay) {
      float barrel = 0.5 + 0.5 * cos(vUv2.x / 0.24 * 6.2831);
      diffuseColor.rgb *= 0.72 + 0.28 * barrel;
      diffuseColor.rgb *= 0.82 + 0.18 * smoothstep(0.0, 0.25, rowv);
    } else {
      // staggered shingle tabs with a shadow line under each course
      float course = floor(vUv2.y / 0.14);
      float tab = bh(vec2(floor(vUv2.x / 0.3 + course * 0.5), course));
      diffuseColor.rgb *= 0.82 + 0.3 * tab;
      diffuseColor.rgb *= 0.7 + 0.3 * smoothstep(0.0, 0.2, rowv);
    }
    // weathering: lichen/moss streaks and sun bleaching on the larger planes
    diffuseColor.rgb *= 0.85 + 0.3 * bn(vUv2 * 0.6);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.2, 0.21, 0.16), 0.25 * smoothstep(0.55, 0.85, bn(vUv2 * 0.25 + 3.0)));
    wRough = clay ? 0.7 : 0.9;
  }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = wRough;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
  // warm light bounced off the sunlit ground fills walls that only see the blue sky
  float upness = dot(normal, (viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  reflectedLight.indirectDiffuse *= vec3(1.12, 1.0, 0.8) * (1.0 - 0.15 * upness);
  reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(0.10, 0.085, 0.06) * clamp(1.0 - abs(upness), 0.0, 1.0);`);
  };
  mat.customProgramCacheKey = () => 'bldg-v7';
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.name = 'buildings';
  return mesh;
}
