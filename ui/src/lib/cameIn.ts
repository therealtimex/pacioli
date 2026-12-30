/**
 * Issue 460: a bill whose goods may have come in with a receipt that has no
 * bill, in a company whose VAT is part of the cost (VatInCostNotice.vue).
 */
import { SHOWN } from './beforeItsBill';
import type { VatInCost } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;
type Named = VatInCost & { name?: string };

const cameIn = (n: Named) => n.left.filter((l) => l.kind === 'cameIn');

/** What to do with the bill, by how far it is: each a paragraph. */
export function cameInWays(
  n: Named,
  context: 'approval' | 'batch' | 'draft' | 'posted',
  status: string | undefined,
  t: T
): string[] {
  if (!cameIn(n).length) return [];
  const same =
    status === 'approved'
      ? 'vatInCost.sameApproved'
      : status !== 'pending'
      ? 'vatInCost.sameDraft'
      : context === 'batch'
      ? 'vatInCost.sameBatch'
      : 'vatInCost.sameAsked';
  return [
    `${t(same, { bill: n.name ?? '' })} ${t('vatInCost.sameTell')}`,
    t('vatInCost.otherDelivery'),
  ];
}

/** The sentence above the decision: each bill and its receipts, or none. */
export function cameInAbove(
  notes: Named[] | undefined,
  isBatch: boolean,
  t: T
): string {
  const its = (notes ?? [])
    .map((n) => ({
      bill: n.name ?? '',
      receipts: [...new Set(cameIn(n).flatMap((l) => l.receipts))].join(', '),
    }))
    .filter((x) => x.receipts);
  if (!its.length) return '';
  if (its.length === 1)
    return t(
      isBatch ? 'vatInCost.cameInAboveBatch' : 'vatInCost.cameInAbove',
      its[0]
    );
  const first = its
    .slice(0, SHOWN)
    .map((x) => `${x.bill} (${x.receipts})`)
    .join(', ');
  const more = its.length - SHOWN;
  return t('vatInCost.cameInAboveMany', {
    bills:
      more > 0 ? `${first} ${t('beforeItsBill.more', { count: more })}` : first,
  });
}
