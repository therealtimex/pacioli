/**
 * Spike 05 r3: a foreign line without exchangeRate (the company amount given
 * with the foreign amount) posts the same on every run of the formulas: save,
 * projection, approval request and describe, and submit. Before, the first run
 * wrote the book amount over the given one, and a re-run dropped the
 * exchange-difference line, so the approval snapshot didn't balance and the
 * submit was refused.
 *
 * Figures are made up (rule 9): USD 400 held at 25,000 (10,000,000 VND).
 */
import type { DocValueMap } from 'fyo/core/types';
import type { Doc } from 'fyo/model/doc';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { applyForeignCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  postingContent,
  postingContentHash,
} from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import { parseCalendarDate } from 'utils/dates';
import {
  decideApproval,
  describeApproval,
  getApproval,
  loadProjected,
} from 'agent-tools/approvals';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';

const APPROVER_TOKEN = 'test-approver-token-rateless-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
const JE = ModelNameEnum.JournalEntry;
const CAPITAL = '4111 - Vốn góp của chủ sở hữu';
const ADMIN = '6422 - Chi phí quản lý doanh nghiệp';
let USD = '';
let seq = 0;

type Row = Record<string, unknown>;

async function draft(day: string, accounts: Row[]) {
  const je = fyo.doc.getNewDoc(JE, {
    entryType: 'Journal Entry',
    date: parseCalendarDate(day),
    accounts,
  } as DocValueMap);
  await je.sync();
  return je;
}

const agent = { agentId: 'books-agent', reason: 'rate-less FX test' };
async function tool(name: string, args: Row) {
  return (
    await invokeAgentTool(fyo, name, {
      idempotencyKey: `rateless-${name}-${++seq}`,
      ...agent,
      ...args,
    })
  ).result as Row;
}

/** request_approval, approve as a person, submit_document. */
async function requestApproveSubmit(name: string) {
  const req = (await tool('request_approval', {
    schemaName: JE,
    name,
  })) as { approval: { id: string; contentHash: string; current: boolean } };
  await decideApproval(
    fyo,
    req.approval.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const approved = await describeApproval(
    fyo,
    (await getApproval(fyo, req.approval.id))!
  );
  await tool('submit_document', { schemaName: JE, name });
  return { requested: req.approval, approved };
}

/** Rows as "code side amount", sorted: the generated line is in them. */
function rowsOf(doc: Doc) {
  return ((doc.accounts ?? []) as Doc[])
    .map((r) => {
      const d = r.debit as Money;
      const c = r.credit as Money;
      const code = String(r.account).split(' - ')[0];
      return `${code} ${d.isZero() ? `Cr ${c.round(0)}` : `Dr ${d.round(0)}`}`;
    })
    .sort();
}

async function ledger(name: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name, reverted: false },
  })) as Row[];
  return rows
    .map((r) => {
      const net = fyo.pesa(r.debit as string).sub(r.credit as string);
      const code = String(r.account).split(' - ')[0];
      return `${code} ${
        net.isNegative() ? `Cr ${net.neg().round(0)}` : `Dr ${net.round(0)}`
      }`;
    })
    .sort();
}

async function storedLines(name: string) {
  return (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['name', 'account', 'debit', 'credit', 'transactionAmount'],
    filters: { parent: name },
    orderBy: 'idx',
  })) as Row[];
}

/** The draft as the code before Spike 05 r3 saved it: no transactionAmount. */
async function asSavedBefore(name: string) {
  for (const row of await storedLines(name)) {
    await fyo.db.update(ModelNameEnum.JournalEntryAccount, {
      name: row.name as string,
      transactionAmount: null,
    } as DocValueMap);
  }
}

async function refusedWith(t: Test, run: () => Promise<unknown>, msg: string) {
  try {
    await run();
    t.fail(`${msg}: not refused`);
    return '';
  } catch (error) {
    const e = error as { code?: string; message?: string };
    const text = `${e.code ?? ''} ${e.message ?? ''}`;
    t.ok(
      text.includes('FOREIGN_TRANSACTION_AMOUNT_LOST'),
      `${msg}: FOREIGN_TRANSACTION_AMOUNT_LOST`
    );
    return e.message ?? '';
  }
}

/** Save, three more runs, a fresh projection: all the same rows and hash. */
async function sameOnEveryRun(
  t: Test,
  je: Doc,
  expected: string[],
  label: string
) {
  const saved = postingContentHash(je);
  t.deepEqual(rowsOf(je), expected, `${label}: rows after save`);
  for (let i = 0; i < 3; i++) {
    await applyForeignCurrency(je);
  }

  t.deepEqual(rowsOf(je), expected, `${label}: rows after three more runs`);
  t.equal(
    postingContentHash(je),
    saved,
    `${label}: hash after three more runs`
  );
  const projected = await loadProjected(fyo, JE, je.name!);
  t.deepEqual(rowsOf(projected), expected, `${label}: rows when projected`);
  t.equal(
    postingContentHash(projected),
    saved,
    `${label}: hash when projected`
  );
  return saved;
}

test('setup: VND company, a USD account holding 400 at 25,000', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  await setupVietnam(fyo);
  USD = (
    await createSubAccount(fyo, {
      parent: '1122',
      code: '1122-01',
      name: 'Ngân hàng A - USD',
      currency: 'USD',
    })
  ).name;
  const opening = await draft('2026-05-01', [
    { account: USD, foreignDebit: 400, exchangeRate: 25000 },
    { account: CAPITAL, credit: fyo.pesa(10000000) },
  ]);
  await requestApproveSubmit(opening.name!);
  t.deepEqual(await ledger(opening.name!), [
    '1122-01 Dr 10000000',
    '4111 Cr 10000000',
  ]);
});

test('rate-less outflow at a gain: same on every run, approved and posted', async (t) => {
  // USD 2 paid out for an expense of 50,600: at book 50,000, gain 600.
  const je = await draft('2026-05-10', [
    { account: ADMIN, debit: fyo.pesa(50600) },
    { account: USD, foreignCredit: 2, credit: fyo.pesa(50600) },
  ]);
  const expected = ['1122-01 Cr 50000', '515 Cr 600', '6422 Dr 50600'];
  const saved = await sameOnEveryRun(t, je, expected, 'gain');
  const line = (je.accounts as Doc[]).find((r) => r.account === USD)!;
  t.equal(
    (line.transactionAmount as Money).round(0),
    '50600',
    'the given amount is kept on the line'
  );
  const inContent = (postingContent(je).accounts as Row[]).find(
    (r) => r.account === USD
  )!.transactionAmount;
  t.equal(
    fyo.pesa(String(inContent)).round(0),
    '50600',
    `… and is in the approval content (${String(inContent)})`
  );

  const { requested, approved } = await requestApproveSubmit(je.name!);
  t.equal(
    requested.contentHash,
    saved,
    'the approval is for the saved content'
  );
  t.ok(requested.current && approved.current, 'describe: current, twice');
  t.deepEqual(await ledger(je.name!), expected, 'posted with the 515 line');
});

test('rate-less outflow at a loss: same on every run, approved and posted', async (t) => {
  // USD 1 sold for 24,700 VND: at book 25,000, loss 300.
  const je = await draft('2026-05-11', [
    { account: CAPITAL, debit: fyo.pesa(24700) },
    { account: USD, foreignCredit: 1, credit: fyo.pesa(24700) },
  ]);
  const expected = ['1122-01 Cr 25000', '4111 Dr 24700', '635 Dr 300'];
  const saved = await sameOnEveryRun(t, je, expected, 'loss');
  const { requested } = await requestApproveSubmit(je.name!);
  t.equal(
    requested.contentHash,
    saved,
    'the approval is for the saved content'
  );
  t.deepEqual(await ledger(je.name!), expected, 'posted with the 635 line');
});

test('with exchangeRate: unchanged (no transactionAmount, same content shape)', async (t) => {
  const je = await draft('2026-05-12', [
    { account: ADMIN, debit: fyo.pesa(25300) },
    { account: USD, foreignCredit: 1, exchangeRate: 25300 },
  ]);
  const expected = ['1122-01 Cr 25000', '515 Cr 300', '6422 Dr 25300'];
  const saved = await sameOnEveryRun(t, je, expected, 'rate');
  t.deepEqual(
    (postingContent(je).accounts as Row[]).map((r) => 'transactionAmount' in r),
    [false, false, false],
    'no transactionAmount in its content'
  );
  t.ok(
    (await storedLines(je.name!)).every((r) => !Number(r.transactionAmount)),
    'none stored'
  );
  const { requested } = await requestApproveSubmit(je.name!);
  t.equal(requested.contentHash, saved);
  t.deepEqual(await ledger(je.name!), expected);
});

test('mixed: one outflow without a rate, one with', async (t) => {
  // 25,400 (given) + 24,900 (1 × 24,900) = 50,300; both at book 25,000;
  // gain 400 − loss 100 = 300 to 515.
  const je = await draft('2026-05-13', [
    { account: ADMIN, debit: fyo.pesa(50300) },
    { account: USD, foreignCredit: 1, credit: fyo.pesa(25400) },
    { account: USD, foreignCredit: 1, exchangeRate: 24900 },
  ]);
  const expected = [
    '1122-01 Cr 25000',
    '1122-01 Cr 25000',
    '515 Cr 300',
    '6422 Dr 50300',
  ];
  const saved = await sameOnEveryRun(t, je, expected, 'mixed');
  const { requested } = await requestApproveSubmit(je.name!);
  t.equal(requested.contentHash, saved);
  t.deepEqual(
    await ledger(je.name!),
    ['1122-01 Cr 50000', '515 Cr 300', '6422 Dr 50300'],
    'posted (the ledger has one row per account)'
  );
});

test('an inflow without a rate posts as given, as before', async (t) => {
  const je = await draft('2026-05-14', [
    {
      account: USD,
      foreignDebit: 4,
      credit: fyo.pesa(0),
      debit: fyo.pesa(101200),
    },
    { account: CAPITAL, credit: fyo.pesa(101200) },
  ]);
  const expected = ['1122-01 Dr 101200', '4111 Cr 101200'];
  const saved = await sameOnEveryRun(t, je, expected, 'inflow');
  t.notOk(
    'transactionAmount' in
      (postingContent(je).accounts as Row[]).find((r) => r.account === USD)!,
    'posted = given, so its content is as before'
  );
  const { requested } = await requestApproveSubmit(je.name!);
  t.equal(requested.contentHash, saved);
  t.deepEqual(await ledger(je.name!), expected);
});

test('changing the company amount of a saved rate-less line is taken', async (t) => {
  // Book rate now (400 − 2 − 1 − 1 − 1 + 4 = 399 USD).
  const je = await draft('2026-05-20', [
    { account: ADMIN, debit: fyo.pesa(25600) },
    { account: USD, foreignCredit: 1, credit: fyo.pesa(25600) },
  ]);
  const book = (
    (je.accounts as Doc[]).find((r) => r.account === USD)!.credit as Money
  ).round(0);
  const line = (je.accounts as Doc[]).find((r) => r.account === USD)!;
  await line.set('credit', fyo.pesa(25800));
  await (je.accounts as Doc[])
    .find((r) => r.account === ADMIN)!
    .set('debit', fyo.pesa(25800));
  await je.sync();
  const generated = (je.accounts as Doc[]).find((r) => r.isExchangeDifference)!;
  t.equal(
    (line.transactionAmount as Money).round(0),
    '25800',
    'the new amount is the transaction amount'
  );
  t.equal(
    (generated.credit as Money).round(0),
    fyo.pesa(25800).sub(book).round(0),
    `the gain follows: 25,800 − book ${book}`
  );
  const reloaded = await loadProjected(fyo, JE, je.name!);
  t.deepEqual(rowsOf(reloaded), rowsOf(je), 'and stays on re-projection');
});

test('an old draft with one rate-less line: recovered exactly from the stored rows', async (t) => {
  const je = await draft('2026-05-21', [
    { account: ADMIN, debit: fyo.pesa(51000) },
    { account: USD, foreignCredit: 2, credit: fyo.pesa(51000) },
  ]);
  const before = rowsOf(je);
  const hash = postingContentHash(je);
  await asSavedBefore(je.name!);
  t.equal(
    (await storedLines(je.name!)).filter((r) => Number(r.transactionAmount))
      .length,
    0,
    'stored as the old code left it: the line holds the book amount, no transaction amount'
  );

  const projected = await loadProjected(fyo, JE, je.name!);
  t.deepEqual(rowsOf(projected), before, 'projected: the same rows, 515 kept');
  t.equal(
    (
      (projected.accounts as Doc[]).find((r) => r.account === USD)!
        .transactionAmount as Money
    ).round(0),
    '51000',
    'the transaction amount is the one that balances the entry'
  );
  t.equal(postingContentHash(projected), hash, 'the same hash as when drafted');
  const { requested } = await requestApproveSubmit(je.name!);
  t.equal(requested.contentHash, hash);
  t.deepEqual(
    await ledger(je.name!),
    before,
    'posted balanced, with the 515 line'
  );
});

test('an old draft with two rate-less lines: refused, left as stored, never posted', async (t) => {
  const je = await draft('2026-05-22', [
    { account: ADMIN, debit: fyo.pesa(52000) },
    { account: USD, foreignCredit: 1, credit: fyo.pesa(25700) },
    { account: USD, foreignCredit: 1, credit: fyo.pesa(26300) },
  ]);
  const before = rowsOf(je);
  await asSavedBefore(je.name!);
  const stored = await storedLines(je.name!);

  const projected = await loadProjected(fyo, JE, je.name!);
  t.deepEqual(
    rowsOf(projected),
    before,
    'projected: the stored rows, the generated line not dropped'
  );
  const content = postingContent(projected).accounts as Row[];
  const net = content.reduce(
    (a, r) => a.add(r.debit as string).sub(r.credit as string),
    fyo.pesa(0)
  );
  t.ok(net.isZero(), 'so the projected content balances');

  const message = await refusedWith(t, () => projected.sync(), 'save');
  t.ok(
    message.includes('row 2 (') &&
      message.includes('row 3 (') &&
      message.includes('exchangeRate'),
    `names both lines and says to re-draft with exchangeRate: ${message}`
  );
  const fresh = await fyo.doc.getDoc(JE, je.name!, { skipDocumentCache: true });
  await refusedWith(t, () => fresh.submit(), 'submit');
  t.deepEqual(
    await storedLines(je.name!),
    stored,
    'the stored draft is unchanged'
  );
  t.deepEqual(await ledger(je.name!), [], 'nothing posted');
  const [row] = (await fyo.db.getAllRaw(JE, {
    fields: ['submitted'],
    filters: { name: je.name! },
  })) as Row[];
  t.notOk(row.submitted, 'still a draft in the database');
});

test('an old draft whose stored rows do not balance: refused, never posted', async (t) => {
  const je = await draft('2026-05-23', [
    { account: ADMIN, debit: fyo.pesa(25900) },
    { account: USD, foreignCredit: 1, credit: fyo.pesa(25900) },
  ]);
  await asSavedBefore(je.name!);
  const gen = (je.accounts as Doc[]).find((r) => r.isExchangeDifference)!;
  await fyo.db.update(ModelNameEnum.JournalEntryAccount, {
    name: gen.name!,
    credit: fyo.pesa(1),
  } as DocValueMap);
  const fresh = await fyo.doc.getDoc(JE, je.name!, { skipDocumentCache: true });
  try {
    await fresh.submit();
    t.fail('submit: not refused');
  } catch (error) {
    // The entry's own balance check comes first; either refusal will do.
    t.pass(`submit refused: ${(error as Error).message}`);
  }
  t.deepEqual(await ledger(je.name!), [], 'nothing posted');
});

test('the ledger balances', async (t) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: { reverted: false },
  })) as Row[];
  const net = rows.reduce(
    (a, r) => a.add(r.debit as string).sub(r.credit as string),
    fyo.pesa(0)
  );
  t.ok(net.isZero(), `debits = credits over ${rows.length} rows`);
});

test('cleanup', async () => {
  await fyo.close();
});
