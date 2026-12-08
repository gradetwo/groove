import { describe, it, expect } from "vitest";
import { MASTER_DEFAULTS, MASTER_LIMITS, isDefaultMasterSettings, masterSettingsFromProject, normaliseMasterSettings } from "../data/masterSettings";
import { MASTER_BUS_COMP_KNEE_DB, MASTER_BUS_COMP_RATIO, MASTER_BUS_COMP_RELEASE_SEC, MASTER_BUS_COMP_THRESHOLD_DB, MASTER_MAKEUP_DB, MASTER_MAKEUP_MAX_DB, MASTER_MAKEUP_MIN_DB } from "../audio/masterGraph";
describe("mastering settings", () => {
  it("⭐ states the same defaults the audio graph builds with, so a panel cannot show a number the DSP is not using", () => {
    expect(MASTER_DEFAULTS.busComp.thresholdDb).toBe(MASTER_BUS_COMP_THRESHOLD_DB);
    expect(MASTER_DEFAULTS.busComp.kneeDb).toBe(MASTER_BUS_COMP_KNEE_DB);
    expect(MASTER_DEFAULTS.busComp.ratio).toBe(MASTER_BUS_COMP_RATIO);
    expect(MASTER_DEFAULTS.busComp.releaseSec).toBe(MASTER_BUS_COMP_RELEASE_SEC);
    expect(MASTER_DEFAULTS.busComp.makeupDb).toBe(MASTER_MAKEUP_DB);
    expect(MASTER_LIMITS.busCompMakeupDb).toEqual({ min: MASTER_MAKEUP_MIN_DB, max: MASTER_MAKEUP_MAX_DB });
    expect("attackSec" in MASTER_DEFAULTS.busComp).toBe(false);
  });
  it("⭐ fills in a project that states nothing, and states it as the defaults rather than as zeroes", () => {
    expect(normaliseMasterSettings(undefined)).toEqual(MASTER_DEFAULTS);
    expect(normaliseMasterSettings({})).toEqual(MASTER_DEFAULTS);
    expect(normaliseMasterSettings({ busComp: {} })).toEqual(MASTER_DEFAULTS);
    expect(normaliseMasterSettings(undefined).width.amount).toBe(1);
  });
  it("⭐ clamps every field to the range the DSP honours, and refuses a NaN rather than passing it to an AudioParam", () => {
    const wild = normaliseMasterSettings({
      busComp: { thresholdDb: 999, kneeDb: -5, ratio: 0, releaseSec: 99, makeupDb: 400 },
      limiter: { ceilingDb: 12, lookaheadMs: -3, releaseFastMs: 99_999, releaseSlowMs: Number.NaN },
      width: { amount: 40 },
    });
    expect(wild.busComp.thresholdDb).toBe(MASTER_LIMITS.busCompThresholdDb.max);
    expect(wild.busComp.kneeDb).toBe(MASTER_LIMITS.busCompKneeDb.min);
    expect(wild.busComp.ratio).toBe(MASTER_LIMITS.busCompRatio.min);
    expect(wild.busComp.releaseSec).toBe(MASTER_LIMITS.busCompReleaseSec.max);
    expect(wild.busComp.makeupDb).toBe(MASTER_LIMITS.busCompMakeupDb.max);
    expect(wild.limiter.ceilingDb).toBe(0);
    expect(wild.limiter.lookaheadMs).toBe(MASTER_LIMITS.limiterLookaheadMs.min);
    expect(wild.limiter.releaseFastMs).toBe(MASTER_LIMITS.limiterReleaseFastMs.max);
    expect(wild.limiter.releaseSlowMs).toBe(MASTER_LIMITS.limiterReleaseSlowMs.min);
    expect(wild.width.amount).toBe(MASTER_LIMITS.widthAmount.max);
  });
  it("survives a file that put something that is not an object where one belongs", () => {
    const junk = normaliseMasterSettings({ busComp: 7, limiter: "loud", width: [] });
    expect(junk).toEqual(MASTER_DEFAULTS);
  });
  it("⭐ reports a block as default only when it really is, so a project does not store noise", () => {
    expect(isDefaultMasterSettings(MASTER_DEFAULTS)).toBe(true);
    expect(isDefaultMasterSettings(normaliseMasterSettings({}))).toBe(true);
    expect(isDefaultMasterSettings(normaliseMasterSettings({ busComp: { ratio: 4 } }))).toBe(false);
    expect(isDefaultMasterSettings(normaliseMasterSettings({ width: { amount: 1.5 } }))).toBe(false);
  });
});
describe("a project's stored mastering block", () => {
  it("⭐ reads an absent block as the defaults, so an old project is unchanged rather than reset to zeroes", () => {
    expect(masterSettingsFromProject(undefined)).toEqual(MASTER_DEFAULTS);
    expect(masterSettingsFromProject(null)).toEqual(MASTER_DEFAULTS);
    expect(masterSettingsFromProject({})).toEqual(MASTER_DEFAULTS);
    expect(masterSettingsFromProject({}).width.amount).toBe(1);
  });
  it("⭐ normalises on the way out, so a hand-edited project cannot reach an AudioParam unclamped", () => {
    const read = masterSettingsFromProject({ masterSettings: { limiter: { ceilingDb: 12 }, busComp: { ratio: 900 } } });
    expect(read.limiter.ceilingDb).toBe(0);
    expect(read.busComp.ratio).toBe(20);
    expect(read.busComp.thresholdDb).toBe(MASTER_DEFAULTS.busComp.thresholdDb);
    expect(masterSettingsFromProject({ masterSettings: "loud" as unknown })).toEqual(MASTER_DEFAULTS);
  });
});
