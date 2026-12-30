/**
 * Factory-accurate vehicle configuration schema for Street Drift Online.
 * Strictly separates catalog data, factory setup capabilities, visual hints, and physics parameters.
 */

export type Manufacturer = 'Nissan' | 'Toyota' | 'Mazda' | 'Honda';

export type VehicleModelStatus = 'procedural_detailed' | 'procedural_mvp' | 'blender_glb' | 'placeholder_pending';

export type DrivetrainLayout = 'RWD' | 'AWD' | 'FWD';

export type DiffType = 'open' | 'helical' | 'torsen' | 'viscous' | 'mechanical_1way' | 'mechanical_2way';

export interface RangeCapability {
  adjustable: boolean;
  min: number;
  max: number;
  step: number;
  default: number;
  unit: string;
  note?: string;
}

export interface ToggleCapability {
  available: boolean;
  default: boolean;
  label: string;
  note?: string;
}

/** Exact factory adjustment limits permitted for a specific trim/year. */
export interface FactorySetupSchema {
  camberFront: RangeCapability;
  camberRear: RangeCapability;
  toeFront: RangeCapability; // degrees (+ toe-in, - toe-out)
  toeRear: RangeCapability;
  casterFront: RangeCapability; // locked if not factory-adjustable
  tirePressureFront: RangeCapability; // bar
  tirePressureRear: RangeCapability; // bar
  damperFront: RangeCapability; // locked if fixed factory shocks
  damperRear: RangeCapability;
  lsdPreload: RangeCapability; // locked if viscous/helical/torsen/open
  weldedDiff: ToggleCapability; // mechanical operation: weld rear differential
}

export interface FactorySetupValues {
  camberFront: number;
  camberRear: number;
  toeFront: number;
  toeRear: number;
  casterFront: number;
  tirePressureFront: number;
  tirePressureRear: number;
  damperFront: number;
  damperRear: number;
  lsdPreload: number;
  diffWelded: boolean;
}

export interface EngineSpec {
  code: string;
  layout: string; // e.g. 'I4 Turbo', 'I6 Turbo', '2-Rotor Twin-Turbo'
  displacementCc: number;
  aspiration: 'NA' | 'Turbo' | 'Twin-Turbo';
  horsepowerPs: number;
  horsepowerKw: number;
  powerRpm: number;
  torqueNm: number;
  torqueRpm: number;
  redlineRpm: number;
  idleRpm: number;
  /** Relative torque response at low RPM (0..1) for spool/curve character */
  lowEndFactor: number;
  /** Relative torque retention at high RPM (0..1) */
  highEndFactor: number;
}

export interface TransmissionSpec {
  code: string;
  type: 'MT' | 'AT';
  gears: number;
  ratios: number[];
  finalDrive: number;
  reverseRatio: number;
}

export interface SuspensionSpec {
  front: string;
  rear: string;
  frontStiffness: number; // normalized spring rate feel (0.8..1.35)
  rearStiffness: number;
  rollRate: number; // body roll sensitivity multiplier
  factoryAdjustableDamping: boolean;
  steeringType: string;
  maxSteeringAngleDeg: number; // realistic factory lock
}

export interface DifferentialSpec {
  type: DiffType;
  label: string;
  factoryAdjustable: boolean;
  baseLockFactor: number; // 0.2 open .. 0.72 strong mechanical
}

export interface BrakesSpec {
  front: string;
  rear: string;
  brakePower: number; // normalized m/s² scaling
}

export interface WheelTireSpec {
  frontSize: string;
  rearSize: string;
  frontWidthMm: number;
  rearWidthMm: number;
  frontRimInch: number;
  rearRimInch: number;
  frontWheelRadiusM: number;
  rearWheelRadiusM: number;
  rimSpokes: number;
  rimColorHex: string;
}

export interface FactoryDimensions {
  lengthM: number;
  widthM: number;
  heightM: number;
  wheelBaseM: number;
  frontTrackM: number;
  rearTrackM: number;
  curbWeightKg: number;
  weightDistFrontPct: number; // e.g. 54 means 54/46 F/R
}

export interface PaintSwatch {
  name: string;
  code: string;
  hex: string;
}

export interface VehicleConfig {
  id: string;
  manufacturer: Manufacturer;
  model: string;
  generation: string;
  trim: string;
  year: number;
  market: 'JDM' | 'USDM' | 'EDM';
  displayName: string;
  playable: boolean;
  modelStatus: VehicleModelStatus;
  drivetrain: DrivetrainLayout;
  /** Optional AWD rear torque share (e.g. 0.72 for ATTESA E-TS). Ignored for RWD/FWD. */
  awdRearTorqueShare?: number;
  engineBayLocation?: 'front' | 'mid';
  bodyStyle: 'hatch' | 'coupe' | 'sedan' | 'roadster';
  visualPreset:
    | 's15'
    | 'jzx100'
    | 'r34'
    | 's13'
    | 's14'
    | 'r32'
    | 'r33'
    | 'r32_gtr'
    | 'r33_gtr'
    | 'r34_gtr'
    | 'ae86'
    | 'jzx90'
    | 'mark2_jzx90'
    | 'mark2_jzx100'
    | 'a80'
    | 'fc'
    | 'fd'
    | 'na'
    | 'nb'
    | 's2000'
    | 'nsx_na1'
    | 'civic_eg6'
    | 'integra_dc2';
  hasVisibleEngineBay: boolean;
  wingStyle: 'none' | 'lip' | 'factory_s15' | 'factory_r34' | 'factory_gtr' | 'factory_nsx' | 'factory_dc2' | 'gt' | 'ducktail';
  summary: string;
  engine: EngineSpec;
  transmission: TransmissionSpec;
  suspension: SuspensionSpec;
  differential: DifferentialSpec;
  brakes: BrakesSpec;
  wheels: WheelTireSpec;
  dimensions: FactoryDimensions;
  defaultColor: string;
  swatches: PaintSwatch[];
  setupSchema: FactorySetupSchema;
  /** Baseline tire grip calibration from factory rubber compound & width */
  physics: {
    baseFrontGrip: number;
    baseRearGrip: number;
    yawInertiaScale: number; // legacy fallback for planned cars
    driftTransitionSnappiness: number; // legacy fallback for planned cars
  };
  /** Structured real-world physical profile (populated & verified for MVP trio first). */
  physicsProfile?: VehiclePhysicsProfile;
}

export interface VehicleDimensionsGroup {
  lengthM: number;
  widthM: number;
  heightM: number;
  wheelBaseM: number;
  frontTrackM: number;
  rearTrackM: number;
  cgHeightM: number;
  cgHeightIsApprox: boolean;
}

export interface VehicleMassGroup {
  curbWeightKg: number;
  weightDistFrontPct: number;
  /** Exact yaw moment of inertia around vertical CG axis (kg·m²) */
  yawInertiaKgM2: number;
  yawInertiaIsApprox: boolean;
}

export interface AeroPhysicsConfig {
  dragCoeffCd: number;
  frontalAreaM2: number;
  cdIsApprox: boolean;
}

export interface EnginePhysicsConfig {
  /** Factory dyno/spec torque curve points: [rpm, torqueNm] sorted ascending */
  torqueCurve: [number, number][];
  idleRpm: number;
  redlineRpm: number;
  flywheelInertiaKgM2: number;
  /** Turbo spool lag constant (seconds); 0 for naturally aspirated */
  turboLagSeconds: number;
  engineBrakeBaseNm: number;
  engineBrakeHighRpmNm: number;
}

export interface TransmissionPhysicsConfig {
  ratios: number[];
  reverseRatio: number;
  finalDrive: number;
  drivetrainEfficiency: number; // e.g. 0.87 for manual FR
  shiftDurationS: number;
}

export interface DifferentialPhysicsConfig {
  type: DiffType;
  torqueBiasRatio: number; // Helical/Torsen TBR (e.g. 2.2 or 2.8)
  viscousSlope: number; // Nm per rad/s for Viscous LSD
  baseLockFactor: number;
}

export interface SuspensionPhysicsConfig {
  frontSpringNmm: number;
  rearSpringNmm: number;
  frontDamperRatio: number; // damping ratio ζ (~0.30..0.45 OEM street)
  rearDamperRatio: number;
  /** Share of total lateral roll stiffness on the front axle (0.45..0.62) */
  frontRollStiffShare: number;
  camberGainDegPerRollDegF: number;
  camberGainDegPerRollDegR: number;
  springRatesAreApprox: boolean;
}

export interface SteeringPhysicsConfig {
  lockToLockTurns: number;
  steeringRatio: number;
  maxWheelAngleDeg: number;
  pneumaticTrailM: number;
  speedSteerFalloff: number; // 0..0.4 high-speed limit
}

export interface TirePhysicsConfig {
  frontWidthMm: number;
  rearWidthMm: number;
  frontRadiusM: number;
  rearRadiusM: number;
  frontInertiaKgM2: number;
  rearInertiaKgM2: number;
  compoundMuFront: number;
  compoundMuRear: number;
  rollingResistance: number;
  pacejkaB: number;
}

export interface BrakePhysicsConfig {
  maxTotalTorqueNm: number;
  frontBias: number; // e.g. 0.68
  hasAbs: boolean;
  absTargetSlip: number; // e.g. 0.14 optimal braking slip ratio
}

export interface ReferenceBenchmarks {
  zeroToHundredS: [number, number]; // [min, max] real test range
  braking100To0M: [number, number];
  topSpeedKmhUnrestricted: number;
  sources: string[];
  notes: string[];
}

export interface VehiclePhysicsProfile {
  dimensions: VehicleDimensionsGroup;
  mass: VehicleMassGroup;
  aero: AeroPhysicsConfig;
  engine: EnginePhysicsConfig;
  transmission: TransmissionPhysicsConfig;
  differential: DifferentialPhysicsConfig;
  suspension: SuspensionPhysicsConfig;
  steering: SteeringPhysicsConfig;
  tires: TirePhysicsConfig;
  brakes: BrakePhysicsConfig;
  benchmarks: ReferenceBenchmarks;
}

/** Metadata describing reference provenance, GLB drop-in path, and license status for each vehicle */
export interface VehicleAssetMetadata {
  vehicleId: string;
  trimFullName: string;
  year: number;
  glbDropInPath: string;
  modelSource: 'procedural_production_rig' | 'blender_glb';
  licenseStatus: 'original_procedural_commercial_safe' | 'licensed_third_party_glb';
  referenceSources: string[];
  implementedParts: string[];
  externalAssetSearchNotes: string;
}

/** Multiplayer-safe compact payload referencing vehicle ID + validated factory setup */
export interface SelectedVehiclePayload {
  vehicleId: string;
  paintHex: string;
  setup: FactorySetupValues;
}
