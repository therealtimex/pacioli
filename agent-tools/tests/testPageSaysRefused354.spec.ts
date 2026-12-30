/**
 * Issue 354: a request's page says beforehand that its entry in another
 * currency can't post now, and why, in posting's words. Display only: what
 * the decision, posting and a discard answer stays as it was. Made-up books
 * in VND.
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import {
  approvalContent,
  decideApproval,
  describeApproval,
  getApproval,
} from '../approvals';
import { shownStatusOf } from '../approverHttp';
import { staleCause } from '../staleCause';
import { contentHashOf } from 'models/posting/postingContent';
import { decideBatch, describeBatch, getBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
type Any = any;

const TOKEN = 'test-approver-token-says354-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'VND' });

let seq = 0;
const run = async (tool: string, input: Any = {}): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `says354-key-${++seq}`,
      agentId: 'books-agent',
      reason: 'made-up company',
      ...input,
    })
  ).result;

const cost = () => accountName('64227');
let codes = 0;
const newAccount = async (currency: string, parent = '1121') =>
  (
    await createSubAccount(fyo, {
      code: `${parent}-${80 + ++codes}`,
      parent,
      name: `made-up ${codes}`,
      currency,
    })
  ).name;

const DAY = '2026-07-10';
const draft = async (lines: Any[], date = DAY): Promise<string> =>
  (
    await run('create_draft_journal_entry', {
      date,
      entryType: 'Journal Entry',
      userRemark: 'made up',
      lines,
    })
  ).name;
const ask = async (name: string, action = 'submit'): Promise<string> =>
  (
    await run('request_approval', {
      schemaName: 'JournalEntry',
      name,
      action,
    })
  ).approval.id;
const approve = (id: string) =>
  decideApproval(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
const submit = (name: string) =>
  run('submit_document', { schemaName: 'JournalEntry', name });
const post = async (lines: Any[], date = DAY) => {
  const name = await draft(lines, date);
  await approve(await ask(name));
  await submit(name);
  return name;
};

/** Debit less credit per account, in whole VND, of an entry's ledger rows. */
const ledger = async (name: string) => {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['account', 'debit', 'credit'],
    filters: { referenceName: name },
  })) as Any[];
  return Object.fromEntries(
    rows.map((r) => [r.account, Number(r.debit) - Number(r.credit)])
  );
};
const refusal = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return 'not refused';
  } catch (e) {
    const err = e as Any;
    return `${err.details?.fxCode ?? err.details?.reason ?? err.code}: ${
      err.message
    }`;
  }
};
const entries = async () =>
  (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, { fields: ['name'] }))
    .length;

const into = (account: string, n: string, rate: string) => [
  { account, foreignDebit: n, exchangeRate: rate },
  { account: cost(), credit: String(Number(n) * Number(rate)) },
];
const outOf = (account: string, n: string, vnd: string) => [
  { account, foreignCredit: n, credit: vnd },
  { account: cost(), debit: vnd },
];
const words = (account: string, takes: string, holds: string) =>
  `${account}: the line is for ${takes}, more than the account's balance of ` +
  `${holds} in the posted entries. If an earlier entry is missing or still a ` +
  'draft, post it first. Otherwise give exchangeRate, the rate of the whole ' +
  'line.';

test('set-up', (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  t.end();
});

const approvalPage = async (id: string) =>
  (await describeApproval(fyo, (await getApproval(fyo, id)) as Any)) as Any;
const batchPage = async (id: string) =>
  (await describeBatch(fyo, (await getBatch(fyo, id)) as Any, {
    checkCurrent: true,
  })) as Any;
const askBatch = async (names: string[]) =>
  (
    await run('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    })
  ).batch.id as string;
const approveBatch = (id: string) =>
  decideBatch(
    fyo,
    id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    TOKEN
  );
const says = (view: Any) =>
  (view.cantPost ?? []).map((c: Any) => [c.name, c.code, c.message]);

test('354: an entry another one overtook says so before anyone decides', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const approved = await draft(outOf(usd, '60', '1560000'));
  const waiting = await draft(outOf(usd, '50', '1300000'));
  const a1 = await ask(approved);
  const a2 = await ask(waiting);
  await approve(a1);
  t.same(says(await approvalPage(a1)), [], 'while the money is there: nothing');
  t.same(says(await approvalPage(a2)), [], 'nor for the one that waits');
  await post(outOf(usd, '80', '2080000'));

  const first = await approvalPage(a1);
  t.same(
    says(first),
    [
      [
        approved,
        'EXCHANGE_RATE_REQUIRED',
        words(usd, '60.00 USD', '20.00 USD'),
      ],
    ],
    'approved: the reason, with its code'
  );
  t.same(
    first.cantPost[0].facts,
    {
      why: 'moreThanBalance',
      account: usd,
      currency: 'USD',
      amount: '60.00',
      available: '20.00',
    },
    'and what it says, for the page’s own words'
  );
  t.equal(first.effectiveStatus, 'approved', 'its state stays');
  const second = await approvalPage(a2);
  t.same(
    says(second),
    [[waiting, 'EXCHANGE_RATE_REQUIRED', words(usd, '50.00 USD', '20.00 USD')]],
    'waiting: the same'
  );
  t.equal(second.effectiveStatus, 'pending', 'it still waits');
  for (const [what, refused] of [
    ['posting', await refusal(() => submit(approved))],
    ['approving', await refusal(() => approve(a2))],
  ])
    t.ok(/more than the account's balance of 20\.00 USD/.test(refused), what);
  t.end();
});

test('354: money that comes back at the same rate', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const name = await draft(outOf(usd, '60', '1560000'));
  const id = await ask(name);
  await post(outOf(usd, '80', '2000000'));
  t.equal(says(await approvalPage(id)).length, 1, 'gone: it says so');
  await post(into(usd, '80', '25000'));
  t.same(says(await approvalPage(id)), [], 'back: nothing any more');
  await approve(id);
  await submit(name);
  t.equal((await ledger(name))[usd], -1500000, 'approved and posted as asked');
  t.same(says(await approvalPage(id)), [], 'posted: nothing');
  t.end();
});

test('354: an entry dated before one posted since', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const name = await draft(outOf(usd, '10', '260000'), '2026-07-12');
  const id = await ask(name);
  const later = await post(outOf(usd, '10', '260000'), '2026-07-20');
  const page = await approvalPage(id);
  const [row] = says(page);
  t.equal(row?.[1], 'FOREIGN_LINE_BACKDATED', 'its own reason');
  t.same(page.cantPost[0].facts, {
    why: 'laterEntries',
    account: usd,
    currency: 'USD',
    date: '2026-07-12',
    latest: '2026-07-20',
    entries: [{ name: later, date: '2026-07-20' }],
  });
  t.ok(
    (await refusal(() => approve(id))).includes(row?.[2]),
    'approving says the same'
  );
  t.end();
});

test('354: an entry whose exchange difference has no account any more', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const settings = await fyo.doc.getDoc('AccountingSettings');
  for (const [field, vnd, why] of [
    ['exchangeGainAccount', '260000', 'noGainAccount'],
    ['exchangeLossAccount', '240000', 'noLossAccount'],
  ]) {
    const was = settings.get(field) as string;
    const id = await ask(await draft(outOf(usd, '10', vnd)));
    t.same(says(await approvalPage(id)), []);
    await settings.setAndSync(field, null);
    const [c] = (await approvalPage(id)).cantPost ?? [];
    await settings.setAndSync(field, was);
    t.same([c?.code, c?.facts], ['EXCHANGE_ACCOUNT_MISSING', { why }]);
    t.same(says(await approvalPage(id)), [], 'set again: nothing');
  }
  t.end();
});

test('354: in a batch, each entry after its earlier drafts', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const both = [
    await draft(outOf(usd, '80', '2080000')),
    await draft(outOf(usd, '60', '1560000')),
  ];
  const together = await askBatch(both);
  t.same(
    says(await batchPage(together)),
    [[both[1], 'EXCHANGE_RATE_REQUIRED', words(usd, '60.00 USD', '20.00 USD')]],
    'the second takes what the first left'
  );
  t.ok(
    (await refusal(() => approveBatch(together))).includes(
      words(usd, '60.00 USD', '20.00 USD')
    ),
    'and approving says the same'
  );

  const four = await newAccount('USD');
  await post(into(four, '20', '25000'));
  const names = [
    await draft(outOf(four, '15', '390000')),
    await draft(outOf(four, '10', '260000')),
    await draft(outOf(four, '4', '104000')),
    await draft(outOf(four, '3', '78000')),
  ];
  const mixed = await askBatch(names);
  t.same(
    says(await batchPage(mixed)),
    [
      [
        names[1],
        'EXCHANGE_RATE_REQUIRED',
        words(four, '10.00 USD', '5.00 USD'),
      ],
      [names[3], 'EXCHANGE_RATE_REQUIRED', words(four, '3.00 USD', '1.00 USD')],
    ],
    'after a refused one: what the others left, not what it would take'
  );

  const other = await newAccount('USD');
  const pair = [
    await draft(into(other, '50', '25000')),
    await draft(outOf(other, '40', '1040000')),
  ].map(String);
  const fed = await askBatch(pair);
  t.same(says(await batchPage(fed)), [], 'fed by an earlier draft: nothing');
  await approveBatch(fed);
  t.same(says(await batchPage(fed)), [], 'approved: nothing');
  await run('submit_batch', { batchId: fed });
  t.equal((await ledger(pair[1]))[other], -1000000, 'and it posts');
  t.end();
});

test('354: an approved batch, overtaken', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const names = [
    await draft(outOf(usd, '30', '780000')),
    await draft(outOf(usd, '60', '1560000')),
  ];
  const id = await askBatch(names);
  await approveBatch(id);
  await post(outOf(usd, '80', '2000000'));
  t.same(
    says(await batchPage(id)),
    [
      [
        names[0],
        'EXCHANGE_RATE_REQUIRED',
        words(usd, '30.00 USD', '20.00 USD'),
      ],
      [
        names[1],
        'EXCHANGE_RATE_REQUIRED',
        words(usd, '60.00 USD', '20.00 USD'),
      ],
    ],
    'each against what is there: a refused one posts nothing'
  );
  t.same(
    (await batchPage(id)).cantPost.map((c: Any) => c.facts?.amount),
    ['30.00', '60.00'],
    'with what each says'
  );
  const quick = (await describeBatch(fyo, (await getBatch(fyo, id)) as Any, {
    checkCurrent: 'quick',
    checkDisabled: true,
  })) as Any;
  t.same(says(quick).length, 2, 'the page asks quickly, and says it too');
  t.end();
});

const stale = (view: Any) => [view.effectiveStatus, view.staleCause ?? null];

test('354: another entry moved the rate of a line without one', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const approved = await draft(outOf(usd, '60', '1560000'));
  const waiting = await draft(outOf(usd, '50', '1300000'));
  const a1 = await ask(approved);
  const a2 = await ask(waiting);
  await approve(a1);
  await post(into(usd, '100', '26000'));
  t.same(
    stale(await approvalPage(a1)),
    ['stale', 'ACCOUNT_RATE_MOVED'],
    'approved: the page names the rate'
  );
  t.same(
    stale(await approvalPage(a2)),
    ['stale', 'ACCOUNT_RATE_MOVED'],
    'waiting: too'
  );
  const said = await refusal(() => submit(approved));
  t.ok(
    /^APPROVAL_STALE: .*Nobody edited the document\. A line without exchangeRate goes at its account's rate/.test(
      said
    ) && !said.includes('Tax template'),
    'posting is refused as before, and names the rate'
  );
  const again = await ask(approved);
  await approve(again);
  await submit(approved);
  t.equal(
    (await ledger(approved))[usd],
    -1530000,
    'asked again: at the new one'
  );
  t.end();
});

test('407: a batch whose rates moved: both named, and it goes on', async (t) => {
  const names: string[] = [];
  const accounts = [await newAccount('USD'), await newAccount('USD')];
  for (const usd of accounts) {
    await post(into(usd, '100', '25000'));
    names.push(await draft(outOf(usd, '60', '1560000')));
  }
  const batchId = await askBatch(names);
  await approveBatch(batchId);
  for (const usd of accounts) await post(into(usd, '100', '26000'));
  const go = () => run('submit_batch', { batchId });
  const said = async () =>
    ((await go()).stoppedAt?.outdated ?? []).map((d: Any) => [
      d.name,
      d.staleCause,
    ]);
  const [a, b] = names.map((name) => [name, 'ACCOUNT_RATE_MOVED']);
  t.same(await said(), [a, b], 'both, with the cause');
  await approve(await ask(names[1]));
  t.same(await said(), [a], 'not the one with its own approval');
  await approve(await ask(names[0]));
  const { complete, stoppedAt } = await go();
  t.same([complete, stoppedAt], [true, null], 'and the batch ends');
  t.end();
});

test('354: another gain or loss account in the settings is no rate that moved', async (t) => {
  const settings = await fyo.doc.getDoc('AccountingSettings');
  for (const [field, dong, other] of [
    ['exchangeGainAccount', 26000, '711'],
    ['exchangeLossAccount', 24000, '811'],
  ] as const) {
    const usd = await newAccount('USD');
    await post(into(usd, '100', '25000'));
    const entry = (n: number) => draft(outOf(usd, String(n), String(n * dong)));
    const approved = await entry(10);
    const a = await ask(approved);
    await approve(a);
    const waiting = await ask(await entry(10));
    const batch = await askBatch([await entry(5)]);
    const seen = async () => [
      stale(await approvalPage(a)),
      stale(await approvalPage(waiting)),
      ((await batchPage(batch)).staleCauses ?? []).map((c: Any) => c.cause),
    ];
    const was = settings.get(field) as string;
    t.notEqual(was, accountName(other), `${field}: another one`);
    await settings.setAndSync(field, accountName(other));
    t.same(
      await seen(),
      [['stale', null], ['stale', null], []],
      `${field}: out of date, and no cause is named`
    );
    const said = await refusal(() => submit(approved));
    t.ok(
      /^APPROVAL_STALE: .*the draft was edited, or master data/.test(said),
      `${field}: the refusal as before`
    );
    await post(into(usd, '100', '27000'));
    const moved = 'ACCOUNT_RATE_MOVED';
    t.same(
      await seen(),
      [['stale', moved], ['stale', moved], [moved]],
      `${field}: and the rate moved too`
    );
    await settings.setAndSync(field, was);
  }
  t.end();
});

test('354: an entry somebody edited is no rate that moved', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const name = await draft(outOf(usd, '60', '1560000'));
  const id = await ask(name);
  await post(into(usd, '100', '26000'));
  const doc = await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name);
  await doc.setAndSync('userRemark', 'edited since');
  t.same(stale(await approvalPage(id)), ['stale', null], 'no cause is named');
  t.ok(
    /the draft was edited, or master data/.test(
      await refusal(() => submit(name))
    ) || /still pending/.test(await refusal(() => submit(name))),
    'the refusal as before'
  );
  t.end();
});

test('354: an amount somebody changed is no rate that moved', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const name = await draft(outOf(usd, '60', '1560000'));
  const id = await ask(name);
  const signed = (await getApproval(fyo, id)) as Any;
  await new Promise((r) => setTimeout(r, 5));
  const doc = (await fyo.doc.getDoc(ModelNameEnum.JournalEntry, name)) as Any;
  const line = doc.accounts.find((l: Any) => l.account === usd);
  const other = doc.accounts.find((l: Any) => l.account === cost());
  await line.set({
    credit: fyo.pesa(1570000),
    transactionAmount: fyo.pesa(1570000),
  });
  await other.set('debit', fyo.pesa(1570000));
  await doc.sync();
  const view = await approvalPage(id);
  t.same(stale(view), ['stale', null], 'the page names no rate');

  const content = signed.snapshot;
  const moved = {
    ...content,
    accounts: content.accounts.map((l: Any) =>
      l.account === usd ? { ...l, credit: '1.00' } : l
    ),
  };
  t.equal(staleCause(signed, moved, true), 'ACCOUNT_RATE_MOVED', 'the rate');
  t.equal(staleCause(signed, moved, false), null, 'saved since: not told');
  t.equal(
    staleCause(signed, { ...moved, userRemark: 'another' }, true),
    null,
    'something else differs too: not told'
  );
  t.end();
});

test('354: the list has the badge of the page', (t) => {
  const row = { status: 'approved', effectiveStatus: 'stale', current: false };
  t.same(
    [
      undefined,
      'ASKED_BEFORE_NUMBERS',
      'NUMBERS_NOT_COVERED',
      'ACCOUNT_RATE_MOVED',
    ].map((cause) => shownStatusOf({ ...row, staleCause: cause })),
    ['stale', 'out-of-date', 'stale', 'out-of-date'],
    'out of date only when nobody edited it'
  );
  t.end();
});

test('354: a batch whose entry goes at another rate now', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const names = [
    await draft(outOf(usd, '60', '1560000')),
    await draft([
      { account: cost(), debit: '1000' },
      { account: accountName('1111'), credit: '1000' },
    ]),
  ];
  const id = await askBatch(names);
  await approveBatch(id);
  t.notOk(
    'staleCauses' in (await batchPage(id)),
    'nothing moved: nothing said'
  );
  await post(into(usd, '100', '26000'));
  t.same(
    (await batchPage(id)).staleCauses,
    [
      {
        schemaName: 'JournalEntry',
        name: names[0],
        cause: 'ACCOUNT_RATE_MOVED',
      },
    ],
    'the page names it'
  );
  const said = await refusal(() => submit(names[0]));
  t.ok(
    said.startsWith('APPROVAL_STALE') &&
      said.includes("goes at its account's rate") &&
      !said.includes('Likely cause'),
    'so does the refusal, without a guess'
  );
  t.end();
});

/** What a request stored before v0.4.49 holds: no series, no number. */
const beforeNumbers = async (table: string, id: string) => {
  const [row] = (await fyo.db.getAllRaw(table, {
    fields: ['name', 'snapshot'],
    filters: { name: id },
  })) as Any[];
  const snapshot = JSON.parse(row.snapshot);
  const inner = snapshot.document ?? snapshot;
  delete inner.invoiceSeries;
  delete inner.invoiceNumber;
  return { snapshot, contentHash: contentHashOf(snapshot) };
};

test('354: asked for before approvals covered the number', async (t) => {
  await run('create_party', { name: 'Seller 354', role: 'Supplier' });
  await run('create_item', {
    name: 'Service 354',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: cost(),
    tax: null,
  });
  const bill = async () =>
    (
      await run('create_draft_purchase_invoice', {
        party: 'Seller 354',
        date: DAY,
        items: [
          { item: 'Service 354', quantity: 1, rate: '300000', tax: null },
        ],
      })
    ).name as string;
  const number = async (name: string, invoiceNumber: string) =>
    await (
      await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, name)
    ).setAndSync({ invoiceSeries: '1C26TAA', invoiceNumber });
  const askFor = async (name: string) =>
    (
      await run('request_approval', {
        schemaName: 'PurchaseInvoice',
        name,
      })
    ).approval.id as string;

  const old = await bill();
  await number(old, '354');
  const id = await askFor(old);
  const doc = await fyo.doc.getDoc(ModelNameEnum.PurchaseInvoice, old);
  const now = approvalContent(doc, 'submit');
  const then = await beforeNumbers('AgentApproval', id);
  t.equal(
    staleCause(then, now, true),
    'ASKED_BEFORE_NUMBERS',
    'its rows as at the request: the update'
  );
  t.equal(
    staleCause(then, now, false),
    'NUMBERS_NOT_COVERED',
    'saved since: either of the two'
  );
  const more = { ...then.snapshot, party: 'Somebody else' };
  t.equal(
    staleCause({ snapshot: more, contentHash: contentHashOf(more) }, now, true),
    null,
    'more than the number differs: none'
  );
  const cancel = approvalContent(doc, 'cancel') as Any;
  const wrapped = { ...cancel, document: then.snapshot };
  t.equal(
    staleCause(
      { snapshot: wrapped, contentHash: contentHashOf(wrapped) },
      cancel,
      true
    ),
    'ASKED_BEFORE_NUMBERS',
    'a request to cancel: too'
  );

  const later = await bill();
  const other = await askFor(later);
  t.same(stale(await approvalPage(other)), ['pending', null], 'covered');
  await new Promise((r) => setTimeout(r, 5));
  await number(later, '355');
  t.same(
    stale(await approvalPage(other)),
    ['stale', 'NUMBERS_NOT_COVERED'],
    'entered after the request: not blamed on the update'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
