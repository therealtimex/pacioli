/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 404: a goods return approved on an earlier version, which posted no
 * difference to the goods' cost, is refused as before, and says why: not that
 * somebody edited it. Only the words: whether the approval covers it, the code
 * and that it is asked for again stay. Synthetic (shared rule 9).
 */
import { AverageRests } from 'models/inventory/averageRest';
import test from 'tape';
import { allowAllPostingGateForTests } from 'tests/helpers';
import { handleApprovalsRequest, shownStatusOf } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { Any, P, S, shop, updated } from './averageRest404';
import { closeAll, TOKEN } from './vatCompany287';
import { day } from './vatGoods287';

const EDITED = 'the draft was edited, or master data such as a Tax template';
let seq = 0;

/** 10 at 120 and 10 at 100, 14 sold; 5 of the last 6 go back at 100. */
async function asked(decision?: 'approve', isOld = true, isUpdated = true) {
  const c = await shop();
  const { fyo, g } = c;
  const item = await g.item();
  const other = await g.item();
  await c.came([[item, 10, 120]], '2026-11-01');
  const receipt = await c.came([[item, 10, 100]], '2026-11-02');
  await c.came([[other, 9, 100]], '2026-11-02');
  await c.came([[item, 14, 200]], '2026-11-05', S);
  const http = async (more: Any): Promise<Any> =>
    handleApprovalsRequest(
      { headers: { authorization: `Bearer ${TOKEN}` }, ...more },
      { getFyo: () => fyo }
    );
  const decide = (id: string) =>
    http({
      method: 'POST',
      id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'made up',
      },
    });
  const draft: Any = fyo.doc.getNewDoc(P, {
    party: 'NCC',
    date: day('2026-11-10'),
    returnAgainst: receipt,
  });
  await draft.append('items', {
    item,
    location: g.location,
    quantity: -5,
    rate: 100000,
  });
  const { of } = AverageRests;
  // As before v0.4.68: the difference stayed in the stock.
  if (isOld) AverageRests.of = () => Promise.resolve(null);
  let id: string;
  try {
    await draft.sync();
    const made = await invokeAgentTool(fyo, 'request_approval', {
      schemaName: P,
      name: draft.name,
      idempotencyKey: `stale-return-404-${++seq}`,
      agentId: 'books-agent',
      reason: 'made up',
    });
    id = (made.result as Any).approval.id;
    if (decision) await decide(id);
  } finally {
    AverageRests.of = of;
  }
  await new Promise((r) => setTimeout(r, 5));
  if (isUpdated) await updated(fyo);
  const seen = async () => {
    const { approval } = (await http({ method: 'GET', id })).payload;
    const { requests } = (
      await http({ method: 'GET', query: { kind: 'all', limit: '100' } })
    ).payload;
    const row = requests.find((r: Any) => r.id === id);
    return [
      approval.status,
      approval.effectiveStatus,
      approval.staleCause ?? null,
      shownStatusOf(row),
    ];
  };
  /** Posting it through the approvals' own gate: the code and words, or posted. */
  const post = async (): Promise<[string, string]> => {
    const gate = allowAllPostingGateForTests;
    const { check } = gate;
    gate.check = (...args) => approvalsPostingGate.check(...args);
    try {
      await (
        await fyo.doc.getDoc(P, draft.name, { skipDocumentCache: true })
      ).submit();
      return ['posted', ''];
    } catch (e) {
      return [String((e as Any).code), (e as Error).message];
    } finally {
      gate.check = check;
    }
  };
  return { ...c, item, other, draft, seen, post, approve: () => decide(id) };
}

test('approved on an earlier version: refused, and says why', async (t) => {
  const c = await asked('approve');
  t.deepEqual(
    await c.seen(),
    ['approved', 'stale', 'RETURN_COST_NEW', 'out-of-date'],
    'the page and the list'
  );
  const [code, words] = await c.post();
  t.equal(code, 'APPROVAL_STALE', 'the same code');
  t.match(words, /Nobody edited the document.*earlier version of Pacioli/s);
  t.match(
    words,
    /Earlier versions left it in stock or .* \(3389\)\. Call request_approval/
  );
  t.notOk(words.includes(EDITED), words);
  t.deepEqual(await c.posted(c.draft.name), {}, 'nothing was posted');
  t.end();
});

test('asked for on an earlier version: not approved, and says why', async (t) => {
  const c = await asked();
  const row = ['pending', 'stale', 'RETURN_COST_NEW', 'out-of-date'];
  t.deepEqual(await c.seen(), row, 'the page and the list');
  // Goods that are not in it.
  await c.came([[c.other, 2, 200]], '2026-11-06', S);
  t.deepEqual(await c.seen(), row, 'other goods were sold since');
  const { status, payload } = await c.approve();
  t.deepEqual([status, payload.code], [409, 'APPROVAL_STALE'], 'as before');
  t.match(payload.error, /Nobody edited the document.*earlier version/s);
  t.equal((await c.seen())[0], 'pending', 'nothing was approved');
  t.end();
});

test("not updated since: it isn't put on the version", async (t) => {
  const c = await asked('approve', true, false);
  t.deepEqual(await c.seen(), ['approved', 'stale', null, 'stale']);
  const [code, words] = await c.post();
  t.equal(code, 'APPROVAL_STALE');
  t.ok(words.includes(EDITED), words);
  t.notOk(/earlier version/.test(words), words);
  t.end();
});

test('this version asked: it covers what posts', async (t) => {
  const c = await asked('approve', false);
  t.deepEqual(await c.seen(), ['approved', 'approved', null, 'approved']);
  t.deepEqual(await c.post(), ['posted', '']);
  t.end();
});

for (const [what, change] of [
  ['more came in', (c: Any) => c.came([[c.item, 1, 130]], '2026-11-06')],
  [
    'a receipt posted and cancelled',
    async (c: Any) => {
      const name = await c.came([[c.item, 4, 300]], '2026-11-04');
      await (await c.fyo.doc.getDoc(P, name)).cancel();
    },
  ],
  [
    'an entry on the stock account, cancelled',
    async (c: Any) => {
      // It leaves no stock entry, as issue 301's do once they are cancelled.
      const { stockInHand, costOfGoodsSold } = c.fyo.singles.InventorySettings;
      const entry = c.fyo.doc.getNewDoc('JournalEntry', {
        date: day('2026-11-06'),
        entryType: 'Journal Entry',
      });
      const amount = c.fyo.pesa(1000);
      await entry.append('accounts', { account: stockInHand, debit: amount });
      await entry.append('accounts', {
        account: costOfGoodsSold,
        credit: amount,
      });
      await entry.sync();
      await entry.submit();
      await entry.cancel();
    },
  ],
  [
    'a bill',
    async (c: Any) =>
      c.g.post(
        'PurchaseInvoice',
        { party: 'NCC', date: day('2026-11-06'), account: c.g.acc('331') },
        [{ item: c.item, account: c.g.acc('3389'), quantity: 1, rate: 100000 }]
      ),
  ],
] as [string, (c: Any) => Promise<unknown>][])
  test(`${what} since the request: it isn't put on the version`, async (t) => {
    const c = await asked('approve');
    await change(c);
    const [, status, cause] = await c.seen();
    t.equal(status, 'stale', 'refused as before');
    t.notEqual(cause, 'RETURN_COST_NEW', String(cause));
    const [code, words] = await c.post();
    t.equal(code, 'APPROVAL_STALE');
    t.notOk(/earlier version of Pacioli/.test(words), words);
    if (cause) t.match(words, /Since the request, other documents/);
    t.end();
  });

for (const [what, edit] of [
  ['the units', (d: Any) => d.items[0].set('quantity', -4)],
  ['the date', (d: Any) => d.set('date', day('2026-11-11'))],
  ['a remark that no approval covers', (d: Any) => d.set('terms', 'made up')],
] as [string, (d: Any) => Promise<unknown>][])
  test(`edited since: ${what}: today's words`, async (t) => {
    const c = await asked('approve');
    const doc = await c.fyo.doc.getDoc(P, c.draft.name);
    await edit(doc);
    await doc.sync();
    t.deepEqual(await c.seen(), ['approved', 'stale', null, 'stale']);
    const [code, words] = await c.post();
    t.equal(code, 'APPROVAL_STALE');
    t.ok(words.includes(EDITED), words);
    t.notOk(/Nobody edited/.test(words), words);
    t.end();
  });

test('close', closeAll);
