import { useEffect, useRef, useState } from 'react';
import { GarageOverlay } from './components/GarageOverlay.tsx';
import { HudOverlay } from './components/HudOverlay.tsx';
import { MultiplayerHudStrip } from './components/MultiplayerHudStrip.tsx';
import { MultiplayerModal } from './components/MultiplayerModal.tsx';
import { SummaryModal } from './components/SummaryModal.tsx';
import { TrackBuilderModal } from './components/TrackBuilderModal.tsx';
import { DriftEngine } from './game/DriftEngine.ts';
import { NetworkClient, type NetworkRoomSnapshot } from './game/netcode/NetworkClient.ts';
import type { RoomMode } from './shared/multiplayer/protocol.ts';
import {
  loadGraphicsQuality,
  saveGraphicsQuality,
  type GarageCameraPreset,
  type GraphicsQuality,
} from './game/graphicsSettings.ts';
import type { VehicleInput } from './game/VehicleController.ts';
import type { DiffOverrideMode, PhysicsSurfaceId, PhysicsWorldMode } from './shared/physics/index.ts';
import { getTrackDataById } from './shared/tracks/allTracks.ts';
import { getChuyskyTrack } from './shared/tracks/chuyskyTract.ts';
import type {
  GameModeId,
  GameScreen,
  HudTelemetry,
  RunSummary,
} from './shared/types.ts';
import {
  getFactoryDefaultSetup,
  getVehicleConfigById,
  isSetupEqual,
  MVP_VEHICLES,
  validateAndClampSetup,
  type FactorySetupValues,
  type VehicleConfig,
} from './shared/vehicles/index.ts';

const LEGACY_BEST_SCORE_KEY = 'sdo_best_score_chuysky_v1';
const BEST_SCORES_KEY = 'sdo_best_scores_v2';
const GARAGE_STORAGE_KEY = 'sdo_vehicle_garage_v1';

function loadBestScores(): Record<string, number> {
  const result: Record<string, number> = {};
  try {
    const raw = window.localStorage.getItem(BEST_SCORES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      for (const [k, v] of Object.entries(parsed)) {
        const n = Number(v);
        if (Number.isFinite(n) && n > 0) result[k] = Math.round(n);
      }
    }
    const legacy = window.localStorage.getItem(LEGACY_BEST_SCORE_KEY);
    if (legacy) {
      const n = Math.max(0, Number(legacy) || 0);
      if (n > (result.chuysky_tract ?? 0)) {
        result.chuysky_tract = Math.round(n);
      }
    }
  } catch {
    // ignore storage errors
  }
  return result;
}

function persistBestScores(scores: Record<string, number>): void {
  try {
    window.localStorage.setItem(BEST_SCORES_KEY, JSON.stringify(scores));
  } catch {
    // ignore storage quota errors
  }
}

interface PersistedGarageState {
  selectedVehicleId: string;
  paintsByCar: Record<string, string>;
  setupsByCar: Record<string, FactorySetupValues>;
}

function loadGarageState(): PersistedGarageState {
  try {
    const raw = window.localStorage.getItem(GARAGE_STORAGE_KEY);
    if (!raw) {
      return {
        selectedVehicleId: MVP_VEHICLES[0].id,
        paintsByCar: {},
        setupsByCar: {},
      };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedGarageState>;
    const candidate = typeof parsed.selectedVehicleId === 'string'
      ? getVehicleConfigById(parsed.selectedVehicleId)
      : MVP_VEHICLES[0];
    const safeCar = candidate.playable ? candidate : MVP_VEHICLES[0];

    const sanitizedSetups: Record<string, FactorySetupValues> = {};
    if (parsed.setupsByCar && typeof parsed.setupsByCar === 'object') {
      for (const [id, rawSetup] of Object.entries(parsed.setupsByCar)) {
        const spec = getVehicleConfigById(id);
        if (spec.id === id) {
          sanitizedSetups[id] = validateAndClampSetup(spec, rawSetup);
        }
      }
    }

    const paintsByCar: Record<string, string> = {};
    if (parsed.paintsByCar && typeof parsed.paintsByCar === 'object') {
      for (const [id, hex] of Object.entries(parsed.paintsByCar)) {
        if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex)) {
          paintsByCar[id] = hex;
        }
      }
    }

    return {
      selectedVehicleId: safeCar.id,
      paintsByCar,
      setupsByCar: sanitizedSetups,
    };
  } catch {
    return {
      selectedVehicleId: MVP_VEHICLES[0].id,
      paintsByCar: {},
      setupsByCar: {},
    };
  }
}

function persistGarageState(state: PersistedGarageState): void {
  try {
    window.localStorage.setItem(GARAGE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

const INITIAL_TELEMETRY: HudTelemetry = {
  speedKmh: 0,
  rpm: 900,
  maxRpm: MVP_VEHICLES[0].engine.redlineRpm,
  gear: 1,
  steeringNorm: 0,
  throttle: 0,
  brake: 0,
  handbrake: false,
  slipAngleDeg: 0,
  surface: 'asphalt',
  progress: 0,
  distanceMeters: 0,
  trackLengthMeters: Math.round(getChuyskyTrack().totalLength),
  wrongWay: false,
  cameraMode: 'chase',
  score: {
    totalScore: 0,
    activeComboScore: 0,
    multiplier: 1,
    isDrifting: false,
    comboTimer: 0,
    comboWindow: 1.25,
    activeDuration: 0,
    currentAngleDeg: 0,
    currentZoneId: null,
    currentZoneName: null,
    lastDirection: 0,
    transitionCount: 0,
    maxAngleDeg: 0,
    maxSpeedKmh: 0,
    bestCombo: 0,
    wallHits: 0,
    offRoadSeconds: 0,
    cleanSeconds: 0,
    totalRunSeconds: 0,
    events: [],
  },
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<DriftEngine | null>(null);

  const initialGarageRef = useRef<PersistedGarageState | null>(null);
  if (initialGarageRef.current === null) {
    initialGarageRef.current = loadGarageState();
  }
  const initialGarage = initialGarageRef.current;
  const initialVehicle = getVehicleConfigById(initialGarage.selectedVehicleId);
  const initialPaint = initialGarage.paintsByCar[initialVehicle.id] ?? initialVehicle.defaultColor;
  const initialSetup = validateAndClampSetup(
    initialVehicle,
    initialGarage.setupsByCar[initialVehicle.id],
  );

  const [screen, setScreen] = useState<GameScreen>('garage');
  const [worldMode, setWorldMode] = useState<PhysicsWorldMode>('track');
  const [activeSurface, setActiveSurface] = useState<PhysicsSurfaceId>('asphalt');
  const [diffOverride, setDiffOverride] = useState<DiffOverrideMode>('stock');
  const [garageStore, setGarageStore] = useState<PersistedGarageState>(initialGarage);
  const [activeVehicle, setActiveVehicle] = useState<VehicleConfig>(initialVehicle);
  const [paintColor, setPaintColor] = useState<string>(initialPaint);
  const [setup, setSetup] = useState<FactorySetupValues>(initialSetup);
  const [hoodOpen, setHoodOpen] = useState(false);
  const [doorsOpen, setDoorsOpen] = useState(false);
  const [trunkOpen, setTrunkOpen] = useState(false);
  const [headlightsOn, setHeadlightsOn] = useState(true);
  const [turnSignal, setTurnSignal] = useState<'off' | 'left' | 'right' | 'hazard'>('off');
  const [wipersOn, setWipersOn] = useState(false);
  const [selectedMode, setSelectedMode] = useState<GameModeId>('solo');
  const [selectedTrackId, setSelectedTrackId] = useState<string>('chuysky_tract');
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(() => loadGraphicsQuality());
  const [activeCameraPreset, setActiveCameraPreset] = useState<GarageCameraPreset>('hero');
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [trackBuilderOpen, setTrackBuilderOpen] = useState(false);
  const [mpModalOpen, setMpModalOpen] = useState(false);
  const [mpInitialMode, setMpInitialMode] = useState<RoomMode>('freeroam');
  const [mpSnapshot, setMpSnapshot] = useState<NetworkRoomSnapshot | null>(null);
  const [mpReconnecting, setMpReconnecting] = useState(false);
  const mpClientRef = useRef<NetworkClient | null>(null);
  const [muted, setMuted] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [bestScores, setBestScores] = useState<Record<string, number>>(() => loadBestScores());
  const bestScore = bestScores[selectedTrackId] ?? 0;

  const savedSetup = validateAndClampSetup(
    activeVehicle,
    garageStore.setupsByCar[activeVehicle.id],
  );
  const hasUnsavedChanges = !isSetupEqual(setup, savedSetup);

  // Mount Three.js engine once inside isolated ref container
  useEffect(() => {
    const el = mountRef.current;
    if (!el) return;

    const engine = new DriftEngine(
      el,
      initialVehicle,
      initialPaint,
      initialSetup,
      selectedTrackId,
      graphicsQuality,
      {
        onTelemetry: (data) => {
          setTelemetry(data);
        },
        onRunFinished: (runSummary) => {
          setSummary(runSummary);
          setScreen('summary');
          setBestScores((prev) => {
            const key = runSummary.trackId || 'chuysky_tract';
            const nextVal = Math.max(prev[key] ?? 0, runSummary.totalScore);
            if (nextVal === (prev[key] ?? 0)) return prev;
            const next = { ...prev, [key]: nextVal };
            persistBestScores(next);
            return next;
          });
        },
        onContextLost: () => {
          setContextLost(true);
        },
        onContextRestored: () => {
          setContextLost(false);
        },
      },
    );
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectVehicle = (spec: VehicleConfig) => {
    const nextPaint = garageStore.paintsByCar[spec.id] ?? spec.defaultColor;
    const nextSetup = validateAndClampSetup(spec, garageStore.setupsByCar[spec.id]);
    const nextStore: PersistedGarageState = {
      ...garageStore,
      selectedVehicleId: spec.id,
    };

    setActiveVehicle(spec);
    setPaintColor(nextPaint);
    setSetup(nextSetup);
    setGarageStore(nextStore);
    persistGarageState(nextStore);

    engineRef.current?.setVehicle(spec, nextPaint, nextSetup);
  };

  const handleSelectColor = (hex: string) => {
    setPaintColor(hex);
    const nextStore: PersistedGarageState = {
      ...garageStore,
      paintsByCar: {
        ...garageStore.paintsByCar,
        [activeVehicle.id]: hex,
      },
    };
    setGarageStore(nextStore);
    persistGarageState(nextStore);
    engineRef.current?.setPaintColor(hex);
  };

  const handleChangeSetup = (next: FactorySetupValues) => {
    const validated = validateAndClampSetup(activeVehicle, next);
    setSetup(validated);
    engineRef.current?.setSetup(validated);
  };

  const handleSaveSetup = () => {
    const validated = validateAndClampSetup(activeVehicle, setup);
    const nextStore: PersistedGarageState = {
      ...garageStore,
      setupsByCar: {
        ...garageStore.setupsByCar,
        [activeVehicle.id]: validated,
      },
    };
    setSetup(validated);
    setGarageStore(nextStore);
    persistGarageState(nextStore);
    engineRef.current?.setSetup(validated);
  };

  const handleResetSetup = () => {
    const stock = getFactoryDefaultSetup(activeVehicle);
    const nextStore: PersistedGarageState = {
      ...garageStore,
      setupsByCar: {
        ...garageStore.setupsByCar,
        [activeVehicle.id]: stock,
      },
    };
    setSetup(stock);
    setGarageStore(nextStore);
    persistGarageState(nextStore);
    engineRef.current?.setSetup(stock);
  };

  const handleToggleHood = () => {
    const next = !hoodOpen;
    setHoodOpen(next);
    if (next) setActiveCameraPreset('engine');
    engineRef.current?.setHoodOpen(next);
  };

  const handleToggleDoors = () => {
    const next = !doorsOpen;
    setDoorsOpen(next);
    engineRef.current?.setDoorsOpen(next);
  };

  const handleToggleTrunk = () => {
    const next = !trunkOpen;
    setTrunkOpen(next);
    if (next) setActiveCameraPreset('trunk');
    engineRef.current?.setTrunkOpen(next);
  };

  const handleToggleHeadlights = () => {
    const next = !headlightsOn;
    setHeadlightsOn(next);
    engineRef.current?.setHeadlightsOn(next);
  };

  const handleCycleTurnSignal = () => {
    const order: ('off' | 'left' | 'right' | 'hazard')[] = ['off', 'left', 'right', 'hazard'];
    const next = order[(order.indexOf(turnSignal) + 1) % order.length];
    setTurnSignal(next);
    engineRef.current?.setTurnSignalMode(next);
  };

  const handleToggleWipers = () => {
    const next = !wipersOn;
    setWipersOn(next);
    engineRef.current?.setWipersOn(next);
  };

  const handleExportVehicleGlb = () => {
    void engineRef.current?.exportVehicleGlb();
  };

  const handleSelectCameraPreset = (preset: GarageCameraPreset) => {
    setActiveCameraPreset(preset);
    if (preset === 'engine') setHoodOpen(true);
    if (preset === 'trunk') setTrunkOpen(true);
    if (preset === 'interior') {
      setHoodOpen(false);
      setDoorsOpen(true);
    }
    engineRef.current?.setGarageCameraPreset(preset);
  };

  const handleSelectTrack = (trackId: string) => {
    setSelectedTrackId(trackId);
    engineRef.current?.setTrack(trackId);
  };

  const handleChangeQuality = (q: GraphicsQuality) => {
    setGraphicsQuality(q);
    saveGraphicsQuality(q);
    engineRef.current?.setGraphicsQuality(q);
  };

  const handleStartRace = () => {
    if (selectedMode === 'drift_battle' || selectedMode === 'tandem_drift') {
      setMpInitialMode(selectedMode);
      setMpModalOpen(true);
      return;
    }
    setSummary(null);
    setTrackBuilderOpen(false);
    setHoodOpen(false);
    setDoorsOpen(false);
    setTrunkOpen(false);
    setWorldMode('track');
    setDiffOverride('stock');
    setActiveSurface('asphalt');
    engineRef.current?.setDiffOverride('stock');
    engineRef.current?.setWorldMode('track');
    setScreen('playing');
    engineRef.current?.setScreen('playing');
  };

  const handleStartSkidpad = () => {
    setSummary(null);
    setTrackBuilderOpen(false);
    setHoodOpen(false);
    setDoorsOpen(false);
    setTrunkOpen(false);
    setWorldMode('skidpad');
    setScreen('playing');
    engineRef.current?.setSkidpadSurface(activeSurface);
    engineRef.current?.setDiffOverride(diffOverride);
    engineRef.current?.setWorldMode('skidpad');
    engineRef.current?.setScreen('playing');
    engineRef.current?.resetSkidpadScenario('rolling_80');
  };

  const handleSelectSurface = (surfaceId: PhysicsSurfaceId) => {
    setActiveSurface(surfaceId);
    engineRef.current?.setSkidpadSurface(surfaceId);
  };

  const handleSelectDiffOverride = (override: DiffOverrideMode) => {
    setDiffOverride(override);
    engineRef.current?.setDiffOverride(override);
  };

  const handleLaunchScenario = (preset: 'standing' | 'rolling_80' | 'drift_entry') => {
    engineRef.current?.resetSkidpadScenario(preset);
  };

  const leaveMultiplayer = async () => {
    const cli = mpClientRef.current;
    mpClientRef.current = null;
    engineRef.current?.detachMultiplayerSession();
    setMpSnapshot(null);
    setMpReconnecting(false);
    if (cli) {
      await cli.leave();
    }
  };

  const enterMultiplayerRoom = async (
    action: (client: NetworkClient) => Promise<{ state?: { trackId?: string; players?: { get: (sid: string) => { slotIndex: number } | undefined } }; sessionId: string }>,
  ) => {
    await leaveMultiplayer();
    const client = new NetworkClient();
    mpClientRef.current = client;
    try {
      const room = await action(client);
      const ack = client.lastJoinedAck;
      const trackId = ack?.trackId || room.state?.trackId || selectedTrackId;
      const slotIndex =
        ack?.slotIndex ??
        room.state?.players?.get?.(room.sessionId)?.slotIndex ??
        0;

      setMpModalOpen(false);
      setSummary(null);
      setTrackBuilderOpen(false);
      setHoodOpen(false);
      setDoorsOpen(false);
      setTrunkOpen(false);
      setSelectedTrackId(trackId);
      setWorldMode('track');
      setScreen('playing');

      engineRef.current?.setMultiplayerUiCallbacks({
        onSnapshot: (snap) => {
          setMpSnapshot(snap);
          const me = snap.players.find((p) => p.isLocal);
          if (me) {
            setTelemetry((prev) => ({
              ...prev,
              score: {
                ...prev.score,
                totalScore: me.totalScore,
                activeComboScore: me.activeCombo,
                multiplier: me.multiplier,
                isDrifting: me.isDrifting,
                bestCombo: me.bestCombo,
                transitionCount: me.transitions,
                wallHits: me.wallHits,
              },
            }));
          }
        },
        onDrop: () => setMpReconnecting(true),
        onReconnect: () => setMpReconnecting(false),
        onLeave: () => {
          mpClientRef.current = null;
          setMpSnapshot(null);
          setMpReconnecting(false);
        },
      });
      engineRef.current?.attachMultiplayerSession(client, trackId, slotIndex);
    } catch (err) {
      await leaveMultiplayer();
      throw err;
    }
  };

  const handleExitGarage = () => {
    void leaveMultiplayer();
    setSummary(null);
    setWorldMode('track');
    setDiffOverride('stock');
    engineRef.current?.setDiffOverride('stock');
    setScreen('garage');
    engineRef.current?.setScreen('garage');
  };

  const handleRestart = () => {
    setSummary(null);
    setScreen('playing');
    if (worldMode === 'skidpad') {
      engineRef.current?.resetSkidpadScenario('rolling_80');
    } else {
      engineRef.current?.setScreen('playing');
    }
  };

  const handleToggleMute = () => {
    if (!engineRef.current) return;
    setMuted(engineRef.current.toggleMute());
  };

  const handleCycleCamera = () => {
    engineRef.current?.cycleCamera();
  };

  const handleFinishNow = () => {
    engineRef.current?.finishNow();
  };

  const handleTouchInput = (partial: Partial<VehicleInput>) => {
    engineRef.current?.setTouchInput(partial);
  };

  const handleExportGlb = async () => {
    if (engineRef.current) {
      await engineRef.current.exportGlb();
    }
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0b0d11]">
      {/* Dedicated isolated WebGL canvas container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {contextLost && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#0b0d11]/95 p-6 text-center">
          <div className="max-w-sm rounded-sm border border-white/15 bg-[#121620] p-6">
            <h2 className="font-display text-lg font-bold text-white">Потерян контекст WebGL</h2>
            <p className="mt-2 text-sm text-neutral-300">
              Перезагрузите страницу, чтобы восстановить 3D-рендер.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-4 rounded-sm bg-amber-500 px-4 py-2 text-xs font-bold text-[#0b0d11] cursor-pointer"
            >
              Перезагрузить
            </button>
          </div>
        </div>
      )}

      {screen === 'garage' && (
        <GarageOverlay
          activeVehicle={activeVehicle}
          paintColor={paintColor}
          setup={setup}
          savedSetup={savedSetup}
          hasUnsavedChanges={hasUnsavedChanges}
          hoodOpen={hoodOpen}
          doorsOpen={doorsOpen}
          trunkOpen={trunkOpen}
          headlightsOn={headlightsOn}
          turnSignal={turnSignal}
          wipersOn={wipersOn}
          selectedMode={selectedMode}
          selectedTrackId={selectedTrackId}
          graphicsQuality={graphicsQuality}
          activeCameraPreset={activeCameraPreset}
          bestScore={bestScore}
          onSelectVehicle={handleSelectVehicle}
          onSelectColor={handleSelectColor}
          onChangeSetup={handleChangeSetup}
          onSaveSetup={handleSaveSetup}
          onResetSetup={handleResetSetup}
          onToggleHood={handleToggleHood}
          onToggleDoors={handleToggleDoors}
          onToggleTrunk={handleToggleTrunk}
          onToggleHeadlights={handleToggleHeadlights}
          onCycleTurnSignal={handleCycleTurnSignal}
          onToggleWipers={handleToggleWipers}
          onExportVehicleGlb={handleExportVehicleGlb}
          onSelectCameraPreset={handleSelectCameraPreset}
          onSelectTrack={handleSelectTrack}
          onChangeQuality={handleChangeQuality}
          onSelectMode={setSelectedMode}
          onStartRace={handleStartRace}
          onStartSkidpad={handleStartSkidpad}
          onOpenTrackBuilder={() => setTrackBuilderOpen(true)}
          onOpenMultiplayer={() => {
            setMpInitialMode(
              selectedMode === 'drift_battle' || selectedMode === 'tandem_drift'
                ? selectedMode
                : 'freeroam',
            );
            setMpModalOpen(true);
          }}
        />
      )}

      {screen === 'playing' && (
        <HudOverlay
          telemetry={telemetry}
          worldMode={worldMode}
          activeSurface={activeSurface}
          diffOverride={diffOverride}
          muted={muted}
          isMultiplayer={Boolean(mpSnapshot)}
          onToggleMute={handleToggleMute}
          onCycleCamera={handleCycleCamera}
          onRestart={handleRestart}
          onFinish={handleFinishNow}
          onExitGarage={handleExitGarage}
          onTouchInput={handleTouchInput}
          onSelectSurface={handleSelectSurface}
          onSelectDiffOverride={handleSelectDiffOverride}
          onLaunchScenario={handleLaunchScenario}
        />
      )}

      {screen === 'summary' && summary && (
        <SummaryModal
          summary={summary}
          bestScore={bestScore}
          onRestart={handleRestart}
          onExitGarage={handleExitGarage}
        />
      )}

      {screen === 'playing' && mpSnapshot && (
        <MultiplayerHudStrip
          snapshot={mpSnapshot}
          reconnecting={mpReconnecting}
          onStartRace={() => mpClientRef.current?.sendStartRace()}
          onLeaveRoom={() => {
            void leaveMultiplayer();
            handleExitGarage();
          }}
        />
      )}

      {mpModalOpen && (
        <MultiplayerModal
          selectedTrackId={selectedTrackId}
          initialMode={mpInitialMode}
          vehicleName={activeVehicle.displayName}
          onFetchRooms={async () => {
            const tmp = mpClientRef.current ?? new NetworkClient();
            return tmp.fetchOpenRooms();
          }}
          onQuickMatch={(opts: { displayName: string; mode: RoomMode; maxPlayers: number; trackId: string }) =>
            enterMultiplayerRoom((client) =>
              client.quickMatch({
                ...opts,
                vehicleId: activeVehicle.id,
                paintHex: paintColor,
                setup: setup as unknown as Record<string, unknown>,
              }),
            )
          }
          onCreateRoom={(opts: { displayName: string; mode: RoomMode; maxPlayers: number; trackId: string; isPrivate: boolean }) =>
            enterMultiplayerRoom((client) =>
              client.createRoom({
                ...opts,
                vehicleId: activeVehicle.id,
                paintHex: paintColor,
                setup: setup as unknown as Record<string, unknown>,
              }),
            )
          }
          onJoinRoom={(roomId: string, displayName: string) =>
            enterMultiplayerRoom((client) =>
              client.joinRoomById(roomId, {
                displayName,
                vehicleId: activeVehicle.id,
                paintHex: paintColor,
                setup: setup as unknown as Record<string, unknown>,
              }),
            )
          }
          onClose={() => setMpModalOpen(false)}
        />
      )}

      {trackBuilderOpen && (
        <TrackBuilderModal
          trackData={getTrackDataById(selectedTrackId)}
          onExportGlb={handleExportGlb}
          onClose={() => setTrackBuilderOpen(false)}
        />
      )}
    </div>
  );
}
