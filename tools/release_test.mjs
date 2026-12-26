// Flat-surface release test: carry vs total for every club at full power (and half wedges) landing on a given surface.
// node tools/release_test.mjs [green|fairway|firstcut]
import { CLUBS, PLAYERS, launchFor, simulateShot, weather } from '../src/physics/shot.js';
const surf = process.argv[2] || 'green';
const course = { height: () => 0, normal: (x, z, n) => { n[0] = 0; n[1] = 1; n[2] = 0; return n; }, surfaceName: () => surf };
const YD = 1 / 0.9144, env = weather({});
const out = [];
for (const c of CLUBS) {
  if (c.putter) continue;
  for (const p of c.id.match(/W$|PW|GW|SW|LW/) && !/^\dW|DR/.test(c.id) ? [1, 0.6] : [1]) {
    const launch = launchFor(c, { power: p, shape: 0, err: 0 }, 'fairway', PLAYERS.tour, () => 0.5);
    const r = simulateShot(course, [0, 0.021, 0], [1, 0], launch, env, {});
    out.push(`${c.id}${p < 1 ? '@' + p : ''} c${(r.carry * YD).toFixed(0)} t${(r.total * YD).toFixed(0)} (${((r.total - r.carry) * YD).toFixed(1)})`);
  }
}
console.log(surf + ': ' + out.join('  '));
