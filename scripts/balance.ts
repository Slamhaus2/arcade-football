// Balance probe.
//   npm run balance
// 1. CPU vs CPU games: average gain, big plays and touchdowns for every offense/defense pairing.
// 2. A human QB who always scrambles wide then upfield, against each defense
//    (the pocket/contain rules should make this a gamble, not a free first down).

import { Game, type Input } from '../shared/game';
import { DEF_PLAYS } from '../shared/plays';

const GAMES = Number(process.argv[2] ?? 3);
const by: Record<string, { n: number; yds: number; big: number; td: number }> = {};
let plays = 0, tds = 0;
for (let k = 0; k < GAMES; k++) {
  const g = new Game([false, false]);
  let last = g.phase, los = 0, key = '', off = 0;
  for (let i = 0; i < 400000 && g.phase !== 'final'; i++) {
    g.step([null, null]);
    if (last === 'presnap' && g.phase === 'live') { los = g.los; key = g.offPlay.kind === 'pass' || g.offPlay.kind === 'run' ? `${g.offPlay.name} vs ${g.defPlay.name}` : ''; off = g.offense; }
    if (last === 'live' && g.phase === 'whistle' && key) {
      const s = (by[key] ??= { n: 0, yds: 0, big: 0, td: 0 });
      const td = g.msg.includes('TOUCHDOWN') && !g.msg.includes('INTERCEPTED');
      const yds = g.offense === off ? Math.round((g.los - los) * g.dir) : 0;
      s.n++; plays++;
      if (td) { s.td++; tds++; } else s.yds += yds;
      if (td || yds >= 20) s.big++;
    }
    last = g.phase;
  }
}
console.log(`CPU vs CPU, ${GAMES} games: ${plays} plays, ${tds} TDs (${(100 * tds / plays).toFixed(1)} per 100 plays)`);
for (const [k, s] of Object.entries(by).sort()) {
  console.log(`  ${k.padEnd(24)} n=${String(s.n).padStart(3)}  avg ${(s.yds / Math.max(1, s.n - s.td)).toFixed(1).padStart(5)} yds  20+ ${String(s.big).padStart(2)}  TD ${s.td}`);
}

console.log('\nAlways-scramble QB:');
for (let d = 0; d < 3; d++) {
  let n = 0, yds = 0, sacks = 0;
  for (let k = 0; k < 100; k++) {
    const g = new Game([true, false]);
    g.offense = 0;
    (g as any).resetDrive();
    g.calls = [0, d];
    (g as any).finishPlaycall();
    const side = k % 2 ? 1 : -1, los = g.los, dir = g.dir;
    g.step([{ mx: 0, mz: 0, turbo: false, press: new Set(['snap']), call: null } as Input, null]);
    for (let i = 0; i < 600 && g.phase === 'live'; i++) {
      const q = g.ctl[0] >= 0 ? g.players[g.ctl[0]] : null;
      let mx = 0, mz = 0;
      if (q) {
        const behind = (q.z - g.los) * g.dir <= 0.5;
        if (behind && Math.abs(q.x - g.spotX) < 12) { mx = side; mz = -0.25 * g.dir; } else { mx = side * 0.2; mz = g.dir; }
      }
      g.step([{ mx, mz, turbo: true, press: new Set(), call: null }, null]);
    }
    n++;
    yds += g.msg.includes('TOUCHDOWN') ? 75 : (g.los - los) * dir;
    if (g.msg.includes('SACK')) sacks++;
  }
  console.log(`  vs ${DEF_PLAYS[d].name.padEnd(6)} avg ${(yds / n).toFixed(1)} yds, sacked ${sacks}%`);
}
