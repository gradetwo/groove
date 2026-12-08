import path from "node:path";
import { legatoGapNote, legatoGapsFor } from "../src/data/legatoGaps";
import { chordChangeReattackNote, chordChangeReattacks } from "../src/data/stringTechniques";
import { flattenMcpArrangement, getMcpArrangement, summariseArrangement, makeDryPattern, makeDryEffectsOverrides, effectsOverridesForRender, masterSettingsForRender } from "./arrangement";
import { audioLaneReplyFields } from "./pattern";
import { HEADLESS_POINTER_SENTENCE, headlessParameterDescription, renderBudgetSentence, renderCostSentence } from "./render/budget";
import { auditionInstrumentNote, renderStems } from "./render/worker";
import { ToolDefinition, failure } from "./toolKit";
import { z } from "zod";
export const RENDER_TOOLS: ToolDefinition[] = [
  {
    name: "render_instrument_note",
    title: "Sound one instrument note and say which sample answered",
    description:
      "Render **one note** of one instrument through the app's own sampler. Report what the library did with it. Which sample file answered, at what playback ratio, its root key, its choke group, whether the file calls it a one-shot. Its note-polyphony cap. Use it to answer the question a whole-mix render cannot. *Does this library resolve. Does it do what its file says?* A note that renders silent is reported as a result with its resolved sample path. Silence has two readings, because a silent note with a sample path is a gain problem. A silent note without one is a library that did not resolve. " +
      HEADLESS_POINTER_SENTENCE +
      " The note is resolved and rendered through the **same `loadNote` and the same loader** on either host — `createSampleLoader` over `browserSampleDecoder`, which is the loader `renderPatternOffline` already builds on the Node host — so what `headless` changes is the engine and not the resolution, and the reply's `engine` says which one answered.",
    readOnly: false,
    inputSchema: {
      assetId: z.string().describe("an instrument from `list_arrangement_instruments`"),
      midi: z.number().int().min(0).max(127),
      seconds: z.number().min(0.1).max(10).optional().describe("how much to render; default 2"),
      gainDb: z.number().min(-60).max(12).optional().describe("a trim for listening; the file's own controller gain is applied regardless"),
      sampleRate: z.number().int().min(8000).max(96000).optional().describe("default 44100"),
      headless: z.boolean().optional().describe(headlessParameterDescription()),
    },
    handler: async (args) => {
      try {
        return await auditionInstrumentNote(String(args.assetId), Number(args.midi), {
          format: "wav",
          seconds: args.seconds as number | undefined,
          gainDb: args.gainDb as number | undefined,
          ...(args.sampleRate ? { sampleRate: args.sampleRate as number } : {}),
          ...(args.headless === true ? { headless: true } : {}),
        });
      } catch (error) {
        return failure((error as Error).message);
      }
    },
  },
  {
    name: "render_arrangement_stems",
    title: "Render the arrangement as one file per track",
    description:
      "Bounce every track of an arrangement to **its own WAV**, next to each other in one directory, through the same offline engine as `render_arrangement`. Use it when the question is about a part rather than the mix: an agent that can hear the bass alone can fix a balance problem instead of guessing at one. Each reply entry carries the measured duration, sample rate, channel count and true peak of that stem. A stem that rendered to silence says so rather than being reported as a file nobody can hear. **It costs one render per track**. A four-track arrangement is four of the measurements quoted here. One of the few render calls that can report progress per track rather than only a heartbeat. " +
      renderCostSentence() +
      " " +
      renderBudgetSentence() +
      HEADLESS_POINTER_SENTENCE +
      " `headless: true` renders each stem on the Node Web Audio host, one track per render, through the **same `stemTrackIdx` argument the browser path passes** — so it is the same per-track render on a different engine, not a second definition of a stem. The reply's `engine` names the host, and each stem's own true peak and duration are measured from that host's buffer. **One thing it does not inherit on that path: the render budget** — that exists to reset a stuck page and there is no page. **Its progress is still per track, in frames instead of budget milliseconds**: the Node host suspends inside `startRendering()`, so a `progressToken` gets each stem's rendered frames out of that stem's own frame count, at the heartbeat cadence, with `track i/N` in the message — a budget denominator would be a number this path cannot honour. The measured 1.03 dB / 1.04 dB / 1.612 LU host gap above is a **whole-mix** fixture — the parity probe has measured no stem, so that band-and-loudness comparison is unknown for a stem rather than zero. (A spot check on one drumkit stem found its true peak 0.08 dB apart between the hosts; one true-peak reading is not that comparison.)",
    readOnly: false,
    inputSchema: {
      arrangementId: z.string(),
      sampleRate: z.number().int().min(8000).max(96000).optional().describe("default 44100; a lower rate renders faster and is honest about it"),
      startBar: z.number().int().min(0).optional().describe("first bar of the span, with endBar; 0 is the first bar"),
      endBar: z.number().int().min(0).optional().describe("exclusive end of the span, with startBar; the bar it names is not rendered"),
      channels: z.union([z.literal(1), z.literal(2)]).optional().describe("default 2, the exporter's own stereo"),
      dry: z.boolean().optional().describe("true exports dry track stems with all track inserts and send effects bypassed; volume and pan still apply"),
      headless: z.boolean().optional().describe(headlessParameterDescription()),
    },
    handler: async (args, ctx) => {
      try {
        const range =
          args.startBar !== undefined && args.endBar !== undefined
            ? { startBar: args.startBar as number, endBar: args.endBar as number }
            : undefined;
        const { flattened, bars } = flattenMcpArrangement(String(args.arrangementId), range);
        ctx?.progress?.report(0, "starting the render engine — a first render in this session also starts a browser, which is the slow part");
        const patternToRender = args.dry === true ? makeDryPattern(flattened.pattern) : flattened.pattern;
        const effectsToRender = args.dry === true
          ? makeDryEffectsOverrides(effectsOverridesForRender(String(args.arrangementId)))
          : effectsOverridesForRender(String(args.arrangementId));
        const result = await renderStems(patternToRender, {
          format: "wav",
          effectsOverrides: effectsToRender,
          masterSettings: masterSettingsForRender(String(args.arrangementId)),
          ...(args.sampleRate ? { sampleRate: args.sampleRate as number } : {}),
          ...(args.channels ? { channels: args.channels as 1 | 2 } : {}),
          bars: 1,
          genreId: "custom",
          ...(args.headless === true ? { headless: true } : {}),
          ...(ctx?.progress ? { progress: ctx?.progress } : {}),
        });
        const audioLanes = result.audioLanes;
        const summary = summariseArrangement(String(args.arrangementId), getMcpArrangement(String(args.arrangementId))!);
        const arrangement = getMcpArrangement(String(args.arrangementId))!;
        const legatoGaps = legatoGapsFor(arrangement);
        const legatoNote = legatoGapNote(legatoGaps);
        const reattacks = chordChangeReattacks(arrangement, arrangement.bpm ?? 120);
        const reattackNote = chordChangeReattackNote(reattacks);
        return {
          ...result,
          arrangementId: String(args.arrangementId),
          bars,
          ...(summary.problems.length ? { arrangementProblems: summary.problems } : {}),
          ...(legatoGaps.length ? { legatoGaps } : {}),
          ...(legatoNote ? { legatoNote } : {}),
          ...(reattacks.length ? { chordChangeReattacks: reattacks } : {}),
          ...(reattackNote ? { chordChangeReattackNote: reattackNote } : {}),
          ...audioLaneReplyFields(audioLanes),
        };
      } catch (error) {
        return failure((error as Error).message);
      }
    },
  },
];
