// Big moments: fireworks over the stands, camera shake, the first-down line flashing,
// and the result splash after the whistle ("TOUCHDOWN!", "SACK!", "FIRST DOWN!").
// Everything here is cosmetic and runs only in the browser.

import * as THREE from 'three';
import { END_Z } from '../shared/constants';
import type { PlayResult } from '../shared/types';
import { TEAMS } from './teams';

const MAX = 900;          // fireworks particles alive at once
const GRAVITY = 9;

export function buildEffects(scene: THREE.Scene, firstLine: THREE.Mesh) {
  // ---------------------------------------------------------------- fireworks
  const pos = new Float32Array(MAX * 3).fill(-999);
  const col = new Float32Array(MAX * 3);
  const vel = new Float32Array(MAX * 3);
  const life = new Float32Array(MAX);
  let next = 0;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const sparks = new THREE.Points(geo, new THREE.PointsMaterial({ size: 2, sizeAttenuation: false, vertexColors: true, fog: false }));
  sparks.frustumCulled = false;
  scene.add(sparks);

  const pending: { at: number; x: number; y: number; z: number; color: THREE.Color }[] = [];
  let clock = 0;

  /** One burst: a ball of sparks that falls and dies. */
  function burst(x: number, y: number, z: number, color: THREE.Color) {
    const n = 70;
    const white = new THREE.Color(0xfff6d8);
    for (let i = 0; i < n; i++) {
      const k = next;
      next = (next + 1) % MAX;
      // a random direction on a sphere, all about the same speed, so it reads as a ring
      const u = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - u * u);
      const sp = 9 + Math.random() * 2;
      vel[k * 3] = r * Math.cos(a) * sp;
      vel[k * 3 + 1] = u * sp + 2;
      vel[k * 3 + 2] = r * Math.sin(a) * sp;
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      const c = Math.random() < 0.25 ? white : color;
      col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
      life[k] = 1.1 + Math.random() * 0.5;
    }
  }

  /** A show over one end of the stadium (side: +1 / -1 for the end, 0 for both). */
  function fireworks(endZ: number, colors: THREE.Color[], count: number, height = 38) {
    for (let i = 0; i < count; i++) {
      pending.push({
        at: clock + i * 0.28 + Math.random() * 0.15,
        x: (Math.random() * 2 - 1) * 32,
        y: height + Math.random() * 12,
        z: endZ + (Math.random() * 2 - 1) * 8,
        color: colors[i % colors.length],
      });
    }
  }

  // ---------------------------------------------------------------- camera shake
  let shakeT = 0, shakeLen = 1, shakeAmp = 0;
  const offset = new THREE.Vector3();
  function shake(amp: number, len: number) {
    shakeAmp = amp;
    shakeLen = shakeT = len;
  }

  // ---------------------------------------------------------------- first down line
  const lineMat = firstLine.material as THREE.MeshBasicMaterial;
  const lineColor = lineMat.color.clone();
  let lineFlashT = 0;

  // ---------------------------------------------------------------- splash + screen flash (DOM)
  const splash = document.getElementById('splash')!;
  const head = splash.querySelector('.head') as HTMLElement;
  const sub = splash.querySelector('.sub') as HTMLElement;
  const late = splash.querySelector('.late') as HTMLElement;
  const flash = document.getElementById('flash')!;
  let shown = -1;

  function flashScreen(color: string) {
    flash.style.background = color;
    flash.classList.remove('go');
    void flash.offsetWidth; // restart the animation
    flash.classList.add('go');
  }

  const teamColor = (t: 0 | 1) => new THREE.Color(TEAMS[t].endzone);
  const gold = new THREE.Color(0xffcf3a);

  /** Called every frame with the displayed snapshot's result (null outside the whistle). */
  function show(r: PlayResult | null) {
    document.body.classList.toggle('splash', !!r);
    if (!r) {
      splash.style.display = 'none';
      shown = -1;
      return;
    }
    late.style.display = r.late ? 'block' : 'none';
    if (r.id === shown) return;
    shown = r.id;
    // the splash itself
    splash.className = `tier${r.tier} ${r.kind}`;
    splash.style.setProperty('--team', TEAMS[r.team].endzone);
    head.textContent = r.head;
    sub.textContent = r.sub;
    sub.style.display = r.sub ? 'block' : 'none';
    splash.style.display = 'flex';
    splash.classList.remove('pop');
    void splash.offsetWidth;
    splash.classList.add('pop');

    // and what happens in the stadium
    const end = Math.sign(r.z || 1) * (END_Z + 30);
    switch (r.kind) {
      case 'td':
        fireworks(end, [teamColor(r.team).offsetHSL(0, 0, 0.2), gold, new THREE.Color(0xffffff)], 9);
        fireworks(-end, [teamColor(r.team).offsetHSL(0, 0, 0.2), gold], 4);
        flashScreen(TEAMS[r.team].endzone);
        shake(0.25, 0.5);
        break;
      case 'kickgood':
        fireworks(Math.sign(r.z || 1) * (END_Z + 6), [gold, teamColor(r.team).offsetHSL(0, 0, 0.2)], r.tier === 2 ? 5 : 2, 22);
        break;
      case 'sack':
        shake(0.6, 0.55);
        flashScreen('#ffffff');
        break;
      case 'pick':
      case 'safety':
        shake(0.4, 0.5);
        flashScreen(TEAMS[r.team].endzone);
        break;
      case 'first':
        lineFlashT = 1.4;
        break;
      case 'downs':
        shake(0.2, 0.35);
        break;
    }
  }

  function update(dt: number) {
    clock += dt;
    for (let i = pending.length - 1; i >= 0; i--) {
      const p = pending[i];
      if (p.at > clock) continue;
      burst(p.x, p.y, p.z, p.color);
      pending.splice(i, 1);
    }
    for (let k = 0; k < MAX; k++) {
      if (life[k] <= 0) continue;
      life[k] -= dt;
      if (life[k] <= 0) { pos[k * 3 + 1] = -999; continue; }
      vel[k * 3 + 1] -= GRAVITY * dt;
      const drag = Math.exp(-dt * 1.6);
      vel[k * 3] *= drag; vel[k * 3 + 1] *= drag; vel[k * 3 + 2] *= drag;
      pos[k * 3] += vel[k * 3] * dt;
      pos[k * 3 + 1] += vel[k * 3 + 1] * dt;
      pos[k * 3 + 2] += vel[k * 3 + 2] * dt;
      // sparks fade by flickering out, PS1 style, rather than smoothly
      if (life[k] < 0.4 && Math.random() < 0.3) pos[k * 3 + 1] = -999;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;

    // the first-down line blinks white a few times where the chains moved to
    if (lineFlashT > 0) {
      lineFlashT -= dt;
      const on = lineFlashT > 0 && Math.floor(lineFlashT * 8) % 2 === 0;
      lineMat.color.copy(on ? new THREE.Color(0xffffff) : lineColor);
      firstLine.scale.y = on ? 2 : 1;
    }

    // shake: a jitter that dies away, stepped like everything else
    offset.set(0, 0, 0);
    if (shakeT > 0) {
      shakeT -= dt;
      const a = shakeAmp * Math.max(0, shakeT / shakeLen);
      offset.set((Math.random() * 2 - 1) * a, (Math.random() * 2 - 1) * a, (Math.random() * 2 - 1) * a);
    }
  }

  /** Clears everything (leaving a game). */
  function reset() {
    pending.length = 0;
    life.fill(0);
    pos.fill(-999);
    shakeT = 0;
    lineFlashT = 0;
    lineMat.color.copy(lineColor);
    firstLine.scale.y = 1;
    show(null);
  }

  return { update, show, reset, shake, shakeOffset: offset };
}
