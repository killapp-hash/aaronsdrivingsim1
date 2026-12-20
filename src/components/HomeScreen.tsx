import React from 'react';
import {
  ArrowRight,
  Bus,
  Car,
  CloudRain,
  HelpCircle,
  MapPin,
  Moon,
  Sprout,
  Sun,
  Trees,
} from 'lucide-react';
import { SPAWN_LOCATIONS } from '../sim/cityMap';
import {
  PlayerModelType,
  SpawnLocationId,
  TopMode,
  TrafficDensity,
  WeatherType,
} from '../types/sim';

interface HomeScreenProps {
  activeSpawn: SpawnLocationId;
  onPreviewSpawn: (spawnId: SpawnLocationId) => void;
  onStartAtSpawn: (spawnId: SpawnLocationId) => void;
  vehicleModel: PlayerModelType;
  onSetVehicleModel: (model: PlayerModelType) => void;
  traffic: TrafficDensity;
  onSetTraffic: (traffic: TrafficDensity) => void;
  weather: WeatherType;
  onSetWeather: (weather: WeatherType) => void;
  onOpenHelp: () => void;
  topMode: TopMode;
  onSetTopMode: (mode: TopMode) => void;
  topADisabled?: boolean;
}

const VEHICLE_OPTIONS: { id: PlayerModelType; label: string }[] = [
  { id: 'sedan', label: 'Sedan' },
  { id: 'hatchback', label: 'EV Compact' },
  { id: 'bus', label: 'AT Bus · Bus Mode' },
  { id: 'taxi', label: 'City Taxi' },
];

const TRAFFIC_OPTIONS: { id: TrafficDensity; label: string }[] = [
  { id: 'none', label: 'No Traffic' },
  { id: 'light', label: 'Light' },
  { id: 'jam', label: 'Peak Hours' },
];

export const HomeScreen: React.FC<HomeScreenProps> = ({
  activeSpawn,
  onPreviewSpawn,
  onStartAtSpawn,
  vehicleModel,
  onSetVehicleModel,
  traffic,
  onSetTraffic,
  weather,
  onSetWeather,
  onOpenHelp,
  topMode,
  onSetTopMode,
  topADisabled = false,
}) => {
  const isTopADisabled = topADisabled || activeSpawn === 'hamilton';
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 sm:p-6 overflow-y-auto">
      <section className="w-full max-w-5xl bg-slate-950/95 border border-slate-800 rounded-2xl shadow-2xl p-6 sm:p-8 flex flex-col gap-6">
        {/* Title & Road Context */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white [text-wrap:balance]">
              Auckland → Hamilton → Roundabout → Taupō &amp; Tauranga
            </h1>
            <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-slate-400">
              <span>Keep Left (NZ Road Code)</span>
              <span aria-hidden="true">·</span>
              <span>Auckland CBD, Newmarket, Waikato Expy (110), 4×3 Hamilton, Roundabout, 3×3 Taupō (45s @ 100 · Super Winding) &amp; 3×3 Tauranga (1m @ 100)</span>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenHelp}
            className="inline-flex items-center gap-2 self-start sm:self-auto px-3.5 py-2 rounded-lg border border-slate-800 bg-slate-900/80 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <HelpCircle className="w-4 h-4 text-cyan-400" />
            <span>Controls &amp; Road Rules</span>
          </button>
        </div>

        {/* Starting Point Selection */}
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-200">
              Choose a starting location
            </h2>
            <span className="text-xs font-mono text-slate-400 tabular-nums">
              {SPAWN_LOCATIONS.length} locations
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-stretch">
            {SPAWN_LOCATIONS.map((loc) => {
              const isSelected = activeSpawn === loc.id;
              return (
                <button
                  key={loc.id}
                  type="button"
                  onMouseEnter={() => onPreviewSpawn(loc.id)}
                  onFocus={() => onPreviewSpawn(loc.id)}
                  onClick={() => onStartAtSpawn(loc.id)}
                  className={`group text-left rounded-xl p-5 border transition-all duration-150 cursor-pointer flex flex-col justify-between gap-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${
                    isSelected
                      ? 'bg-slate-900/95 border-cyan-500/80 shadow-lg'
                      : 'bg-slate-900/60 border-slate-800 hover:border-slate-700 hover:bg-slate-900/90'
                  }`}
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-mono text-cyan-400 tabular-nums">
                        {loc.indexLabel} {loc.districtLabel}
                      </span>
                      <MapPin
                        className={`w-4 h-4 shrink-0 transition-colors ${
                          isSelected
                            ? 'text-cyan-400'
                            : 'text-slate-500 group-hover:text-cyan-400'
                        }`}
                      />
                    </div>

                    <h3 className="text-lg sm:text-xl font-semibold text-white tracking-tight">
                      {loc.name}
                    </h3>

                    <p className="text-sm text-slate-400 leading-relaxed">
                      {loc.description}
                    </p>
                  </div>

                  <div className="flex items-center justify-between pt-3 border-t border-slate-800/80">
                    <span className="text-xs font-mono text-slate-400">
                      {loc.streetName}
                    </span>
                    <span className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-600 group-hover:bg-cyan-500 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0">
                      <span>Drive from here</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Pre-drive Setup Bar */}
        <div className="pt-4 border-t border-slate-800/80 flex flex-col gap-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          {/* Vehicle Model */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-400 mr-1 flex items-center gap-1.5">
              {vehicleModel === 'bus' ? (
                <Bus className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Car className="w-3.5 h-3.5 text-cyan-400" />
              )}
              <span>Vehicle</span>
            </span>
            <div className="flex flex-wrap items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-1">
              {VEHICLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSetVehicleModel(opt.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    vehicleModel === opt.id
                      ? opt.id === 'bus'
                        ? 'bg-amber-600 text-white'
                        : 'bg-cyan-600 text-white'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Traffic & Weather */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-1">
              {TRAFFIC_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onSetTraffic(opt.id)}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    traffic === opt.id
                      ? 'bg-slate-800 text-white border border-slate-700'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-1">
              <button
                type="button"
                onClick={() => onSetWeather('sunny')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  weather === 'sunny'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>Sunny</span>
              </button>
              <button
                type="button"
                onClick={() => onSetWeather('night')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  weather === 'night'
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>Night</span>
              </button>
              <button
                type="button"
                onClick={() => onSetWeather('rainy')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  weather === 'rainy'
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <CloudRain className="w-3.5 h-3.5" />
                <span>Rainy</span>
              </button>
            </div>

            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 rounded-lg p-1">
              <button
                type="button"
                disabled={isTopADisabled}
                onClick={() => {
                  if (!isTopADisabled) {
                    onSetTopMode(topMode === 'top_a' ? 'normal' : 'top_a');
                  }
                }}
                style={topMode === 'top_a' && !isTopADisabled ? { backgroundColor: '#6B8C54' } : undefined}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono font-bold rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isTopADisabled
                    ? 'text-slate-600 opacity-50 cursor-not-allowed'
                    : topMode === 'top_a'
                      ? 'text-white cursor-pointer'
                      : 'text-slate-300 hover:text-white cursor-pointer'
                }`}
                title={
                  isTopADisabled
                    ? 'TOP-A Mode is not available in Hamilton (choose TOP-B for pure grass)'
                    : 'TOP-A Mode: Replace all city buildings with parks (#6B8C54 grass, trees & ponds)'
                }
              >
                <Trees className="w-3.5 h-3.5" />
                <span>{isTopADisabled ? 'TOP-A N/A' : 'TOP-A'}</span>
              </button>
              <button
                type="button"
                onClick={() => onSetTopMode(topMode === 'top_b' ? 'normal' : 'top_b')}
                style={topMode === 'top_b' ? { backgroundColor: '#6B8C54' } : undefined}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-mono font-bold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  topMode === 'top_b'
                    ? 'text-white'
                    : 'text-slate-300 hover:text-white'
                }`}
                title="TOP-B Mode: Pure #6B8C54 grass only — no buildings, trees, or ponds"
              >
                <Sprout className="w-3.5 h-3.5" />
                <span>TOP-B</span>
              </button>
            </div>
          </div>
        </div>

        {vehicleModel === 'bus' && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-950/35 px-3 py-2 text-xs font-mono text-amber-200 flex items-center justify-between gap-2">
            <span>
              Bus Mode active: Pull up at any of the 15 Auckland, 15 Hamilton, 8 Taupō, or 8 Tauranga paired stops (both sides of the road) so passengers hop on/off and earn game money shown at the top right.
            </span>
          </div>
        )}
        </div>
      </section>
    </div>
  );
};
