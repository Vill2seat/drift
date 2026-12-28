import { buildTrackSpline, type BuiltTrackData } from '../trackMath.ts';
import type { DriftZoneDef, TrackMetadata, TrackPointInput } from '../types.ts';

/**
 * Curated ~3.2 km mountain pass segment inspired by the Chuysky Tract (Altai, Russia)
 * between the Katun river valley and the Chike-Taman switchbacks.
 * Designed for flowing RWD drift chaining with elevation climbs, hairpins, and fast sweepers.
 */
const CHUYSKY_CONTROL_POINTS: TrackPointInput[] = [
  // Launch straight overlooking the Katun valley
  { x: 0, y: 12, z: 0, width: 13.0, bank: 0 },
  { x: 0, y: 13, z: -90, width: 12.6, bank: 0 },
  { x: 6, y: 16, z: -185, width: 12.2, bank: 0.02 },
  // Sweeper 1 (Right)
  { x: 52, y: 22, z: -265, width: 12.5, bank: 0.06 },
  { x: 130, y: 28, z: -292, width: 12.4, bank: 0.05 },
  { x: 205, y: 31, z: -255, width: 12.0, bank: 0.0 },
  // S-Curve 1 (Left -> Right transition)
  { x: 248, y: 36, z: -180, width: 12.2, bank: -0.05 },
  { x: 245, y: 42, z: -95, width: 12.0, bank: -0.04 },
  { x: 295, y: 48, z: -20, width: 12.4, bank: 0.05 },
  { x: 382, y: 54, z: -5, width: 12.4, bank: 0.05 },
  // Chike-Taman Hairpin A (Hard Left climbing)
  { x: 458, y: 62, z: -55, width: 13.2, bank: -0.08 },
  { x: 465, y: 71, z: -145, width: 13.0, bank: -0.07 },
  { x: 398, y: 79, z: -195, width: 12.5, bank: -0.04 },
  // High ridge fast transition
  { x: 345, y: 84, z: -275, width: 11.8, bank: 0.03 },
  { x: 378, y: 90, z: -370, width: 12.2, bank: 0.05 },
  { x: 460, y: 96, z: -420, width: 12.0, bank: 0.0 },
  // Switchback Pair (Right hairpin -> Left sweeping bowl)
  { x: 545, y: 102, z: -395, width: 13.0, bank: 0.08 },
  { x: 575, y: 109, z: -310, width: 12.8, bank: 0.07 },
  { x: 542, y: 114, z: -225, width: 12.2, bank: 0.0 },
  { x: 585, y: 119, z: -145, width: 12.5, bank: -0.06 },
  { x: 675, y: 122, z: -118, width: 12.4, bank: -0.05 },
  // Summit plateau and downhill canyon drop
  { x: 760, y: 120, z: -165, width: 12.2, bank: 0.0 },
  { x: 805, y: 112, z: -250, width: 12.2, bank: -0.05 },
  { x: 785, y: 102, z: -345, width: 12.0, bank: -0.03 },
  { x: 718, y: 91, z: -420, width: 12.5, bank: 0.05 },
  { x: 710, y: 80, z: -510, width: 12.2, bank: 0.03 },
  // Grand sweeping canyon hairpins to finish
  { x: 785, y: 69, z: -575, width: 13.2, bank: -0.07 },
  { x: 882, y: 58, z: -565, width: 13.0, bank: -0.06 },
  { x: 938, y: 48, z: -492, width: 12.5, bank: 0.04 },
  { x: 930, y: 38, z: -395, width: 12.2, bank: 0.05 },
  { x: 990, y: 29, z: -320, width: 12.4, bank: -0.04 },
  { x: 1080, y: 22, z: -305, width: 12.6, bank: 0.0 },
  { x: 1185, y: 18, z: -305, width: 13.4, bank: 0.0 },
];

const CHUYSKY_DRIFT_ZONES: DriftZoneDef[] = [
  { id: 'z1', name: 'Катунская дуга', startS: 205, endS: 445, direction: 'right', multiplier: 1.35 },
  { id: 'z2', name: 'Связка Чике-Таман', startS: 515, endS: 790, direction: 'switch', multiplier: 1.4 },
  { id: 'z3', name: 'Подъём на перевал', startS: 870, endS: 1140, direction: 'left', multiplier: 1.45 },
  { id: 'z4', name: 'Верхний серпантин', startS: 1410, endS: 1715, direction: 'switch', multiplier: 1.5 },
  { id: 'z5', name: 'Спуск в ущелье', startS: 1980, endS: 2300, direction: 'right', multiplier: 1.4 },
  { id: 'z6', name: 'Финальная шпилька', startS: 2420, endS: 2740, direction: 'left', multiplier: 1.45 },
];

let cachedChuyskyTrack: BuiltTrackData | null = null;

export function getChuyskyTrack(): BuiltTrackData {
  if (!cachedChuyskyTrack) {
    cachedChuyskyTrack = buildTrackSpline(CHUYSKY_CONTROL_POINTS, 6, 2.8, CHUYSKY_DRIFT_ZONES);
  }
  return cachedChuyskyTrack;
}

export const TRACK_CATALOG: TrackMetadata[] = [
  {
    id: 'chuysky_tract',
    name: 'Чуйский тракт',
    region: 'Алтай, Россия',
    lengthMeters: Math.round(getChuyskyTrack().totalLength),
    elevationGain: Math.round(getChuyskyTrack().maxY - getChuyskyTrack().minY),
    difficulty: 'Средняя',
    available: true,
    description: 'Горный перевал Чике-Таман: скоростные дуги, перекладки на подъёме и затяжные шпильки.',
    atmosphere: {
      skyTop: '#243c5e',
      skyHorizon: '#e8b684',
      fogColor: '#d9b594',
      fogDensity: 0.00145,
      sunColor: '#ffe4bc',
      sunDir: { x: 0.55, y: 0.36, z: -0.75 },
      hemiSky: '#8bb4db',
      hemiGround: '#59503d',
      asphaltTint: '#34373c',
      terrainPrimary: '#5d6b47',
      terrainSecondary: '#736c63',
    },
  },
  {
    id: 'kamchatka_pass',
    name: 'Авачинский серпантин',
    region: 'Камчатка, Россия',
    lengthMeters: 2416,
    elevationGain: 172,
    difficulty: 'Сложная',
    available: true,
    description: 'Вулканический базальт, низкая облачность и техничные закрытые повороты.',
    atmosphere: {
      skyTop: '#1f2937',
      skyHorizon: '#9ca3af',
      fogColor: '#8d97a4',
      fogDensity: 0.0022,
      sunColor: '#f3f4f6',
      sunDir: { x: 0.3, y: 0.5, z: -0.8 },
      hemiSky: '#94a3b8',
      hemiGround: '#374151',
      asphaltTint: '#2b2e33',
      terrainPrimary: '#4b5563',
      terrainSecondary: '#2f353d',
    },
  },
  {
    id: 'hakone_touge',
    name: 'Touge Hakone',
    region: 'Япония',
    lengthMeters: 1730,
    elevationGain: 118,
    difficulty: 'Эксперт',
    available: true,
    description: 'Узкая горная дорога в кедровом лесу: ритмичные перекладки и вечерние фонари.',
    atmosphere: {
      skyTop: '#111827',
      skyHorizon: '#4f4668',
      fogColor: '#282c3f',
      fogDensity: 0.0026,
      sunColor: '#f59e0b',
      sunDir: { x: -0.5, y: 0.25, z: -0.8 },
      hemiSky: '#6366f1',
      hemiGround: '#1f2937',
      asphaltTint: '#23262c',
      terrainPrimary: '#243a2e',
      terrainSecondary: '#374151',
    },
  },
  {
    id: 'pacific_coast',
    name: 'Pacific Coast Highway',
    region: 'Калифорния, США',
    lengthMeters: 2082,
    elevationGain: 17,
    difficulty: 'Средняя',
    available: true,
    description: 'Скоростная прибрежная трасса над океанскими скалами на закате.',
    atmosphere: {
      skyTop: '#1d4ed8',
      skyHorizon: '#fb923c',
      fogColor: '#e99d6f',
      fogDensity: 0.0012,
      sunColor: '#fed7aa',
      sunDir: { x: -0.8, y: 0.22, z: -0.55 },
      hemiSky: '#93c5fd',
      hemiGround: '#785a46',
      asphaltTint: '#36393f',
      terrainPrimary: '#8a7a52',
      terrainSecondary: '#7c6552',
    },
  },
];

export function getTrackMetadata(id: string): TrackMetadata {
  return TRACK_CATALOG.find((t) => t.id === id) ?? TRACK_CATALOG[0];
}
