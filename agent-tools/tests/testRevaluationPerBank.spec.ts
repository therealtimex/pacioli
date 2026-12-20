/**
 * The closing-rate advice for Vietnam (JOURNAL_RECIPES.md §8d): under TT99 a
 * USD demand deposit is revalued at the average rate of the bank that holds
 * it, so a company with two banks makes one draft per bank. The usual bank's
 * draft also names the cash and loans, which belong to no bank, and is the
 * only one with the invoices. Here those steps are followed as written,
 * on the TT133 chart (the steps don't depend on the chart). All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import {
  createSubAccount,
  getAccountByCode,
} from 'models/baseModels/Account/accountCode';
import { getForeignBalance } from 'models/baseModels/JournalEntry/foreignCurrency';
import { resolveSetupWizardOptions } from 'server/core';
import { setPeriodLock } from 'models/closing/periodLock';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';

const APPROVER_TOKEN = 'test-approver-token-reval-banks-0123456';
const DAY = '2026-12-31';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
const write = async (tool: string, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `reval-bank-${++seq}`,
      agentId: 'reval-agent',
      reason: 'revaluation test',
      ...input,
    })
  ).result as Any;

async function post(documents: { schemaName: string; name: string }[]) {
  const req = await write('request_batch_approval', { documents });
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
  return (await write('submit_batch', { batchId: req.batch.id })).posted;
}

const byCode = async (code: string) =>
  (await getAccountByCode(fyo, code))!.name;
const read = async (tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, tool, input)).result as Any;
/** Issue 186: the accounts the year-end check lists, and its `ready`. */
async function listed(toDate = DAY) {
  const out = await read('get_period_close_check', {
    fromDate: '2026-01-01',
    toDate,
  });
  const rows = (out.yearEnd?.foreignAccountsNotRevalued ?? []) as Any[];
  return {
    ready: out.ready as boolean,
    yearEnd: !!out.yearEnd,
    owed: rows
      .filter((r) => r.liability)
      .map((r) => (r.account as string).slice(0, 7)),
    rows: rows.map((r) => [
      (r.account as string).slice(0, 7),
      r.currency,
      r.foreignBalance,
      r.bookBalance,
      r.changedSince,
    ]),
  };
}

const names = new Map<string, string>();
const book = async (code: string) => {
  const b = await getForeignBalance(fyo, names.get(code)!, DAY);
  return [b.foreign.float, b.base.float];
};
let invoice = '';
let usualEntry = '';

test('setup: USD at two banks, and a USD purchase invoice', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Hai Ngân Hàng Thử',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const [parent, code, name, currency] of [
    ['1122', '1122-01', 'Ngân hàng thường dùng (USD)', 'USD'],
    ['1122', '1122-02', 'Ngân hàng khác (USD)', 'USD'],
    // No entries: never listed (issue 186).
    ['1122', '1122-03', 'Ngân hàng chưa dùng (USD)', 'USD'],
    ['1112', '1112-01', 'Tiền mặt (USD)', 'USD'],
    ['3411', '3411-01', 'Vay ngân hàng (USD)', 'USD'],
    ['515', '515-05', 'Lãi tỷ giá (thử nghiệm)', undefined],
    ['635', '635-05', 'Lỗ tỷ giá (thử nghiệm)', undefined],
  ] as const) {
    const out = await createSubAccount(fyo, { parent, code, name, currency });
    names.set(code, out.name);
  }
  await write('update_accounting_settings', {
    exchangeGainAccount: '515-05',
    exchangeLossAccount: '635-05',
    exchangeRevaluationAccount: '4131',
  });
  await write('create_party', {
    name: 'Pacific Parts Inc',
    role: 'Supplier',
    currency: 'USD',
  });
  await write('create_item', {
    name: 'Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: await byCode('5113'),
    expenseAccount: await byCode('632'),
    tax: null,
  });
  const entry = async (
    account: string,
    usd: string,
    vnd: string,
    owed = false
  ) =>
    (
      await write('create_draft_journal_entry', {
        date: '2026-11-02',
        lines: [
          {
            account,
            [owed ? 'foreignCredit' : 'foreignDebit']: usd,
            exchangeRate: '25000',
          },
          { account: '4111', [owed ? 'debit' : 'credit']: vnd },
        ],
      })
    ).name as string;
  const a = await entry('1122-01', '1000', '25000000');
  const b = await entry('1122-02', '2000', '50000000');
  const cash = await entry('1112-01', '100', '2500000');
  const loan = await entry('3411-01', '500', '12500000', true);
  const bill = await write('create_draft_purchase_invoice', {
    party: 'Pacific Parts Inc',
    date: '2026-11-20',
    payableAccount: await byCode('331'),
    exchangeRate: '25300',
    items: [{ item: 'Service', quantity: 1, rate: '500.00', tax: null }],
  });
  invoice = bill.name;
  t.equal(
    await post([
      { schemaName: 'JournalEntry', name: a },
      { schemaName: 'JournalEntry', name: b },
      { schemaName: 'JournalEntry', name: cash },
      { schemaName: 'JournalEntry', name: loan },
      { schemaName: 'PurchaseInvoice', name: invoice },
    ]),
    5
  );
});

test('issue 186: the year-end check lists each foreign account no revaluation covers', async (t) => {
  const before = await listed();
  t.deepEqual(before.rows, [
    ['1112-01', 'USD', '100.00', '2500000', null],
    ['1122-01', 'USD', '1000.00', '25000000', null],
    ['1122-02', 'USD', '2000.00', '50000000', null],
    ['3411-01', 'USD', '-500.00', '-12500000', null],
  ]);
  t.deepEqual(before.owed, ['3411-01'], 'the loan is a debt');
  t.ok(before.ready, 'a reminder: it blocks nothing');
  const month = await listed('2026-11-30');
  t.deepEqual([month.yearEnd, month.rows], [false, []], 'a month end: none');
});

test('one draft per bank, the invoices on one: each at its own rate, and neither is stale', async (t) => {
  // The usual bank's average, 25,600; the other bank's, 25,400.
  const usual = await write('create_draft_revaluation', {
    date: DAY,
    accounts: ['1122-01', '1112-01', '3411-01'],
    invoices: true,
    rates: [{ currency: 'USD', rate: '25600' }],
  });
  const remark = await fyo.doc.getDoc('JournalEntry', usual.journalEntry.name);
  t.ok(
    String(remark.remarkEn).startsWith('Revaluation of foreign-currency balances and open invoices') &&
      remark.userRemark !== remark.remarkEn,
    `Vietnamese revaluation draft keeps its English copy: ${remark.userRemark} / ${remark.remarkEn}`
  );
  const settings = fyo.singles.AccountingSettings as Any;
  const country = settings.country;
  settings.country = 'Poland';
  let other: Any;
  try {
    other = await write('create_draft_revaluation', {
      date: DAY,
      accounts: ['1122-02'],
      rates: [{ currency: 'USD', rate: '25400' }],
    });
  } finally {
    settings.country = country;
  }
  const polish = await fyo.doc.getDoc('JournalEntry', other.journalEntry.name);
  t.ok(
    String(polish.userRemark).includes('USD') &&
      String(polish.remarkEn).startsWith('Revaluation of foreign-currency balances') &&
      polish.userRemark !== polish.remarkEn,
    `Polish revaluation draft keeps its English copy: ${polish.userRemark} / ${polish.remarkEn}`
  );
  const seen = (out: Any) =>
    (out.lines as Any[]).map((l) => [
      l.invoice?.name ?? l.account,
      l.rate,
      l.difference,
    ]);
  t.deepEqual(
    seen(usual),
    [
      [names.get('1112-01'), '25600', '60000'],
      [names.get('1122-01'), '25600', '600000'],
      [names.get('3411-01'), '25600', '-300000'],
      [invoice, '25600', '-150000'],
    ],
    'the usual bank: cash, its deposit, the loan and the invoice, at one rate'
  );
  t.deepEqual(
    seen(other),
    [[names.get('1122-02'), '25400', '800000']],
    'the other bank: its deposit only'
  );
  t.equal(
    await post([{ schemaName: 'JournalEntry', name: usual.journalEntry.name }]),
    1
  );
  t.deepEqual(
    (await listed()).rows,
    [['1122-02', 'USD', '2000.00', '50000000', null]],
    'issue 186: the account that draft did not name: none found, not changed since'
  );
  t.equal(
    await post([{ schemaName: 'JournalEntry', name: other.journalEntry.name }]),
    1,
    'the first posted does not make the second stale'
  );
  usualEntry = usual.journalEntry.name;
  t.deepEqual((await listed()).rows, [], 'issue 186: nothing left to list');
  t.deepEqual(await book('1122-01'), [1000, 25600000]);
  t.deepEqual(await book('1122-02'), [2000, 50800000]);
  t.deepEqual(await book('1112-01'), [100, 2560000]);
  t.deepEqual(await book('3411-01'), [-500, -12800000]);
});

test('why the invoices go on one draft: accounts does not limit them', async (t) => {
  const again = await write('create_draft_revaluation', {
    date: DAY,
    accounts: ['1122-02'],
    invoices: true,
    rates: [{ currency: 'USD', rate: '25400' }],
  });
  t.deepEqual(
    (again.lines as Any[])
      .filter((l) => l.difference !== '0')
      .map((l) => [l.invoice?.name, l.rate, l.difference]),
    [[invoice, '25400', '100000']],
    'set on the second bank too, the invoice would move to its rate'
  );
});

/** USD 10 into the cash account on the year's last day. */
const move = async (exchangeRate: string, vnd: string) =>
  (
    await write('create_draft_journal_entry', {
      date: DAY,
      lines: [
        { account: '1112-01', foreignDebit: '10', exchangeRate },
        { account: '4111', credit: vnd },
      ],
    })
  ).name as string;

test('issue 186: a later entry dated in the year moves it off the rate; at the rate, it does not', async (t) => {
  const same = await move('25600', '256000');
  await post([{ schemaName: 'JournalEntry', name: same }]);
  t.deepEqual((await listed()).rows, [], 'booked at the closing rate');
  const off = await move('25000', '250000');
  await post([{ schemaName: 'JournalEntry', name: off }]);
  t.deepEqual(
    (await listed()).rows,
    [['1112-01', 'USD', '120.00', '3066000', usualEntry]],
    'changed since, naming the revaluation'
  );
});

test('issue 186: after the closing entries, a revaluation posts and they can be drafted again (what Month end says)', async (t) => {
  const close = async () => {
    const out = await write('create_draft_closing_entries', { toDate: DAY });
    return (out.journalEntries ?? out.entries) as Any[];
  };
  const named = (d: Any) =>
    (d.journalEntry?.name ?? d.name?.name ?? d.name) as string;
  const postAll = async (entries: Any[]) =>
    post(entries.map((d) => ({ schemaName: 'JournalEntry', name: named(d) })));
  const first = await close();
  t.equal(await postAll(first), first.length, 'the year closed');
  const rv = await write('create_draft_revaluation', {
    date: DAY,
    rates: [{ currency: 'USD', rate: '25700' }],
  });
  const lock = (lockDate: string, reopen = false) =>
    setPeriodLock(fyo, {
      lockDate,
      ...(reopen ? { reopen } : {}),
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'the year is checked',
    });
  const revalued = async () => {
    try {
      return await post([
        { schemaName: 'JournalEntry', name: rv.journalEntry.name },
      ]);
    } catch (err) {
      return String((err as Error).message);
    }
  };
  await lock(DAY);
  t.notEqual(await revalued(), 1, 'the books closed up to that day: refused');
  t.deepEqual(
    (await listed()).rows.map((r) => r[0]),
    ['1112-01'],
    'so the account that changed stays listed'
  );
  await lock('2026-12-30', true);
  t.equal(await revalued(), 1, 'reopened to the day before: it posts');
  t.deepEqual((await listed()).rows, [], 'and nothing is left to list');
  const second = await close();
  t.ok(second.length > 0, 'closing entries for the difference');
  t.equal(await postAll(second), second.length);
  // 130 USD at 3,328,000 VND: the first revaluation's rate (25,600), not
  // the last one's (25,700).
  const back = await move('24400', '244000');
  await post([{ schemaName: 'JournalEntry', name: back }]);
  t.deepEqual(
    (await listed()).rows,
    [['1112-01', 'USD', '130.00', '3328000', rv.journalEntry.name]],
    'two revaluations that day: the last one sets the rate, and is named'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
