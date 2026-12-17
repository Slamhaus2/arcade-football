// Items: what the shop sells, what each costs, and the rules shared by the server
// and the browser (mount handling is here so your own player's prediction rides
// exactly the way the server does).

export type ItemKind = 'gun' | 'lasso' | 'smoke' | 'mines' | 'grease' | 'decoys' | 'armor'
  | 'gloves' | 'guard' | 'bike' | 'pig' | 'skate' | 'piggy';
export type MountKind = 'bike' | 'pig' | 'skate' | 'piggy';

export interface ItemDef {
  kind: ItemKind;
  name: string;      // shop label (pixel font: A-Z 0-9 space)
  price: number;
  blurb: string;     // one line under it in the shop
  uses?: number;     // mines come in a pack
  passive?: boolean; // works on its own (no button)
}

/** Every item. The shop shows them by SHOP_LAYOUT, not in this order. */
export const ITEMS: ItemDef[] = [
  { kind: 'gun', name: 'GUN', price: 400, blurb: 'ONE SHOT. OUT FOR THE PLAY' },
  { kind: 'lasso', name: 'LASSO', price: 200, blurb: 'ROPES THE BALL CARRIER. TIED UP FOR A BIT' },
  { kind: 'smoke', name: 'SMOKE', price: 125, blurb: 'THEY GET LOST IN IT. YOU SEE YOUR GUYS' },
  { kind: 'mines', name: 'MINES X3', price: 150, blurb: 'DROP BEHIND YOU. THEY STAY ON THE FIELD', uses: 3 },
  { kind: 'grease', name: 'GREASE', price: 75, blurb: 'A SLICK BEHIND YOU. THEY SLIDE AND FALL' },
  { kind: 'decoys', name: 'DECOYS', price: 150, blurb: 'BALL CARRIER ONLY: 3 FAKES OF YOU RUN OFF' },
  { kind: 'armor', name: 'ARMOR', price: 150, blurb: 'AUTOMATIC: STOPS ONE BULLET OR MINE' },
  // Sticky gloves are retired for now (too strong). Their rules stay in game.ts, with the
  // icon and sound; to bring them back, uncomment this line, the passive line below, the
  // SUPPORT shop entry and the two 'gloves' entries in Game.cpuShop.
  // { kind: 'gloves', name: 'STICKY GLOVES', price: 100, blurb: 'AUTOMATIC: YOUR NEXT CATCH OR PICK IS A SURE THING' },
  { kind: 'guard', name: 'BODYGUARD', price: 175, blurb: 'AN EXTRA MAN BLOCKS FOR YOU ALL PLAY' },
  { kind: 'bike', name: 'MOTORBIKE', price: 300, blurb: 'FASTEST. TURNS LIKE A BUS' },
  { kind: 'pig', name: 'PIG', price: 200, blurb: 'FAST BUT HAS A MIND OF ITS OWN' },
  { kind: 'skate', name: 'SKATEBOARD', price: 125, blurb: 'FREE TURBO WHILE YOU ROLL. SLIDY' },
  { kind: 'piggy', name: 'PIGGYBACK', price: 150, blurb: 'SLOW BUT HE TAKES ONE TACKLE FOR YOU' },
];
ITEMS.find((d) => d.kind === 'armor')!.passive = true;
// ITEMS.find((d) => d.kind === 'gloves')!.passive = true; // sticky gloves retired
export const ITEM_BY_KIND = Object.fromEntries(ITEMS.map((d) => [d.kind, d])) as Record<ItemKind, ItemDef>;
/** The shop: two rows along the top of the play-calling screen, each row two labelled
 *  sections, and each section cheapest first. */
export interface ShopSection { name: string; items: ItemDef[] }
const section = (name: string, kinds: ItemKind[]): ShopSection =>
  ({ name, items: kinds.map((k) => ITEM_BY_KIND[k]).sort((a, b) => a.price - b.price) });
export const SHOP_LAYOUT: ShopSection[][] = [
  [section('SPEED', ['pig', 'skate', 'piggy', 'bike']), section('SUPPORT', [/* 'gloves', */ 'armor', 'guard'])],
  [section('ATTACK', ['grease', 'mines', 'lasso', 'gun']), section('TRICKS', ['smoke', 'decoys'])],
];
export const isMount = (k: ItemKind): k is MountKind => k === 'bike' || k === 'pig' || k === 'skate' || k === 'piggy';

// ---------------------------------------------------------------- money
export const START_CASH = 100;
export const PAY = {
  firstDown: 100,
  bigPlay: 75,       // a gain of BIG_PLAY yards or more, on top of anything else
  td: 200,
  twoPt: 100,       // a successful two-point try (the extra point kick pays nothing)
  fg: 100,
  sack: 125,
  stuff: 75,         // the defense holds them to no gain or a loss
  incomplete: 25,
  pick: 200,
  downs: 150,        // turnover on downs
  safety: 200,
};
export const BIG_PLAY = 20;
/** Catch-up money: the team behind gets this much per point it trails, every play, up to the cap. */
export const CATCHUP_PER_POINT = 5;
export const CATCHUP_MAX = 50;

// ---------------------------------------------------------------- the gun
export const GUN_RANGE = 25;          // yards
export const GUN_CONE = 1.2;          // radians either side of where he's facing
export const GUN_DRAW = 0.35;         // seconds from the button to the bang
export const GUN_HEADSHOT = 0.3;      // ...and of those, how many take the head off

// ---------------------------------------------------------------- the lasso
export const LASSO_RANGE = 12;
export const LASSO_DRAW = 0.25;       // the throw
export const LASSO_HIT = 0.9;
export const LASSO_TIE = 1.5;         // seconds he's tied up
export const LASSO_PULL = 2;          // yards he's yanked toward you

// ---------------------------------------------------------------- grease
export const GREASE_R = 1.8;          // yards
export const GREASE_ACCEL = 3;        // yd/s² on it: no grip at all
export const GREASE_FALL = 0.4;       // chance he goes down when he first steps in
export const GREASE_FALL_T = 1.0;     // ...for this long

// ---------------------------------------------------------------- decoys
export const DECOYS = 3;
export const DECOY_LIFE = 3.5;
export const DECOY_FOOL = 0.75;       // share of computer defenders who chase a fake

// ---------------------------------------------------------------- the bodyguard
export const GUARD_SPEED = 8;         // keeps up with anyone
export const GUARD_HOLD = 1.5;        // seconds he holds a man before he looks for the next
// ---------------------------------------------------------------- smoke
export const SMOKE_R = 7;             // yards
export const SMOKE_FULL = 2.5;        // seconds at full size
export const SMOKE_FADE = 2.0;        // then it thins out over this long
export const SMOKE_LIFE = SMOKE_FULL + SMOKE_FADE;
/** How big the cloud is `age` seconds after the pop (it puffs out fast, then thins). */
export function smokeRadius(age: number): number {
  if (age < 0.25) return SMOKE_R * (0.4 + 0.6 * (age / 0.25));
  if (age < SMOKE_FULL) return SMOKE_R;
  return SMOKE_R * Math.max(0, 1 - (age - SMOKE_FULL) / SMOKE_FADE * 0.6);
}

// ---------------------------------------------------------------- mines
export const MINE_TRIGGER = 0.75;     // step within this of a mine and it goes off
export const MINE_BLAST = 2.2;        // everyone of the other team this close goes flying
export const MINE_ARM = 0.5;          // seconds after it's dropped before it's live
export const MINE_GAP = 0.6;          // seconds between drops
export const MINES_MAX = 10;          // on the field at once; the oldest goes when there are more

// ---------------------------------------------------------------- mounts
export interface MountDef {
  speed: number;   // top speed × this
  accel: number;   // yd/s² (normal running is ACCEL = 24): low = wide turns and long slides
  time: number;    // seconds before you hop off
  wobble: number;  // radians the pig swings you off course
  freeTurbo: boolean;
  shield: boolean; // the piggyback man takes the first tackle
}
export const MOUNTS: Record<MountKind, MountDef> = {
  bike: { speed: 1.65, accel: 11, time: 4, wobble: 0, freeTurbo: false, shield: false },
  pig: { speed: 1.45, accel: 13, time: 5, wobble: 1.15, freeTurbo: false, shield: false },
  skate: { speed: 1.3, accel: 7, time: 6, wobble: 0, freeTurbo: true, shield: false },
  piggy: { speed: 1.12, accel: 22, time: 6, wobble: 0, freeTurbo: false, shield: true },
};
export const MOUNT_CODE: Record<MountKind, number> = { bike: 1, pig: 2, skate: 3, piggy: 4 };
export const MOUNT_OF_CODE: (MountKind | null)[] = [null, 'bike', 'pig', 'skate', 'piggy'];

/** The pig doesn't go quite where you point it. Same on the server and in prediction: it
 *  depends only on how long you've been riding. */
export function steerMount(kind: MountKind | null, age: number, wx: number, wz: number): { x: number; z: number } {
  if (!kind) return { x: wx, z: wz };
  const m = MOUNTS[kind];
  if (!m.wobble) return { x: wx, z: wz };
  // a slow drift, a jittery waggle, and every so often a hard bolt to one side
  const bolt = Math.max(0, Math.sin(age * 1.7 + 0.6)) ** 6 * Math.sign(Math.sin(age * 0.9 + 2.1));
  const raw = m.wobble * (0.5 * Math.sin(age * 3.3) + 0.3 * Math.sin(age * 9.7 + 1.7) + 0.2 * Math.sin(age * 17.3 + 0.4) + 0.9 * bolt);
  const a = Math.max(-1.5, Math.min(1.5, raw)); // never quite straight backwards
  const c = Math.cos(a), s = Math.sin(a);
  return { x: wx * c - wz * s, z: wx * s + wz * c };
}
