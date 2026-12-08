import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PANEL = "src/components/arrangement/NewProjectPanelV2.tsx";
const source = readFileSync(path.join(ROOT, PANEL), "utf8");
const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
function controlTags(text: string): string[] {
  return text.match(/<(input|select|textarea)\b[\s\S]*?\/?>/g) ?? [];
}
describe("the new-project panel's controls", () => {
  it("renders at least one control, so an empty file cannot pass by having nothing to check", () => {
    expect(controlTags(code).length, "no controls found — the reader would be checking nothing").toBeGreaterThan(0);
  });
  it("has no uncontrolled control: `defaultValue` and `defaultChecked` are the lying-control mechanism", () => {
    expect(code, "defaultValue makes a control look filled without reporting it").not.toContain("defaultValue");
    expect(code, "defaultChecked does the same for a checkbox").not.toContain("defaultChecked");
  });
  it("ties every control to a handler, so what is shown is what is reported", () => {
    for (const tag of controlTags(code)) {
      expect(tag, `a control with no onChange:\n${tag}`).toContain("onChange");
    }
  });
  it("keeps the removal explained where it happened, so it is not silently re-added", () => {
    expect(source, "the removal is stated where it happened").toContain("A tempo and a key field were removed here");
    expect(source, "and the rule behind it").toContain("worse than a missing one");
  });
});
