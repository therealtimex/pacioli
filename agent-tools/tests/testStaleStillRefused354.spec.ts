/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 354: a request whose page names a cause is refused as before, by the
 * approver's own API and by posting, alone and in a batch; rejecting it stays
 * possible; and an edit made as well gets no "nobody edited it", in the list
 * too. Made-up books in VND.
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { handleApprovalsRequest, shownStatusOf } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { StaleCause, staleCauseWords } from '../staleCause';
import { accountName, setupVnTestFyo } from './vnFixture';

type Any = any;

const TOKEN = 'test-approver-token-still354-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'VND' });

const JE = ModelNameEnum.JournalEntry as string;
const PI = ModelNameEnum.PurchaseInvoice as string;
let seq = 0;
const run = async (tool: string, input: Any = {}): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `still354-key-${++seq}`,
      agentId: 'books-agent',
      reason: 'made-up company',
      ...input,
    })
  ).result;
const http = async (more: Any): Promise<Any> =>
  handleApprovalsRequest(
    { headers: { authorization: `Bearer ${TOKEN}` }, ...more },
    { getFyo: () => fyo }
  );
const decide = (id: string, decision: string) =>
  http({
    method: 'POST',
    id,
    action: 'decide',
    body: {
      decision,
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
  });
const page = async (id: string) =>
  (await http({ method: 'GET', id })).payload as Any;
const listed = async (id: string) =>
  (
    (await http({ method: 'GET', query: { kind: 'all', limit: '100' } }))
      .payload.requests as Any[]
  ).find((r) => r.id === id);

const cost = () => accountName('64227');
const dollars = async () => {
  const { name } = await createSubAccount(fyo, {
    code: `1121-${70 + ++seq}`,
    parent: '1121',
    name: `made-up ${seq}`,
    currency: 'USD',
  });
  return name;
};
const draft = async (lines: Any[]): Promise<string> =>
  (
    await run('create_draft_journal_entry', {
      date: '2026-07-10',
      entryType: 'Journal Entry',
      userRemark: 'made up',
      lines,
    })
  ).name;
const into = (account: string, n: number, rate: number) =>
  draft([
    { account, foreignDebit: String(n), exchangeRate: String(rate) },
    { account: cost(), credit: String(n * rate) },
  ]);
const outOf = (account: string, n: number) =>
  draft([
    { account, foreignCredit: String(n), credit: String(n * 26000) },
    { account: cost(), debit: String(n * 26000) },
  ]);
const ask = async (name: string, schemaName = JE): Promise<string> =>
  (await run('request_approval', { schemaName, name, action: 'submit' }))
    .approval.id;
const askBatch = async (names: string[], schemaName = JE): Promise<string> =>
  (
    await run('request_batch_approval', {
      documents: names.map((name) => ({ schemaName, name })),
    })
  ).batch.id;
const post = async (name: string) => {
  await decide(await ask(name), 'approve');
  await run('submit_document', { schemaName: JE, name });
};
const refused = async (f: () => Promise<unknown>) => {
  try {
    await f();
    return '';
  } catch (e) {
    return String((e as Any).code);
  }
};
const posted = async (name: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: { referenceName: name },
    })) as Any[]
  ).length > 0;

/** What makes a request's page name a cause, after it was asked for. */
const CASES: Record<
  string,
  () => Promise<{
    schemaName: string;
    name: string;
    later: () => Promise<void>;
  }>
> = {
  ACCOUNT_RATE_MOVED: async () => {
    const usd = await dollars();
    await post(await into(usd, 100, 25000));
    const name = await outOf(usd, 60);
    return {
      schemaName: JE,
      name,
      later: async () => post(await into(usd, 100, 26000)),
    };
  },
  'the money is gone': async () => {
    const usd = await dollars();
    await post(await into(usd, 100, 25000));
    const name = await outOf(usd, 60);
    return {
      schemaName: JE,
      name,
      later: async () => post(await outOf(usd, 80)),
    };
  },
  NUMBERS_NOT_COVERED: async () => {
    const { name } = await run('create_draft_purchase_invoice', {
      party: 'Seller still354',
      date: '2026-07-10',
      items: [
        { item: 'Service still354', quantity: 1, rate: '300000', tax: null },
      ],
    });
    const later = async () => {
      await new Promise((r) => setTimeout(r, 5));
      await (
        await fyo.doc.getDoc(PI, name)
      ).setAndSync({
        invoiceSeries: '1C26TAA',
        invoiceNumber: String(500 + ++seq),
      });
    };
    return { schemaName: PI, name, later };
  },
};
const causeOf = (view: Any) =>
  view.staleCause ??
  view.staleCauses?.[0]?.cause ??
  (view.cantPost?.[0]?.code === 'EXCHANGE_RATE_REQUIRED'
    ? 'the money is gone'
    : null);

test('354: set-up', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await run('create_party', { name: 'Seller still354', role: 'Supplier' });
  await run('create_item', {
    name: 'Service still354',
    for: 'Purchases',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: cost(),
    tax: null,
  });
  t.pass('ready');
});

for (const [cause, make] of Object.entries(CASES)) {
  test(`354: ${cause}: a waiting request is refused, and can be rejected`, async (t) => {
    for (const batch of [false, true]) {
      const kind = batch ? 'batch' : 'single';
      const { schemaName, name, later } = await make();
      const id = batch
        ? await askBatch([name], schemaName)
        : await ask(name, schemaName);
      await later();
      const view = (await page(id))[batch ? 'batch' : 'approval'];
      t.equal(causeOf(view), cause, `${kind}: the page says it`);
      const no = await decide(id, 'approve');
      t.ok(no.status >= 400, `${kind}: approving is refused (${no.status})`);
      if (cause !== 'the money is gone') {
        const { code, error: message, details } = no.payload;
        t.deepEqual(
          [no.status, code],
          [409, 'APPROVAL_STALE'],
          `${kind}: as before`
        );
        t.ok(
          message.includes(staleCauseWords(cause as StaleCause)) &&
            !/ changed after approval|: changed[ ,)]/.test(message),
          `${kind}: with the cause: ${message as string}`
        );
        t.equal((details.notCurrent?.[0] ?? details).staleCause, cause, kind);
      }
      const after = (await page(id))[batch ? 'batch' : 'approval'];
      t.equal(after.status, 'pending', `${kind}: nothing was approved`);
      const yes = await decide(id, 'reject');
      t.equal(yes.status, 200, `${kind}: it can be rejected`);
      t.notOk(await posted(name), `${kind}: nothing posted`);
    }
  });

  test(`354: ${cause}: an approved request doesn’t post`, async (t) => {
    for (const batch of [false, true]) {
      const kind = batch ? 'batch' : 'single';
      const { schemaName, name, later } = await make();
      const id = batch
        ? await askBatch([name], schemaName)
        : await ask(name, schemaName);
      t.equal((await decide(id, 'approve')).status, 200);
      await later();
      const view = (await page(id))[batch ? 'batch' : 'approval'];
      t.equal(causeOf(view), cause, `${kind}: the page says it`);
      const said = batch
        ? (await run('submit_batch', { batchId: id })).stoppedAt?.code
        : await refused(() => run('submit_document', { schemaName, name }));
      t.ok(said, `${kind}: posting is refused (${String(said)})`);
      t.notOk(await posted(name), `${kind}: nothing posted`);
    }
  });
}

test('354: a batch in the list, and an entry after one that can’t post', async (t) => {
  const row = async (id: string) => {
    const r = await listed(id);
    return [
      shownStatusOf(r),
      (r.notCurrent ?? []).map((n: Any) => [n.name, n.afterRefused ?? false]),
      (r.staleCauses ?? []).map((c: Any) => [c.name, c.cause]),
      'cantPost' in r,
    ];
  };
  const usd = await dollars();
  await post(await into(usd, 100, 25000));
  const moved = await outOf(usd, 60);
  const one = await askBatch([moved]);
  t.deepEqual(await row(one), ['pending', [], [], false], 'nothing moved');
  await post(await into(usd, 100, 26000));
  t.deepEqual(
    await row(one),
    ['out-of-date', [[moved, false]], [[moved, 'ACCOUNT_RATE_MOVED']], false],
    'nobody edited it: the list knows why'
  );

  // 100 there, 60 and 30 to go out; then 70 go out elsewhere.
  const eur = await dollars();
  await post(await into(eur, 100, 25000));
  const names = [await outOf(eur, 60), await outOf(eur, 30)];
  const two = await askBatch(names);
  await post(await outOf(eur, 70));
  const { batch } = await page(two);
  t.deepEqual(
    [
      batch.cantPost.map((c: Any) => c.name),
      batch.notCurrent.map((n: Any) => [n.name, n.status, n.afterRefused]),
      batch.staleCauses,
      batch.effectiveStatus,
    ],
    [[names[0]], [[names[1], 'changed', true]], undefined, 'stale'],
    'the first can’t post; nobody touched the second'
  );
  t.deepEqual(
    await row(two),
    ['stale', [[names[1], true]], [], false],
    'the list too; the page’s badge says that it can’t post'
  );
  t.ok((await decide(two, 'approve')).status >= 400, 'refused as before');
  t.equal((await page(two)).batch.status, 'pending');

  // The second somebody did edit.
  const doc = await fyo.doc.getDoc(JE, names[1]);
  await doc.setAndSync('userRemark', 'edited');
  t.deepEqual(
    await row(two),
    ['stale', [[names[1], false]], [], false],
    'an edit stays one'
  );
  t.end();
});

test('354: a rate that moved and an edit: no cause, on the page and in the list', async (t) => {
  const usd = await dollars();
  await post(await into(usd, 100, 25000));
  const [edited, only] = [await outOf(usd, 60), await outOf(usd, 50)];
  const [id, other] = [await ask(edited), await ask(only)];
  const inBatch = await outOf(usd, 40);
  const batch = await askBatch([inBatch]);
  await post(await into(usd, 100, 26000));
  await new Promise((r) => setTimeout(r, 5));
  for (const name of [edited, inBatch])
    await (
      await fyo.doc.getDoc(JE, name)
    ).setAndSync('userRemark', 'edited since');
  const seen = (r: Any) => [r.effectiveStatus, r.staleCause ?? null];
  t.same(seen((await page(id)).approval), ['stale', null], 'the page');
  t.same(seen(await listed(id)), ['stale', null], 'the list');
  t.notOk((await page(batch)).batch.staleCauses, 'a batch');
  const rate = ['stale', 'ACCOUNT_RATE_MOVED'];
  t.same(seen((await page(other)).approval), rate, 'the one nobody edited');
  t.same(seen(await listed(other)), rate, 'in the list too');
});

test('354: a rate that moved and a draft saved again: no cause either', async (t) => {
  const usd = await dollars();
  await post(await into(usd, 100, 25000));
  const [saved, inBatch] = [await outOf(usd, 60), await outOf(usd, 40)];
  const [id, batch] = [await ask(saved), await askBatch([inBatch])];
  await post(await into(usd, 100, 26000));
  // Only the amounts that follow from the rate can differ: the contents alone
  // would say that the rate moved, but someone has saved the draft since.
  for (const name of [saved, inBatch]) {
    const doc = await fyo.doc.getDoc(JE, name);
    await doc.setAndSync('userRemark', 'for a moment');
    await doc.setAndSync('userRemark', 'made up');
  }
  const seen = (r: Any) => [r.effectiveStatus, r.staleCause ?? null];
  t.same(seen((await page(id)).approval), ['stale', null], 'the page');
  t.same(seen(await listed(id)), ['stale', null], 'the list');
  t.notOk((await page(batch)).batch.staleCauses, 'a batch');
});

test('354: a bill edited beside its number: no cause', async (t) => {
  const { name } = await CASES.NUMBERS_NOT_COVERED();
  const id = await ask(name, PI);
  await new Promise((r) => setTimeout(r, 5));
  await (
    await fyo.doc.getDoc(PI, name)
  ).setAndSync({
    invoiceSeries: '1C26TAA',
    invoiceNumber: '900',
    date: '2026-07-11',
  });
  const view = (await page(id)).approval;
  t.same([view.effectiveStatus, view.staleCause ?? null], ['stale', null]);
});

closeTestFyo(fyo, __filename);
