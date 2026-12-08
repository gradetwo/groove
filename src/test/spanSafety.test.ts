import { describe, expect, it } from "vitest";
import { spanSafety } from "../../mcp/render/spanHosts";
describe("span safety", () => {
  it("⭐ refuses a lane that has a sample and no notes, and names the lane", () => {
    const verdict = spanSafety({ tracks: [{ track_id: "audio", assetId: "virtuosity-drums-basic" }], notes: {} } as never);
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toMatch(/sampler|audio|asset/);
  });
  it("accepts a synth-only pattern, which is the case proved sample-identical", () => {
    expect(spanSafety({ tracks: [{ track_id: "lead", role: "lead" }], notes: { lead: [{ step: 0 }] } } as never).ok).toBe(true);
    expect(spanSafety({ tracks: [], notes: {} } as never).ok).toBe(true);
    expect(spanSafety({ tracks: [{ track_id: "audio", assetId: "salamander-grand" }], notes: { audio: [{ step: 0 }] } } as never).ok).toBe(false);
  });
});
