/** #81: retain a discarded draft's number without retaining a document.
 * Call inside the discard transaction: the event and deletion commit together.
 * No change to naming, posting content, or approvals is needed.
 */
import type { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import { storedCalendarDate } from 'utils/dates';

export async function recordNumberSeriesDiscard(
  doc: Doc,
  actor: {
    by: string;
    reason: string | null;
    source: string;
    referenceType: string;
    referenceName: string;
  }
): Promise<void> {
  const prefix = doc.numberSeries;
  if (typeof prefix !== 'string' || typeof doc.name !== 'string') return;
  const suffix = doc.name.startsWith(prefix)
    ? doc.name.slice(prefix.length)
    : '';
  if (!/^\d+$/.test(suffix) || !Number.isSafeInteger(Number(suffix))) return;
  const at = new Date().toISOString();
  const event = {
    schemaName: doc.schemaName,
    prefix,
    number: Number(suffix),
    name: doc.name,
    date: storedCalendarDate(doc.date as Date | undefined),
    at,
    by: actor.by,
    reason: actor.reason?.trim() || null,
  };
  await doc.fyo.doc
    .getNewDoc(ModelNameEnum.AuditRecord, {
      name: `number-series-discard:${doc.schemaName}:${doc.name}`,
      run: `${actor.source}:${actor.referenceName}`,
      source: actor.source,
      kind: 'NumberSeriesDiscarded',
      referenceType: actor.referenceType,
      referenceName: actor.referenceName,
      targetType: doc.schemaName,
      targetName: doc.name,
      before: 'null',
      after: JSON.stringify(event),
      note: `${actor.source} by ${actor.by}: ${event.reason ?? ''}`,
    })
    .sync();
}
