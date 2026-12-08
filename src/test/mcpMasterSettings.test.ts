import { describe, it, expect, beforeEach } from "vitest";
import { createMcpArrangement, getMcpArrangement, masterSettingsForRender, setMcpMasterSettings, summariseArrangement } from "../../mcp/arrangement";
import { MASTER_DEFAULTS, MASTER_LIMITS } from "../data/masterSettings";
const masterOf = (arrangementId: string) => summariseArrangement(arrangementId, getMcpArrangement(arrangementId)!).master;
let id: string;
beforeEach(() => {
  id = createMcpArrangement({ template: "empty" } as never).arrangementId;
});
describe("set_arrangement_master", () => {
  it("⭐ changes only what the patch names, so an unmentioned stage is not reset", () => {
    setMcpMasterSettings(id, { limiter: { ceilingDb: -3 } });
    const after = masterOf(id);
    expect(after.limiter.ceilingDb, "what was asked for").toBe(-3);
    expect(after.busComp.thresholdDb, "what was not asked for keeps its value").toBe(MASTER_DEFAULTS.busComp.thresholdDb);
    expect(after.busComp.makeupDb).toBe(MASTER_DEFAULTS.busComp.makeupDb);
    expect(after.width.amount).toBe(MASTER_DEFAULTS.width.amount);
    setMcpMasterSettings(id, { busComp: { ratio: 4 } });
    const twice = masterOf(id);
    expect(twice.busComp.ratio).toBe(4);
    expect(twice.limiter.ceilingDb, "the earlier change survives the later one").toBe(-3);
  });
  it("⭐ clamps what arrives over the wire, so a tool cannot reach past the DSP", () => {
    setMcpMasterSettings(id, { limiter: { ceilingDb: 12 }, busComp: { ratio: 900, thresholdDb: -999 } });
    const stored = masterOf(id);
    expect(stored.limiter.ceilingDb).toBe(MASTER_LIMITS.limiterCeilingDb.max);
    expect(stored.busComp.ratio).toBe(MASTER_LIMITS.busCompRatio.max);
    expect(stored.busComp.thresholdDb).toBe(MASTER_LIMITS.busCompThresholdDb.min);
  });
  it("⭐ reports the block in the summary, so a caller reads what was accepted instead of assuming", () => {
    const result = setMcpMasterSettings(id, { width: { amount: 1.5 } });
    expect(result.summary.master.width.amount).toBe(1.5);
    expect(result.problems).toEqual([]);
    const fresh = summariseArrangement(id, getMcpArrangement(id)!);
    expect(fresh.master).toEqual(result.summary.master);
    const other = createMcpArrangement({ template: "empty" } as never).arrangementId;
    expect(summariseArrangement(other, getMcpArrangement(other)!).master).toEqual(MASTER_DEFAULTS);
  });
  it("refuses an arrangement that does not exist rather than inventing one", () => {
    expect(() => setMcpMasterSettings("nope", { width: { amount: 1.5 } })).toThrow(/no arrangement "nope"/);
  });
});
describe("the render path carries the mastering block", () => {
  it("⭐ hands the renderer the block that was set, clamped", () => {
    setMcpMasterSettings(id, { limiter: { ceilingDb: -10 }, busComp: { ratio: 900 } });
    const carried = masterSettingsForRender(id);
    expect(carried.limiter.ceilingDb, "what the agent set is what a render would use").toBe(-10);
    expect(carried.busComp.ratio, "and it is the clamped value, because the model is the one validator").toBe(20);
  });
  it("⭐ reads the defaults for an arrangement nobody has mastered, so a plain render is unchanged", () => {
    const fresh = createMcpArrangement({ template: "empty" } as never).arrangementId;
    expect(masterSettingsForRender(fresh)).toEqual(MASTER_DEFAULTS);
  });
});
