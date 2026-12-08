export type MobileModule = "home" | "jam" | "challenge" | "explore" | "more";
export const MOBILE_MODULES: readonly MobileModule[] = ["home", "jam", "challenge", "explore", "more"];
export const MOBILE_MODULE_LABEL_KEYS: Record<MobileModule, string> = { home: "mobile_module_home", jam: "mobile_module_jam", challenge: "mobile_module_challenge", explore: "mobile_module_explore", more: "mobile_module_more" };
export const MOBILE_MODULE_PLAN_KEYS: Record<MobileModule, string> = {
  home: "mobile_module_home_plan",
  jam: "mobile_module_jam_plan",
  challenge: "mobile_module_challenge_plan",
  explore: "mobile_module_explore_plan",
  more: "mobile_module_more_plan",
};
function normaliseMobileModule(value: string | null | undefined): MobileModule {
  return MOBILE_MODULES.includes(value as MobileModule) ? (value as MobileModule) : "home";
}
function shouldEnterPhoneShell(input: { isMobile: boolean; mobileRoute?: MobileModule; pathname: string; search: string; }): boolean {
  if (!input.isMobile) return false;
  if (input.mobileRoute) return false;
  const path = input.pathname.replace(/\/+$/, "") || "/";
  if (path !== "/") return false;
  const params = new URLSearchParams(input.search);
  return !["tab", "genre", "groove", "m", "player"].some((key) => params.has(key));
}
export function usesClipPlayback(module: MobileModule): boolean {
  return module !== "jam" && module !== "explore";
}
