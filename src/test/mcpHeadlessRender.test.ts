import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { HEADLESS_PACKAGE } from "../../mcp/render/headless";
import { renderAudio, renderStems } from "../../mcp/render/worker";
import { createRenderProgress } from "../../mcp/render/progress";
import { TOOLS } from "../../mcp/registry";
import { addMcpNote, addMcpTrack, clearMcpArrangements, createMcpArrangement } from "../../mcp/arrangement";
import { findGenre } from "../../mcp/library";
import type { SequencerPattern } from "../types/genre";
const headlessInstalled = ((): boolean => {
  try {
    createRequire(import.meta.url)(HEADLESS_PACKAGE);
    return true;
  } catch {
    return false;
  }
})();
if (!headlessInstalled) {
  console.warn(
    "SKIP  the headless render criterion is skipped: `node-web-audio-api` is not installed.\n" +
      "   install it to run it:  npm i -D node-web-audio-api\n" +
      "   (deliberately not a declared dependency yet — see docs/HEADLESS_CORE_PLAN.md)"
  );
}
const STEPS = 16;
const pattern: SequencerPattern = {
  genre_id: "chicago-house",
  bpm: 120,
  swing: 0,
  scale: "C minor",
  totalSteps: STEPS,
  tracks: [
    {
      track_id: "kick",
      name: "Kick",
      instrument: "drum",
      steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      velocity: new Array(STEPS).fill(110),
      pitch: new Array(STEPS).fill(0),
      gate: new Array(STEPS).fill(0.8),
      volume: 0.9,
      pan: 0,
      mute: false,
      solo: false,
    },
    {
      track_id: "bass",
      name: "Bass",
      instrument: "bass",
      steps: [1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0],
      velocity: new Array(STEPS).fill(95),
      pitch: [36, 36, 36, 36, 38, 38, 38, 38, 36, 36, 36, 36, 41, 41, 41, 41],
      gate: new Array(STEPS).fill(0.7),
      volume: 0.85,
      pan: 0,
      mute: false,
      solo: false,
    },
    {
      track_id: "chords",
      name: "Chords",
      instrument: "warm_pad",
      steps: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
      velocity: new Array(STEPS).fill(90),
      pitch: [60, 60, 60, 60, 62, 62, 62, 62, 64, 64, 64, 64, 67, 67, 67, 67],
      gate: new Array(STEPS).fill(0.9),
      volume: 0.8,
      pan: 0,
      mute: false,
      solo: false,
    },
  ],
};
describe.skipIf(!headlessInstalled)("render_arrangement on the Node Web Audio host", () => {
  let out = "";
  beforeEach(() => {
    out = mkdtempSync(path.join(os.tmpdir(), "groove-headless-"));
  });
  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
    delete process.env.GROOVE_MCP_NO_BROWSER;
    delete process.env.GROOVE_MCP_OUT;
  });
  it("writes a real WAV with the browser forbidden, and names the engine that produced it", async () => {
    process.env.GROOVE_MCP_NO_BROWSER = "1";
    process.env.GROOVE_MCP_OUT = out;
    const result = await renderAudio(pattern, { format: "wav", bars: 1, sampleRate: 8000, channels: 1, headless: true, genreId: "headless-probe" });
    expect(result.engine).toBe("node-web-audio-api");
    expect(statSync(result.path).size).toBeGreaterThan(1000);
    expect(readFileSync(result.path).toString("ascii", 0, 4)).toBe("RIFF");
    expect(result.sampleRate).toBe(8000);
    expect(result.channels).toBe(1);
    expect(result.durationSec).toBeGreaterThan(0.5);
    expect(Number.isFinite(result.truePeakDb), "silence has no true peak").toBe(true);
    expect(Number.isFinite(result.integratedLufs), "silence has no loudness").toBe(true);
    expect(result.truePeakDb).toBeGreaterThan(-40);
  }, 180_000);
});
describe.skipIf(!headlessInstalled)("render_arrangement on the Node Web Audio host", () => {
  let out = "";
  beforeEach(() => {
    clearMcpArrangements();
    out = mkdtempSync(path.join(os.tmpdir(), "groove-headless-song-"));
    process.env.GROOVE_MCP_NO_BROWSER = "1";
    process.env.GROOVE_MCP_OUT = out;
  });
  afterEach(() => {
    clearMcpArrangements();
    rmSync(out, { recursive: true, force: true });
    delete process.env.GROOVE_MCP_NO_BROWSER;
    delete process.env.GROOVE_MCP_OUT;
  });
  it("bounces an arrangement with the browser forbidden, and names the engine in the tool's own reply", async () => {
    const { arrangementId } = createMcpArrangement({ genreId: "chicago-house", songId: "headless-probe" });
    const tool = TOOLS.find((candidate) => candidate.name === "render_arrangement");
    expect(tool, "render_arrangement is not declared").toBeTruthy();
    const reply = (await tool!.handler({ arrangementId, sampleRate: 8000, channels: 1, headless: true })) as Record<string, unknown>;
    expect(reply.engine).toBe("node-web-audio-api");
    expect(reply.arrangementId).toBe(arrangementId);
    expect(statSync(String(reply.path)).size).toBeGreaterThan(1000);
    expect(readFileSync(String(reply.path)).toString("ascii", 0, 4)).toBe("RIFF");
    expect(reply.sampleRate).toBe(8000);
    expect("truePeakDb" in reply).toBe(true);
  }, 180_000);
});
describe.skipIf(!headlessInstalled)("normalize_loudness on the Node Web Audio host", () => {
  let out = "";
  beforeEach(() => {
    clearMcpArrangements();
    out = mkdtempSync(path.join(os.tmpdir(), "groove-headless-normalize-"));
    process.env.GROOVE_MCP_NO_BROWSER = "1";
    process.env.GROOVE_MCP_OUT = out;
  });
  afterEach(() => {
    clearMcpArrangements();
    rmSync(out, { recursive: true, force: true });
    delete process.env.GROOVE_MCP_NO_BROWSER;
    delete process.env.GROOVE_MCP_OUT;
  });
  it("measures and renders on the Node host, and says so in the reply", async () => {
const { arrangementId } = createMcpArrangement({ genreId: "chicago-house", songId: "loudness-probe" });
    const tool = TOOLS.find((candidate) => candidate.name === "normalize_loudness");
    expect(tool, "normalize_loudness is not declared").toBeTruthy();
    const reply = (await tool!.handler({ arrangementId, targetLufs: -14, passes: 1, sampleRate: 8000, channels: 1, headless: true })) as Record<string, unknown>;
    expect(reply.engine, "the loudness loop must name the host every pass used").toBe("node-web-audio-api");
    const before = reply.before as Record<string, unknown>;
    expect(statSync(String(before.path)).size).toBeGreaterThan(1000);
    expect(readFileSync(String(before.path)).toString("ascii", 0, 4)).toBe("RIFF");
    expect(Number(before.integratedLufs), "a real reading, not a placeholder").toBeLessThan(0);
    expect("truePeakDb" in before).toBe(true);
    expect(reply.passes).toBe(1);
    const after = reply.after as Record<string, unknown>;
    expect("peakHeadroom" in reply, "the reply must state the peak headroom").toBe(true);
    if (reply.peakHeadroom === null) {
      expect(Number.isFinite(Number(after.truePeakDb)), "null is only honest when the peak is not a number").toBe(false);
    } else {
      expect(Number(reply.peakHeadroom)).toBeCloseTo(Number(reply.truePeakCeilingDb) - Number(after.truePeakDb), 3);
    }
  }, 180_000);
});
describe.skipIf(!headlessInstalled)("render_instrument_note on the Node Web Audio host", () => {
  let out = "";
  beforeEach(() => {
    out = mkdtempSync(path.join(os.tmpdir(), "groove-headless-note-"));
    process.env.GROOVE_MCP_NO_BROWSER = "1";
    process.env.GROOVE_MCP_OUT = out;
  });
  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
    delete process.env.GROOVE_MCP_NO_BROWSER;
    delete process.env.GROOVE_MCP_OUT;
  });
  it("resolves and renders one note with the browser forbidden, through the same loader", async (context) => {
    const tool = TOOLS.find((candidate) => candidate.name === "render_instrument_note");
    expect(tool, "render_instrument_note is not declared").toBeTruthy();
    let reply: Record<string, unknown>;
    try {
      reply = (await tool!.handler({ assetId: "vsco2ce:ViolinEnsSusVib", midi: 60, seconds: 0.5, sampleRate: 8000, headless: true })) as Record<string, unknown>;
    } catch (error) {
      if (/fetch|network|ENOTFOUND|ECONNREFUSED|HTTP \d|neither address/i.test((error as Error).message)) {
        console.warn(`SKIP  render_instrument_note real render: sample mirror unreachable — ${(error as Error).message}`);
        context.skip();
        return;
      }
      throw error;
    }
    expect(reply.engine).toBe("node-web-audio-api");
    expect(reply.assetId).toBe("vsco2ce:ViolinEnsSusVib");
    const resolved = reply.resolved as Record<string, unknown>;
    expect(String(resolved.samplePath), "the same sample the browser path resolves to").toContain("VlnEns_susVib_B2_v2.wav");
    expect(Number(resolved.rootKey)).toBe(59);
    expect(Number(resolved.ratio)).toBeCloseTo(1.0594630943592953, 10);
    expect(statSync(String(reply.path)).size).toBeGreaterThan(1000);
    expect(readFileSync(String(reply.path)).toString("ascii", 0, 4)).toBe("RIFF");
    expect(reply.silent).toBe(false);
  }, 180_000);
});
describe.skipIf(!headlessInstalled)("get_pitch_report's source half on the Node Web Audio host", () => {
  let out = "";
  beforeEach(() => {
    out = mkdtempSync(path.join(os.tmpdir(), "groove-headless-pitch-"));
    process.env.GROOVE_MCP_NO_BROWSER = "1";
    process.env.GROOVE_MCP_OUT = out;
  });
  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
    delete process.env.GROOVE_MCP_NO_BROWSER;
    delete process.env.GROOVE_MCP_OUT;
  });
  it("resolves the source on the Node host with the browser forbidden, and renders nothing", async (context) => {
    const tool = TOOLS.find((candidate) => candidate.name === "get_pitch_report");
    expect(tool, "get_pitch_report is not declared").toBeTruthy();
    const reply = (await tool!.handler({ midi: [60], assetId: "vsco2ce:ViolinEnsSusVib", headless: true })) as Record<string, unknown>;
    const problems = (reply.sourceProblems as string[] | undefined) ?? [];
    if (problems.some((problem) => /fetch|network|ENOTFOUND|ECONNREFUSED|HTTP \d|neither address/i.test(problem))) {
      console.warn(`SKIP  get_pitch_report real resolution: sample mirror unreachable — ${problems.join(" | ")}`);
      context.skip();
      return;
    }
    expect(problems, "the mirror answered, so nothing should have failed").toHaveLength(0);
    expect(reply.engine).toBe("node-web-audio-api");
    const notes = reply.notes as Array<Record<string, unknown>>;
    const source = notes[0]?.source as Record<string, unknown>;
    expect(String(source?.samplePath)).toContain("VlnEns_susVib_B2_v2.wav");
    expect(Number(source?.rootKey)).toBe(59);
    expect(Number(notes[0]?.frequencyHz)).toBeCloseTo(261.625565, 4);
  }, 180_000);
});
describe.skipIf(!headlessInstalled)("render_arrangement_stems on the Node Web Audio host", () => {
  let out = "";
  beforeEach(() => {
    clearMcpArrangements();
    out = mkdtempSync(path.join(os.tmpdir(), "groove-headless-stems-"));
    process.env.GROOVE_MCP_NO_BROWSER = "1";
    process.env.GROOVE_MCP_OUT = out;
  });
  afterEach(() => {
    clearMcpArrangements();
    rmSync(out, { recursive: true, force: true });
    delete process.env.GROOVE_MCP_NO_BROWSER;
    delete process.env.GROOVE_MCP_OUT;
  });
  it("writes one file per track on the Node host, each measured from its own buffer", async () => {
    const { arrangementId, tracks } = createMcpArrangement({ blankKind: "drumkit", songId: "stem-probe" });
    addMcpNote(arrangementId, { trackId: tracks[0]!.id, pitch: 36, startBeats: 0, lengthBeats: 0.5, velocity: 110 });
    const second = addMcpTrack(arrangementId, tracks[0]!.kind, "Second");
    const secondId = second.summary.tracks[second.summary.tracks.length - 1]!.id;
    addMcpNote(arrangementId, { trackId: secondId, pitch: 38, startBeats: 1, lengthBeats: 0.5, velocity: 90 });
    const tool = TOOLS.find((candidate) => candidate.name === "render_arrangement_stems");
    expect(tool, "render_arrangement_stems is not declared").toBeTruthy();
    const reply = (await tool!.handler({ arrangementId, sampleRate: 8000, channels: 1, headless: true })) as Record<string, unknown>;
    expect(reply.engine).toBe("node-web-audio-api");
    const stems = reply.stems as Array<Record<string, unknown>>;
    expect(stems, "one file per track, not one for the mix").toHaveLength(2);
    for (const stem of stems) {
      expect(statSync(String(stem.path)).size).toBeGreaterThan(1000);
      expect(readFileSync(String(stem.path)).toString("ascii", 0, 4)).toBe("RIFF");
      expect(Number(stem.durationSec)).toBeGreaterThan(0);
      expect(Number.isFinite(Number(stem.truePeakDb))).toBe(true);
      expect(stem.silent).toBe(false);
    }
  }, 180_000);
});
describe.skipIf(!headlessInstalled)("progress on the Node Web Audio host", () => {
  let out = "";
  beforeEach(() => {
    out = mkdtempSync(path.join(os.tmpdir(), "groove-headless-progress-"));
    process.env.GROOVE_MCP_NO_BROWSER = "1";
    process.env.GROOVE_MCP_OUT = out;
  });
  afterEach(() => {
    rmSync(out, { recursive: true, force: true });
    delete process.env.GROOVE_MCP_NO_BROWSER;
    delete process.env.GROOVE_MCP_OUT;
  });
  it("reports rendered frames at the heartbeat cadence, and renders the same bytes with the channel on", async () => {
    const sent: Array<{ progress: number; total: number | undefined; message: string }> = [];
    const reporter = createRenderProgress("tok-frames", (_token, progress, total, message) => {
      sent.push({ progress, total, message });
    });
    expect(reporter, "a token was sent, so a reporter exists").toBeDefined();
    const base = { format: "wav" as const, bars: 1, sampleRate: 8000, channels: 1 as const, genreId: "headless-progress" };
    const narratedStart = performance.now();
    const narrated = await renderAudio(pattern, { ...base, headless: true, progress: reporter });
    const narratedMs = performance.now() - narratedStart;
    const silentStart = performance.now();
    const silent = await renderAudio(pattern, { ...base, headless: true });
    const silentMs = performance.now() - silentStart;
    expect(sent.length, "a token-carrying headless render must not be silent").toBeGreaterThanOrEqual(2);
    expect(sent[0]?.total, "the cold start does not know the render's length yet").toBeUndefined();
    const framed = sent.filter((entry) => entry.total !== undefined);
    expect(framed.length, "the render must report at least one frame count").toBeGreaterThanOrEqual(1);
    expect(framed.map((entry) => entry.progress)).toEqual([...framed.map((entry) => entry.progress)].sort((a, b) => a - b));
    expect(sent.at(-1)?.progress, "progress ends at the render's own total, in frames").toBe(sent.at(-1)?.total);
    expect(sent.at(-1)?.message).toContain("render finished");
    expect(readFileSync(narrated.path).equals(readFileSync(silent.path)), "the progress channel must not change the audio").toBe(true);
    console.log(
      `headless progress cost (1 bar, 8 kHz mono): with channel ${narratedMs.toFixed(0)} ms, without ${silentMs.toFixed(0)} ms`
    );
  }, 180_000);
  it("counts every stem's frames on one upward stream, with the track named", async () => {
    const sent: Array<{ progress: number; total: number | undefined; message: string }> = [];
    const reporter = createRenderProgress("tok-stems", (_token, progress, total, message) => sent.push({ progress, total, message }));
    const result = await renderStems(pattern, { format: "wav", bars: 1, sampleRate: 8000, channels: 1, genreId: "headless-progress", headless: true, progress: reporter });
    expect(result.engine).toBe("node-web-audio-api");
    expect(result.stems.length).toBe(pattern.tracks.length);
    expect(sent.length, "every stem has to speak").toBeGreaterThanOrEqual(pattern.tracks.length);
    expect(sent.map((entry) => entry.progress)).toEqual([...sent.map((entry) => entry.progress)].sort((a, b) => a - b));
    const tracks = new Set(sent.map((entry) => /track (\d+)\/(\d+)/.exec(entry.message)?.[1]).filter(Boolean));
    expect(tracks.size, "each stem is named").toBe(pattern.tracks.length);
    expect(sent.at(-1)?.message).toContain(`track ${pattern.tracks.length}/${pattern.tracks.length}`);
    expect(sent.every((entry) => entry.total === undefined || entry.total < 1_000_000), "frames, not budget milliseconds").toBe(true);
  }, 180_000);
});
