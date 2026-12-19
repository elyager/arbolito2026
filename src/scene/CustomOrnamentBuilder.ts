import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clone as cloneSkeleton } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { CustomOrnament, FoliageStyle, SnowStyle } from '../types';
import { getSharedBoughGeometry, getSpruceSprayTexture } from './FoliageTextures';
import { getOuterFoliageRadiusAt, lazy, TREE_BOTTOM_Y, TREE_HEIGHT } from './treeMath';

const getSharedBoughGeo = getSharedBoughGeometry;
const boughMatCache = new Map<string, THREE.MeshStandardMaterial>();

const getSharedBrassMat = lazy(() => new THREE.MeshStandardMaterial({ color: '#cca55c', roughness: 0.24, metalness: 0.88 }));
const getSharedCordMat = lazy(() => new THREE.MeshStandardMaterial({ color: '#d4b26a', roughness: 0.45, metalness: 0.55 }));
const getSharedPlaceholderMat = lazy(() => new THREE.MeshStandardMaterial({ color: '#d4b472', roughness: 0.35, metalness: 0.6, transparent: true, opacity: 0.72 }));
const getSharedHitProxyMat = lazy(() => new THREE.MeshBasicMaterial({ visible: false }));

function createOutlineMaterial(side: THREE.Side): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color('#f0cf82') } },
    vertexShader: /* glsl */ `
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vec3 n = normalMatrix * normal;
        float nLen = length(n);
        vec3 viewNormal = nLen > 1e-5 ? (n / nLen) : vec3(0.0, 0.0, 1.0);
        float dist = max(-mvPosition.z, 0.5);
        float width = clamp(dist * 0.0028, 0.0045, 0.024);
        mvPosition.xyz += viewNormal * width;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      void main() { gl_FragColor = vec4(uColor, 1.0); }
    `,
    side,
    depthTest: true,
    depthWrite: false,
    toneMapped: false,
  });
}

const getOutlineBackMat = lazy(() => createOutlineMaterial(THREE.BackSide));
const getOutlineFrontMat = lazy(() => createOutlineMaterial(THREE.FrontSide));
const getSharedOutlineMat = (flipped = false) => (flipped ? getOutlineFrontMat() : getOutlineBackMat());

function getSharedBoughMat(foliage: FoliageStyle, snow: SnowStyle): THREE.MeshStandardMaterial {
  const key = `${foliage}_${snow}`;
  let mat = boughMatCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      map: getSpruceSprayTexture(foliage, snow),
      alphaTest: 0.32,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.02,
    });
    boughMatCache.set(key, mat);
  }
  return mat;
}

const getSharedHookGeo = lazy(() => {
  const hookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.0, 0),
    new THREE.Vector3(0, 0.036, 0.005),
    new THREE.Vector3(0, 0.056, -0.014),
    new THREE.Vector3(0, 0.042, -0.038),
    new THREE.Vector3(0, 0.022, -0.04),
  ]);
  return new THREE.TubeGeometry(hookCurve, 12, 0.0036, 6, false);
});

const getSharedSwingBrassGeo = lazy(() => {
  const topLoop = new THREE.TorusGeometry(0.0058, 0.0022, 6, 12);
  topLoop.translate(0, -0.004, 0);
  const eyeletRing = new THREE.TorusGeometry(0.0062, 0.002, 6, 12);
  eyeletRing.translate(0, CORD_BOTTOM_Y + 0.0045, 0);
  const eyeletPin = new THREE.CylinderGeometry(0.0032, 0.0042, 0.014, 8);
  eyeletPin.translate(0, CORD_BOTTOM_Y - 0.005, 0);
  const merged = mergeGeometries([topLoop, eyeletRing, eyeletPin], false);
  topLoop.dispose();
  eyeletRing.dispose();
  eyeletPin.dispose();
  return merged ?? new THREE.BufferGeometry();
});

const getSharedCordGeo = lazy(() => {
  const cordLength = Math.abs(CORD_BOTTOM_Y) - 0.004;
  const g = new THREE.CylinderGeometry(0.0017, 0.0017, cordLength, 6);
  g.translate(0, -0.004 - cordLength / 2, 0);
  return g;
});

const getSharedPlaceholderGeo = lazy(() => {
  const g = new THREE.SphereGeometry(0.095, 14, 12);
  g.translate(0, CORD_BOTTOM_Y - 0.092, 0);
  return g;
});

const getSharedHitProxyGeo = lazy(() => {
  const g = new THREE.SphereGeometry(0.17, 8, 6);
  g.translate(0, CORD_BOTTOM_Y - 0.16, 0);
  return g;
});

const gltfLoader = new GLTFLoader();
gltfLoader.setCrossOrigin('anonymous');

interface ExtractedSubmesh {
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
  localMatrix: THREE.Matrix4;
}

interface NormalizedTemplate {
  root: THREE.Group;
  submeshes: ExtractedSubmesh[];
  canInstance: boolean;
  hasSkinnedMesh: boolean;
}

const modelTemplateCache = new Map<string, Promise<NormalizedTemplate>>();

const TARGET_ORNAMENT_SIZE = 0.34;
const CORD_BOTTOM_Y = -0.042;
const EYELET_EMBED_DEPTH = 0.004;

/**
 * Finds the true top surface anchor of an arbitrary 3D mesh in world space.
 * Averages X/Z of vertices in the top 6% band (centering naturally between ears/horns),
 * then snaps Y to the highest surface vertex directly under that (X, Z) so the eyelet
 * seats directly into the model rather than floating in a gap.
 */
function findTopSurfaceAnchor(scene: THREE.Object3D, box: THREE.Box3, size: THREE.Vector3): THREE.Vector3 {
  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const topBandY = box.max.y - size.y * 0.06;
  const v = new THREE.Vector3();

  let sumX = 0;
  let sumZ = 0;
  let topCount = 0;

  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const posAttr = mesh.geometry?.getAttribute('position');
    if (!posAttr) return;
    const isSkinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh === true;
    const step = Math.max(1, Math.floor(posAttr.count / 12000));
    for (let i = 0; i < posAttr.count; i += step) {
      v.fromBufferAttribute(posAttr, i);
      if (isSkinned) (mesh as THREE.SkinnedMesh).applyBoneTransform(i, v);
      v.applyMatrix4(mesh.matrixWorld);
      if (v.y >= topBandY) {
        sumX += v.x;
        sumZ += v.z;
        topCount++;
      }
    }
  });

  if (topCount === 0) {
    const fallback = new THREE.Vector3();
    box.getCenter(fallback);
    fallback.y = box.max.y;
    return fallback;
  }

  const avgX = sumX / topCount;
  const avgZ = sumZ / topCount;
  const searchRadiusSq = Math.pow(maxDim * 0.06, 2);

  let bestSurfaceY = -Infinity;
  let nearestTopDistSq = Infinity;
  const nearestTop = new THREE.Vector3(avgX, box.max.y, avgZ);

  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const posAttr = mesh.geometry?.getAttribute('position');
    if (!posAttr) return;
    const isSkinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh === true;
    const step = Math.max(1, Math.floor(posAttr.count / 12000));
    for (let i = 0; i < posAttr.count; i += step) {
      v.fromBufferAttribute(posAttr, i);
      if (isSkinned) (mesh as THREE.SkinnedMesh).applyBoneTransform(i, v);
      v.applyMatrix4(mesh.matrixWorld);
      const dx = v.x - avgX;
      const dz = v.z - avgZ;
      const dSq = dx * dx + dz * dz;
      if (dSq <= searchRadiusSq && v.y > bestSurfaceY) {
        bestSurfaceY = v.y;
      }
      if (v.y >= topBandY && dSq < nearestTopDistSq) {
        nearestTopDistSq = dSq;
        nearestTop.copy(v);
      }
    }
  });

  if (bestSurfaceY > -Infinity) {
    return new THREE.Vector3(avgX, bestSurfaceY, avgZ);
  }
  return nearestTop;
}

const FLOOR_NAME_PATTERN =
  /(^|[_\-\s.])(floor|ground|shadow|shadowcatcher|shadow_catcher|backdrop|stage|grid|plane|matte)($|[_\-\s.\d])/i;

function isTransparentMaterial(material: THREE.Material | THREE.Material[]): boolean {
  const mats = Array.isArray(material) ? material : [material];
  return mats.some((m) => m && (m.transparent || m.opacity < 0.99));
}

/**
 * Removes baked-in floor, ground, or shadow-catcher planes from multi-mesh GLBs
 * (common in Sketchfab exports) before bounding-box normalization so ornaments hang cleanly.
 */
function stripFloorMeshes(scene: THREE.Object3D): void {
  const entries: { mesh: THREE.Mesh; box: THREE.Box3; size: THREE.Vector3 }[] = [];
  const sceneBox = new THREE.Box3();

  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mBox = new THREE.Box3().setFromObject(mesh);
    if (mBox.isEmpty()) return;
    const mSize = new THREE.Vector3();
    mBox.getSize(mSize);
    entries.push({ mesh, box: mBox, size: mSize });
    sceneBox.union(mBox);
  });

  if (entries.length < 2 || sceneBox.isEmpty()) return;

  const sceneSize = new THREE.Vector3();
  sceneBox.getSize(sceneSize);
  if (sceneSize.y <= 1e-5) return;

  const toRemove: THREE.Mesh[] = [];

  for (let i = 0; i < entries.length; i++) {
    const { mesh, box, size } = entries[i];
    const horizMax = Math.max(size.x, size.z);
    const horizMin = Math.min(size.x, size.z);
    if (horizMax <= 1e-5) continue;

    const flatness = size.y / horizMax;
    const bottomOffset = (box.min.y - sceneBox.min.y) / sceneSize.y;
    const topShare = (box.max.y - sceneBox.min.y) / sceneSize.y;

    // Must be flat and sit near the very bottom of the model
    if (flatness >= 0.16 || bottomOffset >= 0.08 || topShare >= 0.22) continue;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const names = [mesh.name, mesh.parent?.name ?? '', ...mats.map((m) => m?.name ?? '')];
    const hasFloorName = names.some((n) => FLOOR_NAME_PATTERN.test(n));

    if (hasFloorName) {
      toRemove.push(mesh);
      continue;
    }

    // Unnamed floor/shadow-catcher heuristic: flat, broad 2D footprint at the bottom
    if (flatness >= 0.14 || bottomOffset >= 0.05 || topShare >= 0.18) continue;
    if (horizMin / horizMax <= 0.35) continue;

    const restBox = new THREE.Box3();
    for (let j = 0; j < entries.length; j++) {
      if (j !== i) restBox.union(entries[j].box);
    }
    if (restBox.isEmpty()) continue;

    const restSize = new THREE.Vector3();
    restBox.getSize(restSize);
    const restHoriz = Math.max(restSize.x, restSize.z, 1e-5);
    const transparent = isTransparentMaterial(mesh.material);

    if (horizMax >= restHoriz * 1.15 || (transparent && horizMax >= restHoriz * 0.75)) {
      toRemove.push(mesh);
    }
  }

  // Safety guard: never strip every mesh in the model
  if (toRemove.length === 0 || toRemove.length >= entries.length) return;

  for (const mesh of toRemove) {
    mesh.parent?.remove(mesh);
  }
}

const TEXTURE_SLOTS = [
  'map',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'aoMap',
  'alphaMap',
  'bumpMap',
  'specularMap',
  'clearcoatMap',
  'clearcoatNormalMap',
  'clearcoatRoughnessMap',
  'sheenColorMap',
  'sheenRoughnessMap',
  'transmissionMap',
  'thicknessMap',
] as const;

function isMobileOrTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.innerWidth < 768) return true;
  if (typeof navigator !== 'undefined') {
    if (/iPad|iPhone|iPod|Android|Mobile/i.test(navigator.userAgent)) return true;
    if (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) return true;
  }
  return false;
}

// Concurrency-limited GLB loader queue so mobile/iOS Safari never holds 100+ MB of
// simultaneous ArrayBuffers & uncompressed ImageBitmaps in RAM at once.
let activeGlbLoads = 0;
const glbLoadQueue: Array<() => void> = [];

function enqueueGlbLoad<T>(task: () => Promise<T>): Promise<T> {
  const isMobile = isMobileOrTouchDevice();
  const maxConcurrent = isMobile ? 1 : 2;
  const gcYieldMs = isMobile ? 80 : 0;

  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeGlbLoads++;
      task().then(
        (val) => {
          const done = () => {
            activeGlbLoads--;
            const next = glbLoadQueue.shift();
            if (next) next();
          };
          resolve(val);
          if (gcYieldMs > 0) window.setTimeout(done, gcYieldMs);
          else done();
        },
        (err) => {
          activeGlbLoads--;
          reject(err);
          const next = glbLoadQueue.shift();
          if (next) next();
        }
      );
    };

    if (activeGlbLoads < maxConcurrent) {
      run();
    } else {
      glbLoadQueue.push(run);
    }
  });
}

function getImageDimensions(img: unknown): { width: number; height: number } {
  if (!img || typeof img !== 'object') return { width: 0, height: 0 };
  const rec = img as { width?: number; height?: number; naturalWidth?: number; naturalHeight?: number };
  return {
    width: rec.naturalWidth || rec.width || 0,
    height: rec.naturalHeight || rec.height || 0,
  };
}

/**
 * Downscales oversized embedded GLB textures (e.g. 4096x4096 Hunyuan 3D PNGs or
 * 29-texture Sketchfab packs) before WebGL upload and closes original ImageBitmaps
 * immediately so iOS Safari stays well under its Jetsam memory limit.
 */
function downscaleOrnamentTextures(scene: THREE.Object3D, isMobile: boolean): void {
  if (typeof document === 'undefined') return;
  const uniqueTextures = new Set<THREE.Texture>();
  scene.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (!mat) continue;
      const rec = mat as unknown as Record<string, unknown>;
      for (const slot of TEXTURE_SLOTS) {
        const tex = rec[slot];
        if (tex && (tex as THREE.Texture).isTexture) {
          uniqueTextures.add(tex as THREE.Texture);
        }
      }
    }
  });

  if (uniqueTextures.size === 0) return;

  // Ornaments render ~34cm tall on the tree: 512px (or 256px for multi-texture packs)
  // stays crisp while cutting VRAM by 16x-64x compared to raw 2K/4K GLB textures.
  const maxDim = isMobile
    ? uniqueTextures.size > 4
      ? 256
      : 512
    : uniqueTextures.size > 8
      ? 512
      : 1024;

  for (const tex of uniqueTextures) {
    const origImg = tex.image as (CanvasImageSource & { close?: () => void }) | null | undefined;
    if (!origImg) continue;
    const { width, height } = getImageDimensions(origImg);
    if (width <= maxDim && height <= maxDim) continue;
    if (width <= 0 || height <= 0) continue;

    const scale = maxDim / Math.max(width, height);
    const targetW = Math.max(1, Math.round(width * scale));
    const targetH = Math.max(1, Math.round(height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) continue;

    try {
      ctx.drawImage(origImg, 0, 0, targetW, targetH);
      tex.image = canvas;
      tex.needsUpdate = true;
      if (typeof origImg.close === 'function') {
        origImg.close();
      }
    } catch {
      // Keep original image if drawImage fails on an exotic source
    }
  }
}

/**
 * Releases duplicate CPU-side TypedArrays for huge ornament geometries (e.g. 500k-tri
 * Hunyuan 3D meshes) once WebGL uploads them to GPU buffers.
 */
function attachCpuReleaseOnUpload(geometry: THREE.BufferGeometry): void {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr || posAttr.count < 8000) return;

  if (!geometry.getAttribute('normal')) {
    geometry.computeVertexNormals();
  }
  if (!geometry.boundingBox) {
    geometry.computeBoundingBox();
  }
  if (!geometry.boundingSphere) {
    geometry.computeBoundingSphere();
  }

  const releaseAttr = (attr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | null | undefined) => {
    if (!attr || !('array' in attr) || (attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
      return;
    }
    const bufAttr = attr as THREE.BufferAttribute;
    bufAttr.onUpload(function (this: THREE.BufferAttribute) {
      const Ctor = this.array.constructor as new (len: number) => THREE.TypedArray;
      this.array = new Ctor(0);
    });
  };

  releaseAttr(geometry.getIndex());
  for (const name of Object.keys(geometry.attributes)) {
    releaseAttr(geometry.getAttribute(name));
  }
}

function loadNormalizedTemplate(modelUrl: string): Promise<NormalizedTemplate> {
  const cached = modelTemplateCache.get(modelUrl);
  if (cached) return cached;

  const promise = enqueueGlbLoad(
    () =>
      new Promise<NormalizedTemplate>((resolve, reject) => {
        gltfLoader.load(
          modelUrl,
          (gltf) => {
            const isMobile = isMobileOrTouchDevice();
            const root = new THREE.Group();
            const scene = gltf.scene;
            root.add(scene);

            // Compute world bounding box and normalize to a consistent ornament scale
            scene.updateMatrixWorld(true);
            stripFloorMeshes(scene);
            const box = new THREE.Box3().setFromObject(scene);
            const size = new THREE.Vector3();
            box.getSize(size);

            const topAnchor = findTopSurfaceAnchor(scene, box, size);
            const maxDim = Math.max(size.x, size.y, size.z, 0.001);
            const normScale = TARGET_ORNAMENT_SIZE / maxDim;

            scene.scale.multiplyScalar(normScale);
            // Align the model's real top surface directly onto the brass eyelet at the end of the gold cord
            scene.position.set(
              -topAnchor.x * normScale,
              -(topAnchor.y * normScale) + CORD_BOTTOM_Y + EYELET_EMBED_DEPTH,
              -topAnchor.z * normScale
            );

            // Downscale huge embedded textures & close original ImageBitmaps before GPU upload
            downscaleOrnamentTextures(scene, isMobile);

            root.updateMatrixWorld(true);
            const submeshes: ExtractedSubmesh[] = [];
            let canInstance = true;
            let hasSkinnedMesh = false;
            const visitedGeos = new Set<THREE.BufferGeometry>();

            // Ensure good PBR response under studio lighting and collect submeshes for GPU instancing
            scene.traverse((obj) => {
              const isSkinned = (obj as THREE.SkinnedMesh).isSkinnedMesh === true;
              if (isSkinned) {
                canInstance = false;
                hasSkinnedMesh = true;
                obj.frustumCulled = false;
              }
              if ((obj as THREE.Mesh).isMesh) {
                const mesh = obj as THREE.Mesh;
                mesh.castShadow = false;
                mesh.receiveShadow = false;
                const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
                for (const mat of mats) {
                  if (mat && 'envMapIntensity' in mat) {
                    (mat as THREE.MeshStandardMaterial).envMapIntensity = 0.9;
                  }
                }
                if (Array.isArray(mesh.material)) {
                  canInstance = false;
                }
                if (isMobile && !isSkinned && mesh.geometry && !visitedGeos.has(mesh.geometry)) {
                  visitedGeos.add(mesh.geometry);
                  attachCpuReleaseOnUpload(mesh.geometry);
                }
                submeshes.push({
                  geometry: mesh.geometry,
                  material: mesh.material,
                  localMatrix: mesh.matrixWorld.clone(),
                });
              }
            });

            resolve({ root, submeshes, canInstance: canInstance && submeshes.length > 0, hasSkinnedMesh });
          },
          undefined,
          (err) => {
            modelTemplateCache.delete(modelUrl);
            reject(err);
          }
        );
      })
  );

  modelTemplateCache.set(modelUrl, promise);
  return promise;
}

function cloneTemplateInstance(template: NormalizedTemplate): THREE.Object3D {
  return template.hasSkinnedMesh ? cloneSkeleton(template.root) : template.root.clone(true);
}

function tagOrnamentMeshes(root: THREE.Object3D, ornamentId: string): void {
  root.traverse((obj) => {
    obj.userData.kind = 'ornament';
    obj.userData.ornamentId = ornamentId;
  });
}

function buildTemplateOutlineGroup(template: NormalizedTemplate): THREE.Group {
  const outlineGroup = new THREE.Group();
  outlineGroup.userData.isSelectionOutline = true;

  for (const sub of template.submeshes) {
    if (!sub.geometry.getAttribute('normal')) {
      sub.geometry.computeVertexNormals();
    }
    const flipped = sub.localMatrix.determinant() < 0;
    const outlineMesh = new THREE.Mesh(sub.geometry, getSharedOutlineMat(flipped));
    outlineMesh.matrixAutoUpdate = false;
    outlineMesh.matrix.copy(sub.localMatrix);
    outlineMesh.renderOrder = 2;
    outlineMesh.frustumCulled = false;
    outlineMesh.raycast = () => {};
    outlineGroup.add(outlineMesh);
  }

  return outlineGroup;
}

/**
 * Updates an ornament pivot's 3D placement, spin, and scale in-place (used during 60fps
 * gizmo drags without rebuilding the tree or ornament meshes).
 */
export function applyOrnamentTransformToPivot(
  pivot: THREE.Group,
  heightRatio: number,
  angle: number,
  spin: number,
  scale: number
): void {
  const t = Math.max(0.14, Math.min(0.84, heightRatio));
  const clampedScale = Math.max(0.65, Math.min(1.6, scale));
  const topY = TREE_BOTTOM_Y + t * TREE_HEIGHT + 0.14 * clampedScale;
  const topT = Math.min(0.92, (topY - TREE_BOTTOM_Y) / TREE_HEIGHT);
  const hangR = getOuterFoliageRadiusAt(topT) - 0.028;

  const posX = Math.cos(angle) * hangR;
  const posZ = Math.sin(angle) * hangR;
  pivot.position.set(posX, topY, posZ);

  const outwardAngle = Math.atan2(posX, posZ);
  pivot.rotation.order = 'YXZ';
  pivot.rotation.set(0, outwardAngle, 0);
  pivot.scale.setScalar(clampedScale);

  const modelHolder = pivot.userData.modelHolder as THREE.Group | undefined;
  if (modelHolder) {
    modelHolder.rotation.y = spin;
  }

  pivot.userData.basePosY = topY;
  pivot.userData.baseScale = clampedScale;
  pivot.userData.heightRatio = t;
  pivot.userData.angle = angle;
  pivot.userData.spin = spin;
}

/**
 * Builds a hanging custom 3D ornament pivot for the tree.
 * Immediately attaches the brass cap + S-hook and a subtle placeholder orb,
 * then swaps in the normalized GLB model once loaded (instant from cache on subsequent renders).
 */
export function buildCustomOrnamentMesh(
  ornament: CustomOrnament,
  isSelected: boolean,
  foliage: FoliageStyle = 'spruce',
  snow: SnowStyle = 'dusting',
  options?: { instancedModel?: boolean; instancedHardware?: boolean }
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.userData = { kind: 'ornament', ornamentId: ornament.id };

  const swingGroup = new THREE.Group();
  pivot.add(swingGroup);

  if (!options?.instancedHardware) {
    const brassMat = getSharedBrassMat();
    const cordMat = getSharedCordMat();

    // Curved brass S-hook arcing over the branch (fixed on the branch pivot while the figure swings below)
    const hook = new THREE.Mesh(getSharedHookGeo(), brassMat);
    hook.matrixAutoUpdate = false;
    hook.updateMatrix();
    pivot.add(hook);

    // Merged brass hanging hardware (top loop + eyelet ring + eyelet pin)
    const swingBrass = new THREE.Mesh(getSharedSwingBrassGeo(), brassMat);
    swingBrass.matrixAutoUpdate = false;
    swingBrass.updateMatrix();
    swingGroup.add(swingBrass);

    // Slender golden hanging string running down to the model's top eyelet
    const cord = new THREE.Mesh(getSharedCordGeo(), cordMat);
    cord.matrixAutoUpdate = false;
    cord.updateMatrix();
    swingGroup.add(cord);
  }

  // Model container rotated by user's custom spin around the cord axis
  const modelHolder = new THREE.Group();
  modelHolder.rotation.y = ornament.spin;
  swingGroup.add(modelHolder);

  // Temporary subtle brass placeholder while GLB downloads
  const placeholder = new THREE.Mesh(getSharedPlaceholderGeo(), getSharedPlaceholderMat());
  modelHolder.add(placeholder);
  pivot.userData.placeholder = placeholder;
  pivot.userData.modelHolder = modelHolder;

  // Inverted-hull silhouette outline on the placeholder until the GLB loads
  let placeholderOutline: THREE.Mesh | null = null;
  if (isSelected) {
    placeholderOutline = new THREE.Mesh(getSharedPlaceholderGeo(), getSharedOutlineMat(false));
    placeholderOutline.renderOrder = 2;
    placeholderOutline.raycast = () => {};
    modelHolder.add(placeholderOutline);
    pivot.userData.placeholderOutline = placeholderOutline;
  }

  // Lightweight invisible bounding proxy for fast pointer hover/click raycasting
  const hitProxy = new THREE.Mesh(getSharedHitProxyGeo(), getSharedHitProxyMat());
  hitProxy.userData = { kind: 'ornament', ornamentId: ornament.id, isHitProxy: true };
  modelHolder.add(hitProxy);

  tagOrnamentMeshes(pivot, ornament.id);

  // Async GLB load when ready (non-instanced single ornament path)
  if (!options?.instancedModel && ornament.modelUrl && ornament.status !== 'pending' && ornament.status !== 'failed') {
    void loadNormalizedTemplate(ornament.modelUrl)
      .then((template) => {
        if (!pivot.parent) return;
        modelHolder.remove(placeholder);
        if (placeholderOutline) modelHolder.remove(placeholderOutline);
        const instance = cloneTemplateInstance(template);
        tagOrnamentMeshes(instance, ornament.id);
        modelHolder.add(instance);
        if (isSelected) {
          modelHolder.add(buildTemplateOutlineGroup(template));
        }
      })
      .catch(() => {
        // Keep subtle placeholder if network fails
      });
  }

  // Nestled snugly right inside the parted spruce pocket, matching Polaroid frames
  applyOrnamentTransformToPivot(pivot, ornament.heightRatio, ornament.angle, ornament.spin, ornament.scale);

  // Matching feathered spruce bough spray cradling the top brass hook seamlessly
  if (!options?.instancedHardware) {
    const anchorBough = new THREE.Mesh(getSharedBoughGeo(), getSharedBoughMat(foliage, snow));
    anchorBough.position.set(0, 0.052, -0.4);
    anchorBough.rotation.set(0.14, 0, 0);
    anchorBough.scale.set(0.56, 0.56, 0.68);
    anchorBough.matrixAutoUpdate = false;
    anchorBough.updateMatrix();
    pivot.add(anchorBough);
  }

  const naturalHangPitch = -0.1;
  swingGroup.rotation.set(naturalHangPitch, 0, 0);

  pivot.userData.swingTarget = swingGroup;
  pivot.userData.baseRotX = naturalHangPitch;
  pivot.userData.baseRotY = 0;
  pivot.userData.baseRotZ = 0;
  pivot.userData.phase = (ornament.angle * 2.7 + ornament.heightRatio * 6.3) % (Math.PI * 2);

  return pivot;
}

interface InstancedBatchEntry {
  pivots: THREE.Group[];
  meshes: { instanced: THREE.InstancedMesh; localMatrix: THREE.Matrix4 }[];
  lastSig: Float32Array;
  initialized: boolean;
}

/**
 * Populates `anchor` with all custom 3D ornaments, automatically GPU-instancing any GLB
 * model that appears 2+ times on the tree so dozens of identical 3D figures collapse into
 * just a handful of draw calls while preserving full per-ornament swing physics & hover.
 */
export function buildCustomOrnamentsIntoAnchor(
  anchor: THREE.Group,
  ornaments: CustomOrnament[],
  selectedOrnamentId: string | null,
  foliage: FoliageStyle,
  snow: SnowStyle
): () => void {
  const urlCounts = new Map<string, number>();
  for (const o of ornaments) {
    if (o.modelUrl && o.status !== 'pending' && o.status !== 'failed') {
      urlCounts.set(o.modelUrl, (urlCounts.get(o.modelUrl) ?? 0) + 1);
    }
  }

  const instancedGroupsByUrl = new Map<string, { ornament: CustomOrnament; pivot: THREE.Group }[]>();
  const batches: InstancedBatchEntry[] = [];
  const allPivots: THREE.Group[] = [];
  const batchHardware = ornaments.length >= 2;
  const batchRoot = new THREE.Group();
  batchRoot.userData = { isInstancedBatch: true };
  anchor.add(batchRoot);

  for (const ornament of ornaments) {
    const canBatch =
      Boolean(ornament.modelUrl) &&
      ornament.status !== 'pending' &&
      ornament.status !== 'failed' &&
      (urlCounts.get(ornament.modelUrl) ?? 0) >= 2;

    const pivot = buildCustomOrnamentMesh(
      ornament,
      ornament.id === selectedOrnamentId,
      foliage,
      snow,
      { instancedModel: canBatch, instancedHardware: batchHardware }
    );
    anchor.add(pivot);
    allPivots.push(pivot);

    if (canBatch) {
      let list = instancedGroupsByUrl.get(ornament.modelUrl);
      if (!list) {
        list = [];
        instancedGroupsByUrl.set(ornament.modelUrl, list);
      }
      list.push({ ornament, pivot });
    }
  }

  // GPU-instance all ornament hardware (hook, anchorBough, swingBrass, cord): 4 draw calls total instead of 4*N!
  let hookInst: THREE.InstancedMesh | null = null;
  let boughInst: THREE.InstancedMesh | null = null;
  let swingBrassInst: THREE.InstancedMesh | null = null;
  let cordInst: THREE.InstancedMesh | null = null;
  const hwSig = batchHardware ? new Float32Array(allPivots.length * 8) : null;
  let hwInitialized = false;
  const boughLocalMat = new THREE.Matrix4().compose(
    new THREE.Vector3(0, 0.052, -0.4),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0.14, 0, 0)),
    new THREE.Vector3(0.56, 0.56, 0.68)
  );
  const tmpPivotMat = new THREE.Matrix4();
  const tmpSwingMat = new THREE.Matrix4();

  if (batchHardware) {
    const n = allPivots.length;
    hookInst = new THREE.InstancedMesh(getSharedHookGeo(), getSharedBrassMat(), n);
    boughInst = new THREE.InstancedMesh(getSharedBoughGeo(), getSharedBoughMat(foliage, snow), n);
    swingBrassInst = new THREE.InstancedMesh(getSharedSwingBrassGeo(), getSharedBrassMat(), n);
    cordInst = new THREE.InstancedMesh(getSharedCordGeo(), getSharedCordMat(), n);
    for (const im of [hookInst, boughInst, swingBrassInst, cordInst]) {
      im.frustumCulled = false;
      im.raycast = () => {};
      batchRoot.add(im);
    }
  }

  const syncHardware = () => {
    if (!batchHardware || !hwSig || !hookInst || !boughInst || !swingBrassInst || !cordInst) return;
    let anyChanged = false;
    for (let i = 0; i < allPivots.length; i++) {
      const pivot = allPivots[i];
      const swing = pivot.userData.swingTarget as THREE.Group;
      const base = i * 8;
      const px = pivot.position.x;
      const py = pivot.position.y;
      const pz = pivot.position.z;
      const pry = pivot.rotation.y;
      const ps = pivot.scale.x;
      const rx = swing.rotation.x;
      const ry = swing.rotation.y;
      const rz = swing.rotation.z;
      if (
        hwInitialized &&
        hwSig[base] === px &&
        hwSig[base + 1] === py &&
        hwSig[base + 2] === pz &&
        hwSig[base + 3] === pry &&
        hwSig[base + 4] === ps &&
        hwSig[base + 5] === rx &&
        hwSig[base + 6] === ry &&
        hwSig[base + 7] === rz
      ) {
        continue;
      }
      hwSig[base] = px;
      hwSig[base + 1] = py;
      hwSig[base + 2] = pz;
      hwSig[base + 3] = pry;
      hwSig[base + 4] = ps;
      hwSig[base + 5] = rx;
      hwSig[base + 6] = ry;
      hwSig[base + 7] = rz;
      anyChanged = true;

      pivot.updateMatrix();
      swing.updateMatrix();
      hookInst.setMatrixAt(i, pivot.matrix);
      tmpPivotMat.multiplyMatrices(pivot.matrix, boughLocalMat);
      boughInst.setMatrixAt(i, tmpPivotMat);
      tmpSwingMat.multiplyMatrices(pivot.matrix, swing.matrix);
      swingBrassInst.setMatrixAt(i, tmpSwingMat);
      cordInst.setMatrixAt(i, tmpSwingMat);
    }
    if (anyChanged || !hwInitialized) {
      hwInitialized = true;
      hookInst.instanceMatrix.needsUpdate = true;
      boughInst.instanceMatrix.needsUpdate = true;
      swingBrassInst.instanceMatrix.needsUpdate = true;
      cordInst.instanceMatrix.needsUpdate = true;
    }
  };
  syncHardware();

  const tmpHolderMat = new THREE.Matrix4();
  const tmpFinalMat = new THREE.Matrix4();

  const syncBatch = (batch: InstancedBatchEntry) => {
    let anyChanged = false;
    const { pivots, meshes, lastSig } = batch;
    for (let i = 0; i < pivots.length; i++) {
      const pivot = pivots[i];
      const swing = pivot.userData.swingTarget as THREE.Group;
      const holder = pivot.userData.modelHolder as THREE.Group;
      const base = i * 9;

      const px = pivot.position.x;
      const py = pivot.position.y;
      const pz = pivot.position.z;
      const pry = pivot.rotation.y;
      const ps = pivot.scale.x;
      const rx = swing.rotation.x;
      const ry = swing.rotation.y;
      const rz = swing.rotation.z;
      const hry = holder.rotation.y;

      if (
        batch.initialized &&
        lastSig[base] === px &&
        lastSig[base + 1] === py &&
        lastSig[base + 2] === pz &&
        lastSig[base + 3] === pry &&
        lastSig[base + 4] === ps &&
        lastSig[base + 5] === rx &&
        lastSig[base + 6] === ry &&
        lastSig[base + 7] === rz &&
        lastSig[base + 8] === hry
      ) {
        continue;
      }

      lastSig[base] = px;
      lastSig[base + 1] = py;
      lastSig[base + 2] = pz;
      lastSig[base + 3] = pry;
      lastSig[base + 4] = ps;
      lastSig[base + 5] = rx;
      lastSig[base + 6] = ry;
      lastSig[base + 7] = rz;
      lastSig[base + 8] = hry;
      anyChanged = true;

      pivot.updateMatrix();
      swing.updateMatrix();
      holder.updateMatrix();
      tmpHolderMat.multiplyMatrices(pivot.matrix, swing.matrix);
      tmpHolderMat.multiply(holder.matrix);

      for (let m = 0; m < meshes.length; m++) {
        tmpFinalMat.multiplyMatrices(tmpHolderMat, meshes[m].localMatrix);
        meshes[m].instanced.setMatrixAt(i, tmpFinalMat);
      }
    }

    if (anyChanged || !batch.initialized) {
      batch.initialized = true;
      for (let m = 0; m < meshes.length; m++) {
        meshes[m].instanced.instanceMatrix.needsUpdate = true;
      }
    }
  };

  for (const [modelUrl, entries] of instancedGroupsByUrl) {
    void loadNormalizedTemplate(modelUrl)
      .then((template) => {
        if (!batchRoot.parent) return;

        if (!template.canInstance) {
          // Graceful fallback for skinned or multi-material GLBs
          for (const { ornament, pivot } of entries) {
            const holder = pivot.userData.modelHolder as THREE.Group;
            const placeholder = pivot.userData.placeholder as THREE.Mesh;
            const placeholderOutline = pivot.userData.placeholderOutline as THREE.Mesh | undefined;
            holder.remove(placeholder);
            if (placeholderOutline) holder.remove(placeholderOutline);
            const instance = cloneTemplateInstance(template);
            tagOrnamentMeshes(instance, ornament.id);
            holder.add(instance);
            if (ornament.id === selectedOrnamentId) {
              holder.add(buildTemplateOutlineGroup(template));
            }
          }
          return;
        }

        const pivots = entries.map((e) => e.pivot);
        for (const { ornament, pivot } of entries) {
          const holder = pivot.userData.modelHolder as THREE.Group;
          const placeholder = pivot.userData.placeholder as THREE.Mesh;
          const placeholderOutline = pivot.userData.placeholderOutline as THREE.Mesh | undefined;
          holder.remove(placeholder);
          if (placeholderOutline) holder.remove(placeholderOutline);
          if (ornament.id === selectedOrnamentId) {
            holder.add(buildTemplateOutlineGroup(template));
          }
        }

        const meshes: { instanced: THREE.InstancedMesh; localMatrix: THREE.Matrix4 }[] = [];
        for (const sub of template.submeshes) {
          const instanced = new THREE.InstancedMesh(
            sub.geometry,
            sub.material as THREE.Material,
            pivots.length
          );
          instanced.frustumCulled = false;
          instanced.castShadow = false;
          instanced.receiveShadow = false;
          // Raycasting uses fast analytical bounding-sphere tests on pivots instead of 1M+ triangles
          instanced.raycast = () => {};
          batchRoot.add(instanced);
          meshes.push({ instanced, localMatrix: sub.localMatrix });
        }

        const batch: InstancedBatchEntry = {
          pivots,
          meshes,
          lastSig: new Float32Array(pivots.length * 9),
          initialized: false,
        };
        syncBatch(batch);
        batches.push(batch);
      })
      .catch(() => {
        // Keep placeholders if network fails
      });
  }

  return () => {
    syncHardware();
    for (let i = 0; i < batches.length; i++) {
      syncBatch(batches[i]);
    }
  };
}
