import * as THREE from 'three';
import type { FactorySetupValues, VehicleConfig } from '../shared/vehicles/types.ts';
import { CAR_BLUEPRINTS } from './carBuilder/blueprints.ts';
import { buildLoftedCarBody } from './carBuilder/bodyLoft.ts';
import { buildEngineBay } from './carBuilder/engines.ts';
import {
  addSeamRibbon,
  buildContouredDoorSkin,
  buildContouredTrunkLid,
  buildFrontFascia,
  buildRearFascia,
  buildRearWing,
  type FasciaMaterials,
} from './carBuilder/fascias.ts';
import { buildDoorCardMesh, buildInterior } from './carBuilder/interior.ts';
import {
  buildWheelsAndUnderbody,
  type SuspensionLayout,
  type WheelAssembly,
} from './carBuilder/wheelsAndSuspension.ts';
import type { ProceduralTexturePack } from './textures.ts';

export type { WheelAssembly };

export interface VehicleTechnicalInfo {
  engineCode: string;
  engineVariantId: string;
  interiorStyleId: string;
  frontSuspension: SuspensionLayout;
  rearSuspension: SuspensionLayout;
  frontRotorMm: number;
  rearRotorMm: number;
  frontPistons: number;
  rearPistons: number;
  rimSpokes: number;
  lugCount: number;
  hasDoorPivots: boolean;
  hasTrunkPivot: boolean;
  hasHoodHinges: boolean;
  hasAnimatedPulleys: boolean;
  hasCoolingFans: boolean;
  hasPopupHeadlights: boolean;
  hasAnimatedWipers: boolean;
  hasAnimatedGaugeNeedles: boolean;
  engineBayLocation: 'front' | 'mid';
}

export type TurnSignalMode = 'off' | 'left' | 'right' | 'hazard';

export interface VehicleLightsState {
  headlights: boolean;
  turnSignal: TurnSignalMode;
  reverse: boolean;
  braking: boolean;
}

export interface VehicleRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  hoodPivot: THREE.Group;
  doorPivots: { left: THREE.Group; right: THREE.Group };
  trunkPivot: THREE.Group;
  engineDetailGroup: THREE.Group;
  trunkDetailGroup: THREE.Group;
  wheels: WheelAssembly[];
  driveshaft: THREE.Mesh;
  steeringWheelPivot: THREE.Group;
  driverEyeLocal: THREE.Vector3;
  paintMaterial: THREE.MeshPhysicalMaterial;
  brakeLightMaterial: THREE.MeshStandardMaterial;
  headlightMaterial: THREE.MeshStandardMaterial;
  technicalInfo: VehicleTechnicalInfo;
  setSetupVisuals: (setup: FactorySetupValues) => void;
  setHoodOpen: (open: boolean) => void;
  setDoorsOpen: (open: boolean) => void;
  setTrunkOpen: (open: boolean) => void;
  setLightsState: (state: VehicleLightsState) => void;
  setWipersOn: (on: boolean) => void;
  updateHoodAnim: (dt: number) => void;
  updateClosuresAnim: (dt: number) => void;
  updateEngineAnim: (dt: number, rpm: number, throttle: number) => void;
  updateLightsAndWipers: (dt: number, timeSec: number, rpm?: number, speedKmh?: number) => void;
  updateSuspensionVisuals: (
    rollRad: number,
    pitchRad: number,
    steerAngleRad: number,
    rearSpinAvgRad?: number,
    throttle?: number,
    brake?: number,
    handbrake?: boolean,
  ) => void;
  setLodDistance: (distM: number, highDistM: number) => void;
  dispose: () => void;
}

/**
 * Builds deeply detailed, smooth-shaded, reference-proportioned 3D vehicle rigs for all
 * 14 distinct models (17 catalog configs). Forward faces -Z when yaw = 0.
 * Features:
 * - Multi-station lofted body shells with flared arches & smooth clearcoat PBR paint
 * - Reflective translucent cabin glass revealing bespoke per-model RHD interiors
 * - Articulated opening Hood (with hinges/struts), Doors (with inner cards/mirrors/handles),
 *   and Trunk lid (with wing, hinges, spare-tire well compartment)
 * - Lazy visibility culling: hides high-detail engine/trunk internals when closed!
 * - Animated pulleys, ribbed belt UV scroll, cooling fans & subtle RPM vibration
 * - Spec-matched suspension, spinning rotors, fixed multi-pot calipers, tie rods & driveshaft
 */
export function buildVehicleRig(
  spec: VehicleConfig,
  paintColor: string,
  textures: ProceduralTexturePack,
  highDetail = true,
): VehicleRig {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const bp = CAR_BLUEPRINTS[spec.visualPreset];
  const dims = spec.dimensions;
  const halfL = dims.lengthM * 0.5;
  const halfW = dims.widthM * 0.5;

  const root = new THREE.Group();
  const lod0Group = new THREE.Group();
  const bodyGroup = new THREE.Group();
  lod0Group.add(bodyGroup);
  root.add(lod0Group);

  // --- Shared Smooth PBR Materials (preserved style!) ---
  const paintMaterial = track(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(paintColor),
      metalness: 0.55,
      roughness: 0.22,
      clearcoat: 1.0,
      clearcoatRoughness: 0.08,
      flatShading: false,
    }),
  );

  const trimMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161920,
      roughness: 0.78,
      metalness: 0.14,
    }),
  );

  const lowerSkirtMat = bp.twoToneHex
    ? track(
        new THREE.MeshPhysicalMaterial({
          color: new THREE.Color(bp.twoToneHex),
          metalness: 0.28,
          roughness: 0.42,
          clearcoat: 0.45,
          clearcoatRoughness: 0.24,
        }),
      )
    : trimMat;

  const glassMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0x0f1a28,
      roughness: 0.06,
      metalness: 0.25,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );

  const clearLensMat = track(
    new THREE.MeshPhysicalMaterial({
      color: 0xf8fafc,
      roughness: 0.05,
      metalness: 0.12,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    }),
  );

  const housingDarkMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x11151d,
      roughness: 0.32,
      metalness: 0.65,
    }),
  );

  const chromeMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      metalness: 0.94,
      roughness: 0.12,
    }),
  );

  const mirrorGlassMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      metalness: 0.98,
      roughness: 0.04,
    }),
  );

  const grilleMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.grilleMeshMap,
      roughness: 0.82,
      metalness: 0.28,
    }),
  );

  const intercoolerMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.intercoolerFinMap,
      metalness: 0.82,
      roughness: 0.32,
    }),
  );

  const amberMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.45,
      roughness: 0.22,
    }),
  );

  const turnLeftMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.15,
      roughness: 0.22,
    }),
  );

  const turnRightMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0xd97706,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.15,
      roughness: 0.22,
    }),
  );

  const fogMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: new THREE.Color(0xfde68a),
      emissiveIntensity: 0.6,
      roughness: 0.15,
    }),
  );

  const reverseMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      emissive: new THREE.Color(0xf8fafc),
      emissiveIntensity: 0.12,
      roughness: 0.18,
    }),
  );

  const brakeLightMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: new THREE.Color(0xef4444),
      emissiveIntensity: 0.85,
      roughness: 0.18,
    }),
  );

  const headlightMaterial = track(
    new THREE.MeshStandardMaterial({
      color: 0xfffbeb,
      emissive: new THREE.Color(0xfff1c4),
      emissiveIntensity: 1.45,
      roughness: 0.12,
    }),
  );

  const isMidEngine = spec.engineBayLocation === 'mid';
  const roofMat =
    spec.visualPreset === 'nsx_na1'
      ? track(
          new THREE.MeshPhysicalMaterial({
            color: 0x0b0e14, // iconic Berlina Black fighter-jet canopy roof!
            metalness: 0.45,
            roughness: 0.12,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05,
          }),
        )
      : paintMaterial;

  const plateMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.plateJdmMap,
      roughness: 0.42,
      metalness: 0.15,
    }),
  );

  const wellMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0b0d11,
      roughness: 0.96,
      metalness: 0.05,
      side: THREE.DoubleSide,
    }),
  );

  const carpetMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x15181e,
      roughness: 0.96,
      metalness: 0.02,
    }),
  );

  const carbonMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1e222a,
      map: textures.carbonWeaveMap,
      roughness: 0.34,
      metalness: 0.42,
    }),
  );

  const brandBadgeHex =
    spec.manufacturer === 'Honda'
      ? 0xb91c1c
      : spec.manufacturer === 'Nissan'
        ? 0xdbe3ec
        : spec.manufacturer === 'Toyota'
          ? 0xe2e8f0
          : 0xcbd5e1;
  const badgeMat = track(
    new THREE.MeshStandardMaterial({
      color: brandBadgeHex,
      metalness: 0.9,
      roughness: 0.18,
    }),
  );

  // --- 1. Lofted Body Shell, Wheel Wells, Two-Tone Cladding & Greenhouse ---
  const loft = buildLoftedCarBody(spec, bp, highDetail);
  track(loft.lowerBodyGeo);
  track(loft.wheelWellGeo);
  track(loft.lodShellGeo);

  const bodyMesh = new THREE.Mesh(loft.lowerBodyGeo, paintMaterial);
  bodyMesh.castShadow = true;
  bodyMesh.receiveShadow = true;
  bodyGroup.add(bodyMesh);

  const wellsMesh = new THREE.Mesh(loft.wheelWellGeo, wellMat);
  bodyGroup.add(wellsMesh);

  if (loft.twoToneSkirtGeo) {
    track(loft.twoToneSkirtGeo);
    const skirtMesh = new THREE.Mesh(loft.twoToneSkirtGeo, lowerSkirtMat);
    skirtMesh.castShadow = true;
    skirtMesh.receiveShadow = true;
    bodyGroup.add(skirtMesh);
  }

  // Side aero skirts + tucked front chin splitter + rear lower diffuser
  const sillGeo = track(new THREE.BoxGeometry(dims.widthM * 0.99, 0.062, dims.wheelBaseM * 0.88));
  const sill = new THREE.Mesh(sillGeo, bp.twoToneHex ? lowerSkirtMat : trimMat);
  sill.position.set(0, loft.rideY + 0.015, 0);
  bodyGroup.add(sill);

  const chinGeo = track(new THREE.BoxGeometry(dims.widthM * bp.noseTaper * 0.86, 0.036, 0.22));
  const chin = new THREE.Mesh(chinGeo, bp.twoToneHex ? lowerSkirtMat : trimMat);
  chin.position.set(0, bp.frontChinY + 0.016, -halfL + 0.14);
  bodyGroup.add(chin);

  const diffGeo = track(new THREE.BoxGeometry(dims.widthM * bp.tailTaper * 0.68, 0.082, 0.15));
  const diffuser = new THREE.Mesh(diffGeo, trimMat);
  diffuser.position.set(0, bp.rearBottomY + 0.03, halfL - 0.06);
  bodyGroup.add(diffuser);

  if (spec.bodyStyle === 'coupe' || spec.bodyStyle === 'roadster') {
    const strakeGeo = track(new THREE.BoxGeometry(0.016, 0.075, 0.16));
    for (const sx of [-0.3, -0.1, 0.1, 0.3]) {
      const st = new THREE.Mesh(strakeGeo, carbonMat);
      st.position.set(sx, bp.rearBottomY + 0.032, halfL - 0.045);
      bodyGroup.add(st);
    }
  }

  // Translucent cabin glass (renders AFTER opaque interior)
  if (loft.upperGreenhouseGeo) {
    track(loft.upperGreenhouseGeo);
    const glassMesh = new THREE.Mesh(loft.upperGreenhouseGeo, glassMat);
    glassMesh.renderOrder = 2;
    bodyGroup.add(glassMesh);
  }

  if (loft.roofGeo) {
    track(loft.roofGeo);
    const roofMesh = new THREE.Mesh(loft.roofGeo, roofMat);
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    bodyGroup.add(roofMesh);

    if (bp.hasSunroofTrim) {
      const sr = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.014, 0.44)), glassMat);
      const rCenterZ = (loft.roofFrontZ + loft.roofRearZ) * 0.5;
      sr.position.set(0, loft.roofY + 0.016, rCenterZ - 0.04);
      const srRim = new THREE.Mesh(track(new THREE.BoxGeometry(0.78, 0.01, 0.46)), trimMat);
      srRim.position.set(0, loft.roofY + 0.012, rCenterZ - 0.04);
      bodyGroup.add(srRim, sr);
    }
  }

  // Sculpted painted C-pillar sail panels (crucial silhouette cue for Chaser/Skyline/Silvia/Supra!)
  if (loft.cPillarGeo) {
    track(loft.cPillarGeo);
    const cPillarMesh = new THREE.Mesh(loft.cPillarGeo, roofMat);
    cPillarMesh.castShadow = true;
    cPillarMesh.receiveShadow = true;
    bodyGroup.add(cPillarMesh);
  }

  // --- 2. Slim Flush A / B / Rear-Quarter Pillars, Roof Weatherstrips & Windshield Header ---
  const cowlZ = loft.cowlZ;
  const roofFrontZ = loft.roofFrontZ;
  const roofRearZ = loft.roofRearZ;
  const rearGlassBaseZ = loft.rearGlassBaseZ;
  const cabinBotY = loft.beltY + 0.016;
  const cabinTopY = loft.roofY - 0.032;
  const botHalfW = loft.sampleOuterHalfWidth((roofFrontZ + roofRearZ) * 0.5) - 0.088;
  const topHalfW = botHalfW * bp.tumblehome;

  const seamMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0b0e13,
      roughness: 0.9,
      metalness: 0.08,
    }),
  );

  const addPillar = (p0: THREE.Vector3, p1: THREE.Vector3, thickness = 0.034, mat: THREE.Material = trimMat) => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const pGeo = track(new THREE.BoxGeometry(thickness, len, thickness * 1.1));
    const mesh = new THREE.Mesh(pGeo, mat);
    mesh.position.copy(p0).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    bodyGroup.add(mesh);
  };

  for (const side of [-1, 1] as const) {
    const aBotX = side * (loft.sampleOuterHalfWidth(cowlZ + 0.02) - 0.084);
    const aTopX = side * (loft.sampleOuterHalfWidth(roofFrontZ) - 0.084) * bp.tumblehome;
    const aBot = new THREE.Vector3(aBotX, cabinBotY, cowlZ + 0.02);
    const aTop = new THREE.Vector3(aTopX, cabinTopY, bp.hasOpenTop ? roofFrontZ + 0.08 : roofFrontZ);
    // Painted outer A-pillar trim strip (Berlina Black on NSX NA1) + dark inner glass gasket
    addPillar(aBot, aTop, 0.036, roofMat);
    addPillar(
      aBot.clone().add(new THREE.Vector3(-side * 0.012, 0, -0.008)),
      aTop.clone().add(new THREE.Vector3(-side * 0.012, 0, -0.008)),
      0.024,
      trimMat,
    );

    // Side window bottom rubber weatherstrip conforming to loft width
    const sealPts: THREE.Vector3[] = [];
    const sEnd = bp.hasOpenTop ? roofRearZ + 0.25 : rearGlassBaseZ - 0.06;
    for (let i = 0; i <= 8; i++) {
      const sz = cowlZ + 0.04 + (i / 8) * Math.max(0.4, sEnd - (cowlZ + 0.04));
      sealPts.push(new THREE.Vector3(side * (loft.sampleOuterHalfWidth(sz) - 0.08), cabinBotY - 0.002, sz));
    }
    addSeamRibbon(bodyGroup, sealPts, 0.02, trimMat, track);

    if (!bp.hasOpenTop) {
      // Curved upper roof-rail rain channel molding
      const railPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const rz = roofFrontZ + t * (roofRearZ - roofFrontZ);
        const rx = side * ((loft.sampleOuterHalfWidth(rz) - 0.084) * bp.tumblehome + 0.008);
        const ry = cabinTopY + Math.sin(t * Math.PI) * bp.roofCrown * 0.92;
        railPts.push(new THREE.Vector3(rx, ry, rz));
      }
      addSeamRibbon(bodyGroup, railPts, 0.02, trimMat, track);

      // Glossy slim B-pillar divider
      const bZ = (roofFrontZ + roofRearZ) * 0.5 + (bp.hasFourDoors ? 0.04 : -0.03);
      const bBot = new THREE.Vector3(side * (loft.sampleOuterHalfWidth(bZ + 0.04) - 0.08), cabinBotY, bZ + 0.04);
      const bTop = new THREE.Vector3(side * ((loft.sampleOuterHalfWidth(bZ) - 0.08) * bp.tumblehome + 0.004), cabinTopY + bp.roofCrown * 0.82, bZ);
      addPillar(bBot, bTop, bp.hasFourDoors ? 0.042 : 0.038, housingDarkMat);

      // 4-door sedan rear quarter window divider bar (Chaser JZX90 / JZX100!)
      if (bp.hasFourDoors) {
        const qZ = roofRearZ - 0.08;
        const qBot = new THREE.Vector3(side * (loft.sampleOuterHalfWidth(qZ + 0.14) - 0.08), cabinBotY, qZ + 0.14);
        const qTop = new THREE.Vector3(side * ((loft.sampleOuterHalfWidth(qZ) - 0.08) * bp.tumblehome + 0.004), cabinTopY + bp.roofCrown * 0.35, qZ);
        addPillar(qBot, qTop, 0.026, trimMat);
      }

      // Slim dark glass gasket lining rear window edge inside C-pillar
      const cBot = new THREE.Vector3(side * (loft.sampleOuterHalfWidth(rearGlassBaseZ) - 0.084), loft.sampleDeckY(rearGlassBaseZ) + 0.01, rearGlassBaseZ);
      const cTop = new THREE.Vector3(side * ((loft.sampleOuterHalfWidth(roofRearZ) - 0.084) * bp.tumblehome), cabinTopY, roofRearZ);
      addPillar(cBot, cTop, 0.026, trimMat);
    }
  }

  // Curved windshield top header rubber seal
  const hdrPts: THREE.Vector3[] = [];
  const hdrZ = bp.hasOpenTop ? roofFrontZ + 0.08 : roofFrontZ;
  for (let i = 0; i <= 8; i++) {
    const s = (i / 8) * 2 - 1;
    hdrPts.push(new THREE.Vector3(s * topHalfW, cabinTopY + 0.01 + (1 - s * s) * bp.roofCrown * 0.45, hdrZ - (1 - s * s) * 0.03));
  }
  addSeamRibbon(bodyGroup, hdrPts, 0.028, trimMat, track);

  // --- 3. Bespoke Per-Model RHD Interior ---
  const gaugeTex = textures.getGaugeClusterMap(spec.visualPreset);
  const interior = buildInterior(
    spec,
    bp,
    cowlZ,
    loft.beltY,
    loft.roofY,
    gaugeTex,
    textures.carbonWeaveMap,
    track,
  );
  bodyGroup.add(interior.group);

  // --- 4. Contoured Swinging Doors + 4-Door Sedan Rear Doors & Crisp Panel Gap Seams ---
  const doorLen = bp.hasFourDoors ? 0.92 : 1.18;
  const doorBotY = loft.rideY + 0.06;
  const doorH = Math.max(0.36, loft.beltY - doorBotY - 0.01);
  const doorY = doorBotY + doorH * 0.5;
  const doorHingeZ = cowlZ + 0.14;
  const doorPivotX = loft.sampleSideX(doorHingeZ, 0.55) + 0.008;
  const doorCardAccentHex =
    spec.visualPreset === 's2000' ||
    spec.visualPreset === 'fd' ||
    spec.visualPreset === 'integra_dc2' ||
    spec.visualPreset === 'nsx_na1'
      ? 0x7f1d1d
      : spec.visualPreset === 'r34' || spec.visualPreset === 'r34_gtr'
        ? 0x1e3a5f
        : 0x262b35;

  const makeDoorPivot = (side: -1 | 1) => {
    const piv = new THREE.Group();
    piv.position.set(side * doorPivotX, doorY, doorHingeZ);

    // Contoured solid double-walled outer door skin matching loft.sampleSideX!
    const skinGeo = buildContouredDoorSkin(
      side,
      doorHingeZ,
      doorLen,
      doorBotY,
      doorH,
      doorPivotX,
      doorY,
      loft,
      track,
    );
    const skin = new THREE.Mesh(skinGeo, paintMaterial);
    skin.castShadow = true;
    skin.receiveShadow = true;

    // Surface-conforming side protective molding strip
    const moldPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const tz = i / 6;
      const wz = doorHingeZ + 0.02 + tz * (doorLen - 0.04);
      const wy = doorBotY + doorH * 0.36;
      const yf = (wy - loft.sampleBottomY(wz)) / Math.max(0.15, loft.sampleDeckY(wz) - loft.sampleBottomY(wz));
      moldPts.push(new THREE.Vector3(side * (loft.sampleSideX(wz, yf) + 0.016 - doorPivotX), wy - doorY, wz - doorHingeZ));
    }
    addSeamRibbon(piv, moldPts, 0.022, bp.twoToneHex ? lowerSkirtMat : trimMat, track);

    // Flush recessed door handle + pocket + keyhole bezel
    const handleZ = doorHingeZ + doorLen * 0.78;
    const handleY = doorBotY + doorH * 0.8;
    const hyf = (handleY - loft.sampleBottomY(handleZ)) / Math.max(0.15, loft.sampleDeckY(handleZ) - loft.sampleBottomY(handleZ));
    const hx = side * (loft.sampleSideX(handleZ, hyf) + 0.016 - doorPivotX);
    const hPocket = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.046, 0.145)), seamMat);
    hPocket.position.set(hx - side * 0.004, handleY - doorY, doorLen * 0.78);
    const handle = new THREE.Mesh(track(new THREE.BoxGeometry(0.02, 0.022, 0.125)), trimMat);
    handle.position.set(hx + side * 0.004, handleY - doorY, doorLen * 0.78);
    const keyhole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.007, 0.007, 0.012, 8)), chromeMat);
    keyhole.rotation.z = Math.PI / 2;
    keyhole.position.set(hx + side * 0.006, handleY - doorY - 0.036, doorLen * 0.78);

    // Sculpted aerodynamic rounded wing mirror (scaled sphere shell + stalk + mirror glass)
    const mirrorZ = doorHingeZ + 0.15;
    const myf = 0.94;
    const mxBase = side * (loft.sampleSideX(mirrorZ, myf) - doorPivotX);
    const stalk = new THREE.Mesh(track(new THREE.BoxGeometry(0.075, 0.028, 0.052)), trimMat);
    stalk.position.set(mxBase + side * 0.035, doorH * 0.5 + 0.01, 0.15);
    const mHousingGeo = track(new THREE.SphereGeometry(0.072, 14, 10));
    mHousingGeo.scale(1.18, 0.62, 0.78);
    const mHousing = new THREE.Mesh(mHousingGeo, paintMaterial);
    mHousing.position.set(mxBase + side * 0.115, doorH * 0.5 + 0.045, 0.155);
    mHousing.castShadow = true;
    const mGlass = new THREE.Mesh(track(new THREE.PlaneGeometry(0.115, 0.058)), mirrorGlassMat);
    mGlass.position.set(mxBase + side * 0.115, doorH * 0.5 + 0.045, 0.212);

    // Inner upholstered door card (swings open WITH door!)
    const card = buildDoorCardMesh(side, doorLen * 0.92, doorH * 0.88, 0x16191f, doorCardAccentHex, track);
    card.position.set(-side * 0.038, 0, doorLen * 0.5);

    piv.add(skin, hPocket, handle, keyhole, stalk, mHousing, mGlass, card);
    bodyGroup.add(piv);
    return piv;
  };

  const leftDoorPivot = makeDoorPivot(-1);
  const rightDoorPivot = makeDoorPivot(1);

  // Panel gap seam lines along body flanks & 4-door sedan rear doors (Chaser JZX90 / JZX100!)
  const addVerticalSideSeam = (side: -1 | 1, zPos: number, yStart: number, yEnd: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 6; i++) {
      const y = yStart + (i / 6) * (yEnd - yStart);
      const yf = (y - loft.sampleBottomY(zPos)) / Math.max(0.15, loft.sampleDeckY(zPos) - loft.sampleBottomY(zPos));
      pts.push(new THREE.Vector3(side * (loft.sampleSideX(zPos, yf) + 0.011), y, zPos));
    }
    addSeamRibbon(bodyGroup, pts, 0.01, seamMat, track);
  };

  for (const side of [-1, 1] as const) {
    // Front fender-to-door shut line & front door rear edge
    addVerticalSideSeam(side, doorHingeZ - 0.005, doorBotY, loft.beltY);
    addVerticalSideSeam(side, doorHingeZ + doorLen + 0.005, doorBotY, loft.beltY);

    // 4-door sedan rear door panel seams, molding continuation & handle!
    if (bp.hasFourDoors) {
      const rDoorEndZ = doorHingeZ + doorLen + 0.78;
      addVerticalSideSeam(side, rDoorEndZ, doorBotY + 0.04, loft.beltY + 0.01);

      const rMoldPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 5; i++) {
        const wz = doorHingeZ + doorLen + 0.02 + (i / 5) * 0.74;
        const wy = doorBotY + doorH * 0.36;
        const yf = (wy - loft.sampleBottomY(wz)) / Math.max(0.15, loft.sampleDeckY(wz) - loft.sampleBottomY(wz));
        rMoldPts.push(new THREE.Vector3(side * (loft.sampleSideX(wz, yf) + 0.016), wy, wz));
      }
      addSeamRibbon(bodyGroup, rMoldPts, 0.022, trimMat, track);

      const rhz = rDoorEndZ - 0.16;
      const rhy = doorBotY + doorH * 0.8;
      const rhyf = (rhy - loft.sampleBottomY(rhz)) / Math.max(0.15, loft.sampleDeckY(rhz) - loft.sampleBottomY(rhz));
      const rhx = side * (loft.sampleSideX(rhz, rhyf) + 0.015);
      const rPocket = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.046, 0.145)), seamMat);
      rPocket.position.set(rhx - side * 0.004, rhy, rhz);
      const rHandle = new THREE.Mesh(track(new THREE.BoxGeometry(0.02, 0.022, 0.125)), trimMat);
      rHandle.position.set(rhx + side * 0.004, rhy, rhz);
      bodyGroup.add(rPocket, rHandle);
    }

    // Horizontal bumper-to-fender panel seams (front & rear)
    for (const [zA, zB] of [
      [loft.frontNoseZ + 0.06, -dims.wheelBaseM * 0.5 - spec.wheels.frontWheelRadiusM * 1.12],
      [dims.wheelBaseM * 0.5 + spec.wheels.rearWheelRadiusM * 1.12, loft.rearTailZ - 0.06],
    ] as const) {
      const seamPts: THREE.Vector3[] = [];
      for (let i = 0; i <= 5; i++) {
        const z = zA + (i / 5) * (zB - zA);
        const y = loft.rideY + 0.25;
        const yf = (y - loft.sampleBottomY(z)) / Math.max(0.15, loft.sampleDeckY(z) - loft.sampleBottomY(z));
        seamPts.push(new THREE.Vector3(side * (loft.sampleSideX(z, yf) + 0.011), y, z));
      }
      addSeamRibbon(bodyGroup, seamPts, 0.009, seamMat, track);
    }
  }

  // --- 5. Pop-Open Hood, Hinges, Gas Struts & Bespoke Engine Bay ---
  const hoodLen = Math.max(0.95, Math.abs(cowlZ - loft.frontNoseZ) - 0.14);
  const hoodW = dims.widthM * bp.noseTaper - 0.24;
  const cowlY = loft.beltY + 0.055;
  const noseY = loft.rideY + bp.noseHeight + 0.01;
  const hoodSlope = Math.atan2(cowlY - noseY, hoodLen);

  const hoodPivot = new THREE.Group();
  hoodPivot.position.set(0, cowlY + 0.01, cowlZ - 0.02);
  bodyGroup.add(hoodPivot);

  const hoodGeo = track(new THREE.BoxGeometry(hoodW, 0.032, hoodLen, 6, 1, 8));
  const hPos = hoodGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < hPos.count; i++) {
    const px = hPos.getX(i);
    const py = hPos.getY(i);
    const pz = hPos.getZ(i);
    const nx = px / Math.max(0.1, hoodW * 0.5);
    const tFront = Math.max(0, Math.min(1, (-pz + hoodLen * 0.5) / hoodLen));
    const taperW = 1 - tFront * (1 - bp.noseTaper) * 0.55;
    hPos.setX(i, px * taperW);
    const drop = -Math.tan(hoodSlope) * (hoodLen * 0.5 - pz);
    const crown = py > 0 ? (1 - nx * nx * 0.7) * bp.hoodCrown : 0;
    hPos.setY(i, py + drop + crown);
  }
  hoodGeo.computeVertexNormals();
  const hoodMesh = new THREE.Mesh(hoodGeo, paintMaterial);
  hoodMesh.position.set(0, 0, -hoodLen * 0.5);
  hoodMesh.castShadow = true;
  hoodMesh.receiveShadow = true;
  hoodPivot.add(hoodMesh);

  // Under-hood hinges & sound-deadening insulation pad
  const hoodPad = new THREE.Mesh(track(new THREE.BoxGeometry(hoodW * 0.78, 0.012, hoodLen * 0.74)), wellMat);
  hoodPad.position.set(0, -0.022, -hoodLen * 0.48);
  hoodPad.rotation.x = -hoodSlope;
  hoodPivot.add(hoodPad);

  for (const side of [-1, 1]) {
    const hinge = new THREE.Mesh(track(new THREE.BoxGeometry(0.024, 0.04, 0.14)), housingDarkMat);
    hinge.position.set(side * (hoodW * 0.42), -0.02, -0.08);
    hoodPivot.add(hinge);
  }

  // Characteristic Hood Details (FC scoop / FD NACA vent / S15 vents / power bulge)
  if (bp.hoodDetail === 'fc_scoop') {
    const scoop = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.055, 0.44)), paintMaterial);
    scoop.position.set(0, -Math.tan(hoodSlope) * hoodLen * 0.52 + 0.032, -hoodLen * 0.48);
    scoop.rotation.x = -hoodSlope;
    const inlet = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.034, 0.05)), trimMat);
    inlet.position.set(0, -Math.tan(hoodSlope) * hoodLen * 0.52 + 0.032, -hoodLen * 0.7);
    hoodPivot.add(scoop, inlet);
  } else if (bp.hoodDetail === 'naca_vent') {
    const vent = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.015, 0.24)), trimMat);
    vent.position.set(0.18, -Math.tan(hoodSlope) * hoodLen * 0.58 + 0.025, -hoodLen * 0.55);
    vent.rotation.x = -hoodSlope;
    hoodPivot.add(vent);
  } else if (bp.hoodDetail === 'vents_s15') {
    const vGeo = track(new THREE.BoxGeometry(0.18, 0.012, 0.22));
    for (const side of [-1, 1]) {
      const vent = new THREE.Mesh(vGeo, trimMat);
      vent.position.set(side * 0.28, -Math.tan(hoodSlope) * hoodLen * 0.42 + 0.028, -hoodLen * 0.42);
      vent.rotation.x = -hoodSlope;
      hoodPivot.add(vent);
    }
  } else if (bp.hoodDetail === 'bulge') {
    const bulge = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.022, hoodLen * 0.62)), paintMaterial);
    bulge.position.set(0, -Math.tan(hoodSlope) * hoodLen * 0.46 + 0.024, -hoodLen * 0.46);
    bulge.rotation.x = -hoodSlope;
    hoodPivot.add(bulge);
  }

  // Bespoke Engine Bay matched to exact engine code (front bay OR rear mid-engine bay on NSX NA1!)
  const trunkLenPreview = spec.bodyStyle === 'hatch' ? 0.5 : isMidEngine ? 0.96 : 0.58;
  const trunkHingeZPreview = halfL - trunkLenPreview - 0.14;
  const engineRes = buildEngineBay({
    spec,
    cowlZ: isMidEngine ? trunkHingeZPreview + trunkLenPreview - 0.06 : cowlZ,
    hoodLen: isMidEngine ? trunkLenPreview - 0.1 : hoodLen,
    hoodW: dims.widthM - 0.42,
    bayBaseY: isMidEngine ? loft.rideY + bp.deckHeight - 0.14 : Math.min(cowlY, noseY) - 0.06,
    intercoolerFinMap: textures.intercoolerFinMap,
    serpentineBeltMap: textures.serpentineBeltMap,
    brushedAlloyMap: textures.brushedAlloyMap,
    track,
  });
  bodyGroup.add(engineRes.group);
  // Start culled when engine lid/hood is closed!
  engineRes.detailGroup.visible = false;

  // Front luggage/radiator bay detail when car is mid-engine (NSX NA1)
  if (isMidEngine) {
    const fBay = new THREE.Mesh(
      track(new THREE.BoxGeometry(hoodW * 0.88, 0.14, hoodLen * 0.72)),
      wellMat,
    );
    fBay.position.set(0, Math.min(cowlY, noseY) - 0.12, cowlZ - hoodLen * 0.48);
    bodyGroup.add(fBay);
  }

  // Hood side panel gap shut lines
  for (const side of [-1, 1] as const) {
    const hSeamPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 7; i++) {
      const t = i / 7;
      const wz = cowlZ - 0.04 - t * hoodLen;
      const taperW = 1 - t * (1 - bp.noseTaper) * 0.55;
      const sx = side * hoodW * 0.5 * taperW;
      hSeamPts.push(new THREE.Vector3(sx, loft.sampleDeckY(wz) + 0.015, wz));
    }
    addSeamRibbon(bodyGroup, hSeamPts, 0.009, seamMat, track);
  }

  // --- 6 & 7. Contoured Wraparound Front & Rear Fascias (All 26 Trims / 20 Models) ---
  const fasciaMats: FasciaMaterials = {
    paintMaterial,
    trimMat,
    lowerSkirtMat,
    housingDarkMat,
    chromeMat,
    clearLensMat,
    grilleMat,
    intercoolerMat,
    amberMat,
    turnLeftMat: turnLeftMaterial,
    turnRightMat: turnRightMaterial,
    fogMat,
    reverseMat,
    brakeLightMaterial,
    headlightMaterial,
    plateMat,
    badgeMat,
    carbonMat,
    wellMat,
  };
  const frontFasciaRes = buildFrontFascia(bodyGroup, spec, bp, loft, fasciaMats, track);
  buildRearFascia(bodyGroup, spec, bp, loft, fasciaMats, track);

  const rHalfW = halfW * bp.tailTaper;

  // --- 8. Flush Contoured Swinging Trunk Lid, Sculpted Wings & Culled Compartment ---
  const trunkLen = trunkLenPreview;
  const trunkW = dims.widthM * bp.tailTaper - 0.32;
  const trunkHingeZ = trunkHingeZPreview;
  const deckTopY = loft.sampleDeckY(trunkHingeZ) + 0.014;

  const trunkPivot = new THREE.Group();
  trunkPivot.position.set(0, deckTopY, trunkHingeZ);
  bodyGroup.add(trunkPivot);

  const trunkLidGeo = buildContouredTrunkLid(trunkHingeZ, trunkLen, trunkW, deckTopY, loft, track);
  const trunkLid = new THREE.Mesh(trunkLidGeo, paintMaterial);
  trunkLid.castShadow = true;
  trunkLid.receiveShadow = true;
  const trunkLiner = new THREE.Mesh(track(new THREE.BoxGeometry(trunkW * 0.86, 0.012, trunkLen * 0.84)), carpetMat);
  trunkLiner.position.set(0, -0.022, trunkLen * 0.48);
  trunkPivot.add(trunkLid, trunkLiner);

  // Trunk shut-line panel seams along left/right edges
  for (const side of [-1, 1] as const) {
    const tSeamPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 5; i++) {
      const tz = i / 5;
      const wz = trunkHingeZ + tz * trunkLen;
      const maxW = Math.min(trunkW * 0.5, loft.sampleOuterHalfWidth(wz) - 0.16);
      tSeamPts.push(new THREE.Vector3(side * maxW, loft.sampleDeckY(wz) + 0.012, wz));
    }
    addSeamRibbon(bodyGroup, tSeamPts, 0.009, seamMat, track);
  }

  // Rear OEM Badge on contoured trunk lid
  const trunkEndOffsetY = loft.sampleDeckY(trunkHingeZ + trunkLen - 0.06) + 0.012 - deckTopY;
  const rearBadge = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.024, 0.012)), badgeMat);
  rearBadge.position.set(0, trunkEndOffsetY + 0.014, trunkLen - 0.06);
  trunkPivot.add(rearBadge);

  // Trunk Hinges
  for (const side of [-1, 1]) {
    const tHinge = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.036, 0.12)), housingDarkMat);
    tHinge.position.set(side * (trunkW * 0.42), -0.022, 0.06);
    trunkPivot.add(tHinge);
  }

  // Sculpted factory / curved hoop rear wings mounted ON trunkPivot
  buildRearWing(trunkPivot, spec, rHalfW, trunkLen - 0.08, trunkEndOffsetY, fasciaMats, track);

  // Recessed Trunk Compartment (floor carpet, spare-tire well cover, shock towers) — lazily culled!
  const trunkDetailGroup = new THREE.Group();
  const tFloor = new THREE.Mesh(track(new THREE.BoxGeometry(trunkW * 0.92, 0.04, trunkLen * 0.92)), carpetMat);
  tFloor.position.set(0, deckTopY - 0.22, trunkHingeZ + trunkLen * 0.48);
  const spareWell = new THREE.Mesh(track(new THREE.CylinderGeometry(0.24, 0.24, 0.018, 16)), wellMat);
  spareWell.position.set(0, deckTopY - 0.196, trunkHingeZ + trunkLen * 0.48);
  const spareHandle = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.016, 0.02)), chromeMat);
  spareHandle.position.set(0, deckTopY - 0.185, trunkHingeZ + trunkLen * 0.62);
  trunkDetailGroup.add(tFloor, spareWell, spareHandle);
  for (const side of [-1, 1]) {
    const rTower = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.18, 0.22)), carpetMat);
    rTower.position.set(side * (trunkW * 0.4), deckTopY - 0.12, trunkHingeZ + 0.18);
    trunkDetailGroup.add(rTower);
  }
  trunkDetailGroup.visible = false;
  bodyGroup.add(trunkDetailGroup);

  // --- 9. Articulated Wipers, Fuel Cap, Antenna & Exhaust Tips ---
  const wiperPivots: THREE.Group[] = [];
  const wiperGeo = track(new THREE.BoxGeometry(0.46, 0.014, 0.016));
  const wPivotGeo = track(new THREE.CylinderGeometry(0.016, 0.018, 0.02, 8));
  for (const [wx, rot] of [[-0.24, -0.06], [0.24, -0.08]] as const) {
    const wPivot = new THREE.Group();
    wPivot.position.set(wx - 0.2, cabinBotY + 0.018, cowlZ + 0.048);
    wPivot.rotation.z = rot;
    const arm = new THREE.Mesh(wiperGeo, trimMat);
    arm.position.set(0.2, 0.002, 0.004);
    const base = new THREE.Mesh(wPivotGeo, trimMat);
    wPivot.add(arm, base);
    bodyGroup.add(wPivot);
    wiperPivots.push(wPivot);
  }

  // Fuel filler door seam (flush contoured rear right quarter)
  const fuelZ = halfL - 0.92;
  const fuelY = loft.beltY - 0.075;
  const fuelYF = (fuelY - loft.sampleBottomY(fuelZ)) / Math.max(0.15, loft.sampleDeckY(fuelZ) - loft.sampleBottomY(fuelZ));
  const fuelCap = new THREE.Mesh(track(new THREE.BoxGeometry(0.012, 0.11, 0.13)), seamMat);
  fuelCap.position.set(loft.sampleSideX(fuelZ, fuelYF) + 0.008, fuelY, fuelZ);
  const fuelLid = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.098, 0.118)), paintMaterial);
  fuelLid.position.set(loft.sampleSideX(fuelZ, fuelYF) + 0.01, fuelY, fuelZ);
  bodyGroup.add(fuelCap, fuelLid);

  // Classic rear radio antenna where authentic
  if (
    [
      'ae86',
      's13',
      's14',
      'r32',
      'r33',
      'r34',
      'r32_gtr',
      'r33_gtr',
      'r34_gtr',
      'jzx90',
      'jzx100',
      'mark2_jzx90',
      'mark2_jzx100',
      'na',
      'nb',
      'fc',
      'civic_eg6',
      'integra_dc2',
    ].includes(spec.visualPreset)
  ) {
    const antZ = halfL - 0.42;
    const ant = new THREE.Mesh(track(new THREE.CylinderGeometry(0.004, 0.006, 0.34, 6)), chromeMat);
    ant.position.set(-(loft.sampleOuterHalfWidth(antZ) - 0.12), loft.sampleDeckY(antZ) + 0.16, antZ);
    ant.rotation.x = 0.18;
    bodyGroup.add(ant);
  }

  // Exhaust tips matching blueprint
  const addTip = (tx: number, r = 0.048) => {
    const outer = new THREE.Mesh(track(new THREE.CylinderGeometry(r, r * 1.05, 0.22, 14)), chromeMat);
    outer.rotation.x = Math.PI / 2;
    outer.position.set(tx, bp.rearBottomY + 0.03, halfL + 0.06);
    const hole = new THREE.Mesh(track(new THREE.CylinderGeometry(r * 0.78, r * 0.78, 0.23, 12)), wellMat);
    hole.rotation.x = Math.PI / 2;
    hole.position.set(tx, bp.rearBottomY + 0.03, halfL + 0.065);
    bodyGroup.add(outer, hole);
  };
  if (bp.exhaust === 'dual_split') {
    addTip(-(rHalfW - 0.34), 0.044);
    addTip(rHalfW - 0.34, 0.044);
  } else if (bp.exhaust === 'twin_side') {
    addTip(rHalfW - 0.36, 0.034);
    addTip(rHalfW - 0.27, 0.034);
  } else {
    addTip(rHalfW - 0.34, 0.054);
  }

  // --- 10. Detailed Wheels, Spec-Matched Brakes, Suspension & Underbody ---
  const wheelRes = buildWheelsAndUnderbody(
    spec,
    bp,
    {
      tireTreadMap: textures.tireTreadMap,
      tireSidewallMap: textures.tireSidewallMap,
      brakeRotorMap: textures.brakeRotorMap,
    },
    highDetail,
    track,
  );
  bodyGroup.add(wheelRes.underbodyGroup);
  for (const w of wheelRes.wheels) {
    lod0Group.add(w.steerPivot);
  }

  // --- 11. Lightweight LOD1 Silhouette Group ---
  const lod1Group = new THREE.Group();
  lod1Group.userData.isLod1 = true;
  const lod1Shell = new THREE.Mesh(loft.lodShellGeo, paintMaterial);
  lod1Group.add(lod1Shell);
  lod1Group.visible = false;
  root.add(lod1Group);

  // --- 12. Soft Ground Contact Shadow ---
  const shadowGeo = track(new THREE.PlaneGeometry(dims.widthM * 1.48, dims.lengthM * 1.18));
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = track(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadowMap,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    }),
  );
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.userData.isContactShadow = true;
  shadow.position.y = 0.028;
  root.add(shadow);

  let targetHoodAngle = 0;
  let currentHoodAngle = 0;
  let targetDoorAngle = 0;
  let currentDoorAngle = 0;
  let targetTrunkAngle = 0;
  let currentTrunkAngle = 0;
  let enginePhase = 0;
  let lightsState: VehicleLightsState = {
    headlights: true,
    turnSignal: 'off',
    reverse: false,
    braking: false,
  };
  let popupAngle = lightsState.headlights ? 0.72 : 0;
  let wipersOn = false;
  let wiperPhase = 0;

  const setSetupVisuals = (setup: FactorySetupValues) => {
    const fCamberRad = (setup.camberFront * Math.PI) / 180;
    const rCamberRad = (setup.camberRear * Math.PI) / 180;
    const rToeRad = (setup.toeRear * Math.PI) / 180;

    for (const w of wheelRes.wheels) {
      const camber = w.isFront ? fCamberRad : rCamberRad;
      w.camberPivot.rotation.z = w.side * camber;
      if (w.isRear) {
        w.steerPivot.rotation.y = w.side * rToeRad * 2.5;
      }
    }
  };

  const updateClosuresAnim = (dt: number) => {
    currentHoodAngle = THREE.MathUtils.damp(currentHoodAngle, targetHoodAngle, 7.5, dt);
    currentDoorAngle = THREE.MathUtils.damp(currentDoorAngle, targetDoorAngle, 7.0, dt);
    currentTrunkAngle = THREE.MathUtils.damp(currentTrunkAngle, targetTrunkAngle, 7.2, dt);

    hoodPivot.rotation.x = currentHoodAngle;
    leftDoorPivot.rotation.y = -currentDoorAngle;
    rightDoorPivot.rotation.y = currentDoorAngle;
    trunkPivot.rotation.x = currentTrunkAngle;

    // Lazy visibility culling (mid-engine bay reveals under trunkPivot lid!)
    if (isMidEngine) {
      engineRes.detailGroup.visible = Math.abs(currentTrunkAngle) > 0.03;
      trunkDetailGroup.visible = false;
    } else {
      engineRes.detailGroup.visible = currentHoodAngle > 0.03;
      trunkDetailGroup.visible = Math.abs(currentTrunkAngle) > 0.03;
    }
  };

  const lugCount = spec.wheels.frontRimInch <= 14 ? 4 : 5;
  const technicalInfo: VehicleTechnicalInfo = {
    engineCode: spec.engine.code,
    engineVariantId: engineRes.engineVariantId,
    interiorStyleId: interior.interiorStyleId,
    frontSuspension: wheelRes.frontLayout,
    rearSuspension: wheelRes.rearLayout,
    frontRotorMm: wheelRes.frontRotorMm,
    rearRotorMm: wheelRes.rearRotorMm,
    frontPistons: wheelRes.frontPistons,
    rearPistons: wheelRes.rearPistons,
    rimSpokes: spec.wheels.rimSpokes,
    lugCount,
    hasDoorPivots: true,
    hasTrunkPivot: true,
    hasHoodHinges: true,
    hasAnimatedPulleys: engineRes.pulleys.length > 0,
    hasCoolingFans: engineRes.coolingFans.length > 0,
    hasPopupHeadlights: frontFasciaRes.popupLids.length > 0,
    hasAnimatedWipers: wiperPivots.length > 0,
    hasAnimatedGaugeNeedles: true,
    engineBayLocation: isMidEngine ? 'mid' : 'front',
  };

  return {
    root,
    bodyGroup,
    hoodPivot,
    doorPivots: { left: leftDoorPivot, right: rightDoorPivot },
    trunkPivot,
    engineDetailGroup: engineRes.detailGroup,
    trunkDetailGroup,
    wheels: wheelRes.wheels,
    driveshaft: wheelRes.driveshaft,
    steeringWheelPivot: interior.steeringWheelPivot,
    driverEyeLocal: interior.driverEyeLocal,
    paintMaterial,
    brakeLightMaterial,
    headlightMaterial,
    technicalInfo,
    setSetupVisuals,
    setHoodOpen: (open: boolean) => {
      targetHoodAngle = open ? 0.76 : 0;
    },
    setDoorsOpen: (open: boolean) => {
      targetDoorAngle = open ? 0.98 : 0;
    },
    setTrunkOpen: (open: boolean) => {
      targetTrunkAngle = open ? -0.94 : 0;
    },
    setLightsState: (state: VehicleLightsState) => {
      lightsState = { ...state };
    },
    setWipersOn: (on: boolean) => {
      wipersOn = on;
    },
    updateLightsAndWipers: (dt: number, timeSec: number, rpm = 850, speedKmh = 0) => {
      // Headlights & articulated pop-up pods
      const targetPopup = lightsState.headlights ? 0.72 : 0;
      popupAngle = THREE.MathUtils.damp(popupAngle, targetPopup, 8.5, dt);
      for (const lid of frontFasciaRes.popupLids) {
        lid.rotation.x = popupAngle;
      }
      headlightMaterial.emissiveIntensity = lightsState.headlights ? 1.8 : 0.12;
      fogMat.emissiveIntensity = lightsState.headlights ? 0.85 : 0.08;
      reverseMat.emissiveIntensity = lightsState.reverse ? 2.4 : 0.1;
      brakeLightMaterial.emissiveIntensity = lightsState.braking
        ? 3.1
        : lightsState.headlights
          ? 0.95
          : 0.25;

      // Turn signal / hazard blink at ~1.6 Hz
      const blinkOn = Math.floor(timeSec * 3.2) % 2 === 0;
      const leftOn =
        blinkOn && (lightsState.turnSignal === 'left' || lightsState.turnSignal === 'hazard');
      const rightOn =
        blinkOn && (lightsState.turnSignal === 'right' || lightsState.turnSignal === 'hazard');
      turnLeftMaterial.emissiveIntensity = leftOn ? 2.6 : lightsState.headlights ? 0.25 : 0.08;
      turnRightMaterial.emissiveIntensity = rightOn ? 2.6 : lightsState.headlights ? 0.25 : 0.08;

      // Animated windshield wipers
      if (wipersOn) {
        wiperPhase += dt * 4.4;
      } else {
        wiperPhase = THREE.MathUtils.damp(wiperPhase, 0, 8.0, dt);
      }
      const sweep = wipersOn ? (Math.sin(wiperPhase) * 0.5 + 0.5) * 1.15 : wiperPhase;
      for (let i = 0; i < wiperPivots.length; i++) {
        wiperPivots[i].rotation.z = (i === 0 ? -0.06 : -0.08) + sweep;
      }

      // Live dashboard gauge needles (tachometer & speedometer)
      const rpmRatio = THREE.MathUtils.clamp(rpm / Math.max(4000, spec.engine.redlineRpm), 0, 1.05);
      const speedRatio = THREE.MathUtils.clamp(speedKmh / 240, 0, 1.05);
      interior.tachNeedlePivot.rotation.z = 2.1 - rpmRatio * 4.2;
      interior.speedNeedlePivot.rotation.z = 2.1 - speedRatio * 4.2;
    },
    updateHoodAnim: updateClosuresAnim,
    updateClosuresAnim,
    updateEngineAnim: (dt: number, rpm: number, throttle: number) => {
      if (!engineRes.detailGroup.visible) return;
      const safeRpm = Math.max(700, rpm);
      const omega = (safeRpm / 1000) * 9.5;
      for (let i = 0; i < engineRes.pulleys.length; i++) {
        engineRes.pulleys[i].rotation.z += omega * dt * (i === 2 ? 1.5 : 1.0);
      }
      for (let i = 0; i < engineRes.coolingFans.length; i++) {
        engineRes.coolingFans[i].rotation.z -= (12 + safeRpm * 0.004) * dt;
      }
      if (engineRes.beltMaterial.map) {
        engineRes.beltMaterial.map.offset.y = (engineRes.beltMaterial.map.offset.y + omega * dt * 0.14) % 1;
      }
      enginePhase += dt * (28 + safeRpm * 0.008);
      const amp = 0.0014 + throttle * 0.0022;
      engineRes.engineBlockGroup.position.x = Math.sin(enginePhase) * amp;
      engineRes.engineBlockGroup.position.y = Math.cos(enginePhase * 1.3) * amp * 0.6;
    },
    updateSuspensionVisuals: (
      rollRad: number,
      pitchRad: number,
      steerAngleRad: number,
      rearSpinAvgRad = 0,
      throttle = 0,
      brake = 0,
      handbrake = false,
    ) => {
      interior.steeringWheelPivot.rotation.z = steerAngleRad * 4.2;
      interior.handbrakePivot.rotation.x = handbrake ? 0.55 : 0;
      interior.brakePedalPivot.rotation.x = brake * 0.34;
      interior.throttlePedalPivot.rotation.x = throttle * 0.36;
      interior.shifterPivot.rotation.x = (throttle - brake) * 0.06;

      // Driveshaft rotates with rear axle!
      wheelRes.driveshaft.rotation.y = rearSpinAvgRad * spec.transmission.finalDrive;

      for (const w of wheelRes.wheels) {
        const endPitch = w.isFront ? pitchRad : -pitchRad;
        const compress = THREE.MathUtils.clamp((w.side * rollRad + endPitch) * 0.65, -0.055, 0.055);
        w.suspensionArm.rotation.z = w.side * compress * 2.4;
        if (w.upperArm) {
          w.upperArm.rotation.z = w.side * compress * 2.0;
        }
        w.coilSpring.scale.y = THREE.MathUtils.clamp(1 + compress * 4.2, 0.8, 1.2);
        w.damperRod.position.y = 0.2 + compress * 0.45;
        if (w.tieRod) {
          w.tieRod.rotation.y = steerAngleRad * 0.45;
        }
      }
    },
    setLodDistance: (distM: number, highDistM: number) => {
      const useHigh = distM <= highDistM;
      lod0Group.visible = useHigh;
      lod1Group.visible = !useHigh;
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
