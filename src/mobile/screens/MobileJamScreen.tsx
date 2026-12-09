import { trackColour, type TrackColourRole } from "../../utils/trackColours";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MobileGenrePicker } from "../MobileGenrePicker";
import { ChevronRight, Minus, Play, Plus, RotateCcw, Square, Timer } from "lucide-react";
import { GENRE_INDEX, loadGenre } from "../mobileGenreData";
import { patternFromGenre } from "../../data/genreMix";
import { useLanguage } from "../../i18n/LanguageContext";
import type { Genre, SequencerPattern } from "../../types/genre";
const LANES: Array<{ trackId: string; labelKey: string }> = [
  { trackId: "kick", labelKey: "mobile_jam_lane_kick" },
  { trackId: "snare", labelKey: "mobile_jam_lane_snare" },
  { trackId: "hihat", labelKey: "mobile_jam_lane_hat" },
  { trackId: "percussion", labelKey: "mobile_jam_lane_perc" },
  { trackId: "bass", labelKey: "mobile_jam_lane_bass" },
  { trackId: "chords", labelKey: "mobile_jam_lane_chords" },
];
const PADS: Array<{ id: string; labelKey: string; lane: number; trackId: string; instrument?: string }> = [
  { id: "kick", labelKey: "mobile_jam_lane_kick", lane: 0, trackId: "kick" },
  { id: "snare", labelKey: "mobile_jam_lane_snare", lane: 1, trackId: "snare" },
  { id: "hat", labelKey: "mobile_jam_lane_hat", lane: 2, trackId: "hihat" },
  { id: "clap", labelKey: "mobile_jam_pad_clap", lane: 1, trackId: "snare", instrument: "clap" },
  { id: "rim", labelKey: "mobile_jam_pad_rim", lane: 1, trackId: "snare", instrument: "rimshot" },
  { id: "bass", labelKey: "mobile_jam_lane_bass", lane: 4, trackId: "bass" },
];
const JAM_LANES: Record<string, TrackColourRole> = { kick: "kick", snare: "snare", hat: "hat", percussion: "perc", chords: "chord", clap: "chord", rim: "perc", bass: "bass" };
function laneFill(trackId: string, alpha = 1): string {
  const role = JAM_LANES[trackId === "hihat" ? "hat" : trackId] ?? "kick";
  return alpha >= 1 ? trackColour(role) : `rgb(${trackColour(role)} / ${alpha})`;
}
function laneInk(trackId: string): string {
  const role = JAM_LANES[trackId === "hihat" ? "hat" : trackId] ?? "kick";
  return trackColour(role, "ink");
}
const STEPS = 16;
const BPM_MIN = 60;
const BPM_MAX = 180;
const SWING_MAX = 0.4;
const SWING_STEP = 0.05;
export const clampJamBpm = (value: number): number =>
  Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(value)));
export interface MobileJamScreenProps {
  genreId?: string;
  isPlaying: boolean;
  readClock: () => { step: number; fraction: number } | null;
  onTogglePlay: (genreId: string) => void;
  onApplyPattern: (pattern: SequencerPattern) => void;
  onTempo: (bpm: number) => void;
  onSwing: (swing: number) => void;
  onMetronome?: (enabled: boolean) => void;
  metronome?: boolean;
  onAuditionTrack?: (trackId: string, instrument?: string) => void;
}
export function MobileJamScreen(props: MobileJamScreenProps) {
  const { t } = useLanguage();
  const targetId = props.genreId ?? GENRE_INDEX[0]?.id;
  const [genre, setGenre] = useState<Genre | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing">(targetId ? "loading" : "missing");
  useEffect(() => {
    if (!targetId) {
      setGenre(null);
      setStatus("missing");
      return;
    }
    let alive = true;
    setGenre(null);
    setStatus("loading");
    void loadGenre(targetId).then((record) => {
      if (!alive) return;
      setGenre(record);
      setStatus(record ? "ready" : "missing");
    });
    return () => {
      alive = false;
    };
  }, [targetId]);
  if (status === "loading") {
    return (
      <section className="m-rise px-4 pt-2" data-testid="mobile-jam-loading">
        <p className="m-mono mt-6 text-center text-[11px] tracking-[0.24em] text-[var(--m-ink-3)]">…</p>
      </section>
    );
  }
  if (!genre) {
    return (
      <section className="m-rise px-4 pt-2" data-testid="mobile-jam-missing">
        <p className="mt-4 text-[13px] text-[var(--m-ink-2)]">{t("mobile_detail_missing")}</p>
      </section>
    );
  }
  return <JamForGenre genre={genre} {...props} />;
}
function JamForGenre({
  genre,
  isPlaying,
  readClock,
  onTogglePlay,
  onApplyPattern,
  onTempo,
  onSwing,
  onAuditionTrack,
  onMetronome,
  metronome,
}: MobileJamScreenProps & { genre: Genre }) {
  const { t } = useLanguage();
  const [pattern, setPattern] = useState<SequencerPattern>(() => patternFromGenre(genre));
  const [recording, setRecording] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [bpm, setBpm] = useState(genre.default_bpm);
  const [swing, setSwing] = useState(0);
  const [playhead, setPlayhead] = useState(0);
  const lastApplied = useRef<string>("");
  const swingRail = useRef<HTMLDivElement | null>(null);
  const swingDragging = useRef(false);
  const [flashing, setFlashing] = useState<number[]>([]);
  const flashTimers = useRef<Map<number, number>>(new Map());
  const flashLane = useCallback((lane: number) => {
    setFlashing((current) => (current.includes(lane) ? current : [...current, lane]));
    const existing = flashTimers.current.get(lane);
    if (existing) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      flashTimers.current.delete(lane);
      setFlashing((current) => current.filter((value) => value !== lane));
    }, 160);
    flashTimers.current.set(lane, timer);
  }, []);
  useEffect(
    () => () => {
      for (const timer of flashTimers.current.values()) window.clearTimeout(timer);
      flashTimers.current.clear();
    },
    []
  );
  const hitLane = useCallback(
    (lane: number, instrument?: string) => {
      flashLane(lane);
      onAuditionTrack?.(LANES[lane].trackId, instrument);
    },
    [flashLane, onAuditionTrack]
  );
  useEffect(() => {
    const next = patternFromGenre(genre);
    setPattern(next);
    setBpm(genre.default_bpm);
    setSwing(0);
    lastApplied.current = "";
  }, [genre]);
  const grid = useMemo(
    () =>
      LANES.map(({ trackId }) => {
        const track = pattern.tracks.find((item) => item.track_id === trackId);
        const steps = track?.steps ?? [];
        return Array.from({ length: STEPS }, (_, index) => Boolean(steps[index]));
      }),
    [pattern]
  );
  useEffect(() => {
    const key = grid.map((lane) => lane.map((on) => (on ? 1 : 0)).join("")).join("|");
    if (key === lastApplied.current) return;
    lastApplied.current = key;
    onApplyPattern(pattern);
  }, [grid, onApplyPattern, pattern]);
  useEffect(() => {
    if (!isPlaying) return;
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      const clock = readClock();
      if (clock) setPlayhead(clock.step % STEPS);
    }, 80);
    return () => window.clearInterval(id);
  }, [isPlaying, readClock]);
  const toggleStep = useCallback(
    (lane: number, step: number) => {
      setPattern((current) => {
        const trackId = LANES[lane].trackId;
        return {
          ...current,
          tracks: current.tracks.map((track) => {
            if (track.track_id !== trackId) return track;
            const steps = Array.from({ length: Math.max(STEPS, track.steps.length) }, (_, index) =>
              Boolean(track.steps[index])
            );
            steps[step] = !steps[step];
            return { ...track, steps } as unknown as typeof track;
          }),
        };
      });
    },
    []
  );
  const writeAtPlayhead = useCallback(
    (lane: number, instrument?: string) => {
      const clock = readClock();
      const step = clock ? clock.step % STEPS : playhead;
      toggleStep(lane, step);
      hitLane(lane, instrument);
    },
    [hitLane, playhead, readClock, toggleStep]
  );
  const tapStep = useCallback(
    (lane: number, step: number) => {
      toggleStep(lane, step);
      hitLane(lane);
    },
    [hitLane, toggleStep]
  );
  const reset = useCallback(() => {
    setPattern(patternFromGenre(genre));
  }, [genre]);
  const changeBpm = (delta: number) => {
    setBpm((current) => {
      const next = clampJamBpm(current + delta);
      onTempo(next);
      return next;
    });
  };
  const changeSwing = (value: number) => {
    const clamped = Math.min(SWING_MAX, Math.max(0, value));
    const next = Number((Math.round(clamped / SWING_STEP) * SWING_STEP).toFixed(2));
    setSwing(next);
    onSwing(next);
  };
  const swingFromPointer = (clientX: number) => {
    const rect = swingRail.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    changeSwing(((clientX - rect.left) / rect.width) * SWING_MAX);
  };
  return (
    <section className="m-rise flex h-full min-h-0 flex-col overflow-hidden px-3 pt-1.5" data-testid="mobile-jam" data-genre={genre.id}>
      {/* Groove grid */}
      <section className="mt-2 flex min-h-0 flex-1 flex-col rounded-2xl border border-[var(--m-line)] bg-[var(--m-card)] p-2.5">
        <header className="flex items-center justify-between">
          <h2 className="text-[13px] font-bold">
            {t("mobile_jam_grid")}{" "}
            <span className="m-mono text-[9px] uppercase tracking-[0.24em] text-[var(--m-ink-3)]">GROOVE</span>
          </h2>
          <button
            type="button"
            data-testid="mobile-jam-reset"
            onClick={reset}
            aria-label={t("mobile_jam_reset")}
            title={t("mobile_jam_reset")}
            className="m-press m-mono flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--m-line-2)] text-[var(--m-ink-2)]"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
        </header>
        <p className="m-mono mt-1 text-[9px] text-[var(--m-ink-3)]">{t("mobile_jam_grid_hint")}</p>
        {pickerOpen ? (
          <div className="mt-1.5 min-h-0 flex-1 overflow-hidden" data-testid="mobile-jam-picker">
            <MobileGenrePicker
              onSelect={(id) => {
                setPickerOpen(false);
                if (id !== genre.id) onTogglePlay(id);
              }}
              onClose={() => setPickerOpen(false)}
              currentGenreId={genre.id}
              initialCategory={genre.category}
              genreTestIdPrefix="mobile-jam-picker-genre"
            />
          </div>
        ) : (
        <div className="mt-1.5 min-h-0 flex-1 overflow-hidden" data-testid="mobile-jam-grid">
          {LANES.map((lane, laneIndex) => {
            const fill = laneFill(lane.trackId);
            const ink = laneInk(lane.trackId);
            return (
              <div key={lane.trackId} className="flex items-center gap-2 py-[3px]">
                {/*
                  The lane's identity: a colour bar plus a readable word.
                  The word used to be painted *in* the instrument colour, which is fine on a dark ground and
                  unreadable on a light one — amber on paper is 1.7:1, and a light skin is a supported
                  choice. So the colour moved into a bar beside the label and the label itself takes the
                  shell's ink: the mapping from colour to instrument is still on screen, and it survives
                  every skin.
                */}
                <span className="flex w-9 flex-none items-center gap-1">
                  <span
                    aria-hidden="true"
                    className="h-3.5 w-1 flex-none rounded-[1px]"
                    style={{ background: fill }}
                    data-testid={`mobile-jam-lane-colour-${laneIndex}`}
                  />
                  <span className="m-mono truncate text-[9px] text-[var(--m-ink-2)]" data-testid={`mobile-jam-lane-label-${laneIndex}`}>
                    {t(lane.labelKey)}
                  </span>
                </span>
                <div className="flex flex-1 gap-[3px]">
                  {grid[laneIndex].map((on, step) => {
                    const active = isPlaying && step === playhead;
                    return (
                      <button
                        key={step}
                        type="button"
                        data-testid={`mobile-jam-step-${laneIndex}-${step}`}
                        aria-pressed={on}
                        aria-label={`${t(lane.labelKey)} ${step + 1}`}
                        onClick={() => tapStep(laneIndex, step)}
                        className="m-press h-6 flex-1 rounded"
                        style={
                          on
                            ? { background: laneFill(lane.trackId, 0.82), boxShadow: active ? `0 0 10px ${laneFill(lane.trackId, 0.65)}` : undefined }
                            : active
                              ? { background: laneFill(lane.trackId, 0.22), boxShadow: `inset 0 0 0 1.5px ${laneFill(lane.trackId, 0.75)}` }
                              : { background: "rgba(232,232,255,0.055)" }
                        }
                      />
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        )}
      </section>
      {/*
        One dock, pinned above the tab bar: record, tempo and swing are the same gesture — "change the
        groove while it plays" — so they belong in one bar rather than two stacked ones. `sticky`
        rather than `fixed` keeps it inside the shell's column and lets the page still scroll.
      */}
      <section className="m-jam-dock mt-3 rounded-2xl border border-[var(--m-line)] bg-[var(--m-card)] px-3" data-testid="mobile-jam-tempo">
        {/*
          Row 1: the backing genre, play/stop, and record.
          The genre row used to be its own card at the top of the screen, which meant two separate places
          for "what is playing" and "start it": you armed a take at the bottom and started it at the top.
          They are one gesture, so they are one row — and the dock is the only chrome on this screen now.
        */}
        <div className="flex min-h-[48px] items-center gap-1.5 border-b border-[var(--m-line)]">
          <button type="button" data-testid="mobile-jam-genre" aria-expanded={pickerOpen} onClick={() => setPickerOpen((open) => !open)} className="m-press flex min-h-[46px] min-w-0 flex-1 items-center gap-2 text-left">
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-bold leading-tight">{genre.name}</span>
              <span className="m-mono block truncate text-[8px] text-[var(--m-ink-3)]">{t("mobile_jam_backing")} · {genre.category}</span>
            </span>
            <ChevronRight className="h-4 w-4 flex-none text-[var(--m-ink-3)]" />
          </button>
          <button
            type="button"
            data-testid="mobile-jam-play"
            aria-pressed={isPlaying}
            aria-label={isPlaying ? t("mobile_jam_stop") : t("mobile_jam_play")}
            onClick={() => onTogglePlay(genre.id)}
            className="m-press flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--m-line-2)] text-[var(--m-ink)]"
          >
            {isPlaying ? <Square className="h-5 w-5" fill="currentColor" /> : <Play className="ml-0.5 h-5 w-5" fill="currentColor" />}
          </button>
          <button
            type="button"
            data-testid="mobile-jam-record"
            aria-pressed={recording}
            aria-label={t("mobile_jam_record")}
            onClick={() => setRecording((on) => !on)}
            className={`m-press flex h-11 w-11 flex-none items-center justify-center rounded-full border ${
              recording
                ? "border-[var(--m-red)] bg-[rgba(242,109,109,0.18)]"
                : "border-[var(--m-line-2)]"
            }`}
          >
            <span
              aria-hidden="true"
              className={`h-3.5 w-3.5 rounded-full ${recording ? "bg-[var(--m-red)]" : "bg-[rgba(242,109,109,0.7)]"}`}
            />
          </button>
          <button
            type="button"
            data-testid="mobile-jam-metronome"
            aria-pressed={Boolean(metronome)}
            aria-label={t("mobile_jam_metronome")}
            title={t("mobile_jam_metronome")}
            onClick={() => onMetronome?.(!metronome)}
            className={`m-press flex h-11 w-11 flex-none items-center justify-center rounded-full border ${
              metronome ? "border-[var(--m-gold)] text-[var(--m-gold)]" : "border-[var(--m-line-2)] text-[var(--m-ink-2)]"
            }`}
          >
            <Timer className="h-[18px] w-[18px]" />
          </button>
          {/* The hint shares the row so arming record never reflows the controls beside it. */}
          <div className="min-w-0 flex-1">
            {recording && (
              <p className="m-mono text-[10px] leading-tight text-[var(--m-red)]" data-testid="mobile-jam-record-hint">{t("mobile_jam_record_on")}</p>
            )}
          </div>
          <button
            type="button"
            data-testid="mobile-jam-bpm-down"
            aria-label={`${t("mobile_jam_bpm")} -1`}
            onClick={() => changeBpm(-2)}
            className="m-press m-mono flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--m-line-2)] text-[var(--m-ink)]"
          >
            <Minus className="h-4 w-4" />
          </button>
          <span className="m-mono min-w-[56px] flex-none text-center text-[16px] text-[var(--m-gold-hi)]" data-testid="mobile-jam-bpm">
            {bpm} <span className="text-[8px] tracking-[0.14em] text-[var(--m-ink-3)]">BPM</span>
          </span>
          <button
            type="button"
            data-testid="mobile-jam-bpm-up"
            aria-label={`${t("mobile_jam_bpm")} +1`}
            onClick={() => changeBpm(2)}
            className="m-press m-mono flex h-11 w-11 flex-none items-center justify-center rounded-full border border-[var(--m-line-2)] text-[var(--m-ink)]"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>
        {/* Swing: a feel rail, dragged rather than picked from chips. `touch-none` keeps the drag. */}
        <div className="flex min-h-[44px] items-center gap-3 border-t border-[var(--m-line)]">
          <span className="text-[13px]">{t("mobile_jam_swing")}</span>
          <div
            ref={swingRail}
            data-testid="mobile-jam-swing-slider"
            role="slider"
            tabIndex={0}
            aria-label={t("mobile_jam_swing")}
            aria-valuemin={0}
            aria-valuemax={Math.round(SWING_MAX * 100)}
            aria-valuenow={Math.round(swing * 100)}
            onKeyDown={(event) => {
              if (event.key === "ArrowLeft") changeSwing(swing - SWING_STEP);
              else if (event.key === "ArrowRight") changeSwing(swing + SWING_STEP);
              else return;
              event.preventDefault();
            }}
            onPointerDown={(event) => {
              swingDragging.current = true;
              event.currentTarget.setPointerCapture?.(event.pointerId);
              swingFromPointer(event.clientX);
            }}
            onPointerMove={(event) => {
              if (swingDragging.current) swingFromPointer(event.clientX);
            }}
            onPointerUp={(event) => {
              swingDragging.current = false;
              event.currentTarget.releasePointerCapture?.(event.pointerId);
            }}
            onPointerCancel={() => {
              swingDragging.current = false;
            }}
            className="relative flex h-11 min-w-0 flex-1 cursor-pointer touch-none items-center"
          >
            <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-[rgba(232,232,255,0.12)]" />
            <span
              aria-hidden="true"
              className="absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-[var(--m-gold)]"
              style={{ width: `${Math.round(swing * 100)}%` }}
            />
            <span
              aria-hidden="true"
              className="absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--m-gold)] bg-[var(--m-bg)]"
              style={{ left: `${Math.round(swing * 100)}%` }}
            />
          </div>
          <span className="m-mono min-w-[40px] text-right text-[12px] text-[var(--m-gold)]" data-testid="mobile-jam-swing-value">{Math.round(swing * 100)}% </span>
        </div>
      </section>
      {/*
        Pads, last and nearest the thumbs.
        The dock used to be the bottom-most element and the pads sat above it, which put the transport under
        the hand that is playing. They are swapped now: transport, then pads, so a thumb lands on a pad and
        never on record.
      */}
      <section className="m-jam-pads z-20 mt-2 rounded-2xl border border-[var(--m-line)] bg-[var(--m-card)] p-2" data-testid="mobile-jam-pads-dock">
        <header className="flex items-baseline justify-between px-1">
          <h2 className="text-[13px] font-bold">
            {t("mobile_jam_pads")}{" "}
            <span className="m-mono text-[9px] uppercase tracking-[0.24em] text-[var(--m-ink-3)]">PADS</span>
          </h2>
          <p className="m-mono text-[9px] text-[var(--m-ink-3)]">{t("mobile_jam_pads_hint")}</p>
        </header>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {PADS.map((pad) => {
            const lit = flashing.includes(pad.lane) || (isPlaying && Boolean(grid[pad.lane]?.[playhead]));
            return (
              <button
                key={pad.id}
                type="button"
                data-testid={`mobile-jam-pad-${pad.id}`}
                onClick={() => writeAtPlayhead(pad.lane, pad.instrument)}
                className="m-press relative flex h-[54px] flex-col items-center justify-center rounded-[16px] border bg-[linear-gradient(180deg,var(--m-card-2),var(--m-card))]"
                style={{
                  borderColor: lit ? laneFill(pad.id, 0.85) : undefined,
                  boxShadow: lit ? `0 0 22px ${laneFill(pad.id, 0.35)}, inset 0 0 18px ${laneFill(pad.id, 0.14)}` : undefined,
                }}
              >
                <span aria-hidden="true" className="absolute right-2.5 top-2.5 h-1.5 w-1.5 rounded-full" style={{ background: laneFill(pad.id), opacity: lit ? 1 : 0.5 }} />
                <span className="text-[12px] font-semibold leading-none">{t(pad.labelKey)}</span>
                <span className="m-mono mt-0.5 text-[7px] uppercase tracking-[0.22em]" style={{ color: laneInk(pad.id) }}>{pad.id}</span>
                {/*
                  Which row this pad writes: the clap and rim pads light the snare row, and say so. The name is
                  deliberately outside the `mobile-jam-pad-` prefix the E2E matrix counts pads by: a label inside a
                  pad is not a pad. (`mobile-jam-pad-writes-…` was tried first and still matched — the prefix is
                  the whole problem, not the suffix.)
                */}
                <span
                  className="m-mono text-[7px] leading-none text-[var(--m-ink-3)]"
                  data-testid={`mobile-jam-row-of-${pad.id}`}
                >
                  {t(LANES[pad.lane].labelKey)}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </section>
  );
}
