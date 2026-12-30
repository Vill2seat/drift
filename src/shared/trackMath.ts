import type { RoadColliderMesh } from './roadCollider.ts';
import type { DriftZoneDef, TrackPointInput, TrackSample, Vec3 } from './types.ts';
import type { GeneratedWorldData } from './worldTypes.ts';

function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function crossVec3(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export interface BuiltTrackData {
  samples: TrackSample[];
  totalLength: number;
  minY: number;
  maxY: number;
  driftZones: DriftZoneDef[];
  world?: GeneratedWorldData;
  collider?: RoadColliderMesh;
}

export interface ClosestTrackResult {
  index: number;
  sample: TrackSample;
  lateralOffset: number; // positive = right side of road
  distSq: number;
  heightDiff: number;
}

/**
 * Generates evenly spaced TrackSample entries along an open Catmull-Rom road spline.
 * Reusable on both client and server (no Three.js or DOM imports).
 */
export function buildTrackSpline(
  controlPoints: TrackPointInput[],
  sampleSpacing = 6,
  shoulderWidth = 2.6,
  driftZones: DriftZoneDef[] = [],
): BuiltTrackData {
  const densePerSeg = 24;
  const rawPts: { x: number; y: number; z: number; width: number; bank: number; s: number }[] = [];

  const n = controlPoints.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = controlPoints[Math.max(0, i - 1)];
    const p1 = controlPoints[i];
    const p2 = controlPoints[i + 1];
    const p3 = controlPoints[Math.min(n - 1, i + 2)];

    const steps = i === n - 2 ? densePerSeg + 1 : densePerSeg;
    for (let j = 0; j < steps; j++) {
      const u = j / densePerSeg;
      const x = catmullRom(p0.x, p1.x, p2.x, p3.x, u);
      const y = catmullRom(p0.y, p1.y, p2.y, p3.y, u);
      const z = catmullRom(p0.z, p1.z, p2.z, p3.z, u);
      const width = catmullRom(
        p0.width ?? 11.5,
        p1.width ?? 11.5,
        p2.width ?? 11.5,
        p3.width ?? 11.5,
        u,
      );
      const bank = catmullRom(p0.bank ?? 0, p1.bank ?? 0, p2.bank ?? 0, p3.bank ?? 0, u);
      const prev = rawPts[rawPts.length - 1];
      const s = prev ? prev.s + Math.hypot(x - prev.x, y - prev.y, z - prev.z) : 0;
      rawPts.push({ x, y, z, width, bank, s });
    }
  }

  const totalLength = rawPts[rawPts.length - 1].s;
  const count = Math.max(40, Math.floor(totalLength / sampleSpacing));
  const evenPts: { x: number; y: number; z: number; width: number; bank: number; s: number }[] = [];

  let cursor = 0;
  for (let i = 0; i <= count; i++) {
    const targetS = (i / count) * totalLength;
    while (cursor < rawPts.length - 2 && rawPts[cursor + 1].s < targetS) {
      cursor++;
    }
    const a = rawPts[cursor];
    const b = rawPts[cursor + 1];
    const segLen = b.s - a.s || 1;
    const f = Math.max(0, Math.min(1, (targetS - a.s) / segLen));
    evenPts.push({
      x: a.x + (b.x - a.x) * f,
      y: a.y + (b.y - a.y) * f,
      z: a.z + (b.z - a.z) * f,
      width: Math.max(9.5, Math.min(15, a.width + (b.width - a.width) * f)),
      bank: Math.max(-0.18, Math.min(0.18, a.bank + (b.bank - a.bank) * f)),
      s: targetS,
    });
  }

  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const samples: TrackSample[] = [];
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < evenPts.length; i++) {
    const prev = evenPts[Math.max(0, i - 1)];
    const curr = evenPts[i];
    const next = evenPts[Math.min(evenPts.length - 1, i + 1)];

    minY = Math.min(minY, curr.y);
    maxY = Math.max(maxY, curr.y);

    const tangent = normalizeVec3({
      x: next.x - prev.x,
      y: next.y - prev.y,
      z: next.z - prev.z,
    });

    const baseRight = normalizeVec3(crossVec3(tangent, worldUp));
    const baseUp = normalizeVec3(crossVec3(baseRight, tangent));

    const cb = Math.cos(curr.bank);
    const sb = Math.sin(curr.bank);
    const right = normalizeVec3({
      x: baseRight.x * cb + baseUp.x * sb,
      y: baseRight.y * cb + baseUp.y * sb,
      z: baseRight.z * cb + baseUp.z * sb,
    });
    const up = normalizeVec3(crossVec3(right, tangent));

    // Signed horizontal curvature
    const yawPrev = Math.atan2(curr.x - prev.x, curr.z - prev.z);
    const yawNext = Math.atan2(next.x - curr.x, next.z - curr.z);
    let dyaw = yawNext - yawPrev;
    while (dyaw > Math.PI) dyaw -= Math.PI * 2;
    while (dyaw < -Math.PI) dyaw += Math.PI * 2;
    const ds = Math.max(0.5, (next.s - prev.s) * 0.5);
    const curvature = dyaw / ds;

    const horizLen = Math.hypot(next.x - prev.x, next.z - prev.z) || 1;
    const slope = (next.y - prev.y) / horizLen;

    samples.push({
      s: curr.s,
      t: curr.s / totalLength,
      pos: { x: curr.x, y: curr.y, z: curr.z },
      tangent,
      right,
      up,
      width: curr.width,
      shoulderWidth,
      curvature,
      slope,
      bank: curr.bank,
    });
  }

  return { samples, totalLength, minY, maxY, driftZones };
}

function lerpTrackSamples(a: TrackSample, b: TrackSample, f: number): TrackSample {
  const t = Math.max(0, Math.min(1, f));
  return {
    s: a.s + (b.s - a.s) * t,
    t: a.t + (b.t - a.t) * t,
    pos: {
      x: a.pos.x + (b.pos.x - a.pos.x) * t,
      y: a.pos.y + (b.pos.y - a.pos.y) * t,
      z: a.pos.z + (b.pos.z - a.pos.z) * t,
    },
    tangent: normalizeVec3({
      x: a.tangent.x + (b.tangent.x - a.tangent.x) * t,
      y: a.tangent.y + (b.tangent.y - a.tangent.y) * t,
      z: a.tangent.z + (b.tangent.z - a.tangent.z) * t,
    }),
    right: normalizeVec3({
      x: a.right.x + (b.right.x - a.right.x) * t,
      y: a.right.y + (b.right.y - a.right.y) * t,
      z: a.right.z + (b.right.z - a.right.z) * t,
    }),
    up: normalizeVec3({
      x: a.up.x + (b.up.x - a.up.x) * t,
      y: a.up.y + (b.up.y - a.up.y) * t,
      z: a.up.z + (b.up.z - a.up.z) * t,
    }),
    width: a.width + (b.width - a.width) * t,
    shoulderWidth: a.shoulderWidth + (b.shoulderWidth - a.shoulderWidth) * t,
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    slope: a.slope + (b.slope - a.slope) * t,
    bank: a.bank + (b.bank - a.bank) * t,
  };
}

export function getTrackSampleAtS(track: BuiltTrackData, s: number): TrackSample {
  const clamped = Math.max(0, Math.min(track.totalLength, s));
  const f = (clamped / track.totalLength) * (track.samples.length - 1);
  const idx0 = Math.max(0, Math.min(track.samples.length - 2, Math.floor(f)));
  return lerpTrackSamples(track.samples[idx0], track.samples[idx0 + 1], f - idx0);
}

export function getActiveDriftZone(track: BuiltTrackData, s: number): DriftZoneDef | null {
  for (let i = 0; i < track.driftZones.length; i++) {
    const z = track.driftZones[i];
    if (s >= z.startS && s <= z.endS) {
      return z;
    }
  }
  return null;
}

/**
 * Finds the closest continuously interpolated point along the track spline.
 * Matches the linearly interpolated road ribbon mesh with zero 6-meter step jumps.
 */
export function findClosestTrackPoint(
  track: BuiltTrackData,
  x: number,
  y: number,
  z: number,
  hintIndex?: number,
): ClosestTrackResult {
  const samples = track.samples;
  let bestIdx = 0;
  let bestDistSq = Infinity;

  if (hintIndex !== undefined && hintIndex >= 0 && hintIndex < samples.length) {
    const window = 28;
    const start = Math.max(0, hintIndex - window);
    const end = Math.min(samples.length - 1, hintIndex + window);
    for (let i = start; i <= end; i++) {
      const p = samples[i].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestDistSq) {
        bestDistSq = d;
        bestIdx = i;
      }
    }
  }

  // Fallback global search if hint was missing or car jumped far
  if (bestDistSq > 1600) {
    bestDistSq = Infinity;
    for (let i = 0; i < samples.length; i++) {
      const p = samples[i].pos;
      const dx = x - p.x;
      const dz = z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestDistSq) {
        bestDistSq = d;
        bestIdx = i;
      }
    }
  }

  // Project onto adjacent segment [i, i+1] and [i-1, i] to pick the true C0-continuous closest point
  const evalSeg = (i0: number) => {
    const a = samples[i0];
    const b = samples[i0 + 1];
    const abx = b.pos.x - a.pos.x;
    const abz = b.pos.z - a.pos.z;
    const abLenSq = abx * abx + abz * abz;
    const u = abLenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - a.pos.x) * abx + (z - a.pos.z) * abz) / abLenSq)) : 0;
    const px = a.pos.x + abx * u;
    const pz = a.pos.z + abz * u;
    const distSq = (x - px) * (x - px) + (z - pz) * (z - pz);
    return { i0, u, distSq };
  };

  let bestSeg = evalSeg(Math.min(samples.length - 2, Math.max(0, bestIdx)));
  if (bestIdx > 0) {
    const prevSeg = evalSeg(bestIdx - 1);
    if (prevSeg.distSq < bestSeg.distSq) {
      bestSeg = prevSeg;
    }
  }

  const sample = lerpTrackSamples(samples[bestSeg.i0], samples[bestSeg.i0 + 1], bestSeg.u);
  const dx = x - sample.pos.x;
  const dy = y - sample.pos.y;
  const dz = z - sample.pos.z;
  const lateralOffset = dx * sample.right.x + dy * sample.right.y + dz * sample.right.z;

  // Adjust exact road height based on lateral offset and banking
  const roadSurfaceY =
    sample.pos.y + lateralOffset * (sample.right.y / (Math.hypot(sample.right.x, sample.right.z) || 1));

  return {
    index: bestSeg.i0,
    sample,
    lateralOffset,
    distSq: bestSeg.distSq,
    heightDiff: y - roadSurfaceY,
  };
}

export function sampleRoadSurfaceY(sample: TrackSample, lateralOffset: number): number {
  const horiz = Math.hypot(sample.right.x, sample.right.z) || 1;
  return sample.pos.y + lateralOffset * (sample.right.y / horiz);
}
