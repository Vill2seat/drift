import * as THREE from 'three';
import type { VehicleConfig } from '../../shared/vehicles/types.ts';
import type { CarBlueprint } from './blueprints.ts';

export type SuspensionLayout = 'macpherson' | 'double_wishbone' | 'multilink' | 'live_axle';

export interface WheelAssembly {
  steerPivot: THREE.Group;
  camberPivot: THREE.Group;
  spinGroup: THREE.Group;
  rotorDisc: THREE.Mesh;
  caliperGroup: THREE.Group;
  suspensionArm: THREE.Object3D;
  upperArm?: THREE.Object3D;
  tieRod?: THREE.Object3D;
  coilSpring: THREE.Mesh;
  damperRod: THREE.Mesh;
  halfShaft?: THREE.Object3D;
  isFront: boolean;
  isRear: boolean;
  side: -1 | 1;
}

export interface WheelsAndUnderbodyResult {
  wheels: WheelAssembly[];
  underbodyGroup: THREE.Group;
  driveshaft: THREE.Mesh;
  frontLayout: SuspensionLayout;
  rearLayout: SuspensionLayout;
  frontRotorMm: number;
  rearRotorMm: number;
  frontPistons: number;
  rearPistons: number;
}

function parseMm(text: string, fallback: number): number {
  const m = text.match(/(\d{3})\s*мм/i);
  return m ? Number(m[1]) : fallback;
}

function parsePistons(text: string, fallback: number): number {
  const m = text.match(/(\d)\s*-поршн/i);
  return m ? Number(m[1]) : fallback;
}

function parseFrontLayout(spec: VehicleConfig): SuspensionLayout {
  const s = spec.suspension.front.toLowerCase();
  if (s.includes('двухрычаж') || s.includes('wishbone')) return 'double_wishbone';
  if (s.includes('многорычаж') || s.includes('multi-link')) return 'multilink';
  return 'macpherson';
}

function parseRearLayout(spec: VehicleConfig): SuspensionLayout {
  const s = spec.suspension.rear.toLowerCase();
  if (s.includes('зависим') || s.includes('панара') || s.includes('4-link')) return 'live_axle';
  if (s.includes('двухрычаж') || s.includes('wishbone')) return 'double_wishbone';
  return 'multilink';
}

function makeHelixSpringGeo(
  radius: number,
  height: number,
  coils: number,
  wireRadius: number,
  track: <T extends { dispose: () => void }>(item: T) => T,
): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const steps = Math.max(24, Math.round(coils * 9));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * coils * Math.PI * 2;
    pts.push(new THREE.Vector3(Math.cos(ang) * radius, (t - 0.5) * height, Math.sin(ang) * radius));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  return track(new THREE.TubeGeometry(curve, steps, wireRadius, 6, false));
}

export interface WheelBuildTextures {
  tireTreadMap: THREE.Texture;
  tireSidewallMap: THREE.Texture;
  brakeRotorMap: THREE.Texture;
}

/**
 * Builds sculpted multi-part wheels, spec-matched brake assemblies (spinning rotors,
 * fixed multi-pot calipers + pads + dust shields + brake hoses), and authentic
 * per-model suspension & drivetrain layouts (MacPherson / Multi-Link / Double Wishbone /
 * AE86 4-link live axle + Panhard rod).
 */
export function buildWheelsAndUnderbody(
  spec: VehicleConfig,
  bp: CarBlueprint,
  tex: WheelBuildTextures,
  highDetail: boolean,
  track: <T extends { dispose: () => void }>(item: T) => T,
): WheelsAndUnderbodyResult {
  const dims = spec.dimensions;
  const axleZ = dims.wheelBaseM * 0.5;
  const frontR = spec.wheels.frontWheelRadiusM;
  const rearR = spec.wheels.rearWheelRadiusM;
  const frontW = spec.wheels.frontWidthMm / 1000;
  const rearW = spec.wheels.rearWidthMm / 1000;
  const fTrackHalf = dims.frontTrackM * 0.5;
  const rTrackHalf = dims.rearTrackM * 0.5;

  const frontLayout = parseFrontLayout(spec);
  const rearLayout = parseRearLayout(spec);
  const frontRotorMm = parseMm(spec.brakes.front, 280);
  const rearRotorMm = parseMm(spec.brakes.rear, 260);
  const frontPistons = parsePistons(spec.brakes.front, frontRotorMm >= 295 ? 4 : 2);
  const rearPistons = parsePistons(spec.brakes.rear, rearRotorMm >= 295 ? 2 : 1);

  const isBilstein = spec.suspension.front.toLowerCase().includes('bilstein');

  // --- Shared PBR Materials ---
  const tireMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x181a1f,
      map: tex.tireTreadMap,
      roughness: 0.9,
      metalness: 0.04,
    }),
  );
  const sidewallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x1b1d23,
      map: tex.tireSidewallMap,
      roughness: 0.86,
      metalness: 0.05,
    }),
  );
  const rimMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(spec.wheels.rimColorHex),
      metalness: 0.92,
      roughness: 0.18,
    }),
  );
  const lipMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe5e7eb,
      metalness: 0.96,
      roughness: 0.09,
    }),
  );
  const discMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x9aa4b2,
      map: tex.brakeRotorMap,
      metalness: 0.86,
      roughness: 0.3,
    }),
  );
  const hatMat = track(new THREE.MeshStandardMaterial({ color: 0x262b33, metalness: 0.65, roughness: 0.45 }));
  const caliperMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(bp.caliperHex),
      metalness: 0.56,
      roughness: 0.35,
    }),
  );
  const padMat = track(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.85, metalness: 0.1 }));
  const shieldMat = track(new THREE.MeshStandardMaterial({ color: 0x252a32, roughness: 0.68, metalness: 0.6 }));
  const lugMat = track(new THREE.MeshStandardMaterial({ color: 0x1f2937, metalness: 0.88, roughness: 0.24 }));
  const chromeMat = track(new THREE.MeshStandardMaterial({ color: 0xdbe3ec, metalness: 0.94, roughness: 0.14 }));
  const suspMat = track(new THREE.MeshStandardMaterial({ color: 0x272d36, roughness: 0.62, metalness: 0.64 }));
  const alloyArmMat = track(new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.38, metalness: 0.78 }));
  const springMat = track(
    new THREE.MeshStandardMaterial({
      color: isBilstein ? 0x1e3a8a : 0x1f2937,
      roughness: 0.38,
      metalness: 0.45,
    }),
  );
  const damperMat = track(
    new THREE.MeshStandardMaterial({
      color: isBilstein ? 0xeab308 : 0x334155,
      roughness: 0.36,
      metalness: 0.58,
    }),
  );
  const swayBarMat = track(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.42, metalness: 0.68 }));
  const rubberMat = track(new THREE.MeshStandardMaterial({ color: 0x14161b, roughness: 0.92, metalness: 0.05 }));
  const exhaustMat = track(new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.82, roughness: 0.28 }));

  const radialSegs = highDetail ? 28 : 18;
  const frontRimRatio = Math.max(0.58, Math.min(0.76, (spec.wheels.frontRimInch * 0.0254 * 0.5) / frontR));
  const rearRimRatio = Math.max(0.58, Math.min(0.76, (spec.wheels.rearRimInch * 0.0254 * 0.5) / rearR));

  const makeTireGeo = (r: number, rimRatio: number, w: number) => {
    const hw = w * 0.5;
    const innerR = r * rimRatio;
    const pts = [
      new THREE.Vector2(innerR, -hw * 0.9),
      new THREE.Vector2(r * (rimRatio + (1 - rimRatio) * 0.45), -hw),
      new THREE.Vector2(r * 0.985, -hw * 0.91),
      new THREE.Vector2(r, -hw * 0.56),
      new THREE.Vector2(r, hw * 0.56),
      new THREE.Vector2(r * 0.985, hw * 0.91),
      new THREE.Vector2(r * (rimRatio + (1 - rimRatio) * 0.45), hw),
      new THREE.Vector2(innerR, hw * 0.9),
    ];
    const g = track(new THREE.LatheGeometry(pts, radialSegs));
    g.rotateZ(Math.PI / 2);
    return g;
  };

  const makeRimBarrelGeo = (r: number, rimRatio: number, w: number) => {
    const rimR = r * (rimRatio + 0.025);
    const hw = w * 0.5;
    const pts = [
      new THREE.Vector2(rimR * 0.84, -hw * 0.86),
      new THREE.Vector2(rimR * 0.96, -hw * 0.89),
      new THREE.Vector2(rimR, -hw * 0.97),
      new THREE.Vector2(rimR, hw * 0.97),
      new THREE.Vector2(rimR * 0.96, hw * 0.89),
      new THREE.Vector2(rimR * 0.84, hw * 0.86),
    ];
    const g = track(new THREE.LatheGeometry(pts, radialSegs));
    g.rotateZ(Math.PI / 2);
    return g;
  };

  const makeSidewallRingGeo = (r: number, rimRatio: number) => {
    const g = track(new THREE.RingGeometry(r * (rimRatio + 0.02), r * 0.955, radialSegs));
    return g;
  };

  const frontTireGeo = makeTireGeo(frontR, frontRimRatio, frontW);
  const rearTireGeo = makeTireGeo(rearR, rearRimRatio, rearW);
  const frontBarrelGeo = makeRimBarrelGeo(frontR, frontRimRatio, frontW);
  const rearBarrelGeo = makeRimBarrelGeo(rearR, rearRimRatio, rearW);
  const frontSidewallGeo = makeSidewallRingGeo(frontR, frontRimRatio);
  const rearSidewallGeo = makeSidewallRingGeo(rearR, rearRimRatio);

  // Spec-accurate brake rotor radii (capped safely inside rim barrel!)
  const fDiscR = Math.min(frontR * frontRimRatio * 0.88, (frontRotorMm / 1000) * 0.5);
  const rDiscR = Math.min(rearR * rearRimRatio * 0.86, (rearRotorMm / 1000) * 0.5);

  const frontDiscGeo = track(new THREE.CylinderGeometry(fDiscR, fDiscR, 0.026, 22));
  frontDiscGeo.rotateZ(Math.PI / 2);
  const rearDiscGeo = track(new THREE.CylinderGeometry(rDiscR, rDiscR, 0.022, 22));
  rearDiscGeo.rotateZ(Math.PI / 2);

  const springGeo = makeHelixSpringGeo(0.044, 0.21, 6.5, 0.0085, track);
  const spokeCount = Math.max(4, Math.min(7, spec.wheels.rimSpokes));
  const spokeWidth = spokeCount >= 7 ? 0.026 : spokeCount === 4 ? 0.048 : 0.036;
  const spokeGeoF = track(new THREE.BoxGeometry(0.028, frontR * (frontRimRatio - 0.08), spokeWidth));
  const spokeGeoR = track(new THREE.BoxGeometry(0.028, rearR * (rearRimRatio - 0.08), spokeWidth));
  const lugGeo = track(new THREE.CylinderGeometry(0.01, 0.01, 0.036, 6));
  lugGeo.rotateZ(Math.PI / 2);
  const lugCount = spec.wheels.frontRimInch <= 14 ? 4 : 5;

  const armMat = bp.preset === 'fd' || bp.preset === 's2000' || bp.preset === 'r34' ? alloyArmMat : suspMat;

  const wheelDefs: { x: number; z: number; r: number; discR: number; rimRatio: number; pistons: number; layout: SuspensionLayout; w: number; isFront: boolean; side: -1 | 1 }[] = [
    { x: -fTrackHalf, z: -axleZ, r: frontR, discR: fDiscR, rimRatio: frontRimRatio, pistons: frontPistons, layout: frontLayout, w: frontW, isFront: true, side: -1 },
    { x: fTrackHalf, z: -axleZ, r: frontR, discR: fDiscR, rimRatio: frontRimRatio, pistons: frontPistons, layout: frontLayout, w: frontW, isFront: true, side: 1 },
    { x: -rTrackHalf, z: axleZ, r: rearR, discR: rDiscR, rimRatio: rearRimRatio, pistons: rearPistons, layout: rearLayout, w: rearW, isFront: false, side: -1 },
    { x: rTrackHalf, z: axleZ, r: rearR, discR: rDiscR, rimRatio: rearRimRatio, pistons: rearPistons, layout: rearLayout, w: rearW, isFront: false, side: 1 },
  ];

  const wheels: WheelAssembly[] = [];

  for (const wd of wheelDefs) {
    const steerPivot = new THREE.Group();
    steerPivot.position.set(wd.x, wd.r, wd.z);

    const camberPivot = new THREE.Group();
    const spinGroup = new THREE.Group();

    // 1. Tire + Sidewall lettering markings
    const tire = new THREE.Mesh(wd.isFront ? frontTireGeo : rearTireGeo, tireMat);
    tire.castShadow = true;
    const swOuter = new THREE.Mesh(wd.isFront ? frontSidewallGeo : rearSidewallGeo, sidewallMat);
    swOuter.rotation.y = wd.side > 0 ? Math.PI / 2 : -Math.PI / 2;
    swOuter.position.x = wd.side * (wd.w * 0.495);
    const barrel = new THREE.Mesh(wd.isFront ? frontBarrelGeo : rearBarrelGeo, lipMat);

    // 2. Spinning Brake Rotor + Center Hat (rotates WITH wheel!)
    const rotorDisc = new THREE.Mesh(wd.isFront ? frontDiscGeo : rearDiscGeo, discMat);
    const rotorX = -wd.side * (wd.w * 0.08);
    rotorDisc.position.x = rotorX;
    const rotorHat = new THREE.Mesh(
      track(new THREE.CylinderGeometry(wd.discR * 0.44, wd.discR * 0.44, 0.044, 14)),
      hatMat,
    );
    rotorHat.rotation.z = Math.PI / 2;
    rotorHat.position.x = rotorX;

    // 3. Rim Hub, Center Cap, Radiating Spokes, Lug Nuts & Valve Stem
    const centerHub = new THREE.Mesh(
      track(new THREE.CylinderGeometry(wd.r * 0.16, wd.r * 0.18, 0.055, 14)),
      rimMat,
    );
    centerHub.rotation.z = Math.PI / 2;
    centerHub.position.x = wd.side * (wd.w * 0.24);

    const centerCap = new THREE.Mesh(
      track(new THREE.CylinderGeometry(wd.r * 0.072, wd.r * 0.072, 0.018, 12)),
      lipMat,
    );
    centerCap.rotation.z = Math.PI / 2;
    centerCap.position.x = wd.side * (wd.w * 0.268);

    const valveStem = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.005, 0.006, 0.028, 6)),
      rubberMat,
    );
    valveStem.position.set(wd.side * (wd.w * 0.34), wd.r * (wd.rimRatio - 0.02), 0);

    spinGroup.add(tire, swOuter, barrel, rotorDisc, rotorHat, centerHub, centerCap, valveStem);

    const spGeo = wd.isFront ? spokeGeoF : spokeGeoR;
    for (let s = 0; s < spokeCount; s++) {
      const ang = (s / spokeCount) * Math.PI * 2;
      const sp = new THREE.Mesh(spGeo, rimMat);
      const rad = wd.r * (wd.rimRatio * 0.5);
      sp.position.set(wd.side * (wd.w * 0.225), Math.cos(ang) * rad, Math.sin(ang) * rad);
      sp.rotation.x = -ang;
      sp.rotation.z = wd.side * -0.14;
      spinGroup.add(sp);
    }

    for (let l = 0; l < lugCount; l++) {
      const a = (l / lugCount) * Math.PI * 2;
      const lug = new THREE.Mesh(lugGeo, lugMat);
      lug.position.set(wd.side * (wd.w * 0.264), Math.cos(a) * (wd.r * 0.1), Math.sin(a) * (wd.r * 0.1));
      spinGroup.add(lug);
    }

    // 4. NON-SPINNING Brake Assembly (Knuckle/Upright, Caliper, Brake Pads, Dust Shield, Hose)
    const caliperGroup = new THREE.Group();
    const calZ = wd.isFront ? wd.discR * 0.86 : -wd.discR * 0.86;
    const calH = wd.pistons >= 4 ? 0.145 : wd.pistons === 2 ? 0.12 : 0.095;
    const calW = wd.pistons >= 4 ? 0.088 : 0.068;
    const calBody = new THREE.Mesh(track(new THREE.BoxGeometry(calW, calH, 0.068)), caliperMat);
    const padIn = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, calH * 0.72, 0.052)), padMat);
    padIn.position.x = -wd.side * 0.022;
    const padOut = padIn.clone();
    padOut.position.x = wd.side * 0.022;
    caliperGroup.add(calBody, padIn, padOut);
    caliperGroup.position.set(rotorX, 0.025, calZ);

    // Backing dust shield behind rotor
    const dustShield = new THREE.Mesh(
      track(new THREE.CylinderGeometry(wd.discR * 1.04, wd.discR * 1.04, 0.008, 18)),
      shieldMat,
    );
    dustShield.rotation.z = Math.PI / 2;
    dustShield.position.x = rotorX - wd.side * 0.024;

    // Hub knuckle / upright
    const knuckle = new THREE.Mesh(track(new THREE.BoxGeometry(0.055, 0.18, 0.11)), suspMat);
    knuckle.position.set(-wd.side * (wd.w * 0.25), 0.0, 0);

    // Flexible brake line hose arcing from caliper to inner fender
    const hoseCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(rotorX, 0.04, calZ),
      new THREE.Vector3(-wd.side * (wd.w * 0.38), 0.09, calZ * 0.65),
      new THREE.Vector3(-wd.side * (wd.w * 0.72), 0.18, calZ * 0.25),
    ]);
    const brakeHose = new THREE.Mesh(track(new THREE.TubeGeometry(hoseCurve, 8, 0.006, 5, false)), rubberMat);

    // Ball joints
    const ballGeo = track(new THREE.SphereGeometry(0.022, 8, 6));
    const lowerBJ = new THREE.Mesh(ballGeo, chromeMat);
    lowerBJ.position.set(-wd.side * (wd.w * 0.25), -0.09, 0);
    camberPivot.add(spinGroup, caliperGroup, dustShield, knuckle, brakeHose, lowerBJ);

    // 5. Spec-Matched Suspension Arms, Coilover Spring & Damper
    const suspensionArm = new THREE.Group();
    const lcaFront = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.026, 0.036)), armMat);
    lcaFront.position.set(-wd.side * 0.16, 0, -0.07);
    lcaFront.rotation.y = wd.side * 0.26;
    const lcaRear = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.026, 0.036)), armMat);
    lcaRear.position.set(-wd.side * 0.16, 0, 0.07);
    lcaRear.rotation.y = -wd.side * 0.26;
    suspensionArm.add(lcaFront, lcaRear);
    suspensionArm.position.set(-wd.side * (wd.w * 0.22), -0.09, 0);
    camberPivot.add(suspensionArm);

    let upperArm: THREE.Object3D | undefined;
    if (wd.layout === 'double_wishbone' || wd.layout === 'multilink') {
      const uGroup = new THREE.Group();
      const ua = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.022, 0.03)), armMat);
      ua.position.set(-wd.side * 0.12, 0, -0.045);
      ua.rotation.y = wd.side * 0.2;
      const ub = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.022, 0.03)), armMat);
      ub.position.set(-wd.side * 0.12, 0, 0.045);
      ub.rotation.y = -wd.side * 0.2;
      uGroup.add(ua, ub);
      uGroup.position.set(-wd.side * (wd.w * 0.22), 0.12, 0);
      const upperBJ = new THREE.Mesh(ballGeo, chromeMat);
      upperBJ.position.set(-wd.side * (wd.w * 0.25), 0.12, 0);
      camberPivot.add(uGroup, upperBJ);
      upperArm = uGroup;
    }

    // Helical Coilover Spring + Damper Tube + Chrome Piston Rod
    const coilX = -wd.side * (wd.w * 0.32 + 0.055);
    const coilSpring = new THREE.Mesh(springGeo, springMat);
    coilSpring.position.set(coilX, 0.145, 0);
    coilSpring.rotation.z = wd.side * 0.16;

    const damperBody = new THREE.Mesh(track(new THREE.CylinderGeometry(0.024, 0.024, 0.22, 10)), damperMat);
    damperBody.position.set(coilX, 0.11, 0);
    damperBody.rotation.z = wd.side * 0.16;

    const damperRod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 8)), chromeMat);
    damperRod.position.set(coilX, 0.2, 0);
    damperRod.rotation.z = wd.side * 0.16;

    camberPivot.add(coilSpring, damperBody, damperRod);

    // Front Steering Tie Rod (moves directly with steerAngle!)
    let tieRod: THREE.Object3D | undefined;
    if (wd.isFront) {
      tieRod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.01, 0.01, 0.36, 8)), chromeMat);
      tieRod.rotation.z = Math.PI / 2;
      tieRod.position.set(-wd.side * 0.22, -0.02, 0.095);
      steerPivot.add(tieRod);
    }

    // Rear Half-Shafts (for IRS cars — AE86 uses solid live axle instead!)
    let halfShaft: THREE.Object3D | undefined;
    if (!wd.isFront && wd.layout !== 'live_axle') {
      const shaftLen = Math.max(0.32, rTrackHalf - 0.16);
      halfShaft = new THREE.Mesh(track(new THREE.CylinderGeometry(0.019, 0.019, shaftLen, 8)), suspMat);
      halfShaft.rotation.z = Math.PI / 2;
      halfShaft.position.set(-wd.side * (shaftLen * 0.5 + 0.06), -0.02, 0);
      camberPivot.add(halfShaft);
    }

    steerPivot.add(camberPivot);

    wheels.push({
      steerPivot,
      camberPivot,
      spinGroup,
      rotorDisc,
      caliperGroup,
      suspensionArm,
      upperArm,
      tieRod,
      coilSpring,
      damperRod,
      halfShaft,
      isFront: wd.isFront,
      isRear: !wd.isFront,
      side: wd.side,
    });
  }

  // --- Underbody Chassis, Subframes, Anti-Roll Bars, Diff, Driveshaft & Exhaust ---
  const underbodyGroup = new THREE.Group();
  const panY = Math.min(frontR, rearR) * 0.46;

  // Floorpan + longitudinal frame rails
  const pan = new THREE.Mesh(track(new THREE.BoxGeometry(dims.widthM * 0.68, 0.055, dims.lengthM * 0.72)), suspMat);
  pan.position.set(0, panY, 0);
  underbodyGroup.add(pan);

  const railGeo = track(new THREE.BoxGeometry(0.075, 0.08, dims.wheelBaseM * 0.85));
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(railGeo, hatMat);
    rail.position.set(side * (dims.widthM * 0.25), panY - 0.025, 0);
    underbodyGroup.add(rail);
  }

  // Front & Rear Subframes
  const fSub = new THREE.Mesh(track(new THREE.BoxGeometry(dims.frontTrackM * 0.52, 0.065, 0.42)), hatMat);
  fSub.position.set(0, frontR * 0.62, -axleZ);
  underbodyGroup.add(fSub);

  // Steering rack housing bolted to front subframe
  const rack = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.028, dims.frontTrackM * 0.56, 10)), alloyArmMat);
  rack.rotation.z = Math.PI / 2;
  rack.position.set(0, frontR * 0.7, -axleZ + 0.095);
  underbodyGroup.add(rack);

  if (rearLayout !== 'live_axle') {
    const rSub = new THREE.Mesh(track(new THREE.BoxGeometry(dims.rearTrackM * 0.56, 0.075, 0.46)), hatMat);
    rSub.position.set(0, rearR * 0.72, axleZ);
    underbodyGroup.add(rSub);
  } else {
    // Authentic AE86 Solid Live Rear Axle + 4-link trailing arms + Panhard rod!
    const axleTube = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.036, 0.036, dims.rearTrackM * 0.88, 12)),
      suspMat,
    );
    axleTube.rotation.z = Math.PI / 2;
    axleTube.position.set(0, rearR, axleZ);
    underbodyGroup.add(axleTube);

    const linkGeo = track(new THREE.CylinderGeometry(0.015, 0.015, 0.48, 8));
    linkGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1]) {
      const lowLink = new THREE.Mesh(linkGeo, hatMat);
      lowLink.position.set(side * 0.42, rearR - 0.05, axleZ - 0.24);
      const upLink = new THREE.Mesh(linkGeo, hatMat);
      upLink.position.set(side * 0.34, rearR + 0.08, axleZ - 0.24);
      underbodyGroup.add(lowLink, upLink);
    }

    // Diagonal Panhard rod stabilizing live axle laterally!
    const panhard = new THREE.Mesh(
      track(new THREE.CylinderGeometry(0.013, 0.013, dims.rearTrackM * 0.62, 8)),
      swayBarMat,
    );
    panhard.rotation.z = Math.PI / 2 + 0.14;
    panhard.position.set(0, rearR - 0.02, axleZ + 0.11);
    underbodyGroup.add(panhard);
  }

  // Front & Rear Anti-Roll (Sway) Bars + End Links
  const makeSwayBar = (z: number, w: number, y: number) => {
    const bar = new THREE.Mesh(track(new THREE.CylinderGeometry(0.014, 0.014, w, 8)), swayBarMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, y, z);
    underbodyGroup.add(bar);
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.02, 0.02, 0.16)), swayBarMat);
      arm.position.set(side * (w * 0.5), y, z - 0.08);
      underbodyGroup.add(arm);
    }
  };
  makeSwayBar(-axleZ + 0.18, dims.frontTrackM * 0.66, frontR * 0.62);
  makeSwayBar(axleZ - 0.16, dims.rearTrackM * 0.64, rearR * 0.64);

  // Differential Pumpkin with cooling fins
  const diffPumpkin = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.2, 0.26)), suspMat);
  diffPumpkin.position.set(0, rearR * 0.85, axleZ);
  underbodyGroup.add(diffPumpkin);
  const finGeo = track(new THREE.BoxGeometry(0.01, 0.16, 0.025));
  for (let i = -3; i <= 3; i++) {
    const fin = new THREE.Mesh(finGeo, alloyArmMat);
    fin.position.set(i * 0.03, rearR * 0.84, axleZ + 0.135);
    underbodyGroup.add(fin);
  }

  // Spinning Driveshaft (synced to rear wheel spin in DriftEngine!)
  const driveshaft = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.038, 0.038, dims.wheelBaseM * 0.78, 10)),
    exhaustMat,
  );
  driveshaft.rotation.x = Math.PI / 2;
  driveshaft.position.set(0, panY + 0.03, 0.1);
  underbodyGroup.add(driveshaft);

  // Fuel tank ahead of rear axle
  const fuelTank = new THREE.Mesh(track(new THREE.BoxGeometry(dims.widthM * 0.48, 0.12, 0.44)), hatMat);
  fuelTank.position.set(-0.08, panY + 0.01, axleZ - 0.48);
  underbodyGroup.add(fuelTank);

  // Full Exhaust Routing: pipe -> catalytic converter -> resonator -> muffler canister
  const exX = dims.widthM * 0.17;
  const exhaustPipe = new THREE.Mesh(
    track(new THREE.CylinderGeometry(0.032, 0.032, dims.lengthM * 0.68, 8)),
    exhaustMat,
  );
  exhaustPipe.rotation.x = Math.PI / 2;
  exhaustPipe.position.set(exX, panY - 0.02, dims.lengthM * 0.04);
  const cat = new THREE.Mesh(track(new THREE.CylinderGeometry(0.062, 0.056, 0.34, 10)), exhaustMat);
  cat.rotation.x = Math.PI / 2;
  cat.position.set(exX, panY - 0.02, -0.35);
  const res = new THREE.Mesh(track(new THREE.CylinderGeometry(0.058, 0.058, 0.42, 10)), exhaustMat);
  res.rotation.x = Math.PI / 2;
  res.position.set(exX, panY - 0.02, 0.48);
  const muffler = new THREE.Mesh(track(new THREE.CylinderGeometry(0.082, 0.082, 0.38, 12)), exhaustMat);
  muffler.rotation.x = Math.PI / 2;
  muffler.position.set(exX, panY + 0.01, dims.lengthM * 0.38);
  underbodyGroup.add(exhaustPipe, cat, res, muffler);

  if (bp.exhaust === 'dual_split') {
    const mufflerL = muffler.clone();
    mufflerL.position.x = -exX;
    underbodyGroup.add(mufflerL);
  }

  return {
    wheels,
    underbodyGroup,
    driveshaft,
    frontLayout,
    rearLayout,
    frontRotorMm,
    rearRotorMm,
    frontPistons,
    rearPistons,
  };
}
