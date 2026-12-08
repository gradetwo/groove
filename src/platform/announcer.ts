export type AnnouncePriority = "polite" | "assertive";
type Listener = (message: string, priority: AnnouncePriority) => void;
class AnnouncerService {
  private listener: Listener | null = null;
  setListener(fn: Listener) {
    this.listener = fn;
  }
  clearListener() {
    this.listener = null;
  }
  announce(message: string, priority: AnnouncePriority = "polite") {
    if (this.listener) this.listener(message, priority);
  }
}
export const announcer = new AnnouncerService();
