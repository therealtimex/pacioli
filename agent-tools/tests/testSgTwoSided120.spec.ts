/**
 * Singapore SG9b (issue 120, preview): the two-sided purchase codes TXCA
 * (customer accounting on the buyer's side; its output side IRAS's
 * SRCA-C) and TXRC-TS (reverse charge on imported services and low-value
 * goods; output side SRRC). Each is one template of two rows, GST-Input at
 * +9% and GST-Output at -9%: the supplier is owed the net, and the GST is
 * both output tax and input tax.
 *
 * - Setup makes TXCA, not TXRC-TS; the purchase code list ends ME, TXCA,
 *   TXRC-TS.
 * - create_tax_template: TXRC-TS in setup's exact shape, with a note for
 *   the agent; one row, other accounts, another rate or a third row
 *   refused; a rate below 0 under another name refused, as before, and on
 *   update; TXCA added again to a company without it, with its note, and
 *   refused where the company has it.
 * - Posting: a TXCA purchase credits Creditors with the net, debits the
 *   expense and GST-Input, credits GST-Output; through the approval gate
 *   the signed snapshot and posting show both rows. Without a GST
 *   registration number both codes are refused, as TX is.
 * - The F5: IRAS's Example 1 (GST: Customer Accounting for Prescribed
 *   Goods, 10th ed., 7.3 and 7.4): $10,500 gives Box 1 10,500, Box 6 945,
 *   Box 5 10,500, Box 7 945; Box 13 doesn't move. A TXRC-TS purchase gives
 *   Boxes 1, 5, 6 and 7 and Box 14 yes with its value. Box 14 isn't from
 *   the books without a TXRC-TS template, and is "no" with one unused. A
 *   debit note reverses both, Box 14 negative. A USD purchase gives SGD
 *   figures. The tie holds in every period.
 * - The listings: the purchase with its code and input GST in the purchase
 *   listing; its output side (SRCA-C, SRRC) with the output GST in the
 *   sales listing, so the sales listing adds up to Boxes 1 and 6 and the
 *   purchase listing to Boxes 5 and 7. A TXCA supplier with no Tax ID is
 *   warned of, as a TX one (the verifier's S4-6); a TXRC-TS one isn't.
 * - The tie names TXCA and TXRC-TS only where the company has the
 *   template (Product/UX S4-1 A): TXCA alone after setup, both once TXRC-TS
 *   is added, neither in a company made before SG9b.
 * - update_tax_template reads a template stored in another case ("txca",
 *   before SG9b) as an own template: a rate below 0 is refused (the
 *   verifier's S4-3). The F5's tie doesn't name TXCA for it, in any shape
 *   (sweep-3a2, the delta verifier's S4-c).
 * - Sweep-3a2 (the SG9b verifier's S3-2): in a company made before SG9b,
 *   an own "TXCA" or "TXRC-TS" of another shape (one row, GST-Input at 9%)
 *   isn't the code: its lines are uncoded and named, as before SG9b, out
 *   of Boxes 1 and 5 and the tie's lines; Box 14 stays out of the books;
 *   the tie names neither; the listings give them an empty code.
 *
 * All names, numbers and figures are made up (shared rule 9), except IRAS's
 * Example 1's amounts.
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import {
  SG_GST_PURCHASE_CODES,
  SG_ON_REQUEST_CODES,
  sgGstCodeRows,
} from 'regional/sg';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { decideApproval } from '../approvals';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import {
  SG_PURCHASE_LISTING_COLUMNS,
  SG_SALES_LISTING_COLUMNS,
} from '../tools/sgGstListings';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SG_CHART = 'Singapore - Chart of Accounts';
const fyo: Fyo = getTestFyo();
const who = { agentId: 'sg-two-sided-120', reason: 'SG9b test (synthetic)' };
let seq = 0;
const k = (s: string) => `sg-two-sided-120-${s}-${++seq}`;

const CUSTOMER = 'Sample Customer Pte. Ltd.';
/** A GST-registered supplier of prescribed goods (TXCA). */
const SUPPLIER = 'Sample Phone Distributor Pte. Ltd.';
/** An overseas supplier of services (TXRC-TS). */
const OVERSEAS = 'Sample Overseas Software Ltd.';
const USD_SUPPLIER = 'Sample US Card Maker Inc.';
const ITEM = 'Sample Memory Cards (synthetic)';
const EXPENSE = 'Legal and Professional Fees';
/** A made-up number in the GST registration number's shape. */
const GST_NO = 'M91234567X';
const APPROVER_TOKEN = 'synthetic-sg9b-approver-token-0001';
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

const RATE_HINT =
  'must be a percentage from 0 to 100 as a decimal string with at most 4 decimals, such as "18" or "2.5"';
const BOX_14_NOT_FROM_BOOKS =
  'Reverse charge on imported services and low-value goods: no reverse-charge code is set up (TXRC-TS; the agent adds it with create_tax_template when the owner says the company is under reverse charge).';
const BOX_14_FROM_BOOKS =
  'TXRC-TS lines (reverse charge; their output side is SRRC): answer "yes" when a posted TXRC-TS line falls in the period, else "no"; with yes, their value excluding GST, debit notes negative. The same value is in Boxes 1 and 5.';
const TWO_ROWS = [
  { account: 'GST-Input', rate: '9' },
  { account: 'GST-Output', rate: '-9' },
];

const names: Record<string, string> = {};

const callOn =
  (on: Fyo) =>
  async (tool: string, input: Record<string, unknown>, write = true) =>
    (
      await invokeAgentTool(
        on,
        tool,
        write ? { idempotencyKey: k(tool), ...who, ...input } : input
      )
    ).result as Any;
const call = callOn(fyo);

async function refused(
  tool: string,
  input: Record<string, unknown>,
  on: Fyo = fyo
): Promise<AgentToolError> {
  try {
    await callOn(on)(tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly answered`);
}

const f5 = async (period: string) =>
  await call('get_gst_f5_return', { period }, false);
const listings = async (period: string) =>
  await call('get_sg_gst_listings', { period }, false);

/** A line: [rate, code, quantity]. */
type Line = [number, string, number?];

async function invoice(
  kind: 'sales' | 'purchase',
  party: string,
  date: string,
  lines: Line[],
  fields: Record<string, unknown> = {},
  on: Fyo = fyo
): Promise<Invoice> {
  const sales = kind === 'sales';
  const doc = on.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party,
      date: parseCalendarDate(date),
      ...fields,
      items: lines.map(([rate, tax, quantity]) => ({
        item: ITEM,
        rate: on.pesa(rate),
        quantity: quantity ?? 1,
        tax,
      })),
    } as DocValueMap
  ) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** Each live ledger row as "account Dr x Cr y", sorted. */
async function ledger(name: string, on: Fyo = fyo) {
  const rows = (await on.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: string; credit: string }[];
  return rows
    .map(
      (r) =>
        `${r.account} Dr ${on.pesa(r.debit).float.toFixed(2)} Cr ${on
          .pesa(r.credit)
          .float.toFixed(2)}`
    )
    .sort();
}

const box = (r: Any, n: number) => r.boxes.find((b: Any) => b.box === n);
/** The boxes' figures to type, as given. */
const figures = (r: Any, boxes: number[]) =>
  boxes.map((n) => [n, box(r, n).toEnter]);
/** The tie: books, fromLines and difference per account, and the issue. */
const tieOf = (r: Any) => [
  r.tie.map((a: Any) => [
    a.account,
    a.books,
    a.fromLines,
    a.difference,
    a.differences.length,
  ]),
  r.issues.some((i: Any) => i.code === 'GST_LEDGER_DIFFERS'),
];
const codeRow = (r: Any, code: string) =>
  r.byCode.purchases.find((c: Any) => c.code === code);

/** RFC 4180, the BOM first: rows of cells, without the header. */
function parseCsv(csv: string): string[][] {
  const text = csv.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += c;
  }
  return rows.slice(1);
}
const S = Object.fromEntries(SG_SALES_LISTING_COLUMNS.map((h, i) => [h, i]));
const P = Object.fromEntries(SG_PURCHASE_LISTING_COLUMNS.map((h, i) => [h, i]));
/** A sales listing row: number, customer, amount, GST, code, Credits. */
const saleCells = (r: string[]) => [
  r[S['Invoice number']],
  r[S['Name of customer']],
  r[S['Invoice amount excluding GST ($)']],
  r[S['GST ($), if applicable']],
  r[S['GST code']],
  r[S['Credits']],
];
/** A purchase listing row: number, supplier, amount, GST, code, Credits. */
const purchaseCells = (r: string[]) => [
  r[P['Invoice number / Import permit number']],
  r[P['Name of supplier']],
  r[P['Invoice amount excluding GST ($) / Import CIF value ($)']],
  r[P['GST ($)']],
  r[P['GST code']],
  r[P['Credits']],
];

async function setUp(on: Fyo, companyName: string) {
  const options = await resolveSetupWizardOptions(on, {
    country: 'Singapore',
    companyName,
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  if (options.chartOfAccounts !== SG_CHART)
    throw new Error(`chart: ${String(options.chartOfAccounts)}`);
  await setupInstance(':memory:', options, on);
  const c = callOn(on);
  await c('create_party', { name: CUSTOMER, role: 'Customer' });
  await c('create_party', { name: SUPPLIER, role: 'Supplier' });
  await c('create_party', { name: OVERSEAS, role: 'Supplier' });
  await c('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: EXPENSE,
    tax: null,
  });
}

async function setGstNumber(on: Fyo, value: string) {
  const s = await on.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: value } as DocValueMap);
}

test('setup: a GST-registered Singapore company: TXCA made with its two rows, TXRC-TS not; the purchase codes end ME, TXCA, TXRC-TS', async (t) => {
  await setUp(fyo, 'Sample Two-Sided Pte. Ltd.');
  await setGstNumber(fyo, GST_NO);
  await call('create_party', {
    name: USD_SUPPLIER,
    role: 'Supplier',
    currency: 'USD',
  });
  const txca = await fyo.doc.getDoc(ModelNameEnum.Tax, 'TXCA');
  t.deepEqual(
    ((txca.details ?? []) as Doc[]).map(
      (d) => `${d.account as string} ${Number(d.rate)}`
    ),
    ['GST-Input 9', 'GST-Output -9'],
    'TXCA: GST-Input at 9%, then GST-Output at -9%'
  );
  t.equal(
    await fyo.db.exists(ModelNameEnum.Tax, 'TXRC-TS'),
    false,
    'TXRC-TS: not made (on request only)'
  );
  t.deepEqual(
    [SG_GST_PURCHASE_CODES.slice(-3), [...SG_ON_REQUEST_CODES]],
    [['ME', 'TXCA', 'TXRC-TS'], ['TXRC-TS']],
    'the code list'
  );
  t.deepEqual(
    sgGstCodeRows('TXRC-TS'),
    [
      { account: 'GST-Input', rate: 9 },
      { account: 'GST-Output', rate: -9 },
    ],
    'TXRC-TS’s rows, as the agent must give them'
  );
  t.end();
});

test('posting: a TXCA purchase of $10,500 (IRAS’s Example 1): Creditors at the net, the expense, GST-Input Dr 945, GST-Output Cr 945', async (t) => {
  const doc = await invoice('purchase', SUPPLIER, '2026-03-10', [
    [10500, 'TXCA'],
  ]);
  names.txca = doc.name!;
  t.equal(doc.grandTotal?.float.toFixed(2), '10500.00', 'owed: the net');
  t.deepEqual(
    await ledger(names.txca),
    [
      'Creditors Dr 0.00 Cr 10500.00',
      'GST-Input Dr 945.00 Cr 0.00',
      'GST-Output Dr 0.00 Cr 945.00',
      `${EXPENSE} Dr 10500.00 Cr 0.00`,
    ],
    'both GST rows apart, no round-off'
  );
  t.end();
});

test('F5, IRAS’s Example 1: Box 1 10,500, Box 6 945, Box 5 10,500, Box 7 945; Box 13 doesn’t move; no TXRC-TS template: Box 14 not from the books; the tie holds', async (t) => {
  const r = await f5('2026-03');
  t.deepEqual(
    figures(r, [1, 4, 5, 6, 7, 8, 13]),
    [
      [1, '10500'],
      [4, '10500'],
      [5, '10500'],
      [6, '945.00'],
      [7, '945.00'],
      [8, '0.00'],
      [13, '0'],
    ],
    'S23 Example 1: Box 1 10,500, Box 6 945, Box 5 10,500, Box 7 945; Box 13 0 (a purchase)'
  );
  t.deepEqual(
    [box(r, 1).exact, box(r, 5).exact, box(r, 13).exact, r.box8Direction],
    ['10500.00', '10500.00', '0.00', 'nil'],
    'to the cent'
  );
  const b14 = box(r, 14);
  t.deepEqual(
    [b14.fromBooks, b14.toEnter, b14.exact, b14.answer, b14.source],
    [false, null, null, undefined, BOX_14_NOT_FROM_BOOKS],
    'Box 14 not from the books, the reason reworded'
  );
  t.deepEqual(
    tieOf(r),
    [
      [
        ['GST-Output', '945.00', '945.00', '0.00', 0],
        ['GST-Input', '945.00', '945.00', '0.00', 0],
      ],
      false,
    ],
    'the tie holds: GST-Output against TXCA’s output GST, GST-Input against its input GST'
  );
  t.deepEqual(
    r.tie.map((a: Any) => a.codes),
    [
      ['SR', 'SRLVG', 'TXCA'],
      ['TX', 'TXCA'],
    ],
    'the codes each account is checked against: TXCA, which setup made; not TXRC-TS, which the company hasn’t'
  );
  t.deepEqual(
    codeRow(r, 'TXCA'),
    {
      code: 'TXCA',
      box: 5,
      invoices: 1,
      base: '10500.00',
      gst: '945.00',
      outputGst: '945.00',
      boxes: [1, 5],
    },
    'byCode: TXCA’s value, input GST and output GST, in Boxes 1 and 5'
  );
  t.end();
});

test('create_tax_template: TXRC-TS refused in any other shape (one row, other accounts, another rate, a third row)', async (t) => {
  const two =
    'TXRC-TS is one of the Singapore GST codes. Pacioli reads which side, and which GST return boxes, a line goes to from that name, so a template called TXRC-TS is kept in the shape Pacioli makes it: named TXRC-TS, with two rows, GST-Input at 9% and GST-Output at -9%, in that order, and no payment account. Give it those rows, or give yours another name. Nothing was saved.';
  const cases: [string, Record<string, unknown>[]][] = [
    ['one row', [{ account: 'GST-Input', rate: '9' }]],
    [
      'the accounts the other way round',
      [
        { account: 'GST-Output', rate: '9' },
        { account: 'GST-Input', rate: '-9' },
      ],
    ],
    [
      'another rate',
      [
        { account: 'GST-Input', rate: '8' },
        { account: 'GST-Output', rate: '-8' },
      ],
    ],
    [
      'a third row',
      [...TWO_ROWS, { account: 'Income Tax Payable', rate: '0' }],
    ],
  ];
  for (const [label, details] of cases) {
    const err = await refused('create_tax_template', {
      name: 'TXRC-TS',
      details,
    });
    t.deepEqual(
      [err.code, err.details?.field, err.details?.taxCode, err.message],
      ['VALIDATION_ERROR', 'name', 'RESERVED_NAME', `name: ${two}`],
      `${label}: refused, in words`
    );
  }
  t.equal(
    await fyo.db.exists(ModelNameEnum.Tax, 'TXRC-TS'),
    false,
    'nothing was saved'
  );
  t.end();
});

test('create_tax_template and update_tax_template: a rate below 0 under any other name is refused as before', async (t) => {
  const err = await refused('create_tax_template', {
    name: 'Reverse charge (synthetic)',
    details: TWO_ROWS,
  });
  t.deepEqual(
    [err.code, err.details?.field, err.message],
    ['VALIDATION_ERROR', 'details[1].rate', `details[1].rate: ${RATE_HINT}`],
    'create: on the row’s rate, the pattern’s words'
  );
  await call('create_tax_template', {
    name: 'Own zero (synthetic)',
    details: [{ account: 'GST-Input', rate: '0' }],
  });
  const upd = await refused('update_tax_template', {
    template: 'Own zero (synthetic)',
    details: TWO_ROWS,
  });
  t.deepEqual(
    [upd.code, upd.details?.field],
    ['VALIDATION_ERROR', 'details[1].rate'],
    'update: the same'
  );
  const txca = await refused('create_tax_template', {
    name: 'TXCA',
    details: TWO_ROWS,
  });
  t.deepEqual(
    [txca.details?.taxCode, txca.message],
    [
      'RESERVED_NAME',
      'name: TXCA is one of the Singapore GST codes, and this company already has its template. Use that template, or give yours another name. Nothing was saved.',
    ],
    'TXCA where the company has it: refused'
  );
  t.end();
});

test('F5 before TXRC-TS: still not from the books; then create_tax_template makes TXRC-TS in the exact shape, with the agent’s note; F5: Box 14 “no”', async (t) => {
  const made = await call('create_tax_template', {
    name: 'TXRC-TS',
    details: TWO_ROWS,
  });
  t.deepEqual(
    [
      made.name,
      made.details.map((d: Any) => `${d.account} ${d.rate}`),
      made.reserved,
    ],
    ['TXRC-TS', ['GST-Input 9', 'GST-Output -9'], true],
    'made, as setup would make it, and kept'
  );
  for (const words of [
    'Reverse charge applies only to a business not entitled to full input tax credit, or one that elects to apply it',
    'Box 14 is only for such a business',
    'Treat it as a preview until a Singapore accountant confirms which companies should use it',
  ])
    t.ok(String(made.note).includes(words), `the note: “${words}”`);
  const again = await refused('update_tax_template', {
    template: 'TXRC-TS',
    details: [{ account: 'GST-Input', rate: '9' }],
  });
  t.equal(again.details?.taxCode, 'RESERVED_NAME', 'and not changed');

  const r = await f5('2026-03');
  const b14 = box(r, 14);
  t.deepEqual(
    [b14.fromBooks, b14.answer, b14.toEnter, b14.exact, b14.source],
    [true, 'no', null, null, BOX_14_FROM_BOOKS],
    'the template, no TXRC-TS line: Box 14 “no”, from the books'
  );
  t.deepEqual(
    r.tie.map((a: Any) => a.codes),
    [
      ['SR', 'SRLVG', 'TXCA', 'TXRC-TS'],
      ['TX', 'TXCA', 'TXRC-TS'],
    ],
    'the tie names TXRC-TS now the company has it, in the same period'
  );
  t.deepEqual(
    figures(r, [1, 5, 6, 7]),
    [
      [1, '10500'],
      [5, '10500'],
      [6, '945.00'],
      [7, '945.00'],
    ],
    'the other boxes the same'
  );
  t.end();
});

test('F5, a TXRC-TS purchase beside an SR sale and a TX purchase: Boxes 1, 5, 6 and 7 take it, Box 14 yes with its value; the tie holds', async (t) => {
  names.sale = (
    await invoice('sales', CUSTOMER, '2026-04-08', [[5000, 'SR']])
  ).name!;
  names.tx = (
    await invoice('purchase', SUPPLIER, '2026-04-09', [[1000, 'TX']])
  ).name!;
  const rc = await invoice('purchase', OVERSEAS, '2026-04-10', [
    [2000, 'TXRC-TS'],
  ]);
  names.rc = rc.name!;
  t.deepEqual(
    await ledger(names.rc),
    [
      'Creditors Dr 0.00 Cr 2000.00',
      'GST-Input Dr 180.00 Cr 0.00',
      'GST-Output Dr 0.00 Cr 180.00',
      `${EXPENSE} Dr 2000.00 Cr 0.00`,
    ],
    'TXRC-TS posts as TXCA does'
  );
  const r = await f5('2026-04');
  t.deepEqual(
    figures(r, [1, 4, 5, 6, 7, 8, 13, 14]),
    [
      [1, '7000'],
      [4, '7000'],
      [5, '3000'],
      [6, '630.00'],
      [7, '270.00'],
      [8, '360.00'],
      [13, '5000'],
      [14, '2000'],
    ],
    'Box 1 5,000 + 2,000; Box 5 1,000 + 2,000; Box 6 450 + 180; Box 7 90 + 180; Box 13 the sale only; Box 14 2,000'
  );
  const b14 = box(r, 14);
  t.deepEqual(
    [b14.fromBooks, b14.answer, b14.exact],
    [true, 'yes', '2000.00'],
    'Box 14 yes, to the cent'
  );
  t.deepEqual(
    tieOf(r),
    [
      [
        ['GST-Output', '630.00', '630.00', '0.00', 0],
        ['GST-Input', '270.00', '270.00', '0.00', 0],
      ],
      false,
    ],
    'the tie holds'
  );
  t.deepEqual(
    [codeRow(r, 'TXRC-TS'), [codeRow(r, 'TX').gst, codeRow(r, 'TX').outputGst]],
    [
      {
        code: 'TXRC-TS',
        box: 5,
        invoices: 1,
        base: '2000.00',
        gst: '180.00',
        outputGst: '180.00',
        boxes: [1, 5],
      },
      ['90.00', undefined],
    ],
    'byCode: TXRC-TS with its output GST; TX without'
  );
  t.end();
});

test('F5, a debit note returning the TXRC-TS purchase: both reversed, Box 14 yes with a negative value; the tie holds', async (t) => {
  const rc = (await fyo.doc.getDoc(
    ModelNameEnum.PurchaseInvoice,
    names.rc
  )) as Invoice;
  const note = withReturnReason(await rc.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-05-05'));
  await note.runFormulas();
  await note.sync();
  await note.submit();
  names.note = note.name!;
  t.deepEqual(
    await ledger(names.note),
    [
      'Creditors Dr 2000.00 Cr 0.00',
      'GST-Input Dr 0.00 Cr 180.00',
      'GST-Output Dr 180.00 Cr 0.00',
      `${EXPENSE} Dr 0.00 Cr 2000.00`,
    ],
    'the debit note reverses both rows'
  );
  const r = await f5('2026-05');
  t.deepEqual(
    figures(r, [1, 5, 6, 7, 8, 14]),
    [
      [1, '-2000'],
      [5, '-2000'],
      [6, '-180.00'],
      [7, '-180.00'],
      [8, '0.00'],
      [14, '-2000'],
    ],
    'Boxes 1 and 5 −2,000, Boxes 6 and 7 −180, Box 14 −2,000'
  );
  t.deepEqual(
    [box(r, 14).answer, box(r, 14).exact],
    ['yes', '-2000.00'],
    'Box 14 yes: a TXRC-TS line falls in the period'
  );
  t.deepEqual(
    tieOf(r),
    [
      [
        ['GST-Output', '-180.00', '-180.00', '0.00', 0],
        ['GST-Input', '-180.00', '-180.00', '0.00', 0],
      ],
      false,
    ],
    'the tie holds'
  );
  t.end();
});

test('F5, a USD TXCA purchase: the figures in SGD; the tie holds', async (t) => {
  const usd = await invoice(
    'purchase',
    USD_SUPPLIER,
    '2026-06-10',
    [[8000, 'TXCA']],
    { currency: 'USD', exchangeRate: 1.35 }
  );
  names.usd = usd.name!;
  t.deepEqual(
    await ledger(names.usd),
    [
      'Creditors Dr 0.00 Cr 10800.00',
      'GST-Input Dr 972.00 Cr 0.00',
      'GST-Output Dr 0.00 Cr 972.00',
      `${EXPENSE} Dr 10800.00 Cr 0.00`,
    ],
    'USD 8,000 at 1.35: SGD 10,800, GST 972 each way'
  );
  const r = await f5('2026-06');
  t.deepEqual(
    figures(r, [1, 5, 6, 7, 8]),
    [
      [1, '10800'],
      [5, '10800'],
      [6, '972.00'],
      [7, '972.00'],
      [8, '0.00'],
    ],
    'in SGD'
  );
  t.deepEqual(
    [r.currency, box(r, 14).answer, tieOf(r)[1]],
    ['SGD', 'no', false],
    'SGD; Box 14 no; the tie holds'
  );
  t.end();
});

test('the listings: the purchase with its code and input GST; its output side (SRCA-C, SRRC) in the sales listing with the output GST; the totals are the F5’s boxes', async (t) => {
  const march = await listings('2026-03');
  t.deepEqual(
    [
      parseCsv(march.purchases.csv).map(purchaseCells),
      parseCsv(march.sales.csv).map(saleCells),
    ],
    [
      [[names.txca, SUPPLIER, '10500.00', '945.00', 'TXCA', '']],
      [[names.txca, SUPPLIER, '10500.00', '945.00', 'SRCA-C', '']],
    ],
    'March: TXCA in the purchase listing, its output side SRCA-C in the sales listing, the purchase’s own number and supplier'
  );
  const noNumber = (l: Any) =>
    (l.warnings as Any[]).filter(
      (w) => w.code === 'SG_LISTINGS_SUPPLIER_WITHOUT_GST_NUMBER'
    );
  t.deepEqual(
    noNumber(march),
    [
      {
        code: 'SG_LISTINGS_SUPPLIER_WITHOUT_GST_NUMBER',
        text: `${SUPPLIER} has customer-accounting (TXCA) purchases in this period but no GST registration number in its Tax ID, so the listing leaves the supplier's GST registration number blank on ${names.txca}. Copy the number from the supplier's tax invoice into the supplier's Tax ID, then ask for the listings again. If a supplier isn't GST-registered, its purchases shouldn't be on TXCA: the accountant says which code.`,
        documents: [names.txca],
        parties: [SUPPLIER],
      },
    ],
    'March: a TXCA supplier with no Tax ID is warned of (customer accounting needs a GST-registered supplier)'
  );

  const april = await listings('2026-04');
  const r4 = await f5('2026-04');
  t.deepEqual(
    [
      parseCsv(april.purchases.csv).map(purchaseCells),
      parseCsv(april.sales.csv).map(saleCells),
    ],
    [
      [
        [names.tx, SUPPLIER, '1000.00', '90.00', 'TX', ''],
        [names.rc, OVERSEAS, '2000.00', '180.00', 'TXRC-TS', ''],
      ],
      [
        [names.sale, CUSTOMER, '5000.00', '450.00', 'SR', ''],
        [names.rc, OVERSEAS, '2000.00', '180.00', 'SRRC', ''],
      ],
    ],
    'April: TXRC-TS’s output side SRRC after the sale, in date order'
  );
  t.deepEqual(
    [april.sales.totals, april.purchases.totals],
    [
      {
        amountExcludingGst: box(r4, 1).exact,
        gst: box(r4, 6).exact,
      },
      {
        amountExcludingGst: box(r4, 5).exact,
        gst: box(r4, 7).exact,
      },
    ],
    'the sales listing adds up to Boxes 1 and 6, the purchase listing to Boxes 5 and 7'
  );

  t.deepEqual(
    noNumber(april).map((w: Any) => [w.documents, w.parties]),
    [[[names.tx], [SUPPLIER]]],
    'April: the TX purchase’s supplier only; not the overseas TXRC-TS supplier'
  );
  t.ok(
    noNumber(april)[0].text.includes(
      'has standard-rated (TX) purchases in this period'
    ) && noNumber(april)[0].text.includes("shouldn't be on TX: the accountant"),
    'TX alone: SG8’s words'
  );
  const q2 = noNumber(await listings('2026-Q2'));
  t.deepEqual(
    [
      q2.map((w: Any) => w.documents),
      q2[0].text.includes(
        'have standard-rated (TX) or customer-accounting (TXCA) purchases in this period'
      ),
      q2[0].text.includes("shouldn't be on TX or TXCA: the accountant"),
    ],
    [[[names.tx, names.usd]], true, true],
    'April to June: the TX and the USD TXCA purchases, both kinds named; the TXRC-TS purchase and its debit note not'
  );

  const may = await listings('2026-05');
  t.deepEqual(
    [
      parseCsv(may.purchases.csv).map(purchaseCells),
      parseCsv(may.sales.csv).map(saleCells),
    ],
    [
      [[names.note, OVERSEAS, '-2000.00', '-180.00', 'TXRC-TS', names.rc]],
      [[names.note, OVERSEAS, '-2000.00', '-180.00', 'SRRC', names.rc]],
    ],
    'May: the debit note negative on both, Credits naming the purchase'
  );

  const june = await listings('2026-06');
  const cur = (r: string[], cols: Record<string, number>) => [
    r[cols['Currency']],
    r[cols['Amount excluding GST in currency']],
  ];
  t.deepEqual(
    [
      parseCsv(june.purchases.csv).map((r) => [
        ...purchaseCells(r),
        ...cur(r, P),
      ]),
      parseCsv(june.sales.csv).map((r) => [...saleCells(r), ...cur(r, S)]),
    ],
    [
      [
        [
          names.usd,
          USD_SUPPLIER,
          '10800.00',
          '972.00',
          'TXCA',
          '',
          'USD',
          '8000.00',
        ],
      ],
      [
        [
          names.usd,
          USD_SUPPLIER,
          '10800.00',
          '972.00',
          'SRCA-C',
          '',
          'USD',
          '8000.00',
        ],
      ],
    ],
    'June: in SGD, with the USD amount on both'
  );
  t.end();
});

test('through the approval gate: without a GST number TXCA is refused; TXCA added again to a company without it, with its note; a TXCA purchase’s approval shows both rows', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const gated = getTestFyo({ postingGate: approvalsPostingGate });
  const c = callOn(gated);
  try {
    await setUp(gated, 'Sample Gated Two-Sided Pte. Ltd.');
    const unregistered = await refused(
      'create_draft_purchase_invoice',
      {
        party: SUPPLIER,
        date: '2026-03-10',
        items: [{ item: ITEM, quantity: 1, rate: '12000.00', tax: 'TXCA' }],
      },
      gated
    );
    t.deepEqual(
      [
        unregistered.details?.field,
        unregistered.details?.reason,
        unregistered.details?.tax,
      ],
      ['items[0].tax', 'SG_GST_NOT_REGISTERED', 'TXCA'],
      'no GST registration number: TXCA refused, as TX is'
    );
    await setGstNumber(gated, GST_NO);

    // A company made before SG9b: no TXCA.
    await (await gated.doc.getDoc(ModelNameEnum.Tax, 'TXCA')).delete();
    const older = (
      await invokeAgentTool(gated, 'get_gst_f5_return', { period: '2026-03' })
    ).result as Any;
    t.deepEqual(
      older.tie.map((a: Any) => a.codes),
      [['SR', 'SRLVG'], ['TX']],
      'a company with neither template: the tie names neither'
    );
    // Before SG9b an owner could store "txca": an own template, not the
    // code (the shape and side checks read the name as stored).
    await gated.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name: 'txca',
        details: [{ account: 'GST-Input', rate: 0 }],
      })
      .sync();
    const legacy = await refused(
      'update_tax_template',
      { template: 'txca', details: TWO_ROWS },
      gated
    );
    t.deepEqual(
      [legacy.code, legacy.details?.field, legacy.message],
      ['VALIDATION_ERROR', 'details[1].rate', `details[1].rate: ${RATE_HINT}`],
      'update: "txca" as stored isn’t TXCA, so a rate below 0 is refused'
    );
    t.deepEqual(
      (
        (await gated.doc.getDoc(ModelNameEnum.Tax, 'txca')).details as Doc[]
      ).map((d) => `${d.account as string} ${Number(d.rate)}`),
      ['GST-Input 0'],
      'nothing was changed'
    );
    // Sweep-3a2 (the delta verifier's S4-c): the F5 reads the names as
    // stored too, so "txca" is never TXCA, even in the pack's shape.
    const tieCodes = async () =>
      (
        (
          await invokeAgentTool(gated, 'get_gst_f5_return', {
            period: '2026-03',
          })
        ).result as Any
      ).tie.map((a: Any) => a.codes);
    t.deepEqual(
      await tieCodes(),
      [['SR', 'SRLVG'], ['TX']],
      'F5 with an own "txca": the tie names neither'
    );
    await (await gated.doc.getDoc(ModelNameEnum.Tax, 'txca')).delete();
    await gated.doc
      .getNewDoc(ModelNameEnum.Tax, {
        name: 'txca',
        details: TWO_ROWS.map((r) => ({ ...r, rate: Number(r.rate) })),
      })
      .sync();
    t.deepEqual(
      await tieCodes(),
      [['SR', 'SRLVG'], ['TX']],
      'F5 with "txca" in the pack’s two rows: still neither'
    );
    await (await gated.doc.getDoc(ModelNameEnum.Tax, 'txca')).delete();
    const made = await c('create_tax_template', {
      name: 'TXCA',
      details: TWO_ROWS,
    });
    t.deepEqual(
      [made.name, made.reserved],
      ['TXCA', true],
      'TXCA added again in setup’s shape'
    );
    t.ok(
      String(made.note).includes('for more than S$10,000 before GST'),
      'the note: prescribed goods over S$10,000'
    );

    const bill = await c('create_draft_purchase_invoice', {
      party: SUPPLIER,
      date: '2026-03-10',
      items: [{ item: ITEM, quantity: 2, rate: '6000.00', tax: 'TXCA' }],
    });
    const req = await c('request_approval', {
      schemaName: 'PurchaseInvoice',
      name: bill.name,
    });
    const a = req.approval;
    t.deepEqual(
      (a.snapshot.taxes as Any[]).map((r) => [r.account, r.rate, r.amount]),
      [
        ['GST-Input', '9', '1080.00'],
        ['GST-Output', '-9', '-1080.00'],
      ],
      'the signed snapshot: both tax rows'
    );
    t.deepEqual(
      (a.posting as Any[])
        .map((l) => `${l.account} Dr ${l.debit} Cr ${l.credit}`)
        .sort(),
      [
        'Creditors Dr 0.00 Cr 12000.00',
        'GST-Input Dr 1080.00 Cr 0.00',
        'GST-Output Dr 0.00 Cr 1080.00',
        `${EXPENSE} Dr 12000.00 Cr 0.00`,
      ],
      'the signed posting: both GST rows apart, Creditors at the net'
    );
    await decideApproval(
      gated,
      a.id,
      {
        decision: 'approve',
        approverId: 'sample-human',
        approverKind: 'human',
        reason: 'synthetic check',
      },
      APPROVER_TOKEN
    );
    await c('submit_document', {
      schemaName: 'PurchaseInvoice',
      name: bill.name,
    });
    t.deepEqual(
      await ledger(bill.name, gated),
      [
        'Creditors Dr 0.00 Cr 12000.00',
        'GST-Input Dr 1080.00 Cr 0.00',
        'GST-Output Dr 0.00 Cr 1080.00',
        `${EXPENSE} Dr 12000.00 Cr 0.00`,
      ],
      'posted as approved'
    );
  } finally {
    await gated.close();
    if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
    else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  }
  t.end();
});

test('sweep-3a2: a company made before SG9b with its own one-row TXCA and TXRC-TS: their lines are uncoded and named, out of Boxes 1, 5 and 14 and the tie’s lines; the tie names neither', async (t) => {
  const older = getTestFyo();
  try {
    await setUp(older, 'Sample Older Own-Codes Pte. Ltd.');
    await setGstNumber(older, GST_NO);
    // Before SG9b the names were open: the owner's own TXCA and TXRC-TS,
    // each one row, GST-Input at 9%.
    await (await older.doc.getDoc(ModelNameEnum.Tax, 'TXCA')).delete();
    for (const name of ['TXCA', 'TXRC-TS'])
      await older.doc
        .getNewDoc(ModelNameEnum.Tax, {
          name,
          details: [{ account: 'GST-Input', rate: 9 }],
        })
        .sync();
    const txca = await invoice(
      'purchase',
      SUPPLIER,
      '2026-05-04',
      [[1000, 'TXCA']],
      {},
      older
    );
    const txrc = await invoice(
      'purchase',
      OVERSEAS,
      '2026-05-06',
      [[2000, 'TXRC-TS']],
      {},
      older
    );
    const tx = await invoice(
      'purchase',
      SUPPLIER,
      '2026-05-08',
      [[500, 'TX']],
      {},
      older
    );
    const r = (
      await invokeAgentTool(older, 'get_gst_f5_return', { period: '2026-05' })
    ).result as Any;
    t.deepEqual(
      r.uncodedLines.map((l: Any) => [
        l.name,
        l.line,
        l.tax,
        l.amount,
        l.status,
        l.namedAsCode,
      ]),
      [
        [txca.name, 1, 'TXCA', '1000.00', 'posted', true],
        [txrc.name, 1, 'TXRC-TS', '2000.00', 'posted', true],
      ],
      'each own template’s line is uncoded, named with its template, marked as having the code’s name only (the verifier’s S3-3)'
    );
    const way =
      "It is left out of Box 5. A posted invoice can't be edited: the agent can correct it with a credit note and a new invoice that gives the line its IRAS code (the accountant says which), for the owner to approve.";
    t.deepEqual(
      r.issues
        .filter((i: Any) => i.code === 'LINE_NOT_SG_GST_CODE')
        .map((i: Any) => i.message),
      [
        `Purchase ${txca.name}, line 1 (1000.00) is on the tax template "TXCA", which isn't the IRAS code TXCA: its rows aren't the pack's: GST-Input at 9%, then GST-Output at -9%, with no payment account. ${way}`,
        `Purchase ${txrc.name}, line 1 (2000.00) is on the tax template "TXRC-TS", which isn't the IRAS code TXRC-TS: its rows aren't the pack's: GST-Input at 9%, then GST-Output at -9%, with no payment account. ${way}`,
      ],
      'the issue says the template isn’t the code, and why'
    );
    t.deepEqual(
      figures(r, [1, 5, 6, 7]),
      [
        [1, '0'],
        [5, '500'],
        [6, '0.00'],
        [7, '315.00'],
      ],
      'Boxes 1 and 5 leave them out; Box 7 is GST-Input’s movement, theirs included, as before SG9b'
    );
    t.deepEqual(
      ['TXCA', 'TXRC-TS'].map((c) => codeRow(r, c).invoices),
      [0, 0],
      'byCode: no TXCA or TXRC-TS line'
    );
    const b14 = box(r, 14);
    t.deepEqual(
      [b14.fromBooks, b14.toEnter, b14.answer, b14.source],
      [false, null, undefined, BOX_14_NOT_FROM_BOOKS],
      'an own TXRC-TS: Box 14 stays out of the books'
    );
    t.deepEqual(
      r.tie.map((a: Any) => a.codes),
      [['SR', 'SRLVG'], ['TX']],
      'the tie names neither'
    );
    t.deepEqual(
      [tieOf(r), r.tie[1].differences.map((d: Any) => [d.name, d.amount])],
      [
        [
          [
            ['GST-Output', '0.00', '0.00', '0.00', 0],
            ['GST-Input', '315.00', '45.00', '270.00', 2],
          ],
          true,
        ],
        [
          [txca.name, '90.00'],
          [txrc.name, '180.00'],
        ],
      ],
      'their input GST isn’t from TX lines: the tie names both documents, as before SG9b'
    );
    const l = (
      await invokeAgentTool(older, 'get_sg_gst_listings', { period: '2026-05' })
    ).result as Any;
    t.deepEqual(
      [parseCsv(l.purchases.csv).map(purchaseCells), l.sales.rows],
      [
        [
          [txca.name, SUPPLIER, '1000.00', '90.00', '', ''],
          [txrc.name, OVERSEAS, '2000.00', '180.00', '', ''],
          [tx.name, SUPPLIER, '500.00', '45.00', 'TX', ''],
        ],
        0,
      ],
      'the listings: an empty code, as the F5 reads them; no output side in the sales listing'
    );
  } finally {
    await older.close();
  }
  t.end();
});

test('close', async (t) => {
  await fyo.close();
  t.end();
});
