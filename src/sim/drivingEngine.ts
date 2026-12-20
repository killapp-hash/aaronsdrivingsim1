import {
  ApproachingSignalInfo,
  BusModeStats,
  BusStop,
  ComplianceLog,
  DrivingStats,
  GearMode,
  IndicatorState,
  IntersectionSignal,
  RoadSegment,
  SpawnLocationId,
  Vehicle,
  WeatherType,
} from '../types/sim';
import {
  AUCKLAND_LANDMARKS,
  createInitialBusStops,
  EXPRESSWAY_RAMPS,
  EXPRESSWAY_Y,
  MAP_CONFIG,
  SPAWN_LOCATIONS,
  TAUPO_HIGHWAY_POINTS,
  WAIKATO_END_CONNECTOR_POINTS,
} from './cityMap';
import { TrafficLightController } from './trafficLights';
import { PedestrianManager } from './pedestrianManager';
import { TrafficManager } from './trafficManager';
import { carAudio } from '../utils/audio';

export class DrivingEngine {
  public player: Vehicle;
  public activeSpawnId: SpawnLocationId = 'city';
  public gear: GearMode = 'D';
  public wipersActive: boolean = false;
  public weather: WeatherType = 'sunny';
  public stats: DrivingStats;
  public recentLogs: ComplianceLog[] = [];

  // Bus Mode state (15 stops, passenger hop-on/off, game money)
  public busStops: BusStop[] = createInitialBusStops();
  public busMode: BusModeStats = {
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
  };
  private busStepTimer: number = 0;
  private busDropRemaining: number = 0;
  private busActiveServiceStopId: string | null = null;
  private busFareFlashTimer: number = 0;

  // Keys state
  public keys: Record<string, boolean> = {};

  // Turn signal state
  private indicatorBlinkTimer: number = 0;
  public indicatorBlinkOn: boolean = false;
  private turnStartAngle: number | null = null;
  public audioActive: boolean = false;
  private logIdCounter: number = 1;

  // Intersections tracking
  private lastIntersectionChecked: string | null = null;
  private stoppedAtRedIntersections: Set<string> = new Set();

  constructor(
    private roads: RoadSegment[],
    private intersections: IntersectionSignal[],
    private lightController: TrafficLightController,
    private pedManager: PedestrianManager,
    private trafficManager: TrafficManager
  ) {
    // Spawn player in Queen St (heading North towards Waitematā Harbour)
    // Queen St is at x = 2150. In NZ (drive on left), going North means x = 2150 - 25
    this.player = {
      id: 'player_car',
      isPlayer: true,
      x: 2150 - 26,
      y: 1950,
      vx: 0,
      vy: 0,
      angle: -Math.PI / 2, // Facing North (towards Customs St & Harbour)
      speedKmH: 0,
      targetSpeedKmH: 0,
      steerAngle: 0,
      length: 48,
      width: 24,
      color: '#0284c7', // Sky Blue Sedan
      type: 'sedan',
      indicators: 'off',
      indicatorTimer: 0,
      isBraking: false,
      targetWaypoints: [],
      currentWaypointIndex: 0,
      currentStreetName: 'Queen St',
      elevation: 'upper',
    };

    this.stats = {
      speedKmH: 0,
      distanceMetres: 0,
      tripTimeSeconds: 0,
      redLightsStopped: 0,
      redLightsRun: 0,
      pedestriansYielded: 0,
      speedExceededCount: 0,
      indicatorSuccessCount: 0,
      complianceRating: 100,
    };

    // Ensure initial spawn point never starts on top of an AI vehicle
    this.trafficManager.clearVehiclesNear(this.player.x, this.player.y, 170);
  }

  public setWeather(weather: WeatherType) {
    this.weather = weather;
    if (weather === 'rainy') {
      this.wipersActive = true;
    }
  }

  public setIndicator(state: IndicatorState) {
    if (this.player.indicators === state || state === 'off') {
      this.player.indicators = 'off';
      this.indicatorBlinkOn = false;
      this.indicatorBlinkTimer = 0;
      this.turnStartAngle = null;
      carAudio.setIndicating(false);
    } else {
      this.player.indicators = state;
      this.indicatorBlinkTimer = 0;
      this.indicatorBlinkOn = true;
      this.turnStartAngle = this.player.angle;
      if (this.audioActive) {
        carAudio.setIndicating(true);
        carAudio.playIndicatorClick(true);
      }
    }
  }

  public setGear(gear: GearMode) {
    this.gear = gear;
    if (gear === 'P') {
      this.player.speedKmH = 0;
    }
  }

  public spawnAt(spawnId: SpawnLocationId) {
    const spawn = SPAWN_LOCATIONS.find((s) => s.id === spawnId) || SPAWN_LOCATIONS[0];
    this.activeSpawnId = spawn.id;
    this.player.x = spawn.x;
    this.player.y = spawn.y;
    this.player.vx = 0;
    this.player.vy = 0;
    this.player.angle = spawn.angle;
    this.player.speedKmH = 0;
    this.player.targetSpeedKmH = 0;
    this.player.steerAngle = 0;
    this.player.isBraking = false;
    this.player.indicators = 'off';
    this.indicatorBlinkOn = false;
    this.indicatorBlinkTimer = 0;
    this.turnStartAngle = null;
    carAudio.setIndicating(false);
    this.player.currentStreetName = spawn.streetName;
    this.player.elevation = 'upper';
    this.gear = 'D';
    this.cruiseControl = false;
    this.keys = {};
    this.lastIntersectionChecked = null;
    // Clear any AI traffic immediately at the chosen spawn spot so cars never spawn on top of each other
    this.trafficManager.clearVehiclesNear(this.player.x, this.player.y, 170);
  }

  public honk() {
    this.addLog('info', 'Honked horn');
  }

  // GPS Navigation & Vehicle Model
  public activeDestination: import('../types/sim').GPSDestination | null = null;
  public cruiseControl: boolean = false;

  public setDestination(dest: import('../types/sim').GPSDestination | null) {
    this.activeDestination = dest;
    if (dest) {
      this.addLog('info', `GPS Route set to ${dest.name} (${dest.streetName})`);
    } else {
      this.addLog('info', 'GPS Route cleared');
    }
  }

  public setBusMode(enabled: boolean) {
    this.busMode.enabled = enabled;
    if (enabled && this.player.type !== 'bus') {
      this.setVehicleModel('bus');
    } else if (!enabled) {
      this.busMode.activeStopId = null;
      this.busMode.activeStopName = null;
      this.busMode.activeStopAction = 'none';
      this.busDropRemaining = 0;
      this.busActiveServiceStopId = null;
    }
  }

  public setVehicleModel(model: import('../types/sim').PlayerModelType) {
    this.player.type = model;
    if (model === 'bus') {
      this.player.length = 76;
      this.player.width = 25;
      this.player.color = '#dc2626'; // AT Metro Red
      this.busMode.enabled = true;
      this.addLog('info', 'Switched to Auckland AT Metro City Bus (Bus Mode Active)');
    } else if (model === 'hatchback') {
      this.player.length = 40;
      this.player.width = 22;
      this.player.color = '#38bdf8'; // Sky Blue
      this.busMode.enabled = false;
      this.addLog('info', 'Switched to Kiwi Electric Compact');
    } else if (model === 'taxi') {
      this.player.length = 45;
      this.player.width = 22;
      this.player.color = '#facc15'; // Yellow Cab
      this.busMode.enabled = false;
      this.addLog('info', 'Switched to Auckland City Taxi');
    } else {
      this.player.length = 48;
      this.player.width = 24;
      this.player.color = '#0284c7'; // Executive Sedan
      this.busMode.enabled = false;
      this.addLog('info', 'Switched to Executive Sedan');
    }
  }

  public toggleCruiseControl() {
    this.cruiseControl = !this.cruiseControl;
    this.addLog('info', this.cruiseControl ? 'Cruise Control Engaged' : 'Cruise Control Disengaged');
  }

  public update(dt: number) {
    this.stats.tripTimeSeconds += dt;
    this.updateControls(dt);
    this.updateIndicators(dt);
    this.updatePosition(dt);
    this.checkCurrentStreet();
    this.resolvePlayerTrafficCollisions();
    this.checkCompliance(dt);
    this.checkDestinationArrival();
    this.updateBusMode(dt);
  }

  private updateBusMode(dt: number) {
    // Gradually refill stops that were previously serviced so the transit loop stays alive
    for (let i = 0; i < this.busStops.length; i++) {
      const stop = this.busStops[i];
      if (stop.servicedCooldown > 0) {
        stop.servicedCooldown = Math.max(0, stop.servicedCooldown - dt);
      }
      if (stop.servicedCooldown <= 0 && stop.waitingPassengers === 0) {
        stop.refillTimer += dt;
        if (stop.refillTimer > 22) {
          stop.refillTimer = 0;
          stop.waitingPassengers = 2 + Math.floor(Math.random() * 4);
        }
      }
    }

    if (this.busFareFlashTimer > 0) {
      this.busFareFlashTimer = Math.max(0, this.busFareFlashTimer - dt);
      if (this.busFareFlashTimer === 0) {
        this.busMode.lastFareEarned = 0;
      }
    }

    if (!this.busMode.enabled) {
      this.busMode.nearestStop = null;
      return;
    }

    const p = this.player;
    let closestStop: BusStop | null = null;
    let closestDist = 999999;
    let bestWaitingStop: BusStop | null = null;
    let bestWaitingDist = 999999;

    for (let i = 0; i < this.busStops.length; i++) {
      const s = this.busStops[i];
      const d = Math.hypot(p.x - s.x, p.y - s.y);
      if (d < closestDist) {
        closestDist = d;
        closestStop = s;
      }
      if ((s.waitingPassengers > 0 || this.busMode.passengersOnBoard > 0) && s.servicedCooldown <= 0 && d < bestWaitingDist) {
        bestWaitingDist = d;
        bestWaitingStop = s;
      }
    }

    const targetNearest = bestWaitingStop || closestStop;
    if (targetNearest) {
      const nd = Math.hypot(p.x - targetNearest.x, p.y - targetNearest.y);
      this.busMode.nearestStop = {
        id: targetNearest.id,
        stopNumber: targetNearest.stopNumber,
        name: targetNearest.name,
        streetName: targetNearest.streetName,
        x: targetNearest.x,
        y: targetNearest.y,
        distanceMetres: Math.round(nd * 0.75),
        waitingPassengers: targetNearest.waitingPassengers,
      };
    }

    const isUpper = (p.elevation ?? 'upper') === 'upper';
    const isStopped = Math.abs(p.speedKmH) <= 3.0;
    const withinBay = closestStop !== null && closestDist <= 58 && isUpper;

    if (!withinBay || !closestStop) {
      this.busActiveServiceStopId = null;
      this.busDropRemaining = 0;
      this.busStepTimer = 0;
      if (closestStop && closestDist <= 170 && isUpper && closestStop.servicedCooldown <= 0 && (closestStop.waitingPassengers > 0 || this.busMode.passengersOnBoard > 0)) {
        this.busMode.activeStopId = closestStop.id;
        this.busMode.activeStopName = `#${closestStop.stopNumber} ${closestStop.name}`;
        this.busMode.activeStopAction = 'approaching';
      } else {
        this.busMode.activeStopId = null;
        this.busMode.activeStopName = null;
        this.busMode.activeStopAction = 'none';
      }
      return;
    }

    // Bus is pulled into a bus stop bay!
    this.busMode.activeStopId = closestStop.id;
    this.busMode.activeStopName = `#${closestStop.stopNumber} ${closestStop.name}`;

    if (!isStopped) {
      this.busMode.activeStopAction =
        closestStop.servicedCooldown > 0 && closestStop.waitingPassengers === 0 ? 'done' : 'approaching';
      return;
    }

    if (closestStop.servicedCooldown > 0 && closestStop.waitingPassengers === 0 && this.busDropRemaining === 0) {
      this.busMode.activeStopAction = 'done';
      return;
    }

    // Begin door-open servicing at this stop
    if (this.busActiveServiceStopId !== closestStop.id) {
      this.busActiveServiceStopId = closestStop.id;
      this.busStepTimer = 0.25;
      const onBoard = this.busMode.passengersOnBoard;
      this.busDropRemaining = onBoard > 0 ? Math.min(onBoard, 1 + Math.floor(Math.random() * 3)) : 0;
    }

    this.busStepTimer -= dt;
    if (this.busDropRemaining > 0) {
      this.busMode.activeStopAction = 'alighting';
      if (this.busStepTimer <= 0) {
        this.busStepTimer = 0.36;
        this.busDropRemaining--;
        this.busMode.passengersOnBoard = Math.max(0, this.busMode.passengersOnBoard - 1);
        this.busMode.totalServed++;
      }
      return;
    }

    if (closestStop.waitingPassengers > 0 && this.busMode.passengersOnBoard < this.busMode.maxCapacity) {
      this.busMode.activeStopAction = 'boarding';
      if (this.busStepTimer <= 0) {
        this.busStepTimer = 0.4;
        closestStop.waitingPassengers--;
        this.busMode.passengersOnBoard++;
        this.busMode.totalServed++;
        const fare = 3.5;
        this.busMode.money = Math.round((this.busMode.money + fare) * 100) / 100;
        this.busMode.lastFareEarned = Math.round((this.busMode.lastFareEarned + fare) * 100) / 100;
        this.busFareFlashTimer = 2.6;
      }
      return;
    }

    // Completed servicing this stop! Award $5.00 stop completion bonus
    if (this.busMode.activeStopAction !== 'done') {
      const stopBonus = 5.0;
      this.busMode.money = Math.round((this.busMode.money + stopBonus) * 100) / 100;
      this.busMode.lastFareEarned = Math.round((this.busMode.lastFareEarned + stopBonus) * 100) / 100;
      this.busFareFlashTimer = 2.8;
      this.busMode.stopsCompleted++;
      closestStop.servicedCooldown = 24;
      closestStop.refillTimer = 0;
      this.busMode.activeStopAction = 'done';
    }
  }

  private checkDestinationArrival() {
    if (!this.activeDestination) return;
    const dist = Math.hypot(this.player.x - this.activeDestination.x, this.player.y - this.activeDestination.y);
    if (dist < 65) {
      this.addLog('positive', `Arrived safely at ${this.activeDestination.name}! (+20 Bonus)`);
      this.stats.complianceRating = Math.min(100, this.stats.complianceRating + 15);
      this.activeDestination = null;
    }
  }
  private updateControls(dt: number) {
    const p = this.player;
    const isUp = this.keys['arrowup'] || this.keys['w'];
    const isDown = this.keys['arrowdown'] || this.keys['s'];
    const isLeft = this.keys['arrowleft'] || this.keys['a'];
    const isRight = this.keys['arrowright'] || this.keys['d'];

    // 1. Acceleration (Up Key or Cruise Control)
    if (this.cruiseControl && !isDown && this.gear === 'D') {
      const activeRoad = this.roads.find((r) => r.name === p.currentStreetName);
      const targetCruise = activeRoad ? activeRoad.speedLimitKmH : 30;
      if (p.speedKmH < targetCruise) {
        p.speedKmH = Math.min(targetCruise, p.speedKmH + 14.0 * dt);
      } else if (p.speedKmH > targetCruise) {
        p.speedKmH = Math.max(targetCruise, p.speedKmH - 14.0 * dt);
      }
    } else if (isUp && this.gear !== 'P') {
      const maxForward = 300; // Max speed = 300 km/h
      const accelRate = p.type === 'bus' ? 14.0 : 25.0; // km/h per sec

      if (this.gear === 'D') {
        p.speedKmH = Math.min(maxForward, p.speedKmH + accelRate * dt);
      } else if (this.gear === 'R') {
        // Reverse acceleration
        p.speedKmH = Math.max(-25, p.speedKmH - 12.0 * dt);
      }
      p.isBraking = false;
    }

    // 2. Exact Braking: Down key acts as brake (-30km/h per second - 3x stronger!)
    if (isDown) {
      if (this.cruiseControl) {
        this.cruiseControl = false; // tapping brake disengages cruise control
      }
      p.isBraking = true;
      const brakeRate = 30.0; // 3x stronger braking: -30 km/h per second!

      if (p.speedKmH > 0) {
        // Moving forward, decelerate by 30 km/h per second
        p.speedKmH = Math.max(0, p.speedKmH - brakeRate * dt);
      } else if (p.speedKmH < 0) {
        // Moving backwards in reverse, decelerate toward 0
        p.speedKmH = Math.min(0, p.speedKmH + brakeRate * dt);
      } else {
        // Already stopped at 0 km/h
        if (this.gear === 'R') {
          // If in Reverse gear, down key or up key can reverse
          p.speedKmH = Math.max(-20, p.speedKmH - 10.0 * dt);
        }
      }
    } else {
      if (!isUp && !this.cruiseControl) {
        p.isBraking = false;
        // Natural rolling engine friction deceleration (slow coasting -3km/h per sec)
        if (p.speedKmH > 0) {
          p.speedKmH = Math.max(0, p.speedKmH - 3.2 * dt);
        } else if (p.speedKmH < 0) {
          p.speedKmH = Math.min(0, p.speedKmH + 3.2 * dt);
        }
      }
    }

    // 3. Steering (Left & Right Keys)
    const steerSpeed = p.type === 'bus' ? 1.6 : 2.4; // rad/s (bus turns wider)
    const speedRatio = Math.min(1.0, Math.abs(p.speedKmH) / 12); // smooth steering scaling
    // Damping at extreme speeds (e.g. 200-300 km/h) for realistic stability
    const highSpeedDamping = Math.max(0.32, 1.0 - (Math.abs(p.speedKmH) / 450));

    if (Math.abs(p.speedKmH) > 0.2) {
      const dirFactor = p.speedKmH >= 0 ? 1 : -1;
      if (isLeft) {
        p.angle -= steerSpeed * speedRatio * highSpeedDamping * dirFactor * dt;
      }
      if (isRight) {
        p.angle += steerSpeed * speedRatio * highSpeedDamping * dirFactor * dt;
      }
    }
  }

  private updateIndicators(dt: number) {
    if (this.player.indicators === 'off') {
      this.indicatorBlinkOn = false;
      this.indicatorBlinkTimer = 0;
      carAudio.setIndicating(false);
      return;
    }

    // Automatic self-cancelling indicator after turn is completed
    if (this.turnStartAngle !== null && this.player.indicators !== 'hazard') {
      let turnDiff = Math.abs(this.player.angle - this.turnStartAngle);
      while (turnDiff > Math.PI) turnDiff -= Math.PI * 2;
      turnDiff = Math.abs(turnDiff);

      // If driver turned through at least 65 degrees (e.g. at an intersection)
      if (turnDiff > 1.1) {
        this.player.indicators = 'off';
        this.indicatorBlinkOn = false;
        this.indicatorBlinkTimer = 0;
        this.turnStartAngle = null;
        carAudio.setIndicating(false);
        this.addLog('positive', 'Turn indicator self-cancelled');
        this.stats.indicatorSuccessCount++;
        return;
      }
    }

    this.indicatorBlinkTimer += dt;
    const prevBlink = this.indicatorBlinkOn;
    // Standard turn signal frequency: 1.4 Hz (flashes every ~0.36s)
    this.indicatorBlinkOn = Math.floor(this.indicatorBlinkTimer / 0.36) % 2 === 0;

    // Trigger tick/tock sound only when simulation audio is active, indicators are on, and blink toggles
    if (this.audioActive && this.indicatorBlinkOn !== prevBlink) {
      carAudio.setIndicating(true);
      carAudio.playIndicatorClick(this.indicatorBlinkOn);
    }
  }

  private updatePosition(dt: number) {
    const p = this.player;

    // Convert km/h to simulation velocity
    // User request: "Can 1 kilometers per hour feel like 2.5 kph?" => scaled by 2.5x (2.2 * 2.5 = 5.5)
    const speedPx = ((p.speedKmH * 1000) / 3600) * 5.5;
    p.vx = Math.cos(p.angle) * speedPx;
    p.vy = Math.sin(p.angle) * speedPx;

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Track distance
    this.stats.distanceMetres += (Math.abs(speedPx) / 5.5) * dt;
    this.stats.speedKmH = Math.round(p.speedKmH);

    // Keep player in map boundaries (CBD/Hamilton/Tauranga bottom grid or North along super-winding Taupo corridor to 3x3 Lake Terrace)
    const inTaupoCorridor =
      p.x >= 107600 && p.x <= 110000 && p.y <= 1950;
    const minAllowedY = inTaupoCorridor ? MAP_CONFIG.lakeTerraceY - 85 : 15;
    p.x = Math.max(15, Math.min(MAP_CONFIG.width - 15, p.x));
    p.y = Math.max(minAllowedY, Math.min(MAP_CONFIG.height - 15, p.y));
  }

  /**
   * Prevent player vehicle from driving on top of / overlapping same-elevation AI traffic.
   */
  private resolvePlayerTrafficCollisions() {
    const p = this.player;
    const pElev = p.elevation ?? 'upper';
    const pFx = Math.cos(p.angle);
    const pFy = Math.sin(p.angle);
    const pRadius = p.width * 0.46;
    const pOffsets =
      p.length >= 65
        ? [-p.length * 0.31, 0, p.length * 0.31]
        : [-p.length * 0.26, p.length * 0.26];

    const vehicles = this.trafficManager.vehicles;
    for (let i = 0; i < vehicles.length; i++) {
      const other = vehicles[i];
      if (Math.abs(other.x - p.x) > 105 || Math.abs(other.y - p.y) > 105) continue;
      if ((other.elevation ?? 'upper') !== pElev) continue;

      const oFx = Math.cos(other.angle);
      const oFy = Math.sin(other.angle);
      const oRadius = other.width * 0.46;
      const oOffsets =
        other.length >= 65
          ? [-other.length * 0.31, 0, other.length * 0.31]
          : [-other.length * 0.26, other.length * 0.26];
      const minDist = pRadius + oRadius + 2;
      const minDistSq = minDist * minDist;

      let deepestOverlap = 0;
      let sepNx = 0;
      let sepNy = 0;

      for (let pi = 0; pi < pOffsets.length; pi++) {
        const px = p.x + pFx * pOffsets[pi];
        const py = p.y + pFy * pOffsets[pi];
        for (let oi = 0; oi < oOffsets.length; oi++) {
          const ox = other.x + oFx * oOffsets[oi];
          const oy = other.y + oFy * oOffsets[oi];
          const dx = px - ox;
          const dy = py - oy;
          const dSq = dx * dx + dy * dy;
          if (dSq < minDistSq) {
            const d = Math.sqrt(dSq);
            const overlap = minDist - d;
            if (overlap > deepestOverlap) {
              deepestOverlap = overlap;
              if (d > 0.001) {
                sepNx = dx / d;
                sepNy = dy / d;
              } else {
                sepNx = -pFx;
                sepNy = -pFy;
              }
            }
          }
        }
      }

      if (deepestOverlap > 0) {
        p.x += sepNx * deepestOverlap;
        p.y += sepNy * deepestOverlap;
        // Stop forward/reverse motion pushing into the other vehicle
        const vDot = Math.cos(p.angle) * p.speedKmH * sepNx + Math.sin(p.angle) * p.speedKmH * sepNy;
        if (vDot < 0) {
          p.speedKmH *= 0.25;
        }
      }
    }
  }

  private pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
    const dx = x2 - x1;
    const dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - x1, py - y1);
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  public isInHamilton(): boolean {
    return (
      this.player.x >= MAP_CONFIG.hamiltonStartX - 800 &&
      this.player.x <= MAP_CONFIG.hamiltonEndX + 400 &&
      this.player.y >= 600
    );
  }

  private isInVerticalOverbridgeZone(px: number, py: number): boolean {
    if (py < EXPRESSWAY_Y - 152 || py > EXPRESSWAY_Y + 152) return false;
    for (const r of this.roads) {
      if (
        r.direction === 'vertical' &&
        (r.district === 'cbd' || r.name === 'Gillies Ave' || r.name === 'Victoria St (Ham)')
      ) {
        const extraSw = r.name === 'Hobson St' ? 18 : 0;
        const halfTotal = r.width / 2 + MAP_CONFIG.sidewalkWidth + extraSw;
        if (Math.abs(px - r.x1) <= halfTotal) {
          return true;
        }
      }
    }
    return false;
  }

  private getMinDistToRamp(px: number, py: number, rampPoints: { x: number; y: number }[]): number {
    let minRampDist = 9999;
    for (let i = 0; i < rampPoints.length - 1; i++) {
      const p1 = rampPoints[i];
      const p2 = rampPoints[i + 1];
      const d = this.pointToSegmentDist(px, py, p1.x, p1.y, p2.x, p2.y);
      if (d < minRampDist) minRampDist = d;
    }
    return minRampDist;
  }

  private checkCurrentStreet() {
    let closestDist = 9999;
    let foundStreet = 'Queen St';
    let speedLim = 30;

    // Determine player cardinal axis so CBD/Gillies overbridges & SH1 Expressway below don't steal focus from each other
    let norm = this.player.angle % (Math.PI * 2);
    if (norm < 0) norm += Math.PI * 2;
    const isMovingHoriz =
      norm >= (7 * Math.PI) / 4 ||
      norm < Math.PI / 4 ||
      (norm >= (3 * Math.PI) / 4 && norm < (5 * Math.PI) / 4);

    const inBridgeOverlap = this.isInVerticalOverbridgeZone(this.player.x, this.player.y);
    const kroadExitRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'kroad_exit');
    const waikatoNmExitRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'waikato_nm_exit');
    const waikatoHamWbExitRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'waikato_ham_wb_exit');
    const distToKroadExit = kroadExitRamp
      ? this.getMinDistToRamp(this.player.x, this.player.y, kroadExitRamp.points)
      : 9999;
    const distToWaikatoNmExit = waikatoNmExitRamp
      ? this.getMinDistToRamp(this.player.x, this.player.y, waikatoNmExitRamp.points)
      : 9999;
    const distToWaikatoHamWbExit = waikatoHamWbExitRamp
      ? this.getMinDistToRamp(this.player.x, this.player.y, waikatoHamWbExitRamp.points)
      : 9999;
    const onKroadExitOverpass =
      distToKroadExit < 30 &&
      (this.player.elevation === 'upper' ||
        this.player.x < 3250 ||
        (Math.hypot(this.player.x - 3650, this.player.y - 2815) < 110 &&
          Math.cos(this.player.angle) < -0.3 &&
          Math.sin(this.player.angle) < -0.1));
    const onWaikatoNmExitOverpass =
      distToWaikatoNmExit < 30 &&
      (this.player.elevation === 'upper' ||
        this.player.y < 2640 ||
        (Math.hypot(this.player.x - 5650, this.player.y - 2860) < 130 &&
          Math.cos(this.player.angle) < -0.3 &&
          Math.sin(this.player.angle) < -0.05));
    const onWaikatoHamWbExitOverpass =
      distToWaikatoHamWbExit < 30 &&
      (this.player.elevation === 'upper' ||
        this.player.y < 2640 ||
        (Math.hypot(this.player.x - 107380, this.player.y - 2866) < 135 &&
          Math.cos(this.player.angle) < -0.3 &&
          Math.sin(this.player.angle) < -0.04));
    const onAnyOverpass =
      onKroadExitOverpass || onWaikatoNmExitOverpass || onWaikatoHamWbExitOverpass;
    const minOverpassDist = Math.min(
      distToKroadExit,
      distToWaikatoNmExit,
      distToWaikatoHamWbExit
    );

    for (const r of this.roads) {
      let d = 9999;
      if (r.direction === 'horizontal') {
        if (this.player.x >= r.x1 - 50 && this.player.x <= r.x2 + 50) {
          d = Math.abs(this.player.y - r.y1);
          // Preserve elevation when already crossing on top of an overbridge or driving beneath it
          if (r.isExpressway && inBridgeOverlap && this.player.elevation === 'upper') {
            d += 220;
          } else if (
            r.isExpressway &&
            !isMovingHoriz &&
            !inBridgeOverlap &&
            (this.player.x < MAP_CONFIG.cbdWidth ||
              Math.abs(this.player.x - 4230) < 120 ||
              Math.abs(this.player.x - 106220) < 120)
          ) {
            d += 140;
          }
        }
      } else {
        if (r.district === 'taupo_highway') {
          d = this.getMinDistToRamp(this.player.x, this.player.y, TAUPO_HIGHWAY_POINTS);
        } else if (this.player.y >= r.y1 - 50 && this.player.y <= r.y2 + 50) {
          d = Math.abs(this.player.x - r.x1);
          if (
            (r.district === 'cbd' || r.name === 'Gillies Ave' || r.name === 'Victoria St (Ham)') &&
            Math.abs(this.player.y - EXPRESSWAY_Y) < 152
          ) {
            if (inBridgeOverlap && this.player.elevation === 'lower') {
              d += 220;
            } else if (!inBridgeOverlap && isMovingHoriz) {
              d += 140;
            }
          }
        }
      }
      if (d < closestDist) {
        closestDist = d;
        foundStreet = r.name;
        speedLim = r.speedLimitKmH;
      }
    }

    // Check Expressway Entry & Exit Ramps
    for (const ramp of EXPRESSWAY_RAMPS) {
      const minRampDist = this.getMinDistToRamp(this.player.x, this.player.y, ramp.points);
      if (ramp.isOverpass && !onAnyOverpass && this.player.elevation === 'lower') {
        // Lower-deck vehicle passing underneath a flyover overpass shouldn't snap onto the flyover
        continue;
      }
      if (minRampDist < 36 && minRampDist <= closestDist + 20) {
        closestDist = minRampDist;
        foundStreet = ramp.name;
        speedLim = ramp.speedLimitKmH;
      }
    }

    // Check Waikato Expy -> Roundabout curved connector & Roundabout itself
    const distToConnector = this.getMinDistToRamp(
      this.player.x,
      this.player.y,
      WAIKATO_END_CONNECTOR_POINTS
    );
    if (distToConnector < 95 && distToConnector < closestDist) {
      closestDist = distToConnector;
      foundStreet = 'Waikato Expy Approach';
      speedLim = 80;
    }

    const distToRoundabout = Math.hypot(
      this.player.x - MAP_CONFIG.roundaboutX,
      this.player.y - MAP_CONFIG.roundaboutY
    );
    if (distToRoundabout <= MAP_CONFIG.roundaboutOuterR + 40) {
      foundStreet = 'Waikato / Taupō / Tauranga Roundabout';
      speedLim = 50;
    }

    this.player.currentStreetName = foundStreet;

    // Update stateful elevation (preserve while crossing through an overbridge overlap zone; portal past x=107850 rises to surface)
    if (!inBridgeOverlap && minOverpassDist >= 30) {
      this.player.elevation =
        (foundStreet === 'SH1 Southern Expressway' ||
          (foundStreet === 'Waikato Expressway' && this.player.x < MAP_CONFIG.waikatoPortalEndX - 180) ||
          foundStreet === "SH1 K' Rd Entry Ramp" ||
          foundStreet === 'Waikato Expy Newmarket On-Ramp')
          ? 'lower'
          : 'upper';
    } else if (onAnyOverpass) {
      this.player.elevation = 'upper';
    }

    // Speed limit warning
    if (Math.abs(this.player.speedKmH) > speedLim + 6) {
      if (Math.random() < 0.02) {
        this.addLog('warning', `Exceeding ${speedLim} km/h limit on ${foundStreet}`);
        this.stats.speedExceededCount++;
      }
    }
  }

  /**
   * Check Red Light & Pedestrian compliance
   */
  private checkCompliance(dt: number) {
    const p = this.player;

    // Heading direction
    let heading: 'N' | 'S' | 'E' | 'W' = 'N';
    let norm = p.angle % (Math.PI * 2);
    if (norm < 0) norm += Math.PI * 2;
    if (norm >= (7 * Math.PI) / 4 || norm < Math.PI / 4) heading = 'E';
    else if (norm >= Math.PI / 4 && norm < (3 * Math.PI) / 4) heading = 'S';
    else if (norm >= (3 * Math.PI) / 4 && norm < (5 * Math.PI) / 4) heading = 'W';

    // 1. Check Signalized Intersections
    const inter = this.lightController.getNearestIntersection(p.x, p.y, 90);
    if (inter) {
      const signal = this.lightController.getSignalForApproach(inter, heading);
      const dist = Math.hypot(inter.x - p.x, inter.y - p.y);

      // Check if stopped properly at red light
      if ((signal === 'red' || signal === 'amber') && p.speedKmH < 1.0 && dist > 40 && dist < 110) {
        if (!this.stoppedAtRedIntersections.has(inter.id)) {
          this.stoppedAtRedIntersections.add(inter.id);
          this.stats.redLightsStopped++;
          this.addLog('positive', `Stopped at Red light on ${inter.name}`);
        }
      }

      // Check if ran red light
      if (signal === 'red' && p.speedKmH > 15 && dist < 38) {
        if (this.lastIntersectionChecked !== inter.id) {
          this.lastIntersectionChecked = inter.id;
          this.stats.redLightsRun++;
          this.addLog('warning', `Disregarded Red light at ${inter.name}`);
        }
      }
    } else {
      this.lastIntersectionChecked = null;
    }

    // 2. Check Pedestrian Crossings Yielding
    if (p.speedKmH < 2.0) {
      // Vehicle is stationary/braking near a pedestrian crossing
      if (this.pedManager.isPedestrianCrossingInZone(p.x + Math.cos(p.angle) * 35, p.y + Math.sin(p.angle) * 35, 45)) {
        if (Math.random() < 0.05) {
          this.stats.pedestriansYielded++;
          this.addLog('positive', 'Yielded to pedestrian crossing the street');
        }
      }
    }

    // Calculate overall compliance rating (0 - 100%)
    const penalty = this.stats.redLightsRun * 25 + this.stats.speedExceededCount * 5;
    const bonus = this.stats.redLightsStopped * 10 + this.stats.pedestriansYielded * 10 + this.stats.indicatorSuccessCount * 5;
    this.stats.complianceRating = Math.max(0, Math.min(100, 100 - penalty + bonus));
  }

  public addLog(_type: 'positive' | 'warning' | 'info', _message: string) {
    // Disabled as requested: no road rules, arrival safety, or indicator messages
    this.recentLogs = [];
  }

  /**
   * Get the traffic light signal that applies specifically to the driver
   */
  public getApproachingSignal(): ApproachingSignalInfo | null {
    const p = this.player;
    let norm = p.angle % (Math.PI * 2);
    if (norm < 0) norm += Math.PI * 2;
    let heading: 'N' | 'S' | 'E' | 'W' = 'N';
    if (norm >= (7 * Math.PI) / 4 || norm < Math.PI / 4) heading = 'E';
    else if (norm >= Math.PI / 4 && norm < (3 * Math.PI) / 4) heading = 'S';
    else if (norm >= (3 * Math.PI) / 4 && norm < (5 * Math.PI) / 4) heading = 'W';

    // Find intersection in driver's approach cone up to 210 pixels ahead
    const inter = this.lightController.getNearestIntersection(p.x, p.y, 210);
    if (!inter) return null;

    // Check intersection is in front of the vehicle
    const dx = inter.x - p.x;
    const dy = inter.y - p.y;
    const forwardX = Math.cos(p.angle);
    const forwardY = Math.sin(p.angle);
    const dot = dx * forwardX + dy * forwardY;
    if (dot < 10) return null; // Behind or passed through

    const dist = Math.hypot(dx, dy);
    const distMetres = Math.round(dist * 0.75);
    const signal = this.lightController.getSignalForApproach(inter, heading);

    // Calculate phase remaining seconds based on 10s green per side
    const t = inter.cycleTimer % inter.cycleTotalDuration;
    let secondsRemaining = 5;
    if (heading === 'N' || heading === 'S') {
      if (t < 10.0) secondsRemaining = Math.max(1, Math.ceil(10.0 - t));
      else if (t < 13.0) secondsRemaining = Math.max(1, Math.ceil(13.0 - t));
      else secondsRemaining = Math.max(1, Math.ceil(28.0 - t));
    } else {
      if (t < 14.0) secondsRemaining = Math.max(1, Math.ceil(14.0 - t));
      else if (t < 24.0) secondsRemaining = Math.max(1, Math.ceil(24.0 - t));
      else if (t < 27.0) secondsRemaining = Math.max(1, Math.ceil(27.0 - t));
      else secondsRemaining = Math.max(1, Math.ceil(28.0 - t + 14.0));
    }

    return {
      intersectionName: inter.name,
      signal,
      distanceMetres: distMetres,
      secondsRemaining,
    };
  }
}

