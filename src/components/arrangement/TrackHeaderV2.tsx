import { useState } from "react";
import { InstrumentBrowserV2 } from "./InstrumentBrowserV2";
import type { InstrumentChoice } from "./TrackListV2";
import { useLanguage } from "../../i18n/LanguageContext";
import { INSERT_AUTOMATION_PARAMETERS } from "../../data/automation";
import type { TrackKindV2, TrackV2 } from "../../types/arrangementV2";
import { KIND_LABEL_KEY, TRACK_KIND_ORDER } from "./kindLabels";
export interface TrackHeaderV2Props {
  track: TrackV2;
  depth?: number;
  libraryOpen?: boolean;
  onLibraryOpenChange?: (trackId: string, open: boolean) => void;
  instruments?: readonly InstrumentChoice[];
  onChangeInstrument?: (trackId: string, assetId: string) => void;
  onAudition?: (assetId: string) => void;
  onToggle?: (trackId: string, flag: "muted" | "soloed", value: boolean) => void;
  onToggleArm?: (trackId: string, armed: boolean) => void;
  onChangeGain?: (trackId: string, gainDb: number) => void;
  onChangeKind?: (trackId: string, kind: TrackKindV2) => void;
  onRenameTrack?: (trackId: string, name: string) => void;
  onSelectTrack?: (trackId: string) => void;
  selected?: boolean;
  parentId?: string;
  folderOptions?: readonly { id: string; name: string }[];
  onChangeParent?: (trackId: string, parentId: string | undefined) => void;
  onRemoveTrack?: (trackId: string) => void;
  onToggleCollapse?: (trackId: string, collapsed: boolean) => void;
  automationOpen?: boolean;
  onToggleAutomation?: (trackId: string, open: boolean) => void;
  automationParameter?: string;
  onAutomationParameterChange?: (trackId: string, parameter: string) => void;
}
const KIND_COLOR: Record<TrackKindV2, string> = { sampler: "rgb(var(--d-accent))", synth: "#5ac8fa", drumkit: "#f5b73d", fx: "#b07cff", folder: "#8a8f98" };
const KIND_ICON: Record<TrackKindV2, string> = { sampler: "♪", synth: "𝄞", drumkit: "▦", fx: "≈", folder: "▸" };
export function TrackHeaderV2({
  track,
  depth = 0,
  libraryOpen = false,
  onLibraryOpenChange,
  instruments = [],
  onChangeInstrument, onAudition,
  onToggle,
  onToggleArm,
  onChangeGain,
  onChangeKind,
  onRenameTrack,
  onSelectTrack,
  selected = false,
  parentId,
  folderOptions,
  onChangeParent,
  onRemoveTrack,
  onToggleCollapse,
  automationOpen = false,
  onToggleAutomation,
  automationParameter = "gainDb",
  onAutomationParameterChange,
}: TrackHeaderV2Props) {
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(track.name);
  const { t } = useLanguage();
  const gain = track.gainDb ?? 0;
  const color = track.color ?? KIND_COLOR[track.kind];
  const canPlayInstrument = track.kind === "sampler" && onChangeInstrument !== undefined && instruments.length > 0;
  return (
    <div
      data-testid={`track-${track.id}-header`}
      data-depth={depth}
      data-kind={track.kind}
      role="toolbar"
      aria-label={t("track_header_label", { name: track.name })}
      className="relative flex shrink-0 flex-col justify-center gap-1 px-1"
      style={{ height: "var(--arr-track-h)", paddingLeft: `${4 + depth * 12}px` }}
    >
      {/* Identity: what this track *is*, led by the name. */}
      <div data-row="identity" className="flex min-w-0 items-center gap-1">
      {/* 1 — the colour strip. The brief's first item, and the only thing that identifies a track without reading. */}
      <span data-control="color" data-testid={`track-color-${track.id}-header`} aria-hidden="true" className="h-8 w-1 shrink-0 rounded" style={{ background: color }} />
      {/* 2 — the kind icon, which is also the kind chooser: a track's type is a decision, not an identity. */}
      {onChangeKind ? (
        <select
          data-control="kind"
          data-testid={`track-kind-${track.id}-header`}
          aria-label={`${track.name} kind`}
          value={track.kind}
          onChange={(event) => onChangeKind(track.id, event.target.value as TrackKindV2)}
          className="relative h-7 w-14 shrink-0 rounded border border-[rgb(var(--d-line))] bg-transparent text-center text-xs text-text after:absolute after:-inset-2 after:content-['']"
        >
          {TRACK_KIND_ORDER.map((kind) => (
            <option key={kind} value={kind} label={t(KIND_LABEL_KEY[kind])}>{KIND_ICON[kind]}</option>
          ))}
        </select>
      ) : (
        <span data-control="kind" data-testid={`track-kind-${track.id}-header`} aria-hidden="true" className="w-4 shrink-0 text-center text-xs text-text opacity-80">
          {KIND_ICON[track.kind]}
        </span>
      )}
      {/* 3 — the name, which is also which track is selected. It takes the leftover width rather than a fixed one, so
          a header with more controls gives the name less room instead of overflowing the column; a button, so a
          keyboard can select a track too. */}
      <span data-control="name" className="flex min-w-0 flex-1 items-center gap-1">
        {onToggleCollapse && track.kind === "folder" && (
          <button
            type="button"
            aria-label={`${track.name} ${track.collapsed ? t("expand") : t("fold")}`}
            aria-expanded={!track.collapsed}
            data-testid={`track-fold-${track.id}-header`}
            onClick={() => onToggleCollapse(track.id, !track.collapsed)}
            className="h-7 w-6 shrink-0 rounded text-xs text-text opacity-80"
          >
            {track.collapsed ? "▸" : "▾"}
          </button>
        )}
        {onToggleAutomation && (
          <button
            type="button"
            aria-label={`${track.name} ${t("arrangement_automation_show")}`}
            aria-expanded={automationOpen}
            data-testid={`track-automation-${track.id}-header`}
            onClick={() => onToggleAutomation(track.id, !automationOpen)}
            className="h-7 w-6 shrink-0 rounded text-xs text-text opacity-80"
          >
            {/* A curve, not a letter: the control is "show the envelope" in every DAW that has one. */}
            <span aria-hidden="true">∿</span>
          </button>
        )}
        {automationOpen && onAutomationParameterChange && (
          <select
            aria-label={`${track.name} ${t("arrangement_automation_parameter")}`}
            data-testid={`track-automation-parameter-${track.id}-header`}
            value={automationParameter}
            onChange={(event) => onAutomationParameterChange(track.id, event.target.value)}
            className="h-7 shrink-0 rounded border border-[rgb(var(--d-line))] bg-transparent text-[10px] text-text"
          >
            {/**
              * ⭐ Every field the model can automate, from **one list** — the track-level values followed by the insert
              * chain's band fields. A hard-coded set here is how a newly automatable field becomes a lane nobody can
              * choose, which is the defect the widening was for.
              */}
            {(["gainDb", "pan", "sendA", "sendB"] as const).map((parameter) => (
              <option key={parameter} value={parameter}>
                {t(`arrangement_automation_${parameter}` as never)}
              </option>
            ))}
            {INSERT_AUTOMATION_PARAMETERS.map((parameter) => (
              <option key={parameter} value={parameter}>{parameter}</option>
            ))}
          </select>
        )}
        {onChangeParent && (folderOptions?.length ?? 0) > 0 && (
          <select
            aria-label={`${track.name} ${t("track_group_label")}`}
            data-testid={`track-group-${track.id}-header`}
            value={parentId ?? ""}
            onChange={(event) => onChangeParent(track.id, event.target.value === "" ? undefined : event.target.value)}
            title={t("track_group_hint")}
            className="h-7 shrink-0 rounded border border-[rgb(var(--d-line))] bg-transparent text-[10px] text-text opacity-80"
          >
            <option value="">{t("track_group_none")}</option>
            {folderOptions!.map((folder) => (
              <option key={folder.id} value={folder.id}>{folder.name}</option>
            ))}
          </select>
        )}
        {onRenameTrack && editingName ? (
          <input
            type="text"
            autoFocus
            value={nameDraft}
            aria-label={`${t("track_rename_label")}: ${track.name}`}
            data-testid={`track-name-input-${track.id}-header`}
            onChange={(event) => setNameDraft(event.target.value)}
            onBlur={() => {
              setEditingName(false);
              if (nameDraft.trim() !== "" && nameDraft.trim() !== track.name) onRenameTrack(track.id, nameDraft.trim());
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                setEditingName(false);
                if (nameDraft.trim() !== "" && nameDraft.trim() !== track.name) onRenameTrack(track.id, nameDraft.trim());
              } else if (event.key === "Escape") {
                event.preventDefault();
                setEditingName(false);
                setNameDraft(track.name);
              }
            }}
            className="min-w-[2.5rem] rounded border border-[rgb(var(--d-line))] bg-transparent px-1 text-xs text-text outline-none focus-visible:border-accent/60"
            style={{ flex: "1 1 2rem" }}
          />
        ) : (
          <button
            type="button"
            data-testid={`track-name-${track.id}-header`}
            {...(onSelectTrack || onRenameTrack
              ? {
                  onClick: () => onSelectTrack?.(track.id),
                  onDoubleClick: onRenameTrack
                    ? () => {
                        setNameDraft(track.name);
                        setEditingName(true);
                      }
                    : undefined,
                  title: onRenameTrack ? t("track_rename_hint") : track.name,
                }
              : { disabled: true, title: track.name })}
            aria-current={selected ? "true" : undefined}
            data-selected={selected ? "true" : undefined}
            className={`min-w-[2.5rem] truncate rounded text-left text-xs ${selected ? "bg-accent/20 text-accent" : "text-text"} ${
              onSelectTrack || onRenameTrack ? "hover:text-accent" : ""
            }`}
            style={{ flex: "1 1 2rem" }}
          >
            {track.name}
          </button>
        )}
      </span>
      {/*
        The instrument slot, in the identity row because it says **what this track is**, not how it is mixed.
        It is a **flex item, not an overlay**: absolutely positioned in the bottom corner it landed on the level meter
        and, at this column's width, on the volume slider as well — and a control that cannot be clicked is worse than
        one that is absent. It sits beside the name, and the name gives up space to it through its own `min-w-0`.
      */}
      {canPlayInstrument && (
        <span data-control="instrument" className="min-w-0 max-w-[7rem]">
          <InstrumentBrowserV2
          {...(onAudition ? { onAudition } : {})}
          scope="header"
            trackId={track.id}
            trackName={track.name}
            {...(track.sample?.assetId ? { assetId: track.sample.assetId } : {})}
            instruments={instruments}
            onChangeInstrument={onChangeInstrument!}
            open={libraryOpen}
            onOpenChange={(open) => onLibraryOpenChange?.(track.id, open)}
          />
        </span>
      )}
      </div>
      {/* Mixing: level, arm, solo, mute, meter and remove — the controls a hand reaches for while the music plays. */}
      <div data-row="mixing" className="flex items-center gap-1">
      {/* 4 — the volume, with its number beside it: a slider says "a bit quieter", the number says how much. */}
      <span data-control="volume" className="arr-head-desktop-only flex shrink-0 items-center gap-1">
        {onChangeGain && (
          <input
            type="range"
            min={-60}
            max={12}
            step={0.5}
            value={gain}
            aria-label={t("track_volume_label", { name: track.name })}
            data-testid={`track-gain-${track.id}-header`}
            onChange={(event) => onChangeGain(track.id, Number(event.target.value))}
            className="w-14 accent-[rgb(var(--d-accent))]"
          />
        )}
        <span data-testid={`track-gain-value-${track.id}-header`} className="w-10 text-right font-['JetBrains_Mono'] text-[9px] text-text opacity-70">
          {gain.toFixed(1)}
        </span>
      </span>
      {/*
        5 — record-arm. It is a persistent flag on the track (like `muted`/`soloed`), not view state, so a track that
        is armed says so to anyone who asks and the button cannot drift from it. **It does not yet change where a
        recording lands** — the recording path still puts the take on the selected track — which is stated here
        rather than implied by a control that looks like it does more than it does.
      */}
      {onToggleArm && (
        <button
          type="button"
          data-control="arm"
          aria-label={t("track_arm_label", { name: track.name })}
          aria-pressed={Boolean(track.armed)}
          data-testid={`track-arm-${track.id}-header`}
          onClick={() => onToggleArm(track.id, !track.armed)}
          className={`arr-head-desktop-only h-5 w-5 shrink-0 rounded-full border text-[9px] leading-none ${
            track.armed ? "border-danger bg-danger text-[rgb(var(--d-on-accent))]" : "border-[rgb(var(--d-line))] text-text"
          }`}
        >
          ●
        </button>
      )}
      {/* 6 and 7 — solo, then mute. `S` and `M` as the accessible name as well as the label: those letters are what
          a professional reaches for, and the surrounding tests already address them by that name. The brief keeps
          solo ahead of mute, and it is not cosmetic: solo overrides mute, so reading order matches precedence. */}
      {onToggle && (
        <>
          <button
            type="button"
            data-control="solo"
            aria-label="S"
            aria-pressed={Boolean(track.soloed)}
            data-testid={`track-solo-${track.id}-header`}
            onClick={() => onToggle(track.id, "soloed", !track.soloed)}
            className={`arr-head-desktop-only h-5 w-5 shrink-0 rounded text-[9px] ${
              track.soloed ? "bg-[rgb(var(--d-accent))] text-[rgb(var(--d-accent-ink))]" : "border border-[rgb(var(--d-line))] text-text"
            }`}
          >
            S
          </button>
          <button
            type="button"
            data-control="mute"
            aria-label="M"
            aria-pressed={Boolean(track.muted)}
            data-testid={`track-mute-${track.id}-header`}
            onClick={() => onToggle(track.id, "muted", !track.muted)}
            className={`arr-head-desktop-only h-5 w-5 shrink-0 rounded text-[9px] ${
              track.muted ? "bg-[rgb(var(--d-accent))] text-[rgb(var(--d-accent-ink))]" : "border border-[rgb(var(--d-line))] text-text"
            }`}
          >
            M
          </button>
        </>
      )}
      {/*
        The phone's stand-in for mute, solo and record-arm: **one** control, at 44 px, rather than three controls
        shrunk below a finger. See `docs/ARRANGEMENT_UI_DESIGN.md` §2 ("we deliberately differ"): REAPER hides
        controls as the column narrows and that is unacceptable on touch, so they move behind a disclosure.
        The controls inside carry their own `-touch` test ids, so the desktop header and the phone drawer are two
        subtrees that a criterion can address separately instead of one ambiguous query.
      */}
      {onToggle && (
        <details className="arr-head-msr relative shrink-0" data-testid={`track-msr-${track.id}-header`}>
          <summary aria-label={t("track_msr_label", { name: track.name })} className="flex h-11 w-11 cursor-pointer list-none items-center justify-center rounded border border-[rgb(var(--d-line))] text-[10px] text-text">
            M/S/R
          </summary>
          <div className="absolute right-0 top-full z-30 flex flex-col gap-1 rounded border border-[rgb(var(--d-line))] bg-[var(--d-panel,rgba(20,20,24,0.98))] p-1">
            {onToggleArm && (
              <button
                type="button"
                aria-label={t("track_arm_label", { name: track.name })}
                aria-pressed={Boolean(track.armed)}
                data-testid={`track-arm-touch-${track.id}-header`}
                onClick={() => onToggleArm(track.id, !track.armed)}
                className={`h-11 w-11 rounded-full border text-[10px] ${track.armed ? "border-danger bg-danger text-[rgb(var(--d-on-accent))]" : "text-text"}`}
              >
                R
              </button>
            )}
            <button
              type="button"
              aria-label={t("track_solo_label", { name: track.name })}
              aria-pressed={Boolean(track.soloed)}
              data-testid={`track-solo-touch-${track.id}-header`}
              onClick={() => onToggle(track.id, "soloed", !track.soloed)}
              className={`h-11 w-11 rounded text-[10px] ${track.soloed ? "bg-[rgb(var(--d-accent))] text-[rgb(var(--d-accent-ink))]" : "text-text"}`}
            >
              S
            </button>
            <button
              type="button"
              aria-label={t("track_mute_label", { name: track.name })}
              aria-pressed={Boolean(track.muted)}
              data-testid={`track-mute-touch-${track.id}-header`}
              onClick={() => onToggle(track.id, "muted", !track.muted)}
              className={`h-11 w-11 rounded text-[10px] ${track.muted ? "bg-[rgb(var(--d-accent))] text-[rgb(var(--d-accent-ink))]" : "text-text"}`}
            >
              M
            </button>
          </div>
        </details>
      )}
      {/* 8 — the level meter, last as Bitwig's order has it. It is a **picture**: nothing measures a live level on
          this route, so the bar shows unity and the slot is where real metering will land. aria-hidden, because a
          decorative bar with a number in it would be read as a measurement it is not. */}
      <span data-control="meter" data-testid={`track-meter-${track.id}-header`} aria-hidden="true" className="flex h-8 w-1.5 shrink-0 items-end overflow-hidden rounded-sm bg-[rgb(var(--d-line))]">
        <span className="block w-full" style={{ height: "70%", background: color }} />
      </span>
      {onRemoveTrack && (
        <button
          type="button"
          data-control="remove"
          aria-label={t("track_remove_label", { name: track.name })}
          data-testid={`track-remove-${track.id}-header`}
          onClick={() => onRemoveTrack(track.id)}
          className="relative h-5 w-5 shrink-0 rounded text-xs text-text opacity-70 after:absolute after:-inset-3 after:content-['']"
        >
          ×
        </button>
      )}
      </div>
    </div>
  );
}
