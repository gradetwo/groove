import { describe, expect, it } from "vitest";
import { readdirSync } from "node:fs";
import { PROMPTS, RESOURCES, TOOLS } from "../../mcp/registry";
interface Capability { surface: string; feature: string; tools?: string[]; resources?: string[]; prompts?: string[]; reason?: string; }
const CAPABILITIES: Capability[] = [
  {
    surface: "AnalyzerView",
    feature: "look at a sound: spectrum, loudness, key",
    tools: ["analyze_audio", "spectral_balance", "estimate_key", "get_loudness_report"],
    resources: ["groove://loudness"],
  },
  {
    surface: "ChallengeView",
    feature: "practise against a plan",
    prompts: ["practice_plan"],
    reason: "the practice plan is reachable as a prompt; rank and streak are a record of a person's own playing rather than of the music",
  },
  {
    surface: "ChordProgressionsView",
    feature: "find, hear and export progressions; arpeggiate or strum them",
    tools: ["list_chord_progressions", "get_chord_progression", "suggest_progression"],
  },
  { surface: "CompareView", feature: "compare two genres, side by side", tools: ["compare_genres"] },
  {
    surface: "CustomGenreMakerView",
    feature: "fork a genre and save your own",
    tools: ["list_genres", "get_genre", "list_custom_genres", "get_custom_genre", "save_custom_genre", "delete_custom_genre", "duplicate_custom_genre"],
    reason: "saving now works, but into the server's own process-local store: an agent cannot reach the genres saved in the browser's IndexedDB, and what it saves for the session does not survive a restart",
  },
  {
    surface: "ExploreListView",
    feature: "browse and search the library",
    tools: ["list_genres", "search_genres", "list_categories"],
    resources: ["groove://genres"],
  },
  { surface: "GalaxyView", feature: "see how genres relate", tools: ["get_genre_relations"] },
  {
    surface: "GenreDetailView",
    feature: "read one genre's recipe and hear it",
    tools: ["get_genre"],
    resources: ["groove://genre/{id}", "groove://examples/{genre}"],
    prompts: ["explain_genre", "compose_groove"],
  },
  {
    surface: "HardwareConsoleView",
    feature: "play the console's controls while it sounds",
    tools: [],
    prompts: ["compose_groove"],
    reason: "the console edits live playback parameters rather than stored state; the pattern it plays is reachable",
  },
  {
    surface: "HorizontalTimelineView",
    feature: "arrange sections along a horizontal timeline",
    tools: ["create_arrangement", "add_arrangement_track", "set_arrangement_track_steps", "get_arrangement", "undo_arrangement"],
  },
  { surface: "VerticalTimelineView", feature: "the same arrangement, stacked", tools: ["get_arrangement", "set_arrangement_track_steps", "add_arrangement_track"] },
  {
    surface: "KickAnatomyView",
    feature: "design a kick drum's own sound",
    tools: [],
    prompts: ["compose_groove"],
    reason: "the anatomy editor writes live synth parameters; the pattern that results is reachable, the individual parameter is not",
  },
  {
    surface: "MasterclassView",
    feature: "learn from worked examples",
    tools: ["list_masterclasses", "get_example"],
    resources: ["groove://masterclasses", "groove://examples/{genre}"],
  },
  {
    surface: "NewProjectView",
    feature: "the arrangement: tracks, notes, instruments, mixing",
    tools: [
      "create_arrangement",
      "add_arrangement_track",
      "add_arrangement_note",
      "move_arrangement_note",
      "remove_arrangement_note",
      "set_arrangement_note_length",
      "set_arrangement_region",
      "set_arrangement_bars",
      "set_arrangement_track_gain",
      "set_arrangement_track_pan",
      "set_arrangement_track_asset",
      "list_arrangement_instruments",
      "render_arrangement",
    ],
  },
  { surface: "StudioView", feature: "the pattern studio: lanes, clips, inserts, mixing", tools: [], prompts: ["compose_groove", "compose_with_examples"] },
  {
    surface: "arrangement: audition and editors",
    feature: "press keys to hear an instrument; write notes in the roll; read the score",
    tools: ["render_arrangement", "export_arrangement_musicxml", "import_arrangement_musicxml"],
    reason: "the keyboard, the roll and the score are input and display surfaces over the note model, which the tools do reach; the surfaces themselves have nothing of their own to expose",
  },
  {
    surface: "sharing and export",
    feature: "share a link; export a song, a pattern or a score",
    tools: ["export_groove", "import_groove", "export_arrangement_midi", "export_arrangement_ableton", "export_arrangement_musicxml", "export_arrangement_midi"],
    resources: ["groove://changelog", "groove://docs"],
  },
  { surface: "loudness and rendering", feature: "measure, normalise and render audio", tools: ["normalize_loudness", "get_loudness_report", "render_arrangement"] },
  { surface: "voice", feature: "write and check a vocal line", tools: ["synthesize_vocal", "set_arrangement_vocal_melody", "validate_prosody"] },
];
const toolNames = new Set(TOOLS.map((tool) => tool.name));
const resourceUris = new Set(RESOURCES.map((resource) => resource.uri));
const promptNames = new Set(PROMPTS.map((prompt) => prompt.name));
describe("MCP · what an agent can reach of what the app can do", () => {
  it("gives every view in the app a row, so a new screen cannot go unasked", () => {
    const views = readdirSync("src/views")
      .filter((name) => name.endsWith(".tsx"))
      .map((name) => name.replace(/\.tsx$/, ""));
    const mapped = new Set(CAPABILITIES.map((entry) => entry.surface));
    const missing = views.filter((view) => !mapped.has(view));
    expect(missing, `these views have no MCP row: ${missing.join(", ")} — say what an agent can do there, or why nothing can`).toEqual([]);
  });
  it("names tools, resources and prompts that exist, each in its own list", () => {
    const wrong: string[] = [];
    for (const capability of CAPABILITIES) {
      for (const tool of capability.tools ?? []) if (!toolNames.has(tool)) wrong.push(`${capability.surface} → tool ${tool}`);
      for (const uri of capability.resources ?? []) if (!resourceUris.has(uri)) wrong.push(`${capability.surface} → resource ${uri}`);
      for (const prompt of capability.prompts ?? []) if (!promptNames.has(prompt)) wrong.push(`${capability.surface} → prompt ${prompt}`);
    }
    expect(wrong, `these rows name something that does not exist in that list: ${wrong.join(", ")}`).toEqual([]);
  });
  it("says why when a surface has nothing of its own, rather than leaving it blank", () => {
    const unexplained = CAPABILITIES.filter((entry) => (entry.tools ?? []).length === 0 && (entry.resources ?? []).length === 0 && (entry.prompts ?? []).length === 0 && !entry.reason).map(
      (entry) => entry.surface
    );
    expect(unexplained).toEqual([]);
  });
  it("covers the surfaces that are not views, because the question is about features and not about files", () => {
    const surfaces = CAPABILITIES.map((entry) => entry.surface);
    for (const surface of ["arrangement: audition and editors", "sharing and export", "loudness and rendering", "voice"]) {
      expect(surfaces).toContain(surface);
    }
  });
  it("报告每个能力面的覆盖情况，供人核对", () => {
    const rows = CAPABILITIES.map((entry) => {
      const parts = [
        ...(entry.tools ?? []).map((name) => `tool:${name}`),
        ...(entry.resources ?? []).map((uri) => `resource:${uri}`),
        ...(entry.prompts ?? []).map((name) => `prompt:${name}`),
      ];
      return `   ${entry.surface.padEnd(28)} ${parts.length > 0 ? parts.join(" ") : `—— ${entry.reason}`}`;
    });
    console.log(`\n能力覆盖（${CAPABILITIES.length} 个能力面）:\n${rows.join("\n")}\n`);
    expect(CAPABILITIES.length).toBeGreaterThan(0);
  });
});
