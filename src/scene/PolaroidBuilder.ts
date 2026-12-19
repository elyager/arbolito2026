import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {
  DEFAULT_POLAROID_SCALE,
  FoliageStyle,
  POLAROID_CAPTION_MAX_LENGTH,
  PolaroidFrameStyle,
  PolaroidPhoto,
  SnowStyle,
} from '../types';
import { getSharedBoughGeometry, getSpruceSprayTexture } from './FoliageTextures';
import { getOuterFoliageRadiusAt, splitIntoTwoBalancedLines, TREE_BOTTOM_Y, TREE_HEIGHT } from './treeMath';

const FRAME_COLORS: Record<
  PolaroidFrameStyle,
  { hex: string; roughness: number; metalness: number; textColor: string }
> = {
  classic: { hex: '#fcfbf8', roughness: 0.78, metalness: 0.0, textColor: '#252e29' },
  cream: { hex: '#f2ebdd', roughness: 0.84, metalness: 0.0, textColor: '#3a342c' },
  linen: { hex: '#e4dfd3', roughness: 0.9, metalness: 0.0, textColor: '#252d28' },
  brass: { hex: '#cca862', roughness: 0.28, metalness: 0.82, textColor: '#1a1915' },
};

const HANDWRITING_FONT_STACK = '"Patrick Hand", "Marker Felt", "Chalkboard SE", sans-serif';
const POLAROID_CARD_HEIGHT = 0.44;

function createCaptionTexture(caption: string, bgHex: string, textColor: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 160;
  const ctx = canvas.getContext('2d')!;
  const text = caption.trim().slice(0, POLAROID_CAPTION_MAX_LENGTH);

  const draw = () => {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (!text) return;

    const maxWidth = canvas.width - 56;
    ctx.fillStyle = textColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.font = `400 72px ${HANDWRITING_FONT_STACK}`;
    if (ctx.measureText(text).width <= maxWidth) {
      ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 2);
      return;
    }

    const [line1, line2] = splitIntoTwoBalancedLines(text);
    let fontSize = 58;
    while (fontSize > 34) {
      ctx.font = `400 ${fontSize}px ${HANDWRITING_FONT_STACK}`;
      if (ctx.measureText(line1).width <= maxWidth && ctx.measureText(line2).width <= maxWidth) break;
      fontSize -= 2;
    }
    const lineGap = fontSize * 1.06;
    ctx.fillText(line1, canvas.width / 2, canvas.height / 2 + 2 - lineGap / 2);
    ctx.fillText(line2, canvas.width / 2, canvas.height / 2 + 2 + lineGap / 2);
  };

  draw();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;

  if (typeof document !== 'undefined' && 'fonts' in document) {
    const fontCheck = '400 58px "Patrick Hand"';
    if (!document.fonts.check(fontCheck)) {
      document.fonts.load(fontCheck).then(() => {
        draw();
        tex.needsUpdate = true;
      }).catch(() => {});
    }
  }
  return tex;
}

export function applyPolaroidTransformToPivot(
  pivot: THREE.Group,
  heightRatio: number,
  angle: number,
  spin: number,
  scale: number
): void {
  const t = Math.max(0.14, Math.min(0.84, heightRatio));
  const effScale = Number.isFinite(scale) && scale > 0 ? scale : DEFAULT_POLAROID_SCALE;
  const topY = TREE_BOTTOM_Y + t * TREE_HEIGHT + POLAROID_CARD_HEIGHT * effScale * 0.44;
  const topT = Math.min(0.92, (topY - TREE_BOTTOM_Y) / TREE_HEIGHT);
  const hangR = getOuterFoliageRadiusAt(topT) - 0.032;
  const posX = Math.cos(angle) * hangR;
  const posZ = Math.sin(angle) * hangR;

  pivot.position.set(posX, topY, posZ);
  pivot.rotation.order = 'YXZ';
  pivot.rotation.set(0, Math.atan2(posX, posZ), 0);
  pivot.scale.setScalar(effScale);

  const modelHolder = pivot.userData.modelHolder as THREE.Group | undefined;
  if (modelHolder) modelHolder.rotation.y = spin;

  Object.assign(pivot.userData, { basePosY: topY, baseScale: effScale, heightRatio: t, angle, spin });
}

export function buildPolaroidMesh(
  photo: PolaroidPhoto,
  textureLoader: THREE.TextureLoader,
  isSelected: boolean,
  foliage: FoliageStyle = 'spruce',
  snow: SnowStyle = 'dusting'
): THREE.Group {
  const tag = { kind: 'polaroid', polaroidId: photo.id };
  const pivot = new THREE.Group();
  pivot.userData = { ...tag };

  const style = FRAME_COLORS[photo.frameStyle] ?? FRAME_COLORS.classic;
  const width = 0.36;
  const height = POLAROID_CARD_HEIGHT;
  const depth = 0.012;
  const hookJunctionY = 0.03;

  const swingGroup = new THREE.Group();
  swingGroup.position.set(0, hookJunctionY, 0);
  pivot.add(swingGroup);

  const cardGroup = new THREE.Group();
  cardGroup.position.set(0, -height * 0.48 - hookJunctionY, 0);
  swingGroup.add(cardGroup);

  const frameMesh = new THREE.Mesh(
    new RoundedBoxGeometry(width, height, depth, 3, 0.0035),
    new THREE.MeshStandardMaterial({ color: style.hex, roughness: style.roughness, metalness: style.metalness })
  );
  frameMesh.userData = { ...tag };
  cardGroup.add(frameMesh);

  const backMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.036, height - 0.036),
    new THREE.MeshStandardMaterial({ color: '#2c2f2d', roughness: 0.92, metalness: 0.0 })
  );
  backMesh.rotation.y = Math.PI;
  backMesh.position.set(0, 0, -depth / 2 - 0.0012);
  backMesh.userData = { ...tag };
  cardGroup.add(backMesh);

  if (isSelected) {
    const rimMesh = new THREE.Mesh(
      new RoundedBoxGeometry(width + 0.022, height + 0.022, depth * 0.74, 3, 0.008),
      new THREE.MeshStandardMaterial({
        color: '#c49d56',
        emissive: '#b69150',
        emissiveIntensity: 0.4,
        roughness: 0.28,
        metalness: 0.82,
      })
    );
    rimMesh.position.z = -0.002;
    cardGroup.add(rimMesh);
  }

  const photoSize = width - 0.052;
  const photoTex = textureLoader.load(photo.dataUrl);
  photoTex.colorSpace = THREE.SRGBColorSpace;
  photoTex.anisotropy = 4;

  const photoMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(photoSize, photoSize),
    new THREE.MeshPhysicalMaterial({
      map: photoTex,
      roughness: 0.2,
      metalness: 0.0,
      clearcoat: 0.65,
      clearcoatRoughness: 0.14,
    })
  );
  photoMesh.position.set(0, 0.044, depth / 2 + 0.002);
  photoMesh.userData = { ...tag };
  cardGroup.add(photoMesh);

  const borderMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(photoSize + 0.01, photoSize + 0.01),
    new THREE.MeshBasicMaterial({ color: '#161b18', transparent: true, opacity: 0.16 })
  );
  borderMesh.position.set(0, 0.044, depth / 2 + 0.001);
  cardGroup.add(borderMesh);

  const chinMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width - 0.028, 0.084),
    new THREE.MeshStandardMaterial({
      map: createCaptionTexture(photo.caption, style.hex, style.textColor),
      roughness: style.roughness,
      metalness: style.metalness * 0.4,
    })
  );
  chinMesh.position.set(0, -height / 2 + 0.052, depth / 2 + 0.0018);
  chinMesh.userData = { ...tag };
  cardGroup.add(chinMesh);

  const brassMat = new THREE.MeshStandardMaterial({ color: '#cca55c', roughness: 0.24, metalness: 0.88 });
  const clipGeo = new RoundedBoxGeometry(0.028, 0.048, 0.007, 2, 0.002);
  const clipFront = new THREE.Mesh(clipGeo, brassMat);
  clipFront.position.set(0, height / 2 + 0.004, depth / 2 + 0.003);
  const clipBack = new THREE.Mesh(clipGeo, brassMat);
  clipBack.position.set(0, height / 2 + 0.004, -depth / 2 - 0.003);
  const springCoil = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 0.032, 10), brassMat);
  springCoil.rotation.z = Math.PI / 2;
  springCoil.position.set(0, height / 2 + 0.008, 0);
  cardGroup.add(clipFront, clipBack, springCoil);

  const hookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, hookJunctionY, 0),
    new THREE.Vector3(0, hookJunctionY + 0.032, 0.006),
    new THREE.Vector3(0, hookJunctionY + 0.05, -0.012),
    new THREE.Vector3(0, hookJunctionY + 0.036, -0.036),
    new THREE.Vector3(0, hookJunctionY + 0.014, -0.038),
  ]);
  const brassHook = new THREE.Mesh(new THREE.TubeGeometry(hookCurve, 18, 0.0036, 6, false), brassMat);
  brassHook.userData = { ...tag };
  pivot.add(brassHook);

  const anchorBough = new THREE.Mesh(
    getSharedBoughGeometry(),
    new THREE.MeshStandardMaterial({
      map: getSpruceSprayTexture(foliage, snow),
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.02,
    })
  );
  anchorBough.position.set(0, 0.06, -0.44);
  anchorBough.rotation.set(0.14, 0, 0);
  anchorBough.scale.set(0.58, 0.58, 0.72);
  pivot.add(anchorBough);

  const naturalHangPitch = -0.24;
  swingGroup.rotation.set(naturalHangPitch, 0, photo.tilt * 0.45);
  Object.assign(pivot.userData, {
    swingTarget: swingGroup,
    cardCenterTarget: cardGroup,
    modelHolder: cardGroup,
    baseRotX: naturalHangPitch,
    baseRotY: 0,
    baseRotZ: photo.tilt * 0.45,
    phase: (photo.angle * 3.1 + photo.heightRatio * 7.7) % (Math.PI * 2),
  });

  applyPolaroidTransformToPivot(pivot, photo.heightRatio, photo.angle, photo.spin ?? 0, photo.scale ?? DEFAULT_POLAROID_SCALE);
  return pivot;
}
