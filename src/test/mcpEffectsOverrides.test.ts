import { describe, it, expect, beforeEach } from "vitest";
import { createMcpArrangement, effectsOverridesForRender, getMcpArrangement, setMcpEffectsOverrides, summariseArrangement } from "../../mcp/arrangement";
import { EFFECTS_LIMITS } from "../data/effectsOverrides";
const effectsOf = (arrangementId: string) =>
  summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).effects;
let id: string;
beforeEach(() => {
  id = createMcpArrangement({ template: "empty" } as never).arrangementId;
});
describe("set_arrangement_effects", () => {
  it("⭐ changes only what the patch names, so a reverb request cannot reset the delay", () => {
    setMcpEffectsOverrides(id, { delay: { feedback: 0.4 } });
    setMcpEffectsOverrides(id, { reverb: { decaySec: 5 } });
    const after = effectsOf(id);
    expect(after.reverb!.decaySec, "what was asked for").toBe(5);
    expect(after.delay!.feedback, "and what was not asked for survives the later patch").toBe(0.4);
    const other = createMcpArrangement({ template: "empty" } as never).arrangementId;
    expect(effectsOf(other)).toEqual({});
  });
  it("⭐ clamps what arrives over the wire, including a feedback that would never decay", () => {
    setMcpEffectsOverrides(id, { delay: { feedback: 99, timeSeconds: -4 }, reverb: { damping: 12 } });
    const stored = effectsOf(id);
    expect(stored.delay!.feedback).toBe(EFFECTS_LIMITS.feedback.max);
    expect(stored.delay!.timeSeconds).toBe(EFFECTS_LIMITS.timeSeconds.min);
    expect(stored.reverb!.damping).toBe(EFFECTS_LIMITS.damping.max);
    setMcpEffectsOverrides(id, { reverb: { nonsense: 1 } as never });
    expect(effectsOf(id).reverb, "an unknown key never becomes a stored field").toBeUndefined();
  });
  it("⭐ reports the patch in the summary, and the render path reads the same value", () => {
    const result = setMcpEffectsOverrides(id, { reverb: { preDelayMs: 30 } });
    expect(result.summary.effects.reverb!.preDelayMs).toBe(30);
    expect(result.problems).toEqual([]);
    expect(effectsOverridesForRender(id)).toEqual(result.summary.effects);
  });
  it("refuses an arrangement that does not exist rather than inventing one", () => {
    expect(() => setMcpEffectsOverrides("nope", { reverb: { decaySec: 3 } })).toThrow(/no arrangement "nope"/);
  });
});
describe("the master effect rack follows the arrangement", () => {
  it("⭐ stores a partial rack patch and reports it in the summary", () => {
    const result = setMcpEffectsOverrides(id, { rack: { saturationEnabled: true, saturationDrive: 4 } });
    expect(result.summary.effects.rack?.saturationEnabled).toBe(true);
    expect(result.summary.effects.rack?.filterEnabled, "an unnamed stage is not restated").toBeUndefined();
  });
  it("⭐ reaches the render path, which is the whole point of storing it per arrangement", () => {
    setMcpEffectsOverrides(id, { rack: { bitcrusherEnabled: true, bitDepth: 6 } });
    const carried = effectsOverridesForRender(id);
    expect(carried.rack?.bitcrusherEnabled).toBe(true);
    expect(carried.rack?.bitDepth).toBe(6);
  });
  it("clamps rack fields that arrive over the wire", () => {
    setMcpEffectsOverrides(id, { rack: { bitDepth: 999, filterQ: 0 } });
    const stored = effectsOverridesForRender(id).rack!;
    expect(stored.bitDepth).toBe(EFFECTS_LIMITS.bitDepth.max);
    expect(stored.filterQ).toBe(EFFECTS_LIMITS.filterQ.min);
  });
});
