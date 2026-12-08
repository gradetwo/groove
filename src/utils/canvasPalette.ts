export interface CanvasColor { r: number; g: number; b: number; a: number; }
export function parseCanvasColor(value: string | null | undefined): CanvasColor | null {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text) return null;
  const hex = /^#?([0-9a-f]{6})$/i.exec(text);
  if (hex) {
    const packed = parseInt(hex[1], 16);
    return { r: (packed >> 16) & 255, g: (packed >> 8) & 255, b: packed & 255, a: 1 };
  }
  const fn = /^rgba?\(([^)]*)\)$/i.exec(text);
  if (!fn) return null;
  const parts = fn[1].replace(/\//g, " ").split(/[,\s]+/).filter(Boolean);
  if (parts.length !== 3 && parts.length !== 4) return null;
  const numbers = parts.map(Number);
  if (numbers.some((n) => !Number.isFinite(n))) return null;
  const [r, g, b, a = 1] = numbers;
  if (r < 0 || r > 255 || g < 0 || g > 255 || b < 0 || b > 255) return null;
  if (a < 0 || a > 1) return null;
  return { r: Math.round(r), g: Math.round(g), b: Math.round(b), a };
}
export function canvasRgba(color: CanvasColor, alpha: number = color.a): string {
  return `rgba(${color.r}, ${color.g}, ${color.b}, ${alpha})`;
}
export function mixCanvasColors(from: CanvasColor, to: CanvasColor, t: number): CanvasColor {
  return { r: from.r + t * (to.r - from.r), g: from.g + t * (to.g - from.g), b: from.b + t * (to.b - from.b), a: from.a + t * (to.a - from.a) };
}
export function resolveCanvasColor(token: string | null | undefined, fallback: string): CanvasColor {
  return parseCanvasColor(token) ?? parseCanvasColor(fallback) ?? { r: 0, g: 0, b: 0, a: 1 };
}
