import { describe, it, expect } from "vitest";
import { parseUrlToRoute } from "../app/router";
describe("the phone shell's route", () => {
  it("⭐ reads the open player and the genre out of the URL", () => {
    const route = parseUrlToRoute("/m", "?player=1&genre=chicago-house");
    expect(route.mobileShell).toBe(true);
    expect(route.mobilePlayer).toBe(true);
    expect(route.genreId).toBe("chicago-house");
  });
  it("⭐ and the bar alone stays a bar", () => {
    const route = parseUrlToRoute("/m", "");
    expect(route.mobileShell).toBe(true);
    expect(route.mobilePlayer).toBe(false);
  });
  it("⭐ still refuses to revive the retired /m/<module> shape", () => {
    expect(parseUrlToRoute("/m/jam", "").mobileShell).toBeUndefined();
  });
});
