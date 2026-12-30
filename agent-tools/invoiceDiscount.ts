/**
 * Issue 245 (task dw1): a discount off a whole sales invoice, before tax,
 * through the agent tools (create_draft_sales_invoice, update_draft_invoice).
 *
 * The core already computes, posts and signs it: `setDiscountAmount`,
 * `discountAmount`, `discountPercent` and `discountAfterTax` on the invoice
 * (models/baseModels/Invoice/Invoice.ts getInvoiceDiscountAmount; the last
 * three are in the posting content, and the approval also signs the ledger
 * rows it posts). Only the input was missing. This module is the tools' side:
 *
 * - `discountInput`: the fields, on sales invoices only;
 * - `discountIssues`: the refusals that need no document (validateContent);
 * - `applyInvoiceDiscount`: sets the fields, always zeroing the mode not
 *   used (setDiscountAmount is not in the signed content), and refuses a
 *   discount that is not less than what it comes off;
 * - `discountProblems`: the saved draft against the request (checkInvoice);
 * - `discountView`: the answer's `discount` block, only when there is one.
 *
 * Lead's decision (12-20): before tax only in this round. A discount after
 * tax is refused (DISCOUNT_AFTER_TAX_NOT_HERE); an invoice that has one can be
 * returned (issue 133, returns.ts).
 *
 * Issue 253: a supplier's bill takes one too in Vietnam, where it comes off
 * the lines, so off what the goods cost (issue 221). Goods take it only on a
 * bill made from their goods receipt (DISCOUNT_NEEDS_RECEIPT). Not a foreign
 * contractor's (DISCOUNT_CONTRACTOR_BILL): nobody has decided yet what the tax
 * withheld is worked out on. Elsewhere a bill's discount is refused
 * (DISCOUNT_SALES_ONLY): the core posts it to the one discount account and
 * leaves the cost at the price before it, and whether that is right is still
 * to decide. A bill from Frappe Books that has one posts as before.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { isContractorOn } from 'models/inventory/billDiscount';
import { goodsWithoutReceipt } from 'models/inventory/discountPastReceipt';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { getCurrencyMinorUnit } from 'utils/currency';
import { FieldIssue, validationError } from './errors';
import { moneyToString } from './money';
import { s } from './spec';

export type DiscountRefusal =
  | 'DISCOUNT_SALES_ONLY'
  | 'DISCOUNT_CONTRACTOR_BILL'
  | 'DISCOUNT_PAST_RECEIPT'
  | 'DISCOUNT_NEEDS_RECEIPT'
  | 'DISCOUNT_AFTER_TAX_NOT_HERE'
  | 'DISCOUNT_BOTH_GIVEN'
  | 'DISCOUNTING_OFF'
  | 'DISCOUNT_ACCOUNT_MISSING'
  | 'DISCOUNT_TOO_PRECISE'
  | 'DISCOUNT_TOO_LARGE';

/** The discount asked for: an amount or a percent, as given. */
export interface InvoiceDiscount {
  amount?: string;
  percent?: string;
}

const ENABLE =
  'update_accounting_settings { enableDiscounting: true, discountAccount }';

export const DISCOUNT_HELP = {
  amount: `Issue 245, sales invoices, and issue 253, a supplier's bill of a company in Vietnam: a discount off the whole invoice, before tax, as an amount in the invoice's currency (no more decimals than the currency has), e.g. "50.00". It comes off the lines' total after their own discounts and must be less than it; the tax is worked out on what is left. Give discountAmount or discountPercent, not both. Needs discounts on for the company (${ENABLE}); refused otherwise (DISCOUNTING_OFF, DISCOUNT_ACCOUNT_MISSING). Signed with the approval: changing it after the request makes the approval stale. The answer's \`discount\` shows it and what it took off. On a bill it lowers what the lines cost, each by its share. A bill with goods takes it only when it was made from their goods receipt (DISCOUNT_NEEDS_RECEIPT otherwise): draft_invoice_from_receipt, then update_draft_invoice. Give it as the supplier printed it, never one you worked out. Only a discount that the supplier's invoice takes off before VAT. A discount for paying early isn't one: ask the accountant. Compare the VAT at each rate with the supplier's invoice: Pacioli spreads the discount over all lines by their amounts. If the VAT differs, leave the discount out and enter each line at its price after the discount. Not on a foreign contractor's bill (DISCOUNT_CONTRACTOR_BILL), or on a bill in another country (DISCOUNT_SALES_ONLY): there, give each line its price after the discount.`,
  percent: `Issue 245, sales invoices, and issue 253, a supplier's bill of a company in Vietnam: a discount off the whole invoice, before tax, as a percentage of the lines' total after their own discounts: a decimal string above 0 and below 100, at most 4 decimals, e.g. "10" or "2.5". Give discountPercent or discountAmount, not both. Same rules as discountAmount.`,
  afterTax:
    "Issue 245: only false. A discount after tax can't be entered through the tools (DISCOUNT_AFTER_TAX_NOT_HERE): give it before tax. Invoices that already have one (a till sale, an import, a file from Frappe Books) keep it, and can be returned.",
};

export const discountInput = {
  discountAmount: s.optional(
    s.money({ positive: true, description: DISCOUNT_HELP.amount })
  ),
  discountPercent: s.optional(
    s.money({
      positive: true,
      percent: true,
      description: DISCOUNT_HELP.percent,
    })
  ),
  discountAfterTax: s.optional(s.boolean(DISCOUNT_HELP.afterTax)),
};

/** The input that a refusal of the discount names. */
export const discountField = (discount?: InvoiceDiscount) =>
  discount?.amount !== undefined ? 'discountAmount' : 'discountPercent';

/** The discount in a tool's parsed input, or undefined. */
export function discountFrom(
  input: Record<string, unknown>
): InvoiceDiscount | undefined {
  const amount = input.discountAmount as string | undefined;
  const percent = input.discountPercent as string | undefined;
  if (amount === undefined && percent === undefined) return undefined;
  return {
    ...(amount !== undefined ? { amount } : {}),
    ...(percent !== undefined ? { percent } : {}),
  };
}

/** Decimals a decimal string needs (trailing zeros don't count). */
function decimalsOf(value: string): number {
  const fraction = value.split('.')[1] ?? '';
  return fraction.replace(/0+$/, '').length;
}

function refusal(
  field: string,
  code: DiscountRefusal,
  message: string,
  params?: FieldIssue['params']
): FieldIssue {
  return { field, code, message, ...(params ? { params } : {}) };
}

/** The invoice's currency: the party's, else the company's. */
async function invoiceCurrency(fyo: Fyo, party: string): Promise<string> {
  const currency = party
    ? ((await fyo.getValue(ModelNameEnum.Party, party, 'currency')) as
        | string
        | undefined)
    : undefined;
  return currency || companyCurrency(fyo);
}

/**
 * The refusals that need no document: the side, after tax, both modes, the
 * company's switch and account, and the amount's or percent's form. Nothing
 * is set or saved when any is returned.
 */
export async function discountIssues(
  fyo: Fyo,
  schemaName: string,
  input: {
    party: string;
    date: string;
    discount?: InvoiceDiscount;
    discountAfterTax?: boolean;
  }
): Promise<FieldIssue[]> {
  const issues: FieldIssue[] = [];
  const discount = input.discount;
  const field = discountField(discount);
  if (input.discountAfterTax === true) {
    issues.push(
      refusal(
        'discountAfterTax',
        'DISCOUNT_AFTER_TAX_NOT_HERE',
        "a discount after tax can't be entered through the tools. Give the discount before tax (leave discountAfterTax out)."
      )
    );
  }
  if (!discount) return issues;

  if (schemaName !== ModelNameEnum.SalesInvoice) {
    if (!isVietnamCompany(fyo)) {
      issues.push(
        refusal(
          field,
          'DISCOUNT_SALES_ONLY',
          "a discount on the whole bill can be entered on a supplier's bill only for a company in Vietnam: elsewhere it isn't decided yet whether it lowers what the goods cost or posts to an account of its own. Enter each line at its price after the discount. A bill made in Frappe Books that already has a discount posts as before"
        )
      );
      return issues;
    }
    if (await isContractorOn(fyo, input.party, input.date)) {
      issues.push(
        refusal(
          field,
          'DISCOUNT_CONTRACTOR_BILL',
          `${input.party} is a foreign contractor, and a contractor's bill takes no discount through the tools yet: enter each line at its price after the discount`
        )
      );
      return issues;
    }
  }
  if (discount.amount !== undefined && discount.percent !== undefined) {
    issues.push(
      refusal(
        'discountPercent',
        'DISCOUNT_BOTH_GIVEN',
        'give the discount as discountAmount or as discountPercent, not both'
      )
    );
    return issues;
  }

  const settings = fyo.singles.AccountingSettings;
  if (!settings?.enableDiscounting) {
    issues.push(
      refusal(
        field,
        'DISCOUNTING_OFF',
        `discounts are off for this company, so the invoice can't take one. Turn them on with ${ENABLE} (they need an account to post to), or enter the lines at the price after the discount`
      )
    );
    return issues;
  }
  // The core's rule (Invoice.validate): a Vietnam company's discount before
  // tax goes into the lines' amounts, so it needs no discount account.
  if (!settings.discountAccount && !isVietnamCompany(fyo)) {
    issues.push(
      refusal(
        field,
        'DISCOUNT_ACCOUNT_MISSING',
        `there is no discount account for the discount to post to. Set one with update_accounting_settings { discountAccount }`
      )
    );
    return issues;
  }

  if (discount.percent !== undefined) {
    const percent = Number(discount.percent);
    if (!(percent < 100)) {
      issues.push(
        refusal(
          'discountPercent',
          'DISCOUNT_TOO_LARGE',
          `${discount.percent}% would take off the whole invoice; a discount must be below 100%`,
          { percent: discount.percent }
        )
      );
    } else if (decimalsOf(discount.percent) > 4) {
      issues.push(
        refusal(
          'discountPercent',
          'DISCOUNT_TOO_PRECISE',
          `${discount.percent} has more than 4 decimals`,
          { decimals: 4 }
        )
      );
    }
    return issues;
  }

  const currency = await invoiceCurrency(fyo, input.party);
  const decimals = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const amount = discount.amount ?? '';
  if (decimalsOf(amount) > decimals) {
    issues.push(
      refusal(
        'discountAmount',
        'DISCOUNT_TOO_PRECISE',
        `${amount} has more decimals than ${currency} has (${decimals})`,
        { currency, decimals }
      )
    );
  }
  return issues;
}

type DiscountDoc = Doc & {
  getInvoiceDiscountAmount?: () => Money;
  hasInvoiceLevelDiscount?: () => boolean;
};

/** Whether any of the four fields is set (a draft's discount to clear). */
function anyDiscountField(doc: Doc): boolean {
  return (
    !!doc.setDiscountAmount ||
    !!doc.discountAfterTax ||
    Number(doc.discountPercent ?? 0) !== 0 ||
    !!(doc.discountAmount && !(doc.discountAmount as Money).isZero())
  );
}

/**
 * Sets the invoice's discount as asked, after its lines. Without one, a
 * discount already on the draft is taken off (update_draft_invoice replaces
 * the content), and a draft that has none is left exactly as it was. Refuses
 * a discount not less than the lines' total after their own discounts.
 */
export async function applyInvoiceDiscount(
  fyo: Fyo,
  doc: Doc,
  discount: InvoiceDiscount | undefined
): Promise<void> {
  if (!doc.fieldMap.discountAmount) return;
  if (!discount) {
    if (!anyDiscountField(doc)) return;
    // As a new draft stores them, so its content hashes as one never
    // discounted.
    await doc.set('setDiscountAmount', false);
    await doc.set('discountAmount', null);
    await doc.set('discountPercent', 0);
    await doc.set('discountAfterTax', false);
    return;
  }

  await doc.set('discountAfterTax', false);
  if (discount.amount !== undefined) {
    await doc.set('setDiscountAmount', true);
    await doc.set('discountPercent', 0);
    await doc.set('discountAmount', fyo.pesa(discount.amount));
  } else {
    await doc.set('setDiscountAmount', false);
    await doc.set('discountAmount', fyo.pesa(0));
    await doc.set('discountPercent', Number(discount.percent));
  }

  const basis = ((doc.items as Doc[]) ?? []).reduce(
    (sum, row) =>
      sum.add(
        ((row.itemDiscountedTotal ?? row.amount) as Money | undefined) ??
          fyo.pesa(0)
      ),
    fyo.pesa(0)
  );
  const applied =
    (doc as DiscountDoc).getInvoiceDiscountAmount?.() ?? fyo.pesa(0);
  if (applied.gte(basis)) {
    const field =
      discount.amount !== undefined ? 'discountAmount' : 'discountPercent';
    throw validationError([
      refusal(
        field,
        'DISCOUNT_TOO_LARGE',
        `the discount of ${moneyToString(
          applied
        )} is not less than the ${moneyToString(
          basis
        )} it comes off (the lines before tax, after their own discounts). ${
          doc.notInserted ? 'Nothing was saved.' : 'The draft is unchanged.'
        }`,
        {
          discount: moneyToString(applied),
          basis: moneyToString(basis),
        }
      ),
    ]);
  }
  const why = await goodsWithoutReceipt(fyo, doc as Invoice);
  if (why)
    throw validationError([
      refusal(
        discountField(discount),
        'DISCOUNT_NEEDS_RECEIPT',
        `this bill can't take a discount: ${why}. ${
          doc.notInserted ? 'Nothing was saved.' : 'The draft is unchanged.'
        }`
      ),
    ]);
}

/** How the saved draft's discount differs from the one asked for. */
export function discountProblems(
  doc: Doc,
  discount: InvoiceDiscount | undefined
): string[] {
  const amount = (doc.discountAmount as Money | undefined) ?? null;
  const percent = Number(doc.discountPercent ?? 0);
  if (!discount) {
    return (amount && !amount.isZero()) || percent !== 0
      ? ['invoice has a discount']
      : [];
  }
  const problems: string[] = [];
  if (doc.discountAfterTax) problems.push('the discount is after tax');
  if (discount.amount !== undefined) {
    if (!doc.setDiscountAmount) problems.push('the discount is not an amount');
    if (
      !amount ||
      moneyToString(amount) !== moneyToString(doc.fyo.pesa(discount.amount))
    )
      problems.push(`discountAmount is ${moneyToString(amount)}`);
    if (percent !== 0) problems.push(`discountPercent is ${percent}`);
  } else {
    if (doc.setDiscountAmount) problems.push('the discount is an amount');
    if (percent !== Number(discount.percent))
      problems.push(`discountPercent is ${percent}`);
    if (amount && !amount.isZero())
      problems.push(`discountAmount is ${moneyToString(amount)}`);
  }
  return problems;
}

/**
 * The answer's `discount`: only when the invoice has a discount on the whole
 * invoice (any way it got there), so every other answer is as before.
 * `applied` is what it takes off, in the invoice's currency, as the
 * invoice now reads it (0 while discounting is off).
 *
 * Task ac1 (issue 253): an invoice with discounts on its lines only, taken
 * after tax (made in the desktop app), says so, as the page can't tell it
 * from figures that don't agree.
 */
export function discountView(doc: Doc) {
  const d = doc as DiscountDoc;
  if (!doc.fieldMap?.discountAmount || !d.hasInvoiceLevelDiscount?.()) {
    const lines = (doc.items ?? []) as Doc[];
    return doc.discountAfterTax &&
      lines.some((r) => r.setItemDiscountAmount || r.itemDiscountPercent)
      ? { lineDiscountsAfterTax: true }
      : {};
  }
  const byAmount = !!doc.setDiscountAmount;
  return {
    discount: {
      ...(byAmount
        ? { amount: moneyToString(doc.discountAmount) }
        : { percent: String(Number(doc.discountPercent ?? 0)) }),
      afterTax: !!doc.discountAfterTax,
      applied: moneyToString(d.getInvoiceDiscountAmount?.()),
      account: (doc.discountAccount as string) || null,
    },
  };
}
