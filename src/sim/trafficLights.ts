import { IntersectionSignal, TrafficLightState } from '../types/sim';

/**
 * Timed Traffic Light Controller
 * Cycles through realistic New Zealand traffic signal phases:
 * - Green (Vehicular pass)
 * - Amber (Stopping clearance)
 * - All-Red (Intersection safety buffer)
 * - Synchronized pedestrian walk/wait phases
 */
export class TrafficLightController {
  public intersections: IntersectionSignal[] = [];

  constructor(initialIntersections: IntersectionSignal[]) {
    this.intersections = initialIntersections;
  }

  public update(dt: number, _playerX: number, _playerY: number) {
    this.intersections.forEach((inter) => {
      inter.cycleTimer = (inter.cycleTimer + dt) % inter.cycleTotalDuration;
      const t = inter.cycleTimer;

      // User request: At plus intersections let it be green for 10 seconds (each side)
      // Cycle Breakdown (28s total):
      // 0 - 10s: NS Green (10s), EW Red
      // 10 - 13s: NS Amber (3s), EW Red
      // 13 - 14s: All-Red clearance (1s)
      // 14 - 24s: EW Green (10s), NS Red
      // 24 - 27s: EW Amber (3s), NS Red
      // 27 - 28s: All-Red clearance (1s)

      if (t < 10.0) {
        inter.nsLight = 'green';
        inter.ewLight = 'red';
        inter.ewPedWalk = 'walk';
        inter.nsPedWalk = 'wait';
      } else if (t < 13.0) {
        inter.nsLight = 'amber';
        inter.ewLight = 'red';
        inter.ewPedWalk = 'wait';
        inter.nsPedWalk = 'wait';
      } else if (t < 14.0) {
        inter.nsLight = 'red';
        inter.ewLight = 'red';
        inter.ewPedWalk = 'wait';
        inter.nsPedWalk = 'wait';
      } else if (t < 24.0) {
        inter.nsLight = 'red';
        inter.ewLight = 'green';
        inter.ewPedWalk = 'wait';
        inter.nsPedWalk = 'walk';
      } else if (t < 27.0) {
        inter.nsLight = 'red';
        inter.ewLight = 'amber';
        inter.ewPedWalk = 'wait';
        inter.nsPedWalk = 'wait';
      } else {
        inter.nsLight = 'red';
        inter.ewLight = 'red';
        inter.ewPedWalk = 'wait';
        inter.nsPedWalk = 'wait';
      }
    });
  }

  /**
   * Get traffic signal state for a vehicle approaching an intersection
   * Returns: 'red' | 'amber' | 'green'
   */
  public getSignalForApproach(
    intersection: IntersectionSignal,
    travelDirection: 'N' | 'S' | 'E' | 'W'
  ): TrafficLightState {
    if (travelDirection === 'N' || travelDirection === 'S') {
      return intersection.nsLight;
    } else {
      return intersection.ewLight;
    }
  }

  /**
   * Find nearest intersection to a coordinate
   */
  public getNearestIntersection(x: number, y: number, maxRadius = 180): IntersectionSignal | null {
    let nearest: IntersectionSignal | null = null;
    let minDist = maxRadius;

    for (const inter of this.intersections) {
      const d = Math.hypot(inter.x - x, inter.y - y);
      if (d < minDist) {
        minDist = d;
        nearest = inter;
      }
    }
    return nearest;
  }
}
