import * as THREE from 'three';
import { seededRandom, splitIntoTwoBalancedLines } from './treeMath';

export const GLOBE_CENTER_Y = 1.92;
export const GLOBE_RADIUS = 3.12;
export const SNOW_TERRAIN_CENTER_Y = 0.62;

/**
 * Returns the horizontal inner radius of the crystal glass dome at a given world Y.
 */
export function getGlobeInnerRadiusAtY(y: number, margin = 0.035): number {
  const dy = y - GLOBE_CENTER_Y;
  const rInner = GLOBE_RADIUS - margin;
  const sq = rInner * rInner - dy * dy;
  return sq > 0 ? Math.sqrt(sq) : 0;
}

/**
 * Deterministic 3D snow-field terrain height at world (x, z).
 * Forms a gentle central snowy clearing for the tree & gifts surrounded by
 * rolling hills, wind-carved drifts, and higher banks toward the sides/back,
 * filling roughly half of the lower crystal dome.
 */
export function getSnowTerrainHeight(x: number, z: number): number {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(z, x);
  const u = Math.min(1, r / 3.0);

  // Keep a level-ish cozy clearing directly under the tree trunk/planter
  const fieldMask = THREE.MathUtils.smoothstep(r, 0.42, 1.48);

  // Broad rolling winter-field hills
  const hillA = Math.sin(x * 0.92 + 0.55) * Math.cos(z * 0.84 - 0.35) * 0.16;
  const hillB = Math.sin((x * 0.72 - z * 0.78) * 1.12 + 1.35) * 0.11;
  // Wind-swept snowdrifts & medium ripples
  const driftA = Math.sin(x * 1.85 + z * 1.35 + 0.4) * 0.045;
  const driftB = Math.cos(x * 1.45 - z * 2.05 + 0.9) * 0.032;

  // Amphitheater rise around the rim: slightly lower in front (+Z) so the
  // clearing & gifts stay clearly visible, rising into rolling snowy hills on sides & back
  const backWeight = 0.5 - 0.5 * Math.sin(angle); // 0 at front (+Z), 0.5 at sides, 1 at back (-Z)
  const rimRise = Math.pow(u, 1.65) * (0.24 + 0.44 * backWeight);

  // Gentle mounded contour near the edge so the snow banks naturally into the glass
  const undulation = (hillA + hillB + driftA + driftB) * fieldMask;
  const rawY = SNOW_TERRAIN_CENTER_Y + rimRise + undulation;

  // Keep the clearing safely above the collar and well below the equator
  return THREE.MathUtils.clamp(rawY, 0.52, 1.42);
}

/**
 * Computes the outer radial boundary where the snow terrain meets the inner glass sphere
 * at a given azimuth angle (radians).
 */
export function getSnowTerrainEdgeRadius(angle: number, margin = 0.035): number {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  let rEdge = 2.86;
  for (let i = 0; i < 6; i++) {
    const y = getSnowTerrainHeight(cos * rEdge, sin * rEdge);
    rEdge = getGlobeInnerRadiusAtY(y, margin);
  }
  return rEdge;
}

/**
 * Returns the approximate unit surface normal of the snow terrain at world (x, z).
 */
export function getSnowTerrainNormal(x: number, z: number): THREE.Vector3 {
  const eps = 0.08;
  const hL = getSnowTerrainHeight(x - eps, z);
  const hR = getSnowTerrainHeight(x + eps, z);
  const hD = getSnowTerrainHeight(x, z - eps);
  const hU = getSnowTerrainHeight(x, z + eps);
  return new THREE.Vector3(hL - hR, 2 * eps, hD - hU).normalize();
}

export interface SnowGlobeResult {
  /** Root group containing pedestal, snow bed, glass dome, and hit mesh */
  group: THREE.Group;
  /** Invisible sphere for click-to-enter raycasting when outside */
  hitMesh: THREE.Mesh;
  /** Smoothly transitions glass visibility (0 = outside globe view, 1 = inside interior view) */
  setInteriorFactor: (factor: number) => void;
  /** Updates the engraved group name on the brass pedestal plaque */
  setPlaqueText: (text: string) => void;
  dispose: () => void;
}

function createWoodGrainTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const baseGrad = ctx.createLinearGradient(0, 0, 0, h);
  baseGrad.addColorStop(0, '#271a14');
  baseGrad.addColorStop(0.5, '#1e130e');
  baseGrad.addColorStop(1, '#140c09');
  ctx.fillStyle = baseGrad;
  ctx.fillRect(0, 0, w, h);

  for (let y = 0; y < h; y += 2) {
    const wave = Math.sin(y * 0.12) * 0.5 + 0.5;
    ctx.fillStyle = `rgba(68, 44, 30, ${0.05 + wave * 0.08})`;
    ctx.fillRect(0, y, w, 1.5);
  }

  for (let i = 0; i < 42; i++) {
    const y = (i / 42) * h;
    ctx.strokeStyle = `rgba(12, 7, 5, ${0.14 + (i % 4) * 0.05})`;
    ctx.lineWidth = 1 + (i % 3) * 0.6;
    ctx.beginPath();
    ctx.moveTo(0, y);
    for (let x = 0; x <= w; x += 32) {
      ctx.lineTo(x, y + Math.sin(x * 0.02 + i) * 3.5);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function splitPlaqueLines(text: string): [string, string] | null {
  return text.trim().split(/\s+/).filter(Boolean).length < 2 ? null : splitIntoTwoBalancedLines(text);
}

function drawPlaqueCanvas(
  ctx: CanvasRenderingContext2D,
  roughCtx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string
): void {
  // Bright, clean brushed brass plate for high contrast against deep engraved ink
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#dfb85c');
  grad.addColorStop(0.35, '#f6df96');
  grad.addColorStop(0.68, '#e6c268');
  grad.addColorStop(1, '#c99d42');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Roughness map: brushed brass stays satin-metallic (0.38 -> ~97),
  // while engraved border & lettering are fully matte (1.0 -> 255) so specular glare never washes them out
  roughCtx.fillStyle = 'rgb(97, 97, 97)';
  roughCtx.fillRect(0, 0, w, h);

  // Subtle brushed horizontal lines
  ctx.strokeStyle = 'rgba(255, 248, 224, 0.14)';
  ctx.lineWidth = 2;
  for (let y = 8; y < h; y += 8) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Deep engraved inner border
  ctx.strokeStyle = '#090502';
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  roughCtx.strokeStyle = '#ffffff';
  roughCtx.lineWidth = 12;
  roughCtx.strokeRect(24, 24, w - 48, h - 48);

  const normalized = (text || '').trim() || 'Santa Claus';
  const upper = normalized.toUpperCase();
  const displayText = !/\s/.test(upper) && upper.length <= 6 ? upper.split('').join(' ') : upper;

  // Use Georgia as primary serif so strokes stay bold and legible at snow-globe camera distance
  const fontFamily = 'Georgia, "Cormorant Garamond", serif';
  const maxWidth = w - 96;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  roughCtx.textAlign = 'center';
  roughCtx.textBaseline = 'middle';
  roughCtx.lineJoin = 'round';

  const drawEngravedLine = (line: string, y: number, size: number) => {
    const strokeW = Math.max(2.5, size * 0.032);
    // Subtle lower-right brass highlight
    ctx.fillStyle = 'rgba(255, 248, 220, 0.42)';
    ctx.fillText(line, w / 2 + 2.5, y + 3.5, maxWidth);

    // Pitch-dark engraved fill + bold stroke reinforcement
    ctx.strokeStyle = '#050301';
    ctx.lineWidth = strokeW;
    ctx.strokeText(line, w / 2, y, maxWidth);
    ctx.fillStyle = '#050301';
    ctx.fillText(line, w / 2, y, maxWidth);

    // Matte mask on roughness map so front lighting can't wash out the letters
    roughCtx.strokeStyle = '#ffffff';
    roughCtx.lineWidth = strokeW + 2;
    roughCtx.strokeText(line, w / 2, y, maxWidth);
    roughCtx.fillStyle = '#ffffff';
    roughCtx.fillText(line, w / 2, y, maxWidth);
  };

  let fontSize = 152;
  ctx.font = `700 ${fontSize}px ${fontFamily}`;
  const measured = ctx.measureText(displayText).width;
  if (measured > maxWidth) {
    fontSize = Math.floor(fontSize * (maxWidth / measured));
  }

  if (fontSize >= 64) {
    const fontStr = `700 ${fontSize}px ${fontFamily}`;
    ctx.font = fontStr;
    roughCtx.font = fontStr;
    drawEngravedLine(displayText, h / 2 + 4, fontSize);
    return;
  }

  const twoLines = splitPlaqueLines(displayText);
  if (twoLines) {
    let lineFontSize = 86;
    ctx.font = `700 ${lineFontSize}px ${fontFamily}`;
    const widest = Math.max(
      ctx.measureText(twoLines[0]).width,
      ctx.measureText(twoLines[1]).width
    );
    if (widest > maxWidth) {
      lineFontSize = Math.max(42, Math.floor(lineFontSize * (maxWidth / widest)));
    }
    const fontStr = `700 ${lineFontSize}px ${fontFamily}`;
    ctx.font = fontStr;
    roughCtx.font = fontStr;
    const lineGap = lineFontSize * 1.08;
    drawEngravedLine(twoLines[0], h / 2 - lineGap * 0.46 + 2, lineFontSize);
    drawEngravedLine(twoLines[1], h / 2 + lineGap * 0.54 + 2, lineFontSize);
    return;
  }

  const fallbackSize = Math.max(42, fontSize);
  const fontStr = `700 ${fallbackSize}px ${fontFamily}`;
  ctx.font = fontStr;
  roughCtx.font = fontStr;
  drawEngravedLine(displayText, h / 2 + 4, fallbackSize);
}

function createPlaqueTexture(initialText: string): {
  texture: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  updateText: (text: string) => void;
  redraw: () => void;
} {
  const w = 1024;
  const h = 320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = w;
  roughCanvas.height = h;
  const roughCtx = roughCanvas.getContext('2d')!;

  let currentText = initialText;
  drawPlaqueCanvas(ctx, roughCtx, w, h, currentText);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.anisotropy = 4;

  const redraw = () => {
    drawPlaqueCanvas(ctx, roughCtx, w, h, currentText);
    texture.needsUpdate = true;
    roughnessMap.needsUpdate = true;
  };

  const updateText = (nextText: string) => {
    const normalizedNext = (nextText || '').trim() || 'Santa Claus';
    const normalizedCurr = (currentText || '').trim() || 'Santa Claus';
    if (normalizedNext === normalizedCurr) return;
    currentText = nextText;
    redraw();
  };

  return { texture, roughnessMap, updateText, redraw };
}

function createSnowBedTextures(): {
  colorMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(size / 2, size / 2, 18, size / 2, size / 2, size / 2);
  grad.addColorStop(0, '#f4f8fc');
  grad.addColorStop(0.58, '#e8f1f8');
  grad.addColorStop(0.86, '#dce8f3');
  grad.addColorStop(1, '#cedeed');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const rand = seededRandom(409);
  for (let i = 0; i < 950; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.65 + rand() * 1.65;
    ctx.fillStyle = rand() > 0.42 ? 'rgba(255, 255, 255, 0.65)' : 'rgba(176, 200, 224, 0.34)';
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  const colorMap = new THREE.CanvasTexture(canvas);
  colorMap.colorSpace = THREE.SRGBColorSpace;
  colorMap.wrapS = THREE.RepeatWrapping;
  colorMap.wrapT = THREE.RepeatWrapping;

  // Soft wind-ripple + granular snow bump map
  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Gentle wind-swept snow drift bands
  for (let i = 0; i < 28; i++) {
    const y = (i / 28) * size;
    const wGrad = bCtx.createLinearGradient(0, y - 14, 0, y + 14);
    wGrad.addColorStop(0, 'rgba(128, 128, 128, 0)');
    wGrad.addColorStop(0.5, i % 2 === 0 ? 'rgba(168, 168, 168, 0.24)' : 'rgba(92, 92, 92, 0.2)');
    wGrad.addColorStop(1, 'rgba(128, 128, 128, 0)');
    bCtx.fillStyle = wGrad;
    bCtx.fillRect(0, y - 14, size, 28);
  }

  // Fine granular snow sparkle bumps
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.6 + rand() * 1.4;
    const v = Math.floor(110 + rand() * 55);
    bCtx.fillStyle = `rgba(${v}, ${v}, ${v}, 0.45)`;
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();
  }

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { colorMap, bumpMap };
}

/**
 * Builds the watertight 3D snow terrain (rolling winter field surface + curved
 * lower snow bowl pressed against the inside of the crystal glass dome).
 */
function buildSnowTerrainGeometry(): {
  topGeo: THREE.BufferGeometry;
  bowlGeo: THREE.BufferGeometry;
} {
  const angularSegs = 48;
  const radialSegs = 24;
  const wallSegs = 12;
  const margin = 0.035;

  // Precompute exact outer glass-intersection ring for every angular slice
  const edgeR = new Float32Array(angularSegs + 1);
  const edgeY = new Float32Array(angularSegs + 1);
  for (let j = 0; j <= angularSegs; j++) {
    const theta = (j / angularSegs) * Math.PI * 2;
    const r = getSnowTerrainEdgeRadius(theta, margin);
    edgeR[j] = r;
    edgeY[j] = getSnowTerrainHeight(Math.cos(theta) * r, Math.sin(theta) * r);
  }

  const valleyColor = new THREE.Color('#c9dced');
  const midColor = new THREE.Color('#ebf2f9');
  const crestColor = new THREE.Color('#fafdff');
  const shadowColor = new THREE.Color('#a4bacf');
  const tmpColor = new THREE.Color();

  // --- 1. Top sculpted snow field surface ---
  const topVertCount = (radialSegs + 1) * (angularSegs + 1);
  const topPos = new Float32Array(topVertCount * 3);
  const topUv = new Float32Array(topVertCount * 2);
  const topCol = new Float32Array(topVertCount * 3);

  let vi = 0;
  for (let i = 0; i <= radialSegs; i++) {
    const frac = i / radialSegs;
    for (let j = 0; j <= angularSegs; j++) {
      const theta = (j / angularSegs) * Math.PI * 2;
      const r = frac * edgeR[j];
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const y = getSnowTerrainHeight(x, z);

      topPos[vi * 3] = x;
      topPos[vi * 3 + 1] = y;
      topPos[vi * 3 + 2] = z;

      topUv[vi * 2] = x * 0.22 + 0.5;
      topUv[vi * 2 + 1] = z * 0.22 + 0.5;

      // Height-based snow shading: cool blue-lavender in hollows, crisp sunlit white on crests
      const hNorm = THREE.MathUtils.clamp((y - 0.55) / 0.72, 0, 1);
      if (hNorm < 0.5) {
        tmpColor.copy(valleyColor).lerp(midColor, hNorm * 2);
      } else {
        tmpColor.copy(midColor).lerp(crestColor, (hNorm - 0.5) * 2);
      }

      // Soft ambient occlusion shadow right beneath the Christmas tree base
      const treeAo = 1 - THREE.MathUtils.smoothstep(r, 0.15, 1.48);
      if (treeAo > 0.001) {
        tmpColor.lerp(shadowColor, treeAo * 0.42);
      }

      topCol[vi * 3] = tmpColor.r;
      topCol[vi * 3 + 1] = tmpColor.g;
      topCol[vi * 3 + 2] = tmpColor.b;
      vi++;
    }
  }

  const topIndices: number[] = [];
  const stride = angularSegs + 1;
  for (let i = 0; i < radialSegs; i++) {
    for (let j = 0; j < angularSegs; j++) {
      const a = i * stride + j;
      const b = (i + 1) * stride + j;
      const c = (i + 1) * stride + (j + 1);
      const d = i * stride + (j + 1);
      // Winding so normals face +Y (upward)
      topIndices.push(a, c, b);
      topIndices.push(a, d, c);
    }
  }

  const topGeo = new THREE.BufferGeometry();
  topGeo.setAttribute('position', new THREE.BufferAttribute(topPos, 3));
  topGeo.setAttribute('uv', new THREE.BufferAttribute(topUv, 2));
  topGeo.setAttribute('color', new THREE.BufferAttribute(topCol, 3));
  topGeo.setIndex(topIndices);
  topGeo.computeVertexNormals();

  // --- 2. Curved lower snow bowl hugging the inside of the glass dome ---
  const bowlVertCount = (wallSegs + 1) * (angularSegs + 1);
  const bowlPos = new Float32Array(bowlVertCount * 3);
  const bowlUv = new Float32Array(bowlVertCount * 2);
  const bowlCol = new Float32Array(bowlVertCount * 3);

  const bottomColor = new THREE.Color('#9cb4cb');
  const rimColor = new THREE.Color('#e3edf7');

  vi = 0;
  for (let k = 0; k <= wallSegs; k++) {
    const t = k / wallSegs;
    for (let j = 0; j <= angularSegs; j++) {
      const theta = (j / angularSegs) * Math.PI * 2;
      const y = THREE.MathUtils.lerp(-0.02, edgeY[j], t);
      const r = getGlobeInnerRadiusAtY(y, margin);
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;

      bowlPos[vi * 3] = x;
      bowlPos[vi * 3 + 1] = y;
      bowlPos[vi * 3 + 2] = z;

      bowlUv[vi * 2] = (j / angularSegs) * 4;
      bowlUv[vi * 2 + 1] = t;

      // Subtle packed-snow depth gradient from cool collar shadow up to bright snow rim
      const shadeT = Math.pow(t, 0.72);
      const strata = Math.sin(t * Math.PI * 5 + theta * 2) * 0.025;
      tmpColor.copy(bottomColor).lerp(rimColor, THREE.MathUtils.clamp(shadeT + strata, 0, 1));

      bowlCol[vi * 3] = tmpColor.r;
      bowlCol[vi * 3 + 1] = tmpColor.g;
      bowlCol[vi * 3 + 2] = tmpColor.b;
      vi++;
    }
  }

  const bowlIndices: number[] = [];
  for (let k = 0; k < wallSegs; k++) {
    for (let j = 0; j < angularSegs; j++) {
      const a = k * stride + j;
      const b = (k + 1) * stride + j;
      const c = (k + 1) * stride + (j + 1);
      const d = k * stride + (j + 1);
      // Outward-facing spherical wall so it is cleanly visible through the glass dome
      bowlIndices.push(a, b, c);
      bowlIndices.push(a, c, d);
    }
  }

  const bowlGeo = new THREE.BufferGeometry();
  bowlGeo.setAttribute('position', new THREE.BufferAttribute(bowlPos, 3));
  bowlGeo.setAttribute('uv', new THREE.BufferAttribute(bowlUv, 2));
  bowlGeo.setAttribute('color', new THREE.BufferAttribute(bowlCol, 3));
  bowlGeo.setIndex(bowlIndices);
  bowlGeo.computeVertexNormals();

  return { topGeo, bowlGeo };
}

const GLASS_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const GLASS_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;

  varying vec3 vWorldNormal;
  varying vec3 vViewDir;

  void main() {
    vec3 N = normalize(vWorldNormal);
    vec3 V = normalize(vViewDir);
    float ndotv = clamp(dot(N, V), 0.0, 1.0);

    // Crisp crystal glass Fresnel rim
    float fresnel = pow(1.0 - ndotv, 2.75);
    float rimTight = pow(1.0 - ndotv, 5.2);

    // Studio softbox curved reflections
    vec3 keyDir = normalize(vec3(0.45, 0.72, 0.52));
    vec3 fillDir = normalize(vec3(-0.62, 0.44, 0.38));
    vec3 H1 = normalize(keyDir + V);
    vec3 H2 = normalize(fillDir + V);
    float spec1 = pow(max(dot(N, H1), 0.0), 46.0) * 0.85;
    float spec2 = pow(max(dot(N, H2), 0.0), 18.0) * 0.24;

    vec3 glassTint = mix(vec3(0.76, 0.88, 0.97), vec3(1.0, 0.99, 0.96), rimTight);
    vec3 color = glassTint * (fresnel * 0.72 + rimTight * 0.55)
      + vec3(1.0, 0.98, 0.93) * spec1
      + vec3(0.84, 0.93, 1.0) * spec2;

    float alpha = clamp(
      0.045 + fresnel * 0.46 + rimTight * 0.35 + spec1 * 0.72 + spec2 * 0.25,
      0.0,
      0.92
    ) * uOpacity;

    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

/**
 * Builds the 3D crystal snow globe (lathe-turned wooden & brass pedestal,
 * sculpted snow bed floor, crystal glass dome with Fresnel reflections).
 */
export function buildSnowGlobe(initialPlaqueText = 'Santa Claus', fastShading = false): SnowGlobeResult {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  let disposed = false;

  const makeMat = (params: THREE.MeshStandardMaterialParameters): THREE.Material => {
    if (!fastShading) return new THREE.MeshStandardMaterial(params);
    return new THREE.MeshLambertMaterial({
      color: params.color,
      map: params.map,
      emissive: params.emissive,
      emissiveMap: params.emissiveMap,
      emissiveIntensity: params.emissiveIntensity,
      vertexColors: params.vertexColors,
      transparent: params.transparent,
      opacity: params.opacity,
      depthWrite: params.depthWrite,
      side: params.side,
    });
  };

  // 1. Lathe-turned sculpted walnut/ebony pedestal below y = 0
  const woodTex = createWoodGrainTexture();
  disposables.push(woodTex);

  const baseProfile: THREE.Vector2[] = [
    new THREE.Vector2(0.0, -1.12),
    new THREE.Vector2(2.68, -1.12),
    new THREE.Vector2(2.74, -1.04),
    new THREE.Vector2(2.66, -0.88),
    new THREE.Vector2(2.44, -0.74),
    new THREE.Vector2(2.34, -0.44),
    new THREE.Vector2(2.44, -0.18),
    new THREE.Vector2(2.58, -0.04),
    new THREE.Vector2(2.52, 0.04),
    new THREE.Vector2(2.42, 0.04),
    new THREE.Vector2(2.42, -0.06),
  ];
  const baseGeo = new THREE.LatheGeometry(baseProfile, 40);
  const baseMat = makeMat({
    map: woodTex,
    color: '#34231b',
    roughness: 0.46,
    metalness: 0.14,
  });
  const baseMesh = new THREE.Mesh(baseGeo, baseMat);
  group.add(baseMesh);
  disposables.push(baseGeo, baseMat);

  // Brushed brass trim rings around pedestal collar & foot
  const brassMat = makeMat({
    color: '#e0c072',
    roughness: 0.28,
    metalness: 0.56,
    emissive: new THREE.Color('#4a3614'),
    emissiveIntensity: 0.28,
  });
  disposables.push(brassMat);

  const collarGeo = new THREE.TorusGeometry(2.54, 0.048, 12, 48);
  const collarRing = new THREE.Mesh(collarGeo, brassMat);
  collarRing.rotation.x = Math.PI / 2;
  collarRing.position.y = 0.015;
  group.add(collarRing);
  disposables.push(collarGeo);

  const footRingGeo = new THREE.TorusGeometry(2.69, 0.036, 10, 48);
  const footRing = new THREE.Mesh(footRingGeo, brassMat);
  footRing.rotation.x = Math.PI / 2;
  footRing.position.y = -1.02;
  group.add(footRing);
  disposables.push(footRingGeo);

  // Curved brass nameplate plaque on the front of the pedestal (+Z)
  const plaque = createPlaqueTexture(initialPlaqueText);
  const plaqueTex = plaque.texture;
  const plaqueRoughTex = plaque.roughnessMap;
  const plaqueGeo = new THREE.CylinderGeometry(2.39, 2.43, 0.34, 20, 1, true, -0.26, 0.52);
  const plaqueMat = makeMat({
    map: plaqueTex,
    roughness: 1.0,
    roughnessMap: plaqueRoughTex,
    metalness: 0.2,
    emissive: new THREE.Color('#c6983e'),
    emissiveMap: plaqueTex,
    emissiveIntensity: 0.34,
  });
  const plaqueMesh = new THREE.Mesh(plaqueGeo, plaqueMat);
  plaqueMesh.position.y = -0.49;
  group.add(plaqueMesh);
  disposables.push(plaqueTex, plaqueRoughTex, plaqueGeo, plaqueMat);

  // Redraw plaque once web fonts finish loading so Cormorant Garamond renders crisply
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    document.fonts.ready.then(() => {
      if (!disposed) {
        plaque.redraw();
      }
    });
  }

  // 2. Sculpted 3D snow field terrain & curved lower snow bowl (~50% of bottom of dome)
  const { colorMap: snowTex, bumpMap: snowBumpTex } = createSnowBedTextures();
  const { topGeo: snowTerrainGeo, bowlGeo: snowBowlGeo } = buildSnowTerrainGeometry();

  const snowTerrainMat = makeMat({
    map: snowTex,
    bumpMap: snowBumpTex,
    bumpScale: 0.026,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.03,
  });
  const snowTerrain = new THREE.Mesh(snowTerrainGeo, snowTerrainMat);
  group.add(snowTerrain);

  const snowBowl = new THREE.Mesh(snowBowlGeo, snowTerrainMat);
  group.add(snowBowl);
  disposables.push(snowTex, snowBumpTex, snowTerrainGeo, snowBowlGeo, snowTerrainMat);

  // 3. Crystal Glass Dome (truncated cleanly where it seats into the pedestal collar)
  // Sphere center at y = GLOBE_CENTER_Y, radius = GLOBE_RADIUS.
  // Polar angle where y = -0.02: cos(theta) = (-0.02 - 1.92) / 3.12 = -0.6218 -> theta ~ 2.242 rad
  const domeThetaLength = Math.acos((-0.02 - GLOBE_CENTER_Y) / GLOBE_RADIUS);
  const domeGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 36, 24, 0, Math.PI * 2, 0, domeThetaLength);

  // Outer physical glass sheen (for environment reflections on desktop hardware GPUs)
  const physicalGlassMat = new THREE.MeshStandardMaterial({
    color: '#e6f3ff',
    transparent: true,
    opacity: 0.11,
    roughness: 0.04,
    metalness: 0.12,
    envMapIntensity: 1.75,
    depthWrite: false,
  });
  const physicalDome = new THREE.Mesh(domeGeo, physicalGlassMat);
  physicalDome.position.y = GLOBE_CENTER_Y;
  physicalDome.renderOrder = 10;
  physicalDome.visible = !fastShading;
  group.add(physicalDome);
  disposables.push(domeGeo, physicalGlassMat);

  // Custom Fresnel + studio reflection glass shader shell
  const shaderGlassMat = new THREE.ShaderMaterial({
    vertexShader: GLASS_VERTEX_SHADER,
    fragmentShader: GLASS_FRAGMENT_SHADER,
    uniforms: {
      uOpacity: { value: 1.0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
  const shaderDome = new THREE.Mesh(domeGeo, shaderGlassMat);
  shaderDome.position.y = GLOBE_CENTER_Y;
  shaderDome.scale.setScalar(1.003);
  shaderDome.renderOrder = 11;
  group.add(shaderDome);
  disposables.push(shaderGlassMat);

  // Subtle ambient contact shadow beneath the snow globe pedestal
  const pedShadowCanvas = document.createElement('canvas');
  pedShadowCanvas.width = 256;
  pedShadowCanvas.height = 256;
  const pCtx = pedShadowCanvas.getContext('2d')!;
  const pGrad = pCtx.createRadialGradient(128, 128, 18, 128, 128, 124);
  pGrad.addColorStop(0, 'rgba(0, 0, 0, 0.72)');
  pGrad.addColorStop(0.55, 'rgba(0, 0, 0, 0.34)');
  pGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  pCtx.fillStyle = pGrad;
  pCtx.fillRect(0, 0, 256, 256);
  const pedShadowTex = new THREE.CanvasTexture(pedShadowCanvas);
  const pedShadowGeo = new THREE.PlaneGeometry(7.2, 7.2);
  const pedShadowMat = new THREE.MeshBasicMaterial({
    map: pedShadowTex,
    transparent: true,
    depthWrite: false,
  });
  const pedShadow = new THREE.Mesh(pedShadowGeo, pedShadowMat);
  pedShadow.rotation.x = -Math.PI / 2;
  pedShadow.position.y = -1.13;
  group.add(pedShadow);
  disposables.push(pedShadowTex, pedShadowGeo, pedShadowMat);

  // 4. Invisible sphere hit mesh for click-to-enter raycasting when outside
  const hitGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.01, 24, 18);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.y = GLOBE_CENTER_Y;
  group.add(hitMesh);
  disposables.push(hitGeo, hitMat);

  const setInteriorFactor = (factor: number) => {
    const t = Math.max(0, Math.min(1, factor));
    // Fade the glass dome smoothly as the camera dives through it (0.2 -> 0.68)
    const glassVis = 1 - THREE.MathUtils.smoothstep(t, 0.18, 0.68);
    shaderGlassMat.uniforms.uOpacity.value = glassVis;
    physicalGlassMat.opacity = 0.11 * glassVis;

    const showGlass = glassVis > 0.01;
    shaderDome.visible = showGlass;
    physicalDome.visible = !fastShading && showGlass;
    hitMesh.visible = t < 0.25;
  };

  return {
    group,
    hitMesh,
    setInteriorFactor,
    setPlaqueText: (text: string) => {
      if (!disposed) {
        plaque.updateText(text);
      }
    },
    dispose: () => {
      disposed = true;
      disposables.forEach((d) => d.dispose());
    },
  };
}
