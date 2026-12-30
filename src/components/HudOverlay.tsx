import { Activity, Camera, Flag, Home, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { useState } from 'react';
import { SURFACE_CATALOG, type DiffOverrideMode, type PhysicsSurfaceId, type PhysicsWorldMode } from '../shared/physics/index.ts';
import type { HudTelemetry } from '../shared/types.ts';
import type { VehicleInput } from '../game/VehicleController.ts';
import { PhysicsDiagnosticsPanel } from './PhysicsDiagnosticsPanel.tsx';

interface HudOverlayProps {
  telemetry: HudTelemetry;
  worldMode: PhysicsWorldMode;
  activeSurface: PhysicsSurfaceId;
  diffOverride: DiffOverrideMode;
  muted: boolean;
  isMultiplayer?: boolean;
  onToggleMute: () => void;
  onCycleCamera: () => void;
  onRestart: () => void;
  onFinish: () => void;
  onExitGarage: () => void;
  onTouchInput: (partial: Partial<VehicleInput>) => void;
  onSelectSurface: (surfaceId: PhysicsSurfaceId) => void;
  onSelectDiffOverride: (override: DiffOverrideMode) => void;
  onLaunchScenario: (preset: 'standing' | 'rolling_80' | 'drift_entry') => void;
}

const CAMERA_LABELS: Record<HudTelemetry['cameraMode'], string> = {
  chase: 'Дальняя',
  close: 'Близкая',
  hood: 'Капот',
  cockpit: 'Салон',
};

export function HudOverlay({
  telemetry,
  worldMode,
  activeSurface,
  diffOverride,
  muted,
  isMultiplayer = false,
  onToggleMute,
  onCycleCamera,
  onRestart,
  onFinish,
  onExitGarage,
  onTouchInput,
  onSelectSurface,
  onSelectDiffOverride,
  onLaunchScenario,
}: HudOverlayProps) {
  const [showHints, setShowHints] = useState(true);
  const [showDiag, setShowDiag] = useState(worldMode === 'skidpad');
  const sc = telemetry.score;
  const rpmPct = Math.min(100, Math.max(0, (telemetry.rpm / telemetry.maxRpm) * 100));
  const comboPct = sc.comboWindow > 0 ? Math.min(100, (sc.comboTimer / sc.comboWindow) * 100) : 0;
  const surfLabel = SURFACE_CATALOG[telemetry.surfaceId ?? activeSurface].label;

  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-4">
      {/* Top row */}
      <div className="flex items-start justify-between gap-4">
        {/* Top-left compact action bar */}
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-sm border border-white/12 bg-[#0b0e14]/82 p-1">
          <button
            type="button"
            onClick={onExitGarage}
            title="В гараж"
            className="flex h-8 w-8 items-center justify-center rounded-sm text-neutral-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Home className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onRestart}
            title="Рестарт (R)"
            className="flex h-8 w-8 items-center justify-center rounded-sm text-neutral-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onCycleCamera}
            title={`Камера: ${CAMERA_LABELS[telemetry.cameraMode]} (C)`}
            className="flex h-8 items-center gap-1 rounded-sm px-2 text-xs text-neutral-200 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <Camera className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{CAMERA_LABELS[telemetry.cameraMode]}</span>
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title="Звук (M)"
            className="flex h-8 w-8 items-center justify-center rounded-sm text-neutral-300 transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
          >
            {muted ? <VolumeX className="h-4 w-4 text-neutral-500" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => setShowDiag((v) => !v)}
            title="Телеметрия физики"
            className={`flex h-8 items-center gap-1 rounded-sm px-2 text-xs transition-colors cursor-pointer ${
              showDiag ? 'bg-amber-500/20 text-amber-300' : 'text-neutral-200 hover:bg-white/10 hover:text-white'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Телеметрия</span>
          </button>
          {worldMode === 'track' && (
            <button
              type="button"
              onClick={onFinish}
              title="Завершить заезд"
              className="flex h-8 items-center gap-1 rounded-sm border-l border-white/10 pl-2.5 pr-2 text-xs font-medium text-amber-300 transition-colors hover:bg-white/10 hover:text-amber-200 cursor-pointer"
            >
              <Flag className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Финиш</span>
            </button>
          )}
        </div>

        {/* Top-center Live Drift Score Banner or Skidpad header */}
        <div className="flex flex-col items-center text-center min-w-[200px]">
          {worldMode === 'skidpad' ? (
            <div className="rounded-sm border border-amber-400/35 bg-[#0b0e14]/82 px-3.5 py-1 text-xs font-semibold tracking-wide text-amber-300">
              ТЕСТОВЫЙ ПОЛИГОН · {surfLabel.toUpperCase()}
            </div>
          ) : (
            <>
              {telemetry.wrongWay && (
                <div className="mb-1.5 rounded-sm bg-red-600/90 px-3 py-1 font-display text-sm font-bold tracking-wider text-white">
                  ПРОТИВ ДВИЖЕНИЯ
                </div>
              )}

              {sc.currentZoneName && (
                <div className="mb-1 text-[11px] font-semibold tracking-wider text-amber-300 bg-[#0b0e14]/75 px-2.5 py-0.5 border border-amber-400/35">
                  ЗОНА ДРИФТА · {sc.currentZoneName}
                </div>
              )}
            </>
          )}

          {sc.activeComboScore > 0 ? (
            <div className="rounded-sm border border-amber-400/45 bg-[#0b0e14]/84 px-4 py-1.5">
              <div className="flex items-baseline justify-center gap-2">
                <span className="font-display text-3xl font-bold leading-none text-white tabular-nums">
                  {sc.activeComboScore.toLocaleString('ru-RU')}
                </span>
                <span className="font-display text-lg font-bold text-amber-400">
                  ×{sc.multiplier}
                </span>
              </div>
              <div className="mt-1 flex items-center justify-center gap-3 text-[11px] text-neutral-300 tabular-nums">
                <span>{Math.round(sc.currentAngleDeg)}°</span>
                <span aria-hidden="true">·</span>
                <span>{telemetry.speedKmh} км/ч</span>
              </div>
              <div className="mt-1.5 h-1 w-full bg-white/15">
                <div
                  className="h-full bg-amber-400 transition-[width] duration-75"
                  style={{ width: `${sc.isDrifting ? 100 : comboPct}%` }}
                />
              </div>
            </div>
          ) : null}

          {/* Floating event feed */}
          {sc.events.length > 0 && (
            <div className="mt-1.5 flex flex-col items-center gap-0.5">
              {sc.events.slice(-2).map((ev) => (
                <span
                  key={ev.id}
                  className={`font-display text-xs font-bold tracking-wide px-2 py-0.5 bg-[#0b0e14]/75 ${
                    ev.tone === 'amber'
                      ? 'text-amber-300'
                      : ev.tone === 'emerald'
                        ? 'text-emerald-300'
                        : ev.tone === 'cyan'
                          ? 'text-cyan-300'
                          : 'text-red-400'
                  }`}
                >
                  {ev.label}
                  {ev.bonus > 0 ? ` +${ev.bonus}` : ''}
                </span>
              ))}
            </div>
          )}
        </div>

        {/* Top-right Total Score & Track Progress (hidden in skidpad & multiplayer where MultiplayerHudStrip occupies top-right) */}
        {worldMode === 'track' && !isMultiplayer ? (
          <div className="rounded-sm border border-white/12 bg-[#0b0e14]/82 px-3.5 py-2 text-right min-w-[164px]">
            <div className="text-[11px] text-neutral-400">Очки заезда</div>
            <div className="font-display text-2xl font-bold leading-tight text-white tabular-nums">
              {sc.totalScore.toLocaleString('ru-RU')}
            </div>
            <div className="mt-1.5 h-1.5 w-full bg-white/12 overflow-hidden">
              <div
                className="h-full bg-amber-400"
                style={{ width: `${Math.round(telemetry.progress * 100)}%` }}
              />
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-neutral-300 tabular-nums">
              <span>{telemetry.distanceMeters} м</span>
              <span>{(telemetry.trackLengthMeters / 1000).toFixed(1)} км</span>
            </div>
          </div>
        ) : (
          <div className="min-w-[120px]" />
        )}
      </div>

      {/* Left-edge collapsible Physics Diagnostics Panel */}
      {showDiag && telemetry.diagnostics && (
        <div className="my-auto hidden md:block">
          <PhysicsDiagnosticsPanel
            diagnostics={telemetry.diagnostics}
            worldMode={worldMode}
            activeSurface={activeSurface}
            diffOverride={diffOverride}
            onSelectSurface={onSelectSurface}
            onSelectDiffOverride={onSelectDiffOverride}
            onLaunchScenario={onLaunchScenario}
          />
        </div>
      )}

      {/* Bottom row */}
      <div className="flex items-end justify-between gap-4">
        {/* Bottom-left touch steer controls on small viewports, quiet spacer on desktop */}
        <div className="pointer-events-auto flex md:hidden items-center gap-2">
          <button
            type="button"
            onPointerDown={() => onTouchInput({ steer: -1 })}
            onPointerUp={() => onTouchInput({ steer: 0 })}
            onPointerCancel={() => onTouchInput({ steer: 0 })}
            onPointerLeave={() => onTouchInput({ steer: 0 })}
            className="h-14 w-14 rounded-sm border border-white/20 bg-[#0b0e14]/80 font-display text-lg font-bold text-white active:bg-amber-500 active:text-black"
          >
            ◀
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput({ steer: 1 })}
            onPointerUp={() => onTouchInput({ steer: 0 })}
            onPointerCancel={() => onTouchInput({ steer: 0 })}
            onPointerLeave={() => onTouchInput({ steer: 0 })}
            className="h-14 w-14 rounded-sm border border-white/20 bg-[#0b0e14]/80 font-display text-lg font-bold text-white active:bg-amber-500 active:text-black"
          >
            ▶
          </button>
        </div>

        <div className="hidden md:flex flex-col items-start">
          {showHints ? (
            <button
              type="button"
              onClick={() => setShowHints(false)}
              className="pointer-events-auto rounded-sm border border-white/10 bg-[#0b0e14]/76 px-3 py-1.5 text-[11px] text-neutral-300 hover:text-white cursor-pointer"
            >
              WASD / Стрелки — руль и газ · Space — ручник · C — камера · R — старт · T — на дорогу · Скрыть
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowHints(true)}
              className="pointer-events-auto rounded-sm border border-white/10 bg-[#0b0e14]/72 px-2.5 py-1 text-[11px] text-neutral-400 hover:text-white cursor-pointer"
            >
              Подсказки
            </button>
          )}
        </div>

        {/* Mobile pedals */}
        <div className="pointer-events-auto flex md:hidden items-center gap-2">
          <button
            type="button"
            onPointerDown={() => onTouchInput({ handbrake: true })}
            onPointerUp={() => onTouchInput({ handbrake: false })}
            onPointerCancel={() => onTouchInput({ handbrake: false })}
            onPointerLeave={() => onTouchInput({ handbrake: false })}
            className="h-12 px-3 rounded-sm border border-amber-400/40 bg-[#0b0e14]/85 text-xs font-bold text-amber-300 active:bg-amber-500 active:text-black"
          >
            РУЧН
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput({ brake: 1 })}
            onPointerUp={() => onTouchInput({ brake: 0 })}
            onPointerCancel={() => onTouchInput({ brake: 0 })}
            onPointerLeave={() => onTouchInput({ brake: 0 })}
            className="h-14 w-12 rounded-sm border border-red-400/40 bg-[#0b0e14]/85 text-xs font-bold text-red-300 active:bg-red-500 active:text-white"
          >
            ТОРМ
          </button>
          <button
            type="button"
            onPointerDown={() => onTouchInput({ throttle: 1 })}
            onPointerUp={() => onTouchInput({ throttle: 0 })}
            onPointerCancel={() => onTouchInput({ throttle: 0 })}
            onPointerLeave={() => onTouchInput({ throttle: 0 })}
            className="h-16 w-14 rounded-sm border border-emerald-400/40 bg-[#0b0e14]/85 text-xs font-bold text-emerald-300 active:bg-emerald-500 active:text-black"
          >
            ГАЗ
          </button>
        </div>

        {/* Bottom-right PS2 Motorsport Speedometer Cluster */}
        <div className="hidden md:flex flex-col rounded-sm border border-white/12 bg-[#0b0e14]/86 px-4 py-2.5 min-w-[210px]">
          <div className="flex items-end justify-between gap-4">
            <div className="flex items-baseline gap-1.5">
              <span className="font-display text-4xl font-bold leading-none text-white tabular-nums">
                {telemetry.speedKmh}
              </span>
              <span className="text-[11px] font-medium text-neutral-400">км/ч</span>
            </div>
            <div className="flex flex-col items-end">
              <span className="text-[10px] text-neutral-400">Передача</span>
              <span className="font-display text-2xl font-bold leading-none text-amber-400">
                {telemetry.gear === -1 ? 'R' : telemetry.gear}
              </span>
            </div>
          </div>

          {/* Segmented LED tachometer */}
          <div className="mt-2.5 flex items-center gap-[3px]">
            {Array.from({ length: 18 }).map((_, idx) => {
              const threshold = ((idx + 1) / 18) * 100;
              const lit = rpmPct >= threshold;
              const color = idx >= 15 ? 'bg-red-500' : idx >= 12 ? 'bg-amber-400' : 'bg-emerald-400';
              return (
                <div
                  key={idx}
                  className={`h-2 flex-1 ${lit ? color : 'bg-white/10'}`}
                />
              );
            })}
          </div>

          <div className="mt-1.5 flex items-center justify-between text-[11px] text-neutral-400 tabular-nums">
            <span>{telemetry.rpm} об/мин</span>
            <span className={telemetry.surfaceId && telemetry.surfaceId !== 'asphalt' ? 'text-amber-300 font-semibold' : telemetry.handbrake ? 'text-red-400 font-semibold' : ''}>
              {telemetry.handbrake ? 'РУЧНИК' : telemetry.surfaceId && telemetry.surfaceId !== 'asphalt' ? surfLabel.toUpperCase() : `УГОЛ ${Math.abs(telemetry.slipAngleDeg)}°`}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
