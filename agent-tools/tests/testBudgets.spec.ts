/**
 * #43 budgets against actuals (lead tools-task r15 and r17; core-dev-2's
 * review of the schema a5880ec6), on a synthetic Vietnam (VND) company and
 * a synthetic US (USD) one.
 *
 * Done when (#43): a budget per account and month; the variance report's
 * actuals equal the ledger (and the monthly P&L: closing entries left out
 * for income and expense); variance = actual − budget, groups the sums of
 * their children.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { monthsOf, spread } from '../budgets/budgets';
import { parseUnits } from '../decimal';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { dateFromISO } from '../money';
import { budgetHistory } from '../tools/budgets';
import { handleViewRequest } from '../viewHttp';
import { DATABASE_ERROR_MESSAGE } from 'utils/sqlError';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-budgets-0123456789abcdef';

function harness(fyo: Fyo, tag: string) {
  let seq = 0;
  const read = async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;
  const write = (tool: string, input: Record<string, unknown>, key?: string) =>
    read(tool, {
      idempotencyKey: key ?? `${tag}-${tool}-${++seq}`,
      agentId: 'budget-agent',
      reason: 'budget test',
      ...input,
    });
  const refusal = async (
    tool: string,
    input: Record<string, unknown>,
    asWrite = true
  ): Promise<AgentToolError> => {
    try {
      await (asWrite ? write(tool, input) : read(tool, input));
    } catch (e) {
      if (e instanceof AgentToolError) return e;
      throw e;
    }
    throw new Error(`${tool}: expected a refusal`);
  };
  const fieldsOf = (e: AgentToolError) =>
    ((e.details?.issues as Any[]) ?? [{ field: e.details?.field }]).map(
      (i) => i.field
    );
  const view = (
    route: string,
    query: Record<string, string> = {},
    token: string | null = APPROVER_TOKEN
  ) =>
    handleViewRequest(
      {
        method: 'GET',
        route: route as Any,
        query,
        headers: token ? { authorization: `Bearer ${token}` } : {},
      },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  return { read, write, refusal, fieldsOf, view };
}

async function leaves(
  fyo: Fyo,
  rootType: string,
  extra: Record<string, unknown> = {}
) {
  return (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'parentAccount', 'accountType'],
      filters: { rootType, isGroup: false, ...extra },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  ).filter((a) => !['Receivable', 'Payable', 'Stock'].includes(a.accountType));
}

async function postJE(
  fyo: Fyo,
  date: string,
  rows: [string, number, number][],
  opts: { entryType?: string; cancel?: boolean } = {}
) {
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: opts.entryType ?? 'Journal Entry',
    date: dateFromISO(date),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account,
      debit: fyo.pesa(debit),
      credit: fyo.pesa(credit),
    });
  await je.sync();
  await je.submit();
  if (opts.cancel) await je.cancel();
  return je.name!;
}

/**
 * The independent sum: live ledger rows, per account and month, by JS;
 * `skip` (closing entries) left out on income and expense accounts.
 */
async function ledgerSums(fyo: Fyo, skip: Set<string>) {
  const pl = new Set(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { rootType: ['in', ['Income', 'Expense']] },
      })) as Any[]
    ).map((x) => x.name as string)
  );
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'date', 'debit', 'credit', 'reverted', 'referenceName'],
  })) as Any[];
  const out = new Map<string, number>();
  for (const r of rows) {
    if (r.reverted) continue;
    const d = r.date instanceof Date ? r.date.toISOString() : String(r.date);
    const key = `${r.account}|${d.slice(0, 7)}`;
    // Closing entries are left out for income and expense only.
    if (skip.has(r.referenceName) && pl.has(r.account)) continue;
    out.set(key, (out.get(key) ?? 0) + Number(r.debit) - Number(r.credit));
  }
  return out;
}

const sign = (rootType: string) =>
  rootType === 'Asset' || rootType === 'Expense' ? 1 : -1;

/* ------------------------------------------------------------------ */
/* Vietnam                                                             */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo();
  const h = harness(fyo, 'vn');
  const a: Record<string, string> = {};

  test('VN setup: a synthetic VND company, entries in 2026', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty Ngân sách Thử',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    const exp = await leaves(fyo, 'Expense');
    const inc = await leaves(fyo, 'Income');
    const cash = await leaves(fyo, 'Asset', { accountType: 'Cash' });
    const eq = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
        filters: { rootType: 'Equity', isGroup: false },
      })) as Any[]
    ).find((x) => /^421/.test(x.accountNumber ?? x.name));
    a.e1 = exp[0].name;
    a.e2 = exp[1].name;
    a.i1 = inc[0].name;
    a.cash = cash[0].name;
    a.re = eq.name;
    a.expGroup = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['parentAccount'],
        filters: { name: a.e1 },
      })) as Any[]
    )[0].parentAccount;
    t.ok(
      a.e1 && a.e2 && a.i1 && a.cash && a.re && a.expGroup,
      'accounts found'
    );

    // January: 1,000,000 spent on the 31st (the month's last day: the
    // west-of-UTC trap), a cancelled entry; February: income on the 1st.
    a.je1 = await postJE(fyo, '2026-01-31', [
      [a.e1, 1000000, 0],
      [a.cash, 0, 1000000],
    ]);
    a.jeCancelled = await postJE(
      fyo,
      '2026-01-15',
      [
        [a.e1, 777000, 0],
        [a.cash, 0, 777000],
      ],
      { cancel: true }
    );
    a.je2 = await postJE(fyo, '2026-02-01', [
      [a.cash, 5000000, 0],
      [a.i1, 0, 5000000],
    ]);
    a.je3 = await postJE(fyo, '2026-02-10', [
      [a.e2, 300000, 0],
      [a.cash, 0, 300000],
    ]);
    // The year-end close (entryType Closing Entry): income to retained
    // earnings, expenses too, on 31 December.
    a.close = await postJE(
      fyo,
      '2026-12-31',
      [
        [a.i1, 5000000, 0],
        [a.e1, 0, 1000000],
        [a.e2, 0, 300000],
        [a.re, 0, 3700000],
      ],
      { entryType: 'Closing Entry' }
    );
    t.pass(
      `entries ${a.je1} ${a.je2} ${a.je3}, cancelled ${a.jeCancelled}, closing ${a.close}`
    );
  });

  test('VN set_budget: create by name (trimmed, NFC), lines and an annual spread, audited', async (t) => {
    const typed = '  Kế hoạch 2026 '.normalize('NFD');
    const out = await h.write('set_budget', {
      name: typed,
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      description: 'Bản gốc',
      lines: [
        { account: a.e1, period: '2026-01', amount: '900000' },
        { account: a.e1, period: '2026-02', amount: '900000' },
        { account: a.i1, period: '2026-02', amount: '4000000' },
      ],
      annual: [{ account: a.e2, amount: '1000000' }],
    });
    t.equal(out.changed, true);
    t.equal(out.budget.name, 'Kế hoạch 2026', 'trimmed');
    t.ok(
      out.budget.name === out.budget.name.normalize('NFC'),
      'stored composed (NFC)'
    );
    t.notOk(
      await fyo.db.exists('Budget', 'Kế hoạch 2026'.normalize('NFD')),
      'no decomposed row'
    );
    const e2 = out.budget.lines.filter((l: Any) => l.account === a.e2);
    t.deepEqual(
      [e2.length, e2[0].amount, e2[11].amount],
      [12, '83333', '83337'],
      'annual 1,000,000 ₫: 83,333 × 11 and the remainder 83,337 on December'
    );
    t.equal(
      e2.reduce((s: number, l: Any) => s + Number(l.amount), 0),
      1000000,
      'the spread adds up exactly'
    );
    const hist = await budgetHistory(fyo, 'Kế hoạch 2026');
    t.deepEqual(
      hist.map((x: Any) => x.kind),
      ['BudgetAdded'],
      'audited, no approval'
    );

    const list = await h.read('get_budgets', {});
    t.deepEqual(
      list.budgets.map((b: Any) => [b.name, b.lineCount, b.accountCount]),
      [['Kế hoạch 2026', 15, 3]]
    );
    const one = await h.read('get_budgets', {
      name: 'Kế hoạch 2026'.normalize('NFD'),
    });
    t.equal(one.budgets[0].lines.length, 15, 'by name, typed either way');
    t.equal(one.budgets[0].history.length, 1, 'with its history');
  });

  test('VN set_budget: names, create vs change (CONFLICT / NOT_FOUND)', async (t) => {
    const base = {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      lines: [{ account: a.e1, period: '2026-03', amount: '1' }],
    };
    const taken = await h.refusal('set_budget', {
      ...base,
      name: 'Kế hoạch 2026',
    });
    t.deepEqual(
      [taken.code, taken.message.includes('"Kế hoạch 2026"')],
      ['CONFLICT', true],
      'creating an existing name: CONFLICT naming it, no SQL error'
    );
    const missing = await h.refusal('set_budget', {
      ...base,
      budget: 'Không có',
    });
    t.deepEqual(
      [missing.code, h.fieldsOf(missing)],
      ['NOT_FOUND', ['budget']],
      'changing a budget that does not exist: NOT_FOUND'
    );
    const both = await h.refusal('set_budget', {
      ...base,
      name: 'A',
      budget: 'Kế hoạch 2026',
    });
    t.equal(both.code, 'VALIDATION_ERROR', 'name and budget together: refused');
    const neither = await h.refusal('set_budget', base);
    t.equal(neither.code, 'VALIDATION_ERROR', 'neither: refused');

    // A second budget for the same year, by name.
    const rev = await h.write('set_budget', {
      ...base,
      name: 'Điều chỉnh 2026',
    });
    t.equal(rev.changed, true, 'several budgets per year');

    // Changing: lines replaced, before and after audited.
    const changed = await h.write('set_budget', {
      ...base,
      budget: 'Điều chỉnh 2026',
      lines: [
        { account: a.e1, period: '2026-03', amount: '2' },
        { account: a.e1, period: '2026-04', amount: '3' },
      ],
    });
    t.deepEqual(
      [
        changed.changed,
        changed.budget.lines.map((l: Any) => [l.period, l.amount]),
      ],
      [
        true,
        [
          ['2026-03', '2'],
          ['2026-04', '3'],
        ],
      ],
      'the lines replaced'
    );
    const hist = await budgetHistory(fyo, 'Điều chỉnh 2026');
    const last = hist[hist.length - 1] as Any;
    t.deepEqual(
      [
        hist.map((x: Any) => x.kind),
        last.before?.lines?.length,
        last.after?.lines?.length,
        last.agentId,
        last.reason,
        /^\d{4}-\d{2}-\d{2}T/.test(last.at),
      ],
      [
        ['BudgetAdded', 'BudgetChanged'],
        1,
        2,
        'budget-agent',
        'budget test',
        true,
      ],
      'BudgetChanged: who, and the lines before and after'
    );
    const same = await h.write('set_budget', {
      ...base,
      budget: 'Điều chỉnh 2026',
      lines: [
        { account: a.e1, period: '2026-04', amount: '3' },
        { account: a.e1, period: '2026-03', amount: '2.00' },
      ],
    });
    t.equal(same.changed, false, 'the same budget again: changed false');

    // Lead tools-task r20 (verifier-2 r27 note 1): names compare ignoring
    // letter case and extra spaces, as party names do; stored as typed.
    for (const typed of [
      'kế hoạch 2026',
      '  KẾ   HOẠCH 2026'.normalize('NFD'),
    ]) {
      const e = await h.refusal('set_budget', { ...base, name: typed });
      t.deepEqual(
        [e.code, e.details?.existing, e.message.includes('"Kế hoạch 2026"')],
        ['CONFLICT', 'Kế hoạch 2026', true],
        `"${typed}" at create: CONFLICT naming "Kế hoạch 2026"`
      );
    }
    t.equal(
      (await fyo.db.getAllRaw('Budget', { fields: ['name'] })).length,
      2,
      'no second budget'
    );
    const byCase = await h.write('set_budget', {
      ...base,
      budget: 'ĐIỀU CHỈNH 2026',
      lines: [
        { account: a.e1, period: '2026-03', amount: '2' },
        { account: a.e1, period: '2026-04', amount: '4' },
      ],
    });
    t.deepEqual(
      [byCase.changed, byCase.budget.name, byCase.budget.lines[1].amount],
      [true, 'Điều chỉnh 2026', '4'],
      '`budget` finds it whatever the case; the stored name keeps its case'
    );
    t.notOk(
      await fyo.db.exists('Budget', 'ĐIỀU CHỈNH 2026'),
      'no budget under the typed case'
    );
    const found = await h.read('get_budgets', { name: 'điều chỉnh 2026' });
    t.equal(found.budgets[0].name, 'Điều chỉnh 2026', 'get_budgets too');
    const v = await h.read('get_budget_variance', {
      budget: 'ĐIỀU chỉnh 2026',
    });
    t.equal(v.budget, 'Điều chỉnh 2026', 'and get_budget_variance');
    const mixed = await h.write('set_budget', {
      ...base,
      name: 'Plan B Mixed',
    });
    t.equal(mixed.budget.name, 'Plan B Mixed', 'a new name is stored as typed');
  });

  test('VN set_budget: refusals, each naming its line', async (t) => {
    const base = { name: 'Sai', fromDate: '2026-01-01', toDate: '2026-12-31' };
    const cases: [string, Record<string, unknown>, string][] = [
      [
        'a group account',
        { lines: [{ account: a.expGroup, period: '2026-01', amount: '1' }] },
        'lines[0].account',
      ],
      [
        'a month outside the year',
        { lines: [{ account: a.e1, period: '2027-01', amount: '1' }] },
        'lines[0].period',
      ],
      [
        'not a month',
        { lines: [{ account: a.e1, period: '2026-13', amount: '1' }] },
        'lines[0].period',
      ],
      [
        '5.5 ₫: below the minor unit',
        { lines: [{ account: a.e1, period: '2026-01', amount: '5.5' }] },
        'lines[0].amount',
      ],
      [
        'an annual amount below the minor unit',
        { annual: [{ account: a.e1, amount: '1200.5' }] },
        'annual[0].amount',
      ],
      [
        'an account and month twice',
        {
          lines: [
            { account: a.e1, period: '2026-01', amount: '1' },
            { account: a.e1, period: '2026-01', amount: '2' },
          ],
        },
        'lines[1]',
      ],
      [
        'a line and the annual spread on the same month',
        {
          lines: [{ account: a.e1, period: '2026-05', amount: '1' }],
          annual: [{ account: a.e1, amount: '12' }],
        },
        'annual[0]',
      ],
      ['no lines (an empty budget)', { lines: [] }, 'lines'],
      [
        'not a fiscal year',
        {
          fromDate: '2026-02-01',
          toDate: '2027-01-31',
          lines: [{ account: a.e1, period: '2026-02', amount: '1' }],
        },
        'toDate',
      ],
      [
        'half a year',
        {
          toDate: '2026-06-30',
          lines: [{ account: a.e1, period: '2026-02', amount: '1' }],
        },
        'toDate',
      ],
    ];
    for (const [what, input, field] of cases) {
      const e = await h.refusal('set_budget', { ...base, ...input });
      t.ok(
        e.code === 'VALIDATION_ERROR' && h.fieldsOf(e).includes(field),
        `${what}: refused at ${field} (${h.fieldsOf(e).join(', ')}: ${
          e.message
        })`
      );
    }
    t.notOk(await fyo.db.exists('Budget', 'Sai'), 'nothing saved');
  });

  test('VN Budget model: one line per account and month, on every path', async (t) => {
    const doc = (name: string, lines: [string, string][]) =>
      fyo.doc.getNewDoc('Budget', {
        name,
        fromDate: dateFromISO('2026-01-01'),
        toDate: dateFromISO('2026-12-31'),
        lines: lines.map(([account, period]) => ({
          account,
          period,
          amount: fyo.pesa(1),
        })),
      });
    let message = '';
    try {
      await doc('Trùng', [
        [a.e1, '2026-03'],
        [a.e1, '2026-03'],
      ]).sync();
    } catch (e) {
      message = (e as Error).message;
    }
    t.ok(
      message.includes(a.e1) &&
        message.includes('2026-03') &&
        /twice/.test(message),
      `a duplicate refused by the model, naming the account and month (${message})`
    );
    t.notOk(await fyo.db.exists('Budget', 'Trùng'), 'not saved');
    await doc('Hai tháng', [
      [a.e1, '2026-03'],
      [a.e1, '2026-04'],
    ]).sync();
    t.ok(
      await fyo.db.exists('Budget', 'Hai tháng'),
      'two months for one account: accepted'
    );
    for (const [period, what] of [
      ['2027-01', 'outside the budget'],
      ['2026-1', 'a month'],
    ]) {
      let m = '';
      try {
        await doc(`Kỳ ${period}`, [[a.e1, period]]).sync();
      } catch (e) {
        m = (e as Error).message;
      }
      t.ok(m.includes(what), `the model refuses period ${period} (${m})`);
    }
    // Changed through the Doc: the duplicate is refused there too.
    const d = await fyo.doc.getDoc('Budget', 'Hai tháng', {
      skipDocumentCache: true,
    });
    await d.append('lines', {
      account: a.e1,
      period: '2026-04',
      amount: fyo.pesa(2),
    });
    let m2 = '';
    try {
      await d.sync();
    } catch (e) {
      m2 = (e as Error).message;
    }
    t.ok(/twice/.test(m2), 'a duplicate appended to a saved budget: refused');
  });

  test('VN periods from calendar fields: Los Angeles and Ho Chi Minh', async (t) => {
    const original = process.env.TZ;
    for (const tz of ['America/Los_Angeles', 'Asia/Ho_Chi_Minh']) {
      process.env.TZ = tz;
      t.deepEqual(
        [
          monthsOf('2026-01-01', '2026-12-31').length,
          monthsOf('2026-01-01', '2026-12-31')[0],
          monthsOf('2026-01-01', '2026-12-31')[11],
        ],
        [12, '2026-01', '2026-12'],
        `${tz}: the year's months from the strings`
      );
      const name = `TZ ${tz}`;
      const out = await h.write('set_budget', {
        name,
        fromDate: '2026-01-01',
        toDate: '2026-12-31',
        lines: [
          { account: a.e1, period: '2026-01', amount: '1000000' },
          { account: a.e1, period: '2026-12', amount: '5' },
        ],
      });
      t.deepEqual(
        [out.budget.fromDate, out.budget.toDate],
        ['2026-01-01', '2026-12-31'],
        `${tz}: the dates stored as given (no day lost)`
      );
      const v = await h.read('get_budget_variance', {
        budget: name,
        account: a.e1,
      });
      const row = v.rows.find((r: Any) => r.account === a.e1);
      t.deepEqual(
        [row.periods[0].actual, row.periods[1].actual, row.periods[11].budget],
        ['1000000', '0', '5'],
        `${tz}: the entry of 31 January is January's, December's line is December's`
      );
    }
    process.env.TZ = original;
  });

  test('VN get_budget_variance: actuals equal the ledger and the monthly P&L; variance; groups', async (t) => {
    const v = await h.read('get_budget_variance', { budget: 'Kế hoạch 2026' });
    t.equal(v.currency, 'VND');
    t.ok(
      /net movement/.test(v.note) && /not its balance/.test(v.note),
      'the column note: balance sheet actual is the movement'
    );
    t.ok(/closing entries are left out/.test(v.note), 'and closing entries');

    // Independent: live ledger rows, without the closing entry, by JS.
    const sums = await ledgerSums(fyo, new Set([a.close]));
    let checked = 0;
    for (const r of v.rows.filter((x: Any) => !x.isGroup)) {
      for (const p of r.periods) {
        const raw = sums.get(`${r.account}|${p.period}`) ?? 0;
        const want = raw * sign(r.rootType);
        if (Number(p.actual) !== want)
          t.fail(`${r.account} ${p.period}: ${p.actual} ≠ ledger ${want}`);
        checked += 1;
      }
    }
    t.ok(
      checked > 0,
      `every leaf cell equals the independent ledger sum (${checked} cells)`
    );
    const e1 = v.rows.find((r: Any) => r.account === a.e1);
    t.deepEqual(
      e1.periods.slice(0, 2).map((p: Any) => [p.budget, p.actual, p.variance]),
      [
        ['900000', '1000000', '100000'],
        ['900000', '0', '-900000'],
      ],
      'variance = actual − budget; the cancelled entry is out'
    );
    t.equal(
      e1.periods[11].actual,
      '0',
      'December: the closing entry is left out (else −1,000,000)'
    );
    const cashRow = v.rows.find((r: Any) => r.account === a.cash);
    t.deepEqual(
      [cashRow.periods[0].actual, cashRow.periods[1].actual, cashRow.disabled],
      ['-1000000', '4700000', false],
      "an asset's actual is its net movement in the month, not its balance"
    );

    // Groups: the sums of their children.
    for (const g of v.rows.filter((x: Any) => x.isGroup)) {
      const kids = v.rows.filter((x: Any) => x.parentAccount === g.account);
      for (const [i, p] of g.periods.entries()) {
        const sb = kids.reduce(
          (s: number, k: Any) => s + Number(k.periods[i].budget),
          0
        );
        const sa = kids.reduce(
          (s: number, k: Any) => s + Number(k.periods[i].actual),
          0
        );
        if (Number(p.budget) !== sb || Number(p.actual) !== sa)
          t.fail(`${g.account} ${p.period}: not the sum of its children`);
      }
    }
    t.pass('every group row is the sum of its children, budget and actual');

    // The monthly P&L agrees for income and expense.
    const pl = await h.read('get_profit_and_loss', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const rootSum = (rootType: string, i: number) =>
      v.rows
        .filter((r: Any) => r.rootType === rootType && r.level === 0)
        .reduce((s: number, r: Any) => s + Number(r.periods[i].actual), 0);
    for (let i = 0; i < 12; i++) {
      if (
        rootSum('Income', i) !== Number(pl.income.total.amounts[i]) ||
        rootSum('Expense', i) !== Number(pl.expense.total.amounts[i])
      )
        t.fail(`month ${i + 1}: the report's income/expense ≠ the P&L`);
    }
    t.pass('the monthly P&L equals the report, month by month');

    // Range, cumulative, subtree.
    const q = await h.read('get_budget_variance', {
      budget: 'Kế hoạch 2026',
      fromPeriod: '2026-01',
      toPeriod: '2026-02',
      account: a.expGroup,
      cumulative: true,
    });
    t.ok(
      q.rows.every((r: Any) => r.periods.length === 2),
      'two months'
    );
    t.equal(q.rows[0].account, a.expGroup, 'the subtree starts at its group');
    t.equal(q.rows[0].level, 0);
    const qe1 = q.rows.find((r: Any) => r.account === a.e1);
    t.deepEqual(
      [
        qe1.periods[1].cumulativeBudget,
        qe1.periods[1].cumulativeActual,
        qe1.total,
      ],
      [
        '1800000',
        '1000000',
        {
          budget: '1800000',
          actual: '1000000',
          variance: '-800000',
          percent: '-44.4',
          favourable: true,
        },
      ],
      'cumulative and range totals (issue 233: an expense under budget, favourable)'
    );
    const bad = await h.refusal(
      'get_budget_variance',
      { budget: 'Kế hoạch 2026', fromPeriod: '2027-01' },
      false
    );
    t.deepEqual(h.fieldsOf(bad), ['fromPeriod'], 'a month outside the budget');

    // CSV.
    const csv = await h.read('get_budget_variance', {
      budget: 'Kế hoạch 2026',
      format: 'csv',
    });
    const lines = csv.csv.trim().split('\n');
    t.equal(
      lines[0],
      'account,accountNumber,rootType,level,isGroup,disabled,period,budget,actual,variance,postedOnGroup,percent,favourable'
    );
    t.equal(
      lines.length - 1,
      csv.rows.length * 12,
      'one row per account and month'
    );
  });

  test('VN accounts: disable allowed, type change / delete / rename refused while budgeted', async (t) => {
    // A fresh leaf with only a budget line (no entries, no balance).
    const parent = (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
        filters: { name: a.expGroup },
      })) as Any[]
    )[0];
    const made = await h.write('create_account', {
      name: `${parent.accountNumber}-91 - Chi phí kế hoạch thử`,
      parentAccount: a.expGroup,
      isGroup: false,
      accountNumber: `${parent.accountNumber}-91`,
    });
    const acc =
      made.account?.name ?? `${parent.accountNumber}-91 - Chi phí kế hoạch thử`;
    await h.write('set_budget', {
      name: 'Tài khoản 2026',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      lines: [{ account: acc, period: '2026-06', amount: '250000' }],
    });
    const named = (e: AgentToolError) =>
      e.code === 'CONFLICT' &&
      e.details?.accountCode === 'ACCOUNT_IN_USE' &&
      (e.details?.usage as Any)?.budgets?.includes('Tài khoản 2026') &&
      e.message.includes('"Tài khoản 2026"');
    const type = await h.refusal('change_account_type', {
      account: acc,
      accountType: 'Cost of Goods Sold',
    });
    t.ok(
      named(type),
      `change type: refused, naming the budget (${type.message})`
    );
    const group = await h.refusal('change_account_type', {
      account: acc,
      isGroup: true,
    });
    t.ok(named(group), 'to a group: refused too');
    const del = await h.refusal('delete_account', { account: acc });
    t.ok(
      named(del),
      `delete: refused, naming the budget in words (${del.message})`
    );
    const ren = await h.refusal('rename_account', {
      account: acc,
      newName: 'Đổi tên thử',
    });
    t.ok(named(ren), 'rename: refused, as before');
    t.deepEqual(
      (ren.details?.usage as Any).masters,
      [],
      'a budget line is not master-data usage'
    );

    const off = await h.write('set_account_disabled', {
      account: acc,
      disabled: true,
    });
    t.equal(off.changed, true, 'disable: allowed despite the budget line');
    const v = await h.read('get_budget_variance', { budget: 'Tài khoản 2026' });
    const row = v.rows.find((r: Any) => r.account === acc);
    t.deepEqual(
      [row.disabled, row.periods[5].budget],
      [true, '250000'],
      "the variance still shows the disabled account's line, marked disabled"
    );
    const csv = await h.read('get_budget_variance', {
      budget: 'Tài khoản 2026',
      format: 'csv',
    });
    t.ok(csv.csv.includes(',1,2026-06,250000,'), 'disabled 1 in the CSV');
    const again = await h.refusal('set_budget', {
      budget: 'Tài khoản 2026',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      lines: [{ account: acc, period: '2026-07', amount: '1' }],
    });
    t.ok(
      /disabled/.test(again.message),
      'a new line on a disabled account: refused at set'
    );
  });

  test('VN views: /api/view/budgets and /api/view/budget-variance', async (t) => {
    const list = await h.view('budgets');
    t.equal(list.status, 200);
    t.ok(list.payload.budgets.some((b: Any) => b.name === 'Kế hoạch 2026'));
    const one = await h.view('budgets', { name: 'Kế hoạch 2026' });
    t.equal(one.payload.budgets[0].lines.length, 15);
    const v = await h.view('budget-variance', {
      budget: 'Kế hoạch 2026',
      fromPeriod: '2026-01',
      toPeriod: '2026-03',
    });
    t.equal(v.status, 200);
    t.ok(v.payload.rows.length > 0 && v.payload.rows[0].periods.length === 3);
    const csv = await h.view('budget-variance', {
      budget: 'Kế hoạch 2026',
      format: 'csv',
    });
    t.ok(
      typeof csv.payload.csv === 'string' &&
        csv.payload.csv.startsWith('account,'),
      'the CSV inside the JSON'
    );
    t.equal(
      (await h.view('budget-variance', { budget: 'Kế hoạch 2026' }, null))
        .status,
      401,
      'no token: 401'
    );
    t.equal(
      (await h.view('budget-variance', { budget: 'Không có' })).status,
      404,
      'an unknown budget: 404'
    );
    t.equal(
      (
        await h.view('budget-variance', {
          budget: 'Kế hoạch 2026',
          toPeriod: '2026-1',
        })
      ).status,
      400,
      'a bad month: 400'
    );
  });

  // #54: closed here, not in a deferred cleanup test (see
  // testAccountBudgetUsage), so the books-sound check sees the company.
  test('VN: closing', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* Rows posted on a group itself; cumulative in a query (r33)          */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo();
  const h = harness(fyo, 'grp');
  const a: Record<string, string> = {};
  const byNumber = async (n: string) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountNumber: n },
      })) as Any[]
    )[0].name as string;
  // Older books: an account posted to, then made a group (upstream data),
  // with a leaf added under it. The flip is the old book's state, set
  // directly as other specs do (testInventoryDefaults).
  const makeGroup = async (name: string, child: string, n: string) => {
    await fyo.db.update('Account', { name, isGroup: true });
    await h.write('create_account', {
      name: child,
      parentAccount: name,
      isGroup: false,
      accountNumber: n,
    });
    return child;
  };

  test('r33 setup: a synthetic VND company with rows on two groups', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'Vietnam',
      companyName: 'Công ty Nhóm Thử',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    a.cash = (await leaves(fyo, 'Asset', { accountType: 'Cash' }))[0].name;
    a.g711 = await byNumber('711');
    a.g811 = await byNumber('811');
    a.e642 = (await leaves(fyo, 'Expense'))[0].name;
    // March: 1,000,000 other income and 200,000 other expense, on 711 and
    // 811 while they are leaves.
    await postJE(fyo, '2026-03-10', [
      [a.cash, 1000000, 0],
      [a.g711, 0, 1000000],
    ]);
    await postJE(fyo, '2026-03-11', [
      [a.g811, 200000, 0],
      [a.cash, 0, 200000],
    ]);
    a.c7111 = await makeGroup(a.g711, '7111 - Thu nhập khác thử', '7111');
    a.c8111 = await makeGroup(a.g811, '8111 - Chi phí khác thử', '8111');
    // April: on the new leaves, and on an ordinary expense leaf.
    await postJE(fyo, '2026-04-02', [
      [a.cash, 300000, 0],
      [a.c7111, 0, 300000],
    ]);
    await postJE(fyo, '2026-04-03', [
      [a.c8111, 50000, 0],
      [a.e642, 70000, 0],
      [a.cash, 0, 120000],
    ]);
    await h.write('set_budget', {
      name: 'Nhóm 2026',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      lines: [
        { account: a.c7111, period: '2026-04', amount: '250000' },
        { account: a.e642, period: '2026-04', amount: '100000' },
      ],
    });
    const groups = (await fyo.db.getAllRaw('Account', {
      fields: ['name', 'isGroup'],
      filters: { name: ['in', [a.g711, a.g811]] as never },
    })) as Any[];
    t.ok(
      groups.length === 2 && groups.every((g) => g.isGroup),
      '711 and 811 are groups now, with rows posted on them'
    );
  });

  test("r33: a group's own rows are an actual-only row under it, and count up the tree", async (t) => {
    const v = await h.read('get_budget_variance', { budget: 'Nhóm 2026' });
    const at = (account: string, own: boolean) =>
      v.rows.findIndex(
        (r: Any) => r.account === account && r.postedOnGroup === own
      );
    const g = v.rows[at(a.g711, false)];
    const own = v.rows[at(a.g711, true)];
    const kid = v.rows[at(a.c7111, false)];
    t.ok(g && own && kid, 'the group, its own row, its leaf');
    t.equal(at(a.g711, true), at(a.g711, false) + 1, 'first under the group');
    t.deepEqual(
      [own.isGroup, own.parentAccount, own.level, g.isGroup, g.postedOnGroup],
      [false, a.g711, g.level + 1, true, false],
      'own row: not a group, under it, one level down'
    );
    t.deepEqual(
      [own.periods[2].actual, own.periods[2].budget, own.total],
      [
        '1000000',
        '0',
        {
          budget: '0',
          actual: '1000000',
          variance: '1000000',
          percent: null,
          favourable: true,
        },
      ],
      'March: 1,000,000 on 711 itself, actual only (budget 0: no percent)'
    );
    t.deepEqual(
      [g.total.actual, g.total.budget, kid.total.actual],
      ['1300000', '250000', '300000'],
      'the group: its own rows + its leaf'
    );
    const own811 = v.rows[at(a.g811, true)];
    t.deepEqual(
      [own811.total.actual, v.rows[at(a.g811, false)].total.actual],
      ['200000', '250000'],
      '811: 200,000 on itself, 250,000 with its leaf'
    );
    t.equal(
      v.rows.filter((r: Any) => r.postedOnGroup).length,
      2,
      'one own row per group posted on'
    );

    // Every group is still the sum of the rows under it (own row included).
    for (const grp of v.rows.filter((x: Any) => x.isGroup)) {
      const kids = v.rows.filter((x: Any) => x.parentAccount === grp.account);
      for (const [i, p] of grp.periods.entries()) {
        const sa = kids.reduce(
          (s: number, k: Any) => s + Number(k.periods[i].actual),
          0
        );
        if (Number(p.actual) !== sa)
          t.fail(`${grp.account} ${p.period}: not the sum of its children`);
      }
    }
    t.pass('every group row is the sum of the rows under it');

    // The P&L for the year, per root type and month.
    const pl = await h.read('get_profit_and_loss', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const rootSum = (rootType: string, i: number) =>
      v.rows
        .filter((r: Any) => r.rootType === rootType && r.level === 0)
        .reduce((s: number, r: Any) => s + Number(r.periods[i].actual), 0);
    const rootTotal = (rootType: string) =>
      v.rows
        .filter((r: Any) => r.rootType === rootType && r.level === 0)
        .reduce((s: number, r: Any) => s + Number(r.total.actual), 0);
    t.deepEqual(
      [rootTotal('Income'), rootTotal('Expense')],
      [1300000, 320000],
      'the year: income 1,300,000, expense 200,000 + 50,000 + 70,000'
    );
    for (let i = 0; i < 12; i++) {
      if (
        rootSum('Income', i) !== Number(pl.income.total.amounts[i]) ||
        rootSum('Expense', i) !== Number(pl.expense.total.amounts[i])
      )
        t.fail(`month ${i + 1}: the variance's income/expense ≠ the P&L`);
    }
    t.pass(
      'the variance ties to the P&L, month by month, rows on groups included'
    );

    // The trial balance, per account: its row for a group is the rows
    // posted on the group itself.
    const tb = await h.read('get_trial_balance', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
    });
    const leafRows = v.rows.filter(
      (r: Any) => !r.isGroup && ['Income', 'Expense'].includes(r.rootType)
    );
    const tbOf = (account: string) =>
      tb.accounts.find((x: Any) => x.account === account);
    const mismatched = leafRows.filter((r: Any) => {
      const x = tbOf(r.account);
      const net = x ? Number(x.debit) - Number(x.credit) : 0;
      return Number(r.total.actual) !== net * sign(r.rootType);
    });
    t.deepEqual(
      mismatched.map((r: Any) => r.account),
      [],
      'each leaf and own row equals its trial balance row for the year'
    );
    t.deepEqual(
      [Number(tbOf(a.g711)?.credit), Number(tbOf(a.g811)?.debit)],
      [1000000, 200000],
      'the trial balance has rows on 711 and 811 themselves'
    );
    const tbPl = tb.accounts
      .filter((x: Any) => ['Income', 'Expense'].includes(x.rootType))
      .map((x: Any) => x.account)
      .sort();
    t.deepEqual(
      leafRows.map((r: Any) => r.account).sort(),
      tbPl,
      'the same accounts as the trial balance (income and expense)'
    );

    // Subtrees: the group's takes its own row; its leaf's doesn't.
    const sub = await h.read('get_budget_variance', {
      budget: 'Nhóm 2026',
      account: a.g711,
    });
    t.deepEqual(
      sub.rows.map((r: Any) => [r.account, r.level, r.postedOnGroup]),
      [
        [a.g711, 0, false],
        [a.g711, 1, true],
        [a.c7111, 1, false],
      ],
      'account = 711: the group, its own row, its leaf'
    );
    const leafOnly = await h.read('get_budget_variance', {
      budget: 'Nhóm 2026',
      account: a.c7111,
    });
    t.deepEqual(
      leafOnly.rows.map((r: Any) => r.account),
      [a.c7111],
      'account = its leaf: no own row'
    );

    // CSV: postedOnGroup last.
    const csv = await h.read('get_budget_variance', {
      budget: 'Nhóm 2026',
      format: 'csv',
    });
    const lines = csv.csv.trim().split('\n');
    t.equal(
      lines[0],
      'account,accountNumber,rootType,level,isGroup,disabled,period,budget,actual,variance,postedOnGroup,percent,favourable'
    );
    t.equal(
      // Issue 233's columns follow postedOnGroup: read it by its place.
      lines.filter(
        (l: string) =>
          l.split(',')[lines[0].split(',').indexOf('postedOnGroup')] === '1'
      ).length,
      24,
      'two own rows × 12 months marked 1'
    );
  });

  test('r33 view: cumulative=true / false in the query string', async (t) => {
    const q = {
      budget: 'Nhóm 2026',
      fromPeriod: '2026-03',
      toPeriod: '2026-04',
    };
    const on = await h.view('budget-variance', { ...q, cumulative: 'true' });
    t.equal(on.status, 200, 'cumulative=true: 200 (was 400)');
    const tool = await h.read('get_budget_variance', {
      ...q,
      cumulative: true,
    });
    t.deepEqual(
      on.payload,
      { success: true, ...tool },
      'the same as the tool with cumulative true'
    );
    t.equal(
      on.payload.rows.find((r: Any) => r.account === a.c7111).periods[1]
        .cumulativeActual,
      '300000'
    );
    const off = await h.view('budget-variance', { ...q, cumulative: 'false' });
    t.equal(off.status, 200);
    t.deepEqual(
      off.payload,
      { success: true, ...(await h.read('get_budget_variance', q)) },
      'cumulative=false: no running figures'
    );
    t.notOk(
      'cumulativeActual' in off.payload.rows[0].periods[0],
      'no cumulative columns'
    );
    const csv = await h.view('budget-variance', {
      ...q,
      cumulative: 'true',
      format: 'csv',
    });
    t.ok(
      csv.payload.csv.startsWith(
        'account,accountNumber,rootType,level,isGroup,disabled,period,budget,actual,variance,cumulativeBudget,cumulativeActual,cumulativeVariance,postedOnGroup,percent,favourable,cumulativePercent,cumulativeFavourable\n'
      ),
      'CSV with the running columns'
    );
    const bad = await h.view('budget-variance', { ...q, cumulative: 'yes' });
    t.deepEqual(
      [
        bad.status,
        bad.payload.details?.field ??
          bad.payload.details?.issues?.[0]?.field ??
          null,
      ],
      [400, 'cumulative'],
      'cumulative=yes: 400 on cumulative'
    );
  });

  test('r33: closing', async () => {
    await fyo.close();
  });
}

/* ------------------------------------------------------------------ */
/* United States                                                       */
/* ------------------------------------------------------------------ */

{
  const fyo = getTestFyo();
  const h = harness(fyo, 'us');
  const a: Record<string, string> = {};

  test('US setup: a synthetic USD company, fiscal year from April', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Budget Test Co',
      fiscalYearStart: '2026-04-01',
    });
    await setupInstance(':memory:', options, fyo);
    a.e1 = (await leaves(fyo, 'Expense'))[0].name;
    a.cash = (await leaves(fyo, 'Asset', { accountType: 'Cash' }))[0].name;
    a.i1 = (await leaves(fyo, 'Income'))[0].name;
    await postJE(fyo, '2026-04-30', [
      [a.e1, 1250.25, 0],
      [a.cash, 0, 1250.25],
    ]);
    await postJE(fyo, '2027-03-31', [
      [a.cash, 99.99, 0],
      [a.i1, 0, 99.99],
    ]);
    t.pass('entries on the first and last months');
  });

  test('US set_budget: cents, a spread, 0.001 refused, a non-January year', async (t) => {
    const fine = await h.write('set_budget', {
      name: 'FY2027 Plan',
      fromDate: '2026-04-01',
      toDate: '2027-03-31',
      lines: [{ account: a.i1, period: '2027-03', amount: '100.00' }],
      annual: [{ account: a.e1, amount: '1000.00' }],
    });
    const e1 = fine.budget.lines.filter((l: Any) => l.account === a.e1);
    t.deepEqual(
      [e1[0].period, e1[0].amount, e1[11].period, e1[11].amount],
      ['2026-04', '83.33', '2027-03', '83.37'],
      '1,000.00 over April..March: 83.33 × 11, 83.37 in March'
    );
    for (const [what, input, field] of [
      [
        '0.001 $',
        { lines: [{ account: a.e1, period: '2026-04', amount: '0.001' }] },
        'lines[0].amount',
      ],
      [
        'a calendar year in an April company',
        {
          fromDate: '2026-01-01',
          toDate: '2026-12-31',
          lines: [{ account: a.e1, period: '2026-04', amount: '1' }],
        },
        'toDate',
      ],
      [
        'January before an April year',
        { lines: [{ account: a.e1, period: '2026-03', amount: '1' }] },
        'lines[0].period',
      ],
    ] as [string, Record<string, unknown>, string][]) {
      const e = await h.refusal('set_budget', {
        name: 'Bad',
        fromDate: '2026-04-01',
        toDate: '2027-03-31',
        ...input,
      });
      t.ok(
        h.fieldsOf(e).includes(field),
        `${what}: refused at ${field} (${e.message})`
      );
    }
    const v = await h.read('get_budget_variance', { budget: 'FY2027 Plan' });
    const e1row = v.rows.find((r: Any) => r.account === a.e1);
    const i1row = v.rows.find((r: Any) => r.account === a.i1);
    t.deepEqual(
      [
        e1row.periods[0].actual,
        e1row.periods[0].variance,
        i1row.periods[11].actual,
        i1row.periods[11].variance,
      ],
      ['1250.25', '1166.92', '99.99', '-0.01'],
      'USD: actuals at cents; income in its own direction (credit − debit)'
    );
    const units = parseUnits('1000.00')!;
    t.equal(
      spread(units, 12, 2).reduce((s, p) => s + p, 0n),
      units,
      'spread exact'
    );
  });

  test('lead r72: a database error looking up a budget account is EXECUTION_ERROR, not an issue carrying its text', async (t) => {
    // A knex-shaped driver error (statement and bindings in front of the
    // driver's text) from the account lookup, as a locked database gives.
    const SECRET = 'zz-account-text-in-the-statement';
    const exists = fyo.db.exists.bind(fyo.db);
    fyo.db.exists = (async (schemaName: string, name?: string) => {
      if (schemaName === 'Account' && name === SECRET) {
        const err = new Error(
          `select 1 from \`Account\` where \`name\` = '${SECRET}' - database is locked`
        );
        err.name = 'SqliteError';
        (err as Any).code = 'SQLITE_BUSY';
        throw err;
      }
      return exists(schemaName, name);
    }) as typeof fyo.db.exists;
    let e: Any;
    try {
      e = await h.refusal('set_budget', {
        name: 'Locked',
        fromDate: '2026-04-01',
        toDate: '2027-03-31',
        annual: [{ account: SECRET, amount: '1.00' }],
      });
    } finally {
      fyo.db.exists = exists;
    }
    t.deepEqual(
      [
        e.code,
        e.message,
        JSON.stringify([e.message, e.details]).includes(SECRET),
      ],
      ['EXECUTION_ERROR', DATABASE_ERROR_MESSAGE, false],
      'the fixed message; the statement is not returned'
    );
  });

  test('US: closing', async () => {
    await fyo.close();
  });
}

export {};
