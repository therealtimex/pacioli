/**
 * Issue 289: the VAT category of a sale on a company's own tax template, when
 * the template makes it clear. The VAT list and the return 01/GTGT then count
 * the sale as they count one on Pacioli's own template at that rate.
 *
 * Clear is one row, at exactly 10, 8 or 5 %, whose VAT goes to the output VAT
 * account the list reads, straight or once the sale is paid (issue 296): the
 * return can't wait for the payment (VAT Law Art. 8(1)). 8 % also needs a day on which the rate
 * was in force; a credit note goes by the day of the sale it returns, whose
 * rate it keeps. Anything else is null, and the return asks: 0 %, exempt and
 * not subject to VAT look alike in a template, and another rate has no line.
 */
import type { Fyo } from 'fyo';
import { accountSideOf } from 'models/baseModels/Tax/taxSide';
import { ModelNameEnum } from 'models/types';
import { parseVatTemplateName, VatCategory } from 'regional/vn';
import { VN_VAT_CUT_CATEGORY } from 'regional/vnVatCut';
import { vatCutDay, vatCutSpans } from './vatCut';

const CLEAR = new Map<number, VatCategory>([
  [10, '10'],
  [8, '8'],
  [5, '5'],
]);

export type OwnSalesCategory = (
  tax: string,
  day: string
) => Promise<VatCategory | null>;

/** The rule for one list, whose VAT is read from `vatAccounts`. */
export function ownSalesCategories(
  fyo: Fyo,
  vatAccounts: Set<string>
): OwnSalesCategory {
  const known = new Map<string, VatCategory | null>();
  let spans: Awaited<ReturnType<typeof vatCutSpans>> | undefined;

  const byRows = async (tax: string): Promise<VatCategory | null> => {
    if (parseVatTemplateName(tax)) return null;
    const rows = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
      fields: ['account', 'payment_account', 'rate'],
      filters: { parent: tax },
    })) as {
      account: string;
      payment_account?: string | null;
      rate: unknown;
    }[];
    const [row] = rows;
    if (rows.length !== 1) return null;
    const goesTo = row.payment_account || row.account;
    if (
      !vatAccounts.has(goesTo) ||
      (await accountSideOf(fyo, goesTo)) !== 'sales'
    )
      return null;
    return CLEAR.get(Number(row.rate)) ?? null;
  };

  return async (tax, day) => {
    if (!known.has(tax)) known.set(tax, await byRows(tax));
    const category = known.get(tax) ?? null;
    if (category !== VN_VAT_CUT_CATEGORY) return category;
    spans ??= await vatCutSpans(fyo);
    return vatCutDay(spans, day).inForce ? category : null;
  };
}
