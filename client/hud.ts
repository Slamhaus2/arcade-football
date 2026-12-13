// The on-screen panels. Kept to the corners and the top edge so they never sit
// over the play; the only centred text is the between-quarters / final banner.

import type { SnapMsg } from '../shared/types';
import type { Device } from './input';
import { TEAMS } from './teams';

const el = (id: string) => document.getElementById(id)!;

let lastKey = '';

export function renderHud(s: SnapMsg, dev: Device) {
  const h = s.hud;
  const pad = dev === 'pad';
  const showTurbo = s.ctlActive && (h.prompt === 'run' || h.prompt === 'endzone' || h.prompt === 'throw' || h.prompt === 'defense' || h.prompt === 'hawk');
  el('turbofill').style.width = `${Math.round(h.turbo * 100)}%`;
  el('turbo').classList.toggle('winded', h.winded);
  el('turbolabel').textContent = h.winded ? 'WINDED' : 'TURBO';
  el('turbo').style.display = showTurbo ? 'flex' : 'none';
  const key = [TEAMS[0].name, TEAMS[1].name, h.score, h.quarter, h.clock, h.offense, h.situation, h.ballOn, h.myPlay, h.msg, h.banner,
    h.prompt, s.phase, dev, s.ctlActive, h.playClock].join('|');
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
      prompt = `${b(pad ? 'Y' : 'K')} PLAY THE BALL (TIME IT!)${sep}${b(pad ? 'A' : 'SPACE')} DIVE${sep}${b(pad ? 'B' : 'TAB')} SWITCH`;
      break;
    case 'defense':
      prompt = s.ctlActive
        ? `${b(turbo)} TURBO${sep}${b(pad ? 'A' : 'SPACE')} DIVE TACKLE${sep}${b(pad ? 'B' : 'TAB')} SWITCH`
        : `${b(move)} TAKE OVER${sep}${b(pad ? 'A' : 'SPACE')} DIVE TACKLE${sep}${b(pad ? 'B' : 'TAB')} SWITCH`;
      break;
    case 'final': prompt = `${b(pad ? 'A' : 'SPACE')} PLAY AGAIN`; break;
  }
  // the play clock, once it's getting short
  if (h.playClock !== null && h.playClock <= 10) {
    prompt = `<span class="${h.playClock <= 5 ? 'late' : ''}">PLAY CLOCK ${h.playClock}</span>${sep}${prompt}`;
  }
  el('prompt').innerHTML = prompt;
}
