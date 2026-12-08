import { useEffect, useRef } from "react";
export interface UseInitialAutoPlayOptions { requested: boolean; ready: boolean; play: () => void | Promise<void>; onConsumed: () => void; }
export function useInitialAutoPlay({
  requested,
  ready,
  play,
  onConsumed,
}: UseInitialAutoPlayOptions): void {
  const consumedRef = useRef(false);
  useEffect(() => {
    if (!requested) {
      consumedRef.current = false;
      return;
    }
    if (consumedRef.current || !ready) return;
    consumedRef.current = true;
    void play();
    onConsumed();
  }, [onConsumed, play, ready, requested]);
}
