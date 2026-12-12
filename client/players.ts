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
const ONE_SHOT: Anim[] = ['Throw', 'Catch', 'Dive', 'Down', 'Juke', 'Spin', 'Knockdown', 'Kick', 'Windup', 'Tackle', 'GetUp', 'Handoff'];
const RUN_CYCLE_SPEED = 7; // yd/s the run cycle was keyed for

export function loadPlayerModel(): Promise<GLTF> {
  return new GLTFLoader().loadAsync('/models/player.glb');
}

export class PlayerView {
  readonly root = new THREE.Group();
  private mixer: THREE.AnimationMixer;
  private actions = new Map<string, THREE.AnimationAction>();
  private current: Anim | null = null;
  private t = 0;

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

    this.mixer = new THREE.AnimationMixer(body);
    for (const clip of gltf.animations) {
      const action = this.mixer.clipAction(clip);
      if (ONE_SHOT.includes(clip.name as Anim)) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      this.actions.set(clip.name, action);
    }
  }

  update(anim: Anim, speed: number, dt: number) {
    if (anim !== this.current) {
      if (this.current) this.actions.get(this.current)?.stop();
      this.actions.get(anim)?.reset().play();
      this.current = anim;
      this.t = 0;
    }
    const rate = anim === 'Run' || anim === 'Sprint' ? THREE.MathUtils.clamp(speed / RUN_CYCLE_SPEED, 0.6, 1.6) : 1;
    this.t += dt * rate;
    // step the animation in whole frames for the PS1 feel
    this.mixer.setTime(Math.floor(this.t * ANIM_FPS) / ANIM_FPS);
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
