// The things items put on the field that aren't roster players: decoy copies of the ball
// carrier, bodyguards, lasso ropes and grease slicks. Drawn from the snapshot, cosmetic only.

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { GREASE_R } from '../shared/items';
import { ANIMS, type Anim, type SnapMsg, type Team } from '../shared/types';
import { lambert, pixelTexture } from './ps1';
import { PlayerView } from './players';

const X = 9; // numbers per extra in a snapshot

// the bodyguard: a big man in a black suit, shades for a face mask
const SUIT = { Jersey: 0x1c1c22, Pants: 0x1c1c22, Helmet: 0x101014, Trim: 0x2a2a30, Mask: 0x050505, Shoe: 0x050505 };

interface Extra { view: PlayerView; seen: boolean }

function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function buildExtras(scene: THREE.Scene, gltf: GLTF) {
  const extras = new Map<string, Extra>();
  const ballGeo = new THREE.SphereGeometry(0.16, 6, 4);
  const ballMat = lambert(0x7a3e1a);

  // ---------------------------------------------------------------- grease: a dark glossy puddle
  const slickTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(32, 32);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
      const dx = (x + 0.5) / 16 - 1, dy = (y + 0.5) / 16 - 1;
      const r = Math.hypot(dx, dy) + Math.sin(Math.atan2(dy, dx) * 4 + 1) * 0.1;
      const k = (y * 32 + x) * 4;
      const sheen = Math.abs(dx + dy * 0.6 - 0.2) < 0.08 && r < 0.6;
      const rainbow = r > 0.55 && r < 0.68;
      img.data[k] = sheen ? 120 : rainbow ? 90 + 60 * Math.sin(x) : 34;
      img.data[k + 1] = sheen ? 110 : rainbow ? 70 + 50 * Math.sin(y) : 28;
      img.data[k + 2] = sheen ? 90 : rainbow ? 110 : 18;
      img.data[k + 3] = r < 0.85 ? 255 : 0;
    }
    ctx.putImageData(img, 0, 0);
    return pixelTexture(c);
  })();
  const slickGeo = new THREE.PlaneGeometry(GREASE_R * 2.2, GREASE_R * 2.2);
  const slickMat = new THREE.MeshBasicMaterial({ map: slickTex, transparent: true, alphaTest: 0.5, depthWrite: false });
  const slicks: THREE.Mesh[] = [];

  // ---------------------------------------------------------------- ropes
  const ropeMat = new THREE.LineBasicMaterial({ color: 0xd8b56a });
  const ropes: THREE.Line[] = [];
  const SEG = 10;

  function view(key: string, team: Team, kind: number, of: number, views: PlayerView[]): Extra {
    let e = extras.get(key);
    if (!e) {
      const v = kind === 0
        ? new PlayerView(gltf, team, of, views[of]?.num ?? 0)          // the spitting image of him
        : new PlayerView(gltf, team, 40 + of, 0, SUIT);
      if (kind === 0) {
        const b = new THREE.Mesh(ballGeo, ballMat);
        b.scale.set(0.8, 0.8, 1.3);
        b.position.set(0.28, 1.05, 0.25);
        v.root.add(b);
      } else {
        v.root.scale.setScalar(1.3);
      }
      scene.add(v.root);
      e = { view: v, seen: true };
      extras.set(key, e);
    }
    return e;
  }

  function update(a: SnapMsg, b: SnapMsg, t: number, views: PlayerView[], you: Team, dt: number) {
    for (const e of extras.values()) e.seen = false;
    const prev = new Map<string, number>();
    for (let i = 0; i < a.extras.length; i += X) prev.set(`${a.extras[i + 6]}:${a.extras[i + 7]}:${a.extras[i + 8]}`, i);
    for (let i = 0; i < b.extras.length; i += X) {
      const xs = b.extras;
      const team = xs[i + 5] as Team, kind = xs[i + 6], of = xs[i + 7];
      const key = `${kind}:${of}:${xs[i + 8]}`;
      const e = view(key, team, kind, of, views);
      e.seen = true;
      const j = prev.get(key);
      const ax = j !== undefined ? a.extras : xs, k = j ?? i;
      e.view.root.position.set(THREE.MathUtils.lerp(ax[k], xs[i], t), 0, THREE.MathUtils.lerp(ax[k + 1], xs[i + 1], t));
      e.view.root.rotation.y = lerpAngle(ax[k + 2], xs[i + 2], t);
      e.view.update(ANIMS[xs[i + 3]] as Anim, xs[i + 4], dt);
      // your own decoys show see-through, so you know which one is really you
      e.view.setGhost(kind === 0 && team === you);
    }
    for (const [key, e] of extras) {
      if (e.seen) continue;
      scene.remove(e.view.root);
      extras.delete(key);
    }

    // grease slicks
    let n = 0;
    for (let i = 0; i < b.slicks.length; i += 3, n++) {
      let m = slicks[n];
      if (!m) {
        m = new THREE.Mesh(slickGeo, slickMat);
        m.rotation.x = -Math.PI / 2;
        m.renderOrder = 1;
        scene.add(m);
        slicks.push(m);
      }
      m.visible = true;
      m.position.set(b.slicks[i], 0.03, b.slicks[i + 1]);
      m.rotation.z = (b.slicks[i] * 7 + b.slicks[i + 1] * 3) % (Math.PI * 2);
    }
    for (let i = n; i < slicks.length; i++) slicks[i].visible = false;

    // lassos: a sagging rope from the thrower's hand, flying out, then taut round the man it caught
    n = 0;
    for (let i = 0; i < b.ropes.length; i += 3, n++) {
      let l = ropes[n];
      if (!l) {
        l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(Array.from({ length: SEG + 9 }, () => new THREE.Vector3())), ropeMat);
        l.frustumCulled = false;
        scene.add(l);
        ropes.push(l);
      }
      l.visible = true;
      const from = views[b.ropes[i]]?.root.position, to = views[b.ropes[i + 1]]?.root.position;
      if (!from || !to) { l.visible = false; continue; }
      const prog = b.ropes[i + 2], tied = prog >= 1;
      const pos = l.geometry.attributes.position as THREE.BufferAttribute;
      const hx = from.x, hy = 1.5, hz = from.z;
      const tx = to.x, ty = tied ? 1.1 : 1.3, tz = to.z;
      for (let s = 0; s <= SEG; s++) {
        const u = (s / SEG) * prog;
        const sag = tied ? 0.15 : 1.6 * u * (1 - u) * (1 - prog) - 0.6 * u * (1 - u);
        pos.setXYZ(s, hx + (tx - hx) * u, hy + (ty - hy) * u + sag + (tied ? 0 : 1.2 * Math.sin(u * Math.PI)), hz + (tz - hz) * u);
      }
      // the loop at the end
      const ex = hx + (tx - hx) * prog, ez = hz + (tz - hz) * prog, ey = tied ? ty : pos.getY(SEG);
      for (let s = 0; s < 8; s++) {
        const ang = (s / 7) * Math.PI * 2;
        const r = tied ? 0.45 : 0.6;
        pos.setXYZ(SEG + 1 + s, ex + Math.cos(ang) * r, ey + (tied ? 0 : Math.sin(ang) * 0.1), ez + Math.sin(ang) * r);
      }
      pos.needsUpdate = true;
    }
    for (let i = n; i < ropes.length; i++) ropes[i].visible = false;
  }

  function reset() {
    for (const e of extras.values()) scene.remove(e.view.root);
    extras.clear();
    for (const m of slicks) m.visible = false;
    for (const l of ropes) l.visible = false;
  }

  return { update, reset };
}
