/**
 * import_purchase_invoices and import_sales_invoices (Spike 04 / WP2.5) on
 * synthetic VAT invoice lists and e-invoice XML, then approval to the
 * ledger. All data is made up (shared rule 9).
 */
import fs from 'fs';
import { Doc } from 'fyo/model/doc';
import {
  createSubAccount,
  getAccountByCode,
} from 'models/baseModels/Account/accountCode';
import { parseCsv } from 'models/bank/csv';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import {
  declaredUnit,
  parseEInvoiceXml,
  parseVatList,
  statedConversion,
  vatCategory,
} from '../imports/vatInvoices';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-vat-0123456789ab';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

test('setup: approver token for this file', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  t.end();
});

const FIX = path.join(__dirname, 'fixtures');
const LIST = fs.readFileSync(
  path.join(FIX, 'vat-purchase-list-synthetic.csv'),
  'utf8'
);
const PORTAL = fs.readFileSync(
  path.join(FIX, 'vat-purchase-portal-synthetic.csv'),
  'utf8'
);
const XML_DIR = path.join(FIX, 'einvoice');
const FILES = fs
  .readdirSync(XML_DIR)
  .sort()
  .map((name) => ({
    name,
    content: fs.readFileSync(path.join(XML_DIR, name), 'utf8'),
  }));

const who = { agentId: 'import-agent', reason: 'VAT invoice import test' };
let seq = 0;
const k = (label: string) => `vat-import-${label}-${++seq}`;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(tool: string, input: Record<string, unknown>): Promise<any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

const purchase = (extra: Record<string, unknown> = {}) => ({
  idempotencyKey: k('pi'),
  ...who,
  layout: 'vat-list',
  content: LIST,
  account: '64227',
  accounts: [{ taxId: '9900000102', account: '242-05' }],
  ...extra,
});
const sales = (extra: Record<string, unknown> = {}) => ({
  idempotencyKey: k('si'),
  ...who,
  layout: 'einvoice-xml',
  files: FILES,
  series: ['1C26TXX'],
  account: '5113-05',
  sellerTaxId: '9900000999',
  ...extra,
});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const reasons = (out: any) =>
  out.refused.map((r: { number: string; reason: string }) => [
    r.number,
    r.reason,
  ]);

test('parse: VAT list, portal export, e-invoice XML', (t) => {
  t.deepEqual(
    [
      '0.1',
      '10%',
      '0.08',
      '5',
      '0',
      'KCT',
      'kkknt',
      '',
      '0.07',
      'KHAC:3.5%',
    ].map(vatCategory),
    ['10', '10', '8', '5', '0', 'KCT', 'KKKNT', null, 'invalid', 'invalid'],
    'rate cells'
  );

  const list = parseVatList(parseCsv(LIST));
  t.deepEqual(list.badRows, []);
  t.equal(
    list.invoices.length,
    9,
    'ten rows, nine invoices (one has two rates)'
  );
  const two = list.invoices.find((i) => i.number === '77')!;
  t.deepEqual(
    [two.series, two.rows, two.lines.map((l) => l.category)],
    ['1C26BBB', [13, 14], ['8', '10']],
    'form and series joined; one line per rate'
  );
  t.equal(list.invoices[0].number, '1234', 'leading zeros dropped');
  t.deepEqual(
    list.invoices.map((i) => i.kind),
    [
      'original',
      'original',
      'original',
      'original',
      'original',
      'adjustment',
      'replaced',
      'replacement',
      'original',
    ],
    'statuses'
  );

  const portal = parseVatList(parseCsv(PORTAL));
  t.equal(portal.invoices.length, 3, 'portal export: one header row');
  t.ok(!('rate' in portal.columns), 'no rate column');
  t.equal(portal.invoices[1].date, '2026-09-05', 'DD/MM/YYYY');

  const x1 = parseEInvoiceXml(
    FILES.find((f) => f.name.endsWith('0000001.xml'))!.content,
    'f1'
  );
  t.deepEqual(
    [
      x1.series,
      x1.number,
      x1.date,
      x1.taxId,
      x1.sellerTaxId,
      x1.partyName,
      x1.kind,
      x1.problems,
    ],
    [
      '1C26TXX',
      '1',
      '2026-07-02',
      '9900000201',
      '9900000999',
      'Công ty Khách hàng Mẫu A & Cộng sự',
      'original',
      [],
    ],
    'XML header, parties'
  );
  t.equal(
    x1.description,
    'Dịch vụ phân tích dữ liệu; Phí triển khai',
    'item names'
  );
  const x3 = parseEInvoiceXml(
    FILES.find((f) => f.name.endsWith('0000003.xml'))!.content,
    'f3'
  );
  t.deepEqual(
    [x3.kind, x3.relatedTo],
    ['adjustment', '1C26TXX-1'],
    'adjustment of invoice 1'
  );
  t.ok(parseEInvoiceXml('<x/>', 'bad').problems.length > 0, 'not an e-invoice');
  t.end();
});

test('import_purchase_invoices: dry run creates nothing', async (t) => {
  const out = await run('import_purchase_invoices', purchase({ dryRun: true }));
  t.equal(out.created, 0);
  t.equal(out.documents.length, 5, 'five would be created');
  t.equal(out.partiesCreated.length, 4, 'four suppliers would be created');
  t.equal(out.convertedOnList.length, 1, 'the USD row is listed in a dry run');
  t.equal(await fyo.db.count('PurchaseInvoice'), 0);
  t.equal(await fyo.db.count('Party'), 0);
});

test('import_purchase_invoices: drafts, refusals, idempotent', async (t) => {
  const out = await run('import_purchase_invoices', purchase());
  t.equal(out.invoices, 9);
  t.equal(out.created, 5, 'five drafts');
  t.deepEqual(
    reasons(out),
    [
      ['88', 'stated-vat'],
      ['99', 'rate-missing'],
      ['101', 'adjustment'],
    ],
    'refused and listed, never adjusted'
  );
  t.equal(
    out.refused[0].coreCode,
    'STATED_VAT_OUT_OF_BOUNDS',
    "the printed VAT 3 đồng off: the core's refusal, per invoice"
  );
  t.ok(
    /^STATED_VAT_OUT_OF_BOUNDS: .*stated 27180 differs from the computed 27183 by 3/.test(
      out.refused[0].message
    ),
    out.refused[0].message
  );
  t.deepEqual(
    out.skipped.map((s: { number: string }) => s.number),
    ['102'],
    'the replaced invoice is skipped'
  );
  t.deepEqual(
    out.partiesCreated.map((p: { taxId: string }) => p.taxId),
    ['9900000101', '9900000102', '9900000105', '9900000107'],
    'suppliers created from the tax code'
  );
  t.deepEqual(
    out.byRate,
    [
      { category: '10', invoices: 4, net: '113689', vat: '11471' },
      { category: '8', invoices: 1, net: '1234500', vat: '98760' },
      { category: '5', invoices: 1, net: '173205', vat: '8660' },
    ],
    'net and VAT per rate'
  );

  const name = out.documents.find(
    (d: { number: string }) => d.number === '77'
  ).name;
  const doc = await fyo.doc.getDoc('PurchaseInvoice', name);
  t.deepEqual(
    [doc.invoiceSeries, doc.invoiceNumber, doc.party],
    ['1C26BBB', '77', 'Công ty Mẫu Phần mềm'],
    'series and number kept'
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const items = doc.items as any[];
  const a242 = (await getAccountByCode(fyo, '242-05'))!.name;
  t.deepEqual(
    items.map((i) => [i.account, i.tax, i.amount.float]),
    [
      [a242, 'VAT-8-IN', 1234500],
      [a242, 'VAT-10-IN', 45670],
    ],
    "one line per rate, on the supplier's account"
  );
  t.deepEqual(
    (doc.taxes as Doc[]).map((r) => [
      r.rate,
      (r.statedAmount as { float: number }).float,
      (r.amount as { float: number }).float,
      r.foreignNet || null,
    ]),
    [
      [8, 98760, 98760, null],
      [10, 4567, 4567, null],
    ],
    'one tax row per rate, each with the VAT as printed, no basis'
  );
  t.equal(
    (doc.grandTotal as { float: number }).float,
    1383497,
    'total as on the invoice'
  );
  t.equal(doc.submitted, false, 'a draft');

  const again = await run('import_purchase_invoices', purchase());
  t.equal(again.created, 0, 're-import creates nothing');
  t.equal(again.existing, 5);
  t.deepEqual(again.conflicts, []);
  t.deepEqual(again.partiesCreated, [], 'no party created twice');
  t.equal(again.convertedOnList.length, 1, 'still listed when it exists');
  t.equal(await fyo.db.count('PurchaseInvoice'), 5);

  const kct = await run(
    'import_purchase_invoices',
    purchase({ blankRate: 'KCT' })
  );
  t.equal(
    kct.created,
    1,
    'with blankRate the no-rate invoice is booked as KCT'
  );
  t.equal(kct.existing, 5);

  const changed = await run(
    'import_purchase_invoices',
    purchase({ content: LIST.replace(',31417,0.1,3142,', ',31418,0.1,3142,') })
  );
  t.equal(changed.created, 0);
  t.deepEqual(
    changed.conflicts.map((c: { number: string; differences: string[] }) => [
      c.number,
      c.differences,
    ]),
    [['1234', ['net at VAT-10-IN is 31417, source says 31418']]],
    'a changed invoice is a conflict, nothing changes'
  );
});

test('import_purchase_invoices: a USD invoice on a list declared in VND', async (t) => {
  const list = parseVatList(parseCsv(LIST));
  t.equal(list.amountsCurrency, 'VND', 'the unit declared above the header');
  t.equal(
    declaredUnit([['', 'Đơn vị tiền tệ']]),
    null,
    'a column header is no declaration'
  );
  t.deepEqual(
    statedConversion(
      'Phí dịch vụ ngân hàng 9,99 EUR * Tỷ giá 27.123,45 VND/EUR',
      'EUR'
    ),
    { original: '9,99 EUR', rate: '27.123,45 VND/EUR' },
    'the original amount and rate, as written'
  );
  t.deepEqual(
    statedConversion('Phí dịch vụ ngân hàng', 'USD'),
    { original: null, rate: null },
    'none stated'
  );

  const out = await run('import_purchase_invoices', purchase());
  t.deepEqual(
    out.convertedOnList,
    [
      {
        source: 'rows 17',
        series: '1C26EEE',
        number: '100',
        taxId: '9900000105',
        currency: 'USD',
        original: '0,56 USD',
        rate: '25.432 VND/USD',
        net: '14242',
        vat: '1526',
      },
    ],
    'listed, with what the row states'
  );
  const name = out.documents.find(
    (d: { number: string }) => d.number === '100'
  ).name;
  const doc = await fyo.doc.getDoc('PurchaseInvoice', name);
  t.deepEqual(
    [
      (doc.netTotal as { float: number }).float,
      (doc.grandTotal as { float: number }).float,
      doc.currency,
    ],
    [14242, 15768, 'VND'],
    "booked at the list's VND amounts, in VND"
  );
  const tax = (doc.taxes as Doc[])[0];
  t.deepEqual(
    [
      (tax.statedAmount as { float: number }).float,
      (tax.amount as { float: number }).float,
      tax.foreignNet,
      tax.foreignCurrency,
      tax.foreignExchangeRate,
    ],
    [1526, 1526, 0.56, 'USD', 25432],
    'the printed VAT, stated with its USD basis (10% of the VND net would be 1424)'
  );
  t.equal(
    doc.terms,
    'Invoice in USD (0,56 USD, rate 25.432 VND/USD); booked at the VND amounts of the VAT list it came from.',
    'the original currency and rate in the notes'
  );

  // The portal export declares no unit: a USD row's amounts are in USD.
  const usdPortal = PORTAL.replace(
    ',58309,5831,0,0,64140,VND,',
    ',58309,5831,0,0,64140,USD,'
  );
  const portal = await run(
    'import_purchase_invoices',
    purchase({ content: usdPortal, accounts: undefined, dryRun: true })
  );
  t.deepEqual(
    portal.refused
      .filter((r: { reason: string }) => r.reason === 'foreign-currency')
      .map((r: { number: string }) => r.number),
    ['2001'],
    'still refused where the amounts are in USD'
  );
  t.deepEqual(portal.convertedOnList, []);

  // A converted row whose USD amount cannot be read: no basis, refused.
  const noBasis = await run(
    'import_purchase_invoices',
    purchase({
      content: LIST.replace(
        '0,56 USD * Tỷ giá 25.432 VND/USD',
        'no amount'
      ).replace('C26EEE,100,', 'C26EEE,1000,'),
      dryRun: true,
    })
  );
  const r100 = noBasis.refused.find(
    (r: { number: string }) => r.number === '1000'
  );
  t.equal(r100?.reason, 'basis-missing', r100?.message);

  t.deepEqual(
    statedConversion('1 234,50 USD * Tỷ giá 25 432 VND/USD', 'USD'),
    { original: '1 234,50 USD', rate: '25 432 VND/USD' },
    'keep all digits of a grouped amount and rate'
  );
  const spaced = await run(
    'import_purchase_invoices',
    purchase({
      content: LIST.replace('25.432 VND/USD', '25 432 VND/USD'),
      dryRun: true,
    })
  );
  t.deepEqual(spaced.conflicts, [], 'the same exchange rate in space groups');
  t.equal(spaced.convertedOnList[0]?.rate, '25 432 VND/USD');
  for (const stated of [
    '.56 USD * Tỷ giá 25.432 VND/USD',
    '0,5 6 USD * Tỷ giá 25.432 VND/USD',
    '0,56 USD * Tỷ giá 2 5432 VND/USD',
  ]) {
    const malformed = await run(
      'import_purchase_invoices',
      purchase({
        content: LIST.replace(
          '0,56 USD * Tỷ giá 25.432 VND/USD',
          stated
        ).replace('C26EEE,100,', 'C26EEE,1000,'),
        dryRun: true,
      })
    );
    t.ok(
      malformed.refused.some(
        (r: { number: string; reason: string }) =>
          r.number === '1000' && r.reason === 'basis-missing'
      ),
      stated
    );
  }

  // A list declared in another currency is not booked at all.
  const inUsd = await run(
    'import_purchase_invoices',
    purchase({
      content: LIST.replace(
        'Đơn vị tiền: Đồng Việt Nam (VND)',
        'Đơn vị tiền: Đô la Mỹ (USD)'
      ),
      dryRun: true,
    })
  );
  t.equal(inUsd.documents.length, 0, 'nothing from a list in USD');
  t.ok(
    inUsd.refused.every(
      (r: { reason: string; message: string }) =>
        r.reason !== 'foreign-currency' || /amounts are in USD/.test(r.message)
    ),
    'refused as amounts in USD'
  );

  // The declaration itself: the currency is named, or it is Đồng.
  t.equal(declaredUnit([['Đơn vị tiền: Đồng']]), 'VND', 'Đồng alone');
  t.equal(declaredUnit([['Đơn vị tiền: đồng Việt Nam']]), 'VND');
  t.equal(declaredUnit([['Đơn vị tiền: EUR']]), 'EUR', 'a bare code');
  t.equal(declaredUnit([['Đơn vị tiền: các loại']]), null, 'các loại: none');
  t.equal(declaredUnit([['Đơn vị tiền: ABC']]), null, 'an unknown code');

  // Re-imported after its list lost the declaration: found as existing
  // before the currency check, not refused as foreign-currency.
  const undeclared = await run(
    'import_purchase_invoices',
    purchase({
      content: LIST.replace('Đơn vị tiền: Đồng Việt Nam (VND)', ''),
      dryRun: true,
    })
  );
  t.equal(
    undeclared.refused.filter((r: { number: string }) => r.number === '100')
      .length,
    0,
    'not refused'
  );
  t.ok(
    undeclared.documents.some(
      (d: { number: string; name: string; created: boolean }) =>
        d.number === '100' && d.name === name && !d.created
    ),
    'the booked invoice, as existing'
  );
  t.deepEqual(undeclared.convertedOnList, [], 'not converted again');
});

test('import_purchase_invoices: the portal export (no rate column)', async (t) => {
  const out = await run(
    'import_purchase_invoices',
    purchase({ content: PORTAL, accounts: undefined })
  );
  t.equal(out.created, 2);
  t.deepEqual(
    out.ratesInferred.map((r: { number: string; categories: string[] }) => [
      r.number,
      r.categories,
    ]),
    [
      ['2001', ['10']],
      ['17', ['8']],
    ],
    'the one rate that gives the printed VAT'
  );
  t.deepEqual(
    reasons(out),
    [['9', 'rate-missing']],
    'several rates fit: refused'
  );
  t.deepEqual(
    out.partiesCreated.map((p: { taxId: string }) => p.taxId),
    ['9900000108'],
    'a known supplier is reused'
  );
});

test('import_sales_invoices: e-invoice XML', async (t) => {
  const wrong = await run(
    'import_sales_invoices',
    sales({ sellerTaxId: '9900000998', dryRun: true })
  );
  t.equal(
    wrong.refused.filter(
      (r: { reason: string }) => r.reason === 'not-our-invoice'
    ).length,
    5,
    "another seller's invoices are refused"
  );

  const out = await run('import_sales_invoices', sales());
  t.equal(out.created, 3);
  t.deepEqual(reasons(out), [
    ['3', 'adjustment'],
    ['4', 'foreign-currency'],
  ]);
  t.deepEqual(
    out.skipped.map((s: { number: string; reason: string }) => [
      s.number,
      s.reason,
    ]),
    [['5', 'series 1C26TAA not selected']]
  );
  t.deepEqual(
    out.partiesCreated.map((p: { name: string; taxId: string }) => [
      p.name,
      p.taxId,
    ]),
    [
      ['Công ty Khách hàng Mẫu A & Cộng sự', '9900000201'],
      ['Nguyễn Văn Mẫu', ''],
      ['Công ty Khách hàng Mẫu B', '9900000202'],
    ],
    'customers from the buyer; a buyer with no tax code by name'
  );
  const six = out.documents.find(
    (d: { number: string }) => d.number === '6'
  ).name;
  const doc = await fyo.doc.getDoc('SalesInvoice', six);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  t.deepEqual(
    (doc.items as any[]).map((i) => i.tax),
    ['VAT-10-OUT', 'VAT-8-OUT', 'VAT-KCT-OUT'],
    'three rates'
  );
  t.equal((doc.grandTotal as { float: number }).float, 218427);
  t.equal(doc.invoiceSeries, '1C26TXX');

  const again = await run('import_sales_invoices', sales());
  t.deepEqual(
    [again.created, again.existing],
    [0, 3],
    're-import creates nothing'
  );
});

test('approved in one batch, posted, VAT on 1331 and 33311', async (t) => {
  const drafts = [
    ...(await fyo.db.getAllRaw('PurchaseInvoice', { fields: ['name'] })).map(
      (r) => ({
        schemaName: 'PurchaseInvoice',
        name: r.name,
      })
    ),
    ...(await fyo.db.getAllRaw('SalesInvoice', { fields: ['name'] })).map(
      (r) => ({
        schemaName: 'SalesInvoice',
        name: r.name,
      })
    ),
  ];
  t.equal(drafts.length, 11);
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: drafts,
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const posted = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  t.equal(posted.posted, 11);

  const tb = await run('get_trial_balance', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.equal(tb.balanced, true);
  const row = async (code: string) => {
    const name = (await getAccountByCode(fyo, code))!.name;
    return tb.accounts.find((a: { account: string }) => a.account === name);
  };
  t.equal(
    (await row('1331')).closingDebit,
    '237859.00',
    'input VAT: the purchase invoices, the converted USD row included'
  );
  t.equal(
    (await row('33311')).closingCredit,
    '354752.00',
    'output VAT: the sales invoices'
  );

  const after = await run(
    'import_purchase_invoices',
    purchase({ blankRate: 'KCT' })
  );
  t.deepEqual(
    [after.created, after.existing, after.drafts.length],
    [0, 6, 0],
    're-import after posting'
  );
});

test('create_draft_payment: a foreign-currency account is refused at draft time', async (t) => {
  const usd = await createSubAccount(fyo, {
    parent: '1122',
    code: '1122-06',
    name: 'Ngân hàng D (USD)',
    currency: 'USD',
  });
  const [inv] = (await fyo.db.getAllRaw('PurchaseInvoice', {
    fields: ['name', 'outstandingAmount'],
    filters: { submitted: true },
  })) as { name: string; outstandingAmount: number }[];
  const payments = await fyo.db.count('Payment');
  try {
    await run('create_draft_payment', {
      idempotencyKey: k('pay'),
      ...who,
      invoiceType: 'PurchaseInvoice',
      invoice: inv.name,
      amount: String(Number(inv.outstandingAmount)),
      cashAccount: usd.name,
      paymentMethod: 'Cash',
      date: '2026-09-30',
    });
    t.fail('expected a refusal');
  } catch (e) {
    t.ok(e instanceof AgentToolError, String(e));
    const err = e as AgentToolError;
    t.deepEqual(
      [err.code, err.details?.fxCode, err.details?.field],
      [
        'BUSINESS_RULE_VIOLATION',
        'FOREIGN_ACCOUNT_NEEDS_JOURNAL',
        'cashAccount',
      ],
      "core's code, before any draft"
    );
    t.ok(
      /create_draft_journal_entry .*JOURNAL_RECIPES\.md §8/.test(err.message),
      'points to the journal recipes'
    );
  }
  t.equal(await fyo.db.count('Payment'), payments, 'no payment drafted');
});

test('input errors', async (t) => {
  try {
    await invokeAgentTool(
      fyo,
      'import_sales_invoices',
      sales({ files: undefined })
    );
    t.fail('expected an error');
  } catch (e) {
    t.ok(
      e instanceof AgentToolError && e.code === 'VALIDATION_ERROR',
      'einvoice-xml needs files'
    );
  }
  try {
    await invokeAgentTool(
      fyo,
      'import_purchase_invoices',
      purchase({ content: 'a,b\n1,2\n' })
    );
    t.fail('expected an error');
  } catch (e) {
    t.ok(
      e instanceof AgentToolError && /no header row/.test(e.message),
      'no header row'
    );
  }
});

const LINES_DIR = path.join(FIX, 'einvoice-lines');
const LINE_FILES = fs
  .readdirSync(LINES_DIR)
  .sort()
  .map((name) => ({
    name,
    content: fs.readFileSync(path.join(LINES_DIR, name), 'utf8'),
  }));

test('import_sales_invoices: e-invoice XML is booked one line per printed line (Spike 05)', async (t) => {
  // Invoice 7: five lines at 10%, VAT rounded per line (15365), where
  // round(net × 10%) of the total is 15363. Invoice 8 has a commercial
  // discount line, which cannot be a line of its own.
  const x7 = parseEInvoiceXml(LINE_FILES[0].content, LINE_FILES[0].name);
  t.deepEqual(
    [x7.items?.length, x7.items?.map((i) => i.rateText), x7.itemsNote],
    [5, ['10%', '10%', '10%', '10%', '10%'], undefined],
    'five printed lines; the note line (TChat 4) is not one'
  );
  const x8 = parseEInvoiceXml(LINE_FILES[1].content, LINE_FILES[1].name);
  t.deepEqual(
    [x8.items, x8.itemsNote],
    [undefined, 'a commercial discount line (TChat 3)'],
    'a discount line: no items'
  );

  const input = () =>
    sales({ files: LINE_FILES, series: ['1C26TYY'], idempotencyKey: k('si') });
  const dry = await run('import_sales_invoices', {
    ...input(),
    dryRun: true,
  });
  t.deepEqual(
    [
      dry.refusedCount,
      dry.created,
      dry.documents.map((d: { lines: number }) => d.lines),
    ],
    [0, 0, [5, 1]],
    'dry run: invoice 7 has five lines, invoice 8 one'
  );

  const out = await run('import_sales_invoices', input());
  t.deepEqual([out.created, out.refusedCount], [2, 0], 'both created');
  t.deepEqual(
    out.linesPerRate.map((l: { number: string; reason: string }) => [
      l.number,
      l.reason,
    ]),
    [['8', 'a commercial discount line (TChat 3)']],
    'invoice 8 is listed in linesPerRate with the reason'
  );
  const name7 = out.documents.find((d: { number: string }) => d.number === '7')
    .name as string;
  const doc7 = await fyo.doc.getDoc('SalesInvoice', name7);
  t.deepEqual(
    (doc7.items as Doc[]).map((i) => [
      i.description,
      (i.amount as { float: number }).float,
      i.tax,
    ]),
    [
      ['Tư vấn giai đoạn 1', 10005, 'VAT-10-OUT'],
      ['Tư vấn giai đoạn 2', 20015, 'VAT-10-OUT'],
      ['Tư vấn giai đoạn 3', 30025, 'VAT-10-OUT'],
      ['Triển khai', 41235, 'VAT-10-OUT'],
      ['Đào tạo', 52345, 'VAT-10-OUT'],
    ],
    'each printed line is a line: its name, amount and rate'
  );
  t.equal(
    (doc7.grandTotal as { float: number }).float,
    153625 + 15365,
    'the printed VAT, rounded per line, is posted as stated'
  );

  // The same totals on one line per rate are out of the core's bound.
  const collapsed = await run('import_sales_invoices', {
    idempotencyKey: k('si'),
    ...who,
    layout: 'vat-list',
    content:
      'Ký hiệu HĐ,Số HĐ,Ngày,Mã số thuế người mua,Tên người mua,Giá trị chưa có thuế,Thuế suất,Thuế GTGT\n' +
      '1C26TZZ,9,2026-08-12,9900000203,Công ty Khách hàng Mẫu C,153625,10%,15365\n',
    account: '5113-05',
  });
  t.deepEqual(
    collapsed.refused.map((r: { reason: string; coreCode: string }) => [
      r.reason,
      r.coreCode,
    ]),
    [['stated-vat', 'STATED_VAT_OUT_OF_BOUNDS']],
    'one line per rate: refused by the core (the bound is ±1)'
  );

  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: out.drafts,
  });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const posted = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  t.equal(posted.posted, 2, 'both posted');
  const vat = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['credit', 'debit'],
    filters: {
      referenceName: name7,
      account: (await getAccountByCode(fyo, '33311'))!.name,
      reverted: false,
    },
  })) as { credit: string; debit: string }[];
  t.equal(
    vat.reduce((a, r) => a + Number(r.credit) - Number(r.debit), 0),
    15365,
    'invoice 7: 15365 on 33311'
  );

  const again = await run('import_sales_invoices', input());
  t.deepEqual(
    [
      again.created,
      again.existing,
      again.documents.map((d: { lines: number }) => d.lines),
    ],
    [0, 2, [5, 1]],
    're-import creates nothing'
  );
});

test('re-import: a changed stated VAT or basis is a conflict, never existing (lead s05 r2)', async (t) => {
  const changed = LIST.replace('31417,0.1,3142,', '31417,0.1,3141,').replace(
    '0,56 USD * Tỷ giá 25.432 VND/USD',
    '0,56 USD * Tỷ giá 25.433 VND/USD'
  );
  t.notEqual(changed, LIST, 'the fixture was changed');
  const out = await run(
    'import_purchase_invoices',
    purchase({ content: changed, blankRate: 'KCT', dryRun: true })
  );
  t.deepEqual(
    out.conflicts.map((c: { number: string; differences: string[] }) => [
      c.number,
      c.differences,
    ]),
    [
      ['1234', ['VAT at 10% is 3142, source says 3141']],
      [
        '100',
        [
          'the basis of the VAT at 10% is 0.56 USD at 25432, source says 0.56 USD at 25433',
        ],
      ],
    ],
    'the stated VAT and the basis are compared'
  );
  t.equal(out.existing, 4, 'the others are existing');
  t.equal(out.created, 0, 'nothing created');
});

test('#81: a rejected import total keeps its discarded invoice number', async (t) => {
  const xml = fs.readFileSync(path.join(XML_DIR, '1C26TXX_0000001.xml'), 'utf8')
    .replace('<SHDon>1</SHDon>', '<SHDon>8181</SHDon>');
  const sync = Doc.prototype.sync;
  let name = '';
  Doc.prototype.sync = async function () {
    const out = await sync.call(this);
    if (this.schemaName === 'SalesInvoice' && !this.submitted && !name) {
      name = this.name!;
      // Simulate the core returning a saved total that differs from the source.
      this.grandTotal = (this.grandTotal as ReturnType<typeof fyo.pesa>).add(1);
    }
    return out;
  };
  const key = k('mismatch');
  let out;
  try {
    out = await run('import_sales_invoices', sales({
      idempotencyKey: key,
      files: [{ name: 'synthetic-mismatch.xml', content: xml }],
    }));
  } finally {
    Doc.prototype.sync = sync;
  }
  t.equal(out.created, 0);
  t.equal(out.refused[0].reason, 'core-differs');
  t.ok(name, 'a numbered invoice was saved');
  t.notOk(await fyo.db.exists('SalesInvoice', name), 'mismatched draft deleted');
  const events = await fyo.db.getAllRaw('AuditRecord', {
    fields: ['after', 'source', 'referenceName'],
    filters: { kind: 'NumberSeriesDiscarded', targetType: 'SalesInvoice', targetName: name },
  });
  t.equal(events.length, 1, 'one event for the deleted invoice');
  t.deepEqual([events[0].source, events[0].referenceName], ['import_mismatch', key]);
  const history = await run('get_number_series_history', {
    schemaName: 'SalesInvoice', prefix: 'SINV-', from: '2026-07-02', to: '2026-07-02',
  });
  const row = history.numbers.find((r: {name: string}) => r.name === name);
  t.equal(row.status, 'discarded');
  t.equal(row.discarded.by, who.agentId);
  t.equal(row.discarded.reason, out.refused[0].message, 'the source-total mismatch is explained in its own words');
});

test('vat-list: damaged identifiers stop both imports before drafting', async (t) => {
  const header =
    'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tổng tiền chưa thuế,Tổng tiền thuế';
  const content = [
    header,
    'C26TST,1,01/09/2026,9900000777,Test,100,10',
    'C26TST,A2,02/09/2026,9900000777,Test,200,20',
    ',3,03/09/2026,9900000777,Test,300,30',
    'C26TST,,04/09/2026,9900000777,Test,400,40',
    header,
    'Tổng,,,,,1000,100',
    'Người ký,,05/09/2026',
  ].join('\n');
  const parsed = parseVatList(parseCsv(content));
  t.deepEqual(parsed.badRows, [
    {
      row: 3,
      message:
        'the number "A2" isn\'t an invoice number (it should be digits only)',
    },
    { row: 4, message: 'the series is empty' },
    { row: 5, message: 'the number is empty' },
  ]);
  const counts = () =>
    Promise.all(
      ['SalesInvoice', 'PurchaseInvoice', 'Party'].map(
        async (name) =>
          (await fyo.db.getAllRaw(name, { fields: ['name'] })).length
      )
    );
  const before = await counts();
  for (const tool of ['import_purchase_invoices', 'import_sales_invoices']) {
    for (const dryRun of [true, false]) {
      try {
        await run(tool, {
          ...who,
          idempotencyKey: k('bad-list'),
          layout: 'vat-list',
          account: tool === 'import_purchase_invoices' ? '64227' : '5113-05',
          content,
          dryRun,
        });
        t.fail(tool + ' accepted a partial list');
      } catch (error) {
        t.ok(
          error instanceof AgentToolError && error.code === 'VALIDATION_ERROR'
        );
        t.equal(
          (error as Error).message,
          "content: 3 rows can't be read as invoices: " +
            'row 3: the number "A2" isn\'t an invoice number (it should be digits only); row 4: the series is empty; row 5: the number is empty. ' +
            "Correct the series (Ký hiệu) and number (Số hóa đơn) in these rows of the file, or delete any row that isn't an invoice, then import the list again. Nothing was saved."
        );
      }
    }
  }
  t.deepEqual(await counts(), before, 'no invoices or parties created');
});

test("vat-list: the refusal's words for one row, two reasons and a long list (Product/UX, task ci1)", async (t) => {
  const header =
    'Ký hiệu,Số hóa đơn,Ngày lập,MST,Tên,Tổng tiền chưa thuế,Tổng tiền thuế';
  const list = (rows: string[]) => [header, ...rows].join('\n');
  const reasons = parseVatList(
    parseCsv(
      list([
        ',,01/09/2026,9900000777,Test,100,10',
        ',B7,02/09/2026,9900000777,Test,100,10',
      ])
    )
  ).badRows.map((b) => b.message);
  t.deepEqual(
    reasons,
    [
      'the series and the number are empty',
      'the series is empty and the number "B7" isn\'t an invoice number (it should be digits only)',
    ],
    'two reasons in one row: joined with "and"; both empty said once'
  );
  const refusal = async (content: string) => {
    try {
      await run('import_sales_invoices', {
        ...who,
        idempotencyKey: k('words-' + content.length),
        layout: 'vat-list',
        account: '5113-05',
        content,
        dryRun: true,
      });
      return 'accepted';
    } catch (error) {
      return (error as Error).message;
    }
  };
  t.equal(
    await refusal(list(['C26TST,,04/09/2026,9900000777,Test,400,40'])),
    "content: 1 row can't be read as an invoice: row 2: the number is empty. " +
      "Correct the series (Ký hiệu) and number (Số hóa đơn) in this row of the file, or delete it if it isn't an invoice, then import the list again. Nothing was saved.",
    'one row: singular, its own way out'
  );
  const twelve = Array.from(
    { length: 12 },
    (_, i) => `C26TST,X${i},0${(i % 9) + 1}/09/2026,9900000777,Test,100,10`
  );
  const long = await refusal(list(twelve));
  t.ok(
    long.startsWith("content: 12 rows can't be read as invoices: row 2: "),
    long.slice(0, 80)
  );
  t.ok(
    /row 11: [^;]*; and 2 more rows\. Correct /.test(long) &&
      !long.includes('row 12:'),
    'past 10 rows: the first 10, then "and 2 more rows"'
  );
  const eleven = await refusal(list(twelve.slice(0, 11)));
  t.ok(/; and 1 more row\. Correct /.test(eleven), 'and 1 more row');
});

closeTestFyo(fyo, __filename);
