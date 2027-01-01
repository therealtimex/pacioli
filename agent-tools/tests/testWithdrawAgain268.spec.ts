/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 268: after each "withdrawn", the books are asked. Whatever was meant,
 * however it was named and for the how-manieth time, must not post any more.
 * Names and amounts are made up.
 */
import type { Test } from 'tape';
import { withdrawApproval } from '../withdraw';
import { withdrawalsIn } from '../withdrawals';
import type { Company } from './rulesCompany359';
import { told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SALE = 'SalesInvoice';
let total = 200;
const say = (c: Company, id: string, more: Any = {}, by = c.lan) =>
  withdrawApproval(
    c.fyo,
    id,
    {
      approverId: by === 'owner' ? 'human-1' : 'Lan',
      approverKind: 'human',
      reason: 'wrong',
      ...more,
    },
    by
  );
const naming = (...names: string[]) => ({
  documents: names.map((name) => ({ schemaName: SALE, name })),
});
/** By their own posting, and by the batch's: what of `names` posted. */
const posting = async (c: Company, names: string[], batch?: string) => {
  for (const name of names) await told(() => c.post(name));
  if (batch) await told(() => c.tool('submit_batch', { batchId: batch }));
  const out: string[] = [];
  for (const name of names) if (await c.posted(name)) out.push(name);
  return out;
};
const threeSales = async (c: Company) => {
  const names = [
    await c.sale(++total),
    await c.sale(++total),
    await c.sale(++total),
  ];
  const { id } = await c.askAll(...names);
  await c.decideAll(id, c.lan);
  return { names, id: id as string };
};

/** Each step: which of the three are named (none: "the rest"), and why. */
const WAYS: Record<string, [number[] | null, string][]> = {
  'the rest, unnamed': [
    [[1], 'wrong'],
    [null, 'wrong'],
  ],
  'the rest, another reason': [
    [[1], 'wrong'],
    [null, 'all of it'],
  ],
  'the rest, named': [
    [[1], 'wrong'],
    [[0, 2], 'wrong'],
  ],
  'one more beside it': [
    [[1], 'wrong'],
    [[1, 2], 'wrong'],
  ],
  'one more beside it, another reason': [
    [[1], 'wrong'],
    [[1, 2], 'both'],
  ],
  'one by one': [
    [[0], 'wrong'],
    [[1], 'wrong'],
    [[2], 'wrong'],
  ],
  'two, then the rest': [
    [[2, 0], 'wrong'],
    [null, 'wrong'],
  ],
  'all, unnamed': [[null, 'wrong']],
  'all, named': [[[0, 1, 2], 'wrong']],
};
for (const [way, steps] of Object.entries(WAYS))
  withCompany(`268, a batch: ${way}`, async (t, c) => {
    const { names, id } = await threeSales(c);
    const meant = new Set<string>();
    let count = 0;
    for (const [which, reason] of steps) {
      const more = {
        reason,
        ...(which ? naming(...which.map((i) => names[i])) : {}),
      };
      const done = await say(c, id, more);
      t.notOk(done.replayed, 'it asks for something new, so it is written');
      (which ?? [0, 1, 2]).forEach((i) => meant.add(names[i]));
      const all = await withdrawalsIn(c.fyo);
      t.equal(all.length, ++count);
      const again = await say(c, id, more);
      // Of two steps, the later one stands for both; its own is the answer.
      t.ok(again.replayed, 'the same call again: the same answer');
      t.equal(again.withdrawal.id, done.withdrawal.id);
      t.equal((await withdrawalsIn(c.fyo)).length, count, 'nothing written');
    }
    const free = names.filter((n) => !meant.has(n));
    t.deepEqual(await posting(c, names, id), free, 'only the others post');
    const events = c.knex('AgentApprovalEvent').where({ code: 'WITHDRAWN' });
    t.equal(
      ((await events) as Any[]).length,
      free.length ? 0 : 1,
      'the event that older versions stop at, once nothing of it is left'
    );
  });

withCompany('268, one approval: again', async (t, c) => {
  const name = await c.sale(++total);
  const id = await c.ask(name);
  await c.decide(id, c.lan);
  const { withdrawal: w } = await say(c, id);
  t.ok((await say(c, id)).replayed);
  t.ok((await say(c, id, naming(name))).replayed, 'also by its name');
  const refused = async (more: Any, by?: string) =>
    t.equal(
      await told(() => say(c, id, more, by)),
      'CONFLICT ALREADY_WITHDRAWN'
    );
  await refused({ reason: 'another' });
  await refused({ then: 'change' });
  await refused({}, 'owner');
  t.deepEqual(await posting(c, [name]), []);

  // Approved again: the old words are no answer any more.
  await c.decide(w.newRequest!.id, c.lan);
  t.equal(await told(() => say(c, id)), 'CONFLICT APPROVED_SINCE');
  t.equal(
    await told(() => say(c, id, { reason: 'another' })),
    'CONFLICT APPROVED_SINCE'
  );
  t.deepEqual(await posting(c, [name]), [name], 'as it posts');
  t.equal(await told(() => say(c, id)), 'CONFLICT APPROVED_SINCE');
});

withCompany('268, a batch: one of it was approved again', async (t, c) => {
  const { names, id } = await threeSales(c);
  const [a, b, d] = names;
  const { withdrawal: w } = await say(c, id, naming(b));
  await c.decide(w.newRequest!.id, c.lan);
  t.equal(
    await told(() => say(c, id, naming(b))),
    'CONFLICT APPROVED_SINCE',
    'said again'
  );
  t.equal(
    await told(() => say(c, id, naming(b, d))),
    'CONFLICT APPROVED_SINCE',
    'and beside another one'
  );
  const { withdrawal: rest } = await say(c, id);
  t.deepEqual(
    rest.documents.map((x) => x.name),
    [a, d],
    'the rest: it names what it stopped, and not the one approved again'
  );
  t.deepEqual(await posting(c, names, id), [b]);
});

withCompany('268, a batch: one of it was withdrawn alone', async (t, c) => {
  const [a, b] = [await c.sale(++total), await c.sale(++total)];
  const alone = await c.ask(a);
  await c.decide(alone, c.lan);
  const { id } = await c.askAll(a, b);
  await c.decideAll(id, c.lan);
  await say(c, alone);
  const { withdrawal, replayed } = await say(c, id);
  t.notOk(replayed);
  t.deepEqual(
    withdrawal.documents.map((x) => x.name),
    [b]
  );
  t.deepEqual(await posting(c, [a, b], id), []);
});

withCompany(
  '268, a whole batch: one of it was withdrawn alone',
  async (t, c) => {
    const expense = await c.leaf({ rootType: 'Expense' });
    const income = await c.leaf({ rootType: 'Income' });
    const entry = () => c.journal([expense, 10, 0], [income, 0, 10]);
    const names = [await entry(), await entry()];
    const alone = await c.ask(names[0], 'JournalEntry');
    await c.decide(alone, c.lan);
    const { batch } = await c.tool('request_batch_approval', {
      documents: names.map((name) => ({ schemaName: 'JournalEntry', name })),
    });
    await c.decideAll(batch.id, c.lan);
    await say(c, alone);
    const { withdrawal } = await say(c, batch.id);
    t.equal(withdrawal.documents.length, 1);
    t.equal(withdrawal.newRequest, null, 'half of it is not asked for alone');
    for (const name of names) {
      await told(() => c.post(name, 'JournalEntry'));
      t.notOk(await c.posted(name, 'JournalEntry'));
    }
  }
);

const paid = async (c: Company, n = 1) => {
  const names: string[] = [];
  for (let i = 0; i < n; i++) names.push(await c.payment('Pay', ++total));
  const documents = names.map((name) => ({ schemaName: 'Payment', name }));
  if (n === 1) {
    const id = await c.ask(names[0], 'Payment');
    await c.decide(id, c.lan);
    return { names, documents, id };
  }
  const { batch } = await c.tool('request_batch_approval', { documents });
  await c.decideAll(batch.id, c.lan);
  return { names, documents, id: batch.id as string };
};
const another = async (t: Test, c: Company, id: string, more: Any) => {
  const before = JSON.stringify(await withdrawalsIn(c.fyo));
  t.equal(await told(() => say(c, id, more)), 'CONFLICT ALREADY_WITHDRAWN');
  t.equal(JSON.stringify(await withdrawalsIn(c.fyo)), before);
};
withCompany('268: another answer is no repeat', async (t, c) => {
  const one = await paid(c);
  await say(c, one.id, { money: 'unknown' });
  t.ok((await say(c, one.id, { money: 'unknown' })).replayed);
  await another(t, c, one.id, { money: 'notSent' });
  await another(t, c, one.id, { money: 'unknown', then: 'change' });
  await another(t, c, one.id, { money: 'notSent', then: 'change' });

  const two = await paid(c, 2);
  const [p, q] = two.documents;
  await say(c, two.id, { documents: [p], money: 'unknown' });
  await another(t, c, two.id, { documents: [p], money: 'notSent' });
  await another(t, c, two.id, { documents: [p, q], money: 'notSent' });
  const first = one.names[0];
  await told(() => c.post(first, 'Payment'));
  t.notOk(await c.posted(first, 'Payment'));
});
withCompany('268: what was sent stays approved, also again', async (t, c) => {
  const { id, documents, names } = await paid(c, 2);
  const more = {
    documents: [
      { ...documents[0], money: 'sent' },
      { ...documents[1], money: 'notSent' },
    ],
  };
  const { withdrawal } = await say(c, id, more);
  t.deepEqual(
    withdrawal.documents.map((x) => x.name),
    [names[1]]
  );
  const again = await say(c, id, more);
  t.ok(again.replayed);
  t.equal(again.withdrawal.id, withdrawal.id);
  t.equal(
    await told(() => say(c, id, { money: 'notSent' })),
    'accepted',
    'said of the rest too: now that one is stopped'
  );
  for (const name of names) await told(() => c.post(name, 'Payment'));
  t.notOk(await c.posted(names[0], 'Payment'));
  t.notOk(await c.posted(names[1], 'Payment'));
});
