import { AucklandLandmark, ExpresswayRamp, IntersectionSignal, RoadSegment } from '../types/sim';

/**
 * Auckland CBD & Newmarket Map Configuration
 * - CBD Grid: Customs St (1-Way →), Victoria St, Wellesley St, Karangahape Rd
 *   crossed by Nelson St, Hobson St (6L 1-Way ↓), Federal St, Lower Albert St, Queen St, Symonds St
 * - Expressway: 8-lane SH1 Southern Expressway (4 lanes each way) from CBD / K' Rd East to Newmarket
 * - Newmarket (2x2): Gillies Ave, Broadway, Khyber Pass Rd, Remuera Rd + entry/exit ramps
 */

export interface TaupoHighwayPoint {
  x: number;
  y: number;
  s: number; // Cumulative arc distance in world units from Roundabout north throat
  tx: number; // Unit tangent X (heading South -> North)
  ty: number; // Unit tangent Y (heading South -> North)
  angle: number; // Heading angle (atan2(ty, tx))
}

const TAUPO_ROUNDABOUT_X = 108850;
const TAUPO_ROUNDABOUT_NORTH_Y = 2100 - 165; // 1935
const TAUPO_TARGET_ARC_LENGTH = 6875; // 45s * ((100*1000/3600)*5.5) = 6,875 units

function computeTaupoRawCurvePoints(ySpan: number, steps = 360): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const yStart = TAUPO_ROUNDABOUT_NORTH_Y;
  const yEnd = yStart - ySpan;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const y = yStart - t * (yStart - yEnd);
    const env = Math.pow(Math.sin(Math.PI * t), 1.2);
    const wave =
      320 * Math.sin(2 * Math.PI * 1.5 * t) +
      240 * Math.sin(2 * Math.PI * 5.5 * t);
    const x = TAUPO_ROUNDABOUT_X + env * wave;
    pts.push({ x, y });
  }
  return pts;
}

function measurePolylineLength(pts: { x: number; y: number }[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}

const SOLVED_TAUPO_CORRIDOR = (() => {
  let ySpan = 5576;
  for (let iter = 0; iter < 25; iter++) {
    const rawLen = measurePolylineLength(computeTaupoRawCurvePoints(ySpan));
    ySpan = ySpan * (1 + 0.55 * (TAUPO_TARGET_ARC_LENGTH / rawLen - 1));
  }
  const rawPts = computeTaupoRawCurvePoints(ySpan);
  const taupoTownY = Math.round(TAUPO_ROUNDABOUT_NORTH_Y - ySpan);
  const pts: TaupoHighwayPoint[] = [];
  let s = 0;
  for (let i = 0; i < rawPts.length; i++) {
    if (i > 0) {
      s += Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].y - rawPts[i - 1].y);
    }
    const pPrev = rawPts[Math.max(0, i - 1)];
    const pNext = rawPts[Math.min(rawPts.length - 1, i + 1)];
    let tx = pNext.x - pPrev.x;
    let ty = pNext.y - pPrev.y;
    const mag = Math.hypot(tx, ty) || 1;
    tx /= mag;
    ty /= mag;
    pts.push({
      x: Number(rawPts[i].x.toFixed(2)),
      y: Number(rawPts[i].y.toFixed(2)),
      s: Number(s.toFixed(2)),
      tx,
      ty,
      angle: Math.atan2(ty, tx),
    });
  }
  return { taupoTownY, pts, arcLength: s };
})();

export const TAUPO_HIGHWAY_POINTS: TaupoHighwayPoint[] = SOLVED_TAUPO_CORRIDOR.pts;
export const TAUPO_HIGHWAY_ARC_LENGTH: number = SOLVED_TAUPO_CORRIDOR.arcLength;

export function sampleTaupoHighwayByY(wy: number): TaupoHighwayPoint {
  const pts = TAUPO_HIGHWAY_POINTS;
  if (wy >= pts[0].y) return pts[0];
  const last = pts[pts.length - 1];
  if (wy <= last.y) return last;
  // pts[i].y strictly decreases from pts[0].y to pts[last].y
  let lo = 0;
  let hi = pts.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].y >= wy) lo = mid;
    else hi = mid;
  }
  const a = pts[lo];
  const b = pts[hi];
  const frac = a.y === b.y ? 0 : (a.y - wy) / (a.y - b.y);
  const tx = a.tx + (b.tx - a.tx) * frac;
  const ty = a.ty + (b.ty - a.ty) * frac;
  return {
    x: a.x + (b.x - a.x) * frac,
    y: wy,
    s: a.s + (b.s - a.s) * frac,
    tx,
    ty,
    angle: Math.atan2(ty, tx),
  };
}

export const MAP_CONFIG = {
  // World bounds in simulation units (Auckland CBD -> Newmarket -> Waikato Expy -> Roundabout -> Taupo / Tauranga)
  width: 120300,
  height: 3300,
  minY: SOLVED_TAUPO_CORRIDOR.taupoTownY - 2800,
  cbdWidth: 2760,
  sh1EndX: 5600,
  hamiltonStartX: 105000,
  hamiltonEndX: 107400,
  waikatoPortalStartX: 107550,
  waikatoPortalEndX: 108150,
  roundaboutX: TAUPO_ROUNDABOUT_X,
  roundaboutY: 2100,
  roundaboutInnerR: 65,
  roundaboutOuterR: 165,
  roundaboutLaneR: 115,
  taupoTownY: SOLVED_TAUPO_CORRIDOR.taupoTownY,
  lakeTerraceY: SOLVED_TAUPO_CORRIDOR.taupoTownY - 920,
  taurangaStartX: 118180,
  roadWidth: 160, // 2 lanes each way (40 units per lane + parking/bus curb)
  twoLaneRoadWidth: 92, // 2-lane street (1 lane each way + kerb shoulder)
  expresswayWidth: 280, // 8 lanes (4x32px each way + 24px central concrete median barrier)
  waikatoWidth: 210, // 4 lanes divided (2x40px EB + 24px concrete median + 2x40px WB)
  laneWidth: 36,
  sidewalkWidth: 38,
};

// Street coordinates along the Auckland CBD grid
export const NS_STREETS = [
  { name: 'Nelson St', x: 450, speedLimit: 50, note: 'Multi-lane western arterial' },
  { name: 'Hobson St', x: 1000, speedLimit: 30, note: '6-lane one-way southbound pedestrian corridor' },
  { name: 'Federal St', x: 1550, speedLimit: 30, note: 'SkyCity & Sky Tower precinct' },
  { name: 'Lower Albert St', x: 1850, speedLimit: 30, note: 'Britomart bus interchange corridor' },
  { name: 'Queen St', x: 2150, speedLimit: 30, note: 'Auckland main retail spine' },
  { name: 'Symonds St', x: 2680, speedLimit: 40, note: 'University & Grafton eastern CBD corridor' },
];

// Y coordinates for CBD East-West streets (North / Waterfront down to South / K' Road)
export const EW_STREETS = [
  { name: 'Customs St', y: 450, speedLimit: 40, note: 'One-way eastbound waterfront corridor' },
  { name: 'Victoria St', y: 1100, speedLimit: 30, note: 'Midtown & SkyCity connection' },
  { name: 'Wellesley St', y: 1750, speedLimit: 30, note: 'Civic Theatre & Cultural quarter' },
  { name: 'Karangahape Rd', y: 2400, speedLimit: 40, note: "Famous 'K Road' ridge & SH1 ramps" },
];

// Newmarket 2x2 District Street Grid
export const NEWMARKET_NS_STREETS = [
  { name: 'Gillies Ave', x: 4230, speedLimit: 40, note: 'Newmarket western arterial & SH1 off-ramp' },
  { name: 'Broadway', x: 4870, speedLimit: 40, note: 'Newmarket main retail spine & SH1 on-ramp' },
];

export const NEWMARKET_EW_STREETS = [
  { name: 'Khyber Pass Rd', y: 1650, speedLimit: 40, note: 'Northern Newmarket ridge connector' },
  { name: 'Remuera Rd', y: 2200, speedLimit: 40, note: 'Southern Newmarket & Westfield corridor' },
];

// Hamilton 4x3 District Street Grid (mainly 2-lane streets; TOP-A Mode not available)
export const HAMILTON_NS_STREETS = [
  { name: 'Tristram St', x: 105220, speedLimit: 50, laneCount: 2, width: 92, note: '2-lane western Hamilton arterial' },
  { name: 'Anglesea St', x: 105720, speedLimit: 50, laneCount: 2, width: 92, note: '2-lane Hamilton civic corridor' },
  { name: 'Victoria St (Ham)', x: 106220, speedLimit: 50, laneCount: 4, width: 152, note: 'Main Hamilton CBD spine & Waikato Expy on-ramp' },
  { name: 'Grey St', x: 106720, speedLimit: 50, laneCount: 2, width: 92, note: '2-lane Hamilton East corridor' },
];

export const HAMILTON_EW_STREETS = [
  { name: 'London St', y: 1420, speedLimit: 50, laneCount: 2, width: 92, note: '2-lane northern Hamilton CBD street' },
  { name: 'Ward St', y: 1880, speedLimit: 50, laneCount: 2, width: 92, note: '2-lane Centre Place retail street' },
  { name: 'Bridge St', y: 2340, speedLimit: 50, laneCount: 2, width: 92, note: '2-lane Waikato Expy arrival corridor' },
];

// Taupō 3x3 Downtown Grid Streets (Lake Terrace waterfront + 2 southern blocks connecting SH1)
export const TAUPO_NS_STREETS = [
  { name: 'Titiraupenga St', x: 108350, speedLimit: 40, laneCount: 2, width: 112, note: 'Western Taupō CBD street & retail corridor' },
  { name: 'Tongariro St', x: 108850, speedLimit: 50, laneCount: 4, width: 140, note: 'Central 4-lane SH1 Taupō town spine' },
  { name: 'Ruapehu St', x: 109350, speedLimit: 40, laneCount: 2, width: 112, note: 'Eastern Taupō CBD dining & boutique street' },
];

export const TAUPO_EW_STREETS = [
  { name: 'Lake Terrace', y: SOLVED_TAUPO_CORRIDOR.taupoTownY - 920, speedLimit: 50, laneCount: 2, width: 110, note: 'Lake Taupō waterfront promenade & restaurants' },
  { name: 'Tuwharetoa St', y: SOLVED_TAUPO_CORRIDOR.taupoTownY - 460, speedLimit: 40, laneCount: 2, width: 112, note: 'Central Downtown Taupō shopping corridor' },
  { name: 'Spa Rd', y: SOLVED_TAUPO_CORRIDOR.taupoTownY, speedLimit: 50, laneCount: 4, width: 120, note: 'Southern Taupō SH1 Thermal Explorer gateway' },
];

// Tauranga 3x3 Downtown Grid Streets (1 min east @ 100 km/h from Roundabout)
export const TAURANGA_NS_STREETS = [
  { name: 'Cameron Rd', x: 118180, speedLimit: 50, laneCount: 4, width: 140, note: 'Main Tauranga arterial spine & SH29 gateway' },
  { name: 'Willow St', x: 118680, speedLimit: 40, laneCount: 2, width: 112, note: 'Tauranga civic & Baycourt cultural street' },
  { name: 'The Strand', x: 119180, speedLimit: 30, laneCount: 2, width: 112, note: 'Tauranga Harbour waterfront promenade & cafes' },
];

export const TAURANGA_EW_STREETS = [
  { name: 'Spring St', y: 1640, speedLimit: 40, laneCount: 2, width: 112, note: 'Northern Downtown Tauranga dining & retail street' },
  { name: 'Wharf St', y: 2100, speedLimit: 40, laneCount: 4, width: 120, note: 'SH29 Tauranga CBD central waterfront approach' },
  { name: 'Elizabeth St', y: 2560, speedLimit: 50, laneCount: 2, width: 112, note: 'Southern Downtown Tauranga commercial corridor' },
];

// Smooth curve points linking Waikato Expy end (108150, 2800) to South arm of Roundabout (108850, 2265)
export const WAIKATO_END_CONNECTOR_POINTS: { x: number; y: number }[] = (() => {
  const p0 = { x: 108150, y: 2800 };
  const p1 = { x: 108580, y: 2800 };
  const p2 = { x: 108850, y: 2580 };
  const p3 = { x: 108850, y: 2265 };
  const pts: { x: number; y: number }[] = [];
  const steps = 14;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    const x = u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x;
    const y = u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y;
    pts.push({ x: Math.round(x), y: Math.round(y) });
  }
  return pts;
})();

export interface TaupoRestaurant {
  id: string;
  name: string;
  cuisine: string;
  x: number;
  y: number;
  width: number;
  height: number;
  roofColor: string;
  awningColor: string;
}

export const TAUPO_RESTAURANTS: TaupoRestaurant[] = [
  {
    id: 'tp_bistro',
    name: 'The Bistro Taupo',
    cuisine: 'Contemporary NZ',
    x: 108175,
    y: MAP_CONFIG.lakeTerraceY + 150,
    width: 135,
    height: 100,
    roofColor: '#334155',
    awningColor: '#e11d48',
  },
  {
    id: 'tp_vine',
    name: 'Vine Eatery & Bar',
    cuisine: 'Tapas & Grill',
    x: 108515,
    y: MAP_CONFIG.lakeTerraceY + 150,
    width: 135,
    height: 100,
    roofColor: '#1e293b',
    awningColor: '#0284c7',
  },
  {
    id: 'tp_plateau',
    name: 'Plateau Kitchen',
    cuisine: 'Lakeside Bistro',
    x: 108668,
    y: MAP_CONFIG.lakeTerraceY + 150,
    width: 135,
    height: 100,
    roofColor: '#3f3f46',
    awningColor: '#d97706',
  },
  {
    id: 'tp_edgewater',
    name: 'Edgewater Dining',
    cuisine: 'Fresh Trout & Seafood',
    x: 109032,
    y: MAP_CONFIG.lakeTerraceY + 150,
    width: 135,
    height: 100,
    roofColor: '#1e293b',
    awningColor: '#059669',
  },
  {
    id: 'tp_lonestar',
    name: 'Lone Star Taupo',
    cuisine: 'Steakhouse & Ribs',
    x: 109185,
    y: MAP_CONFIG.lakeTerraceY + 150,
    width: 135,
    height: 100,
    roofColor: '#451a03',
    awningColor: '#dc2626',
  },
  {
    id: 'tp_chippery',
    name: 'Lakefront Fish & Chips',
    cuisine: 'Lake Terrace Takeaway',
    x: 109525,
    y: MAP_CONFIG.lakeTerraceY + 150,
    width: 135,
    height: 100,
    roofColor: '#0f172a',
    awningColor: '#0ea5e9',
  },
];

export const EXPRESSWAY_Y = 2800;

/**
 * Ramps linking Eastern End of Karangahape Rd and Newmarket 2x2 to the 8-lane SH1 Expressway
 */
export const EXPRESSWAY_RAMPS: ExpresswayRamp[] = [
  {
    id: 'kroad_entry',
    name: "SH1 K' Rd Entry Ramp",
    shortLabel: 'ON-RAMP → SH1',
    width: 54,
    speedLimitKmH: 60,
    isOverpass: false,
    connectsTo: 'SH1 Southern Expressway',
    points: [
      { x: 2880, y: 2362 },
      { x: 2990, y: 2386 },
      { x: 3095, y: 2468 },
      { x: 3185, y: 2572 },
      { x: 3275, y: 2644 },
      { x: 3380, y: 2672 },
      { x: 3520, y: 2676 },
    ],
  },
  {
    id: 'kroad_exit',
    name: "SH1 K' Rd Exit Ramp",
    shortLabel: "OFF-RAMP ← K' RD",
    width: 54,
    speedLimitKmH: 60,
    isOverpass: true,
    connectsTo: 'Karangahape Rd',
    points: [
      { x: 3760, y: 2828 },
      { x: 3650, y: 2824 },
      { x: 3545, y: 2770 },
      { x: 3455, y: 2668 },
      { x: 3365, y: 2550 },
      { x: 3250, y: 2468 },
      { x: 3090, y: 2442 },
      { x: 2880, y: 2438 },
    ],
  },
  {
    id: 'newmarket_exit',
    name: 'SH1 Newmarket Exit Ramp',
    shortLabel: 'TO NEWMARKET (OFF-RAMP)',
    width: 54,
    speedLimitKmH: 60,
    isOverpass: false,
    connectsTo: 'Gillies Ave',
    points: [
      { x: 3660, y: 2676 },
      { x: 3785, y: 2670 },
      { x: 3900, y: 2646 },
      { x: 3995, y: 2598 },
      { x: 4075, y: 2545 },
      { x: 4145, y: 2522 },
      { x: 4210, y: 2520 },
    ],
  },
  {
    id: 'newmarket_entry',
    name: 'SH1 Newmarket Entry Ramp',
    shortLabel: 'TO CITY CENTRE (ON-RAMP)',
    width: 62,
    speedLimitKmH: 60,
    isOverpass: false,
    connectsTo: 'SH1 Southern Expressway',
    points: [
      { x: 4270, y: 2960 },
      { x: 4270, y: 3032 },
      { x: 4225, y: 3090 },
      { x: 4140, y: 3104 },
      { x: 4025, y: 3076 },
      { x: 3915, y: 3010 },
      { x: 3805, y: 2954 },
      { x: 3685, y: 2926 },
      { x: 3500, y: 2924 },
    ],
  },
  {
    id: 'waikato_nm_entry',
    name: 'Waikato Expy Newmarket On-Ramp',
    shortLabel: 'TO HAMILTON (WAIKATO EXPY →)',
    width: 56,
    speedLimitKmH: 80,
    isOverpass: false,
    connectsTo: 'Waikato Expressway',
    points: [
      { x: 4896, y: 2280 },
      { x: 4908, y: 2435 },
      { x: 4978, y: 2562 },
      { x: 5118, y: 2652 },
      { x: 5310, y: 2692 },
      { x: 5560, y: 2726 },
    ],
  },
  {
    id: 'waikato_nm_exit',
    name: 'Waikato Expy Newmarket Off-Ramp',
    shortLabel: 'NEWMARKET EXIT (REMUERA RD ↖)',
    width: 54,
    speedLimitKmH: 70,
    isOverpass: true,
    connectsTo: 'Remuera Rd',
    points: [
      { x: 5760, y: 2874 },
      { x: 5620, y: 2868 },
      { x: 5505, y: 2786 },
      { x: 5415, y: 2628 },
      { x: 5325, y: 2442 },
      { x: 5205, y: 2292 },
      { x: 5065, y: 2232 },
      { x: 4950, y: 2226 },
    ],
  },
  {
    id: 'waikato_ham_exit',
    name: 'Waikato Expy Hamilton Off-Ramp',
    shortLabel: 'HAMILTON ENTRY ↗ (BRIDGE ST)',
    width: 54,
    speedLimitKmH: 70,
    isOverpass: false,
    connectsTo: 'Bridge St',
    points: [
      { x: 104360, y: 2726 },
      { x: 104550, y: 2718 },
      { x: 104740, y: 2665 },
      { x: 104910, y: 2545 },
      { x: 105040, y: 2415 },
      { x: 105174, y: 2324 },
    ],
  },
  {
    id: 'waikato_ham_entry',
    name: 'Waikato Expy Hamilton On-Ramp',
    shortLabel: 'TO AUCKLAND (WAIKATO EXPY ←)',
    width: 60,
    speedLimitKmH: 80,
    isOverpass: false,
    connectsTo: 'Waikato Expressway',
    points: [
      { x: 106256, y: 2960 },
      { x: 106256, y: 3032 },
      { x: 106210, y: 3090 },
      { x: 106125, y: 3104 },
      { x: 106010, y: 3076 },
      { x: 105900, y: 3010 },
      { x: 105790, y: 2948 },
      { x: 105660, y: 2890 },
      { x: 105480, y: 2874 },
    ],
  },
  {
    id: 'waikato_ham_eb_entry',
    name: 'Waikato Expy Hamilton East On-Ramp',
    shortLabel: 'TO ROUNDABOUT / TAUPŌ / TAURANGA →',
    width: 56,
    speedLimitKmH: 80,
    isOverpass: false,
    connectsTo: 'Waikato Expressway',
    points: [
      { x: 106743, y: 2386 },
      { x: 106755, y: 2495 },
      { x: 106815, y: 2600 },
      { x: 106935, y: 2678 },
      { x: 107090, y: 2714 },
      { x: 107280, y: 2726 },
    ],
  },
  {
    id: 'waikato_ham_wb_exit',
    name: 'Waikato Expy Hamilton Westbound Entry Ramp',
    shortLabel: 'HAMILTON ENTRY ↖ (BRIDGE ST)',
    width: 54,
    speedLimitKmH: 70,
    isOverpass: true,
    connectsTo: 'Bridge St',
    points: [
      { x: 107500, y: 2874 },
      { x: 107360, y: 2866 },
      { x: 107240, y: 2786 },
      { x: 107150, y: 2640 },
      { x: 107045, y: 2480 },
      { x: 106935, y: 2388 },
      { x: 106845, y: 2365 },
      { x: 106766, y: 2363 },
    ],
  },
];

/**
 * Build all road segments forming the CBD grid, 8-lane Expressway, and Newmarket 2x2 grid
 */
export function buildRoadSegments(): RoadSegment[] {
  const segments: RoadSegment[] = [];

  // 1. CBD Horizontal East-West Roads (terminate at Symonds St except K' Rd extending to SH1 ramps at x = 2890)
  EW_STREETS.forEach((ew, idx) => {
    segments.push({
      id: `ew_${idx}_${ew.name.replace(/\s+/g, '_')}`,
      name: ew.name,
      x1: 0,
      y1: ew.y,
      x2: ew.name === 'Karangahape Rd' ? 2890 : MAP_CONFIG.cbdWidth,
      y2: ew.y,
      width: MAP_CONFIG.roadWidth,
      laneCount: 4,
      speedLimitKmH: ew.speedLimit,
      direction: 'horizontal',
      hasBusLanesAndMedian: ew.name === 'Wellesley St',
      isOneWay: ew.name === 'Customs St',
      oneWayDirection: ew.name === 'Customs St' ? 'E' : undefined,
      district: 'cbd',
    });
  });

  // 2. CBD Vertical North-South Roads (continuous edge-to-edge top to bottom)
  NS_STREETS.forEach((ns, idx) => {
    const isHobson = ns.name === 'Hobson St';
    segments.push({
      id: `ns_${idx}_${ns.name.replace(/\s+/g, '_')}`,
      name: ns.name,
      x1: ns.x,
      y1: 0,
      x2: ns.x,
      y2: MAP_CONFIG.height,
      width: isHobson ? 192 : MAP_CONFIG.roadWidth,
      laneCount: isHobson ? 6 : 4,
      speedLimitKmH: ns.speedLimit,
      direction: 'vertical',
      hasBusLanesAndMedian: false,
      isOneWay: isHobson,
      oneWayDirection: isHobson ? 'S' : undefined,
      district: 'cbd',
    });
  });

  // 3. 8-Lane SH1 Southern Expressway (CBD to Newmarket: x = 0..5600)
  segments.push({
    id: 'expy_sh1_southern',
    name: 'SH1 Southern Expressway',
    x1: 0,
    y1: EXPRESSWAY_Y,
    x2: MAP_CONFIG.sh1EndX,
    y2: EXPRESSWAY_Y,
    width: MAP_CONFIG.expresswayWidth,
    laneCount: 8,
    speedLimitKmH: 100,
    direction: 'horizontal',
    isExpressway: true,
    district: 'expressway',
  });

  // 3b. 4-Lane Divided Waikato Expressway (After Newmarket to Hamilton & Roundabout Portal: 10 min to Hamilton @ 110 km/h)
  segments.push({
    id: 'expy_waikato',
    name: 'Waikato Expressway',
    x1: MAP_CONFIG.sh1EndX,
    y1: EXPRESSWAY_Y,
    x2: MAP_CONFIG.waikatoPortalEndX,
    y2: EXPRESSWAY_Y,
    width: MAP_CONFIG.waikatoWidth,
    laneCount: 4,
    speedLimitKmH: 110,
    direction: 'horizontal',
    isExpressway: true,
    district: 'waikato_expressway',
  });

  // 4. Newmarket 2x2 Grid Streets (flush intersections, zero dead ends)
  NEWMARKET_EW_STREETS.forEach((ew, idx) => {
    segments.push({
      id: `nm_ew_${idx}_${ew.name.replace(/\s+/g, '_')}`,
      name: ew.name,
      x1: 4150,
      y1: ew.y,
      x2: 4950,
      y2: ew.y,
      width: MAP_CONFIG.roadWidth,
      laneCount: 4,
      speedLimitKmH: ew.speedLimit,
      direction: 'horizontal',
      district: 'newmarket',
    });
  });

  NEWMARKET_NS_STREETS.forEach((ns, idx) => {
    const isGillies = ns.name === 'Gillies Ave';
    segments.push({
      id: `nm_ns_${idx}_${ns.name.replace(/\s+/g, '_')}`,
      name: ns.name,
      x1: ns.x,
      y1: 1570,
      x2: ns.x,
      y2: isGillies ? 3045 : 2280,
      width: MAP_CONFIG.roadWidth,
      laneCount: 4,
      speedLimitKmH: ns.speedLimit,
      direction: 'vertical',
      district: 'newmarket',
    });
  });

  // 5. Hamilton 4x3 Grid Streets (mainly 2-lane streets; Victoria St (Ham) is 4-lane main spine)
  HAMILTON_EW_STREETS.forEach((ew, idx) => {
    segments.push({
      id: `ham_ew_${idx}_${ew.name.replace(/\s+/g, '_')}`,
      name: ew.name,
      x1: 105174,
      y1: ew.y,
      x2: 106766,
      y2: ew.y,
      width: ew.width,
      laneCount: ew.laneCount,
      speedLimitKmH: ew.speedLimit,
      direction: 'horizontal',
      district: 'hamilton',
    });
  });

  HAMILTON_NS_STREETS.forEach((ns, idx) => {
    const isVictoriaHam = ns.name === 'Victoria St (Ham)';
    segments.push({
      id: `ham_ns_${idx}_${ns.name.replace(/\s+/g, '_')}`,
      name: ns.name,
      x1: ns.x,
      y1: 1374,
      x2: ns.x,
      y2: isVictoriaHam ? 3045 : 2386,
      width: ns.width,
      laneCount: ns.laneCount,
      speedLimitKmH: ns.speedLimit,
      direction: 'vertical',
      district: 'hamilton',
    });
  });

  // 6. SH1 Thermal Explorer Hwy North from Roundabout to Taupo (45 sec super-winding @ 100 km/h)
  segments.push({
    id: 'hwy_taupo_north',
    name: 'SH1 Thermal Explorer Hwy (Taupo)',
    x1: MAP_CONFIG.roundaboutX,
    y1: MAP_CONFIG.taupoTownY,
    x2: MAP_CONFIG.roundaboutX,
    y2: MAP_CONFIG.roundaboutY - MAP_CONFIG.roundaboutOuterR,
    width: 120,
    laneCount: 2,
    speedLimitKmH: 100,
    direction: 'vertical',
    district: 'taupo_highway',
  });

  // 7. 3x3 Downtown Taupō Grid Streets (Lake Terrace waterfront + Tuwharetoa St + Spa Rd x Titiraupenga St + Tongariro St + Ruapehu St)
  TAUPO_EW_STREETS.forEach((ew, idx) => {
    const isLakeTerrace = ew.name === 'Lake Terrace';
    segments.push({
      id: `tp_ew_${idx}_${ew.name.replace(/\s+/g, '_')}`,
      name: ew.name,
      x1: isLakeTerrace ? 108060 : 108280,
      y1: ew.y,
      x2: isLakeTerrace ? 109640 : 109420,
      y2: ew.y,
      width: ew.width,
      laneCount: ew.laneCount,
      speedLimitKmH: ew.speedLimit,
      direction: 'horizontal',
      district: 'taupo',
    });
  });

  TAUPO_NS_STREETS.forEach((ns, idx) => {
    segments.push({
      id: `tp_ns_${idx}_${ns.name.replace(/\s+/g, '_')}`,
      name: ns.name,
      x1: ns.x,
      y1: MAP_CONFIG.lakeTerraceY - 55,
      x2: ns.x,
      y2: MAP_CONFIG.taupoTownY + 60,
      width: ns.width,
      laneCount: ns.laneCount,
      speedLimitKmH: ns.speedLimit,
      direction: 'vertical',
      district: 'taupo',
    });
  });

  // 8. SH29 Kaimai / Tauranga Hwy East from Roundabout to 3x3 Downtown Tauranga (1 min @ 100 km/h)
  segments.push({
    id: 'hwy_tauranga_east',
    name: 'SH29 Tauranga Hwy',
    x1: MAP_CONFIG.roundaboutX + MAP_CONFIG.roundaboutOuterR,
    y1: MAP_CONFIG.roundaboutY,
    x2: MAP_CONFIG.taurangaStartX,
    y2: MAP_CONFIG.roundaboutY,
    width: 120,
    laneCount: 2,
    speedLimitKmH: 100,
    direction: 'horizontal',
    district: 'tauranga_highway',
  });

  // 9. 3x3 Downtown Tauranga Grid Streets (Cameron Rd, Willow St, The Strand x Spring St, Wharf St, Elizabeth St)
  TAURANGA_EW_STREETS.forEach((ew, idx) => {
    segments.push({
      id: `trg_ew_${idx}_${ew.name.replace(/\s+/g, '_')}`,
      name: ew.name,
      x1: 118110,
      y1: ew.y,
      x2: 119236,
      y2: ew.y,
      width: ew.width,
      laneCount: ew.laneCount,
      speedLimitKmH: ew.speedLimit,
      direction: 'horizontal',
      district: 'tauranga',
    });
  });

  TAURANGA_NS_STREETS.forEach((ns, idx) => {
    segments.push({
      id: `trg_ns_${idx}_${ns.name.replace(/\s+/g, '_')}`,
      name: ns.name,
      x1: ns.x,
      y1: 1584,
      x2: ns.x,
      y2: 2616,
      width: ns.width,
      laneCount: ns.laneCount,
      speedLimitKmH: ns.speedLimit,
      direction: 'vertical',
      district: 'tauranga',
    });
  });

  return segments;
}

/**
 * Signalized Intersections definitions (CBD 6x4 + Newmarket 2x2)
 */
export function buildIntersections(): IntersectionSignal[] {
  const intersections: IntersectionSignal[] = [];

  // CBD Intersections
  EW_STREETS.forEach((ew) => {
    NS_STREETS.forEach((ns) => {
      const id = `int_${ns.name.replace(/\s+/g, '')}_${ew.name.replace(/\s+/g, '')}`;
      const name = `${ns.name} & ${ew.name}`;

      intersections.push({
        id,
        name,
        x: ns.x,
        y: ew.y,
        northSouthStreet: ns.name,
        eastWestStreet: ew.name,
        cycleTimer: Math.random() * 24,
        cycleTotalDuration: 28,
        nsLight: 'green',
        ewLight: 'red',
        nsPedWalk: 'wait',
        ewPedWalk: 'walk',
        stopDistance: MAP_CONFIG.roadWidth / 2 + 35,
      });
    });
  });

  // Newmarket 2x2 Intersections (4 corners)
  NEWMARKET_EW_STREETS.forEach((ew) => {
    NEWMARKET_NS_STREETS.forEach((ns) => {
      const id = `int_nm_${ns.name.replace(/\s+/g, '')}_${ew.name.replace(/\s+/g, '')}`;
      const name = `${ns.name} & ${ew.name}`;

      intersections.push({
        id,
        name,
        x: ns.x,
        y: ew.y,
        northSouthStreet: ns.name,
        eastWestStreet: ew.name,
        cycleTimer: Math.random() * 24,
        cycleTotalDuration: 28,
        nsLight: 'green',
        ewLight: 'red',
        nsPedWalk: 'wait',
        ewPedWalk: 'walk',
        stopDistance: MAP_CONFIG.roadWidth / 2 + 35,
      });
    });
  });

  // Newmarket Interchange North Ramp-Terminal Signalized Intersection (Red Off-Ramp meets Gillies Ave Overbridge)
  intersections.push({
    id: 'int_nm_GilliesAve_OffRamp',
    name: 'Gillies Ave & SH1 Off-Ramp',
    x: 4230,
    y: 2520,
    northSouthStreet: 'Gillies Ave',
    eastWestStreet: 'SH1 Newmarket Exit Ramp',
    cycleTimer: 8,
    cycleTotalDuration: 28,
    nsLight: 'green',
    ewLight: 'red',
    nsPedWalk: 'wait',
    ewPedWalk: 'walk',
    stopDistance: MAP_CONFIG.roadWidth / 2 + 35,
  });

  // Hamilton 4x3 Intersections (12 corners)
  HAMILTON_EW_STREETS.forEach((ew) => {
    HAMILTON_NS_STREETS.forEach((ns) => {
      const id = `int_ham_${ns.name.replace(/[^A-Za-z0-9]/g, '')}_${ew.name.replace(/[^A-Za-z0-9]/g, '')}`;
      const name = `${ns.name} & ${ew.name}`;

      intersections.push({
        id,
        name,
        x: ns.x,
        y: ew.y,
        northSouthStreet: ns.name,
        eastWestStreet: ew.name,
        cycleTimer: Math.random() * 24,
        cycleTotalDuration: 28,
        nsLight: 'green',
        ewLight: 'red',
        nsPedWalk: 'wait',
        ewPedWalk: 'walk',
        stopDistance: Math.max(ns.width, ew.width) / 2 + 35,
      });
    });
  });

  // Downtown Taupō 3x3 Intersections (9 corners)
  TAUPO_EW_STREETS.forEach((ew) => {
    TAUPO_NS_STREETS.forEach((ns) => {
      const id = `int_tp_${ns.name.replace(/[^A-Za-z0-9]/g, '')}_${ew.name.replace(/[^A-Za-z0-9]/g, '')}`;
      const name = `${ns.name} & ${ew.name}`;

      intersections.push({
        id,
        name,
        x: ns.x,
        y: ew.y,
        northSouthStreet: ns.name,
        eastWestStreet: ew.name,
        cycleTimer: Math.random() * 24,
        cycleTotalDuration: 28,
        nsLight: 'green',
        ewLight: 'red',
        nsPedWalk: 'wait',
        ewPedWalk: 'walk',
        stopDistance: Math.max(ns.width, ew.width) / 2 + 35,
      });
    });
  });

  // Downtown Tauranga 3x3 Intersections (9 corners)
  TAURANGA_EW_STREETS.forEach((ew) => {
    TAURANGA_NS_STREETS.forEach((ns) => {
      const id = `int_trg_${ns.name.replace(/[^A-Za-z0-9]/g, '')}_${ew.name.replace(/[^A-Za-z0-9]/g, '')}`;
      const name = `${ns.name} & ${ew.name}`;

      intersections.push({
        id,
        name,
        x: ns.x,
        y: ew.y,
        northSouthStreet: ns.name,
        eastWestStreet: ew.name,
        cycleTimer: Math.random() * 24,
        cycleTotalDuration: 28,
        nsLight: 'green',
        ewLight: 'red',
        nsPedWalk: 'wait',
        ewPedWalk: 'walk',
        stopDistance: Math.max(ns.width, ew.width) / 2 + 35,
      });
    });
  });

  return intersections;
}

/**
 * Iconic Auckland CBD & Newmarket Landmarks - Strictly positioned inside city blocks!
 */
export const AUCKLAND_LANDMARKS: AucklandLandmark[] = [
  {
    name: 'Sky Tower',
    x: 1275,
    y: 840,
    width: 90,
    height: 90,
    color: '#0284c7',
    description: '328m Auckland Icon & SkyCity Precinct',
    iconType: 'tower',
  },
  {
    name: 'Waitematā Ferry Terminal',
    x: 2410,
    y: 120,
    width: 220,
    height: 110,
    color: '#0369a1',
    description: 'Auckland Ferry Terminal & Hauraki Gulf',
    iconType: 'harbour',
  },
  {
    name: 'Civic Theatre',
    x: 2420,
    y: 1480,
    width: 130,
    height: 90,
    color: '#d97706',
    description: 'Historic 1929 Atmospheric Cinema',
    iconType: 'theatre',
  },
  {
    name: 'Auckland Town Hall',
    x: 2420,
    y: 2075,
    width: 120,
    height: 90,
    color: '#b45309',
    description: 'Edwardian Baroque Heritage Hall & Organ',
    iconType: 'hall',
  },
  {
    name: 'Britomart Transport Hub',
    x: 2420,
    y: 750,
    width: 140,
    height: 80,
    color: '#475569',
    description: 'Central Auckland Railway & Bus Terminal',
    iconType: 'building',
  },
  {
    name: "K' Road Heritage Quarter",
    x: 725,
    y: 2230,
    width: 180,
    height: 70,
    color: '#9333ea',
    description: 'Eclectic boutiques, vintage music, and dining',
    iconType: 'building',
  },
  {
    name: 'Westfield Newmarket',
    x: 4550,
    y: 1925,
    width: 250,
    height: 170,
    color: '#0f766e',
    description: 'Flagship Newmarket retail & dining precinct',
    iconType: 'mall',
  },
  {
    name: 'Centre Place Hamilton',
    x: 105970,
    y: 1650,
    width: 220,
    height: 150,
    color: '#0f766e',
    description: 'Central Hamilton CBD mall & dining hub',
    iconType: 'mall',
  },
  {
    name: 'Waikato Museum Te Whare Taonga',
    x: 106470,
    y: 2110,
    width: 170,
    height: 120,
    color: '#7c2d12',
    description: 'Riverside cultural & art museum of the Waikato',
    iconType: 'hall',
  },
  {
    name: 'Lake Taupō Waterfront',
    x: 108850,
    y: MAP_CONFIG.lakeTerraceY - 440,
    width: 560,
    height: 180,
    color: '#0284c7',
    description: 'Volcanic alpine lake & Taupo boat jetty',
    iconType: 'lake',
  },
  {
    name: 'Baycourt & Civic Tauranga',
    x: 118430,
    y: 1870,
    width: 190,
    height: 140,
    color: '#0f766e',
    description: 'Downtown Tauranga Civic & Performing Arts precinct',
    iconType: 'hall',
  },
  {
    name: 'Tauranga Waterfront Dining',
    x: 118930,
    y: 1870,
    width: 180,
    height: 140,
    color: '#0369a1',
    description: 'The Strand harbourside dining & boardwalk',
    iconType: 'mall',
  },
];

export interface CityBlockBuilding {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  floors: number;
  baseColor: string;
  roofColor: string;
  roofType: 'helipad' | 'hvac' | 'terrace' | 'skylight';
  district?: 'cbd' | 'newmarket' | 'hamilton' | 'taupo' | 'tauranga';
}

/**
 * Auckland CBD City Buildings - strictly positioned in city blocks with 0% chance of overlapping any road!
 */
export const AUCKLAND_CITY_BUILDINGS: CityBlockBuilding[] = [
  // Block 1: Between Nelson (450) and Hobson (1000), Customs (450) and Victoria (1100)
  // X: 570 - 880, Y: 570 - 980
  {
    id: 'b1_anz',
    name: 'ANZ Centre',
    x: 650,
    y: 720,
    width: 120,
    height: 140,
    floors: 32,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'helipad',
  },
  {
    id: 'b1_telecom',
    name: 'Spark City Tower',
    x: 785,
    y: 720,
    width: 100,
    height: 130,
    floors: 24,
    baseColor: '#0f172a',
    roofColor: '#1e293b',
    roofType: 'hvac',
  },
  {
    id: 'b1_hotel',
    name: 'Grand Millennium Hotel',
    x: 715,
    y: 890,
    width: 210,
    height: 100,
    floors: 16,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'terrace',
  },

  // Block 2: Between Hobson (1000) and Federal (1550), Customs (450) and Victoria (1100)
  // (Sky Tower sits at 1275, 840)
  {
    id: 'b2_casino',
    name: 'SkyCity Hotel & Casino',
    x: 1215,
    y: 690,
    width: 110,
    height: 110,
    floors: 18,
    baseColor: '#1e1b4b',
    roofColor: '#312e81',
    roofType: 'skylight',
  },
  {
    id: 'b2_fed_tower',
    name: 'Federal Apartments',
    x: 1390,
    y: 690,
    width: 120,
    height: 110,
    floors: 28,
    baseColor: '#1e293b',
    roofColor: '#0f172a',
    roofType: 'hvac',
  },

  // Block 3: Between Nelson (450) and Hobson (1000), Victoria (1100) and Wellesley (1750)
  // X: 570 - 880, Y: 1220 - 1630
  {
    id: 'b3_asb',
    name: 'ASB North Wharf Centre',
    x: 650,
    y: 1380,
    width: 120,
    height: 140,
    floors: 22,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'hvac',
  },
  {
    id: 'b3_court',
    name: 'District Law Precinct',
    x: 785,
    y: 1380,
    width: 100,
    height: 140,
    floors: 15,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'skylight',
  },
  {
    id: 'b3_media',
    name: 'TVNZ Television Centre',
    x: 715,
    y: 1540,
    width: 210,
    height: 90,
    floors: 12,
    baseColor: '#0f172a',
    roofColor: '#1e293b',
    roofType: 'terrace',
  },

  // Block 4: Between Hobson (1000) and Federal (1550), Victoria (1100) and Wellesley (1750)
  // X: 1120 - 1430, Y: 1220 - 1630
  {
    id: 'b4_elliott',
    name: 'Elliott Stables Dining',
    x: 1210,
    y: 1380,
    width: 120,
    height: 130,
    floors: 14,
    baseColor: '#374151',
    roofColor: '#4b5563',
    roofType: 'terrace',
  },
  {
    id: 'b4_pwc',
    name: 'PwC Commercial Tower',
    x: 1350,
    y: 1380,
    width: 110,
    height: 130,
    floors: 35,
    baseColor: '#0f172a',
    roofColor: '#1e293b',
    roofType: 'helipad',
  },
  {
    id: 'b4_atrium',
    name: 'Crowne Plaza Tower',
    x: 1280,
    y: 1540,
    width: 200,
    height: 90,
    floors: 26,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'hvac',
  },

  // Block 5: Between Nelson (450) and Hobson (1000), Wellesley (1750) and K' Rd (2400)
  // X: 570 - 880, Y: 1870 - 2280
  {
    id: 'b5_apartments',
    name: 'Myers Park Residences',
    x: 650,
    y: 2040,
    width: 120,
    height: 130,
    floors: 18,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'terrace',
  },
  {
    id: 'b5_studios',
    name: 'Vincent St Studios',
    x: 785,
    y: 2040,
    width: 100,
    height: 130,
    floors: 16,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'hvac',
  },

  // Block 6: Between Hobson (1000) and Federal (1550), Wellesley (1750) and K' Rd (2400)
  // X: 1135 - 1430 (strictly inside block, clear of Hobson promenade and Federal St)
  {
    id: 'b6_aotea',
    name: 'Aotea Centre & Plaza',
    x: 1220,
    y: 2000,
    width: 140,
    height: 120,
    floors: 12,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'skylight',
  },
  {
    id: 'b6_aut',
    name: 'AUT City Campus Tower',
    x: 1365,
    y: 2000,
    width: 115,
    height: 120,
    floors: 26,
    baseColor: '#0f172a',
    roofColor: '#1e293b',
    roofType: 'helipad',
  },
  {
    id: 'b6_mayoral',
    name: 'Mayoral Drive Suites',
    x: 1290,
    y: 2175,
    width: 240,
    height: 110,
    floors: 20,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'hvac',
  },

  // Block 7: East of Queen St (2150), between Customs (450) and Victoria (1100)
  // X: 2270 - 2650, Y: 570 - 980
  {
    id: 'b7_shortland',
    name: 'Vero Centre (Shortland St)',
    x: 2420,
    y: 620,
    width: 140,
    height: 110,
    floors: 38,
    baseColor: '#0f172a',
    roofColor: '#1e293b',
    roofType: 'helipad',
  },
  {
    id: 'b7_commercial_bay',
    name: 'Commercial Bay Tower',
    x: 2420,
    y: 900,
    width: 150,
    height: 120,
    floors: 39,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'skylight',
  },

  // Block 8: East of Queen St (2150), between Victoria (1100) and Wellesley (1750)
  // X: 2270 - 2650, Y: 1220 - 1630
  {
    id: 'b8_q_theatre',
    name: 'Q Theatre & Arts Centre',
    x: 2420,
    y: 1310,
    width: 130,
    height: 110,
    floors: 14,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'terrace',
  },

  // Block 9: East of Queen St (2150), south of Wellesley (1750) to K' Rd (2400)
  // X: 2270 - 2550, Y: 1870 - 2280
  {
    id: 'b9_art_gallery',
    name: 'Auckland Art Gallery Toi o Tāmaki',
    x: 2420,
    y: 2230,
    width: 150,
    height: 100,
    floors: 8,
    baseColor: '#475569',
    roofColor: '#64748b',
    roofType: 'skylight',
  },

  // Newmarket District Buildings (around 2x2 grid at X: 4230..4870, Y: 1650..2200)
  {
    id: 'nm_rialto',
    name: 'Rialto Cinemas Newmarket',
    x: 4550,
    y: 1440,
    width: 180,
    height: 110,
    floors: 5,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'skylight',
  },
  {
    id: 'nm_olympic',
    name: 'Olympic Pools & Fitness',
    x: 3980,
    y: 1925,
    width: 140,
    height: 170,
    floors: 4,
    baseColor: '#0f172a',
    roofColor: '#0284c7',
    roofType: 'skylight',
  },
  {
    id: 'nm_277',
    name: '277 Broadway Centre',
    x: 5110,
    y: 1925,
    width: 140,
    height: 180,
    floors: 8,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'terrace',
  },

  // Hamilton 4x3 District Buildings (strictly inside 4x3 city blocks)
  {
    id: 'ham_wintec',
    name: 'Wintec City Campus',
    x: 105470,
    y: 1650,
    width: 200,
    height: 150,
    floors: 6,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'skylight',
    district: 'hamilton',
  },
  {
    id: 'ham_civic',
    name: 'Hamilton Civic Square',
    x: 105470,
    y: 2110,
    width: 190,
    height: 140,
    floors: 7,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'terrace',
    district: 'hamilton',
  },
  {
    id: 'ham_skycity',
    name: 'SKYCITY Hamilton',
    x: 106470,
    y: 1650,
    width: 170,
    height: 140,
    floors: 10,
    baseColor: '#1e1b4b',
    roofColor: '#312e81',
    roofType: 'helipad',
    district: 'hamilton',
  },
  {
    id: 'ham_garden_place',
    name: 'Garden Place Tower',
    x: 105970,
    y: 2110,
    width: 160,
    height: 140,
    floors: 14,
    baseColor: '#0f172a',
    roofColor: '#1e293b',
    roofType: 'hvac',
    district: 'hamilton',
  },
  {
    id: 'ham_northerner',
    name: 'Waikato Regional House',
    x: 105970,
    y: 1210,
    width: 220,
    height: 110,
    floors: 8,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'hvac',
    district: 'hamilton',
  },

  // Downtown Taupō 3x3 Buildings (Titiraupenga 108350, Tongariro 108850, Ruapehu 109350 x Lake Terrace, Tuwharetoa, Spa Rd)
  {
    id: 'tp_suncourt',
    name: 'Suncourt Plaza Hotel',
    x: 108593,
    y: MAP_CONFIG.lakeTerraceY + 285,
    width: 185,
    height: 110,
    floors: 7,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'terrace',
    district: 'taupo',
  },
  {
    id: 'tp_tongariro_mall',
    name: 'Tongariro Domain Arcade',
    x: 109107,
    y: MAP_CONFIG.lakeTerraceY + 285,
    width: 185,
    height: 110,
    floors: 4,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'skylight',
    district: 'taupo',
  },
  {
    id: 'tp_great_lake_centre',
    name: 'Great Lake Centre',
    x: 108593,
    y: MAP_CONFIG.taupoTownY - 230,
    width: 185,
    height: 140,
    floors: 5,
    baseColor: '#0f172a',
    roofColor: '#1e293b',
    roofType: 'skylight',
    district: 'taupo',
  },
  {
    id: 'tp_civic',
    name: 'Taupō Civic Chambers',
    x: 109107,
    y: MAP_CONFIG.taupoTownY - 230,
    width: 185,
    height: 140,
    floors: 6,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'helipad',
    district: 'taupo',
  },

  // Downtown Tauranga 3x3 Buildings (Cameron Rd 118180, Willow St 118680, The Strand 119180 x Spring 1640, Wharf 2100, Elizabeth 2560)
  {
    id: 'trg_trustpower',
    name: 'Trustpower House',
    x: 118430,
    y: 2330,
    width: 190,
    height: 145,
    floors: 12,
    baseColor: '#0f172a',
    roofColor: '#1e293b',
    roofType: 'skylight',
    district: 'tauranga',
  },
  {
    id: 'trg_devonport_tower',
    name: 'Devonport Towers',
    x: 118930,
    y: 2330,
    width: 185,
    height: 140,
    floors: 14,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'helipad',
    district: 'tauranga',
  },
  {
    id: 'trg_cameron_plaza',
    name: 'Cameron Road Centre',
    x: 117930,
    y: 1870,
    width: 165,
    height: 150,
    floors: 7,
    baseColor: '#334155',
    roofColor: '#475569',
    roofType: 'terrace',
    district: 'tauranga',
  },
  {
    id: 'trg_elizabeth_mall',
    name: 'Elizabeth Street Arcade',
    x: 118430,
    y: 2770,
    width: 200,
    height: 120,
    floors: 5,
    baseColor: '#1e293b',
    roofColor: '#334155',
    roofType: 'skylight',
    district: 'tauranga',
  },
];

export const AUCKLAND_DESTINATIONS: import('../types/sim').GPSDestination[] = [
  {
    id: 'skytower',
    name: 'Sky Tower & SkyCity',
    streetName: 'Victoria St & Federal St',
    x: 1275,
    y: 840,
    description: 'Iconic 328m needle and entertainment precinct',
  },
  {
    id: 'ferry_terminal',
    name: 'Waitematā Ferry Terminal',
    streetName: 'Queen St & Customs St',
    x: 2150,
    y: 450,
    description: 'Downtown waterfront and Devonport ferries',
  },
  {
    id: 'civic_theatre',
    name: 'The Civic Theatre',
    streetName: 'Queen St & Wellesley St',
    x: 2420,
    y: 1480,
    description: 'Heritage Moorish atmospheric performing arts theatre',
  },
  {
    id: 'britomart',
    name: 'Britomart Bus & Train Hub',
    streetName: 'Lower Albert St & Customs St',
    x: 2420,
    y: 750,
    description: 'Central transport interchange and historic precinct',
  },
  {
    id: 'kroad',
    name: "K' Road Bohemian District",
    streetName: 'Karangahape Rd & Nelson St',
    x: 725,
    y: 2230,
    description: 'Vintage stores, vinyl shops, and live music',
  },
  {
    id: 'newmarket',
    name: 'Westfield Newmarket (via SH1)',
    streetName: 'Broadway & Remuera Rd',
    x: 4550,
    y: 1925,
    description: 'Take K Road SH1 Entry Ramp Eastbound to Newmarket',
  },
  {
    id: 'hamilton',
    name: 'Hamilton CBD (via Waikato Expy)',
    streetName: 'Victoria St (Ham) & Bridge St',
    x: 106220,
    y: 1880,
    description: '10-minute drive East from Newmarket along 110 km/h Waikato Expressway',
  },
  {
    id: 'roundabout',
    name: 'Waikato Expy End Roundabout',
    streetName: 'SH1 / SH29 Interchange',
    x: 108850,
    y: 2100,
    description: 'Roundabout to Taupō (45s @ 100 km/h super-winding), Tauranga (1m @ 100 km/h) & Hamilton',
  },
  {
    id: 'taupo',
    name: 'Downtown Taupō (3×3 & Lake)',
    streetName: 'Tongariro St & Lake Terrace',
    x: 108850,
    y: MAP_CONFIG.lakeTerraceY,
    description: '45-second super-winding pass North @ 100 km/h into 3×3 Downtown Taupō, Lake Taupō & restaurants',
  },
  {
    id: 'tauranga',
    name: 'Downtown Tauranga (3×3 Grid)',
    streetName: 'Wharf St & The Strand',
    x: 118680,
    y: 2100,
    description: '1-minute drive East @ 100 km/h from Roundabout into 3×3 Downtown Tauranga',
  },
];

export const SPAWN_LOCATIONS: import('../types/sim').SpawnLocation[] = [
  {
    id: 'city',
    indexLabel: '01.',
    name: 'City (Original Spawn Point)',
    streetName: 'Queen St',
    districtLabel: 'Queen St · Auckland CBD Grid',
    description: 'Northbound in central Auckland toward Customs St, Sky Tower, and Waitematā Harbour.',
    x: 2150 - 26,
    y: 1950,
    angle: -Math.PI / 2,
  },
  {
    id: 'westfield_newmarket',
    indexLabel: '02.',
    name: 'Westfield Newmarket',
    streetName: 'Broadway',
    districtLabel: 'Broadway · Newmarket 2×2',
    description: 'Right alongside Westfield Newmarket — head south onto Waikato Expressway (10 min @ 110 km/h to Hamilton).',
    x: 4870 - 26,
    y: 1925,
    angle: -Math.PI / 2,
  },
  {
    id: 'hamilton',
    indexLabel: '03.',
    name: 'Hamilton (4×3 Grid)',
    streetName: 'Victoria St (Ham)',
    districtLabel: 'Victoria St · 4×3 Mainly 2-Lane Grid',
    description: 'Inside 4×3 Hamilton with mainly 2-lane streets, 15 Bus Stops & Waikato Expressway access (TOP-A N/A).',
    x: 106220 - 26,
    y: 1880,
    angle: -Math.PI / 2,
  },
  {
    id: 'roundabout',
    indexLabel: '04.',
    name: 'Waikato Expy Roundabout',
    streetName: 'Waikato Expy Approach',
    districtLabel: 'End of Waikato Expy · Split Junction',
    description: 'Arrive at the roundabout for Taupō (45s super-winding @ 100 km/h), Tauranga (1m @ 100 km/h), or Hamilton/Auckland.',
    x: 108850 - 26,
    y: 2450,
    angle: -Math.PI / 2,
  },
  {
    id: 'taupo',
    indexLabel: '05.',
    name: 'Downtown Taupō (3×3)',
    streetName: 'Lake Terrace',
    districtLabel: 'Lake Taupō · 3×3 Grid & Dining',
    description: 'Cruise 3×3 Downtown Taupō beside Lake Taupō, lakeside restaurants & 8 Bus Stops (45s super-winding South to Roundabout).',
    x: 108620,
    y: MAP_CONFIG.lakeTerraceY - 26,
    angle: 0,
  },
  {
    id: 'tauranga',
    indexLabel: '06.',
    name: 'Downtown Tauranga (3×3)',
    streetName: 'Wharf St',
    districtLabel: 'Wharf St · 3×3 Harbour CBD',
    description: 'Inside 3×3 Downtown Tauranga beside Cameron Rd, Willow St, The Strand & Tauranga Harbour (1m @ 100 km/h East of Roundabout).',
    x: 118680 - 26,
    y: 2100 - 26,
    angle: 0,
  },
];

/**
 * 15 Two-Sided Auckland CBD & Newmarket Bus Stop Pairs (30 kerbside bays)
 * + 15 Two-Sided 4x3 Hamilton Bus Stop Pairs (30 kerbside bays).
 * Every road with a stop on one side has a paired stop on the opposite side of the road.
 */
export function createInitialBusStops(): import('../types/sim').BusStop[] {
  const raw: Omit<
    import('../types/sim').BusStop,
    'waitingPassengers' | 'refillTimer' | 'servicedCooldown'
  >[] = [
    // #1 Customs St (1-Way Eastbound) — North & South sides
    {
      id: 'bs_01_a',
      stopNumber: 1,
      name: 'Waitematā / Britomart (North)',
      streetName: 'Customs St',
      x: 2000,
      y: 392,
      shelterX: 2000,
      shelterY: 356,
      angle: 0,
    },
    {
      id: 'bs_01_b',
      stopNumber: 1,
      name: 'Waitematā / Britomart (South)',
      streetName: 'Customs St',
      x: 2000,
      y: 508,
      shelterX: 2000,
      shelterY: 544,
      angle: 0,
    },

    // #2 Lower Albert St — East (Southbound) & West (Northbound)
    {
      id: 'bs_02_a',
      stopNumber: 2,
      name: 'Lower Albert Terminal (SB)',
      streetName: 'Lower Albert St',
      x: 1908,
      y: 775,
      shelterX: 1944,
      shelterY: 775,
      angle: Math.PI / 2,
    },
    {
      id: 'bs_02_b',
      stopNumber: 2,
      name: 'Lower Albert Terminal (NB)',
      streetName: 'Lower Albert St',
      x: 1792,
      y: 775,
      shelterX: 1756,
      shelterY: 775,
      angle: -Math.PI / 2,
    },

    // #3 Queen & Shortland St — West (Northbound) & East (Southbound)
    {
      id: 'bs_03_a',
      stopNumber: 3,
      name: 'Queen & Shortland St (NB)',
      streetName: 'Queen St',
      x: 2092,
      y: 775,
      shelterX: 2056,
      shelterY: 775,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_03_b',
      stopNumber: 3,
      name: 'Queen & Shortland St (SB)',
      streetName: 'Queen St',
      x: 2208,
      y: 775,
      shelterX: 2244,
      shelterY: 775,
      angle: Math.PI / 2,
    },

    // #4 Midtown Queen St — East (Southbound) & West (Northbound)
    {
      id: 'bs_04_a',
      stopNumber: 4,
      name: 'Midtown Queen St (SB)',
      streetName: 'Queen St',
      x: 2208,
      y: 1425,
      shelterX: 2244,
      shelterY: 1425,
      angle: Math.PI / 2,
    },
    {
      id: 'bs_04_b',
      stopNumber: 4,
      name: 'Midtown Queen St (NB)',
      streetName: 'Queen St',
      x: 2092,
      y: 1425,
      shelterX: 2056,
      shelterY: 1425,
      angle: -Math.PI / 2,
    },

    // #5 Wellesley Civic Busway — North (Eastbound) & South (Westbound)
    {
      id: 'bs_05_a',
      stopNumber: 5,
      name: 'Wellesley Civic Busway (EB)',
      streetName: 'Wellesley St',
      x: 2415,
      y: 1692,
      shelterX: 2415,
      shelterY: 1656,
      angle: 0,
    },
    {
      id: 'bs_05_b',
      stopNumber: 5,
      name: 'Wellesley Civic Busway (WB)',
      streetName: 'Wellesley St',
      x: 2415,
      y: 1808,
      shelterX: 2415,
      shelterY: 1844,
      angle: Math.PI,
    },

    // #6 Aotea Square / Town Hall — West (Northbound) & East (Southbound)
    {
      id: 'bs_06_a',
      stopNumber: 6,
      name: 'Aotea Square / Town Hall (NB)',
      streetName: 'Queen St',
      x: 2092,
      y: 2075,
      shelterX: 2056,
      shelterY: 2075,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_06_b',
      stopNumber: 6,
      name: 'Aotea Square / Town Hall (SB)',
      streetName: 'Queen St',
      x: 2208,
      y: 2075,
      shelterX: 2244,
      shelterY: 2075,
      angle: Math.PI / 2,
    },

    // #7 SkyCity & Sky Tower (Federal St) — West (Northbound) & East (Southbound)
    {
      id: 'bs_07_a',
      stopNumber: 7,
      name: 'SkyCity & Sky Tower (NB)',
      streetName: 'Federal St',
      x: 1492,
      y: 805,
      shelterX: 1456,
      shelterY: 805,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_07_b',
      stopNumber: 7,
      name: 'SkyCity & Sky Tower (SB)',
      streetName: 'Federal St',
      x: 1608,
      y: 805,
      shelterX: 1644,
      shelterY: 805,
      angle: Math.PI / 2,
    },

    // #8 Victoria St Midtown — South (Westbound) & North (Eastbound)
    {
      id: 'bs_08_a',
      stopNumber: 8,
      name: 'Victoria St Midtown (WB)',
      streetName: 'Victoria St',
      x: 725,
      y: 1158,
      shelterX: 725,
      shelterY: 1194,
      angle: Math.PI,
    },
    {
      id: 'bs_08_b',
      stopNumber: 8,
      name: 'Victoria St Midtown (EB)',
      streetName: 'Victoria St',
      x: 725,
      y: 1042,
      shelterX: 725,
      shelterY: 1006,
      angle: 0,
    },

    // #9 Nelson St Corridor — West (Northbound) & East (Southbound)
    {
      id: 'bs_09_a',
      stopNumber: 9,
      name: 'Nelson St Corridor (NB)',
      streetName: 'Nelson St',
      x: 392,
      y: 1425,
      shelterX: 356,
      shelterY: 1425,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_09_b',
      stopNumber: 9,
      name: 'Nelson St Corridor (SB)',
      streetName: 'Nelson St',
      x: 508,
      y: 1425,
      shelterX: 544,
      shelterY: 1425,
      angle: Math.PI / 2,
    },

    // #10 Hobson St Corridor (1-Way Southbound, NO trees or benches!) — East & West sides
    {
      id: 'bs_10_a',
      stopNumber: 10,
      name: 'Hobson St Corridor (East)',
      streetName: 'Hobson St',
      x: 1074,
      y: 1425,
      shelterX: 1114,
      shelterY: 1425,
      angle: Math.PI / 2,
    },
    {
      id: 'bs_10_b',
      stopNumber: 10,
      name: 'Hobson St Corridor (West)',
      streetName: 'Hobson St',
      x: 926,
      y: 1425,
      shelterX: 886,
      shelterY: 1425,
      angle: Math.PI / 2,
    },

    // #11 Wellesley St Busway West — South (Westbound) & North (Eastbound)
    {
      id: 'bs_11_a',
      stopNumber: 11,
      name: 'Wellesley St Busway West (WB)',
      streetName: 'Wellesley St',
      x: 1275,
      y: 1808,
      shelterX: 1275,
      shelterY: 1844,
      angle: Math.PI,
    },
    {
      id: 'bs_11_b',
      stopNumber: 11,
      name: 'Wellesley St Busway West (EB)',
      streetName: 'Wellesley St',
      x: 1275,
      y: 1692,
      shelterX: 1275,
      shelterY: 1656,
      angle: 0,
    },

    // #12 K' Road Heritage Quarter — North (Eastbound) & South (Westbound)
    {
      id: 'bs_12_a',
      stopNumber: 12,
      name: "K' Road Heritage Quarter (EB)",
      streetName: 'Karangahape Rd',
      x: 1275,
      y: 2342,
      shelterX: 1275,
      shelterY: 2306,
      angle: 0,
    },
    {
      id: 'bs_12_b',
      stopNumber: 12,
      name: "K' Road Heritage Quarter (WB)",
      streetName: 'Karangahape Rd',
      x: 1275,
      y: 2458,
      shelterX: 1275,
      shelterY: 2494,
      angle: Math.PI,
    },

    // #13 Symonds St University — East (Southbound) & West (Northbound)
    {
      id: 'bs_13_a',
      stopNumber: 13,
      name: 'Symonds St University (SB)',
      streetName: 'Symonds St',
      x: 2738,
      y: 2075,
      shelterX: 2774,
      shelterY: 2075,
      angle: Math.PI / 2,
    },
    {
      id: 'bs_13_b',
      stopNumber: 13,
      name: 'Symonds St University (NB)',
      streetName: 'Symonds St',
      x: 2622,
      y: 2075,
      shelterX: 2586,
      shelterY: 2075,
      angle: -Math.PI / 2,
    },

    // #14 Westfield Newmarket (Broadway) — West (Northbound) & East (Southbound)
    {
      id: 'bs_14_a',
      stopNumber: 14,
      name: 'Westfield Newmarket (NB)',
      streetName: 'Broadway',
      x: 4812,
      y: 1925,
      shelterX: 4776,
      shelterY: 1925,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_14_b',
      stopNumber: 14,
      name: 'Westfield Newmarket (SB)',
      streetName: 'Broadway',
      x: 4928,
      y: 1925,
      shelterX: 4964,
      shelterY: 1925,
      angle: Math.PI / 2,
    },

    // #15 Remuera Rd & Gillies Ave — South (Westbound) & North (Eastbound)
    {
      id: 'bs_15_a',
      stopNumber: 15,
      name: 'Remuera Rd & Gillies Ave (WB)',
      streetName: 'Remuera Rd',
      x: 4550,
      y: 2258,
      shelterX: 4550,
      shelterY: 2294,
      angle: Math.PI,
    },
    {
      id: 'bs_15_b',
      stopNumber: 15,
      name: 'Remuera Rd & Gillies Ave (EB)',
      streetName: 'Remuera Rd',
      x: 4550,
      y: 2142,
      shelterX: 4550,
      shelterY: 2106,
      angle: 0,
    },

    // === 15 HAMILTON BUS STOPS (#16..#30, Paired Both Sides of the Road) ===

    // #16 London St West — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_01_a',
      stopNumber: 16,
      name: 'London St West (EB)',
      streetName: 'London St',
      x: 105470,
      y: 1389,
      shelterX: 105470,
      shelterY: 1357,
      angle: 0,
    },
    {
      id: 'bs_ham_01_b',
      stopNumber: 16,
      name: 'London St West (WB)',
      streetName: 'London St',
      x: 105470,
      y: 1451,
      shelterX: 105470,
      shelterY: 1483,
      angle: Math.PI,
    },

    // #17 London & Victoria St — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_02_a',
      stopNumber: 17,
      name: 'London & Victoria St (EB)',
      streetName: 'London St',
      x: 105970,
      y: 1389,
      shelterX: 105970,
      shelterY: 1357,
      angle: 0,
    },
    {
      id: 'bs_ham_02_b',
      stopNumber: 17,
      name: 'London & Victoria St (WB)',
      streetName: 'London St',
      x: 105970,
      y: 1451,
      shelterX: 105970,
      shelterY: 1483,
      angle: Math.PI,
    },

    // #18 London St East — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_03_a',
      stopNumber: 18,
      name: 'London St East (EB)',
      streetName: 'London St',
      x: 106470,
      y: 1389,
      shelterX: 106470,
      shelterY: 1357,
      angle: 0,
    },
    {
      id: 'bs_ham_03_b',
      stopNumber: 18,
      name: 'London St East (WB)',
      streetName: 'London St',
      x: 106470,
      y: 1451,
      shelterX: 106470,
      shelterY: 1483,
      angle: Math.PI,
    },

    // #19 Ward St Civic — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_04_a',
      stopNumber: 19,
      name: 'Ward St Civic (EB)',
      streetName: 'Ward St',
      x: 105470,
      y: 1849,
      shelterX: 105470,
      shelterY: 1817,
      angle: 0,
    },
    {
      id: 'bs_ham_04_b',
      stopNumber: 19,
      name: 'Ward St Civic (WB)',
      streetName: 'Ward St',
      x: 105470,
      y: 1911,
      shelterX: 105470,
      shelterY: 1943,
      angle: Math.PI,
    },

    // #20 Centre Place Mall (Ward St) — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_05_a',
      stopNumber: 20,
      name: 'Centre Place Mall (EB)',
      streetName: 'Ward St',
      x: 105970,
      y: 1849,
      shelterX: 105970,
      shelterY: 1817,
      angle: 0,
    },
    {
      id: 'bs_ham_05_b',
      stopNumber: 20,
      name: 'Centre Place Mall (WB)',
      streetName: 'Ward St',
      x: 105970,
      y: 1911,
      shelterX: 105970,
      shelterY: 1943,
      angle: Math.PI,
    },

    // #21 SKYCITY Hamilton (Ward St) — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_06_a',
      stopNumber: 21,
      name: 'SKYCITY Hamilton (EB)',
      streetName: 'Ward St',
      x: 106470,
      y: 1849,
      shelterX: 106470,
      shelterY: 1817,
      angle: 0,
    },
    {
      id: 'bs_ham_06_b',
      stopNumber: 21,
      name: 'SKYCITY Hamilton (WB)',
      streetName: 'Ward St',
      x: 106470,
      y: 1911,
      shelterX: 106470,
      shelterY: 1943,
      angle: Math.PI,
    },

    // #22 Bridge St Expy Gateway — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_07_a',
      stopNumber: 22,
      name: 'Bridge St Gateway (EB)',
      streetName: 'Bridge St',
      x: 105470,
      y: 2309,
      shelterX: 105470,
      shelterY: 2277,
      angle: 0,
    },
    {
      id: 'bs_ham_07_b',
      stopNumber: 22,
      name: 'Bridge St Gateway (WB)',
      streetName: 'Bridge St',
      x: 105470,
      y: 2371,
      shelterX: 105470,
      shelterY: 2403,
      angle: Math.PI,
    },

    // #23 Bridge & Garden Place — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_08_a',
      stopNumber: 23,
      name: 'Bridge & Garden Place (EB)',
      streetName: 'Bridge St',
      x: 105970,
      y: 2309,
      shelterX: 105970,
      shelterY: 2277,
      angle: 0,
    },
    {
      id: 'bs_ham_08_b',
      stopNumber: 23,
      name: 'Bridge & Garden Place (WB)',
      streetName: 'Bridge St',
      x: 105970,
      y: 2371,
      shelterX: 105970,
      shelterY: 2403,
      angle: Math.PI,
    },

    // #24 Waikato Museum (Bridge St) — North (Eastbound) & South (Westbound)
    {
      id: 'bs_ham_09_a',
      stopNumber: 24,
      name: 'Waikato Museum (EB)',
      streetName: 'Bridge St',
      x: 106470,
      y: 2309,
      shelterX: 106470,
      shelterY: 2277,
      angle: 0,
    },
    {
      id: 'bs_ham_09_b',
      stopNumber: 24,
      name: 'Waikato Museum (WB)',
      streetName: 'Bridge St',
      x: 106470,
      y: 2371,
      shelterX: 106470,
      shelterY: 2403,
      angle: Math.PI,
    },

    // #25 Tristram St North — West (Northbound) & East (Southbound)
    {
      id: 'bs_ham_10_a',
      stopNumber: 25,
      name: 'Tristram St North (NB)',
      streetName: 'Tristram St',
      x: 105189,
      y: 1650,
      shelterX: 105157,
      shelterY: 1650,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_ham_10_b',
      stopNumber: 25,
      name: 'Tristram St North (SB)',
      streetName: 'Tristram St',
      x: 105251,
      y: 1650,
      shelterX: 105283,
      shelterY: 1650,
      angle: Math.PI / 2,
    },

    // #26 Tristram St South — West (Northbound) & East (Southbound)
    {
      id: 'bs_ham_11_a',
      stopNumber: 26,
      name: 'Tristram St South (NB)',
      streetName: 'Tristram St',
      x: 105189,
      y: 2110,
      shelterX: 105157,
      shelterY: 2110,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_ham_11_b',
      stopNumber: 26,
      name: 'Tristram St South (SB)',
      streetName: 'Tristram St',
      x: 105251,
      y: 2110,
      shelterX: 105283,
      shelterY: 2110,
      angle: Math.PI / 2,
    },

    // #27 Anglesea St Civic — West (Northbound) & East (Southbound)
    {
      id: 'bs_ham_12_a',
      stopNumber: 27,
      name: 'Anglesea St Civic (NB)',
      streetName: 'Anglesea St',
      x: 105689,
      y: 2110,
      shelterX: 105657,
      shelterY: 2110,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_ham_12_b',
      stopNumber: 27,
      name: 'Anglesea St Civic (SB)',
      streetName: 'Anglesea St',
      x: 105751,
      y: 2110,
      shelterX: 105783,
      shelterY: 2110,
      angle: Math.PI / 2,
    },

    // #28 Victoria St Central (4-Lane Spine) — West (Northbound) & East (Southbound)
    {
      id: 'bs_ham_13_a',
      stopNumber: 28,
      name: 'Victoria St Central (NB)',
      streetName: 'Victoria St (Ham)',
      x: 106165,
      y: 1650,
      shelterX: 106129,
      shelterY: 1650,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_ham_13_b',
      stopNumber: 28,
      name: 'Victoria St Central (SB)',
      streetName: 'Victoria St (Ham)',
      x: 106275,
      y: 1650,
      shelterX: 106311,
      shelterY: 1650,
      angle: Math.PI / 2,
    },

    // #29 Victoria & Garden Place (4-Lane Spine) — West (Northbound) & East (Southbound)
    {
      id: 'bs_ham_14_a',
      stopNumber: 29,
      name: 'Victoria & Garden Place (NB)',
      streetName: 'Victoria St (Ham)',
      x: 106165,
      y: 2110,
      shelterX: 106129,
      shelterY: 2110,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_ham_14_b',
      stopNumber: 29,
      name: 'Victoria & Garden Place (SB)',
      streetName: 'Victoria St (Ham)',
      x: 106275,
      y: 2110,
      shelterX: 106311,
      shelterY: 2110,
      angle: Math.PI / 2,
    },

    // #30 Grey St Hamilton East — West (Northbound) & East (Southbound)
    {
      id: 'bs_ham_15_a',
      stopNumber: 30,
      name: 'Grey St Hamilton East (NB)',
      streetName: 'Grey St',
      x: 106689,
      y: 1650,
      shelterX: 106657,
      shelterY: 1650,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_ham_15_b',
      stopNumber: 30,
      name: 'Grey St Hamilton East (SB)',
      streetName: 'Grey St',
      x: 106751,
      y: 1650,
      shelterX: 106783,
      shelterY: 1650,
      angle: Math.PI / 2,
    },

    // === 8 TAUPŌ 3x3 DOWNTOWN BUS STOPS (#31..#38, Paired Both Sides of the Road) ===

    // #31 Lake Terrace West (Lakeside Waterfront) — North (EB) & South (WB)
    {
      id: 'bs_tp_01_a',
      stopNumber: 31,
      name: 'Lake Terrace West (EB)',
      streetName: 'Lake Terrace',
      x: 108595,
      y: MAP_CONFIG.lakeTerraceY - 28,
      shelterX: 108595,
      shelterY: MAP_CONFIG.lakeTerraceY - 72,
      angle: 0,
    },
    {
      id: 'bs_tp_01_b',
      stopNumber: 31,
      name: 'Lake Terrace West (WB)',
      streetName: 'Lake Terrace',
      x: 108595,
      y: MAP_CONFIG.lakeTerraceY + 28,
      shelterX: 108595,
      shelterY: MAP_CONFIG.lakeTerraceY + 72,
      angle: Math.PI,
    },

    // #32 Lake Terrace Dining East — North (EB) & South (WB)
    {
      id: 'bs_tp_02_a',
      stopNumber: 32,
      name: 'Lake Terrace Dining (EB)',
      streetName: 'Lake Terrace',
      x: 109105,
      y: MAP_CONFIG.lakeTerraceY - 28,
      shelterX: 109105,
      shelterY: MAP_CONFIG.lakeTerraceY - 72,
      angle: 0,
    },
    {
      id: 'bs_tp_02_b',
      stopNumber: 32,
      name: 'Lake Terrace Dining (WB)',
      streetName: 'Lake Terrace',
      x: 109105,
      y: MAP_CONFIG.lakeTerraceY + 28,
      shelterX: 109105,
      shelterY: MAP_CONFIG.lakeTerraceY + 72,
      angle: Math.PI,
    },

    // #33 Tuwharetoa St Central — North (EB) & South (WB)
    {
      id: 'bs_tp_03_a',
      stopNumber: 33,
      name: 'Tuwharetoa St Central (EB)',
      streetName: 'Tuwharetoa St',
      x: 108595,
      y: MAP_CONFIG.lakeTerraceY + 460 - 28,
      shelterX: 108595,
      shelterY: MAP_CONFIG.lakeTerraceY + 460 - 72,
      angle: 0,
    },
    {
      id: 'bs_tp_03_b',
      stopNumber: 33,
      name: 'Tuwharetoa St Central (WB)',
      streetName: 'Tuwharetoa St',
      x: 108595,
      y: MAP_CONFIG.lakeTerraceY + 460 + 28,
      shelterX: 108595,
      shelterY: MAP_CONFIG.lakeTerraceY + 460 + 72,
      angle: Math.PI,
    },

    // #34 Spa Rd Gateway — North (EB) & South (WB)
    {
      id: 'bs_tp_04_a',
      stopNumber: 34,
      name: 'Spa Rd Gateway (EB)',
      streetName: 'Spa Rd',
      x: 109105,
      y: MAP_CONFIG.taupoTownY - 38,
      shelterX: 109105,
      shelterY: MAP_CONFIG.taupoTownY - 78,
      angle: 0,
    },
    {
      id: 'bs_tp_04_b',
      stopNumber: 34,
      name: 'Spa Rd Gateway (WB)',
      streetName: 'Spa Rd',
      x: 109105,
      y: MAP_CONFIG.taupoTownY + 38,
      shelterX: 109105,
      shelterY: MAP_CONFIG.taupoTownY + 78,
      angle: Math.PI,
    },

    // #35 Titiraupenga St (West Spine) — West (NB) & East (SB)
    {
      id: 'bs_tp_05_a',
      stopNumber: 35,
      name: 'Titiraupenga St (NB)',
      streetName: 'Titiraupenga St',
      x: 108350 - 28,
      y: MAP_CONFIG.lakeTerraceY + 230,
      shelterX: 108350 - 72,
      shelterY: MAP_CONFIG.lakeTerraceY + 230,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_tp_05_b',
      stopNumber: 35,
      name: 'Titiraupenga St (SB)',
      streetName: 'Titiraupenga St',
      x: 108350 + 28,
      y: MAP_CONFIG.lakeTerraceY + 230,
      shelterX: 108350 + 72,
      shelterY: MAP_CONFIG.lakeTerraceY + 230,
      angle: Math.PI / 2,
    },

    // #36 Tongariro St North (Suncourt) — West (NB) & East (SB)
    {
      id: 'bs_tp_06_a',
      stopNumber: 36,
      name: 'Tongariro St North (NB)',
      streetName: 'Tongariro St',
      x: 108850 - 46,
      y: MAP_CONFIG.lakeTerraceY + 230,
      shelterX: 108850 - 88,
      shelterY: MAP_CONFIG.lakeTerraceY + 230,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_tp_06_b',
      stopNumber: 36,
      name: 'Tongariro St North (SB)',
      streetName: 'Tongariro St',
      x: 108850 + 46,
      y: MAP_CONFIG.lakeTerraceY + 230,
      shelterX: 108850 + 88,
      shelterY: MAP_CONFIG.lakeTerraceY + 230,
      angle: Math.PI / 2,
    },

    // #37 Tongariro St South (Great Lake Centre) — West (NB) & East (SB)
    {
      id: 'bs_tp_07_a',
      stopNumber: 37,
      name: 'Great Lake Centre (NB)',
      streetName: 'Tongariro St',
      x: 108850 - 46,
      y: MAP_CONFIG.taupoTownY - 230,
      shelterX: 108850 - 88,
      shelterY: MAP_CONFIG.taupoTownY - 230,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_tp_07_b',
      stopNumber: 37,
      name: 'Great Lake Centre (SB)',
      streetName: 'Tongariro St',
      x: 108850 + 46,
      y: MAP_CONFIG.taupoTownY - 230,
      shelterX: 108850 + 88,
      shelterY: MAP_CONFIG.taupoTownY - 230,
      angle: Math.PI / 2,
    },

    // #38 Ruapehu St East — West (NB) & East (SB)
    {
      id: 'bs_tp_08_a',
      stopNumber: 38,
      name: 'Ruapehu St East (NB)',
      streetName: 'Ruapehu St',
      x: 109350 - 28,
      y: MAP_CONFIG.taupoTownY - 230,
      shelterX: 109350 - 72,
      shelterY: MAP_CONFIG.taupoTownY - 230,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_tp_08_b',
      stopNumber: 38,
      name: 'Ruapehu St East (SB)',
      streetName: 'Ruapehu St',
      x: 109350 + 28,
      y: MAP_CONFIG.taupoTownY - 230,
      shelterX: 109350 + 72,
      shelterY: MAP_CONFIG.taupoTownY - 230,
      angle: Math.PI / 2,
    },

    // === 8 TAURANGA 3x3 DOWNTOWN BUS STOPS (#39..#46, Paired Both Sides of the Road) ===

    // #39 Spring St Civic — North (EB) & South (WB)
    {
      id: 'bs_trg_01_a',
      stopNumber: 39,
      name: 'Spring St Civic (EB)',
      streetName: 'Spring St',
      x: 118430,
      y: 1640 - 28,
      shelterX: 118430,
      shelterY: 1640 - 72,
      angle: 0,
    },
    {
      id: 'bs_trg_01_b',
      stopNumber: 39,
      name: 'Spring St Civic (WB)',
      streetName: 'Spring St',
      x: 118430,
      y: 1640 + 28,
      shelterX: 118430,
      shelterY: 1640 + 72,
      angle: Math.PI,
    },

    // #40 Spring St Waterfront — North (EB) & South (WB)
    {
      id: 'bs_trg_02_a',
      stopNumber: 40,
      name: 'Spring St Harbour (EB)',
      streetName: 'Spring St',
      x: 118930,
      y: 1640 - 28,
      shelterX: 118930,
      shelterY: 1640 - 72,
      angle: 0,
    },
    {
      id: 'bs_trg_02_b',
      stopNumber: 40,
      name: 'Spring St Harbour (WB)',
      streetName: 'Spring St',
      x: 118930,
      y: 1640 + 28,
      shelterX: 118930,
      shelterY: 1640 + 72,
      angle: Math.PI,
    },

    // #41 Wharf St Central — North (EB) & South (WB)
    {
      id: 'bs_trg_03_a',
      stopNumber: 41,
      name: 'Wharf St Central (EB)',
      streetName: 'Wharf St',
      x: 118430,
      y: 2100 - 38,
      shelterX: 118430,
      shelterY: 2100 - 78,
      angle: 0,
    },
    {
      id: 'bs_trg_03_b',
      stopNumber: 41,
      name: 'Wharf St Central (WB)',
      streetName: 'Wharf St',
      x: 118430,
      y: 2100 + 38,
      shelterX: 118430,
      shelterY: 2100 + 78,
      angle: Math.PI,
    },

    // #42 Wharf St & The Strand — North (EB) & South (WB)
    {
      id: 'bs_trg_04_a',
      stopNumber: 42,
      name: 'Wharf & The Strand (EB)',
      streetName: 'Wharf St',
      x: 118930,
      y: 2100 - 38,
      shelterX: 118930,
      shelterY: 2100 - 78,
      angle: 0,
    },
    {
      id: 'bs_trg_04_b',
      stopNumber: 42,
      name: 'Wharf & The Strand (WB)',
      streetName: 'Wharf St',
      x: 118930,
      y: 2100 + 38,
      shelterX: 118930,
      shelterY: 2100 + 78,
      angle: Math.PI,
    },

    // #43 Elizabeth St Arcade — North (EB) & South (WB)
    {
      id: 'bs_trg_05_a',
      stopNumber: 43,
      name: 'Elizabeth St Arcade (EB)',
      streetName: 'Elizabeth St',
      x: 118430,
      y: 2560 - 28,
      shelterX: 118430,
      shelterY: 2560 - 72,
      angle: 0,
    },
    {
      id: 'bs_trg_05_b',
      stopNumber: 43,
      name: 'Elizabeth St Arcade (WB)',
      streetName: 'Elizabeth St',
      x: 118430,
      y: 2560 + 28,
      shelterX: 118430,
      shelterY: 2560 + 72,
      angle: Math.PI,
    },

    // #44 Cameron Rd Spine (4-Lane) — West (NB) & East (SB)
    {
      id: 'bs_trg_06_a',
      stopNumber: 44,
      name: 'Cameron Rd Central (NB)',
      streetName: 'Cameron Rd',
      x: 118180 - 46,
      y: 1870,
      shelterX: 118180 - 88,
      shelterY: 1870,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_trg_06_b',
      stopNumber: 44,
      name: 'Cameron Rd Central (SB)',
      streetName: 'Cameron Rd',
      x: 118180 + 46,
      y: 1870,
      shelterX: 118180 + 88,
      shelterY: 1870,
      angle: Math.PI / 2,
    },

    // #45 Willow St Civic — West (NB) & East (SB)
    {
      id: 'bs_trg_07_a',
      stopNumber: 45,
      name: 'Willow St Civic (NB)',
      streetName: 'Willow St',
      x: 118680 - 28,
      y: 2330,
      shelterX: 118680 - 72,
      shelterY: 2330,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_trg_07_b',
      stopNumber: 45,
      name: 'Willow St Civic (SB)',
      streetName: 'Willow St',
      x: 118680 + 28,
      y: 2330,
      shelterX: 118680 + 72,
      shelterY: 2330,
      angle: Math.PI / 2,
    },

    // #46 The Strand Harbourfront — West (NB) & East (SB)
    {
      id: 'bs_trg_08_a',
      stopNumber: 46,
      name: 'The Strand Harbour (NB)',
      streetName: 'The Strand',
      x: 119180 - 28,
      y: 1870,
      shelterX: 119180 - 72,
      shelterY: 1870,
      angle: -Math.PI / 2,
    },
    {
      id: 'bs_trg_08_b',
      stopNumber: 46,
      name: 'The Strand Harbour (SB)',
      streetName: 'The Strand',
      x: 119180 + 28,
      y: 1870,
      shelterX: 119180 + 72,
      shelterY: 1870,
      angle: Math.PI / 2,
    },
  ];

  return raw.map((s, idx) => ({
    ...s,
    waitingPassengers: 2 + ((idx * 3) % 4), // 2 to 5 passengers initially waiting at each stop
    refillTimer: 0,
    servicedCooldown: 0,
  }));
}

