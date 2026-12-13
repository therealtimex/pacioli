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
 */
import type { GstF5Box, GstF5Issue, GstF5Return } from '../../src/lib/gstF5';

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

/** Every other issue the page words: loyalty points, Box 13 negative, an account missing. */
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
