/**
 * #120 SG7: get_gst_f5_return, Singapore's GST F5 return as a preview
 * (agent-tools/tools/sgGstF5.ts), on a synthetic Singapore company on its
 * own chart, for 2026-Q2.
 *
 * Sales:
 * - SR 1000 (GST 90, ten at 100) and SR 33.33 (GST 3.00); ZR 500; ES33 200
 *   and ESN33 100.50 on one invoice; OS 70;
 * - SR 50 and a line of 20 with no GST code on one invoice;
 * - 10 on the owner's own 0% template with a name that isn't an IRAS code;
 * - a credit note against the SR 1000 sale, one returned: SR −100 (GST −9),
 *   dated in June.
 * Purchases: TX 600 (GST 54); ZP 300; EP 40, OP 30 and NR 20 on one invoice.
 * Left out of the boxes: an SR 400 sale submitted then cancelled; an SR 800
 * sale dated 2026-07-01; a draft sale of SR 777 and a line of 5 with no GST
 * code (the line listed, as a draft's).
 * Journal entries: Dr the bank 12.34 / Cr GST-Output 12.34, with a remark
 * (in Box 6, named in the tie, labelled by its number and remark);
 * Dr GST-Output 50 / Cr the bank 50 (a payment to IRAS: a settlement, left
 * out of Box 6 and listed).
 *
 * Expected, whole dollars with the cents dropped (IRAS: "omit the cents"):
 * Box 1 983 (983.33), 2 500, 3 300 (300.50), 4 1783 (983 + 500 + 300),
 * 5 900, 6 100.84 (the SR GST 88.50 and the 12.34 entry), 7 54.00,
 * 8 46.84 (payable), 9 0, 13 1883 (1883.83), 17 "no". All 21 rows, 10 to
 * 12, 14 to 16 and 18 to 21 not from the books.
 *
 * 2026-10, on its own: discounts. An SR 1000 sale with an invoice-level
 * discount of 100 before tax, and a TX 200 purchase with a discount of 20
 * after tax (each INVOICE_DISCOUNT_GST); an SR 500 sale with a 10% line
 * discount before tax (its base is 450: no issue).
 * 2026-11, on its own: a journal entry taking 100.75 off Sales Income
 * (Box 13 −100, the cents dropped toward zero).
 * 2026-09, on its own: loyalty points. An SR 1000 sale earns them; an SR
 * 200 sale redeems 50, worth 50.00 (INVOICE_LOYALTY_GST; the boxes as
 * charged: points stay payment in Singapore, lead's L-1 amended).
 * 2027-02: #122's row 1, an invoice discount of 100 on 1,000: Box 1 900,
 * Box 6 81.00, no issue.
 * 2026-08 is claimable (Box 8 −15.00), 2024-01 nil.
 * 2027-03, SG9a: an SRLVG sale of 100 (GST 9) and an SR sale of 200;
 * SRCA-S sales of 12,000 to a registered customer, 8,000 to one with no
 * GST registration number, and 10,000 beside an SR line of 50 to the
 * registered one; a credit note of −2,000 on the 12,000; an ME purchase of
 * 5,000.50. Box 1 28350, Box 6 31.50 (SRLVG's 9.00 and SR's 22.50, none for
 * SRCA-S), Boxes 5 and 9 5000, Box 17 yes, the tie with SRLVG; both
 * warnings on the 8,000 sale, the threshold one on the 10,000, none on
 * the 12,000 or its credit note.
 * SG9b: byCode lists TXCA and TXRC-TS on purchases (none here), and the
 * tie names TXCA, which setup made, not TXRC-TS, which the company hasn't
 * (Product/UX S4-1 A): GST-Output's codes SR, SRLVG, TXCA, GST-Input's TX,
 * TXCA (testSgTwoSided120 posts them).
 *
 * Also: `registered` false with a blank GST number (the boxes the same);
 * `ended` against the company's today (given, through gstF5ReturnOf).
 * The view gst-f5 answers the same as the tool.
 * #120 L23: the view's InvoiceNow section for 2025-Q4 reads from 1
 * November 2025 (two October sales neither listed nor counted, two
 * November ones listed); the return itself counts all four. #120 L24: the
 * section carries the check's `readFrom` then (never its `readFromText`),
 * and none for a period starting on 1 November.
 *
 * All names, numbers and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import { offeredCountries } from 'server/companySetup';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError, httpStatusFor } from '../errors';
import { invokeAgentTool } from '../invoke';
import { AGENT_TOOLS } from '../registry';
import { GST_F5_PREVIEW_NOTE, gstF5ReturnOf } from '../tools/sgGstF5';
import { handleViewRequest } from '../viewHttp';
import { submitAsBeforeGstn } from './sgBeforeGstn';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SG_CHART = 'Singapore - Chart of Accounts';
const fyo: Fyo = getTestFyo();
const who = { agentId: 'sg-gst-f5-120', reason: 'SG7 test (synthetic)' };
let seq = 0;
const k = (s: string) => `sg-gst-f5-120-${s}-${++seq}`;

const CUSTOMER = 'Sample Customer Pte. Ltd.';
const SUPPLIER = 'Sample Supplier Pte. Ltd.';
const ITEM = 'Sample Consulting (synthetic)';
const BANK = 'Sample Bank';
const OWN_ZERO = 'Zero (owner’s own, synthetic)';
/** A made-up number in the GST registration number's shape. */
const GST_NO = 'M91234567X';

const names: Record<string, string> = {};

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

const f5 = async (input: Record<string, unknown>, on: Fyo = fyo) =>
  (await invokeAgentTool(on, 'get_gst_f5_return', input)).result as Any;

async function refusal(input: Record<string, unknown>) {
  try {
    await f5(input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error('get_gst_f5_return unexpectedly answered');
}

/** A line: [rate, code, quantity, the line's other fields]. */
type Line = [number, string, number?, Record<string, unknown>?];

async function invoice(
  kind: 'sales' | 'purchase',
  date: string,
  lines: Line[],
  fields: Record<string, unknown> = {},
  draft = false
): Promise<Invoice> {
  const sales = kind === 'sales';
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party: sales ? CUSTOMER : SUPPLIER,
      date: parseCalendarDate(date),
      items: lines.map(([rate, tax, quantity, more]) => ({
        item: ITEM,
        rate: fyo.pesa(rate),
        quantity: quantity ?? 1,
        tax,
        ...more,
      })),
    } as DocValueMap
  ) as Invoice;
  for (const [field, value] of Object.entries(fields))
    await doc.set(field, value as never);
  await doc.runFormulas();
  await doc.sync();
  // task gstn: an SRCA-S sale for a customer without a GST number, as
  // posted before L-gstn-1 (sgBeforeGstn.ts).
  if (!draft) await submitAsBeforeGstn(doc);
  return doc;
}

async function journal(
  date: string,
  rows: [string, number, number][],
  userRemark?: string
) {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(date),
    ...(userRemark ? { userRemark } : {}),
    accounts: rows.map(([account, debit, credit]) => ({
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    })),
  } as DocValueMap);
  await doc.sync();
  await doc.submit();
  return doc.name as string;
}

/** The boxes from the books as { box: toEnter } and { box: exact }. */
const values = (r: Any): Record<number, string> =>
  Object.fromEntries(
    r.boxes.filter((b: Any) => b.fromBooks).map((b: Any) => [b.box, b.toEnter])
  );
const exacts = (r: Any): Record<number, string> =>
  Object.fromEntries(
    r.boxes.filter((b: Any) => b.fromBooks).map((b: Any) => [b.box, b.exact])
  );
const REMARK = 'GST on a bank charge (synthetic)';
const issuesOf = (r: Any, code: string) =>
  (r.issues as Any[]).filter((i) => i.code === code);

/**
 * As posted before #122: the invoice's tax base isn't reduced by its
 * discounts or points (Invoice.taxBaseWay 'old') while `fn` posts.
 */
async function postedBefore122<T>(fn: () => Promise<T>): Promise<T> {
  const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
  const was = proto.taxBaseWay;
  proto.taxBaseWay = async function (this: Invoice) {
    return this.keepsStoredAmounts ? await was.call(this) : 'old';
  };
  try {
    return await fn();
  } finally {
    proto.taxBaseWay = was;
  }
}

/**
 * As a company file saved before SG4b (b9c1540c), which refused an
 * invoice-level discount before tax and a discount after tax in Singapore
 * until #122: the country is set aside while `fn` saves, as an older file
 * holds it, and the tax base is the one before #122.
 */
async function savedBeforeSg4b<T>(fn: () => Promise<T>): Promise<T> {
  const settings = fyo.singles.SystemSettings!;
  const was = settings.countryCode;
  settings.countryCode = 'zz';
  try {
    return await postedBefore122(fn);
  } finally {
    settings.countryCode = was;
  }
}

test('setup: a Singapore company on its own chart, GST-registered, with a customer, a supplier, an item and an owner’s own 0% template', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Trading Pte. Ltd.',
    bankName: BANK,
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  t.equal(options.chartOfAccounts, SG_CHART);
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
  await write('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  await write('create_tax_template', {
    name: OWN_ZERO,
    details: [{ account: 'GST-Output', rate: '0' }],
  });
  t.equal(
    await fyo.getValue(ModelNameEnum.Account, BANK, 'accountType'),
    'Bank',
    'the bank account setup made'
  );
  t.end();
});

test('2026-Q2: invoices, a credit note, a cancelled sale, a July sale and two journal entries posted', async (t) => {
  // April
  const big = await invoice('sales', '2026-04-06', [[100, 'SR', 10]]);
  names.big = big.name!;
  names.odd = (await invoice('sales', '2026-04-13', [[33.33, 'SR']])).name!;
  await invoice('sales', '2026-04-20', [[500, 'ZR']]);
  names.tx = (await invoice('purchase', '2026-04-08', [[600, 'TX']])).name!;
  // Q1's GST paid to IRAS: a settlement.
  names.paid = await journal('2026-04-30', [
    ['GST-Output', 50, 0],
    [BANK, 0, 50],
  ]);
  // May
  await invoice('sales', '2026-05-04', [
    [200, 'ES33'],
    [100.5, 'ESN33'],
  ]);
  await invoice('sales', '2026-05-11', [[70, 'OS']]);
  names.mixed = (
    await invoice('sales', '2026-05-18', [
      [50, 'SR'],
      [20, ''],
    ])
  ).name!;
  names.own = (await invoice('sales', '2026-05-25', [[10, OWN_ZERO]])).name!;
  await invoice('purchase', '2026-05-06', [[300, 'ZP']]);
  await invoice('purchase', '2026-05-27', [
    [40, 'EP'],
    [30, 'OP'],
    [20, 'NR'],
  ]);
  const cancelled = await invoice('sales', '2026-05-15', [[400, 'SR']]);
  await cancelled.cancel();
  names.cancelled = cancelled.name!;
  names.stray = await journal(
    '2026-05-29',
    [
      [BANK, 12.34, 0],
      ['GST-Output', 0, 12.34],
    ],
    REMARK
  );
  // June: the credit note, one of the ten returned.
  const note = withReturnReason(await big.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-06-15'));
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  names.note = note.name!;
  t.equal(
    note.grandTotal?.float.toFixed(2),
    '-109.00',
    'the credit note: −100 and −9 GST'
  );
  // A draft: never in the boxes; its line without a code is listed.
  names.draft = (
    await invoice(
      'sales',
      '2026-06-05',
      [
        [777, 'SR'],
        [5, ''],
      ],
      {},
      true
    )
  ).name!;
  // July
  await invoice('sales', '2026-07-01', [[800, 'SR']]);
  t.equal(
    await fyo.getValue(
      ModelNameEnum.SalesInvoice,
      names.cancelled,
      'cancelled'
    ),
    true,
    'the SR 400 sale is cancelled'
  );
  t.equal(
    await fyo.getValue(ModelNameEnum.SalesInvoice, names.draft, 'submitted'),
    false,
    'the SR 777 sale is a draft'
  );
  t.end();
});

test('2026-Q2: each box in whole dollars, the cents dropped and the exact amount beside, Boxes 6 to 8 to the cent', async (t) => {
  const r = await f5({ period: '2026-Q2' });
  t.deepEqual(
    [
      r.preview,
      r.note,
      r.form,
      r.period,
      r.currency,
      r.registered,
      r.box8Direction,
    ],
    [
      GST_F5_PREVIEW_NOTE,
      GST_F5_PREVIEW_NOTE,
      'GST F5',
      { fromDate: '2026-04-01', toDate: '2026-06-30', ended: true },
      'SGD',
      true,
      'payable',
    ],
    'the preview sentence, the form, the quarter (ended), registered, Box 8 payable'
  );
  t.equal(
    GST_F5_PREVIEW_NOTE,
    'Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return.'
  );
  t.deepEqual(
    values(r),
    {
      1: '983',
      2: '500',
      3: '300',
      4: '1783',
      5: '900',
      6: '100.84',
      7: '54.00',
      8: '46.84',
      9: '0',
      13: '1883',
      17: null,
    },
    'the figures to enter: 300.50 is 300 and 1883.83 is 1883 (not rounded); Box 4 is 983 + 500 + 300; the draft’s SR 777 in none; no ME (Box 9 0) and no SRLVG (Box 17 no, no value)'
  );
  t.equal(
    r.boxes.find((b: Any) => b.box === 17).answer,
    'no',
    'Box 17: no SRLVG line, "no"'
  );
  t.deepEqual(
    exacts(r),
    {
      1: '983.33',
      2: '500.00',
      3: '300.50',
      4: '1783.83',
      5: '900.00',
      6: '100.84',
      7: '54.00',
      8: '46.84',
      9: '0.00',
      13: '1883.83',
      17: null,
    },
    'the books’ amounts to the cent; Box 17 has none'
  );
  t.deepEqual(
    r.boxes.map((b: Any) => [b.box, b.fromBooks]),
    [
      [1, true],
      [2, true],
      [3, true],
      [4, true],
      [5, true],
      [6, true],
      [7, true],
      [8, true],
      [9, true],
      [10, false],
      [11, false],
      [12, false],
      [13, true],
      [14, false],
      [15, false],
      [16, false],
      [17, true],
      [18, false],
      [19, false],
      [20, false],
      [21, false],
    ],
    'all 21 rows in IRAS’s order; 10 to 12, 14 to 16 and 18 to 21 not from the books (9 and 17 are, SG9a)'
  );
  const notFromBooks = r.boxes.filter((b: Any) => !b.fromBooks);
  t.ok(
    notFromBooks.every(
      (b: Any) => b.toEnter === null && b.exact === null && b.label && b.source
    ),
    'those with no figure and no amount, each with its label and why'
  );
  t.ok(
    r.boxes.every((b: Any) =>
      ['box', 'label', 'toEnter', 'exact', 'fromBooks', 'source'].every(
        (f) => f in b
      )
    ),
    'every row has the contract’s fields'
  );
  t.deepEqual(
    r.boxes
      .filter((b: Any) => [4, 18, 19, 20, 21].includes(b.box))
      .map((b: Any) => b.label),
    [
      'Total value of boxes (1) + (2) + (3)',
      'Net GST per box 8 above',
      'Deferred import GST payable',
      'Total tax to be paid to or claimed from IRAS',
      'Total value of goods imported under this scheme',
    ],
    'Box 4’s label, as the page has it; each IGDS box its own label (Product/UX S3-1)'
  );
  const b13 = r.boxes.find((b: Any) => b.box === 13);
  t.deepEqual(
    [b13.preview, b13.closingEntriesLeftOut],
    [true, []],
    'Box 13 is marked preview'
  );
  t.ok(
    String(r.source.read).startsWith(
      'Read on IRAS\'s "Completing GST returns (F5/F8)" page itself'
    ) &&
      String(r.source.read).includes(
        '"For all other boxes, omit the cents and report whole-dollar amounts"'
      ) &&
      String(r.source.read).includes(
        'Boxes 9 to 12 and 14 to 17 are from an earlier summary of the page, to confirm'
      ),
    'the source: the page read, the rule quoted, the summary’s labels to confirm'
  );
  t.end();
});

test('2026-Q2: byCode, every code on its side, the ones not reported included', async (t) => {
  const r = await f5({ period: '2026-Q2' });
  const row = (c: Any) => `${c.code} ${c.box} ${c.invoices} ${c.base} ${c.gst}`;
  t.deepEqual(
    r.byCode.sales.map(row),
    [
      'SR 1 4 983.33 88.50',
      'ZR 2 1 500.00 0.00',
      'ES33 3 1 200.00 0.00',
      'ESN33 3 1 100.50 0.00',
      'OS null 1 70.00 0.00',
      'SRLVG 1 0 0.00 0.00',
      'SRCA-S 1 0 0.00 0.00',
    ],
    'sales: SR on four invoices (the credit note negative); the cancelled and July sales left out'
  );
  t.deepEqual(
    r.byCode.purchases.map(row),
    [
      'TX 5 1 600.00 54.00',
      'ZP 5 1 300.00 0.00',
      'EP null 1 40.00 0.00',
      'OP null 1 30.00 0.00',
      'NR null 1 20.00 0.00',
      'ME 5 0 0.00 0.00',
      'TXCA 5 0 0.00 0.00',
      'TXRC-TS 5 0 0.00 0.00',
    ],
    'purchases (SG9b: TXCA and TXRC-TS, none in the period)'
  );
  t.end();
});

test('2026-Q2: the settlement is left out of Box 6 and listed; the other entry stays and is named in the tie', async (t) => {
  const r = await f5({ period: '2026-Q2' });
  t.deepEqual(
    r.settlements,
    [
      {
        schemaName: 'JournalEntry',
        name: names.paid,
        date: '2026-04-30',
        kind: 'payment',
        amount: '50.00',
        gstOutputDebited: '50.00',
        gstInputCredited: '0.00',
      },
    ],
    'Dr GST-Output 50 / Cr the bank: a payment to IRAS'
  );
  t.deepEqual(
    r.tie,
    [
      {
        account: 'GST-Output',
        box: 6,
        code: 'SR',
        codes: ['SR', 'SRLVG', 'TXCA'],
        books: '100.84',
        fromLines: '88.50',
        difference: '12.34',
        differences: [
          {
            schemaName: 'JournalEntry',
            name: names.stray,
            date: '2026-05-29',
            amount: '12.34',
            label: `${names.stray} (${REMARK})`,
          },
        ],
      },
      {
        account: 'GST-Input',
        box: 7,
        code: 'TX',
        codes: ['TX', 'TXCA'],
        books: '54.00',
        fromLines: '54.00',
        difference: '0.00',
        differences: [],
      },
    ],
    'per account: Box 6 against the SR lines’ GST, the 12.34 entry named with its date and label, and only it; Box 7 ties to the TX lines'
  );
  const [differs] = issuesOf(r, 'GST_LEDGER_DIFFERS');
  t.deepEqual(
    differs?.entries,
    [{ schemaName: 'JournalEntry', name: names.stray }],
    'GST_LEDGER_DIFFERS names the entry'
  );
  t.ok(
    String(differs?.message).includes(`JournalEntry ${names.stray} (12.34)`),
    'and its difference, in words'
  );
  t.end();
});

test('2026-Q2: the lines without an IRAS code, posted and draft, each with its way out', async (t) => {
  const r = await f5({ period: '2026-Q2' });
  t.deepEqual(
    r.uncodedLines,
    [
      {
        schemaName: 'SalesInvoice',
        name: names.mixed,
        date: '2026-05-18',
        party: CUSTOMER,
        line: 2,
        item: ITEM,
        tax: null,
        amount: '20.00',
        status: 'posted',
      },
      {
        schemaName: 'SalesInvoice',
        name: names.own,
        date: '2026-05-25',
        party: CUSTOMER,
        line: 1,
        item: ITEM,
        tax: OWN_ZERO,
        amount: '10.00',
        status: 'posted',
      },
      {
        schemaName: 'SalesInvoice',
        name: names.draft,
        date: '2026-06-05',
        party: CUSTOMER,
        line: 2,
        item: ITEM,
        tax: null,
        amount: '5.00',
        status: 'draft',
      },
    ],
    'the posted line of 20 with no code, the posted line on the owner’s own template, and the draft’s line of 5; the draft’s SR line is coded, so not listed'
  );
  const none = issuesOf(r, 'LINE_WITHOUT_GST_CODE');
  t.deepEqual(
    none.map((i: Any) => [i.name, i.date, i.line, i.tax, i.amount, i.status]),
    [
      [names.mixed, '2026-05-18', 2, null, '20.00', 'posted'],
      [names.draft, '2026-06-05', 2, null, '5.00', 'draft'],
    ],
    'LINE_WITHOUT_GST_CODE for each, with its status'
  );
  t.equal(
    none[0]?.message,
    `Sale ${names.mixed}, line 2 (20.00) has no GST code. It is left out of Boxes 1 to 4 (Box 13 still counts it as revenue). A posted invoice can't be edited: the agent can correct it with a credit note and a new invoice that gives the line its code (for example OS for a sale outside the scope of GST), for the owner to approve.`,
    'posted: a credit note and a new invoice, for the owner to approve'
  );
  t.equal(
    none[1]?.message,
    `Draft sale ${names.draft}, line 2 (5.00) has no GST code. A draft isn't in the return until it is posted: give the line its code (for example OS for a sale outside the scope of GST) before posting it.`,
    'draft: give the line its code'
  );
  const other = issuesOf(r, 'LINE_NOT_SG_GST_CODE');
  t.deepEqual(
    other.map((i: Any) => [
      i.schemaName,
      i.name,
      i.line,
      i.tax,
      i.amount,
      i.status,
    ]),
    [['SalesInvoice', names.own, 1, OWN_ZERO, '10.00', 'posted']],
    'the line on the owner’s own 0% template'
  );
  t.ok(
    String(other[0]?.message).includes(
      "which isn't one of the IRAS codes for sales (SR, ZR, ES33, ESN33, OS, SRLVG, SRCA-S)"
    ) &&
      String(other[0]?.message).includes(
        'a new invoice that gives the line its IRAS code (the accountant says which), for the owner to approve'
      ),
    'its message names the codes, and the way out'
  );
  t.deepEqual(
    issuesOf(r, 'BOX_13_NEGATIVE'),
    [],
    'Box 13 is not negative for the quarter'
  );
  t.deepEqual(
    issuesOf(r, 'GST_ACCOUNT_MISSING'),
    [],
    'both accounts are on the chart'
  );
  t.deepEqual(
    issuesOf(r, 'INVOICE_DISCOUNT_GST'),
    [],
    'no discount in the quarter'
  );
  t.notOk('notFilled' in r, 'the 21 rows replace notFilled');
  t.end();
});

test('2026-08: an offset and a refund are settlements too; entries against anything but bank or cash stay in Boxes 6 and 7', async (t) => {
  const offset = await journal('2026-08-10', [
    ['GST-Output', 20, 0],
    ['GST-Input', 0, 20],
  ]);
  const refund = await journal('2026-08-20', [
    [BANK, 15, 0],
    ['GST-Input', 0, 15],
  ]);
  const claimed = await journal('2026-08-25', [
    ['GST-Input', 5, 0],
    ['General Expenses', 0, 5],
  ]);
  const partly = await journal('2026-08-28', [
    ['GST-Output', 10, 0],
    [BANK, 0, 6],
    ['Other Income', 0, 4],
  ]);
  const r = await f5({ period: '2026-08' });
  t.deepEqual(
    r.settlements.map((x: Any) => [
      x.name,
      x.date,
      x.kind,
      x.amount,
      x.gstOutputDebited,
      x.gstInputCredited,
    ]),
    [
      [offset, '2026-08-10', 'offset', '20.00', '20.00', '20.00'],
      [refund, '2026-08-20', 'refund', '15.00', '0.00', '15.00'],
    ],
    'GST-Output against GST-Input: the offset; GST-Input against the bank: a refund from IRAS'
  );
  t.deepEqual(
    [values(r)[6], values(r)[7], values(r)[8], values(r)[13]],
    ['-10.00', '5.00', '-15.00', '4'],
    'the entry with an income row stays in Box 6, the one against an expense in Box 7'
  );
  t.equal(r.box8Direction, 'claimable', 'Box 8 below 0: claimable');
  t.deepEqual(
    r.tie.map((a: Any) =>
      a.differences.map((e: Any) => [e.name, e.date, e.amount, e.label])
    ),
    [
      [[partly, '2026-08-28', '-10.00', partly]],
      [[claimed, '2026-08-25', '5.00', claimed]],
    ],
    'each named in the tie; with no remark, the label is the number'
  );

  // The month's income closed to retained earnings on its last day: a
  // closing entry, left out of Box 13 as get_profit_and_loss leaves it.
  const close = await journal('2026-08-31', [
    ['Other Income', 4, 0],
    ['Retained Earnings', 0, 4],
  ]);
  const closed = await f5({ period: '2026-08' });
  const b13 = closed.boxes.find((b: Any) => b.box === 13);
  t.deepEqual(
    [b13.toEnter, b13.exact, b13.closingEntriesLeftOut],
    ['4', '4.00', [close]],
    'Box 13 leaves the closing entry out, and names it'
  );
  t.end();
});

test('2026-10: an invoice-level discount, and a discount after tax, are issues; a line discount before tax is not; the boxes aren’t adjusted', async (t) => {
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  // Both discounted invoices as saved before SG4b refused them.
  const before = (
    await savedBeforeSg4b(() =>
      invoice('sales', '2026-10-05', [[1000, 'SR']], {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(100),
        discountAfterTax: false,
      })
    )
  ).name!;
  const line = (
    await invoice('sales', '2026-10-12', [
      [500, 'SR', 1, { itemDiscountPercent: 10 }],
    ])
  ).name!;
  const after = (
    await savedBeforeSg4b(() =>
      invoice('purchase', '2026-10-19', [[200, 'TX']], {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(20),
        discountAfterTax: true,
      })
    )
  ).name!;
  const r = await f5({ period: '2026-10' });
  const v = values(r);
  t.deepEqual(
    [v[1], v[5], v[6], v[7], v[8]],
    ['1450', '200', '130.50', '18.00', '112.50'],
    'Box 1 has the 1000 undiscounted and the line-discounted 450; Box 6 the GST on 1000 and on 450; Box 5 and 7 the undiscounted purchase'
  );
  const discounts = issuesOf(r, 'INVOICE_DISCOUNT_GST');
  t.deepEqual(
    discounts.map((i: Any) => [
      i.schemaName,
      i.name,
      i.date,
      i.party,
      i.discount,
      i.afterTax,
      i.boxes,
    ]),
    [
      [
        'SalesInvoice',
        before,
        '2026-10-05',
        CUSTOMER,
        '100.00',
        false,
        [1, 4, 6, 8],
      ],
      [
        'PurchaseInvoice',
        after,
        '2026-10-19',
        SUPPLIER,
        '20.00',
        true,
        [5, 7, 8],
      ],
    ],
    'the invoice-level discount and the discount after tax named, with the boxes made from theirs (4 with 1, 8 with 6 or 7); the line discount before tax not'
  );
  t.notOk(
    discounts.some((i: Any) => i.name === line),
    'the line discount before tax is off its base already'
  );
  t.equal(
    discounts[0]?.message,
    `Sale ${before} (2026-10-05, ${CUSTOMER}) has an invoice-level discount of 100.00. IRAS counts a supply at its discounted price, but the GST here was computed before the discount, so Boxes 1, 4, 6 and 8 include the undiscounted amount. The accountant should adjust them. Pacioli doesn't adjust the boxes.`
  );
  t.equal(
    discounts[1]?.message,
    `Purchase ${after} (2026-10-19, ${SUPPLIER}) has a discount of 20.00, given after tax. IRAS counts a supply at its discounted price, but the GST here was computed before the discount, so Boxes 5, 7 and 8 include the undiscounted amount. The accountant should adjust them. Pacioli doesn't adjust the boxes.`
  );
  t.end();
});

test('2027-02, issue 122’s row 1: SGD 1,000 on SR less an invoice discount of 100 is Box 1 900 and Box 6 81.00, with no discount issue', async (t) => {
  // The review case of issue 122 (fictional), the invoice-level row: the
  // only transaction of the period. Refused by SG4b before #122.
  const sale = (
    await invoice('sales', '2027-02-15', [[1000, 'SR']], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
      discountAfterTax: false,
    })
  ).name!;
  const r = await f5({ period: '2027-02' });
  const v = values(r);
  t.deepEqual(
    [v[1], v[4], v[6], v[8]],
    ['900', '900', '81.00', '81.00'],
    'Box 1 900 and Box 4 900; Box 6 81.00, Box 8 81.00 payable'
  );
  t.deepEqual(
    issuesOf(r, 'INVOICE_DISCOUNT_GST'),
    [],
    'an invoice-level discount posted since #122 is no issue'
  );
  t.ok(sale, 'the sale');
  t.end();
});

test('2026-12, issue 122’s control: SGD 1,000 on SR less a 10% line discount is Box 1 900 and Box 6 81.00, with no discount issue', async (t) => {
  // The review case of issue 122 (fictional), the line-discount row: the
  // only transaction of the period.
  const sale = (
    await invoice('sales', '2026-12-15', [
      [1000, 'SR', 1, { itemDiscountPercent: 10 }],
    ])
  ).name!;
  const r = await f5({ period: '2026-12' });
  const v = values(r);
  t.deepEqual(
    [v[1], v[4], v[6], v[8]],
    ['900', '900', '81.00', '81.00'],
    'Box 1 900 and Box 4 900; Box 6 81.00, Box 8 81.00 payable'
  );
  t.equal(r.box8Direction, 'payable');
  t.notOk(
    issuesOf(r, 'INVOICE_DISCOUNT_GST').some((i: Any) => i.name === sale),
    'a line discount before tax is no issue'
  );
  t.end();
});

test('2027-01, verifier S2-1: discounting switched off after posting changes nothing; the discounts are read as posted', async (t) => {
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  const line = (
    await invoice('sales', '2027-01-10', [
      [1000, 'SR', 1, { itemDiscountPercent: 10 }],
    ])
  ).name!;
  const whole = (
    await savedBeforeSg4b(() =>
      invoice('sales', '2027-01-20', [[1000, 'SR']], {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(100),
        discountAfterTax: false,
      })
    )
  ).name!;
  const read = async () => {
    const r = await f5({ period: '2027-01' });
    const v = values(r);
    return {
      boxes: [v[1], v[4], v[6], v[8]],
      discounts: issuesOf(r, 'INVOICE_DISCOUNT_GST').map((i: Any) => [
        i.name,
        i.discount,
      ]),
    };
  };
  const on = await read();
  t.deepEqual(
    on,
    {
      boxes: ['1900', '1900', '171.00', '171.00'],
      discounts: [[whole, '100.00']],
    },
    'discounting on: the line discount off its base (900 + 1000), GST 81 + 90; the invoice-level discount named'
  );
  t.notOk(
    on.discounts.some(([name]: Any) => name === line),
    'the line discount is no issue'
  );
  await write('update_accounting_settings', { enableDiscounting: false });
  try {
    t.deepEqual(
      await read(),
      on,
      'discounting switched off since: the same boxes and the same issue'
    );
  } finally {
    await write('update_accounting_settings', { enableDiscounting: true });
  }
  t.end();
});

/**
 * F1's July 2027 sale and purchase, as the desktop holds them, and their
 * discounting and tax base right after F1 posted them (F2).
 */
let f1Held: Invoice[] = [];
let f1Posted: unknown[][] = [];
const heldState = (d: Invoice) => [d._postedDiscounting, (d as Any)._taxBase];

test('F1 (issue 120, Q4 sweep), 2027-07 and 2027-08: a sale and a purchase drafted with a 10% line discount while discounting is on, posted after it is switched off, count at what they posted, the setting off or on; after tax, no INVOICE_DISCOUNT_GST', async (t) => {
  // Mutations caught: a posted invoice read with discounting always on
  // (Boxes 1, 2 and 5 at 180 and Box 4 at 360; after tax, the sale and the
  // purchase named in INVOICE_DISCOUNT_GST); a posted invoice that isn't a
  // till sale read by today's setting, as the receipt reads it (the same,
  // switched on).
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  const drafted: Invoice[] = [];
  for (const [month, afterTax] of [
    ['2027-07', false],
    ['2027-08', true],
  ] as [string, boolean][]) {
    drafted.push(
      await invoice(
        'sales',
        `${month}-10`,
        [
          [100, 'SR', 2, { itemDiscountPercent: 10 }],
          [100, 'ZR', 2, { itemDiscountPercent: 10 }],
        ],
        { discountAfterTax: afterTax },
        true
      ),
      await invoice(
        'purchase',
        `${month}-12`,
        [[100, 'TX', 2, { itemDiscountPercent: 10 }]],
        { discountAfterTax: afterTax },
        true
      )
    );
  }
  await write('update_accounting_settings', { enableDiscounting: false });
  try {
    for (const doc of drafted) await doc.submit();
    // F2 reads the July sale and purchase again, against how the desktop
    // holds them now, right after posting, before any read below.
    names.f1Sale = drafted[0].name!;
    names.f1Purchase = drafted[1].name!;
    f1Held = drafted.slice(0, 2);
    f1Posted = f1Held.map(heldState);
    t.deepEqual(
      drafted.map((d) => (d.grandTotal as Any).float),
      [418, 218, 418, 218],
      'each posted at full price: the sale 400 + 18.00, the purchase 200 + 18.00'
    );
    for (const on of [false, true]) {
      await write('update_accounting_settings', { enableDiscounting: on });
      for (const month of ['2027-07', '2027-08']) {
        const r = await f5({ period: month });
        const v = values(r);
        t.deepEqual(
          {
            boxes: [v[1], v[2], v[4], v[5], v[6], v[7], v[8]],
            discounts: issuesOf(r, 'INVOICE_DISCOUNT_GST').map(
              (i: Any) => i.name
            ),
          },
          {
            boxes: ['200', '200', '400', '200', '18.00', '18.00', '0.00'],
            discounts: [],
          },
          `${month}${month === '2027-08' ? ' (after tax)' : ''}, discounting ${
            on ? 'switched on' : 'off'
          }: Boxes 1, 2 and 5 at 200, Box 4 at 400, Boxes 6 and 7 at 18.00; no discount named`
        );
      }
    }
  } finally {
    await write('update_accounting_settings', { enableDiscounting: true });
  }
  t.end();
});

test('F2 (issue 120, Q4 sweep): reading F1’s July 2027 sale and purchase for the F5 leaves the documents the desktop holds as F1 posted them: their discounting (off, as they posted) and tax base unchanged by F1’s reads and by these, the setting off or on', async (t) => {
  // Mutation caught: the reading made on the held document itself, not a
  // view of it (its tax base worked out again, already by F1's reads).
  // Verifier S4-1: the state compared is the one right after F1 posted
  // them, so a change F1's own reads made shows too. Their discounting
  // there is the model's own reading, as a fresh load gives it: a posted
  // invoice reads as it posted (Invoice.load and getPosting set it), here
  // off. The reading copied onto them writes that same value, so only a
  // different one shows.
  const held = [
    (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, names.f1Sale)) as Invoice,
    (await fyo.doc.getDoc(
      ModelNameEnum.PurchaseInvoice,
      names.f1Purchase
    )) as Invoice,
  ];
  const fresh: unknown[] = [];
  for (const d of held) {
    const doc = fyo.doc.getNewDoc(
      d.schemaName,
      { name: d.name },
      false
    ) as Invoice;
    await doc.load();
    fresh.push(doc._postedDiscounting);
  }
  t.deepEqual(
    {
      held: held.map((d, i) => d === f1Held[i]),
      posted: f1Posted.map((s) => s[0]),
      fresh,
    },
    { held: [true, true], posted: [false, false], fresh: [false, false] },
    'the sale and the purchase are the documents held since F1 posted them; right after posting, each read discounting off, as it posted and as a fresh load reads it'
  );
  const asPosted = async () => {
    const now = [];
    for (const [i, d] of held.entries())
      now.push([
        (await fyo.doc.getDoc(d.schemaName, d.name!)) === d,
        heldState(d)[0] === f1Posted[i][0],
        heldState(d)[1] === f1Posted[i][1],
      ]);
    return now;
  };
  const unchanged = [
    [true, true, true],
    [true, true, true],
  ];
  t.deepEqual(
    await asPosted(),
    unchanged,
    'after F1’s reads: still held, their discounting and tax base as right after posting'
  );
  try {
    for (const on of [false, true]) {
      await write('update_accounting_settings', { enableDiscounting: on });
      t.equal(
        values(await f5({ period: '2027-07' }))[1],
        '200',
        `the F5 read, discounting ${on ? 'switched on' : 'off'}: Box 1 at 200`
      );
      t.deepEqual(
        await asPosted(),
        unchanged,
        `discounting ${
          on ? 'switched on' : 'off'
        }: the sale and the purchase still held, their discounting and tax base as right after posting`
      );
    }
  } finally {
    await write('update_accounting_settings', { enableDiscounting: true });
  }
  t.end();
});

test('2026-11: a negative amount drops its cents toward zero', async (t) => {
  await journal('2026-11-16', [
    ['Sales Income', 100.75, 0],
    [BANK, 0, 100.75],
  ]);
  const r = await f5({ period: '2026-11' });
  t.deepEqual(
    [values(r)[13], exacts(r)[13]],
    ['-100', '-100.75'],
    'Box 13: −100.75 is −100, not −101'
  );
  t.equal(
    issuesOf(r, 'BOX_13_NEGATIVE')[0]?.value,
    '-100',
    'and BOX_13_NEGATIVE says the same'
  );
  t.end();
});

test('2026-09: a sale that redeems loyalty points is an issue; the boxes aren’t adjusted', async (t) => {
  const program = 'Sample Points (synthetic)';
  await write('create_loyalty_program', {
    name: program,
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: 'General Expenses',
  });
  await write('set_customer_loyalty_program', { party: CUSTOMER, program });
  const earned = (await invoice('sales', '2026-09-03', [[1000, 'SR']])).name!;
  const redeemed = (
    await write('create_draft_sales_invoice', {
      party: CUSTOMER,
      date: '2026-09-10',
      items: [{ item: ITEM, quantity: 1, rate: '200.00', tax: 'SR' }],
      redeemLoyaltyPoints: 50,
    })
  ).name as string;
  const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, redeemed);
  await doc.submit();
  t.deepEqual(
    [doc.redeemLoyaltyPoints, doc.loyaltyPoints],
    [true, 50],
    'the second sale redeems 50 points'
  );
  const r = await f5({ period: '2026-09' });
  const v = values(r);
  t.deepEqual(
    [v[1], v[6], v[8]],
    ['1200', '108.00', '108.00'],
    'Box 1 and Box 6 as charged, on the full lines'
  );
  const loyalty = issuesOf(r, 'INVOICE_LOYALTY_GST');
  t.deepEqual(
    loyalty.map((i: Any) => [
      i.schemaName,
      i.name,
      i.date,
      i.party,
      i.points,
      i.value,
      i.boxes,
    ]),
    [
      [
        'SalesInvoice',
        redeemed,
        '2026-09-10',
        CUSTOMER,
        50,
        '50.00',
        [1, 4, 6, 8],
      ],
    ],
    'the redeeming sale named, with its points and their value as posted; the earning sale not'
  );
  t.notOk(
    loyalty.some((i: Any) => i.name === earned),
    'earning points is no issue'
  );
  t.equal(
    loyalty[0]?.message,
    `Sale ${redeemed} (2026-09-10, ${CUSTOMER}) redeems 50 loyalty points (worth 50.00). GST here was charged on the full lines. If the business's own points, redeemed on its own supplies, count as a discount, IRAS would want GST on the price after the points; Pacioli hasn't confirmed that reading. The accountant confirms it, and adjusts Boxes 1, 4, 6 and 8 if so. Pacioli doesn't adjust the boxes.`
  );
  t.deepEqual(
    issuesOf(r, 'INVOICE_DISCOUNT_GST'),
    [],
    'points aren’t a discount here'
  );
  t.end();
});

/** SG9a: a customer with a GST registration number (made up). */
const CA_CUSTOMER = 'Sample Phone Retail Pte. Ltd.';
const CA_CUSTOMER_GST_NO = 'M81234567Y';

test('2027-03, SG9a: SRLVG, SRCA-S and ME posted, and a credit note on an SRCA-S sale', async (t) => {
  await write('create_party', {
    name: CA_CUSTOMER,
    role: 'Customer',
    taxId: CA_CUSTOMER_GST_NO,
  });
  names.lvg = (await invoice('sales', '2027-03-02', [[100, 'SRLVG']])).name!;
  names.sr27 = (await invoice('sales', '2027-03-03', [[200, 'SR']])).name!;
  // To a GST-registered customer, over S$10,000: neither warning.
  const big = await invoice('sales', '2027-03-04', [[1000, 'SRCA-S', 12]], {
    party: CA_CUSTOMER,
  });
  names.caBig = big.name!;
  t.equal(
    big.grandTotal?.float.toFixed(2),
    '12000.00',
    'SRCA-S: no GST charged'
  );
  // To a customer with no GST registration number, 8,000: both would
  // apply; only "not registered" is raised (SG9a part 2, S4-3).
  names.caSmall = (
    await invoice('sales', '2027-03-05', [[8000, 'SRCA-S']])
  ).name!;
  // To a registered customer, exactly 10,000 with an SR line beside: "or less".
  names.caEdge = (
    await invoice(
      'sales',
      '2027-03-06',
      [
        [6000, 'SRCA-S'],
        [4000, 'SRCA-S'],
        [50, 'SR'],
      ],
      { party: CA_CUSTOMER }
    )
  ).name!;
  // The credit note: two of the twelve returned, −2,000 on SRCA-S.
  const note = withReturnReason(await big.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2027-03-20'));
  await (note.items as Doc[])[0].set('quantity', -2);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  names.caNote = note.name!;
  t.equal(
    note.grandTotal?.float.toFixed(2),
    '-2000.00',
    'the credit note: −2,000, no GST'
  );
  names.me = (await invoice('purchase', '2027-03-09', [[5000.5, 'ME']])).name!;
  t.end();
});

test('2027-03, SG9a: Box 1 has SRLVG and SRCA-S, Box 6 SRLVG’s GST and not SRCA-S, Boxes 5 and 9 ME, Box 17 yes; the tie counts SRLVG', async (t) => {
  const r = await f5({ period: '2027-03' });
  t.deepEqual(
    values(r),
    {
      1: '28350',
      2: '0',
      3: '0',
      4: '28350',
      5: '5000',
      6: '31.50',
      7: '0.00',
      8: '31.50',
      9: '5000',
      13: '28350',
      17: '100',
    },
    'Box 1: SRLVG 100 + SR 250 + SRCA-S 12,000 + 8,000 + 10,000 − 2,000; Box 6: SRLVG 9.00 + SR 22.50, nothing for SRCA-S; Boxes 5 and 9: ME 5,000.50 in whole dollars; Box 17 SRLVG’s 100'
  );
  t.deepEqual(
    [
      exacts(r)[5],
      exacts(r)[9],
      exacts(r)[17],
      r.boxes.find((b: Any) => b.box === 17).answer,
    ],
    ['5000.50', '5000.50', '100.00', 'yes'],
    'Boxes 5 and 9 to the cent beside; Box 17 yes, with the SRLVG value to the cent (SG9a part 2, S29 6.17.1)'
  );
  const row = (c: Any) => `${c.code} ${c.box} ${c.invoices} ${c.base} ${c.gst}`;
  t.deepEqual(
    r.byCode.sales
      .filter((c: Any) => ['SR', 'SRLVG', 'SRCA-S'].includes(c.code))
      .map(row),
    [
      'SR 1 2 250.00 22.50',
      'SRLVG 1 1 100.00 9.00',
      'SRCA-S 1 4 28000.00 0.00',
    ],
    'byCode: SRCA-S on four documents, the credit note negative, no GST'
  );
  t.deepEqual(
    r.byCode.purchases.filter((c: Any) => c.code === 'ME').map(row),
    ['ME 5 1 5000.50 0.00'],
    'byCode: ME in Box 5, no GST'
  );
  const b9 = r.boxes.find((b: Any) => b.box === 9);
  const b17 = r.boxes.find((b: Any) => b.box === 17);
  t.deepEqual(
    [b9.fromBooks, b9.source, b17.fromBooks, b17.source],
    [
      true,
      'ME lines: the value of goods imported with GST suspended (the Major Exporter Scheme or another approved scheme), excluding GST',
      true,
      'SRLVG lines: answer "yes" when a posted SRLVG line falls in the period, else "no"; with yes, their value excluding GST, credit notes negative',
    ],
    'Boxes 9 and 17 from the books, their sources saying so'
  );
  const [output, input] = r.tie;
  t.deepEqual(
    [
      output.code,
      output.codes,
      output.books,
      output.fromLines,
      output.difference,
      output.differences,
    ],
    ['SR', ['SR', 'SRLVG', 'TXCA'], '31.50', '31.50', '0.00', []],
    'the tie: GST-Output against the SR and SRLVG lines’ GST, no difference'
  );
  t.deepEqual(
    [input.books, input.fromLines, input.difference],
    ['0.00', '0.00', '0.00'],
    'GST-Input: ME claims nothing'
  );
  t.deepEqual(
    issuesOf(r, 'GST_LEDGER_DIFFERS'),
    [],
    'so no GST_LEDGER_DIFFERS'
  );
  t.end();
});

test('2027-03, SG9a: the two customer-accounting warnings, never refusals; neither on a registered customer’s sale over S$10,000, nor on a credit note', async (t) => {
  const r = await f5({ period: '2027-03' });
  const pick = (code: string) =>
    issuesOf(r, code).map((i: Any) => [
      i.name,
      i.party,
      i.value ?? null,
      i.message,
    ]);
  t.deepEqual(
    pick('SRCA_S_CUSTOMER_NOT_REGISTERED'),
    [
      [
        names.caSmall,
        'Sample Customer Pte. Ltd.',
        null,
        `${names.caSmall} is coded SRCA-S (customer accounting), but its customer Sample Customer Pte. Ltd. has no GST registration number. IRAS applies customer accounting only to a GST-registered customer; a sale to anyone else is standard-rated (SR). Check the customer's number or the code. A missing number can be added with set_party_gst_registration_number.`,
      ],
    ],
    'a customer with no GST registration number: the 8,000 sale only'
  );
  t.deepEqual(
    pick('SRCA_S_NOT_OVER_THRESHOLD'),
    [
      [
        names.caEdge,
        CA_CUSTOMER,
        '10000.00',
        `${names.caEdge}'s customer-accounting lines come to 10000.00 before GST, which is S$10,000 or less. IRAS applies customer accounting above S$10,000, unless the supplier applies customer accounting to that customer regardless of value under IRAS's option, with a written agreement jointly notified to the Comptroller and the yearly conditions met [S23 §9.3.3]. Check the code with the owner or their accountant.`,
      ],
    ],
    'S$10,000 or less: exactly 10,000 (its SR line not counted); the 8,000 sale, to an unregistered customer, has only the other issue (S4-3); sweep 4b: the full §9.3.3 clause, print’s words'
  );
  const described = AGENT_TOOLS.get_gst_f5_return.description;
  t.deepEqual(
    [
      described.includes(
        "SRCA_S_NOT_OVER_THRESHOLD (a posted sale whose SRCA-S lines come to S$10,000 or less before GST: IRAS applies customer accounting above S$10,000, unless the supplier applies customer accounting to that customer regardless of value under IRAS's option, with a written agreement jointly notified to the Comptroller and the yearly conditions met [S23 §9.3.3]; document, date, party, value;"
      ),
      described.includes('agreed in writing'),
    ],
    [true, false],
    'sweep 4b: the tool’s description gives the same clause, and no short form'
  );
  t.deepEqual(
    (r.issues as Any[])
      .filter((i) => i.name === names.caSmall)
      .map((i) => i.code),
    ['SRCA_S_CUSTOMER_NOT_REGISTERED'],
    'SG9a part 2, S4-3: one invoice with both: only SRCA_S_CUSTOMER_NOT_REGISTERED'
  );
  const named = (r.issues as Any[])
    .filter((i) => i.code.startsWith('SRCA_S_'))
    .map((i) => i.name);
  t.notOk(
    named.includes(names.caBig) || named.includes(names.caNote),
    'neither for the registered customer’s 12,000 sale, nor for its credit note'
  );
  t.deepEqual(
    (r.issues as Any[])
      .filter((i) => i.code.startsWith('SRCA_S_'))
      .map((i: Any) => [i.schemaName, i.date]),
    [
      ['SalesInvoice', '2027-03-05'],
      ['SalesInvoice', '2027-03-06'],
    ],
    'each names its document and date, for the page’s link'
  );
  t.end();
});

test('2027-04 and 2027-05, SG9a part 2: an SRLVG sale in April, its credit note alone in May: Box 17 yes in both, May’s value negative', async (t) => {
  const sale = await invoice('sales', '2027-04-07', [[300.75, 'SRLVG']]);
  const note = withReturnReason(await sale.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2027-05-11'));
  await note.runFormulas();
  await note.sync();
  await note.submit();
  const row = (r: Any) => {
    const b = r.boxes.find((x: Any) => x.box === 17);
    return [b.answer, b.toEnter, b.exact];
  };
  t.deepEqual(
    row(await f5({ period: '2027-04' })),
    ['yes', '300', '300.75'],
    'April: yes, 300 to enter (cents dropped), 300.75 in the books'
  );
  t.deepEqual(
    row(await f5({ period: '2027-05' })),
    ['yes', '-300', '-300.75'],
    'May, the credit note alone: still yes, with a negative value (S4-1: an SRLVG line in the period)'
  );
  t.end();
});

test('2027-06, #133: a historical discounted no-tax ME purchase uses its discounted base', async (t) => {
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  const me = (
    await savedBeforeSg4b(() =>
      invoice('purchase', '2027-06-08', [[1000, 'ME']], {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(50),
        discountAfterTax: false,
      })
    )
  ).name!;
  const r = await f5({ period: '2027-06' });
  t.deepEqual(
    issuesOf(r, 'INVOICE_DISCOUNT_GST')
      .filter((i: Any) => i.name === me)
      .map((i: Any) => i.boxes),
    [],
    'no ambiguous no-tax discount warning'
  );
  t.equal(exacts(r)[5], '950.00', 'Box 5 includes the discount');
  t.equal(exacts(r)[9], '950.00', 'Box 9 includes the discount');
  t.end();
});

test('SG9a part 2: the InvoiceNow line in the answer only when a GST registration number is stored', async (t) => {
  const registered = await f5({ period: '2026-Q2' });
  t.equal(
    registered.invoiceNow,
    "InvoiceNow: a company that registered for GST voluntarily on or after 1 April 2026 (a newly incorporated company: on or after 1 November 2025) must send its invoice data to IRAS through an InvoiceNow-Ready Solution from its registration date. Pacioli doesn't send invoice data, so tell the owner. Other GST-registered businesses join from 1 April 2028 or later, by size (IRAS e-Tax Guide on the GST InvoiceNow Requirement, 3rd ed., 7 Dec 2026, 5.5).",
    'registered: the line, for the agent to tell the owner'
  );
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  try {
    await settings.setAndSync({ gstRegistrationNumber: ' ' } as DocValueMap);
    t.notOk(
      'invoiceNow' in (await f5({ period: '2026-Q2' })),
      'no GST registration number: no line'
    );
  } finally {
    await settings.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  }
  t.end();
});

test('fromDate and toDate answer the same as the quarter', async (t) => {
  const quarter = await f5({ period: '2026-Q2' });
  const dates = await f5({ fromDate: '2026-04-01', toDate: '2026-06-30' });
  t.deepEqual(dates, quarter, 'the same answer');
  t.end();
});

test('registered: false when the GST registration number is blank once trimmed; the boxes are computed all the same', async (t) => {
  const registered = await f5({ period: '2026-Q2' });
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  try {
    await settings.setAndSync({ gstRegistrationNumber: '   ' } as DocValueMap);
    const blank = await f5({ period: '2026-Q2' });
    t.equal(blank.registered, false, 'a number of spaces is none');
    t.deepEqual(
      blank.boxes,
      registered.boxes,
      'the same 21 rows, figures and all'
    );
    t.equal(blank.box8Direction, 'payable');
  } finally {
    await settings.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  }
  t.equal(
    (await f5({ period: '2026-Q2' })).registered,
    true,
    'the number back: registered'
  );
  t.end();
});

test('ended: the period’s last day is before the company’s today', async (t) => {
  const ctx = { fyo, store: undefined } as Any;
  const on = async (today: string) =>
    (await gstF5ReturnOf(ctx, { period: '2026-Q2' }, { today })).period;
  t.deepEqual(
    await on('2026-06-30'),
    { fromDate: '2026-04-01', toDate: '2026-06-30', ended: false },
    'on its last day: not ended'
  );
  t.deepEqual(
    await on('2026-07-01'),
    { fromDate: '2026-04-01', toDate: '2026-06-30', ended: true },
    'the day after: ended'
  );
  t.equal((await on('2026-05-15')).ended, false, 'in progress: not ended');
  const tool = await f5({ period: '2026-Q2' });
  const given = await gstF5ReturnOf(
    ctx,
    { period: '2026-Q2' },
    {
      today: '2026-07-01',
    }
  );
  t.deepEqual(given, tool, 'the tool is gstF5ReturnOf on the company’s today');
  t.end();
});

test('June alone: the credit note makes Box 13 negative, which is an issue', async (t) => {
  const r = await f5({ period: '2026-06' });
  t.deepEqual(
    [values(r)[1], exacts(r)[1], values(r)[6], values(r)[13], exacts(r)[13]],
    ['-100', '-100.00', '-9.00', '-100', '-100.00'],
    'Box 1, 6 and 13 are the credit note’s'
  );
  const [negative] = issuesOf(r, 'BOX_13_NEGATIVE');
  t.deepEqual(
    [negative?.value, negative?.exact],
    ['-100', '-100.00'],
    'BOX_13_NEGATIVE'
  );
  t.equal(
    negative?.message,
    "Box 13 (revenue) is -100 for this period: the income accounts went down more than up, for example because credit notes exceed sales. IRAS doesn't accept a negative revenue figure, so the accountant must look at it and say what to enter."
  );
  t.end();
});

test('refused: a period before 2024, in the owner’s words', async (t) => {
  const err = await refusal({ period: '2023-Q4' });
  t.deepEqual(
    [err.code, err.details?.reason, err.details?.field, err.details?.preview],
    [
      'BUSINESS_RULE_VIOLATION',
      'GST_F5_PERIOD_BEFORE_2024',
      'period',
      GST_F5_PREVIEW_NOTE,
    ],
    '2023-Q4'
  );
  t.equal(
    err.message,
    "The period starts on 2023-10-01, before 1 January 2024, when GST went to 9%. Pacioli has read IRAS's rules only from 2024, so it doesn't prepare an F5 for an earlier period. Choose a period from 2024-01 on, or ask the accountant for periods before 2024."
  );
  const dates = await refusal({ fromDate: '2023-12-01', toDate: '2024-02-29' });
  t.deepEqual(
    [dates.details?.reason, dates.details?.field],
    ['GST_F5_PERIOD_BEFORE_2024', 'fromDate'],
    'a span starting in 2023, on fromDate'
  );
  const first = await f5({ period: '2024-01' });
  t.deepEqual(
    [first.period.fromDate, values(first)[8], first.box8Direction],
    ['2024-01-01', '0.00', 'nil'],
    '2024-01 answers; Box 8 is 0: nil'
  );
  t.end();
});

test('refused: a company outside Singapore', async (t) => {
  const settings = fyo.singles.SystemSettings!;
  const country = settings.countryCode;
  // The schema map is frozen; the country is changed in memory only.
  settings.countryCode = 'us';
  try {
    const err = await refusal({ period: '2026-Q2' });
    t.deepEqual(
      [err.code, err.details?.reason, err.details?.field, err.details?.preview],
      [
        'BUSINESS_RULE_VIOLATION',
        'GST_F5_NOT_SINGAPORE',
        'period',
        GST_F5_PREVIEW_NOTE,
      ]
    );
    t.equal(
      err.message,
      "The GST F5 return is Singapore's, and this company isn't set up as a Singapore company, so Pacioli doesn't prepare one for it. Nothing was read. Open a Singapore company's books to see its GST F5."
    );
  } finally {
    settings.countryCode = country;
  }
  t.ok(await f5({ period: '2026-Q2' }), 'Singapore again: answers');
  t.end();
});

test('the input: exactly one of period, or fromDate and toDate', async (t) => {
  const cases: [Record<string, unknown>, string][] = [
    [{}, 'period'],
    [
      { period: '2026-Q2', fromDate: '2026-04-01', toDate: '2026-06-30' },
      'period',
    ],
    [{ period: '2026-Q5' }, 'period'],
    [{ period: '2026-13' }, 'period'],
    [{ fromDate: '2026-04-01' }, 'toDate'],
    [{ toDate: '2026-06-30' }, 'fromDate'],
    [{ fromDate: '2026-06-30', toDate: '2026-04-01' }, 'toDate'],
  ];
  for (const [input, field] of cases) {
    const err = await refusal(input);
    t.deepEqual(
      [err.code, err.details?.field],
      ['VALIDATION_ERROR', field],
      `${JSON.stringify(input)}: ${field}`
    );
  }
  t.end();
});

test('the view gst-f5 answers the same as the tool, refusals in the tool’s envelope', async (t) => {
  const token = 'test-approver-token-sg-gst-f5-120-0123456';
  const saved = process.env.PACIOLI_APPROVER_TOKEN;
  // Set when this file's tests run, not at import: tape loads every spec
  // file into one process first.
  process.env.PACIOLI_APPROVER_TOKEN = token;
  const view = async (query: Record<string, string>) =>
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'gst-f5',
        params: {},
        query,
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
  try {
    const quarter = await view({ period: '2026-Q2' });
    t.deepEqual(
      [quarter.status, quarter.payload.success, quarter.payload.gstF5Return],
      [200, true, await f5({ period: '2026-Q2' })],
      'period: { gstF5Return } is the tool’s answer'
    );
    const dates = { fromDate: '2026-04-01', toDate: '2026-06-30' };
    t.deepEqual(
      (await view(dates)).payload.gstF5Return,
      await f5(dates),
      'fromDate and toDate too'
    );
    const early = await view({ period: '2023-Q4' });
    t.deepEqual(
      [
        early.status,
        early.payload.code,
        early.payload.details?.reason,
        early.payload.error,
      ],
      [
        httpStatusFor('BUSINESS_RULE_VIOLATION'),
        'BUSINESS_RULE_VIOLATION',
        'GST_F5_PERIOD_BEFORE_2024',
        (await refusal({ period: '2023-Q4' })).message,
      ],
      'a refusal: the tool’s envelope, its reason and words'
    );
    const both = await view({ period: '2026-Q2', fromDate: '2026-04-01' });
    t.deepEqual(
      [both.status, both.payload.code, both.payload.details?.field],
      [400, 'VALIDATION_ERROR', 'period'],
      'period and a date: 400 on period'
    );
    const unknown = await view({ period: '2026-Q2', quarter: '2' });
    t.deepEqual(
      [unknown.status, unknown.payload.code],
      [400, 'VALIDATION_ERROR'],
      'an unknown query parameter is refused'
    );
  } finally {
    if (saved === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = saved;
  }
  t.end();
});

/** Every key anywhere in `v`, nested objects and arrays included. */
function keysIn(v: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(v)) for (const x of v) keysIn(x, out);
  else if (v && typeof v === 'object')
    for (const [key, x] of Object.entries(v)) {
      out.add(key);
      keysIn(x, out);
    }
  return out;
}

test('issue 120, InvoiceNow slice 1 (its screen): the view gst-f5 adds invoiceNow, the readiness for its period, without the check’s words; only when registered and the period ends on or after 1 November 2025; never on a refusal', async (t) => {
  const token = 'test-approver-token-sg-gst-f5-120-0123456';
  const saved = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = token;
  const view = async (query: Record<string, string>) =>
    (await handleViewRequest(
      {
        method: 'GET',
        route: 'gst-f5',
        params: {},
        query,
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
  const NAME = 'check_invoicenow_readiness';
  const tool = AGENT_TOOLS[NAME];
  const readiness = async (input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, NAME, input)).result as Any;
  try {
    // 2026-Q2: registered, the period ends after 1 November 2025.
    const q2 = await view({ period: '2026-Q2' });
    const asked = await readiness({
      from: '2026-04-01',
      to: '2026-06-30',
      limit: 200,
    });
    const r = q2.payload.invoiceNow;
    t.deepEqual(
      [q2.status, q2.payload.gstF5Return, typeof r],
      [200, await f5({ period: '2026-Q2' }), 'object'],
      'registered, the period ending after 1 November 2025: invoiceNow beside the return, the return unchanged'
    );
    t.deepEqual(
      Object.keys(r).sort(),
      [
        'companyLacks',
        'counts',
        'documents',
        'documentsListed',
        'documentsToList',
        'ready',
      ],
      'what the page uses, and nothing else'
    );
    t.deepEqual(
      [r.ready, r.documentsListed, r.documentsToList],
      [asked.ready, asked.documentsListed, asked.documentsToList],
      'ready and the listed counts as the check gives them (limit 200)'
    );
    t.deepEqual(
      r.counts,
      {
        inScope: asked.counts.inScope,
        ready: asked.counts.ready,
        withLacks: asked.counts.withLacks,
        reversed: asked.counts.reversed,
        waitingOnCompany: asked.counts.waitingOnCompany,
        uncoded: asked.counts.uncoded,
        outOfScope: asked.counts.outOfScope,
        outOfScopeByReason: asked.counts.outOfScopeByReason.map((x: Any) => ({
          reason: x.reason,
          documents: x.documents,
        })),
        notCounted: asked.counts.notCounted,
      },
      'the counts, each reason by its code and count only'
    );
    t.ok(
      r.counts.inScope > 0 && r.companyLacks.length > 0 && !r.ready,
      'not ready: documents in scope, the company lacking (no UEN, no address)'
    );
    t.deepEqual(
      r.companyLacks,
      asked.companyLacks.map((l: Any) => ({ code: l.code })),
      'the company’s lacks, by code only'
    );
    t.deepEqual(
      r.documents,
      asked.documents.map((d: Any) => ({
        schemaName: d.schemaName,
        type: d.type,
        name: d.name,
        date: d.date,
        party: d.party,
        scope: d.scope,
        isReturn: d.type === 'Credit Note' || d.type === 'Debit Note',
        side: d.schemaName === 'SalesInvoice' ? 'sales' : 'purchase',
        lacks: d.lacks.map((l: Any) => ({
          code: l.code,
          level: l.level,
          lines: l.lines,
          fixed: l.fixed,
        })),
        ...(d.credits ? { credits: d.credits } : {}),
        ...(d.reverses ? { reverses: d.reverses } : {}),
        ...(d.reversed ? { reversed: d.reversed } : {}),
      })),
      'each document: its side from the schema, a note from its type, each lack by code, level, lines and fixed; credits and reverses as the check gives them'
    );
    t.deepEqual(
      (r.documents as Any[]).filter((d) => d.credits).map((d) => d.credits),
      [
        {
          notes: [
            { name: 'SINV-1009', date: '2026-06-15', grandTotal: '109.00' },
          ],
          currency: 'SGD',
          total: '1090.00',
          credited: '109.00',
          left: '981.00',
          full: false,
        },
      ],
      'the quarter’s one credited sale: its credit note’s 109.00 of 1,090.00, 981.00 left, not reversed'
    );
    const docs = r.documents as Any[];
    t.ok(
      docs.some((d) => d.side === 'sales') &&
        docs.some((d) => d.side === 'purchase') &&
        docs.some((d) => d.isReturn && d.type === 'Credit Note') &&
        docs.some((d) => d.lacks.some((l: Any) => l.lines.length > 0)),
      'sales and purchases, a credit note, a line lack among them'
    );
    t.ok(
      asked.documents.some((d: Any) => d.lacks.some((l: Any) => l.text)) &&
        asked.companyLacks.every((l: Any) => l.text),
      'the check itself words each lack (for the agent)'
    );
    t.notOk(
      keysIn(r).has('text') || JSON.stringify(r).includes('"text"'),
      'no `text` anywhere in invoiceNow (S2-1: the page words each lack from its code)'
    );

    // The cut-off: 1 November 2025, the earliest any company had to comply.
    const ends = async (fromDate: string, toDate: string) =>
      (await view({ fromDate, toDate })).payload;
    const before = await ends('2025-07-01', '2025-09-30');
    t.deepEqual(
      [
        typeof before.gstF5Return,
        before.gstF5Return.registered,
        'invoiceNow' in before,
      ],
      ['object', true, false],
      'a quarter ending 30 September 2025: the return, no invoiceNow'
    );
    t.notOk(
      'invoiceNow' in (await ends('2025-10-01', '2025-10-31')),
      'a period ending 31 October 2025: none'
    );
    const first = await ends('2025-10-01', '2025-11-01');
    t.deepEqual(
      [first.invoiceNow?.counts.inScope, first.invoiceNow?.ready],
      [0, false],
      'a period ending 1 November 2025: invoiceNow (nothing in scope; the company lacks its UEN)'
    );
    t.ok(
      (await ends('2025-11-01', '2026-01-31')).invoiceNow,
      'a quarter ending 31 January 2026, before 1 April 2026: invoiceNow'
    );
    t.ok(
      (await ends('2026-03-01', '2026-03-31')).invoiceNow,
      'March 2026: invoiceNow'
    );

    // Without a GST registration number: the view doesn't ask at all, even
    // when the check would answer.
    const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
    let calls = 0;
    AGENT_TOOLS[NAME] = {
      ...tool,
      run: async () => {
        calls++;
        return asked;
      },
    } as typeof tool;
    try {
      await settings.setAndSync({ gstRegistrationNumber: ' ' } as DocValueMap);
      const unregistered = await view({ period: '2026-Q2' });
      t.deepEqual(
        [
          unregistered.status,
          unregistered.payload.gstF5Return.registered,
          'invoiceNow' in unregistered.payload,
          calls,
        ],
        [200, false, false, 0],
        'no GST registration number: no invoiceNow, the check not asked (stubbed to answer)'
      );
    } finally {
      await settings.setAndSync({
        gstRegistrationNumber: GST_NO,
      } as DocValueMap);
    }
    const stubbed = await view({ period: '2026-Q2' });
    t.deepEqual(
      [calls, 'invoiceNow' in stubbed.payload],
      [1, true],
      'registered again: asked once, answered'
    );

    // Reversed originals: counts.reversed, and each listed document's
    // credits and reverses, each value checked (stubbed to answer them).
    const [d0, d1, d2] = asked.documents as Any[];
    AGENT_TOOLS[NAME] = {
      ...tool,
      run: async () => ({
        ...asked,
        counts: { ...asked.counts, reversed: 2 },
        documents: [
          {
            ...d0,
            credits: {
              notes: [
                { name: 'CN-1', date: '2026-05-02', grandTotal: '600.00' },
                { name: 7, date: '2026-05-03', grandTotal: 400 },
              ],
              currency: 'SGD',
              total: '1000.00',
              credited: '1000.00',
              left: '0.00',
              full: true,
            },
            reversed: true,
          },
          { ...d1, reverses: d0.name, reversed: true },
          {
            ...d2,
            credits: {
              notes: [],
              currency: 'SGD',
              total: '500.00',
              credited: '500.00',
              left: '0.00',
              full: 'true',
            },
            reversed: 'true',
          },
          ...(asked.documents as Any[]).slice(3),
        ],
      }),
    } as typeof tool;
    const reversed = (await view({ period: '2026-Q2' })).payload.invoiceNow;
    t.deepEqual(
      [
        reversed.counts.reversed,
        reversed.documents[0].credits,
        reversed.documents[1].reverses,
        reversed.documents
          .filter((d: Any) => 'credits' in d)
          .map((d: Any) => [d.name, d.credits.full]),
        reversed.documents
          .filter((d: Any) => 'reverses' in d)
          .map((d: Any) => d.name),
        reversed.documents
          .filter((d: Any) => 'reversed' in d)
          .map((d: Any) => [d.name, d.reversed]),
      ],
      [
        2,
        {
          notes: [
            { name: 'CN-1', date: '2026-05-02', grandTotal: '600.00' },
            { name: '7', date: '2026-05-03', grandTotal: '400' },
          ],
          currency: 'SGD',
          total: '1000.00',
          credited: '1000.00',
          left: '0.00',
          full: true,
        },
        d0.name,
        [
          [d0.name, true],
          [d2.name, false],
        ],
        [d1.name],
        [
          [d0.name, true],
          [d1.name, true],
        ],
      ],
      'counts.reversed, credits (each note mapped, every value a string, full a boolean, true only for true itself, never a string), reverses and the reversed flag (true only, never another value) pass through, only where the check gives them'
    );

    // A refusal, or any other error: no invoiceNow, the F5 as ever.
    for (const [label, err] of [
      [
        'a refusal',
        new AgentToolError('BUSINESS_RULE_VIOLATION', 'refused (synthetic)', {
          reason: 'INVOICENOW_NO_GST_NUMBER',
        }),
      ],
      ['any other error', new Error('broken (synthetic)')],
    ] as const) {
      AGENT_TOOLS[NAME] = {
        ...tool,
        run: async () => {
          throw err;
        },
      } as typeof tool;
      const out = await view({ period: '2026-Q2' });
      t.deepEqual(
        [
          out.status,
          out.payload.success,
          out.payload.gstF5Return?.form,
          'invoiceNow' in out.payload,
        ],
        [200, true, 'GST F5', false],
        `${label}: the return, no invoiceNow`
      );
    }
  } finally {
    AGENT_TOOLS[NAME] = tool;
    if (saved === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = saved;
  }
  t.end();
});

test('#120 L23: the view gst-f5 for 2025-Q4: its InvoiceNow section reads from 1 November 2025, October’s documents neither listed nor counted; the return counts them', async (t) => {
  // Mutations caught: the floor ignored by the tool; a straddling period
  // read from its own first day; the floor off by a day (31 October
  // counted, or 1 November left out).
  const token = 'test-approver-token-sg-gst-f5-120-l23-0123';
  const saved = process.env.PACIOLI_APPROVER_TOKEN;
  process.env.PACIOLI_APPROVER_TOKEN = token;
  /** As posted before Pacioli kept the identity: no snapshot at all. */
  const older = async (doc: Invoice) => {
    await fyo.db.update(ModelNameEnum.SalesInvoice, {
      name: doc.name!,
      partyLegalRegistrationSnapshot: null,
    });
    await doc.load();
    return doc.name!;
  };
  try {
    // October: one with no stored identity, an SRCA-S one with no number
    // on 31 October; their November counterparts, the first on 1 November.
    await older(await invoice('sales', '2025-10-15', [[500, 'SR']]));
    await invoice('sales', '2025-10-31', [[6000, 'SRCA-S', 2]]);
    const nov1 = await older(
      await invoice('sales', '2025-11-01', [[500, 'SR']])
    );
    const nov3 = (await invoice('sales', '2025-11-03', [[6000, 'SRCA-S', 2]]))
      .name!;
    const q4 = (await handleViewRequest(
      {
        method: 'GET',
        route: 'gst-f5',
        params: {},
        query: { period: '2025-Q4' },
        headers: { authorization: `Bearer ${token}` },
      },
      { getFyo: () => fyo }
    )) as { status: number; payload: Any };
    const r = q4.payload.invoiceNow;
    const codesOf = (name: string) =>
      ((r.documents as Any[]).find((d) => d.name === name)?.lacks ?? []).map(
        (l: Any) => l.code
      );
    t.deepEqual(
      [
        q4.status,
        (r.documents as Any[]).map((d) => d.name),
        r.counts.inScope + r.counts.uncoded + r.counts.outOfScope,
        codesOf(nov1).includes('PARTY_LEGAL_ID_NOT_CONFIRMED'),
        codesOf(nov3).includes('CUSTOMER_GST_NUMBER_NOT_SIGNED'),
      ],
      [200, [nov1, nov3], 2, true, true],
      '2025-Q4: 1 and 3 November listed and counted (1 November’s with the code the page links to the owner’s confirmation); 15 and 31 October neither'
    );
    const fromFloor = (
      await invokeAgentTool(fyo, 'check_invoicenow_readiness', {
        from: '2025-11-01',
        to: '2025-12-31',
        limit: 200,
      })
    ).result as Any;
    t.deepEqual(
      [r.counts.inScope, r.documentsToList],
      [fromFloor.counts.inScope, fromFloor.documentsToList],
      'the section is the check read from 1 November'
    );
    // #120 L24: the section says so: the check's readFrom, passed on as
    // given; never its English readFromText (the page words it).
    const asked = (
      await invokeAgentTool(fyo, 'check_invoicenow_readiness', {
        from: '2025-10-01',
        to: '2025-12-31',
        limit: 200,
      })
    ).result as Any;
    t.deepEqual(
      [
        asked.readFrom,
        r.readFrom,
        'readFromText' in r,
        typeof asked.readFromText,
        JSON.stringify(r).includes(asked.readFromText),
      ],
      ['2025-11-01', '2025-11-01', false, 'string', false],
      '2025-Q4: readFrom 2025-11-01, as the check gives it; no readFromText, nor its words'
    );
    t.deepEqual(
      Object.keys(r).sort(),
      [
        'companyLacks',
        'counts',
        'documents',
        'documentsListed',
        'documentsToList',
        'readFrom',
        'ready',
      ],
      '2025-Q4: readFrom beside what the page uses, and nothing else'
    );
    const fromNov = (
      await handleViewRequest(
        {
          method: 'GET',
          route: 'gst-f5',
          params: {},
          query: { fromDate: '2025-11-01', toDate: '2025-12-31' },
          headers: { authorization: `Bearer ${token}` },
        },
        { getFyo: () => fyo }
      )
    ).payload as Any;
    t.deepEqual(
      [typeof fromNov.invoiceNow, 'readFrom' in fromNov.invoiceNow],
      ['object', false],
      'a period starting on 1 November 2025: no readFrom'
    );
    t.deepEqual(
      [q4.payload.gstF5Return, values(q4.payload.gstF5Return)[1]],
      [await f5({ period: '2025-Q4' }), '25000'],
      'the return itself unchanged: Box 1 counts all four (the floor is InvoiceNow’s, not the F5’s)'
    );
  } finally {
    if (saved === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = saved;
  }
  t.end();
});

test('a Singapore company on the standard chart: zeros, and an issue naming each missing account', async (t) => {
  const other = getTestFyo();
  const sg = offeredCountries().find((c) => c.name === 'Singapore');
  const standard = sg?.charts.find((c) => c !== SG_CHART) as string;
  // Closed whatever happens, so a failure fails instead of hanging.
  try {
    const options = await resolveSetupWizardOptions(other, {
      country: 'Singapore',
      companyName: 'Sample Holdings Pte. Ltd.',
      bankName: BANK,
      chartOfAccounts: standard,
    });
    await setupInstance(':memory:', options, other);
    const r = await f5({ period: '2026-Q2' }, other);
    t.equal(r.registered, false, 'no GST registration number');
    t.deepEqual(
      values(r),
      {
        1: '0',
        2: '0',
        3: '0',
        4: '0',
        5: '0',
        6: '0.00',
        7: '0.00',
        8: '0.00',
        9: '0',
        13: '0',
        17: null,
      },
      `${standard}: every box 0, Box 17 no (no value)`
    );
    t.deepEqual(
      issuesOf(r, 'GST_ACCOUNT_MISSING').map((i: Any) => [i.account, i.box]),
      [
        ['GST-Output', 6],
        ['GST-Input', 7],
      ],
      'each missing account named'
    );
    t.equal(
      issuesOf(r, 'GST_ACCOUNT_MISSING')[0]?.message,
      "This company's chart has no GST-Output account, where Pacioli reads Box 6 (output tax, the GST on sales) from, so Box 6 is 0. Singapore's chart has it. If the company posts that GST to another account, ask the accountant for Box 6."
    );
  } catch (err) {
    t.fail(`${standard}: ${String(err)}`);
  } finally {
    await other.close();
  }
  t.end();
});

test('#133: past-period no-tax discount lowers F5 base from 150 to 140 without rewriting the sale', async (t) => {
  const sale = await invoice(
    'sales',
    '2025-02-15',
    [
      [100, 'ZR'],
      [50, 'ZR'],
    ],
    {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(10),
      discountAfterTax: false,
    }
  );
  const proto = Invoice.prototype;
  const was = proto.storedTaxBaseWay;
  let before: Any;
  try {
    proto.storedTaxBaseWay = async () => 'old';
    before = await f5({ period: '2025-02' });
  } finally {
    proto.storedTaxBaseWay = was;
  }
  t.equal(
    exacts(before)[2],
    '150.00',
    'previous inference: past Box 2 was 150'
  );
  const after = await f5({ period: '2025-02' });
  t.equal(exacts(after)[2], '140.00', 'past Box 2 now includes the discount');
  t.deepEqual(
    issuesOf(after, 'INVOICE_DISCOUNT_GST'),
    [],
    'no false discount issue'
  );
  const listing = (
    await invokeAgentTool(fyo, 'get_sg_gst_listings', { period: '2025-02' })
  ).result as Any;
  t.equal(
    listing.sales.totals.amountExcludingGst,
    '140.00',
    'listings total 140'
  );
  t.ok(
    listing.sales.csv.includes('93.33') && listing.sales.csv.includes('46.67'),
    'listing shares 93.33 / 46.67'
  );
  t.notOk(
    listing.warnings.some(
      (w: Any) => w.code === 'SG_LISTINGS_INVOICE_DISCOUNT'
    ),
    'no false listing warning'
  );
  t.equal(sale.grandTotal!.float, 140, 'posted total remains unchanged');
  t.end();
});

test('#133: SR to ZR full credit has no GST in F5 or listings and leaves 90 outstanding', async (t) => {
  const sale = await invoice('sales', '2025-03-15', [[1000, 'SR']]);
  const note = withReturnReason(await sale.getReturnDoc())!;
  note.date = parseCalendarDate('2025-03-16');
  await note.items![0].set('tax', 'ZR');
  await note.runFormulas();
  await note.sync();
  await note.submit();
  t.equal(note.grandTotal!.float, -1000, 'credit is 1000');
  t.equal(note.taxes!.length, 0, 'no copied 90 GST');
  const r = await f5({ period: '2025-03' });
  t.equal(exacts(r)[6], '90.00', 'original GST remains in Box 6');
  t.equal(exacts(r)[2], '-1000.00', 'credit uses its own zero-rated category');
  const fresh = (await fyo.doc.getDoc('SalesInvoice', sale.name!)) as Invoice;
  t.equal(
    fresh.outstandingAmount!.float,
    90,
    'original tax remains outstanding'
  );
  const listing = (
    await invokeAgentTool(fyo, 'get_sg_gst_listings', { period: '2025-03' })
  ).result as Any;
  t.equal(listing.sales.totals.gst, '90.00', 'listing keeps original GST');
  const before = JSON.stringify(
    await fyo.db.getAllRaw('SalesInvoice', {
      fields: ['name', 'grandTotal', 'outstandingAmount'],
    })
  );
  const audit = (await invokeAgentTool(fyo, 'get_return_tax_audit', {}))
    .result as Any;
  t.ok(
    audit.candidates.some(
      (c: Any) =>
        c.name === note.name &&
        c.categories.includes('TAX_TEMPLATE_CHANGED') &&
        !c.categories.includes('STORED_TAX_DIFFERS')
    ),
    'diagnostic labels intentional recoding without claiming a tax mismatch'
  );
  t.equal(
    JSON.stringify(
      await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'grandTotal', 'outstandingAmount'],
      })
    ),
    before,
    'diagnostic makes no invoice writes'
  );
  t.end();
});

test('#133: read-only audit finds a historical note with copied GST after recoding', async (t) => {
  const sale = await invoice('sales', '2025-04-15', [[1000, 'SR']]);
  const proto = Invoice.prototype;
  const was = proto.returnTermsDifferences;
  let note: Invoice;
  try {
    // Reproduce the old completion, before the changed-terms guard existed.
    proto.returnTermsDifferences = async () => [];
    note = withReturnReason(await sale.getReturnDoc())!;
    note.date = parseCalendarDate('2025-04-16');
    await note.items![0].set('tax', 'ZR');
    await note.runFormulas();
    await note.sync();
    await note.submit();
  } finally {
    proto.returnTermsDifferences = was;
  }
  const snapshot = async () =>
    JSON.stringify({
      notes: await fyo.db.getAllRaw('SalesInvoice', {
        fields: ['name', 'grandTotal', 'outstandingAmount'],
      }),
      ledger: await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['*'],
      }),
    });
  const before = await snapshot();
  const result = (await invokeAgentTool(fyo, 'get_return_tax_audit', {}))
    .result as Any;
  const found = result.candidates.find((c: Any) => c.name === note.name!);
  t.ok(found, 'historical note is named');
  t.deepEqual(
    found.categories,
    ['TAX_TEMPLATE_CHANGED', 'STORED_TAX_DIFFERS'],
    'changed category and inconsistent posted GST are named'
  );
  t.deepEqual(
    Object.keys(found).sort(),
    ['categories', 'name', 'returnAgainst', 'schemaName'],
    'identifiers and categories only'
  );
  t.equal(
    await snapshot(),
    before,
    'posted invoices, tax rows and ledger unchanged'
  );
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
