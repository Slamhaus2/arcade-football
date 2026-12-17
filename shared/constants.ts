// World units are yards. x runs sideline to sideline, z runs end zone to end zone,
// y is up. The home goal line is at z = -GOAL_Z, the away goal line at z = +GOAL_Z.

export const TICK_HZ = 30;
export const DT = 1 / TICK_HZ;

export const FIELD_HALF_W = 160 / 3 / 2; // 53⅓ yards wide
export const GOAL_Z = 50;                // goal lines
export const END_Z = 60;                 // back of the end zones
export const HASH_X = 3.08;              // hash marks (18'6" apart)

export const PLAYER_R = 0.45;            // body radius for collisions
export const ACCEL = 24;                 // yd/s² toward the wanted velocity
export const TURBO_MULT = 1.22;
export const PURSUIT_MULT = 1.2;       // computer defenders sprint when chasing the ball
export const READ_DELAY = 0.35;        // seconds before the defense reacts to a handoff or catch
// Coverage strength knobs (turn these to make the computer defense easier or harder)
export const COVER_READ_TICKS = 3;     // man coverage reacts to where the receiver was this many ticks ago (was 7)
export const COVER_ANTICIPATE = 0.6;   // 0..1: how much a cover man reads the receiver's route instead of just chasing him
export const ZONE_STICK = 1.5;
export const WINDUP_READ = 0.08;       // seconds into the QB's windup before cover men read where he's looking and break
export const THROW_REACT_COVER = 4;    // ticks after the release before the man covering the target goes for the ball (was 12)
export const THROW_REACT = 8;          // ...and everyone else in range
export const TIE_BREAKUP = 0.3;        // defender reaches the ball as soon as the receiver: chance it's broken up...
export const TIE_PICK = 0.05;          // ...or picked off (the rest are caught as normal)
export const TIE_MARGIN = 0.3;         // "as soon as": within this many yards of the receiver's distance to the ball
export const SCRAMBLE_CHASE = 1.2;     // D-line sprint speed after a QB who's left the pocket (1 = normal speed)
export const TEND_STRENGTH = 1;        // 0 = CPU play calls ignore your tendencies, 1 = full, >1 = exaggerated         // a zone defender keeps his receiver unless another is this much more dangerous
export const TURBO_DRAIN = 0.45;         // stamina per second while sprinting (stamina is 0..1)
export const TURBO_REGEN = 0.3;
export const TURBO_REST = 0.6;           // seconds off the button before stamina starts coming back
export const TURBO_RECOVER = 1;          // run it dry and you're winded: no turbo until it's full again

/** Turbo stamina, shared by the server and the browser's prediction so they agree. */
export interface Stamina { stamina: number; winded: boolean; rest: number }
/** True when he can sprint right now with the button held. */
export function canTurbo(s: Stamina, pressed: boolean): boolean {
  return pressed && !s.winded && s.stamina > 0;
}
export function stepStamina(s: Stamina, sprinting: boolean, dt: number) {
  if (sprinting) {
    s.stamina = Math.max(0, s.stamina - TURBO_DRAIN * dt);
    s.rest = 0;
    if (s.stamina <= 0) s.winded = true;
  } else {
    s.rest += dt;
    if (s.rest >= TURBO_REST) s.stamina = Math.min(1, s.stamina + TURBO_REGEN * dt);
    if (s.winded && s.stamina >= TURBO_RECOVER) s.winded = false;
  }
}

export const TACKLE_RANGE = 0.95;
export const PASS_SPEED = 23;            // yd/s, horizontal, for short throws
export const PASS_SPEED_MIN = 15;        // long bombs hang in the air
export const SNAP_TIME = 0.35;
export const WHISTLE_PAUSE = 2.6;        // seconds between the whistle and the next lineup

// Top speeds (yd/s) by position
export const SPEED: Record<string, number> = {
  QB: 6.8, RB: 7.6, WR: 7.8, OL: 5.6,
  DL: 6.1, LB: 7.0, DB: 7.5,
};

// Game flow
export const QUARTER_SECS = 90;          // 1:30 quarters; the clock only runs during plays
export const PLAYCALL_SECS = 30;         // time to shop and pick a play
/** Off for now so the shop can be looked over at leisure: play calling waits for both picks. */
export const PLAYCALL_CLOCK = false;
export const BREAK_PAUSE = 3;            // end of quarter / halftime / overtime banners
export const LATE_HIT_WINDOW = 1.0;      // seconds after the whistle you can still lay a hit
export const PLAY_CLOCK = 20;            // seconds to snap (or kick) once lined up, or it's delay of game
export const CPU_SNAP_DELAY = 1.4;       // how long the computer offense waits before snapping

// Moves
export const JUKE_TIME = 0.35;
export const SPIN_TIME = 0.6;
export const MOVE_COOLDOWN = 1.0;
export const DIVE_TIME = 0.45;           // ball carrier dive, then he's down
export const LUNGE_TIME = 0.4;           // dive tackle
export const LUNGE_RANGE = 1.5;
export const POCKET_HALF_W = 4.5;        // QB further than this from the ball is out of the pocket

export const TEAM_NAMES = ['HOME', 'AWAY'] as const;
/** Online players name their own team. The pixel font has letters, digits and spaces; 8 is what fits. */
export const TEAM_NAME_MAX = 8;
export function cleanTeamName(raw: unknown): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, '').replace(/ +/g, ' ').trimStart().slice(0, TEAM_NAME_MAX);
}

// Passing: tap the throw button for a lob, hold it for a bullet
export const WINDUP_MIN = 0.22;          // the shortest windup, for a tap
export const WINDUP_MAX = 0.5;           // held this long, the ball comes out as a full bullet
export const LOB_HOLD = 0.12;            // held less than this: full lob
export const BULLET_HOLD = 0.42;         // held at least this: full bullet

// Kicking. The meter gives power 0..1 and accuracy -1..1 (0 = dead centre);
// kickoffs and punts are also aimed -1..1 (positive = the kicker's right).
export const KICK_AIM_MAX = 0.3;         // radians at full aim
export const KICK_HOOK_MAX = 0.25;       // radians of hook on a kickoff / punt at the worst accuracy
export const FG_HOOK_MAX = 0.16;         // ...and on a field goal or extra point
export const KICKOFF_YARD = 35;          // kick off from your own 35 (20 after a safety)
export const XP_YARD = 10;               // extra points are snapped from the 10
export const TWO_PT_YARD = 2;            // two-point tries are run from the 2
export const FG_SNAP_DEPTH = 7;          // the holder is 7 yards behind the line
export const PUNT_SNAP_DEPTH = 12;
export const CROSSBAR_Y = 3.33;          // 10 feet
export const POST_HALF_W = HASH_X;       // the uprights line up with the hashes
