import { useEffect, useState } from "react";
import { PHONE_MAX_HEIGHT_PX, PHONE_MAX_WIDTH_PX } from "../platform/layoutTokens";
export interface DeviceCapabilities {
  isTouch: boolean;
  isPhone: boolean;
  isMobile: boolean;
  isLandscape: boolean;
  isShortLandscape: boolean;
  prefersReducedMotion: boolean;
}
export { PHONE_MAX_HEIGHT_PX, PHONE_MAX_WIDTH_PX };
const QUERY_TOUCH = "(pointer: coarse)";
const QUERY_PHONE_WIDTH = `(max-width: ${PHONE_MAX_WIDTH_PX}px)`;
const QUERY_SHORT = `(max-height: ${PHONE_MAX_HEIGHT_PX}px)`;
const QUERY_LANDSCAPE = "(orientation: landscape)";
const QUERY_REDUCED_MOTION = "(prefers-reduced-motion: reduce)";
export const DEVICE_QUERIES = { touch: QUERY_TOUCH, phoneWidth: QUERY_PHONE_WIDTH, short: QUERY_SHORT, landscape: QUERY_LANDSCAPE, reducedMotion: QUERY_REDUCED_MOTION } as const;
export function classifyDevice(input: { touch: boolean; phoneWidth: boolean; shortViewport: boolean; landscape: boolean; reducedMotion: boolean; }): DeviceCapabilities {
  const isPhone = input.phoneWidth || (input.touch && input.landscape && input.shortViewport);
  return {
    isTouch: input.touch,
    isPhone,
    isMobile: input.touch && isPhone,
    isLandscape: input.landscape,
    isShortLandscape: input.landscape && input.shortViewport,
    prefersReducedMotion: input.reducedMotion,
  };
}
function readCapabilities(): DeviceCapabilities {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return classifyDevice({ touch: false, phoneWidth: false, shortViewport: false, landscape: false, reducedMotion: false });
  }
  const matches = (query: string) => window.matchMedia(query).matches;
  return classifyDevice({
    touch: matches(QUERY_TOUCH) || matches("(hover: none)"),
    phoneWidth: matches(QUERY_PHONE_WIDTH),
    shortViewport: matches(QUERY_SHORT),
    landscape: matches(QUERY_LANDSCAPE),
    reducedMotion: matches(QUERY_REDUCED_MOTION),
  });
}
export function useDeviceCapabilities(): DeviceCapabilities {
  const [caps, setCaps] = useState<DeviceCapabilities>(() => readCapabilities());
  useEffect(() => {
    if (typeof window.matchMedia !== "function") {
      const update = () => setCaps(readCapabilities());
      window.addEventListener("resize", update);
      window.addEventListener("orientationchange", update);
      return () => {
        window.removeEventListener("resize", update);
        window.removeEventListener("orientationchange", update);
      };
    }
    const queries = [QUERY_TOUCH, "(hover: none)", QUERY_PHONE_WIDTH, QUERY_SHORT, QUERY_LANDSCAPE, QUERY_REDUCED_MOTION].map((q) => window.matchMedia(q));
    const update = () => setCaps(readCapabilities());
    queries.forEach((q) => q.addEventListener?.("change", update));
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    update();
    return () => {
      queries.forEach((q) => q.removeEventListener?.("change", update));
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return caps;
}
