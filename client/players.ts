// Player models: the Blender-built GLB (public/models/player.glb), cloned per
// player, recoloured per team and animated at a choppy 12 fps like a PS1 game.

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Anim, Team } from '../shared/types';
import { MOUNT_OF_CODE, type MountKind } from '../shared/items';
import { drawPixelText, lambert, pixelTexture } from './ps1';
import { SKIN_TONES, TEAMS } from './teams';
import { buildMount, type MountMesh } from './mounts';

const MODEL_SCALE = 1 / 0.9144; // the model is built in metres; the world is in yards
const ANIM_FPS = 12;
const LOOPS: Anim[] = ['Idle', 'Ready', 'Stance', 'Block', 'Run', 'Sprint', 'Carry', 'CarrySprint', 'Jump', 'Flex', 'Dejected', 'Ride', 'Piggy', 'PiggyRun'];
/** Running cycles share one stride, so switching between them (or catching on the run) keeps the step. */
const STRIDE: Anim[] = ['Run', 'Sprint', 'Carry', 'CarrySprint'];
/** On the move, these play on the arms and body only, over running legs: no sliding along frozen. */
const UPPER: Anim[] = ['Reach', 'Catch', 'Throw', 'Windup', 'Handoff'];
const UPPER_BONES = /^(spine|head|upperarm|forearm)/;
const LEG_BONES = /^(hips|thigh|shin)/;
const MOVING = 1.2;    // yd/s
const FADE_FRAMES = 2; // blend into a new animation over this many frames instead of snapping
const RUN_CYCLE_SPEED = 7; // yd/s the run cycle was keyed for

type Action = THREE.AnimationAction;
interface Layer { anim: Anim; t: number; legs: Anim | null }

/** Shot, headshot or blown up: the browser plays the knockdown, plus the flight and the gore. */
const DEAD: Anim[] = ['Shot', 'Headshot', 'Blown'];
/** Where the rider sits on each mount (yards): up/down from standing, and back along the mount. */
const SEAT: Record<MountKind, { y: number; z: number; yaw: number }> = {
  bike: { y: -0.27, z: -0.12, yaw: 0 },
  pig: { y: -0.12, z: -0.05, yaw: 0 },
  skate: { y: 0.13, z: 0, yaw: 1.25 },        // side-on, surfer style
  piggy: { y: 0.3, z: -0.3, yaw: 0 },         // on his back
};
/** The x-ray pass for your own players inside your smoke (main.ts draws layer 1 through everything). */
export const XRAY_LAYER = 1;

export function loadPlayerModel(): Promise<GLTF> {
  return new GLTFLoader().loadAsync('/models/player.glb');
}

export class PlayerView {
  readonly root = new THREE.Group();
  private mixer: THREE.AnimationMixer;
  private full = new Map<string, Action>();
  private upper = new Map<string, Action>();
  private legs = new Map<string, Action>();
  private cur: Layer | null = null;
  private prev: Layer | null = null;
  private fadeT = 0;
  private stride = 0;            // 0..1 through the running cycle
  private strideAnim: Anim = 'Run';
  private weights = new Map<Action, [number, number]>(); // this frame: time, weight
  /** Between the root (position, facing) and the body: seat height on a mount, the flight when he's hit. */
  private inner = new THREE.Group();
  /** How far the body is raised off the turf right now (mount seat, a hit's flight). */
  get lift() { return this.inner.position.y; }
  private head: THREE.Object3D | null;
  private gun: THREE.Object3D;
  private bodyMeshes: THREE.Mesh[] = [];
  private mounts = new Map<MountKind, MountMesh>();
  private outT = 0;
  private readonly gltf: GLTF;
  private readonly team: Team;
  private readonly id: number;
  readonly num: number;

  constructor(gltf: GLTF, team: Team, id: number, num: number, recolor: Record<string, number> = {}) {
    this.gltf = gltf;
    this.team = team;
    this.id = id;
    this.num = num;
    const body = SkeletonUtils.clone(gltf.scene);
    body.scale.setScalar(MODEL_SCALE);
    const look = TEAMS[team];
    const colors: Record<string, number> = {
      Jersey: look.jersey, Helmet: look.helmet, Pants: look.pants, Trim: look.trim,
      Skin: SKIN_TONES[(id * 7) % SKIN_TONES.length], Mask: 0x9a9aa2, Shoe: 0x141414, ...recolor,
    };
    const big = num >= 50 && num < 80; // linemen wear 50-79 and get the stockier body
    const skinny = body.getObjectByName('Player'), stocky = body.getObjectByName('Lineman');
    if (skinny && stocky) {
      skinny.visible = !big;
      stocky.visible = big;
    }
    const mats = new Map<string, THREE.Material>();
    body.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      if (!mesh.isMesh) return;
      mesh.frustumCulled = false; // rest-pose bounds don't follow the animation
      const name = (mesh.material as THREE.Material).name;
      if (!mats.has(name)) {
        mats.set(name, name === 'Number' ? lambert(0xffffff, { map: numberTexture(num, look.jersey, look.trim) }) : lambert(colors[name] ?? 0xff00ff));
      }
      mesh.material = mats.get(name)!;
      this.bodyMeshes.push(mesh);
    });
    this.root.add(this.inner);
    this.inner.add(body);
    // three.js drops the dot from bone names: head, forearmR
    this.head = body.getObjectByName('head') ?? null;
    this.gun = pistol();
    this.gun.visible = false;
    (body.getObjectByName('forearmR') ?? body).add(this.gun);

    // a blob shadow, as the PS1 did it
    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.55, 8),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.position.y = 0.02;
    this.root.add(shadow);

    // every clip whole, plus arms-only versions of the upper-body moves and legs-only running
    this.mixer = new THREE.AnimationMixer(body);
    const add = (map: Map<string, Action>, clip: THREE.AnimationClip) => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.enabled = false; // switched on per frame, with its own time and weight
      map.set(clip.name, a);
    };
    const part = (clip: THREE.AnimationClip, bones: RegExp) =>
      new THREE.AnimationClip(clip.name, clip.duration, clip.tracks.filter((t) => bones.test(t.name)));
    for (const clip of gltf.animations) {
      const name = clip.name as Anim;
      add(this.full, clip);
      if (UPPER.includes(name)) add(this.upper, part(clip, UPPER_BONES));
      if (STRIDE.includes(name)) add(this.legs, part(clip, LEG_BONES));
    }
  }

  /** See-through (your own decoys, so you know which one is you). */
  setGhost(on: boolean) {
    for (const m of this.bodyMeshes) {
      const mat = m.material as THREE.Material;
      mat.transparent = on;
      mat.opacity = on ? 0.45 : 1;
      mat.depthWrite = !on;
    }
  }

  /** Draw him through smoke (your own team, inside your own cloud). */
  setXray(on: boolean) {
    for (const m of this.bodyMeshes) {
      if (on) m.layers.enable(XRAY_LAYER);
      else m.layers.disable(XRAY_LAYER);
    }
  }

  /** Head height and position in the world, for where the gore comes from. */
  headWorld(out: THREE.Vector3): THREE.Vector3 {
    if (this.head) return this.head.getWorldPosition(out);
    return out.copy(this.root.position).setY(1.9);
  }

  update(anim: Anim, speed: number, dt: number, mountCode = 0) {
    const dead = DEAD.includes(anim);
    this.outT = dead ? this.outT + dt : 0;
    this.pose3(dead ? 'Knockdown' : anim, speed, dt);
    if (this.head) this.head.scale.setScalar(anim === 'Headshot' ? 0.001 : 1);
    this.gun.visible = anim === 'Aim';

    // the mount under him
    const kind = MOUNT_OF_CODE[mountCode] ?? null;
    if (kind && !this.mounts.has(kind)) {
      const m = buildMount(kind, this.gltf, this.team, this.id);
      this.mounts.set(kind, m);
      this.root.add(m.group);
    }
    for (const [k, m] of this.mounts) {
      m.group.visible = k === kind;
      if (k === kind) m.update(speed, dt);
    }
    const seat = kind ? SEAT[kind] : null;
    this.inner.position.set(0, seat?.y ?? 0, seat?.z ?? 0);
    this.inner.rotation.set(0, seat?.yaw ?? 0, 0);
    if (kind === 'pig') this.inner.position.y += Math.abs(Math.sin(this.outT + performance.now() / 1000 * 9)) * 0.06 * Math.min(1, speed / 3);

    // hit: lifted off his feet and flung back (blown up: way up, cartwheeling)
    if (dead) {
      const blown = anim === 'Blown';
      const T = blown ? 0.8 : 0.32;
      const u = Math.min(1, this.outT / T);
      const step = Math.floor(u * 10) / 10; // PS1-choppy
      this.inner.position.y = (blown ? 2.4 : 0.35) * 4 * step * (1 - step);
      if (blown) this.inner.rotation.x = -step * Math.PI * 2;
    }
  }

  private pose3(anim: Anim, speed: number, dt: number) {
    const moving = speed > MOVING;
    if (STRIDE.includes(anim)) this.strideAnim = anim;
    // the stride carries on underneath everything, paced by how fast he's going
    const strideLen = this.full.get(this.strideAnim)?.getClip().duration ?? 0.7;
    this.stride = (this.stride + (dt * THREE.MathUtils.clamp(speed / RUN_CYCLE_SPEED, 0.6, 1.6)) / strideLen) % 1;

    const legs = UPPER.includes(anim) && moving ? this.strideAnim : null;
    if (!this.cur || anim !== this.cur.anim) {
      this.prev = this.cur;
      this.cur = { anim, t: 0, legs };
      this.fadeT = 0;
    } else {
      this.cur.legs = legs; // started or stopped running mid-catch: just swap the legs
    }
    this.cur.t += dt;
    if (this.prev) this.prev.t += dt;
    this.fadeT += dt;

    // blend in over a couple of frames, stepped like everything else
    let w = 1;
    if (this.prev) {
      w = Math.min(1, (Math.floor(this.fadeT * ANIM_FPS) + 1) / (FADE_FRAMES + 1));
      if (w >= 1) this.prev = null;
    }
    this.weights.clear();
    this.pose(this.cur, w);
    if (this.prev) this.pose(this.prev, 1 - w);
    for (const map of [this.full, this.upper, this.legs]) {
      for (const a of map.values()) {
        const tw = this.weights.get(a);
        a.enabled = !!tw;
        if (!tw) continue;
        a.time = tw[0];
        a.setEffectiveWeight(tw[1]);
      }
    }
    this.mixer.update(0);
  }

  /** One animation's share of this frame: which actions, at what (whole-frame) time. */
  private pose(layer: Layer, w: number) {
    const set = (a: Action | undefined, t: number) => {
      if (!a) return;
      const d = a.getClip().duration;
      t = Math.floor(t * ANIM_FPS) / ANIM_FPS; // step in whole frames for the PS1 feel
      t = LOOPS.includes(a.getClip().name as Anim) ? t % d : Math.min(t, d - 1e-4);
      const had = this.weights.get(a);
      this.weights.set(a, [t, (had?.[1] ?? 0) + w]);
    };
    const strideT = (name: Anim) => this.stride * (this.full.get(name)?.getClip().duration ?? 0);
    if (STRIDE.includes(layer.anim)) set(this.full.get(layer.anim), strideT(layer.anim));
    else if (layer.legs) {
      set(this.upper.get(layer.anim), layer.t);
      set(this.legs.get(layer.legs), strideT(layer.legs));
    } else set(this.full.get(layer.anim), layer.t);
  }
}

/** The jersey number in the team's trim colour on a jersey-coloured patch. */
function numberTexture(num: number, bg: number, fg: number) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#' + bg.toString(16).padStart(6, '0');
  ctx.fillRect(0, 0, 16, 16);
  ctx.fillStyle = '#' + fg.toString(16).padStart(6, '0');
  drawPixelText(ctx, String(num), 8, 8, 2);
  const t = pixelTexture(c);
  t.flipY = false; // glTF UVs
  return t;
}

/** A little low-poly pistol, held in the right hand (forearm bone space: +y runs down the arm, metres). */
function pistol(): THREE.Object3D {
  const g = new THREE.Group();
  const metal = lambert(0x3a3d44), grip = lambert(0x5b3a22);
  const slide = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.17, 0.045), metal);
  slide.position.set(0, 0.33, 0.03);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.045, 0.09), grip);
  handle.position.set(0, 0.28, -0.02);
  g.add(slide, handle);
  g.scale.setScalar(2); // cartoon-sized, or it's lost at 240 lines
  g.position.y = -0.3;  // scaled round the hand, not the elbow
  return g;
}
