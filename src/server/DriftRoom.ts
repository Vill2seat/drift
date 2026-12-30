import { Room, type Client } from 'colyseus';
import crypto from 'node:crypto';
import { VehicleController, type VehicleInput } from '../game/VehicleController.ts';
import {
  MULTIPLAYER_CONSTANTS,
  clampNum,
  isValidHexColor,
  sanitizeDisplayName,
  sanitizeRoomCode,
  sanitizeRoomMode,
  validateNetInput,
  type NetInputCmd,
  type RoomJoinOptions,
  type RoomMode,
} from '../shared/multiplayer/protocol.ts';
import { createInitialRoomState, DriftRoomState, PlayerState } from '../shared/multiplayer/schema.ts';
import { DriftScorerCore } from '../shared/scoring.ts';
import { getActiveDriftZone, type BuiltTrackData } from '../shared/trackMath.ts';
import { getTrackDataById } from '../shared/tracks/allTracks.ts';
import { TRACK_CATALOG } from '../shared/tracks/chuyskyTract.ts';
import { getVehicleConfigById, validateAndClampSetup } from '../shared/vehicles/index.ts';

interface ServerPlayerRuntime {
  sessionId: string;
  controller: VehicleController;
  scorer: DriftScorerCore;
  slotIndex: number;
  inputQueue: NetInputCmd[];
  lastInput: VehicleInput;
  lastAckedSeq: number;
  rateWindowStartMs: number;
  rateCount: number;
  rejectedPackets: number;
  lastPacketMs: number;
}

const VALID_TRACK_IDS = new Set(TRACK_CATALOG.map((t) => t.id));
const CAR_COLLISION_RADIUS = 1.95;

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(5);
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function zeroInput(): VehicleInput {
  return { throttle: 0, brake: 0, steer: 0, handbrake: false };
}

/**
 * Authoritative Colyseus 0.18 drift room supporting 2–8 concurrent players.
 * Runs the EXACT same VehicleController & DriftScorerCore as the browser client
 * at a fixed 60 Hz simulation cadence (30 Hz net ticks × 2 sub-steps).
 */
export class DriftRoom extends Room<{ state: DriftRoomState }> {
  public state = createInitialRoomState();
  public autoDispose = true;

  private trackData!: BuiltTrackData;
  private runtimes = new Map<string, ServerPlayerRuntime>();
  private occupiedSlots = new Set<number>();
  private countdownAccum = 0;
  private totalRejectedPackets = 0;

  public onCreate(rawOptions: RoomJoinOptions = {}): void {
    const requestedMax = clampNum(
      rawOptions.maxPlayers,
      MULTIPLAYER_CONSTANTS.MIN_PLAYERS,
      MULTIPLAYER_CONSTANTS.ABSOLUTE_MAX_PLAYERS,
      MULTIPLAYER_CONSTANTS.DEFAULT_MAX_PLAYERS,
    );
    this.maxClients = Math.round(requestedMax);

    const mode: RoomMode = sanitizeRoomMode(rawOptions.mode);
    const requestedTrack = typeof rawOptions.trackId === 'string' && VALID_TRACK_IDS.has(rawOptions.trackId)
      ? rawOptions.trackId
      : 'chuysky_tract';

    this.trackData = getTrackDataById(requestedTrack);
    this.state = createInitialRoomState();
    this.state.mode = mode;
    this.state.trackId = requestedTrack;
    this.state.roomCode = sanitizeRoomCode(rawOptions.roomCode) || generateRoomCode();
    this.state.maxPlayers = this.maxClients;
    this.state.durationSec = mode === 'freeroam' ? 0 : MULTIPLAYER_CONSTANTS.BATTLE_DURATION_SEC;
    this.state.phase = mode === 'freeroam' ? 'racing' : 'waiting';

    void this.setMetadata({
      roomCode: this.state.roomCode,
      mode: this.state.mode,
      trackId: this.state.trackId,
      isPrivate: Boolean(rawOptions.isPrivate),
      phase: this.state.phase,
    });

    // 20 Hz compact delta schema broadcast
    this.setPatchRate(MULTIPLAYER_CONSTANTS.PATCH_RATE_MS);

    // Register compact client -> server handlers with strict validation
    this.onMessage('input', (client, payload) => this.handleInputMessage(client, payload));
    this.onMessage('ping', (client, payload) => {
      const clientTime = typeof payload?.t === 'number' && Number.isFinite(payload.t) ? payload.t : Date.now();
      client.send('pong', { t: clientTime, st: this.state.serverTick });
    });
    this.onMessage('ready', (client, payload) => this.handleReadyMessage(client, payload));
    this.onMessage('start_race', (client) => this.handleStartRace(client));
    this.onMessage('reset_pos', (client) => this.handleResetPos(client));

    // Reject & track any client attempts to spoof authoritative fields (anti-cheat)
    for (const forbidden of ['set_score', 'set_pos', 'teleport', 'claim_win']) {
      this.onMessage(forbidden, (client) => {
        const rt = this.runtimes.get(client.sessionId);
        if (rt) rt.rejectedPackets += 1;
        this.totalRejectedPackets += 1;
        client.send('net_warning', { code: 'REJECTED_FORBIDDEN_MSG' });
      });
    }

    // Fixed 30 Hz network step with 2 × 60 Hz physics sub-steps (matches Colyseus 0.18 best practice)
    this.setFixedTimestep(
      (ctx) => {
        this.stepAuthoritativeWorld(ctx.dt, ctx.subSteps, ctx.subDt);
      },
      MULTIPLAYER_CONSTANTS.SERVER_NET_TICK_HZ,
      { subSteps: MULTIPLAYER_CONSTANTS.SERVER_PHYSICS_SUBSTEPS },
    );
  }

  public onJoin(client: Client, rawOptions: RoomJoinOptions = {}): void {
    const slotIndex = this.allocateSlot();
    const spec = getVehicleConfigById(typeof rawOptions.vehicleId === 'string' ? rawOptions.vehicleId : '');
    const paintHex = isValidHexColor(rawOptions.paintHex) ? rawOptions.paintHex : spec.defaultColor;
    const displayName = sanitizeDisplayName(rawOptions.displayName);
    const safeSetup = validateAndClampSetup(spec, rawOptions.setup);

    const controller = new VehicleController(this.trackData, spec, safeSetup);
    controller.spawnAtGridSlot(slotIndex);

    const scorer = new DriftScorerCore();

    const ps = new PlayerState();
    ps.sessionId = client.sessionId;
    ps.displayName = displayName;
    ps.vehicleId = spec.id;
    ps.paintHex = paintHex;
    ps.slotIndex = slotIndex;
    ps.disconnected = false;
    ps.ready = this.state.mode === 'freeroam';
    ps.finished = false;
    ps.lastInputSeq = 0;

    this.state.players.set(client.sessionId, ps);
    this.runtimes.set(client.sessionId, {
      sessionId: client.sessionId,
      controller,
      scorer,
      slotIndex,
      inputQueue: [],
      lastInput: zeroInput(),
      lastAckedSeq: 0,
      rateWindowStartMs: Date.now(),
      rateCount: 0,
      rejectedPackets: 0,
      lastPacketMs: Date.now(),
    });

    if (!this.state.hostSessionId || !this.state.players.has(this.state.hostSessionId)) {
      this.state.hostSessionId = client.sessionId;
    }

    this.syncRuntimeToSchema(this.runtimes.get(client.sessionId)!, ps);
    client.send('joined_ack', {
      sessionId: client.sessionId,
      roomCode: this.state.roomCode,
      trackId: this.state.trackId,
      mode: this.state.mode,
      slotIndex,
      serverTick: this.state.serverTick,
    });
  }

  public async onDrop(client: Client, _code?: number): Promise<void> {
    const ps = this.state.players.get(client.sessionId);
    const rt = this.runtimes.get(client.sessionId);
    if (ps) ps.disconnected = true;
    if (rt) {
      rt.inputQueue = [];
      rt.lastInput = zeroInput();
    }

    try {
      // Reserve seat, physics state, and authoritative drift score for 25s
      await this.allowReconnection(client, MULTIPLAYER_CONSTANTS.RECONNECT_WINDOW_SEC);
      if (ps) ps.disconnected = false;
    } catch {
      this.removePlayer(client.sessionId);
    }
  }

  public onReconnect(client: Client): void {
    const ps = this.state.players.get(client.sessionId);
    const rt = this.runtimes.get(client.sessionId);
    if (ps) ps.disconnected = false;
    if (rt) {
      rt.inputQueue = [];
      rt.lastInput = zeroInput();
      this.syncRuntimeToSchema(rt, ps!);
      client.send('joined_ack', {
        sessionId: client.sessionId,
        roomCode: this.state.roomCode,
        trackId: this.state.trackId,
        mode: this.state.mode,
        slotIndex: rt.slotIndex,
        serverTick: this.state.serverTick,
        reconnected: true,
      });
    }
  }

  public onLeave(client: Client, _code?: number): void {
    this.removePlayer(client.sessionId);
  }

  public getDebugStats() {
    return {
      roomCode: this.state.roomCode,
      playerCount: this.state.players.size,
      serverTick: this.state.serverTick,
      rejectedPackets: this.totalRejectedPackets,
    };
  }

  private allocateSlot(): number {
    for (let i = 0; i < MULTIPLAYER_CONSTANTS.ABSOLUTE_MAX_PLAYERS; i++) {
      if (!this.occupiedSlots.has(i)) {
        this.occupiedSlots.add(i);
        return i;
      }
    }
    return 0;
  }

  private removePlayer(sessionId: string): void {
    const rt = this.runtimes.get(sessionId);
    if (rt) {
      this.occupiedSlots.delete(rt.slotIndex);
      this.runtimes.delete(sessionId);
    }
    this.state.players.delete(sessionId);
    if (this.state.hostSessionId === sessionId) {
      const next = this.state.players.keys().next();
      this.state.hostSessionId = next.done ? '' : next.value;
    }
  }

  private handleInputMessage(client: Client, raw: unknown): void {
    const rt = this.runtimes.get(client.sessionId);
    if (!rt) return;

    const now = Date.now();
    // Sliding 1-second anti-flood rate limiter
    if (now - rt.rateWindowStartMs >= 1000) {
      rt.rateWindowStartMs = now;
      rt.rateCount = 0;
    }
    rt.rateCount += 1;
    if (rt.rateCount > MULTIPLAYER_CONSTANTS.MAX_INPUTS_PER_SEC) {
      rt.rejectedPackets += 1;
      this.totalRejectedPackets += 1;
      return;
    }

    const cmd = validateNetInput(raw);
    if (!cmd) {
      rt.rejectedPackets += 1;
      this.totalRejectedPackets += 1;
      return;
    }

    // Reject stale/replayed sequence numbers
    if (cmd.seq <= rt.lastAckedSeq) {
      return;
    }

    rt.lastPacketMs = now;
    if (rt.inputQueue.length >= MULTIPLAYER_CONSTANTS.MAX_SERVER_INPUT_QUEUE) {
      rt.inputQueue.shift();
    }
    rt.inputQueue.push(cmd);
  }

  private handleReadyMessage(client: Client, payload: unknown): void {
    const ps = this.state.players.get(client.sessionId);
    if (!ps || this.state.phase !== 'waiting') return;
    ps.ready = Boolean((payload as { ready?: unknown })?.ready);
  }

  private handleStartRace(client: Client): void {
    if (client.sessionId !== this.state.hostSessionId) return;
    if (this.state.mode === 'freeroam') return;
    if (this.state.phase === 'racing' || this.state.phase === 'countdown') return;

    // Reset all players to grid slots and start 3-second countdown
    for (const [sid, rt] of this.runtimes) {
      rt.controller.spawnAtGridSlot(rt.slotIndex);
      rt.scorer.reset();
      rt.inputQueue = [];
      rt.lastInput = zeroInput();
      const ps = this.state.players.get(sid);
      if (ps) {
        ps.finished = false;
        this.syncRuntimeToSchema(rt, ps);
      }
    }
    this.state.winnerSessionId = '';
    this.state.elapsedSec = 0;
    this.state.countdownSec = 3;
    this.countdownAccum = 0;
    this.state.phase = 'countdown';
    void this.setMetadata({
      roomCode: this.state.roomCode,
      mode: this.state.mode,
      trackId: this.state.trackId,
      phase: this.state.phase,
    });
  }

  private handleResetPos(client: Client): void {
    const rt = this.runtimes.get(client.sessionId);
    const ps = this.state.players.get(client.sessionId);
    if (!rt || !ps) return;
    if (this.state.phase === 'countdown') return;
    rt.controller.spawnAtGridSlot(rt.slotIndex);
    rt.scorer.reset();
    rt.inputQueue = [];
    rt.lastInput = zeroInput();
    ps.finished = false;
    this.syncRuntimeToSchema(rt, ps);
  }

  private stepAuthoritativeWorld(netDt: number, subSteps: number, subDt: number): void {
    this.state.serverTick += 1;

    // Handle race countdown / elapsed timer
    if (this.state.phase === 'countdown') {
      this.countdownAccum += netDt;
      if (this.countdownAccum >= 1) {
        this.countdownAccum -= 1;
        if (this.state.countdownSec > 1) {
          this.state.countdownSec -= 1;
        } else {
          this.state.countdownSec = 0;
          this.state.phase = 'racing';
          void this.setMetadata({
            roomCode: this.state.roomCode,
            mode: this.state.mode,
            trackId: this.state.trackId,
            phase: this.state.phase,
          });
        }
      }
    } else if (this.state.phase === 'racing') {
      this.state.elapsedSec += netDt;
    }

    const frozen = this.state.phase === 'countdown' || this.state.phase === 'finished';
    const runtimeList = Array.from(this.runtimes.values());

    // Step every player deterministically
    for (let i = 0; i < runtimeList.length; i++) {
      const rt = runtimeList[i];
      const ps = this.state.players.get(rt.sessionId);
      if (!ps) continue;

      if (rt.inputQueue.length > 0) {
        const nextCmd = rt.inputQueue.shift()!;
        rt.lastAckedSeq = nextCmd.seq;
        rt.lastInput = {
          throttle: nextCmd.throttle,
          brake: nextCmd.brake,
          steer: nextCmd.steer,
          handbrake: nextCmd.handbrake,
        };
      } else if (ps.disconnected || Date.now() - rt.lastPacketMs > 600) {
        // Gentle fail-safe coast/stop when player drops or packets stall
        rt.lastInput = { throttle: 0, brake: 0.45, steer: 0, handbrake: false };
      }

      const activeInput = frozen ? { throttle: 0, brake: 1, steer: 0, handbrake: true } : rt.lastInput;
      for (let s = 0; s < subSteps; s++) {
        rt.controller.step(subDt, activeInput);
      }

      // Authoritative drift scoring (never trusted from client)
      if (!frozen && this.state.phase === 'racing' && !ps.finished) {
        const st = rt.controller.state;
        const zone = getActiveDriftZone(this.trackData, st.trackS);
        rt.scorer.step({
          dt: netDt,
          speedKmh: st.speedKmh,
          slipAngleDeg: st.slipAngleDeg,
          surface: st.surface,
          zone,
          wallImpact: st.wallImpact,
          wrongWay: st.wrongWay,
        });

        if (
          this.state.mode !== 'freeroam' &&
          st.trackS >= this.trackData.totalLength * 0.965 &&
          st.speedMs > 2
        ) {
          rt.scorer.bankCombo();
          ps.finished = true;
        }
      }
    }

    // Soft authoritative car-to-car horizontal collision separation
    if (!frozen && runtimeList.length > 1) {
      for (let i = 0; i < runtimeList.length; i++) {
        const a = runtimeList[i].controller;
        for (let j = i + 1; j < runtimeList.length; j++) {
          const b = runtimeList[j].controller;
          if (Math.abs(a.state.y - b.state.y) > 2.4) continue;
          const dx = b.state.x - a.state.x;
          const dz = b.state.z - a.state.z;
          const dist = Math.hypot(dx, dz);
          if (dist < CAR_COLLISION_RADIUS * 2) {
            const nx = dist > 0.001 ? dx / dist : 1;
            const nz = dist > 0.001 ? dz / dist : 0;
            const overlap = (CAR_COLLISION_RADIUS * 2 - dist) * 0.52;
            const relVx = b.state.vx - a.state.vx;
            const relVz = b.state.vz - a.state.vz;
            const closing = relVx * nx + relVz * nz;
            const imp = closing < 0 ? -closing * 0.55 : 0;
            a.applyExternalImpulse(-nx * overlap, -nz * overlap, -nx * imp, -nz * imp);
            b.applyExternalImpulse(nx * overlap, nz * overlap, nx * imp, nz * imp);
          }
        }
      }
    }

    // Sync compact authoritative fields to Colyseus Schema 5.0 state
    let activeRacers = 0;
    let bestScore = -1;
    let bestSid = '';

    for (let i = 0; i < runtimeList.length; i++) {
      const rt = runtimeList[i];
      const ps = this.state.players.get(rt.sessionId);
      if (!ps) continue;
      this.syncRuntimeToSchema(rt, ps);
      if (!ps.finished) activeRacers += 1;
      const totalWithCombo = ps.totalScore + Math.round(ps.activeCombo * ps.multiplier);
      if (totalWithCombo > bestScore) {
        bestScore = totalWithCombo;
        bestSid = ps.sessionId;
      }
    }

    // Finish competitive races when timer runs out or everyone finishes
    if (
      this.state.mode !== 'freeroam' &&
      this.state.phase === 'racing' &&
      runtimeList.length > 0 &&
      (this.state.elapsedSec >= this.state.durationSec || activeRacers === 0)
    ) {
      for (const rt of runtimeList) {
        rt.scorer.bankCombo();
        const ps = this.state.players.get(rt.sessionId);
        if (ps) this.syncRuntimeToSchema(rt, ps);
      }
      this.state.winnerSessionId = bestSid;
      this.state.phase = 'finished';
      void this.setMetadata({
        roomCode: this.state.roomCode,
        mode: this.state.mode,
        trackId: this.state.trackId,
        phase: this.state.phase,
      });
    }
  }

  private syncRuntimeToSchema(rt: ServerPlayerRuntime, ps: PlayerState): void {
    const s = rt.controller.state;
    const sc = rt.scorer.state;
    ps.x = s.x;
    ps.y = s.y;
    ps.z = s.z;
    ps.vx = s.vx;
    ps.vz = s.vz;
    ps.yaw = s.yaw;
    ps.angularVel = s.angularVel;
    ps.speedKmh = Math.min(400, Math.max(0, Math.round(s.speedKmh)));
    ps.rpm = Math.min(12000, Math.max(0, Math.round(s.rpm)));
    ps.gear = Math.max(-1, Math.min(8, s.gear));
    ps.steerAngle = s.steerAngleRad;
    ps.slipAngleDeg = Math.max(-180, Math.min(180, Math.round(s.slipAngleDeg)));
    ps.roadPitch = s.roadPitchRad;
    ps.roadRoll = s.roadRollRad;
    ps.rearSlipL = s.wheels[2]?.slipIntensity ?? 0;
    ps.rearSlipR = s.wheels[3]?.slipIntensity ?? 0;
    ps.surface = s.surface === 'shoulder' ? 1 : 0;
    ps.handbrake = rt.lastInput.handbrake;
    ps.wrongWay = s.wrongWay;
    ps.trackS = s.trackS;
    ps.lateralOffset = s.lateralOffset;
    ps.totalScore = Math.max(0, Math.round(sc.totalScore));
    ps.activeCombo = Math.max(0, Math.round(sc.activeComboScore));
    ps.multiplier = Math.max(1, Math.min(10, Math.round(sc.multiplier)));
    ps.isDrifting = sc.isDrifting;
    ps.bestCombo = Math.max(0, Math.round(sc.bestCombo));
    ps.transitions = Math.max(0, Math.round(sc.transitionCount));
    ps.wallHits = Math.max(0, Math.round(sc.wallHits));
    ps.lastInputSeq = rt.lastAckedSeq;
  }
}
