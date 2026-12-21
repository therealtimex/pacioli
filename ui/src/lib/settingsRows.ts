/**
 * G3 S7 (D4): a page's settings rows open one at a time (SettingsRow,
 * SettingsGroup). A row asks before it opens:
 *
 * - nothing else is open, or the open row has no edits: it opens, and the
 *   open row closes (nothing is lost: it had no edits);
 * - the open row has edits (a new value or a reason typed): it doesn't
 *   open; the open row says "Save or cancel this change first" and takes
 *   focus, so the owner finishes or drops that change first.
 *
 * A page calls provideSettingsRows() so its groups share one; a group
 * without one shares its own between its rows.
 */
import { inject, provide } from 'vue';
import type { InjectionKey } from 'vue';

export interface SettingsRowHandle {
  id: string;
  /** It has edits not saved yet. */
  dirty(): boolean;
  /** Close it, its edits dropped. */
  close(): void;
  /** Say "Save or cancel this change first" in it, and focus that. */
  nudge(): void;
  /** Issue 247: focus its first field (it is open). */
  focus?(): void;
}

export interface SettingsRows {
  /** May `row` open now? (See above.) */
  request(row: SettingsRowHandle): boolean;
  /** `row` closed. */
  release(row: SettingsRowHandle): void;
  /** Issue 247: whether the open row has edits not saved yet. */
  dirty(): boolean;
  /** Issue 247: focus the open row's first field; whether one is open. */
  focusOpen(): boolean;
}

export const SETTINGS_ROWS: InjectionKey<SettingsRows> =
  Symbol('settings-rows');

export function createSettingsRows(): SettingsRows {
  let open: SettingsRowHandle | null = null;
  return {
    request(row) {
      if (!open || open.id === row.id) {
        open = row;
        return true;
      }
      if (open.dirty()) {
        open.nudge();
        return false;
      }
      const was = open;
      open = row;
      was.close();
      return true;
    },
    release(row) {
      if (open?.id === row.id) open = null;
    },
    dirty() {
      return open?.dirty() ?? false;
    },
    focusOpen() {
      if (!open) return false;
      open.focus?.();
      return true;
    },
  };
}

/** For a page: all its settings rows, in every group, open one at a time. */
export function provideSettingsRows(): SettingsRows {
  const rows = createSettingsRows();
  provide(SETTINGS_ROWS, rows);
  return rows;
}

/** For SettingsGroup: the page's, else one of its own for its rows. */
export function groupSettingsRows(): SettingsRows {
  return inject(SETTINGS_ROWS, null) ?? provideSettingsRows();
}
