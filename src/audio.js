// Sound: recorded club impacts, cup drop and gallery (Mixkit free licence clips in public/assets/audio, trimmed and
// loudness-matched by hand), with procedural fallbacks, landings by surface, splash and an ambient Pacific surf bed.
const SAMPLES = ['drive1', 'drive2', 'iron1', 'iron2', 'chip', 'putt', 'cup', 'crowd_birdie', 'crowd_big', 'crowd_polite', 'crowd_groan'];
import { FILES } from './files.js';

export class Audio {
  constructor(base = FILES + '/assets/audio') { this.ctx = null; this.on = true; this.base = base; this.buf = {}; }
  loadSamples() {
    for (const n of SAMPLES) {
      fetch(`${this.base}/${n}.mp3`).then(r => r.arrayBuffer()).then(a => this.ctx.decodeAudioData(a)).then(b => { this.buf[n] = b; }).catch(() => {});
    }
  }
  // play a recorded clip; false if it is not loaded (the caller falls back to the synth)
  sample(name, gain = 1, rate = 1, pan = 0) {
    const b = this.buf[name]; if (!b) return false;
    const t = this.ctx.currentTime, s = this.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = rate;
    const g = this.ctx.createGain(); g.gain.value = gain;
    let out = g;
    if (pan && this.ctx.createStereoPanner) { const p = this.ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); out = p; }
    s.connect(g); out.connect(this.master); s.start(t);
    return true;
  }
  ensure() {
    if (this.ctx) return;
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.8; this.master.connect(this.ctx.destination);
    this.loadSamples();
    const n = this.ctx.sampleRate * 2; const b = this.ctx.createBuffer(1, n, this.ctx.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    this.noise = b;
    // shoreline bed: low surf rumble (brown noise) under individual breaking waves
    const bn = this.ctx.createBuffer(2, this.ctx.sampleRate * 6, this.ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const x = bn.getChannelData(c); let last = 0; for (let i = 0; i < x.length; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; x[i] = last * 3.2; } }
    const src = this.ctx.createBufferSource(); src.buffer = bn; src.loop = true;
    const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
    this.surf = this.ctx.createGain(); this.surf.gain.value = 0.0;
    this.surfBus = this.ctx.createGain(); this.surfBus.gain.value = 0.0; this.surfBus.connect(this.master);
    src.connect(lp).connect(this.surf).connect(this.master); src.start();
    // wind across the ears: band-passed noise whose level and pitch follow the course wind
    const ws = this.ctx.createBufferSource(); ws.buffer = this.noise; ws.loop = true;
    this.windF = this.ctx.createBiquadFilter(); this.windF.type = 'bandpass'; this.windF.frequency.value = 420; this.windF.Q.value = 0.5;
    this.windG = this.ctx.createGain(); this.windG.gain.value = 0.0;
    const wl = this.ctx.createOscillator(); wl.frequency.value = 0.13; const wlg = this.ctx.createGain(); wlg.gain.value = 0.0; this.windLfo = wlg;
    wl.connect(wlg).connect(this.windG.gain); wl.start();
    ws.connect(this.windF).connect(this.windG).connect(this.master); ws.start();
    this.surfLevel = 0.22;
    this.ambience(0.22);
    this.waves();
    this.birds();
  }
  // one breaking wave: swell builds, crashes, then the wash fizzes up the beach and drains back
  waves() {
    const one = () => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime, k = 0.6 + Math.random() * 0.6, pan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      if (pan) { pan.pan.value = (Math.random() - 0.5) * 1.2; pan.connect(this.surfBus); }
      const out = pan || this.surfBus;
      const mk = (type, f0, f1, q, a, peak, hold, rel) => {
        const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
        const f = this.ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
        f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + a + hold + rel);
        const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(peak * k, t + a); g.gain.setValueAtTime(peak * k, t + a + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
        s.connect(f).connect(g).connect(out); s.start(t, Math.random()); s.stop(t + a + hold + rel + 0.1);
      };
      mk('lowpass', 250, 700, 0.7, 1.6, 0.35, 0.2, 1.2);         // swell rising
      mk('lowpass', 1400, 500, 0.5, 1.75, 0.55, 0.1, 1.4);       // crash
      mk('bandpass', 3800, 2200, 0.6, 2.2, 0.16, 0.6, 3.8);      // wash fizz up the beach
      mk('highpass', 5000, 7000, 0.7, 3.0, 0.05, 0.4, 4.5);      // drain through pebbles
      setTimeout(one, 5200 + Math.random() * 6500);
    };
    setTimeout(one, 600);
  }
  wind(mph) {   // course wind for the ambient bed
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.min(mph / 25, 1);
    this.windG.gain.setTargetAtTime(0.012 + 0.05 * v, t, 2); this.windLfo.gain.setTargetAtTime(0.01 + 0.035 * v, t, 2);
    this.windF.frequency.setTargetAtTime(300 + 500 * v, t, 2);
  }
  gull(v = 1) {   // western gull call: a harsh descending 'kee-ow' with a few harmonics
    if (!this.ctx || !this.on) return;
    const n = 1 + (Math.random() * 3 | 0);
    for (let i = 0; i < n; i++) {
      const t = this.ctx.currentTime + i * (0.32 + Math.random() * 0.12), f0 = 1500 + Math.random() * 400, d = 0.26 + Math.random() * 0.12;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.03 * v, t + 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 1.4;
      bp.connect(g).connect(this.master);
      for (const [m, a] of [[1, 1], [2, 0.5], [3, 0.3]]) {
        const o = this.ctx.createOscillator(); o.type = 'sawtooth'; const og = this.ctx.createGain(); og.gain.value = a;
        o.frequency.setValueAtTime(f0 * 0.8 * m, t); o.frequency.linearRampToValueAtTime(f0 * m, t + d * 0.3); o.frequency.exponentialRampToValueAtTime(f0 * 0.55 * m, t + d);
        o.connect(og).connect(bp); o.start(t); o.stop(t + d + 0.02);
      }
    }
  }
  rain(on) {   // steady hiss of rain on turf + a low patter; fades in and out
    this.ensure(); if (!this.ctx) return;
    if (!this.rainG) {
      const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
      const hp = this.ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
      const pk = this.ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 5200; pk.gain.value = 4;
      const s2 = this.ctx.createBufferSource(); s2.buffer = this.noise; s2.loop = true;
      const lp = this.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700;
      this.rainG = this.ctx.createGain(); this.rainG.gain.value = 0;
      const g2 = this.ctx.createGain(); g2.gain.value = 0.5;
      s.connect(hp).connect(pk).connect(this.rainG); s2.connect(lp).connect(g2).connect(this.rainG);
      this.rainG.connect(this.master); s.start(); s2.start(0, 0.7);
    }
    this.rainG.gain.setTargetAtTime(on ? 0.09 : 0, this.ctx.currentTime, 1.2);
  }
  ambience(v) {
    if (!this.surf) return;
    this.surf.gain.setTargetAtTime(v * 0.8, this.ctx.currentTime, 1.5);
    this.surfBus.gain.setTargetAtTime(v * 2.2, this.ctx.currentTime, 1.5);
  }
  birds() {
    const chirp = () => {
      if (!this.ctx) return;
      const t = this.ctx.currentTime; const o = this.ctx.createOscillator(); const g = this.ctx.createGain();
      const f0 = 2200 + Math.random() * 1800; o.frequency.setValueAtTime(f0, t);
      for (let i = 0; i < 3; i++) o.frequency.exponentialRampToValueAtTime(f0 * (0.7 + Math.random() * 0.6), t + 0.05 + i * 0.06);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.015, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.3);
      setTimeout(chirp, 2500 + Math.random() * 9000);
    };
    setTimeout(chirp, 3000);
  }
  burst(dur, freq, q, gain, type = 'bandpass', decay = dur) {
    const t = this.ctx.currentTime; const s = this.ctx.createBufferSource(); s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random()); s.stop(t + dur);
  }
  tone(freq, dur, gain, type = 'sine', bend = 1) {
    const t = this.ctx.currentTime; const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t); o.frequency.exponentialRampToValueAtTime(freq * bend, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur);
  }
  play(name, v = 1, surf) {
    this.ensure(); if (!this.ctx || !this.on) return;
    switch (name) {
      case 'tick': this.tone(1800, 0.03, 0.05, 'square'); break;
      case 'drive': if (this.sample(Math.random() < 0.5 ? 'drive1' : 'drive2', 0.45 + 0.5 * v, 0.97 + Math.random() * 0.06)) break; this.burst(0.25, 3200, 1.2, 0.9 * v, 'bandpass', 0.18); this.tone(5200, 0.05, 0.25 * v, 'triangle', 0.6); this.burst(0.5, 600, 0.7, 0.25 * v, 'lowpass', 0.45); break;
      case 'iron': if (v < 0.55 ? this.sample('chip', 0.35 + 0.6 * v, 0.98 + Math.random() * 0.05) : this.sample(Math.random() < 0.5 ? 'iron1' : 'iron2', 0.4 + 0.5 * v, 0.97 + Math.random() * 0.06)) break; this.burst(0.15, 4200, 2.5, 0.8 * v, 'bandpass', 0.08); this.tone(2600, 0.04, 0.3 * v, 'square', 0.5); this.burst(0.35, 900, 0.8, 0.3 * v, 'lowpass', 0.25); break;
      case 'putt': if (this.sample('putt', 0.25 + 0.55 * Math.min(1, v * 1.6), 1.0)) break; this.tone(1400, 0.05, 0.25 * Math.max(0.3, v), 'triangle', 0.7); this.burst(0.06, 3000, 3, 0.15, 'bandpass', 0.04); break;
      case 'land': {
        if (surf === 'tree') { this.burst(0.07, 1300, 3, 0.45 * v, 'bandpass', 0.05); this.tone(520, 0.06, 0.18 * v, 'triangle', 0.85); this.burst(0.35, 2600, 0.8, 0.12 * v, 'highpass', 0.3); break; }   // knock + leaf rustle
        if (surf === 'rock' || surf === 'urban' || surf === 'path' || surf === 'cartpath') { this.burst(0.05, 3600, 2.5, 0.55 * v, 'bandpass', 0.03); this.tone(2300, 0.03, 0.2 * v, 'square', 0.7); break; }   // hard click
        if (surf === 'green') { this.burst(0.16, 420, 0.9, 0.3 * v, 'lowpass', 0.1); break; }   // muffled thump on the firm, short turf
        const soft = surf === 'bunker' || surf === 'beach' || surf === 'rough'; this.burst(0.2, soft ? 500 : 900, 0.8, 0.35 * v, 'lowpass', soft ? 0.15 : 0.1); break;
      }
      case 'cup': if (this.sample('cup', 0.8, 1.0)) break; [0, 0.09, 0.16, 0.21].forEach((d, i) => setTimeout(() => this.tone(900 - i * 90, 0.08, 0.25, 'triangle', 0.8), d * 1000)); setTimeout(() => this.cheer(0.5), 350); break;
      case 'lip': this.tone(700, 0.08, 0.2, 'triangle', 0.8); setTimeout(() => this.groan(), 300); break;
      case 'splash': this.burst(0.9, 1400, 0.6, 0.5, 'lowpass', 0.8); this.burst(0.6, 3000, 1.2, 0.2, 'bandpass', 0.5); setTimeout(() => this.groan(), 400); break;
      case 'cheer': if (this.sample(v > 1.5 ? 'crowd_big' : 'crowd_birdie', 0.5, 1, 0)) break; this.cheer(1); break;
      case 'clap': if (this.sample('crowd_polite', 0.4, 1, 0)) break; this.cheer(0.45); break;
    }
  }
  cheer(v) {
    // crowd roar: band-limited noise swell + clap texture
    const t = this.ctx.currentTime; const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 0.6;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.45 * v, t + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + 3.6);
    for (let i = 0; i < 60 * v; i++) setTimeout(() => this.burst(0.03, 2500 + Math.random() * 2000, 2, 0.06 * Math.random(), 'bandpass', 0.02), Math.random() * 2800);
  }
  groan() {
    if (this.sample('crowd_groan', 0.45)) return;
    const t = this.ctx.currentTime; const s = this.ctx.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.setValueAtTime(700, t); f.frequency.linearRampToValueAtTime(350, t + 1.2); f.Q.value = 1.5;
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.25); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + 1.5);
  }
}
