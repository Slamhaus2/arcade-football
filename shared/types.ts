// Messages and data shared by the server and the browser.

import type { ItemKind } from './items';

export const ANIMS = [
  'Idle', 'Ready', 'Stance', 'Run', 'Throw', 'Catch', 'Block', 'Dive', 'Down', 'Juke', 'Spin', 'Knockdown', 'Kick', 'Windup',
  'Sprint', 'Tackle', 'GetUp', 'Handoff',
  'Reach', 'Leap', 'Carry', 'CarrySprint',
  'Spike', 'Jump', 'Flex', 'Point', 'Dejected',
  'Ride', 'Piggy', 'PiggyRun', 'Aim',
  // not clips of their own: the browser plays Knockdown and adds the gore
  'Shot', 'Headshot', 'Blown',
] as const;
export type Anim = (typeof ANIMS)[number];

export type Team = 0 | 1;

export type OffRole = 'QB' | 'C' | 'LG' | 'RG' | 'RB' | 'WR1' | 'WR2';
export type DefRole = 'DL1' | 'DL2' | 'DL3' | 'LB1' | 'LB2' | 'DB1' | 'DB2';
export type Role = OffRole | DefRole;

export type Phase = 'try' | 'playcall' | 'presnap' | 'live' | 'whistle' | 'break' | 'final';

/** One-shot button presses, already given their meaning by the browser. */
export type Press = 'snap' | 'pass0' | 'pass1' | 'pass2' | 'release' | 'juke' | 'spin' | 'dive' | 'kneel' | 'tackle' | 'switch' | 'pick' | 'item';

export type KickKind = 'kickoff' | 'punt' | 'fg' | 'xp';

/** The kick meter runs in the browser (so lag can't spoil the timing) and sends its result. */
export interface KickResult {
  aim: number;    // -1..1, kickoffs and punts only (positive = the kicker's right)
  power: number;  // 0..1
  acc: number;    // -1..1, 0 = dead centre
}

/** Browser → server. Movement is already in world space (x, z), length ≤ 1. */
export interface InputMsg {
  t: 'in';
  seq: number;          // numbered so the server can say which inputs it has applied (prediction)
  mx: number;
  mz: number;
  turbo: boolean;
  press: Press[];
}

/** Browser → server: the play picked on the play-calling screen. */
export interface CallMsg {
  t: 'call';
  idx: number;
}

/** Browser → server: buy an item in the shop (play-calling screen only). It replaces what you hold. */
export interface BuyMsg {
  t: 'buy';
  item: ItemKind;
}

/** Browser → server: the kick meter's result. */
export interface KickMsg extends KickResult {
  t: 'kick';
}

// ---------------------------------------------------------------- rooms

export type RoomMode = 'cpu' | 'versus';

/** Start a room: a game against the computer, or an online room your friend joins with the code. */
export interface CreateMsg {
  t: 'create';
  mode: RoomMode;
}

/** Join a room by code. `token` (saved from an earlier lobby message) gets you your old seat back. */
export interface JoinMsg {
  t: 'join';
  code: string;
  token?: string;
}

/** Lobby: sit on a side, or say you're ready. */
export interface SideMsg {
  t: 'side';
  team: Team;
}
export interface ReadyMsg {
  t: 'ready';
  ready: boolean;
}
/** Leave the room for good (the computer takes over your team in a versus game). */
export interface LeaveMsg {
  t: 'leave';
}

/** The pause menu is open: the game and the clock stop for both players until it's closed. */
export interface PauseMsg {
  t: 'pause';
  on: boolean;
}

/** Lobby: your team's name (online games). */
export interface NameMsg {
  t: 'name';
  name: string;
}

export type ClientMsg = InputMsg | CallMsg | BuyMsg | KickMsg | CreateMsg | JoinMsg | SideMsg | ReadyMsg | LeaveMsg | PauseMsg | NameMsg;

export interface SeatInfo {
  state: 'open' | 'here' | 'away' | 'cpu';  // away = disconnected, seat held for them
  ready: boolean;
  you: boolean;
}

/** Server → browser whenever the room changes. */
export interface LobbyMsg {
  t: 'lobby';
  code: string;
  mode: RoomMode;
  token: string;        // keep this to reclaim your seat after a disconnect
  you: Team | null;     // null = not seated yet
  seats: [SeatInfo, SeatInfo];
  /** The teams' names as they'll be shown (the defaults until someone picks one). */
  names: [string, string];
  started: boolean;
}

/** A line across the top of the screen: "AWAY DISCONNECTED — WAITING 52s". Empty clears it. */
export interface NoticeMsg {
  t: 'notice';
  text: string;
}

export interface ErrorMsg {
  t: 'error';
  text: string;
}

export interface RosterEntry {
  id: number;
  team: Team;
  num: number;
}

export interface InitMsg {
  t: 'init';
  you: Team;
  roster: RosterEntry[];
  names: [string, string];
}

/** What the HUD tells the player to do right now. */
export type Prompt =
  | 'call'        // pick a play
  | 'wait'        // waiting for the other side's call
  | 'snap'        // your offense is lined up
  | 'cpu-snap'    // you're on defense before the snap
  | 'kick'        // you're kicking: run the kick meter
  | 'throw'       // you're the QB with the ball
  | 'run'         // you're carrying the ball
  | 'endzone'     // carrying a kick (or interception) in your own end zone: run it out or take a knee
  | 'defense'     // you're chasing the ball
  | 'hawk'        // on defense with a pass in the air: you can go up for it
  | 'watch'       // nothing to do (ball in the air, handoff…)
  | 'final'
  | '';

/** How the last play ended, shown big after the whistle. */
export type ResultKind = 'td' | 'safety' | 'pick' | 'sack' | 'kickgood' | 'kickmiss' | 'downs' | 'first' | 'plain' | 'kill';
export interface PlayResult {
  id: number;          // changes every play, so the browser knows a new one arrived
  kind: ResultKind;
  head: string;        // "TOUCHDOWN!"
  sub: string;         // "+12 YARDS", the team name…
  tier: 0 | 1 | 2;     // how big a deal: 2 = touchdowns, picks, sacks, safeties
  team: Team;          // whose moment it is (colours)
  late: boolean;       // a late hit landed after the whistle
  z: number;           // where it happened (for effects)
}

export interface Hud {
  score: [number, number];
  quarter: string;      // "Q1".."Q4", "OT"
  clock: string;        // "2:31"
  offense: Team;
  you: Team;
  down: number;
  toGo: string;         // "10", "3", "GOAL"
  situation: string;    // "3RD & 4", "KICKOFF", "EXTRA POINT"
  ballOn: string;       // "HOME 25", "50"
  los: number;          // z of the line of scrimmage
  firstDown: number;    // z of the line to gain
  dir: 1 | -1;          // which way the offense is going
  camDir: 1 | -1;       // which way your camera looks: the offense's direction, or the returner's after a turnover
  /** A field goal or extra point is on (lined up, in the air, or just landed): the camera stays behind
   *  the kicker looking up at the posts instead of chasing the ball into the stands. */
  kickCam: boolean;
  /** Play-calling screen: which list, what you've picked (-1 = nothing yet), seconds left. */
  call: { side: 'off' | 'def'; chosen: number; timeLeft: number; twoPt: boolean } | null;
  /** After a touchdown: the scoring team picks EXTRA POINT (0) or GO FOR TWO (1). mine = it's your pick. */
  tryPick: { mine: boolean } | null;
  myPlay: string;
  /** A kick is lined up: what kind, and whether it's yours to kick (meter on screen). */
  kick: { kind: KickKind; mine: boolean } | null;
  msg: string;
  banner: string;       // big centre text between quarters / at the end
  result: PlayResult | null; // after the whistle: what just happened
  turbo: number;        // controlled player's stamina 0..1
  winded: boolean;      // he ran it dry: no turbo until it's partly back
  playClock: number | null; // seconds left to snap (or kick) before delay of game; null = not your snap
  prompt: Prompt;
  /** Your money, and what's in your item slot (and how many uses are left). */
  cash: number;
  item: ItemKind | null;
  itemUses: number;
  /** What each team earned on the last play, and why (changes id each play). */
  earn: Earn | null;
}

export interface Earn {
  id: number;
  amt: [number, number];
  why: [string[], string[]];
}

/** Something that happened, for effects and sound. Sent for a second so none are missed; `id` dedups. */
export interface GameEvent {
  id: number;
  k: 'shot' | 'miss' | 'boom' | 'pop' | 'mount' | 'dismount' | 'drop' | 'buy'
    | 'lasso' | 'grease' | 'decoys' | 'poof' | 'guard' | 'ping' | 'rope' | 'ropeMiss' | 'slip' | 'gloves';
  a: number;      // who did it (player id; -1 = none)
  b: number;      // who it happened to (player id; -1 = none)
  x: number;
  z: number;
  head?: 1;       // shot: took his head off
  team?: Team;    // buy: which team; pop / drop: whose
  item?: ItemKind;
}

/** Server → browser, every tick. */
export interface SnapMsg {
  t: 's';
  tick: number;
  phase: Phase;
  /** Per player, in roster order: x, z, facing, anim index, speed, mount (0 none, else MOUNT_CODE) */
  p: number[];
  /** Mines on the field: x, z, team, repeated */
  mines: number[];
  /** Smoke clouds: x, z, team, age (seconds), repeated */
  smokes: number[];
  /** Grease slicks: x, z, team, repeated */
  slicks: number[];
  /** Decoys and bodyguards, drawn as extra players: x, z, facing, anim index, speed, team,
   *  kind (0 decoy, 1 guard), the player it belongs to, its index (stable for its life) */
  extras: number[];
  /** Lassos in the air or holding someone: from player, to player, progress 0..1 (1 = tied) */
  ropes: number[];
  ev: GameEvent[];
  /** Ball x, y, z */
  b: [number, number, number];
  /** Your player: the one you steer, or on defense the one you'd take over. -1 = none */
  ctl: number;
  /** true when you're steering `ctl` yourself, false when the computer is */
  ctlActive: boolean;
  /** Receivers you can throw to right now: [playerId, buttonIndex] */
  icons: [number, number][];
  hud: Hud;
  /** The ball carrier, or -1. */
  bh: number;
  /** Your steered player, for prediction: x, z, vx, vz, top speed, stamina, free (1 = plain running,
   *  2 = winding up a throw or aiming (no turbo), 0 = mid-move / down, don't predict), winded (1/0), seconds since turbo,
   *  acceleration, mount code, seconds on the mount. Null when you're not steering anyone. */
  me: [number, number, number, number, number, number, number, number, number, number, number, number] | null;
  /** The last input (seq) the server had applied when it made this snapshot. Set by the room. */
  ack: number;
}

export type ServerMsg = InitMsg | SnapMsg | LobbyMsg | NoticeMsg | ErrorMsg;
