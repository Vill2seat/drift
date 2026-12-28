import type { SurfaceProperties } from './types.ts';

export interface TireInput {
  /** Vertical normal load on the tire in Newtons (Fz >= 0) */
  loadN: number;
  /** Wheel contact patch longitudinal velocity in wheel frame (m/s) */
  vx: number;
  /** Wheel contact patch lateral velocity in wheel frame (m/s) */
  vy: number;
  /** Wheel angular velocity (rad/s) */
  omega: number;
  /** Loaded wheel radius (m) */
  radiusM: number;
  /** Tire width in mm (used to scale peak stiffness/grip modestly) */
  widthMm: number;
  /** Static + dynamic camber angle in degrees (negative = top tilted inward) */
  camberDeg: number;
  /** Tire pressure in bar */
  pressureBar: number;
  /** Surface friction & shape properties */
  surface: SurfaceProperties;
  /** Baseline tire compound grip scalar from factory spec */
  compoundGrip: number;
  /** Reference static load for load-sensitivity calculation (N) */
  nominalLoadN: number;
  /** Extra side sign (-1 left, +1 right) for camber thrust direction */
  side: -1 | 1;
  /** Optional per-car Pacejka lateral stiffness factor B */
  pacejkaB?: number;
  /** Optional per-car steering pneumatic trail (m) */
  pneumaticTrailM?: number;
}

export interface TireOutput {
  /** Longitudinal force in wheel frame (+forward, -braking) in N */
  fx: number;
  /** Lateral force in wheel frame (+right) in N */
  fy: number;
  /** Self-aligning torque Mz around kingpin (N·m) */
  mz: number;
  /** Slip angle alpha (rad) */
  slipAngleRad: number;
  /** Longitudinal slip ratio kappa */
  slipRatio: number;
  /** Normalized friction-circle saturation (0..1) */
  saturation: number;
}

/**
 * Pacejka Magic Formula helper: D * sin(C * atan(B*x - E*(B*x - atan(B*x))))
 */
function pacejka(x: number, B: number, C: number, E: number): number {
  const bx = B * x;
  return Math.sin(C * Math.atan(bx - E * (bx - Math.atan(bx))));
}

/**
 * Evaluates a single tire using a Pacejka-inspired combined-slip friction ellipse
 * with vertical load sensitivity, camber thrust/grip, and tire pressure effects.
 */
export function evaluateTireForces(input: TireInput): TireOutput {
  const { loadN, vx, vy, omega, radiusM, widthMm, camberDeg, pressureBar, surface, compoundGrip, nominalLoadN, side, pacejkaB = 9.2, pneumaticTrailM = 0.042 } = input;

  if (loadN <= 1) {
    return { fx: 0, fy: 0, mz: 0, slipAngleRad: 0, slipRatio: 0, saturation: 0 };
  }

  // Regularized reference speed prevents low-speed singularity / oscillation around 0 m/s
  const vRef = Math.max(Math.abs(vx), 1.4);
  const wheelSpeed = omega * radiusM;

  // Longitudinal slip ratio kappa = (ω·R - vx) / max(|vx|, |ω·R|, vMin)
  const kappaDenom = Math.max(Math.abs(vx), Math.abs(wheelSpeed), 1.8);
  const rawKappa = (wheelSpeed - vx) / kappaDenom;
  const slipRatio = Math.max(-2.5, Math.min(2.5, rawKappa));

  // Tire slip angle alpha (rad). When tire moves forward (+vx) and slides right (+vy),
  // tire generates negative lateral force opposing the slip.
  const slipAngleRad = Math.atan2(vy, vRef);

  // Load sensitivity: heavier load yields more total force, but slightly lower μ per Newton.
  // This is what makes weight transfer produce real understeer / oversteer!
  const loadRatio = loadN / Math.max(1000, nominalLoadN);
  const loadSens = Math.max(0.76, Math.min(1.16, 1.0 - 0.14 * (loadRatio - 1.0)));

  // Tire width effect (subtle realistic scaling around 205mm)
  const widthFactor = 1.0 + Math.max(-0.06, Math.min(0.08, (widthMm - 205) / 520));

  // Camber effect: negative camber improves lateral grip during high-load cornering up to ~-2.5°
  const absCamber = Math.min(4.5, Math.abs(camberDeg));
  const camberGripMult = camberDeg <= 0
    ? 1.0 + Math.min(0.08, absCamber * 0.038)
    : 1.0 - Math.min(0.09, absCamber * 0.045);

  // Subtle camber thrust pushing slightly inward when negatively cambered
  const camberThrustDeg = -camberDeg * side * 0.16;
  const effSlipAngle = slipAngleRad - (camberThrustDeg * Math.PI) / 180;

  // Tire pressure effect (nominal 2.25 bar):
  // Higher pressure slightly narrows contact patch (less lateral peak grip, sharper stiffness, slightly faster breakaway),
  // while lower pressure adds forgiving grip with slightly softer response.
  const pressDelta = pressureBar - 2.25;
  const pressGripMult = 1.0 - pressDelta * 0.095;
  const pressStiffMult = 1.0 + pressDelta * 0.12;

  const baseMu = compoundGrip * loadSens * widthFactor * camberGripMult * pressGripMult;
  const muLong = baseMu * surface.muLong;
  const muLat = baseMu * surface.muLat;

  const maxFx = loadN * muLong;
  const maxFy = loadN * muLat;

  // Pacejka stiffness factors tuned for street summer/sport tires (peak around ~7-10° slip angle, ~10-14% slip ratio)
  const BLat = pacejkaB * surface.stiffnessMult * pressStiffMult;
  const BLong = (pacejkaB + 2.2) * surface.stiffnessMult;
  const C = surface.shapeC;
  const E = surface.curvatureE;

  // Combined-slip Pacejka friction ellipse (similarity method):
  // Pure longitudinal (sy=0) gives 100% pure fx; pure lateral (sx=0) gives 100% pure fy.
  // Heavy wheelspin or locked brakes (|sX| >> 1) smoothly reduce lateral grip capacity —
  // the real physical mechanism behind power-over drift and handbrake initiation.
  const bxPeak = 1.79; // peak argument for typical street Pacejka shape (C≈1.48, E≈-0.25)
  const kPeak = bxPeak / Math.max(2.0, BLong);
  const aPeak = bxPeak / Math.max(2.0, BLat);

  const sX = slipRatio / kPeak;
  const sY = Math.sin(effSlipAngle) / aPeak;
  const sComb = Math.hypot(sX, sY);

  let fx = 0;
  let fy = 0;
  if (sComb > 1e-6) {
    const muComb = pacejka(sComb * bxPeak, 1.0, C, E);
    fx = maxFx * muComb * (sX / sComb);
    fy = -maxFy * muComb * (sY / sComb);
  }

  // Pneumatic trail self-aligning torque Mz (peaks near peak lateral force, drops off in deep slide)
  const absAlpha = Math.abs(slipAngleRad);
  const trail = pneumaticTrailM * Math.max(0, 1.0 - absAlpha / 0.48);
  const mz = -fy * trail;

  // Saturation for smoke, skidmarks, and tire audio (depends on REAL slip energy!)
  const slipEnergy = Math.hypot(Math.abs(slipRatio) * 1.35, Math.abs(Math.tan(slipAngleRad)) * 1.05);
  const lowSpeedFade = Math.min(1, Math.hypot(vx, vy, wheelSpeed) / 3.0);
  const saturation = Math.max(0, Math.min(1, ((slipEnergy - 0.16) / 0.52) * lowSpeedFade));

  return { fx, fy, mz, slipAngleRad, slipRatio, saturation };
}
