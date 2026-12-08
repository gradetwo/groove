import { setGs1OfflineCapability } from "../audio/gs1/gs1OfflineCapability";
import { afterEach, describe, it, expect, vi } from "vitest";
import { GS1_PATCH_GAIN_MAX, GS1_PATCHES, GS1_TEXTURE_ROUTING, resolveGs1Patch, routingForRole } from "../data/gs1Patches";
import { gs1PatchFor, patchNeedsSample } from "../audio/gs1/gs1Tracks";
setGs1OfflineCapability("usable");
import { Param } from "../../vendor/gs1/src/audio/params";
import { TEXTURE_SAMPLE_ROOT, TEXTURE_SAMPLE_SECONDS, generateTextureSample } from "../audio/gs1/textureSample";
describe("P2.5 · sample-based texture", () => {
  it("routes every texture instrument to a sample patch, surface noise included", () => {
    expect(routingForRole("texture")).toBe(GS1_TEXTURE_ROUTING);
    expect(Object.keys(GS1_TEXTURE_ROUTING).length).toBeGreaterThan(1);
    for (const instrument of Object.keys(GS1_TEXTURE_ROUTING)) {
      const resolved = resolveGs1Patch("texture", instrument);
      const expected = instrument === "vinyl_crackle" || instrument === "tape_hiss" ? "sampleSurface" : "sampleTexture";
      expect(resolved?.patch, instrument).toBe(expected);
    }
    expect(gs1PatchFor("fx", "vinyl_crackle")?.patch).toBe("sampleSurface");
  });
  it("puts the patches in the core's sample mode, at the root the generator says", () => {
    for (const name of ["sampleTexture", "sampleSurface"] as const) {
      const patch = GS1_PATCHES[name];
      expect(patch[Param.OSC1_WAVE], name).toBe(9);
      expect(patch[Param.SMP_ROOT], name).toBe(TEXTURE_SAMPLE_ROOT);
      expect(patch[Param.SMP_MODE], name).toBe(0);
      expect(patch[Param.PATCH_GAIN] ?? 1, name).toBeLessThanOrEqual(GS1_PATCH_GAIN_MAX);
    }
    const patch = GS1_PATCHES.sampleTexture;
    expect(patch[Param.OSC1_WAVE]).toBe(9);
    expect(patch[Param.SMP_ROOT]).toBe(TEXTURE_SAMPLE_ROOT);
    expect(patch[Param.SMP_MODE]).toBe(0);
    expect(patch[Param.PATCH_GAIN] ?? 1).toBeLessThanOrEqual(GS1_PATCH_GAIN_MAX);
  });
  it("generates a deterministic one-shot that starts loud and ends silent", () => {
    const a = generateTextureSample(44100);
    const b = generateTextureSample(44100);
    expect(a.length).toBe(Math.round(TEXTURE_SAMPLE_SECONDS * 44100));
    expect(a.length).toBe(b.length);
    for (let i = 0; i < a.length; i += 97) expect(a[i]).toBe(b[i]);
    const head = (() => {
      let peak = 0;
      for (let i = 0; i < a.length / 10; i += 1) peak = Math.max(peak, Math.abs(a[i]));
      return peak;
    })();
    const tail = (() => {
      let peak = 0;
      for (let i = Math.floor(a.length * 0.9); i < a.length; i += 1) peak = Math.max(peak, Math.abs(a[i]));
      return peak;
    })();
    let overall = 0;
    for (let i = 0; i < a.length; i += 1) overall = Math.max(overall, Math.abs(a[i]));
    expect(overall, "normalised to a known peak so the patch's gain means something").toBeCloseTo(0.9, 1);
    expect(head).toBeGreaterThan(tail * 4);
    expect(Math.abs(a[a.length - 1])).toBeLessThan(0.01);
  });
  it("honours the sample rate it is given, so playback pitch does not depend on render settings", () => {
    expect(generateTextureSample(22050).length).toBe(Math.round(TEXTURE_SAMPLE_SECONDS * 22050));
    expect(generateTextureSample(Number.NaN).length).toBe(Math.round(TEXTURE_SAMPLE_SECONDS * 44100));
  });
});
describe("P2.5 · the loader", () => {
  it("knows which patches need a recording", () => {
    expect(patchNeedsSample("sampleTexture")).toBe(true);
    for (const name of Object.keys(GS1_PATCHES) as Array<keyof typeof GS1_PATCHES>) {
      if (name === "sampleTexture") continue;
      expect(patchNeedsSample(name), name).toBe(false);
    }
  });
  it("routes a texture instrument through whatever lane declares it", () => {
    expect(gs1PatchFor("fx", "vinyl_texture")?.patch).toBe("sampleTexture");
    expect(gs1PatchFor("fx", "noise_sweep")).toBeNull();
    expect(gs1PatchFor("chords", "warm_pad")?.patch).toBe("warmPad");
  });
});
import { installFakeOfflineAudioContext } from "./helpers/fakeAudio";
import { setGs1RoutingEnabled } from "../audio/gs1/gs1Tracks";
const mocks = vi.hoisted(() => ({ createGs1Host: vi.fn() }));
vi.mock("../audio/gs1/Gs1Host", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../audio/gs1/Gs1Host")>();
  return { ...actual, createGs1Host: mocks.createGs1Host };
});
describe("P2.5 · a texture lane renders through GS-1", () => {
  afterEach(() => {
    setGs1RoutingEnabled(true);
    mocks.createGs1Host.mockReset();
  });
  it("builds a host for the texture lane, imports the recording, and plays the notes there", async () => {
    const { renderPatternOffline } = await import("../audio/WavExporter");
    const restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    const hosts: Array<{
      setPatch: ReturnType<typeof vi.fn>;
      setModRoute: () => undefined,
      importSample: ReturnType<typeof vi.fn>;
      noteOnAt: ReturnType<typeof vi.fn>;
      setTuningNote: ReturnType<typeof vi.fn>;
      noteOffAt: ReturnType<typeof vi.fn>;
      output: { connect: () => void };
      ready: Promise<{ abi: number; variant: string }>;
      scheduledNoteLatencyFrames: number;
      dispose: () => void;
    }> = [];
    mocks.createGs1Host.mockImplementation(async () => {
      const host = {
        ready: Promise.resolve({ abi: 9, variant: "simd" }),
        scheduledNoteLatencyFrames: 128,
        output: { connect: () => undefined },
        setPatch: vi.fn(),
        setModRoute: () => undefined,
        importSample: vi.fn().mockResolvedValue({ has: true, code: 0 }),
        clearSample: vi.fn().mockResolvedValue({ has: false, code: 0 }),
        noteOnAt: vi.fn(),
        noteOffAt: vi.fn(),
        setTuningNote: vi.fn(),
        allNotesOff: vi.fn(),
        dispose: vi.fn(),
      };
      hosts.push(host);
      return host;
    });
    const pattern = {
      genre_id: "chicago-house",
      bpm: 124,
      swing: 0,
      scale: "C minor",
      totalSteps: 16,
      tracks: [
        { name: "Texture", track_id: "fx", instrument: "vinyl_texture", steps: [1, ...Array(15).fill(0)], velocity: [90, ...Array(15).fill(0)], probability: Array(16).fill(100) },
      ],
    } as never;
    await renderPatternOffline(pattern, { bars: 1, sampleRate: 44100 });
    restore();
    expect(hosts.length, "one host for the texture lane").toBe(1);
    const host = hosts[0];
    expect(host.setPatch).toHaveBeenCalledTimes(1);
    expect(host.importSample).toHaveBeenCalledTimes(1);
    expect(host.importSample.mock.calls[0][1]).toBe(44100);
    expect((host.importSample.mock.calls[0][0] as Float32Array).length).toBeGreaterThan(1000);
    expect(host.noteOnAt).toHaveBeenCalled();
    expect(
      host.noteOnAt.mock.calls.some((call) => typeof call[4] === "number"),
      "the per-note nudge travels with the note itself (the worklet applies it at that note's frame)"
    ).toBe(true);
  });
});
describe("P2.5 · the texture lane does not double", () => {
  it("keeps the native synth out of a GS-1 texture track", async () => {
    const { renderPatternOffline } = await import("../audio/WavExporter");
    const restore = installFakeOfflineAudioContext();
    setGs1RoutingEnabled(true);
    mocks.createGs1Host.mockImplementation(async () => ({
      ready: Promise.resolve({ abi: 9, variant: "simd" }),
      scheduledNoteLatencyFrames: 128,
      output: { connect: () => undefined },
      setPatch: vi.fn(),
      setModRoute: () => undefined,
      importSample: vi.fn().mockResolvedValue({ has: true, code: 0 }),
      clearSample: vi.fn().mockResolvedValue({ has: false, code: 0 }),
      noteOnAt: vi.fn(),
      noteOffAt: vi.fn(),
      setTuningNote: vi.fn(),
      allNotesOff: vi.fn(),
      dispose: vi.fn(),
    }));
    try {
      const pattern = {
        genre_id: "chillwave",
        bpm: 110,
        swing: 0,
        scale: "A minor",
        totalSteps: 16,
        tracks: [
          { name: "Texture", track_id: "fx", instrument: "vocal_chop", steps: [1, ...Array(15).fill(0)], velocity: [95, ...Array(15).fill(0)], probability: Array(16).fill(100) },
        ],
      } as never;
      await renderPatternOffline(pattern, { bars: 1, sampleRate: 44100 });
      const ctx = (await import("./helpers/fakeAudio")).FakeOfflineAudioContext.lastInstance!;
      expect(ctx.createdOscillators.length).toBe(0);
    } finally {
      restore();
      setGs1RoutingEnabled(true);
    }
  });
});
