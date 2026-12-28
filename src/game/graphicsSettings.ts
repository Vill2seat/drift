export type GraphicsQuality = 'low' | 'medium' | 'high';

export interface GraphicsQualityConfig {
  id: GraphicsQuality;
  label: string;
  pixelRatioCap: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  lodHighDistM: number;
  foliageDensity: number; // 0..1 multiplier for instanced trees/rocks
  maxParticles: number;
  useSoftboxes: boolean;
  envIntensity: number;
}

export const GRAPHICS_PRESETS: Record<GraphicsQuality, GraphicsQualityConfig> = {
  low: {
    id: 'low',
    label: 'Низкие',
    pixelRatioCap: 1.0,
    shadowMapSize: 512,
    shadowsEnabled: false,
    lodHighDistM: 28,
    foliageDensity: 0.45,
    maxParticles: 90,
    useSoftboxes: false,
    envIntensity: 0.85,
  },
  medium: {
    id: 'medium',
    label: 'Средние',
    pixelRatioCap: 1.5,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    lodHighDistM: 52,
    foliageDensity: 0.72,
    maxParticles: 160,
    useSoftboxes: false,
    envIntensity: 1.0,
  },
  high: {
    id: 'high',
    label: 'Высокие',
    pixelRatioCap: 2.0,
    shadowMapSize: 2048,
    shadowsEnabled: true,
    lodHighDistM: 90,
    foliageDensity: 1.0,
    maxParticles: 240,
    useSoftboxes: true,
    envIntensity: 1.15,
  },
};

export type GarageCameraPreset =
  | 'hero'
  | 'front'
  | 'rear'
  | 'side'
  | 'wheels'
  | 'engine'
  | 'suspension'
  | 'underbody'
  | 'interior'
  | 'trunk';

export const GARAGE_QUALITY_STORAGE_KEY = 'sdo_graphics_quality_v1';

export function loadGraphicsQuality(): GraphicsQuality {
  try {
    const raw = window.localStorage.getItem(GARAGE_QUALITY_STORAGE_KEY);
    if (raw === 'low' || raw === 'medium' || raw === 'high') return raw;
  } catch {
    // ignore storage errors
  }
  return 'high';
}

export function saveGraphicsQuality(q: GraphicsQuality): void {
  try {
    window.localStorage.setItem(GARAGE_QUALITY_STORAGE_KEY, q);
  } catch {
    // ignore storage errors
  }
}
