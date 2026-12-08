import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { ScoreV2 } from "../components/arrangement/ScoreV2";
import { LanguageProvider } from "../i18n/LanguageContext";
import { starterNotesFor } from "../data/arrangementEdits";
const drawn: {
  notes: string[];
  clefs: string[];
  dotCounts: number[];
  noteheads: Array<Array<string | undefined>>;
  stems: Array<number | undefined>;
  staves: Array<{ clefs: string[]; notes: Array<{ keys: string[]; heads: Array<string | undefined>; duration: string; stems?: number | undefined }> }>;
} = { notes: [], clefs: [], dotCounts: [], noteheads: [], stems: [], staves: [] };
const failNextRender = { value: false };
vi.mock("vexflow/core", () => {
  let currentStave: { clefs: string[]; notes: Array<{ keys: string[]; heads: Array<string | undefined>; duration: string; stems?: number | undefined }> } | undefined;
  class StaveNote {
    keys: string[];
    duration: string;
    constructor(options: { keys: string[]; duration: string; dots?: number; stemDirection?: number }) {
      const withHead = options.keys.map((key) => {
        const pieces = key.split("/");
        const head = pieces.length > 2 ? pieces[2]!.toUpperCase() : `${pieces[0]!.toUpperCase()}1`;
        return { head, key };
      });
      this.keys = withHead.map((entry) => entry.key);
      this.duration = options.duration;
      drawn.notes.push(`${withHead.map((entry) => entry.head).join("+")}/${withHead.map((entry) => entry.key).join("+")}:${options.duration}`);
      drawn.noteheads.push(withHead.map((entry) => entry.head));
      drawn.stems.push(options.stemDirection);
      currentStave?.notes.push({
        keys: withHead.map((entry) => entry.key),
        heads: withHead.map((entry) => entry.head),
        duration: options.duration,
        stems: options.stemDirection,
      });
      drawn.dotCounts.push(options.dots ?? 0);
    }
    getDuration() {
      return this.duration;
    }
    isRest() {
      return this.duration.endsWith("r");
    }
  }
  class Stave {
    constructor() {}
    addClef(clef: string) {
      drawn.clefs.push(clef);
      currentStave = { clefs: [clef], notes: [] };
      drawn.staves.push(currentStave);
      return this;
    }
    addTimeSignature() {
      return this;
    }
    setEndBarType() {
      return this;
    }
    setContext() {
      return this;
    }
    draw() {
      return this;
    }
  }
  class Voice {
    constructor() {}
    addTickables() {
      return this;
    }
    setStrict() {
      return this;
    }
    draw() {
      return this;
    }
  }
  class Formatter {
    joinVoices() {
      return this;
    }
    format() {
      return this;
    }
  }
  return {
    Renderer: class {
      static Backends = { SVG: 1 };
      constructor() {
        if (failNextRender.value) throw new Error("glyph render failed");
      }
      resize() {}
      getContext() {
        return {};
      }
    },
    Stave,
    StaveNote,
    Voice,
    Formatter,
    Beam: { generateBeams: () => [] },
    Dot: { buildAndAttach: () => [] },
    Barline: { type: { END: 1 } },
    Font: { HOST_URL: "", load: () => Promise.resolve() },
  };
});
const note = (pitch: number, startBeats: number, lengthBeats = 1) => ({ pitch, startBeats, lengthBeats, velocity: 100 });
const renderFailing = () => {
  failNextRender.value = true;
  return render(
    <LanguageProvider>
      <ScoreV2 notes={[note(60, 0)]} bars={1} width={400} />
    </LanguageProvider>
  );
};
const renderScore = (notes: React.ComponentProps<typeof ScoreV2>["notes"], bars = 1) => {
  render(
    <LanguageProvider>
      <ScoreV2 notes={notes} bars={bars} width={800} title="Right Hand" />
    </LanguageProvider>
  );
};
const renderDrums = (notes: React.ComponentProps<typeof ScoreV2>["notes"], bars = 1) => {
  render(
    <LanguageProvider>
      <ScoreV2 notes={notes} bars={bars} width={800} kind="drumkit" title="Drums" />
    </LanguageProvider>
  );
};
const keysIn = (recorded: string) => /^[^/]*\/(.*):[^:]*$/.exec(recorded)![1]!.split("+");
const headsIn = (recorded: string) => recorded.split("/")[0]!.split("+");
describe("the score", () => {
  beforeEach(() => {
    drawn.notes = [];
    drawn.clefs = [];
    drawn.dotCounts = [];
    drawn.noteheads = [];
    drawn.stems = [];
    drawn.staves = [];
  });
  it("writes a note above middle C on the treble stave and one below it on the bass", () => {
    renderScore([note(72, 0), note(48, 0)]);
    return waitFor(() => {
      expect(drawn.notes.some((entry) => keysIn(entry).includes("c/5"))).toBe(true);
      expect(drawn.notes.some((entry) => keysIn(entry).includes("c/3"))).toBe(true);
      expect(drawn.clefs).toEqual(expect.arrayContaining(["treble", "bass"]));
    });
  });
  it("draws the notes the model holds, at the pitches the model holds", () => {
    renderScore([note(60, 0), note(64, 1), note(67, 2)]);
    return waitFor(() => {
      expect(drawn.notes.flatMap((entry) => keysIn(entry))).toEqual(expect.arrayContaining(["c/4", "e/4", "g/4"]));
    });
  });
  it("gathers notes that start together into one chord, which is how a stave writes them", () => {
    renderScore([note(60, 0), note(64, 0), note(67, 0)]);
    return waitFor(() => {
      const chord = drawn.notes.find((entry) => keysIn(entry).length === 3);
      expect(chord).toBeDefined();
    });
  });
  it("writes a duration a reader recognises, including a dotted one", () => {
    renderScore([note(60, 0, 2), note(62, 2, 1.5)]);
    return waitFor(() => {
      expect(drawn.notes.some((entry) => entry.endsWith(":h"))).toBe(true);
      expect(drawn.notes.some((entry) => entry.endsWith(":q"))).toBe(true);
    });
  });
  it("draws a whole rest in a measure with nothing in it, because silence is written too", () => {
    renderScore([], 1);
    return waitFor(() => {
      expect(drawn.notes.some((entry) => entry.endsWith(":wr"))).toBe(true);
    });
  });
  it("completes a one-beat bar with rests, and still draws every note that is in it", () => {
    renderScore([note(60, 0, 0.25), note(60, 1, 0.25), note(60, 2, 0.25), note(60, 3, 0.25)], 1);
    return waitFor(() => {
      expect(drawn.notes.filter((entry) => keysIn(entry).join() === "c/4" && entry.endsWith(":16"))).toHaveLength(4);
      expect(drawn.notes.some((entry) => entry.endsWith(":8r"))).toBe(true);
      expect(screen.queryByTestId("score-problem")).toBeNull();
    });
  });
  it("tells the note about its dot, because the dots option is the duration and the glyph is not", () => {
    renderScore([note(60, 0, 1.5)], 1);
    return waitFor(() => {
      expect(drawn.notes.some((entry) => entry.endsWith(":q"))).toBe(true);
      expect(drawn.dotCounts).toContain(1);
    });
  });
  it("says so when it cannot draw, rather than showing an empty box", async () => {
    renderFailing();
    try {
      await waitFor(() => {
        expect(screen.getByTestId("score-problem").textContent).toMatch(/glyph|render|draw/i);
      });
    } finally {
      failNextRender.value = false;
    }
  });
  it("writes a drum track with a percussion clef and one stave, not a pitched grand staff", () => {
    renderDrums([note(36, 0), note(42, 0.5)], 1);
    return waitFor(() => {
      expect(drawn.clefs).toContain("percussion");
      expect(drawn.clefs).not.toContain("treble");
      expect(drawn.clefs).not.toContain("bass");
    });
  });
  it("draws a brand-new drum track on three instrument lines and raises no unlisted-note notice", async () => {
    renderDrums(starterNotesFor("drumkit"), 1);
    await waitFor(() => {
      const keys = drawn.notes.flatMap((entry) => keysIn(entry));
      expect(keys).toEqual(expect.arrayContaining(["f/4", "c/5", "g/5/x2"]));
    });
    expect(screen.queryByTestId("score-percussion-notice")).toBeNull();
  });
  it("puts the kick, the snare, the hat and the shaker where the table says, and never on their own pitches", () => {
    renderDrums([note(36, 0), note(38, 1), note(42, 2), note(82, 3)], 1);
    return waitFor(() => {
      const keys = drawn.notes.flatMap((entry) => keysIn(entry));
      expect(keys).toEqual(expect.arrayContaining(["f/4", "c/5", "g/5/x2", "a/5/x2"]));
      expect(keys).not.toContain("c/2");
      expect(keys).not.toContain("f#/2");
    });
  });
  it("writes a kick and a hat on one beat as the two voices a kit is written in, not as one chord", () => {
    renderDrums([note(36, 0), note(42, 0), note(38, 0.5), note(82, 0.5)], 1);
    return waitFor(() => {
      const stave = drawn.staves.find((entry) => entry.clefs.includes("percussion"))!;
      const notes = stave.notes.filter((entry) => !entry.duration.endsWith("r"));
      expect(notes).toHaveLength(4);
      const up = notes.filter((entry) => entry.stems === 1);
      const down = notes.filter((entry) => entry.stems === -1);
      expect(up.map((entry) => entry.keys)).toEqual([["g/5/x2"], ["a/5/x2"]]);
      expect(down.map((entry) => entry.keys)).toEqual([["f/4"], ["c/5"]]);
      for (const entry of up) expect(entry.heads.every((head) => head === "X2")).toBe(true);
      for (const entry of down) expect(entry.heads.every((head) => head === "F1" || head === "C1")).toBe(true);
    });
  });
  it("gathers two instruments of one voice that sound together into one chord", () => {
    renderDrums([note(42, 0), note(82, 0)], 1);
    return waitFor(() => {
      const stave = drawn.staves.find((entry) => entry.clefs.includes("percussion"))!;
      const chord = stave.notes.find((entry) => entry.keys.length === 2);
      expect(chord).toBeDefined();
      expect(chord!.keys.sort()).toEqual(["a/5/x2", "g/5/x2"]);
    });
  });
  it("gives each voice its own stem direction, because the vertical axis is an instrument and not a pitch", () => {
    renderDrums([note(36, 0), note(42, 0.5), note(38, 1), note(82, 1.5)], 1);
    return waitFor(() => {
      const stave = drawn.staves.find((entry) => entry.clefs.includes("percussion"))!;
      const notes = stave.notes.filter((entry) => !entry.duration.endsWith("r"));
      expect(notes.filter((entry) => entry.stems === 1).length).toBeGreaterThan(0);
      expect(notes.filter((entry) => entry.stems === -1).length).toBeGreaterThan(0);
      expect(notes.every((entry) => entry.stems === 1 || entry.stems === -1)).toBe(true);
      for (const entry of notes) {
        const cymbal = entry.keys.some((key) => key.endsWith("/x2"));
        expect(entry.stems, entry.keys.join("+")).toBe(cymbal ? 1 : -1);
      }
    });
  });
  it("draws a drum part whose instrument is not in the table, says where it went, and loses no hit", async () => {
    renderDrums([note(50, 0), note(36, 1)], 1);
    await waitFor(() => {
      expect(drawn.notes.some((entry) => keysIn(entry).join() === "c/5" && entry.endsWith(":q"))).toBe(true);
    });
    const notice = await screen.findByTestId("score-percussion-notice");
    expect(notice.textContent).toContain("50");
    expect(notice.textContent).toContain("percussionStaff.ts");
    expect(drawn.notes.filter((entry) => !entry.endsWith("r")).length).toBe(2);
  });
  it("says nothing about percussion on a pitched track, even one whose notes are drum numbers", () => {
    renderScore([note(36, 0)], 1);
    return waitFor(() => {
      expect(drawn.clefs).toEqual(expect.arrayContaining(["bass"]));
      expect(screen.queryByTestId("score-percussion-notice")).toBeNull();
    });
  });
});
describe("the Logic export in the score header", () => {
  it("renders the button and runs only its own handler", () => {
    const onExportLogic = vi.fn();
    const onExportMusicXml = vi.fn();
    render(
      <LanguageProvider>
        <ScoreV2 notes={[note(60, 0)]} bars={1} width={400} onExportLogic={onExportLogic} onExportMusicXml={onExportMusicXml} />
      </LanguageProvider>
    );
    fireEvent.click(screen.getByTestId("score-export-logic"));
    expect(onExportLogic).toHaveBeenCalledTimes(1);
    expect(onExportMusicXml).not.toHaveBeenCalled();
  });
  it("does not render it when the caller gives no handler", () => {
    render(
      <LanguageProvider>
        <ScoreV2 notes={[note(60, 0)]} bars={1} width={400} />
      </LanguageProvider>
    );
    expect(screen.queryByTestId("score-export-logic")).toBeNull();
  });
});
