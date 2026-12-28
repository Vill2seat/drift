import type { DriftEventBadge, DriftScoreState, DriftZoneDef, RunSummary, SurfaceType } from './types.ts';

export interface ScorerStepInput {
  dt: number;
  speedKmh: number;
  slipAngleDeg: number; // signed: + right, - left
  surface: SurfaceType;
  zone: DriftZoneDef | null;
  wallImpact: number; // 0..1
  wrongWay: boolean;
}

const MIN_SPEED_KMH = 22;
const MIN_ANGLE_DEG = 11;
const OPTIMAL_ANGLE_MIN = 24;
const OPTIMAL_ANGLE_MAX = 58;
const SPINOUT_ANGLE_DEG = 82;
const COMBO_WINDOW_SEC = 1.25;
const MAX_MULTIPLIER = 6;
const TRANSITION_COOLDOWN_SEC = 0.45;

/**
 * Deterministic drift scoring core shared by client HUD and future Colyseus server validation.
 */
export class DriftScorerCore {
  public state: DriftScoreState;
  private nextEventId = 1;
  private lastTransitionTime = -10;
  private simTime = 0;

  constructor() {
    this.state = this.createEmptyState();
  }

  private createEmptyState(): DriftScoreState {
    return {
      totalScore: 0,
      activeComboScore: 0,
      multiplier: 1,
      isDrifting: false,
      comboTimer: 0,
      comboWindow: COMBO_WINDOW_SEC,
      activeDuration: 0,
      currentAngleDeg: 0,
      currentZoneId: null,
      currentZoneName: null,
      lastDirection: 0,
      transitionCount: 0,
      maxAngleDeg: 0,
      maxSpeedKmh: 0,
      bestCombo: 0,
      wallHits: 0,
      offRoadSeconds: 0,
      cleanSeconds: 0,
      totalRunSeconds: 0,
      events: [],
    };
  }

  public reset(): void {
    this.state = this.createEmptyState();
    this.lastTransitionTime = -10;
    this.simTime = 0;
  }

  private pushEvent(label: string, bonus: number, tone: DriftEventBadge['tone']): void {
    this.state.events = [
      ...this.state.events.slice(-3),
      {
        id: this.nextEventId++,
        label,
        bonus,
        tone,
        createdAt: this.simTime,
      },
    ];
  }

  public step(input: ScorerStepInput): void {
    const dt = Math.min(Math.max(input.dt, 0), 0.1);
    this.simTime += dt;
    this.state.totalRunSeconds += dt;

    // Expire old event badges
    if (this.state.events.length > 0) {
      this.state.events = this.state.events.filter((e) => this.simTime - e.createdAt < 1.8);
    }

    const absAngle = Math.abs(input.slipAngleDeg);
    const speed = Math.max(0, input.speedKmh);

    this.state.currentAngleDeg = absAngle;
    this.state.maxSpeedKmh = Math.max(this.state.maxSpeedKmh, speed);
    this.state.currentZoneId = input.zone?.id ?? null;
    this.state.currentZoneName = input.zone?.name ?? null;

    if (input.surface === 'shoulder') {
      this.state.offRoadSeconds += dt;
    } else if (!input.wrongWay && input.wallImpact < 0.08) {
      this.state.cleanSeconds += dt;
    }

    // Handle wall collisions
    if (input.wallImpact > 0.22) {
      this.state.wallHits += 1;
      if (input.wallImpact > 0.55 && this.state.activeComboScore > 0) {
        this.state.activeComboScore = 0;
        this.state.multiplier = 1;
        this.state.comboTimer = 0;
        this.state.isDrifting = false;
        this.state.lastDirection = 0;
        this.state.activeDuration = 0;
        this.pushEvent('УДАР — КОМБО СБРОШЕНО', 0, 'red');
      } else if (this.state.activeComboScore > 0) {
        const lost = Math.round(this.state.activeComboScore * 0.25);
        this.state.activeComboScore = Math.max(0, this.state.activeComboScore - lost);
        this.pushEvent('КАСАНИЕ -25%', -lost, 'red');
      }
    }

    // Spinout check
    if (absAngle > SPINOUT_ANGLE_DEG && speed > 18) {
      if (this.state.activeComboScore > 0) {
        this.state.activeComboScore = 0;
        this.state.multiplier = 1;
        this.state.comboTimer = 0;
        this.state.isDrifting = false;
        this.state.lastDirection = 0;
        this.state.activeDuration = 0;
        this.pushEvent('РАЗВОРОТ', 0, 'red');
      }
      return;
    }

    const qualifying = !input.wrongWay && speed >= MIN_SPEED_KMH && absAngle >= MIN_ANGLE_DEG;

    if (qualifying) {
      const dir: -1 | 1 = input.slipAngleDeg >= 0 ? 1 : -1;

      if (!this.state.isDrifting && this.state.activeComboScore === 0) {
        this.state.multiplier = 1;
        this.state.activeDuration = 0;
      }

      // Detect drift transition (перекладка)
      if (
        this.state.lastDirection !== 0 &&
        dir !== this.state.lastDirection &&
        this.simTime - this.lastTransitionTime > TRANSITION_COOLDOWN_SEC &&
        this.state.activeComboScore > 40
      ) {
        this.lastTransitionTime = this.simTime;
        this.state.transitionCount += 1;
        this.state.multiplier = Math.min(MAX_MULTIPLIER, this.state.multiplier + 1);
        const bonus = 150 * this.state.multiplier;
        this.state.activeComboScore += bonus;
        this.pushEvent(`ПЕРЕКЛАДКА ×${this.state.multiplier}`, bonus, 'amber');
      }

      this.state.lastDirection = dir;
      this.state.isDrifting = true;
      this.state.comboTimer = COMBO_WINDOW_SEC;
      this.state.activeDuration += dt;
      this.state.maxAngleDeg = Math.max(this.state.maxAngleDeg, Math.min(absAngle, 78));

      // Angle curve peaks between 24..58 deg
      let angleFactor = 0.65;
      if (absAngle >= OPTIMAL_ANGLE_MIN && absAngle <= OPTIMAL_ANGLE_MAX) {
        angleFactor = 1.0 + ((absAngle - OPTIMAL_ANGLE_MIN) / (OPTIMAL_ANGLE_MAX - OPTIMAL_ANGLE_MIN)) * 0.45;
      } else if (absAngle > OPTIMAL_ANGLE_MAX) {
        angleFactor = 1.25 - ((absAngle - OPTIMAL_ANGLE_MAX) / (SPINOUT_ANGLE_DEG - OPTIMAL_ANGLE_MAX)) * 0.45;
      } else {
        angleFactor = 0.55 + ((absAngle - MIN_ANGLE_DEG) / (OPTIMAL_ANGLE_MIN - MIN_ANGLE_DEG)) * 0.45;
      }

      const speedFactor = Math.min(2.2, speed / 52);
      const zoneFactor = input.zone && input.surface === 'asphalt' ? input.zone.multiplier : 1.0;
      const surfaceFactor = input.surface === 'shoulder' ? 0.55 : 1.0;

      // Base points per second
      const ptsPerSec = 185 * angleFactor * speedFactor * zoneFactor * surfaceFactor;
      this.state.activeComboScore += ptsPerSec * dt;

      // Reward holding a long continuous drift with multiplier bump
      if (
        this.state.activeDuration > 2.6 &&
        this.state.multiplier < 3 &&
        this.simTime - this.lastTransitionTime > 2.0
      ) {
        this.state.multiplier = Math.min(MAX_MULTIPLIER, this.state.multiplier + 1);
        this.lastTransitionTime = this.simTime;
        this.pushEvent(`ДЕРЖИШЬ УГОЛ ×${this.state.multiplier}`, 0, 'cyan');
      }
    } else {
      this.state.isDrifting = false;
      if (this.state.activeComboScore > 0) {
        this.state.comboTimer -= dt;
        if (this.state.comboTimer <= 0) {
          this.bankCombo();
        }
      }
    }
  }

  public bankCombo(): void {
    if (this.state.activeComboScore <= 0) return;
    const banked = Math.round(this.state.activeComboScore * this.state.multiplier);
    this.state.totalScore += banked;
    if (banked > this.state.bestCombo) {
      this.state.bestCombo = banked;
    }
    if (banked >= 500) {
      this.pushEvent('СЕРИЯ ЗАСЧИТАНА', banked, 'emerald');
    }
    this.state.activeComboScore = 0;
    this.state.multiplier = 1;
    this.state.comboTimer = 0;
    this.state.lastDirection = 0;
    this.state.activeDuration = 0;
  }

  public snapshot(): DriftScoreState {
    return {
      ...this.state,
      activeComboScore: Math.round(this.state.activeComboScore),
      totalScore: Math.round(this.state.totalScore),
      events: this.state.events.map((e) => ({ ...e })),
    };
  }

  public buildSummary(
    trackId: string,
    trackName: string,
    vehicleName: string,
    completed: boolean,
  ): RunSummary {
    this.bankCombo();
    const total = Math.round(this.state.totalScore);
    const totalTime = Math.max(0.1, this.state.totalRunSeconds);
    const cleanRate = Math.max(
      0,
      Math.min(100, Math.round((this.state.cleanSeconds / totalTime) * 100 - this.state.wallHits * 5)),
    );

    let rank: RunSummary['rank'] = 'D';
    if (total >= 32000) rank = 'S';
    else if (total >= 20000) rank = 'A';
    else if (total >= 11000) rank = 'B';
    else if (total >= 4500) rank = 'C';

    return {
      trackId,
      trackName,
      vehicleName,
      totalScore: total,
      bestCombo: Math.round(this.state.bestCombo),
      maxAngleDeg: Math.round(this.state.maxAngleDeg),
      maxSpeedKmh: Math.round(this.state.maxSpeedKmh),
      transitions: this.state.transitionCount,
      wallHits: this.state.wallHits,
      runTimeSeconds: Math.round(totalTime * 10) / 10,
      cleanRatePercent: cleanRate,
      rank,
      completed,
    };
  }
}
