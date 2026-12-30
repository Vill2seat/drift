import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { DemGridRaw, LocationPipelineConfig, OsmNodeRaw, OsmSnapshot, OsmWayRaw, WorldSnapshotBundle } from './types.ts';

/**
 * Checks whether local OSM2World CLI is available for optional building/feature enrichment.
 */
export function detectOsm2WorldBinary(): string | null {
  try {
    const out = execSync('which osm2world 2>/dev/null || true', { encoding: 'utf8' }).trim();
    return out.length > 0 ? out : null;
  } catch {
    return null;
  }
}

/**
 * Live Overpass API fetcher for real OpenStreetMap road ways & intersecting side roads.
 */
export async function fetchOverpassOsm(cfg: LocationPipelineConfig): Promise<OsmSnapshot> {
  const { south, west, north, east } = cfg.bbox;
  const query = `[out:json][timeout:30];(way["highway"~"trunk|primary|secondary|tertiary|unclassified|service"](${south},${west},${north},${east}););(._;>;);out body;`;
  const endpoint = process.env.OVERPASS_API_URL || 'https://overpass-api.de/api/interpreter';
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': 'StreetDriftOnline-WorldPipeline/1.0',
    },
    body: `data=${encodeURIComponent(query)}`,
  });
  if (!res.ok) {
    throw new Error(`Overpass API HTTP ${res.status}: ${await res.text()}`);
  }
  const data = (await res.json()) as {
    elements: Array<
      | { type: 'node'; id: number; lat: number; lon: number; tags?: Record<string, string> }
      | { type: 'way'; id: number; nodes: number[]; tags?: Record<string, string> }
    >;
  };

  const nodes: OsmNodeRaw[] = [];
  const ways: OsmWayRaw[] = [];
  for (const el of data.elements) {
    if (el.type === 'node') {
      nodes.push({ id: el.id, lat: el.lat, lon: el.lon, tags: el.tags });
    } else if (el.type === 'way' && el.nodes.length >= 2) {
      ways.push({
        id: el.id,
        nodes: el.nodes,
        tags: el.tags ?? {},
        role:
          el.tags?.ref?.includes('Р-256') ||
          el.tags?.ref?.includes('R-256') ||
          el.tags?.highway === 'trunk' ||
          el.tags?.highway === 'primary'
            ? 'main'
            : 'junction',
      });
    }
  }
  if (ways.length === 0) {
    throw new Error(`Overpass API returned 0 road ways for bbox ${south},${west},${north},${east}`);
  }
  return {
    fetchedAt: new Date().toISOString(),
    source: 'overpass_api',
    bbox: cfg.bbox,
    nodes,
    ways,
  };
}

/**
 * Minimal ASCII ArcGrid (.asc) parser for OpenTopography Copernicus DEM GLO-30 responses.
 */
function parseArcAsciiGrid(text: string, fallbackBbox: LocationPipelineConfig['bbox']): DemGridRaw {
  const lines = text.trim().split(/\r?\n/);
  let cols = 0;
  let rows = 0;
  let xll = fallbackBbox.west;
  let yll = fallbackBbox.south;
  let cellsize = 0.000277778;
  let nodata = -9999;
  let dataStart = 0;

  for (let i = 0; i < Math.min(10, lines.length); i++) {
    const parts = lines[i].trim().split(/\s+/);
    const key = parts[0].toLowerCase();
    const val = Number(parts[1]);
    if (key === 'ncols') cols = Math.round(val);
    else if (key === 'nrows') rows = Math.round(val);
    else if (key === 'xllcorner' || key === 'xllcenter') xll = val;
    else if (key === 'yllcorner' || key === 'yllcenter') yll = val;
    else if (key === 'cellsize') cellsize = val;
    else if (key === 'nodata_value') nodata = val;
    else {
      dataStart = i;
      break;
    }
  }

  const rawRows: number[][] = [];
  for (let i = dataStart; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    rawRows.push(
      line.split(/\s+/).map((tok) => {
        const v = Number(tok);
        return Number.isFinite(v) && v !== nodata ? v : NaN;
      }),
    );
  }
  rows = rawRows.length || rows;
  cols = rawRows[0]?.length || cols;

  // ArcGrid starts at north (top row); convert to row 0 = south
  const elevations = new Array<number>(rows * cols).fill(0);
  let lastValid = 0;
  for (let r = 0; r < rows; r++) {
    const src = rawRows[rows - 1 - r];
    for (let c = 0; c < cols; c++) {
      const v = src[c];
      if (Number.isFinite(v)) {
        elevations[r * cols + c] = v;
        lastValid = v;
      } else {
        elevations[r * cols + c] = lastValid;
      }
    }
  }

  return {
    fetchedAt: new Date().toISOString(),
    source: 'opentopography_cop30',
    dataset: 'COP30 (Copernicus DEM GLO-30)',
    resolutionMeters: 30,
    south: yll,
    west: xll,
    north: yll + rows * cellsize,
    east: xll + cols * cellsize,
    rows,
    cols,
    elevations,
  };
}

/**
 * Live Copernicus DEM GLO-30 fetcher via OpenTopography REST API.
 * Requires OPENTOPOGRAPHY_API_KEY env var (never hardcoded).
 */
export async function fetchOpenTopographyCop30(cfg: LocationPipelineConfig): Promise<DemGridRaw> {
  const apiKey = process.env.OPENTOPOGRAPHY_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('OPENTOPOGRAPHY_API_KEY is not set; cannot fetch live COP30 DEM.');
  }
  const { south, west, north, east } = cfg.bbox;
  const url =
    `https://portal.opentopography.org/API/globaldem?demtype=COP30` +
    `&south=${south}&north=${north}&west=${west}&east=${east}` +
    `&outputFormat=AAIGrid&API_Key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'StreetDriftOnline-WorldPipeline/1.0' },
  });
  if (!res.ok) {
    throw new Error(`OpenTopography COP30 HTTP ${res.status}: ${await res.text()}`);
  }
  const body = await res.text();
  return parseArcAsciiGrid(body, cfg.bbox);
}

/**
 * Loads cached offline snapshot or fetches live OSM+DEM when --live is passed.
 */
export async function loadWorldSnapshot(
  cfg: LocationPipelineConfig,
  options: { live?: boolean; writeCache?: boolean } = {},
): Promise<{ bundle: WorldSnapshotBundle; mode: 'cached_snapshot' | 'live_api'; osm2world: string | null }> {
  const osm2world = detectOsm2WorldBinary();
  const absSnapshot = path.resolve(cfg.snapshotPath);

  if (options.live) {
    try {
      const osm = await fetchOverpassOsm(cfg);
      const dem = await fetchOpenTopographyCop30(cfg);
      const bundle: WorldSnapshotBundle = {
        locationId: cfg.id,
        description: `Live Overpass API + OpenTopography COP30 snapshot for ${cfg.name}`,
        osm,
        dem,
      };
      if (options.writeCache) {
        fs.mkdirSync(path.dirname(absSnapshot), { recursive: true });
        fs.writeFileSync(absSnapshot, JSON.stringify(bundle, null, 2), 'utf8');
      }
      return { bundle, mode: 'live_api', osm2world };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!fs.existsSync(absSnapshot)) {
        throw new Error(`Live fetch failed and no cached snapshot exists at ${cfg.snapshotPath}: ${msg}`);
      }
      console.warn(`[worldPipeline] Live fetch unavailable (${msg}); falling back to cached snapshot.`);
    }
  }

  if (!fs.existsSync(absSnapshot)) {
    throw new Error(`Snapshot file not found: ${absSnapshot}`);
  }
  const raw = JSON.parse(fs.readFileSync(absSnapshot, 'utf8')) as WorldSnapshotBundle;
  return { bundle: raw, mode: 'cached_snapshot', osm2world };
}
