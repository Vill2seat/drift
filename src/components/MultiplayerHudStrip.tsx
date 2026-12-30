import { Play, Users, Wifi, WifiOff } from 'lucide-react';
import type { NetworkRoomSnapshot } from '../game/netcode/NetworkClient.ts';

interface MultiplayerHudStripProps {
  snapshot: NetworkRoomSnapshot;
  reconnecting: boolean;
  onStartRace: () => void;
  onLeaveRoom: () => void;
}

export function MultiplayerHudStrip({
  snapshot,
  reconnecting,
  onStartRace,
  onLeaveRoom,
}: MultiplayerHudStripProps) {
  const diag = snapshot.diagnostics;
  const isHost = snapshot.localSessionId === snapshot.hostSessionId;
  const canStart = isHost && snapshot.mode !== 'freeroam' && (snapshot.phase === 'waiting' || snapshot.phase === 'finished');

  return (
    <div className="pointer-events-none fixed right-4 top-4 z-20 flex flex-col items-end gap-2">
      {/* Compact network telemetry bar */}
      <div className="pointer-events-auto flex items-center gap-2 rounded-sm border border-white/15 bg-[#0b0e14]/88 px-3 py-1.5 text-[11px] tabular-nums text-neutral-200">
        {reconnecting ? (
          <span className="flex items-center gap-1 font-semibold text-red-400">
            <WifiOff className="h-3.5 w-3.5" />
            Переподключение...
          </span>
        ) : (
          <span className="flex items-center gap-1 text-emerald-400">
            <Wifi className="h-3.5 w-3.5" />
            {diag.rttMs} мс
          </span>
        )}
        <span className="text-neutral-500">·</span>
        <span className="text-neutral-300">±{diag.jitterMs}</span>
        <span className="text-neutral-500">·</span>
        <span className={diag.packetLossPct > 2 ? 'text-amber-300' : 'text-neutral-400'}>
          потери {diag.packetLossPct}%
        </span>
        <span className="text-neutral-500">·</span>
        <span className="font-mono font-bold text-amber-300">{snapshot.roomCode}</span>
        <button
          type="button"
          onClick={onLeaveRoom}
          className="ml-1 rounded-sm border border-white/15 px-2 py-0.5 text-[10px] text-neutral-300 hover:border-red-400/60 hover:text-red-200 cursor-pointer"
        >
          Выйти
        </button>
      </div>

      {/* Live authoritative leaderboard */}
      <div className="pointer-events-auto w-56 rounded-sm border border-white/12 bg-[#0b0e14]/85 p-2 text-[11px]">
        <div className="mb-1.5 flex items-center justify-between border-b border-white/10 pb-1 text-neutral-400">
          <span className="flex items-center gap-1 font-semibold text-neutral-200">
            <Users className="h-3 w-3 text-amber-400" />
            {snapshot.players.length}/{snapshot.maxPlayers}
          </span>
          <span className="tabular-nums">
            {snapshot.mode === 'freeroam'
              ? 'Свободно'
              : snapshot.phase === 'countdown'
                ? `Старт: ${snapshot.countdownSec}`
                : snapshot.phase === 'finished'
                  ? 'Финиш'
                  : `${Math.max(0, Math.round(snapshot.durationSec - snapshot.elapsedSec))}с`}
          </span>
        </div>

        <div className="space-y-1">
          {snapshot.players.map((p, idx) => (
            <div
              key={p.sessionId}
              className={`flex items-center justify-between gap-2 rounded-sm px-1.5 py-0.5 ${
                p.isLocal ? 'bg-amber-500/18 text-white' : 'text-neutral-300'
              }`}
            >
              <span className="truncate">
                <span className="mr-1 text-neutral-500 tabular-nums">{idx + 1}.</span>
                {p.displayName}
                {p.disconnected && <span className="ml-1 text-red-400">●</span>}
              </span>
              <span className="tabular-nums font-semibold text-amber-300 shrink-0">
                {(p.totalScore + Math.round(p.activeCombo * p.multiplier)).toLocaleString('ru-RU')}
              </span>
            </div>
          ))}
        </div>

        {canStart && (
          <button
            type="button"
            onClick={onStartRace}
            className="mt-2 flex w-full items-center justify-center gap-1 rounded-sm bg-amber-500 py-1.5 text-[11px] font-bold text-[#0b0d11] hover:bg-amber-400 cursor-pointer"
          >
            <Play className="h-3 w-3" />
            {snapshot.phase === 'finished' ? 'Реванш' : 'Начать заезд'}
          </button>
        )}
      </div>

      {/* Center countdown banner */}
      {snapshot.phase === 'countdown' && snapshot.countdownSec > 0 && (
        <div className="fixed left-1/2 top-28 -translate-x-1/2 rounded-sm border border-amber-400/50 bg-[#0b0e14]/90 px-8 py-4 text-center">
          <div className="font-display text-5xl font-bold text-amber-400 tabular-nums">
            {snapshot.countdownSec}
          </div>
        </div>
      )}
    </div>
  );
}
