/**
 * Issue 419: a company whose accounts for VAT got their numbers late, by the
 * owner's act. What stood on them before is not the credit of the last return:
 * a refund may be on another account, or VAT that couldn't be deducted on this
 * one. So for it [22] never comes from the books, only from a return recorded
 * as filed, or as stated. Until then [22] and what is worked out from it have
 * no value.
 */
import type { Fyo } from 'fyo';
import { INPUT_VAT_ACCOUNT, OUTPUT_VAT_ACCOUNT } from 'regional/vn';
import { APPROVER_ACTION } from '../selfApproval';

/** The owner's act that gives accounts their numbers. */
export const GIVE_VAT_NUMBERS = 'give_vat_account_numbers';
/** The way on, in the refusals that a missing number brings. */
export const OWNER_GIVES_NUMBER =
  'An account from another program that already has this VAT, as in a file from Frappe Books, can get the number: the owner does that on the page of the VAT return (Reports), not you.';
/** And the one that takes them back; what is said here stays. */
export const TAKE_BACK_VAT_NUMBERS = 'take_back_vat_account_numbers';

export interface VatNumbersGiven {
  actionId: string;
  /** Never filed one: the first day of the first return, whose [22] is 0. */
  firstReturnFrom: string | null;
  /** Every number given so far, whether the account still has it or not. */
  numbers: { number: string; account: string }[];
}

/** What the act keeps of itself. */
type Its = Partial<VatNumbersGiven> & { filedReturn?: string };

/**
 * The last such act, or null; what an earlier one said holds until another
 * says otherwise. Read from the history without its signature: a row that
 * isn't genuine can only leave [22] empty here, or 0 in one return, and so
 * never give a credit.
 */
export async function vatNumbersGiven(
  fyo: Fyo
): Promise<VatNumbersGiven | null> {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return null;
  const rows = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['name', 'detail'],
    filters: { action: GIVE_VAT_NUMBERS },
  })) as { name: string; detail?: string | null }[];
  // By number, as they are given (nextActionId): as text, APA-10000 is
  // before APA-9999.
  const at = (name: string) => Number(/^APA-(\d+)$/.exec(name)?.[1] ?? 0);
  rows.sort((a, b) => at(a.name) - at(b.name));
  if (!rows.length) return null;
  const out: VatNumbersGiven = {
    actionId: rows[rows.length - 1].name,
    firstReturnFrom: null,
    numbers: [],
  };
  for (const row of rows) {
    let its: Its | null = null;
    try {
      its = JSON.parse(row.detail ?? '{}') as Its;
    } catch {
      // Not to be read: only that there was one.
    }
    if (typeof its?.firstReturnFrom === 'string')
      out.firstReturnFrom = its.firstReturnFrom;
    // A last filed return was given with it: so there was one before.
    else if (its?.filedReturn) out.firstReturnFrom = null;
    if (Array.isArray(its?.numbers)) out.numbers.push(...its!.numbers);
  }
  return out;
}

/**
 * When the owner's act first gave this company the two accounts that a return
 * needs; null: no act gave either. No version showed a return before.
 */
export async function returnPossibleSince(fyo: Fyo): Promise<Date | null> {
  if (fyo.singles.SystemSettings?.countryCode !== 'vn') return null;
  const rows = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['created', 'detail'],
    filters: { action: GIVE_VAT_NUMBERS },
  })) as { created?: string; detail?: string | null }[];
  const first = new Map<string, number>();
  for (const row of rows) {
    const at = new Date(row.created ?? '').getTime();
    let its: Its = {};
    try {
      its = JSON.parse(row.detail ?? '{}') as Its;
    } catch {
      // Not to be read: it takes no notice away.
    }
    if (!Number.isNaN(at) && Array.isArray(its.numbers))
      for (const { number } of its.numbers)
        if (number === INPUT_VAT_ACCOUNT || number === OUTPUT_VAT_ACCOUNT)
          first.set(number, Math.min(at, first.get(number) ?? at));
  }
  // Both, where both were missing; taken back and given again, the first time.
  return first.size ? new Date(Math.max(...first.values())) : null;
}

/**
 * Whether the return from `from` on is the company's first, whose [22] is 0:
 * as the owner said, and no earlier one is recorded as filed.
 */
export const isFirstReturn = (
  numbers: Pick<VatNumbersGiven, 'firstReturnFrom'>,
  from: string,
  filed: { to: string }[]
) => numbers.firstReturnFrom === from && !filed.some((x) => x.to < from);

/** The lines that go by the credit from before. */
export const BY_CREDIT_BEFORE = ['22', '40a', '40', '41', '43'];
