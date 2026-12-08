import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { GENRE_GS1_PATCH_OVERRIDES, genreGs1Overrides, resolveGs1Patch } from "../data/gs1Patches";
import { gs1PatchFor, planGs1Notes, resolveRoutedPatch, setGs1RoutingEnabled, DEFAULT_GS1_ROUTING_ENABLED } from "../audio/gs1/gs1Tracks";
describe("per-genre GS-1 voicing", () => {
  beforeEach(() => setGs1RoutingEnabled(true));
  afterEach(() => setGs1RoutingEnabled(DEFAULT_GS1_ROUTING_ENABLED));
  it("gives uk-garage's lead its own organ, and leaves other genres on the shared one", () => {
    expect(resolveGs1Patch("lead", "m1_organ", "uk-garage")?.patch).toBe("organStab");
    expect(resolveGs1Patch("lead", "m1_organ", "latin-house")?.patch).toBe("organStack");
    expect(resolveGs1Patch("lead", "m1_organ")?.patch).toBe("organStack");
  });
  it("keys the override by instrument, so a lane keeps its voice through an instrument swap", () => {
    expect(genreGs1Overrides("uk-garage")).toEqual({ m1_organ: "organStab" });
    expect(resolveGs1Patch("lead", "square_lead", "uk-garage")?.patch).toBe(resolveGs1Patch("lead", "square_lead")?.patch);
  });
  it("resolves the same way through the texture fallback and the enabled-routing check", () => {
    expect(resolveRoutedPatch("lead", "m1_organ", "uk-garage")?.patch).toBe("organStab");
    expect(gs1PatchFor("lead", "m1_organ", "uk-garage")?.patch).toBe("organStab");
    setGs1RoutingEnabled(false);
    expect(gs1PatchFor("lead", "m1_organ", "uk-garage")).toBeNull();
  });
  it("carries the genre into the note plan the pool and the exporter both build", () => {
    const notes = [{ note: 72, time: 0, duration: 0.2, velocity: 0.9 }];
    const genrePlan = planGs1Notes({ role: "lead", instrument: "m1_organ", notes, sampleRate: 44100, genreId: "uk-garage" });
    const plainPlan = planGs1Notes({ role: "lead", instrument: "m1_organ", notes, sampleRate: 44100 });
    expect(genrePlan?.patch).toBe("organStab");
    expect(plainPlan?.patch).toBe("organStack");
    expect(genrePlan?.notes).toEqual(plainPlan?.notes);
  });
  it("keeps the override registry deliberate, and names each reason", () => {
    expect(Object.keys(GENRE_GS1_PATCH_OVERRIDES).sort()).toEqual(["ambient-techno", "disco", "dub-techno", "reggaeton", "uk-garage"].sort());
    for (const [genre, overrides] of Object.entries(GENRE_GS1_PATCH_OVERRIDES)) {
      expect(Object.keys(overrides).length, `${genre} must override at least one lane`).toBeGreaterThan(0);
    }
  });
});
