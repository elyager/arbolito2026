import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { Pencil, Trash2 } from 'lucide-react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CustomOrnament, GiftItem, PolaroidPhoto, TreeConfig } from '../types';
import { createOrnamentGizmo, GizmoPart } from './OrnamentGizmo';
import type { GiftCardLabels } from './GiftBuilder';
import {
  buildSnowGlobe,
  getSnowTerrainEdgeRadius,
  getSnowTerrainHeight,
  getSnowTerrainNormal,
  SNOW_TERRAIN_CENTER_Y,
  SnowGlobeResult,
} from './SnowGlobeBuilder';
import { buildTreeScene, BuiltTreeResult } from './TreeBuilder';
import { TREE_HEIGHT, worldPointToTreeCoords } from './treeMath';
import { buildSnowGlobeSnow } from './SnowGlobeSnow';

export interface TreeStageHandle {
  /**
   * Raycasts a screen coordinate onto the 3D tree surface and returns (heightRatio, angle).
   * If the pointer misses the tree silhouette, returns a front-facing default spot.
   */
  projectDropPoint: (clientX: number, clientY: number) => { heightRatio: number; angle: number };
  /** Triggers a snowglobe shake burst lifting snow from the ground */
  shakeSnow: (impulseX?: number, impulseY?: number, intensity?: number) => void;
  /** Smoothly transitions the camera to frame a 3D ornament for editing */
  focusOrnament: (id: string) => void;
  /** Smoothly transitions the camera to frame a 3D Polaroid for editing */
  focusPolaroid: (id: string) => void;
}

interface TreeStageProps {
  groupName: string;
  config: TreeConfig;
  polaroids: PolaroidPhoto[];
  customOrnaments: CustomOrnament[];
  gifts: GiftItem[];
  giftCardLabels: GiftCardLabels;
  selectedPolaroidId: string | null;
  selectedOrnamentId: string | null;
  focusedPolaroidId: string | null;
  autoRotate: boolean;
  isInsideGlobe: boolean;
  onEnterGlobe: () => void;
  onExitGlobe: () => void;
  onSelectPolaroid: (id: string) => void;
  onUpdatePolaroid?: (id: string, patch: Partial<PolaroidPhoto>) => void;
  onDeletePolaroid?: (id: string) => void;
  onSelectOrnament: (id: string) => void;
  onUpdateOrnament?: (id: string, patch: Partial<CustomOrnament>) => void;
  onDeleteOrnament?: (id: string) => void;
  onSelectGift: (gift: GiftItem) => void;
  onClearSelection?: () => void;
  editOrnamentLabel?: string;
}

interface CameraTransition {
  active: boolean;
  startTime: number;
  duration: number;
  fromPos: THREE.Vector3;
  toPos: THREE.Vector3;
  fromTarget: THREE.Vector3;
  toTarget: THREE.Vector3;
  fromFactor: number;
  toFactor: number;
  fovPulse: number;
  arcAroundTree: boolean;
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function wrapAngleRad(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function getOutsideDistance(aspect: number): number {
  if (aspect < 0.75) {
    return Math.max(18.6, 10.6 / Math.max(aspect, 0.42));
  }
  return aspect < 1.0 ? 16.4 : 14.2;
}

function getInsideDistance(aspect: number): number {
  if (aspect < 0.75) {
    return Math.max(9.4, 5.1 / Math.max(aspect, 0.42));
  }
  return aspect < 1.0 ? 8.2 : 7.0;
}

export const TreeStage = forwardRef<TreeStageHandle, TreeStageProps>(function TreeStage(
  {
    groupName,
    config,
    polaroids,
    customOrnaments,
    gifts,
    giftCardLabels,
    selectedPolaroidId,
    selectedOrnamentId,
    focusedPolaroidId,
    autoRotate,
    isInsideGlobe,
    onEnterGlobe,
    onExitGlobe,
    onSelectPolaroid,
    onUpdatePolaroid,
    onDeletePolaroid,
    onSelectOrnament,
    onUpdateOrnament,
    onDeleteOrnament,
    onSelectGift,
    onClearSelection,
    editOrnamentLabel = 'Edit',
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gizmoHudRef = useRef<HTMLDivElement | null>(null);
  const gizmoReadoutRef = useRef<HTMLDivElement | null>(null);

  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const isSoftwareRendererRef = useRef(false);
  const controlsRef = useRef<OrbitControls | null>(null);

  const treeAnchorRef = useRef<THREE.Group | null>(null);
  const polaroidsAnchorRef = useRef<THREE.Group | null>(null);
  const ornamentsAnchorRef = useRef<THREE.Group | null>(null);
  const updateOrnamentInstancesRef = useRef<(() => void) | null>(null);
  const applyOrnamentTransformRef = useRef<
    typeof import('./CustomOrnamentBuilder').applyOrnamentTransformToPivot | null
  >(null);
  const applyPolaroidTransformRef = useRef<
    typeof import('./PolaroidBuilder').applyPolaroidTransformToPivot | null
  >(null);
  const giftsAnchorRef = useRef<THREE.Group | null>(null);
  const giftHitMeshesRef = useRef<THREE.Object3D[]>([]);

  const builtTreeRef = useRef<BuiltTreeResult | null>(null);
  const snowGlobeRef = useRef<SnowGlobeResult | null>(null);
  const triggerShakeAllRef = useRef<((ix?: number, iy?: number, intensity?: number) => void) | null>(null);
  const textureLoaderRef = useRef<THREE.TextureLoader>(new THREE.TextureLoader());

  const callbacksRef = useRef({
    onSelectPolaroid,
    onUpdatePolaroid,
    onDeletePolaroid,
    onSelectOrnament,
    onUpdateOrnament,
    onDeleteOrnament,
    onSelectGift,
    onClearSelection,
    onEnterGlobe,
    onExitGlobe,
    gifts,
    polaroids,
    customOrnaments,
  });
  callbacksRef.current = {
    onSelectPolaroid,
    onUpdatePolaroid,
    onDeletePolaroid,
    onSelectOrnament,
    onUpdateOrnament,
    onDeleteOrnament,
    onSelectGift,
    onClearSelection,
    onEnterGlobe,
    onExitGlobe,
    gifts,
    polaroids,
    customOrnaments,
  };

  const selectedOrnamentIdRef = useRef(selectedOrnamentId);
  selectedOrnamentIdRef.current = selectedOrnamentId;

  const selectedPolaroidIdRef = useRef(selectedPolaroidId);
  selectedPolaroidIdRef.current = selectedPolaroidId;

  const [pendingEditOrnamentId, setPendingEditOrnamentId] = useState<string | null>(null);
  const pendingEditOrnamentIdRef = useRef<string | null>(null);
  pendingEditOrnamentIdRef.current = pendingEditOrnamentId;

  // Clear pending edit prompt when entering full edit mode, leaving globe, focusing a polaroid, or deleting the figure
  useEffect(() => {
    if (!pendingEditOrnamentId) return;
    if (
      !isInsideGlobe ||
      focusedPolaroidId !== null ||
      selectedOrnamentId !== null ||
      selectedPolaroidId !== null ||
      !customOrnaments.some((o) => o.id === pendingEditOrnamentId)
    ) {
      setPendingEditOrnamentId(null);
    }
  }, [pendingEditOrnamentId, isInsideGlobe, focusedPolaroidId, selectedOrnamentId, selectedPolaroidId, customOrnaments]);

  // Escape dismisses the floating Edit button before exiting the snow globe
  useEffect(() => {
    if (!pendingEditOrnamentId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopImmediatePropagation();
        setPendingEditOrnamentId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [pendingEditOrnamentId]);

  const hoveredIdRef = useRef<{ kind: 'gift' | 'polaroid' | 'ornament' | 'globe'; id: string } | null>(null);
  const syncCursorRef = useRef<(() => void) | null>(null);

  const lightsStyleRef = useRef(config.lights);
  lightsStyleRef.current = config.lights;

  const groupNameRef = useRef(groupName);
  groupNameRef.current = groupName;

  const autoRotateRef = useRef(autoRotate);
  autoRotateRef.current = autoRotate;

  const isInsideGlobeRef = useRef(isInsideGlobe);
  isInsideGlobeRef.current = isInsideGlobe;

  const focusedPolaroidIdRef = useRef(focusedPolaroidId);
  focusedPolaroidIdRef.current = focusedPolaroidId;

  const savedCameraBeforeFocusRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const pendingFocusOrnamentIdRef = useRef<string | null>(null);
  const pendingFocusPolaroidIdRef = useRef<string | null>(null);

  const focusPivotForEdit = (pivot: THREE.Object3D, anchor: THREE.Group): boolean => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const container = containerRef.current;
    if (!camera || !controls || !container) return false;

    anchor.updateWorldMatrix(true, true);
    const itemCenter = new THREE.Vector3(0, -0.2, 0).applyMatrix4(pivot.matrixWorld);
    const outward = new THREE.Vector3(0, 0, 1)
      .applyQuaternion(pivot.getWorldQuaternion(new THREE.Quaternion()))
      .normalize();

    const aspect = container.clientWidth / Math.max(1, container.clientHeight);
    const focusDist = aspect < 0.75 ? 2.9 : 2.4;
    const toTarget = itemCenter.clone();
    const toPos = itemCenter
      .clone()
      .addScaledVector(outward, focusDist)
      .add(new THREE.Vector3(0, 0.12, 0));

    const fromAz = Math.atan2(camera.position.x, camera.position.z);
    const toAz = Math.atan2(toPos.x, toPos.z);
    const dAz = Math.abs(Math.atan2(Math.sin(toAz - fromAz), Math.cos(toAz - fromAz)));

    glassFadeRef.current.active = false;
    transitionRef.current = {
      active: true,
      startTime: performance.now() / 1000,
      duration: 0.72,
      fromPos: camera.position.clone(),
      toPos,
      fromTarget: controls.target.clone(),
      toTarget,
      fromFactor: interiorFactorRef.current,
      toFactor: 1,
      fovPulse: -1.0,
      arcAroundTree: dAz > 0.35,
    };
    hoveredIdRef.current = null;
    syncCursorRef.current?.();
    return true;
  };

  const focusOrnamentPivot = (id: string): boolean => {
    const anchor = ornamentsAnchorRef.current;
    if (!anchor) return false;
    const pivot = anchor.children.find(
      (c) => !c.userData?.isInstancedBatch && c.userData?.ornamentId === id
    );
    if (!pivot) return false;
    return focusPivotForEdit(pivot, anchor);
  };

  const focusPolaroidPivot = (id: string): boolean => {
    const anchor = polaroidsAnchorRef.current;
    if (!anchor) return false;
    const pivot = anchor.children.find((c) => c.userData?.polaroidId === id);
    if (!pivot) return false;
    return focusPivotForEdit(pivot, anchor);
  };

  const interiorFactorRef = useRef(isInsideGlobe ? 1 : 0);
  const lastModeSwitchMsRef = useRef(0);
  const scrollTriggeredModeRef = useRef(false);
  const glassFadeRef = useRef({
    active: false,
    startTime: 0,
    duration: 0.45,
    fromFactor: isInsideGlobe ? 1 : 0,
    toFactor: isInsideGlobe ? 1 : 0,
  });
  const transitionRef = useRef<CameraTransition>({
    active: false,
    startTime: 0,
    duration: 1.05,
    fromPos: new THREE.Vector3(),
    toPos: new THREE.Vector3(),
    fromTarget: new THREE.Vector3(),
    toTarget: new THREE.Vector3(),
    fromFactor: 0,
    toFactor: 0,
    fovPulse: 5.2,
    arcAroundTree: false,
  });

  useImperativeHandle(ref, () => ({
    projectDropPoint(clientX: number, clientY: number) {
      const renderer = rendererRef.current;
      const camera = cameraRef.current;
      const hitMesh = builtTreeRef.current?.hitMesh;

      if (renderer && camera && hitMesh) {
        const rect = renderer.domElement.getBoundingClientRect();
        const ndc = new THREE.Vector2(
          ((clientX - rect.left) / rect.width) * 2 - 1,
          -((clientY - rect.top) / rect.height) * 2 + 1
        );
        const raycaster = new THREE.Raycaster();
        raycaster.setFromCamera(ndc, camera);
        const hits = raycaster.intersectObject(hitMesh, false);
        if (hits.length > 0) {
          const localPoint = hits[0].point.clone();
          treeAnchorRef.current?.worldToLocal(localPoint);
          return worldPointToTreeCoords(localPoint);
        }
      }

      // Fallback: place on the camera-facing front side of the tree
      const cam = cameraRef.current;
      const frontAngle = cam ? Math.atan2(cam.position.z, cam.position.x) : Math.PI / 2;
      const jitter = (Math.random() - 0.5) * 0.7;
      return {
        heightRatio: 0.34 + Math.random() * 0.34,
        angle: frontAngle + jitter,
      };
    },
    shakeSnow(impulseX = 0, impulseY = 1, intensity = 1.3) {
      triggerShakeAllRef.current?.(impulseX, impulseY, intensity);
    },
    focusOrnament(id: string) {
      if (focusOrnamentPivot(id)) {
        pendingFocusOrnamentIdRef.current = null;
      } else {
        pendingFocusOrnamentIdRef.current = id;
      }
    },
    focusPolaroid(id: string) {
      if (focusPolaroidPivot(id)) {
        pendingFocusPolaroidIdRef.current = null;
      } else {
        pendingFocusPolaroidIdRef.current = id;
      }
    },
  }));

  // Trigger smooth dive-in / zoom-out camera transition whenever isInsideGlobe changes
  useEffect(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const container = containerRef.current;
    if (!camera || !controls || !container) return;

    const targetFactor = isInsideGlobe ? 1 : 0;
    if (Math.abs(interiorFactorRef.current - targetFactor) < 0.01 && !transitionRef.current.active) {
      scrollTriggeredModeRef.current = false;
      return;
    }

    // When crossing the glass threshold via wheel/pinch zoom, fade the glass smoothly
    // without hijacking the camera position or resetting controls.target back to center.
    if (scrollTriggeredModeRef.current) {
      scrollTriggeredModeRef.current = false;
      glassFadeRef.current = {
        active: true,
        startTime: performance.now() / 1000,
        duration: 0.45,
        fromFactor: interiorFactorRef.current,
        toFactor: targetFactor,
      };
      lastModeSwitchMsRef.current = performance.now();
      hoveredIdRef.current = null;
      syncCursorRef.current?.();
      return;
    }

    glassFadeRef.current.active = false;

    const aspect = container.clientWidth / Math.max(1, container.clientHeight);
    const offset = camera.position.clone().sub(controls.target);
    const az = Math.atan2(offset.x, offset.z);

    const toTarget = isInsideGlobe
      ? new THREE.Vector3(0, 2.12, 0)
      : new THREE.Vector3(0, aspect < 0.75 ? 1.66 : 1.62, 0);
    const dist = isInsideGlobe ? getInsideDistance(aspect) : getOutsideDistance(aspect);
    const toY = isInsideGlobe ? 2.58 : 2.82;
    const toPos = new THREE.Vector3(
      toTarget.x + Math.sin(az) * dist,
      toY,
      toTarget.z + Math.cos(az) * dist
    );

    transitionRef.current = {
      active: true,
      startTime: performance.now() / 1000,
      duration: 1.05,
      fromPos: camera.position.clone(),
      toPos,
      fromTarget: controls.target.clone(),
      toTarget,
      fromFactor: interiorFactorRef.current,
      toFactor: targetFactor,
      fovPulse: 5.2,
      arcAroundTree: false,
    };

    if (!isInsideGlobe) {
      savedCameraBeforeFocusRef.current = null;
    }

    lastModeSwitchMsRef.current = performance.now();
    hoveredIdRef.current = null;
    syncCursorRef.current?.();
  }, [isInsideGlobe]);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();

    const isMobile = window.innerWidth < 768;
    const aspect = container.clientWidth / Math.max(1, container.clientHeight);
    const startInside = isInsideGlobeRef.current;
    interiorFactorRef.current = startInside ? 1 : 0;

    const camera = new THREE.PerspectiveCamera(34, aspect, 0.1, 65);
    if (startInside) {
      camera.position.set(0.3, 2.58, getInsideDistance(aspect));
    } else {
      camera.position.set(0.45, 2.82, getOutsideDistance(aspect));
    }
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isMobile,
      alpha: true,
      powerPreference: 'high-performance',
    });
    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const glRenderer = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftwareRenderer = /swiftshader|llvmpipe|software|basic render/i.test(glRenderer);
    isSoftwareRendererRef.current = isSoftwareRenderer;
    renderer.setPixelRatio(
      isSoftwareRenderer ? 1 : Math.min(window.devicePixelRatio, isMobile ? 1.5 : 2)
    );
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = false;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost, false);

    // Unified snowglobe world group so shaking physically jiggles the globe
    const globeWorld = new THREE.Group();
    scene.add(globeWorld);

    // Damped 3D spring state for physical snowglobe recoil & tilt
    const shakeSpring = {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      rotX: 0,
      vRotX: 0,
      rotZ: 0,
      vRotZ: 0,
    };

    // Smoothed 3D unit gravity vector (desktop defaults to straight down: 0, -1, 0;
    // mobile follows the phone's real 3D accelerometer axis — sideways, tilted, or upside-down)
    const gravityVec = {
      x: 0,
      y: -1,
      z: 0,
      targetX: 0,
      targetY: -1,
      targetZ: 0,
    };

    // 3D Crystal Snow Globe (pedestal, snow terrain, Fresnel glass dome)
    const snowGlobe = buildSnowGlobe(groupNameRef.current, isSoftwareRenderer);
    snowGlobe.setInteriorFactor(interiorFactorRef.current);
    snowGlobeRef.current = snowGlobe;
    globeWorld.add(snowGlobe.group);

    // 3D Three.js sprite-based snow lifting from the ground terrain inside the glass dome
    const snowSystem = buildSnowGlobeSnow(isMobile);
    globeWorld.add(snowSystem.group);

    // Throttled tactile haptic feedback for mobile phone shake
    let lastHapticMs = 0;
    const triggerHaptic = (intensity: number) => {
      if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
      const now = performance.now();
      if (now - lastHapticMs < 110) return;
      lastHapticMs = now;
      if (intensity > 1.25) {
        navigator.vibrate([18, 24, 12]);
      } else {
        navigator.vibrate(Math.round(Math.max(8, Math.min(26, 8 + intensity * 12))));
      }
    };

    interface HangingSwingState {
      rotZ: number;
      vRotZ: number;
      rotX: number;
      vRotX: number;
      rotY: number;
      vRotY: number;
      bounceY: number;
      vBounceY: number;
    }

    interface HangingPhysicsProfile {
      idKey: 'ornamentId' | 'polaroidId' | 'baubleId';
      hoverKind: 'ornament' | 'polaroid' | null;
      hoverScale: number;
      defaultBaseRotX: number;
      swingK: number;
      dampZ: number;
      swingXMult: number;
      dampX: number;
      twistK: number;
      twistDamp: number;
      bounceK: number;
      bounceDamp: number;
      driveZAcc: number;
      driveZVel: number;
      driveZPolar: number;
      driveZPan: number;
      driveXFlare: number;
      driveXWind: number;
      driveXPolar: number;
      driveXPan: number;
      driveYAcc: number;
      driveYVel: number;
      bounceAccAz: number;
      bounceAccPolar: number;
      bouncePanY: number;
      shakeZ: number;
      shakeX: number;
      shakeY: number;
      shakeBounce: number;
      shakeBounceHoriz: number;
      maxRotZ: number;
      maxRotXOut: number;
      minRotXIn: number;
      maxRotY: number;
      maxBounceY: number;
    }

    const ORNAMENT_PHYSICS: HangingPhysicsProfile = {
      idKey: 'ornamentId',
      hoverKind: 'ornament',
      hoverScale: 1.12,
      defaultBaseRotX: -0.1,
      swingK: 66,
      dampZ: 2.65,
      swingXMult: 1.08,
      dampX: 3.05,
      twistK: 26,
      twistDamp: 2.25,
      bounceK: 152,
      bounceDamp: 4.6,
      driveZAcc: 0.28,
      driveZVel: 0.24,
      driveZPolar: 0.14,
      driveZPan: 0.16,
      driveXFlare: 4.5,
      driveXWind: 0,
      driveXPolar: 0.18,
      driveXPan: 0.14,
      driveYAcc: 0.18,
      driveYVel: 0.12,
      bounceAccAz: 0.0042,
      bounceAccPolar: 0.0085,
      bouncePanY: 0.014,
      shakeZ: 1.65,
      shakeX: 1.35,
      shakeY: 0.85,
      shakeBounce: 0.14,
      shakeBounceHoriz: 0.045,
      maxRotZ: 0.58,
      maxRotXOut: 0.48,
      minRotXIn: -0.22,
      maxRotY: 0.46,
      maxBounceY: 0.036,
    };

    // Lightweight cardstock/paper sheet profile: airy flutter, strong broadside air drag,
    // looser torsional twist on the top clip, and subtle branch bounce
    const POLAROID_PAPER_PHYSICS: HangingPhysicsProfile = {
      idKey: 'polaroidId',
      hoverKind: 'polaroid',
      hoverScale: 1.1,
      defaultBaseRotX: -0.24,
      swingK: 42,
      dampZ: 3.1,
      swingXMult: 0.92,
      dampX: 4.1,
      twistK: 16,
      twistDamp: 2.55,
      bounceK: 135,
      bounceDamp: 5.5,
      driveZAcc: 0.24,
      driveZVel: 0.22,
      driveZPolar: 0.16,
      driveZPan: 0.18,
      driveXFlare: 6.2,
      driveXWind: 0.26,
      driveXPolar: 0.26,
      driveXPan: 0.22,
      driveYAcc: 0.28,
      driveYVel: 0.22,
      bounceAccAz: 0.0018,
      bounceAccPolar: 0.0038,
      bouncePanY: 0.006,
      shakeZ: 1.45,
      shakeX: 1.85,
      shakeY: 1.25,
      shakeBounce: 0.065,
      shakeBounceHoriz: 0.022,
      maxRotZ: 0.52,
      maxRotXOut: 0.56,
      minRotXIn: -0.18,
      maxRotY: 0.54,
      maxBounceY: 0.02,
    };

    // Compact hanging glass/ceramic/brass baubles on shorter cords: crisp higher-frequency swing & bounce
    const BAUBLE_PHYSICS: HangingPhysicsProfile = {
      idKey: 'baubleId',
      hoverKind: null,
      hoverScale: 1.0,
      defaultBaseRotX: 0,
      swingK: 92,
      dampZ: 2.55,
      swingXMult: 1.06,
      dampX: 2.85,
      twistK: 34,
      twistDamp: 2.35,
      bounceK: 172,
      bounceDamp: 4.5,
      driveZAcc: 0.26,
      driveZVel: 0.2,
      driveZPolar: 0.13,
      driveZPan: 0.15,
      driveXFlare: 4.0,
      driveXWind: 0,
      driveXPolar: 0.16,
      driveXPan: 0.13,
      driveYAcc: 0.14,
      driveYVel: 0.09,
      bounceAccAz: 0.0036,
      bounceAccPolar: 0.0072,
      bouncePanY: 0.012,
      shakeZ: 1.55,
      shakeX: 1.25,
      shakeY: 0.65,
      shakeBounce: 0.11,
      shakeBounceHoriz: 0.036,
      maxRotZ: 0.54,
      maxRotXOut: 0.44,
      minRotXIn: -0.2,
      maxRotY: 0.36,
      maxBounceY: 0.028,
    };

    const ornamentPhysics = new Map<string, HangingSwingState>();
    const polaroidPhysics = new Map<string, HangingSwingState>();
    const baublePhysics = new Map<string, HangingSwingState>();

    const createSwingState = (): HangingSwingState => ({
      rotZ: 0, vRotZ: 0, rotX: 0, vRotX: 0, rotY: 0, vRotY: 0, bounceY: 0, vBounceY: 0,
    });
    const topperSpring = createSwingState();
    const garlandSpring = createSwingState();
    const getHangingState = (map: Map<string, HangingSwingState>, id: string): HangingSwingState => {
      let state = map.get(id);
      if (!state) {
        state = createSwingState();
        map.set(id, state);
      }
      return state;
    };

    const applyShakeToHangingGroup = (
      anchor: THREE.Group | null,
      stateMap: Map<string, HangingSwingState>,
      profile: HangingPhysicsProfile,
      magX: number,
      magY: number,
      magZ: number,
      scale: number
    ) => {
      if (!anchor) return;
      for (const child of anchor.children) {
        const id = child.userData?.[profile.idKey] as string | undefined;
        if (!id) continue;
        const state = getHangingState(stateMap, id);
        const phase = (child.userData.phase as number) ?? 0;
        const outAngle = child.rotation.y;
        const cos = Math.cos(outAngle);
        const sin = Math.sin(outAngle);
        const localX = magX * cos - magZ * sin;
        const localZ = magX * sin + magZ * cos;
        const asym = Math.sin(phase * 1.7);

        state.vRotZ += (-localX * profile.shakeZ + asym * Math.abs(magY) * 0.45) * scale;
        state.vRotX += (localZ * profile.shakeX + Math.abs(magY) * 0.35) * scale;
        state.vRotY += (-localX * profile.shakeY + asym * 0.45) * scale;
        state.vBounceY +=
          (-magY * profile.shakeBounce - Math.hypot(localX, localZ) * profile.shakeBounceHoriz) * scale;
      }
    };

    const triggerAgitation = (
      impulseX = 0,
      impulseY = 1,
      impulseZ = 0,
      intensity = 1.2,
      continuous = false,
      enableHaptics = false
    ) => {
      const clamped = Math.max(0.15, Math.min(2.4, intensity));
      snowSystem.agitate(impulseX, impulseY, impulseZ, clamped, continuous);

      const physScale = (isInsideGlobeRef.current ? 0.22 : 1.0) * (continuous ? 0.35 : 0.85);
      const magX = THREE.MathUtils.clamp(impulseX, -1.8, 1.8);
      const magY = THREE.MathUtils.clamp(impulseY, -1.6, 1.6);
      const magZ = THREE.MathUtils.clamp(impulseZ, -1.5, 1.5);

      shakeSpring.vx += magX * 1.45 * clamped * physScale;
      shakeSpring.vy += magY * 0.95 * clamped * physScale;
      shakeSpring.vRotZ += -magX * 0.85 * clamped * physScale;
      shakeSpring.vRotX += magZ * 0.65 * clamped * physScale;

      // Transfer shake impulses into all hanging decorations (3D figures, Polaroids, baubles, topper, garland)
      const hangScale = (continuous ? 0.42 : 0.95) * clamped;
      applyShakeToHangingGroup(
        ornamentsAnchorRef.current,
        ornamentPhysics,
        ORNAMENT_PHYSICS,
        magX,
        magY,
        magZ,
        hangScale
      );
      applyShakeToHangingGroup(
        polaroidsAnchorRef.current,
        polaroidPhysics,
        POLAROID_PAPER_PHYSICS,
        magX,
        magY,
        magZ,
        hangScale
      );
      const builtForShake = builtTreeRef.current;
      if (builtForShake) {
        applyShakeToHangingGroup(
          builtForShake.baublesGroup,
          baublePhysics,
          BAUBLE_PHYSICS,
          magX,
          magY,
          magZ,
          hangScale
        );
      }
      topperSpring.vRotZ += magX * 1.15 * hangScale;
      topperSpring.vRotX += -magZ * 1.15 * hangScale;
      topperSpring.vRotY += -magX * 0.85 * hangScale;
      topperSpring.vBounceY += -magY * 0.055 * hangScale;

      garlandSpring.vRotZ += -magX * 0.16 * hangScale;
      garlandSpring.vRotX += magZ * 0.16 * hangScale;
      garlandSpring.vRotY += -magX * 0.22 * hangScale;
      garlandSpring.vBounceY += (-magY * 0.075 - Math.hypot(magX, magZ) * 0.025) * hangScale;

      if (enableHaptics) {
        triggerHaptic(clamped);
      }
    };

    const triggerShakeAll = (impulseX = 0, impulseY = 1, intensity = 1.3) => {
      triggerAgitation(impulseX, impulseY, 0, intensity, false, false);
    };
    triggerShakeAllRef.current = triggerShakeAll;

    // Mobile-only accelerometer & gyroscope:
    // 1. Real 3D gravity axis (turning/tilting/flipping the phone changes snow gravity direction)
    // 2. Real 3D linear inertia when shaking the phone + haptic vibration feedback
    const isIOSDevice =
      typeof navigator !== 'undefined' &&
      (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
    // iOS reports gravity directly (upright y ≈ -9.8); Android/W3C reports proper accel (upright y ≈ +9.8)
    const gravSign = isIOSDevice ? 1 : -1;

    let filteredGravX = 0;
    let filteredGravY = -9.81;
    let filteredGravZ = 0;
    let hasGravityBaseline = false;
    let lastMotionMs = 0;

    const onDeviceMotion = (e: DeviceMotionEvent) => {
      const acc = e.acceleration;
      const accG = e.accelerationIncludingGravity;
      const rot = e.rotationRate;

      let linX = 0;
      let linY = 0;
      let linZ = 0;

      if (accG && (accG.x !== null || accG.y !== null || accG.z !== null)) {
        const rawGx = (accG.x ?? 0) * gravSign;
        const rawGy = (accG.y ?? 0) * gravSign;
        const rawGz = (accG.z ?? 0) * gravSign;

        if (!hasGravityBaseline) {
          filteredGravX = rawGx;
          filteredGravY = rawGy;
          filteredGravZ = rawGz;
          hasGravityBaseline = true;
        } else {
          const alpha = 0.8;
          filteredGravX = alpha * filteredGravX + (1 - alpha) * rawGx;
          filteredGravY = alpha * filteredGravY + (1 - alpha) * rawGy;
          filteredGravZ = alpha * filteredGravZ + (1 - alpha) * rawGz;
        }

        // Rotate device gravity into current screen orientation so landscape/upside-down stay accurate
        const screenAngle =
          (typeof screen !== 'undefined' && screen.orientation?.angle) ||
          (typeof window !== 'undefined' ? (window as unknown as { orientation?: number }).orientation : 0) ||
          0;
        let screenGx = filteredGravX;
        let screenGy = filteredGravY;
        if (screenAngle === 90) {
          screenGx = -filteredGravY;
          screenGy = filteredGravX;
        } else if (screenAngle === -90 || screenAngle === 270) {
          screenGx = filteredGravY;
          screenGy = -filteredGravX;
        } else if (screenAngle === 180) {
          screenGx = -filteredGravX;
          screenGy = -filteredGravY;
        }

        const gMag = Math.hypot(screenGx, screenGy, filteredGravZ);
        if (gMag > 1.5) {
          gravityVec.targetX = screenGx / gMag;
          gravityVec.targetY = screenGy / gMag;
          gravityVec.targetZ = filteredGravZ / gMag;
        }

        if (acc && (acc.x !== null || acc.y !== null || acc.z !== null)) {
          linX = acc.x ?? 0;
          linY = acc.y ?? 0;
          linZ = acc.z ?? 0;
        } else {
          linX = rawGx - filteredGravX;
          linY = rawGy - filteredGravY;
          linZ = rawGz - filteredGravZ;
        }
      } else if (acc && (acc.x !== null || acc.y !== null || acc.z !== null)) {
        linX = acc.x ?? 0;
        linY = acc.y ?? 0;
        linZ = acc.z ?? 0;
      } else {
        return;
      }

      const linMag = Math.hypot(linX, linY, linZ);
      const rotMag = rot
        ? Math.hypot(rot.alpha ?? 0, rot.beta ?? 0, rot.gamma ?? 0)
        : 0;

      const now = performance.now();
      const motionScore = Math.max(linMag / 3.8, rotMag / 115);
      if ((linMag > 1.35 || rotMag > 50) && now - lastMotionMs > 55) {
        lastMotionMs = now;
        const intensity = THREE.MathUtils.clamp(motionScore * 1.05, 0.35, 2.2);
        const isBurst = linMag > 5.5 || rotMag > 165;
        // Fluid lags opposite to the phone's linear acceleration in all 3 axes (not always up)
        triggerAgitation(
          THREE.MathUtils.clamp(-linX * 0.28, -2.0, 2.0),
          THREE.MathUtils.clamp(-linY * 0.28, -2.0, 2.0),
          THREE.MathUtils.clamp(-linZ * 0.28, -2.0, 2.0),
          intensity,
          !isBurst,
          true
        );
      }
    };
    window.addEventListener('devicemotion', onDeviceMotion, { passive: true });

    // Soft studio reflection environment on desktop hardware GPUs (deferred so initial paint stays instant)
    let pmrem: THREE.PMREMGenerator | null = null;
    let envTex: THREE.Texture | null = null;
    let envTimerId: number | null = null;
    let disposed = false;
    if (!isMobile && !isSoftwareRenderer) {
      envTimerId = window.setTimeout(() => {
        if (disposed) return;
        void import('three/examples/jsm/environments/RoomEnvironment.js').then(({ RoomEnvironment }) => {
          if (disposed) return;
          pmrem = new THREE.PMREMGenerator(renderer);
          envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
          scene.environment = envTex;
          scene.environmentIntensity = 0.68;
        });
      }, 1200);
    }

    // Clean Dark Studio Lighting: warm golden key + cool rim following camera azimuth
    const hemi = new THREE.HemisphereLight('#e8f0f6', '#16211e', 0.94);
    scene.add(hemi);

    const lightRig = new THREE.Group();
    const keyLight = new THREE.DirectionalLight('#ffebc9', 1.75);
    keyLight.position.set(4.5, 8.0, 5.4);
    lightRig.add(keyLight);

    const fillLight = new THREE.DirectionalLight('#c5d8e6', 0.58);
    fillLight.position.set(-4.8, 3.8, 3.2);
    lightRig.add(fillLight);

    const rimLight = new THREE.DirectionalLight('#d4e6f2', 0.85);
    rimLight.position.set(-3.2, 5.6, -5.2);
    lightRig.add(rimLight);

    // Soft warm front accent light so the pedestal & golden NOEL plaque read clearly
    const plaqueLight = new THREE.PointLight('#ffe4b0', 1.45, 7.2, 1.4);
    plaqueLight.position.set(0.55, -0.2, 4.1);
    lightRig.add(plaqueLight);
    scene.add(lightRig);

    // Subtle warm golden light pool on the snow field around the gifts
    const warmPool = new THREE.PointLight('#ffca78', 1.6, 5.8, 1.5);
    warmPool.position.set(0, 1.95, 0.8);
    globeWorld.add(warmPool);

    // Blender-style on-model 3D transform gizmo for the currently selected 3D ornament
    const ornamentGizmo = createOrnamentGizmo();
    const gizmoAnchor = new THREE.Group();
    gizmoAnchor.position.y = SNOW_TERRAIN_CENTER_Y - 0.02;
    gizmoAnchor.add(ornamentGizmo.group);
    globeWorld.add(gizmoAnchor);

    type ActiveGizmoMode = GizmoPart | 'moveFree';
    interface GizmoDragState {
      kind: 'ornament' | 'polaroid';
      mode: ActiveGizmoMode;
      targetId: string;
      pointerId: number;
      pivot: THREE.Group;
      startClientX: number;
      startClientY: number;
      prevClientX: number;
      prevClientY: number;
      startHeightRatio: number;
      startAngle: number;
      startSpin: number;
      scale: number;
      currentHeightRatio: number;
      currentAngle: number;
      currentSpin: number;
      dragPlane: THREE.Plane;
      startPlaneHit: THREE.Vector3;
      coneOffsetHeight: number;
      coneOffsetAngle: number;
      hasConeOffset: boolean;
      moved: boolean;
    }

    const ORNAMENT_MIN_SCALE = 0.65;
    const ORNAMENT_MAX_SCALE = 1.6;

    interface PinchScaleState {
      ornamentId: string;
      pivot: THREE.Group;
      heightRatio: number;
      angle: number;
      spin: number;
      startDistance: number;
      startScale: number;
      currentScale: number;
      moved: boolean;
    }

    interface WheelScaleSession {
      ornamentId: string;
      pivot: THREE.Group;
      heightRatio: number;
      angle: number;
      spin: number;
      currentScale: number;
      commitTimer: number | null;
    }

    interface GestureScaleState {
      ornamentId: string;
      pivot: THREE.Group;
      heightRatio: number;
      angle: number;
      spin: number;
      startScale: number;
      currentScale: number;
      moved: boolean;
    }

    let hoveredGizmoPart: GizmoPart | null = null;
    let activeGizmoDrag: GizmoDragState | null = null;
    const activeTouchPointers = new Map<number, { x: number; y: number }>();
    let activePinchScale: PinchScaleState | null = null;
    let pinchHoldingControls = false;
    let wheelScaleSession: WheelScaleSession | null = null;
    let activeGestureScale: GestureScaleState | null = null;
    const gizmoRaycaster = new THREE.Raycaster();
    const gizmoNdc = new THREE.Vector2();
    const tmpGizmoHit = new THREE.Vector3();
    const tmpGizmoWorld0 = new THREE.Vector3();
    const tmpGizmoWorld1 = new THREE.Vector3();
    const tmpGizmoQuat = new THREE.Quaternion();
    const tmpGizmoAxisX = new THREE.Vector3();
    const tmpHudWorld = new THREE.Vector3();

    const findOrnamentPivotById = (id: string | null): THREE.Group | null => {
      if (!id) return null;
      for (let i = 0; i < ornamentsAnchor.children.length; i++) {
        const child = ornamentsAnchor.children[i];
        if (!child.userData?.isInstancedBatch && child.userData?.ornamentId === id) {
          return child as THREE.Group;
        }
      }
      return null;
    };

    const findPolaroidPivotById = (id: string | null): THREE.Group | null => {
      if (!id) return null;
      for (let i = 0; i < polaroidsAnchor.children.length; i++) {
        const child = polaroidsAnchor.children[i];
        if (child.userData?.polaroidId === id) {
          return child as THREE.Group;
        }
      }
      return null;
    };

    const findSelectedOrnamentPivot = (): THREE.Group | null => {
      return findOrnamentPivotById(selectedOrnamentIdRef.current);
    };

    const findSelectedPolaroidPivot = (): THREE.Group | null => {
      return findPolaroidPivotById(selectedPolaroidIdRef.current);
    };

    const findSelectedGizmoTarget = (): {
      kind: 'ornament' | 'polaroid';
      id: string;
      pivot: THREE.Group;
      heightRatio: number;
      angle: number;
      spin: number;
      scale: number;
    } | null => {
      const ornId = selectedOrnamentIdRef.current;
      if (ornId) {
        const pivot = findOrnamentPivotById(ornId);
        const ornament = callbacksRef.current.customOrnaments.find((o) => o.id === ornId);
        if (pivot && ornament) {
          return {
            kind: 'ornament',
            id: ornId,
            pivot,
            heightRatio: ornament.heightRatio,
            angle: ornament.angle,
            spin: ornament.spin,
            scale: ornament.scale,
          };
        }
      }
      const polId = selectedPolaroidIdRef.current;
      if (polId) {
        const pivot = findPolaroidPivotById(polId);
        const photo = callbacksRef.current.polaroids.find((p) => p.id === polId);
        if (pivot && photo) {
          return {
            kind: 'polaroid',
            id: polId,
            pivot,
            heightRatio: photo.heightRatio,
            angle: photo.angle,
            spin: photo.spin ?? 0,
            scale: photo.scale,
          };
        }
      }
      return null;
    };

    const pickGizmoPart = (raycaster: THREE.Raycaster): GizmoPart | null => {
      if (!ornamentGizmo.group.visible) return null;
      const hits = raycaster.intersectObjects(ornamentGizmo.hitTargets, false);
      if (hits.length > 0) {
        return (hits[0].object.userData?.gizmoPart as GizmoPart | undefined) ?? null;
      }
      return null;
    };

    const getGizmoCursor = (mode: ActiveGizmoMode, dragging: boolean): string => {
      if (mode === 'moveY') return 'ns-resize';
      if (mode === 'moveAngle') return 'ew-resize';
      if (mode === 'rotate') return dragging ? 'grabbing' : 'ew-resize';
      return dragging ? 'grabbing' : 'move';
    };

    const updateGizmoReadout = (text: string | null) => {
      const el = gizmoReadoutRef.current;
      if (!el) return;
      if (text) {
        el.textContent = text;
        el.style.display = 'inline-flex';
      } else {
        el.style.display = 'none';
      }
    };

    const formatAngleDeg = (rad: number) => `${Math.round(((rad * 180) / Math.PI + 360) % 360)}°`;

    // Track normalized pointer coordinates for desktop-only mouse agitation and cursor feedback
    const hoverRaycaster = new THREE.Raycaster();
    const hoverNdc = new THREE.Vector2();
    const tmpSphere = new THREE.Sphere();
    const tmpSphereHit = new THREE.Vector3();
    const tmpBestHit = new THREE.Vector3();
    const tmpNudgeInvQuat = new THREE.Quaternion();
    const tmpNudgeCenter = new THREE.Vector3();
    const tmpNudgeDir = new THREE.Vector3();
    const tmpNudgeOffset = new THREE.Vector3();
    let lastHoverCheckMs = 0;

    // Fast analytical sphere-ray test for custom 3D ornaments (avoids raycasting 1M+ GLB triangles)
    const pickOrnamentHitByRay = (
      ray: THREE.Ray
    ): { id: string; pivot: THREE.Group; hitPoint: THREE.Vector3 } | null => {
      let bestId: string | null = null;
      let bestPivot: THREE.Group | null = null;
      let bestDistSq = Infinity;
      for (let i = 0; i < ornamentsAnchor.children.length; i++) {
        const pivot = ornamentsAnchor.children[i];
        if (pivot.userData?.isInstancedBatch) continue;
        const oid = pivot.userData?.ornamentId as string | undefined;
        if (!oid) continue;
        const scale = pivot.scale.x || 1;
        tmpSphere.center.set(0, -0.2, 0).applyMatrix4(pivot.matrixWorld);
        tmpSphere.radius = 0.19 * scale;
        if (ray.intersectSphere(tmpSphere, tmpSphereHit)) {
          const dSq = ray.origin.distanceToSquared(tmpSphereHit);
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestId = oid;
            bestPivot = pivot as THREE.Group;
            tmpBestHit.copy(tmpSphereHit);
          }
        }
      }
      return bestId && bestPivot ? { id: bestId, pivot: bestPivot, hitPoint: tmpBestHit.clone() } : null;
    };

    const pickOrnamentByRay = (ray: THREE.Ray): string | null => {
      return pickOrnamentHitByRay(ray)?.id ?? null;
    };

    // Tactile single-tap poke impulse: moves the hanging 3D figure naturally as if touched by a finger
    const nudgeOrnament = (pivot: THREE.Group, ray: THREE.Ray, hitPoint: THREE.Vector3, strength = 1.0) => {
      const oid = pivot.userData?.ornamentId as string | undefined;
      if (!oid) return;
      const state = getHangingState(ornamentPhysics, oid);
      pivot.updateWorldMatrix(true, false);
      pivot.getWorldQuaternion(tmpNudgeInvQuat).invert();

      const scale = pivot.scale.x || 1;
      const radius = Math.max(0.08, 0.19 * scale);
      tmpNudgeCenter.set(0, -0.2, 0).applyMatrix4(pivot.matrixWorld);

      tmpNudgeDir.copy(ray.direction).applyQuaternion(tmpNudgeInvQuat).normalize();
      tmpNudgeOffset.copy(hitPoint).sub(tmpNudgeCenter).applyQuaternion(tmpNudgeInvQuat);

      const normX = THREE.MathUtils.clamp(tmpNudgeOffset.x / radius, -1, 1);
      const normY = THREE.MathUtils.clamp(tmpNudgeOffset.y / radius, -1, 1);
      const phase = (pivot.userData.phase as number) ?? 0;
      const sideBias = Math.abs(normX) > 0.16 ? normX : (Math.sin(phase * 3.1 + performance.now() * 0.01) >= 0 ? 0.24 : -0.24);

      // Push along ray direction: inward (-Z) rocks +rotX, sideways (+X) rocks +rotZ
      const inwardPush = -tmpNudgeDir.z;
      const sidePush = tmpNudgeDir.x;

      state.vRotX += (inwardPush * 2.85 + (0.35 - normY * 0.45)) * strength;
      state.vRotZ += (sidePush * 2.4 - sideBias * 1.45) * strength;
      // Off-center touch creates torsional spin around the hanging cord
      state.vRotY += (-sideBias * inwardPush * 2.9 + sidePush * 0.8) * strength;
      // Crisp subtle bounce on the branch hook
      state.vBounceY += (-0.095 + tmpNudgeDir.y * 0.04) * strength;
    };

    const DOUBLE_TAP_MS = 380;
    const DOUBLE_TAP_MAX_DIST = 28;
    let lastOrnamentTap: { id: string; time: number; x: number; y: number } | null = null;

    let isPointerDown = false;
    let activePointerType = 'mouse';
    let pointerDownPos = { x: 0, y: 0 };
    let isPointerOverCanvas = false;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let isPanModifierDown = false;
    let dragMode: 'orbit' | 'pan' | 'dolly' | null = null;
    let dragMovedPastThreshold = false;
    let lastCursor = '';

    const setCanvasCursor = (cursor: string) => {
      if (lastCursor === cursor) return;
      lastCursor = cursor;
      renderer.domElement.style.cursor = cursor;
    };

    const getIdleCursor = () => {
      if (transitionRef.current.active || focusedPolaroidIdRef.current !== null) {
        return 'default';
      }
      return isPanModifierDown ? 'move' : 'grab';
    };

    const getDragCursor = (mode: 'orbit' | 'pan' | 'dolly') => {
      if (mode === 'pan') return 'move';
      if (mode === 'dolly') return 'ns-resize';
      return 'grabbing';
    };

    const clearHoverAndSetIdleCursor = () => {
      hoveredIdRef.current = null;
      setCanvasCursor(getIdleCursor());
    };

    const updateHoverAndCursor = (clientX: number, clientY: number, force = false) => {
      if (transitionRef.current.active || focusedPolaroidIdRef.current !== null) {
        hoveredIdRef.current = null;
        setCanvasCursor('default');
        return;
      }

      const now = performance.now();
      if (!force && now - lastHoverCheckMs < 28) return;
      lastHoverCheckMs = now;

      const rect = renderer.domElement.getBoundingClientRect();
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        isPointerOverCanvas = false;
        clearHoverAndSetIdleCursor();
        return;
      }

      hoverNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      hoverRaycaster.setFromCamera(hoverNdc, camera);

      // Outside the snow globe: hovering the glass dome invites clicking to dive inside.
      // Presents and Polaroids are only interactive once inside the globe.
      if (!isInsideGlobeRef.current) {
        const globeHits = hoverRaycaster.intersectObject(snowGlobe.hitMesh, false);
        if (globeHits.length > 0) {
          hoveredIdRef.current = { kind: 'globe', id: 'globe' };
          setCanvasCursor('zoom-in');
          return;
        }
        hoveredIdRef.current = null;
        setCanvasCursor(getIdleCursor());
        return;
      }

      // Priority: on-model 3D gizmo handles for the selected ornament or Polaroid
      const gPart = pickGizmoPart(hoverRaycaster);
      if (gPart) {
        hoveredGizmoPart = gPart;
        hoveredIdRef.current = null;
        setCanvasCursor(getGizmoCursor(gPart, false));
        return;
      }
      hoveredGizmoPart = null;

      if (polaroidsAnchor.children.length > 0) {
        const pHits = hoverRaycaster.intersectObjects(polaroidsAnchor.children, true);
        if (pHits.length > 0) {
          const pid = pHits[0].object.userData?.polaroidId as string | undefined;
          if (pid) {
            hoveredIdRef.current = { kind: 'polaroid', id: pid };
            setCanvasCursor(pid === selectedPolaroidIdRef.current ? 'move' : 'pointer');
            return;
          }
        }
      }

      const hitOid = pickOrnamentByRay(hoverRaycaster.ray);
      if (hitOid) {
        hoveredIdRef.current = { kind: 'ornament', id: hitOid };
        setCanvasCursor(hitOid === selectedOrnamentIdRef.current ? 'move' : 'pointer');
        return;
      }

      const gHits = hoverRaycaster.intersectObjects(giftHitMeshesRef.current, false);
      if (gHits.length > 0) {
        const gid = gHits[0].object.userData?.giftId as string | undefined;
        if (gid) {
          hoveredIdRef.current = { kind: 'gift', id: gid };
          setCanvasCursor('pointer');
          return;
        }
      }

      hoveredIdRef.current = null;
      setCanvasCursor(getIdleCursor());
    };

    const syncCursor = () => {
      if (isPointerDown && dragMode !== null && activePointerType !== 'touch') {
        if (dragMovedPastThreshold || hoveredIdRef.current === null || dragMode === 'dolly') {
          setCanvasCursor(getDragCursor(dragMode));
        }
        return;
      }
      if (transitionRef.current.active || focusedPolaroidIdRef.current !== null) {
        hoveredIdRef.current = null;
        setCanvasCursor('default');
        return;
      }
      if (isPointerOverCanvas) {
        updateHoverAndCursor(lastPointerX, lastPointerY, true);
      } else {
        setCanvasCursor(getIdleCursor());
      }
    };
    syncCursorRef.current = syncCursor;
    setCanvasCursor(getIdleCursor());

    // Desktop-only mouse/pen agitation: brisk mouse drag/shake stirs snow from the ground
    let prevDragX: number | null = null;
    let prevDragY: number | null = null;
    let prevDragMs = 0;
    let lastDirX = 0;
    let lastDirY = 0;
    let reversalCount = 0;
    let reversalWindowStart = 0;
    let lastDragAgitationMs = 0;

    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const dragImpulse = new THREE.Vector3();

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      isPanModifierDown = e.shiftKey || e.ctrlKey || e.metaKey;

      if (e.pointerType === 'touch' && activeTouchPointers.has(e.pointerId)) {
        activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }

      if (activePinchScale) {
        if (activeTouchPointers.size >= 2) {
          const pts = Array.from(activeTouchPointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const ratio = dist / Math.max(12, activePinchScale.startDistance);
          const nextScale = THREE.MathUtils.clamp(
            activePinchScale.startScale * ratio,
            ORNAMENT_MIN_SCALE,
            ORNAMENT_MAX_SCALE
          );
          if (Math.abs(nextScale - activePinchScale.currentScale) > 0.002) {
            activePinchScale.moved = true;
          }
          activePinchScale.currentScale = nextScale;
          applyOrnamentTransformRef.current?.(
            activePinchScale.pivot,
            activePinchScale.heightRatio,
            activePinchScale.angle,
            activePinchScale.spin,
            nextScale
          );
          updateOrnamentInstancesRef.current?.();
          ornamentGizmo.syncToPivot(activePinchScale.pivot, activePinchScale.spin);
          updateGizmoReadout(`${Math.round(nextScale * 100)}%`);
        }
        return;
      }

      if (activeGizmoDrag) {
        const drag = activeGizmoDrag;
        const rect = renderer.domElement.getBoundingClientRect();
        gizmoNdc.set(
          ((e.clientX - rect.left) / rect.width) * 2 - 1,
          -((e.clientY - rect.top) / rect.height) * 2 + 1
        );
        gizmoRaycaster.setFromCamera(gizmoNdc, camera);

        if (!drag.moved && Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) > 2) {
          drag.moved = true;
        }

        const dx = e.clientX - drag.prevClientX;
        const dy = e.clientY - drag.prevClientY;

        if (drag.mode === 'moveY') {
          if (gizmoRaycaster.ray.intersectPlane(drag.dragPlane, tmpGizmoHit)) {
            const deltaY = tmpGizmoHit.y - drag.startPlaneHit.y;
            drag.currentHeightRatio = THREE.MathUtils.clamp(
              drag.startHeightRatio + deltaY / TREE_HEIGHT,
              0.14,
              0.84
            );
          }
          updateGizmoReadout(`${Math.round(drag.currentHeightRatio * 100)}%`);
        } else if (drag.mode === 'moveAngle') {
          drag.pivot.updateWorldMatrix(true, false);
          drag.pivot.getWorldPosition(tmpGizmoWorld0);
          drag.pivot.getWorldQuaternion(tmpGizmoQuat);
          tmpGizmoAxisX.set(1, 0, 0).applyQuaternion(tmpGizmoQuat).normalize();
          tmpGizmoWorld1.copy(tmpGizmoWorld0).addScaledVector(tmpGizmoAxisX, 0.2);

          tmpGizmoWorld0.project(camera);
          tmpGizmoWorld1.project(camera);
          const ax = (tmpGizmoWorld1.x - tmpGizmoWorld0.x) * rect.width * 0.5;
          const ay = -(tmpGizmoWorld1.y - tmpGizmoWorld0.y) * rect.height * 0.5;
          const axisLen = Math.hypot(ax, ay);

          if (axisLen > 2) {
            const projPx = (dx * ax + dy * ay) / axisLen;
            const worldStep = (projPx / axisLen) * 0.2;
            const hangR = Math.max(0.24, Math.hypot(drag.pivot.position.x, drag.pivot.position.z));
            // Local +X points in the -angle direction
            drag.currentAngle = wrapAngleRad(drag.currentAngle - worldStep / hangR);
          } else {
            drag.currentAngle = wrapAngleRad(drag.currentAngle - dx * 0.012);
          }
          updateGizmoReadout(formatAngleDeg(drag.currentAngle));
        } else if (drag.mode === 'rotate') {
          drag.currentSpin = wrapAngleRad(drag.currentSpin + dx * 0.018);
          updateGizmoReadout(formatAngleDeg(drag.currentSpin));
        } else if (drag.mode === 'moveFree') {
          const hitMesh = builtTreeRef.current?.hitMesh;
          const coneHits = hitMesh ? gizmoRaycaster.intersectObject(hitMesh, false) : [];
          if (coneHits.length > 0) {
            const localPt = coneHits[0].point.clone();
            treeAnchorRef.current?.worldToLocal(localPt);
            const coords = worldPointToTreeCoords(localPt);
            if (!drag.hasConeOffset) {
              drag.coneOffsetHeight = drag.startHeightRatio - coords.heightRatio;
              drag.coneOffsetAngle = wrapAngleRad(drag.startAngle - coords.angle);
              drag.hasConeOffset = true;
            }
            drag.currentHeightRatio = THREE.MathUtils.clamp(
              coords.heightRatio + drag.coneOffsetHeight,
              0.14,
              0.84
            );
            drag.currentAngle = wrapAngleRad(coords.angle + drag.coneOffsetAngle);
          } else {
            // Smooth fallback when pointer drifts slightly past the tree silhouette edge
            if (gizmoRaycaster.ray.intersectPlane(drag.dragPlane, tmpGizmoHit)) {
              const deltaY = tmpGizmoHit.y - drag.startPlaneHit.y;
              drag.currentHeightRatio = THREE.MathUtils.clamp(
                drag.startHeightRatio + deltaY / TREE_HEIGHT,
                0.14,
                0.84
              );
            }
            drag.currentAngle = wrapAngleRad(drag.currentAngle - dx * 0.01);
          }
          updateGizmoReadout(
            `${Math.round(drag.currentHeightRatio * 100)}% · ${formatAngleDeg(drag.currentAngle)}`
          );
        }

        drag.prevClientX = e.clientX;
        drag.prevClientY = e.clientY;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;

        if (drag.kind === 'ornament') {
          applyOrnamentTransformRef.current?.(
            drag.pivot,
            drag.currentHeightRatio,
            drag.currentAngle,
            drag.currentSpin,
            drag.scale
          );
          updateOrnamentInstancesRef.current?.();
        } else {
          applyPolaroidTransformRef.current?.(
            drag.pivot,
            drag.currentHeightRatio,
            drag.currentAngle,
            drag.currentSpin,
            drag.scale
          );
        }
        ornamentGizmo.syncToPivot(drag.pivot, drag.currentSpin);
        setCanvasCursor(getGizmoCursor(drag.mode, true));
        return;
      }

      if (isPointerDown && activePointerType !== 'touch' && e.pointerType !== 'touch') {
        if (!dragMovedPastThreshold && Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 4) {
          dragMovedPastThreshold = true;
          if (dragMode !== null) {
            setCanvasCursor(getDragCursor(dragMode));
          }
        }
        if (prevDragX !== null && prevDragY !== null) {
          const dx = e.clientX - prevDragX;
          const dy = e.clientY - prevDragY;
          const dtMs = Math.max(1, now - prevDragMs);
          const dist = Math.hypot(dx, dy);
          const speed = dist / dtMs;

          if (now - reversalWindowStart > 460) {
            reversalCount = 0;
            reversalWindowStart = now;
          }

          const dirX = Math.abs(dx) > 6 ? Math.sign(dx) : 0;
          const dirY = Math.abs(dy) > 6 ? Math.sign(dy) : 0;
          if (
            (dirX !== 0 && lastDirX !== 0 && dirX !== lastDirX) ||
            (dirY !== 0 && lastDirY !== 0 && dirY !== lastDirY)
          ) {
            if (reversalCount === 0) reversalWindowStart = now;
            reversalCount += 1;
          }
          if (dirX !== 0) lastDirX = dirX;
          if (dirY !== 0) lastDirY = dirY;

          const isAgitating = reversalCount >= 1 && speed > 0.18 && dist > 4;
          const isBriskMove = speed > 0.36 && dist > 6;

          if ((isAgitating || isBriskMove) && now - lastDragAgitationMs > 48) {
            lastDragAgitationMs = now;
            const isVigorousShake = reversalCount >= 2 && speed > 0.42;
            if (isVigorousShake) reversalCount = 0;

            const intensity = THREE.MathUtils.clamp(
              speed * (isVigorousShake ? 1.15 : 0.72) + (isAgitating ? 0.32 : 0),
              0.28,
              2.1
            );

            // Map 2D mouse motion to true 3D camera-relative direction (left/right/up/down naturally)
            camera.matrixWorld.extractBasis(camRight, camUp, dragImpulse);
            dragImpulse
              .set(0, 0, 0)
              .addScaledVector(camRight, dx * 0.048)
              .addScaledVector(camUp, -dy * 0.048);

            const impulseX = THREE.MathUtils.clamp(dragImpulse.x, -2.0, 2.0);
            const impulseY = THREE.MathUtils.clamp(dragImpulse.y, -1.8, 1.8);
            const impulseZ = THREE.MathUtils.clamp(dragImpulse.z, -1.8, 1.8);

            triggerAgitation(impulseX, impulseY, impulseZ, intensity, !isVigorousShake, false);
          }
        }
        prevDragX = e.clientX;
        prevDragY = e.clientY;
        prevDragMs = now;
        lastPointerX = e.clientX;
        lastPointerY = e.clientY;
        isPointerOverCanvas = e.target === renderer.domElement;
        return;
      }

      if (isPointerDown) return;

      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      if (e.target !== renderer.domElement) {
        isPointerOverCanvas = false;
        clearHoverAndSetIdleCursor();
        return;
      }
      isPointerOverCanvas = true;
      updateHoverAndCursor(e.clientX, e.clientY, false);
    };
    const onPointerLeaveCanvas = () => {
      isPointerOverCanvas = false;
      if (!isPointerDown) {
        clearHoverAndSetIdleCursor();
      }
    };
    const onModifierKeyChange = (e: KeyboardEvent) => {
      const next = e.shiftKey || e.ctrlKey || e.metaKey;
      if (next === isPanModifierDown) return;
      isPanModifierDown = next;
      if (!isPointerDown) {
        syncCursor();
      }
    };
    const onWindowBlur = () => {
      if (!isPanModifierDown && !isPointerDown) return;
      isPanModifierDown = false;
      if (!isPointerDown) {
        syncCursor();
      }
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    renderer.domElement.addEventListener('pointerleave', onPointerLeaveCanvas, { passive: true });
    window.addEventListener('keydown', onModifierKeyChange, { passive: true });
    window.addEventListener('keyup', onModifierKeyChange, { passive: true });
    window.addEventListener('blur', onWindowBlur, { passive: true });

    // Subtle sunlit floating dust motes inside the globe
    const moteCount = 40;
    const motePositions = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      const a = (i / moteCount) * Math.PI * 2 * 3.1;
      const rad = 0.8 + (i % 6) * 0.25;
      motePositions[i * 3] = Math.cos(a) * rad;
      motePositions[i * 3 + 1] = 1.15 + ((i * 0.31) % 3.1);
      motePositions[i * 3 + 2] = Math.sin(a) * rad;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: '#d8b774',
      size: 0.03,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    globeWorld.add(motes);

    // Anchors inside the snow globe (tree & polaroids nestled into the central snow clearing)
    const treeAnchor = new THREE.Group();
    treeAnchor.position.y = SNOW_TERRAIN_CENTER_Y - 0.02;
    const polaroidsAnchor = new THREE.Group();
    polaroidsAnchor.position.y = SNOW_TERRAIN_CENTER_Y - 0.02;
    const ornamentsAnchor = new THREE.Group();
    ornamentsAnchor.position.y = SNOW_TERRAIN_CENTER_Y - 0.02;
    const giftsAnchor = new THREE.Group();
    globeWorld.add(treeAnchor, polaroidsAnchor, ornamentsAnchor, giftsAnchor);
    treeAnchorRef.current = treeAnchor;
    polaroidsAnchorRef.current = polaroidsAnchor;
    ornamentsAnchorRef.current = ornamentsAnchor;
    giftsAnchorRef.current = giftsAnchor;

    // OrbitControls — zoom to cursor & free screen-space panning around objects
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.screenSpacePanning = true;
    controls.panSpeed = 0.85;
    controls.zoomToCursor = true;
    controls.minDistance = 1.15;
    controls.maxDistance = 26.0;
    controls.minPolarAngle = Math.PI * 0.08;
    controls.maxPolarAngle = Math.PI * 0.53;
    controls.target.set(0, startInside ? 2.12 : aspect < 0.75 ? 1.66 : 1.62, 0);
    controls.autoRotate = autoRotateRef.current;
    controls.autoRotateSpeed = 0.45;
    controls.update();
    controlsRef.current = controls;

    // Track user-driven orbit/pan movement so hanging 3D figures react only when the user moves the tree
    let isUserOrbiting = false;
    let userGlideRemaining = 0;
    const onControlsStart = () => {
      isUserOrbiting = true;
      userGlideRemaining = 0;
    };
    const onControlsEnd = () => {
      isUserOrbiting = false;
      userGlideRemaining = 0.7;
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('end', onControlsEnd);

    const finishPinchScale = () => {
      if (!activePinchScale) return false;
      const pinch = activePinchScale;
      activePinchScale = null;
      updateGizmoReadout(null);
      if (pinch.moved) {
        callbacksRef.current.onUpdateOrnament?.(pinch.ornamentId, {
          scale: Number(pinch.currentScale.toFixed(2)),
        });
      }
      return true;
    };

    const flushWheelScaleSession = () => {
      if (!wheelScaleSession) return;
      const session = wheelScaleSession;
      wheelScaleSession = null;
      if (session.commitTimer !== null) {
        window.clearTimeout(session.commitTimer);
      }
      updateGizmoReadout(null);
      callbacksRef.current.onUpdateOrnament?.(session.ornamentId, {
        scale: Number(session.currentScale.toFixed(2)),
      });
    };

    // Capture-phase gizmo, pinch-to-scale & selected-ornament drag interceptor (runs before OrbitControls)
    const onGizmoPointerDownCapture = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        activeTouchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (activePinchScale) {
          e.stopImmediatePropagation();
          e.preventDefault();
          return;
        }

        if (
          activeTouchPointers.size === 2 &&
          isInsideGlobeRef.current &&
          !transitionRef.current.active &&
          focusedPolaroidIdRef.current === null &&
          selectedOrnamentIdRef.current !== null
        ) {
          if (activeGizmoDrag) {
            finishGizmoDrag();
          }
          if (wheelScaleSession) {
            flushWheelScaleSession();
          }
          const selId = selectedOrnamentIdRef.current;
          const pivot = findSelectedOrnamentPivot();
          const ornament = callbacksRef.current.customOrnaments.find((o) => o.id === selId);
          if (pivot && ornament) {
            const pts = Array.from(activeTouchPointers.values());
            const startDistance = Math.max(12, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
            activePinchScale = {
              ornamentId: selId,
              pivot,
              heightRatio: ornament.heightRatio,
              angle: ornament.angle,
              spin: ornament.spin,
              startDistance,
              startScale: ornament.scale,
              currentScale: ornament.scale,
              moved: false,
            };
            pinchHoldingControls = true;
            controls.enabled = false;
            e.stopImmediatePropagation();
            e.preventDefault();
            window.getSelection()?.removeAllRanges();
            updateGizmoReadout(`${Math.round(ornament.scale * 100)}%`);
            return;
          }
        }
      }

      if (e.button !== 0 && e.pointerType !== 'touch') return;
      if (!isInsideGlobeRef.current || transitionRef.current.active || focusedPolaroidIdRef.current !== null) return;
      const target = findSelectedGizmoTarget();
      if (!target) return;
      const { pivot } = target;

      const rect = renderer.domElement.getBoundingClientRect();
      gizmoNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      gizmoRaycaster.setFromCamera(gizmoNdc, camera);

      let mode: ActiveGizmoMode | null = pickGizmoPart(gizmoRaycaster);
      if (!mode) {
        if (target.kind === 'ornament') {
          const hitOid = pickOrnamentByRay(gizmoRaycaster.ray);
          if (hitOid === target.id) {
            mode = 'moveFree';
          }
        } else {
          const pHits = gizmoRaycaster.intersectObjects(pivot.children, true);
          if (pHits.some((h) => h.object.userData?.polaroidId === target.id)) {
            mode = 'moveFree';
          }
        }
      }
      if (!mode) return;

      // Prevent OrbitControls from hijacking this pointer interaction
      e.stopImmediatePropagation();
      e.preventDefault();
      window.getSelection()?.removeAllRanges();
      try {
        renderer.domElement.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointerId cannot be captured
      }
      controls.enabled = false;

      pivot.updateWorldMatrix(true, false);
      const startWorld = new THREE.Vector3();
      pivot.getWorldPosition(startWorld);
      const planeNormal = camera.position.clone().sub(startWorld);
      planeNormal.y = 0;
      if (planeNormal.lengthSq() < 1e-5) {
        planeNormal.set(0, 0, 1);
      } else {
        planeNormal.normalize();
      }
      const dragPlane = new THREE.Plane().setFromNormalAndCoplanarPoint(planeNormal, startWorld);
      const startPlaneHit = new THREE.Vector3();
      if (!gizmoRaycaster.ray.intersectPlane(dragPlane, startPlaneHit)) {
        startPlaneHit.copy(startWorld);
      }

      let coneOffsetHeight = 0;
      let coneOffsetAngle = 0;
      let hasConeOffset = false;
      if (mode === 'moveFree' && builtTreeRef.current?.hitMesh) {
        const coneHits = gizmoRaycaster.intersectObject(builtTreeRef.current.hitMesh, false);
        if (coneHits.length > 0) {
          const localPt = coneHits[0].point.clone();
          treeAnchorRef.current?.worldToLocal(localPt);
          const coords = worldPointToTreeCoords(localPt);
          coneOffsetHeight = target.heightRatio - coords.heightRatio;
          coneOffsetAngle = wrapAngleRad(target.angle - coords.angle);
          hasConeOffset = true;
        }
      }

      if (wheelScaleSession) {
        flushWheelScaleSession();
      }

      activeGizmoDrag = {
        kind: target.kind,
        mode,
        targetId: target.id,
        pointerId: e.pointerId,
        pivot,
        startClientX: e.clientX,
        startClientY: e.clientY,
        prevClientX: e.clientX,
        prevClientY: e.clientY,
        startHeightRatio: target.heightRatio,
        startAngle: target.angle,
        startSpin: target.spin,
        scale: target.scale,
        currentHeightRatio: target.heightRatio,
        currentAngle: target.angle,
        currentSpin: target.spin,
        dragPlane,
        startPlaneHit,
        coneOffsetHeight,
        coneOffsetAngle,
        hasConeOffset,
        moved: false,
      };
      setCanvasCursor(getGizmoCursor(mode, true));
    };

    const finishGizmoDrag = () => {
      if (!activeGizmoDrag) return false;
      const drag = activeGizmoDrag;
      activeGizmoDrag = null;
      try {
        if (renderer.domElement.hasPointerCapture(drag.pointerId)) {
          renderer.domElement.releasePointerCapture(drag.pointerId);
        }
      } catch {
        // Ignore if pointer capture was already released
      }
      controls.enabled =
        !transitionRef.current.active &&
        focusedPolaroidIdRef.current === null &&
        activePinchScale === null &&
        !pinchHoldingControls;
      updateGizmoReadout(null);
      if (drag.moved) {
        const patch = {
          heightRatio: Number(drag.currentHeightRatio.toFixed(3)),
          angle: Number(drag.currentAngle.toFixed(4)),
          spin: Number(drag.currentSpin.toFixed(4)),
        };
        if (drag.kind === 'ornament') {
          callbacksRef.current.onUpdateOrnament?.(drag.targetId, patch);
        } else {
          callbacksRef.current.onUpdatePolaroid?.(drag.targetId, patch);
        }
      }
      syncCursor();
      return true;
    };

    // Click detection (distinguish click vs orbit drag)
    const onPointerDown = (e: PointerEvent) => {
      isPointerDown = true;
      activePointerType = e.pointerType || 'mouse';
      if (e.pointerType === 'touch') {
        window.getSelection()?.removeAllRanges();
      }
      isPanModifierDown = e.shiftKey || e.ctrlKey || e.metaKey;
      isPointerOverCanvas = true;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      pointerDownPos = { x: e.clientX, y: e.clientY };
      prevDragX = e.clientX;
      prevDragY = e.clientY;
      prevDragMs = performance.now();
      lastDirX = 0;
      lastDirY = 0;
      reversalCount = 0;
      dragMovedPastThreshold = false;
      if (e.button === 1) {
        dragMode = 'dolly';
      } else if (e.button === 2 || (e.button === 0 && isPanModifierDown)) {
        dragMode = 'pan';
      } else if (e.button === 0) {
        dragMode = 'orbit';
      } else {
        dragMode = null;
      }
      if (e.pointerType !== 'touch' && !transitionRef.current.active && focusedPolaroidIdRef.current === null) {
        if (dragMode === 'dolly' || (dragMode === 'pan' && e.button === 2)) {
          setCanvasCursor(getDragCursor(dragMode));
        } else if (dragMode !== null && hoveredIdRef.current === null) {
          setCanvasCursor(getDragCursor(dragMode));
        }
      }
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        activeTouchPointers.delete(e.pointerId);
        if (activePinchScale && activeTouchPointers.size < 2) {
          finishPinchScale();
        }
        if (pinchHoldingControls) {
          if (activeTouchPointers.size === 0) {
            pinchHoldingControls = false;
            controls.enabled = !transitionRef.current.active && focusedPolaroidIdRef.current === null;
          }
          isPointerDown = false;
          dragMode = null;
          dragMovedPastThreshold = false;
          return;
        }
      }
      if (finishGizmoDrag()) {
        return;
      }
      isPointerDown = false;
      dragMode = null;
      dragMovedPastThreshold = false;
      isPanModifierDown = e.shiftKey || e.ctrlKey || e.metaKey;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      isPointerOverCanvas = e.target === renderer.domElement;
      prevDragX = null;
      prevDragY = null;
      if (e.button !== 0 || transitionRef.current.active) {
        syncCursor();
        return;
      }

      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      const tapMaxDist = e.pointerType === 'touch' ? 12 : 6;
      syncCursor();
      if (dist > tapMaxDist) {
        lastOrnamentTap = null;
        return;
      }

      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      const raycaster = new THREE.Raycaster();
      raycaster.setFromCamera(ndc, camera);

      // Outside the snow globe: clicking the globe smoothly zooms in so you can inspect the presents
      if (!isInsideGlobeRef.current) {
        lastOrnamentTap = null;
        setPendingEditOrnamentId(null);
        const globeHits = raycaster.intersectObject(snowGlobe.hitMesh, false);
        if (globeHits.length > 0) {
          callbacksRef.current.onEnterGlobe();
        } else {
          callbacksRef.current.onClearSelection?.();
        }
        return;
      }

      // Inside the snow globe: Priority 1 Polaroids, Priority 2 Custom 3D Ornaments, Priority 3 Gifts
      if (polaroidsAnchor.children.length > 0) {
        const pHits = raycaster.intersectObjects(polaroidsAnchor.children, true);
        if (pHits.length > 0) {
          const hitObj = pHits[0].object;
          const pid = hitObj.userData?.polaroidId as string | undefined;
          if (pid) {
            lastOrnamentTap = null;
            setPendingEditOrnamentId(null);
            callbacksRef.current.onSelectPolaroid(pid);
            return;
          }
        }
      }

      const clickedOrnamentHit = pickOrnamentHitByRay(raycaster.ray);
      if (clickedOrnamentHit) {
        const { id: clickedOid, pivot, hitPoint } = clickedOrnamentHit;
        const now = performance.now();
        const isDoubleTap =
          lastOrnamentTap !== null &&
          lastOrnamentTap.id === clickedOid &&
          now - lastOrnamentTap.time <= DOUBLE_TAP_MS &&
          Math.hypot(e.clientX - lastOrnamentTap.x, e.clientY - lastOrnamentTap.y) <= DOUBLE_TAP_MAX_DIST;

        if (isDoubleTap) {
          lastOrnamentTap = null;
          nudgeOrnament(pivot, raycaster.ray, hitPoint, 0.45);
          if (selectedOrnamentIdRef.current !== clickedOid) {
            if (selectedOrnamentIdRef.current !== null) {
              callbacksRef.current.onClearSelection?.();
            }
            setPendingEditOrnamentId(clickedOid);
          }
        } else {
          lastOrnamentTap = { id: clickedOid, time: now, x: e.clientX, y: e.clientY };
          nudgeOrnament(pivot, raycaster.ray, hitPoint, 1.0);
          if (e.pointerType === 'touch') {
            triggerHaptic(0.35);
          }
          if (pendingEditOrnamentIdRef.current && pendingEditOrnamentIdRef.current !== clickedOid) {
            setPendingEditOrnamentId(null);
          }
          if (selectedOrnamentIdRef.current && selectedOrnamentIdRef.current !== clickedOid) {
            callbacksRef.current.onClearSelection?.();
          }
        }
        return;
      }

      lastOrnamentTap = null;
      setPendingEditOrnamentId(null);

      const gHits = raycaster.intersectObjects(giftHitMeshesRef.current, false);
      if (gHits.length > 0) {
        const hitObj = gHits[0].object;
        const gid = hitObj.userData?.giftId as string | undefined;
        if (gid) {
          const found = callbacksRef.current.gifts.find((g) => g.id === gid);
          if (found) {
            callbacksRef.current.onSelectGift(found);
            return;
          }
        }
      }

      // Clicked anywhere else on the scene (tree, snow, background): clear active selection
      callbacksRef.current.onClearSelection?.();
      syncCursor();
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        activeTouchPointers.delete(e.pointerId);
        if (activePinchScale && activeTouchPointers.size < 2) {
          finishPinchScale();
        }
        if (pinchHoldingControls && activeTouchPointers.size === 0) {
          pinchHoldingControls = false;
          controls.enabled = !transitionRef.current.active && focusedPolaroidIdRef.current === null;
        }
      }
      if (finishGizmoDrag()) {
        return;
      }
      isPointerDown = false;
      dragMode = null;
      dragMovedPastThreshold = false;
      prevDragX = null;
      prevDragY = null;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
      isPointerOverCanvas = e.target === renderer.domElement;
      isPanModifierDown = e.shiftKey || e.ctrlKey || e.metaKey;
      syncCursor();
    };

    // Capture-phase wheel / trackpad-pinch resize when editing a selected 3D ornament
    const onWheelCapture = (e: WheelEvent) => {
      if (
        !isInsideGlobeRef.current ||
        transitionRef.current.active ||
        focusedPolaroidIdRef.current !== null ||
        activeGizmoDrag !== null ||
        activePinchScale !== null
      ) {
        return;
      }
      const selId = selectedOrnamentIdRef.current;
      if (!selId) return;
      if (activeGestureScale !== null) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      const pivot = findSelectedOrnamentPivot();
      if (!pivot) return;
      const ornament = callbacksRef.current.customOrnaments.find((o) => o.id === selId);
      if (!ornament) return;

      e.preventDefault();
      e.stopImmediatePropagation();

      if (!wheelScaleSession || wheelScaleSession.ornamentId !== selId || wheelScaleSession.pivot !== pivot) {
        if (wheelScaleSession) {
          flushWheelScaleSession();
        }
        wheelScaleSession = {
          ornamentId: selId,
          pivot,
          heightRatio: ornament.heightRatio,
          angle: ornament.angle,
          spin: ornament.spin,
          currentScale: ornament.scale,
          commitTimer: null,
        };
      }

      const sensitivity = e.ctrlKey ? 0.008 : 0.0018;
      const factor = Math.exp(-e.deltaY * sensitivity);
      const nextScale = THREE.MathUtils.clamp(
        wheelScaleSession.currentScale * factor,
        ORNAMENT_MIN_SCALE,
        ORNAMENT_MAX_SCALE
      );
      wheelScaleSession.currentScale = nextScale;

      applyOrnamentTransformRef.current?.(
        pivot,
        wheelScaleSession.heightRatio,
        wheelScaleSession.angle,
        wheelScaleSession.spin,
        nextScale
      );
      updateOrnamentInstancesRef.current?.();
      ornamentGizmo.syncToPivot(pivot, wheelScaleSession.spin);
      updateGizmoReadout(`${Math.round(nextScale * 100)}%`);

      if (wheelScaleSession.commitTimer !== null) {
        window.clearTimeout(wheelScaleSession.commitTimer);
      }
      wheelScaleSession.commitTimer = window.setTimeout(flushWheelScaleSession, 160);
    };

    // Safari desktop trackpad pinch gestures (also blocks Safari page pinch-zoom)
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      if (
        activeTouchPointers.size >= 2 ||
        activePinchScale !== null ||
        activeGizmoDrag !== null ||
        !isInsideGlobeRef.current ||
        transitionRef.current.active ||
        focusedPolaroidIdRef.current !== null
      ) {
        return;
      }
      const selId = selectedOrnamentIdRef.current;
      if (!selId) return;
      const pivot = findSelectedOrnamentPivot();
      const ornament = callbacksRef.current.customOrnaments.find((o) => o.id === selId);
      if (!pivot || !ornament) return;
      if (wheelScaleSession) {
        flushWheelScaleSession();
      }
      activeGestureScale = {
        ornamentId: selId,
        pivot,
        heightRatio: ornament.heightRatio,
        angle: ornament.angle,
        spin: ornament.spin,
        startScale: ornament.scale,
        currentScale: ornament.scale,
        moved: false,
      };
      updateGizmoReadout(`${Math.round(ornament.scale * 100)}%`);
    };

    const onGestureChange = (e: Event) => {
      e.preventDefault();
      if (!activeGestureScale) return;
      const gestureScale = (e as unknown as { scale?: number }).scale;
      if (typeof gestureScale !== 'number' || !Number.isFinite(gestureScale) || gestureScale <= 0) return;
      const nextScale = THREE.MathUtils.clamp(
        activeGestureScale.startScale * gestureScale,
        ORNAMENT_MIN_SCALE,
        ORNAMENT_MAX_SCALE
      );
      if (Math.abs(nextScale - activeGestureScale.currentScale) > 0.002) {
        activeGestureScale.moved = true;
      }
      activeGestureScale.currentScale = nextScale;
      applyOrnamentTransformRef.current?.(
        activeGestureScale.pivot,
        activeGestureScale.heightRatio,
        activeGestureScale.angle,
        activeGestureScale.spin,
        nextScale
      );
      updateOrnamentInstancesRef.current?.();
      ornamentGizmo.syncToPivot(activeGestureScale.pivot, activeGestureScale.spin);
      updateGizmoReadout(`${Math.round(nextScale * 100)}%`);
    };

    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      if (!activeGestureScale) return;
      const gesture = activeGestureScale;
      activeGestureScale = null;
      updateGizmoReadout(null);
      if (gesture.moved) {
        callbacksRef.current.onUpdateOrnament?.(gesture.ornamentId, {
          scale: Number(gesture.currentScale.toFixed(2)),
        });
      }
    };

    // Block mobile long-press context menu, text selection, and Safari page pinch-zoom on the 3D stage
    const onCanvasBlockDefault = (e: Event) => {
      e.preventDefault();
    };
    const onDocumentSelectStart = (e: Event) => {
      if (isPointerDown || activeGizmoDrag !== null || activePinchScale !== null) {
        e.preventDefault();
      }
    };

    renderer.domElement.addEventListener('pointerdown', onGizmoPointerDownCapture, { capture: true });
    renderer.domElement.addEventListener('wheel', onWheelCapture, { capture: true, passive: false });
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('contextmenu', onCanvasBlockDefault);
    renderer.domElement.addEventListener('selectstart', onCanvasBlockDefault);
    renderer.domElement.addEventListener('touchstart', onCanvasBlockDefault, { passive: false });
    renderer.domElement.addEventListener('gesturestart', onGestureStart, { passive: false });
    renderer.domElement.addEventListener('gesturechange', onGestureChange, { passive: false });
    renderer.domElement.addEventListener('gestureend', onGestureEnd, { passive: false });
    document.addEventListener('selectstart', onDocumentSelectStart);
    window.addEventListener('pointerup', onPointerCancel, { passive: true });
    window.addEventListener('pointercancel', onPointerCancel, { passive: true });

    // Resize observer
    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
      const nextAspect = w / h;
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);

    // Animation loop
    let rafId = 0;
    let paceTimerId: number | null = null;
    const clock = new THREE.Clock();
    let prevElapsed = 0;
    const prevTarget = new THREE.Vector3();
    const camOffset = new THREE.Vector3();
    const prevOrbitTarget = new THREE.Vector3();
    const prevUserPanVel = new THREE.Vector3();
    const userPanVel = new THREE.Vector3();
    const userPanAcc = new THREE.Vector3();
    let hasPrevCamMotion = false;
    let prevCamAz = 0;
    let prevCamPolar = Math.PI * 0.4;
    let prevUserVelAz = 0;
    let prevUserVelPolar = 0;

    const scheduleNextFrame = (lastFrameMs: number) => {
      if (disposed) return;
      if (document.hidden) {
        paceTimerId = window.setTimeout(() => {
          paceTimerId = null;
          rafId = requestAnimationFrame(animate);
        }, 250);
        return;
      }
      if (lastFrameMs > 45) {
        const delay = Math.min(200, Math.round(lastFrameMs * 0.6));
        paceTimerId = window.setTimeout(() => {
          paceTimerId = null;
          rafId = requestAnimationFrame(animate);
        }, delay);
        return;
      }
      rafId = requestAnimationFrame(animate);
    };

    const animate = () => {
      if (disposed) return;
      const frameJsStart = performance.now();
      const t = clock.getElapsedTime();
      const dt = Math.min(0.05, Math.max(0.001, t - prevElapsed));
      prevElapsed = t;

      const trans = transitionRef.current;
      if (trans.active) {
        const elapsed = performance.now() / 1000 - trans.startTime;
        const rawT = Math.max(0, Math.min(1, elapsed / trans.duration));
        const eased = easeInOutCubic(rawT);

        if (trans.arcAroundTree) {
          const fromAz = Math.atan2(trans.fromPos.x, trans.fromPos.z);
          const toAz = Math.atan2(trans.toPos.x, trans.toPos.z);
          const dAz = Math.atan2(Math.sin(toAz - fromAz), Math.cos(toAz - fromAz));
          const fromR = Math.hypot(trans.fromPos.x, trans.fromPos.z);
          const toR = Math.hypot(trans.toPos.x, trans.toPos.z);
          const arcBoost = Math.sin(eased * Math.PI) * Math.min(1.15, Math.abs(dAz) * 0.55);
          const r = THREE.MathUtils.lerp(fromR, toR, eased) + arcBoost;
          const az = fromAz + dAz * eased;
          const y = THREE.MathUtils.lerp(trans.fromPos.y, trans.toPos.y, eased);
          camera.position.set(Math.sin(az) * r, y, Math.cos(az) * r);
        } else {
          camera.position.lerpVectors(trans.fromPos, trans.toPos, eased);
        }
        controls.target.lerpVectors(trans.fromTarget, trans.toTarget, eased);

        // Subtle "diving through the glass dome" FOV breath during transition
        const fovPulse = Math.sin(eased * Math.PI) * trans.fovPulse;
        camera.fov = 34 + fovPulse;
        camera.updateProjectionMatrix();

        const nextFactor = THREE.MathUtils.lerp(trans.fromFactor, trans.toFactor, eased);
        interiorFactorRef.current = nextFactor;
        snowGlobe.setInteriorFactor(nextFactor);

        controls.enabled = false;
        controls.autoRotate = false;
        camera.lookAt(controls.target);

        if (rawT >= 1) {
          trans.active = false;
          camera.fov = 34;
          camera.updateProjectionMatrix();
          interiorFactorRef.current = trans.toFactor;
          snowGlobe.setInteriorFactor(trans.toFactor);
          controls.enabled = focusedPolaroidIdRef.current === null;
          controls.update();
          lastModeSwitchMsRef.current = performance.now();
          syncCursor();
        }
      } else if (focusedPolaroidIdRef.current !== null) {
        controls.enabled = false;
        controls.autoRotate = false;
        camera.lookAt(controls.target);
      } else {
        controls.enabled = activeGizmoDrag === null && activePinchScale === null && !pinchHoldingControls;
        controls.autoRotate =
          activeGizmoDrag !== null ||
          activePinchScale !== null ||
          pendingEditOrnamentIdRef.current !== null
            ? false
            : autoRotateRef.current;
        controls.update();

        // Keep orbit target within a generous envelope around the globe & objects
        // while preserving look direction and distance (shift camera by the same delta)
        prevTarget.copy(controls.target);
        controls.target.y = THREE.MathUtils.clamp(controls.target.y, -0.4, 4.4);
        const horizR = Math.hypot(controls.target.x, controls.target.z);
        const maxTargetR = 3.4;
        if (horizR > maxTargetR) {
          const clampScale = maxTargetR / horizR;
          controls.target.x *= clampScale;
          controls.target.z *= clampScale;
        }
        if (!controls.target.equals(prevTarget)) {
          camera.position.add(controls.target).sub(prevTarget);
        }

        // Smooth glass fade when entering/exiting via wheel or pinch zoom
        const fade = glassFadeRef.current;
        if (fade.active) {
          const fadeElapsed = performance.now() / 1000 - fade.startTime;
          const fadeT = Math.max(0, Math.min(1, fadeElapsed / fade.duration));
          const nextFactor = THREE.MathUtils.lerp(fade.fromFactor, fade.toFactor, easeInOutCubic(fadeT));
          interiorFactorRef.current = nextFactor;
          snowGlobe.setInteriorFactor(nextFactor);
          if (fadeT >= 1) {
            fade.active = false;
          }
        }

        // Scroll / pinch zoom threshold smoothly fades the glass dome in or out
        const nowMs = performance.now();
        if (nowMs - lastModeSwitchMsRef.current > 350) {
          const camDist = camera.position.distanceTo(controls.target);
          if (!isInsideGlobeRef.current && camDist < 9.1) {
            lastModeSwitchMsRef.current = nowMs;
            scrollTriggeredModeRef.current = true;
            callbacksRef.current.onEnterGlobe();
          } else if (isInsideGlobeRef.current && camDist > 10.1) {
            lastModeSwitchMsRef.current = nowMs;
            scrollTriggeredModeRef.current = true;
            callbacksRef.current.onExitGlobe();
          }
        }
      }

      // Physical 3D spring recoil & mobile gravity lean
      const stiffness = 138;
      const damping = 9.2;
      shakeSpring.vx += (-stiffness * shakeSpring.x - damping * shakeSpring.vx) * dt;
      shakeSpring.vy += (-stiffness * shakeSpring.y - damping * shakeSpring.vy) * dt;
      shakeSpring.vRotX += (-stiffness * shakeSpring.rotX - damping * shakeSpring.vRotX) * dt;
      shakeSpring.vRotZ += (-stiffness * shakeSpring.rotZ - damping * shakeSpring.vRotZ) * dt;
      shakeSpring.x += shakeSpring.vx * dt;
      shakeSpring.y += shakeSpring.vy * dt;
      shakeSpring.rotX += shakeSpring.vRotX * dt;
      shakeSpring.rotZ += shakeSpring.vRotZ * dt;

      // Smooth 3D mobile gravity vector interpolation
      gravityVec.x = THREE.MathUtils.lerp(gravityVec.x, gravityVec.targetX, 0.12);
      gravityVec.y = THREE.MathUtils.lerp(gravityVec.y, gravityVec.targetY, 0.12);
      gravityVec.z = THREE.MathUtils.lerp(gravityVec.z, gravityVec.targetZ, 0.12);
      const tiltScale = isInsideGlobeRef.current ? 0.02 : 0.085;

      globeWorld.position.set(shakeSpring.x * 0.24, Math.max(-0.08, shakeSpring.y * 0.18), 0);
      globeWorld.rotation.x = shakeSpring.rotX * 0.15 + gravityVec.z * tiltScale;
      globeWorld.rotation.z = shakeSpring.rotZ * 0.18 - gravityVec.x * tiltScale;

      // Keep the 3-point light rig aligned gently with the camera azimuth
      lightRig.rotation.y = Math.atan2(camera.position.x, camera.position.z);

      // Advance sprite snow physics using full 3D gravity vector
      snowSystem.update(t, gravityVec.x, gravityVec.y, gravityVec.z);

      motes.rotation.y = t * 0.04;
      motes.position.y = Math.sin(t * 0.45) * 0.06;

      // Gentle fairy-light twinkle / candle breath
      const built = builtTreeRef.current;
      if (built) {
        const mode = lightsStyleRef.current;
        const speed = mode === 'twinkle' ? 3.4 : mode === 'multicolor' ? 2.4 : mode === 'candle' ? 2.1 : 1.3;
        const amp = mode === 'twinkle' ? 0.38 : mode === 'multicolor' ? 0.28 : mode === 'candle' ? 0.24 : 0.14;
        const tSpeed = t * speed;
        const sprites = built.lightSprites;
        for (let i = 0; i < sprites.length; i++) {
          const item = sprites[i];
          const wave = Math.sin(tSpeed + item.phase);
          item.sprite.scale.setScalar(item.baseScale * (1 + wave * amp));
          (item.sprite.material as THREE.SpriteMaterial).opacity = Math.max(
            0.2,
            item.baseOpacity * (0.85 + wave * amp)
          );
        }
      }

      // Compute user-driven tree orbit & pan motion (strictly excluding idle autoRotate & camera transitions)
      camOffset.copy(camera.position).sub(controls.target);
      const camDistForMotion = Math.max(0.001, camOffset.length());
      const camAz = Math.atan2(camOffset.x, camOffset.z);
      const camPolar = Math.acos(THREE.MathUtils.clamp(camOffset.y / camDistForMotion, -1, 1));

      let userVelAz = 0;
      let userAccAz = 0;
      let userVelPolar = 0;
      let userAccPolar = 0;
      userPanVel.set(0, 0, 0);
      userPanAcc.set(0, 0, 0);

      if (trans.active || focusedPolaroidIdRef.current !== null) {
        hasPrevCamMotion = false;
        userGlideRemaining = 0;
        prevUserVelAz = 0;
        prevUserVelPolar = 0;
        prevUserPanVel.set(0, 0, 0);
      } else if (hasPrevCamMotion) {
        const dAz = Math.atan2(Math.sin(camAz - prevCamAz), Math.cos(camAz - prevCamAz));
        const dPolar = camPolar - prevCamPolar;

        if (isUserOrbiting || userGlideRemaining > 0) {
          let glideWeight = 1;
          let autoRotVel = 0;
          if (!isUserOrbiting) {
            userGlideRemaining = Math.max(0, userGlideRemaining - dt);
            glideWeight = userGlideRemaining / 0.7;
            // Subtract OrbitControls' steady autoRotate drift so autoRotate never moves hanging items
            if (controls.autoRotate) {
              autoRotVel = -((Math.PI * 2) / 60) * controls.autoRotateSpeed;
            }
          }

          userVelAz = THREE.MathUtils.clamp((dAz / dt - autoRotVel) * glideWeight, -12, 12);
          userVelPolar = THREE.MathUtils.clamp((dPolar / dt) * glideWeight, -8, 8);
          userPanVel
            .copy(controls.target)
            .sub(prevOrbitTarget)
            .multiplyScalar(glideWeight / dt)
            .clampLength(0, 10);

          userAccAz = THREE.MathUtils.clamp((userVelAz - prevUserVelAz) / dt, -55, 55);
          userAccPolar = THREE.MathUtils.clamp((userVelPolar - prevUserVelPolar) / dt, -40, 40);
          userPanAcc.copy(userPanVel).sub(prevUserPanVel).divideScalar(dt).clampLength(0, 45);
        }

        prevUserVelAz = userVelAz;
        prevUserVelPolar = userVelPolar;
        prevUserPanVel.copy(userPanVel);
      }
      prevCamAz = camAz;
      prevCamPolar = camPolar;
      prevOrbitTarget.copy(controls.target);
      hasPrevCamMotion = !trans.active && focusedPolaroidIdRef.current === null;

      // Damped hanging physics for both Polaroid paper sheets and custom 3D figures (active only when moved)
      const hasUserMotion =
        Math.abs(userVelAz) > 0.008 ||
        Math.abs(userAccAz) > 0.08 ||
        Math.abs(userVelPolar) > 0.008 ||
        Math.abs(userAccPolar) > 0.08 ||
        userPanAcc.lengthSq() > 0.01;
      const physSteps = dt > 0.02 ? 2 : 1;
      const subDt = dt / physSteps;

      const stepHangingGroup = (
        anchor: THREE.Group,
        stateMap: Map<string, HangingSwingState>,
        profile: HangingPhysicsProfile
      ) => {
        const children = anchor.children;
        const hovered = isInsideGlobeRef.current && hoveredIdRef.current?.kind === profile.hoverKind
          ? hoveredIdRef.current.id
          : null;

        for (let i = 0; i < children.length; i++) {
          const child = children[i];
          if (child.userData?.isInstancedBatch) continue;
          const itemId = (child.userData[profile.idKey] as string | undefined) ?? child.uuid;
          const phase = (child.userData.phase as number) ?? 0;
          const baseScale = (child.userData.baseScale as number) ?? child.scale.x;
          child.userData.baseScale = baseScale;
          if (profile.hoverKind !== null) {
            const isHovered = hovered !== null && hovered === child.userData[profile.idKey];
            const targetScale = baseScale * (isHovered ? profile.hoverScale : 1.0);
            if (Math.abs(child.scale.x - targetScale) > 1e-4) {
              child.scale.setScalar(THREE.MathUtils.lerp(child.scale.x, targetScale, 0.16));
            }
          }

          const state = getHangingState(stateMap, itemId);
          const swingTarget = (child.userData.swingTarget as THREE.Object3D | undefined) ?? child;
          const basePosY = (child.userData.basePosY as number) ?? child.position.y;
          const baseX = (child.userData.baseRotX as number) ?? profile.defaultBaseRotX;
          const baseYRot = (child.userData.baseRotY as number) ?? 0;
          const baseZ = (child.userData.baseRotZ as number) ?? 0;

          if (hasUserMotion) {
            const outAngle = child.rotation.y;
            const relAngle = outAngle - camAz;
            const cosRel = Math.cos(relAngle);
            const sinRel = Math.sin(relAngle);
            const cosOut = Math.cos(outAngle);
            const sinOut = Math.sin(outAngle);

            const localPanAccX = userPanAcc.x * cosOut - userPanAcc.z * sinOut;
            const localPanAccZ = userPanAcc.x * sinOut + userPanAcc.z * cosOut;
            const localPanAccY = userPanAcc.y;

            const driveZ =
              userAccAz * profile.driveZAcc +
              userVelAz * profile.driveZVel -
              userAccPolar * sinRel * profile.driveZPolar +
              localPanAccX * profile.driveZPan;

            const driveX =
              Math.min(0.6, userVelAz * userVelAz * 0.045) * profile.driveXFlare +
              Math.abs(userVelAz) * profile.driveXWind +
              userAccPolar * cosRel * profile.driveXPolar -
              localPanAccZ * profile.driveXPan;

            const driveY = userAccAz * profile.driveYAcc + userVelAz * profile.driveYVel;

            const bounceKick =
              -Math.abs(userAccAz) * profile.bounceAccAz -
              userAccPolar * profile.bounceAccPolar -
              localPanAccY * profile.bouncePanY;

            state.vRotZ += driveZ * dt;
            state.vRotX += driveX * dt;
            state.vRotY += driveY * dt;
            state.vBounceY += bounceKick * dt;
          }

          const isAwake =
            Math.abs(state.rotZ) > 1e-4 ||
            Math.abs(state.vRotZ) > 1e-4 ||
            Math.abs(state.rotX) > 1e-4 ||
            Math.abs(state.vRotX) > 1e-4 ||
            Math.abs(state.rotY) > 1e-4 ||
            Math.abs(state.vRotY) > 1e-4 ||
            Math.abs(state.bounceY) > 1e-4 ||
            Math.abs(state.vBounceY) > 1e-4;

          if (isAwake) {
            const sizeFactor = 1 / Math.sqrt(Math.max(0.65, baseScale));
            const jitter = 0.92 + ((phase / (Math.PI * 2)) % 1) * 0.18;
            const swingK = profile.swingK * sizeFactor * jitter;
            const twistK = profile.twistK * jitter;
            const bounceK = profile.bounceK * sizeFactor * jitter;

            for (let s = 0; s < physSteps; s++) {
              state.vRotZ += (-swingK * state.rotZ - profile.dampZ * state.vRotZ) * subDt;
              state.rotZ += state.vRotZ * subDt;

              state.vRotX += (-swingK * profile.swingXMult * state.rotX - profile.dampX * state.vRotX) * subDt;
              state.rotX += state.vRotX * subDt;

              state.vRotY += (-twistK * state.rotY - profile.twistDamp * state.vRotY) * subDt;
              state.rotY += state.vRotY * subDt;

              state.vBounceY += (-bounceK * state.bounceY - profile.bounceDamp * state.vBounceY) * subDt;
              state.bounceY += state.vBounceY * subDt;
            }

            if (state.rotZ > profile.maxRotZ) {
              state.rotZ = profile.maxRotZ;
              if (state.vRotZ > 0) state.vRotZ *= -0.25;
            } else if (state.rotZ < -profile.maxRotZ) {
              state.rotZ = -profile.maxRotZ;
              if (state.vRotZ < 0) state.vRotZ *= -0.25;
            }

            if (state.rotX > profile.maxRotXOut) {
              state.rotX = profile.maxRotXOut;
              if (state.vRotX > 0) state.vRotX *= -0.25;
            } else if (state.rotX < profile.minRotXIn) {
              state.rotX = profile.minRotXIn;
              if (state.vRotX < 0) state.vRotX *= -0.2;
            }

            if (state.rotY > profile.maxRotY) {
              state.rotY = profile.maxRotY;
              if (state.vRotY > 0) state.vRotY *= -0.25;
            } else if (state.rotY < -profile.maxRotY) {
              state.rotY = -profile.maxRotY;
              if (state.vRotY < 0) state.vRotY *= -0.25;
            }

            if (state.bounceY > profile.maxBounceY) {
              state.bounceY = profile.maxBounceY;
              if (state.vBounceY > 0) state.vBounceY *= -0.25;
            } else if (state.bounceY < -profile.maxBounceY) {
              state.bounceY = -profile.maxBounceY;
              if (state.vBounceY < 0) state.vBounceY *= -0.25;
            }

            if (
              Math.abs(state.rotZ) < 6e-4 &&
              Math.abs(state.vRotZ) < 6e-4 &&
              Math.abs(state.rotX) < 6e-4 &&
              Math.abs(state.vRotX) < 6e-4 &&
              Math.abs(state.rotY) < 6e-4 &&
              Math.abs(state.vRotY) < 6e-4 &&
              Math.abs(state.bounceY) < 4e-4 &&
              Math.abs(state.vBounceY) < 4e-4
            ) {
              state.rotZ = 0;
              state.vRotZ = 0;
              state.rotX = 0;
              state.vRotX = 0;
              state.rotY = 0;
              state.vRotY = 0;
              state.bounceY = 0;
              state.vBounceY = 0;
            }

            swingTarget.rotation.set(baseX + state.rotX, baseYRot + state.rotY, baseZ + state.rotZ);
            child.position.y = basePosY + state.bounceY;
          }
        }

        if (stateMap.size > children.length + 2) {
          const activeIds = new Set<string>();
          for (let i = 0; i < children.length; i++) {
            const c = children[i];
            if (!c.userData?.isInstancedBatch) {
              activeIds.add((c.userData[profile.idKey] as string | undefined) ?? c.uuid);
            }
          }
          for (const id of stateMap.keys()) {
            if (!activeIds.has(id)) stateMap.delete(id);
          }
        }
      };

      stepHangingGroup(polaroidsAnchor, polaroidPhysics, POLAROID_PAPER_PHYSICS);
      stepHangingGroup(ornamentsAnchor, ornamentPhysics, ORNAMENT_PHYSICS);
      updateOrnamentInstancesRef.current?.();

      if (built) {
        stepHangingGroup(built.baublesGroup, baublePhysics, BAUBLE_PHYSICS);

        // Springy topper spire wobble & subtle garland bounce (active only when tree moves)
        if (hasUserMotion) {
          const cosCam = Math.cos(camAz);
          const sinCam = Math.sin(camAz);
          const camLocalPanX = userPanAcc.x * cosCam - userPanAcc.z * sinCam;
          const camLocalPanZ = userPanAcc.x * sinCam + userPanAcc.z * cosCam;

          topperSpring.vRotZ += (-userAccAz * 0.16 - camLocalPanX * 0.12) * dt;
          topperSpring.vRotX += (userAccPolar * 0.18 + camLocalPanZ * 0.1) * dt;
          topperSpring.vRotY += (userAccAz * 0.24 + userVelAz * 0.18) * dt;
          topperSpring.vBounceY += (-Math.abs(userAccAz) * 0.0016 - userAccPolar * 0.004 - userPanAcc.y * 0.008) * dt;

          garlandSpring.vRotZ += (userAccAz * 0.025 + camLocalPanX * 0.02) * dt;
          garlandSpring.vRotX += (userAccPolar * 0.028 - camLocalPanZ * 0.02) * dt;
          garlandSpring.vRotY += (userAccAz * 0.04 + userVelAz * 0.03) * dt;
          garlandSpring.vBounceY += (-Math.abs(userAccAz) * 0.0024 - userAccPolar * 0.005 - userPanAcc.y * 0.01) * dt;
        }

        const stepSimpleSpring = (
          s: HangingSwingState,
          rotK: number,
          rotDamp: number,
          twistK: number,
          twistDamp: number,
          bounceK: number,
          bounceDamp: number,
          maxRot: number,
          maxTwist: number,
          maxBounce: number
        ) => {
          const awake =
            Math.abs(s.rotZ) > 1e-4 ||
            Math.abs(s.vRotZ) > 1e-4 ||
            Math.abs(s.rotX) > 1e-4 ||
            Math.abs(s.vRotX) > 1e-4 ||
            Math.abs(s.rotY) > 1e-4 ||
            Math.abs(s.vRotY) > 1e-4 ||
            Math.abs(s.bounceY) > 1e-4 ||
            Math.abs(s.vBounceY) > 1e-4;
          if (!awake) return;

          for (let step = 0; step < physSteps; step++) {
            s.vRotZ += (-rotK * s.rotZ - rotDamp * s.vRotZ) * subDt;
            s.rotZ += s.vRotZ * subDt;
            s.vRotX += (-rotK * s.rotX - rotDamp * s.vRotX) * subDt;
            s.rotX += s.vRotX * subDt;
            s.vRotY += (-twistK * s.rotY - twistDamp * s.vRotY) * subDt;
            s.rotY += s.vRotY * subDt;
            s.vBounceY += (-bounceK * s.bounceY - bounceDamp * s.vBounceY) * subDt;
            s.bounceY += s.vBounceY * subDt;
          }

          s.rotZ = THREE.MathUtils.clamp(s.rotZ, -maxRot, maxRot);
          s.rotX = THREE.MathUtils.clamp(s.rotX, -maxRot, maxRot);
          s.rotY = THREE.MathUtils.clamp(s.rotY, -maxTwist, maxTwist);
          s.bounceY = THREE.MathUtils.clamp(s.bounceY, -maxBounce, maxBounce);

          if (
            Math.abs(s.rotZ) < 5e-4 &&
            Math.abs(s.vRotZ) < 5e-4 &&
            Math.abs(s.rotX) < 5e-4 &&
            Math.abs(s.vRotX) < 5e-4 &&
            Math.abs(s.rotY) < 5e-4 &&
            Math.abs(s.vRotY) < 5e-4 &&
            Math.abs(s.bounceY) < 3e-4 &&
            Math.abs(s.vBounceY) < 3e-4
          ) {
            s.rotZ = 0;
            s.vRotZ = 0;
            s.rotX = 0;
            s.vRotX = 0;
            s.rotY = 0;
            s.vRotY = 0;
            s.bounceY = 0;
            s.vBounceY = 0;
          }
        };

        stepSimpleSpring(topperSpring, 88, 3.2, 36, 2.8, 165, 5.2, 0.28, 0.42, 0.024);
        const topperBaseY = (built.topperGroup.userData.basePosY as number) ?? built.topperGroup.position.y;
        built.topperGroup.rotation.set(topperSpring.rotX, topperSpring.rotY, topperSpring.rotZ);
        built.topperGroup.position.y = topperBaseY + topperSpring.bounceY;

        stepSimpleSpring(garlandSpring, 110, 4.4, 72, 3.8, 145, 5.0, 0.045, 0.06, 0.022);
        built.garlandGroup.rotation.set(garlandSpring.rotX, garlandSpring.rotY, garlandSpring.rotZ);
        built.garlandGroup.position.y = garlandSpring.bounceY;
      }

      // Smooth hover lift & scale cue on 3D gift boxes (active only when inside the globe)
      const hoveredGiftId =
        isInsideGlobeRef.current && hoveredIdRef.current?.kind === 'gift'
          ? hoveredIdRef.current.id
          : null;
      const giftChildren = giftsAnchor.children;
      for (let i = 0; i < giftChildren.length; i++) {
        const child = giftChildren[i];
        if (child.userData.baseY === undefined) child.userData.baseY = child.position.y;
        if (child.userData.baseScale === undefined) child.userData.baseScale = child.scale.x;
        const baseY = child.userData.baseY as number;
        const baseScale = child.userData.baseScale as number;
        const isHovered = hoveredGiftId !== null && hoveredGiftId === child.userData.giftId;
        const targetScale = baseScale * (isHovered ? 1.11 : 1.0);
        const targetY = baseY + (isHovered ? 0.055 : 0);
        if (Math.abs(child.scale.x - targetScale) > 1e-4) {
          child.scale.setScalar(THREE.MathUtils.lerp(child.scale.x, targetScale, 0.18));
        }
        if (Math.abs(child.position.y - targetY) > 1e-4) {
          child.position.y = THREE.MathUtils.lerp(child.position.y, targetY, 0.18);
        }
      }

      // Sync Blender-style on-model 3D gizmo and floating HUD (full controls when editing, or Edit button on double-tap)
      const selectedPivot =
        isInsideGlobeRef.current && !trans.active && focusedPolaroidIdRef.current === null
          ? findSelectedOrnamentPivot() ?? findSelectedPolaroidPivot()
          : null;
      const pendingEditPivot =
        !selectedPivot && isInsideGlobeRef.current && !trans.active && focusedPolaroidIdRef.current === null
          ? findOrnamentPivotById(pendingEditOrnamentIdRef.current)
          : null;
      const hudEl = gizmoHudRef.current;
      const positionHudAtWorld = (worldPos: THREE.Vector3) => {
        if (!hudEl) return;
        worldPos.project(camera);
        if (worldPos.z >= -1 && worldPos.z <= 1) {
          const w = container.clientWidth;
          const h = container.clientHeight;
          const sx = THREE.MathUtils.clamp((worldPos.x * 0.5 + 0.5) * w, 86, w - 86);
          const sy = THREE.MathUtils.clamp((-worldPos.y * 0.5 + 0.5) * h, 56, h - 92);
          hudEl.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, 6px)`;
          hudEl.style.opacity = '1';
          hudEl.style.pointerEvents = 'auto';
        } else {
          hudEl.style.opacity = '0';
          hudEl.style.pointerEvents = 'none';
        }
      };
      if (selectedPivot) {
        const selectedTargetId =
          (selectedPivot.userData.ornamentId as string | undefined) ??
          (selectedPivot.userData.polaroidId as string | undefined);
        const activeSpin =
          activeGizmoDrag && activeGizmoDrag.targetId === selectedTargetId
            ? activeGizmoDrag.currentSpin
            : ((selectedPivot.userData.modelHolder as THREE.Group | undefined)?.rotation.y ?? 0);
        ornamentGizmo.group.visible = true;
        ornamentGizmo.syncToPivot(selectedPivot, activeSpin);
        const activePart: GizmoPart | null =
          activeGizmoDrag && activeGizmoDrag.mode !== 'moveFree' ? activeGizmoDrag.mode : null;
        ornamentGizmo.setHighlight(hoveredGizmoPart, activePart);
        ornamentGizmo.getHudAnchorWorld(tmpHudWorld);
        positionHudAtWorld(tmpHudWorld);
      } else if (pendingEditPivot) {
        ornamentGizmo.group.visible = false;
        ornamentGizmo.setHighlight(null, null);
        pendingEditPivot.updateWorldMatrix(true, false);
        tmpHudWorld.set(0, -0.44, 0).applyMatrix4(pendingEditPivot.matrixWorld);
        positionHudAtWorld(tmpHudWorld);
      } else {
        ornamentGizmo.group.visible = false;
        ornamentGizmo.setHighlight(null, null);
        if (hudEl) {
          hudEl.style.opacity = '0';
          hudEl.style.pointerEvents = 'none';
        }
      }

      renderer.render(scene, camera);
      scheduleNextFrame(performance.now() - frameJsStart);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      if (paceTimerId !== null) window.clearTimeout(paceTimerId);
      if (envTimerId !== null) window.clearTimeout(envTimerId);
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeaveCanvas);
      window.removeEventListener('keydown', onModifierKeyChange);
      window.removeEventListener('keyup', onModifierKeyChange);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('devicemotion', onDeviceMotion);
      syncCursorRef.current = null;
      triggerShakeAllRef.current = null;
      snowGlobeRef.current = null;
      if (wheelScaleSession?.commitTimer !== null && wheelScaleSession?.commitTimer !== undefined) {
        window.clearTimeout(wheelScaleSession.commitTimer);
      }
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      renderer.domElement.removeEventListener('pointerdown', onGizmoPointerDownCapture, { capture: true });
      renderer.domElement.removeEventListener('wheel', onWheelCapture, { capture: true });
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('contextmenu', onCanvasBlockDefault);
      renderer.domElement.removeEventListener('selectstart', onCanvasBlockDefault);
      renderer.domElement.removeEventListener('touchstart', onCanvasBlockDefault);
      renderer.domElement.removeEventListener('gesturestart', onGestureStart);
      renderer.domElement.removeEventListener('gesturechange', onGestureChange);
      renderer.domElement.removeEventListener('gestureend', onGestureEnd);
      document.removeEventListener('selectstart', onDocumentSelectStart);
      window.removeEventListener('pointerup', onPointerCancel);
      window.removeEventListener('pointercancel', onPointerCancel);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      controls.dispose();
      ornamentGizmo.dispose();
      snowGlobe.dispose();
      snowSystem.dispose();
      envTex?.dispose();
      pmrem?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // Keep the brass snow globe plaque engraved with the active group name
  useEffect(() => {
    snowGlobeRef.current?.setPlaqueText(groupName);
  }, [groupName]);

  // Rebuild sculpted tree whenever TreeConfig, Polaroid, or custom ornament positions change
  useEffect(() => {
    const anchor = treeAnchorRef.current;
    if (!anchor) return;
    anchor.clear();
    const built = buildTreeScene(config, polaroids, customOrnaments);
    if (isSoftwareRendererRef.current) {
      const matCache = new Map<THREE.Material, THREE.Material>();
      built.group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          const orig = mesh.material;
          if (orig instanceof THREE.MeshStandardMaterial) {
            let fast = matCache.get(orig);
            if (!fast) {
              fast = new THREE.MeshLambertMaterial({
                color: orig.color,
                map: orig.map,
                alphaTest: orig.alphaTest,
                side: orig.side,
                emissive: orig.emissive,
                emissiveIntensity: orig.emissiveIntensity,
                transparent: orig.transparent,
                opacity: orig.opacity,
              });
              matCache.set(orig, fast);
            }
            mesh.material = fast;
          }
        }
      });
    }
    builtTreeRef.current = built;
    anchor.add(built.group);
  }, [config, polaroids, customOrnaments]);

  // Rebuild 3D Polaroids whenever photos, foliage style, or selection change
  useEffect(() => {
    const anchor = polaroidsAnchorRef.current;
    if (!anchor) return;
    anchor.clear();
    if (polaroids.length === 0) return;
    let cancelled = false;
    void import('./PolaroidBuilder').then(({ applyPolaroidTransformToPivot, buildPolaroidMesh }) => {
      if (cancelled) return;
      applyPolaroidTransformRef.current = applyPolaroidTransformToPivot;
      anchor.clear();
      for (const photo of polaroids) {
        const mesh = buildPolaroidMesh(
          photo,
          textureLoaderRef.current,
          photo.id === selectedPolaroidId,
          config.foliage,
          config.snow
        );
        anchor.add(mesh);
      }
      if (pendingFocusPolaroidIdRef.current) {
        const pendingId = pendingFocusPolaroidIdRef.current;
        if (focusPolaroidPivot(pendingId)) {
          pendingFocusPolaroidIdRef.current = null;
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [polaroids, selectedPolaroidId, config.foliage, config.snow]);

  // Rebuild custom 3D ornaments (uses cached GLB templates + GPU instancing for duplicate models)
  useEffect(() => {
    const anchor = ornamentsAnchorRef.current;
    if (!anchor) return;
    const clearOrnamentAnchor = () => {
      anchor.traverse((obj) => {
        if ((obj as THREE.InstancedMesh).isInstancedMesh) {
          (obj as THREE.InstancedMesh).dispose();
        }
      });
      anchor.clear();
    };
    clearOrnamentAnchor();
    updateOrnamentInstancesRef.current = null;
    if (customOrnaments.length === 0) return;
    let cancelled = false;
    void import('./CustomOrnamentBuilder').then(
      ({ applyOrnamentTransformToPivot, buildCustomOrnamentsIntoAnchor }) => {
        if (cancelled) return;
        applyOrnamentTransformRef.current = applyOrnamentTransformToPivot;
        clearOrnamentAnchor();
        updateOrnamentInstancesRef.current = buildCustomOrnamentsIntoAnchor(
          anchor,
          customOrnaments,
          selectedOrnamentId,
          config.foliage,
          config.snow
        );
        if (pendingFocusOrnamentIdRef.current) {
          const pendingId = pendingFocusOrnamentIdRef.current;
          if (focusOrnamentPivot(pendingId)) {
            pendingFocusOrnamentIdRef.current = null;
          }
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, [customOrnaments, selectedOrnamentId, config.foliage, config.snow]);

  // Smooth 3D camera close-up when inspecting Polaroids in the horizontal slider
  useEffect(() => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const container = containerRef.current;
    const anchor = polaroidsAnchorRef.current;
    if (!camera || !controls || !container || !anchor) return;

    if (focusedPolaroidId) {
      const wasAlreadyFocused = savedCameraBeforeFocusRef.current !== null;
      if (!wasAlreadyFocused) {
        savedCameraBeforeFocusRef.current = {
          pos: camera.position.clone(),
          target: controls.target.clone(),
        };
      }

      const pivot = anchor.children.find((c) => c.userData?.polaroidId === focusedPolaroidId);
      if (!pivot) return;

      anchor.updateWorldMatrix(true, true);
      const focusTarget =
        (pivot.userData.cardCenterTarget as THREE.Object3D | undefined) ??
        (pivot.userData.swingTarget as THREE.Object3D | undefined) ??
        pivot;
      const cardCenter = new THREE.Vector3();
      focusTarget.getWorldPosition(cardCenter);

      const outward = new THREE.Vector3(0, 0, 1)
        .applyQuaternion(pivot.getWorldQuaternion(new THREE.Quaternion()))
        .normalize();

      const aspect = container.clientWidth / Math.max(1, container.clientHeight);
      const focusDist = aspect < 0.75 ? 2.05 : 1.72;
      const toTarget = cardCenter.clone();
      const toPos = cardCenter
        .clone()
        .addScaledVector(outward, focusDist)
        .add(new THREE.Vector3(0, 0.04, 0));

      const fromAz = Math.atan2(camera.position.x, camera.position.z);
      const toAz = Math.atan2(toPos.x, toPos.z);
      const dAz = Math.abs(Math.atan2(Math.sin(toAz - fromAz), Math.cos(toAz - fromAz)));

      glassFadeRef.current.active = false;
      transitionRef.current = {
        active: true,
        startTime: performance.now() / 1000,
        duration: wasAlreadyFocused ? 0.56 : 0.64,
        fromPos: camera.position.clone(),
        toPos,
        fromTarget: controls.target.clone(),
        toTarget,
        fromFactor: interiorFactorRef.current,
        toFactor: 1,
        fovPulse: wasAlreadyFocused ? 0 : -1.4,
        arcAroundTree: dAz > 0.35,
      };
      hoveredIdRef.current = null;
      syncCursorRef.current?.();
    } else if (savedCameraBeforeFocusRef.current) {
      const saved = savedCameraBeforeFocusRef.current;
      savedCameraBeforeFocusRef.current = null;

      if (isInsideGlobeRef.current && selectedPolaroidIdRef.current) {
        // Transitioning from lightbox into Polaroid gizmo edit mode: frame it at edit distance
        if (!focusPolaroidPivot(selectedPolaroidIdRef.current)) {
          pendingFocusPolaroidIdRef.current = selectedPolaroidIdRef.current;
        }
      } else if (isInsideGlobeRef.current) {
        // Only pull back to the saved interior camera if we're still inside the globe
        const fromAz = Math.atan2(camera.position.x, camera.position.z);
        const toAz = Math.atan2(saved.pos.x, saved.pos.z);
        const dAz = Math.abs(Math.atan2(Math.sin(toAz - fromAz), Math.cos(toAz - fromAz)));

        transitionRef.current = {
          active: true,
          startTime: performance.now() / 1000,
          duration: 0.58,
          fromPos: camera.position.clone(),
          toPos: saved.pos.clone(),
          fromTarget: controls.target.clone(),
          toTarget: saved.target.clone(),
          fromFactor: interiorFactorRef.current,
          toFactor: 1,
          fovPulse: 0,
          arcAroundTree: dAz > 0.35,
        };
        syncCursorRef.current?.();
      }
    }
  }, [focusedPolaroidId]);

  // Rebuild wrapped gifts under the tree, kept neatly inside the snow globe's snow bed
  useEffect(() => {
    const anchor = giftsAnchorRef.current;
    if (!anchor) return;
    if (gifts.length === 0) {
      if (anchor.children.length > 0) {
        void import('./GiftBuilder').then(({ disposeGiftAnchorChildren }) => {
          disposeGiftAnchorChildren(anchor);
        });
      }
      giftHitMeshesRef.current = [];
      return;
    }
    let cancelled = false;
    void import('./GiftBuilder').then(({ buildArtisanGiftMesh, disposeGiftAnchorChildren, getGiftDims }) => {
      if (cancelled) return;
      disposeGiftAnchorChildren(anchor);

    interface PlacedGift {
      gift: GiftItem;
      x: number;
      y: number;
      z: number;
      rotY: number;
      tiltX: number;
      tiltZ: number;
      scale: number;
      rad: number;
      topY: number;
      stackable: boolean;
      hasStack: boolean;
      isUpper: boolean;
    }

    const groundPlaced: PlacedGift[] = [];
    const upperPlaced: PlacedGift[] = [];

    const crowdScale = gifts.length > 35 ? 0.72 : gifts.length > 16 ? 0.84 : 0.94;

    const getTerrainTilt = (x: number, z: number, rotY: number) => {
      const n = getSnowTerrainNormal(x, z);
      // Transform normal into gift's local Y-rotated frame so tilt follows the snow slope
      const cos = Math.cos(-rotY);
      const sin = Math.sin(-rotY);
      const localNx = n.x * cos - n.z * sin;
      const localNz = n.x * sin + n.z * cos;
      const damp = 0.45;
      return {
        tiltX: THREE.MathUtils.clamp(Math.atan2(localNz, n.y) * damp, -0.14, 0.14),
        tiltZ: THREE.MathUtils.clamp(-Math.atan2(localNx, n.y) * damp, -0.14, 0.14),
      };
    };

    for (let idx = 0; idx < gifts.length; idx++) {
      const gift = gifts[idx];
      const dims = getGiftDims(gift.shape);
      const footprint = dims.footprint * crowdScale;
      const height = dims.h * crowdScale;

      // Stack overflow gifts cleanly on top of ground gifts so everything stays inside the glass
      let stacked = false;
      if (gifts.length > 10 && idx >= 9 && idx % 3 === 0) {
        const support = groundPlaced.find((g) => g.stackable && !g.hasStack && g.rad >= footprint * 0.9);
        if (support) {
          const stackScale = crowdScale * 0.82;
          const stackRad = dims.footprint * stackScale;
          const overlapsUpper = upperPlaced.some((u) => {
            const dx = u.x - support.x;
            const dz = u.z - support.z;
            const minD = u.rad + stackRad + 0.04;
            return dx * dx + dz * dz < minD * minD;
          });
          if (!overlapsUpper) {
            support.hasStack = true;
            const outAngle = Math.atan2(support.z, support.x);
            const rotY = Math.PI / 2 - outAngle + ((idx % 5) - 2) * 0.08;
            upperPlaced.push({
              gift,
              x: support.x,
              y: support.topY + 0.004,
              z: support.z,
              rotY,
              tiltX: support.tiltX,
              tiltZ: support.tiltZ,
              scale: stackScale,
              rad: stackRad,
              topY: support.topY + dims.h * stackScale,
              stackable: false,
              hasStack: false,
              isUpper: true,
            });
            stacked = true;
          }
        }
      }
      if (stacked) continue;

      let angle = gift.angle;
      const maxRForAngle = (ang: number) =>
        Math.max(1.5, getSnowTerrainEdgeRadius(ang, 0.16) - footprint - 0.08);
      let radius = Math.min(maxRForAngle(angle), Math.max(1.36, gift.radius));
      let placed = false;

      for (let attempt = 0; attempt < 220; attempt++) {
        const maxGroundR = maxRForAngle(angle);
        const rCandidate = Math.min(maxGroundR, radius);
        const x = Math.cos(angle) * rCandidate;
        const z = Math.sin(angle) * rCandidate;
        let collides = false;
        for (let pIdx = 0; pIdx < groundPlaced.length; pIdx++) {
          const p = groundPlaced[pIdx];
          const dx = p.x - x;
          const dz = p.z - z;
          const minD = p.rad + footprint + 0.04;
          if (dx * dx + dz * dz < minD * minD) {
            collides = true;
            break;
          }
        }
        if (!collides) {
          const rotY = Math.PI / 2 - angle + ((idx % 5) - 2) * 0.09;
          const groundY = getSnowTerrainHeight(x, z) - 0.016;
          const { tiltX, tiltZ } = getTerrainTilt(x, z, rotY);
          groundPlaced.push({
            gift,
            x,
            y: groundY,
            z,
            rotY,
            tiltX,
            tiltZ,
            scale: crowdScale,
            rad: footprint,
            topY: groundY + height,
            stackable: dims.stackable,
            hasStack: false,
            isUpper: false,
          });
          placed = true;
          break;
        }
        const angularStep = (footprint * 2 + 0.05) / Math.max(1.2, rCandidate);
        angle += angularStep;
        if (attempt > 0 && attempt % 14 === 0) {
          radius = Math.min(maxGroundR, radius + footprint * 1.2);
        }
      }

      if (!placed) {
        const clampedR = Math.min(maxRForAngle(angle), radius);
        const x = Math.cos(angle) * clampedR;
        const z = Math.sin(angle) * clampedR;
        const rotY = Math.PI / 2 - angle;
        const groundY = getSnowTerrainHeight(x, z) - 0.016;
        const { tiltX, tiltZ } = getTerrainTilt(x, z, rotY);
        groundPlaced.push({
          gift,
          x,
          y: groundY,
          z,
          rotY,
          tiltX,
          tiltZ,
          scale: crowdScale,
          rad: footprint,
          topY: groundY + height,
          stackable: dims.stackable,
          hasStack: false,
          isUpper: false,
        });
      }
    }

    const hitTargets: THREE.Object3D[] = [];
    for (const entry of [...groundPlaced, ...upperPlaced]) {
      const giftGroup = buildArtisanGiftMesh(
        entry.gift,
        {
          x: entry.x,
          y: entry.y,
          z: entry.z,
          rotY: entry.rotY,
          tiltX: entry.tiltX,
          tiltZ: entry.tiltZ,
          scale: entry.scale,
          isGround: !entry.isUpper,
          hasStackedGift: !entry.isUpper && entry.hasStack,
        },
        giftCardLabels
      );
      anchor.add(giftGroup);
      if (giftGroup.userData.hitMesh) {
        hitTargets.push(giftGroup.userData.hitMesh as THREE.Object3D);
      }
    }
    giftHitMeshesRef.current = hitTargets;
    });
    return () => {
      cancelled = true;
    };
  }, [gifts, giftCardLabels]);

  const selectedOrnament =
    isInsideGlobe && !focusedPolaroidId && selectedOrnamentId
      ? customOrnaments.find((o) => o.id === selectedOrnamentId) ?? null
      : null;

  const selectedPolaroid =
    !selectedOrnament && isInsideGlobe && !focusedPolaroidId && selectedPolaroidId
      ? polaroids.find((p) => p.id === selectedPolaroidId) ?? null
      : null;

  const pendingEditOrnament =
    !selectedOrnament && !selectedPolaroid && isInsideGlobe && !focusedPolaroidId && pendingEditOrnamentId
      ? customOrnaments.find((o) => o.id === pendingEditOrnamentId) ?? null
      : null;

  return (
    <>
      <div ref={containerRef} className="stage-wrap" />
      {(selectedOrnament || selectedPolaroid || pendingEditOrnament) && (
        <div
          ref={gizmoHudRef}
          className="ornament-gizmo-hud"
          style={{ opacity: 0, pointerEvents: 'none' }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {selectedOrnament || selectedPolaroid ? (
            <>
              <div ref={gizmoReadoutRef} className="ornament-gizmo-hud__readout" style={{ display: 'none' }} />
              {((selectedOrnament && onDeleteOrnament) || (selectedPolaroid && onDeletePolaroid)) && (
                <div
                  className="ornament-gizmo-hud__pill"
                  role="toolbar"
                  aria-label={selectedOrnament ? selectedOrnament.name || '3D' : selectedPolaroid!.caption || 'Polaroid'}
                >
                  <button
                    type="button"
                    className="ornament-gizmo-hud__btn ornament-gizmo-hud__btn--danger"
                    aria-label="Delete"
                    onClick={() =>
                      selectedOrnament
                        ? onDeleteOrnament?.(selectedOrnament.id)
                        : onDeletePolaroid?.(selectedPolaroid!.id)
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              )}
            </>
          ) : pendingEditOrnament ? (
            <div className="ornament-gizmo-hud__pill" role="toolbar" aria-label={pendingEditOrnament.name || '3D'}>
              <button
                type="button"
                className="ornament-gizmo-hud__edit-btn"
                onClick={() => {
                  const id = pendingEditOrnament.id;
                  setPendingEditOrnamentId(null);
                  onSelectOrnament(id);
                }}
              >
                <Pencil size={13} />
                <span>{editOrnamentLabel}</span>
              </button>
            </div>
          ) : null}
        </div>
      )}
    </>
  );
});

export default TreeStage;
