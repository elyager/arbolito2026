import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RIBBON_STYLES, WRAP_STYLES } from '../giftStyles';
import { GiftItem, GiftRibbon, GiftWrap } from '../types';

const paperTexCache = new Map<string, THREE.CanvasTexture>();
let giftShadowTex: THREE.CanvasTexture | null = null;

const boxMatCache = new Map<GiftWrap, THREE.MeshStandardMaterial>();
const ribMatCache = new Map<GiftRibbon, THREE.MeshStandardMaterial>();
const bowGeoCache = new Map<string, THREE.BufferGeometry>();
const shapeGeoCache = new Map<string, THREE.BufferGeometry>();

let sharedGrooveMat: THREE.MeshBasicMaterial | null = null;
let sharedStringMat: THREE.MeshStandardMaterial | null = null;
let sharedContactShadowMat: THREE.MeshBasicMaterial | null = null;

function mergeParts(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const normalized = parts.map((raw) => {
    const g = raw.index ? raw.toNonIndexed() : raw.clone();
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    // Keep only position, normal, uv so mergeGeometries always succeeds
    for (const attr of Object.keys(g.attributes)) {
      if (attr !== 'position' && attr !== 'normal' && attr !== 'uv') {
        g.deleteAttribute(attr);
      }
    }
    raw.dispose();
    return g;
  });
  const merged = mergeGeometries(normalized, false);
  for (const g of normalized) g.dispose();
  if (!merged) throw new Error('Failed to merge gift geometries');
  return merged;
}

function getCachedGeo(key: string, factory: () => THREE.BufferGeometry): THREE.BufferGeometry {
  let geo = shapeGeoCache.get(key);
  if (!geo) {
    geo = factory();
    shapeGeoCache.set(key, geo);
  }
  return geo;
}

function getBoxMaterial(wrap: GiftWrap): THREE.MeshStandardMaterial {
  let mat = boxMatCache.get(wrap);
  if (!mat) {
    const wrapStyle = WRAP_STYLES[wrap] ?? WRAP_STYLES.linen;
    const paperTex = getPaperTexture(wrap);
    mat = new THREE.MeshStandardMaterial({
      map: paperTex,
      bumpMap: paperTex,
      bumpScale: 0.005,
      roughness: wrapStyle.roughness,
      metalness: wrapStyle.metalness,
    });
    boxMatCache.set(wrap, mat);
  }
  return mat;
}

function getRibbonMaterial(ribbon: GiftRibbon): THREE.MeshStandardMaterial {
  let mat = ribMatCache.get(ribbon);
  if (!mat) {
    const ribbonStyle = RIBBON_STYLES[ribbon] ?? RIBBON_STYLES.crimson;
    mat = new THREE.MeshStandardMaterial({
      color: ribbonStyle.hex,
      roughness: ribbon === 'twine' ? ribbonStyle.roughness : Math.max(0.24, ribbonStyle.roughness * 0.85),
      metalness: ribbon === 'twine' ? ribbonStyle.metalness : Math.min(0.45, ribbonStyle.metalness + 0.12),
    });
    ribMatCache.set(ribbon, mat);
  }
  return mat;
}

function getSharedGrooveMat(): THREE.MeshBasicMaterial {
  if (!sharedGrooveMat) {
    sharedGrooveMat = new THREE.MeshBasicMaterial({
      color: '#161e19',
      transparent: true,
      opacity: 0.16,
    });
  }
  return sharedGrooveMat;
}

function getSharedStringMat(): THREE.MeshStandardMaterial {
  if (!sharedStringMat) {
    sharedStringMat = new THREE.MeshStandardMaterial({
      color: '#cfb070',
      roughness: 0.38,
      metalness: 0.68,
    });
  }
  return sharedStringMat;
}

function getSharedContactShadowMat(): THREE.MeshBasicMaterial {
  if (!sharedContactShadowMat) {
    sharedContactShadowMat = new THREE.MeshBasicMaterial({
      map: getGiftShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
  }
  return sharedContactShadowMat;
}

export interface GiftCardLabels {
  toPrefix: string;
  fromPrefix: string;
  defaultTo: string;
}

function fitCardLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontWeight: number,
  startSize: number
): string {
  ctx.font = `${fontWeight} ${startSize}px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif`;
  if (ctx.measureText(text).width <= maxWidth) return text;
  let clipped = text;
  while (clipped.length > 3 && ctx.measureText(`${clipped}…`).width > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}…`;
}

function createGiftCardTexture(gift: GiftItem, labels?: GiftCardLabels): THREE.CanvasTexture {
  const w = 512;
  const h = 328;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm cotton-ivory cardstock base
  ctx.fillStyle = '#fdfbf6';
  ctx.fillRect(0, 0, w, h);

  // Subtle tactile cotton paper fibers
  ctx.fillStyle = 'rgba(180, 168, 148, 0.12)';
  for (let i = 0; i < 160; i++) {
    ctx.fillRect((i * 89) % w, (i * 137) % h, 3, 2);
  }

  // Delicate double-hairline gold foil border like a real stationery gift card
  ctx.strokeStyle = '#c5a25d';
  ctx.lineWidth = 4;
  ctx.strokeRect(16, 16, w - 32, h - 32);

  ctx.strokeStyle = 'rgba(197, 162, 93, 0.45)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(25, 25, w - 50, h - 50);

  // Tiny crimson festive accent star at top-right corner
  ctx.fillStyle = '#9b3327';
  drawFourPointStar(ctx, w - 48, 48, 12);

  const toPrefix = labels?.toPrefix ?? 'Para';
  const fromPrefix = labels?.fromPrefix ?? 'De';
  const toName = (gift.to || labels?.defaultTo || '').trim();
  const fromName = (gift.from || '').trim();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxTextW = w - 96;

  if (toName) {
    ctx.fillStyle = '#9b3327';
    ctx.font = '700 30px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(toPrefix.toUpperCase(), w / 2, 82);

    ctx.fillStyle = '#141c18';
    const fittedTo = fitCardLine(ctx, toName, maxTextW, 700, 72);
    ctx.font = '700 72px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillText(fittedTo, w / 2, 152);
  }

  if (fromName) {
    if (toName) {
      ctx.fillStyle = 'rgba(197, 162, 93, 0.65)';
      ctx.fillRect(108, 206, w - 216, 2.5);
    }
    const fromLine = fitCardLine(ctx, `${fromPrefix}: ${fromName}`, maxTextW, 600, 42);
    ctx.font = '600 42px "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = '#25312b';
    ctx.fillText(fromLine, w / 2, toName ? 254 : 172);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function getGiftShadowTexture(): THREE.CanvasTexture {
  if (giftShadowTex) return giftShadowTex;
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 14, 64, 64, 64);
  g.addColorStop(0, 'rgba(22, 26, 22, 0.34)');
  g.addColorStop(0.55, 'rgba(22, 26, 22, 0.14)');
  g.addColorStop(1, 'rgba(22, 26, 22, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  giftShadowTex = new THREE.CanvasTexture(canvas);
  return giftShadowTex;
}

function drawPaperGrain(ctx: CanvasRenderingContext2D, size: number, color: string, alpha = 0.14) {
  ctx.save();
  ctx.strokeStyle = color;
  for (let i = 0; i < size; i += 6) {
    ctx.globalAlpha = i % 12 === 0 ? alpha : alpha * 0.5;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }
  for (let i = 0; i < size; i += 10) {
    ctx.globalAlpha = alpha * 0.45;
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
  }
  ctx.restore();
}

function drawFourPointStar(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.beginPath();
  const inner = r * 0.28;
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const a = (i * Math.PI) / 4;
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
}

function drawSnowflake(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 6; i++) {
    ctx.rotate(Math.PI / 3);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -r);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(-r * 0.26, -r * 0.78);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(r * 0.26, -r * 0.78);
    ctx.stroke();
  }
  ctx.restore();
}

function drawMiniPine(ctx: CanvasRenderingContext2D, cx: number, cy: number, h: number) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.5);
  ctx.lineTo(cx - h * 0.34, cy + h * 0.15);
  ctx.lineTo(cx + h * 0.34, cy + h * 0.15);
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, cy - h * 0.18);
  ctx.lineTo(cx - h * 0.42, cy + h * 0.4);
  ctx.lineTo(cx + h * 0.42, cy + h * 0.4);
  ctx.closePath();
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(cx, cy + h * 0.4);
  ctx.lineTo(cx, cy + h * 0.56);
  ctx.stroke();
}

function getPaperTexture(wrap: GiftWrap): THREE.CanvasTexture {
  const cached = paperTexCache.get(wrap);
  if (cached) return cached;

  const s = WRAP_STYLES[wrap] ?? WRAP_STYLES.linen;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = s.base;
  ctx.fillRect(0, 0, size, size);

  switch (wrap) {
    case 'tartan': {
      // Classic holiday Royal Tartan plaid (crimson base, spruce & navy bands, gold & cream overcheck)
      const tile = 256;
      for (let ox = 0; ox < size; ox += tile) {
        for (let oy = 0; oy < size; oy += tile) {
          // Deep spruce wide bands
          ctx.fillStyle = 'rgba(20, 62, 44, 0.76)';
          ctx.fillRect(ox + 34, oy, 64, tile);
          ctx.fillRect(ox, oy + 34, tile, 64);

          // Midnight navy accent bands
          ctx.fillStyle = 'rgba(18, 30, 52, 0.58)';
          ctx.fillRect(ox + 156, oy, 38, tile);
          ctx.fillRect(ox, oy + 156, tile, 38);

          // Gold overcheck pin-lines
          ctx.fillStyle = '#dbb15b';
          ctx.fillRect(ox + 64, oy, 5, tile);
          ctx.fillRect(ox, oy + 64, tile, 5);

          // Crisp cream fine threads
          ctx.fillStyle = 'rgba(246, 240, 228, 0.85)';
          ctx.fillRect(ox + 174, oy, 3, tile);
          ctx.fillRect(ox, oy + 174, tile, 3);
        }
      }
      drawPaperGrain(ctx, size, '#121814', 0.14);
      break;
    }

    case 'nordic': {
      // Scandinavian winter knit pattern: snow-cream base with crimson snowflakes, diamonds & stitched rows
      ctx.strokeStyle = '#9f2a22';
      ctx.fillStyle = '#9f2a22';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';

      const step = 128;
      for (let y = 0; y < size; y += step) {
        // Dashed horizontal knit band
        ctx.fillStyle = '#214234';
        for (let x = 0; x < size; x += 24) {
          ctx.fillRect(x + 4, y + 6, 12, 4);
        }
        ctx.fillStyle = '#9f2a22';

        for (let x = 0; x < size; x += step) {
          drawSnowflake(ctx, x + 64, y + 68, 28);
          // Corner diamonds
          ctx.beginPath();
          ctx.moveTo(x, y + 68 - 10);
          ctx.lineTo(x + 10, y + 68);
          ctx.lineTo(x, y + 68 + 10);
          ctx.lineTo(x - 10, y + 68);
          ctx.closePath();
          ctx.fill();
        }
      }
      drawPaperGrain(ctx, size, '#cfc5b4', 0.12);
      break;
    }

    case 'botanical': {
      // Woodland botanical print: deep pine base with evergreen sprigs, holly leaves & crimson berries
      const cells = [
        [80, 90, 0.25],
        [260, 70, -0.4],
        [430, 110, 0.6],
        [140, 250, -0.55],
        [340, 230, 0.35],
        [60, 400, 0.8],
        [240, 390, -0.2],
        [420, 410, 0.45],
      ];
      for (const [cx, cy, rot] of cells) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rot);

        // Stem
        ctx.strokeStyle = '#4c7b63';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-42, 16);
        ctx.quadraticCurveTo(0, -4, 44, -14);
        ctx.stroke();

        // Pine needles / botanical leaves
        ctx.fillStyle = '#2f614c';
        for (let k = -3; k <= 3; k++) {
          ctx.save();
          ctx.translate(k * 12, -k * 3);
          ctx.beginPath();
          ctx.ellipse(0, -14, 5, 13, -0.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(2, 14, 5, 13, 0.35, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Red winter berries cluster
        ctx.fillStyle = '#b9342a';
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
        ctx.arc(9, -6, 5.5, 0, Math.PI * 2);
        ctx.arc(7, 7, 5.5, 0, Math.PI * 2);
        ctx.fill();

        // Berry specular dot
        ctx.fillStyle = '#e78778';
        ctx.beginPath();
        ctx.arc(-2, -2, 2, 0, Math.PI * 2);
        ctx.arc(7, -8, 1.8, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
      // Subtle golden pollen dots
      ctx.fillStyle = 'rgba(216, 182, 108, 0.55)';
      for (let i = 0; i < 36; i++) {
        const px = (i * 137) % size;
        const py = (i * 211) % size;
        ctx.beginPath();
        ctx.arc(px, py, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
      drawPaperGrain(ctx, size, '#0c1c16', 0.14);
      break;
    }

    case 'striped': {
      // Heritage atelier crimson & cream vertical stripes with fine gold pinstripes
      const stripeW = 64;
      for (let x = 0; x < size; x += stripeW * 2) {
        ctx.fillStyle = '#9c2d23';
        ctx.fillRect(x, 0, stripeW, size);

        // Metallic gold pinstripes flanking the crimson band
        ctx.fillStyle = '#d1a854';
        ctx.fillRect(x + stripeW + 4, 0, 3, size);
        ctx.fillRect(x + stripeW * 2 - 7, 0, 3, size);
      }
      drawPaperGrain(ctx, size, '#7d6b58', 0.1);
      break;
    }

    case 'starlight': {
      // Midnight navy with shimmering metallic gold starbursts & constellations
      ctx.fillStyle = '#e0bd6d';
      const stars: [number, number, number][] = [
        [64, 68, 22],
        [192, 124, 15],
        [324, 64, 24],
        [448, 140, 17],
        [112, 240, 18],
        [256, 256, 26],
        [402, 274, 16],
        [72, 396, 20],
        [208, 430, 16],
        [344, 388, 22],
        [462, 444, 18],
      ];
      for (const [x, y, r] of stars) {
        drawFourPointStar(ctx, x, y, r);
      }
      // Gold stardust dots
      ctx.fillStyle = 'rgba(232, 204, 134, 0.72)';
      for (let i = 0; i < 55; i++) {
        const px = (i * 97 + 23) % size;
        const py = (i * 173 + 41) % size;
        ctx.beginPath();
        ctx.arc(px, py, (i % 3) + 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      drawPaperGrain(ctx, size, '#0c1626', 0.12);
      break;
    }

    case 'polka': {
      // Deep berry/burgundy paper with staggered champagne-gold polka dots
      const spacing = 64;
      for (let row = 0; row < size / spacing + 1; row++) {
        const offsetX = row % 2 === 0 ? 0 : spacing / 2;
        for (let col = -1; col < size / spacing + 1; col++) {
          const cx = col * spacing + offsetX;
          const cy = row * spacing;
          ctx.fillStyle = '#ddb668';
          ctx.beginPath();
          ctx.arc(cx, cy, 11, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#f4dc9e';
          ctx.beginPath();
          ctx.arc(cx - 3, cy - 3, 3.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      drawPaperGrain(ctx, size, '#3b0e15', 0.14);
      break;
    }

    case 'kraft-stars': {
      // Rustic brown kraft paper with white ink hand-drawn stars, mini pines & snowflakes
      // Paper fibers first
      ctx.fillStyle = 'rgba(130, 98, 66, 0.22)';
      for (let i = 0; i < 180; i++) {
        ctx.fillRect((i * 83) % size, (i * 149) % size, 3, 2);
      }

      ctx.strokeStyle = 'rgba(248, 243, 234, 0.88)';
      ctx.fillStyle = 'rgba(248, 243, 234, 0.88)';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const step = 128;
      for (let gy = 0; gy < 4; gy++) {
        for (let gx = 0; gx < 4; gx++) {
          const cx = gx * step + 64;
          const cy = gy * step + 64;
          const kind = (gx + gy) % 3;
          if (kind === 0) {
            drawSnowflake(ctx, cx, cy, 24);
          } else if (kind === 1) {
            drawMiniPine(ctx, cx, cy, 46);
          } else {
            drawFourPointStar(ctx, cx, cy, 20);
          }
        }
      }
      drawPaperGrain(ctx, size, '#947450', 0.16);
      break;
    }

    case 'gingham': {
      // Classic cozy red & cream gingham check
      const cell = 64;
      for (let i = 0; i < size; i += cell * 2) {
        ctx.fillStyle = 'rgba(181, 58, 47, 0.42)';
        ctx.fillRect(i, 0, cell, size);
        ctx.fillRect(0, i, size, cell);
      }
      // Deepen intersections
      ctx.fillStyle = 'rgba(148, 36, 28, 0.58)';
      for (let x = 0; x < size; x += cell * 2) {
        for (let y = 0; y < size; y += cell * 2) {
          ctx.fillRect(x, y, cell, cell);
        }
      }
      drawPaperGrain(ctx, size, '#d5c7b4', 0.1);
      break;
    }

    case 'herringbone': {
      // Architectural frost & sage-silver herringbone chevron weave
      ctx.strokeStyle = '#5f766c';
      ctx.lineWidth = 7;
      ctx.lineCap = 'square';
      const colW = 32;
      const rowH = 32;
      for (let x = -colW; x < size + colW; x += colW * 2) {
        for (let y = -rowH; y < size + rowH; y += rowH) {
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x + colW, y + rowH * 0.65);
          ctx.lineTo(x + colW * 2, y);
          ctx.stroke();
        }
      }
      ctx.strokeStyle = 'rgba(248, 250, 248, 0.55)';
      ctx.lineWidth = 2.5;
      for (let x = -colW; x < size + colW; x += colW * 2) {
        for (let y = -rowH; y < size + rowH; y += rowH) {
          ctx.beginPath();
          ctx.moveTo(x, y + 12);
          ctx.lineTo(x + colW, y + 12 + rowH * 0.65);
          ctx.lineTo(x + colW * 2, y + 12);
          ctx.stroke();
        }
      }
      break;
    }

    case 'foil-emerald': {
      // Shimmering metallic emerald foil with subtle diagonal diamond luster
      const grad = ctx.createLinearGradient(0, 0, size, size);
      grad.addColorStop(0, '#104431');
      grad.addColorStop(0.5, '#1e6e50');
      grad.addColorStop(1, '#104431');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      ctx.strokeStyle = 'rgba(176, 232, 206, 0.2)';
      ctx.lineWidth = 2;
      const step = 48;
      for (let i = -size; i < size * 2; i += step) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i + size, size);
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(i + size, 0);
        ctx.lineTo(i, size);
        ctx.stroke();
      }
      break;
    }

    default: {
      // Classic artisan textured papers (linen, kraft, spruce, crimson, brass)
      if (wrap === 'kraft') {
        ctx.fillStyle = 'rgba(130, 98, 66, 0.24)';
        for (let i = 0; i < 200; i++) {
          ctx.fillRect((i * 73) % size, (i * 131) % size, 3, 2);
        }
      }
      drawPaperGrain(ctx, size, s.grain, 0.2);
      break;
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1.5, 1.5);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  paperTexCache.set(wrap, tex);
  return tex;
}

/**
 * Builds a thin, flat satin ribbon strip along a 3D curve with a subtly cambered
 * rectangular cross-section, variable width (for pinched knots), and optional V-cut dovetail tip.
 */
function createSatinRibbonGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  segments: number,
  widthAt: (t: number) => number,
  thickness: number,
  options?: {
    fixedWidthAxis?: THREE.Vector3;
    dovetailNotch?: number;
  }
): THREE.BufferGeometry {
  // 10-point closed flat-satin profile in (u in [-1, 1], v in [-1, 1])
  // Ordered so (T x delta) points outward when N = normalize(cross(W, T)).
  const profile: [number, number][] = [
    [1.0, 0.55],
    [0.5, 0.92],
    [0.0, 1.0],
    [-0.5, 0.92],
    [-1.0, 0.55],
    [-1.0, -0.55],
    [-0.5, -0.92],
    [0.0, -1.0],
    [0.5, -0.92],
    [1.0, -0.55],
  ];
  const ringPts = profile.length;
  const vertCount = (segments + 1) * ringPts;
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);

  const up = new THREE.Vector3(0, 1, 0);
  const p = new THREE.Vector3();
  const T = new THREE.Vector3();
  const W = new THREE.Vector3();
  const N = new THREE.Vector3();
  const vPos = new THREE.Vector3();
  const notchDepth = options?.dovetailNotch ?? 0;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPoint(t, p);
    curve.getTangent(t, T).normalize();

    if (options?.fixedWidthAxis) {
      W.copy(options.fixedWidthAxis);
      // Orthogonalize slightly against T just in case
      W.addScaledVector(T, -W.dot(T)).normalize();
    } else {
      W.crossVectors(T, up);
      if (W.lengthSq() < 1e-6) {
        W.set(1, 0, 0);
      } else {
        W.normalize();
      }
    }
    N.crossVectors(W, T).normalize();

    const halfW = widthAt(t) * 0.5;
    const halfTh = thickness * 0.5;
    // Smoothly blend the V-cut dovetail notch into the final 25% of the tail
    const notchBlend = notchDepth > 0 ? THREE.MathUtils.smoothstep(t, 0.72, 1.0) : 0;

    for (let k = 0; k < ringPts; k++) {
      const [u, v] = profile[k];
      const idx = i * ringPts + k;

      vPos.copy(p).addScaledVector(W, u * halfW).addScaledVector(N, v * halfTh);
      if (notchBlend > 0) {
        const pullBack = (1 - Math.abs(u)) * notchDepth * notchBlend;
        vPos.addScaledVector(T, -pullBack);
      }

      positions[idx * 3] = vPos.x;
      positions[idx * 3 + 1] = vPos.y;
      positions[idx * 3 + 2] = vPos.z;

      uvs[idx * 2] = (u + 1) * 0.5;
      uvs[idx * 2 + 1] = t;
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < segments; i++) {
    const rowA = i * ringPts;
    const rowB = (i + 1) * ringPts;
    for (let k = 0; k < ringPts; k++) {
      const kNext = (k + 1) % ringPts;
      const a = rowA + k;
      const b = rowB + k;
      const c = rowB + kNext;
      const d = rowA + kNext;
      indices.push(a, b, c, a, c, d);
    }
  }

  // Watertight end cap at t = 1 (for V-cut ribbon tails)
  if (notchDepth > 0) {
    const endRow = segments * ringPts;
    // Top points: 0,1,2,3,4 (u: +1 -> -1), Bottom points: 9,8,7,6,5 (u: +1 -> -1)
    for (let j = 0; j < 4; j++) {
      const t0 = endRow + j;
      const t1 = endRow + j + 1;
      const b1 = endRow + (9 - (j + 1));
      const b0 = endRow + (9 - j);
      indices.push(t0, b0, b1, t0, b1, t1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a tailored 3D satin Christmas gift bow as a single cached, merged BufferGeometry:
 * - 4 flat, gracefully arched satin loops that pinch tightly into the center knot
 * - 2 draped flat ribbon tails with crisp V-cut dovetail tips
 * - 1 folded satin center wrap band
 */
function getMergedBowGeometry(widthScale: number, drapeDrop = 0): THREE.BufferGeometry {
  const key = `${widthScale.toFixed(3)}_${drapeDrop.toFixed(3)}`;
  const cached = bowGeoCache.get(key);
  if (cached) return cached;

  const parts: THREE.BufferGeometry[] = [];
  const thickness = 0.0028 * widthScale;
  const zAxis = new THREE.Vector3(0, 0, 1);

  const makeSatinLoopGeo = (
    angleY: number,
    length: number,
    height: number,
    ribbonWidth: number,
    tiltZ: number
  ) => {
    const curve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0, 0.011 * widthScale, 0),
        new THREE.Vector3(length * 0.34, height * 0.94, 0),
        new THREE.Vector3(length * 0.78, height * 1.0, 0),
        new THREE.Vector3(length, height * 0.54, 0),
        new THREE.Vector3(length * 0.82, height * 0.14, 0),
        new THREE.Vector3(length * 0.38, 0.005 * widthScale, 0),
        new THREE.Vector3(0, 0.004 * widthScale, 0),
      ],
      false,
      'centripetal',
      0.5
    );

    const widthAt = (t: number) => {
      const pinch = Math.sin(t * Math.PI);
      const shaped = Math.pow(pinch, 0.42);
      return ribbonWidth * (0.34 + 0.66 * shaped);
    };

    const geo = createSatinRibbonGeometry(curve, 24, widthAt, thickness, {
      fixedWidthAxis: zAxis,
    });
    geo.rotateZ(tiltZ);
    geo.rotateY(angleY);
    return geo;
  };

  // Primary symmetrical outer loops
  const mainLen = 0.114 * widthScale;
  const mainH = 0.056 * widthScale;
  const mainW = 0.044 * widthScale;
  parts.push(makeSatinLoopGeo(0.14, mainLen, mainH, mainW, 0.03));
  parts.push(makeSatinLoopGeo(Math.PI - 0.14, mainLen, mainH, mainW, -0.03));

  // Secondary slightly taller inner loops for boutique double-bow fullness
  const innerLen = 0.09 * widthScale;
  const innerH = 0.068 * widthScale;
  const innerW = 0.037 * widthScale;
  parts.push(makeSatinLoopGeo(-0.42, innerLen, innerH, innerW, 0.05));
  parts.push(makeSatinLoopGeo(Math.PI + 0.42, innerLen, innerH, innerW, -0.05));

  // Flowing flat satin ribbon tails with classic V-cut dovetail tips
  const makeSatinTailGeo = (dirX: number, dirZ: number, length: number, curveBias: number) => {
    const perpX = -dirZ;
    const perpZ = dirX;
    const curve = new THREE.CatmullRomCurve3(
      [
        new THREE.Vector3(0, 0.012 * widthScale, 0),
        new THREE.Vector3(
          dirX * length * 0.32 + perpX * curveBias * 0.012,
          0.015 * widthScale - drapeDrop * 0.18,
          dirZ * length * 0.32 + perpZ * curveBias * 0.012
        ),
        new THREE.Vector3(
          dirX * length * 0.72 + perpX * curveBias * 0.018,
          0.005 * widthScale - drapeDrop * 0.62,
          dirZ * length * 0.72 + perpZ * curveBias * 0.018
        ),
        new THREE.Vector3(
          dirX * length,
          0.0025 * widthScale - drapeDrop,
          dirZ * length
        ),
      ],
      false,
      'centripetal',
      0.5
    );

    const tailW = 0.036 * widthScale;
    const widthAt = (t: number) => tailW * (0.4 + 0.6 * THREE.MathUtils.smoothstep(t, 0.0, 0.28));
    return createSatinRibbonGeometry(curve, 16, widthAt, thickness * 0.9, {
      dovetailNotch: tailW * 0.62,
    });
  };

  parts.push(
    makeSatinTailGeo(-0.92, 0.32, 0.118 * widthScale, 1),
    makeSatinTailGeo(0.84, -0.58, 0.118 * widthScale, -1)
  );

  // Tailored folded satin center wrap band hugging the knot
  const knotSpan = 0.034 * widthScale;
  const knotH = 0.029 * widthScale;
  const knotCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.003 * widthScale, -knotSpan),
    new THREE.Vector3(0, knotH * 0.78, -knotSpan * 0.62),
    new THREE.Vector3(0, knotH, 0),
    new THREE.Vector3(0, knotH * 0.78, knotSpan * 0.62),
    new THREE.Vector3(0, 0.003 * widthScale, knotSpan),
  ]);
  const knotW = 0.03 * widthScale;
  parts.push(
    createSatinRibbonGeometry(
      knotCurve,
      14,
      (t) => knotW * (1.0 - 0.16 * Math.sin(t * Math.PI)),
      thickness * 1.4,
      { fixedWidthAxis: new THREE.Vector3(1, 0, 0) }
    )
  );

  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) {
    throw new Error('Failed to merge bow geometry');
  }
  bowGeoCache.set(key, merged);
  return merged;
}

/**
 * Creates a smooth curved 3D pillow gift box geometry (arched top/bottom, pinched curved ends).
 */
function createPillowGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const geo = new THREE.BoxGeometry(w, h, d, 24, 8, 12);
  const pos = geo.attributes.position;
  const hw = w / 2;
  const hd = d / 2;

  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    const z = pos.getZ(i);

    const nx = x / hw;
    const nz = z / hd;

    // Arch smoothly across depth (lens cross-section) and pinch gracefully at both ends
    const zArch = Math.cos(nz * Math.PI * 0.45);
    const xPinch = 1 - 0.84 * Math.pow(Math.abs(nx), 2.5);
    y = y * zArch * xPinch;

    // Slight concave inward curve at the pinched end flaps
    x -= Math.sign(nx) * (1 - nz * nz) * 0.024 * Math.pow(Math.abs(nx), 2.2);

    pos.setXYZ(i, x, y + h * 0.5, z);
  }

  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
}

export interface GiftDims {
  w: number;
  h: number;
  d: number;
  footprint: number;
  stackable: boolean;
}

const GIFT_DIMS_BY_SHAPE: Record<GiftItem['shape'], GiftDims> = {
  tall: { w: 0.3, h: 0.46, d: 0.3, footprint: 0.24, stackable: true },
  wide: { w: 0.48, h: 0.24, d: 0.36, footprint: 0.31, stackable: true },
  cylinder: { w: 0.3, h: 0.44, d: 0.3, footprint: 0.21, stackable: true },
  hatbox: { w: 0.44, h: 0.26, d: 0.44, footprint: 0.27, stackable: true },
  hexagon: { w: 0.4, h: 0.3, d: 0.4, footprint: 0.26, stackable: true },
  pillow: { w: 0.44, h: 0.19, d: 0.28, footprint: 0.26, stackable: false },
  pyramid: { w: 0.36, h: 0.38, d: 0.36, footprint: 0.25, stackable: false },
  cube: { w: 0.38, h: 0.32, d: 0.38, footprint: 0.28, stackable: true },
};

export function getGiftDims(shape: GiftItem['shape']): GiftDims {
  return GIFT_DIMS_BY_SHAPE[shape] ?? GIFT_DIMS_BY_SHAPE.cube;
}

/**
 * Builds an artisan 3D gift box supporting 8 silhouettes (cube, tall, wide, cylinder,
 * hatbox, hexagon, pillow, pyramid) and 15 procedural wrap styles.
 */
export function buildArtisanGiftMesh(
  gift: GiftItem,
  placement?: {
    x: number;
    y: number;
    z: number;
    rotY: number;
    scale?: number;
    cardOnFront?: boolean;
    hasStackedGift?: boolean;
    isGround?: boolean;
    tiltX?: number;
    tiltZ?: number;
  },
  cardLabels?: GiftCardLabels
): THREE.Group {
  const group = new THREE.Group();
  const tagUserData = { kind: 'gift', giftId: gift.id };
  group.userData = tagUserData;

  const shape = gift.shape ?? 'cube';
  const dims = getGiftDims(shape);

  const boxMat = getBoxMaterial(gift.wrap);
  const ribMat = getRibbonMaterial(gift.ribbon);
  const grooveMat = getSharedGrooveMat();

  const putCardOnFront = Boolean(placement?.cardOnFront || placement?.hasStackedGift);
  const frontKey = putCardOnFront ? 'f' : 't';
  const ribW = gift.ribbon === 'twine' ? 0.022 : 0.042;
  const ribKey = gift.ribbon === 'twine' ? 'twine' : 'satin';
  const bodyH = dims.h - 0.055;
  let bowX = putCardOnFront ? 0 : -dims.w * 0.06;
  let bowY = dims.h + 0.005;
  let bowZ = putCardOnFront ? 0 : -dims.d * 0.14;
  let bowScale = Math.min(0.88, Math.min(dims.w, dims.d) * 2.15);
  let bowDrapeDrop = 0;

  if (shape === 'cylinder' || shape === 'hatbox') {
    bowScale = Math.min(0.88, dims.w * 2.15);
  } else if (shape === 'hexagon') {
    bowScale = 0.8;
  } else if (shape === 'pillow') {
    bowX = -dims.w * 0.06;
    bowY = dims.h + 0.002;
    bowZ = -0.048;
    bowScale = 0.72;
  } else if (shape === 'pyramid') {
    bowX = 0;
    bowY = dims.h - 0.012;
    bowZ = 0;
    bowScale = 0.74;
    bowDrapeDrop = 0.055;
  }

  // 1) Merged paper box + lid geometry (1 draw call per gift)
  const fullBoxGeo = getCachedGeo(`${shape}_fullbox`, () => {
    if (shape === 'cylinder' || shape === 'hatbox') {
      const r = dims.w / 2;
      const lidH = shape === 'hatbox' ? 0.084 : 0.072;
      const cBodyH = dims.h - lidH * 0.72;
      const segs = 28;
      const bodyG = new THREE.CylinderGeometry(r, r, cBodyH, segs);
      bodyG.translate(0, cBodyH / 2, 0);
      const lidR = r + (shape === 'hatbox' ? 0.015 : 0.012);
      const lidG = new THREE.CylinderGeometry(lidR, lidR, lidH, segs);
      lidG.translate(0, dims.h - lidH / 2, 0);
      return mergeParts([bodyG, lidG]);
    }
    if (shape === 'hexagon') {
      const r = dims.w / 2;
      const lidH = 0.072;
      const hBodyH = dims.h - 0.052;
      const bodyG = new THREE.CylinderGeometry(r, r, hBodyH, 6);
      bodyG.rotateY(Math.PI / 6);
      bodyG.translate(0, hBodyH / 2, 0);
      const lidR = r + 0.014;
      const lidG = new THREE.CylinderGeometry(lidR, lidR, lidH, 6);
      lidG.rotateY(Math.PI / 6);
      lidG.translate(0, dims.h - lidH / 2, 0);
      return mergeParts([bodyG, lidG]);
    }
    if (shape === 'pillow') {
      return createPillowGeometry(dims.w, dims.h, dims.d);
    }
    if (shape === 'pyramid') {
      const baseRadius = (dims.w * Math.SQRT2) / 2;
      const cone = new THREE.ConeGeometry(baseRadius, dims.h, 4);
      cone.rotateY(Math.PI / 4);
      cone.translate(0, dims.h / 2, 0);
      return cone;
    }
    const bodyG = new RoundedBoxGeometry(dims.w, bodyH, dims.d, 3, 0.018);
    bodyG.translate(0, bodyH / 2, 0);
    const lidH = 0.072;
    const lidG = new RoundedBoxGeometry(dims.w + 0.024, lidH, dims.d + 0.024, 3, 0.016);
    lidG.translate(0, dims.h - lidH / 2, 0);
    return mergeParts([bodyG, lidG]);
  });
  const fullBoxMesh = new THREE.Mesh(fullBoxGeo, boxMat);
  fullBoxMesh.userData = { ...tagUserData, isGiftHitTarget: true };
  fullBoxMesh.matrixAutoUpdate = false;
  fullBoxMesh.updateMatrix();
  group.add(fullBoxMesh);
  group.userData.hitMesh = fullBoxMesh;

  // Subtle lid shadow groove (for lidded shapes)
  if (shape !== 'pillow' && shape !== 'pyramid') {
    const grooveGeo = getCachedGeo(`${shape}_groove`, () => {
      if (shape === 'cylinder' || shape === 'hatbox') {
        const r = dims.w / 2;
        const lidH = shape === 'hatbox' ? 0.084 : 0.072;
        const g = new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.008, 28);
        g.translate(0, dims.h - lidH - 0.003, 0);
        return g;
      }
      if (shape === 'hexagon') {
        const r = dims.w / 2;
        const lidH = 0.072;
        const g = new THREE.CylinderGeometry(r + 0.004, r + 0.004, 0.008, 6);
        g.rotateY(Math.PI / 6);
        g.translate(0, dims.h - lidH - 0.002, 0);
        return g;
      }
      const lidH = 0.072;
      const g = new THREE.BoxGeometry(dims.w + 0.006, 0.008, dims.d + 0.006);
      g.translate(0, dims.h - lidH - 0.002, 0);
      return g;
    });
    const grooveMesh = new THREE.Mesh(grooveGeo, grooveMat);
    grooveMesh.matrixAutoUpdate = false;
    grooveMesh.updateMatrix();
    group.add(grooveMesh);
  }

  // 2) Merged ribbons + sculpted bow geometry (1 draw call per gift instead of 8-12!)
  const fullRibbonGeo = getCachedGeo(`${shape}_fullrib_${ribKey}_${frontKey}`, () => {
    const parts: THREE.BufferGeometry[] = [];
    if (shape === 'cylinder' || shape === 'hatbox') {
      const r = dims.w / 2;
      const lidH = shape === 'hatbox' ? 0.084 : 0.072;
      const lidR = r + (shape === 'hatbox' ? 0.015 : 0.012);
      const bandH = shape === 'hatbox' ? 0.036 : 0.026;
      const bandG = new THREE.CylinderGeometry(lidR + 0.004, lidR + 0.004, bandH, 28, 1, true);
      bandG.translate(0, dims.h - lidH * 0.5, 0);
      parts.push(bandG);

      const span = lidR * 2 + 0.012;
      const r1G = new RoundedBoxGeometry(span, dims.h + 0.009, ribW, 2, 0.004);
      r1G.translate(0, dims.h / 2 + 0.002, 0);
      const r2G = new RoundedBoxGeometry(ribW, dims.h + 0.009, span, 2, 0.004);
      r2G.translate(0, dims.h / 2 + 0.002, 0);
      parts.push(r1G, r2G);
    } else if (shape === 'hexagon') {
      const lidR = dims.w / 2 + 0.014;
      const flatToFlat = lidR * Math.sqrt(3) + 0.012;
      for (let k = 0; k < 3; k++) {
        const stripG = new RoundedBoxGeometry(ribW * 0.85, dims.h + 0.009, flatToFlat, 2, 0.004);
        stripG.rotateY((k * Math.PI) / 3);
        stripG.translate(0, dims.h / 2 + 0.002, 0);
        parts.push(stripG);
      }
    } else if (shape === 'pillow') {
      const bandG = createPillowGeometry(ribW * 1.15, dims.h + 0.012, dims.d + 0.012);
      bandG.translate(0, -0.005, 0);
      parts.push(bandG);
    } else if (shape === 'pyramid') {
      const halfW = dims.w / 2;
      const slopeLen = Math.hypot(halfW, dims.h);
      const slopeAngle = Math.atan2(halfW, dims.h);
      for (let k = 0; k < 4; k++) {
        const stripG = new THREE.BoxGeometry(ribW * 0.72, slopeLen, 0.008);
        stripG.rotateX(-slopeAngle);
        stripG.translate(0, dims.h / 2, halfW / 2 + 0.004);
        stripG.rotateY((k * Math.PI) / 2);
        parts.push(stripG);
      }
    } else {
      const r1G = new RoundedBoxGeometry(dims.w + 0.032, dims.h + 0.01, ribW, 2, 0.005);
      r1G.translate(0, dims.h / 2 + 0.002, 0);
      const r2G = new RoundedBoxGeometry(ribW, dims.h + 0.01, dims.d + 0.032, 2, 0.005);
      r2G.translate(0, dims.h / 2 + 0.002, 0);
      parts.push(r1G, r2G);
    }

    const bowClone = getMergedBowGeometry(bowScale, bowDrapeDrop).clone();
    bowClone.translate(bowX, bowY, bowZ);
    parts.push(bowClone);

    return mergeParts(parts);
  });
  const fullRibbonMesh = new THREE.Mesh(fullRibbonGeo, ribMat);
  fullRibbonMesh.userData = tagUserData;
  fullRibbonMesh.matrixAutoUpdate = false;
  fullRibbonMesh.updateMatrix();
  group.add(fullRibbonMesh);

  // 3) Single-draw-call gift card (replaces 6-material BoxGeometry which issued 6 draw calls per gift!)
  const cardW = Math.min(dims.w * 0.44, 0.165);
  const cardH = cardW * 0.64;
  const cardDepth = 0.0032;
  const cardTex = createGiftCardTexture(gift, cardLabels);
  const cardFaceMat = new THREE.MeshStandardMaterial({
    map: cardTex,
    roughness: 0.72,
    metalness: 0.0,
    emissive: '#ffffff',
    emissiveMap: cardTex,
    emissiveIntensity: 0.24,
  });
  cardFaceMat.userData = { disposable: true };

  const cardMesh = new THREE.Mesh(
    getCachedGeo(`card_${cardW.toFixed(3)}`, () => new THREE.BoxGeometry(cardW, cardH, cardDepth)),
    cardFaceMat
  );
  cardMesh.userData = tagUserData;

  let attachString = true;

  if (shape === 'pyramid') {
    const slopeAngle = Math.atan2(dims.w / 2, dims.h);
    cardMesh.position.set(0, dims.h * 0.28, dims.d * 0.405);
    cardMesh.rotation.set(-slopeAngle, 0, -0.04);
  } else if (shape === 'pillow') {
    cardMesh.position.set(dims.w * 0.19, dims.h * 0.91, dims.d * 0.24);
    cardMesh.rotation.set(-Math.PI / 2 + 0.38, 0.04, -0.14);
  } else if (putCardOnFront) {
    const frontZ = shape === 'hexagon' ? (dims.w / 2) * 0.866 : dims.d / 2;
    cardMesh.position.set(dims.w * 0.1, bodyH * 0.54, frontZ + 0.024);
    cardMesh.rotation.set(0, 0, -0.06);
    attachString = false;
  } else {
    cardMesh.position.set(dims.w * 0.06, dims.h + 0.021, dims.d * 0.24);
    cardMesh.rotation.set(-Math.PI / 2 + 0.22, 0.03, -0.14);
  }
  cardMesh.matrixAutoUpdate = false;
  cardMesh.updateMatrix();
  group.add(cardMesh);

  // 4) Merged brass eyelet + twine string geometry (1 draw call instead of 2)
  const hardwareGeo = getCachedGeo(`hw_${shape}_${frontKey}`, () => {
    const eyeletLocal = new THREE.Vector3(-cardW * 0.38, cardH * 0.34, cardDepth * 0.52);
    const eyeletG = new THREE.TorusGeometry(0.0048, 0.0014, 6, 12);
    eyeletG.translate(eyeletLocal.x, eyeletLocal.y, eyeletLocal.z);
    eyeletG.applyMatrix4(cardMesh.matrix);

    if (!attachString) return eyeletG;

    const eyeletPos = eyeletLocal.clone().applyMatrix4(cardMesh.matrix);
    const knotPos = new THREE.Vector3(bowX, bowY + 0.014, bowZ);
    const midPos = eyeletPos.clone().lerp(knotPos, 0.5);
    midPos.y += shape === 'pyramid' ? 0.012 : 0.018;
    const stringCurve = new THREE.CatmullRomCurve3([knotPos, midPos, eyeletPos]);
    const stringG = new THREE.TubeGeometry(stringCurve, 8, 0.0018, 5, false);
    return mergeParts([eyeletG, stringG]);
  });
  const hardwareMesh = new THREE.Mesh(hardwareGeo, getSharedStringMat());
  hardwareMesh.matrixAutoUpdate = false;
  hardwareMesh.updateMatrix();
  group.add(hardwareMesh);

  // Soft feathered contact shadow directly under ground-level gift boxes
  if (!placement || (placement.isGround ?? placement.y <= 0.01)) {
    const contactShadow = new THREE.Mesh(
      getCachedGeo(`shadow_${shape}`, () => new THREE.PlaneGeometry(dims.w * 1.9, dims.d * 1.9)),
      getSharedContactShadowMat()
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.014;
    contactShadow.matrixAutoUpdate = false;
    contactShadow.updateMatrix();
    group.add(contactShadow);
  }

  // Place naturally around the base (or stacked cleanly on top of a supporting gift)
  if (placement) {
    group.position.set(placement.x, placement.y, placement.z);
    group.rotation.order = 'YXZ';
    group.rotation.y = placement.rotY;
    if (placement.tiltX) group.rotation.x = placement.tiltX;
    if (placement.tiltZ) group.rotation.z = placement.tiltZ;
    if (placement.scale) group.scale.setScalar(placement.scale);
  } else {
    group.position.set(Math.cos(gift.angle) * gift.radius, 0, Math.sin(gift.angle) * gift.radius);
    group.rotation.y = -gift.angle + 0.45;
  }

  return group;
}

/**
 * Disposes only per-gift GPU resources (card canvas texture + face material)
 * while preserving all shared cached geometries, paper textures, and materials.
 */
export function disposeGiftAnchorChildren(anchor: THREE.Group): void {
  anchor.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat && mat.userData?.disposable) {
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.dispose();
      }
    }
  });
  anchor.clear();
}
