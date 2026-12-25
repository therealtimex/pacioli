/**
 * Issue 359, part 3: `together` and the till's walk-in customer, who is many
 * people. Only what a till sold to its own walk-in customer is left out: an
 * agent may name any customer as a till's. And what one request that can't be
 * read may stop.
 *
 * All names and figures are made up (shared rule 9).
 */
import { openTillSession } from 'models/inventory/Point of Sale/tillSessionCore';
import { approvalContent } from '../approvals';
import { requestBatchApproval } from '../batches';
import { AGENT_TOOLS } from '../registry';
import { judge, rulesInForce } from '../ruleJudgement';
import { countedColumns } from '../ruleTogether';
import type { Company } from './rulesCompany359';
import { rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const SALE = { schemaName: 'SalesInvoice', action: 'submit' };
const MONEY = { schemaName: 'Payment', action: 'submit' };
const week = (c: Company, ...kinds: Any[]) => ({
  ...rule([c.lan], '500', ...kinds),
  together: 7,
});

/** Which rule applies to a request, and with which documents. */
async function of(c: Company, id: string) {
  const [applies] = ((await c.view(id)).rulesApply ?? []) as Any[];
  return applies?.together
    ? `${applies.together.sum}: ${applies.together.documents
        .map((d: Any) => d.name)
        .sort()
        .join(', ')}`
    : applies?.rule ?? 'none';
}

async function tillFor(c: Company, till: string, customer: string) {
  const [{ name: location }] = (await c.fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as { name: string }[];
  await c.tool('set_till_settings', { till, customer, location });
}

withCompany('359: a customer named as a till’s own', async (t, c) => {
  // Agent-dev's way round: the agent names a real customer, then splits.
  await tillFor(c, 'Till 2', 'Buyer');
  const old = await c.sale(1, {
    date: '2026-01-05',
    items: [{ item: 'Service', quantity: 10, rate: '400.00', tax: null }],
  });
  const asked = await c.ask(old);
  await c.decide(asked);
  await c.post(old);
  await c
    .knex('AgentApproval')
    .where({ name: asked })
    .update({ created: '2026-01-05T08:00:00.000Z' });
  await c.rules(week(c, SALE), week(c, MONEY));
  const note = async () =>
    (
      await c.tool('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: old,
        date: '2026-03-02',
        lines: [{ item: 'Service', quantity: 1 }],
        returnReason: 'made up',
      })
    ).name as string;
  const [one, two] = [await note(), await note()];
  t.equal(await of(c, await c.ask(one)), 'none');
  t.equal(
    await of(c, await c.ask(two)),
    `800.00: ${one}`,
    'credit notes that no till made are added up'
  );
  const sale = await c.sale(400);
  t.equal(
    await of(c, await c.ask(sale)),
    `1200.00: ${[one, two].sort().join(', ')}`,
    'and so is an ordinary sale'
  );
  const receipt = () => c.payment('Receive', 400);
  const first = await receipt();
  t.equal(await of(c, await c.ask(first, 'Payment')), 'none');
  t.equal(
    await of(c, await c.ask(await receipt(), 'Payment')),
    `800.00: ${first}`,
    'and money received'
  );
});

withCompany('359: what a till sold to its walk-in customer', async (t, c) => {
  const { fyo } = c;
  await c.tool('create_party', { name: 'Regular', role: 'Customer' });
  await tillFor(c, 'Main till', 'Buyer');
  const { session } = await openTillSession(fyo, {
    till: 'Main till',
    cashier: 'Lan',
    openingCount: [{ denomination: '100', count: 1 }],
  });
  await c.rules(week(c, SALE), week(c, MONEY));
  // As the till's own writes make them (till/tillWrites.ts).
  const byTill = async (schemaName: string, name: string) => {
    await c.knex(schemaName).where({ name }).update({ tillSession: session });
    return { schemaName, name };
  };
  const sold = async (amount = 400) =>
    byTill('SalesInvoice', await c.sale(amount));
  const judged = async (
    d: { schemaName: string; name: string },
    asked: { at: string; id: string } | null = null
  ) => {
    const doc = await fyo.doc.getDoc(d.schemaName, d.name, {
      skipDocumentCache: true,
    });
    return {
      ...d,
      action: 'submit' as const,
      content: approvalContent(doc, 'submit'),
      posting: () => [],
      asked,
    };
  };
  const sums = async (documents: Any[]) =>
    (await judge(fyo, (await rulesInForce(fyo))!, documents)).map(
      (j) => j.applies[0]?.together?.sum ?? null
    );
  const keptFor = async (d: Any) =>
    (await countedColumns(fyo, [d]))[0].countedFor;

  const all = [await judged(await sold()), await judged(await sold())];
  t.deepEqual(await sums(all), [null, null], 'sales are not added up');
  t.equal(await keptFor(all[0]), '["till:Buyer"]');
  const taken = async (more: Any = {}) =>
    judged(await byTill('Payment', await c.payment('Receive', 400, more)));
  t.deepEqual(
    await sums([await taken(), await taken()]),
    [null, null],
    'nor what was received for them'
  );
  const paidBack = async () =>
    judged(
      await byTill('Payment', await c.payment('Pay', 300, { party: 'Buyer' }))
    );
  const refunds = [await paidBack(), await paidBack()];
  t.deepEqual(await sums(refunds), [null, '600.00'], 'money paid back is');
  t.equal(await keptFor(refunds[0]), '["party:Buyer"]');
  const known = [];
  for (let i = 0; i < 2; i++)
    known.push(
      await judged(
        await byTill('SalesInvoice', await c.sale(400, { party: 'Regular' }))
      )
    );
  t.deepEqual(await sums(known), [null, '800.00'], 'a known customer’s are');

  // Posted by a till without a request, before there were any.
  const early = await sold();
  const posted = (submitted: boolean) =>
    c.knex('SalesInvoice').where({ name: early.name }).update({ submitted });
  await posted(true);

  // An ordinary sale stands with ordinary ones only.
  const plain = await c.sale(300);
  const ordinary = await judged({ schemaName: 'SalesInvoice', name: plain });
  t.deepEqual(await sums([...all, ordinary]), [null, null, null]);

  // As it was when it was asked for, whoever the till's customer is now.
  const id = await c.ask(plain);
  const at = { at: new Date().toISOString(), id };
  const keep = (key: string) =>
    c
      .knex('AgentApproval')
      .where({ name: id })
      .update({ countedFor: JSON.stringify([key]) });
  await keep('till:Buyer');
  const next = await c.ask(await c.sale(300));
  t.equal(await of(c, next), 'none', 'kept as a till’s: counts for nobody');
  await tillFor(c, 'Main till', 'Regular');
  t.deepEqual(
    await sums([await judged({ schemaName: 'SalesInvoice', name: plain }, at)]),
    [null],
    'and stands alone, after the default customer changed'
  );
  await tillFor(c, 'Main till', 'Buyer');
  await keep('party:Buyer');
  t.equal(await of(c, next), `600.00: ${plain}`);
  const later = { at: new Date(Date.now() + 1000).toISOString(), id };
  await byTill('SalesInvoice', plain);
  t.equal(
    (
      await sums([
        await judged({ schemaName: 'SalesInvoice', name: plain }, later),
      ])
    )[0],
    '600.00',
    'kept as the party’s: added up, though a till’s now'
  );
  await posted(false);
});

withCompany('359: no agent tool makes a till document', async (t, c) => {
  const takes = Object.values(AGENT_TOOLS)
    .filter((tool) => tool.kind === 'write')
    .filter((tool) => /"(tillSession|isPOS)"/.test(JSON.stringify(tool.input)))
    .map((tool) => tool.name);
  t.deepEqual(takes, [], 'no write tool takes either field');

  await tillFor(c, 'Main till', 'Buyer');
  const { session } = await openTillSession(c.fyo, {
    till: 'Main till',
    cashier: 'Lan',
    openingCount: [{ denomination: '100', count: 1 }],
  });
  const name = await c.sale(400);
  await c.decide(await c.ask(name));
  await c.post(name);
  await c
    .knex('SalesInvoice')
    .where({ name })
    .update({ tillSession: session, isPOS: true });
  await (await c.fyo.doc.getDoc('SalesInvoice', name)).load();
  t.equal(
    await told(() =>
      c.tool('create_draft_credit_note', {
        invoiceType: 'SalesInvoice',
        invoice: name,
        date: '2026-03-02',
        returnReason: 'made up',
      })
    ),
    'BUSINESS_RULE_VIOLATION',
    'a till sale is only returned at a till'
  );
  const cash = await c.leaf({ accountType: 'Cash' });
  const paid = await c.tool('create_draft_payment', {
    invoiceType: 'SalesInvoice',
    invoice: name,
    date: '2026-03-02',
    amount: '400.00',
    paymentMethod: 'Cash',
    cashAccount: cash,
  });
  const [row] = await c.knex('Payment').where({ name: paid.payment.name });
  t.equal(row.tillSession ?? null, null, 'its payment is not the till’s');
});

withCompany('359: old requests that can’t be read', async (t, c) => {
  const texts = [
    'x',
    '5',
    'null',
    '[]',
    '{"action":"cancel"}',
    '{"accounts":[null,7]}',
    '{"party":"Seller","amount":{}}',
  ];
  const [cash, expense] = [
    await c.leaf({ accountType: 'Cash' }),
    await c.leaf({ rootType: 'Expense' }),
  ];
  const ids: string[] = [];
  for (const snapshot of texts) {
    const entry = await c.journal([expense, 10, 0], [cash, 0, 10]);
    const id = await c.ask(entry, 'JournalEntry');
    ids.push(id);
    await c
      .knex('AgentApproval')
      .where({ name: id })
      .update({ snapshot, posting: ids.length % 2 ? '{}' : '[null]' });
  }
  const fine = await c.payment('Pay', 300);
  await c.ask(fine, 'Payment');
  await c.rules(week(c, MONEY));
  const kept = await c.knex('AgentApproval').whereIn('name', ids);
  t.deepEqual(
    kept.map((r: Any) => r.countedAmount),
    texts.map(() => null),
    'the rules are saved, and their amounts stay empty'
  );
  // Issue 375: these entries pay out of the cash account, so they are
  // payments made too. One kept without a posting that can be read counts
  // as above every limit with the party's payments, never as nothing.
  const next = await c.ask(await c.payment('Pay', 300), 'Payment');
  t.equal(
    (await of(c, next)).split(': ')[0],
    'null',
    'an entry whose posting can’t be read is above every limit'
  );
  t.ok((await of(c, next)).includes(fine), 'the others are counted');
});

withCompany('359: a batch says what was added up', async (t, c) => {
  await c.rules(week(c, SALE));
  const names = [await c.sale(400), await c.sale(300), await c.sale(600)];
  const { id, rulesApply } = await c.askAll(...names);
  t.equal(rulesApply.length, 1);
  t.equal(
    rulesApply[0].together?.sum,
    '700.00',
    'the last that has it, not one above the amount by itself'
  );
  t.equal(rulesApply[0].of?.name, names[1]);

  // Taken up again after a break, when nobody can approve it any more.
  const items = names.map((name) => ({
    schemaName: 'SalesInvoice' as const,
    name,
  }));
  await c.knex('AgentApprovalBatchItem').where({ batch: id }).delete();
  const resume = () =>
    requestBatchApproval(c.fyo, {
      documents: items,
      agentId: 'agent-1',
      reason: 'test',
      key: 'resume-359-abcdefgh',
      resumeId: id,
    });
  await c.knex('ApproverCredential').where({ name: c.lan }).delete();
  t.equal(
    await told(resume),
    'BUSINESS_RULE_VIOLATION NOBODY_CAN_APPROVE',
    'the agent is told'
  );
});

withCompany(
  '359: decided by the right person before the rules',
  async (t, c) => {
    const [one, two] = [await c.sale(300), await c.sale(300)];
    for (const name of [one, two]) await c.decide(await c.ask(name), c.lan);
    await c.rules(week(c, SALE));
    await c.post(one);
    t.equal(
      await told(() => c.post(two)),
      'APPROVAL_RULES_NOT_MET BEFORE_RULES',
      'together asks again, as an amount does'
    );
  }
);
