import { describe, expect, it } from "vitest";
import { DICTIONARY } from "../i18n/locales";
const entry = (DICTIONARY as unknown as Record<string, { zh: string; en: string }>)["tut_maker_s3"];
describe("the share link sentence", () => {
  it("⭐ does not claim the link carries every synth parameter", () => {
    expect(entry, "tut_maker_s3 is gone").toBeDefined();
    expect({ claim: entry!.zh.includes("全部合成参数") }).toEqual({ claim: false });
    expect(entry!.zh).toContain("压缩");
    expect(entry!.en.toLowerCase()).toContain("compact");
    expect({ claim: entry!.zh.includes("轨道也可以携带") }).toEqual({ claim: false });
    expect({ claim: entry!.en.includes("A lane can also carry") }).toEqual({ claim: false });
    expect(entry!.zh).toContain("渲染");
    expect(entry!.en.toLowerCase()).toContain("rendered");
  });
});
