import { SURFACE_LIST, type DiffOverrideMode, type PhysicsDiagnostics, type PhysicsSurfaceId, type PhysicsWorldMode } from '../shared/physics/index.ts';

interface PhysicsDiagnosticsPanelProps {
  diagnostics: PhysicsDiagnostics;
  worldMode: PhysicsWorldMode;
  activeSurface: PhysicsSurfaceId;
  diffOverride: DiffOverrideMode;
  onSelectSurface: (surfaceId: PhysicsSurfaceId) => void;
  onSelectDiffOverride: (override: DiffOverrideMode) => void;
  onLaunchScenario: (preset: 'standing' | 'rolling_80' | 'drift_entry') => void;
}

const DIFF_MODES: { id: DiffOverrideMode; label: string }[] = [
  { id: 'stock', label: 'Сток' },
  { id: 'open', label: 'Открытый' },
  { id: 'welded', label: 'Заварка' },
];

export function PhysicsDiagnosticsPanel({
  diagnostics: d,
  worldMode,
  activeSurface,
  diffOverride,
  onSelectSurface,
  onSelectDiffOverride,
  onLaunchScenario,
}: PhysicsDiagnosticsPanelProps) {
  const maxRefLoad = 6500;

  return (
    <div className="pointer-events-auto flex w-[264px] flex-col gap-2 rounded-sm border border-white/12 bg-[#0b0e14]/88 p-2.5 text-[11px] text-neutral-200">
      <div className="flex items-center justify-between border-b border-white/10 pb-1.5">
        <span className="font-display text-xs font-bold tracking-wide text-amber-300">
          Телеметрия физики
        </span>
        <span className="font-mono-tech text-[10px] text-neutral-400">
          120 Hz · {d.fuelCut ? 'ОТСЕЧКА' : d.effectiveDiffType}
        </span>
      </div>

      {/* Primary scalar diagnostics */}
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono-tech text-[10px] tabular-nums">
        <div className="flex justify-between">
          <span className="text-neutral-400">Скорость</span>
          <span className="text-white">{d.speedKmh} км/ч</span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-400">Занос β</span>
          <span className="text-white">{d.bodySlipAngleDeg.toFixed(1)}°</span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-400">G-прод/поп</span>
          <span className="text-white">{d.longG.toFixed(2)}/{d.latG.toFixed(2)}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-400">Увод П/З</span>
          <span className="text-amber-300">{d.frontSlipAngleDeg.toFixed(0)}°/{d.rearSlipAngleDeg.toFixed(0)}°</span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-400">Верт. vY</span>
          <span className="text-neutral-200">{d.bodyVertVelMs.toFixed(2)} м/с</span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-400">Ход/Крен</span>
          <span className="text-neutral-200">{d.heaveMm.toFixed(1)}мм/{d.rollDeg.toFixed(1)}°</span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-400">Slip R</span>
          <span className={Math.abs(d.avgRearSlipRatio) > 0.2 ? 'text-amber-300' : 'text-neutral-200'}>
            {d.avgRearSlipRatio.toFixed(2)}
          </span>
        </div>
        <div className="flex justify-between">
          <span className="text-neutral-400">Блок. LSD</span>
          <span className="text-neutral-200">{Math.round(d.diffLockRatio * 100)}%</span>
        </div>
      </div>

      {/* 4-wheel load, grip utilization, suspension travel, slip angle & slip ratio */}
      <div className="grid grid-cols-2 gap-1.5 border-t border-white/10 pt-2">
        {d.wheels.map((w) => {
          const loadPct = Math.max(4, Math.min(100, (w.loadN / maxRefLoad) * 100));
          const gripPct = Math.round(w.gripUtil * 100);
          const hot = w.slipIntensity > 0.25;
          return (
            <div key={w.id} className="rounded-sm border border-white/8 bg-white/[0.03] px-2 py-1">
              <div className="flex items-center justify-between font-mono-tech text-[10px] tabular-nums">
                <span className={hot ? 'font-bold text-amber-300' : 'text-neutral-300'}>{w.id}</span>
                <span className="text-neutral-300">{w.loadN} Н</span>
              </div>
              <div className="my-1 h-1 w-full bg-white/10">
                <div
                  className={`h-full ${hot ? 'bg-amber-400' : 'bg-cyan-400/80'}`}
                  style={{ width: `${loadPct}%` }}
                />
              </div>
              <div className="flex justify-between font-mono-tech text-[9px] text-neutral-400 tabular-nums">
                <span>α {w.slipAngleDeg.toFixed(0)}°</span>
                <span>κ {w.slipRatio.toFixed(2)}</span>
              </div>
              <div className="flex justify-between font-mono-tech text-[9px] text-neutral-400 tabular-nums">
                <span className={gripPct > 90 ? 'text-amber-300' : ''}>μ {gripPct}%</span>
                <span>{w.suspTravelMm >= 0 ? '+' : ''}{w.suspTravelMm.toFixed(0)}мм</span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Skidpad-only interactive testing controls */}
      {worldMode === 'skidpad' && (
        <div className="flex flex-col gap-2 border-t border-white/10 pt-2">
          <div>
            <div className="mb-1 text-[10px] text-neutral-400">Покрытие площадки</div>
            <div className="flex flex-wrap gap-1">
              {SURFACE_LIST.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onSelectSurface(s.id)}
                  className={`rounded-sm border px-1.5 py-0.5 text-[10px] cursor-pointer transition-colors ${
                    activeSurface === s.id
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/12 bg-white/[0.02] text-neutral-300 hover:border-white/30'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 text-[10px] text-neutral-400">Дифференциал (тест)</div>
            <div className="grid grid-cols-3 gap-1">
              {DIFF_MODES.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectDiffOverride(m.id)}
                  className={`rounded-sm border py-0.5 text-[10px] cursor-pointer transition-colors ${
                    diffOverride === m.id
                      ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                      : 'border-white/12 bg-white/[0.02] text-neutral-300 hover:border-white/30'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div className="mb-1 text-[10px] text-neutral-400">Сценарий</div>
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => onLaunchScenario('standing')}
                className="rounded-sm border border-white/14 bg-white/[0.04] py-0.5 text-[10px] text-neutral-200 hover:border-amber-400/60 cursor-pointer"
              >
                С места
              </button>
              <button
                type="button"
                onClick={() => onLaunchScenario('rolling_80')}
                className="rounded-sm border border-white/14 bg-white/[0.04] py-0.5 text-[10px] text-neutral-200 hover:border-amber-400/60 cursor-pointer"
              >
                80 км/ч
              </button>
              <button
                type="button"
                onClick={() => onLaunchScenario('drift_entry')}
                className="rounded-sm border border-white/14 bg-white/[0.04] py-0.5 text-[10px] text-neutral-200 hover:border-amber-400/60 cursor-pointer"
              >
                Дуга
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
