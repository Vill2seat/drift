import type { AttributionEntry, GeoCoord, LocationId } from '../../src/shared/worldTypes.ts';

export interface OsmNodeRaw {
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

export interface OsmWayRaw {
  id: number;
  nodes: number[];
  tags: Record<string, string>;
  role?: 'main' | 'junction';
}

export interface OsmSnapshot {
  fetchedAt: string;
  source: 'cached_snapshot' | 'overpass_api';
  bbox: { south: number; west: number; north: number; east: number };
  nodes: OsmNodeRaw[];
  ways: OsmWayRaw[];
}

export interface DemGridRaw {
  fetchedAt: string;
  source: 'cached_snapshot' | 'opentopography_cop30' | 'opentopodata_srtm';
  dataset: string;
  resolutionMeters: number;
  south: number;
  west: number;
  north: number;
  east: number;
  rows: number;
  cols: number;
  /** Row-major elevations in meters above sea level (row 0 = south, row rows-1 = north) */
  elevations: number[];
}

export interface WorldSnapshotBundle {
  locationId: LocationId;
  description: string;
  osm: OsmSnapshot;
  dem: DemGridRaw;
}

export interface LocationPipelineConfig {
  id: LocationId;
  name: string;
  region: string;
  roadRef: string;
  /** Real-world anchor coordinate used for ENU projection origin */
  origin: GeoCoord;
  bbox: { south: number; west: number; north: number; east: number };
  snapshotPath: string;
  outputDir: string;
  generatedTsPath: string;
  sampleSpacingM: number;
  chunkLengthM: number;
  minRoadWidthM: number;
  maxRoadWidthM: number;
  defaultShoulderWidthM: number;
  /** Drainage crown cross-slope (0.02 = 2%) */
  crossSlope: number;
  /** Maximum banking/superelevation in radians */
  maxBankRad: number;
  /** Maximum allowed smoothed longitudinal grade (0.12 = 12%) */
  maxGrade: number;
  terrainCellSizeM: number;
  terrainCorridorHalfM: number;
  attribution: AttributionEntry[];
  summitLabel?: string;
}
