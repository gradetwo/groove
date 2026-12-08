import os from "node:os";
import path from "node:path";
import { validateGroovePackage } from "../src/features/sequencer/projectDb";
import { collectDebugBundle } from "./debugBundle";
import { arrangementFromPackage, buildArrangementPackage, songFromPackage } from "../src/features/sequencer/arrangementPackage";
import { getMcpArrangement, putMcpArrangement } from "./arrangement";
import { ToolDefinition, failure } from "./toolKit";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { CLIP_SLOTS } from "../src/types/song";
export const FILE_TOOLS: ToolDefinition[] = [
  {
    name: "export_groove",
    title: "Export an arrangement as a .groove project package",
    description:
      "Write an arrangement as a validated .groove package under GROOVE_MCP_OUT, carrying its tracks, notes, takes, bars and tempo map. This is the composition-to-project path: the package is what the app imports, and validateGroovePackage checks it before anything is written.",
    readOnly: false,
    inputSchema: {
      arrangementId: z.string().describe("the arrangement to write, by id"),
      outputDir: z.string().optional().describe("where to write it; defaults to GROOVE_MCP_OUT"),
      song: z
        .object({
          chain: z.array(z.enum(CLIP_SLOTS)).min(1).describe("the order sections play in, by clip slot"),
          sections: z
            .array(
              z.object({
                id: z.string().min(1).describe("stable id, so a reader can reference a section"),
                slot: z.enum(CLIP_SLOTS).describe("which clip this section plays"),
                bars: z.number().int().min(1).describe("how many bars the section lasts"),
                mute: z.array(z.string()).optional().describe("track ids silenced in this section"),
              })
            )
            .min(1),
        })
        .optional()
        .describe("the project's song structure, when it has one"),
    },
    handler: (args) => {
      try {
        const arrangement = getMcpArrangement(String(args.arrangementId));
        if (!arrangement) return failure(`unknown arrangementId "${String(args.arrangementId)}"`);
        const pkg = buildArrangementPackage(arrangement, undefined, undefined, args.song as never);
        const dir = (args.outputDir as string | undefined) || process.env.GROOVE_MCP_OUT || mkdtempSync(path.join(os.tmpdir(), "groove-mcp-"));
        mkdirSync(dir, { recursive: true });
        const slug = String(args.arrangementId) .normalize("NFKC") .replace(/[\s/\\:*?"<>|]+/g, "-") .replace(/\p{Cc}/gu, "") .replace(/^[.-]+|[.-]+$/g, "") .slice(0, 40);
        const file = path.join(dir, `${slug || "arrangement"}.groove`);
        const json = `${JSON.stringify(pkg, null, 2)}\n`;
        writeFileSync(file, json);
        return {
          path: file,
          filename: path.basename(file),
          bytes: Buffer.byteLength(json),
          version: 2,
          format: pkg.format,
          tracks: arrangement.tracks.length,
          sections: pkg.song?.sections.length ?? 0,
        };
      } catch (error) {
        return failure((error as Error).message);
      }
    },
  },
  {
    name: "import_groove",
    title: "Load a .groove package as an arrangement",
    description:
      "Read a .groove package from disk, validate it with the app's own validator, and load it as an arrangement. A package that carries the older shape is refused rather than half read. The reply names the new arrangement's id.",
    readOnly: false,
    inputSchema: { path: z.string().describe("a .groove file under GROOVE_MCP_OUT (or anywhere readable)") },
    handler: (args) => {
      try {
        const file = args.path as string;
        if (!existsSync(file)) return failure(`no such file: ${file}`);
        const parsed = JSON.parse(readFileSync(file, "utf8")) as unknown;
        const carried = arrangementFromPackage(parsed);
        const song = songFromPackage(parsed);
        const summary = putMcpArrangement(carried);
        return { arrangementId: summary.arrangementId, tracks: summary.trackCount, bars: summary.bars, sections: song?.sections.length ?? 0, chain: song?.chain.length ?? 0 };
      } catch (error) {
        return failure((error as Error).message);
      }
    },
  },
  {
    name: "collect_debug_bundle",
    title: "Collect what a problem needs, as one file to send",
    description:
      "Write one self-describing `.tar.gz` archive for a problem report. It carries the version, the platform and Node. It carries how many tools, resources and prompts are declared. It carries the measured render costs the tool prose quotes. It says whether the output directory variable is set, never its value. It carries the note you pass, and the arrangement when given one. It carries any related files, under a size ceiling. The collection is a whitelist. No home directory paths, no tokens, no environment dump, no work content. Anything it cannot collect it lists in `omissions` with the reason. Read-only: it changes no arrangement. The reply names the file's absolute path and its byte count.",
    readOnly: true,
    inputSchema: {
      outputDir: z.string().optional().describe("where to write it; defaults to GROOVE_MCP_OUT, then a temporary directory"),
      note: z .string() .max(500) .optional() .describe("what you saw, in your own words — the one thing no instrument records"),
      arrangementId: z .string() .optional() .describe("the arrangement to put in the archive, so the fault can be reproduced from the work itself"),
    },
    handler: (args) => {
      try {
        const arrangement = args.arrangementId ? getMcpArrangement(String(args.arrangementId)) : undefined;
        if (args.arrangementId && !arrangement) {
          return failure(`unknown arrangementId "${String(args.arrangementId)}" — the archive would not carry the work`);
        }
        return collectDebugBundle({ outputDir: args.outputDir as string | undefined, note: args.note as string | undefined, arrangement });
      } catch (error) {
        return failure((error as Error).message);
      }
    },
  },
];
