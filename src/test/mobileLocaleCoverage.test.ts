import { describe, expect, it } from "vitest";
import { mobileMessages } from "../i18n/locales/mobile";
describe("the phone shell's strings", () => {
  it("⭐ are present in English and in Chinese, with nothing blank", () => {
    const entries = Object.entries(mobileMessages as Record<string, { en?: string; zh?: string }>);
    expect(entries.length, "the phone has strings to check").toBeGreaterThan(50);
    const missing = entries
      .filter(([, value]) => !value || !String(value.en ?? "").trim() || !String(value.zh ?? "").trim())
      .map(([key]) => key);
    expect(missing, `these phone strings lack a language: ${missing.join(", ")}`).toEqual([]);
  });
});
