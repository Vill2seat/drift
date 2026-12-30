import * as THREE from 'three';
import { auditVehicleRig, deriveVehicleCollider } from '../src/game/carBuilder/assetPipeline.ts';
import type { ProceduralTexturePack } from '../src/game/textures.ts';
import { buildVehicleRig } from '../src/game/vehicles.ts';
import { FULL_VEHICLE_CATALOG, getVehicleAssetMetadata } from '../src/shared/vehicles/index.ts';

function makeDummyTextures(): ProceduralTexturePack {
  const tex = () => new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
  return {
    asphaltMap: tex(),
    asphaltRoughness: tex(),
    asphaltBump: tex(),
    shoulderMap: tex(),
    rockMap: tex(),
    grassMap: tex(),
    snowMap: tex(),
    woodMap: tex(),
    guardrailMap: tex(),
    tireTreadMap: tex(),
    tireSidewallMap: tex(),
    brakeRotorMap: tex(),
    grilleMeshMap: tex(),
    intercoolerFinMap: tex(),
    carbonWeaveMap: tex(),
    serpentineBeltMap: tex(),
    brushedAlloyMap: tex(),
    plateJdmMap: tex(),
    contactShadowMap: tex(),
    smokePuffMap: tex(),
    skidMap: tex(),
    getGaugeClusterMap: () => tex() as unknown as THREE.CanvasTexture,
    dispose: () => {},
  } as unknown as ProceduralTexturePack;
}

const dummyTex = makeDummyTextures();
let failures = 0;

console.log(`=== Vehicle Asset Audit (${FULL_VEHICLE_CATALOG.length} trims) ===`);
console.log(
  'ID'.padEnd(28),
  'DRV'.padEnd(4),
  'BAY'.padEnd(6),
  'ENGINE'.padEnd(18),
  'TRIS'.padStart(6),
  'MATS'.padStart(5),
  'ERR L/W/H%'.padStart(15),
  'WBmm'.padStart(6),
  'ANIM',
  'STATUS',
);

for (const spec of FULL_VEHICLE_CATALOG) {
  const rig = buildVehicleRig(spec, spec.defaultColor || '#e5e7eb', dummyTex, true);
  const meta = getVehicleAssetMetadata(spec);
  const collider = deriveVehicleCollider(spec);
  const result = auditVehicleRig(rig, spec);

  // Verify lights/wipers/closure API executes cleanly without NaN
  rig.setHoodOpen(true);
  rig.setDoorsOpen(true);
  rig.setTrunkOpen(true);
  rig.setLightsState({ headlights: true, turnSignal: 'hazard', reverse: true, braking: true });
  rig.setWipersOn(true);
  rig.updateClosuresAnim(0.5);
  rig.updateEngineAnim(0.05, spec.engine.redlineRpm * 0.6, 0.8);
  rig.updateLightsAndWipers(0.05, 1.0, spec.engine.redlineRpm * 0.6, 120);
  rig.updateSuspensionVisuals(0.03, -0.02, 0.25, 12, 0.7, 0.2, false);

  const info = rig.technicalInfo;
  const animFlags = [
    info.hasPopupHeadlights ? 'P' : '-',
    info.hasAnimatedWipers ? 'W' : '-',
    info.hasAnimatedGaugeNeedles ? 'G' : '-',
    info.hasAnimatedPulleys ? 'E' : '-',
  ].join('');

  const extraIssues: string[] = [];
  if (!Number.isFinite(collider.centerY) || collider.wheelPositions.length !== 4) {
    extraIssues.push('invalid collider');
  }
  if (!meta.licenseStatus || !meta.glbDropInPath.endsWith('.glb')) {
    extraIssues.push('invalid manifest');
  }
  if (spec.id === 'honda_nsx_na1' && info.engineBayLocation !== 'mid') {
    extraIssues.push('NSX NA1 must be mid-engine');
  }

  const ok = result.passed && extraIssues.length === 0;
  if (!ok) failures += 1;

  console.log(
    spec.id.padEnd(28),
    spec.drivetrain.padEnd(4),
    info.engineBayLocation.padEnd(6),
    info.engineVariantId.padEnd(18),
    String(result.triangleCount).padStart(6),
    String(result.materialCount).padStart(5),
    `${result.dimErrorPct.length}/${result.dimErrorPct.width}/${result.dimErrorPct.height}`.padStart(15),
    result.wheelbaseErrorMm.toFixed(1).padStart(6),
    animFlags.padEnd(5),
    ok ? 'PASS' : `FAIL: ${[...result.issues, ...extraIssues].join('; ')}`,
  );
  rig.dispose();
}

console.log(`\nSummary: ${FULL_VEHICLE_CATALOG.length - failures}/${FULL_VEHICLE_CATALOG.length} passed`);
if (failures > 0) {
  process.exit(1);
}
