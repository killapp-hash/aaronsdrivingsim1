/**
 * Types and interfaces for Auckland CBD Urban Driving Simulator
 */

export type WeatherType = 'sunny' | 'night' | 'rainy';

export type TrafficDensity = 'none' | 'light' | 'jam';

export type IndicatorState = 'off' | 'left' | 'right' | 'hazard';

export type GearMode = 'D' | 'R' | 'P';

export type CameraMode = 'chase_cam' | 'north_up' | 'botc';

export type TrafficLightState = 'red' | 'amber' | 'green';

export type PedestrianLightState = 'walk' | 'wait';

export type SpawnLocationId =
  | 'city'
  | 'westfield_newmarket'
  | 'hamilton'
  | 'roundabout'
  | 'taupo'
  | 'tauranga';

export type TopMode = 'normal' | 'top_a' | 'top_b';

export interface SpawnLocation {
  id: SpawnLocationId;
  indexLabel: string;
  name: string;
  streetName: string;
  districtLabel: string;
  description: string;
  x: number;
  y: number;
  angle: number;
}

export interface GPSDestination {
  id: string;
  name: string;
  streetName: string;
  x: number;
  y: number;
  description: string;
}

export interface ApproachingSignalInfo {
  intersectionName: string;
  signal: TrafficLightState;
  distanceMetres: number;
  secondsRemaining: number;
}

export type PlayerModelType = 'hatchback' | 'sedan' | 'bus' | 'taxi';

export interface Vehicle {
  id: string;
  isPlayer: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number; // in radians, 0 = facing East
  speedKmH: number; // signed: positive = forward, negative = reverse
  targetSpeedKmH: number;
  steerAngle: number;
  length: number;
  width: number;
  color: string;
  type: 'sedan' | 'suv' | 'hatchback' | 'bus' | 'taxi';
  indicators: IndicatorState;
  indicatorTimer: number;
  isBraking: boolean;
  targetWaypoints: { x: number; y: number }[];
  currentWaypointIndex: number;
  stoppedReason?: string;
  currentStreetName?: string;
  elevation?: 'lower' | 'upper';
}

export interface IntersectionSignal {
  id: string;
  name: string; // e.g. "Queen St & Victoria St"
  x: number;
  y: number;
  northSouthStreet: string;
  eastWestStreet: string;
  cycleTimer: number;
  cycleTotalDuration: number;
  // State for vehicles travelling along North-South street
  nsLight: TrafficLightState;
  // State for vehicles travelling along East-West street
  ewLight: TrafficLightState;
  // Pedestrian walk lights
  nsPedWalk: PedestrianLightState; // Crossing the NS street (walking East-West)
  ewPedWalk: PedestrianLightState; // Crossing the EW street (walking North-South)
  // Stop line triggers for traffic check
  stopDistance: number;
}

export interface Pedestrian {
  id: number;
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  angle: number;
  speed: number;
  state: 'sidewalk' | 'waiting' | 'crossing' | 'crossed';
  intersectionId: string | null;
  crossingAxis: 'NS' | 'EW'; // axis of the street they are crossing
  clothesColor: string;
  hasUmbrella: boolean;
  umbrellaColor: string;
  waitTime: number;
}

export interface RoadSegment {
  id: string;
  name: string; // Auckland street name
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  width: number;
  laneCount: number;
  speedLimitKmH: number;
  direction: 'horizontal' | 'vertical';
  hasBusLanesAndMedian?: boolean;
  isOneWay?: boolean;
  oneWayDirection?: 'S' | 'N' | 'E' | 'W';
  isExpressway?: boolean;
  district?:
    | 'cbd'
    | 'newmarket'
    | 'expressway'
    | 'waikato_expressway'
    | 'hamilton'
    | 'taupo_highway'
    | 'taupo'
    | 'tauranga_highway'
    | 'tauranga';
}

export interface ExpresswayRamp {
  id: string;
  name: string;
  shortLabel: string;
  points: { x: number; y: number }[];
  width: number;
  speedLimitKmH: number;
  isOverpass?: boolean;
  connectsTo: string;
}

export interface AucklandLandmark {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  description: string;
  iconType: 'tower' | 'theatre' | 'harbour' | 'hall' | 'building' | 'mall' | 'restaurant' | 'lake';
}

export interface ComplianceLog {
  id: number;
  timestamp: number;
  type: 'positive' | 'warning' | 'info';
  message: string;
}

export interface DrivingStats {
  speedKmH: number;
  distanceMetres: number;
  tripTimeSeconds: number;
  redLightsStopped: number;
  redLightsRun: number;
  pedestriansYielded: number;
  speedExceededCount: number;
  indicatorSuccessCount: number;
  complianceRating: number; // 0 - 100%
}

export interface BusStop {
  id: string;
  stopNumber: number;
  name: string;
  streetName: string;
  x: number; // Curb bay road trigger X
  y: number; // Curb bay road trigger Y
  shelterX: number; // Sidewalk shelter X
  shelterY: number; // Sidewalk shelter Y
  angle: number; // Expected bus approach heading (radians)
  waitingPassengers: number;
  refillTimer: number;
  servicedCooldown: number;
}

export interface BusModeStats {
  enabled: boolean;
  money: number;
  passengersOnBoard: number;
  maxCapacity: number;
  totalServed: number;
  stopsCompleted: number;
  activeStopId: string | null;
  activeStopName: string | null;
  activeStopAction: 'none' | 'approaching' | 'alighting' | 'boarding' | 'done';
  lastFareEarned: number;
  nearestStop: {
    id: string;
    stopNumber: number;
    name: string;
    streetName: string;
    x: number;
    y: number;
    distanceMetres: number;
    waitingPassengers: number;
  } | null;
}
