import * as THREE from 'three';
import type { VehicleConfig } from '../../shared/vehicles/types.ts';
import type { CarBlueprint } from './blueprints.ts';
import type { LoftedBodyResult } from './bodyLoft.ts';

export type TrackFn = <T extends { dispose: () => void }>(item: T) => T;

export interface FasciaMaterials {
  paintMaterial: THREE.Material;
  trimMat: THREE.Material;
  lowerSkirtMat: THREE.Material;
  housingDarkMat: THREE.Material;
  chromeMat: THREE.Material;
  clearLensMat: THREE.Material;
  grilleMat: THREE.Material;
  intercoolerMat: THREE.Material;
  amberMat: THREE.Material;
  turnLeftMat?: THREE.Material;
  turnRightMat?: THREE.Material;
  fogMat: THREE.Material;
  reverseMat: THREE.Material;
  brakeLightMaterial: THREE.Material;
  headlightMaterial: THREE.Material;
  plateMat: THREE.Material;
  badgeMat: THREE.Material;
  carbonMat: THREE.Material;
  wellMat: THREE.Material;
}

export interface FrontFasciaResult {
  popupLids: THREE.Object3D[];
}

/** Exact forward-bow Z offset matching bodyLoft.ts lowerBodyGeo so fascias sit flush */
export function sampleBumperZ(
  z: number,
  x: number,
  halfW: number,
  loft: LoftedBodyResult,
  bp: CarBlueprint,
): number {
  const nx = Math.min(1, Math.abs(x) / Math.max(0.1, halfW));
  const noseBow =
    z < loft.frontNoseZ + 0.25
      ? (1 - Math.max(0, Math.min(1, (z - loft.frontNoseZ) / 0.25))) *
        0.045 *
        (0.4 + 0.6 * bp.bumperRoundness)
      : 0;
  const tailBow =
    z > loft.rearTailZ - 0.25
      ? (1 - Math.max(0, Math.min(1, (loft.rearTailZ - z) / 0.25))) *
        0.04 *
        (0.4 + 0.6 * bp.bumperRoundness)
      : 0;
  return z + (1 - nx * nx) * (tailBow - noseBow);
}

/** Thin 3D curved seam ribbon following arbitrary world-local polyline points */
export function addSeamRibbon(
  parent: THREE.Group,
  pts: THREE.Vector3[],
  width: number,
  mat: THREE.Material,
  track: TrackFn,
  outwardNormal?: THREE.Vector3,
) {
  if (pts.length < 2) return;
  const curve = new THREE.CatmullRomCurve3(pts);
  const segs = Math.max(4, pts.length * 3);
  const geo = track(new THREE.TubeGeometry(curve, segs, width * 0.5, 4, false));
  const mesh = new THREE.Mesh(geo, mat);
  if (outwardNormal) {
    mesh.position.addScaledVector(outwardNormal, width * 0.35);
  }
  parent.add(mesh);
}

/** Curved horizontal wraparound strip hugging front (-1) or rear (+1) bumper curvature */
function makeCurvedStrip(
  halfSpanW: number,
  height: number,
  depth: number,
  baseZ: number,
  endSign: -1 | 1,
  halfW: number,
  loft: LoftedBodyResult,
  bp: CarBlueprint,
  segs: number,
  track: TrackFn,
  xCenter = 0,
): THREE.BufferGeometry {
  const geo = track(new THREE.BoxGeometry(halfSpanW * 2, height, depth, segs, 1, 1));
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const wx = xCenter + lx;
    const cornerT = Math.min(1, Math.abs(wx) / Math.max(0.1, halfW * 0.96));
    const wrapCurve = Math.pow(cornerT, 2.2) * (0.04 + 0.08 * bp.bumperRoundness);
    const bowedZ = sampleBumperZ(baseZ, wx, halfW, loft, bp) - baseZ;
    pos.setZ(i, pos.getZ(i) + bowedZ - endSign * wrapCurve);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Builds contoured curved outer door skin conforming to loft.sampleSideX(z, yFrac) */
export function buildContouredDoorSkin(
  side: -1 | 1,
  hingeZ: number,
  doorLen: number,
  doorBotY: number,
  doorH: number,
  doorPivotX: number,
  doorPivotY: number,
  loft: LoftedBodyResult,
  track: TrackFn,
): THREE.BufferGeometry {
  const segZ = 12;
  const segY = 8;
  const thickness = 0.022;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const getOuterPt = (iz: number, iy: number): [number, number, number] => {
    const tz = iz / segZ;
    const ty = iy / segY;
    const worldZ = hingeZ + tz * doorLen;
    const worldY = doorBotY + ty * doorH;
    const deckY = loft.sampleDeckY(worldZ);
    const botY = loft.sampleBottomY(worldZ);
    const yFrac = Math.max(0, Math.min(1, (worldY - botY) / Math.max(0.15, deckY - botY)));
    const wx = loft.sampleSideX(worldZ, yFrac) + 0.008;
    // Relative to pivot at (side * doorPivotX, doorPivotY, hingeZ)
    return [side * (wx - doorPivotX), worldY - doorPivotY, tz * doorLen];
  };

  // Outer surface
  const outerBase = 0;
  for (let iz = 0; iz <= segZ; iz++) {
    for (let iy = 0; iy <= segY; iy++) {
      const [x, y, z] = getOuterPt(iz, iy);
      positions.push(x, y, z);
      uvs.push(iz / segZ, iy / segY);
    }
  }
  // Inner backing surface for solid thickness when door swings open
  const innerBase = positions.length / 3;
  for (let iz = 0; iz <= segZ; iz++) {
    for (let iy = 0; iy <= segY; iy++) {
      const [x, y, z] = getOuterPt(iz, iy);
      positions.push(x - side * thickness, y, z);
      uvs.push(iz / segZ, iy / segY);
    }
  }

  const stride = segY + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let iy = 0; iy < segY; iy++) {
      const a = outerBase + iz * stride + iy;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      if (side === 1) indices.push(a, b, c, b, d, c);
      else indices.push(a, c, b, b, c, d);

      const ia = innerBase + iz * stride + iy;
      const ib = ia + 1;
      const ic = ia + stride;
      const id = ic + 1;
      if (side === 1) indices.push(ia, ic, ib, ib, ic, id);
      else indices.push(ia, ib, ic, ib, id, ic);
    }
  }

  // Stitch front, rear, top, bottom jamb edges so no hollow gap when open
  const stitchEdge = (idxFn: (i: number) => number, count: number, flip: boolean) => {
    for (let i = 0; i < count; i++) {
      const o0 = outerBase + idxFn(i);
      const o1 = outerBase + idxFn(i + 1);
      const i0 = innerBase + idxFn(i);
      const i1 = innerBase + idxFn(i + 1);
      if (flip) indices.push(o0, i0, o1, o1, i0, i1);
      else indices.push(o0, o1, i0, o1, i1, i0);
    }
  };
  stitchEdge((iy) => iy, segY, side === 1); // front jamb
  stitchEdge((iy) => segZ * stride + iy, segY, side === -1); // rear jamb
  stitchEdge((iz) => iz * stride + segY, segZ, side === 1); // top belt edge
  stitchEdge((iz) => iz * stride, segZ, side === -1); // bottom edge

  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/** Builds flush contoured trunk lid conforming to loft.sampleDeckY(z) & sampleOuterHalfWidth(z) */
export function buildContouredTrunkLid(
  hingeZ: number,
  trunkLen: number,
  trunkW: number,
  pivotY: number,
  loft: LoftedBodyResult,
  track: TrackFn,
): THREE.BufferGeometry {
  const segX = 10;
  const segZ = 8;
  const thick = 0.022;
  const pos: number[] = [];
  const idx: number[] = [];

  const sampleTop = (ix: number, iz: number): [number, number, number] => {
    const sx = (ix / segX) * 2 - 1;
    const tz = iz / segZ;
    const wz = hingeZ + tz * trunkLen;
    const maxW = Math.min(trunkW * 0.5, loft.sampleOuterHalfWidth(wz) - 0.16);
    const x = sx * maxW;
    const crown = (1 - sx * sx) * 0.016;
    const y = loft.sampleDeckY(wz) + crown + 0.008 - pivotY;
    return [x, y, tz * trunkLen];
  };

  for (let iz = 0; iz <= segZ; iz++) {
    for (let ix = 0; ix <= segX; ix++) {
      pos.push(...sampleTop(ix, iz));
    }
  }
  const botBase = pos.length / 3;
  for (let iz = 0; iz <= segZ; iz++) {
    for (let ix = 0; ix <= segX; ix++) {
      const [x, y, z] = sampleTop(ix, iz);
      pos.push(x, y - thick, z);
    }
  }

  const stride = segX + 1;
  for (let iz = 0; iz < segZ; iz++) {
    for (let ix = 0; ix < segX; ix++) {
      const a = iz * stride + ix;
      const b = a + 1;
      const c = a + stride;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);

      const ba = botBase + a;
      const bb = botBase + b;
      const bc = botBase + c;
      const bd = botBase + d;
      idx.push(ba, bb, bc, bb, bd, bc);
    }
  }

  const geo = track(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Builds sculpted airfoil / hoop rear wing mounted cleanly onto trunkPivot */
export function buildRearWing(
  trunkPivot: THREE.Group,
  spec: VehicleConfig,
  rHalfW: number,
  localWingZ: number,
  trunkEndOffsetY: number,
  mats: FasciaMaterials,
  track: TrackFn,
) {
  const wTotal = spec.dimensions.widthM * 0.9;
  const makeAirfoilBlade = (width: number, chord: number, thickness: number, arch = 0.028) => {
    const geo = track(new THREE.BoxGeometry(width, thickness, chord, 14, 1, 4));
    const p = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const nx = x / Math.max(0.1, width * 0.5);
      const nz = z / Math.max(0.01, chord * 0.5); // -1 leading, +1 trailing
      // Airfoil camber + tapered tips + gentle arch
      const foil = (1 - Math.abs(nz) * 0.52) * (y > 0 ? 1.15 : 0.72);
      const bowZ = nx * nx * 0.065;
      p.setY(i, y * foil + (1 - nx * nx) * arch);
      p.setZ(i, z + bowZ);
    }
    geo.computeVertexNormals();
    return geo;
  };

  if (spec.wingStyle === 'factory_s15') {
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.055, 0.16, 0.2)),
        mats.paintMaterial,
      );
      leg.position.set(side * (rHalfW - 0.23), trunkEndOffsetY + 0.08, localWingZ);
      leg.rotation.z = side * 0.14;
      leg.castShadow = true;
      trunkPivot.add(leg);
    }
    const blade = new THREE.Mesh(makeAirfoilBlade(wTotal * 0.96, 0.22, 0.036, 0.034), mats.paintMaterial);
    blade.position.set(0, trunkEndOffsetY + 0.165, localWingZ + 0.02);
    blade.rotation.x = 0.08;
    blade.castShadow = true;
    trunkPivot.add(blade);
  } else if (spec.wingStyle === 'factory_r34') {
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.05, 0.23, 0.24)),
        mats.paintMaterial,
      );
      leg.position.set(side * (rHalfW - 0.26), trunkEndOffsetY + 0.115, localWingZ);
      leg.castShadow = true;
      const end = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.032, 0.18, 0.28)),
        mats.paintMaterial,
      );
      end.position.set(side * (wTotal * 0.49), trunkEndOffsetY + 0.19, localWingZ + 0.05);
      end.rotation.x = -0.1;
      end.castShadow = true;
      trunkPivot.add(leg, end);
    }
    const blade = new THREE.Mesh(makeAirfoilBlade(wTotal * 0.98, 0.24, 0.04, 0.015), mats.paintMaterial);
    blade.position.set(0, trunkEndOffsetY + 0.225, localWingZ + 0.01);
    blade.rotation.x = 0.06;
    blade.castShadow = true;
    trunkPivot.add(blade);
  } else if (spec.wingStyle === 'factory_gtr') {
    const isR34 = spec.visualPreset === 'r34_gtr';
    const isR33 = spec.visualPreset === 'r33_gtr';
    const h = isR34 ? 0.235 : isR33 ? 0.165 : 0.125;
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.056, h, 0.23)),
        mats.paintMaterial,
      );
      leg.position.set(side * (rHalfW - 0.24), trunkEndOffsetY + h * 0.5, localWingZ);
      leg.castShadow = true;
      trunkPivot.add(leg);
      if (isR34 || isR33) {
        const end = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.03, isR34 ? 0.19 : 0.13, 0.27)),
          mats.paintMaterial,
        );
        end.position.set(side * (wTotal * 0.49), trunkEndOffsetY + h * 0.85, localWingZ + 0.04);
        end.rotation.x = -0.08;
        end.castShadow = true;
        trunkPivot.add(end);
      }
    }
    const bladeMat = isR34 ? mats.carbonMat : mats.paintMaterial;
    const blade = new THREE.Mesh(makeAirfoilBlade(wTotal * 0.98, isR34 ? 0.24 : 0.21, 0.038, 0.014), bladeMat);
    blade.position.set(0, trunkEndOffsetY + h, localWingZ + 0.015);
    blade.rotation.x = isR34 ? 0.08 : 0.05;
    blade.castShadow = true;
    trunkPivot.add(blade);
  } else if (spec.wingStyle === 'factory_nsx') {
    // Iconic Honda NSX NA1 integrated wraparound wing forming the full rear edge
    const sideSpan = wTotal * 0.49;
    const h = 0.155;
    for (const side of [-1, 1]) {
      const fin = new THREE.Mesh(track(new THREE.BoxGeometry(0.058, h, 0.26)), mats.paintMaterial);
      fin.position.set(side * (sideSpan - 0.03), trunkEndOffsetY + h * 0.48, localWingZ - 0.02);
      fin.rotation.x = -0.18;
      fin.castShadow = true;
      trunkPivot.add(fin);
    }
    const bar = new THREE.Mesh(makeAirfoilBlade(wTotal * 0.98, 0.21, 0.042, 0.012), mats.paintMaterial);
    bar.position.set(0, trunkEndOffsetY + h - 0.01, localWingZ + 0.03);
    bar.castShadow = true;
    trunkPivot.add(bar);
    // Integrated third brake light strip inside NSX wing trailing edge
    const chmsl = new THREE.Mesh(track(new THREE.BoxGeometry(0.56, 0.018, 0.016)), mats.brakeLightMaterial);
    chmsl.position.set(0, trunkEndOffsetY + h - 0.01, localWingZ + 0.138);
    trunkPivot.add(chmsl);
  } else if (spec.wingStyle === 'factory_dc2') {
    // Tall Honda Integra DC2 Type R Championship hoop wing
    const h = 0.24;
    for (const side of [-1, 1]) {
      const stand = new THREE.Mesh(track(new THREE.BoxGeometry(0.052, h, 0.22)), mats.paintMaterial);
      stand.position.set(side * (rHalfW - 0.22), trunkEndOffsetY + h * 0.5, localWingZ);
      stand.rotation.z = side * 0.12;
      stand.castShadow = true;
      trunkPivot.add(stand);
    }
    const blade = new THREE.Mesh(makeAirfoilBlade(wTotal * 0.95, 0.2, 0.036, 0.026), mats.paintMaterial);
    blade.position.set(0, trunkEndOffsetY + h, localWingZ + 0.02);
    blade.rotation.x = 0.06;
    blade.castShadow = true;
    trunkPivot.add(blade);
  } else if (spec.wingStyle === 'gt') {
    // Iconic Supra A80 / RX-7 FD3S smooth curved hoop spoiler!
    if (spec.visualPreset === 'a80' || spec.visualPreset === 'fd') {
      const span = wTotal * 0.47;
      const h = spec.visualPreset === 'a80' ? 0.25 : 0.19;
      const hoopCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(-span, trunkEndOffsetY + 0.01, localWingZ + 0.08),
        new THREE.Vector3(-span * 0.96, trunkEndOffsetY + h * 0.78, localWingZ + 0.05),
        new THREE.Vector3(-span * 0.65, trunkEndOffsetY + h, localWingZ + 0.02),
        new THREE.Vector3(0, trunkEndOffsetY + h + 0.02, localWingZ - 0.02),
        new THREE.Vector3(span * 0.65, trunkEndOffsetY + h, localWingZ + 0.02),
        new THREE.Vector3(span * 0.96, trunkEndOffsetY + h * 0.78, localWingZ + 0.05),
        new THREE.Vector3(span, trunkEndOffsetY + 0.01, localWingZ + 0.08),
      ]);
      const hoopGeo = track(new THREE.TubeGeometry(hoopCurve, 28, 0.058, 10, false));
      const hp = hoopGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < hp.count; i++) {
        // Flatten vertically into sleek aero foil cross-section
        const cy = hp.getY(i);
        const cz = hp.getZ(i);
        if (cy > trunkEndOffsetY + h * 0.68) {
          hp.setY(i, trunkEndOffsetY + h + (cy - (trunkEndOffsetY + h)) * 0.48);
          hp.setZ(i, localWingZ + (cz - localWingZ) * 1.9);
        }
      }
      hoopGeo.computeVertexNormals();
      const hoop = new THREE.Mesh(hoopGeo, mats.paintMaterial);
      hoop.castShadow = true;
      trunkPivot.add(hoop);
    } else {
      for (const side of [-1, 1]) {
        const stand = new THREE.Mesh(
          track(new THREE.BoxGeometry(0.05, 0.24, 0.21)),
          mats.paintMaterial,
        );
        stand.position.set(side * (rHalfW - 0.24), trunkEndOffsetY + 0.12, localWingZ);
        stand.castShadow = true;
        trunkPivot.add(stand);
      }
      const blade = new THREE.Mesh(makeAirfoilBlade(wTotal, 0.25, 0.036, 0.02), mats.paintMaterial);
      blade.position.set(0, trunkEndOffsetY + 0.245, localWingZ + 0.01);
      blade.rotation.x = 0.07;
      blade.castShadow = true;
      trunkPivot.add(blade);
    }
  } else if (spec.wingStyle === 'lip') {
    const lip = new THREE.Mesh(makeAirfoilBlade(spec.dimensions.widthM * 0.78, 0.11, 0.036, 0.022), mats.paintMaterial);
    lip.position.set(0, trunkEndOffsetY + 0.022, localWingZ + 0.04);
    trunkPivot.add(lip);
  } else if (spec.wingStyle === 'ducktail') {
    const duck = new THREE.Mesh(makeAirfoilBlade(spec.dimensions.widthM * 0.82, 0.16, 0.055, 0.02), mats.trimMat);
    duck.position.set(0, trunkEndOffsetY + 0.042, localWingZ + 0.04);
    duck.rotation.x = -0.35;
    trunkPivot.add(duck);
  }
}

/** Builds deeply contoured, recognizable OEM Front Fascia for every single catalog model */
export function buildFrontFascia(
  bodyGroup: THREE.Group,
  spec: VehicleConfig,
  bp: CarBlueprint,
  loft: LoftedBodyResult,
  mats: FasciaMaterials,
  track: TrackFn,
): FrontFasciaResult {
  const popupLids: THREE.Object3D[] = [];
  const halfW = spec.dimensions.widthM * 0.5;
  const fHalfW = halfW * bp.noseTaper;
  const frontZ = loft.frontNoseZ - 0.014;
  const noseY = loft.rideY + bp.noseHeight;
  const hlY = noseY - 0.062;
  const centerFrontZ = sampleBumperZ(frontZ, 0, halfW, loft, bp);
  const turnMatFor = (side: -1 | 1) =>
    side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat);

  const cornerZ = (x: number, inset = 0) =>
    sampleBumperZ(frontZ, x, halfW, loft, bp) +
    Math.pow(Math.min(1, Math.abs(x) / Math.max(0.1, fHalfW)), 2.2) *
      (0.038 + 0.068 * bp.bumperRoundness) +
    inset;

  const addMultiChamberLamp = (
    side: -1 | 1,
    cx: number,
    y: number,
    w: number,
    h: number,
    rotY: number,
    amberOuter = false,
    projectorStyle: 'dual' | 'single' | 'crystal' | 'quad_round' = 'crystal',
  ) => {
    const grp = new THREE.Group();
    const housing = new THREE.Mesh(
      track(new THREE.BoxGeometry(w + 0.024, h + 0.018, 0.08)),
      mats.housingDarkMat,
    );
    const refl = new THREE.Mesh(
      track(new THREE.BoxGeometry(w - 0.016, h - 0.016, 0.012)),
      mats.chromeMat,
    );
    refl.position.z = -0.014;
    grp.add(housing, refl);

    if (projectorStyle === 'quad_round') {
      for (const ox of [-w * 0.25, w * 0.12]) {
        const bowl = new THREE.Mesh(track(new THREE.CylinderGeometry(h * 0.36, h * 0.28, 0.055, 14)), mats.chromeMat);
        bowl.rotation.x = Math.PI / 2;
        bowl.position.set(side * ox, 0, -0.016);
        const bulb = new THREE.Mesh(track(new THREE.SphereGeometry(h * 0.21, 10, 8)), mats.headlightMaterial);
        bulb.position.set(side * ox, 0, -0.032);
        const bezel = new THREE.Mesh(track(new THREE.TorusGeometry(h * 0.36, 0.008, 6, 14)), mats.housingDarkMat);
        bezel.position.set(side * ox, 0, -0.034);
        grp.add(bowl, bulb, bezel);
      }
    } else if (projectorStyle === 'dual' || projectorStyle === 'crystal') {
      const mainR = h * (projectorStyle === 'crystal' ? 0.36 : 0.33);
      const proj = new THREE.Mesh(
        track(new THREE.CylinderGeometry(mainR, mainR * 0.86, 0.04, 14)),
        mats.headlightMaterial,
      );
      proj.rotation.x = Math.PI / 2;
      proj.position.set(side * w * 0.08, 0, -0.02);
      const ring = new THREE.Mesh(track(new THREE.TorusGeometry(mainR + 0.006, 0.007, 6, 14)), mats.chromeMat);
      ring.position.set(side * w * 0.08, 0, -0.034);

      const hiBeam = new THREE.Mesh(
        track(new THREE.CylinderGeometry(h * 0.27, h * 0.24, 0.034, 12)),
        mats.headlightMaterial,
      );
      hiBeam.rotation.x = Math.PI / 2;
      hiBeam.position.set(-side * w * 0.26, 0, -0.018);

      const divider = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.012, h - 0.01, 0.032)),
        mats.housingDarkMat,
      );
      divider.position.set(-side * w * 0.09, 0, -0.022);
      grp.add(proj, ring, hiBeam, divider);
    } else {
      const bulb = new THREE.Mesh(track(new THREE.BoxGeometry(w * 0.62, h * 0.56, 0.024)), mats.headlightMaterial);
      bulb.position.set(-side * w * 0.06, 0, -0.02);
      grp.add(bulb);
    }

    if (amberOuter) {
      const amber = new THREE.Mesh(
        track(new THREE.BoxGeometry(w * 0.26, h - 0.008, 0.06)),
        turnMatFor(side),
      );
      amber.position.set(side * (w * 0.42), 0, -0.006);
      grp.add(amber);
    }

    // Clear smooth wrap-front lens glass
    const lens = new THREE.Mesh(
      track(new THREE.BoxGeometry(w + 0.012, h + 0.008, 0.014)),
      mats.clearLensMat,
    );
    lens.position.z = -0.042;
    grp.add(lens);

    grp.position.set(cx, y, cornerZ(cx, 0.022));
    grp.rotation.y = rotY;
    bodyGroup.add(grp);
  };

  const addFrontPlate = (py: number, sideX = 0) => {
    const pz = cornerZ(sideX, 0.004);
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(0.35, 0.16, 0.022)), mats.housingDarkMat);
    const face = new THREE.Mesh(track(new THREE.PlaneGeometry(0.32, 0.14)), mats.plateMat);
    face.rotation.y = Math.PI;
    face.position.z = -0.013;
    const grp = new THREE.Group();
    grp.add(frame, face);
    grp.position.set(sideX, py, pz);
    bodyGroup.add(grp);
  };

  const addFrontFogPocket = (side: -1 | 1, fx: number, fy: number, r = 0.036, amber = false) => {
    const fz = cornerZ(fx, 0.014);
    const pocket = new THREE.Mesh(track(new THREE.BoxGeometry(r * 3.1, r * 2.5, 0.048)), mats.housingDarkMat);
    pocket.position.set(fx, fy, fz);
    pocket.rotation.y = -side * (0.12 + 0.14 * bp.bumperRoundness);
    const lamp = new THREE.Mesh(
      track(new THREE.CylinderGeometry(r, r * 0.9, 0.036, 14)),
      amber ? mats.amberMat : mats.fogMat,
    );
    lamp.rotation.x = Math.PI / 2;
    lamp.position.set(fx, fy, fz - 0.018);
    lamp.rotation.z = 0;
    const ring = new THREE.Mesh(track(new THREE.TorusGeometry(r + 0.005, 0.006, 6, 14)), mats.chromeMat);
    ring.position.set(fx, fy, fz - 0.032);
    ring.rotation.y = -side * (0.12 + 0.14 * bp.bumperRoundness);
    bodyGroup.add(pocket, lamp, ring);
  };

  // --- PRIORITY #1: Toyota Chaser JZX100 Tourer V (Kouki) ---
  if (bp.headlight === 'wide_jzx100') {
    const hlW = 0.39;
    const hlH = 0.112;
    for (const side of [-1, 1] as const) {
      // Swept Kouki multi-chamber crystal headlights
      addMultiChamberLamp(side, side * (fHalfW - 0.3), hlY + 0.028, hlW, hlH, -side * 0.12, true, 'crystal');
      // Wrapped orange fender corner indicator (independent L/R turn signal!)
      const wrapCorner = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.055, hlH * 0.92, 0.15)),
        turnMatFor(side),
      );
      wrapCorner.position.set(side * (fHalfW - 0.048), hlY + 0.028, cornerZ(side * fHalfW, 0.088));
      bodyGroup.add(wrapCorner);
    }

    // Iconic wide chrome-framed slatted Kouki grille + Toyota oval emblem
    const grW = 0.64;
    const grH = 0.105;
    const grBack = new THREE.Mesh(
      makeCurvedStrip(grW * 0.5, grH, 0.055, frontZ + 0.018, -1, halfW, loft, bp, 8, track),
      mats.grilleMat,
    );
    grBack.position.set(0, hlY + 0.028, frontZ + 0.018);
    bodyGroup.add(grBack);

    const frameTop = new THREE.Mesh(makeCurvedStrip(grW * 0.51, 0.016, 0.068, frontZ + 0.012, -1, halfW, loft, bp, 8, track), mats.chromeMat);
    frameTop.position.set(0, hlY + 0.028 + grH * 0.48, frontZ + 0.012);
    const frameBot = frameTop.clone();
    frameBot.position.y = hlY + 0.028 - grH * 0.48;
    const slat1 = new THREE.Mesh(makeCurvedStrip(grW * 0.48, 0.014, 0.064, frontZ + 0.012, -1, halfW, loft, bp, 8, track), mats.chromeMat);
    slat1.position.set(0, hlY + 0.044, frontZ + 0.012);
    const slat2 = slat1.clone();
    slat2.position.y = hlY + 0.01;
    bodyGroup.add(frameTop, frameBot, slat1, slat2);
    for (const side of [-1, 1]) {
      const fSide = new THREE.Mesh(track(new THREE.BoxGeometry(0.018, grH, 0.062)), mats.chromeMat);
      fSide.position.set(side * (grW * 0.5), hlY + 0.028, cornerZ(side * grW * 0.5, 0.016));
      bodyGroup.add(fSide);
    }
    const oval = new THREE.Mesh(track(new THREE.TorusGeometry(0.032, 0.007, 8, 16)), mats.badgeMat);
    oval.scale.set(1.4, 0.92, 1);
    oval.position.set(0, hlY + 0.028, centerFrontZ - 0.022);
    bodyGroup.add(oval);

    // Sculpted 3-intake Tourer V lower bumper + wide FMIC + horizontal beam + lip + round fogs
    const mouthW = fHalfW * 1.18;
    const mouthH = Math.max(0.14, (hlY - bp.frontChinY) * 0.62);
    const mouthY = bp.frontChinY + mouthH * 0.72;
    const mouth = new THREE.Mesh(
      makeCurvedStrip(mouthW * 0.5, mouthH, 0.055, frontZ + 0.02, -1, halfW, loft, bp, 10, track),
      mats.grilleMat,
    );
    mouth.position.set(0, mouthY, frontZ + 0.02);
    const ic = new THREE.Mesh(
      makeCurvedStrip(mouthW * 0.4, mouthH * 0.84, 0.045, frontZ + 0.032, -1, halfW, loft, bp, 8, track),
      mats.intercoolerMat,
    );
    ic.position.set(0, mouthY, frontZ + 0.032);
    const beam = new THREE.Mesh(
      makeCurvedStrip(mouthW * 0.52, 0.026, 0.062, frontZ + 0.008, -1, halfW, loft, bp, 10, track),
      mats.paintMaterial,
    );
    beam.position.set(0, mouthY + 0.018, frontZ + 0.008);
    // Tourer V front lip spoiler
    const lip = new THREE.Mesh(
      makeCurvedStrip(fHalfW * 0.98, 0.048, 0.14, frontZ + 0.045, -1, halfW, loft, bp, 12, track),
      mats.paintMaterial,
    );
    lip.position.set(0, bp.frontChinY + 0.018, frontZ + 0.045);
    bodyGroup.add(mouth, ic, beam, lip);

    for (const side of [-1, 1] as const) {
      addFrontFogPocket(side, side * (fHalfW - 0.19), mouthY + 0.005, 0.038);
    }
    addFrontPlate(mouthY + 0.05, 0);
    return { popupLids };
  }

  // --- Model-specific contoured front fascias for all other 13 models ---
  if (bp.headlight === 'popup') {
    const podY = loft.sampleDeckY(loft.frontNoseZ + 0.25) + 0.012;
    for (const side of [-1, 1] as const) {
      const podX = side * (fHalfW - 0.27);
      const podZ = loft.frontNoseZ + 0.25;
      const seam = new THREE.Mesh(track(new THREE.BoxGeometry(0.32, 0.01, 0.25)), mats.trimMat);
      seam.position.set(podX, podY - 0.002, podZ);
      seam.rotation.x = -0.14;
      bodyGroup.add(seam);

      // Articulated pop-up headlight pod hinged at rear edge!
      const podPivot = new THREE.Group();
      podPivot.position.set(podX, podY + 0.008, podZ + 0.115);
      podPivot.rotation.x = 0; // animated 0 (closed) -> 0.72 rad (popped up)
      const lid = new THREE.Mesh(track(new THREE.BoxGeometry(0.305, 0.018, 0.235)), mats.paintMaterial);
      lid.position.set(0, 0.004, -0.115);
      lid.rotation.x = -0.14;
      const bucket = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.11, 0.18)), mats.housingDarkMat);
      bucket.position.set(0, -0.055, -0.11);
      const lens = new THREE.Mesh(
        track(
          spec.visualPreset === 'na'
            ? new THREE.CylinderGeometry(0.068, 0.068, 0.025, 16)
            : new THREE.BoxGeometry(0.22, 0.088, 0.024),
        ),
        mats.headlightMaterial,
      );
      if (spec.visualPreset === 'na') lens.rotation.x = Math.PI / 2;
      lens.position.set(0, -0.055, -0.2);
      podPivot.add(lid, bucket, lens);
      bodyGroup.add(podPivot);
      popupLids.push(podPivot);

      // Bumper-mounted combo turn/position lights (independent L/R turn signal!)
      const turnX = side * (fHalfW - 0.24);
      const turn = new THREE.Mesh(
        track(new THREE.BoxGeometry(spec.visualPreset === 'fd' ? 0.22 : 0.25, spec.visualPreset === 'na' ? 0.052 : 0.056, 0.045)),
        bp.amberCorners ? turnMatFor(side) : mats.clearLensMat,
      );
      turn.position.set(turnX, hlY - 0.055, cornerZ(turnX, 0.016));
      turn.rotation.y = -side * (0.14 + 0.16 * bp.bumperRoundness);
      const turnBulb = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.11, 0.036, 0.025)),
        bp.amberCorners ? turnMatFor(side) : mats.fogMat,
      );
      turnBulb.position.set(turnX - side * 0.04, hlY - 0.055, cornerZ(turnX, 0.025));
      turnBulb.rotation.y = turn.rotation.y;
      bodyGroup.add(turn, turnBulb);
    }
    if (spec.visualPreset === 'ae86') {
      // Classic Trueno Panda black front bumper top trim & dual fogs
      const band = new THREE.Mesh(
        makeCurvedStrip(fHalfW * 0.99, 0.095, 0.075, frontZ + 0.02, -1, halfW, loft, bp, 10, track),
        mats.lowerSkirtMat,
      );
      band.position.set(0, hlY - 0.03, frontZ + 0.02);
      bodyGroup.add(band);
      for (const side of [-1, 1] as const) {
        addFrontFogPocket(side, side * 0.34, bp.frontChinY + 0.12, 0.03, true);
      }
    } else if (spec.visualPreset === 'nsx_na1') {
      // Signature NSX NA1 side quarter intake scoops feeding the mid-mounted C30A V6!
      for (const side of [-1, 1] as const) {
        const scoop = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.23, 0.42)), mats.housingDarkMat);
        scoop.position.set(side * (halfW + 0.008), loft.rideY + 0.34, 0.46);
        const vane = new THREE.Mesh(track(new THREE.BoxGeometry(0.075, 0.026, 0.34)), mats.paintMaterial);
        vane.position.set(side * (halfW + 0.012), loft.rideY + 0.34, 0.44);
        bodyGroup.add(scoop, vane);
      }
    }
  } else if (bp.headlight === 'quad_supra') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.3), hlY + 0.024, 0.41, 0.102, -side * 0.24, false, 'quad_round');
      addFrontFogPocket(side, side * (fHalfW - 0.22), bp.frontChinY + 0.12, 0.032, false);
    }
  } else if (bp.headlight === 'swept_s15') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.29), hlY + 0.024, 0.42, 0.088, -side * 0.24, false, 'crystal');
      addFrontFogPocket(side, side * (fHalfW - 0.19), bp.frontChinY + 0.115, 0.034);
    }
  } else if (bp.headlight === 'angry_s14') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.29), hlY + 0.022, 0.4, 0.074, -side * 0.18, false, 'dual');
      addFrontFogPocket(side, side * (fHalfW - 0.2), bp.frontChinY + 0.115, 0.03);
    }
  } else if (bp.headlight === 'box_s13') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.28), hlY + 0.015, 0.36, 0.094, -side * 0.06, true, 'dual');
      addFrontFogPocket(side, side * (fHalfW - 0.22), bp.frontChinY + 0.12, 0.028, true);
    }
  } else if (bp.headlight === 'r32_thin' || bp.headlight === 'r33_slim') {
    const h = bp.headlight === 'r32_thin' ? 0.078 : 0.086;
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.29), hlY + 0.026, 0.39, h, -side * 0.08, bp.amberCorners, 'dual');
    }
    if (bp.headlight === 'r32_thin') {
      // Iconic R32 N1 bumper nose slots
      for (const sx of [-0.14, 0.14]) {
        const slot = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.036, 0.04)), mats.housingDarkMat);
        slot.position.set(sx, hlY - 0.045, centerFrontZ + 0.012);
        bodyGroup.add(slot);
      }
    } else {
      for (const side of [-1, 1] as const) addFrontFogPocket(side, side * (fHalfW - 0.2), bp.frontChinY + 0.12, 0.03);
    }
  } else if (bp.headlight === 'twin_r34') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.28), hlY + 0.03, 0.39, 0.108, -side * 0.08, false, 'dual');
      addFrontFogPocket(side, side * (fHalfW - 0.19), bp.frontChinY + 0.125, 0.032);
      // R34 side bumper brake duct slash
      const duct = new THREE.Mesh(track(new THREE.BoxGeometry(0.13, 0.085, 0.048)), mats.grilleMat);
      duct.position.set(side * (fHalfW - 0.18), bp.frontChinY + 0.125, cornerZ(side * (fHalfW - 0.18), 0.014));
      duct.rotation.y = -side * 0.18;
      bodyGroup.add(duct);
    }
  } else if (bp.headlight === 'smooth_jzx90') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.33), hlY + 0.025, 0.38, 0.094, -side * 0.12, true, 'crystal');
      addFrontFogPocket(side, side * (fHalfW - 0.2), bp.frontChinY + 0.12, 0.034);
    }
  } else if (bp.headlight === 'round_s2000') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.28), hlY + 0.024, 0.38, 0.088, -side * 0.26, true, 'crystal');
    }
  } else if (bp.headlight === 'gtr_r32' || bp.headlight === 'gtr_r33' || bp.headlight === 'gtr_r34') {
    const isR34 = bp.headlight === 'gtr_r34';
    const isR32 = bp.headlight === 'gtr_r32';
    const h = isR34 ? 0.112 : isR32 ? 0.082 : 0.09;
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.28), hlY + 0.028, 0.4, h, -side * 0.08, bp.amberCorners, 'dual');
      // Aggressive GT-R front bumper corner ducts feeding oil/intercooler
      const duct = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.095, 0.052)), mats.grilleMat);
      duct.position.set(side * (fHalfW - 0.19), bp.frontChinY + 0.12, cornerZ(side * (fHalfW - 0.19), 0.012));
      duct.rotation.y = -side * 0.18;
      bodyGroup.add(duct);
    }
    if (isR32) {
      for (const sx of [-0.15, 0.15]) {
        const n1 = new THREE.Mesh(track(new THREE.BoxGeometry(0.12, 0.038, 0.044)), mats.housingDarkMat);
        n1.position.set(sx, hlY - 0.046, centerFrontZ + 0.012);
        bodyGroup.add(n1);
      }
    }
    // Signature red GT-R grille badge accent
    const gtrTag = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, 0.028, 0.018)), mats.brakeLightMaterial);
    gtrTag.position.set(0.19, hlY + 0.02, centerFrontZ - 0.014);
    bodyGroup.add(gtrTag);
  } else if (bp.headlight === 'rect_mark2_90' || bp.headlight === 'rect_mark2_100') {
    const is100 = bp.headlight === 'rect_mark2_100';
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.31), hlY + 0.028, is100 ? 0.38 : 0.37, is100 ? 0.118 : 0.098, -side * 0.09, true, is100 ? 'crystal' : 'dual');
      addFrontFogPocket(side, side * (fHalfW - 0.19), bp.frontChinY + 0.12, 0.036);
    }
    // Tall formal vertical-slat Mark II chrome grille (clearly distinct from horizontal Chaser!)
    const grW = 0.56;
    const grH = is100 ? 0.135 : 0.115;
    const grBack = new THREE.Mesh(
      makeCurvedStrip(grW * 0.5, grH, 0.056, frontZ + 0.016, -1, halfW, loft, bp, 8, track),
      mats.grilleMat,
    );
    grBack.position.set(0, hlY + 0.026, frontZ + 0.016);
    bodyGroup.add(grBack);
    for (let s = -4; s <= 4; s++) {
      const slat = new THREE.Mesh(track(new THREE.BoxGeometry(0.012, grH - 0.016, 0.064)), mats.chromeMat);
      slat.position.set(s * (grW * 0.095), hlY + 0.026, cornerZ(s * (grW * 0.095), 0.018));
      bodyGroup.add(slat);
    }
  } else if (bp.headlight === 'almond_nb') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.28), hlY + 0.02, 0.32, 0.092, -side * 0.26, true, 'crystal');
      addFrontFogPocket(side, side * (fHalfW - 0.2), bp.frontChinY + 0.11, 0.032);
    }
  } else if (bp.headlight === 'wide_eg6') {
    for (const side of [-1, 1] as const) {
      addMultiChamberLamp(side, side * (fHalfW - 0.26), hlY + 0.022, 0.34, 0.092, -side * 0.12, true, 'dual');
      const wrapTurn = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.088, 0.14)), turnMatFor(side));
      wrapTurn.position.set(side * (fHalfW - 0.048), hlY + 0.022, cornerZ(side * fHalfW, 0.075));
      bodyGroup.add(wrapTurn);
    }
  } else if (bp.headlight === 'sleek_dc2') {
    for (const side of [-1, 1] as const) {
      // Iconic JDM 98-Spec long narrow rectangular Integra DC2 headlamps!
      addMultiChamberLamp(side, side * (fHalfW - 0.29), hlY + 0.024, 0.44, 0.072, -side * 0.1, false, 'dual');
      const cornerTurn = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.036, 0.044)), turnMatFor(side));
      cornerTurn.position.set(side * (fHalfW - 0.18), bp.frontChinY + 0.125, cornerZ(side * (fHalfW - 0.18), 0.014));
      bodyGroup.add(cornerTurn);
    }
  }

  // Upper grille + OEM chrome bar (where applicable) + emblem
  if (
    spec.visualPreset !== 'na' &&
    spec.visualPreset !== 'nb' &&
    spec.visualPreset !== 'fd' &&
    spec.visualPreset !== 'a80' &&
    spec.visualPreset !== 'nsx_na1' &&
    spec.visualPreset !== 'mark2_jzx90' &&
    spec.visualPreset !== 'mark2_jzx100'
  ) {
    const grW = Math.min(0.64, fHalfW * 0.82);
    const upperGrille = new THREE.Mesh(
      makeCurvedStrip(grW * 0.5, 0.075, 0.052, frontZ + 0.018, -1, halfW, loft, bp, 8, track),
      mats.grilleMat,
    );
    upperGrille.position.set(0, hlY + 0.02, frontZ + 0.018);
    bodyGroup.add(upperGrille);

    if (bp.hasChromeGrilleBar) {
      const bar = new THREE.Mesh(
        makeCurvedStrip(grW * 0.48, 0.018, 0.06, frontZ + 0.012, -1, halfW, loft, bp, 8, track),
        mats.chromeMat,
      );
      bar.position.set(0, hlY + 0.02, frontZ + 0.012);
      bodyGroup.add(bar);
    }
  }

  const frontBadge = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.028, 0.012, 14)), mats.badgeMat);
  frontBadge.rotation.x = Math.PI / 2;
  frontBadge.position.set(0, noseY - 0.008, centerFrontZ + 0.058);
  bodyGroup.add(frontBadge);

  // Lower sculpted intake mouth + intercooler core + front license plate
  const mouthW = spec.visualPreset === 'na' || spec.visualPreset === 'nb' ? fHalfW * 0.92 : fHalfW * 1.18;
  const mouthH = Math.max(0.115, (hlY - bp.frontChinY) * (spec.visualPreset === 's2000' ? 0.65 : 0.58));
  const mouthY = bp.frontChinY + mouthH * 0.72;
  const mouth = new THREE.Mesh(
    makeCurvedStrip(mouthW * 0.5, mouthH, 0.05, frontZ + 0.02, -1, halfW, loft, bp, 10, track),
    mats.grilleMat,
  );
  mouth.position.set(0, mouthY, frontZ + 0.02);
  bodyGroup.add(mouth);

  if (bp.hasIntercooler) {
    const ic = new THREE.Mesh(
      makeCurvedStrip(mouthW * 0.39, mouthH * 0.84, 0.042, frontZ + 0.032, -1, halfW, loft, bp, 8, track),
      mats.intercoolerMat,
    );
    ic.position.set(0, mouthY, frontZ + 0.032);
    bodyGroup.add(ic);
  }
  addFrontPlate(mouthY + 0.02, 0);
  return { popupLids };
}

/** Builds contoured, wraparound OEM Rear Fascia for every single catalog model */
export function buildRearFascia(
  bodyGroup: THREE.Group,
  spec: VehicleConfig,
  bp: CarBlueprint,
  loft: LoftedBodyResult,
  mats: FasciaMaterials,
  track: TrackFn,
) {
  const halfW = spec.dimensions.widthM * 0.5;
  const rHalfW = halfW * bp.tailTaper;
  const rearZ = loft.rearTailZ + 0.012;
  const tlY = loft.rideY + bp.deckHeight - 0.145;

  const cornerZ = (x: number, inset = 0) =>
    sampleBumperZ(rearZ, x, halfW, loft, bp) -
    Math.pow(Math.min(1, Math.abs(x) / Math.max(0.1, rHalfW)), 2.2) *
      (0.035 + 0.065 * bp.bumperRoundness) +
    inset;

  const addRearPlatePocket = (py: number) => {
    const pz = cornerZ(0, -0.008);
    const pocket = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.195, 0.032)), mats.housingDarkMat);
    const pFrame = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.168, 0.02)), mats.trimMat);
    pFrame.position.z = 0.012;
    const pFace = new THREE.Mesh(track(new THREE.PlaneGeometry(0.33, 0.148)), mats.plateMat);
    pFace.position.z = 0.024;
    const grp = new THREE.Group();
    grp.add(pocket, pFrame, pFace);
    grp.position.set(0, py, pz);
    bodyGroup.add(grp);
  };

  // --- PRIORITY #1: Toyota Chaser JZX100 Tourer V full-width Kouki bar! ---
  if (bp.taillight === 'bar_jzx100') {
    const barW = rHalfW * 1.88;
    const barH = 0.132;
    const surround = new THREE.Mesh(
      makeCurvedStrip(barW * 0.505, barH + 0.018, 0.056, rearZ - 0.016, 1, halfW, loft, bp, 14, track),
      mats.housingDarkMat,
    );
    surround.position.set(0, tlY, rearZ - 0.016);
    const redBar = new THREE.Mesh(
      makeCurvedStrip(barW * 0.495, barH, 0.048, rearZ - 0.004, 1, halfW, loft, bp, 14, track),
      mats.brakeLightMaterial,
    );
    redBar.position.set(0, tlY, rearZ - 0.004);
    const revStrip = new THREE.Mesh(
      makeCurvedStrip(barW * 0.25, 0.042, 0.054, rearZ + 0.002, 1, halfW, loft, bp, 8, track),
      mats.reverseMat,
    );
    revStrip.position.set(0, tlY + 0.032, rearZ + 0.002);
    const chromeGarnish = new THREE.Mesh(
      makeCurvedStrip(barW * 0.34, 0.024, 0.058, rearZ + 0.004, 1, halfW, loft, bp, 10, track),
      mats.chromeMat,
    );
    chromeGarnish.position.set(0, tlY + 0.072, rearZ + 0.004);
    bodyGroup.add(surround, redBar, revStrip, chromeGarnish);

    // Side wraparound tail-lamp corners onto rear quarter panels!
    for (const side of [-1, 1] as const) {
      const wrap = new THREE.Mesh(track(new THREE.BoxGeometry(0.05, barH * 0.94, 0.18)), mats.brakeLightMaterial);
      wrap.position.set(side * (rHalfW - 0.032), tlY, cornerZ(side * rHalfW, -0.092));
      bodyGroup.add(wrap);
      const amberTurn = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.14, 0.042, 0.05)),
        side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat),
      );
      amberTurn.position.set(side * (rHalfW - 0.14), tlY + 0.032, cornerZ(side * (rHalfW - 0.14), 0.01));
      bodyGroup.add(amberTurn);
    }

    // Subtle "TOURER V" badge plate
    const tvBadge = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.02, 0.01)), mats.chromeMat);
    tvBadge.position.set(rHalfW - 0.32, tlY - 0.1, cornerZ(rHalfW - 0.32, 0.006));
    bodyGroup.add(tvBadge);

    addRearPlatePocket(tlY - 0.155);
    return;
  }

  // --- Mark II JZX90 / JZX100 tall boxy sedan rear garnish ---
  if (bp.taillight === 'bar_mark2_90' || bp.taillight === 'bar_mark2_100') {
    const is100 = bp.taillight === 'bar_mark2_100';
    const barW = rHalfW * 1.9;
    const barH = is100 ? 0.148 : 0.132;
    const housing = new THREE.Mesh(
      makeCurvedStrip(barW * 0.505, barH + 0.018, 0.056, rearZ - 0.016, 1, halfW, loft, bp, 12, track),
      mats.housingDarkMat,
    );
    housing.position.set(0, tlY, rearZ - 0.016);
    const redLower = new THREE.Mesh(
      makeCurvedStrip(barW * 0.495, barH * 0.62, 0.048, rearZ - 0.004, 1, halfW, loft, bp, 12, track),
      mats.brakeLightMaterial,
    );
    redLower.position.set(0, tlY - barH * 0.16, rearZ - 0.004);
    const midRev = new THREE.Mesh(
      makeCurvedStrip(barW * 0.4, barH * 0.32, 0.052, rearZ + 0.002, 1, halfW, loft, bp, 10, track),
      mats.reverseMat,
    );
    midRev.position.set(0, tlY + barH * 0.25, rearZ + 0.002);
    const trim = new THREE.Mesh(
      makeCurvedStrip(barW * 0.42, 0.022, 0.058, rearZ + 0.004, 1, halfW, loft, bp, 10, track),
      mats.chromeMat,
    );
    trim.position.set(0, tlY + barH * 0.52, rearZ + 0.004);
    bodyGroup.add(housing, redLower, midRev, trim);
    for (const side of [-1, 1] as const) {
      const turn = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.18, barH * 0.32, 0.054)),
        side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat),
      );
      turn.position.set(side * (rHalfW - 0.15), tlY + barH * 0.25, cornerZ(side * (rHalfW - 0.15), 0.01));
      bodyGroup.add(turn);
    }
    addRearPlatePocket(tlY - 0.16);
    return;
  }

  // --- Honda NSX NA1 signature full-width blackout bar ---
  if (bp.taillight === 'bar_nsx') {
    const barW = rHalfW * 1.94;
    const housing = new THREE.Mesh(
      makeCurvedStrip(barW * 0.5, 0.125, 0.06, rearZ - 0.01, 1, halfW, loft, bp, 16, track),
      mats.housingDarkMat,
    );
    housing.position.set(0, tlY + 0.02, rearZ - 0.01);
    bodyGroup.add(housing);
    for (const side of [-1, 1] as const) {
      const lens = new THREE.Mesh(
        makeCurvedStrip(0.32, 0.095, 0.048, rearZ + 0.002, 1, halfW, loft, bp, 8, track, side * (rHalfW - 0.34)),
        mats.brakeLightMaterial,
      );
      lens.position.set(side * (rHalfW - 0.34), tlY + 0.02, rearZ + 0.002);
      const turn = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.14, 0.045, 0.052)),
        side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat),
      );
      turn.position.set(side * (rHalfW - 0.16), tlY + 0.045, cornerZ(side * (rHalfW - 0.16), 0.014));
      bodyGroup.add(lens, turn);
    }
    const rev = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.04, 0.05)), mats.reverseMat);
    rev.position.set(0, tlY + 0.02, cornerZ(0, 0.01));
    bodyGroup.add(rev);
    addRearPlatePocket(tlY - 0.14);
    return;
  }

  // --- Mazda MX-5 NB8C oval ruby clusters ---
  if (bp.taillight === 'oval_nb') {
    for (const side of [-1, 1] as const) {
      const px = side * (rHalfW - 0.25);
      const body = new THREE.Mesh(track(new THREE.CylinderGeometry(0.068, 0.068, 0.34, 16)), mats.brakeLightMaterial);
      body.rotation.z = Math.PI / 2;
      body.scale.set(0.92, 1, 0.42);
      body.position.set(px, tlY, cornerZ(px, 0.004));
      const rev = new THREE.Mesh(track(new THREE.CylinderGeometry(0.028, 0.028, 0.05, 12)), mats.reverseMat);
      rev.rotation.x = Math.PI / 2;
      rev.position.set(side * (rHalfW - 0.34), tlY, cornerZ(side * (rHalfW - 0.34), 0.026));
      const turn = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.032, 0.032, 0.05, 12)),
        side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat),
      );
      turn.rotation.x = Math.PI / 2;
      turn.position.set(side * (rHalfW - 0.14), tlY, cornerZ(side * (rHalfW - 0.14), 0.026));
      bodyGroup.add(body, rev, turn);
    }
    addRearPlatePocket(tlY - 0.02);
    return;
  }

  // --- Honda Civic EG6 hatchback tail clusters ---
  if (bp.taillight === 'hatch_eg6') {
    for (const side of [-1, 1] as const) {
      const px = side * (rHalfW - 0.26);
      const lamp = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.145, 0.052)), mats.brakeLightMaterial);
      lamp.position.set(px, tlY, cornerZ(px, 0.004));
      const turn = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.18, 0.048, 0.056)),
        side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat),
      );
      turn.position.set(side * (rHalfW - 0.16), tlY + 0.048, cornerZ(px, 0.01));
      const rev = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.048, 0.056)), mats.reverseMat);
      rev.position.set(side * (rHalfW - 0.34), tlY + 0.048, cornerZ(px, 0.01));
      bodyGroup.add(lamp, turn, rev);
    }
    addRearPlatePocket(tlY - 0.06);
    return;
  }

  // --- Honda Integra DC2 dual round-in-housing rear clusters ---
  if (bp.taillight === 'dual_dc2') {
    for (const side of [-1, 1] as const) {
      const px = side * (rHalfW - 0.26);
      const housing = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.118, 0.05)), mats.housingDarkMat);
      housing.position.set(px, tlY, cornerZ(px, -0.004));
      bodyGroup.add(housing);
      for (const off of [0.16, 0.28]) {
        const ring = new THREE.Mesh(track(new THREE.CylinderGeometry(0.044, 0.044, 0.048, 14)), mats.brakeLightMaterial);
        ring.rotation.x = Math.PI / 2;
        ring.position.set(side * (rHalfW - off), tlY, cornerZ(side * (rHalfW - off), 0.012));
        bodyGroup.add(ring);
      }
      const turn = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.09, 0.048, 0.052)),
        side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat),
      );
      turn.position.set(side * (rHalfW - 0.39), tlY, cornerZ(side * (rHalfW - 0.39), 0.01));
      const rev = new THREE.Mesh(track(new THREE.BoxGeometry(0.09, 0.04, 0.052)), mats.reverseMat);
      rev.position.set(side * (rHalfW - 0.39), tlY + 0.042, cornerZ(side * (rHalfW - 0.39), 0.01));
      bodyGroup.add(turn, rev);
    }
    addRearPlatePocket(tlY - 0.15);
    return;
  }

  // --- Signature Skyline Quad Round Tail Lamps (R32 / R33 / R34) ---
  if (bp.taillight === 'quad_r34' || bp.taillight === 'quad_r32' || bp.taillight === 'r33_quad') {
    const outerR = bp.taillight === 'quad_r34' ? 0.09 : 0.074;
    const innerR = bp.taillight === 'quad_r34' ? 0.068 : 0.07;
    const outerGeo = track(new THREE.CylinderGeometry(outerR, outerR, 0.048, 18));
    outerGeo.rotateX(Math.PI / 2);
    const innerGeo = track(new THREE.CylinderGeometry(innerR, innerR, 0.048, 18));
    innerGeo.rotateX(Math.PI / 2);

    const panel = new THREE.Mesh(
      makeCurvedStrip(rHalfW * 0.94, 0.21, 0.042, rearZ - 0.02, 1, halfW, loft, bp, 10, track),
      mats.paintMaterial,
    );
    panel.position.set(0, tlY, rearZ - 0.02);
    bodyGroup.add(panel);

    const lamps = [
      { x: -(rHalfW - 0.21), g: outerGeo, r: outerR },
      { x: -(rHalfW - 0.41), g: innerGeo, r: innerR },
      { x: rHalfW - 0.41, g: innerGeo, r: innerR },
      { x: rHalfW - 0.21, g: outerGeo, r: outerR },
    ];
    for (const h of lamps) {
      const lz = cornerZ(h.x, -0.002);
      const bezel = new THREE.Mesh(track(new THREE.TorusGeometry(h.r + 0.01, 0.012, 6, 18)), mats.housingDarkMat);
      bezel.position.set(h.x, tlY, lz + 0.022);
      const lamp = new THREE.Mesh(h.g, mats.brakeLightMaterial);
      lamp.position.set(h.x, tlY, lz);
      const chromeRing = new THREE.Mesh(track(new THREE.TorusGeometry(h.r * 0.56, 0.008, 6, 16)), mats.chromeMat);
      chromeRing.position.set(h.x, tlY, lz + 0.026);
      bodyGroup.add(lamp, bezel, chromeRing);
    }
    for (const side of [-1, 1] as const) {
      const turn = new THREE.Mesh(
        track(new THREE.BoxGeometry(0.075, 0.032, 0.04)),
        side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat),
      );
      turn.position.set(side * (rHalfW - 0.21), tlY - 0.125, cornerZ(side * (rHalfW - 0.21), 0.01));
      const rev = new THREE.Mesh(track(new THREE.BoxGeometry(0.075, 0.032, 0.04)), mats.reverseMat);
      rev.position.set(side * (rHalfW - 0.41), tlY - 0.125, cornerZ(side * (rHalfW - 0.41), 0.01));
      bodyGroup.add(turn, rev);
    }
    addRearPlatePocket(tlY - 0.165);
    return;
  }

  // --- Chaser JZX90 rounded full-width garnish ---
  if (bp.taillight === 'bar_jzx90') {
    const barW = rHalfW * 1.84;
    const redBar = new THREE.Mesh(
      makeCurvedStrip(barW * 0.5, 0.125, 0.052, rearZ - 0.008, 1, halfW, loft, bp, 14, track),
      mats.brakeLightMaterial,
    );
    redBar.position.set(0, tlY, rearZ - 0.008);
    const midRev = new THREE.Mesh(
      makeCurvedStrip(barW * 0.22, 0.045, 0.056, rearZ, 1, halfW, loft, bp, 8, track),
      mats.reverseMat,
    );
    midRev.position.set(0, tlY + 0.032, rearZ);
    const trim = new THREE.Mesh(
      makeCurvedStrip(barW * 0.28, 0.022, 0.06, rearZ + 0.004, 1, halfW, loft, bp, 8, track),
      mats.chromeMat,
    );
    trim.position.set(0, tlY + 0.068, rearZ + 0.004);
    bodyGroup.add(redBar, midRev, trim);
    addRearPlatePocket(tlY - 0.155);
    return;
  }

  // --- Toyota Supra A80 iconic 4-pod jewel taillights ---
  if (bp.taillight === 'oval_supra') {
    const podGeo = track(new THREE.CylinderGeometry(0.038, 0.038, 0.048, 12));
    podGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1] as const) {
      const hx = side * (rHalfW - 0.34);
      const panel = new THREE.Mesh(
        makeCurvedStrip(0.24, 0.118, 0.055, rearZ - 0.01, 1, halfW, loft, bp, 6, track, hx),
        mats.housingDarkMat,
      );
      panel.position.set(hx, tlY, rearZ - 0.01);
      bodyGroup.add(panel);
      for (let p = 0; p < 4; p++) {
        const px = side * (rHalfW - 0.18 - p * 0.105);
        const lamp = new THREE.Mesh(podGeo, p === 3 ? mats.amberMat : mats.brakeLightMaterial);
        lamp.position.set(px, tlY, cornerZ(px, 0.012));
        const ring = new THREE.Mesh(track(new THREE.TorusGeometry(0.041, 0.005, 6, 12)), mats.chromeMat);
        ring.position.set(px, tlY, cornerZ(px, 0.036));
        bodyGroup.add(lamp, ring);
      }
    }
    addRearPlatePocket(tlY - 0.14);
    return;
  }

  // --- Mazda RX-7 FD3S iconic blackout curved lens + 3 ruby pods per side ---
  if (bp.taillight === 'blackout_fd') {
    const strip = new THREE.Mesh(
      makeCurvedStrip(rHalfW * 0.94, 0.132, 0.058, rearZ - 0.01, 1, halfW, loft, bp, 16, track),
      mats.housingDarkMat,
    );
    strip.position.set(0, tlY + 0.01, rearZ - 0.01);
    bodyGroup.add(strip);
    const pGeo = track(new THREE.CylinderGeometry(0.04, 0.04, 0.038, 14));
    pGeo.rotateX(Math.PI / 2);
    for (const side of [-1, 1] as const) {
      for (const off of [0.18, 0.34, 0.5]) {
        const px = side * (rHalfW - off);
        const bulb = new THREE.Mesh(pGeo, mats.brakeLightMaterial);
        bulb.position.set(px, tlY + 0.01, cornerZ(px, 0.018));
        bodyGroup.add(bulb);
      }
    }
    addRearPlatePocket(tlY - 0.155);
    return;
  }

  // --- MX-5 NA rounded horizontal pills ---
  if (bp.taillight === 'pill_na') {
    for (const side of [-1, 1] as const) {
      const px = side * (rHalfW - 0.26);
      const pill = new THREE.Mesh(
        track(new THREE.CylinderGeometry(0.052, 0.052, 0.32, 12)),
        mats.brakeLightMaterial,
      );
      pill.rotation.z = Math.PI / 2;
      pill.scale.set(0.95, 1, 0.45);
      pill.position.set(px, tlY, cornerZ(px, 0.002));
      const amber = new THREE.Mesh(track(new THREE.CylinderGeometry(0.044, 0.044, 0.09, 10)), mats.amberMat);
      amber.rotation.z = Math.PI / 2;
      amber.position.set(side * (rHalfW - 0.12), tlY, cornerZ(side * (rHalfW - 0.12), 0.004));
      bodyGroup.add(pill, amber);
    }
    addRearPlatePocket(tlY - 0.02);
    return;
  }

  // --- AE86 Panda & RX-7 FC3S brick clusters + dark center garnish ---
  if (bp.taillight === 'grid_fc' || bp.taillight === 'panda_ae86') {
    const mid = new THREE.Mesh(
      makeCurvedStrip(0.28, 0.125, 0.05, rearZ - 0.01, 1, halfW, loft, bp, 6, track),
      mats.housingDarkMat,
    );
    mid.position.set(0, tlY, rearZ - 0.01);
    bodyGroup.add(mid);
    for (const side of [-1, 1] as const) {
      const px = side * (rHalfW - 0.27);
      const bezel = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.132, 0.052)), mats.housingDarkMat);
      bezel.position.set(px, tlY, cornerZ(px, -0.006));
      const brick = new THREE.Mesh(track(new THREE.BoxGeometry(0.41, 0.105, 0.042)), mats.brakeLightMaterial);
      brick.position.set(px, tlY, cornerZ(px, 0.012));
      const topTurn = new THREE.Mesh(track(new THREE.BoxGeometry(0.22, 0.038, 0.046)), mats.amberMat);
      topTurn.position.set(side * (rHalfW - 0.19), tlY + 0.032, cornerZ(px, 0.016));
      bodyGroup.add(bezel, brick, topTurn);
    }
    addRearPlatePocket(tlY - 0.145);
    return;
  }

  // --- Silvia S13 / S14 / S15 & Honda S2000 AP1 ---
  const w = bp.taillight === 'wide_s14' ? 0.5 : 0.43;
  const h = bp.taillight === 'twin_s2000' ? 0.098 : 0.118;
  for (const side of [-1, 1] as const) {
    const px = side * (rHalfW - w * 0.56);
    const housing = new THREE.Mesh(
      makeCurvedStrip(w * 0.52, h + 0.02, 0.056, rearZ - 0.012, 1, halfW, loft, bp, 6, track, px),
      mats.housingDarkMat,
    );
    housing.position.set(px, tlY, rearZ - 0.012);
    const lamp = new THREE.Mesh(
      makeCurvedStrip(w * 0.49, h, 0.044, rearZ + 0.002, 1, halfW, loft, bp, 6, track, px),
      mats.brakeLightMaterial,
    );
    lamp.position.set(px, tlY, rearZ + 0.002);
    const refl = new THREE.Mesh(track(new THREE.BoxGeometry(w * 0.68, 0.012, 0.044)), mats.chromeMat);
    refl.position.set(px, tlY - 0.022, cornerZ(px, 0.014));
    bodyGroup.add(housing, lamp, refl);

    if (bp.taillight === 'twin_s15') {
      const rev = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.052, 0.048)), mats.reverseMat);
      rev.position.set(side * (rHalfW - 0.45), tlY + 0.02, cornerZ(side * (rHalfW - 0.45), 0.014));
      bodyGroup.add(rev);
    } else if (bp.taillight === 'twin_s2000') {
      const jewel = new THREE.Mesh(track(new THREE.TorusGeometry(0.036, 0.006, 6, 12)), mats.chromeMat);
      jewel.position.set(side * (rHalfW - 0.16), tlY, cornerZ(side * (rHalfW - 0.16), 0.028));
      bodyGroup.add(jewel);
    }
    const rearTurn = new THREE.Mesh(
      track(new THREE.BoxGeometry(0.11, 0.034, 0.048)),
      side < 0 ? (mats.turnLeftMat ?? mats.amberMat) : (mats.turnRightMat ?? mats.amberMat),
    );
    rearTurn.position.set(side * (rHalfW - 0.14), tlY + h * 0.34, cornerZ(side * (rHalfW - 0.14), 0.014));
    bodyGroup.add(rearTurn);
  }
  addRearPlatePocket(tlY - 0.135);
}
