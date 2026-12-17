// Client-side prediction for the one player you're steering: he moves the moment
// you push the stick instead of a network round trip later. We take his last
// position from the server and replay, with the same movement rules the server
// uses, every input the server hadn't applied yet (snapshot `ack`). The server
// stays in charge: collisions, blocks, tackles and moves all come from it, and
// we stop predicting while he's mid-move or down.

import { END_Z, FIELD_HALF_W, TURBO_MULT, canTurbo, stepStamina, type Stamina } from '../shared/constants';
import { MOUNTS, MOUNT_OF_CODE, steerMount, type MountKind } from '../shared/items';
import type { SnapMsg } from '../shared/types';

interface Sent {
  seq: number;
  mx: number;
  mz: number;
  turbo: boolean;
  dt: number; // how long this input was held before the next one went out
}

export interface Predicted {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

const sent: Sent[] = [];
let seq = 0;

/** Number the next input and remember it for replay. */
export function nextInput(mx: number, mz: number, turbo: boolean, dt: number): number {
  seq++;
  sent.push({ seq, mx, mz, turbo, dt });
  if (sent.length > 240) sent.shift();
  return seq;
}

/** Where your player is now, as far as we can tell; null when we shouldn't guess. */
export function predict(snap: SnapMsg): Predicted | null {
  while (sent.length && sent[0].seq <= snap.ack) sent.shift();
  const me = snap.me;
  if (!me || !snap.ctlActive || me[6] === 0) return null;
  const st = { x: me[0], z: me[1], vx: me[2], vz: me[3], stamina: me[5], winded: me[7] === 1, rest: me[8] };
  const top = me[4], planted = me[6] === 2;
  const ride = { kind: MOUNT_OF_CODE[me[10]] ?? null, age: me[11], accel: me[9] };
  for (const s of sent) {
    let left = s.dt;
    while (left > 1e-4) {
      const dt = Math.min(left, 1 / 30);
      left -= dt;
      step(st, s, top, planted, ride, dt);
      ride.age += dt;
    }
  }
  return st;
}

/** The server's movement for a human-steered player (game.ts wantedVelocity + move). */
function step(st: Predicted & Stamina, s: Sent, top: number, planted: boolean,
  ride: { kind: MountKind | null; age: number; accel: number }, dt: number) {
  const len = Math.hypot(s.mx, s.mz);
  const k = len > 1 ? 1 / len : 1;
  const turbo = canTurbo(st, s.turbo) && len > 0.2 && !planted;
  const speed = top * (turbo ? TURBO_MULT : 1);
  const want = steerMount(ride.kind, ride.age, s.mx * k, s.mz * k);
  let dvx = want.x * speed - st.vx, dvz = want.z * speed - st.vz;
  const dv = Math.hypot(dvx, dvz);
  const a = ride.accel * dt;
  if (dv > a) { dvx *= a / dv; dvz *= a / dv; }
  st.vx += dvx;
  st.vz += dvz;
  st.x += st.vx * dt;
  st.z += st.vz * dt;
  stepStamina(st, turbo && !(ride.kind && MOUNTS[ride.kind].freeTurbo), dt);
  st.x = Math.max(-FIELD_HALF_W - 4, Math.min(FIELD_HALF_W + 4, st.x));
  st.z = Math.max(-END_Z - 3, Math.min(END_Z + 3, st.z));
}
