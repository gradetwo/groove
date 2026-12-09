import { Play, Square } from "lucide-react";
import type { ReactNode } from "react";
export function MasterclassTransport({
  bpm,
  min,
  max,
  onBpmChange,
  isPlaying,
  onTogglePlay,
  stopLabel,
  playLabel,
}: {
  bpm: number;
  min: number;
  max: number;
  onBpmChange: (bpm: number) => void;
  isPlaying: boolean;
  onTogglePlay: () => void;
  stopLabel: ReactNode;
  playLabel: ReactNode;
}) {
  return (
    <>
      <div className="flex items-center gap-2 text-xs font-mono text-text-sub">
        <span>BPM</span>
        <input
          type="range"
          aria-label="BPM"
          min={min}
          max={max}
          value={bpm}
          onChange={(e) => {
            const b = Number(e.target.value);
            onBpmChange(b);
          }}
          className="w-20 accent-accent"
        />
        <span className="w-8 text-right font-bold text-accent">{bpm}</span>
      </div>
      <button
        onClick={onTogglePlay}
        className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl font-bold text-xs transition-all shadow-md ${
          isPlaying
            ? "bg-red-500/20 text-red-400 border border-red-500/40 hover:bg-red-500/30"
            : "bg-accent text-black hover:bg-[#ffc65c] shadow-[0_0_12px_rgba(245,183,61,0.3)]"
        }`}
      >
        {isPlaying ? (
          <>
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>{stopLabel}</span>
          </>
        ) : (
          <>
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{playLabel}</span>
          </>
        )}
      </button>
    </>
  );
}
