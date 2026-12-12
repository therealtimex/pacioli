/**
 * Pacioli (#120 SG7, preview): `get_gst_f5_return`, Singapore's GST F5
 * return as a read-only summary for a month, a calendar quarter or the
 * dates given. Pacioli never files or submits it.
 *
 * The form: IRAS, "Completing GST returns (F5/F8)" (S4 in plan-120, updated
 * 9 Dec 2026). It was first read through a summary of its body. The
 * verifier then read the page itself (SG7, second round) and quoted:
 * - the rounding: "For all other boxes, omit the cents and report
 *   whole-dollar amounts" (all but Boxes 6 and 7);
 * - Box 4's label: "Total value of boxes (1) + (2) + (3)";
 * - Box 5: TX and ZP;
 * - discounts: Box 1 is "Sale of goods to customers (at net discounted
 *   price if discount is given)", and Boxes 1 and 6 deduct "Discounts and
 *   rebates".
 * The labels of Boxes 1 to 8 and 13 match the page. Those of Boxes 9 to 12
 * and 14 to 17 came only from the summary: to confirm.
 *
 * Figures are in the company's currency. They come from submitted,
 * not-cancelled sales and purchase invoices posted in the period, by each
 * line's IRAS code (regional/sg.ts, SG4: a line's tax template is named by
 * its code). A credit note or return counts negative.
 * - A line's value is the base its posted GST was computed on, excluding
 *   GST: Invoice.getTaxItems' fullAmount, with a line discount before tax
 *   taken off, at the invoice's exchange rate. It is summed per code per
 *   invoice and rounded to the cent, as reports/vn/vatInvoiceList derives
 *   it. Its GST is the same items' tax on the side's GST account. The
 *   invoice's rounding residue against what it posted there goes to its
 *   largest part, as there too, so an invoice's parts add up to its
 *   posting.
 * - Box 1 SR; Box 2 ZR; Box 3 ES33 and ESN33; Box 4 = 1 + 2 + 3.
 * - Box 5 TX and ZP (the page, read by the verifier): standard-rated
 *   purchases on which GST is claimed, and zero-rated purchases, excluding
 *   GST, less credit notes received. EP, OP and NR are not in it.
 * - Box 6 output tax: GST-Output's movement in the period (credit − debit).
 *   Box 7 input tax: GST-Input's (debit − credit). Box 8 = 6 − 7.
 *   Entries that only settle GST are left out of both and listed in
 *   `settlements`, as get_vat_return leaves out entries that only settle
 *   VAT: an entry other than an invoice that only debits GST-Output and
 *   credits GST-Input, against each other (the offset) or against a bank or
 *   cash account (a payment to IRAS, or a refund from it).
 * - Box 13 revenue: the period's movement on income accounts (credit −
 *   debit), with closing entries left out as get_profit_and_loss leaves
 *   them. It is a preview figure (plan-120 Q9). The summary of S4 asks for
 *   the main revenue, without non-operating income such as disposals and
 *   grants; the accountant takes those out. A negative Box 13 is an issue
 *   (BOX_13_NEGATIVE): IRAS doesn't accept negative revenue.
 *
 * Whole dollars: "For all other boxes, omit the cents and report
 * whole-dollar amounts" (the page, quoted by the verifier):
 * - Boxes 6, 7 and 8 to the cent.
 * - Boxes 1 to 5 and 13 in whole dollars, the cents dropped (toward zero:
 *   300.50 is 300, −100.75 is −100), each with its exact amount to the cent
 *   beside it (`exact`).
 * - Box 4 is the sum of Boxes 1 to 3 as entered, each already without its
 *   cents.
 *
 * Discounts: IRAS counts a supply at its discounted price ("at net
 * discounted price if discount is given"; Boxes 1 and 6 deduct "Discounts
 * and rebates"). A line discount before tax is already off the line's
 * base. But the core computes GST before an invoice-level discount, and on
 * the undiscounted line when the discount is after tax (models/, not
 * changed here). So such an invoice's boxes include the undiscounted
 * amount: each is named in `issues` (INVOICE_DISCOUNT_GST: document, date,
 * party, the discount), for the accountant to adjust. The boxes aren't
 * adjusted.
 *
 * The tie: Box 6 is checked against the GST on SR lines, and Box 7 against
 * the GST on TX lines, as the invoices computed it. Every document whose
 * movement on the account isn't its SR (TX) GST is named, never hidden: a
 * journal entry posting GST-Output that isn't a settlement, or a line with
 * another template on the account.
 *
 * Refused:
 * - a company outside Singapore (GST_F5_NOT_SINGAPORE);
 * - a period starting before 2024-01-01 (GST_F5_PERIOD_BEFORE_2024;
 *   plan-120 Q4: the rates before 2024 were not read).
 * A Singapore company whose chart has no GST-Output or GST-Input is not
 * refused: that box is 0, with an issue naming the account
 * (GST_ACCOUNT_MISSING).
 *
 * Lines with no GST code, or with a template that isn't this side's IRAS
 * code, are listed in `issues` and left out of Boxes 1 to 5. Boxes 9 to 12
 * and 14 to 21 are in `notFilled`, because the books don't tell them.
 * Caller-stated answers for them are a later follow-up.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { calendarDateString } from 'models/posting/postingContent';
import { closingEntryNamesForStatements } from 'models/statements/closingEntries';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import {
  isSingaporeCompany,
  SG_GST_INPUT_ACCOUNT,
  SG_GST_OUTPUT_ACCOUNT,
  SG_PURCHASE_CODES,
  SG_SUPPLY_CODES,
  sgGstCodeSide,
  SgGstSide,
} from 'regional/sg';
import {
  abs,
  formatUnits,
  parseUnits,
  roundHalfAwayFromZero,
  Units,
  WHOLE,
  ZERO,
} from '../decimal';
import { AgentToolError, fieldError } from '../errors';
import { InferShape, s } from '../spec';
import { ReadTool } from '../types';
import { vatPeriod } from './taxPeriod';

export const GST_F5_PREVIEW_NOTE =
  'Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return.';

/** plan-120 Q4: the first day the F5 is read for (9% from 1 Jan 2024). */
export const GST_F5_FROM = '2024-01-01';

export const GST_F5_SOURCE = {
  form: 'GST F5, IRAS "Completing GST returns (F5/F8)", updated 9 Dec 2026',
  read: 'Read on IRAS\'s "Completing GST returns (F5/F8)" page itself (the verifier, SG7 second round): the whole-dollar rule ("For all other boxes, omit the cents and report whole-dollar amounts"), Box 4\'s label, Box 5 (TX and ZP), the discount rule, and the labels of Boxes 1 to 8 and 13. The labels of Boxes 9 to 12 and 14 to 17 are from an earlier summary of the page, to confirm.',
  codes:
    'IRAS tax codes with effect from 1 Jan 2024 and their F5 boxes: Guide on Recommended Digital Products/Features for ASR+, 4th ed., 30 Jan 2026, Appendices 1 and 2 (plan-120 S3, SG4).',
};

/**
 * The boxes' labels, IRAS's "Completing GST returns (F5/F8)": Boxes 1 to 8
 * and 13 as the page has them; 9 to 12 and 14 to 17 from a summary of it,
 * to confirm.
 */
export const GST_F5_LABELS: Record<number, string> = {
  1: 'Total value of standard-rated supplies',
  2: 'Total value of zero-rated supplies',
  3: 'Total value of exempt supplies',
  4: 'Total value of boxes (1) + (2) + (3)',
  5: 'Total value of taxable purchases',
  6: 'Output tax due',
  7: 'Input tax and refunds claimed',
  8: 'Net GST to be paid to or claimed from IRAS',
  9: 'Total value of goods imported under the MES/ A3PL/ other approved schemes',
  10: 'Did you claim GST you refunded to tourists?',
  11: 'Did you make any bad debt relief claims and/or refund claims for reverse charge transactions?',
  12: 'Did you make any pre-registration claims?',
  13: 'Revenue',
  14: 'Did you import services and/or Low-Value Goods subject to GST under reverse charge?',
  15: 'Did you operate an electronic marketplace to supply remote services subject to GST on behalf of third-party suppliers?',
  16: 'Are you a redeliverer or electronic marketplace operator supplying imported Low-Value Goods on behalf of third-party suppliers?',
  17: 'Did you supply imported Low-Value Goods that is subject to GST?',
  18: 'Import GST Deferment Scheme (IGDS) section (box label not read)',
  19: 'Import GST Deferment Scheme (IGDS) section (box label not read)',
  20: 'Import GST Deferment Scheme (IGDS) section (box label not read)',
  21: 'Import GST Deferment Scheme (IGDS) section (box label not read)',
};

/** Each code's box, as plan-120 maps S3's codes; null: not reported. */
export const GST_F5_CODE_BOX: Record<string, number | null> = {
  SR: 1,
  ZR: 2,
  ES33: 3,
  ESN33: 3,
  OS: null,
  TX: 5,
  ZP: 5,
  EP: null,
  OP: null,
  NR: null,
};

const NOT_FILLED_WHY: [number[], string][] = [
  [
    [9],
    'Imports under the MES, A3PL or another approved scheme: the books don’t mark them.',
  ],
  [
    [10],
    'Tourist refunds (the Tourist Refund Scheme): the books don’t record them.',
  ],
  [
    [11],
    'Bad debt relief and reverse-charge refund claims: no code for them is made.',
  ],
  [
    [12],
    'Pre-registration claims (the first GST return only): the books don’t mark them.',
  ],
  [
    [14],
    'Reverse charge on imported services and low-value goods: no reverse-charge code is made.',
  ],
  [
    [15, 16, 17],
    'Electronic marketplaces, redeliverers and imported low-value goods: no code for them is made.',
  ],
  [
    [18, 19, 20, 21],
    'The Import GST Deferment Scheme (IGDS): no code for it is made.',
  ],
];

const money = (u: Units) => formatUnits(roundHalfAwayFromZero(u, 2), 2);
/**
 * IRAS: "omit the cents and report whole-dollar amounts". The amount to the
 * cent, its cents dropped (toward zero), not rounded.
 */
const dropCents = (u: Units) => (roundHalfAwayFromZero(u, 2) / WHOLE) * WHOLE;
const whole = (u: Units) => formatUnits(u, 0);
const u = (x: unknown) => parseUnits(String(x ?? 0)) ?? ZERO;
// Money.toString() is the exact decimal at pesa's inner precision.
const fromMoney = (m: Money | undefined | null) =>
  m ? parseUnits(m.toString()) ?? ZERO : ZERO;

const gstF5Input = s.object({
  period: s.optional(
    s.string({
      max: 7,
      description:
        'A month "YYYY-MM" or a calendar quarter "YYYY-Qn" (e.g. 2026-04 or 2026-Q2). Or give fromDate and toDate instead, for GST quarters that follow the financial year end (a 31 March year end files February to April). From 2024-01.',
    })
  ),
  fromDate: s.optional(
    s.date('The period’s first day, with toDate, instead of period.')
  ),
  toDate: s.optional(
    s.date('The period’s last day (inclusive), with fromDate.')
  ),
});
type GstF5Args = InferShape<typeof gstF5Input.shape>;

function refuse(reason: string, message: string, field: string) {
  return new AgentToolError('BUSINESS_RULE_VIOLATION', message, {
    field,
    reason,
    preview: GST_F5_PREVIEW_NOTE,
  });
}

/** The period: exactly one of `period` or `fromDate` and `toDate`. */
function periodOf(args: GstF5Args): {
  fromDate: string;
  toDate: string;
  field: string;
} {
  const dates = args.fromDate !== undefined || args.toDate !== undefined;
  if (args.period !== undefined && dates)
    throw fieldError(
      'period',
      'give either period or fromDate and toDate, not both'
    );
  if (args.period !== undefined) {
    const p = vatPeriod(args.period);
    return { fromDate: p.fromDate, toDate: p.toDate, field: 'period' };
  }
  if (!dates)
    throw fieldError(
      'period',
      'give a month "YYYY-MM" or a quarter "YYYY-Qn", or fromDate and toDate'
    );
  if (args.fromDate === undefined)
    throw fieldError('fromDate', 'give the period’s first day with toDate');
  if (args.toDate === undefined)
    throw fieldError('toDate', 'give the period’s last day with fromDate');
  if (args.fromDate > args.toDate)
    throw fieldError(
      'toDate',
      `${args.toDate} is before fromDate ${args.fromDate}`
    );
  return { fromDate: args.fromDate, toDate: args.toDate, field: 'fromDate' };
}

interface Part {
  key: string;
  code: string | null;
  base: Units;
  gst: Units;
}

interface LineIssue {
  code: 'LINE_WITHOUT_GST_CODE' | 'LINE_NOT_SG_GST_CODE';
  schemaName: string;
  name: string;
  date: string;
  line: number;
  item: string | null;
  tax: string | null;
  amount: string;
  message: string;
}

interface InvoiceParts {
  schemaName: string;
  name: string;
  date: string;
  party: string | null;
  isReturn: boolean;
  parts: Part[];
  /**
   * The discount the GST wasn't computed after, in company currency (a
   * credit note's negative): an invoice-level discount, or with the
   * discount after tax every discount. Null when there is none.
   */
  discount: { amount: Units; afterTax: boolean } | null;
}

/**
 * One invoice's parts by code: the base its GST was computed on and that
 * GST on `account`, in company currency, rounded to the cent, the residue
 * against what it posted on `account` on its largest part.
 */
async function invoiceParts(
  fyo: Fyo,
  schemaName: string,
  record: {
    name: string;
    date: string;
    party?: string | null;
    exchangeRate?: number | null;
  },
  side: SgGstSide,
  account: string,
  issues: LineIssue[]
): Promise<InvoiceParts> {
  const invoice = (await fyo.doc.getDoc(schemaName, record.name)) as Invoice;
  const rate = record.exchangeRate || 1;
  const taxItems = await invoice.getTaxItems();
  const parts = new Map<string, Part>();
  let next = 0;
  for (const [i, item] of ((invoice.items ?? []) as Doc[]).entries()) {
    const template = (item.tax as string | undefined) || '';
    let base = fyo.pesa(0);
    let gst = fyo.pesa(0);
    if (template) {
      const count = (
        ((await invoice.getTax(template)).details as Doc[] | undefined) ?? []
      ).length;
      for (let d = 0; d < count; d++) {
        const taxItem = taxItems[next++];
        if (d === 0) base = taxItem.fullAmount;
        if (taxItem.details.account === account)
          gst = gst.add(taxItem.taxAmount);
      }
    } else {
      base = item.amount as Money;
      if (invoice.isReturn && base.isPositive()) base = base.neg();
    }
    const own = Boolean(template) && sgGstCodeSide(template) === side;
    const key = own ? template : template ? `other:${template}` : 'none';
    if (!own) {
      const amount = money(fromMoney(base.mul(rate)));
      const where = `${side === 'sales' ? 'Sale' : 'Purchase'} ${
        record.name
      }, line ${i + 1}`;
      const leftOut =
        side === 'sales'
          ? 'It is left out of Boxes 1 to 4 (Box 13 still counts it as revenue)'
          : 'It is left out of Box 5';
      issues.push({
        code: template ? 'LINE_NOT_SG_GST_CODE' : 'LINE_WITHOUT_GST_CODE',
        schemaName,
        name: record.name,
        date: record.date,
        line: i + 1,
        item: (item.item as string | undefined) ?? null,
        tax: template || null,
        amount,
        message: template
          ? `${where} (${amount}) is on the tax template "${template}", which isn't one of the IRAS codes for ${
              side === 'sales' ? 'sales' : 'purchases'
            } (${(side === 'sales' ? SG_SUPPLY_CODES : SG_PURCHASE_CODES).join(
              ', '
            )}). ${leftOut}: give the line its code, or ask the accountant which box it belongs in.`
          : `${where} (${amount}) has no GST code. ${leftOut}: give the line its code (${
              side === 'sales'
                ? 'for example OS for a sale outside the scope of GST'
                : 'for example NR for a purchase from a supplier not registered for GST'
            }).`,
      });
    }
    const part = parts.get(key) ?? {
      key,
      code: own ? template : null,
      base: ZERO,
      gst: ZERO,
    };
    part.base += fromMoney(base.mul(rate));
    part.gst += fromMoney(gst.mul(rate));
    parts.set(key, part);
  }

  // What the invoice posted on the account (sales: credit − debit;
  // purchases: debit − credit).
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      referenceType: schemaName,
      referenceName: record.name,
      account,
      reverted: false,
    },
  })) as { debit: unknown; credit: unknown }[];
  let posted = ZERO;
  for (const r of rows)
    posted +=
      side === 'sales' ? u(r.credit) - u(r.debit) : u(r.debit) - u(r.credit);

  const list = [...parts.values()].map((p) => ({
    ...p,
    base: roundHalfAwayFromZero(p.base, 2),
    gst: roundHalfAwayFromZero(p.gst, 2),
  }));
  const residue = list.reduce((a, p) => a - p.gst, posted);
  if (residue !== ZERO && list.length) {
    const largest = list.reduce((best, p) =>
      abs(p.gst) > abs(best.gst) ? p : best
    );
    largest.gst += residue;
  }

  // The core takes a line discount before tax off the line's base (in
  // fullAmount above); an invoice-level discount, or any discount after
  // tax, it doesn't (Invoice.getTaxItems).
  const afterTax = Boolean(invoice.discountAfterTax);
  const outside = afterTax
    ? invoice.getTotalDiscount()
    : invoice.getInvoiceDiscountAmount();
  const off = abs(roundHalfAwayFromZero(fromMoney(outside.mul(rate)), 2));
  return {
    schemaName,
    name: record.name,
    date: record.date,
    party: record.party ?? null,
    isReturn: Boolean(invoice.isReturn),
    parts: list,
    discount:
      off === ZERO ? null : { amount: invoice.isReturn ? -off : off, afterTax },
  };
}

async function invoicesOf(
  fyo: Fyo,
  side: SgGstSide,
  fromDate: string,
  toDate: string,
  issues: LineIssue[]
): Promise<InvoiceParts[]> {
  const schemaName =
    side === 'sales'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice;
  const account =
    side === 'sales' ? SG_GST_OUTPUT_ACCOUNT : SG_GST_INPUT_ACCOUNT;
  const records = (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'date', 'party', 'exchangeRate'],
      filters: { submitted: true, cancelled: false },
    })) as {
      name: string;
      date: unknown;
      party?: string | null;
      exchangeRate?: number | null;
    }[]
  )
    .map((r) => ({ ...r, date: calendarDateString(r.date) ?? '' }))
    .filter((r) => r.date >= fromDate && r.date <= toDate)
    .sort((a, b) =>
      a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? -1 : 1
    );
  const out: InvoiceParts[] = [];
  for (const r of records)
    out.push(await invoiceParts(fyo, schemaName, r, side, account, issues));
  return out;
}

interface LedgerRow {
  account: string;
  debit: unknown;
  credit: unknown;
  referenceType: string;
  referenceName: string;
  date: unknown;
}

const docKey = (r: { referenceType: string; referenceName: string }) =>
  `${r.referenceType}\u0000${r.referenceName}`;

/** The period's live ledger rows on `accounts`. */
async function periodRows(
  fyo: Fyo,
  accounts: string[],
  fromDate: string,
  toDate: string
): Promise<LedgerRow[]> {
  if (!accounts.length) return [];
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: [
        'account',
        'debit',
        'credit',
        'referenceType',
        'referenceName',
        'date',
      ],
      filters: { account: ['in', accounts], reverted: false } as never,
    })) as unknown as LedgerRow[]
  ).filter((r) => {
    const d = calendarDateString(r.date) ?? '';
    return d >= fromDate && d <= toDate;
  });
}

interface Settlement {
  schemaName: string;
  name: string;
  date: string;
  kind: 'payment' | 'refund' | 'offset';
  amount: string;
  gstOutputDebited: string;
  gstInputCredited: string;
}

/**
 * The entries among `rows` that only settle GST, as get_vat_return finds
 * those that only settle VAT: an entry other than an invoice whose
 * GST-Output movement is a debit and GST-Input movement a credit (one may
 * be nil), with every other row of it on a bank or cash account. Against
 * each other alone it is the offset; with the bank or cash paying out, a
 * payment to IRAS; receiving, a refund from IRAS.
 */
async function findSettlements(
  fyo: Fyo,
  rows: LedgerRow[]
): Promise<{ settlements: Settlement[]; settled: Set<string> }> {
  const isInvoice = (t: string) =>
    t === ModelNameEnum.SalesInvoice || t === ModelNameEnum.PurchaseInvoice;
  const byDoc = new Map<string, LedgerRow[]>();
  for (const r of rows) {
    if (isInvoice(r.referenceType)) continue;
    const key = docKey(r);
    byDoc.set(key, [...(byDoc.get(key) ?? []), r]);
  }
  const settlements: Settlement[] = [];
  const settled = new Set<string>();
  if (!byDoc.size) return { settlements, settled };
  const moneyAccounts = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { accountType: ['in', ['Bank', 'Cash']] } as never,
      })) as { name: string }[]
    ).map((a) => a.name)
  );
  for (const [key, docRows] of byDoc) {
    let outNet = ZERO; // credit − debit on GST-Output
    let inNet = ZERO; // debit − credit on GST-Input
    for (const r of docRows) {
      if (r.account === SG_GST_OUTPUT_ACCOUNT)
        outNet += u(r.credit) - u(r.debit);
      else inNet += u(r.debit) - u(r.credit);
    }
    if (outNet > ZERO || inNet > ZERO) continue;
    if (outNet === ZERO && inNet === ZERO) continue;
    const [schemaName, name] = key.split('\u0000');
    const all = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: {
        referenceType: schemaName,
        referenceName: name,
        reverted: false,
      },
    })) as unknown as LedgerRow[];
    let bank = ZERO; // debit − credit on bank and cash
    let only = true;
    for (const r of all) {
      if (
        r.account === SG_GST_OUTPUT_ACCOUNT ||
        r.account === SG_GST_INPUT_ACCOUNT
      )
        continue;
      if (!moneyAccounts.has(r.account)) only = false;
      bank += u(r.debit) - u(r.credit);
    }
    if (!only) continue;
    const kind = bank < ZERO ? 'payment' : bank > ZERO ? 'refund' : 'offset';
    settled.add(key);
    settlements.push({
      schemaName,
      name,
      date: calendarDateString(docRows[0].date) ?? '',
      kind,
      amount: money(kind === 'offset' ? -outNet : abs(bank)),
      gstOutputDebited: money(-outNet),
      gstInputCredited: money(-inNet),
    });
  }
  settlements.sort((a, b) =>
    a.date === b.date ? (a.name < b.name ? -1 : 1) : a.date < b.date ? -1 : 1
  );
  return { settlements, settled };
}

/** One GST account's movement against its SR (TX) GST, by document. */
function tie(
  account: string,
  rows: LedgerRow[],
  sign: 1n | -1n,
  invoices: InvoiceParts[],
  code: 'SR' | 'TX'
) {
  const declared = new Map<string, Units>();
  let fromLines = ZERO;
  for (const inv of invoices) {
    const gst = inv.parts
      .filter((p) => p.code === code)
      .reduce((a, p) => a + p.gst, ZERO);
    fromLines += gst;
    declared.set(`${inv.schemaName}\u0000${inv.name}`, gst);
  }
  const byDoc = new Map<string, Units>();
  let ledger = ZERO;
  for (const r of rows) {
    const m = sign * (u(r.debit) - u(r.credit));
    ledger += m;
    const key = docKey(r);
    byDoc.set(key, (byDoc.get(key) ?? ZERO) + m);
  }
  for (const key of declared.keys()) if (!byDoc.has(key)) byDoc.set(key, ZERO);
  const entries: {
    schemaName: string;
    name: string;
    onAccount: string;
    fromLines: string;
    difference: string;
  }[] = [];
  for (const [key, m] of byDoc) {
    const d = declared.get(key) ?? ZERO;
    if (m === d) continue;
    const [schemaName, name] = key.split('\u0000');
    entries.push({
      schemaName,
      name,
      onAccount: money(m),
      fromLines: money(d),
      difference: money(m - d),
    });
  }
  entries.sort((a, b) =>
    `${a.schemaName} ${a.name}` < `${b.schemaName} ${b.name}` ? -1 : 1
  );
  return {
    account,
    code,
    ledger: money(ledger),
    fromLines: money(fromLines),
    difference: money(ledger - fromLines),
    entries,
  };
}

/**
 * The boxes an invoice's undiscounted lines are in: each code's box, and
 * Box 6 (7) for SR (TX), whose GST was computed before the discount.
 */
function discountBoxes(inv: InvoiceParts): number[] {
  const boxes = new Set<number>();
  for (const p of inv.parts) {
    const box = p.code ? GST_F5_CODE_BOX[p.code] : null;
    if (!box) continue;
    boxes.add(box);
    if (p.code === 'SR') boxes.add(6);
    if (p.code === 'TX') boxes.add(7);
  }
  return [...boxes].sort((a, b) => a - b);
}

/** [1, 6] → "Boxes 1 and 6"; [5] → "Box 5". */
function boxWords(boxes: number[]): string {
  if (boxes.length === 1) return `Box ${boxes[0]}`;
  return `Boxes ${boxes.slice(0, -1).join(', ')} and ${
    boxes[boxes.length - 1]
  }`;
}

export const getGstF5ReturnTool: ReadTool = {
  name: 'get_gst_f5_return',
  kind: 'read',
  description:
    'Singapore (#120 SG7, preview): the GST F5 return for a month ("YYYY-MM"), a calendar quarter ("YYYY-Qn") or fromDate..toDate (GST quarters that follow the financial year end), read-only, in the company’s currency, from submitted, not-cancelled sales and purchase invoices posted in the period (credit notes negative) by each line’s IRAS code, and the ledger. `boxes`: 1 SR, 2 ZR, 3 ES33 + ESN33, 4 = 1 + 2 + 3, 5 TX + ZP (each a line’s base excluding GST), 6 GST-Output’s movement (credit − debit), 7 GST-Input’s (debit − credit), 8 = 6 − 7, 13 the income accounts’ movement, closing entries left out (preview). Boxes 6 to 8 to the cent; 1 to 5 and 13 in whole dollars, the cents dropped (IRAS: "omit the cents"; 300.50 is 300), with `exact` to the cent beside; Box 4 the sum of 1 to 3 as entered. `settlements`: entries that only settle GST (GST-Output debited and GST-Input credited, against each other or a bank or cash account: the offset, a payment to IRAS, a refund from it), left out of Boxes 6 and 7 (document, date, kind, amount). `byCode`: each code’s base and GST, OS, EP, OP and NR (not reported) included. `tie`: Box 6 against the SR lines’ GST and Box 7 against the TX lines’, each other document that differs named (e.g. a journal entry crediting GST-Output). `notFilled`: boxes 9 to 12 and 14 to 21, with their labels (the books don’t tell them; caller-stated answers are a later follow-up). `issues`: LINE_WITHOUT_GST_CODE and LINE_NOT_SG_GST_CODE (document, line, amount; left out of Boxes 1 to 5), INVOICE_DISCOUNT_GST (an invoice with an invoice-level discount, or a discount after tax: IRAS counts a supply at its discounted price, but the GST was computed before the discount, so its boxes include the undiscounted amount; document, date, party, discount, boxes; the boxes aren’t adjusted), GST_LEDGER_DIFFERS, BOX_13_NEGATIVE (IRAS doesn’t accept negative revenue) and GST_ACCOUNT_MISSING (a chart without GST-Output or GST-Input: that box is 0). Labels and rules from IRAS’s "Completing GST returns (F5/F8)" page; the labels of Boxes 9 to 12 and 14 to 17 from a summary of it, to confirm. `note`: "Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return." Refused (BUSINESS_RULE_VIOLATION, details.reason): a company outside Singapore (GST_F5_NOT_SINGAPORE); a period starting before 2024-01-01 (GST_F5_PERIOD_BEFORE_2024). Give period, or fromDate and toDate, not both (VALIDATION_ERROR).',
  input: gstF5Input,
  async run(ctx, args: GstF5Args) {
    const { fyo } = ctx;
    if (!isSingaporeCompany(fyo)) {
      const country = (await fyo.getValue('AccountingSettings', 'country')) as
        | string
        | undefined;
      throw refuse(
        'GST_F5_NOT_SINGAPORE',
        `The GST F5 return is Singapore's, and this company isn't set up as a Singapore company${
          country && country !== 'Singapore'
            ? ` (its country is ${country})`
            : ''
        }, so Pacioli doesn't prepare one for it. Nothing was read. Open a Singapore company's books to see its GST F5.`,
        'period'
      );
    }
    const p = periodOf(args);
    if (p.fromDate < GST_F5_FROM)
      throw refuse(
        'GST_F5_PERIOD_BEFORE_2024',
        `The period starts on ${p.fromDate}, before 1 January 2024, when GST went to 9%. Pacioli has read IRAS's rules only from 2024, so it doesn't prepare an F5 for an earlier period. Choose a period from 2024-01 on, or ask the accountant for periods before 2024.`,
        p.field
      );
    const { fromDate, toDate } = p;
    const currency = (fyo.singles.SystemSettings?.currency as string) || '';

    const lineIssues: LineIssue[] = [];
    const sales = await invoicesOf(fyo, 'sales', fromDate, toDate, lineIssues);
    const purchases = await invoicesOf(
      fyo,
      'purchase',
      fromDate,
      toDate,
      lineIssues
    );

    const byCode = (invoices: InvoiceParts[], codes: readonly string[]) =>
      codes.map((code) => {
        let base = ZERO;
        let gst = ZERO;
        let count = 0;
        for (const inv of invoices)
          for (const part of inv.parts)
            if (part.code === code) {
              base += part.base;
              gst += part.gst;
              count += 1;
            }
        return { code, box: GST_F5_CODE_BOX[code], invoices: count, base, gst };
      });
    const salesCodes = byCode(sales, SG_SUPPLY_CODES);
    const purchaseCodes = byCode(purchases, SG_PURCHASE_CODES);
    const baseOf = (list: { code: string; base: Units }[], codes: string[]) =>
      list
        .filter((c) => codes.includes(c.code))
        .reduce((a, c) => a + c.base, ZERO);

    const e1 = baseOf(salesCodes, ['SR']);
    const e2 = baseOf(salesCodes, ['ZR']);
    const e3 = baseOf(salesCodes, ['ES33', 'ESN33']);
    const e5 = baseOf(purchaseCodes, ['TX', 'ZP']);
    const v1 = dropCents(e1);
    const v2 = dropCents(e2);
    const v3 = dropCents(e3);
    const v4 = v1 + v2 + v3;
    const v5 = dropCents(e5);

    // Boxes 6 and 7: the GST accounts, entries that only settle GST apart.
    const gstRows = await periodRows(
      fyo,
      [SG_GST_OUTPUT_ACCOUNT, SG_GST_INPUT_ACCOUNT],
      fromDate,
      toDate
    );
    const { settlements, settled } = await findSettlements(fyo, gstRows);
    const kept = gstRows.filter((r) => !settled.has(docKey(r)));
    const outputTie = tie(
      SG_GST_OUTPUT_ACCOUNT,
      kept.filter((r) => r.account === SG_GST_OUTPUT_ACCOUNT),
      -1n,
      sales,
      'SR'
    );
    const inputTie = tie(
      SG_GST_INPUT_ACCOUNT,
      kept.filter((r) => r.account === SG_GST_INPUT_ACCOUNT),
      1n,
      purchases,
      'TX'
    );
    const v6 = u(outputTie.ledger);
    const v7 = u(inputTie.ledger);
    const v8 = v6 - v7;

    // Box 13: the income accounts' movement, closing entries left out.
    const income = (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { rootType: 'Income', isGroup: false } as never,
      })) as { name: string }[]
    ).map((a) => a.name);
    const closing = await closingEntryNamesForStatements(fyo);
    let e13 = ZERO;
    const closingLeftOut = new Set<string>();
    for (const r of await periodRows(fyo, income, fromDate, toDate)) {
      if (r.referenceType === 'JournalEntry' && closing.has(r.referenceName)) {
        closingLeftOut.add(r.referenceName);
        continue;
      }
      e13 += u(r.credit) - u(r.debit);
    }
    const v13 = dropCents(e13);

    const dollars = (
      box: number,
      value: Units,
      exact: Units,
      source: string,
      extra: Record<string, unknown> = {}
    ) => ({
      box,
      label: GST_F5_LABELS[box],
      value: whole(value),
      exact: money(exact),
      source,
      ...extra,
    });
    const cents = (
      box: number,
      value: Units,
      source: string,
      extra: Record<string, unknown> = {}
    ) => ({
      box,
      label: GST_F5_LABELS[box],
      value: money(value),
      source,
      ...extra,
    });
    const boxes = [
      dollars(1, v1, e1, 'SR lines: the base excluding GST'),
      dollars(2, v2, e2, 'ZR lines'),
      dollars(3, v3, e3, 'ES33 and ESN33 lines'),
      dollars(4, v4, e1 + e2 + e3, 'Boxes 1 + 2 + 3 as entered', {
        formula: '(1) + (2) + (3)',
      }),
      dollars(5, v5, e5, 'TX and ZP lines: the base excluding GST'),
      cents(
        6,
        v6,
        `${SG_GST_OUTPUT_ACCOUNT}: the period's movement, credit − debit, settlements left out`
      ),
      cents(
        7,
        v7,
        `${SG_GST_INPUT_ACCOUNT}: the period's movement, debit − credit, settlements left out`
      ),
      cents(8, v8, 'Box 6 − Box 7', { formula: '(6) − (7)' }),
      dollars(
        13,
        v13,
        e13,
        'Income accounts: the period’s movement, credit − debit, closing entries left out',
        {
          preview: true,
          caveat:
            'Every income account, as the books have it. IRAS asks for the main revenue, without non-operating income such as gains on disposals and grants: the accountant takes those out.',
          closingEntriesLeftOut: [...closingLeftOut].sort(),
        }
      ),
    ];

    const notFilled = NOT_FILLED_WHY.flatMap(([ids, why]) =>
      ids.map((box) => ({ box, label: GST_F5_LABELS[box], why }))
    );

    const issues: Record<string, unknown>[] = lineIssues.map((x) => ({ ...x }));
    for (const [account, box, what] of [
      [SG_GST_OUTPUT_ACCOUNT, 6, 'output tax, the GST on sales'],
      [SG_GST_INPUT_ACCOUNT, 7, 'input tax, the GST on purchases'],
    ] as const) {
      if (await fyo.db.exists(ModelNameEnum.Account, account)) continue;
      issues.push({
        code: 'GST_ACCOUNT_MISSING',
        account,
        box,
        message: `This company's chart has no ${account} account, where Pacioli reads Box ${box} (${what}) from, so Box ${box} is 0. Singapore's chart has it. If the company posts that GST to another account, ask the accountant for Box ${box}.`,
      });
    }
    for (const inv of [...sales, ...purchases]) {
      if (!inv.discount) continue;
      const sale = inv.schemaName === ModelNameEnum.SalesInvoice;
      const affected = discountBoxes(inv);
      const amount = money(inv.discount.amount);
      issues.push({
        code: 'INVOICE_DISCOUNT_GST',
        schemaName: inv.schemaName,
        name: inv.name,
        date: inv.date,
        party: inv.party,
        discount: amount,
        afterTax: inv.discount.afterTax,
        boxes: affected,
        message: `${sale ? 'Sale' : 'Purchase'} ${inv.name} (${inv.date}${
          inv.party ? `, ${inv.party}` : ''
        }) has ${
          inv.discount.afterTax
            ? `a discount of ${amount}, given after tax`
            : `an invoice-level discount of ${amount}`
        }. IRAS counts a supply at its discounted price, but the GST here was computed before the discount, so ${
          affected.length
            ? `${boxWords(affected)} ${
                affected.length > 1 ? 'include' : 'includes'
              } the undiscounted amount. The accountant should adjust ${
                affected.length > 1 ? 'them' : 'it'
              }`
            : 'its lines would be at the undiscounted amount; none of them is in Boxes 1 to 7, so no box changes'
        }. Pacioli doesn't adjust the boxes.`,
      });
    }
    const ties =
      u(outputTie.difference) === ZERO && u(inputTie.difference) === ZERO;
    if (!ties) {
      const all = [...outputTie.entries, ...inputTie.entries];
      issues.push({
        code: 'GST_LEDGER_DIFFERS',
        entries: all.map((e) => ({ schemaName: e.schemaName, name: e.name })),
        message: `The GST accounts don't match the invoices' GST: ${SG_GST_OUTPUT_ACCOUNT} moved ${
          outputTie.ledger
        } against the SR lines' ${
          outputTie.fromLines
        }, ${SG_GST_INPUT_ACCOUNT} ${inputTie.ledger} against the TX lines' ${
          inputTie.fromLines
        }. Boxes 6 and 7 are the accounts' movements, so they include ${all
          .map((e) => `${e.schemaName} ${e.name} (${e.difference})`)
          .join(
            ', '
          )}. Entries that only pay, refund or offset GST are already left out (settlements). If one of these isn't GST of this period, the accountant takes it out of Box 6 or 7.`,
      });
    }
    if (v13 < ZERO)
      issues.push({
        code: 'BOX_13_NEGATIVE',
        value: whole(v13),
        exact: money(e13),
        message: `Box 13 (revenue) is ${whole(
          v13
        )} for this period: the income accounts went down more than up, for example because credit notes exceed sales. IRAS doesn't accept a negative revenue figure, so the accountant must look at it and say what to enter.`,
      });

    const codeRows = (list: typeof salesCodes) =>
      list.map((c) => ({
        code: c.code,
        box: c.box,
        invoices: c.invoices,
        base: money(c.base),
        gst: money(c.gst),
      }));

    return {
      preview: GST_F5_PREVIEW_NOTE,
      form: 'GST F5',
      source: GST_F5_SOURCE,
      period: args.period ?? null,
      fromDate,
      toDate,
      currency,
      boxes,
      byCode: {
        sales: codeRows(salesCodes),
        purchases: codeRows(purchaseCodes),
      },
      settlements,
      tie: { ties, output: outputTie, input: inputTie },
      notFilled,
      issues,
      note: GST_F5_PREVIEW_NOTE,
    };
  },
};
