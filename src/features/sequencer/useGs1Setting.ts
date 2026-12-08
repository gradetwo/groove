import { useCallback, useSyncExternalStore } from "react";
import type { AudioEngine } from "../../audio/AudioEngine";
import { isGs1RoutingEnabled, setGs1RoutingEnabled, subscribeGs1Routing } from "../../audio/gs1/gs1Tracks";
export function useGs1Setting(engine: AudioEngine | null): [boolean, (enabled: boolean) => void] {
  const enabled = useSyncExternalStore(subscribeGs1Routing, isGs1RoutingEnabled, isGs1RoutingEnabled);
  const setEnabled = useCallback(
    (next: boolean) => {
      if (engine) {
        engine.setGs1Enabled(next);
        return;
      }
      setGs1RoutingEnabled(next);
    },
    [engine]
  );
  return [enabled, setEnabled];
}
