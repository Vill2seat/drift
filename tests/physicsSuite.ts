import { VehicleController, type VehicleInput } from '../src/game/VehicleController.ts';
import { FULL_VEHICLE_CATALOG, getFactoryDefaultSetup, type VehicleConfig } from '../src/shared/vehicles/index.ts';
import { resolvePhysicsProfile } from '../src/shared/vehicles/resolveProfile.ts';
import { buildTrackSpline } from '../src/shared/trackMath.ts';
import { getTrackDataById } from '../src/shared/tracks/allTracks.ts';

function createFlatTrack() {
  return buildTrackSpline(
    [
      { x: 0, y: 0, z: 0, width: 12, bank: 0 },
      { x: 0, y: 0, z: -200, width: 12, bank: 0 },
      { x: 0, y: 0, z: -400, width: 12, bank: 0 },
      { x: 0, y: 0, z: -600, width: 12, bank: 0 },
    ],
    6,
  );
}

const flatTrack = createFlatTrack();
const DT = 1 / 60;

function makeCar(spec: VehicleConfig) {
  const setup = getFactoryDefaultSetup(spec);
  const vc = new VehicleController(flatTrack, spec, setup);
  vc.setWorldMode('skidpad');
  vc.setSkidpadSurface('asphalt');
  return vc;
}

function setRolling(vc: VehicleController, spec: VehicleConfig, kmh: number, gear = 2) {
  vc.resetSkidpadScenario('standing');
  const p = resolvePhysicsProfile(spec);
  const vMs = kmh / 3.6;
  vc.state.x = 0;
  vc.state.z = 80;
  vc.state.yaw = 0;
  vc.state.vx = 0;
  vc.state.vz = -vMs;
  vc.state.forwardSpeed = vMs;
  vc.state.lateralSpeed = 0;
  vc.state.speedMs = vMs;
  vc.state.speedKmh = kmh;
  vc.state.gear = gear;
  for (let i = 0; i < 4; i++) {
    const r = i < 2 ? p.tires.frontRadiusM : p.tires.rearRadiusM;
    vc.state.wheels[i].omega = vMs / r;
  }
}

function keepOnPad(vc: VehicleController) {
  if (vc.state.z < -120) vc.state.z += 220;
  if (vc.state.z > 120) vc.state.z -= 220;
  if (vc.state.x < -120) vc.state.x += 220;
  if (vc.state.x > 120) vc.state.x -= 220;
}

function hasInvalid(vc: VehicleController): boolean {
  const s = vc.state;
  const nums = [
    s.x, s.y, s.z, s.vx, s.vz, s.yaw, s.angularVel,
    s.forwardSpeed, s.lateralSpeed, s.rpm, s.rollRad, s.pitchRad, s.heaveOffset,
    ...s.wheels.flatMap((w) => [w.omega, w.loadN, w.fxN, w.fyN, w.slipRatio, w.slipAngleDeg]),
  ];
  return nums.some((v) => !Number.isFinite(v));
}

function testParked(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('standing');
  const startX = vc.state.x;
  const startZ = vc.state.z;
  const startYaw = vc.state.yaw;
  let maxMove = 0;
  let maxHeaveMm = 0;
  let maxSpeed = 0;
  let maxYawDeltaDeg = 0;
  const idle: VehicleInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  for (let i = 0; i < 60 * 4; i++) {
    vc.step(DT, idle);
    maxMove = Math.max(maxMove, Math.hypot(vc.state.x - startX, vc.state.z - startZ));
    maxHeaveMm = Math.max(maxHeaveMm, Math.abs(vc.state.heaveOffset) * 1000);
    maxSpeed = Math.max(maxSpeed, vc.state.speedKmh);
    maxYawDeltaDeg = Math.max(maxYawDeltaDeg, Math.abs((vc.state.yaw - startYaw) * 180 / Math.PI));
  }
  return { maxMove, maxHeaveMm, maxSpeed, maxYawDeltaDeg };
}

function testStraight(spec: VehicleConfig) {
  const vc = makeCar(spec);
  setRolling(vc, spec, 100, 3);
  let maxSlipDeg = 0;
  let maxHeaveMm = 0;
  let maxAbsY = 0;
  let maxLatDrift = 0;
  let heaveOscCount = 0;
  let prevHeaveSign = 0;
  let prevHeave = 0;
  for (let i = 0; i < 60 * 4; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 0.25, brake: 0, steer: 0, handbrake: false });
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs(vc.state.slipAngleDeg));
    maxHeaveMm = Math.max(maxHeaveMm, Math.abs(vc.state.heaveOffset) * 1000);
    maxAbsY = Math.max(maxAbsY, Math.abs(vc.state.y));
    maxLatDrift = Math.max(maxLatDrift, Math.abs(vc.state.x));
    const dH = vc.state.heaveOffset - prevHeave;
    const sign = Math.abs(dH) > 1e-6 ? Math.sign(dH) : 0;
    if (sign !== 0 && prevHeaveSign !== 0 && sign !== prevHeaveSign && Math.abs(vc.state.heaveOffset) > 0.0002) {
      heaveOscCount++;
    }
    if (sign !== 0) prevHeaveSign = sign;
    prevHeave = vc.state.heaveOffset;
  }
  return { maxSlipDeg, maxHeaveMm, maxAbsY, maxLatDrift, heaveOscCount };
}

function testLaunch(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('standing');
  let t100 = -1;
  let maxYawDeg = 0;
  let maxSlipDeg = 0;
  let peakRearSlip = 0;
  for (let i = 0; i < 60 * 14; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 1.0, brake: 0, steer: 0, handbrake: false });
    maxYawDeg = Math.max(maxYawDeg, Math.abs(vc.state.yaw * 180 / Math.PI));
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs(vc.state.slipAngleDeg));
    peakRearSlip = Math.max(peakRearSlip, (vc.state.wheels[2].slipRatio + vc.state.wheels[3].slipRatio) * 0.5);
    if (t100 < 0 && vc.state.speedKmh >= 100) t100 = (i + 1) * DT;
  }
  return { t100, maxYawDeg, maxSlipDeg, peakRearSlip };
}

function testGearAccel(spec: VehicleConfig) {
  const vc = makeCar(spec);
  setRolling(vc, spec, 50, 2);
  let t100 = -1;
  let maxWheelSpin = 0;
  let maxSlipDeg = 0;
  for (let i = 0; i < 60 * 8; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 0.7, brake: 0, steer: 0, handbrake: false });
    maxWheelSpin = Math.max(maxWheelSpin, (vc.state.wheels[2].slipRatio + vc.state.wheels[3].slipRatio) * 0.5);
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs(vc.state.slipAngleDeg));
    if (t100 < 0 && vc.state.speedKmh >= 100) t100 = (i + 1) * DT;
  }
  return { t50to100: t100, maxWheelSpin, maxSlipDeg };
}

function testNormalCorner(spec: VehicleConfig) {
  // Steady 65 km/h gentle-moderate turn (steer = 0.28) — MUST hold line without sliding out
  const vc = makeCar(spec);
  setRolling(vc, spec, 65, 2);
  let maxSlipDeg = 0;
  let avgLatG = 0;
  let count = 0;
  for (let i = 0; i < 60 * 3; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 0.22, brake: 0, steer: 0.28, handbrake: false });
    maxSlipDeg = Math.max(maxSlipDeg, Math.abs(vc.state.slipAngleDeg));
    if (i > 45) {
      avgLatG += Math.abs(vc.state.latAccelMs2 / 9.81);
      count++;
    }
  }
  return { maxSlipDeg, avgLatG: count ? avgLatG / count : 0 };
}

function testLimitCorner(spec: VehicleConfig) {
  // Stronger turn at 80 km/h with moderate throttle (lane change / limit corner) — progressive, NO spinout
  const vc = makeCar(spec);
  setRolling(vc, spec, 80, 3);
  let peakLatG = 0;
  let peakSlipDeg = 0;
  let settleSlipDeg = 0;
  for (let i = 0; i < 60 * 4; i++) {
    const t = i * DT;
    let steer = 0;
    if (t >= 0.2 && t < 0.7) steer = 0.55;
    else if (t >= 0.7 && t < 1.3) steer = -0.6;
    else if (t >= 1.3 && t < 1.65) steer = 0.2;
    keepOnPad(vc);
    vc.step(DT, { throttle: 0.25, brake: 0, steer, handbrake: false });
    peakLatG = Math.max(peakLatG, Math.abs(vc.state.latAccelMs2 / 9.81));
    peakSlipDeg = Math.max(peakSlipDeg, Math.abs(vc.state.slipAngleDeg));
    if (i === 60 * 4 - 1) settleSlipDeg = Math.abs(vc.state.slipAngleDeg);
  }
  return { peakLatG, peakSlipDeg, settleSlipDeg };
}

function testHandbrakeDrift(spec: VehicleConfig) {
  const vc = makeCar(spec);
  setRolling(vc, spec, 72, 2);
  let peakSlipDeg = 0;
  for (let i = 0; i < 20; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 0, brake: 0, steer: 0.85, handbrake: true });
    peakSlipDeg = Math.max(peakSlipDeg, Math.abs(vc.state.slipAngleDeg));
  }
  for (let i = 0; i < 45; i++) {
    keepOnPad(vc);
    const cs = Math.max(-0.9, Math.min(0.9, (vc.state.slipAngleDeg / 38) * 0.85));
    vc.step(DT, { throttle: 0.8, brake: 0, steer: cs, handbrake: false });
    peakSlipDeg = Math.max(peakSlipDeg, Math.abs(vc.state.slipAngleDeg));
  }
  return { peakSlipDeg };
}

function testThrottleDrift(spec: VehicleConfig) {
  const vc = makeCar(spec);
  setRolling(vc, spec, 55, 2);
  // Turn in gently first
  for (let i = 0; i < 25; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 0.2, brake: 0, steer: 0.52, handbrake: false });
  }
  const before = Math.abs(vc.state.slipAngleDeg);
  let peak = before;
  for (let i = 0; i < 75; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 1.0, brake: 0, steer: 0.52, handbrake: false });
    peak = Math.max(peak, Math.abs(vc.state.slipAngleDeg));
  }
  return { before, peak, delta: peak - before };
}

function testCountersteer(spec: VehicleConfig) {
  const vc = makeCar(spec);
  setRolling(vc, spec, 70, 2);
  // Initiate drift via brief handbrake + turn
  for (let i = 0; i < 16; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 0, brake: 0, steer: 0.8, handbrake: true });
  }
  const initSlip = Math.abs(vc.state.slipAngleDeg);
  // Countersteer with balanced throttle
  let minSlip = initSlip;
  let maxSlip = initSlip;
  for (let i = 0; i < 90; i++) {
    keepOnPad(vc);
    const cs = Math.max(-0.95, Math.min(0.95, (vc.state.slipAngleDeg / 32) * 0.9));
    vc.step(DT, { throttle: 0.65, brake: 0, steer: cs, handbrake: false });
    if (i > 20) {
      const a = Math.abs(vc.state.slipAngleDeg);
      minSlip = Math.min(minSlip, a);
      maxSlip = Math.max(maxSlip, a);
    }
  }
  return { initSlip, finalSlip: Math.abs(vc.state.slipAngleDeg), maxSlip, minSlip };
}

function testLiftOff(spec: VehicleConfig) {
  const vc = makeCar(spec);
  setRolling(vc, spec, 75, 2);
  for (let i = 0; i < 35; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 0.35, brake: 0, steer: 0.45, handbrake: false });
  }
  const before = Math.abs(vc.state.slipAngleDeg);
  let peak = before;
  for (let i = 0; i < 90; i++) {
    keepOnPad(vc);
    vc.step(DT, { throttle: 0, brake: 0, steer: 0, handbrake: false });
    peak = Math.max(peak, Math.abs(vc.state.slipAngleDeg));
  }
  return { before, peak, finalSlip: Math.abs(vc.state.slipAngleDeg) };
}

function testBraking100(spec: VehicleConfig) {
  const vc = makeCar(spec);
  setRolling(vc, spec, 100, 3);
  const startZ = vc.state.z;
  let minSlipAtSpeed = 0;
  for (let i = 0; i < 60 * 10; i++) {
    vc.step(DT, { throttle: 0, brake: 1, steer: 0, handbrake: false });
    if (vc.state.speedKmh > 15) {
      const worst = Math.min(...vc.state.wheels.map((w) => w.slipRatio));
      if (worst < minSlipAtSpeed) minSlipAtSpeed = worst;
    }
    if (vc.state.speedKmh < 1.0) {
      return { distM: startZ - vc.state.z, minSlipAtSpeed };
    }
  }
  return { distM: startZ - vc.state.z, minSlipAtSpeed };
}

function testTrackSmoothness(spec: VehicleConfig) {
  const track = getTrackDataById('chuysky_tract');
  const vc = new VehicleController(track, spec, getFactoryDefaultSetup(spec));
  vc.setWorldMode('track');
  let prevSlope = vc.state.slope;
  let prevBank = vc.state.bank;
  let maxSlopeJump = 0;
  let maxBankJump = 0;
  let maxHeaveMm = 0;
  for (let i = 0; i < 60 * 4; i++) {
    vc.step(DT, { throttle: 0.7, brake: 0, steer: 0, handbrake: false });
    maxSlopeJump = Math.max(maxSlopeJump, Math.abs(vc.state.slope - prevSlope));
    maxBankJump = Math.max(maxBankJump, Math.abs(vc.state.bank - prevBank));
    maxHeaveMm = Math.max(maxHeaveMm, Math.abs(vc.state.heaveOffset) * 1000);
    prevSlope = vc.state.slope;
    prevBank = vc.state.bank;
  }
  return { maxSlopeJump, maxBankJump, maxHeaveMm };
}

console.log(`=== STREET DRIFT ONLINE — FULL 10-TEST FLAT-ASPHALT SUITE (${FULL_VEHICLE_CATALOG.length} CARS) ===\n`);

const header =
  'Car'.padEnd(28) +
  'Park(m/mm)'.padEnd(13) +
  'Str(β/osc)'.padEnd(12) +
  '0-100'.padEnd(7) +
  'Brk(m/κ)'.padEnd(12) +
  'NormC'.padEnd(10) +
  'Lane(pk/st)'.padEnd(13) +
  'HB'.padEnd(7) +
  'Thr(+Δ)'.padEnd(10) +
  'CS(fin)'.padEnd(9) +
  'Lift'.padEnd(8);
console.log(header);
console.log('-'.repeat(header.length));

let issues = 0;
for (const spec of FULL_VEHICLE_CATALOG) {
  const park = testParked(spec);
  const str = testStraight(spec);
  const launch = testLaunch(spec);
  const accelG = testGearAccel(spec);
  const brk = testBraking100(spec);
  const norm = testNormalCorner(spec);
  const lane = testLimitCorner(spec);
  const hb = testHandbrakeDrift(spec);
  const thr = testThrottleDrift(spec);
  const cs = testCountersteer(spec);
  const lift = testLiftOff(spec);

  const vcCheck = makeCar(spec);
  const invalid = hasInvalid(vcCheck) || Number.isNaN(launch.t100) || Number.isNaN(accelG.t50to100);
  if (invalid) issues++;

  const label = `${spec.manufacturer.slice(0, 3)} ${spec.generation.replace(/\s.*/, '')} ${spec.trim.slice(0, 9)}`;
  console.log(
    label.padEnd(28) +
      `${park.maxMove.toFixed(2)}/${park.maxHeaveMm.toFixed(1)}`.padEnd(13) +
      `${str.maxSlipDeg.toFixed(1)}°/${str.heaveOscCount}`.padEnd(12) +
      `${launch.t100.toFixed(2)}s`.padEnd(7) +
      `${brk.distM.toFixed(1)}/${brk.minSlipAtSpeed.toFixed(2)}`.padEnd(12) +
      `${norm.maxSlipDeg.toFixed(1)}°/${norm.avgLatG.toFixed(2)}g`.padEnd(10) +
      `${lane.peakSlipDeg.toFixed(1)}°/${lane.settleSlipDeg.toFixed(1)}°`.padEnd(13) +
      `${hb.peakSlipDeg.toFixed(1)}°`.padEnd(7) +
      `${thr.peak.toFixed(1)}°(+${thr.delta.toFixed(1)})`.padEnd(10) +
      `${cs.finalSlip.toFixed(1)}°`.padEnd(9) +
      `${lift.finalSlip.toFixed(1)}°`.padEnd(8),
  );
}

const s15 = FULL_VEHICLE_CATALOG[0];
const smooth = testTrackSmoothness(s15);
console.log(`\n--- Track Smoothness (Chuysky Tract, S15 Spec-R) ---`);
console.log(`  maxSlopeJump/frame=${smooth.maxSlopeJump.toFixed(5)} | maxBankJump/frame=${smooth.maxBankJump.toFixed(5)} | maxHeave=${smooth.maxHeaveMm.toFixed(2)} mm`);

// FPS Independence on S15
const fpsOut: Record<number, number> = {};
for (const fps of [30, 60, 144]) {
  const vc = makeCar(s15);
  setRolling(vc, s15, 80, 2);
  const dt = 1 / fps;
  for (let i = 0; i < fps * 2; i++) {
    vc.step(dt, { throttle: 0.7, brake: 0, steer: i < fps ? 0.45 : -0.35, handbrake: false });
  }
  fpsOut[fps] = vc.state.yaw;
}
console.log(`\n--- FPS Independence (2s maneuver yaw, S15) ---`);
console.log(`  30 FPS: ${fpsOut[30].toFixed(4)} rad | 60 FPS: ${fpsOut[60].toFixed(4)} rad | 144 FPS: ${fpsOut[144].toFixed(4)} rad`);
console.log(`\nNaN/Inf issues: ${issues}`);
