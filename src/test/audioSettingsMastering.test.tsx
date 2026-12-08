import { describe, it, expect, vi, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "../i18n/LanguageContext";
import { AudioSettingsTab } from "../components/settings/AudioSettingsTab";
import { MASTER_DEFAULTS, normaliseMasterSettings } from "../data/masterSettings";
import type { MasterSettings } from "../data/masterSettings";
function engineDouble(initial: MasterSettings = MASTER_DEFAULTS) {
  let settings = normaliseMasterSettings(initial);
  return {
    getMasterVolume: vi.fn(() => 0.8),
    getEffectiveMasterVolume: vi.fn(() => 0.8),
    isHearingProtectionEnabled: vi.fn(() => true),
    getMaxVolumeLimit: vi.fn(() => 0.85),
    getLatencyCompensation: vi.fn(() => 0),
    getOutputLatency: vi.fn(() => 0),
    getMasterLimiterKind: vi.fn(() => "fallback"),
    getMasterLimiterLatencySeconds: vi.fn(() => 0),
    getMasterSettings: vi.fn(() => settings),
    setMasterSettings: vi.fn((next: unknown) => {
      settings = normaliseMasterSettings(next);
      return settings;
    }),
  };
}
type Double = ReturnType<typeof engineDouble>;
function mount(engine: Double) {
  return render(
    <LanguageProvider>
      <AudioSettingsTab engine={engine as never} gs1Enabled={false} onToggleGs1={() => {}} />
    </LanguageProvider>
  );
}
afterEach(() => cleanup());
describe("the mastering controls in the audio settings", () => {
  it("⭐ shows the block the engine would build its graph with, not a local copy", () => {
    const engine = engineDouble({
      ...MASTER_DEFAULTS,
      busComp: { ...MASTER_DEFAULTS.busComp, thresholdDb: -24 },
      limiter: { ...MASTER_DEFAULTS.limiter, ceilingDb: -3 },
      width: { ...MASTER_DEFAULTS.width, amount: 1.4 },
    });
    mount(engine);
    expect(screen.getByTestId("audio-settings-thresholdDb-value").textContent).toContain("-24");
    expect(screen.getByTestId("audio-settings-ceilingDb-value").textContent).toContain("-3");
    expect(screen.getByTestId("audio-settings-amount-value").textContent).toContain("1.4");
    expect((screen.getByTestId("audio-settings-ceilingDb") as HTMLInputElement).value).toBe("-3");
  });
  it("⭐ writes through the engine, and sends the whole block rather than one number", () => {
    const engine = engineDouble();
    mount(engine);
    fireEvent.change(screen.getByTestId("audio-settings-ceilingDb"), { target: { value: "-6" } });
    expect(engine.setMasterSettings, "the change reached the engine").toHaveBeenCalledTimes(1);
    const sent = engine.setMasterSettings.mock.calls[0]![0] as MasterSettings;
    expect(sent.limiter.ceilingDb).toBe(-6);
    expect(sent.busComp.thresholdDb, "the untouched fields are still there").toBe(MASTER_DEFAULTS.busComp.thresholdDb);
    expect(sent.width.amount).toBe(MASTER_DEFAULTS.width.amount);
    expect(screen.getByTestId("audio-settings-ceilingDb-value").textContent).toContain("-6");
  });
  it("⭐ shows the clamped value the engine accepted, not the one the control asked for", () => {
    const engine = engineDouble();
    mount(engine);
    engine.getMasterSettings = vi.fn(() => normaliseMasterSettings({ width: { amount: 99 } }));
    fireEvent.change(screen.getByTestId("audio-settings-amount"), { target: { value: "2" } });
    const sent = engine.setMasterSettings.mock.calls.at(-1)![0] as MasterSettings;
    expect(sent.width.amount).toBe(2);
    expect(engine.setMasterSettings(sent).width.amount, "the engine's own answer is the ceiling").toBe(2);
  });
});
