import { describe, it, expect } from "vitest";
import { EXPORT_MEMORY_WARN_BYTES, estimateExportMemoryBytes } from "../audio/WavExporter";
describe("export memory estimate", () => {
  it("adds one live buffer to every encoded stem", () => {
    const estimate = estimateExportMemoryBytes({ seconds: 60, sampleRate: 44100, tracks: 8, stems: true });
    expect(estimate.buffers).toBe(60 * 44100 * 2 * 4);
    expect(estimate.encoded).toBe(8 * 60 * 44100 * 2 * 2);
    expect(estimate.peak).toBe(estimate.buffers + estimate.encoded);
  });
  it("counts a single file for a master export", () => {
    const master = estimateExportMemoryBytes({ seconds: 60, sampleRate: 44100, tracks: 8, stems: false });
    const stems = estimateExportMemoryBytes({ seconds: 60, sampleRate: 44100, tracks: 8, stems: true });
    expect(master.encoded).toBe(60 * 44100 * 2 * 2);
    expect(stems.peak).toBeGreaterThan(master.peak * 3);
  });
  it("crosses the warning threshold for a long stems export, and not for a short one", () => {
    const long = estimateExportMemoryBytes({ seconds: 240, sampleRate: 44100, tracks: 8, stems: true });
    const short = estimateExportMemoryBytes({ seconds: 30, sampleRate: 44100, tracks: 8, stems: true });
    expect(long.peak).toBeGreaterThan(EXPORT_MEMORY_WARN_BYTES);
    expect(short.peak).toBeLessThan(EXPORT_MEMORY_WARN_BYTES);
    expect(long.megabytes).toBeGreaterThan(250);
  });
});
