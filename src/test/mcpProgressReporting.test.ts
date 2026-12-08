import { describe, expect, it, vi } from "vitest";
import { clearMcpArrangements, createMcpArrangement } from "../../mcp/arrangement";
import { TOOLS } from "../../mcp/registry";
const renderStub = vi.hoisted(() => ({ seen: 0 }));
vi.mock(new URL("../../mcp/render/worker.ts", import.meta.url).pathname, () => ({
  analyseWavFile: () => ({ pinCount: 0, discontinuities: 0 }),
  renderAudio: (
    _pattern: unknown,
    options: { progress?: { report: (progress: number, message: string) => void } }
  ) => {
    renderStub.seen += 1;
    options.progress?.report(0, "the stub renderer");
    return { integratedLufs: -14, truePeakDb: -1, path: "/tmp/groove-progress-stub.wav" };
  },
}));
const normalize = () => TOOLS.find((candidate) => candidate.name === "normalize_loudness")!;
const analyse = () => TOOLS.find((candidate) => candidate.name === "analyze_audio")!;
describe("narrating a loudness pass", () => {
  it("⭐ reports when it was given a reporter, and stays silent when it was not", async () => {
    clearMcpArrangements();
    const { arrangementId } = createMcpArrangement({ blankKind: "synth", songId: "progress-probe" });
    const args = { arrangementId, targetLufs: -14, passes: 2, sampleRate: 8000, channels: 1, headless: false };
    const report = vi.fn();
    const reportOf = vi.fn();
    const withReporter = (await normalize().handler(args, { progress: { report, reportOf } } as never)) as Record<string, unknown>;
    expect(report.mock.calls.length, "the tool did not narrate a single phase").toBeGreaterThan(0);
    expect(Object.keys(withReporter).length, "progress must not replace the answer").toBeGreaterThan(0);
    report.mockClear();
    reportOf.mockClear();
    const withoutReporter = (await normalize().handler(args, {} as never)) as Record<string, unknown>;
    expect(report.mock.calls.length, "a token-less call must not narrate").toBe(0);
    expect(reportOf.mock.calls.length).toBe(0);
    expect(Object.keys(withoutReporter).length).toBeGreaterThan(0);
  });
});
describe("narrating an analysis", () => {
  it("⭐ announces its phase when a reporter was given, and answers the same without one", async () => {
    const args = { path: "/tmp/groove-progress-stub.wav" };
    const report = vi.fn();
    const reportOf = vi.fn();
    const withReporter = (await analyse().handler(args, { progress: { report, reportOf } } as never)) as Record<string, unknown>;
    expect(report.mock.calls.length, "the analysis did not announce its phase").toBeGreaterThan(0);
    expect(Object.keys(withReporter).length).toBeGreaterThan(0);
    report.mockClear();
    const withoutReporter = (await analyse().handler(args, {} as never)) as Record<string, unknown>;
    expect(report.mock.calls.length, "a token-less call must not narrate").toBe(0);
    expect(Object.keys(withoutReporter).length).toBeGreaterThan(0);
  });
});
