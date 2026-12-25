/**
 * Issue 375: where a till session's cash-out entry stands, the one Pacioli
 * drafts when nobody could approve the session with its cash-out. One
 * reading for the close (what a later request may change) and for the
 * session's view (lead's reading 2, S3): asked for alone or in a batch.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { discardCovers } from '../lapse';

export type CashOutEntryState =
  | 'draft'
  | 'asked'
  | 'approved'
  | 'rejected'
  | 'posted'
  | 'gone';

type Row = Record<string, unknown>;

export async function cashOutEntryState(
  fyo: Fyo,
  name: string
): Promise<CashOutEntryState> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['submitted', 'cancelled'],
    filters: { name },
  })) as Row[];
  if (!row || Number(row.cancelled)) return 'gone';
  if (Number(row.submitted)) return 'posted';
  // What could still post it, alone or in a batch (the discard's own rule).
  const open = await discardCovers(fyo, ModelNameEnum.JournalEntry, name);
  const standing = [...open.approvals, ...open.batches];
  if (standing.some((r) => r.status === 'approved')) return 'approved';
  if (standing.some((r) => r.status === 'pending')) return 'asked';
  // Else the last decision on it, alone or in a batch.
  const of = { referenceType: ModelNameEnum.JournalEntry, referenceName: name };
  const alone = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['status', 'created'],
    filters: of,
  })) as Row[];
  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['batch'],
    filters: of,
  })) as Row[];
  const batches = items.length
    ? ((await fyo.db.getAllRaw('AgentApprovalBatch', {
        fields: ['status', 'created'],
        filters: { name: ['in', items.map((i) => String(i.batch))] },
      })) as Row[])
    : [];
  // Both tables keep `created` in the same ISO form, so the texts compare
  // as times (core-dev's reading 3); within one millisecond the order is
  // the database's.
  const last = [...alone, ...batches].sort((a, b) =>
    String(a.created) < String(b.created) ? 1 : -1
  )[0];
  return last?.status === 'rejected' ? 'rejected' : 'draft';
}
