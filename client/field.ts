// The stadium: field texture, end zones, goalposts, stands and crowd.
// One world unit is one yard; the field is drawn at 4 texture pixels per yard.

import * as THREE from 'three';
import { END_Z, FIELD_HALF_W, GOAL_Z, HASH_X } from '../shared/constants';
import { drawPixelText, lambert, pixelTexture } from './ps1';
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
    // left side (−x): tops point at the −x sideline
    drawPixelText(ctx, n, col(-nx), row(z), 2, [0, 1], [1, 0]);
    drawPixelText(ctx, n, col(nx), row(z), 2, [0, -1], [-1, 0]);
  }
  return pixelTexture(canvas);
}

function crowdTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 32;
  const ctx = c.getContext('2d')!;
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

export function buildStadium(scene: THREE.Scene) {
  const sky = new THREE.Color('#6d8fd0');
  scene.background = sky;
  scene.fog = new THREE.Fog(sky, 70, 190);

  scene.add(new THREE.HemisphereLight(0xd8e4ff, 0x3a5a2a, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 2.0);
  sun.position.set(25, 50, -15);
  scene.add(sun);

  // field
  const field = new THREE.Mesh(new THREE.PlaneGeometry(W, L, 8, 24), lambert(0xffffff, { map: fieldTexture() }));
  field.rotation.x = -Math.PI / 2;
  scene.add(field);

  // the apron around the field
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(W + 24, L + 24, 4, 8), lambert(0x356b2c));
  apron.rotation.x = -Math.PI / 2;
  apron.position.y = -0.4; // well below the turf so it can't show through at a distance
  scene.add(apron);
  const track = new THREE.Mesh(new THREE.PlaneGeometry(W + 40, L + 40, 4, 8), lambert(0x8a5a3a));
  track.rotation.x = -Math.PI / 2;
  track.position.y = -0.8;
  scene.add(track);

  // stands: a padded wall, then raked seating full of crowd
  const crowd = crowdTexture();
  const crowdTex: THREE.Texture[] = [];
  const wallMat = lambert(0x1c2340);
  const addStand = (length: number, pos: THREE.Vector3, rotY: number) => {
    const g = new THREE.Group();
    const wall = new THREE.Mesh(new THREE.BoxGeometry(length, 2.2, 0.6), wallMat);
    wall.position.set(0, 1.1, 0);
    g.add(wall);
    const tex = crowd.clone();
    tex.repeat.set(length / 6, 3);
    tex.needsUpdate = true;
    crowdTex.push(tex);
    const seats = new THREE.Mesh(new THREE.PlaneGeometry(length, 34, 6, 3), lambert(0xffffff, { map: tex }));
    seats.position.set(0, 2.2 + 17 * Math.sin(Math.PI / 5), -17 * Math.cos(Math.PI / 5) - 0.3);
    seats.rotation.x = -(Math.PI / 2 - Math.PI / 5); // raked back at 36°
    g.add(seats);
    g.position.copy(pos);
    g.rotation.y = rotY;
    scene.add(g);
  };
  const sideX = FIELD_HALF_W + 20;
  const endZ = END_Z + 20;
  addStand(L + 40, new THREE.Vector3(sideX, 0, 0), -Math.PI / 2);
  addStand(L + 40, new THREE.Vector3(-sideX, 0, 0), Math.PI / 2);
  addStand(W + 40, new THREE.Vector3(0, 0, endZ), Math.PI);
  addStand(W + 40, new THREE.Vector3(0, 0, -endZ), 0);

  // goalposts at the back of each end zone
  const yellow = lambert(0xf2d03b);
  const posts: THREE.Group[] = [];
  for (const s of [-1, 1]) {
    const g = new THREE.Group();
    const bar = (w: number, h: number, d: number, x: number, y: number, z: number) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), yellow);
      m.position.set(x, y, z);
      g.add(m);
    };
    bar(0.3, 3.3, 0.3, 0, 1.65, 1.5);       // post
    bar(0.25, 0.25, 1.6, 0, 3.3, 0.75);     // gooseneck
    bar(HASH_X * 2, 0.22, 0.22, 0, 3.33, 0); // crossbar
    bar(0.18, 10, 0.18, -HASH_X, 8.33, 0);  // uprights
    bar(0.18, 10, 0.18, HASH_X, 8.33, 0);
    g.position.z = s * END_Z;
    g.rotation.y = s > 0 ? 0 : Math.PI;
    scene.add(g);
    posts.push(g);
  }
  // light towers at the four corners, their banks glowing through the fog
  const lampTex = (() => {
    const c = document.createElement('canvas');
    c.width = 16;
    c.height = 8;
    const x = c.getContext('2d')!;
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
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const g = new THREE.Group();
    const mast = new THREE.Mesh(new THREE.BoxGeometry(0.9, 40, 0.9), pole);
    mast.position.y = 20;
    g.add(mast);
    const bank = new THREE.Mesh(new THREE.BoxGeometry(9, 4.5, 0.8), [pole, pole, pole, pole, lamp, pole]);
    bank.position.set(0, 41, 0.4);
    bank.rotation.x = 0.35; // tipped down at the field
    g.add(bank);
    g.position.set(sx * (FIELD_HALF_W + 34), 0, sz * (END_Z + 14));
    g.lookAt(0, 0, 0);
    scene.add(g);
  }

  // a scoreboard over each end stand
  const boards: { canvas: HTMLCanvasElement; tex: THREE.Texture }[] = [];
  for (const s of [-1, 1]) {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 32;
    const tex = pixelTexture(canvas);
    const face = new THREE.MeshBasicMaterial({ map: tex, fog: false });
    const frame = lambert(0x22252e);
    const board = new THREE.Mesh(new THREE.BoxGeometry(20, 10, 1), [frame, frame, frame, frame, face, frame]);
    board.position.set(0, 26, s * (END_Z + 44));
    board.rotation.y = s > 0 ? Math.PI : 0;
    scene.add(board);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(1.2, 22, 1.2), frame);
    leg.position.set(0, 11, s * (END_Z + 44.5));
    scene.add(leg);
    boards.push({ canvas, tex });
  }
  let boardKey = '';
  const setBoard = (score: [number, number], quarter: string, clock: string) => {
    const key = `${score}|${quarter}|${clock}`;
    if (key === boardKey) return;
    boardKey = key;
    for (const { canvas, tex } of boards) {
      const x = canvas.getContext('2d')!;
      x.fillStyle = '#0c0d12';
      x.fillRect(0, 0, 64, 32);
      x.fillStyle = TEAMS[0].endzone;
      x.fillRect(2, 2, 28, 7);
      x.fillStyle = TEAMS[1].endzone;
      x.fillRect(34, 2, 28, 7);
      x.fillStyle = '#f4f0e6';
      drawPixelText(x, TEAMS[0].name.slice(0, 4), 16, 6, 1);
      drawPixelText(x, TEAMS[1].name.slice(0, 4), 48, 6, 1);
      x.fillStyle = '#ffcf3a';
      drawPixelText(x, String(score[0]), 16, 17, 2);
      drawPixelText(x, String(score[1]), 48, 17, 2);
      x.fillStyle = '#ff6a3a';
      drawPixelText(x, `${quarter} ${clock}`, 32, 27, 1);
      tex.needsUpdate = true;
    }
  };

  // the crowd bounces (a pixel at a time) when it's fired up
  let bounceT = 0;
  const update = (dt: number, excite: number) => {
    bounceT += dt;
    const hop = excite > 0.12 && Math.floor(bounceT * (5 + excite * 5)) % 2 === 1;
    for (const t of crowdTex) t.offset.y = hop ? 1 / 32 : 0;
  };
  return { posts, update, setBoard };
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
