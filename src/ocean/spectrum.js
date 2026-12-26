// Directional wave spectrum for the Pacific off Pebble Beach, as a sum of randomized Gerstner components.
//  long  (NW): WNW groundswell (~1.3 m Hs, 10-13 s) + NW afternoon wind sea down to ~6 m. Evaluated analytically
//              per vertex (displacement) and per pixel (normals, footprint-filtered).
//  short (NS): chop and ripples 5.5 m .. 0.3 m, wavevectors quantized to a TILE_L periodic tile that the GPU
//              re-renders every frame (slope, slope^2, Jacobian) and the ocean samples with hardware mipmaps.
export const NW = 12;      // long components (fragment + vertex)
export const NG = 12;      // of which displace the grid
export const NS = 56;      // short components baked into the slope tile
export const TILE_L = 48;  // metres

function rng(seed) {
  return () => { seed |= 0; seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// travel bearing in degrees (0 = north, 90 = east) -> world xz (x east, z south)
const dirOf = (b) => { const r = b * Math.PI / 180; return [Math.sin(r), -Math.cos(r)]; };

export function makeSpectrum(seed = 20261211) {
  const R = rng(seed);
  const gauss = () => { let u = 0; for (let i = 0; i < 4; i++) u += R(); return (u - 2) * 1.732; };
  const mk = (lam, bearing, kA) => {
    const k = 2 * Math.PI / lam;
    const [dx, dz] = dirOf(bearing);
    return { lam, k, dx, dz, A: kA / k, omega: Math.sqrt(9.81 * k), phase0: R() * Math.PI * 2 };
  };
  const long = [];
  // groundswell from the WNW (travelling ESE, bearing ~112), narrow spread
  for (let i = 0; i < 5; i++) long.push(mk(150 + R() * 110, 112 + gauss() * 7, 0.0075 + R() * 0.004));
  // wind sea from the NW (travelling SE), 55 m down to 16 m, log spaced with jitter, spread widening with k
  const nWind = NW - 5;
  for (let i = 0; i < nWind; i++) {
    const t = (i + R() * 0.8) / nWind;
    long.push(mk(55 * Math.pow(16 / 55, t), 138 + gauss() * (28 + 12 * t), 0.02 + 0.008 * t));
  }
  long.sort((a, b) => b.lam - a.lam);
  let sum = 0; for (let i = 0; i < NG; i++) sum += long[i].k * long[i].A;
  const Q = Math.min(1.0, 0.75 / sum);
  for (const w of long) w.Q = Q;

  // short chop: quantize each wavevector to the tile lattice so the tile is exactly periodic
  const short = [];
  const used = new Set();
  for (let i = 0; short.length < NS && i < NS * 20; i++) {
    const t = (short.length + R() * 0.8) / NS;
    const lam = 16 * Math.pow(0.35 / 16, t);
    // wind sea tail (16..6 m) then short chop and ripples (6..0.35 m) with a wide spread
    const w = lam > 6 ? mk(lam, 138 + gauss() * (40 + 18 * (16 - lam) / 10), 0.028 + 0.012 * (16 - lam) / 10)
                      : mk(lam, 138 + gauss() * 60, 0.034 - 0.012 * Math.log(6 / lam) / Math.log(6 / 0.35));
    const nx = Math.round(w.dx * TILE_L / lam), nz = Math.round(w.dz * TILE_L / lam);
    const key = nx + ',' + nz;
    if ((nx === 0 && nz === 0) || used.has(key)) continue;
    used.add(key);
    const kx = 2 * Math.PI * nx / TILE_L, kz = 2 * Math.PI * nz / TILE_L, k = Math.hypot(kx, kz);
    const kA = w.k * w.A;
    short.push({ lam: 2 * Math.PI / k, k, dx: kx / k, dz: kz / k, A: kA / k, omega: Math.sqrt(9.81 * k), phase0: w.phase0 });
  }
  while (short.length < NS) short.push({ lam: 1, k: 6.283, dx: 1, dz: 0, A: 0, omega: 7.85, phase0: 0 });
  let ss = 0; for (const w of short) ss += w.k * w.A;
  const Qs = Math.min(1.0, 0.45 / ss);
  for (const w of short) w.Q = Qs;
  return { long, short };
}
