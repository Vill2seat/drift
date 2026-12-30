import { computeRoadCrossSection } from '../../src/shared/roadCollider.ts';
import type { TrackSample } from '../../src/shared/types.ts';
import type { ChunkAABB, GuardrailSpan, JunctionDef, RoadSignDef, TrackChunkMeta } from '../../src/shared/worldTypes.ts';
import { computeVertexNormals, type GlbMaterialInput, type GlbPrimitiveInput } from './glbWriter.ts';
import type { LocationPipelineConfig } from './types.ts';

export const WORLD_GLB_MATERIALS: GlbMaterialInput[] = [
  { name: 'asphalt', baseColorFactor: [0.22, 0.23, 0.26, 1.0], metallicFactor: 0.05, roughnessFactor: 0.78 },
  { name: 'shoulder_gravel', baseColorFactor: [0.46, 0.43, 0.37, 1.0], metallicFactor: 0.0, roughnessFactor: 0.96 },
  { name: 'guardrail_steel', baseColorFactor: [0.76, 0.80, 0.84, 1.0], metallicFactor: 0.65, roughnessFactor: 0.36, doubleSided: true },
  { name: 'junction_road', baseColorFactor: [0.29, 0.29, 0.31, 1.0], metallicFactor: 0.02, roughnessFactor: 0.85 },
];

export interface ChunkBuildResult {
  meta: TrackChunkMeta;
  primitives: GlbPrimitiveInput[];
}

function buildRibbonPrimitive(
  name: string,
  materialIndex: number,
  samples: TrackSample[],
  startIdx: number,
  endIdx: number,
  crossSlope: number,
  colA: number,
  colB: number,
  uvTileM: number,
): GlbPrimitiveInput {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let row = 0;
  for (let i = startIdx; i <= endIdx; i++) {
    const sm = samples[i];
    const sec = computeRoadCrossSection(sm, crossSlope);
    const pa = sec.points[colA];
    const pb = sec.points[colB];
    pos.push(pa.x, pa.y, pa.z, pb.x, pb.y, pb.z);
    const v = sm.s / uvTileM;
    uv.push(0, v, 1, v);
    if (row > 0) {
      const k = (row - 1) * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    row++;
  }
  const positions = new Float32Array(pos);
  const indices = new Uint32Array(idx);
  const normals = computeVertexNormals(positions, indices);
  return { name, materialIndex, positions, normals, uvs: new Float32Array(uv), indices };
}

function buildGuardrailPrimitiveForRange(
  name: string,
  samples: TrackSample[],
  guardrails: GuardrailSpan[],
  startIdx: number,
  endIdx: number,
): GlbPrimitiveInput | null {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let baseVert = 0;

  for (const span of guardrails) {
    const lo = Math.max(startIdx, span.startIdx);
    const hi = Math.min(endIdx, span.endIdx);
    if (hi <= lo) continue;
    let row = 0;
    for (let i = lo; i <= hi; i++) {
      const sm = samples[i];
      const off = (sm.width * 0.5 + sm.shoulderWidth - 0.14) * span.side;
      const bx = sm.pos.x + sm.right.x * off;
      const by = sm.pos.y + sm.right.y * off - 0.12;
      const bz = sm.pos.z + sm.right.z * off;
      pos.push(bx, by + 0.42, bz, bx, by + 0.82, bz);
      const v = sm.s / 6;
      uv.push(0, v, 1, v);
      if (row > 0) {
        const k = baseVert + (row - 1) * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
      row++;
    }
    baseVert += row * 2;
  }

  if (idx.length === 0) return null;
  const positions = new Float32Array(pos);
  const indices = new Uint32Array(idx);
  const normals = computeVertexNormals(positions, indices);
  return { name, materialIndex: 2, positions, normals, uvs: new Float32Array(uv), indices };
}

function buildJunctionStubsPrimitive(
  name: string,
  junctions: JunctionDef[],
): GlbPrimitiveInput | null {
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let baseVert = 0;

  for (const j of junctions) {
    for (const stub of j.stubs) {
      if (stub.points.length < 2) continue;
      const hw = stub.width * 0.5;
      let dist = 0;
      for (let i = 0; i < stub.points.length; i++) {
        const prev = stub.points[Math.max(0, i - 1)];
        const curr = stub.points[i];
        const next = stub.points[Math.min(stub.points.length - 1, i + 1)];
        if (i > 0) dist += Math.hypot(curr.x - prev.x, curr.z - prev.z);
        const tx = next.x - prev.x;
        const tz = next.z - prev.z;
        const len = Math.hypot(tx, tz) || 1;
        const rx = -tz / len;
        const rz = tx / len;
        pos.push(curr.x - rx * hw, curr.y + 0.01, curr.z - rz * hw);
        pos.push(curr.x + rx * hw, curr.y + 0.01, curr.z + rz * hw);
        uv.push(0, dist / 12, 1, dist / 12);
        if (i > 0) {
          const k = baseVert + (i - 1) * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
      baseVert += stub.points.length * 2;
    }
  }

  if (idx.length === 0) return null;
  const positions = new Float32Array(pos);
  const indices = new Uint32Array(idx);
  const normals = computeVertexNormals(positions, indices);
  return { name, materialIndex: 3, positions, normals, uvs: new Float32Array(uv), indices };
}

/**
 * Slices the track road, shoulders, guardrails, junctions, and signs into streaming chunks (~550–620 m).
 */
export function buildStreamingChunks(
  samples: TrackSample[],
  guardrails: GuardrailSpan[],
  junctions: JunctionDef[],
  signs: RoadSignDef[],
  cfg: LocationPipelineConfig,
): ChunkBuildResult[] {
  const totalLength = samples[samples.length - 1].s;
  const chunkCount = Math.max(1, Math.ceil(totalLength / cfg.chunkLengthM));
  const results: ChunkBuildResult[] = [];

  let prevEndIdx = 0;
  for (let c = 0; c < chunkCount; c++) {
    const startS = c * cfg.chunkLengthM;
    const endS = c === chunkCount - 1 ? totalLength : Math.min(totalLength, (c + 1) * cfg.chunkLengthM);

    const startIdx = prevEndIdx;
    let endIdx = samples.length - 1;
    if (c < chunkCount - 1) {
      for (let i = startIdx + 1; i < samples.length; i++) {
        if (samples[i].s >= endS) {
          endIdx = i;
          break;
        }
      }
    }
    if (endIdx <= startIdx) endIdx = Math.min(samples.length - 1, startIdx + 1);
    prevEndIdx = endIdx;

    const bounds: ChunkAABB = {
      minX: Infinity,
      minY: Infinity,
      minZ: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
      maxZ: -Infinity,
    };
    for (let i = startIdx; i <= endIdx; i++) {
      const sec = computeRoadCrossSection(samples[i], cfg.crossSlope);
      for (const p of sec.points) {
        if (p.x < bounds.minX) bounds.minX = p.x;
        if (p.y < bounds.minY) bounds.minY = p.y;
        if (p.z < bounds.minZ) bounds.minZ = p.z;
        if (p.x > bounds.maxX) bounds.maxX = p.x;
        if (p.y > bounds.maxY) bounds.maxY = p.y;
        if (p.z > bounds.maxZ) bounds.maxZ = p.z;
      }
    }
    bounds.minX -= 25;
    bounds.maxX += 25;
    bounds.minY -= 8;
    bounds.maxY += 15;
    bounds.minZ -= 25;
    bounds.maxZ += 25;

    const chunkJunctions = junctions.filter((j) => j.s >= startS && (c === chunkCount - 1 ? j.s <= endS : j.s < endS));
    const chunkSigns = signs.filter((s) => s.s >= startS && (c === chunkCount - 1 ? s.s <= endS : s.s < endS));
    const id = `chunk_${String(c).padStart(2, '0')}`;
    const glbFile = `chunks/${id}.glb`;

    const primitives: GlbPrimitiveInput[] = [
      buildRibbonPrimitive(`${id}_shoulder_l`, 1, samples, startIdx, endIdx, cfg.crossSlope, 0, 1, 10),
      buildRibbonPrimitive(`${id}_asphalt_l`, 0, samples, startIdx, endIdx, cfg.crossSlope, 1, 2, 18),
      buildRibbonPrimitive(`${id}_asphalt_r`, 0, samples, startIdx, endIdx, cfg.crossSlope, 2, 3, 18),
      buildRibbonPrimitive(`${id}_shoulder_r`, 1, samples, startIdx, endIdx, cfg.crossSlope, 3, 4, 10),
    ];

    const railPrim = buildGuardrailPrimitiveForRange(`${id}_guardrails`, samples, guardrails, startIdx, endIdx);
    if (railPrim) primitives.push(railPrim);

    const juncPrim = buildJunctionStubsPrimitive(`${id}_junctions`, chunkJunctions);
    if (juncPrim) primitives.push(juncPrim);

    const segCount = endIdx - startIdx;
    results.push({
      meta: {
        id,
        index: c,
        startIdx,
        endIdx,
        startS: Math.round(samples[startIdx].s),
        endS: Math.round(samples[endIdx].s),
        lengthMeters: Math.round(samples[endIdx].s - samples[startIdx].s),
        center: {
          x: Number(((bounds.minX + bounds.maxX) * 0.5).toFixed(1)),
          y: Number(((bounds.minY + bounds.maxY) * 0.5).toFixed(1)),
          z: Number(((bounds.minZ + bounds.maxZ) * 0.5).toFixed(1)),
        },
        bounds: {
          minX: Number(bounds.minX.toFixed(1)),
          minY: Number(bounds.minY.toFixed(1)),
          minZ: Number(bounds.minZ.toFixed(1)),
          maxX: Number(bounds.maxX.toFixed(1)),
          maxY: Number(bounds.maxY.toFixed(1)),
          maxZ: Number(bounds.maxZ.toFixed(1)),
        },
        glbFile,
        colliderTriCount: segCount * 8,
        signCount: chunkSigns.length,
        junctionCount: chunkJunctions.length,
      },
      primitives,
    });
  }

  return results;
}
