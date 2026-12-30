import { Download, FileJson, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { BuiltTrackData } from '../shared/trackMath.ts';

interface TrackBuilderModalProps {
  trackData: BuiltTrackData;
  onExportGlb: () => Promise<void>;
  onClose: () => void;
}

export function TrackBuilderModal({ trackData, onExportGlb, onClose }: TrackBuilderModalProps) {
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const svgData = useMemo(() => {
    const samples = trackData.samples;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const s of samples) {
      if (s.pos.x < minX) minX = s.pos.x;
      if (s.pos.x > maxX) maxX = s.pos.x;
      if (s.pos.z < minZ) minZ = s.pos.z;
      if (s.pos.z > maxZ) maxZ = s.pos.z;
    }
    const pad = 45;
    const w = Math.max(1, maxX - minX + pad * 2);
    const h = Math.max(1, maxZ - minZ + pad * 2);
    const scale = Math.min(340 / w, 210 / h);
    const offX = (360 - w * scale) * 0.5;
    const offY = (225 - h * scale) * 0.5;

    const mapPt = (x: number, z: number) => ({
      x: offX + (x - minX + pad) * scale,
      y: offY + (z - minZ + pad) * scale,
    });

    const roadPath = samples
      .filter((_, i) => i % 2 === 0)
      .map((s, idx) => {
        const p = mapPt(s.pos.x, s.pos.z);
        return `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');

    const zonePaths = trackData.driftZones.map((dz) => {
      const pts = samples.filter((s) => s.s >= dz.startS && s.s <= dz.endS);
      const d = pts
        .map((s, idx) => {
          const p = mapPt(s.pos.x, s.pos.z);
          return `${idx === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ');
      return { id: dz.id, d };
    });

    const startPt = mapPt(samples[3].pos.x, samples[3].pos.z);
    const endPt = mapPt(samples[samples.length - 10].pos.x, samples[samples.length - 10].pos.z);

    // Elevation profile SVG
    const minY = trackData.minY;
    const spanY = Math.max(1, trackData.maxY - minY);
    const elevPath = samples
      .filter((_, i) => i % 3 === 0)
      .map((s, idx) => {
        const px = 12 + (s.s / trackData.totalLength) * 336;
        const py = 112 - ((s.pos.y - minY) / spanY) * 86;
        return `${idx === 0 ? 'M' : 'L'}${px.toFixed(1)},${py.toFixed(1)}`;
      })
      .join(' ');

    return { roadPath, zonePaths, startPt, endPt, elevPath };
  }, [trackData]);

  const handleGlb = async () => {
    setExportStatus('Сборка GLB...');
    try {
      await onExportGlb();
      setExportStatus('Файл chuysky_tract_track.glb сохранён.');
    } catch {
      setExportStatus('Ошибка экспорта GLB.');
    }
  };

  const handleJson = () => {
    const world = trackData.world;
    const manifest = {
      id: world?.locationId ?? 'chuysky_tract',
      name: world?.name ?? 'Чуйский тракт',
      roadRef: world?.roadRef,
      source: world
        ? `World Generation Pipeline (${world.stats.sourceMode})`
        : 'Spline Track Builder',
      lengthMeters: Math.round(trackData.totalLength),
      elevationMin: world?.stats.minElevationM ?? Math.round(trackData.minY),
      elevationMax: world?.stats.maxElevationM ?? Math.round(trackData.maxY),
      sampleCount: trackData.samples.length,
      chunks: world?.chunks.length ?? 1,
      colliderTriCount: trackData.collider?.triangles.length ?? 0,
      junctions: world?.junctions.length ?? 0,
      signs: world?.signs.length ?? 0,
      attribution: world?.attribution ?? [],
      driftZones: trackData.driftZones,
      waypoints: trackData.samples
        .filter((_, i) => i % 4 === 0)
        .map((s) => ({
          s: Math.round(s.s * 10) / 10,
          x: Math.round(s.pos.x * 10) / 10,
          y: Math.round(s.pos.y * 10) / 10,
          z: Math.round(s.pos.z * 10) / 10,
          width: Math.round(s.width * 10) / 10,
          bank: Math.round(s.bank * 1000) / 1000,
        })),
    };
    const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'chuysky_tract_manifest.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setExportStatus('Манифест JSON сохранён.');
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/72 p-4">
      <div className="w-full max-w-4xl rounded-sm border border-white/15 bg-[#0f131b] p-5 text-neutral-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display text-xl font-bold text-white">
              Track Builder — {trackData.world?.name ?? 'Чуйский тракт'}
            </h2>
            <p className="mt-0.5 text-xs text-neutral-400 tabular-nums">
              Длина {(trackData.totalLength / 1000).toFixed(2)} км · Перепад {Math.round(trackData.maxY - trackData.minY)} м · {trackData.samples.length} узлов · {trackData.driftZones.length} зон дрифта
              {trackData.world
                ? ` · ${trackData.world.stats.chunkCount} чанков · ${trackData.world.stats.colliderTriCount} колл. треуг.`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-sm p-1.5 text-neutral-400 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* Top-down spline map */}
          <div className="rounded-sm border border-white/10 bg-[#0b0e14] p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-neutral-400">
              <span>План маршрута и зоны дрифта</span>
              <span>Старт / Финиш</span>
            </div>
            <svg viewBox="0 0 360 225" className="w-full h-auto">
              <path d={svgData.roadPath} fill="none" stroke="#4b5563" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
              {svgData.zonePaths.map((zp) => (
                <path key={zp.id} d={zp.d} fill="none" stroke="#f59e0b" strokeWidth="4.5" strokeLinecap="round" />
              ))}
              <circle cx={svgData.startPt.x} cy={svgData.startPt.y} r="5.5" fill="#22c55e" stroke="#0b0e14" strokeWidth="2" />
              <circle cx={svgData.endPt.x} cy={svgData.endPt.y} r="5.5" fill="#ef4444" stroke="#0b0e14" strokeWidth="2" />
            </svg>
          </div>

          {/* Elevation profile */}
          <div className="rounded-sm border border-white/10 bg-[#0b0e14] p-3">
            <div className="mb-2 flex items-center justify-between text-xs text-neutral-400">
              <span>Профиль высот (DEM)</span>
              <span className="tabular-nums">
                {Math.round(trackData.minY)} м — {Math.round(trackData.maxY)} м
              </span>
            </div>
            <svg viewBox="0 0 360 130" className="w-full h-auto">
              <line x1="12" y1="112" x2="348" y2="112" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
              <line x1="12" y1="26" x2="348" y2="26" stroke="rgba(255,255,255,0.08)" strokeWidth="1" strokeDasharray="3 3" />
              <path d={`${svgData.elevPath} L348,112 L12,112 Z`} fill="rgba(245, 158, 11, 0.16)" />
              <path d={svgData.elevPath} fill="none" stroke="#f59e0b" strokeWidth="2.5" />
            </svg>
            <p className="mt-2 text-xs text-neutral-400">
              {trackData.world
                ? `Уклон до ${trackData.world.stats.maxGradePercent}% · Банковка до ${trackData.world.stats.maxBankDeg}° · Поперечный уклон ${trackData.world.stats.crossSlopePercent}% · Перекрёстков: ${trackData.world.stats.junctionCount} · Знаков: ${trackData.world.stats.signCount}.`
                : 'Формат готов к импорту данных OpenStreetMap (Overpass) и высотных сеток SRTM / Copernicus DEM с последующим экспортом в бинарный GLB.'}
            </p>
            {trackData.world && (
              <p className="mt-1.5 text-[11px] leading-snug text-neutral-500">
                Источники: {trackData.world.attribution.map((a) => a.requiredText).join(' · ')}
              </p>
            )}
          </div>
        </div>

        {/* Drift Zones table */}
        <div className="mt-4 overflow-x-auto border border-white/10">
          <table className="w-full text-left text-xs tabular-nums">
            <thead className="bg-white/[0.04] text-neutral-400">
              <tr>
                <th className="px-3 py-2 font-medium">Зона</th>
                <th className="px-3 py-2 font-medium">Участок</th>
                <th className="px-3 py-2 font-medium">Тип</th>
                <th className="px-3 py-2 font-medium text-right">Множитель</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/8 text-neutral-200">
              {trackData.driftZones.map((dz) => (
                <tr key={dz.id}>
                  <td className="px-3 py-2 font-medium text-white">{dz.name}</td>
                  <td className="px-3 py-2 text-neutral-300">
                    {dz.startS} м — {dz.endS} м
                  </td>
                  <td className="px-3 py-2 text-neutral-300">
                    {dz.direction === 'left' ? 'Левая дуга' : dz.direction === 'right' ? 'Правая дуга' : 'Перекладка'}
                  </td>
                  <td className="px-3 py-2 text-right text-amber-300 font-semibold">×{dz.multiplier.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Export actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-neutral-400">
            {exportStatus ?? 'Экспортируется полотно дороги, обочины и отбойники.'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleJson}
              className="flex items-center gap-1.5 rounded-sm border border-white/15 px-3.5 py-2 text-xs font-semibold text-neutral-100 transition-colors hover:border-white/35 cursor-pointer"
            >
              <FileJson className="h-3.5 w-3.5" />
              Экспорт JSON
            </button>
            <button
              type="button"
              onClick={handleGlb}
              className="flex items-center gap-1.5 rounded-sm bg-amber-500 px-4 py-2 text-xs font-bold text-[#0b0d11] transition-colors hover:bg-amber-400 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              Экспорт GLB
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
