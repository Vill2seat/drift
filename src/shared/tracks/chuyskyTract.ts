import { buildRoadCollider } from '../roadCollider.ts';
import { type BuiltTrackData } from '../trackMath.ts';
import type { TrackMetadata } from '../types.ts';
import { CHUYSKY_TRACT_GENERATED } from './generated/chuyskyTractGenerated.ts';

let cachedChuyskyTrack: BuiltTrackData | null = null;

export function getChuyskyTrack(): BuiltTrackData {
  if (!cachedChuyskyTrack) {
    const gen = CHUYSKY_TRACT_GENERATED;
    const chunks = gen.world.chunks;
    const collider = buildRoadCollider(
      gen.samples,
      gen.world.crossSlope,
      (sampleIdx) => {
        for (let i = 0; i < chunks.length; i++) {
          if (sampleIdx >= chunks[i].startIdx && sampleIdx <= chunks[i].endIdx) return i;
        }
        return chunks.length - 1;
      },
    );
    cachedChuyskyTrack = {
      samples: gen.samples,
      totalLength: gen.totalLength,
      minY: gen.minY,
      maxY: gen.maxY,
      driftZones: gen.driftZones,
      world: gen.world,
      collider,
    };
  }
  return cachedChuyskyTrack;
}

export const TRACK_CATALOG: TrackMetadata[] = [
  {
    id: 'chuysky_tract',
    name: 'Чуйский тракт',
    region: 'Алтай, Россия · Р-256',
    lengthMeters: Math.round(getChuyskyTrack().totalLength),
    elevationGain: Math.round(getChuyskyTrack().maxY - getChuyskyTrack().minY),
    difficulty: 'Средняя',
    available: true,
    description: 'Перевал Чике-Таман (1292 м): реальный профиль высот, банковка, перекрёстки, знаки и 8 стриминг-чанков.',
    atmosphere: {
      skyTop: '#243c5e',
      skyHorizon: '#e8b684',
      fogColor: '#d9b594',
      fogDensity: 0.00125,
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
