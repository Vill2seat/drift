import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import type { BuiltTrackData } from '../shared/trackMath.ts';
import type { TrackMetadata } from '../shared/types.ts';
import { GRAPHICS_PRESETS, type GraphicsQualityConfig } from './graphicsSettings.ts';
import type { ProceduralTexturePack } from './textures.ts';
import { buildWorldTrackScene } from './worldTrackScene.ts';

export interface BuiltTrackScene {
  group: THREE.Group;
  exportGroup: THREE.Group;
  updateStreaming?: (x: number, z: number) => number;
  dispose: () => void;
}

function createRng(seedInit = 42069) {
  let s = seedInit;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/**
 * Biome-aware 3D track builder supporting all 4 real-world-inspired passes:
 * - chuysky_tract: Altai shale cliffs, golden larches + pines, Katun river, snow peaks
 * - kamchatka_pass: volcanic basalt slopes, caldera peaks, mist, orange snow guide poles
 * - hakone_touge: tight cedar touge canopy, red/white curbs, glowing amber street lamps
 * - pacific_coast: glistening ocean surf, sandstone cliffs, coastal cypress trees
 */
export function buildTrackScene(
  trackData: BuiltTrackData,
  meta: TrackMetadata,
  textures: ProceduralTexturePack,
  quality: GraphicsQualityConfig = GRAPHICS_PRESETS.high,
): BuiltTrackScene {
  if (trackData.world) {
    return buildWorldTrackScene(trackData, meta, textures, quality);
  }
  const disposables: { dispose: () => void }[] = [];
  const trackRes = <T extends { dispose: () => void }>(res: T): T => {
    disposables.push(res);
    return res;
  };

  const group = new THREE.Group();
  const exportGroup = new THREE.Group();
  exportGroup.name = `${meta.id}_track`;
  group.add(exportGroup);

  const isChuysky = meta.id === 'chuysky_tract';
  const isKamchatka = meta.id === 'kamchatka_pass';
  const isHakone = meta.id === 'hakone_touge';
  const isPch = meta.id === 'pacific_coast';

  const samples = trackData.samples;
  const n = samples.length;

  // Compute track world center for distant horizon geometry
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minY = Infinity;
  for (const sm of samples) {
    if (sm.pos.x < minX) minX = sm.pos.x;
    if (sm.pos.x > maxX) maxX = sm.pos.x;
    if (sm.pos.z < minZ) minZ = sm.pos.z;
    if (sm.pos.z > maxZ) maxZ = sm.pos.z;
    if (sm.pos.y < minY) minY = sm.pos.y;
  }
  const center = new THREE.Vector3((minX + maxX) * 0.5, 0, (minZ + maxZ) * 0.5);

  // --- 1. ASPHALT ROAD RIBBON (biome variant + micro bump map!) ---
  const roadPos: number[] = [];
  const roadUv: number[] = [];
  const roadIdx: number[] = [];

  for (let i = 0; i < n; i++) {
    const sm = samples[i];
    const hw = sm.width * 0.5;
    roadPos.push(
      sm.pos.x - sm.right.x * hw,
      sm.pos.y - sm.right.y * hw,
      sm.pos.z - sm.right.z * hw,
      sm.pos.x + sm.right.x * hw,
      sm.pos.y + sm.right.y * hw,
      sm.pos.z + sm.right.z * hw,
    );
    const vCoord = sm.s / 18;
    roadUv.push(0, vCoord, 1, vCoord);
    if (i < n - 1) {
      const a = i * 2;
      roadIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const roadGeo = trackRes(new THREE.BufferGeometry());
  roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
  roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
  roadGeo.setIndex(roadIdx);
  roadGeo.computeVertexNormals();

  const asphaltMap = isHakone
    ? textures.asphaltTougeMap
    : isPch
      ? textures.asphaltPchMap
      : isKamchatka
        ? textures.asphaltKamchatkaMap
        : textures.asphaltMap;

  const roadMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: asphaltMap,
      bumpMap: textures.asphaltBumpMap,
      bumpScale: 0.032,
      roughness: isHakone ? 0.66 : isKamchatka ? 0.84 : 0.76,
      metalness: 0.07,
      color: new THREE.Color('#ffffff'),
    }),
  );

  const roadMesh = new THREE.Mesh(roadGeo, roadMat);
  roadMesh.name = 'asphalt_road';
  roadMesh.receiveShadow = true;
  exportGroup.add(roadMesh);

  // --- 2. SHOULDERS & SWEEPING BIOME EMBANKMENTS ---
  const buildStrip = (
    side: -1 | 1,
    innerOff: (w: number) => number,
    outerOff: (w: number) => number,
    yDropInner: number,
    yDropOuter: number,
    mat: THREE.Material,
    name: string,
    uvScale = 12,
  ) => {
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const sm = samples[i];
      const oIn = innerOff(sm.width) * side;
      const oOut = outerOff(sm.width) * side;
      const ax = sm.pos.x + sm.right.x * oIn;
      const ay = sm.pos.y + sm.right.y * oIn + yDropInner;
      const az = sm.pos.z + sm.right.z * oIn;
      const bx = sm.pos.x + sm.right.x * oOut;
      const by = sm.pos.y + sm.right.y * oOut + yDropOuter;
      const bz = sm.pos.z + sm.right.z * oOut;
      if (side === -1) pos.push(bx, by, bz, ax, ay, az);
      else pos.push(ax, ay, az, bx, by, bz);
      const v = sm.s / uvScale;
      uv.push(0, v, 1, v);
      if (i < n - 1) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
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
  };

  const shoulderTint = isKamchatka ? '#50565f' : isPch ? '#b89f7c' : isHakone ? '#393e36' : '#ffffff';
  const shoulderMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: textures.shoulderMap,
      color: new THREE.Color(shoulderTint),
      roughness: 0.96,
      metalness: 0.0,
    }),
  );

  const terrainSlopeMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(meta.atmosphere.terrainPrimary),
      roughness: 0.94,
      metalness: 0.0,
      flatShading: true,
    }),
  );

  const cliffMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: textures.rockMap,
      color: new THREE.Color(meta.atmosphere.terrainSecondary),
      roughness: 0.93,
      metalness: 0.02,
      flatShading: true,
    }),
  );

  exportGroup.add(
    buildStrip(-1, (w) => w * 0.5 - 0.1, (w) => w * 0.5 + 2.8, -0.02, -0.18, shoulderMat, 'shoulder_left', 10),
    buildStrip(1, (w) => w * 0.5 - 0.1, (w) => w * 0.5 + 2.8, -0.02, -0.18, shoulderMat, 'shoulder_right', 10),
  );

  group.add(
    buildStrip(-1, (w) => w * 0.5 + 2.7, (w) => w * 0.5 + 36, -0.16, isPch ? 18.0 : 15.5, terrainSlopeMat, 'slope_left_low', 20),
    buildStrip(-1, (w) => w * 0.5 + 35, (w) => w * 0.5 + 115, isPch ? 17.6 : 15.2, isPch ? 54 : 46, cliffMat, 'cliff_left_high', 26),
    buildStrip(1, (w) => w * 0.5 + 2.7, (w) => w * 0.5 + 34, -0.16, isPch ? -18.5 : -13.5, isPch ? cliffMat : terrainSlopeMat, 'valley_right_low', 20),
    buildStrip(1, (w) => w * 0.5 + 33, (w) => w * 0.5 + 155, isPch ? -18.2 : -13.2, isPch ? -36 : -32, terrainSlopeMat, 'valley_right_far', 35),
  );

  // --- 3. GUARDRAILS + POSTS + CURVE WARNING CHEVRONS ---
  const railMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: isHakone ? 0xd8dce2 : isKamchatka ? 0x9aa4b2 : 0xcbd5e1,
      metalness: 0.65,
      roughness: 0.36,
      side: THREE.DoubleSide,
    }),
  );
  const postMat = trackRes(new THREE.MeshStandardMaterial({ color: 0x4b5563, metalness: 0.5, roughness: 0.55 }));

  const buildGuardrail = (side: -1 | 1) => {
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const sm = samples[i];
      const off = (sm.width * 0.5 + sm.shoulderWidth - 0.15) * side;
      const bx = sm.pos.x + sm.right.x * off;
      const by = sm.pos.y + sm.right.y * off - 0.14;
      const bz = sm.pos.z + sm.right.z * off;
      pos.push(bx, by + 0.42, bz, bx, by + 0.82, bz);
      if (i < n - 1) {
        const k = i * 2;
        idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
      }
    }
    const geo = trackRes(new THREE.BufferGeometry());
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, railMat);
    mesh.name = side === -1 ? 'guardrail_left' : 'guardrail_right';
    mesh.castShadow = true;
    return mesh;
  };
  exportGroup.add(buildGuardrail(-1), buildGuardrail(1));

  const postGeo = trackRes(new THREE.BoxGeometry(0.14, 0.92, 0.14));
  const reflectorGeo = trackRes(new THREE.BoxGeometry(0.16, 0.14, 0.08));
  const reflectorMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: isHakone ? 0xfbbf24 : 0xf97316,
      emissive: new THREE.Color(isHakone ? 0xf59e0b : 0xea580c),
      emissiveIntensity: isHakone ? 1.1 : 0.72,
      roughness: 0.3,
    }),
  );

  const postStep = 2;
  const postCount = Math.floor(n / postStep) * 2;
  const posts = new THREE.InstancedMesh(postGeo, postMat, postCount);
  const reflectors = new THREE.InstancedMesh(reflectorGeo, reflectorMat, postCount);
  const dummy = new THREE.Object3D();
  let pIdx = 0;

  for (let i = 0; i < n; i += postStep) {
    const sm = samples[i];
    const yaw = Math.atan2(sm.tangent.x, sm.tangent.z);
    for (const side of [-1, 1] as const) {
      if (pIdx >= postCount) break;
      const off = (sm.width * 0.5 + sm.shoulderWidth - 0.12) * side;
      const x = sm.pos.x + sm.right.x * off;
      const y = sm.pos.y + sm.right.y * off + 0.25;
      const z = sm.pos.z + sm.right.z * off;
      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(pIdx, dummy.matrix);

      dummy.position.set(x - sm.right.x * side * 0.08, y + 0.38, z - sm.right.z * side * 0.08);
      dummy.updateMatrix();
      reflectors.setMatrixAt(pIdx, dummy.matrix);
      pIdx++;
    }
  }
  posts.count = pIdx;
  reflectors.count = pIdx;
  posts.instanceMatrix.needsUpdate = true;
  reflectors.instanceMatrix.needsUpdate = true;
  posts.computeBoundingSphere();
  reflectors.computeBoundingSphere();
  group.add(posts, reflectors);

  // Curve warning chevron signposts on tight outer corners!
  const chevPostGeo = trackRes(new THREE.CylinderGeometry(0.055, 0.06, 2.0, 6));
  const chevBoardGeo = trackRes(new THREE.BoxGeometry(0.76, 0.72, 0.08));
  const chevBoardMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: textures.curveChevronMap,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: isHakone ? 0.35 : 0.12,
      roughness: 0.4,
    }),
  );

  for (let i = 4; i < n - 4; i += 3) {
    const sm = samples[i];
    if (Math.abs(sm.curvature) < 0.0085) continue;
    const outerSide = sm.curvature > 0 ? 1 : -1;
    const off = (sm.width * 0.5 + sm.shoulderWidth + 0.55) * outerSide;
    const px = sm.pos.x + sm.right.x * off;
    const py = sm.pos.y + sm.right.y * off;
    const pz = sm.pos.z + sm.right.z * off;

    const cp = new THREE.Mesh(chevPostGeo, postMat);
    cp.position.set(px, py + 0.9, pz);
    const board = new THREE.Mesh(chevBoardGeo, chevBoardMat);
    board.position.set(px, py + 1.95, pz);
    // Face approaching driver
    const yaw = Math.atan2(sm.tangent.x, sm.tangent.z);
    board.rotation.y = yaw + (sm.curvature > 0 ? 0.25 : -0.25);
    if (sm.curvature < 0) board.scale.x = -1;
    group.add(cp, board);
  }

  // --- 3b. BIOME ROAD FURNITURE (Hakone lamps & curbs / Kamchatka snow poles) ---
  if (isHakone) {
    // Glowing Japanese touge sodium-amber street lamps along pass curves
    const lampPoleGeo = trackRes(new THREE.CylinderGeometry(0.08, 0.12, 6.4, 6));
    const lampArmGeo = trackRes(new THREE.BoxGeometry(1.6, 0.1, 0.12));
    const lampHeadGeo = trackRes(new THREE.BoxGeometry(0.45, 0.14, 0.24));
    const lampGlowMat = trackRes(
      new THREE.MeshBasicMaterial({ color: 0xffd580 }),
    );
    const lampStep = Math.max(8, Math.round(12 / Math.max(0.5, quality.foliageDensity)));
    for (let i = 6; i < n - 8; i += lampStep) {
      const sm = samples[i];
      const side = (i / lampStep) % 2 === 0 ? -1 : 1;
      const off = (sm.width * 0.5 + sm.shoulderWidth + 0.35) * side;
      const px = sm.pos.x + sm.right.x * off;
      const py = sm.pos.y + sm.right.y * off;
      const pz = sm.pos.z + sm.right.z * off;
      const g = new THREE.Group();
      const pole = new THREE.Mesh(lampPoleGeo, postMat);
      pole.position.y = 3.1;
      const arm = new THREE.Mesh(lampArmGeo, postMat);
      arm.position.set(-side * 0.72, 6.2, 0);
      const head = new THREE.Mesh(lampHeadGeo, lampGlowMat);
      head.position.set(-side * 1.45, 6.12, 0);
      g.add(pole, arm, head);
      g.position.set(px, py, pz);
      g.rotation.y = Math.atan2(sm.right.x, sm.right.z) - Math.PI / 2;
      group.add(g);
    }

    // Subtle red/white corner curbing strips on hairpins
    const curbRedMat = trackRes(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.78 }));
    const curbWhtMat = trackRes(new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.78 }));
    const curbGeo = trackRes(new THREE.BoxGeometry(0.42, 0.1, 2.2));
    for (let i = 2; i < n - 2; i++) {
      const sm = samples[i];
      if (Math.abs(sm.curvature) < 0.009) continue;
      const inside = sm.curvature > 0 ? -1 : 1;
      const off = (sm.width * 0.5 - 0.1) * inside;
      const c = new THREE.Mesh(curbGeo, i % 2 === 0 ? curbRedMat : curbWhtMat);
      c.position.set(sm.pos.x + sm.right.x * off, sm.pos.y + 0.03, sm.pos.z + sm.right.z * off);
      c.rotation.y = Math.atan2(sm.tangent.x, sm.tangent.z);
      group.add(c);
    }
  } else if (isKamchatka) {
    // Tall orange snow-marker guide poles lining volcanic pass
    const snowPoleGeo = trackRes(new THREE.CylinderGeometry(0.055, 0.055, 3.2, 6));
    const snowPoleMat = trackRes(
      new THREE.MeshStandardMaterial({
        color: 0xea580c,
        emissive: new THREE.Color(0xc2410c),
        emissiveIntensity: 0.35,
        roughness: 0.5,
      }),
    );
    const spCount = Math.floor(n / 4) * 2;
    const snowPoles = new THREE.InstancedMesh(snowPoleGeo, snowPoleMat, spCount);
    let spIdx = 0;
    for (let i = 0; i < n; i += 4) {
      const sm = samples[i];
      for (const side of [-1, 1] as const) {
        if (spIdx >= spCount) break;
        const off = (sm.width * 0.5 + sm.shoulderWidth + 0.5) * side;
        dummy.position.set(sm.pos.x + sm.right.x * off, sm.pos.y + 1.5, sm.pos.z + sm.right.z * off);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        snowPoles.setMatrixAt(spIdx++, dummy.matrix);
      }
    }
    snowPoles.count = spIdx;
    snowPoles.instanceMatrix.needsUpdate = true;
    snowPoles.computeBoundingSphere();
    group.add(snowPoles);
  }

  // --- 4. DRIFT ZONE MARKERS ---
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
  const poleGeo = trackRes(new THREE.CylinderGeometry(0.06, 0.06, 2.2, 6));
  const poleMat = trackRes(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 }));
  const beaconGeo = trackRes(new THREE.BoxGeometry(0.45, 0.45, 0.12));
  const beaconMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 0.9,
      roughness: 0.25,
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
      const inner = hw - 1.5;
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

      if ((i - startIdx) % 5 === 0) {
        const px = sm.pos.x + sm.right.x * ((sm.width * 0.5 + 1.5) * side);
        const py = sm.pos.y + sm.right.y * ((sm.width * 0.5 + 1.5) * side);
        const pz = sm.pos.z + sm.right.z * ((sm.width * 0.5 + 1.5) * side);
        const pole = new THREE.Mesh(poleGeo, poleMat);
        pole.position.set(px, py + 1.0, pz);
        const beacon = new THREE.Mesh(beaconGeo, beaconMat);
        beacon.position.set(px, py + 2.15, pz);
        beacon.rotation.y = Math.atan2(sm.tangent.x, sm.tangent.z);
        group.add(pole, beacon);
      }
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

  // --- 5. START & FINISH GANTRIES ---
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
    line.position.y = 0.05;
    g.add(legL, legR, beam, line);
    g.position.set(sm.pos.x, sm.pos.y, sm.pos.z);
    g.rotation.y = Math.atan2(sm.tangent.x, sm.tangent.z);
    return g;
  };
  group.add(buildGantry(3, textures.startBannerMap));
  group.add(buildGantry(n - 10, textures.finishBannerMap));

  // --- 6. BIOME FLOOR, WATER / OCEAN SURF ---
  const floorColor = isKamchatka ? 0x2f333a : isPch ? 0x154d72 : isHakone ? 0x1d2b22 : 0x45523a;
  const valleyGeo = trackRes(new THREE.PlaneGeometry(3800, 3800));
  valleyGeo.rotateX(-Math.PI / 2);
  const valleyMat = trackRes(
    new THREE.MeshStandardMaterial({
      color: floorColor,
      roughness: isPch ? 0.16 : 0.96,
      metalness: isPch ? 0.28 : 0.0,
    }),
  );
  const valley = new THREE.Mesh(valleyGeo, valleyMat);
  valley.position.set(center.x, minY - (isPch ? 28 : 30), center.z);
  valley.receiveShadow = true;
  group.add(valley);

  if (isChuysky) {
    const riverGeo = trackRes(new THREE.PlaneGeometry(2400, 145));
    riverGeo.rotateX(-Math.PI / 2);
    const river = new THREE.Mesh(
      riverGeo,
      trackRes(
        new THREE.MeshPhysicalMaterial({
          color: 0x2c6e7a,
          roughness: 0.14,
          metalness: 0.14,
          clearcoat: 0.95,
          clearcoatRoughness: 0.15,
        }),
      ),
    );
    river.position.set(center.x, minY - 26, center.z + 440);
    river.rotation.y = 0.12;
    group.add(river);
  } else if (isPch) {
    // White ocean surf foam strip along cliff base
    const surfGeo = trackRes(new THREE.PlaneGeometry(2400, 22));
    surfGeo.rotateX(-Math.PI / 2);
    const surfMat = trackRes(
      new THREE.MeshBasicMaterial({
        color: 0xe8f4f8,
        transparent: true,
        opacity: 0.42,
      }),
    );
    const surf = new THREE.Mesh(surfGeo, surfMat);
    surf.position.set(center.x + 240, minY - 27.6, center.z - 40);
    surf.rotation.y = 0.35;
    group.add(surf);
  }

  // --- 7. INSTANCED MULTI-TIER FLORA (scaled by GraphicsQuality.foliageDensity!) ---
  const rng = createRng(meta.id === 'hakone_touge' ? 7711 : meta.id === 'kamchatka_pass' ? 3309 : 90210);
  const densityMult = Math.max(0.35, Math.min(1.0, quality.foliageDensity));
  const perSample = isKamchatka ? 1 : isPch ? 2 : isHakone ? 4 : 3;

  const treeTransforms: { x: number; y: number; z: number; s: number; rot: number; tint: THREE.Color }[] = [];
  for (let i = 0; i < n; i++) {
    const sm = samples[i];
    for (let t = 0; t < perSample; t++) {
      if (rng() > densityMult) continue;
      const side = isPch ? (rng() > 0.2 ? -1 : 1) : rng() > 0.45 ? 1 : -1;
      const dist = sm.width * 0.5 + 8.5 + rng() * (isHakone ? 26 : 36);
      const x = sm.pos.x + sm.right.x * side * dist + (rng() - 0.5) * 4;
      const z = sm.pos.z + sm.right.z * side * dist + (rng() - 0.5) * 4;
      const yOff = side === -1 ? (dist - sm.width * 0.5 - 2.7) * 0.42 : -(dist - sm.width * 0.5 - 2.7) * 0.38;
      const y = sm.pos.y + Math.max(-24, Math.min(24, yOff)) - 0.6;
      const s = isKamchatka ? 0.5 + rng() * 0.4 : isPch ? 0.9 + rng() * 0.6 : 0.85 + rng() * 0.58;
      const tintVal = 0.82 + rng() * 0.34;
      let tint: THREE.Color;
      if (isChuysky) {
        tint = rng() > 0.72
          ? new THREE.Color(0.76 * tintVal, 0.62 * tintVal, 0.28 * tintVal)
          : new THREE.Color(0.19 * tintVal, 0.34 * tintVal, 0.21 * tintVal);
      } else if (isKamchatka) {
        tint = new THREE.Color(0.24 * tintVal, 0.28 * tintVal, 0.22 * tintVal);
      } else if (isHakone) {
        tint = new THREE.Color(0.11 * tintVal, 0.24 * tintVal, 0.16 * tintVal);
      } else {
        tint = new THREE.Color(0.26 * tintVal, 0.34 * tintVal, 0.21 * tintVal);
      }
      treeTransforms.push({ x, y, z, s, rot: rng() * Math.PI * 2, tint });
    }
  }

  const trunkGeo = trackRes(new THREE.CylinderGeometry(0.26, 0.42, 3.4, 5));
  trunkGeo.translate(0, 1.7, 0);
  const trunkMat = trackRes(new THREE.MeshStandardMaterial({ color: isHakone ? 0x38281c : 0x4b3828, roughness: 0.94, flatShading: true }));

  const crownLowGeo = trackRes(new THREE.ConeGeometry(isPch ? 2.1 : 2.7, 5.2, 7));
  crownLowGeo.translate(0, 4.4, 0);
  const crownMidGeo = trackRes(new THREE.ConeGeometry(isPch ? 1.75 : 2.1, 4.6, 7));
  crownMidGeo.translate(0, 7.2, 0);
  const crownTopGeo = trackRes(new THREE.ConeGeometry(isPch ? 1.25 : 1.4, 3.8, 7));
  crownTopGeo.translate(0, 9.6, 0);
  const foliageMat = trackRes(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, flatShading: true }));

  const treeCount = treeTransforms.length;
  if (treeCount > 0) {
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treeCount);
    const cLow = new THREE.InstancedMesh(crownLowGeo, foliageMat, treeCount);
    const cMid = new THREE.InstancedMesh(crownMidGeo, foliageMat, treeCount);
    const cTop = new THREE.InstancedMesh(crownTopGeo, foliageMat, treeCount);

    for (let i = 0; i < treeCount; i++) {
      const tf = treeTransforms[i];
      dummy.position.set(tf.x, tf.y, tf.z);
      dummy.rotation.set(0, tf.rot, 0);
      dummy.scale.set(tf.s, tf.s * (0.9 + rng() * 0.28), tf.s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);
      cLow.setMatrixAt(i, dummy.matrix);
      cMid.setMatrixAt(i, dummy.matrix);
      cTop.setMatrixAt(i, dummy.matrix);
      cLow.setColorAt(i, tf.tint);
      cMid.setColorAt(i, tf.tint);
      cTop.setColorAt(i, tf.tint);
    }
    for (const m of [trunks, cLow, cMid, cTop]) {
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.computeBoundingSphere();
      group.add(m);
    }
  }

  // --- 8. INSTANCED ROCKS & OUTCROPS ---
  const rockGeo = trackRes(new THREE.DodecahedronGeometry(3.2, 0));
  const rockMat = trackRes(
    new THREE.MeshStandardMaterial({
      map: textures.rockMap,
      color: 0xffffff,
      roughness: 0.92,
      flatShading: true,
    }),
  );
  const rockCount = Math.round((isKamchatka ? 220 : 150) * densityMult);
  const rocks = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);

  for (let i = 0; i < rockCount; i++) {
    const sm = samples[Math.floor(rng() * n)];
    const side = rng() > 0.3 ? -1 : 1;
    const dist = sm.width * 0.5 + 10 + rng() * 38;
    const x = sm.pos.x + sm.right.x * side * dist;
    const z = sm.pos.z + sm.right.z * side * dist;
    const yOff = side === -1 ? (dist - sm.width * 0.5) * 0.42 : -(dist - sm.width * 0.5) * 0.35;
    dummy.position.set(x, sm.pos.y + yOff, z);
    dummy.rotation.set(rng() * 0.6, rng() * Math.PI * 2, rng() * 0.6);
    dummy.scale.set(0.8 + rng() * 2.2, 0.7 + rng() * 1.9, 0.8 + rng() * 2.1);
    dummy.updateMatrix();
    rocks.setMatrixAt(i, dummy.matrix);
    const rv = isKamchatka ? 0.24 + rng() * 0.14 : isPch ? 0.58 + rng() * 0.18 : 0.4 + rng() * 0.18;
    rocks.setColorAt(i, isPch ? new THREE.Color(rv * 1.15, rv * 0.95, rv * 0.72) : new THREE.Color(rv * 1.03, rv, rv * 0.96));
  }
  rocks.instanceMatrix.needsUpdate = true;
  if (rocks.instanceColor) rocks.instanceColor.needsUpdate = true;
  rocks.computeBoundingSphere();
  group.add(rocks);

  // --- 9. DISTANT MOUNTAIN / VOLCANIC CALDERA RING ---
  if (!isPch) {
    const mtnPeakGeo = trackRes(new THREE.ConeGeometry(isKamchatka ? 220 : 165, isKamchatka ? 340 : 265, 8));
    const mtnMat = trackRes(
      new THREE.MeshStandardMaterial({
        map: textures.rockMap,
        color: isKamchatka ? 0x3b414a : isHakone ? 0x263532 : 0x5c6470,
        roughness: 0.96,
        flatShading: true,
      }),
    );
    const snowCapGeo = trackRes(new THREE.ConeGeometry(isKamchatka ? 95 : 74, isKamchatka ? 155 : 120, 8));
    const snowMat = trackRes(new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.88, flatShading: true }));

    const peakCount = isKamchatka ? 18 : 26;
    for (let i = 0; i < peakCount; i++) {
      const angle = (i / peakCount) * Math.PI * 2 + rng() * 0.15;
      const radius = 940 + rng() * 480;
      const scaleH = 0.78 + rng() * (isKamchatka ? 1.1 : 0.85);
      const scaleW = 0.92 + rng() * 0.75;
      const px = center.x + Math.cos(angle) * radius;
      const pz = center.z + Math.sin(angle) * radius;

      const mtn = new THREE.Mesh(mtnPeakGeo, mtnMat);
      mtn.position.set(px, 85 * scaleH - 18, pz);
      mtn.scale.set(scaleW, scaleH, scaleW);
      mtn.rotation.y = rng() * Math.PI;
      group.add(mtn);

      if ((isChuysky || isKamchatka) && scaleH > 0.98) {
        const cap = new THREE.Mesh(snowCapGeo, snowMat);
        cap.position.set(px, (isKamchatka ? 180 : 162) * scaleH - 16, pz);
        cap.scale.set(scaleW * 1.01, scaleH * 1.01, scaleW * 1.01);
        cap.rotation.y = mtn.rotation.y;
        group.add(cap);
      }
    }
  }

  return {
    group,
    exportGroup,
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}

export function exportTrackToGlb(exportGroup: THREE.Group, filename: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const exporter = new GLTFExporter();
    exporter.parse(
      exportGroup,
      (result) => {
        if (result instanceof ArrayBuffer) {
          const blob = new Blob([result], { type: 'model/gltf-binary' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = filename;
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          resolve();
        } else {
          const json = JSON.stringify(result);
          const blob = new Blob([json], { type: 'application/json' });
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = filename.replace(/\.glb$/, '.gltf');
          link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          resolve();
        }
      },
      (err) => reject(err),
      { binary: true },
    );
  });
}
