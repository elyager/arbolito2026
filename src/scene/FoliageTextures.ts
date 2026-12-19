import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FoliageStyle, SnowStyle } from '../types';
import { lazy, seededRandom } from './treeMath';

const FOLIAGE_COLORS: Record<FoliageStyle, { deep: string; mid: string; tip: string; stem: string }> = {
  spruce: { deep: '#0b2017', mid: '#163a2b', tip: '#2a5943', stem: '#3b2b1e' },
  alpine: { deep: '#0f281d', mid: '#1e4a35', tip: '#386f52', stem: '#403022' },
  frosted: { deep: '#162f2b', mid: '#294e47', tip: '#588078', stem: '#3e332a' },
  cedar: { deep: '#0a1a13', mid: '#142e22', tip: '#254736', stem: '#36271c' },
};

const textureCache = new Map<string, THREE.CanvasTexture>();

export function getSpruceSprayTexture(foliage: FoliageStyle, snow: SnowStyle): THREE.CanvasTexture {
  const key = `${foliage}-${snow}`;
  const cached = textureCache.get(key);
  if (cached) return cached;

  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);
  const pal = FOLIAGE_COLORS[foliage];

  const drawTwig = (
    x0: number,
    y0: number,
    length: number,
    angle: number,
    needleLen: number,
    density: number,
    seed: number
  ) => {
    const rand = seededRandom(seed);
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);

    ctx.strokeStyle = pal.stem;
    ctx.lineWidth = Math.max(2, needleLen * 0.14);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x0 + cos * length, y0 + sin * length);
    ctx.stroke();

    for (let i = 0; i < density; i++) {
      const t = i / density;
      const bx = x0 + cos * length * t;
      const by = y0 + sin * length * t;
      const nLen = needleLen * (0.48 + 0.62 * Math.sin(t * Math.PI * 0.85 + 0.25)) * (0.85 + rand() * 0.3);

      for (const side of [-1, 1]) {
        const na = angle + (0.42 + (1 - t) * 0.36 + (rand() - 0.5) * 0.18) * side;
        const nx = bx + Math.cos(na) * nLen;
        const ny = by + Math.sin(na) * nLen;
        const rPick = rand();

        ctx.strokeStyle = t > 0.72 || rPick > 0.68 ? pal.tip : rPick > 0.28 ? pal.mid : pal.deep;
        ctx.lineWidth = 2.6 + rand() * 2.2;
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(nx, ny);
        ctx.stroke();

        if (snow !== 'none' && t > 0.58 && rand() < (snow === 'flocked' ? 0.56 : 0.16)) {
          ctx.strokeStyle = snow === 'flocked' ? 'rgba(249, 248, 244, 0.88)' : 'rgba(247, 246, 241, 0.55)';
          ctx.lineWidth = snow === 'flocked' ? 3.0 : 1.8;
          ctx.beginPath();
          ctx.moveTo(bx + Math.cos(na) * nLen * 0.68, by + Math.sin(na) * nLen * 0.68);
          ctx.lineTo(nx, ny);
          ctx.stroke();
        }
      }
    }
  };

  drawTwig(256, 478, 415, -Math.PI / 2, 74, 88, 101);
  const pairs: [number, number, number, number, number, number][] = [
    [420, 210, 0.62, 54, 46, 202],
    [350, 195, 0.54, 50, 42, 404],
    [275, 165, 0.46, 44, 36, 606],
    [205, 128, 0.38, 38, 28, 808],
    [145, 86, 0.3, 30, 20, 1010],
  ];
  for (const [y, len, spread, nLen, density, seed] of pairs) {
    drawTwig(256, y, len, -Math.PI / 2 - spread, nLen, density, seed);
    drawTwig(256, y, len, -Math.PI / 2 + spread, nLen, density, seed + 101);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  textureCache.set(key, tex);
  return tex;
}

export function createVolumetricBoughGeometry(): THREE.BufferGeometry {
  const makeCard = (rotZ: number, archY: number) => {
    const geo = new THREE.PlaneGeometry(0.62, 0.72, 2, 3);
    geo.translate(0, 0.34, 0);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const frac = pos.getY(i) / 0.72;
      pos.setZ(i, -Math.sin(frac * Math.PI) * archY - Math.abs(pos.getX(i)) * 0.14);
    }
    geo.rotateX(Math.PI / 2);
    geo.rotateZ(rotZ);
    geo.computeVertexNormals();
    return geo;
  };

  const g1 = makeCard(0.24, 0.06);
  const g2 = makeCard(-0.24, 0.06);
  const g3 = makeCard(0, 0.09);
  g3.rotateY(0.05);
  const merged = mergeGeometries([g1, g2, g3], false);
  g1.dispose();
  g2.dispose();
  g3.dispose();
  return merged;
}

export const getSharedBoughGeometry = lazy(createVolumetricBoughGeometry);
