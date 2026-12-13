// The title menu, the online lobby and the "leave this game?" screen.
// Mouse, keyboard (arrows + Enter) or gamepad (stick / D-pad + A, B to back out).

import { cleanTeamName } from '../shared/constants';
import type { LobbyMsg } from '../shared/types';
import { isMuted, poke, sfx, toggleMute } from './sound';

export type MenuAct = 'cpu' | 'versus' | 'join' | 'rejoin' | 'copy' | 'side0' | 'side1' | 'ready' | 'leave' | 'stay' | 'name';
type Screen = 'home' | 'lobby' | 'quit';

const menu = document.getElementById('menu')!;
const screens: Record<Screen, HTMLElement> = {
  home: document.getElementById('home')!,
  lobby: document.getElementById('lobby')!,
  quit: document.getElementById('quit')!,
};
const codeInput = document.getElementById('code') as HTMLInputElement;
const nameInput = document.getElementById('teamname') as HTMLInputElement;
const NAME_KEY = 'arcade-football-team-name';

/** The team name this browser last used online ('' = none). */
export function savedTeamName(): string {
  try { return cleanTeamName(localStorage.getItem(NAME_KEY)).trim(); } catch { return ''; }
}
nameInput.value = savedTeamName();
let namedFor = ''; // the room whose lobby last got the name box focused
const soundBtn = document.getElementById('soundbtn')!;
const soundLabel = () => { soundBtn.textContent = `SOUND: ${isMuted() ? 'OFF' : 'ON'}`; };
soundLabel();
let current: Screen | null = null;
let handler: (act: MenuAct, code?: string) => void = () => {};
let focus = 0;

export function onMenu(fn: (act: MenuAct, code?: string) => void) {
  handler = fn;
}

export function menuOpen(): boolean {
  return current !== null;
}

export function showMenu(screen: Screen | null) {
  current = screen;
  menu.style.display = screen ? 'flex' : 'none';
  for (const [name, el] of Object.entries(screens)) el.style.display = name === screen ? 'flex' : 'none';
  (menu.querySelector('.logo') as HTMLElement).style.display = screen === 'quit' ? 'none' : 'flex';
  focus = 0;
  highlight();
}

export function setError(text: string) {
  screens.home.querySelector('.err')!.textContent = text;
}

export function setRejoin(code: string | null) {
  const b = document.getElementById('rejoin')!;
  b.textContent = code ? `REJOIN GAME ${code}` : '';
  b.style.display = code ? 'block' : 'none';
}

export function renderLobby(l: LobbyMsg) {
  document.getElementById('lobbycode')!.textContent = l.code;
  document.getElementById('lobbylink')!.textContent = joinLink(l.code);
  l.seats.forEach((s, t) => {
    const el = screens.lobby.querySelector(`.side.t${t}`) as HTMLButtonElement;
    el.classList.toggle('mine', s.you);
    el.querySelector('.who')!.textContent = s.you ? (s.ready ? 'YOU · READY' : 'YOU')
      : s.state === 'open' ? 'OPEN · CLICK TO SWITCH' : s.state === 'away' ? 'FRIEND · RECONNECTING'
      : s.ready ? 'FRIEND · READY' : 'FRIEND';
    el.disabled = s.state !== 'open';
    el.querySelector('.name')!.textContent = l.names[t];
  });
  // a new lobby: put the cursor straight in the name box
  if (!l.started && l.code !== namedFor) {
    namedFor = l.code;
    setTimeout(() => { if (current === 'lobby') nameInput.focus(); }, 50);
  }
  const me = l.you !== null ? l.seats[l.you] : null;
  document.getElementById('readybtn')!.textContent = me?.ready ? 'NOT READY' : 'READY';
  const other = l.you !== null ? l.seats[l.you === 0 ? 1 : 0] : null;
  screens.lobby.querySelector('.status')!.textContent = !other || other.state === 'open'
    ? 'SEND YOUR FRIEND THE LINK OR THE CODE'
    : me?.ready && other.ready ? 'STARTING…' : 'THE GAME STARTS WHEN YOU\'RE BOTH READY';
  highlight();
}

export function joinLink(code: string) {
  return `${location.origin}${location.pathname}?room=${code}`;
}

// ---------------------------------------------------------------- input

function buttons(): HTMLButtonElement[] {
  if (!current) return [];
  return [...screens[current].querySelectorAll<HTMLButtonElement>('.btn')]
    .filter((b) => !b.disabled && b.style.display !== 'none' && b.offsetParent !== null);
}

function highlight() {
  const list = buttons();
  if (list.length) focus = Math.max(0, Math.min(focus, list.length - 1));
  const typing = document.activeElement === codeInput || document.activeElement === nameInput;
  list.forEach((b, i) => b.classList.toggle('focus', i === focus && !typing));
}

function fire(act: MenuAct) {
  handler(act, codeInput.value.toUpperCase().trim());
}

menu.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest('.btn') as HTMLButtonElement | null;
  if (!b || b.disabled) return;
  sfx.blip(true);
  if (b.dataset.act === 'sound') {
    toggleMute();
    soundLabel();
    return;
  }
  fire(b.dataset.act as MenuAct);
});
codeInput.addEventListener('input', () => { codeInput.value = codeInput.value.toUpperCase().replace(/[^A-Z]/g, ''); });
nameInput.addEventListener('input', () => {
  nameInput.value = cleanTeamName(nameInput.value);
  const name = nameInput.value.trim();
  try { localStorage.setItem(NAME_KEY, name); } catch { /* private mode */ }
  handler('name', name);
});
nameInput.addEventListener('focus', highlight);
nameInput.addEventListener('blur', highlight);

window.addEventListener('keydown', (e) => {
  if (!current) return;
  e.stopImmediatePropagation(); // the menu has the keyboard: the game mustn't see this key too
  if (document.activeElement === codeInput) {
    if (e.key === 'Enter') fire('join');
    if (e.key === 'Escape' || e.key === 'ArrowDown' || e.key === 'ArrowUp') codeInput.blur();
    return;
  }
  if (document.activeElement === nameInput) {
    if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'ArrowDown' || e.key === 'ArrowUp') nameInput.blur();
    return;
  }
  const list = buttons();
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') { focus = (focus + 1) % list.length; e.preventDefault(); sfx.blip(); }
  else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') { focus = (focus + list.length - 1) % list.length; e.preventDefault(); sfx.blip(); }
  else if (e.key === 'Enter' || e.key === ' ') { list[focus]?.click(); e.preventDefault(); }
  else if (e.key === 'Escape' && current === 'quit') fire('stay');
  else if (/^[a-zA-Z]$/.test(e.key) && current === 'home') { codeInput.focus(); return; }
  highlight();
});

// gamepad: stick or D-pad moves, A presses, B or Start backs out of the leave screen
let prev: boolean[] = [];
let armed = true;
function pollPad() {
  requestAnimationFrame(pollPad);
  const pad = [...(navigator.getGamepads?.() ?? [])].find((p) => p && p.mapping === 'standard');
  if (!pad || !current) { prev = pad ? pad.buttons.map((b) => b.pressed) : []; return; }
  const btn = pad.buttons.map((b) => b.pressed);
  const before = prev; // (compare against last frame's buttons, not the ones we're about to store)
  const hit = (i: number) => btn[i] && !before[i];
  prev = btn;
  const y = pad.axes[1] ?? 0, x = pad.axes[0] ?? 0;
  let step = 0;
  if (hit(12) || hit(14)) step = -1;
  if (hit(13) || hit(15)) step = 1;
  const mag = Math.max(Math.abs(x), Math.abs(y));
  if (mag > 0.6 && armed) { step = (Math.abs(y) > Math.abs(x) ? y : x) > 0 ? 1 : -1; armed = false; }
  if (mag < 0.3) armed = true;
  const list = buttons();
  if (btn.some(Boolean)) poke();
  if (step && list.length) { focus = (focus + step + list.length) % list.length; highlight(); sfx.blip(); }
  if (hit(0)) list[focus]?.click();
  if ((hit(1) || hit(9)) && current === 'quit') fire('stay'); // B or Start: back to the game
}
requestAnimationFrame(pollPad);
