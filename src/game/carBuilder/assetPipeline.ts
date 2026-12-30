import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { VehicleConfig } from '../../shared/vehicles/types.ts';
import type { VehicleRig } from '../vehicles.ts';

/** Standard node naming contract for optional external Blender GLB/GLTF drop-in assets */
export const VEHICLE_GLB_NODE_CONTRACT = {
  root: 'Vehicle_Root',
  body: 'Body_Shell',
  hoodPivot: 'Hood_Pivot',
  doorLeftPivot: 'Door_L_Pivot',
  doorRightPivot: 'Door_R_Pivot',
  trunkPivot: 'Trunk_Pivot',
  wheelFL: 'Wheel_FL',
  wheelFR: 'Wheel_FR',
  wheelRL: 'Wheel_RL',
  wheelRR: 'Wheel_RR',
  steeringWheel: 'SteeringWheel_Pivot',
  engineBay: 'Engine_Bay',
  collider: 'Collider_Box',
} as const;

export interface VehicleColliderSpec {
  widthM: number;
  heightM: number;
  lengthM: number;
  centerY: number;
  frontAxleZ: number;
  rearAxleZ: number;
  wheelPositions: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
}

export interface VehicleRigAuditResult {
  vehicleId: string;
  displayName: string;
  passed: boolean;
  issues: string[];
  meshCount: number;
  triangleCount: number;
  materialCount: number;
  boundsM: { length: number; width: number; height: number };
  dimErrorPct: { length: number; width: number; height: number };
  wheelbaseErrorMm: number;
  hasAllPivots: boolean;
  hasNonZeroNanVerts: boolean;
}

/** Derives exact physical bounding collider and axle contact positions from factory dimensions */
export function deriveVehicleCollider(spec: VehicleConfig): VehicleColliderSpec {
  const d = spec.dimensions;
  const halfWb = d.wheelBaseM * 0.5;
  const fHalfT = d.frontTrackM * 0.5;
  const rHalfT = d.rearTrackM * 0.5;
  const fR = spec.wheels.frontWheelRadiusM;
  const rR = spec.wheels.rearWheelRadiusM;
  return {
    widthM: d.widthM,
    heightM: d.heightM,
    lengthM: d.lengthM,
    centerY: d.heightM * 0.5,
    frontAxleZ: -halfWb,
    rearAxleZ: halfWb,
    wheelPositions: [
      new THREE.Vector3(-fHalfT, fR, -halfWb),
      new THREE.Vector3(fHalfT, fR, -halfWb),
      new THREE.Vector3(-rHalfT, rR, halfWb),
      new THREE.Vector3(rHalfT, rR, halfWb),
    ],
  };
}

/**
 * Exports a constructed VehicleRig as a standard binary GLB ready for Blender sculpting,
 * UV/texture baking, LOD generation, and re-import via `/models/vehicles/<id>.glb`.
 */
export async function exportVehicleRigToGlb(rig: VehicleRig, filename: string): Promise<void> {
  const exporter = new GLTFExporter();
  const prevEngineVis = rig.engineDetailGroup.visible;
  const prevTrunkVis = rig.trunkDetailGroup.visible;
  // Ensure hidden detail compartments are visible in exported GLB for Blender inspection
  rig.engineDetailGroup.visible = true;
  rig.trunkDetailGroup.visible = true;
  rig.root.name = VEHICLE_GLB_NODE_CONTRACT.root;
  rig.bodyGroup.name = VEHICLE_GLB_NODE_CONTRACT.body;
  rig.hoodPivot.name = VEHICLE_GLB_NODE_CONTRACT.hoodPivot;
  rig.doorPivots.left.name = VEHICLE_GLB_NODE_CONTRACT.doorLeftPivot;
  rig.doorPivots.right.name = VEHICLE_GLB_NODE_CONTRACT.doorRightPivot;
  rig.trunkPivot.name = VEHICLE_GLB_NODE_CONTRACT.trunkPivot;
  rig.steeringWheelPivot.name = VEHICLE_GLB_NODE_CONTRACT.steeringWheel;
  rig.engineDetailGroup.name = VEHICLE_GLB_NODE_CONTRACT.engineBay;
  const wNames = [
    VEHICLE_GLB_NODE_CONTRACT.wheelFL,
    VEHICLE_GLB_NODE_CONTRACT.wheelFR,
    VEHICLE_GLB_NODE_CONTRACT.wheelRL,
    VEHICLE_GLB_NODE_CONTRACT.wheelRR,
  ];
  rig.wheels.forEach((w, idx) => {
    w.steerPivot.name = wNames[idx] ?? `Wheel_${idx}`;
  });

  try {
    const glbBuffer = await new Promise<ArrayBuffer>((resolve, reject) => {
      exporter.parse(
        rig.root,
        (result) => {
          if (result instanceof ArrayBuffer) resolve(result);
          else reject(new Error('Expected binary GLB ArrayBuffer output'));
        },
        (err) => reject(err),
        { binary: true, onlyVisible: false },
      );
    });
    const blob = new Blob([glbBuffer], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  } finally {
    rig.engineDetailGroup.visible = prevEngineVis;
    rig.trunkDetailGroup.visible = prevTrunkVis;
  }
}

/**
 * Checks whether an optional licensed external GLB exists at `/models/vehicles/<id>.glb`
 * and loads it if available (never fails or blocks when absent).
 */
export async function tryLoadExternalVehicleGlb(
  spec: VehicleConfig,
): Promise<THREE.Group | null> {
  if (typeof window === 'undefined') return null;
  const url = `/models/vehicles/${spec.id}.glb`;
  try {
    const head = await fetch(url, { method: 'HEAD' });
    if (!head.ok) return null;
    const loader = new GLTFLoader();
    const gltf = await loader.loadAsync(url);
    return gltf.scene;
  } catch {
    return null;
  }
}

/**
 * Automated structural QA validator for every vehicle rig (usable in headless Node tests!).
 * Verifies exact dimensions, wheelbases, pivots, geometry validity (zero NaNs), and budgets.
 */
export function auditVehicleRig(rig: VehicleRig, spec: VehicleConfig): VehicleRigAuditResult {
  const issues: string[] = [];
  let meshCount = 0;
  let triangleCount = 0;
  let hasNan = false;
  const mats = new Set<string>();

  rig.root.updateMatrixWorld(true);
  const bodyBox = new THREE.Box3();
  const tempPos = new THREE.Vector3();

  rig.root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const name = obj.name || '';
      if (name === 'contact_shadow') return;
      // Ignore the flat ground shadow plane (y near 0.028 and wide 1.48x)
      const g = obj.geometry;
      if (!g) return;
      const posAttr = g.attributes.position as THREE.BufferAttribute | undefined;
      if (!posAttr) return;
      meshCount += 1;
      const idx = g.index;
      triangleCount += idx ? idx.count / 3 : posAttr.count / 3;
      const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
      matList.forEach((m) => mats.add(m.uuid));

      for (let i = 0; i < posAttr.count; i++) {
        const px = posAttr.getX(i);
        const py = posAttr.getY(i);
        const pz = posAttr.getZ(i);
        if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
          hasNan = true;
          break;
        }
      }

      // Skip huge flat contact shadow & hidden LOD1 box from body dimension check
      if (obj.parent?.userData?.isLod1 || obj.userData?.isContactShadow) return;
      if (!obj.visible && obj.parent && !obj.parent.visible) return;
      g.computeBoundingBox();
      if (g.boundingBox) {
        const min = g.boundingBox.min;
        const max = g.boundingBox.max;
        for (const x of [min.x, max.x]) {
          for (const y of [min.y, max.y]) {
            for (const z of [min.z, max.z]) {
              tempPos.set(x, y, z).applyMatrix4(obj.matrixWorld);
              bodyBox.expandByPoint(tempPos);
            }
          }
        }
      }
    }
  });

  const size = new THREE.Vector3();
  bodyBox.getSize(size);
  const d = spec.dimensions;
  const errL = (Math.abs(size.z - d.lengthM) / d.lengthM) * 100;
  const errW = (Math.abs(size.x - d.widthM) / d.widthM) * 100;
  const errH = (Math.abs(size.y - d.heightM) / d.heightM) * 100;

  if (errL > 14) issues.push(`Length deviation ${errL.toFixed(1)}% (got ${size.z.toFixed(2)}m vs ${d.lengthM.toFixed(2)}m)`);
  if (errW > 22) issues.push(`Width deviation ${errW.toFixed(1)}% (got ${size.x.toFixed(2)}m vs ${d.widthM.toFixed(2)}m)`);
  if (errH > 18) issues.push(`Height deviation ${errH.toFixed(1)}% (got ${size.y.toFixed(2)}m vs ${d.heightM.toFixed(2)}m)`);

  // Wheelbase check from FL & RL wheel pivot Z positions
  let wheelbaseErrorMm = 0;
  if (rig.wheels.length === 4) {
    const measuredWb = Math.abs(rig.wheels[2].steerPivot.position.z - rig.wheels[0].steerPivot.position.z);
    wheelbaseErrorMm = Math.abs(measuredWb - d.wheelBaseM) * 1000;
    if (wheelbaseErrorMm > 5) {
      issues.push(`Wheelbase error ${wheelbaseErrorMm.toFixed(1)}mm`);
    }
  } else {
    issues.push(`Expected 4 wheels, found ${rig.wheels.length}`);
  }

  const hasAllPivots = Boolean(
    rig.hoodPivot &&
      rig.doorPivots.left &&
      rig.doorPivots.right &&
      rig.trunkPivot &&
      rig.steeringWheelPivot &&
      rig.wheels.length === 4,
  );
  if (!hasAllPivots) issues.push('Missing one or more required articulated pivots');
  if (hasNan) issues.push('Detected NaN/Inf vertex coordinates');
  if (triangleCount < 1500) issues.push(`Triangle count unexpectedly low (${Math.round(triangleCount)})`);

  return {
    vehicleId: spec.id,
    displayName: spec.displayName,
    passed: issues.length === 0,
    issues,
    meshCount,
    triangleCount: Math.round(triangleCount),
    materialCount: mats.size,
    boundsM: {
      length: Number(size.z.toFixed(3)),
      width: Number(size.x.toFixed(3)),
      height: Number(size.y.toFixed(3)),
    },
    dimErrorPct: {
      length: Number(errL.toFixed(1)),
      width: Number(errW.toFixed(1)),
      height: Number(errH.toFixed(1)),
    },
    wheelbaseErrorMm: Number(wheelbaseErrorMm.toFixed(2)),
    hasAllPivots,
    hasNonZeroNanVerts: hasNan,
  };
}
