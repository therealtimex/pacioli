/** Types shared by the ui/ components. */

/**
 * The icons Icon.vue draws: Phosphor's names, plus the older `agent`,
 * `calendar` and `spinner` (icons/phosphor.ts, written by
 * ui/scripts/icons.mjs).
 */
export type { IconName } from './icons/phosphor';

/** One tab of Tabs.vue. */
export interface TabItem {
  value: string;
  label: string;
  /** Extra attributes on the tab (data-filter …). */
  attrs?: Record<string, string>;
}
