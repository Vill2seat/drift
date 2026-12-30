export interface GlbPrimitiveInput {
  name: string;
  materialIndex: number;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface GlbMaterialInput {
  name: string;
  baseColorFactor: [number, number, number, number];
  metallicFactor: number;
  roughnessFactor: number;
  doubleSided?: boolean;
}

interface GltfBufferView {
  buffer: number;
  byteOffset: number;
  byteLength: number;
  target: number;
}

interface GltfAccessor {
  bufferView: number;
  componentType: number;
  count: number;
  type: 'VEC2' | 'VEC3' | 'SCALAR';
  min?: number[];
  max?: number[];
}

function pad4(buf: Buffer, fillByte: number): Buffer {
  const rem = buf.length % 4;
  if (rem === 0) return buf;
  return Buffer.concat([buf, Buffer.alloc(4 - rem, fillByte)]);
}

function computeVec3Bounds(arr: Float32Array): { min: [number, number, number]; max: [number, number, number] } {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < arr.length; i += 3) {
    const x = arr[i];
    const y = arr[i + 1];
    const z = arr[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  return {
    min: [minX, minY, minZ],
    max: [maxX, maxY, maxZ],
  };
}

/**
 * Pure Node.js binary glTF 2.0 (.glb) writer — zero DOM/WebGL dependencies.
 * Produces spec-compliant GLB v2 files readable by Three.js GLTFLoader, Blender, and Godot.
 */
export function writeGlbBuffer(
  primitives: GlbPrimitiveInput[],
  materials: GlbMaterialInput[],
  extras?: Record<string, unknown>,
): Buffer {
  const validPrims = primitives.filter((p) => p.positions.length > 0 && p.indices.length > 0);
  const binChunks: Buffer[] = [];
  let binOffset = 0;

  const bufferViews: GltfBufferView[] = [];
  const accessors: GltfAccessor[] = [];
  const meshes: Array<{
    name: string;
    primitives: Array<{
      attributes: { POSITION: number; NORMAL: number; TEXCOORD_0: number };
      indices: number;
      material: number;
    }>;
  }> = [];
  const nodes: Array<{ name: string; mesh: number }> = [];

  const appendView = (bytes: Buffer, target: number): number => {
    const padded = pad4(bytes, 0x00);
    const viewIndex = bufferViews.length;
    bufferViews.push({
      buffer: 0,
      byteOffset: binOffset,
      byteLength: bytes.byteLength,
      target,
    });
    binChunks.push(padded);
    binOffset += padded.byteLength;
    return viewIndex;
  };

  for (const prim of validPrims) {
    // Validate no NaN/Inf before writing
    for (let i = 0; i < prim.positions.length; i++) {
      if (!Number.isFinite(prim.positions[i])) {
        throw new Error(`GLB primitive "${prim.name}" contains non-finite position at index ${i}`);
      }
    }

    const posBytes = Buffer.from(prim.positions.buffer, prim.positions.byteOffset, prim.positions.byteLength);
    const nrmBytes = Buffer.from(prim.normals.buffer, prim.normals.byteOffset, prim.normals.byteLength);
    const uvBytes = Buffer.from(prim.uvs.buffer, prim.uvs.byteOffset, prim.uvs.byteLength);
    const idxBytes = Buffer.from(prim.indices.buffer, prim.indices.byteOffset, prim.indices.byteLength);

    const posView = appendView(posBytes, 34962); // ARRAY_BUFFER
    const nrmView = appendView(nrmBytes, 34962);
    const uvView = appendView(uvBytes, 34962);
    const idxView = appendView(idxBytes, 34963); // ELEMENT_ARRAY_BUFFER

    const posBounds = computeVec3Bounds(prim.positions);

    const posAcc = accessors.length;
    accessors.push({
      bufferView: posView,
      componentType: 5126, // FLOAT
      count: prim.positions.length / 3,
      type: 'VEC3',
      min: posBounds.min,
      max: posBounds.max,
    });

    const nrmAcc = accessors.length;
    accessors.push({
      bufferView: nrmView,
      componentType: 5126,
      count: prim.normals.length / 3,
      type: 'VEC3',
    });

    const uvAcc = accessors.length;
    accessors.push({
      bufferView: uvView,
      componentType: 5126,
      count: prim.uvs.length / 2,
      type: 'VEC2',
    });

    const idxAcc = accessors.length;
    let maxIdx = 0;
    let minIdx = Infinity;
    for (let i = 0; i < prim.indices.length; i++) {
      if (prim.indices[i] > maxIdx) maxIdx = prim.indices[i];
      if (prim.indices[i] < minIdx) minIdx = prim.indices[i];
    }
    accessors.push({
      bufferView: idxView,
      componentType: 5125, // UNSIGNED_INT
      count: prim.indices.length,
      type: 'SCALAR',
      min: [Number.isFinite(minIdx) ? minIdx : 0],
      max: [maxIdx],
    });

    const meshIdx = meshes.length;
    meshes.push({
      name: prim.name,
      primitives: [
        {
          attributes: { POSITION: posAcc, NORMAL: nrmAcc, TEXCOORD_0: uvAcc },
          indices: idxAcc,
          material: prim.materialIndex,
        },
      ],
    });
    nodes.push({ name: prim.name, mesh: meshIdx });
  }

  const binBuffer = Buffer.concat(binChunks);
  const gltfJson = {
    asset: {
      version: '2.0',
      generator: 'StreetDriftOnline WorldPipeline v1.0',
      extras: extras ?? {},
    },
    scene: 0,
    scenes: [{ name: 'world_scene', nodes: nodes.map((_, i) => i) }],
    nodes,
    meshes,
    materials: materials.map((m) => ({
      name: m.name,
      doubleSided: Boolean(m.doubleSided),
      pbrMetallicRoughness: {
        baseColorFactor: m.baseColorFactor,
        metallicFactor: m.metallicFactor,
        roughnessFactor: m.roughnessFactor,
      },
    })),
    bufferViews,
    accessors,
    buffers: [{ byteLength: binBuffer.byteLength }],
  };

  const jsonBuffer = pad4(Buffer.from(JSON.stringify(gltfJson), 'utf8'), 0x20);
  const totalLength = 12 + 8 + jsonBuffer.byteLength + 8 + binBuffer.byteLength;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4); // version 2
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.byteLength, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuffer.byteLength, 0);
  binHeader.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, binBuffer]);
}

/** Utility: computes smooth vertex normals for indexed triangle meshes */
export function computeVertexNormals(positions: Float32Array, indices: Uint32Array): Float32Array {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 3;
    const b = indices[i + 1] * 3;
    const c = indices[i + 2] * 3;

    const abx = positions[b] - positions[a];
    const aby = positions[b + 1] - positions[a + 1];
    const abz = positions[b + 2] - positions[a + 2];
    const acx = positions[c] - positions[a];
    const acy = positions[c + 1] - positions[a + 1];
    const acz = positions[c + 2] - positions[a + 2];

    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;

    normals[a] += nx;
    normals[a + 1] += ny;
    normals[a + 2] += nz;
    normals[b] += nx;
    normals[b + 1] += ny;
    normals[b + 2] += nz;
    normals[c] += nx;
    normals[c + 1] += ny;
    normals[c + 2] += nz;
  }
  for (let i = 0; i < normals.length; i += 3) {
    const len = Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1;
    normals[i] /= len;
    normals[i + 1] /= len;
    normals[i + 2] /= len;
  }
  return normals;
}
