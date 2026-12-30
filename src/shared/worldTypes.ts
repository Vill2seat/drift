import type { DriftZoneDef, TrackSample, Vec3 } from './types.ts';

export type LocationId = 'chuysky_tract' | 'hakone_touge' | 'kamchatka_pass' | 'pacific_coast';

export interface GeoCoord {
  lat: number;
  lon: number;
  ele?: number;
}

export interface AttributionEntry {
  source: string;
  license: string;
  requiredText: string;
  url?: string;
}

export interface JunctionStub {
  osmWayId: number;
  name?: string;
  highway: string;
  width: number;
  /** Local ENU points starting at the junction node on the main road */
  points: Vec3[];
}

export interface JunctionDef {
  id: string;
  osmNodeId: number;
  s: number;
  pos: Vec3;
  name?: string;
  kind: 't_junction' | 'pullout' | 'viewpoint' | 'crossroad';
  angleDeg: number;
  stubs: JunctionStub[];
}

export type RoadSignKind =
  | 'curve_left'
  | 'curve_right'
  | 'hairpin_left'
  | 'hairpin_right'
  | 'steep_climb'
  | 'steep_descent'
  | 'intersection'
  | 'pass_summit'
  | 'speed_limit'
  | 'chevron';

export interface RoadSignDef {
  id: string;
  s: number;
  kind: RoadSignKind;
  side: -1 | 1;
  pos: Vec3;
  yaw: number;
  value?: number; // e.g., grade %, speed km/h, elevation m
  label?: string;
}

export interface GuardrailSpan {
  side: -1 | 1;
  startIdx: number;
  endIdx: number;
}

export interface ChunkAABB {
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
}

export interface TrackChunkMeta {
  id: string;
  index: number;
  startIdx: number;
  endIdx: number;
  startS: number;
  endS: number;
  lengthMeters: number;
  center: Vec3;
  bounds: ChunkAABB;
  glbFile: string;
  colliderTriCount: number;
  signCount: number;
  junctionCount: number;
}

export interface PropScatterItem {
  x: number;
  y: number;
  z: number;
  scale: number;
  rotY: number;
  variant: number;
  tint: number; // 0..1 seed
  chunkIndex: number;
}

export interface TerrainGridData {
  minX: number;
  minZ: number;
  cellSize: number;
  cols: number;
  rows: number;
  /** Row-major heights relative to local ENU origin (meters) */
  heights: number[];
}

export interface RoadCrossSectionVertex {
  pos: Vec3;
  surface: 'asphalt' | 'shoulder';
  u: number;
  v: number;
}

export interface GeneratedWorldStats {
  sourceMode: 'cached_snapshot' | 'live_api';
  originGeo: GeoCoord;
  elevationBaseM: number; // real sea-level elevation corresponding to local y=0
  lengthMeters: number;
  minElevationM: number;
  maxElevationM: number;
  elevationGainM: number;
  maxGradePercent: number;
  maxBankDeg: number;
  crossSlopePercent: number;
  avgWidthMeters: number;
  chunkCount: number;
  junctionCount: number;
  signCount: number;
  colliderTriCount: number;
  roadMeshTriCount: number;
  terrainTriCount: number;
  guardrailSpanCount: number;
  treeCount: number;
  rockCount: number;
}

export interface GeneratedWorldData {
  locationId: LocationId;
  name: string;
  region: string;
  roadRef: string;
  stats: GeneratedWorldStats;
  /** Crown/cross-slope grade per side (e.g. 0.02 = 2% drainage drop from centerline to edge) */
  crossSlope: number;
  chunks: TrackChunkMeta[];
  junctions: JunctionDef[];
  signs: RoadSignDef[];
  guardrails: GuardrailSpan[];
  terrain: TerrainGridData;
  trees: PropScatterItem[];
  rocks: PropScatterItem[];
  attribution: AttributionEntry[];
}

export interface WorldPackageManifest {
  version: string;
  generatedAt: string;
  locationId: LocationId;
  name: string;
  region: string;
  roadRef: string;
  stats: GeneratedWorldStats;
  fullGlbFile: string;
  chunks: TrackChunkMeta[];
  driftZones: DriftZoneDef[];
  junctions: Array<{
    id: string;
    s: number;
    kind: JunctionDef['kind'];
    name?: string;
    angleDeg: number;
  }>;
  signs: Array<{
    id: string;
    s: number;
    kind: RoadSignKind;
    value?: number;
    label?: string;
  }>;
  attribution: AttributionEntry[];
}

export interface WorldSampleBuilderOptions {
  samples: TrackSample[];
  crossSlope: number;
}
