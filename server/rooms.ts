// Rooms. Each room is one game with two seats (HOME and AWAY). A room is either
// you against the computer, or an online room your friend joins with its code.
//
// Seats are held by a token the browser keeps, so a dropped connection or a page
// refresh puts you straight back in your seat. While a player is away the game
// pauses; if they're not back in RECONNECT_SECS, the computer takes their team
// (they can still come back and take it over again).

import { randomBytes } from 'node:crypto';
import type { WebSocket } from 'ws';
import { TEAM_NAMES, TICK_HZ, cleanTeamName } from '../shared/constants';
import { Game, type Input } from '../shared/game';
import { ITEMS } from '../shared/items';
import type { ClientMsg, InitMsg, LobbyMsg, Press, RoomMode, SeatInfo, ServerMsg, Team } from '../shared/types';

const RECONNECT_SECS = Number(process.env.RECONNECT_SECS) || 60;
const EMPTY_ROOM_SECS = Number(process.env.EMPTY_ROOM_SECS) || 300;
/** Testing only: pretend the network adds this much delay each way. */
const LAG_MS = Number(process.env.LAG_MS) || 0;

const PRESSES: Press[] = ['snap', 'pass0', 'pass1', 'pass2', 'release', 'juke', 'spin', 'dive', 'kneel', 'tackle', 'switch', 'pick', 'item'];
const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // no I, L or O to misread
const later = (fn: () => void) => (LAG_MS ? setTimeout(fn, LAG_MS) : fn());
const idleInput = (): Input => ({ mx: 0, mz: 0, turbo: false, press: new Set(), call: null, kick: null, buy: null });

// ---------------------------------------------------------------- connections

/** One browser tab's socket. It belongs to at most one room. */
export class Conn {
  room: Room | null = null;
  team: Team | null = null;

  constructor(readonly ws: WebSocket, private rooms: Rooms) {
    ws.on('message', (data) => later(() => this.onMessage(data.toString())));
    ws.on('close', () => later(() => this.room?.disconnected(this)));
    ws.on('error', () => {});
  }

  send(msg: ServerMsg) {
    const text = JSON.stringify(msg);
    later(() => { if (this.ws.readyState === 1) this.ws.send(text); });
  }

  private onMessage(raw: string) {
    let msg: ClientMsg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.t === 'create') {
      this.room?.leave(this);
      this.rooms.create(msg.mode === 'versus' ? 'versus' : 'cpu').join(this);
    } else if (msg.t === 'join') {
      const room = this.rooms.get(String(msg.code ?? '').toUpperCase().trim());
      if (!room) return this.send({ t: 'error', text: 'NO GAME WITH THAT CODE' });
      if (room !== this.room) this.room?.leave(this);
      room.join(this, typeof msg.token === 'string' ? msg.token : undefined);
    } else {
      this.room?.onMessage(this, msg);
    }
  }
}

// ---------------------------------------------------------------- rooms

interface Seat {
  token: string;            // '' = open
  conn: Conn | null;
  ready: boolean;
  awaySince: number | null; // when the holder's connection dropped
  cpu: boolean;             // the computer has taken this team over
  input: Input;
  seq: number;              // last input number received
  paused: boolean;          // has the pause menu open: the game stops for everyone
  name: string;             // the team name this player picked ('' = the default)
}

const openSeat = (): Seat => ({ token: '', conn: null, ready: false, awaySince: null, cpu: false, input: idleInput(), seq: 0, paused: false, name: '' });

export class Room {
  readonly seats: [Seat, Seat] = [openSeat(), openSeat()];
  game: Game | null = null;
  lastActive = Date.now();
  private timer: NodeJS.Timeout | null = null;
  private notice = '';
  private noticeUntil = 0;

  constructor(readonly code: string, readonly mode: RoomMode, private rooms: Rooms) {}

  get started() {
    return this.game !== null;
  }

  join(conn: Conn, token?: string) {
    const mine = this.seats.findIndex((x) => token && x.token === token);
    let t: Team;
    if (mine >= 0) {
      // reclaiming a seat: from a reconnect, a refresh, or another tab
      t = mine as Team;
      const old = this.seats[t].conn;
      if (old && old !== conn) {
        old.send({ t: 'error', text: 'THIS GAME WAS OPENED IN ANOTHER TAB' });
        old.room = null;
        old.team = null;
      }
    } else {
      const open = (this.mode === 'cpu' ? [0] : [0, 1]) as Team[];
      const free = open.find((i) => !this.seats[i].token);
      if (free === undefined) return conn.send({ t: 'error', text: 'THAT GAME IS FULL' });
      t = free;
      this.seats[t].token = randomBytes(9).toString('base64url');
    }
    const s = this.seats[t];
    s.conn = conn;
    s.awaySince = null;
    s.paused = false; // a refresh closes the pause menu, so don't stay stuck
    s.input = idleInput();
    conn.room = this;
    conn.team = t;
    this.lastActive = Date.now();
    if (this.game && s.cpu) {
      s.cpu = false;
      this.game.setHuman(t, true);
      this.flash(`${this.teamName(t)} IS BACK`);
    }
    if (this.game) this.sendInit(conn, t);       // back into a game already under way
    else if (this.mode === 'cpu') this.start();  // a game against the computer starts right away
    this.broadcastLobby();
    this.updateNotice();
  }

  /** The socket closed: hold the seat for a while. */
  disconnected(conn: Conn) {
    const t = conn.team;
    if (t === null || this.seats[t].conn !== conn) return;
    const s = this.seats[t];
    s.conn = null;
    s.awaySince = Date.now();
    s.ready = false;
    s.paused = false;
    s.input = idleInput();
    this.broadcastLobby();
    this.updateNotice();
  }

  /** Left on purpose: the seat is given up. */
  leave(conn: Conn) {
    const t = conn.team;
    conn.room = null;
    conn.team = null;
    if (t === null || this.seats[t].conn !== conn) return;
    if (this.mode === 'cpu') return this.close();
    if (this.game) {
      this.game.setHuman(t, false);
      this.seats[t] = { ...openSeat(), cpu: true };
      this.flash(`${this.teamName(t)} LEFT  ·  THE COMPUTER TAKES OVER`);
    } else {
      this.seats[t] = openSeat();
    }
    this.broadcastLobby();
  }

  onMessage(conn: Conn, msg: ClientMsg) {
    const t = conn.team;
    if (t === null || this.seats[t].conn !== conn) return;
    const s = this.seats[t];
    this.lastActive = Date.now();
    switch (msg.t) {
      case 'in': {
        const len = Math.hypot(msg.mx, msg.mz);
        const k = len > 1 ? 1 / len : 1;
        s.input.mx = Number.isFinite(msg.mx) ? msg.mx * k : 0;
        s.input.mz = Number.isFinite(msg.mz) ? msg.mz * k : 0;
        s.input.turbo = !!msg.turbo;
        if (Number.isFinite(msg.seq) && msg.seq > s.seq) s.seq = msg.seq;
        // presses stay queued until a tick consumes them
        for (const p of msg.press ?? []) if (PRESSES.includes(p)) s.input.press.add(p);
        break;
      }
      case 'call':
        if (Number.isInteger(msg.idx) && msg.idx >= 0 && msg.idx < 40) s.input.call = msg.idx;
        break;
      case 'buy':
        if (ITEMS.some((d) => d.kind === msg.item)) s.input.buy = msg.item;
        break;
      case 'kick': {
        const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
        s.input.kick = { aim: n(msg.aim), power: n(msg.power), acc: n(msg.acc) };
        break;
      }
      case 'side': {
        const to = msg.team === 1 ? 1 : 0;
        if (this.game || this.mode !== 'versus' || to === t || this.seats[to].token) return;
        this.seats[to] = { ...s, ready: false };
        this.seats[t] = openSeat();
        conn.team = to;
        this.broadcastLobby();
        break;
      }
      case 'ready':
        if (this.game) return;
        s.ready = !!msg.ready;
        if (this.seats.every((x) => x.conn && x.ready)) this.start();
        this.broadcastLobby();
        break;
      case 'pause':
        // either player can stop the game (and the clock); it carries on when nobody's paused
        if (!this.game || s.paused === !!msg.on) return;
        s.paused = !!msg.on;
        this.updateNotice();
        break;
      case 'name':
        // online games only, and fixed once the game has started
        if (this.game || this.mode !== 'versus') return;
        s.name = cleanTeamName(msg.name).trim();
        this.broadcastLobby();
        break;
      case 'leave':
        this.leave(conn);
        break;
    }
  }

  private start() {
    this.game = new Game([true, this.mode === 'versus'], this.names());
    // testing only: AF_CASH=5000 npm run dev starts both teams rich, to try the shop
    const cash = Number(process.env.AF_CASH);
    if (cash > 0) this.game.cash = [cash, cash];
    this.seats.forEach((s, t) => { if (s.conn) this.sendInit(s.conn, t as Team); });
    this.timer = setInterval(() => this.tick(), 1000 / TICK_HZ);
  }

  private sendInit(conn: Conn, t: Team) {
    const init: InitMsg = { t: 'init', you: t, roster: this.game!.roster(), names: this.game!.names };
    conn.send(init);
  }

  /** Seats whose player dropped and hasn't been replaced by the computer: the game waits for them. */
  private waitingFor(): Team[] {
    return ([0, 1] as Team[]).filter((t) => this.seats[t].token && !this.seats[t].conn && !this.seats[t].cpu);
  }

  private tick() {
    const g = this.game!;
    const now = Date.now();
    // too long away: the computer takes the team (versus only; a CPU room just waits)
    for (const t of this.waitingFor()) {
      const s = this.seats[t];
      if (this.mode === 'versus' && s.awaySince !== null && now - s.awaySince > RECONNECT_SECS * 1000) {
        s.cpu = true;
        g.setHuman(t, false);
        this.flash(`${this.teamName(t)} DIDN'T COME BACK  ·  THE COMPUTER TAKES OVER`);
        this.broadcastLobby();
      }
    }
    this.updateNotice();
    if (this.waitingFor().length || this.seats.some((s) => s.paused)) {
      // stopped: drop button presses made meanwhile so they don't all fire on resume
      for (const s of this.seats) { s.input.press.clear(); s.input.call = null; s.input.kick = null; s.input.buy = null; }
      return;
    }

    g.step(this.seats.map((s, t) => (g.humans[t] ? s.input : null)));
    for (const [t, s] of this.seats.entries()) {
      s.input.press.clear();
      s.input.call = null;
      s.input.kick = null;
      s.input.buy = null;
      if (!s.conn) continue;
      const snap = g.snapshot(t as Team);
      snap.ack = s.seq;
      s.conn.send(snap);
    }
  }

  // ---------------------------------------------------------------- what the players see

  /** The names as shown: fixed when the game starts, otherwise what each seat picked. */
  private names(): [string, string] {
    if (this.game) return this.game.names;
    return [0, 1].map((t) => (this.mode === 'versus' && this.seats[t].name) || TEAM_NAMES[t]) as [string, string];
  }

  private teamName(t: Team) {
    return this.names()[t];
  }

  private flash(text: string) {
    this.notice = text;
    this.noticeUntil = Date.now() + 5000;
    this.sendNotice(text);
  }

  private updateNotice() {
    if (this.noticeUntil && Date.now() < this.noticeUntil) return;
    this.noticeUntil = 0;
    let text = '';
    const away = this.waitingFor();
    if (this.game && away.length) {
      const t = away[0];
      const since = this.seats[t].awaySince ?? Date.now();
      const left = Math.max(0, Math.ceil(RECONNECT_SECS - (Date.now() - since) / 1000));
      text = this.mode === 'versus'
        ? `${this.teamName(t)} DISCONNECTED  ·  WAITING ${left}s`
        : 'PAUSED';
    } else if (this.game) {
      const who = ([0, 1] as Team[]).filter((t) => this.seats[t].paused);
      if (who.length) text = this.mode === 'versus' ? `${this.teamName(who[0])} PAUSED THE GAME` : 'PAUSED';
    }
    if (text !== this.notice) {
      this.notice = text;
      this.sendNotice(text);
    }
  }

  private sendNotice(text: string) {
    for (const s of this.seats) s.conn?.send({ t: 'notice', text });
  }

  private broadcastLobby() {
    for (const [t, s] of this.seats.entries()) {
      if (!s.conn) continue;
      const seats = this.seats.map((x, i): SeatInfo => ({
        state: x.cpu ? 'cpu' : !x.token ? 'open' : x.conn ? 'here' : 'away',
        ready: x.ready,
        you: i === t,
      })) as [SeatInfo, SeatInfo];
      if (this.mode === 'cpu') seats[1] = { state: 'cpu', ready: true, you: false };
      const msg: LobbyMsg = { t: 'lobby', code: this.code, mode: this.mode, token: s.token, you: t as Team, seats, names: this.names(), started: this.started };
      s.conn.send(msg);
    }
  }

  /** In the lobby, a seat whose player vanished is opened up again after a while. */
  sweep() {
    if (this.game) return;
    let changed = false;
    for (const [t, s] of this.seats.entries()) {
      if (s.token && !s.conn && s.awaySince !== null && Date.now() - s.awaySince > RECONNECT_SECS * 1000) {
        this.seats[t] = openSeat();
        changed = true;
      }
    }
    if (changed) this.broadcastLobby();
  }

  get empty() {
    return this.seats.every((s) => !s.conn);
  }

  close() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.rooms.remove(this.code);
  }
}

// ---------------------------------------------------------------- the room list

export class Rooms {
  private rooms = new Map<string, Room>();

  constructor() {
    // rooms nobody's been in for a while are closed
    setInterval(() => {
      for (const r of this.rooms.values()) {
        r.sweep();
        if (r.empty && Date.now() - r.lastActive > EMPTY_ROOM_SECS * 1000) r.close();
      }
    }, 10_000).unref();
  }

  create(mode: RoomMode): Room {
    let code = '';
    do {
      code = Array.from({ length: 4 }, () => CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)]).join('');
    } while (this.rooms.has(code));
    const room = new Room(code, mode, this);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string) {
    return this.rooms.get(code);
  }

  remove(code: string) {
    this.rooms.delete(code);
  }
}
