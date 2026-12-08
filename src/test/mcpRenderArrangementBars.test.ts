import { beforeEach, describe, expect, it, vi } from "vitest";
const renderResult = {
  path: "/tmp/probe.wav",
  filename: "probe.wav",
  bytes: 1,
  durationSec: 1,
  sampleRate: 44100,
  channels: 2 as const,
  limiterKind: "worklet",
  truePeakDb: -1.3,
  integratedLufs: -14,
  gs1PatchProblems: [],
  trackPeaksDb: {},
  audioLanes: { lanes: [], events: 0, problems: [] },
  problems: [],
};
vi.mock("../../mcp/render/worker", () => ({
  renderAudio: vi.fn(async () => renderResult),
  renderStems: vi.fn(async () => []),
  analyseWavFile: vi.fn(async () => ({})),
  auditionInstrumentNote: vi.fn(async () => ({})),
}));
import { TOOLS } from "../../mcp/registry";
import { clearMcpArrangements, createMcpArrangement } from "../../mcp/arrangement";
import { renderAudio } from "../../mcp/render/worker";
const tool = TOOLS.find((candidate) => candidate.name === "render_arrangement")!;
const renderMock = vi.mocked(renderAudio);
beforeEach(() => {
  vi.clearAllMocks();
  clearMcpArrangements();
});
describe("render_arrangement's bars", () => {
  it("asks the renderer for the number of passes the caller requested", async () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "sampler", songId: "probe" });
    const reply = (await tool.handler({ arrangementId, bars: 3 })) as Record<string, unknown>;
    expect(renderMock.mock.calls).toHaveLength(1);
    expect(renderMock.mock.calls[0]![1].bars).toBe(3);
    expect(reply.passes).toBe(3);
    expect(reply.bars).toBe(8);
  });
  it("renders one pass when the caller does not say", async () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "sampler", songId: "probe" });
    const reply = (await tool.handler({ arrangementId })) as Record<string, unknown>;
    expect(renderMock.mock.calls[0]![1].bars).toBe(1);
    expect(reply.passes).toBe(1);
  });
  it("keeps the flatten's arrangement length as `bars`, whatever the pass count", async () => {
    const { arrangementId } = createMcpArrangement({ blankKind: "sampler", songId: "probe" });
    const reply = (await tool.handler({ arrangementId, bars: 2 })) as Record<string, unknown>;
    expect(reply.bars).toBe(8);
    expect(reply.totalSteps).toBe(128);
  });
});
