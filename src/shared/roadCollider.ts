import type { TrackSample, Vec3 } from './types.ts';

export interface RoadColliderTri {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  cx: number;
  cy: number;
  cz: number;
  nx: number;
  ny: number;
  nz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  surface: 'asphalt' | 'shoulder';
  s: number;
  bank: number;
  slope: number;
  lateralSign: -1 | 0 | 1;
  chunkIndex: number;
}

export interface RoadColliderMesh {
  triangles: RoadColliderTri[];
  cellSize: number;
  grid: Map<string, number[]>;
  minY: number;
  maxY: number;
}

export interface RoadColliderHit {
  hit: boolean;
  y: number;
  normal: Vec3;
  surface: 'asphalt' | 'shoulder';
  bank: number;
  slope: number;
  s: number;
  triIndex: number;
  chunkIndex: number;
}

export interface RoadRibbonCrossSection {
  /** 5 cross-section points from outer left shoulder to outer right shoulder:
   *  [0] left shoulder outer
   *  [1] left asphalt edge
   *  [2] centerline (includes drainage crown height)
   *  [3] right asphalt edge
   *  [4] right shoulder outer
   */
  points: [Vec3, Vec3, Vec3, Vec3, Vec3];
  halfWidth: number;
  shoulderWidth: number;
}

/**
 * Single source of truth for road cross-section geometry used identically by:
 * 1. The visual Three.js asphalt & shoulder meshes (`src/game/track.ts`)
 * 2. The pure-Node binary GLB exporter (`scripts/worldPipeline/glbWriter.ts`)
 * 3. The physics 3D triangle collider (`src/shared/roadCollider.ts`)
 *
 * Guarantees |renderedMeshY - physicsColliderY| === 0.000 m everywhere, including
 * superelevation (banking) and drainage crown (cross-slope).
 */
export function computeRoadCrossSection(
  sm: TrackSample,
  crossSlope = 0.02,
): RoadRibbonCrossSection {
  const hw = sm.width * 0.5;
  const sh = sm.shoulderWidth;
  // Road drainage crown: centerline sits slightly higher than asphalt edges by hw * crossSlope
  // When banking is strong, fade crown smoothly into superelevation so banked turns stay clean
  const bankFade = Math.max(0, 1 - Math.abs(sm.bank) / 0.07);
  const crownRise = hw * crossSlope * bankFade;

  const pt = (lat: number, upOff: number): Vec3 => ({
    x: sm.pos.x + sm.right.x * lat + sm.up.x * upOff,
    y: sm.pos.y + sm.right.y * lat + sm.up.y * upOff,
    z: sm.pos.z + sm.right.z * lat + sm.up.z * upOff,
  });

  // Shoulder slopes gently downward (4% drop across shoulder) matching real mountain highways
  const shDrop = sh * 0.045 + 0.04;

  return {
    points: [
      pt(-(hw + sh), -shDrop),
      pt(-hw, 0),
      pt(0, crownRise),
      pt(hw, 0),
      pt(hw + sh, -shDrop),
    ],
    halfWidth: hw,
    shoulderWidth: sh,
  };
}

function cellKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

function makeTri(
  a: Vec3,
  b: Vec3,
  c: Vec3,
  surface: 'asphalt' | 'shoulder',
  s: number,
  bank: number,
  slope: number,
  lateralSign: -1 | 0 | 1,
  chunkIndex: number,
): RoadColliderTri {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const acx = c.x - a.x;
  const acy = c.y - a.y;
  const acz = c.z - a.z;

  let nx = aby * acz - abz * acy;
  let ny = abz * acx - abx * acz;
  let nz = abx * acy - aby * acx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  // Ensure upward-facing normal
  if (ny < 0) {
    nx = -nx;
    ny = -ny;
    nz = -nz;
  }

  return {
    ax: a.x,
    ay: a.y,
    az: a.z,
    bx: b.x,
    by: b.y,
    bz: b.z,
    cx: c.x,
    cy: c.y,
    cz: c.z,
    nx,
    ny,
    nz,
    minX: Math.min(a.x, b.x, c.x),
    maxX: Math.max(a.x, b.x, c.x),
    minZ: Math.min(a.z, b.z, c.z),
    maxZ: Math.max(a.z, b.z, c.z),
    surface,
    s,
    bank,
    slope,
    lateralSign,
    chunkIndex,
  };
}

/**
 * Builds an exact, spatially-hashed 3D triangle collider matching the rendered
 * road asphalt + shoulder strips (4 quads / 8 triangles per longitudinal segment).
 */
export function buildRoadCollider(
  samples: TrackSample[],
  crossSlope = 0.02,
  sampleToChunk?: (sampleIdx: number) => number,
  cellSize = 24,
): RoadColliderMesh {
  const triangles: RoadColliderTri[] = [];
  const grid = new Map<string, number[]>();
  let minY = Infinity;
  let maxY = -Infinity;

  const sections = samples.map((sm) => computeRoadCrossSection(sm, crossSlope));

  const pushTri = (tri: RoadColliderTri) => {
    const idx = triangles.length;
    triangles.push(tri);
    if (tri.ay < minY) minY = tri.ay;
    if (tri.by < minY) minY = tri.by;
    if (tri.cy < minY) minY = tri.cy;
    if (tri.ay > maxY) maxY = tri.ay;
    if (tri.by > maxY) maxY = tri.by;
    if (tri.cy > maxY) maxY = tri.cy;

    const minCx = Math.floor(tri.minX / cellSize);
    const maxCx = Math.floor(tri.maxX / cellSize);
    const minCz = Math.floor(tri.minZ / cellSize);
    const maxCz = Math.floor(tri.maxZ / cellSize);
    for (let cx = minCx; cx <= maxCx; cx++) {
      for (let cz = minCz; cz <= maxCz; cz++) {
        const key = cellKey(cx, cz);
        let bucket = grid.get(key);
        if (!bucket) {
          bucket = [];
          grid.set(key, bucket);
        }
        bucket.push(idx);
      }
    }
  };

  for (let i = 0; i < samples.length - 1; i++) {
    const s0 = samples[i];
    const s1 = samples[i + 1];
    const r0 = sections[i].points;
    const r1 = sections[i + 1].points;
    const midS = (s0.s + s1.s) * 0.5;
    const midBank = (s0.bank + s1.bank) * 0.5;
    const midSlope = (s0.slope + s1.slope) * 0.5;
    const chunkIdx = sampleToChunk ? sampleToChunk(i) : 0;

    // Strip 0: left shoulder [0..1]
    pushTri(makeTri(r0[0], r0[1], r1[0], 'shoulder', midS, midBank, midSlope, -1, chunkIdx));
    pushTri(makeTri(r0[1], r1[1], r1[0], 'shoulder', midS, midBank, midSlope, -1, chunkIdx));
    // Strip 1: left lane asphalt [1..2]
    pushTri(makeTri(r0[1], r0[2], r1[1], 'asphalt', midS, midBank, midSlope, -1, chunkIdx));
    pushTri(makeTri(r0[2], r1[2], r1[1], 'asphalt', midS, midBank, midSlope, -1, chunkIdx));
    // Strip 2: right lane asphalt [2..3]
    pushTri(makeTri(r0[2], r0[3], r1[2], 'asphalt', midS, midBank, midSlope, 1, chunkIdx));
    pushTri(makeTri(r0[3], r1[3], r1[2], 'asphalt', midS, midBank, midSlope, 1, chunkIdx));
    // Strip 3: right shoulder [3..4]
    pushTri(makeTri(r0[3], r0[4], r1[3], 'shoulder', midS, midBank, midSlope, 1, chunkIdx));
    pushTri(makeTri(r0[4], r1[4], r1[3], 'shoulder', midS, midBank, midSlope, 1, chunkIdx));
  }

  return {
    triangles,
    cellSize,
    grid,
    minY: Number.isFinite(minY) ? minY : 0,
    maxY: Number.isFinite(maxY) ? maxY : 0,
  };
}

/**
 * Exact vertical ray / barycentric projection onto the 3D road collider triangles.
 * Handles overlapping switchbacks by choosing the triangle closest in Y to `refY`.
 */
export function sampleRoadColliderSurface(
  collider: RoadColliderMesh,
  x: number,
  refY: number,
  z: number,
): RoadColliderHit | null {
  const cx = Math.floor(x / collider.cellSize);
  const cz = Math.floor(z / collider.cellSize);
  const candidates = collider.grid.get(cellKey(cx, cz));
  if (!candidates || candidates.length === 0) return null;

  let bestHit: RoadColliderHit | null = null;
  let bestVerticalDist = Infinity;

  const eps = 1e-4;
  for (let i = 0; i < candidates.length; i++) {
    const triIdx = candidates[i];
    const t = collider.triangles[triIdx];
    if (x < t.minX - eps || x > t.maxX + eps || z < t.minZ - eps || z > t.maxZ + eps) continue;

    // 2D XZ barycentric coordinates
    const v0x = t.cx - t.ax;
    const v0z = t.cz - t.az;
    const v1x = t.bx - t.ax;
    const v1z = t.bz - t.az;
    const v2x = x - t.ax;
    const v2z = z - t.az;

    const denom = v0x * v1z - v1x * v0z;
    if (Math.abs(denom) < 1e-8) continue;

    const invDenom = 1 / denom;
    const u = (v2x * v1z - v1x * v2z) * invDenom;
    const v = (v0x * v2z - v2x * v0z) * invDenom;

    if (u >= -eps && v >= -eps && u + v <= 1 + eps) {
      const w = 1 - u - v;
      const hitY = w * t.ay + v * t.by + u * t.cy;
      const vDist = Math.abs(hitY - refY);
      // Prefer asphalt on exact seam overlaps at identical height
      const tieBias = t.surface === 'asphalt' ? -0.005 : 0;
      if (vDist + tieBias < bestVerticalDist) {
        bestVerticalDist = vDist + tieBias;
        bestHit = {
          hit: true,
          y: hitY,
          normal: { x: t.nx, y: t.ny, z: t.nz },
          surface: t.surface,
          bank: t.bank,
          slope: t.slope,
          s: t.s,
          triIndex: triIdx,
          chunkIndex: t.chunkIndex,
        };
      }
    }
  }

  return bestHit;
}
