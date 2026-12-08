import { MEASURED_RENDER_COST } from "./budget";
export interface RenderEstimateInput { bars: number; bpm: number; notes?: number; beatsPerBar?: number; }
export interface RenderEstimate {
  audioSeconds: number;
  estimatedWallSec: number;
  estimatedWallSecRange: [number, number];
  suggestedClientTimeoutSec: number;
  basis: { fullRateRatio: number; startSec: number; marginFactor: number };
}
export const ESTIMATE_MARGIN_FACTOR = 0.2;
export const CLIENT_TIMEOUT_FACTOR = 1.5;
const round = (value: number, places = 1) => Number(value.toFixed(places));
export function estimateRenderCost(input: RenderEstimateInput): RenderEstimate {
  const beatsPerBar = input.beatsPerBar ?? 4;
  if (!(input.bars > 0)) throw new Error("estimate: bars must be greater than zero");
  if (!(input.bpm > 0)) throw new Error("estimate: bpm must be greater than zero");
  const audioSeconds = (input.bars * beatsPerBar * 60) / input.bpm;
  const ratio = MEASURED_RENDER_COST.fullRateRatio;
  const [wallLow, wallHigh] = MEASURED_RENDER_COST.eightBarWallSec;
  const audioCost8 = MEASURED_RENDER_COST.eightBarAudioSec * ratio;
  const startLow = Math.max(0, wallLow - audioCost8);
  const startHigh = Math.max(0, wallHigh - audioCost8);
  const startSec = startHigh;
  const estimatedWallSec = audioSeconds * ratio + startSec;
  return {
    audioSeconds: round(audioSeconds),
    estimatedWallSec: round(estimatedWallSec),
    estimatedWallSecRange: [
      round(Math.min(audioSeconds * ratio + startLow, estimatedWallSec) * (1 - ESTIMATE_MARGIN_FACTOR)),
      round(Math.max(audioSeconds * ratio + startHigh, estimatedWallSec) * (1 + ESTIMATE_MARGIN_FACTOR)),
    ],
    suggestedClientTimeoutSec: Math.ceil(estimatedWallSec * CLIENT_TIMEOUT_FACTOR),
    basis: { fullRateRatio: ratio, startSec: round(startSec), marginFactor: ESTIMATE_MARGIN_FACTOR },
  };
}
