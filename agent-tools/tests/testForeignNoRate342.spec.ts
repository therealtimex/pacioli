/**
 * Issue 342: a line without a rate that takes more than its account holds is
 * refused, and so is anything else the entry's lines can't be set for. The
 * refusal was thrown in a formula, whose errors are dropped, so the entry was
 * posted as given. Made-up books in VND.
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
type Any = any;

const TOKEN = 'test-approver-token-norate342-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'VND' });

let seq = 0;
const run = async (tool: string, input: Any = {}): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `norate342-key-${++seq}`,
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

test('more than the account holds, without a rate: refused at the draft', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const before = await entries();
  t.equal(
    await refusal(() => draft(outOf(usd, '150', '3900000'))),
    `EXCHANGE_RATE_REQUIRED: ${words(usd, '150.00 USD', '100.00 USD')}`,
    'says what the line takes and what is there'
  );
  t.equal(await entries(), before, 'no draft is kept');

  const all = await post(outOf(usd, '100', '2600000'));
  t.equal((await ledger(all))[usd], -2500000, 'exactly what it holds: posts');
  t.end();
});

test('with a rate it posts, with the exchange gain', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const name = await post([
    { account: usd, foreignCredit: '150', exchangeRate: '26000' },
    { account: cost(), debit: '3900000' },
  ]);
  const rows = await ledger(name);
  t.equal(rows[usd], -3800000, '100 at the book rate, 50 at the rate given');
  t.equal(
    Object.values(rows).reduce((a, b) => Number(a) + Number(b), 0),
    0,
    'balanced by the gain'
  );
  t.end();
});

test('two lines of one entry that take more together', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  t.ok(
    (
      await refusal(() =>
        draft([
          { account: usd, foreignCredit: '60', credit: '1560000' },
          { account: usd, foreignCredit: '60', credit: '1560000' },
          { account: cost(), debit: '3120000' },
        ])
      )
    ).includes(words(usd, '60.00 USD', '40.00 USD')),
    'the second line is measured by what the first leaves'
  );
  t.end();
});

test('beside another foreign line, whose amount was left wrong too', async (t) => {
  const usd = await newAccount('USD');
  const eur = await newAccount('EUR');
  await post(into(usd, '100', '25000'));
  await post(into(eur, '100', '28000'));
  t.ok(
    (
      await refusal(() =>
        draft([
          { account: eur, foreignCredit: '10', exchangeRate: '29000' },
          { account: usd, foreignCredit: '150', credit: '3900000' },
          { account: cost(), debit: '4190000' },
        ])
      )
    ).startsWith(`EXCHANGE_RATE_REQUIRED: ${usd}: `),
    'the whole entry is refused, for the line without a rate'
  );
  t.end();
});

test('a loan repaid by more than was owed; yen have no decimals', async (t) => {
  const loan = await newAccount('JPY', '3411');
  await post([
    { account: loan, foreignCredit: '1000', exchangeRate: '170' },
    { account: cost(), debit: '170000' },
  ]);
  t.equal(
    await refusal(() =>
      draft([
        { account: loan, foreignDebit: '1500', debit: '270000' },
        { account: cost(), credit: '270000' },
      ])
    ),
    `EXCHANGE_RATE_REQUIRED: ${words(loan, '1500 JPY', '1000 JPY')}`,
    'refused the same way'
  );
  t.end();
});

test('a draft that another entry overtakes', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const approved = await draft(outOf(usd, '60', '1560000'));
  await approve(await ask(approved));
  const waiting = await draft(outOf(usd, '50', '1300000'));
  const request = await ask(waiting);
  await post(outOf(usd, '80', '2080000'));

  t.ok(
    (await refusal(() => submit(approved))).includes(
      words(usd, '60.00 USD', '20.00 USD')
    ),
    'approved before: refused when it posts'
  );
  t.deepEqual(await ledger(approved), {}, 'nothing posted');
  t.ok(
    (await refusal(() => approve(request))).includes(
      words(usd, '50.00 USD', '20.00 USD')
    ),
    'not approved yet: refused when it is approved'
  );
  const [row] = (await fyo.db.getAllRaw('AgentApproval', {
    fields: ['status'],
    filters: { name: request },
  })) as Any[];
  t.equal(row?.status, 'pending', 'and the request still waits');
  await run('discard_draft', { schemaName: 'JournalEntry', name: approved });
  t.pass('the draft can be discarded');
  t.end();
});

test('two entries of one batch that take more together', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const names = [
    await draft(outOf(usd, '80', '2080000')),
    await draft(outOf(usd, '60', '1560000')),
  ];
  const { batch } = await run('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
  });
  t.ok(
    (
      await refusal(() =>
        decideBatch(
          fyo,
          batch.id,
          {
            decision: 'approve',
            approverId: 'human-1',
            approverKind: 'human',
            reason: 'checked',
          },
          TOKEN
        )
      )
    ).includes(words(usd, '60.00 USD', '20.00 USD')),
    'refused when it is approved'
  );
  for (const name of names) {
    t.deepEqual(await ledger(name), {}, 'nothing posted');
  }
  t.end();
});

test('a cause with a better name comes first', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'), '2026-07-01');
  await post(into(usd, '100', '25000'));
  t.ok(
    (
      await refusal(() => draft(outOf(usd, '150', '3900000'), '2026-07-05'))
    ).startsWith('FOREIGN_LINE_BACKDATED: '),
    'more than was there that day, before the latest entry: its date'
  );

  const doc = fyo.doc.getNewDoc('JournalEntry', {
    date: DAY,
    entryType: 'Journal Entry',
  }) as Any;
  await doc.append('accounts', {
    account: usd,
    foreignCredit: 500,
    credit: fyo.pesa(13000000),
  });
  await doc.append('accounts', { account: usd, credit: fyo.pesa(1) });
  await doc.append('accounts', { account: cost(), debit: fyo.pesa(13000001) });
  const malformed = await doc.sync().then(
    () => 'saved',
    (e: Any) => e.code
  );
  t.equal(malformed, 'FOREIGN_AMOUNT_REQUIRED', 'a malformed line: that');

  const settings = fyo.singles.AccountingSettings!;
  const gain = settings.exchangeGainAccount as string;
  await settings.setAndSync('exchangeGainAccount', null);
  const missing = await refusal(() =>
    draft([
      { account: usd, foreignCredit: '10', exchangeRate: '26000' },
      { account: cost(), debit: '260000' },
    ])
  );
  await settings.setAndSync('exchangeGainAccount', gain);
  t.equal(
    missing,
    'EXCHANGE_ACCOUNT_MISSING: Set exchangeGainAccount in Accounting ' +
      'Settings to post exchange differences.',
    'no account for the gain: that, not unequal totals'
  );
  t.end();
});

test('an entry posted wrong before can be cancelled', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  // As before the correction: the refusal is dropped.
  const proto = fyo.models.JournalEntry!.prototype as Any;
  const validate = proto.validate;
  proto.validate = async function (this: Any) {
    this._linesRefusal = undefined;
    await validate.call(this);
  };
  let name = '';
  try {
    name = await post(outOf(usd, '150', '3900000'));
  } finally {
    proto.validate = validate;
  }

  t.equal((await ledger(name))[usd], -3900000, 'posted as given');
  await approve(await ask(name, 'cancel'));
  await run('cancel_document', { schemaName: 'JournalEntry', name });
  const doc = (await fyo.doc.getDoc('JournalEntry', name)) as Any;
  t.equal(!!doc.cancelled, true, 'cancelled');
  t.end();
});

test('only the last run of the formula counts', async (t) => {
  const usd = await newAccount('USD');
  await post(into(usd, '100', '25000'));
  const doc = fyo.doc.getNewDoc('JournalEntry', {
    date: DAY,
    entryType: 'Journal Entry',
  }) as Any;
  const give = async (n: number) => {
    doc.accounts = [];
    await doc.append('accounts', {
      account: usd,
      foreignCredit: n,
      credit: fyo.pesa(n * 26000),
    });
    await doc.append('accounts', {
      account: cost(),
      debit: fyo.pesa(n * 26000),
    });
  };
  const formula = () => doc.formulas.exchangeDifference.formula();

  await give(150);
  // The first run reads the account's rows last: it ends after the second.
  const real = fyo.db.getAllRaw.bind(fyo.db);
  let open: () => void = () => undefined;
  const gate = new Promise<void>((r) => (open = r));
  let reached: () => void = () => undefined;
  const waiting = new Promise<void>((r) => (reached = r));
  let held = false;
  (fyo.db as Any).getAllRaw = async (schema: string, options: Any) => {
    if (schema === ModelNameEnum.AccountingLedgerEntry && !held) {
      held = true;
      reached();
      await gate;
    }
    return real(schema, options);
  };
  try {
    const older = formula();
    await waiting;
    await give(50);
    await formula();
    open();
    await older;
  } finally {
    delete (fyo.db as Any).getAllRaw;
  }

  t.equal(doc._linesRefusal, undefined, 'the older refusal is not kept');
  await doc.sync();
  t.ok(doc.name, 'the entry saves');

  await give(150);
  t.ok(
    (await refusal(() => doc.sync())).includes('is for 150.00 USD'),
    'and is refused when it takes too much again'
  );
  t.end();
});

closeTestFyo(fyo, __filename);
