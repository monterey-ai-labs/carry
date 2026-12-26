// GLSL for the Pacific. Shared by the vertex (geometry waves + shore swell) and fragment (normals, light, foam),
// plus the per-frame short-wave slope tile.
import { NW, NG, NS, TILE_L } from './spectrum.js';

export const SW_L = 36.0;   // shoreward swell wavelength in the shallows (m)
export const SW_T = 10.5;   // and period (s)

export const COMMON = /* glsl */`
#define NW ${NW}
#define NG ${NG}
#define SW_L ${SW_L.toFixed(2)}
#define SW_T ${SW_T.toFixed(2)}
#define TILE_L ${TILE_L.toFixed(2)}
uniform float uTime; uniform float uSea; uniform float uSwell;
uniform sampler2D uHeight; uniform vec2 uHSize; uniform vec2 uMin; uniform vec2 uSize;
uniform sampler2D uField;
uniform vec4 uWA[NW];  // dir.xz, k, amplitude
uniform vec4 uWB[NW];  // omega, phase at origin (CPU, double precision), Q, unused
uniform vec2 uOrigin;
uniform sampler2D uNoise;   // 256x256 tileable smooth value-noise lattice: one fetch = one noise sample
float tnoise(vec2 q){ return textureLod(uNoise, q * (1.0 / 256.0), 0.0).r; }

// smoothstep that is defined for reversed edges too (GLSL/Metal leave edge0 >= edge1 undefined)
float ss(float e0, float e1, float x){ float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }

float hTexel(ivec2 p){ p = clamp(p, ivec2(0), ivec2(uHSize) - 1); return texelFetch(uHeight, p, 0).r; }
float seabed(vec2 w){ vec2 f = w - uMin - 0.5; vec2 i = floor(f); vec2 t = f - i; ivec2 p = ivec2(i);
  float a = hTexel(p), b = hTexel(p + ivec2(1,0)), c = hTexel(p + ivec2(0,1)), d = hTexel(p + ivec2(1,1));
  float h = mix(mix(a,b,t.x), mix(c,d,t.x), t.y);
  vec2 dd = max(uMin - w, w - (uMin + uSize));
  // the lidar edge rows are unreliable (shallow fill): go deep from 60 m inside the survey border
  float of = clamp((max(dd.x, dd.y) + 60.0) / 300.0, 0.0, 1.0);
  return mix(h, min(h, -30.0), of); }

// shore field: x = metres to land, y = metres inland, z = kelp, w = rockiness; gL = grad of distance-to-land
vec4 shoreField(vec2 p, out vec2 gL, out float inS){
  vec2 dd = max(uMin - p, p - (uMin + uSize));
  inS = 1.0 - ss(-80.0, 60.0, max(dd.x, dd.y));
  vec2 uv = (p - uMin) / uSize;
  vec2 e = 1.5 / uSize;
  vec4 f = textureLod(uField, uv, 0.0);
  // forward differences: 3 fetches instead of 5
  float fx = textureLod(uField, uv + vec2(e.x, 0.0), 0.0).r - f.r;
  float fz = textureLod(uField, uv + vec2(0.0, e.y), 0.0).r - f.r;
  gL = vec2(fx, fz) * 127.5 / 1.5;
  float gl = length(gL); gL = gl > 1e-4 ? gL / max(gl, 1.0) : vec2(0.0);
  vec4 o = vec4(f.r * 127.5, f.g * 127.5, f.b, f.a);
  o.x = mix(127.5, o.x, inS); o.y *= inS; o.z *= inS;
  return o;
}

// wave groups: each component swells and fades in patches that travel at its group velocity, so no two
// components keep a fixed interference pattern (the regular "tiled" look of a plain sum of sines)
// two fetches give 8 independent group fields (RGBA x two scales, drifting with the wind sea); component i
// takes channel i % 4 of the scale matching its wavelength
void groupFields(vec2 p, out vec4 gLong, out vec4 gShort){
  vec2 q = p - uOrigin;
  gLong = textureLod(uNoise, ((q - vec2(2.6, 3.0) * uTime) * 0.0045) / 256.0, 0.0);
  gShort = textureLod(uNoise, ((q - vec2(1.5, 1.7) * uTime) * 0.014 + 0.5) / 256.0, 0.0);
}
float groupAmp(float lam, int i, vec4 gLong, vec4 gShort){
  if (lam > 120.0) return 1.0;
  float g = lam > 20.0 ? gLong[i & 3] : gShort[i & 3];
  return 0.2 + 1.6 * g;
}
float gustAt(vec2 p){ return 0.35 + 1.1 * tnoise(p * 0.0021 + uTime * vec2(0.012, 0.007)) * (0.6 + 0.4 * tnoise(p * 0.0007 - uTime * 0.004 + 91.0)); }

// amplitude scale for a component of wavelength lam: bottom friction, shore-train handover, kelp, gusts
float waveAtt(float lam, float depth, float mS, float kelp, float gust){
  float a = clamp(depth / (0.06 * lam + 0.35), 0.0, 1.0);
  a *= lam > 12.0 ? 1.0 - 0.9 * mS : 1.0;
  a *= lam > 100.0 ? uSwell : 1.0;
  a *= lam < 6.5 ? (1.0 - 0.85 * kelp) * gust : 1.0;
  return a;
}

// shore-parallel breaking swell, driven by the distance-to-land field. info = (phase since crest, breaking, set env)
float shoreWave(vec2 p, float depth, float dLand, vec2 gL, float mS, out vec2 grad, out vec3 info){
  float warp = (tnoise(p * 0.011) - 0.5) * 1.5 + (tnoise(p * 0.037 + 7.3) - 0.5) * 0.4;
  float env = 0.5 + 0.5 * sin(6.2832 * (uTime / 85.0 + tnoise(p * 0.0035 + 3.1) * 1.3));
  env = 0.35 + 0.65 * env;
  float psi = dLand / SW_L + uTime / SW_T + warp;
  float u = fract(psi);
  float d = max(depth, 0.0);
  float Aunc = 0.6 * uSwell * env * pow(max(d, 0.4) / 8.0, -0.25);
  float cap = 0.42 * d;
  float A = min(Aunc, cap) * mS;
  float back = exp(-u * 4.5), front = exp(-(1.0 - u) * 14.0);
  float s = max(back, front);
  float ds = back > front ? -4.5 * back : 14.0 * front;
  grad = A * ds * gL / SW_L;
  info = vec3(u, ss(0.4, 0.8, Aunc / max(cap, 1e-3)), env);
  return A * (s - 0.24);
}
`;

export const VS = /* glsl */`
${COMMON}
uniform vec2 uCenter;
varying vec3 vW; varying vec2 vP0; varying float vH;
void main(){
  vec2 p0 = uCenter + position.xz;
  float r = length(position.xz);
  float spacing = r * 0.0196 + 0.25;
  float depth = uSea - seabed(p0);
  vec2 gL; float inS;
  vec4 S = shoreField(p0, gL, inS);
  float mS = ss(125.0, 65.0, S.x) * inS;
  vec3 disp = vec3(0.0);
  vec4 gLo, gSh; groupFields(p0, gLo, gSh);
  for (int i = 0; i < NG; i++){
    vec4 a = uWA[i]; vec4 b = uWB[i];
    float lam = 6.28318 / a.z;
    float fv = ss(5.0, 9.0, lam / spacing);
    if (fv <= 0.0) continue;
    float A = a.w * waveAtt(lam, depth, mS, S.z, 1.0) * fv * groupAmp(lam, i, gLo, gSh);
    float th = a.z * dot(a.xy, p0 - uOrigin) + b.y;
    float s = sin(th), c = cos(th);
    disp.xz += b.z * A * a.xy * c;
    disp.y += A * s;
  }
  vec2 g; vec3 info;
  float hs = shoreWave(p0, depth, S.x, gL, mS, g, info);
  // swash: the sheet of white water running up the sand after each breaker
  float sw = 0.32 * info.z * mS * exp(-info.x * 3.0) * (1.0 - S.w) * ss(1.2, 0.0, abs(depth - 0.1));
  float wet = ss(-0.9, 0.4, depth);
  vec2 pxz = p0 + disp.xz * clamp(depth / 3.0, 0.0, 1.0);
  vec3 wp = vec3(pxz.x, uSea + (disp.y + hs) * wet + sw, pxz.y);
  wp.y = S.y > 14.0 ? -80.0 : wp.y;           // no sea inland (ponds, dips behind the dunes)
  float dc = length(wp.xz - cameraPosition.xz);
  wp.y -= max(dc - 1500.0, 0.0) * max(dc - 1500.0, 0.0) / 12742000.0;   // earth curvature: a true sea horizon
  #ifdef DBG_FLAT
  wp = vec3(p0.x, uSea, p0.y);
  #endif
  vW = wp; vP0 = p0; vH = disp.y + hs;
  gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
}`;

export const FS = /* glsl */`
${COMMON}
uniform samplerCube uEnv; uniform float uEnvRot; uniform sampler2D uFoamTex; uniform sampler2D uTile;
uniform vec3 uSunDir; uniform vec3 uSunColor; uniform float uSunI; uniform float uSunE; uniform vec3 uCam;
uniform vec3 uFogColor; uniform float uFogDensity; uniform float uExposure;
varying vec3 vW; varying vec2 vP0; varying float vH;

vec3 env(vec3 d, float lod){
  float c = cos(uEnvRot), s = sin(uEnvRot);
  d = vec3(c * d.x - s * d.z, d.y, s * d.x + c * d.z);
  vec3 e = textureLod(uEnv, d, lod).rgb;
  float l = dot(e, vec3(0.2126, 0.7152, 0.0722));
  return e * min(1.0, 2.5 / max(l, 1e-4));      // the sun comes from the analytic glint, not the HDRI
}

void main(){
  vec2 p = vP0;
  float dist = length(vW - uCam);
  vec3 V = (uCam - vW) / dist;
  vec2 dpx = dFdx(p), dpy = dFdy(p);
  float foot = max(length(dpx), length(dpy)) + 1e-3;
  // open sea beyond the survey: no field / sea-floor lookups at all
  vec2 gL = vec2(0.0); float inS = 0.0; vec4 S = vec4(127.5, 0.0, 0.0, 0.0); float depth = 31.0;
  vec2 ddS = max(uMin - p, p - (uMin + uSize));
  if (max(ddS.x, ddS.y) < 60.0) {
    S = shoreField(p, gL, inS);
    // more than ~120 m from land the water reads as deep anyway: skip the 4-tap sea-floor lookup
    if (S.x < 120.0) depth = mix(uSea - seabed(p), 31.0, ss(90.0, 120.0, S.x));
  }
  float mS = ss(125.0, 65.0, S.x) * inS;
  bool nearShore = inS > 0.0 && S.x < 126.0;
  float gust = gustAt(p);

  // --- long waves: analytic Gerstner normals, each component filtered by the pixel footprint ---
  vec2 slope = vec2(0.0); float ny = 1.0; float jac = 1.0; float varU = 0.0;
  vec4 gLo, gSh; groupFields(p, gLo, gSh);
  #ifndef DBG_NOLOOP
  for (int i = 0; i < NW; i++){
    vec4 a = uWA[i]; vec4 b = uWB[i];
    float lam = 6.28318 / a.z;
    float A = a.w * waveAtt(lam, depth, mS, S.z, gust);
    float fw = ss(1.0, 4.0, lam / foot);   // need ~4 px per wavelength
    float kA = a.z * A;
    if (fw <= 0.0) { varU += 0.5 * kA * kA; continue; }
    kA *= groupAmp(lam, i, gLo, gSh);
    float th = a.z * dot(a.xy, p - uOrigin) + b.y;
    float s = sin(th), c = cos(th);
    slope += a.xy * (kA * c * fw);
    ny -= b.z * kA * s * fw;
    jac -= b.z * kA * s * fw;
    varU += (1.0 - fw) * 0.5 * kA * kA;
  }
  #endif
  // --- short waves: the per-frame slope tile, two rotated/scaled layers, hardware-mipmapped (no aliasing);
  //     the variance the mips average away widens the glint and blurs the reflection instead
  float sa = clamp(depth / 0.6, 0.0, 1.0) * (1.0 - 0.85 * S.z) * gust;
  vec4 t1 = texture(uTile, p / TILE_L);
  const mat2 ROT = mat2(0.7986, 0.6018, -0.6018, 0.7986);
  vec2 q2 = ROT * p / (TILE_L * 1.37) + vec2(0.37, 0.71);
  vec4 t2 = texture(uTile, q2);
  vec2 s2 = transpose(ROT) * t2.xy;
  // the two layers swell and fade independently (wave groups), which also hides the tile period
  float l1 = 0.78 * (0.35 + 1.3 * gSh.z) * sa, l2 = 0.62 * (0.35 + 1.3 * gLo.w) * sa;
  slope += t1.xy * l1 + s2 * l2;
  ny -= t1.w * l1 + t2.w * l2;
  jac -= t1.w * l1 + t2.w * l2;
  varU += max(t1.z - dot(t1.xy, t1.xy), 0.0) * l1 * l1 + max(t2.z - dot(t2.xy, t2.xy), 0.0) * l2 * l2;

  vec2 gs = vec2(0.0); vec3 info = vec3(0.5, 0.0, 0.5);
  if (nearShore) {
    shoreWave(p, depth, S.x, gL, mS, gs, info);
    float sfw = ss(1.0, 3.0, SW_L * 0.3 / foot);
    slope += gs * sfw;
    varU += (1.0 - sfw) * dot(gs, gs) * 0.5;
  }
  vec3 N = normalize(vec3(-slope.x, max(ny, 0.25), -slope.y));

  // --- light ---
  vec3 L = normalize(uSunDir);
  float sunUp = ss(-0.02, 0.08, L.y);
  vec3 sunE = uSunColor * uSunE * sunUp * cloudShadow(vW);   // drifting cumulus shadows dim the body light and glint
  vec3 sky = env(vec3(0.0, 1.0, 0.0), 7.0);
  float NoV = max(dot(N, V), 1e-3);
  float a2 = 0.003 + 2.0 * varU;
  float rough = sqrt(sqrt(a2));
  float Fmax = max(1.0 - rough * 0.9, 0.3);
  float F = 0.02 + (Fmax - 0.02) * pow(1.0 - NoV, 5.0);
  vec3 R = reflect(-V, N);
  // rays aimed below the horizon see the back of the next wave: darker, but blended smoothly (a hard step drew
  // crisp grey contours across the swell)
  float below = ss(0.03, -0.12, R.y);
  // unresolved facets tilted toward the viewer dominate at grazing angles: they reflect higher, bluer sky
  R.y = abs(R.y) + 0.02 + 1.3 * sqrt(varU);
  vec3 refl = env(normalize(R), clamp(rough * 9.0, 0.0, 7.0)) * (1.0 - 0.35 * below);
  // near the cliffs the low sky is hidden by land: darker reflection close to shore, looking landward
  refl *= mix(1.0, 0.55, inS * ss(40.0, 4.0, S.x) * ss(0.35, 0.0, R.y));

  // water body: deep Pacific blue-green, turquoise over sand, dark kelp canopy
  float dT = 1.0 - exp(-max(depth, 0.0) / 4.0);
  vec3 shal = mix(vec3(0.011, 0.048, 0.043), vec3(0.0045, 0.020, 0.019), S.w);   // turquoise over sand, teal over rock
  vec3 alb = mix(shal, vec3(0.0018, 0.0062, 0.0105), dT);
  alb = mix(alb, vec3(0.0022, 0.0024, 0.0010), S.z * 0.75);
  vec3 lightIn = sunE * max(L.y, 0.0) / 3.14159 + sky;
  vec3 body = alb * lightIn;
  // light through thin wave crests, strongest looking toward the sun
  float crest = clamp(vH / 0.9 + 0.2, 0.0, 1.0) * (1.0 - S.z);
  float fwd = pow(max(dot(V, normalize(-L + N * 0.6)), 0.0), 4.0);
  vec3 sss = vec3(0.0015, 0.0085, 0.0070) * (sunE * (0.15 + 2.0 * fwd) + sky * 0.3) * crest;
  vec3 col = (body + sss) * (1.0 - F) + refl * F;

  // sun glint (GGX, roughness widened by the unresolved slope variance -> a stable glitter path at range)
  vec3 H = normalize(L + V);
  float NoH = max(dot(N, H), 0.0), NoL = max(dot(N, L), 0.0);
  float D = a2 / (3.14159 * pow(NoH * NoH * (a2 - 1.0) + 1.0, 2.0));
  float Fh = 0.02 + 0.98 * pow(1.0 - max(dot(V, H), 0.0), 5.0);
  float k = 0.5 * sqrt(a2);
  float G = NoL / (NoL * (1.0 - k) + k) * NoV / (NoV * (1.0 - k) + k);
  col += sunE * min(D * Fh * G / max(4.0 * NoV * NoL, 1e-3) * NoL, 14.0);

  // --- foam: breakers, white water trails, surf on the rocks, shoreline lace, whitecaps ---
  float u = info.x, br = info.y, sEnv = info.z;
  float tSince = u * SW_T;
  float I = ss(0.5, 0.2, jac) * 1.1 * ss(0.6, 1.2, gust) * (1.0 - mS);   // whitecaps
  float foam = 0.0;
  if (nearShore) {
  float shallowBreak = br * mS * ss(-0.3, 0.5, depth);
  float Ib = shallowBreak * (ss(0.86, 0.995, u) * 0.9 + exp(-tSince / 2.6) + 0.5 * exp(-tSince / 8.0)) * (0.6 + 0.6 * sEnv);
  // surf on the rocks: a burst as each crest arrives, draining back over a few seconds, patchy along the shore
  float surfPatch = tnoise(p * 0.045 + vec2(3.7, uTime * 0.01)) * 0.75 + tnoise(p * 0.16 - uTime * 0.03 + 50.0) * 0.5;
  float burst = exp(-tSince / 2.2);
  float reach = 1.5 + 9.0 * sEnv * exp(-tSince / 3.5) * surfPatch;       // the white water runs out, then drains
  float contact = exp(-max(S.x, 0.0) / 3.0);                             // always brightest at the rock face
  float Ir = S.w * inS * (contact * (0.45 + 0.55 * burst) + ss(reach, 0.0, S.x) * 0.75 * burst)
           * (0.5 + 0.7 * sEnv) * (0.5 + surfPatch);
  // old foam: thin streaky lace left by earlier sets, drifting out from the rocks
  Ir += S.w * inS * ss(28.0, 3.0, S.x) * (0.1 + 0.14 * sEnv) * ss(0.4, 0.8, surfPatch);
  float Il = inS * ss(1.6, 0.0, S.x) * (0.3 + 0.6 * surfPatch);
  // sandy surf zone: white water never quite clears between sets
  Il += (1.0 - S.w) * mS * ss(2.6, 0.4, depth) * ss(-0.6, 0.2, depth) * (0.2 + 0.25 * sEnv) * (0.5 + surfPatch);
  I += Ib + Ir + Il;
  }
  I = clamp(I, 0.0, 1.3);
  if (I > 0.002) {
  vec2 drift = -gL * uTime * 0.12;
  float sheet = textureGrad(uFoamTex, (p + drift) / 15.0 + vec2(0.0, uTime * 0.0025), dpx / 15.0, dpy / 15.0).r;
  float fine = textureGrad(uFoamTex, (p + drift) / 3.9 - vec2(uTime * 0.006, 0.0), dpx / 3.9, dpy / 3.9).g;
  float pat = sheet * 0.72 + fine * 0.28;
  // coarse lace (metre-scale holes and streaks) so the foam stays broken up from far away; near shore it is
  // stretched along the coast (across-shore frequency x3), drifting out with the backwash
  vec2 ax = dot(gL, gL) > 0.01 ? normalize(gL) : vec2(1.0, 0.0);
  vec2 q = vec2(dot(p, ax) * 3.0 - uTime * 0.25, dot(p, vec2(-ax.y, ax.x)));
  float lace = tnoise(q / 7.0 + 11.0) * 0.6 + tnoise(q / 2.6 + vec2(uTime * 0.05, 31.0)) * 0.4;
  float far = ss(0.3, 3.0, foot);
  // past ~300 m only the strongest foam survives, as thin lacing
  float dFade = ss(250.0, 600.0, dist);
  float Ie = min(I, 1.0) * (1.0 - 0.45 * dFade);
  // the threshold never drops below ~0.45: even the strongest surf keeps holes and streaks (a lower one filled
  // the band solid, like paint)
  float thr = 0.92 - Ie * 0.5;
  float patN = mix(pat, lace, 0.45);
  float aaN = fwidth(patN) * 1.2, aaF = fwidth(lace) * 1.2;   // soften edges to the pixel footprint (no stair-stepped white)
  float foamNear = ss(thr - 0.06 - aaN, thr + 0.14 + aaN, patN);
  float foamFar = ss(thr - 0.06 - aaF, thr + 0.16 + aaF, lace) * 0.8;
  foam = mix(foamNear, foamFar, far) * clamp(I * 1.8, 0.0, 1.0) * ss(0.06, 0.3, I);
  foam = clamp(foam, 0.0, 1.0);
  // dense foam is bright white; thin foam is a translucent grey-green veil over the water
  // foam albedo ~0.75 but self-shadowed between bubbles: thick parts are lit tops over blue-grey hollows, so it never clips flat
  vec3 white = 0.47 * (sunE * max(dot(N, L) * 0.6 + 0.4, 0.0) / 3.14159 + sky);
  float bub = fine * 0.55 + sheet * 0.45;
  vec3 dense = white * mix(vec3(0.6, 0.68, 0.74), vec3(1.0), ss(0.25, 0.85, bub));
  vec3 foamCol = mix(col + white * 0.3, dense, ss(0.2, 0.8, foam));
  col = mix(col, foamCol, ss(0.0, 0.7, foam) * 0.85);
  }

  // --- transparency over the shallows: the lidar sea floor (aerial colour) shows through ---
  float Vy = max(V.y, 0.08);
  float T = (1.0 - F) * exp(-max(depth, 0.0) * 0.3 / Vy);
  float alpha = 1.0 - T * (1.0 - foam);
  alpha = mix(1.0, alpha, inS);

  // --- aerial perspective: horizon haze taken from the sky just above the horizon in this azimuth ---
  float fa = 1.0 - exp(-dist * uFogDensity * 0.5);
  if (fa > 0.003) {
    vec3 hz = env(normalize(vec3(-V.x, 0.035, -V.z)), 5.0);
    hz = mix(hz, uFogColor, 0.2) * 0.78;
    col = mix(col, hz, fa);
  }

  gl_FragColor = vec4(col, alpha);
  #ifdef DBG_FOAM
  gl_FragColor = vec4(foam, min(I, 1.0), 0.0, 1.0);
  #endif
  #ifdef DBG_RED
  gl_FragColor = vec4(1.0, fract(vW.y), 0.0, 1.0);
  #endif
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// Short-wave slope tile, re-rendered each frame: RGBA = (d/dx, d/dz, |slope|^2, Gerstner Q*k*A*sin)
export const TILE_VS = /* glsl */`
varying vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const TILE_FS = /* glsl */`
#define NS ${NS}
#define TILE_L ${TILE_L.toFixed(2)}
uniform vec4 uSA[NS]; uniform vec4 uSB[NS];
varying vec2 vUv;
void main(){
  vec2 p = vUv * TILE_L;
  vec2 sl = vec2(0.0); float j = 0.0;
  for (int i = 0; i < NS; i++){
    vec4 a = uSA[i]; vec4 b = uSB[i];
    float th = a.z * dot(a.xy, p) + b.y;
    float kA = a.z * a.w;
    sl += a.xy * (kA * cos(th));
    j += b.z * kA * sin(th);
  }
  gl_FragColor = vec4(sl, dot(sl, sl), j);
}`;
