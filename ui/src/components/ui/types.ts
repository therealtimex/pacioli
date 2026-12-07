/** Types shared by the ui/ components. The glyphs Icon.vue draws: */
export type IconName =
  | 'info'
  | 'check-circle'
  | 'warning'
  | 'warning-circle'
  | 'x'
  | 'user'
  | 'agent'
  | 'shield'
  | 'spinner'
  | 'folder-open'
  | 'sun'
  | 'moon'
  | 'monitor'
  | 'calendar';

/** One tab of Tabs.vue. */
export interface TabItem {
  value: string;
  label: string;
  /** Extra attributes on the tab (data-filter …). */
  attrs?: Record<string, string>;
}
