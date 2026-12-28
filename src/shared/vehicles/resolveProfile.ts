import type { VehicleConfig, VehiclePhysicsProfile } from './types.ts';

/**
 * Returns the car's verified structured VehiclePhysicsProfile if present,
 * otherwise builds a documented geometry-based approximation for planned cars.
 */
export function resolvePhysicsProfile(spec: VehicleConfig): VehiclePhysicsProfile {
  if (spec.physicsProfile) {
    return spec.physicsProfile;
  }

  const dims = spec.dimensions;
  const eng = spec.engine;
  const mass = dims.curbWeightKg;
  const yawScale = Math.max(0.84, Math.min(1.16, 0.72 + spec.physics.yawInertiaScale * 0.28));
  const yawApprox = ((mass * (dims.lengthM * dims.lengthM + dims.widthM * dims.widthM)) / 12) * 0.96 * yawScale;
  const peakPos = Math.max(0.2, Math.min(0.85, (eng.torqueRpm - eng.idleRpm) / Math.max(1000, eng.redlineRpm - eng.idleRpm)));
  const span = eng.redlineRpm - eng.idleRpm;

  const curve: [number, number][] = [
    [eng.idleRpm, eng.torqueNm * eng.lowEndFactor * 0.72],
    [eng.idleRpm + span * peakPos * 0.5, eng.torqueNm * (eng.lowEndFactor + 1) * 0.5],
    [eng.torqueRpm, eng.torqueNm],
    [eng.powerRpm, Math.min(eng.torqueNm, (eng.horsepowerKw * 1000) / Math.max(1, (eng.powerRpm * Math.PI) / 30))],
    [eng.redlineRpm, eng.torqueNm * eng.highEndFactor * 0.88],
  ].sort((a, b) => a[0] - b[0]) as [number, number][];

  return {
    dimensions: {
      lengthM: dims.lengthM,
      widthM: dims.widthM,
      heightM: dims.heightM,
      wheelBaseM: dims.wheelBaseM,
      frontTrackM: dims.frontTrackM,
      rearTrackM: dims.rearTrackM,
      cgHeightM: dims.heightM * 0.36,
      cgHeightIsApprox: true,
    },
    mass: {
      curbWeightKg: mass,
      weightDistFrontPct: dims.weightDistFrontPct,
      yawInertiaKgM2: yawApprox,
      yawInertiaIsApprox: true,
    },
    aero: {
      dragCoeffCd: 0.31,
      frontalAreaM2: dims.widthM * dims.heightM * 0.78,
      cdIsApprox: true,
    },
    engine: {
      torqueCurve: curve,
      idleRpm: eng.idleRpm,
      redlineRpm: eng.redlineRpm,
      flywheelInertiaKgM2: eng.layout.includes('I6') ? 0.23 : 0.17,
      turboLagSeconds: eng.aspiration === 'NA' ? 0 : 0.2,
      engineBrakeBaseNm: 20,
      engineBrakeHighRpmNm: 48,
    },
    transmission: {
      ratios: spec.transmission.ratios,
      reverseRatio: spec.transmission.reverseRatio,
      finalDrive: spec.transmission.finalDrive,
      drivetrainEfficiency: 0.87,
      shiftDurationS: 0.14,
    },
    differential: {
      type: spec.differential.type,
      torqueBiasRatio: spec.differential.type === 'torsen' ? 2.6 : 2.1,
      viscousSlope: spec.differential.type === 'viscous' ? 52 : 0,
      baseLockFactor: spec.differential.baseLockFactor,
    },
    suspension: {
      frontSpringNmm: 30 * spec.suspension.frontStiffness,
      rearSpringNmm: 29 * spec.suspension.rearStiffness,
      frontDamperRatio: 0.34,
      rearDamperRatio: 0.32,
      // Include factory front-biased anti-roll bar distribution (+0.07) typical of OEM FR street cars
      frontRollStiffShare: Math.max(0.55, Math.min(0.66, spec.suspension.frontStiffness / (spec.suspension.frontStiffness + spec.suspension.rearStiffness) + 0.07)),
      camberGainDegPerRollDegF: 0.28,
      camberGainDegPerRollDegR: 0.32,
      springRatesAreApprox: true,
    },
    steering: {
      lockToLockTurns: 3.0,
      steeringRatio: 16.5,
      maxWheelAngleDeg: spec.suspension.maxSteeringAngleDeg,
      pneumaticTrailM: 0.043,
      speedSteerFalloff: 0.3,
    },
    tires: {
      frontWidthMm: spec.wheels.frontWidthMm,
      rearWidthMm: spec.wheels.rearWidthMm,
      frontRadiusM: spec.wheels.frontWheelRadiusM,
      rearRadiusM: spec.wheels.rearWheelRadiusM,
      frontInertiaKgM2: 1.02,
      rearInertiaKgM2: 1.15,
      compoundMuFront: spec.physics.baseFrontGrip,
      compoundMuRear: spec.physics.baseRearGrip,
      rollingResistance: 0.014,
      pacejkaB: 9.2,
    },
    brakes: {
      maxTotalTorqueNm: 4400 * spec.brakes.brakePower,
      frontBias: 0.67,
      hasAbs: spec.year >= 1994,
      absTargetSlip: 0.14,
    },
    benchmarks: {
      zeroToHundredS: [5.5, 7.5],
      braking100To0M: [38, 44],
      topSpeedKmhUnrestricted: 235,
      sources: ['Approximated from VehicleConfig base data'],
      notes: ['Full verified physicsProfile pending for this planned car.'],
    },
  };
}
