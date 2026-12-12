/**
 * Pacioli (#120 SG4): a Singapore company's invoice lines and its GST codes
 * (regional/sg.ts).
 *
 * - Each document takes its own side's codes: a sale SR, ZR, ES33, ESN33 or
 *   OS; a purchase TX, ZP, EP, OP or NR. A code from the other side would
 *   post to the other GST account (a sale on TX to GST-Input) and land in
 *   the wrong F5 box.
 * - SR and TX charge GST: a company with no GST registration number (SG5's
 *   Accounting Settings field) can't use them.
 *
 * The invoice refuses both on save (Invoice.validate), so every path that
 * saves a draft is covered: the agent tools, the page and the imports. The
 * refusal names the line's tax field. The words are Product/UX's
 * (pacioli-sg words-120, "SG4: the GST codes").
 *
 * Only the ten codes are read; any other template name is left alone, as
 * is every invoice of a company in another country.
 *
 * SG4b (lead, 12-12): a discount that would leave GST on more than the
 * discounted price. IRAS counts a supply "at net discounted price if
 * discount is given" ("Completing GST returns (F5/F8)", Box 1), but the
 * invoice taxes the line before an invoice-level discount, and the whole
 * line when the discount comes after tax (Invoice.getTaxItems). So a
 * Singapore company's invoice is refused with:
 *
 * - `SG_INVOICE_DISCOUNT_BEFORE_TAX`: an invoice-level discount (a percent
 *   or an amount) before tax, as Vietnam's VN_INVOICE_DISCOUNT_BEFORE_TAX;
 * - `SG_DISCOUNT_AFTER_TAX`: the discount after tax, with any discount, the
 *   invoice's or a line's.
 *
 * A line's discount before tax is the way out: GST is on the discounted
 * line. Only with discounting on (AccountingSettings.enableDiscounting),
 * as the invoice ignores the discount fields otherwise. Not checked where
 * Vietnam's rule isn't: a submitted invoice or a quote (validateVietnamTaxes
 * returns first), and a return that completes its invoice. Read-only:
 * nothing in getTaxItems or posting changes. Spreading an invoice-level
 * discount over the lines' GST is a later core change for every country;
 * this refusal can be lifted then.
 *
 * #122 (task b122): lifted for invoices. Their discounts, before or after
 * tax, come off the lines' GST base (taxBase.ts). A credit note for part of
 * such an invoice is still refused, in its own words, until #125's return
 * change is in.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import {
  isSingaporeCompany,
  SG_CHARGING_CODES,
  sgGstCodesFor,
  sgGstCodeSide,
  SgGstCode,
  SgGstSide,
} from 'regional/sg';
import type { Invoice } from './Invoice';
import { InvoiceTaxError } from './vietnamInvoice';

export type SgGstRefusalCode = 'SG_GST_CODE_OTHER_SIDE' | 'SG_GST_NOT_REGISTERED';

/** A Singapore GST refusal, on the line's tax field (`items[0].tax`). */
export class SgGstError extends ValidationError {
  code: SgGstRefusalCode;
  field: string;
  /** The line's code, for the page's own words. */
  tax: SgGstCode;
  constructor(
    code: SgGstRefusalCode,
    field: string,
    tax: SgGstCode,
    message: string
  ) {
    super(message);
    this.code = code;
    this.field = field;
    this.tax = tax;
    this.name = 'SgGstError';
  }
}

const listed = (codes: readonly string[]) =>
  `${codes.slice(0, -1).join(', ')} or ${codes[codes.length - 1]}`;

const sideWord = (side: SgGstSide) =>
  side === 'sales' ? 'sales' : 'purchases';

/** The first refusal for a Singapore company's invoice, or null. */
export async function sgGstRefusal(doc: Invoice): Promise<SgGstError | null> {
  if (!isSingaporeCompany(doc.fyo)) return null;
  const own: SgGstSide = doc.isSales ? 'sales' : 'purchase';
  const lines = (doc.items ?? []).map((item, i) => {
    const tax = typeof item.tax === 'string' ? item.tax : '';
    return { i, tax, side: sgGstCodeSide(tax) };
  });

  for (const { i, tax, side } of lines) {
    if (!side || side === own) continue;
    return new SgGstError(
      'SG_GST_CODE_OTHER_SIDE',
      `items[${i}].tax`,
      tax as SgGstCode,
      `${tax} is a code for ${sideWord(side)}. On ${
        own === 'sales' ? 'a sale' : 'a purchase'
      }, use ${listed(sgGstCodesFor(own))}. Nothing was saved.`
    );
  }

  if (await registered(doc.fyo)) return null;
  for (const { i, tax } of lines) {
    if (!SG_CHARGING_CODES.includes(tax as SgGstCode)) continue;
    return new SgGstError(
      'SG_GST_NOT_REGISTERED',
      `items[${i}].tax`,
      tax as SgGstCode,
      `${tax} charges GST, and this company has no GST registration number ` +
        `in Settings. Leave the line without a GST code, or add the number ` +
        `in Settings if the company is registered. Nothing was saved.`
    );
  }
  return null;
}

export type SgDiscountRefusalCode =
  | 'SG_INVOICE_DISCOUNT_BEFORE_TAX'
  | 'SG_DISCOUNT_AFTER_TAX';

/** A Money or a number, not zero. */
function nonZero(v: unknown): boolean {
  if (v && typeof (v as { isZero?: unknown }).isZero === 'function') {
    return !(v as { isZero(): boolean }).isZero();
  }
  return Number(v ?? 0) !== 0;
}

/** A line's own discount: an amount, or a percent. Read from the fields. */
function lineHasDiscount(item: {
  setItemDiscountAmount?: boolean;
  itemDiscountAmount?: unknown;
  itemDiscountPercent?: unknown;
}): boolean {
  return item.setItemDiscountAmount
    ? nonZero(item.itemDiscountAmount)
    : nonZero(item.itemDiscountPercent);
}

/**
 * SG4b: a Singapore company's invoice whose discount would leave GST on
 * more than the discounted price, or null. Called after sgGstRefusal, in
 * validateVietnamTaxes, which skips submitted invoices and quotes.
 */
export async function sgDiscountRefusal(
  doc: Invoice
): Promise<InvoiceTaxError | null> {
  if (!isSingaporeCompany(doc.fyo) || !doc.enableDiscounting) return null;
  // #122: an invoice's discounts come off its lines' GST base now
  // (taxBase.ts); only a credit note for part of such an invoice is still
  // refused, until #125's return change is in.
  if (!doc.isReturn) return null;
  const invoiceLevel = doc.hasInvoiceLevelDiscount();
  let code: SgDiscountRefusalCode | null = null;
  if (doc.discountAfterTax) {
    if (invoiceLevel || (doc.items ?? []).some(lineHasDiscount)) {
      code = 'SG_DISCOUNT_AFTER_TAX';
    }
  } else if (invoiceLevel) {
    code = 'SG_INVOICE_DISCOUNT_BEFORE_TAX';
  }
  if (!code) return null;
  if (doc.isReturn && (await doc.getReturnCompletion())) return null;

  // A draft not yet saved has only fyo's temporary name: leave it out.
  const lead = (words: string) =>
    doc.inserted && doc.name
      ? `${doc.name}: ${words}`
      : `${words[0].toUpperCase()}${words.slice(1)}`;
  const why =
    `GST would be charged on the price before the discount, and IRAS ` +
    `counts a supply at its discounted price.`;
  const afterTax = code === 'SG_DISCOUNT_AFTER_TAX';
  const discount = afterTax
    ? 'a discount after tax'
    : 'an invoice-level discount';

  // A credit note for part of such an invoice (verifier S4-1): it can't move
  // the discount to its lines, so its way out is the whole invoice back.
  if (doc.isReturn) {
    return new InvoiceTaxError(
      code,
      lead(
        `a credit note for part of an invoice with ${discount} isn't ` +
          `supported for a Singapore company. ${why} Return all of the ` +
          `invoice, then issue a new one with the discount on its lines` +
          `${afterTax ? ', before tax' : ''}. Nothing was saved.`
      )
    );
  }
  return new InvoiceTaxError(
    code,
    lead(
      `${discount} isn't supported for a Singapore company. ${why} ` +
        (afterTax
          ? `Turn off the discount after tax and give the discount on the lines.`
          : `Give the discount on the lines instead.`) +
        ` Nothing was saved.`
    )
  );
}

/**
 * SG5's field: a GST registration number is stored. Read from the database,
 * as SG5 reads it (agent-tools/sgIdentifiers.ts), not the cached single.
 */
async function registered(fyo: Fyo): Promise<boolean> {
  const rows = (await fyo.db.getSingleValues({
    fieldname: 'gstRegistrationNumber',
    parent: ModelNameEnum.AccountingSettings,
  })) as { value: unknown }[];
  const n = rows[0]?.value;
  return typeof n === 'string' && n.trim() !== '';
}
