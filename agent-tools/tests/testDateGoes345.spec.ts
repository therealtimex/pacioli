/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 345: a journal entry on an account in another currency can't be
 * entered again on its date when the account has entries of a later day. The
 * cancel's request, get_approval and the approver's page say so; nothing is
 * refused for it, and nothing signed changes. Made-up books in VND.
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval, documentHash } from '../approvals';
import { handleApprovalsRequest } from '../approverHttp';
import { withDateGoes } from '../dateGoes';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

type Any = any;

const TOKEN = 'test-approver-token-dategoes345-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'VND' });

const JE = 'JournalEntry';
let seq = 0;
const run = async (tool: string, input: Any = {}): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `dategoes345-key-${++seq}`,
      agentId: 'books-agent',
      reason: 'made-up company',
      ...input,
    })
  ).result;
const read = async (id: string): Promise<Any> =>
  (await invokeAgentTool(fyo, 'get_approval', { id })).result;
const http = async (request: Any): Promise<Any> =>
  (
    (await handleApprovalsRequest(
      {
        headers: { authorization: `Bearer ${TOKEN}` },
        query: {},
        ...request,
      },
      { getFyo: () => fyo }
    )) as Any
  ).payload.approval;
const page = (id: string) => http({ method: 'GET', id });

const cost = () => accountName('64227');
let codes = 0;
const newAccount = async (currency: string) =>
  (
    await createSubAccount(fyo, {
      code: `1121-${80 + ++codes}`,
      parent: '1121',
      name: `made-up ${codes}`,
      currency,
    })
  ).name;

const ask = async (name: string, action: string) =>
  (await run('request_approval', { schemaName: JE, name, action })).approval;
const decide = (id: string, decision = 'approve') =>
  decideApproval(
    fyo,
    id,
    {
      decision: decision as 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
const draft = async (date: string, lines: Any[]): Promise<string> =>
  (
    await run('create_draft_journal_entry', {
      date,
      entryType: 'Journal Entry',
      userRemark: 'made up',
      lines,
    })
  ).name;
const post = async (date: string, lines: Any[]) => {
  const name = await draft(date, lines);
  await decide((await ask(name, 'submit')).id);
  await run('submit_document', { schemaName: JE, name });
  return name;
};
const into = (account: string, n: number, rate: number) => [
  { account, foreignDebit: String(n), exchangeRate: String(rate) },
  { account: cost(), credit: String(n * rate) },
];
const outOf = (account: string, n: number, rate: number) => [
  { account, foreignCredit: String(n), exchangeRate: String(rate) },
  { account: cost(), debit: String(n * rate) },
];
const cannot = (first: string, latest: string) =>
  `${first} Once it is cancelled, it can't be entered again on its date, ` +
  `only on ${latest} or later. `;
const words = (first: string, latest: string) =>
  cannot(first, latest) +
  "Most mistakes don't need a cancel: draft an entry that moves the amount " +
  'to the right account, that corrects the cost and the exchange gain of ' +
  'money paid out at a wrong rate, or that enters the difference of an ' +
  `amount on or after ${latest}. If they choose a new entry, the cancel must ` +
  'not be approved after it is posted. Tell the Human this before they ' +
  'decide. If a return or report with these figures is filed, they ask their ' +
  'accountant first.';
const fresh = async (name: string): Promise<Any> =>
  fyo.doc.getDoc(JE, name, { skipDocumentCache: true });

test('set-up', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.end();
});

test('told at the request, in get_approval and on the page', async (t) => {
  const usd = await newAccount('USD');
  await post('2026-07-01', into(usd, 100, 25000));
  const name = await post('2026-07-05', outOf(usd, 10, 26000));
  await post('2026-07-10', into(usd, 100, 27000));
  await post('2026-07-12', outOf(usd, 50, 26500));

  const hash = documentHash(await fresh(name));
  const asked = await ask(name, 'cancel');
  const said = {
    entry: name,
    date: '2026-07-05',
    accounts: [{ account: usd, latest: '2026-07-12' }],
    replacement: null,
    note: words(
      `${name} is dated 2026-07-05. ${usd} has entries up to 2026-07-12.`,
      '2026-07-12'
    ),
  };
  t.deepEqual(asked.dateGoes, said, 'the request');
  t.deepEqual((await read(asked.id)).dateGoes, said, 'get_approval');
  const shown = await page(asked.id);
  t.deepEqual(shown.dateGoes, said, 'the page');
  t.notOk(JSON.stringify(shown.snapshot).includes('dateGoes'), 'not signed');
  t.equal(documentHash(await fresh(name)), hash, 'nothing changed');

  const decided = await http({
    method: 'POST',
    id: asked.id,
    action: 'decide',
    body: {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'ok',
    },
  });
  t.equal(decided.status, 'approved', 'told, not refused');
  t.deepEqual(decided.dateGoes, said, 'the decision’s answer');
  await run('cancel_document', { schemaName: JE, name });
  t.ok((await fresh(name)).cancelled, 'cancelled');
  t.notOk((await read(asked.id)).dateGoes, 'nothing once it is cancelled');

  // What the note says is so: the same check refuses the entry.
  const again = await draft('2026-07-05', outOf(usd, 10, 26000)).then(
    () => 'drafted',
    (e: Any) => e.details?.fxCode
  );
  t.equal(again, 'FOREIGN_LINE_BACKDATED', 'its date is refused');
  t.end();
});

test('nothing when it can be entered again', async (t) => {
  const usd = await newAccount('USD');
  await post('2026-07-01', into(usd, 100, 25000));
  const same = await post('2026-07-05', outOf(usd, 10, 26000));
  await post('2026-07-05', into(usd, 100, 27000));
  t.notOk((await ask(same, 'cancel')).dateGoes, 'a later entry, the same day');

  const vnd = await post('2026-06-01', [
    { account: accountName('1111'), debit: '1000' },
    { account: cost(), credit: '1000' },
  ]);
  t.notOk((await ask(vnd, 'cancel')).dateGoes, 'no other currency');

  await post('2026-07-09', into(usd, 10, 27000));
  const of = (action: string) =>
    withDateGoes(fyo, { schemaName: JE, name: same, action });
  t.ok((await of('cancel')).dateGoes, 'a later day: told');
  t.notOk((await of('submit')).dateGoes, 'a request to post: not');
  t.end();
});

test('nothing on a cancel that was rejected', async (t) => {
  const usd = await newAccount('USD');
  const name = await post('2026-07-01', into(usd, 100, 25000));
  await post('2026-07-05', into(usd, 100, 26000));
  const asked = await ask(name, 'cancel');
  t.ok(asked.dateGoes, 'told while it waits');
  await decide(asked.id, 'reject');
  t.notOk((await read(asked.id)).dateGoes, 'then not');
  t.end();
});

test('a later entry that was cancelled doesn’t count', async (t) => {
  const usd = await newAccount('USD');
  const name = await post('2026-07-01', into(usd, 100, 25000));
  const later = await post('2026-07-05', into(usd, 100, 26000));
  await decide((await ask(later, 'cancel')).id);
  await run('cancel_document', { schemaName: JE, name: later });
  t.notOk((await ask(name, 'cancel')).dateGoes);
  t.end();
});

test('an entry in the books’ currency only', async (t) => {
  const usd = await newAccount('USD');
  const name = await post('2026-07-01', into(usd, 100, 25000));
  const adjusted = await post('2026-07-31', [
    { account: usd, fxAdjustment: true, debit: '100000' },
    { account: cost(), credit: '100000' },
  ]);
  t.deepEqual(
    (await ask(name, 'cancel')).dateGoes?.accounts,
    [{ account: usd, latest: '2026-07-31' }],
    'counts as a later one, as in a revaluation'
  );
  await post('2026-08-01', into(usd, 1, 26000));
  t.notOk((await ask(adjusted, 'cancel')).dateGoes, 'has no note of its own');
  t.end();
});

test('with a replacement linked to the cancel', async (t) => {
  const usd = await newAccount('USD');
  const name = await post('2026-07-01', into(usd, 100, 25000));
  await post('2026-07-05', into(usd, 100, 26000));
  const again = await draft('2026-07-05', into(usd, 100, 25000));
  const asked = (
    await run('request_approval', {
      schemaName: JE,
      name,
      action: 'cancel',
      replacement: { schemaName: JE, name: again },
    })
  ).approval;
  const said = (await read(asked.id)).dateGoes;
  t.deepEqual(asked.dateGoes, said, 'the request and get_approval');
  t.equal(said.replacement, again, 'named');
  t.equal(
    said.note,
    cannot(
      `${name} is dated 2026-07-01. ${usd} has entries up to 2026-07-05.`,
      '2026-07-05'
    ) +
      `${again} is to replace it: only one of the two may stay in the books, ` +
      `or the amount counts twice. If the Human keeps ${name}, don't post ` +
      `${again}, or ask to cancel it if it is posted. Tell the Human this ` +
      'before they decide. If a return or report with these figures is ' +
      'filed, they ask their accountant first.',
    'no advice to post a new entry and keep this one'
  );

  await decide((await ask(again, 'submit')).id);
  await run('submit_document', { schemaName: JE, name: again });
  t.equal((await page(asked.id)).dateGoes.replacement, again, 'posted too');
  await decide((await ask(again, 'cancel')).id);
  await run('cancel_document', { schemaName: JE, name: again });
  const gone = (await page(asked.id)).dateGoes;
  t.equal(gone.replacement, null, 'not once it is cancelled');
  t.ok(gone.note.includes('draft an entry'), 'then a new entry is advised');
  t.end();
});

test('a replacement drafted before the later entries', async (t) => {
  const usd = await newAccount('USD');
  const name = await post('2026-07-01', into(usd, 100, 25000));
  const early = await draft('2026-07-02', into(usd, 100, 25000));
  await post('2026-07-05', into(usd, 100, 26000));
  const cancel = async (replacement: string) =>
    (
      await run('request_approval', {
        schemaName: JE,
        name,
        action: 'cancel',
        replacement: { schemaName: JE, name: replacement },
      })
    ).approval.dateGoes.note as string;
  const sentence =
    "is a draft with a date before later entries too, so it can't be posted: " +
    'discard it and draft it again.';
  t.ok((await cancel(early)).includes(`${early} ${sentence}`), 'told');
  const late = await draft('2026-07-05', into(usd, 100, 25000));
  t.notOk((await cancel(late)).includes(sentence), 'not when it can post');
  await decide((await ask(late, 'submit')).id);
  await run('submit_document', { schemaName: JE, name: late });
  await post('2026-07-09', into(usd, 1, 26000));
  t.notOk((await cancel(late)).includes(sentence), 'nor once it is posted');

  // Its only later entry is the one to cancel, which goes; then another one
  // stays, before the entry to cancel or on its day.
  for (const other of [null, '2026-07-14', '2026-07-15']) {
    const gbp = await newAccount('GBP');
    const eur = await newAccount('EUR');
    await post('2026-07-01', into(gbp, 100, 30000));
    const linked = await draft('2026-07-12', into(eur, 1, 26000));
    if (other) {
      await post(other, into(eur, 2, 26000));
    }
    const both = await post('2026-07-15', [
      { account: gbp, foreignCredit: '1', exchangeRate: '30000' },
      { account: eur, foreignDebit: '1', exchangeRate: '30000' },
    ]);
    await post('2026-07-18', into(gbp, 1, 30000));
    const { approval } = await run('request_approval', {
      schemaName: JE,
      name: both,
      action: 'cancel',
      replacement: { schemaName: JE, name: linked },
    });
    t.equal(
      approval.dateGoes.note.includes(sentence),
      !!other,
      other ? `another entry of ${other} stays: told` : 'its account is free'
    );
    await decide(approval.id);
    await run('cancel_document', { schemaName: JE, name: both });
    const posts = await ask(linked, 'submit').then(
      () => true,
      () => false
    );
    t.equal(posts, !other, 'and so it is once the entry is cancelled');
  }
  t.end();
});

test('two accounts in another currency', async (t) => {
  const usd = await newAccount('USD');
  const eur = await newAccount('EUR');
  await post('2026-07-01', into(usd, 100, 25000));
  const both = await post('2026-07-10', [
    { account: usd, foreignCredit: '20', exchangeRate: '26000' },
    { account: eur, foreignDebit: '18', exchangeRate: '28000' },
    { account: cost(), debit: '16000' },
  ]);
  await post('2026-07-15', outOf(eur, 5, 28500));
  t.deepEqual(
    (await ask(both, 'cancel')).dateGoes?.accounts,
    [{ account: eur, latest: '2026-07-15' }],
    'only the one with a later entry is named'
  );
  await post('2026-07-12', outOf(usd, 5, 26000));
  const open = await ask(both, 'cancel');
  t.equal(
    open.dateGoes?.note,
    words(
      `${both} is dated 2026-07-10. ${usd} has entries up to ` +
        `2026-07-12, and ${eur} has entries up to 2026-07-15.`,
      '2026-07-15'
    ),
    'both are, and the difference goes after the later day'
  );
  const no = await draft('2026-07-10', [
    { account: usd, foreignCredit: '1', exchangeRate: '26000' },
    { account: eur, foreignDebit: '1', exchangeRate: '26000' },
  ]).then(
    () => 'drafted',
    (e: Error) => e.message
  );
  t.ok(
    no.includes(`${usd} has entries up to 2026-07-12`) && !no.includes(eur),
    `the refusal names the entry’s first account: ${no}`
  );
  t.end();
});

closeTestFyo(fyo, __filename);
