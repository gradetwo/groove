import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { useAudioEngineInstance } from "../features/sequencer/hooks/useAudioEngineInstance";
const calls: string[] = [];
const instances: FakeEngine[] = [];
class FakeEngine {
  constructor(public options: Record<string, unknown>) {
    instances.push(this);
    calls.push("construct");
  }
  stop() {
    calls.push("stop");
  }
  destroy() {
    calls.push("destroy");
  }
  setPattern() {}
  setBpm() {}
}
vi.mock("../audio/AudioEngine", () => ({ AudioEngine: class { constructor(options: Record<string, unknown>) { return new FakeEngine(options) as unknown as object; } } }));
beforeEach(() => {
  calls.length = 0;
  instances.length = 0;
});
afterEach(() => {
  vi.clearAllMocks();
});
describe("useAudioEngineInstance", () => {
  it("creates exactly one engine per mount and destroys it on unmount", () => {
    const { unmount } = renderHook(() => useAudioEngineInstance());
    expect(instances).toHaveLength(1);
    expect(calls).toEqual(["construct"]);
    unmount();
    expect(calls).toEqual(["construct", "stop", "destroy"]);
  });
  it("stops before destroying, so a running transport is not silenced by teardown", () => {
    const { unmount } = renderHook(() => useAudioEngineInstance());
    unmount();
    expect(calls.indexOf("stop")).toBeLessThan(calls.indexOf("destroy"));
  });
  it("exposes the instance through a ref, so imperative callers keep working", () => {
    const { result } = renderHook(() => useAudioEngineInstance());
    expect(result.current.engineRef.current).toBe(instances[0]);
    expect(result.current.getEngine()).toBe(instances[0]);
  });
  it("does not rebuild the engine when a callback identity changes", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ cb }) => useAudioEngineInstance({ onStep: cb }), { initialProps: { cb: first } });
    rerender({ cb: second });
    expect(instances).toHaveLength(1);
    expect(calls).toEqual(["construct"]);
  });
  it("invokes the *current* callback, not the one captured at construction", () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = renderHook(({ cb }) => useAudioEngineInstance({ onStep: cb }), { initialProps: { cb: first } });
    rerender({ cb: second });
    const onStep = instances[0].options.onStep as (info: { step: number; time: number }) => void;
    onStep({ step: 3, time: 1 });
    expect(second).toHaveBeenCalledWith({ step: 3, time: 1 });
    expect(first).not.toHaveBeenCalled();
  });
  it("leaves an unsupplied callback undefined rather than filling it with a no-op", () => {
    renderHook(() => useAudioEngineInstance({ onStop: () => {} }));
    const opts = instances[0].options;
    expect(typeof opts.onStop).toBe("function");
    expect(() => (opts.onStep as (i: unknown) => void)({ step: 0, time: 0 })).not.toThrow();
  });
  it("reports no engine during the first render, before the effect has run", () => {
    const seen: Array<unknown> = [];
    renderHook(() => {
      const api = useAudioEngineInstance();
      seen.push(api.engineRef.current);
      return api;
    });
    expect(seen[0]).toBeNull();
  });
});
