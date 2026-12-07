/** #81: read the live documents and insert-only discard events together. */
import type { Fyo } from 'fyo';
import { storedCalendarDate } from 'utils/dates';
import { fieldError } from '../errors';
import { InferShape, s } from '../spec';
import type { ReadTool } from '../types';
import type {
  NumberSeriesHistoryAnswer,
  NumberSeriesHistoryRow,
} from '../viewTypes';
import { SERIES_TYPES } from './numberSeries';

export const numberSeriesHistoryInput = s.object({
  schemaName: s.enum(SERIES_TYPES, 'The document type named by the series.'),
  prefix: s.string({ max: 200, description: 'Exact number-series prefix.' }),
  from: s.date('First document date, inclusive.'),
  to: s.date('Last document date, inclusive.'),
});

export async function numberSeriesHistory(
  fyo: Fyo,
  input: InferShape<typeof numberSeriesHistoryInput.shape>
): Promise<NumberSeriesHistoryAnswer> {
  const { schemaName, prefix, from, to } = input;
  if (to < from) throw fieldError('to', `must be on or after from (${from})`);
  const [series] = await fyo.db.getAllRaw('NumberSeries', {
    fields: ['name', 'referenceType'],
    filters: { name: prefix },
  });
  if (!series || series.referenceType !== schemaName) {
    throw fieldError(
      'prefix',
      `series "${prefix}" does not name ${schemaName} documents`,
      'NOT_FOUND'
    );
  }
  const fields = ['name', 'date'];
  for (const field of ['submitted', 'cancelled']) {
    if (fyo.getField(schemaName, field)) fields.push(field);
  }
  const documents = await fyo.db.getAllRaw(schemaName, {
    fields,
    filters: { numberSeries: prefix },
  });
  const numbers: NumberSeriesHistoryRow[] = [];
  for (const doc of documents) {
    const name = String(doc.name);
    const suffix = name.startsWith(prefix) ? name.slice(prefix.length) : '';
    if (!/^\d+$/.test(suffix) || !Number.isSafeInteger(Number(suffix)))
      continue;
    numbers.push({
      schemaName,
      prefix,
      number: Number(suffix),
      name,
      date: storedCalendarDate(doc.date as string | null),
      status: doc.cancelled ? 'cancelled' : doc.submitted ? 'posted' : 'draft',
      discarded: null,
    });
  }
  const events = await fyo.db.getAllRaw('AuditRecord', {
    fields: ['name', 'after'],
    filters: { kind: 'NumberSeriesDiscarded', targetType: schemaName },
  });
  for (const row of events) {
    const event = JSON.parse(String(row.after)) as {
      prefix: string;
      number: number;
      name: string;
      date: string | null;
      at: string;
      by: string;
      reason: string | null;
    };
    if (event.prefix !== prefix) continue;
    numbers.push({
      schemaName,
      prefix,
      number: event.number,
      name: event.name,
      date: event.date,
      status: 'discarded',
      discarded: {
        at: event.at,
        by: event.by,
        reason: event.reason,
        auditRecord: String(row.name),
      },
    });
  }
  return {
    schemaName,
    prefix,
    from,
    to,
    numbers: numbers
      .filter((r) => r.date !== null && r.date >= from && r.date <= to)
      .sort(
        (a, b) =>
          a.number - b.number ||
          a.name.localeCompare(b.name) ||
          // core r88: a number discarded twice, in the order discarded (the
          // event names :2, :3, ... break a tie within one millisecond).
          (a.discarded?.at ?? '').localeCompare(b.discarded?.at ?? '') ||
          (a.discarded?.auditRecord ?? '').localeCompare(
            b.discarded?.auditRecord ?? '',
            undefined,
            { numeric: true }
          )
      ),
  };
}

export const getNumberSeriesHistoryTool: ReadTool = {
  name: 'get_number_series_history',
  kind: 'read',
  description:
    'List a number series by document date (from/to inclusive), in numeric order: draft, posted, cancelled and discarded numbers. A discarded number keeps its type, name, date, discard time, who and reason in an insert-only audit event, and is never reused. It is no longer a document and has no ledger rows. Read-only; no approval or action-log row.',
  input: numberSeriesHistoryInput,
  async run({ fyo }, input: InferShape<typeof numberSeriesHistoryInput.shape>) {
    return numberSeriesHistory(fyo, input);
  },
};
