import { useCallback, useEffect, useState } from "react";
import { hasStartedPlayback, markPlaybackStarted } from "../firstRun";
export interface UseFirstRunPromptOptions { isPlaying: boolean; }
export interface UseFirstRunPromptResult { visible: boolean; started: () => void; dismiss: () => void; }
export function useFirstRunPrompt({ isPlaying }: UseFirstRunPromptOptions): UseFirstRunPromptResult {
  const [visible, setVisible] = useState(() => !hasStartedPlayback());
  const retire = useCallback(() => {
    markPlaybackStarted();
    setVisible(false);
  }, []);
  useEffect(() => {
    if (isPlaying && visible) retire();
  }, [isPlaying, retire, visible]);
  return { visible, started: retire, dismiss: retire };
}
