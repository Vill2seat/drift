import {
  Car,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Lock,
  Map as MapIcon,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { CarGalleryModal } from './CarGalleryModal.tsx';
import { TRACK_CATALOG, getTrackMetadata } from '../shared/tracks/chuyskyTract.ts';
import type { GameModeId } from '../shared/types.ts';
import {
  GRAPHICS_PRESETS,
  type GarageCameraPreset,
  type GraphicsQuality,
} from '../game/graphicsSettings.ts';
import {
  FULL_VEHICLE_CATALOG,
  getFactoryDefaultSetup,
  type FactorySetupValues,
  type Manufacturer,
  type RangeCapability,
  type VehicleConfig,
} from '../shared/vehicles/index.ts';

type GarageTab = 'fleet' | 'specs' | 'setup' | 'tracks';
type BrandFilter = 'all' | Manufacturer;

interface GarageOverlayProps {
  activeVehicle: VehicleConfig;
  paintColor: string;
  setup: FactorySetupValues;
  savedSetup: FactorySetupValues;
  hasUnsavedChanges: boolean;
  hoodOpen: boolean;
  doorsOpen: boolean;
  trunkOpen: boolean;
  headlightsOn: boolean;
  turnSignal: 'off' | 'left' | 'right' | 'hazard';
  wipersOn: boolean;
  selectedMode: GameModeId;
  selectedTrackId: string;
  graphicsQuality: GraphicsQuality;
  activeCameraPreset: GarageCameraPreset;
  bestScore: number;
  onSelectVehicle: (spec: VehicleConfig) => void;
  onSelectColor: (hex: string) => void;
  onChangeSetup: (next: FactorySetupValues) => void;
  onSaveSetup: () => void;
  onResetSetup: () => void;
  onToggleHood: () => void;
  onToggleDoors: () => void;
  onToggleTrunk: () => void;
  onToggleHeadlights: () => void;
  onCycleTurnSignal: () => void;
  onToggleWipers: () => void;
  onExportVehicleGlb: () => void;
  onSelectCameraPreset: (preset: GarageCameraPreset) => void;
  onSelectTrack: (trackId: string) => void;
  onChangeQuality: (quality: GraphicsQuality) => void;
  onSelectMode: (mode: GameModeId) => void;
  onStartRace: () => void;
  onStartSkidpad: () => void;
  onOpenTrackBuilder: () => void;
  onOpenMultiplayer?: () => void;
}

const CAMERA_PRESETS: { id: GarageCameraPreset; label: string; tech?: boolean }[] = [
  { id: 'hero', label: '3/4' },
  { id: 'front', label: 'Перед' },
  { id: 'rear', label: 'Зад' },
  { id: 'side', label: 'Бок' },
  { id: 'wheels', label: 'Колёса' },
  { id: 'engine', label: 'Двигатель', tech: true },
  { id: 'suspension', label: 'Подвеска / тормоза', tech: true },
  { id: 'underbody', label: 'Днище', tech: true },
  { id: 'interior', label: 'Салон', tech: true },
  { id: 'trunk', label: 'Багажник', tech: true },
];

const QUALITY_ORDER: GraphicsQuality[] = ['low', 'medium', 'high'];

const MODE_OPTIONS: { id: GameModeId; label: string; meta: string; live: boolean }[] = [
  { id: 'solo', label: 'Свободный заезд', meta: 'Соло · все 4 трассы', live: true },
  { id: 'drift_battle', label: 'Drift Battle', meta: 'Онлайн · 2–8 игроков', live: true },
  { id: 'tandem_drift', label: 'Tandem Drift', meta: 'Онлайн · Lead / Chase', live: true },
];

const BRAND_FILTERS: { id: BrandFilter; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'Nissan', label: 'Nissan' },
  { id: 'Toyota', label: 'Toyota' },
  { id: 'Mazda', label: 'Mazda' },
  { id: 'Honda', label: 'Honda' },
];

function formatValue(val: number, unit: string, step: number): string {
  const decimals = step < 0.1 ? 2 : step < 1 ? 1 : 0;
  const sign = (unit === '°' && val > 0) ? '+' : '';
  return `${sign}${val.toFixed(decimals)}${unit ? ` ${unit}` : ''}`;
}

interface SetupSliderProps {
  label: string;
  cap: RangeCapability;
  value: number;
  disabled?: boolean;
  onChange: (val: number) => void;
}

function SetupSlider({ label, cap, value, disabled, onChange }: SetupSliderProps) {
  return (
    <label className={`flex flex-col gap-1 ${disabled ? 'opacity-60' : ''}`}>
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="text-neutral-300">{label}</span>
        <span className="font-mono-tech text-amber-300 tabular-nums">
          {formatValue(value, cap.unit, cap.step)}
        </span>
      </div>
      <input
        type="range"
        min={cap.min}
        max={cap.max}
        step={cap.step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        className="sdo-slider disabled:cursor-not-allowed"
      />
      <div className="flex justify-between text-[10px] text-neutral-500 tabular-nums">
        <span>{formatValue(cap.min, cap.unit, cap.step)}</span>
        <span>Сток {formatValue(cap.default, cap.unit, cap.step)}</span>
        <span>{formatValue(cap.max, cap.unit, cap.step)}</span>
      </div>
    </label>
  );
}

interface LockedRowProps {
  label: string;
  value: string;
  note?: string;
}

function LockedItem({ label, value, note }: LockedRowProps) {
  return (
    <div className="flex items-start gap-2 rounded-sm border border-white/8 bg-white/[0.02] px-2.5 py-1.5 text-[11px]">
      <Lock className="mt-0.5 h-3 w-3 shrink-0 text-neutral-500" />
      <div className="min-w-0">
        <div className="flex flex-wrap items-baseline gap-x-2 text-neutral-300">
          <span className="font-medium">{label}</span>
          <span className="font-mono-tech text-neutral-400 tabular-nums">{value}</span>
        </div>
        {note && <p className="mt-0.5 text-[10px] leading-snug text-neutral-500">{note}</p>}
      </div>
    </div>
  );
}

export function GarageOverlay({
  activeVehicle,
  paintColor,
  setup,
  hasUnsavedChanges,
  hoodOpen,
  doorsOpen,
  trunkOpen,
  headlightsOn,
  turnSignal,
  wipersOn,
  selectedMode,
  selectedTrackId,
  graphicsQuality,
  activeCameraPreset,
  bestScore,
  onSelectVehicle,
  onSelectColor,
  onChangeSetup,
  onSaveSetup,
  onResetSetup,
  onToggleHood,
  onToggleDoors,
  onToggleTrunk,
  onToggleHeadlights,
  onCycleTurnSignal,
  onToggleWipers,
  onExportVehicleGlb,
  onSelectCameraPreset,
  onSelectTrack,
  onChangeQuality,
  onSelectMode,
  onStartRace,
  onStartSkidpad,
  onOpenTrackBuilder,
  onOpenMultiplayer,
}: GarageOverlayProps) {
  const [tab, setTab] = useState<GarageTab>('fleet');
  const [dockOpen, setDockOpen] = useState(true);
  const [brand, setBrand] = useState<BrandFilter>('all');
  const [techMode, setTechMode] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);

  const activeTrackMeta = getTrackMetadata(selectedTrackId);
  const schema = activeVehicle.setupSchema;
  const displayedSetup = setup;
  const isInspectingPlanned = false;
  const effectiveInspected = activeVehicle;

  const filteredCars = FULL_VEHICLE_CATALOG.filter(
    (c) => brand === 'all' || c.manufacturer === brand,
  );

  const handleCardClick = (car: VehicleConfig) => {
    onSelectVehicle(car);
  };

  const updateField = <K extends keyof FactorySetupValues>(key: K, val: FactorySetupValues[K]) => {
    if (isInspectingPlanned) return;
    onChangeSetup({ ...setup, [key]: val });
  };

  // Collect adjustable & locked capabilities cleanly
  const adjustableRanges: { key: keyof FactorySetupValues; label: string; cap: RangeCapability }[] = [];
  const lockedItems: LockedRowProps[] = [];

  const checkRange = (
    key: keyof FactorySetupValues,
    label: string,
    cap: RangeCapability,
    lockedDisplay?: string,
  ) => {
    if (cap.adjustable) {
      adjustableRanges.push({ key, label, cap });
    } else {
      lockedItems.push({
        label,
        value: lockedDisplay ?? formatValue(cap.default, cap.unit, cap.step),
        note: cap.note ?? 'Нерегулируется на заводе',
      });
    }
  };

  checkRange('camberFront', 'Развал перед', schema.camberFront);
  checkRange('camberRear', 'Развал зад', schema.camberRear);
  checkRange('toeFront', 'Схождение перед', schema.toeFront);
  checkRange('toeRear', 'Схождение зад', schema.toeRear);
  checkRange('casterFront', 'Кастер', schema.casterFront);
  checkRange('tirePressureFront', 'Давление перед', schema.tirePressureFront);
  checkRange('tirePressureRear', 'Давление зад', schema.tirePressureRear);
  checkRange('damperFront', 'Амортизаторы перед', schema.damperFront, 'Фикс.');
  checkRange('damperRear', 'Амортизаторы зад', schema.damperRear, 'Фикс.');
  checkRange('lsdPreload', 'Преднатяг LSD', schema.lsdPreload, effectiveInspected.differential.label);

  const currentSwatch = activeVehicle.swatches.find(
    (sw) => sw.hex.toLowerCase() === paintColor.toLowerCase(),
  );

  const navTab = (id: GarageTab, label: string) => (
    <button
      type="button"
      onClick={() => {
        setTab(id);
        setDockOpen(true);
      }}
      className={`whitespace-nowrap shrink-0 pb-0.5 transition-colors cursor-pointer ${
        tab === id ? 'border-b border-amber-400 text-white' : 'hover:text-white'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between">
      {/* Zone 1–3 Clean Top Bar Contract (no backdrop-blur over WebGL) */}
      <header className="pointer-events-auto flex items-center justify-between gap-6 border-b border-white/10 bg-[#0b0e14]/88 px-6 py-3.5">
        <span className="font-display whitespace-nowrap shrink-0 text-lg font-bold tracking-wide text-white">
          Street Drift Online
        </span>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-neutral-300">
          {navTab('fleet', 'Автопарк')}
          {navTab('specs', 'Характеристики')}
          {navTab('setup', 'Заводские настройки')}
          {navTab('tracks', 'Трассы')}
          <button
            type="button"
            onClick={onOpenTrackBuilder}
            className="whitespace-nowrap shrink-0 pb-0.5 text-neutral-300 transition-colors hover:text-amber-300 cursor-pointer"
          >
            Track Builder
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {onOpenMultiplayer && (
            <button
              type="button"
              onClick={onOpenMultiplayer}
              className="whitespace-nowrap shrink-0 rounded-sm border border-amber-400/45 bg-amber-500/12 px-3.5 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/24 hover:text-white cursor-pointer"
            >
              Онлайн
            </button>
          )}
          <button
            type="button"
            onClick={onStartSkidpad}
            className="whitespace-nowrap shrink-0 rounded-sm border border-white/20 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-neutral-100 transition-colors hover:border-amber-400/60 hover:text-amber-200 cursor-pointer"
          >
            Полигон
          </button>
          <button
            type="button"
            onClick={onStartRace}
            className="font-display whitespace-nowrap shrink-0 rounded-sm bg-amber-500 px-5 py-2 text-sm font-bold tracking-wide text-[#0b0d11] transition-colors hover:bg-amber-400 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300 cursor-pointer"
          >
            Выйти на трассу
          </button>
        </div>
      </header>

      {/* Top-left subtle hero caption + engine/camera/quality controls */}
      <div className="px-6 pt-4 flex flex-wrap items-start justify-between gap-3">
        <div className="pointer-events-auto max-w-lg border border-white/10 bg-gradient-to-r from-[#0b0e14]/86 via-[#0b0e14]/65 to-[#0b0e14]/25 px-4 py-3">
          <p className="text-xs text-amber-300/90 tracking-wide">
            {activeTrackMeta.name} · {activeTrackMeta.region} · {(activeTrackMeta.lengthMeters / 1000).toFixed(1)} км
          </p>
          <h1 className="font-display mt-1 text-2xl sm:text-3xl font-bold leading-tight text-white [text-wrap:balance]">
            {activeVehicle.displayName}
          </h1>
          <p className="mt-1 text-xs text-neutral-300 tabular-nums">
            {activeVehicle.year} · {activeVehicle.market} · {activeVehicle.drivetrain} · {activeVehicle.engine.code} · {activeVehicle.engine.horsepowerPs} л.с. · {activeVehicle.engine.torqueNm} Н·м · {activeVehicle.dimensions.curbWeightKg} кг
            {bestScore > 0 ? ` · Рекорд ${bestScore.toLocaleString('ru-RU')}` : ''}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            {activeVehicle.hasVisibleEngineBay && (
              <button
                type="button"
                onClick={onToggleHood}
                className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  hoodOpen
                    ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                    : 'border-white/20 bg-[#0b0e14]/75 text-neutral-200 hover:border-amber-400/60 hover:text-white'
                }`}
              >
                {hoodOpen ? 'Закрыть капот' : `Капот · ${activeVehicle.engine.code}`}
              </button>
            )}
            <button
              type="button"
              onClick={onToggleDoors}
              className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                doorsOpen
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-white/20 bg-[#0b0e14]/75 text-neutral-200 hover:border-amber-400/60 hover:text-white'
              }`}
            >
              {doorsOpen ? 'Закрыть двери' : 'Двери'}
            </button>
            <button
              type="button"
              onClick={onToggleTrunk}
              className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                trunkOpen
                  ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                  : 'border-white/20 bg-[#0b0e14]/75 text-neutral-200 hover:border-amber-400/60 hover:text-white'
              }`}
            >
              {trunkOpen ? 'Закрыть багажник' : 'Багажник'}
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !techMode;
                setTechMode(next);
                if (next) {
                  setDockOpen(false);
                  onSelectCameraPreset('engine');
                } else {
                  setDockOpen(true);
                  onSelectCameraPreset('hero');
                }
              }}
              className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                techMode
                  ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                  : 'border-white/20 bg-[#0b0e14]/75 text-neutral-200 hover:border-emerald-400/60 hover:text-white'
              }`}
            >
              {techMode ? 'Обычный вид' : 'Тех. осмотр'}
            </button>
            <button
              type="button"
              onClick={onToggleHeadlights}
              className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                headlightsOn
                  ? 'border-amber-300 bg-amber-400/20 text-amber-100'
                  : 'border-white/20 bg-[#0b0e14]/75 text-neutral-200 hover:border-amber-300/60 hover:text-white'
              }`}
            >
              {headlightsOn ? 'Фары: вкл (L)' : 'Фары: выкл (L)'}
            </button>
            <button
              type="button"
              onClick={onCycleTurnSignal}
              className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                turnSignal !== 'off'
                  ? 'border-orange-400 bg-orange-500/20 text-orange-200'
                  : 'border-white/20 bg-[#0b0e14]/75 text-neutral-200 hover:border-orange-400/60 hover:text-white'
              }`}
            >
              {turnSignal === 'off'
                ? 'Поворотники'
                : turnSignal === 'left'
                  ? '← Левый'
                  : turnSignal === 'right'
                    ? 'Правый →'
                    : 'Аварийка'}
            </button>
            <button
              type="button"
              onClick={onToggleWipers}
              className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                wipersOn
                  ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                  : 'border-white/20 bg-[#0b0e14]/75 text-neutral-200 hover:border-cyan-400/60 hover:text-white'
              }`}
            >
              {wipersOn ? 'Дворники: вкл' : 'Дворники'}
            </button>
            <button
              type="button"
              onClick={onExportVehicleGlb}
              className="rounded-sm border border-white/20 bg-[#0b0e14]/75 px-2.5 py-1 text-[11px] font-medium text-neutral-200 transition-colors hover:border-white/45 hover:text-white cursor-pointer"
            >
              Экспорт GLB
            </button>
            <button
              type="button"
              onClick={() => {
                const next = !galleryOpen;
                setGalleryOpen(next);
                if (next) setDockOpen(false);
              }}
              className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                galleryOpen
                  ? 'border-sky-400 bg-sky-500/20 text-sky-200'
                  : 'border-white/20 bg-[#0b0e14]/75 text-neutral-200 hover:border-sky-400/60 hover:text-white'
              }`}
            >
              {galleryOpen ? 'Закрыть аудит' : 'Ракурсы / Аудит'}
            </button>
          </div>
          <p className="mt-1.5 text-[10px] text-neutral-400">
            Мышь: осмотр · Колесо: зум · L: фары · Q/E/X: поворотники · V: дворники · {activeVehicle.suspension.front} / {activeVehicle.suspension.rear}
          </p>
        </div>

        {/* Top-right compact camera inspection strip & quality selector */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5 max-w-[520px]">
          <div className="flex flex-wrap justify-end items-center gap-1 rounded-sm border border-white/10 bg-[#0b0e14]/84 p-1">
            {CAMERA_PRESETS.filter((cp) => (techMode ? true : !cp.tech || cp.id === 'engine' || cp.id === 'interior')).map((cp) => (
              <button
                key={cp.id}
                type="button"
                onClick={() => onSelectCameraPreset(cp.id)}
                className={`rounded-sm px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  activeCameraPreset === cp.id
                    ? 'bg-amber-500 text-[#0b0d11] font-semibold'
                    : 'text-neutral-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {cp.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1 rounded-sm border border-white/10 bg-[#0b0e14]/82 px-2 py-1">
            <span className="mr-1 text-[10px] uppercase tracking-wider text-neutral-400">
              Графика:
            </span>
            {QUALITY_ORDER.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onChangeQuality(q)}
                className={`rounded-sm px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                  graphicsQuality === q
                    ? 'bg-white/18 text-amber-300 font-semibold'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {GRAPHICS_PRESETS[q].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Unified Collapsible Bottom Control Dock */}
      <div className="pointer-events-auto flex flex-col items-center pb-3.5 px-3">
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="mb-1 flex items-center gap-1.5 rounded-t-sm border border-b-0 border-white/12 bg-[#0b0e14]/90 px-3 py-1 text-xs font-medium text-neutral-200 transition-colors hover:text-white cursor-pointer"
        >
          {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
          <span>{dockOpen ? 'Скрыть панель' : 'Показать панель'}</span>
        </button>

        {dockOpen && (
          <div className="w-full max-w-[980px] rounded-sm border border-white/12 bg-[#0b0e14]/92 p-3.5 text-neutral-100">
            {/* Segmented Tab Bar */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2.5">
              <div className="flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTab('fleet')}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-sm px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'fleet'
                      ? 'bg-amber-500 text-[#0b0d11]'
                      : 'text-neutral-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <Car className="h-3.5 w-3.5" />
                  Автопарк ({FULL_VEHICLE_CATALOG.length})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('specs')}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-sm px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'specs'
                      ? 'bg-amber-500 text-[#0b0d11]'
                      : 'text-neutral-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  Характеристики
                </button>
                <button
                  type="button"
                  onClick={() => setTab('setup')}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-sm px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'setup'
                      ? 'bg-amber-500 text-[#0b0d11]'
                      : 'text-neutral-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Заводские настройки
                  {hasUnsavedChanges && !isInspectingPlanned ? ' *' : ''}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('tracks')}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-sm px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                    tab === 'tracks'
                      ? 'bg-amber-500 text-[#0b0d11]'
                      : 'text-neutral-300 hover:bg-white/8 hover:text-white'
                  }`}
                >
                  <MapIcon className="h-3.5 w-3.5" />
                  Трасса и режим
                </button>
              </div>

              <button
                type="button"
                onClick={onOpenTrackBuilder}
                className="flex items-center gap-1.5 whitespace-nowrap rounded-sm border border-white/15 px-2.5 py-1 text-xs font-medium text-neutral-200 transition-colors hover:border-amber-400/60 hover:text-amber-300 cursor-pointer"
              >
                <Wrench className="h-3.5 w-3.5" />
                Инспектор трассы / GLB
              </button>
            </div>

            {/* All 17 fleet vehicles are playable with bespoke 3D rigs */}

            {/* TAB 1: FLEET */}
            {tab === 'fleet' && (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {BRAND_FILTERS.map((f) => {
                      const active = brand === f.id;
                      const count = f.id === 'all'
                        ? FULL_VEHICLE_CATALOG.length
                        : FULL_VEHICLE_CATALOG.filter((c) => c.manufacturer === f.id).length;
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setBrand(f.id)}
                          className={`rounded-sm border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                            active
                              ? 'border-amber-400 bg-amber-500/18 text-amber-200'
                              : 'border-white/10 bg-white/[0.02] text-neutral-300 hover:border-white/25 hover:text-white'
                          }`}
                        >
                          {f.label} <span className="text-neutral-400 tabular-nums">{count}</span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Factory Paint Swatches for active car */}
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-neutral-400 whitespace-nowrap">
                      Цвет {activeVehicle.generation}:{' '}
                      <span className="text-neutral-200">{currentSwatch ? `${currentSwatch.code} ${currentSwatch.name}` : paintColor}</span>
                    </span>
                    <div className="flex items-center gap-1.5">
                      {activeVehicle.swatches.map((sw) => {
                        const active = sw.hex.toLowerCase() === paintColor.toLowerCase();
                        return (
                          <button
                            key={sw.hex}
                            type="button"
                            title={`${sw.code} — ${sw.name}`}
                            aria-label={`${sw.code} ${sw.name}`}
                            onClick={() => onSelectColor(sw.hex)}
                            className={`h-5 w-5 rounded-sm border transition-transform cursor-pointer ${
                              active ? 'scale-110 border-amber-400 ring-1 ring-amber-400' : 'border-white/25 hover:scale-105'
                            }`}
                            style={{ backgroundColor: sw.hex }}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="grid max-h-[178px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredCars.map((car) => {
                    const isActive = car.id === activeVehicle.id;
                    return (
                      <button
                        key={car.id}
                        type="button"
                        onClick={() => handleCardClick(car)}
                        className={`flex flex-col items-start rounded-sm border px-3 py-2 text-left transition-colors cursor-pointer ${
                          isActive
                            ? 'border-amber-400 bg-amber-500/14 text-white'
                            : 'border-white/12 bg-white/[0.03] text-neutral-200 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        <div className="flex w-full items-baseline justify-between gap-2">
                          <span className="font-display text-xs font-bold leading-tight truncate">
                            {car.displayName}
                          </span>
                          <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">
                            {car.year}
                          </span>
                        </div>
                        <div className="mt-1 flex w-full items-center justify-between gap-2 text-[10px] tabular-nums">
                          <span className="text-neutral-300">
                            {car.engine.code} · {car.engine.horsepowerPs} л.с. · {car.transmission.gears}MT
                          </span>
                          <span className={isActive ? 'text-amber-300 font-semibold' : 'text-emerald-400/90'}>
                            {isActive ? 'Выбран' : 'Готов'}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* TAB 2: FACTORY SPECS */}
            {tab === 'specs' && (
              <div className="grid max-h-[210px] grid-cols-1 gap-2.5 overflow-y-auto pr-1 text-[11px] sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-sm border border-white/10 bg-white/[0.025] p-2.5">
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                    Кузов и двигатель
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
                    <dt className="text-neutral-400">Модель:</dt>
                    <dd className="text-white">{effectiveInspected.manufacturer} {effectiveInspected.model}</dd>
                    <dt className="text-neutral-400">Кузов / рынок:</dt>
                    <dd className="text-neutral-200">{effectiveInspected.generation} · {effectiveInspected.year} · {effectiveInspected.market}</dd>
                    <dt className="text-neutral-400">Двигатель:</dt>
                    <dd className="text-white font-mono-tech">{effectiveInspected.engine.code} ({effectiveInspected.engine.displacementCc} см³)</dd>
                    <dt className="text-neutral-400">Конфигурация:</dt>
                    <dd className="text-neutral-200">{effectiveInspected.engine.layout}</dd>
                    <dt className="text-neutral-400">Мощность:</dt>
                    <dd className="text-neutral-100">{effectiveInspected.engine.horsepowerPs} л.с. ({effectiveInspected.engine.horsepowerKw} кВт) @ {effectiveInspected.engine.powerRpm}</dd>
                    <dt className="text-neutral-400">Момент:</dt>
                    <dd className="text-neutral-100">{effectiveInspected.engine.torqueNm} Н·м @ {effectiveInspected.engine.torqueRpm}</dd>
                    <dt className="text-neutral-400">Отсечка:</dt>
                    <dd className="text-neutral-200">{effectiveInspected.engine.redlineRpm} об/мин</dd>
                  </dl>
                </div>

                <div className="rounded-sm border border-white/10 bg-white/[0.025] p-2.5">
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                    Трансмиссия и дифференциал
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
                    <dt className="text-neutral-400">КПП:</dt>
                    <dd className="text-white font-mono-tech">{effectiveInspected.transmission.code} ({effectiveInspected.transmission.gears}{effectiveInspected.transmission.type})</dd>
                    <dt className="text-neutral-400">Главная пара:</dt>
                    <dd className="text-neutral-100">{effectiveInspected.transmission.finalDrive.toFixed(3)}</dd>
                    <dt className="text-neutral-400">Привод:</dt>
                    <dd className="text-neutral-200">{effectiveInspected.drivetrain}</dd>
                    <dt className="text-neutral-400">Дифференциал:</dt>
                    <dd className="text-neutral-100">{effectiveInspected.differential.label}</dd>
                    <dt className="text-neutral-400">Передачи:</dt>
                    <dd className="font-mono-tech text-[10px] text-neutral-300">
                      {effectiveInspected.transmission.ratios.map((r) => r.toFixed(2)).join(' / ')}
                    </dd>
                    <dt className="text-neutral-400">Тормоза (П/З):</dt>
                    <dd className="text-neutral-200">{effectiveInspected.brakes.front} · {effectiveInspected.brakes.rear}</dd>
                  </dl>
                </div>

                <div className="rounded-sm border border-white/10 bg-white/[0.025] p-2.5">
                  <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-amber-300/90">
                    Шасси, шины и масса
                  </div>
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 tabular-nums">
                    <dt className="text-neutral-400">Подвеска П:</dt>
                    <dd className="text-neutral-200">{effectiveInspected.suspension.front}</dd>
                    <dt className="text-neutral-400">Подвеска З:</dt>
                    <dd className="text-neutral-200">{effectiveInspected.suspension.rear}</dd>
                    <dt className="text-neutral-400">Выворот:</dt>
                    <dd className="text-neutral-200">{effectiveInspected.suspension.maxSteeringAngleDeg}° (сток)</dd>
                    <dt className="text-neutral-400">Шины П/З:</dt>
                    <dd className="font-mono-tech text-neutral-100">
                      {effectiveInspected.wheels.frontSize}
                      {effectiveInspected.wheels.rearSize !== effectiveInspected.wheels.frontSize
                        ? ` / ${effectiveInspected.wheels.rearSize}`
                        : ''}
                    </dd>
                    <dt className="text-neutral-400">Масса:</dt>
                    <dd className="text-white">{effectiveInspected.dimensions.curbWeightKg} кг</dd>
                    <dt className="text-neutral-400">Развесовка:</dt>
                    <dd className="text-neutral-200">
                      {effectiveInspected.dimensions.weightDistFrontPct}/{100 - effectiveInspected.dimensions.weightDistFrontPct} (П/З)
                    </dd>
                    <dt className="text-neutral-400">База / статус:</dt>
                    <dd className="text-neutral-300">
                      {Math.round(effectiveInspected.dimensions.wheelBaseM * 1000)} мм ·{' '}
                      {effectiveInspected.modelStatus === 'placeholder_pending' ? 'В плане' : 'Детализированная 3D'}
                    </dd>
                  </dl>
                </div>
              </div>
            )}

            {/* TAB 3: FACTORY-ONLY SETUP */}
            {tab === 'setup' && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 gap-x-5 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
                  {adjustableRanges.map((item) => (
                    <SetupSlider
                      key={item.key}
                      label={item.label}
                      cap={item.cap}
                      value={Number(displayedSetup[item.key])}
                      disabled={isInspectingPlanned}
                      onChange={(val) => updateField(item.key, val)}
                    />
                  ))}

                  {/* Separate mechanical operation: Welded Diff */}
                  {schema.weldedDiff.available && (
                    <div className={`flex flex-col justify-between rounded-sm border px-3 py-2 ${
                      displayedSetup.diffWelded
                        ? 'border-amber-400/70 bg-amber-500/12'
                        : 'border-white/12 bg-white/[0.03]'
                    } ${isInspectingPlanned ? 'opacity-60' : ''}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-semibold text-white">{schema.weldedDiff.label}</div>
                          <p className="mt-0.5 text-[10px] leading-snug text-neutral-400">
                            Механическая операция (без тюнинг-деталей): постоянная блокировка задней оси.
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={isInspectingPlanned}
                          onClick={() => updateField('diffWelded', !displayedSetup.diffWelded)}
                          className={`shrink-0 rounded-sm border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed ${
                            displayedSetup.diffWelded
                              ? 'border-amber-400 bg-amber-500 text-[#0b0d11]'
                              : 'border-white/20 text-neutral-200 hover:border-white/40'
                          }`}
                        >
                          {displayedSetup.diffWelded ? 'Заварен' : 'Сток'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Locked / factory-fixed parameters */}
                {lockedItems.length > 0 && (
                  <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                    {lockedItems.map((item) => (
                      <LockedItem key={item.label} {...item} />
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2.5">
                  <span className="text-[11px] text-neutral-400">
                    Только заводские регулировки {effectiveInspected.generation} ({effectiveInspected.year}) — без aftermarket-деталей и свапов.
                  </span>

                  {!isInspectingPlanned && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={onResetSetup}
                        className="flex items-center gap-1.5 rounded-sm border border-white/15 px-3 py-1.5 text-xs font-medium text-neutral-200 transition-colors hover:border-white/35 hover:text-white cursor-pointer"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Сбросить к заводским
                      </button>
                      <button
                        type="button"
                        onClick={onSaveSetup}
                        className={`flex items-center gap-1.5 rounded-sm px-3.5 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                          hasUnsavedChanges
                            ? 'bg-amber-500 text-[#0b0d11] hover:bg-amber-400'
                            : 'border border-white/15 bg-white/[0.06] text-neutral-300 hover:text-white'
                        }`}
                      >
                        <Save className="h-3.5 w-3.5" />
                        {hasUnsavedChanges ? 'Сохранить' : 'Сохранено'}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* TAB 4: TRACKS & MODE */}
            {tab === 'tracks' && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="md:col-span-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {TRACK_CATALOG.map((t) => {
                    const isSelected = t.id === selectedTrackId;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onSelectTrack(t.id)}
                        className={`flex flex-col items-start rounded-sm border px-3 py-2 text-left transition-colors cursor-pointer ${
                          isSelected
                            ? 'border-amber-400 bg-amber-500/14 text-white'
                            : 'border-white/12 bg-white/[0.03] text-neutral-200 hover:border-white/30 hover:text-white'
                        }`}
                      >
                        <div className="flex w-full items-baseline justify-between gap-2">
                          <span className="font-display text-sm font-bold">{t.name}</span>
                          <span className={`text-[11px] tabular-nums ${isSelected ? 'text-amber-300 font-semibold' : 'text-emerald-400/90'}`}>
                            {isSelected ? 'Выбрано' : 'Доступно'}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-neutral-400 tabular-nums">
                          {t.region} · {(t.lengthMeters / 1000).toFixed(1)} км · +{t.elevationGain} м
                        </p>
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-col gap-1.5 border-t border-white/10 pt-2 md:border-l md:border-t-0 md:pl-3 md:pt-0">
                  {MODE_OPTIONS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      disabled={!m.live}
                      onClick={() => onSelectMode(m.id)}
                      className={`flex flex-col items-start rounded-sm border px-2.5 py-1.5 text-left transition-colors ${
                        m.live
                          ? selectedMode === m.id
                            ? 'border-amber-400 bg-amber-500/12 text-white cursor-pointer'
                            : 'border-white/10 text-neutral-200 hover:border-white/25 cursor-pointer'
                          : 'border-white/8 text-neutral-500 cursor-not-allowed'
                      }`}
                    >
                      <span className="text-xs font-semibold">{m.label}</span>
                      <span className="text-[11px] text-neutral-400">{m.meta}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
      {galleryOpen && (
        <CarGalleryModal
          activeVehicle={activeVehicle}
          activeCameraPreset={activeCameraPreset}
          onSelectVehicle={onSelectVehicle}
          onSelectCameraPreset={onSelectCameraPreset}
          onClose={() => setGalleryOpen(false)}
        />
      )}
    </div>
  );
}
