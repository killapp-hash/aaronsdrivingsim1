import {
  Vehicle,
  TrafficDensity,
  RoadSegment,
  IntersectionSignal,
  IndicatorState,
} from '../types/sim';
import {
  EW_STREETS,
  EXPRESSWAY_RAMPS,
  EXPRESSWAY_Y,
  HAMILTON_EW_STREETS,
  HAMILTON_NS_STREETS,
  MAP_CONFIG,
  NEWMARKET_EW_STREETS,
  NEWMARKET_NS_STREETS,
  NS_STREETS,
  TAUPO_EW_STREETS,
  TAUPO_HIGHWAY_POINTS,
  TAUPO_NS_STREETS,
  TAURANGA_EW_STREETS,
  TAURANGA_NS_STREETS,
  WAIKATO_END_CONNECTOR_POINTS,
} from './cityMap';
import { TrafficLightController } from './trafficLights';
import { PedestrianManager } from './pedestrianManager';

const CAR_COLORS = [
  '#f8fafc', // White (Kiwi popular)
  '#0f172a', // Black
  '#94a3b8', // Silver
  '#3b82f6', // Blue
  '#dc2626', // Red
  '#eab308', // Yellow
  '#059669', // Emerald
  '#475569', // Charcoal
];

const ROUNDABOUT_NO_TRAFFIC_RADIUS = 1100;

export class TrafficManager {
  public vehicles: Vehicle[] = [];
  private idCounter: number = 1;
  private roads: RoadSegment[];
  private density: TrafficDensity = 'light';
  private lastPlayerCar: Vehicle | null = null;

  constructor(
    roads: RoadSegment[],
    private lightController: TrafficLightController,
    private pedManager: PedestrianManager
  ) {
    this.roads = roads;
    this.setDensity('light');
  }

  private isNearRoundabout(x: number, y: number): boolean {
    return (
      Math.hypot(x - MAP_CONFIG.roundaboutX, y - MAP_CONFIG.roundaboutY) <
      ROUNDABOUT_NO_TRAFFIC_RADIUS
    );
  }

  public clearVehiclesNear(x: number, y: number, radius: number = 170) {
    this.vehicles = this.vehicles.filter((v) => Math.hypot(v.x - x, v.y - y) >= radius);
  }

  public setDensity(density: TrafficDensity) {
    this.density = density;
    const targetCount = density === 'none' ? 0 : density === 'light' ? 28 : 185;

    // Prune or populate vehicles
    if (this.vehicles.length > targetCount) {
      this.vehicles = this.vehicles.slice(0, targetCount);
    } else {
      if (density === 'jam') {
        // Populate cars systematically across CBD, Expressway & Newmarket (never overlapping, never near roundabouts)
        this.populateJamGrid();
      } else {
        let attempts = 0;
        const maxAttempts = targetCount * 6;
        while (this.vehicles.length < targetCount && attempts < maxAttempts) {
          this.spawnAIVehicle(this.lastPlayerCar ?? undefined);
          attempts++;
        }
      }
    }
  }

  public getDensity(): TrafficDensity {
    return this.density;
  }

  public update(dt: number, playerCar: Vehicle) {
    this.lastPlayerCar = playerCar;

    if (this.density === 'none') {
      this.vehicles = [];
      return;
    }

    const targetCount = this.density === 'light' ? 32 : 195;
    if (this.vehicles.length < targetCount) {
      this.spawnAIVehicle(playerCar);
    }

    // Maintain lively local 110 km/h Waikato Expressway stream around player (staying west of Roundabout exclusion zone)
    const nearWaikato =
      playerCar.x >= 3600 &&
      playerCar.x <= MAP_CONFIG.waikatoPortalStartX - 250 &&
      !this.isNearRoundabout(playerCar.x, playerCar.y);
    if (nearWaikato) {
      const desiredLocalWaikato = this.density === 'light' ? 10 : 32;
      let localWaikatoCount = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (v.currentStreetName === 'Waikato Expressway' && Math.abs(v.x - playerCar.x) < 2800) {
          localWaikatoCount++;
        }
      }
      while (localWaikatoCount < desiredLocalWaikato) {
        this.spawnLocalWaikatoVehicle(playerCar.x);
        localWaikatoCount++;
      }
    }

    // Keep 4x3 Hamilton streets populated when driving in Hamilton
    if (playerCar.x >= MAP_CONFIG.hamiltonStartX - 800 && playerCar.x <= MAP_CONFIG.hamiltonEndX + 800) {
      const desiredHam = this.density === 'light' ? 8 : 22;
      let hamCount = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const vx = this.vehicles[i].x;
        if (vx >= MAP_CONFIG.hamiltonStartX - 400 && vx <= MAP_CONFIG.hamiltonEndX + 400) {
          hamCount++;
        }
      }
      while (hamCount < desiredHam) {
        this.spawnLocalHamiltonVehicle();
        hamCount++;
      }
    }

    // Keep Taupo Highway populated north of the Roundabout exclusion zone
    const nearTaupoCorridor =
      playerCar.x >= MAP_CONFIG.roundaboutX - 1600 &&
      playerCar.x <= MAP_CONFIG.roundaboutX + 1600 &&
      playerCar.y <= MAP_CONFIG.roundaboutY - ROUNDABOUT_NO_TRAFFIC_RADIUS &&
      playerCar.y >= MAP_CONFIG.taupoTownY - 200;
    if (nearTaupoCorridor) {
      const desiredTaupo = this.density === 'light' ? 7 : 18;
      let taupoCount = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (
          v.currentStreetName === 'SH1 Thermal Explorer Hwy (Taupo)' &&
          Math.abs(v.y - playerCar.y) < 3000
        ) {
          taupoCount++;
        }
      }
      while (taupoCount < desiredTaupo) {
        this.spawnLocalTaupoVehicle(playerCar.y);
        taupoCount++;
      }
    }

    // Keep 3x3 Downtown Taupo streets populated when approaching or inside Taupo CBD
    const nearTaupoCity =
      playerCar.x >= 107600 &&
      playerCar.x <= 110000 &&
      playerCar.y <= MAP_CONFIG.taupoTownY + 450;
    if (nearTaupoCity) {
      const desiredTaupoCity = this.density === 'light' ? 8 : 20;
      let taupoCityCount = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (
          v.x >= 107800 &&
          v.x <= 109800 &&
          v.y <= MAP_CONFIG.taupoTownY + 120 &&
          v.y >= MAP_CONFIG.lakeTerraceY - 120
        ) {
          taupoCityCount++;
        }
      }
      while (taupoCityCount < desiredTaupoCity) {
        this.spawnLocalTaupoCityVehicle();
        taupoCityCount++;
      }
    }

    // Keep SH29 Tauranga Hwy populated east of the Roundabout exclusion zone
    const nearTaurangaHwy =
      playerCar.x >= MAP_CONFIG.roundaboutX + ROUNDABOUT_NO_TRAFFIC_RADIUS &&
      playerCar.x <= MAP_CONFIG.taurangaStartX - 200 &&
      Math.abs(playerCar.y - MAP_CONFIG.roundaboutY) < 1200;
    if (nearTaurangaHwy) {
      const desiredTrgHwy = this.density === 'light' ? 8 : 22;
      let trgHwyCount = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        const v = this.vehicles[i];
        if (v.currentStreetName === 'SH29 Tauranga Hwy' && Math.abs(v.x - playerCar.x) < 2800) {
          trgHwyCount++;
        }
      }
      while (trgHwyCount < desiredTrgHwy) {
        this.spawnLocalTaurangaHwyVehicle(playerCar.x);
        trgHwyCount++;
      }
    }

    // Keep 3x3 Downtown Tauranga populated when driving in Tauranga
    if (playerCar.x >= MAP_CONFIG.taurangaStartX - 1000) {
      const desiredTrgCity = this.density === 'light' ? 8 : 20;
      let trgCityCount = 0;
      for (let i = 0; i < this.vehicles.length; i++) {
        if (this.vehicles[i].x >= MAP_CONFIG.taurangaStartX - 400) {
          trgCityCount++;
        }
      }
      while (trgCityCount < desiredTrgCity) {
        this.spawnLocalTaurangaCityVehicle();
        trgCityCount++;
      }
    }

    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      this.updateSingleVehicle(v, dt, playerCar);

      // Despawn vehicles that stray out of map bounds or off terminated district boundaries
      const outOfBounds =
        v.x < -80 ||
        v.x > MAP_CONFIG.width + 80 ||
        v.y < MAP_CONFIG.minY - 80 ||
        v.y > MAP_CONFIG.height + 80;

      const isCBDStreetEW =
        v.currentStreetName === 'Customs St' ||
        v.currentStreetName === 'Victoria St' ||
        v.currentStreetName === 'Wellesley St';
      const pastCBDStreetEnd =
        (isCBDStreetEW && v.targetWaypoints.length === 0 && v.x > MAP_CONFIG.cbdWidth + 10) ||
        (v.currentStreetName === 'Karangahape Rd' && v.targetWaypoints.length === 0 && v.x > 2910);

      const isNewmarketStreet =
        v.currentStreetName === 'Khyber Pass Rd' ||
        v.currentStreetName === 'Remuera Rd' ||
        v.currentStreetName === 'Gillies Ave' ||
        v.currentStreetName === 'Broadway';
      const maxNewmarketY = v.currentStreetName === 'Gillies Ave' ? 3100 : 2310;
      const pastNewmarketBounds =
        isNewmarketStreet &&
        v.targetWaypoints.length === 0 &&
        (v.x < 4140 || v.x > 4965 || v.y < 1560 || v.y > maxNewmarketY);

      const isHamiltonStreet =
        v.currentStreetName === 'Tristram St' ||
        v.currentStreetName === 'Anglesea St' ||
        v.currentStreetName === 'Victoria St (Ham)' ||
        v.currentStreetName === 'Grey St' ||
        v.currentStreetName === 'London St' ||
        v.currentStreetName === 'Ward St' ||
        v.currentStreetName === 'Bridge St';
      const maxHamY = v.currentStreetName === 'Victoria St (Ham)' ? 3100 : 2400;
      const pastHamiltonBounds =
        isHamiltonStreet &&
        v.targetWaypoints.length === 0 &&
        (v.x < 105160 || v.x > 106780 || v.y < 1360 || v.y > maxHamY);

      const isTaurangaStreet =
        v.currentStreetName === 'Cameron Rd' ||
        v.currentStreetName === 'Willow St' ||
        v.currentStreetName === 'The Strand' ||
        v.currentStreetName === 'Spring St' ||
        v.currentStreetName === 'Wharf St' ||
        v.currentStreetName === 'Elizabeth St';
      const pastTaurangaBounds =
        isTaurangaStreet &&
        v.targetWaypoints.length === 0 &&
        (v.x < 118090 || v.x > 119260 || v.y < 1560 || v.y > 2640);

      const isTaupoStreet =
        v.currentStreetName === 'Lake Terrace' ||
        v.currentStreetName === 'Tuwharetoa St' ||
        v.currentStreetName === 'Spa Rd' ||
        v.currentStreetName === 'Titiraupenga St' ||
        v.currentStreetName === 'Tongariro St' ||
        v.currentStreetName === 'Ruapehu St';
      const tpMinX = v.currentStreetName === 'Lake Terrace' ? 108040 : 108260;
      const tpMaxX = v.currentStreetName === 'Lake Terrace' ? 109660 : 109440;
      const pastTaupoTownBounds =
        isTaupoStreet &&
        v.targetWaypoints.length === 0 &&
        (v.x < tpMinX ||
          v.x > tpMaxX ||
          v.y < MAP_CONFIG.lakeTerraceY - 80 ||
          v.y > MAP_CONFIG.taupoTownY + 90);

      const farOffWaikato =
        v.currentStreetName === 'Waikato Expressway' &&
        Math.abs(v.x - playerCar.x) > 3400 &&
        v.x > MAP_CONFIG.sh1EndX + 800 &&
        v.x < MAP_CONFIG.hamiltonStartX - 800;

      const farOffTaupoHwy =
        v.currentStreetName === 'SH1 Thermal Explorer Hwy (Taupo)' &&
        Math.abs(v.y - playerCar.y) > 3400 &&
        v.y < MAP_CONFIG.roundaboutY - 900 &&
        v.y > MAP_CONFIG.taupoTownY + 900;

      const farOffTaurangaHwy =
        v.currentStreetName === 'SH29 Tauranga Hwy' &&
        Math.abs(v.x - playerCar.x) > 3400 &&
        v.x > MAP_CONFIG.roundaboutX + 900 &&
        v.x < MAP_CONFIG.taurangaStartX - 900;

      const street = v.currentStreetName ?? '';
      const nearRoundaboutZone =
        this.isNearRoundabout(v.x, v.y) ||
        street.startsWith('Roundabout') ||
        street === 'Waikato Expy Approach' ||
        street === 'Waikato Expy Return Approach';

      if (
        outOfBounds ||
        nearRoundaboutZone ||
        pastCBDStreetEnd ||
        pastNewmarketBounds ||
        pastHamiltonBounds ||
        pastTaurangaBounds ||
        pastTaupoTownBounds ||
        farOffWaikato ||
        farOffTaupoHwy ||
        farOffTaurangaHwy
      ) {
        this.vehicles.splice(i, 1);
      }
    }

    // Post-step same-elevation capsule separation so AI cars never end up overlapping on top of other cars
    this.resolveAIOverlaps();
  }

  private updateSingleVehicle(v: Vehicle, dt: number, playerCar: Vehicle) {
    v.indicatorTimer += dt;
    let shouldStop = false;
    v.stoppedReason = '';

    // 0. Follow ramp waypoints if transitioning along an entry/exit ramp
    if (v.targetWaypoints.length > 0 && v.currentWaypointIndex < v.targetWaypoints.length) {
      const wp = v.targetWaypoints[v.currentWaypointIndex];
      const dx = wp.x - v.x;
      const dy = wp.y - v.y;
      const dist = Math.hypot(dx, dy);
      const wpHitDist = v.currentStreetName === 'SH1 Thermal Explorer Hwy (Taupo)' ? 36 : 22;
      if (dist < wpHitDist) {
        v.currentWaypointIndex++;
        if (v.currentWaypointIndex >= v.targetWaypoints.length) {
          // Completed ramp -> transition onto target corridor heading & speed
          if (v.currentStreetName === "SH1 K' Rd Entry Ramp") {
            v.angle = 0;
            v.targetSpeedKmH = 95;
            v.currentStreetName = 'SH1 Southern Expressway';
            v.elevation = 'lower';
          } else if (v.currentStreetName === "SH1 K' Rd Exit Ramp") {
            v.angle = Math.PI;
            v.targetSpeedKmH = 40;
            v.currentStreetName = 'Karangahape Rd';
            v.elevation = 'upper';
          } else if (v.currentStreetName === 'SH1 Newmarket Exit Ramp') {
            v.angle = -Math.PI / 2;
            v.x = 4212;
            v.targetSpeedKmH = 40;
            v.currentStreetName = 'Gillies Ave';
            v.elevation = 'upper';
          } else if (v.currentStreetName === 'SH1 Newmarket Entry Ramp') {
            v.angle = Math.PI;
            v.targetSpeedKmH = 95;
            v.currentStreetName = 'SH1 Southern Expressway';
            v.elevation = 'lower';
          } else if (v.currentStreetName === 'Waikato Expy Newmarket On-Ramp') {
            v.angle = 0;
            v.targetSpeedKmH = 110;
            v.currentStreetName = 'Waikato Expressway';
            v.elevation = 'lower';
          } else if (v.currentStreetName === 'Waikato Expy Newmarket Off-Ramp') {
            v.angle = Math.PI;
            v.y = 2226;
            v.targetSpeedKmH = 40;
            v.currentStreetName = 'Remuera Rd';
            v.elevation = 'upper';
          } else if (v.currentStreetName === 'Waikato Expy Hamilton Off-Ramp') {
            v.angle = 0;
            v.y = 2317;
            v.targetSpeedKmH = 50;
            v.currentStreetName = 'Bridge St';
            v.elevation = 'upper';
          } else if (v.currentStreetName === 'Waikato Expy Hamilton On-Ramp') {
            v.angle = Math.PI;
            v.targetSpeedKmH = 110;
            v.currentStreetName = 'Waikato Expressway';
            v.elevation = 'lower';
          } else if (v.currentStreetName === 'Waikato Expy Hamilton East On-Ramp') {
            v.angle = 0;
            v.targetSpeedKmH = 110;
            v.currentStreetName = 'Waikato Expressway';
            v.elevation = 'lower';
          } else if (v.currentStreetName === 'Waikato Expy Hamilton Westbound Entry Ramp') {
            v.angle = Math.PI;
            v.y = 2363;
            v.targetSpeedKmH = 50;
            v.currentStreetName = 'Bridge St';
            v.elevation = 'upper';
          } else if (v.currentStreetName === 'SH1 Thermal Explorer Hwy (Taupo)') {
            if (v.y <= MAP_CONFIG.taupoTownY + 120) {
              // Arrived North at Spa Rd & Tongariro St gateway -> head straight North onto Tongariro St or turn onto Spa Rd
              if (Math.random() < 0.52) {
                v.currentStreetName = 'Tongariro St';
                v.targetSpeedKmH = 50;
                v.angle = -Math.PI / 2;
                v.x = 108850 - 28;
                v.y = MAP_CONFIG.taupoTownY - 10;
              } else {
                const goWest = Math.random() < 0.5;
                v.currentStreetName = 'Spa Rd';
                v.targetSpeedKmH = 50;
                v.angle = goWest ? Math.PI : 0;
                v.y = goWest ? MAP_CONFIG.taupoTownY + 28 : MAP_CONFIG.taupoTownY - 28;
              }
              v.elevation = 'upper';
            }
          }
          v.targetWaypoints = [];
          v.currentWaypointIndex = 0;
        }
      } else {
        v.angle = Math.atan2(dy, dx);
      }
    } else if (
      v.currentStreetName === 'Karangahape Rd' &&
      Math.abs(v.angle) < 0.35 &&
      v.x >= 2860
    ) {
      // K' Rd Eastbound seamlessly feeds onto SH1 K' Rd Entry Ramp
      const entryRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'kroad_entry');
      if (entryRamp) {
        v.targetWaypoints = entryRamp.points.slice(1);
        v.currentWaypointIndex = 0;
        v.currentStreetName = entryRamp.name;
        v.targetSpeedKmH = entryRamp.speedLimitKmH;
        v.elevation = 'lower';
      }
    } else if (
      v.currentStreetName === 'Gillies Ave' &&
      Math.abs(v.angle - Math.PI / 2) < 0.35 &&
      v.y >= 2960
    ) {
      // Gillies Ave overbridge southbound lanes are RIGHT TURN ONLY onto SH1 City Centre Entry Ramp
      const entryRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'newmarket_entry');
      if (entryRamp) {
        v.targetWaypoints = entryRamp.points.slice(1);
        v.currentWaypointIndex = 0;
        v.currentStreetName = entryRamp.name;
        v.targetSpeedKmH = entryRamp.speedLimitKmH;
      }
    } else if (
      v.currentStreetName === 'Broadway' &&
      Math.abs(v.angle - Math.PI / 2) < 0.35 &&
      v.y >= 2255
    ) {
      // Broadway southbound feeds onto Waikato Expy Eastbound On-Ramp
      const entryRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'waikato_nm_entry');
      if (entryRamp) {
        v.targetWaypoints = entryRamp.points.slice(1);
        v.currentWaypointIndex = 0;
        v.currentStreetName = entryRamp.name;
        v.targetSpeedKmH = entryRamp.speedLimitKmH;
      }
    } else if (
      v.currentStreetName === 'Victoria St (Ham)' &&
      Math.abs(v.angle - Math.PI / 2) < 0.35 &&
      v.y >= 2960
    ) {
      // Victoria St (Ham) overbridge southbound feeds onto Waikato Expy Westbound On-Ramp
      const entryRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'waikato_ham_entry');
      if (entryRamp) {
        v.targetWaypoints = entryRamp.points.slice(1);
        v.currentWaypointIndex = 0;
        v.currentStreetName = entryRamp.name;
        v.targetSpeedKmH = entryRamp.speedLimitKmH;
      }
    } else if (
      v.currentStreetName === 'Grey St' &&
      Math.abs(v.angle - Math.PI / 2) < 0.35 &&
      v.y >= 2365
    ) {
      // Grey St southbound feeds smoothly onto Waikato Expy Hamilton East On-Ramp
      const entryRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'waikato_ham_eb_entry');
      if (entryRamp) {
        v.targetWaypoints = entryRamp.points.slice(1);
        v.currentWaypointIndex = 0;
        v.currentStreetName = entryRamp.name;
        v.targetSpeedKmH = entryRamp.speedLimitKmH;
      }
    } else if (
      v.currentStreetName === 'Waikato Expressway' &&
      Math.abs(v.angle) < 0.35 &&
      v.y < EXPRESSWAY_Y - 50 &&
      v.x >= 104340 &&
      v.x <= 104380 &&
      Math.random() < 0.08
    ) {
      // Some Eastbound outer-lane Waikato Expy vehicles exit into Hamilton via Bridge St
      const offRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'waikato_ham_exit');
      if (offRamp) {
        v.targetWaypoints = offRamp.points.slice(1);
        v.currentWaypointIndex = 0;
        v.currentStreetName = offRamp.name;
        v.targetSpeedKmH = offRamp.speedLimitKmH;
        v.elevation = 'upper';
      }
    } else if (
      v.currentStreetName === 'Waikato Expressway' &&
      Math.abs(v.angle - Math.PI) < 0.35 &&
      v.y > EXPRESSWAY_Y + 50 &&
      v.x >= 107480 &&
      v.x <= 107520 &&
      Math.random() < 0.08
    ) {
      // Some Westbound outer-lane Waikato Expy vehicles enter Hamilton via WB flyover into Bridge St
      const wbExitRamp = EXPRESSWAY_RAMPS.find((r) => r.id === 'waikato_ham_wb_exit');
      if (wbExitRamp) {
        v.targetWaypoints = wbExitRamp.points.slice(1);
        v.currentWaypointIndex = 0;
        v.currentStreetName = wbExitRamp.name;
        v.targetSpeedKmH = wbExitRamp.speedLimitKmH;
        v.elevation = 'upper';
      }
    } else if (v.currentStreetName === 'SH1 Southern Expressway' && v.x >= MAP_CONFIG.sh1EndX && Math.abs(v.angle) < 0.35) {
      // Seamless speed-up from 100 km/h SH1 to 110 km/h Waikato Expressway
      v.currentStreetName = 'Waikato Expressway';
      v.targetSpeedKmH = 110;
      v.y = v.y < EXPRESSWAY_Y - 56 ? EXPRESSWAY_Y - 74 : EXPRESSWAY_Y - 36;
    } else if (v.currentStreetName === 'Waikato Expressway' && v.x < MAP_CONFIG.sh1EndX && Math.abs(v.angle - Math.PI) < 0.35) {
      v.currentStreetName = 'SH1 Southern Expressway';
      v.targetSpeedKmH = 95;
    } else if (
      v.currentStreetName === 'SH29 Tauranga Hwy' &&
      v.x >= MAP_CONFIG.taurangaStartX - 30 &&
      Math.abs(v.angle) < 0.35
    ) {
      // Flow straight into 3x3 Downtown Tauranga along Wharf St
      v.currentStreetName = 'Wharf St';
      v.targetSpeedKmH = 40;
      v.y = 2100 - 28;
    } else if (
      v.currentStreetName === 'Tongariro St' &&
      v.y >= MAP_CONFIG.taupoTownY + 25 &&
      Math.abs(v.angle - Math.PI / 2) < 0.35
    ) {
      // Southbound Tongariro St feeds cleanly onto super-winding SH1 South towards Roundabout
      v.targetWaypoints = this.buildTaupoHwyLaneWaypoints(false, TAUPO_HIGHWAY_POINTS.length - 2);
      v.currentWaypointIndex = 0;
      v.currentStreetName = 'SH1 Thermal Explorer Hwy (Taupo)';
      v.targetSpeedKmH = 100;
      v.elevation = 'upper';
    }

    // Calculate heading direction ('N' | 'S' | 'E' | 'W')
    const heading = this.getHeading(v.angle);

    // 1. Check upcoming traffic lights along current path
    // Stop line is at distance 95 from intersection center
    for (const inter of this.lightController.intersections) {
      let distAlong = 0;
      let lateralDist = 0;

      if (heading === 'E') {
        distAlong = inter.x - v.x;
        lateralDist = Math.abs(inter.y - v.y);
      } else if (heading === 'W') {
        distAlong = v.x - inter.x;
        lateralDist = Math.abs(inter.y - v.y);
      } else if (heading === 'S') {
        distAlong = inter.y - v.y;
        lateralDist = Math.abs(inter.x - v.x);
      } else {
        // 'N'
        distAlong = v.y - inter.y;
        lateralDist = Math.abs(inter.x - v.x);
      }

      // Check if this intersection is in our road corridor and ahead of us
      const maxLateral = inter.northSouthStreet === 'Hobson St' && (heading === 'S' || heading === 'N') ? 105 : 85;
      if (lateralDist < maxLateral && distAlong > -40 && distAlong < 260) {
        // Front bumper distance to stop line
        const stopLinePos =
          inter.northSouthStreet === 'Hobson St' && (heading === 'E' || heading === 'W')
            ? 126
            : 110;
        const distToStopLine = distAlong - stopLinePos - v.length / 2;

        // If we are before the intersection box
        if (distAlong >= stopLinePos - 22) {
          const signal = this.lightController.getSignalForApproach(inter, heading);
          if (signal === 'red' || (signal === 'amber' && distToStopLine > 18)) {
            shouldStop = true;
            v.stoppedReason = `Stopped at Red light (${inter.name})`;

            if (distToStopLine <= 3) {
              // At or slightly past stop line: HARD STOP, zero creep!
              v.speedKmH = 0;
            } else {
              // Smooth deceleration towards stop line
              const approachTarget = Math.max(0, ((distToStopLine - 3) / 140) * v.targetSpeedKmH);
              if (v.speedKmH > approachTarget) {
                v.speedKmH = Math.max(approachTarget, v.speedKmH - 32 * dt);
              }
            }
            break;
          }
        }
      }
    }

    // 2. Check if a pedestrian is crossing in front of vehicle
    if (!shouldStop) {
      const pedCrossCheckDist = 48;
      const px = v.x + Math.cos(v.angle) * pedCrossCheckDist;
      const py = v.y + Math.sin(v.angle) * pedCrossCheckDist;
      if (this.pedManager.isPedestrianCrossingInZone(px, py, 40)) {
        shouldStop = true;
        v.stoppedReason = 'Yielding to pedestrian';
        v.speedKmH = Math.max(0, v.speedKmH - 36 * dt);
      }
    }

    // 3. Vector-oriented Vehicle Following & Crossing Avoidance (works on straight grids, switchbacks & ramps)
    if (!shouldStop) {
      const fx = Math.cos(v.angle);
      const fy = Math.sin(v.angle);
      const rx = -fy;
      const ry = fx;
      const allObstacles = [...this.vehicles, playerCar];
      for (const other of allObstacles) {
        if (other.id === v.id) continue;

        // Avoid false braking between vehicles on different elevation levels (CBD, Gillies Ave & flyover overbridges vs SH1/entry ramp below)
        if ((v.elevation ?? 'upper') !== (other.elevation ?? 'upper')) {
          continue;
        }
        const otherHeading = this.getHeading(other.angle);
        if (
          (v.x < MAP_CONFIG.cbdWidth ||
            Math.abs(v.x - 4230) < 120 ||
            Math.abs(v.x - 106220) < 120) &&
          Math.abs(v.y - EXPRESSWAY_Y) < 165 &&
          heading !== otherHeading
        ) {
          continue;
        }

        const dx = other.x - v.x;
        const dy = other.y - v.y;
        if (Math.abs(dx) > 160 || Math.abs(dy) > 160) continue;

        const along = dx * fx + dy * fy;
        const lateral = Math.abs(dx * rx + dy * ry);
        const headingDot = Math.cos(v.angle - other.angle);
        const crossSin = Math.abs(Math.sin(v.angle - other.angle));
        const maxLat =
          headingDot > 0.5
            ? (v.width + other.width) * 0.5 + 5
            : (v.width + other.width) * 0.5 + crossSin * (other.length * 0.42);

        if (along > -6 && along < 135 && lateral < maxLat) {
          const gap = along - (v.length + other.length) * 0.5;
          if (gap <= 10) {
            shouldStop = true;
            v.stoppedReason = 'Queuing behind vehicle';
            v.speedKmH = 0;
            break;
          } else if (gap < 82) {
            shouldStop = true;
            v.stoppedReason = 'Following vehicle';
            const leaderSpeed = other.speedKmH > 0 ? other.speedKmH : 0;
            const targetFollowSpeed = Math.min(
              leaderSpeed,
              Math.max(0, ((gap - 10) / 60) * v.targetSpeedKmH)
            );
            if (v.speedKmH > targetFollowSpeed) {
              v.speedKmH = Math.max(targetFollowSpeed, v.speedKmH - 32 * dt);
            }
            break;
          }
        }
      }
    }

    // Speed adjustment & braking
    if (shouldStop) {
      v.isBraking = true;
      if (v.speedKmH > 0) {
        v.speedKmH = Math.max(0, v.speedKmH - 30 * dt);
      }
    } else {
      v.isBraking = false;
      const speedCap = this.density === 'jam' ? Math.min(v.targetSpeedKmH, 22) : v.targetSpeedKmH;
      if (v.speedKmH < speedCap) {
        v.speedKmH = Math.min(speedCap, v.speedKmH + 12 * dt);
      } else if (v.speedKmH > speedCap) {
        v.speedKmH = Math.max(speedCap, v.speedKmH - 14 * dt);
      }
    }

    // Speed conversion: 1 km/h = 1000m / 3600s => scaled 2.5x to match player motion
    const speedPixelsPerSec = ((v.speedKmH * 1000) / 3600) * 5.5;
    v.vx = Math.cos(v.angle) * speedPixelsPerSec;
    v.vy = Math.sin(v.angle) * speedPixelsPerSec;

    v.x += v.vx * dt;
    v.y += v.vy * dt;
  }

  private getHeading(angle: number): 'N' | 'S' | 'E' | 'W' {
    let norm = angle % (Math.PI * 2);
    if (norm < 0) norm += Math.PI * 2;

    if (norm >= (7 * Math.PI) / 4 || norm < Math.PI / 4) return 'E';
    if (norm >= Math.PI / 4 && norm < (3 * Math.PI) / 4) return 'S';
    if (norm >= (3 * Math.PI) / 4 && norm < (5 * Math.PI) / 4) return 'W';
    return 'N';
  }

  /**
   * Populate jam grid across BOTH roads at every intersection, in BOTH directions
   */
  private populateJamGrid() {
    this.vehicles = [];
    const laneOffset = MAP_CONFIG.laneWidth * 0.7; // NZ left side

    // 1. All CBD East-West Streets (0..cbdWidth)
    EW_STREETS.forEach((ew) => {
      if (ew.name === 'Wellesley St') {
        for (let i = 0; i < 4; i++) {
          const x = 180 + (i / 4) * (MAP_CONFIG.cbdWidth - 360) + (Math.random() * 40 - 20);
          this.createVehicleAt(x, ew.y - 62, 0, ew.name, ew.speedLimit, 'bus');
        }
        for (let i = 0; i < 4; i++) {
          const x = 180 + (i / 4) * (MAP_CONFIG.cbdWidth - 360) + (Math.random() * 40 - 20);
          this.createVehicleAt(x, ew.y - 27, 0, ew.name, ew.speedLimit, 'sedan');
        }
        for (let i = 0; i < 4; i++) {
          const x = 180 + (i / 4) * (MAP_CONFIG.cbdWidth - 360) + (Math.random() * 40 - 20);
          this.createVehicleAt(x, ew.y + 27, Math.PI, ew.name, ew.speedLimit, 'sedan');
        }
        for (let i = 0; i < 4; i++) {
          const x = 180 + (i / 4) * (MAP_CONFIG.cbdWidth - 360) + (Math.random() * 40 - 20);
          this.createVehicleAt(x, ew.y + 62, Math.PI, ew.name, ew.speedLimit, 'bus');
        }
        return;
      }

      if (ew.name === 'Customs St') {
        const numCars = 6;
        for (let i = 0; i < numCars; i++) {
          const x = 140 + (i / numCars) * (MAP_CONFIG.cbdWidth - 280) + (Math.random() * 40 - 20);
          this.createVehicleAt(x, ew.y - 38, 0, ew.name, ew.speedLimit);
        }
        for (let i = 0; i < numCars; i++) {
          const x = 140 + (i / numCars) * (MAP_CONFIG.cbdWidth - 280) + (Math.random() * 40 - 20);
          this.createVehicleAt(x, ew.y + 38, 0, ew.name, ew.speedLimit);
        }
        return;
      }

      const numCarsEW = 7;
      for (let i = 0; i < numCarsEW; i++) {
        const x = 140 + (i / numCarsEW) * (MAP_CONFIG.cbdWidth - 280) + (Math.random() * 40 - 20);
        this.createVehicleAt(x, ew.y - laneOffset, 0, ew.name, ew.speedLimit);
      }
      for (let i = 0; i < numCarsEW; i++) {
        const x = 140 + (i / numCarsEW) * (MAP_CONFIG.cbdWidth - 280) + (Math.random() * 40 - 20);
        this.createVehicleAt(x, ew.y + laneOffset, Math.PI, ew.name, ew.speedLimit);
      }
    });

    // 2. All CBD North-South Streets
    NS_STREETS.forEach((ns) => {
      if (ns.name === 'Hobson St') {
        const hobsonLanes = [-80, -48, -16, 16, 48, 80];
        const carsPerLane = 3;
        hobsonLanes.forEach((laneX, idx) => {
          for (let i = 0; i < carsPerLane; i++) {
            const y = 150 + (i / carsPerLane) * (MAP_CONFIG.height - 300) + (Math.random() * 40 - 20);
            const preferred = idx === 5 && Math.random() < 0.5 ? 'bus' : undefined;
            this.createVehicleAt(ns.x + laneX, y, Math.PI / 2, ns.name, 30, preferred);
          }
        });
        return;
      }

      const yMax = MAP_CONFIG.height - 150;
      const numCarsNS = 7;

      for (let i = 0; i < numCarsNS; i++) {
        const y = 150 + (i / numCarsNS) * (yMax - 150) + (Math.random() * 40 - 20);
        this.createVehicleAt(ns.x + laneOffset, y, Math.PI / 2, ns.name, ns.speedLimit);
      }

      for (let i = 0; i < numCarsNS; i++) {
        const y = 150 + (i / numCarsNS) * (yMax - 150) + (Math.random() * 40 - 20);
        this.createVehicleAt(ns.x - laneOffset, y, -Math.PI / 2, ns.name, ns.speedLimit);
      }
    });

    // 3. 8-Lane SH1 Southern Expressway (0..5600) + 4-Lane Waikato Expressway (5600..108200 @ 110 km/h)
    const expyEastLanes = [-124, -92, -60, -28];
    const expyWestLanes = [28, 60, 92, 124];
    expyEastLanes.forEach((dy) => {
      for (let i = 0; i < 6; i++) {
        const x = 180 + (i / 6) * (MAP_CONFIG.sh1EndX - 360) + (Math.random() * 80 - 40);
        this.createVehicleAt(x, EXPRESSWAY_Y + dy, 0, 'SH1 Southern Expressway', 95);
      }
    });
    expyWestLanes.forEach((dy) => {
      for (let i = 0; i < 6; i++) {
        const x = 180 + (i / 6) * (MAP_CONFIG.sh1EndX - 360) + (Math.random() * 80 - 40);
        this.createVehicleAt(x, EXPRESSWAY_Y + dy, Math.PI, 'SH1 Southern Expressway', 95);
      }
    });

    const waikatoEastLanes = [-74, -36];
    const waikatoWestLanes = [36, 74];
    waikatoEastLanes.forEach((dy) => {
      for (let i = 0; i < 16; i++) {
        const x =
          MAP_CONFIG.sh1EndX +
          240 +
          (i / 16) * (MAP_CONFIG.waikatoPortalStartX - MAP_CONFIG.sh1EndX - 400) +
          (Math.random() * 120 - 60);
        this.createVehicleAt(x, EXPRESSWAY_Y + dy, 0, 'Waikato Expressway', 110);
      }
    });
    waikatoWestLanes.forEach((dy) => {
      for (let i = 0; i < 16; i++) {
        const x =
          MAP_CONFIG.sh1EndX +
          240 +
          (i / 16) * (MAP_CONFIG.waikatoPortalStartX - MAP_CONFIG.sh1EndX - 400) +
          (Math.random() * 120 - 60);
        this.createVehicleAt(x, EXPRESSWAY_Y + dy, Math.PI, 'Waikato Expressway', 110);
      }
    });

    // 4. Newmarket 2x2 Grid Streets
    NEWMARKET_EW_STREETS.forEach((ew) => {
      for (let i = 0; i < 3; i++) {
        const x = 4200 + (i / 3) * 680;
        this.createVehicleAt(x, ew.y - laneOffset, 0, ew.name, ew.speedLimit);
        this.createVehicleAt(x, ew.y + laneOffset, Math.PI, ew.name, ew.speedLimit);
      }
    });
    NEWMARKET_NS_STREETS.forEach((ns) => {
      if (ns.name === 'Gillies Ave') {
        // Both Southbound lanes continue over the SH1 overbridge towards RIGHT TURN ONLY on-ramp
        for (let i = 0; i < 4; i++) {
          const y = 1620 + (i / 4) * 1260;
          this.createVehicleAt(ns.x + 18, y, Math.PI / 2, ns.name, ns.speedLimit);
          this.createVehicleAt(ns.x + 58, y + 60, Math.PI / 2, ns.name, ns.speedLimit);
        }
        // Northbound traffic begins at the off-ramp T-intersection (y <= 2480)
        for (let i = 0; i < 3; i++) {
          const y = 1620 + (i / 3) * 820;
          this.createVehicleAt(ns.x - laneOffset, y, -Math.PI / 2, ns.name, ns.speedLimit);
        }
        return;
      }
      for (let i = 0; i < 3; i++) {
        const y = 1620 + (i / 3) * 580;
        this.createVehicleAt(ns.x + laneOffset, y, Math.PI / 2, ns.name, ns.speedLimit);
        this.createVehicleAt(ns.x - laneOffset, y, -Math.PI / 2, ns.name, ns.speedLimit);
      }
    });

    // 5. Hamilton 4x3 Grid Streets (mainly 2-lane)
    HAMILTON_EW_STREETS.forEach((ew) => {
      for (let i = 0; i < 3; i++) {
        const x = 105300 + (i / 3) * 1350;
        this.createVehicleAt(x, ew.y - 23, 0, ew.name, ew.speedLimit);
        this.createVehicleAt(x, ew.y + 23, Math.PI, ew.name, ew.speedLimit);
      }
    });
    HAMILTON_NS_STREETS.forEach((ns) => {
      const off = ns.laneCount === 2 ? 23 : laneOffset;
      const ySpan = ns.name === 'Victoria St (Ham)' ? 1400 : 880;
      for (let i = 0; i < 3; i++) {
        const y = 1460 + (i / 3) * ySpan;
        this.createVehicleAt(ns.x + off, y, Math.PI / 2, ns.name, ns.speedLimit);
        this.createVehicleAt(ns.x - off, y, -Math.PI / 2, ns.name, ns.speedLimit);
      }
    });

    // 6. SH1 Thermal Explorer Hwy (Super-Winding 45s to Taupo @ 100 km/h) + 3x3 Downtown Taupo Streets
    const maxTpIdx = TAUPO_HIGHWAY_POINTS.length - 1;
    for (let i = 0; i < 8; i++) {
      const idxN = Math.max(2, Math.min(maxTpIdx - 3, Math.round(6 + (i / 8) * (maxTpIdx - 14))));
      const idxS = Math.max(3, Math.min(maxTpIdx - 2, idxN + 4));
      this.spawnTaupoHwyVehicleAtIdx(idxN, true);
      this.spawnTaupoHwyVehicleAtIdx(idxS, false);
    }
    TAUPO_EW_STREETS.forEach((ew) => {
      const isLakeTerrace = ew.name === 'Lake Terrace';
      const xStart = isLakeTerrace ? 108140 : 108340;
      const xSpan = isLakeTerrace ? 1360 : 980;
      for (let i = 0; i < 3; i++) {
        const x = xStart + (i / 3) * xSpan;
        this.createVehicleAt(x, ew.y - 25, 0, ew.name, ew.speedLimit);
        this.createVehicleAt(x, ew.y + 25, Math.PI, ew.name, ew.speedLimit);
      }
    });
    TAUPO_NS_STREETS.forEach((ns) => {
      const off = ns.laneCount === 2 ? 25 : laneOffset;
      for (let i = 0; i < 3; i++) {
        const y = MAP_CONFIG.lakeTerraceY + 80 + (i / 3) * 780;
        this.createVehicleAt(ns.x + off, y, Math.PI / 2, ns.name, ns.speedLimit);
        this.createVehicleAt(ns.x - off, y, -Math.PI / 2, ns.name, ns.speedLimit);
      }
    });

    // 7. SH29 Tauranga Hwy (100 km/h, 1 min) east of roundabout exclusion + 3x3 Downtown Tauranga Streets
    for (let i = 0; i < 5; i++) {
      const x =
        MAP_CONFIG.roundaboutX +
        ROUNDABOUT_NO_TRAFFIC_RADIUS +
        200 +
        (i / 5) * (MAP_CONFIG.taurangaStartX - MAP_CONFIG.roundaboutX - ROUNDABOUT_NO_TRAFFIC_RADIUS - 500);
      this.createVehicleAt(x, MAP_CONFIG.roundaboutY - 28, 0, 'SH29 Tauranga Hwy', 100);
      this.createVehicleAt(x, MAP_CONFIG.roundaboutY + 28, Math.PI, 'SH29 Tauranga Hwy', 100);
    }
    TAURANGA_EW_STREETS.forEach((ew) => {
      for (let i = 0; i < 3; i++) {
        const x = 118240 + (i / 3) * 860;
        this.createVehicleAt(x, ew.y - 25, 0, ew.name, ew.speedLimit);
        this.createVehicleAt(x, ew.y + 25, Math.PI, ew.name, ew.speedLimit);
      }
    });
    TAURANGA_NS_STREETS.forEach((ns) => {
      const off = ns.laneCount === 2 ? 25 : laneOffset;
      for (let i = 0; i < 3; i++) {
        const y = 1660 + (i / 3) * 840;
        this.createVehicleAt(ns.x + off, y, Math.PI / 2, ns.name, ns.speedLimit);
        this.createVehicleAt(ns.x - off, y, -Math.PI / 2, ns.name, ns.speedLimit);
      }
    });
  }

  private buildTaupoHwyLaneWaypoints(goingNorth: boolean, startIdx: number): { x: number; y: number }[] {
    const pts = TAUPO_HIGHWAY_POINTS;
    const out: { x: number; y: number }[] = [];
    if (goingNorth) {
      for (let i = Math.max(0, startIdx); i < pts.length; i++) {
        const p = pts[i];
        out.push({ x: p.x + 28 * p.ty, y: p.y - 28 * p.tx });
      }
    } else {
      for (let i = Math.min(pts.length - 1, startIdx); i >= 0; i--) {
        const p = pts[i];
        out.push({ x: p.x - 28 * p.ty, y: p.y + 28 * p.tx });
      }
    }
    return out;
  }

  private spawnTaupoHwyVehicleAtIdx(idx: number, goingNorth: boolean) {
    const pts = TAUPO_HIGHWAY_POINTS;
    const safeIdx = Math.max(1, Math.min(pts.length - 2, idx));
    const p = pts[safeIdx];
    const x = goingNorth ? p.x + 28 * p.ty : p.x - 28 * p.ty;
    const y = goingNorth ? p.y - 28 * p.tx : p.y + 28 * p.tx;
    if (this.isNearRoundabout(x, y)) return;
    const angle = goingNorth ? p.angle : p.angle + Math.PI;
    const spawned = this.createVehicleAt(x, y, angle, 'SH1 Thermal Explorer Hwy (Taupo)', 100);
    if (!spawned) return;
    spawned.targetWaypoints = this.buildTaupoHwyLaneWaypoints(
      goingNorth,
      goingNorth ? safeIdx + 1 : safeIdx - 1
    );
    spawned.currentWaypointIndex = 0;
  }

  private getCapsuleCenters(v: { x: number; y: number; angle: number; length: number; width: number }) {
    const fx = Math.cos(v.angle);
    const fy = Math.sin(v.angle);
    const r = v.width * 0.46;
    const offsets =
      v.length >= 65
        ? [-v.length * 0.31, 0, v.length * 0.31]
        : [-v.length * 0.26, v.length * 0.26];
    return {
      r,
      pts: offsets.map((o) => ({ x: v.x + fx * o, y: v.y + fy * o })),
    };
  }

  private resolveAIOverlaps() {
    const n = this.vehicles.length;
    for (let i = 0; i < n; i++) {
      const a = this.vehicles[i];
      const elevA = a.elevation ?? 'upper';
      const capA = this.getCapsuleCenters(a);

      for (let j = i + 1; j < n; j++) {
        const b = this.vehicles[j];
        if (Math.abs(a.x - b.x) > 105 || Math.abs(a.y - b.y) > 105) continue;
        if (elevA !== (b.elevation ?? 'upper')) continue;

        const capB = this.getCapsuleCenters(b);
        const minDist = capA.r + capB.r + 3;
        const minDistSq = minDist * minDist;

        let deepestOverlap = 0;
        let sepNx = 0;
        let sepNy = 0;

        for (let ci = 0; ci < capA.pts.length; ci++) {
          const pa = capA.pts[ci];
          for (let cj = 0; cj < capB.pts.length; cj++) {
            const pb = capB.pts[cj];
            const dx = pb.x - pa.x;
            const dy = pb.y - pa.y;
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
                  sepNx = -Math.cos(a.angle);
                  sepNy = -Math.sin(a.angle);
                }
              }
            }
          }
        }

        if (deepestOverlap > 0) {
          // Determine which vehicle is behind along its travel direction
          const aBehind = (b.x - a.x) * Math.cos(a.angle) + (b.y - a.y) * Math.sin(a.angle) >= 0;
          const bBehind = (a.x - b.x) * Math.cos(b.angle) + (a.y - b.y) * Math.sin(b.angle) >= 0;
          if (aBehind && !bBehind) {
            a.x -= sepNx * deepestOverlap;
            a.y -= sepNy * deepestOverlap;
            a.speedKmH = 0;
            a.isBraking = true;
          } else if (bBehind && !aBehind) {
            b.x += sepNx * deepestOverlap;
            b.y += sepNy * deepestOverlap;
            b.speedKmH = 0;
            b.isBraking = true;
          } else {
            a.x -= sepNx * deepestOverlap * 0.5;
            a.y -= sepNy * deepestOverlap * 0.5;
            b.x += sepNx * deepestOverlap * 0.5;
            b.y += sepNy * deepestOverlap * 0.5;
            a.speedKmH = Math.min(a.speedKmH, 10);
            b.speedKmH = Math.min(b.speedKmH, 10);
          }
        }
      }
    }
  }

  private hasSpawnOverlap(
    x: number,
    y: number,
    angle: number,
    length: number,
    width: number,
    elevation: 'lower' | 'upper'
  ): boolean {
    const fx = Math.cos(angle);
    const fy = Math.sin(angle);
    const checkOther = (other: Vehicle | null) => {
      if (!other) return false;
      if ((other.elevation ?? 'upper') !== elevation) return false;
      const dx = other.x - x;
      const dy = other.y - y;
      if (Math.abs(dx) > 140 || Math.abs(dy) > 140) return false;
      const dist = Math.hypot(dx, dy);
      if (dist < 34) return true;

      const along = Math.abs(dx * fx + dy * fy);
      const lateral = Math.abs(-dx * fy + dy * fx);
      if (along < (length + other.length) * 0.5 + 24 && lateral < (width + other.width) * 0.5 + 8) {
        return true;
      }
      const ofx = Math.cos(other.angle);
      const ofy = Math.sin(other.angle);
      const oAlong = Math.abs(dx * ofx + dy * ofy);
      const oLateral = Math.abs(-dx * ofy + dy * ofx);
      return (
        oAlong < (length + other.length) * 0.5 + 24 &&
        oLateral < (width + other.width) * 0.5 + 8
      );
    };

    if (checkOther(this.lastPlayerCar)) return true;
    for (let i = 0; i < this.vehicles.length; i++) {
      if (checkOther(this.vehicles[i])) return true;
    }
    return false;
  }

  private createVehicleAt(
    x: number,
    y: number,
    angle: number,
    streetName: string,
    speedLimit: number,
    preferredType?: Vehicle['type']
  ): Vehicle | null {
    if (
      this.isNearRoundabout(x, y) ||
      streetName.startsWith('Roundabout') ||
      streetName === 'Waikato Expy Approach' ||
      streetName === 'Waikato Expy Return Approach'
    ) {
      return null;
    }

    const roll = Math.random();
    let type: Vehicle['type'] = preferredType || 'sedan';
    let length = 46;
    let width = 22;
    let color = CAR_COLORS[Math.floor(Math.random() * CAR_COLORS.length)];

    if (!preferredType) {
      if (roll < 0.22) {
        type = 'bus'; // Auckland AT Metro Bus
      } else if (roll < 0.42) {
        type = 'suv';
      } else if (roll < 0.6) {
        type = 'hatchback';
      } else if (roll < 0.72) {
        type = 'taxi';
      }
    }

    if (type === 'bus') {
      length = 78;
      width = 25;
      color = '#dc2626'; // AT Metro Red
    } else if (type === 'suv') {
      length = 48;
      width = 24;
    } else if (type === 'hatchback') {
      length = 40;
      width = 21;
    } else if (type === 'taxi') {
      length = 45;
      width = 22;
      color = '#facc15'; // Yellow cab
    }

    const elevation: 'lower' | 'upper' =
      streetName === 'SH1 Southern Expressway' ||
      streetName === 'Waikato Expressway' ||
      streetName === "SH1 K' Rd Entry Ramp" ||
      streetName === 'Waikato Expy Newmarket On-Ramp'
        ? 'lower'
        : 'upper';

    if (this.hasSpawnOverlap(x, y, angle, length, width, elevation)) {
      return null;
    }

    const isExpressway =
      streetName === 'SH1 Southern Expressway' ||
      streetName === 'Waikato Expressway' ||
      streetName === 'SH1 Thermal Explorer Hwy (Taupo)' ||
      streetName === 'SH29 Tauranga Hwy';
    const initialSpeed =
      this.density === 'jam'
        ? Math.min(speedLimit, 20)
        : isExpressway
        ? speedLimit
        : Math.min(speedLimit, 26);

    const vehicle: Vehicle = {
      id: `ai_${this.idCounter++}`,
      isPlayer: false,
      x,
      y,
      vx: 0,
      vy: 0,
      angle,
      speedKmH: initialSpeed,
      targetSpeedKmH: speedLimit,
      steerAngle: 0,
      length,
      width,
      color,
      type,
      indicators: 'off',
      indicatorTimer: 0,
      isBraking: false,
      targetWaypoints: [],
      currentWaypointIndex: 0,
      currentStreetName: streetName,
      elevation,
    };
    this.vehicles.push(vehicle);
    return vehicle;
  }

  private spawnLocalWaikatoVehicle(playerX: number) {
    const goingEast = Math.random() < 0.5;
    const dy = goingEast
      ? Math.random() < 0.5
        ? -74
        : -36
      : Math.random() < 0.5
      ? 36
      : 74;
    // Spawn ahead or behind player within Waikato Expressway limits, strictly west of Roundabout zone
    const offset = goingEast
      ? -1500 + Math.random() * 3400
      : -1200 + Math.random() * 3600;
    const x = Math.max(
      MAP_CONFIG.sh1EndX + 120,
      Math.min(MAP_CONFIG.waikatoPortalStartX - 280, playerX + offset)
    );
    this.createVehicleAt(
      x,
      EXPRESSWAY_Y + dy,
      goingEast ? 0 : Math.PI,
      'Waikato Expressway',
      110
    );
  }

  private spawnLocalTaupoVehicle(playerY: number) {
    const goingNorth = Math.random() < 0.5;
    const offset = -1800 + Math.random() * 3600;
    const targetY = Math.max(
      MAP_CONFIG.taupoTownY + 200,
      Math.min(MAP_CONFIG.roundaboutY - ROUNDABOUT_NO_TRAFFIC_RADIUS - 120, playerY + offset)
    );
    // Find nearest point index along TAUPO_HIGHWAY_POINTS
    let bestIdx = 2;
    let bestDy = 999999;
    for (let i = 2; i < TAUPO_HIGHWAY_POINTS.length - 2; i++) {
      const d = Math.abs(TAUPO_HIGHWAY_POINTS[i].y - targetY);
      if (d < bestDy) {
        bestDy = d;
        bestIdx = i;
      }
    }
    this.spawnTaupoHwyVehicleAtIdx(bestIdx, goingNorth);
  }

  private spawnLocalTaupoCityVehicle() {
    const laneOffset = MAP_CONFIG.laneWidth * 0.7;
    if (Math.random() < 0.5) {
      const ew = TAUPO_EW_STREETS[Math.floor(Math.random() * TAUPO_EW_STREETS.length)];
      const goingEast = Math.random() < 0.5;
      const minX = ew.name === 'Lake Terrace' ? 108090 : 108310;
      const maxX = ew.name === 'Lake Terrace' ? 109600 : 109390;
      const x = goingEast
        ? minX + Math.random() * 520
        : maxX - Math.random() * 520;
      const y = goingEast ? ew.y - 25 : ew.y + 25;
      this.createVehicleAt(x, y, goingEast ? 0 : Math.PI, ew.name, ew.speedLimit);
    } else {
      const ns = TAUPO_NS_STREETS[Math.floor(Math.random() * TAUPO_NS_STREETS.length)];
      const off = ns.laneCount === 2 ? 25 : laneOffset;
      const goingSouth = Math.random() < 0.5;
      const x = goingSouth ? ns.x + off : ns.x - off;
      const y = goingSouth
        ? MAP_CONFIG.lakeTerraceY + 20 + Math.random() * 620
        : MAP_CONFIG.taupoTownY - 20 - Math.random() * 620;
      this.createVehicleAt(x, y, goingSouth ? Math.PI / 2 : -Math.PI / 2, ns.name, ns.speedLimit);
    }
  }

  private spawnLocalTaurangaHwyVehicle(playerX: number) {
    const goingEast = Math.random() < 0.5;
    const offset = -1600 + Math.random() * 3200;
    const x = Math.max(
      MAP_CONFIG.roundaboutX + ROUNDABOUT_NO_TRAFFIC_RADIUS + 120,
      Math.min(MAP_CONFIG.taurangaStartX - 160, playerX + offset)
    );
    const y = goingEast ? MAP_CONFIG.roundaboutY - 28 : MAP_CONFIG.roundaboutY + 28;
    this.createVehicleAt(x, y, goingEast ? 0 : Math.PI, 'SH29 Tauranga Hwy', 100);
  }

  private spawnLocalTaurangaCityVehicle() {
    const laneOffset = MAP_CONFIG.laneWidth * 0.7;
    if (Math.random() < 0.5) {
      const ew = TAURANGA_EW_STREETS[Math.floor(Math.random() * TAURANGA_EW_STREETS.length)];
      const goingEast = Math.random() < 0.5;
      const x = goingEast ? 118130 + Math.random() * 650 : 119210 - Math.random() * 650;
      const y = goingEast ? ew.y - 25 : ew.y + 25;
      this.createVehicleAt(x, y, goingEast ? 0 : Math.PI, ew.name, ew.speedLimit);
    } else {
      const ns = TAURANGA_NS_STREETS[Math.floor(Math.random() * TAURANGA_NS_STREETS.length)];
      const off = ns.laneCount === 2 ? 25 : laneOffset;
      const goingSouth = Math.random() < 0.5;
      const x = goingSouth ? ns.x + off : ns.x - off;
      const y = goingSouth ? 1600 + Math.random() * 650 : 2580 - Math.random() * 650;
      this.createVehicleAt(x, y, goingSouth ? Math.PI / 2 : -Math.PI / 2, ns.name, ns.speedLimit);
    }
  }

  private spawnLocalHamiltonVehicle() {
    const laneOffset = MAP_CONFIG.laneWidth * 0.7;
    if (Math.random() < 0.5) {
      const ew = HAMILTON_EW_STREETS[Math.floor(Math.random() * HAMILTON_EW_STREETS.length)];
      const goingEast = Math.random() < 0.5;
      const x = goingEast ? 105200 + Math.random() * 1100 : 106730 - Math.random() * 1100;
      const y = goingEast ? ew.y - 23 : ew.y + 23;
      this.createVehicleAt(x, y, goingEast ? 0 : Math.PI, ew.name, ew.speedLimit);
    } else {
      const ns = HAMILTON_NS_STREETS[Math.floor(Math.random() * HAMILTON_NS_STREETS.length)];
      const off = ns.laneCount === 2 ? 23 : laneOffset;
      const goingSouth = Math.random() < 0.5;
      const x = goingSouth ? ns.x + off : ns.x - off;
      const y = goingSouth
        ? 1400 + Math.random() * 700
        : (ns.name === 'Victoria St (Ham)' ? 2900 : 2350) - Math.random() * 700;
      this.createVehicleAt(x, y, goingSouth ? Math.PI / 2 : -Math.PI / 2, ns.name, ns.speedLimit);
    }
  }

  private spawnAIVehicle(playerCar?: Vehicle) {
    const laneOffset = MAP_CONFIG.laneWidth * 0.7; // Left side of road in NZ!
    const fullSpread = this.density === 'jam';

    const zoneRoll = Math.random();

    // 1. 22% Spawn on 8-lane SH1 Southern Expressway (x = 0..5600) or Waikato Expressway (110 km/h)
    if (zoneRoll < 0.22) {
      if (playerCar && playerCar.x > 4600 && playerCar.x < MAP_CONFIG.waikatoPortalEndX && Math.random() < 0.65) {
        this.spawnLocalWaikatoVehicle(playerCar.x);
        return;
      }
      const goingEast = Math.random() < 0.5;
      const lanes = goingEast ? [-124, -92, -60, -28] : [28, 60, 92, 124];
      const dy = lanes[Math.floor(Math.random() * lanes.length)];
      const x = goingEast
        ? fullSpread
          ? 80 + Math.random() * (MAP_CONFIG.sh1EndX - 160)
          : 20 + Math.random() * 200
        : fullSpread
        ? 80 + Math.random() * (MAP_CONFIG.sh1EndX - 160)
        : MAP_CONFIG.sh1EndX - 220 + Math.random() * 200;
      this.createVehicleAt(x, EXPRESSWAY_Y + dy, goingEast ? 0 : Math.PI, 'SH1 Southern Expressway', 95);
      return;
    }

    // 1b. 10% Spawn in 4x3 Hamilton (mainly 2-lane streets)
    if (zoneRoll < 0.32) {
      this.spawnLocalHamiltonVehicle();
      return;
    }

    // 1c. 8% Spawn in Taupo / Tauranga corridors
    if (zoneRoll < 0.4) {
      if (Math.random() < 0.5) {
        this.spawnLocalTaupoVehicle(playerCar?.y ?? MAP_CONFIG.taupoTownY);
      } else {
        this.spawnLocalTaurangaCityVehicle();
      }
      return;
    }

    // 2. 8% Spawn on Expressway Entry/Exit Ramps (K' Rd <-> SH1 <-> Newmarket <-> Waikato Expy <-> Hamilton)
    if (zoneRoll < 0.44) {
      const ramp = EXPRESSWAY_RAMPS[Math.floor(Math.random() * EXPRESSWAY_RAMPS.length)];
      const maxStart = Math.max(0, ramp.points.length - 2);
      const startIdx = Math.floor(Math.random() * (maxStart + 1));
      const p0 = ramp.points[startIdx];
      const p1 = ramp.points[Math.min(ramp.points.length - 1, startIdx + 1)];
      const angle = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const spawned = this.createVehicleAt(p0.x, p0.y, angle, ramp.name, ramp.speedLimitKmH);
      if (spawned) {
        spawned.targetWaypoints = ramp.points.slice(startIdx + 1);
        spawned.currentWaypointIndex = 0;
      }
      return;
    }

    // 3. 16% Spawn inside Newmarket 2x2 Grid
    if (zoneRoll < 0.6) {
      if (Math.random() < 0.5) {
        const ew = NEWMARKET_EW_STREETS[Math.floor(Math.random() * NEWMARKET_EW_STREETS.length)];
        const goingEast = Math.random() < 0.5;
        const x = goingEast ? 4180 + Math.random() * 140 : 4920 - Math.random() * 140;
        const y = goingEast ? ew.y - laneOffset : ew.y + laneOffset;
        this.createVehicleAt(x, y, goingEast ? 0 : Math.PI, ew.name, ew.speedLimit);
      } else {
        const ns = NEWMARKET_NS_STREETS[Math.floor(Math.random() * NEWMARKET_NS_STREETS.length)];
        const goingSouth = Math.random() < 0.5;
        if (ns.name === 'Gillies Ave') {
          if (goingSouth) {
            const laneDx = Math.random() < 0.5 ? 18 : 58;
            const y = fullSpread ? 1600 + Math.random() * 1300 : 1600 + Math.random() * 140;
            this.createVehicleAt(ns.x + laneDx, y, Math.PI / 2, ns.name, ns.speedLimit);
          } else {
            const y = fullSpread ? 1600 + Math.random() * 860 : 2350 + Math.random() * 120;
            this.createVehicleAt(ns.x - laneOffset, y, -Math.PI / 2, ns.name, ns.speedLimit);
          }
          return;
        }
        const x = goingSouth ? ns.x + laneOffset : ns.x - laneOffset;
        const y = goingSouth ? 1600 + Math.random() * 140 : 2250 - Math.random() * 140;
        this.createVehicleAt(x, y, goingSouth ? Math.PI / 2 : -Math.PI / 2, ns.name, ns.speedLimit);
      }
      return;
    }

    // 4. 44% Spawn on Auckland CBD Grid
    const isEW = Math.random() < 0.5;
    let x = 0;
    let y = 0;
    let angle = 0;
    let streetName = '';
    let speedLimit = 40;
    let preferredType: Vehicle['type'] | undefined;

    if (isEW) {
      const ew = EW_STREETS[Math.floor(Math.random() * EW_STREETS.length)];
      streetName = ew.name;
      speedLimit = ew.speedLimit;
      const goingEast = Math.random() < 0.5;

      if (ew.name === 'Customs St') {
        angle = 0;
        x = fullSpread ? 60 + Math.random() * (MAP_CONFIG.cbdWidth - 120) : 10 + Math.random() * 140;
        y = Math.random() < 0.5 ? ew.y - 38 : ew.y + 38;
        this.createVehicleAt(x, y, angle, streetName, speedLimit, preferredType);
        return;
      }

      if (ew.name === 'Wellesley St') {
        const isBus = Math.random() < 0.45;
        preferredType = isBus ? 'bus' : undefined;
        if (goingEast) {
          x = fullSpread ? 60 + Math.random() * (MAP_CONFIG.cbdWidth - 120) : 10 + Math.random() * 140;
          y = isBus ? ew.y - 62 : ew.y - 27;
          angle = 0;
        } else {
          x = fullSpread
            ? 60 + Math.random() * (MAP_CONFIG.cbdWidth - 120)
            : MAP_CONFIG.cbdWidth - 150 + Math.random() * 120;
          y = isBus ? ew.y + 62 : ew.y + 27;
          angle = Math.PI;
        }
      } else {
        if (goingEast) {
          x = fullSpread ? 60 + Math.random() * (MAP_CONFIG.cbdWidth - 120) : 10 + Math.random() * 140;
          y = ew.y - laneOffset;
          angle = 0;
        } else {
          x = fullSpread
            ? 60 + Math.random() * (MAP_CONFIG.cbdWidth - 120)
            : MAP_CONFIG.cbdWidth - 150 + Math.random() * 120;
          y = ew.y + laneOffset;
          angle = Math.PI;
        }
      }
    } else {
      const ns = NS_STREETS[Math.floor(Math.random() * NS_STREETS.length)];
      streetName = ns.name;
      speedLimit = ns.speedLimit;

      if (ns.name === 'Hobson St') {
        angle = Math.PI / 2;
        const hobsonLanes = [-80, -48, -16, 16, 48, 80];
        const laneOffsetX = hobsonLanes[Math.floor(Math.random() * hobsonLanes.length)];
        preferredType = laneOffsetX === 80 && Math.random() < 0.4 ? 'bus' : undefined;
        x = ns.x + laneOffsetX;
        y = fullSpread ? 60 + Math.random() * (MAP_CONFIG.height - 120) : 10 + Math.random() * 140;
        this.createVehicleAt(x, y, angle, streetName, 30, preferredType);
        return;
      }

      const goingSouth = Math.random() < 0.5;
      const yMax = MAP_CONFIG.height - 150;

      if (goingSouth) {
        x = ns.x + laneOffset;
        y = fullSpread ? 60 + Math.random() * (yMax - 60) : 10 + Math.random() * 140;
        angle = Math.PI / 2;
      } else {
        x = ns.x - laneOffset;
        y = fullSpread ? 60 + Math.random() * (yMax - 60) : MAP_CONFIG.height - 150 + Math.random() * 140;
        angle = -Math.PI / 2;
      }
    }

    this.createVehicleAt(x, y, angle, streetName, speedLimit, preferredType);
  }
}
