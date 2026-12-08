import { describe, expect, it } from "vitest";
import { formatRouteToUrl, parseUrlToRoute } from "../app/router";
describe("the phone shell's route", () => {
  it("⭐ parses the bare /m, and says so", () => {
    const route = parseUrlToRoute("/m", "");
    expect(route.mobileShell).toBe(true);
    expect(parseUrlToRoute("/m/", "").mobileShell).toBe(true);
  });
  it("⭐ round-trips back to /m", () => {
    expect(formatRouteToUrl(parseUrlToRoute("/m", ""))).toBe("/m");
  });
  it("⭐ leaves every other route alone, including the retired /m/<module>", () => {
    expect(parseUrlToRoute("/studio", "").mobileShell).toBeUndefined();
    expect(parseUrlToRoute("/new", "").mobileShell).toBeUndefined();
    expect(parseUrlToRoute("/m/jam", "").mobileShell).toBeUndefined();
    expect(formatRouteToUrl(parseUrlToRoute("/studio", ""))).not.toContain("/m");
  });
});
