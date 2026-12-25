/**
 * Issue 359, part 3: `together`. A document that stays below a rule's amount
 * by itself, but not with the same party's before it, needs whoever the rule
 * names (agent-tools/ruleTogether.ts).
 *
 * All names and figures are made up (shared rule 9).
 */
import { recordApprovalEvent } from '../approvalEvents';
import { judge, rulesInForce } from '../ruleJudgement';
import { MAX_TOGETHER_DOCUMENTS } from '../ruleTogether';
import type { Company } from './rulesCompany359';
import { refusal, rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAY = { schemaName: 'Payment', action: 'submit', paymentType: 'pay' };
const week = (approvers: string[], above: string, ...kinds: Any[]) => ({
  ...rule(approvers, above, ...(kinds.length ? kinds : [PAY])),
  together: 7,
});
const on = (day: string) => ({ date: new Date(day) });

/** Payments under R1 (above 500 only Lan), with what is asked of each. */
function pays(c: Company) {
  const ask = async (name: string) =>
    (await c.request(name, 'Payment')).approval as Any;
  const pay = async (amount: number, more: Any = {}) => {
    const name = await c.payment('Pay', amount, more);
    return { name, id: (await ask(name)).id as string };
  };
  /** Which rule applies, and with which documents: "R1 600.00: PAY-1001". */
  const of = async (id: string) => {
    const [applies] = ((await c.view(id)).rulesApply ?? []) as Any[];
    if (!applies) return 'none';
    const { together } = applies;
    return together
      ? `${applies.rule} ${together.sum}: ${together.documents
          .map((d: Any) => `${d.name} ${d.state}`)
          .sort()
          .join(', ')}`
      : applies.rule;
  };
  const set = (id: string, columns: Any) =>
    c.knex('AgentApproval').where({ name: id }).update(columns);
  return { ask, pay, of, set };
}

withCompany('359: two payments to one party', async (t, c) => {
  const { pay, of } = pays(c);
  await c.rules(week([c.lan], '500'));
  const one = await pay(300);
  t.equal(await of(one.id), 'none', 'the first stays within the limit');
  const two = await pay(300);
  const view = await c.view(two.id);
  t.deepEqual(view.rulesApply, [
    {
      rule: 'R1',
      above: '500',
      approvers: [c.lan],
      together: {
        days: 7,
        by: 'party',
        of: 'Seller',
        sum: '600.00',
        count: 1,
        documents: [
          {
            schemaName: 'Payment',
            name: one.name,
            action: 'submit',
            amount: '300.00',
            state: 'pending',
          },
        ],
      },
    },
  ]);
  t.deepEqual(view.whoCanApprove, [{ id: c.lan, name: 'Lan' }]);
  t.equal(await of(one.id), 'none', 'the first is not judged with a later one');

  const e = await refusal(() => c.decide(two.id));
  t.equal(e.code, 'RULE_NOT_MET');
  t.ok(
    e.message.includes(
      `together with ${one.name}, also Seller, dated or asked for within 7 days of it: $ 600.00`
    ),
    e.message
  );
  await c.decide(two.id, c.lan);
  await c.post(two.name, 'Payment');
  t.ok(await c.posted(two.name, 'Payment'), 'the second, approved first');
  t.equal(await of(one.id), 'none', 'changes nothing for the first');
  await c.decide(one.id);
  await c.post(one.name, 'Payment');
  t.ok(await c.posted(one.name, 'Payment'), 'which the owner approves');

  const three = await pay(100);
  t.equal(
    await of(three.id),
    `R1 700.00: ${one.name} posted, ${two.name} posted`,
    'what is posted counts'
  );
  await c.tool('create_party', { name: 'Other Seller', role: 'Supplier' });
  const other = await pay(300, { party: 'Other Seller' });
  t.equal(await of(other.id), 'none', 'another party has its own sum');
  const received = await c.payment('Receive', 300, {});
  t.equal(
    await of(await c.ask(received, 'Payment')),
    'none',
    'money in is no kind of this rule'
  );
});

withCompany('359: each rule adds up its own kinds', async (t, c) => {
  const { pay } = pays(c);
  const both = { schemaName: 'Payment', action: 'submit' };
  await c.rules(week([c.lan], '500'), week([c.minh], '500', both));
  await c.ask(await c.payment('Receive', 300), 'Payment');
  const { id } = await pay(300, { party: 'Buyer' });
  t.deepEqual(
    (await c.view(id)).rulesApply.map((r: Any) => r.rule),
    ['R2'],
    'money in and out for the one, only money out for the other'
  );
});

withCompany('359: in the order they were asked for', async (t, c) => {
  const { ask, pay, of, set } = pays(c);
  await c.rules(week([c.lan], '500'));
  let one = await pay(300);
  const two = await pay(300);
  t.equal(await of(two.id), `R1 600.00: ${one.name} pending`);
  await c.decide(one.id, 'owner', 'reject');
  t.equal(await of(two.id), 'none', 'a rejected one counts no more');
  await c.decide(two.id);

  one = await pay(300);
  t.equal(await of(one.id), `R1 600.00: ${two.name} approved`);
  // Asked for again, changed: now it is the later one.
  const three = await pay(150);
  t.equal(
    await of(three.id),
    `R1 750.00: ${two.name} approved, ${one.name} pending`
  );
  const doc = await c.fyo.doc.getDoc('Payment', one.name);
  await doc.setAndSync('amount', c.fyo.pesa(250));
  const again = (await ask(one.name)).id as string;
  t.notEqual(again, one.id);
  t.equal(await of(three.id), 'none', 'the first request is replaced');
  t.equal(
    await of(again),
    `R1 700.00: ${two.name} approved, ${three.name} pending`,
    'and the new one is judged with those asked for meanwhile'
  );

  // The same moment.
  const created = '2026-06-01T08:00:00.000Z';
  await c.knex('AgentApproval').update({ created, status: 'rejected' });
  await set(two.id, { status: 'pending' });
  await set(again, { status: 'pending' });
  t.equal(await of(two.id), 'none');
  t.equal(
    await of(again),
    `R1 550.00: ${two.name} pending`,
    'of two asked for at the same moment, exactly one is the later'
  );

  await recordApprovalEvent(c.fyo, {
    approval: two.id,
    kind: 'lapsed',
    schemaName: 'Payment',
    name: two.name,
    code: null,
    message: null,
    agentId: null,
    callKey: null,
  });
  t.equal(await of(again), 'none', 'a lapsed one counts no more');
  await c.knex('AgentApprovalEvent').del();
  t.notEqual(await of(again), 'none');
  await c.knex('Payment').where({ name: two.name }).del();
  t.equal(await of(again), 'none', 'nor does a deleted draft');
});

withCompany('359: within the days, by date or by request', async (t, c) => {
  const { pay, of, set } = pays(c);
  await c.rules(week([c.lan], '500'));
  const at = (id: string, day: string) =>
    set(id, { created: `${day}T08:00:00.000Z` });
  const one = await pay(300, on('2026-03-02'));
  const two = await pay(300, on('2026-03-10'));
  const counts = `R1 600.00: ${one.name} pending`;
  t.equal(await of(two.id), counts, '8 days apart, but asked for the same day');
  await at(one.id, '2026-06-01');
  await at(two.id, '2026-06-08');
  t.equal(await of(two.id), counts, 'asked for 7 days apart');
  await at(two.id, '2026-06-09');
  t.equal(await of(two.id), 'none', '8 days apart by both');
  const near = await pay(300, on('2026-03-09'));
  await at(near.id, '2026-08-01');
  t.equal(
    await of(near.id),
    `R1 900.00: ${one.name} pending, ${two.name} pending`,
    'dated 7 days after the one and a day before the other'
  );

  await c.rules({ ...week([c.lan], '500'), together: 0 });
  t.equal(await of(near.id), 'none', 'with 0 days, each by itself');
});

withCompany('359: documents of one batch', async (t, c) => {
  const sales = { schemaName: 'SalesInvoice', action: 'submit' };
  await c.rules(week(['owner', c.lan], '500', sales), week([c.lan], '700'));
  await c.rules(week([c.lan], '500', sales));
  const names = [await c.sale(200), await c.sale(200), await c.sale(200)];
  const batch = await c.askAll(...names);
  t.equal(batch.rulesApply[0].together.sum, '600.00');
  t.equal(batch.rulesApply[0].of.name, names[2], 'the third brings it over');
  t.deepEqual(batch.whoCanApprove, [{ id: c.lan, name: 'Lan' }]);
  t.equal((await c.askAll(...names)).id, batch.id, 'asked again: the same one');
  t.equal(await told(() => c.decideAll(batch.id)), 'RULE_NOT_MET');
  await c.decideAll(batch.id, c.lan);
  await c.tool('submit_batch', { batchId: batch.id });
  for (const name of names) t.ok(await c.posted(name), `${name} posted`);
  const next = await c.view(await c.ask(await c.sale(10)));
  t.equal(next.rulesApply[0].together.sum, '610.00', 'and they count after it');
  t.equal(next.rulesApply[0].together.count, 3);
});

withCompany('359: from before the rule', async (t, c) => {
  const { pay, of, set } = pays(c);
  const one = await pay(300);
  const two = await pay(300);
  await c.decide(one.id);
  await c.decide(two.id);
  const columns = async (id: string) =>
    (
      await c
        .knex('AgentApproval')
        .where({ name: id })
        .select('countedFor', 'countedAmount', 'countedDate', 'countedAs')
    )[0];
  t.equal(
    (await columns(one.id)).countedDate,
    null,
    'nothing kept without rules'
  );
  await c.rules(week([c.lan], '500'));
  t.deepEqual(
    await columns(one.id),
    {
      countedFor: '["party:Seller"]',
      countedAmount: '300.00',
      countedDate: '2026-03-02',
      countedAs: 'pay',
    },
    'the first rules count what was asked for before'
  );
  await c.post(one.name, 'Payment');
  t.ok(await c.posted(one.name, 'Payment'), 'the first posts');
  t.equal(
    await told(() => c.post(two.name, 'Payment')),
    'APPROVAL_RULES_NOT_MET BEFORE_RULES',
    'the second needs Lan now'
  );
  const again = await c.request(two.name, 'Payment');
  t.notEqual(again.approval.id, two.id, 'and is asked for again');
  await c.decide(again.approval.id, c.lan);

  // Asked for by a Pacioli from before issue 359, in a company with rules.
  const three = await pay(10);
  const sum = await of(three.id);
  t.equal(sum, `R1 610.00: ${one.name} posted, ${two.name} approved`);
  await c.knex('AgentApproval').update({
    countedFor: null,
    countedAmount: null,
    countedDate: null,
    countedAs: null,
  });
  t.equal(await of(three.id), sum, 'what they count is worked out');
  t.equal((await columns(one.id)).countedDate, null, 'reading writes nothing');

  // Other rules after the decision: judged with those before it again.
  const four = await pay(10, { party: 'Buyer' });
  await set(four.id, { created: '2020-01-01T00:00:00.000Z' });
  await c.rules(week([c.minh], '500'));
  t.equal(
    await told(() => c.post(two.name, 'Payment')),
    'APPROVAL_RULES_NOT_MET NOT_MET',
    'Lan is no longer in the list'
  );
});

withCompany('359: posted without a request', async (t, c) => {
  const { pay, of, set } = pays(c);
  await c.rules(week([c.lan], '500'));
  const one = await pay(300, on('2026-03-02'));
  await c.decide(one.id);
  await c.post(one.name, 'Payment');
  // As if it came with the books: posted, and never asked for.
  await set(one.id, { referenceName: 'PAY-NONE' });
  const two = await pay(300, on('2026-03-09'));
  t.equal(await of(two.id), `R1 600.00: ${one.name} posted`);
  const far = await pay(300, { ...on('2026-03-20'), party: 'Buyer' });
  t.equal(await of(far.id), 'none');
  await c.decide(two.id, 'owner', 'reject');
  const three = await pay(300, on('2026-03-10'));
  t.equal(await of(three.id), 'none', 'by its date alone, not when it came in');

  const order = async (rate: number) =>
    (
      await c.tool('create_draft_purchase_order', {
        party: 'Seller',
        date: '2026-03-02',
        items: [
          { item: 'Service', quantity: 1, rate: `${rate}.00`, tax: null },
        ],
      })
    ).name as string;
  await c.rules(
    week([c.lan], '500', { schemaName: 'PurchaseOrder', action: 'confirm' })
  );
  const [first, second] = [await order(300), await order(300)];
  await c.tool('confirm_order', { order: first });
  t.equal(
    await told(() => c.tool('confirm_order', { order: second })),
    'APPROVAL_REQUIRED',
    'a second order that brings it over the limit is signed off'
  );
  const id = await c.ask(second, 'PurchaseOrder', { action: 'confirm' });
  t.equal(await of(id), `R1 600.00: ${first} posted`);
  t.equal(await told(() => c.decide(id)), 'RULE_NOT_MET');
  await c.decide(id, c.lan);
  await c.tool('confirm_order', { order: second });
});

withCompany('359: whose documents are added up', async (t, c) => {
  const { pay, of } = pays(c);
  const cash = await c.leaf({ accountType: 'Cash' });
  const bank = await c.leaf({ accountType: 'Bank' });
  const [expense, income] = [
    await c.leaf({ rootType: 'Expense' }),
    await c.leaf({ rootType: 'Income' }),
  ];
  const entries = { schemaName: 'JournalEntry', action: 'submit' };
  await c.rules(week([c.lan], '500', entries));
  const entry = async (...rows: [string, number, number][]) => {
    const name = await c.journal(...rows);
    return { name, id: await c.ask(name, 'JournalEntry') };
  };
  const one = await entry([expense, 300, 0], [cash, 0, 300]);
  const none = await entry([expense, 300, 0], [income, 0, 300]);
  t.equal(await of(none.id), 'none', 'no bank or cash account in it');
  const byBank = await entry([expense, 300, 0], [bank, 0, 300]);
  t.equal(await of(byBank.id), 'none', 'another account');
  const both = await entry([bank, 250, 0], [cash, 0, 250]);
  const { together } = (await c.view(both.id)).rulesApply[0];
  t.equal(together.sum, '550.00', 'a transfer counts for both');
  t.equal(together.by, 'account');

  // Stock movements, which touch no bank and have no party.
  await c.rules(
    week([c.lan], '500', { schemaName: 'StockMovement', action: 'submit' })
  );
  const movement = (name: string, amount: string, ...items: string[]) => ({
    schemaName: 'StockMovement',
    name,
    action: 'submit' as const,
    content: { date: '2026-03-02', items: items.map((item) => ({ item })) },
    posting: () => [{ account: 'x', party: null, debit: amount, credit: '0' }],
    asked: null,
  });
  const judged = await judge(c.fyo, (await rulesInForce(c.fyo))!, [
    movement('M-1', '300', 'Bolt', 'Nut'),
    movement('M-2', '300', 'Screw'),
    movement('M-3', '300', 'Nut'),
  ]);
  t.deepEqual(
    judged.map((j) => j.applies[0]?.together?.of ?? null),
    [null, null, 'Nut'],
    'by each item'
  );
});

withCompany('359: a cancel, and what was cancelled', async (t, c) => {
  const { pay, of } = pays(c);
  const cancels = { schemaName: 'Payment', action: 'cancel' };
  await c.rules(week([c.lan], '500'), week([c.minh], '500', cancels));
  const [one, two] = [await pay(300), await pay(300)];
  await c.decide(one.id);
  await c.decide(two.id, c.lan);
  await c.post(one.name, 'Payment');
  await c.post(two.name, 'Payment');
  const cancel = (name: string) => c.ask(name, 'Payment', { action: 'cancel' });
  const first = await cancel(one.name);
  t.equal(await of(first), 'none');
  await c.decide(first);
  await c.tool('cancel_document', { schemaName: 'Payment', name: one.name });
  const three = await pay(150);
  // Issue 392: money that went out goes on counting for the rule's days.
  t.equal(
    await of(three.id),
    `R1 750.00: ${one.name} cancelled, ${two.name} posted`,
    'a cancelled payment still counts, and says it was cancelled'
  );
  const second = await cancel(two.name);
  t.equal(await of(second), `R2 600.00: ${one.name} posted`, 'its cancel does');
});

withCompany(
  '392: money that came in stops counting once cancelled',
  async (t, c) => {
    const { of } = pays(c);
    const ins = { schemaName: 'Payment', action: 'submit' };
    await c.rules(week([c.lan], '500', ins));
    const asked = async (way: 'Pay' | 'Receive', amount: number) => {
      const name = await c.payment(way, amount);
      return {
        name,
        id: (await c.request(name, 'Payment')).approval.id as string,
      };
    };
    const got = await asked('Receive', 300);
    await c.decide(got.id, c.lan);
    await c.post(got.name, 'Payment');
    await c.decide(await c.ask(got.name, 'Payment', { action: 'cancel' }));
    await c.tool('cancel_document', { schemaName: 'Payment', name: got.name });
    t.equal(
      await of((await asked('Receive', 300)).id),
      'none',
      'a receipt cancelled: not added up any more'
    );
  }
);

withCompany(
  '392: a journal entry: money out still counts once cancelled, money in not',
  async (t, c) => {
    const { of } = pays(c);
    const bank = await c.leaf({ accountType: 'Bank' });
    const expense = await c.leaf({ rootType: 'Expense' });
    const income = await c.leaf({ rootType: 'Income' });
    await c.rules(
      week([c.lan], '500', { schemaName: 'JournalEntry', action: 'submit' })
    );
    const entry = async (...rows: [string, number, number][]) => {
      const name = await c.journal(...rows);
      return { name, id: await c.ask(name, 'JournalEntry') };
    };
    const postedThenCancelled = async (...rows: [string, number, number][]) => {
      const e = await entry(...rows);
      await c.decide(e.id, c.lan);
      await c.post(e.name, 'JournalEntry');
      await c.decide(await c.ask(e.name, 'JournalEntry', { action: 'cancel' }));
      await c.tool('cancel_document', {
        schemaName: 'JournalEntry',
        name: e.name,
      });
      return e;
    };
    const out = await postedThenCancelled([expense, 300, 0], [bank, 0, 300]);
    await postedThenCancelled([bank, 300, 0], [income, 0, 300]);
    const next = await entry([expense, 300, 0], [bank, 0, 300]);
    t.equal(
      await of(next.id),
      `R1 600.00: ${out.name} cancelled`,
      'paid from the bank, cancelled: counts; brought in, cancelled: not'
    );
  }
);

withCompany(
  "392: an entry whose money can't be told still counts once cancelled",
  async (t, c) => {
    const bank = await c.leaf({ accountType: 'Bank' });
    const expense = await c.leaf({ rootType: 'Expense' });
    await c.rules(
      week([c.lan], '500', { schemaName: 'JournalEntry', action: 'submit' })
    );
    const entry = async () => {
      const name = await c.journal([expense, 300, 0], [bank, 0, 300]);
      return { name, id: await c.ask(name, 'JournalEntry') };
    };
    const old = await entry();
    await c.decide(old.id);
    await c.post(old.name, 'JournalEntry');
    // As an older file has it: the request kept no posting and no amount.
    await c
      .knex('AgentApproval')
      .where({ name: old.id })
      .update({ posting: null, countedAmount: null });
    await c.decide(await c.ask(old.name, 'JournalEntry', { action: 'cancel' }));
    await c.tool('cancel_document', {
      schemaName: 'JournalEntry',
      name: old.name,
    });
    const [applies] = (await c.view((await entry()).id)).rulesApply ?? [];
    t.deepEqual(
      applies?.together?.documents?.map((d: Any) => [d.name, d.state]),
      [[old.name, 'cancelled']],
      'out not known: counts, as cancelled'
    );
  }
);

withCompany(
  '392: a payment posted in a batch still counts once cancelled',
  async (t, c) => {
    const { pay, of } = pays(c);
    await c.rules(week([c.lan], '500'));
    const name = await c.payment('Pay', 300);
    const { batch } = await c.tool('request_batch_approval', {
      documents: [{ schemaName: 'Payment', name }],
    });
    await c.decideAll(batch.id);
    await c.tool('submit_batch', { batchId: batch.id });
    t.ok(await c.posted(name, 'Payment'), 'posted by the batch');
    const item = await c
      .knex('AgentApprovalBatchItem')
      .where({ referenceName: name, batch: batch.id })
      .first();
    t.ok(item?.consumedAt, "the batch's item records that it posted");
    await c.decide(await c.ask(name, 'Payment', { action: 'cancel' }));
    await c.tool('cancel_document', { schemaName: 'Payment', name });
    t.equal(
      await of((await pay(300)).id),
      `R1 600.00: ${name} cancelled`,
      'cancelled since: still counts'
    );
  }
);

withCompany('359: too many to add up', async (t, c) => {
  const { pay, set } = pays(c);
  await c.rules(week([c.lan], '500'));
  const one = await pay(1);
  const [row] = await c.knex('AgentApproval').where({ name: one.id });
  const more = Array.from({ length: MAX_TOGETHER_DOCUMENTS }, (_, i) => ({
    ...row,
    name: `APR-X${i}`,
  }));
  await c.knex.batchInsert('AgentApproval', more, 20);
  await set(one.id, { status: 'pending' });
  const name = await c.payment('Pay', 1);
  const { approval } = await c.request(name, 'Payment');
  const { together } = approval.rulesApply[0];
  t.equal(together.reason, 'TOGETHER_TOO_MANY');
  t.equal(together.sum, null, 'they count as above the limit');
  t.deepEqual(approval.whoCanApprove, [{ id: c.lan, name: 'Lan' }]);
  const e = await refusal(() => c.decide(approval.id));
  t.equal(e.code, 'RULE_NOT_MET', 'the owner, whom the rule does not name');
  t.match(e.message, /too many to add up, so they count as above the limit/);
  await c.decide(approval.id, c.lan);
});
