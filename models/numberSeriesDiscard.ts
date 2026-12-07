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
  // core r88 (core r85 note 3): the name is per number, so a number issued
  // again (its series edited outside set_number_series) and discarded again
  // would hit the first event's key and fail the discard. The first event
  // keeps the plain name; a later one takes the next free `:2`, `:3`, ...
  const base = `number-series-discard:${doc.schemaName}:${doc.name}`;
  let name = base;
  for (let n = 2; await doc.fyo.db.exists(ModelNameEnum.AuditRecord, name); n++)
    name = `${base}:${n}`;
  await doc.fyo.doc
    .getNewDoc(ModelNameEnum.AuditRecord, {
      name,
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
