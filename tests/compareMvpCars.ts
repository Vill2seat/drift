import { VehicleController, type VehicleInput } from '../src/game/VehicleController.ts';
import { MVP_VEHICLES, getFactoryDefaultSetup, type VehicleConfig } from '../src/shared/vehicles/index.ts';
import { resolvePhysicsProfile } from '../src/shared/vehicles/resolveProfile.ts';
import { buildTrackSpline } from '../src/shared/trackMath.ts';
import type { PhysicsSurfaceId } from '../src/shared/physics/index.ts';

function createDummyTrack() {
  const controlPoints = [
    { x: 0, y: 0, z: 0, width: 10, shoulderWidth: 2, bank: 0 },
    { x: 0, y: 0, z: -200, width: 10, shoulderWidth: 2, bank: 0 },
    { x: 0, y: 0, z: -400, width: 10, shoulderWidth: 2, bank: 0 },
    { x: 0, y: 0, z: -600, width: 10, shoulderWidth: 2, bank: 0 },
  ];
  return buildTrackSpline(controlPoints, 80);
}

const dummyTrack = createDummyTrack();
const DT = 1 / 60;

function makeCar(spec: VehicleConfig, setupOverride?: ReturnType<typeof getFactoryDefaultSetup>) {
  const setup = setupOverride ?? getFactoryDefaultSetup(spec);
  const vc = new VehicleController(dummyTrack, spec, setup);
  vc.setWorldMode('skidpad');
  vc.setSkidpadSurface('asphalt');
  return vc;
}

function hasInvalid(vc: VehicleController): boolean {
  const s = vc.state;
  const nums = [
    s.x, s.y, s.z, s.vx, s.vz, s.yaw, s.angularVel,
    s.forwardSpeed, s.lateralSpeed, s.rpm, s.rollRad, s.pitchRad,
    ...s.wheels.flatMap((w) => [w.omega, w.loadN, w.fxN, w.fyN, w.slipRatio, w.slipAngleDeg]),
  ];
  return nums.some((v) => !Number.isFinite(v));
}

function keepInsideStraight(vc: VehicleController) {
  if (vc.state.z < -100) {
    vc.state.z += 180;
  }
}

function runStandingAccel(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('standing');
  let t100 = -1;
  let t60 = -1;
  let fzAccel = { fl: 0, fr: 0, rl: 0, rr: 0 };
  let capturedFz = false;
  let peakG = 0;

  const fullGas: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  for (let i = 0; i < 60 * 35; i++) {
    keepInsideStraight(vc);
    vc.step(DT, fullGas);
    const t = (i + 1) * DT;
    const kmh = vc.state.speedKmh;
    const g = vc.state.longAccelMs2 / 9.81;
    if (g > peakG) peakG = g;
    if (!capturedFz && t >= 0.45 && kmh > 10) {
      capturedFz = true;
      fzAccel = {
        fl: vc.state.wheels[0].loadN,
        fr: vc.state.wheels[1].loadN,
        rl: vc.state.wheels[2].loadN,
        rr: vc.state.wheels[3].loadN,
      };
    }
    if (t60 < 0 && kmh >= 60) t60 = t;
    if (t100 < 0 && kmh >= 100) {
      t100 = t;
      break;
    }
    if (hasInvalid(vc)) return { t100: NaN, t60to100: NaN, peakG: NaN, fzAccel };
  }
  return {
    t100,
    t60to100: t100 > 0 && t60 > 0 ? t100 - t60 : -1,
    peakG,
    fzAccel,
  };
}

function runInGear60to100(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('rolling_80');
  // Set to 60 km/h in 2nd gear cleanly
  const vMs = 60 / 3.6;
  const p = resolvePhysicsProfile(spec);
  vc.state.vz = -vMs;
  vc.state.forwardSpeed = vMs;
  vc.state.speedMs = vMs;
  vc.state.speedKmh = 60;
  vc.state.gear = 2;
  const wR = p.tires.rearRadiusM;
  for (const w of vc.state.wheels) w.omega = vMs / wR;
  const g2 = p.transmission.ratios[1] * p.transmission.finalDrive;
  vc.state.rpm = (vMs / wR) * g2 * (30 / Math.PI);

  let t100 = -1;
  const input: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  for (let i = 0; i < 60 * 12; i++) {
    keepInsideStraight(vc);
    vc.step(DT, input);
    if (vc.state.speedKmh >= 100) {
      t100 = (i + 1) * DT;
      break;
    }
  }
  return t100;
}

function runTopSpeed(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('standing');
  const fullGas: VehicleInput = { throttle: 1, brake: 0, steer: 0, handbrake: false };
  let maxKmh = 0;
  for (let i = 0; i < 60 * 90; i++) {
    keepInsideStraight(vc);
    vc.step(DT, fullGas);
    if (vc.state.speedKmh > maxKmh) maxKmh = vc.state.speedKmh;
  }
  return { maxKmh, finalGear: vc.state.gear, finalRpm: vc.state.rpm };
}

function runBraking100to0(spec: VehicleConfig, surface: PhysicsSurfaceId = 'asphalt') {
  const vc = makeCar(spec);
  vc.setSkidpadSurface(surface);
  vc.resetSkidpadScenario('rolling_80');
  const vMs = 100 / 3.6;
  const p = resolvePhysicsProfile(spec);
  vc.state.z = 120;
  vc.state.vz = -vMs;
  vc.state.forwardSpeed = vMs;
  vc.state.speedMs = vMs;
  vc.state.speedKmh = 100;
  vc.state.gear = 3;
  const wR = p.tires.rearRadiusM;
  for (const w of vc.state.wheels) w.omega = vMs / wR;
  const startZ = vc.state.z;

  let fzBrake = { fl: 0, fr: 0, rl: 0, rr: 0 };
  let captured = false;
  let minSlip = 0;
  const brakeInput: VehicleInput = { throttle: 0, brake: 1, steer: 0, handbrake: false };
  for (let i = 0; i < 60 * 15; i++) {
    keepInsideStraight(vc);
    vc.step(DT, brakeInput);
    if (!captured && i === 25) {
      captured = true;
      fzBrake = {
        fl: vc.state.wheels[0].loadN,
        fr: vc.state.wheels[1].loadN,
        rl: vc.state.wheels[2].loadN,
        rr: vc.state.wheels[3].loadN,
      };
    }
    const worst = Math.min(...vc.state.wheels.map((w) => w.slipRatio));
    if (worst < minSlip) minSlip = worst;
    if (vc.state.speedKmh < 1.0) {
      const dist = startZ - vc.state.z;
      return { distM: dist, timeS: (i + 1) * DT, fzBrake, minSlip };
    }
  }
  return { distM: startZ - vc.state.z, timeS: 15, fzBrake, minSlip };
}

function runLaneChange(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('rolling_80');
  let peakYawRate = 0;
  let peakLatG = 0;
  let peakSlipDeg = 0;
  let settleSlipDeg = 0;
  for (let i = 0; i < 60 * 4.5; i++) {
    const t = i * DT;
    let steer = 0;
    if (t >= 0.2 && t < 0.7) steer = 0.55;
    else if (t >= 0.7 && t < 1.3) steer = -0.62;
    else if (t >= 1.3 && t < 1.65) steer = 0.2;
    vc.step(DT, { throttle: 0.25, brake: 0, steer, handbrake: false });
    if (Math.abs(vc.state.angularVel) > peakYawRate) peakYawRate = Math.abs(vc.state.angularVel);
    if (Math.abs(vc.state.latAccelMs2 / 9.81) > peakLatG) peakLatG = Math.abs(vc.state.latAccelMs2 / 9.81);
    if (Math.abs(vc.state.slipAngleDeg) > peakSlipDeg) peakSlipDeg = Math.abs(vc.state.slipAngleDeg);
    if (i === 60 * 4.5 - 1) settleSlipDeg = Math.abs(vc.state.slipAngleDeg);
  }
  return { peakYawRate, peakLatG, peakSlipDeg, settleSlipDeg };
}

function runSteadyCornering(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('rolling_80');
  // Constant moderate steer at ~65 km/h to measure steady-state lateral G & weight transfer
  const vMs = 65 / 3.6;
  vc.state.vz = -vMs;
  vc.state.forwardSpeed = vMs;
  vc.state.speedMs = vMs;
  vc.state.speedKmh = 65;
  for (const w of vc.state.wheels) w.omega = vMs / resolvePhysicsProfile(spec).tires.rearRadiusM;

  let maxLatG = 0;
  let fzCorner = { fl: 0, fr: 0, rl: 0, rr: 0 };
  for (let i = 0; i < 60 * 3.5; i++) {
    // Keep inside skidpad bounds by gentle re-centering if needed
    if (Math.hypot(vc.state.x, vc.state.z) > 130) {
      vc.state.x *= 0.2;
      vc.state.z *= 0.2;
    }
    vc.step(DT, { throttle: 0.42, brake: 0, steer: 0.36, handbrake: false });
    const g = Math.abs(vc.state.latAccelMs2 / 9.81);
    if (g > maxLatG && Math.abs(vc.state.slipAngleDeg) < 18) {
      maxLatG = g;
      fzCorner = {
        fl: vc.state.wheels[0].loadN,
        fr: vc.state.wheels[1].loadN,
        rl: vc.state.wheels[2].loadN,
        rr: vc.state.wheels[3].loadN,
      };
    }
  }
  return { maxLatG, fzCorner };
}

function runSnapThrottleAndLiftoff(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('rolling_80');
  const vMs = 62 / 3.6;
  vc.state.vz = -vMs;
  vc.state.forwardSpeed = vMs;
  vc.state.speedMs = vMs;
  vc.state.speedKmh = 62;
  vc.state.gear = 2;
  for (const w of vc.state.wheels) w.omega = vMs / resolvePhysicsProfile(spec).tires.rearRadiusM;

  // Turn gently first
  for (let i = 0; i < 45; i++) {
    vc.step(DT, { throttle: 0.2, brake: 0, steer: 0.45, handbrake: false });
  }
  const beforeSlip = Math.abs(vc.state.slipAngleDeg);

  // Snap full throttle for 0.9s
  let afterSnapPeak = beforeSlip;
  for (let i = 0; i < 55; i++) {
    vc.step(DT, { throttle: 1.0, brake: 0, steer: 0.45, handbrake: false });
    if (Math.abs(vc.state.slipAngleDeg) > afterSnapPeak) afterSnapPeak = Math.abs(vc.state.slipAngleDeg);
  }

  // Lift-off throttle + release wheel for 1.6s (check natural straightening!)
  for (let i = 0; i < 96; i++) {
    vc.step(DT, { throttle: 0.0, brake: 0, steer: 0.0, handbrake: false });
  }
  const afterLiftOffSlip = Math.abs(vc.state.slipAngleDeg);
  return { beforeSlip, afterSnapPeak, snapDelta: afterSnapPeak - beforeSlip, afterLiftOffSlip };
}

function runDriftAndTransition(spec: VehicleConfig) {
  const vc = makeCar(spec);
  vc.resetSkidpadScenario('rolling_80');
  const p = resolvePhysicsProfile(spec);
  const vMs = 68 / 3.6;
  vc.state.vz = -vMs;
  vc.state.forwardSpeed = vMs;
  vc.state.speedMs = vMs;
  vc.state.speedKmh = 68;
  vc.state.gear = 2;
  for (const w of vc.state.wheels) w.omega = vMs / p.tires.rearRadiusM;

  // Phase 1: turn RIGHT + brief handbrake kick to initiate left-swinging tail (negative slipAngleDeg in physics? check both!)
  for (let i = 0; i < 16; i++) {
    vc.step(DT, { throttle: 0.0, brake: 0, steer: 0.8, handbrake: true });
  }
  let initPeak = 0;
  let initSign = 1;
  // Phase 2: apply throttle with countersteer proportional to slip angle (simple human driver!)
  for (let i = 0; i < 55; i++) {
    const cs = Math.max(-0.9, Math.min(0.9, (vc.state.slipAngleDeg / 38) * 0.85));
    vc.step(DT, { throttle: 0.78, brake: 0, steer: cs, handbrake: false });
    if (Math.abs(vc.state.slipAngleDeg) > initPeak) {
      initPeak = Math.abs(vc.state.slipAngleDeg);
      initSign = Math.sign(vc.state.slipAngleDeg) || 1;
    }
  }

  // Phase 3: transition (перекладка) — lift briefly & turn IN toward the opposite side
  // Sign check: steer < 0 (LEFT) swings rear RIGHT (slip > 0), so to swing from initSign to -initSign we steer initSign!
  let transLeft = 0;
  let transRight = 0;
  let crossedZeroAt = -1;
  const targetDir = -initSign;
  for (let i = 0; i < 24; i++) {
    vc.step(DT, { throttle: 0.1, brake: 0, steer: initSign * 0.85, handbrake: false });
    const slip = vc.state.slipAngleDeg;
    if (slip < transLeft) transLeft = slip;
    if (slip > transRight) transRight = slip;
  }
  for (let i = 0; i < 85; i++) {
    const slip = vc.state.slipAngleDeg;
    if (crossedZeroAt < 0 && Math.sign(slip) === targetDir && Math.abs(slip) > 10) {
      crossedZeroAt = (i + 24) * DT;
    }
    const cs = Math.max(-0.9, Math.min(0.9, (slip / 36) * 0.85));
    vc.step(DT, { throttle: 0.82, brake: 0, steer: cs, handbrake: false });
    if (slip < transLeft) transLeft = slip;
    if (slip > transRight) transRight = slip;
  }
  return { initPeak, transLeft, transRight, swingDeg: transRight - transLeft, transTimeS: crossedZeroAt };
}

function runDifferentialCheck(spec: VehicleConfig) {
  const modes = ['open', 'stock', 'welded'] as const;
  const out: Record<string, number> = {};
  for (const m of modes) {
    const vc = makeCar(spec);
    vc.setDiffOverride(m);
    vc.resetSkidpadScenario('rolling_80');
    let maxDiff = 0;
    for (let i = 0; i < 60 * 2.0; i++) {
      vc.step(DT, { throttle: 1, brake: 0, steer: 0.55, handbrake: false });
      const d = Math.abs(vc.state.wheels[2].omega - vc.state.wheels[3].omega);
      if (d > maxDiff) maxDiff = d;
    }
    out[m] = maxDiff;
  }
  return out;
}

function runFpsIndependence(spec: VehicleConfig) {
  const fpsList = [30, 60, 144];
  const results: Record<number, number> = {};
  for (const fps of fpsList) {
    const vc = makeCar(spec);
    vc.resetSkidpadScenario('rolling_80');
    const stepDt = 1 / fps;
    const steps = fps * 2;
    for (let i = 0; i < steps; i++) {
      const steer = i < fps * 1 ? 0.5 : -0.4;
      vc.step(stepDt, { throttle: 0.75, brake: 0, steer, handbrake: false });
    }
    results[fps] = vc.state.yaw;
  }
  return results;
}

console.log('=== STREET DRIFT ONLINE — MVP TRIO COMPARATIVE BENCHMARKS ===\n');

for (const spec of MVP_VEHICLES) {
  const p = resolvePhysicsProfile(spec);
  const accel = runStandingAccel(spec);
  const inGear = runInGear60to100(spec);
  const top = runTopSpeed(spec);
  const brake = runBraking100to0(spec, 'asphalt');
  const lc = runLaneChange(spec);
  const corner = runSteadyCornering(spec);
  const snap = runSnapThrottleAndLiftoff(spec);
  const drift = runDriftAndTransition(spec);
  const diff = runDifferentialCheck(spec);

  console.log(`--- ${spec.manufacturer} ${spec.model} ${spec.trim} (${spec.year}) ---`);
  console.log(`  Real Mass: ${p.mass.curbWeightKg} kg | Dist: ${p.mass.weightDistFrontPct}/${100 - p.mass.weightDistFrontPct} | WB: ${p.dimensions.wheelBaseM} m | Cd*A: ${(p.aero.dragCoeffCd * p.aero.frontalAreaM2).toFixed(3)}`);
  console.log(`  [1] 0-100 km/h:      ${accel.t100.toFixed(2)} s (ref: ${p.benchmarks.zeroToHundredS[0]}–${p.benchmarks.zeroToHundredS[1]} s) | peakG=${accel.peakG.toFixed(2)}g`);
  console.log(`  [2] 60-100 (2nd):    ${inGear.toFixed(2)} s (standing split: ${accel.t60to100.toFixed(2)} s)`);
  console.log(`  [3] Top Speed:       ${top.maxKmh.toFixed(1)} km/h @ G${top.finalGear} ${top.finalRpm.toFixed(0)} rpm (ref: ~${p.benchmarks.topSpeedKmhUnrestricted} km/h)`);
  console.log(`  [4] 100-0 Braking:   ${brake.distM.toFixed(1)} m / ${brake.timeS.toFixed(2)} s (ref: ${p.benchmarks.braking100To0M[0]}–${p.benchmarks.braking100To0M[1]} m) | minSlip=${brake.minSlip.toFixed(2)}`);
  console.log(`  [5] Lane Change:     yaw=${lc.peakYawRate.toFixed(2)} rad/s | latG=${lc.peakLatG.toFixed(2)}g | peakSlip=${lc.peakSlipDeg.toFixed(1)}° | settle=${lc.settleSlipDeg.toFixed(1)}°`);
  console.log(`  [6] Steady Corner:   ${corner.maxLatG.toFixed(2)} g`);
  console.log(`  [7] Snap/Lift-Off:   before=${snap.beforeSlip.toFixed(1)}° -> peak=${snap.afterSnapPeak.toFixed(1)}° (+${snap.snapDelta.toFixed(1)}°) -> liftOff=${snap.afterLiftOffSlip.toFixed(1)}°`);
  console.log(`  [8] Load Transfer:   Accel F/R=${(accel.fzAccel.fl + accel.fzAccel.fr).toFixed(0)}/${(accel.fzAccel.rl + accel.fzAccel.rr).toFixed(0)} N | Brake F/R=${(brake.fzBrake.fl + brake.fzBrake.fr).toFixed(0)}/${(brake.fzBrake.rl + brake.fzBrake.rr).toFixed(0)} N | Corner L/R=${(corner.fzCorner.fl + corner.fzCorner.rl).toFixed(0)}/${(corner.fzCorner.fr + corner.fzCorner.rr).toFixed(0)} N`);
  console.log(`  [9] Drift Entry:     peak=${drift.initPeak.toFixed(1)}°`);
  console.log(` [10] Transition:      left=${drift.transLeft.toFixed(1)}° right=${drift.transRight.toFixed(1)}° swing=${drift.swingDeg.toFixed(1)}° (cross=${drift.transTimeS >= 0 ? drift.transTimeS.toFixed(2) + 's' : 'n/a'})`);
  console.log(`      Diff max|dOmega|: open=${diff.open.toFixed(1)} | stock=${diff.stock.toFixed(1)} | welded=${diff.welded.toFixed(2)} rad/s\n`);
}

// Surface comparison on S15 Spec-R
const s15 = MVP_VEHICLES[0];
console.log('--- Surface Braking 100->0 km/h (Silvia S15 Spec-R) ---');
for (const surf of ['asphalt', 'wet_asphalt', 'gravel', 'dirt', 'snow'] as PhysicsSurfaceId[]) {
  const b = runBraking100to0(s15, surf);
  console.log(`  ${surf.padEnd(12)}: ${b.distM.toFixed(1)} m (${b.timeS.toFixed(2)} s)`);
}

// FPS independence
const fps = runFpsIndependence(s15);
console.log('\n--- FPS Independence (2s maneuver yaw, S15) ---');
console.log(`  30 FPS: ${fps[30].toFixed(4)} rad | 60 FPS: ${fps[60].toFixed(4)} rad | 144 FPS: ${fps[144].toFixed(4)} rad`);

// Factory setup sensitivity (tire pressure, camber, JZX100 caster)
const s15Def = getFactoryDefaultSetup(s15);
const s15HighPress = { ...s15Def, tirePressureRear: s15.setupSchema.tirePressureRear.max };
const s15LowPress = { ...s15Def, tirePressureRear: s15.setupSchema.tirePressureRear.min };
const bHighP = runBraking100to0(s15, 'asphalt');
const vcHighP = makeCar(s15, s15HighPress);
const vcLowP = makeCar(s15, s15LowPress);
vcHighP.resetSkidpadScenario('rolling_80');
vcLowP.resetSkidpadScenario('rolling_80');
for (let i = 0; i < 60 * 1.5; i++) {
  vcHighP.step(DT, { throttle: 0.9, brake: 0, steer: 0.48, handbrake: false });
  vcLowP.step(DT, { throttle: 0.9, brake: 0, steer: 0.48, handbrake: false });
}
const cHighP = Math.abs(vcHighP.state.slipAngleDeg);
const cLowP = Math.abs(vcLowP.state.slipAngleDeg);
console.log('\n--- Factory Setup Sensitivity ---');
console.log(`  S15 Rear Pressure: min=${s15LowPress.tirePressureRear.toFixed(1)} bar -> ${cLowP.toFixed(1)}° | max=${s15HighPress.tirePressureRear.toFixed(1)} bar -> ${cHighP.toFixed(1)}° | baseBrake=${bHighP.distM.toFixed(1)} m`);

const jzx = MVP_VEHICLES[1];
const jzxDef = getFactoryDefaultSetup(jzx);
const jzxLowC = { ...jzxDef, casterFront: jzx.setupSchema.casterFront.min };
const jzxHighC = { ...jzxDef, casterFront: jzx.setupSchema.casterFront.max };
const vcLC = makeCar(jzx, jzxLowC);
const vcHC = makeCar(jzx, jzxHighC);
vcLC.resetSkidpadScenario('rolling_80');
vcHC.resetSkidpadScenario('rolling_80');
for (let i = 0; i < 35; i++) {
  vcLC.step(DT, { throttle: 0.4, brake: 0, steer: 0.65, handbrake: false });
  vcHC.step(DT, { throttle: 0.4, brake: 0, steer: 0.65, handbrake: false });
}
for (let i = 0; i < 20; i++) {
  vcLC.step(DT, { throttle: 0.3, brake: 0, steer: 0.0, handbrake: false });
  vcHC.step(DT, { throttle: 0.3, brake: 0, steer: 0.0, handbrake: false });
}
console.log(`  JZX100 Caster Return: min=${jzxLowC.casterFront.toFixed(1)}° -> steer=${(vcLC.state.steerAngleRad * 57.2958).toFixed(2)}° | max=${jzxHighC.casterFront.toFixed(1)}° -> steer=${(vcHC.state.steerAngleRad * 57.2958).toFixed(2)}°`);
console.log(`  NaN/Inf Check: ${hasInvalid(vcHighP) || hasInvalid(vcLowP) || hasInvalid(vcLC) || hasInvalid(vcHC) ? 'FAIL' : 'PASS (0 invalid states)'}`);
