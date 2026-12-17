// The football game itself: rules, clock, possession, movement, blocking, passing,
// tackling and moves. Runs on the server (authoritative) at TICK_HZ; the browser
// only draws it. Each team is either a human (with an Input each tick) or the CPU.

import {
  ACCEL, BREAK_PAUSE, BULLET_HOLD, CPU_SNAP_DELAY, CROSSBAR_Y, DIVE_TIME, DT, END_Z, FG_HOOK_MAX, FIELD_HALF_W,
  GOAL_Z, HASH_X, JUKE_TIME, KICK_AIM_MAX, KICK_HOOK_MAX, KICKOFF_YARD, LATE_HIT_WINDOW, LOB_HOLD, LUNGE_RANGE,
  LUNGE_TIME, MOVE_COOLDOWN, PASS_SPEED, PASS_SPEED_MIN, PLAYCALL_CLOCK, PLAYCALL_SECS, PLAYER_R, POST_HALF_W,
  QUARTER_SECS, SNAP_TIME, SPEED, SPIN_TIME, TACKLE_RANGE, TEAM_NAMES, TURBO_MULT, canTurbo, stepStamina,
  WHISTLE_PAUSE, FG_SNAP_DEPTH, PLAY_CLOCK, PUNT_SNAP_DEPTH, WINDUP_MAX, WINDUP_MIN, XP_YARD, TWO_PT_YARD,
  TEND_STRENGTH, TIE_BREAKUP, TIE_MARGIN, TIE_PICK,
} from './constants';
import { aiVelocity, canSpy, outOfPocket, type Vec } from './ai';
import {
  BIG_PLAY, CATCHUP_MAX, CATCHUP_PER_POINT, GUN_CONE, GUN_DRAW, GUN_HEADSHOT, GUN_RANGE,
  DECOY_FOOL, DECOY_LIFE, DECOYS, GREASE_ACCEL, GREASE_FALL, GREASE_FALL_T, GREASE_R, GUARD_HOLD, GUARD_SPEED,
  LASSO_DRAW, LASSO_HIT, LASSO_PULL, LASSO_RANGE, LASSO_TIE,
  ITEM_BY_KIND, MINE_ARM, MINE_BLAST, MINE_GAP, MINE_TRIGGER, MINES_MAX, MOUNT_CODE, MOUNTS, PAY, SMOKE_LIFE,
  START_CASH, isMount, smokeRadius, steerMount, type ItemKind, type MountKind,
} from './items';
import {
  DEF_PLAYS, FG_BLOCK, KICK_RETURN, KICKOFF_PLAY, OFF_PLAYS, PUNT_RETURN, XP_PLAY,
  type DefAssign, type DefPlay, type OffPlay, type Spot,
} from './plays';
import {
  ANIMS, type Anim, type PlayResult, type ResultKind, type DefRole, type Hud, type KickKind, type KickResult, type OffRole, type Phase, type Press,
  type Prompt, type Role, type RosterEntry, type SnapMsg, type Team, type Earn, type GameEvent,
} from './types';

export type Group = 'QB' | 'RB' | 'WR' | 'OL' | 'DL' | 'LB' | 'DB';
export type Move = 'juke' | 'spin' | 'dive';

export interface PlayerState {
  id: number;
  team: Team;
  num: number;
  offRole: OffRole;   // where he plays when his team has the ball
  defRole: DefRole;   // ...and when it doesn't
  role: Role;         // the one he's playing right now
  group: Group;
  x: number;
  z: number;
  vx: number;
  vz: number;
  facing: number;     // radians; 0 = facing +z
  maxSpeed: number;
  home: Vec;          // formation spot this play
  // per-play AI state
  route: Vec[];
  routeIdx: number;
  assign: DefAssign | null;
  zone: Vec | null;
  blockTarget: number; // who I'm blocking
  blockedBy: number;   // who's blocking me
  blockT: number;
  shedAt: number;
  freed: boolean;      // beat his block this play
  // body state
  stun: number;        // on the turf after a missed tackle
  tackleT: number;     // wrapping up a ball carrier (animation only)
  handT: number;       // QB handing the ball off (animation only)
  pickT: number;       // a human defender going up for a pass (the "play the ball" button)
  down: boolean;       // tackled; stays down until the next play
  knock: number;       // flattened by a late hit
  lunge: number;       // mid dive (tackle or ball-carrier dive)
  lungeX: number;
  lungeZ: number;
  lungeHit: boolean;
  diving: boolean;     // ball-carrier dive: down when it ends
  jukeT: number;
  jukeX: number;
  jukeZ: number;
  spinT: number;
  moveCD: number;
  throwT: number;
  catchT: number;
  kickT: number;
  kneel: boolean;      // took a knee in the end zone
  stamina: number;
  winded: boolean;     // ran turbo dry: none until it's partly back
  rest: number;        // seconds since he last used turbo
  turbo: boolean;
  hist: number[];      // recent positions, x/z pairs, newest last
  // items
  out: '' | 'shot' | 'head' | 'blown'; // shot or blown up: out for the rest of the play
  mount: MountKind | null;
  mountT: number;      // seconds of riding left
  mountAge: number;    // seconds he's been on it (the pig's wobble runs off this)
  shield: boolean;     // piggyback: the man underneath takes the next tackle
  aimT: number;        // drawing the gun: it goes off when this runs out
  aimAt: number;       // ...at him
  dropCD: number;      // seconds until he can drop another mine
  gunT: number;        // keeps the gun up for a moment after the shot (animation only)
  lassoT: number;      // throwing the lasso: it lands when this runs out
  lassoAt: number;
  tiedT: number;       // roped: can't move until this runs out
  tiedBy: number;
  inGrease: boolean;   // was standing in the other team's grease last tick
  fooled: number;      // a computer defender chasing decoy #n (-1 = the real thing)
  guarded: boolean;    // a bodyguard has hold of him this tick
}

export interface Mine { x: number; z: number; team: Team; armT: number; sleep: boolean }
export interface Smoke { x: number; z: number; team: Team; age: number }
export interface Slick { x: number; z: number; team: Team }
export interface Decoy { x: number; z: number; vx: number; vz: number; t: number; team: Team; of: number; alive: boolean }
export interface Guard { x: number; z: number; vx: number; vz: number; facing: number; team: Team; of: number; target: number; holdT: number; done: Set<number> }
export interface Held { kind: ItemKind; uses: number }

export interface Ball {
  state: 'spot' | 'snap' | 'held' | 'air' | 'dead';
  holder: number;
  x: number;
  y: number;
  z: number;
  // flight (snap or pass)
  sx: number; sy: number; sz: number;
  tx: number; ty: number; tz: number;
  t: number;
  T: number;
  apex: number;
  target: number;
  thrownTick: number;
}

export interface Input {
  mx: number;
  mz: number;
  turbo: boolean;
  press: Set<Press>;
  call: number | null;
  kick?: KickResult | null;
  buy?: ItemKind | null;
}

/** Each team's seven: what each plays on offense and on defense, and their numbers. */
const LAYOUT: { off: OffRole; def: DefRole; nums: [number, number] }[] = [
  { off: 'QB', def: 'LB1', nums: [7, 12] },
  { off: 'C', def: 'DL2', nums: [55, 62] },
  { off: 'LG', def: 'DL1', nums: [66, 75] },
  { off: 'RG', def: 'DL3', nums: [71, 77] },
  { off: 'RB', def: 'LB2', nums: [22, 28] },
  { off: 'WR1', def: 'DB1', nums: [11, 18] },
  { off: 'WR2', def: 'DB2', nums: [84, 81] },
];

const GROUP: Record<Role, Group> = {
  QB: 'QB', C: 'OL', LG: 'OL', RG: 'OL', RB: 'RB', WR1: 'WR', WR2: 'WR',
  DL1: 'DL', DL2: 'DL', DL3: 'DL', LB1: 'LB', LB2: 'LB', DB1: 'DB', DB2: 'DB',
};

const HIST_LEN = 12;
/** On a mount these still show; anything else is the riding pose. */
const RIDE_OVER = new Set<Anim>(['Throw', 'Windup', 'Catch', 'Reach', 'Dive', 'Tackle', 'Knockdown', 'Down', 'GetUp', 'Handoff']);
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const other = (t: Team): Team => (t === 0 ? 1 : 0);
const ORD = ['', '1ST', '2ND', '3RD', '4TH'];
const KICKS: string[] = ['kickoff', 'punt', 'fg', 'xp'];
const PICK_WINDOW = 0.7; // seconds a defender stays up for the ball after the button
const PICK_REACH = 2.0;  // yards from where the pass comes down
const PUNT_IDX = OFF_PLAYS.findIndex((p) => p.kind === 'punt');
const FG_IDX = OFF_PLAYS.findIndex((p) => p.kind === 'fg');
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.5; // roughly N(0, 1), bounded
const pickWeighted = (weights: number[]) => {
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < weights.length; i++) if ((r -= weights[i]) < 0) return i;
  return weights.length - 1;
};

/** What a team's offense likes to do, as the opposing computer defense remembers it.
 *  Running averages, so recent calls count most. */
interface Tendency {
  n: number;                      // plays seen
  run: number;                    // share of runs
  passes: number;                 // throws seen
  deep: number;                   // share of throws 12+ yards downfield
  to: Partial<Record<OffRole, number>>; // fading count of throws to each receiver
}
const newTendency = (): Tendency => ({ n: 0, run: 0.4, passes: 0, deep: 0.3, to: {} });

type PlayEnd =
  | { kind: 'spot'; z: number; x: number }
  | { kind: 'incomplete' }
  | { kind: 'td'; team: Team }
  | { kind: 'safety'; team: Team }       // team = who scored
  | { kind: 'touchback'; team: Team; yard?: number }  // team = who gets the ball at their `yard` (20)
  | { kind: 'kick'; good: boolean; team: Team };       // field goal or extra point; team = the kicking team

export class Game {
  players: PlayerState[];
  ball: Ball;
  phase: Phase = 'playcall';
  phaseT = 0;
  liveT = 0;
  presnapT = 0;
  tick = 0;

  humans: [boolean, boolean];
  score: [number, number] = [0, 0];
  quarter = 1;          // 5 = overtime
  clock = QUARTER_SECS;
  offense: Team = 0;
  openingReceiver: Team = 0;
  los = 0;
  spotX = 0;
  down = 1;
  firstDownZ = 0;

  calls: [number | null, number | null] = [null, null];
  lastOffCall: [number, number] = [0, 0];
  lastDefCall: [number, number] = [0, 0];
  tend: [Tendency, Tendency] = [newTendency(), newTendency()];
  callT = 0;
  offPlay: OffPlay = OFF_PLAYS[0];
  defPlay: DefPlay = DEF_PLAYS[0];

  /** Per team: the player that team's human is steering this tick (-1 = none). */
  ctl: [number, number] = [-1, -1];
  /** Per team: the defender a human has selected, and whether he's taken him over. */
  sel: [number, number] = [-1, -1];
  active: [boolean, boolean] = [false, false];

  carrier = -1;
  handedOff = false;
  passThrown = false;
  ballOutAt = 0;      // liveT when the ball was handed off or caught
  turnover = false;   // the defense has the ball (interception return)
  /** The team the camera sits behind: the offense, or whoever took the ball off them. */
  camTeam: Team = 0;
  qbOutT = 0;         // how long the QB has been out of the pocket with the ball
  lastTackler = -1;
  /** The last play's headline, and who's celebrating (or sulking) until the next lineup. */
  result: PlayResult | null = null;
  private resultId = 0;
  private celebs = new Map<number, Anim>();
  whistleDefense: Team = 1;
  lateT = 0;
  lateHitDone = false;
  gameOver = false;
  /** What follows this play: a normal play call, an extra point, or a kickoff (from kickoffYard). */
  nextPlay: 'call' | 'xp' | 'kickoff' = 'call';
  kickoffYard = KICKOFF_YARD;
  /** This play (from its call to the next whistle's end) is a two-point try. */
  twoPt = false;
  // kicks
  kickInput: KickResult | null = null;
  kicked = false;
  kickAt = Infinity;
  kickLand: Vec = { x: 0, z: 0 };
  kickGood = false;
  kickMiss = '';
  returner = -1;
  // passing: the QB winding up (hold the button longer for a bullet)
  windup: { i: number; t: number; hold: number | null; cpuHold: number | null } | null = null;
  passPower = 0.5;
  passOpen = 0;       // how open the target was when the ball came out (yards to the nearest defender)
  msg = '';
  banner = '';
  private spyCache = { tick: -1, id: -1 };

  /** Team names for messages and the HUD. */
  names: [string, string];

  // ---- items and money
  cash: [number, number] = [START_CASH, START_CASH];
  held: [Held | null, Held | null] = [null, null];
  mines: Mine[] = [];
  smokes: Smoke[] = [];
  slicks: Slick[] = [];
  decoys: Decoy[] = [];
  guards: Guard[] = [];
  events: (GameEvent & { tick: number })[] = [];
  private eventId = 0;
  earn: Earn | null = null;
  private earnId = 0;
  /** Money earned during this play so far, paid out at the whistle. */
  private playEarn: { amt: [number, number]; why: [string[], string[]] } = { amt: [0, 0], why: [[], []] };
  /** The ball carrier was shot or blown up: how the splash should read. */
  private killEnd: '' | 'shot' | 'head' | 'blown' = '';

  constructor(humans: [boolean, boolean] = [true, false], names: [string, string] = [...TEAM_NAMES]) {
    this.humans = humans;
    this.names = names;
    this.players = [];
    for (const team of [0, 1] as Team[]) {
      for (const l of LAYOUT) {
        this.players.push({
          id: this.players.length, team, num: l.nums[team], offRole: l.off, defRole: l.def,
          role: l.off, group: GROUP[l.off],
          x: 0, z: 0, vx: 0, vz: 0, facing: 0, maxSpeed: SPEED[GROUP[l.off]], home: { x: 0, z: 0 },
          route: [], routeIdx: 0, assign: null, zone: null,
          blockTarget: -1, blockedBy: -1, blockT: 0, shedAt: 0, freed: false,
          stun: 0, tackleT: 0, handT: 0, pickT: 0, down: false, knock: 0, lunge: 0, lungeX: 0, lungeZ: 0, lungeHit: false, diving: false,
          jukeT: 0, jukeX: 0, jukeZ: 0, spinT: 0, moveCD: 0,
          throwT: 0, catchT: 0, kickT: 0, kneel: false, stamina: 1, winded: false, rest: 0, turbo: false, hist: [],
          out: '', mount: null, mountT: 0, mountAge: 0, shield: false, aimT: 0, aimAt: -1, dropCD: 0, gunT: 0,
          lassoT: 0, lassoAt: -1, tiedT: 0, tiedBy: -1, inGrease: false, fooled: -1, guarded: false,
        });
      }
    }
    this.ball = {
      state: 'spot', holder: -1, x: 0, y: 0.15, z: 0,
      sx: 0, sy: 0, sz: 0, tx: 0, ty: 0, tz: 0, t: 0, T: 1, apex: 0, target: -1, thrownTick: 0,
    };
    this.newGame();
  }

  /** A player leaves (the computer takes his team) or comes back. Safe at any moment. */
  setHuman(t: Team, on: boolean) {
    if (this.humans[t] === on) return;
    this.humans[t] = on;
    if (!on) {
      this.active[t] = false;
      if (this.phase === 'playcall' && this.calls[t] === null) this.calls[t] = this.cpuCall(t);
      if (this.phase === 'playcall') this.cpuShop(t);
    }
  }

  roster(): RosterEntry[] {
    return this.players.map((p) => ({ id: p.id, team: p.team, num: p.num }));
  }

  // ---------------------------------------------------------------- helpers the AI uses

  /** Which way a team is attacking: home goes +z in the first half, then they swap. */
  attackDir(team: Team): 1 | -1 {
    const base = team === 0 ? 1 : -1;
    return (this.quarter >= 3 ? -base : base) as 1 | -1;
  }

  get dir(): 1 | -1 {
    return this.attackDir(this.offense);
  }

  byRole(role: Role): PlayerState {
    return this.players.find((p) => p.role === role)!;
  }

  carrierP(): PlayerState | null {
    return this.carrier >= 0 ? this.players[this.carrier] : null;
  }

  /** Play-diagram spot → world position, for the current ball spot and direction. */
  toWorld(s: Spot, baseX = this.spotX): Vec {
    // the offense's right is world -x when driving toward +z
    return { x: clamp(baseX - s.x * this.dir, -FIELD_HALF_W + 1, FIELD_HALF_W - 1), z: this.los + s.d * this.dir };
  }

  history(p: PlayerState, ticksAgo: number): Vec {
    const n = p.hist.length / 2;
    const i = Math.max(0, n - 1 - ticksAgo);
    return n ? { x: p.hist[i * 2], z: p.hist[i * 2 + 1] } : p;
  }

  /** The QB has the ball on a pass play and hasn't thrown or crossed the line. */
  qbHoldingPass(): boolean {
    const c = this.carrierP();
    return !!c && c.role === 'QB' && c.team === this.offense && this.offPlay.kind === 'pass'
      && !this.passThrown && (c.z - this.los) * this.dir <= 0.5;
  }

  /** Kickoff, punt, field goal or extra point. */
  isKickPlay(): boolean {
    return KICKS.includes(this.offPlay.kind);
  }

  /** A kickoff or punt is in the air (or landed) and nobody has it yet. */
  kickLoose(): boolean {
    const k = this.offPlay.kind;
    return this.kicked && (k === 'kickoff' || k === 'punt') && !this.carrierP();
  }

  /** The team whose blockers are working: the ball carrier's, or the return team while a kick is in the air. */
  blockingTeam(): Team {
    const c = this.carrierP();
    if (c) return c.team;
    return this.kickLoose() ? other(this.offense) : this.offense;
  }

  /** A run play, QB still holding the ball for the handoff. */
  runPreHandoff(): boolean {
    const c = this.carrierP();
    return !!c && c.role === 'QB' && this.offPlay.kind === 'run' && !this.handedOff;
  }

  blockable(d: PlayerState): boolean {
    const blockTeam = this.blockingTeam();
    return d.team !== blockTeam && !d.freed && !d.down && d.stun <= 0;
  }

  /** Nearest opponent to `near` that nobody else is blocking yet. */
  nearestBlockable(near: Vec, me: PlayerState, maxD = 10): number {
    let best = -1, bestD = maxD;
    for (const d of this.players) {
      if (d.team === me.team || !this.blockable(d)) continue;
      const taken = this.players.some((o) => o !== me && o.blockTarget === d.id);
      if (taken) continue;
      const dd = Math.hypot(d.x - near.x, d.z - near.z);
      if (dd < bestD) { best = d.id; bestD = dd; }
    }
    return best;
  }

  /** The free cover man closest to the QB (see canSpy): he comes up if the QB scrambles out of the pocket. */
  spyId(): number {
    if (this.spyCache.tick === this.tick) return this.spyCache.id;
    const qb = this.byRole('QB');
    let best = -1, bestD = Infinity;
    for (const p of this.players) {
      if (p.team === this.offense || p.group === 'DL' || p.assign?.type === 'rush' || p.down || !canSpy(this, p)) continue;
      const d = Math.hypot(p.x - qb.x, p.z - qb.z);
      if (d < bestD) { best = p.id; bestD = d; }
    }
    this.spyCache = { tick: this.tick, id: best };
    return best;
  }

  // ---------------------------------------------------------------- game / drive / lineup

  private newGame() {
    this.score = [0, 0];
    this.quarter = 1;
    this.clock = QUARTER_SECS;
    this.gameOver = false;
    this.banner = '';
    this.cash = [START_CASH, START_CASH];
    this.held = [null, null];
    this.mines = [];
    this.smokes = [];
    this.earn = null;
    this.twoPt = false;
    this.openingReceiver = Math.random() < 0.5 ? 0 : 1;
    this.tend = [newTendency(), newTendency()];
    this.offense = other(this.openingReceiver); // the kicking team
    this.nextPlay = 'kickoff';
    this.kickoffYard = KICKOFF_YARD;
    this.startSpecial('kickoff');
  }

  /** Kickoffs and extra points skip the play call and line straight up. */
  private startSpecial(kind: 'kickoff' | 'xp') {
    this.msg = '';
    this.banner = '';
    this.spotX = 0;
    this.down = 1;
    if (kind === 'kickoff') {
      this.los = -this.dir * (GOAL_Z - this.kickoffYard);
      this.offPlay = KICKOFF_PLAY;
      this.defPlay = KICK_RETURN;
    } else {
      this.los = this.dir * (GOAL_Z - XP_YARD);
      this.offPlay = XP_PLAY;
      this.defPlay = FG_BLOCK;
    }
    this.firstDownZ = this.los + 10 * this.dir;
    this.nextPlay = 'call';
    this.lineUp();
    this.phase = 'presnap';
    this.presnapT = 0;
  }

  /** After a touchdown the scorers choose: kick the extra point, or go for two (a pass or run from the 2). */
  private startTryChoice() {
    this.phase = 'try';
    this.calls = [null, null];
    this.msg = '';
    this.banner = '';
    this.nextPlay = 'call';
  }

  private chooseTry(two: boolean) {
    if (!two) return this.startSpecial('xp');
    this.twoPt = true;
    this.los = this.dir * (GOAL_Z - TWO_PT_YARD);
    this.spotX = 0;
    this.down = 1;
    this.firstDownZ = this.dir * GOAL_Z;
    this.startPlaycall();
  }

  /** The computer goes for two late in the game when the math says so, and now and then for fun. */
  private cpuGoesForTwo(): boolean {
    const lead = this.score[this.offense] - this.score[other(this.offense)]; // the 6 is already on the board
    if (this.quarter >= 4 && (lead === -2 || lead === 1 || lead === -5)) return true;
    return Math.random() < 0.1;
  }

  /** 1st & 10 at the offense's own `yardLine`. */
  private resetDrive(yardLine = 25) {
    yardLine = clamp(yardLine, 1, 99);
    this.los = -this.dir * (GOAL_Z - yardLine);
    this.spotX = 0;
    this.down = 1;
    this.firstDownZ = this.los + 10 * this.dir;
  }

  private setFirstDown() {
    this.down = 1;
    this.firstDownZ = this.los + 10 * this.dir;
    if (this.firstDownZ * this.dir > GOAL_Z) this.firstDownZ = GOAL_Z * this.dir;
  }

  private startPlaycall() {
    this.phase = 'playcall';
    this.callT = PLAYCALL_SECS;
    this.calls = [null, null];
    this.msg = '';
    this.banner = '';
    for (const t of [0, 1] as Team[]) {
      if (this.humans[t]) continue;
      this.calls[t] = this.cpuCall(t);
      this.cpuShop(t);
    }
  }

  // ---------------------------------------------------------------- the shop

  /** Buy an item: only while plays are being called. It replaces whatever you held. */
  buy(t: Team, kind: ItemKind): boolean {
    if (this.phase !== 'playcall') return false;
    const def = ITEM_BY_KIND[kind];
    if (!def || this.cash[t] < def.price) return false;
    const h = this.held[t];
    if (h && h.kind === kind && h.uses >= (def.uses ?? 1)) return false; // you've already got a full one
    this.cash[t] -= def.price;
    this.held[t] = { kind, uses: def.uses ?? 1 };
    this.event({ k: 'buy', a: -1, b: -1, x: 0, z: 0, team: t, item: kind });
    return true;
  }

  /** The computer goes shopping now and then, more when it's flush. */
  private cpuShop(t: Team) {
    if (this.held[t] && Math.random() < 0.85) return; // hang on to what it has
    if (Math.random() < 0.4) return;
    const off = t === this.offense;
    const wants: [ItemKind, number][] = off
      ? [['gun', 0.6], ['lasso', 0.4], ['smoke', 1], ['mines', 0.7], ['grease', 0.5], ['decoys', 0.8], ['armor', 0.5],
        /* ['gloves', 0.8], (sticky gloves retired) */ ['guard', 0.8], ['bike', 0.8], ['pig', 0.8], ['skate', 0.7], ['piggy', 0.7]]
      : [['gun', 0.9], ['lasso', 0.9], ['smoke', 0.6], ['mines', 0.5], ['grease', 0.5], ['armor', 0.4], /* ['gloves', 0.6], */
        ['guard', 0.4], ['bike', 0.6], ['pig', 0.6]];
    const ok = wants.filter(([k]) => this.cash[t] >= ITEM_BY_KIND[k].price);
    if (!ok.length) return;
    this.buy(t, ok[pickWeighted(ok.map(([, w]) => w))][0]);
  }

  private event(e: Omit<GameEvent, 'id'>) {
    this.events.push({ ...e, id: ++this.eventId, tick: this.tick });
    if (this.events.length > 64) this.events.shift();
  }

  private pay(t: Team, amt: number, why: string) {
    if (amt <= 0) return;
    this.cash[t] += amt;
    this.playEarn.amt[t] += amt;
    this.playEarn.why[t].push(why);
  }

  // ---------------------------------------------------------------- using items

  /** The item button: whoever you're steering (or your selected defender) uses what you hold. */
  useItem(t: Team, p: PlayerState): boolean {
    const h = this.held[t];
    if (!h || this.phase !== 'live' || p.team !== t || p.down || p.out || p.knock > 0 || p.stun > 0 || p.lunge > 0
      || p.aimT > 0 || p.lassoT > 0 || p.tiedT > 0) return false;
    if (ITEM_BY_KIND[h.kind].passive) return false; // armour and gloves work on their own
    switch (h.kind) {
      case 'lasso': {
        // on defense it goes for whoever has the ball; on offense, the nearest man in front
        const c = this.carrierP();
        const target = c && c.team !== t
          ? (!c.down && !c.out && Math.hypot(c.x - p.x, c.z - p.z) <= LASSO_RANGE ? c : null)
          : this.gunTarget(p, LASSO_RANGE);
        if (!target) return false;
        p.lassoT = LASSO_DRAW;
        p.lassoAt = target.id;
        p.throwT = 0.45;
        p.facing = Math.atan2(target.x - p.x, target.z - p.z);
        this.event({ k: 'lasso', a: p.id, b: target.id, x: p.x, z: p.z });
        break;
      }
      case 'grease': {
        const x = p.x - Math.sin(p.facing) * 1.6, z = p.z - Math.cos(p.facing) * 1.6;
        this.slicks.push({ x, z, team: t });
        this.event({ k: 'grease', a: p.id, b: -1, x, z, team: t });
        break;
      }
      case 'decoys': {
        // only the man with the ball can split into fakes (not mid-handoff)
        if (p.id !== this.carrier || this.runPreHandoff()) return false;
        const fwd = this.attackDir(t);
        const sp = p.maxSpeed * TURBO_MULT;
        this.decoys = [];
        for (let i = 0; i < DECOYS; i++) {
          const ang = (i - (DECOYS - 1) / 2) * 1.1 + (Math.random() - 0.5) * 0.3 + (fwd > 0 ? 0 : Math.PI);
          this.decoys.push({ x: p.x + Math.sin(ang) * 0.6, z: p.z + Math.cos(ang) * 0.6, vx: Math.sin(ang) * sp, vz: Math.cos(ang) * sp, t: 0, team: t, of: p.id, alive: true });
        }
        // most of the computer's chasers go after a fake
        for (const d of this.players) {
          if (d.team === t || this.ctl[d.team] === d.id || Math.hypot(d.x - p.x, d.z - p.z) > 15) continue;
          d.fooled = Math.random() < DECOY_FOOL ? Math.floor(Math.random() * DECOYS) : -1;
        }
        this.event({ k: 'decoys', a: p.id, b: -1, x: p.x, z: p.z, team: t });
        break;
      }
      case 'guard': {
        const rx = Math.cos(p.facing), rz = -Math.sin(p.facing);
        const g: Guard = { x: p.x + rx * 1.3, z: p.z + rz * 1.3, vx: p.vx, vz: p.vz, facing: p.facing, team: t, of: p.id, target: -1, holdT: 0, done: new Set() };
        this.guards.push(g);
        this.event({ k: 'guard', a: p.id, b: -1, x: g.x, z: g.z, team: t });
        break;
      }
      case 'gun': {
        const target = this.gunTarget(p);
        if (!target) return false; // nobody to shoot: keep it
        p.aimT = GUN_DRAW;
        p.aimAt = target.id;
        p.facing = Math.atan2(target.x - p.x, target.z - p.z);
        break;
      }
      case 'smoke':
        this.smokes.push({ x: p.x, z: p.z, team: t, age: 0 });
        this.event({ k: 'pop', a: p.id, b: -1, x: p.x, z: p.z, team: t });
        break;
      case 'mines': {
        if (p.dropCD > 0) return false;
        const x = p.x - Math.sin(p.facing) * 0.9, z = p.z - Math.cos(p.facing) * 0.9;
        this.mines.push({ x, z, team: t, armT: MINE_ARM, sleep: false });
        if (this.mines.length > MINES_MAX) this.mines.shift();
        p.dropCD = MINE_GAP;
        this.event({ k: 'drop', a: p.id, b: -1, x, z, team: t });
        break;
      }
      default: {
        if (p.mount || !isMount(h.kind)) return false;
        const m = MOUNTS[h.kind];
        Object.assign(p, { mount: h.kind, mountT: m.time, mountAge: 0, shield: m.shield, jukeT: 0, spinT: 0 });
        this.event({ k: 'mount', a: p.id, b: -1, x: p.x, z: p.z, item: h.kind });
      }
    }
    if (--h.uses <= 0) this.held[t] = null;
    return true;
  }

  /** Auto-aim: the nearest man in front of him, or anyone close if nobody is. The ball carrier
   *  and the man a pass is going to count as much closer, so that's who he shoots. */
  private gunTarget(p: PlayerState, range = GUN_RANGE): PlayerState | null {
    let best: PlayerState | null = null, bestS = Infinity;
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
    for (const o of this.players) {
      if (o.team === p.team || o.down || o.out) continue;
      const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
      if (d > range || d < 0.01) continue;
      const ang = Math.acos(clamp((dx * fx + dz * fz) / d, -1, 1));
      if (ang > GUN_CONE && d > 10) continue;
      let sc = d * (ang > GUN_CONE ? 2 : 1);
      if (o.id === this.carrier || (this.ball.state === 'air' && this.passThrown && o.id === this.ball.target)) sc *= 0.35;
      if (sc < bestS) { best = o; bestS = sc; }
    }
    return best;
  }

  private fire(p: PlayerState) {
    let t: PlayerState | null = this.players[p.aimAt] ?? null;
    p.aimT = 0;
    p.aimAt = -1;
    // the gun never misses. If the shot can't go off (he was knocked down while drawing, or his man
    // went down and there's nobody else to aim at), he keeps the gun.
    const refund = () => { if (!this.held[p.team]) this.held[p.team] = { kind: 'gun', uses: 1 }; };
    if (p.down || p.out) return refund();
    if (!t || t.down || t.out || Math.hypot(t.x - p.x, t.z - p.z) > GUN_RANGE + 4) t = this.gunTarget(p);
    if (!t) return refund();
    p.facing = Math.atan2(t.x - p.x, t.z - p.z);
    p.gunT = 0.4;
    if (this.armorSaves(t)) {
      this.event({ k: 'ping', a: p.id, b: t.id, x: t.x, z: t.z });
      return;
    }
    const head = Math.random() < GUN_HEADSHOT;
    this.event({ k: 'shot', a: p.id, b: t.id, x: t.x, z: t.z, ...(head ? { head: 1 as const } : {}) });
    this.kill(t, head ? 'head' : 'shot', p.x, p.z);
  }

  /** Shot or blown up: flung away from it, and out for the rest of the play. */
  private kill(v: PlayerState, how: 'shot' | 'head' | 'blown', fx: number, fz: number) {
    const dx = v.x - fx, dz = v.z - fz, d = Math.hypot(dx, dz) || 1;
    const push = how === 'blown' ? 10 : 6.5;
    if (v.mount) this.dismount(v);
    Object.assign(v, {
      out: how, down: true, vx: (dx / d) * push, vz: (dz / d) * push, shield: false, aimT: 0, aimAt: -1,
      lunge: 0, diving: false, jukeT: 0, spinT: 0, pickT: 0, tackleT: 0, stun: 0, blockTarget: -1, blockedBy: -1,
    });
    v.facing = Math.atan2(-dx, -dz); // he lands on his back, feet toward whatever got him
    // no money for the kill itself (the gun can't really miss): only what the play ends in pays
    for (const t of [0, 1] as Team[]) if (this.sel[t] === v.id) this.switchPlayer(t);
    if (v.id !== this.carrier || this.phase !== 'live') return;
    this.killEnd = how;
    const gained = Math.round((v.z - this.los) * this.dir);
    const sack = v.role === 'QB' && v.team === this.offense && !this.passThrown && !this.turnover && (v.z - this.los) * this.dir < 0;
    const text = how === 'head' ? 'HEADSHOT!' : how === 'blown' ? 'BLOWN UP!' : 'SHOT DOWN!';
    this.endPlay(`${text}  ${this.gainText(gained)}`, this.downedAt(v, { kind: 'spot', z: v.z, x: v.x }), sack);
  }

  private dismount(p: PlayerState) {
    if (!p.mount) return;
    this.event({ k: 'dismount', a: p.id, b: -1, x: p.x, z: p.z, item: p.mount });
    p.mount = null;
    p.shield = false;
  }

  /** Body armour: worn by your ball carrier, or on defense your selected man (a computer defense: whoever's hit first). */
  private armorSaves(v: PlayerState): boolean {
    const h = this.held[v.team];
    if (h?.kind !== 'armor') return false;
    const c = this.carrierP();
    const wearer = c && c.team === v.team ? c.id : this.humans[v.team] ? this.sel[v.team] : v.id;
    if (wearer !== v.id) return false;
    this.held[v.team] = null;
    return true;
  }

  /** The lasso lands (or misses): roped, yanked toward the thrower, can't move for a bit. */
  private rope(p: PlayerState) {
    const t = this.players[p.lassoAt];
    p.lassoT = 0;
    p.lassoAt = -1;
    if (!t || p.down || p.out) return;
    const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz) || 1;
    if (t.down || t.out || d > LASSO_RANGE + 3 || Math.random() > LASSO_HIT) {
      this.event({ k: 'ropeMiss', a: p.id, b: t.id, x: t.x, z: t.z });
      return;
    }
    if (t.mount) this.dismount(t);
    const pull = Math.min(LASSO_PULL, d - 1);
    Object.assign(t, { tiedT: LASSO_TIE, tiedBy: p.id, vx: (dx / d) * pull * 3, vz: (dz / d) * pull * 3, lunge: 0, jukeT: 0, spinT: 0, pickT: 0, aimT: 0, lassoT: 0 });
    if (this.windup && t.id === this.carrier) this.windup = null; // roped mid-throw: no throw
    this.event({ k: 'rope', a: p.id, b: t.id, x: t.x, z: t.z });
  }

  /** In the other team's grease? */
  private greasy(p: PlayerState): boolean {
    for (const s of this.slicks) if (s.team !== p.team && Math.hypot(p.x - s.x, p.z - s.z) < GREASE_R) return true;
    return false;
  }

  /** A computer defender fooled by a decoy chases that instead of the real ball carrier. */
  chaseTarget(p: PlayerState): Decoy | null {
    if (p.fooled < 0) return null;
    const d = this.decoys[p.fooled];
    return d && d.alive ? d : null;
  }

  /** Decoys run off and pop when somebody touches them or their time's up; bodyguards block. */
  private updateExtras(dt: number) {
    for (const p of this.players) p.guarded = false;
    const fwdOf = (t: Team) => this.attackDir(t);
    for (const [i, d] of this.decoys.entries()) {
      if (!d.alive) continue;
      d.t += dt;
      // bend upfield, and off the sidelines
      const fwd = fwdOf(d.team), sp = Math.hypot(d.vx, d.vz);
      let wx = d.vx / sp, wz = d.vz / sp;
      wz += fwd * dt * 0.8;
      if (Math.abs(d.x) > FIELD_HALF_W - 3) wx -= Math.sign(d.x) * dt * 3;
      const l = Math.hypot(wx, wz);
      d.vx = (wx / l) * sp; d.vz = (wz / l) * sp;
      d.x += d.vx * dt; d.z += d.vz * dt;
      const tagged = d.t > 0.5 && this.players.some((p) => p.team !== d.team && !p.down && p.blockedBy < 0 && Math.hypot(p.x - d.x, p.z - d.z) < 1.0);
      if (tagged || d.t > DECOY_LIFE || Math.abs(d.z) > END_Z || Math.abs(d.x) > FIELD_HALF_W + 2) {
        d.alive = false;
        this.event({ k: 'poof', a: -1, b: -1, x: d.x, z: d.z, team: d.team });
        for (const p of this.players) if (p.fooled === i) p.fooled = -1;
      }
    }
    for (const g of this.guards) {
      const me = this.players[g.of];
      let tg = g.target >= 0 ? this.players[g.target] : null;
      if (tg && (tg.down || tg.out || g.holdT >= GUARD_HOLD)) { if (tg) g.done.add(tg.id); tg = null; g.target = -1; g.holdT = 0; }
      if (!tg && !me.down && !me.out) {
        // the nearest threat to the man he's guarding that he hasn't already dealt with
        let best = -1, bd = 12;
        for (const o of this.players) {
          if (o.team === g.team || o.down || o.out || g.done.has(o.id) || this.guards.some((x) => x !== g && x.target === o.id)) continue;
          const d = Math.hypot(o.x - me.x, o.z - me.z);
          if (d < bd) { best = o.id; bd = d; }
        }
        g.target = best;
        tg = best >= 0 ? this.players[best] : null;
      }
      let tx: number, tz: number;
      if (tg) {
        // get between him and the man I'm guarding, then drive him off
        const dx = me.x - tg.x, dz = me.z - tg.z, l = Math.hypot(dx, dz) || 1;
        const close = Math.hypot(tg.x - g.x, tg.z - g.z) < 1.2;
        tx = close ? tg.x : tg.x + (dx / l) * 0.9;
        tz = close ? tg.z : tg.z + (dz / l) * 0.9;
        if (close) { g.holdT += dt; tg.guarded = true; }
      } else {
        const fwd = fwdOf(g.team);
        tx = me.x + Math.cos(me.facing) * 1.4; tz = me.z + fwd * 1.5;
      }
      const dx = tx - g.x, dz = tz - g.z, d = Math.hypot(dx, dz);
      const s = d < 0.1 ? 0 : GUARD_SPEED * Math.min(1, d / 0.8);
      let dvx = (d ? (dx / d) * s : 0) - g.vx, dvz = (d ? (dz / d) * s : 0) - g.vz;
      const dv = Math.hypot(dvx, dvz), a = ACCEL * 1.3 * dt;
      if (dv > a) { dvx *= a / dv; dvz *= a / dv; }
      g.vx += dvx; g.vz += dvz;
      g.x += g.vx * dt; g.z += g.vz * dt;
      if (Math.hypot(g.vx, g.vz) > 0.6) g.facing = Math.atan2(g.vx, g.vz);
      // he's a big man: bodies bounce off him
      for (const o of this.players) {
        if (o.down) continue;
        const ox = o.x - g.x, oz = o.z - g.z, od = Math.hypot(ox, oz);
        if (od > 0.01 && od < PLAYER_R * 2.2) { const push = PLAYER_R * 2.2 - od; o.x += (ox / od) * push; o.z += (oz / od) * push; }
      }
    }
  }

  /** A computer-run player inside the other team's smoke can't see a thing: he wanders. */
  lostInSmoke(p: PlayerState): boolean {
    if (p.id === this.carrier || this.ctl[p.team] === p.id) return false;
    for (const s of this.smokes) {
      if (s.team === p.team) continue;
      if (Math.hypot(p.x - s.x, p.z - s.z) < smokeRadius(s.age)) return true;
    }
    return false;
  }

  private wander(p: PlayerState): Vec {
    const k = Math.floor(this.liveT / 0.9 + p.id * 0.37);
    const h = Math.sin(k * 12.9898 + p.id * 78.233) * 43758.5453;
    const ang = (h - Math.floor(h)) * Math.PI * 2;
    const s = p.maxSpeed * 0.35;
    return { x: Math.sin(ang) * s, z: Math.cos(ang) * s };
  }

  /** Gun aims, mines, mounts and smoke: once a tick while the ball's live. */
  private updateItems(dt: number) {
    for (const p of this.players) {
      if (p.aimT > 0 && this.phase === 'live') {
        p.aimT -= dt;
        if (p.aimT <= 0) this.fire(p);
      }
      if (p.lassoT > 0 && this.phase === 'live') {
        p.lassoT -= dt;
        if (p.lassoT <= 0) this.rope(p);
      }
    }
    for (let i = 0; i < this.mines.length && this.phase === 'live'; i++) {
      const m = this.mines[i];
      if (m.armT > 0) { m.armT -= dt; continue; }
      if (m.sleep) {
        // something was standing on it at the snap: it wakes up once they've moved off
        m.sleep = this.players.some((p) => !p.down && Math.hypot(p.x - m.x, p.z - m.z) < 1.5);
        continue;
      }
      const hit = this.players.some((p) => p.team !== m.team && !p.down && Math.hypot(p.x - m.x, p.z - m.z) < MINE_TRIGGER);
      if (!hit) continue;
      this.mines.splice(i--, 1);
      this.event({ k: 'boom', a: -1, b: -1, x: m.x, z: m.z, team: m.team });
      const caught = this.players
        .filter((p) => p.team !== m.team && !p.down && Math.hypot(p.x - m.x, p.z - m.z) < MINE_BLAST)
        .sort((a, b) => (a.id === this.carrier ? 1 : 0) - (b.id === this.carrier ? 1 : 0)); // the carrier last: he ends the play
      for (const p of caught) {
        if (this.armorSaves(p)) {
          this.event({ k: 'ping', a: -1, b: p.id, x: p.x, z: p.z });
          p.stun = Math.max(p.stun, 0.6);
          continue;
        }
        this.kill(p, 'blown', m.x, m.z);
      }
    }
  }

  /** Mount timers run on through the whistle so riders hop off on their own. */
  private updateMounts(dt: number) {
    for (const p of this.players) {
      p.dropCD = Math.max(0, p.dropCD - dt);
      p.gunT = Math.max(0, p.gunT - dt);
      p.tiedT = Math.max(0, p.tiedT - dt);
      if (!p.mount) continue;
      p.mountAge += dt;
      p.mountT -= dt;
      if (p.mountT <= 0 || p.down) this.dismount(p);
    }
    for (const s of this.smokes) s.age += dt;
    this.smokes = this.smokes.filter((s) => s.age < SMOKE_LIFE);
  }

  /** The computer uses what it bought when the moment looks right. */
  private cpuItems() {
    if (this.tick % 3) return;
    for (const t of [0, 1] as Team[]) {
      const h = this.held[t];
      if (this.humans[t] || !h || this.phase !== 'live') continue;
      const c = this.carrierP();
      if (!c) {
        // a pass coming down: shoot the receiver just before it gets there
        const b = this.ball;
        if (h.kind === 'gun' && b.state === 'air' && this.passThrown && t !== this.offense && b.T - b.t < 0.75 && b.target >= 0) {
          const r = this.players[b.target];
          const shooter = this.nearestOf(t, r, 18);
          if (shooter && !r.down && Math.random() < 0.6) this.useItem(t, shooter);
        }
        continue;
      }
      if (this.isKickPlay() && !this.turnover) continue;
      const fwd = this.attackDir(c.team);
      const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.z - b.z);
      if (c.team === t) {
        const past = (c.z - this.los) * fwd;
        const threats = this.players.filter((o) => o.team !== t && !o.down && dist(o, c) < 6);
        switch (h.kind) {
          case 'gun': {
            const near = threats.find((o) => dist(o, c) < 3.5 && o.blockedBy < 0);
            if (near && Math.random() < 0.5) this.useItem(t, c);
            break;
          }
          case 'smoke':
            if (threats.length >= 2 && Math.random() < 0.3) this.useItem(t, c);
            break;
          case 'mines':
            if (threats.some((o) => (o.z - c.z) * fwd < 0 && dist(o, c) < 5)) this.useItem(t, c);
            break;
          case 'lasso':
            if (threats.some((o) => dist(o, c) < 5 && o.blockedBy < 0) && Math.random() < 0.4) this.useItem(t, c);
            break;
          case 'grease':
            if (threats.some((o) => (o.z - c.z) * fwd < 0 && dist(o, c) < 4)) this.useItem(t, c);
            break;
          case 'decoys':
            if (past > 0 && threats.length >= 1 && Math.random() < 0.3) this.useItem(t, c);
            break;
          case 'guard':
            if (!this.qbHoldingPass() && !this.runPreHandoff() && threats.length >= 1 && Math.random() < 0.3) this.useItem(t, c);
            break;
          case 'armor': case 'gloves':
            break;
          default:
            if (!this.qbHoldingPass() && !this.runPreHandoff() && past > 1 && !c.mount && Math.random() < 0.25) this.useItem(t, c);
        }
      } else {
        const user = this.nearestOf(t, c, 30);
        if (!user) continue;
        const past = (c.z - this.los) * fwd;
        const loose = !this.players.some((o) => o.team === t && !o.down && dist(o, c) < 4);
        switch (h.kind) {
          case 'gun':
            if ((past > 6 && loose && dist(user, c) < 15 && Math.random() < 0.4) || (this.qbHoldingPass() && this.liveT > 2.2 && Math.random() < 0.04)) {
              this.useItem(t, user);
            }
            break;
          case 'smoke':
            // pop it in the pocket: the blockers lose their men
            if (this.qbHoldingPass() && this.liveT > 1.0 && dist(user, c) < 5 && Math.random() < 0.15) this.useItem(t, user);
            break;
          case 'mines':
            if (dist(user, c) < 8 && Math.random() < 0.1) this.useItem(t, user);
            break;
          case 'lasso':
            if (((past > 2 && loose) || this.qbHoldingPass()) && dist(user, c) < LASSO_RANGE - 2 && dist(user, c) > 3 && Math.random() < 0.3) this.useItem(t, user);
            break;
          case 'grease':
            // drop it where he's about to run
            if (dist(user, c) < 6 && (c.z - user.z) * fwd < 0 && Math.random() < 0.2) this.useItem(t, user);
            break;
          case 'guard':
            if (dist(user, c) < 10 && Math.random() < 0.1) this.useItem(t, user);
            break;
          case 'decoys': case 'armor': case 'gloves':
            break;
          default:
            if (past > 3 && loose && dist(user, c) > 4 && !user.mount && Math.random() < 0.3) this.useItem(t, user);
        }
      }
    }
  }

  /** The closest man on `team` to `to`, on his feet, within `maxD`. */
  private nearestOf(team: Team, to: Vec, maxD: number): PlayerState | null {
    let best: PlayerState | null = null, bd = maxD;
    for (const p of this.players) {
      if (p.team !== team || p.down || p.out || p.stun > 0 || p.knock > 0) continue;
      const d = Math.hypot(p.x - to.x, p.z - to.z);
      if (d < bd) { best = p; bd = d; }
    }
    return best;
  }

  /** Blocking for a ball carrier in the open: the nearest threat to him that I can get to. */
  escortTarget(me: PlayerState, c: PlayerState): number {
    let best = -1, bestS = Infinity;
    for (const d of this.players) {
      if (d.team === me.team || !this.blockable(d)) continue;
      if (this.players.some((o) => o !== me && o.team === me.team && o.blockTarget === d.id)) continue;
      const toC = Math.hypot(d.x - c.x, d.z - c.z), toMe = Math.hypot(d.x - me.x, d.z - me.z);
      if (toC > 22 || toMe > 16) continue;
      const sc = toC + toMe * 0.8;
      if (sc < bestS) { best = d.id; bestS = sc; }
    }
    return best;
  }

  private cpuCall(team: Team): number {
    const toGo = (this.firstDownZ - this.los) * this.dir;
    const toGoal = GOAL_Z - this.los * this.dir;
    if (team === this.offense) {
      const kick = this.twoPt ? null : this.cpuFourthDown(toGo, toGoal);
      if (kick !== null) return kick;
      const runChance = toGo <= 2 ? 0.6 : toGo >= 8 ? 0.2 : 0.4;
      const kind = Math.random() < runChance ? 'run' : 'pass';
      // the Hail Mary only when it's long yardage or the half is running out
      const desperate = toGo >= 15 || (this.clock < 15 && (this.quarter === 2 || this.quarter === 4));
      const options = OFF_PLAYS.map((p, i) => (p.kind === kind && (p.name !== 'HAIL MARY' || desperate) ? i : -1)).filter((i) => i >= 0);
      return options[Math.floor(Math.random() * options.length)];
    }
    // MAN, ZONE, BLITZ, GOAL LINE, PRESS MAN, 3 DEEP, CORNER BLITZ, PREVENT
    if (toGoal <= 5) return Math.random() < 0.7 ? 3 : 2;
    if (toGo <= 2) return pickWeighted(this.readOffense([0.2, 0.05, 0.2, 0.3, 0.15, 0, 0.1, 0]));
    if (toGo >= 8) return pickWeighted(this.readOffense([0.15, 0.25, 0.1, 0, 0.1, 0.25, 0.05, 0.1]));
    return pickWeighted(this.readOffense([0.2, 0.2, 0.15, 0, 0.15, 0.15, 0.15, 0]));
  }

  /** Lean the computer's defensive call against what this offense keeps doing:
   *  run-stoppers against a running team, deep help against bombs, press and man against short stuff,
   *  and keep a corner on its favourite receiver. Kicks in over the first few plays. */
  private readOffense(w: number[]): number[] {
    const t = this.tend[this.offense];
    const conf = Math.min(1, t.n / 6) * TEND_STRENGTH;
    if (conf <= 0) return w;
    // MAN, ZONE, BLITZ, GOAL LINE, PRESS MAN, 3 DEEP, CORNER BLITZ, PREVENT
    const runFit = [0.8, 0.6, 1.6, 1.6, 0.9, 0.4, 1.4, 0.2];
    const deepFit = [0.9, 1.2, 0.5, 0.2, 0.6, 1.7, 0.5, 1.6];
    const shortFit = [1.3, 1.1, 1.0, 0.5, 1.5, 0.7, 1.0, 0.4];
    const deep = t.passes >= 3 ? t.deep : 0.3;
    let fav: OffRole | null = null;
    if (t.passes >= 3) {
      const sum = Object.values(t.to).reduce((a, b) => a + b, 0);
      for (const [role, c] of Object.entries(t.to) as [OffRole, number][]) if (c > sum * 0.5) fav = role;
    }
    return w.map((x, i) => {
      let f = t.run * runFit[i] + (1 - t.run) * (deep * deepFit[i] + (1 - deep) * shortFit[i]);
      if (fav === 'WR2' && i === 6) f *= 0.4;                    // corner blitz leaves WR2 on a linebacker
      if ((fav === 'WR1' || fav === 'WR2') && i === 4) f *= 1.4; // press man jams him at the line
      if (fav === 'RB' && (i === 0 || i === 6)) f *= 1.3;        // a linebacker on the back
      return x * f ** conf;
    });
  }

  /** The computer's kicking decisions: punt, field goal, or go for it. Null = run a normal play. */
  private cpuFourthDown(toGo: number, toGoal: number): number | null {
    const fgDist = toGoal + 10 + 7;
    const lead = this.score[this.offense] - this.score[other(this.offense)];
    const halfEnding = (this.quarter === 2 || this.quarter === 4) && this.clock <= 12;
    // the clock's about to run out: kick it if it helps
    if (halfEnding && fgDist <= 52 && (this.quarter === 2 || (lead <= 0 && lead >= -3))) return FG_IDX;
    if (this.down < 4) return null;
    const desperate = this.quarter >= 4 && this.clock < 75 && lead < 0 && (lead < -3 || fgDist > 50);
    if (desperate) return null;
    if (fgDist <= 47) return toGo <= 1 && toGoal <= 5 && Math.random() < 0.5 ? null : FG_IDX;
    if (toGo <= 1 && toGoal <= 60) return null;
    if (toGo <= 3 && toGoal <= 40) return null; // too far to kick, too close to punt
    return PUNT_IDX;
  }

  /** A two-point try is a pass or a run: no kicks. */
  private tryPlayOk(idx: number): boolean {
    const k = OFF_PLAYS[idx]?.kind;
    return k === 'pass' || k === 'run';
  }

  private finishPlaycall() {
    const off = this.offense, def = other(off);
    let offIdx = this.calls[off] ?? this.lastOffCall[off];
    if (this.twoPt && !this.tryPlayOk(offIdx)) offIdx = this.cpuCall(off); // the play clock ran out on a kick call
    const defIdx = this.calls[def] ?? this.lastDefCall[def];
    this.lastOffCall[off] = offIdx;
    this.lastDefCall[def] = defIdx;
    this.offPlay = OFF_PLAYS[offIdx];
    this.defPlay = DEF_PLAYS[defIdx];
    const kind = this.offPlay.kind;
    if (kind === 'run' || kind === 'pass') {
      const t = this.tend[off];
      t.n++;
      t.run += ((kind === 'run' ? 1 : 0) - t.run) * 0.2;
    }
    // the defense sees the kicking team come out and sends its kick unit on
    if (this.offPlay.kind === 'punt') this.defPlay = PUNT_RETURN;
    if (this.offPlay.kind === 'fg') this.defPlay = FG_BLOCK;
    this.lineUp();
    this.phase = 'presnap';
    this.presnapT = 0;
  }

  private lineUp() {
    this.carrier = -1;
    this.ctl = [-1, -1];
    this.active = [false, false];
    this.handedOff = this.offPlay.kind === 'run' && !this.offPlay.handoff; // a QB run: nothing to hand off
    this.passThrown = false;
    this.turnover = false;
    this.camTeam = this.offense;
    this.lastTackler = -1;
    this.result = null;
    this.celebs.clear();
    this.qbOutT = 0;
    this.lateT = 0;
    this.lateHitDone = false;
    this.kickInput = null;
    this.kicked = false;
    this.kickAt = Infinity;
    this.returner = -1;
    this.windup = null;
    const off = this.offPlay, def = this.defPlay;
    // kick returners line up deeper for a kickoff from further back
    const yard = GOAL_Z + this.los * this.dir;
    const kickShift = off.kind === 'kickoff' ? KICKOFF_YARD - yard : 0;
    for (const p of this.players) {
      const onOffense = p.team === this.offense;
      p.role = onOffense ? p.offRole : p.defRole;
      p.group = GROUP[p.role];
      p.maxSpeed = SPEED[p.group];
    }
    for (const p of this.players) {
      let w: Vec;
      if (p.team === this.offense) {
        w = this.toWorld(off.formation[p.role as OffRole]);
      } else {
        const f = def.formation[p.role as DefRole];
        w = f.alignTo ? this.toWorld(f, this.toWorld(off.formation[f.alignTo]).x) : this.toWorld({ x: f.x, d: f.d + kickShift });
        // punt returners stay on the field, however short the field is
        if (def === PUNT_RETURN && w.z * this.dir > GOAL_Z - 3) w.z = this.dir * (GOAL_Z - (p.role === 'DB1' ? 3 : 12));
      }
      Object.assign(p, {
        x: w.x, z: w.z, vx: 0, vz: 0, home: w,
        facing: p.team === this.offense ? (this.dir > 0 ? 0 : Math.PI) : (this.dir > 0 ? Math.PI : 0),
        route: [], routeIdx: 0, assign: null, zone: null,
        blockTarget: -1, blockedBy: -1, blockT: 0, shedAt: 0, freed: false,
        stun: 0, tackleT: 0, handT: 0, pickT: 0, down: false, knock: 0, lunge: 0, lungeHit: false, diving: false,
        jukeT: 0, spinT: 0, moveCD: 0, throwT: 0, catchT: 0, kickT: 0, kneel: false, stamina: 1, winded: false, rest: 0, turbo: false,
        out: '', mount: null, mountT: 0, mountAge: 0, shield: false, aimT: 0, aimAt: -1, dropCD: 0, gunT: 0,
          lassoT: 0, lassoAt: -1, tiedT: 0, tiedBy: -1, inGrease: false, fooled: -1, guarded: false,
      });
      p.hist.length = 0;
    }
    this.smokes = [];
    this.slicks = [];
    this.decoys = [];
    this.guards = [];
    this.killEnd = '';
    this.playEarn = { amt: [0, 0], why: [[], []] };
    // a human on defense starts with the middle linebacker selected
    const defTeam = other(this.offense);
    this.sel = [-1, -1];
    this.sel[defTeam] = this.humans[defTeam] && off.kind !== 'kickoff' ? this.byRole('LB1').id : -1;
    Object.assign(this.ball, { state: 'spot', holder: -1, x: this.spotX, y: off.kind === 'kickoff' ? 0.3 : 0.15, z: this.los, target: -1 });
  }

  /** The play clock ran out: back 5 yards (or half the distance to the goal), same down, line up again. */
  private delayOfGame() {
    const room = GOAL_Z + this.los * this.dir; // yards back to the offense's own goal line
    const back = Math.min(5, room / 2, Math.max(0, room - 1)); // never inside the 1
    this.los -= this.dir * back;
    this.lineUp();
    this.presnapT = 0;
    this.msg = back < 5 ? 'DELAY OF GAME  ·  HALF THE DISTANCE' : 'DELAY OF GAME  ·  5 YARDS';
  }

  private startPlay() {
    this.phase = 'live';
    if (this.msg.startsWith('DELAY OF GAME')) this.msg = '';
    this.liveT = 0;
    for (const m of this.mines) m.sleep = this.players.some((p) => Math.hypot(p.x - m.x, p.z - m.z) < 1.3);
    const off = this.offPlay;
    for (const p of this.players) {
      if (p.team === this.offense) {
        const route = off.routes[p.role as OffRole];
        // routes stop a yard inside the back of the end zone: a catch past it is out of bounds
        if (route) p.route = route.map((s) => { const w = this.toWorld(s); return { x: w.x, z: clamp(w.z, -END_Z + 1, END_Z - 1) }; });
      } else {
        const a = this.defPlay.assign[p.role as DefRole];
        p.assign = a;
        // a radius-0 zone is "hold where you lined up" (kick units)
        if (a.type === 'zone') p.zone = a.r === 0 ? { x: p.home.x, z: p.home.z } : this.toWorld(a.at);
      }
    }
    if (off.kind === 'kickoff') return; // no snap: the kicker runs up to the tee
    const pair = (o: Role, d: Role) => { this.byRole(o).blockTarget = this.byRole(d).id; };
    pair('LG', 'DL1'); pair('C', 'DL2'); pair('RG', 'DL3');
    if (off.kind === 'fg' || off.kind === 'xp') { pair('WR1', 'LB1'); pair('WR2', 'LB2'); }
    for (const [o, d] of Object.entries(off.blocks ?? {})) pair(o as Role, d as Role);
    for (const d of this.players) {
      if (d.team === this.offense) continue;
      const run = off.kind === 'run';
      d.shedAt = d.group === 'DL' ? (run ? rand(2.0, 3.4) : rand(1.8, 4.0)) : rand(0.6, 1.5);
    }
    // snap: the ball flies from the centre to the QB (or the punter, or the holder)
    const to = off.kind === 'fg' || off.kind === 'xp' ? this.byRole('RB') : this.byRole('QB');
    const T = off.kind === 'punt' ? 0.55 : off.kind === 'pass' || off.kind === 'run' ? SNAP_TIME : 0.45;
    this.launch(this.ball.x, 0.3, this.ball.z, to.x, 1.2, to.z, T, 0.4, to.id);
    this.ball.state = 'snap';
  }

  private launch(sx: number, sy: number, sz: number, tx: number, ty: number, tz: number, T: number, apex: number, target: number) {
    Object.assign(this.ball, { state: 'air', holder: -1, sx, sy, sz, tx, ty, tz, t: 0, T, apex, target, thrownTick: this.tick });
  }

  // ---------------------------------------------------------------- tick

  step(inputs: (Input | null)[]) {
    this.tick++;
    const dt = DT;
    for (const p of this.players) {
      p.hist.push(p.x, p.z);
      if (p.hist.length > HIST_LEN * 2) p.hist.splice(0, 2);
      p.throwT = Math.max(0, p.throwT - dt);
      p.catchT = Math.max(0, p.catchT - dt);
      p.kickT = Math.max(0, p.kickT - dt);
      p.stun = Math.max(0, p.stun - dt);
      p.tackleT = Math.max(0, p.tackleT - dt);
      p.handT = Math.max(0, p.handT - dt);
      p.pickT = Math.max(0, p.pickT - dt);
      p.knock = Math.max(0, p.knock - dt);
      p.jukeT = Math.max(0, p.jukeT - dt);
      p.spinT = Math.max(0, p.spinT - dt);
      p.moveCD = Math.max(0, p.moveCD - dt);
      if (p.lunge > 0) {
        p.lunge = Math.max(0, p.lunge - dt);
        if (p.lunge === 0 && !p.lungeHit && !p.diving) p.stun = 0.6; // whiffed: sprawled on the turf
      }
    }

    switch (this.phase) {
      case 'try': {
        // 0 = extra point, 1 = go for two
        const off = this.offense;
        if (!this.humans[off]) { this.chooseTry(this.cpuGoesForTwo()); break; }
        const c = inputs[off]?.call;
        if (c === 0 || c === 1) this.chooseTry(c === 1);
        break;
      }
      case 'playcall': {
        this.callT -= dt;
        for (const t of [0, 1] as Team[]) {
          const c = inputs[t]?.call;
          const max = t === this.offense ? OFF_PLAYS.length : DEF_PLAYS.length;
          const ok = c != null && c >= 0 && c < max && !(this.twoPt && t === this.offense && !this.tryPlayOk(c));
          if (this.calls[t] === null && ok) this.calls[t] = c;
          const b = inputs[t]?.buy;
          if (this.humans[t] && b) this.buy(t, b);
        }
        if ((this.calls[0] !== null && this.calls[1] !== null) || (PLAYCALL_CLOCK && this.callT <= 0)) this.finishPlaycall();
        break;
      }
      case 'presnap': {
        this.presnapT += dt;
        const off = this.offense, def = other(off);
        if (this.humans[def] && inputs[def]?.press.has('switch')) this.switchPlayer(def);
        if (this.humans[off] && this.presnapT > PLAY_CLOCK) { this.delayOfGame(); break; }
        if (this.isKickPlay()) {
          // a kick goes once the kicker has run his meter
          const k = this.humans[off] ? inputs[off]?.kick : this.presnapT >= CPU_SNAP_DELAY + 0.6 ? this.cpuKick() : null;
          if (k) {
            this.kickInput = {
              aim: clamp(Number(k.aim) || 0, -1, 1), power: clamp(Number(k.power) || 0, 0, 1), acc: clamp(Number(k.acc) || 0, -1, 1),
            };
            this.startPlay();
          }
          break;
        }
        const snap = this.humans[off] ? !!inputs[off]?.press.has('snap') : this.presnapT >= CPU_SNAP_DELAY;
        if (snap) this.startPlay();
        break;
      }
      case 'live':
        this.liveT += dt;
        if (this.quarter <= 4 && !this.twoPt) this.clock = Math.max(0, this.clock - dt); // the try is untimed
        this.humanPresses(inputs);
        this.cpuItems();
        this.updateWindup(inputs);
        break;
      case 'whistle':
        this.phaseT -= dt;
        this.lateT = Math.max(0, this.lateT - dt);
        this.humanPresses(inputs);
        if (this.phaseT <= 0) this.afterWhistle();
        break;
      case 'break':
        this.phaseT -= dt;
        if (this.phaseT <= 0) {
          if (this.nextPlay === 'kickoff') this.startSpecial('kickoff');
          else this.startPlaycall();
        }
        break;
      case 'final':
        if (inputs.some((i, t) => this.humans[t] && i?.press.has('snap'))) this.newGame();
        break;
    }

    for (const t of [0, 1] as Team[]) this.ctl[t] = this.computeCtl(t);
    this.move(inputs, dt);
    this.updateMounts(dt);
    if (this.phase === 'live') { this.updateItems(dt); this.updateExtras(dt); }
    this.updateBall(dt);
    if (this.phase === 'live') this.checkRules();
    if (this.phase === 'whistle') this.checkLateHits();
  }

  /** Is this team chasing the ball right now (defense, or the offense after an interception)? */
  private chasing(t: Team): boolean {
    if (this.phase === 'whistle') return t === this.whistleDefense;
    const c = this.carrierP();
    if (c) return c.team !== t;
    if (this.isKickPlay()) return false; // nobody to chase until the returner has it
    return t !== this.offense;
  }

  private computeCtl(t: Team): number {
    if (!this.humans[t]) return -1;
    if (this.phase === 'live') {
      const c = this.carrierP();
      if (this.isKickPlay() && !this.turnover && t === this.offense) return -1; // the punter kicks on his own
      if (c && c.team === t) return this.runPreHandoff() ? -1 : c.id;
      if (!c && t === this.offense) {
        // snap in flight on a pass play: you're the QB already
        if (this.ball.state === 'snap' && this.offPlay.kind === 'pass') return this.byRole('QB').id;
        return -1;
      }
      return this.active[t] && this.sel[t] >= 0 ? this.sel[t] : -1;
    }
    if (this.phase === 'whistle' && t === this.whistleDefense && this.lateT > 0) {
      return this.active[t] && this.sel[t] >= 0 ? this.sel[t] : -1;
    }
    return -1;
  }

  private humanPresses(inputs: (Input | null)[]) {
    for (const t of [0, 1] as Team[]) {
      const inp = inputs[t];
      if (!this.humans[t] || !inp) continue;
      const c = this.carrierP();

      if (this.phase === 'live' && c && c.team === t) {
        // the QB throwing
        if (c.id === this.ctl[t] && inp.press.has('item')) this.useItem(t, c);
        if (this.qbHoldingPass() && c.id === this.ctl[t]) {
          for (const i of [0, 1, 2]) if (inp.press.has(`pass${i}` as Press)) { this.startThrow(c, i); break; }
          if (this.windup && this.windup.hold === null && inp.press.has('release')) this.windup.hold = this.windup.t;
        } else if (c.id === this.ctl[t]) {
          // ball-carrier moves; juke goes the way you're pushing the stick
          const right = { x: Math.cos(c.facing), z: -Math.sin(c.facing) };
          const side = Math.sign(inp.mx * right.x + inp.mz * right.z) || (this.tick % 2 ? 1 : -1);
          if (inp.press.has('kneel') && this.inOwnEndZone(c)) { this.takeKnee(c); continue; }
          for (const m of ['juke', 'spin', 'dive'] as Move[]) if (inp.press.has(m)) this.doMove(c, m, side);
        }
        continue;
      }
      if (!this.chasing(t)) continue;
      if (this.phase === 'whistle' && this.lateT <= 0) continue;
      if (inp.press.has('switch')) this.switchPlayer(t);
      const sel = this.sel[t] >= 0 ? this.players[this.sel[t]] : null;
      if (!sel) continue;
      // touching the stick takes over your selected player from the computer
      if (!this.active[t] && Math.hypot(inp.mx, inp.mz) > 0.3) this.active[t] = true;
      if (inp.press.has('tackle')) {
        this.active[t] = true;
        this.lungeAt(sel, inp);
      }
      if (inp.press.has('pick')) this.goUpForIt(t);
      if (inp.press.has('item') && this.phase === 'live' && this.held[t]) {
        this.active[t] = true;
        this.useItem(t, sel);
      }
    }
  }

  /** The "play the ball" button: with a pass in the air, your man goes up for it. If he's nowhere near
   *  where it's coming down, you jump to the defender who is. Time it: he's only up for PICK_WINDOW seconds. */
  private goUpForIt(t: Team) {
    const b = this.ball;
    if (b.state !== 'air' || !this.passThrown) return;
    const land = { x: b.tx, z: b.tz };
    const near = (p: PlayerState) => Math.hypot(p.x - land.x, p.z - land.z);
    let sel = this.sel[t] >= 0 ? this.players[this.sel[t]] : null;
    if (!sel || near(sel) > 5) {
      const best = this.players
        .filter((p) => p.team === t && !p.down && p.stun <= 0 && p.knock <= 0)
        .sort((a, c) => near(a) - near(c))[0];
      if (best) { this.sel[t] = best.id; sel = best; }
    }
    if (!sel || sel.pickT > 0 || sel.lunge > 0 || sel.stun > 0) return;
    this.active[t] = true;
    sel.pickT = PICK_WINDOW;
  }

  /** Select the teammate closest to the ball; with a pass in the air, the one closest to the man it's
   *  thrown to. If that's the one you already have, you keep him. The computer takes the old one back. */
  private switchPlayer(t: Team) {
    const b = this.ball;
    const aimed = b.state === 'air' && this.passThrown && b.target >= 0 ? this.players[b.target] : null;
    const at = aimed ?? b;
    const best = this.players
      .filter((p) => p.team === t && !p.down)
      .sort((a, c) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(c.x - at.x, c.z - at.z))[0];
    if (!best || best.id === this.sel[t]) return;
    this.sel[t] = best.id;
    this.active[t] = false;
  }

  private lungeAt(p: PlayerState, inp: Input) {
    const len = Math.hypot(inp.mx, inp.mz);
    if (len > 0.3) this.lunge(p, inp.mx / len, inp.mz / len);
    else this.lunge(p, Math.sin(p.facing), Math.cos(p.facing));
  }

  /** Dive at someone, in direction (dx, dz). Used by humans (tackle button) and computer defenders. */
  lunge(p: PlayerState, dx: number, dz: number) {
    if (p.lunge > 0 || p.stun > 0 || p.down || p.knock > 0 || p.aimT > 0) return;
    if (p.mount) this.dismount(p); // leaps off it at him
    const s = Math.max(8.5, Math.hypot(p.vx, p.vz));
    Object.assign(p, { lunge: LUNGE_TIME, lungeX: dx * s, lungeZ: dz * s, lungeHit: false, diving: false });
    p.facing = Math.atan2(dx, dz);
  }

  /** Ball-carrier moves, for humans and the computer alike. */
  doMove(p: PlayerState, move: Move, side = 1) {
    if (p.moveCD > 0 || p.down || p.lunge > 0 || p.stun > 0 || p.id !== this.carrier || p.mount || p.aimT > 0) return;
    const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
    if (move === 'juke') {
      const rx = Math.cos(p.facing), rz = -Math.sin(p.facing);
      Object.assign(p, { jukeT: JUKE_TIME, moveCD: MOVE_COOLDOWN, jukeX: fx * 4 + rx * side * 7, jukeZ: fz * 4 + rz * side * 7 });
    } else if (move === 'spin') {
      Object.assign(p, { spinT: SPIN_TIME, moveCD: MOVE_COOLDOWN });
    } else {
      Object.assign(p, { lunge: DIVE_TIME, lungeX: fx * 7.5, lungeZ: fz * 7.5, lungeHit: false, diving: true, moveCD: 9 });
    }
  }

  /** Where a receiver will be in `t` seconds: along the rest of his route, stopping at its end. */
  predict(r: PlayerState, t: number): Vec {
    let x = r.x, z = r.z;
    let left = t * r.maxSpeed;
    for (let i = r.routeIdx; i < r.route.length && left > 0; i++) {
      const wp = r.route[i];
      const d = Math.hypot(wp.x - x, wp.z - z);
      if (d >= left) return { x: x + ((wp.x - x) / d) * left, z: z + ((wp.z - z) / d) * left };
      x = wp.x; z = wp.z; left -= d;
    }
    if (r.routeIdx >= r.route.length && r.route.length === 0) return { x: r.x + r.vx * t, z: r.z + r.vz * t };
    return { x, z };
  }

  /** Start the throwing motion. The ball comes out when the button is let go (or held to the max);
   *  `power` is for the computer QB, who decides how long to hold in advance. */
  startThrow(qb: PlayerState, i: number, power: number | null = null) {
    if (!this.qbHoldingPass() || qb.id !== this.carrier || this.windup) return;
    const role = (this.offPlay.receivers ?? [])[i];
    if (!role || this.byRole(role).down) return;
    const cpuHold = power === null ? null : LOB_HOLD + clamp(power, 0, 1) * (BULLET_HOLD - LOB_HOLD);
    this.windup = { i, t: 0, hold: null, cpuHold };
  }

  private updateWindup(inputs: (Input | null)[]) {
    const w = this.windup;
    if (!w) return;
    const qb = this.byRole('QB');
    if (!this.qbHoldingPass() || qb.id !== this.carrier) { this.windup = null; return; }
    w.t += DT;
    if (w.hold === null && w.cpuHold !== null && w.t >= w.cpuHold) w.hold = w.cpuHold;
    // a human who let go of the button while the computer was still running his QB
    if (w.hold === null && this.humans[qb.team] && inputs[qb.team]?.press.has('release')) w.hold = w.t;
    if (w.t < WINDUP_MIN || (w.hold === null && w.t < WINDUP_MAX)) return;
    const held = Math.min(w.hold ?? WINDUP_MAX, WINDUP_MAX);
    const power = clamp((held - LOB_HOLD) / (BULLET_HOLD - LOB_HOLD), 0, 1);
    this.windup = null;
    this.throwTo(qb, w.i, power);
  }

  /** power 0 = a high, soft lob; 1 = a flat, fast bullet. */
  throwTo(qb: PlayerState, i: number, power = 0.5) {
    if (!this.qbHoldingPass() || qb.id !== this.carrier) return;
    const role = (this.offPlay.receivers ?? [])[i];
    if (!role) return;
    const r = this.byRole(role);
    if (r.down) return;
    if (!this.twoPt) {
      const t = this.tend[qb.team];
      t.passes++;
      t.deep += (((r.z - this.los) * this.dir >= 12 ? 1 : 0) - t.deep) * 0.25;
      for (const k of Object.keys(t.to) as OffRole[]) t.to[k]! *= 0.85;
      t.to[role] = (t.to[role] ?? 0) + 1;
    }
    const speedMul = 0.72 + 0.53 * power;
    // lead the receiver: where will he be on his route when the ball gets there?
    const flight = (d: number) => d / (clamp(PASS_SPEED - d * 0.25, PASS_SPEED_MIN, PASS_SPEED) * speedMul);
    let t = flight(Math.hypot(r.x - qb.x, r.z - qb.z));
    let lead = this.predict(r, t);
    for (let k = 0; k < 4; k++) {
      lead = this.predict(r, t);
      t = flight(Math.hypot(lead.x - qb.x, lead.z - qb.z));
    }
    const lx = clamp(lead.x, -FIELD_HALF_W + 0.5, FIELD_HALF_W - 0.5), lz = clamp(lead.z, -END_Z + 0.5, END_Z - 0.5);
    const T = Math.max(0.3, t);
    this.launch(qb.x, 2.1, qb.z, lx, 1.3, lz, T, 0.3 + T * T * (1.5 - 0.95 * power), r.id);
    qb.throwT = 0.45;
    this.passThrown = true;
    this.passPower = power;
    this.passOpen = Infinity;
    for (const d of this.players) {
      if (d.team !== this.offense && !d.down) this.passOpen = Math.min(this.passOpen, Math.hypot(d.x - r.x, d.z - r.z));
    }
    this.carrier = -1;
  }

  // ---------------------------------------------------------------- kicking

  /** The computer kicker: sensible power, plus a little human error. */
  private cpuKick(): KickResult {
    const kind = this.offPlay.kind;
    const toGoal = GOAL_Z - this.los * this.dir;
    const acc = clamp(gauss() * 0.3, -1, 1);
    if (kind === 'fg' || kind === 'xp') {
      const dist = toGoal + 10 + FG_SNAP_DEPTH;
      const need = dist / (1 - 3.4 / (1.12 * dist)); // range that clears the bar (see doKick)
      return { aim: 0, power: clamp((need - 22) / 40 + 0.1 + gauss() * 0.05, 0, 1), acc };
    }
    if (kind === 'punt') {
      // don't boot it into the end zone from close in
      // the punter is 12 back: aim to land it ~8 yards short of the goal line
      const want = toGoal < 60 ? (toGoal - 8 + PUNT_SNAP_DEPTH - 25) / 40 : 0.85;
      return { aim: clamp(gauss() * 0.2, -1, 1), power: clamp(want + gauss() * 0.07, 0.1, 1), acc };
    }
    return { aim: clamp(gauss() * 0.35, -1, 1), power: clamp(0.86 + gauss() * 0.08, 0, 1), acc };
  }

  private doKick() {
    const kind = this.offPlay.kind as KickKind;
    const k = this.kickInput ?? { aim: 0, power: 0.5, acc: 0 };
    const kicker = this.byRole('QB');
    const b = this.ball;
    const ox = b.x, oz = b.z;
    kicker.kickT = 0.6;
    this.kicked = true;
    this.carrier = -1;
    const dir = this.dir;
    // hooks grow fast away from the centre of the accuracy zone
    const hookK = Math.sign(k.acc) * Math.abs(k.acc) ** 1.5;
    // aim vector, rotated by `ang` toward the kicker's right
    const rot = (vx: number, vz: number, ang: number) => {
      const rx = -vz, rz = vx; // the kicker's right, facing along (vx, vz)
      return { x: vx * Math.cos(ang) + rx * Math.sin(ang), z: vz * Math.cos(ang) + rz * Math.sin(ang) };
    };

    if (kind === 'fg' || kind === 'xp') {
      const postZ = dir * END_Z;
      const len = Math.hypot(0 - ox, postZ - oz);
      const v = rot((0 - ox) / len, (postZ - oz) / len, hookK * FG_HOOK_MAX);
      const range = 22 + 40 * k.power;
      const apex = 0.28 * range;
      const T = range / 26 + 0.4;
      // where the ball crosses the plane of the posts, and how high it is there
      const along = (postZ - oz) / v.z;
      const u = along / range;
      const xAt = ox + v.x * along;
      const h = 0.3 + (0.15 - 0.3) * u + 4 * apex * u * (1 - u);
      const high = u < 1 && h >= CROSSBAR_Y + 0.1;
      const between = Math.abs(xAt) < POST_HALF_W - 0.1;
      this.kickGood = high && between;
      const rightSide = -xAt * dir > 0; // the kicker's right
      this.kickMiss = !high ? 'SHORT' : rightSide ? 'WIDE RIGHT' : 'WIDE LEFT';
      this.launch(ox, 0.3, oz, ox + v.x * range, 0.15, oz + v.z * range, T, apex, -1);
      return;
    }

    const ang = k.aim * KICK_AIM_MAX + hookK * KICK_HOOK_MAX;
    const v = rot(0, dir, ang);
    const D = kind === 'kickoff' ? 35 + 35 * k.power : 25 + 40 * k.power;
    const T = kind === 'kickoff' ? 2.4 + 1.6 * k.power : 3.0 + 1.5 * k.power;
    const apex = kind === 'kickoff' ? 10 + 9 * k.power : 13 + 9 * k.power;
    this.kickLand = { x: ox + v.x * D, z: oz + v.z * D };
    this.launch(ox, kind === 'kickoff' ? 0.3 : 1.0, oz, this.kickLand.x, 1.2, this.kickLand.z, T, apex, -1);
    // the deep man nearest the ball fields it; everyone else blocks
    let best = -1, bestD = Infinity;
    for (const p of this.players) {
      if (p.team === this.offense || (p.role !== 'DB1' && p.role !== 'DB2')) continue;
      const d = Math.hypot(p.x - this.kickLand.x, p.z - this.kickLand.z);
      if (d < bestD) { best = p.id; bestD = d; }
    }
    this.returner = best;
    for (const p of this.players) {
      p.blockTarget = -1;
      p.blockedBy = -1;
      p.blockT = 0;
      p.freed = false;
      if (p.team === this.offense) p.shedAt = rand(0.5, 1.4);
    }
  }

  /** A kickoff or punt comes down: caught, touchback, out of bounds, or nobody there. */
  private resolveKick() {
    const kind = this.offPlay.kind;
    const recv = other(this.offense);
    const L = this.kickLand;
    const dir = this.dir;
    if (Math.abs(L.x) > FIELD_HALF_W) {
      if (kind === 'kickoff') return this.endPlay('KICKOFF OUT OF BOUNDS', { kind: 'touchback', team: recv, yard: 40 });
      // a punt is spotted where it crossed the sideline
      const ox = this.ball.sx, oz = this.ball.sz;
      const f = (Math.sign(L.x) * FIELD_HALF_W - ox) / (L.x - ox);
      const z = oz + (L.z - oz) * f;
      if (z * dir >= GOAL_Z) return this.endPlay('TOUCHBACK', { kind: 'touchback', team: recv, yard: 20 });
      this.turnover = true;
      this.camTeam = other(this.offense);
      return this.endPlay('PUNT OUT OF BOUNDS', { kind: 'spot', z, x: Math.sign(L.x) * HASH_X });
    }
    // a punt into the end zone, or any kick past the back of it, is a touchback;
    // a kickoff that comes down in the end zone can be fielded and run out (or downed with a knee)
    const deep = L.z * dir - GOAL_Z;
    if (deep >= 0 && (kind === 'punt' || deep > END_Z - GOAL_Z - 0.5)) {
      return this.endPlay('TOUCHBACK', { kind: 'touchback', team: recv, yard: kind === 'kickoff' ? 25 : 20 });
    }
    let catcher: PlayerState | null = null, cd = 1.8;
    for (const p of this.players) {
      if (p.team !== recv || p.down || p.stun > 0 || p.knock > 0) continue;
      const d = Math.hypot(p.x - L.x, p.z - L.z);
      if (d < cd) { catcher = p; cd = d; }
    }
    if (catcher) {
      catcher.catchT = 0.4;
      this.give(catcher.id);
      // the computer returner kneels when he catches it deep
      if (!this.humans[recv] && deep > 3 && Math.random() < 0.8) this.takeKnee(catcher);
      return;
    }
    this.turnover = true;
    this.camTeam = other(this.offense);
    if (deep >= 0) return this.endPlay('TOUCHBACK', { kind: 'touchback', team: recv, yard: 25 });
    this.endPlay(kind === 'kickoff' ? 'KICK NOT FIELDED' : 'PUNT DOWNED', { kind: 'spot', z: L.z, x: L.x });
  }

  /** In his own end zone with the ball from a kick or a pick. */
  inOwnEndZone(c: PlayerState): boolean {
    return this.turnover && c.z * this.attackDir(c.team) < -GOAL_Z;
  }

  /** Down it in the end zone for a touchback. */
  private takeKnee(c: PlayerState) {
    if (!this.inOwnEndZone(c)) return;
    c.kneel = true;
    Object.assign(c, { vx: 0, vz: 0 });
    this.endPlay('TOUCHBACK', { kind: 'touchback', team: c.team, yard: this.offPlay.kind === 'kickoff' ? 25 : 20 });
  }

  private wantedVelocity(p: PlayerState, inputs: (Input | null)[]): Vec {
    p.turbo = false;
    if (p.down || p.knock > 0) return { x: 0, z: 0 };
    if (p.lunge > 0) return { x: p.lungeX, z: p.lungeZ };
    if (p.stun > 0 || p.tiedT > 0) return { x: 0, z: 0 };
    if (this.phase !== 'live' && this.phase !== 'whistle') return { x: 0, z: 0 };
    const human = this.ctl[p.team] === p.id ? inputs[p.team] : null;
    if (this.phase === 'whistle' && !human) return { x: p.vx * 0.5, z: p.vz * 0.5 };
    if (p.jukeT > JUKE_TIME - 0.2) return { x: p.jukeX, z: p.jukeZ };
    const spin = p.spinT > 0 ? 0.85 : 1;
    const ride = p.mount ? MOUNTS[p.mount].speed : 1;
    const aiming = p.aimT > 0 ? 0.35 : 1;
    if (human) {
      const len = Math.hypot(human.mx, human.mz);
      const k = len > 1 ? 1 / len : 1;
      const planted = this.windup && p.id === this.carrier ? 0.5 : 1; // stepping into the throw
      p.turbo = canTurbo(p, human.turbo) && len > 0.2 && planted === 1 && aiming === 1;
      const s = p.maxSpeed * (p.turbo ? TURBO_MULT : 1) * spin * planted * ride * aiming;
      const d = steerMount(p.mount, p.mountAge, human.mx * k, human.mz * k);
      const held = p.guarded ? 0.25 : 1; // a bodyguard has hold of you: mashing gets you a little way
      return { x: d.x * s * held, z: d.z * s * held };
    }
    if (this.phase === 'live' && this.lostInSmoke(p)) return this.wander(p);
    const v = aiVelocity(this, p);
    if (p.guarded) { v.x *= 0.12; v.z *= 0.12; }
    const d = steerMount(p.mount, p.mountAge, v.x, v.z);
    const k = spin * ride * aiming;
    return { x: d.x * k, z: d.z * k };
  }

  private move(inputs: (Input | null)[], dt: number) {
    const want = this.players.map((p) => this.wantedVelocity(p, inputs));

    if (this.phase === 'live') {
      const blockTeam = this.blockingTeam();
      const qb = this.byRole('QB');
      const holding = this.qbHoldingPass();
      const escaped = holding && outOfPocket(this, qb);
      this.qbOutT = escaped ? this.qbOutT + dt : 0;
      // Blocking: a man with a blocker's hands on him barely moves until he sheds.
      // Once the QB runs out of the pocket, his blockers can't hold their men for long.
      for (const d of this.players) {
        if (d.team === blockTeam) continue;
        let engaged: PlayerState | null = null;
        for (const b of this.players) {
          if (b.team !== blockTeam || b.blockTarget !== d.id || b.down || b.id === this.carrier) continue;
          if (Math.hypot(b.x - d.x, b.z - d.z) < PLAYER_R * 2 + 0.3) engaged = b;
        }
        if (engaged && !d.freed && d.stun <= 0 && d.lunge <= 0) {
          d.blockedBy = engaged.id;
          const awayFromQB = holding && Math.abs(qb.x - engaged.x) > 5;
          d.blockT += dt * (escaped || awayFromQB ? 3 : 1);
          if (d.blockT >= d.shedAt) {
            d.freed = true;
            d.blockedBy = -1;
            engaged.blockTarget = -1;
          } else {
            want[d.id].x *= 0.15;
            want[d.id].z *= 0.15;
          }
        } else {
          d.blockedBy = -1;
        }
      }
    }

    for (const p of this.players) {
      const w = want[p.id];
      let dvx = w.x - p.vx, dvz = w.z - p.vz;
      const dv = Math.hypot(dvx, dvz);
      // the shot and the blown-up slide a long way; riders turn and stop the way their mount does
      let a = (p.out ? 9 : p.lunge > 0 ? ACCEL * 4 : p.down || p.stun > 0 ? ACCEL * 1.5 : p.mount ? MOUNTS[p.mount].accel : ACCEL) * dt;
      // on the other team's grease you can't change speed or direction: you skate on where you were going
      const greasy = this.phase === 'live' && !p.out && this.greasy(p);
      if (greasy) {
        a = Math.min(a, GREASE_ACCEL * dt);
        const sp = Math.hypot(p.vx, p.vz);
        if (!p.inGrease && sp > 3.5 && !p.down && p.knock <= 0 && Math.random() < GREASE_FALL) {
          if (p.mount) this.dismount(p);
          p.knock = GREASE_FALL_T;
          this.event({ k: 'slip', a: p.id, b: -1, x: p.x, z: p.z });
        }
      }
      p.inGrease = greasy;
      if (dv > a) { dvx *= a / dv; dvz *= a / dv; }
      p.vx += dvx;
      p.vz += dvz;
      p.x += p.vx * dt;
      p.z += p.vz * dt;
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > 0.6 && !p.down && p.knock <= 0 && p.lunge <= 0 && p.jukeT <= 0) p.facing = Math.atan2(p.vx, p.vz);
      stepStamina(p, p.turbo && !(p.mount && MOUNTS[p.mount].freeTurbo), dt);
      p.x = clamp(p.x, -FIELD_HALF_W - 4, FIELD_HALF_W + 4);
      p.z = clamp(p.z, -END_Z - 3, END_Z + 3);
    }

    // Bodies don't overlap. Downed players are out of the way.
    const ps = this.players;
    for (let i = 0; i < ps.length; i++) {
      for (let j = i + 1; j < ps.length; j++) {
        const a = ps[i], b = ps[j];
        if (a.down || b.down || a.knock > 0 || b.knock > 0) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        const d = Math.hypot(dx, dz);
        const min = PLAYER_R * 2;
        if (d >= min || d === 0) continue;
        const push = (min - d) / 2;
        a.x -= (dx / d) * push; a.z -= (dz / d) * push;
        b.x += (dx / d) * push; b.z += (dz / d) * push;
      }
    }
  }

  private updateBall(dt: number) {
    const b = this.ball;
    if (b.state === 'air' || b.state === 'snap') {
      b.t += dt;
      const u = Math.min(1, b.t / b.T);
      b.x = b.sx + (b.tx - b.sx) * u;
      b.z = b.sz + (b.tz - b.sz) * u;
      b.y = b.sy + (b.ty - b.sy) * u + 4 * b.apex * u * (1 - u);
      if (u >= 1 && this.phase === 'live') {
        if (b.state === 'snap') this.snapArrived();
        else if (this.kicked) {
          const k = this.offPlay.kind;
          if (k === 'fg' || k === 'xp') this.endPlay(this.kickText(), { kind: 'kick', good: this.kickGood, team: this.offense });
          else this.resolveKick();
        } else this.resolvePass();
      }
    } else if (b.state === 'held') {
      const h = this.players[b.holder];
      if (this.windup && h.id === this.carrier) {
        // cocked back by his right ear (his right is -cos, +sin of his facing)
        b.x = h.x - Math.cos(h.facing) * 0.35 - Math.sin(h.facing) * 0.15;
        b.z = h.z + Math.sin(h.facing) * 0.35 - Math.cos(h.facing) * 0.15;
        b.y = 2.05;
      } else if (this.tucked(h)) {
        // tucked under his right arm
        b.x = h.x + Math.sin(h.facing) * 0.18 - Math.cos(h.facing) * 0.17;
        b.z = h.z + Math.cos(h.facing) * 0.18 + Math.sin(h.facing) * 0.17;
        b.y = 1.25;
      } else {
        b.x = h.x + Math.sin(h.facing) * 0.25;
        b.z = h.z + Math.cos(h.facing) * 0.25;
        b.y = h.down || h.lunge > 0 ? 0.35 : 1.15;
      }
    } else if (b.state === 'dead' && b.y > 0.15) {
      b.y = Math.max(0.15, b.y - 6 * dt);
    }
  }

  private snapArrived() {
    const b = this.ball;
    const k = this.offPlay.kind;
    if (k === 'fg' || k === 'xp') {
      // the holder puts it down on the spot
      const h = this.players[b.target];
      Object.assign(b, { state: 'spot', holder: -1, x: h.x, y: 0.3, z: h.z });
      this.kickAt = this.liveT + 0.4;
      return;
    }
    this.give(b.target);
    if (k === 'punt') this.kickAt = this.liveT + 0.45;
  }

  private kickText(): string {
    const fg = this.offPlay.kind === 'fg';
    if (this.kickGood) return fg ? 'FIELD GOAL IS GOOD!' : 'EXTRA POINT IS GOOD';
    return `${fg ? 'FIELD GOAL' : 'EXTRA POINT'} NO GOOD  ·  ${this.kickMiss}`;
  }

  private give(id: number) {
    const b = this.ball;
    const p = this.players[id];
    b.state = 'held';
    b.holder = id;
    this.carrier = id;
    if (p.role !== 'QB') this.ballOutAt = this.liveT;
    if (p.team === this.offense && !this.turnover && p.role !== 'QB') {
      // the ball's out: anyone not already tied up can be blocked again, and holds a block a bit longer downfield
      for (const d of this.players) {
        if (d.team === p.team || d.blockedBy >= 0) continue;
        d.freed = false;
        d.blockT = 0;
        d.shedAt = rand(0.9, 1.8);
      }
    }
    if (p.team !== this.offense && !this.turnover) {
      // interception: the old offense's human picks up the closest man to chase him
      this.turnover = true;
      this.camTeam = other(this.offense);
      const t = this.offense;
      if (this.humans[t]) {
        this.sel[t] = -1;
        this.switchPlayer(t);
      }
      for (const q of this.players) { q.blockTarget = -1; q.blockedBy = -1; }
    }
  }

  private resolvePass() {
    const b = this.ball;
    const land = { x: b.tx, z: b.tz };
    let rec: PlayerState | null = null, rd = 1.5;
    let def: PlayerState | null = null, dd = 1.3;
    for (const p of this.players) {
      if (p.down || p.stun > 0 || p.knock > 0) continue;
      if (p.team !== this.offense && this.lostInSmoke(p)) continue;
      const d = Math.hypot(p.x - land.x, p.z - land.z);
      if (p.team === this.offense) {
        if (p.role !== 'QB' && (d < rd || (p.id === b.target && d < rd + 0.3))) { rec = p; rd = d; }
      } else if (d < dd) { def = p; dd = d; }
    }
    // the receiver is working back to the ball: a defender has to be clearly closer to make a play on it.
    // A lob gives the receiver time to run under it, so the defender needs an even bigger edge.
    const edge = 0.45 + 0.2 * (1 - this.passPower);

    // a human defender who timed "play the ball": a longer reach, and he doesn't need to beat the
    // receiver to the spot, only get there about as soon. Closer = likelier to come down with it.
    let hawk: PlayerState | null = null, hd = PICK_REACH;
    for (const p of this.players) {
      if (p.team === this.offense || p.pickT <= 0 || p.down || p.stun > 0 || p.knock > 0) continue;
      const d = Math.hypot(p.x - land.x, p.z - land.z);
      if (d < hd) { hawk = p; hd = d; }
    }
    // sticky gloves: whoever is wearing them comes down with it if he gets a hand on it
    const glovesOn = (t: Team) => this.held[t]?.kind === 'gloves';
    const useGloves = (p: PlayerState) => {
      this.held[p.team] = null;
      this.event({ k: 'gloves', a: p.id, b: -1, x: p.x, z: p.z, team: p.team });
    };
    // a catch only counts with his feet in bounds: past the sideline or the back of the end zone it's incomplete
    const out = (p: PlayerState) => Math.abs(p.x) > FIELD_HALF_W || Math.abs(p.z) > END_Z;
    const catchOut = (p: PlayerState) => {
      p.catchT = 0.4; // he still goes up and grabs it, he's just not in
      this.endPlay('INCOMPLETE  ·  OUT OF BOUNDS', { kind: 'incomplete' });
    };
    const contest = hawk && (!rec || hd < rd + 0.6) ? hawk : def && (!rec || dd + edge < rd) ? def : null;
    if (glovesOn(this.offense === 0 ? 1 : 0) && contest) {
      if (out(contest)) return catchOut(contest);
      useGloves(contest);
      contest.catchT = 0.5;
      this.give(contest.id);
      this.msg = 'INTERCEPTED!';
      return;
    }
    if (glovesOn(this.offense) && rec) {
      // even with a man draped on him
      if (out(rec)) return catchOut(rec);
      useGloves(rec);
      rec.catchT = 0.4;
      this.give(rec.id);
      return;
    }
    if (hawk) {
      if (!rec || hd < rd + 0.6) {
        if (Math.random() < 0.75 - 0.3 * (hd / PICK_REACH)) {
          if (out(hawk)) return catchOut(hawk);
          hawk.catchT = 0.5;
          this.give(hawk.id);
          this.msg = 'INTERCEPTED!';
          return;
        }
        return this.endPlay('BROKEN UP', { kind: 'incomplete' });
      }
      // the receiver beat him there, but a hand in at the catch still knocks some away
      if (Math.random() < 0.35) return this.endPlay('BROKEN UP', { kind: 'incomplete' });
    }

    if (def && (!rec || dd + edge < rd)) {
      if (dd < 0.8 && Math.random() < 0.3) {
        if (out(def)) return catchOut(def);
        def.catchT = 0.5;
        this.give(def.id);
        this.msg = 'INTERCEPTED!';
        return;
      }
      return this.endPlay('BROKEN UP', { kind: 'incomplete' });
    }
    // a tie at the ball: the defender got there as soon as the receiver did, so it's contested
    if (rec && def && dd < rd + TIE_MARGIN) {
      const roll = Math.random();
      if (roll < TIE_PICK) {
        if (out(def)) return catchOut(def);
        def.catchT = 0.5;
        this.give(def.id);
        this.msg = 'INTERCEPTED!';
        return;
      }
      if (roll < TIE_PICK + TIE_BREAKUP) return this.endPlay('BROKEN UP', { kind: 'incomplete' });
    }
    if (rec) {
      // the more open he was when you threw it, the surer the catch. A defender who has closed right
      // in by the time it arrives still makes it harder, and bullets are harder to hang on to in traffic.
      const open = this.passOpen, p = this.passPower;
      let odds = open >= 5 ? 0.99 : open >= 3 ? 0.97 : open >= 1.5 ? 0.92 : 0.8;
      if (open < 3) odds -= 0.05 * p;
      if (def && dd < 0.8) odds -= open >= 5 ? 0 : open >= 3 ? 0.04 : 0.1; // a wide-open man just catches it
      if (Math.random() < odds) {
        if (out(rec)) return catchOut(rec);
        rec.catchT = 0.4;
        this.give(rec.id);
        return;
      }
      return this.endPlay('DROPPED', { kind: 'incomplete' });
    }
    this.endPlay('INCOMPLETE', { kind: 'incomplete' });
  }

  private checkRules() {
    const play = this.offPlay;
    if (this.isKickPlay() && !this.kicked) {
      if (play.kind === 'kickoff') {
        const k = this.byRole('QB');
        if (Math.hypot(k.x - this.ball.x, k.z - this.ball.z) < 0.8 || this.liveT > 2.5) this.doKick();
      } else if (this.liveT >= this.kickAt && (play.kind !== 'punt' || this.carrier === this.byRole('QB').id)) {
        this.doKick();
      }
    }
    if (play.kind === 'run' && play.handoff && !this.handedOff && this.ball.state === 'held') {
      const qb = this.byRole('QB'), rb = this.byRole(play.handoff.to);
      if (this.liveT > 0.4 && Math.hypot(qb.x - rb.x, qb.z - rb.z) < 1.2 && this.carrier === qb.id) {
        this.give(rb.id);
        this.handedOff = true;
        qb.handT = 0.6;
      }
    }
    // the handoff never happened (the back got blown up): the QB keeps it
    if (play.kind === 'run' && !this.handedOff && this.liveT > 2.5 && this.carrier >= 0) this.handedOff = true;

    const c = this.carrierP();
    if (!c || this.ball.state !== 'held') return;
    const fwd = this.attackDir(c.team);
    const gained = Math.round((c.z - this.los) * this.dir);
    const spot: PlayEnd = { kind: 'spot', z: c.z, x: c.x };

    if (c.z * fwd >= GOAL_Z) return this.endPlay('TOUCHDOWN!', { kind: 'td', team: c.team });
    if (Math.abs(c.x) > FIELD_HALF_W) return this.endPlay(`OUT OF BOUNDS  ${this.gainText(gained)}`, this.downedAt(c, spot));
    if (c.diving && c.lunge <= 0) {
      c.down = true;
      return this.endPlay(`DIVE  ${this.gainText(gained)}`, this.downedAt(c, spot));
    }

    for (const d of this.players) {
      if (d.team === c.team || d.down || d.stun > 0 || d.knock > 0) continue;
      const range = d.lunge > 0 ? LUNGE_RANGE : TACKLE_RANGE;
      if (Math.hypot(d.x - c.x, d.z - c.z) > range) continue;
      let chance = d.lunge > 0 ? 0.92 : d.blockedBy >= 0 ? 0.35 : 0.85;
      if (c.jukeT > 0) chance *= 0.3;
      if (c.spinT > 0) chance *= 0.4;
      const made = Math.random() < chance;
      if (made && c.shield) {
        // the man underneath takes the hit: the rider tumbles off and keeps going
        this.dismount(c);
        d.lungeHit = true;
        d.lunge = 0;
        d.stun = 0.9;
        continue;
      }
      if (made) {
        c.down = true;
        c.lunge = 0;
        if (d.lunge <= 0) d.tackleT = 0.9; // a wrap-up, not a dive
        d.lungeHit = true;
        d.lunge = 0;
        d.stun = 0.7;
        this.lastTackler = d.id;
        const sack = c.role === 'QB' && c.team === this.offense && !this.passThrown && (c.z - this.los) * this.dir < 0;
        const text = sack ? 'SACK!' : this.turnover ? 'TACKLED' : gained === 0 ? 'NO GAIN' : `${this.gainText(gained)} YARDS`;
        return this.endPlay(text, this.downedAt(c, spot), sack);
      }
      d.stun = 0.8; // whiffed
      d.lunge = 0;
      d.lungeHit = true;
    }
  }

  private gainText(g: number) {
    return `${g > 0 ? '+' : ''}${g}`;
  }

  /** Downed (or out) at a spot, unless that spot is in his own end zone. */
  private downedAt(c: PlayerState, spot: PlayEnd): PlayEnd {
    if (c.z * this.attackDir(c.team) > -GOAL_Z) return spot;
    // in his own end zone: a safety if the offense was pinned back, a touchback on a return
    return c.team === this.offense && !this.turnover
      ? { kind: 'safety', team: other(c.team) }
      : { kind: 'touchback', team: c.team, yard: this.offPlay.kind === 'kickoff' ? 25 : 20 };
  }

  private endPlay(msg: string, end: PlayEnd, sack = false) {
    const c = this.carrierP();
    const offAtSnap = this.offense, picked = this.turnover && end.kind === 'spot' && !this.isKickPlay();
    const losAtSnap = this.los, dirAtSnap = this.dir, kickPlay = this.isKickPlay(), turnover = this.turnover, tryPlay = this.twoPt;
    // a gun still being drawn when the whistle goes: he keeps it
    for (const p of this.players) {
      if (p.aimT > 0 && !this.held[p.team]) this.held[p.team] = { kind: 'gun', uses: 1 };
      p.aimT = 0;
      p.lassoT = 0; // a lasso still in the air falls short
      p.fooled = -1;
    }
    // the fakes vanish at the whistle
    for (const d of this.decoys) {
      if (!d.alive) continue;
      d.alive = false;
      this.event({ k: 'poof', a: -1, b: -1, x: d.x, z: d.z, team: d.team });
    }
    const target = this.ball.target >= 0 ? this.players[this.ball.target] : null;
    this.whistleDefense = c ? other(c.team) : other(this.offense);
    this.phase = 'whistle';
    this.phaseT = WHISTLE_PAUSE;
    this.lateT = LATE_HIT_WINDOW;
    this.lateHitDone = false;
    this.carrier = -1;
    if (this.ball.state === 'held' || this.ball.state === 'air') this.ball.state = 'dead';
    this.msg = this.turnover && end.kind === 'spot' && !this.isKickPlay() ? 'INTERCEPTED!  ·  ' + msg : msg;
    const scoring = end.kind === 'td' || end.kind === 'safety' || (end.kind === 'kick' && end.good && this.offPlay.kind === 'fg');
    this.nextPlay = 'call';

    if (tryPlay) this.endTry(end, offAtSnap);
    else switch (end.kind) {
      case 'td':
        this.score[end.team] += 6;
        this.changePossession(end.team); // the scorers stay on for the extra point
        this.nextPlay = 'xp';
        break;
      case 'safety':
        this.score[end.team] += 2;
        this.msg = 'SAFETY!';
        // the team that gave it up kicks off from its own 20
        this.changePossession(other(end.team));
        this.nextPlay = 'kickoff';
        this.kickoffYard = 20;
        break;
      case 'touchback':
        if (msg !== 'TOUCHBACK' && !msg.includes('OUT OF BOUNDS')) this.msg = 'TOUCHBACK';
        this.changePossession(end.team);
        this.resetDrive(end.yard ?? 20);
        break;
      case 'kick':
        if (end.good) {
          this.score[end.team] += this.offPlay.kind === 'fg' ? 3 : 1;
        }
        if (end.good || this.offPlay.kind === 'xp') {
          this.nextPlay = 'kickoff';
          this.kickoffYard = KICKOFF_YARD;
        } else {
          // a missed field goal: the other team takes over at the spot of the kick, or their 20
          const kickZ = this.los - this.dir * FG_SNAP_DEPTH;
          this.changePossession(other(end.team));
          this.resetDrive(Math.max(20, Math.round(GOAL_Z + kickZ * this.dir)));
        }
        break;
      case 'incomplete':
        this.nextDown();
        break;
      case 'spot': {
        this.los = clamp(end.z, -GOAL_Z + 0.5, GOAL_Z - 0.5);
        this.spotX = clamp(end.x, -HASH_X, HASH_X);
        if (this.turnover) {
          this.changePossession(other(this.offense));
          this.setFirstDown();
        } else if ((this.los - this.firstDownZ) * this.dir >= 0) {
          this.setFirstDown();
          this.msg += '  ·  FIRST DOWN!';
        } else {
          this.nextDown();
        }
        break;
      }
    }
    this.setResult(msg, end, c, offAtSnap, picked, target);
    if (tryPlay && this.result) {
      const good = end.kind === 'td', was = this.result.head;
      this.result.head = good ? 'TWO POINTS!' : 'NO GOOD';
      this.result.sub = good ? `${this.names[(end as { team: Team }).team]}  +2` : was;
      this.result.tier = Math.max(this.result.tier, 1) as 1 | 2;
    }
    this.payPlay(end, offAtSnap, losAtSnap, dirAtSnap, kickPlay, turnover, sack, tryPlay);
    if (scoring && this.quarter >= 5) this.gameOver = true; // overtime: next score wins
  }

  /** Money for what just happened: the offense for moving the chains, the defense for stopping them. */
  private payPlay(end: PlayEnd, off: Team, los: number, dir: 1 | -1, kickPlay: boolean, turnover: boolean, sack: boolean, tryPlay: boolean) {
    const def = other(off);
    if (end.kind === 'td') {
      if (tryPlay) this.pay(end.team, PAY.twoPt, 'TWO-POINT CONVERSION');
      else this.pay(end.team, PAY.td, 'TOUCHDOWN');
    }
    if (end.kind === 'kick' && end.good && this.offPlay.kind === 'fg') this.pay(end.team, PAY.fg, 'FIELD GOAL');
    if (end.kind === 'safety') this.pay(end.team, PAY.safety, 'SAFETY');
    if (turnover && !kickPlay) this.pay(def, PAY.pick, 'INTERCEPTION');
    if (!kickPlay && !turnover) {
      if (sack) this.pay(def, PAY.sack, 'SACK');
      if (end.kind === 'incomplete') this.pay(def, PAY.incomplete, 'INCOMPLETE');
      if (end.kind === 'spot' || end.kind === 'td') {
        const z = end.kind === 'td' ? dir * GOAL_Z : end.z;
        const gained = Math.round((z - los) * dir);
        if (gained <= 0 && !sack) this.pay(def, PAY.stuff, gained < 0 ? 'LOSS' : 'NO GAIN');
        if (this.msg.includes('FIRST DOWN')) this.pay(off, PAY.firstDown, 'FIRST DOWN');
        if (gained >= BIG_PLAY && !tryPlay) this.pay(off, PAY.bigPlay, 'BIG PLAY');
      }
      if (this.msg.includes('TURNOVER ON DOWNS')) this.pay(def, PAY.downs, 'TURNOVER ON DOWNS');
    }
    // catch-up money for whoever's behind
    const lead = this.score[0] - this.score[1];
    if (lead !== 0) this.pay(lead > 0 ? 1 : 0, Math.min(CATCHUP_MAX, Math.abs(lead) * CATCHUP_PER_POINT), 'CATCH-UP');
    this.earn = { id: ++this.earnId, amt: this.playEarn.amt, why: this.playEarn.why };
    this.playEarn = { amt: [0, 0], why: [[], []] };
  }

  /** The headline for the splash, and who celebrates how. */
  private setResult(msg: string, end: PlayEnd, c: PlayerState | null, off: Team, picked: boolean, target: PlayerState | null) {
    const kind: ResultKind = end.kind === 'td' ? 'td'
      : end.kind === 'safety' ? 'safety'
      : this.killEnd ? 'kill'
      : picked ? 'pick'
      : msg.startsWith('SACK') ? 'sack'
      : end.kind === 'kick' ? (end.good ? 'kickgood' : 'kickmiss')
      : this.msg.includes('TURNOVER ON DOWNS') ? 'downs'
      : this.msg.includes('FIRST DOWN') ? 'first'
      : 'plain';
    const fg = this.offPlay.kind === 'fg';
    const head = {
      td: 'TOUCHDOWN!', safety: 'SAFETY!', pick: 'INTERCEPTED!', sack: 'SACK!',
      kickgood: "IT'S GOOD!", kickmiss: 'NO GOOD', downs: 'TURNOVER ON DOWNS', first: 'FIRST DOWN!', plain: msg,
      kill: this.killEnd === 'head' ? 'HEADSHOT!' : this.killEnd === 'blown' ? 'BLOWN UP!' : 'SHOT DOWN!',
    }[kind];
    const gain = /[+-]\d+/.exec(msg)?.[0];
    const sub = kind === 'td' || kind === 'safety' ? this.names[end.kind === 'td' || end.kind === 'safety' ? end.team : off]
      : kind === 'kickgood' ? (fg ? 'FIELD GOAL  +3' : 'EXTRA POINT')
      : kind === 'kickmiss' ? this.kickMiss
      : kind === 'first' || kind === 'sack' || kind === 'kill' ? (gain ? `${gain} YARDS` : '')
      : kind === 'pick' ? this.names[other(off)]
      : '';
    const tier = kind === 'plain' ? 0 : kind === 'first' || kind === 'downs' || kind === 'kickmiss' || (kind === 'kickgood' && !fg) ? 1 : 2;
    const team: Team = kind === 'td' || kind === 'safety' ? (end as { team: Team }).team
      : kind === 'pick' || kind === 'sack' || kind === 'downs' ? other(off)
      : kind === 'kill' && c ? other(c.team) : off;
    const at = c ?? this.ball;
    this.result = { id: ++this.resultId, kind, head, sub, tier, team, late: false, z: at.z };

    // celebrations: the nearest few on each side
    this.celebs.clear();
    const near = (t: Team, n: number, skip = -1) => this.players
      .filter((p) => p.team === t && p.id !== skip && !p.down)
      .sort((a, b) => Math.hypot(a.x - at.x, a.z - at.z) - Math.hypot(b.x - at.x, b.z - at.z))
      .slice(0, n);
    const cheer = (t: Team, n: number, anim: Anim, skip = -1) => { for (const p of near(t, n, skip)) this.celebs.set(p.id, anim); };
    const kicker = this.byRole('QB');
    switch (kind) {
      case 'td':
        if (c) this.celebs.set(c.id, 'Spike');
        cheer(team, 3, 'Jump', c?.id);
        cheer(other(team), 2, 'Dejected');
        break;
      case 'safety': cheer(team, 3, 'Jump'); break;
      case 'pick':
        cheer(team, 3, 'Jump');
        this.celebs.set(this.byRoleOf(off, 'QB').id, 'Dejected');
        break;
      case 'sack':
        if (this.lastTackler >= 0) this.celebs.set(this.lastTackler, 'Flex');
        cheer(team, 2, 'Jump', this.lastTackler);
        break;
      case 'kickgood': this.celebs.set(kicker.id, 'Jump'); break;
      case 'kickmiss': this.celebs.set(kicker.id, 'Dejected'); break;
      case 'downs': cheer(team, 3, 'Jump'); break;
      case 'kill': cheer(team, 2, 'Flex'); break;
      case 'first': {
        // the runner (if he's on his feet) and the nearest teammate signal it, pointing downfield
        const pointers = near(off, c && !c.down ? 1 : 2, c?.down ? c.id : -1);
        for (const p of pointers) {
          this.celebs.set(p.id, 'Point');
          p.facing = this.attackDir(off) > 0 ? 0 : Math.PI;
        }
        break;
      }
      case 'plain':
        if (msg === 'DROPPED' && target) this.celebs.set(target.id, 'Dejected');
        if (msg === 'BROKEN UP') cheer(other(off), 1, 'Flex');
        break;
    }
  }

  private byRoleOf(team: Team, role: string): PlayerState {
    return this.players.find((p) => p.team === team && p.offRole === role)!;
  }

  private nextDown() {
    this.down++;
    if (this.down > 4) {
      this.msg += '  ·  TURNOVER ON DOWNS';
      this.changePossession(other(this.offense));
      this.setFirstDown();
    }
  }

  /** A two-point try is one snap: into the end zone is 2 (for either side, a return counts), anything else is no good.
   *  Either way the team that scored the touchdown kicks off next. */
  private endTry(end: PlayEnd, scorers: Team) {
    if (end.kind === 'td') {
      this.score[end.team] += 2;
      this.msg = end.team === scorers ? 'TWO-POINT CONVERSION!' : 'DEFENSIVE TWO POINTS!';
    } else {
      this.msg = `NO GOOD  ·  ${this.msg}`;
    }
    this.changePossession(scorers);
    this.nextPlay = 'kickoff';
    this.kickoffYard = KICKOFF_YARD;
  }

  private changePossession(team: Team) {
    this.offense = team;
    // the camera stays with whoever has the ball: no swing back to the old offense at the whistle
    this.camTeam = team;
  }

  /** Late hits: a lunge from the chasing team in the window after the whistle flattens whoever it reaches. */
  private checkLateHits() {
    for (const p of this.players) {
      if (p.team !== this.whistleDefense || p.lunge <= 0 || p.lungeHit) continue;
      for (const v of this.players) {
        if (v.team === p.team || v.knock > 0 || v.out) continue;
        if (Math.hypot(v.x - p.x, v.z - p.z) > 1.3) continue;
        v.knock = 1.3;
        v.down = true;
        v.facing = p.facing + Math.PI; // knocked onto his back, away from the hit
        p.lungeHit = true;
        p.lunge = 0;
        p.stun = 0.5;
        if (!this.lateHitDone) this.msg += '  ·  LATE HIT!';
        if (this.result) this.result.late = true;
        this.lateHitDone = true;
        break;
      }
    }
  }

  private afterWhistle() {
    this.twoPt = false;
    if (this.gameOver) return this.finish();
    if (this.nextPlay === 'xp') return this.startTryChoice(); // the try is untimed
    if (this.clock <= 0 && this.quarter <= 4) return this.endQuarter();
    if (this.nextPlay === 'kickoff') return this.startSpecial('kickoff');
    this.startPlaycall();
  }

  private endQuarter() {
    const q = this.quarter;
    this.phase = 'break';
    this.phaseT = BREAK_PAUSE;
    this.msg = '';
    if (q === 1 || q === 3) {
      this.quarter++;
      this.clock = QUARTER_SECS;
      this.banner = `END OF Q${q}`;
    } else if (q === 2) {
      this.quarter = 3;
      this.clock = QUARTER_SECS;
      this.newHalf();
      // the team that received the opening kickoff kicks off the second half
      this.changePossession(this.openingReceiver);
      this.nextPlay = 'kickoff';
      this.kickoffYard = KICKOFF_YARD;
      this.banner = 'HALFTIME';
    } else if (this.score[0] === this.score[1]) {
      this.quarter = 5;
      this.newHalf();
      this.changePossession(Math.random() < 0.5 ? 0 : 1);
      this.nextPlay = 'kickoff';
      this.kickoffYard = KICKOFF_YARD;
      this.banner = 'OVERTIME  ·  NEXT SCORE WINS';
    } else {
      this.finish();
    }
  }

  /** Halftime (and overtime): the mines are swept off. */
  private newHalf() {
    this.mines = [];
  }

  private finish() {
    this.gameOver = true;
    this.phase = 'final';
    const [h, a] = this.score;
    this.banner = h === a ? 'FINAL  ·  TIE' : `FINAL  ·  ${this.names[h > a ? 0 : 1]} WINS`;
    this.msg = '';
  }

  // ---------------------------------------------------------------- output

  private anim(p: PlayerState): Anim {
    if (p.out) return p.out === 'head' ? 'Headshot' : p.out === 'blown' ? 'Blown' : 'Shot';
    if ((p.aimT > 0 || p.gunT > 0) && !p.down) return 'Aim';
    if (p.lassoT > 0 && !p.down) return 'Throw';
    const a = this.baseAnim(p);
    if (p.mount && !RIDE_OVER.has(a)) return p.mount === 'skate' ? 'Ready' : p.mount === 'piggy' ? 'Piggy' : 'Ride';
    return a;
  }

  private baseAnim(p: PlayerState): Anim {
    if (p.kneel) return 'Stance';
    if (p.knock > 0) return 'Knockdown';
    if (p.down) return this.phase === 'whistle' && this.phaseT < 1.2 ? 'GetUp' : 'Down';
    if (p.tackleT > 0) return 'Tackle';
    if (p.tiedT > 0) return 'Block';
    if (p.lunge > 0 || p.stun > 0) return 'Dive';
    const celeb = this.phase === 'whistle' ? this.celebs.get(p.id) : undefined;
    if (celeb && Math.hypot(p.vx, p.vz) < 1.5) return celeb;
    if (p.pickT > 0) return 'Leap';
    if (p.handT > 0) return 'Handoff';
    if (p.kickT > 0) return 'Kick';
    if (this.windup && p.id === this.carrier) return 'Windup';
    if (p.spinT > 0) return 'Spin';
    if (p.jukeT > 0) return 'Juke';
    if (p.throwT > 0) return 'Throw';
    if (p.catchT > 0) return 'Catch';
    if (this.reaching(p)) return 'Reach';
    // the holder kneels until the kick is away
    const k = this.offPlay.kind;
    if ((k === 'fg' || k === 'xp') && p.team === this.offense && p.role === 'RB' && !this.kicked && this.phase !== 'playcall') return 'Stance';
    if (this.phase === 'presnap' || this.phase === 'playcall') {
      return p.group === 'OL' || p.group === 'DL' ? 'Stance' : 'Ready';
    }
    if (p.blockedBy >= 0 || (p.blockTarget >= 0 && this.phase === 'live' && this.isEngaged(p))) return 'Block';
    if (Math.hypot(p.vx, p.vz) > 1) {
      if (this.tucked(p)) return p.turbo ? 'CarrySprint' : 'Carry';
      return p.turbo ? 'Sprint' : 'Run';
    }
    return this.phase === 'whistle' || this.phase === 'final' || this.phase === 'break' ? 'Idle' : 'Ready';
  }

  /** Hands up for a ball that's about to reach him: his pass, his snap, or the kick he's fielding. */
  private reaching(p: PlayerState): boolean {
    const b = this.ball;
    if ((b.state !== 'air' && b.state !== 'snap') || b.T - b.t > 0.45 || p.down || p.stun > 0) return false;
    return b.target === p.id || (b.target < 0 && this.kicked && p.id === this.returner);
  }

  /** A runner with the ball tucked under his arm (not a QB still looking to throw). */
  private tucked(p: PlayerState): boolean {
    if (p.id !== this.carrier || this.ball.state !== 'held' || this.windup) return false;
    const lookingToThrow = p.role === 'QB' && p.team === this.offense && this.offPlay.kind === 'pass' && !this.passThrown && !this.turnover;
    return !lookingToThrow && Math.hypot(p.vx, p.vz) > 1;
  }

  private isEngaged(b: PlayerState): boolean {
    const d = this.players[b.blockTarget];
    return !!d && d.blockedBy === b.id;
  }

  private prompt(you: Team): Prompt {
    switch (this.phase) {
      case 'try': return you === this.offense && this.humans[you] ? 'call' : 'wait';
      case 'playcall': return this.calls[you] === null ? 'call' : 'wait';
      case 'presnap':
        if (this.isKickPlay()) {
          if (you === this.offense) return 'kick';
          return this.offPlay.kind === 'kickoff' ? '' : 'cpu-snap';
        }
        return you === this.offense ? 'snap' : 'cpu-snap';
      case 'live': {
        const ctl = this.ctl[you];
        if (ctl >= 0 && ctl === this.carrier) {
          if (this.qbHoldingPass()) return 'throw';
          return this.inOwnEndZone(this.players[ctl]) ? 'endzone' : 'run';
        }
        if (ctl >= 0 && this.ball.state === 'snap') return 'throw';
        if (!this.chasing(you)) return 'watch';
        return this.ball.state === 'air' && this.passThrown ? 'hawk' : 'defense';
      }
      case 'whistle': return this.chasing(you) && this.lateT > 0 ? 'defense' : '';
      case 'final': return 'final';
      default: return '';
    }
  }

  hud(you: Team): Hud {
    const yl = Math.round(this.los * this.dir + GOAL_Z);
    const ballOn = yl === 50 ? '50' : yl < 50 ? `${this.names[this.offense]} ${yl}` : `${this.names[other(this.offense)]} ${100 - yl}`;
    const toGoal = this.firstDownZ * this.dir >= GOAL_Z;
    const toGo = toGoal ? 'GOAL' : String(Math.max(1, Math.round((this.firstDownZ - this.los) * this.dir)));
    const secs = Math.ceil(this.clock);
    const ctl = this.ctl[you] >= 0 ? this.players[this.ctl[you]] : null;
    return {
      score: [...this.score] as [number, number],
      quarter: this.quarter >= 5 ? 'OT' : `Q${this.quarter}`,
      clock: this.quarter >= 5 ? '--:--' : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`,
      offense: this.offense,
      you,
      down: Math.min(this.down, 4), toGo, ballOn,
      situation: this.situation(toGo),
      los: this.los, firstDown: this.firstDownZ, dir: this.dir,
      // behind the offense, so you can read the routes; once the other side has the ball
      // (a kick return or a pick) it swings round behind them so you can see where you're running
      camDir: this.attackDir(this.camTeam),
      kickCam: (this.offPlay.kind === 'fg' || this.offPlay.kind === 'xp') && this.carrier < 0
        && (this.phase === 'presnap' || this.phase === 'live' || this.phase === 'whistle'),
      call: this.phase === 'playcall'
        ? { side: you === this.offense ? 'off' : 'def', chosen: this.calls[you] ?? -1, timeLeft: Math.max(0, Math.ceil(this.callT)), twoPt: this.twoPt }
        : null,
      tryPick: this.phase === 'try' ? { mine: you === this.offense && this.humans[you] } : null,
      myPlay: this.phase === 'playcall' || this.phase === 'try' ? '' : you === this.offense ? this.offPlay.name : this.defPlay.name,
      kick: this.phase === 'presnap' && this.isKickPlay()
        ? { kind: this.offPlay.kind as KickKind, mine: you === this.offense && this.humans[you] }
        : null,
      msg: this.msg,
      banner: this.banner,
      result: this.phase === 'whistle' ? this.result : null,
      turbo: ctl ? ctl.stamina : 1,
      winded: ctl ? ctl.winded : false,
      playClock: this.phase === 'presnap' && you === this.offense && this.humans[you]
        ? Math.max(0, Math.ceil(PLAY_CLOCK - this.presnapT)) : null,
      prompt: this.prompt(you),
      cash: this.cash[you],
      item: this.held[you]?.kind ?? null,
      itemUses: this.held[you]?.uses ?? 0,
      earn: this.earn,
    };
  }

  private situation(toGo: string): string {
    const live = this.phase === 'presnap' || this.phase === 'live' || this.phase === 'whistle';
    if (live && this.offPlay.kind === 'kickoff') return 'KICKOFF';
    if (live && this.offPlay.kind === 'xp') return 'EXTRA POINT';
    if (this.twoPt) return 'TWO-POINT TRY';
    return `${ORD[Math.min(this.down, 4)]} & ${toGo}`;
  }

  snapshot(you: Team): SnapMsg {
    const p: number[] = [];
    const r2 = (v: number) => Math.round(v * 100) / 100;
    for (const pl of this.players) {
      p.push(r2(pl.x), r2(pl.z), r2(pl.facing), ANIMS.indexOf(this.anim(pl)), r2(Math.hypot(pl.vx, pl.vz)),
        pl.mount && !pl.down ? MOUNT_CODE[pl.mount] : 0);
    }
    const mines: number[] = [];
    for (const m of this.mines) mines.push(r2(m.x), r2(m.z), m.team);
    const smokes: number[] = [];
    for (const s of this.smokes) smokes.push(r2(s.x), r2(s.z), s.team, r2(s.age));
    const slicks: number[] = [];
    for (const s of this.slicks) slicks.push(r2(s.x), r2(s.z), s.team);
    const extras: number[] = [];
    this.decoys.forEach((d, i) => {
      if (d.alive) extras.push(r2(d.x), r2(d.z), r2(Math.atan2(d.vx, d.vz)), ANIMS.indexOf('CarrySprint'), r2(Math.hypot(d.vx, d.vz)), d.team, 0, d.of, i);
    });
    this.guards.forEach((g, i) => {
      const sp = Math.hypot(g.vx, g.vz);
      const tg = g.target >= 0 ? this.players[g.target] : null;
      const held = tg && Math.hypot(tg.x - g.x, tg.z - g.z) < 1.3;
      const a = held ? 'Block' : sp < 1 ? 'Ready' : sp > 7 ? 'Sprint' : 'Run';
      extras.push(r2(g.x), r2(g.z), r2(g.facing), ANIMS.indexOf(a), r2(sp), g.team, 1, g.of, i);
    });
    const ropes: number[] = [];
    for (const pl of this.players) {
      if (pl.lassoT > 0 && pl.lassoAt >= 0) ropes.push(pl.id, pl.lassoAt, r2(1 - pl.lassoT / LASSO_DRAW));
      if (pl.tiedT > 0 && pl.tiedBy >= 0) ropes.push(pl.tiedBy, pl.id, 1);
    }
    const ev: GameEvent[] = this.events.filter((e) => e.tick > this.tick - 30).map(({ tick: _t, ...e }) => e);
    const h = this.hud(you);
    const icons: [number, number][] = [];
    if (you === this.offense && this.humans[you] && this.offPlay.kind === 'pass'
        && (h.prompt === 'throw' || (this.phase === 'presnap'))) {
      (this.offPlay.receivers ?? []).forEach((role, i) => {
        if (!this.windup || this.windup.i === i) icons.push([this.byRole(role).id, i]);
      });
    }
    let ctl = this.ctl[you], ctlActive = ctl >= 0;
    if (ctl < 0 && this.sel[you] >= 0 && (this.chasing(you) || this.phase === 'presnap') && this.phase !== 'final') {
      ctl = this.sel[you];
      ctlActive = false;
    }
    // your steered player in full, so the browser can run him ahead of the server
    let me: SnapMsg['me'] = null;
    const mine = this.ctl[you] >= 0 ? this.players[this.ctl[you]] : null;
    if (mine) {
      const free = (this.phase === 'live' || this.phase === 'whistle') && !mine.down && mine.knock <= 0
        && mine.lunge <= 0 && mine.stun <= 0 && mine.jukeT <= 0 && mine.spinT <= 0;
      const planted = !!this.windup && mine.id === this.carrier; // winding up: half speed, no turbo
      const aiming = mine.aimT > 0;                                 // gun out: a third of the speed, no turbo
      const m = mine.mount ? MOUNTS[mine.mount] : null;
      const top = mine.maxSpeed * (planted ? 0.5 : 1) * (aiming ? 0.35 : 1) * (m?.speed ?? 1);
      const r3 = (v: number) => Math.round(v * 1000) / 1000;
      me = [r3(mine.x), r3(mine.z), r3(mine.vx), r3(mine.vz), top, r3(mine.stamina), free ? (planted || aiming ? 2 : 1) : 0, mine.winded ? 1 : 0, r3(mine.rest),
        m?.accel ?? ACCEL, mine.mount ? MOUNT_CODE[mine.mount] : 0, r3(mine.mountAge)];
    }
    return {
      t: 's', tick: this.tick, phase: this.phase, p, mines, smokes, slicks, extras, ropes, ev,
      b: [r2(this.ball.x), r2(this.ball.y), r2(this.ball.z)],
      ctl, ctlActive, icons, hud: h,
      bh: this.ball.state === 'held' ? this.ball.holder : -1,
      me, ack: 0,
    };
  }
}
