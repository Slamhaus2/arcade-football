// Browser entry: connects to the server, draws what it reports, sends input.

import * as THREE from 'three';
import { ANIMS, type Anim, type ClientMsg, type InitMsg, type LobbyMsg, type ServerMsg, type SnapMsg } from '../shared/types';
import { END_Z, TICK_HZ } from '../shared/constants';
import { buildLines, buildStadium } from './field';
import { device, pollInput, setPrompt, takeKickTaps, takeMenuKeys, takeStart, type FrameInput } from './input';
import { TEAM_NAMES } from '../shared/constants';
import { setTeamNames, TEAMS } from './teams';
import { joinLink, onMenu, renderLobby, savedTeamName, setError, setRejoin, showMenu, type MenuAct } from './lobby';
import { nextInput, predict } from './predict';
import { meterAim, updateKickMeter } from './kickmeter';
import { updatePlaycall, updateTryPick } from './playcall';
import { loadPlayerModel, PlayerView } from './players';
import { crowdExcitement, sfx, updateCrowd } from './sound';
import { lambert, pixelTexture, RENDER_HEIGHT, setSnapGrid } from './ps1';
import { renderHud } from './hud';
import { buildEffects } from './effects';
import { buildItemFx } from './itemfx';
import { buildExtras } from './extras';
import { XRAY_LAYER } from './players';
import { smokeRadius } from '../shared/items';

const INTERP_DELAY = 100; // ms we draw everyone else behind the server, so motion stays smooth through network jitter
const TICK_MS = 1000 / TICK_HZ;

// ---------------------------------------------------------------- renderer
const canvas = document.getElementById('view') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
renderer.setPixelRatio(1);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 16 / 9, 1, 400);
camera.position.set(0, 14, -45);

function resize() {
  const aspect = window.innerWidth / window.innerHeight;
  const h = RENDER_HEIGHT, w = Math.round(h * aspect);
  renderer.setSize(w, h, false);
  setSnapGrid(w, h);
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const stadium = buildStadium(scene);
const lines = buildLines(scene);
const effects = buildEffects(scene, lines.first);
const itemfx = buildItemFx(scene, effects.shake);
const STRIDE = 6; // numbers per player in a snapshot
// your own players inside your own smoke: drawn again over everything, as a see-through silhouette
const xrayMats = [0, 1].map(() => new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthTest: false, depthWrite: false }));

// ball: a low-poly brown ellipsoid
const ball = new THREE.Mesh(new THREE.SphereGeometry(0.16, 6, 4), lambert(0x7a3f1d));
ball.scale.set(1, 1, 1.7);
scene.add(ball);

// ring under the player you control
const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe03b, transparent: true, opacity: 0.9, depthWrite: false });
const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.8, 12), ringMat);
ring.rotation.x = -Math.PI / 2;
ring.visible = false;
scene.add(ring);

// ball-carrier marker: a little spinning arrowhead over his head, in his team's colour, with a black
// outline, drawn over everything so he can't get lost in a pile
const carrierMark = (() => {
  const g = new THREE.Group();
  const geo = new THREE.ConeGeometry(0.28, 0.5, 4);
  geo.rotateX(Math.PI); // point down
  const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ depthTest: false, depthWrite: false }));
  const edge = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.BackSide, depthTest: false, depthWrite: false }));
  edge.scale.setScalar(1.3);
  edge.renderOrder = 998;
  fill.renderOrder = 999;
  g.add(edge, fill);
  g.visible = false;
  scene.add(g);
  return { g, fill: fill.material as THREE.MeshBasicMaterial };
})();
const MARK_COLORS = [TEAMS[0].jersey, TEAMS[1].helmet]; // the away jersey is white: use the helmet blue

// kickoff / punt aim: a flat arrow on the turf pointing where the ball will go
const aimArrow = (() => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.25, 0); shape.lineTo(0.25, 0); shape.lineTo(0.25, 9); shape.lineTo(1.1, 9);
  shape.lineTo(0, 11.5); shape.lineTo(-1.1, 9); shape.lineTo(-0.25, 9); shape.closePath();
  const m = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ color: 0x7fe0ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
  );
  m.rotation.order = 'YXZ';
  m.visible = false;
  scene.add(m);
  return m;
})();

// throw-button icons over receivers
const ICON_LABELS = { kb: ['J', 'K', 'L'], pad: ['A', 'B', 'X'] };
const ICON_COLORS = { kb: ['#e8c547', '#e8c547', '#e8c547'], pad: ['#3cb043', '#d4302b', '#2a6fdb'] };
const iconTextures = new Map<string, THREE.Texture>();
function iconTexture(label: string, color: string) {
  const key = label + color;
  if (!iconTextures.has(key)) {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.beginPath(); ctx.arc(8, 8, 7.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(8, 8, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 8, 9);
    iconTextures.set(key, pixelTexture(c));
  }
  return iconTextures.get(key)!;
}
const icons = [0, 1, 2].map(() => {
  // fixed size on screen, however far away the receiver is
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ depthTest: false, sizeAttenuation: false }));
  s.scale.set(0.055, 0.055, 1);
  s.visible = false;
  scene.add(s);
  return s;
});

// ---------------------------------------------------------------- network
let views: PlayerView[] = [];
let extras: ReturnType<typeof buildExtras> | null = null;
const snaps: SnapMsg[] = [];   // newest last
let tickOffset: number | null = null; // performance.now() at server tick 0, as best we can tell
let ws: WebSocket | null = null;
let want: ClientMsg | null = null;    // what to (re)send whenever we connect: create or join
let lobby: LobbyMsg | null = null;
let inGame = false;

const modelPromise = loadPlayerModel();
const SESSION_KEY = 'arcade-football-seat';
const loading = document.getElementById('loading')!;

interface Session { code: string; token: string }
function loadSession(): Session | null {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null'); } catch { return null; }
}
function saveSession(s: Session | null) {
  if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
  else localStorage.removeItem(SESSION_KEY);
}

function send(msg: ClientMsg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

/** Ask for a room; it's re-sent automatically if the connection drops and comes back. */
function request(msg: ClientMsg) {
  want = msg;
  send(msg);
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onopen = () => {
    if (want) send(want);
    if (inGame) loading.style.display = 'none';
  };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data) as ServerMsg);
  ws.onclose = () => {
    ws = null;
    if (inGame || lobby) {
      loading.textContent = 'CONNECTION LOST  ·  RECONNECTING…';
      loading.style.display = 'flex';
    }
    setTimeout(connect, 1000);
  };
}

async function onMessage(msg: ServerMsg) {
  switch (msg.t) {
    case 'lobby': {
      // online: put this browser's team name on our side once, when we sit down
      if (msg.mode === 'versus' && !msg.started && !nameSent && msg.you !== null) {
        nameSent = true;
        const name = savedTeamName();
        if (name) send({ t: 'name', name });
      }
      lobby = msg;
      saveSession({ code: msg.code, token: msg.token });
      want = { t: 'join', code: msg.code, token: msg.token };
      history.replaceState(null, '', `?room=${msg.code}`); // a refresh puts you back in your seat
      loading.style.display = 'none';
      document.getElementById('roomtag')!.textContent = msg.mode === 'versus' ? `ONLINE  ·  GAME ${msg.code}` : '';
      if (!msg.started) { showMenu('lobby'); renderLobby(msg); }
      break;
    }
    case 'init':
      await onInit(msg);
      break;
    case 's':
      onSnap(msg);
      break;
    case 'notice':
      document.getElementById('notice')!.textContent = msg.text;
      break;
    case 'error':
      want = null;
      if (!msg.text.includes('ANOTHER TAB')) saveSession(null);
      backToTitle();
      setError(msg.text);
      break;
  }
}

/** Show these team names everywhere: HUD, end zones, wall pads, scoreboards. */
function applyNames(names: readonly [string, string]) {
  if (setTeamNames(names)) stadium.setNames();
}

async function onInit(msg: InitMsg) {
  const gltf = await modelPromise;
  clearGame();
  extras ??= buildExtras(scene, gltf);
  applyNames(msg.names);
  views = msg.roster.map((r) => {
    const v = new PlayerView(gltf, r.team, r.id, r.num);
    scene.add(v.root);
    return v;
  });
  inGame = true;
  document.body.classList.add('ingame');
  loading.style.display = 'none';
  showMenu(null);
}

function clearGame() {
  effects.reset();
  itemfx.reset();
  extras?.reset();
  for (const v of views) scene.remove(v.root);
  views = [];
  snaps.length = 0;
  tickOffset = null;
  inGame = false;
  document.body.classList.remove('ingame');
}

let nameSent = false; // this lobby has had our saved team name

function backToTitle() {
  clearGame();
  lobby = null;
  nameSent = false;
  applyNames(TEAM_NAMES);
  stadium.setBoard(null);
  history.replaceState(null, '', location.pathname);
  document.getElementById('notice')!.textContent = '';
  document.getElementById('roomtag')!.textContent = '';
  updatePlaycall({ call: null } as SnapMsg['hud'], [], device()); // hide the play-calling screen
  updateTryPick({ tryPick: null } as SnapMsg['hud'], []);
  loading.style.display = 'none';
  const s = loadSession();
  setRejoin(s?.code ?? null);
  setError('');
  showMenu('home');
}

/** Snapshots are timed by their server tick, not by when they happened to arrive, so jitter doesn't show. */
function onSnap(msg: SnapMsg) {
  const now = performance.now();
  const last = snaps[snaps.length - 1];
  if (last && msg.tick <= last.tick) return; // late or repeated
  const sample = now - msg.tick * TICK_MS;
  // the least-delayed packet tells us the clock; let it creep up slowly in case clocks drift,
  // and start over after a pause (the server stops ticking while a player reconnects)
  if (tickOffset === null || sample < tickOffset || sample > tickOffset + 300) tickOffset = sample;
  else tickOffset += 0.05;
  snaps.push(msg);
  if (snaps.length > 60) snaps.shift();
}

onMenu((act: MenuAct, code?: string) => {
  switch (act) {
    case 'cpu': request({ t: 'create', mode: 'cpu' }); break;
    case 'versus': request({ t: 'create', mode: 'versus' }); break;
    case 'join': {
      if (!code || code.length !== 4) { setError('ENTER THE 4-LETTER CODE'); return; }
      const s = loadSession();
      request({ t: 'join', code, token: s?.code === code ? s.token : undefined });
      break;
    }
    case 'rejoin': {
      const s = loadSession();
      if (s) request({ t: 'join', code: s.code, token: s.token });
      break;
    }
    case 'copy':
      if (lobby) navigator.clipboard?.writeText(joinLink(lobby.code)).catch(() => {});
      break;
    case 'side0': send({ t: 'side', team: 0 }); break;
    case 'side1': send({ t: 'side', team: 1 }); break;
    case 'ready':
      if (lobby && lobby.you !== null) send({ t: 'ready', ready: !lobby.seats[lobby.you].ready });
      break;
    case 'leave':
      send({ t: 'leave' });
      want = null;
      saveSession(null);
      backToTitle();
      break;
    case 'name':
      send({ t: 'name', name: code ?? '' });
      break;
    case 'stay':
      showMenu(null);
      send({ t: 'pause', on: false });
      break;
  }
});

// ---------------------------------------------------------------- per frame
const focus = new THREE.Vector3(0, 0, -25);
const camLook = new THREE.Vector3(0, 0, -17), camLookWant = new THREE.Vector3();
const camPos = new THREE.Vector3(0, 10, -40);
let camAng = 0; // 0 = looking up +z, π = looking down -z; eased so a flip swings round
const prevBall = new THREE.Vector3();
let last = performance.now();
let sendAcc = 0;
let stick: FrameInput = { x: 0, y: 0, turbo: false, press: [] };

// your own player: drawn from prediction, with any correction from the server eased in
const corr = new THREE.Vector2();
const lastShown = new THREE.Vector2();
let lastCtl = -1;
let lastSnap: SnapMsg | null = null;
let wasPredicting = false;

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** The two snapshots either side of `renderAt`, and how far between them we are. */
function bracket(renderAt: number) {
  const time = (s: SnapMsg) => tickOffset! + s.tick * TICK_MS;
  for (let i = snaps.length - 1; i > 0; i--) {
    const a = snaps[i - 1], b = snaps[i];
    if (time(a) <= renderAt) {
      const t = THREE.MathUtils.clamp((renderAt - time(a)) / (time(b) - time(a)), 0, 1);
      return { a, b, t };
    }
  }
  return { a: snaps[0], b: snaps[0], t: 0 };
}

// ---------------------------------------------------------------- sound cues
// Sounds fire as the display reaches each snapshot (not when it arrives), so they
// line up with what's on screen.

const A = (n: string) => ANIMS.indexOf(n as Anim);
const CUE: [number, () => void][] = [
  [A('Down'), () => sfx.hit()],
  [A('Tackle'), () => sfx.hit()],
  [A('Knockdown'), () => { sfx.hit(true); sfx.cheer(0.55); }],
  [A('Kick'), () => sfx.kick()],
  [A('Throw'), () => sfx.throw()],
  [A('Catch'), () => sfx.catch()],
  [A('Juke'), () => sfx.cut()],
  [A('Spin'), () => sfx.cut()],
];
let heard: SnapMsg | null = null;
let clackT = 0;

function hear(upTo: SnapMsg) {
  if (heard && upTo.tick < heard.tick) heard = null; // a new game
  for (const s of snaps) {
    if (s.tick > upTo.tick) break;
    if (heard && s.tick <= heard.tick) continue;
    if (heard) cues(heard, s);
    heard = s;
  }
}

function cues(prev: SnapMsg, s: SnapMsg) {
  if (prev.phase === 'presnap' && s.phase === 'live') sfx.hike();
  if (prev.phase === 'live' && s.phase === 'whistle') sfx.whistle();
  const n = Math.min(prev.p.length, s.p.length);
  let blocks = 0;
  if (prev.phase === 'presnap' && s.phase === 'live') itemfx.clearGibs();
  for (let i = 3; i < n; i += STRIDE) {
    const was = prev.p[i], is = s.p[i];
    if (was === is) continue;
    if (is === A('Block')) blocks++;
    for (const [anim, play] of CUE) if (is === anim) play();
  }
  const now = performance.now();
  if (blocks && now > clackT) {
    sfx.clack();
    clackT = now + 140;
  }
  const m = s.hud.msg;
  if (m && m !== prev.hud.msg) {
    if (m.includes('TOUCHDOWN')) { sfx.horn(); sfx.cheer(1); }
    else if (m.includes('SAFETY') || m.includes('INTERCEPTED')) sfx.cheer(0.9);
    else if (m.includes('FIELD GOAL IS GOOD')) sfx.cheer(0.85);
    else if (m.includes('EXTRA POINT IS GOOD')) sfx.cheer(0.5);
    else if (m.includes('NO GOOD') || m.includes('DELAY OF GAME') || m.includes('DROPPED')) sfx.groan();
    else if (m.includes('SACK')) sfx.cheer(0.7);
    else {
      const gain = Number(/\+(\d+)/.exec(m)?.[1] ?? 0);
      if (gain >= 15) sfx.cheer(0.7);
      else if (m.includes('FIRST DOWN')) sfx.cheer(0.4);
    }
    if (m.includes('DELAY OF GAME')) sfx.whistle();
  }
}

function frame(now: number) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (inGame && takeStart()) {
    // the game and the clock stop, online too (the other player sees who paused)
    document.getElementById('quittitle')!.textContent = 'PAUSED';
    showMenu('quit');
    send({ t: 'pause', on: true });
  }
  if (!snaps.length || !views.length) {
    // behind the title: a slow fly-around of the empty stadium
    const ang = now / 1000 * 0.06;
    camera.position.set(Math.sin(ang) * 70, 26, Math.cos(ang) * 70);
    camera.lookAt(0, 0, 0);
    stadium.update(dt, 0);
    renderer.render(scene, camera);
    return;
  }

  const { a, b, t } = bracket(now - INTERP_DELAY);
  const latest = snaps[snaps.length - 1];
  hear(a);
  updateCrowd(dt, a.phase === 'live');
  stadium.update(dt, crowdExcitement());
  stadium.setBoard(a.hud.score, a.hud.quarter, a.hud.clock);
  effects.show(a.hud.result);
  effects.update(dt);
  setPrompt(latest.hud.prompt);
  const dir = b.hud.camDir;
  const dev = device();

  // play-calling screen (drawn over the field while a call is open)
  const menuKeys = takeMenuKeys();
  const tryPick = updateTryPick(latest.hud, latest.hud.tryPick ? menuKeys : []);
  if (tryPick !== null) { send({ t: 'call', idx: tryPick }); sfx.blip(true); }
  const picked = updatePlaycall(latest.hud, latest.hud.tryPick ? [] : menuKeys, dev);
  if (picked.play !== null) { send({ t: 'call', idx: picked.play }); sfx.blip(true); }
  if (picked.buy !== null) send({ t: 'buy', item: picked.buy });

  // kick meter (yours to run when you're kicking)
  const kick = updateKickMeter(latest.hud, takeKickTaps(), stick.x, dt, dev);
  if (kick) send({ t: 'kick', ...kick });
  const aim = meterAim();
  aimArrow.visible = aim !== null;
  if (aim !== null) {
    // positive aim = the kicker's right; the kicker faces the way his team attacks (hud.dir)
    const ang = aim * 0.3;
    const d = latest.hud.dir;
    aimArrow.position.set(latest.b[0], 0.05, latest.b[2]);
    // laid flat, the arrow points along -z; yaw it round to (-sin(ang)·d, cos(ang)·d)
    aimArrow.rotation.set(-Math.PI / 2, Math.atan2(Math.sin(ang) * d, -Math.cos(ang) * d), 0);
  }

  // where the player you're about to steer was drawn last frame (so taking him over doesn't jump)
  const ctl = latest.ctlActive ? latest.ctl : -1;
  if (ctl >= 0 && ctl !== lastCtl) lastShown.set(views[ctl].root.position.x, views[ctl].root.position.z);

  // everyone, a little in the past
  for (let i = 0; i < views.length; i++) {
    const k = i * STRIDE;
    const v = views[i];
    v.root.position.set(
      THREE.MathUtils.lerp(a.p[k], b.p[k], t), 0,
      THREE.MathUtils.lerp(a.p[k + 1], b.p[k + 1], t),
    );
    v.root.rotation.y = lerpAngle(a.p[k + 2], b.p[k + 2], t);
    v.update(ANIMS[b.p[k + 3]] as Anim, b.p[k + 4], dt, b.p[k + 5]);
  }
  // decoys, bodyguards, ropes, grease
  extras?.update(a, b, t, views, latest.hud.you, dt);

  // you, in the present
  const pred = ctl >= 0 ? predict(latest) : null;
  if (ctl >= 0) {
    const v = views[ctl];
    const raw = pred ? new THREE.Vector2(pred.x, pred.z) : new THREE.Vector2(v.root.position.x, v.root.position.z);
    const jumped = ctl !== lastCtl || !!pred !== wasPredicting || (pred && latest !== lastSnap);
    if (jumped) {
      // keep drawing him where he was (plus this frame's step) and ease into the new estimate
      const step = pred ? new THREE.Vector2(pred.vx * dt, pred.vz * dt) : new THREE.Vector2();
      corr.copy(lastShown).add(step).sub(raw);
      if (corr.length() > 4) corr.set(0, 0); // too far off: just snap
    }
    corr.multiplyScalar(Math.exp(-dt * 10));
    const shown = raw.clone().add(corr);
    v.root.position.set(shown.x, 0, shown.y);
    if (pred && Math.hypot(pred.vx, pred.vz) > 0.6) v.root.rotation.y = Math.atan2(pred.vx, pred.vz);
    lastShown.copy(shown);
  }
  lastCtl = ctl;
  wasPredicting = !!pred;
  lastSnap = latest;

  // ball: carried by you, it goes where you go
  prevBall.copy(ball.position);
  if (pred && latest.bh === ctl && latest.me) {
    const p = views[ctl].root.position;
    ball.position.set(p.x + latest.b[0] - latest.me[0], latest.b[1], p.z + latest.b[2] - latest.me[1]);
  } else {
    ball.position.set(
      THREE.MathUtils.lerp(a.b[0], b.b[0], t),
      THREE.MathUtils.lerp(a.b[1], b.b[1], t),
      THREE.MathUtils.lerp(a.b[2], b.b[2], t),
    );
  }
  const moved = ball.position.distanceTo(prevBall);
  if (moved > 0.05) ball.lookAt(ball.position.clone().add(ball.position.clone().sub(prevBall)));

  // mines, smoke, gunfire, gore
  const you = latest.hud.you;
  itemfx.update(a, views, you, dt, now);
  let xray = false;
  views.forEach((v, i) => {
    const p = v.root.position;
    let inSmoke = false;
    if ((i < 7 ? 0 : 1) === you) {
      for (let j = 0; j < a.smokes.length; j += 4) {
        if (a.smokes[j + 2] === you && Math.hypot(p.x - a.smokes[j], p.z - a.smokes[j + 1]) < smokeRadius(a.smokes[j + 3]) + 1.5) inSmoke = true;
      }
    }
    v.setXray(inSmoke);
    xray ||= inSmoke;
  });

  // controlled-player ring
  // yellow while you steer him; blinking white while the AI runs your selected defender
  ring.visible = latest.ctl >= 0 && (latest.ctlActive || Math.floor(now / 250) % 2 === 0);
  ringMat.color.setHex(latest.ctlActive ? 0xffe03b : 0xffffff);
  if (latest.ctl >= 0) ring.position.set(views[latest.ctl].root.position.x, 0.04, views[latest.ctl].root.position.z);

  // who has the ball
  carrierMark.g.visible = latest.bh >= 0;
  if (latest.bh >= 0) {
    const v = views[latest.bh];
    const bob = Math.sin(now / 1000 * 5) * 0.08;
    carrierMark.g.position.set(v.root.position.x, 2.55 + v.lift + bob, v.root.position.z);
    carrierMark.g.rotation.y = now / 1000 * 3;
    carrierMark.fill.color.setHex(MARK_COLORS[latest.bh < 7 ? 0 : 1]);
  }

  // throw icons
  icons.forEach((s, i) => {
    const ic = latest.icons.find(([, btn]) => btn === i);
    s.visible = !!ic;
    if (!ic) return;
    const p = views[ic[0]].root.position;
    s.position.set(p.x, 2.9, p.z);
    s.material.map = iconTexture(ICON_LABELS[dev][i], ICON_COLORS[dev][i]);
    s.material.needsUpdate = true;
  });

  // painted lines
  lines.los.position.z = b.hud.los;
  lines.first.position.z = b.hud.firstDown;
  lines.first.visible = Math.abs(b.hud.firstDown) < 50;

  // camera: high and behind the offense, following the ball
  const target = ball.position;
  const k = 1 - Math.exp(-dt * 4);
  focus.x += (target.x * 0.8 - focus.x) * k;
  focus.z += (target.z - focus.z) * k;
  camAng += ((dir > 0 ? 0 : Math.PI) - camAng) * (1 - Math.exp(-dt * 4));
  const sa = Math.sin(camAng), ca = Math.cos(camAng);
  if (b.hud.kickCam) {
    // field goals and extra points: stay behind the kicker, tilted up at the posts, and let the ball fly away
    // from you (following it into the stands, with the crowd bouncing, is sickening)
    const kd = b.hud.dir;
    camPos.set(0, 9, b.hud.los - kd * 20);
    camLookWant.set(0, 4.5, kd * END_Z);
    focus.set(0, 0, b.hud.los); // so play resumes from here, not from wherever the ball landed
  } else {
    camPos.set(focus.x * 0.7 - 15 * sa, 12, focus.z - 15 * ca);
    camLookWant.set(focus.x * 0.9 + 8 * sa, 0, focus.z + 8 * ca);
  }
  camera.position.lerp(camPos, 1 - Math.exp(-dt * 6));
  camLook.lerp(camLookWant, 1 - Math.exp(-dt * 6));
  camera.lookAt(camLook);
  // backed up deep in your own end, the camera sits behind the goalposts: don't let them block the view
  for (const g of stadium.posts) g.visible = camera.position.z * Math.sign(g.position.z) < END_Z - 2;

  // input → field directions using the camera's facing
  sendAcc += dt;
  if (sendAcc >= 1 / 60 && ws?.readyState === WebSocket.OPEN) {
    const held = sendAcc;
    sendAcc = 0;
    const inp = pollInput();
    stick = inp;
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
    const mx = right.x * inp.x + fwd.x * inp.y;
    const mz = right.z * inp.x + fwd.z * inp.y;
    const seq = nextInput(mx, mz, inp.turbo, held);
    send({ t: 'in', seq, mx, mz, turbo: inp.turbo, press: inp.press });
  }

  renderHud(latest, dev);
  camera.position.add(effects.shakeOffset);
  renderer.render(scene, camera);
  if (xray) {
    // second pass: only the x-ray layer, flat team colour, on top of everything
    xrayMats[you].color.set(TEAMS[you].endzone).offsetHSL(0, 0, 0.25);
    const bg = scene.background, fog = scene.fog;
    scene.background = null; // or the second pass paints the sky over the first
    scene.fog = null;
    scene.overrideMaterial = xrayMats[you];
    camera.layers.set(XRAY_LAYER);
    renderer.autoClear = false;
    renderer.render(scene, camera);
    renderer.autoClear = true;
    camera.layers.set(0);
    scene.overrideMaterial = null;
    scene.background = bg;
    scene.fog = fog;
  }
  camera.position.sub(effects.shakeOffset);
}

// dev builds only: lets the headless test driver look at the camera and the last snapshot
if ((import.meta as unknown as { env: { DEV: boolean } }).env.DEV) Object.assign(window, { __dbg: { camera, snaps, focus, corr, views: () => views } });

// a join link (?room=ABCD) goes straight to that game; otherwise the title menu
const linkCode = new URLSearchParams(location.search).get('room')?.toUpperCase() ?? null;
if (linkCode) {
  const s = loadSession();
  want = { t: 'join', code: linkCode, token: s?.code === linkCode ? s.token : undefined };
  loading.textContent = 'JOINING…';
} else {
  backToTitle();
}
connect();
requestAnimationFrame(frame);
