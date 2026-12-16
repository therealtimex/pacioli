/**
 * Issue 120, w1216 follow-up: a line at 100% discount beside a normal line,
 * read by the three Singapore readers: the GST F5 (agent-tools/tools/
 * sgGstF5.ts, get_gst_f5_return), the tax invoice (agent-tools/print/
 * sgTaxInvoice.ts, print_document) and InvoiceNow (the strict loader,
 * agent-tools/sgInvoiceNow/document.ts, and the mapper, mapper.ts, as
 * testSgInvoiceNowMapper120 makes a file).
 *
 * Task w1216 (bdd8e9e1b) lets a line take itemDiscountPercent 100; its own
 * spec (models/baseModels/tests/testFullLineDiscountW1216.spec.ts) pins
 * that such a line posts no tax and no net income, before and after tax,
 * and that beside an undiscounted line only that line is taxed. Earlier sg
 * probes used only a whole-document 100% off. Here each document has one
 * line of 2 × 100 at 100% and one line of 2 × 100 with none.
 *
 * The figures are worked out by hand from the postings (the ledger), each
 * test pinning those postings first:
 * - A line of 2 × 100 is 200.00. At 100% its discount is all of it: before
 *   tax 200.00 off its amount; after tax 100% of its taxed total (218.00),
 *   of which the 18.00 GST is carved back out (issue 122), so the discount
 *   row posts 200.00 either way and the line's GST base is 0.00.
 * - The other line's GST base is 200.00; at SR's 9% its GST is 18.00.
 * - So a sale posts Sales Income 400.00 Cr (both lines at full amount),
 *   the discount account 200.00 Dr, GST-Output 18.00 Cr, Debtors 218.00 Dr
 *   (218 + 200 = 400 + 18). With the other line on ZR, no GST is posted at
 *   all, and Debtors is 200.00 Dr. A credit note returning all of it posts
 *   the mirror, and a TX purchase the same on GST-Input and Creditors.
 *
 * Each reader is cross-checked against those postings, and against the
 * others where they should agree: the F5's Box 1 is the tax invoice's GST
 * base and InvoiceNow's TaxableAmount, its Box 6 the paper's GST and the
 * file's TaxAmount, which are GST-Output's movement.
 *
 * InvoiceNow and a line of 0.00: the mapper keeps every posted line; it
 * refuses only a line whose net is negative on an invoice (positive on a
 * credit note) or that has no quantity. Nothing in agent-tools/sgInvoiceNow
 * refuses a line, price or TaxSubtotal of 0.00, so the 100% line goes in at
 * LineExtensionAmount 0.00 and PriceAmount 0.00 (net ÷ quantity), with no
 * AllowanceCharge (the discount is already off the line's net), and the
 * file carries no note for it. PINT-SG's own rule on the net price is that
 * it isn't negative; IRAS's Schematron isn't run here (it runs in 3e, as
 * mapper.ts says), so that is read from the mapper, not validated.
 *
 * Read as posted: the sale is read with discounting switched off and on
 * after posting, and each reader gives the same figures (sgGstF5.ts
 * asPosted, which the tax invoice and the loader share).
 *
 * All names, numbers and figures are made up (shared rule 9).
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
import { getPdfEngine } from '../print/pdfEngine';
import { pinnedInputsOf } from '../sgInvoiceNow/binding';
import { invoiceNowDocumentOf } from '../sgInvoiceNow/document';
import { invoiceNowSalesFile } from '../sgInvoiceNow/mapper';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo();
const who = {
  agentId: 'sg-full-line-120',
  reason: 'issue 120 w1216 follow-up test (synthetic)',
};
let seq = 0;
const k = (s: string) => `sg-full-line-120-${s}-${++seq}`;

const COMPANY = 'Sample Full Line Trading Pte. Ltd. (synthetic)';
const CUSTOMER = 'Sample Full Line Buyer Pte. Ltd. (synthetic)';
const SUPPLIER = 'Sample Full Line Supplier Pte. Ltd. (synthetic)';
const ITEM = 'Sample Full Line Service (synthetic)';
/** Made-up numbers in the shapes of a GST number, a UEN and a Peppol ID. */
const GST_NO = 'M91234567X';
const UEN = '202612345A';
const PEPPOL = '0195:SGUEN202612345A';
const BUYER_GST_NO = 'M81234567Y';
const BUYER_UEN = '202698765B';
/** The discount account, as the other sg specs set it. */
const DISCOUNT = 'Other Income';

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

const discounting = (on: boolean) =>
  write('update_accounting_settings', { enableDiscounting: on });

/** A line: [rate, code, quantity, itemDiscountPercent]. */
type Line = [number, string, number, number];

/** A sale or purchase, posted (as testSgGstF5120's `invoice`). */
async function invoice(
  kind: 'sales' | 'purchase',
  date: string,
  lines: Line[],
  discountAfterTax: boolean
): Promise<Invoice> {
  const sales = kind === 'sales';
  const doc = fyo.doc.getNewDoc(
    sales ? ModelNameEnum.SalesInvoice : ModelNameEnum.PurchaseInvoice,
    {
      party: sales ? CUSTOMER : SUPPLIER,
      date: parseCalendarDate(date),
      discountAfterTax,
      items: lines.map(([rate, tax, quantity, itemDiscountPercent]) => ({
        item: ITEM,
        rate: fyo.pesa(rate),
        quantity,
        tax,
        itemDiscountPercent,
      })),
    } as DocValueMap
  ) as Invoice;
  await doc.runFormulas();
  await doc.sync();
  await doc.submit();
  return doc;
}

/** A credit note returning every line of `original` (as getReturnDoc makes it). */
async function creditNote(original: string, date: string): Promise<Invoice> {
  const sale = (await fyo.doc.getDoc(
    ModelNameEnum.SalesInvoice,
    original
  )) as Invoice;
  const note = withReturnReason(await sale.getReturnDoc()) as Invoice;
  await note.set('date', parseCalendarDate(date));
  await note.runFormulas();
  await note.sync();
  await note.submit();
  return note;
}

/** The document's postings: each account's debit − credit, to the cent. */
async function ledger(name: string): Promise<Record<string, string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Record<string, string>[];
  const out: Record<string, number> = {};
  for (const r of rows)
    out[r.account] =
      (out[r.account] ?? 0) + fyo.pesa(r.debit).sub(r.credit).float;
  return Object.fromEntries(
    Object.entries(out)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([a, v]) => [a, v.toFixed(2)])
  );
}

/** The F5 for a month: Boxes 1 to 9 and 13 as [toEnter, exact], and more. */
async function f5(period: string) {
  const r = (await invokeAgentTool(fyo, 'get_gst_f5_return', { period }))
    .result as Any;
  const box = (n: number) => {
    const b = (r.boxes as Any[]).find((x) => x.box === n);
    return [b.toEnter, b.exact];
  };
  const code = (side: 'sales' | 'purchases', c: string) => {
    const row = (r.byCode[side] as Any[]).find((x) => x.code === c);
    return [row.invoices, row.base, row.gst];
  };
  return {
    r,
    box,
    code,
    tie: (r.tie as Any[]).map((x) => [x.account, x.books, x.difference]),
    discountIssues: (r.issues as Any[]).filter(
      (i) => i.code === 'INVOICE_DISCOUNT_GST'
    ),
  };
}

/** print_document's tax invoice: its model and the strings drawn. */
async function paper(name: string) {
  const r = (
    await invokeAgentTool(fyo, 'print_document', {
      schemaName: ModelNameEnum.SalesInvoice,
      name,
    })
  ).result as Any;
  const texts = (await getPdfEngine().render(r.print, { fontDirs: [] })).texts;
  const sg = r.print.sgTaxInvoice;
  return {
    sg,
    texts,
    warnings: (r.warnings as Any[]).map((w) => w.code),
    /** Each line: [code, amount excluding GST, its discount before tax]. */
    lines: (sg.lines as Any[]).map((l) => [l.code, l.amount, l.discount]),
  };
}

/** The string drawn right after `label` (as testSgTaxInvoice120's `after`). */
const after = (texts: string[], label: string) => {
  const i = texts.indexOf(label);
  return i < 0 ? `(no "${label}")` : texts[i + 1];
};

/** The text of every `<tag …>text</tag>` in `xml`, in order. */
const all = (xml: string, tag: string) =>
  [...xml.matchAll(new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`, 'g'))].map(
    (m) => m[1]
  );
/** The first `<tag>…</tag>` block of `xml`, or ''. */
const block = (xml: string, tag: string) =>
  new RegExp(`<${tag}>[\\s\\S]*?</${tag}>`).exec(xml)?.[0] ?? '';

/** The InvoiceNow file of a posted sale or credit note, read back. */
async function invoiceNow(name: string) {
  const { file: input } = await invoiceNowDocumentOf(
    fyo,
    ModelNameEnum.SalesInvoice,
    name,
    { strict: true }
  );
  const file = invoiceNowSalesFile(
    input,
    await pinnedInputsOf(
      fyo,
      input.lines.map((l) => l.unit)
    )
  );
  const xml = file.xml.toString('utf8');
  const tag = file.documentType === 'CreditNote' ? 'CreditNote' : 'Invoice';
  const lineBlocks = xml.split(`<cac:${tag}Line>`).slice(1);
  return {
    xml,
    refusals: input.refusals.map((x) => x.code),
    notes: file.notes.map((n) => n.code),
    documentType: file.documentType,
    /** Each line: [ID, quantity, LineExtensionAmount, PriceAmount, code]. */
    lines: lineBlocks.map((b) => [
      all(b, 'cbc:ID')[0],
      all(
        b,
        `cbc:${tag === 'CreditNote' ? 'Credited' : 'Invoiced'}Quantity`
      )[0],
      all(b, 'cbc:LineExtensionAmount')[0],
      all(b, 'cbc:PriceAmount')[0],
      all(block(b, 'cac:ClassifiedTaxCategory'), 'cbc:ID')[0],
    ]),
    /** Each TaxSubtotal: [code, TaxableAmount, TaxAmount]. */
    subtotals: xml
      .split('<cac:TaxSubtotal>')
      .slice(1)
      .map((b) => [
        all(block(b, 'cac:TaxCategory'), 'cbc:ID')[0],
        all(b, 'cbc:TaxableAmount')[0],
        all(b, 'cbc:TaxAmount')[0],
      ]),
    /** LineExtension, TaxExclusive, TaxInclusive, Payable. */
    totals: [
      'cbc:LineExtensionAmount',
      'cbc:TaxExclusiveAmount',
      'cbc:TaxInclusiveAmount',
      'cbc:PayableAmount',
    ].map((x) => all(block(xml, 'cac:LegalMonetaryTotal'), x)[0]),
    allowances: (xml.match(/AllowanceCharge/g) ?? []).length,
  };
}

/** SR 2 × 100 at 100% beside SR 2 × 100 (the sale), or ZR (the mixed one). */
const FULL_LINE: Line = [100, 'SR', 2, 100];
const PLAIN = (code: string): Line => [100, code, 2, 0];

test('setup: a GST-registered Singapore company on its own chart, discounting on, a customer with a UEN, a GST number and an address, a supplier, an item', async (t) => {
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
  await write('create_party', { name: SUPPLIER, role: 'Supplier' });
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

test('(issue 120, w1216 follow-up) a sale of SR 2 × 100 at 100% beside SR 2 × 100, before tax (2026-03) and after tax (2026-04), posts Sales Income 400.00 Cr, the discount 200.00 Dr, GST-Output 18.00 Cr and Debtors 218.00 Dr', async (t) => {
  for (const [key, date, afterTax] of [
    ['before', '2026-03-10', false],
    ['after', '2026-04-10', true],
  ] as [string, string, boolean][]) {
    const doc = await invoice(
      'sales',
      date,
      [FULL_LINE, PLAIN('SR')],
      afterTax
    );
    names[key] = doc.name!;
    t.deepEqual(
      ((doc.items ?? []) as Doc[]).map((i) => i.itemDiscountPercent),
      [100, 0],
      `${key} tax: the first line keeps 100%`
    );
    // The ground truth every reader below is checked against: the 100%
    // line's 200.00 credited to income is all debited back by the discount
    // row; only the other line's 200.00 is taxed, 9% of it 18.00.
    t.deepEqual(
      await ledger(doc.name!),
      {
        Debtors: '218.00',
        'GST-Output': '-18.00',
        [DISCOUNT]: '200.00',
        'Sales Income': '-400.00',
      },
      `${key} tax: Debtors 218.00 Dr, GST-Output 18.00 Cr, ${DISCOUNT} 200.00 Dr, Sales Income 400.00 Cr`
    );
    t.equal(doc.grandTotal!.float, 218, `${key} tax: grand total 218.00`);
  }
  t.end();
});

test('(issue 120, w1216 follow-up) the GST F5 of each sale: Box 1 200, Box 4 200, Box 6 18.00, Box 8 18.00 payable, Box 13 200; SR 200.00 and 18.00 by code; the tie even; no discount issue; discounting switched off or on', async (t) => {
  try {
    for (const on of [false, true]) {
      await discounting(on);
      for (const period of ['2026-03', '2026-04']) {
        const r = await f5(period);
        const when = `${period} (${
          period === '2026-03' ? 'before' : 'after'
        } tax), discounting ${on ? 'on' : 'off'}`;
        // Box 1: SR at the discounted price, the 100% line's base 0.00
        // and the other's 200.00 (the ledger's 18.00 GST at 9%). Box 6:
        // GST-Output's movement, 18.00 Cr. Box 13: Sales Income 400.00 Cr
        // less the 200.00 debited to Other Income (an income account).
        t.deepEqual(
          [1, 2, 4, 5, 6, 7, 8, 13].map((n) => r.box(n)),
          [
            ['200', '200.00'],
            ['0', '0.00'],
            ['200', '200.00'],
            ['0', '0.00'],
            ['18.00', '18.00'],
            ['0.00', '0.00'],
            ['18.00', '18.00'],
            ['200', '200.00'],
          ],
          `${when}: Box 1 200, Box 4 200, Box 6 18.00, Box 8 18.00, Box 13 200`
        );
        t.deepEqual(
          [r.r.box8Direction, r.code('sales', 'SR'), r.tie, r.discountIssues],
          [
            'payable',
            [1, '200.00', '18.00'],
            [
              ['GST-Output', '18.00', '0.00'],
              ['GST-Input', '0.00', '0.00'],
            ],
            [],
          ],
          `${when}: payable; SR one invoice, 200.00 and 18.00; GST-Output 18.00 in the books, no difference; no INVOICE_DISCOUNT_GST`
        );
      }
    }
  } finally {
    await discounting(true);
  }
  t.end();
});

test('(issue 120, w1216 follow-up) the tax invoice of each sale: before tax the 100% line at 0.00 with Discount 200.00; after tax both lines at 200.00 and a Discount of 200.00 before GST; Total excluding GST 200.00, GST 9% 18.00 on 200.00 (Box 1 and Box 6), Total including GST 218.00; discounting switched off or on', async (t) => {
  try {
    for (const on of [false, true]) {
      await discounting(on);
      const when = `discounting ${on ? 'on' : 'off'}`;
      const b = await paper(names.before);
      // Before tax, the line's amount excluding GST is its 200.00 less its
      // own 200.00 discount; the other line's is 200.00.
      t.deepEqual(
        [b.lines, b.sg.discount, b.sg.kinds],
        [
          [
            ['SR', '0.00', '200.00'],
            ['SR', '200.00', null],
          ],
          null,
          [],
        ],
        `before tax, ${when}: line 1 0.00 less its Discount 200.00, line 2 200.00; no invoice-level discount; one kind`
      );
      t.ok(b.texts.includes('Discount 200.00'), 'the line’s discount drawn');
      // After tax, the paper shows each line's full amount and the
      // discount once, before GST, at what it posted less its carved GST
      // (getCarvedTotalDiscount: 218.00 − 18.00): the discount row's
      // 200.00 Dr in the ledger.
      const a = await paper(names.after);
      t.deepEqual(
        [a.lines, a.sg.discount, a.sg.kinds],
        [
          [
            ['SR', '200.00', null],
            ['SR', '200.00', null],
          ],
          { amount: '200.00', applies: 'beforeGst' },
          [],
        ],
        `after tax, ${when}: both lines 200.00; a Discount of 200.00 before GST`
      );
      t.equal(after(a.texts, 'Discount'), '200.00', 'drawn as "Discount"');
      for (const [p, key] of [
        [b, 'before'],
        [a, 'after'],
      ] as [Any, string][]) {
        // GST 9% on 200.00 (Box 1's 200.00) is 18.00 (Box 6, GST-Output's
        // 18.00 Cr); 200.00 + 18.00 = 218.00, Debtors' 218.00 Dr.
        t.deepEqual(
          [p.sg.gst, p.sg.totals, p.warnings],
          [
            [{ rate: 9, base: '200.00', amount: '18.00' }],
            {
              excludingGst: '200.00',
              gst: '18.00',
              includingGst: '218.00',
              amountPayable: null,
            },
            [],
          ],
          `${key} tax, ${when}: GST 9% on 200.00 is 18.00, totals 200.00, 18.00 and 218.00, nothing lacking`
        );
        t.deepEqual(
          ['Total excluding GST', 'GST 9%', 'Total including GST (SGD)'].map(
            (x) => after(p.texts, x)
          ),
          ['200.00', '18.00', '218.00'],
          `${key} tax, ${when}: as drawn`
        );
      }
    }
  } finally {
    await discounting(true);
  }
  t.end();
});

test('(issue 120, w1216 follow-up) InvoiceNow of each sale: the 100% line kept at LineExtensionAmount 0.00 and PriceAmount 0.00, the other at 200.00 and 100.00; SR TaxSubtotal 200.00 and 18.00; totals 200.00, 200.00, 218.00, 218.00; no allowance, refusal or note; the same bytes with discounting off or on', async (t) => {
  const bytes: Record<string, string[]> = { before: [], after: [] };
  try {
    for (const on of [false, true]) {
      await discounting(on);
      for (const key of ['before', 'after']) {
        const f = await invoiceNow(names[key]);
        bytes[key].push(f.xml);
        const when = `${key} tax, discounting ${on ? 'on' : 'off'}`;
        // Each line's net is its F5 base (0.00 and 200.00), its price that
        // net ÷ 2; the TaxSubtotal is the F5's SR part (Box 1 200.00, Box
        // 6 18.00), and the totals its sums: 218.00, Debtors' 218.00 Dr.
        t.deepEqual(
          {
            refusals: f.refusals,
            notes: f.notes,
            documentType: f.documentType,
            lines: f.lines,
            subtotals: f.subtotals,
            totals: f.totals,
            allowances: f.allowances,
          },
          {
            refusals: [],
            notes: [],
            documentType: 'Invoice',
            lines: [
              ['1', '2', '0.00', '0.00', 'SR'],
              ['2', '2', '200.00', '100.00', 'SR'],
            ],
            subtotals: [['SR', '200.00', '18.00']],
            totals: ['200.00', '200.00', '218.00', '218.00'],
            allowances: 0,
          },
          `${when}: line 1 0.00 at 0.00, line 2 200.00 at 100.00; SR 200.00 and 18.00; 200.00, 200.00, 218.00, 218.00`
        );
      }
    }
  } finally {
    await discounting(true);
  }
  t.deepEqual(
    [bytes.before[0] === bytes.before[1], bytes.after[0] === bytes.after[1]],
    [true, true],
    'the same bytes read with discounting off and on'
  );
  t.end();
});

test('(issue 120, w1216 follow-up) SR 2 × 100 at 100% beside ZR 2 × 100, before tax (2026-05) and after (2026-06): no GST posted, Debtors 200.00; F5 Box 1 0, Box 2 200, Box 4 200, Boxes 6 and 8 0.00 (nil); the paper GST 9% on 0.00 is 0.00, total 200.00; InvoiceNow SR 0.00 and 0.00, ZR 200.00', async (t) => {
  for (const [key, date, afterTax] of [
    ['mixedBefore', '2026-05-10', false],
    ['mixedAfter', '2026-06-10', true],
  ] as [string, string, boolean][]) {
    const doc = await invoice(
      'sales',
      date,
      [FULL_LINE, PLAIN('ZR')],
      afterTax
    );
    names[key] = doc.name!;
    const when = afterTax ? 'after tax' : 'before tax';
    // The SR line's base is 0.00, so 9% of it is 0.00; ZR charges none: no
    // GST row at all. 200.00 + 200.00 = 400.00.
    t.deepEqual(
      await ledger(doc.name!),
      {
        Debtors: '200.00',
        [DISCOUNT]: '200.00',
        'Sales Income': '-400.00',
      },
      `${when}: Debtors 200.00 Dr, ${DISCOUNT} 200.00 Dr, Sales Income 400.00 Cr; nothing on GST-Output`
    );

    const r = await f5(date.slice(0, 7));
    t.deepEqual(
      [[1, 2, 4, 6, 8].map((n) => r.box(n)), r.r.box8Direction],
      [
        [
          ['0', '0.00'],
          ['200', '200.00'],
          ['200', '200.00'],
          ['0.00', '0.00'],
          ['0.00', '0.00'],
        ],
        'nil',
      ],
      `${when}: Box 1 0 (the SR line's base), Box 2 200 (ZR), Box 4 200, Box 6 0.00 and Box 8 0.00, nil`
    );
    t.deepEqual(
      [r.code('sales', 'SR'), r.code('sales', 'ZR'), r.discountIssues],
      [[1, '0.00', '0.00'], [1, '200.00', '0.00'], []],
      `${when}: by code, SR 0.00 and 0.00 (its invoice counted), ZR 200.00; no discount issue`
    );

    const p = await paper(doc.name!);
    // The GST row's base is the SR line's GST base, 0.00 (Box 1). The
    // kinds are the lines' amounts as the paper shows them: before tax
    // after the line's own discount (0.00); after tax at full amount
    // (200.00), the discount then shown once before GST, so the
    // Standard-rated subtotal isn't Box 1 there (the paper's way with any
    // discount after tax), while the GST base is.
    t.deepEqual(
      {
        lines: p.lines,
        kinds: p.sg.kinds,
        discount: p.sg.discount,
        gst: p.sg.gst,
        totals: p.sg.totals,
      },
      {
        lines: afterTax
          ? [
              ['SR', '200.00', null],
              ['ZR', '200.00', null],
            ]
          : [
              ['SR', '0.00', '200.00'],
              ['ZR', '200.00', null],
            ],
        kinds: [
          { kind: 'standard', amount: afterTax ? '200.00' : '0.00' },
          { kind: 'zero', amount: '200.00' },
        ],
        discount: afterTax ? { amount: '200.00', applies: 'beforeGst' } : null,
        gst: [{ rate: 9, base: '0.00', amount: '0.00' }],
        totals: {
          excludingGst: '200.00',
          gst: '0.00',
          includingGst: '200.00',
          amountPayable: null,
        },
      },
      `${when}: Standard-rated ${
        afterTax ? '200.00 less a Discount of 200.00' : '0.00'
      }, Zero-rated 200.00; GST 9% on 0.00 is 0.00; 200.00 in all`
    );
    t.equal(
      after(p.texts, 'GST 9% on 0.00'),
      '0.00',
      `${when}: drawn "GST 9% on 0.00", 0.00`
    );

    const f = await invoiceNow(doc.name!);
    t.deepEqual(
      [f.refusals, f.notes, f.lines, f.subtotals, f.totals, f.allowances],
      [
        [],
        [],
        [
          ['1', '2', '0.00', '0.00', 'SR'],
          ['2', '2', '200.00', '100.00', 'ZR'],
        ],
        [
          ['SR', '0.00', '0.00'],
          ['ZR', '200.00', '0.00'],
        ],
        ['200.00', '200.00', '200.00', '200.00'],
        0,
      ],
      `${when}: the SR line kept at 0.00 with an SR TaxSubtotal of 0.00 and 0.00 (Box 1), ZR 200.00 (Box 2); 200.00 payable`
    );
  }
  t.end();
});

test('(issue 120, w1216 follow-up) a credit note returning all of each sale (2026-07 for the before-tax one, 2026-08 for the after-tax one): the mirror posted; F5 Box 1 −200, Box 6 −18.00, Box 8 −18.00 claimable; the paper −200.00, GST −18.00, −218.00; InvoiceNow a CreditNote of 0.00 and 200.00, SR 200.00 and 18.00', async (t) => {
  for (const [key, of, date] of [
    ['noteBefore', 'before', '2026-07-10'],
    ['noteAfter', 'after', '2026-08-10'],
  ] as [string, string, string][]) {
    const note = await creditNote(names[of], date);
    names[key] = note.name!;
    const when = `the credit note on the ${of}-tax sale`;
    t.deepEqual(
      await ledger(note.name!),
      {
        Debtors: '-218.00',
        'GST-Output': '18.00',
        [DISCOUNT]: '-200.00',
        'Sales Income': '400.00',
      },
      `${when}: Debtors 218.00 Cr, GST-Output 18.00 Dr, ${DISCOUNT} 200.00 Cr, Sales Income 400.00 Dr`
    );

    const r = await f5(date.slice(0, 7));
    t.deepEqual(
      [
        [1, 4, 6, 8].map((n) => r.box(n)),
        r.r.box8Direction,
        r.code('sales', 'SR'),
        r.discountIssues,
      ],
      [
        [
          ['-200', '-200.00'],
          ['-200', '-200.00'],
          ['-18.00', '-18.00'],
          ['-18.00', '-18.00'],
        ],
        'claimable',
        [1, '-200.00', '-18.00'],
        [],
      ],
      `${when}: Box 1 −200, Box 4 −200, Box 6 −18.00, Box 8 −18.00 claimable; SR −200.00 and −18.00`
    );

    const p = await paper(note.name!);
    t.deepEqual(
      {
        lines: p.lines,
        discount: p.sg.discount,
        gst: p.sg.gst,
        totals: p.sg.totals,
        warnings: p.warnings,
      },
      {
        lines:
          of === 'before'
            ? [
                ['SR', '0.00', '-200.00'],
                ['SR', '-200.00', null],
              ]
            : [
                ['SR', '-200.00', null],
                ['SR', '-200.00', null],
              ],
        discount:
          of === 'before' ? null : { amount: '-200.00', applies: 'beforeGst' },
        gst: [{ rate: 9, base: '-200.00', amount: '-18.00' }],
        totals: {
          excludingGst: '-200.00',
          gst: '-18.00',
          includingGst: '-218.00',
          amountPayable: null,
        },
        warnings: [],
      },
      `${when}: ${
        of === 'before'
          ? 'line 1 0.00 less its Discount −200.00'
          : 'both lines −200.00 and a Discount of −200.00 before GST'
      }; GST 9% on −200.00 is −18.00; −218.00`
    );

    const f = await invoiceNow(note.name!);
    t.deepEqual(
      [
        f.documentType,
        f.refusals,
        f.notes,
        f.lines,
        f.subtotals,
        f.totals,
        f.allowances,
      ],
      [
        'CreditNote',
        [],
        [],
        [
          ['1', '2', '0.00', '0.00', 'SR'],
          ['2', '2', '200.00', '100.00', 'SR'],
        ],
        [['SR', '200.00', '18.00']],
        ['200.00', '200.00', '218.00', '218.00'],
        0,
      ],
      `${when}: magnitudes, line 1 0.00 at 0.00 kept, line 2 200.00 at 100.00; SR 200.00 and 18.00; 218.00`
    );
  }
  t.end();
});

test('(issue 120, w1216 follow-up) a purchase of TX 2 × 100 at 100% beside TX 2 × 100, before tax (2026-09) and after (2026-10): GST-Input 18.00 Dr, Creditors 218.00 Cr; F5 Box 5 200, Box 7 18.00, Box 8 −18.00 claimable; TX 200.00 and 18.00', async (t) => {
  for (const [date, afterTax] of [
    ['2026-09-10', false],
    ['2026-10-10', true],
  ] as [string, boolean][]) {
    const doc = await invoice(
      'purchase',
      date,
      [
        [100, 'TX', 2, 100],
        [100, 'TX', 2, 0],
      ],
      afterTax
    );
    const when = afterTax ? 'after tax' : 'before tax';
    // The purchase's mirror of the sale: the expense 400.00 Dr, the
    // discount 200.00 Cr, GST-Input 9% of 200.00 Dr, Creditors 218.00 Cr.
    t.deepEqual(
      await ledger(doc.name!),
      {
        Creditors: '-218.00',
        'GST-Input': '18.00',
        'Legal and Professional Fees': '400.00',
        [DISCOUNT]: '-200.00',
      },
      `${when}: Creditors 218.00 Cr, GST-Input 18.00 Dr, the expense 400.00 Dr, ${DISCOUNT} 200.00 Cr`
    );
    const r = await f5(date.slice(0, 7));
    t.deepEqual(
      [
        [1, 5, 6, 7, 8].map((n) => r.box(n)),
        r.r.box8Direction,
        r.code('purchases', 'TX'),
        r.tie,
        r.discountIssues,
      ],
      [
        [
          ['0', '0.00'],
          ['200', '200.00'],
          ['0.00', '0.00'],
          ['18.00', '18.00'],
          ['-18.00', '-18.00'],
        ],
        'claimable',
        [1, '200.00', '18.00'],
        [
          ['GST-Output', '0.00', '0.00'],
          ['GST-Input', '18.00', '0.00'],
        ],
        [],
      ],
      `${when}: Box 5 200 (the 100% line's base 0.00), Box 7 18.00, Box 8 −18.00 claimable; TX 200.00 and 18.00; the tie even`
    );
  }
  t.end();
});

test('close the company', async (t) => {
  await fyo.close();
  t.end();
});
