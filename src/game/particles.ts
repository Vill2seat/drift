import * as THREE from 'three';

interface SmokeParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vx: number;
  vy: number;
  vz: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  active: boolean;
}

const MAX_SMOKE = 110;
const MAX_SKID_QUADS = 420;

/**
 * Pooled per-wheel tire smoke/spray/dust puffs + persistent fading rubber skidmark ribbons.
 * Driven by real per-wheel Pacejka slip energy & surface material (no fake throttle trigger).
 */
export class DriftEffectsSystem {
  public group = new THREE.Group();
  private smokePool: SmokeParticle[] = [];
  private smokeCursor = 0;
  private smokeGeo: THREE.PlaneGeometry;
  private spawnAccumL = 0;
  private spawnAccumR = 0;

  // Skidmark ribbon ring buffers (2 rear tires independently tracked!)
  private skidGeo: THREE.BufferGeometry;
  private skidPositions: Float32Array;
  private skidCursor = 0;
  private skidMat: THREE.MeshBasicMaterial;
  private lastRearL = new THREE.Vector3();
  private lastRearR = new THREE.Vector3();
  private hasLastL = false;
  private hasLastR = false;

  private _tmpPos = new THREE.Vector3();

  constructor(smokeTexture: THREE.Texture) {
    this.smokeGeo = new THREE.PlaneGeometry(1, 1);

    for (let i = 0; i < MAX_SMOKE; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: smokeTexture,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        color: 0xf1f2f4,
      });
      const mesh = new THREE.Mesh(this.smokeGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 4;
      this.group.add(mesh);
      this.smokePool.push({
        mesh,
        mat,
        vx: 0,
        vy: 0,
        vz: 0,
        age: 0,
        life: 1,
        startScale: 0.7,
        endScale: 3.4,
        active: false,
      });
    }

    // Skidmarks: 6 vertices (2 triangles) per quad * MAX_SKID_QUADS
    this.skidPositions = new Float32Array(MAX_SKID_QUADS * 6 * 3);
    this.skidGeo = new THREE.BufferGeometry();
    this.skidGeo.setAttribute('position', new THREE.BufferAttribute(this.skidPositions, 3));

    this.skidMat = new THREE.MeshBasicMaterial({
      color: 0x101114,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const skidMesh = new THREE.Mesh(this.skidGeo, this.skidMat);
    skidMesh.frustumCulled = false;
    skidMesh.renderOrder = 2;
    this.group.add(skidMesh);
  }

  public clear(): void {
    for (const p of this.smokePool) {
      p.active = false;
      p.mesh.visible = false;
    }
    this.skidPositions.fill(0);
    this.skidGeo.attributes.position.needsUpdate = true;
    this.skidCursor = 0;
    this.hasLastL = false;
    this.hasLastR = false;
    this.spawnAccumL = 0;
    this.spawnAccumR = 0;
  }

  private emitSmoke(x: number, y: number, z: number, intensity: number, colorHex: number): void {
    const p = this.smokePool[this.smokeCursor];
    this.smokeCursor = (this.smokeCursor + 1) % MAX_SMOKE;

    p.active = true;
    p.age = 0;
    p.life = 0.65 + Math.random() * 0.55;
    p.startScale = 0.48 + intensity * 0.42;
    p.endScale = 2.4 + intensity * 2.1;
    p.vx = (Math.random() - 0.5) * 1.5;
    p.vy = 0.75 + Math.random() * 0.85;
    p.vz = (Math.random() - 0.5) * 1.5;
    p.mesh.position.set(x, y + 0.14, z);
    p.mesh.scale.setScalar(p.startScale);
    p.mat.color.setHex(colorHex);
    p.mat.opacity = 0.5 * Math.min(1, intensity);
    p.mesh.visible = true;
  }

  private writeSkidQuad(a: THREE.Vector3, b: THREE.Vector3, halfWidth: number): void {
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.08 || len > 5.0) return;

    const px = (-dz / len) * halfWidth;
    const pz = (dx / len) * halfWidth;

    const base = this.skidCursor * 6 * 3;
    const arr = this.skidPositions;

    const ax1 = a.x - px, ay1 = a.y + 0.045, az1 = a.z - pz;
    const ax2 = a.x + px, ay2 = a.y + 0.045, az2 = a.z + pz;
    const bx1 = b.x - px, by1 = b.y + 0.045, bz1 = b.z - pz;
    const bx2 = b.x + px, by2 = b.y + 0.045, bz2 = b.z + pz;

    arr[base + 0] = ax1; arr[base + 1] = ay1; arr[base + 2] = az1;
    arr[base + 3] = ax2; arr[base + 4] = ay2; arr[base + 5] = az2;
    arr[base + 6] = bx1; arr[base + 7] = by1; arr[base + 8] = bz1;

    arr[base + 9] = ax2; arr[base + 10] = ay2; arr[base + 11] = az2;
    arr[base + 12] = bx2; arr[base + 13] = by2; arr[base + 14] = bz2;
    arr[base + 15] = bx1; arr[base + 16] = by1; arr[base + 17] = bz1;

    this.skidCursor = (this.skidCursor + 1) % MAX_SKID_QUADS;
    this.skidGeo.attributes.position.needsUpdate = true;
  }

  public update(
    dt: number,
    camera: THREE.Camera,
    rearWheelWorldL: THREE.Vector3,
    rearWheelWorldR: THREE.Vector3,
    slipL: number,
    slipR: number,
    particleColorHex: number,
    leavesRubberMarks: boolean,
    emitting: boolean,
  ): void {
    // Left rear tire emission driven by REAL tire slip intensity (supports open-diff single-wheel peel!)
    if (emitting && slipL > 0.1) {
      this.spawnAccumL += dt * (14 + slipL * 26);
      while (this.spawnAccumL >= 1) {
        this.spawnAccumL -= 1;
        this.emitSmoke(rearWheelWorldL.x, rearWheelWorldL.y, rearWheelWorldL.z, slipL, particleColorHex);
      }
      if (this.hasLastL && leavesRubberMarks) {
        this.writeSkidQuad(this.lastRearL, rearWheelWorldL, 0.14);
      }
      this.lastRearL.copy(rearWheelWorldL);
      this.hasLastL = true;
    } else {
      this.hasLastL = false;
      this.spawnAccumL = 0;
    }

    // Right rear tire emission independently
    if (emitting && slipR > 0.1) {
      this.spawnAccumR += dt * (14 + slipR * 26);
      while (this.spawnAccumR >= 1) {
        this.spawnAccumR -= 1;
        this.emitSmoke(rearWheelWorldR.x, rearWheelWorldR.y, rearWheelWorldR.z, slipR, particleColorHex);
      }
      if (this.hasLastR && leavesRubberMarks) {
        this.writeSkidQuad(this.lastRearR, rearWheelWorldR, 0.14);
      }
      this.lastRearR.copy(rearWheelWorldR);
      this.hasLastR = true;
    } else {
      this.hasLastR = false;
      this.spawnAccumR = 0;
    }

    // Update active smoke particles
    camera.getWorldPosition(this._tmpPos);
    for (let i = 0; i < MAX_SMOKE; i++) {
      const p = this.smokePool[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const k = p.age / p.life;
      p.mesh.position.x += p.vx * dt;
      p.mesh.position.y += p.vy * dt;
      p.mesh.position.z += p.vz * dt;
      p.vy *= 0.96;

      const s = p.startScale + (p.endScale - p.startScale) * k;
      p.mesh.scale.setScalar(s);
      p.mat.opacity = 0.45 * (1 - k) * (1 - k);
      p.mesh.lookAt(this._tmpPos);
    }
  }

  public dispose(): void {
    this.smokeGeo.dispose();
    this.smokePool.forEach((p) => p.mat.dispose());
    this.skidGeo.dispose();
    this.skidMat.dispose();
  }
}
