// Title screen + settings. Cinematic course flyover runs behind it. Settings persist in localStorage.
const KEY = 'carry.settings.v1';
export const DEFAULTS = { tees: 0, player: 'tour', sky: 'Partly cloudy', wind: 'Breezy', tracer: true, assist: true, quality: 'High', golfers: 1, names: ['Player 1', 'Player 2', 'Player 3', 'Player 4'] };
export const SHIRTS = [null, 0x8c1d22, 0xe9e6dc, 0x1f5a3a];   // golfer 1 keeps the navy polo
const RKEY = 'carry.rounds.v1';
export function loadRounds() { try { return JSON.parse(localStorage.getItem(RKEY) || '[]'); } catch { return []; } }
export function saveRound(r) { const a = loadRounds(); a.unshift(r); localStorage.setItem(RKEY, JSON.stringify(a.slice(0, 60))); }
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
export const QUALITY = { Ultra: 2, High: 1.5, Balanced: 1 };
// softened Dec 12 (Graham: 'the wind is way too strong'): the default Breezy was 11 mph and moved a wedge ~8 yds
export const WIND = { Calm: 0, Light: 3, Breezy: 6, Strong: 11, 'Monterey gale': 17 };
const TEES = ['Championship', 'Middle', 'Forward'];
const PLAYERS = { tour: 'Tour pro', scratch: 'Scratch', amateur: 'Weekend' };
const SKIES = ['Partly cloudy', 'Clear', 'Late afternoon', 'Sunset', 'Overcast', 'Marine layer', 'Rain'];

export function loadSettings() {
  try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch { return { ...DEFAULTS }; }
}
export function saveSettings(s) { localStorage.setItem(KEY, JSON.stringify(s)); }

export function ftIn(m) { if (m <= 0) return 'In the hole'; let f = Math.floor(m / 0.3048), i = Math.round((m / 0.3048 - f) * 12); if (i === 12) { f++; i = 0; } return f ? `${f} ft ${i} in` : `${i} in`; }

export class Menu {
  constructor(root, course, { onPlay, onSettings, onCtp, onResume }) {
    this.course = course; this.onPlay = onPlay; this.onSettings = onSettings; this.onCtp = onCtp; this.onResume = onResume;
    this.s = loadSettings();
    const el = this.el = document.createElement('div');
    el.className = 'menu';
    el.innerHTML = `
      <div class="m-side">
        <div class="m-brand"><div class="m-word">CARRY</div><div class="m-sub">Pebble Beach Golf Links · Monterey Peninsula</div></div>
        <div class="m-tabs">
          <button data-tab="play" class="on">Play</button><button data-tab="holes">Holes</button><button data-tab="rounds">Rounds</button><button data-tab="settings">Settings</button>
        </div>
        <div class="m-page" data-page="play">
          <div class="m-golfers"><div class="m-row"><div class="m-l">Golfers</div><div class="m-seg" data-g="1">${[1, 2, 3, 4].map(n => `<button data-n="${n}">${n}</button>`).join('')}</div></div><div class="m-names"></div></div>
          <button class="m-primary m-resume gone" data-act="resume"></button>
          <button class="m-primary" data-act="round">Play 18 holes</button>
          <button class="m-secondary" data-act="front">Front nine</button>
          <button class="m-secondary" data-act="back">Back nine</button>
          <div class="m-ctp"><div class="m-l">Closest to the pin · five balls</div><div class="m-ctpb"></div></div>
          <div class="m-note">Every contour is from 1&nbsp;m USGS lidar; every tree is a real tree from the 2018 survey.</div>
        </div>
        <div class="m-page" data-page="holes"><div class="m-grid"></div></div>
        <div class="m-page" data-page="rounds"><div class="m-rounds"></div></div>
        <div class="m-page" data-page="settings"><div class="m-set"></div>
          <div class="m-credits">Course from USGS 3DEP lidar and USGS NAIP imagery (public domain) and OpenStreetMap contributors (ODbL). Skies, ground and rock scans from Poly Haven (CC0). Golfer built with MakeHuman/MPFB assets (CC0); trousers "elvs male trouser" by Elvaerwyn (CC-BY 4.0). Club, cup and gallery sounds from Mixkit (Mixkit Sound Effects Free License). Carry is an independent game, not affiliated with Pebble Beach Company.</div></div>
        <div class="m-foot">Space to swing, Space again to hit · A/D aim · W/S club · Esc menu · controllers work too</div>
      </div>`;
    root.appendChild(el);
    el.style.pointerEvents = 'auto';
    el.querySelectorAll('.m-tabs button').forEach(b => b.onclick = () => this.tab(b.dataset.tab));
    el.querySelector('[data-act=round]').onclick = () => this.play(1, 18);
    el.querySelector('[data-act=front]').onclick = () => this.play(1, 9);
    el.querySelector('[data-act=back]').onclick = () => this.play(10, 18);
    const grid = el.querySelector('.m-grid');
    for (const h of course.holes) {
      const b = document.createElement('button');
      const y = h.tees[Math.min(this.s.tees, h.tees.length - 1)]?.yards || h.yards.blue;
      b.innerHTML = `<canvas class="hd" width="132" height="176"></canvas><span class="n">${h.n}</span><span class="p">Par ${h.par}</span><span class="y">${y} yds</span>`;
      b.onclick = () => this.play(h.n, h.n);
      grid.appendChild(b);
    }
    el.querySelectorAll('[data-g] button').forEach(b => b.onclick = () => { this.s.golfers = +b.dataset.n; saveSettings(this.s); this.renderGolfers(); });
    this.renderSettings();
    this.renderGolfers();
    this.renderCtp();
    this.renderResume();
    el.querySelector('[data-act=resume]').onclick = () => { if (this.inRound?.()) { this.hide(); this.onBack?.(); return; } const r = this.resumeData(); if (r) { this.hide(); this.onResume?.(r, this.s); } };
    this.tab('play');
  }
  resumeData() { try { const r = JSON.parse(localStorage.getItem('carry.resume.v1') || 'null'); return r && r.next && r.seats?.length ? r : null; } catch (e) { return null; } }
  // 'Resume round' leads the Play page while a saved round is unfinished; Play 18 holes drops to the second style
  renderResume() {
    const b = this.el.querySelector('[data-act=resume]'), play = this.el.querySelector('[data-act=round]'); if (!b) return;
    // opened with Esc during play: the first button simply goes back to the round in progress
    const live = this.inRound?.();
    if (live) {
      b.classList.remove('gone'); play.classList.remove('m-primary'); play.classList.add('m-secondary');
      b.innerHTML = `Back to the round<span class="m-rs">${live}</span>`;
      return;
    }
    const r = this.resumeData();
    b.classList.toggle('gone', !r); play.classList.toggle('m-primary', !r); play.classList.toggle('m-secondary', !!r);
    if (!r) return;
    const st = r.seats[0], played = st.scores.slice(r.range[0] - 1, r.next - 1), tot = played.reduce((t, x) => t + (x || 0), 0), tp = tot - r.par;
    const label = r.range[0] === 1 && r.range[1] === 18 ? '18 holes' : r.range[0] === 1 ? 'Front nine' : 'Back nine';
    b.innerHTML = `Resume round<span class="m-rs">${label} · hole ${r.next} next · ${r.seats.length > 1 ? r.seats.length + ' golfers' : (tp === 0 ? 'E' : tp > 0 ? '+' + tp : tp) + ' thru ' + played.length}</span>`;
  }
  // the par 3s, each with its saved best (metres in localStorage carry.ctp.v1)
  renderCtp() {
    const box = this.el.querySelector('.m-ctpb'); if (!box) return;
    let best = {}; try { best = JSON.parse(localStorage.getItem('carry.ctp.v1') || '{}'); } catch (e) { /* none */ }
    box.innerHTML = this.course.holes.filter(h => h.par === 3).map(h => `<button data-ctp="${h.n}"><span class="n">${h.n}th</span><span class="y">${best[h.n] != null ? 'Best ' + ftIn(best[h.n]) : 'No best yet'}</span></button>`).join('');
    box.querySelectorAll('button').forEach(b => b.onclick = () => { this.hide(); this.onCtp?.(+b.dataset.ctp, this.s); });
  }
  renderSettings() {
    const s = this.s;
    const row = (label, key, opts, fmt = (x) => x) => `<div class="m-row"><div class="m-l">${label}</div><div class="m-seg" data-key="${key}">${opts.map(o => `<button data-v="${o}" class="${String(s[key]) === String(o) ? 'on' : ''}">${fmt(o)}</button>`).join('')}</div></div>`;
    const box = this.el.querySelector('.m-set');
    box.innerHTML = row('Tees', 'tees', [0, 1, 2], (i) => TEES[i]) + row('Player', 'player', Object.keys(PLAYERS), (k) => PLAYERS[k])
      + row('Conditions', 'sky', SKIES) + row('Wind', 'wind', Object.keys(WIND)) + row('Caddie help', 'assist', [true, false], (v) => (v ? 'On' : 'Off')) + row('Shot tracer', 'tracer', [true, false], (v) => (v ? 'On' : 'Off')) + row('Graphics', 'quality', Object.keys(QUALITY));
    box.querySelectorAll('.m-seg').forEach(seg => seg.querySelectorAll('button').forEach(b => b.onclick = () => {
      const key = seg.dataset.key; let v = b.dataset.v;
      if (key === 'tees') v = +v; if (key === 'tracer' || key === 'assist') v = v === 'true';
      this.s[key] = v; saveSettings(this.s); this.renderSettings(); this.onSettings?.(this.s, key);
    }));
  }
  renderGolfers() {
    const s = this.s; s.names = (s.names || DEFAULTS.names).slice(0, 4); while (s.names.length < 4) s.names.push(`Player ${s.names.length + 1}`);
    this.el.querySelectorAll('[data-g] button').forEach(b => b.classList.toggle('on', +b.dataset.n === s.golfers));
    const box = this.el.querySelector('.m-names');
    box.innerHTML = s.golfers > 1 ? s.names.slice(0, s.golfers).map((n, i) => `<label><i style="background:#${(SHIRTS[i] ?? 0x1d2c5a).toString(16).padStart(6, '0')}"></i><input maxlength="14" data-i="${i}" value="${esc(n)}"></label>`).join('') : '';
    box.querySelectorAll('input').forEach(inp => {
      inp.onkeydown = (e) => e.stopPropagation();
      inp.oninput = () => { s.names[+inp.dataset.i] = inp.value.trim() || `Player ${+inp.dataset.i + 1}`; saveSettings(s); };
    });
  }
  golfers() {
    const s = this.s;
    return Array.from({ length: s.golfers || 1 }, (_, i) => ({ name: (s.golfers > 1 ? s.names[i] : s.names[0]) || `Player ${i + 1}`, skill: s.player, color: SHIRTS[i] }));
  }
  renderRounds() {
    const rs = loadRounds();
    const box = this.el.querySelector('.m-rounds');
    if (!rs.length) { box.innerHTML = '<div class="m-note">No rounds yet. Finished rounds are saved here with every hole score.</div>'; return; }
    const fmt = (v) => (v === 0 ? 'E' : v > 0 ? `+${v}` : `${v}`);
    const full = rs.filter(r => r.range[0] === 1 && r.range[1] === 18);
    let best = null; for (const r of full) for (const p of r.players) if (!best || p.total < best.p.total) best = { r, p };
    const d = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    const label = (r) => (r.range[0] === 1 && r.range[1] === 18 ? '18 holes' : r.range[0] === r.range[1] ? `Hole ${r.range[0]}` : r.range[0] === 1 ? 'Front nine' : r.range[0] === 10 ? 'Back nine' : `Holes ${r.range[0]}-${r.range[1]}`);
    // career averages over the first golfer's full rounds (the golfer whose name is in Settings)
    const me = this.s.names[0];
    const mine = full.map(r => r.players.find(p => p.name === me) || (r.players.length === 1 ? r.players[0] : null)).filter(Boolean);
    let avg = '';
    if (mine.length) {
      const n = mine.length, mean = (f) => mine.reduce((t, p) => t + f(p), 0) / n;
      const st = mine.filter(p => p.stats), pct = (a, b) => (b ? Math.round(100 * a / b) + '%' : '–');
      const fw = st.reduce((t, p) => t + p.stats.fw, 0), fwN = st.reduce((t, p) => t + p.stats.fwN, 0);
      const gir = st.reduce((t, p) => t + p.stats.gir, 0), girN = st.reduce((t, p) => t + p.stats.girN, 0);
      const putts = st.length ? (st.reduce((t, p) => t + p.stats.putts, 0) / st.length).toFixed(1) : '–';
      avg = `<div class="m-avg"><div><b>${mean(p => p.total).toFixed(1)}</b><span>Average</span></div><div><b>${pct(fw, fwN)}</b><span>Fairways</span></div><div><b>${pct(gir, girN)}</b><span>Greens</span></div><div><b>${putts}</b><span>Putts</span></div><div><b>${n}</b><span>Rounds</span></div></div>`;
    }
    box.innerHTML = (best ? `<div class="m-best"><div class="m-l">Best 18</div><div class="m-bv">${best.p.total}<span>${fmt(best.p.total - best.r.par)}</span></div><div class="m-bs">${esc(best.p.name)} · ${d(best.r.t)}</div>${avg}</div>` : '')
      + `<div class="m-list">${rs.slice(0, 12).map(r => `<div class="m-rr"><div class="m-rd">${d(r.t)}<span>${label(r)}</span>${r.pos ? `<span>${r.pos === '1' ? 'Won' : r.pos} of ${r.field}</span>` : ''}</div><div class="m-rp">${r.players.map(p => `<span>${esc(p.name)} <b>${p.total}</b> ${fmt(p.total - r.par)}${p.stats ? `<em>${p.stats.fwN ? `FIR ${p.stats.fw}/${p.stats.fwN} · ` : ''}GIR ${p.stats.gir}/${p.stats.girN} · ${p.stats.putts} putts</em>` : ''}</span>`).join('')}</div></div>`).join('')}</div>`;
  }
  // yardage-book diagrams for the Holes tab, drawn once from the course's surface map: tee at the bottom, green at
  // the top, rough / first cut / fairway / green / sand / water / trees, the line of play dashed
  drawDiagrams() {
    if (this.diagDone) return; this.diagDone = true;
    const COL = { rough: [62, 96, 44], firstcut: [78, 122, 52], fairway: [96, 150, 62], fringe: [104, 160, 70], green: [128, 188, 88], tee: [112, 170, 76],
      bunker: [228, 214, 178], beach: [214, 200, 164], water: [44, 92, 128], hazard: [52, 98, 124], rock: [104, 96, 88], trees: [36, 60, 36], path: [120, 120, 110], urban: [66, 76, 60], oob: [52, 70, 46] };
    const c = this.course;
    this.el.querySelectorAll('.m-grid button').forEach((b, i) => {
      const h = c.holes[i], cv = b.querySelector('canvas.hd'); if (!cv || !h) return;
      const W = cv.width, H = cv.height, ctx = cv.getContext('2d'), img = ctx.createImageData(W, H);
      const t = h.tees[0].pos, p = h.pin, dx = p[0] - t[0], dz = p[1] - t[1], d = Math.hypot(dx, dz), ux = dx / d, uz = dz / d, vx = -uz, vz = ux;
      // fit tee-to-green plus the line's sideways reach, with margins
      let side = 25; for (const q of h.line || []) side = Math.max(side, Math.abs((q[0] - t[0]) * vx + (q[1] - t[1]) * vz) + 30);
      const sc = Math.min((H * 0.84) / (d + 30), W / (2 * side));
      const y0 = H * 0.92;
      for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
        const al = (y0 - py) / sc, ac = (px - W / 2) / sc;
        const x = t[0] + ux * al + vx * ac, z = t[1] + uz * al + vz * ac;
        const col = COL[c.surfaceName(x, z)] || COL.rough;
        // the hole itself stands out: ground more than ~45 m off the line of play is dimmed
        let dm = 1e9; const Lp = h.line || [t, p];
        for (let j = 1; j < Lp.length; j++) { const ax = Lp[j - 1][0], az = Lp[j - 1][1], bx = Lp[j][0] - ax, bz = Lp[j][1] - az, l2 = bx * bx + bz * bz || 1;
          const f = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / l2)); dm = Math.min(dm, Math.hypot(x - ax - bx * f, z - az - bz * f)); }
        const dim = 1 - 0.45 * Math.min(1, Math.max(0, (dm - 45) / 25));
        const k = (py * W + px) * 4; img.data[k] = col[0] * dim; img.data[k + 1] = col[1] * dim; img.data[k + 2] = col[2] * dim; img.data[k + 3] = 255;
      }
      ctx.putImageData(img, 0, 0);
      const toPx = (q) => [W / 2 + ((q[0] - t[0]) * vx + (q[1] - t[1]) * vz) * sc, y0 - ((q[0] - t[0]) * ux + (q[1] - t[1]) * uz) * sc];
      ctx.setLineDash([3, 3]); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.lineWidth = 1.2; ctx.beginPath();
      (h.line || [t, p]).forEach((q, j) => { const [a2, b2] = toPx(q); j ? ctx.lineTo(a2, b2) : ctx.moveTo(a2, b2); }); ctx.stroke(); ctx.setLineDash([]);
      const [fx, fy] = toPx(p); ctx.fillStyle = '#fff'; ctx.fillRect(fx - 0.6, fy - 9, 1.2, 9); ctx.fillStyle = '#f2c418'; ctx.fillRect(fx + 0.6, fy - 9, 5, 3.5);
      const [tx, ty] = toPx(t); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tx, ty, 2, 0, 7); ctx.fill();
    });
  }
  tab(t) {
    if (t === 'holes') this.drawDiagrams();
    if (t === 'rounds') this.renderRounds();
    this.el.querySelectorAll('.m-tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
    this.el.querySelectorAll('.m-page').forEach(p => p.classList.toggle('show', p.dataset.page === t));
  }
  play(a, b) { this.hide(); this.onPlay?.(a, b, this.s); }
  show() { this.renderResume?.(); this.el.classList.remove('gone'); this.visible = true; }
  hide() { this.el.classList.add('gone'); this.visible = false; if (this.el.contains(document.activeElement)) document.activeElement.blur(); }
}
