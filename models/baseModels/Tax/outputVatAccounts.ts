import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { OUTPUT_VAT_ACCOUNT } from 'regional/vn';

/**
 * The accounts that hold a Vietnamese company's VAT on sales, `out` (33311)
 * first: also those whose own number goes on from it, such as 33311-01 and
 * 333111, wherever they hang (issue 427). One without a number goes by the
 * nearest group above it that has one. An account with another number isn't
 * read, also below 33311: `mayBeSalesVat` names it.
 */
export async function outputVatAccounts(
  fyo: Fyo,
  out: string
): Promise<string[]> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'parentAccount', 'isGroup'],
  })) as {
    name: string;
    accountNumber?: string | null;
    parentAccount?: string | null;
    isGroup: number | boolean;
  }[];
  const byName = new Map(rows.map((r) => [r.name, r]));
  /** Its own number, or that of the nearest group above it that has one. */
  const numberOf = (name: string) => {
    const seen = new Set<string>();
    for (let at = byName.get(name); at && !seen.has(at.name); ) {
      seen.add(at.name);
      const number = String(at.accountNumber ?? '').trim();
      if (number) return number;
      at = byName.get(at.parentAccount ?? '');
    }
    return '';
  };
  const others = rows
    .filter((r) => !r.isGroup && r.name !== out)
    .map((r) => r.name)
    .filter((name) => numberOf(name).startsWith(OUTPUT_VAT_ACCOUNT));
  return [out, ...others.sort()];
}
