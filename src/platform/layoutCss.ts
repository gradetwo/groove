import { PHONE_MAX_HEIGHT_PX, PHONE_MAX_WIDTH_PX } from "./layoutTokens";
export interface ManagedCssValue { label: string; pattern: RegExp; px: number; source: string; }
export const MANAGED_CSS_VALUES: ManagedCssValue[] = [
  { label: "the phone portrait media query", pattern: /^@media \(max-width: (\d+)px\) \{/m, px: PHONE_MAX_WIDTH_PX, source: "PHONE_MAX_WIDTH_PX" },
  { label: "the short-landscape media query", pattern: /^@media \(max-height: (\d+)px\) and \(orientation: landscape\) \{/m, px: PHONE_MAX_HEIGHT_PX, source: "PHONE_MAX_HEIGHT_PX" },
];
export interface LayoutCssDrift { label: string; found: number | null; expected: number; source: string; }
export function findLayoutCssDrift(css: string): LayoutCssDrift[] {
  const drift: LayoutCssDrift[] = [];
  for (const value of MANAGED_CSS_VALUES) {
    const match = css.match(value.pattern);
    if (!match) {
      drift.push({ label: value.label, found: null, expected: value.px, source: value.source });
      continue;
    }
    const found = Number(match[match.length - 1]);
    if (found !== value.px) {
      drift.push({ label: value.label, found, expected: value.px, source: value.source });
    }
  }
  return drift;
}
export function syncLayoutCss(css: string): { css: string; changed: string[] } {
  let next = css;
  const changed: string[] = [];
  for (const value of MANAGED_CSS_VALUES) {
    const match = next.match(value.pattern);
    if (!match) continue;
    const found = Number(match[match.length - 1]);
    if (found === value.px) continue;
    const rewritten = match[0].replace(/\d+/, String(value.px));
    next = next.replace(match[0], rewritten);
    changed.push(`${value.label}: ${found} → ${value.px}`);
  }
  return { css: next, changed };
}
