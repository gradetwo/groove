import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
const headlessCalls = vi.hoisted(() => [] as Array<Record<string, unknown>>);
const mockBehavior = vi.hoisted(() => ({ mode: "throw" as "throw" | "payload" }));
const MOCK_PAYLOAD = {
  base64: "UklGRg==",
  durationSec: 0.5,
  sampleRate: 8000,
  channels: 1,
  limiterKind: "worklet",
  truePeakDb: -1.5,
  integratedLufs: -14,
  gs1PatchProblems: [],
  trackPeaksDb: {},
  audioLanes: { lanes: [], events: 0, problems: [] },
  problems: [],
};
const MOCK_NOTE_PAYLOAD = {
  base64: "UklGRg==",
  durationSec: 0.5,
  sampleRate: 8000,
  channels: 1,
  truePeakDb: -29,
  resolved: { samplePath: "Strings/Violin Section/susVib/VlnEns_susVib_B2_v2.wav", ratio: 1.0594630943592953, rootKey: 59 },
};
vi.mock(new URL("../../mcp/render/headless.ts", import.meta.url).pathname, () => ({
  renderPatternHeadless: async (_pattern: unknown, options: Record<string, unknown>) => {
    headlessCalls.push(options);
    if (mockBehavior.mode === "payload") return { ...MOCK_PAYLOAD };
    throw new Error("HEADLESS-REACHED");
  },
  renderInstrumentNoteHeadless: async (_assetId: string, _midi: number, options: Record<string, unknown>) => {
    headlessCalls.push(options);
    if (mockBehavior.mode === "payload") {
      if (options.resolveOnly === true) return { resolved: MOCK_NOTE_PAYLOAD.resolved, resolvedOnly: true };
      return { ...MOCK_NOTE_PAYLOAD };
    }
    throw new Error("HEADLESS-REACHED");
  },
  headlessUnavailableMessage: (reason: unknown) => `stub unavailable: ${String(reason)}`,
  HEADLESS_PACKAGE: "node-web-audio-api",
}));
import { TOOLS } from "../../mcp/registry";
import { clearMcpArrangements, createMcpArrangement, addMcpNote } from "../../mcp/arrangement";
import { findGenre } from "../../mcp/library";
const HEADLESS_TOOLS = ["render_arrangement", "normalize_loudness", "render_instrument_note", "render_arrangement_stems"] as const;
const toolNamed = (name: string) => {
  const tool = TOOLS.find((candidate) => candidate.name === name);
  expect(tool, `${name} is not declared`).toBeTruthy();
  return tool!;
};
function replyText(reply: unknown): string {
  const content = (reply as { content?: Array<{ text?: string }> }).content ?? [];
  return content.map((entry) => entry.text ?? "").join("\n");
}
async function callText(name: string, args: Record<string, unknown>): Promise<string> {
  try {
    return replyText(await toolNamed(name).handler(args));
  } catch (error) {
    return (error as Error).message;
  }
}
function renderArgs(name: string, headless: boolean): Record<string, unknown> {
  const flag = headless ? { headless: true } : {};
  switch (name) {
    case "render_arrangement": {
      const { arrangementId } = createMcpArrangement({ blankKind: "drumkit", songId: "route-probe" });
      return { arrangementId, sampleRate: 8000, channels: 1, ...flag };
    }
      return { genreId: "chicago-house", ...flag };
    case "normalize_loudness": {
      const { arrangementId } = createMcpArrangement({ blankKind: "drumkit", songId: "route-probe" });
      return { arrangementId, passes: 1, sampleRate: 8000, channels: 1, ...flag };
    }
    case "render_instrument_note":
      return { assetId: "vsco2ce:ViolinEnsSusVib", midi: 60, seconds: 0.5, sampleRate: 8000, ...flag };
    case "render_arrangement_stems": {
      const { arrangementId, tracks } = createMcpArrangement({ blankKind: "drumkit", songId: "route-probe" });
      addMcpNote(arrangementId, { trackId: tracks[0]!.id, pitch: 36, startBeats: 0, lengthBeats: 0.5, velocity: 100 });
      return { arrangementId, sampleRate: 8000, channels: 1, ...flag };
    }
    default:
      throw new Error(`no render arguments are defined for ${name}`);
  }
}
let out = "";
beforeEach(() => {
  clearMcpArrangements();
  clearMcpArrangements();
  headlessCalls.length = 0;
  mockBehavior.mode = "throw";
  process.env.GROOVE_MCP_NO_BROWSER = "1";
});
afterEach(() => {
  delete process.env.GROOVE_MCP_NO_BROWSER;
  delete process.env.GROOVE_MCP_OUT;
  if (out) rmSync(out, { recursive: true, force: true });
  out = "";
});
describe.each(HEADLESS_TOOLS)("%s's two engines", (name) => {
  it("declares the choice as a schema parameter, with the measured divergence in it", () => {
    expect(toolNamed(name).inputSchema.headless, "the parameter has to exist for the flag to be reachable").toBeDefined();
    const described = toolNamed(name).inputSchema.headless?.description ?? "";
    expect(described).toContain("1.03 dB in band 3");
    expect(described).toContain("1.04 dB in band 7");
    expect(described).toContain("1.612 LU");
    expect(described).toContain("docs/HEADLESS_CORE_PLAN.md");
    expect(described).toContain("never falls back");
    expect(toolNamed(name).description).toContain("headless");
  });
  it("sends headless: true to the Node host — the browser is forbidden here, so nothing else can answer", async () => {
    const text = await callText(name, renderArgs(name, true));
    expect(headlessCalls, "the Node host must have been reached").toHaveLength(1);
    expect(headlessCalls[0]?.headless).toBe(true);
    expect(text, "the answer came from the headless renderer").toContain("HEADLESS-REACHED");
    expect(text, "the browser path must not have been taken").not.toContain("GROOVE_MCP_NO_BROWSER");
  });
  it("leaves a call with no flag on the browser path, which is the engine it has always had", async () => {
    const text = await callText(name, renderArgs(name, false));
    expect(headlessCalls, "the default must not touch the Node host").toHaveLength(0);
    expect(text, "the default reached the browser path").toContain("GROOVE_MCP_NO_BROWSER");
  });
  it("names the engine in the reply, so headless is read rather than inferred", async () => {
    mockBehavior.mode = "payload";
    out = mkdtempSync(path.join(os.tmpdir(), "groove-headless-route-"));
    process.env.GROOVE_MCP_OUT = out;
    const reply = (await toolNamed(name).handler(renderArgs(name, true))) as Record<string, unknown>;
    expect(headlessCalls, "the Node host must have been reached").toHaveLength(1);
    expect(reply.engine, `${name} must name the host that rendered`).toBe("node-web-audio-api");
  });
});
describe("get_pitch_report's source half has two hosts", () => {
  it("declares headless, and says what it buys without quoting the render divergence", () => {
    const tool = toolNamed("get_pitch_report");
    expect(tool.inputSchema.headless, "the parameter has to exist for the flag to be reachable").toBeDefined();
    const described = tool.inputSchema.headless?.description ?? "";
    expect(described).toContain("Node Web Audio host");
    expect(described, "never falls back, like every other entry").toContain("never falls back");
    expect(described, "no audio is rendered here, so the sound gap is not this tool's business").toContain("no audio is rendered on this path");
    expect(described, "the render tools' parity numbers would be a claim about the wrong thing").not.toContain("1.612 LU");
    expect(tool.description).toContain("headless");
  });
  it("resolves on the Node host when asked, with the browser forbidden", async () => {
    mockBehavior.mode = "payload";
    const reply = (await toolNamed("get_pitch_report").handler({ midi: [60], assetId: "vsco2ce:ViolinEnsSusVib", headless: true })) as Record<string, unknown>;
    expect(headlessCalls, "the Node host must have been reached").toHaveLength(1);
    expect(headlessCalls[0]?.headless).toBe(true);
    expect(headlessCalls[0]?.resolveOnly, "this path must not pay for a render").toBe(true);
    expect(reply.engine).toBe("node-web-audio-api");
    const notes = reply.notes as Array<Record<string, unknown>>;
    const source = notes[0]?.source as Record<string, unknown>;
    expect(source?.samplePath).toBe("Strings/Violin Section/susVib/VlnEns_susVib_B2_v2.wav");
    expect(source?.rootKey).toBe(59);
  });
  it("leaves a call with no flag on the page, and reports that per note rather than hiding the arithmetic", async () => {
    const reply = (await toolNamed("get_pitch_report").handler({ midi: [60], assetId: "vsco2ce:ViolinEnsSusVib" })) as Record<string, unknown>;
    expect(headlessCalls, "the default must not touch the Node host").toHaveLength(0);
    expect(reply.engine, "nothing resolved, so there is no host to name").toBeUndefined();
    const problems = (reply.sourceProblems as string[]) ?? [];
    expect(problems.join("\n")).toContain("GROOVE_MCP_NO_BROWSER");
    expect((reply.notes as Array<Record<string, unknown>>)[0]?.frequencyHz).toBeCloseTo(261.625565, 4);
  });
  it("runs no engine at all without an assetId, so there is no engine to report", async () => {
    const reply = (await toolNamed("get_pitch_report").handler({ midi: [69] })) as Record<string, unknown>;
    expect(headlessCalls).toHaveLength(0);
    expect(reply.engine).toBeUndefined();
    expect(reply.sourceProblems).toBeUndefined();
    expect((reply.notes as Array<Record<string, unknown>>)[0]?.frequencyHz).toBeCloseTo(440, 6);
  });
});
