export type RoomMode = 'freeroam' | 'drift_battle' | 'tandem_drift';
export type RoomPhase = 'waiting' | 'countdown' | 'racing' | 'finished';

/** Compact client -> server input command (~20 bytes payload). */
export interface NetInputCmd {
  seq: number;
  dt: number;
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1..1
  handbrake: boolean;
}

export interface RoomJoinOptions {
  mode?: RoomMode;
  trackId?: string;
  maxPlayers?: number;
  displayName?: string;
  vehicleId?: string;
  paintHex?: string;
  isPrivate?: boolean;
  roomCode?: string;
  setup?: Record<string, unknown>;
}

/** Compact authoritative state snapshot returned from server for local reconciliation. */
export interface AuthoritativeCarState {
  sessionId: string;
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
  slipAngleDeg: number;
  roadPitch: number;
  roadRoll: number;
  trackS: number;
  lateralOffset: number;
  lastInputSeq: number;
  wallImpact?: number;
}

/** Buffered remote car snapshot for visual interpolation (decoupled from physics tick). */
export interface RemoteCarSnapshot {
  timeMs: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  yaw: number;
  speedKmh: number;
  steerAngle: number;
  roadPitch: number;
  roadRoll: number;
  rearSlipL: number;
  rearSlipR: number;
  handbrake: boolean;
  isDrifting: boolean;
  disconnected: boolean;
}

export interface RemotePlayerSummary {
  sessionId: string;
  displayName: string;
  vehicleId: string;
  paintHex: string;
  totalScore: number;
  activeCombo: number;
  multiplier: number;
  bestCombo: number;
  transitions: number;
  wallHits: number;
  speedKmh: number;
  isDrifting: boolean;
  disconnected: boolean;
  ready: boolean;
  finished: boolean;
  progress: number;
  isHost: boolean;
  isLocal: boolean;
}

export interface RoomListing {
  roomId: string;
  roomCode: string;
  mode: RoomMode;
  trackId: string;
  clients: number;
  maxClients: number;
  phase: RoomPhase;
}

export interface NetDiagnostics {
  connected: boolean;
  reconnecting: boolean;
  roomId: string;
  roomCode: string;
  mode: RoomMode;
  phase: RoomPhase;
  rttMs: number;
  jitterMs: number;
  packetLossPct: number;
  sentInputs: number;
  ackedSeq: number;
  pendingInputs: number;
  correctionMeters: number;
  remoteCount: number;
  serverTick: number;
  rejectedPackets: number;
}

export const MULTIPLAYER_CONSTANTS = {
  ROOM_NAME: 'drift_room',
  MIN_PLAYERS: 2,
  DEFAULT_MAX_PLAYERS: 8,
  ABSOLUTE_MAX_PLAYERS: 8,
  /** Server network tick rate (Hz). Physics sub-steps run at 60 Hz (subSteps=2). */
  SERVER_NET_TICK_HZ: 30,
  SERVER_PHYSICS_SUBSTEPS: 2,
  /** Server delta patch broadcast rate (ms). 50 ms = 20 Hz compact patches. */
  PATCH_RATE_MS: 50,
  /** Reconnection seat reservation window in seconds. */
  RECONNECT_WINDOW_SEC: 25,
  /** Max allowed input messages per second per client (anti-flood). */
  MAX_INPUTS_PER_SEC: 95,
  /** Max queued unconsumed inputs per client on server. */
  MAX_SERVER_INPUT_QUEUE: 16,
  /** Default Drift Battle / Tandem duration (seconds). */
  BATTLE_DURATION_SEC: 150,
  /** Interpolation buffer delay behind live server stream (ms). */
  INTERPOLATION_DELAY_MS: 110,
  /** Maximum bounded extrapolation during brief packet loss (ms). */
  MAX_EXTRAPOLATION_MS: 180,
} as const;

export function clampNum(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Пилот';
  const cleaned = raw.replace(/[^\p{L}\p{N}\s_\-\.]/gu, '').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : 'Пилот';
}

export function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[^a-zA-Z0-9]/g, '').toUpperCase().slice(0, 8);
}

export function isValidHexColor(raw: unknown): raw is string {
  return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw);
}

export function sanitizeRoomMode(raw: unknown): RoomMode {
  if (raw === 'drift_battle' || raw === 'tandem_drift' || raw === 'freeroam') {
    return raw;
  }
  return 'freeroam';
}

/**
 * Strictly validates & clamps incoming client input command.
 * Returns null if packet structure is malformed or non-numeric (anti-cheat).
 */
export function validateNetInput(raw: unknown): NetInputCmd | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.seq !== 'number' || !Number.isInteger(r.seq) || r.seq < 0 || r.seq > 1_000_000_000) {
    return null;
  }
  const throttle = typeof r.throttle === 'number' && Number.isFinite(r.throttle) ? r.throttle : null;
  const brake = typeof r.brake === 'number' && Number.isFinite(r.brake) ? r.brake : null;
  const steer = typeof r.steer === 'number' && Number.isFinite(r.steer) ? r.steer : null;
  if (throttle === null || brake === null || steer === null) return null;

  return {
    seq: r.seq,
    dt: clampNum(r.dt, 1 / 240, 0.05, 1 / 30),
    throttle: Math.max(0, Math.min(1, throttle)),
    brake: Math.max(0, Math.min(1, brake)),
    steer: Math.max(-1, Math.min(1, steer)),
    handbrake: Boolean(r.handbrake),
  };
}

/** Shortest signed angle difference (radians) in [-PI, PI]. */
export function shortestAngleDelta(from: number, to: number): number {
  let d = to - from;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}
