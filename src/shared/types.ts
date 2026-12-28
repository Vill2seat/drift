import type { PhysicsDiagnostics, PhysicsSurfaceId } from './physics/types.ts';

export type GameScreen = 'garage' | 'playing' | 'summary';

export type GameModeId = 'solo' | 'test_skidpad' | 'drift_battle' | 'tandem_drift' | 'time_attack' | 'championship';

export type CameraMode = 'chase' | 'close' | 'hood' | 'cockpit';

export type SurfaceType = 'asphalt' | 'shoulder';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface TrackPointInput {
  x: number;
  y: number;
  z: number;
  width?: number;
  bank?: number; // radians, positive tilts left side up
}

export interface DriftZoneDef {
  id: string;
  name: string;
  startS: number; // distance along track in meters
  endS: number;
  direction: 'left' | 'right' | 'switch';
  multiplier: number;
}

export interface TrackMetadata {
  id: string;
  name: string;
  region: string;
  lengthMeters: number;
  elevationGain: number;
  difficulty: 'Средняя' | 'Сложная' | 'Эксперт';
  available: boolean;
  description: string;
  atmosphere: {
    skyTop: string;
    skyHorizon: string;
    fogColor: string;
    fogDensity: number;
    sunColor: string;
    sunDir: Vec3;
    hemiSky: string;
    hemiGround: string;
    asphaltTint: string;
    terrainPrimary: string;
    terrainSecondary: string;
  };
}

export interface TrackSample {
  s: number;
  t: number; // 0..1
  pos: Vec3;
  tangent: Vec3; // unit forward
  right: Vec3; // unit right (banked)
  up: Vec3; // unit up (banked)
  width: number;
  shoulderWidth: number;
  curvature: number; // signed horizontal turn rate (rad/m)
  slope: number; // dy/ds
  bank: number;
}

export interface DriftEventBadge {
  id: number;
  label: string;
  bonus: number;
  tone: 'amber' | 'cyan' | 'emerald' | 'red';
  createdAt: number;
}

export interface DriftScoreState {
  totalScore: number;
  activeComboScore: number;
  multiplier: number;
  isDrifting: boolean;
  comboTimer: number; // remaining seconds before banking
  comboWindow: number;
  activeDuration: number;
  currentAngleDeg: number;
  currentZoneId: string | null;
  currentZoneName: string | null;
  lastDirection: -1 | 0 | 1;
  transitionCount: number;
  maxAngleDeg: number;
  maxSpeedKmh: number;
  bestCombo: number;
  wallHits: number;
  offRoadSeconds: number;
  cleanSeconds: number;
  totalRunSeconds: number;
  events: DriftEventBadge[];
}

export interface RunSummary {
  trackId: string;
  trackName: string;
  vehicleName: string;
  totalScore: number;
  bestCombo: number;
  maxAngleDeg: number;
  maxSpeedKmh: number;
  transitions: number;
  wallHits: number;
  runTimeSeconds: number;
  cleanRatePercent: number;
  rank: 'S' | 'A' | 'B' | 'C' | 'D';
  completed: boolean;
}

export interface HudTelemetry {
  speedKmh: number;
  rpm: number;
  maxRpm: number;
  gear: number; // -1 = R, 1..5
  steeringNorm: number; // -1..1
  throttle: number;
  brake: number;
  handbrake: boolean;
  slipAngleDeg: number;
  surface: SurfaceType;
  progress: number; // 0..1
  distanceMeters: number;
  trackLengthMeters: number;
  wrongWay: boolean;
  cameraMode: CameraMode;
  surfaceId?: PhysicsSurfaceId;
  diagnostics?: PhysicsDiagnostics;
  score: DriftScoreState;
}

/** Compact frame prepared for future Colyseus authoritative verification */
export interface ReplayFrame {
  t: number;
  s: number;
  lateralOffset: number;
  speedMs: number;
  yaw: number;
  slipAngleRad: number;
  handbrake: boolean;
  wallHit: number;
}
