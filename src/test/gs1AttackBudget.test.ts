import { describe, it, expect } from "vitest";
import { GS1_CHORDS_ROUTING, GS1_LEAD_ROUTING, GS1_TEXTURE_ROUTING, GS1_PATCHES } from "../data/gs1Patches";
import { resolveInstrumentPreset } from "../audio/instrumentPresets";
import { ATTACK_ARRIVAL_MULTIPLE } from "../audio/chordVoicing";
const ENV_ATTACK_PARAM = 19;
const routed = [...Object.entries(GS1_CHORDS_ROUTING), ...Object.entries(GS1_LEAD_ROUTING), ...Object.entries(GS1_TEXTURE_ROUTING)]
  .map(([instrument, entry]) => ({ instrument, patch: (entry as { patch?: string })?.patch }))
  .filter((row): row is { instrument: string; patch: keyof typeof GS1_PATCHES } => Boolean(row.patch));
describe("GS-1 patches never attack more slowly than the preset they replace", () => {
  it("keeps every routed patch inside its preset's attack budget", () => {
    const offenders: string[] = [];
    for (const row of routed) {
      const preset = resolveInstrumentPreset(row.instrument, "lead") as unknown as { adsr?: { attack?: number } };
      const presetAttack = preset.adsr?.attack ?? 0;
      const patchAttack = GS1_PATCHES[row.patch][ENV_ATTACK_PARAM] ?? 0;
      const tolerance = Math.max(0.02, presetAttack * 0.5);
      if (patchAttack > presetAttack + tolerance) {
        offenders.push(
          `${row.instrument} (${row.patch}): patch ${patchAttack}s is more than ${tolerance.toFixed(3)}s slower than preset ${presetAttack}s`
        );
      }
    }
    expect(offenders, "a patch much slower than its preset is cut by the attack-arrival rule").toEqual([]);
  });
  it("is a real constraint, not a formality", () => {
    expect(ATTACK_ARRIVAL_MULTIPLE).toBeGreaterThanOrEqual(2);
  });
});
