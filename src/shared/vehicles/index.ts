import { NISSAN_SILVIA_S15_SPEC_R } from './nissanSilviaS15.ts';
import { NISSAN_SKYLINE_R34_25GT_T } from './nissanSkylineR34.ts';
import { PLANNED_VEHICLE_ROSTER } from './plannedRoster.ts';
import { TOYOTA_CHASER_JZX100_TOURERV } from './toyotaChaserJzx100.ts';
import type { VehicleConfig } from './types.ts';

export * from './types.ts';
export * from './setup.ts';
export * from './assetManifest.ts';

/** Playable MVP trio delivered first, in exact priority order. */
export const MVP_VEHICLES: VehicleConfig[] = [
  NISSAN_SILVIA_S15_SPEC_R,
  TOYOTA_CHASER_JZX100_TOURERV,
  NISSAN_SKYLINE_R34_25GT_T,
];

/** Complete catalog (3 playable MVP cars + 14 planned trims/years). */
export const FULL_VEHICLE_CATALOG: VehicleConfig[] = [
  ...MVP_VEHICLES,
  ...PLANNED_VEHICLE_ROSTER,
];

export function getVehicleConfigById(id: string): VehicleConfig {
  return FULL_VEHICLE_CATALOG.find((v) => v.id === id) ?? MVP_VEHICLES[0];
}

export function getPlayableVehicles(): VehicleConfig[] {
  return FULL_VEHICLE_CATALOG;
}
