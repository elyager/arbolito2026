import { GiftRibbon, GiftShape, GiftWrap } from './types';

const ALL_GIFT_SHAPES: readonly GiftShape[] = [
  'cube',
  'tall',
  'wide',
  'cylinder',
  'hatbox',
  'hexagon',
  'pillow',
  'pyramid',
];

interface WrapMeta {
  base: string;
  grain: string;
  roughness: number;
  metalness: number;
  ribbons: readonly GiftRibbon[];
}

export const WRAP_STYLES: Record<GiftWrap, WrapMeta> = {
  linen: { base: '#ece7db', grain: '#d7d0c0', roughness: 0.9, metalness: 0.0, ribbons: ['crimson', 'spruce', 'brass', 'burgundy', 'navy'] },
  kraft: { base: '#c5ab8b', grain: '#ab8e6c', roughness: 0.93, metalness: 0.0, ribbons: ['crimson', 'spruce', 'twine', 'cream', 'burgundy'] },
  spruce: { base: '#1c3c2f', grain: '#132a20', roughness: 0.82, metalness: 0.04, ribbons: ['brass', 'cream', 'crimson', 'silver'] },
  crimson: { base: '#9b3327', grain: '#7b251c', roughness: 0.76, metalness: 0.05, ribbons: ['brass', 'cream', 'spruce', 'silver'] },
  brass: { base: '#c7a25c', grain: '#aa8542', roughness: 0.34, metalness: 0.76, ribbons: ['spruce', 'burgundy', 'navy', 'cream', 'crimson'] },
  tartan: { base: '#8c2320', grain: '#183b2c', roughness: 0.84, metalness: 0.02, ribbons: ['brass', 'cream', 'spruce'] },
  nordic: { base: '#f2ece1', grain: '#a32c24', roughness: 0.88, metalness: 0.0, ribbons: ['crimson', 'spruce', 'twine', 'burgundy'] },
  botanical: { base: '#163128', grain: '#2d5746', roughness: 0.82, metalness: 0.04, ribbons: ['brass', 'cream', 'crimson', 'burgundy'] },
  striped: { base: '#f3ede2', grain: '#9c2d23', roughness: 0.8, metalness: 0.04, ribbons: ['spruce', 'brass', 'crimson', 'navy'] },
  starlight: { base: '#16253b', grain: '#d8b464', roughness: 0.62, metalness: 0.24, ribbons: ['brass', 'silver', 'cream'] },
  polka: { base: '#631d28', grain: '#dfb970', roughness: 0.72, metalness: 0.14, ribbons: ['brass', 'cream', 'silver'] },
  'kraft-stars': { base: '#b99b76', grain: '#f5efe4', roughness: 0.92, metalness: 0.0, ribbons: ['crimson', 'twine', 'spruce', 'cream'] },
  gingham: { base: '#f4eee4', grain: '#b53a2f', roughness: 0.88, metalness: 0.0, ribbons: ['spruce', 'cream', 'twine', 'brass'] },
  herringbone: { base: '#cad3cc', grain: '#6f857b', roughness: 0.84, metalness: 0.06, ribbons: ['spruce', 'burgundy', 'silver', 'navy', 'crimson'] },
  'foil-emerald': { base: '#14523b', grain: '#277a5a', roughness: 0.3, metalness: 0.74, ribbons: ['brass', 'cream', 'silver', 'crimson'] },
};

export const RIBBON_STYLES: Record<GiftRibbon, { hex: string; roughness: number; metalness: number }> = {
  crimson: { hex: '#9e3326', roughness: 0.42, metalness: 0.14 },
  brass: { hex: '#c8a158', roughness: 0.28, metalness: 0.82 },
  cream: { hex: '#f4efe4', roughness: 0.52, metalness: 0.05 },
  spruce: { hex: '#19372a', roughness: 0.48, metalness: 0.1 },
  navy: { hex: '#1a2c47', roughness: 0.46, metalness: 0.14 },
  burgundy: { hex: '#681c29', roughness: 0.44, metalness: 0.12 },
  silver: { hex: '#cfd6dc', roughness: 0.26, metalness: 0.84 },
  twine: { hex: '#b7976b', roughness: 0.92, metalness: 0.0 },
};

const ALL_GIFT_WRAPS = Object.keys(WRAP_STYLES) as GiftWrap[];

export function pickRandomGiftAppearance(): {
  shape: GiftShape;
  wrap: GiftWrap;
  ribbon: GiftRibbon;
} {
  const shape = ALL_GIFT_SHAPES[Math.floor(Math.random() * ALL_GIFT_SHAPES.length)];
  const wrap = ALL_GIFT_WRAPS[Math.floor(Math.random() * ALL_GIFT_WRAPS.length)];
  const palette = WRAP_STYLES[wrap].ribbons;
  return { shape, wrap, ribbon: palette[Math.floor(Math.random() * palette.length)] };
}
