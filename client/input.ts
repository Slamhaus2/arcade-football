// Keyboard and gamepad. Buttons mean different things depending on what you're
// doing (the HUD prompt), as in Madden: A snaps, then throws to receiver 1, then
// dives with the ball... Movement comes out in screen terms (x = right, y = up the
// screen); main.ts turns it into field directions using the camera. The item
// button (I / LB) is the same everywhere: it uses whatever you bought.

import { poke } from './sound';
import type { Prompt, Press } from '../shared/types';
import { menuOpen } from './lobby';

export type Device = 'kb' | 'pad';
export type MenuKey = 'up' | 'down' | 'left' | 'right' | 'ok' | 'prevTab' | 'nextTab' | 'shop' | number;

const keys = new Set<string>();
const queued: Press[] = [];
const menu: MenuKey[] = [];
let kickTaps = 0;                 // the kick meter runs here in the browser, so its taps aren't sent
let lastDevice: Device = 'kb';
let prompt: Prompt = '';

export function setPrompt(p: Prompt) {
  prompt = p;
}
export function device(): Device {
  return lastDevice;
}
export function takeMenuKeys(): MenuKey[] {
  return menu.splice(0);
}
export function takeKickTaps(): number {
  const n = kickTaps;
  kickTaps = 0;
  return n;
}

// What each button does in each situation
type Button = 'A' | 'B' | 'X' | 'Y' | 'J' | 'K' | 'L' | 'SPACE' | 'TAB' | 'ITEM';
const ITEM_PROMPTS: Prompt[] = ['throw', 'run', 'endzone', 'hawk', 'defense'];
function pressFor(b: Button): Press | null {
  if (b === 'ITEM') return ITEM_PROMPTS.includes(prompt) ? 'item' : null;
  switch (prompt) {
    case 'snap': return b === 'A' || b === 'SPACE' ? 'snap' : null;
    case 'final': return b === 'A' || b === 'SPACE' ? 'snap' : null;
    case 'throw': return ({ A: 'pass0', J: 'pass0', B: 'pass1', K: 'pass1', X: 'pass2', L: 'pass2' } as const)[b as 'A'] ?? null;
    case 'run': return ({ X: 'juke', J: 'juke', B: 'spin', K: 'spin', A: 'dive', L: 'dive' } as const)[b as 'A'] ?? null;
    // in your own end zone with a kick: the dive button takes a knee instead
    case 'endzone': return ({ X: 'juke', J: 'juke', B: 'spin', K: 'spin', A: 'kneel', L: 'kneel' } as const)[b as 'A'] ?? null;
    case 'hawk':
      if (b === 'Y' || b === 'K') return 'pick';
    // falls through: switch and dive still work with the ball in the air
    case 'cpu-snap':
    case 'defense':
      if (b === 'B' || b === 'TAB') return 'switch';
      if (b === 'X' || b === 'SPACE') return 'tackle'; // X on Xbox, Square on PlayStation
      return null;
    default: return null;
  }
}

const KEY_BUTTON: Record<string, Button> = { Space: 'SPACE', KeyJ: 'J', KeyK: 'K', KeyL: 'L', Tab: 'TAB', KeyI: 'ITEM' };
const MENU_KEYS: Record<string, MenuKey> = {
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right', Enter: 'ok', Space: 'ok', KeyQ: 'prevTab', KeyE: 'nextTab', Tab: 'shop',
};

window.addEventListener('keydown', (e) => {
  if (menuOpen()) return; // the menu has the keyboard
  if (e.code === 'Space' || e.code.startsWith('Arrow') || e.code === 'Tab') e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  lastDevice = 'kb';
  if (prompt === 'call') {
    const m = MENU_KEYS[e.code] ?? (/^Digit[1-9]$/.test(e.code) ? Number(e.code.slice(5)) - 1 : undefined);
    if (m !== undefined) menu.push(m);
    return;
  }
  if (prompt === 'kick') {
    if (e.code === 'Space') kickTaps++;
    return;
  }
  const b = KEY_BUTTON[e.code];
  const press = b && pressFor(b);
  if (press) queued.push(press);
});
window.addEventListener('keyup', (e) => {
  keys.delete(e.code);
  // letting go of a throw button releases the pass (the longer it was held, the harder the throw)
  if (e.code === 'KeyJ' || e.code === 'KeyK' || e.code === 'KeyL') queued.push('release');
});
window.addEventListener('blur', () => keys.clear());

// Standard gamepad buttons
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
let prevButtons: boolean[] = [];
let stickArmed = true;
let startPressed = false;

/** Start on the gamepad (or Esc) since last asked. */
export function takeStart(): boolean {
  const s = startPressed;
  startPressed = false;
  return s;
}
window.addEventListener('keydown', (e) => { if (e.code === 'Escape' && !menuOpen()) startPressed = true; });

function readPad() {
  const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.mapping === 'standard') ?? null;
  if (!pad) return null;
  const buttons = pad.buttons.map((b) => b.pressed || b.value > 0.3);
  if (menuOpen()) { prevButtons = buttons; return null; }
  if (buttons.some(Boolean)) poke();
  const pressed = (i: number) => buttons[i] && !prevButtons[i];
  if (pressed(9)) startPressed = true; // Start: the leave-game screen
  if (buttons.some(Boolean) || Math.hypot(pad.axes[0], pad.axes[1]) > 0.3) lastDevice = 'pad';
  // the left stick works the menu too: one step per push, re-armed when it comes back to centre
  const [sx, sy] = [pad.axes[0] ?? 0, pad.axes[1] ?? 0];
  const stickDir: MenuKey | null = Math.hypot(sx, sy) < 0.6 ? null
    : Math.abs(sx) > Math.abs(sy) ? (sx > 0 ? 'right' : 'left') : (sy > 0 ? 'down' : 'up');
  const stickEdge = stickDir !== null && stickArmed;
  if (stickDir !== null) stickArmed = false;
  else if (Math.hypot(sx, sy) < 0.3) stickArmed = true;
  if (prompt === 'call') {
    if (pressed(PAD.UP)) menu.push('up');
    if (pressed(PAD.DOWN)) menu.push('down');
    if (pressed(PAD.LEFT)) menu.push('left');
    if (pressed(PAD.RIGHT)) menu.push('right');
    if (stickEdge) menu.push(stickDir!);
    if (pressed(PAD.A)) menu.push('ok');
    if (pressed(PAD.LB)) menu.push('prevTab');
    if (pressed(PAD.RB)) menu.push('nextTab');
    if (pressed(PAD.Y)) menu.push('shop');
  } else if (prompt === 'kick') {
    if (pressed(PAD.A)) kickTaps++;
  } else {
    for (const b of ['A', 'B', 'X', 'Y'] as const) {
      const press = pressed(PAD[b]) && pressFor(b);
      if (press) queued.push(press);
    }
    if (pressed(PAD.LB)) {
      const press = pressFor('ITEM');
      if (press) queued.push(press);
    }
  }
  for (const b of ['A', 'B', 'X'] as const) if (!buttons[PAD[b]] && prevButtons[PAD[b]]) queued.push('release');
  prevButtons = buttons;
  let [x, y] = [pad.axes[0], -pad.axes[1]];
  if (Math.hypot(x, y) < 0.2) [x, y] = [0, 0];
  return { x, y, turbo: buttons[PAD.RT] || buttons[PAD.RB] };
}

export interface FrameInput {
  x: number;
  y: number;
  turbo: boolean;
  press: Press[];
}

export function pollInput(): FrameInput {
  let x = 0, y = 0;
  const pad = readPad();
  if (menuOpen()) {
    queued.length = 0;
    return { x: 0, y: 0, turbo: false, press: [] };
  }
  if (prompt !== 'call') {
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
    if (pad && (pad.x || pad.y)) [x, y] = [pad.x, pad.y];
  }
  const turbo = keys.has('ShiftLeft') || keys.has('ShiftRight') || !!pad?.turbo;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  return { x, y, turbo, press: queued.splice(0) };
}
