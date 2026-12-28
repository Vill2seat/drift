import { useEffect, useRef, useState } from 'react';
import { GarageOverlay } from './components/GarageOverlay.tsx';
import { HudOverlay } from './components/HudOverlay.tsx';
import { SummaryModal } from './components/SummaryModal.tsx';
import { TrackBuilderModal } from './components/TrackBuilderModal.tsx';
import { DriftEngine } from './game/DriftEngine.ts';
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

const BEST_SCORE_KEY = 'sdo_best_score_chuysky_v1';
const GARAGE_STORAGE_KEY = 'sdo_vehicle_garage_v1';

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
  const [selectedMode, setSelectedMode] = useState<GameModeId>('solo');
  const [selectedTrackId, setSelectedTrackId] = useState<string>('chuysky_tract');
  const [graphicsQuality, setGraphicsQuality] = useState<GraphicsQuality>(() => loadGraphicsQuality());
  const [activeCameraPreset, setActiveCameraPreset] = useState<GarageCameraPreset>('hero');
  const [telemetry, setTelemetry] = useState<HudTelemetry>(INITIAL_TELEMETRY);
  const [summary, setSummary] = useState<RunSummary | null>(null);
  const [trackBuilderOpen, setTrackBuilderOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [bestScore, setBestScore] = useState<number>(() => {
    try {
      const raw = window.localStorage.getItem(BEST_SCORE_KEY);
      return raw ? Math.max(0, Number(raw) || 0) : 0;
    } catch {
      return 0;
    }
  });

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
          setBestScore((prev) => {
            const next = Math.max(prev, runSummary.totalScore);
            try {
              window.localStorage.setItem(BEST_SCORE_KEY, String(next));
            } catch {
              // ignore storage quota errors
            }
            return next;
          });
        },
        onContextLost: () => {
          setContextLost(true);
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

  const handleExitGarage = () => {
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
          onSelectCameraPreset={handleSelectCameraPreset}
          onSelectTrack={handleSelectTrack}
          onChangeQuality={handleChangeQuality}
          onSelectMode={setSelectedMode}
          onStartRace={handleStartRace}
          onStartSkidpad={handleStartSkidpad}
          onOpenTrackBuilder={() => setTrackBuilderOpen(true)}
        />
      )}

      {screen === 'playing' && (
        <HudOverlay
          telemetry={telemetry}
          worldMode={worldMode}
          activeSurface={activeSurface}
          diffOverride={diffOverride}
          muted={muted}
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
