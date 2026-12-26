// Fit the aero model to TrackMan PGA Tour averages (2019 release): carry, apex height, land angle.
import { AERO, airDensity, launchState, flightStep } from '../src/physics/ball.js';

const MPH = 0.44704, YD = 0.9144;
// club, clubSpeed mph, attack, ballSpeed mph, launch deg, spin rpm, maxHeight yd, landAngle deg, carry yd
export const TOUR = [
  ['Driver', 113, -1.3, 167, 10.9, 2686, 32, 38, 275],
  ['3 Wood', 107, -2.9, 158, 9.2, 3655, 30, 43, 243],
  ['5 Wood', 103, -3.3, 152, 9.4, 4350, 31, 47, 230],
  ['Hybrid', 100, -3.5, 146, 10.2, 4437, 29, 47, 225],
  ['3 Iron', 98, -3.1, 142, 10.4, 4630, 27, 46, 212],
  ['4 Iron', 96, -3.4, 137, 11.0, 4836, 28, 48, 203],
  ['5 Iron', 94, -3.7, 132, 12.1, 5361, 31, 49, 194],
  ['6 Iron', 92, -4.1, 127, 14.1, 6231, 30, 50, 183],
  ['7 Iron', 90, -4.3, 120, 16.3, 7097, 32, 50, 172],
  ['8 Iron', 87, -4.5, 115, 18.1, 7998, 31, 50, 160],
  ['9 Iron', 85, -4.7, 109, 20.4, 8647, 30, 51, 148],
  ['PW', 83, -5.0, 102, 24.2, 9304, 29, 52, 136],
];

export function simulate(row, rho) {
  const [, , , bs, la, spin] = row;
  const s = launchState([0, 0, 0], [1, 0], bs * MPH, la, 0, spin, 0);
  const env = { rho, wind: null, groundY: 0 };
  let apex = 0, prev = [...s.p], t = 0;
  const dt = 0.002;
  while (t < 20) {
    prev = [...s.p];
    flightStep(s, dt, env);
    t += dt;
    apex = Math.max(apex, s.p[1]);
    if (s.p[1] < 0 && s.v[1] < 0) break;
  }
  const f = prev[1] / (prev[1] - s.p[1]);
  const carry = prev[0] + (s.p[0] - prev[0]) * f;
  const land = Math.atan2(-s.v[1], Math.hypot(s.v[0], s.v[2])) * 180 / Math.PI;
  return { carry: carry / YD, apex: apex / YD, land, t, lateral: s.p[2] / YD };
}

const rho = airDensity(25, 0, 0.5); // TrackMan normalises to 77F sea level
const KEYS = ['cd0', 'cdS', 'cdLow', 'reCrit', 'cl1', 'clMax', 'spinDecay', 'clRe', 'cdRe'];
const SCALE = [0.05, 0.1, 0.1, 1.5e4, 0.1, 0.08, 0.02, 0.1, 0.03];

function loss() {
  let L = 0;
  for (const row of TOUR) {
    const r = simulate(row, rho);
    L += ((r.carry - row[8]) / 3) ** 2 + ((r.apex - row[6]) / 2) ** 2 + ((r.land - row[7]) / 2.5) ** 2;
  }
  return L;
}
function setX(x) { KEYS.forEach((k, i) => { AERO[k] = x[i]; }); }
function f(x) {
  if (x.some((v, i) => v < 0 && i < 7) || x[6] < 0.012 || x[6] > 0.07 || Math.abs(x[7]) > 0.35 || Math.abs(x[8]) > 0.11 || x[4] > 1 || x[4] < 0.15 || x[5] > 0.8 || x[0] < 0.15 || x[0] > 0.3 || x[2] > 0.3 || x[3] > 1.4e5) return 1e9;
  setX(x); return loss();
}

// Nelder-Mead
function nm(x0, iters = 900) {
  const n = x0.length;
  let simplex = [x0, ...x0.map((_, i) => { const y = [...x0]; y[i] += SCALE[i]; return y; })].map(p => ({ p, v: f(p) }));
  for (let it = 0; it < iters; it++) {
    simplex.sort((a, b) => a.v - b.v);
    const c = new Array(n).fill(0);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) c[j] += simplex[i].p[j] / n;
    const w = simplex[n];
    const r = c.map((ci, j) => ci + (ci - w.p[j])); const fr = f(r);
    if (fr < simplex[0].v) {
      const e = c.map((ci, j) => ci + 2 * (ci - w.p[j])); const fe = f(e);
      simplex[n] = fe < fr ? { p: e, v: fe } : { p: r, v: fr };
    } else if (fr < simplex[n - 1].v) simplex[n] = { p: r, v: fr };
    else {
      const k = c.map((ci, j) => ci + 0.5 * (w.p[j] - ci)); const fk = f(k);
      if (fk < w.v) simplex[n] = { p: k, v: fk };
      else simplex = simplex.map((s, i) => i === 0 ? s : (() => { const p = s.p.map((v, j) => simplex[0].p[j] + 0.5 * (v - simplex[0].p[j])); return { p, v: f(p) }; })());
    }
  }
  simplex.sort((a, b) => a.v - b.v);
  return simplex[0];
}

Object.assign(AERO, { cd0: 0.22, cdS: 0.1, cdLow: 0.15, reCrit: 7.5e4, cl1: 0.4, clMax: 0.54, spinDecay: 0.03, clRe: 0, cdRe: 0 });
let best = { p: KEYS.map(k => AERO[k]), v: f(KEYS.map(k => AERO[k])) };
console.log('start loss', best.v.toFixed(2));
for (let round = 0; round < 8; round++) {
  const r = nm(best.p);
  if (r.v < best.v) best = r;
  console.log('round', round, best.v.toFixed(3));
}
setX(best.p);
console.log(JSON.stringify(Object.fromEntries(KEYS.map(k => [k, +AERO[k].toPrecision(4)]))));
for (const row of TOUR) {
  const r = simulate(row, rho);
  console.log(row[0].padEnd(7), 'carry', r.carry.toFixed(0), '/', row[8], ' apex', r.apex.toFixed(0), '/', row[6], ' land', r.land.toFixed(0), '/', row[7], ' t', r.t.toFixed(1));
}
