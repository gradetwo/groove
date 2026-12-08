import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
const APP = "src/App.tsx";
const HOOK = "src/hooks/useReducedMotion.ts";
describe("reduced motion is wired at the root", () => {
  it("⭐ App calls the hook, rather than only importing it", () => {
    const app = readFileSync(APP, "utf8");
    expect({ imports: app.includes('from "./hooks/useReducedMotion"'), calls: /\n\s*useReducedMotion\(\);/.test(app) }) .toEqual({ imports: true, calls: true });
  });
  it("⭐ the hook still owns the root class, so the call has an effect", () => {
    const hook = readFileSync(HOOK, "utf8");
    expect({ adds: hook.includes('classList.add("reduced-motion")'), removes: hook.includes('classList.remove("reduced-motion")'), listens: hook.includes("prefers-reduced-motion: reduce") }).toEqual({ adds: true, removes: true, listens: true });
  });
  it("⭐ still measures, so an emptied App cannot pass quietly", () => {
    const app = readFileSync(APP, "utf8");
    expect({ sizeable: app.length > 10_000, exportsApp: app.includes("export function App()") }) .toEqual({ sizeable: true, exportsApp: true });
  });
});
