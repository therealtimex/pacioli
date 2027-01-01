/**
 * Issue 497: remove_bank_line takes out a bank line that was imported wrongly
 * and that nothing was made from. What is measured against is an account that
 * never had the line. Its month isn't ready until a person closes it.
 *
 * Synthetic data only (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { AGENT_TOOL_CALL } from '../store';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { MAKERS } from '../tools/bankLineRemoval';
import { accountName, setupVnTestFyo } from './vnFixture';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });
const TOKEN = 'synthetic-token-471-removal-0123456789';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let n = 0;
const who = { agentId: 'sample-agent', reason: 'the amount was typed wrongly' };
const write = async (tool: string, a: Any): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `remove471-${++n}-abcdefgh`,
      ...who,
      ...a,
    })
  ).result;
const read = async (tool: string, a: Any): Promise<Any> =>
  (await invokeAgentTool(fyo, tool, a)).result;
async function refused(a: Any, tool = 'remove_bank_line'): Promise<Any> {
  const was = await everything();
  try {
    await write(tool, a);
  } catch (e) {
    if (!(e instanceof AgentToolError)) throw e;
    // A refusal leaves everything as it was.
    if (JSON.stringify(await everything()) !== JSON.stringify(was))
      throw new Error(`changed by a refusal: ${e.message}`);
    return e;
  }
  throw new Error('expected a refusal');
}
const rows = (table: string, filters: Any = {}): Promise<Any[]> =>
  fyo.db.getAllRaw(table, { fields: ['*'], filters, orderBy: 'name' });
const everything = async () => [
  await rows('BankStatementLine'),
  await rows('BankStatement'),
  await rows('AccountingLedgerEntry'),
  await rows('AuditRecord', { kind: 'BankLineRemoved' }),
];
let accounts = 70;
const bank = async (currency = 'VND'): Promise<string> =>
  (
    await write('create_account', {
      name: `Bank ${++accounts}`,
      parentAccount: accountName(currency === 'VND' ? '1121' : '1122'),
      isGroup: false,
      accountNumber: `${currency === 'VND' ? '1121' : '1122'}-${accounts}`,
      currency,
    })
  ).account.name;
type Line = [date: string, amount: string, text?: string];
const file = (account: string, lines: Line[], more: Any = {}) => ({
  account,
  content: [
    'd;a;t',
    ...lines.map(([d, a, t]) => `${d};${a};${t ?? 'Paid in'}`),
  ].join('\n'),
  mapping: {
    date: 'd',
    amount: 'a',
    description: 't',
    delimiter: ';',
    decimalSeparator: '.',
  },
  ...more,
});
const bring = (account: string, lines: Line[], more: Any = {}) =>
  write('import_bank_statement', file(account, lines, more));
const draftOf = async (line: string): Promise<string> => {
  const d = await write('create_draft_from_bank_line', {
    line,
    type: 'JournalEntry',
    account: accountName('5113-05'),
  });
  return (d.document ?? d.draft ?? d).name as string;
};
async function decided(name: string, action?: string) {
  const request = await write('request_approval', {
    schemaName: 'JournalEntry',
    name,
    ...(action ? { action } : {}),
  });
  await decideApproval(
    fyo,
    request.approval.id,
    {
      decision: 'approve',
      approverId: 'x',
      approverKind: 'human',
      reason: 'sample',
    },
    TOKEN
  );
}
async function post(name: string) {
  await decided(name);
  await write('submit_document', { schemaName: 'JournalEntry', name });
  return name;
}
async function cancel(name: string) {
  await decided(name, 'cancel');
  await write('cancel_document', { schemaName: 'JournalEntry', name });
}
const match = (line: string, journalEntry: string) =>
  write('reconcile_bank_line', { line, journalEntry });
/** Drafted, approved, posted and matched. */
async function book(line: string): Promise<string> {
  const name = await post(await draftOf(line));
  await match(line, name);
  return name;
}
async function lock(lockDate: string | null, reason = 'one line taken out') {
  const out = await handleApprovalsRequest(
    {
      method: 'POST',
      id: 'period-lock',
      action: null,
      body: {
        lockDate,
        approverId: 'x',
        approverKind: 'human',
        reason,
        ...(lockDate ? {} : { reopen: true }),
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    } as Any,
    { getFyo: () => fyo } as Any
  );
  if (out.status !== 200) throw new Error(JSON.stringify(out.payload));
}
const LAST: Record<string, string> = { '04': '30', '06': '30', '09': '30' };
const month = async (m: string): Promise<Any> =>
  read('get_period_close_check', {
    fromDate: `2026-${m}-01`,
    toDate: `2026-${m}-${LAST[m] ?? '31'}`,
  });
/** Why the month isn't ready, open lines, lines taken out, earlier ones. */
const ready = async (m: string) => {
  const c = await month(m);
  return [
    c.notReady ?? [],
    c.unreconciledBankLines.count,
    (c.removedBankLines?.lines ?? []).map((l: Any) =>
      l.closed ? 'closed' : 'open'
    ),
    (c.removedBankLines?.earlier ?? []).length,
  ];
};
const compared = async (statement: string, account: string) => {
  const r = await read('get_bank_reconciliation', { statement });
  const open = await read('list_unreconciled_bank_lines', { account });
  return [r.ledgerBalance, r.statementBalance, r.difference, open.count];
};
const balances = { openingBalance: '0', closingBalance: '700000' };

test('set up', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.end();
});

test('a wrong line taken out: all but its month as if it never was', async (t) => {
  const never = await bank();
  const clean = await bring(never, [['2026-03-02', '700000']], balances);
  await book(clean.createdLines[0]);
  const right = await compared(clean.statement, never);
  t.deepEqual(right, ['700000.00', '700000.00', '0.00', 0]);
  t.deepEqual(await ready('03'), [[], 0, [], 0]);

  const account = await bank();
  const wrong = await bring(account, [['2026-03-02', '600000']]);
  const good = await bring(account, [['2026-03-02', '700000']], balances);
  await book(good.createdLines[0]);
  t.deepEqual(
    await compared(good.statement, account),
    ['700000.00', '700000.00', '600000.00', 1],
    'off by the wrong line'
  );
  const [stored] = await rows('BankStatementLine', {
    name: wrong.createdLines[0],
  });
  const [statement] = await rows('BankStatement', { name: wrong.statement });
  const ledger = await rows('AccountingLedgerEntry');

  const call = {
    idempotencyKey: 'remove471-the-same-call-twice',
    lines: wrong.createdLines,
  };
  const out = await write('remove_bank_line', call);
  t.equal(out.postedToLedger, false);
  t.deepEqual(
    out.removed.map((l: Any) => [
      l.name,
      l.account,
      l.date,
      l.amount,
      l.description,
      l.removedBy,
      l.reason,
    ]),
    [
      [
        wrong.createdLines[0],
        account,
        '2026-03-02',
        '600000.00',
        'Paid in',
        who.agentId,
        who.reason,
      ],
    ]
  );
  t.deepEqual(await rows('AccountingLedgerEntry'), ledger, 'the ledger');
  t.deepEqual(await compared(good.statement, account), right);
  t.deepEqual(
    await rows('BankStatement', { name: wrong.statement }),
    [],
    'its empty statement is gone too'
  );
  t.notOk('statementDates' in out, 'so there are no dates of it to tell');
  const [record] = await rows('AuditRecord', { kind: 'BankLineRemoved' });
  t.deepEqual(
    JSON.parse(record.before),
    JSON.parse(JSON.stringify({ line: stored, statement })),
    'the record keeps the line and its import whole'
  );
  t.deepEqual(JSON.parse(record.after), {
    removedBy: who.agentId,
    reason: who.reason,
  });
  t.deepEqual(await ready('03'), [['bank'], 0, ['open'], 0], 'its month');
  t.deepEqual(await ready('04'), [[], 0, [], 1], 'the next one is ready');

  const was = JSON.stringify(await everything());
  t.deepEqual(await write('remove_bank_line', call), out, 'the same call');
  t.equal(JSON.stringify(await everything()), was, 'does nothing more');
  const gone = await refused({ lines: wrong.createdLines });
  t.equal(gone.code, 'NOT_FOUND');
  t.ok(gone.message.includes(`by ${who.agentId}: ${who.reason}`), gone.message);

  // The same file brings it back, and says so before and after.
  const again = file(account, [['2026-03-02', '600000']]);
  const dry = await write('import_bank_statement', { ...again, dryRun: true });
  t.deepEqual(
    dry.broughtBack.map((l: Any) => [l.name, l.reason]),
    [[wrong.createdLines[0], who.reason]]
  );
  const back = await write('import_bank_statement', again);
  t.deepEqual(back.broughtBack, dry.broughtBack);
  t.deepEqual(back.createdLines, wrong.createdLines);
  t.deepEqual(
    await ready('03'),
    [['bank'], 1, [], 0],
    'one open line, not two'
  );
  const other = await bring(account, [['2026-03-03', '5000']]);
  t.notOk('broughtBack' in other, 'silent where nothing comes back');

  // Taken out twice: two records, told once, by the newest.
  await write('remove_bank_line', {
    lines: [...wrong.createdLines, ...other.createdLines],
    reason: 'taken out again',
  });
  t.equal((await rows('AuditRecord', { targetName: stored.name })).length, 2);
  const told = (await month('03')).removedBankLines;
  t.deepEqual(
    told.lines.map((l: Any) => l.reason),
    ['taken out again', 'taken out again']
  );
});

test('closing with a reason: named, and ready; opened again: not', async (t) => {
  await lock('2026-03-31');
  t.deepEqual(await ready('03'), [[], 0, ['closed', 'closed'], 0]);
  t.deepEqual(await ready('04'), [[], 0, [], 0]);
  // The same file again, while the month is closed: named before it is added.
  const [gone] = (await month('03')).removedBankLines.lines as Any[];
  const dry = await write('import_bank_statement', {
    ...file(gone.account, [['2026-03-02', '600000']]),
    dryRun: true,
  });
  t.deepEqual(
    dry.broughtBack.map((l: Any) => l.date),
    ['2026-03-02']
  );
  t.deepEqual(await ready('03'), [[], 0, ['closed', 'closed'], 0], 'as it was');
  await lock(null, 'opened again');
  t.deepEqual(await ready('03'), [['bank'], 0, ['open', 'open'], 0]);
  await lock('2026-03-31');

  // The lock goes over April, which nobody looked at.
  const account = await bank();
  const april = await bring(account, [['2026-04-10', '1000']]);
  await write('remove_bank_line', { lines: april.createdLines });
  t.deepEqual(await ready('05'), [[], 0, [], 1], 'May names it before');
  await lock('2026-05-31');
  t.deepEqual(await ready('04'), [[], 0, ['closed'], 0], 'April names it');
});

test('not in a closed month', async (t) => {
  const account = await bank();
  const both = await bring(account, [
    ['2026-06-10', '1000'],
    ['2026-07-10', '2000'],
  ]);
  await lock('2026-06-30');
  const e = await refused({ statement: both.statement });
  t.ok(e.message.includes('closed up to 2026-06-30'), e.message);
  const open = e.details.openLines as string[];
  t.equal(open.length, 1, 'the one that can go is named');
  await refused({ lines: [both.createdLines[0]] });
  const out = await write('remove_bank_line', { lines: open });
  t.deepEqual(
    out.removed.map((l: Any) => l.date),
    ['2026-07-10']
  );
  t.ok(out.statementDates.includes(open[0]), 'it had the last day');
  const [left] = await rows('BankStatement', { name: both.statement });
  t.equal(left.lineCount, 1);
});

test('matched, drafted, asked about, named elsewhere', async (t) => {
  const account = await bank();
  const s = await bring(account, [
    ['2026-08-03', '1000'],
    ['2026-08-04', '2000'],
    ['2026-08-05', '3000'],
    ['2026-08-06', '4000'],
  ]);
  const [matched, drafted, asked, named] = s.createdLines as string[];
  const entry = await book(matched);
  const draft = await draftOf(drafted);
  let e = await refused({ lines: [matched] });
  t.ok(e.message.includes(`matched to ${entry}`), e.message);
  e = await refused({ lines: [drafted] });
  t.ok(e.message.includes(`${draft} was made from`), e.message);
  e = await refused({ statement: s.statement });
  t.equal(e.code, 'CONFLICT', 'one of them holds the whole import');
  t.ok(e.message.includes('give only the wrong ones as lines'), e.message);

  const made = {
    created: '2026-08-06T00:00:00.000Z',
    createdBy: 'sample',
    modified: '2026-08-06T00:00:00.000Z',
    modifiedBy: 'sample',
  };
  const question = {
    ...made,
    name: 'question-471',
    person: 'person-471',
    referenceType: 'BankStatementLine',
    referenceName: asked,
    sentence: '{}',
    state: 'open',
    askedAt: '2026-08-06T00:00:00.000Z',
    askedBy: 'sample',
    drafts: '[]',
  };
  await fyo.db.insert('AskQuestion', question);
  e = await refused({ lines: [asked] });
  t.ok(e.message.includes('withdraw_question'), e.message);
  const state = (now: string) =>
    fyo.db.update('AskQuestion', { name: question.name, state: now });
  await state('givenOut');
  e = await refused({ lines: [asked] });
  t.ok(e.message.includes('report_question_message'), e.message);
  // Sent: it stays so for good, answered or not, and holds nothing.
  await state('asked');

  const link = {
    name: 'link-471',
    parent: entry,
    parentSchemaName: 'JournalEntry',
    parentFieldname: 'links',
    idx: 0,
    linkedType: 'BankStatementLine',
    linkedName: named,
  };
  await fyo.db.insert('JournalEntryLink', link);
  e = await refused({ lines: [named] });
  t.ok(e.message.includes(`${entry} names ${named}`), e.message);
  await fyo.db.delete('JournalEntryLink', link.name);

  await write('discard_draft', { schemaName: 'JournalEntry', name: draft });
  const out = await write('remove_bank_line', {
    lines: [drafted, asked, named, asked],
  });
  t.equal(out.removed.length, 3, 'each way out leads there');
  t.deepEqual(out.asked, [question.name], 'and the question is named');
  await write('unreconcile_bank_line', { line: matched });
  await cancel(entry);
  await write('remove_bank_line', { statement: s.statement });
  t.deepEqual(await rows('BankStatement', { name: s.statement }), []);
  for (const a of [{}, { lines: [named], statement: s.statement }]) {
    e = await refused(a);
    t.ok(e.message.includes('either lines or statement'), e.message);
  }
  t.equal((await refused({ statement: s.statement })).code, 'NOT_FOUND');
  t.equal((await refused({ lines: ['BSL-none'] })).code, 'NOT_FOUND');
});

test('an entry made from a wrong line: cancelled as the refusal says', async (t) => {
  const net = async (account: string) =>
    (await rows('AccountingLedgerEntry', { account }))
      .reduce((a, r) => a.add(r.debit).sub(r.credit), fyo.pesa(0))
      .round(0);
  const income = accountName('5113-05');
  const before = await net(income);
  const account = await bank();
  const wrong = await bring(account, [['2026-08-10', '500']]);
  const entry = await book(wrong.createdLines[0]);
  const e = await refused({ lines: wrong.createdLines });
  for (const words of [
    `matched to ${entry}, which is posted`,
    `ask first: was ${entry} made from this line? Pacioli has it that it was.`,
    'Show the Human both',
    'undo the match (unreconcile_bank_line)',
    `request_approval, action "cancel"`,
  ])
    t.ok(e.message.includes(words), words);
  await write('unreconcile_bank_line', { line: wrong.createdLines[0] });
  // The match is undone, and the entry is still there: the line waits for it.
  const still = await refused({ lines: wrong.createdLines });
  t.ok(still.message.includes(`${entry} was made from`), still.message);
  await cancel(entry);
  await write('remove_bank_line', { lines: wrong.createdLines });
  const right = await bring(account, [['2026-08-10', '500000']], {
    openingBalance: '0',
    closingBalance: '500000',
  });
  await book(right.createdLines[0]);
  t.deepEqual(await compared(right.statement, account), [
    '500000.00',
    '500000.00',
    '0.00',
    0,
  ]);
  t.equal(await net(account), '500000', 'once in the bank account');
  t.equal(
    fyo
      .pesa(await net(income))
      .sub(before)
      .round(0),
    '-500000',
    'and once in the revenue'
  );
});

test('posted and not matched; cancelled; an entry of its own', async (t) => {
  const account = await bank();
  const s = await bring(account, [
    ['2026-08-11', '1100'],
    ['2026-08-12', '1200'],
  ]);
  const [made, apart] = s.createdLines as string[];
  const entry = await post(await draftOf(made));
  const e = await refused({ lines: [made] });
  for (const words of [
    `${entry} was made from`,
    'is posted',
    `request_approval, action "cancel"`,
    'reconcile_bank_line',
  ])
    t.ok(e.message.includes(words), words);
  t.notOk(e.message.includes('discard_draft'), 'nothing that is refused');
  await cancel(entry);
  const [line] = await rows('BankStatementLine', { name: made });
  t.equal(line.status, 'Drafted', 'as the core leaves it');
  const first = await write('remove_bank_line', { lines: [made] });
  t.equal(first.count, 1, 'a cancelled one holds nothing');
  t.notOk('stillPosted' in first);

  // Posted on its own, and matched to the wrong line: it stays, and is named.
  const own = await write('create_draft_journal_entry', {
    date: '2026-08-12',
    lines: [
      { account, debit: '1200' },
      { account: accountName('5113-05'), credit: '1200' },
    ],
  });
  const name = await post((own.document ?? own.draft ?? own).name as string);
  await match(apart, name);
  const asks = await refused({ lines: [apart] });
  t.ok(asks.message.includes(`was ${name} made from this line? Show`));
  t.equal(asks.details.madeFromLine, false);
  await write('unreconcile_bank_line', { line: apart });
  const second = await write('remove_bank_line', { lines: [apart] });
  t.deepEqual(second.stillPosted, [
    { line: apart, schemaName: 'JournalEntry', name, matchedTo: null },
  ]);
});

test('a card payout made from a line; and every tool that makes one', async (t) => {
  const [account, clearing] = [await bank(), await bank()];
  const sale = await write('create_draft_journal_entry', {
    date: '2026-08-13',
    lines: [
      { account: clearing, debit: '5000' },
      { account: accountName('5113-05'), credit: '5000' },
    ],
  });
  await post((sale.document ?? sale.draft ?? sale).name as string);
  const s = await bring(account, [['2026-08-14', '3000']]);
  const [line] = s.createdLines as string[];
  await write('draft_card_payout', {
    clearingAccount: clearing,
    bankLine: line,
  });
  const [{ journalEntry: entry }] = await rows('BankStatementLine', {
    name: line,
  });
  await post(entry);
  await match(line, entry);
  await write('unreconcile_bank_line', { line });
  const e = await refused({ lines: [line] });
  t.ok(e.message.includes(`${entry} was made from`), e.message);
  await cancel(entry);
  t.equal((await write('remove_bank_line', { lines: [line] })).count, 1);

  // A tool that isn't in MAKERS would leave its posted entry behind, unseen.
  const makers = new Set<string>();
  const dir = path.join(__dirname, '..', 'tools');
  for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.ts'))) {
    const source = fs.readFileSync(path.join(dir, name), 'utf8');
    const sets =
      /createDraftFromBankLine\(\s*fyo|setAndSync\(\{\s*status: 'Drafted'/g;
    for (const found of source.matchAll(sets)) {
      const tools = [
        ...source
          .slice(0, found.index)
          .matchAll(/^ {2}name: '(\w+)',\n {2}kind: 'write'/gm),
      ];
      makers.add(tools[tools.length - 1]?.[1] ?? name);
    }
  }
  t.deepEqual([...makers].sort(), [...MAKERS].sort());
});

test('equal lines go from the last', async (t) => {
  const account = await bank();
  const three: Line[] = [1, 2, 3].map(() => ['2026-09-03', '1000']);
  const s = await bring(account, three);
  const [one, two, last] = s.createdLines as string[];
  let e = await refused({ lines: [one] });
  t.equal(e.details.next, last);
  e = await refused({ lines: [one, two] });
  t.equal(e.details.next, last);
  const entry = await book(last);
  e = await refused({ lines: [two] });
  t.ok(e.message.includes('matched or has a draft'), e.message);
  await write('unreconcile_bank_line', { line: last });
  await refused({ lines: [last, two] });
  await match(one, entry);
  const out = await write('remove_bank_line', { lines: [last, two] });
  t.deepEqual(
    out.stillPosted,
    [
      {
        line: last,
        schemaName: 'JournalEntry',
        name: entry,
        matchedTo: one,
      },
    ],
    'a right entry, at its right line, needs no cancelling'
  );
  const again = await bring(account, [three[0]]);
  t.equal(again.created, 0, 'the one that is left is known');
  const all = await bring(account, three);
  t.deepEqual(all.createdLines, [two, last], 'and no fourth comes');
});

test('an import that overlaps an earlier one; other balances', async (t) => {
  const account = await bank();
  const a: Line = ['2026-10-01', '100'];
  const b: Line = ['2026-10-02', '200'];
  const first = await bring(account, [a]);
  const second = await bring(account, [a, b], {
    openingBalance: '0',
    closingBalance: '999',
  });
  await write('remove_bank_line', { statement: second.statement });
  t.equal(
    (await rows('BankStatementLine', { name: first.createdLines[0] })).length,
    1,
    'the earlier import keeps its line'
  );
  const right = await bring(account, [a, b], {
    openingBalance: '0',
    closingBalance: '300',
  });
  t.deepEqual(right.createdLines, second.createdLines, 'no conflict');
  const [kept] = (await rows('AuditRecord', { kind: 'BankLineRemoved' }))
    .map((r) => JSON.parse(r.before))
    .filter((x) => x.line.name === second.createdLines[0]);
  t.equal(Number(kept.statement.closingBalance), 999, 'its old balances');
});

test('a foreign line; a true line without balances', async (t) => {
  const usd = await bank('USD');
  const s = await bring(usd, [['2026-11-03', '12.50']]);
  const out = await write('remove_bank_line', { lines: s.createdLines });
  t.deepEqual(
    out.removed.map((l: Any) => [l.currency, l.foreignAmount, l.amount]),
    [['USD', '12.50', '0.00']]
  );
  t.deepEqual(
    (await bring(usd, [['2026-11-03', '12.50']])).createdLines,
    s.createdLines
  );
  await write('remove_bank_line', { lines: s.createdLines });
  await lock('2026-11-30');

  const account = await bank();
  const d = await bring(account, [['2026-12-03', '5000']]);
  await write('remove_bank_line', { lines: d.createdLines });
  t.deepEqual(await ready('12'), [['bank'], 0, ['open'], 0], 'the only sign');
});

test('cut off at its answer: the same call gives all of it', async (t) => {
  const account = await bank();
  const s = await bring(account, [
    ['2026-12-20', '1500'],
    ['2026-12-21', '2500'],
  ]);
  const [line] = s.createdLines as string[];
  const own = await write('create_draft_journal_entry', {
    date: '2026-12-20',
    lines: [
      { account, debit: '1500' },
      { account: accountName('5113-05'), credit: '1500' },
    ],
  });
  const name = await post((own.document ?? own.draft ?? own).name as string);
  await match(line, name);
  await write('unreconcile_bank_line', { line });
  const question = (await rows('AskQuestion'))[0];
  await fyo.db.insert('AskQuestion', {
    ...question,
    name: 'question-471-again',
    referenceName: line,
  });
  const call = { idempotencyKey: 'remove471-cut-off-at-answer', lines: [line] };
  const out = await write('remove_bank_line', call);
  t.deepEqual(Object.keys(out).sort(), [
    ...['asked', 'askedNote', 'count', 'next', 'postedToLedger', 'removed'],
    ...['statementDates', 'stillPosted', 'stillPostedNote'],
  ]);
  await fyo.db.update(AGENT_TOOL_CALL, {
    name: call.idempotencyKey,
    status: 'pending',
    bootId: 'previous-boot',
    response: null,
  });
  const was = JSON.stringify(await everything());
  t.deepEqual(await write('remove_bank_line', call), out);
  t.equal(JSON.stringify(await everything()), was, 'and does nothing more');
});

test('cut off in the middle: nothing is gone', async (t) => {
  const account = await bank();
  const s = await bring(account, [
    ['2026-12-10', '1000'],
    ['2026-12-11', '2000'],
  ]);
  const was = JSON.stringify(await everything());
  const db = fyo.db as Any;
  const real = db.delete;
  db.delete = async (table: string, name: string) => {
    if (table === 'BankStatement') throw new Error('cut off');
    return real.call(db, table, name);
  };
  try {
    await write('remove_bank_line', { statement: s.statement });
    t.fail('it went through');
  } catch (e) {
    t.ok(String((e as Error).message).includes('cut off'), String(e));
  } finally {
    db.delete = real;
  }
  t.equal(JSON.stringify(await everything()), was);
});

closeTestFyo(fyo, __filename);
