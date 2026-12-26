// Game controllers (Xbox / PlayStation / MFi, standard mapping): buttons send the same key codes as the keyboard,
// the left stick aims like the mouse (squared response for fine putting lines).
//   A/Cross swing · B/Circle mulligan · X/Square replay · Y/Triangle camera · D-pad up/down club · LB/RB shape
//   LT/RT spin · View/Share map · Menu/Options menu (A on the menu picks its first button)
const MAP = { 0: 'Space', 1: 'KeyM', 2: 'KeyV', 3: 'KeyC', 4: 'KeyQ', 5: 'KeyE', 6: 'KeyF', 7: 'KeyR', 8: 'Tab', 9: 'Escape', 12: 'KeyW', 13: 'KeyS', 14: 'KeyA', 15: 'KeyD' };
const REPEAT = new Set([14, 15]);   // d-pad left/right nudge the aim and repeat while held

export class Pads {
  constructor(game, menu) {
    this.game = game; this.menu = menu; this.prev = {}; this.held = {};
    window.addEventListener('gamepadconnected', (e) => { this.on = true; game.hud?.note?.(`Controller connected`); });
  }
  send(code) { window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code === 'Escape' ? 'Escape' : '', bubbles: true })); }
  update(dt) {
    if (!this.on || !navigator.getGamepads) return;
    for (const p of navigator.getGamepads()) {
      if (!p || !p.connected) continue;
      const prev = this.prev[p.index] || (this.prev[p.index] = []);
      p.buttons.forEach((b, i) => {
        const down = b.pressed || b.value > 0.5;
        const code = MAP[i];
        if (code && down && !prev[i]) {
          if (this.menu?.visible && i === 0) { const btn = [...this.menu.el.querySelectorAll('[data-act=resume]:not(.gone), [data-act=round]')][0]; btn?.click(); }
          else this.send(code);
          this.held[i] = -0.35;   // first repeat after 0.35 s
        } else if (code && down && REPEAT.has(i)) {
          this.held[i] += dt; if (this.held[i] > 0.06) { this.held[i] = 0; this.send(code); }
        }
        prev[i] = down;
      });
      const x = p.axes[0] || 0;
      if (Math.abs(x) > 0.15 && !this.menu?.visible) { const k = (Math.abs(x) - 0.15) / 0.85; this.game.mouseAim(Math.sign(x) * k * k * 260 * dt); this.game.updateHud?.(); }
    }
  }
}
