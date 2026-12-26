// HUD: hole card, wind, club, lie, distance, swing meter, shot data, banners, scorecard. Plain DOM over the canvas.
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export class HUD {
  constructor(root) {
    this.root = root;
    root.innerHTML = '';
    this.hole = el('div', 'panel hole');
    this.wind = el('div', 'panel wind');
    this.club = el('div', 'panel club');
    this.dist = el('div', 'panel dist');
    this.meter = el('div', 'meter');
    this.prompt = el('div', 'swingprompt');
    this.meter.innerHTML = `<div class="track"><div class="zone"></div><div class="fill"></div><div class="mark full"></div><div class="mark impact"></div><div class="sweet"></div><div class="cursor"></div><div class="powerset"></div></div><div class="labels"><span>0</span><span>50</span><span>100</span></div>`;
    this.data = el('div', 'panel shotdata');
    this.banner = el('div', 'banner');
    this.toast = el('div', 'toast');
    this.help = el('div', 'help');
    // the basics only; every other key behind H
    const basic = `<b>Swing</b> Space · <b>Aim</b> A/D · <b>Club</b> W/S · <b>Menu</b> Esc · <b>More keys</b> H`;
    const full = `<b>Swing</b> Space, Space · <b>Aim</b> A/D, mouse · <b>Club</b> W/S · <b>Shape</b> Q/E · <b>Spin</b> R/F · <b>Map</b> Tab · <b>Camera</b> C · <b>Mulligan</b> M · <b>Replay</b> V · <b>Slopes</b> G · <b>Menu</b> Esc · <b>Fewer keys</b> H`;
    this.help.innerHTML = basic;
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyH' && !e.repeat && !document.body.classList.contains('inmenu')) { this.helpFull = !this.helpFull; this.help.innerHTML = this.helpFull ? full : basic; } });
    // pin marker: a flag pill over the hole wherever it is on screen, pinned to the screen edge with an arrow when
    // the hole is out of view (Graham, Dec 12: 'hard to see where the pin is ... when ur far away')
    this.pin = el('div', 'pinmark');
    this.pin.innerHTML = `<div class="pm-pill"><span class="pm-flag"></span><b></b><small>yds</small></div><div class="pm-stem"></div><div class="pm-arrow"></div>`;
    // landing marker: where the ball will come down, with its carry (the 3D ring is a sliver from far away)
    this.land = el('div', 'landmark');
    this.land.innerHTML = `<div class="lm-ring"></div><div class="lm-label"></div>`;
    this.card = el('div', 'scorecard');
    this.loading = el('div', 'loading');
    this.loading.innerHTML = `<div class="brand">CARRY</div><div class="course">Pebble Beach Golf Links</div><div class="bar"><div></div></div><div class="msg">Loading</div>`;
    for (const e of [this.land, this.pin, this.hole, this.wind, this.club, this.dist, this.meter, this.prompt, this.data, this.banner, this.toast, this.help, this.card, this.loading]) root.appendChild(e);
    this.windArrow = null;
  }
  progress(f, msg) {
    this.loading.querySelector('.bar div').style.width = `${Math.round(f * 100)}%`;
    this.loading.querySelector('.msg').textContent = msg;
  }
  hideLoading() { this.loading.classList.add('gone'); setTimeout(() => this.loading.remove(), 1200); }

  setHole(h, stroke, toPar, yards, name, ctp) {
    const tp = toPar === 0 ? 'E' : toPar > 0 ? `+${toPar}` : `${toPar}`;
    const right = ctp
      ? `<div class="meta"><div class="lbl">BALL</div><div class="val">${ctp.ball}/${ctp.of}</div></div><div class="meta"><div class="lbl">BEST</div><div class="val">${ctp.best}</div></div>`
      : `<div class="meta"><div class="lbl">SHOT</div><div class="val">${stroke}</div></div><div class="meta"><div class="lbl">TOTAL</div><div class="val ${toPar < 0 ? 'under' : ''}">${tp}</div></div>`;
    this.hole.innerHTML = (name ? `<div class="who">${esc(name)}</div>` : '') + `<div class="num">${h.n}</div><div class="meta"><div class="par">PAR ${h.par}</div><div class="yds">${yards} YDS</div></div><div class="sep"></div>` + right;
  }
  setWind(mph, relAngleDeg, tempF) {
    this.wind.innerHTML = `<div class="compass"><svg viewBox="-20 -20 40 40"><circle r="17" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="1"/><g transform="rotate(${relAngleDeg})"><path d="M0,-13 L5,4 L0,1 L-5,4 Z" fill="#fff"/></g></svg></div><div class="meta"><div class="val">${mph.toFixed(0)}<small> MPH</small></div><div class="lbl">${typeof tempF === 'string' ? tempF : tempF + '°F'}</div></div>`;
  }
  setClub(club, carryYds, lie, shape, spin) {
    const sh = shape < 0 ? 'Draw' : shape > 0 ? 'Fade' : 'Straight';
    const sp = spin > 0 ? 'More spin' : spin < 0 ? 'Less spin' : '';
    this.club.innerHTML = `<div class="lbl">CLUB</div><div class="name">${club.name}</div><div class="row"><span>${club.putter ? 'Putt' : `${carryYds} yds carry`}</span><span class="dot">·</span><span>${sh}${sp ? ' · ' + sp : ''}</span></div><div class="lie"><span class="liedot ${lie.cls}"></span>${lie.name}</div>`;
  }
  setDist(toPinYds, elevFt, playsYds, putt, puttFt) {
    if (putt) {
      this.dist.innerHTML = `<div class="lbl">TO HOLE</div><div class="big">${puttFt}<small> FT</small></div><div class="lbl">${elevFt >= 0 ? '↑' : '↓'} ${Math.abs(elevFt).toFixed(1)} in</div>`;
    } else {
      this.dist.innerHTML = `<div class="lbl">TO PIN</div><div class="big">${toPinYds}<small> YDS</small></div><div class="lbl">${elevFt >= 0 ? '↑' : '↓'} ${Math.abs(elevFt).toFixed(0)} FT · PLAYS ${playsYds}</div>`;
    }
  }
  pinMark(x, y, show, yds, edgeAng = null) {
    const p = this.pin;
    if (!show) { if (p.classList.contains('on')) p.classList.remove('on'); return; }
    p.classList.add('on');
    p.classList.toggle('edge', edgeAng != null);
    p.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    if (edgeAng != null) p.querySelector('.pm-arrow').style.transform = `rotate(${edgeAng.toFixed(3)}rad)`;
    const t = String(yds); const b = p.querySelector('b'); if (b.textContent !== t) b.textContent = t;
  }
  landMark(x, y, show, label) {
    const p = this.land;
    if (!show) { if (p.classList.contains('on')) p.classList.remove('on'); return; }
    p.classList.add('on');
    p.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    const l = p.querySelector('.lm-label'); if (l.textContent !== label) l.textContent = label;
  }
  swingPrompt(html) {
    if (html === this._prompt) return; this._prompt = html;
    if (html) this.prompt.innerHTML = html;
    this.prompt.classList.toggle('show', !!html);
  }
  meterLabels(l, putt) {
    const key = l.join('|'); if (key === this._ml) return; this._ml = key;
    const sp = this.meter.querySelectorAll('.labels span');
    // the 50 / 100 labels sit at those points of the 0..110 track
    l.forEach((t, i) => { if (sp[i]) sp[i].textContent = t; });
    this.meter.classList.toggle('putt', !!putt);
  }
  sweetAt(v) {
    const s = this.meter.querySelector('.sweet');
    if (v == null) { s.classList.remove('show'); return; }
    s.style.left = `${(v / 1.1) * 100}%`; s.classList.add('show');
  }
  meterState(m) {
    // m: {phase, pos (0..1.1), power, impactZone}
    const fill = this.meter.querySelector('.fill');
    const cur = this.meter.querySelector('.cursor');
    const ps = this.meter.querySelector('.powerset');
    const x = (v) => `${(v / 1.1) * 100}%`;
    this.meter.classList.toggle('active', m.phase !== 'idle');
    fill.style.width = m.phase === 'back' ? x(m.pos) : m.phase === 'down' ? x(m.power) : '0%';
    cur.style.left = x(m.pos);
    ps.style.left = x(m.power || 0);
    ps.style.opacity = m.phase === 'down' ? 1 : 0;
  }
  showData(d) {
    this.data.innerHTML = `<div class="hdr">SHOT DATA</div>` + d.map(([k, v, u]) => `<div class="cell"><div class="lbl">${k}</div><div class="val">${v}<small>${u || ''}</small></div></div>`).join('');
    this.data.classList.add('show');
  }
  hideData() { this.data.classList.remove('show'); }
  flash(text, sub = '', ms = 2200, cls = '') {
    this.banner.className = `banner show ${cls}`;
    this.banner.innerHTML = `<div class="t">${text}</div>${sub ? `<div class="s">${sub}</div>` : ''}`;
    clearTimeout(this._bt);
    this._bt = setTimeout(() => { this.banner.className = 'banner'; }, ms);
  }
  // broadcast-style REPLAY bug in the top centre while a replay runs
  replay(on) {
    if (!this.replayTag) { this.replayTag = document.createElement('div'); this.replayTag.className = 'replaytag'; this.replayTag.innerHTML = '<span></span>REPLAY<em>any key to skip</em>'; this.help.parentNode.appendChild(this.replayTag); }
    this.replayTag.classList.toggle('show', !!on);
    this.help.style.opacity = on ? '0' : '';
  }
  // a short dip through black when the camera jumps to a new spot (next shot, replay start/end), as TV cuts do
  dip(ms = 420) {
    if (!this.dipEl) { this.dipEl = document.createElement('div'); this.dipEl.className = 'dip'; this.help.parentNode.insertBefore(this.dipEl, this.help.parentNode.firstChild); }
    const d = this.dipEl; d.style.transition = 'none'; d.style.opacity = '0.9';
    void d.offsetWidth; d.style.transition = `opacity ${ms}ms cubic-bezier(.3,.6,.3,1)`; d.style.opacity = '0';
  }
  note(text, ms = 1600) {
    this.toast.textContent = text; this.toast.classList.add('show');
    clearTimeout(this._tt); this._tt = setTimeout(() => this.toast.classList.remove('show'), ms);
  }
  scorecard(holes, scores, show, seats, foot = 'Press Space to continue · V to watch the last shot again', board = null) {
    if (!show) { this.card.classList.remove('show'); return; }
    const front = holes.slice(0, 9), back = holes.slice(9);
    const sum = (arr, f) => arr.reduce((a, h) => a + (f(h) || 0), 0);
    // yardage from the tees being played (the menu's Tees setting), the official blue card as a fallback
    const ty = (h) => h.tees?.[Math.min(this.teeSel || 0, h.tees.length - 1)]?.yards || h.yards.blue;
    const rows = seats && seats.length ? seats.map(st => ({ name: st.name, sc: st.scores })) : [{ name: 'SCORE', sc: scores }];
    const stats = seats && seats.length === 1 ? seats[0].stats : null;
    const multi = rows.length > 1;
    const cell = (sc, h) => { const s = sc[h.n - 1]; if (s == null) return '<td></td>'; const d = s - h.par; const c = d <= -2 ? 'eagle' : d === -1 ? 'birdie' : d === 0 ? 'par' : d === 1 ? 'bogey' : 'dbl'; return `<td><span class="sc ${c}">${s}</span></td>`; };
    const table = (arr, name) => `<table><tr class="h"><th>HOLE</th>${arr.map(h => `<td>${h.n}</td>`).join('')}<th>${name}</th></tr>
      <tr><th>YARDS</th>${arr.map(h => `<td>${ty(h) || ''}</td>`).join('')}<th>${sum(arr, ty)}</th></tr>
      <tr><th>PAR</th>${arr.map(h => `<td>${h.par}</td>`).join('')}<th>${sum(arr, h => h.par)}</th></tr>
      ${rows.map(r => `<tr class="s"><th>${esc(multi ? r.name.toUpperCase() : r.name)}</th>${arr.map(h => cell(r.sc, h)).join('')}<th>${sum(arr, h => r.sc[h.n - 1]) || ''}</th></tr>`).join('')}
      ${!multi && stats ? `<tr class="st"><th>PUTTS</th>${arr.map(h => `<td>${stats[h.n - 1] ? stats[h.n - 1].putts : ''}</td>`).join('')}<th>${sum(arr, h => stats[h.n - 1]?.putts) || ''}</th></tr>
      <tr class="st"><th>FAIRWAY</th>${arr.map(h => { const x = stats[h.n - 1]; return `<td>${!x || x.fw == null ? '' : x.fw ? '●' : '○'}</td>`; }).join('')}<th></th></tr>
      <tr class="st"><th>GIR</th>${arr.map(h => { const x = stats[h.n - 1]; return `<td>${!x ? '' : x.gir ? '●' : '○'}</td>`; }).join('')}<th></th></tr>` : ''}</table>`;
    const toPar = (sc) => { const pl = holes.filter(h => sc[h.n - 1] != null); return sum(pl, h => sc[h.n - 1]) - sum(pl, h => h.par); };
    const fmt = (t) => (t === 0 ? 'E' : t > 0 ? '+' + t : '' + t);
    const tc = (v) => (v < 0 ? '' : ' class="par"');   // red only under par; even and over in ink
    const head = multi ? `<em>${rows.map(r => `${esc(r.name)}&nbsp;<span${tc(toPar(r.sc))}>${fmt(toPar(r.sc))}</span>`).join('<i></i>')}</em>` : `<span${tc(toPar(rows[0].sc))}>${fmt(toPar(rows[0].sc))}</span>`;
    let lb = '';
    if (board && board.thru > 0) {
      const top = board.rows.slice(0, 8), me = board.rows.find(r => r.you);
      if (me && !top.includes(me)) top[7] = me;
      lb = `<div class="lb"><div class="lbt">Leaderboard<span>thru ${board.thru}</span></div>${top.map(r => `<div class="lr${r.you ? ' you' : ''}"><i>${r.pos}</i><b>${esc(r.name)}</b><em class="${r.tp < 0 ? 'u' : ''}">${fmt(r.tp)}</em></div>`).join('')}</div>`;
    }
    this.card.innerHTML = `<div class="title"><div>Pebble Beach Golf Links</div>${head}</div><div class="cardrow"><div>${table(front, 'OUT')}${table(back, 'IN')}</div>${lb}</div><div class="foot">${foot}</div>`;
    this.card.classList.add('show');
  }

}
