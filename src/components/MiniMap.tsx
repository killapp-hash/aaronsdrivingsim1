import React, { useState } from 'react';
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
  sampleTaupoHighwayByY,
  TAUPO_EW_STREETS,
  TAUPO_HIGHWAY_ARC_LENGTH,
  TAUPO_HIGHWAY_POINTS,
  TAUPO_NS_STREETS,
  TAURANGA_EW_STREETS,
  TAURANGA_NS_STREETS,
  TAUPO_RESTAURANTS,
  WAIKATO_END_CONNECTOR_POINTS,
} from '../sim/cityMap';
import { BusStop, IntersectionSignal, TopMode, Vehicle } from '../types/sim';
import { MapPin, Maximize2, Minimize2 } from 'lucide-react';

interface MiniMapProps {
  player: Vehicle;
  intersections: IntersectionSignal[];
  activeDestination?: import('../types/sim').GPSDestination | null;
  isWebGlActive?: boolean;
  busStops?: BusStop[];
  busModeEnabled?: boolean;
  topMode?: TopMode;
}

type MiniMapRegion =
  | 'auckland'
  | 'waikato'
  | 'hamilton'
  | 'roundabout'
  | 'taupo'
  | 'tauranga_hwy'
  | 'tauranga';

export const MiniMap: React.FC<MiniMapProps> = ({
  player,
  intersections,
  activeDestination,
  isWebGlActive = false,
  busStops = [],
  busModeEnabled = false,
  topMode = 'normal',
}) => {
  const [expanded, setExpanded] = useState(false);

  const region: MiniMapRegion =
    player.x < 5900
      ? 'auckland'
      : player.x < 103900
        ? 'waikato'
        : player.y < 500 && player.x >= 106000 && player.x <= 111800
          ? 'taupo'
          : player.x <= MAP_CONFIG.hamiltonEndX + 400
            ? 'hamilton'
            : player.x <= 110400 && player.y < 1400
              ? 'taupo'
              : player.x <= 110400
                ? 'roundabout'
                : player.x >= 117500
                  ? 'tauranga'
                  : 'tauranga_hwy';

  const inHamiltonBounds =
    player.x >= MAP_CONFIG.hamiltonStartX - 800 &&
    player.x <= MAP_CONFIG.hamiltonEndX + 400 &&
    player.y >= 600;

  // TOP-A is disabled in Hamilton; TOP-B remains active everywhere
  const isTopGrass =
    topMode === 'top_b' || (topMode === 'top_a' && !inHamiltonBounds);

  let viewX1 = 0;
  let viewX2 = 5700;
  let viewY1 = 0;
  let viewY2 = MAP_CONFIG.height;

  if (region === 'auckland') {
    viewX1 = 0;
    viewX2 = 5700;
    viewY1 = 0;
    viewY2 = MAP_CONFIG.height;
  } else if (region === 'waikato') {
    viewX1 = Math.max(4000, Math.min(108200 - 5700, player.x - 2850));
    viewX2 = viewX1 + 5700;
    viewY1 = 0;
    viewY2 = MAP_CONFIG.height;
  } else if (region === 'hamilton') {
    viewX1 = 104250;
    viewX2 = 107600;
    viewY1 = 950;
    viewY2 = MAP_CONFIG.height;
  } else if (region === 'roundabout') {
    viewX1 = 107600;
    viewX2 = 110400;
    viewY1 = 900;
    viewY2 = 3100;
  } else if (region === 'taupo') {
    viewX1 = 107500;
    viewX2 = 110200;
    if (player.y <= MAP_CONFIG.taupoTownY + 350) {
      viewY1 = MAP_CONFIG.lakeTerraceY - 850;
      viewY2 = MAP_CONFIG.taupoTownY + 550;
    } else {
      viewY1 = Math.max(MAP_CONFIG.lakeTerraceY - 850, Math.min(300, player.y - 1350));
      viewY2 = viewY1 + 2600;
    }
  } else if (region === 'tauranga_hwy') {
    viewX1 = Math.max(108200, Math.min(119600 - 5700, player.x - 2850));
    viewX2 = viewX1 + 5700;
    viewY1 = 800;
    viewY2 = MAP_CONFIG.height;
  } else {
    // Tauranga 3x3 Downtown
    viewX1 = 117400;
    viewX2 = 120200;
    viewY1 = 1100;
    viewY2 = 3150;
  }

  const mapW = expanded ? 392 : 224;
  const scale = mapW / (viewX2 - viewX1);
  const mapH = Math.round((viewY2 - viewY1) * scale);

  const toX = (wx: number) => (wx - viewX1) * scale;
  const toY = (wy: number) => (wy - viewY1) * scale;
  const inViewX = (wx: number, pad = 350) => wx >= viewX1 - pad && wx <= viewX2 + pad;
  const inViewY = (wy: number, pad = 350) => wy >= viewY1 - pad && wy <= viewY2 + pad;
  const inView = (wx: number, wy: number, pad = 350) => inViewX(wx, pad) && inViewY(wy, pad);

  // Progress & ETA calculations
  const waikatoProgress = Math.max(0, Math.min(1, (player.x - 4870) / (105220 - 4870)));
  const remainingHamMinsAt110 = Math.max(0, 105220 - player.x) / 168.0556 / 60;

  const taupoSample = sampleTaupoHighwayByY(player.y);
  const taupoProgress = Math.max(
    0,
    Math.min(1, taupoSample.s / TAUPO_HIGHWAY_ARC_LENGTH)
  );
  const remainingTaupoSecsAt100 =
    Math.max(0, TAUPO_HIGHWAY_ARC_LENGTH - taupoSample.s) / 152.7778;

  const trgStartX = MAP_CONFIG.roundaboutX + MAP_CONFIG.roundaboutOuterR;
  const trgTotalDist = MAP_CONFIG.taurangaStartX - trgStartX;
  const taurangaProgress = Math.max(0, Math.min(1, (player.x - trgStartX) / trgTotalDist));
  const remainingTaurangaSecsAt100 = Math.max(0, MAP_CONFIG.taurangaStartX - player.x) / 152.7778;

  // Milestone ticks along Waikato Expy, SH1 Taupo Hwy, and SH29 Tauranga Hwy
  const waikatoTicks: number[] = [];
  if (region === 'waikato') {
    const startTick = Math.ceil(Math.max(10000, viewX1) / 5000) * 5000;
    for (let tx = startTick; tx <= Math.min(100000, viewX2); tx += 5000) {
      waikatoTicks.push(tx);
    }
  }

  const taupoTicks: number[] = [];
  if (region === 'taupo') {
    const startTickY = Math.ceil(Math.max(MAP_CONFIG.taupoTownY + 600, viewY1) / 1200) * 1200;
    for (let ty = startTickY; ty <= Math.min(1200, viewY2); ty += 1200) {
      taupoTicks.push(ty);
    }
  }

  const taurangaTicks: number[] = [];
  if (region === 'tauranga_hwy') {
    const startTickX = Math.ceil(Math.max(110500, viewX1) / 1800) * 1800;
    for (let tx = startTickX; tx <= Math.min(117500, viewX2); tx += 1800) {
      taurangaTicks.push(tx);
    }
  }

  const visibleRamps = EXPRESSWAY_RAMPS.filter((ramp) =>
    ramp.points.some((pt) => inView(pt.x, pt.y, 400))
  );

  const visibleIntersections = intersections.filter((inter) => inView(inter.x, inter.y, 160));
  const visibleBusStops = busModeEnabled
    ? busStops.filter((stop) => inView(stop.x, stop.y, 160))
    : [];

  const headerLabel =
    region === 'auckland'
      ? 'AUCKLAND CBD → NEWMARKET'
      : region === 'waikato'
        ? 'WAIKATO EXPY · 110 km/h'
        : region === 'hamilton'
          ? 'HAMILTON (4×3 GRID)'
          : region === 'roundabout'
            ? 'WAIKATO ROUNDABOUT ( )'
            : region === 'taupo'
              ? player.y <= MAP_CONFIG.taupoTownY + 350
                ? 'DOWNTOWN TAUPŌ (3×3)'
                : 'SH1 TAUPŌ HWY · 100 km/h'
              : region === 'tauranga_hwy'
                ? 'SH29 TAURANGA HWY · 100 km/h'
                : 'DOWNTOWN TAURANGA (3×3)';

  const topBannerText =
    region === 'auckland'
      ? '▲ WAITEMATĀ HARBOUR (NORTH)'
      : region === 'waikato'
        ? 'WAIKATO EXPRESSWAY CORRIDOR · 110 km/h'
        : region === 'hamilton'
          ? 'HAMILTON CBD · MAINLY 2-LANE · TOP-A N/A'
          : region === 'roundabout'
            ? '↑ TAUPŌ (45s @ 100) · → TAURANGA (1m @ 100)'
            : region === 'taupo'
              ? '▲ LAKE TAUPŌ & LAKE TERRACE RESTAURANTS'
              : region === 'tauranga_hwy'
                ? 'SH29 KAIMAI CORRIDOR TO TAURANGA · 100 km/h'
                : 'TAURANGA HARBOUR & DOWNTOWN (3×3)';

  const bottomBannerText =
    region === 'auckland'
      ? 'SH1 EXPY (8L) → NEWMARKET → WAIKATO EXPY (110)'
      : region === 'waikato'
        ? `TO HAMILTON: ~${remainingHamMinsAt110.toFixed(1)} MIN AT 110 km/h`
        : region === 'hamilton'
          ? 'EAST TO WAIKATO END ROUNDABOUT (TAUPŌ / TAURANGA)'
          : region === 'roundabout'
            ? '↓ WAIKATO EXPY (HAMILTON & AUCKLAND)'
            : region === 'taupo'
              ? player.y <= MAP_CONFIG.taupoTownY + 350
                ? 'LAKE TERRACE · TUWHARETOA · SPA RD (3×3)'
                : `SUPER WINDING → TAUPŌ: ~${Math.ceil(remainingTaupoSecsAt100)}s AT 100 km/h`
              : region === 'tauranga_hwy'
                ? `TO TAURANGA: ~${Math.ceil(remainingTaurangaSecsAt100)}s AT 100 km/h`
                : 'CAMERON RD · WILLOW ST · THE STRAND (3×3)';

  const destInView = activeDestination ? inView(activeDestination.x, activeDestination.y, 80) : false;

  // Off-screen GPS indicator text & edge position
  const getOffscreenGpsOverlay = () => {
    if (!activeDestination || destInView) return null;
    const dx = activeDestination.x - player.x;
    const dy = activeDestination.y - player.y;
    const padX = 12;
    const padY = 20;
    const cx = Math.max(padX, Math.min(mapW - padX, toX(activeDestination.x)));
    const cy = Math.max(padY, Math.min(mapH - padY, toY(activeDestination.y)));
    let label = 'GPS';
    if (Math.abs(dy) > Math.abs(dx)) {
      label = dy < 0 ? '↑ GPS' : '↓ GPS';
    } else {
      label = dx > 0 ? 'GPS →' : '← GPS';
    }
    const anchor: 'start' | 'middle' | 'end' =
      cx > mapW * 0.72 ? 'end' : cx < mapW * 0.28 ? 'start' : 'middle';
    const textX = anchor === 'end' ? -8 : anchor === 'start' ? 8 : 0;
    const textY = anchor === 'middle' ? (cy < mapH / 2 ? 12 : -9) : 3;
    return { cx, cy, label, anchor, textX, textY };
  };
  const offscreenGps = getOffscreenGpsOverlay();

  return (
    <div className="absolute top-20 right-4 z-20 pointer-events-auto select-none">
      <div
        className={`border border-slate-800 rounded-xl p-2.5 shadow-2xl flex flex-col gap-1.5 ${
          isWebGlActive ? 'bg-slate-950/95' : 'bg-slate-950/90 backdrop-blur-md'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] font-mono text-slate-400 px-1">
          <span className="flex items-center gap-1 font-bold text-slate-200">
            <MapPin className="w-3.5 h-3.5 text-cyan-400" />
            <span>{headerLabel}</span>
          </span>
          <button
            onClick={() => setExpanded(!expanded)}
            className="text-slate-500 hover:text-white transition-colors cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>

        {/* MiniMap SVG Canvas */}
        <div
          className="relative rounded-lg overflow-hidden border border-slate-800/80 bg-slate-900"
          style={{ width: mapW, height: mapH }}
        >
          {/* Top Region Banner */}
          <div className="absolute top-0 left-0 right-0 h-3.5 bg-blue-900/65 flex items-center justify-center text-[7px] font-mono font-bold text-blue-200 z-10 pointer-events-none">
            {topBannerText}
          </div>

          <svg width={mapW} height={mapH} className="block">
            {/* TOP-A (except Hamilton) / TOP-B (#6B8C54 Grass Everywhere) */}
            {isTopGrass && (
              <rect
                x={0}
                y={region === 'auckland' ? Math.max(0, toY(240)) : 0}
                width={mapW}
                height={region === 'auckland' ? mapH - Math.max(0, toY(240)) : mapH}
                fill="#6B8C54"
                fillOpacity={0.62}
              />
            )}

            {/* Auckland Domain & Grafton Parkland Greenbelt */}
            {inView(3400, 1200, 900) && (
              <rect
                x={toX(2840)}
                y={toY(320)}
                width={1140 * scale}
                height={1980 * scale}
                fill={isTopGrass ? '#6B8C54' : 'rgba(22, 101, 52, 0.25)'}
                fillOpacity={isTopGrass ? 0.85 : 1}
              />
            )}

            {/* Scenic Waikato River on the eastern side of Hamilton */}
            {inView(107210, 2100, 1200) && (
              <path
                d={`M ${toX(107150)} ${toY(950)} Q ${toX(107270)} ${toY(1800)} ${toX(107190)} ${toY(2500)} T ${toX(107260)} ${toY(3300)}`}
                fill="none"
                stroke="#1d4ed8"
                strokeWidth={Math.max(8, 220 * scale)}
                strokeOpacity={0.65}
              />
            )}

            {/* Lake Taupo Water & Sandy Shore at Northern End */}
            {inViewY(MAP_CONFIG.lakeTerraceY - 300, 1600) && (
              <>
                <rect
                  x={0}
                  y={0}
                  width={mapW}
                  height={Math.max(0, toY(MAP_CONFIG.lakeTerraceY - 135))}
                  fill="#0284c7"
                  fillOpacity={0.82}
                />
                <rect
                  x={toX(107850)}
                  y={toY(MAP_CONFIG.lakeTerraceY - 135)}
                  width={1950 * scale}
                  height={75 * scale}
                  fill="#d6c596"
                  fillOpacity={0.6}
                />
                <line
                  x1={toX(108850)}
                  y1={toY(MAP_CONFIG.lakeTerraceY - 135)}
                  x2={toX(108850)}
                  y2={toY(MAP_CONFIG.lakeTerraceY - 375)}
                  stroke="#92400e"
                  strokeWidth={Math.max(2, 28 * scale)}
                />
                <text
                  x={toX(108850)}
                  y={toY(MAP_CONFIG.lakeTerraceY - 480)}
                  textAnchor="middle"
                  fill="#e0f2fe"
                  fontSize={expanded ? 11 : 8}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  LAKE TAUPŌ
                </text>
              </>
            )}

            {/* Tauranga Harbour Eastern Waterfront */}
            {inView(119700, 2100, 900) && (
              <>
                <rect
                  x={toX(119355)}
                  y={0}
                  width={Math.max(0, mapW - toX(119355))}
                  height={mapH}
                  fill="#0284c7"
                  fillOpacity={0.75}
                />
                <text
                  x={toX(119720)}
                  y={toY(2100)}
                  textAnchor="middle"
                  fill="#e0f2fe"
                  fontSize={expanded ? 9 : 7}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  HARBOUR
                </text>
              </>
            )}

            {/* 8-Lane SH1 Southern Expressway (x = 0..5600) */}
            {viewX1 < MAP_CONFIG.sh1EndX && inViewY(EXPRESSWAY_Y, 400) && (
              <>
                <line
                  x1={Math.max(0, toX(0))}
                  y1={toY(EXPRESSWAY_Y)}
                  x2={Math.min(mapW, toX(MAP_CONFIG.sh1EndX))}
                  y2={toY(EXPRESSWAY_Y)}
                  stroke="#1e293b"
                  strokeWidth={MAP_CONFIG.expresswayWidth * scale}
                />
                <line
                  x1={Math.max(0, toX(0))}
                  y1={toY(EXPRESSWAY_Y)}
                  x2={Math.min(mapW, toX(MAP_CONFIG.sh1EndX))}
                  y2={toY(EXPRESSWAY_Y)}
                  stroke="#f59e0b"
                  strokeWidth={1.5}
                />
              </>
            )}

            {/* 4-Lane Divided Waikato Expressway (x = 5600..108150, 110 km/h) */}
            {viewX2 > MAP_CONFIG.sh1EndX && viewX1 < MAP_CONFIG.waikatoPortalEndX + 200 && inViewY(EXPRESSWAY_Y, 400) && (
              <>
                <line
                  x1={Math.max(0, toX(MAP_CONFIG.sh1EndX))}
                  y1={toY(EXPRESSWAY_Y)}
                  x2={Math.min(mapW, toX(MAP_CONFIG.waikatoPortalEndX))}
                  y2={toY(EXPRESSWAY_Y)}
                  stroke="#1e293b"
                  strokeWidth={MAP_CONFIG.waikatoWidth * scale}
                />
                <line
                  x1={Math.max(0, toX(MAP_CONFIG.sh1EndX))}
                  y1={toY(EXPRESSWAY_Y)}
                  x2={Math.min(mapW, toX(MAP_CONFIG.waikatoPortalEndX))}
                  y2={toY(EXPRESSWAY_Y)}
                  stroke="#f59e0b"
                  strokeWidth={1.3}
                />
              </>
            )}

            {/* Curved Connector: Waikato Expy -> Roundabout South Arm */}
            {inView(108550, 2550, 700) && (
              <polyline
                fill="none"
                stroke="#334155"
                strokeWidth={Math.max(3, 128 * scale)}
                strokeLinecap="round"
                strokeLinejoin="round"
                points={WAIKATO_END_CONNECTOR_POINTS.map((pt) => `${toX(pt.x)},${toY(pt.y)}`).join(' ')}
              />
            )}

            {/* Super-Winding SH1 Thermal Explorer Hwy North to Taupo (45s @ 100 km/h) */}
            {inViewX(MAP_CONFIG.roundaboutX, 2800) && viewY1 < MAP_CONFIG.roundaboutY && viewY2 > MAP_CONFIG.taupoTownY && (
              <>
                <polyline
                  fill="none"
                  stroke="#1e293b"
                  strokeWidth={Math.max(4, 120 * scale)}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={TAUPO_HIGHWAY_POINTS.filter((_, i) => i % 3 === 0 || i === TAUPO_HIGHWAY_POINTS.length - 1)
                    .map((pt) => `${toX(pt.x)},${toY(pt.y)}`)
                    .join(' ')}
                />
                <polyline
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth={1.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={TAUPO_HIGHWAY_POINTS.filter((_, i) => i % 3 === 0 || i === TAUPO_HIGHWAY_POINTS.length - 1)
                    .map((pt) => `${toX(pt.x)},${toY(pt.y)}`)
                    .join(' ')}
                />
              </>
            )}

            {/* Downtown Taupo 3x3 Grid + Lake Terrace Waterfront Restaurants */}
            {inView(108850, (MAP_CONFIG.lakeTerraceY + MAP_CONFIG.taupoTownY) / 2, 1200) && (
              <>
                {TAUPO_EW_STREETS.map((ew, i) => {
                  const x1 = ew.name === 'Lake Terrace' ? 108060 : 108280;
                  const x2 = ew.name === 'Lake Terrace' ? 109640 : 109420;
                  return (
                    <g key={`tp_ew_${i}`}>
                      <line
                        x1={toX(x1)}
                        y1={toY(ew.y)}
                        x2={toX(x2)}
                        y2={toY(ew.y)}
                        stroke="#334155"
                        strokeWidth={Math.max(3, ew.width * scale)}
                      />
                      <line
                        x1={toX(x1)}
                        y1={toY(ew.y)}
                        x2={toX(x2)}
                        y2={toY(ew.y)}
                        stroke="#eab308"
                        strokeWidth={1.0}
                      />
                    </g>
                  );
                })}
                {TAUPO_NS_STREETS.map((ns, i) => (
                  <g key={`tp_ns_${i}`}>
                    <line
                      x1={toX(ns.x)}
                      y1={toY(MAP_CONFIG.lakeTerraceY - 55)}
                      x2={toX(ns.x)}
                      y2={toY(MAP_CONFIG.taupoTownY + 60)}
                      stroke="#334155"
                      strokeWidth={Math.max(3, ns.width * scale)}
                    />
                    <line
                      x1={toX(ns.x)}
                      y1={toY(MAP_CONFIG.lakeTerraceY - 55)}
                      x2={toX(ns.x)}
                      y2={toY(MAP_CONFIG.taupoTownY + 60)}
                      stroke="#eab308"
                      strokeWidth={1.0}
                    />
                  </g>
                ))}
                {TAUPO_RESTAURANTS.map((rest) => (
                  <rect
                    key={rest.id}
                    x={toX(rest.x - rest.width / 2)}
                    y={toY(rest.y - rest.height / 2)}
                    width={Math.max(4, rest.width * scale)}
                    height={Math.max(3, rest.height * scale)}
                    fill={rest.awningColor}
                    stroke="#f8fafc"
                    strokeWidth={0.5}
                    rx={1}
                  />
                ))}
                <text
                  x={toX(108850)}
                  y={toY(MAP_CONFIG.taupoTownY + 185)}
                  textAnchor="middle"
                  fill="#fde68a"
                  fontSize={expanded ? 9 : 7}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  TAUPŌ (3×3) · LAKE TERRACE RESTAURANTS
                </text>
              </>
            )}

            {/* SH29 Tauranga Highway East from Roundabout (x = 109015..118180, y = 2100) */}
            {viewX2 > MAP_CONFIG.roundaboutX + MAP_CONFIG.roundaboutOuterR &&
              viewX1 < MAP_CONFIG.taurangaStartX &&
              inViewY(MAP_CONFIG.roundaboutY, 300) && (
                <>
                  <line
                    x1={Math.max(0, toX(MAP_CONFIG.roundaboutX + MAP_CONFIG.roundaboutOuterR))}
                    y1={toY(MAP_CONFIG.roundaboutY)}
                    x2={Math.min(mapW, toX(MAP_CONFIG.taurangaStartX))}
                    y2={toY(MAP_CONFIG.roundaboutY)}
                    stroke="#1e293b"
                    strokeWidth={Math.max(4, 120 * scale)}
                  />
                  <line
                    x1={Math.max(0, toX(MAP_CONFIG.roundaboutX + MAP_CONFIG.roundaboutOuterR))}
                    y1={toY(MAP_CONFIG.roundaboutY)}
                    x2={Math.min(mapW, toX(MAP_CONFIG.taurangaStartX))}
                    y2={toY(MAP_CONFIG.roundaboutY)}
                    stroke="#f59e0b"
                    strokeWidth={1.2}
                  />
                </>
              )}

            {/* Waikato End Roundabout ( ) + Arm Callouts */}
            {inView(MAP_CONFIG.roundaboutX, MAP_CONFIG.roundaboutY, 500) && (
              <g>
                <circle
                  cx={toX(MAP_CONFIG.roundaboutX)}
                  cy={toY(MAP_CONFIG.roundaboutY)}
                  r={MAP_CONFIG.roundaboutOuterR * scale}
                  fill="#334155"
                  stroke="#94a3b8"
                  strokeWidth={1}
                />
                <circle
                  cx={toX(MAP_CONFIG.roundaboutX)}
                  cy={toY(MAP_CONFIG.roundaboutY)}
                  r={MAP_CONFIG.roundaboutLaneR * scale}
                  fill="none"
                  stroke="#eab308"
                  strokeDasharray="3 2"
                  strokeWidth={0.9}
                />
                <circle
                  cx={toX(MAP_CONFIG.roundaboutX)}
                  cy={toY(MAP_CONFIG.roundaboutY)}
                  r={MAP_CONFIG.roundaboutInnerR * scale}
                  fill="#6B8C54"
                  stroke="#cbd5e1"
                  strokeWidth={1}
                />
                <text
                  x={toX(MAP_CONFIG.roundaboutX)}
                  y={toY(MAP_CONFIG.roundaboutY - 240)}
                  textAnchor="middle"
                  fill="#7dd3fc"
                  fontSize={expanded ? 8.5 : 7}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  ↑ TAUPŌ (45s @ 100)
                </text>
                <text
                  x={toX(MAP_CONFIG.roundaboutX + 220)}
                  y={toY(MAP_CONFIG.roundaboutY - 90)}
                  textAnchor="start"
                  fill="#6ee7b7"
                  fontSize={expanded ? 8.5 : 7}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  → TAURANGA (1m @ 100)
                </text>
              </g>
            )}

            {/* Highway Minute/Distance Ticks */}
            {waikatoTicks.map((tx) => {
              const mins = Math.round(((tx - 5600) / 168.0556) / 60);
              return (
                <g key={`wtick_${tx}`}>
                  <line
                    x1={toX(tx)}
                    y1={toY(EXPRESSWAY_Y - 190)}
                    x2={toX(tx)}
                    y2={toY(EXPRESSWAY_Y + 190)}
                    stroke="#38bdf8"
                    strokeOpacity={0.45}
                    strokeWidth={1}
                  />
                  <text
                    x={toX(tx)}
                    y={toY(EXPRESSWAY_Y - 240)}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize={expanded ? 8 : 6.5}
                    fontFamily="monospace"
                  >
                    {mins}m
                  </text>
                </g>
              );
            })}

            {taupoTicks.map((ty) => {
              const tp = sampleTaupoHighwayByY(ty);
              const secsFromRbt = Math.round(tp.s / 152.7778);
              return (
                <g key={`tptick_${ty}`}>
                  <line
                    x1={toX(tp.x - 110)}
                    y1={toY(ty)}
                    x2={toX(tp.x + 110)}
                    y2={toY(ty)}
                    stroke="#38bdf8"
                    strokeOpacity={0.45}
                    strokeWidth={1}
                  />
                  <text
                    x={toX(tp.x + 140)}
                    y={toY(ty) + 3}
                    textAnchor="start"
                    fill="#94a3b8"
                    fontSize={expanded ? 8 : 6.5}
                    fontFamily="monospace"
                  >
                    {secsFromRbt}s
                  </text>
                </g>
              );
            })}

            {taurangaTicks.map((tx) => {
              const secsFromRbt = Math.round((tx - MAP_CONFIG.roundaboutX) / 152.7778);
              return (
                <g key={`trgtick_${tx}`}>
                  <line
                    x1={toX(tx)}
                    y1={toY(MAP_CONFIG.roundaboutY - 140)}
                    x2={toX(tx)}
                    y2={toY(MAP_CONFIG.roundaboutY + 140)}
                    stroke="#34d399"
                    strokeOpacity={0.45}
                    strokeWidth={1}
                  />
                  <text
                    x={toX(tx)}
                    y={toY(MAP_CONFIG.roundaboutY - 180)}
                    textAnchor="middle"
                    fill="#94a3b8"
                    fontSize={expanded ? 8 : 6.5}
                    fontFamily="monospace"
                  >
                    {secsFromRbt}s
                  </text>
                </g>
              );
            })}

            {/* Entry & Exit Ramps */}
            {visibleRamps.map((ramp) => (
              <polyline
                key={ramp.id}
                fill="none"
                stroke="#38bdf8"
                strokeWidth={Math.max(2, ramp.width * scale)}
                strokeLinecap="round"
                strokeLinejoin="round"
                points={ramp.points.map((pt) => `${toX(pt.x)},${toY(pt.y)}`).join(' ')}
              />
            ))}

            {/* CBD Horizontal East-West Roads */}
            {viewX1 < MAP_CONFIG.cbdWidth + 200 &&
              inViewY(1400, 1400) &&
              EW_STREETS.map((ew, i) => {
                const isOneWay = ew.name === 'Customs St';
                const x2 = ew.name === 'Karangahape Rd' ? 2890 : MAP_CONFIG.cbdWidth;
                return (
                  <g key={`ew_${i}`}>
                    <line
                      x1={toX(0)}
                      y1={toY(ew.y)}
                      x2={toX(x2)}
                      y2={toY(ew.y)}
                      stroke="#334155"
                      strokeWidth={MAP_CONFIG.roadWidth * scale}
                    />
                    <line
                      x1={toX(0)}
                      y1={toY(ew.y)}
                      x2={toX(x2)}
                      y2={toY(ew.y)}
                      stroke={isOneWay ? '#38bdf8' : '#eab308'}
                      strokeDasharray={isOneWay ? '4 3' : undefined}
                      strokeWidth={0.9}
                    />
                  </g>
                );
              })}

            {/* CBD Vertical North-South Roads */}
            {viewX1 < MAP_CONFIG.cbdWidth + 200 &&
              inViewY(1400, 1400) &&
              NS_STREETS.map((ns, i) => {
                const isOneWay = ns.name === 'Hobson St';
                return (
                  <g key={`ns_${i}`}>
                    <line
                      x1={toX(ns.x)}
                      y1={toY(0)}
                      x2={toX(ns.x)}
                      y2={toY(MAP_CONFIG.height)}
                      stroke="#334155"
                      strokeWidth={(ns.name === 'Hobson St' ? 192 : MAP_CONFIG.roadWidth) * scale}
                    />
                    <line
                      x1={toX(ns.x)}
                      y1={toY(0)}
                      x2={toX(ns.x)}
                      y2={toY(MAP_CONFIG.height)}
                      stroke={isOneWay ? '#34d399' : '#eab308'}
                      strokeDasharray={isOneWay ? '4 3' : undefined}
                      strokeWidth={0.9}
                    />
                  </g>
                );
              })}

            {/* Newmarket 2x2 Grid Roads */}
            {inView(4550, 2000, 900) && (
              <>
                {NEWMARKET_EW_STREETS.map((ew, i) => (
                  <g key={`nm_ew_${i}`}>
                    <line
                      x1={toX(4150)}
                      y1={toY(ew.y)}
                      x2={toX(4950)}
                      y2={toY(ew.y)}
                      stroke="#334155"
                      strokeWidth={MAP_CONFIG.roadWidth * scale}
                    />
                    <line
                      x1={toX(4150)}
                      y1={toY(ew.y)}
                      x2={toX(4950)}
                      y2={toY(ew.y)}
                      stroke="#eab308"
                      strokeWidth={0.9}
                    />
                  </g>
                ))}
                {NEWMARKET_NS_STREETS.map((ns, i) => {
                  const y2 = ns.name === 'Gillies Ave' ? 3045 : 2280;
                  return (
                    <g key={`nm_ns_${i}`}>
                      <line
                        x1={toX(ns.x)}
                        y1={toY(1570)}
                        x2={toX(ns.x)}
                        y2={toY(y2)}
                        stroke="#334155"
                        strokeWidth={MAP_CONFIG.roadWidth * scale}
                      />
                      <line
                        x1={toX(ns.x)}
                        y1={toY(1570)}
                        x2={toX(ns.x)}
                        y2={toY(y2)}
                        stroke="#eab308"
                        strokeWidth={0.9}
                      />
                    </g>
                  );
                })}
              </>
            )}

            {/* Hamilton 4x3 Grid Roads */}
            {inView(106000, 2000, 1200) && (
              <>
                {HAMILTON_EW_STREETS.map((ew, i) => (
                  <g key={`ham_ew_${i}`}>
                    <line
                      x1={toX(105174)}
                      y1={toY(ew.y)}
                      x2={toX(106766)}
                      y2={toY(ew.y)}
                      stroke="#334155"
                      strokeWidth={Math.max(2.5, ew.width * scale)}
                    />
                    <line
                      x1={toX(105174)}
                      y1={toY(ew.y)}
                      x2={toX(106766)}
                      y2={toY(ew.y)}
                      stroke="#eab308"
                      strokeWidth={0.9}
                    />
                  </g>
                ))}
                {HAMILTON_NS_STREETS.map((ns, i) => {
                  const y2 = ns.name === 'Victoria St (Ham)' ? 3045 : 2386;
                  return (
                    <g key={`ham_ns_${i}`}>
                      <line
                        x1={toX(ns.x)}
                        y1={toY(1374)}
                        x2={toX(ns.x)}
                        y2={toY(y2)}
                        stroke="#334155"
                        strokeWidth={Math.max(2.5, ns.width * scale)}
                      />
                      <line
                        x1={toX(ns.x)}
                        y1={toY(1374)}
                        x2={toX(ns.x)}
                        y2={toY(y2)}
                        stroke="#eab308"
                        strokeWidth={0.9}
                      />
                    </g>
                  );
                })}
              </>
            )}

            {/* Downtown Tauranga 3x3 Grid Roads */}
            {inView(118680, 2100, 1200) && (
              <>
                {TAURANGA_EW_STREETS.map((ew, i) => (
                  <g key={`trg_ew_${i}`}>
                    <line
                      x1={toX(118100)}
                      y1={toY(ew.y)}
                      x2={toX(119255)}
                      y2={toY(ew.y)}
                      stroke="#334155"
                      strokeWidth={Math.max(3, ew.width * scale)}
                    />
                    <line
                      x1={toX(118100)}
                      y1={toY(ew.y)}
                      x2={toX(119255)}
                      y2={toY(ew.y)}
                      stroke="#eab308"
                      strokeWidth={0.9}
                    />
                  </g>
                ))}
                {TAURANGA_NS_STREETS.map((ns, i) => (
                  <g key={`trg_ns_${i}`}>
                    <line
                      x1={toX(ns.x)}
                      y1={toY(1560)}
                      x2={toX(ns.x)}
                      y2={toY(2640)}
                      stroke="#334155"
                      strokeWidth={Math.max(3, ns.width * scale)}
                    />
                    <line
                      x1={toX(ns.x)}
                      y1={toY(1560)}
                      x2={toX(ns.x)}
                      y2={toY(2640)}
                      stroke="#eab308"
                      strokeWidth={0.9}
                    />
                  </g>
                ))}
              </>
            )}

            {/* Signalized Intersections */}
            {visibleIntersections.map((inter) => (
              <circle
                key={inter.id}
                cx={toX(inter.x)}
                cy={toY(inter.y)}
                r={2}
                fill={inter.nsLight === 'green' ? '#22c55e' : '#ef4444'}
              />
            ))}

            {/* Landmarks (hidden in TOP-A / TOP-B appropriately) */}
            {!isTopGrass && inView(1275, 840, 200) && (
              <circle
                cx={toX(1275)}
                cy={toY(840)}
                r={expanded ? 3.5 : 2}
                fill="#0ea5e9"
              />
            )}
            {!isTopGrass && inView(4550, 1925, 200) && (
              <rect
                x={toX(4550 - 90)}
                y={toY(1925 - 65)}
                width={180 * scale}
                height={130 * scale}
                fill="#0f766e"
                rx={1}
              />
            )}

            {/* Hamilton Landmarks (ALWAYS visible in Hamilton since TOP-A is disabled; hidden only in TOP-B) */}
            {topMode !== 'top_b' && inView(105970, 1650, 300) && (
              <rect
                x={toX(105970 - 110)}
                y={toY(1650 - 65)}
                width={220 * scale}
                height={130 * scale}
                fill="#0284c7"
                rx={1.5}
              />
            )}
            {topMode !== 'top_b' && inView(106500, 2110, 300) && (
              <rect
                x={toX(106500 - 90)}
                y={toY(2110 - 55)}
                width={180 * scale}
                height={110 * scale}
                fill="#b45309"
                rx={1.5}
              />
            )}

            {/* District Labels */}
            {inView(4550, 1430, 500) && (
              <text
                x={toX(4550)}
                y={toY(1430)}
                textAnchor="middle"
                fill="#99f6e4"
                fontSize={expanded ? 9 : 7}
                fontFamily="monospace"
                fontWeight="bold"
              >
                NEWMARKET (2×2)
              </text>
            )}
            {inView(105970, 1220, 600) && (
              <text
                x={toX(105970)}
                y={toY(1220)}
                textAnchor="middle"
                fill="#bae6fd"
                fontSize={expanded ? 10 : 8}
                fontFamily="monospace"
                fontWeight="bold"
              >
                HAMILTON (4×3)
              </text>
            )}
            {inView(118680, 1430, 600) && (
              <text
                x={toX(118680)}
                y={toY(1430)}
                textAnchor="middle"
                fill="#a7f3d0"
                fontSize={expanded ? 10 : 8}
                fontFamily="monospace"
                fontWeight="bold"
              >
                TAURANGA (3×3)
              </text>
            )}

            {/* Bus Stops in Viewport */}
            {visibleBusStops.map((stop) => {
              const active = stop.waitingPassengers > 0;
              return (
                <circle
                  key={stop.id}
                  cx={toX(stop.x)}
                  cy={toY(stop.y)}
                  r={expanded ? (active ? 4 : 2.8) : active ? 2.8 : 2}
                  fill={active ? '#f59e0b' : '#475569'}
                  stroke="#ffffff"
                  strokeWidth={active ? 0.9 : 0.4}
                />
              );
            })}

            {/* Active GPS Destination Marker */}
            {activeDestination && destInView && (
              <g>
                <circle
                  cx={toX(activeDestination.x)}
                  cy={toY(activeDestination.y)}
                  r={expanded ? 7 : 5}
                  fill="none"
                  stroke="#06b6d4"
                  strokeWidth={2}
                />
                <circle
                  cx={toX(activeDestination.x)}
                  cy={toY(activeDestination.y)}
                  r={expanded ? 3.5 : 2.5}
                  fill="#06b6d4"
                />
              </g>
            )}
            {offscreenGps && (
              <g transform={`translate(${offscreenGps.cx}, ${offscreenGps.cy})`}>
                <circle cx={0} cy={0} r={5} fill="#06b6d4" stroke="#ffffff" strokeWidth={1} />
                <text
                  x={offscreenGps.textX}
                  y={offscreenGps.textY}
                  textAnchor={offscreenGps.anchor}
                  fill="#67e8f9"
                  fontSize={7}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  {offscreenGps.label}
                </text>
              </g>
            )}

            {/* Player Car Marker & Heading Vector */}
            <g
              transform={`translate(${toX(player.x)}, ${toY(player.y)}) rotate(${
                (player.angle * 180) / Math.PI
              })`}
            >
              <polygon
                points="6,0 -4,-3 -2,0 -4,3"
                fill="#38bdf8"
                stroke="#0284c7"
                strokeWidth={1}
              />
              <circle cx={0} cy={0} r={5} fill="none" stroke="#38bdf8" strokeWidth={0.8} />
            </g>
          </svg>

          {/* Bottom Corridor Banner */}
          <div className="absolute bottom-0 left-0 right-0 h-3.5 bg-amber-950/75 flex items-center justify-center text-[7px] font-mono font-bold text-amber-200 pointer-events-none">
            {bottomBannerText}
          </div>
        </div>

        {/* Dynamic Highway Corridor Progress Bar */}
        {region === 'taupo' ? (
          <div className="flex flex-col gap-1 px-0.5">
            <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
              <span>Roundabout</span>
              <span className="text-sky-300 font-bold">
                {player.y <= MAP_CONFIG.taupoTownY + 250
                  ? 'Downtown Taupō 3×3'
                  : `${Math.ceil(remainingTaupoSecsAt100)}s @ 100`}
              </span>
              <span>Taupō</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 via-sky-400 to-cyan-300 transition-all duration-150"
                style={{ width: `${Math.max(4, Math.round(taupoProgress * 100))}%` }}
              />
            </div>
          </div>
        ) : region === 'tauranga_hwy' || region === 'tauranga' ? (
          <div className="flex flex-col gap-1 px-0.5">
            <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
              <span>Roundabout</span>
              <span className="text-emerald-300 font-bold">
                {region === 'tauranga'
                  ? 'Downtown Tauranga 3×3'
                  : `${Math.ceil(remainingTaurangaSecsAt100)}s @ 100`}
              </span>
              <span>Tauranga</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 via-emerald-400 to-cyan-400 transition-all duration-150"
                style={{ width: `${Math.max(4, Math.round(taurangaProgress * 100))}%` }}
              />
            </div>
          </div>
        ) : region === 'roundabout' ? (
          <div className="flex items-center justify-between text-[9px] font-mono text-amber-300 px-0.5">
            <span>↑ Taupō (45s @ 100)</span>
            <span>→ Tauranga (1m @ 100)</span>
          </div>
        ) : (
          <div className="flex flex-col gap-1 px-0.5">
            <div className="flex items-center justify-between text-[9px] font-mono text-slate-400">
              <span>Newmarket</span>
              <span className="text-amber-300 font-bold">
                {region === 'hamilton'
                  ? 'Arrived in Hamilton'
                  : region === 'waikato'
                    ? `${remainingHamMinsAt110.toFixed(1)} min @ 110`
                    : '10 min @ 110 km/h'}
              </span>
              <span>Hamilton</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-cyan-400 via-amber-400 to-emerald-400 transition-all duration-150"
                style={{ width: `${Math.max(4, Math.round(waikatoProgress * 100))}%` }}
              />
            </div>
          </div>
        )}

        {/* Street Legend in expanded mode */}
        {expanded && (
          <div className="grid grid-cols-2 gap-1 text-[9px] font-mono text-slate-400 pt-1">
            <span>· Queen St &amp; Symonds St</span>
            <span>· Karangahape Rd (K' Rd)</span>
            <span className="text-sky-400">· Customs St (1-Way →)</span>
            <span className="text-emerald-400">· Hobson St (6L 1-Way ↓)</span>
            <span className="text-amber-400">· Waikato Expy (110 km/h)</span>
            <span className="text-cyan-300">· Hamilton (4×3 · 2L)</span>
            <span className="text-sky-300">· Taupō (45s @ 100 · Winding)</span>
            <span className="text-emerald-300">· Tauranga (1m @ 100 · 3×3)</span>
          </div>
        )}
      </div>
    </div>
  );
};
