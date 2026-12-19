import * as THREE from 'three';
import {
  CustomOrnament,
  FoliageStyle,
  LightsStyle,
  OrnamentsStyle,
  PolaroidPhoto,
  PotStyle,
  TreeConfig,
} from '../types';
import { getSharedBoughGeometry, getSpruceSprayTexture } from './FoliageTextures';
import {
  getOuterFoliageRadiusAt,
  getTreeRadiusAt,
  seededRandom,
  TREE_BASE_RADIUS,
  TREE_BOTTOM_Y,
  TREE_HEIGHT,
  TREE_TOP_Y,
} from './treeMath';

const FOLIAGE_PALETTES: Record<FoliageStyle, { deep: string; mid: string; tip: string }> = {
  spruce: { deep: '#122920', mid: '#1d4032', tip: '#2f5d49' },
  alpine: { deep: '#163326', mid: '#25523e', tip: '#3a7257' },
  frosted: { deep: '#1e3833', mid: '#2f534c', tip: '#597c74' },
  cedar: { deep: '#102019', mid: '#1a3227', tip: '#2a4a3b' },
};

function createGlowTexture(colorHex: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const c = size / 2;

  const grad = ctx.createRadialGradient(c, c, 1, c, c, c);
  grad.addColorStop(0, 'rgba(255, 253, 240, 1)');
  grad.addColorStop(0.18, colorHex);
  grad.addColorStop(0.45, 'rgba(245, 186, 84, 0.34)');
  grad.addColorStop(0.75, 'rgba(220, 148, 52, 0.08)');
  grad.addColorStop(1, 'rgba(220, 148, 52, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  // Subtle 4-point optical starburst glint
  ctx.save();
  ctx.translate(c, c);
  ctx.strokeStyle = 'rgba(255, 248, 224, 0.55)';
  ctx.lineWidth = 1.6;
  for (const ang of [0, Math.PI / 2]) {
    ctx.beginPath();
    ctx.moveTo(Math.cos(ang) * -28, Math.sin(ang) * -28);
    ctx.lineTo(Math.cos(ang) * 28, Math.sin(ang) * 28);
    ctx.stroke();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface BuiltTreeResult {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  lightSprites: { sprite: THREE.Sprite; phase: number; baseScale: number; baseOpacity: number }[];
  topperGroup: THREE.Group;
  baublesGroup: THREE.Group;
  garlandGroup: THREE.Group;
}

function createWovenTexture(baseHex: string, threadHex: string): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = threadHex;
  ctx.lineWidth = 2;
  for (let y = 0; y < size; y += 8) {
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let x = 0; x < size; x += 6) {
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildPlanter(pot: PotStyle): THREE.Group {
  const group = new THREE.Group();

  // Sculpted tapered dark-cedar trunk
  const trunkMat = new THREE.MeshStandardMaterial({ color: '#423125', roughness: 0.92, metalness: 0.0 });
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.145, 0.92, 18), trunkMat);
  trunk.position.y = 0.62;
  trunk.castShadow = true;
  group.add(trunk);

  // Turned artisanal planter silhouette via LatheGeometry (subtle organic belly + rolled lip)
  const profile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.32, 0.0),
    new THREE.Vector2(0.35, 0.05),
    new THREE.Vector2(0.41, 0.24),
    new THREE.Vector2(0.44, 0.44),
    new THREE.Vector2(0.46, 0.54),
    new THREE.Vector2(0.44, 0.58),
    new THREE.Vector2(0.39, 0.56),
    new THREE.Vector2(0.37, 0.48),
  ];
  const latheGeo = new THREE.LatheGeometry(profile, 40);

  let potMat: THREE.MeshStandardMaterial;
  if (pot === 'linen') {
    const weaveTex = createWovenTexture('#dfd9cc', '#b8b09e');
    potMat = new THREE.MeshStandardMaterial({
      map: weaveTex,
      bumpMap: weaveTex,
      bumpScale: 0.015,
      roughness: 0.92,
      metalness: 0.0,
    });
  } else if (pot === 'terracotta') {
    const clayTex = createWovenTexture('#b87255', '#96583f');
    potMat = new THREE.MeshStandardMaterial({
      map: clayTex,
      bumpMap: clayTex,
      bumpScale: 0.008,
      roughness: 0.85,
      metalness: 0.02,
    });
  } else {
    potMat = new THREE.MeshStandardMaterial({
      color: '#c29b54',
      roughness: 0.28,
      metalness: 0.86,
    });
  }

  const body = new THREE.Mesh(latheGeo, potMat);
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Subtle brass accent band around the upper waist of the linen/terracotta planter
  const bandMat = new THREE.MeshStandardMaterial({
    color: '#c49d56',
    roughness: 0.28,
    metalness: 0.86,
  });
  const band = new THREE.Mesh(new THREE.TorusGeometry(0.442, 0.012, 8, 28), bandMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 0.45;
  group.add(band);

  // Sculpted organic moss mounds around the trunk inside the planter
  const mossMat = new THREE.MeshStandardMaterial({ color: '#394c38', roughness: 0.96 });
  const mossBase = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.37, 0.07, 24), mossMat);
  mossBase.position.y = 0.52;
  group.add(mossBase);

  const rand = seededRandom(551);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + rand() * 0.3;
    const r = 0.14 + rand() * 0.18;
    const tuft = new THREE.Mesh(new THREE.DodecahedronGeometry(0.06 + rand() * 0.04, 1), mossMat);
    tuft.scale.set(1.2, 0.55, 1.1);
    tuft.position.set(Math.cos(a) * r, 0.545, Math.sin(a) * r);
    group.add(tuft);
  }

  return group;
}

export interface BoughAnchor {
  tip: THREE.Vector3;
  mid: THREE.Vector3;
  tier: number;
  t: number;
  angle: number;
}

function shortestAngleDiff(a: number, b: number): number {
  let d = ((a - b + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return Math.abs(d);
}

/**
 * Builds a lush, gallery-grade procedural botanical spruce using hundreds of instanced
 * feathered needle-spray bough clusters arranged in natural staggered whorls, gently
 * parting boughs directly behind Polaroids so photos nestle closely with zero clipping.
 */
function buildFoliage(
  config: TreeConfig,
  polaroids: PolaroidPhoto[],
  customOrnaments: CustomOrnament[]
): { group: THREE.Group; anchors: BoughAnchor[] } {
  const group = new THREE.Group();
  const anchors: BoughAnchor[] = [];
  const palette = FOLIAGE_PALETTES[config.foliage];
  const rand = seededRandom(20261225);

  // Slim dark inner trunk-core hidden deep inside the boughs so zero plastic cone ever shows
  const coreMat = new THREE.MeshStandardMaterial({
    color: palette.deep,
    roughness: 0.96,
    metalness: 0.0,
  });
  const coreGeo = new THREE.ConeGeometry(TREE_BASE_RADIUS * 0.3, TREE_HEIGHT * 0.88, 12, 4);
  const core = new THREE.Mesh(coreGeo, coreMat);
  core.position.y = TREE_BOTTOM_Y + TREE_HEIGHT * 0.44;
  group.add(core);

  // High-detail botanical spruce needle-spray instanced mesh
  const boughGeo = getSharedBoughGeometry();
  const sprayTex = getSpruceSprayTexture(config.foliage, config.snow);
  const boughMat = new THREE.MeshStandardMaterial({
    map: sprayTex,
    alphaTest: 0.32,
    side: THREE.DoubleSide,
    roughness: 0.84,
    metalness: 0.02,
  });

  interface BoughTransform {
    pos: THREE.Vector3;
    rot: THREE.Euler;
    scale: THREE.Vector3;
    tint: THREE.Color;
    tier: number;
    t: number;
    angle: number;
    isOuter: boolean;
  }
  const transforms: BoughTransform[] = [];
  const tierCount = 26;

  for (let tier = 0; tier < tierCount; tier++) {
    const t = tier / (tierCount - 1);
    const y = TREE_BOTTOM_Y + 0.04 + t * (TREE_HEIGHT - 0.1);
    const tierRadius = getTreeRadiusAt(t);
    const boughsInTier = Math.max(9, Math.round(24 - t * 12));
    const tierAngleOffset = tier * 0.785;

    for (let i = 0; i < boughsInTier; i++) {
      const angle = tierAngleOffset + (i / boughsInTier) * Math.PI * 2 + (rand() - 0.5) * 0.24;
      const radialStart = Math.max(0.02, tierRadius * (0.14 + rand() * 0.2));
      const pos = new THREE.Vector3(
        Math.cos(angle) * radialStart,
        y + (rand() - 0.5) * 0.06,
        Math.sin(angle) * radialStart
      );

      // Gentle shingle-like botanical droop throughout (full, lush, overlapping — zero gaps!)
      const droop = 0.42 - t * 0.32 + (rand() - 0.5) * 0.08;
      const outwardY = Math.atan2(Math.cos(angle), Math.sin(angle));
      const rot = new THREE.Euler(droop, outwardY, (rand() - 0.5) * 0.22, 'YXZ');

      // Gently shorten boughs directly behind a Polaroid or custom 3D ornament so it nestles snugly
      let pocketScale = 1.0;
      for (const p of polaroids) {
        const dt = t - p.heightRatio;
        if (dt >= -0.14 && dt <= 0.04 && shortestAngleDiff(angle, p.angle) < 0.28) {
          pocketScale = Math.min(pocketScale, 0.7);
        }
      }
      for (const o of customOrnaments) {
        const dt = t - o.heightRatio;
        if (dt >= -0.14 && dt <= 0.04 && shortestAngleDiff(angle, o.angle) < 0.28) {
          pocketScale = Math.min(pocketScale, 0.7);
        }
      }

      // Strictly clamp horizontal bough reach inside getOuterFoliageRadiusAt(t)
      const maxOuterR = getOuterFoliageRadiusAt(t) - 0.03;
      const cosDroop = Math.max(0.45, Math.cos(droop));
      const maxLenScale = Math.max(0.28, (maxOuterR - radialStart) / (0.68 * cosDroop));
      const desiredLen = ((tierRadius - radialStart + 0.18) / 0.65) * (0.9 + rand() * 0.16);
      const lenScale = Math.min(maxLenScale, Math.max(0.24, desiredLen)) * pocketScale;
      const widthScale = (1.02 - t * 0.5) * (0.9 + rand() * 0.2);
      const scale = new THREE.Vector3(widthScale, widthScale * 0.9, lenScale);

      const brightness = 0.82 + t * 0.18 + (rand() - 0.5) * 0.16;
      const tint = new THREE.Color().setRGB(brightness, brightness * (0.99 + rand() * 0.04), brightness * 0.96);

      transforms.push({ pos, rot, scale, tint, tier, t, angle, isOuter: true });
    }
  }

  // Lush crown spire sprays around the very top
  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2;
    const pos = new THREE.Vector3(Math.cos(angle) * 0.035, TREE_TOP_Y - 0.26 + (i % 2) * 0.07, Math.sin(angle) * 0.035);
    const outwardY = Math.atan2(Math.cos(angle), Math.sin(angle));
    const rot = new THREE.Euler(-0.78, outwardY, 0, 'YXZ');
    const scale = new THREE.Vector3(0.46, 0.46, 0.56);
    transforms.push({
      pos,
      rot,
      scale,
      tint: new THREE.Color(1.02, 1.04, 1.0),
      tier: tierCount,
      t: 0.96,
      angle,
      isOuter: false,
    });
  }

  const inst = new THREE.InstancedMesh(boughGeo, boughMat, transforms.length);

  const dummy = new THREE.Object3D();
  transforms.forEach((tr, idx) => {
    dummy.position.copy(tr.pos);
    dummy.rotation.copy(tr.rot);
    dummy.scale.copy(tr.scale);
    dummy.updateMatrix();
    inst.setMatrixAt(idx, dummy.matrix);
    inst.setColorAt(idx, tr.tint);

    if (tr.isOuter && tr.t >= 0.08 && tr.t <= 0.88) {
      // Exact world-space outer twig tip & mid-bough points right near the end of this real branch
      const tip = new THREE.Vector3(0, -0.025, 0.61).applyMatrix4(dummy.matrix);
      const mid = new THREE.Vector3(0, 0.015, 0.54).applyMatrix4(dummy.matrix);
      anchors.push({ tip, mid, tier: tr.tier, t: tr.t, angle: tr.angle });
    }
  });
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  group.add(inst);

  return { group, anchors };
}

function buildTopper(topper: TreeConfig['topper']): THREE.Group {
  const group = new THREE.Group();
  group.position.set(0, TREE_TOP_Y + 0.14, 0);
  if (topper === 'none') return group;

  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d4af62',
    roughness: 0.22,
    metalness: 0.92,
    emissive: '#8f6923',
    emissiveIntensity: 0.16,
  });

  // Coiled brass tree-topper mounting spiral gripping the crown
  const coilPts: THREE.Vector3[] = [];
  for (let i = 0; i <= 28; i++) {
    const f = i / 28;
    const a = f * Math.PI * 6;
    const r = 0.045 * (1 - f * 0.62);
    coilPts.push(new THREE.Vector3(Math.cos(a) * r, -0.22 + f * 0.18, Math.sin(a) * r));
  }
  const coil = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(coilPts), 36, 0.005, 6, false),
    brassMat
  );
  group.add(coil);

  if (topper === 'star') {
    // Architectural 3D beveled Nordic 5-point star + delicate brass sunburst rays + soft halo
    const starShape = new THREE.Shape();
    const outerR = 0.24;
    const innerR = 0.088;
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      if (i === 0) starShape.moveTo(x, y);
      else starShape.lineTo(x, y);
    }
    starShape.closePath();

    const extrudeGeo = new THREE.ExtrudeGeometry(starShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.028,
      bevelSize: 0.018,
      bevelSegments: 2,
    });
    extrudeGeo.center();
    const starMesh = new THREE.Mesh(extrudeGeo, brassMat);
    starMesh.position.y = 0.07;
    starMesh.castShadow = true;
    group.add(starMesh);

    // Slender secondary Moravian accent needles between points
    const needleGeo = new THREE.ConeGeometry(0.014, 0.18, 4);
    needleGeo.translate(0, 0.09, 0);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + Math.PI / 2 + Math.PI / 5;
      const ray = new THREE.Mesh(needleGeo, brassMat);
      ray.position.y = 0.07;
      ray.rotation.z = a - Math.PI / 2;
      group.add(ray);
    }

    // Subtle warm golden glow behind the star
    const haloTex = createGlowTexture('rgba(255, 222, 138, 0.72)');
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: haloTex,
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    halo.position.y = 0.07;
    halo.scale.setScalar(0.68);
    group.add(halo);
  } else if (topper === 'finial') {
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.04, 0.2, 16), brassMat);
    stem.position.y = -0.02;
    const bulb = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 14, 12),
      new THREE.MeshStandardMaterial({
        color: '#f5f0e5',
        roughness: 0.14,
        metalness: 0.16,
      })
    );
    bulb.position.y = 0.1;
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.28, 18), brassMat);
    spire.position.y = 0.29;
    group.add(stem, bulb, spire);
  } else if (topper === 'bow') {
    const velvetMat = new THREE.MeshStandardMaterial({
      color: '#9e3326',
      roughness: 0.68,
      metalness: 0.06,
    });
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 14, 14), velvetMat);
    knot.position.y = 0.05;
    const loopGeo = new THREE.TorusGeometry(0.095, 0.034, 12, 24);
    const leftLoop = new THREE.Mesh(loopGeo, velvetMat);
    leftLoop.position.set(-0.09, 0.07, 0);
    leftLoop.scale.set(1.15, 0.75, 0.6);
    leftLoop.rotation.z = 0.22;
    const rightLoop = new THREE.Mesh(loopGeo, velvetMat);
    rightLoop.position.set(0.09, 0.07, 0);
    rightLoop.scale.set(1.15, 0.75, 0.6);
    rightLoop.rotation.z = -0.22;

    const tailGeo = new THREE.BoxGeometry(0.052, 0.28, 0.014);
    const leftTail = new THREE.Mesh(tailGeo, velvetMat);
    leftTail.position.set(-0.06, -0.1, 0.01);
    leftTail.rotation.z = -0.24;
    const rightTail = new THREE.Mesh(tailGeo, velvetMat);
    rightTail.position.set(0.06, -0.1, 0.01);
    rightTail.rotation.z = 0.24;
    group.add(knot, leftLoop, rightLoop, leftTail, rightTail);
  } else if (topper === 'halo') {
    const outer = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.014, 14, 42), brassMat);
    outer.position.y = 0.09;
    const inner = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.01, 12, 36), brassMat);
    inner.position.y = 0.09;
    inner.rotation.y = Math.PI / 3;
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.044, 0), brassMat);
    gem.position.y = 0.09;
    group.add(outer, inner, gem);
  }

  return group;
}

function buildGarland(
  style: TreeConfig['garland'],
  polaroids: PolaroidPhoto[],
  customOrnaments: CustomOrnament[]
): { group: THREE.Group; points: THREE.Vector3[] } {
  const group = new THREE.Group();
  const points: THREE.Vector3[] = [];
  if (style === 'none') return { group, points };

  const turns = 4.6;
  const swagsPerTurn = 5.5;
  const samples = 220;

  for (let i = 0; i <= samples; i++) {
    const frac = i / samples;
    const t = 0.09 + frac * 0.78;
    const angle = frac * Math.PI * 2 * turns;

    // Natural catenary swag between branch anchor points
    const swagWave = Math.abs(Math.sin(frac * Math.PI * turns * swagsPerTurn));
    const droop = -Math.pow(swagWave, 1.35) * 0.078 * (1 - t * 0.42);
    const y = TREE_BOTTOM_Y + t * TREE_HEIGHT + droop;
    const effT = Math.max(0.05, Math.min(0.95, (y - TREE_BOTTOM_Y) / TREE_HEIGHT));

    // Tuck the garland cleanly behind any Polaroid or custom 3D ornament so it never cuts across it
    let tuckIn = 0;
    for (const p of polaroids) {
      const aDiff = shortestAngleDiff(angle, p.angle);
      const tDiff = Math.abs(effT - p.heightRatio);
      if (aDiff < 0.36 && tDiff < 0.15) {
        const w = (1 - aDiff / 0.36) * (1 - tDiff / 0.15);
        tuckIn = Math.max(tuckIn, w * 0.18);
      }
    }
    for (const o of customOrnaments) {
      const aDiff = shortestAngleDiff(angle, o.angle);
      const tDiff = Math.abs(effT - o.heightRatio);
      if (aDiff < 0.34 && tDiff < 0.14) {
        const w = (1 - aDiff / 0.34) * (1 - tDiff / 0.14);
        tuckIn = Math.max(tuckIn, w * 0.18);
      }
    }

    // Weave organically IN and OUT between branches:
    // - At branch anchor points (swagWave ≈ 0), dip deeper inside the pine boughs
    // - Across the middle of each swag (swagWave ≈ 1), rest snugly right on the outer needles
    const scaleWithHeight = 1 - effT * 0.42;
    const branchNestle = (swagWave - 0.62) * 0.105 * scaleWithHeight;
    const organicWobble = Math.sin(angle * 3.7 + frac * 11.3) * 0.018 * scaleWithHeight;
    const r = Math.max(
      0.08,
      getTreeRadiusAt(effT) + 0.03 * scaleWithHeight + branchNestle + organicWobble - tuckIn
    );
    points.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }

  const curve = new THREE.CatmullRomCurve3(points);

  if (style === 'brass-beads') {
    // Whisper-thin brass thread so the beads read as a real strung garland, not a rigid wire
    const wireMat = new THREE.MeshStandardMaterial({
      color: '#9b7838',
      roughness: 0.38,
      metalness: 0.85,
    });
    const wireMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 220, 0.0022, 5, false), wireMat);
    group.add(wireMesh);

    // Dense, tightly-strung artisan pearl & brass bead strand
    const beadCount = 560;
    const beadPts = curve.getSpacedPoints(beadCount);
    const beadGeo = new THREE.SphereGeometry(0.0155, 10, 10);
    const beadMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.22,
      metalness: 0.9,
    });
    const inst = new THREE.InstancedMesh(beadGeo, beadMat, beadPts.length);
    const dummy = new THREE.Object3D();
    const goldBright = new THREE.Color('#e3c378');
    const goldWarm = new THREE.Color('#c8a052');
    const pearlChampagne = new THREE.Color('#efe4cb');

    beadPts.forEach((p, i) => {
      dummy.position.copy(p);
      // Classic boutique rhythm: statement pearl, small spacer, medium bead, small spacer
      const mod = i % 4;
      const s = mod === 0 ? 1.28 : mod === 2 ? 0.92 : 0.62;
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      inst.setMatrixAt(i, dummy.matrix);
      inst.setColorAt(i, mod === 0 ? pearlChampagne : mod === 2 ? goldBright : goldWarm);
    });
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    group.add(inst);
  } else if (style === 'ribbon') {
    // Real flat, softly-flowing satin/velvet ribbon strip weaving through the boughs
    const segs = 280;
    const ribbonPts = curve.getSpacedPoints(segs);
    const positions = new Float32Array((segs + 1) * 2 * 3);
    const uvs = new Float32Array((segs + 1) * 2 * 2);
    const indices: number[] = [];

    const tangent = new THREE.Vector3();
    const outward = new THREE.Vector3();
    const binormal = new THREE.Vector3();

    for (let i = 0; i <= segs; i++) {
      const p = ribbonPts[i];
      const frac = i / segs;
      const pPrev = ribbonPts[Math.max(0, i - 1)];
      const pNext = ribbonPts[Math.min(segs, i + 1)];
      tangent.subVectors(pNext, pPrev).normalize();

      // Outward radial normal with gentle organic ribbon twist
      outward.set(p.x, 0.25, p.z).normalize();
      binormal.crossVectors(tangent, outward).normalize();
      const twist = Math.sin(frac * Math.PI * 18) * 0.24;
      binormal.applyAxisAngle(tangent, twist);

      const halfW = 0.036 * (1 - frac * 0.26);
      const v0 = i * 6;
      positions[v0] = p.x - binormal.x * halfW;
      positions[v0 + 1] = p.y - binormal.y * halfW;
      positions[v0 + 2] = p.z - binormal.z * halfW;
      positions[v0 + 3] = p.x + binormal.x * halfW;
      positions[v0 + 4] = p.y + binormal.y * halfW;
      positions[v0 + 5] = p.z + binormal.z * halfW;

      const u0 = i * 4;
      uvs[u0] = frac * 24;
      uvs[u0 + 1] = 0;
      uvs[u0 + 2] = frac * 24;
      uvs[u0 + 3] = 1;

      if (i < segs) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const ribbonGeo = new THREE.BufferGeometry();
    ribbonGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    ribbonGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    ribbonGeo.setIndex(indices);
    ribbonGeo.computeVertexNormals();

    const ribbonMat = new THREE.MeshStandardMaterial({
      color: '#9e2e24',
      roughness: 0.42,
      metalness: 0.14,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    mesh.castShadow = true;
    group.add(mesh);
  }

  return { group, points };
}

function createFlutedBumpTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  for (let x = 0; x < 256; x++) {
    const v = Math.round(128 + Math.sin((x / 256) * Math.PI * 2 * 14) * 110);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, 0, 1, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function createTeardropGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, -0.125),
    new THREE.Vector2(0.018, -0.095),
    new THREE.Vector2(0.056, -0.042),
    new THREE.Vector2(0.068, 0.005),
    new THREE.Vector2(0.052, 0.052),
    new THREE.Vector2(0.022, 0.088),
    new THREE.Vector2(0.0, 0.095),
  ];
  return new THREE.LatheGeometry(pts, 14);
}

function buildOrnaments(
  style: OrnamentsStyle,
  anchors: BoughAnchor[],
  garlandPoints: THREE.Vector3[],
  polaroids: PolaroidPhoto[],
  customOrnaments: CustomOrnament[]
): THREE.Group {
  const group = new THREE.Group();
  if (style === 'none') return group;

  const rand = seededRandom(9931);
  const sphereGeo = new THREE.SphereGeometry(0.076, 14, 12);
  const onionGeo = new THREE.SphereGeometry(0.076, 14, 12);
  onionGeo.scale(1.08, 0.88, 1.08);
  const dropGeo = createTeardropGeometry();
  const capGeo = new THREE.CylinderGeometry(0.016, 0.022, 0.024, 8);
  const hookGeo = new THREE.TorusGeometry(0.013, 0.003, 6, 10);
  const flutedBump = createFlutedBumpTexture();

  const brassMat = new THREE.MeshStandardMaterial({
    color: '#cca55b',
    roughness: 0.22,
    metalness: 0.9,
  });
  const flutedBrassMat = new THREE.MeshStandardMaterial({
    color: '#d4b06a',
    bumpMap: flutedBump,
    bumpScale: 0.018,
    roughness: 0.26,
    metalness: 0.86,
  });
  const champagneMat = new THREE.MeshStandardMaterial({
    color: '#e8d5b0',
    roughness: 0.18,
    metalness: 0.72,
  });
  const ceramicMat = new THREE.MeshStandardMaterial({
    color: '#f6f3eb',
    roughness: 0.24,
    metalness: 0.08,
  });
  const flutedCeramicMat = new THREE.MeshStandardMaterial({
    color: '#efeae0',
    bumpMap: flutedBump,
    bumpScale: 0.014,
    roughness: 0.34,
    metalness: 0.06,
  });
  const crimsonMat = new THREE.MeshStandardMaterial({
    color: '#9e3326',
    roughness: 0.14,
    metalness: 0.22,
  });

  const paletteByStyle: Record<Exclude<OrnamentsStyle, 'none'>, THREE.Material[]> = {
    atelier: [ceramicMat, flutedBrassMat, champagneMat, flutedCeramicMat, crimsonMat, brassMat],
    brass: [brassMat, flutedBrassMat, champagneMat],
    crimson: [crimsonMat, flutedBrassMat, crimsonMat, champagneMat],
    ceramic: [ceramicMat, flutedCeramicMat, champagneMat],
  };

  // Precompute 3D centers of Polaroids and custom 3D ornaments so baubles stay clear of them
  const polaroidZones = [
    ...polaroids.map((p) => {
      const t = Math.max(0.16, Math.min(0.82, p.heightRatio));
      const r = getOuterFoliageRadiusAt(t) + 0.06;
      const y = TREE_BOTTOM_Y + t * TREE_HEIGHT;
      return {
        center: new THREE.Vector3(Math.cos(p.angle) * r, y, Math.sin(p.angle) * r),
        radius: 0.36 * p.scale,
      };
    }),
    ...customOrnaments.map((o) => {
      const t = Math.max(0.14, Math.min(0.84, o.heightRatio));
      const r = getOuterFoliageRadiusAt(t) + 0.02;
      const y = TREE_BOTTOM_Y + t * TREE_HEIGHT;
      return {
        center: new THREE.Vector3(Math.cos(o.angle) * r, y, Math.sin(o.angle) * r),
        radius: 0.32 * o.scale,
      };
    }),
  ];

  const mats = paletteByStyle[style];
  const placedCenters: THREE.Vector3[] = [];
  const cordMat = new THREE.MeshStandardMaterial({
    color: '#b8944f',
    roughness: 0.35,
    metalness: 0.82,
  });

  // Deterministic well-distributed shuffle across real outer bough anchors
  const step = Math.max(1, Math.floor(anchors.length / 64));
  let placedIdx = 0;

  for (let aIdx = 0; aIdx < anchors.length && placedCenters.length < 42; aIdx += step) {
    const anchor = anchors[(aIdx * 7 + 3) % anchors.length];
    if (anchor.t < 0.11 || anchor.t > 0.85) continue;

    const scale = 0.8 + (1 - anchor.t) * 0.28 + (rand() - 0.5) * 0.06;
    const shapePick = placedIdx % 5;
    const geo = shapePick === 0 ? dropGeo : shapePick === 2 ? onionGeo : sphereGeo;
    const capY = shapePick === 0 ? 0.095 : shapePick === 2 ? 0.068 : 0.076;
    const ornRadius = 0.08 * scale;

    // Hang the ornament DIRECTLY UNDERNEATH this real spruce branch tip via a visible gold cord
    const cordLength = 0.055;
    const ballCenter = new THREE.Vector3(
      anchor.tip.x,
      anchor.tip.y - cordLength - (capY + 0.018) * scale,
      anchor.tip.z
    );

    // Collision check 1: never collide with another ornament
    if (placedCenters.some((c) => c.distanceTo(ballCenter) < 0.26)) continue;

    // Collision check 2: never collide with any 3D Polaroid frame
    if (polaroidZones.some((z) => z.center.distanceTo(ballCenter) < z.radius + ornRadius)) continue;

    // Collision check 3: never let the brass garland wire slice through an ornament
    let hitsGarland = false;
    for (let g = 0; g < garlandPoints.length; g += 2) {
      if (garlandPoints[g].distanceTo(ballCenter) < ornRadius + 0.03) {
        hitsGarland = true;
        break;
      }
    }
    if (hitsGarland) continue;

    placedCenters.push(ballCenter);

    // Top-hinged pivot right at the spruce branch tip so the cord + bauble swing & bounce realistically
    const pivot = new THREE.Group();
    pivot.position.copy(anchor.tip);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.y = Math.atan2(anchor.tip.x, anchor.tip.z);

    const swingGroup = new THREE.Group();
    pivot.add(swingGroup);

    // Visible delicate gold hanging string connecting the brass loop directly up into the branch tip
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.0028, 0.0028, cordLength + 0.025, 6), cordMat);
    cord.position.set(0, -cordLength * 0.5 + 0.008, 0);
    swingGroup.add(cord);

    const ornament = new THREE.Group();
    const ball = new THREE.Mesh(geo, mats[placedIdx % mats.length]);
    const cap = new THREE.Mesh(capGeo, brassMat);
    cap.position.y = capY;
    const hook = new THREE.Mesh(hookGeo, brassMat);
    hook.position.y = capY + 0.02;

    ornament.add(ball, cap, hook);
    ornament.position.set(0, -cordLength - (capY + 0.018) * scale, 0);
    ornament.scale.setScalar(scale);
    swingGroup.add(ornament);

    pivot.userData.baubleId = `bauble-${placedIdx}`;
    pivot.userData.swingTarget = swingGroup;
    pivot.userData.basePosY = anchor.tip.y;
    pivot.userData.baseRotX = 0;
    pivot.userData.baseRotY = 0;
    pivot.userData.baseRotZ = 0;
    pivot.userData.baseScale = scale;
    pivot.userData.phase = Math.abs(anchor.tip.x * 4.1 + anchor.tip.z * 3.7 + anchor.t * 9.3) % (Math.PI * 2);

    group.add(pivot);

    placedIdx += 1;
  }

  return group;
}

function buildLights(style: LightsStyle, anchors: BoughAnchor[]): {
  group: THREE.Group;
  sprites: { sprite: THREE.Sprite; phase: number; baseScale: number; baseOpacity: number }[];
} {
  const group = new THREE.Group();
  const sprites: { sprite: THREE.Sprite; phase: number; baseScale: number; baseOpacity: number }[] = [];
  if (style === 'off') return { group, sprites };

  const multicolorPalette = [
    { bulb: '#ff3b30', glow: 'rgba(255, 62, 52, 0.94)' }, // festive red
    { bulb: '#2ecc52', glow: 'rgba(46, 208, 86, 0.94)' }, // emerald green
    { bulb: '#ffd43b', glow: 'rgba(255, 214, 58, 0.95)' }, // warm yellow
    { bulb: '#3898ff', glow: 'rgba(56, 152, 255, 0.94)' }, // sapphire blue
    { bulb: '#ff8c2a', glow: 'rgba(255, 144, 44, 0.94)' }, // warm amber
  ];

  const glowHex =
    style === 'candle'
      ? 'rgba(255, 178, 72, 0.92)'
      : style === 'twinkle'
        ? 'rgba(255, 236, 176, 0.94)'
        : 'rgba(255, 210, 118, 0.92)';
  const bulbHex = style === 'candle' ? '#ffb752' : '#ffebb5';

  const bulbGeo = new THREE.SphereGeometry(style === 'multicolor' ? 0.016 : 0.014, 8, 8);
  const singleGlowTex = style === 'multicolor' ? null : createGlowTexture(glowHex);
  const bulbMat = new THREE.MeshBasicMaterial({ color: style === 'multicolor' ? '#ffffff' : bulbHex });
  const multiGlowTexes =
    style === 'multicolor'
      ? multicolorPalette.map((c) => createGlowTexture(c.glow))
      : [];

  // Place every micro-LED bulb directly ON real spruce bough twigs so zero lights float in empty air
  const targetCount = Math.min(96, anchors.length);
  const stride = Math.max(1, Math.floor(anchors.length / targetCount));
  const bulbInstanced = new THREE.InstancedMesh(bulbGeo, bulbMat, targetCount);
  const tmpMat = new THREE.Matrix4();
  const tmpColor = new THREE.Color();

  for (let i = 0; i < targetCount; i++) {
    const anchor = anchors[(i * stride * 5 + 1) % anchors.length];
    const pos = anchor.mid.clone().lerp(anchor.tip, (i % 3) * 0.32);

    const colorIdx = i % multicolorPalette.length;
    const glowTex = style === 'multicolor' ? multiGlowTexes[colorIdx] : singleGlowTex!;

    tmpMat.makeTranslation(pos.x, pos.y, pos.z);
    bulbInstanced.setMatrixAt(i, tmpMat);
    if (style === 'multicolor') {
      tmpColor.set(multicolorPalette[colorIdx].bulb);
      bulbInstanced.setColorAt(i, tmpColor);
    }

    const baseOpacity = style === 'candle' ? 0.82 : style === 'multicolor' ? 0.92 : 0.88;
    const spriteMat = new THREE.SpriteMaterial({
      map: glowTex,
      transparent: true,
      opacity: baseOpacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.copy(pos);
    const baseScale =
      (style === 'twinkle' ? 0.2 : style === 'multicolor' ? 0.19 : 0.17) *
      (0.85 + (i % 4) * 0.08);
    sprite.scale.setScalar(baseScale);
    group.add(sprite);

    sprites.push({
      sprite,
      phase: (i * 0.93) % (Math.PI * 2),
      baseScale,
      baseOpacity,
    });
  }
  bulbInstanced.instanceMatrix.needsUpdate = true;
  if (bulbInstanced.instanceColor) bulbInstanced.instanceColor.needsUpdate = true;
  group.add(bulbInstanced);

  // Subtle warm internal canopy glow lights so brass ornaments & inner needles glow warmly
  const warmColor = style === 'candle' ? '#ffb454' : '#ffd285';
  const innerLightLow = new THREE.PointLight(warmColor, 1.35, 3.6, 1.6);
  innerLightLow.position.set(0.15, TREE_BOTTOM_Y + TREE_HEIGHT * 0.32, 0.35);
  const innerLightHigh = new THREE.PointLight(warmColor, 1.05, 3.0, 1.6);
  innerLightHigh.position.set(-0.1, TREE_BOTTOM_Y + TREE_HEIGHT * 0.68, 0.25);
  group.add(innerLightLow, innerLightHigh);

  return { group, sprites };
}

export function buildTreeScene(
  config: TreeConfig,
  polaroids: PolaroidPhoto[] = [],
  customOrnaments: CustomOrnament[] = []
): BuiltTreeResult {
  const group = new THREE.Group();

  group.add(buildPlanter(config.pot));

  const foliage = buildFoliage(config, polaroids, customOrnaments);
  group.add(foliage.group);

  const garland = buildGarland(config.garland, polaroids, customOrnaments);
  group.add(garland.group);

  const baublesGroup = buildOrnaments(config.ornaments, foliage.anchors, garland.points, polaroids, customOrnaments);
  group.add(baublesGroup);

  const lights = buildLights(config.lights, foliage.anchors);
  group.add(lights.group);

  const topperGroup = buildTopper(config.topper);
  topperGroup.userData.basePosY = topperGroup.position.y;
  group.add(topperGroup);

  // Invisible smooth cone proxy matching outer foliage envelope for crisp drag-and-drop raycasting
  const hitGeo = new THREE.ConeGeometry(TREE_BASE_RADIUS * 1.12, TREE_HEIGHT * 1.02, 24);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  const hitMesh = new THREE.Mesh(hitGeo, hitMat);
  hitMesh.position.y = TREE_BOTTOM_Y + TREE_HEIGHT * 0.5;
  group.add(hitMesh);

  return {
    group,
    hitMesh,
    lightSprites: lights.sprites,
    topperGroup,
    baublesGroup,
    garlandGroup: garland.group,
  };
}
