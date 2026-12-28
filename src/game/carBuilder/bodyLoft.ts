import * as THREE from 'three';
import type { VehicleConfig } from '../../shared/vehicles/types.ts';
import type { CarBlueprint } from './blueprints.ts';

export interface LoftedBodyResult {
  lowerBodyGeo: THREE.BufferGeometry;
  upperGreenhouseGeo: THREE.BufferGeometry | null;
  roofGeo: THREE.BufferGeometry | null;
  twoToneSkirtGeo: THREE.BufferGeometry | null;
  wheelWellGeo: THREE.BufferGeometry;
  lodShellGeo: THREE.BufferGeometry;
  rideY: number;
  cowlZ: number;
  frontNoseZ: number;
  beltY: number;
  roofY: number;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/**
 * Generates a smooth, multi-station lofted automotive body shell with:
 * - Planform taper toward front nose & rear bumper (no slab brick look!)
 * - Sculpted fender flares centered on real front & rear axles
 * - Semicircular wheel-arch cutouts so tires sit inside real sculpted wells
 * - Crowned hood & subtle tumblehome greenhouse glass
 * - Clean outward normals & UVs (forward = -Z at yaw=0)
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
  const roofFrontZ = -halfL * bp.roofFrontFrac;
  const roofRearZ = -halfL * bp.roofRearFrac;
  const deckEndZ = -halfL * bp.deckEndFrac;

  const zCount = highDetail ? 40 : 18;
  // Cross-section profile points around the perimeter (bottom-right -> right side -> beltline -> hood/deck center -> left side -> bottom-left)
  const sampleWidthFactor = (z: number): number => {
    const u = (z + halfL) / (2 * halfL); // 0 = front (-halfL), 1 = rear (+halfL)
    let w = 1.0;
    if (u < 0.16) {
      w = bp.noseTaper + (1 - bp.noseTaper) * smoothstep(0.0, 0.16, u);
    } else if (u > 0.84) {
      w = bp.tailTaper + (1 - bp.tailTaper) * (1 - smoothstep(0.84, 1.0, u));
    }
    // Slight curved waist pinch between axles (classic 90s coke-bottle styling)
    const centerDist = Math.abs(u - 0.5);
    const pinch = (1 - smoothstep(0.0, 0.25, centerDist)) * (0.025 * bp.curviness);
    return w - pinch;
  };

  const sampleFlare = (z: number): number => {
    const dF = Math.abs(z - -axleZ);
    const dR = Math.abs(z - axleZ);
    const fArch = Math.exp(-Math.pow(dF / (frontR * 1.45), 2)) * bp.frontFlare;
    const rArch = Math.exp(-Math.pow(dR / (rearR * 1.45), 2)) * bp.rearFlare;
    return Math.max(fArch, rArch);
  };

  const sampleArchLift = (z: number): number => {
    const marginF = frontR * 1.12;
    const marginR = rearR * 1.12;
    let lift = 0;
    const dF = Math.abs(z - -axleZ);
    if (dF < marginF) {
      const h = Math.sqrt(Math.max(0, marginF * marginF - dF * dF));
      lift = Math.max(lift, frontR + h * 0.92);
    }
    const dR = Math.abs(z - axleZ);
    if (dR < marginR) {
      const h = Math.sqrt(Math.max(0, marginR * marginR - dR * dR));
      lift = Math.max(lift, rearR + h * 0.92);
    }
    return lift;
  };

  const sampleDeckY = (z: number): number => {
    if (z < cowlZ) {
      // Hood sloping smoothly from cowl down to nose tip
      const t = clamp01((z - -halfL) / Math.max(0.1, cowlZ - -halfL));
      const noseY = rideY + bp.noseHeight;
      const cowlY = beltBaseY + 0.04;
      const curve = bp.curviness * 0.035 * Math.sin(t * Math.PI);
      return noseY + (cowlY - noseY) * Math.pow(t, 0.72) + curve;
    }
    if (z <= deckEndZ) {
      // Beltline sloping gently up toward rear haunches
      const t = clamp01((z - cowlZ) / Math.max(0.1, deckEndZ - cowlZ));
      return beltBaseY + 0.04 + (bp.deckHeight - bp.beltHeight - 0.04) * smoothstep(0, 1, t);
    }
    // Rear bumper drop-off
    const t = clamp01((z - deckEndZ) / Math.max(0.05, halfL - deckEndZ));
    return rideY + bp.deckHeight - t * 0.08;
  };

  const sampleBottomY = (z: number): number => {
    if (z < -halfL + 0.45) {
      const t = clamp01((z - -halfL) / 0.45);
      return bp.frontChinY + 0.035 + (rideY - (bp.frontChinY + 0.035)) * smoothstep(0, 1, t);
    }
    if (z > halfL - 0.45) {
      const t = clamp01((halfL - z) / 0.45);
      return bp.rearBottomY + (rideY - bp.rearBottomY) * smoothstep(0, 1, t);
    }
    return rideY - 0.015;
  };

  // Build lower body loft ring (12 vertices per station around Y-X cross-section)
  // Ring goes CCW looking from -Z (front toward rear): bottom-left -> left-lower -> left-flare -> left-shoulder -> hood-left -> center-top -> hood-right -> right-shoulder -> right-flare -> right-lower -> bottom-right
  const buildRing = (z: number, archActive: boolean): [number, number][] => {
    const wf = sampleWidthFactor(z);
    const fl = sampleFlare(z);
    const outerX = halfW * wf + fl;
    const rawBotY = sampleBottomY(z);
    const archY = archActive ? sampleArchLift(z) : 0;
    const sideBotY = Math.max(rawBotY, Math.min(sampleDeckY(z) - 0.09, archY));
    const topY = sampleDeckY(z);
    const shoulderY = topY - 0.04 - (1 - bp.curviness) * 0.01;
    const midSideY = sideBotY + (shoulderY - sideBotY) * 0.56;
    const topCrown = z < cowlZ ? bp.hoodCrown * (1 - clamp01((-halfL - z) * -0.5)) : 0.015;

    // Slight side body tuck near bottom sill (classic car curvature)
    const sillX = outerX - 0.045 * (0.4 + 0.6 * bp.curviness);
    const shoulderX = outerX - (0.065 + bp.curviness * 0.035);
    const innerDeckX = shoulderX * 0.56;

    // If inside an arch, lower sill stays tucked cleanly inward
    const underX = Math.max(0.45, outerX - 0.24);

    return [
      [-underX, rawBotY],
      [-sillX, sideBotY],
      [-outerX, midSideY],
      [-shoulderX, shoulderY],
      [-innerDeckX, topY + topCrown * 0.72],
      [0, topY + topCrown],
      [innerDeckX, topY + topCrown * 0.72],
      [shoulderX, shoulderY],
      [outerX, midSideY],
      [sillX, sideBotY],
      [underX, rawBotY],
    ];
  };

  const ringVerts = 11;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= zCount; i++) {
    const t = i / zCount;
    const z = -halfL + t * (2 * halfL);
    const ring = buildRing(z, true);
    for (let j = 0; j < ringVerts; j++) {
      positions.push(ring[j][0], ring[j][1], z);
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
    // Close bottom floorpan face
    const bl = i * ringVerts;
    const br = i * ringVerts + (ringVerts - 1);
    const blNext = (i + 1) * ringVerts;
    const brNext = (i + 1) * ringVerts + (ringVerts - 1);
    indices.push(br, brNext, bl, bl, brNext, blNext);
  }

  // Cap front (-halfL) & rear (+halfL) fascia faces cleanly
  const frontCenterIdx = positions.length / 3;
  positions.push(0, (sampleBottomY(-halfL) + sampleDeckY(-halfL)) * 0.5, -halfL - 0.025);
  uvs.push(0.5, 0.0);
  for (let j = 0; j < ringVerts - 1; j++) {
    indices.push(frontCenterIdx, j, j + 1);
  }
  indices.push(frontCenterIdx, ringVerts - 1, 0);

  const rearBase = zCount * ringVerts;
  const rearCenterIdx = positions.length / 3;
  positions.push(0, (sampleBottomY(halfL) + sampleDeckY(halfL)) * 0.5, halfL + 0.02);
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

  // --- Dark Wheel Well Liners (cylindrical drums tucked slightly inside arches) ---
  const wellPos: number[] = [];
  const wellIdx: number[] = [];
  const addWell = (cx: number, cz: number, r: number, side: -1 | 1) => {
    const segs = highDetail ? 14 : 8;
    const base = wellPos.length / 3;
    const w = 0.28;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI; // upper semicircle
      const z = cz + Math.cos(a) * (r * 1.11);
      const y = Math.max(rideY, r + Math.sin(a) * (r * 1.06));
      wellPos.push(cx - side * w, y, z);
      wellPos.push(cx + side * 0.02, y, z);
      if (i < segs) {
        const k = base + i * 2;
        if (side === 1) {
          wellIdx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
        } else {
          wellIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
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

  // --- Optional Two-Tone Lower Cladding (AE86 Panda, S13) ---
  let twoToneSkirtGeo: THREE.BufferGeometry | null = null;
  if (bp.twoToneHex) {
    const ttH = (bp.twoToneHeightFrac ?? 0.35) * bp.beltHeight;
    const ttShape = new THREE.BoxGeometry(dims.widthM + 0.015, ttH, dims.lengthM * 0.965);
    ttShape.translate(0, rideY + ttH * 0.5, 0);
    twoToneSkirtGeo = ttShape;
  }

  // --- Greenhouse Glass & Sculpted Roof (tumblehome sloped cabin, NOT a box!) ---
  const buildFrustumCabin = (
    zStart: number,
    zEnd: number,
    zTopStart: number,
    zTopEnd: number,
    botY: number,
    topY: number,
    botHalfW: number,
    topHalfW: number,
  ) => {
    const v = [
      // bottom 4 corners
      -botHalfW, botY, zStart,   // 0 FL
      botHalfW, botY, zStart,    // 1 FR
      botHalfW, botY, zEnd,      // 2 RR
      -botHalfW, botY, zEnd,     // 3 RL
      // top 4 corners
      -topHalfW, topY, zTopStart, // 4 TFL
      topHalfW, topY, zTopStart,  // 5 TFR
      topHalfW, topY, zTopEnd,    // 6 TRR
      -topHalfW, topY, zTopEnd,   // 7 TRL
    ];
    const uv = [
      0, 0, 1, 0, 1, 0, 0, 0,
      0, 1, 1, 1, 1, 1, 0, 1,
    ];
    const idx = [
      // windshield (front)
      0, 1, 5, 0, 5, 4,
      // rear glass
      2, 3, 7, 2, 7, 6,
      // left glass
      3, 0, 4, 3, 4, 7,
      // right glass
      1, 2, 6, 1, 6, 5,
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };

  let upperGreenhouseGeo: THREE.BufferGeometry | null = null;
  let roofGeo: THREE.BufferGeometry | null = null;

  const cabinBotY = beltBaseY + 0.015;
  const botHalfW = (halfW - 0.085);
  const topHalfW = botHalfW * bp.tumblehome;

  if (bp.hasOpenTop) {
    // Open-top roadster: raked wraparound windshield frame only!
    const wsTopZ = roofFrontZ + 0.08;
    const wsY = roofY - 0.03;
    const v = [
      -botHalfW, cabinBotY, cowlZ + 0.02,
      botHalfW, cabinBotY, cowlZ + 0.02,
      topHalfW, wsY, wsTopZ,
      -topHalfW, wsY, wsTopZ,
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    g.setIndex([0, 1, 2, 0, 2, 3, 0, 2, 1, 0, 3, 2]);
    g.computeVertexNormals();
    upperGreenhouseGeo = g;
  } else {
    const rearGlassBaseZ = Math.min(deckEndZ - 0.04, roofRearZ + (spec.bodyStyle === 'hatch' ? 0.85 : spec.bodyStyle === 'sedan' ? 0.56 : 0.66));
    upperGreenhouseGeo = buildFrustumCabin(
      cowlZ + 0.02,
      rearGlassBaseZ,
      roofFrontZ,
      roofRearZ,
      cabinBotY,
      roofY - 0.04,
      botHalfW,
      topHalfW,
    );

    // Crowned painted roof panel curving gracefully over cabin
    const rLen = Math.abs(roofRearZ - roofFrontZ) + 0.12;
    const rZCenter = (roofFrontZ + roofRearZ) * 0.5;
    const rGeo = new THREE.BoxGeometry(topHalfW * 2.02, 0.055, rLen, 6, 1, 6);
    const posAttr = rGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      const pz = posAttr.getZ(i);
      if (py > 0) {
        const nx = px / Math.max(0.1, topHalfW);
        const nz = pz / Math.max(0.1, rLen * 0.5);
        const arch = (1 - nx * nx * 0.55) * (1 - nz * nz * 0.35) * bp.roofCrown;
        posAttr.setY(i, py + arch);
      }
    }
    rGeo.computeVertexNormals();
    rGeo.translate(0, roofY - 0.028, rZCenter);
    roofGeo = rGeo;
  }

  // --- Lightweight LOD1 distant silhouette shell ---
  const lodShellGeo = new THREE.BoxGeometry(dims.widthM * 0.94, dims.heightM * 0.72, dims.lengthM * 0.94);
  lodShellGeo.translate(0, rideY + dims.heightM * 0.36, 0);

  return {
    lowerBodyGeo,
    upperGreenhouseGeo,
    roofGeo,
    twoToneSkirtGeo,
    wheelWellGeo,
    lodShellGeo,
    rideY,
    cowlZ,
    frontNoseZ,
    beltY: beltBaseY,
    roofY,
  };
}
