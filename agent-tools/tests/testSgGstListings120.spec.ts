/**
 * Singapore SG8 (issue 120): get_sg_gst_listings, IRAS's GST sales and
 * purchase listings as CSV (agent-tools/tools/sgGstListings.ts), on a
 * synthetic Singapore company on its own chart, GST-registered.
 *
 * 2026-Q2. Sales:
 * - SR 1000 (ten at 100, its line described 'Sample consulting, "phase
 *   1"'), to a customer named with a comma and quotes;
 * - SR 1000 less a 10% line discount (900, GST 81);
 * - ZR USD 1000 at 1.35 (SGD 1350) to an overseas customer whose address
 *   is in the United States;
 * - ES33 200 and ESN33 100.50 on one invoice; OS 70 and a line of 20 with
 *   no GST code on another;
 * - ZR 500 to a customer with no address (no destination: a warning);
 * - a credit note against the first sale, one returned: SR −100, GST −9.
 * Purchases: TX 600 (GST 54) from a supplier with a Tax ID; TX 300 (GST
 * 27) and ZP 200 from one without; 100 on the owner's own "BL" template,
 * 9% on GST-Input (GST 9; not one of SG4's codes).
 * Left out: an SR 400 sale submitted then cancelled; a draft of SR 777 with
 * a line of 5 with no GST code (not named in the warnings either).
 *
 * Against SG7's F5 for the quarter, each box's exact amount: SR = Box 1
 * (1800.00), ZR = Box 2 (1850.00), ES33 + ESN33 = Box 3 (300.50), TX + ZP
 * = Box 5 (1100.00), SR GST = Box 6 (162.00), every purchase line's GST =
 * Box 7 (90.00). Box 7 includes the BL line's 9.00, posted on GST-Input,
 * which Box 5 leaves out with its base: the F5 names it in its tie.
 *
 * 2026-07 alone: a USD invoice of two ZR lines of 10.01 at 1.3333 posts
 * 13.35 each (26.70); the F5's Box 2 rounds their sum, 26.69. The rows add
 * up to the ledger, a cent above Box 2: the conversion's rounding.
 * 2026-10 alone: an SR 600 and ZR 400 sale with an invoice-level discount
 * of 100, as saved before SG4b: rows 540 and 360 (what was posted), where
 * Boxes 1 and 2 keep 600 and 400; named in a warning.
 * 2026-09 alone: a sale that redeems 50 loyalty points is listed at its 200,
 * as the F5 counts it (GST charged on the full line; whether the points
 * count as a discount is the accountant's to confirm, as the F5 says).
 *
 * SG8b (the verifier's S3s):
 * - apportion, the split, on a fixed table and on generated cases (a fixed
 *   seed): the shares add up exactly, none a unit or more from its exact
 *   share, none against its sign, mixed-sign and all-zero weights included.
 * - 2026-08 alone: one sale of ten SR lines at 0.06 (GST 0.0054 each, 0.05
 *   posted): a cent on each of the first five rows, none below zero.
 * - 2026-11 alone: a TX purchase of 2 at 150 and a debit note returning
 *   one: -150.00 and GST -13.50 on its own date and number, Credits naming
 *   the purchase; TX = Box 5 (150.00), the purchase GST = Box 7 (13.50).
 * - 2026-12 alone: a JPY invoice of three ZR lines of ¥3333 at 0.0091: the
 *   yen amounts in whole yen (3333, not 3333.00), the SGD rows (30.33 each)
 *   adding up to its posting.
 *
 * SG8c (the SG8b verdict's notes); no figure above moved, the July USD
 * invoice gains its conversion warning:
 * - splitOverLines, the rows' split: same-sign weights as apportion; mixed
 *   signs from each line's own rounded amount, the difference spread by
 *   size (a fixed table and generated cases); toPosted, the check against
 *   the posting rounded to the cent.
 * - 2026-01 alone: one sale of SR 100, SR −100 and SR 0.06: GST rows 9.00,
 *   −9.00 and 0.01, each within a cent of its line's own GST.
 * - 2026-02 alone: sale lines on an owner's GST-Output template and a
 *   purchase line on BL, one warning with a sentence for each side.
 * - 2026-03, by week: a JPY invoice with a ¥200 invoice-level discount saved
 *   before SG4b (¥934, 933, 933, a leftover yen); a USD invoice of four
 *   lines at 1.3356 (rows 5.36, Box 2 5.34: "up to 2 cents"); two sales
 *   posted before rounding (Invoice.minorUnitDecimals set aside), their
 *   ledgers with fractions of a cent: one keeps its per-code split, one
 *   re-splits, in SGD so with no conversion warning.
 *
 * Sweep-3a (the SG8c verdict's notes), in 2025 so no figure above moves:
 * - 2025-01: an SGD invoice saved before SG4b, lines of 100 and −50 and a
 *   discount of 10: rows 93.33 and −53.33, the discount spread by size.
 * - 2025-02: a USD invoice saved before SG4b, lines of 100 and −99 and a
 *   discount of 0.50: its USD cells 99.75 and −99.25, from each line's own.
 * - 2025-03: an invoice posted after postedBeforeRounding rounds as usual.
 * - 2025-04 and 2025-05: current USD invoices with an invoice-level
 *   discount before tax, and one after tax: the line bases already carry
 *   it, so the USD cells take it once (93.33 and 46.67, adding up to
 *   140.00), not twice.
 * - 2025-06: a line with no template and its own 20% discount, in SGD and
 *   in USD: less it once (40.00), the SR row as posted and in Box 1.
 * - 2025-07: a USD invoice saved before SG4b with a discount after tax
 *   and a line discount: the foreign total less both, once (86.07 and
 *   43.03).
 *
 * All names, numbers and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import {
  openTillSession,
  unpostedSessionsOf,
} from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { formatUnits, parseUnits, roundHalfAwayFromZero } from '../decimal';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { GST_F5_PREVIEW_NOTE, gstF5ReturnOf } from '../tools/sgGstF5';
import { apportion, splitOverLines, toPosted } from '../tools/sgGstListings';
import { submitAsBeforeGstn } from './sgBeforeGstn';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo();
const who = { agentId: 'sg-gst-listings-120', reason: 'SG8 test (synthetic)' };
let seq = 0;
const k = (s: string) => `sg-gst-listings-120-${s}-${++seq}`;

const CUSTOMER = 'Sample Customer, "Local" Pte. Ltd.';
const USD_CUSTOMER = 'Sample Overseas Inc. (synthetic)';
const SHIP_CUSTOMER = 'Sample Ship Chandler Pte. Ltd.';
const SUPPLIER = 'Sample Supplier Pte. Ltd.';
const SUPPLIER_NO = 'Sample Unnumbered Supplier (synthetic)';
const ITEM = 'Sample Consulting (synthetic)';
const DESCRIBED = 'Sample consulting, "phase 1"';
/** Made-up numbers in the GST registration number's shape. */
const GST_NO = 'M91234567X';
const SUPPLIER_GST_NO = '201912345K';

const SALES_HEADER = [
  'Invoice date',
  'Invoice number',
  'Name of customer',
  'Description',
  'Invoice amount excluding GST ($)',
  'GST ($), if applicable',
  'Destination of goods (for exports)',
  'GST code',
  'Currency',
  'Amount excluding GST in currency',
  'Credits',
];
const PURCHASE_HEADER = [
  'Invoice date / Import permit date',
  'Invoice number / Import permit number',
  'Name of supplier',
  "Supplier's GST registration number",
  'Description',
  'Invoice amount excluding GST ($) / Import CIF value ($)',
  'GST ($)',
  'GST code',
  'Currency',
  'Amount excluding GST in currency',
  'Credits',
];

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

const listings = async (input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, 'get_sg_gst_listings', input)).result as Any;

const f5 = (input: Record<string, unknown>) =>
  gstF5ReturnOf({ fyo } as Any, input as Any) as Promise<Any>;

async function refusal(input: Record<string, unknown>) {
  try {
    await listings(input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error('get_sg_gst_listings unexpectedly answered');
}

/** A line: [rate, code, quantity, the line's other fields]. */
type Line = [number, string, number?, Record<string, unknown>?];

async function invoice(
  kind: 'sales' | 'purchase',
  party: string,
  date: string,
  lines: Line[],
  fields: Record<string, unknown> = {},
  draft = false
): Promise<Invoice> {
  const doc = fyo.doc.getNewDoc(
    kind === 'sales'
      ? ModelNameEnum.SalesInvoice
      : ModelNameEnum.PurchaseInvoice,
    {
      party,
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

/**
 * As SG7's spec: a file saved before SG4b refused invoice-level discounts,
 * and before #122 the GST was on the lines before them (Invoice.taxBaseWay
 * 'old') while `fn` saves and posts.
 */
async function savedBeforeSg4b<T>(fn: () => Promise<T>): Promise<T> {
  const settings = fyo.singles.SystemSettings!;
  const was = settings.countryCode;
  const proto = Invoice.prototype as { taxBaseWay: Invoice['taxBaseWay'] };
  const way = proto.taxBaseWay;
  settings.countryCode = 'zz';
  proto.taxBaseWay = async function (this: Invoice) {
    return this.keepsStoredAmounts ? await way.call(this) : 'old';
  };
  try {
    return await fn();
  } finally {
    settings.countryCode = was;
    proto.taxBaseWay = way;
  }
}

/**
 * As an invoice posted before Pacioli rounded its postings (Spike 02), or
 * in Frappe Books: Invoice.minorUnitDecimals set aside in memory while it
 * posts, so its lines, tax row and ledger keep their fractions of a cent.
 */
async function postedBeforeRounding<T>(fn: () => Promise<T>): Promise<T> {
  // Not cached (verifier S4-3 on SG8c): only its prototype is read.
  let proto = Object.getPrototypeOf(
    fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {}, false)
  );
  while (!Object.prototype.hasOwnProperty.call(proto, 'minorUnitDecimals'))
    proto = Object.getPrototypeOf(proto);
  const was = Object.getOwnPropertyDescriptor(proto, 'minorUnitDecimals')!;
  Object.defineProperty(proto, 'minorUnitDecimals', {
    configurable: true,
    get: () => undefined,
  });
  try {
    return await fn();
  } finally {
    Object.defineProperty(proto, 'minorUnitDecimals', was);
  }
}

/** A document's ledger amounts on `account`, credit − debit, unrounded. */
async function ledgerOf(schemaName: string, name: string, account: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      referenceType: schemaName,
      referenceName: name,
      account,
      reverted: false,
    },
  })) as { debit: unknown; credit: unknown }[];
  return rows.map((x) =>
    formatUnits(
      (parseUnits(String(x.credit ?? 0)) ?? 0n) -
        (parseUnits(String(x.debit ?? 0)) ?? 0n)
    )
  );
}

/** ["a", "b"] → "a and b", as the warnings list documents. */
const listedNames = (xs: string[]) =>
  xs.length <= 1
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`;

/** RFC 4180, the BOM first: rows of cells. Throws on a malformed file. */
function parseCsv(csv: string): string[][] {
  if (!csv.startsWith('\uFEFF')) throw new Error('no BOM');
  const text = csv.slice(1);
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
    } else if (c === '\n' || c === '\r') throw new Error('a bare line end');
    else cell += c;
  }
  if (quoted || cell !== '' || row.length) throw new Error('no final CRLF');
  return rows;
}

const SALES_COL = Object.fromEntries(SALES_HEADER.map((h, i) => [h, i]));
const PURCHASE_COL = Object.fromEntries(PURCHASE_HEADER.map((h, i) => [h, i]));

/** The listing's rows without the header, checking the header first. */
function body(csv: string, header: string[]): string[][] {
  const [head, ...rows] = parseCsv(csv);
  if (head.join('|') !== header.join('|'))
    throw new Error(`header: ${head.join('|')}`);
  return rows;
}

const cents = (s: string) => Math.round(Number(s) * 100);
const asMoney = (c: number) => (c / 100).toFixed(2);

/** The sum of `col` over the rows `keep` keeps, as "0.00". */
function sumOf(
  rows: string[][],
  col: number,
  keep: (r: string[]) => boolean = () => true
) {
  return asMoney(rows.filter(keep).reduce((a, r) => a + cents(r[col]), 0));
}

/**
 * A document's posted figures, read here from the ledger: excluding GST
 * (the party account's movement less the GST account's) and its GST.
 */
async function postedOf(
  schemaName: string,
  name: string
): Promise<[string, string]> {
  const sales = schemaName === ModelNameEnum.SalesInvoice;
  const account = (await fyo.getValue(schemaName, name, 'account')) as string;
  const gstAccount = sales ? 'GST-Output' : 'GST-Input';
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: {
      referenceType: schemaName,
      referenceName: name,
      reverted: false,
    },
  })) as { account: string; debit: unknown; credit: unknown }[];
  let party = 0;
  let gst = 0;
  for (const r of rows) {
    const dr = cents(String(r.debit ?? 0)) - cents(String(r.credit ?? 0));
    if (r.account === account) party += sales ? dr : -dr;
    if (r.account === gstAccount) gst += sales ? -dr : dr;
  }
  return [asMoney(party - gst), asMoney(gst)];
}

test('setup: a Singapore company on its own chart, GST-registered, its customers, suppliers, an item and an owner’s own "BL" template', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: 'Sample Listings Pte. Ltd.',
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('set_party_contact', {
    party: CUSTOMER,
    address: {
      addressLine1: '12 Sample Road',
      city: 'Singapore',
      postalCode: '000000',
      country: 'Singapore',
    },
  });
  await write('create_party', {
    name: USD_CUSTOMER,
    role: 'Customer',
    currency: 'USD',
  });
  await write('set_party_contact', {
    party: USD_CUSTOMER,
    address: {
      addressLine1: '1 Sample Avenue',
      city: 'Sample City',
      postalCode: '00000',
      country: 'United States',
    },
  });
  await write('create_party', { name: SHIP_CUSTOMER, role: 'Customer' });
  await write('create_party', {
    name: SUPPLIER,
    role: 'Supplier',
    taxId: SUPPLIER_GST_NO,
  });
  await write('create_party', { name: SUPPLIER_NO, role: 'Supplier' });
  await write('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  await write('create_tax_template', {
    name: 'BL',
    details: [{ account: 'GST-Input', rate: '9' }],
  });
  t.equal(
    await fyo.getValue(ModelNameEnum.Party, SUPPLIER, 'taxId'),
    SUPPLIER_GST_NO,
    'the supplier’s Tax ID'
  );
  t.end();
});

test('2026-Q2: invoices, a credit note, a cancelled sale and a draft posted', async (t) => {
  const first = await invoice('sales', CUSTOMER, '2026-04-06', [
    [100, 'SR', 10, { description: DESCRIBED }],
  ]);
  names.s1 = first.name!;
  names.s2 = (
    await invoice('sales', CUSTOMER, '2026-04-13', [
      [1000, 'SR', 1, { itemDiscountPercent: 10 }],
    ])
  ).name!;
  names.s3 = (
    await invoice('sales', USD_CUSTOMER, '2026-04-20', [[1000, 'ZR']], {
      exchangeRate: 1.35,
    })
  ).name!;
  names.p1 = (
    await invoice('purchase', SUPPLIER, '2026-04-08', [[600, 'TX']])
  ).name!;
  names.s4 = (
    await invoice('sales', CUSTOMER, '2026-05-04', [
      [200, 'ES33'],
      [100.5, 'ESN33'],
    ])
  ).name!;
  names.s5 = (
    await invoice('sales', CUSTOMER, '2026-05-11', [
      [70, 'OS'],
      [20, ''],
    ])
  ).name!;
  names.s6 = (
    await invoice('sales', SHIP_CUSTOMER, '2026-05-18', [[500, 'ZR']])
  ).name!;
  names.p2 = (
    await invoice('purchase', SUPPLIER_NO, '2026-05-06', [[300, 'TX']])
  ).name!;
  names.p3 = (
    await invoice('purchase', SUPPLIER_NO, '2026-05-20', [[200, 'ZP']])
  ).name!;
  names.p4 = (
    await invoice('purchase', SUPPLIER, '2026-05-27', [[100, 'BL']])
  ).name!;
  const cancelled = await invoice('sales', CUSTOMER, '2026-05-15', [
    [400, 'SR'],
  ]);
  await cancelled.cancel();
  names.cancelled = cancelled.name!;
  const note = withReturnReason(await first.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-06-15'));
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  names.note = note.name!;
  names.draft = (
    await invoice(
      'sales',
      CUSTOMER,
      '2026-06-05',
      [
        [777, 'SR'],
        [5, ''],
      ],
      {},
      true
    )
  ).name!;
  t.equal(note.grandTotal?.float.toFixed(2), '-109.00', 'the credit note');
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

test('the CSVs: IRAS’s columns verbatim and in order, then the four extras; a BOM, CRLF, a comma and quotes quoted', async (t) => {
  const r = await listings({ period: '2026-Q2' });
  for (const [which, csv, header] of [
    ['sales', r.sales.csv, SALES_HEADER],
    ['purchases', r.purchases.csv, PURCHASE_HEADER],
  ] as [string, string, string[]][]) {
    t.ok(csv.startsWith('\uFEFF'), `${which}: a BOM first`);
    t.equal(
      csv.slice(1, csv.indexOf('\r\n')),
      header.map((h) => (h.includes(',') ? `"${h}"` : h)).join(','),
      `${which}: the header line exactly, a heading with a comma quoted`
    );
    t.deepEqual(parseCsv(csv)[0], header, `${which}: the columns in order`);
    t.ok(csv.endsWith('\r\n'), `${which}: CRLF after the last row`);
    t.notOk(
      csv.replace(/\r\n/g, '').includes('\n') ||
        csv.replace(/\r\n/g, '').includes('\r'),
      `${which}: no bare line end`
    );
  }
  t.ok(
    r.sales.csv.includes(`,"Sample Customer, ""Local"" Pte. Ltd.",`),
    'a party name with a comma and quotes is quoted, its quotes doubled'
  );
  t.ok(
    r.sales.csv.includes(`,"Sample consulting, ""phase 1""",`),
    'so is a description with a comma and quotes'
  );
  t.end();
});

test('2026-Q2: the sales listing, one row per posted line', async (t) => {
  const r = await listings({ period: '2026-Q2' });
  const rows = body(r.sales.csv, SALES_HEADER);
  const sgd = (
    date: string,
    name: string,
    party: string,
    description: string,
    amount: string,
    gst: string,
    destination: string,
    code: string,
    credits = ''
  ) => [
    date,
    name,
    party,
    description,
    amount,
    gst,
    destination,
    code,
    'SGD',
    '',
    credits,
  ];
  t.deepEqual(
    rows,
    [
      sgd(
        '2026-04-06',
        names.s1,
        CUSTOMER,
        DESCRIBED,
        '1000.00',
        '90.00',
        '',
        'SR'
      ),
      sgd('2026-04-13', names.s2, CUSTOMER, ITEM, '900.00', '81.00', '', 'SR'),
      [
        '2026-04-20',
        names.s3,
        USD_CUSTOMER,
        ITEM,
        '1350.00',
        '0.00',
        'United States',
        'ZR',
        'USD',
        '1000.00',
        '',
      ],
      sgd('2026-05-04', names.s4, CUSTOMER, ITEM, '200.00', '0.00', '', 'ES33'),
      sgd(
        '2026-05-04',
        names.s4,
        CUSTOMER,
        ITEM,
        '100.50',
        '0.00',
        '',
        'ESN33'
      ),
      sgd('2026-05-11', names.s5, CUSTOMER, ITEM, '70.00', '0.00', '', 'OS'),
      sgd('2026-05-11', names.s5, CUSTOMER, ITEM, '20.00', '0.00', '', ''),
      sgd(
        '2026-05-18',
        names.s6,
        SHIP_CUSTOMER,
        ITEM,
        '500.00',
        '0.00',
        '',
        'ZR'
      ),
      sgd(
        '2026-06-15',
        names.note,
        CUSTOMER,
        DESCRIBED,
        '-100.00',
        '-9.00',
        '',
        'SR',
        names.s1
      ),
    ],
    'by date: the line discount off its base; USD in SGD with its USD amount and the customer’s country on ZR; the uncoded line with an empty code; the credit note negative on its own date and number, Credits naming the sale'
  );
  t.deepEqual(
    [r.sales.rows, r.sales.totals],
    [9, { amountExcludingGst: '4040.50', gst: '162.00' }],
    'the row count and totals'
  );
  t.notOk(
    rows.some((row) => [names.cancelled, names.draft].includes(row[1])),
    'the cancelled sale and the draft are absent'
  );
  t.end();
});

test('2026-Q2: the purchase listing, the supplier’s Tax ID as it stands', async (t) => {
  const r = await listings({ period: '2026-Q2' });
  const rows = body(r.purchases.csv, PURCHASE_HEADER);
  t.deepEqual(
    rows,
    [
      [
        '2026-04-08',
        names.p1,
        SUPPLIER,
        SUPPLIER_GST_NO,
        ITEM,
        '600.00',
        '54.00',
        'TX',
        'SGD',
        '',
        '',
      ],
      [
        '2026-05-06',
        names.p2,
        SUPPLIER_NO,
        '',
        ITEM,
        '300.00',
        '27.00',
        'TX',
        'SGD',
        '',
        '',
      ],
      [
        '2026-05-20',
        names.p3,
        SUPPLIER_NO,
        '',
        ITEM,
        '200.00',
        '0.00',
        'ZP',
        'SGD',
        '',
        '',
      ],
      [
        '2026-05-27',
        names.p4,
        SUPPLIER,
        SUPPLIER_GST_NO,
        ITEM,
        '100.00',
        '9.00',
        '',
        'SGD',
        '',
        '',
      ],
    ],
    'blank where the supplier has no Tax ID; the BL line (not one of SG4’s codes) with an empty code'
  );
  t.deepEqual(
    [r.purchases.rows, r.purchases.totals],
    [4, { amountExcludingGst: '1200.00', gst: '90.00' }],
    'the row count and totals'
  );
  t.end();
});

test('2026-Q2: each document’s rows add up exactly to what it posted, read from the ledger', async (t) => {
  const r = await listings({ period: '2026-Q2' });
  for (const [schemaName, csv, header, col] of [
    [ModelNameEnum.SalesInvoice, r.sales.csv, SALES_HEADER, SALES_COL],
    [
      ModelNameEnum.PurchaseInvoice,
      r.purchases.csv,
      PURCHASE_HEADER,
      PURCHASE_COL,
    ],
  ] as [string, string, string[], Record<string, number>][]) {
    const rows = body(csv, header);
    const amountCol =
      col[header[schemaName === ModelNameEnum.SalesInvoice ? 4 : 5]];
    const gstCol =
      col[header[schemaName === ModelNameEnum.SalesInvoice ? 5 : 6]];
    const docs = [...new Set(rows.map((row) => row[1]))];
    for (const name of docs) {
      const mine = (row: string[]) => row[1] === name;
      t.deepEqual(
        [sumOf(rows, amountCol, mine), sumOf(rows, gstCol, mine)],
        await postedOf(schemaName, name),
        `${name}: its rows add up to its posting`
      );
    }
  }
  t.end();
});

test('2026-Q2: against SG7’s F5 for the same quarter, each box’s exact amount', async (t) => {
  const r = await listings({ period: '2026-Q2' });
  const ret = await f5({ period: '2026-Q2' });
  const exact = (box: number) =>
    ret.boxes.find((b: Any) => b.box === box).exact;
  const sales = body(r.sales.csv, SALES_HEADER);
  const purchases = body(r.purchases.csv, PURCHASE_HEADER);
  const sale = (codes: string[]) => (row: string[]) =>
    codes.includes(row[SALES_COL['GST code']]);
  const bought = (codes: string[]) => (row: string[]) =>
    codes.includes(row[PURCHASE_COL['GST code']]);
  const sAmount = SALES_COL['Invoice amount excluding GST ($)'];
  const sGst = SALES_COL['GST ($), if applicable'];
  const pAmount =
    PURCHASE_COL['Invoice amount excluding GST ($) / Import CIF value ($)'];
  const pGst = PURCHASE_COL['GST ($)'];
  t.deepEqual(
    {
      1: sumOf(sales, sAmount, sale(['SR'])),
      2: sumOf(sales, sAmount, sale(['ZR'])),
      3: sumOf(sales, sAmount, sale(['ES33', 'ESN33'])),
      5: sumOf(purchases, pAmount, bought(['TX', 'ZP'])),
      6: sumOf(sales, sGst, sale(['SR'])),
      7: sumOf(purchases, pGst),
    },
    {
      1: exact(1),
      2: exact(2),
      3: exact(3),
      5: exact(5),
      6: exact(6),
      7: exact(7),
    },
    'SR = Box 1, ZR = Box 2, ES33 + ESN33 = Box 3, TX + ZP = Box 5, SR GST = Box 6, every purchase line’s GST = Box 7'
  );
  t.deepEqual(
    [exact(1), exact(2), exact(3), exact(5), exact(6), exact(7)],
    ['1800.00', '1850.00', '300.50', '1100.00', '162.00', '90.00'],
    'the F5’s figures, as expected'
  );
  for (const [side, rows, codeCol, amount, gst] of [
    ['sales', sales, SALES_COL['GST code'], sAmount, sGst],
    ['purchases', purchases, PURCHASE_COL['GST code'], pAmount, pGst],
  ] as [string, string[][], number, number, number][])
    t.deepEqual(
      ret.byCode[side].map((c: Any) => [c.code, c.base, c.gst]),
      ret.byCode[side].map((c: Any) => [
        c.code,
        sumOf(rows, amount, (row) => row[codeCol] === c.code),
        sumOf(rows, gst, (row) => row[codeCol] === c.code),
      ]),
      `${side}: each code’s rows add up to the F5’s byCode`
    );
  // Box 7 is GST-Input's movement, so it counts the BL line's GST, which
  // Box 5 leaves out with its base: the F5 names that purchase in its tie.
  const input = ret.tie.find((x: Any) => x.box === 7);
  t.deepEqual(
    [
      sumOf(purchases, pGst, bought(['TX'])),
      input.fromLines,
      sumOf(purchases, pGst, bought([''])),
      input.differences.map((d: Any) => [d.name, d.amount]),
    ],
    ['81.00', '81.00', '9.00', [[names.p4, '9.00']]],
    'the TX lines’ GST is the tie’s; the BL line’s 9.00 is the F5’s one difference on GST-Input'
  );
  t.end();
});

test('2026-Q2: the warnings, in words, each naming its documents', async (t) => {
  const r = await listings({ period: '2026-Q2' });
  const w = (code: string) =>
    (r.warnings as Any[]).find((x) => x.code === code);
  t.deepEqual(
    (r.warnings as Any[]).map((x) => x.code),
    [
      'SG_LISTINGS_LINE_WITHOUT_GST_CODE',
      'SG_LISTINGS_LINE_NOT_SG_GST_CODE',
      'SG_LISTINGS_NO_DESTINATION',
      'SG_LISTINGS_SUPPLIER_WITHOUT_GST_NUMBER',
    ],
    'an uncoded line, a template that isn’t an IRAS code, a ZR line without a destination, a TX supplier without a number; no discount (a line discount isn’t one)'
  );
  const uncoded = w('SG_LISTINGS_LINE_WITHOUT_GST_CODE');
  t.deepEqual(
    uncoded.documents,
    [names.s5],
    'the posted sale only, not the draft'
  );
  t.equal(
    uncoded.text,
    `Line 2 of sale ${names.s5} has no GST code, so its GST code is empty in the listing, and the F5 leaves it out of Boxes 1 to 5. A posted invoice can't be edited: the agent can correct one with a credit note and a new invoice that gives the line its code, for the owner to approve.`
  );
  const other = w('SG_LISTINGS_LINE_NOT_SG_GST_CODE');
  t.deepEqual(other.documents, [names.p4]);
  t.equal(
    other.text,
    `Line 1 of purchase ${names.p4} ("BL") is on a tax template that isn't one of IRAS's codes for its side, so its GST code is empty in the listing, and the F5 leaves it out of Boxes 1 to 5. Any GST its template posts to GST-Input still counts in Box 7. A posted invoice can't be edited: the agent can correct one with a credit note and a new invoice that gives the line its IRAS code (the accountant says which), for the owner to approve.`
  );
  const nowhere = w('SG_LISTINGS_NO_DESTINATION');
  t.deepEqual(
    [nowhere.documents, nowhere.parties],
    [[names.s6], [SHIP_CUSTOMER]],
    'the ZR sale to the customer with no address; the USD export has its country'
  );
  t.equal(
    nowhere.text,
    `The destination of goods is blank on the zero-rated lines of ${names.s6} (${SHIP_CUSTOMER}), because the customer's address on this invoice has no country. Pacioli takes the destination from the customer's address; it doesn't record where each shipment went. Fill it in from the shipping documents, and for later invoices add the customer's address with its country (set_party_contact).`
  );
  const noNumber = w('SG_LISTINGS_SUPPLIER_WITHOUT_GST_NUMBER');
  t.deepEqual(
    [noNumber.documents, noNumber.parties],
    [[names.p2], [SUPPLIER_NO]],
    'the TX purchase only, not the same supplier’s ZP one'
  );
  t.equal(
    noNumber.text,
    `${SUPPLIER_NO} has standard-rated (TX) purchases in this period but no GST registration number in its Tax ID, so the listing leaves the supplier's GST registration number blank on ${names.p2}. Copy the number from the supplier's tax invoice into the supplier's Tax ID, then ask for the listings again. If a supplier isn't GST-registered, its purchases shouldn't be on TX: the accountant says which code.`
  );
  t.notOk(
    JSON.stringify(r.warnings).includes(names.draft),
    'the draft is in no warning'
  );
  t.end();
});

test('the answer: the period, the note with the assumptions, the source', async (t) => {
  const r = await listings({ period: '2026-Q2' });
  t.deepEqual(r.period, { fromDate: '2026-04-01', toDate: '2026-06-30' });
  t.equal(
    r.note,
    "Preview: a Singapore accountant must review this before it is used. Pacioli never files or submits a tax return. The destination of goods is assumed from the customer's address, not recorded per shipment: check it for exports shipped elsewhere. Import permits aren't recorded, so the purchase listing holds invoices only."
  );
  t.ok(
    /5\.11\.1/.test(r.source.guide) && /5\.12\.1/.test(r.source.guide),
    'the source names IRAS 5.11.1 and 5.12.1'
  );
  const by = await listings({ fromDate: '2026-04-01', toDate: '2026-06-30' });
  t.deepEqual(by, r, 'fromDate and toDate answer the same as the quarter');
  t.end();
});

test('2026-07: a USD invoice’s rows add up to its posting, a cent above the F5’s Box 2 (its conversion’s rounding)', async (t) => {
  const usd = (
    await invoice(
      'sales',
      USD_CUSTOMER,
      '2026-07-14',
      [
        [10.01, 'ZR'],
        [10.01, 'ZR'],
      ],
      { exchangeRate: 1.3333 }
    )
  ).name!;
  const r = await listings({ period: '2026-07' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[4], row[5], row[6], row[8], row[9]]),
    [
      [usd, '13.35', '0.00', 'United States', 'USD', '10.01'],
      [usd, '13.35', '0.00', 'United States', 'USD', '10.01'],
    ],
    'each line as posted, round(10.01 × 1.3333) = 13.35, with its USD amount'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, usd),
    'the rows add up to the ledger (26.70)'
  );
  const ret = await f5({ period: '2026-07' });
  t.equal(
    ret.boxes.find((b: Any) => b.box === 2).exact,
    '26.69',
    'Box 2 rounds the code’s sum, 26.692666: the listing’s ZR is 0.01 above it, the per-row conversion'
  );
  t.deepEqual(
    (r.warnings as Any[]).map((x) => [x.code, x.documents]),
    [['SG_LISTINGS_CONVERSION_CENT', [usd]]],
    'the conversion’s cent named (SG8c)'
  );
  t.equal(
    r.warnings[0].text,
    `${usd} is in a foreign currency, and the ledger converted its lines to SGD one by one, so its rows differ by a cent from the F5's boxes, which convert each code's total. The rows add up to what was posted; the F5's figures are in get_gst_f5_return, for the accountant.`
  );
  t.end();
});

test('2026-10: an invoice-level discount saved before SG4b: rows at what was posted, the boxes undiscounted, a warning', async (t) => {
  const sale = (
    await savedBeforeSg4b(() =>
      invoice(
        'sales',
        CUSTOMER,
        '2026-10-05',
        [
          [600, 'SR'],
          [400, 'ZR'],
        ],
        {
          setDiscountAmount: true,
          discountAmount: fyo.pesa(100),
          discountAfterTax: false,
        }
      )
    )
  ).name!;
  const r = await listings({ period: '2026-10' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[4], row[5], row[6], row[7]]),
    [
      ['540.00', '54.00', '', 'SR'],
      ['360.00', '0.00', 'Singapore', 'ZR'],
    ],
    'the discount of 100 spread 60 and 40; the GST as charged, on 600'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, sale),
    'the rows add up to the ledger (900.00, 54.00)'
  );
  const ret = await f5({ period: '2026-10' });
  t.deepEqual(
    [1, 2, 6].map((b) => ret.boxes.find((x: Any) => x.box === b).exact),
    ['600.00', '400.00', '54.00'],
    'Boxes 1 and 2 keep the undiscounted 600 and 400 (the F5 names the discount), Box 6 the same GST'
  );
  t.deepEqual(
    (r.warnings as Any[]).map((x) => [x.code, x.documents]),
    [['SG_LISTINGS_INVOICE_DISCOUNT', [sale]]]
  );
  t.equal(
    r.warnings[0].text,
    `${sale} has an invoice-level discount or a discount after tax. Its rows are at the discounted amount, the discount spread over the lines by their size, so they add up to what was posted. The GST was computed before the discount, so the F5's boxes include the undiscounted amount; the F5 names this invoice too, for the accountant to adjust its boxes.`
  );
  t.end();
});

test('2026-09: a sale that redeems loyalty points is listed at its full lines, as the F5 counts it', async (t) => {
  const member = 'Sample Member Pte. Ltd. (synthetic)';
  const program = 'Sample Points (synthetic)';
  await write('create_party', { name: member, role: 'Customer' });
  await write('create_loyalty_program', {
    name: program,
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: 'General Expenses',
  });
  await write('set_customer_loyalty_program', { party: member, program });
  const earned = (await invoice('sales', member, '2026-09-03', [[1000, 'SR']]))
    .name!;
  const redeemed = (
    await write('create_draft_sales_invoice', {
      party: member,
      date: '2026-09-10',
      items: [{ item: ITEM, quantity: 1, rate: '200.00', tax: 'SR' }],
      redeemLoyaltyPoints: 50,
    })
  ).name as string;
  await (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, redeemed)).submit();
  const r = await listings({ period: '2026-09' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[4], row[5]]),
    [
      [earned, '1000.00', '90.00'],
      [redeemed, '200.00', '18.00'],
    ],
    'the redeeming sale at 200 with its GST on 200'
  );
  const [party, gst] = await postedOf(ModelNameEnum.SalesInvoice, redeemed);
  const points = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit'],
      filters: {
        referenceType: ModelNameEnum.SalesInvoice,
        referenceName: redeemed,
        account: 'General Expenses',
        reverted: false,
      },
    })) as { debit: unknown }[]
  ).reduce((a, x) => a + cents(String(x.debit ?? 0)), 0);
  t.deepEqual(
    [party, gst, asMoney(points), asMoney(cents(party) + points)],
    ['150.00', '18.00', '50.00', '200.00'],
    'the ledger: the receivable less GST is 150, the points 50; the row is their sum'
  );
  const ret = await f5({ period: '2026-09' });
  t.equal(
    ret.boxes.find((b: Any) => b.box === 1).exact,
    sumOf(rows, 4),
    'Box 1 is the SR rows (1200.00)'
  );
  t.end();
});

test('apportion: largest remainder, adding up exactly, no share a unit from its exact share or against its sign (fixed table)', (t) => {
  const split = (target: string, weights: string[], decimals = 2) =>
    apportion(
      parseUnits(target)!,
      weights.map((w) => parseUnits(w)!),
      decimals
    ).map((x) => formatUnits(x, decimals));
  const ten = (w: string) => Array.from({ length: 10 }, () => w);
  t.deepEqual(
    split('0.05', ten('0.0054')),
    [...Array(5).fill('0.01'), ...Array(5).fill('0.00')],
    'the verifier’s ten lines: each exact share 0.005, the five leftover cents to the earlier lines, none negative'
  );
  t.deepEqual(
    split('-0.05', ten('-0.0054')),
    [...Array(5).fill('-0.01'), ...Array(5).fill('0.00')],
    'the same on a credit note, every share 0 or negative'
  );
  t.deepEqual(
    split('0.02', ['1', '3']),
    ['0.00', '0.02'],
    'equal remainders (0.005 and 0.015): the leftover cent to the larger weight'
  );
  t.deepEqual(
    split('0.01', ['1', '1']),
    ['0.01', '0.00'],
    'equal remainders and weights: to the earlier line'
  );
  t.deepEqual(
    split('90', ['100', '-10']),
    ['100.00', '-10.00'],
    'mixed signs: each its exact share, the shares still adding up'
  );
  t.deepEqual(
    split('0.02', ['2', '2', '-1']),
    ['0.01', '0.01', '0.00'],
    'mixed signs with remainders: 0.0133, 0.0133 and -0.0067 truncated, nothing left over'
  );
  t.deepEqual(
    split('0.10', ['0', '0', '0']),
    ['0.04', '0.03', '0.03'],
    'all-zero weights: no proportion, so equal shares, the leftover cent to the earlier line'
  );
  t.deepEqual(
    split('0.01', ['5', '-5']),
    ['0.01', '0.00'],
    'weights adding up to nothing: split by size'
  );
  t.deepEqual(
    split('10000', ['1', '1', '1'], 0),
    ['3334', '3333', '3333'],
    'in whole units (JPY): the leftover yen to the earlier line'
  );
  t.deepEqual(split('1.00', []), [], 'no weights, no shares');
  t.deepEqual(
    split('0.005', ['1', '1']),
    ['0.01', '0.00'],
    'a target with a fraction of a cent (an invoice posted before rounding): rounded half away from zero first, so the cent isn’t dropped'
  );
  t.deepEqual(
    split('-0.005', ['1', '1']),
    ['-0.01', '0.00'],
    'the same on a credit note'
  );
  t.deepEqual(
    split('100.004', ['1', '1', '1']),
    ['33.34', '33.33', '33.33'],
    'a fraction under half a cent rounds down: the shares add up to 100.00'
  );
  t.end();
});

test('apportion: generated cases (a fixed seed), same-sign, mixed-sign and all-zero weights', (t) => {
  let seed = 120;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  const int = (n: number) => next() % n;
  const signed = (n: number) => (int(2) ? 1n : -1n) * BigInt(int(n));
  const failures = {
    sum: [] as string[],
    exact: [] as string[],
    sign: [] as string[],
  };
  let cases = 0;
  for (const kind of ['same', 'mixed', 'zero'] as const)
    for (let c = 0; c < 400; c++) {
      const decimals = int(4) === 0 ? 0 : 2;
      const step = 10n ** BigInt(12 - decimals);
      const units = signed(int(2) ? 100 : 1_000_000);
      const target = units * step;
      const n = 1 + int(8);
      // Weights at four decimals, small (under 1) or large.
      const weights = Array.from({ length: n }, () => {
        if (kind === 'zero') return 0n;
        const w = signed(int(2) ? 10_000 : 100_000_000) * 10n ** 8n;
        if (kind === 'mixed') return w;
        const size = w < 0n ? -w : w;
        return units < 0n ? -size : size;
      });
      const shares = apportion(target, weights, decimals);
      cases++;
      const label = `${kind} #${c}: ${formatUnits(target)} over ${weights
        .map((w) => formatUnits(w))
        .join(', ')} → ${shares.map((x) => formatUnits(x)).join(', ')}`;
      if (shares.reduce((a, x) => a + x, 0n) !== target)
        failures.sum.push(label);
      // The weights the split uses: by size when they add up to nothing,
      // equal when all are zero.
      let ws = weights;
      if (ws.reduce((a, w) => a + w, 0n) === 0n)
        ws = ws.map((w) => (w < 0n ? -w : w));
      if (ws.reduce((a, w) => a + w, 0n) === 0n) ws = ws.map(() => 1n);
      const total = ws.reduce((a, w) => a + w, 0n);
      shares.forEach((x, i) => {
        // |share − exact| < 1 unit, exact = units × w / total minor units.
        const diff = (x / step) * total - units * ws[i];
        const size = total < 0n ? -total : total;
        if ((diff < 0n ? -diff : diff) >= size) failures.exact.push(label);
        // A share never has the opposite sign of its exact share.
        const exactSign = units * ws[i] * (total < 0n ? -1n : 1n);
        if ((x > 0n && exactSign < 0n) || (x < 0n && exactSign > 0n))
          failures.sign.push(label);
        if (
          kind === 'same' &&
          ((units >= 0n && x < 0n) || (units <= 0n && x > 0n))
        )
          failures.sign.push(`${label} (against the target’s sign)`);
      });
    }
  t.equal(cases, 1200, 'every case ran');
  t.deepEqual(failures.sum, [], 'the shares add up exactly to the target');
  t.deepEqual(
    failures.exact,
    [],
    'each share is less than a unit from its exact share'
  );
  t.deepEqual(
    failures.sign,
    [],
    'no share against its exact share’s sign; with same-sign weights, none against the target’s'
  );
  t.end();
});

test('2026-08: one sale of ten SR lines at 0.06, every row’s GST and base 0 or more, adding up to its posting (verifier S3-1)', async (t) => {
  const sale = (
    await invoice(
      'sales',
      CUSTOMER,
      '2026-08-03',
      Array.from({ length: 10 }, (): Line => [0.06, 'SR'])
    )
  ).name!;
  const r = await listings({ period: '2026-08' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[4], row[5], row[7]]),
    Array.from({ length: 10 }, (_, i) => [
      sale,
      '0.06',
      i < 5 ? '0.01' : '0.00',
      'SR',
    ]),
    'each line’s GST 0.0054, posted 0.05 in all: a cent on each of the first five lines (the largest remainders, ties to the earlier line)'
  );
  t.notOk(
    rows.some((row) => cents(row[4]) < 0 || cents(row[5]) < 0),
    'no base or GST cell below zero'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, sale),
    'the rows add up to the ledger'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    ['0.60', '0.05'],
    'the sale posted 0.60 and GST 0.05'
  );
  const ret = await f5({ period: '2026-08' });
  t.deepEqual(
    [1, 6].map((b) => ret.boxes.find((x: Any) => x.box === b).exact),
    [sumOf(rows, 4), sumOf(rows, 5)],
    'SR = Box 1 and SR GST = Box 6'
  );
  t.end();
});

test('2026-11: a debit note, negative on its own date and number, Credits naming the purchase; Boxes 5 and 7 still tie', async (t) => {
  const bought = await invoice('purchase', SUPPLIER, '2026-11-03', [
    [150, 'TX', 2],
  ]);
  const note = withReturnReason(await bought.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-11-20'));
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  t.equal(
    note.returnAgainst,
    bought.name,
    'the debit note is a purchase invoice returning the purchase'
  );
  const r = await listings({ period: '2026-11' });
  const rows = body(r.purchases.csv, PURCHASE_HEADER);
  const row = (
    date: string,
    name: string,
    amount: string,
    gst: string,
    credits: string
  ) => [
    date,
    name,
    SUPPLIER,
    SUPPLIER_GST_NO,
    ITEM,
    amount,
    gst,
    'TX',
    'SGD',
    '',
    credits,
  ];
  t.deepEqual(
    rows,
    [
      row('2026-11-03', bought.name!, '300.00', '27.00', ''),
      row('2026-11-20', note.name!, '-150.00', '-13.50', bought.name!),
    ],
    'the purchase, then the debit note negative on its own date and number, Credits naming the purchase'
  );
  t.deepEqual(
    [
      sumOf(rows, 5, (x) => x[1] === note.name),
      sumOf(rows, 6, (x) => x[1] === note.name),
    ],
    await postedOf(ModelNameEnum.PurchaseInvoice, note.name!),
    'the debit note’s rows add up to its posting (-150.00, -13.50)'
  );
  t.deepEqual(
    [r.purchases.rows, r.purchases.totals],
    [2, { amountExcludingGst: '150.00', gst: '13.50' }],
    'the purchase totals net of the debit note'
  );
  const ret = await f5({ period: '2026-11' });
  t.deepEqual(
    [5, 7].map((b) => ret.boxes.find((x: Any) => x.box === b).exact),
    [sumOf(rows, 5), sumOf(rows, 6)],
    'TX = Box 5 and the purchase GST = Box 7 (150.00, 13.50)'
  );
  t.deepEqual(r.warnings, [], 'no warning: the supplier has its Tax ID');
  t.end();
});

test('2026-12: a JPY invoice, its amounts in yen with no decimals, its SGD rows adding up to its posting (verifier S3-2)', async (t) => {
  const yen = 'Sample Tokyo KK (synthetic)';
  await write('create_party', { name: yen, role: 'Customer', currency: 'JPY' });
  await write('set_party_contact', {
    party: yen,
    address: {
      addressLine1: '1 Sample Street',
      city: 'Sample City',
      postalCode: '000-0000',
      country: 'Japan',
    },
  });
  const sale = (
    await invoice(
      'sales',
      yen,
      '2026-12-07',
      [
        [3333, 'ZR'],
        [3333, 'ZR'],
        [3333, 'ZR'],
      ],
      { exchangeRate: 0.0091 }
    )
  ).name!;
  const r = await listings({ period: '2026-12' });
  const rows = body(r.sales.csv, SALES_HEADER);
  const inCurrency = SALES_COL['Amount excluding GST in currency'];
  t.deepEqual(
    rows.map((row) => [row[1], row[5], row[6], row[8], row[inCurrency]]),
    Array.from({ length: 3 }, () => [sale, '0.00', 'Japan', 'JPY', '3333']),
    'each line ¥3333, in whole yen (JPY has no minor unit), not 3333.00'
  );
  t.ok(
    rows.every((row) => /^-?\d+$/.test(row[inCurrency])),
    'no decimal point in any yen amount'
  );
  t.equal(
    rows.reduce((a, row) => a + Number(row[inCurrency]), 0),
    9999,
    'the yen add up to the invoice’s ¥9999'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, sale),
    'the SGD rows add up to the ledger'
  );
  t.deepEqual(
    rows.map((row) => row[4]),
    ['30.33', '30.33', '30.33'],
    'each line in SGD, 3333 × 0.0091 = 30.3303'
  );
  t.end();
});

test('splitOverLines: same-sign weights split as apportion; mixed signs from each line’s own rounded amount, the difference spread by size (verifier S3-2)', (t) => {
  const units = (xs: string[]) => xs.map((x) => parseUnits(x)!);
  const split = (target: string, own: string[], decimals = 2, by?: string[]) =>
    splitOverLines(
      parseUnits(target)!,
      units(own),
      decimals,
      by ? units(by) : undefined
    ).map((x) => formatUnits(x, decimals));
  const ten = Array.from({ length: 10 }, () => '0.0054');
  t.deepEqual(
    split('0.05', ten),
    apportion(parseUnits('0.05')!, units(ten)).map((x) => formatUnits(x, 2)),
    'same-sign weights: apportion’s split, unchanged'
  );
  t.deepEqual(
    split('0.01', ['9', '-9', '0.0054']),
    ['9.00', '-9.00', '0.01'],
    'the verifier’s GST: each line’s own GST rounded (apportion gives 16.66, -16.66 and 0.01)'
  );
  t.deepEqual(
    split('0', ['100', '-100']),
    ['100.00', '-100.00'],
    'lines that cancel: their own amounts (apportion gives 0.00 and 0.00)'
  );
  t.deepEqual(
    split('90.03', ['100', '-10']),
    ['100.03', '-10.00'],
    'a difference of 0.03 over sizes 100 and 10: 0.0273 and 0.0027, the leftover cent to the larger remainder'
  );
  t.deepEqual(
    split('89.97', ['100', '-10']),
    ['99.97', '-10.00'],
    'the same difference negative: every row moves down, none up'
  );
  t.deepEqual(
    split('0.01', ['1.004', '-1.004', '0.004']),
    ['1.01', '-1.00', '0.00'],
    'rounded own amounts adding up to 0.00, the cent to the earlier of the two largest lines'
  );
  t.deepEqual(
    split('0.10', ['100', '-10', '0.004']),
    ['18.27', '-18.17', '0.00'],
    'a large difference (-89.90) spread by size: still exact, each row its share from its own amount'
  );
  t.deepEqual(
    split('0.04', ['0', '0'], 2, ['30', '-10']),
    ['0.03', '0.01'],
    'no own amount (lines that charged no GST), mixed weights: rows from zero, the target split by size (apportion gives 0.06 and -0.02)'
  );
  t.deepEqual(
    split('2800', ['1000.4', '-1000.4', '2799.6'], 0),
    ['1000', '-1000', '2800'],
    'in whole units (JPY): each its own amount rounded to the yen'
  );
  t.end();
});

test('splitOverLines: generated cases (a fixed seed), exact sums, mixed signs within their share of the difference', (t) => {
  let seed = 812;
  const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0);
  // The high bits: an LCG's low bit alternates, which would fix the signs.
  const int = (n: number) => (next() >>> 16) % n;
  const signed = (n: number) => (int(2) ? 1n : -1n) * BigInt(int(n));
  const size = (x: bigint) => (x < 0n ? -x : x);
  const failures = {
    same: [] as string[],
    sum: [] as string[],
    share: [] as string[],
  };
  let mixedCases = 0;
  for (let c = 0; c < 800; c++) {
    const decimals = int(4) === 0 ? 0 : 2;
    const step = 10n ** BigInt(12 - decimals);
    const target = signed(int(2) ? 100 : 1_000_000) * step;
    const n = 1 + int(8);
    const own = Array.from(
      { length: n },
      () => signed(int(2) ? 10_000 : 100_000_000) * 10n ** 8n
    );
    const rows = splitOverLines(target, own, decimals);
    const label = `#${c}: ${formatUnits(target)} over ${own
      .map((w) => formatUnits(w))
      .join(', ')} → ${rows.map((x) => formatUnits(x)).join(', ')}`;
    if (rows.reduce((a, x) => a + x, 0n) !== target) failures.sum.push(label);
    const mixed = own.some((w) => w > 0n) && own.some((w) => w < 0n);
    if (!mixed) {
      if (rows.join() !== apportion(target, own, decimals).join())
        failures.same.push(label);
      continue;
    }
    mixedCases++;
    const start = own.map((w) => roundHalfAwayFromZero(w, decimals));
    const difference = start.reduce((a, x) => a - x, target) / step;
    const sizes = own.reduce((a, w) => a + size(w), 0n);
    rows.forEach((x, i) => {
      // Its share of the difference, in minor units: less than a unit
      // from difference × size / sizes, and in the difference's direction.
      const share = (x - start[i]) / step;
      const diff = share * sizes - difference * size(own[i]);
      if (
        size(diff) >= sizes ||
        (share > 0n && difference < 0n) ||
        (share < 0n && difference > 0n)
      )
        failures.share.push(label);
    });
  }
  t.ok(mixedCases > 200, `mixed-sign cases ran (${mixedCases})`);
  t.deepEqual(failures.sum, [], 'every split adds up exactly to the target');
  t.deepEqual(
    failures.same,
    [],
    'with no opposite signs, the rows are apportion’s, unchanged'
  );
  t.deepEqual(
    failures.share,
    [],
    'on mixed signs, each row is its line’s own rounded amount plus less than a unit beyond its share of the difference, in the difference’s direction'
  );
  t.end();
});

test('toPosted: the rows kept when they add up to the posting rounded to the cent, else the posting re-split (verifier S4-5)', (t) => {
  const units = (xs: string[]) => xs.map((x) => parseUnits(x)!);
  const posted = (rows: string[], amount: string, own: string[]) =>
    toPosted(units(rows), parseUnits(amount)!, units(own)).map((x) =>
      formatUnits(x, 2)
    );
  t.deepEqual(
    posted(['10.00', '10.01', '10.00'], '30.012', [
      '10.004',
      '10.004',
      '10.004',
    ]),
    ['10.00', '10.01', '10.00'],
    'a posting of 30.012: the rows add up to 30.01, so the per-code split stays (unrounded, the cent would go to the first line)'
  );
  t.deepEqual(
    posted(['10.01', '10.01'], '20.01', ['10.005', '10.005']),
    ['10.01', '10.00'],
    'rows of 20.02 against 20.01: the posting re-split'
  );
  t.deepEqual(
    posted(['13.35', '13.34'], '26.70', ['13.346333', '13.346333']),
    ['13.35', '13.35'],
    'the USD invoice: the ledger’s 26.70 re-split'
  );
  t.end();
});

test('2026-01: one sale of SR 100, SR −100 and SR 0.06, each GST row within a cent of its line’s own GST (verifier S3-2)', async (t) => {
  const sale = (
    await invoice('sales', CUSTOMER, '2026-01-05', [
      [100, 'SR'],
      [100, 'SR', -1],
      [0.06, 'SR'],
    ])
  ).name!;
  const r = await listings({ period: '2026-01' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[4], row[5], row[7]]),
    [
      [sale, '100.00', '9.00', 'SR'],
      [sale, '-100.00', '-9.00', 'SR'],
      [sale, '0.06', '0.01', 'SR'],
    ],
    'each line’s own amount and GST, rounded: 9.00, -9.00 and 0.01 (SG8b listed 16.66, -16.66 and 0.01)'
  );
  const own = [900, -900, 0.54];
  t.ok(
    rows.every((row, i) => Math.abs(cents(row[5]) - own[i]) <= 1),
    'each GST row within a cent of its line’s own GST (9.00, -9.00, 0.0054)'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, sale),
    'the rows add up to the ledger'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    ['0.06', '0.01'],
    'the sale posted 0.06 and GST 0.01'
  );
  const ret = await f5({ period: '2026-01' });
  t.deepEqual(
    [1, 6].map((b) => ret.boxes.find((x: Any) => x.box === b).exact),
    [sumOf(rows, 4), sumOf(rows, 5)],
    'SR = Box 1 and SR GST = Box 6'
  );
  t.deepEqual(r.warnings, [], 'no warning: an SGD document, all coded');
  t.end();
});

test('2026-02: one warning naming sale and purchase lines on other templates, a sentence for each side (verifier S4-2)', async (t) => {
  await write('create_tax_template', {
    name: 'BX',
    details: [{ account: 'GST-Output', rate: '9' }],
  });
  const sale = (
    await invoice('sales', CUSTOMER, '2026-02-02', [
      [100, 'BX'],
      [50, 'BX'],
    ])
  ).name!;
  const bought = (
    await invoice('purchase', SUPPLIER, '2026-02-09', [[100, 'BL']])
  ).name!;
  const r = await listings({ period: '2026-02' });
  t.deepEqual(
    (r.warnings as Any[]).map((x) => [x.code, x.documents]),
    [['SG_LISTINGS_LINE_NOT_SG_GST_CODE', [sale, bought]]]
  );
  t.equal(
    r.warnings[0].text,
    `Line 1 of sale ${sale} ("BX"), line 2 of sale ${sale} ("BX") and line 1 of purchase ${bought} ("BL") are on a tax template that isn't one of IRAS's codes for their side, so their GST code is empty in the listing, and the F5 leaves them out of Boxes 1 to 5. Any GST the sale lines' templates post to GST-Output still counts in Box 6, and any GST the purchase line's template posts to GST-Input still counts in Box 7. A posted invoice can't be edited: the agent can correct one with a credit note and a new invoice that gives the line its IRAS code (the accountant says which), for the owner to approve.`,
    'the sale lines’ (plural) and the purchase line’s (singular) templates named'
  );
  t.end();
});

test('2026-03, first week: a JPY invoice with an invoice-level discount saved before SG4b, a leftover yen, the yen cells adding up to its own total (verifier S4-4)', async (t) => {
  const yen = 'Sample Tokyo KK (synthetic)';
  const doc = await savedBeforeSg4b(() =>
    invoice(
      'sales',
      yen,
      '2026-03-02',
      [
        [1000, 'ZR'],
        [1000, 'ZR'],
        [1000, 'ZR'],
      ],
      {
        exchangeRate: 0.0091,
        setDiscountAmount: true,
        discountAmount: fyo.pesa(200),
        discountAfterTax: false,
      }
    )
  );
  const sale = doc.name!;
  const r = await listings({ fromDate: '2026-03-01', toDate: '2026-03-08' });
  const rows = body(r.sales.csv, SALES_HEADER);
  const inCurrency = SALES_COL['Amount excluding GST in currency'];
  t.deepEqual(
    rows.map((row) => [row[1], row[8], row[inCurrency]]),
    [
      [sale, 'JPY', '933'],
      [sale, 'JPY', '933'],
      [sale, 'JPY', '934'],
    ],
    '¥2800 follows the discounted tax bases, including their rounding residue'
  );
  t.deepEqual(
    [
      rows.reduce((a, row) => a + Number(row[inCurrency]), 0),
      (await fyo.getValue(ModelNameEnum.SalesInvoice, sale, 'grandTotal')) as
        | number
        | string,
    ].map((x) => Number(String(x))),
    [2800, 2800],
    'the yen cells add up to the invoice’s own total (zero-rated, so excluding GST)'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, sale),
    'the SGD rows add up to the ledger'
  );
  t.deepEqual(
    (r.warnings as Any[]).map((x) => [x.code, x.documents]),
    [],
    '#133: no false discount warning for the no-tax invoice'
  );
  t.end();
});

test('2026-03, second week: a USD invoice of four lines, its rows 2 cents above Box 2, the warning saying so', async (t) => {
  const usd = (
    await invoice(
      'sales',
      USD_CUSTOMER,
      '2026-03-10',
      Array.from({ length: 4 }, (): Line => [1, 'ZR']),
      { exchangeRate: 1.3356 }
    )
  ).name!;
  const range = { fromDate: '2026-03-09', toDate: '2026-03-15' };
  const r = await listings(range);
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[4], row[9]]),
    Array.from({ length: 4 }, () => [usd, '1.34', '1.00']),
    'each line as posted, round(1.00 × 1.3356) = 1.34'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, usd),
    'the rows add up to the ledger (5.36)'
  );
  const ret = await f5(range);
  t.equal(
    ret.boxes.find((b: Any) => b.box === 2).exact,
    '5.34',
    'Box 2 rounds the code’s sum, 5.3424: 2 cents below the rows'
  );
  t.deepEqual(
    (r.warnings as Any[]).map((x) => [x.code, x.documents]),
    [['SG_LISTINGS_CONVERSION_CENT', [usd]]]
  );
  t.equal(
    r.warnings[0].text,
    `${usd} is in a foreign currency, and the ledger converted its lines to SGD one by one, so its rows differ by up to 2 cents from the F5's boxes, which convert each code's total. The rows add up to what was posted; the F5's figures are in get_gst_f5_return, for the accountant.`
  );
  const both = await listings({ fromDate: '2026-03-01', toDate: '2026-07-31' });
  const named = (both.warnings as Any[]).find(
    (x) => x.code === 'SG_LISTINGS_CONVERSION_CENT'
  );
  t.deepEqual(
    [
      named.documents.length,
      named.documents[0],
      await fyo.getValue(
        ModelNameEnum.SalesInvoice,
        named.documents[1],
        'currency'
      ),
    ],
    [2, usd, 'USD'],
    'with the July USD invoice: both named, not the exact Q2 one (1350.00) nor the discounted JPY one'
  );
  t.equal(
    named.text,
    `${listedNames(
      named.documents
    )} are in a foreign currency, and the ledger converted their lines to SGD one by one, so their rows differ by up to 2 cents from the F5's boxes, which convert each code's total. The rows add up to what was posted; the F5's figures are in get_gst_f5_return, for the accountant.`,
    'the plural'
  );
  t.end();
});

test('2026-03, third week: a sale posted before rounding, its ledger with a fraction of a cent, keeps the per-code split (verifier S4-5)', async (t) => {
  const sale = (
    await postedBeforeRounding(() =>
      invoice('sales', CUSTOMER, '2026-03-17', [
        [10.004, 'SR'],
        [10.004, 'ZR'],
        [10.004, 'ZR'],
      ])
    )
  ).name!;
  t.deepEqual(
    await ledgerOf(ModelNameEnum.SalesInvoice, sale, 'GST-Output'),
    ['0.90036'],
    'the ledger carries GST 0.90036, as posted before rounding'
  );
  const range = { fromDate: '2026-03-16', toDate: '2026-03-22' };
  const r = await listings(range);
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[4], row[5], row[7]]),
    [
      ['10.00', '0.90', 'SR'],
      ['10.01', '0.00', 'ZR'],
      ['10.00', '0.00', 'ZR'],
    ],
    'SR 10.004 → 10.00, ZR 20.008 → 20.01: they add up to the posting 30.012 rounded, so no re-split moves a cent to the SR line'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, sale),
    'the rows add up to the ledger, to the cent'
  );
  const ret = await f5(range);
  t.deepEqual(
    ret.byCode.sales.map((c: Any) => [c.code, c.base]),
    ret.byCode.sales.map((c: Any) => [
      c.code,
      sumOf(rows, 4, (row) => row[7] === c.code),
    ]),
    'each code’s rows add up to the F5’s byCode'
  );
  t.deepEqual(r.warnings, [], 'no warning');
  t.end();
});

test('2026-03, last week: a sale posted before rounding that doesn’t add up to the cent: re-split, a cent off Box 2, and no conversion warning (it is in SGD)', async (t) => {
  const sale = (
    await postedBeforeRounding(() =>
      invoice('sales', CUSTOMER, '2026-03-24', [
        [10.005, 'SR'],
        [10.005, 'ZR'],
      ])
    )
  ).name!;
  const range = { fromDate: '2026-03-23', toDate: '2026-03-31' };
  const r = await listings(range);
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[4], row[5], row[7]]),
    [
      ['10.01', '0.90', 'SR'],
      ['10.00', '0.00', 'ZR'],
    ],
    'the codes’ 10.01 and 10.01 against a posting of 20.01: re-split, the cent to the earlier line'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, sale),
    'the rows add up to the ledger, to the cent'
  );
  const ret = await f5(range);
  t.equal(
    ret.boxes.find((b: Any) => b.box === 2).exact,
    '10.01',
    'Box 2 keeps the code’s 10.01'
  );
  t.deepEqual(
    r.warnings,
    [],
    'no warning: the conversion’s is for foreign-currency documents only'
  );
  t.end();
});

test('2027-03, SG9a: SRLVG and SRCA-S on the sales listing, ME on the purchase listing, each with its code; an SRCA-S row’s GST 0.00, as a 0% line’s', async (t) => {
  const lvg = await invoice('sales', CUSTOMER, '2027-03-02', [[100, 'SRLVG']]);
  const ca = await invoice('sales', CUSTOMER, '2027-03-04', [
    [1000, 'SRCA-S', 12],
  ]);
  const me = await invoice('purchase', SUPPLIER, '2027-03-09', [[5000, 'ME']]);
  const r = await listings({ period: '2027-03' });
  t.deepEqual(
    body(r.sales.csv, SALES_HEADER),
    [
      [
        '2027-03-02',
        lvg.name!,
        CUSTOMER,
        ITEM,
        '100.00',
        '9.00',
        '',
        'SRLVG',
        'SGD',
        '',
        '',
      ],
      [
        '2027-03-04',
        ca.name!,
        CUSTOMER,
        ITEM,
        '12000.00',
        '0.00',
        '',
        'SRCA-S',
        'SGD',
        '',
        '',
      ],
    ],
    'sales: SRLVG with its 9.00, SRCA-S with GST 0.00'
  );
  t.deepEqual(
    body(r.purchases.csv, PURCHASE_HEADER),
    [
      [
        '2027-03-09',
        me.name!,
        SUPPLIER,
        SUPPLIER_GST_NO,
        ITEM,
        '5000.00',
        '0.00',
        'ME',
        'SGD',
        '',
        '',
      ],
    ],
    'purchases: ME, GST 0.00'
  );
  t.deepEqual(
    (r.warnings as Any[]).map((w) => w.code),
    [],
    'no line without a code: no warning'
  );
  const ret = await f5({ period: '2027-03' });
  t.deepEqual(
    [
      ret.byCode.sales.find((c: Any) => c.code === 'SRLVG').base,
      ret.byCode.sales.find((c: Any) => c.code === 'SRCA-S').base,
      ret.byCode.purchases.find((c: Any) => c.code === 'ME').base,
    ],
    ['100.00', '12000.00', '5000.00'],
    'each code’s rows add up to the F5’s figure for it'
  );
  t.end();
});

test('2025-01: an invoice saved before SG4b with lines of mixed sign and a discount: each row from its line’s own amount, the discount spread by size, adding up to what was posted (SG8c verifier S4-1)', async (t) => {
  const sale = (
    await savedBeforeSg4b(() =>
      invoice(
        'sales',
        CUSTOMER,
        '2025-01-06',
        [
          [100, 'SR'],
          [50, 'SR', -1],
        ],
        {
          setDiscountAmount: true,
          discountAmount: fyo.pesa(10),
          discountAfterTax: false,
        }
      )
    )
  ).name!;
  const r = await listings({ period: '2025-01' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[4], row[5], row[7]]),
    [
      [sale, '93.33', '9.00', 'SR'],
      [sale, '-53.33', '-4.50', 'SR'],
    ],
    'the discount of 10 spread by size, 6.67 off 100 and 3.33 off −50: 93.33 and −53.33 (in proportion, 80.00 and −40.00); the GST as charged'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, sale),
    'the rows add up to the ledger'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    ['40.00', '4.50'],
    'the sale posted 40.00 and GST 4.50'
  );
  t.deepEqual(
    (r.warnings as Any[]).map((x) => [x.code, x.documents]),
    [['SG_LISTINGS_INVOICE_DISCOUNT', [sale]]]
  );
  t.ok(
    r.warnings[0].text.includes(
      'the discount spread over the lines by their size'
    ),
    'the warning says how the discount is spread'
  );
  t.end();
});

test('2025-02: a USD invoice saved before SG4b with lines that nearly cancel and a discount: each foreign amount from its line’s own, as in SGD (SG8c verifier S4-2)', async (t) => {
  const usd = (
    await savedBeforeSg4b(() =>
      invoice(
        'sales',
        USD_CUSTOMER,
        '2025-02-03',
        [
          [100, 'ZR'],
          [99, 'ZR', -1],
        ],
        {
          exchangeRate: 1.35,
          setDiscountAmount: true,
          discountAmount: fyo.pesa(0.5),
          discountAfterTax: false,
        }
      )
    )
  ).name!;
  const r = await listings({ period: '2025-02' });
  const rows = body(r.sales.csv, SALES_HEADER);
  const inCurrency = SALES_COL['Amount excluding GST in currency'];
  t.deepEqual(
    rows.map((row) => [row[1], row[8], row[inCurrency]]),
    [
      [usd, 'USD', '50.00'],
      [usd, 'USD', '-49.50'],
    ],
    '#133: no-tax lines follow the same discounted bases as the F5'
  );
  t.equal(
    asMoney(rows.reduce((a, row) => a + cents(row[inCurrency]), 0)),
    '0.50',
    'the USD cells add up to the invoice’s own 0.50 excluding GST'
  );
  t.deepEqual(
    rows.map((row) => row[4]),
    ['67.50', '-66.83'],
    'the SGD rows follow the discounted bases and still tie to the ledger'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, usd),
    'the SGD rows add up to the ledger'
  );
  t.end();
});

test('2025-03: after postedBeforeRounding, an invoice posts rounded as usual (SG8c verifier S4-3)', async (t) => {
  const sale = (
    await invoice('sales', CUSTOMER, '2025-03-02', [[10.004, 'SR']])
  ).name!;
  t.deepEqual(
    await ledgerOf(ModelNameEnum.SalesInvoice, sale, 'GST-Output'),
    ['0.90'],
    'GST 0.90036 posts 0.90: the helper put Invoice.minorUnitDecimals back'
  );
  t.end();
});

test('2025-04: a current USD invoice with an invoice-level discount before tax: each foreign amount already less its share, never twice (sweep-3a)', async (t) => {
  // Since #122 a current invoice's line bases carry its share of an
  // invoice-level discount before tax, so the USD cells add up to the
  // discounted total excluding GST, 140.00, as the SGD rows add up to what
  // was posted.
  const usd = (
    await invoice(
      'sales',
      USD_CUSTOMER,
      '2025-04-14',
      [
        [100, 'SR'],
        [50, 'SR'],
      ],
      {
        exchangeRate: 1.35,
        setDiscountAmount: true,
        discountAmount: fyo.pesa(10),
        discountAfterTax: false,
      }
    )
  ).name!;
  const r = await listings({ period: '2025-04' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[8], row[9]]),
    [
      [usd, 'USD', '93.33'],
      [usd, 'USD', '46.67'],
    ],
    'USD 100 and 50 less 10 spread by size: 93.33 and 46.67, adding up to 140.00 (they were 86.66 and 43.34, the discount twice)'
  );
  t.deepEqual(
    rows.map((row) => [row[4], row[5]]),
    [
      ['126.00', '11.34'],
      ['63.00', '5.67'],
    ],
    'in SGD at 1.35: 126.00 and 63.00, GST 11.34 and 5.67'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, usd),
    'the SGD rows add up to the ledger'
  );
  t.end();
});

test('2025-05: a current USD invoice with a discount after tax: each foreign amount already less its share, never twice (sweep-3a verifier S2-1)', async (t) => {
  // A discount after tax of 10.90 carries 0.90 of GST; the line bases of a
  // current invoice carry the other 10.00, so the USD cells add up to
  // 140.00, as the SGD rows add up to what was posted.
  const usd = (
    await invoice(
      'sales',
      USD_CUSTOMER,
      '2025-05-14',
      [
        [100, 'SR'],
        [50, 'SR'],
      ],
      {
        exchangeRate: 1.35,
        setDiscountAmount: true,
        discountAmount: fyo.pesa(10.9),
        discountAfterTax: true,
      }
    )
  ).name!;
  const r = await listings({ period: '2025-05' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[4], row[8], row[9]]),
    [
      [usd, '126.00', 'USD', '93.33'],
      [usd, '63.00', 'USD', '46.67'],
    ],
    'USD 93.33 and 46.67 (they were 86.66 and 43.34), SGD 126.00 and 63.00'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, usd),
    'the SGD rows add up to the ledger'
  );
  t.end();
});

test('2025-06: a line with no template and its own discount: less it once, its row and the SR row as posted (sweep-3a verifier P-1)', async (t) => {
  const sgd = (
    await invoice('sales', CUSTOMER, '2025-06-10', [
      [100, 'SR'],
      [50, '', 1, { itemDiscountPercent: 20 }],
    ])
  ).name!;
  const usd = (
    await invoice(
      'sales',
      USD_CUSTOMER,
      '2025-06-20',
      [
        [100, 'SR'],
        [50, '', 1, { itemDiscountPercent: 20 }],
      ],
      { exchangeRate: 1.35 }
    )
  ).name!;
  const r = await listings({ period: '2025-06' });
  const rows = body(r.sales.csv, SALES_HEADER);
  t.deepEqual(
    rows.map((row) => [row[1], row[4], row[7], row[8], row[9]]),
    [
      [sgd, '100.00', 'SR', 'SGD', ''],
      [sgd, '40.00', '', 'SGD', ''],
      [usd, '135.00', 'SR', 'USD', '100.00'],
      [usd, '54.00', '', 'USD', '40.00'],
    ],
    'SGD 100.00 and 40.00 (they were 107.69 and 32.31); USD 100.00 and 40.00 (they were 100.00 and 30.00)'
  );
  for (const name of [sgd, usd])
    t.deepEqual(
      [
        sumOf(
          rows.filter((row) => row[1] === name),
          4
        ),
        sumOf(
          rows.filter((row) => row[1] === name),
          5
        ),
      ],
      await postedOf(ModelNameEnum.SalesInvoice, name),
      `${name}: the rows add up to the ledger`
    );
  const ret = await f5({ period: '2025-06' });
  t.equal(
    ret.boxes.find((b: Any) => b.box === 1).exact,
    '235.00',
    'Box 1 is the SR rows, 100.00 + 135.00'
  );
  t.notOk(
    (r.warnings as Any[]).some((x) => x.code === 'SG_LISTINGS_CONVERSION_CENT'),
    'no conversion warning'
  );
  t.end();
});

test('2025-07: a USD invoice saved before SG4b with a discount after tax: the foreign total less every discount, once (sweep-3a verifier S4-5)', async (t) => {
  // With the discount after tax, the old way's line bases are before
  // every discount, so step 3 takes them all off the foreign total
  // (getTotalDiscount: the line's 10% of its 109.00 with GST, 10.90, and
  // the invoice's 10.00): USD 150.00 less 20.90, 129.10, split by size, as
  // the SGD rows are at what was posted.
  const usd = (
    await savedBeforeSg4b(() =>
      invoice(
        'sales',
        USD_CUSTOMER,
        '2025-07-08',
        [
          [100, 'SR', 1, { itemDiscountPercent: 10 }],
          [50, 'SR'],
        ],
        {
          exchangeRate: 1.35,
          setDiscountAmount: true,
          discountAmount: fyo.pesa(10),
          discountAfterTax: true,
        }
      )
    )
  ).name!;
  const r = await listings({ period: '2025-07' });
  const rows = body(r.sales.csv, SALES_HEADER);
  const inCurrency = SALES_COL['Amount excluding GST in currency'];
  t.deepEqual(
    rows.map((row) => [row[1], row[8], row[inCurrency]]),
    [
      [usd, 'USD', '86.07'],
      [usd, 'USD', '43.03'],
    ],
    'USD 86.07 and 43.03, adding up to 129.10 (with the invoice’s discount alone, 140.00)'
  );
  t.deepEqual(
    [sumOf(rows, 4), sumOf(rows, 5)],
    await postedOf(ModelNameEnum.SalesInvoice, usd),
    'the SGD rows add up to the ledger'
  );
  t.end();
});

test('L1 (issue 120, Q4 sweep), 2027-05 and 2027-06: a till sale made while discounting is off, only its SR line 10% off, is listed at what it posted, SR 200.00 with 18.00 and ZR 200.00, the setting off or on; a sale drafted with its discounts after tax while discounting is on, posted after it is switched off, at 200.00 a line with no SG_LISTINGS_INVOICE_DISCOUNT', async (t) => {
  // Mutation caught: a posted invoice read with discounting always on (the
  // till sale's SR line at 180.00, the rows spread back to its posting by
  // their size: SR 189.47 and ZR 210.53; the after-tax sale named in
  // SG_LISTINGS_INVOICE_DISCOUNT).
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  const later = await invoice(
    'sales',
    CUSTOMER,
    '2027-06-10',
    [
      [100, 'SR', 2, { itemDiscountPercent: 10 }],
      [100, 'ZR', 2, { itemDiscountPercent: 10 }],
    ],
    { discountAfterTax: true },
    true
  );
  await write('update_accounting_settings', { enableDiscounting: false });
  try {
    const [open] = await unpostedSessionsOf(fyo, null);
    const session =
      open?.name ??
      (
        await openTillSession(fyo, {
          cashier: 'Sample Cashier',
          openingCount: [],
        })
      ).session;
    // As the till enters a line discount, whatever the setting.
    const till = await invoice(
      'sales',
      CUSTOMER,
      '2027-05-14',
      [
        [100, 'SR', 2, { itemDiscountPercent: 10 }],
        [100, 'ZR', 2],
      ],
      { tillSession: session, isPOS: true }
    );
    await later.submit();
    t.deepEqual(
      [till, later].map((d) => [
        ((d.items ?? []) as Doc[]).map((i) => i.itemDiscountPercent ?? 0),
        (d.grandTotal as Any).float,
      ]),
      [
        [[10, 0], 418],
        [[10, 10], 418],
      ],
      'both posted at full price, their lines still carrying the discount'
    );
    for (const on of [false, true]) {
      await write('update_accounting_settings', { enableDiscounting: on });
      for (const [month, doc, what] of [
        ['2027-05', till, 'the till sale'],
        ['2027-06', later, 'the sale after tax'],
      ] as [string, Invoice, string][]) {
        const r = await listings({ period: month });
        t.deepEqual(
          {
            rows: body(r.sales.csv, SALES_HEADER)
              .filter((row) => row[SALES_COL['Invoice number']] === doc.name)
              .map((row) => [row[4], row[5], row[7]]),
            warnings: (r.warnings as Any[]).map((w) => w.code),
          },
          {
            rows: [
              ['200.00', '18.00', 'SR'],
              ['200.00', '0.00', 'ZR'],
            ],
            warnings: [],
          },
          `${what}, discounting ${
            on ? 'switched on' : 'off'
          }: SR 200.00 with 18.00, ZR 200.00; no warning`
        );
      }
    }
  } finally {
    await write('update_accounting_settings', { enableDiscounting: true });
  }
  t.end();
});

const Q4_EIGHT = 'Q4 Eight (owner’s own, synthetic)';

test('L2 (issue 120, Q4 sweep), 2027-04: a sale on three rates, SR and the owner’s own 8% each 10% off and ZR at full price, drafted while discounting is on and posted after it is switched off, is listed at what it posted, 200.00 a line with 18.00 and 16.00 of GST, the setting off or on', async (t) => {
  // Mutations caught: the listings reading the document by today's setting
  // (switched on) or with discounting always on (both settings). The SR and
  // ZR rows start from their F5 parts, but the own 8% line, which no IRAS
  // code's part sets, starts from its own amount read 10% off, 180.00. The
  // rows then fall short of the 600.00 posted, so step 2 (toPosted) splits
  // the 600.00 again over the lines as read, 180.00, 180.00 and 200.00: SR
  // 192.86, the own 8% line 192.86 and ZR 214.28 (verifier S4-2).
  await write('create_tax_template', {
    name: Q4_EIGHT,
    details: [{ account: 'GST-Output', rate: '8' }],
  });
  await write('update_accounting_settings', { enableDiscounting: true });
  const doc = await invoice(
    'sales',
    CUSTOMER,
    '2027-04-14',
    [
      [100, 'SR', 2, { itemDiscountPercent: 10 }],
      [100, Q4_EIGHT, 2, { itemDiscountPercent: 10 }],
      [100, 'ZR', 2],
    ],
    {},
    true
  );
  await write('update_accounting_settings', { enableDiscounting: false });
  try {
    await doc.submit();
    t.equal(
      (doc.grandTotal as Any).float,
      634,
      'posted at full price: 600.00 + 18.00 + 16.00'
    );
    for (const on of [false, true]) {
      await write('update_accounting_settings', { enableDiscounting: on });
      const r = await listings({ period: '2027-04' });
      t.deepEqual(
        body(r.sales.csv, SALES_HEADER)
          .filter((row) => row[SALES_COL['Invoice number']] === doc.name)
          .map((row) => [row[4], row[5], row[7]]),
        [
          ['200.00', '18.00', 'SR'],
          ['200.00', '16.00', ''],
          ['200.00', '0.00', 'ZR'],
        ],
        `discounting ${
          on ? 'switched on' : 'off'
        }: SR 200.00 with 18.00, the own 8% line 200.00 with 16.00 (no IRAS code), ZR 200.00`
      );
    }
  } finally {
    await write('update_accounting_settings', { enableDiscounting: true });
  }
  t.end();
});

test('refused: a company outside Singapore', async (t) => {
  const settings = fyo.singles.SystemSettings!;
  const country = settings.countryCode;
  settings.countryCode = 'us';
  try {
    const err = await refusal({ period: '2026-Q2' });
    t.deepEqual(
      [err.code, err.details?.reason, err.details?.field, err.details?.preview],
      [
        'BUSINESS_RULE_VIOLATION',
        'SG_LISTINGS_NOT_SINGAPORE',
        'period',
        GST_F5_PREVIEW_NOTE,
      ]
    );
    t.equal(
      err.message,
      "IRAS's GST sales and purchase listings are Singapore's, and this company isn't set up as a Singapore company, so Pacioli doesn't prepare them for it. Nothing was read. Open a Singapore company's books to get its listings."
    );
  } finally {
    settings.countryCode = country;
  }
  t.ok(await listings({ period: '2026-Q2' }), 'Singapore again: answers');
  t.end();
});

test('refused: no GST registration number, naming Settings', async (t) => {
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  try {
    await settings.setAndSync({ gstRegistrationNumber: '   ' } as DocValueMap);
    const err = await refusal({ period: '2026-Q2' });
    t.deepEqual(
      [err.code, err.details?.reason, err.details?.field],
      ['BUSINESS_RULE_VIOLATION', 'SG_LISTINGS_NO_GST_NUMBER', 'period']
    );
    t.equal(
      err.message,
      "This company has no GST registration number in Settings, and IRAS asks GST-registered businesses for these listings, so Pacioli doesn't prepare them. Nothing was read. If the company is registered, add its GST registration number in Settings, then ask again."
    );
  } finally {
    await settings.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  }
  t.ok(await listings({ period: '2026-Q2' }), 'the number back: answers');
  t.end();
});

test('refused: a period before 2024; the input as the F5’s', async (t) => {
  const err = await refusal({ period: '2023-Q4' });
  t.deepEqual(
    [err.code, err.details?.reason, err.details?.field],
    ['BUSINESS_RULE_VIOLATION', 'SG_LISTINGS_PERIOD_BEFORE_2024', 'period']
  );
  t.equal(
    err.message,
    "The period starts on 2023-10-01, before 1 January 2024, when GST went to 9%. Pacioli has read IRAS's rules only from 2024, so it doesn't prepare the listings for an earlier period. Choose a period from 2024-01 on, or ask the accountant for periods before 2024."
  );
  const dates = await refusal({ fromDate: '2023-12-01', toDate: '2024-02-29' });
  t.deepEqual(
    [dates.details?.reason, dates.details?.field],
    ['SG_LISTINGS_PERIOD_BEFORE_2024', 'fromDate']
  );
  const both = await refusal({
    period: '2026-Q2',
    fromDate: '2026-04-01',
    toDate: '2026-06-30',
  });
  t.equal(both.code, 'VALIDATION_ERROR', 'period and dates together');
  const first = await listings({ period: '2024-01' });
  t.deepEqual(
    [first.sales.rows, first.purchases.rows, first.sales.csv],
    [
      0,
      0,
      `\uFEFF${SALES_HEADER.map((h) => (h.includes(',') ? `"${h}"` : h)).join(
        ','
      )}\r\n`,
    ],
    '2024-01 answers: the header alone'
  );
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
