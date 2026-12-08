export type PlayheadListener = (step: number) => void;
const listeners = new Set<PlayheadListener>();
export function publishPlayhead(step: number): void {
  for (const listener of listeners) {
    try {
      listener(step);
    } catch {
      // A listener must never be able to stop the transport's step callback.
    }
  }
}
export function subscribePlayhead(listener: PlayheadListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function resetPlayheadBus(): void {
  listeners.clear();
}
