import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  BusStop,
  ExpresswayRamp,
  GPSDestination,
  IntersectionSignal,
  Pedestrian,
  RoadSegment,
  TopMode,
  Vehicle,
  WeatherType,
} from '../types/sim';
import {
  AUCKLAND_CITY_BUILDINGS,
  AUCKLAND_LANDMARKS,
  createInitialBusStops,
  EXPRESSWAY_RAMPS,
  EXPRESSWAY_Y,
  HAMILTON_EW_STREETS,
  HAMILTON_NS_STREETS,
  MAP_CONFIG,
  TAUPO_EW_STREETS,
  TAUPO_HIGHWAY_POINTS,
  TAUPO_NS_STREETS,
  TAUPO_RESTAURANTS,
  TAURANGA_EW_STREETS,
  TAURANGA_NS_STREETS,
  WAIKATO_END_CONNECTOR_POINTS,
} from './cityMap';

const TRENCH_Y = -56;
const BRIDGE_DECK_HALF_Z = 152;
const BRIDGE_DECK_THICKNESS = 6;
const KROAD_FLYOVER_PEAK_Y = 22;

// Reusable module-scope math objects (Zero per-frame GC allocation)
const _camDesired = new THREE.Vector3();
const _lookDesired = new THREE.Vector3();
const _dummy = new THREE.Object3D();

interface SplineSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  t: number;
}

interface VehicleRig {
  group: THREE.Group;
  type: Vehicle['type'];
  color: string;
  bodyMat: THREE.MeshPhysicalMaterial;
  leftBrakeMat: THREE.MeshStandardMaterial;
  rightBrakeMat: THREE.MeshStandardMaterial;
  centerBrakeMat: THREE.MeshStandardMaterial;
  leftTurnMat: THREE.MeshStandardMaterial;
  rightTurnMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  frontWheels: THREE.Group[];
}

interface SignalRig {
  interId: string;
  nsLights: { red: THREE.MeshStandardMaterial; amber: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial }[];
  ewLights: { red: THREE.MeshStandardMaterial; amber: THREE.MeshStandardMaterial; green: THREE.MeshStandardMaterial }[];
}

export class ThreeBotcRenderer {
  public readonly isSoftwareGl: boolean;
  public readonly domElement: HTMLCanvasElement;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremEnvTex: THREE.Texture;

  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private playerHeadSpot: THREE.SpotLight;
  private playerHeadTarget: THREE.Object3D;

  private windowNightTex: THREE.CanvasTexture;
  private windowDayTex: THREE.CanvasTexture;
  private asphaltMat: THREE.MeshStandardMaterial;
  private expyAsphaltMat: THREE.MeshStandardMaterial;
  private buildingGlassMat: THREE.MeshStandardMaterial;

  private vehicleRigs: Map<string, VehicleRig> = new Map();
  private pedestrianMeshes: THREE.Group[] = [];
  private signalRigs: SignalRig[] = [];
  private busStopRigs: Map<
    string,
    { passengers: THREE.Group[]; ringMesh: THREE.Mesh; ringMat: THREE.MeshBasicMaterial }
  > = new Map();

  private rainPoints: THREE.LineSegments | null = null;
  private rainPositions: Float32Array | null = null;

  private gpsBeacon!: THREE.Group;
  private gpsRing!: THREE.Mesh;
  private groundMat!: THREE.MeshStandardMaterial;
  private domainGrassMat!: THREE.MeshStandardMaterial;
  private ruralGrassMat!: THREE.MeshStandardMaterial;
  private buildingsGroup!: THREE.Group;
  private hamiltonBuildingsGroup!: THREE.Group;
  private topAParksGroup!: THREE.Group;
  private domainTreesGroup!: THREE.Group;
  private ruralDecorGroup!: THREE.Group;

  private rampSamples: Map<string, SplineSample[]> = new Map();
  private currentWeather: WeatherType | null = null;
  private currentTopMode: TopMode = 'normal';
  private cameraInitialized = false;
  private width = 1280;
  private height = 720;

  constructor(
    private roads: RoadSegment[],
    private intersections: IntersectionSignal[]
  ) {
    this.isSoftwareGl = (() => {
      const probe = document.createElement('canvas').getContext('webgl2');
      if (!probe) return true;
      const ext = probe.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : probe.RENDERER;
      const gpu = String(probe.getParameter(param));
      probe.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.domElement = this.renderer.domElement;
    this.domElement.className = 'w-full h-full block';

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x87ceeb);
    this.scene.fog = new THREE.Fog(0xa5d8f3, 700, 3200);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.pmremEnvTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.pmremEnvTex;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(60, 16 / 9, 1.5, 4800);

    // 3-point outdoor daylight rig (Warm sun key + Cool sky/ground hemisphere)
    this.hemiLight = new THREE.HemisphereLight(0xbbe6ff, 0x334155, 0.85);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff5e4, 1.6);
    this.sunLight.position.set(1600, 2200, 900);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.set(2048, 2048);
      this.sunLight.shadow.camera.near = 200;
      this.sunLight.shadow.camera.far = 4800;
      const d = 1100;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.04;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Night headlight beam spot attached to player vehicle heading
    this.playerHeadTarget = new THREE.Object3D();
    this.scene.add(this.playerHeadTarget);
    this.playerHeadSpot = new THREE.SpotLight(0xfffbeb, 0, 520, Math.PI / 5, 0.5, 1.4);
    this.playerHeadSpot.target = this.playerHeadTarget;
    this.scene.add(this.playerHeadSpot);

    // Procedural textures & shared materials
    this.windowDayTex = this.createWindowFacadeTexture(false);
    this.windowNightTex = this.createWindowFacadeTexture(true);

    this.asphaltMat = new THREE.MeshStandardMaterial({
      color: 0x334155,
      roughness: 0.78,
      metalness: 0.05,
    });
    this.expyAsphaltMat = new THREE.MeshStandardMaterial({
      color: 0x263244,
      roughness: 0.8,
      metalness: 0.06,
    });
    this.buildingGlassMat = new THREE.MeshStandardMaterial({
      map: this.windowDayTex,
      roughness: 0.25,
      metalness: 0.45,
    });

    this.precomputeRampSplines();
    this.buildCityWorld();
    this.buildGPSBeacon();
    this.buildRainSystem();
    this.applyWeather('sunny');
  }

  public resize(width: number, height: number) {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2)
    );
    this.renderer.setSize(this.width, this.height, false);
  }

  public resetCameraSnap() {
    this.cameraInitialized = false;
  }

  public render(
    playerCar: Vehicle,
    aiVehicles: Vehicle[],
    pedestrians: Pedestrian[],
    intersections: IntersectionSignal[],
    weather: WeatherType,
    indicatorBlinkOn: boolean,
    activeDestination: GPSDestination | null,
    dt: number,
    busStops: BusStop[] = [],
    busModeEnabled: boolean = false,
    topMode: TopMode = 'normal'
  ) {
    this.applyWeather(weather);
    const inHamilton =
      playerCar.x >= MAP_CONFIG.hamiltonStartX - 800 &&
      playerCar.x <= MAP_CONFIG.hamiltonEndX + 400;
    const effectiveTopMode: TopMode = inHamilton && topMode === 'top_a' ? 'normal' : topMode;
    this.applyTopMode(effectiveTopMode);

    // 1. Sync player & AI vehicles
    const activeIds = new Set<string>();
    this.syncVehicle(playerCar, indicatorBlinkOn, weather, true);
    activeIds.add(playerCar.id);

    for (let i = 0; i < aiVehicles.length; i++) {
      const v = aiVehicles[i];
      // Skip distant off-screen vehicles (> 2100 units) for high frame rate
      const distSq = (v.x - playerCar.x) ** 2 + (v.y - playerCar.y) ** 2;
      if (distSq > 2100 * 2100) continue;
      this.syncVehicle(v, indicatorBlinkOn, weather, false);
      activeIds.add(v.id);
    }

    for (const [id, rig] of this.vehicleRigs.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(rig.group);
        this.vehicleRigs.delete(id);
      }
    }

    // 2. Sync nearby pedestrians
    this.syncPedestrians(pedestrians, playerCar);

    // 2b. Sync 15 Bus Stops (waiting commuters & active kerb ring)
    if (busStops.length > 0) {
      this.syncBusStops(busStops, busModeEnabled);
    }

    // 3. Sync traffic light signal heads
    this.syncTrafficSignals(intersections, playerCar);

    // 4. Sync GPS beacon
    if (activeDestination) {
      this.gpsBeacon.visible = true;
      const h = this.getSurfaceY(activeDestination.x, activeDestination.y, 'upper');
      this.gpsBeacon.position.set(activeDestination.x, h, activeDestination.y);
      this.gpsRing.rotation.y += dt * 1.8;
    } else {
      this.gpsBeacon.visible = false;
    }

    // 5. Follow Player in true Back-of-the-Car (BOTC) Chase Camera
    this.updateBotcCamera(playerCar, dt);

    // 6. Keep directional shadow frustum centered near player
    if (!this.isSoftwareGl) {
      this.sunLight.position.set(playerCar.x + 550, 950, playerCar.y + 420);
      this.sunLight.target.position.set(playerCar.x, 0, playerCar.y);
    }

    // 7. Rain animation in camera neighborhood
    if (this.rainPoints) {
      this.rainPoints.visible = weather === 'rainy';
      if (weather === 'rainy' && this.rainPositions) {
        this.updateRain(dt);
      }
    }

    this.renderer.render(this.scene, this.camera);
  }

  private applyWeather(weather: WeatherType) {
    if (this.currentWeather === weather) return;
    this.currentWeather = weather;

    if (weather === 'sunny') {
      this.scene.background = new THREE.Color(0x87ceeb);
      this.scene.fog = new THREE.Fog(0xbae6fd, 750, 3400);
      this.hemiLight.color.setHex(0xdbeafe);
      this.hemiLight.groundColor.setHex(0x475569);
      this.hemiLight.intensity = 0.9;
      this.sunLight.color.setHex(0xfff5e4);
      this.sunLight.intensity = 1.65;
      this.asphaltMat.color.setHex(0x334155);
      this.asphaltMat.roughness = 0.78;
      this.expyAsphaltMat.color.setHex(0x283548);
      this.expyAsphaltMat.roughness = 0.8;
      this.buildingGlassMat.map = this.windowDayTex;
      this.buildingGlassMat.emissive.setHex(0x000000);
      this.buildingGlassMat.emissiveMap = null;
      this.buildingGlassMat.needsUpdate = true;
      this.playerHeadSpot.intensity = 0;
    } else if (weather === 'rainy') {
      this.scene.background = new THREE.Color(0x64748b);
      this.scene.fog = new THREE.Fog(0x64748b, 420, 2200);
      this.hemiLight.color.setHex(0x94a3b8);
      this.hemiLight.groundColor.setHex(0x1e293b);
      this.hemiLight.intensity = 0.72;
      this.sunLight.color.setHex(0xcbd5e1);
      this.sunLight.intensity = 0.75;
      this.asphaltMat.color.setHex(0x1e293b);
      this.asphaltMat.roughness = 0.24;
      this.expyAsphaltMat.color.setHex(0x162030);
      this.expyAsphaltMat.roughness = 0.24;
      this.buildingGlassMat.map = this.windowDayTex;
      this.buildingGlassMat.emissive.setHex(0x000000);
      this.buildingGlassMat.emissiveMap = null;
      this.buildingGlassMat.needsUpdate = true;
      this.playerHeadSpot.intensity = 0;
    } else {
      // Night
      this.scene.background = new THREE.Color(0x060b16);
      this.scene.fog = new THREE.Fog(0x060b16, 360, 2100);
      this.hemiLight.color.setHex(0x334155);
      this.hemiLight.groundColor.setHex(0x090d16);
      this.hemiLight.intensity = 0.45;
      this.sunLight.color.setHex(0x93c5fd);
      this.sunLight.intensity = 0.35;
      this.asphaltMat.color.setHex(0x151c2c);
      this.asphaltMat.roughness = 0.65;
      this.expyAsphaltMat.color.setHex(0x111827);
      this.expyAsphaltMat.roughness = 0.65;
      this.buildingGlassMat.map = this.windowNightTex;
      this.buildingGlassMat.emissive.setHex(0xffffff);
      this.buildingGlassMat.emissiveMap = this.windowNightTex;
      this.buildingGlassMat.emissiveIntensity = 0.85;
      this.buildingGlassMat.needsUpdate = true;
      this.playerHeadSpot.intensity = 3.2;
    }
  }

  private updateBotcCamera(player: Vehicle, dt: number) {
    const playerY = this.getSurfaceY(player.x, player.y, player.elevation ?? 'upper');
    const fx = Math.cos(player.angle);
    const fz = Math.sin(player.angle);

    const isBus = player.type === 'bus';
    const followDist = isBus ? 98 : 74;
    // Slightly lower camera when inside the sunken SH1 corridor under bridges so ceiling clearance looks natural
    const underBridgeZone =
      (player.elevation ?? 'upper') === 'lower' &&
      player.y >= EXPRESSWAY_Y - BRIDGE_DECK_HALF_Z - 60 &&
      player.y <= EXPRESSWAY_Y + BRIDGE_DECK_HALF_Z + 60;
    const camHeight = isBus ? 38 : underBridgeZone ? 21 : 27;
    const lookAhead = isBus ? 130 : 115;
    const lookHeight = isBus ? 18 : 11;

    _camDesired.set(
      player.x - fx * followDist,
      playerY + camHeight,
      player.y - fz * followDist
    );
    _lookDesired.set(
      player.x + fx * lookAhead,
      playerY + lookHeight,
      player.y + fz * lookAhead
    );

    if (!this.cameraInitialized) {
      this.camera.position.copy(_camDesired);
      this.camera.lookAt(_lookDesired);
      this.cameraInitialized = true;
    } else {
      const safeDt = Math.min(dt, 0.05);
      const lambda = 12;
      this.camera.position.x = THREE.MathUtils.damp(this.camera.position.x, _camDesired.x, lambda, safeDt);
      this.camera.position.y = THREE.MathUtils.damp(this.camera.position.y, _camDesired.y, lambda, safeDt);
      this.camera.position.z = THREE.MathUtils.damp(this.camera.position.z, _camDesired.z, lambda, safeDt);
      this.camera.lookAt(_lookDesired);
    }

    // Update night headlight beam from player front bumper
    this.playerHeadSpot.position.set(player.x + fx * (player.length * 0.45), playerY + 7, player.y + fz * (player.length * 0.45));
    this.playerHeadTarget.position.set(player.x + fx * 180, playerY + 1, player.y + fz * 180);
  }

  /**
   * Computes exact Y elevation across CBD, Newmarket, sunken SH1 Expressway, and sloped ramps
   */
  private getSurfaceY(x: number, z: number, elevation: 'lower' | 'upper'): number {
    // 1. Check Overpass flyover ramps (K' Rd Exit, Waikato Newmarket Exit, Waikato Hamilton WB Entry) when on upper deck
    if (elevation === 'upper') {
      for (const overpassId of ['kroad_exit', 'waikato_nm_exit', 'waikato_ham_wb_exit']) {
        const samples = this.rampSamples.get(overpassId);
        if (samples) {
          const t = this.findNearestSplineT(samples, x, z, 38);
          if (t !== null) return this.kroadExitY(t);
        }
      }
    }

    // 2. Check sloped ground ramps
    const rampElevations: [string, boolean][] = [
      ['kroad_entry', false],
      ['newmarket_exit', true],
      ['newmarket_entry', false],
      ['waikato_nm_entry', false],
      ['waikato_ham_exit', true],
      ['waikato_ham_entry', false],
      ['waikato_ham_eb_entry', false],
    ];
    for (const [id, ascendingToSurface] of rampElevations) {
      const samples = this.rampSamples.get(id);
      if (samples) {
        const t = this.findNearestSplineT(samples, x, z, 38);
        if (t !== null) {
          const u = this.smoothstep(t);
          return ascendingToSurface
            ? THREE.MathUtils.lerp(TRENCH_Y, 0, u)
            : THREE.MathUtils.lerp(0, TRENCH_Y, u);
        }
      }
    }

    // 2b. Waikato Expy Eastern Portal Ramp (rising smoothly from TRENCH_Y to 0 between 107550..108150)
    if (
      Math.abs(z - EXPRESSWAY_Y) < 150 &&
      x >= MAP_CONFIG.waikatoPortalStartX &&
      x <= MAP_CONFIG.waikatoPortalEndX
    ) {
      const u = this.smoothstep(
        (x - MAP_CONFIG.waikatoPortalStartX) /
          (MAP_CONFIG.waikatoPortalEndX - MAP_CONFIG.waikatoPortalStartX)
      );
      return THREE.MathUtils.lerp(TRENCH_Y, 0, u);
    }

    // 3. Sunken 8-lane SH1 & Waikato Expressway trench
    if (elevation === 'lower') {
      return TRENCH_Y;
    }

    return 0;
  }

  private kroadExitY(t: number): number {
    // Starts at t=0 in SH1 trench (-56), arcs cleanly over kroad_entry up to +22 at t~0.55, touches down at 0 at t=1.0
    if (t < 0.55) {
      const u = this.smoothstep(t / 0.55);
      return THREE.MathUtils.lerp(TRENCH_Y, KROAD_FLYOVER_PEAK_Y, u);
    }
    const u = this.smoothstep((t - 0.55) / 0.45);
    return THREE.MathUtils.lerp(KROAD_FLYOVER_PEAK_Y, 0, u);
  }

  private smoothstep(t: number): number {
    const c = THREE.MathUtils.clamp(t, 0, 1);
    return c * c * (3 - 2 * c);
  }

  private findNearestSplineT(samples: SplineSample[], x: number, z: number, maxDist: number): number | null {
    let bestSq = maxDist * maxDist;
    let bestT: number | null = null;
    for (let i = 0; i < samples.length; i++) {
      const s = samples[i];
      const dSq = (x - s.x) ** 2 + (z - s.z) ** 2;
      if (dSq < bestSq) {
        bestSq = dSq;
        bestT = s.t;
      }
    }
    return bestT;
  }

  private precomputeRampSplines() {
    for (const ramp of EXPRESSWAY_RAMPS) {
      const pts = ramp.points;
      const samples: SplineSample[] = [];
      if (pts.length < 2) continue;

      // Sample C1 midpoint quadratic spline identically to CanvasRenderer
      const rawPoints: { x: number; z: number }[] = [];
      let prevX = pts[0].x;
      let prevZ = pts[0].y;
      rawPoints.push({ x: prevX, z: prevZ });

      const subSteps = 12;
      for (let i = 1; i < pts.length - 1; i++) {
        const cx = pts[i].x;
        const cz = pts[i].y;
        const ex = (pts[i].x + pts[i + 1].x) / 2;
        const ez = (pts[i].y + pts[i + 1].y) / 2;
        for (let s = 1; s <= subSteps; s++) {
          const u = s / subSteps;
          const inv = 1 - u;
          rawPoints.push({
            x: inv * inv * prevX + 2 * inv * u * cx + u * u * ex,
            z: inv * inv * prevZ + 2 * inv * u * cz + u * u * ez,
          });
        }
        prevX = ex;
        prevZ = ez;
      }
      const last = pts[pts.length - 1];
      for (let s = 1; s <= subSteps; s++) {
        const u = s / subSteps;
        rawPoints.push({
          x: THREE.MathUtils.lerp(prevX, last.x, u),
          z: THREE.MathUtils.lerp(prevZ, last.y, u),
        });
      }

      for (let i = 0; i < rawPoints.length; i++) {
        const pPrev = rawPoints[Math.max(0, i - 1)];
        const pNext = rawPoints[Math.min(rawPoints.length - 1, i + 1)];
        let tx = pNext.x - pPrev.x;
        let tz = pNext.z - pPrev.z;
        const len = Math.hypot(tx, tz) || 1;
        tx /= len;
        tz /= len;
        samples.push({
          x: rawPoints[i].x,
          z: rawPoints[i].z,
          tx,
          tz,
          t: i / (rawPoints.length - 1),
        });
      }
      this.rampSamples.set(ramp.id, samples);
    }
  }

  private buildCityWorld() {
    // 1. Ground terrain planes split North and South of the sunken SH1 & Waikato Expressway trench (-600..108200)
    this.groundMat = new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.94,
      metalness: 0.0,
    });
    const westTerrainX2 = MAP_CONFIG.waikatoPortalEndX + 60;
    const westTerrainW = westTerrainX2 + 600;
    const westTerrainMidX = (-600 + westTerrainX2) / 2;

    const northZ1 = 240;
    const northZ2 = EXPRESSWAY_Y - BRIDGE_DECK_HALF_Z; // 2648
    const northLen = northZ2 - northZ1;
    const northTerrain = new THREE.Mesh(new THREE.PlaneGeometry(westTerrainW, northLen), this.groundMat);
    northTerrain.rotation.x = -Math.PI / 2;
    northTerrain.position.set(westTerrainMidX, -0.35, northZ1 + northLen / 2);
    northTerrain.receiveShadow = true;
    this.scene.add(northTerrain);

    const southZ1 = EXPRESSWAY_Y + BRIDGE_DECK_HALF_Z; // 2952
    const southZ2 = MAP_CONFIG.height + 600;
    const southLen = southZ2 - southZ1;
    const southTerrain = new THREE.Mesh(new THREE.PlaneGeometry(westTerrainW, southLen), this.groundMat);
    southTerrain.rotation.x = -Math.PI / 2;
    southTerrain.position.set(westTerrainMidX, -0.35, southZ1 + southLen / 2);
    southTerrain.receiveShadow = true;
    this.scene.add(southTerrain);

    // 1b. Roundabout -> SH29 Tauranga Hwy -> 3x3 Downtown Tauranga Ground Plane (108150..119355)
    const eastTerrainX1 = MAP_CONFIG.waikatoPortalEndX - 100;
    const eastTerrainX2 = 119355;
    const eastTerrainW = eastTerrainX2 - eastTerrainX1;
    const eastTerrain = new THREE.Mesh(new THREE.PlaneGeometry(eastTerrainW, 4200), this.groundMat);
    eastTerrain.rotation.x = -Math.PI / 2;
    eastTerrain.position.set((eastTerrainX1 + eastTerrainX2) / 2, -0.35, 1700);
    eastTerrain.receiveShadow = true;
    this.scene.add(eastTerrain);

    // 2. Waitematā Harbour Water in Auckland Sector ONLY (x = -600..5800, z = -600..240) & concrete seawall
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0284c7,
      roughness: 0.18,
      metalness: 0.35,
    });
    const harbourWater = new THREE.Mesh(new THREE.PlaneGeometry(6400, 840), waterMat);
    harbourWater.rotation.x = -Math.PI / 2;
    harbourWater.position.set(2600, -4.5, -180);
    this.scene.add(harbourWater);

    const wallMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
    const seawall = new THREE.Mesh(new THREE.BoxGeometry(6400, 6, 22), wallMat);
    seawall.position.set(2600, -2, 248);
    this.scene.add(seawall);

    // 2a-taupo. Lake Taupo (north of Lake Terrace) & Tauranga Harbour (east of The Strand)
    const taupoLakeTop = MAP_CONFIG.minY - 800;
    const taupoLakeBottom = MAP_CONFIG.lakeTerraceY - 135;
    const taupoLakeH = taupoLakeBottom - taupoLakeTop;
    const lakeTaupoMesh = new THREE.Mesh(new THREE.PlaneGeometry(5600, taupoLakeH), waterMat);
    lakeTaupoMesh.rotation.x = -Math.PI / 2;
    lakeTaupoMesh.position.set(MAP_CONFIG.roundaboutX, -3.2, taupoLakeTop + taupoLakeH / 2);
    this.scene.add(lakeTaupoMesh);

    const beachMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.92 });
    const taupoBeach = new THREE.Mesh(new THREE.PlaneGeometry(5600, 42), beachMat);
    taupoBeach.rotation.x = -Math.PI / 2;
    taupoBeach.position.set(MAP_CONFIG.roundaboutX, -0.18, taupoLakeBottom + 21);
    this.scene.add(taupoBeach);

    const woodMat = new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.88 });
    const jettyDeck = new THREE.Mesh(new THREE.BoxGeometry(36, 4, 155), woodMat);
    jettyDeck.position.set(MAP_CONFIG.roundaboutX, -0.4, taupoLakeBottom - 70);
    const jettyTee = new THREE.Mesh(new THREE.BoxGeometry(120, 4, 24), woodMat);
    jettyTee.position.set(MAP_CONFIG.roundaboutX, -0.4, taupoLakeBottom - 142);
    this.scene.add(jettyDeck, jettyTee);

    // Tauranga Harbour east of The Strand
    const taurangaHarbour = new THREE.Mesh(new THREE.PlaneGeometry(1400, 4200), waterMat);
    taurangaHarbour.rotation.x = -Math.PI / 2;
    taurangaHarbour.position.set(120060, -3.2, 1700);
    const trgSeawall = new THREE.Mesh(new THREE.BoxGeometry(22, 6, 4200), wallMat);
    trgSeawall.position.set(119348, -2, 1700);
    this.scene.add(taurangaHarbour, trgSeawall);

    // 2b. Scenic Waikato River on eastern edge of Hamilton (split North & South of expressway trench)
    const riverNorthTop = -500;
    const riverNorthLen = northZ2 - riverNorthTop;
    const waikatoRiverNorth = new THREE.Mesh(new THREE.PlaneGeometry(260, riverNorthLen), waterMat);
    waikatoRiverNorth.rotation.x = -Math.PI / 2;
    waikatoRiverNorth.position.set(107210, -2.5, riverNorthTop + riverNorthLen / 2);
    const riverSouthBottom = MAP_CONFIG.height + 500;
    const riverSouthLen = riverSouthBottom - southZ1;
    const waikatoRiverSouth = new THREE.Mesh(new THREE.PlaneGeometry(260, riverSouthLen), waterMat);
    waikatoRiverSouth.rotation.x = -Math.PI / 2;
    waikatoRiverSouth.position.set(107210, -2.5, southZ1 + riverSouthLen / 2);
    this.scene.add(waikatoRiverNorth, waikatoRiverSouth);

    // 2c. Rural Waikato, Taupo & Kaimai Countryside Farmland strips
    this.ruralGrassMat = new THREE.MeshStandardMaterial({ color: 0x7aa85c, roughness: 0.94 });
    const ruralLen = 104700 - 5600;
    const ruralMidX = (5600 + 104700) / 2;
    const ruralNorth = new THREE.Mesh(new THREE.PlaneGeometry(ruralLen, northLen), this.ruralGrassMat);
    ruralNorth.rotation.x = -Math.PI / 2;
    ruralNorth.position.set(ruralMidX, -0.3, northZ1 + northLen / 2);
    ruralNorth.receiveShadow = true;
    this.scene.add(ruralNorth);

    const ruralSouth = new THREE.Mesh(new THREE.PlaneGeometry(ruralLen, southLen), this.ruralGrassMat);
    ruralSouth.rotation.x = -Math.PI / 2;
    ruralSouth.position.set(ruralMidX, -0.3, southZ1 + southLen / 2);
    ruralSouth.receiveShadow = true;
    this.scene.add(ruralSouth);

    // Taupo North countryside corridor (6000 wide north of z=0 for super-winding S-curves; narrower south throat avoids Waikato River)
    const taupoNorthStart = MAP_CONFIG.lakeTerraceY - 95;
    const taupoNorthLen = 0 - taupoNorthStart;
    const taupoCorridorNorth = new THREE.Mesh(new THREE.PlaneGeometry(6000, taupoNorthLen), this.ruralGrassMat);
    taupoCorridorNorth.rotation.x = -Math.PI / 2;
    taupoCorridorNorth.position.set(MAP_CONFIG.roundaboutX, -0.3, taupoNorthStart + taupoNorthLen / 2);
    taupoCorridorNorth.receiveShadow = true;
    this.scene.add(taupoCorridorNorth);

    const taupoCorridorSouth = new THREE.Mesh(new THREE.PlaneGeometry(3100, 2100), this.ruralGrassMat);
    taupoCorridorSouth.rotation.x = -Math.PI / 2;
    taupoCorridorSouth.position.set(MAP_CONFIG.roundaboutX, -0.3, 1050);
    taupoCorridorSouth.receiveShadow = true;
    this.scene.add(taupoCorridorSouth);

    const taupoApronTop = MAP_CONFIG.lakeTerraceY - 95;
    const taupoApronBot = MAP_CONFIG.taupoTownY + 130;
    const taupoTownApron = new THREE.Mesh(
      new THREE.PlaneGeometry(1950, taupoApronBot - taupoApronTop),
      this.groundMat
    );
    taupoTownApron.rotation.x = -Math.PI / 2;
    taupoTownApron.position.set(MAP_CONFIG.roundaboutX, -0.22, (taupoApronTop + taupoApronBot) / 2);
    this.scene.add(taupoTownApron);

    // Kaimai countryside flanking SH29 Tauranga Hwy
    const kaimaiLen = 117900 - 109100;
    const kaimaiPlane = new THREE.Mesh(new THREE.PlaneGeometry(kaimaiLen, 3900), this.ruralGrassMat);
    kaimaiPlane.rotation.x = -Math.PI / 2;
    kaimaiPlane.position.set((109100 + 117900) / 2, -0.28, 1700);
    kaimaiPlane.receiveShadow = true;
    this.scene.add(kaimaiPlane);

    this.ruralDecorGroup = new THREE.Group();
    this.scene.add(this.ruralDecorGroup);
    this.buildWaikatoRuralDecor();

    // 3. Auckland Domain & Grafton Parklands Greenbelt (x: 2840..3980, z: 320..2300)
    this.domainGrassMat = new THREE.MeshStandardMaterial({ color: 0x86efac, roughness: 0.9 });
    const domain = new THREE.Mesh(new THREE.PlaneGeometry(1140, 1980), this.domainGrassMat);
    domain.rotation.x = -Math.PI / 2;
    domain.position.set(3410, -0.25, 1310);
    domain.receiveShadow = true;
    this.scene.add(domain);

    // Domain Park Trees (InstancedMesh — strictly inside Domain greenbelt, NEVER on Hobson St!)
    this.domainTreesGroup = new THREE.Group();
    this.scene.add(this.domainTreesGroup);
    this.buildDomainTrees();

    // 4. Sunken SH1 Southern & Waikato Expressways (Y = TRENCH_Y) + Portal Slope + Piers
    this.buildExpresswayTrench();

    // 5. Surface Streets, Bridges over Expressways, Lane Markings & Zebra Crossings
    this.buildSurfaceStreets();

    // 6. Sloped Entry/Exit Ramps & Viaduct Flyovers + Gores
    this.buildExpresswayRamps();

    // 7. 3D City Buildings & Landmarks (Auckland/Newmarket/Tauranga/Taupo separated from Hamilton so TOP-A never hides Hamilton)
    this.buildingsGroup = new THREE.Group();
    this.scene.add(this.buildingsGroup);
    this.hamiltonBuildingsGroup = new THREE.Group();
    this.scene.add(this.hamiltonBuildingsGroup);
    this.buildSkylineAndLandmarks();

    // 7a. Waikato End Connector, Roundabout ( ), Signage & 6 Taupo Restaurants
    this.buildRoundaboutAndTaupo3D();

    // 7b. TOP-A Mode Parks Group (Auckland & Newmarket ONLY — NOT available in Hamilton)
    this.topAParksGroup = new THREE.Group();
    this.topAParksGroup.visible = false;
    this.scene.add(this.topAParksGroup);
    this.buildTopAParks3D();

    // 8. 3D Traffic Light Signal Poles & Heads at all intersections
    this.buildTrafficSignals();

    // 9. 30 Paired Bus Stops (Kerb bays, AT glass shelters without benches, waiting passengers)
    this.buildBusStops3D();
  }

  private applyTopMode(mode: TopMode) {
    if (this.currentTopMode === mode) return;
    this.currentTopMode = mode;
    const isTopGrass = mode === 'top_a' || mode === 'top_b';
    if (this.buildingsGroup) this.buildingsGroup.visible = mode === 'normal';
    // Hamilton does not support TOP-A Mode: buildings stay visible unless pure-grass TOP-B is active
    if (this.hamiltonBuildingsGroup) this.hamiltonBuildingsGroup.visible = mode !== 'top_b';
    if (this.topAParksGroup) this.topAParksGroup.visible = mode === 'top_a';
    if (this.domainTreesGroup) this.domainTreesGroup.visible = mode !== 'top_b';
    if (this.ruralDecorGroup) this.ruralDecorGroup.visible = mode !== 'top_b';
    if (this.groundMat) {
      this.groundMat.color.setHex(isTopGrass ? 0x6b8c54 : 0xcbd5e1);
    }
    if (this.domainGrassMat) {
      this.domainGrassMat.color.setHex(isTopGrass ? 0x6b8c54 : 0x86efac);
    }
    if (this.ruralGrassMat) {
      this.ruralGrassMat.color.setHex(isTopGrass ? 0x6b8c54 : 0x7aa85c);
    }
  }

  private buildDomainTrees() {
    const trunkGeo = new THREE.CylinderGeometry(2.5, 3.2, 22, 7);
    const canopyGeo = new THREE.SphereGeometry(14, 10, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.82 });

    const spots: { x: number; z: number; s: number }[] = [];
    for (let x = 2900; x <= 3920; x += 170) {
      for (let z = 390; z <= 2200; z += 190) {
        const jx = x + (((x * 13 + z * 7) % 60) - 30);
        const jz = z + (((x * 5 + z * 17) % 60) - 30);
        const s = 0.85 + ((x + z) % 30) / 100;
        spots.push({ x: jx, z: jz, s });
      }
    }

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
    const tint = new THREE.Color();

    spots.forEach((sp, idx) => {
      _dummy.position.set(sp.x, 11 * sp.s, sp.z);
      _dummy.scale.set(sp.s, sp.s, sp.s);
      _dummy.rotation.set(0, 0, 0);
      _dummy.updateMatrix();
      trunks.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(sp.x, 26 * sp.s, sp.z);
      _dummy.scale.set(sp.s * 1.15, sp.s, sp.s * 1.15);
      _dummy.updateMatrix();
      canopies.setMatrixAt(idx, _dummy.matrix);

      tint.setHSL(0.36 + ((idx % 5) - 2) * 0.012, 0.58, 0.36 + (idx % 3) * 0.04);
      canopies.setColorAt(idx, tint);
    });
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();
    this.domainTreesGroup.add(trunks, canopies);
  }

  private buildWaikatoRuralDecor() {
    const trunkGeo = new THREE.CylinderGeometry(2.8, 3.6, 26, 7);
    const canopyGeo = new THREE.SphereGeometry(16, 8, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.85 });

    const spots: { x: number; z: number; s: number }[] = [];
    for (let x = 6000; x <= 104000; x += 650) {
      const jitter = ((x * 17) % 180) - 90;
      spots.push({ x: x + jitter, z: 2510 - ((x * 7) % 90), s: 0.95 + (x % 4) * 0.15 });
      spots.push({ x: x - jitter, z: 3090 + ((x * 11) % 90), s: 0.95 + (x % 3) * 0.18 });
    }
    // Pine & native trees flanking super-winding SH1 Thermal Explorer Hwy North to Taupo
    for (let i = 6; i < TAUPO_HIGHWAY_POINTS.length - 6; i += 8) {
      const pt = TAUPO_HIGHWAY_POINTS[i];
      const jitter = Math.abs((i * 19) % 75);
      const offW = 140 + jitter;
      const offE = -(140 + ((i * 23) % 75));
      spots.push({
        x: pt.x + offW * pt.ty,
        z: pt.y - offW * pt.tx,
        s: 1.05 + (i % 3) * 0.15,
      });
      spots.push({
        x: pt.x + offE * pt.ty,
        z: pt.y - offE * pt.tx,
        s: 1.0 + (i % 4) * 0.14,
      });
    }
    // Kaimai & orchard shelterbelts flanking SH29 Tauranga Hwy
    for (let x = 109400; x <= 117600; x += 650) {
      const jitter = (x * 11) % 70;
      spots.push({ x, z: MAP_CONFIG.roundaboutY - 135 - jitter, s: 1.0 + (x % 3) * 0.15 });
      spots.push({ x: x + 300, z: MAP_CONFIG.roundaboutY + 135 + jitter, s: 0.95 + (x % 4) * 0.14 });
    }

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, spots.length);
    const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, spots.length);
    const tint = new THREE.Color();

    spots.forEach((sp, idx) => {
      _dummy.position.set(sp.x, 13 * sp.s, sp.z);
      _dummy.scale.set(sp.s, sp.s, sp.s);
      _dummy.rotation.set(0, 0, 0);
      _dummy.updateMatrix();
      trunks.setMatrixAt(idx, _dummy.matrix);

      _dummy.position.set(sp.x, 29 * sp.s, sp.z);
      _dummy.scale.set(sp.s * 1.2, sp.s, sp.s * 1.2);
      _dummy.updateMatrix();
      canopies.setMatrixAt(idx, _dummy.matrix);

      tint.setHSL(0.34 + ((idx % 5) - 2) * 0.015, 0.52, 0.34 + (idx % 3) * 0.04);
      canopies.setColorAt(idx, tint);
    });
    trunks.instanceMatrix.needsUpdate = true;
    canopies.instanceMatrix.needsUpdate = true;
    if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
    trunks.computeBoundingSphere();
    canopies.computeBoundingSphere();
    this.ruralDecorGroup.add(trunks, canopies);
  }

  private createDashedLineTexture(): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 16;
    const ctx = c.getContext('2d')!;
    ctx.clearRect(0, 0, 128, 16);
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 2, 64, 12);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  }

  private buildExpresswayTrench() {
    const sh1 = this.roads.find((r) => r.id === 'expy_sh1_southern');
    const waikato = this.roads.find((r) => r.id === 'expy_waikato');
    const shoulderMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.9 });
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0xeab308 });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const retainingMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.78,
      metalness: 0.05,
    });
    const wallHeight = Math.abs(TRENCH_Y) + 10;
    const wallCenterY = TRENCH_Y + wallHeight / 2;

    const addWallSpan = (x1: number, x2: number, z: number) => {
      const w = x2 - x1;
      if (w <= 4) return;
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, wallHeight, 10), retainingMat);
      wall.position.set((x1 + x2) / 2, wallCenterY, z);
      wall.receiveShadow = true;
      this.scene.add(wall);
    };

    // 1. 8-Lane SH1 Southern Expressway (0..5600)
    if (sh1) {
      const len = sh1.x2 - sh1.x1;
      const midX = (sh1.x1 + sh1.x2) / 2;

      const shoulderFloor = new THREE.Mesh(new THREE.PlaneGeometry(len, sh1.width + 28), shoulderMat);
      shoulderFloor.rotation.x = -Math.PI / 2;
      shoulderFloor.position.set(midX, TRENCH_Y - 0.1, EXPRESSWAY_Y);
      this.scene.add(shoulderFloor);

      const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(len, sh1.width), this.expyAsphaltMat);
      asphalt.rotation.x = -Math.PI / 2;
      asphalt.position.set(midX, TRENCH_Y, EXPRESSWAY_Y);
      asphalt.receiveShadow = true;
      this.scene.add(asphalt);

      const barrier = new THREE.Mesh(new THREE.BoxGeometry(len, 10, 22), barrierMat);
      barrier.position.set(midX, TRENCH_Y + 5, EXPRESSWAY_Y);
      this.scene.add(barrier);

      [-14, 14].forEach((dz) => {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.5), yellowMat);
        line.rotation.x = -Math.PI / 2;
        line.position.set(midX, TRENCH_Y + 0.18, EXPRESSWAY_Y + dz);
        this.scene.add(line);
      });

      const northSpans = [
        [0, 3195],
        [3520, 3660],
        [3995, 5300],
      ];
      northSpans.forEach(([a, b]) => {
        const edge = new THREE.Mesh(new THREE.PlaneGeometry(b - a, 3), whiteMat);
        edge.rotation.x = -Math.PI / 2;
        edge.position.set((a + b) / 2, TRENCH_Y + 0.18, EXPRESSWAY_Y - 135);
        this.scene.add(edge);
      });
      const southSpans = [
        [0, 3500],
        [3915, len],
      ];
      southSpans.forEach(([a, b]) => {
        const edge = new THREE.Mesh(new THREE.PlaneGeometry(b - a, 3), whiteMat);
        edge.rotation.x = -Math.PI / 2;
        edge.position.set((a + b) / 2, TRENCH_Y + 0.18, EXPRESSWAY_Y + 135);
        this.scene.add(edge);
      });

      const dividerOffsets = [-108, -76, -44, 44, 76, 108];
      const dashStep = 44;
      const dashCount = dividerOffsets.length * Math.floor(len / dashStep);
      const dashGeo = new THREE.PlaneGeometry(22, 2.2);
      dashGeo.rotateX(-Math.PI / 2);
      const dashes = new THREE.InstancedMesh(dashGeo, whiteMat, dashCount);
      let idx = 0;
      for (const dz of dividerOffsets) {
        for (let x = 22; x < len - 22; x += dashStep) {
          if (idx >= dashCount) break;
          _dummy.position.set(x, TRENCH_Y + 0.18, EXPRESSWAY_Y + dz);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(1, 1, 1);
          _dummy.updateMatrix();
          dashes.setMatrixAt(idx++, _dummy.matrix);
        }
      }
      dashes.count = idx;
      dashes.instanceMatrix.needsUpdate = true;
      dashes.computeBoundingSphere();
      this.scene.add(dashes);

      [
        [0, 3170],
        [3540, 3640],
        [4020, 4150],
        [4310, 5260],
      ].forEach(([a, b]) => addWallSpan(a, b, EXPRESSWAY_Y - BRIDGE_DECK_HALF_Z - 4));

      [
        [0, 3480],
        [3940, 4150],
        [4310, len],
      ].forEach(([a, b]) => addWallSpan(a, b, EXPRESSWAY_Y + BRIDGE_DECK_HALF_Z + 4));

      this.addGorePatch(3660, EXPRESSWAY_Y - 140, 3960, EXPRESSWAY_Y - 140, 3960, EXPRESSWAY_Y - 210);
      this.addGorePatch(3520, EXPRESSWAY_Y - 140, 3230, EXPRESSWAY_Y - 140, 3230, EXPRESSWAY_Y - 210);
      this.addGorePatch(3500, EXPRESSWAY_Y + 140, 3860, EXPRESSWAY_Y + 140, 3860, EXPRESSWAY_Y + 215);
      this.addGorePatch(5580, EXPRESSWAY_Y - 140, 5280, EXPRESSWAY_Y - 140, 5280, EXPRESSWAY_Y - 200);
    }

    // 2. 4-Lane Divided Waikato Expressway (5600..107550 trench + 107550..108150 portal ramp)
    if (waikato) {
      const portalStart = MAP_CONFIG.waikatoPortalStartX;
      const portalEnd = MAP_CONFIG.waikatoPortalEndX;
      const len = portalStart - waikato.x1;
      const midX = (waikato.x1 + portalStart) / 2;

      const shoulderFloor = new THREE.Mesh(new THREE.PlaneGeometry(len, waikato.width + 26), shoulderMat);
      shoulderFloor.rotation.x = -Math.PI / 2;
      shoulderFloor.position.set(midX, TRENCH_Y - 0.1, EXPRESSWAY_Y);
      this.scene.add(shoulderFloor);

      const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(len, waikato.width), this.expyAsphaltMat);
      asphalt.rotation.x = -Math.PI / 2;
      asphalt.position.set(midX, TRENCH_Y, EXPRESSWAY_Y);
      asphalt.receiveShadow = true;
      this.scene.add(asphalt);

      const barrier = new THREE.Mesh(new THREE.BoxGeometry(len, 10, 22), barrierMat);
      barrier.position.set(midX, TRENCH_Y + 5, EXPRESSWAY_Y);
      this.scene.add(barrier);

      [-14, 14].forEach((dz) => {
        const line = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.5), yellowMat);
        line.rotation.x = -Math.PI / 2;
        line.position.set(midX, TRENCH_Y + 0.18, EXPRESSWAY_Y + dz);
        this.scene.add(line);
      });

      [-99, 99].forEach((dz) => {
        const edge = new THREE.Mesh(new THREE.PlaneGeometry(len, 3), whiteMat);
        edge.rotation.x = -Math.PI / 2;
        edge.position.set(midX, TRENCH_Y + 0.18, EXPRESSWAY_Y + dz);
        this.scene.add(edge);
      });

      // Repeating CanvasTexture for crisp dashed lane dividers along the entire Waikato Expressway
      const dashTex = this.createDashedLineTexture();
      dashTex.repeat.set(Math.round(len / 48), 1);
      const dashMat = new THREE.MeshBasicMaterial({ map: dashTex, transparent: true });
      [-56, 56].forEach((dz) => {
        const strip = new THREE.Mesh(new THREE.PlaneGeometry(len, 2.4), dashMat);
        strip.rotation.x = -Math.PI / 2;
        strip.position.set(midX, TRENCH_Y + 0.19, EXPRESSWAY_Y + dz);
        this.scene.add(strip);
      });

      // Sloped 3D Portal Ramp rising from TRENCH_Y (-56) at 107550 to 0 at 108150
      const pSteps = 20;
      const pVerts: number[] = [];
      const pIndices: number[] = [];
      const pHalf = waikato.width / 2;
      for (let i = 0; i <= pSteps; i++) {
        const u = i / pSteps;
        const px = THREE.MathUtils.lerp(portalStart, portalEnd, u);
        const py = THREE.MathUtils.lerp(TRENCH_Y, 0, this.smoothstep(u));
        pVerts.push(px, py + 0.25, EXPRESSWAY_Y - pHalf);
        pVerts.push(px, py + 0.25, EXPRESSWAY_Y + pHalf);
        if (i < pSteps) {
          const a = i * 2;
          const b = i * 2 + 1;
          const c = (i + 1) * 2;
          const d = (i + 1) * 2 + 1;
          pIndices.push(a, c, b, b, c, d);
        }
      }
      const portalGeo = new THREE.BufferGeometry();
      portalGeo.setAttribute('position', new THREE.Float32BufferAttribute(pVerts, 3));
      portalGeo.setIndex(pIndices);
      portalGeo.computeVertexNormals();
      const portalMesh = new THREE.Mesh(portalGeo, this.expyAsphaltMat);
      portalMesh.material.side = THREE.DoubleSide;
      portalMesh.receiveShadow = true;
      this.scene.add(portalMesh);

      // Retaining walls near Newmarket & Hamilton interchanges + rural guardrails along Waikato Expy
      addWallSpan(5600, 6200, EXPRESSWAY_Y - BRIDGE_DECK_HALF_Z - 4);
      addWallSpan(5840, 6200, EXPRESSWAY_Y + BRIDGE_DECK_HALF_Z + 4);
      addWallSpan(103800, 104350, EXPRESSWAY_Y - BRIDGE_DECK_HALF_Z - 4);
      addWallSpan(104860, 106120, EXPRESSWAY_Y - BRIDGE_DECK_HALF_Z - 4);
      addWallSpan(106340, 106790, EXPRESSWAY_Y - BRIDGE_DECK_HALF_Z - 4);
      addWallSpan(107350, portalStart, EXPRESSWAY_Y - BRIDGE_DECK_HALF_Z - 4);
      addWallSpan(103800, 105480, EXPRESSWAY_Y + BRIDGE_DECK_HALF_Z + 4);
      addWallSpan(105880, 106120, EXPRESSWAY_Y + BRIDGE_DECK_HALF_Z + 4);
      addWallSpan(106340, 107060, EXPRESSWAY_Y + BRIDGE_DECK_HALF_Z + 4);
      addWallSpan(107350, portalStart, EXPRESSWAY_Y + BRIDGE_DECK_HALF_Z + 4);

      // W-beam steel guardrails flanking the 10-minute countryside corridor
      const railMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.65, roughness: 0.4 });
      const ruralSpan = 103800 - 6200;
      [-118, 118].forEach((dz) => {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(ruralSpan, 6, 3), railMat);
        rail.position.set((6200 + 103800) / 2, TRENCH_Y + 4.5, EXPRESSWAY_Y + dz);
        this.scene.add(rail);
      });

      this.addGorePatch(104350, EXPRESSWAY_Y - 102, 104650, EXPRESSWAY_Y - 102, 104650, EXPRESSWAY_Y - 180);
      this.addGorePatch(105480, EXPRESSWAY_Y + 102, 105800, EXPRESSWAY_Y + 102, 105800, EXPRESSWAY_Y + 165);
      this.addGorePatch(107280, EXPRESSWAY_Y - 102, 106980, EXPRESSWAY_Y - 102, 106980, EXPRESSWAY_Y - 165);
    }

    // Overhead Motorway Gantries spanning SH1, Waikato Expressway & Hamilton approach
    this.buildMotorwayGantry(2970, EXPRESSWAY_Y - 76, 130, 'TO CITY / K ROAD', 'EXIT 400m ↗');
    this.buildMotorwayGantry(3610, EXPRESSWAY_Y - 76, 130, 'SH1 NEWMARKET', 'GILLIES AVE EXIT ↗');
    this.buildMotorwayGantry(3560, EXPRESSWAY_Y + 76, 130, 'CITY CENTRE', 'K ROAD / GRAFTON ↖');
    this.buildMotorwayGantry(5820, EXPRESSWAY_Y - 56, 108, 'WAIKATO EXPRESSWAY', 'HAMILTON 10 MIN · 110 km/h');
    this.buildMotorwayGantry(30000, EXPRESSWAY_Y - 56, 108, 'WAIKATO EXPRESSWAY', 'HAMILTON 7.5 MIN · 110 km/h');
    this.buildMotorwayGantry(55000, EXPRESSWAY_Y - 56, 108, 'WAIKATO EXPRESSWAY', 'HAMILTON 5.0 MIN · 110 km/h');
    this.buildMotorwayGantry(80000, EXPRESSWAY_Y - 56, 108, 'WAIKATO EXPRESSWAY', 'HAMILTON 2.5 MIN · 110 km/h');
    this.buildMotorwayGantry(104260, EXPRESSWAY_Y - 56, 108, 'HAMILTON ENTRY ↗', 'BRIDGE ST OFF-RAMP · 50 km/h');
    this.buildMotorwayGantry(104600, EXPRESSWAY_Y + 56, 108, 'WAIKATO EXPY WEST', 'NEWMARKET / AKL 10 MIN · 110');
    this.buildMotorwayGantry(107480, EXPRESSWAY_Y - 56, 108, 'ROUNDABOUT AHEAD ↻', 'TAUPŌ 45s@100 · TAURANGA 1m@100');
    this.buildMotorwayGantry(107540, EXPRESSWAY_Y + 56, 108, 'HAMILTON ENTRY ↖', 'FLYOVER TO BRIDGE ST / GREY ST');
  }

  private addGorePatch(x1: number, z1: number, x2: number, z2: number, x3: number, z3: number) {
    const shape = new THREE.Shape();
    shape.moveTo(x1, z1);
    shape.lineTo(x2, z2);
    shape.lineTo(x3, z3);
    shape.closePath();

    const geo = new THREE.ShapeGeometry(shape);
    geo.rotateX(-Math.PI / 2);
    // ShapeGeometry rotates +Y to +Z? Let's use explicit BufferGeometry triangle in XZ plane for exact orientation!
    geo.dispose();

    const buf = new THREE.BufferGeometry();
    const verts = new Float32Array([x1, TRENCH_Y + 0.25, z1, x2, TRENCH_Y + 0.25, z2, x3, TRENCH_Y + 0.25, z3]);
    buf.setAttribute('position', new THREE.BufferAttribute(verts, 3));
    buf.computeVertexNormals();
    const mat = new THREE.MeshBasicMaterial({
      color: 0xe2e8f0,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.scene.add(new THREE.Mesh(buf, mat));
  }

  private buildMotorwayGantry(x: number, zCenter: number, spanZ: number, topText: string, subText: string) {
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.35 });
    const postGeo = new THREE.CylinderGeometry(3.2, 3.8, 52, 8);
    [-spanZ / 2, spanZ / 2].forEach((dz) => {
      const post = new THREE.Mesh(postGeo, steelMat);
      post.position.set(x, TRENCH_Y + 26, zCenter + dz);
      this.scene.add(post);
    });
    const beam = new THREE.Mesh(new THREE.BoxGeometry(4, 4, spanZ + 8), steelMat);
    beam.position.set(x, TRENCH_Y + 50, zCenter);
    this.scene.add(beam);

    const signTex = this.createHighwaySignTexture(topText, subText);
    const signMat = new THREE.MeshStandardMaterial({ map: signTex, roughness: 0.4, metalness: 0.1 });
    const signBoard = new THREE.Mesh(new THREE.BoxGeometry(3, 20, 74), signMat);
    signBoard.position.set(x, TRENCH_Y + 46, zCenter);
    this.scene.add(signBoard);
  }

  private buildSurfaceStreets() {
    const swMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.9 });
    const hobsonPaverMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.85 });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0xeab308 });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });
    const bridgeConcreteMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.85 });
    const parapetMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 });

    const streetRoads = this.roads.filter((r) => !r.isExpressway);

    // 1. Sidewalk beds & road asphalt decks
    for (const r of streetRoads) {
      const extraSw = r.name === 'Hobson St' ? 18 : 0;
      const totalSw = MAP_CONFIG.sidewalkWidth + extraSw;

      if (r.direction === 'horizontal') {
        const len = r.x2 - r.x1;
        const midX = (r.x1 + r.x2) / 2;
        const sw = new THREE.Mesh(new THREE.BoxGeometry(len, 1.4, r.width + totalSw * 2), swMat);
        sw.position.set(midX, -0.4, r.y1);
        this.scene.add(sw);

        const road = new THREE.Mesh(new THREE.PlaneGeometry(len, r.width), this.asphaltMat);
        road.rotation.x = -Math.PI / 2;
        road.position.set(midX, 0.35, r.y1);
        road.receiveShadow = true;
        this.scene.add(road);

        if (r.district === 'tauranga_highway') {
          const yTex = this.createDashedLineTexture();
          yTex.repeat.set(Math.round(len / 44), 1);
          const yDashMat = new THREE.MeshBasicMaterial({ map: yTex, color: 0xeab308, transparent: true });
          const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(len, 3.0), yDashMat);
          centerLine.rotation.x = -Math.PI / 2;
          centerLine.position.set(midX, 0.44, r.y1);
          this.scene.add(centerLine);
        } else if (!r.isOneWay) {
          const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(len, 3.2), yellowMat);
          centerLine.rotation.x = -Math.PI / 2;
          centerLine.position.set(midX, 0.44, r.y1);
          this.scene.add(centerLine);
        }

        // Wellesley St Red Bus Lanes
        if (r.hasBusLanesAndMedian) {
          const busMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.8 });
          [-58, 58].forEach((dz) => {
            const bl = new THREE.Mesh(new THREE.PlaneGeometry(len, 34), busMat);
            bl.rotation.x = -Math.PI / 2;
            bl.position.set(midX, 0.4, r.y1 + dz);
            this.scene.add(bl);
          });
        }
      } else {
        if (r.district === 'taupo_highway') {
          continue; // Rendered as smooth curved BufferGeometry winding road in buildRoundaboutAndTaupo3D()
        }
        const len = r.y2 - r.y1;
        const midZ = (r.y1 + r.y2) / 2;
        const deckMat = r.name === 'Hobson St' ? hobsonPaverMat : swMat;

        const sw = new THREE.Mesh(new THREE.BoxGeometry(r.width + totalSw * 2, 1.4, len), deckMat);
        sw.position.set(r.x1, -0.4, midZ);
        this.scene.add(sw);

        const road = new THREE.Mesh(new THREE.PlaneGeometry(r.width, len), this.asphaltMat);
        road.rotation.x = -Math.PI / 2;
        road.position.set(r.x1, 0.35, midZ);
        road.receiveShadow = true;
        this.scene.add(road);

        if (!r.isOneWay) {
          const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(3.2, len), yellowMat);
          centerLine.rotation.x = -Math.PI / 2;
          centerLine.position.set(r.x1, 0.44, midZ);
          this.scene.add(centerLine);
        }

        // Structural Expressway Overbridge Deck & Piers for CBD vertical streets, Gillies Ave & Victoria St (Ham)
        if (r.district === 'cbd' || r.name === 'Gillies Ave' || r.name === 'Victoria St (Ham)') {
          const bridgeW = r.width + totalSw * 2;
          const bridgeLen = BRIDGE_DECK_HALF_Z * 2;
          const deckSlab = new THREE.Mesh(
            new THREE.BoxGeometry(bridgeW, BRIDGE_DECK_THICKNESS, bridgeLen),
            bridgeConcreteMat
          );
          deckSlab.position.set(r.x1, -BRIDGE_DECK_THICKNESS / 2 - 0.1, EXPRESSWAY_Y);
          deckSlab.castShadow = !this.isSoftwareGl;
          deckSlab.receiveShadow = true;
          this.scene.add(deckSlab);

          // Parapet walls flanking the bridge over Expressway & Waitematā Harbour
          [-bridgeW / 2 + 2.5, bridgeW / 2 - 2.5].forEach((dx) => {
            const pSH1 = new THREE.Mesh(new THREE.BoxGeometry(5, 10, bridgeLen), parapetMat);
            pSH1.position.set(r.x1 + dx, 5, EXPRESSWAY_Y);
            this.scene.add(pSH1);

            if (r.district === 'cbd') {
              const pHarbour = new THREE.Mesh(new THREE.BoxGeometry(4, 9, 240), parapetMat);
              pHarbour.position.set(r.x1 + dx, 4.5, 120);
              this.scene.add(pHarbour);
            }
          });

          // Heavy concrete bridge piers descending to trench floor (on median + outside edges — clear of lanes)
          const pierGeo = new THREE.CylinderGeometry(7, 8, Math.abs(TRENCH_Y) - 4, 12);
          [
            [r.x1 - bridgeW * 0.32, EXPRESSWAY_Y],
            [r.x1 + bridgeW * 0.32, EXPRESSWAY_Y],
            [r.x1 - bridgeW * 0.32, EXPRESSWAY_Y - 144],
            [r.x1 + bridgeW * 0.32, EXPRESSWAY_Y + 144],
          ].forEach(([px, pz]) => {
            const pier = new THREE.Mesh(pierGeo, bridgeConcreteMat);
            pier.position.set(px, TRENCH_Y / 2 - 2, pz);
            pier.castShadow = !this.isSoftwareGl;
            this.scene.add(pier);
          });
        }
      }
    }

    // 1b. Dashed white lane dividers across 4+ lane streets ONLY (2-lane Hamilton streets have solid yellow centerline only)
    const dashTransforms: { x: number; z: number; rotY: number }[] = [];
    const interClearance = 95;
    for (const r of streetRoads) {
      if (r.laneCount === 2) continue;
      const offsets =
        r.name === 'Hobson St'
          ? [-64, -32, 0, 32, 64]
          : [-MAP_CONFIG.laneWidth, MAP_CONFIG.laneWidth];
      if (r.direction === 'horizontal') {
        const roadInters = this.intersections.filter((i) => Math.abs(i.y - r.y1) < 20);
        for (let x = r.x1 + 20; x < r.x2 - 20; x += 34) {
          if (roadInters.some((i) => Math.abs(i.x - x) < interClearance)) continue;
          for (const dz of offsets) {
            dashTransforms.push({ x, z: r.y1 + dz, rotY: 0 });
          }
        }
      } else {
        const roadInters = this.intersections.filter((i) => Math.abs(i.x - r.x1) < 20);
        for (let z = r.y1 + 20; z < r.y2 - 20; z += 34) {
          if (roadInters.some((i) => Math.abs(i.y - z) < interClearance)) continue;
          for (const dx of offsets) {
            dashTransforms.push({ x: r.x1 + dx, z, rotY: Math.PI / 2 });
          }
        }
      }
    }
    if (dashTransforms.length > 0) {
      const dashGeo = new THREE.PlaneGeometry(16, 2.0);
      dashGeo.rotateX(-Math.PI / 2);
      const streetDashes = new THREE.InstancedMesh(dashGeo, whiteMat, dashTransforms.length);
      dashTransforms.forEach((dtItem, idx) => {
        _dummy.position.set(dtItem.x, 0.45, dtItem.z);
        _dummy.rotation.set(0, dtItem.rotY, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        streetDashes.setMatrixAt(idx, _dummy.matrix);
      });
      streetDashes.instanceMatrix.needsUpdate = true;
      streetDashes.computeBoundingSphere();
      this.scene.add(streetDashes);
    }

    // 2. Clean intersection asphalt pads + Zebra pedestrian crossings
    for (const inter of this.intersections) {
      const { nsHalf, ewHalf } = this.getIntersectionHalfSizes(inter);
      const pad = new THREE.Mesh(new THREE.PlaneGeometry(nsHalf * 2 + 8, ewHalf * 2 + 8), this.asphaltMat);
      pad.rotation.x = -Math.PI / 2;
      pad.position.set(inter.x, 0.48, inter.y);
      this.scene.add(pad);

      // Zebra stripes on active intersection legs
      const isOffRamp = inter.id === 'int_nm_GilliesAve_OffRamp';
      const isHamilton = inter.id.startsWith('int_ham_');
      const isTaupo = inter.id.startsWith('int_tp_');
      const isTauranga = inter.id.startsWith('int_trg_');
      const skipN =
        inter.id === 'int_nm_GilliesAve_KhyberPassRd' ||
        inter.id === 'int_nm_Broadway_KhyberPassRd' ||
        (isHamilton && inter.eastWestStreet === 'London St') ||
        (isTaupo && inter.eastWestStreet === 'Lake Terrace') ||
        (isTauranga && inter.eastWestStreet === 'Spring St');
      const skipS =
        inter.id === 'int_nm_Broadway_RemueraRd' ||
        (isHamilton && inter.eastWestStreet === 'Bridge St' && inter.northSouthStreet !== 'Victoria St (Ham)') ||
        (isTaupo && inter.eastWestStreet === 'Spa Rd') ||
        (isTauranga && inter.eastWestStreet === 'Elizabeth St');
      const skipE =
        (inter.northSouthStreet === 'Symonds St' && inter.eastWestStreet !== 'Karangahape Rd') ||
        (inter.northSouthStreet === 'Broadway' && inter.eastWestStreet === 'Khyber Pass Rd') ||
        (isHamilton && inter.northSouthStreet === 'Grey St') ||
        (isTaupo && inter.northSouthStreet === 'Ruapehu St' && inter.eastWestStreet !== 'Lake Terrace') ||
        (isTauranga && inter.northSouthStreet === 'The Strand') ||
        isOffRamp;
      const skipW =
        (inter.northSouthStreet === 'Gillies Ave' && !isOffRamp) ||
        (isHamilton && inter.northSouthStreet === 'Tristram St' && inter.eastWestStreet !== 'Bridge St') ||
        (isTaupo && inter.northSouthStreet === 'Titiraupenga St' && inter.eastWestStreet !== 'Lake Terrace') ||
        (isTauranga && inter.northSouthStreet === 'Cameron Rd' && inter.eastWestStreet !== 'Wharf St');

      const stripeGeo = new THREE.PlaneGeometry(6, 20);
      stripeGeo.rotateX(-Math.PI / 2);

      const addZebraRow = (cx: number, cz: number, horizontalAxis: boolean, span: number) => {
        for (let offset = -span / 2 + 12; offset <= span / 2 - 12; offset += 14) {
          const st = new THREE.Mesh(stripeGeo, whiteMat);
          st.position.set(
            horizontalAxis ? cx + offset : cx,
            0.52,
            horizontalAxis ? cz : cz + offset
          );
          if (!horizontalAxis) st.rotation.y = Math.PI / 2;
          this.scene.add(st);
        }
      };

      if (!skipN) addZebraRow(inter.x, inter.y - ewHalf - 16, true, nsHalf * 2 - 16);
      if (!skipS) addZebraRow(inter.x, inter.y + ewHalf + 16, true, nsHalf * 2 - 16);
      if (!skipW) addZebraRow(inter.x - nsHalf - 16, inter.y, false, ewHalf * 2 - 16);
      if (!skipE) addZebraRow(inter.x + nsHalf + 16, inter.y, false, ewHalf * 2 - 16);
    }
  }

  private getIntersectionHalfSizes(inter: IntersectionSignal): { nsHalf: number; ewHalf: number } {
    let nsWidth = inter.northSouthStreet === 'Hobson St' ? 192 : MAP_CONFIG.roadWidth;
    let ewWidth = MAP_CONFIG.roadWidth;
    const hamNs = HAMILTON_NS_STREETS.find((s) => s.name === inter.northSouthStreet);
    if (hamNs) nsWidth = hamNs.width;
    const hamEw = HAMILTON_EW_STREETS.find((s) => s.name === inter.eastWestStreet);
    if (hamEw) ewWidth = hamEw.width;
    const trgNs = TAURANGA_NS_STREETS.find((s) => s.name === inter.northSouthStreet);
    if (trgNs) nsWidth = trgNs.width;
    const trgEw = TAURANGA_EW_STREETS.find((s) => s.name === inter.eastWestStreet);
    if (trgEw) ewWidth = trgEw.width;
    const tpNs = TAUPO_NS_STREETS.find((s) => s.name === inter.northSouthStreet);
    if (tpNs) nsWidth = tpNs.width;
    const tpEw = TAUPO_EW_STREETS.find((s) => s.name === inter.eastWestStreet);
    if (tpEw) ewWidth = tpEw.width;
    return { nsHalf: nsWidth / 2, ewHalf: ewWidth / 2 };
  }

  private buildExpresswayRamps() {
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc });

    for (const ramp of EXPRESSWAY_RAMPS) {
      const samples = this.rampSamples.get(ramp.id);
      if (!samples || samples.length < 2) continue;

      const halfW = ramp.width / 2;
      const numPts = samples.length;
      const asphaltVerts: number[] = [];
      const asphaltIndices: number[] = [];
      const deckVerts: number[] = [];
      const deckIndices: number[] = [];

      const getRampY = (t: number) => {
        if (
          ramp.id === 'kroad_exit' ||
          ramp.id === 'waikato_nm_exit' ||
          ramp.id === 'waikato_ham_wb_exit'
        ) {
          return this.kroadExitY(t);
        }
        if (ramp.id === 'newmarket_exit' || ramp.id === 'waikato_ham_exit') {
          return THREE.MathUtils.lerp(TRENCH_Y, 0, this.smoothstep(t));
        }
        return THREE.MathUtils.lerp(0, TRENCH_Y, this.smoothstep(t));
      };

      for (let i = 0; i < numPts; i++) {
        const s = samples[i];
        const y = getRampY(s.t);

        // Left & right normals in XZ
        const nx = -s.tz;
        const nz = s.tx;

        asphaltVerts.push(s.x + nx * halfW, y + 0.42, s.z + nz * halfW);
        asphaltVerts.push(s.x - nx * halfW, y + 0.42, s.z - nz * halfW);

        // Concrete structural deck slightly wider underneath
        const shHalf = halfW + 7;
        deckVerts.push(s.x + nx * shHalf, y - 0.1, s.z + nz * shHalf);
        deckVerts.push(s.x - nx * shHalf, y - 0.1, s.z - shHalf * nz);

        if (i < numPts - 1) {
          const a = i * 2;
          const b = i * 2 + 1;
          const c = (i + 1) * 2;
          const d = (i + 1) * 2 + 1;
          asphaltIndices.push(a, c, b, b, c, d);
          deckIndices.push(a, c, b, b, c, d);
        }

        // Support columns along elevated viaduct flyover sections (clear of EB/WB traffic lanes)
        const isElevatedZone =
          (ramp.id === 'kroad_exit' && s.x > 3040 && s.x < 3660) ||
          (ramp.id === 'waikato_nm_exit' && s.x > 5220 && s.x < 5700) ||
          (ramp.id === 'waikato_ham_wb_exit' &&
            s.x > 106950 &&
            s.x < 107260 &&
            (s.z < 2665 || Math.abs(s.z - EXPRESSWAY_Y) < 12));
        if (ramp.isOverpass && i % 10 === 0 && y > -40 && isElevatedZone) {
          const pierH = y - TRENCH_Y;
          if (pierH > 8) {
            const pier = new THREE.Mesh(new THREE.CylinderGeometry(5, 6, pierH, 10), deckMat);
            pier.position.set(s.x, TRENCH_Y + pierH / 2, s.z);
            this.scene.add(pier);
          }
        }
      }

      const asphaltGeo = new THREE.BufferGeometry();
      asphaltGeo.setAttribute('position', new THREE.Float32BufferAttribute(asphaltVerts, 3));
      asphaltGeo.setIndex(asphaltIndices);
      asphaltGeo.computeVertexNormals();
      const asphaltMesh = new THREE.Mesh(asphaltGeo, this.asphaltMat);
      asphaltMesh.receiveShadow = true;
      this.scene.add(asphaltMesh);

      const deckGeo = new THREE.BufferGeometry();
      deckGeo.setAttribute('position', new THREE.Float32BufferAttribute(deckVerts, 3));
      deckGeo.setIndex(deckIndices);
      deckGeo.computeVertexNormals();
      const deckMesh = new THREE.Mesh(deckGeo, deckMat);
      deckMesh.material.side = THREE.DoubleSide;
      this.scene.add(deckMesh);

      // Centerline / edge dash accents along ramp
      for (let i = 2; i < numPts - 2; i += 4) {
        const s = samples[i];
        const y = getRampY(s.t);
        const marker = new THREE.Mesh(new THREE.PlaneGeometry(14, 2.2), whiteMat);
        marker.rotation.x = -Math.PI / 2;
        marker.rotation.z = -Math.atan2(s.tz, s.tx);
        marker.position.set(s.x, y + 0.55, s.z);
        this.scene.add(marker);
      }
    }
  }

  private buildSkylineAndLandmarks() {
    // 1. CBD, Newmarket & Hamilton City Buildings (Hamilton kept in separate group so TOP-A never hides it)
    for (const b of AUCKLAND_CITY_BUILDINGS) {
      const h = Math.max(48, b.floors * 14);
      const group = new THREE.Group();
      group.position.set(b.x, 0, b.y);

      const body = new THREE.Mesh(
        new THREE.BoxGeometry(b.width, h, b.height),
        this.buildingGlassMat
      );
      body.position.y = h / 2;
      body.castShadow = !this.isSoftwareGl;
      body.receiveShadow = true;

      const capMat = new THREE.MeshStandardMaterial({
        color: b.roofColor,
        roughness: 0.6,
        metalness: 0.2,
      });
      const cap = new THREE.Mesh(new THREE.BoxGeometry(b.width + 4, 6, b.height + 4), capMat);
      cap.position.y = h + 3;

      group.add(body, cap);

      if (b.roofType === 'hvac') {
        const unit = new THREE.Mesh(new THREE.BoxGeometry(24, 12, 24), capMat);
        unit.position.set(0, h + 12, 0);
        group.add(unit);
      }
      if (b.district === 'hamilton') {
        this.hamiltonBuildingsGroup.add(group);
      } else {
        this.buildingsGroup.add(group);
      }
    }

    // 2. Iconic Landmarks
    for (const lm of AUCKLAND_LANDMARKS) {
      const inHamBounds =
        lm.x >= MAP_CONFIG.hamiltonStartX - 800 && lm.x <= MAP_CONFIG.hamiltonEndX + 400;
      const targetGrp = inHamBounds ? this.hamiltonBuildingsGroup : this.buildingsGroup;

      if (lm.iconType === 'tower') {
        const tower = new THREE.Group();
        tower.position.set(lm.x, 0, lm.y);

        const concreteMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.65 });
        const glassPodMat = new THREE.MeshPhysicalMaterial({
          color: 0x0284c7,
          roughness: 0.12,
          metalness: 0.6,
          clearcoat: 1,
        });
        const accentMat = new THREE.MeshStandardMaterial({
          color: 0x38bdf8,
          emissive: 0x0284c7,
          emissiveIntensity: 0.7,
        });

        const base = new THREE.Mesh(new THREE.BoxGeometry(84, 42, 84), concreteMat);
        base.position.y = 21;
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(16, 26, 460, 12), concreteMat);
        shaft.position.y = 270;
        const podLower = new THREE.Mesh(new THREE.CylinderGeometry(42, 24, 28, 18), glassPodMat);
        podLower.position.y = 485;
        const podUpper = new THREE.Mesh(new THREE.CylinderGeometry(36, 42, 24, 18), glassPodMat);
        podUpper.position.y = 511;
        const glowRing = new THREE.Mesh(new THREE.TorusGeometry(40, 2.8, 8, 24), accentMat);
        glowRing.rotation.x = Math.PI / 2;
        glowRing.position.y = 500;
        const spire = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 7, 190, 8), concreteMat);
        spire.position.y = 615;
        const beacon = new THREE.Mesh(
          new THREE.SphereGeometry(4, 10, 10),
          new THREE.MeshBasicMaterial({ color: 0xef4444 })
        );
        beacon.position.y = 712;

        tower.add(base, shaft, podLower, podUpper, glowRing, spire, beacon);
        targetGrp.add(tower);
      } else {
        const h = lm.iconType === 'mall' ? 115 : lm.iconType === 'harbour' ? 54 : 110;
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(lm.width, h, lm.height),
          new THREE.MeshStandardMaterial({
            color: lm.color,
            roughness: 0.35,
            metalness: 0.35,
          })
        );
        mesh.position.set(lm.x, h / 2, lm.y);
        mesh.castShadow = !this.isSoftwareGl;
        mesh.receiveShadow = true;
        targetGrp.add(mesh);

        if (lm.iconType === 'mall') {
          const isHam = lm.name.includes('Hamilton');
          const tex = this.createHighwaySignTexture(
            isHam ? 'CENTRE PLACE' : 'WESTFIELD',
            isHam ? 'HAMILTON CBD' : 'NEWMARKET'
          );
          const banner = new THREE.Mesh(
            new THREE.BoxGeometry(140, 26, 8),
            new THREE.MeshStandardMaterial({ map: tex })
          );
          banner.position.set(lm.x, h + 18, lm.y);
          targetGrp.add(banner);
        }
      }
    }
  }

  private buildRoundaboutAndTaupo3D() {
    const rx = MAP_CONFIG.roundaboutX;
    const rz = MAP_CONFIG.roundaboutY;
    const rInner = MAP_CONFIG.roundaboutInnerR;
    const rOuter = MAP_CONFIG.roundaboutOuterR;

    // 1. Curved Waikato Expy Approach Ribbon (108150,2800 -> 108850,2265)
    const connPts = WAIKATO_END_CONNECTOR_POINTS;
    const connVerts: number[] = [];
    const connIndices: number[] = [];
    const connHalfW = 58;
    for (let i = 0; i < connPts.length; i++) {
      const pPrev = connPts[Math.max(0, i - 1)];
      const pNext = connPts[Math.min(connPts.length - 1, i + 1)];
      let tx = pNext.x - pPrev.x;
      let tz = pNext.y - pPrev.y;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const nx = -tz;
      const nz = tx;
      connVerts.push(connPts[i].x + nx * connHalfW, 0.36, connPts[i].y + nz * connHalfW);
      connVerts.push(connPts[i].x - nx * connHalfW, 0.36, connPts[i].y - nz * connHalfW);
      if (i < connPts.length - 1) {
        const a = i * 2;
        const b = i * 2 + 1;
        const c = (i + 1) * 2;
        const d = (i + 1) * 2 + 1;
        connIndices.push(a, c, b, b, c, d);
      }
    }
    const connGeo = new THREE.BufferGeometry();
    connGeo.setAttribute('position', new THREE.Float32BufferAttribute(connVerts, 3));
    connGeo.setIndex(connIndices);
    connGeo.computeVertexNormals();
    const connMesh = new THREE.Mesh(connGeo, this.asphaltMat);
    connMesh.material.side = THREE.DoubleSide;
    connMesh.receiveShadow = true;
    this.scene.add(connMesh);

    // 2. Roundabout Carriageway Ring & Landscaped Central Island (#6B8C54)
    const outerShoulder = new THREE.Mesh(
      new THREE.RingGeometry(rOuter, rOuter + 14, 48),
      new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.9 })
    );
    outerShoulder.rotation.x = -Math.PI / 2;
    outerShoulder.position.set(rx, 0.32, rz);

    const ringRoad = new THREE.Mesh(new THREE.RingGeometry(rInner, rOuter, 48), this.asphaltMat);
    ringRoad.rotation.x = -Math.PI / 2;
    ringRoad.position.set(rx, 0.38, rz);
    ringRoad.receiveShadow = true;

    const ringLaneLine = new THREE.Mesh(
      new THREE.RingGeometry(MAP_CONFIG.roundaboutLaneR - 1.2, MAP_CONFIG.roundaboutLaneR + 1.2, 48),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    ringLaneLine.rotation.x = -Math.PI / 2;
    ringLaneLine.position.set(rx, 0.44, rz);

    const kerb = new THREE.Mesh(
      new THREE.CylinderGeometry(rInner + 3, rInner + 5, 3, 36),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.85 })
    );
    kerb.position.set(rx, 1.5, rz);

    const island = new THREE.Mesh(
      new THREE.CylinderGeometry(rInner, rInner, 3.4, 36),
      new THREE.MeshStandardMaterial({ color: 0x6b8c54, roughness: 0.9 })
    );
    island.position.set(rx, 1.6, rz);

    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 4.5, 28, 8),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 })
    );
    trunk.position.set(rx, 15, rz);
    const canopy = new THREE.Mesh(
      new THREE.SphereGeometry(22, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.82 })
    );
    canopy.position.set(rx, 35, rz);

    this.scene.add(outerShoulder, ringRoad, ringLaneLine, kerb, island, trunk, canopy);

    // 2b. Winding 3D SH1 Thermal Explorer Hwy Ribbon + White Edge Lines + Dashed Yellow Centerline
    const buildCurveRibbon = (
      offsetDist: number,
      halfW: number,
      yPos: number,
      mat: THREE.Material,
      uvLenScale = 0
    ) => {
      const pts = TAUPO_HIGHWAY_POINTS;
      const verts: number[] = [];
      const uvs: number[] = [];
      const indices: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i];
        const cx = p.x + offsetDist * p.ty;
        const cz = p.y - offsetDist * p.tx;
        const lx = cx + halfW * p.ty;
        const lz = cz - halfW * p.tx;
        const rx2 = cx - halfW * p.ty;
        const rz2 = cz + halfW * p.tx;
        verts.push(lx, yPos, lz, rx2, yPos, rz2);
        const u = uvLenScale > 0 ? p.s / uvLenScale : i / (pts.length - 1);
        uvs.push(u, 0, u, 1);
        if (i < pts.length - 1) {
          const a = i * 2;
          const b = i * 2 + 1;
          const c = (i + 1) * 2;
          const d = (i + 1) * 2 + 1;
          indices.push(a, c, b, b, c, d);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat);
      m.receiveShadow = true;
      this.scene.add(m);
    };

    const taupoShoulderMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      roughness: 0.9,
      side: THREE.DoubleSide,
    });
    const taupoRoadMat = this.asphaltMat.clone();
    taupoRoadMat.side = THREE.DoubleSide;
    const whiteEdgeMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide });
    const yTex = this.createDashedLineTexture();
    yTex.repeat.set(1, 1);
    const yDashMat = new THREE.MeshBasicMaterial({
      map: yTex,
      color: 0xeab308,
      transparent: true,
      side: THREE.DoubleSide,
    });

    buildCurveRibbon(0, 78, 0.05, taupoShoulderMat);
    buildCurveRibbon(0, 60, 0.36, taupoRoadMat);
    buildCurveRibbon(54, 1.35, 0.43, whiteEdgeMat);
    buildCurveRibbon(-54, 1.35, 0.43, whiteEdgeMat);
    buildCurveRibbon(0, 1.6, 0.45, yDashMat, 46);

    // 2c. High-visibility Yellow/Black Chevron Curve Warning Boards along sharp S-bends
    const chevronMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35 });
    const chevronStripeMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.4 });
    const chevronPostMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.35 });
    const chevronPts: { x: number; z: number; rotY: number }[] = [];
    for (let i = 10; i < TAUPO_HIGHWAY_POINTS.length - 10; i += 6) {
      const pPrev = TAUPO_HIGHWAY_POINTS[i - 4];
      const pCur = TAUPO_HIGHWAY_POINTS[i];
      const pNext = TAUPO_HIGHWAY_POINTS[i + 4];
      let dAng = pNext.angle - pPrev.angle;
      while (dAng > Math.PI) dAng -= Math.PI * 2;
      while (dAng < -Math.PI) dAng += Math.PI * 2;
      if (Math.abs(dAng) > 0.18) {
        const outSign = dAng > 0 ? -1 : 1;
        chevronPts.push({
          x: pCur.x + outSign * 76 * pCur.ty,
          z: pCur.y - outSign * 76 * pCur.tx,
          rotY: -pCur.angle - Math.PI / 2,
        });
      }
    }
    if (chevronPts.length > 0) {
      const postInst = new THREE.InstancedMesh(new THREE.CylinderGeometry(1.1, 1.3, 18, 6), chevronPostMat, chevronPts.length);
      const boardInst = new THREE.InstancedMesh(new THREE.BoxGeometry(16, 11, 1.6), chevronMat, chevronPts.length);
      const trimInst = new THREE.InstancedMesh(new THREE.BoxGeometry(6, 7.5, 2.0), chevronStripeMat, chevronPts.length);
      chevronPts.forEach((cp, idx) => {
        _dummy.position.set(cp.x, 9, cp.z);
        _dummy.rotation.set(0, cp.rotY, 0);
        _dummy.scale.set(1, 1, 1);
        _dummy.updateMatrix();
        postInst.setMatrixAt(idx, _dummy.matrix);

        _dummy.position.set(cp.x, 19.5, cp.z);
        _dummy.updateMatrix();
        boardInst.setMatrixAt(idx, _dummy.matrix);
        trimInst.setMatrixAt(idx, _dummy.matrix);
      });
      postInst.instanceMatrix.needsUpdate = true;
      boardInst.instanceMatrix.needsUpdate = true;
      trimInst.instanceMatrix.needsUpdate = true;
      postInst.computeBoundingSphere();
      boardInst.computeBoundingSphere();
      trimInst.computeBoundingSphere();
      this.scene.add(postInst, boardInst, trimInst);
    }

    // 3. Roundabout Directional Signs & Regional Highway Gantries
    const addSurfaceSign = (sx: number, sz: number, rotY: number, top: string, sub: string) => {
      const grp = new THREE.Group();
      grp.position.set(sx, 0, sz);
      grp.rotation.y = rotY;
      const postMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.35 });
      [-26, 26].forEach((lx) => {
        const p = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 2.1, 38, 8), postMat);
        p.position.set(lx, 19, 0);
        grp.add(p);
      });
      const board = new THREE.Mesh(
        new THREE.BoxGeometry(72, 18, 2.5),
        new THREE.MeshStandardMaterial({ map: this.createHighwaySignTexture(top, sub), roughness: 0.4 })
      );
      board.position.set(0, 34, 0);
      grp.add(board);
      this.scene.add(grp);
    };

    // Diagram Gantry facing Northbound drivers arriving at South side of Roundabout
    addSurfaceSign(rx + 60, rz + rOuter + 35, 0, '↑ TAUPŌ 45s @ 100', '→ TAURANGA 1m @ 100');
    // Arm directional signs around island
    addSurfaceSign(rx - 75, rz - rOuter - 20, Math.PI, 'TAUPŌ WATERFRONT ↑', '45s SUPER WINDING @ 100');
    addSurfaceSign(rx + rOuter + 55, rz - 72, Math.PI / 2, 'TAURANGA 3×3 CBD →', '1 MIN @ 100 km/h');

    const tpMid1 = TAUPO_HIGHWAY_POINTS[Math.floor(TAUPO_HIGHWAY_POINTS.length * 0.35)];
    const tpMid2 = TAUPO_HIGHWAY_POINTS[Math.floor(TAUPO_HIGHWAY_POINTS.length * 0.7)];
    addSurfaceSign(tpMid1.x - 85 * tpMid1.ty, tpMid1.y + 85 * tpMid1.tx, -tpMid1.angle - Math.PI / 2, 'SH1 SUPER WINDING', 'TAUPŌ 30s NORTH @ 100');
    addSurfaceSign(tpMid2.x - 85 * tpMid2.ty, tpMid2.y + 85 * tpMid2.tx, -tpMid2.angle - Math.PI / 2, 'LAKE TAUPŌ AHEAD', '14s NORTH @ 100 km/h');
    addSurfaceSign(rx, MAP_CONFIG.taupoTownY + 260, 0, 'DOWNTOWN TAUPŌ 3×3', 'LAKE & RESTAURANTS · 50');
    addSurfaceSign(109600, rz - 68, Math.PI / 2, 'SH29 TAURANGA HWY', '1 MIN @ 100 km/h');
    addSurfaceSign(113600, rz - 68, Math.PI / 2, 'TAURANGA 3×3 CBD', '30 SEC EAST @ 100');
    addSurfaceSign(117800, rz - 68, Math.PI / 2, 'DOWNTOWN TAURANGA', 'CAMERON · WILLOW · STRAND');

    // 4. 6 Taupo Lakeside Restaurants along Lake Terrace (hidden when TOP-A/B hides buildings)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.72 });
    const glowWinMat = new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.75,
      roughness: 0.2,
    });
    const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.7 });

    TAUPO_RESTAURANTS.forEach((rest) => {
      const grp = new THREE.Group();
      grp.position.set(rest.x, 0, rest.y);

      const h = 34;
      const body = new THREE.Mesh(new THREE.BoxGeometry(rest.width, h, rest.height), wallMat);
      body.position.y = h / 2;
      body.castShadow = !this.isSoftwareGl;
      body.receiveShadow = true;

      const roof = new THREE.Mesh(
        new THREE.BoxGeometry(rest.width + 6, 6, rest.height + 6),
        new THREE.MeshStandardMaterial({ color: rest.roofColor, roughness: 0.65 })
      );
      roof.position.y = h + 3;

      const awningMat = new THREE.MeshStandardMaterial({ color: rest.awningColor, roughness: 0.55 });
      const awning = new THREE.Mesh(
        new THREE.BoxGeometry(rest.width - 8, 2.5, 22),
        awningMat
      );
      awning.position.set(0, 17, -rest.height / 2 - 11);

      const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(rest.width - 18, 12, 1.5), glowWinMat);
      frontGlass.position.set(0, 8.5, -rest.height / 2 - 0.6);

      const signTex = this.createHighwaySignTexture(rest.name.toUpperCase(), rest.cuisine.toUpperCase());
      const signboard = new THREE.Mesh(
        new THREE.BoxGeometry(rest.width * 0.82, 12, 2.5),
        new THREE.MeshStandardMaterial({ map: signTex })
      );
      signboard.position.set(0, 27, -rest.height / 2 - 1.5);

      grp.add(body, roof, awning, frontGlass, signboard);

      // Outdoor dining umbrellas on North lakeside sidewalk terrace
      [-36, 0, 36].forEach((ox) => {
        const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.6, 12, 6), whiteMat);
        pole.position.set(ox, 6, -rest.height / 2 - 22);
        const umb = new THREE.Mesh(new THREE.ConeGeometry(8.5, 3.5, 8), awningMat);
        umb.position.set(ox, 12.2, -rest.height / 2 - 22);
        grp.add(pole, umb);
      });

      this.buildingsGroup.add(grp);
    });
  }

  private buildTopAParks3D() {
    const trunkGeo = new THREE.CylinderGeometry(2.6, 3.4, 24, 7);
    const canopyGeo = new THREE.SphereGeometry(15, 10, 8);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.82 });
    const pathMat = new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.9 });
    const pondMat = new THREE.MeshStandardMaterial({ color: 0x0ea5e9, roughness: 0.18, metalness: 0.3 });

    const blockXSpans: [number, number][] = [
      [100, 310],
      [590, 810], // keeps well west of Hobson St (x=1000)
      [1190, 1410], // keeps well east of Hobson St
      [1970, 2030],
      [2280, 2550],
      [4370, 4730], // Westfield Newmarket site converted to park
      [5010, 5240],
    ];
    const blockZSpans: [number, number][] = [
      [580, 960],
      [1240, 1610],
      [1890, 2260],
    ];

    const treePositions: { x: number; z: number; s: number }[] = [];

    blockXSpans.forEach(([x1, x2], xi) => {
      blockZSpans.forEach(([z1, z2], zi) => {
        if (x1 > 4000 && zi === 0) return; // keep above Newmarket grid tidy
        const cx = (x1 + x2) / 2;
        const cz = (z1 + z2) / 2;
        const w = x2 - x1;
        const d = z2 - z1;

        // Garden footpath & pond pad
        const plaza = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, d) * 0.15, 16), pathMat);
        plaza.rotation.x = -Math.PI / 2;
        plaza.position.set(cx, 0.08, cz);
        this.topAParksGroup.add(plaza);

        if ((xi + zi) % 3 === 0) {
          const pond = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, d) * 0.14, 16), pondMat);
          pond.rotation.x = -Math.PI / 2;
          pond.position.set(cx + w * 0.14, 0.1, cz + d * 0.12);
          this.topAParksGroup.add(pond);
        }

        const corners: [number, number][] = [
          [x1 + w * 0.25, z1 + d * 0.25],
          [x2 - w * 0.25, z1 + d * 0.25],
          [x1 + w * 0.25, z2 - d * 0.25],
          [x2 - w * 0.25, z2 - d * 0.25],
        ];
        corners.forEach(([tx, tz], k) => {
          if (tx >= 830 && tx <= 1170) return; // Keep Hobson St zero-trees rule
          treePositions.push({ x: tx, z: tz, s: 0.9 + ((xi + zi + k) % 3) * 0.14 });
        });
      });
    });

    const ltY = MAP_CONFIG.lakeTerraceY;
    const tuhY = MAP_CONFIG.taupoTownY - 460;
    const spaY = MAP_CONFIG.taupoTownY;
    const regionalParkBlocks: [number, number, number, number, boolean][] = [
      // Taupo 3x3 TOP-A Park Blocks
      [108450, 108730, ltY + 105, tuhY - 95, true],
      [108970, 109250, ltY + 105, tuhY - 95, false],
      [108450, 108730, tuhY + 95, spaY - 95, false],
      [108970, 109250, tuhY + 95, spaY - 95, true],
      // Tauranga 3x3 TOP-A Park Blocks
      [118290, 118570, 1730, 2010, true],
      [118790, 119070, 1730, 2010, false],
      [118290, 118570, 2190, 2470, false],
      [118790, 119070, 2190, 2470, true],
    ];
    regionalParkBlocks.forEach(([x1, x2, z1, z2, hasPond], idx) => {
      const cx = (x1 + x2) / 2;
      const cz = (z1 + z2) / 2;
      const w = x2 - x1;
      const d = z2 - z1;
      const plaza = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, d) * 0.15, 16), pathMat);
      plaza.rotation.x = -Math.PI / 2;
      plaza.position.set(cx, 0.08, cz);
      this.topAParksGroup.add(plaza);
      if (hasPond) {
        const pond = new THREE.Mesh(new THREE.CircleGeometry(Math.min(w, d) * 0.14, 16), pondMat);
        pond.rotation.x = -Math.PI / 2;
        pond.position.set(cx + w * 0.14, 0.1, cz + d * 0.12);
        this.topAParksGroup.add(pond);
      }
      const corners: [number, number][] = [
        [x1 + w * 0.25, z1 + d * 0.25],
        [x2 - w * 0.25, z1 + d * 0.25],
        [x1 + w * 0.25, z2 - d * 0.25],
        [x2 - w * 0.25, z2 - d * 0.25],
      ];
      corners.forEach(([tx, tz], k) => {
        treePositions.push({ x: tx, z: tz, s: 0.9 + ((idx + k) % 3) * 0.14 });
      });
    });

    if (treePositions.length > 0) {
      const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
      const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length);
      const tint = new THREE.Color();

      treePositions.forEach((tp, idx) => {
        _dummy.position.set(tp.x, 12 * tp.s, tp.z);
        _dummy.scale.set(tp.s, tp.s, tp.s);
        _dummy.rotation.set(0, 0, 0);
        _dummy.updateMatrix();
        trunks.setMatrixAt(idx, _dummy.matrix);

        _dummy.position.set(tp.x, 28 * tp.s, tp.z);
        _dummy.scale.set(tp.s * 1.15, tp.s, tp.s * 1.15);
        _dummy.updateMatrix();
        canopies.setMatrixAt(idx, _dummy.matrix);

        tint.setHSL(0.32 + ((idx % 4) - 1) * 0.015, 0.42, 0.34 + (idx % 3) * 0.04);
        canopies.setColorAt(idx, tint);
      });
      trunks.instanceMatrix.needsUpdate = true;
      canopies.instanceMatrix.needsUpdate = true;
      if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
      trunks.computeBoundingSphere();
      canopies.computeBoundingSphere();
      this.topAParksGroup.add(trunks, canopies);
    }
  }

  private buildTrafficSignals() {
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.65, roughness: 0.35 });
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.5 });

    const makeHead = (x: number, z: number, rotY: number) => {
      const grp = new THREE.Group();
      grp.position.set(x, 0, z);
      grp.rotation.y = rotY;

      const pole = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 2.0, 42, 8), poleMat);
      pole.position.y = 21;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(22, 1.8, 1.8), poleMat);
      arm.position.set(-10, 41, 0);
      const box = new THREE.Mesh(new THREE.BoxGeometry(5, 14, 5), housingMat);
      box.position.set(-18, 38, 0);
      grp.add(pole, arm, box);

      const red = new THREE.MeshStandardMaterial({ color: 0xef4444, emissive: 0xef4444, emissiveIntensity: 0 });
      const amber = new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0xf59e0b, emissiveIntensity: 0 });
      const green = new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x22c55e, emissiveIntensity: 0 });

      const bulbGeo = new THREE.SphereGeometry(1.7, 8, 8);
      [
        [red, 41.8],
        [amber, 38.0],
        [green, 34.2],
      ].forEach(([mat, ly]) => {
        const b1 = new THREE.Mesh(bulbGeo, mat as THREE.Material);
        b1.position.set(-18, ly as number, 2.5);
        const b2 = new THREE.Mesh(bulbGeo, mat as THREE.Material);
        b2.position.set(-18, ly as number, -2.5);
        grp.add(b1, b2);
      });

      this.scene.add(grp);
      return { red, amber, green };
    };

    for (const inter of this.intersections) {
      const { nsHalf: rawNsHalf, ewHalf: rawEwHalf } = this.getIntersectionHalfSizes(inter);
      const nsHalf = rawNsHalf + 12;
      const ewHalf = rawEwHalf + 12;
      // 2 diagonally opposite mast-arm poles covering both axes cleanly
      const ns1 = makeHead(inter.x - nsHalf, inter.y - ewHalf, 0);
      const ew1 = makeHead(inter.x + nsHalf, inter.y + ewHalf, Math.PI / 2);
      this.signalRigs.push({
        interId: inter.id,
        nsLights: [ns1],
        ewLights: [ew1],
      });
    }
  }

  private syncTrafficSignals(intersections: IntersectionSignal[], player: Vehicle) {
    const byId = new Map<string, IntersectionSignal>();
    for (let i = 0; i < intersections.length; i++) {
      byId.set(intersections[i].id, intersections[i]);
    }
    for (let i = 0; i < this.signalRigs.length; i++) {
      const rig = this.signalRigs[i];
      const inter = byId.get(rig.interId);
      if (!inter) continue;
      if ((inter.x - player.x) ** 2 + (inter.y - player.y) ** 2 > 1800 * 1800) continue;

      rig.nsLights.forEach((l) => {
        l.red.emissiveIntensity = inter.nsLight === 'red' ? 2.4 : 0.08;
        l.amber.emissiveIntensity = inter.nsLight === 'amber' ? 2.4 : 0.08;
        l.green.emissiveIntensity = inter.nsLight === 'green' ? 2.4 : 0.08;
      });
      rig.ewLights.forEach((l) => {
        l.red.emissiveIntensity = inter.ewLight === 'red' ? 2.4 : 0.08;
        l.amber.emissiveIntensity = inter.ewLight === 'amber' ? 2.4 : 0.08;
        l.green.emissiveIntensity = inter.ewLight === 'green' ? 2.4 : 0.08;
      });
    }
  }

  /**
   * Composite 8-12 Part Procedural 3D Vehicle Model oriented along +X (front) and -X (rear)
   */
  private createVehicleRig(v: Vehicle): VehicleRig {
    const group = new THREE.Group();
    const isBus = v.type === 'bus';
    const isHatch = v.type === 'hatchback';
    const isSuv = v.type === 'suv';

    const bodyLen = v.length;
    const bodyW = v.width;
    const lowerH = isBus ? 14 : isSuv ? 9.5 : 8.0;
    const cabinH = isBus ? 14 : isSuv ? 7.5 : 6.2;

    const bodyMat = new THREE.MeshPhysicalMaterial({
      color: v.color,
      metalness: 0.45,
      roughness: 0.28,
      clearcoat: 0.9,
      clearcoatRoughness: 0.12,
    });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.65, metalness: 0.1 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f172a,
      roughness: 0.08,
      metalness: 0.3,
      clearcoat: 1.0,
    });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.9 });
    const alloyMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.85, roughness: 0.25 });

    // Contact grounding shadow at Y = 0.08
    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(bodyLen * 1.08, bodyW * 1.15),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = 0.08;
    group.add(shadowPlane);

    // 1. Lower sculpted chassis + rear bumper apron
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(bodyLen, lowerH, bodyW), bodyMat);
    chassis.position.y = 3.5 + lowerH / 2;
    chassis.castShadow = !this.isSoftwareGl;
    chassis.receiveShadow = true;
    group.add(chassis);

    const diffuser = new THREE.Mesh(new THREE.BoxGeometry(2.5, 3.2, bodyW * 0.92), trimMat);
    diffuser.position.set(-bodyLen / 2 - 0.5, 4.2, 0);
    group.add(diffuser);

    // Twin chrome exhaust tips on rear bumper
    if (v.type !== 'hatchback') {
      [-bodyW * 0.28, bodyW * 0.28].forEach((tz) => {
        const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.2, 8), alloyMat);
        pipe.rotation.z = Math.PI / 2;
        pipe.position.set(-bodyLen / 2 - 1.2, 3.5, tz);
        group.add(pipe);
      });
    }

    // 2. Cabin / Greenhouse (Bus is full-length double deck-like cabin; Sedan/Hatch tapers back)
    const cabLen = isBus ? bodyLen * 0.94 : isHatch ? bodyLen * 0.62 : bodyLen * 0.54;
    const cabOffsetX = isBus ? 0 : isHatch ? -bodyLen * 0.08 : -bodyLen * 0.04;
    const cabin = new THREE.Mesh(new THREE.BoxGeometry(cabLen, cabinH, bodyW * 0.88), glassMat);
    cabin.position.set(cabOffsetX, 3.5 + lowerH + cabinH / 2 - 0.5, 0);
    group.add(cabin);

    // Roof cap over cabin (colored roof or gloss black spoiler accent)
    const roof = new THREE.Mesh(
      new THREE.BoxGeometry(cabLen * 0.96, 1.4, bodyW * 0.86),
      isHatch ? trimMat : bodyMat
    );
    roof.position.set(cabOffsetX, 3.5 + lowerH + cabinH, 0);
    group.add(roof);

    // Sport rear roof spoiler (gives unmistakable rear BOTC silhouette like reference image!)
    if (!isBus) {
      const spoiler = new THREE.Mesh(new THREE.BoxGeometry(3.2, 1.2, bodyW * 0.82), trimMat);
      spoiler.position.set(cabOffsetX - cabLen / 2 - 0.8, 3.5 + lowerH + cabinH + 0.5, 0);
      group.add(spoiler);
    }

    // Taxi roof sign
    if (v.type === 'taxi') {
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(4, 2.4, 9),
        new THREE.MeshStandardMaterial({ color: 0xfef08a, emissive: 0xfacc15, emissiveIntensity: 0.9 })
      );
      sign.position.set(cabOffsetX + 2, 3.5 + lowerH + cabinH + 1.8, 0);
      group.add(sign);
    }

    // 3. Rear License Plate + Taillights / Brake Lights + Indicators (CRITICAL for BOTC!)
    const plate = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 2.2),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc })
    );
    plate.rotation.y = -Math.PI / 2;
    plate.position.set(-bodyLen / 2 - 0.18, 6.2, 0);
    group.add(plate);

    const leftBrakeMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xef4444, emissiveIntensity: 0.4 });
    const rightBrakeMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xef4444, emissiveIntensity: 0.4 });
    const centerBrakeMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xef4444, emissiveIntensity: 0.1 });
    const leftTurnMat = new THREE.MeshStandardMaterial({ color: 0x78350f, emissive: 0xf59e0b, emissiveIntensity: 0 });
    const rightTurnMat = new THREE.MeshStandardMaterial({ color: 0x78350f, emissive: 0xf59e0b, emissiveIntensity: 0 });
    const headlightMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfef08a, emissiveIntensity: 0.6 });

    const tailY = isBus ? 9.5 : 3.5 + lowerH - 1.4;
    const leftZ = -bodyW * 0.34;
    const rightZ = bodyW * 0.34;

    const lb = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.2, 4.4), leftBrakeMat);
    lb.position.set(-bodyLen / 2 - 0.15, tailY, leftZ);
    const rb = new THREE.Mesh(new THREE.BoxGeometry(0.8, 2.2, 4.4), rightBrakeMat);
    rb.position.set(-bodyLen / 2 - 0.15, tailY, rightZ);
    const chmsl = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.9, 6.8), centerBrakeMat);
    chmsl.position.set(cabOffsetX - cabLen / 2 - 0.2, 3.5 + lowerH + cabinH - 0.6, 0);

    const lt = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.8, 2.6), leftTurnMat);
    lt.position.set(-bodyLen / 2 - 0.2, tailY - 0.2, -bodyW * 0.44);
    const rt = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.8, 2.6), rightTurnMat);
    rt.position.set(-bodyLen / 2 - 0.2, tailY - 0.2, bodyW * 0.44);

    // Front headlights
    const lhl = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.0, 4.0), headlightMat);
    lhl.position.set(bodyLen / 2 + 0.15, tailY - 0.6, leftZ);
    const rhl = new THREE.Mesh(new THREE.BoxGeometry(0.7, 2.0, 4.0), headlightMat);
    rhl.position.set(bodyLen / 2 + 0.15, tailY - 0.6, rightZ);

    group.add(lb, rb, chmsl, lt, rt, lhl, rhl);

    // 4. Four Wheels seated flush at Y = 0
    const wheelR = isBus ? 4.4 : 3.6;
    const tireGeo = new THREE.CylinderGeometry(wheelR, wheelR, 2.4, 14);
    tireGeo.rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(wheelR * 0.58, wheelR * 0.58, 2.55, 10);
    hubGeo.rotateX(Math.PI / 2);

    const frontWheels: THREE.Group[] = [];
    const wx = bodyLen * 0.31;
    const wz = bodyW * 0.48;
    [
      [wx, -wz, true],
      [wx, wz, true],
      [-wx, -wz, false],
      [-wx, wz, false],
    ].forEach(([x, z, isFront]) => {
      const wg = new THREE.Group();
      wg.position.set(x as number, wheelR, z as number);
      wg.add(new THREE.Mesh(tireGeo, tireMat), new THREE.Mesh(hubGeo, alloyMat));
      group.add(wg);
      if (isFront) frontWheels.push(wg);
    });

    this.scene.add(group);
    return {
      group,
      type: v.type,
      color: v.color,
      bodyMat,
      leftBrakeMat,
      rightBrakeMat,
      centerBrakeMat,
      leftTurnMat,
      rightTurnMat,
      headlightMat,
      frontWheels,
    };
  }

  private syncVehicle(
    v: Vehicle,
    indicatorBlinkOn: boolean,
    weather: WeatherType,
    isPlayer: boolean
  ) {
    let rig = this.vehicleRigs.get(v.id);
    if (!rig || rig.type !== v.type) {
      if (rig) this.scene.remove(rig.group);
      rig = this.createVehicleRig(v);
      this.vehicleRigs.set(v.id, rig);
    } else if (rig.color !== v.color) {
      rig.color = v.color;
      rig.bodyMat.color.set(v.color);
    }

    const elevY = this.getSurfaceY(v.x, v.y, v.elevation ?? 'upper');
    const roadSkinOffset = Math.abs(elevY) < 1 ? 0.45 : Math.abs(elevY - TRENCH_Y) < 1 ? 0.15 : 0.42;
    rig.group.position.set(v.x, elevY + roadSkinOffset, v.y);
    rig.group.rotation.y = -v.angle;

    // Brake & Taillights
    const brakeIntensity = v.isBraking ? 3.2 : weather === 'night' ? 0.9 : 0.25;
    rig.leftBrakeMat.emissiveIntensity = brakeIntensity;
    rig.rightBrakeMat.emissiveIntensity = brakeIntensity;
    rig.centerBrakeMat.emissiveIntensity = v.isBraking ? 3.0 : 0.05;

    // Indicators (Left / Right / Hazard)
    const leftOn = indicatorBlinkOn && (v.indicators === 'left' || v.indicators === 'hazard');
    const rightOn = indicatorBlinkOn && (v.indicators === 'right' || v.indicators === 'hazard');
    rig.leftTurnMat.emissiveIntensity = leftOn ? 3.2 : 0;
    rig.rightTurnMat.emissiveIntensity = rightOn ? 3.2 : 0;

    rig.headlightMat.emissiveIntensity = weather === 'night' ? 2.4 : isPlayer ? 0.7 : 0.35;
  }

  private syncPedestrians(pedestrians: Pedestrian[], player: Vehicle) {
    const visible: Pedestrian[] = [];
    for (let i = 0; i < pedestrians.length; i++) {
      const p = pedestrians[i];
      if ((p.x - player.x) ** 2 + (p.y - player.y) ** 2 < 900 * 900) {
        visible.push(p);
        if (visible.length >= 60) break;
      }
    }

    while (this.pedestrianMeshes.length < visible.length) {
      const grp = new THREE.Group();
      const torso = new THREE.Mesh(
        new THREE.CapsuleGeometry(2.2, 6, 4, 6),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.8 })
      );
      torso.position.y = 6.5;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(2.0, 8, 8),
        new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.7 })
      );
      head.position.y = 13.5;
      grp.add(torso, head);
      this.scene.add(grp);
      this.pedestrianMeshes.push(grp);
    }

    for (let i = 0; i < this.pedestrianMeshes.length; i++) {
      const m = this.pedestrianMeshes[i];
      if (i < visible.length) {
        const p = visible[i];
        m.visible = true;
        m.position.set(p.x, 0.3, p.y);
        m.rotation.y = -p.angle;
        const torso = m.children[0] as THREE.Mesh;
        (torso.material as THREE.MeshStandardMaterial).color.set(p.clothesColor);
      } else {
        m.visible = false;
      }
    }
  }

  private buildBusStops3D() {
    const initialStops = createInitialBusStops();
    const steelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, metalness: 0.7, roughness: 0.35 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x0ea5e9,
      transparent: true,
      opacity: 0.36,
      roughness: 0.1,
      metalness: 0.2,
    });
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.35, metalness: 0.3 });
    const bayMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.5 });
    const poleSignMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.25,
    });
    const jacketHexes = [0x38bdf8, 0xf59e0b, 0xfb7185, 0x34d399, 0xa78bfa];
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.7 });
    const torsoGeo = new THREE.CapsuleGeometry(2.1, 6.2, 4, 6);
    const headGeo = new THREE.SphereGeometry(1.95, 8, 8);

    for (const stop of initialStops) {
      // 1. Yellow Bus Bay Markings & Active Target Ring on Road
      const bayGroup = new THREE.Group();
      bayGroup.position.set(stop.x, 0.5, stop.y);
      bayGroup.rotation.y = -stop.angle;

      const stripFront = new THREE.Mesh(new THREE.PlaneGeometry(76, 2.6), bayMat);
      stripFront.rotation.x = -Math.PI / 2;
      stripFront.position.set(0, 0, -13);
      const stripBack = new THREE.Mesh(new THREE.PlaneGeometry(76, 2.6), bayMat);
      stripBack.rotation.x = -Math.PI / 2;
      stripBack.position.set(0, 0, 13);
      bayGroup.add(stripFront, stripBack);

      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
      });
      const ringMesh = new THREE.Mesh(new THREE.RingGeometry(18, 22, 24), ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.12;
      ringMesh.visible = false;
      bayGroup.add(ringMesh);
      this.scene.add(bayGroup);

      // 2. Sidewalk Shelter Canopy & AT Bus Stop Sign Pole (NO bench so Hobson St stays strictly bench-free)
      const shelter = new THREE.Group();
      shelter.position.set(stop.shelterX, 0.3, stop.shelterY);
      const faceYaw = Math.atan2(stop.x - stop.shelterX, stop.y - stop.shelterY);
      shelter.rotation.y = faceYaw;

      // Support posts & glass windbreak facing sidewalk side (-Z in local coords so open side +Z faces road)
      [-16, 16].forEach((lx) => {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 20, 8), steelMat);
        post.position.set(lx, 10, -5);
        shelter.add(post);
      });
      const backGlass = new THREE.Mesh(new THREE.BoxGeometry(32, 16, 1.0), glassMat);
      backGlass.position.set(0, 9.5, -5);
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(38, 1.6, 14), roofMat);
      canopy.position.set(0, 20.5, 0);

      // Totem Bus Sign Pole next to shelter
      const signPole = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.0, 26, 8), steelMat);
      signPole.position.set(22, 13, 3);
      const signBoard = new THREE.Mesh(new THREE.BoxGeometry(6, 7.5, 1.4), poleSignMat);
      signBoard.position.set(22, 24, 3);

      shelter.add(backGlass, canopy, signPole, signBoard);
      this.scene.add(shelter);

      // 3. Up to 5 Pooled Waiting Passengers standing near shelter
      const dx = stop.x - stop.shelterX;
      const dz = stop.y - stop.shelterY;
      const len = Math.hypot(dx, dz) || 1;
      const ux = dx / len;
      const uz = dz / len;
      const px = -uz;
      const pz = ux;

      const passengers: THREE.Group[] = [];
      for (let p = 0; p < 5; p++) {
        const lateral = (p - 2) * 8.5;
        const pGrp = new THREE.Group();
        pGrp.position.set(stop.shelterX + ux * 15 + px * lateral, 0.3, stop.shelterY + uz * 15 + pz * lateral);

        const torsoMat = new THREE.MeshStandardMaterial({
          color: jacketHexes[(stop.stopNumber + p) % jacketHexes.length],
          roughness: 0.78,
        });
        const torso = new THREE.Mesh(torsoGeo, torsoMat);
        torso.position.y = 6.5;
        const head = new THREE.Mesh(headGeo, headMat);
        head.position.y = 13.5;
        pGrp.add(torso, head);
        pGrp.visible = p < stop.waitingPassengers;
        this.scene.add(pGrp);
        passengers.push(pGrp);
      }

      this.busStopRigs.set(stop.id, { passengers, ringMesh, ringMat });
    }
  }

  private syncBusStops(busStops: BusStop[], busModeEnabled: boolean) {
    for (let i = 0; i < busStops.length; i++) {
      const stop = busStops[i];
      const rig = this.busStopRigs.get(stop.id);
      if (!rig) continue;

      rig.ringMesh.visible = busModeEnabled && stop.waitingPassengers > 0;
      for (let p = 0; p < rig.passengers.length; p++) {
        rig.passengers[p].visible = p < stop.waitingPassengers;
      }
    }
  }

  private buildGPSBeacon() {
    this.gpsBeacon = new THREE.Group();
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(4, 16, 480, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beam.position.y = 240;

    this.gpsRing = new THREE.Mesh(
      new THREE.TorusGeometry(28, 3, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee })
    );
    this.gpsRing.rotation.x = Math.PI / 2;
    this.gpsRing.position.y = 18;

    this.gpsBeacon.add(beam, this.gpsRing);
    this.gpsBeacon.visible = false;
    this.scene.add(this.gpsBeacon);
  }

  private buildRainSystem() {
    const count = 700;
    const positions = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
      const rx = (Math.random() - 0.5) * 420;
      const ry = Math.random() * 180;
      const rz = (Math.random() - 0.5) * 420;
      positions[i * 6] = rx;
      positions[i * 6 + 1] = ry;
      positions[i * 6 + 2] = rz;
      positions[i * 6 + 3] = rx - 1.5;
      positions[i * 6 + 4] = ry - 11;
      positions[i * 6 + 5] = rz;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0xcbd5e1,
      transparent: true,
      opacity: 0.45,
    });
    this.rainPositions = positions;
    this.rainPoints = new THREE.LineSegments(geo, mat);
    this.rainPoints.frustumCulled = false;
    this.rainPoints.visible = false;
    this.scene.add(this.rainPoints);
  }

  private updateRain(dt: number) {
    if (!this.rainPoints || !this.rainPositions) return;
    const cx = this.camera.position.x;
    const cy = this.camera.position.y;
    const cz = this.camera.position.z;
    const pos = this.rainPositions;
    const fall = 260 * dt;

    this.rainPoints.position.set(cx, 0, cz);
    for (let i = 0; i < pos.length; i += 6) {
      pos[i + 1] -= fall;
      pos[i + 4] -= fall;
      if (pos[i + 1] < cy - 55) {
        const ny = cy + 90 + Math.random() * 60;
        pos[i + 1] = ny;
        pos[i + 4] = ny - 11;
      }
    }
    (this.rainPoints.geometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
  }

  private createWindowFacadeTexture(night: boolean): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = night ? '#0b1120' : '#1e293b';
    ctx.fillRect(0, 0, 128, 128);

    for (let y = 6; y < 124; y += 16) {
      for (let x = 6; x < 124; x += 16) {
        if (night) {
          const lit = ((x * 19 + y * 31) % 7) > 2;
          ctx.fillStyle = lit ? '#fde68a' : '#172554';
        } else {
          ctx.fillStyle = ((x + y) % 32 === 0) ? '#38bdf8' : '#0ea5e9';
          ctx.globalAlpha = 0.55;
        }
        ctx.fillRect(x, y, 10, 11);
        ctx.globalAlpha = 1;
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 6);
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  private createHighwaySignTexture(topText: string, subText: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 160;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#065f46';
    ctx.fillRect(0, 0, 512, 160);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 8;
    ctx.strokeRect(8, 8, 496, 144);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(topText, 256, 56);

    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 30px monospace';
    ctx.fillText(subText, 256, 112);

    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    return tex;
  }

  public dispose() {
    this.windowDayTex.dispose();
    this.windowNightTex.dispose();
    this.pmremEnvTex.dispose();
    this.renderer.dispose();
  }
}
