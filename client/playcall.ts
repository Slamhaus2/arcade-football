// The play-calling screen: the shop along the top, and below it a grid of play
// cards with pixel-art diagrams drawn from the same play data the game runs.
// Pick with arrows / WASD / D-pad or the number keys; Enter / Space / A confirms.
// The offense's plays come in tabs (PASS / RUN / SPECIAL): Q / E or LB / RB flip
// between them. Up from the top row of plays (or Tab / Y) goes to the shop.

import { DEF_PLAYS, OFF_PLAYS, type DefPlay, type OffPlay, type Spot } from '../shared/plays';
import { ITEM_BY_KIND, SHOP_LAYOUT, type ItemDef, type ItemKind } from '../shared/items';
import { PLAYCALL_CLOCK } from '../shared/constants';
import { itemIcon } from './itemicons';
import { TEAMS } from './teams';
import type { Hud, OffRole } from '../shared/types';
import type { Device, MenuKey } from './input';

const COLS = 4;
/** The shop in cursor order (row by row): where each item sits, for moving around it. */
interface ShopSpot { def: ItemDef; row: number; sec: number; idx: number }
const SHOP: ShopSpot[] = SHOP_LAYOUT.flatMap((secs, row) =>
  secs.flatMap((s, sec) => s.items.map((def, idx) => ({ def, row, sec, idx }))));
const shopRow = (r: number) => SHOP.flatMap((s, i) => (s.row === r ? [i] : []));
/** The item in row `r` closest to section `sec`, place `idx`. */
function shopAt(r: number, sec: number, idx: number): number {
  const secs = SHOP_LAYOUT[r];
  const s = Math.min(sec, secs.length - 1);
  const i = Math.min(idx, secs[s].items.length - 1);
  return SHOP.findIndex((x) => x.row === r && x.sec === s && x.idx === i);
}
const W = 120, H = 84;           // diagram size in pixels (drawn 2x on screen)
const PX = 3;                    // pixels per yard
const LOS_Y = 58;                // line of scrimmage, pixels from the top

const root = document.getElementById('playcall')!;
let cursor = 0;
let shownFor = '';               // which screen the cards were built for
let cards: HTMLElement[] = [];
let tab = 0;
let tabPlays: number[] = [];     // the plays on the current tab, as indexes into OFF_PLAYS / DEF_PLAYS
let inShop = false;              // the cursor is up in the shop row
let shopCursor = 0;
/** The section panels, [row][section], to light up the one the cursor's in. */
let shopBoxes: HTMLElement[][] = [];
let shopCards: HTMLElement[] = [];

interface Tab { name: string; plays: number[] }
const byKind = (test: (k: OffPlay['kind']) => boolean) => OFF_PLAYS.map((p, i) => (test(p.kind) ? i : -1)).filter((i) => i >= 0);
/** off2 = the offense on a two-point try: pass or run, no special teams. */
type TabSet = 'off' | 'off2' | 'def';
const TABS: Record<TabSet, Tab[]> = {
  off: [
    { name: 'PASS', plays: byKind((k) => k === 'pass') },
    { name: 'RUN', plays: byKind((k) => k === 'run') },
    { name: 'SPECIAL', plays: byKind((k) => k === 'punt' || k === 'fg') },
  ],
  off2: [
    { name: 'PASS', plays: byKind((k) => k === 'pass') },
    { name: 'RUN', plays: byKind((k) => k === 'run') },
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

function build(set: TabSet, which: number) {
  root.querySelector('.cards')!.innerHTML = '';
  const side = set === 'def' ? 'def' : 'off';
  const plays = side === 'off' ? OFF_PLAYS : DEF_PLAYS;
  const tabs = TABS[set];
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

function buildShop() {
  const items = root.querySelector('.shop .items')!;
  items.innerHTML = '';
  shopCards = [];
  shopBoxes = [];
  SHOP_LAYOUT.forEach((secs) => {
    const line = items.appendChild(document.createElement('div'));
    line.className = 'row';
    shopBoxes.push([]);
    for (const s of secs) {
      const box = line.appendChild(document.createElement('div'));
      box.className = 'section';
      box.dataset.sec = s.name.toLowerCase();
      shopBoxes[shopBoxes.length - 1].push(box);
      box.appendChild(document.createElement('div')).className = 'sname';
      box.lastElementChild!.textContent = s.name;
      const list = box.appendChild(document.createElement('div'));
      list.className = 'list';
      for (const d of s.items) list.appendChild(itemCard(d));
    }
  });
}

function itemCard(d: ItemDef): HTMLElement {
  const card = document.createElement('div');
  card.className = 'item';
  const icon = itemIcon(d.kind);
  const c = icon.cloneNode() as HTMLCanvasElement;
  c.getContext('2d')!.drawImage(icon, 0, 0);
  const name = document.createElement('div');
  name.className = 'name';
  name.textContent = d.name;
  const price = document.createElement('div');
  price.className = 'price';
  price.textContent = `$${d.price}`;
  card.append(c, name, price);
  shopCards.push(card);
  return card;
}

export interface CallPick { play: number | null; buy: ItemKind | null }

/** Update the screen; returns the play to send when one is picked, and anything bought. */
export function updatePlaycall(hud: Hud, keys: MenuKey[], dev: Device): CallPick {
  const out: CallPick = { play: null, buy: null };
  const call = hud.call;
  if (!call) {
    root.style.display = 'none';
    document.body.classList.toggle('calling', false);
    shownFor = '';
    return out;
  }
  root.style.display = 'flex';
  document.body.classList.toggle('calling', true);
  const set: TabSet = call.side === 'off' && call.twoPt ? 'off2' : call.side;
  if (shownFor !== set) {
    build(set, 0);
    if (!shopCards.length) buildShop();
    shownFor = set;
    inShop = false;
  }
  const tabs = TABS[set];
  const canBuy = (k: ItemKind) => hud.cash >= ITEM_BY_KIND[k].price
    && !(hud.item === k && hud.itemUses >= (ITEM_BY_KIND[k].uses ?? 1));
  for (const k of keys) {
    const n = cards.length;
    if (k === 'prevTab' || k === 'nextTab') {
      if (tabs.length > 1 && call.chosen < 0) build(set, (tab + (k === 'nextTab' ? 1 : tabs.length - 1)) % tabs.length);
    } else if (k === 'shop') {
      inShop = !inShop || call.chosen >= 0;
    } else if (inShop) {
      // the shop stays open after you've called your play, while you wait for the other side
      // rows of sections: left/right run along the row (across sections), up/down keep your section and place
      const at = SHOP[shopCursor], line = shopRow(at.row), col = line.indexOf(shopCursor);
      if (k === 'left') shopCursor = line[(col + line.length - 1) % line.length];
      else if (k === 'right') shopCursor = line[(col + 1) % line.length];
      else if (k === 'up' && at.row > 0) shopCursor = shopAt(at.row - 1, at.sec, at.idx);
      else if (k === 'down' && at.row < SHOP_LAYOUT.length - 1) shopCursor = shopAt(at.row + 1, at.sec, at.idx);
      else if (k === 'down' && call.chosen < 0) inShop = false;
      else if (k === 'ok' && canBuy(at.def.kind)) out.buy = at.def.kind;
    } else if (call.chosen < 0) {
      if (k === 'left') cursor = (cursor + n - 1) % n;
      else if (k === 'right') cursor = (cursor + 1) % n;
      else if (k === 'up') {
        if (cursor < COLS) {
          // into the bottom row of the shop, about above where you were
          inShop = true;
          const line = shopRow(SHOP_LAYOUT.length - 1);
          shopCursor = line[Math.round((cursor / Math.max(1, COLS - 1)) * (line.length - 1))];
        } else cursor -= COLS;
      }
      else if (k === 'down') cursor = (cursor + COLS) % n;
      else if (k === 'ok') out.play = tabPlays[cursor];
      else if (typeof k === 'number' && k < n) { cursor = k; out.play = tabPlays[k]; }
    }
  }
  if (call.chosen >= 0 && !inShop && out.play === null) inShop = true; // play's in: the cursor goes up to the shop
  cards.forEach((c, i) => {
    c.classList.toggle('sel', !inShop && i === cursor);
    c.classList.toggle('chosen', tabPlays[i] === call.chosen);
  });
  shopCards.forEach((c, i) => {
    const k = SHOP[i].def.kind;
    c.classList.toggle('sel', inShop && i === shopCursor);
    c.classList.toggle('held', hud.item === k);
    c.classList.toggle('cant', !canBuy(k) && hud.item !== k);
    (c.querySelector('.price') as HTMLElement).textContent = hud.item === k ? (ITEM_BY_KIND[k].uses ? `HELD ${hud.itemUses}` : 'HELD') : `$${ITEM_BY_KIND[k].price}`;
  });
  const at = SHOP[shopCursor];
  shopBoxes.forEach((line, r) => line.forEach((b, s) => b.classList.toggle('on', inShop && r === at.row && s === at.sec)));
  root.classList.toggle('shopping', inShop);
  root.querySelector('.shop .cash')!.textContent = `$${hud.cash}`;
  const d = SHOP[shopCursor].def;
  root.querySelector('.shop .blurb')!.textContent = inShop
    ? `${d.name}  ·  ${d.blurb}${hud.cash < d.price && hud.item !== d.kind ? '  ·  NOT ENOUGH CASH' : ''}`
    : hud.item ? `HOLDING ${ITEM_BY_KIND[hud.item].name}${ITEM_BY_KIND[hud.item].uses ? ` (${hud.itemUses} LEFT)` : ''}  ·  BUYING REPLACES IT` : 'BUY AN ITEM, USE IT IN ANY PLAY';
  // the scoreboard sits under the shop, so the header carries the game situation
  root.querySelector('.title')!.textContent = `${call.side === 'off' ? 'OFFENSE' : 'DEFENSE'} · ${hud.situation} · BALL ON ${hud.ballOn}`;
  root.querySelector('.score')!.textContent = `${TEAMS[0].name} ${hud.score[0]}  ${TEAMS[1].name} ${hud.score[1]}  ${hud.quarter} ${hud.clock}`;
  root.querySelector('.clock')!.textContent = PLAYCALL_CLOCK ? String(call.timeLeft) : '';
  const pad = dev === 'pad';
  root.querySelector('.help')!.textContent = inShop
    ? (pad ? 'STICK PICK  ·  A BUY  ·  ' : 'ARROWS / WASD PICK  ·  ENTER BUY  ·  ')
      + (call.chosen >= 0 ? 'WAITING FOR THE OTHER TEAM…' : pad ? 'DOWN OR Y FOR PLAYS' : 'DOWN OR TAB FOR PLAYS')
    : (pad ? 'STICK / D-PAD PICK  ·  A CHOOSE  ·  Y SHOP' : 'ARROWS / WASD PICK  ·  ENTER CHOOSE  ·  1-' + cards.length + '  ·  TAB SHOP')
      + (tabs.length > 1 ? (pad ? '  ·  LB / RB TAB' : '  ·  Q / E TAB') : '');
  return out;
}

// ---- after a touchdown: EXTRA POINT or GO FOR TWO

const tryRoot = document.getElementById('trypick')!;
const TRY_OPTIONS = ['EXTRA POINT', 'GO FOR TWO'];
let tryCursor = 0;
let tryShown = false;

/** The two-choice menu after a touchdown. Returns 0 (extra point) or 1 (go for two) once picked. */
export function updateTryPick(hud: Hud, keys: MenuKey[]): number | null {
  const t = hud.tryPick;
  if (!t) {
    tryRoot.style.display = 'none';
    tryShown = false;
    return null;
  }
  if (!tryShown) {
    tryShown = true;
    tryCursor = 0;
    tryRoot.querySelector('.opts')!.innerHTML = TRY_OPTIONS.map((o) => `<div class="opt">${o}</div>`).join('');
  }
  tryRoot.style.display = 'flex';
  let out: number | null = null;
  if (t.mine) {
    for (const k of keys) {
      if (k === 'up' || k === 'left' || k === 'down' || k === 'right') tryCursor = 1 - tryCursor;
      else if (k === 'ok') out = tryCursor;
      else if (k === 0 || k === 1) { tryCursor = k; out = k; }
    }
  }
  tryRoot.querySelectorAll('.opt').forEach((el, i) => {
    el.classList.toggle('sel', t.mine && i === tryCursor);
    el.classList.toggle('chosen', out === i);
  });
  tryRoot.querySelector('.title')!.textContent = 'TOUCHDOWN!';
  // no button help here: only the side waiting on the pick gets a line
  tryRoot.querySelector('.help')!.textContent = t.mine ? '' : 'THE OTHER TEAM IS DECIDING…';
  return out;
}
