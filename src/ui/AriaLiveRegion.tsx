import React, { useState, useEffect } from "react";
import { announcer } from "../platform/announcer";
import type { AnnouncePriority } from "../platform/announcer";
export { announcer };
export type { AnnouncePriority };
export const AriaLiveRegion: React.FC = () => {
  const [politeMessage, setPoliteMessage] = useState("");
  const [assertiveMessage, setAssertiveMessage] = useState("");
  useEffect(() => {
    announcer.setListener((msg, priority) => {
      if (priority === "assertive") {
        setAssertiveMessage("");
        requestAnimationFrame(() => setAssertiveMessage(msg));
      } else {
        setPoliteMessage("");
        requestAnimationFrame(() => setPoliteMessage(msg));
      }
    });
    return () => announcer.clearListener();
  }, []);
  return (
    <>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="aria-live-polite">{politeMessage}</div>
      <div role="alert" aria-live="assertive" aria-atomic="true" className="sr-only" data-testid="aria-live-assertive">{assertiveMessage}</div>
    </>
  );
};
