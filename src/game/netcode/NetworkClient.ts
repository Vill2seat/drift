import { Callbacks, Client, type Room } from '@colyseus/sdk';
import {
  MULTIPLAYER_CONSTANTS,
  type AuthoritativeCarState,
  type NetDiagnostics,
  type NetInputCmd,
  type RemotePlayerSummary,
  type RoomJoinOptions,
  type RoomListing,
  type RoomMode,
  type RoomPhase,
} from '../../shared/multiplayer/protocol.ts';
import type { DriftRoomState, PlayerState } from '../../shared/multiplayer/schema.ts';
import { InterpolationBuffer, type InterpolatedRemotePose } from './InterpolationBuffer.ts';

export interface NetworkRoomSnapshot {
  roomId: string;
  roomCode: string;
  mode: RoomMode;
  trackId: string;
  phase: RoomPhase;
  countdownSec: number;
  elapsedSec: number;
  durationSec: number;
  maxPlayers: number;
  hostSessionId: string;
  winnerSessionId: string;
  localSessionId: string;
  players: RemotePlayerSummary[];
  diagnostics: NetDiagnostics;
}

export interface JoinedAckPayload {
  sessionId: string;
  roomCode: string;
  trackId: string;
  mode: RoomMode;
  slotIndex: number;
  serverTick: number;
  reconnected?: boolean;
}

export interface NetworkClientCallbacks {
  onSnapshot?: (snapshot: NetworkRoomSnapshot) => void;
  onLocalAuthoritative?: (state: AuthoritativeCarState) => void;
  onRemoteAdded?: (sessionId: string, vehicleId: string, paintHex: string, displayName: string) => void;
  onRemoteRemoved?: (sessionId: string) => void;
  onDrop?: (code?: number) => void;
  onReconnect?: () => void;
  onLeave?: (code?: number) => void;
  onRaceReset?: (slotIndex: number) => void;
}

/**
 * Colyseus 0.18 client wrapper:
 * - Official @colyseus/sdk + Callbacks.get(room) state listeners
 * - Same-origin automatic WebSocket/HTTP URL resolution (local & proxied HTTPS)
 * - Compact input transmission, ping/pong RTT & jitter & packet loss telemetry
 * - Automatic drop/reconnect handling + manual reconnection token recovery
 */
export class NetworkClient {
  private client: Client;
  private room: Room<DriftRoomState> | null = null;
  private remoteBuffers = new Map<string, InterpolationBuffer>();
  private callbacks: NetworkClientCallbacks;

  private pingTimer: number | null = null;
  private uiEmitTimer: number | null = null;
  private lastPongSentTimes = new Map<number, number>();
  private rttSamples: number[] = [];
  private sentPings = 0;
  private receivedPongs = 0;
  private rttMs = 0;
  private jitterMs = 0;
  private sentInputs = 0;
  private ackedSeq = 0;
  private rejectedPackets = 0;
  private reconnecting = false;
  private lastCorrectionMeters = 0;
  private lastPendingInputs = 0;
  private lastPhase: RoomPhase = 'waiting';
  private trackLengthMeters = 4280;
  /** Held strictly in JS memory for secure reconnection handoff */
  private reconnectionToken: string | null = null;
  private joinedAck: JoinedAckPayload | null = null;
  private readyResolve: (() => void) | null = null;
  private readyPromise: Promise<void> | null = null;

  constructor(endpointUrl?: string, callbacks: NetworkClientCallbacks = {}) {
    const base =
      endpointUrl ??
      (typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:3000');
    this.client = new Client(base);
    this.callbacks = callbacks;
  }

  public setCallbacks(callbacks: NetworkClientCallbacks): void {
    this.callbacks = callbacks;
  }

  public setTrackLength(lengthMeters: number): void {
    this.trackLengthMeters = Math.max(100, lengthMeters);
  }

  public get sessionId(): string {
    return this.room?.sessionId ?? '';
  }

  public get isConnected(): boolean {
    return this.room !== null && !this.reconnecting;
  }

  public get currentRoom(): Room<DriftRoomState> | null {
    return this.room;
  }

  public get savedReconnectionToken(): string | null {
    return this.reconnectionToken;
  }

  public get lastJoinedAck(): JoinedAckPayload | null {
    return this.joinedAck;
  }

  public async waitForReady(timeoutMs = 2500): Promise<void> {
    if (this.joinedAck || this.room?.state?.players) return;
    if (!this.readyPromise) return;
    await Promise.race([
      this.readyPromise,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  }

  public async fetchOpenRooms(mode?: RoomMode, trackId?: string): Promise<RoomListing[]> {
    const params = new URLSearchParams();
    if (mode) params.set('mode', mode);
    if (trackId) params.set('trackId', trackId);
    const qs = params.toString();
    const res = await fetch(`/api/rooms${qs ? `?${qs}` : ''}`);
    if (!res.ok) return [];
    const json = (await res.json()) as { rooms?: RoomListing[] };
    return Array.isArray(json.rooms) ? json.rooms : [];
  }

  public async quickMatch(opts: RoomJoinOptions): Promise<Room<DriftRoomState>> {
    const room = await this.client.joinOrCreate<DriftRoomState>(
      MULTIPLAYER_CONSTANTS.ROOM_NAME,
      { ...opts, isPrivate: false },
    );
    this.bindRoom(room);
    await this.waitForReady();
    return room;
  }

  public async createRoom(opts: RoomJoinOptions): Promise<Room<DriftRoomState>> {
    const room = await this.client.create<DriftRoomState>(MULTIPLAYER_CONSTANTS.ROOM_NAME, opts);
    this.bindRoom(room);
    await this.waitForReady();
    return room;
  }

  public async joinRoomById(roomId: string, opts: RoomJoinOptions): Promise<Room<DriftRoomState>> {
    const room = await this.client.joinById<DriftRoomState>(roomId, opts);
    this.bindRoom(room);
    await this.waitForReady();
    return room;
  }

  public async reconnectManual(token?: string): Promise<Room<DriftRoomState>> {
    const tk = token ?? this.reconnectionToken;
    if (!tk) throw new Error('No reconnection token available');
    const room = await this.client.reconnect<DriftRoomState>(tk);
    this.bindRoom(room);
    await this.waitForReady();
    return room;
  }

  public sendInput(cmd: NetInputCmd): void {
    if (!this.room || this.reconnecting) return;
    this.sentInputs += 1;
    this.room.send('input', cmd);
  }

  public sendReady(ready: boolean): void {
    if (!this.room || this.reconnecting) return;
    this.room.send('ready', { ready });
  }

  public sendStartRace(): void {
    if (!this.room || this.reconnecting) return;
    this.room.send('start_race', {});
  }

  public sendResetPos(): void {
    if (!this.room || this.reconnecting) return;
    this.room.send('reset_pos', {});
  }

  public reportPredictionStats(correctionMeters: number, pendingInputs: number): void {
    this.lastCorrectionMeters = correctionMeters;
    this.lastPendingInputs = pendingInputs;
  }

  public getRemoteInterpolatedPose(sessionId: string, nowMs = performance.now()): InterpolatedRemotePose | null {
    const buf = this.remoteBuffers.get(sessionId);
    return buf ? buf.sample(nowMs) : null;
  }

  public getRemoteSessionIds(): string[] {
    return Array.from(this.remoteBuffers.keys());
  }

  public getDiagnostics(): NetDiagnostics {
    const state = this.room?.state;
    const lossPct =
      this.sentPings > 2
        ? Math.max(0, Math.min(100, Math.round(((this.sentPings - this.receivedPongs) / this.sentPings) * 100)))
        : 0;
    return {
      connected: this.room !== null && !this.reconnecting,
      reconnecting: this.reconnecting,
      roomId: this.room?.roomId ?? '',
      roomCode: state?.roomCode ?? '',
      mode: (state?.mode as RoomMode) ?? 'freeroam',
      phase: (state?.phase as RoomPhase) ?? 'waiting',
      rttMs: Math.round(this.rttMs),
      jitterMs: Math.round(this.jitterMs),
      packetLossPct: lossPct,
      sentInputs: this.sentInputs,
      ackedSeq: this.ackedSeq,
      pendingInputs: this.lastPendingInputs,
      correctionMeters: Number(this.lastCorrectionMeters.toFixed(3)),
      remoteCount: this.remoteBuffers.size,
      serverTick: state?.serverTick ?? 0,
      rejectedPackets: this.rejectedPackets,
    };
  }

  public async leave(): Promise<void> {
    this.stopTimers();
    this.reconnectionToken = null;
    const r = this.room;
    this.room = null;
    this.reconnecting = false;
    this.remoteBuffers.clear();
    if (r) {
      try {
        await r.leave(true);
      } catch {
        // ignore already-closed socket
      }
    }
  }

  private bindRoom(room: Room<DriftRoomState>): void {
    this.stopTimers();
    this.remoteBuffers.clear();
    this.room = room;
    this.reconnecting = false;
    this.reconnectionToken = room.reconnectionToken;
    this.sentInputs = 0;
    this.ackedSeq = 0;
    this.sentPings = 0;
    this.receivedPongs = 0;
    this.rttSamples = [];
    this.lastPongSentTimes.clear();
    this.joinedAck = null;
    this.readyPromise = new Promise<void>((resolve) => {
      this.readyResolve = resolve;
    });

    const markReady = () => {
      if (this.readyResolve) {
        const res = this.readyResolve;
        this.readyResolve = null;
        res();
      }
    };

    room.onMessage('joined_ack', (msg: JoinedAckPayload) => {
      this.joinedAck = msg;
      markReady();
      this.emitSnapshot();
    });

    const callbacks = Callbacks.get(room);

    callbacks.onAdd('players', (player: PlayerState, sid: string) => {
      const isLocal = sid === room.sessionId;
      if (!isLocal) {
        const buf = new InterpolationBuffer();
        this.remoteBuffers.set(sid, buf);
        this.pushRemoteSnapshot(buf, player);
        this.callbacks.onRemoteAdded?.(sid, player.vehicleId, player.paintHex, player.displayName);
      }
      this.emitSnapshot();
    });

    callbacks.onRemove('players', (_player: PlayerState, sid: string) => {
      if (this.remoteBuffers.has(sid)) {
        this.remoteBuffers.delete(sid);
        this.callbacks.onRemoteRemoved?.(sid);
      }
      this.emitSnapshot();
    });

    room.onStateChange((state) => {
      if (!state?.players) return;
      markReady();
      const nowMs = performance.now();
      state.players.forEach((player, sid) => {
        if (sid === room.sessionId) {
          this.ackedSeq = player.lastInputSeq;
          this.callbacks.onLocalAuthoritative?.({
            sessionId: sid,
            x: player.x,
            y: player.y,
            z: player.z,
            vx: player.vx,
            vz: player.vz,
            yaw: player.yaw,
            angularVel: player.angularVel,
            speedKmh: player.speedKmh,
            rpm: player.rpm,
            gear: player.gear,
            steerAngle: player.steerAngle,
            slipAngleDeg: player.slipAngleDeg,
            roadPitch: player.roadPitch,
            roadRoll: player.roadRoll,
            trackS: player.trackS,
            lateralOffset: player.lateralOffset,
            lastInputSeq: player.lastInputSeq,
          });
        } else {
          let buf = this.remoteBuffers.get(sid);
          if (!buf) {
            buf = new InterpolationBuffer();
            this.remoteBuffers.set(sid, buf);
            this.callbacks.onRemoteAdded?.(sid, player.vehicleId, player.paintHex, player.displayName);
          }
          this.pushRemoteSnapshot(buf, player, nowMs);
        }
      });

      const nextPhase = state.phase as RoomPhase;
      if (nextPhase === 'countdown' && this.lastPhase !== 'countdown') {
        const me = state.players.get(room.sessionId);
        if (me) this.callbacks.onRaceReset?.(me.slotIndex);
      }
      this.lastPhase = nextPhase;
    });

    room.onMessage('pong', (msg: { t?: number; st?: number }) => {
      const sentAt = typeof msg?.t === 'number' ? msg.t : NaN;
      if (!Number.isFinite(sentAt)) return;
      const sample = Math.max(0, performance.now() - sentAt);
      this.receivedPongs += 1;
      this.rttSamples.push(sample);
      if (this.rttSamples.length > 10) this.rttSamples.shift();
      const avg = this.rttSamples.reduce((a, b) => a + b, 0) / this.rttSamples.length;
      const variance =
        this.rttSamples.reduce((a, b) => a + (b - avg) * (b - avg), 0) / this.rttSamples.length;
      this.rttMs = avg;
      this.jitterMs = Math.sqrt(variance);
    });

    room.onMessage('net_warning', () => {
      this.rejectedPackets += 1;
    });

    room.onDrop((code) => {
      this.reconnecting = true;
      this.callbacks.onDrop?.(code);
      this.emitSnapshot();
    });

    room.onReconnect(() => {
      this.reconnecting = false;
      this.reconnectionToken = room.reconnectionToken;
      this.callbacks.onReconnect?.();
      this.emitSnapshot();
    });

    room.onLeave((code) => {
      this.stopTimers();
      this.reconnecting = false;
      this.room = null;
      this.remoteBuffers.clear();
      this.callbacks.onLeave?.(code);
    });

    // 1 Hz RTT heartbeat + 5 Hz UI snapshot push
    this.pingTimer = window.setInterval(() => {
      if (!this.room || this.reconnecting) return;
      this.sentPings += 1;
      this.room.send('ping', { t: performance.now() });
    }, 1000);

    this.uiEmitTimer = window.setInterval(() => {
      this.emitSnapshot();
    }, 200);
  }

  private pushRemoteSnapshot(buf: InterpolationBuffer, p: PlayerState, nowMs = performance.now()): void {
    buf.push({
      timeMs: nowMs,
      x: p.x,
      y: p.y,
      z: p.z,
      vx: p.vx,
      vz: p.vz,
      yaw: p.yaw,
      speedKmh: p.speedKmh,
      steerAngle: p.steerAngle,
      roadPitch: p.roadPitch,
      roadRoll: p.roadRoll,
      rearSlipL: p.rearSlipL,
      rearSlipR: p.rearSlipR,
      handbrake: p.handbrake,
      isDrifting: p.isDrifting,
      disconnected: p.disconnected,
    });
  }

  private emitSnapshot(): void {
    if (!this.room) return;
    const state = this.room.state;
    if (!state?.players) return;
    const players: RemotePlayerSummary[] = [];
    state.players.forEach((p, sid) => {
      players.push({
        sessionId: sid,
        displayName: p.displayName,
        vehicleId: p.vehicleId,
        paintHex: p.paintHex,
        totalScore: p.totalScore,
        activeCombo: p.activeCombo,
        multiplier: p.multiplier,
        bestCombo: p.bestCombo,
        transitions: p.transitions,
        wallHits: p.wallHits,
        speedKmh: p.speedKmh,
        isDrifting: p.isDrifting,
        disconnected: p.disconnected,
        ready: p.ready,
        finished: p.finished,
        progress: Math.max(0, Math.min(1, p.trackS / this.trackLengthMeters)),
        isHost: sid === state.hostSessionId,
        isLocal: sid === this.room?.sessionId,
      });
    });

    players.sort((a, b) => {
      const sa = a.totalScore + Math.round(a.activeCombo * a.multiplier);
      const sb = b.totalScore + Math.round(b.activeCombo * b.multiplier);
      return sb - sa;
    });

    this.callbacks.onSnapshot?.({
      roomId: this.room.roomId,
      roomCode: state.roomCode,
      mode: (state.mode as RoomMode) ?? 'freeroam',
      trackId: state.trackId || 'chuysky_tract',
      phase: (state.phase as RoomPhase) ?? 'waiting',
      countdownSec: state.countdownSec,
      elapsedSec: state.elapsedSec,
      durationSec: state.durationSec,
      maxPlayers: state.maxPlayers,
      hostSessionId: state.hostSessionId,
      winnerSessionId: state.winnerSessionId,
      localSessionId: this.room.sessionId,
      players,
      diagnostics: this.getDiagnostics(),
    });
  }

  private stopTimers(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.uiEmitTimer !== null) {
      clearInterval(this.uiEmitTimer);
      this.uiEmitTimer = null;
    }
  }
}
