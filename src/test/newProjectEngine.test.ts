import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, renderHook } from "@testing-library/react";
import React from "react";
import { getActiveAudioEngine, setActiveAudioEngine } from "../audio/activeEngine";
import { NewProjectView, useNewProjectEngine } from "../views/NewProjectView";
let handedPlayer: unknown = "not rendered";
vi.mock("../components/arrangement/ArrangementViewV2", () => ({
  ArrangementViewV2: (props: { player?: unknown }) => {
    handedPlayer = props.player;
    return null;
  },
}));
const calls: string[] = [];
class FakeEngine {
  constructor() {
    calls.push("construct");
  }
  primeAudioContext() {
    calls.push("prime");
    return "suspended" as const;
  }
  stop() {
    calls.push("stop");
  }
  destroy() {
    calls.push("destroy");
  }
}
vi.mock("../audio/AudioEngine", () => ({ AudioEngine: class { constructor() { return new FakeEngine() as unknown as object; } } }));
beforeEach(() => {
  calls.length = 0;
  setActiveAudioEngine(null);
});
afterEach(() => {
  vi.clearAllMocks();
});
describe("useNewProjectEngine", () => {
  it("registers the engine for the entry gate and primes it, since the gate's tap may already have happened", () => {
    renderHook(() => useNewProjectEngine());
    expect(getActiveAudioEngine()).toBeInstanceOf(FakeEngine);
    expect(calls).toEqual(["construct", "prime"]);
  });
  it("returns the engine, so the player is built from something rather than undefined", () => {
    const { result } = renderHook(() => useNewProjectEngine());
    expect(result.current.engine).toBeInstanceOf(FakeEngine);
  });
  it("clears the slot and releases the engine on unmount", () => {
    const { unmount } = renderHook(() => useNewProjectEngine());
    unmount();
    expect(getActiveAudioEngine()).toBeNull();
    expect(calls).toEqual(["construct", "prime", "stop", "destroy"]);
  });
  it("does not clear a slot another engine took over, because leaving a route must not unregister its replacement", () => {
    const { unmount } = renderHook(() => useNewProjectEngine());
    const replacement = new FakeEngine();
    setActiveAudioEngine(replacement as never);
    unmount();
    expect(getActiveAudioEngine()).toBe(replacement);
  });
});
describe("NewProjectView", () => {
  it("hands the arrangement a player, so the button no longer reports the engine as missing", () => {
    handedPlayer = "not rendered";
    render(React.createElement(NewProjectView, { capture: async () => ({ ok: false, refusal: "unsupported", summary: "test" }) as never }));
    expect(handedPlayer).toBeDefined();
  });
});
