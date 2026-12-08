import { describe, expect, it } from "vitest";
import { createArrangement, createArrangementFromTemplate, DEFAULT_BARS, TEMPLATES } from "../data/arrangementEdits";
import { compileArrangementToPattern } from "../data/arrangementCompile";
import { stepsPerBarFor } from "../data/noteEvents";
const transportBarsOf = (arrangement: ReturnType<typeof createArrangementFromTemplate>): number => {
  const compiled = compileArrangementToPattern(arrangement, {});
  const patternSteps = compiled.totalSteps ?? compiled.tracks[0]?.steps.length ?? 0;
  return patternSteps / stepsPerBarFor(arrangement.timeSignature ?? "4/4");
};
describe("⭐ a template project is as long as the blank one, and as long as its own ruler says", () => {
  it("states the length on both creation paths, so `bars`' absence is nobody's answer", () => {
    const blank = createArrangement("s");
    expect(blank.bars).toBe(DEFAULT_BARS);
    for (const template of TEMPLATES) {
      const created = createArrangementFromTemplate("s", template.id);
      expect(created.bars, `template ${template.id} states no length, so its ruler and its transport disagree`).toBe(DEFAULT_BARS);
    }
    expect(createArrangementFromTemplate("s", "no-such-template", "synth").bars).toBe(DEFAULT_BARS);
  });
  it("⭐ the ruler's bar count is the compile's bar count — one arithmetic, not two fallbacks", () => {
    for (const template of TEMPLATES) {
      const created = createArrangementFromTemplate("s", template.id);
      const patternSteps = compileArrangementToPattern(created, {}).totalSteps ?? 0;
      const transportBars = transportBarsOf(created);
      expect(patternSteps, `template ${template.id} compiled to an empty pattern`).toBeGreaterThan(0);
      expect(transportBars, `template ${template.id}: the ruler draws ${created.bars} bars, the transport holds ${transportBars}`).toBe(created.bars);
      expect(transportBars).toBeGreaterThanOrEqual(1);
    }
    expect(transportBarsOf(createArrangement("s"))).toBe(DEFAULT_BARS);
  });
});
