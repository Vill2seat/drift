import { RotateCcw, Home } from 'lucide-react';
import type { RunSummary } from '../shared/types.ts';

interface SummaryModalProps {
  summary: RunSummary;
  bestScore: number;
  onRestart: () => void;
  onExitGarage: () => void;
}

export function SummaryModal({ summary, bestScore, onRestart, onExitGarage }: SummaryModalProps) {
  const rankColor =
    summary.rank === 'S'
      ? 'text-amber-300 border-amber-400'
      : summary.rank === 'A'
        ? 'text-emerald-300 border-emerald-400'
        : summary.rank === 'B'
          ? 'text-cyan-300 border-cyan-400'
          : 'text-neutral-200 border-white/25';

  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/68 p-4">
      <div className="w-full max-w-lg rounded-sm border border-white/15 bg-[#0f131b] p-6 text-neutral-100">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <p className="text-xs text-neutral-400">
              {summary.trackName} · {summary.vehicleName}
            </p>
            <h2 className="font-display mt-1 text-2xl font-bold text-white">
              {summary.completed ? 'Финиш заезда' : 'Заезд завершён'}
            </h2>
          </div>
          <div className={`flex h-14 w-14 items-center justify-center rounded-sm border-2 font-display text-3xl font-bold ${rankColor}`}>
            {summary.rank}
          </div>
        </div>

        <div className="mt-4 flex items-baseline justify-between">
          <span className="text-sm text-neutral-400">Итоговые очки</span>
          <span className="font-display text-4xl font-bold text-amber-400 tabular-nums">
            {summary.totalScore.toLocaleString('ru-RU')}
          </span>
        </div>
        {summary.totalScore >= bestScore && summary.totalScore > 0 && (
          <p className="mt-1 text-right text-xs text-emerald-300">Новый личный рекорд</p>
        )}

        <table className="mt-4 w-full text-sm tabular-nums divide-y divide-white/8 border-y border-white/10">
          <tbody>
            <tr>
              <td className="py-2 text-neutral-400">Лучшая серия</td>
              <td className="py-2 text-right font-semibold text-white">{summary.bestCombo.toLocaleString('ru-RU')}</td>
            </tr>
            <tr>
              <td className="py-2 text-neutral-400">Макс. угол заноса</td>
              <td className="py-2 text-right font-semibold text-white">{summary.maxAngleDeg}°</td>
            </tr>
            <tr>
              <td className="py-2 text-neutral-400">Макс. скорость</td>
              <td className="py-2 text-right font-semibold text-white">{summary.maxSpeedKmh} км/ч</td>
            </tr>
            <tr>
              <td className="py-2 text-neutral-400">Перекладки</td>
              <td className="py-2 text-right font-semibold text-white">{summary.transitions}</td>
            </tr>
            <tr>
              <td className="py-2 text-neutral-400">Касания ограждения</td>
              <td className="py-2 text-right font-semibold text-white">{summary.wallHits}</td>
            </tr>
            <tr>
              <td className="py-2 text-neutral-400">Чистота траектории</td>
              <td className="py-2 text-right font-semibold text-white">{summary.cleanRatePercent}%</td>
            </tr>
            <tr>
              <td className="py-2 text-neutral-400">Время</td>
              <td className="py-2 text-right font-semibold text-white">{summary.runTimeSeconds.toFixed(1)} с</td>
            </tr>
          </tbody>
        </table>

        <div className="mt-5 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onExitGarage}
            className="flex items-center gap-1.5 rounded-sm border border-white/15 px-4 py-2 text-xs font-semibold text-neutral-200 hover:border-white/35 cursor-pointer"
          >
            <Home className="h-3.5 w-3.5" />
            В гараж
          </button>
          <button
            type="button"
            onClick={onRestart}
            className="flex items-center gap-1.5 rounded-sm bg-amber-500 px-5 py-2 text-xs font-bold text-[#0b0d11] hover:bg-amber-400 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Повторить заезд
          </button>
        </div>
      </div>
    </div>
  );
}
