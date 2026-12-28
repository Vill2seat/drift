import type { FactorySetupValues, VehicleConfig } from './types.ts';

export function getFactoryDefaultSetup(spec: VehicleConfig): FactorySetupValues {
  const sc = spec.setupSchema;
  return {
    camberFront: sc.camberFront.default,
    camberRear: sc.camberRear.default,
    toeFront: sc.toeFront.default,
    toeRear: sc.toeRear.default,
    casterFront: sc.casterFront.default,
    tirePressureFront: sc.tirePressureFront.default,
    tirePressureRear: sc.tirePressureRear.default,
    damperFront: sc.damperFront.default,
    damperRear: sc.damperRear.default,
    lsdPreload: sc.lsdPreload.default,
    diffWelded: sc.weldedDiff.default,
  };
}

function clampAndStep(val: number, min: number, max: number, step: number): number {
  if (!Number.isFinite(val)) return min;
  const clamped = Math.max(min, Math.min(max, val));
  if (step <= 0) return clamped;
  const rounded = Math.round((clamped - min) / step) * step + min;
  return Math.round(rounded * 1000) / 1000;
}

/**
 * Strictly validates and clamps any setup object against the vehicle's factory schema.
 * Unavailable factory adjustments are forcibly reset to factory defaults so neither UI
 * nor network clients can apply illegal aftermarket values.
 */
export function validateAndClampSetup(
  spec: VehicleConfig,
  raw: Partial<FactorySetupValues> | null | undefined,
): FactorySetupValues {
  const sc = spec.setupSchema;
  const def = getFactoryDefaultSetup(spec);
  if (!raw) return def;

  const sanitizeRange = (key: keyof Omit<FactorySetupValues, 'diffWelded'>): number => {
    const cap = sc[key];
    if (!cap.adjustable) return cap.default;
    const candidate = raw[key];
    return typeof candidate === 'number' ? clampAndStep(candidate, cap.min, cap.max, cap.step) : cap.default;
  };

  return {
    camberFront: sanitizeRange('camberFront'),
    camberRear: sanitizeRange('camberRear'),
    toeFront: sanitizeRange('toeFront'),
    toeRear: sanitizeRange('toeRear'),
    casterFront: sanitizeRange('casterFront'),
    tirePressureFront: sanitizeRange('tirePressureFront'),
    tirePressureRear: sanitizeRange('tirePressureRear'),
    damperFront: sanitizeRange('damperFront'),
    damperRear: sanitizeRange('damperRear'),
    lsdPreload: sanitizeRange('lsdPreload'),
    diffWelded: sc.weldedDiff.available ? Boolean(raw.diffWelded) : false,
  };
}

export function isSetupEqual(a: FactorySetupValues, b: FactorySetupValues): boolean {
  return (
    Math.abs(a.camberFront - b.camberFront) < 0.001 &&
    Math.abs(a.camberRear - b.camberRear) < 0.001 &&
    Math.abs(a.toeFront - b.toeFront) < 0.001 &&
    Math.abs(a.toeRear - b.toeRear) < 0.001 &&
    Math.abs(a.casterFront - b.casterFront) < 0.001 &&
    Math.abs(a.tirePressureFront - b.tirePressureFront) < 0.001 &&
    Math.abs(a.tirePressureRear - b.tirePressureRear) < 0.001 &&
    Math.abs(a.damperFront - b.damperFront) < 0.001 &&
    Math.abs(a.damperRear - b.damperRear) < 0.001 &&
    Math.abs(a.lsdPreload - b.lsdPreload) < 0.001 &&
    a.diffWelded === b.diffWelded
  );
}
