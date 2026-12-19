import * as THREE from 'three';

export const TREE_BOTTOM_Y = 0.72;
export const TREE_TOP_Y = 3.62;
export const TREE_HEIGHT = TREE_TOP_Y - TREE_BOTTOM_Y;
export const TREE_BASE_RADIUS = 1.24;

export function getTreeRadiusAt(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return TREE_BASE_RADIUS * Math.pow(1 - clamped * 0.94, 1.06) + 0.06;
}

export function getOuterFoliageRadiusAt(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return getTreeRadiusAt(clamped) + 0.19 * (1 - clamped * 0.42);
}

export function worldPointToTreeCoords(point: THREE.Vector3): {
  heightRatio: number;
  angle: number;
} {
  const rawT = (point.y - TREE_BOTTOM_Y) / TREE_HEIGHT;
  return {
    heightRatio: Math.max(0.16, Math.min(0.82, rawT)),
    angle: Math.atan2(point.z, point.x),
  };
}

export function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export function lazy<T>(factory: () => T): () => T {
  let cached: T | undefined;
  return () => (cached === undefined ? (cached = factory()) : cached);
}

export function splitIntoTwoBalancedLines(text: string): [string, string] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) {
    const mid = Math.ceil(text.length / 2);
    return [text.slice(0, mid), text.slice(mid)];
  }
  let bestIdx = 1;
  let bestDiff = Infinity;
  for (let i = 1; i < words.length; i++) {
    const diff = Math.abs(words.slice(0, i).join(' ').length - words.slice(i).join(' ').length);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestIdx = i;
    }
  }
  return [words.slice(0, bestIdx).join(' '), words.slice(bestIdx).join(' ')];
}
