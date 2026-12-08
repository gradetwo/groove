import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
const SRC = resolve(import.meta.dirname, "..");
const read = (relative: string) => readFileSync(resolve(SRC, relative), "utf8");
describe("the studio tab", () => {
  it("⭐ renders the arrangement surface and mounts no studio view", () => {
    const app = read("App.tsx");
    expect(app, "the studio tab no longer gates the arrangement surface").toContain('{currentTab === "studio" && (');
    expect(app).toContain("<NewProjectView");
    expect(app, "the older studio is mounted again").not.toContain("<StudioView");
  });
});
