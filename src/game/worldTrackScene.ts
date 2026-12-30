import * as THREE from 'three';
import { computeRoadCrossSection } from '../shared/roadCollider.ts';
import type { BuiltTrackData } from '../shared/trackMath.ts';
import type { TrackMetadata } from '../shared/types.ts';
import { GRAPHICS_PRESETS, type GraphicsQualityConfig } from './graphicsSettings.ts';
import { createRoadSignTexture } from './roadSigns.ts';
import type { ProceduralTexturePack } from './textures.ts';
import type { BuiltTrackScene } from './track.ts';

function buildCrossSectionStrip(
  samples: BuiltTrackData['samples'],
  startIdx: number,
  endIdx: number,
  crossSlope: number,
  colA: number,
  colB: number,
  uvTileM: number,
  mat: THREE.Material,
  name: string,
  trackRes: <T extends { dispose: () => void }>(res: T) => T,
): THREE.Mesh {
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
    // Map left/right asphalt strips seamlessly across [0..0.5] and [0.5..1.0] of the road texture
    if (colA === 1 && colB === 2) uv.push(0.0, v, 0.5, v);
    else if (colA === 2 && colB === 3) uv.push(0.5, v, 1.0, v);
    else uv.push(0.0, v, 1.0, v);
    if (row > 0) {
      const k = (row - 1) * 2;
      idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
    row++;
  }

  const geo = trackRes(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Renders a World Generation Pipeline location (OSM + Copernicus DEM):
 * - Single-source-of-truth cross-section (matches 3D physics collider exactly!)
 * - Carved DEM terrain heightfield with elevation/slope vertex shading
 * - Real junction side-road stubs
 * - GOST road signage (curves, hairpins, steep grade %, intersection, summit marker)
 * - Distance-based streaming chunk groups (`updateStreaming(x, z)`)
 */
export function buildWorldTrackScene(
  trackData: BuiltTrackData,
  meta: TrackMetadata,
  textures: ProceduralTexturePack,
  quality: GraphicsQualityConfig = GRAPHICS_PRESETS.high,
): BuiltTrackScene {
  const world = trackData.world!;
  const disposables: { dispose: () => void }[] = [];
  const trackRes = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const group = new THREE.Group();
  const exportGroup = new THREE.Group();
  exportGroup.name = `${meta.id}_world`;
  // Note: exportGroup is intentionally detached from `group` so browser GLB export
  // never duplicates or defeats distance-based chunk streaming in the live scene.

  const samples = trackData.samples;
  const n = samples.length;
  const chunkGroups: THREE.Group[] = [];

  // Shared PBR materials
  const roadMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: textures.asphaltMap,
      bumpMap: textures.asphaltBumpMap,
      bumpScale: 0.032,
      roughness: 0.78,
      metalness: 0.06,
      color: new THREE.Color('#ffffff'),
    }),
  );

  const shoulderMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: textures.shoulderMap,
      color: new THREE.Color('#dfd7c8'),
      roughness: 0.96,
      metalness: 0.0,
    }),
  );

  const junctionMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: textures.shoulderMap,
      color: new THREE.Color('#8e8a83'),
      roughness: 0.9,
      metalness: 0.02,
    }),
  );

  const railMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      metalness: 0.65,
      roughness: 0.36,
      side: THREE.DoubleSide,
    }),
  );

  const postMat = trackRes(new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.5, roughness: 0.55 }));
  const postGeo = trackRes(new THREE.BoxGeometry(0.14, 0.92, 0.14));
  const reflectorGeo = trackRes(new THREE.BoxGeometry(0.16, 0.14, 0.08));
  const reflectorMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: new THREE.Color(0xea580c),
      emissiveIntensity: 0.7,
      roughness: 0.3,
    }),
  );

  // Create streaming chunk groups
  for (const ch of world.chunks) {
    const cg = new THREE.Group();
    cg.name = `${ch.id}_stream`;
    const ceg = new THREE.Group();
    ceg.name = `${ch.id}_geom`;

    // 1. Exact cross-section road + shoulder strips (matches roadCollider.ts 1:1!)
    ceg.add(
      buildCrossSectionStrip(samples, ch.startIdx, ch.endIdx, world.crossSlope, 0, 1, 10, shoulderMat, `${ch.id}_sh_l`, trackRes),
      buildCrossSectionStrip(samples, ch.startIdx, ch.endIdx, world.crossSlope, 1, 2, 18, roadMat, `${ch.id}_asph_l`, trackRes),
      buildCrossSectionStrip(samples, ch.startIdx, ch.endIdx, world.crossSlope, 2, 3, 18, roadMat, `${ch.id}_asph_r`, trackRes),
      buildCrossSectionStrip(samples, ch.startIdx, ch.endIdx, world.crossSlope, 3, 4, 10, shoulderMat, `${ch.id}_sh_r`, trackRes),
    );

    // 2. Chunk guardrail spans + instanced posts/reflectors
    const postMatrices: THREE.Matrix4[] = [];
    const reflMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    for (const span of world.guardrails) {
      const lo = Math.max(ch.startIdx, span.startIdx);
      const hi = Math.min(ch.endIdx, span.endIdx);
      if (hi <= lo) continue;

      const rPos: number[] = [];
      const rIdx: number[] = [];
      let row = 0;
      for (let i = lo; i <= hi; i++) {
        const sm = samples[i];
        const off = (sm.width * 0.5 + sm.shoulderWidth - 0.14) * span.side;
        const bx = sm.pos.x + sm.right.x * off;
        const by = sm.pos.y + sm.right.y * off - 0.12;
        const bz = sm.pos.z + sm.right.z * off;
        rPos.push(bx, by + 0.42, bz, bx, by + 0.82, bz);
        if (row > 0) {
          const k = (row - 1) * 2;
          rIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
        if ((i - lo) % 2 === 0) {
          const yaw = Math.atan2(sm.tangent.x, sm.tangent.z);
          dummy.position.set(bx, by + 0.35, bz);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          postMatrices.push(dummy.matrix.clone());

          dummy.position.set(bx - sm.right.x * span.side * 0.08, by + 0.72, bz - sm.right.z * span.side * 0.08);
          dummy.updateMatrix();
          reflMatrices.push(dummy.matrix.clone());
        }
        row++;
      }
      const rGeo = trackRes(new THREE.BufferGeometry());
      rGeo.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
      rGeo.setIndex(rIdx);
      rGeo.computeVertexNormals();
      const rMesh = new THREE.Mesh(rGeo, railMat);
      rMesh.castShadow = true;
      ceg.add(rMesh);
    }

    if (postMatrices.length > 0) {
      const posts = trackRes(new THREE.InstancedMesh(postGeo, postMat, postMatrices.length));
      const refls = trackRes(new THREE.InstancedMesh(reflectorGeo, reflectorMat, reflMatrices.length));
      for (let i = 0; i < postMatrices.length; i++) {
        posts.setMatrixAt(i, postMatrices[i]);
        refls.setMatrixAt(i, reflMatrices[i]);
      }
      posts.instanceMatrix.needsUpdate = true;
      refls.instanceMatrix.needsUpdate = true;
      cg.add(posts, refls);
    }

    cg.add(ceg);
    group.add(cg);
    chunkGroups.push(cg);
  }

  // Keep exportGroup populated directly with the full road geometry for browser GLB export button
  const fullRoadExport = new THREE.Group();
  fullRoadExport.name = `${meta.id}_export_copy`;
  for (const ch of world.chunks) {
    fullRoadExport.add(
      buildCrossSectionStrip(samples, ch.startIdx, ch.endIdx, world.crossSlope, 0, 1, 10, shoulderMat, `${ch.id}_sh_l`, trackRes),
      buildCrossSectionStrip(samples, ch.startIdx, ch.endIdx, world.crossSlope, 1, 2, 18, roadMat, `${ch.id}_asph_l`, trackRes),
      buildCrossSectionStrip(samples, ch.startIdx, ch.endIdx, world.crossSlope, 2, 3, 18, roadMat, `${ch.id}_asph_r`, trackRes),
      buildCrossSectionStrip(samples, ch.startIdx, ch.endIdx, world.crossSlope, 3, 4, 10, shoulderMat, `${ch.id}_sh_r`, trackRes),
    );
  }
  exportGroup.add(fullRoadExport);

  // 3. Real DEM Terrain Heightfield (carved underneath road bed!)
  const ter = world.terrain;
  const terPos = new Float32Array(ter.rows * ter.cols * 3);
  const terCol = new Float32Array(ter.rows * ter.cols * 3);
  const terUv = new Float32Array(ter.rows * ter.cols * 2);
  const terIdx: number[] = [];
  const elevSpan = Math.max(1, trackData.maxY - trackData.minY);
  const cLow = new THREE.Color('#4c5c39'); // Katun valley meadow
  const cMid = new THREE.Color('#66714c'); // larch slope
  const cHigh = new THREE.Color('#777064'); // Altai shale rock
  const tmpColor = new THREE.Color();

  for (let r = 0; r < ter.rows; r++) {
    for (let c = 0; c < ter.cols; c++) {
      const vi = r * ter.cols + c;
      const x = ter.minX + c * ter.cellSize;
      const z = ter.minZ + r * ter.cellSize;
      const y = ter.heights[vi];
      terPos[vi * 3] = x;
      terPos[vi * 3 + 1] = y;
      terPos[vi * 3 + 2] = z;
      terUv[vi * 2] = c * 0.16;
      terUv[vi * 2 + 1] = r * 0.16;

      // Approximate local slope magnitude for rock exposure
      const hL = ter.heights[r * ter.cols + Math.max(0, c - 1)];
      const hR = ter.heights[r * ter.cols + Math.min(ter.cols - 1, c + 1)];
      const hD = ter.heights[Math.max(0, r - 1) * ter.cols + c];
      const hU = ter.heights[Math.min(ter.rows - 1, r + 1) * ter.cols + c];
      const slopeMag = Math.hypot(hR - hL, hU - hD) / (2 * ter.cellSize);
      const hNorm = Math.max(0, Math.min(1, (y - trackData.minY) / elevSpan));

      tmpColor.copy(cLow).lerp(cMid, hNorm * 0.85);
      if (slopeMag > 0.28) {
        tmpColor.lerp(cHigh, Math.min(1, (slopeMag - 0.28) * 2.2));
      }
      terCol[vi * 3] = tmpColor.r;
      terCol[vi * 3 + 1] = tmpColor.g;
      terCol[vi * 3 + 2] = tmpColor.b;

      if (r < ter.rows - 1 && c < ter.cols - 1) {
        const a = vi;
        const b = vi + 1;
        const d = vi + ter.cols;
        const e = vi + ter.cols + 1;
        terIdx.push(a, d, b, b, d, e);
      }
    }
  }

  const terGeo = trackRes(new THREE.BufferGeometry());
  terGeo.setAttribute('position', new THREE.BufferAttribute(terPos, 3));
  terGeo.setAttribute('color', new THREE.BufferAttribute(terCol, 3));
  terGeo.setAttribute('uv', new THREE.BufferAttribute(terUv, 2));
  terGeo.setIndex(terIdx);
  terGeo.computeVertexNormals();

  const terMat = trackRes(
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: textures.rockMap,
      roughness: 0.96,
      metalness: 0.0,
    }),
  );
  const terMesh = new THREE.Mesh(terGeo, terMat);
  terMesh.name = 'dem_terrain';
  terMesh.receiveShadow = true;
  group.add(terMesh);

  // 4. Real OSM Junction Side-Road Stubs
  for (const j of world.junctions) {
    const chIdx = Math.min(chunkGroups.length - 1, Math.max(0, world.chunks.findIndex((ch) => j.s >= ch.startS && j.s <= ch.endS)));
    const targetGroup = chunkGroups[chIdx] ?? group;
    for (const stub of j.stubs) {
      if (stub.points.length < 2) continue;
      const pos: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const hw = stub.width * 0.5;
      let dist = 0;
      for (let i = 0; i < stub.points.length; i++) {
        const prev = stub.points[Math.max(0, i - 1)];
        const curr = stub.points[i];
        const next = stub.points[Math.min(stub.points.length - 1, i + 1)];
        if (i > 0) dist += Math.hypot(curr.x - prev.x, curr.z - prev.z);
        const tx = next.x - prev.x;
        const tz = next.z - prev.z;
        const l = Math.hypot(tx, tz) || 1;
        const rx = -tz / l;
        const rz = tx / l;
        pos.push(curr.x - rx * hw, curr.y + 0.015, curr.z - rz * hw);
        pos.push(curr.x + rx * hw, curr.y + 0.015, curr.z + rz * hw);
        uv.push(0, dist / 10, 1, dist / 10);
        if (i > 0) {
          const k = (i - 1) * 2;
          idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
        }
      }
      const jGeo = trackRes(new THREE.BufferGeometry());
      jGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      jGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      jGeo.setIndex(idx);
      jGeo.computeVertexNormals();
      const jMesh = new THREE.Mesh(jGeo, junctionMat);
      jMesh.receiveShadow = true;
      targetGroup.add(jMesh);
    }
  }

  // 5. GOST Road Signage (curves, hairpins, steep grade %, intersection, Chike-Taman summit marker, chevrons)
  const signTexCache = new Map<string, THREE.CanvasTexture>();
  const signPostGeo = trackRes(new THREE.CylinderGeometry(0.055, 0.06, 2.35, 6));
  const signPlateGeo = trackRes(new THREE.PlaneGeometry(0.95, 0.95));
  const summitPlateGeo = trackRes(new THREE.PlaneGeometry(2.4, 1.2));
  const chevBoardGeo = trackRes(new THREE.BoxGeometry(0.76, 0.72, 0.08));
  const chevMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: textures.curveChevronMap,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.14,
      roughness: 0.4,
    }),
  );

  for (const sg of world.signs) {
    const chIdx = Math.min(chunkGroups.length - 1, Math.max(0, world.chunks.findIndex((ch) => sg.s >= ch.startS && sg.s <= ch.endS)));
    const targetGroup = chunkGroups[chIdx] ?? group;

    if (sg.kind === 'chevron') {
      const p = new THREE.Mesh(signPostGeo, postMat);
      p.position.set(sg.pos.x, sg.pos.y + 0.9, sg.pos.z);
      const b = new THREE.Mesh(chevBoardGeo, chevMat);
      b.position.set(sg.pos.x, sg.pos.y + 1.9, sg.pos.z);
      b.rotation.y = sg.yaw + (sg.side > 0 ? 0.22 : -0.22);
      if (sg.side < 0) b.scale.x = -1;
      targetGroup.add(p, b);
      continue;
    }

    const key = `${sg.kind}_${sg.value ?? ''}_${sg.label ?? ''}`;
    let tex = signTexCache.get(key);
    if (!tex) {
      tex = trackRes(createRoadSignTexture(sg.kind, sg.value, sg.label));
      signTexCache.set(key, tex);
    }
    const mat = trackRes(
      new THREE.MeshStandardMaterial({
        map: tex,
        transparent: sg.kind !== 'pass_summit',
        alphaTest: sg.kind !== 'pass_summit' ? 0.35 : 0,
        roughness: 0.45,
        metalness: 0.15,
        side: THREE.DoubleSide,
      }),
    );

    const poleH = sg.kind === 'pass_summit' ? 3.2 : 2.35;
    const pole = new THREE.Mesh(signPostGeo, postMat);
    pole.scale.y = poleH / 2.35;
    pole.position.set(sg.pos.x, sg.pos.y + poleH * 0.5 - 0.15, sg.pos.z);
    const plate = new THREE.Mesh(sg.kind === 'pass_summit' ? summitPlateGeo : signPlateGeo, mat);
    plate.position.set(sg.pos.x, sg.pos.y + poleH + (sg.kind === 'pass_summit' ? 0.3 : 0.12), sg.pos.z);
    plate.rotation.y = sg.yaw + Math.PI;
    targetGroup.add(pole, plate);
  }

  // 6. Drift Zone Markers + Start/Finish Gantries
  const zoneStripeMat = trackRes(
    new THREE.MeshBasicMaterial({
      map: textures.driftZoneStripeMap,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
  );
  for (const dz of trackData.driftZones) {
    const startIdx = Math.max(1, Math.floor((dz.startS / trackData.totalLength) * (n - 1)));
    const endIdx = Math.min(n - 2, Math.floor((dz.endS / trackData.totalLength) * (n - 1)));
    const zPos: number[] = [];
    const zUv: number[] = [];
    const zIdx: number[] = [];
    let count = 0;
    for (let i = startIdx; i <= endIdx; i++) {
      const sm = samples[i];
      const hw = sm.width * 0.44;
      const side = dz.direction === 'left' ? 1 : -1;
      const inner = hw - 1.4;
      const outer = hw;
      zPos.push(
        sm.pos.x + sm.right.x * (inner * side),
        sm.pos.y + sm.right.y * (inner * side) + 0.06,
        sm.pos.z + sm.right.z * (inner * side),
        sm.pos.x + sm.right.x * (outer * side),
        sm.pos.y + sm.right.y * (outer * side) + 0.06,
        sm.pos.z + sm.right.z * (outer * side),
      );
      const v = (sm.s - dz.startS) / 10;
      zUv.push(0, v, 1, v);
      if (count > 0) {
        const k = (count - 1) * 2;
        zIdx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
      count++;
    }
    if (count > 1) {
      const zGeo = trackRes(new THREE.BufferGeometry());
      zGeo.setAttribute('position', new THREE.Float32BufferAttribute(zPos, 3));
      zGeo.setAttribute('uv', new THREE.Float32BufferAttribute(zUv, 2));
      zGeo.setIndex(zIdx);
      zGeo.computeVertexNormals();
      const zMesh = new THREE.Mesh(zGeo, zoneStripeMat);
      zMesh.renderOrder = 1;
      group.add(zMesh);
    }
  }

  const buildGantry = (sampleIdx: number, bannerMap: THREE.Texture) => {
    const sm = samples[sampleIdx];
    const g = new THREE.Group();
    const span = sm.width + 4.4;
    const height = 6.2;
    const legGeo = trackRes(new THREE.BoxGeometry(0.48, height, 0.48));
    const trussMat = trackRes(new THREE.MeshStandardMaterial({ color: 0x1e2430, metalness: 0.7, roughness: 0.35 }));
    const legL = new THREE.Mesh(legGeo, trussMat);
    legL.position.set(-span * 0.5, height * 0.5 - 0.3, 0);
    legL.castShadow = true;
    const legR = legL.clone();
    legR.position.x = span * 0.5;
    const beam = new THREE.Mesh(
      trackRes(new THREE.BoxGeometry(span + 0.8, 1.8, 0.6)),
      trackRes(new THREE.MeshStandardMaterial({ map: bannerMap, roughness: 0.4, metalness: 0.2 })),
    );
    beam.position.set(0, height - 0.7, 0);
    beam.castShadow = true;
    const lineGeo = trackRes(new THREE.PlaneGeometry(sm.width - 0.4, 2.2));
    lineGeo.rotateX(-Math.PI / 2);
    const line = new THREE.Mesh(
      lineGeo,
      trackRes(
        new THREE.MeshBasicMaterial({
          color: sampleIdx < 10 ? 0xf59e0b : 0xf8fafc,
          polygonOffset: true,
          polygonOffsetFactor: -3,
        }),
      ),
    );
    line.position.y = 0.08;
    g.add(legL, legR, beam, line);
    g.position.set(sm.pos.x, sm.pos.y, sm.pos.z);
    g.rotation.y = Math.atan2(sm.tangent.x, sm.tangent.z);
    return g;
  };
  group.add(buildGantry(3, textures.startBannerMap));
  group.add(buildGantry(n - 10, textures.finishBannerMap));

  // 7. Chunked Grounded Flora & Outcrops (strictly placed on real DEM terrain heightfield!)
  const densityMult = Math.max(0.4, Math.min(1.0, quality.foliageDensity));
  const trunkGeo = trackRes(new THREE.CylinderGeometry(0.24, 0.4, 3.4, 5));
  trunkGeo.translate(0, 1.7, 0);
  const trunkMat = trackRes(new THREE.MeshStandardMaterial({ color: 0x4b3828, roughness: 0.94, flatShading: true }));
  const crownLowGeo = trackRes(new THREE.ConeGeometry(2.6, 5.2, 7));
  crownLowGeo.translate(0, 4.4, 0);
  const crownMidGeo = trackRes(new THREE.ConeGeometry(2.0, 4.5, 7));
  crownMidGeo.translate(0, 7.2, 0);
  const crownTopGeo = trackRes(new THREE.ConeGeometry(1.35, 3.6, 7));
  crownTopGeo.translate(0, 9.5, 0);
  const foliageMat = trackRes(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, flatShading: true }));
  const rockGeo = trackRes(new THREE.DodecahedronGeometry(3.0, 0));
  const rockMat = trackRes(new THREE.MeshStandardMaterial({ map: textures.rockMap, color: 0xffffff, roughness: 0.92, flatShading: true }));
  const dummy = new THREE.Object3D();

  for (let ci = 0; ci < world.chunks.length; ci++) {
    const cg = chunkGroups[ci];
    const chTrees = world.trees.filter((t, idx) => t.chunkIndex === ci && ((idx * 17) % 100) / 100 <= densityMult);
    if (chTrees.length > 0) {
      const trunks = trackRes(new THREE.InstancedMesh(trunkGeo, trunkMat, chTrees.length));
      const cLowM = trackRes(new THREE.InstancedMesh(crownLowGeo, foliageMat, chTrees.length));
      const cMidM = trackRes(new THREE.InstancedMesh(crownMidGeo, foliageMat, chTrees.length));
      const cTopM = trackRes(new THREE.InstancedMesh(crownTopGeo, foliageMat, chTrees.length));
      const tintColor = new THREE.Color();
      for (let i = 0; i < chTrees.length; i++) {
        const tf = chTrees[i];
        dummy.position.set(tf.x, tf.y, tf.z);
        dummy.rotation.set(0, tf.rotY, 0);
        dummy.scale.set(tf.scale, tf.scale * (0.9 + tf.tint * 0.25), tf.scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);
        cLowM.setMatrixAt(i, dummy.matrix);
        cMidM.setMatrixAt(i, dummy.matrix);
        cTopM.setMatrixAt(i, dummy.matrix);
        const tv = 0.82 + tf.tint * 0.34;
        if (tf.variant === 1) tintColor.setRGB(0.76 * tv, 0.62 * tv, 0.28 * tv); // Altai golden larch
        else tintColor.setRGB(0.19 * tv, 0.34 * tv, 0.21 * tv); // Siberian pine
        cLowM.setColorAt(i, tintColor);
        cMidM.setColorAt(i, tintColor);
        cTopM.setColorAt(i, tintColor);
      }
      for (const m of [trunks, cLowM, cMidM, cTopM]) {
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.computeBoundingSphere();
        cg.add(m);
      }
    }

    const chRocks = world.rocks.filter((r) => r.chunkIndex === ci);
    if (chRocks.length > 0) {
      const rocks = trackRes(new THREE.InstancedMesh(rockGeo, rockMat, chRocks.length));
      const rColor = new THREE.Color();
      for (let i = 0; i < chRocks.length; i++) {
        const rk = chRocks[i];
        dummy.position.set(rk.x, rk.y, rk.z);
        dummy.rotation.set(rk.tint * 0.5, rk.rotY, (1 - rk.tint) * 0.4);
        dummy.scale.set(rk.scale * 1.15, rk.scale * 0.85, rk.scale);
        dummy.updateMatrix();
        rocks.setMatrixAt(i, dummy.matrix);
        const rv = 0.42 + rk.tint * 0.18;
        rColor.setRGB(rv * 1.03, rv, rv * 0.96);
        rocks.setColorAt(i, rColor);
      }
      rocks.instanceMatrix.needsUpdate = true;
      if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
      rocks.computeBoundingSphere();
      cg.add(rocks);
    }
  }

  // 8. Distant Horizon Katun Valley + Snow-Capped Altai Peaks
  const center = new THREE.Vector3(
    ter.minX + (ter.cols * ter.cellSize) * 0.5,
    0,
    ter.minZ + (ter.rows * ter.cellSize) * 0.5,
  );
  const valleyGeo = trackRes(new THREE.PlaneGeometry(4600, 4600));
  valleyGeo.rotateX(-Math.PI / 2);
  const valley = new THREE.Mesh(
    valleyGeo,
    trackRes(new THREE.MeshStandardMaterial({ color: 0x45523a, roughness: 0.96 })),
  );
  valley.position.set(center.x, trackData.minY - 38, center.z);
  group.add(valley);

  const mtnGeo = trackRes(new THREE.ConeGeometry(220, 320, 8));
  const mtnMat = trackRes(new THREE.MeshStandardMaterial({ map: textures.rockMap, color: 0x5c6470, roughness: 0.96, flatShading: true }));
  const snowGeo = trackRes(new THREE.ConeGeometry(92, 138, 8));
  const snowMat = trackRes(new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.88, flatShading: true }));
  for (let i = 0; i < 24; i++) {
    const angle = (i / 24) * Math.PI * 2;
    const rad = 1480 + (i % 3) * 260;
    const sh = 0.82 + ((i * 37) % 100) / 115;
    const px = center.x + Math.cos(angle) * rad;
    const pz = center.z + Math.sin(angle) * rad;
    const m = new THREE.Mesh(mtnGeo, mtnMat);
    m.position.set(px, trackData.minY + 92 * sh - 32, pz);
    m.scale.set(1.0 + (i % 4) * 0.16, sh, 1.0 + ((i + 2) % 4) * 0.15);
    m.rotation.y = angle;
    group.add(m);
    if (sh > 1.05) {
      const cap = new THREE.Mesh(snowGeo, snowMat);
      cap.position.set(px, trackData.minY + 185 * sh - 28, pz);
      cap.scale.copy(m.scale);
      cap.rotation.y = angle;
      group.add(cap);
    }
  }

  // Distance-based streaming chunk visibility toggle (keeps active chunk + neighbor chunks inside 1,100 m!)
  const STREAM_RADIUS_SQ = 1100 * 1100;
  let lastStreamX = NaN;
  let lastStreamZ = NaN;
  const updateStreaming = (x: number, z: number): number => {
    if (Number.isFinite(lastStreamX) && Math.hypot(x - lastStreamX, z - lastStreamZ) < 12) {
      return chunkGroups.filter((g) => g.visible).length;
    }
    lastStreamX = x;
    lastStreamZ = z;
    let activeCount = 0;
    for (let i = 0; i < world.chunks.length; i++) {
      const b = world.chunks[i].bounds;
      const cx = Math.max(b.minX, Math.min(b.maxX, x));
      const cz = Math.max(b.minZ, Math.min(b.maxZ, z));
      const dx = x - cx;
      const dz = z - cz;
      const visible = dx * dx + dz * dz <= STREAM_RADIUS_SQ;
      chunkGroups[i].visible = visible;
      if (visible) activeCount++;
    }
    return activeCount;
  };
  // Initialize streaming around spawn point
  updateStreaming(samples[0].pos.x, samples[0].pos.z);

  return {
    group,
    exportGroup,
    updateStreaming,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
