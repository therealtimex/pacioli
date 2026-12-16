/**
 * #99 (preview): the Schedule C summary for a US sole proprietor or
 * single-member LLC, on synthetic companies set up with the organization
 * type "sole-proprietor" on the Standard US chart.
 *
 * - The issue's consultant: 96,000 in fees, 4,200 in software subscriptions
 *   (line 18), 1,600 in client meals (800 on line 24b): line 31 is 91,000,
 *   and the P&L's 90,200 ties with the meals' other half explained.
 * - Every income and expense account is on a line or listed (outside
 *   Schedule C, or unmapped); a company's own line for an account wins
 *   over the default, set by set_account_schedule_c_line, which posts
 *   nothing.
 * - The year must be in the dated table (2026), the company a US
 *   sole proprietor.
 */
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import type { Fyo } from 'fyo';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { ModelNameEnum } from 'models/types';
import {
  defaultScheduleCLine,
  SCHEDULE_C_LINE_VALUES,
  SCHEDULE_C_PREVIEW_NOTE,
  SCHEDULE_C_YEARS,
} from 'regional/forms/usScheduleC';
import usAccount from 'schemas/regional/us/Account.json';
import { AgentToolError } from '../errors';
import { scheduleCCsv } from '../tools/usScheduleC';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const APPROVER_TOKEN = 'test-approver-token-schedc-0123456789ab';

/** The consultant (the issue's example). */
const fyo = getTestFyo();
/** A second sole proprietor: stock, a vehicle, the owner's own items. */
const shop = getTestFyo();
/** A C corporation on the same chart: refused. */
const corp = getTestFyo();

let seq = 0;
const call = async (f: Fyo, tool: string, input: Record<string, unknown>) =>
  (await invokeAgentTool(f, tool, input)).result as Any;
const summary = (f: Fyo, input: Record<string, unknown> = { year: '2026' }) =>
  call(f, 'get_schedule_c_summary', input);
const setLine = (f: Fyo, account: string, line: string | null) =>
  call(f, 'set_account_schedule_c_line', {
    idempotencyKey: `schedc-${++seq}`,
    agentId: 'schedc-agent',
    reason: 'schedule c test',
    account,
    line,
  });
async function refusal(p: Promise<unknown>) {
  try {
    await p;
    return null;
  } catch (e) {
    const err = e as AgentToolError;
    return [
      err.code,
      (err.details as Any)?.reason ?? (err.details as Any)?.field,
      err.message,
    ];
  }
}
const line = (r: Any, code: string) => {
  const l = r.lines.find((x: Any) => x.line === code);
  if (!l) throw new Error(`no line ${code}`);
  return l;
};
const amounts = (r: Any, codes: string[]) =>
  codes.map((c) => [c, line(r, c).amount]);

async function post(f: Fyo, date: string, rows: [string, number, number][]) {
  const je = f.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: new Date(`${date}T00:00:00`),
  });
  for (const [account, debit, credit] of rows)
    await je.append('accounts', {
      account,
      debit: f.pesa(debit),
      credit: f.pesa(credit),
    } as Any);
  await je.sync();
  await je.submit();
}
async function ownAccount(f: Fyo, name: string, parentAccount: string) {
  const parent = await f.doc.getDoc('Account', parentAccount);
  const doc = f.doc.getNewDoc('Account', {
    name,
    parentAccount,
    rootType: parent.rootType as string,
    isGroup: false,
  });
  await doc.sync();
}
async function soleProprietor(f: Fyo, companyName: string) {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(f, {
      country: 'United States',
      companyName,
      fiscalYearStart: '2026-01-01',
      organizationType: 'sole-proprietor',
    } as Any),
    f
  );
}
const ledgerRows = async (f: Fyo) =>
  [
    (await f.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
    })) as unknown[],
    (await f.db.getAllRaw(ModelNameEnum.JournalEntry, {
      fields: ['name'],
    })) as unknown[],
  ].map((x) => x.length);

test('setup: a sole proprietor on the Standard US chart (the consultant)', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  await soleProprietor(fyo, 'Consultant Synthetic');
  t.deepEqual(
    [
      await fyo.getValue('AccountingSettings', 'organizationType'),
      await fyo.getValue('AccountingSettings', 'reportingPack'),
      (await fyo.db.exists('Account', 'Service')) &&
        (await fyo.db.exists('Account', 'Entertainment Expenses')),
    ],
    ['sole-proprietor', null, true],
    'the type is stored, no reporting pack, the Standard chart'
  );
  await ownAccount(fyo, 'Software Subscriptions', 'Indirect Expenses');
  await ownAccount(fyo, 'Client Meals', 'Indirect Expenses');
  // Issue 170: Owner's Draws comes with the type, classified as draws.
  await post(fyo, '2026-03-31', [
    ['Cash', 96000, 0],
    ['Service', 0, 96000],
  ]);
  await post(fyo, '2026-04-15', [
    ['Software Subscriptions', 4200, 0],
    ['Cash', 0, 4200],
  ]);
  await post(fyo, '2026-05-20', [
    ['Client Meals', 1600, 0],
    ['Cash', 0, 1600],
  ]);
  await post(fyo, '2026-06-30', [
    ["Owner's Draws", 30000, 0],
    ['Cash', 0, 30000],
  ]);
});

test("the issue's example: 96,000 − 4,200 − 800 = 91,000 on line 31", async (t) => {
  const r = await summary(fyo);
  t.deepEqual(
    [r.status, r.statusNote, r.year, r.fromDate, r.toDate, r.currency],
    [
      'preview',
      SCHEDULE_C_PREVIEW_NOTE,
      '2026',
      '2026-01-01',
      '2026-12-31',
      'USD',
    ],
    'a preview for the calendar year'
  );
  t.deepEqual(
    amounts(r, ['1', '2', '3', '4', '5', '6', '7']),
    [
      ['1', '96000.00'],
      ['2', '0.00'],
      ['3', '96000.00'],
      ['4', '0.00'],
      ['5', '96000.00'],
      ['6', '0.00'],
      ['7', '96000.00'],
    ],
    'Part I: gross receipts 96,000, gross income 96,000'
  );
  t.deepEqual(
    [
      line(r, '1').accounts.map((a: Any) => [a.account, a.amount, a.by]),
      line(r, '18').accounts.map((a: Any) => [a.account, a.amount, a.by]),
      line(r, '24b').accounts.map((a: Any) => [a.account, a.amount, a.by]),
    ],
    [
      [['Service', '96000.00', 'standard']],
      [['Software Subscriptions', '4200.00', 'name']],
      [['Client Meals', '1600.00', 'name']],
    ],
    'each line names its accounts and why they are on it'
  );
  t.deepEqual(
    amounts(r, ['18', '24b', '28', '29', '31']),
    [
      ['18', '4200.00'],
      ['24b', '800.00'],
      ['28', '5000.00'],
      ['29', '91000.00'],
      ['31', '91000.00'],
    ],
    'line 31 is 91,000'
  );
  t.deepEqual(
    r.meals,
    {
      line: '24b',
      total: '1600.00',
      percent: 50,
      deductible: '800.00',
      notDeductible: '800.00',
      rule: SCHEDULE_C_YEARS[0].meals.rule,
      source: SCHEDULE_C_YEARS[0].meals.source,
    },
    'the halving is shown, with its rule and source'
  );
  t.deepEqual(
    [
      r.tie.profitAndLoss,
      r.tie.line31,
      r.tie.differences.map((d: Any) => [d.kind, d.amount]),
      r.tie.ties,
      r.tie.difference,
    ],
    [
      '90200.00',
      '91000.00',
      [['meals-not-deductible', '800.00']],
      true,
      '0.00',
    ],
    "line 31 ties to the year's P&L (90,200) with the meals' other half"
  );
  t.deepEqual(
    [r.complete, r.tie.unplaced, /Not final/.test(line(r, '31').note ?? '')],
    [true, null, false],
    'v2 (Product/UX S2): every account placed: complete, line 31 final'
  );
  t.deepEqual(
    [r.unmapped, r.outside],
    [[], []],
    'every income and expense account with a figure is on a line'
  );
  t.deepEqual(
    r.draws.map((d: Any) => [d.account, d.amount]),
    [["Owner's Draws", '30000.00']],
    'draws are listed as equity, never on Schedule C'
  );
  t.deepEqual(
    r.forThePreparer.map((x: Any) => x.item),
    [
      'home-office',
      'vehicle',
      'depreciation',
      'self-employment-tax',
      'meals-80-percent',
    ],
    'the items the books cannot decide are listed'
  );
  t.ok(
    line(r, '30').listed && line(r, '30').amount === null,
    'line 30 is listed, never computed'
  );
});

test('the tool refuses a year not in the dated table, and a company that is not a sole proprietor', async (t) => {
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(corp, {
      country: 'United States',
      companyName: 'Corp Synthetic',
      fiscalYearStart: '2026-01-01',
    }),
    corp
  );
  const year = await refusal(summary(fyo, { year: '2025' }));
  const gate = await refusal(summary(corp));
  t.deepEqual(
    [year?.slice(0, 2), /2026/.test(String(year?.[2]))],
    [['VALIDATION_ERROR', 'year'], true],
    '2025: refused, naming the years the table has'
  );
  t.deepEqual(
    gate?.slice(0, 2),
    ['BUSINESS_RULE_VIOLATION', 'SCHEDULE_C_NOT_A_SOLE_PROPRIETOR'],
    'a C corporation: refused'
  );
});

test('set_account_schedule_c_line: a company line wins, is audited and posts nothing', async (t) => {
  const before = await ledgerRows(fyo);
  const out = await setLine(fyo, 'Software Subscriptions', '27b');
  const same = await setLine(fyo, 'Software Subscriptions', '27b');
  const after = await ledgerRows(fyo);
  const r = await summary(fyo);
  t.deepEqual(
    [
      out.changed,
      out.before.line,
      out.after.line,
      out.after.by,
      typeof out.auditRecord,
      same.changed,
      same.auditRecord,
    ],
    [true, '18', '27b', 'company', 'string', false, null],
    'set, then the same again changes nothing'
  );
  t.deepEqual(
    after,
    before,
    'no ledger row and no journal entry: it posts nothing'
  );
  t.deepEqual(
    [
      ...amounts(r, ['18', '27b', '31']),
      line(r, '27b').accounts.map((a: Any) => a.by),
    ],
    [['18', '0.00'], ['27b', '4200.00'], ['31', '91000.00'], ['company']],
    'software on 27b (other expenses) by the mapping; line 31 unchanged'
  );
  const audit = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind'],
    filters: { kind: 'AccountScheduleCLineChanged' },
  })) as unknown[];
  t.equal(audit.length, 1, 'one AuditRecord');
  const wrong = await refusal(setLine(fyo, 'Service', '18'));
  const asset = await refusal(setLine(fyo, 'Cash', '1'));
  t.deepEqual(
    [wrong?.slice(0, 2), asset?.slice(0, 2)],
    [
      ['VALIDATION_ERROR', 'line'],
      ['VALIDATION_ERROR', 'account'],
    ],
    'an income account on an expense line, an asset: refused'
  );
  await setLine(fyo, 'Software Subscriptions', null);
  t.deepEqual(
    amounts(await summary(fyo), ['18', '27b']),
    [
      ['18', '4200.00'],
      ['27b', '0.00'],
    ],
    'null: back to the default'
  );
});

test('outside Schedule C, unmapped, stock and the received 1099s', async (t) => {
  await soleProprietor(shop, 'Shop Synthetic');
  await ownAccount(shop, 'Owner Health Insurance', 'Indirect Expenses');
  await ownAccount(shop, 'Gizmo Costs', 'Indirect Expenses');
  await ownAccount(shop, 'Sales Returns', 'Direct Income');
  await post(shop, '2025-12-31', [
    ['Stock In Hand', 5000, 0],
    ['Opening Balance Equity', 0, 5000],
  ]);
  await post(shop, '2026-02-01', [
    ['Cash', 50000, 0],
    ['Sales', 0, 50000],
  ]);
  await post(shop, '2026-02-02', [
    ['Sales Returns', 1000, 0],
    ['Cash', 0, 1000],
  ]);
  await post(shop, '2026-03-01', [
    ['Cost of Goods Sold', 20000, 0],
    ['Stock In Hand', 0, 20000],
  ]);
  await post(shop, '2026-03-02', [
    ['Stock In Hand', 18000, 0],
    ['Cash', 0, 18000],
  ]);
  await post(shop, '2026-04-01', [
    ['Owner Health Insurance', 3000, 0],
    ['Entertainment Expenses', 500, 0],
    ['Gizmo Costs', 700, 0],
    ['Depreciation', 1200, 0],
    ['Cash', 0, 5400],
  ]);
  const r = await summary(shop, {
    year: '2026',
    received1099: [
      { form: '1099-K', payer: 'Card Processor Synthetic', amount: '30000.00' },
      { form: '1099-NEC', payer: 'Client Synthetic', amount: '5000.00' },
    ],
  });
  t.deepEqual(
    amounts(r, ['1', '2', '3', '4', '7', '13', '28', '31']),
    [
      ['1', '50000.00'],
      ['2', '1000.00'],
      ['3', '49000.00'],
      ['4', '20000.00'],
      ['7', '29000.00'],
      ['13', '1200.00'],
      ['28', '1200.00'],
      ['31', '27800.00'],
    ],
    'returns on 2, cost of goods sold on 4, book depreciation on 13'
  );
  t.deepEqual(
    amounts(r, ['35', '40', '41', '42']).concat([
      [line(r, '36-39').line, line(r, '36-39').amount],
    ]),
    [
      ['35', '5000.00'],
      ['40', '23000.00'],
      ['41', '3000.00'],
      ['42', '20000.00'],
      ['36-39', '18000.00'],
    ],
    'Part III from the stock accounts: 5,000 + 18,000 − 3,000 = 20,000'
  );
  t.deepEqual(
    [
      r.outside.map((x: Any) => [x.account, x.amount]),
      r.unmapped.map((x: Any) => [x.account, x.rootType, x.amount]),
      r.tie.differences.map((d: Any) => [d.kind, d.account ?? null, d.amount]),
      [r.tie.profitAndLoss, r.tie.line31, r.tie.ties, r.tie.difference],
    ],
    [
      [
        ['Entertainment Expenses', '500.00'],
        ['Owner Health Insurance', '3000.00'],
      ],
      [['Gizmo Costs', 'Expense', '700.00']],
      [
        ['outside', 'Entertainment Expenses', '500.00'],
        ['outside', 'Owner Health Insurance', '3000.00'],
        ['unmapped', 'Gizmo Costs', '700.00'],
      ],
      ['23600.00', '27800.00', true, '0.00'],
    ],
    'entertainment and the owner’s health insurance are outside; Gizmo Costs is listed unmapped; each explains the tie'
  );
  t.deepEqual(
    [r.complete, r.tie.unplaced, line(r, '31').note, r.tie.note],
    [
      false,
      { accounts: 1, amount: '700.00' },
      'Not final: 1 account on no line (unmapped) is left out of line 31 until it is placed, which makes it 700.00 higher. line 29 less line 30, with line 30 not taken: the preparer enters it',
      'Not final: line 31 leaves out 1 account on no line (unmapped), which makes it 700.00 higher; place each, then read again. line 31 = the year’s P&L net profit (closing entries left out) plus each difference',
    ],
    'v2 (Product/UX S2): an account on no line: not complete, and line 31 and the tie say so with the amount'
  );
  t.deepEqual(
    [
      r.received1099.forms.map((x: Any) => [x.form, x.amount]),
      r.received1099.total,
      r.received1099.line1,
    ],
    [
      [
        ['1099-K', '30000.00'],
        ['1099-NEC', '5000.00'],
      ],
      '35000.00',
      '50000.00',
    ],
    'the forms received are listed against line 1'
  );
  t.ok(
    /depreciation/i.test(
      r.forThePreparer.find((x: Any) => x.item === 'depreciation').note
    ) &&
      r.forThePreparer.find((x: Any) => x.item === 'depreciation').amount ===
        '1200.00',
    'the book depreciation is shown as the book figure'
  );
});

test('v2 (verifier note 2): every Standard-chart income and expense account a US company gets has a default', async (t) => {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'accountType', 'isGroup'],
  })) as Any[];
  const leaves = rows.filter(
    (r) =>
      !r.isGroup &&
      (r.rootType === 'Income' || r.rootType === 'Expense') &&
      !['Software Subscriptions', 'Client Meals'].includes(r.name)
  );
  t.deepEqual(
    leaves.filter((r) => !defaultScheduleCLine(r)).map((r) => r.name),
    [],
    'none is left unmapped'
  );
  const of = (name: string) => {
    const d = defaultScheduleCLine(rows.find((r) => r.name === name));
    return [d?.line, d?.by, d?.why ?? null];
  };
  t.deepEqual(
    [of('Discounts'), of('Cash Over/Short'), of('Gain/Loss on Asset Disposal')],
    [
      ['2', 'standard', null],
      ['27b', 'standard', null],
      [
        'outside',
        'standard',
        'the sale or disposal of a business asset: Form 4797 (Sales of Business Property), not Schedule C',
      ],
    ],
    'Discounts on 2, Cash Over/Short on 27b, an asset disposal outside (Form 4797)'
  );
});

test('the schema field takes exactly the table’s account lines and outside', (t) => {
  t.equal(
    (usAccount.fields[0] as { hidden?: boolean }).hidden,
    true,
    'core-dev S4-2: hidden on the account form (set by set_account_schedule_c_line only)'
  );
  t.deepEqual(
    // #105-4: a field without options (form990pfInvestmentShare) widens
    // the JSON's inferred type, so this one's options are asserted.
    usAccount.fields[0].options!.map((o) => o.value),
    ['', ...SCHEDULE_C_LINE_VALUES],
    'Account.scheduleCLine: empty (the default), each account line, outside'
  );
  t.end();
});

test('the view and the CSV', async (t) => {
  const view = await handleViewRequest(
    {
      method: 'GET',
      route: 'schedule-c-summary',
      query: { year: '2026' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    } as Any,
    { getFyo: () => fyo } as Any
  );
  const csv = await summary(fyo, { year: '2026', format: 'csv' });
  const v = (view.payload as Any).scheduleC;
  t.deepEqual(
    [view.status ?? 200, line(v, '31').amount],
    [200, '91000.00'],
    'GET /api/view/schedule-c-summary'
  );
  const rows = String(csv.csv).trim().split('\n');
  t.deepEqual(
    [
      rows[0],
      rows[1].startsWith(`status,${SCHEDULE_C_PREVIEW_NOTE.split(',')[0]}`),
      rows.some((x) => x.startsWith('line,31,') && x.includes('91000.00')),
      rows.some((x) => x.startsWith('line,24b,') && x.includes('800.00')),
      // core2 r138b (Product/UX r138 S3-2): a line's accounts split by
      // "; " (no line here has two, so one is given a second).
      scheduleCCsv({
        ...v,
        lines: v.lines.map((l: Any) =>
          l.line === '1'
            ? {
                ...l,
                accounts: [
                  ...l.accounts,
                  { account: 'Second Sales Account', accountNumber: null },
                ],
              }
            : l
        ),
      } as Any)
        .split('\n')
        .some(
          (x) =>
            x.startsWith('line,1,') &&
            x.includes(
              `${v.lines
                .find((l: Any) => l.line === '1')
                .accounts.map((a: Any) => a.accountNumber ?? a.account)
                .join('; ')}; Second Sales Account`
            )
        ),
    ],
    ['key,value,source,note', true, true, true, true],
    'the CSV: the preview line first, then each line'
  );
});

test('done', (t) => {
  delete process.env.PACIOLI_APPROVER_TOKEN;
  t.end();
});

closeTestFyo(corp, __filename);
closeTestFyo(shop, __filename);
closeTestFyo(fyo, __filename);
