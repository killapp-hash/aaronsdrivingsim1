import React, { useState } from 'react';
import { GPSDestination, PlayerModelType, TopMode, TrafficDensity, WeatherType } from '../types/sim';
import { AUCKLAND_DESTINATIONS } from '../sim/cityMap';
import { Sun, Moon, CloudRain, Car, Volume2, VolumeX, HelpCircle, Wind, Navigation, Bus, ChevronDown, Home, Coins, Trees, Sprout } from 'lucide-react';

interface SettingsBarProps {
  traffic: TrafficDensity;
  onSetTraffic: (t: TrafficDensity) => void;
  weather: WeatherType;
  onSetWeather: (w: WeatherType) => void;
  wipersActive: boolean;
  onToggleWipers: () => void;
  onHonk: () => void;
  isMuted: boolean;
  onToggleMute: () => void;
  onOpenHelp: () => void;
  onOpenHome: () => void;
  onResetCar: () => void;
  vehicleModel: PlayerModelType;
  onSetVehicleModel: (model: PlayerModelType) => void;
  activeDestination: GPSDestination | null;
  onSelectDestination: (dest: GPSDestination | null) => void;
  isWebGlActive?: boolean;
  busModeEnabled?: boolean;
  onToggleBusMode?: () => void;
  topMode?: TopMode;
  onSetTopMode?: (mode: TopMode) => void;
  topADisabled?: boolean;
  money?: number;
  lastFareEarned?: number;
}

export const SettingsBar: React.FC<SettingsBarProps> = ({
  traffic,
  onSetTraffic,
  weather,
  onSetWeather,
  wipersActive,
  onToggleWipers,
  onHonk,
  isMuted,
  onToggleMute,
  onOpenHelp,
  onOpenHome,
  onResetCar,
  vehicleModel,
  onSetVehicleModel,
  activeDestination,
  onSelectDestination,
  isWebGlActive = false,
  busModeEnabled = false,
  onToggleBusMode,
  topMode = 'normal',
  onSetTopMode,
  topADisabled = false,
  money = 0,
  lastFareEarned = 0,
}) => {
  const [destMenuOpen, setDestMenuOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const glassSurface = isWebGlActive ? 'bg-slate-950/95' : 'bg-slate-950/90 backdrop-blur-md';

  return (
    <header className="absolute top-3 left-3 right-3 z-30 flex flex-wrap items-center justify-between gap-2 pointer-events-none select-none">
      {/* Brand & Auckland Title */}
      <div className={`hidden xl:flex items-center gap-2.5 ${glassSurface} border border-slate-800/90 rounded-xl px-3.5 py-2 shadow-xl pointer-events-auto`}>
        <div className="flex flex-col">
          <span className="text-xs font-bold text-white tracking-tight flex items-center gap-2">
            <span>Auckland Central Driving</span>
            <span className="text-[10px] font-mono text-cyan-400 bg-cyan-950/80 border border-cyan-800/80 px-1.5 py-0.2 rounded">
              NZ ROAD CODE
            </span>
          </span>
          <span className="text-[10px] font-mono text-slate-400">
            Keep Left · AKL → Hamilton → Roundabout → Taupō / Tauranga
          </span>
        </div>
      </div>

      {/* Center & Right Settings Controls */}
      <div className="flex flex-wrap items-center justify-end gap-1.5 ml-auto pointer-events-auto">
        {/* GPS Destination Picker Dropdown */}
        <div className="relative">
          <button
            onClick={() => {
              setDestMenuOpen(!destMenuOpen);
              setModelMenuOpen(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-mono transition-colors shadow-lg ${isWebGlActive ? '' : 'backdrop-blur-md'} cursor-pointer ${
              activeDestination
                ? 'bg-cyan-950/90 border-cyan-500 text-cyan-300'
                : 'bg-slate-950/90 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Navigation className="w-3.5 h-3.5 text-cyan-400" />
            <span className="max-w-[120px] truncate">
              {activeDestination ? activeDestination.name : 'Set GPS Route'}
            </span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {destMenuOpen && (
            <div className="absolute top-full mt-1.5 right-0 w-64 bg-slate-950 border border-slate-800 rounded-xl p-2 shadow-2xl z-40 flex flex-col gap-1 text-xs font-mono">
              <span className="px-2 py-1 text-[10px] text-slate-400 font-bold">
                SELECT DESTINATION:
              </span>
              {AUCKLAND_DESTINATIONS.map((d) => (
                <button
                  key={d.id}
                  onClick={() => {
                    onSelectDestination(d);
                    setDestMenuOpen(false);
                  }}
                  className={`text-left px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex flex-col ${
                    activeDestination?.id === d.id
                      ? 'bg-cyan-950 text-cyan-300 border border-cyan-800'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span className="font-bold text-white">{d.name}</span>
                  <span className="text-[10px] text-slate-400">{d.streetName}</span>
                </button>
              ))}
              {activeDestination && (
                <button
                  onClick={() => {
                    onSelectDestination(null);
                    setDestMenuOpen(false);
                  }}
                  className="mt-1 text-center py-1 text-rose-400 hover:bg-rose-950/50 rounded cursor-pointer"
                >
                  Clear Active Route
                </button>
              )}
            </div>
          )}
        </div>

        {/* Vehicle Model Picker */}
        <div className="relative">
          <button
            onClick={() => {
              setModelMenuOpen(!modelMenuOpen);
              setDestMenuOpen(false);
            }}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-800 bg-slate-950/90 text-slate-300 hover:text-white text-xs font-mono transition-colors shadow-lg ${isWebGlActive ? '' : 'backdrop-blur-md'} cursor-pointer`}
          >
            {vehicleModel === 'bus' ? (
              <Bus className="w-3.5 h-3.5 text-rose-400" />
            ) : (
              <Car className="w-3.5 h-3.5 text-cyan-400" />
            )}
            <span className="capitalize">{vehicleModel}</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {modelMenuOpen && (
            <div className="absolute top-full mt-1.5 right-0 w-48 bg-slate-950 border border-slate-800 rounded-xl p-1.5 shadow-2xl z-40 flex flex-col gap-1 text-xs font-mono">
              {[
                { id: 'sedan', label: 'Executive Sedan', color: 'text-cyan-400' },
                { id: 'hatchback', label: 'Kiwi EV Compact', color: 'text-sky-400' },
                { id: 'bus', label: 'AT Metro City Bus', color: 'text-rose-400' },
                { id: 'taxi', label: 'Auckland City Taxi', color: 'text-amber-400' },
              ].map((m) => (
                <button
                  key={m.id}
                  onClick={() => {
                    onSetVehicleModel(m.id as PlayerModelType);
                    setModelMenuOpen(false);
                  }}
                  className={`text-left px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex items-center justify-between ${
                    vehicleModel === m.id
                      ? 'bg-cyan-950 text-cyan-300'
                      : 'text-slate-300 hover:bg-slate-900 hover:text-white'
                  }`}
                >
                  <span>{m.label}</span>
                  {vehicleModel === m.id && <span className="text-cyan-400">✓</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Bus Mode Quick Toggle */}
        {onToggleBusMode && (
          <button
            type="button"
            onClick={onToggleBusMode}
            title="Toggle Bus Mode (15 Auckland + 15 Hamilton + 8 Taupō + 8 Tauranga Paired Stops, Hop-on/off Passengers & Fares)"
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-mono font-bold transition-colors shadow-lg ${isWebGlActive ? '' : 'backdrop-blur-md'} cursor-pointer ${
              busModeEnabled
                ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                : 'bg-slate-950/90 border-slate-800 text-slate-300 hover:text-white'
            }`}
          >
            <Bus className={`w-3.5 h-3.5 ${busModeEnabled ? 'text-amber-400' : 'text-rose-400'}`} />
            <span>Bus Mode</span>
          </button>
        )}

        {/* TOP-A & TOP-B Park / Pure Grass Mode Toggles */}
        {onSetTopMode && (
          <div className={`flex items-center gap-0.5 bg-slate-950/90 border border-slate-800/90 rounded-xl p-1 shadow-xl ${isWebGlActive ? '' : 'backdrop-blur-md'}`}>
            <button
              type="button"
              disabled={topADisabled}
              onClick={() => {
                if (!topADisabled) {
                  onSetTopMode(topMode === 'top_a' ? 'normal' : 'top_a');
                }
              }}
              title={
                topADisabled
                  ? 'TOP-A Mode is not available in Hamilton (TOP-B remains available)'
                  : 'TOP-A Mode: No buildings — landscaped #6B8C54 parks, trees & ponds'
              }
              style={topMode === 'top_a' && !topADisabled ? { backgroundColor: '#6B8C54' } : undefined}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-mono font-bold rounded-lg transition-colors ${
                topADisabled
                  ? 'text-slate-600 opacity-50 cursor-not-allowed'
                  : topMode === 'top_a'
                    ? 'text-white shadow-sm cursor-pointer'
                    : 'text-slate-300 hover:text-white cursor-pointer'
              }`}
            >
              <Trees
                className={`w-3.5 h-3.5 ${
                  topADisabled
                    ? 'text-slate-600'
                    : topMode === 'top_a'
                      ? 'text-lime-200'
                      : 'text-emerald-400'
                }`}
              />
              <span>{topADisabled ? 'TOP-A N/A' : 'TOP-A'}</span>
            </button>
            <button
              type="button"
              onClick={() => onSetTopMode(topMode === 'top_b' ? 'normal' : 'top_b')}
              title="TOP-B Mode: Just #6B8C54 grass — no buildings, trees, or ponds"
              style={topMode === 'top_b' ? { backgroundColor: '#6B8C54' } : undefined}
              className={`flex items-center gap-1 px-2 py-1 text-xs font-mono font-bold rounded-lg transition-colors cursor-pointer ${
                topMode === 'top_b'
                  ? 'text-white shadow-sm'
                  : 'text-slate-300 hover:text-white'
              }`}
            >
              <Sprout className={`w-3.5 h-3.5 ${topMode === 'top_b' ? 'text-lime-200' : 'text-lime-400'}`} />
              <span>TOP-B</span>
            </button>
          </div>
        )}

        {/* 4a. Traffic Density Selector */}
        <div className={`flex items-center gap-0.5 bg-slate-950/90 border border-slate-800/90 rounded-xl p-1 shadow-xl ${isWebGlActive ? '' : 'backdrop-blur-md'}`}>
          <span className="text-[10px] font-mono text-slate-400 px-1.5 flex items-center gap-1">
            <Car className="w-3.5 h-3.5 text-cyan-400" />
          </span>
          <button
            onClick={() => onSetTraffic('none')}
            className={`px-2 py-1 text-xs font-mono font-medium rounded-lg transition-colors cursor-pointer ${
              traffic === 'none'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            None
          </button>
          <button
            onClick={() => onSetTraffic('light')}
            className={`px-2 py-1 text-xs font-mono font-medium rounded-lg transition-colors cursor-pointer ${
              traffic === 'light'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Light
          </button>
          <button
            onClick={() => onSetTraffic('jam')}
            className={`px-2 py-1 text-xs font-mono font-medium rounded-lg transition-colors cursor-pointer ${
              traffic === 'jam'
                ? 'bg-cyan-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Peak
          </button>
        </div>

        {/* 4b. Weather Selector */}
        <div className={`flex items-center gap-0.5 bg-slate-950/90 border border-slate-800/90 rounded-xl p-1 shadow-xl ${isWebGlActive ? '' : 'backdrop-blur-md'}`}>
          <button
            onClick={() => onSetWeather('sunny')}
            title="Sunny Weather"
            className={`flex items-center gap-1 px-2 py-1 text-xs font-mono font-medium rounded-lg transition-colors cursor-pointer ${
              weather === 'sunny'
                ? 'bg-amber-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Sun className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden 2xl:inline">Sunny</span>
          </button>
          <button
            onClick={() => onSetWeather('night')}
            title="Night Time"
            className={`flex items-center gap-1 px-2 py-1 text-xs font-mono font-medium rounded-lg transition-colors cursor-pointer ${
              weather === 'night'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Moon className="w-3.5 h-3.5 text-indigo-300" />
            <span className="hidden 2xl:inline">Night</span>
          </button>
          <button
            onClick={() => onSetWeather('rainy')}
            title="Rainy (day) Weather"
            className={`flex items-center gap-1 px-2 py-1 text-xs font-mono font-medium rounded-lg transition-colors cursor-pointer ${
              weather === 'rainy'
                ? 'bg-sky-600 text-white shadow-sm'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <CloudRain className="w-3.5 h-3.5 text-sky-300" />
            <span className="hidden 2xl:inline">Rainy</span>
          </button>
        </div>

        {/* Quick Vehicle Utility Actions */}
        <div className={`flex items-center gap-1 bg-slate-950/90 border border-slate-800/90 rounded-xl p-1 shadow-xl ${isWebGlActive ? '' : 'backdrop-blur-md'}`}>
          {weather === 'rainy' && (
            <button
              onClick={onToggleWipers}
              title="Toggle Windshield Wipers"
              className={`p-1.5 rounded-lg transition-colors cursor-pointer ${
                wipersActive ? 'bg-cyan-950 text-cyan-400 border border-cyan-800' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Wind className="w-4 h-4" />
            </button>
          )}

          <button
            onClick={onHonk}
            title="Honk Car Horn (Hotkey: Space or H)"
            className="px-2.5 py-1 text-xs font-mono font-bold text-amber-400 hover:text-amber-300 hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
          >
            HORN
          </button>

          <button
            onClick={onToggleMute}
            title={isMuted ? 'Unmute Audio' : 'Mute Audio'}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-900 transition-colors cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4 text-rose-400" /> : <Volume2 className="w-4 h-4" />}
          </button>

          <button
            onClick={onResetCar}
            title="Reset Vehicle to Active Starting Location"
            className="px-2 py-1 text-xs font-mono text-slate-400 hover:text-cyan-400 hover:bg-slate-900 rounded-lg transition-colors cursor-pointer"
          >
            Reset
          </button>

          <button
            onClick={onOpenHome}
            title="Return to Home Screen & Choose Starting Location"
            className="p-1.5 text-slate-400 hover:text-cyan-400 rounded-lg hover:bg-slate-900 transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4" />
          </button>

          <button
            onClick={onOpenHelp}
            title="Controls & Auckland Road Rules Guide"
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-900 transition-colors cursor-pointer"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
        </div>

        {/* Top-Right Always-Visible Game Money Readout */}
        <div
          title="Game Money Balance (Earn fares in Bus Mode)"
          className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border border-emerald-500/40 bg-slate-950/95 shadow-xl ${isWebGlActive ? '' : 'backdrop-blur-md'}`}
        >
          <Coins className="w-4 h-4 text-emerald-400 shrink-0" />
          <div className="flex items-baseline gap-1.5">
            <span className="text-[10px] font-mono text-slate-400 hidden sm:inline">MONEY</span>
            <span className="text-sm font-mono font-bold text-emerald-400 tabular-nums">
              ${money.toFixed(2)}
            </span>
            {lastFareEarned > 0 && (
              <span className="text-[10px] font-mono font-bold text-emerald-300 tabular-nums">
                +${lastFareEarned.toFixed(2)}
              </span>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};
