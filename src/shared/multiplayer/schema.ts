import { MapSchema, schema, t, type SchemaType } from '@colyseus/schema';

/**
 * Compact Colyseus 0.18 Schema 5.0 state (decorator-free syntax).
 * Only sends minimal kinematic, scoring, and visual sync fields — never full physics structs.
 */
export const PlayerState = schema(
  {
    sessionId: t.string(),
    displayName: t.string(),
    vehicleId: t.string(),
    paintHex: t.string(),

    // Compact position & motion (~float32 instead of float64)
    x: t.float32(),
    y: t.float32(),
    z: t.float32(),
    vx: t.float32(),
    vz: t.float32(),
    yaw: t.float32(),
    angularVel: t.float32(),

    // Visual & telemetry state
    speedKmh: t.uint16(),
    rpm: t.uint16(),
    gear: t.int8(),
    steerAngle: t.float32(),
    slipAngleDeg: t.int16(),
    roadPitch: t.float32(),
    roadRoll: t.float32(),
    rearSlipL: t.float32(),
    rearSlipR: t.float32(),
    surface: t.uint8(), // 0 = asphalt, 1 = shoulder
    handbrake: t.boolean(),
    wrongWay: t.boolean(),

    // Track progress & authoritative drift scoring
    trackS: t.float32(),
    lateralOffset: t.float32(),
    totalScore: t.uint32(),
    activeCombo: t.uint32(),
    multiplier: t.uint8(),
    isDrifting: t.boolean(),
    bestCombo: t.uint32(),
    transitions: t.uint16(),
    wallHits: t.uint16(),

    // Netcode & lifecycle
    lastInputSeq: t.uint32(),
    disconnected: t.boolean(),
    ready: t.boolean(),
    finished: t.boolean(),
    slotIndex: t.uint8(),
  },
  'PlayerState',
);

export type PlayerState = SchemaType<typeof PlayerState>;

export const DriftRoomState = schema(
  {
    roomCode: t.string(),
    mode: t.string(), // 'freeroam' | 'drift_battle' | 'tandem_drift'
    trackId: t.string(),
    phase: t.string(), // 'waiting' | 'countdown' | 'racing' | 'finished'
    countdownSec: t.uint8(),
    elapsedSec: t.float32(),
    durationSec: t.uint16(),
    maxPlayers: t.uint8(),
    hostSessionId: t.string(),
    winnerSessionId: t.string(),
    serverTick: t.uint32(),
    players: t.map(PlayerState),
  },
  'DriftRoomState',
);

export type DriftRoomState = SchemaType<typeof DriftRoomState>;

export function createInitialRoomState(): DriftRoomState {
  const st = new DriftRoomState();
  st.roomCode = '';
  st.mode = 'freeroam';
  st.trackId = 'chuysky_tract';
  st.phase = 'waiting';
  st.countdownSec = 0;
  st.elapsedSec = 0;
  st.durationSec = 150;
  st.maxPlayers = 8;
  st.hostSessionId = '';
  st.winnerSessionId = '';
  st.serverTick = 0;
  st.players = new MapSchema<PlayerState>();
  return st;
}
