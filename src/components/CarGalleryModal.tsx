import { Camera, Car, X } from 'lucide-react';
import { useEffect } from 'react';
import { CAR_BLUEPRINTS } from '../game/carBuilder/blueprints.ts';
import type { GarageCameraPreset } from '../game/graphicsSettings.ts';
import {
  FULL_VEHICLE_CATALOG,
  getVehicleAssetMetadata,
  type VehicleConfig,
} from '../shared/vehicles/index.ts';

interface CarGalleryModalProps {
  activeVehicle: VehicleConfig;
  activeCameraPreset: GarageCameraPreset;
  onSelectVehicle: (spec: VehicleConfig) => void;
  onSelectCameraPreset: (preset: GarageCameraPreset) => void;
  onClose: () => void;
}

const AUDIT_ANGLES: { id: GarageCameraPreset; label: string; desc: string }[] = [
  { id: 'hero', label: '3/4', desc: 'Общий силуэт, стойки, арки' },
  { id: 'front', label: 'Перед', desc: 'Фары, решётка, бампер, FMIC' },
  { id: 'rear', label: 'Зад', desc: 'Фонари, крышка багажника, крыло' },
  { id: 'side', label: 'Бок', desc: 'Пропорции, база, швы дверей' },
  { id: 'wheels', label: 'Колёса', desc: 'Спицы, суппорт, ротор, шина' },
  { id: 'engine', label: 'Двигатель', desc: 'Подкапотное пространство' },
  { id: 'interior', label: 'Салон', desc: 'RHD приборка, руль, кресла' },
  { id: 'suspension', label: 'Подвеска', desc: 'Рычаги, стойки, стаб' },
  { id: 'trunk', label: 'Багажник', desc: 'Проём, ниша запаски, крышка' },
];

const GREENHOUSE_LABEL: Record<string, string> = {
  sedan: '4-дверный седан',
  coupe: 'Купе (2 двери)',
  fastback: 'Фастбэк',
  hatch: '3-дверный лифтбэк',
  roadster: 'Открытый родстер',
};

export function CarGalleryModal({
  activeVehicle,
  activeCameraPreset,
  onSelectVehicle,
  onSelectCameraPreset,
  onClose,
}: CarGalleryModalProps) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const bp = CAR_BLUEPRINTS[activeVehicle.visualPreset];
  const dims = activeVehicle.dimensions;
  const assetMeta = getVehicleAssetMetadata(activeVehicle);
  const ratioLW = (dims.lengthM / dims.widthM).toFixed(2);
  const ratioWH = (dims.widthM / dims.heightM).toFixed(2);
  const wheelbasePct = Math.round((dims.wheelBaseM / dims.lengthM) * 100);

  return (
    <div className="pointer-events-auto fixed right-4 top-20 z-30 w-[340px] max-w-[calc(100vw-2rem)] rounded-sm border border-white/15 bg-[#0b0e14]/94 p-3.5 text-neutral-100 shadow-2xl">
      <div className="flex items-start justify-between gap-2 border-b border-white/10 pb-2.5">
        <div>
          <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300">
            <Camera className="h-3.5 w-3.5" />
            <span>Ракурсы и аудит кузова</span>
          </div>
          <h2 className="font-display mt-0.5 text-sm font-bold leading-snug text-white">
            {activeVehicle.displayName}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть панель ракурсов"
          className="rounded-sm p-1 text-neutral-400 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Real-world proportions & geometry check */}
      <div className="mt-2.5 rounded-sm border border-white/10 bg-white/[0.03] p-2.5 text-[11px] tabular-nums">
        <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-neutral-400">
          <span>Пропорции (заводские)</span>
          <span className="text-emerald-400">{GREENHOUSE_LABEL[bp.greenhouse]}</span>
        </div>
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded-sm bg-black/30 px-1.5 py-1">
            <div className="text-[10px] text-neutral-400">Длина</div>
            <div className="font-mono-tech text-xs font-semibold text-white">
              {Math.round(dims.lengthM * 1000)} мм
            </div>
          </div>
          <div className="rounded-sm bg-black/30 px-1.5 py-1">
            <div className="text-[10px] text-neutral-400">Ширина</div>
            <div className="font-mono-tech text-xs font-semibold text-white">
              {Math.round(dims.widthM * 1000)} мм
            </div>
          </div>
          <div className="rounded-sm bg-black/30 px-1.5 py-1">
            <div className="text-[10px] text-neutral-400">Высота</div>
            <div className="font-mono-tech text-xs font-semibold text-white">
              {Math.round(dims.heightM * 1000)} мм
            </div>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-neutral-300">
          <span>База: {Math.round(dims.wheelBaseM * 1000)} мм ({wheelbasePct}%)</span>
          <span>L/W: {ratioLW}</span>
          <span>W/H: {ratioWH}</span>
          <span>Привод: {activeVehicle.drivetrain}</span>
          <span>Двери: {bp.hasFourDoors ? '4 (швы+ручки)' : '2'}</span>
        </div>
        <div className="mt-1.5 text-[10px] leading-snug text-neutral-400">
          Оптика: <span className="text-neutral-200">{bp.headlight}</span> /{' '}
          <span className="text-neutral-200">{bp.taillight}</span> · Двигатель:{' '}
          <span className="text-neutral-200">
            {activeVehicle.engineBayLocation === 'mid' ? 'среднемоторный' : 'спереди'}
          </span>
        </div>
        <div className="mt-1.5 border-t border-white/10 pt-1.5 text-[10px] leading-snug text-neutral-400">
          <div>
            Источник:{' '}
            <span className="text-emerald-300">
              {assetMeta.licenseStatus === 'original_procedural_commercial_safe'
                ? 'Оригинальная 3D-сборка (commercial-safe)'
                : 'Лицензированный Blender GLB'}
            </span>
          </div>
          <div className="truncate" title={assetMeta.glbDropInPath}>
            GLB-путь: <span className="font-mono-tech text-neutral-300">{assetMeta.glbDropInPath}</span>
          </div>
        </div>
      </div>

      {/* Synchronized camera angles over live 3D garage model */}
      <div className="mt-2.5">
        <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
          Живые ракурсы 3D-модели
        </div>
        <div className="grid grid-cols-3 gap-1">
          {AUDIT_ANGLES.map((angle) => {
            const active = activeCameraPreset === angle.id;
            return (
              <button
                key={angle.id}
                type="button"
                title={angle.desc}
                onClick={() => onSelectCameraPreset(angle.id)}
                className={`rounded-sm border px-2 py-1.5 text-left transition-colors cursor-pointer ${
                  active
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-white/10 bg-white/[0.025] text-neutral-200 hover:border-white/30 hover:text-white'
                }`}
              >
                <div className="text-[11px] font-semibold leading-none">{angle.label}</div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quick switch across all 17 configs without losing camera angle */}
      <div className="mt-2.5">
        <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
          <Car className="h-3 w-3" />
          <span>Сравнить все ({FULL_VEHICLE_CATALOG.length})</span>
        </div>
        <div className="max-h-[150px] space-y-1 overflow-y-auto pr-1">
          {FULL_VEHICLE_CATALOG.map((car) => {
            const isActive = car.id === activeVehicle.id;
            return (
              <button
                key={car.id}
                type="button"
                onClick={() => onSelectVehicle(car)}
                className={`flex w-full items-center justify-between gap-2 rounded-sm border px-2 py-1 text-left text-[11px] transition-colors cursor-pointer ${
                  isActive
                    ? 'border-amber-400 bg-amber-500/16 text-white font-semibold'
                    : 'border-white/8 bg-white/[0.02] text-neutral-300 hover:border-white/25 hover:text-white'
                }`}
              >
                <span className="truncate">{car.displayName}</span>
                <span className="shrink-0 font-mono-tech text-[10px] text-neutral-400 tabular-nums">
                  {car.engine.code}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="mt-2.5 border-t border-white/10 pt-2 text-[10px] leading-snug text-neutral-400">
        Сравнение выполняется на живой 3D-модели в фиксированных ракурсах. Авторизованные модели
        Blender можно класть в <span className="font-mono-tech">/models/vehicles/</span>.
      </p>
    </div>
  );
}
