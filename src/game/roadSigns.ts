import * as THREE from 'three';
import type { RoadSignKind } from '../shared/worldTypes.ts';

function createCanvas(w = 256, h = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function drawWarningTriangle(ctx: CanvasRenderingContext2D) {
  ctx.clearRect(0, 0, 256, 256);
  ctx.beginPath();
  ctx.moveTo(128, 18);
  ctx.lineTo(240, 224);
  ctx.lineTo(16, 224);
  ctx.closePath();
  ctx.fillStyle = '#f8fafc';
  ctx.fill();
  ctx.lineWidth = 22;
  ctx.strokeStyle = '#dc2626';
  ctx.lineJoin = 'round';
  ctx.stroke();
}

export function createRoadSignTexture(kind: RoadSignKind, value?: number, label?: string): THREE.CanvasTexture {
  const isBluePlate = kind === 'pass_summit';
  const [c, ctx] = createCanvas(isBluePlate ? 512 : 256, isBluePlate ? 256 : 256);

  if (kind === 'speed_limit') {
    ctx.clearRect(0, 0, 256, 256);
    ctx.beginPath();
    ctx.arc(128, 128, 108, 0, Math.PI * 2);
    ctx.fillStyle = '#f8fafc';
    ctx.fill();
    ctx.lineWidth = 22;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();
    ctx.fillStyle = '#111827';
    ctx.font = 'bold 104px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(value ?? 70), 128, 134);
  } else if (kind === 'pass_summit') {
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 10;
    ctx.strokeRect(12, 12, 488, 232);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 46px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ЧИКЕ-ТАМАН', 256, 98);
    ctx.font = 'bold 54px sans-serif';
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`${value ?? 1295} м`, 256, 174);
    ctx.font = '600 22px sans-serif';
    ctx.fillStyle = '#dbeafe';
    ctx.fillText(label && label.includes('Р-256') ? label : 'Р-256 · ЧУЙСКИЙ ТРАКТ', 256, 218);
  } else {
    drawWarningTriangle(ctx);
    ctx.strokeStyle = '#111827';
    ctx.fillStyle = '#111827';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (kind === 'curve_left' || kind === 'curve_right') {
      ctx.save();
      if (kind === 'curve_right') {
        ctx.translate(256, 0);
        ctx.scale(-1, 1);
      }
      ctx.beginPath();
      ctx.moveTo(148, 198);
      ctx.lineTo(148, 138);
      ctx.lineTo(106, 98);
      ctx.stroke();
      ctx.restore();
    } else if (kind === 'hairpin_left' || kind === 'hairpin_right') {
      ctx.save();
      if (kind === 'hairpin_right') {
        ctx.translate(256, 0);
        ctx.scale(-1, 1);
      }
      ctx.beginPath();
      ctx.moveTo(145, 202);
      ctx.lineTo(145, 162);
      ctx.lineTo(108, 138);
      ctx.lineTo(145, 112);
      ctx.lineTo(116, 86);
      ctx.stroke();
      ctx.restore();
    } else if (kind === 'steep_climb' || kind === 'steep_descent') {
      ctx.beginPath();
      if (kind === 'steep_climb') {
        ctx.moveTo(64, 198);
        ctx.lineTo(192, 132);
        ctx.lineTo(192, 198);
      } else {
        ctx.moveTo(64, 132);
        ctx.lineTo(192, 198);
        ctx.lineTo(64, 198);
      }
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#111827';
      ctx.font = 'bold 46px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${value ?? 9}%`, kind === 'steep_climb' ? 110 : 148, 140);
    } else if (kind === 'intersection') {
      ctx.beginPath();
      ctx.moveTo(128, 92);
      ctx.lineTo(128, 204);
      ctx.moveTo(86, 152);
      ctx.lineTo(170, 152);
      ctx.stroke();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}
