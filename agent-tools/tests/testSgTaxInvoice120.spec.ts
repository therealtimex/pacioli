/**
 * #120 SG6: the Singapore tax invoice print (agent-tools/print/sgTaxInvoice.ts
 * and pdfEngine's `draw`), print_document's `simplified` and `warnings`, on
 * a synthetic Singapore company on its own chart.
 *
 * - A one-kind SR invoice; a mixed SR/ZR/ES33 one; a line discount; a
 *   discount saved before SG4b (before and after tax); a posted USD invoice
 *   and its SGD block; a credit note; the addresses lacking (fixed on a
 *   posted invoice that keeps the addresses it was posted with), then set;
 *   lines with no GST code (draft and posted); no GST number (before it is
 *   set); simplified, its refusals (a credit note, another currency, over
 *   the limit, a ZR, ES33 or OS line, a line with no GST code) and exactly
 *   S$1,000.00; vi and pl;
 *   a sale that redeems loyalty points (alone, and with a discount after tax
 *   saved before SG4b).
 * - SG6b-2: the one simplified check (sgSimplifiedCheck) agrees with every
 *   simplified print and refusal above; the document view's
 *   `simplifiedTaxInvoice`; the simplified paper's file name and each
 *   paper's `warnings`; S4-5, a credit note returning all of an invoice
 *   saved before SG4b lacks nothing, a partial one keeps the lack.
 * - Sweep-3a: an owner's template at 8.5%, its rate in the paper's number
 *   style as the amounts are ("8.5" in every language for a Singapore
 *   company, "8,5" in a comma style); S4-5's
 *   totals rule, on such an invoice posted before rounding: a note with
 *   the same lines and quantities but other totals keeps the lack.
 * - Other countries unchanged: a Vietnamese and a United States print, and
 *   United States ones with a line and an invoice discount, in EUR with a
 *   line discount, and that one's credit note, give the model and the PDF
 *   text master 043860e8 gives (captured there, in a scratch worktree).
 *
 * The PDF's text is read as the print specs read it: the strings the
 * engine drew, in order (`render(…).texts`). All names, numbers and figures
 * are made up (shared rule 9).
 */
import { createHash } from 'crypto';
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { parseSnapshotGstNumber } from 'models/baseModels/Invoice/invoiceNow';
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
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { confirmInvoiceNowLegacyIdentity } from '../invoiceNowLegacy';
import * as olderIdentityModule from '../invoiceNowOlderIdentity';
import { olderIdentityOf } from '../invoiceNowOlderIdentity';
import { moneyToString } from '../money';
import { getPdfEngine } from '../print/pdfEngine';
import { PrintLine, printModel } from '../print/printModel';
import {
  SgSimplifiedCheck,
  sgGstRateOn,
  sgSimplifiedCheck,
} from '../print/sgTaxInvoice';
import * as sgGstF5Module from '../tools/sgGstF5';
import { setPartyGstRegistrationNumber } from '../tools/sgParty';
import { priceSale, recordReturn, recordSale } from '../till/tillWrites';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';
import { asBeforeGstn, submitAsBeforeGstn } from './sgBeforeGstn';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo();
const who = { agentId: 'sg-tax-invoice-120', reason: 'SG6 test (synthetic)' };
let seq = 0;
const k = (s: string) => `sg-tax-invoice-120-${s}-${++seq}`;

const COMPANY = 'Sample Trading Pte. Ltd. (synthetic)';
const CUSTOMER = 'Sample Customer Pte. Ltd. (synthetic)';
const USD_CUSTOMER = 'Sample Overseas Inc. (synthetic)';
const SUPPLIER = 'Sample Supplier Pte. Ltd. (synthetic)';
const ITEM = 'Sample Consulting (synthetic)';
const OWN_ZERO = 'Zero (owner’s own, synthetic)';
const OWN_EIGHT = 'Eight (owner’s own, synthetic)';
const OWN_EIGHT_HALF = 'Eight and a half (owner’s own, synthetic)';
/** Made-up numbers in the UEN's and the GST registration number's shapes. */
const UEN = '202612345K';
const GST_NO = 'M91234567X';
const RATE = 1.3456;

const names: Record<string, string> = {};

async function write(tool: string, input: Record<string, unknown>, on = fyo) {
  return (
    await invokeAgentTool(on, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

/**
 * SG6b-2: every simplified print asked of print_document here, printed or
 * refused, with the one check's answer at that moment (sgSimplifiedCheck).
 */
const asked: {
  what: string;
  refused: AgentToolError | null;
  check: SgSimplifiedCheck;
}[] = [];
async function checkOf(name: string, schemaName: string, on = fyo) {
  return sgSimplifiedCheck(on, await on.doc.getDoc(schemaName, name));
}

/** print_document's answer, and the PDF's text. */
async function printed(
  name: string,
  more: Record<string, unknown> = {},
  schemaName = 'SalesInvoice',
  on = fyo
) {
  const r = (
    await invokeAgentTool(on, 'print_document', { schemaName, name, ...more })
  ).result as Any;
  if (more.simplified === true)
    asked.push({
      what: `${schemaName} ${name}`,
      refused: null,
      check: await checkOf(name, schemaName, on),
    });
  const texts = (await getPdfEngine().render(r.print, { fontDirs: [] })).texts;
  return { r, m: r.print, texts };
}

async function refusal(
  name: string,
  more: Record<string, unknown>,
  schemaName = 'SalesInvoice',
  on = fyo
) {
  try {
    await invokeAgentTool(on, 'print_document', { schemaName, name, ...more });
  } catch (err) {
    if (err instanceof AgentToolError) {
      if (more.simplified === true)
        asked.push({
          what: `${schemaName} ${name}`,
          refused: err,
          check: await checkOf(name, schemaName, on),
        });
      return err;
    }
    throw err;
  }
  throw new Error('print_document unexpectedly printed');
}

/** SG6b-2: the approver key the view routes are read with (synthetic). */
const VIEW_TOKEN = 'synthetic-sg6b2-approver-token-0001';
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
/** A view route's answer, as the server sends it (status and payload). */
async function viewRaw(
  route: 'document' | 'print',
  params: Record<string, string>,
  query: Record<string, string> = {},
  on = fyo
) {
  process.env.PACIOLI_APPROVER_TOKEN = VIEW_TOKEN;
  return (await handleViewRequest(
    {
      method: 'GET',
      route,
      params,
      query,
      headers: { authorization: `Bearer ${VIEW_TOKEN}` },
    },
    { getFyo: () => on }
  )) as { status: number; payload: Any };
}
async function viewOf(
  route: 'document' | 'print',
  params: Record<string, string>,
  query: Record<string, string> = {},
  on = fyo
) {
  const out = await viewRaw(route, params, query, on);
  if (out.status !== 200)
    throw new Error(`${route}: ${out.status} ${JSON.stringify(out.payload)}`);
  return out.payload as Any;
}
/** The document view's `document` (the page's read). */
const docView = async (name: string, schemaName = 'SalesInvoice', on = fyo) =>
  (await viewOf('document', { schemaName, name }, {}, on)).document;

/** SG6b-2: the rows that show the company's UEN, as drawn. */
const uenRows = (texts: string[]) =>
  texts.filter((x) => x.endsWith(`: ${UEN}`));

/** The string drawn right after `label` (a total's value). */
const after = (texts: string[], label: string) => {
  const i = texts.indexOf(label);
  return i < 0 ? `(no "${label}")` : texts[i + 1];
};
/** The labels among `wanted`, in the order drawn. */
const order = (texts: string[], wanted: string[]) =>
  texts.filter((x) => wanted.includes(x));
const codes = (r: Any) => (r.warnings as Any[]).map((w) => w.code);
/** S4-5: the codes other than the addresses' (set later in this file). */
const notAddress = (r: Any) =>
  codes(r).filter((c: string) => !c.endsWith('_ADDRESS'));

/** A line: [rate, code, quantity, the line's other fields]. */
type Line = [number, string, number?, Record<string, unknown>?];

async function invoice(
  date: string,
  lines: Line[],
  fields: Record<string, unknown> = {},
  draft = false,
  party = CUSTOMER
): Promise<Invoice> {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party,
    date: parseCalendarDate(date),
    items: lines.map(([rate, tax, quantity, more]) => ({
      item: ITEM,
      rate: fyo.pesa(rate),
      quantity: quantity ?? 1,
      tax,
      ...more,
    })),
  } as DocValueMap) as Invoice;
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
 * As a company file saved before SG4b (as SG7's spec saves one): the
 * country is set aside while `fn` saves, and, as before #122, the GST is on
 * the lines before their discounts and points (Invoice.taxBaseWay 'old').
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
 * As an invoice posted before Pacioli rounded its postings (Spike 02), as
 * the listings' spec posts one: Invoice.minorUnitDecimals set aside in
 * memory while `fn` posts, so its amounts keep their fractions of a cent.
 */
async function postedBeforeRounding<T>(fn: () => Promise<T>): Promise<T> {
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

test('setup: a Singapore company on its own chart, with customers (one in USD), a supplier and an item', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: COMPANY,
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ taxId: UEN } as DocValueMap);
  await write('create_party', { name: CUSTOMER, role: 'Customer' });
  await write('create_party', {
    name: USD_CUSTOMER,
    role: 'Customer',
    currency: 'USD',
  });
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
  t.pass('ready');
  t.end();
});

test('no GST number: "Sales Invoice", no sgTaxInvoice key, warnings []', async (t) => {
  const zr = await invoice('2026-05-04', [[200, 'ZR']]);
  const { r, m, texts } = await printed(zr.name!);
  t.equal(texts[0], 'Sales Invoice', 'the title, as before');
  t.notOk('sgTaxInvoice' in m, 'the model has no sgTaxInvoice key');
  t.equal(m.title, 'Sales Invoice');
  t.deepEqual(r.warnings, [], 'warnings []');
  t.ok(
    texts.includes('Item') && texts.includes('Net total'),
    'the usual columns and totals'
  );
  t.notOk(
    texts.some((x) => x.startsWith('GST Reg. No.')),
    'no GST Reg. No.'
  );
  // SG6b-2 (Product/UX S3-1): an unregistered company's invoice keeps the
  // UEN's label as taxIdLabel gives it, in vi and pl.
  t.deepEqual(
    [
      uenRows((await printed(zr.name!, { language: 'vi' })).texts),
      uenRows((await printed(zr.name!, { language: 'pl' })).texts),
    ],
    [[`UEN: ${UEN}`], [`UEN: ${UEN}`]],
    'SG6b-2: no GST number, vi and pl: the UEN labelled explicitly in every language'
  );
  // SG6b-2: an unregistered company offers no simplified print.
  const unregistered = await refusal(zr.name!, { simplified: true });
  t.deepEqual(
    [
      unregistered.details?.printCode,
      (await docView(zr.name!)).simplifiedTaxInvoice,
    ],
    [
      'SG_SIMPLIFIED_NOT_ALLOWED',
      { offered: false, refusal: 'SG_SIMPLIFIED_NOT_ALLOWED' },
    ],
    'SG6b-2: no GST number: print_document refuses simplified, and the view offers none'
  );
  // Now registered: the rest of the file prints tax invoices.
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  t.end();
});

test('a one-kind SR invoice: the title, GST Reg. No., the UEN, the columns, 9% SR, no kinds, GST 9% without a base, the stored totals, only the address lacks', async (t) => {
  const doc = await invoice('2026-06-01', [[450, 'SR', 2]]);
  names.sr = doc.name!;
  const { r, m, texts } = await printed(doc.name!);
  t.equal(m.title, 'Tax Invoice', 'the model titled as the paper');
  t.equal(texts[0], 'Tax Invoice', 'the title');
  t.equal(texts[1], doc.name, 'the number');
  for (const s of [
    `UEN: ${UEN}`,
    `GST Reg. No.: ${GST_NO}`,
    'Description',
    'Qty',
    'Unit price',
    'Amount excl. GST',
    'GST',
  ])
    t.ok(texts.includes(s), `shows "${s}"`);
  t.ok(
    texts.indexOf(`GST Reg. No.: ${GST_NO}`) ===
      texts.indexOf(`UEN: ${UEN}`) + 1,
    'GST Reg. No. right under the UEN'
  );
  const at = texts.indexOf('900.00');
  t.deepEqual(
    texts.slice(at - 1, at + 3),
    ['450.00', '900.00', '9%', 'SR'],
    'the line: unit price, amount excl. GST, then "9%" and the code'
  );
  t.notOk(
    texts.includes('Standard-rated supplies'),
    'one kind: no kind subtotals'
  );
  t.ok(texts.includes('GST 9%'), '"GST 9%"');
  t.notOk(
    texts.some((x) => x.startsWith('GST 9% on')),
    'without a base'
  );
  t.deepEqual(
    [
      after(texts, 'Total excluding GST'),
      after(texts, 'GST 9%'),
      after(texts, 'Total including GST (SGD)'),
      after(texts, 'Outstanding'),
    ],
    ['900.00', '81.00', '981.00', '981.00'],
    'the totals'
  );
  const sg = m.sgTaxInvoice;
  t.deepEqual(
    [sg.totals.excludingGst, sg.totals.gst, sg.totals.includingGst],
    [
      moneyToString(doc.netTotal),
      moneyToString((doc.taxes as Doc[])[0].amount),
      moneyToString(doc.grandTotal),
    ],
    'the stored values: netTotal, the tax row, grandTotal'
  );
  t.deepEqual(
    r.warnings.map((w: Any) => [w.code, w.party, w.lines, w.draft]),
    [
      ['SG_TAX_INVOICE_NO_COMPANY_ADDRESS', null, [], false],
      ['SG_TAX_INVOICE_NO_PARTY_ADDRESS', CUSTOMER, [], false],
    ],
    'only the address lacks, the customer named'
  );
  t.deepEqual(r.warnings, sg.lacks, 'warnings are the model’s lacks');
  t.equal(
    r.warnings[0].text,
    "The company's address isn't recorded, and IRAS asks a tax invoice to show it. Add it with set_company_contact, then print again."
  );
  t.equal(
    r.warnings[1].text,
    `The customer's address (${CUSTOMER}) isn't recorded, and IRAS asks a tax invoice to show it. Add it with set_party_contact, then print again.`
  );
  t.notOk(
    texts.some((x) => /address|IRAS|SG_/.test(x)),
    'nothing about it on the paper'
  );
  t.equal(r.fileName, `${doc.name}.pdf`);
  t.end();
});

test('a mixed SR/ZR/ES33 invoice: the kinds in order summing to Total excluding GST, GST 9% on the SR base, Total including GST = grandTotal', async (t) => {
  const doc = await invoice('2026-06-02', [
    [450, 'SR', 2],
    [200, 'ZR'],
    [100, 'ES33'],
  ]);
  names.mixed = doc.name!;
  const { m, texts } = await printed(doc.name!);
  const kinds = [
    'Standard-rated supplies',
    'Zero-rated supplies',
    'Exempt supplies',
  ];
  t.deepEqual(
    order(texts, [
      ...kinds,
      'Out-of-scope supplies',
      'Lines with no GST code',
      'Total excluding GST',
      'GST 9% on 900.00',
      'Total including GST (SGD)',
      'Outstanding',
    ]),
    [
      ...kinds,
      'Total excluding GST',
      'GST 9% on 900.00',
      'Total including GST (SGD)',
      'Outstanding',
    ],
    'the kinds, then their sum, then GST with its base, then the total, Outstanding last'
  );
  t.deepEqual(
    kinds.map((x) => after(texts, x)),
    ['900.00', '200.00', '100.00'],
    'each kind'
  );
  t.equal(after(texts, 'Total excluding GST'), '1,200.00', 'their sum');
  t.equal(after(texts, 'GST 9% on 900.00'), '81.00', 'GST on the SR base');
  t.equal(
    after(texts, 'Total including GST (SGD)'),
    '1,281.00',
    'Total including GST'
  );
  t.equal(
    m.sgTaxInvoice.totals.includingGst,
    moneyToString(doc.grandTotal),
    '= grandTotal'
  );
  for (const [words, code] of [
    ['0%', 'ZR'],
    ['Exempt', 'ES33'],
  ])
    t.equal(texts[texts.indexOf(words) + 1], code, `"${words}  ${code}"`);
  t.deepEqual(
    m.sgTaxInvoice.gst,
    [{ rate: 9, base: '900.00', amount: '81.00' }],
    'one GST row, at 9%, on the SR lines'
  );
  t.end();
});

test('a line discount (allowed): the line’s amount is after its discount, and the totals add up', async (t) => {
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  const doc = await invoice('2026-06-03', [
    [500, 'SR', 1, { itemDiscountPercent: 10 }],
  ]);
  const { r, m, texts } = await printed(doc.name!);
  const at = texts.indexOf('500.00');
  t.deepEqual(
    texts.slice(at, at + 4),
    ['500.00', '450.00', '9%', 'SR'],
    'unit price 500.00, amount excl. GST 450.00'
  );
  t.ok(texts.includes('Discount 50.00'), 'the line’s discount under it');
  t.deepEqual(
    [
      after(texts, 'Total excluding GST'),
      after(texts, 'GST 9%'),
      after(texts, 'Total including GST (SGD)'),
    ],
    ['450.00', '40.50', '490.50'],
    '450.00 + 40.50 = 490.50'
  );
  t.equal(m.sgTaxInvoice.totals.includingGst, moneyToString(doc.grandTotal));
  t.equal(m.sgTaxInvoice.discount, null, 'no invoice-level discount');
  t.notOk(codes(r).includes('SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'), 'no lack');
  t.end();
});

test('a discount saved before SG4b: the rows placed, the stored figures, GST_BEFORE_DISCOUNT', async (t) => {
  const before = await savedBeforeSg4b(() =>
    invoice('2026-06-04', [[1000, 'SR']], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(100),
      discountAfterTax: false,
    })
  );
  const b = await printed(before.name!);
  t.deepEqual(
    order(b.texts, [
      'Discount',
      'Total excluding GST',
      'GST 9%',
      'Total including GST (SGD)',
      'Outstanding',
    ]),
    [
      'Discount',
      'Total excluding GST',
      'GST 9%',
      'Total including GST (SGD)',
      'Outstanding',
    ],
    'before tax: the discount above Total excluding GST'
  );
  t.deepEqual(
    [
      'Discount',
      'Total excluding GST',
      'GST 9%',
      'Total including GST (SGD)',
    ].map((x) => after(b.texts, x)),
    ['100.00', '900.00', '90.00', '990.00'],
    '1,000.00 − 100.00 = 900.00; + the stored GST 90.00 = 990.00'
  );
  t.deepEqual(
    [
      moneyToString((before.taxes as Doc[])[0].amount),
      moneyToString(before.grandTotal),
    ],
    ['90.00', '990.00'],
    'the stored tax row and grandTotal'
  );
  t.ok(codes(b.r).includes('SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'), 'the lack');
  t.equal(
    b.r.warnings.find(
      (w: Any) => w.code === 'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'
    ).text,
    "This invoice was saved before Pacioli's Singapore discount check, and its GST was worked out before its discount, so it charges more GST than IRAS counts. The owner should ask their accountant how to correct it."
  );
  t.deepEqual(b.m.sgTaxInvoice.discount, {
    amount: '100.00',
    applies: 'beforeGst',
  });

  const afterTax = await savedBeforeSg4b(() =>
    invoice('2026-06-05', [[200, 'SR']], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(20),
      discountAfterTax: true,
    })
  );
  const a = await printed(afterTax.name!);
  t.deepEqual(
    order(a.texts, [
      'Total excluding GST',
      'GST 9%',
      'Total including GST (SGD)',
      'Discount',
      'Amount payable (SGD)',
      'Outstanding',
    ]),
    [
      'Total excluding GST',
      'GST 9%',
      'Total including GST (SGD)',
      'Discount',
      'Amount payable (SGD)',
      'Outstanding',
    ],
    'after tax: the discount below Total including GST, then Amount payable'
  );
  t.deepEqual(
    [
      'Total excluding GST',
      'GST 9%',
      'Total including GST (SGD)',
      'Discount',
      'Amount payable (SGD)',
    ].map((x) => after(a.texts, x)),
    ['200.00', '18.00', '218.00', '20.00', '198.00'],
    '200.00 + 18.00 = 218.00; − 20.00 = 198.00'
  );
  t.equal(
    a.m.sgTaxInvoice.totals.amountPayable,
    moneyToString(afterTax.grandTotal),
    'Amount payable is grandTotal'
  );
  t.ok(codes(a.r).includes('SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'), 'the lack');

  // SG4b allows a credit note returning all of such an invoice, saved
  // after the check.
  const returned = await creditNote(before.name!, '2026-06-16');
  const c = await printed(returned.name!);
  t.deepEqual(
    [
      'Discount',
      'Total excluding GST',
      'GST 9%',
      'Total including GST (SGD)',
    ].map((x) => after(c.texts, x)),
    ['-100.00', '-900.00', '-90.00', '-990.00'],
    'its credit note, all of it returned: the same rows, negative'
  );
  t.equal(
    c.m.sgTaxInvoice.totals.includingGst,
    moneyToString(returned.grandTotal),
    'as stored'
  );
  // S4-5 (SG6b-2): it nets its invoice to zero, GST included (#122: a
  // return follows its invoice), so it reverses no more GST than charged.
  t.deepEqual(
    notAddress(c.r),
    [],
    'S4-5: all of it returned (its reason stated, task rsn): no GST_BEFORE_DISCOUNT'
  );
  names.oldWayDiscount = before.name!;
  t.end();
});

test('S4-5: a credit note returning part of an invoice saved before SG4b keeps GST_BEFORE_DISCOUNT; all of it, every line and the same totals, lacks nothing', async (t) => {
  const two = await savedBeforeSg4b(() =>
    invoice('2026-06-06', [[500, 'SR', 2]], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(80),
      discountAfterTax: false,
    })
  );
  // Part of it: one of the line's two.
  const original = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    two.name!
  )) as Invoice;
  const part = withReturnReason(await original.getReturnDoc()) as Invoice;
  await part.set('date', parseCalendarDate('2026-06-17'));
  await (part.items as Doc[])[0].set('quantity', -1);
  await part.runFormulas();
  await part.sync();
  await part.submit();
  const p = await printed(part.name!);
  t.deepEqual(
    [notAddress(p.r), p.m.sgTaxInvoice.discount?.applies],
    [['SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'], 'beforeGst'],
    'a partial return (half the quantity): the lack stays'
  );
  t.equal(
    p.r.warnings.find(
      (w: Any) => w.code === 'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'
    )?.text,
    "The invoice this credit note returns was saved before Pacioli's Singapore discount check, and its GST was worked out before its discount, so this credit note reverses more GST than IRAS counts. The owner should ask their accountant how to correct it.",
    'its words unchanged'
  );
  // The rest of it: all that is still unreturned, but not the whole invoice.
  const rest = await creditNote(two.name!, '2026-06-18');
  t.ok(
    codes((await printed(rest.name!)).r).includes(
      'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'
    ),
    'the note returning the rest after it: not the whole invoice, so the lack stays'
  );

  // Verifier S3-1 on SG6b-2: the quantity rule on its own. A free line
  // returned in part keeps the totals but not the quantity: not the whole
  // invoice, so the lack stays. (On a file Pacioli rounded, the totals rule
  // can't be reached by a saved note: a return keeps its invoice's prices,
  // and a note with all its lines and quantities is its completion, which
  // takes the invoice's amounts, tax rows and discount whatever its own
  // line discount or template. An invoice posted before rounding has no
  // completion: sweep-3a's test below.)
  const free = await savedBeforeSg4b(() =>
    invoice(
      '2026-06-08',
      [
        [500, 'SR', 2],
        [0, 'SR', 2],
      ],
      {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(80),
        discountAfterTax: false,
      }
    )
  );
  const freeDoc = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    free.name!
  )) as Invoice;
  const onlyOne = withReturnReason(await freeDoc.getReturnDoc()) as Invoice;
  await onlyOne.set('date', parseCalendarDate('2026-06-19'));
  const freeLine = (onlyOne.items as Doc[]).find((l) =>
    Boolean((l.rate as Any)?.isZero?.())
  )!;
  await freeLine.set('quantity', -1);
  await onlyOne.runFormulas();
  await onlyOne.sync();
  await onlyOne.submit();
  t.deepEqual(
    [onlyOne.netTotal, onlyOne.grandTotal].map((x) => moneyToString(x)),
    [freeDoc.netTotal, freeDoc.grandTotal].map((x) =>
      moneyToString((x as Any).neg())
    ),
    'the same totals as its invoice'
  );
  t.ok(
    codes((await printed(onlyOne.name!)).r).includes(
      'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'
    ),
    'a free line returned in part: the same totals, another quantity, so the lack stays'
  );

  // All of a two-line invoice in one note: no lack.
  const three = await savedBeforeSg4b(() =>
    invoice(
      '2026-06-07',
      [
        [400, 'SR'],
        [250, 'SR', 3],
      ],
      {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(60),
        discountAfterTax: false,
      }
    )
  );
  const whole = await creditNote(three.name!, '2026-06-19');
  const w = await printed(whole.name!);
  t.deepEqual(
    [
      notAddress(w.r),
      moneyToString(whole.grandTotal),
      moneyToString(three.grandTotal),
    ],
    [
      [],
      `-${moneyToString(three.grandTotal)}`,
      moneyToString(three.grandTotal),
    ],
    'all of a two-line invoice in one note, the same totals negated: no lack'
  );
  t.end();
});

test('S4-5 (sweep-3a): the totals rule, on an old-way invoice posted before rounding: a note with the same lines and quantities and a 10% line discount has other totals, so it keeps GST_BEFORE_DISCOUNT', async (t) => {
  // Such an invoice has no completion (Invoice.getReturnCompletion: its
  // amounts aren't whole cents), so its note is computed: its own line
  // discount stands, and its totals are its own. Its net total differs
  // through its own rounding alone (−200.01 against 200.008), so the
  // totals would differ even without the discount; the discount is what
  // moves its GST and grand total (sweep-3a verifier S4).
  const legacy = await postedBeforeRounding(() =>
    savedBeforeSg4b(() =>
      invoice('2026-06-09', [[100.004, 'SR', 2]], {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(10),
        discountAfterTax: false,
      })
    )
  );
  const original = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    legacy.name!
  )) as Invoice;
  const note = withReturnReason(await original.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-06-20'));
  await (note.items as Doc[])[0].set('itemDiscountPercent', 10);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  const lines = (d: Invoice) =>
    ((d.items ?? []) as Doc[]).map((l) => [
      l.item,
      Math.abs(Number(l.quantity)),
    ]);
  const totals = (d: Invoice) => [
    moneyToString(d.netTotal),
    ((d.taxes ?? []) as Doc[]).map((x) => moneyToString(x.amount)),
    moneyToString(d.grandTotal),
  ];
  t.deepEqual(
    [lines(note), (note.items as Doc[])[0].itemDiscountPercent],
    [lines(original), 10],
    'the same lines and quantities, the line 10% off'
  );
  t.deepEqual(
    [totals(original), totals(note)],
    [
      ['200.008', ['18.00072'], '208.00872'],
      // Issue 195: at 10% off its line, the note takes 9.00 of the 10.00 off the whole, not all of it.
      ['-200.01', ['-16.20'], '-187.21'],
    ],
    'other totals than its invoice’s: the net by its rounding, the GST and the grand total by the discount too'
  );
  t.deepEqual(
    notAddress((await printed(note.name!)).r),
    ['SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'],
    'not the whole invoice by its totals, so the lack stays'
  );
  t.end();
});

/**
 * Three USD lines of 33.34 at 1.3456: each posts 44.86 SGD (134.58), where
 * their sum converted at once would be 134.59 (100.02 × 1.3456 =
 * 134.586912). GST 9.00 USD posts 12.11 SGD; baseGrandTotal 146.69.
 */
const USD_LINES: Line[] = [
  [33.34, 'SR'],
  [33.34, 'SR'],
  [33.34, 'SR'],
];

test('a posted USD invoice: the SGD block at the stored rate, its GST the GST account’s ledger amount, its total baseGrandTotal, the three adding up', async (t) => {
  const doc = await invoice(
    '2026-06-08',
    USD_LINES,
    { exchangeRate: RATE },
    false,
    USD_CUSTOMER
  );
  names.usd = doc.name!;
  const { m, texts } = await printed(doc.name!);
  t.equal(m.currency, 'USD');
  t.equal(
    after(texts, 'Total including GST (USD)'),
    '109.02',
    'the invoice’s own total, in USD'
  );
  const head = texts.indexOf('In SGD at 1 USD = 1.3456 SGD');
  t.ok(
    head > texts.indexOf('Total including GST (USD)'),
    'the SGD block, under the totals'
  );
  t.deepEqual(
    texts.slice(head + 1, head + 7),
    [
      'Total excluding GST',
      '134.58',
      'GST',
      '12.11',
      'Total including GST (SGD)',
      '146.69',
    ],
    'the three totals in SGD: excluding GST is including less GST (134.58, as the lines posted), not 100.02 converted at once (134.59)'
  );
  const outstanding = moneyToString(doc.outstandingAmount);
  t.equal(outstanding, '146.69', 'the stored outstandingAmount, in SGD');
  t.deepEqual(
    texts.slice(head + 7, head + 9),
    ['Outstanding (SGD)', outstanding],
    'Outstanding last, after the SGD block, labelled in SGD'
  );
  t.notOk(
    texts.includes('Outstanding'),
    'no unlabelled Outstanding under the USD total'
  );
  t.deepEqual(
    order(texts, [
      'Total including GST (USD)',
      'In SGD at 1 USD = 1.3456 SGD',
      'Total including GST (SGD)',
      'Outstanding (SGD)',
    ]),
    [
      'Total including GST (USD)',
      'In SGD at 1 USD = 1.3456 SGD',
      'Total including GST (SGD)',
      'Outstanding (SGD)',
    ],
    'the USD total, the SGD block, then Outstanding (SGD)'
  );
  for (const [language, word] of [
    ['vi', 'Còn lại (SGD)'],
    ['pl', 'Pozostało do zapłaty (SGD)'],
  ])
    t.equal(
      after((await printed(doc.name!, { language })).texts, word),
      outstanding,
      `${language}: "${word}"`
    );
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      referenceName: doc.name!,
      account: 'GST-Output',
      reverted: false,
    },
  })) as { debit: string; credit: string }[];
  const ledgerGst = rows.reduce(
    (a, r) => a.add(fyo.pesa(r.credit)).sub(fyo.pesa(r.debit)),
    fyo.pesa(0)
  );
  const d = m.sgTaxInvoice.sgd;
  t.deepEqual(
    [d.rate, d.source, d.gst, d.includingGst],
    [
      RATE,
      'posted',
      moneyToString(ledgerGst),
      moneyToString(doc.baseGrandTotal),
    ],
    'GST from GST-Output’s ledger rows, the total baseGrandTotal'
  );
  t.equal(
    moneyToString(fyo.pesa(d.excludingGst).add(fyo.pesa(d.gst))),
    d.includingGst,
    'excluding + GST = including'
  );

  const draft = await invoice(
    '2026-06-09',
    USD_LINES,
    { exchangeRate: RATE },
    true,
    USD_CUSTOMER
  );
  const dd = (await printed(draft.name!)).m.sgTaxInvoice.sgd;
  t.deepEqual(
    [dd.source, dd.excludingGst, dd.gst, dd.includingGst],
    ['converted', '134.58', '12.11', '146.69'],
    'a draft: converted as the posting rounds, row by row'
  );
  const sr = await printed(names.sr);
  t.equal(sr.m.sgTaxInvoice.sgd, null, 'an SGD invoice: no SGD block');
  t.deepEqual(
    sr.texts.slice(
      sr.texts.indexOf('Total including GST (SGD)'),
      sr.texts.indexOf('Total including GST (SGD)') + 4
    ),
    ['Total including GST (SGD)', '981.00', 'Outstanding', '981.00'],
    'and Outstanding where it was, unlabelled'
  );
  t.end();
});

const CN_COMPANY_LIVE =
  "The company's address isn't recorded, and IRAS asks a credit note to show it. Add it with set_company_contact, then print again.";
const cnPartyLive = (party: string) =>
  `The customer's address (${party}) isn't recorded, and IRAS asks a credit note to show it. Add it with set_party_contact, then print again.`;
const CN_COMPANY_FIXED =
  "The company's address isn't on this credit note: it was posted without one, and a posted credit note keeps the addresses it was posted with. IRAS asks a credit note to show it. Add it with set_company_contact for later documents; the owner should ask their accountant how to correct this one.";
const cnPartyFixed = (party: string) =>
  `The customer's address (${party}) isn't on this credit note: it was posted without one, and a posted credit note keeps the addresses it was posted with. IRAS asks a credit note to show it. Add it with set_party_contact for later documents; the owner should ask their accountant how to correct this one.`;

/** A posted credit note returning all of `of`. */
async function creditNote(of: string, date: string): Promise<Invoice> {
  const original = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    of
  )) as Invoice;
  const note = withReturnReason(await original.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate(date));
  await note.runFormulas();
  await note.sync();
  await note.submit();
  return note;
}

test('a credit note: "Credit Note", "Credits SINV-…, issued <date>", its reason under it, the same blocks; NO_REASON only on a note stored without one', async (t) => {
  const original = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    names.sr
  )) as Invoice;
  const note = withReturnReason(await original.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-06-15'));
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  names.note = note.name!;
  const { r, m, texts } = await printed(note.name!);
  t.equal(m.title, 'Credit Note', 'the model keeps its title');
  t.equal(texts[0], 'Credit Note', 'the title');
  const credits = `Credits ${names.sr}, issued 2026-06-01`;
  t.ok(texts.includes(credits), `"${credits}"`);
  t.notOk(
    texts.some((x) => x.startsWith('Returns:')),
    'in place of "Returns: …"'
  );
  t.ok(
    texts.indexOf(credits) > texts.indexOf('Date: 2026-06-15') &&
      texts.indexOf(credits) < texts.indexOf('From'),
    'under the number, with the facts'
  );
  for (const s of [`GST Reg. No.: ${GST_NO}`, 'Amount excl. GST', '9%', 'SR'])
    t.ok(texts.includes(s), `shows "${s}"`);
  t.deepEqual(
    ['Total excluding GST', 'GST 9%', 'Total including GST (SGD)'].map((x) =>
      after(texts, x)
    ),
    ['-450.00', '-40.50', '-490.50'],
    'the three totals, as stored (negative)'
  );
  t.equal(m.sgTaxInvoice.totals.includingGst, moneyToString(note.grandTotal));
  t.deepEqual(m.sgTaxInvoice.creditNote, {
    invoice: names.sr,
    date: '2026-06-01',
  });
  // task rsn: the note states its reason, under the invoice it credits,
  // so IRAS's reason for the credit is there and nothing lacks it.
  t.equal(
    texts[texts.indexOf(credits) + 1],
    'Reason: Goods returned (test)',
    'its reason, right under "Credits …"'
  );
  t.notOk(codes(r).includes('SG_CREDIT_NOTE_NO_REASON'), 'no NO_REASON');
  // A note stored before the reason was asked for still lacks it.
  await fyo.db.update(ModelNameEnum.SalesInvoice, {
    name: note.name!,
    returnReason: null,
  });
  fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, note.name!);
  const { r: old, texts: oldTexts } = await printed(note.name!);
  t.notOk(
    oldTexts.some((x) => x.startsWith('Reason:')),
    'stored without one: no Reason line'
  );
  t.ok(codes(old).includes('SG_CREDIT_NOTE_NO_REASON'), 'NO_REASON');
  t.equal(
    old.warnings.find((w: Any) => w.code === 'SG_CREDIT_NOTE_NO_REASON').text,
    'IRAS asks a credit note to state the reason for the credit. This one was saved before Pacioli asked for a reason, so it has none. Tell the owner to state it on the credit note before sending it.'
  );
  t.deepEqual(
    r.warnings
      .filter((w: Any) => /ADDRESS/.test(w.code as string))
      .map((w: Any) => [w.code, w.fixed, w.text]),
    [
      ['SG_TAX_INVOICE_NO_COMPANY_ADDRESS', false, CN_COMPANY_LIVE],
      ['SG_TAX_INVOICE_NO_PARTY_ADDRESS', false, cnPartyLive(CUSTOMER)],
    ],
    'its address lacks say credit note'
  );
  t.end();
});

const COMPANY_ADDRESS = {
  addressLine1: '12 Sample Road',
  city: 'Singapore',
  postalCode: '000000',
  country: 'Singapore',
};
const ADDRESSED = 'Sample Addressed Pte. Ltd. (synthetic)';

/** The address lacks: [code, party, fixed]. */
const addressLacks = (r: Any) =>
  (r.warnings as Any[])
    .filter((w) => /ADDRESS/.test(w.code as string))
    .map((w) => [w.code, w.party, w.fixed]);

const COMPANY_FIXED =
  "The company's address isn't on this invoice: it was posted without one, and a posted invoice keeps the addresses it was posted with. IRAS asks a tax invoice to show it. Add it with set_company_contact for later invoices; to correct this one, issue a credit note and a new invoice, for the owner to approve.";
const COMPANY_LIVE =
  "The company's address isn't recorded, and IRAS asks a tax invoice to show it. Add it with set_company_contact, then print again.";
const partyFixed = (party: string) =>
  `The customer's address (${party}) isn't on this invoice: it was posted without one, and a posted invoice keeps the addresses it was posted with. IRAS asks a tax invoice to show it. Add it with set_party_contact for later invoices; to correct this one, issue a credit note and a new invoice, for the owner to approve.`;
const partyLive = (party: string) =>
  `The customer's address (${party}) isn't recorded, and IRAS asks a tax invoice to show it. Add it with set_party_contact, then print again.`;

test('the addresses: each lack with its party, `fixed` as the print decides (#50), nothing on paper; with both set, no address lacks', async (t) => {
  // Posted with neither address: neither snapshot is set, which reads as an
  // invoice posted before #50, so it prints the current addresses.
  const { r } = await printed(names.mixed);
  t.deepEqual(
    addressLacks(r),
    [
      ['SG_TAX_INVOICE_NO_COMPANY_ADDRESS', null, false],
      ['SG_TAX_INVOICE_NO_PARTY_ADDRESS', CUSTOMER, false],
    ],
    'posted with no address at all: not fixed, it prints the current ones'
  );
  t.deepEqual(
    r.warnings.slice(0, 2).map((w: Any) => w.text),
    [COMPANY_LIVE, partyLive(CUSTOMER)],
    'so the texts say to add them and print again'
  );

  // A customer with an address, the company without: posted, the invoice
  // keeps the customer's address and no company address.
  await write('create_party', { name: ADDRESSED, role: 'Customer' });
  await write('set_party_contact', {
    party: ADDRESSED,
    address: { ...COMPANY_ADDRESS, addressLine1: '56 Sample Lane' },
  });
  const keptNoCompany = await invoice(
    '2026-06-10',
    [[10, 'SR']],
    {},
    false,
    ADDRESSED
  );
  names.keptNoCompany = keptNoCompany.name!;
  const p1 = await printed(keptNoCompany.name!);
  t.deepEqual(
    addressLacks(p1.r),
    [['SG_TAX_INVOICE_NO_COMPANY_ADDRESS', null, true]],
    'posted with the customer’s address only: the company’s lack is fixed'
  );
  t.equal(p1.r.warnings[0].text, COMPANY_FIXED, 'the fixed text');
  t.ok(p1.texts.includes('56 Sample Lane'), 'the customer’s address printed');
  const cn1 = await printed(
    (
      await creditNote(keptNoCompany.name!, '2026-06-16')
    ).name!
  );
  t.deepEqual(
    addressLacks(cn1.r),
    [['SG_TAX_INVOICE_NO_COMPANY_ADDRESS', null, true]],
    'a credit note posted with the customer’s address only: fixed too'
  );
  t.equal(
    cn1.r.warnings[0].text,
    CN_COMPANY_FIXED,
    'the credit note’s fixed text'
  );
  const d1 = await invoice('2026-06-10', [[10, 'SR']], {}, true, ADDRESSED);
  t.deepEqual(
    addressLacks((await printed(d1.name!)).r),
    [['SG_TAX_INVOICE_NO_COMPANY_ADDRESS', null, false]],
    'a draft: not fixed'
  );
  t.equal(
    (await printed(d1.name!)).r.warnings[0].text,
    COMPANY_LIVE,
    'the draft’s text: add it, then print again'
  );

  await write('set_company_contact', {
    email: 'books@example.com',
    address: COMPANY_ADDRESS,
  });
  const company = await printed(names.mixed);
  t.deepEqual(
    codes(company.r),
    ['SG_TAX_INVOICE_NO_PARTY_ADDRESS'],
    'the company’s set: only the customer’s lacks'
  );
  t.ok(
    company.texts.includes('12 Sample Road'),
    'the invoice posted with no address at all now prints the company’s'
  );
  const p1Again = await printed(keptNoCompany.name!);
  t.deepEqual(
    addressLacks(p1Again.r),
    [['SG_TAX_INVOICE_NO_COMPANY_ADDRESS', null, true]],
    'the company’s set: the invoice posted without it still lacks it, still fixed'
  );
  t.notOk(
    p1Again.texts.includes('12 Sample Road'),
    'and its paper still has no company address'
  );
  t.deepEqual(
    addressLacks((await printed(d1.name!)).r),
    [],
    'the draft follows: no lack'
  );

  // The company with its address, the customer without: posted, the
  // invoice keeps the company's address and no customer address.
  const keptNoParty = await invoice('2026-06-10', [[20, 'SR']]);
  names.keptNoParty = keptNoParty.name!;
  const p2 = await printed(keptNoParty.name!);
  t.deepEqual(
    addressLacks(p2.r),
    [['SG_TAX_INVOICE_NO_PARTY_ADDRESS', CUSTOMER, true]],
    'posted with the company’s address only: the customer’s lack is fixed'
  );
  t.equal(p2.r.warnings[0].text, partyFixed(CUSTOMER), 'the fixed text');
  const cn2 = await creditNote(keptNoParty.name!, '2026-06-16');
  const cn2p = await printed(cn2.name!);
  t.deepEqual(
    addressLacks(cn2p.r),
    [['SG_TAX_INVOICE_NO_PARTY_ADDRESS', CUSTOMER, true]],
    'a credit note posted with the company’s address only: fixed too'
  );
  t.equal(
    cn2p.r.warnings[0].text,
    cnPartyFixed(CUSTOMER),
    'the credit note’s fixed text'
  );
  const d2 = await invoice('2026-06-10', [[20, 'SR']], {}, true);
  const d2p = await printed(d2.name!);
  t.deepEqual(
    addressLacks(d2p.r),
    [['SG_TAX_INVOICE_NO_PARTY_ADDRESS', CUSTOMER, false]],
    'a draft: not fixed'
  );
  t.equal(d2p.r.warnings[0].text, partyLive(CUSTOMER), 'the draft’s text');

  await write('set_party_contact', {
    party: CUSTOMER,
    address: {
      addressLine1: '34 Sample Avenue',
      city: 'Singapore',
      postalCode: '000000',
      country: 'Singapore',
    },
  });
  const both = await printed(names.mixed);
  t.deepEqual(both.r.warnings, [], 'both set: no lacks');
  t.ok(both.texts.includes('12 Sample Road'), 'the company’s address printed');
  t.ok(both.texts.includes('34 Sample Avenue'), 'the customer’s');
  const fromAt = both.texts.indexOf(`UEN: ${UEN}`);
  t.deepEqual(
    both.texts.slice(fromAt, fromAt + 3),
    [`UEN: ${UEN}`, `GST Reg. No.: ${GST_NO}`, 'Email: books@example.com'],
    'From: the UEN, then GST Reg. No., then the contact'
  );
  const p2Again = await printed(keptNoParty.name!);
  t.deepEqual(
    addressLacks(p2Again.r),
    [['SG_TAX_INVOICE_NO_PARTY_ADDRESS', CUSTOMER, true]],
    'both set: the invoice posted without the customer’s still lacks it, still fixed'
  );
  t.notOk(
    p2Again.texts.includes('34 Sample Avenue'),
    'and its paper still has no customer address'
  );
  t.deepEqual(
    addressLacks((await printed(cn2.name!)).r),
    [['SG_TAX_INVOICE_NO_PARTY_ADDRESS', CUSTOMER, true]],
    'and so does its credit note'
  );
  t.deepEqual(
    addressLacks((await printed(names.sr)).r),
    [],
    'posted with no address at all, it prints both now'
  );
  t.deepEqual(
    (await printed(d2.name!)).r.warnings,
    [],
    'the earlier draft lacks neither'
  );
  const fresh = await invoice('2026-06-10', [[30, 'SR']], {}, true);
  t.deepEqual(
    (await printed(fresh.name!)).r.warnings,
    [],
    'a new draft lacks neither'
  );
  t.end();
});

test('lines with no GST code, draft and posted: "—" in the GST cell, the lack with lines and draft', async (t) => {
  const lines: Line[] = [
    [50, 'SR'],
    [20, ''],
  ];
  const draft = await invoice('2026-06-10', lines, {}, true);
  const d = await printed(draft.name!);
  const dash = d.texts.indexOf('—');
  t.deepEqual(
    d.texts.slice(dash - 2, dash + 1),
    ['20.00', '20.00', '—'],
    'the uncoded line’s GST cell: "—"'
  );
  t.ok(d.texts.includes('DRAFT'), 'a draft keeps its watermark');
  t.deepEqual(
    d.r.warnings.map((w: Any) => [w.code, w.lines, w.draft, w.text]),
    [
      [
        'SG_TAX_INVOICE_UNCODED_LINES',
        [2],
        true,
        'Line 2 has no GST code, so its GST cell prints "—". Give it a GST code before the invoice is posted.',
      ],
    ],
    'the draft: line 2, draft, give it a code'
  );
  t.deepEqual(
    order(d.texts, ['Standard-rated supplies', 'Lines with no GST code']),
    ['Standard-rated supplies', 'Lines with no GST code'],
    'mixed with SR: the no-code kind'
  );

  const posted = await invoice('2026-06-11', [...lines, [10, OWN_ZERO]]);
  const p = await printed(posted.name!);
  t.deepEqual(
    p.r.warnings.map((w: Any) => [w.code, w.lines, w.draft, w.text]),
    [
      [
        'SG_TAX_INVOICE_UNCODED_LINES',
        [2, 3],
        false,
        'Lines 2 and 3 have no GST code, so their GST cells print "—". A posted invoice can\'t be edited: correct it with a credit note and a new invoice, for the owner to approve.',
      ],
    ],
    'posted: lines 2 and 3 (another template counts as uncoded), the way out a credit note'
  );
  t.deepEqual(
    p.r.warnings.map((w: Any) => [w.code, w.fixed]),
    [['SG_TAX_INVOICE_UNCODED_LINES', false]],
    'posted with both addresses kept: `fixed` stays false on another code'
  );
  // Line 3's cell: "—", its template's name small under it (too long to
  // fit beside it), wrapped to the column.
  const third = p.texts.lastIndexOf('—');
  t.deepEqual(
    [p.texts[third - 1], p.texts.slice(third + 1, third + 3).join(' ')],
    ['10.00', OWN_ZERO],
    'another template: "—" with its name'
  );
  t.deepEqual(
    p.m.sgTaxInvoice.lines.map((l: Any) => [l.code, l.otherTemplate, l.kind]),
    [
      ['SR', null, 'standard'],
      [null, null, 'none'],
      [null, OWN_ZERO, 'none'],
    ]
  );
  t.end();
});

test('an owner’s template at another rate: one GST row per rate, each on its own lines, adding up to the stored tax row', async (t) => {
  await write('create_tax_template', {
    name: OWN_EIGHT,
    details: [{ account: 'GST-Output', rate: '8' }],
  });
  const doc = await invoice('2026-06-11', [
    [100, 'SR'],
    [50.05, OWN_EIGHT],
  ]);
  const { r, m, texts } = await printed(doc.name!);
  t.deepEqual(
    m.sgTaxInvoice.gst,
    [
      { rate: 9, base: '100.00', amount: '9.00' },
      { rate: 8, base: '50.05', amount: '4.00' },
    ],
    'SR 9% on 100.00 = 9.00; the owner’s 8% on 50.05 = 4.004, 4.00'
  );
  t.equal(
    moneyToString((doc.taxes as Doc[])[0].amount),
    '13.00',
    'the one stored tax row (one per account)'
  );
  t.deepEqual(
    [
      after(texts, 'Total excluding GST'),
      after(texts, 'GST 9% on 100.00'),
      after(texts, 'GST 8% on 50.05'),
      after(texts, 'Total including GST (SGD)'),
    ],
    ['150.05', '9.00', '4.00', '163.05'],
    '150.05 + 9.00 + 4.00 = 163.05'
  );
  t.equal(m.sgTaxInvoice.totals.includingGst, moneyToString(doc.grandTotal));
  t.deepEqual(
    r.warnings.map((w: Any) => [w.code, w.lines]),
    [['SG_TAX_INVOICE_UNCODED_LINES', [2]]],
    'its line has no Singapore supply code'
  );
  t.end();
});

test('sweep-3a (SG6b-1 verifier S4-4): an owner’s template at 8.5%, its rate in the paper’s number style, as its amounts are, in en, vi and pl', async (t) => {
  await write('create_tax_template', {
    name: OWN_EIGHT_HALF,
    details: [{ account: 'GST-Output', rate: '8.5' }],
  });
  const doc = await invoice('2026-06-12', [
    [100, 'SR'],
    [50, OWN_EIGHT_HALF],
  ]);
  const rows = {
    en: ['GST 9% on 100.00', 'GST 8.5% on 50.00'],
    vi: ['GST 9% trên 100.00', 'GST 8.5% trên 50.00'],
    pl: ['GST 9% od 100.00', 'GST 8.5% od 50.00'],
  };
  for (const language of ['en', 'vi', 'pl'] as const) {
    const { m, texts } = await printed(doc.name!, { language });
    t.deepEqual(
      [m.sgTaxInvoice.gst[1].rate, rows[language].map((w) => after(texts, w))],
      [8.5, ['9.00', '4.25']],
      `${language}: "${rows[language][1]}" (the model keeps 8.5); 9% as before`
    );
  }
  // A line's GST cell shows the rate its SR or ZR template stores: drawn
  // from a model whose SR line is at 8.5%.
  const sr = await invoice('2026-06-12', [[100, 'SR']]);
  for (const [language, cell] of [
    ['en', '8.5%'],
    ['vi', '8.5%'],
    ['pl', '8.5%'],
  ] as const) {
    const { m } = await printed(sr.name!, { language });
    m.sgTaxInvoice.lines[0].rate = 8.5;
    m.sgTaxInvoice.gst[0].rate = 8.5;
    const texts = (await getPdfEngine().render(m, { fontDirs: [] })).texts;
    const at = texts.indexOf('100.00');
    t.deepEqual(
      [texts.slice(at, at + 4), texts.filter((x) => /^GST \d/.test(x))],
      [['100.00', '100.00', cell, 'SR'], [`GST ${cell}`]],
      `${language}: the line's "${cell}" and "GST ${cell}"`
    );
  }
  // In a comma number style the rate takes the comma, as the amounts do.
  {
    const { m } = await printed(sr.name!, { language: 'pl' });
    m.sgTaxInvoice.lines[0].rate = 8.5;
    m.sgTaxInvoice.gst[0].rate = 8.5;
    m.numberStyle = { ...m.numberStyle, locale: 'pl-PL' };
    const texts = (await getPdfEngine().render(m, { fontDirs: [] })).texts;
    const at = texts.indexOf('100,00');
    t.deepEqual(
      [texts.slice(at, at + 4), texts.filter((x) => /^GST \d/.test(x))],
      [['100,00', '100,00', '8,5%', 'SR'], ['GST 8,5%']],
      'a comma number style: the line\'s "8,5%" and "GST 8,5%"'
    );
  }
  t.end();
});

const NOT_SR_LEAD =
  'A simplified tax invoice is only for standard-rated supplies, because it says the whole price includes GST: IRAS rules out zero-rated and exempt supplies, and an out-of-scope or customer-accounting line bears no GST either.';

test('simplified: the paper, each refusal with its code, exactly S$1,000.00 allowed', async (t) => {
  const small = await invoice('2026-06-12', [[100, 'SR']]);
  const { r, m, texts } = await printed(small.name!, { simplified: true });
  t.equal(m.sgTaxInvoice.simplified, true);
  t.equal(texts[0], 'Tax Invoice', 'the title');
  t.ok(
    texts.includes(`GST Reg. No.: ${GST_NO}`) && texts.includes('Bill to'),
    'From and Bill to'
  );
  t.ok(
    texts.includes('Description') && texts.includes('Qty'),
    'Description and Qty'
  );
  for (const s of [
    'Unit price',
    'Amount excl. GST',
    '100.00',
    '9%',
    'Total excluding GST',
    'GST 9%',
    'Standard-rated supplies',
    'Outstanding',
  ])
    t.notOk(texts.includes(s), `no "${s}"`);
  const total = texts.indexOf('Total including GST (SGD)');
  t.deepEqual(
    texts.slice(total, total + 3),
    ['Total including GST (SGD)', '109.00', 'Price payable includes GST'],
    'the total including GST, and under it "Price payable includes GST"'
  );
  t.deepEqual(r.warnings, [], 'no customer address asked');

  const big = await invoice('2026-06-13', [[1000, 'SR']]);
  const over = await refusal(big.name!, { simplified: true });
  t.deepEqual(
    [over.code, over.details?.printCode, over.details?.field, over.message],
    [
      'VALIDATION_ERROR',
      'SG_SIMPLIFIED_OVER_LIMIT',
      'simplified',
      'A simplified tax invoice is only for a total of S$1,000 or less including GST; this one is S$1,090.00. Print the full tax invoice.',
    ],
    'over S$1,000'
  );
  const zr = await invoice('2026-06-14', [
    [100, 'SR'],
    [50, 'ZR'],
    [20, 'OS'],
  ]);
  const notSr = await refusal(zr.name!, { simplified: true });
  t.deepEqual(
    [notSr.details?.printCode, notSr.details?.lines, notSr.message],
    [
      'SG_SIMPLIFIED_NOT_STANDARD_RATED',
      [
        { line: 2, code: 'ZR' },
        { line: 3, code: 'OS' },
      ],
      `${NOT_SR_LEAD} Here line 2 is ZR (zero-rated) and line 3 is OS (out of scope). Print the full tax invoice.`,
    ],
    'a ZR and an OS line: each named with its code'
  );
  const os = await invoice('2026-06-14', [
    [100, 'SR'],
    [40, 'OS'],
  ]);
  const osOnly = await refusal(os.name!, { simplified: true });
  t.deepEqual(
    [osOnly.details?.printCode, osOnly.details?.lines, osOnly.message],
    [
      'SG_SIMPLIFIED_NOT_STANDARD_RATED',
      [{ line: 2, code: 'OS' }],
      `${NOT_SR_LEAD} Here line 2 is OS (out of scope). Print the full tax invoice.`,
    ],
    'an OS line refuses too: it bears no GST'
  );
  const es = await invoice('2026-06-14', [
    [100, 'SR'],
    [30, 'ES33'],
  ]);
  t.equal(
    (await refusal(es.name!, { simplified: true })).message,
    `${NOT_SR_LEAD} Here line 2 is ES33 (exempt). Print the full tax invoice.`,
    'an exempt line'
  );

  // A line with no Singapore code: no tax, or another template.
  const posted = await invoice('2026-06-14', [
    [100, 'SR'],
    [75, ''],
  ]);
  const p = await refusal(posted.name!, { simplified: true });
  t.deepEqual(
    [p.details?.printCode, p.details?.lines, p.message],
    [
      'SG_SIMPLIFIED_UNCODED_LINES',
      [2],
      "Line 2 has no GST code, so Pacioli can't show that its price includes GST, as a simplified tax invoice says. A posted invoice can't be edited: correct it with a credit note and a new invoice, for the owner to approve, or print the full tax invoice.",
    ],
    'posted, line 2 with no tax: refused, the way out a credit note'
  );
  const draft = await invoice(
    '2026-06-14',
    [
      [100, 'SR'],
      [5, ''],
      [5, OWN_ZERO],
    ],
    {},
    true
  );
  const d = await refusal(draft.name!, { simplified: true });
  t.deepEqual(
    [d.details?.printCode, d.details?.lines, d.message],
    [
      'SG_SIMPLIFIED_UNCODED_LINES',
      [2, 3],
      "Lines 2 and 3 have no GST code, so Pacioli can't show that their prices include GST, as a simplified tax invoice says. Give each a GST code before the invoice is posted, or print the full tax invoice.",
    ],
    'a draft, line 2 with no tax and line 3 another template: give each a code'
  );
  const both = await invoice('2026-06-14', [
    [100, 'SR'],
    [5, ''],
    [5, 'ZR'],
  ]);
  t.equal(
    (await refusal(both.name!, { simplified: true })).details?.printCode,
    'SG_SIMPLIFIED_NOT_STANDARD_RATED',
    'a ZR line and an uncoded one: not standard-rated comes first'
  );
  const note = await refusal(names.note, { simplified: true });
  t.deepEqual(
    [note.details?.printCode, note.message],
    [
      'SG_SIMPLIFIED_NOT_ALLOWED',
      `${names.note} is a credit note, and a simplified tax invoice is only for a sale. Print the full credit note.`,
    ],
    'a credit note'
  );
  const usd = await refusal(names.usd, { simplified: true });
  t.deepEqual(
    [usd.details?.printCode, usd.details?.reason, usd.message],
    [
      'SG_SIMPLIFIED_NOT_ALLOWED',
      'foreign_currency',
      `${names.usd} is in USD, and a simplified tax invoice can't show the SGD totals IRAS asks of a foreign-currency tax invoice. Print the full tax invoice.`,
    ],
    'in USD (S$146.69, all SR): refused for its currency'
  );
  const purchase = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    party: SUPPLIER,
    date: parseCalendarDate('2026-06-14'),
    items: [{ item: ITEM, rate: fyo.pesa(10), quantity: 1, tax: 'TX' }],
  } as DocValueMap);
  await purchase.sync();
  names.purchase = purchase.name!;
  const pi = await refusal(
    purchase.name!,
    { simplified: true },
    'PurchaseInvoice'
  );
  t.deepEqual(
    [pi.details?.printCode, pi.message],
    [
      'SG_SIMPLIFIED_NOT_ALLOWED',
      'A simplified tax invoice is a sales invoice, and this is a PurchaseInvoice. Print it without simplified.',
    ],
    'not a SalesInvoice'
  );
  const purchasePrint = await printed(purchase.name!, {}, 'PurchaseInvoice');
  t.notOk(
    'sgTaxInvoice' in purchasePrint.m,
    'a purchase invoice: no sgTaxInvoice'
  );
  t.deepEqual(purchasePrint.r.warnings, [], 'warnings []');

  const exact = await invoice('2026-06-15', [[917.43, 'SR']]);
  names.exact = exact.name!;
  names.zrUnder = zr.name!;
  t.equal(moneyToString(exact.baseGrandTotal), '1000.00', '917.43 + 82.57 GST');
  const ok = await printed(exact.name!, { simplified: true });
  t.equal(
    after(ok.texts, 'Total including GST (SGD)'),
    '1,000.00',
    'exactly S$1,000.00: allowed'
  );

  t.end();
});

test('vi and pl: IRAS’s three terms in English, the rest translated', async (t) => {
  const vi = await printed(names.mixed, { language: 'vi' });
  for (const s of [
    'Tax Invoice',
    `GST Reg. No.: ${GST_NO}`,
    'Mô tả',
    'SL',
    'Đơn giá',
    'Thành tiền chưa GST',
    'GST',
    'Miễn thuế',
    'Hàng hóa, dịch vụ chịu thuế suất chuẩn',
    'Hàng hóa, dịch vụ thuế suất 0%',
    'Hàng hóa, dịch vụ được miễn thuế',
    'Tổng cộng chưa GST',
    'GST 9% trên 900.00',
    'Tổng cộng gồm GST (SGD)',
    'Còn lại',
  ])
    t.ok(vi.texts.includes(s), `vi: ${s}`);
  const pl = await printed(names.mixed, { language: 'pl' });
  for (const s of [
    'Tax Invoice',
    `GST Reg. No.: ${GST_NO}`,
    'Opis',
    'Ilość',
    'Cena jednostkowa',
    'Kwota bez GST',
    'Zwolnione',
    'Dostawy opodatkowane stawką podstawową',
    'Dostawy opodatkowane stawką zerową',
    'Dostawy zwolnione',
    'Razem bez GST',
    'GST 9% od 900.00',
    'Razem z GST (SGD)',
    'Pozostało do zapłaty',
  ])
    t.ok(pl.texts.includes(s), `pl: ${s}`);
  const note = await printed(names.note, { language: 'vi' });
  t.ok(
    note.texts.includes(`Điều chỉnh giảm cho ${names.sr}, lập ngày 2026-06-01`),
    'vi: the credited invoice'
  );
  t.equal(
    note.texts[0],
    'Hàng bán trả lại',
    'vi: a credit note’s title, translated as today'
  );
  const notePl = await printed(names.note, { language: 'pl' });
  t.ok(
    notePl.texts.includes(`Koryguje ${names.sr} z dnia 2026-06-01`),
    'pl: the credited invoice'
  );
  const usd = await printed(names.usd, { language: 'vi' });
  t.ok(
    usd.texts.includes('Quy đổi sang SGD theo tỷ giá 1 USD = 1.3456 SGD'),
    'vi: the SGD block'
  );
  const usdPl = await printed(names.usd, { language: 'pl' });
  t.ok(
    usdPl.texts.includes('W SGD po kursie 1 USD = 1.3456 SGD'),
    'pl: the SGD block'
  );
  const simple = await printed(names.sr, { language: 'pl' });
  t.ok(simple.texts.includes('Razem z GST (SGD)'), 'pl totals');
  const out = await invoice('2026-06-16', [
    [100, 'SR'],
    [30, 'OS'],
    [10, ''],
  ]);
  const plOut = await printed(out.name!, { language: 'pl' });
  for (const s of [
    'Poza zakresem',
    'Dostawy poza zakresem GST',
    'Pozycje bez kodu GST',
  ])
    t.ok(plOut.texts.includes(s), `pl: ${s}`);
  const viOut = await printed(out.name!, { language: 'vi' });
  for (const s of [
    'Ngoài phạm vi',
    'Hàng hóa, dịch vụ ngoài phạm vi GST',
    'Dòng chưa có mã GST',
  ])
    t.ok(viOut.texts.includes(s), `vi: ${s}`);
  const viSimple = await printed(
    (
      await invoice('2026-06-16', [[10, 'SR']])
    ).name!,
    { language: 'vi', simplified: true }
  );
  t.ok(
    viSimple.texts.includes('Price payable includes GST'),
    'vi: "Price payable includes GST" in English'
  );
  // SG6b-2 (Product/UX S3-1): the company's UEN labelled "UEN" in every
  // language, so "tax code" beside "GST Reg. No." isn't read as the GST
  // number: the full paper, the simplified one and the credit note.
  const plSimple = await printed(names.exact, {
    language: 'pl',
    simplified: true,
  });
  const papers: [string, string[]][] = [
    ['vi, the full paper', vi.texts],
    ['pl, the full paper', pl.texts],
    ['vi, the simplified paper', viSimple.texts],
    ['pl, the simplified paper', plSimple.texts],
    ['vi, the credit note', note.texts],
    ['pl, the credit note', notePl.texts],
  ];
  for (const [what, texts] of papers)
    t.deepEqual(
      [
        uenRows(texts),
        texts.indexOf(`GST Reg. No.: ${GST_NO}`) - texts.indexOf(`UEN: ${UEN}`),
      ],
      [[`UEN: ${UEN}`], 1],
      `SG6b-2, ${what}: "UEN: ${UEN}", with GST Reg. No. right under it`
    );
  t.end();
});

const POINTS = 'Sample Points (synthetic)';

test('a sale that redeems loyalty points: their row between Total including GST and Amount payable, the chain ending at grandTotal', async (t) => {
  await write('create_loyalty_program', {
    name: POINTS,
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 1,
    expiryDays: 365,
    expenseAccount: 'General Expenses',
  });
  await write('set_customer_loyalty_program', {
    party: CUSTOMER,
    program: POINTS,
  });
  await invoice('2026-06-20', [[1000, 'SR']]);
  const name = (
    await write('create_draft_sales_invoice', {
      party: CUSTOMER,
      date: '2026-06-21',
      items: [{ item: ITEM, quantity: 1, rate: '200.00', tax: 'SR' }],
      redeemLoyaltyPoints: 50,
    })
  ).name as string;
  const draft = await printed(name);
  t.deepEqual(
    draft.m.sgTaxInvoice.loyalty,
    { points: 50, amount: '50.00' },
    'a draft: the points and their value'
  );
  const doc = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    name
  )) as Invoice;
  await doc.submit();
  t.equal(moneyToString(doc.grandTotal), '168.00', 'the stored grandTotal');

  const { r, m, texts } = await printed(name);
  const labels = [
    'Total excluding GST',
    'GST 9%',
    'Total including GST (SGD)',
    'Loyalty points redeemed',
    'Amount payable (SGD)',
    'Outstanding',
  ];
  t.deepEqual(
    order(texts, labels),
    labels,
    'the points between Total including GST and Amount payable'
  );
  t.deepEqual(
    labels.slice(0, 5).map((x) => after(texts, x)),
    ['200.00', '18.00', '218.00', '50.00', '168.00'],
    '200.00 + 18.00 = 218.00; − 50.00 of points = 168.00 (points stay payment in Singapore, lead L-1 amended)'
  );
  const sg = m.sgTaxInvoice;
  t.deepEqual(sg.loyalty, { points: 50, amount: '50.00' });
  t.equal(
    fyo
      .pesa(sg.totals.includingGst)
      .sub(sg.loyalty.amount)
      .eq(doc.grandTotal as never),
    true,
    'including − the points = grandTotal'
  );
  t.equal(sg.totals.amountPayable, moneyToString(doc.grandTotal));
  const debit = (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['debit'],
      filters: {
        referenceName: name,
        account: 'General Expenses',
        reverted: false,
      },
    })) as { debit: unknown }[]
  ).reduce((a, x) => a.add(fyo.pesa(x.debit as string)), fyo.pesa(0));
  t.equal(
    moneyToString(debit),
    sg.loyalty.amount,
    'their value as posted to the loyalty expense account'
  );
  t.equal(sg.discount, null, 'the points aren’t a discount');
  t.deepEqual(r.warnings, [], 'no lack for the points');

  for (const [language, word] of [
    ['vi', 'Điểm thưởng đã dùng'],
    ['pl', 'Wykorzystane punkty lojalnościowe'],
  ])
    t.equal(
      after((await printed(name, { language })).texts, word),
      '50.00',
      `${language}: "${word}"`
    );

  const both = await savedBeforeSg4b(() =>
    invoice('2026-06-22', [[300, 'SR']], {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(30),
      discountAfterTax: true,
      redeemLoyaltyPoints: true,
      loyaltyPoints: 25,
    })
  );
  t.deepEqual(
    [both.redeemLoyaltyPoints, both.loyaltyPoints],
    [true, 25],
    'saved before SG4b with a discount after tax, redeeming 25 points'
  );
  const b = await printed(both.name!);
  const bothLabels = [
    'Total excluding GST',
    'GST 9%',
    'Total including GST (SGD)',
    'Discount',
    'Loyalty points redeemed',
    'Amount payable (SGD)',
    'Outstanding',
  ];
  t.deepEqual(
    order(b.texts, bothLabels),
    bothLabels,
    'the discount after tax, then the points, then Amount payable'
  );
  t.deepEqual(
    bothLabels.slice(0, 6).map((x) => after(b.texts, x)),
    ['300.00', '27.00', '327.00', '30.00', '25.00', '272.00'],
    '327.00 − 30.00 − 25.00 = 272.00'
  );
  t.equal(
    moneyToString(both.grandTotal),
    '272.00',
    'Amount payable is the stored grandTotal'
  );
  t.deepEqual(
    codes(b.r),
    ['SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'],
    'the discount’s lack only'
  );
  t.end();
});

test('#122: a discount before or after tax, GST on the discounted price: Total including GST is the amount payable, no lack', async (t) => {
  const before = await invoice('2026-06-06', [[1000, 'SR']], {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(100),
    discountAfterTax: false,
  });
  const b = await printed(before.name!);
  t.deepEqual(
    [
      'Discount',
      'Total excluding GST',
      'GST 9%',
      'Total including GST (SGD)',
    ].map((x) => after(b.texts, x)),
    ['100.00', '900.00', '81.00', '981.00'],
    'before tax: 1,000.00 − 100.00 = 900.00; GST 81.00; 981.00 (#122 row 1)'
  );
  t.equal(b.m.sgTaxInvoice.totals.amountPayable, null, 'no Amount payable');
  t.notOk(codes(b.r).includes('SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'), 'no lack');

  const afterTax = await invoice('2026-06-07', [[1000, 'SR']], {
    setDiscountAmount: true,
    discountAmount: fyo.pesa(109),
    discountAfterTax: true,
  });
  const a = await printed(afterTax.name!);
  t.deepEqual(
    a.m.sgTaxInvoice.discount,
    { amount: '100.00', applies: 'beforeGst' },
    'after tax: the 109.00 shown before GST at what it posted, 100.00'
  );
  t.deepEqual(
    [
      a.m.sgTaxInvoice.totals.excludingGst,
      a.m.sgTaxInvoice.totals.gst,
      a.m.sgTaxInvoice.totals.includingGst,
      a.m.sgTaxInvoice.totals.amountPayable,
      moneyToString(afterTax.grandTotal),
    ],
    ['900.00', '81.00', '981.00', null, '981.00'],
    '900.00 + 81.00 = 981.00, the stored grandTotal (1,090.00 − 109.00)'
  );
  t.notOk(codes(a.r).includes('SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'), 'no lack');
  t.end();
});

/**
 * SG6b-2: print_document's answer to `simplified: true`, its printCode or
 * null when it prints one (both recorded for the agreement test below).
 */
async function printCodeOf(name: string, schemaName = 'SalesInvoice') {
  try {
    await printed(name, { simplified: true }, schemaName);
    return null;
  } catch (err) {
    if (!(err instanceof AgentToolError)) throw err;
    asked.push({
      what: `${schemaName} ${name}`,
      refused: err,
      check: await checkOf(name, schemaName),
    });
    return (err.details?.printCode as string | undefined) ?? null;
  }
}

test('SG6b-2 1: the document view says, in the same read, whether the page offers "Print simplified tax invoice", by the one check', async (t) => {
  const posted = await invoice('2026-06-20', [[100, 'SR']]);
  const draft = await invoice('2026-06-20', [[100, 'SR']], {}, true);
  const over = await invoice('2026-06-20', [[1000, 'SR']]);
  const mixed = await invoice('2026-06-20', [
    [100, 'SR'],
    [50, 'ZR'],
  ]);
  const cancelled = await invoice('2026-06-20', [[60, 'SR']]);
  await cancelled.cancel();
  const offer = async (name: string) =>
    (await docView(name)).simplifiedTaxInvoice;
  const cases: [string, string, unknown][] = [
    [
      'a posted SR invoice in SGD of S$109.00: offered',
      posted.name!,
      { offered: true, refusal: null },
    ],
    [
      'exactly S$1,000.00: offered',
      names.exact,
      { offered: true, refusal: null },
    ],
    [
      'a draft: print_document would print it (marked DRAFT), but the page keeps its one draft print',
      draft.name!,
      { offered: false, refusal: null },
    ],
    [
      'a cancelled one: not offered',
      cancelled.name!,
      { offered: false, refusal: null },
    ],
    [
      'a credit note',
      names.note,
      { offered: false, refusal: 'SG_SIMPLIFIED_NOT_ALLOWED' },
    ],
    [
      'a mixed SR/ZR invoice of S$159.00',
      mixed.name!,
      { offered: false, refusal: 'SG_SIMPLIFIED_NOT_STANDARD_RATED' },
    ],
    [
      'S$1,090.00, over S$1,000',
      over.name!,
      { offered: false, refusal: 'SG_SIMPLIFIED_OVER_LIMIT' },
    ],
    [
      'in USD',
      names.usd,
      { offered: false, refusal: 'SG_SIMPLIFIED_NOT_ALLOWED' },
    ],
  ];
  for (const [what, name, want] of cases) {
    const got = await offer(name);
    t.deepEqual(got, want, what);
    t.equal(
      got?.refusal,
      await printCodeOf(name),
      `${what}: its refusal is print_document's answer to simplified`
    );
  }
  const purchase = await docView(names.purchase, 'PurchaseInvoice');
  t.notOk(
    'simplifiedTaxInvoice' in purchase,
    'a purchase invoice: no simplifiedTaxInvoice'
  );
  t.end();
});

test('SG6b-2 2: the simplified paper saves as <number>-simplified.pdf (the watermark after it), and each paper carries its own warnings', async (t) => {
  // Posted with the company's address and not the customer's (fixed).
  const party = names.keptNoParty;
  const full = await printed(party);
  const simple = await printed(party, { simplified: true });
  t.deepEqual(
    [full.r.fileName, codes(full.r)],
    [`${party}.pdf`, ['SG_TAX_INVOICE_NO_PARTY_ADDRESS']],
    'the full paper: its own name, and the customer’s address it lacks'
  );
  t.deepEqual(
    [simple.r.fileName, simple.r.warnings, simple.m.sgTaxInvoice.simplified],
    [`${party}-simplified.pdf`, [], true],
    'the simplified paper: -simplified, nothing lacking (it doesn’t need the customer’s address)'
  );
  // Posted without the company's address (fixed).
  const company = names.keptNoCompany;
  const fullC = await printed(company);
  const simpleC = await printed(company, { simplified: true });
  t.deepEqual(
    [fullC.r.fileName, codes(fullC.r)],
    [`${company}.pdf`, ['SG_TAX_INVOICE_NO_COMPANY_ADDRESS']],
    'the full paper lacks the company’s address'
  );
  t.deepEqual(
    [
      simpleC.r.fileName,
      simpleC.r.warnings.map((w: Any) => [w.code, w.fixed, w.text]),
    ],
    [
      `${company}-simplified.pdf`,
      [['SG_TAX_INVOICE_NO_COMPANY_ADDRESS', true, COMPANY_FIXED]],
    ],
    'so does the simplified paper (IRAS 5.1.4 asks it for the business’s address), fixed as posted'
  );
  // A draft: the watermark after the suffix.
  const draft = await invoice('2026-06-21', [[50, 'SR']], {}, true);
  t.deepEqual(
    [
      (await printed(draft.name!, { simplified: true })).r.fileName,
      (await printed(draft.name!)).r.fileName,
    ],
    [`${draft.name}-simplified-DRAFT.pdf`, `${draft.name}-DRAFT.pdf`],
    'a draft: -simplified-DRAFT, and its full paper as before'
  );
  // The page's route: ?simplified=true is print_document's simplified.
  const route = (query: Record<string, string>, name = party) =>
    viewRaw('print', { schemaName: 'SalesInvoice', name }, query);
  const viaTrue = (await route({ simplified: 'true' })).payload.print;
  const viaNone = (await route({})).payload.print;
  const viaFalse = (await route({ simplified: 'false' })).payload.print;
  t.deepEqual(
    [
      viaTrue.fileName,
      viaTrue.warnings,
      viaNone.fileName,
      codes(viaNone),
      viaFalse.fileName,
    ],
    [
      `${party}-simplified.pdf`,
      [],
      `${party}.pdf`,
      ['SG_TAX_INVOICE_NO_PARTY_ADDRESS'],
      `${party}.pdf`,
    ],
    'the print view: simplified=true the simplified paper and its warnings; none, or false, the full one'
  );
  const refused = await route({ simplified: 'true' }, names.zrUnder);
  t.deepEqual(
    [refused.status, refused.payload.details?.printCode],
    [400, 'SG_SIMPLIFIED_NOT_STANDARD_RATED'],
    'refused through the view as print_document refuses'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* #120 SG9a part 2: SRLVG and SRCA-S on the paper                     */
/* ------------------------------------------------------------------ */

const CA_CUSTOMER = 'Sample Buyer Pte. Ltd. (synthetic)';
const CA_USD_CUSTOMER = 'Sample Overseas Buyer Ltd. (synthetic)';
const NO_GST_CUSTOMER = 'Sample Walk-in Buyer (synthetic)';
/** Made-up numbers in the GST registration number's shape. */
const CA_GST = 'M98765432Y';
const CA_USD_GST = 'M97654321Z';
const STATEMENT = (amount: string) =>
  `Sale made under customer accounting. Customer to account for GST of ${amount}.`;
/** Print sweep 1: IRAS's statement on a credit note [S23 §9.5.2, §9.5.3(a)]. */
const CREDIT_STATEMENT = (amount: string) =>
  `Customer accounting: Customer to account for output tax adjustment of -${amount} to IRAS.`;
/** Any customer-accounting statement drawn: the invoice's or a credit note's. */
const statements = (texts: string[]) =>
  texts.filter(
    (x) =>
      x.startsWith('Sale made under customer accounting') ||
      x.startsWith('Customer accounting:')
  );
const MIXED_WARNING = (invoice: string) =>
  `${invoice} mixes customer-accounting (SRCA-S) lines with other lines. IRAS suggests a separate tax invoice for the goods under customer accounting; this one is valid as printed.`;
/** The lack's first two sentences, the same in every case. */
const NO_PARTY_GST_WHAT = (party: string) =>
  `The customer's GST registration number (${party}). IRAS asks a customer-accounting tax invoice to show it [S23 6.2].`;
/**
 * Print sweep 2 (A): a posted SRCA-S invoice with no number signed (so
 * posted before gstn, which refuses one without) reads the party now.
 */
const NO_PARTY_GST = (party: string) =>
  `${NO_PARTY_GST_WHAT(
    party
  )} This invoice was posted before Pacioli recorded the customer's number with each invoice, so its print reads the number from the customer as it is now: add it with set_party_gst_registration_number, then print again.`;
/** Print sweep 2 (A): a posted credit note with no number signed. */
const NO_PARTY_GST_POSTED_NOTE = (party: string) =>
  `${NO_PARTY_GST_WHAT(
    party
  )} This credit note was posted with no customer's number recorded with it (before Pacioli recorded it, or the customer had none then), so its print reads the number from the customer as it is now: add it with set_party_gst_registration_number, then print again.`;
/** Print sweep 2 (A): a draft SRCA-S invoice. */
const NO_PARTY_GST_DRAFT = (party: string) =>
  `${NO_PARTY_GST_WHAT(
    party
  )} Add it with set_party_gst_registration_number before this invoice is posted (Pacioli won't post it without one); posting records the number with the invoice, and its print keeps that number.`;
/** Print sweep 2 (A): a draft SRCA-S credit note. */
const NO_PARTY_GST_DRAFT_NOTE = (party: string) =>
  `${NO_PARTY_GST_WHAT(
    party
  )} Add it with set_party_gst_registration_number before this credit note is posted; posting records the number with the credit note, and its print keeps that number.`;
/** The A4's right margin (595.28 − 42) and its GST column (42 + 432). */
const RIGHT_MARGIN = 553.28;
const GST_COLUMN = 474;
/** The strings drawn from `label` on, `count` of them. */
const from = (texts: string[], label: string, count: number) => {
  const i = texts.indexOf(label);
  return i < 0 ? [`(no "${label}")`] : texts.slice(i, i + count);
};
/** The runs drawn in the GST column (x from 474), from `first` on, `count` of them. */
function gstCellRuns(
  runs: { text: string; x: number; y: number; width: number }[],
  first: string,
  count: number
) {
  const i = runs.findIndex((r) => r.text === first && r.x === GST_COLUMN);
  return i < 0 ? [] : runs.slice(i, i + count);
}
async function rendered(name: string, language?: string) {
  const r = (
    await invokeAgentTool(fyo, 'print_document', {
      schemaName: 'SalesInvoice',
      name,
      ...(language ? { language } : {}),
    })
  ).result as Any;
  const out = await getPdfEngine().render(r.print, { fontDirs: [] });
  return { r, m: r.print, texts: out.texts, runs: out.runs ?? [] };
}

test('SG9a setup: customers with a GST registration number (one in USD) and one without', async (t) => {
  await write('create_party', {
    name: CA_CUSTOMER,
    role: 'Customer',
    taxId: CA_GST,
  });
  await write('create_party', {
    name: CA_USD_CUSTOMER,
    role: 'Customer',
    currency: 'USD',
    taxId: CA_USD_GST,
  });
  await write('create_party', { name: NO_GST_CUSTOMER, role: 'Customer' });
  t.pass('ready');
  t.end();
});

test('SG9a: SRLVG is standard-rated wherever SR is: "9% SRLVG" inline, one kind with SR, GST 9% on its base, the simplified paper allowed, no uncoded lack', async (t) => {
  const lvg = await invoice('2026-09-01', [[100, 'SRLVG']]);
  const { r, m, texts, runs } = await rendered(lvg.name!);
  const line = m.sgTaxInvoice.lines[0];
  t.deepEqual(
    [line.code, line.kind, line.rate, line.otherTemplate],
    ['SRLVG', 'standard', 9, null],
    'SRLVG, standard-rated, 9%'
  );
  const cell = gstCellRuns(runs, '9%', 2);
  t.deepEqual(
    cell.map((x) => x.text),
    ['9%', 'SRLVG'],
    '"9%", then its code'
  );
  t.equal(cell[1]?.y, cell[0]?.y, 'the code inline, on the words’ line');
  t.ok(
    cell.every((x) => x.x + x.width <= RIGHT_MARGIN),
    'inside the right margin'
  );
  t.deepEqual(
    [
      m.sgTaxInvoice.kinds,
      after(texts, 'GST 9%'),
      texts.includes('Total including GST (SGD)'),
    ],
    [[], '9.00', true],
    'one kind: no subtotals, "GST 9%", the total including GST'
  );
  t.notOk(
    codes(r).includes('SG_TAX_INVOICE_UNCODED_LINES'),
    'not an uncoded line'
  );
  t.equal(m.sgTaxInvoice.customerAccounting, null, 'no customer accounting');

  const withSr = await invoice('2026-09-01', [
    [100, 'SR'],
    [50, 'SRLVG'],
  ]);
  t.deepEqual(
    (await printed(withSr.name!)).m.sgTaxInvoice.kinds,
    [],
    'SR and SRLVG: one kind, no subtotals'
  );
  const withZr = await invoice('2026-09-01', [
    [100, 'SRLVG'],
    [50, 'ZR'],
  ]);
  const z = await printed(withZr.name!);
  t.deepEqual(
    [
      z.m.sgTaxInvoice.kinds,
      after(z.texts, 'Standard-rated supplies'),
      after(z.texts, 'GST 9% on 100.00'),
    ],
    [
      [
        { kind: 'standard', amount: '100.00' },
        { kind: 'zero', amount: '50.00' },
      ],
      '100.00',
      '9.00',
    ],
    'SRLVG and ZR: SRLVG in the standard-rated subtotal and the GST row’s base'
  );

  // Product/UX S4-2: the simplified check takes SRLVG as standard-rated.
  t.deepEqual(
    await checkOf(lvg.name!, 'SalesInvoice'),
    { allowed: true },
    'the one check allows a simplified tax invoice'
  );
  const simple = await printed(lvg.name!, { simplified: true });
  t.ok(
    simple.texts.includes('Price payable includes GST'),
    'the simplified paper prints, with its sentence'
  );
  t.end();
});

test('SG9a: an all-SRCA-S invoice: "Customer accounting" with SRCA-S under it, the customer’s GST Reg. No., Total excluding GST then Amount payable, the statement; no total including GST, no GST row', async (t) => {
  const ca = await invoice(
    '2026-09-02',
    [[12000, 'SRCA-S']],
    {},
    false,
    CA_CUSTOMER
  );
  names.caAll = ca.name!;
  const { r, m, texts, runs } = await rendered(ca.name!);
  t.deepEqual(
    m.sgTaxInvoice.customerAccounting,
    {
      customerGstRegistrationNumber: CA_GST,
      value: '12000.00',
      rate: 9,
      gst: '1080.00',
      sgd: null,
      mixed: false,
    },
    'the model: the customer’s number, the value, 9% of it (the rate on its date, 2026)'
  );
  t.deepEqual(
    [m.sgTaxInvoice.lines[0].code, m.sgTaxInvoice.lines[0].kind],
    ['SRCA-S', 'customerAccounting'],
    'its kind'
  );
  t.ok(
    texts.includes(`GST Reg. No.: ${CA_GST}`),
    'the customer’s GST Reg. No. in the Bill to block'
  );
  t.deepEqual(
    from(texts, 'Total excluding GST', 7),
    [
      'Total excluding GST',
      '12,000.00',
      'Amount payable (SGD)',
      '12,000.00',
      STATEMENT('1,080.00'),
      'Outstanding',
      '12,000.00',
    ],
    'Total excluding GST, Amount payable, the statement directly under it, then Outstanding'
  );
  t.notOk(
    texts.some((x) => x.includes('including GST')),
    'no total including GST'
  );
  t.notOk(
    texts.some((x) => /^GST \d/.test(x)),
    'no GST row: no line charges GST'
  );
  // The statement: 6 pt under the amount payable's row, right-aligned on
  // the amount column (42 + 424).
  const payable = runs.find((x) => x.text === 'Amount payable (SGD)');
  const said = runs.find((x) => x.text === STATEMENT('1,080.00'));
  const owed = runs.find((x) => x.text === 'Outstanding');
  const gap = (a?: { y: number }, b?: { y: number }) =>
    a && b ? Math.round((a.y - b.y) * 100) / 100 : null;
  t.deepEqual(
    [
      gap(payable, said),
      said ? Math.round((said.x + said.width) * 100) / 100 : null,
      gap(said, owed),
    ],
    [19, 466, 19],
    'the statement 6 pt below the next row’s place (13 + 6), its end on the amount column; Outstanding 6 pt below its next row’s place (Product/UX S4-1)'
  );
  // S2-1: the words wrap; the code under them; the row is 3 lines tall.
  const cell = gstCellRuns(runs, 'Customer', 3);
  t.deepEqual(
    cell.map((x) => [x.text, Math.round((cell[0].y - x.y) * 100) / 100]),
    [
      ['Customer', 0],
      ['accounting', 11],
      ['SRCA-S', 22],
    ],
    'en: "Customer / accounting / SRCA-S", 11 pt lines'
  );
  t.deepEqual(
    [
      codes(r).includes('SG_TAX_INVOICE_UNCODED_LINES'),
      codes(r).includes('SG_TAX_INVOICE_NO_PARTY_GST_NUMBER'),
      codes(r).includes('SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED'),
    ],
    [false, false, false],
    'not uncoded; the customer has a number; nothing mixed'
  );
  t.end();
});

test('SG9a S2-1: vi and pl: the GST cell’s words wrap within the cell, the code under them; pl stays inside the right margin, its row 3 lines tall', async (t) => {
  const pl = await rendered(names.caAll, 'pl');
  // Product/UX's sketch broke it "Rozliczenie / przez nabywcę"; at word
  // breaks, "Rozliczenie przez" (about 75 pt) fits the cell's 79.3 pt.
  const cell = gstCellRuns(pl.runs, 'Rozliczenie przez', 3);
  t.deepEqual(
    cell.map((x) => [x.text, Math.round((cell[0].y - x.y) * 100) / 100]),
    [
      ['Rozliczenie przez', 0],
      ['nabywcę', 11],
      ['SRCA-S', 22],
    ],
    'pl: "Rozliczenie przez / nabywcę / SRCA-S", 11 pt lines'
  );
  t.ok(
    cell.length === 3 && cell.every((x) => x.x + x.width <= RIGHT_MARGIN),
    `pl: inside the right margin (${cell
      .map((x) => Math.round((x.x + x.width) * 10) / 10)
      .join(', ')} ≤ ${RIGHT_MARGIN})`
  );
  // The row takes the cell's 30 pt: the totals start 30 + 3 + 14 under it.
  const total = pl.runs.find((x) => x.text === 'Razem bez GST');
  t.equal(
    total && cell[0] ? Math.round((cell[0].y - total.y) * 100) / 100 : null,
    47,
    'pl: the row is 3 lines tall (30 pt), the totals under it'
  );
  t.ok(
    pl.texts.includes(STATEMENT('1,080.00')),
    'pl: the statement in English'
  );
  const vi = await rendered(names.caAll, 'vi');
  const viCell = gstCellRuns(vi.runs, 'Bên mua kê khai', 2);
  t.deepEqual(
    viCell.map((x) => [x.text, Math.round((viCell[0].y - x.y) * 100) / 100]),
    [
      ['Bên mua kê khai', 0],
      ['SRCA-S', 11],
    ],
    'vi: one line of words, the code under it'
  );
  t.ok(
    vi.texts.includes(STATEMENT('1,080.00')),
    'vi: the statement in English'
  );
  t.end();
});

test('SG9a: a mixed invoice (SR, ZR, SRCA-S): the subtotals with the customer-accounting row, GST on the SR base, Amount payable, the statement; the agent’s warning', async (t) => {
  const mixed = await invoice(
    '2026-09-03',
    [
      [1000, 'SR'],
      [12000, 'SRCA-S'],
      [500, 'ZR'],
    ],
    {},
    false,
    CA_CUSTOMER
  );
  names.caMixed = mixed.name!;
  const { r, m, texts } = await rendered(mixed.name!);
  t.deepEqual(
    from(texts, 'Standard-rated supplies', 17),
    [
      'Standard-rated supplies',
      '1,000.00',
      'Zero-rated supplies',
      '500.00',
      'Supplies under customer accounting',
      '12,000.00',
      'Total excluding GST',
      '13,500.00',
      'GST 9% on 1,000.00',
      '90.00',
      'Amount payable (SGD)',
      '13,590.00',
      STATEMENT('1,080.00'),
      'Outstanding',
      '13,590.00',
    ].slice(0, 17),
    'the kinds in order, Total excluding GST, GST on the SR base, Amount payable, the statement'
  );
  t.notOk(
    texts.some((x) => x.includes('including GST')),
    'no total including GST'
  );
  t.equal(m.sgTaxInvoice.customerAccounting.mixed, true, 'mixed');
  const w = (r.warnings as Any[]).find(
    (x) => x.code === 'SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED'
  );
  t.deepEqual(
    [w?.text, w?.party, w?.lines],
    [MIXED_WARNING(mixed.name!), null, []],
    'the agent’s warning, in its words'
  );
  t.equal(
    codes(r).indexOf('SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED'),
    codes(r).length - 1,
    'the warning last'
  );
  for (const [language, label] of [
    ['vi', 'Hàng hóa thuộc diện bên mua kê khai'],
    ['pl', 'Dostawy objęte rozliczeniem przez nabywcę'],
  ] as const) {
    const { texts: words } = await rendered(mixed.name!, language);
    t.equal(after(words, label), '12,000.00', `${language}: "${label}"`);
  }
  t.end();
});

test('SG9a S2-2: a USD SRCA-S invoice: no "including GST" row anywhere; the SGD block keeps Total excluding GST, and a GST row only when its lines charge GST; the statement under it, in SGD', async (t) => {
  const usd = await invoice(
    '2026-09-04',
    [[1000, 'SRCA-S']],
    { exchangeRate: RATE },
    false,
    CA_USD_CUSTOMER
  );
  names.caUsd = usd.name!;
  const { m, texts, runs } = await rendered(usd.name!);
  t.deepEqual(
    m.sgTaxInvoice.customerAccounting,
    {
      customerGstRegistrationNumber: CA_USD_GST,
      value: '1000.00',
      rate: 9,
      gst: '90.00',
      sgd: { value: '1345.60', gst: '121.10' },
      mixed: false,
    },
    'the model: the value in USD and in SGD, 9% of each'
  );
  t.notOk(
    texts.some((x) => x.includes('including GST')),
    'no "including GST" row anywhere'
  );
  t.deepEqual(
    from(texts, 'Total excluding GST', 4),
    ['Total excluding GST', '1,000.00', 'Amount payable (USD)', '1,000.00'],
    'the USD totals: Total excluding GST, Amount payable'
  );
  t.deepEqual(
    from(texts, 'In SGD at 1 USD = 1.3456 SGD', 5),
    [
      'In SGD at 1 USD = 1.3456 SGD',
      'Total excluding GST',
      '1,345.60',
      STATEMENT('121.10'),
      'Outstanding (SGD)',
    ],
    'the SGD block with no GST row (nothing charges GST, as in the main totals), then the statement with the SGD figure, then Outstanding (SGD)'
  );
  t.notOk(texts.includes(STATEMENT('90.00')), 'never the USD figure');
  // Product/UX S4-1: 6 pt under the statement before Outstanding (SGD), as
  // on an SGD invoice (the block's own 4 pt only without a statement).
  const said = runs.find((x) => x.text === STATEMENT('121.10'));
  const owed = runs.find((x) => x.text === 'Outstanding (SGD)');
  t.equal(
    said && owed ? Math.round((said.y - owed.y) * 100) / 100 : null,
    19,
    'Outstanding (SGD) 6 pt below the statement’s next row (13 + 6)'
  );
  t.end();
});

test('SG9a: a credit note on an SRCA-S invoice mirrors its blocks (the customer’s number, no total including GST, Amount payable); print sweep 1: IRAS’s credit-note statement where the invoice’s goes, never the invoice’s sentence', async (t) => {
  // Verifier S4-3: a credit note on the mixed invoice carries no mixed
  // warning (the invoice did).
  const mixedNote = await rendered(
    (
      await creditNote(names.caMixed, '2026-09-20')
    ).name!
  );
  t.deepEqual(
    [
      mixedNote.m.sgTaxInvoice.customerAccounting?.mixed,
      codes(mixedNote.r).includes('SG_TAX_INVOICE_CUSTOMER_ACCOUNTING_MIXED'),
    ],
    [true, false],
    'a credit note on the mixed invoice: mixed, but no mixed warning'
  );
  // Print sweep 1: the GST on the SRCA-S lines' credit only (12,000.00), not
  // the SR line's, as on the invoice.
  t.deepEqual(
    statements(mixedNote.texts),
    [CREDIT_STATEMENT('1,080.00')],
    'the mixed note: IRAS’s statement of the GST on its SRCA-S credit, 9% of 12,000.00'
  );
  const note = await creditNote(names.caAll, '2026-09-20');
  const { m, texts, runs } = await rendered(note.name!);
  t.deepEqual(
    [
      m.sgTaxInvoice.customerAccounting?.customerGstRegistrationNumber,
      m.sgTaxInvoice.customerAccounting?.gst,
    ],
    [CA_GST, '-1080.00'],
    'the model: the customer’s number; the GST negative'
  );
  t.ok(
    texts.includes(`GST Reg. No.: ${CA_GST}`),
    'the customer’s GST Reg. No.'
  );
  t.deepEqual(
    from(texts, 'Total excluding GST', 7),
    [
      'Total excluding GST',
      '-12,000.00',
      'Amount payable (SGD)',
      '-12,000.00',
      CREDIT_STATEMENT('1,080.00'),
      'Outstanding',
      '0.00',
    ],
    'Total excluding GST, then Amount payable, IRAS’s statement directly under it (the GST on the credit, its minus sign the template’s), then Outstanding'
  );
  t.notOk(
    texts.some((x) => x.includes('including GST')),
    'no total including GST'
  );
  t.deepEqual(
    statements(texts),
    [CREDIT_STATEMENT('1,080.00')],
    'only the credit-note statement: never the invoice’s sentence (Q-SG9c-16)'
  );
  // Where the invoice's goes: 6 pt under the amount payable's row, its end
  // on the amount column (42 + 424), Outstanding 6 pt under it.
  const payable = runs.find((x) => x.text === 'Amount payable (SGD)');
  const said = runs.find((x) => x.text === CREDIT_STATEMENT('1,080.00'));
  const owed = runs.find((x) => x.text === 'Outstanding');
  const gap = (a?: { y: number }, b?: { y: number }) =>
    a && b ? Math.round((a.y - b.y) * 100) / 100 : null;
  t.deepEqual(
    [
      gap(payable, said),
      said ? Math.round((said.x + said.width) * 100) / 100 : null,
      gap(said, owed),
    ],
    [19, 466, 19],
    'placed as the invoice’s statement: 13 + 6 pt under Amount payable, right-aligned on the amount column, Outstanding 13 + 6 pt under it'
  );
  for (const language of ['vi', 'pl'] as const)
    t.deepEqual(
      statements((await rendered(note.name!, language)).texts),
      [CREDIT_STATEMENT('1,080.00')],
      `${language}: the statement in English, as IRAS words it`
    );
  t.end();
});

/** Print sweep 1: a posted credit note returning `quantity` of `of`'s first line. */
async function partialCreditNote(
  of: string,
  date: string,
  quantity: number
): Promise<Invoice> {
  const original = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    of
  )) as Invoice;
  const note = withReturnReason(await original.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate(date));
  await (note.items as Doc[])[0].set('quantity', -quantity);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  return note;
}

test('print sweep 1: IRAS’s Example 6, a credit of 1,000.00 on an SRCA-S sale states -90.00; the invoice keeps its own sentence; a USD credit note states the SGD figure under the SGD block; a credit note without SRCA-S and a simplified paper state nothing', async (t) => {
  // IRAS [S23 §9.5.2, Example 6]: goods returned, a credit of $1,000, the
  // statement "-$90". Here 12 × 1,000.00 sold, 1 returned.
  const sale = await invoice(
    '2026-09-08',
    [[1000, 'SRCA-S', 12]],
    {},
    false,
    CA_CUSTOMER
  );
  const sold = await rendered(sale.name!);
  t.deepEqual(
    statements(sold.texts),
    [STATEMENT('1,080.00')],
    'the SRCA-S invoice: its own sentence, never the credit-note statement'
  );
  const note = await partialCreditNote(sale.name!, '2026-09-22', 1);
  const { m, texts } = await rendered(note.name!);
  t.deepEqual(
    [
      m.sgTaxInvoice.customerAccounting?.value,
      m.sgTaxInvoice.customerAccounting?.gst,
    ],
    ['-1000.00', '-90.00'],
    'the model: a credit of 1,000.00, its GST -90.00'
  );
  t.deepEqual(
    from(texts, 'Amount payable (SGD)', 3),
    ['Amount payable (SGD)', '-1,000.00', CREDIT_STATEMENT('90.00')],
    'the statement: "-90.00" in the paper’s amount style, under Amount payable'
  );
  for (const language of ['vi', 'pl'] as const)
    t.deepEqual(
      statements((await rendered(note.name!, language)).texts),
      [CREDIT_STATEMENT('90.00')],
      `${language}: the same words`
    );

  // A foreign-currency credit note: the SGD figure, under the SGD block, as
  // the invoice's statement; never the USD one.
  const usdNote = await rendered(
    (
      await creditNote(names.caUsd, '2026-09-22')
    ).name!
  );
  t.deepEqual(
    [
      usdNote.m.sgTaxInvoice.customerAccounting?.gst,
      usdNote.m.sgTaxInvoice.customerAccounting?.sgd,
    ],
    ['-90.00', { value: '-1345.60', gst: '-121.10' }],
    'the USD note’s model: -90.00 in USD, -121.10 in SGD'
  );
  t.deepEqual(
    from(usdNote.texts, 'In SGD at 1 USD = 1.3456 SGD', 5),
    [
      'In SGD at 1 USD = 1.3456 SGD',
      'Total excluding GST',
      '-1,345.60',
      CREDIT_STATEMENT('121.10'),
      'Outstanding (SGD)',
    ],
    'the SGD block, then the statement with the SGD figure, then Outstanding (SGD)'
  );
  t.deepEqual(
    statements(usdNote.texts),
    [CREDIT_STATEMENT('121.10')],
    'once, never with the USD figure'
  );

  // No SRCA-S line: no statement on the credit note.
  const sr = await invoice('2026-09-08', [[100, 'SR']], {}, false, CA_CUSTOMER);
  const srNote = await rendered(
    (
      await creditNote(sr.name!, '2026-09-22')
    ).name!
  );
  t.deepEqual(
    [srNote.m.sgTaxInvoice.customerAccounting, statements(srNote.texts)],
    [null, []],
    'an SR credit note: no customer accounting, no statement'
  );
  // A simplified paper: none (an SRCA-S sale or a credit note never prints
  // one: both are refused; the engine's own rule, on a credit note's model).
  const simple = await printed(sr.name!, { simplified: true });
  t.deepEqual(
    statements(simple.texts),
    [],
    'a simplified tax invoice: no statement'
  );
  const forced = await getPdfEngine().render(
    { ...m, sgTaxInvoice: { ...m.sgTaxInvoice, simplified: true } },
    { fontDirs: [] }
  );
  t.deepEqual(
    statements(forced.texts),
    [],
    'a credit note’s model drawn as a simplified paper: no statement'
  );
  t.end();
});

test('SG9a (c): an SRCA-S invoice to a customer with no GST number lacks it, after the customer’s address; not without an SRCA-S line; no simplified paper', async (t) => {
  const ca = await invoice(
    '2026-09-05',
    [[500, 'SRCA-S']],
    {},
    false,
    NO_GST_CUSTOMER
  );
  const { r, texts } = await rendered(ca.name!);
  const lack = (r.warnings as Any[]).find(
    (x) => x.code === 'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER'
  );
  t.deepEqual(
    [lack?.text, lack?.party, lack?.lines, lack?.draft, lack?.fixed],
    [NO_PARTY_GST(NO_GST_CUSTOMER), NO_GST_CUSTOMER, [], false, false],
    'the lack, with the party'
  );
  t.deepEqual(
    notAddress(r).length && codes(r).slice(0, 2),
    ['SG_TAX_INVOICE_NO_PARTY_ADDRESS', 'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER'],
    'after the customer’s address'
  );
  t.equal(
    texts.filter((x) => x.startsWith('GST Reg. No.')).length,
    1,
    'only the company’s GST Reg. No.: the customer has none'
  );
  const sr = await invoice(
    '2026-09-05',
    [[500, 'SR']],
    {},
    false,
    NO_GST_CUSTOMER
  );
  t.notOk(
    codes((await rendered(sr.name!)).r).includes(
      'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER'
    ),
    'an SR invoice to the same customer: no such lack'
  );
  // No simplified paper on a customer-accounting invoice: not standard-rated.
  const refused = await refusal(ca.name!, { simplified: true });
  t.deepEqual(
    [refused.details?.printCode, refused.details?.lines],
    ['SG_SIMPLIFIED_NOT_STANDARD_RATED', [{ line: 1, code: 'SRCA-S' }]],
    'simplified refused: SRCA-S isn’t standard-rated'
  );
  t.ok(
    refused.message.includes('line 1 is SRCA-S (customer accounting)'),
    'its words name the line'
  );
  t.deepEqual(
    (await docView(ca.name!)).simplifiedTaxInvoice,
    { offered: false, refusal: 'SG_SIMPLIFIED_NOT_STANDARD_RATED' },
    'the page is never offered the simplified print, so never its way-out line'
  );
  t.end();
});

test('SG9a S3-2: every tax invoice and credit note prints the customer’s taxId once, as "GST Reg. No.", in en, vi and pl (SR or SRCA-S, an address or none); none, no row; a purchase invoice and an unregistered company also label the GST number correctly; the From block keeps both', async (t) => {
  // A Singapore customer (its address in Singapore, so its taxId's label
  // elsewhere is "UEN", r178), and CA_CUSTOMER (no address: "Tax ID").
  const SG_BUYER = 'Sample Singapore Buyer Pte. Ltd. (synthetic)';
  const SG_BUYER_GST = '201912345B';
  await write('create_party', {
    name: SG_BUYER,
    role: 'Customer',
    taxId: SG_BUYER_GST,
  });
  await write('set_party_contact', {
    party: SG_BUYER,
    address: { ...COMPANY_ADDRESS, addressLine1: '78 Sample Close' },
  });
  const sr = await invoice('2026-09-06', [[100, 'SR']], {}, false, SG_BUYER);
  const srNote = await creditNote(sr.name!, '2026-09-07');
  const ca = await invoice(
    '2026-09-06',
    [[15000, 'SRCA-S']],
    {},
    false,
    SG_BUYER
  );
  /** Every row naming the number, and the From block's two. */
  const rows = (texts: string[], number: string) => [
    texts.filter((x) => x.includes(number)),
    texts.includes(`UEN: ${UEN}`),
    texts.includes(`GST Reg. No.: ${GST_NO}`),
  ];
  for (const language of ['en', 'vi', 'pl'] as const)
    for (const [what, name] of [
      ['an SR invoice', sr.name!],
      ['its credit note', srNote.name!],
      ['an SRCA-S invoice', ca.name!],
    ] as const)
      t.deepEqual(
        rows((await printed(name, { language })).texts, SG_BUYER_GST),
        [[`GST Reg. No.: ${SG_BUYER_GST}`], true, true],
        `${language}, ${what}: the customer’s number once, as "GST Reg. No.", no other row for it; the company’s UEN and GST Reg. No. as they are`
      );
  t.deepEqual(
    rows((await printed(sr.name!, { simplified: true })).texts, SG_BUYER_GST),
    [[`GST Reg. No.: ${SG_BUYER_GST}`], true, true],
    'the simplified tax invoice, which shows the customer: the same row'
  );
  const note = (
    await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
      fields: ['name'],
      filters: { returnAgainst: names.caAll, submitted: true },
    })
  )[0].name as string;
  const plain = await invoice(
    '2026-09-06',
    [[100, 'SR']],
    {},
    false,
    CA_CUSTOMER
  );
  const noNumber = await invoice(
    '2026-09-06',
    [[100, 'SR']],
    {},
    false,
    NO_GST_CUSTOMER
  );
  const plainPrint = await printed(plain.name!);
  t.deepEqual(
    [
      rows((await printed(names.caAll)).texts, CA_GST)[0],
      rows((await printed(note)).texts, CA_GST)[0],
      rows(plainPrint.texts, CA_GST)[0],
      plainPrint.m.sgTaxInvoice.customerGstRegistrationNumber,
    ],
    [
      [`GST Reg. No.: ${CA_GST}`],
      [`GST Reg. No.: ${CA_GST}`],
      [`GST Reg. No.: ${CA_GST}`],
      CA_GST,
    ],
    'a customer with no address (its label "Tax ID" elsewhere): "GST Reg. No." on the SRCA-S invoice, its credit note and an SR invoice; the model carries the number'
  );
  const bare = await printed(noNumber.name!);
  t.deepEqual(
    [
      bare.m.sgTaxInvoice.customerGstRegistrationNumber,
      bare.texts.filter((x) => x.startsWith('GST Reg. No.')),
      bare.texts.some((x) => /^(UEN|Tax ID): /.test(x) && !x.endsWith(UEN)),
    ],
    [null, [`GST Reg. No.: ${GST_NO}`], false],
    'a customer with no number: no row for it, only the company’s GST Reg. No.'
  );
  // Not a tax invoice: a purchase invoice from a Singapore supplier with a
  // number keeps the party's label, as before.
  const SG_SELLER = 'Sample Singapore Seller Pte. Ltd. (synthetic)';
  const SG_SELLER_GST = '201955555C';
  await write('create_party', {
    name: SG_SELLER,
    role: 'Supplier',
    taxId: SG_SELLER_GST,
  });
  await write('set_party_contact', {
    party: SG_SELLER,
    address: { ...COMPANY_ADDRESS, addressLine1: '90 Sample Rise' },
  });
  const purchase = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    party: SG_SELLER,
    date: parseCalendarDate('2026-09-06'),
    items: [{ item: ITEM, rate: fyo.pesa(30), quantity: 1, tax: 'TX' }],
  } as DocValueMap);
  await purchase.sync();
  const bought = await printed(purchase.name!, {}, 'PurchaseInvoice');
  t.deepEqual(
    [
      'sgTaxInvoice' in bought.m,
      bought.texts.filter((x) => x.includes(SG_SELLER_GST)),
    ],
    [false, [`GST Reg. No.: ${SG_SELLER_GST}`]],
    'a purchase invoice: GST registration number labelled correctly'
  );
  // An unregistered company's invoice: no tax invoice, the party's label.
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync({ gstRegistrationNumber: '' } as DocValueMap);
  try {
    const unregistered = await printed(sr.name!);
    t.deepEqual(
      [
        'sgTaxInvoice' in unregistered.m,
        unregistered.texts.filter((x) => x.includes(SG_BUYER_GST)),
      ],
      [false, [`GST Reg. No.: ${SG_BUYER_GST}`]],
      'unregistered company: customer GST registration number labelled correctly'
    );
  } finally {
    await settings.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  }
  t.end();
});

/* SG9a part 2 (A): set_party_gst_registration_number                    */

const LATE_CUSTOMER = 'Sample Late Registrant Pte. Ltd. (synthetic)';
const FRESH_CUSTOMER = 'Sample New Buyer Pte. Ltd. (synthetic)';
const LATE_GST = 'M95555555K';
const SET_GST = 'set_party_gst_registration_number';
async function toolRefusal(
  tool: string,
  input: Record<string, unknown>,
  on = fyo
): Promise<AgentToolError> {
  try {
    await write(tool, input, on);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} was not refused`);
}
async function gstAudits(party: string, on = fyo) {
  return (await on.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['name', 'source', 'kind', 'before', 'after'],
    filters: { kind: 'PartyGstChanged', targetName: party },
    orderBy: 'created',
    order: 'asc',
  })) as Any[];
}
const taxIdOf = async (party: string, on = fyo) =>
  (await on.getValue(ModelNameEnum.Party, party, 'taxId')) || null;
const lockedWords = (party: string, count: number, one: boolean) =>
  `gstRegistrationNumber: ${party} has ${count} posted ${
    one ? 'invoice or note' : 'invoices or notes'
  }, so its GST registration number can't be changed or removed here. A sale posted with the number keeps it, but some read the party's number as it is now: a sale posted without one, a purchase invoice's or a payment's print, a sale's print while the company isn't GST-registered, the GST F5 and the InvoiceNow check. If the number is wrong, the owner corrects or removes it on /party-gst?party=${encodeURIComponent(
    party
  )} (an agent can't). Sales already posted keep the number they were issued with: a credit note against one and a new invoice then carry the right number.`;

test('SG9a part 2 (A): adding a number to a party with none, after a posted SRCA-S invoice: saved, one PartyGstChanged record; the posted invoice’s A4 then shows it and loses the lack', async (t) => {
  await write('create_party', { name: LATE_CUSTOMER, role: 'Customer' });
  const ca = await invoice(
    '2026-09-07',
    [[800, 'SRCA-S']],
    {},
    false,
    LATE_CUSTOMER
  );
  names.late = ca.name!;
  const first = await rendered(ca.name!);
  t.ok(
    codes(first.r).includes('SG_TAX_INVOICE_NO_PARTY_GST_NUMBER'),
    'before: the posted invoice lacks the customer’s number'
  );
  const r = await write(SET_GST, {
    party: LATE_CUSTOMER,
    gstRegistrationNumber: `  ${LATE_GST.toLowerCase()} `,
  });
  const audits = await gstAudits(LATE_CUSTOMER);
  t.deepEqual(
    [
      r.party,
      r.before,
      r.after,
      r.changed,
      r.auditRecord === audits[0]?.name,
      r.warning,
      await taxIdOf(LATE_CUSTOMER),
    ],
    [
      LATE_CUSTOMER,
      { taxId: null },
      { taxId: LATE_GST },
      true,
      true,
      null,
      LATE_GST,
    ],
    'added, trimmed and uppercased, though the party has a posted invoice; no warning'
  );
  t.deepEqual(
    audits.map((a) => [
      a.source,
      a.kind,
      JSON.parse(a.before),
      JSON.parse(a.after),
    ]),
    [[SET_GST, 'PartyGstChanged', { taxId: null }, { taxId: LATE_GST }]],
    'one PartyGstChanged record, before and after {taxId}'
  );
  const again = await rendered(ca.name!);
  t.deepEqual(
    [
      again.m.sgTaxInvoice.customerAccounting.customerGstRegistrationNumber,
      again.texts.includes(`GST Reg. No.: ${LATE_GST}`),
      again.texts.includes(`UEN: ${LATE_GST}`),
      codes(again.r).includes('SG_TAX_INVOICE_NO_PARTY_GST_NUMBER'),
    ],
    [LATE_GST, true, false, false],
    'the same posted invoice, printed again: the number in the Bill to block (read live), once; the lack gone'
  );
  t.end();
});

test('SG9a part 2 (A): with posted invoices or notes, changing or removing the number is refused, with the count; the same number is a no-op', async (t) => {
  const tries: [string, string | null][] = [
    ['a different number', 'M96666666L'],
    ['null', null],
  ];
  for (const [what, value] of tries) {
    const err = await toolRefusal(SET_GST, {
      party: LATE_CUSTOMER,
      gstRegistrationNumber: value,
    });
    t.deepEqual(
      [err.code, err.details?.field, err.details?.postedInvoices, err.message],
      [
        'BUSINESS_RULE_VIOLATION',
        'gstRegistrationNumber',
        { sales: 1, purchase: 0, count: 1 },
        lockedWords(LATE_CUSTOMER, 1, true),
      ],
      `${what}: refused, one posted invoice`
    );
  }
  await creditNote(names.late, '2026-09-08');
  const two = await toolRefusal(SET_GST, {
    party: LATE_CUSTOMER,
    gstRegistrationNumber: 'M96666666L',
  });
  t.deepEqual(
    [two.details?.postedInvoices, two.message],
    [{ sales: 2, purchase: 0, count: 2 }, lockedWords(LATE_CUSTOMER, 2, false)],
    'a credit note counts: 2 posted invoices or notes, the words verbatim'
  );
  const same = await write(SET_GST, {
    party: LATE_CUSTOMER,
    gstRegistrationNumber: LATE_GST,
  });
  t.deepEqual(
    [
      same.changed,
      same.auditRecord,
      same.before,
      same.after,
      await taxIdOf(LATE_CUSTOMER),
      (await gstAudits(LATE_CUSTOMER)).length,
    ],
    [false, null, { taxId: LATE_GST }, { taxId: LATE_GST }, LATE_GST, 1],
    'the same number: changed false, no record; the refusals changed nothing'
  );
  t.end();
});

// Sweep 4b (item 1): the tool's description says what a change reaches, as
// the code does: a posted sale keeps the number kept with it; the party's
// now is read only where a reader reads it live; the owner's confirm page
// only where it lists the sale.
test('sweep 4b: set_party_gst_registration_number’s description says what a change reaches and names the confirm page only for a sale it lists; no “would print differently”', (t) => {
  const d = setPartyGstRegistrationNumber.description;
  const says = [
    'What a change reaches: drafts and documents posted later.',
    "Posting keeps the customer's number with a sale, and a posted sale's tax invoice and InvoiceNow file use that one, never the party's later number.",
    "The party's number as it is now is still read for a sale posted with none kept (before Pacioli kept it, or for a customer with none then): its tax invoice prints it, its InvoiceNow file doesn't carry it.",
    // Sweep 5 (4b S4-1): a payment's print and a sale's print while the
    // company isn't GST-registered read it as it is now too (partyOf).
    "It is read as it is now for a purchase invoice's or a payment's print, a sale's print while the company isn't GST-registered and the InvoiceNow check (SUPPLIER_NO_GST_NUMBER) too, and by the GST F5 (SRCA_S_CUSTOMER_NOT_REGISTERED).",
    // Sweep 5 (4b S4-2): no prepared file is one of the page's conditions.
    "A sale the owner's confirm page lists (posted before Pacioli kept the customer's UEN, so with no stored identity; dated from 1 November 2025; not cancelled, not a till sale, no prepared InvoiceNow file, in InvoiceNow's scope) can take its number from the owner instead: the owner confirms it from the original invoice, with the UEN, on /invoicenow/confirm?party=<party> (an agent can't)",
    // Task gn1: the owner's way out, named.
    "if it is wrong, the owner corrects or removes it on /party-gst?party=<party> (task gn1; an agent can't), and a sale already posted keeps the number it was issued with: a credit note against it and a new invoice then carry the right number.",
  ];
  t.deepEqual(
    says.filter((x) => !d.includes(x)),
    [],
    'each sentence is in the description'
  );
  t.deepEqual(
    [
      'would print differently',
      'correct one with a credit note',
      'a tax invoice reads it as it is now',
    ].filter((x) => d.includes(x)),
    [],
    'none of the old, partly true words'
  );
  t.end();
});

test('SG9a part 2 (verifier S4-2): the same number however written (case, dashes, spaces) is no change, with posted invoices too: no refusal, no record, the stored one kept', async (t) => {
  const cases: [string, string, string][] = [
    [
      'Sample Lowercase Buyer Pte. Ltd. (synthetic)',
      'm21234567k',
      'M21234567K',
    ],
    ['Sample Dashed Buyer Pte. Ltd. (synthetic)', 'M2-1234567-K', 'M21234567K'],
    // Delta verifier note 1: "M2 1234567 K" fails the shape check, but
    // nothing is saved, so no "Saved, but…" warning.
    ['Sample Spaced Buyer Pte. Ltd. (synthetic)', 'M21234567K', 'M2 1234567 K'],
  ];
  for (const [party, stored, given] of cases) {
    await write('create_party', {
      name: party,
      role: 'Customer',
      taxId: stored,
    });
    await invoice('2026-09-10', [[200, 'SRCA-S']], {}, false, party);
    const r = await write(SET_GST, { party, gstRegistrationNumber: given });
    t.deepEqual(
      [
        r.changed,
        r.auditRecord,
        r.before,
        r.after,
        r.warning,
        await taxIdOf(party),
        (await gstAudits(party)).length,
      ],
      [false, null, { taxId: stored }, { taxId: stored }, null, stored, 0],
      `stored ${stored}, given ${given}: changed false, not refused though posted; no warning; stored as it was; no record`
    );
  }
  t.end();
});

test('SG9a part 2 (verifier S4-1): a supplier with only a posted purchase invoice: changing its number is refused, count 1', async (t) => {
  const supplier = 'Sample GST Supplier Pte. Ltd. (synthetic)';
  await write('create_party', {
    name: supplier,
    role: 'Supplier',
    taxId: 'M93333333H',
  });
  const purchase = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    party: supplier,
    date: parseCalendarDate('2026-09-10'),
    items: [{ item: ITEM, rate: fyo.pesa(40), quantity: 1, tax: 'TX' }],
  } as DocValueMap);
  await purchase.sync();
  await purchase.submit();
  const err = await toolRefusal(SET_GST, {
    party: supplier,
    gstRegistrationNumber: 'M94444444J',
  });
  t.deepEqual(
    [
      err.code,
      err.details?.postedInvoices,
      err.message,
      await taxIdOf(supplier),
      (await gstAudits(supplier)).length,
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      { sales: 0, purchase: 1, count: 1 },
      lockedWords(supplier, 1, true),
      'M93333333H',
      0,
    ],
    'refused: the purchase invoice counts; nothing changed or recorded'
  );
  t.end();
});

test('SG9a part 2 (A): with nothing posted (a draft doesn’t count), a change and a removal are allowed and recorded; a malformed number is saved with a warning; an empty string is refused', async (t) => {
  await write('create_party', {
    name: FRESH_CUSTOMER,
    role: 'Customer',
    taxId: 'M97777777M',
  });
  await invoice('2026-09-09', [[300, 'SRCA-S']], {}, true, FRESH_CUSTOMER);
  const changed = await write(SET_GST, {
    party: FRESH_CUSTOMER,
    gstRegistrationNumber: 'm2-7777777-n',
  });
  t.deepEqual(
    [changed.changed, changed.before, changed.after, changed.warning],
    [true, { taxId: 'M97777777M' }, { taxId: 'M2-7777777-N' }, null],
    'changed with only a draft: saved uppercased; IRAS’s dashed form passes SG5’s check, no warning'
  );
  const odd = await write(SET_GST, {
    party: FRESH_CUSTOMER,
    gstRegistrationNumber: ' gst 123 ',
  });
  t.deepEqual(
    [odd.changed, odd.after, odd.warning, await taxIdOf(FRESH_CUSTOMER)],
    [
      true,
      { taxId: 'GST 123' },
      {
        code: 'SG_PARTY_GST_NUMBER_SHAPE',
        text: "Saved, but this doesn't look like a GST registration number: it is usually the party's UEN, or a number such as M21234567K. Check it against the party's GST registration.",
      },
      'GST 123',
    ],
    'a number that doesn’t look like one: saved, with a warning, never refused'
  );
  const removed = await write(SET_GST, {
    party: FRESH_CUSTOMER,
    gstRegistrationNumber: null,
  });
  t.deepEqual(
    [removed.changed, removed.after, await taxIdOf(FRESH_CUSTOMER)],
    [true, { taxId: null }, null],
    'null removes it, with nothing posted'
  );
  t.deepEqual(
    (await gstAudits(FRESH_CUSTOMER)).map((a) => [
      JSON.parse(a.before).taxId,
      JSON.parse(a.after).taxId,
    ]),
    [
      ['M97777777M', 'M2-7777777-N'],
      ['M2-7777777-N', 'GST 123'],
      ['GST 123', null],
    ],
    'each change one PartyGstChanged record'
  );
  const empty = await toolRefusal(SET_GST, {
    party: FRESH_CUSTOMER,
    gstRegistrationNumber: '   ',
  });
  t.deepEqual(
    [empty.code, empty.details?.field],
    ['VALIDATION_ERROR', 'gstRegistrationNumber'],
    'an empty string is a field error (null removes)'
  );
  t.end();
});

test('SG9a part 2 (the approval page): an open request for a sale whose SRCA-S lines come to S$10,000 or less carries their SGD value; over it, a credit note or no SRCA-S line, nothing; never in what is signed', async (t) => {
  const shown = async (inv: Invoice) => {
    const req = await write('request_approval', {
      schemaName: 'SalesInvoice',
      name: inv.name,
    });
    return (await invokeAgentTool(fyo, 'get_approval', { id: req.approval.id }))
      .result as Any;
  };
  const draft = (
    lines: Line[],
    fields: Record<string, unknown> = {},
    party = CA_CUSTOMER
  ) => invoice('2026-09-20', lines, fields, true, party);
  const cases: [string, Invoice, unknown][] = [
    ['SRCA-S 8,000', await draft([[8000, 'SRCA-S']]), { value: '8000.00' }],
    [
      'SRCA-S exactly 10,000 beside an SR line (“or less”; the SR line not counted)',
      await draft([
        [6000, 'SRCA-S'],
        [4000, 'SRCA-S'],
        [50, 'SR'],
      ]),
      { value: '10000.00' },
    ],
    ['SRCA-S 12,000', await draft([[12000, 'SRCA-S']]), undefined],
    [
      'USD 7,000 on SRCA-S at 1.3456: S$9,419.20',
      await draft([[7000, 'SRCA-S']], { exchangeRate: RATE }, CA_USD_CUSTOMER),
      { value: '9419.20' },
    ],
    [
      'USD 8,000 on SRCA-S at 1.3456: S$10,764.80, over',
      await draft([[8000, 'SRCA-S']], { exchangeRate: RATE }, CA_USD_CUSTOMER),
      undefined,
    ],
    ['SR only', await draft([[500, 'SR']]), undefined],
  ];
  // Verifier S4-3: an open credit note on a posted SRCA-S invoice of
  // S$8,000 (its SRCA-S value negative) carries nothing.
  const credited = await invoice(
    '2026-09-20',
    [[8000, 'SRCA-S']],
    {},
    false,
    CA_CUSTOMER
  );
  const openNote = withReturnReason(await credited.getReturnDoc()) as Invoice;
  await openNote.set('date', parseCalendarDate('2026-09-21'));
  await openNote.runFormulas();
  await openNote.sync();
  cases.push(['a credit note on SRCA-S 8,000', openNote, undefined]);
  for (const [what, inv, expected] of cases) {
    const a = await shown(inv);
    t.deepEqual(a.customerAccountingNotOverThreshold, expected, what);
    t.notOk(
      JSON.stringify([a.snapshot, a.posting]).includes(
        'customerAccountingNotOverThreshold'
      ),
      `${what}: not in the snapshot or the posting`
    );
  }
  // Verifier S3-1: the helper failing leaves the approval (and the list)
  // readable, without the attention.
  const helper = sgGstF5Module.customerAccountingNotOverThreshold;
  (sgGstF5Module as Any).customerAccountingNotOverThreshold = async () => {
    throw new Error('synthetic failure (S3-1)');
  };
  try {
    const a = await shown(await draft([[8000, 'SRCA-S']]));
    t.deepEqual(
      [a.status, a.customerAccountingNotOverThreshold],
      ['pending', undefined],
      'the helper throws: the approval still reads, without the attention'
    );
  } finally {
    (sgGstF5Module as Any).customerAccountingNotOverThreshold = helper;
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* Print sweep 1: the Receipt's GST Reg. No.                           */
/* ------------------------------------------------------------------ */

/** The chart's first leaf account of a type (Singapore's chart names its own). */
async function leafOf(accountType: string): Promise<string> {
  const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name'],
    filters: { accountType, isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  return row.name;
}

/** A posted payment of 150.00: a Receipt (Receive) from `party`, or a Payment (Pay) to it. */
async function payment(
  paymentType: 'Receive' | 'Pay',
  party: string
): Promise<string> {
  const cash = await leafOf('Cash');
  const side = await leafOf(
    paymentType === 'Receive' ? 'Receivable' : 'Payable'
  );
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    party,
    paymentType,
    date: parseCalendarDate('2026-09-25'),
    account: paymentType === 'Receive' ? side : cash,
    paymentAccount: paymentType === 'Receive' ? cash : side,
    amount: fyo.pesa(150),
    paymentMethod: 'Cash',
  } as DocValueMap);
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

/**
 * The papers print sweep 1 leaves alone, and the Receipt before it, as
 * master caef1969's print code draws them: this test run with that code
 * (agent-tools/print, sgInvoiceNow/mapper.ts, tools/print.ts as at
 * caef1969) and PS1_DUMP=1.
 */
const PS1_MASTER: Record<string, string[]> = {
  'receipt-en': [
    'Receipt',
    'PAY-1001',
    'Date: 2026-09-25',
    'Status: Posted',
    'Currency: SGD',
    'From',
    'Sample Trading Pte. Ltd. (synthetic)',
    '12 Sample Road',
    'Singapore 000000',
    'Singapore',
    'UEN: 202612345K',
    'Email: books@example.com',
    'Received from',
    'Sample Buyer Pte. Ltd. (synthetic)',
    'GST Reg. No.: M98765432Y',
    'Amount',
    '150.00 SGD',
    'Method',
    'Cash',
  ],
  'receipt-vi': [
    'Phiếu thu',
    'PAY-1001',
    'Ngày: 2026-09-25',
    'Trạng thái: Đã ghi sổ',
    'Tiền tệ: SGD',
    'Đơn vị',
    'Sample Trading Pte. Ltd. (synthetic)',
    '12 Sample Road',
    'Singapore 000000',
    'Singapore',
    'UEN: 202612345K',
    'Email: books@example.com',
    'Người nộp',
    'Sample Buyer Pte. Ltd. (synthetic)',
    'GST Reg. No.: M98765432Y',
    'Thành tiền',
    '150.00 SGD',
    'Hình thức',
    'Cash',
  ],
  'receipt-pl': [
    'Wpłata',
    'PAY-1001',
    'Data: 2026-09-25',
    'Status: Zaksięgowany',
    'Waluta: SGD',
    'Od',
    'Sample Trading Pte. Ltd. (synthetic)',
    '12 Sample Road',
    'Singapore 000000',
    'Singapore',
    'UEN: 202612345K',
    'E-mail: books@example.com',
    'Otrzymano od',
    'Sample Buyer Pte. Ltd. (synthetic)',
    'GST Reg. No.: M98765432Y',
    'Wartość',
    '150.00 SGD',
    'Metoda',
    'Cash',
  ],
  pay: [
    'Payment',
    'PAY-1002',
    'Date: 2026-09-25',
    'Status: Posted',
    'Currency: SGD',
    'From',
    'Sample Trading Pte. Ltd. (synthetic)',
    '12 Sample Road',
    'Singapore 000000',
    'Singapore',
    'UEN: 202612345K',
    'Email: books@example.com',
    'Paid to',
    'Sample Supplier Pte. Ltd. (synthetic)',
    'Amount',
    '150.00 SGD',
    'Method',
    'Cash',
  ],
  order: [
    'DRAFT',
    'Order Confirmation',
    'SO-1001',
    'Date: 2026-09-25',
    'Status: Draft',
    'Currency: SGD',
    'From',
    'Sample Trading Pte. Ltd. (synthetic)',
    '12 Sample Road',
    'Singapore 000000',
    'Singapore',
    'UEN: 202612345K',
    'Email: books@example.com',
    'Bill to',
    'Sample Buyer Pte. Ltd. (synthetic)',
    'GST Reg. No.: M98765432Y',
    'Item',
    'Qty',
    'Rate',
    'Amount',
    'Tax',
    'Sample Consulting (synthetic)',
    '1 Unit',
    '80.00',
    '80.00',
    'SR',
    'Net total',
    '80.00',
    'GST-Output 9%',
    '7.20',
    'Grand total (SGD)',
    '87.20',
  ],
  purchase: [
    'Purchase Invoice',
    'PINV-1004',
    'Date: 2026-09-25',
    'Status: Posted',
    'Currency: SGD',
    'From',
    'Sample Trading Pte. Ltd. (synthetic)',
    '12 Sample Road',
    'Singapore 000000',
    'Singapore',
    'UEN: 202612345K',
    'Email: books@example.com',
    'Supplier',
    'Sample Supplier Pte. Ltd. (synthetic)',
    'Item',
    'Qty',
    'Rate',
    'Amount',
    'Tax',
    'Sample Consulting (synthetic)',
    '1 Unit',
    '30.00',
    '30.00',
    'TX',
    'Net total',
    '30.00',
    'GST-Input 9%',
    '2.70',
    'Grand total (SGD)',
    '32.70',
    'Outstanding',
    '32.70',
  ],
  unregistered: [
    'Receipt',
    'PAY-1001',
    'Date: 2026-09-25',
    'Status: Posted',
    'Currency: SGD',
    'From',
    'Sample Trading Pte. Ltd. (synthetic)',
    '12 Sample Road',
    'Singapore 000000',
    'Singapore',
    'UEN: 202612345K',
    'Email: books@example.com',
    'Received from',
    'Sample Buyer Pte. Ltd. (synthetic)',
    'GST Reg. No.: M98765432Y',
    'Amount',
    '150.00 SGD',
    'Method',
    'Cash',
  ],
};

/** `texts` with the company's GST Reg. No. row right after its UEN row. */
const withGstRow = (texts: string[]) => {
  const i = texts.indexOf(`UEN: ${UEN}`);
  return i < 0
    ? texts
    : [
        ...texts.slice(0, i + 1),
        `GST Reg. No.: ${GST_NO}`,
        ...texts.slice(i + 1),
      ];
};

test('print sweep 1: a registered Singapore company’s Receipt prints "GST Reg. No." after its UEN, in en, vi and pl, and nothing else changes; a Payment (Pay), an order, a purchase invoice and the unregistered company’s Receipt print as on master', async (t) => {
  // A customer with a GST number (its own row, labelled since in1c) and no
  // address; a supplier.
  const receipt = await payment('Receive', CA_CUSTOMER);
  const pay = await payment('Pay', SUPPLIER);
  const order = fyo.doc.getNewDoc(ModelNameEnum.SalesOrder, {
    party: CA_CUSTOMER,
    date: parseCalendarDate('2026-09-25'),
    items: [{ item: ITEM, rate: fyo.pesa(80), quantity: 1, tax: 'SR' }],
  } as DocValueMap);
  await order.sync();
  const purchase = fyo.doc.getNewDoc(ModelNameEnum.PurchaseInvoice, {
    party: SUPPLIER,
    date: parseCalendarDate('2026-09-25'),
    items: [{ item: ITEM, rate: fyo.pesa(30), quantity: 1, tax: 'TX' }],
  } as DocValueMap);
  await purchase.sync();
  await purchase.submit();

  const out: Record<string, { m: Any; texts: string[] }> = {};
  for (const language of ['en', 'vi', 'pl'] as const) {
    const p = await printed(receipt, { language }, 'Payment');
    out[`receipt-${language}`] = p;
  }
  out.pay = await printed(pay, {}, 'Payment');
  out.order = await printed(order.name!, {}, 'SalesOrder');
  out.purchase = await printed(purchase.name!, {}, 'PurchaseInvoice');
  const settings = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await settings.setAndSync({ gstRegistrationNumber: '' } as DocValueMap);
  try {
    out.unregistered = await printed(receipt, {}, 'Payment');
  } finally {
    await settings.setAndSync({ gstRegistrationNumber: GST_NO } as DocValueMap);
  }
  if (process.env.PS1_DUMP)
    // eslint-disable-next-line no-console
    console.log(
      `PS1_DUMP ${JSON.stringify(
        Object.fromEntries(Object.entries(out).map(([k, v]) => [k, v.texts]))
      )}`
    );

  // The registered Receipt.
  const en = out['receipt-en'];
  t.deepEqual(
    [en.m.title, en.m.payment.paymentType, en.m.sgPaymentReceipt],
    ['Receipt', 'Receive', { gstRegistrationNumber: GST_NO }],
    'the model: a Receipt, with the company’s GST registration number'
  );
  t.deepEqual(
    from(en.texts, 'From', 7),
    [
      'From',
      COMPANY,
      '12 Sample Road',
      'Singapore 000000',
      'Singapore',
      `UEN: ${UEN}`,
      `GST Reg. No.: ${GST_NO}`,
    ],
    'en: the From block: the name, the address, the UEN on its own row as before, then GST Reg. No.'
  );
  for (const language of ['en', 'vi', 'pl'] as const) {
    const { texts } = out[`receipt-${language}`];
    t.deepEqual(
      texts,
      withGstRow(PS1_MASTER[`receipt-${language}`]),
      `${language}: as on master, with "GST Reg. No.: ${GST_NO}" right after "UEN: ${UEN}" (IRAS’s term, in English): the Received from block and the rest unchanged`
    );
    t.deepEqual(
      [
        texts.filter((x) => x === `GST Reg. No.: ${GST_NO}`).length,
        texts.indexOf(`GST Reg. No.: ${GST_NO}`) - texts.indexOf(`UEN: ${UEN}`),
        texts.filter((x) =>
          /^(Tax ID|MST|NIP|Mã số thuế|Numer podatkowy)\b/.test(x)
        ),
      ],
      [1, 1, []],
      `${language}: the row once, under the UEN; no "Tax ID" (nor MST or NIP) anywhere`
    );
  }

  // Unchanged.
  for (const [key, what] of [
    ['pay', 'a Payment (Pay)'],
    ['order', 'a sales order'],
    ['purchase', 'a purchase invoice'],
    [
      'unregistered',
      'the Receipt of a company with no GST registration number',
    ],
  ] as const) {
    const { m, texts } = out[key];
    t.deepEqual(
      ['sgPaymentReceipt' in m, texts.includes(`GST Reg. No.: ${GST_NO}`)],
      [false, false],
      `${what}: no sgPaymentReceipt key, no company GST Reg. No. row`
    );
    t.deepEqual(texts, PS1_MASTER[key], `${what}: the PDF text as on master`);
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* Sweep 2: the customer-accounting statements' rate, and no 0.00      */
/* ------------------------------------------------------------------ */

/** Sweep 2 (B1): the agent's warning on an SRCA-S document dated before 2019. */
const BEFORE_2019 = (name: string, date: string) =>
  `${name} is dated ${date}, before customer accounting began on 1 January 2019, so Pacioli doesn't state a GST rate for it, and it prints no customer-accounting statement. Check how the sale was accounted for with the owner or their accountant.`;
const CN_BEFORE_2019 = (name: string, original: string, date: string) =>
  `${name} credits ${original}, dated ${date}, before customer accounting began on 1 January 2019, so Pacioli doesn't state a GST rate for it, and this credit note prints no customer-accounting statement. Check how the sale was accounted for with the owner or their accountant.`;
/** The warning's text, or null when the print has none. */
const warningText = (r: Any, code: string) =>
  ((r.warnings as Any[]).find((w) => w.code === code)?.text as string) ?? null;

/** Sweep 2: a credit note returning `quantity` of `of`'s first line; posted unless `draft`. */
async function srcaCredit(
  of: string,
  date: string,
  quantity: number,
  draft = false
): Promise<Invoice> {
  const original = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    of
  )) as Invoice;
  const note = withReturnReason(await original.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate(date));
  await (note.items as Doc[])[0].set('quantity', -quantity);
  await note.runFormulas();
  await note.sync();
  if (!draft) await note.submit();
  return note;
}

test('sweep 2 (B1): the customer-accounting rate follows the original invoice’s date: 7% to 2022, 8% in 2023, 9% from 2024; a 2024 credit note on a 2023 sale states 8%', async (t) => {
  t.deepEqual(
    [
      '2018-12-31',
      '2019-01-01',
      '2022-12-31',
      '2023-01-01',
      '2023-12-31',
      '2024-01-01',
      '2026-12-13',
    ].map(sgGstRateOn),
    [null, 7, 7, 8, 8, 9, 9],
    'sgGstRateOn: none before customer accounting began (1 Jan 2019), then IRAS’s rates by their change dates'
  );
  for (const [date, rate, gst, shown] of [
    ['2022-06-15', 7, '840.00', '840.00'],
    ['2023-06-15', 8, '960.00', '960.00'],
    ['2024-06-15', 9, '1080.00', '1,080.00'],
  ] as const) {
    const sale = await invoice(
      date,
      [[12000, 'SRCA-S']],
      {},
      false,
      CA_CUSTOMER
    );
    const { r, m, texts } = await rendered(sale.name!);
    t.deepEqual(
      [
        m.sgTaxInvoice.customerAccounting?.rate,
        m.sgTaxInvoice.customerAccounting?.gst,
        statements(texts),
        codes(r).includes('SG_CUSTOMER_ACCOUNTING_BEFORE_2019'),
      ],
      [rate, gst, [STATEMENT(shown)], false],
      `an SRCA-S sale of 12,000.00 dated ${date}: ${rate}%, the sentence states ${shown}`
    );
  }

  // A credit note in 2024 on a 2023 sale: the GST on the credit at the
  // original's 8%, not the note's own 9% [S23 §9.5.2].
  const sold = await invoice(
    '2023-06-20',
    [[1000, 'SRCA-S', 12]],
    {},
    false,
    CA_CUSTOMER
  );
  const note = await srcaCredit(sold.name!, '2024-02-10', 1);
  const { r, m, texts } = await rendered(note.name!);
  t.deepEqual(
    [
      m.sgTaxInvoice.customerAccounting?.rate,
      m.sgTaxInvoice.customerAccounting?.value,
      m.sgTaxInvoice.customerAccounting?.gst,
      m.sgTaxInvoice.creditNote?.date,
    ],
    [8, '-1000.00', '-80.00', '2023-06-20'],
    'the 2024 note’s model: 8%, the rate on its original’s date'
  );
  t.deepEqual(
    statements(texts),
    [CREDIT_STATEMENT('80.00')],
    'IRAS’s statement of -80.00, not -90.00'
  );
  t.notOk(
    codes(r).includes('SG_CUSTOMER_ACCOUNTING_BEFORE_2019'),
    'no before-2019 warning'
  );

  // A USD credit note on a 2023 sale: 8% of the SGD value too.
  const usd = await invoice(
    '2023-03-01',
    [[1000, 'SRCA-S']],
    { exchangeRate: RATE },
    false,
    CA_USD_CUSTOMER
  );
  const usdNote = await rendered(
    (
      await creditNote(usd.name!, '2024-03-01')
    ).name!
  );
  t.deepEqual(
    [
      usdNote.m.sgTaxInvoice.customerAccounting?.gst,
      usdNote.m.sgTaxInvoice.customerAccounting?.sgd,
      statements(usdNote.texts),
    ],
    [
      '-80.00',
      { value: '-1345.60', gst: '-107.65' },
      [CREDIT_STATEMENT('107.65')],
    ],
    'a USD note on a 2023 sale: 8% of 1,345.60 SGD is 107.65 (107.648, half away from zero)'
  );
  t.end();
});

test('sweep 2 (B1): an SRCA-S sale dated before 2019, and a credit note on one: no statement, no rate, and the agent’s warning', async (t) => {
  const old = await invoice(
    '2018-06-15',
    [[12000, 'SRCA-S']],
    {},
    false,
    CA_CUSTOMER
  );
  const sold = await rendered(old.name!);
  t.deepEqual(
    [
      sold.m.sgTaxInvoice.customerAccounting?.value,
      sold.m.sgTaxInvoice.customerAccounting?.rate,
      sold.m.sgTaxInvoice.customerAccounting?.gst,
      statements(sold.texts),
    ],
    ['12000.00', null, null, []],
    'the 2018 sale: its value, no rate, no GST, no statement'
  );
  t.equal(
    warningText(sold.r, 'SG_CUSTOMER_ACCOUNTING_BEFORE_2019'),
    BEFORE_2019(old.name!, '2018-06-15'),
    'the warning, naming the sale and its date'
  );
  t.ok(
    from(sold.texts, 'Amount payable (SGD)', 2)[1] === '12,000.00',
    'its paper still ends with the amount payable'
  );
  // A credit note dated 2019 on it: the original's date decides.
  const note = await srcaCredit(old.name!, '2019-03-01', 1);
  const credited = await rendered(note.name!);
  t.deepEqual(
    [
      credited.m.sgTaxInvoice.customerAccounting?.rate,
      credited.m.sgTaxInvoice.customerAccounting?.gst,
      statements(credited.texts),
    ],
    [null, null, []],
    'its 2019 credit note: no rate, no statement'
  );
  t.equal(
    warningText(credited.r, 'SG_CUSTOMER_ACCOUNTING_BEFORE_2019'),
    CN_BEFORE_2019(note.name!, old.name!, '2018-06-15'),
    'the credit note’s warning names its original and that date'
  );
  t.notOk(
    codes(credited.r).includes(
      'SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD'
    ),
    'and no threshold warning: customer accounting didn’t apply'
  );
  // A USD sale before 2019: no SGD statement either.
  const usd = await invoice(
    '2018-09-01',
    [[1000, 'SRCA-S']],
    { exchangeRate: RATE },
    false,
    CA_USD_CUSTOMER
  );
  const u = await rendered(usd.name!);
  t.deepEqual(
    [u.m.sgTaxInvoice.customerAccounting?.sgd, statements(u.texts)],
    [{ value: '1345.60', gst: null }, []],
    'a USD sale of 2018: the SGD value, no GST, no statement'
  );
  t.end();
});

test('sweep 2 (B2): no statement when the GST rounds to 0.00: neither the invoice’s sentence nor a credit note’s "-0.00"', async (t) => {
  const tiny = await invoice(
    '2026-10-01',
    [[0.05, 'SRCA-S']],
    {},
    false,
    CA_CUSTOMER
  );
  const sold = await rendered(tiny.name!);
  t.deepEqual(
    [
      sold.m.sgTaxInvoice.customerAccounting?.value,
      sold.m.sgTaxInvoice.customerAccounting?.gst,
      statements(sold.texts),
    ],
    ['0.05', '0.00', []],
    'a sale of 0.05: 9% is 0.0045, so 0.00, and no sentence'
  );
  t.notOk(
    sold.texts.some((x) => x.includes('GST of 0.00')),
    'never "Customer to account for GST of 0.00"'
  );
  const note = await rendered(
    (
      await creditNote(tiny.name!, '2026-10-02')
    ).name!
  );
  t.deepEqual(
    [
      note.m.sgTaxInvoice.customerAccounting?.value,
      Number(note.m.sgTaxInvoice.customerAccounting?.gst),
      statements(note.texts),
    ],
    ['-0.05', 0, []],
    'its credit note: GST 0.00, and no statement'
  );
  t.notOk(
    note.texts.some((x) => x.includes('-0.00')),
    'never "-0.00"'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Sweep 2 (A, the lead's L18): a credit that leaves S$10,000 or less  */
/* ------------------------------------------------------------------ */

const BELOW_CODE = 'SG_CREDIT_NOTE_CUSTOMER_ACCOUNTING_BELOW_THRESHOLD';
/** The agent's warning [S23 §9.5.3], word for word. */
const BELOW = (original: string, remaining: string) =>
  `This credit brings the value of ${original} under customer accounting to S$${remaining} before GST, at or below IRAS's S$10,000 threshold [S23 §9.5.3]. IRAS then expects either the whole of ${original} to be credited and a standard-rated tax invoice issued for the revised value, with GST charged (9.5.3(a)), or one credit note to show both the supplier's and the customer's output tax adjustments (9.5.3(b), which Pacioli doesn't print), unless the supplier applies customer accounting to that customer regardless of value under IRAS's option, with a written agreement jointly notified to the Comptroller and the yearly conditions met [S23 §9.3.3]. Check with the owner or their accountant before sending this credit note.`;
/** An SRCA-S sale of `units` × 1,000.00 to CA_CUSTOMER, posted. */
const srcaSale = (date: string, units: number) =>
  invoice(date, [[1000, 'SRCA-S', units]], {}, false, CA_CUSTOMER);

test('sweep 2 (A, L18): a credit note that brings its original’s SRCA-S value from over S$10,000 to S$10,000 or less warns the agent, never on paper; staying over, or an original of S$10,000 or less, doesn’t', async (t) => {
  const sale = await srcaSale('2026-10-05', 12);
  const note = await srcaCredit(sale.name!, '2026-10-06', 3);
  const { r, texts } = await rendered(note.name!);
  const warning = (r.warnings as Any[]).find((w) => w.code === BELOW_CODE);
  t.deepEqual(
    warning,
    {
      code: BELOW_CODE,
      text: BELOW(sale.name!, '9,000.00'),
      lines: [],
      party: null,
      draft: false,
      fixed: false,
    },
    '12,000.00 less a credit of 3,000.00 leaves 9,000.00: the warning names the original, what is left and the threshold'
  );
  t.deepEqual(
    [
      statements(texts),
      texts.some((x) => x.includes('threshold') || x.includes('9,000.00')),
    ],
    [[CREDIT_STATEMENT('270.00')], false],
    'the paper: IRAS’s statement as before, the warning never drawn'
  );
  t.notOk(
    codes((await rendered(sale.name!)).r).includes(BELOW_CODE),
    'the invoice itself: no such warning'
  );

  const onTheLine = await srcaSale('2026-10-05', 12);
  t.equal(
    warningText(
      (
        await rendered(
          (
            await srcaCredit(onTheLine.name!, '2026-10-06', 2)
          ).name!
        )
      ).r,
      BELOW_CODE
    ),
    BELOW(onTheLine.name!, '10,000.00'),
    'exactly 10,000.00 left: warned (S$10,000 or less)'
  );
  const stays = await srcaSale('2026-10-05', 12);
  t.notOk(
    codes(
      (await rendered((await srcaCredit(stays.name!, '2026-10-06', 1)).name!)).r
    ).includes(BELOW_CODE),
    '11,000.00 left: still over, no warning'
  );
  const small = await srcaSale('2026-10-05', 10);
  t.notOk(
    codes(
      (await rendered((await srcaCredit(small.name!, '2026-10-06', 5)).name!)).r
    ).includes(BELOW_CODE),
    'an original of exactly 10,000.00 was never over: no warning'
  );
  t.end();
});

test('sweep 2 (A): the earlier credits count: two partial credits crossing together warn on the second only; a cancelled credit doesn’t count; a draft being printed counts, another draft doesn’t', async (t) => {
  const sale = await srcaSale('2026-10-07', 12);
  const first = await srcaCredit(sale.name!, '2026-10-08', 1);
  t.notOk(
    codes((await rendered(first.name!)).r).includes(BELOW_CODE),
    'the first credit, 1,000.00: 11,000.00 left, no warning'
  );
  const second = await srcaCredit(sale.name!, '2026-10-09', 2);
  t.equal(
    warningText((await rendered(second.name!)).r, BELOW_CODE),
    BELOW(sale.name!, '9,000.00'),
    'the second, 2,000.00: with the first, 9,000.00 left, warned'
  );
  t.notOk(
    codes((await rendered(first.name!)).r).includes(BELOW_CODE),
    'the first printed again: a later credit doesn’t change it'
  );

  const withCancelled = await srcaSale('2026-10-07', 12);
  const cancelled = await srcaCredit(withCancelled.name!, '2026-10-08', 2);
  await cancelled.cancel();
  t.notOk(
    codes((await rendered(cancelled.name!)).r).includes(BELOW_CODE),
    'a cancelled credit note: no warning on it'
  );
  t.notOk(
    codes(
      (
        await rendered(
          (
            await srcaCredit(withCancelled.name!, '2026-10-09', 1)
          ).name!
        )
      ).r
    ).includes(BELOW_CODE),
    'a credit of 1,000.00 after a cancelled one of 2,000.00: 11,000.00 left, no warning'
  );

  const withDraft = await srcaSale('2026-10-07', 12);
  await srcaCredit(withDraft.name!, '2026-10-08', 1);
  const draft = await srcaCredit(withDraft.name!, '2026-10-09', 1, true);
  const drafted = await rendered(draft.name!);
  t.deepEqual(
    [drafted.m.watermark, warningText(drafted.r, BELOW_CODE)],
    ['DRAFT', BELOW(withDraft.name!, '10,000.00')],
    'a draft credit of 1,000.00 being printed, after a posted one of 1,000.00: 10,000.00 left, warned'
  );

  // Verifier S3-2: only submitted credit notes count; a draft dated
  // earlier would otherwise count before this posted one.
  const otherDraft = await srcaSale('2026-10-07', 12);
  await srcaCredit(otherDraft.name!, '2026-10-08', 2, true);
  t.notOk(
    codes(
      (
        await rendered(
          (
            await srcaCredit(otherDraft.name!, '2026-10-09', 1)
          ).name!
        )
      ).r
    ).includes(BELOW_CODE),
    'a posted credit of 1,000.00 after an unsubmitted draft of 2,000.00: the draft doesn’t count, 11,000.00 left, no warning'
  );
  t.end();
});

test('sweep 2 (A, verifier S3-1): a full credit leaves nothing under customer accounting and doesn’t warn; a partial one leaving S$10,000 or less still does', async (t) => {
  const whole = await srcaSale('2026-10-12', 12);
  t.notOk(
    codes(
      (await rendered((await srcaCredit(whole.name!, '2026-10-13', 12)).name!))
        .r
    ).includes(BELOW_CODE),
    'the whole 12,000.00 credited in one note: 0.00 left, no warning (the sale is already credited in full)'
  );

  const inTwo = await srcaSale('2026-10-12', 12);
  const most = await srcaCredit(inTwo.name!, '2026-10-13', 11);
  t.equal(
    warningText((await rendered(most.name!)).r, BELOW_CODE),
    BELOW(inTwo.name!, '1,000.00'),
    'a credit of 11,000.00: 1,000.00 left, still warned'
  );
  const rest = await srcaCredit(inTwo.name!, '2026-10-14', 1);
  t.notOk(
    codes((await rendered(rest.name!)).r).includes(BELOW_CODE),
    'the last 1,000.00 credited after it: 0.00 left, no warning'
  );
  t.end();
});

test('sweep 2 (A): a USD original is compared in SGD, at its stored rate', async (t) => {
  // 8 × 1,000.00 USD: 8,000.00, never over S$10,000 in USD, but 10,764.80
  // in SGD at 1.3456.
  const sale = await invoice(
    '2026-10-10',
    [[1000, 'SRCA-S', 8]],
    { exchangeRate: RATE },
    false,
    CA_USD_CUSTOMER
  );
  const note = await srcaCredit(sale.name!, '2026-10-11', 1);
  const { r, m } = await rendered(note.name!);
  t.deepEqual(
    m.sgTaxInvoice.customerAccounting?.sgd,
    { value: '-1345.60', gst: '-121.10' },
    'the note: 1,000.00 USD is 1,345.60 SGD'
  );
  t.equal(
    warningText(r, BELOW_CODE),
    BELOW(sale.name!, '9,419.20'),
    '10,764.80 less 1,345.60 leaves S$9,419.20: warned'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Print sweep 2 (A, gstn follow-up 2): the customer's GST number as   */
/* signed at posting                                                   */
/* ------------------------------------------------------------------ */

const SIGNED_CUSTOMER = 'Sample Signed Buyer Pte. Ltd. (synthetic)';
const OLDER_CUSTOMER = 'Sample Older Buyer Pte. Ltd. (synthetic)';
const DRAFT_CUSTOMER = 'Sample Draft Buyer Pte. Ltd. (synthetic)';
const CONFIRMED_CUSTOMER = 'Sample Confirmed Buyer Pte. Ltd. (synthetic)';
const CANCELLED_CUSTOMER = 'Sample Cancelled Buyer Pte. Ltd. (synthetic)';
/** Made-up numbers in the GST registration number's shape. */
const SIGNED_GST = 'M81234567Y';
const LATER_GST = 'M82222222Z';
/**
 * The party's number set on the party itself, as no tool may once it has
 * posted documents (set_party_gst_registration_number's lock): what the
 * print would read if it read the party now.
 */
async function setTaxId(party: string, taxId: string | null) {
  const doc = await fyo.doc.getDoc(ModelNameEnum.Party, party);
  await doc.setAndSync('taxId', taxId);
  // What a live read gets now (fyo.getValue), so a print reading the party
  // now would show it.
  const now = (await fyo.getValue(ModelNameEnum.Party, party, 'taxId')) ?? null;
  if (now !== taxId) throw new Error(`${party}'s taxId reads ${String(now)}`);
}
/** The customer's number as the model and the paper give it. */
async function customerNumber(name: string) {
  const { r, m, texts } = await rendered(name);
  return {
    r,
    top: m.sgTaxInvoice.customerGstRegistrationNumber as string | null,
    ca:
      (m.sgTaxInvoice.customerAccounting?.customerGstRegistrationNumber as
        | string
        | null
        | undefined) ?? null,
    drawn: texts.filter((x) => x.startsWith('GST Reg. No.: M8')),
  };
}
const NO_GST_LACK = 'SG_TAX_INVOICE_NO_PARTY_GST_NUMBER';
const gstLack = (r: Any) =>
  ((r.warnings as Any[]).find((w) => w.code === NO_GST_LACK) ?? null) as Any;

test('print sweep 2 (A): a posted invoice and credit note signed with the customer’s number print it, even after the party’s number changes or is cleared; no lack', async (t) => {
  await write('create_party', {
    name: SIGNED_CUSTOMER,
    role: 'Customer',
    taxId: SIGNED_GST,
  });
  const sale = await invoice(
    '2026-10-12',
    [[800, 'SRCA-S', 2]],
    {},
    false,
    SIGNED_CUSTOMER
  );
  const sr = await invoice(
    '2026-10-12',
    [[300, 'SR']],
    {},
    false,
    SIGNED_CUSTOMER
  );
  const note = await srcaCredit(sale.name!, '2026-10-13', 1);
  t.deepEqual(
    [sale, sr, note].map((d) =>
      parseSnapshotGstNumber(d.partyLegalRegistrationSnapshot)
    ),
    [SIGNED_GST, SIGNED_GST, SIGNED_GST],
    'each signed the customer’s number at posting'
  );
  const states: [string, string | null][] = [
    ['as posted', SIGNED_GST],
    ['the party’s number changed', LATER_GST],
    ['the party’s number cleared', null],
  ];
  for (const [what, taxId] of states) {
    await setTaxId(SIGNED_CUSTOMER, taxId);
    for (const [kind, doc] of [
      ['the SRCA-S invoice', sale],
      ['the credit note', note],
    ] as const) {
      const n = await customerNumber(doc.name!);
      t.deepEqual(
        [n.top, n.ca, n.drawn, gstLack(n.r)],
        [SIGNED_GST, SIGNED_GST, [`GST Reg. No.: ${SIGNED_GST}`], null],
        `${what}: ${kind} prints ${SIGNED_GST}, in the Bill to and customer accounting, and lacks nothing`
      );
    }
    const plain = await customerNumber(sr.name!);
    t.deepEqual(
      [plain.top, plain.ca, plain.drawn],
      [SIGNED_GST, null, [`GST Reg. No.: ${SIGNED_GST}`]],
      `${what}: an SR invoice’s Bill to prints ${SIGNED_GST} too`
    );
  }
  t.end();
});

// The verifier's S3-2: a cancelled document was posted and signed, so it
// reads its signed number as a posted one does, never as a draft.
test('print sweep 2 (A, S3-2): a cancelled SRCA-S invoice signed with the customer’s number prints it, after the party’s number changes or is cleared; no lack', async (t) => {
  await write('create_party', {
    name: CANCELLED_CUSTOMER,
    role: 'Customer',
    taxId: SIGNED_GST,
  });
  const sale = await invoice(
    '2026-10-14',
    [[700, 'SRCA-S', 2]],
    {},
    false,
    CANCELLED_CUSTOMER
  );
  t.equal(
    parseSnapshotGstNumber(sale.partyLegalRegistrationSnapshot),
    SIGNED_GST,
    'signed with the customer’s number at posting'
  );
  await sale.cancel();
  t.deepEqual(
    [
      await fyo.getValue(ModelNameEnum.SalesInvoice, sale.name!, 'cancelled'),
      (await rendered(sale.name!)).m.status,
    ],
    [true, 'cancelled'],
    'cancelled; the print model says so'
  );
  const states: [string, string | null][] = [
    ['the party’s number changed', LATER_GST],
    ['the party’s number cleared', null],
  ];
  for (const [what, taxId] of states) {
    await setTaxId(CANCELLED_CUSTOMER, taxId);
    const n = await customerNumber(sale.name!);
    t.deepEqual(
      [n.top, n.ca, n.drawn, gstLack(n.r)],
      [SIGNED_GST, SIGNED_GST, [`GST Reg. No.: ${SIGNED_GST}`], null],
      `${what}: the cancelled invoice prints ${SIGNED_GST}, in the Bill to and customer accounting, and lacks nothing`
    );
  }
  t.end();
});

test('print sweep 2 (A): a draft prints the party’s number as it is now, never its saved snapshot’s; without one, the lack says to add it before posting (an invoice and a credit note)', async (t) => {
  await write('create_party', {
    name: DRAFT_CUSTOMER,
    role: 'Customer',
    taxId: SIGNED_GST,
  });
  const sale = await invoice(
    '2026-10-14',
    [[700, 'SRCA-S', 2]],
    {},
    false,
    DRAFT_CUSTOMER
  );
  const draft = await invoice(
    '2026-10-14',
    [[700, 'SRCA-S']],
    {},
    true,
    DRAFT_CUSTOMER
  );
  const draftNote = await srcaCredit(sale.name!, '2026-10-15', 1, true);
  const saved = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    draft.name!
  )) as Invoice;
  t.equal(
    parseSnapshotGstNumber(saved.partyLegalRegistrationSnapshot),
    SIGNED_GST,
    'the saved draft’s snapshot holds the number it was saved with'
  );
  await setTaxId(DRAFT_CUSTOMER, LATER_GST);
  for (const [kind, doc] of [
    ['the draft invoice', draft],
    ['the draft credit note', draftNote],
  ] as const) {
    const n = await customerNumber(doc.name!);
    t.deepEqual(
      [n.top, n.ca, n.drawn, gstLack(n.r)],
      [LATER_GST, LATER_GST, [`GST Reg. No.: ${LATER_GST}`], null],
      `${kind} prints the party’s number now, ${LATER_GST}, not the snapshot’s`
    );
  }
  t.equal(
    (await customerNumber(sale.name!)).top,
    SIGNED_GST,
    'the posted invoice beside them keeps the one it signed'
  );
  await setTaxId(DRAFT_CUSTOMER, null);
  const lacks = [];
  for (const doc of [draft, draftNote]) {
    const n = await customerNumber(doc.name!);
    const l = gstLack(n.r);
    lacks.push([n.top, n.drawn, l?.text, l?.party, l?.draft, l?.fixed]);
  }
  t.deepEqual(
    lacks,
    [
      [
        null,
        [],
        NO_PARTY_GST_DRAFT(DRAFT_CUSTOMER),
        DRAFT_CUSTOMER,
        false,
        false,
      ],
      [
        null,
        [],
        NO_PARTY_GST_DRAFT_NOTE(DRAFT_CUSTOMER),
        DRAFT_CUSTOMER,
        false,
        false,
      ],
    ],
    'the party’s number cleared: neither prints one; each lacks it, its words saying to add it before posting; not fixed'
  );
  t.end();
});

test('print sweep 2 (A): a document posted with no number signed (as before gstn) reads the party as it is now, so a number added since reaches its print; without one, the lack says so; not fixed', async (t) => {
  await write('create_party', {
    name: OLDER_CUSTOMER,
    role: 'Customer',
    taxId: SIGNED_GST,
  });
  // Posted as before gstn: the party had a number, but nothing was signed.
  const older = await asBeforeGstn(() =>
    invoice('2026-10-16', [[600, 'SRCA-S', 2]], {}, false, OLDER_CUSTOMER)
  );
  const olderNote = await asBeforeGstn(() =>
    srcaCredit(older.name!, '2026-10-17', 1)
  );
  t.deepEqual(
    [older, olderNote].map((d) =>
      parseSnapshotGstNumber(d.partyLegalRegistrationSnapshot)
    ),
    [null, null],
    'neither signed a number'
  );
  for (const [taxId, what] of [
    [SIGNED_GST, 'as posted'],
    [LATER_GST, 'the party’s number changed since'],
  ] as const) {
    await setTaxId(OLDER_CUSTOMER, taxId);
    for (const doc of [older, olderNote]) {
      const n = await customerNumber(doc.name!);
      t.deepEqual(
        [n.top, n.ca, n.drawn, gstLack(n.r)],
        [taxId, taxId, [`GST Reg. No.: ${taxId}`], null],
        `${what}: ${doc.name} prints the party’s number now, ${taxId}`
      );
    }
  }
  await setTaxId(OLDER_CUSTOMER, null);
  const lacks = [];
  for (const doc of [older, olderNote]) {
    const n = await customerNumber(doc.name!);
    const l = gstLack(n.r);
    lacks.push([n.top, n.drawn, l?.text, l?.party, l?.fixed]);
  }
  t.deepEqual(
    lacks,
    [
      [null, [], NO_PARTY_GST(OLDER_CUSTOMER), OLDER_CUSTOMER, false],
      [
        null,
        [],
        NO_PARTY_GST_POSTED_NOTE(OLDER_CUSTOMER),
        OLDER_CUSTOMER,
        false,
      ],
    ],
    'the party’s number cleared: each lacks it, the words saying adding it reaches the print; not fixed'
  );
  await setTaxId(OLDER_CUSTOMER, SIGNED_GST);
  const again = await customerNumber(older.name!);
  t.deepEqual(
    [again.top, gstLack(again.r)],
    [SIGNED_GST, null],
    'added again: the older invoice prints it and lacks nothing'
  );
  // A credit note posted since gstn for a customer with none signs none:
  // the same bytes as an older one, so it reads the party now too.
  await setTaxId(OLDER_CUSTOMER, null);
  const since = await srcaCredit(older.name!, '2026-10-18', 1);
  t.equal(
    parseSnapshotGstNumber(since.partyLegalRegistrationSnapshot),
    null,
    'a credit note posted since, for the customer with none: nothing signed'
  );
  const sinceLack = gstLack((await customerNumber(since.name!)).r);
  t.deepEqual(
    [sinceLack?.text, sinceLack?.fixed],
    [NO_PARTY_GST_POSTED_NOTE(OLDER_CUSTOMER), false],
    'it lacks the number with the same words'
  );
  await setTaxId(OLDER_CUSTOMER, LATER_GST);
  t.equal(
    (await customerNumber(since.name!)).top,
    LATER_GST,
    'and prints a number added since'
  );
  t.end();
});

test('print sweep 2 (A, after gstn piece 2): a sale posted before Pacioli kept its legal snapshot reads the party now until the owner confirms its GST number from the original invoice; then it prints that one, whatever the party has', async (t) => {
  await write('create_party', {
    name: CONFIRMED_CUSTOMER,
    role: 'Customer',
    taxId: SIGNED_GST,
  });
  // Posted as a company file before in2a stored a snapshot: none kept.
  const older = await savedBeforeSg4b(() =>
    invoice('2026-10-22', [[900, 'SRCA-S']], {}, false, CONFIRMED_CUSTOMER)
  );
  t.equal(
    (await fyo.db.get(ModelNameEnum.SalesInvoice, older.name!))
      .partyLegalRegistrationSnapshot ?? null,
    null,
    'no legal snapshot stored'
  );
  await setTaxId(CONFIRMED_CUSTOMER, LATER_GST);
  t.equal(
    (await customerNumber(older.name!)).top,
    LATER_GST,
    'before the confirmation: the party’s number now'
  );
  await confirmInvoiceNowLegacyIdentity(
    fyo,
    {
      party: CONFIRMED_CUSTOMER,
      legalRegistrationNumber: '202612345A',
      isIndividual: false,
      gstRegistrationNumber: SIGNED_GST,
      documents: [{ schemaName: 'SalesInvoice', name: older.name! }],
    },
    {
      approverId: 'owner (synthetic)',
      approverKind: 'human',
      reason: 'As on the original invoice (synthetic)',
    }
  );
  for (const [what, taxId] of [
    ['confirmed', LATER_GST],
    ['the party’s number cleared since', null],
  ] as const) {
    await setTaxId(CONFIRMED_CUSTOMER, taxId);
    const n = await customerNumber(older.name!);
    t.deepEqual(
      [n.top, n.ca, n.drawn, gstLack(n.r)],
      [SIGNED_GST, SIGNED_GST, [`GST Reg. No.: ${SIGNED_GST}`], null],
      `${what}: it prints the confirmed ${SIGNED_GST}, and lacks nothing`
    );
  }
  t.end();
});

/* ------------------------------------------------------------------ */
/* Sweep 4b (print verifier S4-2): the no-number warning names the     */
/* owner's confirm page where the page lists the document              */
/* ------------------------------------------------------------------ */

const UNKEPT_CUSTOMER = 'Sample Unkept Buyer Pte. Ltd. (synthetic)';
/** The sentences a posted document the confirm page lists adds. */
const CONFIRM_ROUTE = (party: string, doc: 'invoice' | 'credit note') =>
  ` That prints the number the customer has now. Instead, the owner can confirm the number from the original ${doc}, with the customer's UEN, on Pacioli's page Confirm older invoices’ UEN (/invoicenow/confirm?party=${encodeURIComponent(
    party
  )}, the owner's sign-in only; an agent can't). Pacioli then keeps that number with the ${doc}, for its print and its InvoiceNow file.`;

test('sweep 4b (print verifier S4-2): a posted SRCA-S invoice or credit note with no number, which the owner’s confirm page lists (no stored identity, dated from 1 Nov 2025), names the page; one dated before it, a cancelled one and a draft keep today’s words; never fixed', async (t) => {
  await write('create_party', { name: UNKEPT_CUSTOMER, role: 'Customer' });
  // Posted as a company file before in2a stored a snapshot: none kept.
  const listed = await savedBeforeSg4b(() =>
    invoice('2025-11-01', [[900, 'SRCA-S']], {}, false, UNKEPT_CUSTOMER)
  );
  const listedNote = await savedBeforeSg4b(() =>
    srcaCredit(listed.name!, '2025-11-03', 1)
  );
  const before = await savedBeforeSg4b(() =>
    invoice('2025-10-31', [[900, 'SRCA-S']], {}, false, UNKEPT_CUSTOMER)
  );
  const cancelled = await savedBeforeSg4b(() =>
    invoice('2025-11-04', [[900, 'SRCA-S']], {}, false, UNKEPT_CUSTOMER)
  );
  await cancelled.cancel();
  const draft = await invoice(
    '2025-11-05',
    [[900, 'SRCA-S']],
    {},
    true,
    UNKEPT_CUSTOMER
  );
  const stored = async (name: string) =>
    ((await fyo.db.get(ModelNameEnum.SalesInvoice, name))
      .partyLegalRegistrationSnapshot as string | null | undefined) ?? null;
  t.deepEqual(
    [
      await stored(listed.name!),
      await stored(listedNote.name!),
      await stored(before.name!),
      await stored(cancelled.name!),
      await taxIdOf(UNKEPT_CUSTOMER),
      (await rendered(cancelled.name!)).m.status,
    ],
    [null, null, null, null, null, 'cancelled'],
    'no legal snapshot kept on the posted ones; the customer has no number; one is cancelled'
  );
  t.deepEqual(
    (await olderIdentityOf(fyo, UNKEPT_CUSTOMER)).documents.map((d) => d.name),
    [listed.name, listedNote.name],
    'the confirm page lists the invoice and the credit note dated from 1 Nov 2025: not the one dated 31 Oct 2025, the cancelled one or the draft'
  );
  const lackOf = async (name: string) => {
    const l = gstLack((await customerNumber(name)).r);
    return [l?.text, l?.party, l?.fixed];
  };
  t.deepEqual(
    await lackOf(listed.name!),
    [
      NO_PARTY_GST(UNKEPT_CUSTOMER) + CONFIRM_ROUTE(UNKEPT_CUSTOMER, 'invoice'),
      UNKEPT_CUSTOMER,
      false,
    ],
    'the listed invoice: today’s words, then the confirm page; not fixed'
  );
  t.deepEqual(
    await lackOf(listedNote.name!),
    [
      NO_PARTY_GST_POSTED_NOTE(UNKEPT_CUSTOMER) +
        CONFIRM_ROUTE(UNKEPT_CUSTOMER, 'credit note'),
      UNKEPT_CUSTOMER,
      false,
    ],
    'the listed credit note: today’s words, then the confirm page; not fixed'
  );
  t.deepEqual(
    [
      await lackOf(before.name!),
      await lackOf(cancelled.name!),
      await lackOf(draft.name!),
    ],
    [
      [NO_PARTY_GST(UNKEPT_CUSTOMER), UNKEPT_CUSTOMER, false],
      [NO_PARTY_GST(UNKEPT_CUSTOMER), UNKEPT_CUSTOMER, false],
      [NO_PARTY_GST_DRAFT(UNKEPT_CUSTOMER), UNKEPT_CUSTOMER, false],
    ],
    'outside the page’s reach (dated before 1 Nov 2025, cancelled) and a draft: today’s words, no confirm page'
  );
  names.unkeptListed = listed.name!;
  names.unkeptCancelled = cancelled.name!;
  names.unkeptNote = listedNote.name!;
  names.unkeptBefore = before.name!;
  names.unkeptDraft = draft.name!;
  t.end();
});

// The 4b verifier's S3-1: the confirm page's read is a hint, so its failing
// (another of the party's documents the InvoiceNow loader can't read, say)
// never stops the print: the warning keeps today's words, without the page.
test('sweep 4b (verifier S3-1): when the confirm page’s read throws, a listed invoice still prints, with the warning in today’s words and no confirm page; get_print_data too', async (t) => {
  const read = olderIdentityModule.olderIdentityOf;
  let calls = 0;
  (olderIdentityModule as Any).olderIdentityOf = async () => {
    calls++;
    throw new Error('synthetic failure (4b S3-1)');
  };
  try {
    const n = await customerNumber(names.unkeptListed);
    const l = gstLack(n.r);
    t.deepEqual(
      [n.top, n.drawn, l?.text, l?.party, l?.fixed, calls],
      [null, [], NO_PARTY_GST(UNKEPT_CUSTOMER), UNKEPT_CUSTOMER, false, 1],
      'the read was tried once and threw; the invoice prints, lacking the number in today’s words, without the confirm page; not fixed'
    );
    const data = (
      await invokeAgentTool(fyo, 'get_print_data', {
        schemaName: 'SalesInvoice',
        name: names.unkeptListed,
      })
    ).result as Any;
    const dataLack = ((data.sgTaxInvoice?.lacks ?? []) as Any[]).find(
      (x) => x.code === NO_GST_LACK
    );
    t.deepEqual(
      [
        data.sgTaxInvoice?.customerAccounting?.customerGstRegistrationNumber,
        dataLack?.text,
        calls,
      ],
      [null, NO_PARTY_GST(UNKEPT_CUSTOMER), 2],
      'get_print_data answers too: no customer number, the lack in today’s words'
    );
  } finally {
    (olderIdentityModule as Any).olderIdentityOf = read;
  }
  t.equal(
    gstLack((await customerNumber(names.unkeptListed)).r)?.text,
    NO_PARTY_GST(UNKEPT_CUSTOMER) + CONFIRM_ROUTE(UNKEPT_CUSTOMER, 'invoice'),
    'the read restored: the confirm page is named again'
  );
  t.end();
});

test('sweep 5 (the 4b verifier’s S4-4): the confirm page is named as its title writes it, Confirm older invoices’ UEN, with the curly apostrophe', async (t) => {
  const text = String(
    gstLack((await customerNumber(names.unkeptListed)).r)?.text
  );
  t.deepEqual(
    [
      text.includes('Confirm older invoices’ UEN (/invoicenow/confirm?party='),
      text.includes("invoices' UEN"),
    ],
    [true, false],
    'the curly apostrophe of the page’s title (ui en.ts invoiceNowConfirm.title), never a straight one'
  );
  t.end();
});

// The 4b verifier's S4-3: the page never lists a cancelled document or a
// till sale, so print doesn't pay for its full read there.
test('sweep 5 (the 4b verifier’s S4-3): a cancelled posted sale and a till sale never call the confirm page’s read, and keep today’s words; a listed sale still calls it once', async (t) => {
  const session = await openTillSession(fyo, {
    cashier: 'Sample Cashier',
    openingCount: [{ denomination: 50, count: 1 }],
  });
  // A till sale posted, as the listed one, before a snapshot was kept.
  const till = await savedBeforeSg4b(() =>
    invoice(
      '2025-11-06',
      [[900, 'SRCA-S']],
      { tillSession: session.session, isPOS: true },
      false,
      UNKEPT_CUSTOMER
    )
  );
  const row = (await fyo.db.get(ModelNameEnum.SalesInvoice, till.name!)) as Any;
  t.deepEqual(
    [
      !!row.submitted,
      !!row.cancelled,
      row.tillSession,
      row.partyLegalRegistrationSnapshot ?? null,
    ],
    [true, false, session.session, null],
    'the till sale: posted, not cancelled, in its session, no legal snapshot'
  );
  names.unkeptTill = till.name!;
  const read = olderIdentityModule.olderIdentityOf;
  let calls = 0;
  (olderIdentityModule as Any).olderIdentityOf = async (
    ...args: Parameters<typeof read>
  ) => {
    calls++;
    return await read(...args);
  };
  try {
    const seen: Any[] = [];
    for (const [label, name] of [
      ['cancelled', names.unkeptCancelled],
      ['till sale', till.name!],
    ]) {
      const before = calls;
      const printed = gstLack((await customerNumber(name)).r)?.text;
      const data = (
        await invokeAgentTool(fyo, 'get_print_data', {
          schemaName: 'SalesInvoice',
          name,
        })
      ).result as Any;
      const dataLack = ((data.sgTaxInvoice?.lacks ?? []) as Any[]).find(
        (x) => x.code === NO_GST_LACK
      );
      seen.push([label, printed, dataLack?.text, calls - before]);
    }
    t.deepEqual(
      seen,
      [
        [
          'cancelled',
          NO_PARTY_GST(UNKEPT_CUSTOMER),
          NO_PARTY_GST(UNKEPT_CUSTOMER),
          0,
        ],
        [
          'till sale',
          NO_PARTY_GST(UNKEPT_CUSTOMER),
          NO_PARTY_GST(UNKEPT_CUSTOMER),
          0,
        ],
      ],
      'print_document and get_print_data: today’s words, and the read never called'
    );
    const before = calls;
    t.deepEqual(
      [
        gstLack((await customerNumber(names.unkeptListed)).r)?.text,
        calls - before,
      ],
      [
        NO_PARTY_GST(UNKEPT_CUSTOMER) +
          CONFIRM_ROUTE(UNKEPT_CUSTOMER, 'invoice'),
        1,
      ],
      'the listed sale: the read called once, the page named (the counter counts)'
    );
  } finally {
    (olderIdentityModule as Any).olderIdentityOf = read;
  }
  t.end();
});

// L26: the print page words the lack from its code, so it needs to know,
// not guess from the text, whether the confirm page lists the document.
test('sweep 5 (L26): SG_TAX_INVOICE_NO_PARTY_GST_NUMBER carries confirmPage, from get_print_data and print_document alike: true for a sale or credit note the page lists, false for a posted sale it doesn’t list, a cancelled one, a till sale, a draft, and when the page’s read fails', async (t) => {
  const confirmOf = async (name: string) => {
    const data = (
      await invokeAgentTool(fyo, 'get_print_data', {
        schemaName: 'SalesInvoice',
        name,
      })
    ).result as Any;
    const dataLack = ((data.sgTaxInvoice?.lacks ?? []) as Any[]).find(
      (x) => x.code === NO_GST_LACK
    );
    const warning = gstLack((await customerNumber(name)).r);
    return [
      dataLack?.confirmPage,
      warning?.confirmPage,
      // The text names the page exactly when confirmPage is true.
      String(dataLack?.text).includes('/invoicenow/confirm?party='),
    ];
  };
  t.deepEqual(
    [
      ['listed invoice', ...(await confirmOf(names.unkeptListed))],
      ['listed credit note', ...(await confirmOf(names.unkeptNote))],
      ['dated 31 Oct 2025', ...(await confirmOf(names.unkeptBefore))],
      ['cancelled', ...(await confirmOf(names.unkeptCancelled))],
      ['till sale', ...(await confirmOf(names.unkeptTill))],
      ['draft', ...(await confirmOf(names.unkeptDraft))],
    ],
    [
      ['listed invoice', true, true, true],
      ['listed credit note', true, true, true],
      ['dated 31 Oct 2025', false, false, false],
      ['cancelled', false, false, false],
      ['till sale', false, false, false],
      ['draft', false, false, false],
    ],
    'confirmPage: true only where the page lists the document, in both answers, with the text'
  );
  const read = olderIdentityModule.olderIdentityOf;
  (olderIdentityModule as Any).olderIdentityOf = async () => {
    throw new Error('synthetic failure (sweep 5 L26)');
  };
  try {
    t.deepEqual(
      await confirmOf(names.unkeptListed),
      [false, false, false],
      'the page’s read fails: confirmPage false, the listed invoice still prints'
    );
  } finally {
    (olderIdentityModule as Any).olderIdentityOf = read;
  }
  // Only the GST number's lack has it.
  const other = (
    (await rendered(names.unkeptListed)).r.warnings as Any[]
  ).filter((w) => w.code !== NO_GST_LACK);
  t.deepEqual(
    other.filter((w) => 'confirmPage' in w).map((w) => w.code),
    [],
    'no other lack carries confirmPage'
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Print sweep 2 (B, rd2 follow-up): an SG line's discount amount is   */
/* per unit                                                            */
/* ------------------------------------------------------------------ */

test('print sweep 2 (B): an SG line’s discount given as an amount says "per unit", with the amount off each unit, in en, vi and pl; a percentage line’s is unchanged; its credit note signs it as its lines', async (t) => {
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: 'Other Income',
  });
  const doc = await invoice('2026-10-19', [
    [
      500,
      'SR',
      2,
      { setItemDiscountAmount: true, itemDiscountAmount: fyo.pesa(100) },
    ],
    [500, 'SR', 1, { itemDiscountPercent: 10 }],
    // A percentage line keeping a stale amount (rd2's case): a percentage.
    [
      400,
      'SR',
      1,
      {
        setItemDiscountAmount: false,
        itemDiscountAmount: fyo.pesa(30),
        itemDiscountPercent: 5,
      },
    ],
  ]);
  const stale = ((doc.items ?? []) as Doc[])[2];
  t.deepEqual(
    [
      Boolean(stale.setItemDiscountAmount),
      moneyToString(stale.itemDiscountAmount),
      stale.itemDiscountPercent,
    ],
    [false, '30.00', 5],
    'line 3 keeps a stale amount while its discount is 5%'
  );
  const { m, texts } = await printed(doc.name!);
  t.deepEqual(
    (m.sgTaxInvoice.lines as Any[]).map((l) => [
      l.amount,
      l.discount,
      l.discountPerUnit,
    ]),
    [
      ['800.00', '200.00', '100.00'],
      ['450.00', '50.00', null],
      ['380.00', '20.00', null],
    ],
    'the model: line 1 takes 200.00 off, 100.00 a unit; the percentage lines no amount per unit'
  );
  const said = (x: string[]) =>
    x.filter((s) => s.startsWith('Discount') && s !== 'Discount');
  t.deepEqual(
    said(texts),
    ['Discount 100.00 per unit', 'Discount 50.00', 'Discount 20.00'],
    'en: "Discount 100.00 per unit" under line 1; the percentage lines as before'
  );
  const at = texts.indexOf('Discount 100.00 per unit');
  t.deepEqual(
    texts.slice(at - 4, at),
    ['500.00', '800.00', '9%', 'SR'],
    'under line 1, whose amount excluding GST is 800.00'
  );
  const vi = await printed(doc.name!, { language: 'vi' });
  t.deepEqual(
    vi.texts.filter((s) => s.startsWith('Chiết khấu ')),
    ['Chiết khấu 100.00 mỗi đơn vị', 'Chiết khấu 50.00', 'Chiết khấu 20.00'],
    'vi: "mỗi đơn vị"'
  );
  const pl = await printed(doc.name!, { language: 'pl' });
  t.deepEqual(
    pl.texts.filter((s) => s.startsWith('Rabat ')),
    ['Rabat 100.00 za jednostkę', 'Rabat 50.00', 'Rabat 20.00'],
    'pl: "za jednostkę"'
  );

  const note = await creditNote(doc.name!, '2026-10-20');
  const cn = await printed(note.name!);
  t.deepEqual(
    [
      (cn.m.sgTaxInvoice.lines as Any[]).map((l) => [
        l.discount,
        l.discountPerUnit,
      ]),
      said(cn.texts),
    ],
    [
      [
        ['-200.00', '-100.00'],
        ['-50.00', null],
        ['-20.00', null],
      ],
      ['Discount -100.00 per unit', 'Discount -50.00', 'Discount -20.00'],
    ],
    'its credit note: the amount per unit, negative as its lines and discounts are'
  );
  t.end();
});

test('print sweep 2 (B): with the discount after tax, an SG line’s discount amount prints no line discount, as before; the total’s discount carries it', async (t) => {
  const doc = await invoice(
    '2026-10-21',
    [
      [
        500,
        'SR',
        2,
        { setItemDiscountAmount: true, itemDiscountAmount: fyo.pesa(100) },
      ],
    ],
    { discountAfterTax: true }
  );
  const { m, texts } = await printed(doc.name!);
  t.deepEqual(
    [
      m.sgTaxInvoice.lines[0].discount,
      m.sgTaxInvoice.lines[0].discountPerUnit,
      texts.filter((s) => s.startsWith('Discount ')),
    ],
    [null, null, []],
    'no line discount, so nothing per unit'
  );
  t.end();
});

test('SG6b-2 3: the one check (sgSimplifiedCheck) agrees with print_document on every simplified print in this file, printed or refused', async (t) => {
  const seen = new Set<string>();
  for (const a of asked) {
    if (a.refused) {
      const details = { ...((a.refused.details ?? {}) as Any) };
      const printCode = details.printCode as string;
      delete details.field;
      delete details.issues;
      delete details.printCode;
      seen.add(printCode);
      t.deepEqual(
        a.check,
        { allowed: false, printCode, message: a.refused.message, details },
        `${a.what}: refused ${printCode}; the check says so, in the same words, with the same details`
      );
    } else {
      t.deepEqual(
        a.check,
        { allowed: true },
        `${a.what}: printed simplified; the check allows it`
      );
    }
  }
  t.deepEqual(
    [...seen].sort(),
    [
      'SG_SIMPLIFIED_NOT_ALLOWED',
      'SG_SIMPLIFIED_NOT_STANDARD_RATED',
      'SG_SIMPLIFIED_OVER_LIMIT',
      'SG_SIMPLIFIED_UNCODED_LINES',
    ],
    'every refusal among them'
  );
  t.ok(
    asked.filter((a) => a.refused).length >= 14 &&
      asked.filter((a) => !a.refused).length >= 6,
    `${asked.filter((a) => a.refused).length} refused and ${
      asked.filter((a) => !a.refused).length
    } printed, compared`
  );
  t.end();
});

/* ------------------------------------------------------------------ */
/* Issue 120 (Q4 sweep): a sale whose discount never posted            */
/* ------------------------------------------------------------------ */

const Q4_SR = 'Sample Q4 Bagel (synthetic)';
const Q4_ZR = 'Sample Q4 Scone (synthetic)';
const Q4_CASHIER = 'Sample Cashier';
const q4: Record<string, string> = {};

/** Discounting on or off, as the owner switches it in Settings. */
const discounting = (on: boolean) =>
  write('update_accounting_settings', { enableDiscounting: on });

/**
 * What the tax invoice reads: each line's amount excluding GST and its
 * discount, the GST rows, the totals (excluding GST, including GST,
 * payable), the discount row and the GST-before-discount lack; on paper,
 * each "GST x% on …" row with its figure, the total including GST, and any
 * discount drawn.
 */
async function q4Read(name: string) {
  const { r, m, texts } = await printed(name);
  const sg = m.sgTaxInvoice;
  return {
    lines: (sg.lines as Any[]).map((l) => [l.amount, l.discount]),
    gst: sg.gst,
    totals: [
      sg.totals.excludingGst,
      sg.totals.includingGst,
      sg.totals.amountPayable,
    ],
    discount: sg.discount,
    lacks: codes(r).filter(
      (c: string) => c === 'SG_TAX_INVOICE_GST_BEFORE_DISCOUNT'
    ),
    paper: texts
      .filter((x) => /^GST \d+% on /u.test(x))
      .map((x) => [x, after(texts, x)]),
    included: after(texts, 'Total including GST (SGD)'),
    discounts: texts.filter((x) => x.startsWith('Discount')),
  };
}

/** 2 × 100.00 on SR and 2 × 100.00 on ZR, at full price. */
const Q4_FULL = {
  lines: [
    ['200.00', null],
    ['200.00', null],
  ],
  gst: [{ rate: 9, base: '200.00', amount: '18.00' }],
  totals: ['400.00', '418.00', null],
  discount: null,
  lacks: [],
  paper: [['GST 9% on 200.00', '18.00']],
  included: '418.00',
  discounts: [],
};

test('T1 (issue 120, Q4 sweep): a till sale with a 10% line discount entered while discounting is off posts at full price and prints at it, the setting off or on: 200.00 a line, no discount, GST 9% on 200.00 = 18.00, 418.00; saved, before it posts, it prints the same', async (t) => {
  // Mutations caught: a posted invoice read with discounting always on
  // (180.00 a line, 20.00 off each, GST 9% on 180.00, 378.00 and 418.00
  // payable); a draft read by today's setting, not as it will post (the
  // saved sale, switched on).
  for (const [name, tax] of [
    [Q4_SR, 'SR'],
    [Q4_ZR, 'ZR'],
  ])
    await write('create_item', {
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales Income',
      expenseAccount: 'Legal and Professional Fees',
      tax,
    });
  const [cash] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Cash', isGroup: false },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string }[];
  await (
    await fyo.doc.getDoc('PaymentMethod', 'Cash')
  ).setAndSync('account', cash.name);
  // The till's session still open from sweep 5's test, or a new one.
  const [open] = await unpostedSessionsOf(fyo, null);
  q4.session =
    open?.name ??
    (await openTillSession(fyo, { cashier: Q4_CASHIER, openingCount: [] }))
      .session;

  await discounting(false);
  const body = {
    customer: CUSTOMER,
    soldAt: '2026-11-20',
    lines: [Q4_SR, Q4_ZR].map((item) => ({
      item,
      quantity: 2,
      rate: '100',
      discountPercent: 10,
    })),
  };
  const { priced } = (await priceSale(fyo, q4.session, body)) as Any;
  q4.sale = (
    (await recordSale(fyo, q4.session, {
      ...body,
      idempotencyKey: k('sale'),
      draftedBy: Q4_CASHIER,
      payments: [{ method: 'Cash', amount: priced.grandTotal }],
    })) as Any
  ).sale.invoice as string;
  const sold = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    q4.sale
  )) as Invoice;
  t.deepEqual(
    [
      ((sold.items ?? []) as Doc[]).map((i) => i.itemDiscountPercent),
      moneyToString(sold.grandTotal),
    ],
    [[10, 10], '418.00'],
    'the till took the 10% on each line; the sale is 418.00, at full price'
  );

  await discounting(true);
  t.deepEqual(
    await q4Read(q4.sale),
    Q4_FULL,
    'saved, not yet posted, read with discounting switched on: as it will post'
  );
  await discounting(false);
  await sold.submit();
  const gst = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['credit'],
    filters: {
      referenceType: ModelNameEnum.SalesInvoice,
      referenceName: q4.sale,
      account: 'GST-Output',
      reverted: false,
    },
  })) as { credit: unknown }[];
  t.deepEqual(
    gst.map((g) => moneyToString(fyo.pesa(String(g.credit)))),
    ['18.00'],
    'posted: GST-Output 18.00, on 200.00'
  );
  for (const on of [false, true]) {
    await discounting(on);
    t.deepEqual(
      await q4Read(q4.sale),
      Q4_FULL,
      `posted, read with discounting ${
        on ? 'switched on' : 'off'
      }: 200.00 a line, no discount, GST 9% on 200.00 = 18.00, 418.00`
    );
  }
  t.end();
});

test('T2 (issue 120, Q4 sweep): a sale drafted with a 10% line discount while discounting is on, posted after it is switched off, prints at what it posted, the setting off or on; after tax, no discount after tax and no GST-before-discount lack', async (t) => {
  // Mutations caught: discounting always on (before tax 180.00 a line;
  // after tax a 41.80 discount after tax with
  // SG_TAX_INVOICE_GST_BEFORE_DISCOUNT); a posted invoice read by today's
  // setting, as the receipt reads it (the same, switched on).
  await discounting(true);
  const drafted: Invoice[] = [];
  for (const afterTax of [false, true])
    drafted.push(
      await invoice(
        '2026-11-23',
        [
          [100, 'SR', 2, { itemDiscountPercent: 10 }],
          [100, 'ZR', 2, { itemDiscountPercent: 10 }],
        ],
        { discountAfterTax: afterTax },
        true
      )
    );
  await discounting(false);
  for (const doc of drafted) await doc.submit();
  t.deepEqual(
    drafted.map((d) => moneyToString(d.grandTotal)),
    ['418.00', '418.00'],
    'both posted at full price'
  );
  for (const on of [false, true]) {
    await discounting(on);
    for (const [i, doc] of drafted.entries())
      t.deepEqual(
        await q4Read(doc.name!),
        Q4_FULL,
        `${i ? 'after tax' : 'before tax'}, read with discounting ${
          on ? 'switched on' : 'off'
        }: 200.00 a line, GST 9% on 200.00 = 18.00, 418.00, no discount and no lack`
      );
  }
  t.end();
});

test('T3 (issue 120, Q4 sweep): T1’s refund, a draft read with discounting switched on, prints as it will post, as its sale posted: −200.00 a line, GST on −200.00, −418.00', async (t) => {
  // Mutation caught: a draft read by today's setting instead of the shared
  // reading (−180.00 a line, 20.00 off each).
  await discounting(false);
  const refund = (
    (await recordReturn(fyo, q4.session, {
      idempotencyKey: k('return'),
      draftedBy: Q4_CASHIER,
      returnAgainst: q4.sale,
      lines: [Q4_SR, Q4_ZR].map((item) => ({ item, quantity: 2 })),
    })) as Any
  ).sale.invoice as string;
  await discounting(true);
  const read = await q4Read(refund);
  t.deepEqual(
    [read.lines, read.gst, read.totals, read.discounts],
    [
      [
        ['-200.00', null],
        ['-200.00', null],
      ],
      [{ rate: 9, base: '-200.00', amount: '-18.00' }],
      ['-400.00', '-418.00', null],
      [],
    ],
    'the draft refund: −200.00 a line, no discount, GST 9% on −200.00 = −18.00, −418.00'
  );
  t.end();
});

test('T4 (issue 120, Q4 sweep): two rates on a sale drafted with its discounts while discounting is on and posted after it is switched off: GST 9% on 200.00 = 18.00 and 8% on 200.00 = 16.00, the stored 34.00', async (t) => {
  // Mutation caught: discounting always on (9% on 180.00 = 19.60 and 8% on
  // 180.00 = 14.40).
  await discounting(true);
  const doc = await invoice(
    '2026-11-24',
    [
      [100, 'SR', 2, { itemDiscountPercent: 10 }],
      [100, OWN_EIGHT, 2, { itemDiscountPercent: 10 }],
      [100, 'ZR', 2],
    ],
    {},
    true
  );
  await discounting(false);
  await doc.submit();
  for (const on of [false, true]) {
    await discounting(on);
    const read = await q4Read(doc.name!);
    t.deepEqual(
      [read.lines, read.gst, read.paper, read.included],
      [
        [
          ['200.00', null],
          ['200.00', null],
          ['200.00', null],
        ],
        [
          { rate: 9, base: '200.00', amount: '18.00' },
          { rate: 8, base: '200.00', amount: '16.00' },
        ],
        [
          ['GST 9% on 200.00', '18.00'],
          ['GST 8% on 200.00', '16.00'],
        ],
        '634.00',
      ],
      `read with discounting ${
        on ? 'switched on' : 'off'
      }: each rate on 200.00, 18.00 and 16.00, 634.00`
    );
  }
  await discounting(true);
  t.end();
});

const Q4_CLUB = 'Sample Q4 Club (synthetic)';
const Q4_MEMBER = 'Sample Q4 Member (synthetic)';

/** The F5's boxes 1, 2, 4 and 6 for `period`, as entered. */
async function q4Boxes(period: string) {
  const r = (await invokeAgentTool(fyo, 'get_gst_f5_return', { period }))
    .result as Any;
  const box = (n: number) =>
    (r.boxes as Any[]).find((b) => b.box === n)?.toEnter as string;
  return [box(1), box(2), box(4), box(6)];
}

test('T5 (issue 120, Q4 sweep; issue 176): a sale posted with its 10% line discounts and 100 loyalty points still reads as it posted after the program’s point value changes, the setting off or on: 180.00 a line, GST 9% on 180.00 = 16.20, and Boxes 1 and 2 at 180', async (t) => {
  // Mutations caught: where the stored totals can't tell, read with
  // discounting off, or by today's setting (switched off): 200.00 a line,
  // GST 9% on 200.00 = 16.20, Boxes 1 and 2 at 200.
  await write('create_loyalty_program', {
    name: Q4_CLUB,
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.1,
    expiryDays: 365,
    expenseAccount: 'General Expenses',
  });
  await write('create_party', { name: Q4_MEMBER, role: 'Customer' });
  await write('set_customer_loyalty_program', {
    party: Q4_MEMBER,
    program: Q4_CLUB,
  });
  await discounting(true);
  await invoice('2026-07-10', [[100, 'SR', 10]], {}, false, Q4_MEMBER);
  const sale = await invoice(
    '2026-08-12',
    [
      [100, 'SR', 2, { itemDiscountPercent: 10 }],
      [100, 'ZR', 2, { itemDiscountPercent: 10 }],
    ],
    { redeemLoyaltyPoints: true, loyaltyPoints: 100 },
    false,
    Q4_MEMBER
  );
  t.equal(
    moneyToString(sale.grandTotal),
    '366.20',
    'posted with its discounts: 360.00 + 16.20, less 10.00 of points'
  );
  // As the desktop's form allows: the point value changed after posting.
  await (
    await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, Q4_CLUB)
  ).setAndSync({ conversionFactor: 0.2 } as DocValueMap);
  const fresh = (await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, sale.name!, {
    skipDocumentCache: true,
  } as Any)) as Invoice;
  t.equal(
    await fresh.postedWithDiscountingFromTotals(),
    true,
    'with the value of its points kept (issue 176), its stored totals tell: on'
  );
  try {
    for (const on of [false, true]) {
      await discounting(on);
      const read = await q4Read(sale.name!);
      t.deepEqual(
        [read.lines, read.gst, read.totals, read.paper, read.discounts],
        [
          [
            ['180.00', '20.00'],
            ['180.00', '20.00'],
          ],
          [{ rate: 9, base: '180.00', amount: '16.20' }],
          ['360.00', '376.20', '366.20'],
          [['GST 9% on 180.00', '16.20']],
          ['Discount 20.00', 'Discount 20.00'],
        ],
        `read with discounting ${
          on ? 'switched on' : 'off'
        }: as it posted, 180.00 a line, 20.00 off each, GST 9% on 180.00 = 16.20, 366.20 payable`
      );
      t.deepEqual(
        await q4Boxes('2026-08'),
        ['180', '180', '360', '16.20'],
        `the F5 for August 2026, discounting ${
          on ? 'switched on' : 'off'
        }: Boxes 1 and 2 at 180, Box 4 at 360, Box 6 at 16.20`
      );
    }
  } finally {
    await discounting(true);
  }
  t.end();
});

test('T6 (issue 120, Q4 sweep): a sale saved as a draft under one setting and read under the other reads as it will post: saved on and read off, 200.00 a line with no discount; saved off and read on, 180.00 a line with 20.00 off', async (t) => {
  // Mutation caught: a draft read by its own stored totals, as a posted
  // invoice is (saved on and read off, 180.00 a line; saved off and read
  // on, 200.00). Its GST and totals were worked out when it was saved and
  // aren't worked out again until it is saved or posted (a models
  // follow-up of issue 120), so only the lines, their discounts and the
  // GST row's base are pinned.
  const lines: Line[] = [
    [100, 'SR', 2, { itemDiscountPercent: 10 }],
    [100, 'ZR', 2, { itemDiscountPercent: 10 }],
  ];
  try {
    for (const [savedOn, date] of [
      [true, '2026-04-20'],
      [false, '2026-04-21'],
    ] as [boolean, string][]) {
      await discounting(savedOn);
      const draft = await invoice(date, lines, {}, true);
      await discounting(!savedOn);
      const read = await q4Read(draft.name!);
      t.deepEqual(
        [
          read.lines,
          read.discounts,
          (read.gst as Any[]).map((g) => [g.rate, g.base]),
        ],
        savedOn
          ? [
              [
                ['200.00', null],
                ['200.00', null],
              ],
              [],
              [[9, '200.00']],
            ]
          : [
              [
                ['180.00', '20.00'],
                ['180.00', '20.00'],
              ],
              ['Discount 20.00', 'Discount 20.00'],
              [[9, '180.00']],
            ],
        savedOn
          ? 'saved with discounting on, read with it off: 200.00 a line, no discount, GST 9% on 200.00, as it will post'
          : 'saved with discounting off, read with it switched on: 180.00 a line, 20.00 off each, GST 9% on 180.00, as it will post'
      );
    }
  } finally {
    await discounting(true);
  }
  t.end();
});

test('T7 (issue 120, Q4 sweep): an SRCA-S sale of 2 × 5,500.00 drafted with 10% off while discounting is on and posted after it is switched off (11,000.00 posted): a credit note of one unit, draft or posted, warns that 5,500.00 is left, the setting off or on; its twin posted with the discount (9,900.00) never warns', async (t) => {
  // Mutation caught: the customer-accounting value read by today's setting
  // (read off, the twin's credit note warns; switched on, this one's
  // doesn't).
  const lines: Line[] = [[5500, 'SRCA-S', 2, { itemDiscountPercent: 10 }]];
  try {
    await discounting(true);
    const twin = await invoice('2026-11-26', lines, {}, false, CA_CUSTOMER);
    const sale = await invoice('2026-11-26', lines, {}, true, CA_CUSTOMER);
    await discounting(false);
    await submitAsBeforeGstn(sale);
    t.deepEqual(
      [twin, sale].map((d) => moneyToString(d.grandTotal)),
      ['9900.00', '11000.00'],
      'the twin posted with its discount, 9,900.00; the sale at full price, 11,000.00'
    );
    const notes = [
      await srcaCredit(twin.name!, '2026-11-27', 1, true),
      await srcaCredit(sale.name!, '2026-11-27', 1, true),
    ];
    for (const posted of [false, true]) {
      if (posted) for (const note of notes) await note.submit();
      for (const on of [false, true]) {
        await discounting(on);
        const warned = [];
        for (const note of notes)
          warned.push(warningText((await printed(note.name!)).r, BELOW_CODE));
        t.deepEqual(
          warned,
          [null, BELOW(sale.name!, '5,500.00')],
          `the credit notes ${
            posted ? 'posted' : 'as drafts'
          }, read with discounting ${
            on ? 'switched on' : 'off'
          }: this one warns that 5,500.00 is left; the twin’s doesn’t`
        );
      }
      await discounting(false);
    }
  } finally {
    await discounting(true);
  }
  t.end();
});

test('close the Singapore company', async (t) => {
  await fyo.close();
  t.end();
});

/* ------------------------------------------------------------------ */
/* Other countries: as master 043860e8 prints them                     */
/* ------------------------------------------------------------------ */

const vnFyo = getTestFyo();
setupVnTestFyo(vnFyo, __filename, { fiscalYear: 2026, subAccounts: false });
const usFyo = getTestFyo();

/** The model as JSON, its hash, and the PDF's text. */
async function snapshot(on: Fyo, name: string) {
  const m = await printModel(on, 'SalesInvoice', name);
  const texts = (await getPdfEngine().render(m, { fontDirs: [] })).texts;
  const json = JSON.stringify(m);
  return {
    m,
    texts,
    hash: createHash('sha256').update(json).digest('hex'),
  };
}

const vnParty = 'Công ty Thử Nghiệm Mẫu (synthetic)';
const usParty = 'Sample Buyer LLC (synthetic)';
const usEurParty = 'Sample Käufer GmbH (synthetic)';
const US_ITEM = 'Sample Service (synthetic)';
const US_DISCOUNTS = 'Sales Discounts (synthetic)';

/** A posted United States invoice: [rate, quantity, the line's other fields]. */
async function usInvoice(
  party: string,
  date: string,
  lines: [number, number, Record<string, unknown>?][],
  fields: Record<string, unknown> = {}
): Promise<Invoice> {
  const doc = usFyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party,
    date: parseCalendarDate(date),
    items: lines.map(([rate, quantity, more]) => ({
      item: US_ITEM,
      rate: usFyo.pesa(rate),
      quantity,
      ...more,
    })),
  } as DocValueMap) as Invoice;
  for (const [field, value] of Object.entries(fields))
    await doc.set(field, value as never);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

async function otherInvoice(
  on: Fyo,
  party: string,
  item: string,
  date: string,
  tax: string | null
) {
  const doc = on.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party,
    date: parseCalendarDate(date),
    items: [
      { item, rate: on.pesa(1250), quantity: 3, ...(tax ? { tax } : {}) },
    ],
  } as DocValueMap);
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc.name!;
}

test('other countries: a Vietnamese and a United States print, as on master', async (t) => {
  // Vietnam.
  await write('create_party', { name: vnParty, role: 'Customer' }, vnFyo);
  const party = await vnFyo.doc.getDoc('Party', vnParty);
  await party.setAndSync({ defaultAccount: accountName('131') });
  await write(
    'set_party_contact',
    {
      party: vnParty,
      address: {
        addressLine1: 'Số 1 Đường Mẫu',
        city: 'Phường Mẫu',
        state: 'Hồ Chí Minh',
        postalCode: '700000',
        country: 'Vietnam',
      },
    },
    vnFyo
  );
  await write(
    'create_item',
    {
      name: 'Dịch vụ mẫu (synthetic)',
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: accountName('5113'),
      expenseAccount: accountName('6422'),
      tax: null,
    },
    vnFyo
  );
  const vn = await snapshot(
    vnFyo,
    await otherInvoice(
      vnFyo,
      vnParty,
      'Dịch vụ mẫu (synthetic)',
      '2026-03-02',
      'VAT-10-OUT'
    )
  );
  // United States.
  const options = await resolveSetupWizardOptions(usFyo, {
    country: 'United States',
    companyName: 'Sample Corp (synthetic)',
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, usFyo);
  await write('create_party', { name: usParty, role: 'Customer' }, usFyo);
  await write(
    'create_item',
    {
      name: 'Sample Service (synthetic)',
      for: 'Sales',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
    },
    usFyo
  );
  const us = await snapshot(
    usFyo,
    await otherInvoice(
      usFyo,
      usParty,
      'Sample Service (synthetic)',
      '2026-03-02',
      null
    )
  );
  names.vnInvoice = vn.m.name;
  names.usInvoice = us.m.name;

  // More United States prints (the verifier's S4-3): a line discount, an
  // invoice in EUR (one line discounted) and its credit note.
  await write(
    'create_account',
    { name: US_DISCOUNTS, parentAccount: 'Indirect Income', isGroup: false },
    usFyo
  );
  await write(
    'update_accounting_settings',
    { enableDiscounting: true, discountAccount: US_DISCOUNTS },
    usFyo
  );
  await write(
    'create_party',
    { name: usEurParty, role: 'Customer', currency: 'EUR' },
    usFyo
  );
  const discounted = await usInvoice(
    usParty,
    '2026-03-03',
    [
      [
        400,
        2,
        { setItemDiscountAmount: true, itemDiscountAmount: usFyo.pesa(120) },
      ],
      [99.99, 1, { itemDiscountPercent: 10 }],
    ],
    { setDiscountAmount: true, discountAmount: usFyo.pesa(50) }
  );
  const foreign = await usInvoice(
    usEurParty,
    '2026-03-04',
    [
      [333.33, 3],
      [
        12.5,
        4,
        { setItemDiscountAmount: true, itemDiscountAmount: usFyo.pesa(5) },
      ],
    ],
    { exchangeRate: 1.0825 }
  );
  const original = (await usFyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    foreign.name!
  )) as Invoice;
  const note = withReturnReason(await original.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate('2026-03-05'));
  await (note.items as Doc[])[0].set('quantity', -1);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  // task rsn: a new note states its reason, which prints. Cleared here, it
  // is a note stored before the reason was asked for: printed as on master.
  await usFyo.db.update(ModelNameEnum.SalesInvoice, {
    name: note.name!,
    returnReason: null,
  });
  usFyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, note.name!);
  const more = {
    discount: await snapshot(usFyo, discounted.name!),
    foreign: await snapshot(usFyo, foreign.name!),
    credit: await snapshot(usFyo, note.name!),
  };
  if (process.env.SG6_DUMP)
    // eslint-disable-next-line no-console
    console.log(
      `SG6_DUMP ${JSON.stringify({
        vn: { hash: vn.hash, texts: vn.texts, m: vn.m },
        us: { hash: us.hash, texts: us.texts, m: us.m },
        more: Object.fromEntries(
          Object.entries(more).map(([k, v]) => [
            k,
            { hash: v.hash, texts: v.texts },
          ])
        ),
      })}`
    );
  t.notOk('sgTaxInvoice' in vn.m, 'Vietnam: no sgTaxInvoice key');
  t.notOk('sgTaxInvoice' in us.m, 'United States: no sgTaxInvoice key');
  t.deepEqual(vn.texts, VN_TEXTS, 'Vietnam: the PDF text as on master');
  t.deepEqual(us.texts, US_TEXTS, 'United States: the PDF text as on master');
  t.equal(vn.hash, VN_MODEL_SHA256, 'Vietnam: the model as on master');
  t.equal(us.hash, US_MODEL_SHA256, 'United States: the model as on master');
  t.deepEqual(
    [
      more.discount.m.lines.map((l: PrintLine) => l.discount),
      more.discount.m.totals?.discount,
    ],
    [['120.00', null], '300.00'],
    'a line discount of 120.00 a unit, and every discount posted: 240.00 + 10.00 (10% of 99.99) + 50.00 (task pr1; master printed 50.00)'
  );
  t.equal(
    more.discount.m.lines[1].discountPercent,
    10,
    'and its percentage line says so'
  );
  t.deepEqual(
    more.foreign.m.lines.map((l: PrintLine) => l.discount),
    [null, '5.00'],
    'the EUR invoice’s line discount'
  );
  t.deepEqual(
    [more.foreign.m.currency, more.foreign.m.exchangeRate],
    ['EUR', 1.0825],
    'in EUR at its rate'
  );
  t.deepEqual(
    [more.credit.m.title, more.credit.m.returnAgainst],
    ['Credit Note', foreign.name],
    'its credit note'
  );
  for (const [k, v] of Object.entries(more)) {
    t.notOk('sgTaxInvoice' in v.m, `${k}: no sgTaxInvoice key`);
    t.deepEqual(
      v.texts,
      MORE_US[k].texts,
      `${k}: the PDF text as on master, plus its whole discount (task pr1)`
    );
    // Task pr1: only the discount changed. With the line's percentage out and
    // master's Discount row back, the model is master's, byte for byte.
    const before = {
      ...v.m,
      lines: v.m.lines.map(({ discountPercent: _, ...line }) => line),
      totals: { ...v.m.totals, discount: k === 'discount' ? '50.00' : null },
    };
    t.equal(
      createHash('sha256').update(JSON.stringify(before)).digest('hex'),
      MORE_US[k].hash,
      `${k}: the model as on master, its discount aside`
    );
  }
  t.end();
});

test('SG9a part 2 (A): set_party_gst_registration_number is refused outside Singapore, saying it is Singapore’s; nothing saved or recorded', async (t) => {
  const party = 'Sample Vietnamese Buyer (synthetic)';
  await write('create_party', { name: party, role: 'Customer' }, vnFyo);
  const err = await toolRefusal(
    SET_GST,
    { party, gstRegistrationNumber: 'M21234567K' },
    vnFyo
  );
  t.deepEqual(
    [
      err.code,
      err.details?.field,
      err.message,
      await taxIdOf(party, vnFyo),
      (await gstAudits(party, vnFyo)).length,
    ],
    [
      'BUSINESS_RULE_VIOLATION',
      'party',
      "party: set_party_gst_registration_number is Singapore's: it sets a party's GST registration number for a company in Singapore. (India's party GSTIN is set_party_gst.)",
      null,
      0,
    ],
    'Vietnam: refused on party, the tool named as Singapore’s; the party unchanged, no record'
  );
  t.end();
});

test('SG6b-2: another country offers no simplified print: no simplifiedTaxInvoice in the view, and the check refuses as print_document does', async (t) => {
  const countries: [Fyo, string, string][] = [
    [vnFyo, names.vnInvoice, 'Vietnam'],
    [usFyo, names.usInvoice, 'United States'],
  ];
  for (const [on, name, country] of countries) {
    const d = await docView(name, 'SalesInvoice', on);
    const err = await refusal(name, { simplified: true }, 'SalesInvoice', on);
    const message = `A simplified tax invoice is Singapore's, and this company isn't set up as a Singapore company (its country is ${country}). Print it without simplified.`;
    t.deepEqual(
      [
        'simplifiedTaxInvoice' in d,
        err.details?.printCode,
        err.message,
        asked[asked.length - 1].check,
      ],
      [
        false,
        'SG_SIMPLIFIED_NOT_ALLOWED',
        message,
        {
          allowed: false,
          printCode: 'SG_SIMPLIFIED_NOT_ALLOWED',
          message,
          details: { reason: 'not_sg_tax_invoice' },
        },
      ],
      `${country}: no key in the view; print_document refuses simplified, and the check says the same`
    );
  }
  t.end();
});

test('close the other companies', async (t) => {
  await vnFyo.close();
  await usFyo.close();
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});

/**
 * Captured on master 043860e8: this file's "other countries" test run there
 * with SG6_DUMP=1 (the print code at 043860e8, these same documents). The
 * model's hash is of its JSON.
 */
const VN_TEXTS: string[] = [
  'Hóa đơn bán hàng',
  'SINV-1001',
  'Ngày: 2026-03-02',
  'Trạng thái: Đã ghi sổ',
  'Tiền tệ: VND',
  'Đơn vị',
  'Công ty TNHH Mẫu Thử',
  'Email: test@testmyfantasy.com',
  'Khách hàng',
  'Công ty Thử Nghiệm Mẫu (synthetic)',
  'Số 1 Đường Mẫu',
  'Phường Mẫu',
  'Hồ Chí Minh 700000',
  'Vietnam',
  'Hàng hóa, dịch vụ',
  'SL',
  'Đơn giá',
  'Thành tiền',
  'Thuế',
  'Dịch vụ mẫu (synthetic)',
  '3 Unit',
  '1.250',
  '3.750',
  'VAT-10-OUT',
  'Cộng tiền hàng',
  '3.750',
  '33311 - Thuế GTGT đầu ra 10%',
  '375',
  'Tổng cộng (VND)',
  '4.125',
  'Còn lại',
  '4.125',
];
const US_TEXTS: string[] = [
  'Sales Invoice',
  'SINV-1001',
  'Date: 2026-03-02',
  'Status: Posted',
  'Currency: USD',
  'From',
  'Sample Corp (synthetic)',
  'Email: books@example.com',
  'Bill to',
  'Sample Buyer LLC (synthetic)',
  'Item',
  'Qty',
  'Rate',
  'Amount',
  'Tax',
  'Sample Service (synthetic)',
  '3 Unit',
  '1,250.00',
  '3,750.00',
  'Net total',
  '3,750.00',
  'Grand total (USD)',
  '3,750.00',
  'Outstanding',
  '3,750.00',
];
const VN_MODEL_SHA256 =
  '5e860386176cb5687830287ac98d7754945ce637c4d93959c38b987cef965eab';
const US_MODEL_SHA256 =
  'cd2134f18a162850002befc9b32fd03db198c43e8a3a6a14c1783ca786f79499';

/**
 * Captured on master 043860e8 as above (the verifier's S4-3): the United
 * States invoice with a line discount, the one in EUR and its credit note.
 * Task pw1: the EUR invoice and its credit note now label their outstanding
 * in the company's USD ("Outstanding (USD)", set apart from the EUR totals),
 * and their models carry totals.outstandingCurrency; nothing else moved.
 */
const MORE_US: Record<string, { texts: string[]; hash: string }> = {
  discount: {
    texts: [
      'Sales Invoice',
      'SINV-1002',
      'Date: 2026-03-03',
      'Status: Posted',
      'Currency: USD',
      'From',
      'Sample Corp (synthetic)',
      'Email: books@example.com',
      'Bill to',
      'Sample Buyer LLC (synthetic)',
      'Item',
      'Qty',
      'Rate',
      'Amount',
      'Tax',
      'Sample Service (synthetic)',
      '2 Unit',
      '400.00',
      '800.00',
      // task rd2 (#133): a non-SG line's amount discount prints per unit.
      'Discount 120.00 per unit',
      'Sample Service (synthetic)',
      '1 Unit',
      '99.99',
      '99.99',
      'Discount 10%',
      'Net total',
      '899.99',
      'Discount',
      '300.00',
      'Grand total (USD)',
      '599.99',
      'Outstanding',
      '599.99',
    ],
    hash: '8e058ae008245ae325b237b1f53fd2df539e01149ec55ae1cacdd1464d5c9f5a',
  },
  foreign: {
    texts: [
      'Sales Invoice',
      'SINV-1003',
      'Date: 2026-03-04',
      'Status: Posted',
      'Currency: EUR (rate 1.0825)',
      'From',
      'Sample Corp (synthetic)',
      'Email: books@example.com',
      'Bill to',
      'Sample Käufer GmbH (synthetic)',
      'Item',
      'Qty',
      'Rate',
      'Amount',
      'Tax',
      'Sample Service (synthetic)',
      '3 Unit',
      '333.33',
      '999.99',
      'Sample Service (synthetic)',
      '4 Unit',
      '12.50',
      '50.00',
      // task rd2 (#133): a non-SG line's amount discount prints per unit.
      'Discount 5.00 per unit',
      'Net total',
      '1,049.99',
      'Discount',
      '20.00',
      'Grand total (EUR)',
      '1,029.99',
      'Outstanding (USD)',
      '721.66',
    ],
    hash: '64138b1438d3e9c7335aa4eed9eef3e87035eb5baf76a7134bebc07895452557',
  },
  credit: {
    texts: [
      'Credit Note',
      'SINV-1004',
      'Date: 2026-03-05',
      'Status: Posted',
      'Currency: EUR (rate 1.0825)',
      'Returns: SINV-1003',
      'From',
      'Sample Corp (synthetic)',
      'Email: books@example.com',
      'Bill to',
      'Sample Käufer GmbH (synthetic)',
      'Item',
      'Qty',
      'Rate',
      'Amount',
      'Tax',
      'Sample Service (synthetic)',
      '-1 Unit',
      '333.33',
      '-333.33',
      'Sample Service (synthetic)',
      '-4 Unit',
      '12.50',
      '-50.00',
      // task rd2 (#133): a non-SG line's amount discount prints per unit.
      'Discount 5.00 per unit',
      'Net total',
      '-383.33',
      'Discount',
      '20.00',
      'Grand total (EUR)',
      '-363.33',
      'Outstanding (USD)',
      '0.00',
    ],
    hash: 'ffd77c3966748d940fbe3f44c2f7092e71c04594a1cadd13d15560b0acf7a928',
  },
};
