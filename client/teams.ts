// Placeholder teams until we pick real names and colours.

export interface TeamLook {
  name: string;
  jersey: number;
  helmet: number;
  pants: number;
  trim: number;
  endzone: string;
}

export const TEAMS: [TeamLook, TeamLook] = [
  { name: 'HOME', jersey: 0xb8231b, helmet: 0xb8231b, pants: 0xe9e4d4, trim: 0xf4f0e6, endzone: '#8f1f18' },
  { name: 'AWAY', jersey: 0xeeeeee, helmet: 0x1f3d8a, pants: 0x1f3d8a, trim: 0x1f3d8a, endzone: '#1f3d8a' },
];

export const SKIN_TONES = [0x8d5a3b, 0xc68863, 0x5b3a26, 0xe0b090, 0xa86b45];
