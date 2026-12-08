import { describe, expect, it } from "vitest";
import { expandIncludes } from "../audio/sfz/includes";
import { parseSfz } from "../audio/sfz/parse";
const files = (map: Record<string, string>) => (path: string) => map[path];
describe("expandIncludes", () => {
  it("expands one include in place, so the regions land where the directive sat", () => {
    const result = expandIncludes('a\n#include "keymap.sfz"\nb', files({ "keymap.sfz": "<region> sample=kick.wav" }));
    expect(result.problems).toEqual([]);
    expect(result.included).toEqual(["keymap.sfz"]);
    expect(result.text).toBe("a\n<region> sample=kick.wav\nb");
  });
  it("resolves a nested include against the main program, which is what the format states", () => {
    const result = expandIncludes('#include "keymaps/basic.sfz"', files({ "keymaps/basic.sfz": '#include "deep/more.sfz"', "deep/more.sfz": "<region> sample=snare.wav" }));
    expect(result.problems).toEqual([]);
    expect(result.included).toEqual(["keymaps/basic.sfz", "deep/more.sfz"]);
    expect(result.text).toBe("<region> sample=snare.wav");
  });
  it("reports a cycle instead of recursing forever", () => {
    const result = expandIncludes('#include "a.sfz"', files({ "a.sfz": '#include "b.sfz"', "b.sfz": '#include "a.sfz"' }));
    expect(result.problems.join("\n")).toMatch(/circular include of "a\.sfz"/);
    expect(result.problems.join("\n")).toMatch(/a\.sfz → b\.sfz/);
  });
  it("names a file it could not find, and stops rather than guessing", () => {
    const result = expandIncludes('#include "missing.sfz"', files({}));
    expect(result.text).toBe("");
    expect(result.problems).toEqual(['<root>:1: included file "missing.sfz" was not found']);
  });
  it("returns text with no include character for character unchanged, and still parses to regions", () => {
    const plain = "<global> tune=10\n<region> sample=a.wav pitch_keycenter=60\n";
    const result = expandIncludes(plain, files({}));
    expect(result.problems).toEqual([]);
    expect(result.text).toBe(plain);
    expect(result.included).toEqual([]);
    const expanded = expandIncludes('#include "k.sfz"', files({ "k.sfz": "<region> sample=kick.wav pitch_keycenter=36" }));
    expect(parseSfz(expanded.text)).toHaveLength(1);
  });
});
describe("expandIncludes — the real library's resolution rule", () => {
  it("reads the include from the main program's directory, which is where the real library put it", () => {
    const files = (map: Record<string, string>) => (path: string) => map[path];
    const result = expandIncludes('#include "keymaps/kickmic_basic.sfz"', files({ "Programs/keymaps/kickmic_basic.sfz": '#include "mappings/kick_dampen.sfz"', "Programs/mappings/kick_dampen.sfz": "<region> sample=kick.wav" }), { path: "Programs/01-basic-kit.sfz" });
    expect(result.problems).toEqual([]);
    expect(result.included).toEqual(["Programs/keymaps/kickmic_basic.sfz", "Programs/mappings/kick_dampen.sfz"]);
    expect(result.text).toContain("sample=kick.wav");
  });
  it("does not enter the including file's own directory, even when a file sits there", () => {
    const files = (map: Record<string, string>) => (path: string) => map[path];
    const asked: string[] = [];
    const recording = (map: Record<string, string>) => (path: string) => {
      asked.push(path);
      return map[path];
    };
    const result = expandIncludes('#include "keymaps/keymap.sfz"', recording({ "Programs/keymaps/keymap.sfz": '#include "shared.sfz"', "Programs/keymaps/shared.sfz": "<region> sample=local.wav", "Programs/shared.sfz": "<region> sample=root.wav" }), { path: "Programs/01-basic-kit.sfz" });
    expect(result.included).toEqual(["Programs/keymaps/keymap.sfz", "Programs/shared.sfz"]);
    expect(result.text).toContain("sample=root.wav");
    expect(asked, "the file-relative reading must not be probed").not.toContain("Programs/keymaps/shared.sfz");
  });
});
describe("expandIncludes — defines and substitution", () => {
  it("substitutes a variable defined earlier in the same file", () => {
    const result = expandIncludes("#define $KEY 36\n<region> key=$KEY", files({}));
    expect(result.problems).toEqual([]);
    expect(result.text).toBe("<region> key=36");
  });
  it("carries a definition into a file reached later in the tree, which is the real library's shape", () => {
    const result = expandIncludes('#define $KICK 36\n#include "mappings/kick.sfz"', files({ "Programs/mappings/kick.sfz": "<group>\nkey=$KICK" }), { path: "Programs/01.sfz" });
    expect(result.problems).toEqual([]);
    expect(result.text).toContain("key=36");
  });
  it("leaves an undefined variable untouched, so the region stays unselectable rather than defaulting", () => {
    const result = expandIncludes("<region> key=$NEVER_DEFINED", files({}));
    expect(result.text).toBe("<region> key=$NEVER_DEFINED");
    const [region] = parseSfz(result.text);
    expect(region!.unresolved).toEqual(["$NEVER_DEFINED"]);
  });
  it("does not change text that has neither a define nor an include", () => {
    const plain = "<global> tune=10\n<region> sample=a.wav\n";
    expect(expandIncludes(plain, files({})).text).toBe(plain);
  });
});
describe("expandIncludes — comments on directives", () => {
  it("still reads a define that carries a trailing comment", () => {
    const result = expandIncludes("#define $KEY 36 //GM splash cymbal key\n<region> key=$KEY", files({}));
    expect(result.problems).toEqual([]);
    expect(result.text).toBe("<region> key=36");
  });
  it("still reads an include that carries a trailing comment", () => {
    const result = expandIncludes('#include "k.sfz" // the keymap\n', files({ "k.sfz": "<region> sample=a.wav" }));
    expect(result.problems).toEqual([]);
    expect(result.text).toContain("sample=a.wav");
  });
});
describe("expandIncludes — CRLF files", () => {
  it("reads a define and an include from a file with Windows line endings", () => {
    const crlf = "#define $KEY 36 //GM splash cymbal key\r\n#include \"k.sfz\"\r\n<region> key=$KEY\r\n";
    const result = expandIncludes(crlf, files({ "k.sfz": "<region> sample=a.wav\r\n" }));
    expect(result.problems).toEqual([]);
    expect(result.text).toContain("key=36");
    expect(result.text).toContain("sample=a.wav");
    expect(result.text.includes("\r")).toBe(false);
  });
});
describe("the expander reports the files it read", () => {
  it("names nested includes, so a mirror can mirror exactly them", () => {
    const files: Record<string, string> = { "entry.sfz": '<region> sample=a.wav key=38\n#include "a.sfz"\n', "a.sfz": '<region> sample=b.wav key=39\n#include "b.sfz"\n', "b.sfz": "<region> sample=c.wav key=40\n" };
    const result = expandIncludes(files["entry.sfz"]!, (path) => files[path], { path: "entry.sfz" });
    expect(result.included).toContain("a.sfz");
    expect(result.included).toContain("b.sfz");
    expect(result.problems).toEqual([]);
  });
});
describe("the expander reports what it could not read", () => {
  it("lists a missing include by path, once, and still explains it", () => {
    const result = expandIncludes('<region> sample=a.wav key=38\n#include "gone.sfz"\n#include "gone.sfz"\n', () => undefined, { path: "entry.sfz" });
    expect(result.missing).toEqual(["gone.sfz"]);
    expect(result.problems.join("\n")).toMatch(/gone\.sfz/);
  });
  it("reports nothing missing when everything resolves", () => {
    const files: Record<string, string> = { "entry.sfz": '#include "a.sfz"\n', "a.sfz": "<region> sample=a.wav key=38\n" };
    const result = expandIncludes(files["entry.sfz"]!, (path) => files[path], { path: "entry.sfz" });
    expect(result.missing).toEqual([]);
    expect(result.problems).toEqual([]);
  });
});
describe("missing paths propagate out of nested includes", () => {
  it("reports a missing include two levels down, not just the first level", () => {
    const files: Record<string, string> = { "entry.sfz": '#include "a.sfz"\n', "a.sfz": '#include "b.sfz"\n' };
    const result = expandIncludes(files["entry.sfz"]!, (path) => files[path], { path: "entry.sfz" });
    expect(result.missing).toContain("b.sfz");
  });
});
describe("expandIncludes — one base, so no doubled path is ever asked for", () => {
  const files = (map: Record<string, string>) => (path: string) => map[path];
  it("asks for the MTG-shaped path once, and never for the doubled spelling", () => {
    const asked: string[] = [];
    const recording = (map: Record<string, string>) => (path: string) => {
      asked.push(path);
      return map[path];
    };
    const result = expandIncludes('#include "Data/group_ten.txt"', recording({ "MTG Solo Saxophones/Data/group_ten.txt": '#include "Data/ten_f_rr2.txt"', "MTG Solo Saxophones/Data/ten_f_rr2.txt": "<region> sample=ten_f_02.flac" }), { path: "MTG Solo Saxophones/MTG Tenor Sax.sfz" });
    expect(result.included).toEqual(["MTG Solo Saxophones/Data/group_ten.txt", "MTG Solo Saxophones/Data/ten_f_rr2.txt"]);
    expect(result.text).toContain("sample=ten_f_02.flac");
    expect(asked).toContain("MTG Solo Saxophones/Data/ten_f_rr2.txt");
    expect(asked).not.toContain("MTG Solo Saxophones/Data/Data/ten_f_rr2.txt");
    expect(result.missing).toEqual([]);
  });
  it("reports one path per unresolvable include, never two readings of the same line", () => {
    const files: Record<string, string> = { "MTG Solo Saxophones/Data/group_ten.txt": '#include "Data/ten_f_rr2.txt"' };
    const result = expandIncludes('#include "Data/group_ten.txt"', (path) => files[path], { path: "MTG Solo Saxophones/MTG Tenor Sax.sfz" });
    expect(result.missing).toEqual(["MTG Solo Saxophones/Data/ten_f_rr2.txt"]);
    expect(result.missing.some((path) => path.includes("/Data/Data/")), "no doubled reading may reach the fetch list").toBe(false);
  });
  it("reads a doubled spelling only when the library really wrote one", () => {
    const result = expandIncludes('#include "mappings/mappings/x.sfz"', files({ "Programs/mappings/mappings/x.sfz": "<region> sample=x.wav" }), { path: "Programs/01-basic-kit.sfz" });
    expect(result.text).toContain("sample=x.wav");
    expect(result.problems).toEqual([]);
  });
});
describe("expandIncludes — includes inside a line", () => {
  const files = (map: Record<string, string>) => (path: string) => map[path];
  it("replaces an include in place and keeps the rest of the line", () => {
    const result = expandIncludes('<group> #include "Data/vel_01.txt" lovel=1 hivel=26 #include "Data/region.txt"', files({ "Data/vel_01.txt": "amp_velcurve_1=0.2", "Data/region.txt": "<region> sample=a.wav" }), { path: "Program.instrument.sfz" });
    expect(result.problems).toEqual([]);
    expect(result.included).toEqual(["Data/vel_01.txt", "Data/region.txt"]);
    expect(result.text).toBe("<group> amp_velcurve_1=0.2 lovel=1 hivel=26 <region> sample=a.wav");
  });
  it("still expands an include that owns its line, which is the common case", () => {
    const result = expandIncludes('#include "a.sfz"', files({ "a.sfz": "<region> sample=a.wav" }), { path: "p.sfz" });
    expect(result.text).toBe("<region> sample=a.wav");
  });
  it("reports a missing include without losing the line it was on", () => {
    const result = expandIncludes('<group> #include "gone.sfz" lovel=1', files({}), { path: "p.sfz" });
    expect(result.missing).toEqual(["gone.sfz"]);
    expect(result.text).toBe("<group>  lovel=1");
    expect(result.problems.join(" ")).toContain("gone.sfz");
  });
});
