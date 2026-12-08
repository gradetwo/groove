const channel = (c: number) => {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
};
export function tokenLuminance(token: string | undefined): number | undefined {
  const parts = (token ?? "").trim().split(/[\s,]+/).map(Number).filter((n) => Number.isFinite(n));
  if (parts.length < 3) return undefined;
  return 0.2126 * channel(parts[0]!) + 0.7152 * channel(parts[1]!) + 0.0722 * channel(parts[2]!);
}
const parseHex = (hex: string): [number, number, number] | undefined => {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!match) return undefined;
  const value = Number.parseInt(match[1]!, 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
};
export function darkenHex(hex: string, factor: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const scale = Math.max(0, Math.min(1, factor));
  return `#${rgb.map((c) => Math.round(c * scale).toString(16).padStart(2, "0")).join("")}`;
}
export function readableBandColor(hex: string, panelToken: string | undefined): string {
  const luminance = tokenLuminance(panelToken);
  if (luminance === undefined || luminance <= 0.5) return hex;
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const target = (luminance + 0.05) / 4.5 - 0.05;
  let factor = 1;
  let best = hex;
  for (let step = 0; step < 20; step += 1) {
    factor -= 0.05;
    if (factor <= 0) break;
    const candidate = rgb.map((c) => c * factor);
    const inkLuminance = 0.2126 * channel(candidate[0]!) + 0.7152 * channel(candidate[1]!) + 0.0722 * channel(candidate[2]!);
    best = darkenHex(hex, factor);
    if (inkLuminance <= target) break;
  }
  return best;
}
