import { describe, expect, it } from "vitest";
import { GROUP_BUS_ROLES, resolveGroupBus } from "../audio/trackBuses";
import { MIX_TRACK_IDS } from "../data/genreMix";
describe("an audio lane's group bus", () => {
  it("is the music bus, even when its name says drum", () => {
    expect(resolveGroupBus("audio", "Riser Kick")).toBe("music");
    expect(resolveGroupBus("audio", "Snare Chop")).toBe("music");
    expect(resolveGroupBus("audio", undefined)).toBe("music");
    expect(resolveGroupBus("Audio", "Tom Loop")).toBe("music");
  });
  it("keeps every documented role where the table says it goes", () => {
    for (const { role, bus } of GROUP_BUS_ROLES) {
      expect(resolveGroupBus(role, role)).toBe(bus);
      expect(resolveGroupBus(role, "Kick Snare Hat")).toBe(bus);
    }
    expect(GROUP_BUS_ROLES.map((entry) => entry.role)).toEqual([...MIX_TRACK_IDS]);
  });
  it("still sends an unnamed drum to the drum bus, which is the fallback the name hints exist for", () => {
    expect(resolveGroupBus(null, "Closed Hat")).toBe("drum");
    expect(resolveGroupBus("custom", "Shaker")).toBe("drum");
    expect(resolveGroupBus("custom", "Zone")).toBe("music");
  });
});
