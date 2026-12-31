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
)} Once they have, enter the sale without a separate VAT line (tax: null), at the full price agreed with the customer. An order or a quote can still have the price before tax: check the total with the owner and, if needed, correct the draft's unit price with update_draft_invoice before request_approval.`;

/**
 * Its method on 8 %'s last day isn't the one of the invoice's date, and one of
 * them is VAT on revenue: which VAT goods of that time have isn't ours to say
 * (finance-architect). To the agent, instead of a template or 8 %.
 */
export const methodChanged = (
  through: string,
  before: PaysVat,
  now: PaysVat
): string =>
  `${
    before === 'onRevenue'
      ? `On ${through} this business paid VAT on revenue. ${
          now === 'deduction'
            ? 'It uses the deduction method on the invoice date.'
            : 'Its VAT method on the invoice date is different or unconfirmed.'
        }`
      : `On the invoice date this business pays VAT on revenue. Its VAT method on ${through} was different or unconfirmed.`
  } Stop before changing the draft or requesting approval. Ask the owner to show their accountant the transfer date for each delivery, the invoice date and the date the VAT method changed, and confirm which method and VAT treatment apply.`;

export const ON_REVENUE_OFFER = `${adviceOnRevenue(
  'it'
)} Its sales have no separate VAT line: the price is the full one agreed with the customer.`;

/**
 * Before an item's tax comes off or its price goes up (finance-architect): a
 * group's tax stays, and an item of another name has none of the stock.
 */
export const GROUP_FIRST =
  "First check whether the item's group has a tax. No item list shows it: try a draft sale of the item, dated today, with tax: null on its line. It is refused and nothing is saved: ITEM_TAX_ON_REVENUE_GROUP means that the group has a tax, ITEM_TAX_ON_REVENUE that it has none. If a draft is saved instead, neither has a tax: discard that draft (discard_draft). For an item that doesn't exist yet, look only once it does. If the group has a tax, stop before changing the item or selling it, including at the till: the group's tax can be added to the new price, and you can't change the group's tax here. The owner asks their accountant how to keep the correct stock and cost on the sale. Don't sell existing stock under a new item. Check that the sale shows the agreed total with no extra VAT before approving.";

export const ON_REVENUE_ITEM = `${adviceOnRevenue(
  'the item'
)} ${GROUP_FIRST} Its sales have no separate VAT line: once they have confirmed, and the group has no tax, take the tax off the item and set its full selling price (update_item { tax: null, rate }), as the till uses it too. Check each price list and pricing rule separately with the owner. Preserve the full price agreed for each sale.`;

export const ON_REVENUE_RECURRING = `${adviceOnRevenue(
  "the template's body"
)} ${GROUP_FIRST} Once confirmed, and the group has no tax, remove the separate tax from the item (update_item) and the template line (update_recurring_template). Set the item's full selling price and the full price agreed for that recurring sale separately. Check both totals with the owner before saving`;

/** To the agent, before a template is named. */
export const METHOD_FIRST =
  'Nobody has said yet how this business pays VAT: ask the owner first, and have them say it in Settings, from the day it began. If it pays VAT on revenue, do not use VAT-10-OUT or add 10% to the price: ask their accountant whether the reduced percentage applies.';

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
