import { useCallback, useEffect, useState } from "react";
import { BLACK_KEYS, WHITE_KEYS } from "../sequencer/musicalTypingKeys";
import { midiToNoteName } from "../sequencer/PitchPickerModal";
import { useLanguage } from "../../i18n/LanguageContext";
export interface ArrangementKeyboardV2Props {
  baseMidi?: number;
  onNoteOn: (midi: number, velocity: number) => void;
  onNoteOff: (midi: number) => void;
  velocity?: number;
}
export function ArrangementKeyboardV2({ baseMidi = 60, onNoteOn, onNoteOff, velocity = 100 }: ArrangementKeyboardV2Props) {
  const { t } = useLanguage();
  const [held, setHeld] = useState<Set<number>>(new Set());
  const [level, setLevel] = useState(velocity);
  const press = useCallback(
    (midi: number) => {
      setHeld((current) => {
        if (current.has(midi)) return current;
        const next = new Set(current);
        next.add(midi);
        onNoteOn(midi, level);
        return next;
      });
    },
    [level, onNoteOn]
  );
  const release = useCallback(
    (midi: number) => {
      setHeld((current) => {
        if (!current.has(midi)) return current;
        const next = new Set(current);
        next.delete(midi);
        onNoteOff(midi);
        return next;
      });
    },
    [onNoteOff]
  );
  useEffect(() => {
    const isTyping = (target: EventTarget | null) => {
      const element = target as HTMLElement | null;
      const tag = element?.tagName?.toLowerCase();
      return tag === "input" || tag === "textarea" || tag === "select" || element?.isContentEditable === true;
    };
    const keyToMidi = new Map<string, number>();
    for (const key of [...WHITE_KEYS, ...BLACK_KEYS]) keyToMidi.set(key.key, baseMidi + key.offset);
    const down = (event: KeyboardEvent) => {
      if (event.repeat || isTyping(event.target)) return;
      const midi = keyToMidi.get(event.key.toLowerCase());
      if (midi === undefined) return;
      press(midi);
    };
    const up = (event: KeyboardEvent) => {
      const midi = keyToMidi.get(event.key.toLowerCase());
      if (midi === undefined) return;
      release(midi);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, [baseMidi, press, release]);
  return (
    <div data-testid="arrangement-keyboard" className="flex flex-col gap-2 p-3 rounded border border-[rgb(var(--d-line))]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-text opacity-80">{t("keyboard_hint")}</span>
        <label className="flex items-center gap-2 text-xs text-text opacity-80">
          {t("keyboard_velocity")}
          <input type="range" min={1} max={127} value={level} aria-label={t("keyboard_velocity")} onChange={(event) => setLevel(Number(event.target.value))} className="w-24" />
          <span data-testid="keyboard-velocity-value" className="w-8 text-right font-['JetBrains_Mono']">{level}</span>
        </label>
      </div>
      <div className="relative h-20 select-none rounded bg-[#0c0e12]" style={{ width: "100%" }}>
        {/*
          The white keys are white in every skin — a piano key is the object, not a theme surface — so the two
          gradient literals below are deliberate, and both are mapped by the generated literal table rather than
          removed. **The key's ink is not**, and this is the bit that was wrong: it named a literal grey ink, and
          the generated map sends that hex to a colour chosen for *accent floods* (the on-accent token), which is
          near-white on the three light skins. Black-on-black was the old dark skin's reading; on paper it was
          #f0f0f0 on #ffffff, **1.14:1**, measured by `probe:skins:full` on minimal, comic and sovietYears.
          `--d-ink-on-pale` is the token that means "ink on a light plate", which is exactly what a white key is:
          it is 6 6 6 on every skin and 21:1 here. The pressed key keeps the on-accent token, because a pressed key
          *is* an accent flood.
        */}
        <div className="relative flex h-full w-full">
          {WHITE_KEYS.map(({ key, offset }) => {
            const midi = baseMidi + offset;
            const active = held.has(midi);
            return (
              <button
                key={`white-${key || offset}`}
                type="button"
                aria-label={`${midiToNoteName(midi)} (${key || "—"})`}
                data-testid={`arrangement-key-${midi}`}
                data-active={active ? "true" : "false"}
                onPointerDown={() => press(midi)}
                onPointerUp={() => release(midi)}
                onPointerLeave={() => release(midi)}
                style={{ flex: "1 0 auto" }}
                className={`relative flex-1 rounded-b border-r border-[#b0b3ba] text-[9px] font-bold ${
                  active ? "bg-[rgb(var(--d-accent))] text-[rgb(var(--d-on-accent))]" : "bg-gradient-to-b from-white to-[#e0e2e8] text-[rgb(var(--d-ink-on-pale))]"
                }`}
              >
                <span className="font-['JetBrains_Mono']">{midiToNoteName(midi)}</span>
              </button>
            );
          })}
        </div>
        {/* The black keys are positioned by the white key they sit after, which is what makes the bed read as a keyboard. */}
        {BLACK_KEYS.map(({ key, offset, leftPercent }) => {
          const midi = baseMidi + offset;
          const active = held.has(midi);
          return (
            <button
              key={`black-${key || offset}`}
              type="button"
              aria-label={`${midiToNoteName(midi)} (${key || "—"})`}
              data-testid={`arrangement-key-${midi}`}
              data-active={active ? "true" : "false"}
              onPointerDown={() => press(midi)}
              onPointerUp={() => release(midi)}
              onPointerLeave={() => release(midi)}
              style={{ left: `${leftPercent}%`, width: `${Math.max(4, 60 / WHITE_KEYS.length)}%` }}
              className={`absolute top-0 h-[62%] rounded-b ${active ? "bg-[rgb(var(--d-accent))]" : "bg-[#1c1f26]"}`}
            />
          );
        })}
      </div>
    </div>
  );
}
