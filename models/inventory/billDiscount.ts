/**
 * Issue 335: a supplier's bill with a discount before tax that no tool can
 * enter, so once it is cancelled the bill can only be made again at the price
 * after the discount. It is said, never refused: a bill entered by mistake
 * has to be cancellable. Read-only.
 *
 * Issue 253: in Vietnam the tools do enter a discount on the whole bill, but
 * not on a foreign contractor's. One on a line they enter nowhere.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { hasFctFields } from 'models/regionalModels/vn/fctParty';
import { savedFctChoices } from 'models/regionalModels/vn/fctReturnChoices';
import { ModelNameEnum } from 'models/types';
import { toCalendarDate } from 'utils/dates';
import { list } from './stockWorth';

/** A posted bill, not a debit note, with a discount on it or on its lines. */
export function hasDiscountBeforeTax(doc: Doc): boolean {
  if (
    doc.schemaName !== ModelNameEnum.PurchaseInvoice ||
    !doc.submitted ||
    doc.cancelled ||
    doc.returnAgainst
  )
    return false;
  const bill = doc as Invoice;
  return !bill.discountAfterTax && !bill.getTotalDiscount().isZero();
}

/**
 * Whether this company withholds tax from a supplier, as the checks on
 * contractors see it: marked so, or on the owner's list for the day's year.
 */
export async function isContractorOn(
  fyo: Fyo,
  party: string,
  date: string
): Promise<boolean> {
  if (!hasFctFields(fyo) || !party) return false;
  if (await fyo.getValue(ModelNameEnum.Party, party, 'foreignContractor'))
    return true;
  const { fctContractors } = await savedFctChoices(fyo, date.slice(0, 4));
  return Boolean(fctContractors?.value.includes(party));
}

/** Whether cancelling this bill loses a discount that can't be entered again. */
export async function losesDiscount(doc: Doc): Promise<boolean> {
  if (!hasDiscountBeforeTax(doc)) return false;
  const bill = doc as Invoice;
  const isOnTheWhole = bill
    .getTotalDiscount()
    .eq(bill.getInvoiceDiscountAmount());
  return !(
    isOnTheWhole &&
    isVietnamCompany(doc.fyo) &&
    !(await isContractorOn(
      doc.fyo,
      String(bill.party),
      toCalendarDate(bill.date as Date | string) ?? ''
    ))
  );
}

/**
 * Whether the agent can't enter the discount of this bill or debit note again
 * as it is. A note has its bill's; one after tax isn't asked for on a bill.
 */
export async function hasLostDiscount(doc: Doc): Promise<boolean> {
  const invoice = doc as Invoice;
  if (invoice.getTotalDiscount().isZero()) return false;
  const bill = doc.returnAgainst
    ? await doc.fyo.doc.getDoc(doc.schemaName, String(doc.returnAgainst), {
        skipDocumentCache: true,
      })
    : doc;
  return !!(bill as Invoice).discountAfterTax || (await losesDiscount(bill));
}

/** Those of `bills` that lose one. */
export async function withLostDiscount(
  fyo: Fyo,
  bills: string[]
): Promise<string[]> {
  const out: string[] = [];
  for (const name of bills) {
    const bill = await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name, {
      skipDocumentCache: true,
    });
    if (await losesDiscount(bill)) out.push(name);
  }
  return out;
}

/** What the agent is told of them (finance-architect's words, issue 335). */
export function discountGoes(bills: string[]): string {
  const one = bills.length === 1;
  return [
    one
      ? `${bills[0]} has a discount before tax. Pacioli can't enter that discount again yet, so this bill can't be made again as it was, only at the price after the discount.`
      : `${list(
          bills
        )} have a discount before tax. Pacioli can't enter those discounts again yet, so these bills can't be made again as they were, only at the price after the discount.`,
    'Ask the Human whether their accountant agrees before you go on.',
    one
      ? 'If every later document can be made again, cancel its goods receipt too, if it has one, and record it at that price. If a later sale has to stay, leave the receipt, and the accountant puts the stock right.'
      : 'If every later document can be made again, cancel their goods receipts too, if they have any, and record them at that price. If a later sale has to stay, leave the receipts, and the accountant puts the stock right.',
  ].join(' ');
}
