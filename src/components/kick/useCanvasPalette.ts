import { useEffect, useRef, type MutableRefObject, type RefObject } from "react";
import { resolveCanvasColor, type CanvasColor } from "../../utils/canvasPalette";
export interface CanvasPalette { signal: CanvasColor; signalLow: CanvasColor; peak: CanvasColor; grid: CanvasColor; warning: CanvasColor; ground: CanvasColor; }
export type CanvasPaletteRole = keyof CanvasPalette;
export type CanvasPaletteFallbacks = Record<CanvasPaletteRole, string>;
const ROLE_TOKENS: Record<CanvasPaletteRole, string> = { signal: "--m-gold", signalLow: "--m-gold", peak: "--m-ink", grid: "--m-ink-3", warning: "--m-red", ground: "--m-bg" };
const ROLES = Object.keys(ROLE_TOKENS) as CanvasPaletteRole[];
export const DESKTOP_CANVAS_FALLBACKS: CanvasPaletteFallbacks = {
  signal: "#f5b73d", // the amber trace / bar / shockwave
  signalLow: "#f5b73d", // the waterfall overrides this with its bronze low anchor
  peak: "#ffffff", // the white overdrive flash / incandescent top
  grid: "#ffffff", // the graticule and neutral read-outs, always drawn at a low alpha
  warning: "#ff5555", // the grit threshold shockwave
  ground: "#030407", // the waterfall's near-black; the oscilloscope overrides its own #040508
};
function readPalette(
  styles: CSSStyleDeclaration | null,
  fallbacks: CanvasPaletteFallbacks
): CanvasPalette {
  const palette = {} as CanvasPalette;
  for (const role of ROLES) {
    const token = styles ? styles.getPropertyValue(ROLE_TOKENS[role]) : "";
    palette[role] = resolveCanvasColor(token, fallbacks[role]);
  }
  return palette;
}
export function useCanvasPalette(
  canvasRef: RefObject<HTMLCanvasElement | null>,
  fallbacks: CanvasPaletteFallbacks
): MutableRefObject<CanvasPalette> {
  const paletteRef = useRef<CanvasPalette>(readPalette(null, fallbacks));
  const fallbacksRef = useRef(fallbacks);
  fallbacksRef.current = fallbacks;
  useEffect(() => {
    const canvas = canvasRef.current;
    const resolve = () => {
      const module = canvas?.closest(".mobile-root") ?? null;
      paletteRef.current = readPalette(module ? window.getComputedStyle(module) : null, fallbacksRef.current);
    };
    resolve();
    const skinObserver =
      typeof MutationObserver === "undefined" ? null : new MutationObserver(resolve);
    skinObserver?.observe(document.documentElement, { attributes: true, attributeFilter: ["data-skin"] });
    window.addEventListener("resize", resolve, { passive: true });
    return () => {
      skinObserver?.disconnect();
      window.removeEventListener("resize", resolve);
    };
  }, [canvasRef]);
  return paletteRef;
}
