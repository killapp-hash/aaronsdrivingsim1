import React from 'react';
import { CameraMode, GearMode, IndicatorState } from '../types/sim';
import { ChevronLeft, ChevronRight, AlertTriangle, Camera } from 'lucide-react';

interface DashboardProps {
  speedKmH: number;
  gear: GearMode;
  onSetGear: (gear: GearMode) => void;
  indicators: IndicatorState;
  indicatorBlinkOn: boolean;
  onToggleIndicator: (state: IndicatorState) => void;
  isBraking: boolean;
  cameraMode: CameraMode;
  onToggleCamera: () => void;
  isWebGlActive?: boolean;
}

const CAMERA_LABELS: Record<CameraMode, string> = {
  chase_cam: 'TOP',
  botc: 'BOTC',
  north_up: 'MAP',
};

export const Dashboard: React.FC<DashboardProps> = ({
  speedKmH,
  gear,
  onSetGear,
  indicators,
  indicatorBlinkOn,
  onToggleIndicator,
  isBraking,
  cameraMode,
  onToggleCamera,
  isWebGlActive = false,
}) => {
  const isLeftBlinking = (indicators === 'left' || indicators === 'hazard') && indicatorBlinkOn;
  const isRightBlinking = (indicators === 'right' || indicators === 'hazard') && indicatorBlinkOn;

  return (
    <div className="absolute bottom-9 left-1/2 -translate-x-1/2 w-full max-w-2xl px-4 pointer-events-none select-none z-20">
      <div
        className={`border border-slate-800/90 rounded-2xl px-4 sm:px-5 py-2.5 shadow-2xl flex items-center justify-between gap-3 sm:gap-4 pointer-events-auto ${
          isWebGlActive ? 'bg-slate-950/92' : 'bg-slate-950/85 backdrop-blur-md'
        }`}
      >
        {/* 1. GEAR */}
        <div className="flex items-center gap-1.5">
          <span className="text-[10px] font-mono font-bold text-slate-500 uppercase tracking-widest mr-1 hidden md:inline">
            GEAR
          </span>
          <div className="flex items-center gap-1 bg-slate-900/90 border border-slate-800 p-1 rounded-xl">
            {(['P', 'R', 'D'] as GearMode[]).map((g) => (
              <button
                key={g}
                onClick={() => onSetGear(g)}
                title={`Select ${g === 'P' ? 'Park' : g === 'R' ? 'Reverse' : 'Drive'} (Hotkey: ${g === 'P' ? '1' : g === 'R' ? '2' : '3'})`}
                className={`w-8 h-8 flex items-center justify-center text-xs font-mono font-black rounded-lg transition-all cursor-pointer ${
                  gear === g
                    ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/40 font-black'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                {g}
              </button>
            ))}
          </div>
        </div>

        {/* 2. SPEED */}
        <div className="flex flex-col items-center justify-center min-w-[92px]">
          <div className="flex items-baseline gap-1">
            <span className="text-3xl sm:text-4xl font-black font-mono tracking-tighter tabular-nums text-white">
              {Math.abs(speedKmH)}
            </span>
            <span className="text-[11px] font-mono font-bold text-slate-400">km/h</span>
          </div>
          {isBraking && (
            <span className="text-[9px] font-mono font-bold text-rose-400 tracking-wider -mt-0.5">
              BRAKING
            </span>
          )}
        </div>

        {/* 3. INDICATORS & CAMERA */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-mono font-bold text-slate-500 uppercase tracking-widest mr-0.5 hidden md:inline">
              INDICATORS
            </span>
            <div className="flex items-center gap-1 bg-slate-900/90 border border-slate-800 p-1 rounded-xl">
              {/* Left Indicator */}
              <button
                onClick={() => onToggleIndicator('left')}
                title="Left Indicator (Q)"
                className={`w-8 h-8 flex items-center justify-center rounded-lg transition-all cursor-pointer ${
                  isLeftBlinking
                    ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/50'
                    : indicators === 'left'
                    ? 'bg-emerald-950 text-emerald-400'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <ChevronLeft className="w-5 h-5 stroke-[2.5]" />
              </button>

              {/* Hazard Flasher */}
              <button
                onClick={() => onToggleIndicator('hazard')}
                title="Hazard Flashers (H)"
                className={`w-8 h-8 flex items-center justify-center rounded-lg transition-all cursor-pointer ${
                  indicators === 'hazard' && indicatorBlinkOn
                    ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-500/50'
                    : indicators === 'hazard'
                    ? 'bg-amber-950 text-amber-400'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <AlertTriangle className="w-4 h-4 stroke-[2.5]" />
              </button>

              {/* Right Indicator */}
              <button
                onClick={() => onToggleIndicator('right')}
                title="Right Indicator (E)"
                className={`w-8 h-8 flex items-center justify-center rounded-lg transition-all cursor-pointer ${
                  isRightBlinking
                    ? 'bg-emerald-500 text-slate-950 shadow-md shadow-emerald-500/50'
                    : indicators === 'right'
                    ? 'bg-emerald-950 text-emerald-400'
                    : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                <ChevronRight className="w-5 h-5 stroke-[2.5]" />
              </button>
            </div>
          </div>

          {/* Camera Toggle Button (Next to Indicators) */}
          <button
            onClick={onToggleCamera}
            title="Switch Camera View: Top Chase / Back-of-Car (BOTC) / North-Up (Hotkey: C)"
            className={`h-10 px-3 flex items-center gap-1.5 rounded-xl border font-mono text-xs font-bold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
              cameraMode === 'botc'
                ? 'bg-cyan-500 border-cyan-400 text-slate-950 shadow-md shadow-cyan-500/30'
                : 'bg-slate-900/90 border-slate-800 text-slate-200 hover:text-white hover:border-slate-700'
            }`}
          >
            <Camera className="w-4 h-4 shrink-0" />
            <span>{CAMERA_LABELS[cameraMode]}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

