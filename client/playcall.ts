// The play-calling screen: a grid of play cards with pixel-art diagrams drawn
// from the same play data the game runs. Pick with arrows / WASD / D-pad or the
// number keys; Enter / Space / A confirms. The offense's plays come in tabs
// (PASS / RUN / SPECIAL): Q / E or LB / RB flip between them.

import { DEF_PLAYS, OFF_PLAYS, type DefPlay, type OffPlay, type Spot } from '../shared/plays';
import type { Hud, OffRole } from '../shared/types';
import type { Device, MenuKey } from './input';

const COLS = 4;
const W = 120, H = 84;           // diagram size in pixels (drawn 2x on screen)
const PX = 3;                    // pixels per yard
const LOS_Y = 58;                // line of scrimmage, pixels from the top

const root = document.getElementById('playcall')!;
let cursor = 0;
let shownFor = '';               // which screen the cards were built for
let cards: HTMLElement[] = [];
let tab = 0;
let tabPlays: number[] = [];     // the plays on the current tab, as indexes into OFF_PLAYS / DEF_PLAYS

interface Tab { name: string; plays: number[] }
const byKind = (test: (k: OffPlay['kind']) => boolean) => OFF_PLAYS.map((p, i) => (test(p.kind) ? i : -1)).filter((i) => i >= 0);
const TABS: Record<'off' | 'def', Tab[]> = {
  off: [
    { name: 'PASS', plays: byKind((k) => k === 'pass') },
    { name: 'RUN', plays: byKind((k) => k === 'run') },
    { name: 'SPECIAL', plays: byKind((k) => k === 'punt' || k === 'fg') },
  ],
  def: [{ name: 'DEFENSE', plays: DEF_PLAYS.map((_, i) => i) }],
};
const diagramCache = new Map<string, HTMLCanvasElement>();

const px = (s: Spot) => [W / 2 + s.x * PX, LOS_Y - s.d * PX] as const;

function base(ctx: CanvasRenderingContext2D) {
  ctx.fillStyle = '#2f6b2a';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#3a7a33';
  for (let d = -5; d < 25; d += 10) ctx.fillRect(0, LOS_Y - (d + 5) * PX, W, 5 * PX);
  ctx.fillStyle = '#e8ecff';
  ctx.fillRect(0, LOS_Y, W, 1);
}

function dot(ctx: CanvasRenderingContext2D, s: Spot, color: string, size = 3) {
  const [x, y] = px(s);
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x - size / 2), Math.round(y - size / 2), size, size);
}

function cross(ctx: CanvasRenderingContext2D, s: Spot, color: string) {
  const [x, y] = px(s).map(Math.round);
  ctx.fillStyle = color;
  for (let i = -1; i <= 1; i++) { ctx.fillRect(x + i, y + i, 1, 1); ctx.fillRect(x + i, y - i, 1, 1); }
}

function path(ctx: CanvasRenderingContext2D, pts: Spot[], color: string, dashed = false) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.setLineDash(dashed ? [2, 2] : []);
  ctx.beginPath();
  pts.forEach((p, i) => { const [x, y] = px(p); i ? ctx.lineTo(x + 0.5, y + 0.5) : ctx.moveTo(x + 0.5, y + 0.5); });
  ctx.stroke();
  ctx.setLineDash([]);
  // arrowhead
  if (pts.length >= 2) {
    const [ax, ay] = px(pts[pts.length - 2]), [bx, by] = px(pts[pts.length - 1]);
    const a = Math.atan2(by - ay, bx - ax);
    ctx.fillStyle = color;
    for (const da of [-2.5, 2.5]) {
      ctx.fillRect(Math.round(bx - Math.cos(a + da / 6) * 3), Math.round(by - Math.sin(a + da / 6) * 3), 2, 2);
    }
  }
}

function offenseDiagram(play: OffPlay) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  base(ctx);
  if (play.kind === 'punt' || play.kind === 'fg') {
    // the kicker sits deeper than the diagram shows: pull him up, and draw the kick
    const shown = { ...play.formation, QB: { ...play.formation.QB, d: Math.max(-8.3, play.formation.QB.d) } };
    const from = shown.QB;
    const to = play.kind === 'punt' ? { x: 0, d: 18 } : { x: 0, d: 17 };
    path(ctx, [from, { x: from.x * 0.5, d: (from.d + to.d) / 2 }, to], '#ffffff', true);
    if (play.kind === 'fg') {
      // the goalposts
      ctx.fillStyle = '#ffe14a';
      const [x, y] = px({ x: 0, d: 18.5 });
      ctx.fillRect(Math.round(x) - 6, Math.round(y), 13, 1);
      ctx.fillRect(Math.round(x) - 6, Math.round(y) - 5, 1, 5);
      ctx.fillRect(Math.round(x) + 6, Math.round(y) - 5, 1, 5);
    }
    for (const s of Object.values(shown)) dot(ctx, s, '#ffffff');
    return c;
  }
  for (const [role, pts] of Object.entries(play.routes)) {
    const start = play.formation[role as OffRole];
    path(ctx, [start, ...pts!], play.kind === 'run' ? '#ff8a4a' : '#ffe14a');
  }
  if (play.handoff) dot(ctx, play.handoff.mesh, '#ff8a4a', 2);
  for (const s of Object.values(play.formation)) dot(ctx, s, '#ffffff');
  return c;
}

function defenseDiagram(play: DefPlay) {
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const ctx = c.getContext('2d')!;
  base(ctx);
  const offense = OFF_PLAYS[0].formation;
  for (const s of Object.values(offense)) dot(ctx, s, 'rgba(255,255,255,0.45)', 2);
  const at = (role: keyof DefPlay['formation']): Spot => {
    const f = play.formation[role];
    return f.alignTo ? { x: offense[f.alignTo].x + f.x, d: f.d } : f;
  };
  for (const [role, a] of Object.entries(play.assign)) {
    const s = at(role as keyof DefPlay['formation']);
    if (a.type === 'rush') path(ctx, [s, { x: s.x * 0.4, d: -3.5 }], '#ff6b5b');
    else if (a.type === 'man') path(ctx, [s, offense[a.target]], '#ffb0a8', true);
    else {
      const [x, y] = px(a.at);
      ctx.strokeStyle = a.deep ? '#5aa0ff' : '#7fe0ff';
      ctx.beginPath();
      ctx.ellipse(x, y, a.r * PX * 0.6, a.r * PX * 0.35, 0, 0, Math.PI * 2);
      ctx.stroke();
      path(ctx, [s, a.at], ctx.strokeStyle as string, true);
    }
  }
  for (const role of Object.keys(play.formation)) cross(ctx, at(role as keyof DefPlay['formation']), '#ff3b2b');
  return c;
}

function diagram(side: 'off' | 'def', i: number) {
  const key = side + i;
  if (!diagramCache.has(key)) diagramCache.set(key, side === 'off' ? offenseDiagram(OFF_PLAYS[i]) : defenseDiagram(DEF_PLAYS[i]));
  return diagramCache.get(key)!;
}

function build(side: 'off' | 'def', which: number) {
  root.querySelector('.cards')!.innerHTML = '';
  const plays = side === 'off' ? OFF_PLAYS : DEF_PLAYS;
  const tabs = TABS[side];
  tab = which;
  tabPlays = tabs[tab].plays;
  const bar = root.querySelector('.tabs') as HTMLElement;
  bar.style.display = tabs.length > 1 ? 'flex' : 'none';
  bar.innerHTML = tabs.map((t, k) => `<span class="${k === tab ? 'on' : ''}">${t.name}</span>`).join('');
  cards = tabPlays.map((idx, i) => {
    const p = plays[idx];
    const card = document.createElement('div');
    card.className = 'card';
    const canvas = diagram(side, idx).cloneNode() as HTMLCanvasElement;
    canvas.getContext('2d')!.drawImage(diagram(side, idx), 0, 0);
    const label = document.createElement('div');
    label.className = 'name';
    label.textContent = `${i + 1} ${p.name}`;
    card.append(canvas, label);
    root.querySelector('.cards')!.appendChild(card);
    return card;
  });
  cursor = 0;
}

/** Update the screen; returns the play to send when one is picked. */
export function updatePlaycall(hud: Hud, keys: MenuKey[], dev: Device): number | null {
  const call = hud.call;
  if (!call) {
    root.style.display = 'none';
    shownFor = '';
    return null;
  }
  root.style.display = 'flex';
  const id = `${call.side}`;
  if (shownFor !== id) { build(call.side, 0); shownFor = id; }
  const tabs = TABS[call.side];
  let picked: number | null = null;
  if (call.chosen < 0) {
    for (const k of keys) {
      const n = cards.length;
      if (k === 'prevTab' || k === 'nextTab') {
        if (tabs.length > 1) build(call.side, (tab + (k === 'nextTab' ? 1 : tabs.length - 1)) % tabs.length);
      } else if (k === 'left') cursor = (cursor + n - 1) % n;
      else if (k === 'right') cursor = (cursor + 1) % n;
      else if (k === 'up') cursor = (cursor + n - COLS) % n;
      else if (k === 'down') cursor = (cursor + COLS) % n;
      else if (k === 'ok') picked = tabPlays[cursor];
      else if (typeof k === 'number' && k < n) { cursor = k; picked = tabPlays[k]; }
    }
  }
  cards.forEach((c, i) => {
    c.classList.toggle('sel', i === cursor);
    c.classList.toggle('chosen', tabPlays[i] === call.chosen);
  });
  root.querySelector('.title')!.textContent = call.side === 'off' ? 'OFFENSE · PICK A PLAY' : 'DEFENSE · PICK A PLAY';
  root.querySelector('.clock')!.textContent = String(call.timeLeft);
  root.querySelector('.help')!.textContent = call.chosen >= 0
    ? 'WAITING FOR THE OTHER TEAM…'
    : (dev === 'pad' ? 'STICK / D-PAD PICK  ·  A CHOOSE' : 'ARROWS / WASD PICK  ·  ENTER CHOOSE  ·  OR PRESS 1-' + cards.length)
      + (tabs.length > 1 ? (dev === 'pad' ? '  ·  LB / RB CHANGE TAB' : '  ·  Q / E CHANGE TAB') : '');
  return picked;
}
