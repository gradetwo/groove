import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
const SOURCE = "scripts/probe_boot.mjs";
describe("the boot probe reports time to a usable app", () => {
  it("⭐ starts the clock before the navigation", () => {
    const text = readFileSync(SOURCE, "utf8");
    const clock = text.indexOf("bootStartedAt = Date.now()");
    const goto = text.indexOf("page.goto(");
    expect({ hasClock: clock >= 0, beforeNavigation: clock >= 0 && goto > clock }) .toEqual({ hasClock: true, beforeNavigation: true });
  });
  it("⭐ prints the milliseconds with the scope that makes them honest", () => {
    const text = readFileSync(SOURCE, "utf8");
    expect({ prints: /time to a usable app: \$\{bootMs\} ms/.test(text), scope: text.includes("navigation → splash gone") && text.includes("cold renderer") }).toEqual({ prints: true, scope: true });
  });
  it("⭐ still measures, so an emptied probe cannot pass quietly", () => {
    const text = readFileSync(SOURCE, "utf8");
    expect({ sizeable: text.length > 2000, mounts: text.includes("getElementById(\"root\")") }) .toEqual({ sizeable: true, mounts: true });
  });
});
