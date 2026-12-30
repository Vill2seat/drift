import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  SURFACE_CATALOG,
  type DiffOverrideMode,
  type PhysicsSurfaceId,
  type PhysicsWorldMode,
} from '../shared/physics/index.ts';
import { DriftScorerCore } from '../shared/scoring.ts';
import { getActiveDriftZone, type BuiltTrackData } from '../shared/trackMath.ts';
import { getTrackDataById } from '../shared/tracks/allTracks.ts';
import { getTrackMetadata } from '../shared/tracks/chuyskyTract.ts';
import type {
  CameraMode,
  GameScreen,
  HudTelemetry,
  RunSummary,
} from '../shared/types.ts';
import type { FactorySetupValues, SelectedVehiclePayload, VehicleConfig } from '../shared/vehicles/index.ts';
import { DriftAudioEngine } from './audio.ts';
import { buildGarageStage, type GarageStage } from './garageStage.ts';
import {
  GRAPHICS_PRESETS,
  type GarageCameraPreset,
  type GraphicsQuality,
  type GraphicsQualityConfig,
} from './graphicsSettings.ts';
import { DriftEffectsSystem } from './particles.ts';
import { buildSkidpadScene, type BuiltSkidpadScene } from './skidpad.ts';
import { createProceduralTextures, type ProceduralTexturePack } from './textures.ts';
import { buildTrackScene, exportTrackToGlb, type BuiltTrackScene } from './track.ts';
import { VehicleController, type VehicleInput } from './VehicleController.ts';
import { ClientPrediction } from './netcode/ClientPrediction.ts';
import type { NetworkClient } from './netcode/NetworkClient.ts';
import { RemoteCarManager } from './netcode/RemoteCarManager.ts';
import { exportVehicleRigToGlb } from './carBuilder/assetPipeline.ts';
import { buildVehicleRig, type TurnSignalMode, type VehicleRig } from './vehicles.ts';

export interface DriftEngineCallbacks {
  onTelemetry: (data: HudTelemetry) => void;
  onRunFinished: (summary: RunSummary) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

const isSoftwareGl = (() => {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
})();

export class DriftEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private hemiLight: THREE.HemisphereLight;
  private keyLight: THREE.DirectionalLight;
  private rimLight: THREE.DirectionalLight;
  private skyDome: THREE.Mesh;
  private skyMat: THREE.ShaderMaterial;
  private textures: ProceduralTexturePack;
  private trackData: BuiltTrackData;
  private trackScene: BuiltTrackScene;
  private skidpadScene: BuiltSkidpadScene;
  private garageStage: GarageStage;
  private vehicleRig: VehicleRig;
  private controller: VehicleController;
  private scorer: DriftScorerCore;
  private effects: DriftEffectsSystem;
  private audio: DriftAudioEngine;
  private callbacks: DriftEngineCallbacks;
  private mpSession: NetworkClient | null = null;
  private prediction = new ClientPrediction();
  private remoteCars: RemoteCarManager | null = null;
  private netInputAccum = 0;
  private latestRemoteScores = new Map<string, number>();

  private spec: VehicleConfig;
  private paintColor: string;
  private setup: FactorySetupValues;
  private activeTrackId = 'chuysky_tract';
  private quality: GraphicsQualityConfig;
  private screen: GameScreen = 'garage';
  private worldMode: PhysicsWorldMode = 'track';
  private cameraMode: CameraMode = 'chase';
  private garagePreset: GarageCameraPreset = 'hero';
  private hoodOpen = false;
  private doorsOpen = false;
  private trunkOpen = false;
  private headlightsOn = true;
  private turnSignal: TurnSignalMode = 'off';
  private wipersOn = false;
  private cameraRoll = 0;

  // Interactive Garage orbit inspection (supports mouse/touch drag + presets!)
  private garageOrbitAngle = 0.62;
  private garageOrbitPitch = 0.22;
  private garageOrbitDist = 6.2;
  private garagePivotOffset = new THREE.Vector3(0, 0.85, 0);
  private garageTargetFov = 44;
  private isDraggingOrbit = false;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private userOrbitedAt = -10000;

  private keys = new Set<string>();
  private touchInput: Partial<VehicleInput> = {};

  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private telemetryTimer = 0;
  private cameraShake = 0;
  private finishTriggered = false;

  private _camTargetPos = new THREE.Vector3();
  private _camLookPos = new THREE.Vector3();
  private _camCurrLook = new THREE.Vector3();
  private _wheelL = new THREE.Vector3();
  private _wheelR = new THREE.Vector3();
  private _fwd = new THREE.Vector3();
  private _velDir = new THREE.Vector3();
  private _garagePivot = new THREE.Vector3();
  private _eyeWorld = new THREE.Vector3();
  private _lookWorld = new THREE.Vector3();

  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onResizeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;
  private onPointerDownBound: (e: PointerEvent) => void;
  private onPointerMoveBound: (e: PointerEvent) => void;
  private onPointerUpBound: () => void;
  private onWheelBound: (e: WheelEvent) => void;
  private loopErrorLogged = false;

  constructor(
    container: HTMLElement,
    initialSpec: VehicleConfig,
    initialColor: string,
    initialSetup: FactorySetupValues,
    initialTrackId: string,
    initialQuality: GraphicsQuality,
    callbacks: DriftEngineCallbacks,
  ) {
    this.container = container;
    this.spec = initialSpec;
    this.paintColor = initialColor;
    this.setup = { ...initialSetup };
    this.activeTrackId = initialTrackId || 'chuysky_tract';
    this.quality = GRAPHICS_PRESETS[initialQuality] ?? GRAPHICS_PRESETS.high;
    this.callbacks = callbacks;

    this.trackData = getTrackDataById(this.activeTrackId);
    const meta = getTrackMetadata(this.activeTrackId);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, this.quality.pixelRatioCap),
    );
    this.renderer.shadowMap.enabled = !isSoftwareGl && this.quality.shadowsEnabled;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    );
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#0d1118');
    this.scene.fog = new THREE.FogExp2('#0d1118', 0.012);

    const skyGeo = new THREE.SphereGeometry(1800, 20, 14);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(meta.atmosphere.skyTop) },
        horizonColor: { value: new THREE.Color(meta.atmosphere.skyHorizon) },
        sunDir: {
          value: new THREE.Vector3(
            meta.atmosphere.sunDir.x,
            meta.atmosphere.sunDir.y,
            meta.atmosphere.sunDir.z,
          ).normalize(),
        },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 sunDir;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y * 1.45, 0.0, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(h, 0.62));
          float sunAmt = max(dot(dir, sunDir), 0.0);
          col += vec3(1.0, 0.86, 0.64) * pow(sunAmt, 24.0) * 0.42;
          col += vec3(1.0, 0.96, 0.88) * smoothstep(0.996, 0.999, sunAmt) * 0.85;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.skyDome.visible = false;
    this.scene.add(this.skyDome);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    const aspect =
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(58, aspect, 0.12, 2400);

    this.hemiLight = new THREE.HemisphereLight(
      meta.atmosphere.hemiSky,
      meta.atmosphere.hemiGround,
      0.9,
    );
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(meta.atmosphere.sunColor, 2.25);
    this.keyLight.castShadow = !isSoftwareGl && this.quality.shadowsEnabled;
    this.keyLight.shadow.mapSize.width = this.quality.shadowMapSize;
    this.keyLight.shadow.mapSize.height = this.quality.shadowMapSize;
    this.keyLight.shadow.camera.near = 1;
    this.keyLight.shadow.camera.far = 160;
    const d = 44;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    this.rimLight = new THREE.DirectionalLight('#93c5fd', 0.72);
    this.rimLight.position.set(-40, 28, 35);
    this.scene.add(this.rimLight);

    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.trackScene = buildTrackScene(this.trackData, meta, this.textures, this.quality);
    this.trackScene.group.visible = false; // Showroom stage displayed initially in garage
    this.scene.add(this.trackScene.group);

    this.skidpadScene = buildSkidpadScene(this.textures.asphaltMap);
    this.skidpadScene.group.visible = false;
    this.scene.add(this.skidpadScene.group);

    this.garageStage = buildGarageStage(this.textures, isSoftwareGl);
    this.garageStage.setSoftboxesVisible(this.quality.useSoftboxes);
    this.scene.add(this.garageStage.group);

    this.controller = new VehicleController(this.trackData, this.spec, this.setup);
    this.scorer = new DriftScorerCore();
    this.audio = new DriftAudioEngine();

    this.vehicleRig = buildVehicleRig(
      this.spec,
      this.paintColor,
      this.textures,
      this.quality.id !== 'low',
    );
    this.vehicleRig.setSetupVisuals(this.setup);
    this.scene.add(this.vehicleRig.root);

    this.effects = new DriftEffectsSystem(this.textures.smokeMap);
    this.scene.add(this.effects.group);
    this.remoteCars = new RemoteCarManager(this.scene, this.textures);

    this.applySceneAtmosphere(false);
    this.syncVehicleVisuals();
    const st = this.controller.state;
    this.garageStage.setPosition(st.x, st.y, st.z);
    this._camCurrLook.set(st.x, st.y + 0.85, st.z);
    this.updateCamera(1.0);

    if (!isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onResizeBound = this.handleResize.bind(this);
    this.onContextLostBound = (e: Event) => {
      e.preventDefault();
      this.callbacks.onContextLost?.();
    };
    this.onContextRestoredBound = () => {
      this.callbacks.onContextRestored?.();
    };
    this.onPointerDownBound = (e: PointerEvent) => {
      if (this.screen !== 'garage') return;
      this.isDraggingOrbit = true;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.userOrbitedAt = performance.now();
    };
    this.onPointerMoveBound = (e: PointerEvent) => {
      if (!this.isDraggingOrbit || this.screen !== 'garage') return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
      this.garageOrbitAngle -= dx * 0.0085;
      this.garageOrbitPitch = Math.max(-0.14, Math.min(0.85, this.garageOrbitPitch + dy * 0.005));
      this.userOrbitedAt = performance.now();
    };
    this.onPointerUpBound = () => {
      this.isDraggingOrbit = false;
    };
    this.onWheelBound = (e: WheelEvent) => {
      if (this.screen !== 'garage') return;
      this.garageOrbitDist = Math.max(1.25, Math.min(9.5, this.garageOrbitDist + e.deltaY * 0.004));
      this.userOrbitedAt = performance.now();
    };

    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('resize', this.onResizeBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.renderer.domElement.addEventListener('pointerdown', this.onPointerDownBound);
    window.addEventListener('pointermove', this.onPointerMoveBound);
    window.addEventListener('pointerup', this.onPointerUpBound);
    this.renderer.domElement.addEventListener('wheel', this.onWheelBound, { passive: true });

    this.lastTime = performance.now();
    this.loop();
  }

  private applySceneAtmosphere(outdoor: boolean): void {
    const meta = getTrackMetadata(this.activeTrackId);
    if (!outdoor) {
      // Sleek dark architectural showroom studio lighting
      this.scene.background = new THREE.Color('#0c1017');
      this.scene.fog = new THREE.FogExp2('#0c1017', 0.022);
      this.skyDome.visible = false;
      this.hemiLight.color.set('#dbeafe');
      this.hemiLight.groundColor.set('#1f2937');
      this.hemiLight.intensity = 1.05 * this.quality.envIntensity;
      this.keyLight.color.set('#fff7ed');
      this.keyLight.intensity = 2.4;
      this.rimLight.color.set('#93c5fd');
      this.rimLight.intensity = 0.9;
    } else {
      this.scene.background = new THREE.Color(meta.atmosphere.fogColor);
      this.scene.fog = new THREE.FogExp2(meta.atmosphere.fogColor, meta.atmosphere.fogDensity);
      this.skyDome.visible = true;
      this.skyMat.uniforms.topColor.value.set(meta.atmosphere.skyTop);
      this.skyMat.uniforms.horizonColor.value.set(meta.atmosphere.skyHorizon);
      this.skyMat.uniforms.sunDir.value
        .set(meta.atmosphere.sunDir.x, meta.atmosphere.sunDir.y, meta.atmosphere.sunDir.z)
        .normalize();
      this.hemiLight.color.set(meta.atmosphere.hemiSky);
      this.hemiLight.groundColor.set(meta.atmosphere.hemiGround);
      this.hemiLight.intensity = (meta.id === 'hakone_touge' ? 0.95 : 0.85) * this.quality.envIntensity;
      this.keyLight.color.set(meta.atmosphere.sunColor);
      this.keyLight.intensity = meta.id === 'hakone_touge' ? 1.65 : 2.25;
      this.rimLight.intensity = 0.65;
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    if (this.screen === 'playing' && (code === 'Enter' || code === 'Space')) {
      const active = document.activeElement;
      if (active instanceof HTMLButtonElement || active instanceof HTMLAnchorElement) {
        e.preventDefault();
        active.blur();
      }
    }
    this.keys.add(code);
    this.audio.unlock();

    if (code === 'KeyL') {
      this.setHeadlightsOn(!this.headlightsOn);
    } else if (code === 'KeyQ') {
      this.setTurnSignalMode(this.turnSignal === 'left' ? 'off' : 'left');
    } else if (code === 'KeyE') {
      this.setTurnSignalMode(this.turnSignal === 'right' ? 'off' : 'right');
    } else if (code === 'KeyX') {
      this.setTurnSignalMode(this.turnSignal === 'hazard' ? 'off' : 'hazard');
    } else if (code === 'KeyV') {
      this.setWipersOn(!this.wipersOn);
    }

    if (this.screen === 'playing') {
      if (code === 'KeyC') {
        this.cycleCamera();
      } else if (code === 'KeyR') {
        this.restartRun();
      } else if (code === 'KeyT') {
        this.controller.recoverToRoad();
      } else if (code === 'KeyM') {
        this.toggleMute();
      }
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    if (this.screen === 'playing' && (e.code === 'Space' || e.code === 'Enter')) {
      const active = document.activeElement;
      if (active instanceof HTMLButtonElement || active instanceof HTMLAnchorElement) {
        e.preventDefault();
        active.blur();
      }
    }
    this.keys.delete(e.code);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public setTouchInput(partial: Partial<VehicleInput>): void {
    this.audio.unlock();
    this.touchInput = { ...this.touchInput, ...partial };
  }

  public setScreen(screen: GameScreen, options?: { skipReset?: boolean }): void {
    this.screen = screen;
    if (screen === 'playing') {
      if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      this.hoodOpen = false;
      this.doorsOpen = false;
      this.trunkOpen = false;
      this.vehicleRig.setHoodOpen(false);
      this.vehicleRig.setDoorsOpen(false);
      this.vehicleRig.setTrunkOpen(false);
      this.garageStage.group.visible = false;
      this.trackScene.group.visible = this.worldMode === 'track';
      this.skidpadScene.group.visible = this.worldMode === 'skidpad';
      this.applySceneAtmosphere(true);
      this.audio.unlock();
      if (this.worldMode === 'track' && !options?.skipReset) {
        this.restartRun();
      }
    } else if (screen === 'garage') {
      this.worldMode = 'track';
      this.trackScene.group.visible = false;
      this.skidpadScene.group.visible = false;
      this.garageStage.group.visible = true;
      this.controller.setWorldMode('track');
      this.controller.resetToStart();
      this.effects.clear();
      this.syncVehicleVisuals();
      const st = this.controller.state;
      this.garageStage.setPosition(st.x, st.y, st.z);
      this.applySceneAtmosphere(false);
      this.audio.update(0, 0, 0, false);
    }
  }

  public setTrack(trackId: string): void {
    if (trackId === this.activeTrackId) return;
    this.activeTrackId = trackId;
    this.trackData = getTrackDataById(trackId);
    const meta = getTrackMetadata(trackId);

    this.scene.remove(this.trackScene.group);
    this.trackScene.dispose();
    this.trackScene = buildTrackScene(this.trackData, meta, this.textures, this.quality);
    this.trackScene.group.visible = this.screen === 'playing' && this.worldMode === 'track';
    this.scene.add(this.trackScene.group);

    this.controller = new VehicleController(this.trackData, this.spec, this.setup);
    this.controller.setWorldMode(this.worldMode);
    this.scorer.reset();
    this.effects.clear();
    this.finishTriggered = false;
    this.syncVehicleVisuals();
    const st = this.controller.state;
    this.garageStage.setPosition(st.x, st.y, st.z);
    this.applySceneAtmosphere(this.screen === 'playing');
  }

  public setGraphicsQuality(q: GraphicsQuality): void {
    const next = GRAPHICS_PRESETS[q];
    if (!next || next.id === this.quality.id) return;
    this.quality = next;
    this.renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, next.pixelRatioCap),
    );
    this.renderer.shadowMap.enabled = !isSoftwareGl && next.shadowsEnabled;
    this.keyLight.castShadow = !isSoftwareGl && next.shadowsEnabled;
    this.keyLight.shadow.mapSize.set(next.shadowMapSize, next.shadowMapSize);
    this.keyLight.shadow.map?.dispose();
    this.keyLight.shadow.map = null;
    this.garageStage.setSoftboxesVisible(next.useSoftboxes);
    this.applySceneAtmosphere(this.screen === 'playing');

    // Rebuild track geometry for updated foliage density
    const meta = getTrackMetadata(this.activeTrackId);
    this.scene.remove(this.trackScene.group);
    this.trackScene.dispose();
    this.trackScene = buildTrackScene(this.trackData, meta, this.textures, next);
    this.trackScene.group.visible = this.screen === 'playing' && this.worldMode === 'track';
    this.scene.add(this.trackScene.group);

    // Rebuild hero car rig if crossing low <-> medium/high geometry detail boundary
    this.rebuildVehicleRig();
  }

  private rebuildVehicleRig(): void {
    this.scene.remove(this.vehicleRig.root);
    this.vehicleRig.dispose();
    this.vehicleRig = buildVehicleRig(
      this.spec,
      this.paintColor,
      this.textures,
      this.quality.id !== 'low',
    );
    this.vehicleRig.setHoodOpen(this.hoodOpen);
    this.vehicleRig.setDoorsOpen(this.doorsOpen);
    this.vehicleRig.setTrunkOpen(this.trunkOpen);
    this.vehicleRig.setSetupVisuals(this.setup);
    this.scene.add(this.vehicleRig.root);
    this.syncVehicleVisuals();
  }

  public setWorldMode(mode: PhysicsWorldMode): void {
    this.worldMode = mode;
    this.garageStage.group.visible = this.screen === 'garage';
    this.trackScene.group.visible = this.screen === 'playing' && mode === 'track';
    this.skidpadScene.group.visible = this.screen === 'playing' && mode === 'skidpad';
    this.controller.setWorldMode(mode);
    this.scorer.reset();
    this.effects.clear();
    this.finishTriggered = false;
    this.syncVehicleVisuals();
    this._camCurrLook.set(this.controller.state.x, this.controller.state.y + 1.4, this.controller.state.z);
    this.updateCamera(1.0);
  }

  public setSkidpadSurface(surfaceId: PhysicsSurfaceId): void {
    this.controller.setSkidpadSurface(surfaceId);
    this.skidpadScene.setSurface(surfaceId);
    this.effects.clear();
  }

  public setDiffOverride(override: DiffOverrideMode): void {
    this.controller.setDiffOverride(override);
  }

  public resetSkidpadScenario(preset: 'standing' | 'rolling_80' | 'drift_entry'): void {
    this.worldMode = 'skidpad';
    this.garageStage.group.visible = false;
    this.trackScene.group.visible = false;
    this.skidpadScene.group.visible = true;
    this.applySceneAtmosphere(true);
    this.controller.resetSkidpadScenario(preset);
    this.effects.clear();
    this.syncVehicleVisuals();
    this._camCurrLook.set(this.controller.state.x, this.controller.state.y + 1.2, this.controller.state.z);
    this.updateCamera(1.0);
  }

  public setVehicle(spec: VehicleConfig, color: string, setup: FactorySetupValues): void {
    const needsRebuild = spec.id !== this.spec.id;
    this.spec = spec;
    this.paintColor = color;
    this.setup = { ...setup };
    this.controller.setVehicle(spec, setup);

    if (needsRebuild) {
      this.rebuildVehicleRig();
    } else {
      this.vehicleRig.paintMaterial.color.set(color);
      this.vehicleRig.setSetupVisuals(setup);
      this.syncVehicleVisuals();
    }
  }

  public setPaintColor(color: string): void {
    this.paintColor = color;
    this.vehicleRig.paintMaterial.color.set(color);
  }

  public setSetup(setup: FactorySetupValues): void {
    this.setup = { ...setup };
    this.controller.setSetup(setup);
    this.vehicleRig.setSetupVisuals(setup);
  }

  public setHoodOpen(open: boolean): void {
    this.hoodOpen = open;
    this.vehicleRig.setHoodOpen(open);
    if (open && this.screen === 'garage') {
      this.setGarageCameraPreset('engine');
    }
  }

  public setDoorsOpen(open: boolean): void {
    this.doorsOpen = open;
    this.vehicleRig.setDoorsOpen(open);
  }

  public setTrunkOpen(open: boolean): void {
    this.trunkOpen = open;
    this.vehicleRig.setTrunkOpen(open);
    if (open && this.screen === 'garage') {
      this.setGarageCameraPreset('trunk');
    }
  }

  public setHeadlightsOn(on: boolean): void {
    this.headlightsOn = on;
  }

  public setTurnSignalMode(mode: TurnSignalMode): void {
    this.turnSignal = mode;
  }

  public setWipersOn(on: boolean): void {
    this.wipersOn = on;
    this.vehicleRig.setWipersOn(on);
  }

  public getHeadlightsOn(): boolean {
    return this.headlightsOn;
  }

  public getTurnSignalMode(): TurnSignalMode {
    return this.turnSignal;
  }

  public getWipersOn(): boolean {
    return this.wipersOn;
  }

  public setGarageCameraPreset(preset: GarageCameraPreset): void {
    this.garagePreset = preset;
    this.userOrbitedAt = performance.now();

    if (preset === 'engine') {
      if (this.spec.engineBayLocation === 'mid') {
        this.trunkOpen = true;
        this.vehicleRig.setTrunkOpen(true);
        this.garageOrbitAngle = Math.PI - 0.52;
        this.garageOrbitPitch = 0.52;
        this.garageOrbitDist = 3.2;
        this.garagePivotOffset.set(0, 0.82, 1.05);
        this.garageTargetFov = 38;
        return;
      }
      this.hoodOpen = true;
      this.vehicleRig.setHoodOpen(true);
      this.garageOrbitAngle = 0.52;
      this.garageOrbitPitch = 0.48;
      this.garageOrbitDist = 3.2;
      this.garagePivotOffset.set(0, 0.78, -1.05);
      this.garageTargetFov = 38;
      return;
    }

    if (preset === 'trunk') {
      this.trunkOpen = true;
      this.vehicleRig.setTrunkOpen(true);
      this.garageOrbitAngle = Math.PI - 0.35;
      this.garageOrbitPitch = 0.44;
      this.garageOrbitDist = 3.6;
      this.garagePivotOffset.set(0, 0.8, 1.15);
      this.garageTargetFov = 40;
      return;
    }

    if (preset === 'suspension') {
      this.garageOrbitAngle = 1.05;
      this.garageOrbitPitch = 0.04;
      this.garageOrbitDist = 2.05;
      this.garagePivotOffset.set(0.72, 0.36, -1.2);
      this.garageTargetFov = 34;
      return;
    }

    if (preset === 'underbody') {
      this.garageOrbitAngle = 0.82;
      this.garageOrbitPitch = -0.09;
      this.garageOrbitDist = 4.2;
      this.garagePivotOffset.set(0, 0.22, 0.25);
      this.garageTargetFov = 42;
      return;
    }

    if (preset === 'hero') {
      this.garageOrbitAngle = 0.62;
      this.garageOrbitPitch = 0.22;
      this.garageOrbitDist = 6.2;
      this.garagePivotOffset.set(0, 0.85, 0);
      this.garageTargetFov = 44;
    } else if (preset === 'front') {
      this.garageOrbitAngle = 0.06;
      this.garageOrbitPitch = 0.14;
      this.garageOrbitDist = 5.1;
      this.garagePivotOffset.set(0, 0.68, -0.4);
      this.garageTargetFov = 40;
    } else if (preset === 'rear') {
      this.garageOrbitAngle = Math.PI - 0.12;
      this.garageOrbitPitch = 0.18;
      this.garageOrbitDist = 5.1;
      this.garagePivotOffset.set(0, 0.72, 0.4);
      this.garageTargetFov = 40;
    } else if (preset === 'side') {
      this.garageOrbitAngle = Math.PI * 0.5;
      this.garageOrbitPitch = 0.1;
      this.garageOrbitDist = 5.8;
      this.garagePivotOffset.set(0, 0.7, 0);
      this.garageTargetFov = 38;
    } else if (preset === 'wheels') {
      this.garageOrbitAngle = 0.92;
      this.garageOrbitPitch = 0.08;
      this.garageOrbitDist = 2.8;
      this.garagePivotOffset.set(0.68, 0.34, -1.15);
      this.garageTargetFov = 36;
    } else if (preset === 'interior') {
      this.hoodOpen = false;
      this.doorsOpen = true;
      this.vehicleRig.setHoodOpen(false);
      this.vehicleRig.setDoorsOpen(true);
      this.garageOrbitAngle = 0.28;
      this.garageOrbitPitch = 0.12;
      this.garageOrbitDist = 2.05;
      this.garagePivotOffset.set(0.28, 0.92, -0.15);
      this.garageTargetFov = 62;
    }
  }

  public getSelectedVehiclePayload(): SelectedVehiclePayload {
    return {
      vehicleId: this.spec.id,
      paintHex: this.paintColor,
      setup: this.controller.getSetup(),
    };
  }

  public cycleCamera(): CameraMode {
    const order: CameraMode[] = ['chase', 'close', 'hood', 'cockpit'];
    const idx = (order.indexOf(this.cameraMode) + 1) % order.length;
    this.cameraMode = order[idx];
    return this.cameraMode;
  }

  public toggleMute(): boolean {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    return next;
  }

  public restartRun(): void {
    if (this.mpSession?.isConnected) {
      this.mpSession.sendResetPos();
      this.prediction.reset();
      return;
    }
    this.controller.resetToStart();
    this.scorer.reset();
    this.effects.clear();
    this.finishTriggered = false;
    this.cameraShake = 0;
    this.syncVehicleVisuals();
    this._camCurrLook.set(this.controller.state.x, this.controller.state.y + 1.4, this.controller.state.z);
    this.updateCamera(1.0);
  }

  /** Attach an active Colyseus 0.18 multiplayer session (enables prediction, reconciliation & remote cars). */
  public attachMultiplayerSession(session: NetworkClient, trackId: string, slotIndex: number): void {
    this.detachMultiplayerSession();
    this.mpSession = session;
    this.prediction.reset();
    this.latestRemoteScores.clear();
    this.netInputAccum = 0;
    this.setWorldMode('track');
    this.setTrack(trackId);
    this.controller.spawnAtGridSlot(slotIndex);
    session.setTrackLength(this.trackData.totalLength);

    session.setCallbacks({
      onLocalAuthoritative: (auth) => {
        if (!this.mpSession) return;
        const res = this.prediction.reconcile(this.controller, auth);
        this.mpSession.reportPredictionStats(res.errorMeters, this.prediction.pendingCount);
      },
      onRemoteAdded: (sid, vehicleId, paintHex, displayName) => {
        this.remoteCars?.addOrUpdateMeta(sid, vehicleId, paintHex, displayName);
      },
      onRemoteRemoved: (sid) => {
        this.remoteCars?.remove(sid);
        this.latestRemoteScores.delete(sid);
      },
      onRaceReset: (newSlot) => {
        this.controller.spawnAtGridSlot(newSlot);
        this.prediction.reset();
        this.scorer.reset();
        this.effects.clear();
      },
      onSnapshot: (snap) => {
        for (const p of snap.players) {
          if (!p.isLocal) {
            this.latestRemoteScores.set(p.sessionId, p.totalScore + Math.round(p.activeCombo * p.multiplier));
            this.remoteCars?.addOrUpdateMeta(p.sessionId, p.vehicleId, p.paintHex, p.displayName);
          }
        }
        this.externalMpSnapshotCb?.(snap);
      },
      onDrop: (code) => this.externalMpDropCb?.(code),
      onReconnect: () => this.externalMpReconnectCb?.(),
      onLeave: (code) => {
        this.detachMultiplayerSession();
        this.externalMpLeaveCb?.(code);
      },
    });
    this.scorer.reset();
    this.effects.clear();
    this.finishTriggered = false;
    this.setScreen('playing', { skipReset: true });
    this.syncVehicleVisuals();
    this._camCurrLook.set(this.controller.state.x, this.controller.state.y + 1.4, this.controller.state.z);
    this.updateCamera(1.0);
  }

  private externalMpSnapshotCb: ((snap: import('./netcode/NetworkClient.ts').NetworkRoomSnapshot) => void) | null = null;
  private externalMpDropCb: ((code?: number) => void) | null = null;
  private externalMpReconnectCb: (() => void) | null = null;
  private externalMpLeaveCb: ((code?: number) => void) | null = null;

  public setMultiplayerUiCallbacks(cbs: {
    onSnapshot?: (snap: import('./netcode/NetworkClient.ts').NetworkRoomSnapshot) => void;
    onDrop?: (code?: number) => void;
    onReconnect?: () => void;
    onLeave?: (code?: number) => void;
  }): void {
    this.externalMpSnapshotCb = cbs.onSnapshot ?? null;
    this.externalMpDropCb = cbs.onDrop ?? null;
    this.externalMpReconnectCb = cbs.onReconnect ?? null;
    this.externalMpLeaveCb = cbs.onLeave ?? null;
  }

  public detachMultiplayerSession(): void {
    this.mpSession = null;
    this.prediction.reset();
    this.latestRemoteScores.clear();
    this.remoteCars?.clearAll();
  }

  public finishNow(): void {
    if (this.finishTriggered) return;
    this.finishTriggered = true;
    const meta = getTrackMetadata(this.activeTrackId);
    const summary = this.scorer.buildSummary(
      meta.id,
      meta.name,
      this.spec.displayName,
      this.controller.state.trackS / this.trackData.totalLength >= 0.96,
    );
    this.screen = 'summary';
    this.audio.update(0, 0, 0, false);
    this.callbacks.onRunFinished(summary);
  }

  public async exportGlb(): Promise<void> {
    await exportTrackToGlb(this.trackScene.exportGroup, `${this.activeTrackId}_track.glb`);
  }

  public async exportVehicleGlb(): Promise<void> {
    await exportVehicleRigToGlb(this.vehicleRig, `${this.spec.id}.glb`);
  }

  private readInput(): VehicleInput {
    const throttleKey = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    const brakeKey = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    const leftKey = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    const rightKey = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    const handbrakeKey = this.keys.has('Space');

    return {
      throttle: Math.max(throttleKey, this.touchInput.throttle ?? 0),
      brake: Math.max(brakeKey, this.touchInput.brake ?? 0),
      steer: rightKey - leftKey || (this.touchInput.steer ?? 0),
      handbrake: handbrakeKey || Boolean(this.touchInput.handbrake),
    };
  }

  private syncVehicleVisuals(): void {
    const st = this.controller.state;
    const pose = this.controller.getInterpolatedPose();
    const rig = this.vehicleRig;
    const fToeRad = (this.setup.toeFront * Math.PI) / 180;

    rig.root.position.set(
      pose.x + (this.mpSession ? this.prediction.smoothOffsetX : 0),
      pose.y + (this.mpSession ? this.prediction.smoothOffsetY : 0),
      pose.z + (this.mpSession ? this.prediction.smoothOffsetZ : 0),
    );
    rig.root.rotation.order = 'YXZ';
    rig.root.rotation.set(
      this.screen === 'garage' ? 0 : pose.roadPitchRad,
      pose.yaw,
      this.screen === 'garage' ? 0 : pose.roadRollRad,
    );

    rig.bodyGroup.rotation.set(pose.pitchRad, 0, pose.rollRad);
    rig.bodyGroup.position.y = pose.heaveOffset;

    const inp = this.readInput();
    const braking = inp.brake > 0.05 || inp.handbrake;
    rig.setLightsState({
      headlights: this.headlightsOn,
      turnSignal: this.turnSignal,
      reverse: st.gear === -1,
      braking,
    });

    for (let i = 0; i < rig.wheels.length; i++) {
      const w = rig.wheels[i];
      if (w.isFront) {
        w.steerPivot.rotation.y = pose.steerAngleRad + w.side * fToeRad * 2.5;
      }
      w.spinGroup.rotation.x = -pose.wheelSpinRad[i];
    }

    const rearSpinAvg = (pose.wheelSpinRad[2] + pose.wheelSpinRad[3]) * 0.5;
    rig.updateSuspensionVisuals(
      pose.rollRad,
      pose.pitchRad,
      pose.steerAngleRad,
      rearSpinAvg,
      inp.throttle,
      inp.brake,
      inp.handbrake,
    );
    const camDist = this.camera.position.distanceTo(rig.root.position);
    rig.setLodDistance(camDist, this.quality.lodHighDistM);
  }

  private updateCamera(dt: number): void {
    const st = this.controller.state;
    const damp = (a: number, b: number, lambda: number) => THREE.MathUtils.damp(a, b, lambda, dt);

    if (this.screen === 'garage' || this.screen === 'summary') {
      const idleMs = performance.now() - this.userOrbitedAt;
      if (
        !this.isDraggingOrbit &&
        idleMs > 5500 &&
        !this.hoodOpen &&
        !this.doorsOpen &&
        !this.trunkOpen &&
        this.garagePreset === 'hero'
      ) {
        this.garageOrbitAngle += dt * 0.16;
      }

      if (this.screen === 'garage' && this.garagePreset === 'interior' && !this.isDraggingOrbit) {
        // Snap smoothly inside RHD cabin behind steering wheel looking at cluster & hood!
        this._eyeWorld.copy(this.vehicleRig.driverEyeLocal);
        this.vehicleRig.bodyGroup.localToWorld(this._eyeWorld);
        this._lookWorld.set(this.vehicleRig.driverEyeLocal.x * 0.65, this.vehicleRig.driverEyeLocal.y - 0.14, -4.5);
        this.vehicleRig.bodyGroup.localToWorld(this._lookWorld);
        this.camera.position.x = damp(this.camera.position.x, this._eyeWorld.x, 6.0);
        this.camera.position.y = damp(this.camera.position.y, this._eyeWorld.y, 6.0);
        this.camera.position.z = damp(this.camera.position.z, this._eyeWorld.z, 6.0);
        this._camCurrLook.x = damp(this._camCurrLook.x, this._lookWorld.x, 6.5);
        this._camCurrLook.y = damp(this._camCurrLook.y, this._lookWorld.y, 6.5);
        this._camCurrLook.z = damp(this._camCurrLook.z, this._lookWorld.z, 6.5);
        this.camera.lookAt(this._camCurrLook);
        this.camera.fov = damp(this.camera.fov, 64, 5.0);
        this.camera.updateProjectionMatrix();
        return;
      }

      const dist = this.garageOrbitDist;
      const horiz = Math.cos(this.garageOrbitPitch) * dist;
      const height = Math.max(0.18, 0.55 + Math.sin(this.garageOrbitPitch) * dist);

      // Rotate pivot offset by vehicle yaw
      const sinY = Math.sin(st.yaw);
      const cosY = Math.cos(st.yaw);
      const ox = this.garagePivotOffset.x * cosY + this.garagePivotOffset.z * sinY;
      const oz = -this.garagePivotOffset.x * sinY + this.garagePivotOffset.z * cosY;

      this._garagePivot.set(st.x + ox, st.y + this.garagePivotOffset.y, st.z + oz);
      const tx = this._garagePivot.x - Math.sin(this.garageOrbitAngle + st.yaw) * horiz;
      const tz = this._garagePivot.z - Math.cos(this.garageOrbitAngle + st.yaw) * horiz;
      this.camera.position.x = damp(this.camera.position.x, tx, 4.8);
      this.camera.position.y = damp(this.camera.position.y, st.y + height, 4.8);
      this.camera.position.z = damp(this.camera.position.z, tz, 4.8);
      this._camCurrLook.x = damp(this._camCurrLook.x, this._garagePivot.x, 6.0);
      this._camCurrLook.y = damp(this._camCurrLook.y, this._garagePivot.y, 6.0);
      this._camCurrLook.z = damp(this._camCurrLook.z, this._garagePivot.z, 6.0);
      this.camera.lookAt(this._camCurrLook);
      this.camera.fov = damp(this.camera.fov, this.garageTargetFov, 4.5);
      this.camera.updateProjectionMatrix();
      return;
    }

    this._fwd.set(-Math.sin(st.yaw), 0, -Math.cos(st.yaw));
    if (st.speedMs > 6) {
      this._velDir.set(st.vx, 0, st.vz).normalize();
      this._fwd.lerp(this._velDir, 0.34).normalize();
    }

    if (this.cameraMode === 'cockpit') {
      this._eyeWorld.copy(this.vehicleRig.driverEyeLocal);
      this.vehicleRig.bodyGroup.localToWorld(this._eyeWorld);
      this._lookWorld.set(
        this.vehicleRig.driverEyeLocal.x * 0.45,
        this.vehicleRig.driverEyeLocal.y - 0.2,
        -18,
      );
      this.vehicleRig.bodyGroup.localToWorld(this._lookWorld);
      this.camera.position.copy(this._eyeWorld);
      this.camera.lookAt(this._lookWorld);
    } else if (this.cameraMode === 'hood') {
      this._camTargetPos.set(
        st.x - Math.sin(st.yaw) * 0.45,
        st.y + this.spec.dimensions.heightM * 0.98,
        st.z - Math.cos(st.yaw) * 0.45,
      );
      this._camLookPos.set(
        this._camTargetPos.x - Math.sin(st.yaw) * 18,
        this._camTargetPos.y - 0.8 + st.slope * 10,
        this._camTargetPos.z - Math.cos(st.yaw) * 18,
      );
      this.camera.position.copy(this._camTargetPos);
      this.camera.lookAt(this._camLookPos);
    } else {
      const dist = this.cameraMode === 'chase' ? 7.4 : 5.2;
      const height = this.cameraMode === 'chase' ? 2.65 : 1.9;
      const lookAhead = this.cameraMode === 'chase' ? 5.5 : 4.5;

      this._camTargetPos.set(
        st.x - this._fwd.x * dist,
        st.y + height - st.slope * 1.4,
        st.z - this._fwd.z * dist,
      );
      this._camLookPos.set(
        st.x + this._fwd.x * lookAhead,
        st.y + 1.15,
        st.z + this._fwd.z * lookAhead,
      );

      const followRate = this.cameraMode === 'chase' ? 7.5 : 10.5;
      this.camera.position.x = damp(this.camera.position.x, this._camTargetPos.x, followRate);
      this.camera.position.y = damp(this.camera.position.y, this._camTargetPos.y, followRate);
      this.camera.position.z = damp(this.camera.position.z, this._camTargetPos.z, followRate);

      if (this.cameraShake > 0.001) {
        this.camera.position.x += (Math.random() - 0.5) * this.cameraShake * 0.42;
        this.camera.position.y += (Math.random() - 0.5) * this.cameraShake * 0.28;
        this.cameraShake *= Math.exp(-9 * dt);
      }

      this._camCurrLook.x = damp(this._camCurrLook.x, this._camLookPos.x, 12);
      this._camCurrLook.y = damp(this._camCurrLook.y, this._camLookPos.y, 12);
      this._camCurrLook.z = damp(this._camCurrLook.z, this._camLookPos.z, 12);
      this.camera.lookAt(this._camCurrLook);
    }

    const targetRoll =
      (st.latAccelMs2 / 9.81) * (this.cameraMode === 'hood' || this.cameraMode === 'cockpit' ? 0.032 : 0.022);
    this.cameraRoll = damp(this.cameraRoll, Math.max(-0.06, Math.min(0.06, targetRoll)), 6.0);
    this.camera.rotation.z += this.cameraRoll;

    const targetFov =
      this.cameraMode === 'cockpit' ? 68 : 58 + Math.min(18, st.speedKmh * 0.11);
    this.camera.fov = damp(this.camera.fov, targetFov, 4.5);
    this.camera.updateProjectionMatrix();
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private loop = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
    this.lastTime = now;

    try {
      this.vehicleRig.updateClosuresAnim(rawDt);
      const liveRpm = this.screen === 'playing' ? this.controller.state.rpm : this.spec.engine.idleRpm;
      const liveSpeed = this.screen === 'playing' ? Math.abs(this.controller.state.speedKmh) : 0;
      const liveThrottle = this.screen === 'playing' ? this.readInput().throttle : 0;
      this.vehicleRig.updateEngineAnim(rawDt, liveRpm, liveThrottle);
      this.vehicleRig.setLightsState({
        headlights: this.headlightsOn,
        turnSignal: this.turnSignal,
        reverse: this.screen === 'playing' && this.controller.state.gear === -1,
        braking: this.screen === 'playing' && (this.readInput().brake > 0.05 || this.readInput().handbrake),
      });
      this.vehicleRig.updateLightsAndWipers(rawDt, now * 0.001, liveRpm, liveSpeed);

    if (this.screen === 'playing') {
      const input = this.readInput();
      if (this.mpSession?.isConnected) {
        // Fixed 30 Hz network input cadence (matches server setFixedTimestep!)
        this.netInputAccum += rawDt;
        const netStep = 1 / 30;
        if (this.netInputAccum >= netStep) {
          this.netInputAccum = Math.min(this.netInputAccum - netStep, netStep);
          const cmd = this.prediction.recordAndNextSeq(netStep, input.throttle, input.brake, input.steer, input.handbrake);
          this.mpSession.sendInput(cmd);
        }
        this.prediction.decayVisualOffset(rawDt);

        const roomState = this.mpSession.currentRoom?.state;
        const frozen = roomState?.phase === 'countdown' || roomState?.phase === 'finished';
        this.controller.step(
          rawDt,
          frozen ? { throttle: 0, brake: 1, steer: 0, handbrake: true } : input,
        );

        // Update smooth interpolated remote vehicles
        if (this.remoteCars) {
          const nowMs = performance.now();
          for (const sid of this.mpSession.getRemoteSessionIds()) {
            const pose = this.mpSession.getRemoteInterpolatedPose(sid, nowMs);
            if (pose) {
              this.remoteCars.updateCar(sid, pose, this.latestRemoteScores.get(sid) ?? 0, rawDt);
            }
          }
        }
      } else {
        this.controller.step(rawDt, input);
      }
      const st = this.controller.state;

      if (st.wallImpact > 0.18) {
        this.cameraShake = Math.max(this.cameraShake, st.wallImpact);
      }

      const zone = this.worldMode === 'track' ? getActiveDriftZone(this.trackData, st.trackS) : null;
      if (this.worldMode === 'track' && !this.mpSession) {
        this.scorer.step({
          dt: rawDt,
          speedKmh: st.speedKmh,
          slipAngleDeg: st.slipAngleDeg,
          surface: st.surface,
          zone,
          wallImpact: st.wallImpact,
          wrongWay: st.wrongWay,
        });
      }

      this.syncVehicleVisuals();

      this.vehicleRig.wheels[2].steerPivot.getWorldPosition(this._wheelL);
      this.vehicleRig.wheels[3].steerPivot.getWorldPosition(this._wheelR);
      this._wheelL.y -= this.spec.wheels.rearWheelRadiusM * 0.85;
      this._wheelR.y -= this.spec.wheels.rearWheelRadiusM * 0.85;

      const slipL = st.wheels[2].slipIntensity;
      const slipR = st.wheels[3].slipIntensity;
      const avgRearSlip = Math.max(slipL, slipR);
      const surfProps = SURFACE_CATALOG[st.surfaceId];

      this.effects.update(
        rawDt,
        this.camera,
        this._wheelL,
        this._wheelR,
        slipL,
        slipR,
        surfProps.particleColorHex,
        surfProps.leavesRubberMarks,
        true,
      );

      const rpmRatio =
        (st.rpm - this.spec.engine.idleRpm) / (this.spec.engine.redlineRpm - this.spec.engine.idleRpm);
      this.audio.update(
        rpmRatio,
        input.throttle,
        st.surfaceId === 'asphalt' ? avgRearSlip : avgRearSlip * 0.55,
        true,
      );

      if (
        this.worldMode === 'track' &&
        !this.mpSession &&
        !this.finishTriggered &&
        st.trackS >= this.trackData.totalLength * 0.965 &&
        st.speedMs > 2
      ) {
        this.finishNow();
      }

      this.telemetryTimer += rawDt;
      if (this.telemetryTimer >= 0.05) {
        this.telemetryTimer = 0;
        const diag = this.controller.getDiagnostics();
        this.callbacks.onTelemetry({
          speedKmh: Math.round(st.speedKmh),
          rpm: Math.round(st.rpm),
          maxRpm: this.spec.engine.redlineRpm,
          gear: st.gear,
          steeringNorm:
            -st.steerAngleRad / ((this.spec.suspension.maxSteeringAngleDeg * Math.PI) / 180),
          throttle: input.throttle,
          brake: input.brake,
          handbrake: input.handbrake,
          slipAngleDeg: Math.round(st.slipAngleDeg),
          surface: st.surface,
          surfaceId: st.surfaceId,
          progress:
            this.worldMode === 'track'
              ? Math.max(0, Math.min(1, st.trackS / this.trackData.totalLength))
              : 0,
          distanceMeters: Math.round(st.trackS),
          trackLengthMeters: Math.round(this.trackData.totalLength),
          wrongWay: st.wrongWay,
          cameraMode: this.cameraMode,
          diagnostics: diag,
          score: this.scorer.snapshot(),
        });
      }
    }

    const st = this.controller.state;
    const meta = getTrackMetadata(this.activeTrackId);
    this.skyDome.position.set(st.x, st.y, st.z);
    if (this.screen === 'garage') {
      this.keyLight.position.set(st.x + 8, st.y + 12, st.z + 10);
    } else {
      this.keyLight.position.set(
        st.x + meta.atmosphere.sunDir.x * 85,
        st.y + meta.atmosphere.sunDir.y * 85,
        st.z + meta.atmosphere.sunDir.z * 85,
      );
    }
    this.keyLight.target.position.set(st.x, st.y, st.z);

    if (this.worldMode === 'track') {
      this.trackScene.updateStreaming?.(st.x, st.z);
    }

      this.updateCamera(rawDt);
      this.renderer.render(this.scene, this.camera);
    } catch (err) {
      if (!this.loopErrorLogged) {
        this.loopErrorLogged = true;
        console.error('[DriftEngine] Frame error caught (continuing):', err);
      }
    }

    if (isSoftwareGl) {
      this.afterDraw(this.loop);
    } else {
      this.frameId = requestAnimationFrame(this.loop);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('resize', this.onResizeBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.onPointerDownBound);
    window.removeEventListener('pointermove', this.onPointerMoveBound);
    window.removeEventListener('pointerup', this.onPointerUpBound);
    this.renderer.domElement.removeEventListener('wheel', this.onWheelBound);
    this.audio.dispose();
    this.effects.dispose();
    this.remoteCars?.clearAll();
    this.vehicleRig.dispose();
    this.garageStage.dispose();
    this.trackScene.dispose();
    this.skidpadScene.dispose();
    this.skyDome.geometry.dispose();
    this.skyMat.dispose();
    if (this.scene.environment) {
      this.scene.environment.dispose();
      this.scene.environment = null;
    }
    this.textures.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
