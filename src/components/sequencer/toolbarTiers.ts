export type ToolbarTier = 1 | 2 | 3;
export interface ToolbarTierItem {
  id: string;
  labelKey: string;
  shortcut?: string;
  shortcutAliases?: readonly string[];
  reachableVia?: string;
  tier: ToolbarTier;
  testId?: string;
}
export const TIER_1_PRIMARY: readonly ToolbarTierItem[] = [
  { id: "sidebar-toggle", labelKey: "toolbar_dossier_short", tier: 1 },
  { id: "play", labelKey: "toolbar_play", shortcut: "Space", tier: 1 },
  { id: "bpm", labelKey: "toolbar_bpm_title", tier: 1 },
  { id: "pattern-slot", labelKey: "toolbar_pattern_a_title", tier: 1 },
  { id: "bar-nav", labelKey: "toolbar_bar_label", tier: 1 },
  { id: "velocity-lane", labelKey: "toolbar_velocity_label", shortcut: "V", tier: 1 },
  { id: "euclid", labelKey: "toolbar_euclid_label", shortcut: "E", tier: 1 },
  { id: "analyzer", labelKey: "toolbar_analyzer_label", shortcut: "O", tier: 1 },
  { id: "undo", labelKey: "toolbar_undo_title", shortcut: "Ctrl/Cmd+Z", tier: 1 },
  { id: "redo", labelKey: "toolbar_redo_title", shortcut: "Ctrl/Cmd+Shift+Z", shortcutAliases: ["Ctrl/Cmd+Y"], tier: 1 },
  { id: "maximize", labelKey: "toolbar_fullscreen_enter_label", tier: 1 },
  { id: "fold-toggle", labelKey: "toolbar_fold_compact", testId: "toolbar-fold-toggle", tier: 1 },
  { id: "more", labelKey: "toolbar_advanced_label", tier: 1 },
  { id: "export", labelKey: "toolbar_export_menu", tier: 1 },
];
export const TIER_2: readonly ToolbarTierItem[] = [
  { id: "tap-tempo", labelKey: "toolbar_tap_tempo_title", tier: 2 },
  { id: "metronome", labelKey: "toolbar_metronome_label", tier: 2 },
  { id: "count-in", labelKey: "toolbar_count_in_title", tier: 2 },
  { id: "record-arm", labelKey: "toolbar_record_title", tier: 2 },
  { id: "drum-kit", labelKey: "toolbar_drum_kit_label", tier: 2 },
  { id: "drums-only", labelKey: "toolbar_drums_only_label", shortcut: "D", reachableVia: "more", tier: 2 },
  { id: "meter", labelKey: "toolbar_meter_label", tier: 2 },
  { id: "grid", labelKey: "toolbar_grid_label", tier: 2 },
  { id: "length", labelKey: "toolbar_length_label", tier: 2 },
  { id: "tool-mode", labelKey: "toolbar_tool_label", tier: 2 },
  { id: "song-mode", labelKey: "toolbar_song_mode_title", tier: 2 },
  { id: "arrangement", labelKey: "toolbar_arrangement_title", tier: 2 },
  { id: "console", labelKey: "console_float_toggle", shortcut: "C", reachableVia: "more", testId: "studio-console-toggle", tier: 2 },
  { id: "piano-roll-toggle", labelKey: "roll_toggle", testId: "toolbar-piano-roll-toggle", tier: 2 },
  { id: "keyboard-mode", labelKey: "toolbar_keyboard_label", tier: 2 },
  { id: "project-hub", labelKey: "toolbar_project_hub_title", shortcut: "P", reachableVia: "more", tier: 2 },
  { id: "inspire", labelKey: "toolbar_inspire_label", tier: 2 },
  { id: "swing", labelKey: "swing", tier: 2 },
];
export const TIER_3: readonly ToolbarTierItem[] = [
  { id: "blind-compare", labelKey: "toolbar_blind_label", tier: 3 },
  { id: "quick-tools", labelKey: "toolbar_quick_tools_placeholder", tier: 3 },
  { id: "import-midi", labelKey: "toolbar_import_label", tier: 3 },
  { id: "genre-maker", labelKey: "toolbar_genre_maker_label", tier: 3 },
  { id: "share", labelKey: "share_groove", tier: 3 },
  { id: "sequencer-help", labelKey: "toolbar_help_title", tier: 3 },
  { id: "fine-remove-steps", labelKey: "toolbar_remove_steps", tier: 3 },
  { id: "fine-add-steps", labelKey: "toolbar_add_steps", tier: 3 },
  { id: "fine-add-1-bar", labelKey: "toolbar_add_1_bar", tier: 3 },
  { id: "fine-add-2-bars", labelKey: "toolbar_add_2_bars", tier: 3 },
  { id: "fx-filter-toggle", labelKey: "toolbar_fx_filter", tier: 3 },
  { id: "fx-filter-cutoff", labelKey: "toolbar_fx_filter_cutoff", tier: 3 },
  { id: "fx-filter-type", labelKey: "toolbar_fx_filter_type", tier: 3 },
  { id: "fx-filter-q", labelKey: "toolbar_fx_filter_q", tier: 3 },
  { id: "fx-saturation-toggle", labelKey: "toolbar_fx_saturation", tier: 3 },
  { id: "fx-saturation-drive", labelKey: "toolbar_fx_saturation_drive", tier: 3 },
  { id: "fx-chorus-toggle", labelKey: "toolbar_fx_chorus", tier: 3 },
  { id: "fx-chorus-mix", labelKey: "toolbar_fx_chorus_mix", tier: 3 },
  { id: "fx-chorus-rate", labelKey: "toolbar_fx_chorus_rate", tier: 3 },
  { id: "fx-bitcrusher-toggle", labelKey: "toolbar_fx_bitcrusher", tier: 3 },
  { id: "fx-bit-depth", labelKey: "toolbar_fx_bit_depth", tier: 3 },
  { id: "fx-advanced-toggle", labelKey: "toolbar_fx_advanced", tier: 3 },
  { id: "haptic-toggle", labelKey: "toolbar_haptic_title", tier: 3 },
  { id: "haptic-intensity", labelKey: "toolbar_haptic_intensity", tier: 3 },
  { id: "pan-left", labelKey: "toolbar_scroll_left", tier: 3 },
  { id: "pan-right", labelKey: "toolbar_scroll_right", tier: 3 },
  { id: "drawer-close", labelKey: "toolbar_drawer_close", tier: 3 },
];
export const ALL_TIER_ITEMS: readonly ToolbarTierItem[] = [...TIER_1_PRIMARY, ...TIER_2, ...TIER_3];
export const TIER_1_MAX = 14;
const DEFAULT_VISIBLE_IDS: readonly string[] = TIER_1_PRIMARY.map((item) => item.id);
export function tierOf(id: string): ToolbarTier | undefined {
  return ALL_TIER_ITEMS.find((item) => item.id === id)?.tier;
}
export function isControlVisible(id: string, showAdvanced: boolean): boolean {
  return tierOf(id) === 1 || showAdvanced;
}
function shortcutBindings(): string[] {
  return ALL_TIER_ITEMS.flatMap((item) => [...(item.shortcut ? [item.shortcut] : []), ...(item.shortcutAliases ?? [])]);
}
function bindingKey(token: string): string {
  const parts = token.split("+");
  return parts[parts.length - 1].trim().toUpperCase();
}
function validateTiers(items: readonly ToolbarTierItem[]): string[] {
  const violations: string[] = [];
  const firstIdIndex = new Map<string, number>();
  const firstShortcutOwner = new Map<string, string>();
  const allIds = new Set(items.map((item) => item.id));
  const tier1Ids = new Set(items.filter((item) => item.tier === 1).map((item) => item.id));
  let tier1Count = 0;
  items.forEach((item, index) => {
    const where = `item #${index}${item.id ? ` ("${item.id}")` : ""}`;
    if (!item.id || item.id.trim() === "") {
      violations.push(`${where}: empty id`);
    } else if (firstIdIndex.has(item.id)) {
      violations.push(
        `${where}: duplicate id "${item.id}" (first seen at #${firstIdIndex.get(item.id)})`,
      );
    } else {
      firstIdIndex.set(item.id, index);
    }
    if (!item.labelKey || item.labelKey.trim() === "") {
      violations.push(`${where}: empty labelKey`);
    }
    if (item.tier === 1) {
      tier1Count += 1;
      if (item.reachableVia) {
        violations.push(
          `${where}: tier 1 item declares reachableVia "${item.reachableVia}" — it is already visible`,
        );
      }
    } else if (item.reachableVia) {
      if (!allIds.has(item.reachableVia)) {
        violations.push(`${where}: reachableVia "${item.reachableVia}" is not a known control id`);
      } else if (!tier1Ids.has(item.reachableVia)) {
        violations.push(
          `${where}: reachableVia "${item.reachableVia}" is not a tier 1 item, so it cannot keep this control reachable`,
        );
      }
    }
    const tokens = [...(item.shortcut ? [item.shortcut] : []), ...(item.shortcutAliases ?? [])];
    if (tokens.length > 0 && item.tier !== 1 && !item.reachableVia) {
      violations.push(
        `${where}: shortcut "${tokens[0]}" on a tier ${item.tier} item with no reachableVia — a keyboard binding must be visible (tier 1) or reachable from a tier 1 surface`,
      );
    }
    for (const raw of tokens) {
      const token = raw.toLowerCase();
      if (firstShortcutOwner.has(token)) {
        violations.push(
          `${where}: duplicate shortcut "${raw}" (already bound to "${firstShortcutOwner.get(token)}")`,
        );
      } else {
        firstShortcutOwner.set(token, item.id || where);
      }
    }
  });
  if (tier1Count > TIER_1_MAX) {
    violations.push(`tier 1 has ${tier1Count} items, over TIER_1_MAX (${TIER_1_MAX})`);
  }
  return violations;
}
