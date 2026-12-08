import { describe, it, expect } from "vitest";
import { setArrangementTimeSignatureCommand } from "../data/arrangementHistory";
import { setArrangementTimeSignature, createArrangement } from "../data/arrangementEdits";
import { beatsPerBar, stepsPerBarFor } from "../data/noteEvents";
const arrangement = () => createArrangement("t1");
describe("setArrangementTimeSignatureCommand", () => {
  it("⭐ applies and undoes a legal signature, so a change is one undo step", () => {
    const command = setArrangementTimeSignatureCommand("4/4", "7/8");
    expect(command, "a legal value becomes a command").toBeDefined();
    const changed = command!.redo(arrangement());
    expect(changed.timeSignature).toBe("7/8");
    expect(command!.undo(changed).timeSignature, "undo returns to what it was").toBe("4/4");
  });
  it("⭐ refuses an illegal value by returning nothing, rather than putting a thrower on the undo stack", () => {
    for (const bad of ["waltz", "", "4", "4/0", "4/-4"]) {
      expect(setArrangementTimeSignatureCommand("4/4", bad), `"${bad}" is not a signature`).toBeUndefined();
    }
    expect(() => setArrangementTimeSignature(arrangement(), "waltz")).toThrow(/not a time signature/);
  });
  it("⚠️ does not clamp, because a clamped undo value is the lie the throw prevents", () => {
    expect(setArrangementTimeSignatureCommand("4/4", "9/8")).toBeDefined();
    const command = setArrangementTimeSignatureCommand("4/4", "9/8")!;
    expect(command.redo(arrangement()).timeSignature).toBe("9/8");
  });
  it("⭐ normalises spacing once, so two spellings cannot become two undo values", () => {
    const command = setArrangementTimeSignatureCommand("4/4", " 6 / 8 ")!;
    expect(command.redo(arrangement()).timeSignature, "stored as n/d with no spaces").toBe("6/8");
  });
  it("⭐ and every signature the control offers is one the model accepts", () => {
    const offered = ["4/4", "3/4", "5/4", "6/8", "7/8", "12/8"];
    for (const signature of offered) {
      expect(setArrangementTimeSignatureCommand("4/4", signature), `${signature} is legal`).toBeDefined();
    }
    expect(stepsPerBarFor("4/4"), "four quarters").toBe(16);
    expect(stepsPerBarFor("3/4"), "three quarters").toBe(12);
    expect(stepsPerBarFor("6/8"), "six eighths is three quarters' worth of steps, not six").toBe(12);
    expect(stepsPerBarFor("7/8"), "seven eighths").toBe(14);
    expect(beatsPerBar(undefined), "an arrangement that never said means 4/4").toBe(4);
  });
});
