import type { DiffType } from '../vehicles/types.ts';
import type { DiffOverrideMode } from './types.ts';

export interface DifferentialInput {
  /** Input drive torque from transmission output shaft (N·m, can be negative on engine brake) */
  driveTorqueNm: number;
  /** Left rear wheel angular velocity (rad/s) */
  omegaL: number;
  /** Right rear wheel angular velocity (rad/s) */
  omegaR: number;
  /** Factory diff type */
  factoryType: DiffType;
  /** Effective welded toggle or override */
  override: DiffOverrideMode;
  factoryWelded: boolean;
  /** Effective preload / lock bias factor (0..1) */
  lockFactor: number;
  /** Maximum resisting torque of a wheel (informational bias for Torsen/Helical) */
  roadTorqueMagL: number;
  roadTorqueMagR: number;
  /** Optional factory torque-bias ratio for Helical/Torsen LSD */
  torqueBiasRatio?: number;
  /** Optional viscous coupling slope (Nm per rad/s) */
  viscousSlope?: number;
}

export interface DifferentialOutput {
  torqueL: number;
  torqueR: number;
  /** True when rear axle should be kinematically locked (omegaL === omegaR) */
  rigidLock: boolean;
  /** Telemetry label */
  effectiveTypeLabel: string;
  /** Effective lock ratio 0..1 for HUD diagnostics */
  lockRatio: number;
}

/**
 * Physical differential torque splitter supporting:
 * - Open differential (equal 50/50 torque split)
 * - Helical / Torsen (torque-biasing proportional to applied load)
 * - Viscous LSD (speed-difference resisting torque)
 * - Mechanical 1-way / 2-way clutch LSD (preload + accel/decel ramp lock)
 * - Welded differential (rigid coupling omegaL === omegaR)
 */
export function solveDifferential(input: DifferentialInput): DifferentialOutput {
  const { driveTorqueNm, omegaL, omegaR, factoryType, override, factoryWelded, lockFactor, roadTorqueMagL, roadTorqueMagR, torqueBiasRatio, viscousSlope } = input;
  const isWelded = override === 'welded' || (override === 'stock' && factoryWelded);

  if (isWelded) {
    return {
      torqueL: driveTorqueNm * 0.5,
      torqueR: driveTorqueNm * 0.5,
      rigidLock: true,
      effectiveTypeLabel: 'Заварка (Welded)',
      lockRatio: 1.0,
    };
  }

  const effectiveType: DiffType = override === 'open' ? 'open' : factoryType;
  const dOmega = omegaL - omegaR;
  const absDOmega = Math.abs(dOmega);

  if (effectiveType === 'open') {
    const internalDrag = Math.max(-4, Math.min(4, dOmega * 1.2));
    return {
      torqueL: driveTorqueNm * 0.5 - internalDrag,
      torqueR: driveTorqueNm * 0.5 + internalDrag,
      rigidLock: false,
      effectiveTypeLabel: 'Открытый (Open)',
      lockRatio: 0.05,
    };
  }

  if (effectiveType === 'viscous') {
    const slope = viscousSlope && viscousSlope > 0 ? viscousSlope : 38 + lockFactor * 55;
    const viscousTorque = Math.max(-420, Math.min(420, dOmega * slope));
    const lockRatio = Math.min(0.84, (absDOmega / 16) * (0.55 + lockFactor * 0.45));
    return {
      torqueL: driveTorqueNm * 0.5 - viscousTorque,
      torqueR: driveTorqueNm * 0.5 + viscousTorque,
      rigidLock: false,
      effectiveTypeLabel: 'Viscous LSD',
      lockRatio,
    };
  }

  if (effectiveType === 'helical' || effectiveType === 'torsen') {
    const tbr = torqueBiasRatio && torqueBiasRatio > 1 ? torqueBiasRatio : (effectiveType === 'torsen' ? 2.6 + lockFactor * 0.8 : 2.1 + lockFactor * 0.6);
    const totalRoad = roadTorqueMagL + roadTorqueMagR;
    let biasL = 0.5;
    if (totalRoad > 40 && Math.abs(driveTorqueNm) > 25) {
      const tractionShareL = roadTorqueMagL / totalRoad;
      const maxShare = tbr / (tbr + 1);
      const minShare = 1 - maxShare;
      const blend = Math.min(1, Math.abs(driveTorqueNm) / 280);
      const desired = Math.max(minShare, Math.min(maxShare, 0.5 + (tractionShareL - 0.5) * 1.6));
      biasL = 0.5 + (desired - 0.5) * blend;
    }
    const clampDrag = Math.max(-360, Math.min(360, dOmega * (18 + Math.min(1, Math.abs(driveTorqueNm) / 260) * 65 * lockFactor)));
    return {
      torqueL: driveTorqueNm * biasL - clampDrag,
      torqueR: driveTorqueNm * (1 - biasL) + clampDrag,
      rigidLock: false,
      effectiveTypeLabel: effectiveType === 'torsen' ? 'Torsen LSD' : 'Helical LSD',
      lockRatio: Math.min(0.88, (Math.abs(driveTorqueNm) / 360) * (0.55 + lockFactor * 0.35)),
    };
  }

  // Mechanical clutch LSD (1-way locks on accel only, 2-way locks on both accel & decel)
  const isAccel = driveTorqueNm >= 0;
  const activeRamp = effectiveType === 'mechanical_2way'
    ? 1.0
    : isAccel
      ? 1.0
      : 0.15;
  const preloadNm = 65 + lockFactor * 75;
  const rampTorque = preloadNm + Math.abs(driveTorqueNm) * (0.45 + lockFactor * 0.4) * activeRamp;
  const lockTorque = Math.sign(dOmega) * Math.min(rampTorque, absDOmega * 140);

  return {
    torqueL: driveTorqueNm * 0.5 - lockTorque,
    torqueR: driveTorqueNm * 0.5 + lockTorque,
    rigidLock: false,
    effectiveTypeLabel: effectiveType === 'mechanical_2way' ? 'Clutch LSD 2-way' : 'Clutch LSD 1-way',
    lockRatio: Math.min(0.95, 0.3 + activeRamp * 0.55 * lockFactor),
  };
}
