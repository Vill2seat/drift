import * as THREE from 'three';
import type { ProceduralTexturePack } from './textures.ts';

export interface GarageStage {
  group: THREE.Group;
  setSoftboxesVisible: (visible: boolean) => void;
  setPosition: (x: number, y: number, z: number) => void;
  dispose: () => void;
}

/**
 * Sleek dark architectural automotive showroom studio turntable stage.
 * Displayed exclusively during garage inspection so hero cars read sharply
 * with glossy clearcoat reflections, subtle rim lighting, and clean depth.
 */
export function buildGarageStage(textures: ProceduralTexturePack, isSoftwareGl: boolean): GarageStage {
  const disposables: { dispose: () => void }[] = [];
  const track = <T extends { dispose: () => void }>(item: T): T => {
    disposables.push(item);
    return item;
  };

  const group = new THREE.Group();

  // Polished concrete tiled showroom floor
  const floorGeo = track(new THREE.CircleGeometry(36, 48));
  floorGeo.rotateX(-Math.PI / 2);
  const floorMat = track(
    new THREE.MeshStandardMaterial({
      map: textures.showroomFloorMap,
      color: 0xffffff,
      roughness: 0.34,
      metalness: 0.25,
    }),
  );
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.receiveShadow = true;
  floor.position.y = -0.04;
  group.add(floor);

  // Elevated circular turntable platform flush under tires (y = 0)
  const platGeo = track(new THREE.CylinderGeometry(4.2, 4.35, 0.08, 48));
  const platMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x161a22,
      roughness: 0.28,
      metalness: 0.35,
    }),
  );
  const platform = new THREE.Mesh(platGeo, platMat);
  platform.position.y = -0.04;
  platform.receiveShadow = true;
  group.add(platform);

  // Glowing amber architectural edge ring around turntable
  const ringGeo = track(new THREE.TorusGeometry(4.24, 0.022, 8, 64));
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: new THREE.Color(0xf59e0b),
      emissiveIntensity: 1.5,
      roughness: 0.2,
    }),
  );
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.position.y = 0.005;
  group.add(ring);

  // Subtle curved studio cyclorama wall surrounding showroom
  const wallGeo = track(new THREE.CylinderGeometry(20, 20, 12, 40, 1, true));
  const wallMat = track(
    new THREE.MeshStandardMaterial({
      color: 0x12161e,
      roughness: 0.88,
      metalness: 0.08,
      side: THREE.BackSide,
    }),
  );
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.y = 5.9;
  group.add(wall);

  // Architectural vertical accent ribs along studio perimeter
  const pillarGeo = track(new THREE.BoxGeometry(0.28, 11.5, 0.28));
  const pillarMat = track(new THREE.MeshStandardMaterial({ color: 0x1f2633, roughness: 0.65, metalness: 0.3 }));
  const stripGeo = track(new THREE.BoxGeometry(0.06, 6.4, 0.04));
  const stripMat = track(
    new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      emissive: new THREE.Color(0x94a3b8),
      emissiveIntensity: 0.65,
      roughness: 0.15,
    }),
  );

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const px = Math.cos(a) * 19.3;
    const pz = Math.sin(a) * 19.3;
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(px, 5.7, pz);
    pillar.rotation.y = -a;
    group.add(pillar);

    if (i % 2 === 0) {
      const strip = new THREE.Mesh(stripGeo, stripMat);
      strip.position.set(Math.cos(a) * 18.9, 4.2, Math.sin(a) * 18.9);
      strip.rotation.y = -a + Math.PI / 2;
      group.add(strip);
    }
  }

  // Overhead luminous studio softbox light panels (visible glossy reflection strips on clearcoat!)
  const softboxGroup = new THREE.Group();
  const boxPanelMat = track(
    new THREE.MeshBasicMaterial({
      color: 0xf8fafc,
    }),
  );
  const frameMat = track(new THREE.MeshStandardMaterial({ color: 0x0f1218, roughness: 0.7 }));

  for (const bz of [-2.4, 2.4]) {
    const frame = new THREE.Mesh(track(new THREE.BoxGeometry(5.6, 0.1, 1.35)), frameMat);
    frame.position.set(0, 4.85, bz);
    const panel = new THREE.Mesh(track(new THREE.PlaneGeometry(5.2, 1.15)), boxPanelMat);
    panel.rotation.x = Math.PI / 2;
    panel.position.set(0, 4.79, bz);
    softboxGroup.add(frame, panel);
  }

  // Soft studio fill PointLight (skipped on software GL to keep frame times crisp)
  const studioLights: THREE.Light[] = [];
  if (!isSoftwareGl) {
    const overhead = new THREE.PointLight(0xffffff, 18, 22, 1.6);
    overhead.position.set(0, 4.5, 0);
    const warmRim = new THREE.PointLight(0xfbbf24, 9, 18, 1.8);
    warmRim.position.set(5.5, 2.2, 4.8);
    const coolRim = new THREE.PointLight(0x93c5fd, 8, 18, 1.8);
    coolRim.position.set(-5.8, 2.4, -4.5);
    softboxGroup.add(overhead, warmRim, coolRim);
    studioLights.push(overhead, warmRim, coolRim);
  }
  group.add(softboxGroup);

  return {
    group,
    setSoftboxesVisible: (visible: boolean) => {
      for (const l of studioLights) {
        l.visible = visible;
      }
    },
    setPosition: (x: number, y: number, z: number) => {
      group.position.set(x, y, z);
    },
    dispose: () => {
      disposables.forEach((d) => d.dispose());
    },
  };
}
