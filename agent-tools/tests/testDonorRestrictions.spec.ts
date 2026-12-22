/**
 * #90 (lead core2-task r113–r115, team/core-dev-2/plan-90.md): donor
 * restrictions and their release, on a synthetic association on the US
 * nonprofit pack ("Maple Street Players", made up; rule 9), with the
 * issue's example: a sponsor gives 3,000 "for the children's stage
 * program"; the program's costs are paid; 3,000 is released.
 *
 * Every figure is recomputed from AccountingLedgerEntry (`reverted = 0`)
 * by the oracle below, not read back from the code under test.
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleViewRequest } from '../viewHttp';
import { UI_DRAFT_TOOLS, uiDraftInput } from 'server/routes/uiDrafts';
import { check, coverage, shapeOfExport } from './typeShape';
import { approvedEarlier } from './approvedEarlier';

const APPROVER_TOKEN = 'test-approver-token-restrictions-0123456789';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const fyo: Fyo = getTestFyo({ postingGate: approvalsPostingGate });
let seq = 0;
async function call(tool: string, input: Record<string, unknown> = {}) {
  return await invokeAgentTool(fyo, tool, input);
}
const read = async (tool: string, input: Record<string, unknown> = {}) =>
  (await call(tool, input)).result as Any;
const writeInput = (tool: string, input: Record<string, unknown>) => ({
  idempotencyKey: `dr-${tool}-${++seq}`,
  agentId: 'restrictions-agent',
  reason: 'the stage program',
  ...input,
});
const write = (tool: string, input: Record<string, unknown>) =>
  read(tool, writeInput(tool, input));
/** A refused write: its code, reason, field and words. */
async function refused(tool: string, input: Record<string, unknown>) {
  try {
    await call(tool, writeInput(tool, input));
  } catch (e) {
    const err = e as Any;
    return {
      code: err.code,
      reason: err.details?.reason ?? err.details?.coreCode ?? null,
      field: err.details?.field ?? null,
      message: String(err.message),
      left: err.details?.left ?? null,
    };
  }
  return null;
}

async function approve(names: string[]) {
  const req = await write('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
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
  return req.batch.id as string;
}
async function post(names: string[]) {
  const out = await write('submit_batch', { batchId: await approve(names) });
  if (out.posted !== names.length)
    throw new Error(`posted ${String(out.posted)}: ${JSON.stringify(out)}`);
  return out;
}

const byNumber = new Map<string, string>();
const acc = (n: string) => {
  const name = byNumber.get(n);
  if (!name) throw new Error(`no account ${n}`);
  return name;
};
let bank = '';

/** A journal entry draft from [account, debit, credit, restriction?] lines. */
async function je(
  date: string,
  lines: [string, string, string, string?][],
  extra: Record<string, unknown> = {}
) {
  const out = await write('create_draft_journal_entry', {
    date,
    lines: lines.map(([account, debit, credit, donorRestriction]) => ({
      account,
      ...(debit !== '0' ? { debit } : {}),
      ...(credit !== '0' ? { credit } : {}),
      ...(donorRestriction ? { donorRestriction } : {}),
    })),
    ...extra,
  });
  return out.name as string;
}

/** The oracle: what's left of a restriction, from the live ledger rows. */
async function oracleLeft(name: string, asOf = '9999-12-31') {
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date', 'debit', 'credit'],
    filters: { donorRestriction: name, reverted: false },
  })) as Any[];
  let cents = 0;
  for (const r of rows) {
    const day = new Date(r.date).toISOString().slice(0, 10);
    if (day <= asOf)
      cents += Math.round(Number(r.credit) * 100) - Math.round(Number(r.debit) * 100);
  }
  return (cents / 100).toFixed(2);
}

const STAGE = "Children's stage program";
const WINTER = 'Winter season 2027';

test('setup: Maple Street Players on the us-nonprofit chart', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Maple Street Players',
    fiscalYearStart: '2026-01-01',
    chartOfAccounts: 'us-nonprofit',
  });
  await setupInstance(':memory:', options, fyo);
  for (const r of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'accountType', 'isGroup'],
  })) as Any[]) {
    if (r.accountNumber) byNumber.set(String(r.accountNumber), r.name);
    if (r.accountType === 'Bank' && !Number(r.isGroup)) bank = r.name;
  }
  t.ok(bank && acc('4800') && acc('3200') && acc('4110'), 'bank, 4800, 3200, 4110');
  t.end();
});

test('create_donor_restriction: the stage program (purpose) and a winter season (time)', async (t) => {
  const a = await write('create_donor_restriction', {
    name: STAGE,
    purpose: "For the children's stage program",
  });
  const b = await write('create_donor_restriction', {
    name: WINTER,
    purpose: 'For the winter season',
    kind: 'Time',
    availableFrom: '2027-01-01',
  });
  t.deepEqual(
    [a.restriction, b.restriction.kind, b.restriction.availableFrom, Boolean(a.auditRecord)],
    [
      {
        name: STAGE,
        purpose: "For the children's stage program",
        kind: 'Purpose',
        availableFrom: null,
        donor: null,
        longLivedAssets: false,
        disabled: false,
      },
      'Time',
      '2027-01-01',
      true,
    ],
    'created, with an AuditRecord'
  );
  const dup = await refused('create_donor_restriction', {
    name: STAGE.toUpperCase(),
    purpose: 'again',
  });
  const noDay = await refused('create_donor_restriction', {
    name: 'Spring',
    purpose: 'x',
    kind: 'Time',
  });
  t.deepEqual(
    [dup?.code, dup?.field, noDay?.code, noDay?.field],
    ['CONFLICT', 'name', 'VALIDATION_ERROR', 'availableFrom'],
    'a name taken (case ignored); a time restriction without its day'
  );
  t.end();
});

let gift = '';
test('July: the sponsor gives 3,000 for the stage program; what is left is 3,000', async (t) => {
  gift = await je('2026-07-10', [
    [bank, '3000.00', '0'],
    [acc('4110'), '0', '3000.00', STAGE],
  ]);
  await post([gift]);
  const list = await read('list_donor_restrictions', { asOf: '2026-07-31' });
  const stage = list.restrictions.find((r: Any) => r.name === STAGE);
  t.deepEqual(
    {
      contributed: stage.contributed,
      released: stage.released,
      other: stage.other,
      left: stage.left,
      entries: stage.entries,
    },
    {
      contributed: '3000.00',
      released: '0.00',
      other: '0.00',
      left: await oracleLeft(STAGE, '2026-07-31'),
      entries: [{ entry: gift, date: '2026-07-10', kind: 'contribution', amount: '3000.00' }],
    },
    'left 3,000, as the ledger says'
  );
  t.equal(stage.left, '3000.00', 'the oracle reads 3,000 too');
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'donorRestriction'],
    filters: { referenceName: gift, reverted: false },
    orderBy: 'account',
  })) as Any[];
  t.deepEqual(
    rows.map((r) => [r.account, r.donorRestriction ?? null]).sort(),
    [[acc('4110'), STAGE], [bank, null]].sort(),
    'the income row carries the restriction; the bank row none'
  );
  t.end();
});

test('where a restriction may go: refused on an expense, on 3100, on a bank line; required on 3200', async (t) => {
  const onExpense = await refused('create_draft_journal_entry', {
    date: '2026-07-15',
    lines: [
      { account: acc('5200'), debit: '10.00', donorRestriction: STAGE },
      { account: bank, credit: '10.00' },
    ],
  });
  const on3100 = await refused('create_draft_journal_entry', {
    date: '2026-07-15',
    lines: [
      { account: bank, debit: '10.00' },
      { account: acc('3100'), credit: '10.00', donorRestriction: STAGE },
    ],
  });
  const on3200 = await refused('create_draft_journal_entry', {
    date: '2026-07-15',
    lines: [
      { account: bank, debit: '10.00' },
      { account: acc('3200'), credit: '10.00' },
    ],
  });
  const unknown = await refused('create_draft_journal_entry', {
    date: '2026-07-15',
    lines: [
      { account: bank, debit: '10.00' },
      { account: acc('4110'), credit: '10.00', donorRestriction: 'Nope' },
    ],
  });
  t.deepEqual(
    [onExpense, on3100, on3200, unknown].map((r) => [r?.code, r?.reason, r?.field]),
    [
      ['VALIDATION_ERROR', 'RESTRICTION_NOT_ALLOWED', 'lines[0].donorRestriction'],
      ['VALIDATION_ERROR', 'RESTRICTION_NOT_ALLOWED', 'lines[1].donorRestriction'],
      ['VALIDATION_ERROR', 'RESTRICTION_REQUIRED', 'lines[1].donorRestriction'],
      ['NOT_FOUND', 'RESTRICTION_NOT_FOUND', 'lines[1].donorRestriction'],
    ],
    'each refused on its line'
  );
  t.end();
});

test('a release beyond what is left is refused: 3,001; one dated before the gift', async (t) => {
  const tooMuch = await refused('create_draft_restriction_release', {
    restriction: STAGE,
    amount: '3000.01',
    date: '2026-08-20',
  });
  const early = await refused('create_draft_restriction_release', {
    restriction: STAGE,
    amount: '100.00',
    date: '2026-07-09',
  });
  t.deepEqual(
    [
      [tooMuch?.code, tooMuch?.reason, tooMuch?.field, tooMuch?.left],
      [early?.code, early?.reason, early?.field, early?.left],
    ],
    [
      ['BUSINESS_RULE_VIOLATION', 'RESTRICTION_EXCEEDED', 'amount', '3000.00'],
      ['BUSINESS_RULE_VIOLATION', 'RESTRICTION_EXCEEDED', 'amount', '0.00'],
    ],
    '3,000.01 > 3,000 left; on 07-09 nothing was given yet'
  );
  t.match(
    tooMuch?.message ?? '',
    /a release of 3000\.01 from "Children's stage program" is more than is left on 2026-08-20 \(3000\.00\)/,
    'its words name the amount, the restriction, the day and what is left'
  );
  t.end();
});

let release = '';
test('August: the costs paid, then 3,000 released: drafted, approved, posted', async (t) => {
  const costs = await je('2026-08-15', [
    [acc('5200'), '3000.00', '0'],
    [bank, '0', '3000.00'],
  ]);
  await post([costs]);
  const out = await write('create_draft_restriction_release', {
    restriction: STAGE,
    amount: '3000.00',
    date: '2026-08-20',
    userRemark: 'the stage program ran in August',
  });
  release = out.journalEntry.name;
  t.deepEqual(
    [
      out.restriction,
      out.amount,
      out.leftAfter,
      out.journalEntry.status,
      out.journalEntry.accounts.map((l: Any) => [l.account, l.debit, l.credit, l.donorRestriction ?? null]),
    ],
    [
      STAGE,
      '3000.00',
      '0.00',
      'Draft',
      [
        [acc('4800'), '3000.00', '0.00', STAGE],
        [acc('4800'), '0.00', '3000.00', null],
      ],
    ],
    'Dr 4800 naming it / Cr 4800 naming none; a draft'
  );
  const pending = (await read('list_donor_restrictions', { asOf: '2026-08-31' }))
    .restrictions.find((r: Any) => r.name === STAGE).pendingReleases;
  t.deepEqual(pending, { count: 1, amount: '3000.00' }, 'the draft shows as pending');
  await post([release]);
  const all = await read('list_donor_restrictions', { asOf: '2026-08-31', status: 'all' });
  const stage = all.restrictions.find((r: Any) => r.name === STAGE);
  t.deepEqual(
    [stage.contributed, stage.released, stage.left, await oracleLeft(STAGE), stage.pendingReleases.count],
    ['3000.00', '3000.00', '0.00', '0.00', 0],
    'nothing left, as the ledger says'
  );
  const open = await read('list_donor_restrictions', { asOf: '2026-08-31' });
  t.notOk(
    open.restrictions.some((r: Any) => r.name === STAGE),
    'no longer open'
  );
  t.end();
});

test('a second release after the first is refused; cancelling the gift is refused', async (t) => {
  const again = await refused('create_draft_restriction_release', {
    restriction: STAGE,
    amount: '1.00',
    date: '2026-09-01',
  });
  t.deepEqual(
    [again?.code, again?.reason, again?.left],
    ['BUSINESS_RULE_VIOLATION', 'RESTRICTION_EXCEEDED', '0.00'],
    'nothing left to release'
  );
  const doc = await fyo.doc.getDoc('JournalEntry', gift);
  let message = '';
  try {
    await doc.cancel();
  } catch (e) {
    message = String((e as Error).message);
  }
  t.match(message, new RegExp(`cancelling it would take "Children's stage program" below zero on 2026-08-20.*${release} used it`), 'refused, naming the release that used it');
  t.notOk(Boolean((await fyo.doc.getDoc('JournalEntry', gift)).cancelled), 'the gift stays posted');
  t.end();
});

test('two approved drafts that fit apart but not together: the second is refused at posting', async (t) => {
  const g = await je('2026-09-05', [
    [bank, '1000.00', '0'],
    [acc('4120'), '0', '1000.00', WINTER],
  ]);
  await post([g]);
  // Time restriction: releasable from 2027-01-01.
  const tooEarly = await refused('create_draft_restriction_release', {
    restriction: WINTER,
    amount: '100.00',
    date: '2026-12-31',
  });
  t.deepEqual(
    [tooEarly?.code, tooEarly?.reason, tooEarly?.field],
    ['VALIDATION_ERROR', 'RESTRICTION_NOT_YET_AVAILABLE', 'amount'],
    'a time restriction before its day'
  );
  const r1 = (await write('create_draft_restriction_release', {
    restriction: WINTER, amount: '700.00', date: '2027-01-05',
  })).journalEntry.name;
  const r2 = (await write('create_draft_restriction_release', {
    restriction: WINTER, amount: '600.00', date: '2027-01-06',
  })).journalEntry.name;
  const batch = await approvedEarlier(() => approve([r1, r2]));
  const out = await write('submit_batch', { batchId: batch });
  const states = await Promise.all(
    [r1, r2].map(async (n) => Boolean((await fyo.doc.getDoc('JournalEntry', n)).submitted))
  );
  t.deepEqual(
    [out.posted, states, await oracleLeft(WINTER)],
    [1, [true, false], '300.00'],
    'the first posts (700); the second (600 > 300 left) is refused and stays a draft'
  );
  t.end();
});

test('a back-dated release cannot take what a later one used', async (t) => {
  // WINTER: +1,000 on 09-05, −700 on 2027-01-05: 300 left from then on.
  const back = await refused('create_draft_restriction_release', {
    restriction: WINTER,
    amount: '500.00',
    date: '2027-01-02',
  });
  t.deepEqual(
    [back?.code, back?.reason, back?.left],
    ['BUSINESS_RULE_VIOLATION', 'RESTRICTION_EXCEEDED', '300.00'],
    'on 01-02 1,000 was left, but after 01-05 only 300: refused'
  );
  t.match(back?.message ?? '', /more than is left on 2027-01-05 \(300\.00\)/, 'it names the later day');
  t.end();
});

/* ------------------------------------------------------------------ */
/* The statements by class, the close, the view, the UI's release      */
/* ------------------------------------------------------------------ */

async function view(route: string, query: Record<string, string>) {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: route as Any,
      query,
      params: {},
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  if (out.status !== 200)
    throw new Error(`${route}: ${out.status} ${JSON.stringify(out.payload)}`);
  return JSON.parse(JSON.stringify(out.payload)) as Any;
}

const cents = (v: unknown) => Math.round(Number(v ?? 0) * 100);
const str = (c: number) => (c / 100).toFixed(2);

/**
 * The oracle by class, from AccountingLedgerEntry: per account number,
 * [without, with] (income credit − debit, expense debit − credit) over
 * from..to, closing entries left out; a row naming a restriction is with.
 */
async function oracleByClass(from: string, to: string) {
  const accounts = new Map<string, Any>();
  for (const a of (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'rootType', 'accountNumber'],
  })) as Any[])
    accounts.set(a.name, a);
  const closing = new Set(
    ((await fyo.db.getAllRaw('JournalEntry', {
      fields: ['name'],
      filters: { entryType: 'Closing Entry' },
    })) as Any[]).map((r) => r.name)
  );
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'date', 'debit', 'credit', 'donorRestriction', 'referenceName'],
    filters: { reverted: false },
  })) as Any[];
  const out = new Map<string, [number, number]>();
  const net: [number, number] = [0, 0];
  for (const r of rows) {
    const day = new Date(r.date).toISOString().slice(0, 10);
    if (day < from || day > to || closing.has(r.referenceName)) continue;
    const a = accounts.get(r.account);
    if (!['Income', 'Expense'].includes(a.rootType)) continue;
    const v =
      a.rootType === 'Income'
        ? cents(r.credit) - cents(r.debit)
        : cents(r.debit) - cents(r.credit);
    const i = r.donorRestriction ? 1 : 0;
    const cur = out.get(a.accountNumber) ?? [0, 0];
    cur[i] += v;
    out.set(a.accountNumber, cur);
    net[i] += a.rootType === 'Income' ? v : -v;
  }
  return { byAccount: out, net };
}

/** The oracle: net assets with donor restrictions at a day (equity reads). */
async function oracleWith(date: string) {
  let c = 0;
  for (const r of (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date', 'debit', 'credit'],
    filters: { donorRestriction: ['!=', ''], reverted: false },
  })) as Any[]) {
    if (new Date(r.date).toISOString().slice(0, 10) <= date)
      c += cents(r.credit) - cents(r.debit);
  }
  return str(c);
}

test('October: an unrestricted gift of 500', async (t) => {
  const g = await je('2026-10-01', [
    [bank, '500.00', '0'],
    [acc('4110'), '0', '500.00'],
  ]);
  await post([g]);
  t.equal(await oracleLeft(STAGE), '0.00', 'no restriction moves');
  t.end();
});

test('Statement of Activities: without and with donor restrictions, adding up to the total', async (t) => {
  const range = { fromDate: '2026-01-01', toDate: '2026-12-31' };
  const pl = await read('get_profit_and_loss', { ...range, groupBy: 'netAssetClass' });
  t.deepEqual(
    pl.columns,
    [
      { key: 'withoutDonorRestrictions', label: 'Without donor restrictions' },
      { key: 'withDonorRestrictions', label: 'With donor restrictions' },
    ],
    'the two columns'
  );
  const oracle = await oracleByClass(range.fromDate, range.toDate);
  const leaf = (n: string) =>
    [...pl.income.accounts, ...pl.expense.accounts].find((a: Any) => a.account === acc(n));
  for (const n of ['4110', '4120', '4800', '5200']) {
    const [w, r] = oracle.byAccount.get(n) ?? [0, 0];
    t.deepEqual(
      [leaf(n).amounts, leaf(n).total],
      [[str(w), str(r)], str(w + r)],
      `${n}: ${str(w)} without + ${str(r)} with = ${str(w + r)}, as the ledger says`
    );
  }
  t.deepEqual(
    [leaf('4110').amounts, leaf('4120').amounts, leaf('4800').amounts, leaf('5200').amounts],
    [['500.00', '3000.00'], ['0.00', '1000.00'], ['3000.00', '-3000.00'], ['3000.00', '0.00']],
    'the gifts by class; 4800 reads +3,000 / −3,000 / 0; the costs without'
  );
  t.deepEqual(
    [pl.netProfit.amounts, pl.netProfit.total],
    [[str(oracle.net[0]), str(oracle.net[1])], '1500.00'],
    'change in net assets: 500 without, 1,000 with, 1,500 in all'
  );
  t.equal(
    pl.netProfit.total,
    (await read('get_profit_and_loss', { ...range, periodicity: 'none' })).netProfit.total,
    'the total is the P&L without groupBy'
  );
  const csv = (await read('get_profit_and_loss', { ...range, groupBy: 'netAssetClass', format: 'csv' })).csv as string;
  t.ok(
    csv.split('\n')[0].endsWith(',Without donor restrictions,With donor restrictions,total'),
    'the CSV heads the two columns, then the total'
  );
  const v = await view('profit-and-loss', { from: range.fromDate, to: range.toDate, groupBy: 'netAssetClass' });
  t.deepEqual(
    v.profitAndLoss.columns.map((c: Any) => [c.key, 'ledger' in c]),
    [['withoutDonorRestrictions', false], ['withDonorRestrictions', false]],
    'the view gives the same columns, with no ledger query (the ledger has no class filter)'
  );
  let mixed: Any = null;
  try {
    await call('get_profit_and_loss', { ...range, groupBy: 'netAssetClass', periodicity: 'monthly' });
  } catch (e) {
    mixed = e;
  }
  t.deepEqual([mixed?.code, mixed?.details?.field], ['VALIDATION_ERROR', 'groupBy'], 'not with periodicity');
  t.end();
});

test('Statement of Financial Position: net assets by class; changes in net assets agree', async (t) => {
  const cov = coverage();
  const errs: string[] = [];
  const shape = (type: string) => shapeOfExport('agent-tools/viewTypes.ts', type);
  const bs = await read('get_balance_sheet', { date: '2026-12-31', compare: 'sameDateLastYear' });
  check(bs, shape('BalanceSheetAnswer'), 'BalanceSheetAnswer', errs, cov);
  const plain = await read('get_balance_sheet', { date: '2027-01-31' });
  check(plain, shape('BalanceSheetAnswer'), 'BalanceSheetAnswer', errs, cov);
  const bv = await view('balance-sheet', { date: '2026-12-31', compare: 'sameDateLastYear' });
  check(bv.balanceSheet, shape('BalanceSheetView'), 'BalanceSheetView', errs, cov);
  t.deepEqual(errs, [], 'the tool (with and without a comparison) and the view match their types');
  t.deepEqual(
    [
      'BalanceSheetAnswer.equity.netAssets',
      'BalanceSheetAnswer.equity.comparative.netAssets',
      'BalanceSheetView.equity.netAssets',
      'BalanceSheetView.equity.comparative.netAssets',
    ].filter((k) => !cov.seen.has(k)),
    [],
    'equity.netAssets and its comparative seen (testStatementKeyWalk names them pack-only)'
  );
  const withAt = await oracleWith('2026-12-31');
  t.deepEqual(
    [bs.equity.netAssets, bs.equity.comparative.netAssets],
    [
      { withoutDonorRestrictions: str(cents(bs.equity.total) - cents(withAt)), withDonorRestrictions: withAt },
      { withoutDonorRestrictions: '0.00', withDonorRestrictions: '0.00' },
    ],
    'at 2026-12-31: with = the ledger\'s rows naming a restriction; without = the rest'
  );
  t.deepEqual(
    [bs.equity.netAssets, plain.equity.netAssets],
    [
      { withoutDonorRestrictions: '500.00', withDonorRestrictions: '1000.00' },
      { withoutDonorRestrictions: '1200.00', withDonorRestrictions: '300.00' },
    ],
    '500 / 1,000 at the year end; after January\'s release of 700, 1,200 / 300'
  );
  t.equal(plain.equity.netAssets.withDonorRestrictions, await oracleWith('2027-01-31'), 'January as the ledger says');
  const csv = (await read('get_balance_sheet', { date: '2026-12-31', format: 'csv' })).csv as string;
  t.ok(
    csv.includes('\nnetAssets,Net assets without donor restrictions,Net assets without donor restrictions,,,,500.00\n') &&
      csv.includes('\nnetAssets,Net assets with donor restrictions,Net assets with donor restrictions,,,,1000.00\n'),
    'the CSV: a row for each class'
  );
  const ce = await read('get_changes_in_equity', { fromDate: '2026-01-01', toDate: '2026-12-31' });
  const closingRow = ce.rows.find((r: Any) => r.row === 'closing');
  t.deepEqual(
    [ce.columns.map((c: Any) => c.key), closingRow.amounts, closingRow.total],
    [['retainedEarnings', 'otherEquity'], { retainedEarnings: '500.00', otherEquity: '1000.00' }, '1500.00'],
    'changes in net assets: the two classes, closing at the balance sheet\'s net assets'
  );
  const profitRow = ce.rows.find((r: Any) => r.row === 'profit');
  t.deepEqual(profitRow.amounts, { retainedEarnings: '500.00', otherEquity: '1000.00' }, 'the change in each class, as the Statement of Activities');
  t.end();
});

test('year-end close: a caller-named 3200 is refused; restricted income closes to 3200 per restriction', async (t) => {
  const named = await refused('create_draft_closing_entries', {
    toDate: '2026-12-31',
    retainedEarningsAccount: acc('3200'),
  });
  t.deepEqual(
    [named?.code, named?.reason ?? null, named?.field],
    ['VALIDATION_ERROR', 'CLOSING_RETAINED_EARNINGS_INVALID', 'retainedEarningsAccount'],
    'refused'
  );
  t.match(named?.message ?? '', /is net assets with donor restrictions/, 'its words say why');
  const out = await write('create_draft_closing_entries', { toDate: '2026-12-31' });
  t.deepEqual(
    [out.profit, out.retainedEarningsAccount, out.withDonorRestrictions, out.drafts.length],
    [
      '1500.00',
      acc('3100'),
      {
        account: acc('3200'),
        restrictions: [
          { restriction: STAGE, amount: '0.00' },
          { restriction: WINTER, amount: '1000.00' },
        ],
      },
      1,
    ],
    '1,500 in all: 1,000 to 3200 for the winter season; the stage program given and released in the year nets to 0'
  );
  const lines = out.entries[0].journalEntry.accounts.map((l: Any) => [l.account, l.debit, l.credit, l.donorRestriction ?? null]);
  t.deepEqual(
    lines,
    [
      [acc('4110'), '500.00', '0.00', null],
      [acc('4800'), '3000.00', '0.00', null],
      [acc('5200'), '0.00', '3000.00', null],
      [acc('3100'), '0.00', '500.00', null],
      [acc('4110'), '3000.00', '0.00', STAGE],
      [acc('4800'), '0.00', '3000.00', STAGE],
      [acc('4120'), '1000.00', '0.00', WINTER],
      [acc('3200'), '0.00', '1000.00', WINTER],
    ],
    'without to 3100; each restriction\'s lines and, where they don\'t net to 0, 3200 naming it'
  );
  const before = [await oracleLeft(STAGE), await oracleLeft(WINTER, '2026-12-31'), await oracleLeft(WINTER)];
  await post(out.drafts.map((d: Any) => d.name));
  t.deepEqual(
    [await oracleLeft(STAGE), await oracleLeft(WINTER, '2026-12-31'), await oracleLeft(WINTER)],
    before,
    'what is left of each restriction doesn\'t move: 0, 1,000 at the year end, 300 now'
  );
  const bs = await read('get_balance_sheet', { date: '2026-12-31' });
  const bal = (n: string) => bs.equity.accounts.find((a: Any) => a.account === acc(n))?.balance;
  t.deepEqual(
    [bal('3100'), bal('3200'), bs.equity.netAssets, bs.equity.profitForPeriod],
    ['500.00', '1000.00', { withoutDonorRestrictions: '500.00', withDonorRestrictions: '1000.00' }, '0.00'],
    'after posting: 3100 500, 3200 1,000; net assets by class unchanged; nothing left unclosed'
  );
  const pl = await read('get_profit_and_loss', { fromDate: '2026-01-01', toDate: '2026-12-31', groupBy: 'netAssetClass' });
  t.deepEqual(pl.netProfit.amounts, ['500.00', '1000.00'], 'the Statement of Activities is as before (the close is left out)');
  const ce = await read('get_changes_in_equity', { fromDate: '2026-01-01', toDate: '2026-12-31' });
  const row = (k: string) => ce.rows.find((r: Any) => r.row === k).amounts;
  t.deepEqual(
    [row('profitClosed'), row('closing')],
    [{ retainedEarnings: '0.00', otherEquity: '0.00' }, { retainedEarnings: '500.00', otherEquity: '1000.00' }],
    'changes in net assets: the close moves nothing between the classes'
  );
  const list = await read('list_donor_restrictions', { asOf: '2027-12-31', status: 'all' });
  const winter = list.restrictions.find((r: Any) => r.name === WINTER);
  const stage = list.restrictions.find((r: Any) => r.name === STAGE);
  t.deepEqual(
    [
      [stage.contributed, stage.released, stage.other, stage.left],
      [winter.contributed, winter.released, winter.other, winter.left],
      winter.entries.map((e: Any) => e.kind),
    ],
    [
      ['3000.00', '3000.00', '0.00', '0.00'],
      ['1000.00', '700.00', '0.00', '300.00'],
      ['contribution', 'other', 'release'],
    ],
    'the list: the close counts as other and nets to 0; the releases stay releases'
  );
  t.end();
});

test('the view and the UI\'s release', async (t) => {
  const v = await view('donor-restrictions', { asOf: '2027-12-31', status: 'all' });
  const errs: string[] = [];
  check(v.donorRestrictions, shapeOfExport('agent-tools/viewTypes.ts', 'DonorRestrictionsAnswer'), 'DonorRestrictionsAnswer', errs, coverage());
  t.deepEqual(errs, [], 'GET /api/view/donor-restrictions matches its view type');
  t.deepEqual(
    v.donorRestrictions,
    await read('list_donor_restrictions', { asOf: '2027-12-31', status: 'all' }),
    'the tool\'s answer'
  );
  t.equal(UI_DRAFT_TOOLS['restriction-release'], 'create_draft_restriction_release', 'a UI draft kind');
  const body = {
    restriction: WINTER,
    amount: '300.00',
    date: '2027-02-01',
    draftedBy: 'Dana Example',
    idempotencyKey: 'ui-release-winter-0001',
  };
  const { input } = uiDraftInput(body);
  const out = (await invokeAgentTool(fyo, UI_DRAFT_TOOLS['restriction-release'], input)).result as Any;
  t.deepEqual(
    [out.amount, out.leftAfter, out.journalEntry.status],
    ['300.00', '0.00', 'Draft'],
    'drafted from the page\'s body, for its approver'
  );
  let issues: Any = null;
  try {
    uiDraftInput({ ...body, reason: 'mine' });
  } catch (e) {
    issues = (e as Any).details?.issues ?? (e as Any).message;
  }
  t.ok(JSON.stringify(issues).includes('reason'), 'the body carries no reason (the server sets it)');
  const noAmount = await refused('create_draft_restriction_release', { restriction: WINTER, date: '2027-02-02' });
  t.deepEqual([noAmount?.code, noAmount?.field], ['VALIDATION_ERROR', 'amount'], 'no amount, no default: refused');
  t.end();
});

test('one entry, two restrictions on one account: a ledger row each', async (t) => {
  const before = [await oracleLeft(STAGE), await oracleLeft(WINTER)];
  const g = await je('2027-03-01', [
    [bank, '30.00', '0'],
    [acc('4110'), '0', '10.00', STAGE],
    [acc('4110'), '0', '20.00', WINTER],
  ]);
  await post([g]);
  const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['account', 'credit', 'donorRestriction'],
    filters: { referenceName: g, account: acc('4110'), reverted: false },
  })) as Any[];
  t.deepEqual(
    rows.map((r) => [r.donorRestriction, str(cents(r.credit))]).sort(),
    [[STAGE, '10.00'], [WINTER, '20.00']].sort(),
    'two 4110 rows, one per restriction (the posting key includes it)'
  );
  t.deepEqual(
    [await oracleLeft(STAGE), await oracleLeft(WINTER)],
    [str(cents(before[0]) + 1000), str(cents(before[1]) + 2000)],
    'each restriction gets its own gift'
  );
  t.end();
});

test('year-end close on a pack chart without 3100: the refusal names 3100, not "Retained Earnings"', async (t) => {
  const np = getTestFyo();
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(np, {
      country: 'United States',
      companyName: 'Elm Lane Choir',
      fiscalYearStart: '2026-01-01',
      chartOfAccounts: 'us-nonprofit',
    }),
    np
  );
  // The chart's 3100 renumbered away (an owner's own chart): no 3100.
  const [row] = (await np.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountNumber: '3100' },
  })) as Any[];
  await np.db.update('Account', { name: row.name, accountNumber: '3150' });
  let err: Any = null;
  try {
    await invokeAgentTool(np, 'create_draft_closing_entries', {
      ...writeInput('create_draft_closing_entries', {}),
      toDate: '2026-12-31',
    });
  } catch (e) {
    err = e;
  }
  t.deepEqual(
    [err?.code, err?.details?.closingCode, err?.details?.field],
    ['VALIDATION_ERROR', 'CLOSING_RETAINED_EARNINGS_REQUIRED', 'retainedEarningsAccount'],
    'refused'
  );
  t.match(String(err?.message), /no account 3100 \(net assets without donor restrictions\)/, 'it names the pack\'s account');
  t.doesNotMatch(String(err?.message), /Retained Earnings/, 'not "Retained Earnings"');
  await np.close();
  t.end();
});

test('a company without the pack: no restrictions', async (t) => {
  const std = getTestFyo({ postingGate: approvalsPostingGate });
  await setupInstance(
    ':memory:',
    await resolveSetupWizardOptions(std, {
      country: 'United States',
      companyName: 'Plain Supply Co',
      fiscalYearStart: '2026-01-01',
    }),
    std
  );
  let code = '';
  let reason = '';
  try {
    await invokeAgentTool(std, 'list_donor_restrictions', {});
  } catch (e) {
    code = (e as Any).code;
    reason = (e as Any).details?.reason;
  }
  t.deepEqual([code, reason], ['VALIDATION_ERROR', 'PACK_REQUIRED'], 'refused');
  let field = '';
  try {
    await invokeAgentTool(std, 'get_profit_and_loss', {
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      groupBy: 'netAssetClass',
    });
  } catch (e) {
    code = (e as Any).code;
    field = (e as Any).details?.field;
  }
  t.deepEqual([code, field], ['VALIDATION_ERROR', 'groupBy'], 'no Statement of Activities columns');
  const bs = (await invokeAgentTool(std, 'get_balance_sheet', { date: '2026-12-31' })).result as Any;
  t.notOk('netAssets' in bs.equity, 'no net assets by class on the balance sheet');
  await std.close();
  t.end();
});

closeTestFyo(fyo, __filename);
