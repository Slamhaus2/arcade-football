// Player models: the Blender-built GLB (public/models/player.glb), cloned per
// player, recoloured per team and animated at a choppy 12 fps like a PS1 game.

import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Anim, Team } from '../shared/types';
import { drawPixelText, lambert, pixelTexture } from './ps1';
import { SKIN_TONES, TEAMS } from './teams';

const MODEL_SCALE = 1 / 0.9144; // the model is built in metres; the world is in yards
const ANIM_FPS = 12;
const LOOPS: Anim[] = ['Idle', 'Ready', 'Stance', 'Block', 'Run', 'Sprint', 'Carry', 'CarrySprint', 'Jump', 'Flex', 'Dejected'];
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

  constructor(gltf: GLTF, team: Team, id: number, num: number) {
    const body = SkeletonUtils.clone(gltf.scene);
    body.scale.setScalar(MODEL_SCALE);
    const look = TEAMS[team];
    const colors: Record<string, number> = {
      Jersey: look.jersey, Helmet: look.helmet, Pants: look.pants, Trim: look.trim,
      Skin: SKIN_TONES[(id * 7) % SKIN_TONES.length], Mask: 0x9a9aa2, Shoe: 0x141414,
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
    });
    this.root.add(body);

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

  update(anim: Anim, speed: number, dt: number) {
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
