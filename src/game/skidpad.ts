import * as THREE from 'three';
import { SURFACE_CATALOG, type PhysicsSurfaceId } from '../shared/physics/index.ts';

export interface BuiltSkidpadScene {
  group: THREE.Group;
  setSurface: (surfaceId: PhysicsSurfaceId) => void;
  dispose: () => void;
}

/**
 * Dedicated 300×300m proving ground / test skidpad arena.
 * Features radius rings (20m, 35m, 50m), braking distance corridor markers,
 * slalom cones, and live surface switching (asphalt / wet / gravel / dirt / snow).
 */
export function buildSkidpadScene(asphaltMap: THREE.Texture): BuiltSkidpadScene {
  const group = new THREE.Group();
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  // Clone texture tiling for wide arena pad
  const padTex = track(asphaltMap.clone());
  padTex.wrapS = THREE.RepeatWrapping;
  padTex.wrapT = THREE.RepeatWrapping;
  padTex.repeat.set(32, 32);
  padTex.needsUpdate = true;

  const groundGeo = track(new THREE.PlaneGeometry(310, 310));
  const groundMat = track(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color(SURFACE_CATALOG.asphalt.groundTintHex),
      map: padTex,
      roughness: 0.88,
      metalness: 0.04,
    }),
  );
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Subtle painted skidpad measurement rings (20m, 35m, 50m)
  const ringMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xe5e7eb,
      transparent: true,
      opacity: 0.42,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  const amberRingMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );

  for (const r of [20, 35, 50]) {
    const ringGeo = track(new THREE.RingGeometry(r - 0.16, r + 0.16, 72));
    const mesh = new THREE.Mesh(ringGeo, r === 35 ? amberRingMat : ringMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.02;
    group.add(mesh);
  }

  // Straight braking/accel lane lines at x = ±4.5 m
  const laneGeo = track(new THREE.PlaneGeometry(0.18, 220));
  for (const x of [-4.5, 4.5]) {
    const lane = new THREE.Mesh(laneGeo, ringMat);
    lane.rotation.x = -Math.PI / 2;
    lane.position.set(x, 0.025, 0);
    group.add(lane);
  }

  // Distance tick marks every 20 m along acceleration corridor
  const tickGeo = track(new THREE.PlaneGeometry(9.2, 0.25));
  for (let z = -100; z <= 100; z += 20) {
    const tick = new THREE.Mesh(tickGeo, z === 0 ? amberRingMat : ringMat);
    tick.rotation.x = -Math.PI / 2;
    tick.position.set(0, 0.026, z);
    group.add(tick);
  }

  // Perimeter low safety barrier posts
  const barrierMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x64748b,
      roughness: 0.78,
      metalness: 0.2,
    }),
  );
  const barrierGeoX = track(new THREE.BoxGeometry(304, 1.1, 1.2));
  const barrierGeoZ = track(new THREE.BoxGeometry(1.2, 1.1, 304));
  for (const side of [-152, 152]) {
    const bx = new THREE.Mesh(barrierGeoX, barrierMat);
    bx.position.set(0, 0.55, side);
    group.add(bx);
    const bz = new THREE.Mesh(barrierGeoZ, barrierMat);
    bz.position.set(side, 0.55, 0);
    group.add(bz);
  }

  // Orange traffic cones marking drift circle, slalom & braking gates
  const coneGeo = track(new THREE.ConeGeometry(0.24, 0.72, 8));
  const coneMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf97316,
      roughness: 0.6,
      metalness: 0.05,
    }),
  );
  const coneBaseGeo = track(new THREE.BoxGeometry(0.56, 0.08, 0.56));
  const coneBaseMat = track(new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9 }));

  const conePositions: [number, number][] = [];
  // 12 cones around r=35m circle
  for (let i = 0; i < 12; i++) {
    const ang = (i / 12) * Math.PI * 2;
    conePositions.push([Math.cos(ang) * 35, Math.sin(ang) * 35]);
  }
  // Slalom line on the left side (x = -75, spaced every 18m)
  for (let z = -72; z <= 72; z += 18) {
    conePositions.push([-75, z]);
  }
  // Acceleration/braking corridor edge gates
  for (let z = -80; z <= 80; z += 20) {
    conePositions.push([-5.6, z], [5.6, z]);
  }

  const cones = new THREE.InstancedMesh(coneGeo, coneMat, conePositions.length);
  const bases = new THREE.InstancedMesh(coneBaseGeo, coneBaseMat, conePositions.length);
  const dummy = new THREE.Object3D();
  conePositions.forEach(([x, z], idx) => {
    dummy.position.set(x, 0.4, z);
    dummy.updateMatrix();
    cones.setMatrixAt(idx, dummy.matrix);
    dummy.position.set(x, 0.04, z);
    dummy.updateMatrix();
    bases.setMatrixAt(idx, dummy.matrix);
  });
  cones.instanceMatrix.needsUpdate = true;
  bases.instanceMatrix.needsUpdate = true;
  cones.castShadow = true;
  group.add(cones);
  group.add(bases);

  const setSurface = (surfaceId: PhysicsSurfaceId) => {
    const surf = SURFACE_CATALOG[surfaceId];
    groundMat.color.set(surf.groundTintHex);
    if (surfaceId === 'wet_asphalt') {
      groundMat.roughness = 0.22;
      groundMat.metalness = 0.35;
    } else if (surfaceId === 'snow') {
      groundMat.roughness = 0.96;
      groundMat.metalness = 0.02;
    } else if (surfaceId === 'dirt' || surfaceId === 'gravel') {
      groundMat.roughness = 0.95;
      groundMat.metalness = 0.02;
    } else {
      groundMat.roughness = 0.88;
      groundMat.metalness = 0.04;
    }
    groundMat.needsUpdate = true;
  };

  return {
    group,
    setSurface,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
