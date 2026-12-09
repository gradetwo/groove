import { useState } from "react";
import { stepsFromNotes, stepCountFor } from "../../data/noteEvents";
import { InstrumentBrowserV2 } from "./InstrumentBrowserV2";
import { useLanguage } from "../../i18n/LanguageContext";
import type { ArrangementV2, TrackKindV2, TrackV2 } from "../../types/arrangementV2";
import { KIND_LABEL_KEY, TRACK_KIND_ORDER } from "./kindLabels";
export interface TrackListV2Props {
  arrangement: ArrangementV2;
  onAddTrack: (kind: TrackKindV2, name: string) => void;
  onRemoveTrack: (trackId: string) => void;
  onToggle: (trackId: string, flag: "muted" | "soloed", value: boolean) => void;
  onToggleCollapse: (trackId: string, collapsed: boolean) => void;
  onChangeKind: (trackId: string, kind: TrackKindV2) => void;
  instruments?: readonly InstrumentChoice[];
  onChangeInstrument?: (trackId: string, assetId: string) => void;
  onAudition?: (assetId: string) => void;
  presets?: readonly string[];
  onChangePreset?: (trackId: string, preset: string) => void;
  synthPresets?: readonly { id: string; name: string; cat: string }[];
  onChangeSynthPreset?: (trackId: string, presetId: string) => void;
  onToggleStep?: (trackId: string, index: number) => void;
  bar?: number;
  onChangeGain?: (trackId: string, gainDb: number) => void;
  onChangePan?: (trackId: string, pan: number) => void;
}
export interface InstrumentChoice { assetId: string; name: string; library?: string; category?: string; subcategory?: string; }
export function groupInstruments(
  instruments: readonly InstrumentChoice[]
): Array<[string | undefined, InstrumentChoice[]]> {
  const labelled = instruments.some((instrument) => instrument.library !== undefined);
  if (!labelled) return [[undefined, [...instruments]]];
  const groups = new Map<string, InstrumentChoice[]>();
  for (const instrument of instruments) {
    const library = instrument.library ?? "other";
    if (!groups.has(library)) groups.set(library, []);
    groups.get(library)!.push(instrument);
  }
  return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
}
export function libraryOfAsset(assetId: string): string {
  const separator = assetId.indexOf(":");
  return separator === -1 ? assetId : assetId.slice(0, separator);
}
function depthOf(track: TrackV2, all: readonly TrackV2[], seen = new Set<string>()): number {
  if (!track.parentId || seen.has(track.id)) return 0;
  seen.add(track.id);
  const parent = all.find((candidate) => candidate.id === track.parentId);
  return parent ? 1 + depthOf(parent, all, seen) : 0;
}
const ADDABLE = TRACK_KIND_ORDER;
export function TrackListV2({ arrangement, onAddTrack, onRemoveTrack, onToggle, onToggleCollapse, onChangeKind, instruments = [], onChangeInstrument, onAudition, presets, onChangePreset, synthPresets, onChangeSynthPreset, onToggleStep, bar = 0, onChangeGain, onChangePan }: TrackListV2Props) {
  const { t } = useLanguage();
  const [openLibraryFor, setOpenLibraryFor] = useState<string | undefined>(undefined);
  const hidden = new Set<string>();
  for (const track of arrangement.tracks) {
    if (track.collapsed && track.kind === "folder") {
      for (const child of arrangement.tracks) if (child.parentId === track.id) hidden.add(child.id);
    }
  }
  return (
    <div data-testid="track-list-v2" className="flex flex-col gap-3 p-4">
      <div data-testid="track-list-add" className="flex flex-wrap gap-2">
        {ADDABLE.map((kind) => (
          <button key={kind} type="button" className="relative px-3 py-1 rounded border border-[rgb(var(--d-line))] text-sm text-text after:absolute after:-inset-2 after:content-['']" onClick={() => onAddTrack(kind, kind)}>
            + {t(KIND_LABEL_KEY[kind])}
          </button>
        ))}
      </div>
      <ul className="flex flex-col gap-1">
        {arrangement.tracks
          .filter((track) => !hidden.has(track.id))
          .map((track) => (
            <li key={track.id} data-testid={`track-${track.id}`} data-depth={depthOf(track, arrangement.tracks)} className="flex items-center gap-2 px-2 py-1 rounded bg-white/5" style={{ marginLeft: `${depthOf(track, arrangement.tracks) * 16}px` }}>
              <span className="min-w-32 text-text">{track.kind === "folder" ? "▸ " : ""}{track.name}</span>
              {/* ⭐ The kind is changeable, which the owner asked for: a track's type is a decision, not an identity. The component only reports the choice — what happens to the fields the old kind owned is `changeTrackKind`'s business. */}
              <select
                className="relative px-2 h-7 rounded text-xs bg-[rgb(var(--d-panel))] border border-[rgb(var(--d-line))] text-text after:absolute after:-inset-2 after:content-['']"
                aria-label={`${track.name} kind`}
                value={track.kind}
                onChange={(event) => onChangeKind(track.id, event.target.value as TrackKindV2)}
              >
                {ADDABLE.map((kind) => (
                  <option key={kind} value={kind}>{t(KIND_LABEL_KEY[kind])}</option>
                ))}
              </select>
              {/*
                A sampler track plays a catalogue asset, so which one is a property of the track rather than a setting of the app. Shown only when the catalogue offers something and the track can sound — an empty chooser
                would be a control that does nothing.
              */}
              {/*
                **The instrument slot, shared with the new track header.** It is one component because "which
                instrument is on this track" is one value: the chip that reports it and the library behind it were
                duplicated when the grid layout arrived, and two copies of a control is how a header and a list come
                to disagree about what a track plays.
              */}
              {track.kind === "synth" && onChangePreset && (presets?.length ?? 0) > 0 && (
                <select
                  data-testid={`track-preset-${track.id}`}
                  aria-label={`${track.name} preset`}
                  value={presets!.includes(track.instrument ?? "") ? track.instrument : ""}
                  onChange={(event) => onChangePreset(track.id, event.target.value)}
                  className="h-7 shrink-0 rounded border border-[rgb(var(--d-line))] bg-transparent text-center text-[10px] text-text"
                >
                  {presets!.map((preset) => (
                    <option key={preset} value={preset} label={preset}>{preset}</option>
                  ))}
                </select>
              )}
              {track.kind === "synth" && onChangeSynthPreset && (synthPresets?.length ?? 0) > 0 && (
                <select
                  data-testid={`track-synth-preset-${track.id}`}
                  aria-label={`${track.name} factory preset`}
                  value={""}
                  onChange={(event) => event.target.value !== "" && onChangeSynthPreset(track.id, event.target.value)}
                  className="h-7 shrink-0 rounded border border-[rgb(var(--d-line))] bg-transparent text-center text-[10px] text-text"
                >
                  <option value="">factory…</option>
                  {[...new Set(synthPresets!.map((preset) => preset.cat))].map((cat) => (
                    <optgroup key={cat} label={cat}>
                      {synthPresets!
                        .filter((preset) => preset.cat === cat)
                        .map((preset) => (
                          <option key={preset.id} value={preset.id} label={preset.name}>{preset.name}</option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              )}
              {track.kind === "sampler" && onChangeInstrument && instruments.length > 0 && (
                <InstrumentBrowserV2
                {...(onAudition ? { onAudition } : {})}
                  trackId={track.id}
                  trackName={track.name}
                  {...(track.sample?.assetId ? { assetId: track.sample.assetId } : {})}
                  instruments={instruments}
                  onChangeInstrument={onChangeInstrument}
                  open={openLibraryFor === track.id}
                  onOpenChange={(open) => setOpenLibraryFor(open ? track.id : undefined)}
                />
              )}
              {/*
                **Level and pan, in the row.** The owner's reference is Logic's track header, which carries a volume slider and a pan knob beside mute and solo — because a person adjusting a mix is looking at the track, not at a mixer they have to open. The values are
                the model's own: dB with 0 at unity, and pan −1…1.
              */}
              {onChangeGain && (
                <input
                  type="range"
                  min={-60}
                  max={12}
                  step={0.5}
                  value={track.gainDb ?? 0}
                  aria-label={`${track.name} level`}
                  data-testid={`track-gain-${track.id}`}
                  onChange={(event) => onChangeGain(track.id, Number(event.target.value))}
                  className="w-20 accent-[rgb(var(--d-accent))]"
                />
              )}
              {/*
                **The number shows whether or not the slider does.** The callbacks are optional so the list can be rendered as a report of the arrangement rather than as an editor — and a report that hid every level would be reporting the wrong thing.
              */}
              <span data-testid={`track-gain-value-${track.id}`} className="w-12 text-right font-['JetBrains_Mono'] text-[10px] text-text opacity-70">
                {(track.gainDb ?? 0).toFixed(1)} dB
              </span>
              {onChangePan && (
                <input
                  type="range"
                  min={-1}
                  max={1}
                  step={0.05}
                  value={track.pan ?? 0}
                  aria-label={`${track.name} pan`}
                  data-testid={`track-pan-${track.id}`}
                  onChange={(event) => onChangePan(track.id, Number(event.target.value))}
                  className="w-16 accent-[rgb(var(--d-accent))]"
                />
              )}
              <button type="button" className={`relative w-7 h-7 rounded text-xs after:absolute after:-inset-2 after:content-[''] ${track.muted ? "bg-[rgb(var(--d-accent))] text-[rgb(var(--d-accent-ink))]" : "border border-[rgb(var(--d-line))] text-text"}`} aria-pressed={Boolean(track.muted)} onClick={() => onToggle(track.id, "muted", !track.muted)}>
                M
              </button>
              <button type="button" className={`relative w-7 h-7 rounded text-xs after:absolute after:-inset-2 after:content-[''] ${track.soloed ? "bg-[rgb(var(--d-accent))] text-[rgb(var(--d-accent-ink))]" : "border border-[rgb(var(--d-line))] text-text"}`} aria-pressed={Boolean(track.soloed)} onClick={() => onToggle(track.id, "soloed", !track.soloed)}>
                S
              </button>
              {track.kind === "folder" && (
                <button type="button" className="relative px-2 h-7 rounded text-xs border border-[rgb(var(--d-line))] text-text after:absolute after:-inset-2 after:content-['']" aria-expanded={!track.collapsed} onClick={() => onToggleCollapse(track.id, !track.collapsed)}>
                  fold
                </button>
              )}
              {/*
                The track's content, which nothing showed before: a row carried a name, a kind, mute, solo and delete, so a new project was silent in the sense that nothing on screen accounted for what would be heard. Sixteen steps, because that
                is the shape the data holds, each one togglable so the pattern is the person's own rather than a default they cannot see.
              */}
              {onToggleStep && track.kind !== "fx" && track.kind !== "folder" && (
                <div className="flex items-center gap-px" role="group" aria-label={`${track.name} steps`}>
                  {/*
                    **The grid is derived from the notes, not stored beside them.** `stepsFromNotes` is the same conversion the compile uses, so the squares a person sees and the triggers the engine fires cannot disagree — which is exactly what two
                    parallel representations of one performance would eventually do.
                  */}
                  {stepsFromNotes(arrangement.notesByTrack?.[track.id] ?? [], stepCountFor(arrangement.notesByTrack?.[track.id] ?? [], arrangement.bars)).steps
                    // The bar's own sixteen squares, taken from the arrangement-length view so the two cannot disagree about where a note sits.
                    .slice(bar * 16, bar * 16 + 16).map((value, index) => (
                    <button
                      key={index}
                      type="button"
                      aria-label={`${track.name} bar ${bar + 1} step ${index + 1}`}
                      aria-pressed={value > 0}
                      onClick={() => onToggleStep(track.id, index + bar * 16)}
                      className={`w-3.5 h-5 rounded-sm border border-[rgb(var(--d-line))] ${
                        value > 0 ? "bg-[rgb(var(--d-accent))]" : "bg-transparent opacity-40"
                      }`}
                    />
                  ))}
                </div>
              )}
              <button type="button" className="relative w-7 h-7 rounded text-xs text-text opacity-70 after:absolute after:-inset-2 after:content-['']" onClick={() => onRemoveTrack(track.id)}>
                ×
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
