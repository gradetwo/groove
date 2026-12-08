import React, { useEffect, useRef } from "react";
export function ClipAuditionAudio({ url, onEnded }: { url: string; onEnded?: () => void }): React.ReactElement {
  const ref = useRef<HTMLAudioElement | null>(null);
  useEffect(() => {
    const audio = ref.current;
    if (!audio) return;
    void audio.play().catch(() => undefined);
    return () => {
      audio.pause();
    };
  }, [url]);
  return <audio ref={ref} src={url} autoPlay onEnded={onEnded} data-testid="clip-audition-audio" />;
}
