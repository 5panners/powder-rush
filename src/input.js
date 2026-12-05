// Keyboard + Gamepad API (standard mapping) into one input frame. Also drives menu navigation and rumble.
import { clamp } from './util/math.js';
import { PHYS } from './config.js';

const dz = (v, zone = 0.14) => (Math.abs(v) < zone ? 0 : (v - Math.sign(v) * zone) / (1 - zone));

export class Input {
  constructor() {
    this.keys = new Set();
    this.pressed = new Set();     // edge-triggered this frame
    this.padPrev = [];
    this.lastDevice = 'keyboard';
    this.steerK = 0;
    // player settings: how hard the board turns, how fast keys build to full lock, stick dead zone
    this.sens = 1; this.keyRate = 1; this.deadzone = 0.14;
    this.frame = { steer: 0, pitch: 0, jump: false, boost: false, brake: false, grab: 0, tweak: false, rx: 0, ry: 0, look: false };
    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code); this.lastDevice = 'keyboard';
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('gamepadconnected', (e) => { this.lastDevice = 'gamepad'; this.onPad?.(e.gamepad.id); });
  }

  pad() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const p of pads) if (p && p.connected) return p;
    return null;
  }

  // call once per rendered frame
  poll(dt) {
    const k = this.keys, f = this.frame;
    const left = k.has('KeyA') || k.has('ArrowLeft'), right = k.has('KeyD') || k.has('ArrowRight');
    const target = (right ? 1 : 0) - (left ? 1 : 0);
    // ease keyboard steering in over ~120 ms
    this.steerK += clamp(target - this.steerK, (-dt * this.keyRate) / 0.12, (dt * this.keyRate) / 0.12);
    if (target === 0 && Math.abs(this.steerK) < 0.05) this.steerK = 0;
    let steer = this.steerK;
    let pitch = ((k.has('KeyW') || k.has('ArrowUp')) ? 1 : 0) - ((k.has('KeyS') || k.has('ArrowDown')) ? 1 : 0);
    let jump = k.has('Space');
    let grab = (k.has('KeyJ') ? 1 : 0) | (k.has('KeyK') ? 2 : 0) | (k.has('KeyL') ? 4 : 0) | (k.has('Semicolon') ? 8 : 0);
    let boost = k.has('ShiftLeft') || k.has('KeyE');
    let tweak = grab && k.has('ShiftLeft');
    let brake = k.has('KeyQ');
    let look = k.has('Tab');
    let rx = 0, ry = 0;
    this.menu = { up: this.pressed.has('ArrowUp') || this.pressed.has('KeyW'), down: this.pressed.has('ArrowDown') || this.pressed.has('KeyS'), left: this.pressed.has('ArrowLeft') || this.pressed.has('KeyA'), right: this.pressed.has('ArrowRight') || this.pressed.has('KeyD'), ok: this.pressed.has('Enter') || this.pressed.has('Space'), back: this.pressed.has('Escape') };
    this.camToggle = this.pressed.has('KeyC');
    this.pause = this.pressed.has('Escape');
    this.emote = ['Digit1', 'Digit2', 'Digit3', 'Digit4'].findIndex((c) => this.pressed.has(c));

    const p = this.pad();
    if (p) {
      const b = (i) => !!(p.buttons[i] && (p.buttons[i].pressed || p.buttons[i].value > 0.4));
      const was = (i) => !!this.padPrev[i];
      const edge = (i) => b(i) && !was(i);
      const ax = dz(p.axes[0] || 0, this.deadzone), ay = -dz(p.axes[1] || 0);
      rx = dz(p.axes[2] || 0); ry = -dz(p.axes[3] || 0);
      const any = Math.abs(ax) + Math.abs(ay) > 0.2 || p.buttons.some((x) => x.pressed);
      if (any) this.lastDevice = 'gamepad';
      if (Math.abs(ax) > Math.abs(steer)) steer = ax;
      if (Math.abs(ay) > Math.abs(pitch)) pitch = ay;
      jump = jump || b(0); brake = brake || b(1); boost = boost || b(2);
      grab |= (b(4) ? 1 : 0) | (b(5) ? 2 : 0) | (b(6) ? 4 : 0) | (b(7) ? 8 : 0);
      tweak = tweak || (grab && (Math.abs(rx) > 0.5 || Math.abs(ry) > 0.5));
      look = look || b(11);
      if (edge(3)) this.camToggle = true;
      if (edge(9)) this.pause = true;
      for (let i = 12; i <= 15; i++) if (edge(i) && this.emote < 0) this.emote = i - 12;
      // menu nav with d-pad / stick
      const m = this.menu;
      const stickY = (p.axes[1] || 0), stickX = (p.axes[0] || 0);
      const now = performance.now();
      if (!this.navT || now - this.navT > 220) {
        let moved = false;
        if (edge(12) || stickY < -0.6) { m.up = true; moved = true; }
        else if (edge(13) || stickY > 0.6) { m.down = true; moved = true; }
        else if (edge(14) || stickX < -0.6) { m.left = true; moved = true; }
        else if (edge(15) || stickX > 0.6) { m.right = true; moved = true; }
        if (moved) this.navT = now;
      }
      if (Math.abs(stickX) < 0.3 && Math.abs(stickY) < 0.3 && !b(12) && !b(13) && !b(14) && !b(15)) this.navT = 0;
      if (edge(0)) m.ok = true;
      if (edge(1)) m.back = true;
      this.padPrev = p.buttons.map((x) => x.pressed || x.value > 0.4);
      this.padName = p.id;
    }
    f.sens = this.sens * PHYS.steerBase;      // the setting's 100% sits at this share of the full turn rate
    f.steer = clamp(steer, -1, 1); f.pitch = clamp(pitch, -1, 1); f.jump = jump; f.boost = boost; f.brake = brake;
    f.grab = grab; f.tweak = !!tweak; f.rx = rx; f.ry = ry; f.look = look;
    this.pressed.clear();
    return f;
  }

  rumble(strong, weak, ms) {
    if (this.lastDevice !== 'gamepad' || !this.rumbleOn) return;
    const p = this.pad(); const a = p && p.vibrationActuator;
    if (a && a.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: clamp(strong * this.rumbleScale, 0, 1), weakMagnitude: clamp(weak * this.rumbleScale, 0, 1) }).catch(() => {});
  }
}
