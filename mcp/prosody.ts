export interface ProsodyOptions { tones: number[]; pitches: number[]; syllables?: string[]; threshold?: number; }
export interface ProsodyWarning { index: number; syllable?: string; tone: number; expected: string; heard: string; interval: number; detail: string; }
export interface ProsodyReport {
  warnings: ProsodyWarning[];
  expected: string[];
  sandhi: Array<{ index: number; from: number; to: number; rule: string }>;
  checked: number;
  note: string;
}
const TONE_NAMES: Record<number, string> = { 1: "阴平 (level)", 2: "阳平 (rising)", 3: "上声 (dipping)", 4: "去声 (falling)", 0: "neutral", 5: "neutral" };
function expectedDirection(tone: number): "level" | "rise" | "fall" | "dip" | "free" {
  switch (tone) {
    case 1:
      return "level";
    case 2:
      return "rise";
    case 3:
      return "dip";
    case 4:
      return "fall";
    default:
      return "free";
  }
}
function applySandhi(tones: number[]): { expected: string[]; sandhi: ProsodyReport["sandhi"] } {
  const directions = tones.map((tone) => expectedDirection(tone));
  const sandhi: ProsodyReport["sandhi"] = [];
  for (let i = 0; i < tones.length - 1; i += 1) {
    if (tones[i] === 3 && tones[i + 1] === 3) {
      directions[i] = "rise";
      sandhi.push({ index: i, from: 3, to: 2, rule: "3+3: the first 上声 rises in speech" });
    }
  }
  return { expected: directions, sandhi };
}
export function satisfyTones(
  pitches: readonly number[],
  tones: readonly number[],
  options: { threshold?: number; range?: [number, number] } = {}
): { pitches: number[]; adjusted: number; remaining: number } {
  const threshold = Math.max(1, options.threshold ?? 2);
  const [lo, hi] = options.range ?? [0, 127];
  const out = [...pitches];
  const checked = Math.min(tones.length, out.length);
  const usable = tones.slice(0, checked) as number[];
  const seen = () => validateProsody({ tones: usable, pitches: out.slice(0, checked), threshold });
  let adjusted = 0;
  for (let guard = 0; guard < 256; guard += 1) {
    const warning = seen().warnings[0];
    if (!warning) break;
    const i = warning.index;
    if (i < 1 || i >= out.length) break;
    const previous = out[i - 1]!;
    const target = warning.expected === "rise" ? previous + threshold : warning.expected === "fall" ? previous - threshold : previous;
    const clamped = Math.max(lo, Math.min(hi, target));
    const interval = clamped - previous;
    const stillWrong =
      (warning.expected === "rise" && interval <= -threshold) ||
      (warning.expected === "fall" && interval >= threshold) ||
      (warning.expected === "level" && Math.abs(interval) >= threshold * 2) ||
      (warning.expected === "dip" && interval >= threshold * 2);
    const next = stillWrong ? previous : clamped;
    if (next === out[i]) {
      break;
    }
    out[i] = next;
    adjusted += 1;
  }
  return { pitches: out, adjusted, remaining: seen().warnings.length };
}
export function validateProsody(options: ProsodyOptions): ProsodyReport {
  const tones = options.tones ?? [];
  const pitches = options.pitches ?? [];
  const threshold = Math.max(1, options.threshold ?? 2);
  const checked = Math.min(tones.length, pitches.length);
  const { expected, sandhi } = applySandhi(tones.slice(0, checked));
  const warnings: ProsodyWarning[] = [];
  for (let i = 1; i < checked; i += 1) {
    const interval = pitches[i] - pitches[i - 1];
    const direction = expected[i];
    const heard = interval >= threshold ? "rise" : interval <= -threshold ? "fall" : "level";
    const syllable = options.syllables?.[i];
    const wrong =
      (direction === "rise" && heard === "fall") ||
      (direction === "fall" && heard === "rise") ||
      (direction === "level" && Math.abs(interval) >= threshold * 2) ||
      (direction === "dip" && heard === "rise" && interval >= threshold * 2);
    if (!wrong) continue;
    warnings.push({
      index: i,
      ...(syllable ? { syllable } : {}),
      tone: tones[i],
      expected: direction,
      heard,
      interval,
      detail: `a ${TONE_NAMES[tones[i]] ?? `tone ${tones[i]}`} syllable moves ${heard} by ${interval} semitones — the direction reverses the tone`,
    });
  }
  return {
    warnings,
    expected,
    sandhi,
    checked,
    note:
      "direction only, and advisory: it reads tone against melodic movement and reports a reversal. The tones are the caller's; nothing here guesses pinyin, and nothing throws.",
  };
}
