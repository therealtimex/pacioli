/**
 * Issue 120 (Product/UX's option A): a Singapore tax invoice's subtotals by
 * type of supply when types mix and there is a discount before GST
 * (agent-tools/print/sgTaxInvoice.ts `kindsOf`, pdfEngine.ts `sgTotals`).
 *
 * Before, "Standard-rated supplies" and the other types were the lines' full
 * amounts with the discount shown once under them, so the paper said 200.00
 * standard-rated beside "GST 9% on 180.00". Now each type is less its share
 * of the discount, and the paper reads:
 *
 *   Total before discount              400.00
 *   Discount                            40.00
 *   Standard-rated supplies   180.00
 *   Zero-rated supplies       180.00
 *   Total excluding GST                360.00
 *   GST 9% on 180.00                    16.20
 *   Total including GST (SGD)          376.20
 *
 * the type rows 60 pt to the left, so the amount column adds straight down.
 *
 * IRAS asks a tax invoice for "A breakdown of exempt, zero-rated or other
 * supplies, stating separately the gross total amount payable in respect of
 * each type of supply" (GST: General Guide for Businesses, 17th ed.,
 * §7.1.4(k)). It doesn't say how a discount on the whole invoice is split
 * between types: that is Pacioli's reading, a preview.
 *
 * Each type is checked against the F5's base for its code and InvoiceNow's
 * TaxableAmount, read from the same posted document (each has a month of its
 * own, so the F5 is that document's). Every figure is worked out by hand in
 * the comments. Names and numbers are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo, withReturnReason } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { invokeAgentTool } from '../invoke';
import { WHOLE } from '../decimal';
import { getPdfEngine } from '../print/pdfEngine';
import { pinnedInputsOf } from '../sgInvoiceNow/binding';
import { invoiceNowDocumentOf } from '../sgInvoiceNow/document';
import { invoiceNowSalesFile } from '../sgInvoiceNow/mapper';
import { sgIsRounding, sgRoundingLimit } from '../tools/sgGstF5';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo();
const who = {
  agentId: 'sg-kinds-120',
  reason: 'issue 120 subtotals by type test (synthetic)',
};
let seq = 0;
const k = (s: string) => `sg-kinds-120-${s}-${++seq}`;

const COMPANY = 'Sample Mixed Supplies Pte. Ltd. (synthetic)';
const CUSTOMER = 'Sample Mixed Buyer Pte. Ltd. (synthetic)';
const USD_CUSTOMER = 'Sample Mixed Overseas Inc. (synthetic)';
const JPY_CUSTOMER = 'Sample Mixed Overseas KK (synthetic)';
const MEMBER = 'Sample Mixed Member (synthetic)';
const CLUB = 'Sample Mixed Club (synthetic)';
const ITEM = 'Sample Mixed Service (synthetic)';
/** Made-up numbers in the shapes of a GST number, a UEN and a Peppol ID. */
const GST_NO = 'M91234567X';
const UEN = '202612345A';
const PEPPOL = '0195:SGUEN202612345A';
const BUYER_GST_NO = 'M81234567Y';
const BUYER_UEN = '202698765B';
/** The discount account, as the other sg specs set it. */
const DISCOUNT = 'Other Income';

async function write(tool: string, input: Record<string, unknown>) {
  return (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: k(tool),
      ...who,
      ...input,
    })
  ).result as Any;
}

/** A line: [rate, code, quantity, itemDiscountPercent or other fields]. */
type Line = [number, string, number, (number | Record<string, unknown>)?];

async function sale(
  date: string,
  lines: Line[],
  more: Record<string, unknown> = {},
  party = CUSTOMER
): Promise<Invoice> {
  const doc = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    party,
    date: parseCalendarDate(date),
    items: lines.map(([rate, tax, quantity, off]) => ({
      item: ITEM,
      rate: fyo.pesa(rate),
      quantity,
      tax,
      ...(typeof off === 'object' ? off : { itemDiscountPercent: off ?? 0 }),
    })),
    ...more,
  } as DocValueMap) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** A credit note on `original`: all of it, or `quantities` of its lines. */
async function creditNote(
  original: Invoice,
  date: string,
  quantities?: number[]
): Promise<Invoice> {
  const stored = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    original.name!
  )) as Invoice;
  const note = withReturnReason(await stored.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate(date));
  for (const [i, q] of (quantities ?? []).entries())
    await (note.items as Doc[])[i].set('quantity', -q);
  await note.runFormulas();
  await note.sync();
  await note.submit();
  return note;
}

/**
 * `fn` as Pacioli before #122 saved: the GST on the lines before their
 * discounts (Invoice.taxBaseWay 'old'), with the country set aside, as
 * testSgTaxInvoice120's `savedBeforeSg4b`.
 */
async function savedBefore122<T>(fn: () => Promise<T>): Promise<T> {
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
 * A credit note after tax of one unit of each line, posted as before #158:
 * the percentage discounts with the opposite sign (testAfterTaxReturnMix158's
 * `beforeTheFix`), so they netted with the amount ones.
 */
async function noteBefore158(original: Invoice, date: string) {
  const note = withReturnReason(await original.getReturnDoc()) as Invoice;
  for (const item of note.items as Doc[]) await item.set('quantity', -1);
  note.getItemDiscountAmount = function (this: Invoice) {
    let off = fyo.pesa(0);
    for (const item of this.items ?? [])
      off = off.add(
        this.roundToMinorUnit(
          item.setItemDiscountAmount
            ? item.itemDiscountAmount!.mul(item.quantity!)
            : item.itemTaxedTotal!.mul(-(item.itemDiscountPercent ?? 0) / 100)
        )
      );
    return off.neg();
  }.bind(note);
  // It gave back more than was paid: refused since issue 192.
  note.validateReturnLimit = async () => undefined;
  await note.set('date', parseCalendarDate(date));
  await note.runFormulas();
  await note.sync();
  await note.submit();
  fyo.doc.removeFromCache(ModelNameEnum.SalesInvoice, note.name!);
  return note;
}

/** cols.amount and cols.rate of a Singapore tax invoice (pdfEngine.ts). */
const AMOUNT_RIGHT = 42 + 424;
const LABEL_RIGHT = 42 + 322;
const near = (a: number, b: number) => Math.abs(a - b) < 0.01;

const ROUNDED: Record<string, string> = {
  en: 'Each type of supply is rounded separately, so together they differ slightly from Total excluding GST.',
  vi: 'Mỗi loại hàng hóa, dịch vụ được làm tròn riêng nên cộng lại hơi lệch so với Tổng cộng chưa GST.',
  pl: 'Każdy rodzaj dostaw jest zaokrąglany osobno, dlatego ich suma nieco różni się od kwoty Razem bez GST.',
};

/** Every paper this spec printed: its small line, and whether it needs one. */
const papers: { what: string; line: boolean | null; off: boolean }[] = [];

/**
 * The totals as drawn, from the first of them to "Outstanding": each row
 * [label, value, how far both are left of their columns]. A label and value
 * that aren't moved by the same amount give NaN.
 */
async function totalsOf(name: string, language = 'en', first?: string) {
  const r = (
    await invokeAgentTool(fyo, 'print_document', {
      schemaName: ModelNameEnum.SalesInvoice,
      name,
      language,
    })
  ).result as Any;
  const pdf = await getPdfEngine().render(r.print, { fontDirs: [] });
  const runs = pdf.runs!;
  const start = runs.findIndex(
    (x) => x.text === (first ?? 'Total before discount')
  );
  const rows: [string, string, number][] = [];
  for (let i = start; start >= 0 && i + 1 < runs.length; i += 2) {
    const [label, value] = [runs[i], runs[i + 1]];
    if (label.y !== value.y || label.page !== value.page) break;
    const left = LABEL_RIGHT - (label.x + label.width);
    const moved = AMOUNT_RIGHT - (value.x + value.width);
    rows.push([
      label.text,
      value.text,
      near(left, moved) ? Math.round(moved * 100) / 100 : NaN,
    ]);
  }
  // The small line under the totals: there, once, right-aligned on the amount
  // column and below every row of the totals, or not there at all.
  const small = runs.filter((x) => x.text === ROUNDED[language]);
  const last = runs[start + 2 * (rows.length - 1)];
  const roundedLine =
    small.length === 1 &&
    near(small[0].x + small[0].width, AMOUNT_RIGHT) &&
    (small[0].page > last.page || small[0].y < last.y)
      ? true
      : small.length === 0
      ? false
      : null;
  const sg = r.print.sgTaxInvoice;
  papers.push({
    what: `${name} ${language}`,
    line: roundedLine,
    off:
      sg.totalBeforeDiscount !== null &&
      (sg.kinds as Any[]).reduce((a, k) => a + cents(k.amount), 0) !==
        cents(sg.totals.excludingGst),
  });
  return {
    sg,
    rows,
    roundedLine,
    texts: pdf.texts,
    warnings: r.warnings as Any[],
  };
}

const cents = (v: string) => Math.round(Number(v.replace(/,/g, '')) * 100);

/**
 * The amount column read as a reader does: from its first row, less the
 * discount, to Total excluding GST, plus GST, to the total including GST.
 */
function addsDown(rows: [string, string, number][]) {
  const column = rows.filter(([, , moved]) => moved === 0);
  const [before, discount, excluding, ...rest] = column;
  const at = rest.findIndex(([label]) => label.startsWith('Total including'));
  const gst = rest.slice(0, at).reduce((a, [, v]) => a + cents(v), 0);
  return (
    discount[0] === 'Discount' &&
    cents(before[1]) - cents(discount[1]) === cents(excluding[1]) &&
    cents(excluding[1]) + gst === cents(rest[at][1])
  );
}

/** The F5 base of each code for a month, the ones it has. */
async function f5Bases(period: string): Promise<Record<string, string>> {
  const r = (await invokeAgentTool(fyo, 'get_gst_f5_return', { period }))
    .result as Any;
  return Object.fromEntries(
    (r.byCode.sales as Any[])
      .filter((x) => x.invoices)
      .map((x) => [x.code, x.base])
  );
}

/** The InvoiceNow file's TaxableAmount per code (a credit note's, positive). */
async function taxable(name: string): Promise<Record<string, string>> {
  const { file } = await invoiceNowDocumentOf(
    fyo,
    ModelNameEnum.SalesInvoice,
    name,
    { strict: true }
  );
  const xml = invoiceNowSalesFile(
    file,
    await pinnedInputsOf(
      fyo,
      file.lines.map((l) => l.unit)
    )
  ).xml.toString('utf8');
  return Object.fromEntries(
    xml
      .split('<cac:TaxSubtotal>')
      .slice(1)
      .map((b) => [
        /<cac:TaxCategory>\s*<cbc:ID[^>]*>([^<]*)</.exec(b)![1],
        /<cbc:TaxableAmount[^>]*>([^<]*)</.exec(b)![1],
      ])
  );
}

test('setup: a GST-registered Singapore company on its own chart, discounting on, a customer with a UEN, a GST number and an address, a USD customer, a loyalty member, an item', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Singapore',
    companyName: COMPANY,
    bankName: 'Sample Bank',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  });
  await setupInstance(':memory:', options, fyo);
  const s = await fyo.doc.getDoc(ModelNameEnum.AccountingSettings);
  await s.setAndSync({
    gstRegistrationNumber: GST_NO,
    taxId: UEN,
  } as DocValueMap);
  await write('update_accounting_settings', {
    enableDiscounting: true,
    discountAccount: DISCOUNT,
  });
  // InvoiceNow's pinned inputs and the addresses posting records, as
  // testSgInvoiceNowMapper120's setup gives them.
  await write('set_company_peppol_id', { peppolId: PEPPOL });
  await write('set_company_contact', {
    address: {
      addressLine1: '9 Sample Quay',
      city: 'Singapore',
      postalCode: '000009',
      country: 'Singapore',
    },
  });
  await write('create_party', {
    name: CUSTOMER,
    role: 'Customer',
    taxId: BUYER_GST_NO,
  });
  await write('set_party_legal_identity', {
    party: CUSTOMER,
    legalRegistrationNumber: BUYER_UEN,
    isIndividual: false,
  });
  await write('set_party_contact', {
    party: CUSTOMER,
    address: {
      addressLine1: '12 Sample Road',
      city: 'Singapore',
      postalCode: '000012',
      country: 'Singapore',
    },
  });
  await write('create_party', {
    name: USD_CUSTOMER,
    role: 'Customer',
    currency: 'USD',
  });
  await write('create_party', {
    name: JPY_CUSTOMER,
    role: 'Customer',
    currency: 'JPY',
  });
  await write('create_loyalty_program', {
    name: CLUB,
    fromDate: '2026-01-01',
    toDate: '2099-12-31',
    tiers: [{ name: 'Member', pointsPerUnit: 1, minimumSpent: '0.00' }],
    pointValue: 0.1,
    expiryDays: 730,
    expenseAccount: 'General Expenses',
  });
  await write('create_party', { name: MEMBER, role: 'Customer' });
  await write('set_customer_loyalty_program', { party: MEMBER, program: CLUB });
  await write('create_item', {
    name: ITEM,
    for: 'Both',
    itemType: 'Service',
    incomeAccount: 'Sales Income',
    expenseAccount: 'Legal and Professional Fees',
    tax: null,
  });
  t.equal(
    fyo.singles.AccountingSettings!.discountAccount,
    DISCOUNT,
    'the discount account'
  );
  t.end();
});

const TEN = { discountPercent: 10 };
const TWO: Line[] = [
  [100, 'SR', 2],
  [100, 'ZR', 2],
];
/** The label of each code's type row. */
const LABEL: Record<string, string> = {
  SR: 'Standard-rated supplies',
  ZR: 'Zero-rated supplies',
  ES33: 'Exempt supplies',
};

interface Case {
  what: string;
  lines: Line[];
  more: Record<string, unknown>;
  /** The month the sale has to itself, and its credit note's. */
  months: [string, string];
  /** The credit note's quantities; all of it when absent. */
  note?: number[];
  before: string;
  discount: string;
  kinds: Record<string, string>;
  excluding: string;
  gst: [string, string];
  including: string;
  /** The same of the credit note (written without its minus signs). */
  credited?: Pick<
    Case,
    'before' | 'discount' | 'kinds' | 'excluding' | 'gst' | 'including'
  >;
}

const CASES: Case[] = [
  {
    // 10% of 400.00 is 40.00, 20.00 each. 9% of 180.00 is 16.20.
    what: '10% off the whole invoice, before tax',
    lines: TWO,
    more: TEN,
    months: ['2026-01', '2026-02'],
    before: '400.00',
    discount: '40.00',
    kinds: { SR: '180.00', ZR: '180.00' },
    excluding: '360.00',
    gst: ['180.00', '16.20'],
    including: '376.20',
  },
  {
    // 10% of 418.00 (218.00 + 200.00) is 41.80: 21.80 of it on SR, 20.00
    // before its GST of 1.80, and 20.00 on ZR. 40.00 before GST.
    what: '10% off the whole invoice, after tax',
    lines: TWO,
    more: { ...TEN, discountAfterTax: true },
    months: ['2026-03', '2026-04'],
    before: '400.00',
    discount: '40.00',
    kinds: { SR: '180.00', ZR: '180.00' },
    excluding: '360.00',
    gst: ['180.00', '16.20'],
    including: '376.20',
  },
  {
    // 10% of the SR line's 218.00 is 21.80, 20.00 before its GST.
    what: '10% off the SR line only, after tax',
    lines: [
      [100, 'SR', 2, 10],
      [100, 'ZR', 2],
    ],
    more: { discountAfterTax: true },
    months: ['2026-05', '2026-06'],
    before: '400.00',
    discount: '20.00',
    kinds: { SR: '180.00', ZR: '200.00' },
    excluding: '380.00',
    gst: ['180.00', '16.20'],
    including: '396.20',
  },
  {
    // 10.00 over 99.99, 0.05 and 66.67 (166.71): 5.998, 0.003 and 3.999,
    // so 6.00, 0.00 and 4.00. 9% of 93.99 is 8.4591, 8.46.
    // The note: one SR unit of three and the rest. 6.00 ÷ 3 is 2.00; 2.00 +
    // 0.00 + 4.00 is 6.00. 9% of 31.33 is 2.8197, 2.82.
    what: 'three types and 10.00 off the whole invoice, before tax',
    lines: [
      [33.33, 'SR', 3],
      [0.05, 'ZR', 1],
      [66.67, 'ES33', 1],
    ],
    more: { setDiscountAmount: true, discountAmount: fyo.pesa(10) },
    months: ['2026-07', '2026-08'],
    note: [1, 1, 1],
    before: '166.71',
    discount: '10.00',
    kinds: { SR: '93.99', ZR: '0.05', ES33: '62.67' },
    excluding: '156.71',
    gst: ['93.99', '8.46'],
    including: '165.17',
    credited: {
      before: '100.05',
      discount: '6.00',
      kinds: { SR: '31.33', ZR: '0.05', ES33: '62.67' },
      excluding: '94.05',
      gst: ['31.33', '2.82'],
      including: '96.87',
    },
  },
  {
    // The SR line is 180.00 after its own 10%, as its row shows. 10% of
    // 380.00 is 38.00: 18.00 and 20.00. 9% of 162.00 is 14.58.
    what: '10% off the SR line and 10% off the whole invoice, before tax',
    lines: [
      [100, 'SR', 2, 10],
      [100, 'ZR', 2],
    ],
    more: TEN,
    months: ['2026-09', '2026-10'],
    before: '380.00',
    discount: '38.00',
    kinds: { SR: '162.00', ZR: '180.00' },
    excluding: '342.00',
    gst: ['162.00', '14.58'],
    including: '356.58',
  },
];

for (const c of CASES)
  test(`(issue 120) ${c.what}: each type less its share, set in under the discount; it is the F5's base and InvoiceNow's; the amount column adds straight down; its credit note mirrors it`, async (t) => {
    const posted = await sale(`${c.months[0]}-10`, c.lines, c.more);
    const note = await creditNote(posted, `${c.months[1]}-10`, c.note);
    for (const [doc, month, want, s] of [
      [posted, c.months[0], c, ''],
      [note, c.months[1], c.credited ?? c, '-'],
    ] as [Invoice, string, Case, string][]) {
      const on = s ? 'the credit note: ' : '';
      const { sg, rows, texts } = await totalsOf(doc.name!);
      const codes = Object.keys(want.kinds);
      t.deepEqual(
        texts.filter((x) => Object.values(LABEL).includes(x)),
        codes.map((code) => LABEL[code]),
        `${on}each type once`
      );
      t.deepEqual(
        rows,
        [
          ['Total before discount', s + want.before, 0],
          ['Discount', s + want.discount, 0],
          ...codes.map((code) => [LABEL[code], s + want.kinds[code], 60]),
          ['Total excluding GST', s + want.excluding, 0],
          [`GST 9% on ${s}${want.gst[0]}`, s + want.gst[1], 0],
          ['Total including GST (SGD)', s + want.including, 0],
          ['Outstanding', s ? '0.00' : rows[rows.length - 1][1], 0],
        ],
        `${on}the rows, the types 60 pt to the left, label and amount together`
      );
      t.ok(addsDown(rows), `${on}the amount column adds straight down`);
      t.equal(sg.totalBeforeDiscount, s + want.before, `${on}the model too`);
      t.deepEqual(
        await f5Bases(month),
        Object.fromEntries(codes.map((x) => [x, s + want.kinds[x]])),
        `${on}each type is its code's base on the F5`
      );
      t.deepEqual(
        await taxable(doc.name!),
        want.kinds,
        `${on}and InvoiceNow's TaxableAmount`
      );
    }
    t.end();
  });

test('(issue 120) after tax, the types can be a cent off Total excluding GST: the cent is left, so Standard-rated stays the base on the GST row; the amount column still adds down', async (t) => {
  // 1.40 SR and 10.00 ZR, 10% off after tax:
  // - 1.40 with GST is 1.526, 1.53; 10% of 11.53 is 1.15: 0.15 on SR (0.14
  //   before its GST) and 1.00 on ZR. The bases: 1.26 and 9.00, 10.26.
  // - The GST the discount carries is 0.13 − 0.11 = 0.02 (9% of 1.40 and of
  //   1.26, rounded), so it posts 1.13: 11.40 − 1.13 = 10.27.
  // With 1.70 SR: 1.85 with GST; 10% of 11.85 is 1.19: 0.19 (0.17) and
  // 1.00. Bases 1.53 and 9.00, 10.53; GST 0.15 − 0.14 = 0.01, so it posts
  // 1.18: 11.70 − 1.18 = 10.52, a cent the other way.
  for (const [sr, month, before, off, kind, excluding, gst, including] of [
    [1.4, '2026-11', '11.40', '1.13', '1.26', '10.27', '0.11', '10.38'],
    [1.7, '2026-12', '11.70', '1.18', '1.53', '10.52', '0.14', '10.66'],
  ] as [number, string, string, string, string, string, string, string][]) {
    const doc = await sale(
      `${month}-10`,
      [
        [sr, 'SR', 1],
        [10, 'ZR', 1],
      ],
      { ...TEN, discountAfterTax: true }
    );
    const { rows } = await totalsOf(doc.name!);
    t.deepEqual(
      rows.slice(0, 7),
      [
        ['Total before discount', before, 0],
        ['Discount', off, 0],
        ['Standard-rated supplies', kind, 60],
        ['Zero-rated supplies', '9.00', 60],
        ['Total excluding GST', excluding, 0],
        [`GST 9% on ${kind}`, gst, 0],
        ['Total including GST (SGD)', including, 0],
      ],
      `${kind} + 9.00 beside ${excluding}`
    );
    t.equal(
      Math.abs(cents(kind) + 900 - cents(excluding)),
      1,
      'the types are a cent off the total'
    );
    t.ok(addsDown(rows), 'the amount column adds straight down');
    for (const [language, first] of [
      ['en', 'Total before discount'],
      ['vi', 'Tổng cộng trước chiết khấu'],
      ['pl', 'Razem przed rabatem'],
    ])
      t.equal(
        (await totalsOf(doc.name!, language, first)).roundedLine,
        true,
        `${language}: one small line under the totals says why`
      );
    t.deepEqual(
      await f5Bases(month),
      { SR: kind, ZR: '9.00' },
      'and each type is the F5’s base'
    );
  }
  t.end();
});

test('(issue 120) after tax, many lines can leave the types a few cents off, and they still show: ten SR lines and a ZR one, 0.55 off, 4 cents', async (t) => {
  // Ten SR lines of 10.00 (10.90 with GST) and ZR 10.90: 119.90, so 0.55
  // is 0.05 a line. 0.05 less its GST is 0.0459, 0.05 again, so each base is
  // 9.95: 99.50, and 10.85. 110.35.
  // GST is 9.00 before and 8.96 after (9% of 99.50 is 8.955), so the
  // discount posts 0.55 − 0.04 = 0.51: 110.90 − 0.51 = 110.39.
  const doc = await sale(
    '2027-11-10',
    [...Array.from({ length: 10 }, (): Line => [10, 'SR', 1]), [10.9, 'ZR', 1]],
    {
      setDiscountAmount: true,
      discountAmount: fyo.pesa(0.55),
      discountAfterTax: true,
    }
  );
  const { rows } = await totalsOf(doc.name!);
  t.deepEqual(
    rows.slice(0, 7),
    [
      ['Total before discount', '110.90', 0],
      ['Discount', '0.51', 0],
      ['Standard-rated supplies', '99.50', 60],
      ['Zero-rated supplies', '10.85', 60],
      ['Total excluding GST', '110.39', 0],
      ['GST 9% on 99.50', '8.96', 0],
      ['Total including GST (SGD)', '119.35', 0],
    ],
    '99.50 + 10.85 = 110.35 beside 110.39: rounding, within a cent a line'
  );
  t.ok(addsDown(rows), 'the amount column adds straight down');
  t.deepEqual(
    await f5Bases('2027-11'),
    { SR: '99.50', ZR: '10.85' },
    'and each type is the F5’s base'
  );
  t.end();
});

test('(issue 120) in yen, rounding is a yen a line, not a cent: the types are still less their share', async (t) => {
  // SR 1,500 (1,635 with GST) and ZR 8,000: 9,635. 10% is 963.5, 964: 164
  // on SR (150 before its GST) and 800 on ZR. Bases 1,350 and 7,200, 8,550.
  // GST 135 before and 122 after (9% of 1,350 is 121.5), so the discount
  // posts 964 − 13 = 951: 9,500 − 951 = 8,549, a yen away.
  const doc = await sale(
    '2027-12-10',
    [
      [1500, 'SR', 1],
      [8000, 'ZR', 1],
    ],
    { ...TEN, discountAfterTax: true, exchangeRate: 0.0085 },
    JPY_CUSTOMER
  );
  const { rows } = await totalsOf(doc.name!);
  const yen = (v: string) => Number(v.replace(/,/g, ''));
  t.deepEqual(
    rows.slice(0, 7).map(([label, v, moved]) => [label, yen(v), moved]),
    [
      ['Total before discount', 9500, 0],
      ['Discount', 951, 0],
      ['Standard-rated supplies', 1350, 60],
      ['Zero-rated supplies', 7200, 60],
      ['Total excluding GST', 8549, 0],
      [rows[5][0], 122, 0],
      ['Total including GST (JPY)', 8671, 0],
    ],
    '1,350 + 7,200 beside 8,549'
  );
  t.ok(/^GST 9% on 1,350(\.00)?$/.test(rows[5][0]), `${rows[5][0]}: the type`);
  t.end();
});

test('(issue 120) four credit notes of one unit each: the last carries the rounding of the three before it, 4 cents on two lines, and keeps the rows', async (t) => {
  // 4 × (SR 7.50 + ZR 20.00), 5% off after tax:
  // - The sale: 112.70 with GST, 5.64 off: 1.64 on SR (1.50 before its GST)
  //   and 4.00. Bases 28.50 and 76.00. GST 2.70 and 2.57: it posts 5.51 off,
  //   104.49 excluding GST.
  // - Each of the first three notes: 28.18, 1.41 off: 0.41 (0.38) and 1.00.
  //   Bases 7.12 and 19.00. GST 0.68 and 0.64: 1.37 off, 26.13.
  // - The last takes what is left: bases 28.50 − 21.36 = 7.14 and 19.00,
  //   26.14, and 104.49 − 78.39 = 26.10 excluding GST.
  const posted = await sale(
    '2028-01-10',
    [
      [7.5, 'SR', 4],
      [20, 'ZR', 4],
    ],
    { discountPercent: 5, discountAfterTax: true }
  );
  for (let i = 1; i <= 4; i++) {
    const last = i === 4;
    const note = await creditNote(posted, `2028-0${i + 1}-10`, [1, 1]);
    const { rows } = await totalsOf(note.name!);
    t.deepEqual(
      rows.slice(0, 5),
      [
        ['Total before discount', '-27.50', 0],
        ['Discount', last ? '-1.40' : '-1.37', 0],
        ['Standard-rated supplies', last ? '-7.14' : '-7.12', 60],
        ['Zero-rated supplies', '-19.00', 60],
        ['Total excluding GST', last ? '-26.10' : '-26.13', 0],
      ],
      `note ${i}`
    );
    t.ok(addsDown(rows), `note ${i}: the amount column adds straight down`);
    t.deepEqual(
      await f5Bases(`2028-0${i + 1}`),
      { SR: last ? '-7.14' : '-7.12', ZR: '-19.00' },
      `note ${i}: each type is the F5’s base`
    );
  }
  t.end();
});

test('(issue 120) the limit: one of the smallest unit a line, more for a note that completes its invoice, either way and no further', async (t) => {
  const cent = WHOLE / 100n;
  const one = await sale('2028-06-10', TWO, TEN);
  t.equal(await sgRoundingLimit(one), 2n * cent, 'two lines: 2 cents');
  t.deepEqual(
    [2n, -2n, 3n, -3n].map((n) => sgIsRounding(n * cent, 2n * cent)),
    [true, true, false, false],
    '2 cents either way is rounding, 3 isn’t'
  );
  const first = await creditNote(one, '2028-06-11', [1, 1]);
  t.equal(await sgRoundingLimit(first), 2n * cent, 'a note in part: its own');
  const last = await creditNote(one, '2028-06-12', [1, 1]);
  t.equal(
    await sgRoundingLimit(last),
    6n * cent,
    'the note that completes it: the sale’s lines and both notes’'
  );
  const yen = await sale(
    '2028-06-13',
    [
      [1500, 'SR', 1],
      [8000, 'ZR', 1],
    ],
    { exchangeRate: 0.0085 },
    JPY_CUSTOMER
  );
  t.equal(await sgRoundingLimit(yen), 2n * WHOLE, 'in yen: 2 yen');
  t.end();
});

test('(issue 120) points redeemed stay under the total including GST; the types are less the discount only', async (t) => {
  await sale('2027-01-05', [[100, 'SR', 10]], {}, MEMBER);
  const doc = await sale(
    '2027-01-10',
    TWO,
    { ...TEN, redeemLoyaltyPoints: true, loyaltyPoints: 100 },
    MEMBER
  );
  const { rows } = await totalsOf(doc.name!);
  t.deepEqual(
    rows.slice(0, 9),
    [
      ['Total before discount', '400.00', 0],
      ['Discount', '40.00', 0],
      ['Standard-rated supplies', '180.00', 60],
      ['Zero-rated supplies', '180.00', 60],
      ['Total excluding GST', '360.00', 0],
      ['GST 9% on 180.00', '16.20', 0],
      ['Total including GST (SGD)', '376.20', 0],
      ['Loyalty points redeemed', '10.00', 0],
      ['Amount payable (SGD)', '366.20', 0],
    ],
    '100 points at 0.10 take 10.00 off what is payable, and nothing off a type'
  );
  t.end();
});

test('(issue 120) a USD invoice: the same rows in USD, its totals in SGD under them as before', async (t) => {
  const doc = await sale(
    '2027-02-10',
    TWO,
    { ...TEN, exchangeRate: 1.25 },
    USD_CUSTOMER
  );
  const { rows, texts, sg } = await totalsOf(doc.name!);
  t.deepEqual(
    rows,
    [
      ['Total before discount', '400.00', 0],
      ['Discount', '40.00', 0],
      ['Standard-rated supplies', '180.00', 60],
      ['Zero-rated supplies', '180.00', 60],
      ['Total excluding GST', '360.00', 0],
      ['GST 9% on 180.00', '16.20', 0],
      ['Total including GST (USD)', '376.20', 0],
    ],
    'the rows in USD'
  );
  t.deepEqual(
    [sg.sgd.excludingGst, sg.sgd.gst, sg.sgd.includingGst],
    ['450.00', '20.25', '470.25'],
    '360.00, 16.20 and 376.20 at 1.25'
  );
  t.equal(
    texts.filter((x) => Object.values(LABEL).includes(x)).length,
    2,
    'no type rows in the SGD block'
  );

  // SR 1.40 and ZR 10.00, 10% off after tax: a cent off, in USD.
  const off = await totalsOf(
    (
      await sale(
        '2028-07-10',
        [
          [1.4, 'SR', 1],
          [10, 'ZR', 1],
        ],
        { ...TEN, discountAfterTax: true, exchangeRate: 1.25 },
        USD_CUSTOMER
      )
    ).name!
  );
  const at = (words: string) => off.texts.findIndex((x) => x.startsWith(words));
  t.ok(
    at('In SGD at 1 USD') > 0 && at(ROUNDED.en) > at('In SGD at 1 USD'),
    'the small line comes after the SGD block, not between it and the rows'
  );
  t.end();
});

test('(issue 120) supplies under customer accounting: their type is less its share too, the value their statement is worked out on', async (t) => {
  // 10% of 13,000.00: 100.00 and 1,200.00. 9% of 900.00 is 81.00; the
  // customer accounts for 9% of 10,800.00, 972.00.
  const doc = await sale(
    '2027-03-10',
    [
      [1000, 'SR', 1],
      [12000, 'SRCA-S', 1],
    ],
    TEN
  );
  const { rows, sg } = await totalsOf(doc.name!);
  t.deepEqual(
    rows,
    [
      ['Total before discount', '13,000.00', 0],
      ['Discount', '1,300.00', 0],
      ['Standard-rated supplies', '900.00', 60],
      ['Supplies under customer accounting', '10,800.00', 60],
      ['Total excluding GST', '11,700.00', 0],
      ['GST 9% on 900.00', '81.00', 0],
      ['Amount payable (SGD)', '11,781.00', 0],
    ],
    'the types, then what is payable'
  );
  t.deepEqual(
    [sg.customerAccounting.value, sg.customerAccounting.gst],
    ['10800.00', '972.00'],
    'the statement’s value and GST'
  );
  t.end();
});

test('(issue 120) in Vietnamese and Polish: the row’s words, the types set in, and every label clear of the page’s left margin', async (t) => {
  const doc = await sale(
    '2027-04-10',
    [
      [1000000, 'SR', 1],
      [1000000, 'ZR', 1],
      [1000000, 'ES33', 1],
      [1000000, 'OS', 1],
      [1000000, 'SRCA-S', 1],
    ],
    TEN
  );
  for (const [language, first, discount] of [
    ['en', 'Total before discount', 'Discount'],
    ['vi', 'Tổng cộng trước chiết khấu', 'Chiết khấu'],
    ['pl', 'Razem przed rabatem', 'Rabat'],
  ]) {
    const { rows } = await totalsOf(doc.name!, language, first);
    t.deepEqual(
      rows.slice(0, 8).map(([label, , moved]) => [label, moved]),
      [
        [first, 0],
        [discount, 0],
        ...rows.slice(2, 7).map(([label]) => [label, 60]),
        [rows[7][0], 0],
      ],
      `${language}: "${first}", "${discount}", five types set in, then the total`
    );
    const r = (
      await invokeAgentTool(fyo, 'print_document', {
        schemaName: ModelNameEnum.SalesInvoice,
        name: doc.name!,
        language,
      })
    ).result as Any;
    const runs = (await getPdfEngine().render(r.print, { fontDirs: [] })).runs!;
    const types = rows.slice(2, 7).map(([label]) => label);
    t.ok(
      runs
        .filter((x) => types.includes(x.text))
        .every((x) => x.x > 42 && x.x + x.width < AMOUNT_RIGHT - 60 - 70),
      `${language}: the labels fit between the margin and a seven-figure amount`
    );
  }
  t.end();
});

test('(issue 120) unchanged: a mixed invoice with no discount, or only a line discount before tax, and a one-type invoice with a discount', async (t) => {
  const plain = await totalsOf(
    (
      await sale('2027-05-10', TWO)
    ).name!,
    'en',
    'Standard-rated supplies'
  );
  t.deepEqual(
    plain.rows.slice(0, 5),
    [
      ['Standard-rated supplies', '200.00', 0],
      ['Zero-rated supplies', '200.00', 0],
      ['Total excluding GST', '400.00', 0],
      ['GST 9% on 200.00', '18.00', 0],
      ['Total including GST (SGD)', '418.00', 0],
    ],
    'no discount: the types in the amount column, adding up to the total'
  );
  const line = await totalsOf(
    (
      await sale('2027-05-11', [
        [100, 'SR', 2, 10],
        [100, 'ZR', 2],
      ])
    ).name!,
    'en',
    'Standard-rated supplies'
  );
  t.deepEqual(
    line.rows.slice(0, 5),
    [
      ['Standard-rated supplies', '180.00', 0],
      ['Zero-rated supplies', '200.00', 0],
      ['Total excluding GST', '380.00', 0],
      ['GST 9% on 180.00', '16.20', 0],
      ['Total including GST (SGD)', '396.20', 0],
    ],
    'a line discount before tax: already off its line, so off its type'
  );
  const one = await totalsOf(
    (
      await sale('2027-05-12', [[100, 'SR', 4]], TEN)
    ).name!,
    'en',
    'Discount'
  );
  t.deepEqual(
    one.rows.slice(0, 4),
    [
      ['Discount', '40.00', 0],
      ['Total excluding GST', '360.00', 0],
      ['GST 9%', '32.40', 0],
      ['Total including GST (SGD)', '392.40', 0],
    ],
    'one type: no type rows and no total before discount'
  );
  t.deepEqual(
    [plain, line, one].map((x) => [
      x.sg.totalBeforeDiscount,
      x.texts.includes('Total before discount'),
    ]),
    [
      [null, false],
      [null, false],
      [null, false],
    ],
    'no "Total before discount" on any of them'
  );
  t.end();
});

test('(issue 120) an invoice saved before #122, its GST on the full price, keeps its rows, before and after tax, and so does its credit note', async (t) => {
  // GST is 9% of 200.00, 18.00, whatever the discount.
  for (const [month, afterTax, want] of [
    [
      '2027-06',
      false,
      (s: string) => [
        ['Standard-rated supplies', `${s}200.00`, 0],
        ['Zero-rated supplies', `${s}200.00`, 0],
        ['Discount', `${s}40.00`, 0],
        ['Total excluding GST', `${s}360.00`, 0],
        [`GST 9% on ${s}200.00`, `${s}18.00`, 0],
        ['Total including GST (SGD)', `${s}378.00`, 0],
      ],
    ],
    [
      '2027-07',
      true,
      (s: string) => [
        ['Standard-rated supplies', `${s}200.00`, 0],
        ['Zero-rated supplies', `${s}200.00`, 0],
        ['Total excluding GST', `${s}400.00`, 0],
        [`GST 9% on ${s}200.00`, `${s}18.00`, 0],
        ['Total including GST (SGD)', `${s}418.00`, 0],
        ['Discount', `${s}41.80`, 0],
      ],
    ],
  ] as [string, boolean, (s: string) => unknown[]][]) {
    const old = await savedBefore122(() =>
      sale(`${month}-10`, TWO, { ...TEN, discountAfterTax: afterTax })
    );
    const note = await creditNote(old, `${month}-11`);
    for (const [doc, s] of [
      [old, ''],
      [note, '-'],
    ] as [Invoice, string][]) {
      const { rows, sg } = await totalsOf(
        doc.name!,
        'en',
        'Standard-rated supplies'
      );
      const when = `${afterTax ? 'after' : 'before'} tax${
        s ? ', its credit note' : ''
      }`;
      t.deepEqual(rows.slice(0, 6), want(s), `${when}: today's rows`);
      t.equal(sg.totalBeforeDiscount, null, `${when}: none before discount`);
    }
  }
  // Its way tells, not only how far the discount is from the bases: 0.02
  // off is within a cent a line. On 100.06 it moves the GST (9.01 to 9.00),
  // so the GST tells. On 200.00 it doesn't, nothing tells, and it reads after
  // the discount (issue 181).
  const CENTS: [
    string,
    Line[],
    string,
    [string, string, number][],
    string | null
  ][] = [
    [
      '2027-07-12',
      [
        [100.06, 'SR', 1],
        [100.06, 'ZR', 1],
      ],
      'its GST tells: today’s rows',
      [
        ['Standard-rated supplies', '100.06', 0],
        ['Zero-rated supplies', '100.06', 0],
        ['Discount', '0.02', 0],
        ['Total excluding GST', '200.10', 0],
      ],
      null,
    ],
    [
      '2027-07-13',
      TWO,
      'its GST can’t tell: after the discount',
      [
        ['Total before discount', '400.00', 0],
        ['Discount', '0.02', 0],
        ['Standard-rated supplies', '199.99', 60],
        ['Zero-rated supplies', '199.99', 60],
      ],
      '400.00',
    ],
  ];
  for (const [date, lines, what, want, before] of CENTS) {
    const small = await savedBefore122(() =>
      sale(date, lines, {
        setDiscountAmount: true,
        discountAmount: fyo.pesa(0.02),
      })
    );
    const { rows, sg } = await totalsOf(small.name!, 'en', want[0][0]);
    t.deepEqual(
      [rows.slice(0, 4), sg.totalBeforeDiscount],
      [want, before],
      `0.02 off before tax, ${what}`
    );
  }
  t.end();
});

test('(issue 120) a credit note whose posted discount isn’t its lines’ (after tax, posted before #158) keeps the lines’ amounts by type: the new rows would be 20.00 off', async (t) => {
  // SR 2 × 100 with 10.00 off each, ZR 2 × 100 with 20% off, after tax. A
  // note of one of each takes off 10.00 (9.17 before its GST) and 20.00.
  // Before #158 the two netted: it posted 10.00, 0.83 of it GST, so 9.17:
  // −200.00 + 9.17 = −190.83, where the bases are −90.83 and −80.00.
  const mixed = (date: string) =>
    sale(
      date,
      [
        [
          100,
          'SR',
          2,
          { setItemDiscountAmount: true, itemDiscountAmount: fyo.pesa(10) },
        ],
        [100, 'ZR', 2, 20],
      ],
      { discountAfterTax: true }
    );
  const posted = await mixed('2027-08-10');
  const note = await noteBefore158(posted, '2027-09-10');
  const { rows, sg } = await totalsOf(
    note.name!,
    'en',
    'Standard-rated supplies'
  );
  t.deepEqual(
    rows.slice(0, 6),
    [
      ['Standard-rated supplies', '-100.00', 0],
      ['Zero-rated supplies', '-100.00', 0],
      ['Discount', '-9.17', 0],
      ['Total excluding GST', '-190.83', 0],
      ['GST 9% on -90.83', '-8.17', 0],
      ['Total including GST (SGD)', '-199.00', 0],
    ],
    'as before this change: the types at their lines’ amounts, then the discount posted'
  );
  t.equal(sg.totalBeforeDiscount, null, 'no total before discount');

  // The same note on such a sale today takes 29.17 off: the new rows.
  const now = await totalsOf(
    (
      await creditNote(await mixed('2027-08-11'), '2027-10-10', [1, 1])
    ).name!
  );
  t.deepEqual(
    now.rows.slice(0, 5),
    [
      ['Total before discount', '-200.00', 0],
      ['Discount', '-29.17', 0],
      ['Standard-rated supplies', '-90.83', 60],
      ['Zero-rated supplies', '-80.00', 60],
      ['Total excluding GST', '-170.83', 0],
    ],
    'posted since: −90.83 and −80.00'
  );

  // The note that completes the first sale takes what its old note left:
  // 341.65 − 190.83 = 150.82 excluding GST (the sale: 60.00 off, 18.35 and
  // 40.00 before GST, posts 58.35), where the bases left are −90.82 and
  // −80.00: 20.00 the other way, so the rows as before too.
  const rest = await totalsOf(
    (
      await creditNote(posted, '2027-10-11', [1, 1])
    ).name!,
    'en',
    'Standard-rated supplies'
  );
  t.deepEqual(
    [rest.rows.slice(0, 4), rest.sg.totalBeforeDiscount],
    [
      [
        ['Standard-rated supplies', '-100.00', 0],
        ['Zero-rated supplies', '-100.00', 0],
        ['Discount', '-49.18', 0],
        ['Total excluding GST', '-150.82', 0],
      ],
      null,
    ],
    'the note completing it: the lines’ amounts too'
  );

  // The verifier's: the same with 0.60 off each SR unit and 0.1% off ZR, and
  // six more ZR lines. The old note is 0.20 off on eight lines. So is the
  // note completing it, on five (its equal lines come back as one of two).
  // Counting the lines of all three (21) would let that pass for rounding,
  // and the paper would say so.
  const many = await sale(
    '2028-08-10',
    [
      [
        100,
        'SR',
        2,
        { setItemDiscountAmount: true, itemDiscountAmount: fyo.pesa(0.6) },
      ],
      [100, 'ZR', 2, 0.1],
      ...Array.from({ length: 6 }, (): Line => [50, 'ZR', 2]),
    ],
    { discountAfterTax: true }
  );
  const before = await noteBefore158(many, '2028-08-11');
  const completing = await creditNote(many, '2028-08-12');
  for (const [doc, what, lines] of [
    [before, 'the old note', 8],
    [completing, 'the note completing it', 5],
  ] as [Invoice, string, number][]) {
    const paper = await totalsOf(doc.name!, 'en', 'Standard-rated supplies');
    t.deepEqual(
      [
        paper.rows.slice(0, 2),
        paper.sg.totalBeforeDiscount,
        paper.sg.kindsRounded,
      ],
      [
        [
          ['Standard-rated supplies', '-100.00', 0],
          ['Zero-rated supplies', '-400.00', 0],
        ],
        null,
        false,
      ],
      `${what}, 0.20 off on ${lines} lines: the lines’ amounts, and nothing about rounding`
    );
    t.equal(
      await sgRoundingLimit(doc),
      (BigInt(lines) * WHOLE) / 100n,
      `${what}: its own lines only`
    );
  }
  t.end();
});

test('(issue 120) the small line about rounding is on every paper whose types don’t add up to the total, and on no other', (t) => {
  t.deepEqual(
    papers.filter(({ line, off }) => line !== off),
    [],
    `${papers.length} papers`
  );
  t.ok(
    papers.some(({ off }) => off) && papers.some(({ off }) => !off),
    'with and without'
  );
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
