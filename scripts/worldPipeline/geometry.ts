import { buildRoadCollider, computeRoadCrossSection } from '../../src/shared/roadCollider.ts';
import type { DriftZoneDef, TrackPointInput, TrackSample, Vec3 } from '../../src/shared/types.ts';
import type {
  GuardrailSpan,
  JunctionDef,
  JunctionStub,
  PropScatterItem,
  RoadSignDef,
  TerrainGridData,
} from '../../src/shared/worldTypes.ts';
import type { DemGridRaw, LocationPipelineConfig, OsmNodeRaw, OsmWayRaw, WorldSnapshotBundle } from './types.ts';

const EARTH_RADIUS_M = 6378137;

function createRng(seedInit = 50644) {
  let s = seedInit;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** WGS84 (lat, lon) -> local East-North-Up meters (Right-handed Y-up: +X=East, -Z=North, +Y=Up) */
export function geoToEnu(lat: number, lon: number, originLat: number, originLon: number): { x: number; z: number } {
  const latRad = (originLat * Math.PI) / 180;
  const x = ((lon - originLon) * Math.PI / 180) * EARTH_RADIUS_M * Math.cos(latRad);
  const z = -((lat - originLat) * Math.PI / 180) * EARTH_RADIUS_M;
  return { x, z };
}

/** Bilinear DEM height sampling in meters above sea level */
export function sampleDemBilinear(dem: DemGridRaw, lat: number, lon: number): number {
  const u = (lon - dem.west) / Math.max(1e-9, dem.east - dem.west);
  const v = (lat - dem.south) / Math.max(1e-9, dem.north - dem.south);
  const fx = Math.max(0, Math.min(dem.cols - 1.0001, u * (dem.cols - 1)));
  const fy = Math.max(0, Math.min(dem.rows - 1.0001, v * (dem.rows - 1)));
  const c0 = Math.floor(fx);
  const r0 = Math.floor(fy);
  const c1 = Math.min(dem.cols - 1, c0 + 1);
  const r1 = Math.min(dem.rows - 1, r0 + 1);
  const tx = fx - c0;
  const ty = fy - r0;

  const h00 = dem.elevations[r0 * dem.cols + c0];
  const h10 = dem.elevations[r0 * dem.cols + c1];
  const h01 = dem.elevations[r1 * dem.cols + c0];
  const h11 = dem.elevations[r1 * dem.cols + c1];

  const h0 = h00 + (h10 - h00) * tx;
  const h1 = h01 + (h11 - h01) * tx;
  return h0 + (h1 - h0) * ty;
}

/** Inverse ENU (x, z) -> approximate WGS84 (lat, lon) */
export function enuToGeo(x: number, z: number, originLat: number, originLon: number): { lat: number; lon: number } {
  const latRad = (originLat * Math.PI) / 180;
  const lat = originLat + (-z / EARTH_RADIUS_M) * (180 / Math.PI);
  const lon = originLon + (x / (EARTH_RADIUS_M * Math.cos(latRad))) * (180 / Math.PI);
  return { lat, lon };
}

/** Compute playable asphalt width from real OSM tags */
function deriveRoadWidthFromOsm(tags: Record<string, string>, cfg: LocationPipelineConfig): number {
  if (tags.width) {
    const parsed = parseFloat(tags.width.replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 4) {
      return Math.max(cfg.minRoadWidthM, Math.min(cfg.maxRoadWidthM, parsed));
    }
  }
  const lanes = tags.lanes ? parseInt(tags.lanes, 10) : NaN;
  if (Number.isFinite(lanes) && lanes >= 1) {
    const laneW = tags.highway === 'trunk' || tags.highway === 'primary' ? 3.85 : 3.4;
    const shoulderBonus = 1.6;
    return Math.max(cfg.minRoadWidthM, Math.min(cfg.maxRoadWidthM, lanes * laneW + shoulderBonus));
  }
  if (tags.highway === 'trunk' || tags.highway === 'primary') return Math.max(cfg.minRoadWidthM, 10.6);
  if (tags.highway === 'secondary') return Math.max(cfg.minRoadWidthM, 9.6);
  if (tags.highway === 'tertiary' || tags.highway === 'unclassified') return 6.2;
  return 5.0;
}

function gaussianSmooth(values: number[], radius: number, passes = 2): number[] {
  let curr = values.slice();
  const sigma = Math.max(1, radius * 0.55);
  const kernel: number[] = [];
  let kSum = 0;
  for (let k = -radius; k <= radius; k++) {
    const w = Math.exp(-(k * k) / (2 * sigma * sigma));
    kernel.push(w);
    kSum += w;
  }
  for (let k = 0; k < kernel.length; k++) kernel[k] /= kSum;

  for (let p = 0; p < passes; p++) {
    const next = new Array<number>(curr.length);
    for (let i = 0; i < curr.length; i++) {
      let acc = 0;
      for (let k = -radius; k <= radius; k++) {
        const idx = Math.max(0, Math.min(curr.length - 1, i + k));
        acc += curr[idx] * kernel[k + radius];
      }
      next[i] = acc;
    }
    curr = next;
  }
  return curr;
}

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function normalize(v: Vec3): Vec3 {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

/** Stitches multiple connected OSM main-road ways into one continuous polyline */
function extractMainChain(ways: OsmWayRaw[]): { mainNodes: number[]; widthByNode: Map<number, number>; primaryWay: OsmWayRaw } {
  const mainWays = ways.filter((w) => w.role === 'main' || w.tags.highway === 'trunk' || w.tags.highway === 'primary');
  if (mainWays.length === 0) {
    throw new Error('No main highway way found in OSM snapshot.');
  }
  if (mainWays.length === 1) {
    const w = mainWays[0];
    const map = new Map<number, number>();
    return { mainNodes: w.nodes.slice(), widthByNode: map, primaryWay: w };
  }

  // Greedy endpoint stitching for multi-way Overpass responses
  const remaining = mainWays.slice(1);
  const chain = mainWays[0].nodes.slice();
  const widthByNode = new Map<number, number>();
  let progress = true;
  while (remaining.length > 0 && progress) {
    progress = false;
    const head = chain[0];
    const tail = chain[chain.length - 1];
    for (let i = 0; i < remaining.length; i++) {
      const w = remaining[i];
      const wStart = w.nodes[0];
      const wEnd = w.nodes[w.nodes.length - 1];
      if (wStart === tail) {
        chain.push(...w.nodes.slice(1));
        remaining.splice(i, 1);
        progress = true;
        break;
      } else if (wEnd === tail) {
        chain.push(...w.nodes.slice(0, -1).reverse());
        remaining.splice(i, 1);
        progress = true;
        break;
      } else if (wEnd === head) {
        chain.unshift(...w.nodes.slice(0, -1));
        remaining.splice(i, 1);
        progress = true;
        break;
      } else if (wStart === head) {
        chain.unshift(...w.nodes.slice(1).reverse());
        remaining.splice(i, 1);
        progress = true;
        break;
      }
    }
  }
  return { mainNodes: chain, widthByNode, primaryWay: mainWays[0] };
}

export interface ProcessedWorldResult {
  samples: TrackSample[];
  totalLength: number;
  minY: number;
  maxY: number;
  elevationBaseM: number;
  driftZones: DriftZoneDef[];
  junctions: JunctionDef[];
  signs: RoadSignDef[];
  guardrails: GuardrailSpan[];
  terrain: TerrainGridData;
  trees: PropScatterItem[];
  rocks: PropScatterItem[];
  controlPoints: TrackPointInput[];
  colliderTriCount: number;
  avgWidthMeters: number;
  maxGradePercent: number;
  maxBankDeg: number;
}

export function processOsmDemToWorld(
  bundle: WorldSnapshotBundle,
  cfg: LocationPipelineConfig,
): ProcessedWorldResult {
  const { osm, dem } = bundle;
  const nodeMap = new Map<number, OsmNodeRaw>();
  for (const n of osm.nodes) nodeMap.set(n.id, n);

  const { mainNodes, primaryWay } = extractMainChain(osm.ways);
  const mainNodeSet = new Set(mainNodes);

  // 1. Project main OSM road nodes to local ENU + sample real DEM elevations
  const rawMain: Array<{ osmId: number; x: number; y: number; z: number; eleM: number; width: number }> = [];
  const baseWidth = deriveRoadWidthFromOsm(primaryWay.tags, cfg);

  // Determine base elevation = minimum sampled elevation minus 6m so local y stays positive & clean
  let minEleM = Infinity;
  let maxEleM = -Infinity;
  const projected = mainNodes
    .map((id) => nodeMap.get(id))
    .filter((n): n is OsmNodeRaw => Boolean(n))
    .map((n) => {
      const p = geoToEnu(n.lat, n.lon, cfg.origin.lat, cfg.origin.lon);
      const eleM = sampleDemBilinear(dem, n.lat, n.lon);
      if (eleM < minEleM) minEleM = eleM;
      if (eleM > maxEleM) maxEleM = eleM;
      return { osmId: n.id, x: p.x, z: p.z, eleM };
    });

  // Shift origin so start sits near x=0, z=0 facing roughly -Z, while preserving true elevation delta
  const startX = projected[0].x;
  const startZ = projected[0].z;
  const elevationBaseM = Math.floor(minEleM - 6);

  // Slightly widen hairpins if OSM node tags indicate widening/turnout
  for (let i = 0; i < projected.length; i++) {
    const pt = projected[i];
    const node = nodeMap.get(pt.osmId);
    const localWidth = node?.tags?.width
      ? Math.max(cfg.minRoadWidthM, Math.min(cfg.maxRoadWidthM, parseFloat(node.tags.width)))
      : baseWidth;
    rawMain.push({
      osmId: pt.osmId,
      x: pt.x - startX,
      y: pt.eleM - elevationBaseM,
      z: pt.z - startZ,
      eleM: pt.eleM,
      width: localWidth,
    });
  }

  // 2. Dense Catmull-Rom interpolation along OSM centerline
  const densePerSeg = 20;
  const dense: Array<{ x: number; y: number; z: number; width: number; s: number }> = [];
  for (let i = 0; i < rawMain.length - 1; i++) {
    const p0 = rawMain[Math.max(0, i - 1)];
    const p1 = rawMain[i];
    const p2 = rawMain[i + 1];
    const p3 = rawMain[Math.min(rawMain.length - 1, i + 2)];
    const steps = i === rawMain.length - 2 ? densePerSeg + 1 : densePerSeg;
    for (let j = 0; j < steps; j++) {
      const u = j / densePerSeg;
      const x = catmullRom(p0.x, p1.x, p2.x, p3.x, u);
      const y = catmullRom(p0.y, p1.y, p2.y, p3.y, u);
      const z = catmullRom(p0.z, p1.z, p2.z, p3.z, u);
      const width = catmullRom(p0.width, p1.width, p2.width, p3.width, u);
      const prev = dense[dense.length - 1];
      const s = prev ? prev.s + Math.hypot(x - prev.x, y - prev.y, z - prev.z) : 0;
      dense.push({ x, y, z, width, s });
    }
  }

  // 3. Resample to uniform spacing (cfg.sampleSpacingM = 6 m)
  const totalRawLength = dense[dense.length - 1].s;
  const count = Math.max(80, Math.floor(totalRawLength / cfg.sampleSpacingM));
  const evenX: number[] = [];
  const evenY: number[] = [];
  const evenZ: number[] = [];
  const evenW: number[] = [];

  let cursor = 0;
  for (let i = 0; i <= count; i++) {
    const targetS = (i / count) * totalRawLength;
    while (cursor < dense.length - 2 && dense[cursor + 1].s < targetS) cursor++;
    const a = dense[cursor];
    const b = dense[cursor + 1];
    const f = Math.max(0, Math.min(1, (targetS - a.s) / Math.max(1e-6, b.s - a.s)));
    evenX.push(a.x + (b.x - a.x) * f);
    evenY.push(a.y + (b.y - a.y) * f);
    evenZ.push(a.z + (b.z - a.z) * f);
    evenW.push(a.width + (b.width - a.width) * f);
  }

  // 4. Smooth elevations along road profile & enforce realistic mountain highway grade limit
  const smoothY = gaussianSmooth(evenY, 5, 3);
  const clampedY = smoothY.slice();
  for (let i = 1; i < clampedY.length; i++) {
    const horiz = Math.hypot(evenX[i] - evenX[i - 1], evenZ[i] - evenZ[i - 1]) || 1;
    const maxDy = horiz * cfg.maxGrade;
    const dy = clampedY[i] - clampedY[i - 1];
    if (Math.abs(dy) > maxDy) {
      clampedY[i] = clampedY[i - 1] + Math.sign(dy) * maxDy;
    }
  }
  const finalY = gaussianSmooth(clampedY, 3, 2);

  // Recompute cumulative arc-length after vertical smoothing
  const arcS = new Array<number>(evenX.length).fill(0);
  for (let i = 1; i < evenX.length; i++) {
    arcS[i] = arcS[i - 1] + Math.hypot(evenX[i] - evenX[i - 1], finalY[i] - finalY[i - 1], evenZ[i] - evenZ[i - 1]);
  }
  const totalLength = arcS[arcS.length - 1];

  // 5. Compute raw horizontal curvature -> physical superelevation (banking) + smooth ramp transitions
  const rawCurvature = new Array<number>(evenX.length).fill(0);
  for (let i = 1; i < evenX.length - 1; i++) {
    const yawPrev = Math.atan2(evenX[i] - evenX[i - 1], evenZ[i] - evenZ[i - 1]);
    const yawNext = Math.atan2(evenX[i + 1] - evenX[i], evenZ[i + 1] - evenZ[i]);
    let dyaw = yawNext - yawPrev;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const ds = Math.max(0.5, (arcS[i + 1] - arcS[i - 1]) * 0.5);
    rawCurvature[i] = dyaw / ds;
  }
  const smoothCurvature = gaussianSmooth(rawCurvature, 4, 2);

  // Superelevation tilts the OUTER edge of the turn upward so gravity helps keep the car on the road!
  // Right-hand cross(tangent, up) points RIGHT:
  //   - When turning LEFT (yaw increases in atan2(dx, dz) -> verify sign with actual right dot turnDir!):
  //   Let's compute the exact horizontal turn sign via cross product with worldUp so banking is 100% physically accurate!
  const rawBank = new Array<number>(evenX.length).fill(0);
  const rawWidth = evenW.slice();
  for (let i = 1; i < evenX.length - 1; i++) {
    const tPrevX = evenX[i] - evenX[i - 1];
    const tPrevZ = evenZ[i] - evenZ[i - 1];
    const tNextX = evenX[i + 1] - evenX[i];
    const tNextZ = evenZ[i + 1] - evenZ[i];
    const lPrev = Math.hypot(tPrevX, tPrevZ) || 1;
    const lNext = Math.hypot(tNextX, tNextZ) || 1;
    // Right vector = (-tz, tx) in XZ? Check: cross((tx,0,tz), (0,1,0)) = (-tz, 0, tx)
    const rx = -tPrevZ / lPrev;
    const rz = tPrevX / lPrev;
    const turnDotRight = (tNextX / lNext - tPrevX / lPrev) * rx + (tNextZ / lNext - tPrevZ / lPrev) * rz;
    const ds = Math.max(0.5, (arcS[i + 1] - arcS[i - 1]) * 0.5);
    const signedKappaRight = turnDotRight / ds; // positive = curving RIGHT, negative = curving LEFT

    // For a RIGHT turn (signedKappaRight > 0), outer edge is LEFT (-right), so LEFT must be HIGHER -> negative bank!
    // Wait: in trackMath.ts: right = baseRight * cos(bank) + baseUp * sin(bank).
    // When bank > 0 -> right.y > 0 -> RIGHT edge is HIGHER (good for LEFT turn!).
    // When bank < 0 -> right.y < 0 -> LEFT edge is HIGHER (good for RIGHT turn!).
    const targetBank = -Math.max(-cfg.maxBankRad, Math.min(cfg.maxBankRad, signedKappaRight * 9.5));
    rawBank[i] = targetBank;

    // Real mountain highways slightly widen through tight hairpins for long-wheelbase safety
    const hairpinWiden = Math.min(2.2, Math.max(0, Math.abs(smoothCurvature[i]) - 0.008) * 140);
    rawWidth[i] = Math.min(cfg.maxRoadWidthM, rawWidth[i] + hairpinWiden);
  }
  const smoothBank = gaussianSmooth(rawBank, 6, 3);
  // Zero out banking gently at start/finish
  for (let i = 0; i < Math.min(8, smoothBank.length); i++) {
    const f = i / 8;
    smoothBank[i] *= f;
    smoothBank[smoothBank.length - 1 - i] *= f;
  }

  // 6. Build TrackSample array
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const samples: TrackSample[] = [];
  let minY = Infinity;
  let maxY = -Infinity;
  let maxGrade = 0;
  let maxBankRad = 0;
  let sumWidth = 0;

  for (let i = 0; i < evenX.length; i++) {
    const prev = Math.max(0, i - 1);
    const next = Math.min(evenX.length - 1, i + 1);
    const tangent = normalize({
      x: evenX[next] - evenX[prev],
      y: finalY[next] - finalY[prev],
      z: evenZ[next] - evenZ[prev],
    });
    const baseRight = normalize(cross(tangent, worldUp));
    const baseUp = normalize(cross(baseRight, tangent));
    const bank = Math.max(-cfg.maxBankRad, Math.min(cfg.maxBankRad, smoothBank[i]));
    const cb = Math.cos(bank);
    const sb = Math.sin(bank);
    const right = normalize({
      x: baseRight.x * cb + baseUp.x * sb,
      y: baseRight.y * cb + baseUp.y * sb,
      z: baseRight.z * cb + baseUp.z * sb,
    });
    const up = normalize(cross(right, tangent));
    const horizLen = Math.hypot(evenX[next] - evenX[prev], evenZ[next] - evenZ[prev]) || 1;
    const slope = (finalY[next] - finalY[prev]) / horizLen;
    if (Math.abs(slope) > maxGrade) maxGrade = Math.abs(slope);
    if (Math.abs(bank) > maxBankRad) maxBankRad = Math.abs(bank);
    if (finalY[i] < minY) minY = finalY[i];
    if (finalY[i] > maxY) maxY = finalY[i];
    sumWidth += rawWidth[i];

    samples.push({
      s: arcS[i],
      t: totalLength > 0 ? arcS[i] / totalLength : 0,
      pos: { x: evenX[i], y: finalY[i], z: evenZ[i] },
      tangent,
      right,
      up,
      width: rawWidth[i],
      shoulderWidth: cfg.defaultShoulderWidthM,
      curvature: smoothCurvature[i],
      slope,
      bank,
    });
  }

  // Also record downsampled control points for backward-compatible TrackBuilder / manifests
  const controlPoints: TrackPointInput[] = [];
  for (let i = 0; i < samples.length; i += 4) {
    const sm = samples[i];
    controlPoints.push({
      x: Number(sm.pos.x.toFixed(2)),
      y: Number(sm.pos.y.toFixed(2)),
      z: Number(sm.pos.z.toFixed(2)),
      width: Number(sm.width.toFixed(2)),
      bank: Number(sm.bank.toFixed(4)),
    });
  }

  // 7. Helper to find closest main-road sample for any local ENU point
  const findNearestSampleIdx = (x: number, z: number): { idx: number; dist: number; lat: number } => {
    let best = 0;
    let bestDSq = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const dx = x - samples[i].pos.x;
      const dz = z - samples[i].pos.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDSq) {
        bestDSq = dSq;
        best = i;
      }
    }
    const sm = samples[best];
    const lat = (x - sm.pos.x) * sm.right.x + (z - sm.pos.z) * sm.right.z;
    return { idx: best, dist: Math.sqrt(bestDSq), lat };
  };

  // 8. Detect real OSM junctions / intersections from shared nodes on non-main ways
  const junctions: JunctionDef[] = [];
  const jMap = new Map<number, JunctionDef>();

  for (const way of osm.ways) {
    if (way.role === 'main' || way.id === primaryWay.id) continue;
    for (const nid of way.nodes) {
      if (!mainNodeSet.has(nid)) continue;
      const jNode = nodeMap.get(nid);
      if (!jNode) continue;
      const enu = geoToEnu(jNode.lat, jNode.lon, cfg.origin.lat, cfg.origin.lon);
      const lx = enu.x - startX;
      const lz = enu.z - startZ;
      const nearest = findNearestSampleIdx(lx, lz);
      const sm = samples[nearest.idx];

      // Build side-road stub points
      const idxInWay = way.nodes.indexOf(nid);
      const orderedIds = idxInWay === 0 ? way.nodes : idxInWay === way.nodes.length - 1 ? way.nodes.slice().reverse() : way.nodes.slice(idxInWay);
      const stubPts: Vec3[] = [];
      for (let k = 0; k < Math.min(8, orderedIds.length); k++) {
        const sn = nodeMap.get(orderedIds[k]);
        if (!sn) continue;
        const p = geoToEnu(sn.lat, sn.lon, cfg.origin.lat, cfg.origin.lon);
        const eleM = sampleDemBilinear(dem, sn.lat, sn.lon);
        const sx = p.x - startX;
        const sz = p.z - startZ;
        // Blend smoothly onto main road elevation at junction node (k=0)
        const demY = eleM - elevationBaseM;
        const blend = Math.min(1, k / 2);
        const sy = sm.pos.y * (1 - blend) + demY * blend;
        stubPts.push({ x: sx, y: sy, z: sz });
      }
      if (stubPts.length < 2) continue;

      const dir = normalize({
        x: stubPts[1].x - stubPts[0].x,
        y: 0,
        z: stubPts[1].z - stubPts[0].z,
      });
      const dotT = Math.max(-1, Math.min(1, dir.x * sm.tangent.x + dir.z * sm.tangent.z));
      const angleDeg = Math.round((Math.acos(dotT) * 180) / Math.PI);

      const stub: JunctionStub = {
        osmWayId: way.id,
        name: way.tags.name,
        highway: way.tags.highway || 'unclassified',
        width: deriveRoadWidthFromOsm(way.tags, cfg),
        points: stubPts,
      };

      let jDef = jMap.get(nid);
      if (!jDef) {
        const nameLower = (way.tags.name || jNode.tags?.name || '').toLowerCase();
        const kind: JunctionDef['kind'] =
          nameLower.includes('смотр') || nameLower.includes('view') || way.tags.tourism === 'viewpoint'
            ? 'viewpoint'
            : way.tags.highway === 'service'
              ? 'pullout'
              : 't_junction';
        jDef = {
          id: `j_${nid}`,
          osmNodeId: nid,
          s: Math.round(sm.s),
          pos: { x: sm.pos.x, y: sm.pos.y, z: sm.pos.z },
          name: way.tags.name || jNode.tags?.name || 'Примыкание',
          kind,
          angleDeg,
          stubs: [stub],
        };
        jMap.set(nid, jDef);
        junctions.push(jDef);
      } else {
        jDef.stubs.push(stub);
        if (jDef.stubs.length >= 2) jDef.kind = 'crossroad';
      }
    }
  }
  junctions.sort((a, b) => a.s - b.s);

  // 9. Auto-detect Drift Zones from high-curvature sections
  const driftZones: DriftZoneDef[] = [];
  let inZone = false;
  let zStartIdx = 0;
  let zPosCount = 0;
  let zNegCount = 0;
  let zPeakCurv = 0;
  const zoneNames = [
    'Катунский вход',
    'Серпантин Чике-Таман',
    'Подъёмная дуга',
    'Перевальная связка',
    'Смотровая шпилька',
    'Спуск в долину',
    'Нижний вираж',
    'Финальный свиппер',
  ];

  for (let i = 10; i < samples.length - 12; i++) {
    const k = samples[i].curvature;
    const mag = Math.abs(k);
    if (!inZone && mag >= 0.0055) {
      inZone = true;
      zStartIdx = i;
      zPosCount = k > 0 ? 1 : 0;
      zNegCount = k < 0 ? 1 : 0;
      zPeakCurv = mag;
    } else if (inZone) {
      if (k > 0.0035) zPosCount++;
      if (k < -0.0035) zNegCount++;
      if (mag > zPeakCurv) zPeakCurv = mag;
      const len = samples[i].s - samples[zStartIdx].s;
      if (mag < 0.004 || len >= 340 || i === samples.length - 13) {
        if (len >= 95 && driftZones.length < 8) {
          const isSwitch = zPosCount > 4 && zNegCount > 4;
          const dir: DriftZoneDef['direction'] = isSwitch ? 'switch' : zPosCount > zNegCount ? 'left' : 'right';
          const mult = Number(Math.min(1.6, 1.25 + zPeakCurv * 18 + (isSwitch ? 0.1 : 0)).toFixed(2));
          driftZones.push({
            id: `z${driftZones.length + 1}`,
            name: zoneNames[driftZones.length % zoneNames.length],
            startS: Math.round(samples[zStartIdx].s),
            endS: Math.round(samples[i].s),
            direction: dir,
            multiplier: mult,
          });
        }
        inZone = false;
      }
    }
  }

  // 10. Generate realistic road signage (GOST-style Russian mountain pass signs)
  const signs: RoadSignDef[] = [];
  let signIdx = 0;
  const pushSign = (sampleI: number, kind: RoadSignDef['kind'], side: -1 | 1, value?: number, label?: string) => {
    const sm = samples[Math.max(0, Math.min(samples.length - 1, sampleI))];
    const off = (sm.width * 0.5 + sm.shoulderWidth + 0.9) * side;
    const yaw = Math.atan2(sm.tangent.x, sm.tangent.z);
    signs.push({
      id: `s_${signIdx++}`,
      s: Math.round(sm.s),
      kind,
      side,
      pos: {
        x: Number((sm.pos.x + sm.right.x * off).toFixed(2)),
        y: Number((sm.pos.y + sm.right.y * off).toFixed(2)),
        z: Number((sm.pos.z + sm.right.z * off).toFixed(2)),
      },
      yaw: Number(yaw.toFixed(4)),
      value,
      label,
    });
  };

  // Start speed limit sign
  pushSign(4, 'speed_limit', 1, 70, '70');

  // Summit marker at highest sample
  let summitIdx = 0;
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].pos.y > samples[summitIdx].pos.y) summitIdx = i;
  }
  const summitRealM = Math.round(samples[summitIdx].pos.y + elevationBaseM);
  pushSign(summitIdx, 'pass_summit', 1, summitRealM, cfg.summitLabel ?? `Перевал ${summitRealM} м`);

  // Warning signs ahead of steep grades
  let lastGradeSignS = -200;
  for (let i = 12; i < samples.length - 20; i += 8) {
    const sm = samples[i];
    if (sm.s - lastGradeSignS < 320) continue;
    if (Math.abs(sm.slope) >= 0.072) {
      const pct = Math.min(12, Math.round(Math.abs(sm.slope) * 100));
      pushSign(Math.max(4, i - 6), sm.slope > 0 ? 'steep_climb' : 'steep_descent', 1, pct, `${pct}%`);
      lastGradeSignS = sm.s;
    }
  }

  // Intersection warning signs 50–70 m before each junction
  for (const j of junctions) {
    const warnS = Math.max(24, j.s - 65);
    const warnIdx = Math.max(0, Math.min(samples.length - 1, Math.round((warnS / totalLength) * (samples.length - 1))));
    pushSign(warnIdx, 'intersection', 1, undefined, j.name);
  }

  // Curve & hairpin signs ahead of tight bends + outer chevron boards
  let lastCurveSignS = -150;
  for (let i = 10; i < samples.length - 10; i += 4) {
    const sm = samples[i];
    const absK = Math.abs(sm.curvature);
    if (absK >= 0.0085 && sm.s - lastCurveSignS >= 135) {
      const isLeft = sm.curvature > 0;
      const isHairpin = absK >= 0.0145;
      const kind = isHairpin
        ? isLeft ? 'hairpin_left' : 'hairpin_right'
        : isLeft ? 'curve_left' : 'curve_right';
      pushSign(Math.max(4, i - 7), kind, 1, isHairpin ? 40 : 60);
      lastCurveSignS = sm.s;
    }
    if (absK >= 0.009 && i % 4 === 0) {
      const outerSide: -1 | 1 = sm.curvature > 0 ? 1 : -1;
      pushSign(i, 'chevron', outerSide);
    }
  }

  // 11. Guardrail spans along outer curve shoulders and steep embankments
  const guardrails: GuardrailSpan[] = [];
  for (const side of [-1, 1] as const) {
    let spanStart = -1;
    for (let i = 0; i < samples.length; i++) {
      const sm = samples[i];
      const isOuter = (side === 1 && sm.curvature > 0.004) || (side === -1 && sm.curvature < -0.004);
      const isHigh = sm.pos.y - minY > 18;
      // Leave small openings at junctions on that side
      const nearJunction = junctions.some((j) => Math.abs(j.s - sm.s) < 16);
      const needsRail = !nearJunction && (isOuter || isHigh || i < 12 || i > samples.length - 12);
      if (needsRail && spanStart === -1) {
        spanStart = i;
      } else if (!needsRail && spanStart !== -1) {
        if (i - spanStart >= 3) guardrails.push({ side, startIdx: spanStart, endIdx: i - 1 });
        spanStart = -1;
      }
    }
    if (spanStart !== -1 && samples.length - 1 - spanStart >= 3) {
      guardrails.push({ side, startIdx: spanStart, endIdx: samples.length - 1 });
    }
  }

  // 12. Real DEM terrain heightfield grid around the entire road corridor
  let bMinX = Infinity, bMaxX = -Infinity, bMinZ = Infinity, bMaxZ = -Infinity;
  for (const sm of samples) {
    if (sm.pos.x < bMinX) bMinX = sm.pos.x;
    if (sm.pos.x > bMaxX) bMaxX = sm.pos.x;
    if (sm.pos.z < bMinZ) bMinZ = sm.pos.z;
    if (sm.pos.z > bMaxZ) bMaxZ = sm.pos.z;
  }
  const pad = cfg.terrainCorridorHalfM;
  const cellSize = cfg.terrainCellSizeM;
  const minX = Math.floor((bMinX - pad) / cellSize) * cellSize;
  const minZ = Math.floor((bMinZ - pad) / cellSize) * cellSize;
  const cols = Math.ceil((bMaxX + pad - minX) / cellSize) + 1;
  const rows = Math.ceil((bMaxZ + pad - minZ) / cellSize) + 1;
  const heights = new Array<number>(rows * cols);

  for (let r = 0; r < rows; r++) {
    const wz = minZ + r * cellSize;
    for (let c = 0; c < cols; c++) {
      const wx = minX + c * cellSize;
      const geo = enuToGeo(wx + startX, wz + startZ, cfg.origin.lat, cfg.origin.lon);
      let h = sampleDemBilinear(dem, geo.lat, geo.lon) - elevationBaseM;

      // Carve terrain smoothly under the road bed so grass/rock NEVER pokes through asphalt!
      const nearest = findNearestSampleIdx(wx, wz);
      const sm = samples[nearest.idx];
      const hw = sm.width * 0.5 + sm.shoulderWidth;
      const clearance = Math.abs(nearest.dist);
      if (clearance < hw + 28) {
        const roadYAtLat = sm.pos.y + Math.max(-hw, Math.min(hw, nearest.lat)) * (sm.right.y / Math.max(0.1, Math.hypot(sm.right.x, sm.right.z))) - 0.55;
        if (clearance <= hw + 3) {
          h = Math.min(h, roadYAtLat - 0.45);
          // Also lift deep cuts slightly so embankment meets road shoulder nicely
          h = h * 0.15 + (roadYAtLat - 0.75) * 0.85;
        } else {
          const t = (clearance - (hw + 3)) / 25;
          const smoothT = t * t * (3 - 2 * t);
          h = (roadYAtLat - 0.75) * (1 - smoothT) + h * smoothT;
        }
      }
      heights[r * cols + c] = Number(h.toFixed(2));
    }
  }

  const terrain: TerrainGridData = { minX, minZ, cellSize, cols, rows, heights };

  // Bilinear terrain height sampler for grounded vegetation & rocks
  const sampleTerrainY = (x: number, z: number): number => {
    const fx = Math.max(0, Math.min(cols - 1.0001, (x - minX) / cellSize));
    const fz = Math.max(0, Math.min(rows - 1.0001, (z - minZ) / cellSize));
    const c0 = Math.floor(fx);
    const r0 = Math.floor(fz);
    const tx = fx - c0;
    const tz = fz - r0;
    const h00 = heights[r0 * cols + c0];
    const h10 = heights[r0 * cols + c0 + 1];
    const h01 = heights[(r0 + 1) * cols + c0];
    const h11 = heights[(r0 + 1) * cols + c0 + 1];
    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    return h0 + (h1 - h0) * tz;
  };

  // 13. Scatter trees & rocks strictly grounded on the real DEM terrain
  const rng = createRng(50644);
  const trees: PropScatterItem[] = [];
  const rocks: PropScatterItem[] = [];
  const chunkCountApprox = Math.max(1, Math.ceil(totalLength / cfg.chunkLengthM));

  for (let i = 0; i < samples.length; i += 2) {
    const sm = samples[i];
    const chunkIdx = Math.min(chunkCountApprox - 1, Math.floor(sm.s / cfg.chunkLengthM));
    const minClear = sm.width * 0.5 + sm.shoulderWidth + 6.0;

    // 2 trees per 12 m segment
    for (let k = 0; k < 2; k++) {
      const side = rng() > 0.48 ? 1 : -1;
      const dist = minClear + rng() * 58;
      const tx = sm.pos.x + sm.right.x * side * dist + (rng() - 0.5) * 6;
      const tz = sm.pos.z + sm.right.z * side * dist + (rng() - 0.5) * 6;
      const check = findNearestSampleIdx(tx, tz);
      if (check.dist < minClear) continue;
      // Avoid placing trees inside side-road stubs
      const inStub = junctions.some((j) =>
        j.stubs.some((st) => st.points.some((p) => Math.hypot(p.x - tx, p.z - tz) < st.width + 4)),
      );
      if (inStub) continue;
      const ty = sampleTerrainY(tx, tz) - 0.35;
      trees.push({
        x: Number(tx.toFixed(1)),
        y: Number(ty.toFixed(1)),
        z: Number(tz.toFixed(1)),
        scale: Number((0.78 + rng() * 0.65).toFixed(2)),
        rotY: Number((rng() * Math.PI * 2).toFixed(2)),
        variant: rng() > 0.68 ? 1 : 0, // 0=Siberian pine/spruce, 1=Altai golden larch
        tint: Number(rng().toFixed(2)),
        chunkIndex: chunkIdx,
      });
    }

    // Scattered rocks/boulders along shale cuts
    if (rng() > 0.35) {
      const side = rng() > 0.32 ? -1 : 1;
      const dist = minClear + 2 + rng() * 44;
      const rx = sm.pos.x + sm.right.x * side * dist + (rng() - 0.5) * 5;
      const rz = sm.pos.z + sm.right.z * side * dist + (rng() - 0.5) * 5;
      const check = findNearestSampleIdx(rx, rz);
      if (check.dist < minClear) continue;
      const ry = sampleTerrainY(rx, rz) - 0.5;
      rocks.push({
        x: Number(rx.toFixed(1)),
        y: Number(ry.toFixed(1)),
        z: Number(rz.toFixed(1)),
        scale: Number((0.7 + rng() * 1.9).toFixed(2)),
        rotY: Number((rng() * Math.PI * 2).toFixed(2)),
        variant: Math.floor(rng() * 3),
        tint: Number(rng().toFixed(2)),
        chunkIndex: chunkIdx,
      });
    }
  }

  // Verify road cross-section collider triangle count
  const collider = buildRoadCollider(samples, cfg.crossSlope, (si) =>
    Math.min(chunkCountApprox - 1, Math.floor(samples[si].s / cfg.chunkLengthM)),
  );
  // Sanity-check zero NaN in cross-sections
  for (const sm of samples) {
    const cs = computeRoadCrossSection(sm, cfg.crossSlope);
    for (const p of cs.points) {
      if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !Number.isFinite(p.z)) {
        throw new Error(`Non-finite road vertex at s=${sm.s}`);
      }
    }
  }

  return {
    samples,
    totalLength,
    minY,
    maxY,
    elevationBaseM,
    driftZones,
    junctions,
    signs,
    guardrails,
    terrain,
    trees,
    rocks,
    controlPoints,
    colliderTriCount: collider.triangles.length,
    avgWidthMeters: Number((sumWidth / samples.length).toFixed(2)),
    maxGradePercent: Number((maxGrade * 100).toFixed(1)),
    maxBankDeg: Number(((maxBankRad * 180) / Math.PI).toFixed(1)),
  };
}
