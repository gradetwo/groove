export const DESKTOP_PREFERENCE_KEY = "groove:prefer-desktop-shell";
export function shouldEnterPhoneShell(input: { pathname: string; search?: string; isPhone: boolean; prefersDesktop?: boolean; }): boolean {
  const { pathname, search = "", isPhone, prefersDesktop = false } = input;
  if (!isPhone || prefersDesktop) return false;
  const normalized = pathname.replace(/\/+$/, "") || "/";
  if (normalized === "/m") return false;
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  if (params.get("desktop") === "1" || params.get("shell") === "desktop") return false;
  return true;
}
