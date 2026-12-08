import { describe, expect, it, beforeEach } from "vitest";
import { classifyCaptureRefusal, planTakeFromCapture, resetTakeIdsForTests } from "../data/takePlanning";
beforeEach(() => resetTakeIdsForTests());
const bytes = () => new ArrayBuffer(4);
describe("planning a take from a capture", () => {
  it("gives a take its source, and no region when the capture covered no range", () => {
    const { take, region } = planTakeFromCapture({ bytes: bytes(), source: "midi", recordedAt: 100 });
    expect(take.source).toBe("midi");
    expect(region).toBeUndefined();
  });
  it("gives a ranged capture a region that something can actually fall into", () => {
    const { take, region } = planTakeFromCapture({ bytes: bytes(), source: "audio", recordedAt: 200, startBar: 8, endBar: 16 });
    expect(region).toEqual({ startBar: 8, endBar: 16, takeId: take.id });
  });
  it("refuses to make a region out of an empty or backwards range", () => {
    expect(planTakeFromCapture({ bytes: bytes(), source: "audio", recordedAt: 1, startBar: 8, endBar: 8 }).region).toBeUndefined();
    expect(planTakeFromCapture({ bytes: bytes(), source: "audio", recordedAt: 1, startBar: 16, endBar: 8 }).region).toBeUndefined();
    expect(planTakeFromCapture({ bytes: bytes(), source: "audio", recordedAt: 1, startBar: 8 }).region).toBeUndefined();
  });
  it("names a refused permission as something the user can fix themselves", () => {
    const refused = Object.assign(new Error("nope"), { name: "NotAllowedError" });
    const classified = classifyCaptureRefusal(refused);
    expect(classified.refusal).toBe("permission-denied");
    expect(classified.summary).toMatch(/Grant it for this site/);
  });
  it("separates a missing device from an unsupported browser and from an unknown failure", () => {
    expect(classifyCaptureRefusal(Object.assign(new Error("x"), { name: "NotFoundError" })).refusal).toBe("no-device");
    expect(classifyCaptureRefusal(Object.assign(new Error("x"), { name: "NotSupportedError" })).refusal).toBe("unavailable");
    expect(classifyCaptureRefusal(Object.assign(new Error("x"), { name: "TypeError" })).refusal).toBe("failed");
    expect(classifyCaptureRefusal(new Error("mystery")).refusal).toBe("failed");
  });
});
