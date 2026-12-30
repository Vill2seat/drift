import assert from 'node:assert/strict';
import http from 'node:http';
import { Client } from '@colyseus/sdk';
import { Server, WebSocketTransport } from 'colyseus';
import { ClientPrediction } from '../src/game/netcode/ClientPrediction.ts';
import { InterpolationBuffer } from '../src/game/netcode/InterpolationBuffer.ts';
import { VehicleController } from '../src/game/VehicleController.ts';
import { DriftRoom } from '../src/server/DriftRoom.ts';
import { MULTIPLAYER_CONSTANTS, validateNetInput } from '../src/shared/multiplayer/protocol.ts';
import type { DriftRoomState } from '../src/shared/multiplayer/schema.ts';
import { getTrackDataById } from '../src/shared/tracks/allTracks.ts';
import { FULL_VEHICLE_CATALOG } from '../src/shared/vehicles/index.ts';

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function startTestServer() {
  const httpServer = http.createServer();
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 2000,
      pingMaxRetries: 2,
    }),
  });
  gameServer
    .define(MULTIPLAYER_CONSTANTS.ROOM_NAME, DriftRoom)
    .filterBy(['mode', 'trackId', 'isPrivate']);

  await gameServer.listen(0, '127.0.0.1');
  const addr = httpServer.address();
  assert.ok(addr && typeof addr === 'object');
  const url = `http://127.0.0.1:${addr.port}`;
  return { gameServer, httpServer, url };
}

async function runSuite() {
  const { gameServer, url } = await startTestServer();
  const track = getTrackDataById('chuysky_tract');
  const spec = FULL_VEHICLE_CATALOG.find((v) => v.id.includes('jzx100')) ?? FULL_VEHICLE_CATALOG[0];

  try {
    // ---------------------------------------------------------
    // 1. TWO-PLAYER TEST ROOM (authoritative sync & convergence)
    // ---------------------------------------------------------
    const c1 = new Client(url);
    const c2 = new Client(url);
    const r1 = await c1.joinOrCreate<DriftRoomState>(MULTIPLAYER_CONSTANTS.ROOM_NAME, {
      mode: 'freeroam',
      trackId: 'chuysky_tract',
      maxPlayers: 2,
      displayName: 'DriverA',
      vehicleId: spec.id,
      paintHex: '#f59e0b',
    });
    const r2 = await c2.joinOrCreate<DriftRoomState>(MULTIPLAYER_CONSTANTS.ROOM_NAME, {
      mode: 'freeroam',
      trackId: 'chuysky_tract',
      maxPlayers: 2,
      displayName: 'DriverB',
      vehicleId: spec.id,
      paintHex: '#38bdf8',
    });
    r1.onMessage('joined_ack', () => {});
    r2.onMessage('joined_ack', () => {});
    r1.onMessage('net_warning', () => {});
    assert.equal(r1.roomId, r2.roomId, '2-player matchmaking must place both players in the same room');

    // Verify staggered non-overlapping spawn slots
    await sleep(160);
    const p1Init = r1.state.players.get(r1.sessionId)!;
    const p2Init = r1.state.players.get(r2.sessionId)!;
    assert.ok(p1Init && p2Init, 'Both players must exist in replicated state');
    const spawnDist = Math.hypot(p1Init.x - p2Init.x, p1Init.z - p2Init.z);
    assert.ok(spawnDist >= 3.0, `Cars overlapped at spawn: dist=${spawnDist.toFixed(2)}`);

    // Drive both cars forward with compact inputs at 30 Hz for ~2.1s (realistic standing launch)
    let seq1 = 1;
    let seq2 = 1;
    for (let i = 0; i < 65; i++) {
      r1.send('input', { seq: seq1++, dt: 1 / 30, throttle: 1.0, brake: 0, steer: 0, handbrake: false });
      r2.send('input', { seq: seq2++, dt: 1 / 30, throttle: 1.0, brake: 0, steer: i > 35 ? 0.45 : 0, handbrake: i > 52 });
      await sleep(33);
    }
    await sleep(180);

    // Check convergence: both clients see IDENTICAL authoritative positions for both cars!
    const r1Sees1 = r1.state.players.get(r1.sessionId)!;
    const r2Sees1 = r2.state.players.get(r1.sessionId)!;
    const r1Sees2 = r1.state.players.get(r2.sessionId)!;
    const r2Sees2 = r2.state.players.get(r2.sessionId)!;
    assert.ok(r1Sees1.speedKmh >= 18, `DriverA failed to accelerate (speed=${r1Sees1.speedKmh})`);
    assert.ok(r1Sees1.lastInputSeq >= 40, `Server must ack inputs (got ${r1Sees1.lastInputSeq})`);
    assert.ok(Math.hypot(r1Sees1.x - r2Sees1.x, r1Sees1.z - r2Sees1.z) < 2.0, 'Client view diverged on Player A');
    assert.ok(Math.hypot(r1Sees2.x - r2Sees2.x, r1Sees2.z - r2Sees2.z) < 2.0, 'Client view diverged on Player B');
    assert.ok(Number.isFinite(r1Sees1.x) && Number.isFinite(r1Sees1.y) && Number.isFinite(r1Sees1.z));

    // Ping/Pong RTT measurement check
    let pongReceived = false;
    r1.onMessage('pong', (m: { t: number; st: number }) => {
      if (typeof m.t === 'number' && typeof m.st === 'number') pongReceived = true;
    });
    r1.send('ping', { t: Date.now() });
    await sleep(100);
    assert.ok(pongReceived, 'Server must answer ping with pong + serverTick');

    // ---------------------------------------------------------
    // 2. ANTI-CHEAT & TAMPER PROTECTION
    // ---------------------------------------------------------
    const badInput = validateNetInput({ seq: 1, dt: 99, throttle: NaN, brake: 0, steer: 0, handbrake: false });
    assert.equal(badInput, null, 'NaN input must be rejected');
    const clampedInput = validateNetInput({ seq: 5, dt: 5, throttle: 999, brake: -50, steer: 42, handbrake: 1 });
    assert.ok(clampedInput && clampedInput.throttle === 1 && clampedInput.brake === 0 && clampedInput.steer === 1 && clampedInput.dt <= 0.05);

    const scoreBefore = r1Sees1.totalScore;
    r1.send('set_score', { score: 9999999 });
    r1.send('teleport', { x: 9999, y: 9999, z: 9999 });
    r1.send('set_pos', { x: 5000, z: 5000 });
    r1.send('claim_win', {});
    r1.send('input', { seq: seq1++, dt: 0.03, throttle: NaN, brake: 0, steer: 0, handbrake: false });
    await sleep(180);
    assert.equal(r1.state.players.get(r1.sessionId)!.totalScore, scoreBefore, 'Spoofed score MUST be rejected');
    assert.ok(r1.state.players.get(r1.sessionId)!.x < 2000, 'Spoofed teleport MUST be rejected');

    // ---------------------------------------------------------
    // 3. DISCONNECT & RECONNECTION TEST
    // ---------------------------------------------------------
    const savedToken = r2.reconnectionToken;
    const savedScore = r2.state.players.get(r2.sessionId)!.totalScore;
    const savedSid = r2.sessionId;
    // Simulate abrupt network drop (unconsented close: code 4000 abnormal / terminate raw socket)
    const rawConn = (r2.connection as unknown as { transport?: { ws?: { terminate?: () => void; close?: (c: number) => void } } }).transport?.ws;
    if (rawConn?.terminate) rawConn.terminate();
    else await r2.leave(false);

    await sleep(300);
    const p2AfterDrop = r1.state.players.get(savedSid);
    assert.ok(p2AfterDrop, 'Server must hold seat during reconnect window');
    assert.equal(p2AfterDrop.disconnected, true, 'Dropped player must be flagged disconnected=true');

    // Manual reconnect with saved reconnectionToken
    const c2Reconnect = new Client(url);
    const r2Back = await c2Reconnect.reconnect<DriftRoomState>(savedToken);
    await sleep(220);
    const p2Back = r1.state.players.get(savedSid);
    assert.ok(p2Back && p2Back.disconnected === false, 'Reconnected player must clear disconnected flag');
    assert.equal(p2Back.totalScore, savedScore, 'Reconnection must preserve exact authoritative score');

    await r1.leave(true);
    await r2Back.leave(true);

    // ---------------------------------------------------------
    // 4. EIGHT-PLAYER STRESS TEST (full 8-car lobby!)
    // ---------------------------------------------------------
    const roomId8 = (await new Client(url).create<DriftRoomState>(MULTIPLAYER_CONSTANTS.ROOM_NAME, {
      mode: 'drift_battle',
      trackId: 'chuysky_tract',
      maxPlayers: 8,
      displayName: 'Pilot1',
      vehicleId: spec.id,
      paintHex: '#f59e0b',
    }));
    roomId8.onMessage('joined_ack', () => {});
    const eightRooms = [roomId8];
    const tJoinStart = Date.now();
    for (let i = 2; i <= 8; i++) {
      const cli = new Client(url);
      const rm = await cli.joinById<DriftRoomState>(roomId8.roomId, {
        displayName: `Pilot${i}`,
        vehicleId: FULL_VEHICLE_CATALOG[i % FULL_VEHICLE_CATALOG.length].id,
        paintHex: '#38bdf8',
      });
      rm.onMessage('joined_ack', () => {});
      eightRooms.push(rm);
    }
    const joinMs = Date.now() - tJoinStart;
    await sleep(160);
    assert.equal(roomId8.state.players.size, 8, 'Full 8-player room must hold all 8 players');

    // Verify zero spawn overlap across all 8 cars
    const positions8 = Array.from(roomId8.state.players.values());
    let minPairDist = Infinity;
    for (let i = 0; i < positions8.length; i++) {
      for (let j = i + 1; j < positions8.length; j++) {
        const d = Math.hypot(positions8[i].x - positions8[j].x, positions8[i].z - positions8[j].z);
        if (d < minPairDist) minPairDist = d;
      }
    }
    assert.ok(minPairDist >= 3.0, `8-car grid overlap detected: minDist=${minPairDist.toFixed(2)} m`);

    // Drive all 8 players simultaneously for ~1.0s
    for (let tick = 1; tick <= 25; tick++) {
      for (let p = 0; p < eightRooms.length; p++) {
        eightRooms[p].send('input', {
          seq: tick,
          dt: 1 / 30,
          throttle: 0.8,
          brake: 0,
          steer: Math.sin(tick * 0.25 + p) * 0.4,
          handbrake: tick > 15 && p % 2 === 0,
        });
      }
      await sleep(34);
    }
    // Host triggers race countdown
    roomId8.send('start_race', {});
    await sleep(220);
    assert.equal(roomId8.state.phase, 'countdown', 'Host start_race must trigger authoritative countdown');

    for (const rm of eightRooms) {
      await rm.leave(true);
    }

    // ---------------------------------------------------------
    // 5. CLIENT PREDICTION / RECONCILIATION & INTERPOLATION TESTS
    // ---------------------------------------------------------
    const pred = new ClientPrediction();
    const localCar = new VehicleController(track, spec);
    localCar.spawnAtGridSlot(0);
    const serverCar = new VehicleController(track, spec);
    serverCar.spawnAtGridSlot(0);

    for (let i = 0; i < 15; i++) {
      const cmd = pred.recordAndNextSeq(1 / 30, 0.8, 0, 0.1, false);
      localCar.step(cmd.dt, { throttle: cmd.throttle, brake: cmd.brake, steer: cmd.steer, handbrake: cmd.handbrake });
      if (i < 10) {
        serverCar.step(cmd.dt, { throttle: cmd.throttle, brake: cmd.brake, steer: cmd.steer, handbrake: cmd.handbrake });
      }
    }
    // Reconcile local prediction against delayed server snapshot (seq=10, 5 unacked inputs replayed!)
    const rec = pred.reconcile(localCar, {
      sessionId: 'local',
      x: serverCar.state.x,
      y: serverCar.state.y,
      z: serverCar.state.z,
      vx: serverCar.state.vx,
      vz: serverCar.state.vz,
      yaw: serverCar.state.yaw,
      angularVel: serverCar.state.angularVel,
      speedKmh: serverCar.state.speedKmh,
      rpm: serverCar.state.rpm,
      gear: serverCar.state.gear,
      steerAngle: serverCar.state.steerAngleRad,
      slipAngleDeg: serverCar.state.slipAngleDeg,
      roadPitch: serverCar.state.roadPitchRad,
      roadRoll: serverCar.state.roadRollRad,
      trackS: serverCar.state.trackS,
      lateralOffset: serverCar.state.lateralOffset,
      lastInputSeq: 10,
    });
    assert.equal(rec.replayedCount, 5, `Expected 5 replayed inputs, got ${rec.replayedCount}`);
    assert.ok(Number.isFinite(rec.errorMeters) && rec.errorMeters < 1.5, `Unexpected reconciliation error: ${rec.errorMeters}`);

    // Interpolation buffer smoothing + bounded extrapolation under simulated packet loss
    const buf = new InterpolationBuffer(100, 180);
    buf.push({ timeMs: 0, x: 0, y: 10, z: 0, vx: 20, vz: 0, yaw: 0, speedKmh: 72, steerAngle: 0, roadPitch: 0, roadRoll: 0, rearSlipL: 0, rearSlipR: 0, handbrake: false, isDrifting: false, disconnected: false });
    buf.push({ timeMs: 100, x: 2, y: 10, z: 0, vx: 20, vz: 0, yaw: 0.4, speedKmh: 72, steerAngle: 0.1, roadPitch: 0, roadRoll: 0, rearSlipL: 0.5, rearSlipR: 0.5, handbrake: false, isDrifting: true, disconnected: false });
    const mid = buf.sample(150)!; // renderTime = 50 ms -> exact midpoint!
    assert.ok(Math.abs(mid.x - 1.0) < 0.05 && Math.abs(mid.yaw - 0.2) < 0.02, 'Interpolation midpoint failed');
    const extrap = buf.sample(350)!; // renderTime = 250 ms -> 150 ms bounded extrapolation
    assert.ok(extrap.extrapolating && extrap.x > 2.0 && extrap.x < 6.0, 'Bounded extrapolation failed');
    const extrapClamped = buf.sample(2000)!; // long outage must cap extrapolation!
    assert.ok(extrapClamped.x < 6.0, 'Extrap must be bounded during prolonged packet loss');

    console.log('MULTIPLAYER SUITE PASSED');
    console.log(`  2-player test:     spawnDist=${spawnDist.toFixed(2)} m | A speed=${r1Sees1.speedKmh} km/h | ackedSeq=${r1Sees1.lastInputSeq} | pong=ok`);
    console.log(`  Anti-cheat:        NaN/spoofed score/teleport/pos/claim_win all blocked`);
    console.log(`  Disconnect/Reconn: onDrop flagged=true | seat+score preserved | manual reconnect=ok`);
    console.log(`  8-player stress:   8/8 joined in ${joinMs} ms | minPairDist=${minPairDist.toFixed(2)} m | countdown=ok`);
    console.log(`  Pred/Reconcile:    replayed=${rec.replayedCount} inputs | err=${rec.errorMeters.toFixed(4)} m`);
    console.log(`  Interpolation:     midpoint x=${mid.x.toFixed(2)} | extrap x=${extrap.x.toFixed(2)} | clamped=${extrapClamped.x.toFixed(2)}`);
  } finally {
    await gameServer.gracefullyShutdown(false);
  }
}

runSuite().catch((err) => {
  console.error('MULTIPLAYER SUITE FAILED:', err);
  process.exit(1);
});
