import { Pedestrian, IntersectionSignal, WeatherType } from '../types/sim';
import {
  HAMILTON_EW_STREETS,
  HAMILTON_NS_STREETS,
  MAP_CONFIG,
  TAUPO_EW_STREETS,
  TAUPO_NS_STREETS,
  TAURANGA_EW_STREETS,
  TAURANGA_NS_STREETS,
} from './cityMap';

const CLOTHES_PALETTE = ['#f87171', '#60a5fa', '#34d399', '#fbbf24', '#a78bfa', '#e2e8f0', '#fb7185', '#38bdf8'];
const UMBRELLA_PALETTE = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4'];

export class PedestrianManager {
  public pedestrians: Pedestrian[] = [];
  private idCounter: number = 1;
  private spawnTimer: number = 0;
  private maxPedestrians: number = 48;
  private hobsonCrossings: number[] = [775, 1425, 2075];

  constructor(private intersections: IntersectionSignal[]) {
    // Pre-populate initial pedestrians
    for (let i = 0; i < 24; i++) {
      this.spawnRandomPedestrian('sunny');
    }
  }

  public update(dt: number, weather: WeatherType) {
    this.spawnTimer += dt;
    if (this.spawnTimer > 0.8 && this.pedestrians.length < this.maxPedestrians) {
      this.spawnTimer = 0;
      this.spawnRandomPedestrian(weather);
    }

    for (let i = this.pedestrians.length - 1; i >= 0; i--) {
      const ped = this.pedestrians[i];

      if (ped.state === 'sidewalk') {
        // Move towards target crosswalk entrance
        const dx = ped.targetX - ped.x;
        const dy = ped.targetY - ped.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 10) {
          // Arrived at crosswalk edge, enter waiting state
          ped.state = 'waiting';
          ped.waitTime = 0;
        } else {
          ped.angle = Math.atan2(dy, dx);
          ped.x += Math.cos(ped.angle) * ped.speed * 60 * dt;
          ped.y += Math.sin(ped.angle) * ped.speed * 60 * dt;
        }
      } else if (ped.state === 'waiting') {
        ped.waitTime += dt;

        // Mid-block Hobson St crossing: zebra priority! Pedestrians cross after short glance
        if (ped.intersectionId?.startsWith('hobson_mid_')) {
          if (ped.waitTime > 0.6) {
            ped.state = 'crossing';
            const onWest = ped.x < 1000;
            ped.targetX = onWest ? 1000 + 118 : 1000 - 118;
          }
          continue;
        }

        // Check signal for the crossing at signalized intersection
        const inter = this.intersections.find((x) => x.id === ped.intersectionId);
        if (inter) {
          const isWalk = ped.crossingAxis === 'NS' ? inter.nsPedWalk === 'walk' : inter.ewPedWalk === 'walk';

          // When signal says WALK, begin crossing!
          if (isWalk) {
            ped.state = 'crossing';
            // Set target to the opposite side of the road
            const { nsWidth, ewWidth } = this.getStreetWidths(inter);
            if (ped.crossingAxis === 'NS') {
              const offset = ped.x < inter.x ? nsWidth + 44 : -(nsWidth + 44);
              ped.targetX = ped.x + offset;
            } else {
              const offset = ped.y < inter.y ? ewWidth + 40 : -(ewWidth + 40);
              ped.targetY = ped.y + offset;
            }
          }
        } else {
          ped.state = 'crossed';
        }
      } else if (ped.state === 'crossing') {
        // Walking across the zebra crossing
        const dx = ped.targetX - ped.x;
        const dy = ped.targetY - ped.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 12) {
          ped.state = 'crossed';
        } else {
          ped.angle = Math.atan2(dy, dx);
          ped.x += Math.cos(ped.angle) * (ped.speed * 1.1) * 60 * dt;
          ped.y += Math.sin(ped.angle) * (ped.speed * 1.1) * 60 * dt;
        }
      } else if (ped.state === 'crossed') {
        // Walk down the sidewalk and despawn
        const dx = ped.targetX - ped.x;
        const dy = ped.targetY - ped.y;
        ped.x += Math.cos(ped.angle) * ped.speed * 60 * dt;
        ped.y += Math.sin(ped.angle) * ped.speed * 60 * dt;

        // Despawn if far from intersection or mid-block crossing
        if (ped.intersectionId?.startsWith('hobson_mid_')) {
          const midY = Number(ped.intersectionId.replace('hobson_mid_', ''));
          if (Math.hypot(ped.x - 1000, ped.y - midY) > 220) {
            this.pedestrians.splice(i, 1);
          }
        } else {
          const inter = this.intersections.find((x) => x.id === ped.intersectionId);
          if (!inter || Math.hypot(ped.x - inter.x, ped.y - inter.y) > 280) {
            this.pedestrians.splice(i, 1);
          }
        }
      }
    }
  }

  private spawnRandomPedestrian(weather: WeatherType) {
    const hasUmbrella = weather === 'rainy' ? Math.random() < 0.85 : false;

    // 35% of pedestrians spawn along Hobson St's pedestrian-friendly corridor & mid-block zebra crossings
    if (Math.random() < 0.35) {
      const midY = this.hobsonCrossings[Math.floor(Math.random() * this.hobsonCrossings.length)];
      const onWest = Math.random() < 0.5;
      const startX = onWest ? 1000 - 172 : 1000 + 172;
      const targetX = onWest ? 1000 - 118 : 1000 + 118;
      const jitterY = (Math.random() - 0.5) * 20;

      this.pedestrians.push({
        id: this.idCounter++,
        x: startX,
        y: midY + jitterY,
        targetX,
        targetY: midY + jitterY,
        angle: Math.atan2(0, targetX - startX),
        speed: 0.85 + Math.random() * 0.45,
        state: 'sidewalk',
        intersectionId: `hobson_mid_${midY}`,
        crossingAxis: 'NS',
        clothesColor: CLOTHES_PALETTE[Math.floor(Math.random() * CLOTHES_PALETTE.length)],
        hasUmbrella,
        umbrellaColor: UMBRELLA_PALETTE[Math.floor(Math.random() * UMBRELLA_PALETTE.length)],
        waitTime: 0,
      });
      return;
    }

    const walkableInters = this.intersections.filter(
      (i) => i.id !== 'int_nm_GilliesAve_OffRamp'
    );
    if (walkableInters.length === 0) return;
    const inter = walkableInters[Math.floor(Math.random() * walkableInters.length)];

    // Pick crossing axis: either crossing North-South road or East-West road
    const crossingAxis: 'NS' | 'EW' = Math.random() < 0.5 ? 'NS' : 'EW';
    const { nsWidth, ewWidth } = this.getStreetWidths(inter);
    const nsHalf = nsWidth / 2;
    const ewHalf = ewWidth / 2;

    let startX = inter.x;
    let startY = inter.y;
    let targetX = inter.x;
    let targetY = inter.y;

    if (crossingAxis === 'NS') {
      // Crossing North-South road (walking East <-> West along the zebra crossing)
      const onWest = Math.random() < 0.5;
      const cornerOffset = nsHalf + 22;
      startX = onWest ? inter.x - cornerOffset - 40 : inter.x + cornerOffset + 40;
      startY = inter.y + (Math.random() < 0.5 ? ewHalf + 10 : -(ewHalf + 10));

      targetX = onWest ? inter.x - cornerOffset : inter.x + cornerOffset;
      targetY = startY;
    } else {
      // Crossing East-West road (walking North <-> South along the zebra crossing)
      const onNorth = Math.random() < 0.5;
      const cornerOffset = ewHalf + 22;
      startX = inter.x + (Math.random() < 0.5 ? nsHalf + 10 : -(nsHalf + 10));
      startY = onNorth ? inter.y - cornerOffset - 40 : inter.y + cornerOffset + 40;

      targetX = startX;
      targetY = onNorth ? inter.y - cornerOffset : inter.y + cornerOffset;
    }

    this.pedestrians.push({
      id: this.idCounter++,
      x: startX,
      y: startY,
      targetX,
      targetY,
      angle: Math.atan2(targetY - startY, targetX - startX),
      speed: 0.8 + Math.random() * 0.5,
      state: 'sidewalk',
      intersectionId: inter.id,
      crossingAxis,
      clothesColor: CLOTHES_PALETTE[Math.floor(Math.random() * CLOTHES_PALETTE.length)],
      hasUmbrella,
      umbrellaColor: UMBRELLA_PALETTE[Math.floor(Math.random() * UMBRELLA_PALETTE.length)],
      waitTime: 0,
    });
  }

  /**
   * Check if any pedestrian is currently crossing a specific road segment near (x, y)
   */
  public isPedestrianCrossingInZone(x: number, y: number, radius = 55): boolean {
    for (const ped of this.pedestrians) {
      if (ped.state === 'crossing' || (ped.state === 'waiting' && ped.waitTime < 0.5)) {
        if (Math.hypot(ped.x - x, ped.y - y) < radius) {
          return true;
        }
      }
    }
    return false;
  }

  private getStreetWidths(inter: IntersectionSignal): { nsWidth: number; ewWidth: number } {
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
    return { nsWidth, ewWidth };
  }
}
