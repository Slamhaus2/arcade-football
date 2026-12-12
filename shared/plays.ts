// Play diagrams. Positions are seen from behind the offense:
//   x = yards to the offense's RIGHT of the ball (negative = left)
//   d = yards downfield from the line of scrimmage (negative = backfield)
// game.ts turns them into world coordinates for whichever way the offense is going.
// The browser draws the play-calling diagrams from this same data.

import type { DefRole, KickKind, OffRole } from './types';

export interface Spot {
  x: number;
  d: number;
}

export interface OffPlay {
  name: string;
  kind: 'pass' | 'run' | KickKind;
  formation: Record<OffRole, Spot>;
  /** Route waypoints per player; each is relative to the ball, like the formation. */
  routes: Partial<Record<OffRole, Spot[]>>;
  /** Pass plays: who the throw buttons point at, in button order (also the CPU QB's read order). */
  receivers?: OffRole[];
  /** Run plays: who takes the handoff, and where the QB meets him. No handoff = the QB runs it. */
  handoff?: { to: OffRole; mesh: Spot };
  /** Extra blocking assignments beyond the line (line blocking is automatic). */
  blocks?: Partial<Record<OffRole, DefRole>>;
}

export type DefAssign =
  | { type: 'rush' }
  /** press: stay tight instead of giving a cushion */
  | { type: 'man'; target: OffRole; press?: boolean }
  /** r: how far from the spot he'll pick up a receiver; deep: stay over the top */
  | { type: 'zone'; at: Spot; r: number; deep?: boolean };

export interface DefPlay {
  name: string;
  formation: Record<DefRole, Spot & { alignTo?: OffRole }>;
  assign: Record<DefRole, DefAssign>;
}

const SHOTGUN: Record<OffRole, Spot> = {
  C: { x: 0, d: -0.7 },
  LG: { x: -1.5, d: -0.9 },
  RG: { x: 1.5, d: -0.9 },
  QB: { x: 0, d: -5 },
  RB: { x: 1.6, d: -5.2 },
  WR1: { x: -17, d: -0.8 },
  WR2: { x: 16, d: -0.8 },
};

const FG_FORMATION: Record<OffRole, Spot> = {
  C: { x: 0, d: -0.7 }, LG: { x: -1.5, d: -0.9 }, RG: { x: 1.5, d: -0.9 },
  WR1: { x: -3, d: -1 }, WR2: { x: 3, d: -1 },          // wings
  RB: { x: 0, d: -7 },                                  // holder
  QB: { x: -1.2, d: -9.2 },                             // kicker
};

const PASS_TARGETS: OffRole[] = ['WR1', 'WR2', 'RB'];

export const OFF_PLAYS: OffPlay[] = [
  {
    name: 'SLANT & GO',
    kind: 'pass',
    formation: SHOTGUN,
    routes: {
      WR1: [{ x: -17, d: 5 }, { x: -7, d: 12 }, { x: 4, d: 20 }],   // slant across the middle
      WR2: [{ x: 16, d: 10 }, { x: 15, d: 45 }],                   // straight go
      RB: [{ x: 6, d: -3.5 }, { x: 11, d: 1 }, { x: 12, d: 5 }],    // swing to the right flat
    },
    receivers: PASS_TARGETS,
  },
  {
    name: 'CURLS',
    kind: 'pass',
    formation: SHOTGUN,
    routes: {
      WR1: [{ x: -17, d: 12 }, { x: -15.5, d: 10 }],               // run 12, turn back to the ball
      WR2: [{ x: 16, d: 12 }, { x: 14.5, d: 10 }],
      RB: [{ x: -2.5, d: -3 }, { x: -3, d: 4 }],                    // check-down over the middle
    },
    receivers: PASS_TARGETS,
  },
  {
    name: 'POST & OUT',
    kind: 'pass',
    formation: SHOTGUN,
    routes: {
      WR1: [{ x: -17, d: 12 }, { x: -5, d: 32 }],                  // post: deep toward the middle
      WR2: [{ x: 16, d: 7 }, { x: 24, d: 7.5 }],                   // out to the sideline
      RB: [{ x: -4, d: -3 }, { x: -10, d: 1 }, { x: -11, d: 3 }],   // flat to the left
    },
    receivers: PASS_TARGETS,
  },
  {
    name: 'CROSSERS',
    kind: 'pass',
    formation: SHOTGUN,
    routes: {
      WR1: [{ x: -16, d: 3 }, { x: 12, d: 4 }],                    // shallow drag all the way across
      WR2: [{ x: 16, d: 12 }, { x: -3, d: 13 }],                   // dig: in-breaking at 12
      RB: [{ x: 5, d: -3 }, { x: 12, d: 1 }, { x: 13, d: 22 }],     // wheel up the right sideline
    },
    receivers: PASS_TARGETS,
  },
  {
    name: 'QUICK SLANTS',
    kind: 'pass',
    formation: SHOTGUN,
    routes: {
      WR1: [{ x: -17, d: 3 }, { x: -10, d: 8 }, { x: -5, d: 12 }],   // three steps up, then inside
      WR2: [{ x: 16, d: 3 }, { x: 9, d: 8 }, { x: 4, d: 12 }],
      RB: [{ x: 3, d: -3 }, { x: 6, d: 1.5 }, { x: 7, d: 3 }],       // quick flat
    },
    receivers: PASS_TARGETS,
  },
  {
    name: 'SCREEN',
    kind: 'pass',
    formation: SHOTGUN,
    routes: {
      WR1: [{ x: -17, d: 8 }, { x: -16, d: 40 }],                   // both outside men clear out deep
      WR2: [{ x: 16, d: 8 }, { x: 15, d: 40 }],
      RB: [{ x: 4, d: -4.5 }, { x: 8, d: -3 }, { x: 9.5, d: -2 }],  // slips out behind the line
    },
    receivers: PASS_TARGETS,
  },
  {
    name: 'FLOOD RIGHT',
    kind: 'pass',
    // the back splits out in the right slot: three receivers at three depths on one side
    formation: { ...SHOTGUN, RB: { x: 9, d: -0.8 } },
    routes: {
      WR2: [{ x: 16, d: 12 }, { x: 17, d: 38 }],                   // deep, carrying the corner away
      RB: [{ x: 9, d: 9 }, { x: 21, d: 12 }],                       // out at 10
      WR1: [{ x: -16, d: 2 }, { x: -4, d: 4 }, { x: 11, d: 5 }],     // drag underneath into the flat
    },
    receivers: PASS_TARGETS,
  },
  {
    name: 'HAIL MARY',
    kind: 'pass',
    formation: { ...SHOTGUN, RB: { x: -9, d: -0.8 } },
    routes: {
      WR1: [{ x: -17, d: 20 }, { x: -6, d: 45 }],                  // everybody to the same deep spot
      WR2: [{ x: 16, d: 20 }, { x: 6, d: 45 }],
      RB: [{ x: -9, d: 20 }, { x: 0, d: 44 }],
    },
    receivers: PASS_TARGETS,
  },
  {
    name: 'HB DIVE',
    kind: 'run',
    // receivers in tight so they can crack down on the linebackers
    formation: { ...SHOTGUN, WR1: { x: -6, d: -0.8 }, WR2: { x: 6, d: -0.8 } },
    routes: {
      RB: [{ x: 0.4, d: -4.4 }, { x: -0.8, d: 0 }, { x: -0.8, d: 8 }],
    },
    handoff: { to: 'RB', mesh: { x: 0.4, d: -4.4 } },
    blocks: { WR1: 'LB1', WR2: 'LB2' },
  },
  {
    name: 'HB SWEEP',
    kind: 'run',
    // the back lines up on the LEFT so he's already heading right when he takes it;
    // a slot receiver on the right leads the way
    formation: { ...SHOTGUN, RB: { x: -1.6, d: -5.2 }, WR2: { x: 9, d: -0.8 } },
    routes: {
      RB: [{ x: 0.6, d: -4.8 }, { x: 6.5, d: -3.6 }, { x: 11.5, d: -0.3 }, { x: 12, d: 12 }],
    },
    handoff: { to: 'RB', mesh: { x: 0.6, d: -4.8 } },
    blocks: { WR2: 'LB2', WR1: 'DB1' },
  },
  {
    name: 'TOSS LEFT',
    kind: 'run',
    // the sweep, flipped: the back lines up right and bends it round the left end
    formation: { ...SHOTGUN, RB: { x: 1.6, d: -5.2 }, WR1: { x: -9, d: -0.8 } },
    routes: {
      RB: [{ x: -0.6, d: -4.8 }, { x: -6.5, d: -3.6 }, { x: -11.5, d: -0.3 }, { x: -12, d: 12 }],
    },
    handoff: { to: 'RB', mesh: { x: -0.6, d: -4.8 } },
    blocks: { WR1: 'LB1', WR2: 'DB2' },
  },
  {
    name: 'COUNTER',
    kind: 'run',
    // a jab step right to pull the linebackers, then back across to the left
    formation: { ...SHOTGUN, WR1: { x: -7, d: -0.8 }, WR2: { x: 7, d: -0.8 } },
    routes: {
      RB: [{ x: 0.4, d: -4.5 }, { x: 1.8, d: -3.6 }, { x: -2.5, d: -1.6 }, { x: -4, d: 1 }, { x: -4, d: 10 }],
    },
    handoff: { to: 'RB', mesh: { x: 0.4, d: -4.5 } },
    blocks: { WR1: 'LB1', WR2: 'LB2' },
  },
  {
    name: 'OFF TACKLE',
    kind: 'run',
    // from the left, through the hole just outside the right guard, behind a tight end
    formation: { ...SHOTGUN, RB: { x: -1.6, d: -5.2 }, WR2: { x: 4.5, d: -0.9 } },
    routes: {
      RB: [{ x: -0.4, d: -4.6 }, { x: 2.6, d: -2 }, { x: 3.2, d: 0.5 }, { x: 3.5, d: 10 }],
    },
    handoff: { to: 'RB', mesh: { x: -0.4, d: -4.6 } },
    blocks: { WR2: 'LB2', WR1: 'DB1' },
  },
  {
    name: 'QB DRAW',
    kind: 'run',
    // looks like a pass: the receivers go deep, the back blocks, and the QB runs up the middle
    formation: SHOTGUN,
    routes: {
      QB: [{ x: 0, d: -7 }, { x: 0.7, d: -3 }, { x: 0.7, d: 0.5 }, { x: 0.7, d: 10 }], // sells the dropback first
      WR1: [{ x: -17, d: 30 }],
      WR2: [{ x: 16, d: 30 }],
    },
    blocks: { RB: 'LB1' },
  },
  // Special teams: always on the menu. The QB punts and kicks; the back holds.
  {
    name: 'PUNT',
    kind: 'punt',
    formation: {
      C: { x: 0, d: -0.7 }, LG: { x: -1.5, d: -0.9 }, RG: { x: 1.5, d: -0.9 },
      RB: { x: 0.8, d: -5 },                              // the up-back protects the punter
      QB: { x: 0, d: -12 },
      WR1: { x: -15, d: -0.8 }, WR2: { x: 15, d: -0.8 },  // gunners
    },
    routes: {},
  },
  {
    name: 'FIELD GOAL',
    kind: 'fg',
    formation: FG_FORMATION,
    routes: {},
  },
];

/** Not on the menu: these are lined up automatically. */
export const XP_PLAY: OffPlay = { name: 'EXTRA POINT', kind: 'xp', formation: FG_FORMATION, routes: {} };
export const KICKOFF_PLAY: OffPlay = {
  name: 'KICKOFF',
  kind: 'kickoff',
  formation: {
    QB: { x: 0, d: -6 },                                  // the kicker runs up to the tee
    C: { x: -4, d: -1 }, LG: { x: 4, d: -1 }, RG: { x: -12, d: -1 }, RB: { x: 12, d: -1 },
    WR1: { x: -20, d: -1 }, WR2: { x: 20, d: -1 },
  },
  routes: {},
};

export const DEF_PLAYS: DefPlay[] = [
  {
    name: 'MAN',
    formation: {
      DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
      LB1: { x: -4, d: 5 }, LB2: { x: 3.5, d: 5 },
      DB1: { x: 0.5, d: 6, alignTo: 'WR1' }, DB2: { x: -0.5, d: 6, alignTo: 'WR2' },
    },
    assign: {
      DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
      LB1: { type: 'zone', at: { x: 0, d: 11 }, r: 7 },  // middle zone, deep enough to undercut slants
      LB2: { type: 'man', target: 'RB' },
      DB1: { type: 'man', target: 'WR1' },
      DB2: { type: 'man', target: 'WR2' },
    },
  },
  {
    name: 'ZONE',
    formation: {
      DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
      LB1: { x: -4.5, d: 5 }, LB2: { x: 4.5, d: 5 },
      DB1: { x: 4, d: 9, alignTo: 'WR1' }, DB2: { x: -4, d: 9, alignTo: 'WR2' },
    },
    assign: {
      DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
      LB1: { type: 'zone', at: { x: -6, d: 7 }, r: 7 },                // short left
      LB2: { type: 'zone', at: { x: 6, d: 7 }, r: 7 },                 // short right
      DB1: { type: 'zone', at: { x: -10, d: 17 }, r: 13, deep: true }, // deep left half
      DB2: { type: 'zone', at: { x: 10, d: 17 }, r: 13, deep: true },  // deep right half
    },
  },
  {
    name: 'BLITZ',
    formation: {
      DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
      LB1: { x: -1.6, d: 3 }, LB2: { x: 1.6, d: 3 },
      DB1: { x: 0.5, d: 5, alignTo: 'WR1' }, DB2: { x: -0.5, d: 5, alignTo: 'WR2' },
    },
    assign: {
      DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
      LB1: { type: 'rush' }, LB2: { type: 'rush' },                   // five coming; the back is free
      DB1: { type: 'man', target: 'WR1' },
      DB2: { type: 'man', target: 'WR2' },
    },
  },
  {
    name: 'GOAL LINE',
    formation: {
      DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
      LB1: { x: -2, d: 3 }, LB2: { x: 2.5, d: 3 },
      DB1: { x: 0.5, d: 2, alignTo: 'WR1' }, DB2: { x: -0.5, d: 2, alignTo: 'WR2' },
    },
    assign: {
      DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
      LB1: { type: 'man', target: 'RB' },
      LB2: { type: 'rush' },
      DB1: { type: 'man', target: 'WR1', press: true },
      DB2: { type: 'man', target: 'WR2', press: true },
    },
  },
  {
    name: 'PRESS MAN',
    // corners right on the receivers' noses, a robber sitting underneath
    formation: {
      DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
      LB1: { x: 0, d: 7 }, LB2: { x: 3, d: 4.5 },
      DB1: { x: 0.5, d: 1.5, alignTo: 'WR1' }, DB2: { x: -0.5, d: 1.5, alignTo: 'WR2' },
    },
    assign: {
      DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
      LB1: { type: 'zone', at: { x: 0, d: 9 }, r: 8 },
      LB2: { type: 'man', target: 'RB' },
      DB1: { type: 'man', target: 'WR1', press: true },
      DB2: { type: 'man', target: 'WR2', press: true },
    },
  },
  {
    name: '3 DEEP',
    // three over the top, one linebacker underneath: nothing deep, but the short stuff is open
    formation: {
      DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
      LB1: { x: 0, d: 5 }, LB2: { x: 0, d: 12 },
      DB1: { x: 3, d: 10, alignTo: 'WR1' }, DB2: { x: -3, d: 10, alignTo: 'WR2' },
    },
    assign: {
      DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
      LB1: { type: 'zone', at: { x: 0, d: 7 }, r: 10 },
      LB2: { type: 'zone', at: { x: 0, d: 20 }, r: 12, deep: true },
      DB1: { type: 'zone', at: { x: -14, d: 18 }, r: 11, deep: true },
      DB2: { type: 'zone', at: { x: 14, d: 18 }, r: 11, deep: true },
    },
  },
  {
    name: 'CORNER BLITZ',
    // the right-side corner comes off the edge; a linebacker slides out to take his man
    formation: {
      DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
      LB1: { x: -3, d: 4.5 }, LB2: { x: -1.5, d: 6, alignTo: 'WR2' },
      DB1: { x: 0.5, d: 5, alignTo: 'WR1' }, DB2: { x: 6, d: 3 },
    },
    assign: {
      DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
      LB1: { type: 'man', target: 'RB' },
      LB2: { type: 'man', target: 'WR2' },
      DB1: { type: 'man', target: 'WR1' },
      DB2: { type: 'rush' },
    },
  },
  {
    name: 'PREVENT',
    // everyone deep: give up the underneath, never the big one
    formation: {
      DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
      LB1: { x: -6, d: 9 }, LB2: { x: 6, d: 9 },
      DB1: { x: -10, d: 20 }, DB2: { x: 10, d: 20 },
    },
    assign: {
      DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
      LB1: { type: 'zone', at: { x: -7, d: 13 }, r: 9 },
      LB2: { type: 'zone', at: { x: 7, d: 13 }, r: 9 },
      DB1: { type: 'zone', at: { x: -9, d: 28 }, r: 14, deep: true },
      DB2: { type: 'zone', at: { x: 9, d: 28 }, r: 14, deep: true },
    },
  },
];

// Kick defenses: picked automatically when the offense lines up to kick.
// A zone of radius 0 just means "hold this spot"; the kick AI takes over once the ball is in the air.
const hold = (x: number, d: number): DefAssign => ({ type: 'zone', at: { x, d }, r: 0 });

export const PUNT_RETURN: DefPlay = {
  name: 'PUNT RETURN',
  formation: {
    DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
    LB1: { x: -12, d: 6 }, LB2: { x: 12, d: 6 },          // hold up the gunners
    DB2: { x: 4, d: 30 }, DB1: { x: 0, d: 42 },           // DB1 returns
  },
  assign: {
    DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
    LB1: hold(-12, 6), LB2: hold(12, 6), DB2: hold(4, 30), DB1: hold(0, 42),
  },
};

export const FG_BLOCK: DefPlay = {
  name: 'FIELD GOAL BLOCK',
  formation: {
    DL1: { x: -2.4, d: 1 }, DL2: { x: 0, d: 1 }, DL3: { x: 2.4, d: 1 },
    LB1: { x: -4.5, d: 1.5 }, LB2: { x: 4.5, d: 1.5 },
    DB1: { x: -7, d: 8 }, DB2: { x: 7, d: 8 },
  },
  assign: {
    DL1: { type: 'rush' }, DL2: { type: 'rush' }, DL3: { type: 'rush' },
    LB1: { type: 'rush' }, LB2: { type: 'rush' },
    DB1: hold(-7, 8), DB2: hold(7, 8),
  },
};

/** Depths are from a kickoff at the 35; game.ts shifts them for a kickoff from elsewhere. */
export const KICK_RETURN: DefPlay = {
  name: 'KICK RETURN',
  formation: {
    DL1: { x: -10, d: 12 }, DL2: { x: 0, d: 13 }, DL3: { x: 10, d: 12 },
    LB1: { x: -7, d: 32 }, LB2: { x: 7, d: 32 },
    DB2: { x: 6, d: 52 }, DB1: { x: -3, d: 61 },          // DB1 returns
  },
  assign: {
    DL1: hold(-10, 12), DL2: hold(0, 13), DL3: hold(10, 12),
    LB1: hold(-7, 32), LB2: hold(7, 32), DB2: hold(6, 52), DB1: hold(-3, 61),
  },
};
