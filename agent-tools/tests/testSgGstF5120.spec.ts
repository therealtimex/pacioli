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
 * 8 46.84 (payable), 13 1883 (1883.83). All 21 rows, 9 to 12 and 14 to 21
 * not from the books.
 *
 * 2026-10, on its own: discounts. An SR 1000 sale with an invoice-level
 * discount of 100 before tax, and a TX 200 purchase with a discount of 20
 * after tax (each INVOICE_DISCOUNT_GST); an SR 500 sale with a 10% line
 * discount before tax (its base is 450: no issue).
 * 2026-11, on its own: a journal entry taking 100.75 off Sales Income
 * (Box 13 −100, the cents dropped toward zero).
 * 2026-09, on its own: loyalty points. An SR 1000 sale earns them; an SR
 * 200 sale posted before #122 redeems 50, worth 50.00 (INVOICE_LOYALTY_GST;
 * the boxes as charged); one posted since redeems 40, off its GST base.
 * 2027-02: #122's row 1, an invoice discount of 100 on 1,000: Box 1 900,
 * Box 6 81.00, no issue.
 * 2026-08 is claimable (Box 8 −15.00), 2024-01 nil.
 *
 * Also: `registered` false with a blank GST number (the boxes the same);
 * `ended` against the company's today (given, through gstF5ReturnOf).
 * The view gst-f5 answers the same as the tool.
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
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError, httpStatusFor } from '../errors';
import { invokeAgentTool } from '../invoke';
import { GST_F5_PREVIEW_NOTE, gstF5ReturnOf } from '../tools/sgGstF5';
import { handleViewRequest } from '../viewHttp';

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
  if (!draft) await doc.submit();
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
  const note = (await big.getReturnDoc()) as Invoice;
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
      13: '1883',
    },
    'the figures to enter: 300.50 is 300 and 1883.83 is 1883 (not rounded); Box 4 is 983 + 500 + 300; the draft’s SR 777 in none'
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
      13: '1883.83',
    },
    'the books’ amounts to the cent'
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
      [9, false],
      [10, false],
      [11, false],
      [12, false],
      [13, true],
      [14, false],
      [15, false],
      [16, false],
      [17, false],
      [18, false],
      [19, false],
      [20, false],
      [21, false],
    ],
    'all 21 rows in IRAS’s order; 9 to 12 and 14 to 21 not from the books'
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
    ],
    'purchases'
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
      "which isn't one of the IRAS codes for sales (SR, ZR, ES33, ESN33, OS)"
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

test('2026-09: points redeemed since #122 come off Box 1 and 6; a sale that redeemed them before is an issue', async (t) => {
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
  const redeem = async (date: string, points: number) => {
    const name = (
      await write('create_draft_sales_invoice', {
        party: CUSTOMER,
        date,
        items: [{ item: ITEM, quantity: 1, rate: '200.00', tax: 'SR' }],
        redeemLoyaltyPoints: points,
      })
    ).name as string;
    const doc = await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, name);
    await doc.submit();
    return doc;
  };
  const old = await postedBefore122(() => redeem('2026-09-10', 50));
  const redeemed = old.name!;
  t.deepEqual(
    [old.redeemLoyaltyPoints, old.loyaltyPoints],
    [true, 50],
    'a sale posted before #122 redeems 50 points'
  );
  const fresh = await redeem('2026-09-20', 40);
  t.equal(
    (fresh.grandTotal as { float: number }).float.toFixed(2),
    '178.00',
    'one posted since redeems 40: the customer pays 218.00 − 40.00'
  );
  const r = await f5({ period: '2026-09' });
  const v = values(r);
  t.deepEqual(
    [v[1], exacts(r)[1], v[6], v[8]],
    ['1363', '1363.30', '122.70', '122.70'],
    'Box 1: 1000 + 200 (before #122, on the full line) + 163.30 (200 less the 36.70 of the 40.00 points before GST); Box 6: 90 + 18 + 14.70'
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
    'only the sale posted before #122 named; the earning sale and the one posted since not'
  );
  t.notOk(
    loyalty.some((i: Any) => i.name === earned || i.name === fresh.name),
    'earning points is no issue, nor points redeemed since #122'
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
        13: '0',
      },
      `${standard}: every box 0`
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

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
