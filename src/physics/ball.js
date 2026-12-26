// Golf ball physics: flight (drag + Magnus lift + spin decay + wind profile), bounce (Penner 2001 crater model),
// rolling with slope and stimp-based rolling resistance, cup capture, flagstick, tree canopies and trunks.
// Units: SI. World frame: x east, y up, z south (three.js). Pure JS, no three.js dependency (runs in node).

export const BALL = { m: 0.04593, r: 0.021335, I: 0.4 * 0.04593 * 0.021335 * 0.021335 * 1.1 }; // I ~ 0.4 m r^2 (dimpled core shell ~1.1x)
BALL.A = Math.PI * BALL.r * BALL.r;
export const G = 9.80665;

// Aerodynamic model, fitted to TrackMan PGA Tour averages (see tools/fit_aero.mjs). Exported so the fitter can change it.
export const AERO = {
  // fitted to TrackMan PGA Tour averages (carry, apex, land angle; driver weighted x3, reWidth free; Dec 12 refit):
  // DR 271/275 yd, apex 33/32, land 44/38 deg (was 267 yd, 46 deg); irons within 1-3 yd, land 1-5 deg shallow
  cd0: 0.2441, cdS: 0.09136, cdLow: 0.2471, reCrit: 85450, reWidth: 17010,
  cl1: 0.558, clMax: 0.5188, spinDecay: 0.06721, clRe: 0.09668, cdRe: -0.1039,
};

export function airDensity(tempC = 15, altitudeM = 10, humidity = 0.6) {
  const T = tempC + 273.15;
  const p = 101325 * Math.pow(1 - 2.25577e-5 * altitudeM, 5.25588);
  const es = 610.78 * Math.pow(10, 7.5 * tempC / (tempC + 237.3));
  const pv = humidity * es;
  return (p - pv) / (287.058 * T) + pv / (461.495 * T);
}

// Wind: speed given at 10 m height, log-law profile over grass (z0 ~ 0.03 m), constant direction (unit vec x,z).
export function windAt(wind, y) {
  if (!wind || !wind.speed) return [0, 0, 0];
  const h = Math.max(0.3, y);
  const f = Math.log(h / 0.03) / Math.log(10 / 0.03);
  const gust = wind.gust ? wind.gust : 1;
  const s = wind.speed * Math.max(0, Math.min(1.35, f)) * gust;
  return [wind.dir[0] * s, 0, wind.dir[1] * s];
}

function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function len(a) { return Math.hypot(a[0], a[1], a[2]); }

export function aeroCoeffs(speed, spinRate, rho) {
  const S = BALL.r * spinRate / Math.max(speed, 0.5);
  const nu = 1.5e-5 * 1.225 / rho;
  const Re = speed * 2 * BALL.r / nu;
  // dimpled ball: low subcritical-drag plateau above ~7e4, rising toward smooth-ish drag below
  const t = 1 / (1 + Math.exp((Re - AERO.reCrit) / AERO.reWidth));
  const rr = Math.min(2.6, Re / 1.0e5) - 1;
  const cd = AERO.cd0 + AERO.cdS * S + AERO.cdLow * t + AERO.cdRe * rr;
  const cl = Math.min(0.45, AERO.clMax * Math.pow(Math.max(S, 1e-4), AERO.cl1)) * (1 + AERO.clRe * rr);
  return { cd, cl, S, Re };
}

// derivative of flight state: s = {p:[3], v:[3], w:[3]}
function flightAccel(p, v, w, env) {
  const wind = windAt(env.wind, p[1] - (env.groundY ?? 0));
  const vr = [v[0] - wind[0], v[1] - wind[1], v[2] - wind[2]];
  const sp = len(vr);
  const wr = len(w);
  const { cd, cl } = aeroCoeffs(sp, wr, env.rho);
  const q = 0.5 * env.rho * BALL.A / BALL.m;
  const a = [0, -G, 0];
  a[0] -= q * cd * sp * vr[0]; a[1] -= q * cd * sp * vr[1]; a[2] -= q * cd * sp * vr[2];
  if (wr > 1e-6 && sp > 1e-6) {
    const c = cross(w, vr); const cl_ = len(c);
    if (cl_ > 1e-9) {
      const k = q * cl * sp * sp / cl_;
      a[0] += k * c[0]; a[1] += k * c[1]; a[2] += k * c[2];
    }
  }
  return a;
}

export function flightStep(s, dt, env) {
  // RK4 on position/velocity; spin decays exponentially (torque from air)
  const { p, v } = s;
  const k1v = flightAccel(p, v, s.w, env), k1p = v;
  const p2 = p.map((x, i) => x + k1p[i] * dt / 2), v2 = v.map((x, i) => x + k1v[i] * dt / 2);
  const k2v = flightAccel(p2, v2, s.w, env), k2p = v2;
  const p3 = p.map((x, i) => x + k2p[i] * dt / 2), v3 = v.map((x, i) => x + k2v[i] * dt / 2);
  const k3v = flightAccel(p3, v3, s.w, env), k3p = v3;
  const p4 = p.map((x, i) => x + k3p[i] * dt), v4 = v.map((x, i) => x + k3v[i] * dt);
  const k4v = flightAccel(p4, v4, s.w, env), k4p = v4;
  for (let i = 0; i < 3; i++) {
    p[i] += dt / 6 * (k1p[i] + 2 * k2p[i] + 2 * k3p[i] + k4p[i]);
    v[i] += dt / 6 * (k1v[i] + 2 * k2v[i] + 2 * k3v[i] + k4v[i]);
  }
  const sp = len(v);
  const decay = Math.exp(-AERO.spinDecay * dt * (0.4 + sp / 60));
  s.w[0] *= decay; s.w[1] *= decay; s.w[2] *= decay;
}

// Launch: ball speed (m/s), vertical launch (deg), horizontal launch (deg, + = right of aim), backspin (rpm),
// spin axis tilt (deg, + = right/fade/slice). aim = unit vector [x,z] of target line.
export function launchState(pos, aim, ballSpeed, launchDeg, hDeg, spinRpm, axisDeg) {
  const la = launchDeg * Math.PI / 180, ha = hDeg * Math.PI / 180;
  // aim right-hand: right vector of aim in x-z plane: aim=(ax,az) forward; right = (-az, ax)
  const fx = aim[0], fz = aim[1];
  const rx = -fz, rz = fx;
  const dirH = [fx * Math.cos(ha) + rx * Math.sin(ha), fz * Math.cos(ha) + rz * Math.sin(ha)];
  const v = [dirH[0] * Math.cos(la) * ballSpeed, Math.sin(la) * ballSpeed, dirH[1] * Math.cos(la) * ballSpeed];
  // backspin axis = horizontal, perpendicular to flight dir, pointing to the LEFT of travel (so w x v gives lift up)
  const w0 = spinRpm * 2 * Math.PI / 60;
  // backspin axis points to the RIGHT of travel (right = fwd x up), so w x v = lift up
  const right = [-dirH[1], 0, dirH[0]];
  // tilt: positive axis tilt (fade/slice) rotates the axis down on the right so lift leans right
  const t = axisDeg * Math.PI / 180;
  const vh = [dirH[0], 0, dirH[1]];
  const c = cross(vh, right); // = -up
  const axis = [right[0] * Math.cos(t) + c[0] * Math.sin(t), right[1] * Math.cos(t) + c[1] * Math.sin(t), right[2] * Math.cos(t) + c[2] * Math.sin(t)];
  const al = len(axis);
  return { p: [...pos], v, w: axis.map(x => x / al * w0) };
}

// ---------------- ground interaction ----------------
// Surface parameters: e0 normal restitution scale, mu sliding friction, roll rolling-resistance coeff (from stimp),
// firm crater factor (0 = rigid, 1 = green-like crater), sit = how deep the ball nestles (affects next lie).
export const SURF = {
  oob:      { e: 0.30, mu: 0.45, roll: 0.30, crater: 1.3, name: 'Out of bounds' },
  rough:    { e: 0.22, mu: 0.55, roll: 0.34, crater: 1.5, name: 'Rough' },
  fairway:  { e: 0.40, mu: 0.40, roll: 0.105, crater: 0.9, back: 0.65, name: 'Fairway' },
  green:    { e: 0.38, mu: 0.42, roll: 0.0525, crater: 1.0, back: 0.5, name: 'Green' },
  tee:      { e: 0.40, mu: 0.40, roll: 0.10, crater: 0.9, back: 0.65, name: 'Tee box' },
  bunker:   { e: 0.06, mu: 0.80, roll: 1.80, crater: 2.4, name: 'Bunker' },
  path:     { e: 0.62, mu: 0.30, roll: 0.035, crater: 0.1, name: 'Cart path' },
  water:    { e: 0.0, mu: 1, roll: 5, crater: 0, name: 'Water' },
  beach:    { e: 0.08, mu: 0.80, roll: 1.6, crater: 2.2, name: 'Beach' },
  rock:     { e: 0.55, mu: 0.35, roll: 0.06, crater: 0.05, name: 'Rocks' },
  fringe:   { e: 0.36, mu: 0.42, roll: 0.075, crater: 1.0, back: 0.5, name: 'Fringe' },
  firstcut: { e: 0.32, mu: 0.48, roll: 0.17, crater: 1.1, back: 0.7, name: 'First cut' },
  hazard:   { e: 0.22, mu: 0.55, roll: 0.40, crater: 1.5, name: 'Penalty area' },
  trees:    { e: 0.25, mu: 0.55, roll: 0.40, crater: 1.4, name: 'Under the trees' },
  urban:    { e: 0.50, mu: 0.35, roll: 0.05, crater: 0.1, name: 'Out of bounds' },
};

// Penner, "The run of a golf ball", Can. J. Phys. 80 (2002): crater model, rotates the effective surface normal
// toward the incoming ball, coefficient of restitution falls with impact speed.
export function bounce(s, n, surf, rng = Math.random) {
  const v = s.v, w = s.w;
  const vn0 = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
  if (vn0 >= 0) return;
  const speed = len(v);
  // tangent direction of incoming velocity in the surface plane
  const vt = [v[0] - vn0 * n[0], v[1] - vn0 * n[1], v[2] - vn0 * n[2]];
  const vtl = len(vt);
  const tdir = vtl > 1e-6 ? vt.map(x => x / vtl) : [0, 0, 0];
  const thetaIn = Math.atan2(-vn0, vtl);           // impact angle to surface (rad)
  const thc = Math.min(0.6, surf.crater * (15.4 * Math.PI / 180) * (speed / 18.6) * (thetaIn / (44.4 * Math.PI / 180)));
  // effective normal tilted toward the incoming ball (against tdir)
  const ne = [n[0] * Math.cos(thc) - tdir[0] * Math.sin(thc), n[1] * Math.cos(thc) - tdir[1] * Math.sin(thc), n[2] * Math.cos(thc) - tdir[2] * Math.sin(thc)];
  const nl = len(ne); for (let i = 0; i < 3; i++) ne[i] /= nl;
  const vn = v[0] * ne[0] + v[1] * ne[1] + v[2] * ne[2];
  const vte = [v[0] - vn * ne[0], v[1] - vn * ne[1], v[2] - vn * ne[2]];
  // contact point velocity includes spin: v_c = v_t + w x (-r n)
  const rn = ne.map(x => -BALL.r * x);
  const wxr = cross(w, rn);
  const vc = [vte[0] + wxr[0], vte[1] + wxr[1], vte[2] + wxr[2]];
  const vcl = len(vc);
  // restitution falls with normal speed (Penner fit for greens), scaled per surface
  const vnAbs = -vn;
  let e = vnAbs < 20 ? 0.510 - 0.0375 * vnAbs + 0.000903 * vnAbs * vnAbs : 0.12;
  e = Math.max(0.02, e * surf.e / 0.38);
  const Jn = BALL.m * (1 + e) * vnAbs;
  // friction impulse: slide or grip (rolling at exit), Coulomb limited
  const k = 1 + BALL.m * BALL.r * BALL.r / BALL.I; // 3.5 for solid sphere
  // grip < 1: the grass layer between ball and soil shears, so even a gripping impact leaves the contact point sliding
  const JtGrip = BALL.m * vcl / k * (surf.grip ?? 1);
  const Jt = Math.min(surf.mu * Jn, JtGrip);
  const fdir = vcl > 1e-9 ? vc.map(x => -x / vcl) : [0, 0, 0];
  for (let i = 0; i < 3; i++) v[i] = vte[i] + fdir[i] * Jt / BALL.m + e * vnAbs * ne[i];
  // angular impulse: r x J  (r from centre to contact = -r ne)
  const Jvec = fdir.map(x => x * Jt);
  const tq = cross(rn, Jvec);
  for (let i = 0; i < 3; i++) w[i] += tq[i] / BALL.I;
  // a ball spun back out of its pitch mark has to climb the crater's back wall: part of the reversed tangential speed
  // is lost (surf.back = fraction kept). Forward-releasing impacts are untouched.
  if (surf.back !== undefined && vtl > 1e-6) {
    const vt2 = v[0] * tdir[0] + v[1] * tdir[1] + v[2] * tdir[2];
    if (vt2 < 0) for (let i = 0; i < 3; i++) v[i] -= tdir[i] * vt2 * (1 - surf.back);
  }
  // grass randomness
  const jit = 0.03 * surf.crater;
  v[0] *= 1 + (rng() - 0.5) * jit; v[2] *= 1 + (rng() - 0.5) * jit;
  // the ball must leave the true surface
  const out = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
  if (out < 0) for (let i = 0; i < 3; i++) v[i] -= out * n[i] * 1.01;
}

// Rolling on the surface: v tangent to the ground, slope gravity, rolling resistance, spin -> rolling (w = v x n / r).
export function rollStep(s, dt, n, surf) {
  const v = s.v;
  // project velocity on plane
  const vn = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
  for (let i = 0; i < 3; i++) v[i] -= vn * n[i];
  // gravity along slope: g - (g.n) n ; for a rolling sphere effective a = 5/7 g sin(theta)
  const gt = [-n[0] * (-G * n[1]), -G - n[1] * (-G * n[1]), -n[2] * (-G * n[1])];
  const kRoll = 5 / 7;
  const sp = len(v);
  const a = [gt[0] * kRoll, gt[1] * kRoll, gt[2] * kRoll];
  const fr = surf.roll * G * Math.max(0.2, n[1]);
  // static check: can slope overcome resistance from rest?
  const gtl = len(gt) * kRoll;
  if (sp < 0.02 && gtl <= fr * 1.02) { v[0] = v[1] = v[2] = 0; return true; }
  if (sp > 1e-6) for (let i = 0; i < 3; i++) a[i] -= fr * v[i] / sp;
  const nv = [v[0] + a[0] * dt, v[1] + a[1] * dt, v[2] + a[2] * dt];
  // if resistance flipped direction, stop
  if (sp > 1e-6 && (nv[0] * v[0] + nv[1] * v[1] + nv[2] * v[2]) < 0 && gtl <= fr) { v[0] = v[1] = v[2] = 0; return true; }
  v[0] = nv[0]; v[1] = nv[1]; v[2] = nv[2];
  for (let i = 0; i < 3; i++) s.p[i] += v[i] * dt;
  // rolling without slipping
  const c = cross(n, v);
  for (let i = 0; i < 3; i++) s.w[i] = c[i] / BALL.r;
  return false;
}

export const HOLE_R = 0.054;
