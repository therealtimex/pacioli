/**
 * Task ga1 (G3 area 1, Product/UX ga1 S3-3): one print's state, shared by
 * the two parts of PrintButton a page shows apart: its buttons in the page
 * header (PageHeader's actions) and its results (saved, what the paper
 * lacks, a failure) full width under the header. A page that shows
 * PrintButton whole gives it none: it keeps its own.
 */
import { ref } from 'vue';

/** issue 120 SG6b-2: the full paper, or the simplified tax invoice. */
export type Paper = 'full' | 'simplified';

export function printState() {
  return {
    /** The paper being printed; null when none is. */
    busy: ref<Paper | null>(null),
    error: ref(''),
    done: ref(''),
    /** issue 120 SG6: what the printed tax invoice lacks, in words. */
    lacks: ref<string[]>([]),
    /** issue 120 SG6: the list leads with "this credit note". */
    lacksCredit: ref(false),
    /** issue 120 SG6b-2: the paper the list is about (its own lead). */
    lacksPaper: ref<Paper>('full'),
    /** issue 120 SG6b-2: the way out after the full print's list. */
    wayOut: ref(false),
    /**
     * Issue 120 L26: the lack (its place in `lacks`) whose document the
     * owner's page Confirm older invoices’ UEN lists, and its party, for
     * the owner's link there; null when none.
     */
    confirmPage: ref<{ lack: number; party: string } | null>(null),
  };
}
export type PrintState = ReturnType<typeof printState>;

/** Whether the results part has anything to show. */
export const printHasResults = (s: PrintState) =>
  Boolean(s.done.value || s.error.value || s.lacks.value.length);
