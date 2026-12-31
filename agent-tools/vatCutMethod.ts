/**
 * Issue 258: what to use instead of 8 %, by how the company pays VAT. Only a
 * company on the deduction method has a usual rate, 10 %. One that pays VAT as
 * a percentage of its revenue adds none to its sales, and Decree 174/2025
 * Art. 1(2)(b) lowers that percentage instead: 10 % would be charged to its
 * customer for nothing. While nobody has said how it pays, the owner says it
 * first.
 */
import type { Fyo } from 'fyo';
import type { HouseholdWords as Words } from 'regional/vnHouseholdTax';
import { taxOnRevenueOn } from './taxOnRevenue';

export type PaysVat = 'deduction' | 'onRevenue' | 'unknown';

export async function paysVatOn(fyo: Fyo, day: string): Promise<PaysVat> {
  const { vat } = await taxOnRevenueOn(fyo, day);
  return vat === null ? 'unknown' : vat ? 'onRevenue' : 'deduction';
}

/** To the agent, instead of a template. */
const adviceOnRevenue = (change: string) =>
  `This business pays VAT on revenue. Do not replace 8% with VAT-10-OUT. Ask the owner to confirm the applicable revenue percentage and any relief with their accountant before changing ${change}.`;

/** The same, with how the sale is entered once they have confirmed it. */
export const ON_REVENUE_SALE = `${adviceOnRevenue(
  'the draft'
)} Once they have, enter the sale without a separate VAT line (tax: null), at the full price agreed with the customer. An order or a quote can still have the price before tax: check the total with the owner.`;

export const ON_REVENUE_OFFER = `${adviceOnRevenue(
  'it'
)} Its sales have no separate VAT line: the price is the full one agreed with the customer.`;

export const ON_REVENUE_ITEM = `${adviceOnRevenue(
  'the item'
)} Its sales have no separate VAT line: once they have, take the tax off the item and set its full selling price (update_item { tax: null, rate }), as the till uses it too.`;

export const ON_REVENUE_RECURRING = `${adviceOnRevenue(
  "the template's body"
)} Its sales have no separate VAT line: once they have, take the tax off the item and the body's line and give both the full price agreed (update_item, update_recurring_template)`;

/** To the agent, before a template is named. */
export const METHOD_FIRST =
  'Nobody has said yet how this business pays VAT: ask the owner first, and have them say it in Settings. If it pays VAT on revenue, do not use VAT-10-OUT or add 10% to the price: ask their accountant whether the reduced percentage applies.';

/** To the owner, before any rate is named (finance-architect, 31 Dec). */
export const CONFIRM_METHOD: Words = {
  en: 'First confirm how you pay VAT. If you pay it on revenue, do not add 10% to this line. Ask your accountant whether the reduced percentage applies.',
  vi: 'Trước hết, hãy xác định phương pháp tính thuế GTGT. Nếu tính theo tỷ lệ trên doanh thu, đừng cộng 10% vào dòng này. Hãy hỏi kế toán xem có được giảm tỷ lệ tính thuế không.',
  pl: 'Najpierw sprawdź, jak rozliczasz VAT. Jeśli płacisz VAT od przychodu, nie doliczaj 10% do tej pozycji. Zapytaj księgowego, czy możesz zastosować obniżony wskaźnik procentowy.',
};

/** For a refusal's params: no template for one that can't use it. */
export const methodParams = (
  pays: PaysVat,
  usual: string | null
): Record<string, string | null> =>
  pays === 'deduction'
    ? { usual }
    : { usual: pays === 'onRevenue' ? null : usual, paysVat: pays };
