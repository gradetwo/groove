import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { audioDurationSeconds } from "../../scripts/lib/audio_duration.mjs";
import { mirrorFiles } from "../../scripts/lib/mirror.mjs";
import { samplePathsFor } from "../audio/sfz/mirrorPlan";
import { expandIncludes } from "../audio/sfz/includes";
import { parseSfz, readControlDefaults, unresolvedVariables } from "../audio/sfz/parse";
import { regionsAtCc } from "../audio/sfz/ccGate";
import { playbackForNote } from "../audio/sfz/regionPlayback";
const REPO = "sfzinstruments/virtuosity_drums";
const PIN = "9f04cf9a7345";
const EXPECTED = {
  includes: 126,
  regions: 1676,
  unresolvedRegions: 0,
  notes: {
    35: "kickmic_kick_snoff_vl4_rr1.flac",
    36: "kickmic_kick_snon_vl4_rr1.flac",
    38: "kickmic_snare_center_vl29.flac",
    42: "kickmic_hh_closed_vl4_rr1.flac",
    46: "kickmic_hh_open_vl4_rr1.flac",
    49: "kickmic_crash_crash_vl3_rr1.flac",
    55: "kickmic_flatride_crash_vl4.flac",
    57: "kickmic_crash_sizzle_vl3_rr1.flac",
  },
};
async function fetchSfzTree(): Promise<Map<string, string> | null> {
  try {
    const tree = await fetch(`https://api.github.com/repos/${REPO}/git/trees/${PIN}?recursive=1`, { headers: { accept: "application/vnd.github+json" } });
    if (!tree.ok) return null;
    const listing = (await tree.json()) as { tree?: Array<{ path: string }> };
    const paths = (listing.tree ?? []).map((entry) => entry.path).filter((path) => path.startsWith("Programs/") && path.endsWith(".sfz"));
    const files = new Map<string, string>();
    for (let start = 0; start < paths.length; start += 25) {
      const batch = paths.slice(start, start + 25);
      const bodies = await Promise.all(
        batch.map(async (path) => {
          const response = await fetch(`https://raw.githubusercontent.com/${REPO}/${PIN}/${path}`);
          return response.ok ? ([path, await response.text()] as const) : null;
        })
      );
      for (const body of bodies) if (body) files.set(body[0], body[1]);
    }
    return files.size > 0 ? files : null;
  } catch {
    return null;
  }
}
const files = await fetchSfzTree();
describe.skipIf(files === null)("a real library, read end to end", () => {
  it("reads the whole include chain and every variable, and maps the drum notes the library intends", () => {
    const read = (path: string) => files!.get(path);
    const program = files!.get("Programs/01-basic-kit.sfz");
    expect(program, "the pinned entry program was not fetched").toBeDefined();
    const expanded = expandIncludes(program!, read, { path: "Programs/01-basic-kit.sfz" });
    const regions = parseSfz(expanded.text);
    const report = unresolvedVariables(regions);
    expect({ includes: expanded.included.length, regions: regions.length, unresolvedRegions: report.regions, problems: expanded.problems.length }).toEqual({ includes: EXPECTED.includes, regions: EXPECTED.regions, unresolvedRegions: EXPECTED.unresolvedRegions, problems: 0 });
    const audible = regionsAtCc(regions, readControlDefaults(expanded.text));
    expect(audible.length, "every region must sound at the file's declared controller values").toBe(regions.length);
    for (const [note, sample] of Object.entries(EXPECTED.notes)) {
      const playback = playbackForNote(regions, Number(note));
      expect(playback, `note ${note} must resolve`).not.toBeNull();
      expect(playback!.sample.split("/").pop(), `note ${note} resolves to the wrong sample`).toBe(sample);
      const region = regions.find((candidate) => candidate.lokey === Number(note) && candidate.hikey === Number(note));
      expect(region?.pitchKeycenter, `note ${note} must not set a key centre`).toBeUndefined();
      expect(playback!.ratio, `note ${note}: the ratio must come from its own tuning and nothing else`).toBeCloseTo(
        Math.pow(2, (region?.tuneCents ?? 0) / 1200),
        6
      );
    }
  });
  it("says the pin it read, so a failure identifies the data rather than only the code", () => {
    expect(PIN).toMatch(/^[0-9a-f]{12,40}$/);
    expect(files!.size).toBeGreaterThan(400);
  });
});
describe.skipIf(files === null)("the mirror chain on a real library", () => {
  it("plans the files, fetches two of them, and measures their durations", async (ctx) => {
    const read = (path: string) => files!.get(path);
    const program = files!.get("Programs/01-basic-kit.sfz")!;
    const expanded = expandIncludes(program, read, { path: "Programs/01-basic-kit.sfz" });
    const plan = samplePathsFor(parseSfz(expanded.text), "Programs/01-basic-kit.sfz");
    expect(plan.length).toBe(1660);
    expect(plan.some((file) => file.path.includes("*silence"))).toBe(true);
    const wanted = plan.filter((file) => /kickmic_(snare_center_vl29|kick_snoff_vl4_rr1)\.flac$/.test(file.path));
    expect(wanted).toHaveLength(2);
    const result = await mirrorFiles({
      plan: wanted,
      baseUrl: `https://raw.githubusercontent.com/${REPO}/${PIN}`,
      expected: new Map(),
    });
    expect(result.problems).toEqual([]);
    expect(result.fetched).toBe(2);
    const hasFfprobe = (() => {
      try {
        execFileSync("ffprobe", ["-version"], { encoding: "utf8", stdio: "ignore" });
        return true;
      } catch {
        return false;
      }
    })();
    if (!hasFfprobe) {
      console.log("   mirror chain : skipped — ffprobe is not installed, so durations cannot be measured here");
      ctx.skip();
      return;
    }
    const durations: string[] = [];
    for (const file of wanted) {
      const path = `/tmp/vd-mirror/${file.path}`;
      const response = await fetch(`https://raw.githubusercontent.com/${REPO}/${PIN}/${file.path}`);
      if (!response.ok) {
        console.log(`   mirror chain : skipped — the sample fetch answered ${response.status}`);
        ctx.skip();
        return;
      }
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, Buffer.from(await response.arrayBuffer()));
      const measured = audioDurationSeconds(path, { run: (command, args) => execFileSync(command, args, { encoding: "utf8" }) });
      durations.push(`${file.path.split("/").pop()}:${measured.seconds.toFixed(4)}s`);
      expect(measured.seconds).toBeGreaterThan(0);
    }
    expect(durations.join(" ")).toMatch(/kickmic_snare_center_vl29\.flac:1\.9340s/);
    expect(durations.join(" ")).toMatch(/kickmic_kick_snoff_vl4_rr1\.flac:3\.0857s/);
    console.log(`   mirror chain : ${plan.length} files planned, 2 fetched and verified, durations ${durations.join(" ")}`);
  });
});
