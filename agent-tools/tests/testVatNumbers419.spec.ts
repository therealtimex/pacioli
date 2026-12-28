/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 419: the owner gives an existing account its number for VAT, by the
 * route that the page uses. What it shows first, that the yes is for exactly
 * that, what it writes, and what it refuses.
 * Synthetic company; every name and figure is made up.
 */
import DatabaseCore from 'backend/database/core';
import { checkLedgerNow } from 'backend/database/ledgerCheck';
import { readdirSync, readFileSync } from 'fs';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { MIN_APP_VERSION, RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';
import { invokeAgentTool } from '../invoke';
import { VAT_NUMBERS_NEED } from '../needVersion';
import { makeCredential } from 'server/credentials';
import { runInCompany } from '../companyContext';
import { listApproverActions } from '../selfApproval';
import {
  BOTH,
  IN,
  JUNE,
  OUT,
  owner,
  post,
  TOKEN,
  unnumberedCompany,
  why,
} from './vatNumbers419';

type Any = any;
const fyo = getTestFyo();
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
const { get, page, preview, save, give } = owner(fyo);
const numberOf = async (name: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['accountNumber'],
      filters: { name },
    })) as Any[]
  )[0]?.accountNumber ?? null;
const ledger = async () =>
  JSON.stringify(
    await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['name', 'account', 'debit', 'credit', 'date'],
      orderBy: 'name',
    })
  );
const account = (name: string, more: Any = {}) =>
  fyo.doc
    .getNewDoc('Account', {
      name,
      rootType: 'Liability',
      parentAccount: 'Duties and Taxes',
      accountType: 'Tax',
      ...more,
    })
    .sync();
const returned = async (period: string) => {
  const { result } = await invokeAgentTool(fyo, 'get_vat_return', { period });
  return ['22', '24', '28', '43'].map((id) =>
    Number((result as Any).indicators.find((i: Any) => i.id === id).value)
  );
};
let choice: Any;
let core: DatabaseCore;

test('setup', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const { connect } = DatabaseCore.prototype;
  DatabaseCore.prototype.connect = async function (this: DatabaseCore) {
    core = this;
    await connect.call(this);
  };
  try {
    await unnumberedCompany(fyo);
  } finally {
    DatabaseCore.prototype.connect = connect;
  }
  t.end();
});

test('without a saved VAT method it says what comes first', async (t) => {
  t.equal((await page()).cannot.reason, 'VAT_METHOD_NOT_SAVED', 'the page');
  t.equal(why(await get({ numbers: BOTH })), 'VAT_METHOD_NOT_SAVED', 'and it');
  const saved = await save({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  t.equal(saved.status, 200, 'the method is saved');
  t.equal((await page()).cannot, null, 'then it can');
  t.end();
});

test('the page proposes the accounts that the tax is on', async (t) => {
  const { numbers, accounts } = await page();
  t.deepEqual(
    numbers,
    [
      { number: '33311', holder: null, holderFree: null, proposed: OUT },
      { number: '1331', holder: null, holderFree: null, proposed: IN },
    ],
    'one for each number'
  );
  const its = accounts.find((a: Any) => a.account === IN);
  t.deepEqual(
    [its.sales, its.purchases, its.balance, its.months[0], its.others],
    [
      0,
      5,
      '1900000.00',
      { month: '2026-03', sales: '0.00', purchases: '700000.00' },
      [],
    ],
    'with its bills and their tax by month'
  );
  t.end();
});

test('what it refuses', async (t) => {
  for (const [what, numbers, reason] of [
    ['an account that isn’t there', [['33311', 'X']], 'NO_ACCOUNT'],
    ['a group', [['33311', 'Duties and Taxes']], 'NOT_USABLE'],
    ['the other side’s number', [['1331', OUT]], 'OTHER_SIDE'],
    ['one without such tax', [['33311', 'Sales']], 'OTHER_SIDE'],
    [
      'one account twice',
      [
        ['33311', OUT],
        ['1331', OUT],
      ],
      'TWICE',
    ],
  ] as [string, [string, string][], string][])
    t.equal(
      why(
        await get({
          numbers: numbers.map(([number, name]) => ({ number, account: name })),
        })
      ),
      reason,
      what
    );
  t.equal(
    why(await get({ numbers: BOTH, lastReturn: JUNE, firstReturn: '2026-07' })),
    'FILED_AND_NOT',
    'filed one, and none'
  );
  t.equal(
    why(await give({ numbers: BOTH }, { approverKind: 'delegate' })),
    'OWNER_ONLY',
    'a Delegate'
  );
  t.equal(why(await give({ numbers: BOTH })), 'STATE_CHANGED', 'not shown');
  t.deepEqual([await numberOf(OUT), await numberOf(IN)], [null, null], 'none');
  t.end();
});

test('the number is on another account', async (t) => {
  await account('Thuế mới', { accountNumber: '33311' });
  const [first] = (await page()).numbers;
  t.deepEqual([first.holder, first.holderFree], ['Thuế mới', true], 'named');
  choice = { numbers: BOTH, lastReturn: JUNE };
  t.equal((await preview(choice)).accounts[0].replaces, 'Thuế mới', 'goes');
  t.ok(await fyo.db.exists('Account', 'Thuế mới'), 'only tried');

  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Thử',
      details: [{ account: 'Thuế mới', rate: 10 }],
    })
    .sync();
  t.equal(why(await get(choice)), 'NUMBER_IN_USE', 'not when it is used');
  t.equal((await page()).numbers[0].holderFree, false, 'nor on the page');
  await (await fyo.doc.getDoc('Tax', 'Thử')).delete();
  t.end();
});

test('a request that waits, and VAT that waits for a payment', async (t) => {
  const drafted = (await invokeAgentTool(fyo, 'create_draft_sales_invoice', {
    party: 'Khách Mẫu',
    date: '2026-10-20',
    items: [{ item: 'Việc', quantity: 1, rate: '1000000', tax: 'VAT ra' }],
    receivableAccount: 'Debtors',
    idempotencyKey: 'pt1-419-a',
    agentId: 'agent',
    reason: 'test',
  } as Any)) as Any;
  const name = drafted.result.name ?? drafted.result.invoice?.name;
  t.ok(name, 'a draft');
  t.ok(await preview(choice), 'a draft alone is no obstacle');
  await invokeAgentTool(fyo, 'request_approval', {
    schemaName: 'SalesInvoice',
    name,
    action: 'submit',
    idempotencyKey: 'pt1-419-b',
    agentId: 'agent',
    reason: 'test',
  } as Any);
  const refused = await get(choice);
  t.equal(why(refused), 'REQUEST_WAITS', 'it waits for approval');
  t.ok(refused.error.includes(name), 'by name');
  await fyo.db.deleteAll('AgentApproval', { referenceName: name });

  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Chờ',
      details: [{ account: OUT, payment_account: 'Thuế mới', rate: 10 }],
    })
    .sync();
  t.equal(why(await get(choice)), 'WAITS_FOR_PAYMENT', 'and that template');
  await (await fyo.doc.getDoc('Tax', 'Chờ')).delete();
  t.end();
});

test('the yes is for what was shown', async (t) => {
  const was = await ledger();
  const { state, own, filedWords, accounts } = await preview(choice);
  t.deepEqual([own, accounts.length], [null, 2], 'nothing else to compare');
  t.ok(filedWords.includes('2026-06'), 'it says what is recorded as filed');
  t.equal((await listApproverActions(fyo)).length, 1, 'only the method so far');

  await post(fyo, true, '2026-10-25', 100_000);
  t.equal(why(await give({ ...choice, state })), 'STATE_CHANGED', 'posted on');
  t.equal(await numberOf(OUT), null, 'nothing saved');
  t.notEqual(await ledger(), was, '(it was)');

  // Another account has the code in its name only: the page and the yes name it.
  const before = await preview(choice);
  t.deepEqual(before.sameCodeInName, [], 'none so far');
  t.deepEqual(before.notCounted, [], 'nor tax on another account');
  const named = '1331 - Cũ hơn';
  await fyo.doc
    .getNewDoc('Account', {
      name: named,
      rootType: 'Asset',
      parentAccount: 'Tax Assets',
      accountType: 'Tax',
    })
    .sync();
  t.equal(
    why(await give({ ...choice, state: before.state })),
    'STATE_CHANGED',
    'nor for a code that means another account'
  );
  t.deepEqual((await preview(choice)).sameCodeInName, [
    { number: '1331', accounts: [named] },
  ]);
  await (await fyo.doc.getDoc('Account', named)).delete();

  const again = await preview(choice);
  const other = { ...JUNE, figures: { '43': '60000' } };
  t.equal(
    why(await give({ ...choice, lastReturn: other, state: again.state })),
    'STATE_CHANGED',
    'nor for another filed figure'
  );
  const bad = { ...choice, lastReturn: { ...JUNE, filedOn: '2026-06-01' } };
  t.equal((await get(bad)).status, 400, 'a wrong day is refused before it');
  t.end();
});

test('only the owner tries it', async (t) => {
  const was = await ledger();
  // A named sign-in counts in its company only.
  const inCompany = <T>(run: () => Promise<T>) =>
    runInCompany(
      {
        id: 'main',
        fyo: () => fyo,
        approverToken: () => TOKEN,
        agentToken: () => null,
      } as never,
      run
    );
  for (const [kind, plain, code] of [
    ['approver', 200, 'OWNER_ONLY'],
    ['viewer', 403, 'VIEWER_NOT_ALLOWED'],
  ] as const) {
    const { token } = await makeCredential(
      fyo,
      { kind, fullName: `Sample ${kind}` },
      { approverId: 'Chủ', approverKind: 'human', reason: 'synthetic' } as never
    );
    const theirs = owner(fyo, token);
    t.equal(
      (await inCompany(() => theirs.get())).status,
      plain,
      `${kind}: the plain page`
    );
    for (const tried of [choice, { ...choice, lastPeriod: '2026-06' }]) {
      const no = await inCompany(() => theirs.get(tried));
      t.deepEqual([no.status, no.code], [403, code], `${kind}: no trial`);
    }
  }
  // A Delegate has no sign-in of its own; what it sends says so.
  t.equal(
    why(await give({ ...choice }, { approverKind: 'delegate' })),
    'OWNER_ONLY'
  );
  t.equal(await ledger(), was);
  t.end();
});

test('it is written in one step, and the history has it as one', async (t) => {
  // With the record of changes from outside, its documents and accounts too.
  await fyo.db.ledgerAct('start', '{}');
  const was = await ledger();
  const { state } = await preview(choice);
  const needs = async () =>
    (
      await fyo.db.getSingleValues({
        fieldname: MIN_APP_VERSION,
        parent: 'SystemSettings',
      })
    )[0]?.value ?? null;
  t.equal(await needs(), null, 'any version opens it, also after a preview');
  t.notOk(fyo.singles.SystemSettings?.[MIN_APP_VERSION], 'nor in memory');
  const { status, error } = await give({ ...choice, state });
  t.equal(
    await needs(),
    Version.gt(VAT_NUMBERS_NEED, RUNNING) ? RUNNING : VAT_NUMBERS_NEED,
    'an older one no longer does'
  );
  t.equal(status, 200, error ?? 'saved');
  t.deepEqual(
    [await numberOf(OUT), await numberOf(IN)],
    ['33311', '1331'],
    'both have their number'
  );
  t.notOk(await fyo.db.exists('Account', 'Thuế mới'), 'the unused one is gone');
  t.equal(await ledger(), was, 'nothing is posted or changed');

  const [act, filed] = await listApproverActions(fyo);
  t.deepEqual(
    [act.action, filed.action],
    ['give_vat_account_numbers', 'set_vat_filed'],
    'two rows'
  );
  t.deepEqual(
    act.detail,
    {
      numbers: [
        { number: '33311', account: OUT, deleted: 'Thuế mới' },
        { number: '1331', account: IN },
      ],
      filedReturn: filed.id,
      period: '2026-06',
      state,
    },
    'and the one names the other'
  );
  const audits = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'targetName', 'after'],
    filters: { source: 'give_vat_account_numbers' },
    orderBy: 'targetName',
  })) as Any[];
  t.deepEqual(
    audits.map((a) => [a.kind, a.targetName, a.after]).sort(),
    [
      ['AccountChanged', IN, '{"accountNumber":"1331"}'],
      ['AccountChanged', OUT, '{"accountNumber":"33311"}'],
      ['AccountDeleted', 'Thuế mới', 'null'],
    ],
    'an audit record for each account'
  );
  const [gone] = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['before'],
    filters: { kind: 'AccountDeleted', targetName: 'Thuế mới' },
  })) as Any[];
  const before = JSON.parse(gone.before);
  t.deepEqual(
    [before.name, before.accountNumber, !!before.parentAccount],
    ['Thuế mới', '33311', true],
    'the deleted one as it was'
  );
  t.deepEqual(
    checkLedgerNow(core.connection!).findings,
    [],
    'no change from outside is found'
  );
  t.deepEqual(
    await returned('2026-07'),
    [50_000, 300_000, 200_000, 150_000],
    'July goes by the filed [43], not by the books'
  );
  t.equal(
    why(await get(choice)),
    'HAS_NUMBER',
    'it can’t be done a second time'
  );
  t.end();
});

test('taken back, on the same terms', async (t) => {
  t.deepEqual((await page()).given, BOTH, 'the page has what was given here');
  const back = { numbers: BOTH, takeBack: true };
  t.equal(
    why(await get({ ...back, lastReturn: JUNE })),
    'NO_RETURN_HERE',
    'no filed return with it'
  );
  t.equal(
    why(await get({ ...back, numbers: [{ number: '1331', account: OUT }] })),
    'NOT_GIVEN_HERE',
    'only what was given here'
  );
  t.equal(why(await give(back)), 'STATE_CHANGED', 'shown first');
  const named = '33311 - Cũ hơn';
  await account(named);
  const shown = await preview(back);
  t.deepEqual(
    [shown.sameCodeInName, shown.notCounted],
    [[{ number: '33311', accounts: [named] }], []],
    'whose name has the code, and no tax that would count otherwise'
  );
  await (await fyo.doc.getDoc('Account', named)).delete();
  const was = await ledger();
  const { state } = await preview(back);
  const { status, error } = await give({ ...back, state });
  t.equal(status, 200, error ?? 'saved');
  t.deepEqual([await numberOf(OUT), await numberOf(IN)], [null, null], 'gone');
  t.equal(await ledger(), was, 'nothing is posted or changed');
  const [act, ...before] = await listApproverActions(fyo);
  t.deepEqual(
    [act.action, before.filter((a) => a.action === 'set_vat_filed').length],
    ['take_back_vat_account_numbers', 1],
    'its own row, and the filed return stays'
  );
  t.deepEqual(checkLedgerNow(core.connection!).findings, [], 'quiet');
  t.deepEqual((await page()).given, [], 'nothing more to take back');

  // Only one of them: the tax on the other isn't counted, disabled or not.
  const one = { numbers: [BOTH[0]] };
  const open = await preview(one);
  t.deepEqual(open.notCounted, [IN]);
  const other = await fyo.doc.getDoc('Account', IN);
  await other.setAndSync('disabled', true);
  t.deepEqual((await preview(one)).notCounted, [IN], 'also a disabled one');
  await other.setAndSync('disabled', false);
  t.deepEqual((await preview({ numbers: BOTH })).notCounted, []);

  // Given again, now that June is recorded: July still goes by it.
  const once = { numbers: BOTH };
  const again = await give({ ...once, state: (await preview(once)).state });
  t.equal(again.status, 200, again.error ?? 'given again');
  t.deepEqual(
    await returned('2026-07'),
    [50_000, 300_000, 200_000, 150_000],
    'without a second record'
  );
  t.end();
});

test('only the act’s own module can write a number', (t) => {
  const users = [
    'agent-tools',
    'models',
    'server',
    'fyo',
    'backend',
    'setup',
    'ui/src',
  ]
    .flatMap((dir) =>
      (readdirSync(dir, { recursive: true } as Any) as Any[]).map(
        (f) => `${dir}/${String(f)}`
      )
    )
    .filter((f) => /\.(ts|vue)$/.test(f) && !f.includes('/tests/'))
    .filter((f) => readFileSync(f, 'utf8').includes('syncWithNumber'));
  t.deepEqual(
    users.sort(),
    [
      'agent-tools/vat/vatNumbers.ts',
      'models/baseModels/Account/numberChange.ts',
    ],
    'its importers'
  );
  t.end();
});

test('the version that the act needs is the one that brings it', (t) => {
  const log = readFileSync('CHANGELOG.md', 'utf8').split(/^## v/m).slice(1);
  const version = (text: string) => text.split(' ')[0];
  const first = log
    .filter((text) => text.includes('an existing account its number for VAT'))
    .pop();
  if (first) t.equal(version(first), VAT_NUMBERS_NEED, 'the first with it');
  else
    t.notOk(
      log.find((text) => !Version.gt(VAT_NUMBERS_NEED, version(text))),
      `${VAT_NUMBERS_NEED} isn't out without it`
    );
  t.ok(
    readFileSync('docs/known-limits.md', 'utf8').includes(
      `only v${VAT_NUMBERS_NEED} or later opens the company`
    ),
    'the version that the owner is told'
  );
  t.ok(
    readFileSync('agent-tools/APPROVALS.md', 'utf8').includes(
      `the company file needs v${VAT_NUMBERS_NEED} or later`
    ),
    'and the one that agents are told'
  );
  t.end();
});

test('teardown', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
closeTestFyo(fyo, __filename);
