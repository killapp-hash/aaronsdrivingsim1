import React from 'react';
import { Bus, Coins, MapPin, Navigation, Users, X } from 'lucide-react';
import { BusModeStats } from '../types/sim';

interface BusHudProps {
  busMode: BusModeStats;
  onGuideToStop: (stop: NonNullable<BusModeStats['nearestStop']>) => void;
  onExitBusMode: () => void;
  isWebGlActive?: boolean;
}

export const BusHud: React.FC<BusHudProps> = ({
  busMode,
  onGuideToStop,
  onExitBusMode,
  isWebGlActive = false,
}) => {
  const stop = busMode.nearestStop;
  const isTaupo = Boolean(stop && stop.y < 0);
  const isTauranga = Boolean(stop && stop.x >= 117000);
  const isHamilton = Boolean(stop && stop.x >= 104000 && stop.x < 107500 && stop.y >= 0);
  const surfaceClass = isWebGlActive
    ? 'bg-slate-950/95'
    : 'bg-slate-950/90 backdrop-blur-md';

  const statusMeta = (() => {
    switch (busMode.activeStopAction) {
      case 'approaching':
        return {
          title: `At Stop · ${busMode.activeStopName ?? 'Bus Bay'}`,
          subtitle: 'Stop completely (≤ 3 km/h) to open doors',
          tone: 'border-amber-500/60 bg-amber-950/50 text-amber-200',
        };
      case 'alighting':
        return {
          title: `Doors Open · ${busMode.activeStopName ?? 'Bus Bay'}`,
          subtitle: 'Passengers hopping off...',
          tone: 'border-sky-500/60 bg-sky-950/50 text-sky-200',
        };
      case 'boarding':
        return {
          title: `Doors Open · ${busMode.activeStopName ?? 'Bus Bay'}`,
          subtitle: 'Passengers hopping on (+$3.50 NZD / rider)',
          tone: 'border-emerald-500/60 bg-emerald-950/50 text-emerald-200',
        };
      case 'done':
        return {
          title: `${busMode.activeStopName ?? 'Stop'} Serviced`,
          subtitle: 'All aboard! +$5.00 stop bonus · Depart when clear',
          tone: 'border-emerald-500/60 bg-emerald-950/40 text-emerald-200',
        };
      default:
        return {
          title: isTaupo
            ? 'Taupō Route (8 Stops)'
            : isTauranga
              ? 'Tauranga Route (8 Stops)'
              : isHamilton
                ? 'Hamilton Route (15 Stops)'
                : '46 Stops (AKL · HAM · TPŌ · TRG)',
          subtitle: 'Pull into any amber BUS STOP kerb bay to pick up riders',
          tone: 'border-slate-800 bg-slate-900/70 text-slate-300',
        };
    }
  })();

  return (
    <aside className="absolute top-20 left-4 z-20 w-72 sm:w-80 pointer-events-auto select-none">
      <div
        className={`border border-slate-800 rounded-xl p-3 shadow-2xl flex flex-col gap-2.5 ${surfaceClass}`}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center">
              <Bus className="w-3.5 h-3.5 text-amber-400" />
            </div>
            <div className="flex flex-col leading-tight">
              <span className="text-[11px] font-mono font-bold text-white tracking-wide">
                AT METRO · BUS MODE
              </span>
              <span className="text-[10px] font-mono text-slate-400">
                {isTaupo
                  ? '8 Taupō Paired Stops'
                  : isTauranga
                    ? '8 Tauranga Paired Stops'
                    : isHamilton
                      ? '15 Hamilton Paired Stops'
                      : '46 Paired Stops (AKL · HAM · TPŌ · TRG)'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onExitBusMode}
            title="Exit Bus Mode"
            className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Game Money & Passenger Telemetry */}
        <div className="grid grid-cols-3 gap-1.5">
          <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-2.5 py-2 flex flex-col">
            <span className="text-[9px] font-mono text-slate-400 flex items-center gap-1">
              <Coins className="w-3 h-3 text-emerald-400" />
              <span>MONEY</span>
            </span>
            <span className="text-sm font-mono font-bold text-emerald-400 tabular-nums mt-0.5">
              ${busMode.money.toFixed(2)}
            </span>
            {busMode.lastFareEarned > 0 && (
              <span className="text-[9px] font-mono font-bold text-emerald-300 tabular-nums">
                +${busMode.lastFareEarned.toFixed(2)}
              </span>
            )}
          </div>

          <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-2.5 py-2 flex flex-col">
            <span className="text-[9px] font-mono text-slate-400 flex items-center gap-1">
              <Users className="w-3 h-3 text-cyan-400" />
              <span>ON BOARD</span>
            </span>
            <span className="text-sm font-mono font-bold text-white tabular-nums mt-0.5">
              {busMode.passengersOnBoard}
              <span className="text-[10px] font-normal text-slate-400">
                /{busMode.maxCapacity}
              </span>
            </span>
          </div>

          <div className="rounded-lg bg-slate-900/90 border border-slate-800 px-2.5 py-2 flex flex-col">
            <span className="text-[9px] font-mono text-slate-400">STOPS</span>
            <span className="text-sm font-mono font-bold text-amber-400 tabular-nums mt-0.5">
              {busMode.stopsCompleted}
            </span>
            <span className="text-[9px] font-mono text-slate-400 tabular-nums">
              {busMode.totalServed} served
            </span>
          </div>
        </div>

        {/* Active Stop / Door Banner */}
        <div className={`rounded-lg border px-2.5 py-2 flex flex-col gap-0.5 ${statusMeta.tone}`}>
          <span className="text-[11px] font-mono font-bold truncate">{statusMeta.title}</span>
          <span className="text-[10px] font-mono opacity-90">{statusMeta.subtitle}</span>
        </div>

        {/* Nearest Active Stop + One-Click GPS Guide */}
        {busMode.nearestStop && (
          <div className="rounded-lg bg-slate-900/75 border border-slate-800/90 px-2.5 py-2 flex items-center justify-between gap-2">
            <div className="min-w-0 flex flex-col gap-0.5">
              <div className="flex items-center gap-1.5">
                <MapPin className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="text-[11px] font-mono font-bold text-slate-100 truncate">
                  #{busMode.nearestStop.stopNumber} {busMode.nearestStop.name}
                </span>
              </div>
              <span className="text-[10px] font-mono text-slate-400 tabular-nums">
                {busMode.nearestStop.streetName} · {busMode.nearestStop.distanceMetres}m ·{' '}
                <span className="text-amber-300">
                  {busMode.nearestStop.waitingPassengers} waiting
                </span>
              </span>
            </div>

            <button
              type="button"
              onClick={() => onGuideToStop(busMode.nearestStop!)}
              className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-[10px] font-mono font-bold transition-colors cursor-pointer"
            >
              <Navigation className="w-3 h-3" />
              <span>GPS</span>
            </button>
          </div>
        )}
      </div>
    </aside>
  );
};
