/**
 * Issue 419: a company whose accounts for VAT got their numbers late, by the
 * owner's act. What stood on them before is not the credit of the last return:
 * a refund may be on another account, or VAT that couldn't be deducted on this
 * one. So for it [22] never comes from the books, only from a return recorded
 * as filed, or as stated. Until then [22] and what is worked out from it have
 * no value.
 */
import type { Fyo } from 'fyo';
import { APPROVER_ACTION } from '../selfApproval';

/** The owner's act that gives accounts their numbers. */
export const GIVE_VAT_NUMBERS = 'give_vat_account_numbers';

export interface VatNumbersGiven {
  actionId: string;
  /** Never filed one: the first day of the first return, whose [22] is 0. */
  firstReturnFrom: string | null;
}

/**
 * The last such act, or null. Read from the history without its signature: a
 * row that isn't genuine can only take figures away here.
 */
export async function vatNumbersGiven(
  fyo: Fyo
): Promise<VatNumbersGiven | null> {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return null;
  const [row] = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['name', 'detail'],
    filters: { action: GIVE_VAT_NUMBERS },
    orderBy: 'name',
    order: 'desc',
    limit: 1,
  })) as { name: string; detail?: string | null }[];
  if (!row) return null;
  let first: unknown;
  try {
    first = (JSON.parse(row.detail ?? '{}') as Record<string, unknown>)
      .firstReturnFrom;
  } catch {
    first = null;
  }
  return {
    actionId: row.name,
    firstReturnFrom: typeof first === 'string' ? first : null,
  };
}

/** The lines that go by the credit from before. */
export const BY_CREDIT_BEFORE = ['22', '40a', '40', '41', '43'];
