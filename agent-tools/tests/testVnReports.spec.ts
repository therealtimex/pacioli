/**
 * get_trial_balance_tt133 and get_vat_invoice_list (Spike 05 / WP2.1) on a
 * synthetic Vietnamese company: purchase invoices from a synthetic Bảng kê
 * (one converted from USD) and sales e-invoices, approved and posted. The
 * reports must equal the ledger, and their CSV must read back through the
 * imports' own parsers. All data is made up (shared rule 9).
 */
import fs from 'fs';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { parseCsv } from 'models/bank/csv';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { AgentToolError } from '../errors';
import { parseTrialBalance } from '../imports/trialBalance';
import { parseVatList, statedConversion } from '../imports/vatInvoices';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

const APPROVER_TOKEN = 'test-approver-token-vnrep-0123456789';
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
const XML_DIR = path.join(FIX, 'einvoice');
const FILES = fs
  .readdirSync(XML_DIR)
  .sort()
  .map((name) => ({
    name,
    content: fs.readFileSync(path.join(XML_DIR, name), 'utf8'),
  }));

const who = { agentId: 'report-agent', reason: 'VN report test' };
let seq = 0;
const k = (label: string) => `vn-report-${label}-${++seq}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function run(tool: string, input: Record<string, unknown>): Promise<any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}

const Q3 = { fromDate: '2026-07-01', toDate: '2026-09-30' };
const AUG_SEP = { fromDate: '2026-08-01', toDate: '2026-09-30' };

type Amounts = Record<string, string>;
const n = (x: string) => Number(x);

test('setup: purchase list and sales e-invoices, posted', async (t) => {
  const p = await run('import_purchase_invoices', {
    idempotencyKey: k('pi'),
    ...who,
    layout: 'vat-list',
    content: LIST,
    account: '64227',
    accounts: [{ taxId: '9900000102', account: '242-05' }],
  });
  const s = await run('import_sales_invoices', {
    idempotencyKey: k('si'),
    ...who,
    layout: 'einvoice-xml',
    files: FILES,
    series: ['1C26TXX'],
    account: '5113-05',
    sellerTaxId: '9900000999',
  });
  t.deepEqual([p.created, s.created], [5, 3], 'drafts');
  // A journal entry, so that 6422 has three children, one on the credit
  // side, and 112 a sub-account.
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date: '2026-08-20',
    referenceNumber: 'PK08-020',
    userRemark: 'report test',
    lines: [
      { account: '1121-02', debit: '50003' },
      { account: '3388-05', credit: '50003' },
      { account: '64225', debit: '7001' },
      { account: '642290', credit: '3001' },
      { account: '1121-02', credit: '4000' },
    ],
  });
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [
      ...p.drafts,
      ...s.drafts,
      { schemaName: 'JournalEntry', name: je.name ?? je.draft?.name },
    ],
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
  t.equal(posted.posted, 9, 'posted');
});

test('get_trial_balance_tt133: equals the ledger, parents are the sum of their children', async (t) => {
  const tt = await run('get_trial_balance_tt133', AUG_SEP);
  const tb = await run('get_trial_balance', AUG_SEP);
  t.equal(tt.balanced, true, 'balanced');
  // In code order, as the CĐSPS: the level-1 codes ascend, and every row
  // after its parent's.
  const top = tt.rows
    .filter((r: { level: number }) => r.level === 1)
    .map((r: { accountNumber: string }) => r.accountNumber);
  t.deepEqual(top, [...top].sort(), `level-1 codes ascend: ${top.join(' ')}`);
  t.ok(top.length >= 6 && top[0] === '112', 'from 112');
  const codes = tt.rows.map((r: { accountNumber: string }) => r.accountNumber);
  t.deepEqual(codes, [...codes].sort(), 'every row in code order');
  t.deepEqual(
    [tt.totals.periodDebit, tt.totals.periodCredit].map(n),
    [tb.totals.debit, tb.totals.credit].map(n),
    'period totals equal get_trial_balance'
  );
  t.ok(n(tt.totals.openingDebit) > 0, 'July is the opening');

  // Every leaf equals get_trial_balance's row for that account.
  const leaves = tt.rows.filter((r: { isGroup: boolean }) => !r.isGroup);
  let same = 0;
  for (const r of leaves) {
    const a = tb.accounts.find(
      (x: { account: string }) => x.account === r.account
    );
    if (
      a &&
      [
        [r.openingDebit, a.openingDebit],
        [r.openingCredit, a.openingCredit],
        [r.periodDebit, a.debit],
        [r.periodCredit, a.credit],
        [r.closingDebit, a.closingDebit],
        [r.closingCredit, a.closingCredit],
      ].every(([x, y]) => n(x) === n(y))
    )
      same++;
  }
  t.equal(same, leaves.length, `${leaves.length} leaves equal the ledger`);
  t.equal(
    leaves.length,
    tb.accounts.length,
    'and get_trial_balance has no other account'
  );

  // A parent is the sum of its children: net opening and closing, gross period.
  const net = (r: Amounts, side: 'opening' | 'closing') =>
    n(r[`${side}Debit`]) - n(r[`${side}Credit`]);
  let parents = 0;
  for (const p of tt.rows.filter((r: { isGroup: boolean }) => r.isGroup)) {
    const kids = tt.rows.filter(
      (r: { parentAccount: string }) => r.parentAccount === p.account
    );
    if (!kids.length) continue;
    const sum = (f: (r: Amounts) => number) =>
      kids.reduce((a: number, r: Amounts) => a + f(r), 0);
    const ok =
      sum((r) => net(r, 'opening')) === net(p, 'opening') &&
      sum((r) => n(r.periodDebit)) === n(p.periodDebit) &&
      sum((r) => n(r.periodCredit)) === n(p.periodCredit) &&
      sum((r) => net(r, 'closing')) === net(p, 'closing') &&
      kids.every((r: { level: number }) => r.level === p.level + 1);
    t.ok(ok, `${p.accountNumber}: the sum of its ${kids.length} children`);
    parents++;
  }
  t.ok(parents >= 5, `${parents} parents checked`);
  const p6422 = tt.rows.find(
    (r: { accountNumber: string }) => r.accountNumber === '6422'
  );
  t.equal(
    tt.rows.filter(
      (r: { parentAccount: string }) => r.parentAccount === p6422.account
    ).length,
    3,
    '6422 has three children (64225, 64227 and 642290, a credit)'
  );
  const vat = tt.rows.find(
    (r: { accountNumber: string }) => r.accountNumber === '1331'
  );
  t.deepEqual(
    [vat.level, vat.isGroup, vat.parentAccount !== null],
    [2, false, true],
    '1331 is a level-2 leaf under 133'
  );
});

test('get_trial_balance_tt133 csv: the CĐSPS columns, read back by the CĐSPS parser', async (t) => {
  const json = await run('get_trial_balance_tt133', AUG_SEP);
  const out = await run('get_trial_balance_tt133', {
    ...AUG_SEP,
    format: 'csv',
  });
  t.equal(out.rows, undefined, 'no rows object with csv');
  t.equal(out.rowCount, json.rows.length);
  t.deepEqual(out.totals, json.totals, 'the same totals');
  const parsed = parseTrialBalance(parseCsv(out.csv));
  t.deepEqual(parsed.badRows, [], 'every row reads');
  t.deepEqual(
    parsed.rows.map((r) => [
      r.code,
      r.name,
      ...[r.openDr, r.openCr, r.periodDr, r.periodCr, r.closeDr, r.closeCr].map(
        String
      ),
    ]),
    json.rows.map((r: Amounts) => [
      r.accountNumber,
      r.name,
      ...[
        'openingDebit',
        'openingCredit',
        'periodDebit',
        'periodCredit',
        'closingDebit',
        'closingCredit',
      ].map((c) => String(BigInt(r[c]) * 10n ** 12n)),
    ]),
    'code, name and the six amounts, row for row'
  );
});

test('get_vat_invoice_list: VAT equals the movement on 1331 and 33311, net + VAT the party movement', async (t) => {
  const tb = await run('get_trial_balance', Q3);
  const move = async (code: string) => {
    const name = (await getAccountByCode(fyo, code))!.name;
    const a = tb.accounts.find((x: { account: string }) => x.account === name);
    return a ? n(a.debit) - n(a.credit) : 0;
  };
  const purchase = await run('get_vat_invoice_list', {
    kind: 'purchase',
    ...Q3,
  });
  t.equal(purchase.total.invoices, 5, 'five purchase invoices');
  t.equal(n(purchase.total.vat), await move('1331'), 'input VAT = 1331');
  t.equal(
    n(purchase.total.net) + n(purchase.total.vat),
    -(await move('331')),
    'net + VAT = 331'
  );
  const usd = purchase.rows.find(
    (r: { invoiceNumber: string }) => r.invoiceNumber === '100'
  );
  t.deepEqual(
    usd.foreignBasis,
    { currency: 'USD', foreignNet: '0.56', exchangeRate: '25432' },
    'the converted row keeps its basis'
  );

  const sales = await run('get_vat_invoice_list', { kind: 'sales', ...Q3 });
  t.equal(n(sales.total.vat), -(await move('33311')), 'output VAT = 33311');
  t.equal(
    n(sales.total.net) + n(sales.total.vat),
    await move('131'),
    'net + VAT = 131'
  );
  t.deepEqual(
    sales.byRate.map((r: { rate: string }) => r.rate),
    ['10', '8', 'KCT'],
    'by rate, in order'
  );
});

test('get_vat_invoice_list csv: the Bảng kê columns, read back by the vat-list parser', async (t) => {
  for (const kind of ['purchase', 'sales'] as const) {
    const json = await run('get_vat_invoice_list', { kind, ...Q3 });
    const out = await run('get_vat_invoice_list', {
      kind,
      ...Q3,
      format: 'csv',
    });
    t.deepEqual(
      [out.rows, out.rowCount, out.total],
      [undefined, json.rows.length, json.total],
      `${kind}: rowCount and totals`
    );
    const parsed = parseVatList(parseCsv(out.csv));
    t.deepEqual(parsed.badRows, [], `${kind}: the header is found`);
    t.equal(parsed.amountsCurrency, 'VND', `${kind}: the unit is declared`);
    const got = parsed.invoices.flatMap((i) =>
      i.lines.map((l) => [
        i.series,
        i.number,
        i.date,
        i.taxId,
        l.category,
        String(l.net / 10n ** 12n),
        String(l.vat / 10n ** 12n),
      ])
    );
    const want = json.rows.map((r: Amounts) => [
      r.invoiceSeries,
      r.invoiceNumber,
      r.invoiceDate,
      r.taxId ?? '',
      r.rate,
      r.net,
      r.vat,
    ]);
    const key = (x: unknown[]) => x.join('|');
    t.deepEqual(
      got.map(key).sort(),
      want.map(key).sort(),
      `${kind}: every row, as the list parser reads it`
    );
    if (kind === 'purchase') {
      const usd = parsed.invoices.find((i) => i.number === '100')!;
      t.deepEqual(
        [usd.currency, statedConversion(usd.description, 'USD')],
        ['USD', { original: '0,56 USD', rate: '25.432 VND/USD' }],
        'the basis is written as the Bảng kê states it'
      );
    }
  }
});

test('input errors', async (t) => {
  try {
    await invokeAgentTool(fyo, 'get_vat_invoice_list', {
      kind: 'sales',
      fromDate: '2026-09-30',
      toDate: '2026-07-01',
    });
    t.fail('expected an error');
  } catch (e) {
    t.ok(
      e instanceof AgentToolError && e.code === 'VALIDATION_ERROR',
      'toDate before fromDate'
    );
  }
  try {
    await invokeAgentTool(fyo, 'get_vat_invoice_list', {
      kind: 'both',
      ...Q3,
    });
    t.fail('expected an error');
  } catch (e) {
    t.ok(
      e instanceof AgentToolError && e.code === 'VALIDATION_ERROR',
      'kind is sales or purchase'
    );
  }
});

closeTestFyo(fyo, __filename);
