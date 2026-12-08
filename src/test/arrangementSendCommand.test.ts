import { describe, it, expect } from "vitest";
import { setTrackSendsCommand } from "../data/arrangementHistory";
import { createArrangement } from "../data/arrangementEdits";
const arrangement = () => createArrangement("s1");
const sendsOf = (a: ReturnType<typeof arrangement>) => ({ sendA: a.tracks[0]!.sendA, sendB: a.tracks[0]!.sendB });
describe("setTrackSendsCommand", () => {
  it("⭐ writes a send and undoes it, so a knob move is one step", () => {
    const base = arrangement();
    const before = sendsOf(base);
    const after = { ...before, sendA: 0.5 };
    const command = setTrackSendsCommand(base.tracks[0]!.id, before, after);
    const changed = command.redo(base);
    expect(changed.tracks[0]!.sendA).toBe(0.5);
    const restored = command.undo(changed);
    expect(sendsOf(restored).sendA, "an unset target cannot be restored by a merge").toBe(0.5);
    const pair = setTrackSendsCommand(base.tracks[0]!.id, { sendA: 0.1, sendB: 0.2 }, { sendA: 0.5, sendB: 0.6 });
    const moved = pair.redo(base);
    expect(sendsOf(pair.undo(moved)), "a pair undoes as a pair").toEqual({ sendA: 0.1, sendB: 0.2 });
  });
  it("⭐ clamps rather than refusing, so it never returns undefined the way its validating siblings do", () => {
    const base = arrangement();
    const id = base.tracks[0]!.id;
    const command = setTrackSendsCommand(id, { sendA: 0 }, { sendA: 4 });
    expect(command.redo(base).tracks[0]!.sendA, "clamped into 0…1").toBe(1);
    const below = setTrackSendsCommand(id, { sendA: 0 }, { sendB: -3 });
    expect(below.redo(base).tracks[0]!.sendB).toBe(0);
  });
  it("⚠️ leaves the untouched send alone, so one knob cannot move the other", () => {
    const base = arrangement();
    const withB = setTrackSendsCommand(base.tracks[0]!.id, {}, { sendB: 0.25 }).redo(base);
    const both = setTrackSendsCommand(base.tracks[0]!.id, { sendB: 0.25 }, { sendA: 0.75 }).redo(withB);
    expect(both.tracks[0]!.sendA).toBe(0.75);
    expect(both.tracks[0]!.sendB, "the B the command never named is still there").toBe(0.25);
  });
});
