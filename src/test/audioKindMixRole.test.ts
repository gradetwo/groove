import { describe, expect, it } from "vitest";
import { MIX_TRACK_IDS, resolveMixTrackId } from "../data/genreMix";
describe("an audio lane's mix role", () => {
  it("is FX by kind, whatever the lane is called", () => {
    expect(resolveMixTrackId({ track_id: "audio", name: "Vox Chop" })).toBe("fx");
    expect(resolveMixTrackId({ track_id: "audio", name: "Kick Riser" })).toBe("fx");
    expect(resolveMixTrackId({ track_id: "audio", name: "808 Sub" })).toBe("fx");
  });
  it("leaves the eight known roles exactly as they were", () => {
    for (const id of MIX_TRACK_IDS) {
      expect(resolveMixTrackId({ track_id: id, name: "anything" }), id).toBe(id);
    }
    expect(resolveMixTrackId({ track_id: "custom" as never, name: "Closed Hat" })).toBe("hihat");
    expect(resolveMixTrackId({ track_id: "custom" as never, name: "Zone" })).toBeNull();
  });
});
