// The kick meter: an arc under the kicker. Three presses: start, set power, set
// accuracy. Kickoffs and punts are aimed with left/right before the first press.
// It runs here in the browser so network lag can't spoil the timing; the result
// goes to the server, which does the kicking.

import type { Hud, KickResult } from '../shared/types';
import type { Device } from './input';

const POWER_RATE = 1.25;   // meter-lengths per second on the way up (and back down if you wait)
const ACC_RATE = 1.4;      // the needle's speed on its way back through the accuracy zone
const ZONE = 0.3;          // the accuracy zone runs from +ZONE to -ZONE around the mark
const AIM_RATE = 1.3;

type Stage = 'off' | 'aim' | 'power' | 'acc' | 'done';

const root = document.getElementById('kickmeter')!;
const label = root.querySelector('.label')!;
const canvas = root.querySelector('canvas')!;
const ctx = canvas.getContext('2d')!;
const W = canvas.width, H = canvas.height;
const CX = W / 2, CY = H - 6, R = 46;

let stage: Stage = 'off';
let u = 0;          // needle position: 0 = the mark, 1 = full power, below 0 = past the mark
let up = true;
let aim = 0;
let power = 0;
let acc = 0;
let kind = '';

const NAMES: Record<string, string> = { kickoff: 'KICKOFF', punt: 'PUNT', fg: 'FIELD GOAL', xp: 'EXTRA POINT' };

/** Aim (-1..1) while it can still be changed or is showing, for the arrow on the field. */
export function meterAim(): number | null {
  if (stage === 'off' || (kind !== 'kickoff' && kind !== 'punt')) return null;
  return aim;
}

/** Run the meter for this frame. Returns the kick once it's been set. */
export function updateKickMeter(hud: Hud, taps: number, stickX: number, dt: number, dev: Device): KickResult | null {
  if (!hud.kick?.mine) {
    stage = 'off';
    root.style.display = 'none';
    return null;
  }
  if (stage === 'off') {
    stage = 'aim';
    kind = hud.kick.kind;
    u = 0; up = true; aim = 0; power = 0; acc = 0;
  }
  root.style.display = 'flex';
  let result: KickResult | null = null;
  const aimable = kind === 'kickoff' || kind === 'punt';

  if (stage === 'aim') {
    if (aimable) aim = Math.max(-1, Math.min(1, aim + stickX * AIM_RATE * dt));
    if (taps > 0) { taps--; stage = 'power'; u = 0; up = true; }
  }
  if (stage === 'power') {
    u += (up ? 1 : -1) * POWER_RATE * dt;
    if (u >= 1) { u = 1; up = false; }
    if (u <= 0) { u = 0; up = true; }
    if (taps > 0) { taps--; power = u; stage = 'acc'; }
  }
  if (stage === 'acc') {
    u -= ACC_RATE * dt;
    if (taps > 0) { acc = Math.max(-1, Math.min(1, u / ZONE)); stage = 'done'; }
    else if (u <= -ZONE) { u = -ZONE; acc = -1; stage = 'done'; }
    if (stage === 'done') result = { aim: aimable ? aim : 0, power, acc };
  }

  const btn = dev === 'pad' ? 'A' : 'SPACE';
  const hint = stage === 'aim' ? (aimable ? `AIM, THEN ${btn}` : `${btn} TO START`)
    : stage === 'power' ? `${btn}: POWER` : stage === 'acc' ? `${btn}: ACCURACY` : '';
  label.textContent = `${NAMES[kind] ?? ''}  ${hint}`;
  draw();
  return result;
}

// ---------------------------------------------------------------- drawing

/** Needle position → angle along the arc: left end is past the mark, right end is full power. */
const angleAt = (v: number) => Math.PI + ((v + ZONE) / (1 + ZONE)) * Math.PI;

function arc(from: number, to: number, color: string, width: number) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(CX, CY, R, angleAt(from), angleAt(to));
  ctx.stroke();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  ctx.lineCap = 'butt';
  arc(-ZONE, 1, '#000', 12);
  arc(0, 1, '#2a2f55', 8);
  // the accuracy zone: green in the middle, yellow, then red at the edges
  arc(-ZONE, ZONE, '#c8342b', 8);
  arc(-ZONE * 0.55, ZONE * 0.55, '#e8c547', 8);
  arc(-ZONE * 0.18, ZONE * 0.18, '#59e05b', 8);
  // power so far
  const fill = stage === 'power' ? u : stage === 'acc' || stage === 'done' ? power : 0;
  if (fill > ZONE) arc(ZONE, fill, '#ff8a2a', 8);
  // the mark
  const a0 = angleAt(0);
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(CX + Math.cos(a0) * (R - 7), CY + Math.sin(a0) * (R - 7));
  ctx.lineTo(CX + Math.cos(a0) * (R + 7), CY + Math.sin(a0) * (R + 7));
  ctx.stroke();
  // the needle
  const nv = stage === 'aim' ? 0 : stage === 'done' ? acc * ZONE : u;
  const a = angleAt(nv);
  ctx.strokeStyle = stage === 'done' ? '#59e05b' : '#fff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(CX, CY);
  ctx.lineTo(CX + Math.cos(a) * (R + 4), CY + Math.sin(a) * (R + 4));
  ctx.stroke();
  ctx.fillStyle = '#e8c547';
  ctx.fillRect(CX - 3, CY - 3, 6, 6);
  // aim, as a little marker along the bottom
  if (kind === 'kickoff' || kind === 'punt') {
    ctx.fillStyle = '#7fe0ff';
    ctx.fillRect(Math.round(CX + aim * 34) - 2, H - 4, 5, 3);
  }
}
