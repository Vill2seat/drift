import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { VehicleController } from '../src/game/VehicleController.ts';
import { sampleRoadColliderSurface } from '../src/shared/roadCollider.ts';
import { getTrackDataById } from '../src/shared/tracks/allTracks.ts';
import { FULL_VEHICLE_CATALOG } from '../src/shared/vehicles/index.ts';
import type { WorldPackageManifest } from '../src/shared/worldTypes.ts';

function validateGlbFile(filePath: string): { byteLength: number; meshes: number; accessors: number; primitives: number } {
  assert.ok(fs.existsSync(filePath), `GLB file missing: ${filePath}`);
  const buf = fs.readFileSync(filePath);
  assert.ok(buf.byteLength >= 28, `GLB too small: ${filePath}`);
  const magic = buf.readUInt32LE(0);
  const version = buf.readUInt32LE(4);
  const declaredLen = buf.readUInt32LE(8);
  assert.equal(magic, 0x46546c67, `Invalid glTF magic in ${filePath}`);
  assert.equal(version, 2, `Expected glTF v2 in ${filePath}`);
  assert.equal(declaredLen, buf.byteLength, `GLB byteLength mismatch in ${filePath}`);

  const jsonChunkLen = buf.readUInt32LE(12);
  const jsonChunkType = buf.readUInt32LE(16);
  assert.equal(jsonChunkType, 0x4e4f534a, `First chunk must be JSON in ${filePath}`);
  const jsonStr = buf.subarray(20, 20 + jsonChunkLen).toString('utf8');
  const gltf = JSON.parse(jsonStr) as {
    asset: { version: string };
    meshes: Array<{ primitives: unknown[] }>;
    accessors: Array<{ count: number; min?: number[]; max?: number[] }>;
    buffers: Array<{ byteLength: number }>;
  };
  assert.equal(gltf.asset.version, '2.0');
  assert.ok(gltf.meshes.length > 0, `GLB has 0 meshes: ${filePath}`);
  let primCount = 0;
  for (const m of gltf.meshes) primCount += m.primitives.length;
  for (const acc of gltf.accessors) {
    assert.ok(acc.count > 0);
    if (acc.min) for (const v of acc.min) assert.ok(Number.isFinite(v), `Non-finite accessor min in ${filePath}`);
    if (acc.max) for (const v of acc.max) assert.ok(Number.isFinite(v), `Non-finite accessor max in ${filePath}`);
  }
  const binHeaderOffset = 20 + jsonChunkLen;
  const binChunkLen = buf.readUInt32LE(binHeaderOffset);
  const binChunkType = buf.readUInt32LE(binHeaderOffset + 4);
  assert.equal(binChunkType, 0x004e4942, `Second chunk must be BIN in ${filePath}`);
  assert.ok(binChunkLen >= gltf.buffers[0].byteLength);
  return { byteLength: buf.byteLength, meshes: gltf.meshes.length, accessors: gltf.accessors.length, primitives: primCount };
}

function main() {
  const track = getTrackDataById('chuysky_tract');
  assert.ok(track.world, 'chuysky_tract must include generated world metadata');
  assert.ok(track.collider, 'chuysky_tract must include exact 3D triangle collider');

  const world = track.world;
  // 1. Track length & elevation checks (3–5 km target)
  assert.ok(track.totalLength >= 3000 && track.totalLength <= 5000, `Length ${track.totalLength} out of 3..5 km range`);
  assert.ok(world.stats.elevationGainM >= 80, `Elevation gain too flat: ${world.stats.elevationGainM} m`);
  assert.ok(world.stats.maxGradePercent >= 5 && world.stats.maxGradePercent <= 14, `Unexpected max grade: ${world.stats.maxGradePercent}%`);
  assert.ok(world.stats.maxBankDeg >= 3 && world.stats.maxBankDeg <= 10, `Unexpected max bank: ${world.stats.maxBankDeg}°`);
  assert.ok(world.crossSlope >= 0.01 && world.crossSlope <= 0.04, `Unexpected crossSlope: ${world.crossSlope}`);
  assert.ok(world.junctions.length >= 3, `Expected >= 3 junctions, got ${world.junctions.length}`);
  assert.ok(world.signs.length >= 10, `Expected >= 10 road signs, got ${world.signs.length}`);
  assert.ok(world.chunks.length >= 5, `Expected >= 5 streaming chunks, got ${world.chunks.length}`);
  assert.ok(world.attribution.length >= 4, 'Expected full source attribution entries');

  // 2. Continuity & zero NaN/Inf across spline + collider triangles
  let maxStepY = 0;
  for (let i = 0; i < track.samples.length; i++) {
    const sm = track.samples[i];
    for (const v of [sm.pos.x, sm.pos.y, sm.pos.z, sm.right.x, sm.right.y, sm.right.z, sm.bank, sm.slope, sm.width]) {
      assert.ok(Number.isFinite(v), `Non-finite track sample at ${i}`);
    }
    if (i > 0) {
      const dy = Math.abs(sm.pos.y - track.samples[i - 1].pos.y);
      if (dy > maxStepY) maxStepY = dy;
    }
  }
  assert.ok(maxStepY < 1.2, `Vertical step jump detected in spline: ${maxStepY} m`);

  // Sample 100 points across centerline & banked outer lanes -> verify exact 3D triangle hit
  let hitCount = 0;
  let crownDiffSum = 0;
  for (let i = 5; i < track.samples.length - 5; i += 7) {
    const sm = track.samples[i];
    const hitCenter = sampleRoadColliderSurface(track.collider, sm.pos.x, sm.pos.y, sm.pos.z);
    assert.ok(hitCenter && hitCenter.hit, `Missing road collider hit at sample ${i}`);
    assert.equal(hitCenter.surface, 'asphalt', `Centerline must hit asphalt at sample ${i}`);
    assert.ok(Math.abs(hitCenter.y - sm.pos.y) < 0.35, `Centerline height drift ${hitCenter.y - sm.pos.y}`);
    hitCount++;

    // Edge vs center crown check on straight sections
    if (Math.abs(sm.bank) < 0.005) {
      const edgeX = sm.pos.x + sm.right.x * (sm.width * 0.45);
      const edgeZ = sm.pos.z + sm.right.z * (sm.width * 0.45);
      const hitEdge = sampleRoadColliderSurface(track.collider, edgeX, sm.pos.y, edgeZ);
      if (hitEdge) crownDiffSum += hitCenter.y - hitEdge.y;
    }

    // Shoulder check
    const shX = sm.pos.x + sm.right.x * (sm.width * 0.5 + sm.shoulderWidth * 0.5);
    const shZ = sm.pos.z + sm.right.z * (sm.width * 0.5 + sm.shoulderWidth * 0.5);
    const hitSh = sampleRoadColliderSurface(track.collider, shX, sm.pos.y, shZ);
    assert.ok(hitSh && hitSh.surface === 'shoulder', `Expected shoulder hit at sample ${i}`);
  }
  assert.ok(hitCount > 80, `Too few collider test hits: ${hitCount}`);
  assert.ok(crownDiffSum > 0, 'Drainage crown must place centerline higher than edges on straights');

  // 3. Validate exported package manifest, attribution, full GLB, and every chunk GLB
  const outDir = path.resolve('public/tracks/chuysky_tract');
  const manifestPath = path.join(outDir, 'manifest.json');
  assert.ok(fs.existsSync(manifestPath), 'Missing manifest.json');
  assert.ok(fs.existsSync(path.join(outDir, 'ATTRIBUTION.md')), 'Missing ATTRIBUTION.md');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as WorldPackageManifest;
  assert.equal(manifest.chunks.length, world.chunks.length);
  const fullInfo = validateGlbFile(path.join(outDir, manifest.fullGlbFile));
  for (const ch of manifest.chunks) {
    validateGlbFile(path.join(outDir, ch.glbFile));
    assert.ok(ch.bounds.maxX > ch.bounds.minX && ch.bounds.maxZ > ch.bounds.minZ);
  }

  // 4. Streaming handoff verification (chunks cover 0..totalLength seamlessly)
  for (let i = 1; i < world.chunks.length; i++) {
    assert.equal(world.chunks[i].startIdx, world.chunks[i - 1].endIdx, `Chunk gap between ${i - 1} and ${i}`);
  }
  assert.equal(world.chunks[0].startIdx, 0);
  assert.equal(world.chunks[world.chunks.length - 1].endIdx, track.samples.length - 1);

  // 5. Vehicle physics test on REAL 3D collider geometry (JZX100 Tourer V driving climb & banked bend!)
  const spec = FULL_VEHICLE_CATALOG.find((v) => v.id.includes('jzx100')) ?? FULL_VEHICLE_CATALOG[0];
  const controller = new VehicleController(track, spec);
  const dt = 1 / 120;
  let maxErr = 0;
  let maxClimbY = -Infinity;
  let sawBankRoll = false;
  for (let step = 0; step < 120 * 24; step++) {
    const st = controller.state;
    const lookIdx = Math.min(track.samples.length - 1, st.trackIndex + 5);
    const tgt = track.samples[lookIdx];
    const dx = tgt.pos.x - st.x;
    const dz = tgt.pos.z - st.z;
    const desiredYaw = Math.atan2(-dx, -dz);
    let yawErr = desiredYaw - st.yaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    // Right-hand steer positive turns yaw negative (-sin(yaw), -cos(yaw))
    const steer = Math.max(-0.9, Math.min(0.9, -yawErr * 2.5));
    const throttle = st.speedKmh < 82 ? 0.65 : 0.25;
    controller.step(dt, { throttle, brake: 0, steer, handbrake: false });
    assert.ok(Number.isFinite(st.x) && Number.isFinite(st.y) && Number.isFinite(st.z), `NaN state at step ${step}`);
    if (st.y > maxClimbY) maxClimbY = st.y;
    if (Math.abs(st.roadRollRad) > 0.015) sawBankRoll = true;
    const h = sampleRoadColliderSurface(track.collider, st.x, st.y, st.z);
    if (h) {
      const err = Math.abs(st.y - h.y);
      if (err > maxErr) maxErr = err;
    }
  }
  assert.ok(maxErr < 0.005, `Car drifted off 3D collider mesh: maxErr=${maxErr.toFixed(4)} m`);
  assert.ok(maxClimbY > track.samples[0].pos.y + 12, `Car did not climb pass elevation (maxY=${maxClimbY.toFixed(2)}, startY=${track.samples[0].pos.y.toFixed(2)})`);
  assert.ok(sawBankRoll, 'Expected car chassis to roll onto banked mountain road surface');

  // Also explicitly test banking lateral roll & gravity on the steepest banked sample!
  const bankedSample = track.samples.reduce((best, s) => (Math.abs(s.bank) > Math.abs(best.bank) ? s : best), track.samples[0]);
  const bHit = sampleRoadColliderSurface(track.collider, bankedSample.pos.x, bankedSample.pos.y, bankedSample.pos.z);
  assert.ok(bHit && Math.abs(bHit.bank) > 0.05, 'Peak banked turn sample must be banked > 0.05 rad');
  const nLat = bHit.normal.x * bankedSample.right.x + bHit.normal.z * bankedSample.right.z;
  assert.ok(Math.abs(nLat) > 0.03, `Banked road normal must produce lateral gravity pull (nLat=${nLat.toFixed(4)})`);

  console.log('WORLD PIPELINE TEST PASSED');
  console.log(`  Track:        ${world.name} (${(track.totalLength / 1000).toFixed(2)} km, ${track.samples.length} samples)`);
  console.log(`  Elevation:    ${world.stats.minElevationM}–${world.stats.maxElevationM} m (gain ${world.stats.elevationGainM} m, maxGrade ${world.stats.maxGradePercent}%)`);
  console.log(`  Banking:      max ${world.stats.maxBankDeg}° | cross-slope ${world.stats.crossSlopePercent}% | crownΔ sum ${crownDiffSum.toFixed(2)} m`);
  console.log(`  GLB:          ${(fullInfo.byteLength / 1024).toFixed(1)} KB, ${fullInfo.meshes} meshes, ${world.chunks.length} valid chunk GLBs`);
  console.log(`  Collider:     ${track.collider.triangles.length} tris | max |carY - triY| = ${(maxErr * 1000).toFixed(3)} mm`);
  console.log(`  Car physics:  climbed to y=${maxClimbY.toFixed(1)} m | bank roll seen=${sawBankRoll} | bank gravity nLat=${nLat.toFixed(4)}`);
  console.log(`  Attribution:  ${world.attribution.map((a) => a.source).join(', ')}`);
}

main();
