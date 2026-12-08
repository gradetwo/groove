import budget from "./budget.json";
export const RENDER_BUDGET_MS = budget.renderBudgetMs;
export function resolveRenderBudgetMs(): number {
  const raw = process.env.GROOVE_MCP_RENDER_TIMEOUT_MS;
  if (raw === undefined || raw.trim() === "") return RENDER_BUDGET_MS;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : RENDER_BUDGET_MS;
}
export const NAVIGATION_BUDGET_MS = budget.navigationBudgetMs;
export const RENDER_PROGRESS_HEARTBEAT_MS = budget.progressHeartbeatMs;
export const MEASURED_RENDER_COST = budget.measured;
export const RENDER_BUDGET_TEMPLATE =
  "Budget: this server waits up to {seconds} s ({minutes} min) for the render itself, then reports it unanswered and resets the renderer; {minutes} min is measured as nine movements of 3-8 min. Loading the page is separate and smaller: up to {navSeconds} s per navigation, with one retry. The budget is not a promise of a duration — the caller's own client timeout must be at least as long, because it is the other ceiling and not this server's to set. Send a progressToken in the request _meta for notifications/progress while it runs; without one this renders in silence by design.";
export const CLIENT_TIMEOUT_CLAUSE = "the caller's own client timeout must be at least as long";
export function renderBudgetSentence(): string {
  const minutes = Math.round(RENDER_BUDGET_MS / 60_000);
  return RENDER_BUDGET_TEMPLATE.replace(/\{seconds\}/g, String(Math.round(RENDER_BUDGET_MS / 1000))) .replace(/\{minutes\}/g, String(minutes))
    .replace(/\{navSeconds\}/g, String(Math.round(NAVIGATION_BUDGET_MS / 1000)));
}
export function renderOutputSentence(): string {
  return (
    "The file is written under `GROOVE_MCP_OUT`, or a fresh temp directory when that is unset, and the reply names it."
  );
}
export function renderCostSentence(): string {
  const m = MEASURED_RENDER_COST;
  return (
    `Measured on this server: 1 bar is ${m.oneBarAudioSec} s of audio in ${m.oneBarWallSec[0]}-${m.oneBarWallSec[1]} s ` +
    `(${m.fullRateRatio}× realtime at 44.1 kHz stereo); 8 bars is ${m.eightBarAudioSec} s of audio in ` +
    `${m.eightBarWallSec[0]}-${m.eightBarWallSec[1]} s, because cost grows faster than duration. Bars and sample rate drive it: the 8 kHz mono preview ` +
    `path measures ${m.previewAudioSec} s of audio in ${m.previewWallSec} s (${Math.round(m.previewAudioSec / m.previewWallSec)}× realtime)`
  );
}
export function headlessParameterDescription(): string {
  return (
    "render through the **Node Web Audio host** (`node-web-audio-api`) instead of Vite + Chromium — no browser process, and it also works under GROOVE_MCP_NO_BROWSER=1. " +
    "**What is the same, and what is not.** This project's own DSP is the same on both hosts: the limiter, the master bus compressor and every track strip's compressor are its own worklets on both, and the biquad filters the fixture builds agree to −0.00 dB over 11 filters × 12 points. The two hosts' **own** nodes are different implementations, so a residual remains and it belongs to them. On the parity probe's own fixture, measured against the browser render, it is **1.03 dB in band 3** (GS-1 on) and **1.04 dB in band 7** (GS-1 off) in the 13-band fingerprint, with a **1.612 LU** integrated-loudness gap; the probe's bounds are the ceiling of those readings (**1.1 dB / 1.7 LU**), so a regression fails rather than a tolerance being stretched. Two halves are named in the document: the three group-bus `createDynamicsCompressor()` nodes still in `src/audio/masterGraph.ts` (`drumGlue`, `drumParallel`, `musicGlue`; static makeup calibrated at 6.0/18.2/4.9 dB) are the **removable** half, and the two hosts' own nodes differing from each other (the same sine at the same settings, 0.67 dB and growing with level) are the half no bound can align. " +
    "The numbers, the substitutions already landed and the plan to converge are in **docs/HEADLESS_CORE_PLAN.md** (§8.13 and §9.2); the reply's `engine` field says which host actually rendered. " +
    "**This never falls back**: if the optional package is missing the call errors and names it, rather than quietly rendering through Chromium. The server's render budget is **not** applied to this path (it resets a stuck page, and an in-process render has no page to reset), so a client that needs a ceiling owns it. **Progress works here too, in frames**: the Node host suspends inside the one `startRendering()` call, so on the tools that render one file a `progressToken` receives the frames rendered out of the render's own frame count — at the same 15 s cadence as the browser heartbeat, ending at 100%. `render_arrangement_stems` reports the same way **per stem**, with `track i/N` in the message, so the count never restarts; `normalize_loudness` and `render_instrument_note` send no progress on either host. A frame is not a budget millisecond: this path has no budget to measure against."
  );
}
export const HEADLESS_POINTER_SENTENCE =
  " Pass `headless: true` to render through the Node Web Audio host instead of Chromium — the parameter carries the measured host-node residual and the measurement each bound is taken from.";
