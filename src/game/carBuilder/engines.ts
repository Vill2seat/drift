import * as THREE from 'three';
import type { VehicleConfig } from '../../shared/vehicles/types.ts';

export interface EngineBuildContext {
  spec: VehicleConfig;
  cowlZ: number;
  hoodLen: number;
  hoodW: number;
  bayBaseY: number;
  intercoolerFinMap: THREE.Texture;
  serpentineBeltMap: THREE.Texture;
  brushedAlloyMap: THREE.Texture;
  track: <T extends { dispose: () => void }>(item: T) => T;
}

export interface EngineBuildResult {
  /** Always-mounted bay group containing lightweight base recess tub */
  group: THREE.Group;
  /** High-detail engine & bay internals — lazily culled when hood is closed */
  detailGroup: THREE.Group;
  /** Engine block assembly for subtle RPM idle/load vibration */
  engineBlockGroup: THREE.Group;
  /** Rotating pulleys (crank, water pump, alternator, cams) */
  pulleys: THREE.Object3D[];
  /** Rotating radiator cooling fan blades */
  coolingFans: THREE.Object3D[];
  /** Ribbed belt material for UV-scroll motion synced to RPM */
  beltMaterial: THREE.MeshStandardMaterial;
  /** Exact built engine identifier for inspection/verification */
  engineVariantId: string;
}

function addCurvedTube(
  parent: THREE.Object3D,
  pts: THREE.Vector3[],
  radius: number,
  mat: THREE.Material,
  tubularSegs: number,
  radialSegs: number,
  track: <T extends { dispose: () => void }>(item: T) => T,
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = track(new THREE.TubeGeometry(curve, tubularSegs, radius, radialSegs, false));
  const mesh = new THREE.Mesh(geo, mat);
  parent.add(mesh);
  return mesh;
}

function makeFanBladeAssembly(
  radius: number,
  bladeCount: number,
  mat: THREE.Material,
  hubMat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
): THREE.Group {
  const fan = new THREE.Group();
  const hub = new THREE.Mesh(track(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, 0.025, 10)), hubMat);
  hub.rotation.x = Math.PI / 2;
  fan.add(hub);

  const bladeGeo = track(new THREE.BoxGeometry(radius * 0.72, radius * 0.22, 0.008));
  for (let i = 0; i < bladeCount; i++) {
    const ang = (i / bladeCount) * Math.PI * 2;
    const pivot = new THREE.Group();
    pivot.rotation.z = ang;
    const blade = new THREE.Mesh(bladeGeo, mat);
    blade.position.x = radius * 0.52;
    blade.rotation.x = 0.42;
    pivot.add(blade);
    fan.add(pivot);
  }
  return fan;
}

function makePulley(
  radius: number,
  thickness: number,
  rimMat: THREE.Material,
  spokeMat: THREE.Material,
  track: <T extends { dispose: () => void }>(item: T) => T,
): THREE.Group {
  const p = new THREE.Group();
  const ring = new THREE.Mesh(track(new THREE.CylinderGeometry(radius, radius, thickness, 16)), rimMat);
  ring.rotation.x = Math.PI / 2;
  const center = new THREE.Mesh(track(new THREE.CylinderGeometry(radius * 0.35, radius * 0.35, thickness + 0.01, 8)), spokeMat);
  center.rotation.x = Math.PI / 2;
  p.add(ring, center);
  // Visual spoke bars so rotation is unmistakably readable up close!
  const barGeo = track(new THREE.BoxGeometry(radius * 1.75, radius * 0.16, thickness + 0.008));
  for (let i = 0; i < 3; i++) {
    const bar = new THREE.Mesh(barGeo, spokeMat);
    bar.rotation.z = (i / 3) * Math.PI;
    p.add(bar);
  }
  return p;
}

/**
 * Builds an individually modeled, recognizable engine bay & powerplant for EVERY
 * real engine code in the 17-car Street Drift Online fleet:
 * CA18DET, SR20DET (Redtop / S14-S15 VTC), RB20DET, RB25DET, RB25DET NEO,
 * 4A-GEU, 1JZ-GTE (Non-VVT-i & VVT-i), 2JZ-GE, 2JZ-GTE VVT-i,
 * 13B-T, 13B-REW, B6ZE(RS), BP-ZE, F20C.
 */
export function buildEngineBay(ctx: EngineBuildContext): EngineBuildResult {
  const {
    spec,
    cowlZ,
    hoodLen,
    hoodW,
    bayBaseY,
    intercoolerFinMap,
    serpentineBeltMap,
    brushedAlloyMap,
    track,
  } = ctx;

  const group = new THREE.Group();
  const detailGroup = new THREE.Group();
  const engineBlockGroup = new THREE.Group();
  group.add(detailGroup);
  detailGroup.add(engineBlockGroup);

  const pulleys: THREE.Object3D[] = [];
  const coolingFans: THREE.Object3D[] = [];

  const code = spec.engine.code.toUpperCase();
  const centerZ = cowlZ - hoodLen * 0.48;
  const radZ = cowlZ - hoodLen + 0.14;
  const fwZ = cowlZ - 0.04;

  const isRotary = code.includes('13B');
  const is13BT = code.includes('13B-T');
  const is13BREW = code.includes('13B-REW');
  const isI6 = spec.engine.layout.startsWith('I6');
  const isTurbo = spec.engine.aspiration !== 'NA';
  const isTwinTurbo = spec.engine.aspiration === 'Twin-Turbo';
  const isF20C = code.includes('F20C');
  const isRB = code.includes('RB');
  const isRb26 = code.includes('RB26');
  const isRb20 = code.includes('RB20');
  const isRbNeo = code.includes('NEO');
  const isCA18 = code.includes('CA18');
  const isSrRedTop = code.includes('SR20') && spec.year <= 1993;
  const isSrS15 = code.includes('SR20') && spec.visualPreset === 's15';
  const is4AGE = code.includes('4A-GE');
  const is1JZ = code.includes('1JZ');
  const is1JZNonVvti = is1JZ && code.includes('NON-VVT');
  const is2JZ = code.includes('2JZ');
  const is2JZGE = is2JZ && !isTurbo;
  const isB6 = code.includes('B6');
  const isBP = code.includes('BP');
  const isC30A = code.includes('C30A');
  const isB16 = code.includes('B16A');
  const isB18 = code.includes('B18C');
  const isVtecFwd = isB16 || isB18;

  const engineVariantId = isC30A
    ? 'C30A_V6_VTEC'
    : isB18
      ? 'B18C_TYPE_R'
      : isB16
        ? 'B16A_SIR'
        : isRb26
          ? 'RB26DETT'
          : isSrRedTop
            ? 'SR20DET_REDTOP'
            : isSrS15
              ? 'SR20DET_S15_VTC'
              : isRbNeo
                ? 'RB25DET_NEO'
                : is1JZNonVvti
                  ? '1JZ-GTE_TT'
                  : is1JZ
                    ? '1JZ-GTE_VVTI'
                    : is2JZGE
                      ? '2JZ-GE_NA'
                      : is2JZ
                        ? '2JZ-GTE_VVTI'
                        : is13BREW
                          ? '13B-REW'
                          : is13BT
                            ? '13B-T'
                            : isF20C
                              ? 'F20C'
                              : is4AGE
                                ? '4A-GEU'
                                : isCA18
                                  ? 'CA18DET'
                                  : isB6
                                    ? 'B6ZE'
                                    : isBP
                                      ? 'BP-ZE'
                                      : isRb20
                                        ? 'RB20DET'
                                        : isRB
                                          ? 'RB25DET'
                                          : 'SR20DET_VTC';

  // --- Shared PBR Materials ---
  const bayMat = track(new THREE.MeshStandardMaterial({ color: 0x101318, roughness: 0.88, metalness: 0.16 }));
  const firewallMat = track(new THREE.MeshStandardMaterial({ color: 0x171b22, roughness: 0.82, metalness: 0.24 }));
  const blockMat = track(new THREE.MeshStandardMaterial({ color: 0x262b34, roughness: 0.68, metalness: 0.56 }));
  const alloyMat = track(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, map: brushedAlloyMap, roughness: 0.24, metalness: 0.88 }));
  const castAlloyMat = track(new THREE.MeshStandardMaterial({ color: 0x9aa4b2, roughness: 0.46, metalness: 0.72 }));
  const darkMetalMat = track(new THREE.MeshStandardMaterial({ color: 0x353c47, roughness: 0.5, metalness: 0.68 }));
  const hoseMat = track(new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.86, metalness: 0.05 }));
  const blueSiliconeMat = track(new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.42, metalness: 0.12 }));
  const redMat = track(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.48, metalness: 0.25 }));
  const yellowMat = track(new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.42, metalness: 0.1 }));
  const bronzeMat = track(new THREE.MeshStandardMaterial({ color: 0x926e48, roughness: 0.34, metalness: 0.78 }));
  const heatShieldMat = track(new THREE.MeshStandardMaterial({ color: 0xb5bcc7, roughness: 0.32, metalness: 0.86 }));
  const tankMat = track(new THREE.MeshStandardMaterial({ color: 0xdbe3ea, roughness: 0.36, metalness: 0.08, transparent: true, opacity: 0.86 }));
  const coolantMat = track(new THREE.MeshStandardMaterial({ color: 0x10b981, roughness: 0.3, metalness: 0.05 }));
  const wireMat = track(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.78, metalness: 0.1 }));
  const radMat = track(new THREE.MeshStandardMaterial({ map: intercoolerFinMap, roughness: 0.34, metalness: 0.82 }));
  const beltMaterial = track(new THREE.MeshStandardMaterial({ map: serpentineBeltMap, roughness: 0.9, metalness: 0.08 }));
  const copperMat = track(new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.35, metalness: 0.84 }));
  const plateMat = track(new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.28, metalness: 0.88 }));

  // Valve cover finish tailored to each real engine
  let coverHex = 0xb8c0cc;
  let coverRough = 0.3;
  let coverMetal = 0.78;
  if (isF20C || isSrRedTop || isC30A || isB18) {
    coverHex = 0x991b1b; // iconic Honda/Nissan wrinkle red!
    coverRough = 0.65;
    coverMetal = 0.22;
  } else if (isRb26) {
    coverHex = 0x4b5563; // iconic GT-R metallic gunmetal twin-cam covers
    coverRough = 0.38;
    coverMetal = 0.7;
  } else if (isB16) {
    coverHex = 0x27272a;
    coverRough = 0.56;
    coverMetal = 0.35;
  } else if (isRbNeo) {
    coverHex = 0x374151;
    coverRough = 0.42;
    coverMetal = 0.65;
  } else if (isCA18) {
    coverHex = 0x3f4754;
    coverRough = 0.52;
    coverMetal = 0.55;
  } else if (is1JZNonVvti) {
    coverHex = 0x334155;
    coverRough = 0.44;
    coverMetal = 0.66;
  } else if (is1JZ) {
    coverHex = 0x94a3b8;
  } else if (is2JZ) {
    coverHex = 0xd6dce4;
    coverRough = 0.24;
    coverMetal = 0.88;
  } else if (is4AGE) {
    coverHex = 0xc5ccd6;
  } else if (isB6 || isBP) {
    coverHex = 0xb4bcc7;
  } else if (isRotary) {
    coverHex = 0x525a66;
    coverRough = 0.48;
    coverMetal = 0.65;
  }

  const coverMat = track(
    new THREE.MeshStandardMaterial({
      color: coverHex,
      ...(isF20C || isSrRedTop || isC30A || isB18 || isB16 ? {} : { map: brushedAlloyMap }),
      roughness: coverRough,
      metalness: coverMetal,
    }),
  );

  // 1. Lightweight always-present bottom recess tub (visible even during transitions)
  const tub = new THREE.Mesh(
    track(new THREE.BoxGeometry(hoodW - 0.06, 0.2, hoodLen - 0.1)),
    bayMat,
  );
  tub.position.set(0, bayBaseY - 0.17, centerZ);
  group.add(tub);

  // --- Everything inside detailGroup is culled when hood is shut! ---

  // 2. Full Engine Bay Architecture: Firewall, Frame Rails, Radiator Core Support, Strut Towers & Brace
  const firewall = new THREE.Mesh(
    track(new THREE.BoxGeometry(hoodW - 0.04, 0.34, 0.055)),
    firewallMat,
  );
  firewall.position.set(0, bayBaseY - 0.01, fwZ);
  detailGroup.add(firewall);

  // Firewall heat-shield & stamped ribs
  const fwRibGeo = track(new THREE.BoxGeometry(hoodW * 0.22, 0.018, 0.025));
  for (let r = 0; r < 3; r++) {
    const rib = new THREE.Mesh(fwRibGeo, darkMetalMat);
    rib.position.set(0, bayBaseY - 0.06 + r * 0.065, fwZ - 0.032);
    detailGroup.add(rib);
  }
  const vinPlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.055, 0.008)), plateMat);
  vinPlate.position.set(-hoodW * 0.28, bayBaseY + 0.075, fwZ - 0.032);
  detailGroup.add(vinPlate);

  // Longitudinal Frame Rails (лонжероны)
  const railGeo = track(new THREE.BoxGeometry(0.085, 0.12, hoodLen - 0.1));
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, firewallMat);
    rail.position.set(side * (hoodW * 0.34), bayBaseY - 0.11, centerZ);
    detailGroup.add(rail);
  }

  // Front Radiator Core Support panel
  const coreSupport = new THREE.Mesh(
    track(new THREE.BoxGeometry(hoodW - 0.04, 0.048, 0.075)),
    firewallMat,
  );
  coreSupport.position.set(0, bayBaseY + 0.115, radZ - 0.015);
  detailGroup.add(coreSupport);

  // Strut Towers + Top Hats + Studs + OEM Strut Brace
  const towerGeo = track(new THREE.CylinderGeometry(0.115, 0.145, 0.22, 14));
  const capGeo = track(new THREE.CylinderGeometry(0.055, 0.055, 0.026, 12));
  const studGeo = track(new THREE.CylinderGeometry(0.008, 0.008, 0.028, 6));
  const towerZ = cowlZ - 0.34;
  for (const side of [-1, 1]) {
    const tx = side * (hoodW * 0.4);
    const tower = new THREE.Mesh(towerGeo, darkMetalMat);
    tower.position.set(tx, bayBaseY - 0.015, towerZ);
    const cap = new THREE.Mesh(capGeo, alloyMat);
    cap.position.set(tx, bayBaseY + 0.095, towerZ);
    detailGroup.add(tower, cap);
    for (let s = 0; s < 3; s++) {
      const a = (s / 3) * Math.PI * 2;
      const stud = new THREE.Mesh(studGeo, plateMat);
      stud.position.set(tx + Math.cos(a) * 0.036, bayBaseY + 0.11, towerZ + Math.sin(a) * 0.036);
      detailGroup.add(stud);
    }
  }

  // Authentic factory strut tower bar where fitted
  if (isRbNeo || isF20C || isSrS15 || is13BREW || is2JZ || isRB) {
    const barMat = isRbNeo || isF20C || is13BREW ? redMat : isSrS15 || is2JZ ? alloyMat : darkMetalMat;
    const brace = new THREE.Mesh(track(new THREE.BoxGeometry(hoodW * 0.78, 0.022, 0.038)), barMat);
    brace.position.set(0, bayBaseY + 0.112, towerZ);
    detailGroup.add(brace);
  }

  // 3. Fluid Reservoirs, Brake Booster, Clutch Master, Battery & Fuse Box
  // Brake Booster (RHD: right side +X on firewall!)
  const booster = new THREE.Mesh(track(new THREE.CylinderGeometry(0.095, 0.095, 0.075, 16)), hoseMat);
  booster.rotation.x = Math.PI / 2;
  booster.position.set(hoodW * 0.25, bayBaseY + 0.04, fwZ - 0.08);
  const masterCyl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.026, 0.12, 10)), alloyMat);
  masterCyl.rotation.x = Math.PI / 2;
  masterCyl.position.set(hoodW * 0.25, bayBaseY + 0.04, fwZ - 0.17);
  const brakeRes = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.055, 0.075)), tankMat);
  brakeRes.position.set(hoodW * 0.25, bayBaseY + 0.085, fwZ - 0.17);
  const brakeCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.02, 0.02, 0.015, 8)), hoseMat);
  brakeCap.position.set(hoodW * 0.25, bayBaseY + 0.118, fwZ - 0.17);
  detailGroup.add(booster, masterCyl, brakeRes, brakeCap);

  // Clutch master cylinder next to brake booster (all cars in fleet are manual!)
  const clutchCyl = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.07, 8)), castAlloyMat);
  clutchCyl.rotation.x = Math.PI / 2;
  clutchCyl.position.set(hoodW * 0.36, bayBaseY + 0.04, fwZ - 0.09);
  const clutchRes = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.045, 8)), tankMat);
  clutchRes.position.set(hoodW * 0.36, bayBaseY + 0.072, fwZ - 0.09);
  detailGroup.add(clutchCyl, clutchRes);

  // Coolant Expansion Tank (with green coolant hint inside!)
  const expTank = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 0.085, 0.13)), tankMat);
  expTank.position.set(-hoodW * 0.37, bayBaseY + 0.02, radZ + 0.25);
  const coolantLvl = new THREE.Mesh(track(new THREE.BoxGeometry(0.078, 0.04, 0.118)), coolantMat);
  coolantLvl.position.set(-hoodW * 0.37, bayBaseY - 0.002, radZ + 0.25);
  const expCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.02, 0.02, 0.016, 8)), yellowMat);
  expCap.position.set(-hoodW * 0.37, bayBaseY + 0.07, radZ + 0.25);
  detailGroup.add(expTank, coolantLvl, expCap);

  // Windshield Washer Fluid Tank & Power Steering Reservoir
  const washTank = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.075, 0.12)), tankMat);
  washTank.position.set(hoodW * 0.38, bayBaseY + 0.02, fwZ - 0.36);
  const washCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 0.014, 8)), blueSiliconeMat);
  washCap.position.set(hoodW * 0.38, bayBaseY + 0.064, fwZ - 0.36);
  const psTank = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.036, 0.075, 10)), hoseMat);
  psTank.position.set(-hoodW * 0.38, bayBaseY + 0.03, fwZ - 0.44);
  detailGroup.add(washTank, washCap, psTank);

  // Battery with red/black terminals + hold-down clamp + fuse box
  const batX = isF20C ? hoodW * 0.35 : -hoodW * 0.34;
  const batZ = isF20C ? fwZ - 0.24 : fwZ - 0.22;
  const battery = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.135, 0.21)), hoseMat);
  battery.position.set(batX, bayBaseY + 0.015, batZ);
  const batBracket = new THREE.Mesh(track(new THREE.BoxGeometry(0.17, 0.012, 0.028)), alloyMat);
  batBracket.position.set(batX, bayBaseY + 0.085, batZ);
  const termPos = new THREE.Mesh(track(new THREE.BoxGeometry(0.032, 0.022, 0.032)), redMat);
  termPos.position.set(batX + 0.045, bayBaseY + 0.09, batZ - 0.065);
  const termNeg = new THREE.Mesh(track(new THREE.BoxGeometry(0.032, 0.022, 0.032)), darkMetalMat);
  termNeg.position.set(batX - 0.045, bayBaseY + 0.09, batZ - 0.065);
  const fuseBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.065, 0.18)), hoseMat);
  fuseBox.position.set(-batX, bayBaseY + 0.005, radZ + 0.34);
  detailGroup.add(battery, batBracket, termPos, termNeg, fuseBox);

  // 4. Engine Core Placement & Mounting Brackets (inside engineBlockGroup for RPM vibration)
  const engLen = isRotary
    ? 0.4
    : isI6
      ? Math.min(0.84, hoodLen * 0.66)
      : Math.min(0.56, hoodLen * 0.46);
  const engZ = isF20C || isRotary ? centerZ + 0.14 : centerZ + 0.02;

  engineBlockGroup.position.set(0, 0, 0);

  // Engine mounts connecting block to frame rails
  for (const side of [-1, 1]) {
    const mount = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.045, 0.08)), darkMetalMat);
    mount.position.set(side * 0.24, bayBaseY - 0.11, engZ);
    detailGroup.add(mount);
  }

  // Lower block + oil pan
  const block = new THREE.Mesh(
    track(new THREE.BoxGeometry(isRotary ? 0.32 : 0.34, 0.22, engLen)),
    blockMat,
  );
  block.position.set(0, bayBaseY - 0.06, engZ);
  engineBlockGroup.add(block);

  // Oil filter (angled canister on block side)
  const oilFilter = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.036, 0.085, 10)), blueSiliconeMat);
  oilFilter.position.set(isRB || is1JZ || is2JZ ? -0.2 : 0.2, bayBaseY - 0.06, engZ - engLen * 0.18);
  oilFilter.rotation.z = isRB || is1JZ || is2JZ ? 0.55 : -0.55;
  engineBlockGroup.add(oilFilter);

  // Alternator & Starter Motor
  const altX = -0.22;
  const altZ = engZ - engLen * 0.44;
  const alternator = new THREE.Mesh(track(new THREE.CylinderGeometry(0.056, 0.056, 0.1, 12)), castAlloyMat);
  alternator.rotation.x = Math.PI / 2;
  alternator.position.set(altX, bayBaseY - 0.015, altZ + 0.06);
  engineBlockGroup.add(alternator);

  const starter = new THREE.Mesh(track(new THREE.CylinderGeometry(0.038, 0.038, 0.16, 10)), darkMetalMat);
  starter.rotation.x = Math.PI / 2;
  starter.position.set(0.2, bayBaseY - 0.11, engZ + engLen * 0.26);
  engineBlockGroup.add(starter);

  // Pulleys & Ribbed Serpentine Belt Loop at Front of Engine!
  const pulleyZ = engZ - engLen * 0.52;
  const crankPulley = makePulley(0.068, 0.026, darkMetalMat, alloyMat, track);
  crankPulley.position.set(0, bayBaseY - 0.095, pulleyZ);
  const wpPulley = makePulley(0.048, 0.022, darkMetalMat, alloyMat, track);
  wpPulley.position.set(0.02, bayBaseY + 0.015, pulleyZ);
  const altPulley = makePulley(0.034, 0.022, alloyMat, darkMetalMat, track);
  altPulley.position.set(altX, bayBaseY - 0.015, pulleyZ);
  engineBlockGroup.add(crankPulley, wpPulley, altPulley);
  pulleys.push(crankPulley, wpPulley, altPulley);

  // Belt curve wrapping crank → water pump → alternator → crank
  addCurvedTube(
    engineBlockGroup,
    [
      new THREE.Vector3(0.068, bayBaseY - 0.095, pulleyZ),
      new THREE.Vector3(0.062, bayBaseY + 0.015, pulleyZ),
      new THREE.Vector3(0.01, bayBaseY + 0.062, pulleyZ),
      new THREE.Vector3(altX, bayBaseY + 0.02, pulleyZ),
      new THREE.Vector3(altX - 0.032, bayBaseY - 0.025, pulleyZ),
      new THREE.Vector3(-0.045, bayBaseY - 0.145, pulleyZ),
      new THREE.Vector3(0.055, bayBaseY - 0.145, pulleyZ),
      new THREE.Vector3(0.068, bayBaseY - 0.095, pulleyZ),
    ],
    0.011,
    beltMaterial,
    28,
    6,
    track,
  );

  // --- 5. Engine-Specific Upper Architecture ---
  if (isC30A) {
    // Iconic Honda NSX NA1 transverse 90° V6 DOHC VTEC (mid-engine bay!)
    const v6Group = new THREE.Group();
    v6Group.position.set(0, bayBaseY + 0.02, centerZ);
    const vBlock = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.22, 0.34)), castAlloyMat);
    v6Group.add(vBlock);
    for (const bSign of [-1, 1] as const) {
      const bank = new THREE.Mesh(track(new THREE.BoxGeometry(0.54, 0.085, 0.16)), coverMat);
      bank.position.set(0, 0.115, bSign * 0.145);
      bank.rotation.x = bSign * 0.48;
      v6Group.add(bank);
      const badgePlate = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.012, 0.055)), plateMat);
      badgePlate.position.set(0, 0.155, bSign * 0.168);
      badgePlate.rotation.x = bSign * 0.48;
      v6Group.add(badgePlate);
    }
    // Signature top 6-runner VTEC intake plenum
    const plenum = new THREE.Mesh(track(new THREE.BoxGeometry(0.48, 0.075, 0.17)), alloyMat);
    plenum.position.set(0, 0.165, 0);
    v6Group.add(plenum);
    for (let i = 0; i < 6; i++) {
      const rx = -0.2 + i * 0.08;
      const runner = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.11, 8)), castAlloyMat);
      runner.rotation.x = Math.PI / 2;
      runner.position.set(rx, 0.145, (i % 2 === 0 ? 1 : -1) * 0.08);
      v6Group.add(runner);
    }
    // Strut tower cross brace across NSX mid bay
    const nsxBrace = new THREE.Mesh(track(new THREE.BoxGeometry(hoodW * 0.84, 0.024, 0.036)), darkMetalMat);
    nsxBrace.position.set(0, 0.19, 0.16);
    v6Group.add(nsxBrace);
    engineBlockGroup.add(v6Group);
  } else if (isVtecFwd) {
    // Authentic Transverse Honda B16A / B18C DOHC VTEC inline-4 (block mounted East-West!)
    const transGrp = new THREE.Group();
    transGrp.position.set(-0.08, bayBaseY + 0.03, centerZ + 0.04);
    const tBlock = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.22, 0.28)), castAlloyMat);
    const tHead = new THREE.Mesh(track(new THREE.BoxGeometry(0.54, 0.085, 0.24)), castAlloyMat);
    tHead.position.y = 0.12;
    const tCover = new THREE.Mesh(track(new THREE.BoxGeometry(0.52, 0.068, 0.21)), coverMat);
    tCover.position.y = 0.185;
    const coilStrip = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.02, 0.06)), darkMetalMat);
    coilStrip.position.y = 0.218;
    const gearbox = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.22, 0.28)), castAlloyMat);
    gearbox.position.set(0.36, -0.02, 0);
    transGrp.add(tBlock, tHead, tCover, coilStrip, gearbox);
    // Exposed cam gears on left side (-X)
    for (const cz of [-0.065, 0.065]) {
      const cg = makePulley(0.042, 0.022, isB18 ? redMat : alloyMat, darkMetalMat, track);
      cg.rotation.y = Math.PI / 2;
      cg.position.set(-0.285, 0.16, cz);
      transGrp.add(cg);
      pulleys.push(cg);
    }
    // Cast intake plenum behind head + 4-2-1 exhaust header in front
    const plenum = new THREE.Mesh(track(new THREE.CylinderGeometry(0.048, 0.048, 0.44, 12)), alloyMat);
    plenum.rotation.z = Math.PI / 2;
    plenum.position.set(0, 0.11, 0.21);
    transGrp.add(plenum);
    for (let i = 0; i < 4; i++) {
      const px = -0.17 + i * 0.112;
      addCurvedTube(
        transGrp,
        [
          new THREE.Vector3(px, 0.09, -0.12),
          new THREE.Vector3(px, 0.04, -0.22),
          new THREE.Vector3(0, -0.14, -0.18),
        ],
        0.017,
        isB18 ? heatShieldMat : bronzeMat,
        8,
        6,
        track,
      );
    }
    if (isB18) {
      const typeRBrace = new THREE.Mesh(track(new THREE.BoxGeometry(hoodW * 0.84, 0.024, 0.036)), plateMat);
      typeRBrace.position.set(0.08, 0.21, 0.26);
      transGrp.add(typeRBrace);
    }
    engineBlockGroup.add(transGrp);
  } else if (isRotary) {
    // Twin rotor figure-8 housings + front/center/rear cast iron plates!
    const rotorGeo = track(new THREE.CylinderGeometry(0.14, 0.14, 0.095, 16));
    rotorGeo.rotateX(Math.PI / 2);
    const r1 = new THREE.Mesh(rotorGeo, alloyMat);
    r1.position.set(0, bayBaseY - 0.03, engZ - 0.085);
    const r2 = r1.clone();
    r2.position.z = engZ + 0.085;
    const midIron = new THREE.Mesh(track(new THREE.CylinderGeometry(0.144, 0.144, 0.032, 16)), blockMat);
    midIron.rotation.x = Math.PI / 2;
    midIron.position.set(0, bayBaseY - 0.03, engZ);
    engineBlockGroup.add(r1, r2, midIron);

    // Spark plugs (Leading / Trailing — rotary signature!)
    const plugGeo = track(new THREE.CylinderGeometry(0.009, 0.009, 0.045, 6));
    plugGeo.rotateZ(Math.PI / 2);
    for (const pz of [engZ - 0.085, engZ + 0.085]) {
      for (const py of [bayBaseY - 0.01, bayBaseY - 0.055]) {
        const plug = new THREE.Mesh(plugGeo, plateMat);
        plug.position.set(-0.15, py, pz);
        engineBlockGroup.add(plug);
      }
    }

    // Cast Curved Upper Intake Manifold (UIM)
    const uim = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.085, 0.36)), coverMat);
    uim.position.set(0.05, bayBaseY + 0.075, engZ);
    engineBlockGroup.add(uim);
    for (let r = 0; r < 4; r++) {
      addCurvedTube(
        engineBlockGroup,
        [
          new THREE.Vector3(-0.08, bayBaseY + 0.03, engZ - 0.13 + r * 0.086),
          new THREE.Vector3(-0.02, bayBaseY + 0.125, engZ - 0.13 + r * 0.086),
          new THREE.Vector3(0.15, bayBaseY + 0.095, engZ - 0.13 + r * 0.086),
        ],
        0.022,
        alloyMat,
        8,
        6,
        track,
      );
    }

    // Throttle body on front of UIM
    const tb = new THREE.Mesh(track(new THREE.CylinderGeometry(0.045, 0.045, 0.08, 12)), alloyMat);
    tb.rotation.x = Math.PI / 2;
    tb.position.set(0.12, bayBaseY + 0.08, engZ - 0.21);
    engineBlockGroup.add(tb);

    // Exhaust manifold + turbo(s) on right side (-X)
    const exhPipe = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.075, 0.3)), bronzeMat);
    exhPipe.position.set(-0.21, bayBaseY + 0.01, engZ + 0.02);
    engineBlockGroup.add(exhPipe);

    const addTurboUnit = (tz: number, scale = 1) => {
      const tg = new THREE.Group();
      const comp = new THREE.Mesh(track(new THREE.TorusGeometry(0.052 * scale, 0.025 * scale, 8, 14)), alloyMat);
      comp.rotation.y = Math.PI / 2;
      const turbine = new THREE.Mesh(track(new THREE.TorusGeometry(0.048 * scale, 0.024 * scale, 8, 14)), bronzeMat);
      turbine.rotation.y = Math.PI / 2;
      turbine.position.z = 0.062 * scale;
      tg.add(comp, turbine);
      tg.position.set(-0.29, bayBaseY + 0.03, tz);
      engineBlockGroup.add(tg);
    };

    if (is13BT) {
      // Iconic FC3S Top-Mount Intercooler (TMIC) right over the rotary!
      addTurboUnit(engZ - 0.02, 1.0);
      const tmic = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.055, 0.31)), radMat);
      tmic.position.set(-0.02, bayBaseY + 0.145, engZ - 0.04);
      const tmicTankL = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.06, 0.31)), alloyMat);
      tmicTankL.position.set(-0.21, bayBaseY + 0.145, engZ - 0.04);
      const tmicTankR = tmicTankL.clone();
      tmicTankR.position.x = 0.17;
      engineBlockGroup.add(tmic, tmicTankL, tmicTankR);
    } else if (is13BREW) {
      // Iconic FD3S sequential twin-turbos + dual charge pipes & crossover
      addTurboUnit(engZ - 0.1, 0.86);
      addTurboUnit(engZ + 0.12, 0.86);
      addCurvedTube(
        engineBlockGroup,
        [
          new THREE.Vector3(-0.28, bayBaseY + 0.06, engZ - 0.12),
          new THREE.Vector3(-0.22, bayBaseY + 0.09, radZ + 0.2),
          new THREE.Vector3(0.18, bayBaseY + 0.09, radZ + 0.2),
          new THREE.Vector3(0.12, bayBaseY + 0.08, engZ - 0.22),
        ],
        0.026,
        alloyMat,
        14,
        7,
        track,
      );
    }
  } else {
    // --- Piston Inline-4 / Inline-6 ---
    const cylCount = isI6 ? 6 : 4;

    // Cylinder head
    const head = new THREE.Mesh(track(new THREE.BoxGeometry(0.33, 0.085, engLen * 0.96)), castAlloyMat);
    head.position.set(0, bayBaseY + 0.045, engZ);
    engineBlockGroup.add(head);

    // Valve cover (stepped twin-cam lobes for RB/JZ/SR/4A-GE/B6/BP/F20C)
    const vcBase = new THREE.Mesh(track(new THREE.BoxGeometry(0.31, 0.072, engLen * 0.94)), coverMat);
    vcBase.position.set(0, bayBaseY + 0.1, engZ);
    engineBlockGroup.add(vcBase);

    const lobeGeo = track(new THREE.BoxGeometry(0.085, 0.028, engLen * 0.92));
    for (const lx of [-0.095, 0.095]) {
      const lobe = new THREE.Mesh(lobeGeo, coverMat);
      lobe.position.set(lx, bayBaseY + 0.132, engZ);
      engineBlockGroup.add(lobe);
    }

    // Spark-plug / coil-pack valley strip
    const valleyMat = isRbNeo || isRb26
      ? redMat
      : isF20C || isSrRedTop
        ? hoseMat
        : is4AGE
          ? blueSiliconeMat
          : darkMetalMat;
    const valley = new THREE.Mesh(track(new THREE.BoxGeometry(0.092, 0.026, engLen * 0.86)), valleyMat);
    valley.position.set(0, bayBaseY + 0.134, engZ);
    engineBlockGroup.add(valley);

    // Exposed twin cam gears on front of timing cover (distinctive JDM aesthetic!)
    const camGearGeo = track(new THREE.CylinderGeometry(0.042, 0.042, 0.024, 14));
    camGearGeo.rotateX(Math.PI / 2);
    for (const cx of [-0.075, 0.075]) {
      const cg = makePulley(0.042, 0.024, isF20C || isRbNeo ? redMat : alloyMat, darkMetalMat, track);
      cg.position.set(cx, bayBaseY + 0.105, engZ - engLen * 0.49);
      engineBlockGroup.add(cg);
      pulleys.push(cg);
    }

    // VVT-i bulge on 1JZ-GTE VVT-i & 2JZ-GTE VVT-i
    if ((is1JZ && !is1JZNonVvti) || is2JZ) {
      const vvti = new THREE.Mesh(track(new THREE.CylinderGeometry(0.048, 0.048, 0.06, 12)), alloyMat);
      vvti.rotation.x = Math.PI / 2;
      vvti.position.set(0.085, bayBaseY + 0.105, engZ - engLen * 0.45);
      engineBlockGroup.add(vvti);
    }

    // Coil packs + plug wires
    const coilGeo = track(new THREE.BoxGeometry(0.048, 0.026, 0.048));
    for (let i = 0; i < cylCount; i++) {
      const cz = engZ - engLen * 0.38 + (i / (cylCount - 1)) * (engLen * 0.76);
      const coil = new THREE.Mesh(coilGeo, darkMetalMat);
      coil.position.set(0, bayBaseY + 0.15, cz);
      engineBlockGroup.add(coil);
    }

    // Oil filler cap & dipstick handle
    const oilCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.032, 0.028, 12)), alloyMat);
    oilCap.position.set(-0.085, bayBaseY + 0.155, engZ - engLen * 0.34);
    const dipstick = new THREE.Mesh(track(new THREE.TorusGeometry(0.014, 0.004, 6, 10)), yellowMat);
    dipstick.position.set(0.16, bayBaseY + 0.12, engZ - engLen * 0.25);
    engineBlockGroup.add(oilCap, dipstick);

    // Classic distributor cap on 80s/early 90s engines (4A-GEU, B6ZE, BP-ZE)
    if (is4AGE || isB6) {
      const dist = new THREE.Mesh(track(new THREE.CylinderGeometry(0.036, 0.036, 0.075, 10)), copperMat);
      dist.rotation.x = Math.PI / 2;
      dist.position.set(0.08, bayBaseY + 0.1, engZ + engLen * 0.5);
      engineBlockGroup.add(dist);
    }

    // Intake Plenum + Individual Curved Runners + Throttle Body
    const plenumSide = isRB || is1JZ || is2JZ ? 1 : -1;
    const exhSide = -plenumSide;
    const plenumX = is2JZGE ? 0.08 : plenumSide * 0.27;
    const plenumY = is2JZGE ? bayBaseY + 0.195 : bayBaseY + 0.095;

    const plenum = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.052, 0.052, engLen * 0.88, 12)),
      castAlloyMat,
    );
    plenum.rotation.x = Math.PI / 2;
    plenum.position.set(plenumX, plenumY, engZ);
    engineBlockGroup.add(plenum);

    for (let i = 0; i < cylCount; i++) {
      const rz = engZ - engLen * 0.36 + (i / (cylCount - 1)) * (engLen * 0.72);
      const midX = is2JZGE ? -0.14 : plenumSide * 0.18;
      const midY = is2JZGE ? bayBaseY + 0.185 : bayBaseY + 0.1;
      addCurvedTube(
        engineBlockGroup,
        [
          new THREE.Vector3(plenumSide * 0.13, bayBaseY + 0.06, rz),
          new THREE.Vector3(midX, midY, rz),
          new THREE.Vector3(plenumX, plenumY, rz),
        ],
        0.02,
        alloyMat,
        8,
        6,
        track,
      );
    }

    // Throttle body + linkage disc
    const tbZ = engZ - engLen * 0.46;
    const tb = new THREE.Mesh(track(new THREE.CylinderGeometry(0.044, 0.044, 0.085, 12)), alloyMat);
    tb.rotation.x = Math.PI / 2;
    tb.position.set(plenumX, plenumY, tbZ);
    const tbDisc = new THREE.Mesh(track(new THREE.CylinderGeometry(0.022, 0.022, 0.015, 8)), copperMat);
    tbDisc.rotation.z = Math.PI / 2;
    tbDisc.position.set(plenumX + plenumSide * 0.048, plenumY, tbZ);
    engineBlockGroup.add(tb, tbDisc);

    // Exhaust Manifold / Tubular Header Runners!
    const headerPtsOffset = isF20C || is4AGE || is2JZGE ? 0.25 : 0.22;
    for (let i = 0; i < cylCount; i++) {
      const ez = engZ - engLen * 0.36 + (i / (cylCount - 1)) * (engLen * 0.72);
      addCurvedTube(
        engineBlockGroup,
        [
          new THREE.Vector3(exhSide * 0.15, bayBaseY + 0.045, ez),
          new THREE.Vector3(exhSide * headerPtsOffset, bayBaseY + 0.035, ez),
          new THREE.Vector3(exhSide * (headerPtsOffset + 0.04), bayBaseY - 0.04, engZ + (isTurbo ? -0.02 : 0.08)),
        ],
        0.018,
        isF20C || is4AGE ? heatShieldMat : bronzeMat,
        8,
        6,
        track,
      );
    }

    // Turbocharger(s) + wastegate + downpipe where fitted
    if (isTurbo) {
      const addTurbo = (tz: number, scale = 1) => {
        const tg = new THREE.Group();
        const comp = new THREE.Mesh(track(new THREE.TorusGeometry(0.056 * scale, 0.026 * scale, 8, 14)), alloyMat);
        comp.rotation.y = Math.PI / 2;
        const hot = new THREE.Mesh(track(new THREE.TorusGeometry(0.05 * scale, 0.024 * scale, 8, 14)), bronzeMat);
        hot.rotation.y = Math.PI / 2;
        hot.position.z = 0.068 * scale;
        const wastegate = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018 * scale, 0.018 * scale, 0.045 * scale, 8)), alloyMat);
        wastegate.position.set(0, 0.075 * scale, 0.02 * scale);
        tg.add(comp, hot, wastegate);
        tg.position.set(exhSide * 0.31, bayBaseY + 0.025, tz);
        engineBlockGroup.add(tg);
      };

      if (isTwinTurbo) {
        addTurbo(engZ - 0.12, 0.86);
        addTurbo(engZ + 0.14, 0.86);
      } else {
        addTurbo(engZ - 0.04, is1JZ || isRB ? 1.1 : 1.0);
      }

      // Downpipe plunging downward toward firewall/floorpan
      addCurvedTube(
        engineBlockGroup,
        [
          new THREE.Vector3(exhSide * 0.31, bayBaseY + 0.025, engZ + 0.08),
          new THREE.Vector3(exhSide * 0.28, bayBaseY - 0.08, engZ + 0.22),
          new THREE.Vector3(exhSide * 0.22, bayBaseY - 0.2, fwZ - 0.06),
        ],
        0.032,
        bronzeMat,
        10,
        7,
        track,
      );

      // Intercooler charge piping + blue silicone couplers
      addCurvedTube(
        engineBlockGroup,
        [
          new THREE.Vector3(exhSide * 0.31, bayBaseY + 0.06, engZ - 0.06),
          new THREE.Vector3(exhSide * 0.34, bayBaseY + 0.075, radZ + 0.12),
          new THREE.Vector3(plenumX, bayBaseY + 0.085, radZ + 0.12),
          new THREE.Vector3(plenumX, plenumY, tbZ - 0.04),
        ],
        0.026,
        alloyMat,
        14,
        7,
        track,
      );

      const coupler = new THREE.Mesh(track(new THREE.CylinderGeometry(0.032, 0.032, 0.068, 10)), blueSiliconeMat);
      coupler.rotation.x = Math.PI / 2;
      coupler.position.set(plenumX, bayBaseY + 0.085, radZ + 0.22);
      detailGroup.add(coupler);
    } else {
      // Naturally aspirated collector pipe heading down under floor
      addCurvedTube(
        engineBlockGroup,
        [
          new THREE.Vector3(exhSide * 0.26, bayBaseY - 0.04, engZ + 0.08),
          new THREE.Vector3(exhSide * 0.22, bayBaseY - 0.19, fwZ - 0.06),
        ],
        0.028,
        bronzeMat,
        8,
        6,
        track,
      );
    }
  }

  // 6. Aluminum Radiator + Shroud + Animated Dual Cooling Fans
  const radW = Math.min(0.88, hoodW * 0.78);
  const rad = new THREE.Mesh(track(new THREE.BoxGeometry(radW, 0.23, 0.062)), radMat);
  rad.position.set(0, bayBaseY - 0.015, radZ);
  const radTopTank = new THREE.Mesh(track(new THREE.BoxGeometry(radW, 0.03, 0.078)), alloyMat);
  radTopTank.position.set(0, bayBaseY + 0.105, radZ);
  const radCap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.026, 0.022, 10)), alloyMat);
  radCap.position.set(-radW * 0.28, bayBaseY + 0.125, radZ);
  detailGroup.add(rad, radTopTank, radCap);

  // Shroud & dual electric fans facing engine
  const shroud = new THREE.Mesh(track(new THREE.BoxGeometry(radW * 0.94, 0.2, 0.025)), hoseMat);
  shroud.position.set(0, bayBaseY - 0.015, radZ + 0.042);
  detailGroup.add(shroud);
  const fanR = Math.min(0.095, radW * 0.18);
  for (const fx of [-radW * 0.23, radW * 0.23]) {
    const fan = makeFanBladeAssembly(fanR, 7, darkMetalMat, alloyMat, track);
    fan.position.set(fx, bayBaseY - 0.015, radZ + 0.06);
    detailGroup.add(fan);
    coolingFans.push(fan);
  }

  // Upper & lower radiator coolant hoses (Curved TubeGeometry!)
  addCurvedTube(
    detailGroup,
    [
      new THREE.Vector3(-0.14, bayBaseY + 0.095, radZ + 0.04),
      new THREE.Vector3(-0.16, bayBaseY + 0.095, radZ + 0.18),
      new THREE.Vector3(-0.08, bayBaseY + 0.06, engZ - engLen * 0.45),
    ],
    0.02,
    hoseMat,
    10,
    7,
    track,
  );
  addCurvedTube(
    detailGroup,
    [
      new THREE.Vector3(0.2, bayBaseY - 0.09, radZ + 0.04),
      new THREE.Vector3(0.22, bayBaseY - 0.085, radZ + 0.18),
      new THREE.Vector3(0.14, bayBaseY - 0.06, engZ - engLen * 0.42),
    ],
    0.019,
    hoseMat,
    8,
    6,
    track,
  );

  // 7. Air Filter Box / Cone Intake + Duct
  const intakeX = isRB || is1JZ || is2JZ ? -hoodW * 0.29 : hoodW * 0.29;
  const intakeZ = radZ + 0.23;
  if (isF20C || is4AGE || is2JZGE || isB6 || isBP) {
    // Authentic OEM airbox housing
    const box = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.12, 0.22)), hoseMat);
    box.position.set(intakeX, bayBaseY + 0.035, intakeZ);
    detailGroup.add(box);
  } else {
    // Sport pleated cone filter element
    const filter = new THREE.Mesh(track(new THREE.CylinderGeometry(0.052, 0.072, 0.12, 12)), redMat);
    filter.rotation.x = Math.PI / 2;
    filter.position.set(intakeX, bayBaseY + 0.04, intakeZ);
    detailGroup.add(filter);
  }

  // Wiring harness loom running cleanly along firewall & strut towers
  addCurvedTube(
    detailGroup,
    [
      new THREE.Vector3(-hoodW * 0.36, bayBaseY + 0.08, fwZ - 0.06),
      new THREE.Vector3(0, bayBaseY + 0.095, fwZ - 0.055),
      new THREE.Vector3(hoodW * 0.36, bayBaseY + 0.08, fwZ - 0.06),
      new THREE.Vector3(hoodW * 0.38, bayBaseY + 0.04, radZ + 0.28),
    ],
    0.012,
    wireMat,
    14,
    6,
    track,
  );

  return {
    group,
    detailGroup,
    engineBlockGroup,
    pulleys,
    coolingFans,
    beltMaterial,
    engineVariantId,
  };
}
