import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(TEST_DIR, "..");
const REPO_ROOT = path.resolve(SRC_DIR, "..");
const WORKLET = path.join(REPO_ROOT, "vendor", "gs1", "src", "audio", "worklet-processor.js");
const TIMED_MESSAGE_TYPES = ["noteAt", "noteOnAt", "noteOffAt", "scheduleNote", "eventsAt"];
const ENGINE_FILES = ["audio/AudioEngine.ts", "audio/WavExporter.ts"];
const read = (relative: string) => readFileSync(path.join(SRC_DIR, relative), "utf8");
function inboundMessageTypes(): string[] {
  const source = readFileSync(WORKLET, "utf8");
  const start = source.indexOf("handleMessage(data)");
  const end = source.indexOf("return true;", start);
  const body = source.slice(start, end > start ? end : undefined);
  return [...body.matchAll(/case '([A-Za-z]+)':/g)].map((m) => m[1]);
}
describe("GS-1 scheduling feasibility (P6)", () => {
  it("reads the vendored worklet's inbound message protocol", () => {
    const types = inboundMessageTypes();
    expect(types.length, "no inbound message types parsed — the parser or the worklet changed").toBeGreaterThan(8);
    expect(types).toContain("noteOn");
    expect(types).toContain("noteOff");
  });
  it("carries a frame-addressed note pair — the precondition for wiring is met", () => {
    const types = inboundMessageTypes();
    expect(types).toContain("noteAt");
    expect(types).toContain("noteOffAt");
    const source = readFileSync(WORKLET, "utf8");
    const start = source.indexOf("handleMessage(data)");
    const body = source.slice(start, source.indexOf("return true;", start));
    expect(body).toContain("data.atFrame");
    expect(source).toContain("scheduledNoteLatencyFrames");
    expect(source).toContain("SCHEDULED_NOTE_LATENCY_FRAMES");
  });
  it("measures the lookahead the live scheduler relies on", () => {
    const source = read("audio/AudioEngine.ts");
    const match = source.match(/scheduleAheadSec[^=]*=\s*([\d.]+)/);
    expect(match, "could not read scheduleAheadSec").toBeTruthy();
    const seconds = Number(match![1]);
    expect(seconds).toBeGreaterThanOrEqual(0.1);
    expect(source).toContain("sample-accurate");
  });
  it("keeps the engines off the GS-1 host while the protocol cannot schedule (self-clearing guard)", () => {
    const types = inboundMessageTypes();
    const timed = types.filter((t) => TIMED_MESSAGE_TYPES.includes(t));
    const importers = ENGINE_FILES.filter(
      (file) => read(file).includes("gs1/Gs1Host") || read(file).includes("gs1/Gs1Instrument")
    );
    if (timed.length === 0) {
      expect(
        importers,
        "the GS-1 worklet cannot place a note at a render time, so routing chords/lead through " +
          "it would break sample-accurate playback and the live/export parity rule. " +
          "See AUDIO_QUALITY_AND_SYNTH_PLAN.md §5.9 for the upstream protocol proposal."
      ).toEqual([]);
    } else {
      expect(timed.length).toBeGreaterThan(0);
    }
  });
  it("keeps the onset probe that E7 depends on", () => {
    const probe = path.join(REPO_ROOT, "public", "gs1OnsetProbe.js");
    const source = readFileSync(probe, "utf8");
    expect(source).toContain('registerProcessor("gs1-onset-probe"');
    expect(source).toContain("currentFrame");
  });
  it("records why the exporter in particular cannot absorb the difference", () => {
    const exporter = read("audio/WavExporter.ts");
    expect(exporter).toMatch(/parity|identical|same/i);
  });
});
