// Online rooms, end to end, against a running server:
//   RECONNECT_SECS=3 PORT=3199 npm start   (or dev), then
//   PORT=3199 npx tsx scripts/net-test.ts
// Two scripted players create and join a room, play, drop and reconnect, and leave.

import WebSocket from 'ws';
import type { ClientMsg, LobbyMsg, ServerMsg, SnapMsg } from '../shared/types';

const URL = `ws://localhost:${process.env.PORT ?? 3199}/ws`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures++; };

class Player {
  ws!: WebSocket;
  lobby: LobbyMsg | null = null;
  snap: SnapMsg | null = null;
  snaps = 0;
  notices: string[] = [];
  errors: string[] = [];
  inits = 0;
  names: string[] = [];
  seq = 0;
  plays = 0;
  private lastPhase = '';
  constructor(readonly name: string) {}

  async open() {
    this.ws = new WebSocket(URL);
    this.ws.on('message', (d) => this.on(JSON.parse(String(d)) as ServerMsg));
    await new Promise((r) => this.ws.once('open', r));
  }
  close() { this.ws.close(); }
  send(m: ClientMsg) { this.ws.send(JSON.stringify(m)); }

  private on(m: ServerMsg) {
    if (m.t === 'lobby') this.lobby = m;
    else if (m.t === 'init') { this.inits++; this.names = m.names; }
    else if (m.t === 'notice') this.notices.push(m.text);
    else if (m.t === 'error') this.errors.push(m.text);
    else if (m.t === 's') {
      this.snap = m;
      this.snaps++;
      if (this.lastPhase === 'live' && m.phase === 'whistle') this.plays++;
      this.lastPhase = m.phase;
      this.act(m);
    }
  }

  /** Just enough of a player to keep the game moving. */
  private act(s: SnapMsg) {
    const p = s.hud.prompt;
    const press: string[] = [];
    if (p === 'call') this.send({ t: 'call', idx: 0 });
    if (p === 'snap' && Math.random() < 0.1) press.push('snap');
    if (p === 'kick' && Math.random() < 0.1) this.send({ t: 'kick', aim: 0, power: 0.8, acc: 0.1 });
    if (p === 'throw' && Math.random() < 0.05) press.push('pass0', 'release');
    if (p === 'final') press.push('snap');
    this.send({ t: 'in', seq: ++this.seq, mx: 0, mz: s.hud.dir, turbo: false, press: press as never });
  }
}

const a = new Player('A'), b = new Player('B'), c = new Player('C');
await a.open();
a.send({ t: 'create', mode: 'versus' });
await sleep(300);
const code = a.lobby?.code ?? '';
check(/^[A-Z]{4}$/.test(code) && a.lobby?.you === 0, `A created room ${code}, sits HOME`);

await b.open();
b.send({ t: 'join', code: code.toLowerCase() });
await sleep(300);
check(b.lobby?.you === 1, 'B joined by code, sits AWAY');
check(a.lobby?.seats[1].state === 'here', 'A sees B in the lobby');

b.send({ t: 'side', team: 0 });
await sleep(200);
check(b.lobby?.you === 1, "B can't take A's side");

// team names: cleaned up and cut to 8, shown to both in the lobby
a.send({ t: 'name', name: '  sharks!! ' });
b.send({ t: 'name', name: 'longname12345' });
await sleep(300);
check(a.lobby?.names.join() === 'SHARKS,LONGNAME', `names cleaned and cut to 8 (${a.lobby?.names})`);
b.send({ t: 'name', name: '' });
await sleep(200);
check(a.lobby?.names[1] === 'AWAY', 'an empty name falls back to AWAY');
b.send({ t: 'name', name: 'Comets' });
await sleep(200);

a.send({ t: 'ready', ready: true });
await sleep(200);
check(a.inits === 0, 'no start with only one player ready');
b.send({ t: 'ready', ready: true });
await sleep(400);
check(a.inits === 1 && b.inits === 1, 'both ready: the game starts for both');
check(a.names.join() === 'SHARKS,COMETS' && b.names.join() === 'SHARKS,COMETS', `both get the names at kickoff (${b.names})`);
b.send({ t: 'name', name: 'NOPE' });

await sleep(12000);
check(a.snaps > 300 && b.snaps > 300, `snapshots flowing (A ${a.snaps}, B ${b.snaps})`);
check(a.snap!.hud.you === 0 && b.snap!.hud.you === 1, 'each sees the game from his own side');
check(a.snap!.ack > 0 && a.snap!.ack <= a.seq, `inputs acknowledged (ack ${a.snap!.ack} of ${a.seq})`);
check(a.plays + b.plays > 0, `plays are being run (${Math.max(a.plays, b.plays)})`);

// A pauses: the game and the clock stop for both, B is told who paused
a.send({ t: 'pause', on: true });
await sleep(300);
const held = b.snaps;
await sleep(800);
check(b.snaps === held, 'pause stops the game for both players');
check(b.notices.includes('SHARKS PAUSED THE GAME'), 'B is told SHARKS paused');
b.send({ t: 'pause', on: true });
a.send({ t: 'pause', on: false });
await sleep(500);
check(b.snaps === held, 'still stopped while B has paused too');
b.send({ t: 'pause', on: false });
await sleep(500);
check(b.snaps > held + 5, 'game resumes when nobody is paused');
check(b.notices[b.notices.length - 1] === '', 'pause notice cleared');

const tok = b.lobby!.token;
b.close();
await sleep(700);
const frozen = a.snaps;
await sleep(700);
check(a.snaps === frozen, 'game pauses while B is away');
check(a.notices.some((n) => n.includes('COMETS DISCONNECTED')), 'A is told B dropped');

// B comes back with his token
const b2 = new Player('B2');
await b2.open();
b2.send({ t: 'join', code, token: tok });
await sleep(600);
check(b2.inits === 1 && b2.lobby?.you === 1, 'B reconnects to his seat');
check(b2.names[1] === 'COMETS', "names can't change once the game is on");
check(a.snaps > frozen + 5, 'game resumes');
check(a.notices[a.notices.length - 1] === '', 'notice cleared');

// a third player can't get in
await c.open();
c.send({ t: 'join', code });
await sleep(300);
check(c.errors.includes('THAT GAME IS FULL'), 'a third player is turned away');

// B drops for too long: the computer takes AWAY
b2.close();
await sleep(4500);
check(a.notices.some((n) => n.includes('COMPUTER TAKES OVER')), 'computer takes over after the wait');
const resumed = a.snaps;
await sleep(500);
check(a.snaps > resumed, 'game carries on against the computer');

// ...and B can still come back and take his team back
const b3 = new Player('B3');
await b3.open();
b3.send({ t: 'join', code, token: tok });
await sleep(500);
check(b3.inits === 1 && a.notices.some((n) => n.includes('COMETS IS BACK')), 'B takes his team back from the computer');

// A leaves for good
a.send({ t: 'leave' });
await sleep(400);
check(b3.notices.some((n) => n.includes('SHARKS LEFT')), 'B is told A left; the computer plays HOME');

// a game against the computer starts straight away
const d = new Player('D');
await d.open();
d.send({ t: 'create', mode: 'cpu' });
await sleep(500);
check(d.inits === 1 && d.snaps > 5, 'a computer game starts immediately');
check(d.lobby?.code !== code, 'it gets its own room');

for (const p of [b3, c, d]) p.close();
console.log(failures ? `${failures} FAILED` : 'all online checks passed');
process.exit(failures ? 1 : 0);
