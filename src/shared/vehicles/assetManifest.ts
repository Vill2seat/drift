import type { VehicleAssetMetadata, VehicleConfig } from './types.ts';

const STANDARD_PARTS_LIST = [
  'Лофтированный кузов по заводским габаритам',
  'Капот (шарнир + амортизация открытия)',
  'Двери с внутренними картами и зеркалами',
  'Багажник / моторная крышка (для MR)',
  'Бамперы, пороги, решётка, остекление',
  'Дворники с анимацией, ручки, лючок бака',
  'Заводские диски (верное число спиц/болтов), протектор',
  'Тормозные диски, суппорты, колодки, пыльники, шланги',
  'Индивидуальный двигатель, впуск/выпуск, радиатор, ремни, вентиляторы',
  'Подвеска (стойки, пружины, рычаги, стабилизаторы, дифференциал/приводы)',
  'Салон RHD (сиденья, руль, приборы со стрелками, КПП, ручник, педали)',
  'Рабочие фары (вкл. pop-up), стопы, поворотники, задний ход',
];

const REFERENCE_BASE_BY_MAKE: Record<VehicleConfig['manufacturer'], string[]> = {
  Nissan: ['Nissan Heritage Collection', 'Nissan JDM Factory Brochure', 'jdmmeikan.com'],
  Toyota: ['Toyota Global Newsroom / GAZOO Heritage', 'Toyota JDM Catalog', 'goo-net-exchange.com'],
  Mazda: ['Mazda Historical Archive', 'Mazda JDM Catalog', 'jdmmeikan.com'],
  Honda: ['Honda Newsroom / Collection Hall', 'Honda JDM Catalog', 'j-garage.com'],
};

const EXTERNAL_SOURCE_NOTES: Record<string, string> = {
  r32_gtr: 'CGTrader/Fab: есть high-poly BNR32 ($40–140, Royalty-Free), но реже с RB26DETT под капотом. Рекомендуется Blender-доработка экспортного GLB.',
  r33_gtr: 'CGTrader/Sketchfab: доступны BCNR33 (Standard/CC-BY), проверять наличие салона и тормозов Brembo.',
  r34_gtr: 'CGTrader/Fab: широкий выбор BNR34 V-Spec с интерьером и RB26 ($50–180). Остерегаться рипов без лицензии.',
  mark2_jzx90: 'Редкий на западных стоках; предпочтительна доработка в Blender от референсных чертежей.',
  mark2_jzx100: 'Sketchfab/CGTrader: встречаются JZX100 Tourer V, часто с обвесами — требуется очистка до заводского вида.',
  nb: 'CGTrader/Fab: много стоковых NB8C; проверять различие фар NB1/NB2.',
  nsx_na1: 'CGTrader/Fab/Sketchfab: хороший выбор NA1, часто без проработанного моторного отсека C30A.',
  civic_eg6: 'CGTrader/Sketchfab: популярный кузов EG6, внимательно фильтровать aftermarket-обвесы.',
  integra_dc2: 'CGTrader/Fab: выбирать именно JDM 98-Spec (прямоугольная оптика, 5-шпилечные диски 16").',
};

export function getVehicleAssetMetadata(spec: VehicleConfig): VehicleAssetMetadata {
  const makeRefs = REFERENCE_BASE_BY_MAKE[spec.manufacturer] ?? ['JDM Factory Specs'];
  const engineNote =
    spec.engineBayLocation === 'mid'
      ? 'Среднемоторный отсек (под задней стеклянной крышкой)'
      : 'Передний моторный отсек';
  return {
    vehicleId: spec.id,
    trimFullName: `${spec.displayName} (${spec.year} ${spec.market})`,
    year: spec.year,
    glbDropInPath: `/models/vehicles/${spec.id}.glb`,
    modelSource: spec.modelStatus === 'blender_glb' ? 'blender_glb' : 'procedural_production_rig',
    licenseStatus:
      spec.modelStatus === 'blender_glb'
        ? 'licensed_third_party_glb'
        : 'original_procedural_commercial_safe',
    referenceSources: [...makeRefs, `${spec.engine.code} / ${spec.transmission.code} factory sheet`],
    implementedParts: [...STANDARD_PARTS_LIST, engineNote, `Привод: ${spec.drivetrain}`],
    externalAssetSearchNotes:
      EXTERNAL_SOURCE_NOTES[spec.visualPreset] ??
      'Доступен экспорт процедурного GLB в Blender для ручной скульптурной доработки или замены на лицензированный стоковый ассет CGTrader/Fab.',
  };
}
