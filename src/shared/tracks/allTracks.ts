import { buildTrackSpline, type BuiltTrackData } from '../trackMath.ts';
import type { DriftZoneDef, TrackPointInput } from '../types.ts';
import { getChuyskyTrack } from './chuyskyTract.ts';

/**
 * Avacha Volcanic Serpentine (Kamchatka, Russia) — ~3.3 km
 * Dramatic volcanic basalt switchbacks climbing through mist and steep ridges.
 */
const KAMCHATKA_POINTS: TrackPointInput[] = [
  { x: 0, y: 20, z: 0, width: 12.2, bank: 0 },
  { x: 0, y: 24, z: -95, width: 12.0, bank: 0 },
  { x: 34, y: 31, z: -185, width: 12.2, bank: 0.05 },
  { x: 112, y: 40, z: -220, width: 12.0, bank: 0.06 },
  { x: 185, y: 51, z: -175, width: 12.4, bank: -0.05 },
  { x: 215, y: 63, z: -92, width: 12.4, bank: -0.07 },
  { x: 280, y: 74, z: -38, width: 12.2, bank: 0.04 },
  { x: 368, y: 86, z: -60, width: 12.6, bank: 0.07 },
  { x: 402, y: 99, z: -145, width: 12.6, bank: 0.08 },
  { x: 356, y: 113, z: -228, width: 12.0, bank: -0.03 },
  { x: 318, y: 125, z: -315, width: 11.8, bank: -0.05 },
  { x: 372, y: 138, z: -398, width: 12.6, bank: 0.07 },
  { x: 465, y: 150, z: -410, width: 12.6, bank: 0.06 },
  { x: 532, y: 162, z: -348, width: 12.2, bank: -0.05 },
  { x: 545, y: 173, z: -252, width: 12.2, bank: -0.06 },
  { x: 618, y: 184, z: -195, width: 12.0, bank: 0.03 },
  { x: 705, y: 192, z: -225, width: 12.2, bank: 0.05 },
  { x: 752, y: 188, z: -312, width: 12.0, bank: 0.0 },
  { x: 730, y: 174, z: -408, width: 12.2, bank: -0.04 },
  { x: 685, y: 158, z: -498, width: 12.6, bank: 0.06 },
  { x: 726, y: 141, z: -592, width: 12.6, bank: 0.07 },
  { x: 824, y: 126, z: -618, width: 12.4, bank: -0.03 },
  { x: 908, y: 112, z: -565, width: 12.2, bank: -0.06 },
  { x: 942, y: 99, z: -472, width: 12.0, bank: 0.02 },
  { x: 1005, y: 88, z: -405, width: 12.4, bank: 0.04 },
  { x: 1095, y: 80, z: -405, width: 12.8, bank: 0.0 },
];

const KAMCHATKA_ZONES: DriftZoneDef[] = [
  { id: 'k1', name: 'Базальтовый вход', startS: 170, endS: 390, direction: 'right', multiplier: 1.4 },
  { id: 'k2', name: 'Пепельные виражи', startS: 510, endS: 780, direction: 'switch', multiplier: 1.5 },
  { id: 'k3', name: 'Подъём на кальдеру', startS: 940, endS: 1240, direction: 'left', multiplier: 1.55 },
  { id: 'k4', name: 'Вулканическая петля', startS: 1410, endS: 1730, direction: 'right', multiplier: 1.5 },
  { id: 'k5', name: 'Финишный спуск', startS: 1920, endS: 2220, direction: 'switch', multiplier: 1.45 },
];

/**
 * Hakone Touge (Japan) — ~2.9 km
 * Tight rhythmic cedar-forest switchbacks at dusk lit by amber street lamps.
 */
const HAKONE_POINTS: TrackPointInput[] = [
  { x: 0, y: 80, z: 0, width: 10.6, bank: 0 },
  { x: 0, y: 76, z: -82, width: 10.4, bank: 0 },
  { x: 42, y: 70, z: -150, width: 10.4, bank: 0.05 },
  { x: 116, y: 65, z: -162, width: 10.6, bank: 0.06 },
  { x: 162, y: 58, z: -102, width: 10.6, bank: -0.05 },
  { x: 154, y: 51, z: -26, width: 10.4, bank: -0.06 },
  { x: 214, y: 45, z: 22, width: 10.8, bank: 0.06 },
  { x: 290, y: 39, z: 12, width: 10.6, bank: 0.05 },
  { x: 332, y: 32, z: -55, width: 10.4, bank: -0.04 },
  { x: 302, y: 26, z: -135, width: 10.6, bank: -0.06 },
  { x: 330, y: 20, z: -215, width: 10.8, bank: 0.05 },
  { x: 412, y: 14, z: -236, width: 10.8, bank: 0.06 },
  { x: 472, y: 8, z: -182, width: 10.6, bank: -0.05 },
  { x: 468, y: 2, z: -100, width: 10.4, bank: -0.06 },
  { x: 528, y: -4, z: -48, width: 10.6, bank: 0.05 },
  { x: 604, y: -9, z: -72, width: 10.6, bank: 0.06 },
  { x: 638, y: -15, z: -148, width: 10.4, bank: -0.04 },
  { x: 608, y: -21, z: -228, width: 10.6, bank: -0.05 },
  { x: 642, y: -26, z: -306, width: 10.8, bank: 0.06 },
  { x: 720, y: -32, z: -328, width: 10.8, bank: 0.05 },
  { x: 790, y: -36, z: -285, width: 10.6, bank: 0.0 },
  { x: 865, y: -38, z: -280, width: 11.2, bank: 0.0 },
];

const HAKONE_ZONES: DriftZoneDef[] = [
  { id: 'h1', name: 'Кедровая связка', startS: 130, endS: 340, direction: 'switch', multiplier: 1.5 },
  { id: 'h2', name: 'Шпилька Акаги', startS: 420, endS: 660, direction: 'left', multiplier: 1.6 },
  { id: 'h3', name: 'Ночной спуск', startS: 760, endS: 1010, direction: 'switch', multiplier: 1.55 },
  { id: 'h4', name: 'Четыре перекладки', startS: 1100, endS: 1350, direction: 'switch', multiplier: 1.65 },
  { id: 'h5', name: 'Нижний туннель', startS: 1410, endS: 1620, direction: 'right', multiplier: 1.5 },
];

/**
 * Pacific Coast Highway (California, USA) — ~3.5 km
 * Fast golden-hour coastal sweepers perched above sandstone cliffs and ocean surf.
 */
const PCH_POINTS: TrackPointInput[] = [
  { x: 0, y: 24, z: 0, width: 14.0, bank: 0 },
  { x: 0, y: 23, z: -120, width: 13.8, bank: 0 },
  { x: 25, y: 21, z: -245, width: 13.6, bank: 0.03 },
  { x: 96, y: 18, z: -348, width: 13.8, bank: 0.05 },
  { x: 198, y: 17, z: -400, width: 13.8, bank: 0.04 },
  { x: 305, y: 22, z: -380, width: 13.4, bank: -0.04 },
  { x: 388, y: 29, z: -315, width: 13.4, bank: -0.05 },
  { x: 472, y: 34, z: -262, width: 13.6, bank: 0.03 },
  { x: 576, y: 32, z: -278, width: 13.6, bank: 0.04 },
  { x: 662, y: 27, z: -355, width: 13.4, bank: 0.02 },
  { x: 702, y: 24, z: -468, width: 13.8, bank: -0.05 },
  { x: 668, y: 20, z: -582, width: 13.8, bank: -0.05 },
  { x: 602, y: 18, z: -676, width: 13.4, bank: 0.02 },
  { x: 615, y: 22, z: -788, width: 13.8, bank: 0.06 },
  { x: 708, y: 28, z: -855, width: 13.8, bank: 0.06 },
  { x: 825, y: 32, z: -852, width: 13.6, bank: 0.02 },
  { x: 932, y: 30, z: -792, width: 13.6, bank: -0.03 },
  { x: 1028, y: 26, z: -745, width: 13.6, bank: 0.02 },
  { x: 1140, y: 24, z: -730, width: 14.2, bank: 0.0 },
];

const PCH_ZONES: DriftZoneDef[] = [
  { id: 'p1', name: 'Океанский вираж', startS: 180, endS: 440, direction: 'right', multiplier: 1.3 },
  { id: 'p2', name: 'Закатный гребень', startS: 560, endS: 830, direction: 'switch', multiplier: 1.4 },
  { id: 'p3', name: 'Песчаный обрыв', startS: 960, endS: 1240, direction: 'left', multiplier: 1.45 },
  { id: 'p4', name: 'Бухта Биг-Сур', startS: 1360, endS: 1630, direction: 'right', multiplier: 1.4 },
  { id: 'p5', name: 'Скоростная финишная', startS: 1720, endS: 1950, direction: 'switch', multiplier: 1.35 },
];

const trackCache = new Map<string, BuiltTrackData>();

export function getTrackDataById(trackId: string): BuiltTrackData {
  if (trackId === 'chuysky_tract') return getChuyskyTrack();

  const cached = trackCache.get(trackId);
  if (cached) return cached;

  let built: BuiltTrackData;
  if (trackId === 'kamchatka_pass') {
    built = buildTrackSpline(KAMCHATKA_POINTS, 6, 2.8, KAMCHATKA_ZONES);
  } else if (trackId === 'hakone_touge') {
    built = buildTrackSpline(HAKONE_POINTS, 6, 2.5, HAKONE_ZONES);
  } else if (trackId === 'pacific_coast') {
    built = buildTrackSpline(PCH_POINTS, 6, 3.2, PCH_ZONES);
  } else {
    return getChuyskyTrack();
  }

  trackCache.set(trackId, built);
  return built;
}
