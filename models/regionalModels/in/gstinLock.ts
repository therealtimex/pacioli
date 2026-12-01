/**
 * Pacioli (#24 follow-up, lead r14): a party's GSTIN, guarded in the core.
 *
 * India's GST register and GSTR-1 read a party's GSTIN as it is when the
 * return is run: an invoice does not keep it (it keeps the address, #50).
 * A new GSTIN, or none, would move the party's posted invoices between B2B
 * and B2C, or to another registration, in a return already filed. So the
 * change is refused while the party has posted (not cancelled) sales or
 * purchase invoices or notes, in the Party model's validation, whatever
 * makes it (set_party_gst, the UI, a CSV import): GSTIN_LOCKED, naming the
 * count. Unregistered <-> Consumer (no GSTIN either way) changes nothing.
 * India only: the India Party model calls this.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';

export const GSTIN_LOCKED = 'GSTIN_LOCKED';

export interface PostedInvoices {
  sales: number;
  purchase: number;
}

export class GstinLockedError extends ValidationError {
  code = GSTIN_LOCKED;
  constructor(message: string, public readonly invoices: PostedInvoices) {
    super(message);
    this.name = 'GstinLockedError';
  }
}

/** A GSTIN as compared: trimmed, upper case; empty is none. */
export function normalGstin(gstin: unknown): string | null {
  const s = typeof gstin === 'string' ? gstin.trim().toUpperCase() : '';
  return s || null;
}

/** The party's posted (submitted, not cancelled) invoices and notes. */
export async function postedInvoicesOf(
  fyo: Fyo,
  party: string
): Promise<PostedInvoices> {
  const count = async (schemaName: string) =>
    (
      await fyo.db.getAllRaw(schemaName, {
        fields: ['name'],
        filters: { party, submitted: true, cancelled: false },
      })
    ).length;
  return {
    sales: await count(ModelNameEnum.SalesInvoice),
    purchase: await count(ModelNameEnum.PurchaseInvoice),
  };
}

/** Refuses (GSTIN_LOCKED) a change of `party`'s GSTIN from `from` to `to`. */
export async function assertGstinFree(
  fyo: Fyo,
  party: string,
  from: unknown,
  to: unknown
): Promise<void> {
  const before = normalGstin(from);
  const after = normalGstin(to);
  if (before === after) return;
  const n = await postedInvoicesOf(fyo, party);
  const total = n.sales + n.purchase;
  if (!total) return;
  const one = total === 1;
  throw new GstinLockedError(
    `Changing the GSTIN of ${party} from ${before ?? 'none'} to ${
      after ?? 'none'
    }: ${party} has ${total} posted invoice${one ? '' : 's'} or note${
      one ? '' : 's'
    } (${n.sales} sales, ${
      n.purchase
    } purchase). The GST register and GSTR-1 read a party's GSTIN as it is now, not as it was on the invoice, so the change would move ${
      one ? 'it' : 'them'
    } between B2B and B2C, or to another registration, in a return already filed. Keep this party; for the new registration, create a new party.`,
    n
  );
}
