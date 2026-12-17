// Plays whole games with no browser and checks the rules hold up.
//   npm run simtest            CPU vs CPU games, then a scripted human vs the CPU
//   npm run simtest -- 10      ten CPU games
// Prints how games and plays end, so balance changes can be compared.

import { DT, GOAL_Z, QUARTER_SECS } from '../shared/constants';
import { Game, type Input } from '../shared/game';
import { OFF_PLAYS, DEF_PLAYS } from '../shared/plays';
import type { Press, Team } from '../shared/types';
import { ITEMS, MINES_MAX } from '../shared/items';

const GAMES = Number(process.argv[2] ?? 4);
let errors = 0;
function fail(msg: string) {
  errors++;
  if (errors < 25) console.error('FAIL', msg);
}

interface Stats {
  plays: number; pass: number; run: number; passYds: number; runYds: number;
  td: number; int: number; sack: number; tod: number; safety: number; lateHits: number;
  fgAtt: number; fgMade: number; xpAtt: number; xpMade: number; twoAtt: number; twoMade: number; punts: number; puntNet: number;
  kickoffs: number; koTouchback: number; delays: number; drops: number; koStart: number; koStarts: number; returnTD: number;
  finals: string[];
}
const stats: Stats = {
  plays: 0, pass: 0, run: 0, passYds: 0, runYds: 0, td: 0, int: 0, sack: 0, tod: 0, safety: 0, lateHits: 0,
  fgAtt: 0, fgMade: 0, xpAtt: 0, xpMade: 0, twoAtt: 0, twoMade: 0, punts: 0, puntNet: 0, kickoffs: 0, koTouchback: 0, delays: 0, drops: 0, koStart: 0, koStarts: 0, returnTD: 0,
  finals: [],
};

const idle = (): Input => ({ mx: 0, mz: 0, turbo: false, press: new Set(), call: null, kick: null, buy: null });
const itemStats: Record<string, number> = {};

/** A scripted human: calls plays, snaps, throws, runs, and on defense takes over and dives. */
function botInput(g: Game, team: Team, s: { throwAt: number; target: number; lat: number; dive: number; hold: number; stall: boolean }): Input {
  const inp = idle();
  const press = (p: Press) => inp.press.add(p);
  if (g.phase === 'try' && team === g.offense) inp.call = Math.random() < 0.5 ? 0 : 1; // extra point or go for two
  if (g.phase === 'playcall' && g.calls[team] === null && g.callT < 14) {
    inp.call = Math.floor(Math.random() * (team === g.offense ? OFF_PLAYS.length : DEF_PLAYS.length));
    s.throwAt = 1 + Math.random() * 2;
    s.target = Math.floor(Math.random() * 3);
    s.lat = (Math.random() - 0.5) * 0.8;
    s.dive = 0.5 + Math.random() * 3;
    s.hold = Math.random() * 0.6;
    s.stall = Math.random() < 0.05; // sometimes let the play clock run out
  }
  // the shop: now and then buy something (sometimes something you can't afford, or a second gun)
  if (g.phase === 'playcall' && Math.random() < 0.01) inp.buy = ITEMS[Math.floor(Math.random() * ITEMS.length)].kind;
  // ...and use it at a random moment during the play
  if (g.phase === 'live' && g.held[team] && Math.random() < 0.02) press('item');
  if (g.phase === 'presnap' && team === g.offense && g.presnapT > 0.8 && !(s.stall && g.presnapT < 21)) {
    if (g.isKickPlay()) {
      const r = () => Math.random() * 2 - 1;
      inp.kick = { aim: r() * 0.5, power: 0.4 + Math.random() * 0.6, acc: r() * Math.abs(r()) };
    } else press('snap');
  }
  if (g.phase === 'presnap' && team !== g.offense && Math.random() < 0.02) press('switch');
  if (g.msg.startsWith('DELAY OF GAME')) s.stall = false; // one penalty is enough
  const me = g.ctl[team] >= 0 ? g.players[g.ctl[team]] : null;
  const dir = g.attackDir(team);
  if (g.phase === 'live') {
    if (me && me.id === g.carrier && g.qbHoldingPass()) {
      if (g.liveT < 0.5) inp.mz = -dir * 0.6;
      if (g.liveT > s.throwAt && !g.windup) press(`pass${s.target}` as Press);
      if (g.windup && g.liveT > s.throwAt + s.hold) press('release');
    } else if (me && me.id === g.carrier) {
      inp.mz = dir; inp.mx = s.lat; inp.turbo = true;
      if (g.inOwnEndZone(me) && Math.random() < 0.05) press('kneel');
      if (Math.random() < 0.02) press('juke');
      if (Math.random() < 0.01) press('spin');
    } else if (g.sel[team] >= 0) {
      // defense: take over after a bit and chase the ball, diving when close
      const sel = g.players[g.sel[team]];
      if (g.liveT > s.dive) {
        const dx = g.ball.x - sel.x, dz = g.ball.z - sel.z, d = Math.hypot(dx, dz) || 1;
        inp.mx = dx / d; inp.mz = dz / d; inp.turbo = true;
        if (d < 2 && Math.random() < 0.2) press('tackle');
      }
      if (Math.random() < 0.01) press('switch');
      // "play the ball", pressed at a random moment while the pass is up
      if (g.ball.state === 'air' && g.passThrown && Math.random() < 0.06) press('pick');
    }
  }
  if (g.phase === 'whistle' && g.sel[team] >= 0 && Math.random() < 0.3) press('tackle'); // late hit attempts
  if (g.phase === 'final') press('snap');
  return inp;
}

const resultKinds: Record<string, number> = {};

function playGame(humans: [boolean, boolean], label: string) {
  const g = new Game(humans);
  const bots = [0, 1].map(() => ({ throwAt: 2, target: 0, lat: 0, dive: 1, hold: 0.2, stall: false }));
  let delayLos = 0, delayDown = 0, delayMsg = false;
  let lastPhase = g.phase, losAtSnap = 0, downAtSnap = 1, kind = 'pass', offAtSnap: Team = 0;
  let scoreAtSnap = [0, 0], tryAtSnap = false, lastQuarter = 1, liveTicks = 0, lateCounted = false;
  let camWas = g.attackDir(g.camTeam), camTurns = 0;
  for (let tick = 0; tick < 400_000; tick++) {
    const inputs = [0, 1].map((t) => (humans[t] ? botInput(g, t as Team, bots[t]) : null));
    g.step(inputs);

    if (g.phase === 'live') {
      liveTicks++;
      if (liveTicks > 30 / DT) { fail(`${label}: play never ended (${g.offPlay.name}, ball ${g.ball.state})`); return; }
    } else liveTicks = 0;

    // delay of game: same down, ball no more than 5 yards back
    if (g.phase === 'presnap' && g.msg.startsWith('DELAY OF GAME') && !delayMsg) {
      delayMsg = true;
      stats.delays++;
      const back = (delayLos - g.los) * g.dir;
      if (back <= 0 || back > 5.01) fail(`${label}: delay of game moved the ball ${back}`);
      if (g.down !== delayDown) fail(`${label}: delay of game changed the down`);
    }
    if (g.phase === 'presnap' && !g.msg.startsWith('DELAY')) { delayLos = g.los; delayDown = g.down; delayMsg = false; }
    // the camera turns at most once between one snap and the next (a return or a pick), never back again
    const cam = g.attackDir(g.camTeam);
    if (cam !== camWas) { camTurns++; camWas = cam; }
    if (g.phase === 'break') camTurns = 0; // halftime / overtime: a real change of ends
    if (camTurns > 1) { fail(`${label}: camera flipped ${camTurns} times in one play (${g.offPlay.name}, ${g.msg})`); camTurns = 0; }
    if (lastPhase === 'presnap' && g.phase === 'live') {
      camTurns = 0;
      losAtSnap = g.los; downAtSnap = g.down; kind = g.offPlay.kind; offAtSnap = g.offense;
      scoreAtSnap = [...g.score];
      tryAtSnap = g.twoPt;
    }
    if (lastPhase === 'live' && g.phase === 'whistle') {
      stats.plays++;
      const m = g.msg;
      if (m.includes('TOUCHDOWN')) stats.td++;
      if (m.includes('INTERCEPTED')) stats.int++;
      if (m.includes('DROPPED')) stats.drops++;
      if (m.includes('SACK')) stats.sack++;
      if (m.includes('TURNOVER ON DOWNS')) stats.tod++;
      if (m.includes('SAFETY')) stats.safety++;
      const kept = g.offense === offAtSnap && !/TOUCHDOWN|SAFETY|TOUCHBACK|INTERCEPTED/.test(m);
      const gained = [g.score[0] - scoreAtSnap[0], g.score[1] - scoreAtSnap[1]];
      const scorer: Team = gained[0] ? 0 : 1;
      if (tryAtSnap) {
        // a two-point try: 2 points or nothing, then the scorers kick off
        stats.twoAtt++;
        const good = /TWO-POINT CONVERSION|DEFENSIVE TWO/.test(m);
        if (good) stats.twoMade++;
        const pts = gained[0] + gained[1];
        if (pts !== (good ? 2 : 0)) fail(`${label}: two-point try '${m}' scored ${pts}`);
        if (kind !== 'pass' && kind !== 'run') fail(`${label}: two-point try ran a ${kind}`);
        if (g.nextPlay !== 'kickoff' || g.offense !== offAtSnap) fail(`${label}: no kickoff by the scorers after a two-point try`);
      } else if (kind === 'pass') { stats.pass++; if (kept) stats.passYds += (g.los - losAtSnap) * g.dir; }
      else if (kind === 'run') { stats.run++; if (kept) stats.runYds += (g.los - losAtSnap) * g.dir; }
      else if (kind === 'fg' || kind === 'xp') {
        const good = m.includes('IS GOOD');
        if (kind === 'fg') { stats.fgAtt++; if (good) stats.fgMade++; } else { stats.xpAtt++; if (good) stats.xpMade++; }
        const pts = gained[0] + gained[1];
        if (good !== (pts === (kind === 'fg' ? 3 : 1))) fail(`${label}: ${kind} '${m}' scored ${pts}`);
        if ((good || kind === 'xp') && g.nextPlay !== 'kickoff') fail(`${label}: no kickoff after ${kind}`);
        if (kind === 'fg' && !good && g.offense === offAtSnap) fail(`${label}: kept the ball after a missed FG`);
      } else {
        // kickoff / punt: the other team has it now (unless they scored on the return)
        if (kind === 'punt') { stats.punts++; }
        else stats.kickoffs++;
        if (!m.includes('TOUCHDOWN') && g.offense === offAtSnap && g.down !== downAtSnap + 1) fail(`${label}: kicking team kept the ball (${m})`);
        if (m.includes('TOUCHDOWN')) stats.returnTD++;
        if (kind === 'kickoff' && m.includes('TOUCHBACK')) stats.koTouchback++;
        const ownYard = (g.los * g.dir) + GOAL_Z;
        if (kind === 'kickoff' && !m.includes('TOUCHDOWN')) { stats.koStart += ownYard; stats.koStarts++; }
        if (kind === 'punt' && !m.includes('TOUCHDOWN')) stats.puntNet += Math.abs(g.los - losAtSnap);
      }

      // invariants
      const scrimmage = (kind === 'pass' || kind === 'run') && !tryAtSnap;
      if (g.down < 1 || g.down > 4) fail(`${label}: down out of range: ${g.down}`);
      if (Math.abs(g.los) >= GOAL_Z) fail(`${label}: ball spotted in an end zone: ${g.los}`);
      if (/INCOMPLETE|DROPPED|BROKEN UP/.test(m) && kept && g.los !== losAtSnap) fail(`${label}: incomplete pass moved the ball`);
      if (scrimmage && kept && m.includes('FIRST DOWN') && g.down !== 1) fail(`${label}: first down but down=${g.down}`);
      if (scrimmage && kept && !/FIRST|TURNOVER/.test(m) && g.down !== downAtSnap + 1) fail(`${label}: down didn't advance ${downAtSnap}->${g.down} (${m})`);
      if (m.includes('TOUCHDOWN') && !gained.includes(6)) fail(`${label}: touchdown without 6 points`);
      if (!/TOUCHDOWN|SAFETY|IS GOOD|TWO-POINT CONVERSION|DEFENSIVE TWO/.test(m) && (gained[0] || gained[1])) fail(`${label}: points without a score (${m})`);
      if (m.includes('TOUCHDOWN') && g.quarter <= 4 && (g.offense !== scorer || g.nextPlay !== 'xp')) fail(`${label}: no extra point for the scorers after a TD`);
      if (m.includes('TURNOVER ON DOWNS') && g.offense === offAtSnap) fail(`${label}: turnover on downs kept the ball`);
      // the splash after the whistle names what happened
      const r = g.result;
      if (!r) fail(`${label}: no result for '${m}'`);
      else {
        if (m.includes('TOUCHDOWN') && r.kind !== 'td') fail(`${label}: touchdown shown as ${r.kind}`);
        if (m.startsWith('SACK') && r.kind !== 'sack') fail(`${label}: sack shown as ${r.kind}`);
        if (m.includes('FIRST DOWN') && !['first', 'td', 'pick', 'kill'].includes(r.kind)) fail(`${label}: first down shown as ${r.kind}`);
        if (/SHOT DOWN|HEADSHOT|BLOWN UP/.test(m) && r.kind !== 'kill' && r.kind !== 'td' && r.kind !== 'safety') fail(`${label}: kill shown as ${r.kind}`);
        resultKinds[r.kind] = (resultKinds[r.kind] ?? 0) + 1;
      }
    }
    if (g.phase === 'whistle' && g.msg.includes('LATE HIT') && !lateCounted) { lateCounted = true; stats.lateHits++; }
    if (g.phase !== 'whistle') lateCounted = false;
    if (g.quarter < lastQuarter) fail(`${label}: quarter went backwards`);
    if (g.clock < 0 || g.clock > QUARTER_SECS) fail(`${label}: clock out of range ${g.clock}`);
    lastQuarter = g.quarter;
    for (const p of g.players) if (!Number.isFinite(p.x + p.z + p.vx + p.vz)) { fail(`${label}: NaN on ${p.role}`); return; }
    // items and money
    for (const t of [0, 1] as Team[]) {
      if (g.cash[t] < 0) fail(`${label}: negative cash ${g.cash[t]}`);
    }
    if (g.mines.length > MINES_MAX) fail(`${label}: ${g.mines.length} mines on the field`);
    const c = g.carrierP();
    if (c && c.out) fail(`${label}: a dead man is carrying the ball`);
    if (g.phase === 'presnap' && (g.players.some((p) => p.out || p.mount || p.tiedT > 0 || p.lassoT > 0 || p.fooled >= 0) || g.decoys.length || g.guards.length || g.slicks.length)) fail(`${label}: item state left over into the next play`);
    for (const e of g.events) if (e.tick === g.tick) itemStats[e.k + (e.head ? '(head)' : '')] = (itemStats[e.k + (e.head ? '(head)' : '')] ?? 0) + 1;
    if (g.phase === 'final') {
      stats.finals.push(`${label}: HOME ${g.score[0]} - AWAY ${g.score[1]}${g.quarter >= 5 ? ' (OT)' : ''}  ·  ~${(tick * DT / 60).toFixed(0)} min to play`);
      return;
    }
    lastPhase = g.phase;
  }
  fail(`${label}: game never finished`);
}

for (let i = 0; i < GAMES; i++) playGame([false, false], `cpu game ${i + 1}`);
playGame([true, false], 'bot vs cpu');
playGame([false, true], 'cpu vs bot');

console.log(stats.finals.join('\n'));
console.log(`${stats.plays} plays  (${stats.pass} pass, ${stats.run} run)  ·  avg ${(stats.plays / Math.max(1, stats.finals.length)).toFixed(0)} plays per game`);
console.log(`avg yards  pass ${(stats.passYds / stats.pass).toFixed(1)}  run ${(stats.runYds / stats.run).toFixed(1)}`);
console.log(`FG ${stats.fgMade}/${stats.fgAtt}  XP ${stats.xpMade}/${stats.xpAtt}  2PT ${stats.twoMade}/${stats.twoAtt}  punts ${stats.punts} (avg ${(stats.puntNet / Math.max(1, stats.punts)).toFixed(1)} yds net)  kickoffs ${stats.kickoffs} (${stats.koTouchback} touchbacks, avg start own ${(stats.koStart / Math.max(1, stats.koStarts)).toFixed(0)})  return TDs ${stats.returnTD}`);
console.log(`drops ${stats.drops}  delay-of-game penalties ${stats.delays}`);
console.log(`TDs ${stats.td}  INTs ${stats.int}  sacks ${stats.sack}  turnovers on downs ${stats.tod}  safeties ${stats.safety}  late hits ${stats.lateHits}`);
console.log('results', JSON.stringify(resultKinds));
console.log('items', JSON.stringify(itemStats));
console.log(errors ? `${errors} FAILURES` : 'all checks passed');
process.exit(errors ? 1 : 0);
