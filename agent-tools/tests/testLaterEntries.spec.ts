/**
 * An entry in another currency dated before entries posted on its account:
 * the refusal names what to cancel first, the newest first, and following it
 * by the agent's tools, each step with its approval, leaves the books as if
 * the entry had been there from the start. Where one of them can't be
 * cancelled or entered again, no list: then it says to cancel nothing.
 * Made-up books in VND.
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { setPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
type Any = any;

const TOKEN = 'test-approver-token-later-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'VND' });

let seq = 0;
const run = async (tool: string, input: Any = {}): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      ...{ idempotencyKey: `later-key-${++seq}`, agentId: 'books-agent' },
      ...{ reason: 'made-up company', ...input },
    })
  ).result;
const cost = () => accountName('64227');
let codes = 0;
const newAccount = async (currency = 'USD') =>
  (
    await createSubAccount(fyo, {
      ...{ code: `1121-${70 + ++codes}`, parent: '1121' },
      ...{ name: `made-up later ${codes}`, currency },
    })
  ).name;

type Lines = Any[];
const draft = async (lines: Lines, date: string): Promise<string> =>
  (
    await run('create_draft_journal_entry', {
      ...{ date, entryType: 'Journal Entry', userRemark: 'made up', lines },
    })
  ).name;
const act = async (name: string, action: 'submit' | 'cancel') => {
  const doc = { schemaName: 'JournalEntry', name };
  const { approval } = await run('request_approval', { ...doc, action });
  const yes = { decision: 'approve', approverId: 'human-1', reason: 'checked' };
  await decideApproval(
    fyo,
    approval.id,
    { ...yes, approverKind: 'human' } as Any,
    TOKEN
  );
  await run(`${action}_document`, doc);
};
const post = async (lines: Lines, date: string) => {
  const name = await draft(lines, date);
  await act(name, 'submit');
  return name;
};
const into = (account: string, n: number, rate: number): Lines => [
  { account, foreignDebit: String(n), exchangeRate: String(rate) },
  { account: cost(), credit: String(n * rate) },
];
/** The rate in the books decides what it takes, and so its gain or loss. */
const outOf = (account: string, n: number, rate: number): Lines => [
  { account, foreignCredit: String(n), credit: String(n * rate) },
  { account: cost(), debit: String(n * rate) },
];
/** The ledger of the live entries that are on an account, day by day. */
const ledger = async (account: string) => {
  const { AccountingLedgerEntry } = ModelNameEnum;
  const rows = (await fyo.db.getAllRaw(AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit', 'date', 'referenceName'],
    filters: { reverted: false },
  })) as Any[];
  const its = new Set(
    rows.filter((r) => r.account === account).map((r) => r.referenceName)
  );
  return rows
    .filter(
      (r) => its.has(r.referenceName) && Number(r.debit) !== Number(r.credit)
    )
    .map((r) => {
      const name = r.account === account ? 'the bank' : r.account;
      const net = Number(r.debit) - Number(r.credit);
      return `${String(r.date).slice(0, 10)} ${name} ${net}`;
    })
    .sort();
};
const refused = async (f: () => Promise<unknown>): Promise<string> => {
  try {
    await f();
    return 'not refused';
  } catch (e) {
    return (e as Error).message;
  }
};
/** What the refusal lists, in its order. */
const listed = (words: string) =>
  [
    ...(/First cancel (.*?)\. Then post/.exec(words)?.[1] ?? '').matchAll(
      /(JV-\d+) \((\d{4}-\d\d-\d\d)\)/g
    ),
  ].map(([, name, date]) => ({ name, date }));
const at = (d: number) => `2026-07-${String(d).padStart(2, '0')}`;

test('set-up', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.end();
});

test('the newest first, and of one day the last one posted', async (t) => {
  const usd = await newAccount();
  await post(into(usd, 100, 25000), at(1));
  const a = await post(into(usd, 10, 25100), at(5));
  const c = await post(into(usd, 10, 25300), at(9));
  const b = await post(into(usd, 10, 25200), at(9));
  const words = await refused(() => draft(into(usd, 5, 25050), at(3)));
  t.deepEqual(
    listed(words),
    [
      { name: b, date: at(9) },
      { name: c, date: at(9) },
      { name: a, date: at(5) },
    ],
    'all three, in this order'
  );
  t.ok(
    words.includes(
      `This entry (${at(3)}) can't be posted yet: ${usd} has later entries, ` +
        `up to ${at(9)}. The rates in the books were worked out without it. ` +
        'Nothing was posted.'
    ),
    'and says why, without the name of a draft that isn’t saved'
  );
  t.match(words, /those again with their old dates, the earliest first/);
  t.match(words, /period's end, .* have them worked out again/);
  const same = await refused(() => draft(into(usd, 5, 25050), at(9)));
  t.equal(same, 'not refused', 'on the day of the last one it can be entered');
  t.end();
});

test('between two banks: the other bank’s later entries, too', async (t) => {
  const [usd, other, third] = [
    await newAccount(),
    await newAccount(),
    await newAccount(),
  ];
  for (const account of [usd, other, third])
    await post(into(account, 100, 25000), at(1));
  const moved = await post(
    [
      { account: usd, foreignCredit: '20', credit: '500000' },
      { account: other, foreignDebit: '20', exchangeRate: '25000' },
    ],
    at(5)
  );
  const before = await post(into(other, 1, 25000), at(5));
  const after = await post(into(other, 10, 25500), at(8));
  const alone = await post(into(third, 10, 25500), at(8));
  const words = await refused(() => draft(into(usd, 5, 25050), at(3)));
  t.deepEqual(
    listed(words).map((x) => x.name),
    [after, moved],
    'what came later at the other bank goes before the transfer'
  );
  const why = `Those that aren't on ${usd} are there because another on`;
  t.ok(words.includes(why), 'and says why those are there');
  t.notOk(
    (await refused(() => draft(into(other, 5, 25050), at(3)))).includes(
      'because another on'
    ),
    'not where all are on the account itself'
  );
  t.notOk(words.includes(before), 'not one of the transfer’s own day');
  t.notOk(words.includes(alone), 'nor what has nothing to do with it');
  for (const { name } of listed(words)) await act(name, 'cancel');
  await post(into(usd, 5, 25050), at(3));
  await post(
    [
      { account: usd, foreignCredit: '20', credit: '500000' },
      { account: other, foreignDebit: '20', exchangeRate: '25000' },
    ],
    at(5)
  );
  await post(into(other, 10, 25500), at(8));
  t.pass('followed to its end, and each could be entered again');
  t.end();
});

test('a saved draft has its name, and one entry is one', async (t) => {
  const usd = await newAccount();
  await post(into(usd, 100, 25000), at(1));
  const name = await draft(into(usd, 5, 25050), at(3));
  const later = await post(into(usd, 10, 25100), at(5));
  const words = await refused(() => act(name, 'submit'));
  t.ok(words.includes(`${name} (${at(3)}) can't be posted yet`), 'its name');
  t.ok(
    words.includes(
      `First cancel ${later} (${at(5)}). Then post this one, and enter that ` +
        'one again with its old date.'
    ),
    'one, not a list'
  );
  t.end();
});

test('ten are named, more are not', async (t) => {
  const usd = await newAccount();
  await post(into(usd, 100, 25000), at(1));
  for (let d = 5; d < 15; d++) await post(into(usd, 1, 25000 + d), at(d));
  const ten = await refused(() => draft(into(usd, 5, 25050), at(3)));
  t.equal(listed(ten).length, 10, 'ten');
  await post(into(usd, 1, 25000), at(20));
  const more = await refused(() => draft(into(usd, 5, 25050), at(3)));
  t.equal(listed(more).length, 0, 'eleven: no list');
  t.match(
    more,
    /More than 10 entries .* Cancel nothing, and ask the accountant whether that is worth it\./
  );
  t.end();
});

test('followed to its end, the books are as if it had been there', async (t) => {
  const [usd, twin] = [await newAccount(), await newAccount()];
  const missing: [Lines, string] = [into(usd, 50, 27000), at(3)];
  const rest = (account: string): [Lines, string][] => [
    [outOf(account, 30, 25500), at(5)],
    [into(account, 40, 26000), at(6)],
    [outOf(account, 60, 26500), at(9)],
  ];
  await post(into(twin, 100, 25000), at(1));
  await post(into(twin, 50, 27000), at(3));
  for (const [lines, date] of rest(twin)) await post(lines, date);

  await post(into(usd, 100, 25000), at(1));
  const again = new Map<string, [Lines, string]>();
  for (const [lines, date] of rest(usd))
    again.set(await post(lines, date), [lines, date]);
  const words = await refused(() => draft(...missing));
  const list = listed(words);
  t.equal(list.length, 3, 'three to cancel');
  t.notDeepEqual(await ledger(usd), await ledger(twin), 'not the same yet');
  for (const { name } of list) await act(name, 'cancel');
  await post(...missing);
  for (const { name } of list.reverse()) await post(...again.get(name)!);
  t.deepEqual(await ledger(usd), await ledger(twin), 'the same');
  t.end();
});

/** No list, whoever is in the way; with the entry that is, and why. */
const noList = async (t: test.Test, usd: string, why: string, what: string) => {
  const words = await refused(() => draft(into(usd, 5, 25050), at(3)));
  t.equal(listed(words).length, 0, `${what}: no list`);
  t.ok(words.endsWith(`Nothing was posted. ${why}`), `${what}: ${words}`);
};
const CLOSED = (held: string) =>
  `This can't be put right by cancelling: ${held} is in a closed period or ` +
  'year. Cancel nothing, and ask the accountant.';
const lock = (lockDate: string | null) =>
  setPeriodLock(fyo, {
    ...{ lockDate, approverId: 'human-1', approverKind: 'human' },
    ...{ reason: 'made up for this spec', reopen: !lockDate },
  });
const matched = async (account: string, journalEntry: string, day: string) => {
  const { BankStatement, BankStatementLine } = ModelNameEnum;
  const statement = fyo.doc.getNewDoc(BankStatement, { account });
  await statement.sync();
  const line = fyo.doc.getNewDoc(BankStatementLine, {
    ...{ account, journalEntry, date: new Date(`${day}T00:00:00`) },
    ...{ statement: statement.name, hash: journalEntry, amount: fyo.pesa(0) },
    status: 'Reconciled',
  });
  await line.sync();
};

test('one of them can’t be cancelled: no list', async (t) => {
  const usd = await newAccount();
  const later = await createSubAccount(fyo, {
    ...{ code: '242-91', parent: '242', name: 'made-up prepaid' },
  });
  await post(into(usd, 1000, 25000), at(1));
  const prepaid = await post(
    [
      { account: later.name, debit: '2500000' },
      { account: usd, foreignCredit: '100', credit: '2500000' },
    ],
    at(5)
  );
  const newest = await post(into(usd, 10, 25100), at(9));
  const words = await refused(() => draft(into(usd, 5, 25050), at(3)));
  t.deepEqual(
    listed(words).map((x) => x.name),
    [newest, prepaid],
    'nothing stands on it yet: a list'
  );
  await run('create_allocation_schedule', {
    ...{ code: 'PB-LATER', kind: 'Prepaid Expense', months: 10 },
    ...{ sourceType: ModelNameEnum.JournalEntry, sourceName: prepaid },
    ...{
      balanceAccount: later.name,
      targetAccount: accountName('64227'),
    },
  });
  const month = await run('create_draft_allocations', { month: '2026-07' });
  await act(month.journalEntry.name, 'submit');
  await noList(
    t,
    usd,
    `This can't be put right by cancelling: ${prepaid} (${at(5)}) can't be ` +
      'cancelled and entered again on its date. Cancel nothing, and ask the ' +
      'accountant.',
    'a month of it is posted'
  );
  t.end();
});

test('matched with the bank’s statement, and closed: no list', async (t) => {
  const usd = await newAccount();
  await post(into(usd, 100, 25000), at(1));
  const old = await post(into(usd, 10, 25100), at(5));
  await post(into(usd, 10, 25200), at(9));
  await lock(at(4));
  await noList(
    t,
    usd,
    CLOSED(`this entry (${at(3)})`),
    'its own day is closed'
  );
  await lock(null);
  await matched(usd, old, at(5));
  await noList(
    t,
    usd,
    `${old} (${at(5)}) is matched with a line of a bank statement. Cancel ` +
      'nothing yet, and ask the accountant whether it is worth it: the match ' +
      'would have to be taken back first, and made again after all are ' +
      'entered again.',
    'the older one is matched'
  );
  const many = await newAccount();
  await post(into(many, 100, 25000), at(1));
  for (let d = 5; d < 16; d++) await post(into(many, 1, 25000), at(d));
  const closing = await run('create_draft_closing_entries', {
    toDate: '2026-12-31',
  });
  for (const { name } of closing.drafts) await act(name, 'submit');
  const closed = CLOSED(`this entry (${at(3)})`);
  await noList(t, usd, closed, 'the year is closed: before matched');
  await noList(t, many, closed, 'and before more than ten');
  t.end();
});

closeTestFyo(fyo, __filename);
