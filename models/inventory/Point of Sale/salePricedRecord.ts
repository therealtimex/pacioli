/**
 * Issue 325: the record of what a till sale was priced with, an
 * `AuditRecord` of kind `TillSalePriced`. With it a session can still be
 * approved after a price rule, coupon or loyalty program changed, so only
 * the till writes one, with the sale (agent-tools/till/salePriced.ts).
 *
 * A model's write guard runs synchronously, so the till opens a permit for
 * its one sale around the insert, as the what-if gate does for its trace
 * (models/whatif/trace.ts). One for each company is enough: its writes run one
 * after another (server/http.ts), so two sales never overlap.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export const SALE_PRICED_KIND = 'TillSalePriced';
export const SALE_PRICED_REFUSED = 'TILL_SALE_PRICED_REFUSED';

export class SalePricedRefusedError extends ValidationError {
  code = SALE_PRICED_REFUSED;
  constructor(message: string) {
    super(message);
    this.name = 'SalePricedRefusedError';
  }
}

type Permit = { session: string; invoice: string };
const permits = new WeakMap<Fyo, Permit>();

/** Only the till calls this, in the sale's transaction, around the insert. */
export async function withSalePricedPermit<T>(
  fyo: Fyo,
  permit: Permit,
  fn: () => Promise<T>
): Promise<T> {
  if (permits.has(fyo)) throw new Error('a sale is being recorded already');
  permits.set(fyo, permit);
  try {
    return await fn();
  } finally {
    permits.delete(fyo);
  }
}

/** The guard `AuditRecord.guardWrite` runs on an insert. */
export function guardSalePricedInsert(payload: unknown, fyo: unknown): void {
  const row = (payload ?? {}) as Record<string, unknown>;
  if (row.kind !== SALE_PRICED_KIND) return;
  const permit = fyo ? permits.get(fyo as Fyo) : undefined;
  if (
    permit &&
    row.targetType === ModelNameEnum.TillSession &&
    row.targetName === permit.session &&
    row.referenceType === ModelNameEnum.SalesInvoice &&
    row.referenceName === permit.invoice
  ) {
    // For one record: a second one would leave the sale without a proof.
    permits.delete(fyo as Fyo);
    return;
  }
  throw new SalePricedRefusedError(
    `Refused to write an AuditRecord of kind ${SALE_PRICED_KIND}: only the till writes one, with the sale it records. Nothing was written.`
  );
}
