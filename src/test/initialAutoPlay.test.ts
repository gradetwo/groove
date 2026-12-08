import { describe, it, expect, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { useInitialAutoPlay } from "../features/sequencer/hooks/useInitialAutoPlay";
const REQUESTED = { requested: true } as const;
describe("useInitialAutoPlay", () => {
  it("plays once the engine is ready, and reports that it consumed the request", () => {
    const play = vi.fn();
    const onConsumed = vi.fn();
    renderHook(() => useInitialAutoPlay({ ...REQUESTED, ready: true, play, onConsumed }));
    expect(play).toHaveBeenCalledTimes(1);
    expect(onConsumed).toHaveBeenCalledTimes(1);
  });
  it("waits for readiness instead of losing the request", () => {
    const play = vi.fn();
    const onConsumed = vi.fn();
    const { rerender } = renderHook(
      ({ ready }: { ready: boolean }) =>
        useInitialAutoPlay({ ...REQUESTED, ready, play, onConsumed }),
      { initialProps: { ready: false } }
    );
    expect(play).not.toHaveBeenCalled();
    rerender({ ready: true });
    expect(play).toHaveBeenCalledTimes(1);
    expect(onConsumed).toHaveBeenCalledTimes(1);
  });
  it("does not play again when the host re-renders after the request was consumed", () => {
    const play = vi.fn();
    const onConsumed = vi.fn();
    const { rerender } = renderHook(
      ({ tick }: { tick: number }) => {
        void tick;
        return useInitialAutoPlay({ ...REQUESTED, ready: true, play, onConsumed });
      },
      { initialProps: { tick: 0 } }
    );
    rerender({ tick: 1 });
    rerender({ tick: 2 });
    expect(play).toHaveBeenCalledTimes(1);
    expect(onConsumed).toHaveBeenCalledTimes(1);
  });
  it("does nothing while no request is pending", () => {
    const play = vi.fn();
    const onConsumed = vi.fn();
    renderHook(() => useInitialAutoPlay({ requested: false, ready: true, play, onConsumed }));
    expect(play).not.toHaveBeenCalled();
    expect(onConsumed).not.toHaveBeenCalled();
  });
  it("honours a second request after the first was consumed", () => {
    const play = vi.fn();
    const onConsumed = vi.fn();
    const { rerender } = renderHook(
      ({ requested }: { requested: boolean }) =>
        useInitialAutoPlay({ requested, ready: true, play, onConsumed }),
      { initialProps: { requested: true } }
    );
    expect(play).toHaveBeenCalledTimes(1);
    rerender({ requested: false });
    rerender({ requested: true });
    expect(play).toHaveBeenCalledTimes(2);
    expect(onConsumed).toHaveBeenCalledTimes(2);
  });
});
