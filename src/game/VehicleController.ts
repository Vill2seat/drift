import {
  solveDifferential,
  SURFACE_CATALOG,
  evaluateTireForces,
  type DiffOverrideMode,
  type PhysicsDiagnostics,
  type PhysicsSurfaceId,
  type PhysicsWorldMode,
  type WheelTelemetry,
} from '../shared/physics/index.ts';
import { sampleRoadColliderSurface } from '../shared/roadCollider.ts';
import { findClosestTrackPoint, sampleRoadSurfaceY, type BuiltTrackData } from '../shared/trackMath.ts';
import type { SurfaceType, TrackSample } from '../shared/types.ts';
import { resolvePhysicsProfile } from '../shared/vehicles/resolveProfile.ts';
import {
  getFactoryDefaultSetup,
  validateAndClampSetup,
  type FactorySetupValues,
  type VehicleConfig,
  type VehiclePhysicsProfile,
} from '../shared/vehicles/index.ts';

export interface VehicleInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake: boolean;
}

export interface WheelVisualState {
  omega: number;
  spinRad: number;
  steerRad: number; // positive = right in physics (+delta)
  loadN: number;
  slipAngleDeg: number;
  slipRatio: number;
  fxN: number;
  fyN: number;
  slipIntensity: number;
  suspTravelMm: number;
  gripUtil: number;
}

export interface VehiclePhysicsState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number; // radians, 0 faces -Z, +yaw turns LEFT (right-handed Y-up)
  angularVel: number; // rad/s
  forwardSpeed: number; // m/s (positive forward)
  lateralSpeed: number; // m/s (positive sliding right)
  speedMs: number;
  speedKmh: number;
  slipAngleRad: number;
  slipAngleDeg: number;
  /** Physical front wheel steer angle (radians, + = LEFT in Three.js Y-up rotation) */
  steerAngleRad: number;
  /** Physical right-positive steering wheel angle in radians */
  frontSteerDeltaRad: number;
  rpm: number;
  gear: number; // -1 = R, 1..gears
  clutchEngagement: number; // 0..1
  fuelCut: boolean;
  /** Legacy average spin angle for compatibility */
  wheelSpinRad: number;
  /** Individual wheel states: [FL, FR, RL, RR] */
  wheels: [WheelVisualState, WheelVisualState, WheelVisualState, WheelVisualState];
  rollRad: number;
  pitchRad: number;
  heaveOffset: number;
  bodyVertVelMs: number;
  roadPitchRad: number;
  roadRollRad: number;
  longAccelMs2: number;
  latAccelMs2: number;
  selfAlignTorqueNm: number;
  surface: SurfaceType;
  surfaceId: PhysicsSurfaceId;
  wallImpact: number;
  trackIndex: number;
  trackS: number;
  lateralOffset: number;
  wrongWay: boolean;
  bank: number;
  slope: number;
  sample: TrackSample;
  diffLockActive: number; // 0..1 telemetry ratio
  effectiveDiffLabel: string;
}

export interface InterpolatedPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  rollRad: number;
  pitchRad: number;
  heaveOffset: number;
  roadPitchRad: number;
  roadRollRad: number;
  steerAngleRad: number;
  wheelSpinRad: [number, number, number, number];
}

const FIXED_DT = 1 / 120; // 120 Hz deterministic fixed physics step
const MAX_FRAME_DT = 0.05; // Clamp prevents spiral of death on tab switches
const GRAVITY = 9.81;
const AIR_DENSITY = 1.225;

/**
 * Full 4-wheel Pacejka-inspired rigid-body RWD drift physics engine.
 * - Zero artificial targetYawRate or powerOver velocity hacks.
 * - Fixed 120 Hz timestep with render-state interpolation (FPS-independent).
 * - Separate engine flywheel, clutch, transmission, differential, suspension, and tire modules.
 */
export class VehicleController {
  public state: VehiclePhysicsState;
  private prevPose: InterpolatedPose;
  private accumulator = 0;

  private spec: VehicleConfig;
  private profile: VehiclePhysicsProfile;
  private setup: FactorySetupValues;
  private track: BuiltTrackData;
  private worldMode: PhysicsWorldMode = 'track';
  private skidpadSurfaceId: PhysicsSurfaceId = 'asphalt';
  private diffOverride: DiffOverrideMode = 'stock';

  private rollVel = 0;
  private pitchVel = 0;
  private heaveVel = 0;
  private shiftTimer = 0;
  private shiftCooldown = 0;
  private shiftDirection: -1 | 0 | 1 = 0;
  private fuelCutTimer = 0;
  private engineOmega = 90; // rad/s
  private boostSpool = 0; // 0..1 turbo spool state
  private smoothedSteer = 0; // -1 (left) .. +1 (right)
  private lastAx = 0;
  private lastAy = 0;
  private lastMz = 0;
  private filteredAx = 0;
  private filteredAy = 0;
  private currentSteerInput = 0;

  constructor(track: BuiltTrackData, spec: VehicleConfig, setup?: FactorySetupValues) {
    this.track = track;
    this.spec = spec;
    this.profile = resolvePhysicsProfile(spec);
    this.setup = setup ? validateAndClampSetup(spec, setup) : getFactoryDefaultSetup(spec);
    this.state = this.createInitialState();
    this.prevPose = this.capturePose();
  }

  public setWorldMode(mode: PhysicsWorldMode): void {
    this.worldMode = mode;
    this.resetToStart();
  }

  public getWorldMode(): PhysicsWorldMode {
    return this.worldMode;
  }

  public setSkidpadSurface(surfaceId: PhysicsSurfaceId): void {
    this.skidpadSurfaceId = surfaceId;
  }

  public getSkidpadSurface(): PhysicsSurfaceId {
    return this.skidpadSurfaceId;
  }

  public setDiffOverride(override: DiffOverrideMode): void {
    this.diffOverride = override;
  }

  public getDiffOverride(): DiffOverrideMode {
    return this.diffOverride;
  }

  public setVehicle(spec: VehicleConfig, setup?: FactorySetupValues): void {
    this.spec = spec;
    this.profile = resolvePhysicsProfile(spec);
    this.setup = setup ? validateAndClampSetup(spec, setup) : getFactoryDefaultSetup(spec);
    this.engineOmega = (this.profile.engine.idleRpm * Math.PI) / 30;
    this.boostSpool = 0;
  }

  public setSetup(setup: FactorySetupValues): void {
    this.setup = validateAndClampSetup(this.spec, setup);
  }

  public getSetup(): FactorySetupValues {
    return { ...this.setup };
  }

  public getSpec(): VehicleConfig {
    return this.spec;
  }

  private createZeroWheels(): [WheelVisualState, WheelVisualState, WheelVisualState, WheelVisualState] {
    const mass = this.spec.dimensions.curbWeightKg;
    const fPct = this.spec.dimensions.weightDistFrontPct / 100;
    const fzF = (mass * GRAVITY * fPct) * 0.5;
    const fzR = (mass * GRAVITY * (1 - fPct)) * 0.5;
    return [
      { omega: 0, spinRad: 0, steerRad: 0, loadN: fzF, slipAngleDeg: 0, slipRatio: 0, fxN: 0, fyN: 0, slipIntensity: 0, suspTravelMm: 0, gripUtil: 0 },
      { omega: 0, spinRad: 0, steerRad: 0, loadN: fzF, slipAngleDeg: 0, slipRatio: 0, fxN: 0, fyN: 0, slipIntensity: 0, suspTravelMm: 0, gripUtil: 0 },
      { omega: 0, spinRad: 0, steerRad: 0, loadN: fzR, slipAngleDeg: 0, slipRatio: 0, fxN: 0, fyN: 0, slipIntensity: 0, suspTravelMm: 0, gripUtil: 0 },
      { omega: 0, spinRad: 0, steerRad: 0, loadN: fzR, slipAngleDeg: 0, slipRatio: 0, fxN: 0, fyN: 0, slipIntensity: 0, suspTravelMm: 0, gripUtil: 0 },
    ];
  }

  private createInitialState(): VehiclePhysicsState {
    const isSkidpad = this.worldMode === 'skidpad';
    const startSample = this.track.samples[Math.min(6, this.track.samples.length - 1)];
    const yaw = isSkidpad ? 0 : Math.atan2(-startSample.tangent.x, -startSample.tangent.z);
    const x = isSkidpad ? 0 : startSample.pos.x;
    const y = isSkidpad ? 0 : startSample.pos.y;
    const z = isSkidpad ? 40 : startSample.pos.z;
    const surfaceId: PhysicsSurfaceId = isSkidpad ? this.skidpadSurfaceId : 'asphalt';

    this.engineOmega = (this.profile.engine.idleRpm * Math.PI) / 30;
    this.boostSpool = 0;
    this.rollVel = 0;
    this.pitchVel = 0;
    this.heaveVel = 0;
    this.shiftTimer = 0;
    this.shiftCooldown = 0;
    this.shiftDirection = 0;
    this.fuelCutTimer = 0;
    this.smoothedSteer = 0;
    this.lastAx = 0;
    this.lastAy = 0;
    this.lastMz = 0;
    this.filteredAx = 0;
    this.filteredAy = 0;
    this.accumulator = 0;

    return {
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw,
      angularVel: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      speedMs: 0,
      speedKmh: 0,
      slipAngleRad: 0,
      slipAngleDeg: 0,
      steerAngleRad: 0,
      frontSteerDeltaRad: 0,
      rpm: this.spec.engine.idleRpm,
      gear: 1,
      clutchEngagement: 1,
      fuelCut: false,
      wheelSpinRad: 0,
      wheels: this.createZeroWheels(),
      rollRad: 0,
      pitchRad: 0,
      heaveOffset: 0,
      bodyVertVelMs: 0,
      roadPitchRad: 0,
      roadRollRad: 0,
      longAccelMs2: 0,
      latAccelMs2: 0,
      selfAlignTorqueNm: 0,
      surface: 'asphalt',
      surfaceId,
      wallImpact: 0,
      trackIndex: 6,
      trackS: isSkidpad ? 0 : startSample.s,
      lateralOffset: 0,
      wrongWay: false,
      bank: isSkidpad ? 0 : startSample.bank,
      slope: isSkidpad ? 0 : startSample.slope,
      sample: startSample,
      diffLockActive: this.setup.diffWelded ? 1.0 : this.spec.differential.baseLockFactor,
      effectiveDiffLabel: this.setup.diffWelded ? 'Заварка (Welded)' : this.spec.differential.label,
    };
  }

  public resetToStart(): void {
    this.state = this.createInitialState();
    this.prevPose = this.capturePose();
  }

  /**
   * Places the vehicle cleanly on a staggered 2-column starting grid slot (0..7)
   * so up to 8 multiplayer cars spawn without overlapping.
   */
  public spawnAtGridSlot(slotIndex: number): void {
    this.resetToStart();
    const clampedSlot = Math.max(0, Math.min(7, Math.floor(slotIndex)));
    const row = Math.floor(clampedSlot / 2);
    const col = clampedSlot % 2 === 0 ? -1 : 1;
    const baseSampleIdx = Math.max(4, Math.min(this.track.samples.length - 12, 8 - row * 2));
    const sm = this.track.samples[baseSampleIdx];
    const lat = col * Math.min(2.6, Math.max(1.8, sm.width * 0.24));
    const startX = sm.pos.x + sm.right.x * lat;
    const startZ = sm.pos.z + sm.right.z * lat;
    const hit = this.track.collider
      ? sampleRoadColliderSurface(this.track.collider, startX, sm.pos.y, startZ)
      : null;
    const startY = hit ? hit.y : sampleRoadSurfaceY(sm, lat);

    this.state.x = startX;
    this.state.y = startY;
    this.state.z = startZ;
    this.state.yaw = Math.atan2(-sm.tangent.x, -sm.tangent.z);
    this.state.trackIndex = baseSampleIdx;
    this.state.trackS = sm.s;
    this.state.lateralOffset = lat;
    this.state.bank = hit ? hit.bank : sm.bank;
    this.state.slope = hit ? hit.slope : sm.slope;
    this.state.sample = sm;
    this.prevPose = this.capturePose();
  }

  /** Soft horizontal impulse used by the authoritative server for car-to-car separation. */
  public applyExternalImpulse(dx: number, dz: number, dvx: number, dvz: number): void {
    this.state.x += dx;
    this.state.z += dz;
    this.state.vx += dvx;
    this.state.vz += dvz;
    const fx = -Math.sin(this.state.yaw);
    const fz = -Math.cos(this.state.yaw);
    const rx = Math.cos(this.state.yaw);
    const rz = -Math.sin(this.state.yaw);
    this.state.forwardSpeed = this.state.vx * fx + this.state.vz * fz;
    this.state.lateralSpeed = this.state.vx * rx + this.state.vz * rz;
    this.state.speedMs = Math.hypot(this.state.vx, this.state.vz);
    this.state.speedKmh = this.state.speedMs * 3.6;
  }

  /**
   * Restores core kinematic state from a compact authoritative server snapshot
   * during client-side prediction rollback & replay.
   */
  public applyAuthoritativeCorrection(auth: {
    x: number;
    y: number;
    z: number;
    vx: number;
    vz: number;
    yaw: number;
    angularVel: number;
    speedKmh: number;
    rpm: number;
    gear: number;
    steerAngle: number;
    roadPitch: number;
    roadRoll: number;
    trackS: number;
    lateralOffset: number;
  }): void {
    const s = this.state;
    s.x = auth.x;
    s.y = auth.y;
    s.z = auth.z;
    s.vx = auth.vx;
    s.vz = auth.vz;
    s.yaw = auth.yaw;
    s.angularVel = auth.angularVel;
    s.steerAngleRad = auth.steerAngle;
    s.roadPitchRad = auth.roadPitch;
    s.roadRollRad = auth.roadRoll;
    s.trackS = auth.trackS;
    s.lateralOffset = auth.lateralOffset;

    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    const rx = Math.cos(s.yaw);
    const rz = -Math.sin(s.yaw);
    s.forwardSpeed = s.vx * fx + s.vz * fz;
    s.lateralSpeed = s.vx * rx + s.vz * rz;
    s.speedMs = Math.hypot(s.vx, s.vz);
    s.speedKmh = s.speedMs * 3.6;
    s.gear = auth.gear;
    s.rpm = Math.max(this.spec.engine.idleRpm, Math.min(this.spec.engine.redlineRpm, auth.rpm));
    this.engineOmega = (s.rpm * Math.PI) / 30;
    const wR = Math.max(0.2, this.spec.wheels.rearWheelRadiusM);
    const wOmega = s.forwardSpeed / wR;
    for (const w of s.wheels) {
      w.omega = wOmega;
    }
    if (this.worldMode !== 'skidpad') {
      const closest = findClosestTrackPoint(this.track, s.x, s.y, s.z);
      s.trackIndex = closest.index;
      s.sample = closest.sample;
      s.bank = closest.sample.bank;
      s.slope = closest.sample.slope;
    }
    this.prevPose = this.capturePose();
  }

  /** Instant proving-ground scenarios for testing acceleration, braking, cornering, and drift. */
  public resetSkidpadScenario(preset: 'standing' | 'rolling_80' | 'drift_entry'): void {
    this.worldMode = 'skidpad';
    this.resetToStart();
    if (preset === 'standing') {
      this.state.x = 0;
      this.state.z = 85;
      this.state.yaw = 0;
      return;
    }
    if (preset === 'rolling_80') {
      const vMs = 80 / 3.6;
      const wR = this.spec.wheels.rearWheelRadiusM;
      this.state.x = 0;
      this.state.z = 60;
      this.state.yaw = 0;
      this.state.vz = -vMs;
      this.state.forwardSpeed = vMs;
      this.state.speedMs = vMs;
      this.state.speedKmh = 80;
      this.state.gear = 2;
      const omega = vMs / wR;
      for (const w of this.state.wheels) w.omega = omega;
      this.engineOmega = omega * this.spec.transmission.ratios[1] * this.spec.transmission.finalDrive;
      this.state.rpm = Math.min(this.spec.engine.redlineRpm, (this.engineOmega * 30) / Math.PI);
      this.prevPose = this.capturePose();
      return;
    }
    // 'drift_entry' — entering 30m skidpad circle tangentially at 68 km/h with slight initial slip
    const vMs = 68 / 3.6;
    const wR = this.spec.wheels.rearWheelRadiusM;
    this.state.x = 28;
    this.state.z = 0;
    this.state.yaw = -0.18;
    this.state.vx = 2.8;
    this.state.vz = -vMs;
    this.state.forwardSpeed = vMs;
    this.state.speedMs = Math.hypot(this.state.vx, this.state.vz);
    this.state.speedKmh = this.state.speedMs * 3.6;
    this.state.gear = 2;
    const omega = (vMs * 1.18) / wR;
    this.state.wheels[0].omega = vMs / this.spec.wheels.frontWheelRadiusM;
    this.state.wheels[1].omega = vMs / this.spec.wheels.frontWheelRadiusM;
    this.state.wheels[2].omega = omega;
    this.state.wheels[3].omega = omega;
    this.engineOmega = Math.min(
      (this.spec.engine.redlineRpm * 0.9 * Math.PI) / 30,
      omega * this.spec.transmission.ratios[1] * this.spec.transmission.finalDrive,
    );
    this.state.rpm = (this.engineOmega * 30) / Math.PI;
    this.prevPose = this.capturePose();
  }

  public recoverToRoad(): void {
    if (this.worldMode === 'skidpad') {
      this.resetToStart();
      return;
    }
    const s = this.state.sample;
    const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
    this.state.x = s.pos.x;
    this.state.z = s.pos.z;
    this.state.y = s.pos.y;
    this.state.vx = 0;
    this.state.vy = 0;
    this.state.vz = 0;
    this.state.yaw = yaw;
    this.state.angularVel = 0;
    this.state.forwardSpeed = 0;
    this.state.lateralSpeed = 0;
    this.state.speedMs = 0;
    this.state.speedKmh = 0;
    this.state.slipAngleRad = 0;
    this.state.slipAngleDeg = 0;
    this.state.wallImpact = 0;
    this.state.gear = 1;
    this.engineOmega = (this.spec.engine.idleRpm * Math.PI) / 30;
    this.state.rpm = this.spec.engine.idleRpm;
    for (const w of this.state.wheels) {
      w.omega = 0;
      w.slipRatio = 0;
      w.slipAngleDeg = 0;
      w.slipIntensity = 0;
    }
    this.prevPose = this.capturePose();
  }

  private capturePose(): InterpolatedPose {
    const s = this.state;
    return {
      x: s.x,
      y: s.y,
      z: s.z,
      yaw: s.yaw,
      rollRad: s.rollRad,
      pitchRad: s.pitchRad,
      heaveOffset: s.heaveOffset,
      roadPitchRad: s.roadPitchRad,
      roadRollRad: s.roadRollRad,
      steerAngleRad: s.steerAngleRad,
      wheelSpinRad: [
        s.wheels[0].spinRad,
        s.wheels[1].spinRad,
        s.wheels[2].spinRad,
        s.wheels[3].spinRad,
      ],
    };
  }

  /** Smoothly interpolated visual pose between last two fixed 120 Hz ticks. */
  public getInterpolatedPose(): InterpolatedPose {
    const alpha = Math.max(0, Math.min(1, this.accumulator / FIXED_DT));
    const p = this.prevPose;
    const c = this.state;

    // Shortest-angle yaw lerp
    let dYaw = c.yaw - p.yaw;
    while (dYaw > Math.PI) dYaw -= Math.PI * 2;
    while (dYaw < -Math.PI) dYaw += Math.PI * 2;

    return {
      x: p.x + (c.x - p.x) * alpha,
      y: p.y + (c.y - p.y) * alpha,
      z: p.z + (c.z - p.z) * alpha,
      yaw: p.yaw + dYaw * alpha,
      rollRad: p.rollRad + (c.rollRad - p.rollRad) * alpha,
      pitchRad: p.pitchRad + (c.pitchRad - p.pitchRad) * alpha,
      heaveOffset: p.heaveOffset + (c.heaveOffset - p.heaveOffset) * alpha,
      roadPitchRad: p.roadPitchRad + (c.roadPitchRad - p.roadPitchRad) * alpha,
      roadRollRad: p.roadRollRad + (c.roadRollRad - p.roadRollRad) * alpha,
      steerAngleRad: p.steerAngleRad + (c.steerAngleRad - p.steerAngleRad) * alpha,
      wheelSpinRad: [
        p.wheelSpinRad[0] + (c.wheels[0].spinRad - p.wheelSpinRad[0]) * alpha,
        p.wheelSpinRad[1] + (c.wheels[1].spinRad - p.wheelSpinRad[1]) * alpha,
        p.wheelSpinRad[2] + (c.wheels[2].spinRad - p.wheelSpinRad[2]) * alpha,
        p.wheelSpinRad[3] + (c.wheels[3].spinRad - p.wheelSpinRad[3]) * alpha,
      ],
    };
  }

  public getDiagnostics(): PhysicsDiagnostics {
    const s = this.state;
    const mk = (id: 'FL' | 'FR' | 'RL' | 'RR', idx: number): WheelTelemetry => {
      const w = s.wheels[idx];
      return {
        id,
        loadN: Math.round(w.loadN),
        slipAngleDeg: Number(w.slipAngleDeg.toFixed(1)),
        slipRatio: Number(w.slipRatio.toFixed(2)),
        fxN: Math.round(w.fxN),
        fyN: Math.round(w.fyN),
        omega: Number(w.omega.toFixed(1)),
        slipIntensity: Number(w.slipIntensity.toFixed(2)),
        suspTravelMm: Number(w.suspTravelMm.toFixed(1)),
        gripUtil: Number(w.gripUtil.toFixed(2)),
      };
    };

    const frontSlip = (s.wheels[0].slipAngleDeg + s.wheels[1].slipAngleDeg) * 0.5;
    const rearSlip = (s.wheels[2].slipAngleDeg + s.wheels[3].slipAngleDeg) * 0.5;
    const avgRearRatio = (s.wheels[2].slipRatio + s.wheels[3].slipRatio) * 0.5;

    return {
      speedKmh: Math.round(s.speedKmh),
      rpm: Math.round(s.rpm),
      maxRpm: this.spec.engine.redlineRpm,
      gear: s.gear,
      clutchEngagement: Number(s.clutchEngagement.toFixed(2)),
      fuelCut: s.fuelCut,
      bodySlipAngleDeg: Number(s.slipAngleDeg.toFixed(1)),
      frontSlipAngleDeg: Number(frontSlip.toFixed(1)),
      rearSlipAngleDeg: Number(rearSlip.toFixed(1)),
      avgRearSlipRatio: Number(avgRearRatio.toFixed(2)),
      longG: Number((s.longAccelMs2 / GRAVITY).toFixed(2)),
      latG: Number((s.latAccelMs2 / GRAVITY).toFixed(2)),
      yawRateDegS: Number(((s.angularVel * 180) / Math.PI).toFixed(1)),
      selfAlignTorqueNm: Math.round(s.selfAlignTorqueNm),
      effectiveDiffType: s.effectiveDiffLabel,
      diffLockRatio: Number(s.diffLockActive.toFixed(2)),
      surfaceId: s.surfaceId,
      bodyVertVelMs: Number(s.bodyVertVelMs.toFixed(3)),
      heaveMm: Number((s.heaveOffset * 1000).toFixed(1)),
      rollDeg: Number(((s.rollRad * 180) / Math.PI).toFixed(1)),
      pitchDeg: Number(((s.pitchRad * 180) / Math.PI).toFixed(1)),
      wheels: [mk('FL', 0), mk('FR', 1), mk('RL', 2), mk('RR', 3)],
    };
  }

  /**
   * Advances simulation using a strictly fixed 120 Hz accumulator.
   * Output is identical whether rendered at 30 FPS, 60 FPS, or 144 FPS.
   */
  public step(rawDt: number, input: VehicleInput): void {
    const dt = Math.min(Math.max(rawDt, 0), MAX_FRAME_DT);
    if (dt <= 0) return;

    this.currentSteerInput = input.steer;
    this.accumulator += dt;
    let peakImpact = 0;

    while (this.accumulator >= FIXED_DT) {
      this.prevPose = this.capturePose();
      this.stepFixed(FIXED_DT, input);
      if (this.state.wallImpact > peakImpact) {
        peakImpact = this.state.wallImpact;
      }
      this.accumulator -= FIXED_DT;
    }
    this.state.wallImpact = peakImpact;
  }

  /** Multi-point factory torque curve interpolation + realistic turbo spool lag */
  private sampleEngineTorque(rpm: number, throttle: number, dt: number): number {
    const eng = this.profile.engine;
    const curve = eng.torqueCurve;

    let maxPositiveTorque = curve[curve.length - 1][1];
    if (rpm <= curve[0][0]) {
      maxPositiveTorque = curve[0][1];
    } else {
      for (let i = 0; i < curve.length - 1; i++) {
        const [r0, t0] = curve[i];
        const [r1, t1] = curve[i + 1];
        if (rpm >= r0 && rpm <= r1) {
          const u = (rpm - r0) / Math.max(1, r1 - r0);
          maxPositiveTorque = t0 + (t1 - t0) * u;
          break;
        }
      }
    }

    // First-order turbo spool lag (NA engines respond instantly!)
    if (eng.turboLagSeconds > 0.005) {
      const targetSpool = throttle * Math.min(1, Math.max(0.18, (rpm - eng.idleRpm) / 2200));
      const tau = targetSpool > this.boostSpool ? eng.turboLagSeconds : eng.turboLagSeconds * 0.45;
      this.boostSpool += (targetSpool - this.boostSpool) * Math.min(1, dt / tau);
      // Naturally aspirated base (~62% of peak) + boosted portion
      maxPositiveTorque *= 0.62 + 0.38 * (this.boostSpool / Math.max(0.05, throttle || 1));
    }

    if (this.fuelCutTimer > 0) {
      return -8 - (rpm / eng.redlineRpm) * 14;
    }

    const closedThrottleDrag = -eng.engineBrakeBaseNm - (rpm / eng.redlineRpm) * (eng.engineBrakeHighRpmNm - eng.engineBrakeBaseNm);
    return closedThrottleDrag + throttle * (maxPositiveTorque - closedThrottleDrag);
  }

  private stepFixed(dt: number, input: VehicleInput): void {
    const s = this.state;
    const p = this.profile;
    const st = this.setup;
    const dims = p.dimensions;

    const mass = p.mass.curbWeightKg;
    const wb = dims.wheelBaseM;
    const fPct = p.mass.weightDistFrontPct / 100;
    const a = wb * (1 - fPct); // CG to front axle (m)
    const b = wb * fPct;       // CG to rear axle (m)
    const halfTrF = dims.frontTrackM * 0.5;
    const halfTrR = dims.rearTrackM * 0.5;
    const cgHeight = dims.cgHeightM;
    const Izz = p.mass.yawInertiaKgM2;

    const wheelRF = p.tires.frontRadiusM;
    const wheelRR = p.tires.rearRadiusM;
    const wheelInertiaF = p.tires.frontInertiaKgM2;
    const wheelInertiaR = p.tires.rearInertiaKgM2;
    const engineInertia = p.engine.flywheelInertiaKgM2;

    // 1. Surface lookup
    let surfaceId: PhysicsSurfaceId = 'asphalt';
    let legacySurface: SurfaceType = 'asphalt';
    let sample = s.sample;
    let closestIdx = s.trackIndex;
    let latOffset = 0;

    let surfaceNormal: { x: number; y: number; z: number } | null = null;
    if (this.worldMode === 'skidpad') {
      surfaceId = this.skidpadSurfaceId;
      legacySurface = surfaceId === 'gravel' || surfaceId === 'dirt' ? 'shoulder' : 'asphalt';
    } else {
      const closest = findClosestTrackPoint(this.track, s.x, s.y, s.z, s.trackIndex);
      sample = closest.sample;
      closestIdx = closest.index;
      latOffset = closest.lateralOffset;

      const cHit = this.track.collider
        ? sampleRoadColliderSurface(this.track.collider, s.x, s.y, s.z)
        : null;
      if (cHit) {
        surfaceNormal = cHit.normal;
        legacySurface = cHit.surface;
        surfaceId = cHit.surface === 'shoulder' ? 'gravel' : 'asphalt';
      } else {
        const halfRoad = sample.width * 0.5;
        if (Math.abs(latOffset) > halfRoad - 0.15) {
          legacySurface = 'shoulder';
          surfaceId = 'gravel';
        } else {
          legacySurface = 'asphalt';
          surfaceId = 'asphalt';
        }
      }
    }
    const surfaceProps = SURFACE_CATALOG[surfaceId];
    s.surfaceId = surfaceId;
    s.surface = legacySurface;

    // 2. Physical Front Steering Geometry (rack lock-to-lock + caster self-centering)
    const speed = Math.hypot(s.vx, s.vz);
    const maxSteerRad = (p.steering.maxWheelAngleDeg * Math.PI) / 180;
    const speedSteerCap = 1.0 - Math.min(p.steering.speedSteerFalloff, Math.max(0, speed - 18) / 110);
    const targetSteer = input.steer;

    // Quicker steering rack (e.g. ER34 2.75 turns vs S15/JZX100 3.1 turns) turns in faster!
    const rackQuickFactor = 3.0 / Math.max(2.0, p.steering.lockToLockTurns);
    const casterRatio = st.casterFront / 5.8;
    const alignReturnBoost = Math.max(0.75, Math.min(1.45, casterRatio));
    const steerRate =
      targetSteer !== 0
        ? (5.8 + (Math.sign(targetSteer) !== Math.sign(this.smoothedSteer) ? 3.2 : 0)) * rackQuickFactor
        : 4.8 * alignReturnBoost;

    let steerGoal = targetSteer;
    if (Math.abs(targetSteer) < 0.01 && speed > 4.0 && Math.abs(this.lastMz) > 8) {
      const alignDir = Math.max(-0.85, Math.min(0.85, (this.lastMz / 420) * alignReturnBoost));
      steerGoal = alignDir * 0.42;
    }
    this.smoothedSteer += (steerGoal - this.smoothedSteer) * Math.min(1, steerRate * dt);
    const steerDeltaRad = this.smoothedSteer * maxSteerRad * speedSteerCap; // + = RIGHT
    s.frontSteerDeltaRad = steerDeltaRad;
    s.steerAngleRad = -steerDeltaRad;

    // 3. Vehicle heading basis (fwd = -Z at yaw=0, right = +X at yaw=0)
    const fx = -Math.sin(s.yaw);
    const fz = -Math.cos(s.yaw);
    const rx = Math.cos(s.yaw);
    const rz = -Math.sin(s.yaw);

    const forwardVel = s.vx * fx + s.vz * fz;
    const lateralVel = s.vx * rx + s.vz * rz;

    // 4. Dynamic 4-Wheel Vertical Load Transfer (Fz) from real CG height, wheelbase, track & roll stiffness
    const staticF = mass * GRAVITY * fPct;
    const staticR = mass * GRAVITY * (1 - fPct);

    const dFzLong = (mass * this.filteredAx * cgHeight) / wb;
    const totalFzF = Math.max(mass * GRAVITY * 0.14, Math.min(mass * GRAVITY * 0.86, staticF - dFzLong));
    const totalFzR = Math.max(mass * GRAVITY * 0.14, Math.min(mass * GRAVITY * 0.86, staticR + dFzLong));

    const damperTrim = this.spec.suspension.factoryAdjustableDamping
      ? (st.damperFront - st.damperRear) * 0.03
      : 0;
    const frontRollStiffShare = Math.max(0.35, Math.min(0.68, p.suspension.frontRollStiffShare + damperTrim));
    const totalLatTransferF = (mass * this.filteredAy * cgHeight * frontRollStiffShare) / dims.frontTrackM;
    const totalLatTransferR = (mass * this.filteredAy * cgHeight * (1 - frontRollStiffShare)) / dims.rearTrackM;

    const minWheelFz = mass * GRAVITY * 0.035;
    const fzFL = Math.max(minWheelFz, totalFzF * 0.5 + totalLatTransferF);
    const fzFR = Math.max(minWheelFz, totalFzF * 0.5 - totalLatTransferF);
    const fzRL = Math.max(minWheelFz, totalFzR * 0.5 + totalLatTransferR);
    const fzRR = Math.max(minWheelFz, totalFzR * 0.5 - totalLatTransferR);

    // 5. Wheel Positions (posR, posF) & Camber Gain from Real Suspension Geometry
    const toeFrontRad = (st.toeFront * Math.PI) / 180;
    const toeRearRad = (st.toeRear * Math.PI) / 180;
    const rollDeg = (s.rollRad * 180) / Math.PI;
    const cgF = p.suspension.camberGainDegPerRollDegF;
    const cgR = p.suspension.camberGainDegPerRollDegR;

    const wheelSpecs = [
      { id: 'FL' as const, idx: 0, posR: -halfTrF, posF: a, delta: steerDeltaRad + toeFrontRad, r: wheelRF, wMm: p.tires.frontWidthMm, fz: fzFL, nomFz: staticF * 0.5, camber: st.camberFront + rollDeg * cgF, press: st.tirePressureFront, grip: p.tires.compoundMuFront, side: -1 as const, isFront: true },
      { id: 'FR' as const, idx: 1, posR: halfTrF, posF: a, delta: steerDeltaRad - toeFrontRad, r: wheelRF, wMm: p.tires.frontWidthMm, fz: fzFR, nomFz: staticF * 0.5, camber: st.camberFront - rollDeg * cgF, press: st.tirePressureFront, grip: p.tires.compoundMuFront, side: 1 as const, isFront: true },
      { id: 'RL' as const, idx: 2, posR: -halfTrR, posF: -b, delta: toeRearRad, r: wheelRR, wMm: p.tires.rearWidthMm, fz: fzRL, nomFz: staticR * 0.5, camber: st.camberRear + rollDeg * cgR, press: st.tirePressureRear, grip: p.tires.compoundMuRear, side: -1 as const, isFront: false },
      { id: 'RR' as const, idx: 3, posR: halfTrR, posF: -b, delta: -toeRearRad, r: wheelRR, wMm: p.tires.rearWidthMm, fz: fzRR, nomFz: staticR * 0.5, camber: st.camberRear - rollDeg * cgR, press: st.tirePressureRear, grip: p.tires.compoundMuRear, side: 1 as const, isFront: false },
    ];

    // 6. Evaluate Pacejka Tire Forces for All 4 Wheels
    let totalForceR = 0;
    let totalForceF = 0;
    let totalYawTorque = 0;
    let totalMz = 0;
    const wheelFx = [0, 0, 0, 0];
    const wheelFy = [0, 0, 0, 0];
    const roadTorque = [0, 0, 0, 0];

    for (const ws of wheelSpecs) {
      const wState = s.wheels[ws.idx];
      const vFCar = forwardVel + s.angularVel * ws.posR;
      const vRCar = lateralVel - s.angularVel * ws.posF;

      const cosD = Math.cos(ws.delta);
      const sinD = Math.sin(ws.delta);
      const vxWheel = vFCar * cosD + vRCar * sinD;
      const vyWheel = vRCar * cosD - vFCar * sinD;

      const tire = evaluateTireForces({
        loadN: ws.fz,
        vx: vxWheel,
        vy: vyWheel,
        omega: wState.omega,
        radiusM: ws.r,
        widthMm: ws.wMm,
        camberDeg: ws.camber,
        pressureBar: ws.press,
        surface: surfaceProps,
        compoundGrip: ws.grip,
        nominalLoadN: ws.nomFz,
        side: ws.side,
        pacejkaB: p.tires.pacejkaB,
        pneumaticTrailM: p.steering.pneumaticTrailM,
      });

      wheelFx[ws.idx] = tire.fx;
      wheelFy[ws.idx] = tire.fy;
      roadTorque[ws.idx] = tire.fx * ws.r;

      if (ws.isFront) {
        totalMz += tire.mz;
      }

      // Rotate tire force back into car frame
      const fCarF = tire.fx * cosD - tire.fy * sinD;
      const fCarR = tire.fx * sinD + tire.fy * cosD;

      totalForceF += fCarF;
      totalForceR += fCarR;
      // Right-handed Y-up yaw torque: tau_Y = posR * forceF - posF * forceR
      totalYawTorque += ws.posR * fCarF - ws.posF * fCarR;

      // Update wheel telemetry (including real spring deflection and grip utilization)
      const springNmm = ws.isFront ? p.suspension.frontSpringNmm : p.suspension.rearSpringNmm;
      const targetTravelMm = (ws.fz - ws.nomFz) / Math.max(10, springNmm);
      wState.suspTravelMm += (targetTravelMm - wState.suspTravelMm) * Math.min(1, 20 * dt);
      const maxTireForce = Math.max(1, ws.fz * ws.grip * Math.max(surfaceProps.muLong, surfaceProps.muLat));
      wState.gripUtil = Math.min(1.25, Math.hypot(tire.fx, tire.fy) / maxTireForce);

      wState.loadN = ws.fz;
      wState.slipAngleDeg = (tire.slipAngleRad * 180) / Math.PI;
      wState.slipRatio = tire.slipRatio;
      wState.fxN = tire.fx;
      wState.fyN = tire.fy;
      wState.slipIntensity = tire.saturation;
      wState.steerRad = ws.delta;
    }

    // 7. Engine Flywheel, Clutch, Rev Limiter & Gearbox (from real VehiclePhysicsProfile)
    if (this.fuelCutTimer > 0) this.fuelCutTimer = Math.max(0, this.fuelCutTimer - dt);
    if (this.shiftCooldown > 0) this.shiftCooldown = Math.max(0, this.shiftCooldown - dt);
    if (this.shiftTimer > 0) {
      this.shiftTimer = Math.max(0, this.shiftTimer - dt);
      if (this.shiftTimer === 0 && this.shiftDirection !== 0) {
        s.gear = Math.max(1, Math.min(p.transmission.ratios.length, s.gear + this.shiftDirection));
        this.shiftDirection = 0;
        this.shiftCooldown = 0.36;
      }
    }

    const idleOmega = (p.engine.idleRpm * Math.PI) / 30;
    const redlineOmega = (p.engine.redlineRpm * Math.PI) / 30;

    if (forwardVel < -0.5 && input.brake > 0.15 && input.throttle < 0.05) {
      s.gear = -1;
    } else if (s.gear === -1 && input.throttle > 0.15 && forwardVel > -0.5) {
      s.gear = 1;
    } else if (s.gear === 1 && forwardVel < 0.3 && input.brake > 0.25 && input.throttle < 0.05) {
      s.gear = -1;
    }

    const gearRatio = s.gear >= 1 ? p.transmission.ratios[s.gear - 1] : -p.transmission.reverseRatio;
    const finalDrive = p.transmission.finalDrive;
    const totalRatio = gearRatio * finalDrive;
    const drivetrainEff = p.transmission.drivetrainEfficiency;

    const drivetrainLayout = this.spec.drivetrain;
    const isFwd = drivetrainLayout === 'FWD';
    const isAwd = drivetrainLayout === 'AWD';
    const rearTorqueShare = isFwd ? 0 : isAwd ? (this.spec.awdRearTorqueShare ?? 0.72) : 1.0;
    const frontTorqueShare = 1.0 - rearTorqueShare;

    const avgFrontOmega = (s.wheels[0].omega + s.wheels[1].omega) * 0.5;
    const avgRearOmega = (s.wheels[2].omega + s.wheels[3].omega) * 0.5;
    const drivenOmega = avgFrontOmega * frontTorqueShare + avgRearOmega * rearTorqueShare;
    const wheelDrivenEngineOmega = drivenOmega * totalRatio;
    const groundEngineOmega = (Math.max(0, forwardVel) / wheelRR) * Math.abs(totalRatio);
    const groundRpm = (groundEngineOmega * 30) / Math.PI;

    // Real standing-launch clutch modulation: feather clutch smoothly while RPM climbs out of idle bogging zone,
    // and disengage clutch automatically when slowing below idle speed with closed throttle so brakes stop cleanly.
    const rpmAboveIdle = Math.max(0, (this.engineOmega - idleOmega) * (30 / Math.PI));
    const launchSpanRpm = Math.max(1200, p.engine.redlineRpm * 0.28);
    const launchRpmFactor = Math.max(0.16, Math.min(1.0, rpmAboveIdle / launchSpanRpm));
    const launchSpeedFactor = Math.min(1.0, Math.abs(forwardVel) / 6.5);
    const launchSlip =
      s.gear === 1 && input.throttle > 0.1
        ? Math.max(launchSpeedFactor, 0.18 + 0.82 * launchRpmFactor)
        : 1.0;

    const engineStallZone = Math.abs(groundRpm) < p.engine.idleRpm * 1.25 && input.throttle < 0.08;
    const clutchTarget =
      this.shiftTimer > 0 || input.handbrake || (engineStallZone && !(s.gear === -1 && input.brake > 0.08))
        ? 0.0
        : launchSlip;

    s.clutchEngagement += (clutchTarget - s.clutchEngagement) * Math.min(1, 22 * dt);

    const currRpm = (this.engineOmega * 30) / Math.PI;
    if (currRpm >= p.engine.redlineRpm) {
      this.fuelCutTimer = 0.055;
    }
    s.fuelCut = this.fuelCutTimer > 0;

    if (this.shiftTimer === 0 && this.shiftCooldown === 0 && s.gear >= 1 && !input.handbrake) {
      const wantUpshift =
        (groundRpm > p.engine.redlineRpm * 0.94 && input.throttle > 0.25) ||
        (currRpm > p.engine.redlineRpm * 0.98 && groundRpm > p.engine.redlineRpm * 0.85 && input.throttle > 0.5);
      if (wantUpshift && s.gear < p.transmission.ratios.length) {
        this.shiftTimer = p.transmission.shiftDurationS;
        this.shiftDirection = 1;
      } else if (groundRpm < p.engine.redlineRpm * 0.36 && s.gear > 1) {
        const lowerRatio = p.transmission.ratios[s.gear - 2] * finalDrive;
        const rpmIfDown = (Math.max(0, forwardVel) / wheelRR) * lowerRatio * (30 / Math.PI);
        if (rpmIfDown < p.engine.redlineRpm * 0.82) {
          this.shiftTimer = p.transmission.shiftDurationS * 0.85;
          this.shiftDirection = -1;
        }
      }
    }

    const engineTorque = this.sampleEngineTorque(currRpm, s.gear === -1 ? input.brake : input.throttle, dt);

    // Exact 2-body dry-clutch constraint: when |lockTorque| <= clutchCapacity, plates stay
    // statically locked (zero artificial RPM slip). Above capacity (launch/shift), clutch slips.
    const ratioSq = totalRatio * totalRatio;
    const drivenInertiaTotal =
      wheelInertiaF * 2 * frontTorqueShare + wheelInertiaR * 2 * rearTorqueShare;
    const roadTorqueDriven =
      (roadTorque[0] + roadTorque[1]) * frontTorqueShare +
      (roadTorque[2] + roadTorque[3]) * rearTorqueShare;
    const invEff = 1 / engineInertia + (ratioSq * drivetrainEff) / Math.max(0.5, drivenInertiaTotal);
    const omegaDiff = this.engineOmega - wheelDrivenEngineOmega;
    const maxCurveTorque = Math.max(...p.engine.torqueCurve.map((pt) => pt[1]));
    const isLaunchFeather = s.gear === 1 && input.throttle > 0.1 && Math.abs(forwardVel) < 8.5 && rpmAboveIdle < launchSpanRpm;
    const baseClutchCap = Math.max(460, maxCurveTorque * 2.15) * s.clutchEngagement;
    const launchCap = isLaunchFeather
      ? Math.max(25, engineTorque * (0.22 + 0.78 * launchRpmFactor))
      : baseClutchCap;
    const clutchCapacity = Math.min(baseClutchCap, launchCap);
    const lockTorque =
      (omegaDiff / dt + engineTorque / engineInertia + (totalRatio * roadTorqueDriven) / Math.max(0.5, drivenInertiaTotal)) / invEff;
    const clutchTorque = Math.max(-clutchCapacity, Math.min(clutchCapacity, lockTorque));

    this.engineOmega += ((engineTorque - clutchTorque) / engineInertia) * dt;
    this.engineOmega = Math.max(idleOmega * 0.92, Math.min(redlineOmega * 1.02, this.engineOmega));
    s.rpm = (this.engineOmega * 30) / Math.PI;

    const driveTorqueAtDiff = clutchTorque * totalRatio * drivetrainEff;
    const frontDriveTotal = driveTorqueAtDiff * frontTorqueShare;
    const rearDriveTotal = driveTorqueAtDiff * rearTorqueShare;

    // 8. Physical Differential Solver (uses car's exact TBR / viscous slope!)
    const diffOut = solveDifferential({
      driveTorqueNm: rearDriveTotal,
      omegaL: s.wheels[2].omega,
      omegaR: s.wheels[3].omega,
      factoryType: p.differential.type,
      override: this.diffOverride,
      factoryWelded: st.diffWelded,
      lockFactor: p.differential.baseLockFactor,
      roadTorqueMagL: Math.abs(roadTorque[2]),
      roadTorqueMagR: Math.abs(roadTorque[3]),
      torqueBiasRatio: p.differential.torqueBiasRatio,
      viscousSlope: p.differential.viscousSlope,
    });
    const frontDiffOut =
      frontTorqueShare > 0
        ? solveDifferential({
            driveTorqueNm: frontDriveTotal,
            omegaL: s.wheels[0].omega,
            omegaR: s.wheels[1].omega,
            factoryType: isFwd ? p.differential.type : 'open',
            override: isFwd ? this.diffOverride : 'open',
            factoryWelded: false,
            lockFactor: isFwd ? p.differential.baseLockFactor : 0,
            roadTorqueMagL: Math.abs(roadTorque[0]),
            roadTorqueMagR: Math.abs(roadTorque[1]),
            torqueBiasRatio: p.differential.torqueBiasRatio,
            viscousSlope: p.differential.viscousSlope,
          })
        : { torqueL: 0, torqueR: 0, lockRatio: 0, effectiveTypeLabel: '—', rigidLock: false };
    s.diffLockActive = isFwd ? frontDiffOut.lockRatio : diffOut.lockRatio;
    s.effectiveDiffLabel = isFwd
      ? frontDiffOut.effectiveTypeLabel
      : isAwd
        ? `ATTESA ${Math.round(frontTorqueShare * 100)}/${Math.round(rearTorqueShare * 100)} · ${diffOut.effectiveTypeLabel}`
        : diffOut.effectiveTypeLabel;

    // 9. Brakes & Factory ABS Modulation per wheel (8x wheel-spin sub-steps = 960 Hz!)
    // Eliminates explicit-Euler overshoot on low wheel inertia (I_w ≈ 1.0 kg·m²) so ABS holds
    // smooth optimal slip (-0.12..-0.18) instead of oscillating to full lockup (-1.00).
    const footBrakeInput = s.gear === -1 ? input.throttle : input.brake;
    const totalBrakeTorque = footBrakeInput * p.brakes.maxTotalTorqueNm;
    const baseBrakeF = totalBrakeTorque * p.brakes.frontBias * 0.5;
    const baseBrakeR = totalBrakeTorque * (1 - p.brakes.frontBias) * 0.5;
    const handbrakeTorqueR = input.handbrake ? 2900 : 0;
    const absActive = p.brakes.hasAbs && footBrakeInput > 0.2 && forwardVel > 2.2;

    // Unconditionally stable implicit Backward-Euler sub-step for stiff Pacejka rising slope:
    // dT_road/dω >= 0 enters denominator (I_w + dT/dω · dt), eliminating low-speed launch flip
    // and ABS lockup oscillation while leaving past-peak wheelspin/drift completely undamped.
    const integrateWheelImplicit = (
      omega: number,
      driveTorque: number,
      brakeMag: number,
      inertia: number,
      roadTorqueAt: (om: number) => number,
      stepDt: number,
    ): number => {
      const eps = 0.04;
      const t0 = roadTorqueAt(omega);
      const t1 = roadTorqueAt(omega + eps);
      const dTdOm = Math.max(0, (t1 - t0) / eps);
      const effInertia = inertia + dTdOm * stepDt;
      const freeOmega = omega + ((driveTorque - t0) / effInertia) * stepDt;
      if (brakeMag <= 0) return Math.max(-120, Math.min(240, freeOmega));
      const maxBrakeDelta = (brakeMag / effInertia) * stepDt;
      if (Math.abs(freeOmega) <= maxBrakeDelta) {
        return 0; // Passive brake stops cleanly at zero spin without reversing
      }
      const next = freeOmega - Math.sign(freeOmega) * maxBrakeDelta;
      return Math.max(-120, Math.min(240, next));
    };

    const applyAbsModulation = (baseTorque: number, slipRatio: number): number => {
      if (!absActive) return baseTorque;
      const target = p.brakes.absTargetSlip;
      if (slipRatio >= -target) return baseTorque;
      const excess = -slipRatio - target;
      const factor = Math.max(0.0, 1.0 - excess / 0.05);
      return baseTorque * factor;
    };

    const evalWheelRoadTorque = (wsIdx: number, omegaVal: number): { torque: number; slipRatio: number } => {
      const ws = wheelSpecs[wsIdx];
      const vFCar = forwardVel + s.angularVel * ws.posR;
      const vRCar = lateralVel - s.angularVel * ws.posF;
      const cosD = Math.cos(ws.delta);
      const sinD = Math.sin(ws.delta);
      const vxWheel = vFCar * cosD + vRCar * sinD;
      const vyWheel = vRCar * cosD - vFCar * sinD;
      const t = evaluateTireForces({
        loadN: ws.fz,
        vx: vxWheel,
        vy: vyWheel,
        omega: omegaVal,
        radiusM: ws.r,
        widthMm: ws.wMm,
        camberDeg: ws.camber,
        pressureBar: ws.press,
        surface: surfaceProps,
        compoundGrip: ws.grip,
        nominalLoadN: ws.nomFz,
        side: ws.side,
        pacejkaB: p.tires.pacejkaB,
        pneumaticTrailM: p.steering.pneumaticTrailM,
      });
      return { torque: t.fx * ws.r, slipRatio: t.slipRatio };
    };

    const SUB_STEPS = 8;
    const subDt = dt / SUB_STEPS;

    // Front wheels (driven on FWD & AWD cars, free-rolling on RWD)
    const frontTorques = [frontDiffOut.torqueL, frontDiffOut.torqueR];
    for (let i = 0; i < 2; i++) {
      const ws = s.wheels[i];
      let om = ws.omega;
      let lastSlip = ws.slipRatio;
      for (let sub = 0; sub < SUB_STEPS; sub++) {
        const res = evalWheelRoadTorque(i, om);
        lastSlip = res.slipRatio;
        const brakeF = applyAbsModulation(baseBrakeF, res.slipRatio);
        om = integrateWheelImplicit(om, frontTorques[i], brakeF, wheelInertiaF, (w) => evalWheelRoadTorque(i, w).torque, subDt);
      }
      ws.omega = om;
      ws.slipRatio = lastSlip;
      ws.spinRad += ws.omega * dt;
    }

    // Rear wheels (coupled if welded, independent otherwise)
    if (diffOut.rigidLock) {
      let avgOm = (s.wheels[2].omega + s.wheels[3].omega) * 0.5;
      let lastSlipL = s.wheels[2].slipRatio;
      let lastSlipR = s.wheels[3].slipRatio;
      for (let sub = 0; sub < SUB_STEPS; sub++) {
        const resL = evalWheelRoadTorque(2, avgOm);
        const resR = evalWheelRoadTorque(3, avgOm);
        lastSlipL = resL.slipRatio;
        lastSlipR = resR.slipRatio;
        const worstRearSlip = Math.min(resL.slipRatio, resR.slipRatio);
        const brakeR = input.handbrake ? baseBrakeR : applyAbsModulation(baseBrakeR, worstRearSlip);
        const totalRearBrake = brakeR * 2 + handbrakeTorqueR * 2;
        avgOm = integrateWheelImplicit(
          avgOm,
          diffOut.torqueL + diffOut.torqueR,
          totalRearBrake,
          wheelInertiaR * 2,
          (w) => evalWheelRoadTorque(2, w).torque + evalWheelRoadTorque(3, w).torque,
          subDt,
        );
        if (input.handbrake) {
          avgOm *= Math.exp(-16 * subDt);
          if (Math.abs(avgOm) < 1.2) avgOm = 0;
        }
      }
      s.wheels[2].omega = avgOm;
      s.wheels[3].omega = avgOm;
      s.wheels[2].slipRatio = lastSlipL;
      s.wheels[3].slipRatio = lastSlipR;
    } else {
      const rearTorques = [diffOut.torqueL, diffOut.torqueR];
      for (let k = 0; k < 2; k++) {
        const idx = 2 + k;
        const ws = s.wheels[idx];
        let om = ws.omega;
        let lastSlip = ws.slipRatio;
        for (let sub = 0; sub < SUB_STEPS; sub++) {
          const res = evalWheelRoadTorque(idx, om);
          lastSlip = res.slipRatio;
          const brakeR = input.handbrake ? baseBrakeR : applyAbsModulation(baseBrakeR, res.slipRatio);
          const wheelBrake = brakeR + handbrakeTorqueR;
          om = integrateWheelImplicit(
            om,
            rearTorques[k],
            wheelBrake,
            wheelInertiaR,
            (w) => evalWheelRoadTorque(idx, w).torque,
            subDt,
          );
          if (input.handbrake) {
            om *= Math.exp(-18 * subDt);
            if (Math.abs(om) < 1.2) om = 0;
          }
        }
        ws.omega = om;
        ws.slipRatio = lastSlip;
      }
    }
    s.wheels[2].spinRad += s.wheels[2].omega * dt;
    s.wheels[3].spinRad += s.wheels[3].omega * dt;
    s.wheelSpinRad = (s.wheels[2].spinRad + s.wheels[3].spinRad) * 0.5;

    // 10. Real Aerodynamic Drag (Cd * A from profile) & Rolling Resistance
    const aeroDragF = -0.5 * AIR_DENSITY * p.aero.dragCoeffCd * p.aero.frontalAreaM2 * forwardVel * Math.abs(forwardVel);
    const aeroDragR = -0.5 * AIR_DENSITY * 0.9 * dims.lengthM * dims.heightM * 0.3 * lateralVel * Math.abs(lateralVel);

    const pressRollFactor = 1.0 - (st.tirePressureFront + st.tirePressureRear - 4.5) * 0.08;
    const baseRR = surfaceId === 'asphalt' ? p.tires.rollingResistance : surfaceProps.rollingResistance;
    // SAE coast-down: tire carcass hysteresis losses grow with speed (~2x at 250 km/h)
    const speedRollingFactor = 1.0 + Math.abs(forwardVel) / 55.0;
    const rollResF = -Math.sign(forwardVel) * Math.min(Math.abs(forwardVel) * 4, 1) * baseRR * speedRollingFactor * pressRollFactor * mass * GRAVITY;

    let gravitySlopeF = 0;
    let gravityBankR = 0;
    if (this.worldMode !== 'skidpad') {
      if (surfaceNormal) {
        // Exact 3D gravity tangent projection onto the road triangle plane:
        // plane with upward normal (nx,ny,nz) accelerates downhill along (+nx, +nz) * g
        gravitySlopeF = (surfaceNormal.x * fx + surfaceNormal.z * fz) * mass * GRAVITY;
        gravityBankR = (surfaceNormal.x * rx + surfaceNormal.z * rz) * mass * GRAVITY;
      } else {
        const fwdDotT = fx * sample.tangent.x + fz * sample.tangent.z;
        gravitySlopeF = -sample.slope * fwdDotT * mass * GRAVITY * 0.65;
      }
    }

    totalForceF += aeroDragF + rollResF + gravitySlopeF;
    totalForceR += aeroDragR + gravityBankR;

    // 11. Integrate Rigid Body Translational & Rotational Motion (Pure Newton-Euler!)
    const ax = totalForceF / mass;
    const ay = totalForceR / mass;
    this.lastAx = ax;
    this.lastAy = ay;
    this.lastMz = totalMz;
    // Low-pass filter accelerations slightly for stable load-transfer calculation (prevents oscillation)
    this.filteredAx += (ax - this.filteredAx) * Math.min(1, 22 * dt);
    this.filteredAy += (ay - this.filteredAy) * Math.min(1, 22 * dt);

    const worldFx = totalForceF * fx + totalForceR * rx;
    const worldFz = totalForceF * fz + totalForceR * rz;
    s.vx += (worldFx / mass) * dt;
    s.vz += (worldFz / mass) * dt;

    // Angular yaw acceleration purely from tire forces + subtle aerodynamic yaw damping
    const aeroYawDamp = -s.angularVel * (0.12 * mass + speed * 8.0);
    s.angularVel += ((totalYawTorque + aeroYawDamp) / Izz) * dt;

    // Dead-stop clamp to prevent micro-drift jitter when parked (with or without brake)
    const nextSpeed = Math.hypot(s.vx, s.vz);
    if (nextSpeed < 0.08 && input.throttle < 0.05 && !(s.gear === -1 && input.brake > 0.05)) {
      s.vx = 0;
      s.vz = 0;
      s.angularVel *= 0.5;
    }

    s.yaw += s.angularVel * dt;
    s.x += s.vx * dt;
    s.z += s.vz * dt;

    // 12. World Boundaries / Guardrails
    let wallImpact = 0;
    if (this.worldMode === 'skidpad') {
      const bound = 148;
      if (Math.abs(s.x) > bound) {
        s.x = Math.sign(s.x) * bound;
        if (Math.sign(s.vx) === Math.sign(s.x)) s.vx *= -0.35;
      }
      if (Math.abs(s.z) > bound) {
        s.z = Math.sign(s.z) * bound;
        if (Math.sign(s.vz) === Math.sign(s.z)) s.vz *= -0.35;
      }
      s.y = 0;
      s.vy = 0;
      s.bank = 0;
      s.slope = 0;
      s.roadPitchRad = 0;
      s.roadRollRad = 0;
      s.trackS = 0;
      s.lateralOffset = 0;
      s.wrongWay = false;
    } else {
      const post = findClosestTrackPoint(this.track, s.x, s.y, s.z, closestIdx);
      const pSample = post.sample;
      const maxLatOffset = pSample.width * 0.5 + pSample.shoulderWidth - 0.95;

      if (Math.abs(post.lateralOffset) > maxLatOffset) {
        const sign = Math.sign(post.lateralOffset);
        const excess = Math.abs(post.lateralOffset) - maxLatOffset;
        s.x -= pSample.right.x * sign * excess;
        s.z -= pSample.right.z * sign * excess;

        const intoWall = (s.vx * pSample.right.x + s.vz * pSample.right.z) * sign;
        if (intoWall > 0.3) {
          wallImpact = Math.min(1, intoWall / 13.5);
          s.vx -= pSample.right.x * sign * intoWall * 1.25;
          s.vz -= pSample.right.z * sign * intoWall * 1.25;
          s.vx *= 0.86;
          s.vz *= 0.86;
          s.angularVel *= 0.45;
        }
      }

      const prevY = s.y;
      const clampedLat = Math.max(-maxLatOffset, Math.min(maxLatOffset, post.lateralOffset));
      const postHit = this.track.collider
        ? sampleRoadColliderSurface(this.track.collider, s.x, prevY, s.z)
        : null;
      const targetY = postHit ? postHit.y : sampleRoadSurfaceY(pSample, clampedLat);
      // Ride directly on the exact 3D road/shoulder triangle mesh (or C0 spline fallback)
      s.y = targetY;
      s.vy = (s.y - prevY) / dt;

      const nfx = -Math.sin(s.yaw);
      const nfz = -Math.cos(s.yaw);
      const nrx = Math.cos(s.yaw);
      const nrz = -Math.sin(s.yaw);
      const fDotT = nfx * pSample.tangent.x + nfz * pSample.tangent.z;

      if (postHit) {
        const n = postHit.normal;
        const ny = Math.max(0.25, n.y);
        // Upward normal tilted opposite to slope => surface rises along -n_xz/n_y
        s.roadPitchRad = Math.atan(-(n.x * nfx + n.z * nfz) / ny);
        s.roadRollRad = Math.atan(-(n.x * nrx + n.z * nrz) / ny);
      } else {
        const fDotR = nfx * pSample.right.x + nfz * pSample.right.z;
        const rDotT = nrx * pSample.tangent.x + nrz * pSample.tangent.z;
        const rDotR = nrx * pSample.right.x + nrz * pSample.right.z;
        const bankSlope = pSample.right.y / Math.max(0.1, Math.hypot(pSample.right.x, pSample.right.z));
        s.roadPitchRad = Math.atan(pSample.slope * fDotT + bankSlope * fDotR);
        s.roadRollRad = Math.atan(bankSlope * rDotR + pSample.slope * rDotT);
      }

      s.wrongWay = fDotT < -0.35 && nextSpeed * 3.6 > 12;
      s.trackIndex = post.index;
      s.trackS = pSample.s;
      s.lateralOffset = post.lateralOffset;
      s.bank = postHit ? postHit.bank : pSample.bank;
      s.slope = postHit ? postHit.slope : pSample.slope;
      s.sample = pSample;
    }

    // 13. Post-step velocities & slip angle
    const nfx = -Math.sin(s.yaw);
    const nfz = -Math.cos(s.yaw);
    const nrx = Math.cos(s.yaw);
    const nrz = -Math.sin(s.yaw);
    s.forwardSpeed = s.vx * nfx + s.vz * nfz;
    s.lateralSpeed = s.vx * nrx + s.vz * nrz;
    s.speedMs = Math.hypot(s.forwardSpeed, s.lateralSpeed);
    s.speedKmh = s.speedMs * 3.6;
    s.longAccelMs2 = this.filteredAx;
    s.latAccelMs2 = this.filteredAy;
    s.selfAlignTorqueNm = this.lastMz;
    s.wallImpact = wallImpact;

    if (s.speedMs < 1.8) {
      s.slipAngleRad = 0;
      s.slipAngleDeg = 0;
    } else {
      s.slipAngleRad = Math.atan2(s.lateralSpeed, Math.max(Math.abs(s.forwardSpeed), 0.6));
      s.slipAngleDeg = (s.slipAngleRad * 180) / Math.PI;
    }

    // 14. Suspension Spring-Damper Body Roll, Pitch & Heave (from real N/mm spring rates & damper ratios!)
    const damperTrimAvg = this.spec.suspension.factoryAdjustableDamping
      ? (st.damperFront + st.damperRear) * 0.04
      : 0;
    const avgSpringNmm = (p.suspension.frontSpringNmm + p.suspension.rearSpringNmm) * 0.5;
    const avgDamperZeta = (p.suspension.frontDamperRatio + p.suspension.rearDamperRatio) * 0.5 + damperTrimAvg;
    // Normalize around ~30 N/mm typical sport-coupe spring rate
    const springNorm = avgSpringNmm / 30.0;
    const rollTarget = Math.max(-0.14, Math.min(0.14, ((this.filteredAy / GRAVITY) * 0.082 * (cgHeight / 0.47)) / springNorm));
    const pitchTarget = Math.max(-0.085, Math.min(0.085, (-(this.filteredAx / GRAVITY) * 0.056 * (cgHeight / 0.47)) / springNorm));

    const kSpring = 64 * springNorm;
    const cDamp = 2 * Math.sqrt(kSpring) * (avgDamperZeta * 1.9);
    this.rollVel += ((rollTarget - s.rollRad) * kSpring - this.rollVel * cDamp) * dt;
    s.rollRad += this.rollVel * dt;
    this.pitchVel += ((pitchTarget - s.pitchRad) * kSpring - this.pitchVel * cDamp) * dt;
    s.pitchRad += this.pitchVel * dt;

    // Flat dry & wet asphalt produce ZERO synthetic vertical bounce.
    // Only loose off-road surfaces (gravel/dirt/snow) introduce gentle, critically damped micro-roughness.
    const isSmoothPaved = surfaceId === 'asphalt' || surfaceId === 'wet_asphalt';
    const bumpAmp = isSmoothPaved ? 0 : 0.012;
    const distPhase = this.worldMode === 'skidpad' ? Math.hypot(s.x, s.z) : s.trackS;
    const heaveTarget =
      !isSmoothPaved && s.speedMs > 2
        ? Math.sin(distPhase * 2.4) * bumpAmp * Math.min(1, s.speedMs / 12)
        : 0;
    const heaveK = 120 * springNorm;
    const heaveC = 2 * Math.sqrt(heaveK) * 0.92; // Nearly critically damped — zero lingering bounce!
    this.heaveVel += ((heaveTarget - s.heaveOffset) * heaveK - this.heaveVel * heaveC) * dt;
    s.heaveOffset += this.heaveVel * dt;
    if (isSmoothPaved && Math.abs(s.heaveOffset) < 1e-5 && Math.abs(this.heaveVel) < 1e-4) {
      s.heaveOffset = 0;
      this.heaveVel = 0;
    }
    s.bodyVertVelMs = s.vy + this.heaveVel;

    // Expose unused parameter read cleanly for future steer-rate diagnostics
    void this.currentSteerInput;
  }
}
