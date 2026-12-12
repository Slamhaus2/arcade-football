// Computer control: every player nobody is steering asks here for the velocity
// it wants this tick. game.ts then applies blocking, speed limits, acceleration
// and collisions. The same code runs both teams, and the CPU quarterback.

import { FIELD_HALF_W, PLAYER_R, POCKET_HALF_W, PURSUIT_MULT, READ_DELAY, TURBO_MULT } from './constants';
import type { Game, PlayerState } from './game';

export interface Vec {
  x: number;
  z: number;
}

const ZERO: Vec = { x: 0, z: 0 };
const REACT_TICKS = 12; // how long coverage takes to read a throw (0.4 s)

/** Run at (tx, tz), slowing down inside `slowR` so we arrive instead of orbiting. */
export function seek(p: PlayerState, tx: number, tz: number, frac = 1, slowR = 1.2): Vec {
  const dx = tx - p.x, dz = tz - p.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return ZERO;
  const s = p.maxSpeed * frac * Math.min(1, d / slowR);
  return { x: (dx / d) * s, z: (dz / d) * s };
}

/** Where to aim to cut off a moving target instead of chasing its tail. */
function interceptPoint(p: PlayerState, t: PlayerState): Vec {
  const d = Math.hypot(t.x - p.x, t.z - p.z);
  const lead = Math.min(1.2, (d / p.maxSpeed) * 0.7);
  return { x: t.x + t.vx * lead, z: t.z + t.vz * lead };
}

function dist(a: Vec, b: Vec) {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

// ------------------------------------------------------------------ dispatcher

export function aiVelocity(g: Game, p: PlayerState): Vec {
  // special teams, until somebody's returning the kick (then it's an ordinary chase)
  if (g.isKickPlay() && !g.turnover) return kickAI(g, p);
  const c = g.carrierP();
  if (g.ball.state === 'air' && g.passThrown) {
    return p.team === g.offense ? offenseAir(g, p) : defenseAir(g, p);
  }
  const preThrow = g.qbHoldingPass() || g.runPreHandoff();
  if (c && c.id === p.id) return carrierAI(g, p);
  if (c && c.team === p.team) return preThrow ? offenseSetup(g, p) : escort(g, p, c);
  if (c) {
    if (preThrow) return defenseSetup(g, p, c);
    // defenders take a beat to read a handoff or catch; after a turnover everyone just chases
    if (!g.turnover && g.liveT - g.ballOutAt < READ_DELAY && p.team !== g.offense) return defenseSetup(g, p, null);
    return pursue(g, p, c);
  }
  // snap still in the air
  return p.team === g.offense ? offenseSetup(g, p) : defenseSetup(g, p, null);
}

// ------------------------------------------------------------------ offense

/** Before the throw / handoff: routes, protection, the handoff mesh. */
function offenseSetup(g: Game, p: PlayerState): Vec {
  const play = g.offPlay;
  const qb = g.byRole('QB');
  const c = g.carrierP();

  if (p.role === 'QB') {
    if (play.kind === 'run' && play.handoff && !g.handedOff) {
      const mesh = g.toWorld(play.handoff.mesh);
      return seek(p, (p.x + mesh.x) / 2, p.z, 0.4); // a half step toward the mesh point
    }
    return seek(p, p.x, p.z, 0.3);
  }

  if (p.group === 'OL' || p.blockTarget >= 0) {
    const protect = c ?? qb;
    let target = p.blockTarget >= 0 ? g.players[p.blockTarget] : null;
    if (!target || !g.blockable(target)) {
      p.blockTarget = g.nearestBlockable(protect, p, 5);
      target = p.blockTarget >= 0 ? g.players[p.blockTarget] : null;
    }
    if (target) return blockVel(g, p, target, protect);
    return seek(p, p.home.x, p.home.z - g.dir * 1.5, 0.5); // nobody to block: hold the pocket
  }

  // the back waits at the mesh point until the QB has the ball to give him
  if (play.kind === 'run' && play.handoff && !g.handedOff && p.role === play.handoff.to && p.routeIdx >= 1) {
    const mesh = p.route[0];
    return seek(p, mesh.x, mesh.z, 0.6, 0.4);
  }
  return runRoute(p);
}

function runRoute(p: PlayerState): Vec {
  if (p.routeIdx < p.route.length) {
    const wp = p.route[p.routeIdx];
    if (dist(p, wp) < 0.8) p.routeIdx++;
    if (p.routeIdx < p.route.length) {
      const next = p.route[p.routeIdx];
      return seek(p, next.x, next.z, 1, 0.1);
    }
  }
  return seek(p, p.x, p.z, 0.3); // end of the route: settle and wait
}

function offenseAir(g: Game, p: PlayerState): Vec {
  if (g.ball.target === p.id) return seek(p, g.ball.tx, g.ball.tz, 1, 0.6);
  if (p.role === 'QB') return seek(p, p.x, p.z, 0.3);
  return offenseSetup(g, p);
}

/** Lead blocking for whoever has the ball (a runner, a receiver after the catch, or an interception return). */
function escort(g: Game, p: PlayerState, c: PlayerState): Vec {
  if (p.blockTarget < 0 || !g.blockable(g.players[p.blockTarget])) p.blockTarget = g.nearestBlockable(c, p);
  if (p.blockTarget >= 0) return blockVel(g, p, g.players[p.blockTarget], c);
  return seek(p, c.x + c.vx * 0.5, c.z + g.attackDir(p.team) * 3, 0.9);
}

/** Get between the defender and the man we're protecting. */
function blockVel(g: Game, p: PlayerState, d: PlayerState, protect: PlayerState): Vec {
  const dx = protect.x - d.x, dz = protect.z - d.z;
  const len = Math.hypot(dx, dz) || 1;
  // close in: go straight at him to get hands on; further out, cut him off
  const close = Math.hypot(d.x - p.x, d.z - p.z) < 2;
  const tx = close ? d.x : d.x + (dx / len) * (PLAYER_R * 2);
  let tz = close ? d.z : d.z + (dz / len) * (PLAYER_R * 2);
  // pass protectors don't wander downfield
  if (g.qbHoldingPass()) {
    const limit = g.los + g.dir * 1;
    if ((tz - limit) * g.dir > 0) tz = limit;
  }
  return seek(p, tx, tz, 1, 0.4);
}

// ------------------------------------------------------------------ ball carrier

function carrierAI(g: Game, p: PlayerState): Vec {
  if (g.qbHoldingPass() && p.role === 'QB') return cpuQB(g, p);
  if (g.runPreHandoff()) return offenseSetup(g, p);

  // a runner follows his designed path until he's through the line
  const fwd = g.attackDir(p.team);
  if (g.offPlay.kind === 'run' && p.team === g.offense && !g.turnover && p.routeIdx < p.route.length
      && (p.z - g.los) * fwd < 2) {
    return runRoute(p);
  }
  return runnerSteer(g, p);
}

/** Open-field running: upfield, bending away from tacklers and the sideline. */
function runnerSteer(g: Game, p: PlayerState): Vec {
  const fwd = g.attackDir(p.team);
  let dx = 0, dz = fwd;
  let nearest = Infinity, nearestAhead: PlayerState | null = null;
  for (const o of g.players) {
    if (o.team === p.team || o.down || o.stun > 0) continue;
    const ox = p.x - o.x, oz = p.z - o.z;
    const d = Math.hypot(ox, oz);
    if (d < nearest) nearest = d;
    if (d > 7 || d < 0.01) continue;
    const ahead = (o.z - p.z) * fwd > -1;
    if (!ahead) continue;
    if (d < 2.6 && (!nearestAhead || d < dist(p, nearestAhead))) nearestAhead = o;
    const w = ((7 - d) / 7) ** 2 * 1.0;
    dx += (ox / d) * w;
    dz += (oz / d) * w * 0.4; // mostly sidestep; don't turn and run backwards
  }
  // stay off the sideline
  const edge = FIELD_HALF_W - 4;
  if (Math.abs(p.x) > edge) dx -= Math.sign(p.x) * (Math.abs(p.x) - edge) * 0.6;
  // never give up ground
  if (dz * fwd < 0.25) dz = fwd * 0.25;
  const len = Math.hypot(dx, dz) || 1;
  p.turbo = nearest < 9 && p.stamina > 0.2;
  const s = p.maxSpeed * (p.turbo ? TURBO_MULT : 1);
  if (nearestAhead && g.liveT > 0.3 && Math.random() < 0.012) {
    g.doMove(p, Math.random() < 0.6 ? 'juke' : 'spin', Math.sign(p.x - nearestAhead.x) || 1);
  }
  return { x: (dx / len) * s, z: (dz / len) * s };
}

/** The computer quarterback: drop back, read the receivers in order, throw or scramble. */
function cpuQB(g: Game, p: PlayerState): Vec {
  const t = g.liveT;
  const dropZ = g.los - g.dir * 7;
  const play = g.offPlay;
  if (g.windup) return seek(p, p.x, p.z, 0.3); // planted and throwing

  let pressure = Infinity;
  let rusher: PlayerState | null = null;
  for (const o of g.players) {
    if (o.team === p.team || o.down || o.stun > 0) continue;
    const d = dist(o, p);
    if (d < pressure) { pressure = d; rusher = o; }
  }

  if (t >= 1.0 && g.tick % 3 === 0) {
    const reads = (play.receivers ?? []).map((role, i) => {
      const r = g.byRole(role);
      const lead = g.predict(r, 0.7);
      let open = Infinity;
      for (const o of g.players) {
        if (o.team === p.team || o.group === 'DL' || o.down) continue;
        open = Math.min(open, dist(o, lead));
      }
      return { i, open: r.down ? -1 : open };
    });
    let need = Math.max(1.8, 3.4 - (t - 1.0) * 1.0);
    if (pressure < 2.2) need = 1.0;
    const pick = reads.find((r, k) => r.open >= need + (k === 0 ? 0.6 : 0));
    if (pick) { g.startThrow(p, pick.i, throwPower(g, p, pick.i, pressure)); return ZERO; }
    if (t > 3.8 || pressure < 1.3) {
      const best = reads.reduce((a, b) => (b.open > a.open ? b : a));
      if (best.open > 1.6) { g.startThrow(p, best.i, throwPower(g, p, best.i, pressure)); return ZERO; }
    }
  }
  // flushed: break the pocket away from the rush and look to run
  if ((rusher && pressure < 2.0 && t > 1.2) || t > 4.5) {
    if (!rusher) return seek(p, p.x, g.los + g.dir * 3, 1, 0.5);
    const away = Math.sign(p.x - rusher.x) || 1;
    return seek(p, p.x + away * 6, g.los + g.dir * 3, 1, 0.5);
  }
  if (t < 0.9) return seek(p, g.spotX, dropZ, 1, 0.6);
  return seek(p, g.spotX, dropZ, 0.3, 0.8);
}

/** Computer QBs float deep balls over the top and zip short ones in, especially under pressure. */
function throwPower(g: Game, qb: PlayerState, i: number, pressure: number): number {
  const r = g.byRole((g.offPlay.receivers ?? [])[i]);
  const d = dist(qb, r);
  let power = d > 24 ? 0.15 : d > 14 ? 0.55 : 0.9;
  if (pressure < 2.2) power += 0.25; // no time to wind up and loft it
  return Math.min(1, Math.max(0, power + (Math.random() - 0.5) * 0.3));
}

// ------------------------------------------------------------------ special teams

function kickAI(g: Game, p: PlayerState): Vec {
  const kind = g.offPlay.kind;
  const kicking = p.team === g.offense;
  const c = g.carrierP();

  if (!g.kicked) {
    if (kind === 'kickoff') {
      // the kicker runs up to the tee; the coverage walks up to the line with him
      if (kicking && p.role === 'QB') return seek(p, g.ball.x, g.ball.z, 0.75, 0.2);
      if (kicking) return seek(p, p.home.x, g.los - g.dir * 0.6, 0.45, 0.3);
      return seek(p, p.home.x, p.home.z, 0.5);
    }
    if (kicking) {
      // punt gunners release downfield straight away; everyone else protects
      if (kind === 'punt' && p.group === 'WR') return seek(p, p.home.x * 0.8, g.los + g.dir * 35, 1, 0.5);
      if (p.role === 'QB' || p.role === 'RB') return seek(p, p.x, p.z, 0.3);
      return offenseSetup(g, p);
    }
    return defenseSetup(g, p, c);
  }

  // the ball's away
  if (kind === 'fg' || kind === 'xp') return seek(p, p.x, p.z, 0.4);
  const land = g.kickLand;
  if (kicking) {
    // cover in lanes, pulling up short of the catch point so the returner has to come to you
    if (p.role === 'QB') return seek(p, land.x * 0.5, land.z - g.dir * 18, 0.7);
    const lane = land.x + (p.home.x - g.spotX) * 0.3;
    return seek(p, lane, land.z - g.dir * 4, 1, 0.5);
  }
  if (p.id === g.returner) return seek(p, land.x, land.z, 1, 0.8);
  // the return team picks up the coverage men and walls them off from the returner
  const ret = g.returner >= 0 ? g.players[g.returner] : null;
  if (!ret) return seek(p, p.home.x, p.home.z, 0.5);
  if (p.blockTarget < 0 || !g.blockable(g.players[p.blockTarget])) p.blockTarget = g.nearestBlockable(ret, p, 40);
  if (p.blockTarget >= 0) return blockVel(g, p, g.players[p.blockTarget], ret);
  return seek(p, land.x + (p.home.x - g.spotX) * 0.3, land.z - g.dir * 8, 0.8);
}

// ------------------------------------------------------------------ defense

/** Before the throw / handoff: rush, cover, spy a scrambling QB. */
function defenseSetup(g: Game, p: PlayerState, c: PlayerState | null): Vec {
  const assign = p.assign;
  const qb = g.byRole('QB');

  if (p.group === 'DL' || assign?.type === 'rush') return rush(g, p, c ?? qb);

  // the QB is out of the pocket with the ball: the nearest cover man comes up to spy him
  if (c && c.role === 'QB' && g.qbOutT > 0.5 && g.spyId() === p.id) {
    const ip = interceptPoint(p, c);
    return seek(p, ip.x, ip.z, 1, 0.2);
  }

  if (assign?.type === 'man') return manCover(g, p, g.byRole(assign.target), assign.press ? 1.0 : 5);
  if (assign?.type === 'zone' && p.zone) return zoneCover(g, p, assign.r, !!assign.deep);
  return ZERO;
}

/** Go get the QB. The two ends keep contain: they stay outside him so he can't just run around them. */
function rush(g: Game, p: PlayerState, target: PlayerState): Vec {
  const d = dist(p, target);
  const side = Math.sign(p.home.x - g.spotX);
  const edge = (p.role === 'DL1' || p.role === 'DL3') && side !== 0;
  if (edge && d > 2.2 && g.qbHoldingPass()) {
    // aim at a point just outside the QB on my side; if he's already outside me, cut him off
    const outside = (target.x - p.x) * side > 0;
    const tx = outside ? target.x + target.vx * 0.6 + side * 1.0 : target.x + side * 1.5;
    return seek(p, tx, target.z + target.vz * 0.4, 1, 0.2);
  }
  const ip = interceptPoint(p, target);
  return seek(p, ip.x, ip.z, 1, 0.2);
}

function defenseAir(g: Game, p: PlayerState): Vec {
  const assign = p.assign;
  const target = g.players[g.ball.target];
  if (p.group === 'DL' || assign?.type === 'rush') return seek(p, target.x, target.z, 0.8);
  const land = { x: g.ball.tx, z: g.ball.tz };
  const covering = assign?.type === 'man' && g.byRole(assign.target).id === g.ball.target;
  if (g.tick - g.ball.thrownTick >= REACT_TICKS && (covering || dist(p, land) < 14)) {
    return seek(p, land.x, land.z, 1, 0.5);
  }
  if (assign?.type === 'man') return manCover(g, p, g.byRole(assign.target), assign.press ? 1.0 : 5);
  return seek(p, target.x, target.z, 0.9);
}

function pursue(g: Game, p: PlayerState, c: PlayerState): Vec {
  const ip = interceptPoint(p, c);
  // close enough: lay out for him
  const d = dist(p, c);
  if (d < 2.1 && d > 0.6 && Math.random() < 0.12) {
    const tx = c.x + c.vx * 0.15 - p.x, tz = c.z + c.vz * 0.15 - p.z;
    const l = Math.hypot(tx, tz) || 1;
    g.lunge(p, tx / l, tz / l);
  }
  return seek(p, ip.x, ip.z, PURSUIT_MULT, 0.2);
}

/** Shadow a receiver: aim at where he was a beat ago, plus where he's heading, staying
 *  deeper than him. The cushion starts at `startCushion` and closes as the route develops. */
function manCover(g: Game, p: PlayerState, r: PlayerState, startCushion: number, minCushion = 1.0): Vec {
  const past = g.history(r, 7);
  const cushion = Math.max(minCushion, startCushion - 2.5 * g.liveT);
  const tx = past.x + r.vx * 0.45;
  let tz = past.z + r.vz * 0.45 + g.dir * cushion;
  // covering a back who's still in the backfield, inside the box: hold your depth and read him
  if (r.group === 'RB' && (r.z - g.los) * g.dir < 0 && Math.abs(r.x - g.spotX) < 3.5) {
    const hold = g.los + g.dir * 4;
    if ((tz - hold) * g.dir < 0) tz = hold;
  }
  return seek(p, tx, tz, 1, 0.6);
}

/** Guard an area: pick up the most dangerous receiver in it; deep zones stay over the top. */
function zoneCover(g: Game, p: PlayerState, r: number, deep: boolean): Vec {
  const zone = p.zone!;
  let best: PlayerState | null = null, bestScore = -Infinity;
  for (const o of g.players) {
    if (o.team === p.team || o.group === 'OL' || o.role === 'QB') continue;
    const d = dist(o, zone);
    if (d > r) continue;
    const depth = (o.z - g.los) * g.dir;
    const score = deep ? depth - d * 0.3 : -d;
    if (score > bestScore) { best = o; bestScore = score; }
  }
  if (best) {
    if (deep) {
      // stay deeper than him and inside him
      const tz = best.z + best.vz * 0.5 + g.dir * 2.5;
      const tzDeep = (tz - zone.z) * g.dir < 0 ? zone.z : tz;
      return seek(p, best.x + best.vx * 0.4, tzDeep, 1, 0.6);
    }
    return manCover(g, p, best, 1.0, 0.5);
  }
  return seek(p, zone.x, zone.z, 0.8);
}

/** Exported for the game's pocket logic. */
export function outOfPocket(g: Game, qb: PlayerState): boolean {
  return Math.abs(qb.x - g.spotX) > POCKET_HALF_W;
}
