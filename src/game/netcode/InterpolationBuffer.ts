import { MULTIPLAYER_CONSTANTS, shortestAngleDelta, type RemoteCarSnapshot } from '../../shared/multiplayer/protocol.ts';

export interface InterpolatedRemotePose {
  x: number;
  y: number;
  z: number;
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
  extrapolating: boolean;
}

/**
 * Snapshot interpolation buffer for smooth remote vehicle rendering.
 * Decouples network arrival jitter / 20 Hz patches from 60–144 FPS visual frames.
 * Includes bounded dead-reckoning extrapolation up to 180 ms during brief packet loss.
 */
export class InterpolationBuffer {
  private snapshots: RemoteCarSnapshot[] = [];
  private readonly delayMs: number;
  private readonly maxExtrapMs: number;
  private readonly maxHistory = 32;

  constructor(
    delayMs: number = MULTIPLAYER_CONSTANTS.INTERPOLATION_DELAY_MS,
    maxExtrapMs: number = MULTIPLAYER_CONSTANTS.MAX_EXTRAPOLATION_MS,
  ) {
    this.delayMs = delayMs;
    this.maxExtrapMs = maxExtrapMs;
  }

  public push(snap: RemoteCarSnapshot): void {
    if (this.snapshots.length > 0) {
      const last = this.snapshots[this.snapshots.length - 1];
      if (snap.timeMs < last.timeMs) {
        return; // ignore stale out-of-order snapshot
      }
      if (snap.timeMs === last.timeMs) {
        this.snapshots[this.snapshots.length - 1] = snap;
        return;
      }
    }
    this.snapshots.push(snap);
    if (this.snapshots.length > this.maxHistory) {
      this.snapshots.shift();
    }
  }

  public clear(): void {
    this.snapshots = [];
  }

  public get length(): number {
    return this.snapshots.length;
  }

  public sample(nowMs: number): InterpolatedRemotePose | null {
    const n = this.snapshots.length;
    if (n === 0) return null;
    if (n === 1) {
      const s = this.snapshots[0];
      return {
        x: s.x,
        y: s.y,
        z: s.z,
        yaw: s.yaw,
        speedKmh: s.speedKmh,
        steerAngle: s.steerAngle,
        roadPitch: s.roadPitch,
        roadRoll: s.roadRoll,
        rearSlipL: s.rearSlipL,
        rearSlipR: s.rearSlipR,
        handbrake: s.handbrake,
        isDrifting: s.isDrifting,
        disconnected: s.disconnected,
        extrapolating: false,
      };
    }

    const renderTime = nowMs - this.delayMs;
    const newest = this.snapshots[n - 1];
    const oldest = this.snapshots[0];

    // If renderTime is older than buffer, clamp to oldest
    if (renderTime <= oldest.timeMs) {
      return {
        x: oldest.x,
        y: oldest.y,
        z: oldest.z,
        yaw: oldest.yaw,
        speedKmh: oldest.speedKmh,
        steerAngle: oldest.steerAngle,
        roadPitch: oldest.roadPitch,
        roadRoll: oldest.roadRoll,
        rearSlipL: oldest.rearSlipL,
        rearSlipR: oldest.rearSlipR,
        handbrake: oldest.handbrake,
        isDrifting: oldest.isDrifting,
        disconnected: oldest.disconnected,
        extrapolating: false,
      };
    }

    // If renderTime passed newest snapshot, apply bounded velocity dead-reckoning
    if (renderTime >= newest.timeMs) {
      const dtSec = Math.min(this.maxExtrapMs, renderTime - newest.timeMs) / 1000;
      const damp = newest.disconnected ? 0 : dtSec * 0.85;
      return {
        x: newest.x + newest.vx * damp,
        y: newest.y,
        z: newest.z + newest.vz * damp,
        yaw: newest.yaw,
        speedKmh: newest.speedKmh,
        steerAngle: newest.steerAngle,
        roadPitch: newest.roadPitch,
        roadRoll: newest.roadRoll,
        rearSlipL: newest.rearSlipL,
        rearSlipR: newest.rearSlipR,
        handbrake: newest.handbrake,
        isDrifting: newest.isDrifting,
        disconnected: newest.disconnected,
        extrapolating: dtSec > 0.005,
      };
    }

    // Find bracketing pair [a, b] where a.timeMs <= renderTime <= b.timeMs
    let a = oldest;
    let b = newest;
    for (let i = n - 2; i >= 0; i--) {
      if (this.snapshots[i].timeMs <= renderTime) {
        a = this.snapshots[i];
        b = this.snapshots[i + 1];
        break;
      }
    }

    const span = Math.max(1, b.timeMs - a.timeMs);
    const t = Math.max(0, Math.min(1, (renderTime - a.timeMs) / span));

    // If huge teleport (e.g. player reset to start), snap instead of lerping across the map
    if (Math.hypot(b.x - a.x, b.z - a.z) > 35) {
      return {
        x: b.x,
        y: b.y,
        z: b.z,
        yaw: b.yaw,
        speedKmh: b.speedKmh,
        steerAngle: b.steerAngle,
        roadPitch: b.roadPitch,
        roadRoll: b.roadRoll,
        rearSlipL: b.rearSlipL,
        rearSlipR: b.rearSlipR,
        handbrake: b.handbrake,
        isDrifting: b.isDrifting,
        disconnected: b.disconnected,
        extrapolating: false,
      };
    }

    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      yaw: a.yaw + shortestAngleDelta(a.yaw, b.yaw) * t,
      speedKmh: a.speedKmh + (b.speedKmh - a.speedKmh) * t,
      steerAngle: a.steerAngle + (b.steerAngle - a.steerAngle) * t,
      roadPitch: a.roadPitch + (b.roadPitch - a.roadPitch) * t,
      roadRoll: a.roadRoll + (b.roadRoll - a.roadRoll) * t,
      rearSlipL: a.rearSlipL + (b.rearSlipL - a.rearSlipL) * t,
      rearSlipR: a.rearSlipR + (b.rearSlipR - a.rearSlipR) * t,
      handbrake: t >= 0.5 ? b.handbrake : a.handbrake,
      isDrifting: t >= 0.5 ? b.isDrifting : a.isDrifting,
      disconnected: b.disconnected,
      extrapolating: false,
    };
  }
}
