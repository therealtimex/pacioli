/**
 * What a document prints (#6) on a synthetic Indian company: the print model
 * of a draft, a posted sales invoice, a receipt, a credit note and a
 * cancelled purchase invoice. It holds the stored values only (checked
 * against the document view and the ledger), the watermark by status, and
 * the party's and company's addresses with their printable lines (#10).
 */
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { AGENT_TOOLS } from '../registry';
import { handleViewRequest } from '../viewHttp';
import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { PDFDocument } from 'pdf-lib';
import {
  BUNDLED_FONT_DIR,
  getPdfEngine,
  pdfLibEngine,
  setPdfEngine,
} from '../print/pdfEngine';
import { printModel } from '../print/printModel';
import { printPdf } from '../tools/print';

const APPROVER_TOKEN = 'test-approver-token-printmodel-01234';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const who = { agentId: 'print-agent', reason: 'print test' };
let seq = 0;
const k = (label: string) => `print-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}
const fieldOf = (err: AgentToolError) =>
  (err.details?.field as string | undefined) ??
  (err.details?.issues as { field: string }[] | undefined)?.[0]?.field;

async function decide(id: string) {
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}

async function approved(
  tool: 'submit_document' | 'cancel_document',
  schemaName: string,
  name: string
) {
  const req = await run('request_approval', {
    idempotencyKey: k('r'),
    ...who,
    schemaName,
    name,
    ...(tool === 'cancel_document' ? { action: 'cancel' } : {}),
  });
  await decide(req.approval.id);
  return run(tool, { idempotencyKey: k('s'), ...who, schemaName, name });
}

/** The read's tax rows as the print gives them: one per account and rate. */
const perRate = (taxes: Any[]) =>
  taxes.flatMap((x) =>
    (x.rates as Any[])
      .filter(
        (p, _, all) =>
          all.length === 1 || p.rate !== 0 || Number(p.amount) !== 0
      )
      .map((p) => ({ account: x.account, rate: p.rate, amount: p.amount }))
  );
const print = (schemaName: string, name: string) =>
  run('get_print_data', { schemaName, name });

async function pdfTexts(schemaName: string, name: string) {
  const model = await printModel(fyo, schemaName as Any, name);
  const out = await getPdfEngine().render(model, { fontDirs: [] });
  return { model, out };
}

async function documentView(schemaName: string, name: string) {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: 'document',
      params: { schemaName, name },
      query: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
  return out.payload.document;
}

async function ledger(name: string) {
  return (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as { account: string; debit: string; credit: string }[];
}

const CUSTOMER_ADDRESS = {
  addressLine1: '12 Test Road',
  city: 'Bengaluru',
  state: 'Karnataka',
  postalCode: '560001',
  country: 'India',
};

test('setup: parties with contacts, items, the company contact', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  for (const [name, role] of [
    ['Print Customer', 'Customer'],
    ['Print Supplier', 'Supplier'],
  ]) {
    await run('create_party', { idempotencyKey: k('p'), ...who, name, role });
  }
  for (const name of ['Print Widget', 'Print Gadget']) {
    await run('create_item', {
      idempotencyKey: k('i'),
      ...who,
      name,
      for: 'Both',
      itemType: 'Service',
      incomeAccount: 'Sales',
      expenseAccount: 'Cost of Goods Sold',
      tax: null,
      rate: '100',
    });
  }
  await run('update_accounting_settings', {
    idempotencyKey: k('s'),
    ...who,
    enablePartialPayment: true,
  });
  await run('set_party_contact', {
    idempotencyKey: k('c'),
    ...who,
    party: 'Print Customer',
    email: 'buyer@print.example',
    phone: '+91 80 0000 0000',
    address: CUSTOMER_ADDRESS,
  });
  await run('set_company_contact', {
    idempotencyKey: k('c'),
    ...who,
    email: 'books@company.example',
    address: {
      addressLine1: '1 Sample Street',
      city: 'Mumbai',
      state: 'Maharashtra',
      postalCode: '400001',
      country: 'India',
    },
  });
  t.pass('ready');
});

let invoice = '';
/** #120 print sweep 1: the receipt below as master caef1969 draws it. */
const RECEIPT_TEXTS_MASTER: string[] = [
  'Receipt',
  'PAY-1001',
  'Date: 2026-07-05',
  'Status: Posted',
  'Currency: INR',
  'From',
  'Test Company',
  '1 Sample Street',
  'Mumbai 400001',
  'Maharashtra',
  'India',
  'Email: books@company.example',
  'Received from',
  'Print Customer',
  '12 Test Road',
  'Bengaluru 560001',
  'Karnataka',
  'India',
  'Email: buyer@print.example',
  'Phone: +91 80 0000 0000',
  'Amount',
  '50.00 INR',
  'Method',
  'Cash',
  'Cleared',
  '2026-07-06',
  'Settles',
  'SINV-1001',
  '50.00',
];

test('a draft prints with a DRAFT watermark and its own values', async (t) => {
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Print Customer',
    date: '2026-07-01',
    items: [
      { item: 'Print Widget', quantity: 3, rate: '33.33', tax: 'GST-18' },
      { item: 'Print Gadget', quantity: 1, rate: '19.99', tax: 'GST-5' },
    ],
  });
  invoice = d.name;
  const m = await print('SalesInvoice', d.name);
  t.deepEqual(
    [m.title, m.status, m.watermark],
    ['Sales Invoice', 'draft', 'DRAFT'],
    'a draft: DRAFT'
  );
  t.deepEqual(
    m.lines.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    d.items.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    'lines as drafted'
  );
  // gst1 (Refs #175): GST-18 and GST-5 share CGST and SGST; the print has
  // a row per account and rate, the read's `rates` (its `rate` is null).
  t.deepEqual(m.taxes, perRate(d.taxes), 'tax rows as drafted, per rate');
  t.deepEqual(
    m.taxes.map((x: Any) => [x.account, x.rate]),
    [
      ['CGST', 2.5],
      ['CGST', 9],
      ['SGST', 2.5],
      ['SGST', 9],
    ],
    "each rate of the lines, not the first line's alone"
  );
  t.deepEqual(
    d.taxes.map((x: Any) => [x.account, x.rate]),
    [
      ['CGST', null],
      ['SGST', null],
    ],
    "the read's row rate is null when its lines' rates differ"
  );
  t.deepEqual(
    [m.totals.netTotal, m.totals.grandTotal, m.totals.outstanding],
    [d.netTotal, d.grandTotal, null],
    'totals; nothing outstanding on a draft'
  );
  t.equal(m.contentHash, d.contentHash, 'the content hash approvals sign');
  t.equal(m.currency, 'INR');
  t.deepEqual(
    m.numberStyle,
    { locale: 'en-IN', decimals: 2 },
    'India: en-IN, 2 places'
  );
  t.equal(m.exchangeRate, null, 'company currency: no rate');
  t.end();
});

test('posted: no watermark, exactly the posted values and the addresses', async (t) => {
  await approved('submit_document', 'SalesInvoice', invoice);
  const m = await print('SalesInvoice', invoice);
  t.deepEqual([m.status, m.watermark], ['submitted', null], 'no watermark');

  const doc = await documentView('SalesInvoice', invoice);
  t.deepEqual(
    m.lines.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    doc.items.map((l: Any) => [l.item, l.quantity, l.rate, l.amount, l.tax]),
    'lines = the posted document'
  );
  t.deepEqual(m.taxes, perRate(doc.taxes), 'tax rows = the posted document');
  t.deepEqual(
    [m.totals.netTotal, m.totals.grandTotal, m.totals.outstanding],
    [doc.netTotal, doc.grandTotal, doc.outstandingAmount],
    'totals = the posted document'
  );
  t.equal(m.contentHash, doc.contentHash);

  // And the ledger: the receivable carries the grand total, each tax
  // account its row.
  const rows = await ledger(invoice);
  const debtors = rows.filter((r) => r.account === 'Debtors');
  t.equal(
    Number(debtors[0].debit).toFixed(2),
    m.totals.grandTotal,
    'grand total = the receivable debit'
  );
  for (const account of new Set((m.taxes as Any[]).map((x) => x.account))) {
    const moved = rows
      .filter((r) => r.account === account)
      .reduce((s, r) => s + Number(r.credit) - Number(r.debit), 0);
    const printed = (m.taxes as Any[])
      .filter((x) => x.account === account)
      .reduce((s, x) => s + Number(x.amount), 0);
    t.equal(moved.toFixed(2), printed.toFixed(2), `${account} = the ledger`);
  }

  t.deepEqual(
    [m.party.name, m.party.email, m.party.phone],
    ['Print Customer', 'buyer@print.example', '+91 80 0000 0000'],
    'the party'
  );
  t.deepEqual(
    m.party.address.lines,
    ['12 Test Road', 'Bengaluru 560001', 'Karnataka', 'India'],
    'the party address in India’s order'
  );
  t.equal(m.party.addressSource, 'snapshot', 'as issued (#50)');
  t.equal(m.company.addressSource, 'snapshot');
  t.deepEqual(
    [m.company.name, m.company.email, m.company.address.formatted],
    [
      'Test Company',
      'books@company.example',
      '1 Sample Street, Mumbai 400001, Maharashtra, India',
    ],
    'the company, from Print Settings'
  );
  t.end();
});

test('a receipt, a credit note and a cancelled purchase invoice', async (t) => {
  const inv = await print('SalesInvoice', invoice);
  const pay = await run('create_draft_payment', {
    idempotencyKey: k('pay'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice,
    amount: '50.00',
    date: '2026-07-05',
    cashAccount: 'Cash',
    paymentMethod: 'Cash',
    clearanceDate: '2026-07-06',
  });
  const payName = pay.payment.name;
  t.equal((await print('Payment', payName)).watermark, 'DRAFT');
  await approved('submit_document', 'Payment', payName);
  const p = await print('Payment', payName);
  t.deepEqual(
    [p.title, p.watermark, p.payment.paymentType, p.payment.amount],
    ['Receipt', null, 'Receive', '50.00'],
    'a posted receipt'
  );
  t.deepEqual(
    p.payment.for,
    [
      {
        referenceType: 'SalesInvoice',
        referenceName: invoice,
        amount: '50.00',
      },
    ],
    'what it settles'
  );
  t.equal(p.party.name, 'Print Customer');
  t.deepEqual([p.lines, p.taxes, p.totals], [[], [], null], 'no invoice parts');
  t.equal(p.payment.clearanceDate, '2026-07-06', 'the clearance date');
  const pt = await pdfTexts('Payment', payName);
  t.ok(
    pt.out.texts.includes('Cleared') && pt.out.texts.includes('2026-07-06'),
    'printed'
  );
  // #120 print sweep 1: the GST Reg. No. row is a registered Singapore
  // company's Receipt's; an Indian company's prints as master caef1969's
  // print code draws it (this test run with that code and PS1_DUMP=1).
  if (process.env.PS1_DUMP)
    // eslint-disable-next-line no-console
    console.log(`PS1_DUMP ${JSON.stringify(pt.out.texts)}`);
  t.deepEqual(
    [
      'sgPaymentReceipt' in p,
      'sgPaymentReceipt' in pt.model,
      pt.out.texts.filter((x) => x.startsWith('GST Reg. No.')),
    ],
    [false, false, []],
    '#120 print sweep 1: not a Singapore company: no sgPaymentReceipt key, no GST Reg. No. row'
  );
  t.deepEqual(
    pt.out.texts,
    RECEIPT_TEXTS_MASTER,
    '#120 print sweep 1: the receipt’s PDF text as on master'
  );
  const after = await print('SalesInvoice', invoice);
  t.equal(
    (Number(inv.totals.grandTotal) - 50).toFixed(2),
    after.totals.outstanding,
    'the invoice now prints what is still owed'
  );

  const cn = await run('create_draft_credit_note', {
    returnReason: 'Goods returned (test)',
    idempotencyKey: k('cn'),
    ...who,
    invoiceType: 'SalesInvoice',
    invoice,
    date: '2026-07-06',
    lines: [{ item: 'Print Gadget', quantity: 1 }],
  });
  await approved('submit_document', 'SalesInvoice', cn.name);
  const c = await print('SalesInvoice', cn.name);
  t.deepEqual(
    [c.title, c.returnAgainst, c.lines[0].quantity],
    ['Credit Note', invoice, -1],
    'a credit note names its invoice'
  );
  t.equal(
    c.totals.grandTotal,
    (await documentView('SalesInvoice', cn.name)).grandTotal
  );

  const bill = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Print Supplier',
    date: '2026-07-07',
    items: [{ item: 'Print Widget', quantity: 2, rate: '41.17', tax: null }],
  });
  await approved('submit_document', 'PurchaseInvoice', bill.name);
  await approved('cancel_document', 'PurchaseInvoice', bill.name);
  const b = await print('PurchaseInvoice', bill.name);
  t.deepEqual(
    [b.title, b.status, b.watermark, b.totals.grandTotal],
    ['Purchase Invoice', 'cancelled', 'CANCELLED', '82.34'],
    'a cancelled bill: CANCELLED'
  );
  t.equal(b.party.address, null, 'a party without an address');
  t.equal(b.party.addressSource, null);
  t.end();
});

test('an address changed after posting: the invoice prints the one issued (#50)', async (t) => {
  await run('set_party_contact', {
    idempotencyKey: k('c'),
    ...who,
    party: 'Print Customer',
    address: { ...CUSTOMER_ADDRESS, addressLine1: '14 Test Road' },
  });
  const m = await print('SalesInvoice', invoice);
  t.equal(
    m.party.address.lines[0],
    '12 Test Road',
    'the address it was issued with'
  );
  t.equal(m.party.addressSource, 'snapshot');
  const { out } = await pdfTexts('SalesInvoice', invoice);
  t.ok(out.texts.includes('12 Test Road'), 'the PDF prints it');
  t.notOk(out.texts.includes('14 Test Road'), 'not the new one');

  // A draft follows the live address.
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Print Customer',
    date: '2026-07-11',
    items: [{ item: 'Print Widget', quantity: 1, rate: '10', tax: null }],
  });
  const dm = await print('SalesInvoice', d.name);
  t.deepEqual(
    [dm.party.address.lines[0], dm.party.addressSource],
    ['14 Test Road', 'current'],
    'a draft: the current address'
  );
  t.end();
});

test('a line entered in another unit prints as entered (#17, #51)', async (t) => {
  await run('create_unit', {
    idempotencyKey: k('u'),
    ...who,
    name: 'Box',
    whole: true,
  });
  await run('set_item_units', {
    idempotencyKey: k('u'),
    ...who,
    item: 'Print Gadget',
    conversions: [{ unit: 'Box', factor: 12 }],
  });
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Print Customer',
    date: '2026-07-12',
    items: [
      {
        item: 'Print Gadget',
        unit: 'Box',
        quantity: 2,
        rate: '123.45',
        tax: null,
      },
      { item: 'Print Widget', quantity: 1, rate: '10', tax: null },
    ],
  });
  const m = await print('SalesInvoice', d.name);
  t.deepEqual(
    [m.lines[0].quantity, m.lines[0].unit, m.lines[0].rate, m.lines[0].amount],
    [24, 'Unit', '10.2875', '246.90'],
    'the stored (stock) figures'
  );
  t.deepEqual(
    m.lines[0].entered,
    { unit: 'Box', quantity: 2, rate: '123.45', conversionFactor: 12 },
    'as entered'
  );
  t.equal(m.lines[1].entered, null, 'a stock-unit line: none');
  const { out } = await pdfTexts('SalesInvoice', d.name);
  for (const s of [
    '2 Box',
    '123.45',
    '246.90',
    '= 24 Unit at 10.2875 (1 Box = 12 Unit)',
  ])
    t.ok(out.texts.includes(s), `draws "${s}"`);
  t.notOk(out.texts.includes('24 Unit'), 'not the stock quantity as the line');
  t.end();
});

test('the PDF: watermarks, and every posted value drawn', async (t) => {
  // The posted invoice: no watermark; each line, tax row and total drawn.
  const { model, out } = await pdfTexts('SalesInvoice', invoice);
  t.notOk(out.texts.includes('DRAFT'), 'no DRAFT on a posted invoice');
  for (const l of model.lines as Any[]) {
    for (const v of [l.rate, l.amount])
      t.ok(out.texts.includes(v), `line ${v}`);
  }
  for (const x of model.taxes as Any[])
    t.ok(out.texts.includes(x.amount), `tax ${x.amount}`);
  for (const v of [
    model.totals!.netTotal,
    model.totals!.grandTotal,
    model.totals!.outstanding!,
  ])
    t.ok(out.texts.includes(v), `total ${v}`);
  for (const line of model.party!.address!.lines)
    t.ok(out.texts.includes(line), `address "${line}"`);
  const pdf = await PDFDocument.load(out.bytes);
  t.equal(pdf.getPageCount(), out.pages, 'a valid PDF');

  // A draft and a cancelled bill carry their watermark on every page.
  const draft = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: 'Print Customer',
    date: '2026-07-08',
    items: [
      { item: 'Print Widget', quantity: 1, rate: '10', tax: null },
      { item: 'Print Gadget', quantity: 2, rate: '10', tax: null },
    ],
  });
  const d = await pdfTexts('SalesInvoice', draft.name);
  t.equal(
    d.out.texts.filter((x) => x === 'DRAFT').length,
    d.out.pages,
    'DRAFT on each page'
  );
  const bills = (await fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['name'],
    filters: { cancelled: true },
  })) as { name: string }[];
  const c = await pdfTexts('PurchaseInvoice', bills[0].name);
  t.ok(c.out.texts.includes('CANCELLED'), 'CANCELLED on a cancelled bill');
  t.end();
});

test('a long invoice runs onto more pages', async (t) => {
  const many = await run('create_draft_purchase_invoice', {
    idempotencyKey: k('pi'),
    ...who,
    party: 'Print Supplier',
    date: '2026-07-09',
    items: [
      {
        item: 'Print Widget',
        quantity: 1,
        rate: '10',
        tax: null,
      },
    ],
  });
  const model = await printModel(fyo, 'PurchaseInvoice', many.name);
  // Sixty lines (the same values repeated): the layout, not the books.
  model.lines = Array.from({ length: 60 }, () => model.lines[0]);
  const out = await pdfLibEngine.render(model, { fontDirs: [] });
  t.ok(out.pages >= 2, `${out.pages} pages`);
  t.equal(
    out.texts.filter((x) => x === 'DRAFT').length,
    out.pages,
    'DRAFT on each'
  );
  t.equal((await PDFDocument.load(out.bytes)).getPageCount(), out.pages);
  t.end();
});

test('print_document and the view route give the PDF', async (t) => {
  const p = await run('print_document', {
    schemaName: 'SalesInvoice',
    name: invoice,
  });
  const bytes = Buffer.from(p.pdfBase64, 'base64');
  t.equal(bytes.subarray(0, 5).toString(), '%PDF-', 'a PDF');
  t.deepEqual(
    [p.contentType, p.bytes, p.watermark, p.engine, p.fileName],
    ['application/pdf', bytes.length, null, 'pdf-lib', `${invoice}.pdf`]
  );
  t.equal(
    p.sha256,
    createHash('sha256').update(bytes).digest('hex'),
    'its hash'
  );
  t.equal(p.print.name, invoice, 'with the model it drew');

  const view = (params: Record<string, string>) =>
    handleViewRequest(
      {
        method: 'GET',
        route: 'print',
        params,
        query: {},
        headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
      },
      { getFyo: () => fyo }
    ) as Promise<Any>;
  const ok = await view({ schemaName: 'SalesInvoice', name: invoice });
  t.equal(ok.status, 200);
  t.equal(
    Buffer.from(ok.payload.print.pdfBase64, 'base64').subarray(0, 5).toString(),
    '%PDF-'
  );
  t.equal(
    (await view({ schemaName: 'JournalEntry', name: 'JV-1' })).status,
    400
  );
  t.equal(
    (await view({ schemaName: 'SalesInvoice', name: 'SINV-9999' })).status,
    404
  );
  t.end();
});

test('Japanese text: refused without a font, printed with one', async (t) => {
  await run('create_party', {
    idempotencyKey: k('p'),
    ...who,
    name: '見本商事',
    role: 'Customer',
  });
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si'),
    ...who,
    party: '見本商事',
    date: '2026-07-10',
    items: [{ item: 'Print Widget', quantity: 1, rate: '10', tax: null }],
  });
  const refused = await fails('print_document', {
    schemaName: 'SalesInvoice',
    name: d.name,
  });
  t.deepEqual(
    [refused.code, fieldOf(refused), refused.details?.printCode],
    ['VALIDATION_ERROR', 'party.name', 'FONT_MISSING'],
    'refused, naming the field'
  );
  t.ok(
    String(refused.details?.suggestedFont).includes('NotoSansJP'),
    'names the font'
  );
  t.ok(/never made with blank boxes/.test(refused.message), 'says why');
  t.deepEqual(refused.details?.characters, ['見', '本', '商', '事']);

  // A fonts folder whose fonts lack the characters: still refused, naming them.
  const lacking = await printPdf(fyo, 'SalesInvoice', d.name, 'name', [
    BUNDLED_FONT_DIR,
  ]).catch((e: AgentToolError) => e);
  t.ok(
    lacking instanceof AgentToolError &&
      /NotoSans-Bold\.ttf, NotoSans-Regular\.ttf/.test(lacking.message),
    'names the fonts there that lack them'
  );

  // A font that has them, on every machine (#55): the repo's own test font,
  // box glyphs for exactly these characters (tests/fixtures/fonts).
  const testFonts = path.resolve(__dirname, '../../tests/fixtures/fonts');
  const own = await printPdf(fyo, 'SalesInvoice', d.name, 'name', [testFonts]);
  t.deepEqual(own.fonts, ['PacioliTestCJK.ttf'], 'the test font is taken');
  t.ok(
    own.print.party!.name === '見本商事' && own.bytes > 0,
    'printed with it'
  );

  // And a real one where the machine has it (macOS ships one).
  const unicode = '/System/Library/Fonts/Supplemental';
  if (fs.existsSync(`${unicode}/Arial Unicode.ttf`)) {
    const p = await printPdf(fyo, 'SalesInvoice', d.name, 'name', [unicode]);
    // The first .ttf there (by name) that has every character.
    t.ok(
      p.fonts.length === 1 && fs.existsSync(`${unicode}/${p.fonts[0]}`),
      `a data-folder font: ${p.fonts.join(', ')}`
    );
    t.ok(p.print.party!.name === '見本商事' && p.bytes > 0, 'printed');
  } else {
    t.skip("no macOS Arial Unicode here: the test font's case above ran");
  }
  t.end();
});

test('a Saudi print: Latin digits; nothing undrawable reaches the PDF', async (t) => {
  // verifier-2 r8 / lead r7: ar-SA had printed Arabic-Indic digits that
  // Noto Sans lacks, so the PDF showed only "00", reported as success.
  const base = await printModel(fyo, 'SalesInvoice', invoice);
  const saudi = {
    ...base,
    currency: 'SAR',
    numberStyle: { locale: 'ar-SA', decimals: 2 },
    totals: { ...base.totals!, netTotal: '360000.00', grandTotal: '360000.00' },
  };
  const out = await pdfLibEngine.render(saudi, { fontDirs: [] });
  for (const shown of ['360,000.00', 'Grand total (SAR)'])
    t.ok(out.texts.includes(shown), `drawn: ${shown}`);
  t.ok(
    out.texts.every((x) =>
      [...x].every((ch) => !/\p{Nd}/u.test(ch) || /[0-9]/.test(ch))
    ),
    'every digit drawn is ASCII'
  );

  // The backstop: a string the font cannot draw (here the currency label,
  // which the up-front font check does not see) refuses the PDF.
  const err = await pdfLibEngine
    .render({ ...saudi, currency: 'ر.س' }, { fontDirs: [] })
    .catch((e: AgentToolError) => e);
  t.ok(err instanceof AgentToolError, 'refused');
  t.equal((err as AgentToolError).details?.printCode, 'FONT_MISSING');
  t.end();
});

test('task b122: a discount after tax prints as posted, so its totals add up', async (t) => {
  // 1,000 at GST 18% = 1,180, less 118 after tax: the 118 carries 18 of
  // GST (#122), so GST is 162 on 900 and the discount row prints 100.
  const [expense] = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { isGroup: false, rootType: 'Expense' },
    orderBy: 'name',
    limit: 1,
  })) as { name: string }[];
  const settings = await fyo.doc.getDoc('AccountingSettings');
  await settings.setAndSync({
    enableDiscounting: true,
    discountAccount: expense.name,
  } as never);
  const doc = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Print Customer',
    date: '2026-07-14',
    enableDiscounting: true,
    discountAfterTax: true,
    setDiscountAmount: true,
    discountAmount: fyo.pesa(118),
    items: [
      {
        item: 'Print Widget',
        quantity: 1,
        rate: fyo.pesa(1000),
        tax: 'GST-18',
      },
    ],
  } as never);
  await doc.runFormulas();
  await doc.sync();
  const m = await printModel(fyo, 'SalesInvoice', doc.name!);
  const tax = m.taxes.reduce((a, r) => a + Number(r.amount), 0);
  t.deepEqual(
    [m.totals!.netTotal, tax, m.totals!.discount, m.totals!.grandTotal],
    ['1000.00', 162, '100.00', '1062.00'],
    'net 1,000 − discount 100 + GST 162 = 1,062 (1,180 less 118)'
  );
  await settings.setAndSync({ enableDiscounting: false } as never);
  t.end();
});

test('decomposed text (NFD) prints composed (NFC)', async (t) => {
  // verifier-2 r24 note 2: a party typed decomposed (Unikey's "Unicode tổ
  // hợp") printed its accents beside the letters; the engine composes.
  const { model } = await pdfTexts('SalesInvoice', invoice);
  const composed = 'Công ty Xây dựng Thử';
  const decomposed = composed.normalize('NFD');
  t.notEqual(decomposed, composed, 'the test name is decomposable');
  const out = await getPdfEngine().render(
    { ...model, party: { ...model.party!, name: decomposed } },
    { fontDirs: [] }
  );
  t.ok(out.texts.includes(composed), 'drawn composed');
  t.notOk(
    out.texts.some((x) => x.includes(decomposed)),
    'never decomposed'
  );
});

test('#45: an invoice with payment terms prints "Due" under its date; one without prints as before', async (t) => {
  // Lead tools-task r21: Invoice.dueDate (core a307d281), from the party's
  // or the company's payment terms.
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Print Terms Customer',
      role: 'Customer',
      paymentTermDays: 30,
    })
    .sync();
  const d = await run('create_draft_sales_invoice', {
    idempotencyKey: k('si-due'),
    ...who,
    party: 'Print Terms Customer',
    date: '2026-07-01',
    items: [{ item: 'Print Widget', quantity: 1, rate: '10.00', tax: null }],
  });
  const { model, out } = await pdfTexts('SalesInvoice', d.name);
  const texts = out.texts;
  t.equal(model.dueDate, '2026-07-31', '30 days after 1 July');
  const at = texts.indexOf('Date: 2026-07-01');
  t.deepEqual(
    texts.slice(at, at + 2),
    ['Date: 2026-07-01', 'Due: 2026-07-31'],
    'drawn right under the date'
  );

  // Without terms: no due date, nothing drawn, the facts as before.
  const p = await pdfTexts('SalesInvoice', invoice);
  const plain = { model: p.model, texts: p.out.texts };
  t.equal(plain.model.dueDate, null, 'no terms: dueDate null');
  t.notOk(
    plain.texts.some((x) => /^Due: /.test(x)),
    'no Due line'
  );
  const before = { ...plain.model } as Partial<typeof plain.model>;
  delete before.dueDate;
  const old = await getPdfEngine().render(before as Any, { fontDirs: [] });
  t.deepEqual(
    plain.texts,
    old.texts,
    'model-equal: the same drawn text as a model with no dueDate field'
  );
  t.deepEqual(
    plain.texts.filter((x) =>
      /^(Date|Due|Status|Currency|Returns|VAT invoice [a-z]+): /.test(x)
    ),
    [
      `Date: ${plain.model.date}`,
      `Status: ${
        plain.model.status === 'submitted'
          ? 'Posted'
          : plain.model.status === 'draft'
          ? 'Draft'
          : 'Cancelled'
      }`,
      `Currency: ${plain.model.currency}`,
    ],
    'the facts, in order, unchanged'
  );
});

test('the engine is an interface: another can stand in', async (t) => {
  setPdfEngine({
    id: 'fake',
    render: async () => ({
      bytes: new Uint8Array([37, 80, 68, 70]),
      pages: 1,
      texts: [],
      fonts: [],
    }),
  });
  try {
    const p = await printPdf(fyo, 'SalesInvoice', invoice);
    t.deepEqual([p.engine, p.bytes], ['fake', 4], 'printPdf used it');
  } finally {
    setPdfEngine(pdfLibEngine);
  }
  t.end();
});

test('the printable kinds are whole whichever module loads first (helpers.ts, then the print model)', (t) => {
  // A fresh process: this one has its modules loaded already. helpers.ts's
  // imports reach the print model before helpers.ts sets its constants.
  const out = spawnSync(
    process.execPath,
    [
      '--require',
      'ts-node/register',
      '--require',
      'tsconfig-paths/register',
      '-e',
      "require('agent-tools/helpers'); process.stdout.write(JSON.stringify(require('agent-tools/print/printModel').PRINTABLE));",
    ],
    {
      cwd: process.cwd(),
      encoding: 'utf8',
      env: {
        ...process.env,
        TS_NODE_COMPILER_OPTIONS: '{"module":"commonjs"}',
        TS_NODE_TRANSPILE_ONLY: 'true',
      },
    }
  );
  t.deepEqual(
    JSON.parse(out.stdout || 'null'),
    [
      'SalesInvoice',
      'PurchaseInvoice',
      'Payment',
      'SalesOrder',
      'PurchaseOrder',
    ],
    `PRINTABLE after helpers.ts (${out.stderr.slice(0, 200)})`
  );
  t.end();
});

test('refusals', async (t) => {
  const missing = await fails('get_print_data', {
    schemaName: 'SalesInvoice',
    name: 'SINV-9999',
  });
  t.deepEqual([missing.code, fieldOf(missing)], ['NOT_FOUND', 'name']);
  const je = await fails('get_print_data', {
    schemaName: 'JournalEntry',
    name: 'JV-1',
  });
  t.deepEqual([je.code, fieldOf(je)], ['VALIDATION_ERROR', 'schemaName']);
  t.ok(
    AGENT_TOOLS.get_print_data && AGENT_TOOLS.print_document,
    'in the manifest'
  );
  t.end();
});

test('issue 276: the rate of a document in VND, as the bank prints it', async (t) => {
  const model = await printModel(fyo, 'SalesInvoice' as Any, invoice);
  const out = await getPdfEngine().render(
    {
      ...model,
      currency: 'VND',
      exchangeRate: 1 / 25400,
      dongRate: { rate: '25400', currency: 'USD' },
    },
    { fontDirs: [] }
  );
  t.ok(
    out.texts.includes('Currency: VND (rate 25,400 VND for 1 USD)'),
    out.texts.filter((x) => /VND|rate/.test(x)).join(' | ')
  );
  t.end();
});

test('sweep 12-19 (pw1 FU 4): the header’s exchange rate in the company’s number style', async (t) => {
  const model = await printModel(fyo, 'SalesInvoice' as Any, invoice);
  const out = await getPdfEngine().render(
    { ...model, currency: 'USD', exchangeRate: 25410.5 },
    { fontDirs: [] }
  );
  t.ok(
    out.texts.includes('Currency: USD (rate 25,410.5)'),
    `en-IN groups it: ${out.texts
      .filter((x) => /410|USD|rate/.test(x))
      .join(' | ')}`
  );
  t.notOk(
    out.texts.some((x) => x.includes('25410.5')),
    'never ungrouped'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
