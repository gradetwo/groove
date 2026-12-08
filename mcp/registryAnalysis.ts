import path from "node:path";
import { getGenreLoudnessTrimDb } from "../src/data/genreMix";
import { loudnessReport } from "./exporting";
import { analyseWavFileIsolated } from "./render/analysis";
import { HEADLESS_POINTER_SENTENCE, headlessParameterDescription } from "./render/budget";
import { renderAudio } from "./render/worker";
import { flattenMcpArrangement, getMcpArrangement } from "./arrangement";
import type { NoteEvent } from "../src/types/arrangementV2";
import { runWithProgress } from "./render/progress";
import { ToolDefinition, estimateKey, failure } from "./toolKit";
import { z } from "zod";
export const ANALYSIS_TOOLS: ToolDefinition[] = [
  {
    name: "estimate_key",
    title: "Estimate an arrangement's key",
    description:
      "Estimate the key of an arrangement from **its notes** — a pitch-class histogram fitted against major and minor profiles — and report the tonic, the mode and the fit. It reads the composition rather than the audio on purpose. The notes are what the composer chose, while an FFT estimate of a loop with a kick on every beat is mostly a statement about the kick. Per-render loudness needs no tool: render_arrangement already returns gated loudness and true peak.",
    readOnly: true,
    inputSchema: { arrangementId: z.string().describe("the arrangement whose notes to read"), trackId: z.string().optional().describe("one track by id, or every track when omitted") },
    handler: (args) => {
      const arrangement = getMcpArrangement(String(args.arrangementId));
      if (arrangement === undefined) return failure(`unknown arrangement "${String(args.arrangementId)}"`);
      const wanted = args.trackId === undefined ? undefined : String(args.trackId);
      const tracks = Object.entries<NoteEvent[]>(arrangement.notesByTrack ?? {})
        .filter(([id]) => wanted === undefined || id === wanted)
        .map(([, notes]) => ({ pitch: notes.map((note) => note.pitch) }));
      if (tracks.length === 0) return failure("that arrangement holds no notes in the tracks named");
      return estimateKey({ tracks });
    },
  },
  {
    name: "normalize_loudness",
    title: "Render an arrangement to a target loudness",
    description:
      "Render an arrangement, measure it, compute the master trim that would reach a target integrated loudness, render again with it, and report both readings plus which bound decided the trim. The gain is capped by a true-peak ceiling, so the answer distinguishes reaching the target from reaching the ceiling. Returns the path of the normalized file. " +
      HEADLESS_POINTER_SENTENCE +
      " **Every pass of the loop runs on the host you chose, and the reply's `engine` names it**: with `passes: 1` (the default) this is one render and the choice is the same one `render_arrangement` offers; with more passes the loop is still the same host each time, so the trim is corrected against that host's own readings rather than mixing two engines. The measured host gap (1.03 dB band 3, 1.04 dB band 7, 1.612 LU) applies to the final file exactly as it does to a single render — what is *not* measured is a multi-pass loop whose rounds used different hosts, which this does not do.",
    readOnly: false,
    inputSchema: {
      arrangementId: z.string().describe("the arrangement to normalize"),
      targetLufs: z.number().min(-40).max(0).optional().describe("default −14, the usual streaming target"),
      truePeakCeilingDb: z.number().min(-12).max(0).optional().describe("default −1 dBTP, the usual delivery ceiling"),
      format: z.enum(["wav", "mp3"]).optional().describe("default wav"),
      sampleRate: z.number().int().min(8000).max(96000).optional(),
      channels: z.number().int().min(1).max(2).optional(),
      passes: z .number() .int() .min(1) .max(3) .optional()
        .describe(
          "how many measure-and-correct rounds to run inside this call; **default 1**, because each round is a full render and a client's 30-second RPC timeout is real. A second call continues from the trim this one reports"
        ),
      headless: z.boolean().optional().describe(headlessParameterDescription()),
    },
    handler: async (args, ctx) => {
      try {
        const { flattened } = flattenMcpArrangement(String(args.arrangementId));
        const target = (args.targetLufs as number | undefined) ?? -14;
        const ceiling = (args.truePeakCeilingDb as number | undefined) ?? -1;
        const format = (args.format as "wav" | "mp3" | undefined) ?? "wav";
        const analysis = {
          format,
          bars: 1,
          genreId: flattened.pattern.genre_id,
          nameSlug: String(args.arrangementId),
          ...(args.sampleRate ? { sampleRate: args.sampleRate as number } : {}),
          ...(args.channels ? { channels: args.channels as 1 | 2 } : {}),
          ...(args.headless === true ? { headless: true } : {}),
        };
        const baseTrimSeed = () => Number(getGenreLoudnessTrimDb(flattened.pattern.genre_id).toFixed(3));
        const render = (trimDb?: number) =>
          renderAudio(flattened.pattern, { ...analysis, ...(trimDb !== undefined ? { loudnessTrimDb: trimDb } : {}) });
        const reading = (result: Awaited<ReturnType<typeof renderAudio>>) => ({ integratedLufs: Number(result.integratedLufs.toFixed(3)), truePeakDb: Number(result.truePeakDb.toFixed(3)), path: result.path });
        const before = await runWithProgress(ctx?.progress, "measuring the arrangement", () => render());
        let best = { result: before, trimDb: baseTrimSeed(), lufs: before.integratedLufs };
        const attempts: Array<{ trimDb: number; integratedLufs: number; truePeakDb: number }> = [{ trimDb: best.trimDb, integratedLufs: before.integratedLufs, truePeakDb: before.truePeakDb }];
        const maxPasses = Math.max(1, Math.min(3, (args.passes as number | undefined) ?? 1));
        for (let round = 1; round < maxPasses; round += 1) {
          const residual = target - best.lufs;
          if (Math.abs(residual) <= 0.2) break;
          const headroom = ceiling - best.result.truePeakDb;
          const nextTrim = best.trimDb + Math.min(residual, headroom);
          const next = await runWithProgress(ctx?.progress, `pass ${round + 1}`, () => render(Number(nextTrim.toFixed(3))));
          best = { result: next, trimDb: Number(nextTrim.toFixed(3)), lufs: next.integratedLufs };
          attempts.push({ trimDb: best.trimDb, integratedLufs: next.integratedLufs, truePeakDb: next.truePeakDb });
        }
        const baseTrimDb = getGenreLoudnessTrimDb(flattened.pattern.genre_id);
        const previous = attempts.length >= 2 ? attempts[attempts.length - 2]! : attempts[0]!;
        const residual = target - previous.integratedLufs;
        const headroom = ceiling - previous.truePeakDb;
        const peakPinned =
          attempts.length >= 2 && attempts.every((attempt) => Math.abs(attempt.truePeakDb - attempts[0]!.truePeakDb) <= 0.05);
        const limitedBy = peakPinned && Math.abs(best.result.integratedLufs - target) > 0.2 ? "masterLimiter" : residual - headroom > 0.05 ? "truePeak" : "target";
        const after = best.result;
        return {
          peakHeadroom: Number.isFinite(headroom) ? Number(headroom.toFixed(3)) : null,
          arrangementId: String(args.arrangementId),
          targetLufs: target,
          truePeakCeilingDb: ceiling,
          engine: after.engine,
          before: reading(before),
          gainDb: Number((target - before.integratedLufs).toFixed(3)),
          baseTrimDb: Number(baseTrimDb.toFixed(3)),
          appliedTrimDb: best.trimDb,
          passes: attempts.length,
          converged: Math.abs((after.integratedLufs ?? 0) - target) <= 0.2,
          attempts,
          limitedBy,
          after: reading(after),
          nextTrimDb: best.trimDb,
          note:
            attempts.length < maxPasses ? "the loop stopped at the requested number of passes" :
            limitedBy === "target"
              ? "the trim reached the target; re-measure to confirm, and check the true peak is still under the ceiling"
              : limitedBy === "truePeak"
                ? `the true-peak ceiling capped the trim at ${best.trimDb.toFixed(3)} dB, so the target was not reachable without exceeding ${ceiling} dBTP — lower the target or accept the ceiling`
                : limitedBy === "masterLimiter"
                  ? `the true peak stayed at ${attempts[0]!.truePeakDb.toFixed(2)} dBTP across ${attempts.length} different trims and the reading settled at ${Number((after.integratedLufs - target).toFixed(2))} LU from the target — the master limiter is holding the output, so an upstream trim cannot set loudness on this chain. This is a property of the graph, measured, not a failure of the request`
                  : `the trim settled at ${best.trimDb.toFixed(3)} dB after ${attempts.length} pass(es), ${Number((after.integratedLufs - target).toFixed(2))} LU from the target — a further pass is worth trying`,
        };
      } catch (error) {
        return failure((error as Error).message);
      }
    },
  },
  {
    name: "spectral_balance",
    title: "Spectral balance of a rendered file",
    description:
      "The 13-band spectral shape of a WAV this server produced, with the bands named (sub, low, low-mid, mid, high-mid, high) rather than left as indices, plus the spectral centroid. This is the same fingerprint the timbre baseline uses, so a reading here is comparable with it. No browser needed. **The same measurement as `analyze_audio`**: both call one analysis, so calling both repeats it and only costs time. Ask for one of them.",
    readOnly: true,
    inputSchema: { path: z.string().describe("a .wav path this server produced") },
    handler: async (args) => {
      try {
        return await analyseWavFileIsolated(args.path as string);
      } catch (error) {
        return failure((error as Error).message);
      }
    },
  },
  {
    name: "get_loudness_report",
    title: "Loudness report",
    description: "The committed measurement for one genre, or the whole library's spread (min/median/max LUFS) with per-genre rows.",
    readOnly: true,
    inputSchema: { genreId: z.string().optional() },
    handler: (args) => loudnessReport(args.genreId as string | undefined),
  },
  {
    name: "analyze_audio",
    title: "Analyse a rendered WAV",
    description:
      "Dense material reports many discontinuities. The count is relative to the file's own median jump, so percussive and plucked mixes look busy without any click. Pass `loudnessAndSpectrumOnly` to skip that scan when only levels and colour are wanted. Measure a WAV this server produced. Gated loudness, true peak, pinned samples, discontinuity count **and where the worst one is** (`worstDiscontinuitySec`), stereo correlation, tail level and the 13-band spectral shape. No browser needed. **The position is what makes the count useful**: a whole-file count is dominated by the music's own transients. To ask whether these are splice clicks at your section boundaries. Compare that position against the arrangement's own boundaries: `get_arrangement` reports its bars and its tempo, and v2 has no sections. This tool counts; the arrangement says where the joins are. **A render already returns its own gated loudness and true peak for either format** — reach for this only when the extra metrics are what you want, not to measure a file you just rendered.",
    readOnly: true,
    inputSchema: {
      path: z.string().describe("a .wav path this server produced; the analyser decodes the app's own 16-bit PCM — there is no MP3 decoder here, because a render already reports its loudness and true peak"),
      loudnessAndSpectrumOnly: z.boolean().optional().describe("skip the per-sample discontinuity scan: loudness, peaks, correlation and the 13-band shape only, with the three discontinuity fields absent rather than zero"),
    },
    handler: async (args, ctx) => {
      try {
        return await runWithProgress(ctx?.progress, "analysing the rendered file", async () =>
          analyseWavFileIsolated(String(args.path), { discontinuities: args.loudnessAndSpectrumOnly !== true })
        );
      } catch (error) {
        return failure(`could not analyse "${String(args.path)}": ${(error as Error).message}`);
      }
    },
  },
];
