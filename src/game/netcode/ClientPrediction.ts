import type { AuthoritativeCarState, NetInputCmd } from '../../shared/multiplayer/protocol.ts';
import type { VehicleController } from '../VehicleController.ts';

export interface ReconciliationResult {
  errorMeters: number;
  snapped: boolean;
  replayedCount: number;
  ackedSeq: number;
}

/**
 * Client-side prediction & server reconciliation helper.
 * Buffers unacknowledged inputs, rolls back to the authoritative server snapshot
 * only when prediction diverges past tolerance, replays pending inputs deterministically
 * through the exact same VehicleController, and decays visual offsets smoothly.
 */
export class ClientPrediction {
  private pending: NetInputCmd[] = [];
  private nextSeq = 1;
  private lastAckedSeq = 0;
  private readonly maxPending = 120;

  /** Exponentially decayed visual error offset applied only to mesh root (never physics!) */
  public smoothOffsetX = 0;
  public smoothOffsetY = 0;
  public smoothOffsetZ = 0;
  public lastErrorMeters = 0;

  public reset(): void {
    this.pending = [];
    this.nextSeq = 1;
    this.lastAckedSeq = 0;
    this.smoothOffsetX = 0;
    this.smoothOffsetY = 0;
    this.smoothOffsetZ = 0;
    this.lastErrorMeters = 0;
  }

  public recordAndNextSeq(dt: number, throttle: number, brake: number, steer: number, handbrake: boolean): NetInputCmd {
    const cmd: NetInputCmd = {
      seq: this.nextSeq++,
      dt,
      throttle,
      brake,
      steer,
      handbrake,
    };
    this.pending.push(cmd);
    if (this.pending.length > this.maxPending) {
      this.pending.shift();
    }
    return cmd;
  }

  public get pendingCount(): number {
    return this.pending.length;
  }

  public get ackedSeq(): number {
    return this.lastAckedSeq;
  }

  public reconcile(controller: VehicleController, auth: AuthoritativeCarState): ReconciliationResult {
    if (auth.lastInputSeq < this.lastAckedSeq) {
      return { errorMeters: this.lastErrorMeters, snapped: false, replayedCount: 0, ackedSeq: this.lastAckedSeq };
    }
    this.lastAckedSeq = auth.lastInputSeq;

    // Discard acknowledged commands
    this.pending = this.pending.filter((cmd) => cmd.seq > auth.lastInputSeq);

    const beforeX = controller.state.x;
    const beforeY = controller.state.y;
    const beforeZ = controller.state.z;

    // Quick divergence check against current prediction when queue is short,
    // or full rollback/replay when significant error accumulates
    const dx = auth.x - beforeX;
    const dz = auth.z - beforeZ;
    const dy = auth.y - beforeY;
    const rawDist = Math.hypot(dx, dy, dz);

    // Within tight tolerance -> trust local prediction, zero jitter
    if (rawDist < 0.08 && this.pending.length <= 2) {
      this.lastErrorMeters = rawDist;
      return { errorMeters: rawDist, snapped: false, replayedCount: 0, ackedSeq: this.lastAckedSeq };
    }

    // Hard snap on large desync (teleport / post-reconnect)
    if (rawDist > 6.5) {
      controller.applyAuthoritativeCorrection(auth);
      this.pending = [];
      this.smoothOffsetX = 0;
      this.smoothOffsetY = 0;
      this.smoothOffsetZ = 0;
      this.lastErrorMeters = rawDist;
      return { errorMeters: rawDist, snapped: true, replayedCount: 0, ackedSeq: this.lastAckedSeq };
    }

    // Authoritative rollback + deterministic replay of unacknowledged inputs
    controller.applyAuthoritativeCorrection(auth);
    for (let i = 0; i < this.pending.length; i++) {
      const cmd = this.pending[i];
      controller.step(cmd.dt, {
        throttle: cmd.throttle,
        brake: cmd.brake,
        steer: cmd.steer,
        handbrake: cmd.handbrake,
      });
    }

    const postX = controller.state.x;
    const postY = controller.state.y;
    const postZ = controller.state.z;
    const postErr = Math.hypot(beforeX - postX, beforeY - postY, beforeZ - postZ);
    this.lastErrorMeters = postErr;

    // If replay produced a visible micro-shift, absorb into visual smoothing offset
    if (postErr >= 0.06 && postErr <= 3.5) {
      this.smoothOffsetX += beforeX - postX;
      this.smoothOffsetY += beforeY - postY;
      this.smoothOffsetZ += beforeZ - postZ;
    }

    return {
      errorMeters: postErr,
      snapped: false,
      replayedCount: this.pending.length,
      ackedSeq: this.lastAckedSeq,
    };
  }

  public decayVisualOffset(dt: number): void {
    const k = Math.exp(-14 * Math.min(0.05, Math.max(0, dt)));
    this.smoothOffsetX *= k;
    this.smoothOffsetY *= k;
    this.smoothOffsetZ *= k;
    if (Math.abs(this.smoothOffsetX) < 0.002) this.smoothOffsetX = 0;
    if (Math.abs(this.smoothOffsetY) < 0.002) this.smoothOffsetY = 0;
    if (Math.abs(this.smoothOffsetZ) < 0.002) this.smoothOffsetZ = 0;
  }
}
