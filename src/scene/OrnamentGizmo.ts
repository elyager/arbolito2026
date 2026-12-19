import * as THREE from 'three';

export type GizmoPart = 'moveY' | 'moveAngle' | 'rotate';

interface OrnamentGizmo {
  group: THREE.Group;
  hitTargets: THREE.Object3D[];
  syncToPivot: (pivot: THREE.Group, spin: number) => void;
  setHighlight: (hovered: GizmoPart | null, active: GizmoPart | null) => void;
  getHudAnchorWorld: (out: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

const COLORS: Record<GizmoPart, { base: number; hi: number }> = {
  moveY: { base: 0x52d17a, hi: 0x9ef5b8 },
  moveAngle: { base: 0xf06553, hi: 0xffa699 },
  rotate: { base: 0x58a6ff, hi: 0xa6d0ff },
};

const RING_RADIUS = 0.24;

function makeGizmoMaterial(color: number, opacity = 0.92): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
  });
}

export function createOrnamentGizmo(): OrnamentGizmo {
  const group = new THREE.Group();
  group.visible = false;
  group.renderOrder = 20;

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const hitTargets: THREE.Object3D[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (geometries.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (materials.push(m), m);
  const hitMat = trackMat(new THREE.MeshBasicMaterial({ visible: false, depthTest: false, depthWrite: false }));

  const partGroups: Record<GizmoPart, THREE.Group> = {
    moveY: new THREE.Group(),
    moveAngle: new THREE.Group(),
    rotate: new THREE.Group(),
  };
  const partMaterials: Record<GizmoPart, THREE.MeshBasicMaterial[]> = {
    moveY: [],
    moveAngle: [],
    rotate: [],
  };

  const registerHit = (mesh: THREE.Mesh, part: GizmoPart) => {
    mesh.userData.gizmoPart = part;
    hitTargets.push(mesh);
  };

  const coneGeo = trackGeo(new THREE.ConeGeometry(0.024, 0.068, 14));

  const addArrowPair = (
    part: 'moveY' | 'moveAngle',
    axis: 'x' | 'y',
    shaftLen: number,
    hitLen: number,
    shaftOffset: number,
    coneOffset: number,
    hitOffset: number
  ) => {
    const mat = trackMat(makeGizmoMaterial(COLORS[part].base, 0.92));
    partMaterials[part].push(mat);
    const shaftGeo = trackGeo(new THREE.CylinderGeometry(0.0075, 0.0075, shaftLen, 10));
    const hitGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.048, hitLen, 8));

    for (const dir of [1, -1] as const) {
      const rotZ = axis === 'y' ? (dir === 1 ? 0 : Math.PI) : -dir * (Math.PI / 2);
      const shaft = new THREE.Mesh(shaftGeo, mat);
      shaft.position[axis] = dir * shaftOffset;
      shaft.rotation.z = rotZ;
      shaft.renderOrder = 21;

      const cone = new THREE.Mesh(coneGeo, mat);
      cone.position[axis] = dir * coneOffset;
      cone.rotation.z = rotZ;
      cone.renderOrder = 21;

      const hit = new THREE.Mesh(hitGeo, hitMat);
      hit.position[axis] = dir * hitOffset;
      hit.rotation.z = rotZ;
      registerHit(hit, part);

      partGroups[part].add(shaft, cone, hit);
    }
    group.add(partGroups[part]);
  };

  addArrowPair('moveY', 'y', 0.14, 0.24, 0.23, 0.33, 0.27);
  addArrowPair('moveAngle', 'x', 0.13, 0.23, 0.305, 0.4, 0.34);

  const spinBead = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.024, 14, 12)),
    trackMat(makeGizmoMaterial(COLORS.rotate.hi, 0.98))
  );
  spinBead.renderOrder = 22;
  spinBead.position.set(0, 0, RING_RADIUS);

  const ringMat = trackMat(makeGizmoMaterial(COLORS.rotate.base, 0.88));
  partMaterials.rotate.push(ringMat, spinBead.material as THREE.MeshBasicMaterial);

  const ringMesh = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(RING_RADIUS, 0.0085, 10, 56)), ringMat);
  ringMesh.rotation.x = Math.PI / 2;
  ringMesh.renderOrder = 20;

  const ringHit = new THREE.Mesh(trackGeo(new THREE.TorusGeometry(RING_RADIUS, 0.048, 8, 28)), hitMat);
  ringHit.rotation.x = Math.PI / 2;
  registerHit(ringHit, 'rotate');

  partGroups.rotate.add(ringMesh, ringHit, spinBead);
  group.add(partGroups.rotate);

  const tmpCenter = new THREE.Vector3();
  const tmpHudLocal = new THREE.Vector3();
  let currentHovered: GizmoPart | null = null;
  let currentActive: GizmoPart | null = null;

  return {
    group,
    hitTargets,
    syncToPivot(pivot: THREE.Group, spin: number) {
      pivot.updateMatrix();
      tmpCenter.set(0, -0.2, 0).applyMatrix4(pivot.matrix);
      group.position.copy(tmpCenter);
      group.rotation.order = 'YXZ';
      group.rotation.set(0, pivot.rotation.y, 0);
      group.scale.setScalar(Math.max(0.86, Math.min(1.45, pivot.scale.x || 1)));
      spinBead.position.set(Math.sin(spin) * RING_RADIUS, 0, Math.cos(spin) * RING_RADIUS);
    },
    setHighlight(hovered: GizmoPart | null, active: GizmoPart | null) {
      if (hovered === currentHovered && active === currentActive) return;
      currentHovered = hovered;
      currentActive = active;
      for (const part of ['moveY', 'moveAngle', 'rotate'] as GizmoPart[]) {
        const isFocused = active === part || (active === null && hovered === part);
        const isDimmed = active !== null && active !== part;
        const palette = COLORS[part];
        for (const m of partMaterials[part]) {
          m.color.setHex(isFocused ? palette.hi : palette.base);
          m.opacity = isDimmed ? 0.25 : isFocused ? 1.0 : part === 'rotate' ? 0.88 : 0.92;
        }
        partGroups[part].scale.setScalar(active === part ? 1.08 : hovered === part && active === null ? 1.05 : 1.0);
      }
    },
    getHudAnchorWorld(out: THREE.Vector3) {
      group.updateWorldMatrix(true, false);
      return out.copy(tmpHudLocal.set(0, -0.44, 0)).applyMatrix4(group.matrixWorld);
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
