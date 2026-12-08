import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeOfflineAudioContext, installFakeOfflineAudioContext } from "./helpers/fakeAudio";
describe("the limiter's fallback warning", () => {
  let restore: (() => void) | null = null;
  const originalWorkletNode = (globalThis as Record<string, unknown>).AudioWorkletNode;
  afterEach(() => {
    restore?.();
    restore = null;
    if (originalWorkletNode === undefined) delete (globalThis as Record<string, unknown>).AudioWorkletNode;
    else (globalThis as Record<string, unknown>).AudioWorkletNode = originalWorkletNode;
    FakeOfflineAudioContext.workletsAvailable = true;
    vi.restoreAllMocks();
    vi.resetModules();
  });
  const warningsFrom = async (build: (create: typeof import("../audio/MasterLimiter").createMasterLimiter) => void) => {
    vi.resetModules();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { createMasterLimiter } = await import("../audio/MasterLimiter");
    build(createMasterLimiter);
    return warn.mock.calls.flat().map(String).join(" | ");
  };
  const context = () => new FakeOfflineAudioContext(2, 128, 44100) as unknown as BaseAudioContext;
  it("⭐ stays quiet when a worklet is available, because the compressor is only a placeholder", async () => {
    restore = installFakeOfflineAudioContext();
    FakeOfflineAudioContext.workletsAvailable = true;
    (globalThis as Record<string, unknown>).AudioWorkletNode = class {};
    const said = await warningsFrom((create) => {
      create(context());
    });
    expect(said).not.toContain("AudioWorklet unavailable");
    expect(said).not.toContain("degraded");
  });
  it("warns when there is no worklet at all, because then the compressor really is the ceiling", async () => {
    restore = installFakeOfflineAudioContext();
    delete (globalThis as Record<string, unknown>).AudioWorkletNode;
    FakeOfflineAudioContext.workletsAvailable = false;
    const said = await warningsFrom((create) => {
      create(context());
    });
    expect(said).toContain("AudioWorklet unavailable");
    expect(said).toContain("degraded");
  });
});
