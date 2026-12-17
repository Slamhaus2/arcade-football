// The stadium: field texture, end zones, goalposts, a closed bowl of stands and crowd,
// scoreboards, light towers, the sky and the ground outside.
// One world unit is one yard; the field is drawn at 4 texture pixels per yard.

import * as THREE from 'three';
import { END_Z, FIELD_HALF_W, GOAL_Z, HASH_X } from '../shared/constants';
import { drawPixelText, lambert, pixelTexture, ps1 } from './ps1';
import { TEAMS } from './teams';

const PPY = 4; // texture pixels per yard
const W = FIELD_HALF_W * 2;
const L = END_Z * 2;

function fieldTexture() {
  const cw = Math.round(W * PPY), ch = L * PPY;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d')!;
  const col = (x: number) => Math.round((x + FIELD_HALF_W) * PPY);
  const row = (z: number) => Math.round((z + END_Z) * PPY);

  // mowed grass stripes every 5 yards, with speckle
  for (let z = -END_Z; z < END_Z; z += 5) {
    const stripe = Math.floor((z + END_Z) / 5) % 2;
    ctx.fillStyle = stripe ? '#3f8a35' : '#468f3a';
    ctx.fillRect(0, row(z), cw, 5 * PPY);
  }
  for (let i = 0; i < cw * ch * 0.12; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? 'rgba(20,60,20,0.35)' : 'rgba(120,180,90,0.25)';
    ctx.fillRect(Math.floor(Math.random() * cw), Math.floor(Math.random() * ch), 1, 1);
  }

  // end zones in team colours, with the team name
  const zones: [number, string, string, boolean][] = [
    [-END_Z, TEAMS[0].endzone, TEAMS[0].name, false],
    [GOAL_Z, TEAMS[1].endzone, TEAMS[1].name, true],
  ];
  for (const [z0, color, name, flip] of zones) {
    ctx.fillStyle = color;
    ctx.fillRect(0, row(z0), cw, 10 * PPY);
    ctx.fillStyle = '#f4f0e6';
    // reads from the field looking into the end zone
    drawPixelText(ctx, name, cw / 2, row(z0 + 5), 6, flip ? [-1, 0] : [1, 0], flip ? [0, -1] : [0, 1]);
  }

  ctx.fillStyle = '#f4f0e6';
  // sidelines and end lines
  ctx.fillRect(0, 0, 2, ch);
  ctx.fillRect(cw - 2, 0, 2, ch);
  ctx.fillRect(0, 0, cw, 2);
  ctx.fillRect(0, ch - 2, cw, 2);
  // yard lines every 5, goal lines thicker
  for (let z = -GOAL_Z; z <= GOAL_Z; z += 5) {
    const thick = Math.abs(z) === GOAL_Z ? 2 : 1;
    ctx.fillRect(0, row(z), cw, thick);
  }
  // hash marks every yard: in the middle and along both sidelines
  for (let z = -GOAL_Z + 1; z < GOAL_Z; z++) {
    if (z % 5 === 0) continue;
    for (const x of [-HASH_X, HASH_X]) ctx.fillRect(col(x) - 1, row(z), 2, 1);
    ctx.fillRect(3, row(z), 3, 1);
    ctx.fillRect(cw - 6, row(z), 3, 1);
  }
  // yard numbers, facing each sideline
  for (let z = -GOAL_Z + 10; z <= GOAL_Z - 10; z += 10) {
    const n = String(GOAL_Z - Math.abs(z));
    const nx = FIELD_HALF_W - 9;
    // tops point at the nearer sideline, read by someone on the field facing it
    drawPixelText(ctx, n, col(-nx), row(z), 2, [0, -1], [1, 0]);
    drawPixelText(ctx, n, col(nx), row(z), 2, [0, 1], [-1, 0]);
  }
  return pixelTexture(canvas);
}

// ---------------------------------------------------------------- textures

function canvas2d(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, dark: string, light: string, amount: number) {
  for (let i = 0; i < w * h * amount; i++) {
    ctx.fillStyle = Math.random() < 0.5 ? dark : light;
    ctx.fillRect(Math.floor(Math.random() * w), Math.floor(Math.random() * h), 1, 1);
  }
}

function crowdTexture() {
  const [c, ctx] = canvas2d(64, 32);
  const colors = ['#c23a2a', '#e8e0d0', '#1f3d8a', '#d9b44a', '#2a2a2a', '#7a4a32', '#e0a080', '#5a6a9a'];
  for (let y = 0; y < 32; y++) {
    const seatRow = y % 4 === 3;
    for (let x = 0; x < 64; x++) {
      ctx.fillStyle = seatRow ? '#2a2f45' : colors[Math.floor(Math.random() * colors.length)];
      if (!seatRow && Math.random() < 0.15) ctx.fillStyle = '#3a4060'; // empty seat
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return pixelTexture(c, true);
}

function concreteTexture() {
  const [c, ctx] = canvas2d(16, 16);
  ctx.fillStyle = '#8a8c94';
  ctx.fillRect(0, 0, 16, 16);
  speckle(ctx, 16, 16, '#74767e', '#9c9ea6', 0.3);
  ctx.fillStyle = '#6c6e76';
  ctx.fillRect(0, 15, 16, 1); // expansion joint
  return pixelTexture(c, true);
}

/** The padded wall in front of the first row: panels in team colours and made-up sponsors. */
function padTexture() {
  const [c, ctx] = canvas2d(160, 8);
  const panels: [string, string, string][] = [
    [TEAMS[0].endzone, '#f4f0e6', TEAMS[0].name],
    ['#1a1d2a', '#ffcf3a', 'TURBO'],
    ['#e8e0d0', '#1a1d2a', 'ARCADE'],
    [TEAMS[1].endzone, '#f4f0e6', TEAMS[1].name],
  ];
  panels.forEach(([bg, fg, text], i) => {
    ctx.fillStyle = bg;
    ctx.fillRect(i * 40, 0, 40, 8);
    ctx.fillStyle = fg;
    drawPixelText(ctx, text, i * 40 + 20, 4, 1);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(i * 40 + 39, 0, 1, 8); // seam between pads
  });
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(0, 7, 160, 1);
  return pixelTexture(c, true);
}

/** The lit ribbon board along the front of the upper deck. */
function ribbonTexture() {
  const [c, ctx] = canvas2d(128, 8);
  ctx.fillStyle = '#0c0d12';
  ctx.fillRect(0, 0, 128, 8);
  ctx.fillStyle = TEAMS[0].endzone;
  ctx.fillRect(2, 1, 14, 6);
  ctx.fillStyle = TEAMS[1].endzone;
  ctx.fillRect(112, 1, 14, 6);
  ctx.fillStyle = '#ffcf3a';
  drawPixelText(ctx, 'ARCADE FOOTBALL', 64, 4, 1);
  ctx.fillStyle = '#f4f0e6';
  drawPixelText(ctx, '+', 9, 4, 1);
  drawPixelText(ctx, '+', 119, 4, 1);
  return pixelTexture(c, true);
}

/** The outside of the bowl: concrete piers, rows of windows, entrance arches at the bottom. */
function facadeTexture() {
  const [c, ctx] = canvas2d(16, 32);
  ctx.fillStyle = '#7d7f88';
  ctx.fillRect(0, 0, 16, 32);
  speckle(ctx, 16, 32, '#6e7078', '#8c8e96', 0.2);
  ctx.fillStyle = TEAMS[1].endzone;
  ctx.fillRect(0, 1, 16, 2); // a stripe under the rim
  for (const y of [7, 13, 19]) {
    ctx.fillStyle = '#2a2d38';
    ctx.fillRect(3, y, 10, 3);
    ctx.fillStyle = '#4a5068';
    ctx.fillRect(3, y, 10, 1); // sky in the glass
  }
  ctx.fillStyle = '#1c1e26';
  ctx.fillRect(4, 25, 8, 7); // an entrance
  ctx.fillRect(5, 24, 6, 1);
  ctx.fillStyle = '#62646c';
  ctx.fillRect(0, 0, 1, 32); // piers
  ctx.fillRect(15, 0, 1, 32);
  return pixelTexture(c, true);
}

/** Sky dome: hard PS1 colour bands from the horizon up, and a few blocky clouds. */
function skyTexture(horizon: THREE.Color) {
  const [c, ctx] = canvas2d(256, 64);
  const top = new THREE.Color('#2f56a8');
  for (let y = 0; y < 64; y++) {
    // rows 0..31 are the upper half of the sphere (canvas top = sphere top)
    const up = Math.max(0, (32 - y) / 32);
    const band = Math.floor(up * 6) / 6; // banded, not smooth
    ctx.fillStyle = '#' + horizon.clone().lerp(top, band).getHexString();
    ctx.fillRect(0, y, 256, 1);
  }
  // small, low clouds near the horizon
  for (let i = 0; i < 22; i++) {
    const cx = Math.floor(Math.random() * 256), cy = 20 + Math.floor(Math.random() * 9);
    const w = 4 + Math.floor(Math.random() * 7);
    ctx.fillStyle = '#e8eefa';
    ctx.fillRect(cx, cy, w, 2);
    ctx.fillRect(cx + 2, cy - 1, w - 4, 1);
    ctx.fillStyle = '#c4d0ea';
    ctx.fillRect(cx + 1, cy + 2, w - 2, 1);
  }
  const t = pixelTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------- the bowl

// The stands are one closed octagonal bowl. Its inner edge (the padded wall) runs
// round the track; the cross-section below is swept round it, mitred at the corners.
const BOWL_SX = FIELD_HALF_W + 20;  // padded wall along the sidelines
const BOWL_SZ = END_Z + 20;         // and behind the end zones
const BOWL_CORNER = 16;             // corners cut off at 45°
const RAKE1 = Math.tan((33 * Math.PI) / 180);
const RAKE2 = Math.tan((38 * Math.PI) / 180);
const BOWL_TOP = 26.5;
const BOWL_DEPTH = 31.5;

/** The cross-section: d = yards back from the wall, h = height. */
const PROFILE: { d: number; h: number }[] = [
  { d: 0, h: 0 },
  { d: 0, h: 2.2 },                       // padded wall
  { d: 1, h: 2.2 },                       // front walkway
  { d: 14, h: 2.2 + 13 * RAKE1 },         // lower deck
  { d: 14, h: 13 },                       // ribbon board
  { d: 16, h: 13 },                       // concourse
  { d: 30, h: 13 + 14 * RAKE2 },          // upper deck
  { d: 30, h: BOWL_TOP },                 // back rail
  { d: BOWL_DEPTH, h: BOWL_TOP },         // rim
  { d: BOWL_DEPTH, h: 0 },                // the outside wall
];

/** Inner edge of the bowl, going round so that each edge's +u reads left to right from the field. */
const BOWL_RING: [number, number][] = [
  [BOWL_SX, -BOWL_SZ + BOWL_CORNER], [BOWL_SX, BOWL_SZ - BOWL_CORNER],
  [BOWL_SX - BOWL_CORNER, BOWL_SZ], [-BOWL_SX + BOWL_CORNER, BOWL_SZ],
  [-BOWL_SX, BOWL_SZ - BOWL_CORNER], [-BOWL_SX, -BOWL_SZ + BOWL_CORNER],
  [-BOWL_SX + BOWL_CORNER, -BOWL_SZ], [BOWL_SX - BOWL_CORNER, -BOWL_SZ],
];

function edgeNormal(a: [number, number], b: [number, number]): [number, number] {
  const ex = b[0] - a[0], ez = b[1] - a[1];
  const len = Math.hypot(ex, ez);
  let nx = ez / len, nz = -ex / len;
  if (nx * (a[0] + b[0]) + nz * (a[1] + b[1]) < 0) { nx = -nx; nz = -nz; } // point away from the field
  return [nx, nz];
}

/** Each ring corner pushed out by d, mitred so neighbouring stands meet without a gap. */
function offsetRing(d: number): [number, number][] {
  const n = BOWL_RING.length;
  return BOWL_RING.map((v, i) => {
    const n1 = edgeNormal(BOWL_RING[(i + n - 1) % n], v);
    const n2 = edgeNormal(v, BOWL_RING[(i + 1) % n]);
    const k = d / (1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [v[0] + (n1[0] + n2[0]) * k, v[1] + (n1[1] + n2[1]) * k];
  });
}

interface Band {
  mat: THREE.Material;
  uYards: number;   // yards along the stand per texture repeat
  v: [number, number];
}

function buildBowl(bands: Band[]) {
  const rings = PROFILE.map((p) => offsetRing(p.d));
  const n = BOWL_RING.length;
  const byMat = new Map<THREE.Material, { pos: number[]; uv: number[] }>();
  bands.forEach((band, k) => {
    const lo = rings[k], hi = rings[k + 1], h0 = PROFILE[k].h, h1 = PROFILE[k + 1].h;
    let buf = byMat.get(band.mat);
    if (!buf) byMat.set(band.mat, (buf = { pos: [], uv: [] }));
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const lenLo = Math.hypot(lo[j][0] - lo[i][0], lo[j][1] - lo[i][1]) / band.uYards;
      const lenHi = Math.hypot(hi[j][0] - hi[i][0], hi[j][1] - hi[i][1]) / band.uYards;
      const A = [lo[i][0], h0, lo[i][1]], B = [lo[j][0], h0, lo[j][1]];
      const C = [hi[j][0], h1, hi[j][1]], D = [hi[i][0], h1, hi[i][1]];
      const [v0, v1] = band.v;
      buf.pos.push(...A, ...B, ...C, ...A, ...C, ...D);
      buf.uv.push(0, v0, lenLo, v0, lenHi, v1, 0, v0, lenHi, v1, 0, v1);
    }
  });
  const g = new THREE.Group();
  for (const [mat, { pos, uv }] of byMat) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.computeVertexNormals(); // non-indexed: flat, one normal per face
    g.add(new THREE.Mesh(geo, mat));
  }
  return g;
}

/** A point `d` yards out behind the middle of ring edge i, and that edge's outward normal. */
function behindEdge(i: number, d: number) {
  const a = BOWL_RING[i], b = BOWL_RING[(i + 1) % BOWL_RING.length];
  const [nx, nz] = edgeNormal(a, b);
  return { x: (a[0] + b[0]) / 2 + nx * d, z: (a[1] + b[1]) / 2 + nz * d, nx, nz };
}

// ---------------------------------------------------------------- the stadium

export function buildStadium(scene: THREE.Scene) {
  const sky = new THREE.Color('#7b9bd6');
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 80, 230);

  scene.add(new THREE.HemisphereLight(0xd8e4ff, 0x3a5a2a, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.0);
  sun.position.set(25, 50, -15);
  scene.add(sun);

  // sky dome, kept centred on the camera so it never gets clipped
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(300, 16, 8),
    new THREE.MeshBasicMaterial({ map: skyTexture(sky), side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  dome.frustumCulled = false;
  dome.renderOrder = -1;
  dome.onBeforeRender = (_r, _s, cam) => {
    dome.position.copy(cam.position);
    dome.updateMatrixWorld();
  };
  scene.add(dome);

  // ground outside the stadium: grass, and a car park round the bowl
  const grassTex = (() => {
    const [c, ctx] = canvas2d(16, 16);
    ctx.fillStyle = '#4c7a38';
    ctx.fillRect(0, 0, 16, 16);
    speckle(ctx, 16, 16, '#3e6a2e', '#5a8a44', 0.4);
    const t = pixelTexture(c, true);
    t.repeat.set(120, 120);
    return t;
  })();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1000, 1000, 10, 10), lambert(0xffffff, { map: grassTex }));
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -1.2;
  scene.add(ground);
  const lotTex = (() => {
    const [c, ctx] = canvas2d(16, 16);
    ctx.fillStyle = '#55585f';
    ctx.fillRect(0, 0, 16, 16);
    speckle(ctx, 16, 16, '#4a4d54', '#61646b', 0.3);
    ctx.fillStyle = '#c8c8b8';
    ctx.fillRect(0, 0, 1, 7); // parking bay lines
    ctx.fillRect(8, 0, 1, 7);
    ctx.fillRect(0, 9, 1, 7);
    ctx.fillRect(8, 9, 1, 7);
    const t = pixelTexture(c, true);
    t.repeat.set(16, 18);
    return t;
  })();
  const lot = new THREE.Mesh(new THREE.PlaneGeometry(260, 300, 4, 4), lambert(0xffffff, { map: lotTex }));
  lot.rotation.x = -Math.PI / 2;
  lot.position.y = -1.1;
  scene.add(lot);

  // field
  const fieldMat = lambert(0xffffff, { map: fieldTexture() });
  const field = new THREE.Mesh(new THREE.PlaneGeometry(W, L, 8, 24), fieldMat);
  field.rotation.x = -Math.PI / 2;
  scene.add(field);

  // the apron around the field, with its white restraining line, then the track
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(W + 24, L + 24, 4, 8), lambert(0x356b2c));
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.4; // well below the turf so it can't show through at a distance
  scene.add(apron);
  const white = new THREE.MeshBasicMaterial({ color: 0xe8e4d8 });
  for (const s of [-1, 1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(0.3, L + 4), white);
    side.rotation.x = -Math.PI / 2;
    side.position.set(s * (FIELD_HALF_W + 2), -0.35, 0);
    scene.add(side);
    const end = new THREE.Mesh(new THREE.PlaneGeometry(W + 4.3, 0.3), white);
    end.rotation.x = -Math.PI / 2;
    end.position.set(0, -0.35, s * (END_Z + 2));
    scene.add(end);
    groundLayer(side, 4);
    groundLayer(end, 4);
  }
  const track = new THREE.Mesh(new THREE.PlaneGeometry(W + 40, L + 40, 4, 8), lambert(0x8a5a3a));
  track.rotation.x = -Math.PI / 2;
  track.position.y = -0.8;
  scene.add(track);
  // These flat layers sit only centimetres apart, and the PS1 vertex snap bends the depth of
  // their big triangles as the camera moves, so they'd flicker through each other. Like the
  // PS1 itself, paint them bottom-up in a fixed order instead of trusting the depth buffer
  // (each still writes depth, so players, stands and the sky sort against the top one).
  groundLayer(ground, 0);
  groundLayer(lot, 1);
  groundLayer(track, 2);
  groundLayer(apron, 2.5);
  groundLayer(field, 5);

  // team benches, home on the −x sideline and away on the +x one
  for (const t of [0, 1] as const) {
    const s = t === 0 ? -1 : 1;
    const area = new THREE.Mesh(new THREE.PlaneGeometry(6, 40), lambert(new THREE.Color(TEAMS[t].endzone).multiplyScalar(0.8)));
    area.rotation.x = -Math.PI / 2;
    area.position.set(s * (FIELD_HALF_W + 6.5), -0.38, 0);
    scene.add(area);
    groundLayer(area, 3);
    const seat = lambert(TEAMS[t].jersey);
    const back = lambert(0x2a2d38);
    for (const z of [-10, 10]) {
      const bench = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.5, 16), seat);
      bench.position.set(s * (FIELD_HALF_W + 8), -0.15, z);
      scene.add(bench);
      const rest = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.6, 16), back);
      rest.position.set(s * (FIELD_HALF_W + 8.5), 0.15, z);
      scene.add(rest);
    }
    // a water cooler on a table at each end of the bench
    for (const z of [-19, 19]) {
      const table = new THREE.Mesh(new THREE.BoxGeometry(1, 0.8, 1.6), back);
      table.position.set(s * (FIELD_HALF_W + 8), 0, z);
      scene.add(table);
      const cooler = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.6, 6), lambert(0xf28a1e));
      cooler.position.set(s * (FIELD_HALF_W + 8), 0.7, z);
      scene.add(cooler);
    }
  }

  // end zone pylons at each corner of both end zones
  const orange = lambert(0xff6a1a);
  for (const sx of [-1, 1]) for (const z of [-END_Z, -GOAL_Z, GOAL_Z, END_Z]) {
    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.5, 0.25), orange);
    pylon.position.set(sx * (FIELD_HALF_W + 0.15), 0.25, z);
    scene.add(pylon);
  }

  // the bowl
  const crowd = crowdTexture();
  const concrete = lambert(0xffffff, { map: concreteTexture(), side: THREE.DoubleSide });
  const padMat = lambert(0xffffff, { map: padTexture(), side: THREE.DoubleSide });
  const crowdMat = lambert(0xffffff, { map: crowd, side: THREE.DoubleSide });
  const rail = lambert(0x1c2340, { side: THREE.DoubleSide });
  const lit = (map: THREE.Texture) => ps1(new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }));
  const lowerRake = Math.hypot(13, 13 * RAKE1), upperRake = Math.hypot(14, 14 * RAKE2);
  scene.add(buildBowl([
    { mat: padMat, uYards: 45, v: [0, 1] },
    { mat: concrete, uYards: 4, v: [0, 0.25] },
    { mat: crowdMat, uYards: 6, v: [0, lowerRake / 11] },
    { mat: lit(ribbonTexture()), uYards: 40, v: [0, 1] },
    { mat: concrete, uYards: 4, v: [0, 0.5] },
    { mat: crowdMat, uYards: 6, v: [0, upperRake / 11] },
    { mat: rail, uYards: 4, v: [0, 1] },
    { mat: concrete, uYards: 4, v: [0, 0.4] },
    { mat: lambert(0xffffff, { map: facadeTexture(), side: THREE.DoubleSide }), uYards: 5, v: [1, 0] },
  ]));

  // press box on top of the home stand, glass facing the field
  {
    const glass = (() => {
      const [c, ctx] = canvas2d(32, 8);
      ctx.fillStyle = '#d8dae0';
      ctx.fillRect(0, 0, 32, 8);
      ctx.fillStyle = '#1c2230';
      ctx.fillRect(0, 2, 32, 4);
      ctx.fillStyle = '#3a4a6a';
      for (let x = 0; x < 32; x += 4) ctx.fillRect(x + 1, 2, 2, 1); // reflections
      ctx.fillStyle = '#d8dae0';
      for (let x = 0; x < 32; x += 4) ctx.fillRect(x, 2, 1, 4); // mullions
      ctx.fillStyle = TEAMS[0].endzone;
      ctx.fillRect(0, 7, 32, 1);
      const t = pixelTexture(c, true);
      t.repeat.set(6, 1);
      return t;
    })();
    const wall = lambert(0xc4c6cc);
    const win = lambert(0xffffff, { map: glass });
    const box = new THREE.Mesh(new THREE.BoxGeometry(7, 6, 50), [win, wall, lambert(0x6a6e78), wall, wall, wall]);
    box.position.set(-(BOWL_SX + BOWL_DEPTH - 4), BOWL_TOP + 3, 0);
    scene.add(box);
  }

  // goalposts at the back of each end zone
  const yellow = lambert(0xf2d03b);
  const pad = lambert(0x1c2340);
  const posts: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    const bar = (w: number, h: number, d: number, x: number, y: number, z: number, mat = yellow) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      g.add(m);
    };
    bar(0.3, 3.3, 0.3, 0, 1.65, 1.5);       // post
    bar(0.55, 2, 0.55, 0, 1, 1.5, pad);     // padding round its foot
    bar(0.25, 0.25, 1.6, 0, 3.3, 0.75);     // gooseneck
    bar(HASH_X * 2, 0.22, 0.22, 0, 3.33, 0); // crossbar
    bar(0.18, 10, 0.18, -HASH_X, 8.33, 0);  // uprights
    bar(0.18, 10, 0.18, HASH_X, 8.33, 0);
    bar(0.1, 1.2, 0.1, -HASH_X, 13.9, 0, lambert(0xff6a1a)); // wind ribbons
    bar(0.1, 1.2, 0.1, HASH_X, 13.9, 0, lambert(0xff6a1a));
    g.position.z = s * END_Z;
    g.rotation.y = s > 0 ? 0 : Math.PI;
    scene.add(g);
    posts.push(g);
  }

  // light towers behind the four corners of the bowl, their banks glowing through the fog
  const lampTex = (() => {
    const [c, x] = canvas2d(16, 8);
    x.fillStyle = '#2a2d38';
    x.fillRect(0, 0, 16, 8);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 8; k++) {
      x.fillStyle = (r + k) % 3 ? '#fff6d8' : '#ffe9a8';
      x.fillRect(k * 2, r * 2, 1, 1);
    }
    return pixelTexture(c);
  })();
  const pole = lambert(0x6a6e78);
  const lamp = new THREE.MeshBasicMaterial({ map: lampTex, fog: false });
  for (const i of [1, 3, 5, 7]) {
    const at = behindEdge(i, BOWL_DEPTH + 3);
    const g = new THREE.Group();
    // a lattice mast: four legs and cross braces
    for (const [lx, lz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, 52, 0.5), pole);
      leg.position.set(lx * 1.1, 26, lz * 1.1);
      g.add(leg);
    }
    for (let y = 4; y < 52; y += 6) {
      for (const r of [0, Math.PI / 2]) {
        const brace = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.3, 0.3), pole);
        brace.position.y = y;
        brace.rotation.y = r;
        for (const k of [-1.1, 1.1]) {
          const b = brace.clone();
          if (r === 0) b.position.z = k; else b.position.x = k;
          g.add(b);
        }
      }
    }
    const bank = new THREE.Mesh(new THREE.BoxGeometry(11, 5.5, 0.8), [pole, pole, pole, pole, lamp, pole]);
    bank.position.set(0, 54, 0.4);
    bank.rotation.x = 0.4; // tipped down at the field
    g.add(bank);
    g.position.set(at.x, -1, at.z);
    g.lookAt(0, -1, 0);
    scene.add(g);
  }

  // a scoreboard on top of each end stand: two legs, a frame, a lit face toward the field,
  // and the game's name on the back for anyone outside
  const boards: { canvas: HTMLCanvasElement; tex: THREE.Texture }[] = [];
  const backTex = (() => {
    const [c, x] = canvas2d(64, 32);
    x.fillStyle = '#22252e';
    x.fillRect(0, 0, 64, 32);
    x.fillStyle = TEAMS[0].endzone;
    x.fillRect(0, 0, 32, 3);
    x.fillStyle = TEAMS[1].endzone;
    x.fillRect(32, 0, 32, 3);
    x.fillStyle = '#ffcf3a';
    drawPixelText(x, 'ARCADE', 32, 12, 2);
    x.fillStyle = '#f4f0e6';
    drawPixelText(x, 'FOOTBALL', 32, 25, 1);
    return pixelTexture(c);
  })();
  const frame = lambert(0x22252e);
  const steel = lambert(0x4a4e58);
  for (const s of [-1, 1]) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 32;
    const tex = pixelTexture(canvas);
    const face = new THREE.MeshBasicMaterial({ map: tex, fog: false });
    const back = lambert(0xffffff, { map: backTex });
    const z = s * (BOWL_SZ + BOWL_DEPTH - 1);
    const W2 = 26, H2 = 13, Y0 = BOWL_TOP + 3;
    // the face points back at the field: -z for the far board, +z for the near one
    const mats = s > 0 ? [frame, frame, frame, frame, back, face] : [frame, frame, frame, frame, face, back];
    const board = new THREE.Mesh(new THREE.BoxGeometry(W2, H2, 1.4), mats);
    board.position.set(0, Y0 + H2 / 2, z);
    scene.add(board);
    // a trim round the face and a lit marquee strip along the top
    const trim = new THREE.Mesh(new THREE.BoxGeometry(W2 + 1, H2 + 1, 0.8), steel);
    trim.position.set(0, Y0 + H2 / 2, z);
    scene.add(trim);
    const marquee = new THREE.Mesh(new THREE.BoxGeometry(W2 + 1, 1.6, 1.6),
      ps1(new THREE.MeshBasicMaterial({ map: ribbonTexture(), fog: false })));
    marquee.position.set(0, Y0 + H2 + 1.3, z);
    scene.add(marquee);
    for (const lx of [-8, 8]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(1.4, BOWL_TOP + 4, 1.4), steel);
      leg.position.set(lx, (BOWL_TOP + 4) / 2 - 1, z + s * 1.2);
      scene.add(leg);
    }
    boards.push({ canvas, tex });
  }
  let boardKey = '';
  const setBoard = (score: [number, number] | null, quarter = '', clock = '') => {
    const key = `${score}|${quarter}|${clock}`;
    if (key === boardKey) return;
    boardKey = key;
    for (const { canvas, tex } of boards) {
      const x = canvas.getContext('2d')!;
      x.fillStyle = '#0c0d12';
      x.fillRect(0, 0, 64, 32);
      // a row of bulbs round the edge
      for (let i = 0; i < 64; i += 2) {
        x.fillStyle = i % 4 ? '#5a4a1a' : '#ffcf3a';
        x.fillRect(i, 0, 1, 1);
        x.fillRect(63 - i, 31, 1, 1);
      }
      if (!score) {
        // no game on: just the name
        x.fillStyle = '#ffcf3a';
        drawPixelText(x, 'ARCADE', 32, 11, 2);
        x.fillStyle = '#f4f0e6';
        drawPixelText(x, 'FOOTBALL', 32, 23, 1);
      } else {
        x.fillStyle = TEAMS[0].endzone;
        x.fillRect(0, 3, 32, 7);
        x.fillStyle = TEAMS[1].endzone;
        x.fillRect(32, 3, 32, 7);
        x.fillStyle = '#f4f0e6';
        drawPixelText(x, TEAMS[0].name, 16, 7, 1);
        drawPixelText(x, TEAMS[1].name, 48, 7, 1);
        x.fillStyle = '#ffcf3a';
        drawPixelText(x, String(score[0]), 16, 17, 2);
        drawPixelText(x, String(score[1]), 48, 17, 2);
        x.fillStyle = '#ff6a3a';
        drawPixelText(x, `${quarter} ${clock}`, 32, 27, 1);
      }
      tex.needsUpdate = true;
    }
  };
  setBoard(null);

  // the crowd bounces (a pixel at a time) when it's fired up
  let bounceT = 0;
  const update = (dt: number, excite: number) => {
    bounceT += dt;
    const hop = excite > 0.12 && Math.floor(bounceT * (5 + excite * 5)) % 2 === 1;
    crowd.offset.y = hop ? 1 / 32 : 0;
  };
  /** Team names changed (TEAMS already updated): repaint the end zones, the wall pads and the boards. */
  const setNames = () => {
    for (const [mat, make] of [[fieldMat, fieldTexture], [padMat, padTexture]] as const) {
      mat.map?.dispose();
      mat.map = make();
    }
    boardKey = '';
  };
  return { posts, update, setBoard, setNames };
}
/** Draw a flat ground mesh at a fixed place in the bottom-up stack (see the stadium floor).
 *  The field is 5; anything painted on the turf goes above it. The material must be opaque
 *  (alphaTest cutouts are fine): a transparent one would be drawn after the players, over their feet. */
export function groundLayer(m: THREE.Mesh, order: number) {
  const mat = m.material as THREE.Material;
  mat.depthFunc = THREE.AlwaysDepth; // always draws, still writes depth (turning the test off would stop the writes too)
  m.renderOrder = -20 + order;
}
/** Line of scrimmage (blue) and line to gain (yellow), painted on the turf. */
export function buildLines(scene: THREE.Scene) {
  const mk = (color: number) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, 0.35), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85 }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = 0.03;
    scene.add(m);
    return m;
  };
  return { los: mk(0x3b7bff), first: mk(0xffe03b) };
}
