import * as THREE from 'three';
import type { VehicleConfig } from '../../shared/vehicles/types.ts';
import type { CarBlueprint } from './blueprints.ts';

export interface InteriorBuildResult {
  group: THREE.Group;
  steeringWheelPivot: THREE.Group;
  handbrakePivot: THREE.Group;
  shifterPivot: THREE.Group;
  brakePedalPivot: THREE.Group;
  throttlePedalPivot: THREE.Group;
  tachNeedlePivot: THREE.Group;
  speedNeedlePivot: THREE.Group;
  driverEyeLocal: THREE.Vector3;
  interiorStyleId: string;
}

export function buildDoorCardMesh(
  side: -1 | 1,
  doorLen: number,
  doorH: number,
  dashColorHex: number,
  accentColorHex: number,
  track: <T extends { dispose: () => void }>(item: T) => T,
): THREE.Group {
  const g = new THREE.Group();
  const baseMat = track(new THREE.MeshStandardMaterial({ color: dashColorHex, roughness: 0.78, metalness: 0.08 }));
  const accentMat = track(new THREE.MeshStandardMaterial({ color: accentColorHex, roughness: 0.85, metalness: 0.04 }));
  const alloyMat = track(new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.25, metalness: 0.85 }));
  const grillMat = track(new THREE.MeshStandardMaterial({ color: 0x0f1216, roughness: 0.92, metalness: 0.1 }));

  // Main door panel backing
  const panel = new THREE.Mesh(track(new THREE.BoxGeometry(0.036, doorH, doorLen)), baseMat);
  g.add(panel);

  // Upholstered cloth/leather insert
  const insert = new THREE.Mesh(track(new THREE.BoxGeometry(0.04, doorH * 0.42, doorLen * 0.68)), accentMat);
  insert.position.set(-side * 0.004, doorH * 0.04, -0.02);
  g.add(insert);

  // Armrest & pull handle + power window switch bezel
  const armrest = new THREE.Mesh(track(new THREE.BoxGeometry(0.068, 0.045, doorLen * 0.5)), baseMat);
  armrest.position.set(-side * 0.032, -doorH * 0.08, 0.02);
  const pullHandle = new THREE.Mesh(track(new THREE.BoxGeometry(0.022, 0.026, 0.095)), alloyMat);
  pullHandle.position.set(-side * 0.024, doorH * 0.16, -doorLen * 0.22);
  const switchPod = new THREE.Mesh(track(new THREE.BoxGeometry(0.038, 0.02, 0.11)), grillMat);
  switchPod.position.set(-side * 0.04, -doorH * 0.055, -doorLen * 0.14);
  g.add(armrest, pullHandle, switchPod);

  // Lower door speaker grille
  const speaker = new THREE.Mesh(track(new THREE.CylinderGeometry(0.068, 0.068, 0.014, 14)), grillMat);
  speaker.rotation.z = Math.PI / 2;
  speaker.position.set(-side * 0.02, -doorH * 0.24, -doorLen * 0.28);
  g.add(speaker);

  return g;
}

/**
 * Builds an individually tailored RHD cockpit interior for every car model:
 * - Distinct dashboard contour, binnacle, center stack & trim (wood/carbon/brushed/red start button)
 * - Model-specific glowing instrument cluster (S2000 digital LED bar, Supra center tach, Optitron, etc.)
 * - 3-spoke or 4-spoke steering wheel animated with physical steering angle
 * - Animated handbrake lever, gear shifter, brake & throttle pedals
 * - Bolstered sport seats with rails, headrests, shoulder slots & seatbelts
 * - Rear bench (coupes/sedans/hatches), roll hoops (S2000), visors & rearview mirror
 */
export function buildInterior(
  spec: VehicleConfig,
  bp: CarBlueprint,
  cowlZ: number,
  beltY: number,
  roofY: number,
  gaugeClusterMap: THREE.Texture,
  carbonWeaveMap: THREE.Texture,
  track: <T extends { dispose: () => void }>(item: T) => T,
): InteriorBuildResult {
  const g = new THREE.Group();
  const dims = spec.dimensions;
  const innerW = dims.widthM - 0.34;
  const floorY = beltY - 0.36;
  const dashZ = cowlZ + 0.28;
  // Authentic JDM Right-Hand Drive (RHD)
  const driverX = innerW * 0.25;
  const passX = -driverX;
  const preset = spec.visualPreset;

  const isExecutive =
    preset === 'jzx90' || preset === 'jzx100' || preset === 'mark2_jzx90' || preset === 'mark2_jzx100';
  const isRetro80s = preset === 'ae86' || preset === 'fc' || preset === 's13' || preset === 'civic_eg6';
  const isSupra = preset === 'a80';
  const isS2000 = preset === 's2000';
  const isSkyline =
    preset === 'r32' ||
    preset === 'r33' ||
    preset === 'r34' ||
    preset === 'r32_gtr' ||
    preset === 'r33_gtr' ||
    preset === 'r34_gtr';
  const isFD = preset === 'fd';
  const isNA = preset === 'na' || preset === 'nb';
  const isNSX = preset === 'nsx_na1';
  const isDC2 = preset === 'integra_dc2';

  const interiorStyleId = isSupra
    ? 'SUPRA_WRAP_COCKPIT'
    : isS2000
      ? 'S2000_DIGITAL_ROADSTER'
      : isNSX
        ? 'NSX_NA1_WRAP_COCKPIT'
        : isDC2
          ? 'INTEGRA_DC2_TYPE_R'
          : isExecutive
            ? `${preset.toUpperCase()}_OPTITRON`
            : isSkyline
              ? `${preset.toUpperCase()}_POD`
              : isFD
                ? 'RX7_FD_SCULPTED'
                : isNA
                  ? `MX5_${preset.toUpperCase()}_ROADSTER`
                  : isRetro80s
                    ? `${preset.toUpperCase()}_WEDGE`
                    : `SILVIA_${preset.toUpperCase()}_SPORT`;

  const dashHex = isRetro80s ? 0x1b1d22 : isExecutive ? 0x1e2228 : 0x16191f;
  const seatHex =
    isS2000 || isFD || isDC2 || isNSX
      ? 0x991b1b
      : preset === 'r34' || preset === 'r34_gtr'
        ? 0x1e3a5f
        : preset === 'ae86'
          ? 0x3b2f2a
          : preset === 's15'
            ? 0x334155
            : 0x262b35;

  const dashMat = track(new THREE.MeshStandardMaterial({ color: dashHex, roughness: 0.78, metalness: 0.08 }));
  const leatherMat = track(new THREE.MeshStandardMaterial({ color: 0x1f242c, roughness: 0.72, metalness: 0.06 }));
  const seatAccentMat = track(new THREE.MeshStandardMaterial({ color: seatHex, roughness: 0.86, metalness: 0.02 }));
  const carpetMat = track(new THREE.MeshStandardMaterial({ color: 0x121418, roughness: 0.96, metalness: 0.02 }));
  const trimStripMat = track(
    new THREE.MeshStandardMaterial(
      isExecutive
        ? { color: 0x451a03, roughness: 0.25, metalness: 0.15 } // authentic Chaser glossy dark woodgrain!
        : isNA
          ? { color: 0xd1d5db, roughness: 0.18, metalness: 0.9 } // classic chrome tombstone bezel!
          : { color: 0x242934, map: carbonWeaveMap, roughness: 0.34, metalness: 0.35 },
    ),
  );
  const alloyMat = track(new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.26, metalness: 0.86 }));
  const redMat = track(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.4, metalness: 0.2 }));
  const beltMat = track(new THREE.MeshStandardMaterial({ color: isS2000 || isFD ? 0x7f1d1d : 0x181b20, roughness: 0.9 }));
  const screenMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x0b1628,
      emissive: new THREE.Color(preset === 'r34' ? 0x1d4ed8 : 0x0f766e),
      emissiveIntensity: 0.65,
      roughness: 0.15,
    }),
  );
  const gaugeMat = track(
    new THREE.MeshStandardMaterial({
      map: gaugeClusterMap,
      emissiveMap: gaugeClusterMap,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.9,
      roughness: 0.18,
    }),
  );

  // 1. Carpeted Cabin Floor Tub + Door Sill Scuff Plates
  const floor = new THREE.Mesh(track(new THREE.BoxGeometry(innerW, 0.05, 1.82)), carpetMat);
  floor.position.set(0, floorY, cowlZ + 0.96);
  g.add(floor);

  const scuffGeo = track(new THREE.BoxGeometry(0.06, 0.015, 1.05));
  for (const side of [-1, 1]) {
    const scuff = new THREE.Mesh(scuffGeo, alloyMat);
    scuff.position.set(side * (innerW * 0.48), floorY + 0.032, dashZ + 0.65);
    g.add(scuff);
  }

  // 2. Sculpted Model-Specific Dashboard + Trim Strip + Air Vents
  const dash = new THREE.Mesh(
    track(new THREE.BoxGeometry(innerW, isNA ? 0.22 : 0.25, isSupra ? 0.48 : 0.44)),
    dashMat,
  );
  dash.position.set(0, beltY - (isNA ? 0.095 : 0.08), dashZ);
  g.add(dash);

  // Trim accent bar across passenger dash
  const trimBar = new THREE.Mesh(track(new THREE.BoxGeometry(innerW * 0.56, 0.038, 0.02)), trimStripMat);
  trimBar.position.set(-innerW * 0.18, beltY - 0.04, dashZ + 0.22);
  g.add(trimBar);

  // Air vents (round on NA/FD/S2000, rectangular on 80s/90s sedans/coupes)
  for (const vx of [-innerW * 0.4, -0.1, 0.1, innerW * 0.4]) {
    const vent =
      isNA || isFD
        ? new THREE.Mesh(track(new THREE.CylinderGeometry(0.026, 0.026, 0.02, 12)), alloyMat)
        : new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.036, 0.02)), alloyMat);
    if (isNA || isFD) vent.rotation.x = Math.PI / 2;
    vent.position.set(vx, beltY + 0.005, dashZ + 0.225);
    g.add(vent);
  }

  // Driver Gauge Binnacle & Per-Model Instrument Cluster
  const binnacleW = isS2000 ? 0.36 : 0.42;
  const binnacle = new THREE.Mesh(track(new THREE.BoxGeometry(binnacleW, 0.145, 0.24)), dashMat);
  binnacle.position.set(driverX, beltY + 0.068, dashZ + 0.06);
  g.add(binnacle);

  const gaugePlane = new THREE.Mesh(track(new THREE.PlaneGeometry(binnacleW - 0.09, 0.105)), gaugeMat);
  gaugePlane.position.set(driverX, beltY + 0.06, dashZ + 0.185);
  gaugePlane.rotation.x = -0.16;
  g.add(gaugePlane);

  // Live animated 3D red tachometer & speedometer gauge needles!
  const makeNeedle = (nx: number) => {
    const piv = new THREE.Group();
    piv.position.set(driverX + nx, beltY + 0.052, dashZ + 0.193);
    piv.rotation.x = -0.16;
    const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.004, 0.036, 0.004)), redMat);
    arm.position.y = 0.015;
    const cap = new THREE.Mesh(track(new THREE.CylinderGeometry(0.006, 0.006, 0.006, 8)), alloyMat);
    cap.rotation.x = Math.PI / 2;
    piv.add(arm, cap);
    g.add(piv);
    return piv;
  };
  const tachNeedlePivot = makeNeedle(-0.075);
  const speedNeedlePivot = makeNeedle(0.075);

  // Signature Center Stack Features
  if (isSupra) {
    // Iconic Supra MK4 angled driver-centric cockpit wall!
    const wrap = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.28, 0.32)), dashMat);
    wrap.position.set(0.09, beltY - 0.05, dashZ + 0.26);
    wrap.rotation.y = -0.45;
    g.add(wrap);
  } else if (isSkyline) {
    // Skyline center auxiliary gauge pod / R34 GT-R MFD screen!
    if (preset === 'r34' || preset === 'r34_gtr') {
      const mfd = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.11, 0.04)), screenMat);
      mfd.position.set(0, beltY + 0.06, dashZ + 0.18);
      g.add(mfd);
    } else {
      const podGeo = track(new THREE.CylinderGeometry(0.022, 0.022, 0.02, 10));
      podGeo.rotateX(Math.PI / 2);
      for (const gx of [-0.055, 0, 0.055]) {
        const gp = new THREE.Mesh(podGeo, screenMat);
        gp.position.set(gx, beltY - 0.08, dashZ + 0.228);
        g.add(gp);
      }
    }
  } else if (isS2000) {
    // Iconic red ENGINE START button to left of steering wheel!
    const startBtn = new THREE.Mesh(track(new THREE.CylinderGeometry(0.016, 0.016, 0.018, 12)), redMat);
    startBtn.rotation.x = Math.PI / 2;
    startBtn.position.set(driverX - 0.18, beltY + 0.01, dashZ + 0.228);
    g.add(startBtn);
  }

  // Radio / HVAC console faceplate
  const stack = new THREE.Mesh(track(new THREE.BoxGeometry(0.21, 0.17, 0.03)), trimStripMat);
  stack.position.set(0, beltY - 0.12, dashZ + 0.22);
  g.add(stack);

  // 3. Center Console Tunnel + Armrest + Storage Cubby
  const consoleBox = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.21, 1.28)), dashMat);
  consoleBox.position.set(0, floorY + 0.14, dashZ + 0.72);
  const armrestPad = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.045, 0.34)), leatherMat);
  armrestPad.position.set(0, floorY + 0.26, dashZ + 1.04);
  g.add(consoleBox, armrestPad);

  // Animated Gear Shifter (with leather boot + knob)
  const shifterPivot = new THREE.Group();
  shifterPivot.position.set(0, floorY + 0.24, dashZ + 0.48);
  const boot = new THREE.Mesh(track(new THREE.ConeGeometry(0.055, 0.08, 8)), leatherMat);
  boot.position.y = 0.035;
  const shifterRod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.01, 0.014, 0.15, 8)), alloyMat);
  shifterRod.position.y = 0.1;
  const knob = new THREE.Mesh(track(new THREE.SphereGeometry(0.026, 12, 10)), isS2000 ? alloyMat : seatAccentMat);
  knob.position.y = 0.18;
  shifterPivot.add(boot, shifterRod, knob);
  g.add(shifterPivot);

  // Animated Handbrake Lever + Chrome Release Button
  const handbrakePivot = new THREE.Group();
  handbrakePivot.position.set(0.075, floorY + 0.24, dashZ + 0.78);
  const hbRod = new THREE.Mesh(track(new THREE.CylinderGeometry(0.013, 0.016, 0.25, 8)), leatherMat);
  hbRod.rotation.x = Math.PI * 0.46;
  hbRod.position.set(0, 0.02, -0.11);
  const hbBtn = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 0.024, 8)), alloyMat);
  hbBtn.rotation.x = Math.PI * 0.46;
  hbBtn.position.set(0, 0.04, -0.23);
  handbrakePivot.add(hbRod, hbBtn);
  g.add(handbrakePivot);

  // 4. 3-Pedal Box (Clutch, Brake, Accelerator — brake & throttle animated!)
  const makePedal = (px: number) => {
    const piv = new THREE.Group();
    piv.position.set(driverX + px, floorY + 0.24, dashZ - 0.16);
    const arm = new THREE.Mesh(track(new THREE.BoxGeometry(0.014, 0.12, 0.014)), alloyMat);
    arm.position.set(0, -0.055, 0.02);
    const pad = new THREE.Mesh(track(new THREE.BoxGeometry(0.044, 0.072, 0.014)), isS2000 ? alloyMat : dashMat);
    pad.position.set(0, -0.115, 0.032);
    pad.rotation.x = -0.35;
    piv.add(arm, pad);
    g.add(piv);
    return piv;
  };
  makePedal(-0.11); // Clutch
  const brakePedalPivot = makePedal(-0.02);
  const throttlePedalPivot = makePedal(0.07);

  // 5. Model-Matched Steering Wheel (3-spoke sport vs 4-spoke sedan/early 90s)
  const steeringWheelPivot = new THREE.Group();
  steeringWheelPivot.position.set(driverX, beltY + 0.01, dashZ + 0.32);
  steeringWheelPivot.rotation.x = -0.34;
  const rim = new THREE.Mesh(track(new THREE.TorusGeometry(0.164, 0.019, 10, 24)), leatherMat);
  const centerHub = new THREE.Mesh(track(new THREE.CylinderGeometry(0.056, 0.058, 0.042, 14)), dashMat);
  centerHub.rotation.x = Math.PI / 2;
  const emblem = new THREE.Mesh(track(new THREE.CylinderGeometry(0.018, 0.018, 0.046, 12)), isS2000 || isFD ? redMat : alloyMat);
  emblem.rotation.x = Math.PI / 2;
  steeringWheelPivot.add(rim, centerHub, emblem);

  const spokeAngles = isExecutive || preset === 'r32' || preset === 'r33'
    ? [Math.PI * 0.6, -Math.PI * 0.6, Math.PI * 0.85, -Math.PI * 0.85] // 4-spoke
    : [Math.PI * 0.5, -Math.PI * 0.5, Math.PI]; // classic 3-spoke sport
  for (const a of spokeAngles) {
    const sp = new THREE.Mesh(track(new THREE.BoxGeometry(0.03, 0.145, 0.016)), alloyMat);
    sp.rotation.z = a;
    sp.position.set(Math.sin(a) * -0.072, Math.cos(a) * -0.072, 0);
    steeringWheelPivot.add(sp);
  }
  const col = new THREE.Mesh(track(new THREE.CylinderGeometry(0.038, 0.042, 0.22, 10)), dashMat);
  col.rotation.x = Math.PI / 2;
  col.position.z = -0.1;
  steeringWheelPivot.add(col);
  g.add(steeringWheelPivot);

  // 6. Sculpted Sport / Bucket Seats + Side Bolsters + Rails + Seatbelts
  const makeSeat = (sx: number) => {
    const sg = new THREE.Group();
    // Seat rails
    for (const rx of [-0.15, 0.15]) {
      const rail = new THREE.Mesh(track(new THREE.BoxGeometry(0.025, 0.025, 0.44)), alloyMat);
      rail.position.set(rx, floorY + 0.055, 0.02);
      sg.add(rail);
    }
    const base = new THREE.Mesh(track(new THREE.BoxGeometry(0.45, 0.1, 0.46)), leatherMat);
    base.position.y = floorY + 0.14;
    const cushion = new THREE.Mesh(track(new THREE.BoxGeometry(0.28, 0.085, 0.41)), seatAccentMat);
    cushion.position.set(0, floorY + 0.17, 0.02);
    // Raised thigh bolsters
    for (const bx of [-0.175, 0.175]) {
      const bolster = new THREE.Mesh(track(new THREE.BoxGeometry(0.095, 0.125, 0.44)), leatherMat);
      bolster.position.set(bx, floorY + 0.185, 0.01);
      sg.add(bolster);
    }
    const back = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 0.56, 0.11)), leatherMat);
    back.position.set(0, floorY + 0.45, 0.24);
    back.rotation.x = -0.2;
    const insert = new THREE.Mesh(track(new THREE.BoxGeometry(0.24, 0.44, 0.12)), seatAccentMat);
    insert.position.set(0, floorY + 0.44, 0.236);
    insert.rotation.x = -0.2;
    // Lateral torso bolsters
    for (const bx of [-0.18, 0.18]) {
      const tb = new THREE.Mesh(track(new THREE.BoxGeometry(0.082, 0.48, 0.16)), leatherMat);
      tb.position.set(bx, floorY + 0.44, 0.2);
      tb.rotation.x = -0.2;
      sg.add(tb);
    }
    const headrest = new THREE.Mesh(
      track(new THREE.BoxGeometry(isS2000 ? 0.22 : 0.24, isS2000 ? 0.2 : 0.17, 0.095)),
      leatherMat,
    );
    headrest.position.set(0, floorY + 0.78, 0.295);
    headrest.rotation.x = -0.14;
    // Seatbelt strap & buckle latch
    const beltSide = sx > 0 ? 1 : -1;
    const strap = new THREE.Mesh(track(new THREE.BoxGeometry(0.042, 0.54, 0.012)), beltMat);
    strap.position.set(beltSide * 0.18, floorY + 0.46, 0.18);
    strap.rotation.z = beltSide * 0.34;
    strap.rotation.x = -0.2;
    const buckle = new THREE.Mesh(track(new THREE.BoxGeometry(0.032, 0.055, 0.025)), redMat);
    buckle.position.set(-beltSide * 0.23, floorY + 0.22, 0.06);
    sg.add(base, cushion, back, insert, headrest, strap, buckle);
    sg.position.set(sx, 0, dashZ + 0.66);
    return sg;
  };
  g.add(makeSeat(driverX), makeSeat(passX));

  // Rear bench seat on coupes / sedans / hatches
  if (!bp.hasOpenTop) {
    const rearBench = new THREE.Mesh(track(new THREE.BoxGeometry(innerW - 0.1, 0.22, 0.46)), leatherMat);
    rearBench.position.set(0, floorY + 0.21, dashZ + 1.38);
    const rearInsert = new THREE.Mesh(track(new THREE.BoxGeometry(innerW - 0.22, 0.08, 0.38)), seatAccentMat);
    rearInsert.position.set(0, floorY + 0.29, dashZ + 1.38);
    const rearBack = new THREE.Mesh(track(new THREE.BoxGeometry(innerW - 0.1, 0.42, 0.12)), leatherMat);
    rearBack.position.set(0, floorY + 0.46, dashZ + 1.56);
    rearBack.rotation.x = -0.18;
    g.add(rearBench, rearInsert, rearBack);
  }

  // Dual Roll Hoops for Honda S2000 AP1 or tonneau deck for MX-5 NA
  if (bp.hasRollHoops) {
    const hoopGeo = track(new THREE.TorusGeometry(0.16, 0.026, 10, 18, Math.PI));
    for (const sx of [driverX, passX]) {
      const hoop = new THREE.Mesh(hoopGeo, dashMat);
      hoop.position.set(sx, beltY + 0.06, dashZ + 0.96);
      g.add(hoop);
    }
  } else if (bp.hasOpenTop) {
    const deck = new THREE.Mesh(track(new THREE.BoxGeometry(innerW - 0.08, 0.08, 0.22)), dashMat);
    deck.position.set(0, beltY + 0.03, dashZ + 0.96);
    g.add(deck);
  }

  // Sun visors + Rearview mirror with stalk (closed-roof cars)
  if (!bp.hasOpenTop) {
    const visorGeo = track(new THREE.BoxGeometry(0.32, 0.015, 0.12));
    for (const side of [-1, 1]) {
      const visor = new THREE.Mesh(visorGeo, dashMat);
      visor.position.set(side * 0.26, roofY - 0.085, dashZ + 0.14);
      g.add(visor);
    }
    const rvmStalk = new THREE.Mesh(track(new THREE.CylinderGeometry(0.008, 0.008, 0.085, 6)), dashMat);
    rvmStalk.position.set(0, roofY - 0.125, dashZ + 0.1);
    const rvm = new THREE.Mesh(track(new THREE.BoxGeometry(0.19, 0.052, 0.032)), dashMat);
    rvm.position.set(0, roofY - 0.165, dashZ + 0.1);
    g.add(rvmStalk, rvm);
  }

  const driverEyeLocal = new THREE.Vector3(driverX, Math.min(roofY - 0.14, beltY + 0.28), dashZ + 0.62);
  return {
    group: g,
    steeringWheelPivot,
    handbrakePivot,
    shifterPivot,
    brakePedalPivot,
    throttlePedalPivot,
    tachNeedlePivot,
    speedNeedlePivot,
    driverEyeLocal,
    interiorStyleId,
  };
}
