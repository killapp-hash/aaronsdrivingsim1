/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { buildIntersections, buildRoadSegments, EXPRESSWAY_RAMPS, MAP_CONFIG } from './sim/cityMap';
import { TrafficLightController } from './sim/trafficLights';
import { PedestrianManager } from './sim/pedestrianManager';
import { TrafficManager } from './sim/trafficManager';
import { DrivingEngine } from './sim/drivingEngine';
import { CanvasRenderer } from './sim/canvasRenderer';
import { ThreeBotcRenderer } from './sim/threeBotcRenderer';
import {
  ApproachingSignalInfo,
  BusModeStats,
  BusStop,
  CameraMode,
  ComplianceLog,
  GearMode,
  GPSDestination,
  IndicatorState,
  IntersectionSignal,
  PlayerModelType,
  RoadSegment,
  SpawnLocationId,
  TopMode,
  TrafficDensity,
  Vehicle,
  WeatherType,
} from './types/sim';
import { SettingsBar } from './components/SettingsBar';
import { Dashboard } from './components/Dashboard';
import { MiniMap } from './components/MiniMap';
import { ControlsHelpModal } from './components/ControlsHelpModal';
import { HomeScreen } from './components/HomeScreen';
import { BusHud } from './components/BusHud';
import { carAudio } from './utils/audio';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const botcMountRef = useRef<HTMLDivElement | null>(null);

  // Simulation instances
  const rendererRef = useRef<CanvasRenderer | null>(null);
  const botcRendererRef = useRef<ThreeBotcRenderer | null>(null);
  const drivingEngineRef = useRef<DrivingEngine | null>(null);
  const lightControllerRef = useRef<TrafficLightController | null>(null);
  const pedManagerRef = useRef<PedestrianManager | null>(null);
  const trafficManagerRef = useRef<TrafficManager | null>(null);
  const roadsRef = useRef<RoadSegment[]>([]);
  const intersectionsRef = useRef<IntersectionSignal[]>([]);

  // React State for HUD & UI
  const [hasStarted, setHasStarted] = useState<boolean>(false);
  const [activeSpawn, setActiveSpawn] = useState<SpawnLocationId>('city');
  const [traffic, setTraffic] = useState<TrafficDensity>('light');
  const [weather, setWeather] = useState<WeatherType>('sunny');
  const [wipersActive, setWipersActive] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showHelp, setShowHelp] = useState<boolean>(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>('chase_cam');
  const [vehicleModel, setVehicleModel] = useState<PlayerModelType>('sedan');
  const [activeDestination, setActiveDestination] = useState<GPSDestination | null>(null);
  const [distanceToDest, setDistanceToDest] = useState<number | null>(null);
  const [cruiseControl, setCruiseControl] = useState<boolean>(false);
  const [topMode, setTopMode] = useState<TopMode>('normal');

  // Dynamic telemetry states
  const [playerCar, setPlayerCar] = useState<Vehicle | null>(null);
  const [gear, setGear] = useState<GearMode>('D');
  const [speedKmH, setSpeedKmH] = useState<number>(0);
  const [isBraking, setIsBraking] = useState<boolean>(false);
  const [indicators, setIndicators] = useState<IndicatorState>('off');
  const [indicatorBlinkOn, setIndicatorBlinkOn] = useState<boolean>(false);
  const [currentStreet, setCurrentStreet] = useState<string>('Queen St');
  const [speedLimit, setSpeedLimit] = useState<number>(30);
  const [distanceMetres, setDistanceMetres] = useState<number>(0);
  const [complianceRating, setComplianceRating] = useState<number>(100);
  const [recentLogs, setRecentLogs] = useState<ComplianceLog[]>([]);
  const [approachingSignal, setApproachingSignal] = useState<ApproachingSignalInfo | null>(null);
  const [busStops, setBusStops] = useState<BusStop[]>([]);
  const [busMode, setBusMode] = useState<BusModeStats>({
    enabled: false,
    money: 0,
    passengersOnBoard: 0,
    maxCapacity: 36,
    totalServed: 0,
    stopsCompleted: 0,
    activeStopId: null,
    activeStopName: null,
    activeStopAction: 'none',
    lastFareEarned: 0,
    nearestStop: null,
  });

  // Refs to track modes inside animation loop & key listeners without stale closure
  const cameraModeRef = useRef<CameraMode>('chase_cam');
  cameraModeRef.current = cameraMode;
  const hasStartedRef = useRef<boolean>(false);
  hasStartedRef.current = hasStarted;
  const topModeRef = useRef<TopMode>('normal');
  topModeRef.current = topMode;

  useEffect(() => {
    if (!canvasRef.current) return;

    // 1. Build Map & Intersections
    const roads = buildRoadSegments();
    const intersections = buildIntersections();
    roadsRef.current = roads;
    intersectionsRef.current = intersections;

    // 2. Initialize Controllers
    const renderer = new CanvasRenderer(canvasRef.current);
    rendererRef.current = renderer;

    const lightController = new TrafficLightController(intersections);
    lightControllerRef.current = lightController;

    const pedManager = new PedestrianManager(intersections);
    pedManagerRef.current = pedManager;

    const trafficManager = new TrafficManager(roads, lightController, pedManager);
    trafficManagerRef.current = trafficManager;

    const drivingEngine = new DrivingEngine(
      roads,
      intersections,
      lightController,
      pedManager,
      trafficManager
    );
    drivingEngineRef.current = drivingEngine;

    // Handle Resize
    const handleResize = () => {
      if (rendererRef.current) {
        rendererRef.current.resize(window.innerWidth, window.innerHeight);
      }
      if (botcRendererRef.current) {
        botcRendererRef.current.resize(window.innerWidth, window.innerHeight);
      }
    };
    handleResize();
    window.addEventListener('resize', handleResize);

    // 3. Setup Keyboard Listeners
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!hasStartedRef.current) return;
      const key = e.key.toLowerCase();

      if (
        key === 'arrowup' ||
        key === 'arrowdown' ||
        key === 'arrowleft' ||
        key === 'arrowright' ||
        key === 'w' ||
        key === 's' ||
        key === 'a' ||
        key === 'd'
      ) {
        drivingEngine.keys[key] = true;
      }

      // Discrete toggle controls (ignore held-key auto-repeat)
      if (!e.repeat) {
        // Indicators (Turn Signals)
        if (key === 'q' || key === '[') {
          drivingEngine.setIndicator('left');
        } else if (key === 'e' || key === ']') {
          drivingEngine.setIndicator('right');
        } else if (key === 'h') {
          drivingEngine.setIndicator('hazard');
        }

        // Horn
        if (e.key === ' ' || e.code === 'Space') {
          e.preventDefault();
          drivingEngine.honk();
        }

        // Camera toggle: C (cycles Top Chase -> BOTC 3D -> North-Up Map)
        if (key === 'c') {
          setCameraMode((prev) => {
            const next: CameraMode =
              prev === 'chase_cam' ? 'botc' : prev === 'botc' ? 'north_up' : 'chase_cam';
            if (next === 'botc') {
              botcRendererRef.current?.resetCameraSnap();
            }
            return next;
          });
        }

        // Gears: 1 = P, 2 = R, 3 = D
        if (key === '1') drivingEngine.setGear('P');
        if (key === '2') drivingEngine.setGear('R');
        if (key === '3') drivingEngine.setGear('D');
      } else if (e.key === ' ' || e.code === 'Space') {
        e.preventDefault();
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      if (drivingEngine.keys[key]) {
        drivingEngine.keys[key] = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);

    // 4. Main Simulation Loop
    let lastTime = performance.now();
    let animId: number;
    let botcSoftwareBusy = false;
    let botcFenceTimeout = 0;

    const ensureBotcRenderer = () => {
      if (botcRendererRef.current || !botcMountRef.current) return botcRendererRef.current;
      const botc = new ThreeBotcRenderer(roads, intersections);
      botc.resize(window.innerWidth, window.innerHeight);
      botcMountRef.current.innerHTML = '';
      botcMountRef.current.appendChild(botc.domElement);
      botcRendererRef.current = botc;
      return botc;
    };

    const waitSoftwareGlDraw = (canvasEl: HTMLCanvasElement, done: () => void) => {
      const gl = canvasEl.getContext('webgl2') as WebGL2RenderingContext | null;
      if (!gl || !gl.fenceSync) {
        botcFenceTimeout = window.setTimeout(done, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          botcFenceTimeout = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          botcFenceTimeout = window.setTimeout(done, 80);
        }
      };
      botcFenceTimeout = window.setTimeout(poll, 5);
    };

    const loop = (currentTime: number) => {
      const dt = Math.min((currentTime - lastTime) / 1000, 0.08);
      lastTime = currentTime;

      // Update simulation logic
      lightController.update(dt, drivingEngine.player.x, drivingEngine.player.y);
      pedManager.update(dt, drivingEngine.weather);
      trafficManager.update(dt, drivingEngine.player);
      drivingEngine.update(dt);

      // Render active perspective (2D Top-Down / North-Up OR 3D Back-of-the-Car)
      if (cameraModeRef.current === 'botc') {
        const botc = ensureBotcRenderer();
        if (botc && !botcSoftwareBusy) {
          if (botc.isSoftwareGl) botcSoftwareBusy = true;
          botc.render(
            drivingEngine.player,
            trafficManager.vehicles,
            pedManager.pedestrians,
            intersections,
            drivingEngine.weather,
            drivingEngine.indicatorBlinkOn,
            drivingEngine.activeDestination,
            dt,
            drivingEngine.busStops,
            drivingEngine.busMode.enabled,
            topModeRef.current
          );
          if (botc.isSoftwareGl) {
            waitSoftwareGlDraw(botc.domElement, () => {
              botcSoftwareBusy = false;
            });
          }
        }
      } else {
        renderer.render(
          drivingEngine.player,
          trafficManager.vehicles,
          pedManager.pedestrians,
          intersections,
          roads,
          drivingEngine.weather,
          drivingEngine.wipersActive,
          drivingEngine.indicatorBlinkOn,
          cameraModeRef.current,
          drivingEngine.activeDestination,
          drivingEngine.busStops,
          drivingEngine.busMode.enabled,
          topModeRef.current
        );
      }

      animId = requestAnimationFrame(loop);
    };

    animId = requestAnimationFrame(loop);

    // 5. State Synchronization Ticker for UI
    const syncInterval = setInterval(() => {
      if (drivingEngineRef.current) {
        const eng = drivingEngineRef.current;
        setPlayerCar({ ...eng.player });
        setGear(eng.gear);
        setSpeedKmH(eng.stats.speedKmH);
        setIsBraking(eng.player.isBraking);
        setIndicators(eng.player.indicators);
        setIndicatorBlinkOn(eng.indicatorBlinkOn);
        setCurrentStreet(eng.player.currentStreetName || 'Queen St');
        setDistanceMetres(eng.stats.distanceMetres);
        setComplianceRating(eng.stats.complianceRating);
        setRecentLogs([...eng.recentLogs]);
        setActiveDestination(eng.activeDestination);
        setCruiseControl(eng.cruiseControl);
        setBusStops(eng.busStops.map((s) => ({ ...s })));
        setBusMode({
          ...eng.busMode,
          nearestStop: eng.busMode.nearestStop ? { ...eng.busMode.nearestStop } : null,
        });

        // Enforce TOP-A unavailability when inside Hamilton
        const inHamiltonBounds =
          eng.player.x >= MAP_CONFIG.hamiltonStartX - 800 &&
          eng.player.x <= MAP_CONFIG.hamiltonEndX + 400 &&
          eng.player.y >= 600;
        if (topModeRef.current === 'top_a' && inHamiltonBounds) {
          setTopMode('normal');
          eng.addLog('warning', 'TOP-A Mode is not available in Hamilton — switched to Normal');
        }

        if (eng.activeDestination) {
          const d = Math.hypot(eng.player.x - eng.activeDestination.x, eng.player.y - eng.activeDestination.y);
          setDistanceToDest(d);
        } else {
          setDistanceToDest(null);
        }

        setApproachingSignal(eng.getApproachingSignal());

        // Find limit for current street or ramp
        const foundRoad = roadsRef.current.find((r) => r.name === eng.player.currentStreetName);
        if (foundRoad) {
          setSpeedLimit(foundRoad.speedLimitKmH);
        } else {
          const foundRamp = EXPRESSWAY_RAMPS.find((r) => r.name === eng.player.currentStreetName);
          if (foundRamp) {
            setSpeedLimit(foundRamp.speedLimitKmH);
          }
        }
      }
    }, 60);

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      cancelAnimationFrame(animId);
      clearTimeout(botcFenceTimeout);
      clearInterval(syncInterval);
      if (botcRendererRef.current) {
        botcRendererRef.current.dispose();
        botcRendererRef.current = null;
      }
      carAudio.stopAll();
    };
  }, []);

  // Handlers
  const handleSetTraffic = (t: TrafficDensity) => {
    setTraffic(t);
    if (trafficManagerRef.current) {
      trafficManagerRef.current.setDensity(t);
    }
    if (drivingEngineRef.current) {
      drivingEngineRef.current.addLog(
        'info',
        `Traffic set to ${t === 'none' ? 'No Traffic' : t === 'light' ? 'Light Traffic' : 'Peak Hours'}`
      );
    }
  };

  const handleSetWeather = (w: WeatherType) => {
    setWeather(w);
    if (drivingEngineRef.current) {
      drivingEngineRef.current.setWeather(w);
      setWipersActive(drivingEngineRef.current.wipersActive);
      drivingEngineRef.current.addLog('info', `Weather changed to ${w}`);
    }
  };

  const handleToggleWipers = () => {
    if (drivingEngineRef.current) {
      drivingEngineRef.current.wipersActive = !drivingEngineRef.current.wipersActive;
      setWipersActive(drivingEngineRef.current.wipersActive);
    }
  };

  const handleToggleIndicator = (state: IndicatorState) => {
    if (drivingEngineRef.current) {
      drivingEngineRef.current.setIndicator(state);
    }
  };

  const handleSetGear = (g: GearMode) => {
    if (drivingEngineRef.current) {
      drivingEngineRef.current.setGear(g);
      setGear(g);
    }
  };

  const handleHonk = () => {
    if (drivingEngineRef.current) {
      drivingEngineRef.current.honk();
    }
  };

  const handleToggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    carAudio.setMuted(next);
  };

  const isInHamilton = Boolean(
    playerCar &&
      playerCar.x >= MAP_CONFIG.hamiltonStartX - 800 &&
      playerCar.x <= MAP_CONFIG.hamiltonEndX + 400 &&
      playerCar.y >= 600
  );

  const handleSetTopMode = (mode: TopMode) => {
    const blockedByHamilton =
      mode === 'top_a' && (isInHamilton || (!hasStarted && activeSpawn === 'hamilton'));
    if (blockedByHamilton) {
      drivingEngineRef.current?.addLog('warning', 'TOP-A Mode is not available in Hamilton');
      return;
    }
    setTopMode(mode);
  };

  const handlePreviewSpawn = (spawnId: SpawnLocationId) => {
    setActiveSpawn(spawnId);
    if (spawnId === 'hamilton' && topModeRef.current === 'top_a') {
      setTopMode('normal');
    }
    if (drivingEngineRef.current) {
      drivingEngineRef.current.spawnAt(spawnId);
    }
  };

  const handleStartAtSpawn = (spawnId: SpawnLocationId) => {
    setActiveSpawn(spawnId);
    if (spawnId === 'hamilton' && topModeRef.current === 'top_a') {
      setTopMode('normal');
    }
    if (drivingEngineRef.current) {
      drivingEngineRef.current.audioActive = true;
      drivingEngineRef.current.spawnAt(spawnId);
      setGear('D');
    }
    botcRendererRef.current?.resetCameraSnap();
    setHasStarted(true);
  };

  const handleOpenHome = () => {
    if (drivingEngineRef.current) {
      drivingEngineRef.current.audioActive = false;
      drivingEngineRef.current.keys = {};
      drivingEngineRef.current.player.speedKmH = 0;
      drivingEngineRef.current.cruiseControl = false;
      drivingEngineRef.current.setIndicator('off');
    }
    carAudio.stopAll();
    setHasStarted(false);
  };

  const handleResetCar = () => {
    if (drivingEngineRef.current) {
      drivingEngineRef.current.spawnAt(activeSpawn);
      setGear('D');
    }
    botcRendererRef.current?.resetCameraSnap();
  };

  const handleToggleCamera = () => {
    setCameraMode((prev) => {
      const next: CameraMode =
        prev === 'chase_cam' ? 'botc' : prev === 'botc' ? 'north_up' : 'chase_cam';
      if (next === 'botc') {
        botcRendererRef.current?.resetCameraSnap();
      }
      return next;
    });
  };

  const handleSetVehicleModel = (model: PlayerModelType) => {
    setVehicleModel(model);
    if (drivingEngineRef.current) {
      drivingEngineRef.current.setVehicleModel(model);
      setBusMode({ ...drivingEngineRef.current.busMode });
    }
  };

  const handleToggleBusMode = () => {
    const eng = drivingEngineRef.current;
    if (!eng) return;
    const nextEnabled = !eng.busMode.enabled;
    if (nextEnabled) {
      eng.setBusMode(true);
      setVehicleModel('bus');
    } else {
      eng.setBusMode(false);
      if (eng.player.type === 'bus') {
        eng.setVehicleModel('sedan');
        setVehicleModel('sedan');
      }
    }
    setBusMode({
      ...eng.busMode,
      nearestStop: eng.busMode.nearestStop ? { ...eng.busMode.nearestStop } : null,
    });
  };

  const handleGuideToStop = (stop: NonNullable<BusModeStats['nearestStop']>) => {
    handleSelectDestination({
      id: stop.id,
      name: `Stop #${stop.stopNumber}: ${stop.name}`,
      streetName: stop.streetName,
      x: stop.x,
      y: stop.y,
      description: `${stop.waitingPassengers} waiting passengers`,
    });
  };

  const handleSelectDestination = (dest: GPSDestination | null) => {
    setActiveDestination(dest);
    if (drivingEngineRef.current) {
      drivingEngineRef.current.setDestination(dest);
    }
  };

  const handleToggleCruise = () => {
    if (drivingEngineRef.current) {
      drivingEngineRef.current.toggleCruiseControl();
      setCruiseControl(drivingEngineRef.current.cruiseControl);
    }
  };

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-slate-950 font-sans">
      {/* 2D Top-Down Simulation Canvas */}
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 w-full h-full block ${
          cameraMode === 'botc' ? 'hidden' : 'block'
        }`}
      />

      {/* 3D Back-of-the-Car (BOTC) WebGL Viewport */}
      <div
        ref={botcMountRef}
        className={`absolute inset-0 w-full h-full ${
          cameraMode === 'botc' ? 'block' : 'hidden'
        }`}
      />

      {!hasStarted && (
        <HomeScreen
          activeSpawn={activeSpawn}
          onPreviewSpawn={handlePreviewSpawn}
          onStartAtSpawn={handleStartAtSpawn}
          vehicleModel={vehicleModel}
          onSetVehicleModel={handleSetVehicleModel}
          traffic={traffic}
          onSetTraffic={handleSetTraffic}
          weather={weather}
          onSetWeather={handleSetWeather}
          onOpenHelp={() => setShowHelp(true)}
          topMode={topMode}
          onSetTopMode={handleSetTopMode}
          topADisabled={activeSpawn === 'hamilton'}
        />
      )}

      {hasStarted && (
        <>
          {/* Top Settings Bar with GPS, Vehicle Model, Modes & Top-Right Money */}
          <SettingsBar
            traffic={traffic}
            onSetTraffic={handleSetTraffic}
            weather={weather}
            onSetWeather={handleSetWeather}
            wipersActive={wipersActive}
            onToggleWipers={handleToggleWipers}
            onHonk={handleHonk}
            isMuted={isMuted}
            onToggleMute={handleToggleMute}
            onOpenHelp={() => setShowHelp(true)}
            onOpenHome={handleOpenHome}
            onResetCar={handleResetCar}
            vehicleModel={vehicleModel}
            onSetVehicleModel={handleSetVehicleModel}
            activeDestination={activeDestination}
            onSelectDestination={handleSelectDestination}
            isWebGlActive={cameraMode === 'botc'}
            busModeEnabled={busMode.enabled}
            onToggleBusMode={handleToggleBusMode}
            topMode={topMode}
            onSetTopMode={handleSetTopMode}
            topADisabled={isInHamilton}
            money={busMode.money}
            lastFareEarned={busMode.lastFareEarned}
          />

          {/* Bus Mode HUD (15 Paired Stops · Hop-On/Off Fares) */}
          {busMode.enabled && (
            <BusHud
              busMode={busMode}
              onGuideToStop={handleGuideToStop}
              onExitBusMode={handleToggleBusMode}
              isWebGlActive={cameraMode === 'botc'}
            />
          )}

          {/* Auckland CBD GPS MiniMap */}
          {playerCar && (
            <MiniMap
              player={playerCar}
              intersections={intersectionsRef.current}
              activeDestination={activeDestination}
              isWebGlActive={cameraMode === 'botc'}
              busStops={busStops}
              busModeEnabled={busMode.enabled}
              topMode={topMode}
            />
          )}

          {/* Ultra-compact Minimal Dashboard: Gear | Speed | Indicators | Camera */}
          <Dashboard
            speedKmH={speedKmH}
            gear={gear}
            onSetGear={handleSetGear}
            indicators={indicators}
            indicatorBlinkOn={indicatorBlinkOn}
            onToggleIndicator={handleToggleIndicator}
            isBraking={isBraking}
            cameraMode={cameraMode}
            onToggleCamera={handleToggleCamera}
            isWebGlActive={cameraMode === 'botc'}
          />
        </>
      )}

      {/* Controls & Road Code Guide Modal */}
      {showHelp && <ControlsHelpModal onClose={() => setShowHelp(false)} />}

      {/* Bottom Page Announcement */}
      <footer className="absolute bottom-1 left-0 right-0 z-50 flex justify-center pointer-events-none select-none px-4">
        <span className="text-[11px] font-mono font-bold tracking-[0.2em] uppercase text-cyan-300/95 bg-slate-950/80 border border-slate-800/80 px-3 py-0.5 rounded-md shadow-lg">
          AUCKLAND CITY CENTRE DRIVING 2 COMING SOON
        </span>
      </footer>
    </main>
  );
}
