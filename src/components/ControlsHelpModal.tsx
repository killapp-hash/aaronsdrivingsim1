import React from 'react';
import { X, ArrowUp, ArrowDown, ArrowLeft, ArrowRight, ShieldCheck, Compass, AlertCircle } from 'lucide-react';

interface ControlsHelpModalProps {
  onClose: () => void;
}

export const ControlsHelpModal: React.FC<ControlsHelpModalProps> = ({ onClose }) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md select-none">
      <div className="w-full max-w-xl bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-7 flex flex-col gap-5 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex flex-col">
            <span className="text-xs font-mono text-cyan-400">AUCKLAND CBD DRIVING GUIDE</span>
            <h2 className="text-xl font-bold text-white">Controls & New Zealand Road Code</h2>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Driving Controls Matrix */}
        <div className="flex flex-col gap-3">
          <h3 className="text-xs font-mono font-bold text-slate-300">Vehicle Controls</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs font-mono">
            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between">
              <span className="text-slate-400 flex items-center gap-1.5">
                <ArrowUp className="w-4 h-4 text-cyan-400" /> Accelerate
              </span>
              <kbd className="px-2 py-0.5 bg-slate-800 text-slate-200 rounded text-[11px] font-bold">
                ▲ Up Arrow
              </kbd>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between">
              <span className="text-slate-400 flex items-center gap-1.5">
                <ArrowDown className="w-4 h-4 text-rose-400" /> Brake (-30 km/h/s)
              </span>
              <kbd className="px-2 py-0.5 bg-slate-800 text-slate-200 rounded text-[11px] font-bold">
                ▼ Down Arrow
              </kbd>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between">
              <span className="text-slate-400 flex items-center gap-1.5">
                <ArrowLeft className="w-4 h-4 text-slate-300" />
                <ArrowRight className="w-4 h-4 text-slate-300" /> Steer Left / Right
              </span>
              <kbd className="px-2 py-0.5 bg-slate-800 text-slate-200 rounded text-[11px] font-bold">
                ◄ ► Left / Right
              </kbd>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between">
              <span className="text-slate-400">Turn Indicators</span>
              <div className="flex gap-1">
                <kbd className="px-1.5 py-0.5 bg-slate-800 text-slate-200 rounded text-[10px] font-bold">Q</kbd>
                <kbd className="px-1.5 py-0.5 bg-slate-800 text-slate-200 rounded text-[10px] font-bold">E</kbd>
              </div>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between">
              <span className="text-slate-400">Hazard Flashers</span>
              <kbd className="px-2 py-0.5 bg-slate-800 text-slate-200 rounded text-[11px] font-bold">
                H Key
              </kbd>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between">
              <span className="text-slate-400">Car Horn (Beep)</span>
              <kbd className="px-2 py-0.5 bg-slate-800 text-slate-200 rounded text-[11px] font-bold">
                Spacebar
              </kbd>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between">
              <span className="text-slate-400">Camera (Top / BOTC 3D / Map)</span>
              <kbd className="px-2 py-0.5 bg-slate-800 text-slate-200 rounded text-[11px] font-bold">
                C Key
              </kbd>
            </div>

            <div className="p-3 bg-slate-950/70 border border-slate-800/80 rounded-xl flex items-center justify-between">
              <span className="text-slate-400">Gear Shifter</span>
              <div className="flex gap-1">
                <kbd className="px-1.5 py-0.5 bg-slate-800 text-slate-200 rounded text-[10px] font-bold">1: P</kbd>
                <kbd className="px-1.5 py-0.5 bg-slate-800 text-slate-200 rounded text-[10px] font-bold">2: R</kbd>
                <kbd className="px-1.5 py-0.5 bg-slate-800 text-slate-200 rounded text-[10px] font-bold">3: D</kbd>
              </div>
            </div>
          </div>
        </div>

        {/* Auckland Road Rules */}
        <div className="flex flex-col gap-2 p-3.5 bg-slate-950/80 border border-slate-800/90 rounded-xl text-xs font-mono text-slate-300">
          <div className="flex items-center gap-1.5 text-cyan-400 font-bold">
            <ShieldCheck className="w-4 h-4" />
            <span>Auckland CBD Road Rules (Not a racing game):</span>
          </div>
          <ul className="list-disc list-inside space-y-1 text-slate-400 pl-1">
            <li><strong className="text-slate-200">Drive on the LEFT:</strong> In New Zealand, always keep to the left side of the yellow center line (follow road directional arrows).</li>
            <li><strong className="text-slate-200">Traffic Lights that Apply to You:</strong> Your approach signal is clearly illuminated and displayed on the HUD with distance and countdown.</li>
            <li><strong className="text-slate-200">Braking:</strong> Down arrow delivers 3x stronger progressive braking at -30 km/h per second.</li>
            <li><strong className="text-slate-200">Max Speed:</strong> Top forward speed capability is 300 km/h; CBD limits are 30–50 km/h.</li>
            <li><strong className="text-slate-200">Traffic Jam:</strong> Peak hours create true gridlock with bumper-to-bumper queues across both intersecting roads.</li>
            <li><strong className="text-slate-200">Pedestrian Crossings:</strong> Yield to pedestrians walking across zebra crossings.</li>
            <li><strong className="text-slate-200">Bus Mode (15 AKL + 15 HAM + 8 Taupō + 8 Tauranga Paired Stops):</strong> Select the AT Bus or click Bus Mode in the top bar, pull into amber kerbside Bus Stop bays on either side of the street in Auckland, Hamilton, Taupō, or Tauranga, and stop (≤ 3 km/h) so passengers hop off/on and earn game money (+$3.50/rider + $5.00 stop bonus, displayed at the top right).</li>
            <li><strong className="text-slate-200">Waikato Expressway &amp; 4×3 Hamilton:</strong> Drive East past Newmarket onto the 110 km/h Waikato Expressway (~10-minute highway run) to reach Hamilton&apos;s mainly 2-lane 4×3 street grid.</li>
            <li><strong className="text-slate-200">Waikato End Roundabout → 3×3 Taupō &amp; 3×3 Tauranga:</strong> Continue East past Hamilton to the roundabout: take the North exit (super-winding SH1, 100 km/h, 45 sec) to 3×3 Downtown Taupō, Lake Taupō &amp; Lake Terrace restaurants, or the East exit (SH29, 100 km/h, 1 min) to 3×3 Downtown Tauranga.</li>
            <li><strong className="text-slate-200">TOP-A Mode:</strong> Toggle TOP-A anywhere outside Hamilton (Auckland, Newmarket, Roundabout, Taupō, Tauranga) to replace buildings with landscaped #6B8C54 parks, trees, and ponds (NOT available in Hamilton).</li>
            <li><strong className="text-slate-200">TOP-B Mode:</strong> Toggle TOP-B for pure #6B8C54 grass across all land with zero buildings, zero trees, and zero ponds.</li>
          </ul>
        </div>

        {/* Footer */}
        <div className="flex justify-end pt-2 border-t border-slate-800">
          <button
            onClick={onClose}
            className="px-5 py-2.5 bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs font-mono rounded-xl transition-all cursor-pointer shadow-lg shadow-cyan-950/50"
          >
            Got It · Return to Road
          </button>
        </div>
      </div>
    </div>
  );
};
