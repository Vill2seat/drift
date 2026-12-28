/**
 * Shared pure-TypeScript physics types (zero DOM/Three.js dependencies).
 * Designed for deterministic single-player simulation and future Colyseus server reuse.
 */

export type PhysicsSurfaceId = 'asphalt' | 'wet_asphalt' | 'dirt' | 'gravel' | 'snow';

export type PhysicsWorldMode = 'track' | 'skidpad';

export type DiffOverrideMode = 'stock' | 'open' | 'welded';

export interface SurfaceProperties {
  id: PhysicsSurfaceId;
  label: string;
  /** Peak longitudinal friction multiplier (dry asphalt = 1.0) */
  muLong: number;
  /** Peak lateral friction multiplier (dry asphalt = 1.0) */
  muLat: number;
  /** Pacejka stiffness factor multiplier (lower on loose/snow = softer peak) */
  stiffnessMult: number;
  /** Pacejka shape factor adjustment (wider plateau on gravel/dirt/snow) */
  shapeC: number;
  /** Curvature factor (higher falloff on asphalt, gentler on gravel) */
  curvatureE: number;
  /** Rolling resistance coefficient */
  rollingResistance: number;
  /** Smoke/spray/dust RGB hex */
  particleColorHex: number;
  /** Whether dark rubber skidmarks are left on this surface */
  leavesRubberMarks: boolean;
  /** Visual ground tint hex for the Test Skidpad */
  groundTintHex: string;
}

export interface WheelTelemetry {
  id: 'FL' | 'FR' | 'RL' | 'RR';
  /** Vertical tire load in Newtons (Fz) */
  loadN: number;
  /** Tire slip angle in degrees (alpha) */
  slipAngleDeg: number;
  /** Longitudinal slip ratio (-1..+1+ clamped for readout, kappa) */
  slipRatio: number;
  /** Longitudinal force in Newtons (Fx) */
  fxN: number;
  /** Lateral force in Newtons (Fy) */
  fyN: number;
  /** Angular wheel velocity in rad/s */
  omega: number;
  /** Combined tire saturation / smoke intensity 0..1 */
  slipIntensity: number;
  /** Dynamic suspension compression relative to static ride height in mm (+ = compressed) */
  suspTravelMm: number;
  /** Tire grip utilization ratio 0..1+ (hypot(Fx, Fy) / maxForce) */
  gripUtil: number;
}

export interface PhysicsDiagnostics {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number;
  clutchEngagement: number; // 0..1
  fuelCut: boolean;
  bodySlipAngleDeg: number;
  frontSlipAngleDeg: number;
  rearSlipAngleDeg: number;
  avgRearSlipRatio: number;
  longG: number;
  latG: number;
  yawRateDegS: number;
  selfAlignTorqueNm: number;
  effectiveDiffType: string;
  diffLockRatio: number; // 0..1 telemetry indicator
  surfaceId: PhysicsSurfaceId;
  /** Body vertical velocity in m/s (heave + road slope rate) */
  bodyVertVelMs: number;
  /** Body heave displacement relative to static ride height in mm */
  heaveMm: number;
  /** Body roll angle in degrees */
  rollDeg: number;
  /** Body pitch angle in degrees */
  pitchDeg: number;
  wheels: [WheelTelemetry, WheelTelemetry, WheelTelemetry, WheelTelemetry];
}
