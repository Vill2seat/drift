import { Plus, RefreshCw, Users, Wifi, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { RoomListing, RoomMode } from '../shared/multiplayer/protocol.ts';
import { TRACK_CATALOG } from '../shared/tracks/chuyskyTract.ts';

interface MultiplayerModalProps {
  selectedTrackId: string;
  initialMode?: RoomMode;
  vehicleName: string;
  onQuickMatch: (opts: { displayName: string; mode: RoomMode; maxPlayers: number; trackId: string }) => Promise<void>;
  onCreateRoom: (opts: { displayName: string; mode: RoomMode; maxPlayers: number; trackId: string; isPrivate: boolean }) => Promise<void>;
  onJoinRoom: (roomId: string, displayName: string) => Promise<void>;
  onFetchRooms: () => Promise<RoomListing[]>;
  onClose: () => void;
}

const MODE_LABELS: Record<RoomMode, string> = {
  freeroam: 'Свободная езда',
  drift_battle: 'Drift Battle',
  tandem_drift: 'Tandem Drift',
};

const NICKNAME_STORAGE_KEY = 'sdo_mp_nickname_v1';

export function MultiplayerModal({
  selectedTrackId,
  initialMode = 'freeroam',
  vehicleName,
  onQuickMatch,
  onCreateRoom,
  onJoinRoom,
  onFetchRooms,
  onClose,
}: MultiplayerModalProps) {
  const [displayName, setDisplayName] = useState(() => {
    try {
      const saved = window.localStorage.getItem(NICKNAME_STORAGE_KEY);
      return saved && saved.trim() ? saved.trim().slice(0, 18) : 'Пилот';
    } catch {
      return 'Пилот';
    }
  });
  const [mode, setMode] = useState<RoomMode>(initialMode);
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [trackId, setTrackId] = useState(selectedTrackId);
  const [isPrivate, setIsPrivate] = useState(false);
  const [rooms, setRooms] = useState<RoomListing[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refreshRooms = useCallback(async () => {
    try {
      const list = await onFetchRooms();
      setRooms(list);
    } catch {
      setRooms([]);
    }
  }, [onFetchRooms]);

  useEffect(() => {
    void refreshRooms();
    const id = window.setInterval(() => void refreshRooms(), 4000);
    return () => clearInterval(id);
  }, [refreshRooms]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const updateNickname = (val: string) => {
    setDisplayName(val);
    try {
      window.localStorage.setItem(NICKNAME_STORAGE_KEY, val.slice(0, 18));
    } catch {
      // ignore storage quota errors
    }
  };

  const handleAction = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Не удалось подключиться к комнате.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-30 flex items-center justify-center bg-black/74 p-4">
      <div className="w-full max-w-2xl rounded-sm border border-white/15 bg-[#0f131b] p-5 text-neutral-100 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 border-b border-white/10 pb-3">
          <div>
            <h2 className="font-display flex items-center gap-2 text-xl font-bold text-white">
              <Users className="h-5 w-5 text-amber-400" />
              Онлайн-лобби (Colyseus 0.18)
            </h2>
            <p className="mt-0.5 text-xs text-neutral-400">
              Автомобиль: {vehicleName} · Серверная физика 60 Гц · До 8 игроков в комнате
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

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-xs text-neutral-400">
            Имя пилота
            <input
              type="text"
              maxLength={18}
              value={displayName}
              onChange={(e) => updateNickname(e.target.value)}
              className="mt-1 w-full rounded-sm border border-white/15 bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            />
          </label>
          <label className="block text-xs text-neutral-400">
            Трасса
            <select
              value={trackId}
              onChange={(e) => setTrackId(e.target.value)}
              className="mt-1 w-full rounded-sm border border-white/15 bg-[#0b0e14] px-3 py-2 text-sm text-white focus:border-amber-400 focus:outline-none"
            >
              {TRACK_CATALOG.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({(t.lengthMeters / 1000).toFixed(1)} км)
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <span className="text-xs text-neutral-400">Режим заезда</span>
            <div className="mt-1 grid grid-cols-3 gap-1.5">
              {(['freeroam', 'drift_battle', 'tandem_drift'] as RoomMode[]).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMode(m)}
                  className={`rounded-sm border px-2 py-2 text-[11px] font-semibold transition-colors cursor-pointer ${
                    mode === m
                      ? 'border-amber-400 bg-amber-500/18 text-amber-200'
                      : 'border-white/12 bg-white/[0.03] text-neutral-300 hover:border-white/30'
                  }`}
                >
                  {MODE_LABELS[m]}
                </button>
              ))}
            </div>
          </div>
          <div>
            <span className="text-xs text-neutral-400">Макс. игроков</span>
            <div className="mt-1 grid grid-cols-4 gap-1.5">
              {[2, 4, 6, 8].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setMaxPlayers(n)}
                  className={`rounded-sm border py-2 text-xs font-bold tabular-nums transition-colors cursor-pointer ${
                    maxPlayers === n
                      ? 'border-amber-400 bg-amber-500/18 text-amber-200'
                      : 'border-white/12 bg-white/[0.03] text-neutral-300 hover:border-white/30'
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 text-xs text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={isPrivate}
              onChange={(e) => setIsPrivate(e.target.checked)}
              className="accent-amber-500"
            />
            Приватная комната
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleAction(() => onCreateRoom({ displayName, mode, maxPlayers, trackId, isPrivate }))
              }
              className="flex items-center gap-1.5 rounded-sm border border-white/20 bg-white/[0.05] px-3.5 py-2 text-xs font-semibold text-white hover:border-amber-400/60 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Создать комнату
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void handleAction(() => onQuickMatch({ displayName, mode, maxPlayers, trackId }))
              }
              className="flex items-center gap-1.5 rounded-sm bg-amber-500 px-4 py-2 text-xs font-bold text-[#0b0d11] hover:bg-amber-400 disabled:opacity-50 cursor-pointer"
            >
              <Wifi className="h-3.5 w-3.5" />
              {busy ? 'Подключение...' : 'Быстрый матч'}
            </button>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-sm border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs text-red-200">
            {error}
          </p>
        )}

        {/* Open rooms browser */}
        <div className="mt-5 border-t border-white/10 pt-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-neutral-300">Открытые комнаты ({rooms.length})</span>
            <button
              type="button"
              onClick={() => void refreshRooms()}
              className="flex items-center gap-1 text-[11px] text-neutral-400 hover:text-amber-300 cursor-pointer"
            >
              <RefreshCw className="h-3 w-3" />
              Обновить
            </button>
          </div>
          {rooms.length === 0 ? (
            <p className="rounded-sm border border-white/8 bg-[#0b0e14] px-3 py-4 text-center text-xs text-neutral-500">
              Активных открытых комнат пока нет — создайте новую или нажмите «Быстрый матч».
            </p>
          ) : (
            <div className="space-y-1.5">
              {rooms.map((r) => (
                <div
                  key={r.roomId}
                  className="flex items-center justify-between gap-3 rounded-sm border border-white/10 bg-[#0b0e14] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono font-bold text-amber-300">{r.roomCode}</span>
                    <span className="text-neutral-200">{MODE_LABELS[r.mode]}</span>
                    <span className="text-neutral-500">{TRACK_CATALOG.find((t) => t.id === r.trackId)?.name ?? r.trackId}</span>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span className="tabular-nums text-neutral-300">
                      {r.clients}/{r.maxClients}
                    </span>
                    <button
                      type="button"
                      disabled={busy || r.clients >= r.maxClients}
                      onClick={() => void handleAction(() => onJoinRoom(r.roomId, displayName))}
                      className="rounded-sm bg-amber-500/90 px-2.5 py-1 text-[11px] font-bold text-[#0b0d11] hover:bg-amber-400 disabled:opacity-40 cursor-pointer"
                    >
                      Войти
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
