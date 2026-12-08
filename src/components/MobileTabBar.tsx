import React from "react";
import { Music2, Compass, GraduationCap, SlidersHorizontal, User } from "lucide-react";
import { useLanguage } from "../i18n/LanguageContext";
import type { NavTab } from "./Header";
import type { RouteState } from "../app/router";
export interface MobileTabEntry { kind: "tab"; id: string; tab: NavTab; icon: React.ReactNode; labelKey: string; aliases?: NavTab[]; }
export interface MobileSheetAction { kind: "action"; id: "search" | "settings" | "help" | "updates"; labelKey: string; descKey: string; }
export interface MobileSheetTab { kind: "tab"; tab: NavTab; labelKey: string; descKey: string; }
export interface MobileSheetLink { kind: "link"; id: string; href: string; route?: Partial<RouteState>; labelKey: string; descKey: string; }
export const MOBILE_PRIMARY_TABS: readonly MobileTabEntry[] = [
  { kind: "tab", id: "studio", tab: "studio", icon: <Music2 className="h-5 w-5" />, labelKey: "nav_studio" },
  {
    kind: "tab",
    id: "explore",
    tab: "galaxy",
    icon: <Compass className="h-5 w-5" />,
    labelKey: "nav_explore",
    aliases: ["galaxy", "horizontal-timeline", "vertical-timeline", "detail"],
  },
  {
    kind: "tab",
    id: "learn",
    tab: "challenge",
    icon: <GraduationCap className="h-5 w-5" />,
    labelKey: "nav_learn",
    aliases: ["challenge", "masterclass"],
  },
  {
    kind: "tab",
    id: "tools",
    tab: "chords",
    icon: <SlidersHorizontal className="h-5 w-5" />,
    labelKey: "nav_tools",
    aliases: ["chords", "kick", "analyzer", "compare", "maker"],
  },
  { kind: "tab", id: "you", tab: "studio", icon: <User className="h-5 w-5" />, labelKey: "nav_you" },
] as const;
export const MOBILE_SHEET_GROUPS: ReadonlyArray<{ titleKey: string; items: ReadonlyArray<MobileSheetTab | MobileSheetAction | MobileSheetLink>; }> = [
  {
    titleKey: "mobile_more_create",
    items: [
      { kind: "link", id: "new-project", href: "/new", route: { tab: "studio", newProject: true }, labelKey: "nav_new_project", descKey: "nav_new_project_desc" },
      { kind: "tab", tab: "chords", labelKey: "nav_chords", descKey: "nav_chords_desc" },
      { kind: "tab", tab: "kick", labelKey: "nav_kick", descKey: "nav_kick_desc" },
      { kind: "tab", tab: "maker", labelKey: "nav_maker", descKey: "nav_maker_desc" },
    ],
  },
  {
    titleKey: "mobile_more_learn",
    items: [
      { kind: "tab", tab: "challenge", labelKey: "nav_challenge", descKey: "nav_challenge_desc" },
      { kind: "tab", tab: "masterclass", labelKey: "nav_masterclass", descKey: "nav_masterclass_desc" },
    ],
  },
  {
    titleKey: "mobile_more_explore",
    items: [
      { kind: "tab", tab: "horizontal-timeline", labelKey: "nav_timeline_h", descKey: "nav_timeline_h_desc" },
      { kind: "tab", tab: "vertical-timeline", labelKey: "nav_timeline_v", descKey: "nav_timeline_v_desc" },
      { kind: "tab", tab: "compare", labelKey: "nav_compare", descKey: "nav_compare_desc" },
      { kind: "tab", tab: "analyzer", labelKey: "nav_analyzer", descKey: "nav_analyzer_desc" },
    ],
  },
  {
    titleKey: "mobile_more_you",
    items: [
      { kind: "action", id: "search", labelKey: "search_placeholder", descKey: "mobile_action_search_desc" },
      { kind: "action", id: "settings", labelKey: "settings_open", descKey: "mobile_action_settings_desc" },
      { kind: "action", id: "help", labelKey: "help_manual_title", descKey: "mobile_action_help_desc" },
      { kind: "action", id: "updates", labelKey: "header_updates_btn", descKey: "mobile_action_updates_desc" },
    ],
  },
] as const;
export interface MobileTabBarProps { activeTab: NavTab; onSelectTab: (tab: NavTab) => void; onOpenSheet: () => void; embedded?: boolean; }
export const MobileTabBar: React.FC<MobileTabBarProps> = ({
  activeTab,
  onSelectTab,
  onOpenSheet,
  embedded = false,
}) => {
  const { t } = useLanguage();
  const isActive = (entry: MobileTabEntry): boolean => {
    if (entry.id === "you") return false;
    if (entry.tab === activeTab) return true;
    return Boolean(entry.aliases?.includes(activeTab));
  };
  return (
    <nav
      data-testid="mobile-tab-bar"
      data-embedded={embedded ? "true" : "false"}
      aria-label={t("mobile_nav_label")}
      className={
        embedded
          ? "h-full w-full border-l border-line bg-panel/95 backdrop-blur-lg"
          : "fixed inset-x-0 bottom-0 z-[70] border-t border-line bg-panel/95 backdrop-blur-lg"
      }
      style={embedded ? undefined : { paddingBottom: "max(0px, env(safe-area-inset-bottom, 0px))" }}
    >
      <ul className="flex h-full items-stretch justify-around">
        {MOBILE_PRIMARY_TABS.map((entry) => {
          const active = isActive(entry);
          const isSheetOpener = entry.id === "you";
          return (
            <li key={entry.id} className="flex-1">
              <button
                type="button"
                onPointerUp={(e) => {
                  e.preventDefault();
                  if (isSheetOpener) {
                    onOpenSheet();
                    return;
                  }
                  onSelectTab(entry.tab);
                }}
                data-testid={`mobile-tab-${entry.id}`}
                aria-current={active ? "page" : undefined}
                aria-haspopup={isSheetOpener ? "dialog" : undefined}
                className={`relative flex min-h-[52px] w-full flex-col items-center justify-center gap-0.5 px-1 pt-1.5 pb-1 transition-colors ${
                  active ? "text-accent" : "text-text-dim"
                }`}
              >
                <span className="relative">{entry.icon}</span>
                <span className="text-[10px] font-semibold leading-none">{t(entry.labelKey)}</span>
                {active && (
                  <span aria-hidden="true" className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-accent" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
