// What the items look like on the field: mines, smoke clouds, gunfire, and the gore
// (blood spray, pools, gibs, a fountain where a head used to be) and explosions.
// Cosmetic only, in the browser; the server says what happened through events.

import * as THREE from 'three';
import { SMOKE_FADE, SMOKE_FULL, SMOKE_R, smokeRadius } from '../shared/items';
import type { GameEvent, SnapMsg, Team } from '../shared/types';
import { groundLayer } from './field';
import { lambert, pixelTexture } from './ps1';
import type { PlayerView } from './players';
import { sfx } from './sound';
import { TEAMS } from './teams';

const GRAVITY = 22; // yd/s², a bit heavy so it reads at PS1 frame rates

/** A soft round blob in hard pixels (ordered dither at the edge), for puffs and splats. */
function blobTexture(size: number, rgb: [number, number, number], ragged = 0) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (x + 0.5) / size * 2 - 1, dy = (y + 0.5) / size * 2 - 1;
      const wob = ragged ? Math.sin(Math.atan2(dy, dx) * 5 + x * 0.7) * ragged : 0;
      const r = Math.hypot(dx, dy) + wob;
      const a = Math.max(0, Math.min(1, (1 - r) * 2.2));
      const on = a * 16 > bayer[(y % 4) * 4 + (x % 4)];
      const k = (y * size + x) * 4;
      const shade = 1 - 0.25 * Math.max(0, dy); // a little darker underneath
      img.data[k] = rgb[0] * shade; img.data[k + 1] = rgb[1] * shade; img.data[k + 2] = rgb[2] * shade;
      img.data[k + 3] = on ? 255 : 0;
    }
  }
  ctx.putImageData(img, 0, 0);
  return pixelTexture(c);
}

// a fixed scatter of puffs per cloud: [x, z in the unit disc, height, size]
const PUFFS: [number, number, number, number][] = [];
{
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 34; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * 0.85;
    PUFFS.push([Math.cos(a) * r, Math.sin(a) * r, 0.6 + rnd() * 3.2, 3.6 + rnd() * 2.6]);
  }
}

interface Cloud { key: string; sprites: THREE.Sprite[]; seen: boolean }
interface Gib { m: THREE.Mesh; vx: number; vy: number; vz: number; spin: THREE.Vector3; rest: boolean }
interface Fountain { view: PlayerView; t: number }
interface Flash { obj: THREE.Object3D; t: number; life: number; grow?: number }

export function buildItemFx(scene: THREE.Scene, shake: (amp: number, len: number) => void) {
  // ---------------------------------------------------------------- mines
  const mineGeo = new THREE.CylinderGeometry(0.34, 0.4, 0.14, 8);
  const mineMat = lambert(0x2d3328);
  const mineTop = new THREE.CylinderGeometry(0.2, 0.24, 0.08, 6);
  const mineTopMat = lambert(0x4a5240);
  const lightGeo = new THREE.BoxGeometry(0.1, 0.08, 0.1);
  const ringGeo = new THREE.RingGeometry(0.46, 0.6, 10);
  const teamMats = [0, 1].map((t) => new THREE.MeshBasicMaterial({ color: TEAMS[t as Team].endzone, depthWrite: false, side: THREE.DoubleSide }));
  const lightOn = [0, 1].map((t) => new THREE.MeshBasicMaterial({ color: new THREE.Color(TEAMS[t as Team].endzone).offsetHSL(0, 0, 0.3) }));
  const lightOff = new THREE.MeshBasicMaterial({ color: 0x222222 });
  const mines: { g: THREE.Group; light: THREE.Mesh; ring: THREE.Mesh }[] = [];
  function mineMesh(i: number) {
    while (mines.length <= i) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(mineGeo, mineMat));
      const top = new THREE.Mesh(mineTop, mineTopMat);
      top.position.y = 0.1;
      const light = new THREE.Mesh(lightGeo, lightOff);
      light.position.y = 0.16;
      const ring = new THREE.Mesh(ringGeo, teamMats[0]);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = -0.05;
      g.add(top, light, ring);
      g.position.y = 0.07;
      scene.add(g);
      mines.push({ g, light, ring });
    }
    return mines[i];
  }

  // ---------------------------------------------------------------- smoke
  const puffTex = [blobTexture(32, [170, 174, 182], 0.08), blobTexture(32, [200, 203, 210], 0.06), blobTexture(32, [140, 145, 154], 0.1)];
  const clouds = new Map<string, Cloud>();

  // ---------------------------------------------------------------- blood, fire: points
  const MAXP = 1400;
  const pos = new Float32Array(MAXP * 3).fill(-999);
  const col = new Float32Array(MAXP * 3);
  const vel = new Float32Array(MAXP * 3);
  const life = new Float32Array(MAXP);
  const kindP = new Uint8Array(MAXP); // 0 blood (sticks and splats), 1 fire (floats up and dies)
  let nextP = 0;
  const pgeo = new THREE.BufferGeometry();
  pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  pgeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const points = new THREE.Points(pgeo, new THREE.PointsMaterial({ size: 3, sizeAttenuation: false, vertexColors: true }));
  points.frustumCulled = false;
  scene.add(points);
  const BLOOD = [new THREE.Color(0xb00a0a), new THREE.Color(0x8a0505), new THREE.Color(0xd41a1a)];
  const FIRE = [new THREE.Color(0xfff2a0), new THREE.Color(0xffb020), new THREE.Color(0xff5a10), new THREE.Color(0x6a6a6a)];

  function spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, l: number, kind: number) {
    const k = nextP;
    nextP = (nextP + 1) % MAXP;
    pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
    vel[k * 3] = vx; vel[k * 3 + 1] = vy; vel[k * 3 + 2] = vz;
    col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
    life[k] = l;
    kindP[k] = kind;
  }

  /** A spray of blood from (x, y, z), mostly along (dx, dz). */
  function spray(x: number, y: number, z: number, dx: number, dz: number, n: number, force: number) {
    for (let i = 0; i < n; i++) {
      const s = force * (0.4 + Math.random() * 0.8);
      spawn(x, y, z,
        dx * s + (Math.random() - 0.5) * force * 0.7, Math.random() * force * 0.6 + 1, dz * s + (Math.random() - 0.5) * force * 0.7,
        BLOOD[i % 3], 2.5, 0);
    }
  }

  // ---------------------------------------------------------------- decals: blood pools, scorch marks
  const splatTex = [blobTexture(16, [150, 8, 8], 0.18), blobTexture(16, [110, 4, 4], 0.22)];
  const scorchTex = blobTexture(16, [22, 20, 18], 0.2);
  const MAXD = 70;
  const decals: { m: THREE.Mesh; grow: number; target: number }[] = [];
  let nextD = 0;
  const decalGeo = new THREE.PlaneGeometry(1, 1);
  function decal(x: number, z: number, size: number, tex: THREE.Texture, growTo = size) {
    let d = decals[nextD];
    if (!d) {
      // hard cutout, not blended, so it can sit in the ground stack just above the turf:
      // a depth test against the turf flickers once the PS1 vertex snap moves both
      const m = new THREE.Mesh(decalGeo, new THREE.MeshBasicMaterial({ alphaTest: 0.5, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      groundLayer(m, 6);
      scene.add(m);
      d = decals[nextD] = { m, grow: 0, target: 0 };
    }
    nextD = (nextD + 1) % MAXD;
    (d.m.material as THREE.MeshBasicMaterial).map = tex;
    (d.m.material as THREE.MeshBasicMaterial).needsUpdate = true;
    d.m.position.set(x, 0.025 + Math.random() * 0.01, z);
    d.m.rotation.z = Math.random() * Math.PI * 2;
    d.m.scale.setScalar(size);
    d.m.visible = true;
    d.grow = size;
    d.target = growTo;
  }

  // ---------------------------------------------------------------- gibs
  const gibs: Gib[] = [];
  const gibGeo = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  const gibMats = [lambert(0x9a0d0d), lambert(0xc23b3b), lambert(0xd9a07a)];
  function gib(x: number, y: number, z: number, n: number, force: number, helmet?: number) {
    for (let i = 0; i < n; i++) {
      const mat = helmet !== undefined && i < 3 ? lambert(helmet) : gibMats[i % gibMats.length];
      const m = new THREE.Mesh(gibGeo, mat);
      m.scale.setScalar(0.6 + Math.random() * 1.2);
      m.position.set(x, y, z);
      scene.add(m);
      const a = Math.random() * Math.PI * 2;
      const s = force * (0.3 + Math.random());
      gibs.push({
        m, vx: Math.cos(a) * s, vy: force * (0.6 + Math.random() * 0.8), vz: Math.sin(a) * s,
        spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, Math.random() * 12), rest: false,
      });
    }
    while (gibs.length > 60) scene.remove(gibs.shift()!.m);
  }

  // ---------------------------------------------------------------- flashes: muzzle, tracer, fireball
  const flashes: Flash[] = [];
  const flashTex = blobTexture(16, [255, 230, 120]);
  const fireTex = blobTexture(32, [255, 150, 40], 0.12);
  function sprite(tex: THREE.Texture, x: number, y: number, z: number, size: number, life: number, grow = 0, additive = true) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending }));
    s.position.set(x, y, z);
    s.scale.setScalar(size);
    scene.add(s);
    flashes.push({ obj: s, t: 0, life, grow });
  }
  function tracer(a: THREE.Vector3, b: THREE.Vector3) {
    const g = new THREE.BufferGeometry().setFromPoints([a, b]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0xfff2a0 }));
    scene.add(l);
    flashes.push({ obj: l, t: 0, life: 0.09 });
  }

  const fountains: Fountain[] = [];
  const seen = new Set<number>();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();

  /** Muzzle position: out in front of his chest at shoulder height, toward the target. */
  function muzzle(v: PlayerView, tx: number, tz: number, out: THREE.Vector3) {
    const p = v.root.position;
    const d = Math.hypot(tx - p.x, tz - p.z) || 1;
    return out.set(p.x + ((tx - p.x) / d) * 0.75, 1.45, p.z + ((tz - p.z) / d) * 0.75);
  }

  function onEvent(e: GameEvent, views: PlayerView[]) {
    const a = e.a >= 0 ? views[e.a] : null, b = e.b >= 0 ? views[e.b] : null;
    switch (e.k) {
      case 'buy': sfx.kaching(); break;
      case 'shot':
      case 'miss': {
        sfx.gunshot();
        if (a) {
          const tx = b && e.k === 'shot' ? b.root.position.x : e.x, tz = b && e.k === 'shot' ? b.root.position.z : e.z;
          muzzle(a, tx, tz, tmp);
          sprite(flashTex, tmp.x, tmp.y, tmp.z, 0.9, 0.07);
          tracer(tmp.clone(), tmp2.set(tx, e.k === 'shot' ? (e.head ? 1.9 : 1.3) : 1.2, tz));
        }
        if (e.k === 'miss') { sfx.ricochet(); break; }
        if (!b) break;
        const p = b.root.position;
        const dx = a ? p.x - a.root.position.x : 0, dz = a ? p.z - a.root.position.z : 1;
        const d = Math.hypot(dx, dz) || 1;
        if (e.head) {
          // the head comes off: a burst of red and helmet, and a fountain for a while after
          sfx.splat(true);
          gib(p.x, 1.95, p.z, 9, 6, TEAMS[(e.b >= 7 ? 1 : 0) as Team].helmet);
          spray(p.x, 1.95, p.z, dx / d, dz / d, 120, 9);
          fountains.push({ view: b, t: 1.4 });
          shake(0.35, 0.35);
        } else {
          sfx.splat();
          spray(p.x, 1.3, p.z, dx / d, dz / d, 70, 7);
          shake(0.15, 0.2);
        }
        decal(p.x + (dx / d) * 1.5, p.z + (dz / d) * 1.5, 0.9, splatTex[0], 1.6);
        break;
      }
      case 'boom': {
        sfx.boom();
        sprite(fireTex, e.x, 1.2, e.z, 2, 0.45, 9);
        sprite(flashTex, e.x, 1.5, e.z, 7, 0.12, 0);
        for (let i = 0; i < 140; i++) {
          const a2 = Math.random() * Math.PI * 2, s = 3 + Math.random() * 9;
          spawn(e.x, 0.4, e.z, Math.cos(a2) * s, 2 + Math.random() * 10, Math.sin(a2) * s, FIRE[i % 4], 0.5 + Math.random() * 0.6, 1);
        }
        spray(e.x, 0.8, e.z, 0, 0, 80, 10);
        gib(e.x, 0.6, e.z, 10, 8);
        decal(e.x, e.z, 3, scorchTex);
        decal(e.x + 0.8, e.z - 0.4, 1.2, splatTex[1], 2.2);
        shake(0.7, 0.6);
        break;
      }
      case 'pop':
        sfx.hiss();
        sprite(flashTex, e.x, 1.0, e.z, 3, 0.15, 6);
        break;
      case 'drop': sfx.plonk(); break;
      case 'mount': sfx.mount(e.item ?? ''); if (a) sprite(puffTex[1], a.root.position.x, 0.6, a.root.position.z, 2.5, 0.35, 2, false); break;
      case 'dismount': sfx.dismount(); if (a) sprite(puffTex[1], a.root.position.x, 0.6, a.root.position.z, 2.5, 0.35, 2, false); break;
      case 'grease': sfx.squelch(); break;
      case 'gloves': sfx.squelch(); break;
      case 'slip': sfx.slip(); break;
      case 'decoys':
        sfx.poof(true);
        for (let i = 0; i < 4; i++) sprite(puffTex[1], e.x + (Math.random() - 0.5) * 1.5, 0.8 + Math.random(), e.z + (Math.random() - 0.5) * 1.5, 2, 0.4, 3, false);
        break;
      case 'poof':
        sfx.poof();
        sprite(puffTex[1], e.x, 1, e.z, 2.2, 0.4, 3, false);
        break;
      case 'guard':
        sfx.guard();
        sprite(puffTex[2], e.x, 1, e.z, 3, 0.4, 3, false);
        break;
      case 'ping':
        sfx.clang();
        sprite(flashTex, e.x, 1.3, e.z, 1.2, 0.1);
        shake(0.15, 0.15);
        break;
      case 'rope': sfx.snag(); break;
      case 'lasso': sfx.whirl(); break;
      case 'ropeMiss': sfx.ricochet(); break;
    }
  }

  /** Each frame: what the shown snapshot says is on the field, plus new events. */
  function update(s: SnapMsg, views: PlayerView[], you: Team, dt: number, now: number) {
    // events (each once)
    for (const e of s.ev) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      if (seen.size > 400) seen.delete(seen.values().next().value!);
      onEvent(e, views);
    }

    // mines, coloured by team; the light blinks (yours steadily, theirs fast)
    let n = 0;
    for (let i = 0; i < s.mines.length; i += 3) {
      const m = mineMesh(n++);
      const team = s.mines[i + 2] as Team;
      m.g.visible = true;
      m.g.position.set(s.mines[i], 0.07, s.mines[i + 1]);
      m.ring.material = teamMats[team];
      const blink = Math.floor(now / (team === you ? 500 : 180) + i) % 2 === 0;
      m.light.material = blink ? lightOn[team] : lightOff;
    }
    for (let i = n; i < mines.length; i++) mines[i].g.visible = false;

    // smoke clouds: puffs scaled with the cloud's size, thinning as it fades
    for (const c of clouds.values()) c.seen = false;
    for (let i = 0; i < s.smokes.length; i += 4) {
      const [x, z, , age] = [s.smokes[i], s.smokes[i + 1], s.smokes[i + 2], s.smokes[i + 3]];
      const key = `${x},${z}`;
      let c = clouds.get(key);
      if (!c) {
        c = { key, sprites: [], seen: true };
        PUFFS.forEach((_, k) => {
          const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex[k % 3], transparent: true, depthWrite: false }));
          sp.material.rotation = k * 1.7;
          scene.add(sp);
          c!.sprites.push(sp);
        });
        clouds.set(key, c);
      }
      c.seen = true;
      const r = smokeRadius(age);
      const thin = age < SMOKE_FULL ? 1 : Math.max(0, 1 - (age - SMOKE_FULL) / SMOKE_FADE);
      c.sprites.forEach((sp, k) => {
        const [px, pz, h, size] = PUFFS[k];
        const drift = age * 0.25;
        sp.position.set(x + px * r + Math.sin(drift + k) * 0.3, h * (0.6 + 0.4 * r / SMOKE_R) + drift * 0.4, z + pz * r);
        sp.scale.setScalar(size * (0.5 + 0.5 * r / SMOKE_R));
        sp.material.rotation = k * 1.7 + drift * 0.3;
        // thinning: puffs drop out one by one (dithered fade, PS1 style) rather than going see-through
        sp.visible = (k / PUFFS.length) < thin + 0.02;
      });
    }
    for (const [key, c] of clouds) {
      if (c.seen) continue;
      for (const sp of c.sprites) { scene.remove(sp); sp.material.dispose(); }
      clouds.delete(key);
    }

    // particles
    for (let k = 0; k < MAXP; k++) {
      if (life[k] <= 0) continue;
      life[k] -= dt;
      if (life[k] <= 0) { pos[k * 3 + 1] = -999; continue; }
      if (kindP[k] === 1) {
        // fire and smoke: drag, a little lift, flicker out
        const drag = Math.exp(-dt * 3);
        vel[k * 3] *= drag; vel[k * 3 + 1] = vel[k * 3 + 1] * drag + dt * 3; vel[k * 3 + 2] *= drag;
        if (life[k] < 0.3 && Math.random() < 0.3) { pos[k * 3 + 1] = -999; life[k] = 0; continue; }
      } else {
        vel[k * 3 + 1] -= GRAVITY * dt;
      }
      pos[k * 3] += vel[k * 3] * dt;
      pos[k * 3 + 1] += vel[k * 3 + 1] * dt;
      pos[k * 3 + 2] += vel[k * 3 + 2] * dt;
      if (kindP[k] === 0 && pos[k * 3 + 1] <= 0.03) {
        // blood hits the turf: now and then it leaves a spot
        if (Math.random() < 0.05) decal(pos[k * 3], pos[k * 3 + 2], 0.3 + Math.random() * 0.4, splatTex[k % 2]);
        pos[k * 3 + 1] = -999;
        life[k] = 0;
      }
    }
    pgeo.attributes.position.needsUpdate = true;
    pgeo.attributes.color.needsUpdate = true;

    // the neck fountain
    for (let i = fountains.length - 1; i >= 0; i--) {
      const f = fountains[i];
      f.t -= dt;
      if (f.t <= 0) { fountains.splice(i, 1); continue; }
      f.view.headWorld(tmp);
      const n2 = Math.ceil(dt * 90 * f.t);
      for (let j = 0; j < n2; j++) {
        spawn(tmp.x, tmp.y, tmp.z, (Math.random() - 0.5) * 2.5, 4 + Math.random() * 4 * f.t, (Math.random() - 0.5) * 2.5, BLOOD[j % 3], 2, 0);
      }
    }

    // pools under the dead grow a while
    for (const d of decals) {
      if (d.grow < d.target) {
        d.grow = Math.min(d.target, d.grow + dt * 0.6);
        d.m.scale.setScalar(Math.floor(d.grow * 8) / 8);
      }
    }

    // gibs: tumble, bounce, settle
    for (const g of gibs) {
      if (g.rest) continue;
      g.vy -= GRAVITY * dt;
      g.m.position.x += g.vx * dt;
      g.m.position.y += g.vy * dt;
      g.m.position.z += g.vz * dt;
      g.m.rotation.x += g.spin.x * dt; g.m.rotation.y += g.spin.y * dt; g.m.rotation.z += g.spin.z * dt;
      if (g.m.position.y < 0.08) {
        g.m.position.y = 0.08;
        g.vy = -g.vy * 0.3; g.vx *= 0.5; g.vz *= 0.5; g.spin.multiplyScalar(0.4);
        if (Math.abs(g.vy) < 1) g.rest = true;
      }
    }

    // flashes and tracers
    for (let i = flashes.length - 1; i >= 0; i--) {
      const f = flashes[i];
      f.t += dt;
      if (f.t >= f.life) {
        scene.remove(f.obj);
        const m = (f.obj as THREE.Mesh).material as THREE.Material;
        m.dispose();
        flashes.splice(i, 1);
        continue;
      }
      if (f.grow) f.obj.scale.addScalar(f.grow * dt);
      const mat = (f.obj as THREE.Sprite).material as THREE.SpriteMaterial;
      if (mat.isSpriteMaterial) mat.opacity = 1 - Math.floor((f.t / f.life) * 4) / 4;
    }
  }

  /** The bits of the last play are swept up at the snap (the blood stays). */
  function clearGibs() {
    for (const g of gibs) scene.remove(g.m);
    gibs.length = 0;
  }

  /** Leaving a game: everything goes. */
  function reset() {
    clearGibs();
    for (const c of clouds.values()) for (const sp of c.sprites) scene.remove(sp);
    clouds.clear();
    for (const m of mines) m.g.visible = false;
    for (const d of decals) d.m.visible = false;
    life.fill(0);
    pos.fill(-999);
    fountains.length = 0;
    seen.clear();
  }

  return { update, clearGibs, reset };
}
