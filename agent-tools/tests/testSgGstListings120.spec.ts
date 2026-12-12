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
 * All names, numbers and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { GST_F5_PREVIEW_NOTE, gstF5ReturnOf } from '../tools/sgGstF5';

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
  if (!draft) await doc.submit();
  return doc;
}

/** As SG7's spec: a file saved before SG4b refused invoice-level discounts. */
async function savedBeforeSg4b<T>(fn: () => Promise<T>): Promise<T> {
  const settings = fyo.singles.SystemSettings!;
  const was = settings.countryCode;
  settings.countryCode = 'zz';
  try {
    return await fn();
  } finally {
    settings.countryCode = was;
  }
}

/** RFC 4180, the BOM first: rows of cells. Throws on a malformed file. */
function parseCsv(csv: string): string[][] {
  if (!csv.startsWith('﻿')) throw new Error('no BOM');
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
  const note = (await first.getReturnDoc()) as Invoice;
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
    t.ok(csv.startsWith('﻿'), `${which}: a BOM first`);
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
    `${sale} has an invoice-level discount or a discount after tax. Its rows are at the discounted amount, the discount spread over the lines in proportion to their amounts, so they add up to what was posted. The GST was computed before the discount, so the F5's boxes include the undiscounted amount; the F5 names this invoice too, for the accountant to adjust its boxes.`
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
      `﻿${SALES_HEADER.map((h) => (h.includes(',') ? `"${h}"` : h)).join(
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
