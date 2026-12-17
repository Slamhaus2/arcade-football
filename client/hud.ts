// The on-screen panels. Kept to the corners and the top edge so they never sit
// over the play; the only centred text is the between-quarters / final banner.

import type { SnapMsg } from '../shared/types';
import { ITEM_BY_KIND, isMount, type ItemKind } from '../shared/items';
import type { Device } from './input';
import { itemIcon } from './itemicons';
import { TEAMS } from './teams';

const el = (id: string) => document.getElementById(id)!;
const ITEM_PROMPTS = ['throw', 'run', 'endzone', 'hawk', 'defense'];

let lastKey = '';
let walletKey = '';
let earnShown = -1;

/** Money and the item slot, bottom right; and what the last play paid, floating up beside it. */
function renderWallet(s: SnapMsg, dev: Device) {
  const h = s.hud;
  const live = ITEM_PROMPTS.includes(h.prompt);
  const key = [h.cash, h.item, h.itemUses, live, dev].join('|');
  if (key !== walletKey) {
    walletKey = key;
    const w = el('wallet');
    w.querySelector('.cash')!.textContent = `$${h.cash}`;
    const item = w.querySelector('.item') as HTMLElement;
    item.innerHTML = '';
    if (h.item) {
      const d = ITEM_BY_KIND[h.item];
      const c = itemIcon(h.item).cloneNode() as HTMLCanvasElement;
      c.getContext('2d')!.drawImage(itemIcon(h.item), 0, 0);
      const label = document.createElement('span');
      label.innerHTML = `${d.name.replace(' X3', '')}${d.uses ? ` ×${h.itemUses}` : ''} ${d.passive ? '<i>ON</i>' : `<b>${dev === 'pad' ? 'LB' : 'I'}</b>`}`;
      item.append(c, label);
    }
    w.classList.toggle('ready', live && !!h.item);
  }
  const e = h.earn;
  if (e && e.id !== earnShown) {
    earnShown = e.id;
    const mine = e.amt[h.you];
    const box = el('earn');
    box.classList.toggle('go', false);
    if (mine > 0) {
      box.innerHTML = `+$${mine}<div class="why">${e.why[h.you].join(' · ')}</div>`;
      void box.offsetWidth; // restart the animation
      box.classList.toggle('go', true);
    }
  }
}

/** The item button in the prompt line, worded for what you hold. */
function itemHint(item: ItemKind | null, dev: Device): string {
  if (!item || ITEM_BY_KIND[item].passive) return ''; // armour and gloves just work
  const VERBS: Partial<Record<ItemKind, string>> = {
    gun: 'SHOOT', lasso: 'LASSO', smoke: 'SMOKE', mines: 'DROP MINE', grease: 'GREASE', decoys: 'DECOYS', guard: 'BODYGUARD',
  };
  const verb = VERBS[item] ?? (isMount(item) ? `RIDE ${ITEM_BY_KIND[item].name}` : 'ITEM');
  return ` &nbsp;·&nbsp; <b>${dev === 'pad' ? 'LB' : 'I'}</b> ${verb}`;
}

export function renderHud(s: SnapMsg, dev: Device) {
  const h = s.hud;
  const pad = dev === 'pad';
  renderWallet(s, dev);
  const showTurbo = s.ctlActive && (h.prompt === 'run' || h.prompt === 'endzone' || h.prompt === 'throw' || h.prompt === 'defense' || h.prompt === 'hawk');
  el('turbofill').style.width = `${Math.round(h.turbo * 100)}%`;
  el('turbo').classList.toggle('winded', h.winded);
  el('turbolabel').textContent = h.winded ? 'WINDED' : 'TURBO';
  el('turbo').style.display = showTurbo ? 'flex' : 'none';
  const key = [TEAMS[0].name, TEAMS[1].name, h.score, h.quarter, h.clock, h.offense, h.situation, h.ballOn, h.myPlay, h.msg, h.banner,
    h.prompt, s.phase, dev, s.ctlActive, h.playClock, h.item].join('|');
  if (key === lastKey) return;
  lastKey = key;

  // scoreboard: possession arrow, scores, quarter and clock
  const team = (t: 0 | 1) => `<span class="team t${t}">${h.offense === t ? '▶' : '&nbsp;'}${TEAMS[t].name} <b>${h.score[t]}</b></span>`;
  el('score').innerHTML = `${team(0)}${team(1)}<span class="clock">${h.quarter} ${h.clock}</span>`;
  el('down').textContent = h.situation;
  el('ballon').textContent = h.ballOn;

  el('mycall').innerHTML = h.myPlay
    ? `<span class="side">${h.you === h.offense ? 'OFFENSE' : 'DEFENSE'}</span> ${h.myPlay}`
    : '';
  el('mycall').style.display = h.myPlay ? 'block' : 'none';

  el('msg').textContent = h.msg;
  el('banner').textContent = h.banner;
  el('banner').style.display = h.banner ? 'flex' : 'none';

  const b = (x: string) => `<b>${x}</b>`;
  const move = pad ? 'L-STICK' : 'WASD';
  const turbo = pad ? 'RT' : 'SHIFT';
  const sep = ' &nbsp;·&nbsp; ';
  let prompt = '';
  switch (h.prompt) {
    case 'snap': prompt = `${b(pad ? 'A' : 'SPACE')} SNAP`; break;
    case 'cpu-snap': prompt = `${b(pad ? 'B' : 'TAB')} SWITCH PLAYER${sep}AFTER THE SNAP, ${b(move)} TAKES OVER`; break;
    case 'throw': prompt = `${b(move)} MOVE${sep}${b(pad ? 'A B X' : 'J K L')} THROW TO RECEIVER: TAP TO LOB, HOLD FOR A BULLET`; break;
    case 'kick':
      prompt = h.kick && (h.kick.kind === 'kickoff' || h.kick.kind === 'punt')
        ? `${b(pad ? 'L-STICK' : 'A / D')} AIM${sep}${b(pad ? 'A' : 'SPACE')} START, SET POWER, SET ACCURACY`
        : `${b(pad ? 'A' : 'SPACE')} START, SET POWER, SET ACCURACY`;
      break;
    case 'endzone': prompt = `RUN IT OUT${sep}${b(pad ? 'A' : 'L')} TAKE A KNEE (TOUCHBACK)${sep}${b(turbo)} TURBO`; break;
    case 'run': prompt = `${b(turbo)} TURBO${sep}${b(pad ? 'X' : 'J')} JUKE${sep}${b(pad ? 'B' : 'K')} SPIN${sep}${b(pad ? 'A' : 'L')} DIVE`; break;
    case 'hawk':
      prompt = `${b(pad ? 'Y' : 'K')} PLAY THE BALL (TIME IT!)${sep}${b(pad ? 'X' : 'SPACE')} DIVE${sep}${b(pad ? 'B' : 'TAB')} SWITCH`;
      break;
    case 'defense':
      prompt = s.ctlActive
        ? `${b(turbo)} TURBO${sep}${b(pad ? 'X' : 'SPACE')} DIVE TACKLE${sep}${b(pad ? 'B' : 'TAB')} SWITCH`
        : `${b(move)} TAKE OVER${sep}${b(pad ? 'X' : 'SPACE')} DIVE TACKLE${sep}${b(pad ? 'B' : 'TAB')} SWITCH`;
      break;
    case 'final': prompt = `${b(pad ? 'A' : 'SPACE')} PLAY AGAIN`; break;
  }
  if (ITEM_PROMPTS.includes(h.prompt)) prompt += itemHint(h.item, dev);
  // the play clock, once it's getting short
  if (h.playClock !== null && h.playClock <= 10) {
    prompt = `<span class="${h.playClock <= 5 ? 'late' : ''}">PLAY CLOCK ${h.playClock}</span>${sep}${prompt}`;
  }
  el('prompt').innerHTML = prompt;
}
