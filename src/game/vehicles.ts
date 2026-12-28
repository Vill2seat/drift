import * as THREE from 'three';
import type { FactorySetupValues, VehicleConfig } from '../shared/vehicles/types.ts';
import { CAR_BLUEPRINTS } from './carBuilder/blueprints.ts';
import { buildLoftedCarBody } from './carBuilder/bodyLoft.ts';
import { buildEngineBay } from './carBuilder/engines.ts';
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
  updateHoodAnim: (dt: number) => void;
  updateClosuresAnim: (dt: number) => void;
  updateEngineAnim: (dt: number, rpm: number, throttle: number) => void;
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
      emissiveIntensity: 0.72,
      roughness: 0.22,
    }),
  );

  const fogMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xfef9c3,
      emissive: new THREE.Color(0xfde68a),
      emissiveIntensity: 0.85,
      roughness: 0.15,
    }),
  );

  const reverseMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      emissive: new THREE.Color(0xf8fafc),
      emissiveIntensity: 0.22,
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

  // Side aero skirts + front chin splitter + rear lower diffuser
  const sillGeo = track(new THREE.BoxGeometry(dims.widthM + 0.025, 0.065, dims.wheelBaseM * 0.92));
  const sill = new THREE.Mesh(sillGeo, bp.twoToneHex ? lowerSkirtMat : trimMat);
  sill.position.set(0, loft.rideY + 0.015, 0);
  bodyGroup.add(sill);

  const chinGeo = track(new THREE.BoxGeometry(dims.widthM * bp.noseTaper + 0.04, 0.042, 0.24));
  const chin = new THREE.Mesh(chinGeo, bp.twoToneHex ? lowerSkirtMat : trimMat);
  chin.position.set(0, bp.frontChinY + 0.02, -halfL + 0.06);
  bodyGroup.add(chin);

  const diffGeo = track(new THREE.BoxGeometry(dims.widthM * bp.tailTaper * 0.72, 0.09, 0.16));
  const diffuser = new THREE.Mesh(diffGeo, trimMat);
  diffuser.position.set(0, bp.rearBottomY + 0.03, halfL - 0.02);
  bodyGroup.add(diffuser);

  if (spec.bodyStyle === 'coupe' || spec.bodyStyle === 'roadster') {
    const strakeGeo = track(new THREE.BoxGeometry(0.018, 0.085, 0.18));
    for (const sx of [-0.32, -0.11, 0.11, 0.32]) {
      const st = new THREE.Mesh(strakeGeo, carbonMat);
      st.position.set(sx, bp.rearBottomY + 0.035, halfL - 0.01);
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
    const roofMesh = new THREE.Mesh(loft.roofGeo, paintMaterial);
    roofMesh.castShadow = true;
    roofMesh.receiveShadow = true;
    bodyGroup.add(roofMesh);

    if (bp.hasSunroofTrim) {
      const sr = new THREE.Mesh(track(new THREE.BoxGeometry(0.76, 0.015, 0.44)), glassMat);
      const rCenterZ = (-halfL * bp.roofFrontFrac + -halfL * bp.roofRearFrac) * 0.5;
      sr.position.set(0, loft.roofY + 0.028, rCenterZ - 0.06);
      bodyGroup.add(sr);
    }
  }

  // --- 2. A / B / C Pillars, Window Seals & Windshield Header ---
  const botHalfW = halfW - 0.085;
  const topHalfW = botHalfW * bp.tumblehome;
  const cowlZ = loft.cowlZ;
  const roofFrontZ = -halfL * bp.roofFrontFrac;
  const roofRearZ = -halfL * bp.roofRearFrac;
  const cabinBotY = loft.beltY + 0.015;
  const cabinTopY = loft.roofY - 0.035;

  const addPillar = (p0: THREE.Vector3, p1: THREE.Vector3, thickness = 0.046) => {
    const dir = new THREE.Vector3().subVectors(p1, p0);
    const len = dir.length();
    const pGeo = track(new THREE.BoxGeometry(thickness, len, thickness * 1.15));
    const mesh = new THREE.Mesh(pGeo, trimMat);
    mesh.position.copy(p0).addScaledVector(dir, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    bodyGroup.add(mesh);
  };

  for (const side of [-1, 1] as const) {
    const aBot = new THREE.Vector3(side * (botHalfW + 0.005), cabinBotY, cowlZ + 0.02);
    const aTop = new THREE.Vector3(side * (topHalfW + 0.005), cabinTopY, bp.hasOpenTop ? roofFrontZ + 0.08 : roofFrontZ);
    addPillar(aBot, aTop, 0.042);

    // Side window bottom rubber seal strip
    const seal = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.026, 0.018, 1.38)),
      trimMat,
    );
    seal.position.set(side * (botHalfW + 0.01), cabinBotY - 0.005, cowlZ + 0.72);
    bodyGroup.add(seal);

    if (!bp.hasOpenTop) {
      const bZ = (roofFrontZ + roofRearZ) * 0.5 + (spec.bodyStyle === 'sedan' ? 0.06 : -0.02);
      const bBot = new THREE.Vector3(side * (botHalfW + 0.005), cabinBotY, bZ + 0.05);
      const bTop = new THREE.Vector3(side * (topHalfW + 0.005), cabinTopY, bZ);
      addPillar(bBot, bTop, 0.05);

      const rearGlassBaseZ = Math.min(
        -halfL * bp.deckEndFrac - 0.04,
        roofRearZ + (spec.bodyStyle === 'hatch' ? 0.85 : spec.bodyStyle === 'sedan' ? 0.56 : 0.66),
      );
      const cBot = new THREE.Vector3(side * (botHalfW + 0.005), cabinBotY + 0.02, rearGlassBaseZ);
      const cTop = new THREE.Vector3(side * (topHalfW + 0.005), cabinTopY, roofRearZ);
      addPillar(cBot, cTop, spec.bodyStyle === 'sedan' ? 0.058 : 0.065);
    }
  }

  // Windshield top header rubber seal
  const header = new THREE.Mesh(
    track(new THREE.BoxGeometry(topHalfW * 2.04, 0.042, 0.048)),
    trimMat,
  );
  header.position.set(0, cabinTopY + 0.01, bp.hasOpenTop ? roofFrontZ + 0.08 : roofFrontZ);
  bodyGroup.add(header);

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

  // --- 4. Swinging Left & Right Doors (outer skin, molding, handle, mirror, inner door card!) ---
  const doorLen = spec.bodyStyle === 'sedan' ? 0.96 : 1.18;
  const doorH = Math.max(0.36, (loft.beltY - loft.rideY) * 0.86);
  const doorY = loft.beltY - doorH * 0.5 - 0.02;
  const doorHingeZ = cowlZ + 0.14;
  const doorCardAccentHex =
    spec.visualPreset === 's2000' || spec.visualPreset === 'fd'
      ? 0x7f1d1d
      : spec.visualPreset === 'r34'
        ? 0x1e3a5f
        : 0x262b35;

  const makeDoorPivot = (side: -1 | 1) => {
    const piv = new THREE.Group();
    piv.position.set(side * (halfW - 0.02), doorY, doorHingeZ);

    // Outer painted door skin sitting flush along flank
    const skin = new THREE.Mesh(track(new THREE.BoxGeometry(0.032, doorH, doorLen)), paintMaterial);
    skin.position.set(side * 0.008, 0, doorLen * 0.5);
    skin.castShadow = true;

    // Factory side protective molding strip
    const molding = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.028, doorLen * 0.96)), trimMat);
    molding.position.set(side * 0.025, -doorH * 0.12, doorLen * 0.5);

    // Molded door handle + keyhole bezel
    const handle = new THREE.Mesh(track(new THREE.BoxGeometry(0.028, 0.028, 0.145)), trimMat);
    handle.position.set(side * 0.028, doorH * 0.28, doorLen * 0.78);
    const keyhole = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 0.012, 8)), chromeMat);
    keyhole.rotation.z = Math.PI / 2;
    keyhole.position.set(side * 0.032, doorH * 0.21, doorLen * 0.78);

    // Aerodynamic wing mirror with stalk & reflective mirror glass face
    const stalk = new THREE.Mesh(track(new THREE.BoxGeometry(0.075, 0.032, 0.055)), trimMat);
    stalk.position.set(side * 0.03, doorH * 0.54, 0.12);
    const mHousing = new THREE.Mesh(track(new THREE.BoxGeometry(0.145, 0.088, 0.115)), paintMaterial);
    mHousing.position.set(side * 0.105, doorH * 0.6, 0.12);
    const mGlass = new THREE.Mesh(track(new THREE.PlaneGeometry(0.12, 0.068)), mirrorGlassMat);
    mGlass.position.set(side * 0.105, doorH * 0.6, 0.179);

    // Inner upholstered door card (swings open WITH door!)
    const card = buildDoorCardMesh(side, doorLen * 0.94, doorH * 0.9, 0x16191f, doorCardAccentHex, track);
    card.position.set(-side * 0.032, 0, doorLen * 0.5);

    piv.add(skin, molding, handle, keyhole, stalk, mHousing, mGlass, card);
    bodyGroup.add(piv);
    return piv;
  };

  const leftDoorPivot = makeDoorPivot(-1);
  const rightDoorPivot = makeDoorPivot(1);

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

  // Bespoke Engine Bay matched to exact engine code
  const engineRes = buildEngineBay({
    spec,
    cowlZ,
    hoodLen,
    hoodW: dims.widthM - 0.42,
    bayBaseY: Math.min(cowlY, noseY) - 0.06,
    intercoolerFinMap: textures.intercoolerFinMap,
    serpentineBeltMap: textures.serpentineBeltMap,
    brushedAlloyMap: textures.brushedAlloyMap,
    track,
  });
  bodyGroup.add(engineRes.group);
  // Start culled when hood is closed!
  engineRes.detailGroup.visible = false;

  // --- 6. Front Fascia with Internal Headlight Optics (Reflector + Projector + Clear Lens) ---
  const frontZ = -halfL - 0.018;
  const fHalfW = halfW * bp.noseTaper;
  const hlY = loft.rideY + bp.noseHeight - 0.055;

  const addHeadlightHousing = (x: number, y: number, w: number, h: number, rotY = 0, round = false) => {
    const grp = new THREE.Group();
    if (round) {
      const bowl = new THREE.Mesh(track(new THREE.CylinderGeometry(h * 0.54, h * 0.4, 0.075, 14)), chromeMat);
      bowl.rotation.x = Math.PI / 2;
      const bulb = new THREE.Mesh(track(new THREE.SphereGeometry(h * 0.24, 10, 8)), headlightMaterial);
      bulb.position.z = -0.022;
      const rim = new THREE.Mesh(track(new THREE.TorusGeometry(h * 0.54, 0.012, 6, 14)), housingDarkMat);
      rim.position.z = -0.032;
      const lens = new THREE.Mesh(track(new THREE.CylinderGeometry(h * 0.54, h * 0.54, 0.012, 14)), clearLensMat);
      lens.rotation.x = Math.PI / 2;
      lens.position.z = -0.036;
      grp.add(bowl, bulb, rim, lens);
    } else {
      const back = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.025, h + 0.02, 0.072)), housingDarkMat);
      // Internal chrome parabolic reflector & projector optics
      const refl = new THREE.Mesh(track(new THREE.BoxGeometry(w - 0.02, h - 0.016, 0.014)), chromeMat);
      refl.position.z = -0.008;
      const proj = new THREE.Mesh(track(new THREE.CylinderGeometry(h * 0.34, h * 0.34, 0.038, 12)), headlightMaterial);
      proj.rotation.x = Math.PI / 2;
      proj.position.set(w * 0.16, 0, -0.016);
      const hiBeam = new THREE.Mesh(track(new THREE.CylinderGeometry(h * 0.24, h * 0.24, 0.034, 10)), headlightMaterial);
      hiBeam.rotation.x = Math.PI / 2;
      hiBeam.position.set(-w * 0.2, 0, -0.015);
      // Clear outer glass lens
      const clearGlass = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.005, h + 0.005, 0.01)), clearLensMat);
      clearGlass.position.z = -0.038;
      grp.add(back, refl, proj, hiBeam, clearGlass);
    }
    grp.position.set(x, y, frontZ);
    grp.rotation.y = rotY;
    bodyGroup.add(grp);
  };

  if (bp.headlight === 'popup') {
    const podGeo = track(new THREE.BoxGeometry(0.32, 0.026, 0.24));
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(podGeo, paintMaterial);
      pod.position.set(side * (fHalfW - 0.28), noseY + 0.008, -halfL + 0.22);
      pod.rotation.x = -hoodSlope;
      const seam = new THREE.Mesh(track(new THREE.BoxGeometry(0.33, 0.008, 0.25)), trimMat);
      seam.position.set(side * (fHalfW - 0.28), noseY + 0.004, -halfL + 0.22);
      seam.rotation.x = -hoodSlope;
      bodyGroup.add(seam, pod);
      const turn = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.24, 0.055, 0.04)),
        bp.amberCorners ? amberMat : headlightMaterial,
      );
      turn.position.set(side * (fHalfW - 0.28), hlY - 0.08, frontZ);
      bodyGroup.add(turn);
    }
  } else if (bp.headlight === 'swept_s15') {
    addHeadlightHousing(-(fHalfW - 0.29), hlY + 0.02, 0.42, 0.088, 0.22);
    addHeadlightHousing(fHalfW - 0.29, hlY + 0.02, 0.42, 0.088, -0.22);
  } else if (bp.headlight === 'angry_s14') {
    addHeadlightHousing(-(fHalfW - 0.29), hlY + 0.02, 0.4, 0.072, 0.16);
    addHeadlightHousing(fHalfW - 0.29, hlY + 0.02, 0.4, 0.072, -0.16);
  } else if (bp.headlight === 'box_s13') {
    addHeadlightHousing(-(fHalfW - 0.29), hlY + 0.01, 0.36, 0.095, 0.04);
    addHeadlightHousing(fHalfW - 0.29, hlY + 0.01, 0.36, 0.095, -0.04);
  } else if (bp.headlight === 'r32_thin' || bp.headlight === 'r33_slim') {
    const h = bp.headlight === 'r32_thin' ? 0.078 : 0.084;
    addHeadlightHousing(-(fHalfW - 0.3), hlY + 0.025, 0.38, h, 0.06);
    addHeadlightHousing(fHalfW - 0.3, hlY + 0.025, 0.38, h, -0.06);
  } else if (bp.headlight === 'twin_r34') {
    addHeadlightHousing(-(fHalfW - 0.28), hlY + 0.03, 0.38, 0.11, 0.06);
    addHeadlightHousing(fHalfW - 0.28, hlY + 0.03, 0.38, 0.11, -0.06);
  } else if (bp.headlight === 'smooth_jzx90' || bp.headlight === 'wide_jzx100') {
    const h = bp.headlight === 'wide_jzx100' ? 0.11 : 0.092;
    addHeadlightHousing(-(fHalfW - 0.36), hlY + 0.025, 0.38, h, 0.05);
    addHeadlightHousing(fHalfW - 0.36, hlY + 0.025, 0.38, h, -0.05);
  } else if (bp.headlight === 'quad_supra') {
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.105, 0.055)), housingDarkMat);
      pod.position.set(side * (fHalfW - 0.31), hlY + 0.02, frontZ + 0.005);
      pod.rotation.y = -side * 0.22;
      bodyGroup.add(pod);
      addHeadlightHousing(side * (fHalfW - 0.22), hlY + 0.02, 0.1, 0.075, -side * 0.22, true);
      addHeadlightHousing(side * (fHalfW - 0.35), hlY + 0.02, 0.1, 0.068, -side * 0.22, true);
    }
  } else if (bp.headlight === 'round_s2000') {
    addHeadlightHousing(-(fHalfW - 0.28), hlY + 0.02, 0.38, 0.088, 0.24);
    addHeadlightHousing(fHalfW - 0.28, hlY + 0.02, 0.38, 0.088, -0.24);
  }

  if (bp.amberCorners && bp.headlight !== 'popup') {
    const cGeo = track(new THREE.BoxGeometry(0.095, 0.095, 0.075));
    for (const side of [-1, 1]) {
      const corner = new THREE.Mesh(cGeo, amberMat);
      corner.position.set(side * (fHalfW - 0.085), hlY + 0.025, frontZ + 0.015);
      bodyGroup.add(corner);
    }
  }

  // Upper grille + Front OEM Emblem Badge
  const upperGrille = new THREE.Mesh(
    track(new THREE.BoxGeometry(Math.min(0.68, fHalfW * 0.85), 0.085, 0.05)),
    grilleMat,
  );
  upperGrille.position.set(0, hlY + 0.018, frontZ);
  bodyGroup.add(upperGrille);

  const frontBadge = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 12)), badgeMat);
  frontBadge.rotation.x = Math.PI / 2;
  frontBadge.position.set(0, noseY + 0.012, frontZ + 0.075);
  bodyGroup.add(frontBadge);

  if (bp.hasChromeGrilleBar) {
    const bar = new THREE.Mesh(track(new THREE.BoxGeometry(Math.min(0.64, fHalfW * 0.8), 0.022, 0.06)), chromeMat);
    bar.position.set(0, hlY + 0.018, frontZ - 0.005);
    bodyGroup.add(bar);
  }

  // Lower bumper mouth + intercooler + fog lights
  const mouthW = fHalfW * 1.16;
  const mouthH = Math.max(0.11, (hlY - bp.frontChinY) * 0.56);
  const mouth = new THREE.Mesh(track(new THREE.BoxGeometry(mouthW, mouthH, 0.045)), grilleMat);
  mouth.position.set(0, bp.frontChinY + mouthH * 0.72, frontZ + 0.005);
  bodyGroup.add(mouth);

  if (bp.hasIntercooler) {
    const ic = new THREE.Mesh(track(new THREE.BoxGeometry(mouthW * 0.76, mouthH * 0.82, 0.04)), intercoolerMat);
    ic.position.set(0, bp.frontChinY + mouthH * 0.72, frontZ + 0.02);
    bodyGroup.add(ic);
  }

  if (bp.hasFogLights) {
    const fogGeo = track(new THREE.CylinderGeometry(0.036, 0.036, 0.04, 12));
    fogGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const fog = new THREE.Mesh(fogGeo, fogMat);
      fog.position.set(side * (fHalfW - 0.2), bp.frontChinY + mouthH * 0.72, frontZ);
      bodyGroup.add(fog);
    }
  }

  // --- 7. Rear Fascia with Internal Taillight Structure ---
  const rearZ = halfL + 0.015;
  const rHalfW = halfW * bp.tailTaper;
  const tlY = loft.rideY + bp.deckHeight - 0.14;

  const addLicensePlate = (py: number) => {
    const pFrame = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.17, 0.025)), housingDarkMat);
    const pFace = new THREE.Mesh(track(new THREE.PlaneGeometry(0.33, 0.15)), plateMat);
    pFace.position.z = 0.016;
    const grp = new THREE.Group();
    grp.add(pFrame, pFace);
    grp.position.set(0, py, rearZ + 0.008);
    bodyGroup.add(grp);
  };

  if (bp.taillight === 'quad_r34' || bp.taillight === 'quad_r32' || bp.taillight === 'r33_quad') {
    const outerR = bp.taillight === 'quad_r34' ? 0.088 : 0.072;
    const innerR = bp.taillight === 'quad_r34' ? 0.066 : 0.068;
    const outerGeo = track(new THREE.CylinderGeometry(outerR, outerR, 0.05, 16));
    outerGeo.rotateX(Math.PI / 2);
    const innerGeo = track(new THREE.CylinderGeometry(innerR, innerR, 0.05, 16));
    innerGeo.rotateX(Math.PI / 2);
    const housings = [
      { x: -(rHalfW - 0.21), g: outerGeo, r: outerR },
      { x: -(rHalfW - 0.4), g: innerGeo, r: innerR },
      { x: rHalfW - 0.4, g: innerGeo, r: innerR },
      { x: rHalfW - 0.21, g: outerGeo, r: outerR },
    ];
    for (const h of housings) {
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(h.r + 0.008, 0.012, 6, 16)), housingDarkMat);
      ring.position.set(h.x, tlY, rearZ + 0.022);
      const lamp = new THREE.Mesh(h.g, brakeLightMaterial);
      lamp.position.set(h.x, tlY, rearZ);
      const innerRefl = new THREE.Mesh(
        track(new THREE.TorusGeometry(h.r * 0.56, 0.008, 6, 14)),
        chromeMat,
      );
      innerRefl.position.set(h.x, tlY, rearZ + 0.026);
      bodyGroup.add(lamp, ring, innerRefl);
    }
    addLicensePlate(tlY - 0.14);
  } else if (bp.taillight === 'bar_jzx90' || bp.taillight === 'bar_jzx100') {
    const barW = rHalfW * 1.82;
    const bar = new THREE.Mesh(track(new THREE.BoxGeometry(barW, 0.125, 0.055)), brakeLightMaterial);
    bar.position.set(0, tlY, rearZ);
    const revBar = new THREE.Mesh(track(new THREE.BoxGeometry(barW * 0.44, 0.045, 0.06)), reverseMat);
    revBar.position.set(0, tlY + 0.035, rearZ);
    const garnish = new THREE.Mesh(track(new THREE.BoxGeometry(barW * 0.5, 0.028, 0.065)), chromeMat);
    garnish.position.set(0, tlY + 0.075, rearZ);
    bodyGroup.add(bar, revBar, garnish);
    addLicensePlate(tlY - 0.15);
  } else if (bp.taillight === 'oval_supra') {
    const podGeo = track(new THREE.CylinderGeometry(0.038, 0.038, 0.05, 10));
    podGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const panel = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.115, 0.05)), housingDarkMat);
      panel.position.set(side * (rHalfW - 0.34), tlY, rearZ);
      bodyGroup.add(panel);
      for (let p = 0; p < 4; p++) {
        const px = side * (rHalfW - 0.18 - p * 0.1);
        const lamp = new THREE.Mesh(podGeo, p === 3 ? amberMat : brakeLightMaterial);
        lamp.position.set(px, tlY, rearZ + 0.014);
        bodyGroup.add(lamp);
      }
    }
    addLicensePlate(tlY - 0.12);
  } else if (bp.taillight === 'blackout_fd') {
    const strip = new THREE.Mesh(track(new THREE.BoxGeometry(rHalfW * 1.84, 0.125, 0.055)), housingDarkMat);
    strip.position.set(0, tlY + 0.01, rearZ);
    bodyGroup.add(strip);
    const pGeo = track(new THREE.CylinderGeometry(0.038, 0.038, 0.04, 12));
    pGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      for (const off of [0.18, 0.34, 0.5]) {
        const bulb = new THREE.Mesh(pGeo, brakeLightMaterial);
        bulb.position.set(side * (rHalfW - off), tlY + 0.01, rearZ + 0.02);
        bodyGroup.add(bulb);
      }
    }
    addLicensePlate(tlY - 0.15);
  } else if (bp.taillight === 'pill_na') {
    const tGeo = track(new THREE.BoxGeometry(0.32, 0.095, 0.05));
    for (const side of [-1, 1]) {
      const l = new THREE.Mesh(tGeo, brakeLightMaterial);
      l.position.set(side * (rHalfW - 0.25), tlY, rearZ);
      const rev = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 0.04, 0.055)), amberMat);
      rev.position.set(side * (rHalfW - 0.14), tlY, rearZ + 0.005);
      bodyGroup.add(l, rev);
    }
    addLicensePlate(tlY - 0.02);
  } else if (bp.taillight === 'grid_fc' || bp.taillight === 'panda_ae86') {
    const mid = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.12, 0.05)), housingDarkMat);
    mid.position.set(0, tlY, rearZ);
    bodyGroup.add(mid);
    for (const side of [-1, 1]) {
      const brick = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.11, 0.055)), brakeLightMaterial);
      brick.position.set(side * (rHalfW - 0.28), tlY, rearZ);
      const topTurn = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.04, 0.06)), amberMat);
      topTurn.position.set(side * (rHalfW - 0.2), tlY + 0.032, rearZ);
      bodyGroup.add(brick, topTurn);
    }
    addLicensePlate(tlY - 0.14);
  } else {
    const w = bp.taillight === 'wide_s14' ? 0.5 : 0.42;
    const h = bp.taillight === 'twin_s2000' ? 0.095 : 0.115;
    for (const side of [-1, 1]) {
      const housing = new THREE.Mesh(track(new THREE.BoxGeometry(w + 0.02, h + 0.02, 0.055)), housingDarkMat);
      housing.position.set(side * (rHalfW - w * 0.58), tlY, rearZ);
      const lamp = new THREE.Mesh(track(new THREE.BoxGeometry(w, h, 0.04)), brakeLightMaterial);
      lamp.position.set(side * (rHalfW - w * 0.58), tlY, rearZ + 0.014);
      const reflBar = new THREE.Mesh(track(new THREE.BoxGeometry(w * 0.72, 0.012, 0.044)), chromeMat);
      reflBar.position.set(side * (rHalfW - w * 0.58), tlY - 0.02, rearZ + 0.016);
      bodyGroup.add(housing, lamp, reflBar);
    }
    if (bp.taillight === 'twin_s15') {
      const revL = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.05, 0.045)), reverseMat);
      revL.position.set(-(rHalfW - 0.46), tlY + 0.02, rearZ + 0.016);
      const revR = revL.clone();
      revR.position.x = rHalfW - 0.46;
      bodyGroup.add(revL, revR);
    }
    addLicensePlate(tlY - 0.13);
  }

  // --- 8. Swinging Trunk Lid (with hinges, liner, OEM badge & factory wing!) + Culled Compartment ---
  const deckTopY = loft.rideY + bp.deckHeight + 0.015;
  const trunkLen = spec.bodyStyle === 'hatch' ? 0.52 : 0.58;
  const trunkW = dims.widthM * bp.tailTaper - 0.34;
  const trunkHingeZ = halfL - trunkLen - 0.14;

  const trunkPivot = new THREE.Group();
  trunkPivot.position.set(0, deckTopY, trunkHingeZ);
  bodyGroup.add(trunkPivot);

  const trunkLid = new THREE.Mesh(track(new THREE.BoxGeometry(trunkW, 0.028, trunkLen)), paintMaterial);
  trunkLid.position.set(0, 0, trunkLen * 0.5);
  trunkLid.castShadow = true;
  const trunkLiner = new THREE.Mesh(track(new THREE.BoxGeometry(trunkW * 0.88, 0.012, trunkLen * 0.86)), carpetMat);
  trunkLiner.position.set(0, -0.018, trunkLen * 0.48);
  trunkPivot.add(trunkLid, trunkLiner);

  // Rear OEM Badge on trunk lid
  const rearBadge = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.024, 0.012)), badgeMat);
  rearBadge.position.set(0, 0.018, trunkLen - 0.06);
  trunkPivot.add(rearBadge);

  // Trunk Hinges
  for (const side of [-1, 1]) {
    const tHinge = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.036, 0.12)), housingDarkMat);
    tHinge.position.set(side * (trunkW * 0.42), -0.022, 0.06);
    trunkPivot.add(tHinge);
  }

  // Factory rear wings mounted ON trunkPivot so they open cleanly with the trunk lid!
  const localWingZ = trunkLen - 0.08;
  if (spec.wingStyle === 'factory_s15') {
    const legGeo = track(new THREE.BoxGeometry(0.06, 0.18, 0.22));
    const l = new THREE.Mesh(legGeo, paintMaterial);
    l.position.set(-(rHalfW - 0.22), 0.08, localWingZ);
    const r = l.clone();
    r.position.x = rHalfW - 0.22;
    const blade = new THREE.Mesh(track(new THREE.BoxGeometry(dims.widthM * 0.88, 0.048, 0.22)), paintMaterial);
    blade.position.set(0, 0.17, localWingZ + 0.02);
    blade.rotation.x = 0.09;
    blade.castShadow = true;
    trunkPivot.add(l, r, blade);
  } else if (spec.wingStyle === 'factory_r34') {
    const legGeo = track(new THREE.BoxGeometry(0.06, 0.24, 0.24));
    const l = new THREE.Mesh(legGeo, paintMaterial);
    l.position.set(-(rHalfW - 0.24), 0.11, localWingZ);
    const r = l.clone();
    r.position.x = rHalfW - 0.24;
    const blade = new THREE.Mesh(track(new THREE.BoxGeometry(dims.widthM * 0.9, 0.052, 0.26)), paintMaterial);
    blade.position.set(0, 0.23, localWingZ + 0.02);
    blade.castShadow = true;
    const endGeo = track(new THREE.BoxGeometry(0.04, 0.18, 0.28));
    const eL = new THREE.Mesh(endGeo, paintMaterial);
    eL.position.set(-dims.widthM * 0.45, 0.19, localWingZ + 0.02);
    const eR = eL.clone();
    eR.position.x = dims.widthM * 0.45;
    trunkPivot.add(l, r, blade, eL, eR);
  } else if (spec.wingStyle === 'gt') {
    const standGeo = track(new THREE.BoxGeometry(0.055, 0.26, 0.22));
    const l = new THREE.Mesh(standGeo, paintMaterial);
    l.position.set(-(rHalfW - 0.22), 0.13, localWingZ);
    const r = l.clone();
    r.position.x = rHalfW - 0.22;
    const blade = new THREE.Mesh(track(new THREE.BoxGeometry(dims.widthM * 0.92, 0.048, 0.26)), paintMaterial);
    blade.position.set(0, 0.26, localWingZ + 0.01);
    blade.rotation.x = 0.07;
    blade.castShadow = true;
    trunkPivot.add(l, r, blade);
  } else if (spec.wingStyle === 'lip') {
    const lip = new THREE.Mesh(track(new THREE.BoxGeometry(dims.widthM * 0.78, 0.048, 0.12)), paintMaterial);
    lip.position.set(0, 0.025, localWingZ + 0.04);
    trunkPivot.add(lip);
  } else if (spec.wingStyle === 'ducktail') {
    const duck = new THREE.Mesh(track(new THREE.BoxGeometry(dims.widthM * 0.82, 0.1, 0.18)), trimMat);
    duck.position.set(0, 0.045, localWingZ + 0.04);
    duck.rotation.x = -0.35;
    trunkPivot.add(duck);
  }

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
  const wiperGeo = track(new THREE.BoxGeometry(0.46, 0.014, 0.016));
  const wPivotGeo = track(new THREE.CylinderGeometry(0.016, 0.018, 0.02, 8));
  for (const [wx, rot] of [[-0.24, -0.06], [0.24, -0.08]] as const) {
    const arm = new THREE.Mesh(wiperGeo, trimMat);
    arm.position.set(wx, cabinBotY + 0.02, cowlZ + 0.05);
    arm.rotation.z = rot;
    const base = new THREE.Mesh(wPivotGeo, trimMat);
    base.position.set(wx - 0.2, cabinBotY + 0.016, cowlZ + 0.045);
    bodyGroup.add(arm, base);
  }

  // Fuel filler cap recess (rear right quarter)
  const fuelCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.055, 0.055, 0.012, 12)), trimMat);
  fuelCap.rotation.z = Math.PI / 2;
  fuelCap.position.set(halfW - 0.01, loft.beltY - 0.05, halfL - 0.92);
  bodyGroup.add(fuelCap);

  // Classic rear radio antenna where authentic
  if (['ae86', 's13', 's14', 'r32', 'r33', 'r34', 'jzx90', 'jzx100', 'na', 'fc'].includes(spec.visualPreset)) {
    const ant = new THREE.Mesh(track(new THREE.CylinderGeometry(0.004, 0.006, 0.36, 6)), chromeMat);
    ant.position.set(-(halfW - 0.14), deckTopY + 0.16, halfL - 0.42);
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
  shadow.position.y = 0.028;
  root.add(shadow);

  let targetHoodAngle = 0;
  let currentHoodAngle = 0;
  let targetDoorAngle = 0;
  let currentDoorAngle = 0;
  let targetTrunkAngle = 0;
  let currentTrunkAngle = 0;
  let enginePhase = 0;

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

    // Lazy visibility culling!
    engineRes.detailGroup.visible = currentHoodAngle > 0.03;
    trunkDetailGroup.visible = Math.abs(currentTrunkAngle) > 0.03;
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
