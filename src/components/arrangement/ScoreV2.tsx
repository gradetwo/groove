import { useEffect, useRef, useState } from "react";
import { useLanguage } from "../../i18n/LanguageContext";
import type { NoteEvent, TrackKindV2 } from "../../types/arrangementV2";
import { STEP_BEATS } from "../../data/noteEvents";
import { loadSkinPalettes, useSkin } from "../../hooks/useSkin";
import { canvasRgba, resolveCanvasColor } from "../../utils/canvasPalette";
import { percussionPlanNotices, planPercussionMeasure } from "./percussionStaff";
export interface ScoreV2Props {
  notes: readonly NoteEvent[];
  bars?: number;
  width?: number;
  title?: string;
  kind?: TrackKindV2;
  onExportMusicXml?: () => void;
  onExportLogic?: () => void;
  onImportMusicXml?: (file: File) => void;
  musicXmlBusy?: boolean;
}
const SPLIT_PITCH = 60;
export const SCORE_INK_TOKEN = "--d-ink";
export const SCORE_PLATE_TOKEN = "--d-surface";
export const SCORE_INK_FALLBACK = "#e9e7e0";
function scoreInk(styles: CSSStyleDeclaration): string {
  const triple = styles.getPropertyValue(SCORE_INK_TOKEN).trim();
  return canvasRgba(resolveCanvasColor(`rgb(${triple})`, SCORE_INK_FALLBACK), 1);
}
export const PERCUSSION_BEAM_OPTIONS = { maintainStemDirections: true } as const;
export function durationName(lengthBeats: number): { name: string; dots: number } {
  const table: [number, string][] = [[4, "w"], [3, "h"], [2, "h"], [1.5, "q"], [1, "q"], [0.75, "8"], [0.5, "8"], [0.375, "16"], [0.25, "16"]];
  const found = table.find(([beats]) => Math.abs(beats - lengthBeats) < 1e-6);
  if (found) {
    const dotted = [3, 1.5, 0.75, 0.375].some((beats) => Math.abs(beats - lengthBeats) < 1e-6);
    return { name: found[1], dots: dotted ? 1 : 0 };
  }
  return { name: "16", dots: 0 };
}
function keyFor(pitch: number): string {
  const names = ["c", "c#", "d", "d#", "e", "f", "f#", "g", "g#", "a", "a#", "b"];
  return `${names[pitch % 12]}/${Math.floor(pitch / 12) - 1}`;
}
const WRITTEN_BEATS: Record<string, number> = { w: 4, h: 2, q: 1, "8": 0.5, "16": 0.25 };
export function writtenBeats(name: string, dots: number): number {
  return (WRITTEN_BEATS[name] ?? STEP_BEATS) * (dots > 0 ? 1.5 : 1);
}
export function restsFor(beats: number): Array<{ duration: string; dots: number }> {
  const rests: Array<{ duration: string; dots: number }> = [];
  let left = Math.round(beats / STEP_BEATS) * STEP_BEATS;
  while (left >= 1 - 1e-9) {
    rests.push({ duration: "qr", dots: 0 });
    left -= 1;
  }
  if (left > 0.5 + 1e-9) rests.push({ duration: "8r", dots: 1 });
  else if (left > 0.25 + 1e-9) rests.push({ duration: "8r", dots: 0 });
  else if (left > 1e-9) rests.push({ duration: "16r", dots: 0 });
  return rests;
}
export interface ScoreMeasureEntry { kind: "note" | "rest"; duration: string; dots: number; pitches: number[]; }
export interface ScoreMeasurePlan { entries: ScoreMeasureEntry[]; complete: boolean; }
export function planMeasure(
  notes: readonly NoteEvent[],
  measureIndex: number,
  treble: boolean,
  beatsPerBar = 4
): ScoreMeasurePlan {
  const measureStart = measureIndex * beatsPerBar;
  const measureEnd = measureStart + beatsPerBar;
  const groups = new Map<number, { pitches: number[]; lengthBeats: number }>();
  for (const note of notes) {
    if ((note.pitch >= SPLIT_PITCH) !== treble) continue;
    if (note.startBeats < measureStart || note.startBeats >= measureEnd) continue;
    const group = groups.get(note.startBeats);
    if (group) group.pitches.push(note.pitch);
    // The group's written length is its first note's, which is what this score has always used for a chord.
    else groups.set(note.startBeats, { pitches: [note.pitch], lengthBeats: note.lengthBeats });
  }
  if (groups.size === 0) {
    return { entries: [{ kind: "rest", duration: "wr", dots: 0, pitches: [] }], complete: true };
  }
  const scored = [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([start, group]) => {
      const { name, dots } = durationName(group.lengthBeats);
      return { start, name, dots, pitches: group.pitches };
    });
  const written: Array<{ at: number; name: string; dots: number; pitches: number[] }> = [];
  let cursor = measureStart;
  for (const chord of scored) {
    const snapped = Math.round(chord.start / STEP_BEATS) * STEP_BEATS;
    const at = Math.max(cursor, Math.min(snapped, measureEnd - STEP_BEATS));
    written.push({ at, name: chord.name, dots: chord.dots, pitches: chord.pitches });
    cursor = at + writtenBeats(chord.name, chord.dots);
  }
  if (cursor > measureEnd + 1e-9) {
    return {
      entries: written.map(({ name, dots, pitches }) => ({ kind: "note" as const, duration: name, dots, pitches })),
      complete: false,
    };
  }
  const entries: ScoreMeasureEntry[] = [];
  let at = measureStart;
  for (const chord of written) {
    for (const rest of restsFor(chord.at - at)) entries.push({ kind: "rest", ...rest, pitches: [] });
    entries.push({ kind: "note", duration: chord.name, dots: chord.dots, pitches: chord.pitches });
    at = chord.at + writtenBeats(chord.name, chord.dots);
  }
  for (const rest of restsFor(measureEnd - at)) entries.push({ kind: "rest", ...rest, pitches: [] });
  return { entries, complete: true };
}
export function ScoreV2({ notes, bars = 8, width = 900, title, kind, onExportMusicXml,
  onExportLogic, onImportMusicXml, musicXmlBusy = false }: ScoreV2Props) {
  const { t } = useLanguage();
  const { skin } = useSkin();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const musicXmlInputRef = useRef<HTMLInputElement | null>(null);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  const percussionNotices = kind === "drumkit" ? percussionPlanNotices(notes) : [];
  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host) return;
    void (async () => {
      try {
        if (skin !== "default") await loadSkinPalettes();
        if (cancelled) return;
        const { Renderer, Stave, StaveNote, Voice, Formatter, Beam, Dot, Barline, Font } = await import("vexflow/core");
        Font.HOST_URL = "/fonts/";
        await Font.load("Bravura", Font.HOST_URL + "bravura/bravura.woff2");
        if (cancelled) return;
        host.innerHTML = "";
        const renderer = new Renderer(host as HTMLDivElement, Renderer.Backends.SVG);
        const systems = Math.max(1, Math.ceil(bars / 4));
        const height = systems * 220 + 40;
        renderer.resize(width, height);
        const ink = scoreInk(getComputedStyle(host));
        const svgRoot = host.querySelector("svg");
        svgRoot?.setAttribute("fill", ink);
        svgRoot?.setAttribute("stroke", ink);
        const inkLedgerLines = (stave: InstanceType<typeof Stave>, ink: string) => {
          stave.setDefaultLedgerLineStyle?.({ strokeStyle: ink, lineWidth: 2 });
        };
        const context = renderer.getContext();
        const staffEntries = (measureIndex: number, treble: boolean) => {
          const plan = planMeasure(notes, measureIndex, treble);
          const tickables = plan.entries.map((entry) => {
            const built = new StaveNote({
              keys: entry.kind === "rest" ? [treble ? "b/4" : "d/3"] : entry.pitches.map((pitch) => keyFor(pitch)),
              duration: entry.duration,
              dots: entry.dots,
            });
            if (entry.dots > 0) Dot.buildAndAttach([built], { all: true });
            return built;
          });
          return { plan, tickables };
        };
        const percussionVoices = (measureIndex: number, staveWidth: number) => {
          const plans = planPercussionMeasure(notes, measureIndex, 4, { durationName, writtenBeats, restsFor });
          return plans.map((plan) => {
            const tickables = plan.entries.map((entry) => {
              const built = new StaveNote({ keys: entry.kind === "rest" ? ["b/4"] : entry.keys, duration: entry.duration, dots: entry.dots, stemDirection: plan.stems === "up" ? 1 : -1 });
              if (entry.dots > 0) Dot.buildAndAttach([built], { all: true });
              return built;
            });
            const voice = new Voice({ numBeats: 4, beatValue: 4 });
            if (!plan.complete) voice.setStrict(false);
            voice.addTickables(tickables);
            return { plan, tickables, voice };
          });
        };
        const systemsPerRow = 2;
        if (kind === "drumkit") {
          for (let system = 0; system < systems; system += 1) {
            const x = (system % systemsPerRow) * (width / systemsPerRow);
            const y = Math.floor(system / systemsPerRow) * 220 + 20;
            const measuresInSystem = Math.min(4, bars - system * 4);
            for (let measure = 0; measure < measuresInSystem; measure += 1) {
              const measureIndex = system * 4 + measure;
              const staveWidth = width / systemsPerRow / measuresInSystem;
              const stave = new Stave(x + measure * staveWidth, y, staveWidth);
              inkLedgerLines(stave, ink);
              if (measure === 0) {
                stave.addClef("percussion");
                if (system === 0) stave.addTimeSignature("4/4");
              }
              if (measure === measuresInSystem - 1) stave.setEndBarType(Barline.type.END);
              stave.setContext(context).draw();
              const voices = percussionVoices(measureIndex, staveWidth);
              const formatter = new Formatter();
              const built = voices.map(({ voice }) => voice);
              formatter.joinVoices(built).format(built, staveWidth - 40);
              for (const { tickables, voice } of voices) {
                const beamable = tickables.filter((entry) => !entry.isRest() && (entry.getDuration() === "8" || entry.getDuration() === "16"));
                if (beamable.length > 1) Beam.generateBeams(beamable, PERCUSSION_BEAM_OPTIONS);
                voice.draw(context, stave);
              }
            }
          }
          setProblem(undefined);
          return;
        }
        for (let system = 0; system < systems; system += 1) {
          const x = (system % systemsPerRow) * (width / systemsPerRow);
          const y = Math.floor(system / systemsPerRow) * 220 + 20;
          const measuresInSystem = Math.min(4, bars - system * 4);
          for (const treble of [true, false]) {
            const staveY = y + (treble ? 0 : 110);
            for (let measure = 0; measure < measuresInSystem; measure += 1) {
              const measureIndex = system * 4 + measure;
              const staveWidth = width / systemsPerRow / measuresInSystem;
              const stave = new Stave(x + measure * staveWidth, staveY, staveWidth);
              inkLedgerLines(stave, ink);
              if (measure === 0) {
                stave.addClef(treble ? "treble" : "bass");
                if (system === 0 && treble) stave.addTimeSignature("4/4");
              }
              if (measure === measuresInSystem - 1) stave.setEndBarType(Barline.type.END);
              stave.setContext(context).draw();
              const { plan, tickables } = staffEntries(measureIndex, treble);
              const voice = new Voice({ numBeats: 4, beatValue: 4 });
              if (!plan.complete) voice.setStrict(false);
              voice.addTickables(tickables);
              new Formatter().joinVoices([voice]).format([voice], staveWidth - 40);
              const beamable = tickables.filter((entry) => !entry.isRest() && (entry.getDuration() === "8" || entry.getDuration() === "16"));
              if (beamable.length > 1) Beam.generateBeams(beamable);
              voice.draw(context, stave);
            }
          }
        }
        setProblem(undefined);
      } catch (error) {
        if (!cancelled) setProblem((error as Error).message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notes, bars, width, kind, skin]);
  return (
    <div data-testid="score-v2" className="flex flex-col gap-2 rounded border border-[rgb(var(--d-line))] p-3">
      {/*
        The header, which is now the score's own interchange: the stave's title on the left, and MusicXML out and in on
        the right. 44 px, like every other target on this surface, and the hidden input is cleared after every pick so a
        second read of the same file still fires.
      */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-text opacity-80">{title ?? t("score_hint")}</span>
        {(onExportMusicXml || onImportMusicXml || onExportLogic) && (
          <span className="ml-auto flex items-center gap-1">
            {onExportLogic && (
              <button
                type="button"
                data-testid="score-export-logic"
                onClick={onExportLogic}
                disabled={musicXmlBusy}
                className="h-11 shrink-0 rounded border border-[rgb(var(--d-line))] px-2 text-xs text-text disabled:opacity-50"
                title={t("arrangement_logic_export")}
              >
                {t("arrangement_logic_export")}
              </button>
            )}
            {onExportMusicXml && (
              <button
                type="button"
                data-testid="score-export-musicxml"
                onClick={onExportMusicXml}
                disabled={musicXmlBusy}
                className="h-11 shrink-0 rounded border border-[rgb(var(--d-line))] px-2 text-xs text-text disabled:opacity-50"
                title={t("arrangement_musicxml_export")}
              >
                {t("arrangement_musicxml_export")}
              </button>
            )}
            {onImportMusicXml && (
              <>
                <input
                  ref={musicXmlInputRef}
                  data-testid="score-import-musicxml-input"
                  type="file"
                  accept=".musicxml,.xml,.mxl"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) onImportMusicXml(file);
                    event.target.value = "";
                  }}
                />
                <button
                  type="button"
                  data-testid="score-import-musicxml"
                  onClick={() => musicXmlInputRef.current?.click()}
                  disabled={musicXmlBusy}
                  className="h-11 shrink-0 rounded border border-[rgb(var(--d-line))] px-2 text-xs text-text disabled:opacity-50"
                  title={t("arrangement_musicxml_import")}
                >
                  {t("arrangement_musicxml_import")}
                </button>
              </>
            )}
          </span>
        )}
      </div>
      {problem ? <span data-testid="score-problem" className="text-xs text-[rgb(var(--d-danger))]">{problem}</span> : null}
      {/**
       * ⭐ **An instrument the table does not place is said out loud, on the score.**
       *
       * The note is still drawn — at `percussionStaff.ts`'s stated fallback, never dropped — but a drum part that
       * quietly wrote its shaker where the snare goes would be the exact defect this project keeps naming: a reading
       * that looks like an answer. So the fallback is stated, with the file and the row to add, which is what makes
       * it a next step rather than an apology.
       */}
      {percussionNotices.length > 0 ? (
        <ul data-testid="score-percussion-notices" className="flex flex-col gap-1 text-xs text-text opacity-80">
          {percussionNotices.map((notice) => (
            <li key={notice} data-testid="score-percussion-notice">{notice}</li>
          ))}
        </ul>
      ) : null}
      {/*
        VexFlow draws into this element; React must not also manage its children, which is why it is empty and ref-driven.
        ⭐ **The plate is the skin's, and it is a plate because the ink needs a known ground.** This host had no
        ground of its own, so the stave fell through to whatever ancestor painted last — which, with the
        arrangement dock's own `rgb()`-less plate being a declaration the browser drops, was the page. Naming
        the surface role here is what makes "the ink's contrast" a fact about two tokens instead of a fact
        about a cascade; `scoreInk.test.tsx` holds the pair to the WCAG floor on every skin.
        The class is written out rather than built from `SCORE_PLATE_TOKEN`, because Tailwind generates a
        utility by *reading the source text*: a template literal compiles to nothing. The criterion is what
        keeps the two in step.
      */}
      <div ref={hostRef} data-testid="score-canvas" className="overflow-x-auto bg-[rgb(var(--d-surface))]" />
    </div>
  );
}
