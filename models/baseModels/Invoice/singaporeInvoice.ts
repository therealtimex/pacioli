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
 * SG4b (lead, 12-12) refused a discount that would leave GST on more than
 * the discounted price (`SG_INVOICE_DISCOUNT_BEFORE_TAX`,
 * `SG_DISCOUNT_AFTER_TAX`). #122 (task b122) lifted it: every discount,
 * before or after tax, on an invoice or a credit note, comes off the
 * lines' GST base (taxBase.ts), as IRAS counts a supply "at net discounted
 * price if discount is given".
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import {
  isSingaporeCompany,
  SG_CHARGING_CODES,
  SG_TWO_SIDED_CODES,
  sgGstCodesFor,
  sgGstCodeSide,
  SgGstCode,
  SgGstSide,
} from 'regional/sg';
import { returnedTaxes } from '../Tax/taxSide';
import type { Invoice } from './Invoice';

export type SgGstRefusalCode =
  | 'SG_GST_CODE_OTHER_SIDE'
  | 'SG_GST_NOT_REGISTERED';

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
    return { i, tax, side: sgGstCodeSide(tax), item };
  });
  // Issue 261: a note's line on its invoice's own code.
  const mirrors = await returnedTaxes(doc);

  for (const { i, tax, side, item } of lines) {
    if (!side || side === own || mirrors(item)) continue;
    return new SgGstError(
      'SG_GST_CODE_OTHER_SIDE',
      `items[${i}].tax`,
      tax as SgGstCode,
      `${tax} is a code for ${sideWord(side)}. On ${
        own === 'sales' ? 'a sale' : 'a purchase'
      }, use ${listed(sgGstCodesFor(own))}. Nothing was saved.`
    );
  }

  if (await sgGstRegistered(doc.fyo)) return null;
  for (const { i, tax } of lines) {
    if (!SG_CHARGING_CODES.includes(tax as SgGstCode)) continue;
    return new SgGstError(
      'SG_GST_NOT_REGISTERED',
      `items[${i}].tax`,
      tax as SgGstCode,
      notRegisteredWords(tax as SgGstCode)
    );
  }
  return null;
}

/**
 * SG_GST_NOT_REGISTERED's words. Sweep 12-19 (sg SG9b S4-a): TXCA and
 * TXRC-TS don't charge GST, the company accounts for it (customer
 * accounting, reverse charge), as the page says (sgGst.refuse.
 * notRegisteredTwoSided).
 */
export function notRegisteredWords(tax: SgGstCode): string {
  return SG_TWO_SIDED_CODES.includes(tax)
    ? `${tax} is for a GST-registered business: you account for the GST ` +
        `and claim it back. This company has no GST registration number in ` +
        `Settings: add it first if the company is registered, or leave the ` +
        `line without a GST code. Nothing was saved.`
    : `${tax} charges GST, and this company has no GST registration number ` +
        `in Settings. Leave the line without a GST code, or add the number ` +
        `in Settings if the company is registered. Nothing was saved.`;
}

/**
 * SG5's field: a GST registration number is stored. Read from the database,
 * as SG5 reads it (agent-tools/sgIdentifiers.ts), not the cached single.
 */
export async function sgGstRegistered(fyo: Fyo): Promise<boolean> {
  const rows = (await fyo.db.getSingleValues({
    fieldname: 'gstRegistrationNumber',
    parent: ModelNameEnum.AccountingSettings,
  })) as { value: unknown }[];
  const n = rows[0]?.value;
  return typeof n === 'string' && n.trim() !== '';
}
