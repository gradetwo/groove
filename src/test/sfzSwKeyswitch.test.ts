import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expandIncludes } from "../audio/sfz/includes";
import { applyDefines, nextInlineDefine, splitInlineDefines, substituteVariables } from "../audio/sfz/defines";
import { parseSfz, declaredSwitchDefault, hasReachableSwitch, regionsForNote, unresolvedVariables } from "../audio/sfz/parse";
import { playbackForNote } from "../audio/sfz/regionPlayback";
import { samplePathRelativeToProgram } from "../audio/sfz/defaultPath";
import { resolveInstrumentNote, sampleAssetForPath } from "../audio/sfz/instrument";
const DIM_CABASA_PIN = "016457e51a3e6558ab49676789260b54ff52ff1b";
const DIM_CABASA_RAW = `https://raw.githubusercontent.com/sfzinstruments/kinwie.dim-cabasa/${DIM_CABASA_PIN}/Dim%20Cabasa.sfz`;
const WAR_TUBA_PIN = "5b62dd6ef6b00281bb734769e44a63f5e013018a";
const WAR_TUBA_RAW = `https://raw.githubusercontent.com/sfzinstruments/karoryfer.war-tuba/${WAR_TUBA_PIN}/`;
describe("inline #define — the directive is a statement, not a line", () => {
  it("reads a definition that shares its line and keeps the rest of that line", () => {
    const result = expandIncludes("<group> #define $POS 1 seq_position=$POS\n<region> sample=x_rr$POS_01.flac", () => undefined);
    expect(result.problems).toEqual([]);
    expect(result.text).toBe("<group>  seq_position=1\n<region> sample=x_rr1_01.flac");
  });
  it("takes the value as the first word and leaves the remainder in the stream, which is sfizz's push-back", () => {
    const [define] = splitInlineDefines("<group> #define $POS 1 seq_position=$POS").defines;
    expect(define).toMatchObject({ name: "$POS", value: "1" });
    expect(nextInlineDefine("<group> #define $POS 1 seq_position=$POS")!.value).toBe("1");
  });
  it("applies a definition from its own position onward, not to the text before it", () => {
    expect(applyDefines("a=$V #define $V 2 b=$V").text).toBe("a=$V  b=2");
  });
  it("defines a value that uses an earlier definition, which is what 'accumulating' has to mean", () => {
    const result = expandIncludes("#define $DIR Samples\n<group> #define $SUB $DIR/sub\n<region> sample=$SUB/x.wav", () => undefined);
    expect(result.text).toContain("sample=Samples/sub/x.wav");
  });
  it("still reads a whole-line define exactly as it did", () => {
    expect(expandIncludes("#define $KEY 36\n<region> key=$KEY", () => undefined).text).toBe("<region> key=36");
    expect(applyDefines("#define $A 1\n#define $B 2\nx=$A$B").text).toBe("\n\nx=12");
  });
  it("does not mistake a hash inside a value for a directive", () => {
    const result = expandIncludes("<region> label=#define $X 1 sample=a.wav", () => undefined);
    expect(result.text).toBe("<region> label=#define $X 1 sample=a.wav");
    expect(applyDefines("x=#define $Y 2").text).toBe("x=#define $Y 2");
    expect(applyDefines("x=#define $Y 2").defines).toEqual([]);
  });
  it("does not mistake a directive without a value word for a definition", () => {
    expect(applyDefines("#define $A").defines).toEqual([]);
    expect(applyDefines("#define $A").text).toBe("#define $A");
    expect(applyDefines("<group> #define $A").defines).toEqual([]);
  });
  it("does not treat a variable as a prefix when the longer name is itself defined", () => {
    const text = applyDefines("#define $POS 1\n#define $POS_01 9\nx=$POS_01 y=$POS").text;
    expect(text).toBe("\n\nx=9 y=1");
  });
  it("substitutes what is defined even when the token continues with identifier characters", () => {
    const { text, unresolved } = substituteVariables("sample=$ART_rr$POS_01.flac", new Map([["$ART", "bw"], ["$POS", "3"]]));
    expect(text).toBe("sample=bw_rr3_01.flac");
    expect(unresolved).toEqual([]);
    expect(substituteVariables("k=$NOPE", new Map([["$A", "1"]])).text).toBe("k=$NOPE");
  });
  it("carries an inline definition into a file included after it", () => {
    const result = expandIncludes('<group> #define $KICK 36\n#include "m.sfz"', (path) => (path === "m.sfz" ? "<region> key=$KICK" : undefined));
    expect(result.text).toContain("key=36");
  });
});
const SYNTHETIC_KEYSWITCHED_DRUM = `
#define $ART_BACKWARD bw
#define $ART_FORWARD fw
#define $KEY_BACKWARD 69
#define $KEY_FORWARD 70
#define $RAND00 0.00
#define $RAND01 0.50
<control>
default_path=Synth Samples/
<global>
loop_mode=one_shot
seq_length=2
polyphony=1
<master>
#define $ART $ART_BACKWARD
group_label=$ART
key=$KEY_BACKWARD
<group> #define $POS 1 seq_position=$POS
<region> lorand=$RAND00 hirand=$RAND01 region_label=rr$POS_01 sample=$ART_rr$POS_01.flac
<region> lorand=$RAND01 region_label=rr$POS_02 sample=$ART_rr$POS_02.flac
<group> #define $POS 2 seq_position=$POS
<region> lorand=$RAND00 hirand=$RAND01 region_label=rr$POS_01 sample=$ART_rr$POS_01.flac
<region> lorand=$RAND01 region_label=rr$POS_02 sample=$ART_rr$POS_02.flac
<master>
#define $ART $ART_FORWARD
group_label=$ART
key=$KEY_FORWARD
<group> #define $POS 1 seq_position=$POS
<region> lorand=$RAND00 hirand=$RAND01 region_label=rr$POS_01 sample=$ART_rr$POS_01.flac
<region> lorand=$RAND01 region_label=rr$POS_02 sample=$ART_rr$POS_02.flac
<group> #define $POS 2 seq_position=$POS
<region> lorand=$RAND00 hirand=$RAND01 region_label=rr$POS_01 sample=$ART_rr$POS_01.flac
<region> lorand=$RAND01 region_label=rr$POS_02 sample=$ART_rr$POS_02.flac
`;
describe("the shape that made a real library silent, written synthetically", () => {
  it("parses every region with nothing unresolved, where the real file read 250/250", () => {
    const expanded = expandIncludes(SYNTHETIC_KEYSWITCHED_DRUM, () => undefined, { path: "Synth.sfz" });
    const regions = parseSfz(expanded.text);
    expect(regions).toHaveLength(8);
    expect(unresolvedVariables(regions)).toEqual({ variables: [], regions: 0 });
    expect(new Set(regions.map((region) => region.sample)).size).toBe(8);
    expect(new Set(regions.map((region) => region.sample))).toEqual(
      new Set(["bw_rr1_01.flac", "bw_rr1_02.flac", "bw_rr2_01.flac", "bw_rr2_02.flac", "fw_rr1_01.flac", "fw_rr1_02.flac", "fw_rr2_01.flac", "fw_rr2_02.flac"])
    );
  });
  it("resolves the file's own two keymaps and answers them with the round-robin it asks for", () => {
    const regions = parseSfz(expandIncludes(SYNTHETIC_KEYSWITCHED_DRUM, () => undefined, { path: "Synth.sfz" }).text);
    expect(playbackForNote(regions, 68)).toBeNull();
    expect(playbackForNote(regions, 69)!.sample).toMatch(/^bw_rr1_/);
    expect(playbackForNote(regions, 70)!.sample).toMatch(/^fw_rr1_/);
    expect(playbackForNote(regions, 71)).toBeNull();
    expect(playbackForNote(regions, 69, { nth: 1 })!.seqPosition).toBe(2);
    expect(playbackForNote(regions, 69, { nth: 2 })!.seqPosition).toBe(1);
    expect(playbackForNote(regions, 70, { nth: 1 })!.sample).toMatch(/^fw_rr2_/);
  });
  it("reads the inline definitions from the lines that carry them, and keeps the whole-line ones working too", () => {
    const lines = SYNTHETIC_KEYSWITCHED_DRUM.replace(/\r\n?/g, "\n").split("\n");
    const inline = lines
      .map((line, index) => ({ line: line.replace(/\/\/.*$/, ""), number: index + 1 }))
      .filter((entry) => /^\s*\S.*#define\b/.test(entry.line));
    expect(inline).toHaveLength(4);
    for (const entry of inline) expect(entry.line.trim().startsWith("<group> #define $POS")).toBe(true);
    expect(applyDefines(SYNTHETIC_KEYSWITCHED_DRUM).defines.filter((define) => define.name === "$RAND01")).toEqual([{ name: "$RAND01", value: "0.50" }]);
    expect(applyDefines(SYNTHETIC_KEYSWITCHED_DRUM).defines.filter((define) => define.name === "$ART").map((define) => define.value)).toEqual(["bw", "fw"]);
  });
});
const dimCabasaUpstream = await (async (): Promise<string | null> => {
  try {
    const response = await fetch(DIM_CABASA_RAW);
    return response.ok ? await response.text() : null;
  } catch {
    return null;
  }
})();
describe.skipIf(dimCabasaUpstream === null)("the real dim-cabasa at the pin, held by reading rather than by copying", () => {
  it("reads 250 regions with nothing unresolved, where it used to be 250/250", () => {
    const regions = parseSfz(expandIncludes(dimCabasaUpstream!, () => undefined, { path: "Dim Cabasa.sfz" }).text);
    expect(regions).toHaveLength(250);
    expect(unresolvedVariables(regions)).toEqual({ variables: [], regions: 0 });
    expect(new Set(regions.map((region) => region.sample)).size).toBe(250);
    expect(regions.every((region) => /^(bw|fw)_rr\d_\d\d\.flac$/.test(region.sample))).toBe(true);
  }, 60_000);
  it("has exactly the ten inline definitions, on the lines this reading names", () => {
    const lines = dimCabasaUpstream!.replace(/\r\n?/g, "\n").split("\n");
    const inline = lines
      .map((line, index) => ({ line: line.replace(/\/\/.*$/, ""), number: index + 1 }))
      .filter((entry) => /^\s*\S.*#define\b/.test(entry.line));
    expect(inline.map((entry) => entry.number)).toEqual([59, 86, 113, 140, 167, 201, 228, 255, 282, 309]);
    for (const entry of inline) expect(entry.line.trim().startsWith("<group> #define $POS")).toBe(true);
    expect(lines.filter((line) => /^\s*#define\s+\$/.test(line)).length).toBe(30);
  }, 60_000);
  it("resolves the file's two keymaps and steps its five round-robin positions", () => {
    const regions = parseSfz(expandIncludes(dimCabasaUpstream!, () => undefined, { path: "Dim Cabasa.sfz" }).text);
    expect(playbackForNote(regions, 69)!.sample).toMatch(/^bw_rr1_/);
    expect(playbackForNote(regions, 70)!.sample).toMatch(/^fw_rr1_/);
    expect(playbackForNote(regions, 69, { nth: 4 })!.seqPosition).toBe(5);
    expect(playbackForNote(regions, 69, { nth: 5 })!.seqPosition).toBe(1);
  }, 60_000);
});
const THREE_ARTICULATIONS = `
<global> sw_lokey=24 sw_hikey=26 sw_default=25
<group> sw_last=24 sw_label=Staccatissimo
<region> sample=ss_c4.wav lokey=60 hikey=60 pitch_keycenter=60
<group> sw_last=25 sw_label=Staccato
<region> sample=s_c4.wav lokey=60 hikey=60 pitch_keycenter=60
<group> sw_last=26 sw_label=Sustain
<region> sample=sus_c4.wav lokey=60 hikey=60 pitch_keycenter=60
`;
describe("sw_* — the offline keyswitch rule, stated and tested", () => {
  it("picks the articulation sw_default names, which is the whole point of the opcode", () => {
    const regions = parseSfz(THREE_ARTICULATIONS);
    expect(declaredSwitchDefault(regions)).toBe(25);
    const answer = playbackForNote(regions, 60, { switchDefault: declaredSwitchDefault(regions) });
    expect(answer!.sample).toBe("s_c4.wav");
    expect(answer!.switchState).toBe(25);
    expect(answer!.switchLabel).toBe("Staccato");
  });
  it("has a resolvable articulation for each of the three values the file declares", () => {
    const regions = parseSfz(THREE_ARTICULATIONS);
    expect(playbackForNote(regions, 60, { switch: 24 })!.sample).toBe("ss_c4.wav");
    expect(playbackForNote(regions, 60, { switch: 25 })!.sample).toBe("s_c4.wav");
    expect(playbackForNote(regions, 60, { switch: 26 })!.sample).toBe("sus_c4.wav");
    expect(playbackForNote(regions, 60, { switch: 26 })!.switchLabel).toBe("Sustain");
  });
  it("leaves regions that declare no sw_last selectable, because such a region is not a keyswitch candidate", () => {
    const text = [
      "<global> sw_default=25",
      "<group> sw_last=25 lovel=0 hivel=63",
      "<region> sample=soft.wav lokey=60 hikey=60",
      "<group> sw_last=25 lovel=64 hivel=127",
      "<region> sample=loud.wav lokey=60 hikey=60",
      "<group> sw_last=24 lovel=64 hivel=127",
      "<region> sample=other.wav lokey=60 hikey=60",
    ].join("\n");
    const regions = parseSfz(text);
    expect(playbackForNote(regions, 60, { velocity: 100, switchDefault: 25 })!.sample).toBe("loud.wav");
    expect(playbackForNote(regions, 60, { velocity: 40, switchDefault: 25 })!.sample).toBe("soft.wav");
    expect(regionsForNote(regions, 60, 100, 1, { switchDefault: 25 }).every((region) => region.sample !== "other.wav")).toBe(true);
    expect(playbackForNote(regions, 60, { velocity: 100 })).toBeNull();
    expect(playbackForNote(regions, 60, { velocity: 100, switch: 24 })!.sample).toBe("other.wav");
  });
  it("gates the range rather than the note, which is the only reading that needs no live keyboard", () => {
    const text = "<global> sw_lokey=24 sw_hikey=26 sw_default=30\n<group> sw_last=30\n<region> sample=out.wav lokey=60 hikey=60\n<group> sw_last=25\n<region> sample=in.wav lokey=61 hikey=61";
    const regions = parseSfz(text);
    expect(regions[0]!.swLow).toBe(24);
    expect(regions[0]!.swHigh).toBe(26);
    expect(playbackForNote(regions, 60, { switchDefault: 30 })).toBeNull();
    expect(playbackForNote(regions, 61, { switch: 25 })!.sample).toBe("in.wav");
  });
  it("reads a keyswitch written as a note name, because the VSCO programs write `c6` and `c#6`", () => {
    const text = "<group> sw_last=c6 sw_label=C6 Sustain\n<region> sample=a.wav lokey=69 hikey=72";
    const [region] = parseSfz(text);
    expect(region!.swLast).toBe(84);
    expect(playbackForNote(parseSfz(text), 69, { switch: 84 })!.switchState).toBe(84);
  });
  it("answers nothing when the file declares no sw_default and no switch is supplied, which is the spec's own sentence", () => {
    const noDefault = "<group> sw_lokey=c6 sw_hikey=d#6 sw_last=c6\n<region> sample=sus.wav lokey=69 hikey=72\n<group> sw_last=c#6\n<region> sample=trem.wav lokey=69 hikey=72";
    const regions = parseSfz(noDefault);
    expect(declaredSwitchDefault(regions)).toBeUndefined();
    expect(hasReachableSwitch(regions)).toBe(false);
    expect(playbackForNote(regions, 69, { switchDefault: declaredSwitchDefault(regions) })).toBeNull();
    expect(regionsForNote(regions, 69).length).toBe(0);
    const ungated = parseSfz("<region> sample=plain.wav lokey=69 hikey=72");
    expect(playbackForNote(ungated, 69)!.sample).toBe("plain.wav");
    expect(playbackForNote(regions, 69, { switch: 85 })!.sample).toBe("trem.wav");
    expect(playbackForNote(regions, 69, { switch: 84 })!.sample).toBe("sus.wav");
  });
  it("reports the state through the resolver too, so a caller can print which articulation answered", () => {
    const asset = { assetId: "three", sfz: { url: "https://example.test/three.sfz" } };
    const resolution = resolveInstrumentNote(asset, THREE_ARTICULATIONS, 60);
    expect(resolution.ok).toBe(true);
    expect(resolution.note!.samplePath).toBe("s_c4.wav");
    expect(resolution.note!.switchState).toBe(25);
    expect(resolution.note!.switchLabel).toBe("Staccato");
  });
  it("does not change a file with no keyswitches at all", () => {
    const text = "<group> lovel=0 hivel=63\n<region> sample=lo.wav lokey=60 hikey=60\n<group> lovel=64 hivel=127\n<region> sample=hi.wav lokey=60 hikey=60";
    const regions = parseSfz(text);
    expect(declaredSwitchDefault(regions)).toBeUndefined();
    expect(playbackForNote(regions, 60, { velocity: 100 })!.sample).toBe("hi.wav");
    expect(playbackForNote(regions, 60, { velocity: 100 })!.switchState).toBeUndefined();
    expect(regionsForNote(regions, 60, 100)).toHaveLength(1);
  });
});
const warRoots = ["1-solo-legato.sfz", "2-solo-poly.sfz", "3-duo-legato.sfz", "4-duo-poly.sfz", "5-trio-legato.sfz", "6-trio-poly.sfz"];
const warTuba = await (async (): Promise<Map<string, string> | null> => {
  try {
    const fetched = new Map<string, string>();
    const get = async (path: string): Promise<string | null> => {
      if (fetched.has(path)) return fetched.get(path)!;
      const response = await fetch(`${WAR_TUBA_RAW}${path}`);
      if (!response.ok) return null;
      const text = await response.text();
      fetched.set(path, text);
      return text;
    };
    for (const name of warRoots) {
      const program = await get(`Programs/${name}`);
      if (program === null) return null;
      for (const match of program.matchAll(/#include\s+"([^"]+)"/g)) {
        if ((await get(`Programs/${match[1]}`)) === null) return null;
      }
    }
    return fetched;
  } catch {
    return null;
  }
})();
describe.skipIf(warTuba === null)("war-tuba's six acoustic roots, from the pin", () => {
  it("answers the probe with the staccato the file declares, where it used to answer a staccatissimo", () => {
    const read = (path: string) => warTuba!.get(path);
    for (const name of warRoots) {
      const program = `Programs/${name}`;
      const expanded = expandIncludes(warTuba!.get(program)!, read, { path: program });
      const regions = parseSfz(expanded.text, { sources: expanded.sources });
      const asset = { assetId: `war-tuba:${name}`, sfz: { url: `${WAR_TUBA_RAW}${program}` } };
      expect(declaredSwitchDefault(regions), `${name} should declare its power-on articulation`).toBe(25);
      const resolution = resolveInstrumentNote(asset, expanded.text, 60, { sources: expanded.sources });
      expect(resolution.ok).toBe(true);
      expect(resolution.note!.samplePath, `${name} answered ${resolution.note!.samplePath}`).toContain("_s_");
      expect(resolution.note!.samplePath).not.toContain("_ss_");
      expect(resolution.note!.switchLabel).toBe("Staccato");
      expect(resolution.note!.switchState).toBe(25);
    }
  }, 60_000);
  it("declares exactly the five sw_* opcodes war-tuba uses, and none of the six that need a keyboard", () => {
    const counts = new Map<string, number>();
    for (const text of warTuba!.values()) {
      for (const match of text.matchAll(/(?:^|\s)(sw_[a-z_]+)\s*=/g)) counts.set(match[1]!, (counts.get(match[1]!) ?? 0) + 1);
    }
    expect([...counts.keys()].sort()).toEqual(["sw_default", "sw_hikey", "sw_label", "sw_last", "sw_lokey"]);
    for (const opcode of ["sw_previous", "sw_down", "sw_up", "sw_vel", "sw_lolast", "sw_hilast"]) expect(counts.has(opcode)).toBe(false);
  }, 60_000);
  it("resolves every sample of the six roots beside the program, which is the reference engine's rule", () => {
    const read = (path: string) => warTuba!.get(path);
    let references = 0;
    for (const name of warRoots) {
      const program = `Programs/${name}`;
      const expanded = expandIncludes(warTuba!.get(program)!, read, { path: program });
      const regions = parseSfz(expanded.text, { sources: expanded.sources });
      const unknown = regions.filter((region) => !/^\.\.\\Samples\\[^\\]+\.wav$/.test(region.sample));
      expect(unknown.map((region) => region.sample)).toEqual([]);
      expect(new Set(regions.map((region) => region.sourcePath)).size).toBeGreaterThan(1);
      references += regions.length;
    }
    expect(references).toBeGreaterThan(20_000);
  }, 60_000);
});
describe("sourcePath — which file declared a region", () => {
  it("names the included file for regions that came through an include, and the program for its own", () => {
    const files: Record<string, string> = { "Programs/root.sfz": '<region> sample=own.wav key=30\n#include "legato/art.sfz"\n', "Programs/legato/art.sfz": "<region> sample=..\\Samples\\a.wav key=60\n" };
    const expanded = expandIncludes(files["Programs/root.sfz"]!, (path) => files[path], { path: "Programs/root.sfz" });
    const regions = parseSfz(expanded.text, { sources: expanded.sources });
    expect(expanded.text.split("\n")).toHaveLength(expanded.sources.reduce((total, run) => total + (run.to - run.from), 0));
    expect(regions.map((region) => region.sourcePath)).toEqual(["Programs/root.sfz", "Programs/legato/art.sfz"]);
  });
  it("names the file an include brought into the middle of a line, and leaves the line itself with its own file", () => {
    const files: Record<string, string> = { "Data/vel.txt": "<group> lovel=1" };
    const expanded = expandIncludes('<group> #include "Data/vel.txt" hivel=26', (path) => files[path], { path: "Program.sfz" });
    expect(expanded.text).toBe("<group> <group> lovel=1 hivel=26");
    expect(expanded.sources).toHaveLength(1);
    expect(expanded.sources[0]!.file).toBe("Program.sfz");
  });
  it("is absent when the caller had no map, so 'declared in the program' is never invented", () => {
    const [region] = parseSfz("<region> sample=a.wav");
    expect(region!.sourcePath).toBeUndefined();
    const expanded = expandIncludes("<region> sample=a.wav", () => undefined, { path: "p.sfz" });
    expect(parseSfz(expanded.text, { sources: expanded.sources })[0]!.sourcePath).toBe("p.sfz");
  });
});
describe("sampleAssetForPath — the declaring-file reading is explicit, and the default is untouched", () => {
  const PROGRAM = "https://example.test/lib/Programs/root.sfz";
  const resolveAddress = (sample: string, declaredIn: string, programPath: string): string =>
    sampleAssetForPath(sample, { programUrl: PROGRAM, declaredIn, libraryPath: programPath }).url as string;
  it("resolves against the program by default, which is the reference engine's rule", () => {
    expect(sampleAssetForPath("..\\Samples\\a.wav", { programUrl: PROGRAM }).url).toBe("https://example.test/lib/Samples/a.wav");
    expect(sampleAssetForPath("..\\Samples\\a.wav", { programUrl: PROGRAM, declaredIn: "Programs/root.sfz" }).url).toBe("https://example.test/lib/Samples/a.wav");
  });
  it("gives the declaring file's own reading when declaredIn is passed, which is the explicit divergence", () => {
    expect(sampleAssetForPath("Samples\\take.wav", { programUrl: PROGRAM, declaredIn: "Programs/legato/art.sfz", libraryPath: "Programs/root.sfz" }).url).toBe("https://example.test/lib/Programs/legato/Samples/take.wav");
    expect(sampleAssetForPath("Samples\\take.wav", { programUrl: PROGRAM, declaredIn: "Programs/legato/art.sfz" }).url).toBe(
      "https://example.test/lib/Programs/Samples/take.wav"
    );
    expect(sampleAssetForPath("Samples\\take.wav", { programUrl: PROGRAM }).url).toBe("https://example.test/lib/Programs/Samples/take.wav");
  });
  it("keeps the assetId the path as written, whatever base was used to resolve it", () => {
    const asset = sampleAssetForPath("..\\Samples\\a.wav", { programUrl: PROGRAM, declaredIn: "Programs/legato/art.sfz" });
    expect(asset.assetId).toBe("..\\Samples\\a.wav");
    expect(asset.name).toBe("..\\Samples\\a.wav");
  });
  it("leaves an absolute path or a URL alone, because neither ever meant 'relative to the declaring file'", () => {
    const absolutes: string[] = ["/abs/take.wav", "https://cdn.test/take.wav", "C:\\shipped\\take.wav"];
    for (const maybe of absolutes) {
      const absolute = maybe!;
      const expected = absolute.startsWith("/") ? `https://example.test${absolute}` : absolute;
      const address = sampleAssetForPath(absolute, { programUrl: PROGRAM, declaredIn: "Programs/legato/art.sfz" }).url ?? "";
      expect(address.toUpperCase()).toBe(expected.toUpperCase());
    }
  });
  it("leaves a path that would climb past the library's root alone, rather than inventing an address", () => {
    expect(samplePathRelativeToProgram("..\\..\\..\\take.wav", "Programs/legato/art.sfz", "Programs/legato/art.sfz")).toBe("..\\..\\..\\take.wav");
    expect(sampleAssetForPath("..\\..\\..\\take.wav", { programUrl: PROGRAM, declaredIn: "Programs/legato/art.sfz" }).url).toBe(
      "https://example.test/take.wav"
    );
    expect(resolveAddress("..\\Samples\\take.wav", "Programs/legato/a.sfz", "Programs/1-solo.sfz")).toBe("https://example.test/lib/Programs/Samples/take.wav");
    expect(resolveAddress("Samples\\take.wav", "Programs/legato/a.sfz", "Programs/1-solo.sfz")).toBe(
      "https://example.test/lib/Programs/legato/Samples/take.wav"
    );
  });
  it("is the identity for a region the program itself declared, which is what keeps the shipped libraries unchanged", () => {
    expect(samplePathRelativeToProgram("..\\Samples\\a.wav", "Programs/root.sfz", "Programs/root.sfz")).toBe("../Samples/a.wav");
    expect(samplePathRelativeToProgram("Strings\\Violin\\a.wav", "CP80/CP80.sfz", "CP80/CP80.sfz")).toBe("Strings/Violin/a.wav");
    expect(sampleAssetForPath("Strings\\Violin\\a.wav", { programUrl: "https://example.test/lib/CP80/CP80.sfz" }).url).toBe(
      "https://example.test/lib/CP80/Strings/Violin/a.wav"
    );
    expect(resolveAddress("..\\Samples\\take.wav", "Programs/legato/art.sfz", "Programs/1-solo.sfz")).toBe("https://example.test/lib/Programs/Samples/take.wav");
    expect(resolveAddress("Samples\\take.wav", "Programs/legato/art.sfz", "Programs/1-solo.sfz")).toBe(
      "https://example.test/lib/Programs/legato/Samples/take.wav"
    );
  });
});
describe("resolveInstrumentNote — the provenance travels with the answering region", () => {
  it("reports the file that declared the region which answered", () => {
    const text = '<region> sample=own.wav key=30\n#include "legato/art.sfz"\n';
    const files: Record<string, string> = { "Programs/legato/art.sfz": "<region> sample=..\\Samples\\a.wav key=60\n" };
    const expanded = expandIncludes(text, (path) => files[path], { path: "Programs/root.sfz" });
    const asset = { assetId: "prov", sfz: { url: "https://example.test/lib/Programs/root.sfz" } };
    const resolution = resolveInstrumentNote(asset, expanded.text, 60, { sources: expanded.sources });
    expect(resolution.ok).toBe(true);
    expect(resolution.note!.sourcePath).toBe("Programs/legato/art.sfz");
    expect(sampleAssetForPath(resolution.note!.samplePath, { programUrl: asset.sfz.url, declaredIn: resolution.note!.sourcePath, libraryPath: "Programs/root.sfz" }).url).toBe("https://example.test/lib/Programs/Samples/a.wav");
  });
});
describe("the shipped virtuosity_drums fixtures are unchanged by provenance", () => {
  const ROOT = "src/test/fixtures/sfz/virtuosity-drums";
  const read = (relative: string) => {
    const full = join(ROOT, relative);
    return existsSync(full) ? readFileSync(full, "utf8") : undefined;
  };
  it("keeps every sample as written, and names the included file each came from", () => {
    const program = read("01-basic-kit.sfz")!;
    const expanded = expandIncludes(program, read, { path: "01-basic-kit.sfz" });
    const regions = parseSfz(expanded.text, { sources: expanded.sources });
    expect(regions.length).toBe(16);
    expect(regions.every((region) => region.sample.startsWith("../Samples/"))).toBe(true);
    const sources = new Set(regions.map((region) => region.sourcePath));
    expect(sources.has("mappings/kickmic/kick_snoff_map.sfz")).toBe(true);
    expect(sources.has("01-basic-kit.sfz")).toBe(false);
  });
  it("resolves the same note to the same path sample-for-sample", () => {
    const program = read("01-basic-kit.sfz")!;
    const expanded = expandIncludes(program, read, { path: "01-basic-kit.sfz" });
    const regions = parseSfz(expanded.text, { sources: expanded.sources });
    const answer = playbackForNote(regions, 35, { velocity: 100 });
    expect(answer).not.toBeNull();
    expect(answer!.sample).toBe(playbackForNote(parseSfz(expanded.text), 35, { velocity: 100 })!.sample);
    expect(answer!.switchState).toBeUndefined();
  });
});
