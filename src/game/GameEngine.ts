import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createChunkStreamManager, ChunkStreamManager } from '../world/chunkManager';
import { createLandmarks, LandmarkWorld } from '../world/landmarks';
import {
  getBiome,
  getDistrictName,
  getTerrainHeight,
  getTerrainNormal,
} from '../world/noise';
import { createRoadNetwork, RoadNetwork } from '../world/roads';
import { createSkySystem, SkySystem } from '../world/skyAndAtmosphere';
import { createSplatTerrainMaterial, createTerrainDetailBump } from '../world/terrainShader';
import {
  CameraMode,
  GamePhase,
  HudSnapshot,
  MinimapEntity,
  MISSIONS,
  PROPERTIES,
  VEHICLE_CATALOG,
  WATER_LEVEL,
  WORLD_HALF_SIZE,
  WorldSettings,
} from '../world/types';
import { buildTrainCars, buildVehicleMesh, VehicleEntity } from '../world/vehicles';
import { createOceanSystem, OceanSystem } from '../world/water';
import { createWindUniforms, WindUniforms } from '../world/wind';
import { ProceduralAudio } from './audio';
import {
  applyPropertyPurchase,
  applyVehiclePurchase,
  calculatePassiveIncomePerSec,
  createInitialSave,
  deserializeSave,
  SAVE_STORAGE_KEY,
  SaveState,
  serializeSave,
} from './economy';
import { createPlayerRig, PlayerRig } from './ik';
import {
  computeRooftopMedal,
  computeRooftopPayout,
  DOWNTOWN_HELIPADS,
  evaluateAerialWaypoint,
  PRECISION_TOUCHDOWN_BONUS,
} from './rooftopChallenge';
import {
  evaluateRampLaunch,
  evaluateSpeedTrap,
  SPEED_TRAPS,
  STUNT_RAMPS,
} from './openWorldActivities';

interface PedNPC {
  mesh: THREE.Group;
  x: number;
  z: number;
  angle: number;
  speed: number;
  phase: number;
  turnTimer: number;
}

export class GameEngine {
  private readonly container: HTMLElement;
  private readonly onHudUpdate: (snap: HudSnapshot) => void;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly isSoftwareGl: boolean;

  private readonly wind: WindUniforms;
  private readonly sky: SkySystem;
  private readonly ocean: OceanSystem;
  private readonly roads: RoadNetwork;
  private readonly chunkManager: ChunkStreamManager;
  private readonly landmarks: LandmarkWorld;
  private readonly playerRig: PlayerRig;
  private readonly audio: ProceduralAudio;
  private readonly terrainUniforms: {
    uCloudTime: { value: number };
    uCloudCoverage: { value: number };
    uWaterLevel: { value: number };
    uSunDir: { value: THREE.Vector3 };
  };

  private readonly vehicles: VehicleEntity[] = [];
  private readonly pedestrians: PedNPC[] = [];
  private readonly trainCars: THREE.Group[];
  private readonly ambientChopper: ReturnType<typeof buildVehicleMesh>;
  private readonly rainPoints: THREE.Points;
  private readonly missionBeacon: THREE.Group;
  private readonly missionGroundGroup: THREE.Group;
  private readonly missionPadGroup: THREE.Group;
  private readonly missionRingGroup: THREE.Group;

  private trainT = 0;
  private phase: GamePhase = 'title';
  private save: SaveState;
  private settings: WorldSettings = {
    timeOfDay: 15.8,
    autoCycleTime: false,
    weather: 'clear',
    windStrength: 0.78,
    waveHeight: 0.9,
    streamRadius: 3,
    quality: 'high',
    ikDebug: false,
    muted: false,
  };

  // Player kinematic state
  private px = 0;
  private py = 4.7;
  private pz = 28;
  private pvx = 0;
  private pvy = 0;
  private pvz = 0;
  private pHeading = Math.PI; // Facing north straight down Meridian Avenue toward skyscrapers!
  private gaitPhase = 0;
  private isGrounded = true;
  private isSwimming = false;
  private isParachuting = false;
  private isCrouching = false;
  private hp = 100;
  private maxHp = 100;
  private stamina = 100;
  private activeVehicle: VehicleEntity | null = null;
  private vehicleBoost = 100;
  private isBoosting = false;
  private isVehicleAirborne = false;
  private rampCooldowns = new Map<string, number>();
  private trapCooldowns = new Map<string, number>();
  private wantedStars = 0;
  private wantedTimer = 0;

  // Camera rig state
  private cameraMode: CameraMode = 'chase';
  private camYaw = 0;
  private camPitch = 0.14;
  private isDraggingCam = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private camPos = new THREE.Vector3(0, 8.2, 36);
  private camLook = new THREE.Vector3(0, 6.2, 16);
  private shakeTrauma = 0;

  // Mission state
  private activeMission: {
    id: string;
    step: number;
    timeLeft: number;
    precisionTouchdowns: number;
  } | null = null;
  private toastText: string | null = null;
  private toastTimer = 0;

  // Input state
  private keys = new Set<string>();
  private justPressed = new Set<string>();

  // Loop & timing
  private frameId = 0;
  private disposed = false;
  private lastTime = performance.now();
  private elapsed = 0;
  private hudTimer = 0;
  private chunkTimer = 0;
  private chunksLoaded = 0;
  private incomeAccum = 0;
  private fps = 60;
  private fpsFrames = 0;
  private fpsTimer = 0;
  private lastLeftFootY = 0;
  private lastRightFootY = 0;

  // Reusable scratch objects (zero GC inside animation loop)
  private readonly _tmpVec = new THREE.Vector3();
  private readonly _tmpVec2 = new THREE.Vector3();
  private readonly _tmpLook = new THREE.Vector3();

  constructor(container: HTMLElement, onHudUpdate: (snap: HudSnapshot) => void, autostart = false) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.audio = new ProceduralAudio();

    // Detect software WebGL (SwiftShader / llvmpipe) to pace loop safely without changing scene content
    this.isSoftwareGl = (() => {
      try {
        const probe = document.createElement('canvas');
        const gl = probe.getContext('webgl2');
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

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2('#a7cce6', 0.00052);

    // Zero-dependency procedural studio environment reflections for PBR cars/glass
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      62,
      (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight),
      0.2,
      5200
    );

    // Load save state if available
    const saved = deserializeSave(typeof localStorage !== 'undefined' ? localStorage.getItem(SAVE_STORAGE_KEY) : null);
    this.save = saved ?? createInitialSave();
    this.settings.timeOfDay = this.save.timeOfDay;
    this.px = this.save.x;
    this.pz = this.save.z;
    this.py = Math.max(WATER_LEVEL + 0.5, getTerrainHeight(this.px, this.pz) + 0.2);

    // Initialize all 10 Core World Technologies
    this.wind = createWindUniforms();
    this.sky = createSkySystem(this.scene, this.isSoftwareGl);
    this.ocean = createOceanSystem();
    this.scene.add(this.ocean.mesh);

    this.roads = createRoadNetwork();
    this.scene.add(this.roads.group);

    this.terrainUniforms = {
      uCloudTime: { value: 0 },
      uCloudCoverage: { value: 0.42 },
      uWaterLevel: { value: WATER_LEVEL },
      uSunDir: { value: new THREE.Vector3(0.5, 0.5, -0.5) },
    };
    const bumpTex = createTerrainDetailBump();
    const terrainMat = createSplatTerrainMaterial(this.terrainUniforms, this.wind, bumpTex);

    this.chunkManager = createChunkStreamManager(terrainMat, this.wind, this.roads, this.isSoftwareGl);
    this.scene.add(this.chunkManager.group);
    this.chunksLoaded = this.chunkManager.update(this.px, this.pz, this.settings.streamRadius, 1.0);

    this.landmarks = createLandmarks(this.wind);
    this.scene.add(this.landmarks.group);
    // Sync previously collected stashes
    for (const s of this.landmarks.stashes) {
      if (this.save.collectedStashes.includes(s.id)) {
        s.collected = true;
        s.mesh.visible = false;
      }
    }

    // Player articulated IK character
    this.playerRig = createPlayerRig();
    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pHeading;
    this.scene.add(this.playerRig.root);

    // Mission beacon assembly (ground column, rooftop touchdown halo, vertical aerial sky-gate)
    this.missionBeacon = new THREE.Group();

    this.missionGroundGroup = new THREE.Group();
    const beaconCyl = new THREE.Mesh(
      new THREE.CylinderGeometry(5.5, 5.5, 48, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beaconCyl.position.y = 24;
    const beaconRing = new THREE.Mesh(
      new THREE.TorusGeometry(5.8, 0.35, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    beaconRing.rotation.x = Math.PI / 2;
    beaconRing.position.y = 0.8;
    this.missionGroundGroup.add(beaconCyl, beaconRing);

    this.missionPadGroup = new THREE.Group();
    const padCol = new THREE.Mesh(
      new THREE.CylinderGeometry(7.2, 7.2, 68, 20, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.28,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    padCol.position.y = 34;
    const padHalo = new THREE.Mesh(
      new THREE.TorusGeometry(8.1, 0.52, 10, 32),
      new THREE.MeshBasicMaterial({ color: 0x34d399 })
    );
    padHalo.rotation.x = Math.PI / 2;
    padHalo.position.y = 0.45;
    const padInnerHalo = new THREE.Mesh(
      new THREE.TorusGeometry(5.6, 0.28, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    padInnerHalo.rotation.x = Math.PI / 2;
    padInnerHalo.position.y = 0.7;
    const padDiamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(2.4, 0),
      new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
    );
    padDiamond.position.y = 14;
    this.missionPadGroup.add(padCol, padHalo, padInnerHalo, padDiamond);

    this.missionRingGroup = new THREE.Group();
    const skyGateOuter = new THREE.Mesh(
      new THREE.TorusGeometry(9.5, 0.62, 12, 32),
      new THREE.MeshBasicMaterial({ color: 0xf59e0b })
    );
    const skyGateInner = new THREE.Mesh(
      new THREE.TorusGeometry(8.3, 0.26, 8, 28),
      new THREE.MeshBasicMaterial({ color: 0xfef08a })
    );
    this.missionRingGroup.add(skyGateOuter, skyGateInner);

    this.missionBeacon.add(this.missionGroundGroup, this.missionPadGroup, this.missionRingGroup);
    this.missionBeacon.visible = false;
    this.scene.add(this.missionBeacon);

    // Storm rain particle pool (650 streaks)
    const rainCount = 650;
    const rainPos = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      rainPos[i * 3] = (Math.random() - 0.5) * 90;
      rainPos[i * 3 + 1] = Math.random() * 45;
      rainPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    this.rainPoints = new THREE.Points(
      rainGeo,
      new THREE.PointsMaterial({ color: 0xcbd5e1, size: 0.32, transparent: true, opacity: 0.55 })
    );
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);

    // Spawn fleet of playable vehicles + AI traffic + police + pedestrians + train
    this.spawnInitialFleet();
    this.spawnTrafficAndPolice();
    this.spawnPedestrians();

    this.trainCars = buildTrainCars();
    for (const c of this.trainCars) this.scene.add(c);

    this.ambientChopper = buildVehicleMesh('helicopter', '#2a4a7f');
    this.scene.add(this.ambientChopper.group);

    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    if (autostart) {
      this.startGame();
    } else {
      document.body.dataset.state = 'title';
      this.pushHud();
    }

    this.lastTime = performance.now();
    this.tick();
  }

  private createVehicleEntity(
    id: string,
    configId: string,
    x: number,
    z: number,
    heading: number,
    paintOverride?: string,
    opts?: { isAI?: boolean; isPolice?: boolean; aiRoadIdx?: number; aiT?: number }
  ): VehicleEntity {
    const config = VEHICLE_CATALOG.find((v) => v.id === configId) ?? VEHICLE_CATALOG[0];
    const paint = paintOverride ?? config.color;
    const built = buildVehicleMesh(config.category, paint);
    const isBoat = config.category === 'boat' || config.category === 'yacht';
    const y = isBoat ? WATER_LEVEL + 0.25 : Math.max(WATER_LEVEL + 0.5, getTerrainHeight(x, z) + 0.16);
    built.group.position.set(x, y, z);
    built.group.rotation.y = heading;
    this.scene.add(built.group);

    const entity: VehicleEntity = {
      id,
      config,
      mesh: built.group,
      bodyPaintMats: built.bodyPaintMats,
      wheels: built.wheels,
      rotorMain: built.rotorMain,
      rotorTail: built.rotorTail,
      lightbarRed: built.lightbarRed,
      lightbarBlue: built.lightbarBlue,
      headlights: built.headlights,
      x,
      y,
      z,
      vx: 0,
      vy: 0,
      vz: 0,
      heading,
      pitch: 0,
      roll: 0,
      speed: 0,
      steerAngle: 0,
      fuel: 100,
      health: 100,
      ...opts,
    };
    this.vehicles.push(entity);
    return entity;
  }

  private spawnInitialFleet() {
    // Hero sports car parked directly ahead on Meridian Avenue for immediate visual impact!
    this.createVehicleEntity('hero_car', 'apex_gt', 5.2, 16, Math.PI, this.save.selectedPaint);
    // All-terrain SUV by plaza
    this.createVehicleEntity('plaza_suv', 'terra_4x4', -14, 20, Math.PI * 0.85);
    // Police interceptor parked on the coastal avenue
    this.createVehicleEntity('coast_cop', 'patrol_v8', 24, 42, -Math.PI * 0.45);
    // Helicopter parked squarely on the beachfront Coastal Helipad facing north toward downtown
    const beachPad = this.landmarks.helipads.find((p) => p.id === 'pad_beach_launch');
    const beachHeli = this.createVehicleEntity(
      'beach_heli',
      'skylark_heli',
      beachPad?.x ?? -26,
      beachPad?.z ?? 48,
      Math.atan2(-8, -44)
    );
    if (beachPad) {
      beachHeli.y = beachPad.y + 0.06;
      beachHeli.mesh.position.y = beachHeli.y;
    }
    // Private jet ready on Mesa Airfield runway
    this.createVehicleEntity('mesa_jet', 'aero_jet', 216, 66, Math.PI / 2);
    // Speedboat & Luxury Yacht moored at Solstice Harbor
    this.createVehicleEntity('harbor_boat', 'nautica_gt', -144, 210, Math.PI);
    this.createVehicleEntity('harbor_yacht', 'solstice_yacht', -182, 232, Math.PI * 0.65);

    // Outer hub fleet so players always find fast rides across the 3.6km continent
    this.createVehicleEntity('raceway_gt', 'apex_gt', 680, 352, Math.PI / 2, '#f59e0b');
    this.createVehicleEntity('canyon_suv', 'terra_4x4', 762, -238, -Math.PI * 0.4, '#b45309');
    this.createVehicleEntity('timber_suv', 'terra_4x4', -665, -512, 0.5, '#1e3a2f');
    this.createVehicleEntity('alpine_heli', 'skylark_heli', -180, -662, Math.PI);
    this.createVehicleEntity('port_boat', 'nautica_gt', 410, 965, 0, '#0284c7');
    this.createVehicleEntity('sunset_boat', 'nautica_gt', -650, 740, -Math.PI * 0.6, '#e11d48');
    this.createVehicleEntity('sunset_car', 'apex_gt', -740, 675, Math.PI * 0.1, '#0ea5e9');
  }

  private spawnTrafficAndPolice() {
    const colors = ['#475569', '#64748b', '#991b1b', '#1e40af', '#cbd5e1', '#78350f', '#0f766e', '#d97706'];
    // Inner coastal loop traffic (6 cars)
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const pt = this.roads.roads[0].curve.getPointAt(t);
      const isPolice = i % 3 === 2;
      this.createVehicleEntity(
        `ai_car_${i}`,
        isPolice ? 'patrol_v8' : i % 2 === 0 ? 'apex_gt' : 'terra_4x4',
        pt.x,
        pt.z,
        0,
        isPolice ? '#1e293b' : colors[i % colors.length],
        { isAI: true, isPolice, aiRoadIdx: 0, aiT: t }
      );
    }

    // Grand Coastal Expressway high-speed traffic (8 cars)
    const expIdx = this.roads.roads.findIndex((r) => r.id === 'grand_expressway');
    if (expIdx >= 0) {
      for (let i = 0; i < 8; i++) {
        const t = i / 8;
        const pt = this.roads.roads[expIdx].curve.getPointAt(t);
        const isPolice = i % 4 === 3;
        this.createVehicleEntity(
          `ai_exp_${i}`,
          isPolice ? 'patrol_v8' : i % 2 === 0 ? 'apex_gt' : 'terra_4x4',
          pt.x,
          pt.z,
          0,
          isPolice ? '#1e293b' : colors[(i + 2) % colors.length],
          { isAI: true, isPolice, aiRoadIdx: expIdx, aiT: t }
        );
      }
    }

    // Solstice Speedway AI race pack (4 fast coupes ripping laps!)
    const rwIdx = this.roads.roads.findIndex((r) => r.id === 'raceway_oval');
    if (rwIdx >= 0) {
      const rwColors = ['#ef4444', '#f59e0b', '#38bdf8', '#10b981'];
      for (let i = 0; i < 4; i++) {
        const t = i / 4;
        const pt = this.roads.roads[rwIdx].curve.getPointAt(t);
        this.createVehicleEntity(`ai_race_${i}`, 'apex_gt', pt.x, pt.z, 0, rwColors[i], {
          isAI: true,
          aiRoadIdx: rwIdx,
          aiT: t,
        });
      }
    }
  }

  private spawnPedestrians() {
    const shirtColors = [0x3b82f6, 0xe11d48, 0x10b981, 0xf59e0b, 0x8b5cf6, 0xf1f5f9];
    for (let i = 0; i < 16; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.72, 0.26),
        new THREE.MeshStandardMaterial({ color: shirtColors[i % shirtColors.length], roughness: 0.8 })
      );
      body.position.y = 1.1;
      const legs = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.74, 0.22),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9 })
      );
      legs.position.y = 0.37;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xd8a886, roughness: 0.65 })
      );
      head.position.y = 1.62;
      g.add(legs, body, head);

      const x = (Math.random() - 0.5) * 140;
      const z = -90 + Math.random() * 145;
      const y = Math.max(WATER_LEVEL + 0.5, getTerrainHeight(x, z));
      g.position.set(x, y, z);
      this.scene.add(g);

      this.pedestrians.push({
        mesh: g,
        x,
        z,
        angle: Math.random() * Math.PI * 2,
        speed: 1.5 + Math.random() * 1.4,
        phase: Math.random() * 6,
        turnTimer: 2 + Math.random() * 4,
      });
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    const canvas = this.renderer.domElement;
    canvas.addEventListener('mousedown', this.handleMouseDown);
    window.addEventListener('mouseup', this.handleMouseUp);
    window.addEventListener('mousemove', this.handleMouseMove);
    canvas.addEventListener('wheel', this.handleWheel, { passive: true });
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  }

  private handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private handleKeyDown = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
      return;
    }
    const code = e.code;
    if (!this.keys.has(code)) this.justPressed.add(code);
    this.keys.add(code);

    if (this.phase === 'title' && (code === 'Enter' || code === 'Space')) {
      e.preventDefault();
      this.startGame();
      return;
    }

    if (this.phase === 'playing') {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
        e.preventDefault();
      }
      if (code === 'Escape' || code === 'KeyP') this.pauseGame();
      else if (code === 'KeyV') this.cycleCamera();
      else if (code === 'KeyH' && this.activeVehicle) {
        this.audio.playHorn();
        this.showToast('Horn');
      }
    } else if (this.phase === 'paused' && (code === 'Escape' || code === 'KeyP')) {
      this.resumeGame();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleBlur = () => {
    this.keys.clear();
    this.isDraggingCam = false;
  };

  private handleMouseDown = (e: MouseEvent) => {
    if (this.phase !== 'playing') return;
    this.isDraggingCam = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.audio.unlock();
  };

  private handleMouseUp = () => {
    this.isDraggingCam = false;
  };

  private handleMouseMove = (e: MouseEvent) => {
    if (!this.isDraggingCam || this.phase !== 'playing') return;
    const dx = e.clientX - this.lastMouseX;
    const dy = e.clientY - this.lastMouseY;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    this.camYaw -= dx * 0.0055;
    this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * 0.0045, -0.15, 1.05);
  };

  private handleWheel = (e: WheelEvent) => {
    if (this.phase !== 'playing') return;
    if (e.deltaY > 0 && this.cameraMode === 'close') this.cameraMode = 'chase';
    else if (e.deltaY < 0 && this.cameraMode === 'chase') this.cameraMode = 'close';
  };

  private showToast(msg: string) {
    this.toastText = msg;
    this.toastTimer = 2.8;
  }

  public startGame() {
    this.audio.unlock();
    this.phase = 'playing';
    document.body.dataset.state = 'playing';
    this.keys.clear();
    this.justPressed.clear();
    if (!this.activeVehicle) {
      this.camYaw = 0;
      this.camPitch = 0.14;
      this.camPos.set(this.px, this.py + 3.4, this.pz + 7.6);
      this.camLook.set(this.px, this.py + 1.6, this.pz - 6.0);
    }
    (document.activeElement as HTMLElement | null)?.blur?.();
    this.pushHud();
  }

  public pauseGame() {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    document.body.dataset.state = 'paused';
    this.keys.clear();
    this.pushHud();
  }

  public resumeGame() {
    if (this.phase !== 'paused') return;
    this.phase = 'playing';
    document.body.dataset.state = 'playing';
    this.lastTime = performance.now();
    this.pushHud();
  }

  public returnToTitle() {
    this.phase = 'title';
    document.body.dataset.state = 'title';
    this.pushHud();
  }

  public restartGame() {
    this.activeVehicle = null;
    this.playerRig.root.visible = true;
    this.hp = 100;
    this.stamina = 100;
    this.wantedStars = 0;
    this.activeMission = null;
    this.missionBeacon.visible = false;
    this.px = 0;
    this.pz = 28;
    this.py = getTerrainHeight(this.px, this.pz) + 0.16;
    this.pvx = this.pvy = this.pvz = 0;
    this.pHeading = Math.PI;
    this.camYaw = 0;
    this.startGame();
  }

  public updateSettings(partial: Partial<WorldSettings>) {
    this.settings = { ...this.settings, ...partial };
    if (partial.muted !== undefined) this.audio.setMuted(partial.muted);
    if (partial.quality) {
      const q = partial.quality;
      const scale = q === 'ultra' ? 1.3 : q === 'high' ? 1.0 : q === 'medium' ? 0.72 : 0.45;
      this.chunksLoaded = this.chunkManager.update(this.px, this.pz, this.settings.streamRadius, scale);
    }
    this.pushHud();
  }

  public cycleCamera() {
    const modes: CameraMode[] = ['chase', 'close', 'first-person', 'drone'];
    const idx = modes.indexOf(this.cameraMode);
    this.cameraMode = modes[(idx + 1) % modes.length];
    this.pushHud();
  }

  public applyPaint(hex: string) {
    this.save.selectedPaint = hex;
    const target = this.activeVehicle ?? this.vehicles.find((v) => v.id === 'hero_car');
    if (target) {
      for (const m of target.bodyPaintMats) m.color.set(hex);
    }
    this.showToast('Custom paint applied');
    this.pushHud();
  }

  public repairCurrentVehicle() {
    if (!this.activeVehicle) return;
    if (this.save.cash < 250) {
      this.showToast('Need $250 to repair');
      return;
    }
    this.save.cash -= 250;
    this.activeVehicle.health = 100;
    this.activeVehicle.fuel = 100;
    this.showToast('Vehicle repaired & refueled');
    this.pushHud();
  }

  public buyOrSpawnVehicle(vehicleId: string) {
    const res = applyVehiclePurchase(this.save, vehicleId);
    const alreadyOwned = this.save.ownedVehicles.includes(vehicleId);
    if (!alreadyOwned && res === this.save) {
      this.showToast('Insufficient funds');
      return;
    }
    this.save = res;
    const cfg = VEHICLE_CATALOG.find((v) => v.id === vehicleId)!;
    const isBoat = cfg.category === 'boat' || cfg.category === 'yacht';
    const spawnX = isBoat ? -144 : this.px + Math.sin(this.pHeading) * 8;
    const spawnZ = isBoat ? 210 : this.pz + Math.cos(this.pHeading) * 8;
    const veh = this.createVehicleEntity(
      `spawn_${Date.now()}`,
      vehicleId,
      spawnX,
      spawnZ,
      this.pHeading,
      this.save.selectedPaint
    );
    if (isBoat) {
      this.teleportTo(spawnX, spawnZ + 2);
      this.enterVehicle(veh);
    } else {
      this.showToast(`${cfg.name} delivered nearby`);
    }
    this.saveGame(true);
    this.pushHud();
  }

  public buyProperty(propertyId: string) {
    const next = applyPropertyPurchase(this.save, propertyId);
    if (next === this.save) {
      this.showToast('Cannot purchase property');
      return;
    }
    this.save = next;
    const prop = PROPERTIES.find((p) => p.id === propertyId)!;
    this.audio.playMissionComplete();
    this.showToast(`Purchased ${prop.name}`);
    this.saveGame(true);
    this.pushHud();
  }

  private getSupportSurfaceY(x: number, z: number, currentY: number, includeRoads = true): number {
    const gY = getTerrainHeight(x, z);
    let surf = gY;
    if (includeRoads) {
      const roadInfo = this.roads.distanceToNearestRoad(x, z);
      if (roadInfo.road && roadInfo.dist < roadInfo.road.width * 0.54) {
        surf = Math.max(surf, roadInfo.y);
      }
    }
    for (const pad of this.landmarks.helipads) {
      if (Math.hypot(x - pad.x, z - pad.z) <= pad.radius && currentY >= pad.y - 1.6) {
        surf = Math.max(surf, pad.y + 0.05);
      }
    }
    return surf;
  }

  private positionMissionBeacon(mDef: (typeof MISSIONS)[number], stepIdx: number) {
    const wp = mDef.waypoints[stepIdx];
    const kind = wp.kind ?? 'ground';
    const wpY = wp.y ?? Math.max(WATER_LEVEL, getTerrainHeight(wp.x, wp.z));
    this.missionBeacon.visible = true;
    this.missionBeacon.position.set(wp.x, wpY, wp.z);
    this.missionGroundGroup.visible = kind === 'ground';
    this.missionPadGroup.visible = kind === 'pad';
    this.missionRingGroup.visible = kind === 'ring';

    if (kind === 'ring') {
      const prev = stepIdx > 0 ? mDef.waypoints[stepIdx - 1] : null;
      const next = stepIdx + 1 < mDef.waypoints.length ? mDef.waypoints[stepIdx + 1] : null;
      const fromX = prev ? prev.x : this.px;
      const fromZ = prev ? prev.z : this.pz;
      const toX = next ? next.x : wp.x;
      const toZ = next ? next.z : wp.z;
      const dirX = toX - fromX;
      const dirZ = toZ - fromZ;
      this.missionBeacon.rotation.set(0, Math.atan2(dirX, dirZ), 0);
    } else {
      this.missionBeacon.rotation.set(0, 0, 0);
    }
  }

  public startMission(missionId: string) {
    const m = MISSIONS.find((x) => x.id === missionId);
    if (!m) return;
    this.activeMission = { id: m.id, step: 0, timeLeft: m.timeLimit, precisionTouchdowns: 0 };
    this.positionMissionBeacon(m, 0);
    this.showToast(`Mission started: ${m.title}`);
    this.pushHud();
  }

  public launchRooftopChallengeInHeli() {
    if (this.phase === 'title' || this.phase === 'paused') {
      this.phase = 'playing';
      document.body.dataset.state = 'playing';
    }
    const pad = this.landmarks.helipads.find((p) => p.id === 'pad_beach_launch') ?? {
      x: DOWNTOWN_HELIPADS[0].x,
      z: DOWNTOWN_HELIPADS[0].z,
      y: Math.max(WATER_LEVEL + 0.5, getTerrainHeight(-26, 48)) + 0.25,
    };

    let heli = this.vehicles.find((v) => v.id === 'beach_heli' || v.config.category === 'helicopter');
    if (!heli) {
      heli = this.createVehicleEntity('beach_heli', 'skylark_heli', pad.x, pad.z, Math.atan2(-8, -44));
    }
    const heading = Math.atan2(-34 - pad.x, 4 - pad.z); // Face straight toward Midtown West Roof
    heli.x = pad.x;
    heli.z = pad.z;
    heli.y = pad.y + 0.06;
    heli.vx = heli.vy = heli.vz = 0;
    heli.speed = 0;
    heli.pitch = heli.roll = 0;
    heli.heading = heading;
    heli.fuel = 100;
    heli.health = 100;
    heli.mesh.position.set(heli.x, heli.y, heli.z);
    heli.mesh.rotation.order = 'YXZ';
    heli.mesh.rotation.set(0, heli.heading, 0);

    this.px = heli.x;
    this.py = heli.y;
    this.pz = heli.z;
    this.pHeading = heli.heading;
    this.enterVehicle(heli);
    this.camYaw = heli.heading + Math.PI;
    this.camPitch = -0.14;
    this.camPos.set(
      heli.x + Math.sin(this.camYaw) * 14.5,
      heli.y + 3.2,
      heli.z + Math.cos(this.camYaw) * 14.5
    );
    this.camLook.set(
      heli.x - Math.sin(this.camYaw) * 24,
      heli.y + 12.5,
      heli.z - Math.cos(this.camYaw) * 24
    );
    this.chunksLoaded = this.chunkManager.update(this.px, this.pz, this.settings.streamRadius, 1.0);
    this.startMission('rooftop_circuit');
  }

  public teleportTo(x: number, z: number, facingYaw?: number) {
    if (this.activeVehicle) this.exitVehicle();
    this.px = x;
    this.pz = z;
    this.py = Math.max(WATER_LEVEL + 0.5, getTerrainHeight(x, z) + 0.25);
    this.pvx = this.pvy = this.pvz = 0;
    if (facingYaw !== undefined) {
      this.camYaw = facingYaw;
      this.pHeading = facingYaw + Math.PI;
    }
    this.camPitch = 0.08;
    const dist = this.cameraMode === 'drone' ? 28 : this.cameraMode === 'close' ? 4.4 : 7.2;
    const heightOffset = this.cameraMode === 'drone' ? 16 : 2.3;
    const cx = this.px + Math.sin(this.camYaw) * dist * Math.cos(this.camPitch);
    const cz = this.pz + Math.cos(this.camYaw) * dist * Math.cos(this.camPitch);
    const cy = Math.max(getTerrainHeight(cx, cz) + 1.4, this.py + heightOffset + Math.sin(this.camPitch) * dist);
    this.camPos.set(cx, cy, cz);
    this.camLook.set(
      this.px - Math.sin(this.camYaw) * 4.5,
      this.py + 1.6,
      this.pz - Math.cos(this.camYaw) * 4.5
    );
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    this.chunksLoaded = this.chunkManager.update(this.px, this.pz, this.settings.streamRadius, 1.0);
    this.pushHud();
  }

  public saveGame(silent = false) {
    this.save.x = this.px;
    this.save.y = this.py;
    this.save.z = this.pz;
    this.save.timeOfDay = this.settings.timeOfDay;
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, serializeSave(this.save));
      if (!silent) this.showToast('Game saved locally');
    } catch {
      if (!silent) this.showToast('Save unavailable');
    }
  }

  public loadGame() {
    const loaded = deserializeSave(localStorage.getItem(SAVE_STORAGE_KEY));
    if (!loaded) {
      this.showToast('No save found');
      return;
    }
    this.save = loaded;
    this.settings.timeOfDay = loaded.timeOfDay;
    this.teleportTo(loaded.x, loaded.z);
    this.showToast('Save loaded');
  }

  private enterVehicle(veh: VehicleEntity) {
    this.activeVehicle = veh;
    veh.isAI = false;
    this.playerRig.root.visible = false;
    this.isParachuting = false;
    this.isSwimming = false;
    this.camYaw = veh.heading + Math.PI;
    this.showToast(`Piloting ${veh.config.name}`);
  }

  private exitVehicle() {
    if (!this.activeVehicle) return;
    const veh = this.activeVehicle;
    const sideX = Math.cos(veh.heading) * 2.8;
    const sideZ = -Math.sin(veh.heading) * 2.8;
    this.px = veh.x + sideX;
    this.pz = veh.z + sideZ;
    this.py = veh.y + 0.6;
    const surfY = this.getSupportSurfaceY(this.px, this.pz, this.py, false);
    if (this.py - surfY > 10 && (veh.config.category === 'helicopter' || veh.config.category === 'jet')) {
      this.isParachuting = true;
      this.showToast('Parachute deployed');
    } else if (this.py <= surfY + 1.2) {
      this.py = surfY;
      this.isGrounded = true;
    }
    this.activeVehicle = null;
    this.playerRig.root.visible = true;
    this.pvx = this.pvz = 0;
    this.pvy = 0;
  }

  private findNearestVehicle(maxDist = 6.2): VehicleEntity | null {
    let best: VehicleEntity | null = null;
    let bestD = maxDist;
    for (const v of this.vehicles) {
      const d = Math.hypot(v.x - this.px, v.z - this.pz);
      if (d < bestD && Math.abs(v.y - this.py) < 6) {
        bestD = d;
        best = v;
      }
    }
    return best;
  }

  private findNearestProperty(maxDist = 9): (typeof PROPERTIES)[number] | null {
    for (const p of PROPERTIES) {
      if (!this.save.ownedProperties.includes(p.id) && Math.hypot(p.x - this.px, p.z - this.pz) < maxDist) {
        return p;
      }
    }
    return null;
  }

  private resolveBuildingCollision(x: number, z: number, y: number, radius: number): { x: number; z: number; hit: boolean } {
    let rx = x;
    let rz = z;
    let hit = false;
    for (const c of this.landmarks.colliders) {
      if (y > c.maxY) continue;
      if (rx + radius > c.minX && rx - radius < c.maxX && rz + radius > c.minZ && rz - radius < c.maxZ) {
        const dl = Math.abs(rx + radius - c.minX);
        const dr = Math.abs(c.maxX - (rx - radius));
        const dt = Math.abs(rz + radius - c.minZ);
        const db = Math.abs(c.maxZ - (rz - radius));
        const m = Math.min(dl, dr, dt, db);
        if (m === dl) rx = c.minX - radius;
        else if (m === dr) rx = c.maxX + radius;
        else if (m === dt) rz = c.minZ - radius;
        else rz = c.maxZ + radius;
        hit = true;
      }
    }
    return { x: rx, z: rz, hit };
  }

  private isNearLaunchPad(): boolean {
    const pad = this.landmarks.helipads.find((p) => p.id === 'pad_beach_launch');
    if (!pad) return false;
    return Math.hypot(this.px - pad.x, this.pz - pad.z) <= pad.radius + 5.5 && Math.abs(this.py - pad.y) <= 6;
  }

  private updatePlayer(dt: number) {
    if (this.justPressed.has('KeyE')) {
      const nearVeh = this.findNearestVehicle();
      const nearProp = this.findNearestProperty();
      if (nearVeh) {
        this.enterVehicle(nearVeh);
        return;
      } else if (nearProp) {
        this.buyProperty(nearProp.id);
      } else if (!this.activeMission && this.isNearLaunchPad()) {
        this.launchRooftopChallengeInHeli();
        return;
      }
    }

    const fwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const str = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const sprinting = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    this.isCrouching = this.keys.has('KeyC');

    // Camera-relative movement direction
    const forwardX = -Math.sin(this.camYaw);
    const forwardZ = -Math.cos(this.camYaw);
    const rightX = Math.cos(this.camYaw);
    const rightZ = -Math.sin(this.camYaw);

    let moveX = forwardX * fwd + rightX * str;
    let moveZ = forwardZ * fwd + rightZ * str;
    const mag = Math.hypot(moveX, moveZ);
    if (mag > 0.01) {
      moveX /= mag;
      moveZ /= mag;
      const targetHeading = Math.atan2(moveX, moveZ);
      let diff = targetHeading - this.pHeading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.pHeading += diff * Math.min(1, dt * 11);
    }

    const targetSpeed = mag > 0.01
      ? this.isParachuting
        ? 11
        : this.isSwimming
          ? 5.2
          : this.isCrouching
            ? 3.8
            : sprinting && this.stamina > 8
              ? 12.2
              : 7.4
      : 0;

    if (sprinting && mag > 0.01 && !this.isSwimming) {
      this.stamina = Math.max(0, this.stamina - 18 * dt);
    } else {
      this.stamina = Math.min(100, this.stamina + 14 * dt);
    }

    const accel = 1 - Math.exp(-10 * dt);
    this.pvx = THREE.MathUtils.lerp(this.pvx, moveX * targetSpeed, accel);
    this.pvz = THREE.MathUtils.lerp(this.pvz, moveZ * targetSpeed, accel);

    this.px = THREE.MathUtils.clamp(this.px + this.pvx * dt, -WORLD_HALF_SIZE + 12, WORLD_HALF_SIZE - 12);
    this.pz = THREE.MathUtils.clamp(this.pz + this.pvz * dt, -WORLD_HALF_SIZE + 12, WORLD_HALF_SIZE - 12);

    const col = this.resolveBuildingCollision(this.px, this.pz, this.py, 0.55);
    this.px = col.x;
    this.pz = col.z;

    const surfaceY = this.getSupportSurfaceY(this.px, this.pz, this.py, true);
    const waveY = this.ocean.sampleWaveHeight(this.px, this.pz, this.elapsed, this.settings.waveHeight);

    this.isSwimming = surfaceY < WATER_LEVEL - 0.85 && this.py <= waveY + 0.65;

    if (this.isSwimming) {
      this.isGrounded = false;
      this.isParachuting = false;
      this.py = THREE.MathUtils.lerp(this.py, waveY - 0.35, 1 - Math.exp(-6 * dt));
      this.pvy = 0;
    } else {
      const gravity = this.isParachuting ? -4.2 : -22;
      this.pvy += gravity * dt;
      if (this.isGrounded && this.justPressed.has('Space')) {
        this.pvy = 8.4;
        this.isGrounded = false;
      }
      this.py += this.pvy * dt;
      if (this.py <= surfaceY) {
        this.py = surfaceY;
        this.pvy = 0;
        this.isGrounded = true;
        this.isParachuting = false;
      }
    }

    const horizSpeed = Math.hypot(this.pvx, this.pvz);
    this.gaitPhase += horizSpeed * dt * 1.45;

    // Sample real terrain heights under left & right feet for 2-bone IK grounding!
    const perpX = Math.cos(this.pHeading) * 0.16;
    const perpZ = -Math.sin(this.pHeading) * 0.16;
    const leftGround = getTerrainHeight(this.px - perpX, this.pz - perpZ);
    const rightGround = getTerrainHeight(this.px + perpX, this.pz + perpZ);
    const leftOffset = THREE.MathUtils.clamp(leftGround - surfaceY, -0.35, 0.35);
    const rightOffset = THREE.MathUtils.clamp(rightGround - surfaceY, -0.35, 0.35);

    this.playerRig.root.position.set(this.px, this.py, this.pz);
    this.playerRig.root.rotation.y = this.pHeading;
    const ikOut = this.playerRig.updatePose({
      dt,
      speed: horizSpeed,
      isGrounded: this.isGrounded,
      isSwimming: this.isSwimming,
      isParachuting: this.isParachuting,
      isCrouching: this.isCrouching,
      gaitPhase: this.gaitPhase,
      leftFootGroundOffset: leftOffset,
      rightFootGroundOffset: rightOffset,
      ikDebug: this.settings.ikDebug,
    });
    this.lastLeftFootY = ikOut.leftFootY;
    this.lastRightFootY = ikOut.rightFootY;
  }

  private updatePlayerVehicle(dt: number) {
    const v = this.activeVehicle!;
    if (this.justPressed.has('KeyE')) {
      this.exitVehicle();
      return;
    }

    const throttle = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    const steer = (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);
    const brake = this.keys.has('Space');
    const ascend = (this.keys.has('Space') || this.keys.has('KeyQ') ? 1 : 0) -
      (this.keys.has('KeyC') || this.keys.has('ShiftLeft') ? 1 : 0);

    const cat = v.config.category;

    if (this.justPressed.has('KeyF') && cat === 'helicopter' && !this.activeMission && this.isNearLaunchPad()) {
      this.startMission('rooftop_circuit');
    }

    if (cat === 'helicopter') {
      // Helicopter flight physics with lift, pitch, roll, spinning rotors, and solid rooftop helipad landings
      v.speed = THREE.MathUtils.lerp(v.speed, throttle * v.config.maxSpeed, 1 - Math.exp(-2.8 * dt));
      v.heading += steer * v.config.turnRate * dt;
      v.vx = Math.sin(v.heading) * v.speed;
      v.vz = Math.cos(v.heading) * v.speed;
      v.vy = THREE.MathUtils.lerp(v.vy, ascend * 18, 1 - Math.exp(-4.5 * dt));
      v.x = THREE.MathUtils.clamp(v.x + v.vx * dt, -WORLD_HALF_SIZE, WORLD_HALF_SIZE);
      v.z = THREE.MathUtils.clamp(v.z + v.vz * dt, -WORLD_HALF_SIZE, WORLD_HALF_SIZE);
      const minSurface = Math.max(WATER_LEVEL + 0.6, this.getSupportSurfaceY(v.x, v.z, v.y, false));
      const nextY = v.y + v.vy * dt;
      if (nextY <= minSurface) {
        v.y = minSurface;
        v.vy = Math.max(0, v.vy);
        // Settle level when touching down on a helipad
        v.pitch = THREE.MathUtils.lerp(v.pitch, 0, 1 - Math.exp(-10 * dt));
        v.roll = THREE.MathUtils.lerp(v.roll, 0, 1 - Math.exp(-10 * dt));
      } else {
        v.y = Math.min(220, nextY);
        v.pitch = THREE.MathUtils.lerp(v.pitch, throttle * 0.24, 1 - Math.exp(-5 * dt));
        v.roll = THREE.MathUtils.lerp(v.roll, -steer * 0.3, 1 - Math.exp(-5 * dt));
      }
      if (v.rotorMain) v.rotorMain.rotation.y += dt * 22;
      if (v.rotorTail) v.rotorTail.rotation.x += dt * 28;
    } else if (cat === 'jet') {
      // Fixed-wing jet flight
      const targetSpd = throttle !== 0 ? Math.max(0, v.speed + throttle * v.config.accel * dt) : v.speed * 0.996;
      v.speed = Math.min(v.config.maxSpeed, targetSpd);
      v.heading += steer * v.config.turnRate * dt;
      const lift = v.speed > 18 ? ascend * 16 + (v.speed - 22) * 0.15 : -8;
      v.vy = THREE.MathUtils.lerp(v.vy, lift, 1 - Math.exp(-3 * dt));
      v.vx = Math.sin(v.heading) * v.speed;
      v.vz = Math.cos(v.heading) * v.speed;
      v.x = THREE.MathUtils.clamp(v.x + v.vx * dt, -WORLD_HALF_SIZE, WORLD_HALF_SIZE);
      v.z = THREE.MathUtils.clamp(v.z + v.vz * dt, -WORLD_HALF_SIZE, WORLD_HALF_SIZE);
      const minY = Math.max(WATER_LEVEL + 0.5, getTerrainHeight(v.x, v.z) + 0.2);
      v.y = THREE.MathUtils.clamp(v.y + v.vy * dt, minY, 260);
      v.pitch = THREE.MathUtils.lerp(v.pitch, -v.vy * 0.025, 1 - Math.exp(-4 * dt));
      v.roll = THREE.MathUtils.lerp(v.roll, -steer * 0.42, 1 - Math.exp(-4 * dt));
    }

    const nitroKey = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const canBoost = (cat === 'car' || cat === 'suv' || cat === 'police' || cat === 'boat' || cat === 'yacht') && nitroKey && throttle > 0 && this.vehicleBoost > 4;
    this.isBoosting = canBoost;
    if (canBoost) {
      this.vehicleBoost = Math.max(0, this.vehicleBoost - 28 * dt);
    } else {
      this.vehicleBoost = Math.min(100, this.vehicleBoost + 14 * dt);
    }
    const boostMult = canBoost ? 1.42 : 1.0;

    // Tick down stunt ramp / speed trap cooldowns
    for (const [k, val] of this.rampCooldowns) {
      if (val - dt <= 0) this.rampCooldowns.delete(k);
      else this.rampCooldowns.set(k, val - dt);
    }
    for (const [k, val] of this.trapCooldowns) {
      if (val - dt <= 0) this.trapCooldowns.delete(k);
      else this.trapCooldowns.set(k, val - dt);
    }

    if (cat === 'boat' || cat === 'yacht') {
      // Planing ocean water physics with Nitro Boost
      v.speed += throttle * v.config.accel * (canBoost ? 1.5 : 1.0) * dt;
      if (brake) v.speed *= Math.pow(0.25, dt);
      v.speed *= Math.pow(0.62, dt);
      v.speed = THREE.MathUtils.clamp(v.speed, -12, v.config.maxSpeed * boostMult);
      if (Math.abs(v.speed) > 0.5) {
        v.heading += steer * v.config.turnRate * dt * Math.sign(v.speed);
      }
      const nextX = v.x + Math.sin(v.heading) * v.speed * dt;
      const nextZ = v.z + Math.cos(v.heading) * v.speed * dt;
      if (getTerrainHeight(nextX, nextZ) < WATER_LEVEL - 0.15) {
        v.x = nextX;
        v.z = nextZ;
      } else {
        v.speed *= -0.25;
      }
      const waveY = this.ocean.sampleWaveHeight(v.x, v.z, this.elapsed, this.settings.waveHeight);
      v.y = THREE.MathUtils.lerp(v.y, waveY + 0.18, 1 - Math.exp(-6 * dt));
      v.pitch = THREE.MathUtils.lerp(v.pitch, -Math.min(0.18, Math.abs(v.speed) * 0.0045), 1 - Math.exp(-4 * dt));
      v.roll = THREE.MathUtils.lerp(v.roll, steer * 0.14 * Math.min(1, Math.abs(v.speed) / 14), 1 - Math.exp(-5 * dt));
    } else if (cat !== 'helicopter' && cat !== 'jet') {
      // Ground land vehicles (car, SUV, police) with Nitro Boost + Stunt Jump Ramp airborne arcs!
      const driftMult = brake ? 0.45 : 1.0;
      if (throttle !== 0 && v.fuel > 0) {
        v.speed += throttle * v.config.accel * (canBoost ? 1.55 : 1.0) * dt;
        v.fuel = Math.max(0, v.fuel - Math.abs(throttle) * 0.12 * dt);
      }
      if (brake) v.speed *= Math.pow(0.18, dt);
      v.speed *= Math.pow(0.72, dt);
      v.speed = THREE.MathUtils.clamp(v.speed, -16, v.config.maxSpeed * boostMult);

      if (Math.abs(v.speed) > 0.4) {
        const steerScale = Math.min(1, Math.abs(v.speed) / 10) * (brake ? 1.38 : 1.0);
        v.heading += steer * v.config.turnRate * steerScale * dt * Math.sign(v.speed);
      }
      v.steerAngle = THREE.MathUtils.lerp(v.steerAngle, steer * 0.45, 1 - Math.exp(-10 * dt));

      const nextX = THREE.MathUtils.clamp(
        v.x + Math.sin(v.heading) * v.speed * dt * driftMult + Math.sin(v.heading) * v.speed * dt * (1 - driftMult),
        -WORLD_HALF_SIZE + 12,
        WORLD_HALF_SIZE - 12
      );
      const nextZ = THREE.MathUtils.clamp(v.z + Math.cos(v.heading) * v.speed * dt, -WORLD_HALF_SIZE + 12, WORLD_HALF_SIZE - 12);
      const col = this.resolveBuildingCollision(nextX, nextZ, v.y, 1.9);
      v.x = col.x;
      v.z = col.z;
      if (col.hit && Math.abs(v.speed) > 8) {
        v.health = Math.max(10, v.health - Math.abs(v.speed) * 0.45);
        v.speed *= -0.35;
        this.shakeTrauma = 0.65;
        this.wantedStars = Math.min(5, this.wantedStars + 1);
        this.wantedTimer = 26;
      }

      const gY = getTerrainHeight(v.x, v.z);
      const roadInfo = this.roads.distanceToNearestRoad(v.x, v.z);
      const surfY = roadInfo.road && roadInfo.dist < roadInfo.road.width * 0.54 ? Math.max(gY, roadInfo.y) : gY;
      const groundLevel = Math.max(WATER_LEVEL - 0.5, surfY);

      // Check Stunt Jump Ramps
      if (!this.isVehicleAirborne) {
        for (const ramp of STUNT_RAMPS) {
          if (this.rampCooldowns.has(ramp.id)) continue;
          const res = evaluateRampLaunch(v.x, v.z, Math.abs(v.speed), ramp);
          if (res.launched) {
            v.vy = res.launchVy;
            this.isVehicleAirborne = true;
            this.rampCooldowns.set(ramp.id, 6);
            this.save.cash += res.reward;
            this.audio.playPickup();
            this.shakeTrauma = Math.max(this.shakeTrauma, 0.35);
            this.showToast(`STUNT JUMP! ${ramp.name} +$${res.reward.toLocaleString()}`);
            break;
          }
        }
      }

      if (this.isVehicleAirborne) {
        v.vy -= 22 * dt;
        v.y += v.vy * dt;
        if (v.y <= groundLevel) {
          v.y = groundLevel;
          v.vy = 0;
          this.isVehicleAirborne = false;
          this.shakeTrauma = Math.max(this.shakeTrauma, 0.28);
        }
      } else {
        v.y = groundLevel;
        v.vy = 0;
      }

      const [, ny, nz] = getTerrainNormal(v.x, v.z);
      const targetPitch = this.isVehicleAirborne
        ? THREE.MathUtils.clamp(-v.vy * 0.032, -0.35, 0.35)
        : -throttle * 0.045 + (1 - ny) * Math.sign(nz) * 0.12;
      v.pitch = THREE.MathUtils.lerp(v.pitch, targetPitch, 1 - Math.exp(-8 * dt));
      v.roll = THREE.MathUtils.lerp(v.roll, steer * 0.08 * Math.min(1, Math.abs(v.speed) / 18), 1 - Math.exp(-8 * dt));

      for (let i = 0; i < v.wheels.length; i++) {
        v.wheels[i].rotation.x += v.speed * dt * 2.2;
        if (i < 2) v.wheels[i].rotation.y = v.steerAngle;
      }
    }

    // Check Highway Speed Traps for all vehicles
    const speedKmh = Math.round(Math.abs(v.speed) * 3.6);
    for (const trap of SPEED_TRAPS) {
      if (this.trapCooldowns.has(trap.id)) continue;
      const res = evaluateSpeedTrap(v.x, v.z, speedKmh, trap);
      if (res.triggered) {
        this.trapCooldowns.set(trap.id, 10);
        this.save.cash += res.reward;
        this.audio.playPickup();
        this.showToast(`SPEED TRAP! ${speedKmh} KM/H · +$${res.reward.toLocaleString()}`);
      }
    }

    v.mesh.position.set(v.x, v.y, v.z);
    v.mesh.rotation.order = 'YXZ';
    v.mesh.rotation.set(v.pitch, v.heading, v.roll);

    // Keep player coordinates synced to vehicle
    this.px = v.x;
    this.py = v.y;
    this.pz = v.z;
    this.pHeading = v.heading;

    if (!this.isDraggingCam) {
      let diff = v.heading + Math.PI - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * (1 - Math.exp(-4.5 * dt));
    }
  }

  private updateAIAndTraffic(dt: number) {
    // Update AI vehicles on spline road + Police pursuit when wanted!
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) continue;

      if (v.lightbarRed && v.lightbarBlue) {
        const flash = Math.floor(this.elapsed * 8) % 2 === 0;
        const active = v.isPolice && this.wantedStars > 0;
        v.lightbarRed.color.setHex(active && flash ? 0xff2222 : 0x551111);
        v.lightbarBlue.color.setHex(active && !flash ? 0x3b82f6 : 0x112255);
      }

      if (!v.isAI) continue;

      if (v.isPolice && this.wantedStars > 0) {
        // Police pursuit AI steering directly toward player
        const dx = this.px - v.x;
        const dz = this.pz - v.z;
        const d = Math.hypot(dx, dz);
        if (d > 8) {
          const targetH = Math.atan2(dx, dz);
          let diff = targetH - v.heading;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          v.heading += diff * Math.min(1, dt * 3.5);
          const spd = Math.min(28, 12 + this.wantedStars * 3.5);
          v.x += Math.sin(v.heading) * spd * dt;
          v.z += Math.cos(v.heading) * spd * dt;
          v.y = Math.max(WATER_LEVEL + 0.3, getTerrainHeight(v.x, v.z));
          v.mesh.position.set(v.x, v.y, v.z);
          v.mesh.rotation.y = v.heading;
        }
      } else if (v.aiRoadIdx !== undefined && v.aiT !== undefined) {
        const road = this.roads.roads[v.aiRoadIdx];
        const curve = road.curve;
        const tRate = road.id === 'raceway_oval' ? 0.085 : road.id === 'grand_expressway' ? 0.0075 : 0.022;
        v.aiT = (v.aiT + dt * tRate) % 1;
        const p = curve.getPointAt(v.aiT);
        const tan = curve.getTangentAt(v.aiT);
        const gY = getTerrainHeight(p.x, p.z);
        v.x = p.x;
        v.z = p.z;
        v.y = Math.max(gY, p.y);
        v.heading = Math.atan2(tan.x, tan.z);
        v.mesh.position.set(v.x, v.y, v.z);
        v.mesh.rotation.y = v.heading;
      }
    }

    // Update Wanted timer
    if (this.wantedStars > 0) {
      this.wantedTimer -= dt;
      if (this.wantedTimer <= 0) {
        this.wantedStars = 0;
        this.showToast('Police pursuit evaded');
      }
    }

    // Update Pedestrians
    for (const p of this.pedestrians) {
      p.turnTimer -= dt;
      if (p.turnTimer <= 0) {
        p.angle += (Math.random() - 0.5) * 1.6;
        p.turnTimer = 2 + Math.random() * 4;
      }
      const nx = p.x + Math.sin(p.angle) * p.speed * dt;
      const nz = p.z + Math.cos(p.angle) * p.speed * dt;
      if (Math.abs(nx) < 120 && nz > -130 && nz < 58 && getTerrainHeight(nx, nz) > WATER_LEVEL + 0.5) {
        p.x = nx;
        p.z = nz;
      } else {
        p.angle += Math.PI * 0.7;
      }
      p.phase += p.speed * dt * 2.5;
      p.mesh.position.set(p.x, Math.max(WATER_LEVEL + 0.5, getTerrainHeight(p.x, p.z)) + Math.abs(Math.sin(p.phase)) * 0.08, p.z);
      p.mesh.rotation.y = p.angle;
    }

    // Update Solstice Express autonomous spline train
    this.trainT = (this.trainT + dt * 0.025) % 1;
    for (let i = 0; i < this.trainCars.length; i++) {
      const tCar = (this.trainT - i * 0.0145 + 1) % 1;
      const pt = this.roads.railCurve.getPointAt(tCar);
      const tan = this.roads.railCurve.getTangentAt(tCar);
      this.trainCars[i].position.set(pt.x, Math.max(WATER_LEVEL + 4.4, getTerrainHeight(pt.x, pt.z) + 0.25), pt.z);
      this.trainCars[i].rotation.y = Math.atan2(tan.x, tan.z);
    }

    // Ambient patrol helicopter soaring gracefully over downtown skyline
    const ct = this.elapsed * 0.14;
    const hx = Math.sin(ct) * 105;
    const hz = -52 + Math.cos(ct * 1.4) * 68;
    const hy = 72 + Math.sin(ct * 2.2) * 8;
    this.ambientChopper.group.position.set(hx, hy, hz);
    this.ambientChopper.group.rotation.y = Math.atan2(Math.cos(ct) * 105, -Math.sin(ct * 1.4) * 95);
    if (this.ambientChopper.rotorMain) this.ambientChopper.rotorMain.rotation.y += dt * 24;
    if (this.ambientChopper.rotorTail) this.ambientChopper.rotorTail.rotation.x += dt * 30;
  }

  private updateMissionsAndStashes(dt: number) {
    // Collectible stashes
    for (const s of this.landmarks.stashes) {
      if (s.collected) continue;
      if (Math.hypot(this.px - s.x, this.pz - s.z) < 4.5 && Math.abs(this.py - s.y) < 6) {
        s.collected = true;
        s.mesh.visible = false;
        this.save.collectedStashes.push(s.id);
        this.save.cash += 2500;
        this.audio.playPickup();
        this.showToast('Found cash stash +$2,500');
      }
    }

    // Passive property income
    const perSec = calculatePassiveIncomePerSec(this.save.ownedProperties);
    if (perSec > 0) {
      this.incomeAccum += perSec * dt;
      if (this.incomeAccum >= 100) {
        const grant = Math.floor(this.incomeAccum);
        this.save.cash += grant;
        this.incomeAccum -= grant;
      }
    }

    // Active mission progression
    if (this.activeMission) {
      const mDef = MISSIONS.find((m) => m.id === this.activeMission!.id);
      if (mDef) {
        this.activeMission.timeLeft -= dt;
        const wp = mDef.waypoints[this.activeMission.step];
        const wpY = wp.y ?? Math.max(WATER_LEVEL, getTerrainHeight(wp.x, wp.z));
        const kind = wp.kind ?? 'ground';
        const isAerialChallenge = mDef.id === 'rooftop_circuit' || kind === 'ring' || kind === 'pad';
        const inAircraft =
          this.activeVehicle?.config.category === 'helicopter' || this.activeVehicle?.config.category === 'jet';
        const vy = this.activeVehicle ? this.activeVehicle.vy : this.pvy;
        const speedMs = this.activeVehicle ? Math.abs(this.activeVehicle.speed) : Math.hypot(this.pvx, this.pvz);

        let reached = false;
        let precisionLanding = false;
        if (isAerialChallenge) {
          const check = evaluateAerialWaypoint({
            px: this.px,
            py: this.py,
            pz: this.pz,
            vy,
            speedMs,
            wx: wp.x,
            wy: wpY,
            wz: wp.z,
            kind,
            inAircraft,
          });
          reached = check.reached;
          precisionLanding = check.precisionLanding;
        } else {
          const dXZ = Math.hypot(this.px - wp.x, this.pz - wp.z);
          const reachRadius = mDef.type === 'flight' ? 18 : 11;
          reached = dXZ < reachRadius;
        }

        if (reached) {
          if (precisionLanding) {
            this.activeMission.precisionTouchdowns++;
            this.save.cash += PRECISION_TOUCHDOWN_BONUS;
            this.showToast(`Precision landing! +$${PRECISION_TOUCHDOWN_BONUS.toLocaleString()}`);
          } else if (mDef.id === 'rooftop_circuit' && this.activeMission.step + 1 < mDef.waypoints.length) {
            this.showToast(`Cleared: ${wp.label ?? `Checkpoint ${this.activeMission.step + 1}`}`);
          }
          this.activeMission.step++;
          this.audio.playPickup();
          if (this.activeMission.step >= mDef.waypoints.length) {
            if (mDef.id === 'rooftop_circuit') {
              const elapsedSec = Math.max(0.1, mDef.timeLimit - this.activeMission.timeLeft);
              const medal = computeRooftopMedal(elapsedSec, this.activeMission.precisionTouchdowns);
              const payout = computeRooftopPayout(mDef.reward, this.activeMission.precisionTouchdowns, medal);
              // Precision bonuses were already added per touchdown; add base + medal bonus here
              const extraBonus = payout - this.activeMission.precisionTouchdowns * PRECISION_TOUCHDOWN_BONUS;
              this.save.cash += extraBonus;
              if (this.save.bestRooftopTimeSec === null || elapsedSec < this.save.bestRooftopTimeSec) {
                this.save.bestRooftopTimeSec = Number(elapsedSec.toFixed(1));
              }
              const medalLabel = medal === 'none' ? 'CLEAR' : medal.toUpperCase();
              this.showToast(`${medalLabel}! Rooftop Circuit ${elapsedSec.toFixed(1)}s · +$${payout.toLocaleString()}`);
            } else {
              this.save.cash += mDef.reward;
              this.showToast(`Mission complete! +$${mDef.reward.toLocaleString()}`);
            }
            if (!this.save.completedMissions.includes(mDef.id)) {
              this.save.completedMissions.push(mDef.id);
            }
            this.audio.playMissionComplete();
            this.activeMission = null;
            this.missionBeacon.visible = false;
            this.saveGame(true);
          } else {
            this.positionMissionBeacon(mDef, this.activeMission.step);
          }
        } else if (this.activeMission.timeLeft <= 0) {
          this.showToast(`Mission failed: time expired`);
          this.activeMission = null;
          this.missionBeacon.visible = false;
        } else {
          this.missionBeacon.position.set(wp.x, wpY, wp.z);
          if (kind !== 'ring') {
            this.missionBeacon.rotation.y += dt * 1.4;
          } else {
            this.missionRingGroup.rotation.z += dt * 0.9;
          }
        }
      }
    }
  }

  private updateCamera(dt: number) {
    if (this.phase === 'title') {
      // Live World Camera Tour sweeping across the sunlit Solstice Coast skyline & ocean bay
      const t = this.elapsed * 0.14;
      const cx = Math.sin(t) * 68 + 18;
      const cz = 96 + Math.cos(t * 0.7) * 28;
      const cy = 28 + Math.sin(t * 0.5) * 6;
      this.camera.position.set(cx, cy, cz);
      this.camera.lookAt(-6, 14, -48);
      return;
    }

    const damp = 1 - Math.exp(-8.5 * dt);
    const inVeh = this.activeVehicle !== null;
    const speedRatio = inVeh ? Math.min(1.4, Math.abs(this.activeVehicle!.speed) / 48) : 0;
    const targetFov = 62 + speedRatio * 12 + (this.isBoosting ? 8 : 0);
    this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, damp);
    this.camera.updateProjectionMatrix();

    if (this.cameraMode === 'first-person') {
      this._tmpVec.set(this.px, this.py + (inVeh ? 1.5 : 1.62), this.pz);
      this._tmpLook.set(
        this._tmpVec.x - Math.sin(this.camYaw) * 20,
        this._tmpVec.y - Math.sin(this.camPitch - 0.1) * 14,
        this._tmpVec.z - Math.cos(this.camYaw) * 20
      );
      this.camera.position.lerp(this._tmpVec, damp * 1.6);
      this.camera.lookAt(this._tmpLook);
      return;
    }

    const inAircraft =
      this.activeVehicle?.config.category === 'helicopter' || this.activeVehicle?.config.category === 'jet';
    const dist =
      this.cameraMode === 'drone'
        ? 28
        : inAircraft
          ? 13.5 + speedRatio * 3.0
          : inVeh
            ? 10.5 + speedRatio * 3.5
            : this.cameraMode === 'close'
              ? 4.4
              : 7.2;
    const heightOffset = this.cameraMode === 'drone' ? 16 : inAircraft ? 4.4 : inVeh ? 3.4 : 2.3;

    const desiredX = this.px + Math.sin(this.camYaw) * dist * Math.cos(this.camPitch);
    const desiredZ = this.pz + Math.cos(this.camYaw) * dist * Math.cos(this.camPitch);
    const minGround = getTerrainHeight(desiredX, desiredZ) + 1.4;
    const desiredY = Math.max(minGround, this.py + heightOffset + Math.sin(this.camPitch) * dist);

    this._tmpVec.set(desiredX, desiredY, desiredZ);
    this._tmpVec2.set(
      this.px - Math.sin(this.camYaw) * (inAircraft ? 5.5 : inVeh ? 2.5 : 4.5),
      this.py + (inAircraft ? 2.4 : inVeh ? 1.8 : 1.6),
      this.pz - Math.cos(this.camYaw) * (inAircraft ? 5.5 : inVeh ? 2.5 : 4.5)
    );

    this.camPos.lerp(this._tmpVec, damp);
    this.camLook.lerp(this._tmpVec2, damp * 1.3);

    // Decaying trauma camera shake
    let sx = 0;
    let sy = 0;
    if (this.shakeTrauma > 0.01) {
      const mag = this.shakeTrauma * this.shakeTrauma * 0.65;
      sx = (Math.random() - 0.5) * mag;
      sy = (Math.random() - 0.5) * mag;
      this.shakeTrauma = Math.max(0, this.shakeTrauma - dt * 1.8);
    }

    this.camera.position.set(this.camPos.x + sx, this.camPos.y + sy, this.camPos.z);
    this.camera.lookAt(this.camLook);
  }

  private pushHud() {
    const nearVeh = !this.activeVehicle ? this.findNearestVehicle() : null;
    const nearProp = !this.activeVehicle ? this.findNearestProperty() : null;
    let prompt: string | null = null;
    if (this.activeVehicle) {
      if (this.activeVehicle.config.category === 'helicopter' && !this.activeMission && this.isNearLaunchPad()) {
        prompt = `Press F to start Skyline Rooftop Circuit · E to exit`;
      } else {
        prompt = `Press E to exit ${this.activeVehicle.config.name}`;
      }
    } else if (nearVeh) {
      prompt = `Press E to enter ${nearVeh.config.name}`;
    } else if (nearProp) {
      prompt = `Press E to buy ${nearProp.name} ($${nearProp.price.toLocaleString()})`;
    } else if (!this.activeMission && this.isNearLaunchPad()) {
      prompt = `Press E to launch Skyline Rooftop Circuit`;
    }

    const minimapEntities: MinimapEntity[] = [];
    for (const pad of this.landmarks.helipads) {
      minimapEntities.push({ x: pad.x, z: pad.z, type: 'helipad' });
    }
    for (const ramp of STUNT_RAMPS) {
      minimapEntities.push({ x: ramp.x, z: ramp.z, type: 'ramp' });
    }
    for (const trap of SPEED_TRAPS) {
      minimapEntities.push({ x: trap.x, z: trap.z, type: 'speedtrap' });
    }
    for (const v of this.vehicles) {
      if (v === this.activeVehicle) continue;
      minimapEntities.push({
        x: v.x,
        z: v.z,
        type: v.isPolice ? 'police' : 'vehicle',
      });
    }
    for (const p of PROPERTIES) {
      if (!this.save.ownedProperties.includes(p.id)) {
        minimapEntities.push({ x: p.x, z: p.z, type: 'property' });
      }
    }
    if (this.trainCars[0]) {
      minimapEntities.push({ x: this.trainCars[0].position.x, z: this.trainCars[0].position.z, type: 'train' });
    }
    let missionInfo: HudSnapshot['activeMission'] = null;
    if (this.activeMission) {
      const mDef = MISSIONS.find((m) => m.id === this.activeMission!.id);
      if (mDef) {
        const wp = mDef.waypoints[this.activeMission.step];
        minimapEntities.push({ x: wp.x, z: wp.z, type: 'mission' });
        missionInfo = {
          id: mDef.id,
          title: mDef.title,
          step: this.activeMission.step + 1,
          total: mDef.waypoints.length,
          distance: Math.round(Math.hypot(wp.x - this.px, wp.z - this.pz)),
          timeLeft: Math.max(0, Math.round(this.activeMission.timeLeft)),
          reward: mDef.reward,
          targetAlt: wp.y !== undefined ? Math.round(wp.y) : undefined,
          checkpointLabel: wp.label,
          checkpointKind: wp.kind,
          precisionTouchdowns: mDef.id === 'rooftop_circuit' ? this.activeMission.precisionTouchdowns : undefined,
        };
      }
    }

    const speedMs = this.activeVehicle ? Math.abs(this.activeVehicle.speed) : Math.hypot(this.pvx, this.pvz);

    this.onHudUpdate({
      phase: this.phase,
      x: Math.round(this.px),
      y: Math.round(this.py),
      z: Math.round(this.pz),
      heading: this.pHeading,
      district: getDistrictName(this.px, this.pz),
      biome: getBiome(this.px, this.pz, this.py),
      speedKmh: Math.round(speedMs * 3.6),
      altitude: Math.max(0, Math.round(this.py)),
      hp: Math.round(this.hp),
      maxHp: this.maxHp,
      stamina: Math.round(this.stamina),
      cash: Math.round(this.save.cash),
      wantedStars: this.wantedStars,
      wantedEvadePct: Math.round(Math.max(0, Math.min(100, (1 - this.wantedTimer / 26) * 100))),
      isSwimming: this.isSwimming,
      isParachuting: this.isParachuting,
      isCrouching: this.isCrouching,
      inVehicle: this.activeVehicle !== null,
      vehicleName: this.activeVehicle?.config.name ?? '',
      vehicleCategory: this.activeVehicle?.config.category ?? null,
      fuel: Math.round(this.activeVehicle?.fuel ?? 100),
      boost: Math.round(this.vehicleBoost),
      vehicleHealth: Math.round(this.activeVehicle?.health ?? 100),
      interactPrompt: prompt,
      cameraMode: this.cameraMode,
      timeOfDay: this.settings.timeOfDay,
      weather: this.settings.weather,
      activeMission: missionInfo,
      toast: this.toastText,
      chunksLoaded: this.chunksLoaded,
      ownedProperties: [...this.save.ownedProperties],
      ownedVehicles: [...this.save.ownedVehicles],
      completedMissions: [...this.save.completedMissions],
      bestRooftopTimeSec: this.save.bestRooftopTimeSec,
      collectedStashes: this.save.collectedStashes.length,
      totalStashes: this.landmarks.stashes.length,
      selectedPaint: this.save.selectedPaint,
      minimapEntities,
      ikLeftFootY: this.lastLeftFootY,
      ikRightFootY: this.lastRightFootY,
      fps: this.fps,
    });
  }

  private scheduleNextFrame() {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      const gl = this.renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(this.tick, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  }

  private tick = () => {
    if (this.disposed) return;
    const now = performance.now();
    const rawDt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);

    this.fpsFrames++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.fps = Math.round(this.fpsFrames / this.fpsTimer);
      this.fpsFrames = 0;
      this.fpsTimer = 0;
    }

    if (this.phase !== 'paused') {
      this.elapsed += dt;

      if (this.settings.autoCycleTime) {
        this.settings.timeOfDay = (this.settings.timeOfDay + dt * 0.25) % 24;
      }
      if (this.toastTimer > 0) {
        this.toastTimer -= dt;
        if (this.toastTimer <= 0) this.toastText = null;
      }

      // Sync shared wind shader uniforms
      const weatherWindMult = this.settings.weather === 'storm' ? 2.1 : this.settings.weather === 'overcast' ? 1.35 : 1.0;
      this.wind.uWindTime.value = this.elapsed;
      this.wind.uWindStrength.value = this.settings.windStrength * weatherWindMult;

      if (this.phase === 'playing') {
        if (this.activeVehicle) this.updatePlayerVehicle(dt);
        else this.updatePlayer(dt);
        this.updateMissionsAndStashes(dt);
      }

      this.updateAIAndTraffic(dt);
      this.updateCamera(dt);

      // Update sky atmospheric scattering, volumetric clouds & fog
      const effectiveTime =
        this.settings.weather === 'sunset'
          ? 18.1
          : this.settings.weather === 'night'
            ? 23.0
            : this.settings.timeOfDay;
      const atmo = this.sky.update(
        effectiveTime,
        this.settings.weather,
        this.elapsed,
        this.wind.uWindStrength.value,
        this.camera.position
      );

      const fog = this.scene.fog as THREE.FogExp2;
      fog.color.copy(atmo.fogColor);
      fog.density = atmo.fogDensity;

      // Sync terrain splat cloud shadows & ocean shader uniforms
      this.terrainUniforms.uCloudTime.value = this.elapsed;
      this.terrainUniforms.uCloudCoverage.value = atmo.cloudCoverage;
      this.ocean.uniforms.uTime.value = this.elapsed;
      this.ocean.uniforms.uWaveHeight.value = this.settings.waveHeight * (this.settings.weather === 'storm' ? 1.75 : 1.0);
      this.ocean.uniforms.uSunDir.value.copy(atmo.sunDir);
      this.ocean.uniforms.uSunColor.value.copy(atmo.sunColor);
      this.ocean.uniforms.uSkyHorizon.value.copy(atmo.skyHorizon);
      this.ocean.uniforms.uSkyZenith.value.copy(atmo.skyZenith);
      this.ocean.uniforms.uFogColor.value.copy(atmo.fogColor);
      this.ocean.uniforms.uFogDensity.value = atmo.fogDensity;
      this.ocean.uniforms.uStorminess.value = atmo.storminess;

      this.landmarks.updateNightLights(atmo.nightFactor, this.elapsed);

      // Storm rain particles tracking camera
      this.rainPoints.visible = this.settings.weather === 'storm';
      if (this.rainPoints.visible) {
        const attr = this.rainPoints.geometry.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < attr.count; i++) {
          let ry = attr.getY(i) - dt * 36;
          if (ry < 0) ry = 42;
          attr.setY(i, ry);
        }
        attr.needsUpdate = true;
        this.rainPoints.position.set(this.px, this.py - 2, this.pz);
      }

      // Dynamic Chunk Streaming update (every 0.6s)
      this.chunkTimer += dt;
      if (this.chunkTimer >= 0.6) {
        this.chunkTimer = 0;
        const qScale =
          this.settings.quality === 'ultra' ? 1.3 : this.settings.quality === 'high' ? 1.0 : this.settings.quality === 'medium' ? 0.72 : 0.45;
        this.chunksLoaded = this.chunkManager.update(this.px, this.pz, this.settings.streamRadius, qScale);
      }

      // Procedural Web Audio update
      this.audio.updateContinuous({
        inVehicle: this.activeVehicle !== null,
        speedRatio: this.activeVehicle ? Math.min(1, Math.abs(this.activeVehicle.speed) / 45) : 0,
        category: this.activeVehicle?.config.category ?? null,
        windStrength: this.wind.uWindStrength.value,
        wantedStars: this.wantedStars,
        time: this.elapsed,
      });

      this.justPressed.clear();
    }

    this.renderer.render(this.scene, this.camera);

    this.hudTimer += rawDt;
    if (this.hudTimer >= 0.12) {
      this.hudTimer = 0;
      this.pushHud();
    }

    this.scheduleNextFrame();
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('resize', this.handleResize);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    window.removeEventListener('mouseup', this.handleMouseUp);
    window.removeEventListener('mousemove', this.handleMouseMove);
    this.chunkManager.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
