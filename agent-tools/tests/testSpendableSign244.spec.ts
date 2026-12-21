/**
 * Issue 244: the spendable-cash sentence keeps the minus sign of negative
 * cash ("Cash of −355,000 does not cover …"), in English and Vietnamese.
 * Positive and zero cash read exactly as before, the "short" figure stays a
 * magnitude (the words say the direction), and every figure in `parts`
 * stays signed. Rule 9: every name and amount is made up.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { spendableSentence, taxCalendar } from '../finance/taxCalendar';
import { u } from '../finance/tax/common';
import {
  closeCore,
  NewCompanyOptions,
  resolveSetupWizardOptions,
} from 'server/core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const say = (cash: string, tax: string, due: string, unknown: number): Any =>
  spendableSentence(u(cash), u(tax), u(cash) - u(tax), u(due), unknown);

test('negative cash, tax owed: the customer check’s case keeps its sign', (t) => {
  const s = say('-355000', '115100', '0', 1);
  t.equal(
    s.en,
    "Cash of −355,000 does not cover the 115,100 of tax already owed or building up: 470,100 short; 0 of the tax is due within 30 days. 1 tax item can't be sized yet.",
    'en: −355,000 less 115,100 is 470,100 short'
  );
  t.equal(
    s.vi,
    'Tiền hiện có −355.000 không đủ cho 115.100 thuế đã phải nộp hoặc đang phát sinh: thiếu 470.100; 0 trong số thuế đó đến hạn trong 30 ngày tới. 1 khoản thuế chưa xác định được số tiền.',
    'vi: the same, with the minus'
  );
  t.deepEqual(
    s.parts,
    [
      { kind: 'cash', amount: '-355000.00' },
      { kind: 'tax', amount: '115100.00' },
      { kind: 'spendable', amount: '-470100.00' },
      { kind: 'dueWithin30', amount: '0.00', days: '30' },
      { kind: 'unknown', count: '1' },
    ],
    'parts stay signed and unchanged'
  );
  t.equal(
    (s.en.match(/−/g) ?? []).length + (s.vi.match(/−/g) ?? []).length,
    2,
    'one minus (U+2212) per language, on cash only'
  );
  t.notOk(/-\d/.test(s.en + s.vi), 'no ASCII hyphen-minus before a figure');
  t.end();
});

test('negative cash, no tax yet: the check’s zero-tax case', (t) => {
  const s = say('-355000', '0', '0', 1);
  t.equal(
    s.en,
    "Cash of −355,000 does not cover the 0 of tax already owed or building up: 355,000 short; 0 of the tax is due within 30 days. 1 tax item can't be sized yet.",
    'en'
  );
  t.equal(
    s.vi,
    'Tiền hiện có −355.000 không đủ cho 0 thuế đã phải nộp hoặc đang phát sinh: thiếu 355.000; 0 trong số thuế đó đến hạn trong 30 ngày tới. 1 khoản thuế chưa xác định được số tiền.',
    'vi'
  );
  t.deepEqual(
    s.parts.map((p: Any) => p.amount ?? p.count),
    ['-355000.00', '0.00', '-355000.00', '0.00', '1'],
    'parts signed'
  );
  t.end();
});

test('positive and zero cash read as before (byte for byte)', (t) => {
  const cases: [string, string, string, number, string, string][] = [
    [
      '1250000000',
      '375500000',
      '257500000',
      0,
      'Of cash of 1,250,000,000, 375,500,000 is tax already owed or building up, leaving 874,500,000 to spend; 257,500,000 of the tax is due within 30 days.',
      'Trong 1.250.000.000 tiền hiện có, 375.500.000 là thuế đã phải nộp hoặc đang phát sinh, còn 874.500.000 có thể chi; 257.500.000 trong số thuế đó đến hạn trong 30 ngày tới.',
    ],
    [
      '100000',
      '115100',
      '115100',
      2,
      "Cash of 100,000 does not cover the 115,100 of tax already owed or building up: 15,100 short; 115,100 of the tax is due within 30 days. 2 tax items can't be sized yet.",
      'Tiền hiện có 100.000 không đủ cho 115.100 thuế đã phải nộp hoặc đang phát sinh: thiếu 15.100; 115.100 trong số thuế đó đến hạn trong 30 ngày tới. 2 khoản thuế chưa xác định được số tiền.',
    ],
    [
      '0',
      '0',
      '0',
      0,
      'Of cash of 0, 0 is tax already owed or building up, leaving 0 to spend; 0 of the tax is due within 30 days.',
      'Trong 0 tiền hiện có, 0 là thuế đã phải nộp hoặc đang phát sinh, còn 0 có thể chi; 0 trong số thuế đó đến hạn trong 30 ngày tới.',
    ],
    [
      '0',
      '115100',
      '0',
      1,
      "Cash of 0 does not cover the 115,100 of tax already owed or building up: 115,100 short; 0 of the tax is due within 30 days. 1 tax item can't be sized yet.",
      'Tiền hiện có 0 không đủ cho 115.100 thuế đã phải nộp hoặc đang phát sinh: thiếu 115.100; 0 trong số thuế đó đến hạn trong 30 ngày tới. 1 khoản thuế chưa xác định được số tiền.',
    ],
  ];
  for (const [cash, tax, due, unknown, en, vi] of cases) {
    const s = say(cash, tax, due, unknown);
    t.equal(s.en, en, `en, cash ${cash} tax ${tax}`);
    t.equal(s.vi, vi, `vi, cash ${cash} tax ${tax}`);
    t.notOk(/[−-]/.test(s.en + s.vi), 'no minus anywhere');
  }
  t.end();
});

// End to end: a company whose bank is overdrawn by 355,000 reads it so
// through get_tax_calendar (a caller absolutizing cash would show here).
const APPROVER_TOKEN = 'test-approver-token-spendable-sign-244-01';
const envBefore = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  tool: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let fyo: Fyo;
let bank = '';
const who = { agentId: 'spendable-sign-agent', reason: 'issue 244 test' };
let seq = 0;
const k = (label: string) => `sp244-${label}-${++seq}`;

async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await invokeAgentTool(fyo, tool, input)).result;
}
async function postJournal(date: string, lines: Record<string, string>[]) {
  const je = await run('create_draft_journal_entry', {
    idempotencyKey: k('je'),
    ...who,
    date,
    lines: lines.map((l) =>
      l.account === 'BANK' ? { ...l, account: bank } : l
    ),
  });
  const req = await run('request_batch_approval', {
    idempotencyKey: k('req'),
    ...who,
    documents: [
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
  const out = await run('submit_batch', {
    idempotencyKey: k('sb'),
    ...who,
    batchId: req.batch.id,
  });
  return out.posted as number;
}
const spendable = async (asOf: string): Promise<Any> =>
  (
    (await taxCalendar(
      { fyo } as Any,
      { asOf, horizon: '13weeks', vatFrequency: 'monthly' } as Any
    )) as Any
  ).spendable;

test('end to end: get_tax_calendar on an overdrawn bank', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fyo = getTestFyo({ postingGate: approvalsPostingGate });
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: 'Công ty Mẫu Thấu Chi',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    organizationType: 'tt99',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  const banks = (await fyo.db.getAllRaw('Account', {
    fields: ['name'],
    filters: { accountType: 'Bank', isGroup: false },
  })) as { name: string }[];
  bank = banks[0].name;

  // Rent paid from the bank with nothing in it: cash −355,000.
  t.equal(
    await postJournal('2026-12-05', [
      { account: '6427', debit: '355000' },
      { account: 'BANK', credit: '355000' },
    ]),
    1,
    'posted'
  );
  const before = await spendable('2026-12-15');
  t.equal(before.cash, '-355000.00', 'cash is −355,000');
  t.equal(before.total, '0.00', 'no tax in the layers yet');
  t.ok(
    before.sentence.en.startsWith(
      'Cash of −355,000 does not cover the 0 of tax already owed or building up: 355,000 short;'
    ),
    before.sentence.en
  );
  t.ok(
    before.sentence.vi.startsWith(
      'Tiền hiện có −355.000 không đủ cho 0 thuế đã phải nộp hoặc đang phát sinh: thiếu 355.000;'
    ),
    before.sentence.vi
  );

  // December payroll, unpaid: gross 1,000,000 with personal income tax
  // of 115,100 withheld and still owed.
  await postJournal('2026-12-31', [
    { account: '6427', debit: '1000000' },
    { account: '3341', credit: '884900' },
    { account: '3335', credit: '115100' },
  ]);
  const after = await spendable('2027-01-12');
  t.deepEqual(
    [after.cash, after.total, after.spendable],
    ['-355000.00', '115100.00', '-470100.00'],
    'figures stay signed'
  );
  t.ok(
    after.sentence.en.startsWith(
      'Cash of −355,000 does not cover the 115,100 of tax already owed or building up: 470,100 short;'
    ),
    after.sentence.en
  );
  t.ok(
    after.sentence.vi.startsWith(
      'Tiền hiện có −355.000 không đủ cho 115.100 thuế đã phải nộp hoặc đang phát sinh: thiếu 470.100;'
    ),
    after.sentence.vi
  );
  t.end();
});

test('teardown', async (t) => {
  await closeCore();
  await fyo.close();
  for (const [key, value] of [
    ['PACIOLI_APPROVER_TOKEN', envBefore.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', envBefore.tool],
  ] as const)
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  t.end();
});
