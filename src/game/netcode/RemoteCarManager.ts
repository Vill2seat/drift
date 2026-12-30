import * as THREE from 'three';
import { getVehicleConfigById } from '../../shared/vehicles/index.ts';
import type { ProceduralTexturePack } from '../textures.ts';
import { buildVehicleRig, type VehicleRig } from '../vehicles.ts';
import type { InterpolatedRemotePose } from './InterpolationBuffer.ts';

interface RemoteCarEntry {
  sessionId: string;
  displayName: string;
  rig: VehicleRig;
  labelSprite: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
  wheelSpinRad: number;
  lastScoreText: string;
  lastDisconnected: boolean;
}

function renderNameplateCanvas(
  canvas: HTMLCanvasElement,
  name: string,
  score: number,
  disconnected: boolean,
): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = disconnected ? 'rgba(127, 29, 29, 0.88)' : 'rgba(11, 14, 20, 0.82)';
  ctx.fillRect(10, 12, canvas.width - 20, canvas.height - 24);
  ctx.strokeStyle = disconnected ? '#ef4444' : 'rgba(245, 158, 11, 0.72)';
  ctx.lineWidth = 4;
  ctx.strokeRect(10, 12, canvas.width - 20, canvas.height - 24);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(name.slice(0, 16), canvas.width * 0.5, 48);

  ctx.fillStyle = disconnected ? '#fca5a5' : '#fbbf24';
  ctx.font = '600 24px sans-serif';
  const sub = disconnected ? 'ПЕРЕПОДКЛЮЧЕНИЕ...' : `${score.toLocaleString('ru-RU')} очк.`;
  ctx.fillText(sub, canvas.width * 0.5, 88);
}

/**
 * Renders up to 7 remote players using the exact same detailed VehicleRig
 * driven smoothly by InterpolationBuffer snapshots (decoupled from network ticks).
 */
export class RemoteCarManager {
  private scene: THREE.Scene;
  private textures: ProceduralTexturePack;
  private entries = new Map<string, RemoteCarEntry>();

  constructor(scene: THREE.Scene, textures: ProceduralTexturePack) {
    this.scene = scene;
    this.textures = textures;
  }

  public addOrUpdateMeta(sessionId: string, vehicleId: string, paintHex: string, displayName: string): void {
    if (this.entries.has(sessionId)) return; // idempotent
    const spec = getVehicleConfigById(vehicleId);
    // Remote cars use lighter detail flag to keep 8-car rooms smooth in browser
    const rig = buildVehicleRig(spec, paintHex, this.textures, false);

    const canvas = document.createElement('canvas');
    canvas.width = 420;
    canvas.height = 128;
    renderNameplateCanvas(canvas, displayName, 0, false);
    const labelTex = new THREE.CanvasTexture(canvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    const labelMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true, depthTest: false });
    const labelSprite = new THREE.Sprite(labelMat);
    labelSprite.scale.set(3.4, 1.04, 1);
    labelSprite.position.set(0, 2.35, 0);
    labelSprite.renderOrder = 20;
    rig.root.add(labelSprite);

    this.scene.add(rig.root);
    this.entries.set(sessionId, {
      sessionId,
      displayName,
      rig,
      labelSprite,
      labelTex,
      wheelSpinRad: 0,
      lastScoreText: '0',
      lastDisconnected: false,
    });
  }

  public remove(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;
    this.scene.remove(entry.rig.root);
    entry.labelSprite.material.dispose();
    entry.labelTex.dispose();
    entry.rig.dispose();
    this.entries.delete(sessionId);
  }

  public updateCar(sessionId: string, pose: InterpolatedRemotePose, score: number, dt: number): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;

    const rig = entry.rig;
    rig.root.position.set(pose.x, pose.y, pose.z);
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.set(pose.roadPitch, pose.yaw, pose.roadRoll);

    const scoreKey = String(Math.round(score));
    if (entry.lastDisconnected !== pose.disconnected || scoreKey !== entry.lastScoreText) {
      entry.lastDisconnected = pose.disconnected;
      entry.lastScoreText = scoreKey;
      const canvas = entry.labelTex.image as HTMLCanvasElement;
      renderNameplateCanvas(canvas, entry.displayName, score, pose.disconnected);
      entry.labelTex.needsUpdate = true;
    }

    const speedMs = pose.speedKmh / 3.6;
    entry.wheelSpinRad += (speedMs / 0.32) * dt;
    for (let i = 0; i < rig.wheels.length; i++) {
      const w = rig.wheels[i];
      if (w.isFront) w.steerPivot.rotation.y = pose.steerAngle;
      w.spinGroup.rotation.x = -entry.wheelSpinRad;
    }

    rig.brakeLightMaterial.emissiveIntensity = pose.handbrake || pose.isDrifting ? 2.8 : 0.85;
  }

  public clearAll(): void {
    for (const sid of Array.from(this.entries.keys())) {
      this.remove(sid);
    }
  }

  public get count(): number {
    return this.entries.size;
  }
}
