// Clubs, impact (D-plane) model, lie effects, and full shot simulation (flight, bounces, roll, cup, hazards).
import { AERO, BALL, SURF, HOLE_R, airDensity, launchState, flightStep, bounce, rollStep } from './ball.js';

const MPH = 0.44704, YD = 0.9144;

// TrackMan PGA Tour averages (2019). loft = static loft (deg). Full-swing values for a tour player.
export const CLUBS = [
  { id: 'DR', name: 'Driver', loft: 10.5, cs: 113, aa: -1.3, bs: 167, la: 10.9, spin: 2686, carry: 275 },
  { id: '3W', name: '3 Wood', loft: 15, cs: 107, aa: -2.9, bs: 158, la: 9.2, spin: 3655, carry: 243 },
  { id: '5W', name: '5 Wood', loft: 18, cs: 103, aa: -3.3, bs: 152, la: 9.4, spin: 4350, carry: 230 },
  { id: 'HY', name: 'Hybrid', loft: 21, cs: 100, aa: -3.5, bs: 146, la: 10.2, spin: 4437, carry: 225 },
  { id: '4i', name: '4 Iron', loft: 23, cs: 96, aa: -3.4, bs: 137, la: 11.0, spin: 4836, carry: 203 },
  { id: '5i', name: '5 Iron', loft: 26, cs: 94, aa: -3.7, bs: 132, la: 12.1, spin: 5361, carry: 194 },
  { id: '6i', name: '6 Iron', loft: 29, cs: 92, aa: -4.1, bs: 127, la: 14.1, spin: 6231, carry: 183 },
  { id: '7i', name: '7 Iron', loft: 33, cs: 90, aa: -4.3, bs: 120, la: 16.3, spin: 7097, carry: 172 },
  { id: '8i', name: '8 Iron', loft: 37, cs: 87, aa: -4.5, bs: 115, la: 18.1, spin: 7998, carry: 160 },
  { id: '9i', name: '9 Iron', loft: 41, cs: 85, aa: -4.7, bs: 109, la: 20.4, spin: 8647, carry: 148 },
  { id: 'PW', name: 'Pitching Wedge', loft: 46, cs: 83, aa: -5.0, bs: 102, la: 24.2, spin: 9304, carry: 136 },
  { id: 'GW', name: 'Gap Wedge', loft: 50, cs: 80, aa: -5.0, bs: 97, la: 27.5, spin: 9800, carry: 118 },
  { id: 'SW', name: 'Sand Wedge', loft: 56, cs: 77, aa: -5.0, bs: 89, la: 31.0, spin: 10200, carry: 100 },
  { id: 'LW', name: 'Lob Wedge', loft: 60, cs: 74, aa: -5.0, bs: 80, la: 35.0, spin: 10400, carry: 82 },
  { id: 'PT', name: 'Putter', loft: 3, putter: true },
];

export const PLAYERS = {
  tour: { name: 'Tour pro', speed: 1.0, error: 1.0 },
  scratch: { name: 'Scratch', speed: 0.93, error: 1.4 },
  amateur: { name: 'Club golfer', speed: 0.82, error: 2.0 },
};

// Lie effects: [ball speed factor, spin factor, launch add deg, random spread]
export const LIE = {
  tee: [1, 1, 0, 0], fairway: [1, 1, 0, 0], green: [1, 1, 0, 0], fringe: [0.99, 0.95, 0, 0.01], path: [0.97, 0.9, -0.5, 0.02],
  firstcut: [0.98, 0.85, 0.5, 0.02], rough: [0.9, 0.55, 1.5, 0.06], hazard: [0.86, 0.5, 2, 0.08], trees: [0.85, 0.6, 0, 0.08],
  bunker: [0.82, 0.62, 2.5, 0.07], beach: [0.78, 0.55, 3, 0.09], oob: [0.9, 0.6, 1, 0.06], urban: [0.95, 0.9, 0, 0.02], rock: [0.8, 0.6, 2, 0.12],
};

// a wet course: the ball checks up on landing (less bounce, deeper crater), runs out less on fairways and rough, and
// greens putt about a foot and a half slower on the stimp (rolling resistance x1.15)
const WET = {};
export function wetSurf(s, name) {
  if (WET[name]) return WET[name];
  const putting = name === 'green' || name === 'fringe';
  return (WET[name] = { ...s, e: s.e * (putting ? 0.9 : 0.8), crater: s.crater * 1.2, roll: s.roll * (putting ? 1.15 : name === 'path' || name === 'rock' ? 1.0 : 1.45) });
}

export function weather(opts = {}) {
  const tempC = opts.tempC ?? 16, hum = opts.humidity ?? 0.75;
  return { rho: airDensity(tempC, opts.alt ?? 10, hum), wind: opts.wind || { speed: 0, dir: [1, 0] }, tempC };
}

// Shot input -> launch conditions.
// power 0..1.1 (1 = full swing), err -1..1 timing error (+ = late/right), shape -1 draw .. +1 fade, spinAdj -1 (less) .. +1 (more)
export function launchFor(club, input, lieName, player = PLAYERS.tour, rng = Math.random) {
  if (club.putter) {
    const v = input.power * 9.0; // max 9 m/s ~ 70 m on stimp 11
    const face = input.err * 2.2; // degrees
    return { ballSpeed: v, launch: 2.5, hDeg: face, spin: 0, axis: 0, putt: true };
  }
  const lie = LIE[lieName] || LIE.fairway;
  const p = Math.max(0.05, input.power);
  // swing speed scales with power; partial swings with short clubs lose a little efficiency
  const speedF = p * player.speed;
  const over = Math.max(0, p - 1);
  let bs = club.bs * MPH * speedF * lie[0];
  // partial wedge shots fly lower with less spin, full swing matches tour data
  let la = club.la + (1 - Math.min(p, 1)) * (club.loft > 40 ? 6 : 2) + lie[2];
  let spin = club.spin * (0.55 + 0.45 * Math.min(p, 1)) * lie[1];
  spin *= 1 + 0.25 * (input.spinAdj || 0);
  la += (input.spinAdj || 0) * -1.2;
  // face/path (D-plane). shape: draw = in-to-out path + face slightly closed to target, open to path
  const e = input.err * player.error + over * (rng() - 0.5) * 6 + (rng() - 0.5) * lie[3] * 10;
  const shape = input.shape || 0;
  const path = -shape * 4.5;                     // + = in-to-out (right) for draw
  const face = path * 0.4 + e * 3.2;             // degrees, + = open/right
  const spinLoft = Math.max(4, club.la - club.aa + 4);
  const f2p = face - path;
  const axis = Math.max(-45, Math.min(45, Math.atan(Math.sin(f2p * Math.PI / 180) / Math.sin(spinLoft * Math.PI / 180)) * 180 / Math.PI));
  let hDeg = 0.78 * face + 0.22 * path;
  // uneven lies: uphill adds loft (higher, shorter), downhill de-lofts; ball above the feet pulls left, below pushes right
  if (input.slope) {
    const up = Math.max(-12, Math.min(12, input.slope.along)), side = Math.max(-12, Math.min(12, input.slope.side));   // degrees
    la += up * 0.85;
    bs *= 1 - Math.max(0, up) * 0.006 - Math.max(0, -up) * 0.002;
    spin *= 1 + up * 0.012;
    hDeg += -side * (0.35 + 0.02 * club.loft);
  }
  // mishit: big timing error loses smash
  bs *= 1 - Math.min(0.25, Math.abs(e) * Math.abs(e) * 0.08);
  return { ballSpeed: bs, launch: la, hDeg, spin, axis };
}

export function expectedCarry(club, power, player = PLAYERS.tour) {
  return club.putter ? 0 : club.carry * Math.pow(Math.max(0.05, power) * player.speed, 1.12);
}

// course: needs height(x,z), normal(x,z,out), surfaceName(x,z). pin: {x,z,y}, flagIn bool.
// Returns {samples:[{t,p,v,state}], events:[], rest:{p, lie, holed, penalty}, carry, total, apex, flight info}
export function simulateShot(course, start, aim, launch, env, opts = {}) {
  const dt = 0.002;
  const s = launchState([start[0], start[1] + BALL.r, start[2]], aim, launch.ballSpeed, launch.launch, launch.hDeg, launch.spin, launch.axis);
  const out = { samples: [], events: [], carry: 0, apex: 0, land: null, maxH: 0 };
  const n = [0, 1, 0];
  const pin = opts.pin;
  const SEA = opts.seaLevel ?? 0.95;
  let t = 0, mode = launch.putt ? 'roll' : 'flight', bounces = 0, lastSample = -1;
  let stopped = false, holed = false, penalty = null, rollT = 0;
  const sampleEvery = 1 / 120;
  const startY = start[1];
  const tree = opts.trees; // optional collider: (p, v) => modifies, returns event or null
  const rng = opts.rng || Math.random;
  const push = () => out.samples.push({ t, p: [...s.p], v: [...s.v], w: [...s.w], mode });
  push();
  while (t < 60 && !stopped) {
    if (mode === 'flight') {
      flightStep(s, dt, { rho: env.rho, wind: env.wind, groundY: course.height(s.p[0], s.p[2]) });
      out.apex = Math.max(out.apex, s.p[1] - startY);
      if (tree) { const ev = tree(s, rng); if (ev) out.events.push({ t, type: ev, p: [...s.p] }); }
      const gh = course.height(s.p[0], s.p[2]);
      const surfName = course.surfaceName(s.p[0], s.p[2]);
      if (surfName === 'water' && s.p[1] < SEA + BALL.r) {
        out.events.push({ t, type: 'splash', p: [...s.p] });
        penalty = 'water'; stopped = true; s.p[1] = SEA; break;
      }
      if (s.p[1] - BALL.r <= gh) {
        s.p[1] = gh + BALL.r;
        course.normal(s.p[0], s.p[2], n);
        const surf = env.wet ? wetSurf(SURF[surfName] || SURF.rough, SURF[surfName] ? surfName : 'rough') : (SURF[surfName] || SURF.rough);
        if (!out.land) {
          out.land = [...s.p];
          out.carry = Math.hypot(s.p[0] - start[0], s.p[2] - start[2]);
          out.landAngle = Math.atan2(-s.v[1], Math.hypot(s.v[0], s.v[2])) * 180 / Math.PI;
          out.landSurf = surfName;
        }
        const vn = s.v[0] * n[0] + s.v[1] * n[1] + s.v[2] * n[2];
        out.events.push({ t, type: 'bounce', p: [...s.p], surf: surfName, speed: -vn });
        // ball hitting the flagstick on the fly
        bounce(s, n, surf, rng);
        bounces++;
        const vn2 = s.v[0] * n[0] + s.v[1] * n[1] + s.v[2] * n[2];
        if (surfName === 'bunker' || surfName === 'beach') { if (vn2 < 1.2) { s.v[0] *= 0.3; s.v[2] *= 0.3; mode = 'roll'; } }
        if (vn2 < 0.45 || bounces > 30) mode = 'roll';
      }
    } else {
      const gh = course.height(s.p[0], s.p[2]);
      s.p[1] = gh + BALL.r;
      course.normal(s.p[0], s.p[2], n);
      const surfName = course.surfaceName(s.p[0], s.p[2]);
      if (surfName === 'water') { out.events.push({ t, type: 'splash', p: [...s.p] }); penalty = 'water'; stopped = true; break; }
      const surf = env.wet ? wetSurf(SURF[surfName] || SURF.rough, SURF[surfName] ? surfName : 'rough') : (SURF[surfName] || SURF.rough);
      // a putt skids before it rolls: slight extra friction for the first 0.25 s
      const done = rollStep(s, dt, n, surf);
      rollT += dt;
      // cup
      if (pin) {
        const dx = s.p[0] - pin.x, dz = s.p[2] - pin.z;
        const d = Math.hypot(dx, dz);
        if (d < HOLE_R) {
          const sp = Math.hypot(s.v[0], s.v[2]);
          // Holmes (1991): the ball drops if it falls far enough before reaching the far lip.
          // chord remaining ~ 2*sqrt(R^2 - b^2) where b is the miss distance perpendicular to motion
          const vx = s.v[0] / (sp || 1), vz = s.v[2] / (sp || 1);
          const b = Math.abs(dx * vz - dz * vx);
          const chord = 2 * Math.sqrt(Math.max(0, HOLE_R * HOLE_R - b * b));
          const tFly = chord / Math.max(sp, 1e-3);
          const drop = 0.5 * 9.81 * tFly * tFly;
          const flagFactor = opts.flagIn ? 1.15 : 1;
          if (drop > BALL.r * 0.85 / flagFactor || sp < 0.25) {
            holed = true; stopped = true;
            out.events.push({ t, type: 'holed', p: [pin.x, pin.y - 0.05, pin.z], speed: sp });
            s.p = [pin.x + dx * 0.3, pin.y - 0.06, pin.z + dz * 0.3];
            break;
          } else if (!s._lip) {
            // lip out: deflect and lose speed
            s._lip = true;
            out.events.push({ t, type: 'lip', p: [...s.p] });
            const ang = Math.sign(dx * vz - dz * vx || 1) * (0.25 + rng() * 0.5) * (1 - b / HOLE_R);
            const c = Math.cos(ang), sn = Math.sin(ang);
            const nvx = s.v[0] * c - s.v[2] * sn, nvz = s.v[0] * sn + s.v[2] * c;
            s.v[0] = nvx * 0.7; s.v[2] = nvz * 0.7;
          }
        } else if (d > HOLE_R * 1.5) s._lip = false;
      }
      if (done) stopped = true;
    }
    t += dt;
    if (t - lastSample >= sampleEvery) { push(); lastSample = t; }
    if (mode === 'flight' && t > 25) mode = 'roll';
  }
  push();
  const rest = [...s.p];
  const restSurf = holed ? 'cup' : course.surfaceName(rest[0], rest[2]);
  if (!penalty && (restSurf === 'oob' || restSurf === 'urban')) penalty = 'oob';
  if (!penalty && restSurf === 'hazard') penalty = 'hazard';
  out.rest = { p: rest, surf: restSurf, holed, penalty };
  out.total = Math.hypot(rest[0] - start[0], rest[2] - start[2]);
  out.time = t;
  out.launch = launch;
  return out;
}

export { YD, MPH };

// Nominal carries: measured from this physics at full power (tour player, calm, 16 C, sea level, flat fairway), so the
// HUD's "yds carry", the caddie's club pick and the real flight agree. Replaces the hand-written table values.
(function calibrateCarries() {
  const env = weather({});
  const flat = { height: () => 0, surfaceName: () => 'fairway', normal: (x, z, n) => { n[0] = 0; n[1] = 1; n[2] = 0; return n; } };
  for (const c of CLUBS) {
    if (c.putter) continue;
    const L = launchFor(c, { power: 1, err: 0, shape: 0, spinAdj: 0 }, 'fairway', PLAYERS.tour, () => 0.5);
    c.carry = Math.round(simulateShot(flat, [0, 0, 0], [1, 0], L, env, { rng: () => 0.5 }).carry / YD);
  }
})();
