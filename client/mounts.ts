// The things you can ride: a motorbike, a pig, a skateboard, a teammate's back.
// Low-poly boxes with flat PS1 shading, built once per player when first needed.
// Units are yards; +z is the way the rider faces.

import * as THREE from 'three';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { MountKind } from '../shared/items';
import type { Team } from '../shared/types';
import { lambert } from './ps1';
import { PlayerView } from './players';

export interface MountMesh {
  group: THREE.Group;
  /** Called every frame he's riding it, with his speed (yd/s). */
  update(speed: number, dt: number): void;
}

function box(w: number, h: number, d: number, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  return m;
}

export function buildMount(kind: MountKind, gltf: GLTF, team: Team, id: number): MountMesh {
  switch (kind) {
    case 'bike': return motorbike();
    case 'pig': return pig();
    case 'skate': return skateboard();
    case 'piggy': return piggyback(gltf, team, id);
  }
}

function motorbike(): MountMesh {
  const g = new THREE.Group();
  const red = lambert(0xd4302b), black = lambert(0x1c1c1c), chrome = lambert(0xb8bcc4), seat = lambert(0x2a2a2a);
  const wheels: THREE.Mesh[] = [];
  for (const z of [0.78, -0.72]) {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.16, 8), black);
    w.rotation.z = Math.PI / 2;
    w.position.set(0, 0.36, z);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 0.18, 6), chrome);
    hub.rotation.z = Math.PI / 2;
    hub.position.copy(w.position);
    g.add(w, hub);
    wheels.push(w);
  }
  g.add(
    box(0.34, 0.3, 0.75, red, 0, 0.72, 0.2),       // tank
    box(0.3, 0.2, 0.6, seat, 0, 0.72, -0.32),      // seat
    box(0.26, 0.22, 0.55, red, 0, 0.55, -0.55),    // tail
    box(0.3, 0.3, 0.5, chrome, 0, 0.5, 0.05),      // engine
    box(0.08, 0.6, 0.08, chrome, 0.12, 0.62, 0.72), // forks
    box(0.08, 0.6, 0.08, chrome, -0.12, 0.62, 0.72),
    box(0.8, 0.06, 0.06, chrome, 0, 1.05, 0.62),   // handlebars
    box(0.18, 0.16, 0.08, lambert(0xffe14a), 0, 0.92, 0.85), // headlight
    box(0.1, 0.1, 0.6, chrome, 0.22, 0.38, -0.4),  // exhaust
  );
  return {
    group: g,
    update(speed, dt) {
      for (const w of wheels) w.rotation.x += (speed / 0.36) * dt; // rolling
    },
  };
}

function pig(): MountMesh {
  const g = new THREE.Group();
  const pink = lambert(0xf2a0b4), dark = lambert(0xe07c95), eye = lambert(0x1c1c1c), saddle = lambert(0xd4302b);
  g.add(
    box(0.62, 0.55, 1.25, pink, 0, 0.62, 0),       // body
    box(0.5, 0.48, 0.45, pink, 0, 0.78, 0.78),     // head
    box(0.28, 0.2, 0.12, dark, 0, 0.7, 1.05),      // snout
    box(0.05, 0.06, 0.02, eye, 0.07, 0.7, 1.12),   // nostrils
    box(0.05, 0.06, 0.02, eye, -0.07, 0.7, 1.12),
    box(0.07, 0.07, 0.03, eye, 0.16, 0.9, 1.0),    // eyes
    box(0.07, 0.07, 0.03, eye, -0.16, 0.9, 1.0),
    box(0.14, 0.18, 0.06, dark, 0.18, 1.07, 0.68), // ears
    box(0.14, 0.18, 0.06, dark, -0.18, 1.07, 0.68),
    box(0.66, 0.08, 0.5, saddle, 0, 0.92, -0.05),  // saddle
    box(0.06, 0.06, 0.16, dark, 0, 0.8, -0.68),    // tail
  );
  const legs: THREE.Group[] = [];
  for (const [x, z] of [[0.2, 0.42], [-0.2, 0.42], [0.2, -0.42], [-0.2, -0.42]] as const) {
    const pivot = new THREE.Group();
    pivot.position.set(x, 0.45, z);
    pivot.add(box(0.16, 0.42, 0.16, dark, 0, -0.21, 0));
    g.add(pivot);
    legs.push(pivot);
  }
  let t = 0;
  return {
    group: g,
    update(speed, dt) {
      t += dt * Math.min(16, speed * 1.6);
      const step = Math.floor(t * 2) / 2; // trotting in stepped frames
      legs.forEach((l, i) => { l.rotation.x = Math.sin(step + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.6 * Math.min(1, speed / 2); });
    },
  };
}

function skateboard(): MountMesh {
  const g = new THREE.Group();
  const wood = lambert(0xc9873a), grip = lambert(0x2a2a2a), metal = lambert(0x8c8c8c), wheel = lambert(0xf4f0e6);
  g.add(
    box(0.32, 0.05, 1.0, wood, 0, 0.12, 0),
    box(0.3, 0.01, 0.96, grip, 0, 0.15, 0),
    box(0.3, 0.05, 0.14, wood, 0, 0.15, 0.53),     // kicktails
    box(0.3, 0.05, 0.14, wood, 0, 0.15, -0.53),
    box(0.26, 0.04, 0.06, metal, 0, 0.08, 0.33),   // trucks
    box(0.26, 0.04, 0.06, metal, 0, 0.08, -0.33),
  );
  for (const x of [0.15, -0.15]) for (const z of [0.33, -0.33]) g.add(box(0.06, 0.08, 0.08, wheel, x, 0.04, z));
  return { group: g, update() {} };
}

/** A teammate carrying you: one of your own, running hunched over with his arms hooked back. */
function piggyback(gltf: GLTF, team: Team, id: number): MountMesh {
  const g = new THREE.Group();
  const carrier = new PlayerView(gltf, team, id + 11, 0);
  g.add(carrier.root);
  return {
    group: g,
    update(speed, dt) {
      carrier.update(speed > 1 ? 'PiggyRun' : 'Idle', speed, dt);
    },
  };
}
