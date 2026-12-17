// Little pixel-art icons for the shop and the HUD, drawn rect by rect (24×24, shown 3×).

import type { ItemKind } from '../shared/items';

const S = 24;
const cache = new Map<ItemKind, HTMLCanvasElement>();

type Draw = (r: (x: number, y: number, w: number, h: number, c: string) => void) => void;

const ART: Record<ItemKind, Draw> = {
  gun: (r) => {
    r(4, 8, 15, 4, '#9aa0ad');   // slide
    r(4, 8, 15, 1, '#c9ced8');
    r(18, 7, 1, 1, '#c9ced8');   // front sight
    r(3, 9, 2, 3, '#6d7280');
    r(5, 12, 6, 2, '#6d7280');   // frame
    r(6, 14, 4, 7, '#5b3a22');   // grip
    r(6, 14, 1, 7, '#7a5232');
    r(10, 13, 3, 3, '#6d7280');  // trigger guard
    r(11, 13, 1, 2, '#2a2a2a');
    r(19, 9, 2, 1, '#ffcc33');   // muzzle flash
    r(21, 8, 1, 3, '#ff8a2a');
  },
  lasso: (r) => {
    // a loop of rope with the coil trailing off
    const c = '#c9a45a', d = '#9a7838';
    r(9, 3, 10, 2, c); r(7, 5, 2, 2, c); r(19, 5, 2, 2, c);
    r(5, 7, 2, 5, c); r(21, 7, 2, 5, c);
    r(7, 12, 2, 2, c); r(19, 12, 2, 2, c);
    r(9, 14, 10, 2, c);
    r(9, 4, 10, 1, '#e6c983');
    r(12, 15, 3, 3, d);           // the knot
    r(11, 18, 2, 2, c); r(9, 20, 2, 2, c); r(5, 21, 4, 2, c); r(2, 20, 3, 2, d);
  },
  smoke: (r) => {
    r(5, 11, 14, 8, '#9aa0aa');
    r(3, 13, 4, 5, '#9aa0aa');
    r(17, 12, 5, 6, '#9aa0aa');
    r(7, 7, 8, 6, '#b7bcc6');
    r(12, 5, 6, 6, '#c9ced6');
    r(8, 8, 3, 2, '#e3e6ec');
    r(13, 6, 3, 2, '#eef0f4');
    r(5, 18, 14, 1, '#6f7580');
    r(3, 3, 3, 3, '#4a4f58');    // the canister flying off
    r(4, 2, 1, 1, '#e0473a');
  },
  mines: (r) => {
    for (const [x, y] of [[3, 13], [13, 15], [8, 6]] as const) {
      r(x, y + 2, 9, 3, '#2d3328');
      r(x + 1, y + 1, 7, 2, '#4a5240');
      r(x + 1, y + 1, 7, 1, '#5d6650');
      r(x + 4, y, 1, 1, '#ff3b2b'); // the blinking light
    }
  },
  grease: (r) => {
    // an oil can tipped over, glugging out a slick
    r(2, 17, 20, 4, '#2a2418');
    r(4, 16, 15, 1, '#2a2418');
    r(5, 18, 6, 1, '#5a4c30');    // shine
    r(14, 19, 4, 1, '#6a5a38');
    r(9, 4, 9, 8, '#d4302b');     // can
    r(9, 4, 9, 1, '#ff6b5b');
    r(11, 6, 5, 4, '#f2d24a');    // label
    r(5, 9, 4, 2, '#9aa0ad');     // spout
    r(4, 11, 2, 5, '#2a2418');    // the drip
  },
  decoys: (r) => {
    // three of the same guy, the back two see-through
    const man = (x: number, a: string, b: string) => {
      r(x + 1, 3, 4, 4, a);       // helmet
      r(x, 7, 6, 7, b);           // jersey
      r(x, 14, 2, 7, a);
      r(x + 4, 14, 2, 7, a);
    };
    man(1, '#5a6a9a', '#3a4a7a');
    man(17, '#5a6a9a', '#3a4a7a');
    man(9, '#9fb8ff', '#2a6fdb');
    r(10, 9, 2, 2, '#8a4a20');    // he's got the ball
    r(3, 0, 1, 2, '#ffffff'); r(19, 0, 1, 2, '#ffffff'); // "?"
  },
  armor: (r) => {
    // a flak vest
    r(5, 3, 4, 4, '#4a5a3a'); r(15, 3, 4, 4, '#4a5a3a');  // shoulders
    r(4, 7, 16, 14, '#55663f');
    r(11, 7, 2, 14, '#3a4a2a');   // zip
    r(6, 10, 4, 3, '#6d7f52'); r(14, 10, 4, 3, '#6d7f52'); // pockets
    r(6, 15, 4, 3, '#6d7f52'); r(14, 15, 4, 3, '#6d7f52');
    r(9, 3, 6, 2, '#2a2a2a');     // neck
    r(18, 8, 3, 2, '#d0d6de'); r(19, 7, 1, 1, '#ffffff'); // a bullet bouncing off
  },
  gloves: (r) => {
    // a big gooey glove
    r(6, 8, 12, 10, '#3cb043');
    r(6, 3, 3, 6, '#3cb043'); r(9, 2, 3, 7, '#3cb043'); r(12, 2, 3, 7, '#3cb043'); r(15, 4, 3, 5, '#3cb043');
    r(2, 10, 5, 3, '#3cb043');    // thumb
    r(7, 18, 10, 4, '#2a2a2a');   // cuff
    r(7, 9, 9, 1, '#6fd47a');
    // the goo
    r(7, 9, 2, 1, '#d8ff5a'); r(10, 12, 3, 2, '#d8ff5a'); r(14, 8, 2, 3, '#d8ff5a');
    r(11, 14, 1, 4, '#d8ff5a'); r(15, 11, 1, 3, '#d8ff5a');
  },
  guard: (r) => {
    // a big man in shades and a suit
    r(8, 1, 8, 7, '#c48a5a');     // bald head
    r(8, 4, 8, 2, '#111111');     // shades
    r(9, 4, 2, 1, '#5a6a8a');
    r(3, 8, 18, 13, '#1c1c22');   // suit, shoulders out to here
    r(10, 8, 4, 6, '#f4f0e6');    // shirt
    r(11, 9, 2, 6, '#d4302b');    // tie
    r(17, 6, 1, 3, '#888888');    // earpiece wire
    r(6, 21, 5, 3, '#1c1c22'); r(13, 21, 5, 3, '#1c1c22');
  },
  bike: (r) => {
    const wheel = (cx: number) => {
      r(cx - 3, 14, 7, 7, '#1c1c1c');
      r(cx - 1, 16, 3, 3, '#8c8c8c');
    };
    wheel(5); wheel(19);
    r(6, 12, 12, 3, '#d4302b');  // tank and body
    r(9, 10, 6, 2, '#d4302b');
    r(9, 10, 6, 1, '#ff6b5b');
    r(5, 11, 5, 2, '#222');      // seat
    r(17, 8, 2, 6, '#888');      // forks
    r(16, 7, 4, 1, '#bbb');      // bars
    r(3, 15, 4, 1, '#999');      // exhaust
  },
  pig: (r) => {
    r(3, 9, 16, 9, '#f2a0b4');   // body
    r(3, 9, 16, 1, '#f8c4d1');
    r(16, 7, 6, 7, '#f2a0b4');   // head
    r(20, 10, 3, 3, '#e07c95');  // snout
    r(21, 11, 1, 1, '#9a3a52');
    r(18, 8, 1, 1, '#1c1c1c');   // eye
    r(16, 5, 2, 3, '#e07c95');   // ear
    r(4, 18, 2, 3, '#e07c95');
    r(9, 18, 2, 3, '#e07c95');
    r(13, 18, 2, 3, '#e07c95');
    r(17, 17, 2, 4, '#e07c95');
    r(1, 9, 2, 1, '#e07c95');    // curly tail
    r(1, 8, 1, 1, '#e07c95');
    r(7, 4, 6, 5, '#d4302b');    // a saddle, for the rider
  },
  skate: (r) => {
    r(2, 12, 20, 3, '#c9873a');  // deck
    r(2, 12, 20, 1, '#e3a85a');
    r(1, 11, 2, 2, '#c9873a');   // kicktails
    r(21, 11, 2, 2, '#c9873a');
    r(5, 15, 3, 2, '#888');      // trucks
    r(16, 15, 3, 2, '#888');
    r(4, 17, 3, 3, '#f4f0e6');   // wheels
    r(8, 17, 2, 3, '#f4f0e6');
    r(15, 17, 2, 3, '#f4f0e6');
    r(18, 17, 3, 3, '#f4f0e6');
    r(8, 13, 8, 1, '#3cb043');   // stripe
  },
  piggy: (r) => {
    // the man underneath
    r(9, 4, 6, 5, '#7fa0ff');    // helmet
    r(8, 9, 8, 7, '#2a6fdb');    // jersey
    r(9, 16, 3, 6, '#dfe4ff');
    r(13, 16, 3, 6, '#dfe4ff');
    // the rider on his back, arms up
    r(3, 2, 5, 4, '#ffd34a');
    r(2, 6, 7, 6, '#e8c547');
    r(1, 0, 2, 6, '#e8c547');
    r(4, 12, 8, 3, '#dfe4ff');   // legs wrapped round
  },
};

/** The icon for an item (cached; draw it with drawImage, or clone the canvas). */
export function itemIcon(kind: ItemKind): HTMLCanvasElement {
  let c = cache.get(kind);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d')!;
  ART[kind]((x, y, w, h, col) => { ctx.fillStyle = col; ctx.fillRect(x, y, w, h); });
  cache.set(kind, c);
  return c;
}
