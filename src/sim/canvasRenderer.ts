import {
  AucklandLandmark,
  BusStop,
  ExpresswayRamp,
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
  EXPRESSWAY_RAMPS,
  EXPRESSWAY_Y,
  HAMILTON_EW_STREETS,
  HAMILTON_NS_STREETS,
  MAP_CONFIG,
  TAUPO_EW_STREETS,
  TAUPO_HIGHWAY_ARC_LENGTH,
  TAUPO_HIGHWAY_POINTS,
  TAUPO_NS_STREETS,
  TAUPO_RESTAURANTS,
  TAURANGA_EW_STREETS,
  TAURANGA_NS_STREETS,
  WAIKATO_END_CONNECTOR_POINTS,
} from './cityMap';

export class CanvasRenderer {
  private ctx: CanvasRenderingContext2D;
  private width: number = 1200;
  private height: number = 800;
  private viewLeft: number = -500;
  private viewRight: number = 6000;
  private viewTop: number = -500;
  private viewBottom: number = 4000;

  // Rain particles
  private rainDrops: { x: number; y: number; speed: number; len: number }[] = [];
  private wiperAngle: number = 0;
  private wiperDir: number = 1;

  constructor(private canvas: HTMLCanvasElement) {
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Could not get 2D canvas context');
    this.ctx = context;

    // Pre-seed raindrops
    for (let i = 0; i < 220; i++) {
      this.rainDrops.push({
        x: Math.random() * 2000,
        y: Math.random() * 2000,
        speed: 12 + Math.random() * 8,
        len: 12 + Math.random() * 10,
      });
    }
  }

  public resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.floor(width * dpr);
    this.canvas.height = Math.floor(height * dpr);
    this.ctx.scale(dpr, dpr);
  }

  public render(
    playerCar: Vehicle,
    aiVehicles: Vehicle[],
    pedestrians: Pedestrian[],
    intersections: IntersectionSignal[],
    roads: RoadSegment[],
    weather: WeatherType,
    wipersActive: boolean,
    indicatorBlinkOn: boolean,
    cameraMode: import('../types/sim').CameraMode = 'north_up',
    activeDestination: import('../types/sim').GPSDestination | null = null,
    busStops: BusStop[] = [],
    busModeEnabled: boolean = false,
    topMode: TopMode = 'normal'
  ) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const viewPad = Math.hypot(w, h) * 0.68 + 450;
    this.viewLeft = playerCar.x - viewPad;
    this.viewRight = playerCar.x + viewPad;
    this.viewTop = playerCar.y - viewPad;
    this.viewBottom = playerCar.y + viewPad;
    const inHamilton =
      playerCar.x >= MAP_CONFIG.hamiltonStartX - 800 &&
      playerCar.x <= MAP_CONFIG.hamiltonEndX + 400;
    const effectiveTopMode: TopMode = inHamilton && topMode === 'top_a' ? 'normal' : topMode;

    // Smooth Camera centered on player vehicle
    ctx.save();
    ctx.translate(w / 2, h / 2);

    // Chase Cam perspective (forward heading is UP) vs North-Up map view
    if (cameraMode === 'chase_cam') {
      ctx.rotate(-playerCar.angle - Math.PI / 2);
    }

    ctx.translate(-playerCar.x, -playerCar.y);

    // 1. Background City Ground (footpaths, city blocks, parks, or pure grass in TOP-B)
    this.renderCityGround(ctx, weather, effectiveTopMode);

    // 2. Roads, Lane markings, Stop Lines & Zebra Crossings
    this.renderRoads(ctx, roads, intersections, weather);

    // 2a. 15 Auckland + 15 Hamilton Bus Stops (kerbside bays, shelters & waiting passengers)
    if (busStops.length > 0 && (this.viewLeft < 5400 || this.viewRight > 104500)) {
      this.renderBusStops(ctx, busStops, busModeEnabled, weather);
    }

    // 2b. GPS Navigation Route Ribbon
    if (activeDestination) {
      this.renderGPSRoute(ctx, playerCar, activeDestination);
    }

    // 3. Auckland & Hamilton Landmarks — TOP-A hides Auckland/Newmarket buildings only (NOT available in Hamilton)
    if (effectiveTopMode !== 'top_b') {
      this.renderLandmarks(ctx, weather, effectiveTopMode);
    }

    // 4. Signalized Intersections (Only illuminating the traffic lights that apply to player)
    this.renderTrafficLights(ctx, intersections, weather, playerCar);

    // 5. Pedestrians
    this.renderPedestrians(ctx, pedestrians, weather);

    // 6. Lower-Level Vehicles (SH1 Southern Expressway & K' Rd Entry Ramp — hidden when under bridges/overpasses)
    aiVehicles.forEach((v) => {
      if ((v.elevation ?? 'upper') === 'lower') {
        this.renderVehicle(ctx, v, weather, indicatorBlinkOn);
      }
    });
    if ((playerCar.elevation ?? 'upper') === 'lower') {
      this.renderVehicle(ctx, playerCar, weather, indicatorBlinkOn);
    }

    // 7. Elevated Overbridges, Flyover Overpass Ramps & Overhead Motorway Gantries
    this.renderOverbridgesAndOverpasses(ctx, roads, weather);

    // 8. Upper-Level Vehicles (City Streets, Overbridges & Flyover Ramps)
    aiVehicles.forEach((v) => {
      if ((v.elevation ?? 'upper') !== 'lower') {
        this.renderVehicle(ctx, v, weather, indicatorBlinkOn);
      }
    });
    if ((playerCar.elevation ?? 'upper') !== 'lower') {
      this.renderVehicle(ctx, playerCar, weather, indicatorBlinkOn);
    }

    // 9. Night / Weather Lighting Overlay in World Coordinates
    if (weather === 'night') {
      this.renderNightAtmosphere(ctx, playerCar, aiVehicles, intersections);
    }

    ctx.restore();

    // 10. Screen-Space Overlays (Raindrops on windshield & animated Wipers)
    if (weather === 'rainy') {
      this.renderRainAndWipers(ctx, wipersActive);
    }
  }

  private renderGPSRoute(
    ctx: CanvasRenderingContext2D,
    player: Vehicle,
    dest: import('../types/sim').GPSDestination
  ) {
    ctx.save();

    // 1. Glowing Navigation Path Ribbon on the road
    ctx.strokeStyle = 'rgba(6, 182, 212, 0.45)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(player.x, player.y);
    // Path: follow road grid (horizontal first or vertical first)
    ctx.lineTo(player.x, dest.y);
    ctx.lineTo(dest.x, dest.y);
    ctx.stroke();

    // Inner bright dashed route line
    ctx.strokeStyle = '#06b6d4';
    ctx.lineWidth = 4;
    ctx.setLineDash([12, 10]);
    ctx.lineDashOffset = -(performance.now() * 0.02) % 22;
    ctx.beginPath();
    ctx.moveTo(player.x, player.y);
    ctx.lineTo(player.x, dest.y);
    ctx.lineTo(dest.x, dest.y);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Destination Target Pin & Pulsing Beacon
    const pulse = 1 + 0.15 * Math.sin(performance.now() * 0.005);
    ctx.fillStyle = 'rgba(6, 182, 212, 0.25)';
    ctx.beginPath();
    ctx.arc(dest.x, dest.y, 42 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Pin Disc
    ctx.fillStyle = '#06b6d4';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(dest.x, dest.y, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Target Label
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 12px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(dest.name.toUpperCase(), dest.x, dest.y - 24);
    ctx.fillStyle = '#67e8f9';
    ctx.font = 'bold 10px monospace';
    ctx.fillText(dest.streetName, dest.x, dest.y - 12);

    ctx.restore();
  }

  private renderCityGround(
    ctx: CanvasRenderingContext2D,
    weather: WeatherType,
    topMode: TopMode = 'normal'
  ) {
    const isTopGrass = topMode === 'top_a' || topMode === 'top_b';
    const vLeft = Math.max(-600, this.viewLeft - 200);
    const vRight = Math.min(MAP_CONFIG.width + 600, this.viewRight + 200);
    const vWidth = Math.max(100, vRight - vLeft);
    const vTop = Math.max(MAP_CONFIG.minY - 600, this.viewTop - 200);
    const vBottom = Math.min(MAP_CONFIG.height + 600, this.viewBottom + 200);
    const vHeight = Math.max(100, vBottom - vTop);

    // 1. World ground base (Urban concrete in CBD/Newmarket/Hamilton/Tauranga/Taupo, rural greenbelt along highways, #6B8C54 in TOP modes)
    ctx.fillStyle = isTopGrass
      ? '#6B8C54'
      : weather === 'night'
      ? '#070b12'
      : weather === 'rainy'
      ? '#94a3b8'
      : '#e2e8f0';
    ctx.fillRect(vLeft, vTop, vWidth, vHeight);

    // 1b. Waikato Countryside & Farmland Pasture flanking Waikato Expressway (x = 5600..104700)
    if (vRight > 5600 && vLeft < 104700 && vBottom > -300) {
      const rx1 = Math.max(5600, vLeft);
      const rx2 = Math.min(104700, vRight);
      const ry1 = Math.max(-300, vTop);
      const ry2 = Math.min(MAP_CONFIG.height + 300, vBottom);
      if (ry2 > ry1) {
        ctx.fillStyle = isTopGrass
          ? '#6B8C54'
          : weather === 'night'
          ? '#052e16'
          : weather === 'rainy'
          ? '#3f6212'
          : '#a3e635';
        ctx.globalAlpha = isTopGrass ? 1 : weather === 'night' ? 0.55 : 0.35;
        ctx.fillRect(rx1, ry1, rx2 - rx1, ry2 - ry1);
        ctx.globalAlpha = 1;
      }
    }

    // 1c. Taupo Geothermal & Pine Countryside flanking super-winding SH1 North
    // Wide north of y=200 (x = 106000..111700) to match deep switchbacks without touching Hamilton/Waikato River south of y=200
    if (vRight > 106000 && vLeft < 111700 && vTop < 200) {
      const rx1 = Math.max(106000, vLeft);
      const rx2 = Math.min(111700, vRight);
      const ry1 = Math.max(MAP_CONFIG.lakeTerraceY - 120, vTop);
      const ry2 = Math.min(200, vBottom);
      if (ry2 > ry1 && rx2 > rx1) {
        ctx.fillStyle = isTopGrass
          ? '#6B8C54'
          : weather === 'night'
          ? '#064e3b'
          : weather === 'rainy'
          ? '#3f6212'
          : '#84cc16';
        ctx.globalAlpha = isTopGrass ? 1 : weather === 'night' ? 0.45 : 0.28;
        ctx.fillRect(rx1, ry1, rx2 - rx1, ry2 - ry1);
        ctx.globalAlpha = 1;
      }
    }
    if (vRight > 107400 && vLeft < 110400 && vBottom > 200 && vTop < 3300) {
      const rx1 = Math.max(107400, vLeft);
      const rx2 = Math.min(110400, vRight);
      const ry1 = Math.max(200, vTop);
      const ry2 = Math.min(3300, vBottom);
      if (ry2 > ry1 && rx2 > rx1) {
        ctx.fillStyle = isTopGrass
          ? '#6B8C54'
          : weather === 'night'
          ? '#064e3b'
          : weather === 'rainy'
          ? '#3f6212'
          : '#84cc16';
        ctx.globalAlpha = isTopGrass ? 1 : weather === 'night' ? 0.45 : 0.28;
        ctx.fillRect(rx1, ry1, rx2 - rx1, ry2 - ry1);
        ctx.globalAlpha = 1;
      }
    }

    // 1d. Kaimai / Bay of Plenty Countryside flanking SH29 Tauranga Hwy (x = 108700..117900, y = -400..3300)
    if (vRight > 108700 && vLeft < 117900 && vBottom > -400 && vTop < 3300) {
      const rx1 = Math.max(108700, vLeft);
      const rx2 = Math.min(117900, vRight);
      const ry1 = Math.max(-400, vTop);
      const ry2 = Math.min(3300, vBottom);
      if (ry2 > ry1 && rx2 > rx1) {
        ctx.fillStyle = isTopGrass
          ? '#6B8C54'
          : weather === 'night'
          ? '#052e16'
          : weather === 'rainy'
          ? '#3f6212'
          : '#a3e635';
        ctx.globalAlpha = isTopGrass ? 1 : weather === 'night' ? 0.48 : 0.3;
        ctx.fillRect(rx1, ry1, rx2 - rx1, ry2 - ry1);
        ctx.globalAlpha = 1;
      }
    }

    // 1e. Lake Taupo, Sandy Foreshore, 3x3 Downtown Taupo Apron & Lake Terrace Restaurants
    if (vRight > 106000 && vLeft < 111700 && vTop < MAP_CONFIG.taupoTownY + 500) {
      const townTop = MAP_CONFIG.lakeTerraceY - 95;
      const townHeight = MAP_CONFIG.taupoTownY + 130 - townTop;
      // Taupo 3x3 downtown urban apron (Lake Terrace down to Spa Rd)
      ctx.fillStyle = isTopGrass
        ? '#6B8C54'
        : weather === 'night'
        ? '#0f172a'
        : weather === 'rainy'
        ? '#94a3b8'
        : '#e2e8f0';
      ctx.fillRect(107850, townTop, 1950, townHeight);

      // Sandy lakeshore beach strip & stone promenade
      ctx.fillStyle = weather === 'night' ? '#334155' : '#fde68a';
      ctx.fillRect(106000, townTop - 38, 5700, 38);
      ctx.fillStyle = weather === 'night' ? '#1e293b' : '#cbd5e1';
      ctx.fillRect(106000, townTop - 12, 5700, 14);

      // Lake Taupo deep volcanic caldera water north of Lake Terrace
      const lakeTop = Math.min(vTop, MAP_CONFIG.minY - 400);
      const lakeBottom = townTop - 38;
      if (lakeBottom > lakeTop) {
        ctx.fillStyle = weather === 'night' ? '#082f49' : weather === 'rainy' ? '#0369a1' : '#0284c7';
        ctx.fillRect(106000, lakeTop, 5700, lakeBottom - lakeTop);

        // Gentle water ripple bands
        ctx.strokeStyle = 'rgba(186, 230, 253, 0.25)';
        ctx.lineWidth = 3;
        for (let wy = lakeBottom - 60; wy > lakeTop + 40; wy -= 90) {
          ctx.beginPath();
          ctx.moveTo(107700, wy);
          ctx.quadraticCurveTo(108850, wy - 14, 110000, wy);
          ctx.stroke();
        }

        // Timber viewing & boat jetty extending into Lake Taupo
        ctx.fillStyle = weather === 'night' ? '#451a03' : '#92400e';
        ctx.fillRect(108830, lakeBottom - 160, 40, 165);
        ctx.fillRect(108785, lakeBottom - 165, 130, 26);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 24px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('LAKE TAUPŌ · TE MOANA-NUI-A-KIWA', 108850, lakeBottom - 230);
        ctx.fillStyle = '#bae6fd';
        ctx.font = 'bold 12px monospace';
        ctx.fillText('45s SUPER WINDING NORTH OF ROUNDABOUT @ 100 km/h', 108850, lakeBottom - 205);
      }

      // Render the 6 Lakeside Restaurants along Lake Terrace
      if (topMode === 'normal') {
        TAUPO_RESTAURANTS.forEach((rest) => {
          ctx.save();
          ctx.fillStyle = weather === 'night' ? 'rgba(0,0,0,0.65)' : 'rgba(15,23,42,0.18)';
          ctx.fillRect(rest.x - rest.width / 2 + 5, rest.y - rest.height / 2 + 5, rest.width, rest.height);

          ctx.fillStyle = rest.roofColor;
          ctx.fillRect(rest.x - rest.width / 2, rest.y - rest.height / 2, rest.width, rest.height);
          ctx.strokeStyle = '#94a3b8';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(rest.x - rest.width / 2, rest.y - rest.height / 2, rest.width, rest.height);

          // Colored dining awning facing Lake Terrace road (north edge of restaurant)
          ctx.fillStyle = rest.awningColor;
          ctx.fillRect(rest.x - rest.width / 2 + 6, rest.y - rest.height / 2 - 10, rest.width - 12, 16);

          // Patio umbrella tables on north frontage
          [-36, 0, 36].forEach((ox) => {
            ctx.fillStyle = '#f8fafc';
            ctx.beginPath();
            ctx.arc(rest.x + ox, rest.y - rest.height / 2 - 20, 7, 0, Math.PI * 2);
            ctx.fill();
            ctx.strokeStyle = rest.awningColor;
            ctx.lineWidth = 2;
            ctx.stroke();
          });

          ctx.fillStyle = '#ffffff';
          ctx.font = 'bold 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(rest.name.toUpperCase(), rest.x, rest.y - 6);
          ctx.fillStyle = '#fde68a';
          ctx.font = 'bold 8px monospace';
          ctx.fillText(`🍴 ${rest.cuisine}`, rest.x, rest.y + 10);
          ctx.restore();
        });
      }
    }

    // 2. Waitematā Harbour Water in Auckland Sector ONLY (x = -600..5800)
    if (vLeft < 5800 && vTop < 300) {
      const hLeft = Math.max(-600, vLeft);
      const hRight = Math.min(5800, vRight);
      ctx.fillStyle = weather === 'night' ? '#082f49' : weather === 'rainy' ? '#0369a1' : '#0284c7';
      ctx.fillRect(hLeft, 0, hRight - hLeft, 240);

      // Harbour wharf line & seawall
      ctx.fillStyle = weather === 'night' ? '#1e293b' : '#64748b';
      ctx.fillRect(hLeft, 240, hRight - hLeft, 22);
    }

    // 2a-east. Tauranga Harbour East of The Strand (3x3 Downtown Tauranga waterfront)
    if (vRight > 119350) {
      ctx.fillStyle = weather === 'night' ? '#082f49' : weather === 'rainy' ? '#0369a1' : '#0284c7';
      ctx.fillRect(119360, vTop, Math.max(940, vRight - 119360), vHeight);
      ctx.fillStyle = weather === 'night' ? '#1e293b' : '#64748b';
      ctx.fillRect(119338, vTop, 22, vHeight);
      if (topMode !== 'top_b') {
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.font = 'bold 18px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.translate(119620, 2100);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('TAURANGA HARBOUR · THE STRAND WATERFRONT', 0, 0);
        ctx.restore();
      }
    }

    // 2a. Scenic Waikato River on the eastern edge of Hamilton (x = 107050..107380)
    if (vRight > 107000 && vLeft < 107420 && vBottom > -200 && vTop < 3500) {
      ctx.fillStyle = weather === 'night' ? '#082f49' : weather === 'rainy' ? '#0369a1' : '#0284c7';
      ctx.fillRect(107080, -200, 260, MAP_CONFIG.height + 400);
      if (topMode !== 'top_b') {
        ctx.save();
        ctx.fillStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.font = 'bold 18px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.translate(107210, 1850);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText('WAIKATO RIVER · KIRIKIRIROA', 0, 0);
        ctx.restore();
      }
    }

    // 2b. Auckland Domain & Grafton Parkland Greenbelt between CBD and Newmarket
    if (vRight > 2840 && vLeft < 3980 && vBottom > 320 && vTop < 2300) {
      ctx.fillStyle = isTopGrass
        ? '#6B8C54'
        : weather === 'night'
        ? '#052e16'
        : weather === 'rainy'
        ? '#3f6212'
        : '#bbf7d0';
      ctx.fillRect(2840, 320, 1140, 1980);
      if (topMode !== 'top_b') {
        ctx.fillStyle = isTopGrass
          ? 'rgba(255, 255, 255, 0.36)'
          : weather === 'night'
          ? 'rgba(34, 197, 94, 0.28)'
          : 'rgba(22, 101, 52, 0.35)';
        ctx.font = 'bold 20px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('AUCKLAND DOMAIN & GRAFTON PARKLANDS', 3410, 1250);
      }
    }

    if (topMode === 'top_a' && (vLeft < 5600 || vRight > 107800)) {
      this.renderTopAParks(ctx);
    }

    if (topMode === 'top_b') {
      // Pure #6B8C54 grass only — no buildings, no trees, no ponds
      return;
    }

    // 3. Render City Buildings strictly inside city blocks (skip non-Hamilton buildings in TOP-A; Hamilton never hides buildings in TOP-A)
    AUCKLAND_CITY_BUILDINGS.forEach((b) => {
      if (
        b.x + b.width < this.viewLeft ||
        b.x - b.width > this.viewRight ||
        b.y + b.height < this.viewTop ||
        b.y - b.height > this.viewBottom
      ) {
        return;
      }
      if (topMode === 'top_a' && b.district !== 'hamilton') return;
      ctx.save();

      // Soft architectural ground shadow
      ctx.fillStyle = weather === 'night' ? 'rgba(0, 0, 0, 0.7)' : 'rgba(15, 23, 42, 0.16)';
      ctx.fillRect(b.x - b.width / 2 + 6, b.y - b.height / 2 + 6, b.width, b.height);

      // Building base footprint
      ctx.fillStyle = b.baseColor;
      ctx.fillRect(b.x - b.width / 2, b.y - b.height / 2, b.width, b.height);
      ctx.strokeStyle = weather === 'night' ? '#334155' : '#475569';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(b.x - b.width / 2, b.y - b.height / 2, b.width, b.height);

      // Rooftop parapet inset
      const inset = 6;
      ctx.fillStyle = b.roofColor;
      ctx.fillRect(
        b.x - b.width / 2 + inset,
        b.y - b.height / 2 + inset,
        b.width - inset * 2,
        b.height - inset * 2
      );

      // Rooftop feature details
      if (b.roofType === 'helipad') {
        // Helipad circle and 'H'
        ctx.strokeStyle = '#eab308';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(b.x, b.y, 20, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 16px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('H', b.x, b.y);
      } else if (b.roofType === 'hvac') {
        // Commercial air conditioning chillers & generator units
        ctx.fillStyle = '#64748b';
        ctx.fillRect(b.x - 22, b.y - 14, 18, 28);
        ctx.fillRect(b.x + 4, b.y - 14, 18, 28);
        ctx.strokeStyle = '#94a3b8';
        ctx.lineWidth = 1;
        ctx.strokeRect(b.x - 22, b.y - 14, 18, 28);
        ctx.strokeRect(b.x + 4, b.y - 14, 18, 28);
      } else if (b.roofType === 'skylight') {
        // Glass atrium skylight
        ctx.fillStyle = weather === 'night' ? '#0284c7' : '#38bdf8';
        ctx.fillRect(b.x - 26, b.y - 18, 52, 36);
        ctx.strokeStyle = '#e2e8f0';
        ctx.lineWidth = 1;
        ctx.strokeRect(b.x - 26, b.y - 18, 52, 36);
      } else {
        // Garden Terrace pavers
        ctx.fillStyle = '#065f46';
        ctx.fillRect(b.x - 24, b.y - 16, 48, 32);
      }

      // Architectural window grid glow
      const winCols = Math.floor(b.width / 22);
      const winRows = Math.floor(b.height / 22);
      const startX = b.x - b.width / 2 + 12;
      const startY = b.y - b.height / 2 + 12;

      ctx.fillStyle =
        weather === 'night'
          ? 'rgba(254, 240, 138, 0.75)' // Warm golden night office lights
          : 'rgba(224, 242, 254, 0.45)'; // Daylight glass reflection

      for (let c = 0; c < winCols; c++) {
        for (let r = 0; r < winRows; r++) {
          if ((c + r) % 2 === 0) {
            ctx.fillRect(startX + c * 20, startY + r * 20, 6, 6);
          }
        }
      }

      // Building name label
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText(b.name, b.x, b.y + b.height / 2 + 4);

      ctx.restore();
    });
  }

  /**
   * TOP-A Mode: Zero buildings — every city block becomes a landscaped urban park with #6B8C54 grass
   */
  private renderTopAParks(ctx: CanvasRenderingContext2D) {
    const drawParkBlock = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      options: { hasPond?: boolean; skipRightTrees?: boolean; skipLeftTrees?: boolean; label?: string } = {}
    ) => {
      const cx = (x1 + x2) / 2;
      const cy = (y1 + y2) / 2;
      const w = x2 - x1;
      const h = y2 - y1;
      if (w < 60 || h < 60) return;

      ctx.save();
      // Subtle manicured grass lawn base (#6B8C54) & perimeter path
      ctx.fillStyle = '#6B8C54';
      ctx.fillRect(x1, y1, w, h);

      ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      ctx.moveTo(x1 + 18, cy);
      ctx.lineTo(x2 - 18, cy);
      ctx.moveTo(cx, y1 + 18);
      ctx.lineTo(cx, y2 - 18);
      ctx.stroke();

      // Central circular gravel plaza
      ctx.fillStyle = 'rgba(203, 213, 225, 0.55)';
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(w, h) * 0.14, 0, Math.PI * 2);
      ctx.fill();

      // Optional park pond
      if (options.hasPond) {
        ctx.fillStyle = '#0ea5e9';
        ctx.beginPath();
        ctx.ellipse(cx + w * 0.14, cy + h * 0.12, Math.min(w, h) * 0.12, Math.min(w, h) * 0.08, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Lush park trees strictly inside park interior (never on Hobson St x: 840..1160)
      const treeSpots = [
        [x1 + w * 0.22, y1 + h * 0.22],
        [x2 - w * 0.22, y1 + h * 0.22],
        [x1 + w * 0.22, y2 - h * 0.22],
        [x2 - w * 0.22, y2 - h * 0.22],
        [cx - w * 0.28, cy - h * 0.08],
        [cx + w * 0.28, cy + h * 0.08],
      ];
      treeSpots.forEach(([tx, ty], idx) => {
        if (options.skipRightTrees && tx > x2 - w * 0.35) return;
        if (options.skipLeftTrees && tx < x1 + w * 0.35) return;
        // Safety guard: never place any tree near Hobson St
        if (tx >= 830 && tx <= 1170) return;

        ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
        ctx.beginPath();
        ctx.arc(tx + 3, ty + 4, 13, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = idx % 2 === 0 ? '#15803d' : '#166534';
        ctx.beginPath();
        ctx.arc(tx, ty, 13, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#22c55e';
        ctx.beginPath();
        ctx.arc(tx - 3, ty - 3, 7, 0, Math.PI * 2);
        ctx.fill();
      });

      if (options.label) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
        ctx.font = 'bold 11px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(options.label, cx, cy - Math.min(w, h) * 0.24);
      }

      ctx.restore();
    };

    // CBD Park Blocks (strictly clear of roads and Hobson St corridor)
    const nsIntervals: [number, number, { skipLeftTrees?: boolean; skipRightTrees?: boolean }][] = [
      [80, 330, {}],
      [575, 815, { skipRightTrees: true }], // East edge borders Hobson St — keep free of trees/benches
      [1185, 1430, { skipLeftTrees: true }], // West edge borders Hobson St — keep free of trees/benches
      [1665, 1735, {}],
      [1965, 2035, {}],
      [2265, 2560, {}],
    ];
    const ewIntervals: [number, number][] = [
      [570, 980],
      [1220, 1630],
      [1870, 2280],
    ];

    ewIntervals.forEach(([y1, y2], rowIdx) => {
      nsIntervals.forEach(([x1, x2, opts], colIdx) => {
        drawParkBlock(x1, y1, x2, y2, {
          ...opts,
          hasPond: (rowIdx + colIdx) % 3 === 0,
          label: rowIdx === 0 && colIdx === 2 ? 'SKYLINE MEMORIAL PARK' : rowIdx === 1 && colIdx === 5 ? 'MIDTOWN GARDENS' : undefined,
        });
      });
    });

    // Domain Parkland Trees & Reflecting Pond (TOP-A extra greenery inside Domain)
    drawParkBlock(2920, 420, 3900, 1140, { hasPond: true, label: 'NORTH DOMAIN MEADOW' });
    drawParkBlock(2920, 1360, 3900, 2200, { hasPond: true, label: 'SOUTH DOMAIN GARDENS' });

    // Newmarket 2x2 Park Precincts (converting Westfield & surrounds into parks)
    if (this.viewLeft < 5600) {
      drawParkBlock(4350, 1760, 4750, 2090, { hasPond: true, label: 'NEWMARKET CENTRAL PARK' });
      drawParkBlock(4350, 1320, 4750, 1530, { label: 'KHYBER PARK' });
      drawParkBlock(4990, 1760, 5260, 2090, { hasPond: true, label: 'BROADWAY RESERVE' });
      drawParkBlock(3900, 1760, 4110, 2090, { label: 'GILLIES RESERVE' });
    }

    // Taupo 3x3 Park Blocks (TOP-A active in Taupo)
    if (this.viewRight > 107800 && this.viewLeft < 110000 && this.viewTop < MAP_CONFIG.taupoTownY) {
      const ltY = MAP_CONFIG.lakeTerraceY;
      const tuhY = MAP_CONFIG.taupoTownY - 460;
      const spaY = MAP_CONFIG.taupoTownY;
      drawParkBlock(108450, ltY + 100, 108730, tuhY - 95, { hasPond: true, label: 'TAUPŌ DOMAIN' });
      drawParkBlock(108970, ltY + 100, 109250, tuhY - 95, { label: 'TONGARIRO GARDENS' });
      drawParkBlock(108450, tuhY + 95, 108730, spaY - 95, { label: 'SPA THERMAL PARK' });
      drawParkBlock(108970, tuhY + 95, 109250, spaY - 95, { hasPond: true, label: 'GREAT LAKE GREEN' });
    }

    // Tauranga 3x3 Park Blocks (TOP-A active in Tauranga)
    if (this.viewRight > 117900) {
      drawParkBlock(118290, 1730, 118570, 2010, { hasPond: true, label: 'RED SQUARE PARK' });
      drawParkBlock(118790, 1730, 119070, 2010, { label: 'MASONIC PARK' });
      drawParkBlock(118290, 2190, 118570, 2470, { label: 'CAMERON RESERVE' });
      drawParkBlock(118790, 2190, 119070, 2470, { hasPond: true, label: 'BAYCOURT GARDENS' });
    }
  }

  private renderRoads(
    ctx: CanvasRenderingContext2D,
    roads: RoadSegment[],
    intersections: IntersectionSignal[],
    weather: WeatherType
  ) {
    const asphaltColor = weather === 'night' ? '#111827' : weather === 'rainy' ? '#1e293b' : '#334155';
    const sidewalkColor = weather === 'night' ? '#0a0f1d' : weather === 'rainy' ? '#64748b' : '#94a3b8';
    const halfRoad = MAP_CONFIG.roadWidth / 2;
    const swWidth = MAP_CONFIG.sidewalkWidth;

    const expyRoads = roads.filter((r) => r.isExpressway);
    const streetRoads = roads.filter(
      (r) =>
        !r.isExpressway &&
        Math.max(r.x1, r.x2) >= this.viewLeft - 200 &&
        Math.min(r.x1, r.x2) <= this.viewRight + 200 &&
        Math.max(r.y1, r.y2) >= this.viewTop - 200 &&
        Math.min(r.y1, r.y2) <= this.viewBottom + 200
    );
    const groundRamps = EXPRESSWAY_RAMPS.filter((ramp) => !ramp.isOverpass);

    // 1. Draw Sidewalks under city streets (Hobson St gets wider pedestrian promenade; clamp highway runs to viewport)
    ctx.fillStyle = sidewalkColor;
    streetRoads.forEach((r) => {
      const rHalf = r.width / 2;
      const extraSw = r.name === 'Hobson St' ? 18 : 0;
      const totalSw = swWidth + extraSw;
      if (r.direction === 'horizontal') {
        const hx1 = Math.max(r.x1, this.viewLeft - 300);
        const hx2 = Math.min(r.x2, this.viewRight + 300);
        if (hx2 > hx1) {
          ctx.fillRect(hx1, r.y1 - rHalf - totalSw, hx2 - hx1, r.width + totalSw * 2);
        }
      } else if (r.district === 'taupo_highway') {
        const pts = TAUPO_HIGHWAY_POINTS.filter(
          (pt) => pt.y >= this.viewTop - 450 && pt.y <= this.viewBottom + 450
        );
        if (pts.length >= 2) {
          ctx.save();
          ctx.strokeStyle = sidewalkColor;
          ctx.lineWidth = r.width + 32;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
          ctx.restore();
        }
      } else {
        const vy1 = Math.max(r.y1, this.viewTop - 300);
        const vy2 = Math.min(r.y2, this.viewBottom + 300);
        if (vy2 > vy1) {
          ctx.fillRect(r.x1 - rHalf - totalSw, vy1, r.width + totalSw * 2, vy2 - vy1);
        }
      }
    });

    // Render decorative warm pedestrian promenade pavers along Hobson St
    const hobsonRoad = streetRoads.find((r) => r.name === 'Hobson St');
    if (hobsonRoad) {
      this.renderHobsonPromenadeSidewalks(ctx, hobsonRoad, intersections, weather);
    }

    // 2a. Render At-Grade Ramp Shoulders AFTER sidewalks (so ramps punch cleanly through sidewalks)
    groundRamps.forEach((ramp) => {
      this.renderExpresswayRamp(ctx, ramp, weather, 'shoulder');
    });

    // 2b. Render 8-Lane SH1 Southern Expressway & 4-Lane Waikato Expressway
    expyRoads.forEach((expyRoad) => {
      this.renderExpressway(ctx, expyRoad, weather);
    });

    // 2b-roundabout. Render Waikato End Approach + Clockwise Roundabout Junction ( )
    if (
      this.viewRight > MAP_CONFIG.waikatoPortalEndX - 300 &&
      this.viewLeft < MAP_CONFIG.roundaboutX + 400 &&
      this.viewBottom > MAP_CONFIG.roundaboutY - 500 &&
      this.viewTop < 3200
    ) {
      this.renderWaikatoRoundaboutJunction(ctx, weather);
    }

    ctx.fillStyle = asphaltColor;
    streetRoads.forEach((r) => {
      const rHalf = r.width / 2;
      if (r.direction === 'horizontal') {
        const hx1 = Math.max(r.x1, this.viewLeft - 300);
        const hx2 = Math.min(r.x2, this.viewRight + 300);
        if (hx2 > hx1) {
          ctx.fillRect(hx1, r.y1 - rHalf, hx2 - hx1, r.width);
        }
      } else if (r.district === 'taupo_highway') {
        const pts = TAUPO_HIGHWAY_POINTS.filter(
          (pt) => pt.y >= this.viewTop - 450 && pt.y <= this.viewBottom + 450
        );
        if (pts.length >= 2) {
          ctx.save();
          ctx.strokeStyle = asphaltColor;
          ctx.lineWidth = r.width;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
          ctx.restore();
        }
      } else {
        const vy1 = Math.max(r.y1, this.viewTop - 300);
        const vy2 = Math.min(r.y2, this.viewBottom + 300);
        if (vy2 > vy1) {
          ctx.fillRect(r.x1 - rHalf, vy1, r.width, vy2 - vy1);
        }
      }
    });

    // 2c. Render At-Grade Ramp Asphalt, White Edge Lines & Arrows cleanly with butt caps
    groundRamps.forEach((ramp) => {
      this.renderExpresswayRamp(ctx, ramp, weather, 'asphalt');
    });

    // 2d. Render NZTA Hatched Chevron Gores & Dashed Merge/Diverge Tapers at SH1 & Waikato Ramp Mouths
    this.renderExpresswayRampGores(ctx, weather);

    // 3. Road Markings: Center Lines (Yellow in NZ) & Lane Dividers (White dashed on 4+ lane only)
    // IMPORTANT: No road markings in the middle of intersections!
    const laneOffset = MAP_CONFIG.laneWidth;

    streetRoads.forEach((r) => {
      // Dedicated Long Highways (SH1 Thermal Explorer Hwy to Taupo & SH29 Tauranga Hwy)
      if (r.district === 'taupo_highway' || r.district === 'tauranga_highway') {
        this.renderRegionalHighwayMarkings(ctx, r);
        return;
      }

      // Customs Street dedicated One-Way Eastbound corridor
      if (r.name === 'Customs St') {
        this.renderCustomsStreetOneWay(ctx, r, intersections);
        return;
      }

      // Wellesley Street dedicated corridor (Bus Lane - Car Lane - Median - Car Lane - Bus Lane)
      if (r.name === 'Wellesley St') {
        this.renderWellesleyStreet(ctx, r, intersections, weather);
        return;
      }

      // Hobson Street dedicated One-Way Pedestrian & Transit corridor
      if (r.name === 'Hobson St') {
        this.renderHobsonStreet(ctx, r, intersections, weather);
        return;
      }

      if (r.direction === 'horizontal') {
        const isTwoLane = r.laneCount === 2;
        const roadInters = intersections
          .filter((inter) => Math.abs(inter.y - r.y1) < 20)
          .sort((a, b) => a.x - b.x);
        const spans = this.computeRoadBlockSpans(
          r.x1,
          r.x2,
          roadInters.map((i) => ({
            pos: i.x,
            clearance: this.getIntersectionHalfSizes(i).nsHalf + 28,
          })),
          isTwoLane ? 74 : 108
        );

        spans.forEach((span) => {
          const blockLen = span.end - span.start;
          if (blockLen < 20) return;

          // Solid Yellow Center Line (New Zealand standard)
          ctx.strokeStyle = '#eab308';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(span.start, r.y1);
          ctx.lineTo(span.end, r.y1);
          ctx.stroke();

          if (isTwoLane) {
            // 2-lane street: NO white dashed lane dividers; single centered lane arrows at ±23
            if (span.end - 45 > span.start + 25) {
              this.drawLaneMarking(ctx, span.end - 45, r.y1 - 23, 0, 'straight');
            }
            if (span.start + 45 < span.end - 25) {
              this.drawLaneMarking(ctx, span.start + 45, r.y1 + 23, Math.PI, 'straight');
            }
            if (blockLen > 280) {
              const midX = (span.start + span.end) / 2;
              this.drawLaneMarking(ctx, midX, r.y1 - 23, 0, 'straight');
              this.drawLaneMarking(ctx, midX, r.y1 + 23, Math.PI, 'straight');
            }
          } else {
            // 4-lane street: White Dashed Lane Dividers
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
            ctx.lineWidth = 2;
            ctx.setLineDash([16, 16]);
            ctx.beginPath();
            ctx.moveTo(span.start, r.y1 - laneOffset);
            ctx.lineTo(span.end, r.y1 - laneOffset);
            ctx.moveTo(span.start, r.y1 + laneOffset);
            ctx.lineTo(span.end, r.y1 + laneOffset);
            ctx.stroke();
            ctx.setLineDash([]);

            if (span.end - 65 > span.start + 30) {
              this.drawLaneMarking(ctx, span.end - 65, r.y1 - 58, 0, 'left');
              this.drawLaneMarking(ctx, span.end - 65, r.y1 - 18, 0, 'right');
            }
            if (span.start + 65 < span.end - 30) {
              this.drawLaneMarking(ctx, span.start + 65, r.y1 + 58, Math.PI, 'left');
              this.drawLaneMarking(ctx, span.start + 65, r.y1 + 18, Math.PI, 'right');
            }
            if (blockLen > 360) {
              const midX = (span.start + span.end) / 2;
              this.drawLaneMarking(ctx, midX, r.y1 - 58, 0, 'left');
              this.drawLaneMarking(ctx, midX, r.y1 - 18, 0, 'right');
              this.drawLaneMarking(ctx, midX, r.y1 + 58, Math.PI, 'left');
              this.drawLaneMarking(ctx, midX, r.y1 + 18, Math.PI, 'right');
            }
          }

          if (blockLen > 200) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
            ctx.font = isTwoLane ? 'bold 12px "Plus Jakarta Sans", sans-serif' : 'bold 15px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(
              isTwoLane ? `◄ ${r.name.toUpperCase()} (2-LANE) ►` : `◄ ${r.name.toUpperCase()} (DRIVE ON LEFT) ►`,
              (span.start + span.end) / 2,
              r.y1 - 6
            );
          }
        });
      } else {
        const isTwoLane = r.laneCount === 2;
        const roadInters = intersections
          .filter((inter) => Math.abs(inter.x - r.x1) < 20)
          .sort((a, b) => a.y - b.y);
        const spans = this.computeRoadBlockSpans(
          r.y1,
          r.y2,
          roadInters.map((i) => ({
            pos: i.y,
            clearance: this.getIntersectionHalfSizes(i).ewHalf + 28,
          })),
          isTwoLane ? 74 : 108
        );

        spans.forEach((span) => {
          const blockLen = span.end - span.start;
          if (blockLen < 20) return;

          // Solid Yellow Center Line (New Zealand standard)
          ctx.strokeStyle = '#eab308';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(r.x1, span.start);
          ctx.lineTo(r.x1, span.end);
          ctx.stroke();

          if (isTwoLane) {
            // 2-lane vertical street: NO white dashed lane dividers; single centered lane arrows at ±23
            if (span.end - 45 > span.start + 25) {
              this.drawLaneMarking(ctx, r.x1 - 23, span.end - 45, -Math.PI / 2, 'straight');
            }
            if (span.start + 45 < span.end - 25) {
              this.drawLaneMarking(ctx, r.x1 + 23, span.start + 45, Math.PI / 2, 'straight');
            }
            if (blockLen > 280) {
              const midY = (span.start + span.end) / 2;
              this.drawLaneMarking(ctx, r.x1 - 23, midY, -Math.PI / 2, 'straight');
              this.drawLaneMarking(ctx, r.x1 + 23, midY, Math.PI / 2, 'straight');
            }
          } else {
            // White Dashed Lane Dividers (2 lanes in each direction)
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
            ctx.lineWidth = 2;
            ctx.setLineDash([16, 16]);
            ctx.beginPath();
            ctx.moveTo(r.x1 - laneOffset, span.start);
            ctx.lineTo(r.x1 - laneOffset, span.end);
            ctx.moveTo(r.x1 + laneOffset, span.start);
            ctx.lineTo(r.x1 + laneOffset, span.end);
            ctx.stroke();
            ctx.setLineDash([]);

            const isBridgeApproachSpan =
              (r.name === 'Gillies Ave' || r.name === 'Victoria St (Ham)') && span.end > 2600;
            if (isBridgeApproachSpan) {
              if (span.end - 65 > span.start + 30) {
                this.drawLaneMarking(ctx, r.x1 + 54, span.end - 65, Math.PI / 2, 'right_only');
                this.drawLaneMarking(ctx, r.x1 + 18, span.end - 65, Math.PI / 2, 'right_only');
              }
              if (span.start + 65 < span.end - 30) {
                this.drawLaneMarking(ctx, r.x1 + 54, span.start + 65, Math.PI / 2, 'right_only');
                this.drawLaneMarking(ctx, r.x1 + 18, span.start + 65, Math.PI / 2, 'right_only');
              }
              if (span.end - 65 > span.start + 30) {
                this.drawLaneMarking(ctx, r.x1 - 54, span.start + 65, -Math.PI / 2, 'straight');
                this.drawLaneMarking(ctx, r.x1 - 18, span.start + 65, -Math.PI / 2, 'straight');
              }
              ctx.fillStyle = 'rgba(250, 204, 21, 0.85)';
              ctx.font = 'bold 9px monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('RIGHT TURN ONLY ↱', r.x1 + 36, span.end - 28);
            } else {
              if (span.end - 65 > span.start + 30) {
                this.drawLaneMarking(ctx, r.x1 - 54, span.end - 65, -Math.PI / 2, 'left');
                this.drawLaneMarking(ctx, r.x1 - 18, span.end - 65, -Math.PI / 2, 'right');
              }
              if (span.start + 65 < span.end - 30) {
                this.drawLaneMarking(ctx, r.x1 + 54, span.start + 65, Math.PI / 2, 'left');
                this.drawLaneMarking(ctx, r.x1 + 18, span.start + 65, Math.PI / 2, 'right');
              }
              if (blockLen > 360) {
                const midY = (span.start + span.end) / 2;
                this.drawLaneMarking(ctx, r.x1 - 54, midY, -Math.PI / 2, 'left');
                this.drawLaneMarking(ctx, r.x1 - 18, midY, -Math.PI / 2, 'right');
                this.drawLaneMarking(ctx, r.x1 + 54, midY, Math.PI / 2, 'left');
                this.drawLaneMarking(ctx, r.x1 + 18, midY, Math.PI / 2, 'right');
              }
            }
          }

          // Road Name Blade Text on Asphalt in center of block
          if (blockLen > 200) {
            ctx.save();
            ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
            ctx.font = isTwoLane ? 'bold 12px "Plus Jakarta Sans", sans-serif' : 'bold 15px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.translate(r.x1 - 6, (span.start + span.end) / 2);
            ctx.rotate(-Math.PI / 2);
            ctx.fillText(
              isTwoLane ? `▲ ${r.name.toUpperCase()} (2-LANE) ▼` : `▲ ${r.name.toUpperCase()} (DRIVE ON LEFT) ▼`,
              0,
              0
            );
            ctx.restore();
          }
        });
      }
    });

    // Clean out the middle of all visible intersections so no road markings are in the center
    ctx.fillStyle = asphaltColor;
    intersections.forEach((inter) => {
      if (
        inter.x < this.viewLeft - 200 ||
        inter.x > this.viewRight + 200 ||
        inter.y < this.viewTop - 200 ||
        inter.y > this.viewBottom + 200
      ) {
        return;
      }
      const { nsHalf, ewHalf } = this.getIntersectionHalfSizes(inter);
      ctx.fillRect(inter.x - nsHalf, inter.y - ewHalf, nsHalf * 2, ewHalf * 2);
    });

    // Harbour Bridge Guardrails on CBD vertical streets (y = 0..240; SH1 overbridges rendered in Step 7 above lower vehicles)
    streetRoads
      .filter((r) => r.direction === 'vertical' && r.district === 'cbd')
      .forEach((r) => {
        const rHalf = r.width / 2;
        const totalSw = swWidth + (r.name === 'Hobson St' ? 18 : 0);
        ctx.strokeStyle = weather === 'night' ? '#475569' : '#e2e8f0';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(r.x1 - rHalf - totalSw, 0);
        ctx.lineTo(r.x1 - rHalf - totalSw, 240);
        ctx.moveTo(r.x1 + rHalf + totalSw, 0);
        ctx.lineTo(r.x1 + rHalf + totalSw, 240);
        ctx.stroke();
      });

    // 5. Marked Pedestrian Crossings (Zebra Stripes & Stop Lines) at visible Intersections
    intersections.forEach((inter) => {
      if (
        inter.x < this.viewLeft - 200 ||
        inter.x > this.viewRight + 200 ||
        inter.y < this.viewTop - 200 ||
        inter.y > this.viewBottom + 200
      ) {
        return;
      }
      this.renderZebraCrossings(ctx, inter);
    });
  }

  private renderWaikatoRoundaboutJunction(ctx: CanvasRenderingContext2D, weather: WeatherType) {
    const rx = MAP_CONFIG.roundaboutX;
    const ry = MAP_CONFIG.roundaboutY;
    const rInner = MAP_CONFIG.roundaboutInnerR;
    const rOuter = MAP_CONFIG.roundaboutOuterR;
    const rLane = MAP_CONFIG.roundaboutLaneR;
    const asphalt = weather === 'night' ? '#111827' : weather === 'rainy' ? '#1e293b' : '#334155';
    const shoulder = weather === 'night' ? '#1e293b' : '#64748b';

    const strokeConnector = (width: number, color: string) => {
      ctx.beginPath();
      ctx.moveTo(WAIKATO_END_CONNECTOR_POINTS[0].x - 24, WAIKATO_END_CONNECTOR_POINTS[0].y);
      for (let i = 1; i < WAIKATO_END_CONNECTOR_POINTS.length; i++) {
        ctx.lineTo(WAIKATO_END_CONNECTOR_POINTS[i].x, WAIKATO_END_CONNECTOR_POINTS[i].y);
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineCap = 'butt';
      ctx.lineJoin = 'round';
      ctx.stroke();
    };

    ctx.save();
    // 1. Waikato End Curved Connector (Shoulder + Asphalt + Yellow Centerline)
    strokeConnector(136, shoulder);
    strokeConnector(116, asphalt);

    ctx.beginPath();
    ctx.moveTo(WAIKATO_END_CONNECTOR_POINTS[0].x - 24, WAIKATO_END_CONNECTOR_POINTS[0].y);
    for (let i = 1; i < WAIKATO_END_CONNECTOR_POINTS.length; i++) {
      ctx.lineTo(WAIKATO_END_CONNECTOR_POINTS[i].x, WAIKATO_END_CONNECTOR_POINTS[i].y);
    }
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 3;
    ctx.stroke();

    // 2. Roundabout Outer Shoulder & Asphalt Ring (Clockwise NZ Traffic)
    ctx.beginPath();
    ctx.arc(rx, ry, rOuter + 14, 0, Math.PI * 2);
    ctx.fillStyle = shoulder;
    ctx.fill();

    ctx.beginPath();
    ctx.arc(rx, ry, rOuter, 0, Math.PI * 2);
    ctx.fillStyle = asphalt;
    ctx.fill();

    // Carve clean approach throats for North (Taupo), East (Tauranga), and South (Waikato Expy)
    ctx.fillStyle = asphalt;
    ctx.fillRect(rx - 60, ry - rOuter - 28, 120, 48);
    ctx.fillRect(rx + rOuter - 20, ry - 60, 48, 120);
    ctx.fillRect(rx - 58, ry + rOuter - 20, 116, 48);

    // 3. White Dashed Roundabout Circulatory Lane Circle
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
    ctx.lineWidth = 2.5;
    ctx.setLineDash([16, 16]);
    ctx.beginPath();
    ctx.arc(rx, ry, rLane, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Clockwise Circulation Arrows (4 quadrants around circle)
    this.drawLaneMarking(ctx, rx - rLane, ry, -Math.PI / 2, 'straight');
    this.drawLaneMarking(ctx, rx, ry - rLane, 0, 'straight');
    this.drawLaneMarking(ctx, rx + rLane, ry, Math.PI / 2, 'straight');
    this.drawLaneMarking(ctx, rx, ry + rLane, Math.PI, 'straight');

    // Dashed White Give-Way Lines at entry approaches
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    // South entry (keep left -> right half heading North)
    ctx.moveTo(rx + 2, ry + rOuter + 2);
    ctx.lineTo(rx + 56, ry + rOuter + 2);
    // North entry (heading South -> west half)
    ctx.moveTo(rx - 56, ry - rOuter - 2);
    ctx.lineTo(rx - 2, ry - rOuter - 2);
    // East entry (heading West -> south half)
    ctx.moveTo(rx + rOuter + 2, ry + 2);
    ctx.lineTo(rx + rOuter + 2, ry + 56);
    ctx.stroke();
    ctx.setLineDash([]);

    // 4. Center Landscaped Green Island (#6B8C54) & Diagram Hub Labels
    ctx.beginPath();
    ctx.arc(rx, ry, rInner + 6, 0, Math.PI * 2);
    ctx.fillStyle = weather === 'night' ? '#334155' : '#cbd5e1';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(rx, ry, rInner, 0, Math.PI * 2);
    ctx.fillStyle = '#6B8C54';
    ctx.fill();

    ctx.fillStyle = '#15803d';
    ctx.beginPath();
    ctx.arc(rx, ry, 18, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 10px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('ROUNDABOUT ( )', rx, ry - 30);
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 9px monospace';
    ctx.fillText('KEEP LEFT ↻', rx, ry + 34);

    // Clear 3-Way Destination Placard matching user diagram
    const drawArmSign = (sx: number, sy: number, text: string, sub: string) => {
      ctx.fillStyle = '#065f46';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(sx - 98, sy - 16, 196, 32, 5);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(text, sx, sy - 4);
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 8.5px monospace';
      ctx.fillText(sub, sx, sy + 9);
    };
    drawArmSign(rx, ry - rOuter - 52, '↑ TAUPŌ (LAKE & DINING)', '45s WHEN 100 km/h · SUPER WINDING');
    drawArmSign(rx + rOuter + 128, ry - 64, 'TAURANGA (3×3 CBD) →', '1 MIN WHEN 100 km/h');
    drawArmSign(rx, ry + rOuter + 72, '↓ WAIKATO EXPY', '(HAMILTON & AUCKLAND)');

    ctx.restore();
  }

  private renderRegionalHighwayMarkings(ctx: CanvasRenderingContext2D, r: RoadSegment) {
    if (r.direction === 'vertical') {
      // Super-Winding SH1 Thermal Explorer Hwy North to Taupo (45 sec @ 100 km/h, 2-lane S-curves)
      const pts = TAUPO_HIGHWAY_POINTS.filter(
        (pt) => pt.y >= this.viewTop - 450 && pt.y <= this.viewBottom + 450
      );
      if (pts.length < 2) return;

      // Crisp white edge lines along winding shoulders
      ctx.save();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = 2.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const ex = pt.x + 54 * pt.ty;
        const ey = pt.y - 54 * pt.tx;
        if (idx === 0) ctx.moveTo(ex, ey);
        else ctx.lineTo(ex, ey);
      });
      ctx.stroke();

      ctx.beginPath();
      pts.forEach((pt, idx) => {
        const ex = pt.x - 54 * pt.ty;
        const ey = pt.y + 54 * pt.tx;
        if (idx === 0) ctx.moveTo(ex, ey);
        else ctx.lineTo(ex, ey);
      });
      ctx.stroke();

      // Dashed yellow passing centerline following every curve
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 3;
      ctx.setLineDash([28, 22]);
      ctx.beginPath();
      pts.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Rotated directional arrows, curve chevron boards & remaining time badges along visible points
      for (let i = 4; i < pts.length - 4; i += 10) {
        const pt = pts[i];
        this.drawLaneMarking(ctx, pt.x + 28 * pt.ty, pt.y - 28 * pt.tx, pt.angle, 'straight');
        this.drawLaneMarking(ctx, pt.x - 28 * pt.ty, pt.y + 28 * pt.tx, pt.angle + Math.PI, 'straight');

        // Draw yellow/black chevron curve markers on outer edge of sharp bends
        const pPrev = pts[Math.max(0, i - 3)];
        const pNext = pts[Math.min(pts.length - 1, i + 3)];
        let dAng = pNext.angle - pPrev.angle;
        while (dAng > Math.PI) dAng -= Math.PI * 2;
        while (dAng < -Math.PI) dAng += Math.PI * 2;
        if (Math.abs(dAng) > 0.11) {
          const outSign = dAng > 0 ? -1 : 1;
          const cx = pt.x + outSign * 74 * pt.ty;
          const cy = pt.y - outSign * 74 * pt.tx;
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(pt.angle);
          ctx.fillStyle = '#facc15';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 2;
          ctx.fillRect(-10, -5, 20, 10);
          ctx.strokeRect(-10, -5, 20, 10);
          ctx.restore();
        }

        if ((i - 4) % 20 === 0) {
          const secsNorth = Math.max(1, Math.round((TAUPO_HIGHWAY_ARC_LENGTH - pt.s) / 152.78));
          const secsSouth = Math.max(1, Math.round(pt.s / 152.78));
          ctx.save();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.56)';
          ctx.font = 'bold 11px monospace';
          ctx.textAlign = 'center';
          ctx.translate(pt.x + 78 * pt.ty, pt.y - 78 * pt.tx);
          ctx.rotate(pt.angle);
          ctx.fillText(`↑ TAUPŌ ${secsNorth}s · 100 km/h | ↓ ROUNDABOUT ${secsSouth}s`, 0, 0);
          ctx.restore();
        }
      }
      return;
    }

    // SH29 Tauranga Hwy East to Downtown Tauranga (y = 2100, 100 km/h, 2-lane, 1 min)
    const x1 = Math.max(r.x1, this.viewLeft - 300);
    const x2 = Math.min(r.x2, this.viewRight + 300);
    if (x2 <= x1) return;

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x1, r.y1 - 54);
    ctx.lineTo(x2, r.y1 - 54);
    ctx.moveTo(x1, r.y1 + 54);
    ctx.lineTo(x2, r.y1 + 54);
    ctx.stroke();

    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 3;
    ctx.setLineDash([24, 20]);
    const startDash = Math.floor(x1 / 44) * 44;
    ctx.beginPath();
    ctx.moveTo(startDash, r.y1);
    ctx.lineTo(x2, r.y1);
    ctx.stroke();
    ctx.setLineDash([]);

    const firstM = Math.max(r.x1 + 250, Math.floor(x1 / 650) * 650);
    for (let mx = firstM; mx <= Math.min(r.x2 - 200, x2); mx += 650) {
      this.drawLaneMarking(ctx, mx, r.y1 - 28, 0, 'straight');
      this.drawLaneMarking(ctx, mx, r.y1 + 28, Math.PI, 'straight');
      const secsEast = Math.max(2, Math.round((MAP_CONFIG.taurangaStartX - mx) / 152.78));
      const secsWest = Math.max(2, Math.round((mx - (MAP_CONFIG.roundaboutX + MAP_CONFIG.roundaboutOuterR)) / 152.78));
      ctx.fillStyle = 'rgba(255, 255, 255, 0.52)';
      ctx.font = 'bold 11px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`SH29 TAURANGA HWY · 100 km/h · TAURANGA ${secsEast}s →`, mx + 180, r.y1 - 68);
      ctx.fillText(`← ROUNDABOUT ${secsWest}s · 100 km/h`, mx + 180, r.y1 + 68);
    }
  }

  /**
   * Elevated Overbridges (y = 2648..2952 over 8-lane SH1 & Waikato Expy), Flyover Overpasses & Motorway Gantries
   * Drawn AFTER lower-deck vehicles so cars/buses passing underneath bridges are hidden cleanly.
   */
  private renderOverbridgesAndOverpasses(
    ctx: CanvasRenderingContext2D,
    roads: RoadSegment[],
    weather: WeatherType
  ) {
    const asphaltColor = weather === 'night' ? '#111827' : weather === 'rainy' ? '#1e293b' : '#334155';
    const sidewalkColor = weather === 'night' ? '#0a0f1d' : weather === 'rainy' ? '#64748b' : '#94a3b8';
    const paverColor = weather === 'night' ? '#1e293b' : weather === 'rainy' ? '#78716c' : '#d6d3d1';
    const swWidth = MAP_CONFIG.sidewalkWidth;
    const laneOffset = MAP_CONFIG.laneWidth;

    const bridgeTop = EXPRESSWAY_Y - 152;
    const bridgeHeight = 304;
    const bridgeMidY = EXPRESSWAY_Y;

    // 1. Opaque Expressway Overbridge Decks (6 CBD North-South bridges + Gillies Ave + Victoria St (Ham))
    roads
      .filter(
        (r) =>
          r.direction === 'vertical' &&
          (r.district === 'cbd' || r.name === 'Gillies Ave' || r.name === 'Victoria St (Ham)') &&
          r.x1 >= this.viewLeft - 250 &&
          r.x1 <= this.viewRight + 250
      )
      .forEach((r) => {
        const rHalf = r.width / 2;
        const totalSw = swWidth + (r.name === 'Hobson St' ? 18 : 0);
        const bridgeLeft = r.x1 - rHalf - totalSw;
        const bridgeWidth = r.width + totalSw * 2;

        // Bridge shadow cast East onto expressway lanes below
        ctx.fillStyle = 'rgba(0, 0, 0, 0.32)';
        ctx.fillRect(bridgeLeft + 8, bridgeTop, bridgeWidth, bridgeHeight);

        ctx.save();
        ctx.beginPath();
        ctx.rect(bridgeLeft, bridgeTop, bridgeWidth, bridgeHeight);
        ctx.clip();

        // Bridge sidewalk deck
        ctx.fillStyle = sidewalkColor;
        ctx.fillRect(bridgeLeft, bridgeTop, bridgeWidth, bridgeHeight);

        if (r.name === 'Hobson St') {
          ctx.fillStyle = paverColor;
          ctx.fillRect(bridgeLeft, bridgeTop, totalSw, bridgeHeight);
          ctx.fillRect(r.x1 + rHalf, bridgeTop, totalSw, bridgeHeight);
        }

        // Bridge asphalt deck
        ctx.fillStyle = asphaltColor;
        ctx.fillRect(r.x1 - rHalf, bridgeTop, r.width, bridgeHeight);

        if (r.name === 'Hobson St') {
          // 6-lane One-Way Southbound kerb & lane dividers
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(r.x1 - 93, bridgeTop);
          ctx.lineTo(r.x1 - 93, bridgeTop + bridgeHeight);
          ctx.moveTo(r.x1 + 93, bridgeTop);
          ctx.lineTo(r.x1 + 93, bridgeTop + bridgeHeight);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
          ctx.lineWidth = 2;
          ctx.setLineDash([16, 16]);
          ctx.beginPath();
          [-64, -32, 0, 32, 64].forEach((divOffset) => {
            ctx.moveTo(r.x1 + divOffset, bridgeTop);
            ctx.lineTo(r.x1 + divOffset, bridgeTop + bridgeHeight);
          });
          ctx.stroke();
          ctx.setLineDash([]);

          // 6-lane arrows & slow zone stencils on bridge deck
          this.drawLaneMarking(ctx, r.x1 - 80, bridgeMidY - 56, Math.PI / 2, 'right');
          this.drawLaneMarking(ctx, r.x1 - 48, bridgeMidY - 56, Math.PI / 2, 'straight');
          this.drawLaneMarking(ctx, r.x1 - 16, bridgeMidY - 56, Math.PI / 2, 'straight');
          this.drawLaneMarking(ctx, r.x1 + 16, bridgeMidY - 56, Math.PI / 2, 'straight');
          this.drawLaneMarking(ctx, r.x1 + 48, bridgeMidY - 56, Math.PI / 2, 'straight');
          this.drawLaneMarking(ctx, r.x1 + 80, bridgeMidY - 56, Math.PI / 2, 'left');

          [-80, -48, -16, 16, 48, 80].forEach((offset, idx) => {
            const lx = r.x1 + offset;
            const sy = bridgeMidY + 66;
            if (idx === 1 || idx === 4) {
              ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.arc(lx, sy, 11, 0, Math.PI * 2);
              ctx.stroke();
              ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
              ctx.font = '900 10px monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('30', lx, sy + 0.5);
            } else {
              ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
              ctx.font = '900 8px monospace';
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText('ONE', lx, sy - 10);
              ctx.fillText('WAY', lx, sy);
              ctx.font = 'bold 11px monospace';
              ctx.fillText('↓', lx, sy + 11);
            }
          });
        } else {
          // Solid Yellow Center Line
          ctx.strokeStyle = '#eab308';
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(r.x1, bridgeTop);
          ctx.lineTo(r.x1, bridgeTop + bridgeHeight);
          ctx.stroke();

          // White Dashed Lane Dividers
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
          ctx.lineWidth = 2;
          ctx.setLineDash([16, 16]);
          ctx.beginPath();
          ctx.moveTo(r.x1 - laneOffset, bridgeTop);
          ctx.lineTo(r.x1 - laneOffset, bridgeTop + bridgeHeight);
          ctx.moveTo(r.x1 + laneOffset, bridgeTop);
          ctx.lineTo(r.x1 + laneOffset, bridgeTop + bridgeHeight);
          ctx.stroke();
          ctx.setLineDash([]);

          if (r.name === 'Gillies Ave' || r.name === 'Victoria St (Ham)') {
            this.drawLaneMarking(ctx, r.x1 + 54, bridgeMidY, Math.PI / 2, 'right_only');
            this.drawLaneMarking(ctx, r.x1 + 18, bridgeMidY, Math.PI / 2, 'right_only');
            this.drawLaneMarking(ctx, r.x1 - 54, bridgeMidY, -Math.PI / 2, 'straight');
            this.drawLaneMarking(ctx, r.x1 - 18, bridgeMidY, -Math.PI / 2, 'straight');
          } else {
            this.drawLaneMarking(ctx, r.x1 - 58, bridgeMidY, -Math.PI / 2, 'left');
            this.drawLaneMarking(ctx, r.x1 - 18, bridgeMidY, -Math.PI / 2, 'right');
            this.drawLaneMarking(ctx, r.x1 + 58, bridgeMidY, Math.PI / 2, 'left');
            this.drawLaneMarking(ctx, r.x1 + 18, bridgeMidY, Math.PI / 2, 'right');
          }
        }

        // Bridge expansion joint seams at north & south deck edges
        ctx.strokeStyle = weather === 'night' ? 'rgba(148, 163, 184, 0.3)' : 'rgba(15, 23, 42, 0.25)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(bridgeLeft, bridgeTop + 1);
        ctx.lineTo(bridgeLeft + bridgeWidth, bridgeTop + 1);
        ctx.moveTo(bridgeLeft, bridgeTop + bridgeHeight - 1);
        ctx.lineTo(bridgeLeft + bridgeWidth, bridgeTop + bridgeHeight - 1);
        ctx.stroke();

        ctx.restore();

        // Concrete bridge parapets / guardrails flanking both sides of the overbridge
        ctx.strokeStyle = weather === 'night' ? '#475569' : '#e2e8f0';
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(bridgeLeft, bridgeTop);
        ctx.lineTo(bridgeLeft, bridgeTop + bridgeHeight);
        ctx.moveTo(bridgeLeft + bridgeWidth, bridgeTop);
        ctx.lineTo(bridgeLeft + bridgeWidth, bridgeTop + bridgeHeight);
        ctx.stroke();
      });

    // 2. Overpass Flyover Ramps rendered cleanly ABOVE lower Expressway & Entry Ramp vehicles
    EXPRESSWAY_RAMPS.filter((ramp) => ramp.isOverpass).forEach((ramp) => {
      const xs = ramp.points.map((p) => p.x);
      if (Math.max(...xs) < this.viewLeft - 200 || Math.min(...xs) > this.viewRight + 200) return;

      ctx.save();
      ctx.beginPath();
      if (ramp.id === 'waikato_nm_exit') {
        ctx.rect(5220, 2240, 560, 720);
      } else if (ramp.id === 'waikato_ham_wb_exit') {
        ctx.rect(106960, 2320, 580, 660);
      } else {
        ctx.rect(3060, 2300, 600, 700);
      }
      ctx.clip();
      this.renderExpresswayRamp(ctx, ramp, weather, 'shoulder');
      ctx.restore();

      this.renderExpresswayRamp(ctx, ramp, weather, 'asphalt');
    });

    // 3. Overhead NZTA Green Motorway Gantry Signs
    this.renderMotorwayGantries(ctx);
  }

  /**
   * 8-Lane SH1 Southern Expressway (0..5600) & 4-Lane Waikato Expressway (5600..108200 @ 110 km/h)
   */
  private renderExpressway(ctx: CanvasRenderingContext2D, r: RoadSegment, weather: WeatherType) {
    const x1 = Math.max(r.x1, this.viewLeft - 300);
    const x2 = Math.min(r.x2, this.viewRight + 300);
    if (x2 <= x1) return;

    const halfW = r.width / 2;
    const expyFill = weather === 'night' ? '#111827' : weather === 'rainy' ? '#1e293b' : '#2d3a4f';

    // Outer gravel / motorway shoulder verge
    ctx.fillStyle = weather === 'night' ? '#090d16' : '#475569';
    ctx.fillRect(x1, r.y1 - halfW - 14, x2 - x1, r.width + 28);

    // Main asphalt deck
    ctx.fillStyle = expyFill;
    ctx.fillRect(x1, r.y1 - halfW, x2 - x1, r.width);

    if (r.id === 'expy_waikato') {
      // 4-lane divided Waikato Expressway (2 lanes EB + 24px Jersey Barrier + 2 lanes WB @ 110 km/h)
      // Break outer white lines cleanly at Hamilton ramp mouths (waikato_ham_exit, waikato_ham_eb_entry, waikato_ham_entry)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 3;
      ctx.setLineDash([]);
      const strokeSegmentedEdge = (y: number, gaps: [number, number][]) => {
        let cur = r.x1;
        for (const [ga, gb] of gaps) {
          const s = Math.max(cur, x1);
          const e = Math.min(ga, x2);
          if (e > s) {
            ctx.moveTo(s, y);
            ctx.lineTo(e, y);
          }
          cur = Math.max(cur, gb);
        }
        const tailS = Math.max(cur, x1);
        if (x2 > tailS) {
          ctx.moveTo(tailS, y);
          ctx.lineTo(x2, y);
        }
      };
      ctx.beginPath();
      strokeSegmentedEdge(r.y1 - 99, [
        [104350, 104650],
        [106960, 107290],
      ]);
      strokeSegmentedEdge(r.y1 + 99, [[105470, 105800]]);
      ctx.stroke();

      // Central Concrete Jersey Barrier
      ctx.fillStyle = weather === 'night' ? '#334155' : '#94a3b8';
      ctx.fillRect(x1, r.y1 - 12, x2 - x1, 24);
      ctx.fillStyle = weather === 'night' ? '#475569' : '#cbd5e1';
      ctx.fillRect(x1, r.y1 - 4, x2 - x1, 8);

      // Yellow inner median lines
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(x1, r.y1 - 14);
      ctx.lineTo(x2, r.y1 - 14);
      ctx.moveTo(x1, r.y1 + 14);
      ctx.lineTo(x2, r.y1 + 14);
      ctx.stroke();

      // 1 dashed white lane divider each way
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
      ctx.lineWidth = 2;
      ctx.setLineDash([24, 24]);
      const startDash = Math.floor(x1 / 48) * 48;
      ctx.beginPath();
      ctx.moveTo(startDash, r.y1 - 56);
      ctx.lineTo(x2, r.y1 - 56);
      ctx.moveTo(startDash, r.y1 + 56);
      ctx.lineTo(x2, r.y1 + 56);
      ctx.stroke();
      ctx.setLineDash([]);

      // Waikato Portal Ramp Band (107550..108150 rising smoothly from trench to roundabout approach)
      if (x2 > MAP_CONFIG.waikatoPortalStartX) {
        const px1 = Math.max(x1, MAP_CONFIG.waikatoPortalStartX);
        const px2 = Math.min(x2, MAP_CONFIG.waikatoPortalEndX);
        if (px2 > px1) {
          ctx.fillStyle = 'rgba(248, 250, 252, 0.14)';
          ctx.fillRect(px1, r.y1 - 102, px2 - px1, 204);
          ctx.strokeStyle = '#cbd5e1';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.moveTo(px1, r.y1 - 105);
          ctx.lineTo(px1, r.y1 + 105);
          ctx.stroke();
        }
      }

      // Repeating arrows & 110 km/h + Hamilton ETA stencils only in visible viewport
      const firstM = Math.max(5850, Math.floor(x1 / 600) * 600);
      for (let mx = firstM; mx <= Math.min(r.x2 - 200, x2); mx += 600) {
        [-74, -36].forEach((dy) => this.drawLaneMarking(ctx, mx, r.y1 + dy, 0, 'straight'));
        [36, 74].forEach((dy) => this.drawLaneMarking(ctx, mx, r.y1 + dy, Math.PI, 'straight'));

        const minsToHam = Math.max(0.5, ((105220 - mx) / 10086)).toFixed(1);
        const minsToNm = Math.max(0.5, ((mx - 4870) / 10086)).toFixed(1);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
        ctx.font = 'bold 12px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(
          mx > 105220
            ? 'ROUNDABOUT AHEAD · TAUPŌ 13m / TAURANGA 5m →'
            : `WAIKATO EXPY · 110 km/h · HAMILTON ${minsToHam} MIN →`,
          mx + 220,
          r.y1 - 55
        );
        ctx.fillText(`← WAIKATO EXPY · 110 km/h · NEWMARKET ${minsToNm} MIN`, mx + 220, r.y1 + 55);
      }
      return;
    }

    // 8-lane SH1 Southern Expressway
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3;
    ctx.setLineDash([]);
    ctx.beginPath();
    // North edge (Eastbound): openings at kroad_entry (3195..3520), newmarket_exit (3660..3995), and waikato_nm_entry (5300..5600)
    ctx.moveTo(r.x1, r.y1 - 135);
    ctx.lineTo(3195, r.y1 - 135);
    ctx.moveTo(3520, r.y1 - 135);
    ctx.lineTo(3660, r.y1 - 135);
    ctx.moveTo(3995, r.y1 - 135);
    ctx.lineTo(5300, r.y1 - 135);
    // South edge (Westbound): opening at newmarket_entry (3500..3915) and waikato_nm_exit
    ctx.moveTo(r.x1, r.y1 + 135);
    ctx.lineTo(3500, r.y1 + 135);
    ctx.moveTo(3915, r.y1 + 135);
    ctx.lineTo(r.x2, r.y1 + 135);
    ctx.stroke();

    // Central Concrete Jersey Barrier (24px median: y1 - 12 to y1 + 12)
    ctx.fillStyle = weather === 'night' ? '#334155' : '#94a3b8';
    ctx.fillRect(x1, r.y1 - 12, x2 - x1, 24);
    ctx.fillStyle = weather === 'night' ? '#475569' : '#cbd5e1';
    ctx.fillRect(x1, r.y1 - 4, x2 - x1, 8);

    // Solid yellow inner shoulder lines flanking the median barrier
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x1, r.y1 - 14);
    ctx.lineTo(x2, r.y1 - 14);
    ctx.moveTo(x1, r.y1 + 14);
    ctx.lineTo(x2, r.y1 + 14);
    ctx.stroke();

    // 3 dashed white lane dividers on North (Eastbound) & 3 on South (Westbound) = 8 lanes total!
    const northDividers = [-108, -76, -44];
    const southDividers = [44, 76, 108];
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.lineWidth = 2;
    ctx.setLineDash([22, 22]);
    ctx.beginPath();
    [...northDividers, ...southDividers].forEach((dy) => {
      ctx.moveTo(x1, r.y1 + dy);
      ctx.lineTo(x2, r.y1 + dy);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Lane directional arrows & 100 km/h pavement stencils along clear motorway spans
    const eastLaneCenters = [-124, -92, -60, -28];
    const westLaneCenters = [28, 60, 92, 124];
    const markerXs = [180, 725, 1275, 2400, 3050, 3600, 4150, 4700, 5250];

    markerXs.forEach((mx) => {
      if (mx < x1 - 300 || mx > x2 + 300) return;
      eastLaneCenters.forEach((dy) => {
        this.drawLaneMarking(ctx, mx, r.y1 + dy, 0, 'straight');
      });
      westLaneCenters.forEach((dy) => {
        this.drawLaneMarking(ctx, mx, r.y1 + dy, Math.PI, 'straight');
      });

      // SH1 100 km/h motorway shield text on asphalt
      ctx.fillStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.font = 'bold 13px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('SH1 EXPRESSWAY · 100 →', mx + 120, r.y1 - 76);
      ctx.fillText('← SH1 EXPRESSWAY · 100', mx + 120, r.y1 + 76);
    });
  }

  /**
   * Curved Entry & Exit Motorway Slip Ramps (K' Rd East <-> SH1 <-> Newmarket 2x2)
   * Rendered along a C1-smooth midpoint quadratic spline.
   */
  private renderExpresswayRamp(
    ctx: CanvasRenderingContext2D,
    ramp: ExpresswayRamp,
    weather: WeatherType,
    pass: 'shoulder' | 'asphalt' | 'full' = 'full'
  ) {
    if (ramp.points.length < 2) return;

    const strokePath = () => {
      const pts = ramp.points;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      if (pts.length === 2) {
        ctx.lineTo(pts[1].x, pts[1].y);
        return;
      }
      for (let i = 1; i < pts.length - 1; i++) {
        const midX = (pts[i].x + pts[i + 1].x) / 2;
        const midY = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
      }
      ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);
    };

    ctx.save();
    ctx.lineCap = 'butt';
    ctx.lineJoin = 'round';

    const rampAsphalt = ramp.isOverpass
      ? weather === 'night'
        ? '#111827'
        : weather === 'rainy'
        ? '#1e293b'
        : '#334155'
      : weather === 'night'
      ? '#111827'
      : weather === 'rainy'
      ? '#1e293b'
      : '#2d3a4f';

    if (pass === 'shoulder' || pass === 'full') {
      // Overpass drop shadow over lower motorway lanes
      if (ramp.isOverpass) {
        ctx.save();
        ctx.translate(6, 8);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = ramp.width + 14;
        strokePath();
        ctx.stroke();
        ctx.restore();
      }

      // Concrete bridge deck / shoulder curb
      ctx.strokeStyle = ramp.isOverpass
        ? weather === 'night'
          ? '#475569'
          : '#cbd5e1'
        : weather === 'night'
        ? '#1e293b'
        : '#475569';
      ctx.lineWidth = ramp.width + 12;
      strokePath();
      ctx.stroke();
    }

    if (pass === 'asphalt' || pass === 'full') {
      // Ramp asphalt carriageway
      ctx.strokeStyle = rampAsphalt;
      ctx.lineWidth = ramp.width;
      strokePath();
      ctx.stroke();

      // Crisp outer edge white lines on the slip lane (open-ended because lineCap = 'butt')
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.lineWidth = ramp.width - 6;
      strokePath();
      ctx.stroke();

      ctx.strokeStyle = rampAsphalt;
      ctx.lineWidth = ramp.width - 11;
      strokePath();
      ctx.stroke();

      // Forward directional arrows along the ramp curve
      for (let i = 1; i < ramp.points.length - 1; i++) {
        const pPrev = ramp.points[i - 1];
        const pCurr = ramp.points[i];
        const pNext = ramp.points[i + 1];
        const segLen = Math.hypot(pNext.x - pPrev.x, pNext.y - pPrev.y);
        if (segLen > 120 && i % 2 === 1) {
          const angle = Math.atan2(pNext.y - pPrev.y, pNext.x - pPrev.x);
          this.drawLaneMarking(ctx, pCurr.x, pCurr.y, angle, 'straight');
        }
      }

      // Ramp label badge near midpoint
      const midIdx = Math.floor(ramp.points.length / 2);
      const mp = ramp.points[midIdx];
      ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ramp.shortLabel, mp.x, mp.y - ramp.width / 2 - 14);
    }

    ctx.restore();
  }

  /**
   * Hatched Chevron Motorway Gores & Tapered Merge/Diverge Lanes at SH1 Ramp Junctions
   */
  private renderExpresswayRampGores(ctx: CanvasRenderingContext2D, weather: WeatherType) {
    const expyFill = weather === 'night' ? '#111827' : weather === 'rainy' ? '#1e293b' : '#2d3a4f';

    const drawChevronGore = (
      apronPts: { x: number; y: number }[],
      taperStart: { x: number; y: number },
      taperEnd: { x: number; y: number },
      tip: { x: number; y: number },
      pMainline: { x: number; y: number },
      pRamp: { x: number; y: number },
      hatchStepSign: number
    ) => {
      ctx.save();

      // 1. Clean tarmac flare apron removing shoulder seams & overlap edge stubs
      ctx.fillStyle = expyFill;
      ctx.beginPath();
      ctx.moveTo(apronPts[0].x, apronPts[0].y);
      for (let i = 1; i < apronPts.length; i++) {
        ctx.lineTo(apronPts[i].x, apronPts[i].y);
      }
      ctx.closePath();
      ctx.fill();

      // 2. Dashed white merge/diverge continuation line along mainline outer edge
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([14, 14]);
      ctx.beginPath();
      ctx.moveTo(taperStart.x, taperStart.y);
      ctx.lineTo(taperEnd.x, taperEnd.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // 3. Hatched White Chevron Gore Triangle (V-shaped painted traffic island)
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      ctx.lineTo(pMainline.x, pMainline.y);
      ctx.lineTo(pRamp.x, pRamp.y);
      ctx.closePath();
      ctx.fillStyle = expyFill;
      ctx.fill();
      ctx.clip();

      const minX = Math.min(tip.x, pMainline.x, pRamp.x) - 60;
      const maxX = Math.max(tip.x, pMainline.x, pRamp.x) + 60;
      const minY = Math.min(tip.y, pMainline.y, pRamp.y) - 60;
      const maxY = Math.max(tip.y, pMainline.y, pRamp.y) + 60;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 3.2;
      for (let d = minX; d <= maxX + 120; d += 14) {
        ctx.beginPath();
        ctx.moveTo(d, minY);
        ctx.lineTo(d + hatchStepSign * (maxY - minY), maxY);
        ctx.stroke();
      }
      ctx.restore();

      // 4. Crisp solid white V-borders around the chevron gore
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.8;
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      ctx.moveTo(pMainline.x, pMainline.y);
      ctx.lineTo(tip.x, tip.y);
      ctx.lineTo(pRamp.x, pRamp.y);
      ctx.stroke();

      ctx.restore();
    };

    // 1. Newmarket Off-Ramp Diverge Gore (Eastbound SH1 -> Gillies Ave)
    drawChevronGore(
      [
        { x: 3655, y: 2663 },
        { x: 3845, y: 2663 },
        { x: 3995, y: 2666 },
        { x: 3995, y: 2622 },
        { x: 3905, y: 2646 },
        { x: 3785, y: 2658 },
      ],
      { x: 3660, y: 2665 },
      { x: 3845, y: 2665 },
      { x: 3845, y: 2665 },
      { x: 3995, y: 2665 },
      { x: 3995, y: 2622 },
      -1
    );

    // 2. K' Rd Entry Ramp Merge Gore (K' Rd -> Eastbound SH1)
    drawChevronGore(
      [
        { x: 3195, y: 2666 },
        { x: 3520, y: 2663 },
        { x: 3355, y: 2658 },
        { x: 3195, y: 2606 },
      ],
      { x: 3355, y: 2665 },
      { x: 3520, y: 2665 },
      { x: 3355, y: 2665 },
      { x: 3195, y: 2665 },
      { x: 3195, y: 2606 },
      1
    );

    // 3. Newmarket Entry Ramp Merge Gore (Gillies Ave -> Westbound SH1)
    drawChevronGore(
      [
        { x: 3500, y: 2937 },
        { x: 3915, y: 2934 },
        { x: 3915, y: 2982 },
        { x: 3735, y: 2942 },
      ],
      { x: 3500, y: 2935 },
      { x: 3735, y: 2935 },
      { x: 3735, y: 2935 },
      { x: 3915, y: 2935 },
      { x: 3915, y: 2982 },
      1
    );
    // 4. Waikato Expy Newmarket On-Ramp Merge Gore (Broadway -> Waikato EB)
    drawChevronGore(
      [
        { x: 5280, y: 2682 },
        { x: 5580, y: 2685 },
        { x: 5580, y: 2700 },
        { x: 5280, y: 2648 },
      ],
      { x: 5400, y: 2692 },
      { x: 5580, y: 2692 },
      { x: 5400, y: 2692 },
      { x: 5280, y: 2692 },
      { x: 5280, y: 2652 },
      1
    );

    // 5. Waikato Expy Hamilton Off-Ramp Diverge Gore (Waikato EB -> Bridge St)
    drawChevronGore(
      [
        { x: 104350, y: 2696 },
        { x: 104650, y: 2696 },
        { x: 104650, y: 2642 },
        { x: 104480, y: 2688 },
      ],
      { x: 104350, y: 2698 },
      { x: 104510, y: 2698 },
      { x: 104510, y: 2698 },
      { x: 104650, y: 2698 },
      { x: 104650, y: 2642 },
      -1
    );

    // 6. Waikato Expy Hamilton West On-Ramp Merge Gore (Victoria St -> Waikato WB)
    drawChevronGore(
      [
        { x: 105470, y: 2900 },
        { x: 105800, y: 2900 },
        { x: 105800, y: 2948 },
        { x: 105640, y: 2908 },
      ],
      { x: 105470, y: 2901 },
      { x: 105660, y: 2901 },
      { x: 105660, y: 2901 },
      { x: 105800, y: 2901 },
      { x: 105800, y: 2946 },
      1
    );

    // 7. Waikato Expy Hamilton East On-Ramp Merge Gore (Grey St -> Waikato EB)
    drawChevronGore(
      [
        { x: 106960, y: 2700 },
        { x: 107290, y: 2700 },
        { x: 107140, y: 2692 },
        { x: 106960, y: 2652 },
      ],
      { x: 107110, y: 2701 },
      { x: 107290, y: 2701 },
      { x: 107110, y: 2701 },
      { x: 106960, y: 2701 },
      { x: 106960, y: 2652 },
      1
    );
  }

  /**
   * Green NZTA Overhead Motorway Gantry Signs for SH1, Waikato Expy & Hamilton
   */
  private renderMotorwayGantries(ctx: CanvasRenderingContext2D) {
    const gantries = [
      { x: 2820, y: 2305, title: 'SH1 EXPRESSWAY →', sub: 'NEWMARKET · 8 LANES' },
      { x: 3740, y: 2610, title: 'TO NEWMARKET ↗', sub: 'GILLIES AVE OFF-RAMP (LEFT TURN)' },
      { x: 4550, y: 2610, title: 'TO WAIKATO EXPY →', sub: 'SH1 / HAMILTON 110 km/h' },
      { x: 5050, y: 2450, title: 'WAIKATO EXPY EAST →', sub: 'HAMILTON 10 MIN · 110 km/h' },
      { x: 5820, y: 2610, title: 'WAIKATO EXPRESSWAY →', sub: 'HAMILTON (10 MIN) · 110 km/h' },
      { x: 3820, y: 2985, title: '← TO CITY CENTRE', sub: 'SH1 WESTBOUND ON-RAMP' },
      { x: 4385, y: 3045, title: 'TO CITY CENTRE ↱', sub: 'BOTH LANES RIGHT TURN ONLY' },
      { x: 104280, y: 2610, title: 'HAMILTON ENTRY ↗', sub: 'BRIDGE ST OFF-RAMP · 2-LANE GRID' },
      { x: 105750, y: 3045, title: '← TO AUCKLAND (110)', sub: 'VICTORIA ST → WAIKATO EXPY WEST' },
      { x: 106820, y: 2235, title: 'HAMILTON EAST RAMPS', sub: '↘ ROUNDABOUT / TAUPŌ / TAURANGA' },
      { x: 107440, y: 2985, title: '↖ HAMILTON ENTRY', sub: 'WB FLYOVER → BRIDGE ST / GREY ST' },
      { x: 107720, y: 2645, title: 'ROUNDABOUT AHEAD ↻', sub: '↑ TAUPŌ (45s@100) · → TAURANGA (1m@100)' },
      { x: 108850, y: 1700, title: '↑ TAUPŌ SUPER WINDING', sub: '45 SEC @ 100 km/h · SH1 NORTH' },
      { x: TAUPO_HIGHWAY_POINTS[Math.floor(TAUPO_HIGHWAY_POINTS.length * 0.45)].x, y: TAUPO_HIGHWAY_POINTS[Math.floor(TAUPO_HIGHWAY_POINTS.length * 0.45)].y, title: 'SH1 SWITCHBACKS · TAUPŌ ↑', sub: '25 SEC NORTH @ 100 km/h' },
      { x: 108850, y: MAP_CONFIG.taupoTownY + 200, title: 'WELCOME TO TAUPŌ 3×3', sub: '3×3 CBD · LAKE TERRACE RESTAURANTS (50)' },
      { x: 109350, y: 1985, title: 'SH29 TAURANGA HWY →', sub: '1 MIN @ 100 km/h · DOWNTOWN 3×3' },
      { x: 113600, y: 1985, title: 'DOWNTOWN TAURANGA →', sub: '30 SEC @ 100 km/h' },
      { x: 117800, y: 1985, title: 'TAURANGA CBD 3×3 →', sub: 'CAMERON RD · WILLOW ST · THE STRAND' },
    ];

    gantries.forEach((g) => {
      if (
        g.x < this.viewLeft - 240 ||
        g.x > this.viewRight + 240 ||
        g.y < this.viewTop - 240 ||
        g.y > this.viewBottom + 240
      ) {
        return;
      }
      ctx.save();
      ctx.fillStyle = '#065f46';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(g.x - 108, g.y - 22, 216, 38, 6);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 11px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(g.title, g.x, g.y - 9);

      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 9px monospace';
      ctx.fillText(g.sub, g.x, g.y + 6);
      ctx.restore();
    });
  }

  /**
   * Helper to partition road span into segments between intersections
   */
  private computeRoadBlockSpans(
    rStart: number,
    rEnd: number,
    inters: { pos: number; clearance?: number }[],
    defaultClearance: number
  ): Array<{ start: number; end: number }> {
    const spans: Array<{ start: number; end: number }> = [];
    let current = rStart;
    inters.forEach((i) => {
      const c = i.clearance ?? defaultClearance;
      const blockEnd = i.pos - c;
      if (blockEnd > current + 15) {
        spans.push({ start: current, end: blockEnd });
      }
      current = i.pos + c;
    });
    if (rEnd > current + 15) {
      spans.push({ start: current, end: rEnd });
    }
    return spans;
  }

  /**
   * Universal Pavement Lane Direction Marking
   */
  private drawLaneMarking(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    laneType: 'left' | 'right' | 'straight' | 'right_only' | 'left_only'
  ) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // High-visibility crisp white painted thermoplastic markings
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (laneType === 'right_only') {
      // Dedicated Right-Turn-Only Arrow (no straight stem)
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(0, 0);
      ctx.quadraticCurveTo(6, 0, 6, 13);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(6, 20);
      ctx.lineTo(0, 11);
      ctx.lineTo(12, 11);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
      return;
    }

    if (laneType === 'left_only') {
      // Dedicated Left-Turn-Only Arrow (no straight stem)
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(0, 0);
      ctx.quadraticCurveTo(6, 0, 6, -13);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(6, -20);
      ctx.lineTo(0, -11);
      ctx.lineTo(12, -11);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
      return;
    }

    // 1. Straight Ahead Arrow (pointing forward along +X)
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.lineTo(14, 0);
    ctx.stroke();

    // Forward arrowhead at (22, 0)
    ctx.beginPath();
    ctx.moveTo(22, 0);
    ctx.lineTo(12, -6);
    ctx.lineTo(12, 6);
    ctx.closePath();
    ctx.fill();

    if (laneType === 'left') {
      // 2. Left Turn Branch Arrow: branches towards -Y (driver's left)
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.quadraticCurveTo(2, -4, 2, -14);
      ctx.stroke();

      // Left arrowhead at (2, -20)
      ctx.beginPath();
      ctx.moveTo(2, -20);
      ctx.lineTo(-4, -12);
      ctx.lineTo(8, -12);
      ctx.closePath();
      ctx.fill();
    } else if (laneType === 'right') {
      // 3. Right Turn Branch Arrow: branches towards +Y (driver's right)
      ctx.beginPath();
      ctx.moveTo(-4, 0);
      ctx.quadraticCurveTo(2, 4, 2, 14);
      ctx.stroke();

      // Right arrowhead at (2, 20)
      ctx.beginPath();
      ctx.moveTo(2, 20);
      ctx.lineTo(-4, 12);
      ctx.lineTo(8, 12);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Wellesley Street Corridor
   * Structure: Bus Lane - Car Lane - Median - Car Lane - Bus Lane
   */
  private renderWellesleyStreet(
    ctx: CanvasRenderingContext2D,
    r: RoadSegment,
    intersections: IntersectionSignal[],
    weather: WeatherType
  ) {
    const halfRoad = MAP_CONFIG.roadWidth / 2; // 80
    const roadInters = intersections
      .filter((inter) => Math.abs(inter.y - r.y1) < 20)
      .sort((a, b) => a.x - b.x);
    const spans = this.computeRoadBlockSpans(
      r.x1,
      r.x2,
      roadInters.map((i) => ({
        pos: i.x,
        clearance: i.northSouthStreet === 'Hobson St' ? 128 : 108,
      })),
      108
    );

    const busLaneFill =
      weather === 'night'
        ? 'rgba(6, 78, 59, 0.55)'
        : weather === 'rainy'
        ? 'rgba(21, 128, 61, 0.45)'
        : 'rgba(22, 163, 74, 0.38)';
    const medianFill = weather === 'night' ? '#1e293b' : '#475569';

    spans.forEach((span) => {
      const blockLen = span.end - span.start;
      if (blockLen < 20) return;

      // A. TINTED BUS LANES (Within block ONLY - never in intersections)
      ctx.fillStyle = busLaneFill;
      // North Bus Lane (Eastbound outer: y1 - 80 to y1 - 44)
      ctx.fillRect(span.start, r.y1 - halfRoad, blockLen, 36);
      // South Bus Lane (Westbound outer: y1 + 44 to y1 + 80)
      ctx.fillRect(span.start, r.y1 + 44, blockLen, 36);

      // B. SOLID WHITE BUS LANE DEMARCATION LINES
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.setLineDash([]);
      ctx.beginPath();
      // Line dividing North Bus Lane and North Car Lane
      ctx.moveTo(span.start, r.y1 - 44);
      ctx.lineTo(span.end, r.y1 - 44);
      // Line dividing South Car Lane and South Bus Lane
      ctx.moveTo(span.start, r.y1 + 44);
      ctx.lineTo(span.end, r.y1 + 44);
      ctx.stroke();

      // C. CENTRAL MEDIAN ISLAND (Within block ONLY - never in intersections)
      ctx.fillStyle = medianFill;
      ctx.fillRect(span.start, r.y1 - 10, blockLen, 20);

      // Double solid yellow borders on both sides of median
      ctx.strokeStyle = '#eab308';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(span.start, r.y1 - 10);
      ctx.lineTo(span.end, r.y1 - 10);
      ctx.moveTo(span.start, r.y1 + 10);
      ctx.lineTo(span.end, r.y1 + 10);
      ctx.stroke();

      // Diagonal hazard hatching stripes across the median island
      ctx.strokeStyle = 'rgba(234, 179, 8, 0.85)';
      ctx.lineWidth = 2;
      for (let x = span.start + 14; x < span.end - 14; x += 22) {
        ctx.beginPath();
        ctx.moveTo(x - 8, r.y1 + 9);
        ctx.lineTo(x + 8, r.y1 - 9);
        ctx.stroke();
      }

      // Median text label
      if (blockLen > 160) {
        ctx.fillStyle = 'rgba(254, 240, 138, 0.8)';
        ctx.font = 'bold 9px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('MEDIAN', (span.start + span.end) / 2, r.y1);
      }

      // D. BUS LANE STENCIL MARKINGS (STACKED LANE / BUS)
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      if (blockLen > 140) {
        const midX = (span.start + span.end) / 2;
        ctx.font = '900 13px "Plus Jakarta Sans", monospace';

        // North Bus Lane (Eastbound: Stacked LANE / BUS)
        ctx.fillText('LANE', midX, r.y1 - 70);
        ctx.fillText('BUS', midX, r.y1 - 54);

        // South Bus Lane (Westbound: Stacked LANE / BUS)
        ctx.fillText('LANE', midX, r.y1 + 54);
        ctx.fillText('BUS', midX, r.y1 + 70);
      }

      // E. CAR LANES (GENERAL TRAFFIC) STENCIL MARKINGS & LANE ARROWS
      if (span.end - 65 > span.start + 25) {
        this.drawLaneMarking(ctx, span.end - 65, r.y1 - 27, 0, 'right');
      }
      if (span.start + 65 < span.end - 25) {
        this.drawLaneMarking(ctx, span.start + 65, r.y1 + 27, Math.PI, 'right');
      }

      // F. CORRIDOR BANNER TEXT
      if (blockLen > 240) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
        ctx.font = 'bold 13px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          `◄ WELLESLEY ST (BUS · CAR · MEDIAN · CAR · BUS) ►`,
          (span.start + span.end) / 2,
          r.y1 - halfRoad - 6
        );
      }
    });
  }

  /**
   * Customs Street One-Way Eastbound Corridor (→)
   * 2 wide Eastbound lanes separated by white dashed divider (no opposing traffic)
   */
  private renderCustomsStreetOneWay(
    ctx: CanvasRenderingContext2D,
    r: RoadSegment,
    intersections: IntersectionSignal[]
  ) {
    const roadInters = intersections
      .filter((inter) => Math.abs(inter.y - r.y1) < 20)
      .sort((a, b) => a.x - b.x);
    const spans = this.computeRoadBlockSpans(
      r.x1,
      r.x2,
      roadInters.map((i) => ({
        pos: i.x,
        clearance: i.northSouthStreet === 'Hobson St' ? 128 : 108,
      })),
      108
    );

    spans.forEach((span) => {
      const blockLen = span.end - span.start;
      if (blockLen < 20) return;

      // Dashed white lane divider between North & South Eastbound lanes (no yellow line on 1-way street)
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([18, 16]);
      ctx.beginPath();
      ctx.moveTo(span.start, r.y1);
      ctx.lineTo(span.end, r.y1);
      ctx.stroke();
      ctx.setLineDash([]);

      // Solid white edge lines along kerbs
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(span.start, r.y1 - 74);
      ctx.lineTo(span.end, r.y1 - 74);
      ctx.moveTo(span.start, r.y1 + 74);
      ctx.lineTo(span.end, r.y1 + 74);
      ctx.stroke();

      // Eastbound lane arrows in BOTH lanes (all traffic goes East →)
      if (span.end - 65 > span.start + 30) {
        this.drawLaneMarking(ctx, span.end - 65, r.y1 - 38, 0, 'left');
        this.drawLaneMarking(ctx, span.end - 65, r.y1 + 38, 0, 'right');
      }
      if (blockLen > 300) {
        const midX = (span.start + span.end) / 2;
        this.drawLaneMarking(ctx, midX + 55, r.y1 - 38, 0, 'left');
        this.drawLaneMarking(ctx, midX + 55, r.y1 + 38, 0, 'right');

        // Crisp ONE WAY → pavement markings
        ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        ctx.font = '900 11px monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('ONE WAY →', midX - 45, r.y1 - 38);
        ctx.fillText('ONE WAY →', midX - 45, r.y1 + 38);
      }

      if (blockLen > 200) {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.font = 'bold 14px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`CUSTOMS ST (ONE WAY →)`, (span.start + span.end) / 2, r.y1 - 12);
      }
    });
  }

  /**
   * Hobson Street Pedestrian Promenade Sidewalks (wider brick/stone walkway, no trees or benches)
   */
  private renderHobsonPromenadeSidewalks(
    ctx: CanvasRenderingContext2D,
    r: RoadSegment,
    intersections: IntersectionSignal[],
    weather: WeatherType
  ) {
    const halfRoad = r.width / 2; // 96 for 6-lane Hobson St
    const promWidth = MAP_CONFIG.sidewalkWidth + 18;
    const roadInters = intersections
      .filter((inter) => Math.abs(inter.x - r.x1) < 20)
      .sort((a, b) => a.y - b.y);
    const spans = this.computeRoadBlockSpans(r.y1, r.y2, roadInters.map((i) => ({ pos: i.y })), 100);

    const paverColor = weather === 'night' ? '#1e293b' : weather === 'rainy' ? '#78716c' : '#d6d3d1';

    spans.forEach((span) => {
      const blockLen = span.end - span.start;
      if (blockLen < 40) return;

      // Warm pedestrian plaza pavers along both sides of Hobson St
      ctx.fillStyle = paverColor;
      ctx.fillRect(r.x1 - halfRoad - promWidth, span.start, promWidth, blockLen);
      ctx.fillRect(r.x1 + halfRoad, span.start, promWidth, blockLen);
    });
  }

  /**
   * Hobson Street 6-Lane One-Way Southbound (↓) & Pedestrian-Friendly Corridor
   * Width: 192px (6 lanes × 32px): [-80, -48, -16, +16, +48, +80]
   */
  private renderHobsonStreet(
    ctx: CanvasRenderingContext2D,
    r: RoadSegment,
    intersections: IntersectionSignal[],
    weather: WeatherType
  ) {
    const halfRoad = r.width / 2; // 96
    const roadInters = intersections
      .filter((inter) => Math.abs(inter.x - r.x1) < 20)
      .sort((a, b) => a.y - b.y);
    const spans = this.computeRoadBlockSpans(r.y1, r.y2, roadInters.map((i) => ({ pos: i.y })), 108);

    const midBlockCrossings = [775, 1425, 2075];
    const laneCenters = [-80, -48, -16, 16, 48, 80];
    const laneDividers = [-64, -32, 0, 32, 64];

    const drawSixLaneArrows = (yPos: number) => {
      this.drawLaneMarking(ctx, r.x1 - 80, yPos, Math.PI / 2, 'right');
      this.drawLaneMarking(ctx, r.x1 - 48, yPos, Math.PI / 2, 'straight');
      this.drawLaneMarking(ctx, r.x1 - 16, yPos, Math.PI / 2, 'straight');
      this.drawLaneMarking(ctx, r.x1 + 16, yPos, Math.PI / 2, 'straight');
      this.drawLaneMarking(ctx, r.x1 + 48, yPos, Math.PI / 2, 'straight');
      this.drawLaneMarking(ctx, r.x1 + 80, yPos, Math.PI / 2, 'left');
    };

    const drawSlowZoneRow = (yPos: number) => {
      laneCenters.forEach((offset, idx) => {
        const lx = r.x1 + offset;
        if (idx === 1 || idx === 4) {
          // Crisp 30 km/h Pedestrian Zone Roundel
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(lx, yPos, 11, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.font = '900 10px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('30', lx, yPos + 0.5);
        } else if (idx === 0 || idx === 2 || idx === 3 || idx === 5) {
          // Stacked ONE WAY ↓ pavement markings
          ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
          ctx.font = '900 8px monospace';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('ONE', lx, yPos - 10);
          ctx.fillText('WAY', lx, yPos);
          ctx.font = 'bold 11px monospace';
          ctx.fillText('↓', lx, yPos + 11);
        }
      });
    };

    spans.forEach((span) => {
      const blockLen = span.end - span.start;
      if (blockLen < 20) return;

      // Partition span around any mid-block raised zebra crossings so lane lines stop cleanly for pedestrians
      const crossingHoles = midBlockCrossings
        .filter((cy) => cy > span.start + 35 && cy < span.end - 35)
        .map((cy) => ({ pos: cy }));
      const subSpans = this.computeRoadBlockSpans(span.start, span.end, crossingHoles, 30);

      subSpans.forEach((subSpan) => {
        const subLen = subSpan.end - subSpan.start;
        if (subLen < 12) return;

        // A. SOLID WHITE KERB EDGE LINES (outer edge of 6-lane 1-way carriageway)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.moveTo(r.x1 - 93, subSpan.start);
        ctx.lineTo(r.x1 - 93, subSpan.end);
        ctx.moveTo(r.x1 + 93, subSpan.start);
        ctx.lineTo(r.x1 + 93, subSpan.end);
        ctx.stroke();

        // B. 5 WHITE DASHED LANE DIVIDERS (6 Southbound lanes, no yellow opposing centerline)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.8)';
        ctx.lineWidth = 2;
        ctx.setLineDash([16, 16]);
        ctx.beginPath();
        laneDividers.forEach((divOffset) => {
          ctx.moveTo(r.x1 + divOffset, subSpan.start);
          ctx.lineTo(r.x1 + divOffset, subSpan.end);
        });
        ctx.stroke();
        ctx.setLineDash([]);

        // C. DIRECTIONAL LANE ARROWS & ONE-WAY / 30 KM/H STENCILS
        if (subLen >= 165) {
          drawSixLaneArrows(subSpan.start + 50);
          drawSlowZoneRow((subSpan.start + subSpan.end) / 2);
          drawSixLaneArrows(subSpan.end - 50);
        } else if (subLen >= 90) {
          drawSixLaneArrows(subSpan.start + 45);
          if (subLen >= 135) {
            drawSlowZoneRow(subSpan.end - 34);
          }
        }
      });

      // D. KERBSIDE BANNER LABEL
      if (blockLen > 240) {
        ctx.save();
        ctx.fillStyle = weather === 'night' ? 'rgba(255, 255, 255, 0.5)' : 'rgba(255, 255, 255, 0.45)';
        ctx.font = 'bold 12px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.translate(r.x1 - halfRoad - 8, (span.start + span.end) / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(`▼ HOBSON ST · 6-LANE ONE WAY · 30 KM/H PED ZONE ▼`, 0, 0);
        ctx.restore();
      }

      // E. MID-BLOCK RAISED PEDESTRIAN ZEBRA CROSSINGS (full 6-lane 192px width)
      midBlockCrossings.forEach((cy) => {
        if (cy > span.start + 45 && cy < span.end - 45) {
          // Raised brick-red speed table ramp
          ctx.fillStyle = 'rgba(180, 83, 9, 0.48)';
          ctx.fillRect(r.x1 - halfRoad, cy - 24, r.width, 48);

          // Crisp white zebra stripes across all 6 lanes
          ctx.fillStyle = '#ffffff';
          for (let x = r.x1 - halfRoad + 8; x <= r.x1 + halfRoad - 12; x += 16) {
            ctx.fillRect(x, cy - 15, 8, 30);
          }

          // Yellow NZ Belisha pedestrian crossing beacons on both kerbs
          const beaconOn = Math.floor(performance.now() / 550) % 2 === 0;
          [r.x1 - halfRoad - 10, r.x1 + halfRoad + 10].forEach((bx) => {
            ctx.fillStyle = beaconOn ? '#facc15' : '#ca8a04';
            ctx.beginPath();
            ctx.arc(bx, cy, 6, 0, Math.PI * 2);
            ctx.fill();
            if (beaconOn) {
              ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
              ctx.beginPath();
              ctx.arc(bx, cy, 13, 0, Math.PI * 2);
              ctx.fill();
            }
          });
        }
      });
    });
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

  private renderZebraCrossings(ctx: CanvasRenderingContext2D, inter: IntersectionSignal) {
    const { nsHalf, ewHalf } = this.getIntersectionHalfSizes(inter);
    const stripeW = 8;
    const stripeLen = 28;
    const nsStopLineDist = ewHalf + 30;
    const ewStopLineDist = nsHalf + 30;

    ctx.fillStyle = '#ffffff';

    // Special T-Junction layout for Gillies Ave & SH1 Newmarket Off-Ramp (no East road, no crosswalks on ramp)
    if (inter.id === 'int_nm_GilliesAve_OffRamp') {
      ctx.fillRect(inter.x, inter.y - nsStopLineDist, nsHalf, 5);
      ctx.fillRect(inter.x - ewStopLineDist, inter.y - 27, 5, 54);
      this.drawLaneMarking(ctx, inter.x - ewStopLineDist - 26, inter.y, 0, 'left_only');
      return;
    }

    // Determine active T-junction / corner legs so zebra crossings never paint over non-existent legs
    const isNewmarket = inter.id.startsWith('int_nm_');
    const isHamilton = inter.id.startsWith('int_ham_');
    const isTaupo = inter.id.startsWith('int_tp_');
    const isTauranga = inter.id.startsWith('int_trg_');
    const hasNorthLeg =
      !(isNewmarket && inter.eastWestStreet === 'Khyber Pass Rd') &&
      !(isHamilton && inter.eastWestStreet === 'London St') &&
      !(isTaupo && inter.eastWestStreet === 'Lake Terrace') &&
      !(isTauranga && inter.eastWestStreet === 'Spring St');
    const hasSouthLeg =
      !(isNewmarket && inter.northSouthStreet === 'Broadway' && inter.eastWestStreet === 'Remuera Rd') &&
      !(isHamilton && inter.eastWestStreet === 'Bridge St' && inter.northSouthStreet !== 'Victoria St (Ham)') &&
      !(isTaupo && inter.eastWestStreet === 'Spa Rd') &&
      !(isTauranga && inter.eastWestStreet === 'Elizabeth St');
    const hasWestLeg =
      !(isNewmarket && inter.northSouthStreet === 'Gillies Ave') &&
      !(isHamilton && inter.northSouthStreet === 'Tristram St' && inter.eastWestStreet !== 'Bridge St') &&
      !(isTaupo && inter.northSouthStreet === 'Titiraupenga St' && inter.eastWestStreet !== 'Lake Terrace') &&
      !(isTauranga && inter.northSouthStreet === 'Cameron Rd' && inter.eastWestStreet !== 'Wharf St');
    const hasEastLeg = !(
      (inter.northSouthStreet === 'Symonds St' && inter.eastWestStreet !== 'Karangahape Rd') ||
      (isNewmarket && inter.northSouthStreet === 'Broadway' && inter.eastWestStreet === 'Khyber Pass Rd') ||
      (isHamilton && inter.northSouthStreet === 'Grey St') ||
      (isTaupo && inter.northSouthStreet === 'Ruapehu St' && inter.eastWestStreet !== 'Lake Terrace') ||
      (isTauranga && inter.northSouthStreet === 'The Strand')
    );

    // 1. North Zebra Crossing (Crossing NS street)
    if (hasNorthLeg) {
      const northY = inter.y - ewHalf - 14;
      for (let x = inter.x - nsHalf + 8; x <= inter.x + nsHalf - 8; x += stripeW * 2) {
        ctx.fillRect(x, northY - stripeLen / 2, stripeW, stripeLen);
      }
      if (inter.northSouthStreet === 'Hobson St') {
        ctx.fillRect(inter.x - nsHalf, inter.y - nsStopLineDist, nsHalf * 2, 5);
      } else {
        ctx.fillRect(inter.x, inter.y - nsStopLineDist, nsHalf, 5);
      }
    }

    // 2. South Zebra Crossing (Crossing NS street)
    if (hasSouthLeg) {
      const southY = inter.y + ewHalf + 14;
      for (let x = inter.x - nsHalf + 8; x <= inter.x + nsHalf - 8; x += stripeW * 2) {
        ctx.fillRect(x, southY - stripeLen / 2, stripeW, stripeLen);
      }
      if (inter.northSouthStreet !== 'Hobson St') {
        ctx.fillRect(inter.x - nsHalf, inter.y + nsStopLineDist, nsHalf, 5);
      }
    }

    // 3. West Zebra Crossing (Crossing EW street)
    if (hasWestLeg) {
      const westX = inter.x - nsHalf - 14;
      for (let y = inter.y - ewHalf + 8; y <= inter.y + ewHalf - 8; y += stripeW * 2) {
        ctx.fillRect(westX - stripeLen / 2, y, stripeLen, stripeW);
      }
      if (inter.eastWestStreet === 'Customs St') {
        ctx.fillRect(inter.x - ewStopLineDist, inter.y - ewHalf, 5, ewHalf * 2);
      } else {
        ctx.fillRect(inter.x - ewStopLineDist, inter.y - ewHalf, 5, ewHalf);
      }
    }

    // 4. East Zebra Crossing (Crossing EW street)
    if (hasEastLeg) {
      const eastX = inter.x + nsHalf + 14;
      for (let y = inter.y - ewHalf + 8; y <= inter.y + ewHalf - 8; y += stripeW * 2) {
        ctx.fillRect(eastX - stripeLen / 2, y, stripeLen, stripeW);
      }
      if (inter.eastWestStreet !== 'Customs St') {
        ctx.fillRect(inter.x + ewStopLineDist, inter.y, 5, ewHalf);
      }
    }

    // Yellow tactile paving pads on sidewalk corners
    ctx.fillStyle = '#fbbf24';
    const corners = [
      { x: inter.x - nsHalf - 18, y: inter.y - ewHalf - 18 },
      { x: inter.x + nsHalf + 18, y: inter.y - ewHalf - 18 },
      { x: inter.x - nsHalf - 18, y: inter.y + ewHalf + 18 },
      { x: inter.x + nsHalf + 18, y: inter.y + ewHalf + 18 },
    ];
    corners.forEach((c) => {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 8, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  private renderTrafficLights(
    ctx: CanvasRenderingContext2D,
    intersections: IntersectionSignal[],
    weather: WeatherType,
    playerCar: Vehicle
  ) {
    // Determine player's active axis (NS or EW) from current heading
    let norm = playerCar.angle % (Math.PI * 2);
    if (norm < 0) norm += Math.PI * 2;
    let playerHeading: 'N' | 'S' | 'E' | 'W' = 'N';
    if (norm >= (7 * Math.PI) / 4 || norm < Math.PI / 4) playerHeading = 'E';
    else if (norm >= Math.PI / 4 && norm < (3 * Math.PI) / 4) playerHeading = 'S';
    else if (norm >= (3 * Math.PI) / 4 && norm < (5 * Math.PI) / 4) playerHeading = 'W';

    const playerAxis: 'NS' | 'EW' = playerHeading === 'N' || playerHeading === 'S' ? 'NS' : 'EW';

    intersections.forEach((inter) => {
      if (
        inter.x < this.viewLeft - 200 ||
        inter.x > this.viewRight + 200 ||
        inter.y < this.viewTop - 200 ||
        inter.y > this.viewBottom + 200
      ) {
        return;
      }
      const { nsHalf, ewHalf } = this.getIntersectionHalfSizes(inter);

      // 4 corner traffic light poles
      const poles = [
        { x: inter.x - nsHalf - 10, y: inter.y - ewHalf - 10, dir: 'NS', light: inter.nsLight },
        { x: inter.x + nsHalf + 10, y: inter.y - ewHalf - 10, dir: 'EW', light: inter.ewLight },
        { x: inter.x - nsHalf - 10, y: inter.y + ewHalf + 10, dir: 'EW', light: inter.ewLight },
        { x: inter.x + nsHalf + 10, y: inter.y + ewHalf + 10, dir: 'NS', light: inter.nsLight },
      ];

      poles.forEach((pole) => {
        const appliesToDriver = pole.dir === playerAxis;

        ctx.fillStyle = appliesToDriver ? '#334155' : '#1e293b';
        ctx.beginPath();
        ctx.arc(pole.x, pole.y, 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#0f172a';
        ctx.strokeStyle = appliesToDriver ? '#64748b' : '#1e293b';
        ctx.lineWidth = appliesToDriver ? 1.5 : 1;
        ctx.fillRect(pole.x - 7, pole.y - 14, 14, 28);
        ctx.strokeRect(pole.x - 7, pole.y - 14, 14, 28);

        if (appliesToDriver) {
          const isRed = pole.light === 'red';
          const isAmber = pole.light === 'amber';
          const isGreen = pole.light === 'green';

          ctx.fillStyle = isRed ? '#ef4444' : '#450a0a';
          ctx.beginPath();
          ctx.arc(pole.x, pole.y - 8, 3.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = isAmber ? '#f59e0b' : '#451a03';
          ctx.beginPath();
          ctx.arc(pole.x, pole.y, 3.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = isGreen ? '#22c55e' : '#052e16';
          ctx.beginPath();
          ctx.arc(pole.x, pole.y + 8, 3.5, 0, Math.PI * 2);
          ctx.fill();

          ctx.save();
          const activeColor = isRed
            ? 'rgba(239, 68, 68, 0.6)'
            : isAmber
            ? 'rgba(245, 158, 11, 0.6)'
            : 'rgba(34, 197, 94, 0.6)';
          const activeY = isRed ? pole.y - 8 : isAmber ? pole.y : pole.y + 8;
          ctx.fillStyle = activeColor;
          ctx.beginPath();
          ctx.arc(pole.x, activeY, weather === 'night' ? 22 : 12, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else {
          ctx.fillStyle = '#050505';
          ctx.beginPath();
          ctx.arc(pole.x, pole.y - 8, 3, 0, Math.PI * 2);
          ctx.arc(pole.x, pole.y, 3, 0, Math.PI * 2);
          ctx.arc(pole.x, pole.y + 8, 3, 0, Math.PI * 2);
          ctx.fill();
        }
      });

      // Street Blade Sign at the corner
      ctx.save();
      ctx.fillStyle = '#1e3a8a';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.fillRect(inter.x + nsHalf + 14, inter.y - ewHalf - 28, 90, 20);
      ctx.strokeRect(inter.x + nsHalf + 14, inter.y - ewHalf - 28, 90, 20);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 9px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(inter.eastWestStreet, inter.x + nsHalf + 59, inter.y - ewHalf - 15);
      ctx.restore();
    });
  }

  private renderLandmarks(ctx: CanvasRenderingContext2D, weather: WeatherType, topMode: TopMode = 'normal') {
    AUCKLAND_LANDMARKS.forEach((lm) => {
      if (
        lm.x + lm.width < this.viewLeft ||
        lm.x - lm.width > this.viewRight ||
        lm.y + lm.height < this.viewTop ||
        lm.y - lm.height > this.viewBottom
      ) {
        return;
      }
      const inHamBounds = lm.x >= MAP_CONFIG.hamiltonStartX - 800 && lm.x <= MAP_CONFIG.hamiltonEndX + 400;
      if (topMode === 'top_a' && !inHamBounds) return;

      ctx.save();
      ctx.translate(lm.x, lm.y);

      if (lm.iconType === 'tower') {
        ctx.fillStyle = weather === 'night' ? '#1e293b' : '#94a3b8';
        ctx.beginPath();
        ctx.arc(0, 0, 48, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = weather === 'night' ? '#0284c7' : '#0ea5e9';
        ctx.beginPath();
        ctx.arc(0, 0, 32, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(0, 0, 8, 0, Math.PI * 2);
        ctx.fill();

        const beaconOn = Math.floor(performance.now() / 800) % 2 === 0;
        ctx.fillStyle = beaconOn ? '#ef4444' : '#450a0a';
        ctx.beginPath();
        ctx.arc(0, 0, 4, 0, Math.PI * 2);
        ctx.fill();

        if (weather === 'night' && beaconOn) {
          ctx.fillStyle = 'rgba(239, 68, 68, 0.4)';
          ctx.beginPath();
          ctx.arc(0, 0, 25, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('SKY TOWER (328m)', 0, 68);
      } else if (lm.iconType === 'harbour') {
        ctx.fillStyle = weather === 'night' ? '#0c4a6e' : '#0284c7';
        ctx.fillRect(-lm.width / 2, -lm.height / 2, lm.width, lm.height);

        ctx.fillStyle = '#475569';
        ctx.fillRect(-120, lm.height / 2 - 25, 60, 25);
        ctx.fillRect(40, lm.height / 2 - 25, 60, 25);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 13px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('WAITEMATĀ HARBOUR · FERRY TERMINAL', 0, 0);
      } else if (lm.iconType === 'mall') {
        ctx.fillStyle = weather === 'night' ? '#134e4a' : '#0f766e';
        ctx.fillRect(-lm.width / 2, -lm.height / 2, lm.width, lm.height);
        ctx.strokeStyle = '#99f6e4';
        ctx.lineWidth = 2;
        ctx.strokeRect(-lm.width / 2, -lm.height / 2, lm.width, lm.height);

        ctx.fillStyle = weather === 'night' ? '#0369a1' : '#38bdf8';
        ctx.fillRect(-lm.width / 2 + 24, -lm.height / 2 + 22, lm.width - 48, 42);
        ctx.fillRect(-lm.width / 2 + 24, 18, lm.width - 48, 36);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 13px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lm.name.toUpperCase(), 0, 2);
      } else {
        ctx.fillStyle = lm.color;
        ctx.fillRect(-lm.width / 2, -lm.height / 2, lm.width, lm.height);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(-lm.width / 2, -lm.height / 2, lm.width, lm.height);

        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 11px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(lm.name, 0, 4);
      }

      ctx.restore();
    });
  }

  private renderPedestrians(
    ctx: CanvasRenderingContext2D,
    pedestrians: Pedestrian[],
    weather: WeatherType
  ) {
    pedestrians.forEach((p) => {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);

      if (p.hasUmbrella) {
        // Colorful umbrella canopy
        ctx.fillStyle = p.umbrellaColor;
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Tip
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Torso & head
        ctx.fillStyle = p.clothesColor;
        ctx.beginPath();
        ctx.ellipse(0, 0, 5, 8, 0, 0, Math.PI * 2);
        ctx.fill();

        // Head
        ctx.fillStyle = '#fed7aa';
        ctx.beginPath();
        ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    });
  }

  private renderVehicle(
    ctx: CanvasRenderingContext2D,
    v: Vehicle,
    weather: WeatherType,
    indicatorBlinkOn: boolean
  ) {
    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.rotate(v.angle);

    const halfL = v.length / 2;
    const halfW = v.width / 2;

    // Vehicle Body Shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.fillRect(-halfL + 2, -halfW + 3, v.length, v.width);

    // 3. Main Chassis
    ctx.fillStyle = v.color;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-halfL, -halfW, v.length, v.width, 6);
    ctx.fill();
    ctx.stroke();

    // Special markings: AT Metro Bus
    if (v.type === 'bus') {
      // Yellow top stripe
      ctx.fillStyle = '#eab308';
      ctx.fillRect(-halfL + 8, -halfW, v.length - 16, 4);
      ctx.fillRect(-halfL + 8, halfW - 4, v.length - 16, 4);
      // Windshield & passenger windows
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(halfL - 14, -halfW + 3, 10, v.width - 6);
      for (let wx = -halfL + 12; wx < halfL - 18; wx += 12) {
        ctx.fillRect(wx, -halfW + 2, 8, 3);
        ctx.fillRect(wx, halfW - 5, 8, 3);
      }
    } else {
      // Windshield and Rear window
      ctx.fillStyle = '#0f172a';
      // Front windshield
      ctx.beginPath();
      ctx.roundRect(halfL * 0.2, -halfW + 4, halfL * 0.35, v.width - 8, 2);
      ctx.fill();
      // Rear window
      ctx.beginPath();
      ctx.roundRect(-halfL * 0.65, -halfW + 4, halfL * 0.28, v.width - 8, 2);
      ctx.fill();
      // Side windows
      ctx.fillRect(-halfL * 0.3, -halfW + 3, halfL * 0.45, 2);
      ctx.fillRect(-halfL * 0.3, halfW - 5, halfL * 0.45, 2);
    }

    // Roof Top Light for Taxis
    if (v.type === 'taxi') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-4, -6, 8, 12);
      ctx.fillStyle = '#000000';
      ctx.font = 'bold 7px sans-serif';
      ctx.fillText('TAXI', -7, 2);
    }

    // Tail Lights & Brake Lights
    const isBraking = v.isBraking || (v.isPlayer && v.speedKmH < 0.2 && v.speedKmH >= 0);
    ctx.fillStyle = isBraking ? '#ef4444' : '#991b1b'; // bright red if braking
    ctx.fillRect(-halfL - 1, -halfW + 2, 2, 4);
    ctx.fillRect(-halfL - 1, halfW - 6, 2, 4);

    // Brake light flare
    if (isBraking && (weather === 'night' || weather === 'rainy')) {
      ctx.fillStyle = 'rgba(239, 68, 68, 0.4)';
      ctx.beginPath();
      ctx.arc(-halfL - 4, -halfW + 4, 9, 0, Math.PI * 2);
      ctx.arc(-halfL - 4, halfW - 4, 9, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Turn Indicator Amber Lamps (Front & Rear corners blinking at 1.4Hz)
    const ind = v.indicators;
    const showBlink = indicatorBlinkOn;

    if (showBlink && ind !== 'off') {
      ctx.fillStyle = '#f59e0b'; // Amber indicator
      ctx.shadowBlur = 10;
      ctx.shadowColor = '#f59e0b';

      if (ind === 'left' || ind === 'hazard') {
        // Left side corners
        ctx.fillRect(halfL - 2, -halfW - 1, 3, 3);
        ctx.fillRect(-halfL - 1, -halfW - 1, 3, 3);
      }
      if (ind === 'right' || ind === 'hazard') {
        // Right side corners
        ctx.fillRect(halfL - 2, halfW - 2, 3, 3);
        ctx.fillRect(-halfL - 1, halfW - 2, 3, 3);
      }
      ctx.shadowBlur = 0;
    }

    // Player indicator badge above car
    if (v.isPlayer) {
      ctx.save();
      ctx.rotate(-v.angle); // Keep upright
      ctx.fillStyle = '#38bdf8';
      ctx.beginPath();
      ctx.moveTo(0, -v.width - 12);
      ctx.lineTo(-5, -v.width - 20);
      ctx.lineTo(5, -v.width - 20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();
  }

  private renderNightAtmosphere(
    ctx: CanvasRenderingContext2D,
    player: Vehicle,
    ai: Vehicle[],
    intersections: IntersectionSignal[]
  ) {
    // Night vignette scrim (culled to visible viewport in both X and Y)
    ctx.save();
    ctx.fillStyle = 'rgba(5, 8, 18, 0.48)';
    ctx.fillRect(
      this.viewLeft - 200,
      this.viewTop - 200,
      this.viewRight - this.viewLeft + 400,
      this.viewBottom - this.viewTop + 400
    );

    // Streetlamp radial glows at visible intersections
    intersections.forEach((inter) => {
      if (
        inter.x < this.viewLeft - 200 ||
        inter.x > this.viewRight + 200 ||
        inter.y < this.viewTop - 200 ||
        inter.y > this.viewBottom + 200
      ) {
        return;
      }
      const grad = ctx.createRadialGradient(inter.x, inter.y, 10, inter.x, inter.y, 180);
      grad.addColorStop(0, 'rgba(254, 240, 138, 0.22)');
      grad.addColorStop(1, 'rgba(254, 240, 138, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(inter.x, inter.y, 180, 0, Math.PI * 2);
      ctx.fill();
    });

    ctx.restore();
  }

  private renderRainAndWipers(ctx: CanvasRenderingContext2D, wipersActive: boolean) {
    const w = this.width;
    const h = this.height;

    // 1. Draw falling raindrops across screen
    ctx.save();
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 1.2;

    this.rainDrops.forEach((d) => {
      d.y += d.speed;
      d.x -= d.speed * 0.25; // wind angle
      if (d.y > h) {
        d.y = -20;
        d.x = Math.random() * w;
      }
      if (d.x < 0) d.x = w;

      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - 4, d.y + d.len);
      ctx.stroke();
    });

    // 2. Animated Windshield Wipers on screen edges
    if (wipersActive) {
      this.wiperAngle += 0.09 * this.wiperDir;
      if (this.wiperAngle > 1.2) {
        this.wiperDir = -1;
      } else if (this.wiperAngle < -1.2) {
        this.wiperDir = 1;
      }

      ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
      ctx.lineWidth = 4;
      const wiperLen = 140;

      // Left wiper
      const lx = w * 0.35;
      const ly = h;
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + Math.sin(this.wiperAngle) * wiperLen, ly - Math.cos(this.wiperAngle) * wiperLen);
      ctx.stroke();

      // Right wiper
      const rx = w * 0.65;
      const ry = h;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + Math.sin(this.wiperAngle) * wiperLen, ry - Math.cos(this.wiperAngle) * wiperLen);
      ctx.stroke();
    }

    ctx.restore();
  }

  private renderBusStops(
    ctx: CanvasRenderingContext2D,
    busStops: BusStop[],
    busModeEnabled: boolean,
    weather: WeatherType
  ) {
    const tNow = performance.now() * 0.004;
    const jacketColors = ['#38bdf8', '#f59e0b', '#fb7185', '#34d399', '#a78bfa'];

    for (let i = 0; i < busStops.length; i++) {
      const stop = busStops[i];
      if (
        stop.x < this.viewLeft - 220 ||
        stop.x > this.viewRight + 220 ||
        stop.y < this.viewTop - 220 ||
        stop.y > this.viewBottom + 220
      ) {
        continue;
      }
      const hasWaiting = stop.waitingPassengers > 0;
      const isActivePickup = busModeEnabled && hasWaiting;

      // 1. Kerbside BUS STOP Bay Painted on Road
      ctx.save();
      ctx.translate(stop.x, stop.y);
      ctx.rotate(stop.angle);

      const bayLen = 76;
      const bayWid = 28;

      if (isActivePickup) {
        const pulse = 0.28 + 0.14 * Math.sin(tNow + stop.stopNumber);
        ctx.fillStyle = `rgba(245, 158, 11, ${pulse})`;
        ctx.fillRect(-bayLen / 2 - 4, -bayWid / 2 - 4, bayLen + 8, bayWid + 8);
      } else {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
        ctx.fillRect(-bayLen / 2, -bayWid / 2, bayLen, bayWid);
      }

      ctx.strokeStyle = isActivePickup ? '#fbbf24' : 'rgba(245, 158, 11, 0.72)';
      ctx.lineWidth = isActivePickup ? 2.6 : 1.8;
      ctx.setLineDash([8, 5]);
      ctx.strokeRect(-bayLen / 2, -bayWid / 2, bayLen, bayWid);
      ctx.setLineDash([]);

      ctx.fillStyle = isActivePickup ? '#fef08a' : 'rgba(254, 240, 138, 0.85)';
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('BUS STOP', 0, 0);
      ctx.restore();

      // 2. Sidewalk AT Metro Shelter Canopy & Stop Post (NO benches anywhere!)
      ctx.save();
      ctx.translate(stop.shelterX, stop.shelterY);
      const faceAngle = Math.atan2(stop.y - stop.shelterY, stop.x - stop.shelterX);
      ctx.rotate(faceAngle);

      // Shelter shadow
      ctx.fillStyle = weather === 'night' ? 'rgba(0,0,0,0.6)' : 'rgba(15,23,42,0.22)';
      ctx.fillRect(-10, -24, 22, 48);

      // Shelter canopy roof (AT slate & teal edge)
      ctx.fillStyle = '#0f172a';
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 2;
      ctx.fillRect(-12, -26, 22, 52);
      ctx.strokeRect(-12, -26, 22, 52);

      // Teal glass roof accent strip
      ctx.fillStyle = isActivePickup ? '#0284c7' : '#334155';
      ctx.fillRect(-8, -22, 14, 44);
      ctx.restore();

      // 3. Waiting Passengers beside the shelter (queueing visibly on the sidewalk)
      if (stop.waitingPassengers > 0) {
        const dx = stop.x - stop.shelterX;
        const dy = stop.y - stop.shelterY;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const px = -uy;
        const py = ux;

        for (let p = 0; p < stop.waitingPassengers; p++) {
          const lateral = (p - (stop.waitingPassengers - 1) / 2) * 9;
          const standX = stop.shelterX + ux * 15 + px * lateral;
          const standY = stop.shelterY + uy * 15 + py * lateral;

          ctx.save();
          ctx.translate(standX, standY);
          // Body / shoulders
          ctx.fillStyle = jacketColors[(stop.stopNumber + p) % jacketColors.length];
          ctx.beginPath();
          ctx.arc(0, 0, 4.2, 0, Math.PI * 2);
          ctx.fill();
          // Head
          ctx.fillStyle = '#fde68a';
          ctx.beginPath();
          ctx.arc(0, 0, 2.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      // 4. Compact Stop Number Pill & Waiting Count Badge (upright label)
      ctx.save();
      ctx.fillStyle = isActivePickup ? '#f59e0b' : '#0284c7';
      ctx.beginPath();
      ctx.arc(stop.shelterX, stop.shelterY, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = isActivePickup ? '#0f172a' : '#ffffff';
      ctx.font = 'bold 8px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(stop.stopNumber), stop.shelterX, stop.shelterY + 0.5);

      if (busModeEnabled && stop.waitingPassengers > 0) {
        ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
        ctx.fillRect(stop.shelterX - 18, stop.shelterY - 22, 36, 11);
        ctx.fillStyle = '#fbbf24';
        ctx.font = 'bold 7.5px monospace';
        ctx.fillText(`${stop.waitingPassengers} WAIT`, stop.shelterX, stop.shelterY - 16.5);
      }
      ctx.restore();
    }
  }
}
