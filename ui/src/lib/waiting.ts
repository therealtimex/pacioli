/**
 * #71 (task 71): how many approval requests wait for a decision, for the
 * navigation (beside Approvals, and on Menu below 1024 px). The shell
 * (App.vue) reads it from the server,
 * `GET /api/approvals?kind=all&waiting=1&limit=0` (#70's `waitingCount`:
 * singles and batches, pending and not superseded, from two reads), at
 * sign-in and after each page change. `null` until it is known, after a
 * failed read, signed out and for a cashier: then nothing is shown.
 */
import { reactive } from 'vue';

export const waiting = reactive({ count: null as number | null });

/** The count to show, or null: nothing waits, or it isn't known. */
export function waitingShown(count: number | null): number | null {
  return count && count > 0 ? count : null;
}
