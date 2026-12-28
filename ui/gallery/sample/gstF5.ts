/**
 * issue 120 SG7: synthetic GST F5 returns in the view's shape (agent-tools
 * get_gst_f5_return), for the gallery and ui/tests. Figures in Singapore
 * dollars, the boxes' figures as the tool gives them (whole dollars, the
 * cents dropped, for Boxes 1 to 5, 9, 13 and 17; cents for 6 to 8); the
 * names are made up (shared rule 9). Issue 120 SG9a part 2: Box 9 and Box
 * 17 (its answer) from the books, the tie's codes. Issue 120 SG9b: the
 * tie names TXCA and TXRC-TS only where the company has the template
 * (Product/UX S4-1 A): a company set up since SG9b has TXCA (most samples),
 * one set up before has neither (GST_F5_SG9A), one under reverse charge
 * both, with Box 14's answer (GST_F5_SG9B).
 * Issue 120, InvoiceNow slice 1 (its screen): the view's `invoiceNow` in
 * each state the page words (at the end of this file).
 */
import type {
  GstF5Box,
  GstF5InvoiceNow,
  GstF5InvoiceNowDocument,
  GstF5InvoiceNowLack,
  GstF5Issue,
  GstF5Return,
} from '../../src/lib/gstF5';

export const GST_F5_PREVIEW =
  'Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return.';

/** IRAS's labels, as the tool gives them (ui/tests checks they match). */
export const GST_F5_BOX_LABELS: Record<number, string> = {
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
  18: 'Net GST per box 8 above',
  19: 'Deferred import GST payable',
  20: 'Total tax to be paid to or claimed from IRAS',
  21: 'Total value of goods imported under this scheme',
};

/** The boxes Pacioli fills from the books. */
export const GST_F5_FROM_BOOKS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 13, 17];

type Answer = ['yes', string, string] | ['no'];

/**
 * The 21 rows, the figures given for the boxes from the books; Box 9 0
 * unless given; Box 17 its answer (no unless given, with no value); Issue
 * 120 SG9b: Box 14 its answer when given (a company with a TXRC-TS
 * template), else not from the books.
 */
function boxes(
  figures: Record<number, [toEnter: string, exact: string]>,
  box17: Answer = ['no'],
  box14?: Answer
): GstF5Box[] {
  return Array.from({ length: 21 }, (_, i) => {
    const box = i + 1;
    const f = figures[box] ?? (box === 9 ? ['0', '0.00'] : undefined);
    const answer = box === 17 ? box17 : box === 14 ? box14 : undefined;
    if (answer)
      return {
        box,
        label: GST_F5_BOX_LABELS[box],
        answer: answer[0],
        toEnter: answer[0] === 'yes' ? answer[1] : null,
        exact: answer[0] === 'yes' ? answer[2] : null,
        fromBooks: true,
        source: box === 17 ? 'SRLVG lines (sample)' : 'TXRC-TS lines (sample)',
      };
    return f
      ? {
          box,
          label: GST_F5_BOX_LABELS[box],
          toEnter: f[0],
          exact: f[1],
          fromBooks: true,
          source: 'From the books (sample)',
          ...(box === 13
            ? {
                preview: true,
                caveat: 'Every income account, as the books have it (sample).',
                closingEntriesLeftOut: [],
              }
            : {}),
        }
      : {
          box,
          label: GST_F5_BOX_LABELS[box],
          toEnter: null,
          exact: null,
          fromBooks: false,
          source: 'The books don’t mark this (sample).',
        };
  });
}

const FEB_APR = { fromDate: '2026-02-01', toDate: '2026-04-30', ended: true };

const lineIssue = (code: string, status: 'draft' | 'posted'): GstF5Issue => ({
  code,
  message: `A line with no IRAS code (${status}, sample).`,
});

/**
 * A quarter that has ended (a 31 January year end: February to April):
 * SR, ZR and exempt sales, taxable purchases, Box 8 payable; a journal
 * entry on GST-Output that makes a difference; a payment to IRAS left out;
 * one draft and one posted line with no IRAS code; a sale with an
 * invoice-level discount.
 */
export const GST_F5_QUARTER: GstF5Return = {
  preview: GST_F5_PREVIEW,
  form: 'GST F5',
  period: FEB_APR,
  currency: 'SGD',
  registered: true,
  boxes: boxes({
    1: ['12345', '12345.67'],
    2: ['800', '800.00'],
    3: ['250', '250.40'],
    4: ['13395', '13396.07'],
    5: ['5002', '5002.30'],
    6: ['1111.11', '1111.11'],
    7: ['450.20', '450.20'],
    8: ['660.91', '660.91'],
    13: ['13500', '13500.95'],
  }),
  box8Direction: 'payable',
  settlements: [
    {
      schemaName: 'JournalEntry',
      name: 'JV-2026-0003',
      date: '2026-02-27',
      kind: 'payment',
      amount: '980.00',
      gstOutputDebited: '980.00',
      gstInputCredited: '0.00',
    },
  ],
  tie: [
    {
      account: 'GST-Output',
      box: 6,
      code: 'SR',
      codes: ['SR', 'SRLVG', 'TXCA'],
      books: '1111.11',
      fromLines: '1098.77',
      difference: '12.34',
      differences: [
        {
          schemaName: 'JournalEntry',
          name: 'JV-2026-0007',
          date: '2026-03-15',
          amount: '12.34',
          label: 'JV-2026-0007 (GST on a bank charge, sample)',
        },
      ],
    },
    {
      account: 'GST-Input',
      box: 7,
      code: 'TX',
      codes: ['TX', 'TXCA'],
      books: '450.20',
      fromLines: '450.20',
      difference: '0.00',
      differences: [],
    },
  ],
  uncodedLines: [
    {
      schemaName: 'PurchaseInvoice',
      name: 'PINV-2026-0017',
      date: '2026-03-03',
      party: 'Harbour Supplies (sample)',
      line: 1,
      item: 'Packaging (sample)',
      tax: 'Own 0% (sample)',
      amount: '75.50',
      status: 'posted',
    },
    {
      schemaName: 'SalesInvoice',
      name: 'SINV-2026-0042',
      date: '2026-04-20',
      party: 'Tan Bakery (sample)',
      line: 2,
      item: 'Catering (sample)',
      tax: null,
      amount: '120.00',
      status: 'draft',
    },
  ],
  issues: [
    lineIssue('LINE_NOT_SG_GST_CODE', 'posted'),
    lineIssue('LINE_WITHOUT_GST_CODE', 'draft'),
    {
      code: 'INVOICE_DISCOUNT_GST',
      message: 'Sale SINV-2026-0031 has an invoice-level discount (sample).',
      schemaName: 'SalesInvoice',
      name: 'SINV-2026-0031',
      date: '2026-03-20',
      party: 'Tan Bakery (sample)',
      discount: '50.00',
      afterTax: false,
      boxes: [1, 4, 6, 8],
    },
    {
      code: 'GST_LEDGER_DIFFERS',
      message: 'The GST accounts don’t match the invoices’ GST (sample).',
      entries: [{ schemaName: 'JournalEntry', name: 'JV-2026-0007' }],
    },
  ],
  note: GST_F5_PREVIEW,
};

/**
 * The next quarter, more bought than sold: Box 8 claimable from IRAS, the
 * figure shown without its sign; every line coded; the books tie.
 */
export const GST_F5_CLAIMABLE: GstF5Return = {
  ...GST_F5_QUARTER,
  period: { fromDate: '2026-05-01', toDate: '2026-07-31', ended: true },
  boxes: boxes({
    1: ['1333', '1333.33'],
    2: ['0', '0.00'],
    3: ['0', '0.00'],
    4: ['1333', '1333.33'],
    5: ['5002', '5002.22'],
    6: ['120.00', '120.00'],
    7: ['450.20', '450.20'],
    8: ['-330.20', '-330.20'],
    13: ['1333', '1333.33'],
  }),
  box8Direction: 'claimable',
  settlements: [],
  tie: [
    {
      ...GST_F5_QUARTER.tie[0],
      books: '120.00',
      fromLines: '120.00',
      difference: '0.00',
      differences: [],
    },
    GST_F5_QUARTER.tie[1],
  ],
  uncodedLines: [],
  issues: [],
};

/** Nothing to pay or claim: Box 8 nil. */
export const GST_F5_NIL: GstF5Return = {
  ...GST_F5_CLAIMABLE,
  boxes: GST_F5_CLAIMABLE.boxes.map((b) =>
    b.box === 6
      ? { ...b, toEnter: '450.20', exact: '450.20' }
      : b.box === 8
      ? { ...b, toEnter: '0.00', exact: '0.00' }
      : b
  ),
  box8Direction: 'nil',
};

/**
 * The quarter in progress, with uncoded lines too: the period comes first,
 * the uncoded warning under it (Product/UX S4-1 on SG7).
 */
export const GST_F5_OPEN: GstF5Return = {
  ...GST_F5_QUARTER,
  period: { fromDate: '2026-11-01', toDate: '2027-01-31', ended: false },
};

/** A company with no GST registration number: the boxes are computed all the same. */
export const GST_F5_UNREGISTERED: GstF5Return = {
  ...GST_F5_QUARTER,
  registered: false,
};

/** Every other issue the page words: a base read anew, loyalty points, Box 13
 * negative, an account missing. */
export const GST_F5_ISSUES: GstF5Return = {
  ...GST_F5_CLAIMABLE,
  boxes: GST_F5_CLAIMABLE.boxes.map((b) =>
    b.box === 13 ? { ...b, toEnter: '-100', exact: '-100.75' } : b
  ),
  issues: [
    {
      code: 'INVOICE_DISCOUNT_GST',
      message: 'Purchase PINV-2026-0020 has a discount after tax (sample).',
      schemaName: 'PurchaseInvoice',
      name: 'PINV-2026-0020',
      date: '2026-05-12',
      party: 'Harbour Supplies (sample)',
      discount: '20.00',
      afterTax: true,
      boxes: [],
    },
    {
      code: 'TAXABLE_AMOUNT_READ',
      message: 'SINV-2026-0049: its base was shown lower before (sample).',
      schemaName: 'SalesInvoice',
      name: 'SINV-2026-0049',
      date: '2026-06-01',
      party: 'Tan Bakery (sample)',
      boxes: [1, 4, 6, 8],
    },
    {
      code: 'TAXABLE_AMOUNT_NO_TAX',
      message: 'SINV-2026-0048: no GST was posted on it (sample).',
      schemaName: 'SalesInvoice',
      name: 'SINV-2026-0048',
      date: '2026-05-30',
      party: 'Harbour Supplies (sample)',
      boxes: [1, 4],
    },
    {
      code: 'INVOICE_LOYALTY_GST',
      message: 'Sale SINV-2026-0050 redeems loyalty points (sample).',
      schemaName: 'SalesInvoice',
      name: 'SINV-2026-0050',
      date: '2026-06-02',
      party: 'Tan Bakery (sample)',
      points: 200,
      value: '20.00',
      boxes: [1, 4, 6, 8],
    },
    {
      code: 'BOX_13_NEGATIVE',
      message: 'Box 13 (revenue) is -100 (sample).',
      value: '-100',
      exact: '-100.75',
    },
    {
      code: 'GST_ACCOUNT_MISSING',
      message: 'No GST-Input account (sample).',
      account: 'GST-Input',
      box: 7,
    },
    {
      code: 'SOMETHING_NEW',
      message: 'A new issue the page doesn’t know yet (sample).',
    },
  ],
};

/** Issue 133: 54 sales from Frappe Books, their base read anew, a discount each. */
export const GST_F5_MANY: GstF5Return = {
  ...GST_F5_CLAIMABLE,
  issues: ['TAXABLE_AMOUNT_READ', 'INVOICE_DISCOUNT_GST'].flatMap((code) =>
    Array.from({ length: 54 }, (_, k) => ({
      code,
      message: `${code} (sample)`,
      schemaName: 'SalesInvoice',
      name: `SINV-2026-${String(101 + k).padStart(4, '0')}`,
      date: `2026-04-${String(1 + (k % 28)).padStart(2, '0')}`,
      party: k % 2 ? 'Tan Bakery (sample)' : 'Harbour Supplies (sample)',
      ...(code === 'INVOICE_DISCOUNT_GST'
        ? { discount: `${10 + k}.00`, afterTax: false }
        : {}),
      boxes: [1, 4, 6, 8],
    }))
  ),
};

/**
 * Issue 120 SG9a part 2: a quarter with an ME purchase (Box 9), SRLVG sales
 * (Box 17 yes, its value), and the two customer-accounting issues: one
 * invoice to a customer with no GST number (where both would apply, only
 * that one), one of S$10,000 or less.
 */
export const GST_F5_SG9A: GstF5Return = {
  ...GST_F5_CLAIMABLE,
  period: { fromDate: '2026-08-01', toDate: '2026-10-31', ended: true },
  boxes: boxes(
    {
      1: ['21433', '21433.33'],
      2: ['0', '0.00'],
      3: ['0', '0.00'],
      4: ['21433', '21433.33'],
      5: ['10002', '10002.72'],
      6: ['129.06', '129.06'],
      7: ['450.20', '450.20'],
      8: ['-321.14', '-321.14'],
      9: ['5000', '5000.50'],
      13: ['21433', '21433.33'],
    },
    ['yes', '100', '100.75']
  ),
  // A company set up before SG9b: neither TXCA nor TXRC-TS.
  tie: GST_F5_CLAIMABLE.tie.map((a) => ({
    ...a,
    codes: a.box === 6 ? ['SR', 'SRLVG'] : ['TX'],
  })),
  issues: [
    {
      code: 'SRCA_S_CUSTOMER_NOT_REGISTERED',
      message:
        'SINV-2026-0061 is coded SRCA-S, but its customer has no GST number (sample).',
      schemaName: 'SalesInvoice',
      name: 'SINV-2026-0061',
      date: '2026-09-04',
      party: 'Sample Phone Retail Pte. Ltd.',
    },
    {
      code: 'SRCA_S_NOT_OVER_THRESHOLD',
      message:
        'SINV-2026-0064’s customer-accounting lines come to 8000.00 before GST (sample).',
      schemaName: 'SalesInvoice',
      name: 'SINV-2026-0064',
      date: '2026-09-18',
      party: 'Sample Gadget Wholesale Pte. Ltd.',
      value: '8000.00',
    },
  ],
};

/**
 * Issue 120 SG9b: a quarter with SR sales of 20,000, TX purchases of
 * 3,000, a TXCA purchase of 10,500 (IRAS's Example 1: 945 in Box 6 and in
 * Box 7) and a TXRC-TS purchase of 2,000 (180 each way), for a company with
 * a TXRC-TS template: Boxes 1 and 5 take both purchases' value, Box 14 yes
 * with the TXRC-TS value; the books tie.
 */
export const GST_F5_SG9B: GstF5Return = {
  ...GST_F5_CLAIMABLE,
  period: { fromDate: '2026-08-01', toDate: '2026-10-31', ended: true },
  boxes: boxes(
    {
      1: ['32500', '32500.00'],
      2: ['0', '0.00'],
      3: ['0', '0.00'],
      4: ['32500', '32500.00'],
      5: ['15500', '15500.00'],
      6: ['2925.00', '2925.00'],
      7: ['1395.00', '1395.00'],
      8: ['1530.00', '1530.00'],
      13: ['20000', '20000.00'],
    },
    ['no'],
    ['yes', '2000', '2000.00']
  ),
  box8Direction: 'payable',
  tie: [
    {
      ...GST_F5_QUARTER.tie[0],
      codes: ['SR', 'SRLVG', 'TXCA', 'TXRC-TS'],
      books: '2925.00',
      fromLines: '2925.00',
      difference: '0.00',
      differences: [],
    },
    {
      ...GST_F5_QUARTER.tie[1],
      codes: ['TX', 'TXCA', 'TXRC-TS'],
      books: '1395.00',
      fromLines: '1395.00',
    },
  ],
};

/** The view's refusal of a period before 2024 (the tool's envelope). */
export const GST_F5_REFUSAL_2024 = {
  status: 422,
  code: 'BUSINESS_RULE_VIOLATION',
  message:
    "The period starts on 2023-11-01, before 1 January 2024, when GST went to 9%. Pacioli has read IRAS's rules only from 2024, so it doesn't prepare an F5 for an earlier period. Choose a period from 2024-01 on, or ask the accountant for periods before 2024.",
  details: {
    field: 'fromDate',
    reason: 'GST_F5_PERIOD_BEFORE_2024',
    preview: GST_F5_PREVIEW,
  },
};

/* ------------------------------------------------------------------ */
/* Issue 120, InvoiceNow slice 1 (its screen): the view's invoiceNow    */
/* ------------------------------------------------------------------ */

const LEVEL: Record<string, string> = {
  COMPANY: 'company',
  PARTY: 'party',
  SUPPLIER: 'party',
  CUSTOMER: 'party',
  DOCUMENT: 'document',
  LINE: 'line',
};
/** A lack as the view gives it: its code, level, lines and fixed. */
export const inLack = (
  code: string,
  more: Partial<GstF5InvoiceNowLack> = {}
): GstF5InvoiceNowLack => ({
  code,
  level: LEVEL[code.split('_')[0]] ?? 'document',
  lines: [],
  fixed: false,
  ...more,
});
const TYPES = {
  SalesInvoice: ['Sales Invoice', 'Credit Note'],
  PurchaseInvoice: ['Purchase Invoice', 'Debit Note'],
} as const;
/** A document with lacks (or uncoded), as the view lists it. */
export function inDoc(
  schemaName: 'SalesInvoice' | 'PurchaseInvoice',
  name: string,
  date: string,
  party: string | null,
  lacks: GstF5InvoiceNowLack[],
  more: Partial<GstF5InvoiceNowDocument> = {}
): GstF5InvoiceNowDocument {
  const isReturn = more.isReturn ?? false;
  return {
    schemaName,
    type: TYPES[schemaName][isReturn ? 1 : 0],
    name,
    date,
    party,
    scope: 'in',
    isReturn,
    side: schemaName === 'SalesInvoice' ? 'sales' : 'purchase',
    lacks,
    ...more,
  };
}

const NO_COUNTS: GstF5InvoiceNow['counts'] = {
  inScope: 0,
  ready: 0,
  withLacks: 0,
  waitingOnCompany: 0,
  uncoded: 0,
  outOfScope: 0,
  outOfScopeByReason: [],
  notCounted: { drafts: 0, cancelled: 0 },
};
const listed = (documents: GstF5InvoiceNowDocument[]) => ({
  documents,
  documentsListed: documents.length,
  documentsToList: documents.length,
});

/** The posted purchase GST_F5_QUARTER lists with another template. */
const IN_UNCODED_PURCHASE = inDoc(
  'PurchaseInvoice',
  'PINV-2026-0017',
  '2026-03-03',
  'Harbour Supplies (sample)',
  [inLack('LINE_NOT_SG_GST_CODE', { lines: [1] })],
  { scope: 'uncoded' }
);

/**
 * Not ready, every block (GST_F5_QUARTER's period): the company has no UEN
 * and its address no postal code; to correct, a sale with no item name on
 * line 2 and its customer's street missing as posted, a purchase posted
 * without its supplier's country, and a credit note with no GST code on
 * lines 1 and 3; the customer to check, a sale posted without its
 * customer's postal code; details, two purchases from a supplier with no
 * GST registration number. Eight documents wait only on the company; one
 * is uncoded, two out of scope, a draft and a cancelled one not checked.
 */
export const IN_NOT_READY: GstF5InvoiceNow = {
  ready: false,
  counts: {
    inScope: 14,
    ready: 0,
    withLacks: 6,
    waitingOnCompany: 8,
    uncoded: 1,
    outOfScope: 2,
    outOfScopeByReason: [
      { reason: 'REVERSE_CHARGE', documents: 1 },
      { reason: 'EXEMPT_PURCHASE', documents: 1 },
    ],
    notCounted: { drafts: 1, cancelled: 1 },
  },
  companyLacks: [
    { code: 'COMPANY_NO_UEN' },
    { code: 'COMPANY_NO_POSTAL_CODE' },
  ],
  ...listed([
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0011',
      '2026-02-09',
      'Harbour Supplies (sample)',
      [inLack('SUPPLIER_NO_GST_NUMBER')]
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0012',
      '2026-02-24',
      'Harbour Supplies (sample)',
      [inLack('SUPPLIER_NO_GST_NUMBER')]
    ),
    IN_UNCODED_PURCHASE,
    inDoc(
      'SalesInvoice',
      'SINV-2026-0034',
      '2026-03-12',
      'Sample Lantern Trading Pte. Ltd.',
      [inLack('PARTY_NO_POSTAL_CODE', { fixed: true })]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0036',
      '2026-03-18',
      'Tan Bakery (sample)',
      [
        inLack('PARTY_NO_ADDRESS_LINE', { fixed: true }),
        inLack('LINE_NO_ITEM_NAME', { lines: [2] }),
      ]
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0019',
      '2026-04-02',
      'Sample Kopi Supplies LLP',
      [inLack('PARTY_NO_COUNTRY', { fixed: true })]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0040',
      '2026-04-15',
      'Tan Bakery (sample)',
      [inLack('LINE_NO_GST_CODE', { lines: [1, 3] })],
      { isReturn: true }
    ),
  ]),
};

/** Not ready: only the company lacks (no UEN, no address); nine wait on it. */
export const IN_COMPANY_ONLY: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 9, waitingOnCompany: 9 },
  companyLacks: [{ code: 'COMPANY_NO_UEN' }, { code: 'COMPANY_NO_ADDRESS' }],
  ...listed([]),
};

/**
 * Not ready: only documents. A sale in another currency with no rate, to
 * correct; a purchase whose supplier has no address now and one with no
 * GST registration number, both picked up once added; one uncoded.
 */
export const IN_DOCUMENTS_ONLY: GstF5InvoiceNow = {
  ready: false,
  counts: {
    ...NO_COUNTS,
    inScope: 14,
    ready: 11,
    withLacks: 3,
    uncoded: 1,
    outOfScope: 1,
    outOfScopeByReason: [{ reason: 'NON_REGISTERED_SUPPLIER', documents: 1 }],
  },
  companyLacks: [],
  ...listed([
    inDoc(
      'SalesInvoice',
      'SINV-2026-0029',
      '2026-02-16',
      'Sample Overseas Buyer Ltd.',
      [inLack('DOCUMENT_NO_EXCHANGE_RATE')]
    ),
    IN_UNCODED_PURCHASE,
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0014',
      '2026-03-10',
      'Sample Kopi Supplies LLP',
      [inLack('PARTY_NO_ADDRESS')]
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0016',
      '2026-03-25',
      'Harbour Supplies (sample)',
      [inLack('SUPPLIER_NO_GST_NUMBER')]
    ),
  ]),
};

/** Ready: the fourteen in scope have the data Pacioli checks. */
export const IN_READY: GstF5InvoiceNow = {
  ready: true,
  counts: {
    ...NO_COUNTS,
    inScope: 14,
    ready: 14,
    outOfScope: 1,
    outOfScopeByReason: [{ reason: 'OUT_OF_SCOPE_SUPPLY', documents: 1 }],
  },
  companyLacks: [],
  ...listed([]),
};

/** Nothing in scope: two out of scope only. */
export const IN_NONE: GstF5InvoiceNow = {
  ready: true,
  counts: {
    ...NO_COUNTS,
    outOfScope: 2,
    outOfScopeByReason: [
      { reason: 'OUT_OF_SCOPE_SUPPLY', documents: 1 },
      { reason: 'IMPORT_PERMIT', documents: 1 },
    ],
  },
  companyLacks: [],
  ...listed([]),
};

/** Only uncoded: five ready, one whose scope isn't known (GST_F5_QUARTER's). */
export const IN_UNCODED_ONLY: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 5, ready: 5, uncoded: 1 },
  companyLacks: [],
  ...listed([IN_UNCODED_PURCHASE]),
};

const day = (n: number) =>
  `2026-${String(2 + Math.floor(n / 28)).padStart(2, '0')}-${String(
    1 + (n % 28)
  ).padStart(2, '0')}`;
/**
 * A large quarter: 230 documents with lacks, the view listing 200 of them:
 * 14 to correct (no item name), one customer's 3 sales to check (one row,
 * Issue 120 sweep-3a2), 183 purchases from
 * suppliers with no GST registration number.
 */
export const IN_MANY: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 260, ready: 30, withLacks: 230 },
  companyLacks: [],
  documents: Array.from({ length: 200 }, (_, i) =>
    i < 14
      ? inDoc(
          'SalesInvoice',
          `SINV-2026-${String(100 + i).padStart(4, '0')}`,
          day(i),
          'Tan Bakery (sample)',
          [inLack('LINE_NO_ITEM_NAME', { lines: [1, 2, 4] })]
        )
      : i < 17
      ? inDoc(
          'SalesInvoice',
          `SINV-2026-${String(100 + i).padStart(4, '0')}`,
          day(i),
          'Sample Lantern Trading Pte. Ltd.',
          [inLack('PARTY_NO_ADDRESS', { fixed: true })]
        )
      : inDoc(
          'PurchaseInvoice',
          `PINV-2026-${String(100 + i).padStart(4, '0')}`,
          day(i % 80),
          'Harbour Supplies (sample)',
          [inLack('SUPPLIER_NO_GST_NUMBER')]
        )
  ),
  documentsListed: 200,
  documentsToList: 230,
};

/**
 * Issue 120 sweep-3a2 (Product/UX S4-3): "Check the customer" at its edges,
 * synthetic names only. Thirteen customers (so "Show all 13 customers");
 * Sample Retail Buyer A's credit note between its sales, not last; Sample
 * Events Customer Pte. Ltd.'s nine documents, a row long enough to wrap,
 * with a credit note among them; eleven customers with one sale each.
 */
export const IN_CUSTOMERS: GstF5InvoiceNow = (() => {
  const sale = (n: number, d: number, party: string, isReturn = false) =>
    inDoc(
      'SalesInvoice',
      `SINV-2026-${String(n).padStart(4, '0')}`,
      day(d),
      party,
      [inLack('PARTY_NO_ADDRESS', { fixed: true })],
      { isReturn }
    );
  const A = 'Sample Retail Buyer A';
  const EVENTS = 'Sample Events Customer Pte. Ltd.';
  const documents = [
    sale(301, 1, A),
    sale(302, 2, EVENTS),
    sale(304, 5, A, true),
    sale(305, 6, EVENTS),
    sale(308, 11, A),
    sale(309, 12, EVENTS),
    sale(312, 19, A),
    sale(313, 20, EVENTS),
    sale(315, 23, EVENTS, true),
    sale(318, 29, EVENTS),
    sale(321, 36, EVENTS),
    sale(324, 43, EVENTS),
    sale(327, 50, EVENTS),
    ...Array.from({ length: 11 }, (_, i) =>
      sale(330 + i, 59 + i, `Sample Retail Buyer ${'CDEFGHIJKLM'[i]}`)
    ),
  ];
  return {
    ready: false,
    counts: {
      ...NO_COUNTS,
      inScope: 40,
      ready: 16,
      withLacks: documents.length,
    },
    companyLacks: [],
    ...listed(documents),
  };
})();

/**
 * Issue 120 in1c: not ready, each of in2a's stored fields lacking. The
 * company has no Peppol ID (Your company); a sale posted without its
 * customer's UEN (Check the customer); a purchase posted without its
 * supplier's and a sale with no UUID (Need a correction); a purchase whose
 * line's unit has no code (Need details added); an older sale missing its
 * customer's address as posted too (Check the customer, with the owner's
 * line); an older sale whose UEN only the owner confirms (Confirm older
 * UENs, Product/UX's as-built S3-1).
 */
export const IN_STORED: GstF5InvoiceNow = {
  ready: false,
  counts: {
    ...NO_COUNTS,
    inScope: 12,
    ready: 0,
    withLacks: 6,
    waitingOnCompany: 6,
  },
  companyLacks: [{ code: 'COMPANY_NO_PEPPOL_ID' }],
  ...listed([
    inDoc(
      'SalesInvoice',
      'SINV-2026-0411',
      '2026-02-04',
      'Sample Design Studio Pte. Ltd.',
      [inLack('PARTY_NO_LEGAL_ID', { fixed: true })]
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0412',
      '2026-02-06',
      'Sample Stationery Supplier LLP',
      [inLack('PARTY_NO_LEGAL_ID', { fixed: true })]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0413',
      '2026-02-09',
      'Sample Customer Pte. Ltd.',
      [inLack('DOCUMENT_NO_UUID', { fixed: true })]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0414',
      '2026-02-11',
      'Sample Older Customer Pte. Ltd.',
      [inLack('PARTY_LEGAL_ID_NOT_CONFIRMED')]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0415',
      '2026-02-13',
      'Sample Walk-in Buyer',
      [
        inLack('PARTY_NO_ADDRESS', { fixed: true }),
        inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'),
      ]
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0416',
      '2026-02-16',
      'Sample Timber Supplier Pte. Ltd.',
      [inLack('LINE_NO_UNIT_CODE', { lines: [2] })]
    ),
  ]),
};

/**
 * Issue 120 in1c (Product/UX's as-built S3-1 and S4-2): after the upgrade,
 * 20 older documents from 5 parties (three customers, two suppliers), each
 * lacking only the owner's confirmation of its UEN: "Confirm older UENs",
 * five rows, the owner's line once.
 */
const IN_OLDER_PARTIES: ['SalesInvoice' | 'PurchaseInvoice', string, number][] =
  [
    ['SalesInvoice', 'Sample Harbour Traders Pte. Ltd.', 6],
    ['SalesInvoice', 'Sample Bayfront Catering LLP', 5],
    ['SalesInvoice', 'Sample Orchard Florist', 3],
    ['PurchaseInvoice', 'Sample Marina Logistics Pte. Ltd.', 4],
    ['PurchaseInvoice', 'Sample Tampines Printers', 2],
  ];
const IN_OLDER_DOCS: GstF5InvoiceNowDocument[] = IN_OLDER_PARTIES.flatMap(
  ([schemaName, party, n], p) =>
    Array.from({ length: n }, (_, i) =>
      inDoc(
        schemaName,
        `${schemaName === 'SalesInvoice' ? 'SINV' : 'PINV'}-2026-05${p}${i}`,
        `2026-01-${String(5 + i * 4 + p).padStart(2, '0')}`,
        party,
        [inLack('PARTY_LEGAL_ID_NOT_CONFIRMED')]
      )
    )
);
export const IN_OLDER_CONFIRM: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 26, ready: 6, withLacks: 20 },
  companyLacks: [],
  ...listed(IN_OLDER_DOCS),
};
/**
 * Sweep 5 (Product/UX's gallery S4 on L25): the same, and a debit note
 * from one of the suppliers, posted before Pacioli kept the UEN too: its
 * party row in "Confirm older UENs" lists it with the "(debit note)" mark.
 */
export const IN_OLDER_DEBIT_NOTE: GstF5InvoiceNow = {
  ...IN_OLDER_CONFIRM,
  counts: { ...IN_OLDER_CONFIRM.counts, inScope: 27, withLacks: 21 },
  ...listed([
    ...IN_OLDER_DOCS,
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0599',
      '2026-01-28',
      'Sample Tampines Printers',
      [inLack('PARTY_LEGAL_ID_NOT_CONFIRMED')],
      { isReturn: true }
    ),
  ]),
};
/**
 * The same, and one purchase from a supplier with no GST registration
 * number: "Need details added" (the agent's line, one row) above "Confirm
 * older UENs" (the owner's), each document in one group.
 */
export const IN_OLDER_MIXED: GstF5InvoiceNow = {
  ...IN_OLDER_CONFIRM,
  counts: { ...IN_OLDER_CONFIRM.counts, inScope: 27, withLacks: 21 },
  ...listed([
    ...IN_OLDER_DOCS,
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0590',
      '2026-01-20',
      'Sample Unregistered Joinery',
      [inLack('SUPPLIER_NO_GST_NUMBER')]
    ),
  ]),
};

/**
 * Issue 120 in1c (Product/UX's re-check, S4-2): more than ten parties
 * waiting only on the owner's confirmation, so "Show all" shows: twelve
 * parties, one of them both a customer and a supplier (two rows), a sale
 * that is a credit note, a party with a long name; thirteen rows, mixed.
 */
const IN_OLDER_MANY_PARTIES: [
  'SalesInvoice' | 'PurchaseInvoice',
  string,
  number
][] = [
  ['SalesInvoice', 'Sample Harbour Traders Pte. Ltd.', 2],
  ['SalesInvoice', 'Sample Two-Way Trading Pte. Ltd.', 2],
  ['PurchaseInvoice', 'Sample Marina Logistics Pte. Ltd.', 2],
  ['SalesInvoice', 'Sample Kallang Bakery', 3],
  [
    'SalesInvoice',
    'Sample Northern Precision Engineering and Industrial Supplies Holdings Pte. Ltd.',
    1,
  ],
  ['SalesInvoice', 'Sample Bayfront Catering LLP', 1],
  ['PurchaseInvoice', 'Sample Two-Way Trading Pte. Ltd.', 1],
  ['SalesInvoice', 'Sample Jurong Hardware Pte. Ltd.', 2],
  ['SalesInvoice', 'Sample Clementi Tuition Centre', 1],
  ['SalesInvoice', 'Sample Bedok Optical', 2],
  ['SalesInvoice', 'Sample Serangoon Pet Supplies', 1],
  ['SalesInvoice', 'Sample Tiong Bahru Cafe', 1],
  ['SalesInvoice', 'Sample Orchard Florist', 3],
];
const IN_OLDER_MANY_DOCS: GstF5InvoiceNowDocument[] =
  IN_OLDER_MANY_PARTIES.flatMap(([schemaName, party, n], p) =>
    Array.from({ length: n }, (_, i) =>
      inDoc(
        schemaName,
        `${schemaName === 'SalesInvoice' ? 'SINV' : 'PINV'}-2026-06${String(
          p
        ).padStart(2, '0')}${i}`,
        `2026-01-${String(2 + p * 2 + i).padStart(2, '0')}`,
        party,
        [inLack('PARTY_LEGAL_ID_NOT_CONFIRMED')],
        // The Kallang Bakery's last: a credit note.
        { isReturn: p === 3 && i === n - 1 }
      )
    )
  );
export const IN_OLDER_MANY: GstF5InvoiceNow = {
  ready: false,
  counts: {
    ...NO_COUNTS,
    inScope: IN_OLDER_MANY_DOCS.length + 4,
    ready: 4,
    withLacks: IN_OLDER_MANY_DOCS.length,
  },
  companyLacks: [],
  ...listed(IN_OLDER_MANY_DOCS),
};
/** The same parties' sales only: eleven customers, "Show all 11 customers". */
export const IN_OLDER_MANY_CUSTOMERS: GstF5InvoiceNow = (() => {
  const documents = IN_OLDER_MANY_DOCS.filter((d) => d.side === 'sales');
  return {
    ...IN_OLDER_MANY,
    counts: {
      ...IN_OLDER_MANY.counts,
      inScope: documents.length + 4,
      withLacks: documents.length,
    },
    ...listed(documents),
  };
})();

/**
 * Issue 120 L20 (readiness alignment): what the file's preparation refuses,
 * said by readiness too: a Peppol ID not in IMDA's form; a line posted at
 * another GST rate (to correct); customer-accounting sales and a credit
 * note posted without the customer's GST registration number (L30: with an
 * identity stored, to correct, beside the rate; beside an older UEN, a
 * detail with its own line, no link; nothing the agent can add); older UENs
 * the owner confirms, linked to the party's confirm page for the owner,
 * from a "Check the customer" row, a "Need details added" row and each
 * "Confirm older UENs" row, party names that need encoding in the link (a
 * space, "&").
 */
export const IN_ALIGNED: GstF5InvoiceNow = {
  ready: false,
  counts: {
    ...NO_COUNTS,
    inScope: 9,
    ready: 0,
    withLacks: 7,
    waitingOnCompany: 2,
  },
  companyLacks: [{ code: 'COMPANY_PEPPOL_ID_FORM' }],
  ...listed([
    inDoc(
      'SalesInvoice',
      'SINV-2026-0701',
      '2026-03-02',
      'Sample Builder Pte. Ltd.',
      [inLack('LINE_RATE_MISMATCH', { lines: [2], fixed: true })]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0702',
      '2026-03-03',
      'Sample Contractor & Sons',
      [inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true })]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0703',
      '2026-03-05',
      'Sample Contractor & Sons',
      [inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true })],
      { isReturn: true }
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0704',
      '2026-03-06',
      'Sample Older Builder & Co',
      [
        inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'),
        inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true }),
      ]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0705',
      '2026-03-09',
      'Sample Walk-in Buyer',
      [
        inLack('PARTY_NO_ADDRESS', { fixed: true }),
        inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'),
      ]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0706',
      '2026-03-10',
      'Sample Older Customer Pte. Ltd.',
      [inLack('PARTY_LEGAL_ID_NOT_CONFIRMED')]
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0707',
      '2026-03-12',
      'Sample Supplier & Partners LLP',
      [inLack('PARTY_LEGAL_ID_NOT_CONFIRMED')]
    ),
  ]),
};

/**
 * Issue 120 L30 (Product/UX's S4 on B2): "Check the customer" with the
 * number's own line, which no other state shows: IN_ALIGNED with one more
 * sale, under customer accounting, to a business customer of its own (L43,
 * S4-8: a walk-in buyer makes no such sale, so its row stands apart from
 * the walk-in buyer's), posted without the customer's address, waiting on
 * its older UEN and without the customer's GST registration number, which
 * the owner confirms with the UEN (the number's line, then the owner's
 * line).
 */
export const IN_ALIGNED_CUSTOMER_NUMBER: GstF5InvoiceNow = {
  ...IN_ALIGNED,
  counts: {
    ...IN_ALIGNED.counts,
    inScope: IN_ALIGNED.counts.inScope + 1,
    withLacks: IN_ALIGNED.counts.withLacks + 1,
  },
  ...listed([
    ...IN_ALIGNED.documents,
    inDoc(
      'SalesInvoice',
      'SINV-2026-0708',
      '2026-03-13',
      'Sample Fit-out Builder Pte. Ltd.',
      [
        inLack('PARTY_NO_ADDRESS', { fixed: true }),
        inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'),
        inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true }),
      ]
    ),
  ]),
};

/**
 * Issue 120 L24: October to December 2025, a quarter starting before 1
 * November 2025: the view's `readFrom` says the check read it from that
 * day (October's documents are outside InvoiceNow, though the boxes count
 * them). A November sale posted without its customer's address, to check;
 * a December purchase from a supplier with no GST registration number.
 */
export const IN_READ_FROM: GstF5InvoiceNow & { readFrom: string } = {
  readFrom: '2025-11-01',
  ready: false,
  counts: { ...NO_COUNTS, inScope: 6, ready: 4, withLacks: 2 },
  companyLacks: [],
  ...listed([
    inDoc(
      'SalesInvoice',
      'SINV-2025-0311',
      '2025-11-03',
      'Sample Harbour Café',
      [inLack('PARTY_NO_ADDRESS', { fixed: true })]
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2025-0412',
      '2025-12-08',
      'Sample Kopi Supplies LLP',
      [inLack('SUPPLIER_NO_GST_NUMBER')]
    ),
  ]),
};

/**
 * Issue 120 L25: to correct, an invoice posted at another GST rate (its
 * line asks the accountant), a credit note posted at another rate (the
 * fact only; its note's own line asks), an invoice with a negative line,
 * which lacks nothing, so the group's line opens "Already posted", and
 * (since L30) a credit note posted without its customer's GST number;
 * details, a debit note from a supplier with no GST registration number.
 * Each note is marked beside its number.
 */
export const IN_NOTES_MARKED: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 12, ready: 7, withLacks: 5 },
  companyLacks: [],
  ...listed([
    inDoc(
      'SalesInvoice',
      'SINV-2026-0801',
      '2026-03-02',
      'Sample Builder Pte. Ltd.',
      [inLack('LINE_RATE_MISMATCH', { lines: [2], fixed: true })]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0802',
      '2026-03-04',
      'Sample Builder Pte. Ltd.',
      [inLack('LINE_RATE_MISMATCH', { lines: [1], fixed: true })],
      { isReturn: true }
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0803',
      '2026-03-05',
      'Sample Kopi Corner',
      [inLack('LINE_NEGATIVE_ON_INVOICE', { lines: [3] })]
    ),
    inDoc(
      'SalesInvoice',
      'SINV-2026-0804',
      '2026-03-06',
      'Sample Contractor & Sons',
      [inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true })],
      { isReturn: true }
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0805',
      '2026-03-09',
      'Harbour Supplies (sample)',
      [inLack('SUPPLIER_NO_GST_NUMBER')],
      { isReturn: true }
    ),
  ]),
};

/** A return in a period ending before 1 November 2025: no invoiceNow. */
export const GST_F5_BEFORE_INVOICENOW: GstF5Return = {
  ...GST_F5_CLAIMABLE,
  period: { fromDate: '2025-08-01', toDate: '2025-10-31', ended: true },
};

/* ------------------------------------------------------------------ */
/* Issue 120, reversed invoices: notes that credit an invoice in full    */
/* ------------------------------------------------------------------ */

/** Cents from "12000.00", and back, for the samples' credits. */
const cents = (s: string) => Math.round(Number(s) * 100);
const decimal = (c: number) => (c / 100).toFixed(2);
/**
 * An invoice's credits as the view gives them: its notes (name, date,
 * grand total) by date then name, in the invoice's currency.
 */
function inCredits(
  currency: string,
  total: string,
  notes: [string, string, string][]
): NonNullable<GstF5InvoiceNowDocument['credits']> {
  const credited = notes.reduce((n, [, , a]) => n + cents(a), 0);
  const left = Math.max(0, cents(total) - credited);
  return {
    notes: notes
      .map(([name, date, grandTotal]) => ({ name, date, grandTotal }))
      .sort((a, b) =>
        a.date === b.date
          ? a.name < b.name
            ? -1
            : 1
          : a.date < b.date
          ? -1
          : 1
      ),
    currency,
    total,
    credited: decimal(credited),
    left: decimal(left),
    full: left === 0,
  };
}
/** A sale posted without its customer's GST number, reversed in full. */
const reversedSale = (
  name: string,
  date: string,
  notes: [string, string, string][],
  total = '12000.00'
) =>
  inDoc(
    'SalesInvoice',
    name,
    date,
    'Sample Older Builder & Co',
    [inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true })],
    { credits: inCredits('SGD', total, notes), reversed: true }
  );
const IN_REVERSED_0701 = reversedSale('SINV-2026-0701', '2026-03-02', [
  ['CN-2026-0012', '2026-03-20', '12000.00'],
]);
const IN_REVERSED_0702 = reversedSale('SINV-2026-0702', '2026-03-03', [
  ['CN-2026-0014', '2026-03-21', '4000.00'],
  ['CN-2026-0013', '2026-03-21', '8000.00'],
]);
/** Two rows still to correct: a sale with no item name, a purchase's country. */
const IN_STILL_TO_CORRECT = [
  inDoc('SalesInvoice', 'SINV-2026-0036', '2026-03-18', 'Tan Bakery (sample)', [
    inLack('LINE_NO_ITEM_NAME', { lines: [2] }),
  ]),
  inDoc(
    'PurchaseInvoice',
    'PINV-2026-0019',
    '2026-04-02',
    'Sample Kopi Supplies LLP',
    [inLack('PARTY_NO_COUNTRY', { fixed: true })]
  ),
];

/**
 * Not ready (state 1): one sale reversed by its credit note, in no group;
 * two rows still in "Need a correction". The status line counts the two.
 */
export const IN_REVERSED_ONE: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 14, ready: 11, withLacks: 3, reversed: 1 },
  companyLacks: [],
  ...listed([IN_REVERSED_0701, ...IN_STILL_TO_CORRECT]),
};

/**
 * Not ready (state 2): two reversed sales, one by one credit note and one
 * by two, beside one row still to correct.
 */
export const IN_REVERSED_TWO_NOTES: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 14, ready: 11, withLacks: 3, reversed: 2 },
  companyLacks: [],
  ...listed([IN_REVERSED_0701, IN_REVERSED_0702, IN_STILL_TO_CORRECT[0]]),
};

/**
 * Not ready (state 3): credited in part, so still to correct and counted,
 * each with what isn't credited yet: a sale by one credit note, a purchase
 * in US dollars by two debit notes.
 */
export const IN_REVERSED_PARTIAL: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 14, ready: 12, withLacks: 2, reversed: 0 },
  companyLacks: [],
  ...listed([
    inDoc(
      'SalesInvoice',
      'SINV-2026-0704',
      '2026-03-06',
      'Sample Older Builder & Co',
      [inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true })],
      {
        credits: inCredits('SGD', '12000.00', [
          ['CN-2026-0012', '2026-03-20', '6000.00'],
        ]),
      }
    ),
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0031',
      '2026-03-12',
      'Sample Overseas Parts Inc.',
      [inLack('PARTY_NO_COUNTRY', { fixed: true })],
      {
        credits: inCredits('USD', '4500.00', [
          ['DN-2026-0003', '2026-03-25', '1000.00'],
          ['DN-2026-0004', '2026-04-01', '500.00'],
        ]),
      }
    ),
  ]),
};

/**
 * Ready, except (state 4): the only documents with lacks are two reversed
 * sales, so the period is ready and the status line names them; the
 * section holds only its title, lead and tail.
 */
export const IN_READY_REVERSED: GstF5InvoiceNow = {
  ready: true,
  counts: {
    ...NO_COUNTS,
    inScope: 12,
    ready: 10,
    withLacks: 2,
    reversed: 2,
    outOfScope: 1,
    outOfScopeByReason: [{ reason: 'OUT_OF_SCOPE_SUPPLY', documents: 1 }],
  },
  companyLacks: [],
  ...listed([IN_REVERSED_0701, IN_REVERSED_0702]),
};

/**
 * Ready, every in-scope document reversed: the two reversed sales are the
 * whole scope, so the status line says they are all reversed, with no
 * claim that any has the data; the section holds only its tail.
 */
export const IN_ALL_REVERSED: GstF5InvoiceNow = {
  ready: true,
  counts: { ...NO_COUNTS, inScope: 2, ready: 0, withLacks: 2, reversed: 2 },
  companyLacks: [],
  ...listed([IN_REVERSED_0701, IN_REVERSED_0702]),
};

/**
 * Not ready (state 5): a purchase posted without its supplier's country,
 * reversed by its debit note, beside a sale still to correct.
 */
export const IN_REVERSED_PURCHASE: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 9, ready: 7, withLacks: 2, reversed: 1 },
  companyLacks: [],
  ...listed([
    inDoc(
      'PurchaseInvoice',
      'PINV-2026-0705',
      '2026-03-10',
      'Sample Kopi Supplies LLP',
      [inLack('PARTY_NO_COUNTRY', { fixed: true })],
      {
        credits: inCredits('SGD', '2450.00', [
          ['DN-2026-0021', '2026-03-28', '2450.00'],
        ]),
        reversed: true,
      }
    ),
    IN_STILL_TO_CORRECT[0],
  ]),
};

/** A note number longer than a line at 390 px. */
const LONG_NOTE = 'CN-2026-SAMPLE-HARBOURFRONT-WHOLESALE-000017';
/**
 * Not ready (state 7, for vi and pl at 390 px): a sale reversed by three
 * credit notes, the last with a long number, beside one row to correct.
 */
export const IN_REVERSED_LONG: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 14, ready: 12, withLacks: 2, reversed: 1 },
  companyLacks: [],
  ...listed([
    reversedSale('SINV-2026-0706', '2026-03-04', [
      ['CN-2026-0015', '2026-03-22', '3000.00'],
      ['CN-2026-0016', '2026-03-23', '4000.00'],
      [LONG_NOTE, '2026-03-24', '5000.00'],
    ]),
    IN_STILL_TO_CORRECT[0],
  ]),
};

/**
 * Ready, except (state 8): a sale reversed by its credit note, which was
 * itself posted without the customer's GST number. The note leaves with
 * it: both in the tail, the note's own lack named, the count 2.
 */
export const IN_REVERSED_LEAVING: GstF5InvoiceNow = {
  ready: true,
  counts: { ...NO_COUNTS, inScope: 8, ready: 6, withLacks: 2, reversed: 2 },
  companyLacks: [],
  ...listed([
    reversedSale(
      'SINV-2026-0707',
      '2026-03-05',
      [['CN-2026-0018', '2026-03-19', '5200.00']],
      '5200.00'
    ),
    inDoc(
      'SalesInvoice',
      'CN-2026-0018',
      '2026-03-19',
      'Sample Older Builder & Co',
      [inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true })],
      { isReturn: true, reverses: 'SINV-2026-0707', reversed: true }
    ),
  ]),
};

/**
 * Not ready: twelve reversed sales, so the tail's list shows ten, then
 * Show all, beside one row to correct.
 */
export const IN_REVERSED_MANY: GstF5InvoiceNow = (() => {
  const docs = Array.from({ length: 12 }, (_, i) =>
    reversedSale(
      `SINV-2026-07${String(10 + i)}`,
      `2026-03-${String(2 + i).padStart(2, '0')}`,
      [[`CN-2026-00${String(30 + i)}`, '2026-04-10', '12000.00']]
    )
  );
  return {
    ready: false,
    counts: {
      ...NO_COUNTS,
      inScope: 30,
      ready: 17,
      withLacks: 13,
      reversed: 12,
    },
    companyLacks: [],
    ...listed([...docs, IN_STILL_TO_CORRECT[0]]),
  };
})();

/**
 * Not ready: three reversed sales counted, none among the documents the
 * view listed (its limit cut them off), beside the two rows still to
 * correct: the tail's count line ends in "." with no list under it, and
 * the line before the tail says more documents aren't listed.
 */
export const IN_REVERSED_UNLISTED: GstF5InvoiceNow = {
  ready: false,
  counts: { ...NO_COUNTS, inScope: 14, ready: 9, withLacks: 5, reversed: 3 },
  companyLacks: [],
  documents: IN_STILL_TO_CORRECT,
  documentsListed: IN_STILL_TO_CORRECT.length,
  documentsToList: IN_STILL_TO_CORRECT.length + 3,
};

/**
 * Issue 120 (Product/UX, the partial line by party): "Check the customer",
 * a customer's sales posted without its address, two credited in part
 * (one by a credit note, one by two; listed out of date order, drawn by
 * date) and the credit note itself, posted without the address too; and
 * another customer's sale, not credited. The customer's row gets one
 * muted line per partly credited invoice after its reason, its name
 * first, before the accountant's line; the other row gets none.
 */
export const IN_CUSTOMERS_CREDITED: GstF5InvoiceNow = (() => {
  const sale = (
    name: string,
    date: string,
    party: string,
    more: Partial<GstF5InvoiceNowDocument> = {}
  ) =>
    inDoc(
      'SalesInvoice',
      name,
      date,
      party,
      [inLack('PARTY_NO_ADDRESS', { fixed: true })],
      more
    );
  const A = 'Sample Retail Buyer A';
  const documents = [
    sale('SINV-2026-0037', '2026-03-09', A, {
      credits: inCredits('SGD', '12000.00', [
        ['CN-2026-0020', '2026-03-21', '1500.00'],
        ['CN-2026-0021', '2026-03-22', '2500.00'],
      ]),
    }),
    sale('SINV-2026-0034', '2026-03-06', A, {
      credits: inCredits('SGD', '12000.00', [
        ['CN-2026-0012', '2026-03-20', '6000.00'],
      ]),
    }),
    sale('SINV-2026-0035', '2026-03-07', A),
    sale('SINV-2026-0036', '2026-03-08', 'Sample Events Customer Pte. Ltd.'),
    sale('CN-2026-0012', '2026-03-20', A, { isReturn: true }),
  ];
  return {
    ready: false,
    counts: {
      ...NO_COUNTS,
      inScope: 20,
      ready: 15,
      withLacks: documents.length,
    },
    companyLacks: [],
    ...listed(documents),
  };
})();

/**
 * Issue 120 (L43, S4-7): the same, SINV-2026-0034 (credited in part) also
 * posted without the customer's GST registration number and waiting on
 * its older UEN, so the customer's row has every line: the reason, the
 * two partial lines, the accountant's line (the credit note in the row),
 * the number line and the owner's line, ending on "Confirm the UEN".
 */
export const IN_CUSTOMERS_CREDITED_CONFIRM: GstF5InvoiceNow = {
  ...IN_CUSTOMERS_CREDITED,
  documents: IN_CUSTOMERS_CREDITED.documents.map((d) =>
    d.name === 'SINV-2026-0034'
      ? {
          ...d,
          lacks: [
            ...d.lacks,
            inLack('CUSTOMER_GST_NUMBER_NOT_SIGNED', { fixed: true }),
            inLack('PARTY_LEGAL_ID_NOT_CONFIRMED'),
          ],
        }
      : d
  ),
};
