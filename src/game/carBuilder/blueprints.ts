import type { VehicleConfig } from '../../shared/vehicles/types.ts';

export type HeadlightStyle =
  | 'popup'
  | 'box_s13'
  | 'angry_s14'
  | 'swept_s15'
  | 'r32_thin'
  | 'r33_slim'
  | 'twin_r34'
  | 'smooth_jzx90'
  | 'wide_jzx100'
  | 'quad_supra'
  | 'round_s2000';

export type TaillightStyle =
  | 'brick_s13'
  | 'wide_s14'
  | 'twin_s15'
  | 'quad_r32'
  | 'r33_quad'
  | 'quad_r34'
  | 'panda_ae86'
  | 'bar_jzx90'
  | 'bar_jzx100'
  | 'oval_supra'
  | 'grid_fc'
  | 'blackout_fd'
  | 'pill_na'
  | 'twin_s2000';

export type ExhaustStyle = 'single' | 'twin_side' | 'dual_split';

export interface CarBlueprint {
  preset: VehicleConfig['visualPreset'];
  /** Lower beltline height relative to ride height (m) */
  beltHeight: number;
  /** Front nose tip height relative to ride height (m) */
  noseHeight: number;
  /** Rear deck height relative to ride height (m) */
  deckHeight: number;
  /** Front bumper overhang chin height (m) */
  frontChinY: number;
  /** Rear bumper lower height (m) */
  rearBottomY: number;
  /** Longitudinal position ratio (0 = center, + = front -Z, - = rear +Z) */
  cowlFrac: number;        // base of windshield (0..1 of halfL)
  roofFrontFrac: number;   // top of windshield
  roofRearFrac: number;    // back edge of roof (negative = behind center)
  deckEndFrac: number;     // rear corner of trunk/hatch
  /** Inward slope factor of cabin glass (0.76 = sporty coupe, 0.84 = sedan) */
  tumblehome: number;
  /** Front & rear width taper near bumper ends (0.85..0.96) */
  noseTaper: number;
  tailTaper: number;
  /** Sculpted fender flare bulge around wheel arches (m) */
  frontFlare: number;
  rearFlare: number;
  /** Crown curvature of roof & hood (m) */
  hoodCrown: number;
  roofCrown: number;
  /** Roundedness factor of side planform (0 = crisp 80s wedge, 1 = curved 90s aero) */
  curviness: number;
  /** Hood bulge / scoop / vent */
  hoodDetail: 'none' | 'bulge' | 'fc_scoop' | 'naca_vent' | 'vents_s15';
  /** Two-tone lower cladding color (e.g. AE86 Panda, S13 two-tone) */
  twoToneHex?: string;
  twoToneHeightFrac?: number;
  headlight: HeadlightStyle;
  taillight: TaillightStyle;
  exhaust: ExhaustStyle;
  hasIntercooler: boolean;
  hasFogLights: boolean;
  hasOpenTop: boolean;
  hasRollHoops: boolean;
  hasSunroofTrim: boolean;
  hasChromeGrilleBar: boolean;
  amberCorners: boolean;
  caliperHex: string;
}

export const CAR_BLUEPRINTS: Record<VehicleConfig['visualPreset'], CarBlueprint> = {
  // 1. Nissan Silvia S13 (1989/1992) — crisp brick coupe, low belt, classic two-tone skirt
  s13: {
    preset: 's13',
    beltHeight: 0.43,
    noseHeight: 0.34,
    deckHeight: 0.46,
    frontChinY: 0.08,
    rearBottomY: 0.1,
    cowlFrac: 0.28,
    roofFrontFrac: -0.02,
    roofRearFrac: -0.44,
    deckEndFrac: -0.92,
    tumblehome: 0.78,
    noseTaper: 0.91,
    tailTaper: 0.93,
    frontFlare: 0.028,
    rearFlare: 0.036,
    hoodCrown: 0.02,
    roofCrown: 0.035,
    curviness: 0.28,
    hoodDetail: 'none',
    twoToneHex: '#252932',
    twoToneHeightFrac: 0.36,
    headlight: 'box_s13',
    taillight: 'brick_s13',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: true,
    hasChromeGrilleBar: false,
    amberCorners: true,
    caliperHex: '#4b5563',
  },
  // 2. Nissan Silvia S14 Kouki (1997) — aggressive angular eyes, wider hips
  s14: {
    preset: 's14',
    beltHeight: 0.45,
    noseHeight: 0.35,
    deckHeight: 0.48,
    frontChinY: 0.075,
    rearBottomY: 0.1,
    cowlFrac: 0.29,
    roofFrontFrac: 0.0,
    roofRearFrac: -0.46,
    deckEndFrac: -0.93,
    tumblehome: 0.77,
    noseTaper: 0.9,
    tailTaper: 0.92,
    frontFlare: 0.036,
    rearFlare: 0.048,
    hoodCrown: 0.025,
    roofCrown: 0.04,
    curviness: 0.48,
    hoodDetail: 'bulge',
    headlight: 'angry_s14',
    taillight: 'wide_s14',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: false,
    caliperHex: '#374151',
  },
  // 3. Nissan Silvia S15 Spec-R (1999) — sleek swept nose, crisp sculpted flanks
  s15: {
    preset: 's15',
    beltHeight: 0.45,
    noseHeight: 0.33,
    deckHeight: 0.47,
    frontChinY: 0.068,
    rearBottomY: 0.095,
    cowlFrac: 0.3,
    roofFrontFrac: 0.01,
    roofRearFrac: -0.47,
    deckEndFrac: -0.93,
    tumblehome: 0.75,
    noseTaper: 0.88,
    tailTaper: 0.91,
    frontFlare: 0.04,
    rearFlare: 0.055,
    hoodCrown: 0.03,
    roofCrown: 0.045,
    curviness: 0.62,
    hoodDetail: 'vents_s15',
    headlight: 'swept_s15',
    taillight: 'twin_s15',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: false,
    caliperHex: '#52525b',
  },
  // 4. Nissan Skyline R32 GTS-t (1991) — compact boxy 90s coupe, quad round tails
  r32: {
    preset: 'r32',
    beltHeight: 0.46,
    noseHeight: 0.37,
    deckHeight: 0.49,
    frontChinY: 0.085,
    rearBottomY: 0.11,
    cowlFrac: 0.27,
    roofFrontFrac: 0.03,
    roofRearFrac: -0.45,
    deckEndFrac: -0.94,
    tumblehome: 0.79,
    noseTaper: 0.92,
    tailTaper: 0.94,
    frontFlare: 0.034,
    rearFlare: 0.042,
    hoodCrown: 0.02,
    roofCrown: 0.032,
    curviness: 0.25,
    hoodDetail: 'bulge',
    headlight: 'r32_thin',
    taillight: 'quad_r32',
    exhaust: 'twin_side',
    hasIntercooler: true,
    hasFogLights: false,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: true,
    caliperHex: '#374151',
  },
  // 5. Nissan Skyline R33 GTS25t (1995) — longer flowing coupe, wide stance
  r33: {
    preset: 'r33',
    beltHeight: 0.48,
    noseHeight: 0.38,
    deckHeight: 0.52,
    frontChinY: 0.085,
    rearBottomY: 0.11,
    cowlFrac: 0.28,
    roofFrontFrac: 0.04,
    roofRearFrac: -0.46,
    deckEndFrac: -0.93,
    tumblehome: 0.78,
    noseTaper: 0.9,
    tailTaper: 0.92,
    frontFlare: 0.038,
    rearFlare: 0.052,
    hoodCrown: 0.028,
    roofCrown: 0.04,
    curviness: 0.55,
    hoodDetail: 'bulge',
    headlight: 'r33_slim',
    taillight: 'r33_quad',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: true,
    caliperHex: '#3f3f46',
  },
  // 6. Nissan Skyline R34 25GT Turbo (1998) — muscular crisp nose, iconic asymmetric quad tails
  r34: {
    preset: 'r34',
    beltHeight: 0.49,
    noseHeight: 0.4,
    deckHeight: 0.53,
    frontChinY: 0.075,
    rearBottomY: 0.105,
    cowlFrac: 0.29,
    roofFrontFrac: 0.06,
    roofRearFrac: -0.46,
    deckEndFrac: -0.95,
    tumblehome: 0.79,
    noseTaper: 0.92,
    tailTaper: 0.94,
    frontFlare: 0.042,
    rearFlare: 0.056,
    hoodCrown: 0.026,
    roofCrown: 0.034,
    curviness: 0.34,
    hoodDetail: 'bulge',
    headlight: 'twin_r34',
    taillight: 'quad_r34',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: false,
    caliperHex: '#1e293b',
  },
  // 7. Toyota AE86 Sprinter Trueno (1986) — iconic 3-door wedge liftback + pop-ups + panda two-tone!
  ae86: {
    preset: 'ae86',
    beltHeight: 0.44,
    noseHeight: 0.33,
    deckHeight: 0.49,
    frontChinY: 0.09,
    rearBottomY: 0.12,
    cowlFrac: 0.28,
    roofFrontFrac: 0.04,
    roofRearFrac: -0.56,
    deckEndFrac: -0.96,
    tumblehome: 0.84,
    noseTaper: 0.94,
    tailTaper: 0.95,
    frontFlare: 0.022,
    rearFlare: 0.024,
    hoodCrown: 0.014,
    roofCrown: 0.022,
    curviness: 0.12,
    hoodDetail: 'none',
    twoToneHex: '#14171c',
    twoToneHeightFrac: 0.34,
    headlight: 'popup',
    taillight: 'panda_ae86',
    exhaust: 'single',
    hasIntercooler: false,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: true,
    caliperHex: '#6b7280',
  },
  // 8. Toyota Chaser JZX90 Tourer V (1994) — rounded sleek 90s executive sedan
  jzx90: {
    preset: 'jzx90',
    beltHeight: 0.5,
    noseHeight: 0.39,
    deckHeight: 0.51,
    frontChinY: 0.09,
    rearBottomY: 0.115,
    cowlFrac: 0.31,
    roofFrontFrac: 0.08,
    roofRearFrac: -0.54,
    deckEndFrac: -0.94,
    tumblehome: 0.83,
    noseTaper: 0.9,
    tailTaper: 0.91,
    frontFlare: 0.028,
    rearFlare: 0.036,
    hoodCrown: 0.024,
    roofCrown: 0.038,
    curviness: 0.65,
    hoodDetail: 'none',
    headlight: 'smooth_jzx90',
    taillight: 'bar_jzx90',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: true,
    hasChromeGrilleBar: true,
    amberCorners: true,
    caliperHex: '#52525b',
  },
  // 9. Toyota Chaser JZX100 Tourer V (1998) — crisp executive Kouki sedan, tall greenhouse
  jzx100: {
    preset: 'jzx100',
    beltHeight: 0.51,
    noseHeight: 0.42,
    deckHeight: 0.53,
    frontChinY: 0.085,
    rearBottomY: 0.11,
    cowlFrac: 0.32,
    roofFrontFrac: 0.09,
    roofRearFrac: -0.56,
    deckEndFrac: -0.95,
    tumblehome: 0.84,
    noseTaper: 0.92,
    tailTaper: 0.93,
    frontFlare: 0.032,
    rearFlare: 0.04,
    hoodCrown: 0.025,
    roofCrown: 0.035,
    curviness: 0.42,
    hoodDetail: 'none',
    headlight: 'wide_jzx100',
    taillight: 'bar_jzx100',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: true,
    hasChromeGrilleBar: true,
    amberCorners: true,
    caliperHex: '#52525b',
  },
  // 10. Toyota Supra A80 MK4 (1994/1997) — ultra-wide rear haunches, long curved hood, iconic oval tails
  a80: {
    preset: 'a80',
    beltHeight: 0.45,
    noseHeight: 0.32,
    deckHeight: 0.49,
    frontChinY: 0.065,
    rearBottomY: 0.1,
    cowlFrac: 0.24,
    roofFrontFrac: -0.04,
    roofRearFrac: -0.49,
    deckEndFrac: -0.92,
    tumblehome: 0.72,
    noseTaper: 0.84,
    tailTaper: 0.91,
    frontFlare: 0.048,
    rearFlare: 0.082,
    hoodCrown: 0.038,
    roofCrown: 0.052,
    curviness: 0.92,
    hoodDetail: 'bulge',
    headlight: 'quad_supra',
    taillight: 'oval_supra',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: false,
    caliperHex: '#18181b',
  },
  // 11. Mazda RX-7 FC3S (1990) — sharp wedge coupe, pop-ups, signature hood scoop
  fc: {
    preset: 'fc',
    beltHeight: 0.43,
    noseHeight: 0.31,
    deckHeight: 0.46,
    frontChinY: 0.08,
    rearBottomY: 0.11,
    cowlFrac: 0.26,
    roofFrontFrac: -0.02,
    roofRearFrac: -0.5,
    deckEndFrac: -0.94,
    tumblehome: 0.8,
    noseTaper: 0.9,
    tailTaper: 0.94,
    frontFlare: 0.036,
    rearFlare: 0.044,
    hoodCrown: 0.018,
    roofCrown: 0.028,
    curviness: 0.26,
    hoodDetail: 'fc_scoop',
    headlight: 'popup',
    taillight: 'grid_fc',
    exhaust: 'dual_split',
    hasIntercooler: false,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: true,
    hasChromeGrilleBar: false,
    amberCorners: true,
    caliperHex: '#4b5563',
  },
  // 12. Mazda RX-7 FD3S (1999) — ultra-low organic sculpture, double-bubble roof, blackout tail bar
  fd: {
    preset: 'fd',
    beltHeight: 0.41,
    noseHeight: 0.29,
    deckHeight: 0.44,
    frontChinY: 0.06,
    rearBottomY: 0.095,
    cowlFrac: 0.24,
    roofFrontFrac: -0.06,
    roofRearFrac: -0.52,
    deckEndFrac: -0.9,
    tumblehome: 0.71,
    noseTaper: 0.83,
    tailTaper: 0.89,
    frontFlare: 0.056,
    rearFlare: 0.072,
    hoodCrown: 0.036,
    roofCrown: 0.055,
    curviness: 1.0,
    hoodDetail: 'naca_vent',
    headlight: 'popup',
    taillight: 'blackout_fd',
    exhaust: 'single',
    hasIntercooler: true,
    hasFogLights: true,
    hasOpenTop: false,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: false,
    caliperHex: '#991b1b',
  },
  // 13. Mazda MX-5 NA (1990/1995) — tiny friendly open-top roadster + pop-ups + rounded oval nose
  na: {
    preset: 'na',
    beltHeight: 0.41,
    noseHeight: 0.3,
    deckHeight: 0.43,
    frontChinY: 0.08,
    rearBottomY: 0.11,
    cowlFrac: 0.22,
    roofFrontFrac: -0.02,
    roofRearFrac: -0.42,
    deckEndFrac: -0.92,
    tumblehome: 0.76,
    noseTaper: 0.85,
    tailTaper: 0.86,
    frontFlare: 0.034,
    rearFlare: 0.04,
    hoodCrown: 0.032,
    roofCrown: 0.03,
    curviness: 0.9,
    hoodDetail: 'none',
    headlight: 'popup',
    taillight: 'pill_na',
    exhaust: 'single',
    hasIntercooler: false,
    hasFogLights: false,
    hasOpenTop: true,
    hasRollHoops: false,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: true,
    caliperHex: '#52525b',
  },
  // 14. Honda S2000 AP1 (1999) — crisp long-hood roadster, dual roll hoops, dual split exhaust!
  s2000: {
    preset: 's2000',
    beltHeight: 0.44,
    noseHeight: 0.31,
    deckHeight: 0.47,
    frontChinY: 0.068,
    rearBottomY: 0.1,
    cowlFrac: 0.18,
    roofFrontFrac: -0.06,
    roofRearFrac: -0.46,
    deckEndFrac: -0.94,
    tumblehome: 0.74,
    noseTaper: 0.84,
    tailTaper: 0.92,
    frontFlare: 0.042,
    rearFlare: 0.056,
    hoodCrown: 0.032,
    roofCrown: 0.032,
    curviness: 0.62,
    hoodDetail: 'none',
    headlight: 'round_s2000',
    taillight: 'twin_s2000',
    exhaust: 'dual_split',
    hasIntercooler: false,
    hasFogLights: false,
    hasOpenTop: true,
    hasRollHoops: true,
    hasSunroofTrim: false,
    hasChromeGrilleBar: false,
    amberCorners: false,
    caliperHex: '#4b5563',
  },
};
