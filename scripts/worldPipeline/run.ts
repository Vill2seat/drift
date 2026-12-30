import fs from 'node:fs';
import path from 'node:path';
import type { LocationId, WorldPackageManifest } from '../../src/shared/worldTypes.ts';
import { buildStreamingChunks, WORLD_GLB_MATERIALS } from './chunker.ts';
import { processOsmDemToWorld } from './geometry.ts';
import { writeGlbBuffer, type GlbPrimitiveInput } from './glbWriter.ts';
import { LOCATION_CONFIGS } from './locations.ts';
import { loadWorldSnapshot } from './sources.ts';

function parseArgs(): { location: LocationId; live: boolean; writeCache: boolean } {
  const args = process.argv.slice(2);
  let location: LocationId = 'chuysky_tract';
  let live = false;
  let writeCache = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--location' && args[i + 1]) {
      location = args[i + 1] as LocationId;
      i++;
    } else if (args[i] === '--live') {
      live = true;
    } else if (args[i] === '--write-cache') {
      writeCache = true;
    }
  }
  return { location, live, writeCache };
}

function buildAttributionMarkdown(manifest: WorldPackageManifest): string {
  const lines = [
    `# Data Licenses & Attribution — ${manifest.name}`,
    '',
    `- **Road Reference**: ${manifest.roadRef}`,
    `- **Region**: ${manifest.region}`,
    `- **Origin Coordinate**: ${manifest.stats.originGeo.lat}° N, ${manifest.stats.originGeo.lon}° E`,
    `- **Source Mode**: \`${manifest.stats.sourceMode}\``,
    `- **Length**: ${(manifest.stats.lengthMeters / 1000).toFixed(2)} km`,
    `- **Elevation Range**: ${manifest.stats.minElevationM} m – ${manifest.stats.maxElevationM} m`,
    '',
    '## Required Attribution',
    '',
  ];
  for (const attr of manifest.attribution) {
    lines.push(`- **${attr.source}** (${attr.license}): ${attr.requiredText}${attr.url ? ` — ${attr.url}` : ''}`);
  }
  lines.push('');
  return lines.join('\n');
}

function roundNum(v: number, digits = 3): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

async function main() {
  const { location, live, writeCache } = parseArgs();
  const cfg = LOCATION_CONFIGS[location];
  if (!cfg) {
    throw new Error(`Unknown location "${location}". Valid: ${Object.keys(LOCATION_CONFIGS).join(', ')}`);
  }

  console.log(`[worldPipeline] Building "${cfg.name}" (${cfg.id})...`);
  const { bundle, mode, osm2world } = await loadWorldSnapshot(cfg, { live, writeCache });
  console.log(
    `[worldPipeline] Source mode: ${mode} | OSM nodes=${bundle.osm.nodes.length}, ways=${bundle.osm.ways.length} | DEM=${bundle.dem.cols}x${bundle.dem.rows} (${bundle.dem.dataset}) | OSM2World=${osm2world ?? 'not installed (using built-in TS extractor)'}`,
  );

  const world = processOsmDemToWorld(bundle, cfg);
  const chunks = buildStreamingChunks(world.samples, world.guardrails, world.junctions, world.signs, cfg);

  const outDir = path.resolve(cfg.outputDir);
  const chunksDir = path.join(outDir, 'chunks');
  fs.mkdirSync(chunksDir, { recursive: true });

  // Write per-chunk GLB + metadata JSON
  const allPrimitives: GlbPrimitiveInput[] = [];
  let totalChunkGlbBytes = 0;

  for (const chunk of chunks) {
    const glb = writeGlbBuffer(chunk.primitives, WORLD_GLB_MATERIALS, {
      locationId: cfg.id,
      chunkId: chunk.meta.id,
      attribution: cfg.attribution.map((a) => a.requiredText),
    });
    fs.writeFileSync(path.join(outDir, chunk.meta.glbFile), glb);
    fs.writeFileSync(
      path.join(chunksDir, `${chunk.meta.id}.json`),
      JSON.stringify(
        {
          meta: chunk.meta,
          signs: world.signs.filter((s) => s.s >= chunk.meta.startS && s.s <= chunk.meta.endS),
          junctions: world.junctions.filter((j) => j.s >= chunk.meta.startS && j.s <= chunk.meta.endS),
        },
        null,
        2,
      ),
      'utf8',
    );
    totalChunkGlbBytes += glb.byteLength;
    allPrimitives.push(...chunk.primitives);
  }

  // Write combined full-track GLB
  const fullGlbFile = `${cfg.id}_full.glb`;
  const fullGlb = writeGlbBuffer(allPrimitives, WORLD_GLB_MATERIALS, {
    locationId: cfg.id,
    name: cfg.name,
    roadRef: cfg.roadRef,
    attribution: cfg.attribution.map((a) => a.requiredText),
  });
  fs.writeFileSync(path.join(outDir, fullGlbFile), fullGlb);

  const terrainTriCount = (world.terrain.rows - 1) * (world.terrain.cols - 1) * 2;
  const manifest: WorldPackageManifest = {
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    locationId: cfg.id,
    name: cfg.name,
    region: cfg.region,
    roadRef: cfg.roadRef,
    stats: {
      sourceMode: mode,
      originGeo: cfg.origin,
      elevationBaseM: world.elevationBaseM,
      lengthMeters: Math.round(world.totalLength),
      minElevationM: Math.round(world.minY + world.elevationBaseM),
      maxElevationM: Math.round(world.maxY + world.elevationBaseM),
      elevationGainM: Math.round(world.maxY - world.minY),
      maxGradePercent: world.maxGradePercent,
      maxBankDeg: world.maxBankDeg,
      crossSlopePercent: Number((cfg.crossSlope * 100).toFixed(1)),
      avgWidthMeters: world.avgWidthMeters,
      chunkCount: chunks.length,
      junctionCount: world.junctions.length,
      signCount: world.signs.length,
      colliderTriCount: world.colliderTriCount,
      roadMeshTriCount: world.colliderTriCount,
      terrainTriCount,
      guardrailSpanCount: world.guardrails.length,
      treeCount: world.trees.length,
      rockCount: world.rocks.length,
    },
    fullGlbFile,
    chunks: chunks.map((c) => c.meta),
    driftZones: world.driftZones,
    junctions: world.junctions.map((j) => ({
      id: j.id,
      s: j.s,
      kind: j.kind,
      name: j.name,
      angleDeg: j.angleDeg,
    })),
    signs: world.signs.map((s) => ({
      id: s.id,
      s: s.s,
      kind: s.kind,
      value: s.value,
      label: s.label,
    })),
    attribution: cfg.attribution,
  };

  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  fs.writeFileSync(path.join(outDir, 'ATTRIBUTION.md'), buildAttributionMarkdown(manifest), 'utf8');

  // Write synchronous generated TypeScript module for instant browser boot (no fetch delay!)
  const compactSamples = world.samples.map((sm) => ({
    s: roundNum(sm.s, 2),
    t: roundNum(sm.t, 5),
    pos: { x: roundNum(sm.pos.x, 2), y: roundNum(sm.pos.y, 2), z: roundNum(sm.pos.z, 2) },
    tangent: { x: roundNum(sm.tangent.x, 4), y: roundNum(sm.tangent.y, 4), z: roundNum(sm.tangent.z, 4) },
    right: { x: roundNum(sm.right.x, 4), y: roundNum(sm.right.y, 4), z: roundNum(sm.right.z, 4) },
    up: { x: roundNum(sm.up.x, 4), y: roundNum(sm.up.y, 4), z: roundNum(sm.up.z, 4) },
    width: roundNum(sm.width, 2),
    shoulderWidth: roundNum(sm.shoulderWidth, 2),
    curvature: roundNum(sm.curvature, 5),
    slope: roundNum(sm.slope, 4),
    bank: roundNum(sm.bank, 4),
  }));

  const genData = {
    locationId: cfg.id,
    name: cfg.name,
    region: cfg.region,
    roadRef: cfg.roadRef,
    stats: manifest.stats,
    crossSlope: cfg.crossSlope,
    totalLength: roundNum(world.totalLength, 2),
    minY: roundNum(world.minY, 2),
    maxY: roundNum(world.maxY, 2),
    driftZones: world.driftZones,
    chunks: chunks.map((c) => c.meta),
    junctions: world.junctions,
    signs: world.signs,
    guardrails: world.guardrails,
    terrain: world.terrain,
    trees: world.trees,
    rocks: world.rocks,
    attribution: cfg.attribution,
    samples: compactSamples,
  };

  const tsContent = [
    '/* AUTO-GENERATED by scripts/worldPipeline/run.ts — DO NOT EDIT MANUALLY */',
    "import type { DriftZoneDef, TrackSample } from '../../types.ts';",
    "import type { GeneratedWorldData } from '../../worldTypes.ts';",
    '',
    'export interface GeneratedTrackBundle {',
    '  samples: TrackSample[];',
    '  totalLength: number;',
    '  minY: number;',
    '  maxY: number;',
    '  driftZones: DriftZoneDef[];',
    '  world: GeneratedWorldData;',
    '}',
    '',
    `const RAW = ${JSON.stringify(genData)} as const;`,
    '',
    `export const ${cfg.id.toUpperCase()}_GENERATED: GeneratedTrackBundle = {`,
    '  samples: RAW.samples as unknown as TrackSample[],',
    '  totalLength: RAW.totalLength,',
    '  minY: RAW.minY,',
    '  maxY: RAW.maxY,',
    '  driftZones: RAW.driftZones as unknown as DriftZoneDef[],',
    '  world: {',
    '    locationId: RAW.locationId,',
    '    name: RAW.name,',
    '    region: RAW.region,',
    '    roadRef: RAW.roadRef,',
    '    stats: RAW.stats as unknown as GeneratedWorldData["stats"],',
    '    crossSlope: RAW.crossSlope,',
    '    chunks: RAW.chunks as unknown as GeneratedWorldData["chunks"],',
    '    junctions: RAW.junctions as unknown as GeneratedWorldData["junctions"],',
    '    signs: RAW.signs as unknown as GeneratedWorldData["signs"],',
    '    guardrails: RAW.guardrails as unknown as GeneratedWorldData["guardrails"],',
    '    terrain: RAW.terrain as unknown as GeneratedWorldData["terrain"],',
    '    trees: RAW.trees as unknown as GeneratedWorldData["trees"],',
    '    rocks: RAW.rocks as unknown as GeneratedWorldData["rocks"],',
    '    attribution: RAW.attribution as unknown as GeneratedWorldData["attribution"],',
    '  },',
    '};',
    '',
  ].join('\n');

  const absTsPath = path.resolve(cfg.generatedTsPath);
  fs.mkdirSync(path.dirname(absTsPath), { recursive: true });
  fs.writeFileSync(absTsPath, tsContent, 'utf8');

  console.log(`[worldPipeline] SUCCESS: ${cfg.name}`);
  console.log(`  Length:       ${(world.totalLength / 1000).toFixed(2)} km (${world.samples.length} samples)`);
  console.log(`  Elevation:    ${manifest.stats.minElevationM} m – ${manifest.stats.maxElevationM} m (gain ${manifest.stats.elevationGainM} m)`);
  console.log(`  Max grade:    ${manifest.stats.maxGradePercent}% | Max bank: ${manifest.stats.maxBankDeg}° | Cross-slope: ${manifest.stats.crossSlopePercent}%`);
  console.log(`  Avg width:    ${manifest.stats.avgWidthMeters} m (+ ${cfg.defaultShoulderWidthM} m shoulders)`);
  console.log(`  Chunks:       ${chunks.length} (${(totalChunkGlbBytes / 1024).toFixed(1)} KB total chunk GLBs)`);
  console.log(`  Full GLB:     ${(fullGlb.byteLength / 1024).toFixed(1)} KB -> ${cfg.outputDir}/${fullGlbFile}`);
  console.log(`  Colliders:    ${world.colliderTriCount} road/shoulder tris | Terrain: ${terrainTriCount} tris`);
  console.log(`  Features:     ${world.junctions.length} junctions | ${world.signs.length} signs | ${world.guardrails.length} guardrails | ${world.driftZones.length} drift zones`);
  console.log(`  Props:        ${world.trees.length} trees | ${world.rocks.length} rocks`);
}

main().catch((err) => {
  console.error('[worldPipeline] FAILED:', err);
  process.exit(1);
});
