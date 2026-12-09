import React, { useEffect, useRef, useState } from "react";
import { Activity, Radio } from "lucide-react";
import { useDeviceCapabilities } from "../../hooks/useDeviceCapabilities";
import { canvasRgba } from "../../utils/canvasPalette";
import { DESKTOP_CANVAS_FALLBACKS, useCanvasPalette, type CanvasPaletteFallbacks } from "./useCanvasPalette";
const PALETTE_FALLBACKS: CanvasPaletteFallbacks = { ...DESKTOP_CANVAS_FALLBACKS, ground: "#040508" };
interface PhosphorOscilloscopeProps {
  analyser: AnalyserNode | null;
  plv: number;
  lastHitTime: number;
  mode?: "time" | "lissajous";
  onToggleMode?: () => void;
  className?: string;
}
export const PhosphorOscilloscope: React.FC<PhosphorOscilloscopeProps> = ({
  analyser,
  plv,
  lastHitTime,
  mode = "time",
  onToggleMode,
  className = "",
}) => {
  const { isMobile } = useDeviceCapabilities();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const paletteRef = useCanvasPalette(canvasRef, PALETTE_FALLBACKS);
  const [internalMode, setInternalMode] = useState<"time" | "lissajous">(mode);
  const shockRef = useRef(0);
  const kickStartRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    setInternalMode(mode);
  }, [mode]);
  useEffect(() => {
    if (lastHitTime > 0) {
      shockRef.current = 1.0;
      kickStartRef.current?.();
    }
  }, [lastHitTime]);
  useEffect(() => {
    let animationFrameId: number | null = null;
    let running = false;
    let silentFrames = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let bufferLength = 1024;
    if (analyser) {
      bufferLength = analyser.fftSize;
    }
    const dataArray = new Float32Array(bufferLength);
    const isTouch =
      typeof window !== "undefined" &&
      ((window.matchMedia?.("(pointer: coarse)").matches ?? false) || (navigator.maxTouchPoints ?? 0) > 0);
    let lastRender = 0;
    let lastPalette = paletteRef.current;
    const render = (now: number) => {
      if (typeof document !== "undefined" && document.hidden) {
        running = false;
        animationFrameId = null;
        return;
      }
      const paletteChanged = paletteRef.current !== lastPalette;
      if (!paletteChanged && now - lastRender < 25) {
        animationFrameId = requestAnimationFrame(render);
        return;
      }
      lastRender = now;
      lastPalette = paletteRef.current;
      const width = canvas.width;
      const height = canvas.height;
      const colours = paletteRef.current;
      shockRef.current *= 0.88;
      const currentShock = shockRef.current;
      ctx.fillStyle = canvasRgba(colours.ground, 0.26);
      ctx.fillRect(0, 0, width, height);
      ctx.save();
      ctx.strokeStyle =
        currentShock > 0.08
          ? canvasRgba(colours.signal, 0.12 + currentShock * 0.3)
          : canvasRgba(colours.grid, 0.05);
      ctx.lineWidth = 1;
      ctx.setLineDash([2, 4]);
      const cols = 8;
      for (let i = 1; i < cols; i++) {
        const x = (width / cols) * i;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      const rows = 6;
      for (let j = 1; j < rows; j++) {
        const y = (height / rows) * j;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.strokeStyle =
        currentShock > 0.08
          ? canvasRgba(colours.signal, 0.35 + currentShock * 0.4)
          : canvasRgba(colours.grid, 0.15);
      const midX = width / 2;
      const midY = height / 2;
      ctx.beginPath();
      ctx.moveTo(midX - 12, midY);
      ctx.lineTo(midX + 12, midY);
      ctx.moveTo(midX, midY - 12);
      ctx.lineTo(midX, midY + 12);
      ctx.stroke();
      ctx.font = "9px 'JetBrains Mono', monospace";
      ctx.fillStyle = canvasRgba(colours.grid, 0.35);
      ctx.fillText("+1.0V", 6, 14);
      ctx.fillText(" 0.0V", 6, midY + 3);
      ctx.fillText("-1.0V", 6, height - 6);
      ctx.fillText("0ms", 28, height - 6);
      ctx.fillText("25ms", midX - 10, height - 6);
      ctx.fillText("50ms", width - 36, height - 6);
      ctx.restore();
      let hasSignal = false;
      if (analyser) {
        analyser.getFloatTimeDomainData(dataArray);
        for (let i = 0; i < dataArray.length; i++) {
          if (Math.abs(dataArray[i]) > 0.005) {
            hasSignal = true;
            break;
          }
        }
      }
      ctx.save();
      const beamGlow = currentShock > 0.05 ? colours.peak : colours.signal;
      ctx.strokeStyle = canvasRgba(beamGlow);
      /* isTouch hoisted above render loop */
      if (!isTouch) {
        ctx.shadowBlur = 8 + currentShock * 12;
        ctx.shadowColor = canvasRgba(colours.signal);
      }
      ctx.lineWidth = 2 + currentShock * 1.5;
      if (!hasSignal) {
        ctx.beginPath();
        const idleY = midY + (Math.random() - 0.5) * 1.2;
        ctx.moveTo(0, idleY);
        ctx.lineTo(width, idleY);
        ctx.stroke();
      } else if (internalMode === "time") {
        ctx.beginPath();
        const sliceWidth = width / (bufferLength / 2);
        let x = 0;
        for (let i = 0; i < bufferLength / 2; i++) {
          const v = dataArray[i];
          const y = midY - v * (height * 0.42);
          if (i === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
          x += sliceWidth;
        }
        ctx.stroke();
      } else {
        ctx.beginPath();
        const offset = Math.floor(bufferLength / 8);
        const scale = height * 0.38;
        for (let i = 0; i < bufferLength / 2; i++) {
          const x = midX + dataArray[i] * scale;
          const y = midY - dataArray[(i + offset) % bufferLength] * scale;
          if (i === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }
      ctx.restore();
      if (!hasSignal && currentShock <= 0.05) {
        silentFrames += 1;
      } else {
        silentFrames = 0;
      }
      if (silentFrames > 45) {
        running = false;
        animationFrameId = null;
        return;
      }
      animationFrameId = requestAnimationFrame(render);
    };
    const kickStart = () => {
      if (running) return;
      running = true;
      silentFrames = 0;
      lastRender = 0;
      animationFrameId = requestAnimationFrame(render);
    };
    kickStartRef.current = kickStart;
    const handleVisibility = () => {
      if (!document.hidden && (shockRef.current > 0.05 || analyser)) {
        kickStart();
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    ctx.fillStyle = canvasRgba(paletteRef.current.ground);
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    running = true;
    render(performance.now());
    return () => {
      running = false;
      document.removeEventListener("visibilitychange", handleVisibility);
      if (animationFrameId !== null) cancelAnimationFrame(animationFrameId);
      kickStartRef.current = null;
    };
  }, [analyser, internalMode]);
  const handleToggle = () => {
    const next = internalMode === "time" ? "lissajous" : "time";
    setInternalMode(next);
    if (onToggleMode) onToggleMode();
  };
  return (
    <div className={`relative bg-black rounded-lg border border-line/60 overflow-hidden font-mono shadow-[0_0_20px_rgba(0,0,0,0.8)] ${className}`}>
      {/* Header Bar with Academic Indicators */}
      <div className="flex items-center justify-between px-3 py-1.5 bg-[#0a0c10] border-b border-line/40 text-[10px] text-text-sub select-none">
        <div className="flex items-center gap-2">
          <Activity className="w-3.5 h-3.5 text-[#f5b73d] animate-pulse" />
          <span className="font-bold tracking-wider text-text uppercase">
            OSCILLOSCOPE // {internalMode === "time" ? "YT TIME DOMAIN" : "XY LISSAJOUS PHASE"}
          </span>
          <span className="text-[#f5b73d]/70 text-[9px]">CALIB: ~15nm / 5mm</span>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1">
            <span className="text-text-dim">PLV:</span>
            <span className="text-[#f5b73d] font-bold">{plv.toFixed(3)}</span>
          </div>
          <button
            onClick={handleToggle}
            className={`flex items-center gap-1 px-2 py-0.5 rounded bg-[#141824] hover:bg-[#1f2638] text-text border border-line/50 text-[9px] transition-colors ${isMobile ? "min-h-11" : ""}`}
            title="Toggle YT Waveform vs XY Lissajous Vectorscope"
          >
            <Radio className="w-2.5 h-2.5 text-[#f5b73d]" />
            <span>{internalMode === "time" ? "XY PHASE" : "YT TIME"}</span>
          </button>
        </div>
      </div>
      {/* High-Resolution Canvas */}
      <div className="relative w-full aspect-[16/9] sm:aspect-[21/9] max-h-[280px]">
        <canvas role="img" aria-label="Oscilloscope of the kick waveform: amplitude over time." ref={canvasRef} width={800} height={340} className="w-full h-full block cursor-crosshair bg-black" />
        {/* Subtle CRT Phosphor Scanline Overlay */}
        <div
          className="absolute inset-0 pointer-events-none opacity-20 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-transparent via-transparent to-black"
          style={{ backgroundImage: "linear-gradient(rgba(18, 16, 16, 0) 50%, rgba(0, 0, 0, 0.4) 50%)", backgroundSize: "100% 4px" }}
        />
      </div>
      {/* Footer calibration notes */}
      <div className="flex items-center justify-between px-3 py-1 bg-[#06070a] border-t border-line/30 text-[9px] text-text-dim">
        <span>SAMPLING: 48.0 kHz · 32-BIT FLOAT</span>
        <span className="hidden sm:inline">TOUCHDESIGNER CRT EMULATION · DUB TECHNO ORPHIC AESTHETIC</span>
        <span className="text-[#f5b73d]/80">SUB / THUMP / CLICK PHASE LOCK</span>
      </div>
    </div>
  );
};
