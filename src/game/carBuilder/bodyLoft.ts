import * as THREE from 'three';
import type { VehicleConfig } from '../../shared/vehicles/types.ts';
import type { CarBlueprint } from './blueprints.ts';

export interface LoftedBodyResult {
  lowerBodyGeo: THREE.BufferGeometry;
  upperGreenhouseGeo: THREE.BufferGeometry | null;
  roofGeo: THREE.BufferGeometry | null;
  cPillarGeo: THREE.BufferGeometry | null;
  twoToneSkirtGeo: THREE.BufferGeometry | null;
  wheelWellGeo: THREE.BufferGeometry;
  lodShellGeo: THREE.BufferGeometry;
  rideY: number;
  cowlZ: number;
  frontNoseZ: number;
  rearTailZ: number;
  roofFrontZ: number;
  roofRearZ: number;
  rearGlassBaseZ: number;
  beltY: number;
  roofY: number;
  /** Exact half-width of outer sculpted skin at longitudinal position z */
  sampleOuterHalfWidth: (z: number) => number;
  /** Exact upper deck/hood/trunk height at longitudinal position z */
  sampleDeckY: (z: number) => number;
  /** Exact curved cabin outer X at (z, normalized height 0..1) */
  sampleSideX: (z: number, yFrac: number) => number;
  /** Exact bottom rocker/bumper Y at longitudinal position z */
  sampleBottomY: (z: number) => number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-5, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * High-fidelity multi-station automotive surfacing loft:
 * - 60 stations x 19 cross-section verts (highDetail) for smooth compound curvature
 * - Rounded super-ellipse front & rear bumper corner wraparound
 * - Raised fender crests over front wheels & muscular rear haunches
 * - Multi-station curved greenhouse (windshield / side glass / rear hatch / sedan C-pillars)
 * - Sculpted painted C-pillar sail panels & crowned roof dome
 * - Contoured two-tone lower cladding that hugs wheel arches cleanly
 */
export function buildLoftedCarBody(
  spec: VehicleConfig,
  bp: CarBlueprint,
  highDetail: boolean,
): LoftedBodyResult {
  const dims = spec.dimensions;
  const halfL = dims.lengthM * 0.5;
  const halfW = dims.widthM * 0.5;
  const axleZ = dims.wheelBaseM * 0.5; // front at -axleZ, rear at +axleZ
  const frontR = spec.wheels.frontWheelRadiusM;
  const rearR = spec.wheels.rearWheelRadiusM;
  const rideY = Math.min(frontR, rearR) * 0.44;
  const beltBaseY = rideY + bp.beltHeight;
  const roofY = dims.heightM;
  const cowlZ = -halfL * bp.cowlFrac;
  const frontNoseZ = -halfL;
  const rearTailZ = halfL;
  const roofFrontZ = -halfL * bp.roofFrontFrac;
  const roofRearZ = -halfL * bp.roofRearFrac;
  const deckEndZ = -halfL * bp.deckEndFrac;

  const rearGlassDrop =
    bp.greenhouse === 'hatch'
      ? 0.72
      : bp.greenhouse === 'fastback'
        ? 0.88
        : bp.greenhouse === 'sedan'
          ? 0.54
          : 0.62;
  const rearGlassBaseZ = Math.min(deckEndZ - 0.05, roofRearZ + rearGlassDrop);

  // Planform width envelope with rounded bumper wraparound corners
  const sampleWidthFactor = (z: number): number => {
    const u = clamp01((z + halfL) / (2 * halfL)); // 0 = front, 1 = rear
    const noseSpan = 0.14 + bp.bumperRoundness * 0.12;
    const tailSpan = 0.12 + bp.bumperRoundness * 0.1;
    let w = 1.0;
    if (u < noseSpan) {
      const k = u / noseSpan;
      const curve = Math.pow(k, 0.52 + (1 - bp.bumperRoundness) * 0.38);
      w = bp.noseTaper + (1 - bp.noseTaper) * curve;
    } else if (u > 1 - tailSpan) {
      const k = (1 - u) / tailSpan;
      const curve = Math.pow(k, 0.52 + (1 - bp.bumperRoundness) * 0.38);
      w = bp.tailTaper + (1 - bp.tailTaper) * curve;
    }
    // Coke-bottle subtle waist taper between axles
    const centerDist = Math.abs(u - 0.5);
    const pinch = (1 - smoothstep(0.0, 0.28, centerDist)) * (0.022 + 0.026 * bp.curviness);
    return w - pinch;
  };

  // Sculpted wheel-arch fender flares centered on real axles
  const sampleFlare = (z: number): number => {
    const dF = Math.abs(z - -axleZ);
    const dR = Math.abs(z - axleZ);
    const fArch = Math.exp(-Math.pow(dF / (frontR * 1.48), 2.2)) * bp.frontFlare;
    const rArch = Math.exp(-Math.pow(dR / (rearR * 1.62), 2.0)) * bp.rearFlare;
    return Math.max(fArch, rArch);
  };

  const sampleOuterHalfWidth = (z: number): number => halfW * sampleWidthFactor(z) + sampleFlare(z);

  // Semicircular wheel-arch cutout lifting the lower edge tightly around tires
  const sampleArchLift = (z: number): number => {
    const marginF = frontR * 1.13;
    const marginR = rearR * 1.13;
    let lift = 0;
    const dF = Math.abs(z - -axleZ);
    if (dF < marginF) {
      const h = Math.sqrt(Math.max(0, marginF * marginF - dF * dF));
      lift = Math.max(lift, frontR + h * 0.94);
    }
    const dR = Math.abs(z - axleZ);
    if (dR < marginR) {
      const h = Math.sqrt(Math.max(0, marginR * marginR - dR * dR));
      lift = Math.max(lift, rearR + h * 0.94);
    }
    return lift;
  };

  const sampleDeckY = (z: number): number => {
    if (z < cowlZ) {
      const t = clamp01((z - frontNoseZ) / Math.max(0.1, cowlZ - frontNoseZ));
      const noseY = rideY + bp.noseHeight;
      const cowlY = beltBaseY + 0.04;
      // Front bumper drop rounds off smoothly right at nose tip
      const tipRound = smoothstep(0.0, 0.14, t);
      const slope = Math.pow(t, 0.62 + (1 - bp.curviness) * 0.24);
      const bow = bp.curviness * 0.03 * Math.sin(t * Math.PI);
      return (noseY - 0.055 * (1 - tipRound)) + (cowlY - noseY) * slope + bow + 0.055 * (1 - tipRound) * 0.2;
    }
    if (z <= deckEndZ) {
      const t = clamp01((z - cowlZ) / Math.max(0.1, deckEndZ - cowlZ));
      // Subtle upward wedge rake along beltline
      const rake = (bp.deckHeight - bp.beltHeight - 0.04) * smoothstep(0, 1, t);
      // Slight rear haunch swell over rear axle on Supra/S15/FD3S
      const dR = Math.abs(z - axleZ);
      const haunch = Math.exp(-Math.pow(dR / 0.68, 2)) * (bp.rearFlare * 0.42);
      return beltBaseY + 0.04 + rake + haunch;
    }
    const t = clamp01((z - deckEndZ) / Math.max(0.05, rearTailZ - deckEndZ));
    return rideY + bp.deckHeight - Math.pow(t, 1.45) * 0.09;
  };

  const sampleBottomY = (z: number): number => {
    if (z < -halfL + 0.48) {
      const t = clamp01((z - frontNoseZ) / 0.48);
      return bp.frontChinY + (rideY - 0.015 - bp.frontChinY) * smoothstep(0, 1, t);
    }
    if (z > halfL - 0.48) {
      const t = clamp01((rearTailZ - z) / 0.48);
      return bp.rearBottomY + (rideY - 0.015 - bp.rearBottomY) * smoothstep(0, 1, t);
    }
    return rideY - 0.018;
  };

  // Sculpted side X offset for doors/panel seams conforming to compound curve
  const sampleSideX = (z: number, yFrac: number): number => {
    const outerX = sampleOuterHalfWidth(z);
    // yFrac: 0 = lower rocker, 0.55 = mid door bulge, 1.0 = beltline shoulder
    const bulge = Math.sin(clamp01(yFrac) * Math.PI) * (0.018 + 0.024 * bp.curviness);
    const sillTuck = (1 - smoothstep(0, 0.25, yFrac)) * (0.04 + 0.03 * bp.curviness);
    const shoulderTuck = smoothstep(0.68, 1.0, yFrac) * (0.055 + 0.035 * bp.curviness);
    return outerX + bulge - sillTuck - shoulderTuck;
  };

  // Raised front fender crest height near wheel arches (iconic FD3S / Supra / S15 / JZX100 brow!)
  const sampleFenderCrest = (z: number): number => {
    if (z > cowlZ + 0.12) return 0;
    const dF = Math.abs(z - -axleZ);
    const tFront = clamp01((z - frontNoseZ) / Math.max(0.1, cowlZ - frontNoseZ));
    return Math.exp(-Math.pow(dF / (frontR * 1.45), 2)) * bp.fenderCrest * (0.35 + 0.65 * Math.sin(tFront * Math.PI));
  };

  // --- 1. Lower Body Loft (19 cross-section vertices per station!) ---
  const zCount = highDetail ? 56 : 26;
  const ringVerts = 19;

  // Profile cross-section from -underX CCW up left flank, across hood/deck, down right flank to +underX
  const buildRing = (z: number): [number, number][] => {
    const outerX = sampleOuterHalfWidth(z);
    const rawBotY = sampleBottomY(z);
    const archY = sampleArchLift(z);
    const topY = sampleDeckY(z);
    const sideBotY = Math.max(rawBotY, Math.min(topY - 0.1, archY));
    const span = Math.max(0.08, topY - sideBotY);

    const crest = sampleFenderCrest(z);
    const creaseOut = bp.sideCrease * 0.012;
    const crown = z < cowlZ ? bp.hoodCrown * smoothstep(frontNoseZ, cowlZ, z) : 0.016;

    // 9 points per half side + 1 center top point = 19 vertices
    const underX = Math.max(0.45, outerX - 0.25);
    const y0 = rawBotY;
    const y1 = sideBotY;
    const y2 = sideBotY + span * 0.18;
    const y3 = sideBotY + span * 0.42;
    const y4 = sideBotY + span * 0.66;
    const y5 = sideBotY + span * 0.84;
    const y6 = topY - 0.022 + crest * 0.85;
    const y7 = topY + crest + crown * 0.35;
    const y8 = topY + crown * 0.82;
    const y9 = topY + crown;

    const x1 = sampleSideX(z, 0.0);
    const x2 = sampleSideX(z, 0.18);
    const x3 = sampleSideX(z, 0.42) + 0.008;
    const x4 = sampleSideX(z, 0.66) + creaseOut;
    const x5 = sampleSideX(z, 0.84) + creaseOut * 0.6;
    const x6 = sampleSideX(z, 1.0) - 0.01;
    const x7 = x6 * 0.84;
    const x8 = x6 * 0.44;

    return [
      [-underX, y0],
      [-x1, y1],
      [-x2, y2],
      [-x3, y3],
      [-x4, y4],
      [-x5, y5],
      [-x6, y6],
      [-x7, y7],
      [-x8, y8],
      [0, y9],
      [x8, y8],
      [x7, y7],
      [x6, y6],
      [x5, y5],
      [x4, y4],
      [x3, y3],
      [x2, y2],
      [x1, y1],
      [underX, y0],
    ];
  };

  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= zCount; i++) {
    const t = i / zCount;
    const z = frontNoseZ + t * (rearTailZ - frontNoseZ);
    // Subtle bumper crown bow forward at center front & rear
    const noseBow = z < frontNoseZ + 0.25 ? (1 - clamp01((z - frontNoseZ) / 0.25)) * 0.045 * (0.4 + 0.6 * bp.bumperRoundness) : 0;
    const tailBow = z > rearTailZ - 0.25 ? (1 - clamp01((rearTailZ - z) / 0.25)) * 0.04 * (0.4 + 0.6 * bp.bumperRoundness) : 0;
    const ring = buildRing(z);
    for (let j = 0; j < ringVerts; j++) {
      const nx = Math.abs(ring[j][0]) / Math.max(0.1, halfW);
      const bow = (1 - nx * nx) * (tailBow - noseBow);
      positions.push(ring[j][0], ring[j][1], z + bow);
      uvs.push(j / (ringVerts - 1), t);
    }
  }

  for (let i = 0; i < zCount; i++) {
    for (let j = 0; j < ringVerts - 1; j++) {
      const a = i * ringVerts + j;
      const b = a + 1;
      const c = a + ringVerts;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
    const bl = i * ringVerts;
    const br = i * ringVerts + (ringVerts - 1);
    const blNext = (i + 1) * ringVerts;
    const brNext = (i + 1) * ringVerts + (ringVerts - 1);
    indices.push(br, brNext, bl, bl, brNext, blNext);
  }

  // Smoothly crowned front & rear bumper caps
  const fBowAmt = 0.05 * (0.4 + 0.6 * bp.bumperRoundness);
  const frontCenterIdx = positions.length / 3;
  positions.push(0, (sampleBottomY(frontNoseZ) + sampleDeckY(frontNoseZ)) * 0.52, frontNoseZ - fBowAmt);
  uvs.push(0.5, 0.0);
  for (let j = 0; j < ringVerts - 1; j++) {
    indices.push(frontCenterIdx, j, j + 1);
  }
  indices.push(frontCenterIdx, ringVerts - 1, 0);

  const rearBase = zCount * ringVerts;
  const rBowAmt = 0.045 * (0.4 + 0.6 * bp.bumperRoundness);
  const rearCenterIdx = positions.length / 3;
  positions.push(0, (sampleBottomY(rearTailZ) + sampleDeckY(rearTailZ)) * 0.52, rearTailZ + rBowAmt);
  uvs.push(0.5, 1.0);
  for (let j = 0; j < ringVerts - 1; j++) {
    indices.push(rearCenterIdx, rearBase + j + 1, rearBase + j);
  }
  indices.push(rearCenterIdx, rearBase, rearBase + ringVerts - 1);

  const lowerBodyGeo = new THREE.BufferGeometry();
  lowerBodyGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  lowerBodyGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  lowerBodyGeo.setIndex(indices);
  lowerBodyGeo.computeVertexNormals();

  // --- 2. Wheel Well Liners ---
  const wellPos: number[] = [];
  const wellIdx: number[] = [];
  const addWell = (cx: number, cz: number, r: number, side: -1 | 1) => {
    const segs = highDetail ? 16 : 8;
    const base = wellPos.length / 3;
    const w = 0.3;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI;
      const z = cz + Math.cos(a) * (r * 1.12);
      const y = Math.max(rideY, r + Math.sin(a) * (r * 1.08));
      wellPos.push(cx - side * w, y, z);
      wellPos.push(cx + side * 0.025, y, z);
      if (i < segs) {
        const k = base + i * 2;
        if (side === 1) wellIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        else wellIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
  };
  addWell(-halfW + 0.06, -axleZ, frontR, -1);
  addWell(halfW - 0.06, -axleZ, frontR, 1);
  addWell(-halfW + 0.06, axleZ, rearR, -1);
  addWell(halfW - 0.06, axleZ, rearR, 1);
  const wheelWellGeo = new THREE.BufferGeometry();
  wheelWellGeo.setAttribute('position', new THREE.Float32BufferAttribute(wellPos, 3));
  wheelWellGeo.setIndex(wellIdx);
  wheelWellGeo.computeVertexNormals();

  // --- 3. Contoured Two-Tone Lower Cladding (hugs body & wheel arches — NO boxy slab!) ---
  let twoToneSkirtGeo: THREE.BufferGeometry | null = null;
  if (bp.twoToneHex) {
    const ttPos: number[] = [];
    const ttIdx: number[] = [];
    const ttSteps = highDetail ? 40 : 20;
    const ttTopH = (bp.twoToneHeightFrac ?? 0.35) * bp.beltHeight;
    for (let side = -1; side <= 1; side += 2) {
      const base = ttPos.length / 3;
      for (let i = 0; i <= ttSteps; i++) {
        const t = i / ttSteps;
        const z = frontNoseZ + 0.03 + t * (rearTailZ - frontNoseZ - 0.06);
        const rawBot = sampleBottomY(z);
        const arch = sampleArchLift(z);
        const bot = Math.max(rawBot, arch);
        const top = Math.max(bot + 0.008, rideY + ttTopH);
        const xBot = sampleSideX(z, 0.02) + 0.01;
        const xTop = sampleSideX(z, 0.36) + 0.011;
        ttPos.push(side * xBot, bot, z);
        ttPos.push(side * xTop, top, z);
        if (i < ttSteps) {
          const k = base + i * 2;
          if (side === 1) ttIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
          else ttIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        }
      }
    }
    const ttGeo = new THREE.BufferGeometry();
    ttGeo.setAttribute('position', new THREE.Float32BufferAttribute(ttPos, 3));
    ttGeo.setIndex(ttIdx);
    ttGeo.computeVertexNormals();
    twoToneSkirtGeo = ttGeo;
  }

  // --- 4. Curved Multi-Station Greenhouse Glass, Crowned Roof & Painted C-Pillar Sail Panels ---
  const cabinBotY = beltBaseY + 0.018;
  const botHalfW = halfW - 0.095;
  const topHalfW = botHalfW * bp.tumblehome;

  let upperGreenhouseGeo: THREE.BufferGeometry | null = null;
  let roofGeo: THREE.BufferGeometry | null = null;
  let cPillarGeo: THREE.BufferGeometry | null = null;

  if (bp.hasOpenTop) {
    // Curved wraparound raked roadster windshield
    const wsTopZ = roofFrontZ + 0.08;
    const wsY = roofY - 0.03;
    const segs = 12;
    const v: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= segs; i++) {
      const s = (i / segs) * 2 - 1; // -1..1
      const bow = (1 - s * s) * -0.09; // sweeps backward at edges!
      v.push(s * botHalfW, cabinBotY, cowlZ + 0.02 + bow);
      v.push(s * topHalfW, wsY, wsTopZ + bow * 0.85);
      if (i < segs) {
        const k = i * 2;
        idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3, k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    upperGreenhouseGeo = g;
  } else {
    // Smooth longitudinal cabin profile function (distinct per sedan/coupe/fastback/hatch!)
    const gStart = cowlZ + 0.02;
    const gEnd = rearGlassBaseZ;
    const gLen = Math.max(0.5, gEnd - gStart);
    const zSegs = highDetail ? 24 : 12;
    const xSegs = 8;

    const sampleCabinHeight = (z: number): number => {
      if (z < roofFrontZ) {
        // Raked gently curved windshield
        const t = clamp01((z - gStart) / Math.max(0.08, roofFrontZ - gStart));
        const pow = bp.greenhouse === 'sedan' ? 0.88 : 0.82;
        return cabinBotY + (roofY - 0.035 - cabinBotY) * Math.pow(t, pow);
      }
      if (z <= roofRearZ) {
        // Smooth crowned longitudinal roof arc
        const t = clamp01((z - roofFrontZ) / Math.max(0.1, roofRearZ - roofFrontZ));
        const arch = Math.sin(t * Math.PI) * bp.roofCrown;
        return roofY - 0.035 + arch;
      }
      // Distinct rear glass slope per body type!
      const t = clamp01((z - roofRearZ) / Math.max(0.08, gEnd - roofRearZ));
      const dropPower =
        bp.greenhouse === 'fastback'
          ? 1.15 // sleek Supra / FD3S / FC3S sweep!
          : bp.greenhouse === 'hatch'
            ? 1.05 // AE86 crisp liftback glass
            : bp.greenhouse === 'sedan'
              ? 1.38 // Chaser JZX100 steeper executive glass!
              : 1.24;
      const baseAtEnd = sampleDeckY(gEnd) - 0.01;
      return (roofY - 0.035) + (baseAtEnd - (roofY - 0.035)) * Math.pow(t, dropPower);
    };

    const sampleCabinHalfW = (z: number, h: number): number => {
      const yFrac = clamp01((h - cabinBotY) / Math.max(0.1, roofY - cabinBotY));
      const wBase = sampleOuterHalfWidth(z) - 0.085;
      // Smooth inward tumblehome curve (rounded shoulder -> roof rail)
      const tumble = 1 - Math.pow(yFrac, 1.12) * (1 - bp.tumblehome);
      // Slight planform taper toward windshield & rear glass corners
      const u = clamp01((z - gStart) / gLen);
      const endPinch = 1 - (Math.pow(Math.abs(u - 0.48) * 2, 2.6)) * (0.04 + 0.03 * bp.curviness);
      return wBase * tumble * endPinch;
    };

    // Build curved glass shell: windshield + left/right side glass + rear window
    const gp: number[] = [];
    const gi: number[] = [];
    const uPts = 14; // wrap around cross-section: bot-left -> top-left -> crown -> top-right -> bot-right
    for (let i = 0; i <= zSegs; i++) {
      const t = i / zSegs;
      const z = gStart + t * gLen;
      const hCenter = sampleCabinHeight(z);
      const wTop = sampleCabinHalfW(z, hCenter);
      const wBot = sampleOuterHalfWidth(z) - 0.085;
      // Subtle windshield/rear-glass curve in Z
      const edgeSweep = (i === 0 ? -0.06 : i === zSegs ? 0.05 : 0) * (0.5 + 0.5 * bp.curviness);

      for (let j = 0; j <= uPts; j++) {
        const u = j / uPts; // 0 = left beltline, 0.25 = left rail, 0.5 = roof center, 0.75 = right rail, 1 = right beltline
        let x: number;
        let y: number;
        if (u <= 0.2) {
          const k = u / 0.2;
          x = -wBot + (wBot - wTop) * k;
          y = cabinBotY + (hCenter - cabinBotY) * k;
        } else if (u >= 0.8) {
          const k = (1 - u) / 0.2;
          x = wBot - (wBot - wTop) * k;
          y = cabinBotY + (hCenter - cabinBotY) * k;
        } else {
          const s = ((u - 0.2) / 0.6) * 2 - 1; // -1..1 across top
          x = s * wTop;
          y = hCenter + (1 - s * s) * (bp.roofCrown * 0.42);
        }
        const zOff = edgeSweep * (1 - Math.abs(x) / Math.max(0.1, wBot));
        gp.push(x, y, z + zOff);
      }
    }
    const stride = uPts + 1;
    for (let i = 0; i < zSegs; i++) {
      for (let j = 0; j < uPts; j++) {
        const a = i * stride + j;
        const b = a + 1;
        const c = a + stride;
        const d = c + 1;
        gi.push(a, c, b, b, c, d);
      }
    }
    upperGreenhouseGeo = new THREE.BufferGeometry();
    upperGreenhouseGeo.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3));
    upperGreenhouseGeo.setIndex(gi);
    upperGreenhouseGeo.computeVertexNormals();

    // Sculpted Curved Painted Roof Panel sitting flush above glass top!
    const rp: number[] = [];
    const ri: number[] = [];
    const rSegsZ = highDetail ? 12 : 6;
    for (let i = 0; i <= rSegsZ; i++) {
      const t = i / rSegsZ;
      const z = roofFrontZ - 0.02 + t * (roofRearZ - roofFrontZ + 0.06);
      const hCenter = sampleCabinHeight(z) + 0.012;
      const wTop = sampleCabinHalfW(z, hCenter) + 0.018;
      for (let j = 0; j <= xSegs; j++) {
        const s = (j / xSegs) * 2 - 1;
        const arch = (1 - s * s) * (bp.roofCrown * 0.48 + 0.01);
        rp.push(s * wTop, hCenter + arch, z);
      }
    }
    const rStride = xSegs + 1;
    for (let i = 0; i < rSegsZ; i++) {
      for (let j = 0; j < xSegs; j++) {
        const a = i * rStride + j;
        const b = a + 1;
        const c = a + rStride;
        const d = c + 1;
        ri.push(a, c, b, b, c, d);
      }
    }
    roofGeo = new THREE.BufferGeometry();
    roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    roofGeo.setIndex(ri);
    roofGeo.computeVertexNormals();

    // Thick Sculpted Painted C-Pillar Sail Panels (critical for Chaser/Skyline/Silvia/Supra identity!)
    // Horizontal ribs share the same height Y at front and back so normals never invert across the roof crease
    const cpPos: number[] = [];
    const cpIdx: number[] = [];
    const cpSteps = 10;
    const thick = bp.cPillarWidth;
    for (const side of [-1, 1] as const) {
      const base = cpPos.length / 3;
      for (let i = 0; i <= cpSteps; i++) {
        const t = i / cpSteps; // 0 = rear roof rail, 1 = rear deck beltline
        const zBack = roofRearZ + t * (gEnd - roofRearZ);
        const yBack = sampleCabinHeight(zBack) + 0.008;
        const y = i === cpSteps ? sampleDeckY(gEnd) - 0.01 : yBack;
        // Clean trapezoidal sweep: narrow at roof rail, wider planted base on rear quarter deck
        const zFront = zBack - thick * (0.58 + 0.55 * t);
        const wBack = sampleCabinHalfW(zBack, y) + 0.015;
        const wFront = sampleCabinHalfW(zFront, y) + 0.016;
        cpPos.push(side * wFront, y, zFront);
        cpPos.push(side * wBack, y, zBack);
        if (i < cpSteps) {
          const k = base + i * 2;
          // k->k+1 is +Z (rearward), k->k+2 is -Y (downward) -> cross (+Z x -Y) = +X outward for right side
          if (side === 1) cpIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
          else cpIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        }
      }
    }
    cPillarGeo = new THREE.BufferGeometry();
    cPillarGeo.setAttribute('position', new THREE.Float32BufferAttribute(cpPos, 3));
    cPillarGeo.setIndex(cpIdx);
    cPillarGeo.computeVertexNormals();
  }

  // --- Lightweight LOD1 distant silhouette shell ---
  const lodShellGeo = new THREE.BoxGeometry(dims.widthM * 0.94, dims.heightM * 0.72, dims.lengthM * 0.94);
  lodShellGeo.translate(0, rideY + dims.heightM * 0.36, 0);

  return {
    lowerBodyGeo,
    upperGreenhouseGeo,
    roofGeo,
    cPillarGeo,
    twoToneSkirtGeo,
    wheelWellGeo,
    lodShellGeo,
    rideY,
    cowlZ,
    frontNoseZ,
    rearTailZ,
    roofFrontZ,
    roofRearZ,
    rearGlassBaseZ,
    beltY: beltBaseY,
    roofY,
    sampleOuterHalfWidth,
    sampleDeckY,
    sampleSideX,
    sampleBottomY,
  };
}
