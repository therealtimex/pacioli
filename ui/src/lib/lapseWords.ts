/**
 * Issue 414 U3.2b (Product/UX's S2): what a button lapses, by its documents
 * with each request id, as LapseDocuments.vue and the dialogs say it.
 */
import { documentTypeName } from './docTypes';
import { t } from './session';
import type { ApprovalDocuments } from './users';

/** "Journal entry JV-1003 (APR-0003)", or the id alone if it isn't known. */
export function lapseLabel(id: string, documents?: ApprovalDocuments): string {
  const d = documents?.[id];
  if (!d) return id;
  const doc = `${documentTypeName(t, d.schemaName)} ${d.name}`;
  return d.items && d.items > 1
    ? t('users.lapseList.batch', { doc, count: d.items - 1, id })
    : `${doc} (${id})`;
}

/** The first few for a sentence, then how many more. */
export function lapseSummary(
  ids: string[],
  documents?: ApprovalDocuments
): string {
  const shown = ids.slice(0, 3).map((id) => lapseLabel(id, documents));
  return ids.length > 3
    ? `${shown.join(', ')} ${t('users.lapseList.more', {
        count: ids.length - 3,
      })}`
    : shown.join(', ');
}
