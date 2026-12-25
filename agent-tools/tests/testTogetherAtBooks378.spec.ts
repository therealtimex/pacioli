/**
 * Issue 378, A.2: documents added up (`together`) count at the books' rate of
 * the one that is judged, also those whose request kept a smaller amount. All
 * names and figures are made up (shared rule 9).
 */
import { JE, PAID, RECEIVED, setUp } from './euroCompany378';
import type { Company } from './rulesCompany359';
import { DAY, rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const week = (...kinds: Any[]) => ({
  ...rule(['owner'], '1000', ...kinds),
  together: 7,
});

/** What the rules say of a request, with those it is added up with. */
const asked = async (c: Company, name: string, schemaName = JE, more = {}) => {
  const { approval } = await c.request(name, schemaName, more);
  const { together } = approval.rulesApply?.[0] ?? {};
  return {
    id: approval.id as string,
    rules: (approval.rulesApply ?? []).map((r: Any) => r.rule as string),
    sum:
      together?.sum === undefined
        ? undefined
        : together.sum && Number(together.sum),
    of: (together?.documents ?? []).map((d: Any) => [
      d.name,
      d.amount && Number(d.amount),
      ...(d.why ? [d.why] : []),
    ]),
  };
};
/** As if it came with the books: posted, and never asked for. */
const unasked = (c: Company, id: string) =>
  c.fyo.db.update('AgentApproval', { name: id, referenceName: 'NONE' });

withCompany('378: bills at a false rate add up', async (t, c) => {
  const { thirty } = await setUp(c);
  await thirty();
  await c.tool('create_party', {
    name: 'Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });
  const euro = (total: number, exchangeRate: string) =>
    c.sale(total, { party: 'Euro Buyer', exchangeRate });
  await c.rules(week());
  const low = await euro(30, '0.01');
  const first = await asked(c, low, 'SalesInvoice');
  t.deepEqual(first.rules, [], '900 at the books’ rate: below by itself');
  const second = await asked(c, await euro(10, '30'), 'SalesInvoice');
  t.deepEqual(
    [second.rules, second.sum, second.of],
    [['R1'], 1200, [[low, 900, 'BOOKS_RATE']]],
    'with the 900, not with the 0.30 its request kept'
  );
  await c.decide(second.id, 'owner', 'reject');
  await c.decide(first.id, c.lan);
  await c.post(low);
  await unasked(c, first.id);
  const third = await asked(c, await euro(10, '30'), 'SalesInvoice');
  t.deepEqual(
    [third.rules, third.sum, third.of],
    [['R1'], 1200, [[low, 900, 'BOOKS_RATE']]],
    'also when it was posted without a request'
  );
});

withCompany('378: entries at a false rate add up', async (t, c) => {
  const { income, entry, eur, usd, thirty } = await setUp(c);
  await thirty();
  await c.rules(week(RECEIVED));
  const into = (n: number, rate: string, worth: string) =>
    entry(eur('Bank EUR', 'Debit', n, rate), usd(income, 'credit', worth));
  const low = await into(20, '0.01', '0.20');
  const first = await asked(c, low);
  t.deepEqual(first.rules, [], '600 at the books’ rate');
  const second = await asked(c, await into(20, '30', '600'));
  t.deepEqual(
    [second.rules, second.sum, second.of],
    [['R1'], 1200, [[low, 600, 'BOOKS_RATE']]]
  );
  await c.decide(second.id, 'owner', 'reject');
  await c.decide(first.id, c.lan);
  await c.post(low, JE);
  const posted = await asked(c, await into(19, '30', '570'));
  t.deepEqual([posted.rules, posted.sum], [['R1'], 1170], 'once it posted');
  await c.decide(posted.id, 'owner', 'reject');
  await unasked(c, first.id);
  const third = await asked(c, await into(18, '30', '540'));
  t.deepEqual(
    [third.rules, third.sum, third.of],
    [['R1'], 1140, [[low, 600, 'BOOKS_RATE']]],
    'also when it was posted without a request'
  );
});

withCompany('378: one that nothing posted of adds up', async (t, c) => {
  const { expense, cash, income, entry, eur, usd, thirty } = await setUp(c);
  await thirty();
  await c.rules(week(RECEIVED));
  const none = await entry(
    eur('Bank EUR', 'Debit', 20, '0.00001'),
    usd(expense, 'debit', 5),
    usd(cash, 'credit', 5)
  );
  t.deepEqual((await asked(c, none)).rules, []);
  const next = await asked(
    c,
    await entry(eur('Bank EUR', 'Debit', 20, '30'), usd(income, 'credit', 600))
  );
  t.deepEqual([next.rules, next.sum], [['R1'], 1200]);
});

withCompany('378: after one that took more than held', async (t, c) => {
  const { income, expense, entry, post, eur, usd, thirty } = await setUp(c);
  await thirty();
  const into = (n: number) =>
    entry(eur('Bank EUR', 'Debit', n, '30'), usd(income, 'credit', n * 30));
  const out = (n: number) =>
    entry(usd(expense, 'debit', n * 30), eur('Bank EUR', 'Credit', n, '30'));
  await post(await into(10));
  // On two of its lines, so what it held is what it held before both.
  await post(
    await entry(
      usd(expense, 'debit', 210),
      eur('Bank EUR', 'Credit', 4, '30'),
      eur('Bank EUR', 'Credit', 3, '30')
    )
  );
  await c.rules(week(PAID));
  t.deepEqual((await asked(c, await out(1))).rules, [], '7 of 10 were taken');
  const beyond = await asked(c, await out(8));
  t.deepEqual(beyond.rules, ['R1'], '8 of the 3 left');
  await c.decide(beyond.id);
  const waiting = await asked(c, await out(1));
  t.equal(waiting.sum, null, 'while it waits to post');
  const [name] = waiting.of.find((d: Any) => d[2] === 'MORE_THAN_HELD') ?? [];
  t.ok(name, 'and it says which');
  await c.decide(waiting.id, 'owner', 'reject');
  await c.post(name, JE);
  await post(await into(100));
  const later = await asked(c, await out(1));
  t.deepEqual(
    [later.sum, later.of.find((d: Any) => d[0] === name)],
    [null, [name, null, 'MORE_THAN_HELD']],
    'also once the account holds enough again'
  );
  await unasked(c, beyond.id);
  const unknown = await asked(c, await out(1));
  t.deepEqual(
    unknown.of.find((d: Any) => d[0] === name),
    [name, null, 'MORE_THAN_HELD'],
    'also without its request'
  );
});

withCompany('378: with one in a currency without a rate', async (t, c) => {
  const { cash, expense, account, entry, eur, usd, thirty } = await setUp(c);
  await thirty();
  await account('Bank GBP', 'Bank Accounts', 'GBP');
  await c.rules(week({ schemaName: JE, action: 'submit' }));
  const pounds = await entry(
    eur('Bank GBP', 'Debit', 1, '35'),
    usd(cash, 'credit', 35)
  );
  await c.ask(pounds, JE);
  const next = await asked(
    c,
    await entry(usd(expense, 'debit', 10), usd(cash, 'credit', 10))
  );
  t.deepEqual(
    [next.rules, next.sum, next.of[0]],
    [['R1'], null, [pounds, null, 'NO_BOOKS_RATE']],
    'it can’t be added up, so above every limit'
  );
});

withCompany('378: orders at a false rate add up', async (t, c) => {
  const { thirty } = await setUp(c);
  await thirty();
  await c.tool('create_party', {
    name: 'Euro Seller',
    role: 'Supplier',
    currency: 'EUR',
  });
  await c.rules(week({ schemaName: 'PurchaseOrder', action: 'confirm' }));
  const order = async (total: number, exchangeRate: string) =>
    (
      await c.tool('create_draft_purchase_order', {
        party: 'Euro Seller',
        date: DAY,
        exchangeRate,
        items: [
          { item: 'Service', quantity: 1, rate: `${total}.00`, tax: null },
        ],
      })
    ).name as string;
  const low = await order(30, '0.01');
  await c.tool('confirm_order', { order: low });
  const next = await order(10, '30');
  t.equal(
    await told(() => c.tool('confirm_order', { order: next })),
    'APPROVAL_REQUIRED',
    'the second is signed off'
  );
  const { sum, of } = await asked(c, next, 'PurchaseOrder', {
    action: 'confirm',
  });
  t.deepEqual([sum, of], [1200, [[low, 900, 'BOOKS_RATE']]]);
});

withCompany('378: a bill split in ten in one batch', async (t, c) => {
  const { thirty } = await setUp(c);
  await thirty();
  await c.tool('create_party', {
    name: 'Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });
  await c.rules(week());
  const names: string[] = [];
  for (let i = 0; i < 10; i++)
    names.push(await c.sale(10, { party: 'Euro Buyer', exchangeRate: '0.01' }));
  const { batch } = await c.tool('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
  });
  t.deepEqual(
    batch.whoCanApprove.map((p: { id: string }) => p.id),
    ['owner'],
    'ten of 10 EUR are 3,000 at the books’ rate, not 1'
  );
  const last = batch.rulesApply[0].together;
  t.ok(Number(last.sum) > 1000, `added up: ${String(last.sum)}`);
});

/** Issue 392: money that went out goes on counting when it is cancelled. */
const cancelled = async (c: Company, id: string, name: string) => {
  await c.decide(id);
  await c.post(name, JE);
  await c.decide(await c.ask(name, JE, { action: 'cancel' }));
  await c.tool('cancel_document', { schemaName: JE, name });
};
const states = async (c: Company, id: string) =>
  ((await c.view(id)).rulesApply?.[0]?.together?.documents ?? []).map(
    (d: Any) => [d.name, d.state]
  );
for (const [kind, by] of [
  [PAID, 'payments'],
  [{ schemaName: JE, action: 'submit' }, 'journal entries'],
] as const)
  withCompany(`378: paid at a false rate, cancelled: ${by}`, async (t, c) => {
    const { cash, entry, eur, usd, thirty } = await setUp(c);
    const from = await thirty();
    await c.rules(week(kind));
    const pay = (rate: string, worth: string) =>
      entry(eur('Euro Loan', 'Debit', 20, rate), usd(cash, 'credit', worth));
    const low = await pay('0.01', '0.20');
    const first = await asked(c, low);
    t.deepEqual(first.rules, [], '600 at the books’ rate');
    await cancelled(c, first.id, low);
    const next = await asked(c, await pay('30', '600'));
    t.deepEqual(
      [next.rules, next.sum, next.of],
      [
        ['R1'],
        1230,
        [
          [low, 600, 'BOOKS_RATE'],
          [from, 30],
        ],
      ],
      'it counts on, at the books’ rate and not for its 0.20'
    );
    t.deepEqual(await states(c, next.id), [
      [low, 'cancelled'],
      [from, 'posted'],
    ]);
  });

for (const kind of [PAID, { schemaName: JE, action: 'submit' }])
  withCompany(
    `378: nothing posted of it, cancelled: ${kind.schemaName}`,
    async (t, c) => {
      const { expense, income, entry, post, eur, usd, thirty } = await setUp(c);
      await thirty();
      const tiny = '0.00001';
      const beside = [usd(expense, 'debit', 5), usd(income, 'credit', 5)];
      await post(
        await entry(
          eur('Bank EUR', 'Debit', 3000, tiny),
          usd(income, 'credit', '0.03')
        )
      );
      await c.rules(week(kind));
      const out = await entry(eur('Bank EUR', 'Credit', 20, tiny), ...beside);
      const first = await asked(c, out);
      await cancelled(c, first.id, out);
      const next = await asked(
        c,
        await entry(
          usd(expense, 'debit', 600),
          eur('Bank EUR', 'Credit', 20, '30')
        )
      );
      t.deepEqual(next.rules, ['R1'], 'the 20 EUR it took still count');
      t.deepEqual(
        next.of.filter((d: Any) => d[0] === out),
        [
          kind === PAID
            ? [out, null, 'MORE_THAN_HELD']
            : [out, 605, 'BOOKS_RATE'],
        ],
        'at the books’ rate, or as more than held: it left no ledger row'
      );
    }
  );

withCompany('378: took more than held, cancelled', async (t, c) => {
  const { income, expense, entry, post, eur, usd, thirty } = await setUp(c);
  await thirty();
  const into = (n: number) =>
    entry(eur('Bank EUR', 'Debit', n, '30'), usd(income, 'credit', n * 30));
  const out = (n: number) =>
    entry(usd(expense, 'debit', n * 30), eur('Bank EUR', 'Credit', n, '30'));
  await post(await into(3));
  await c.rules(week(PAID));
  const beyond = await out(8);
  await cancelled(c, (await asked(c, beyond)).id, beyond);
  await post(await into(100));
  const next = await asked(c, await out(1));
  t.deepEqual(
    [next.sum, next.of],
    [null, [[beyond, null, 'MORE_THAN_HELD']]],
    'as above every limit, also with enough there since'
  );
  t.deepEqual(await states(c, next.id), [[beyond, 'cancelled']]);
});

/** `foreignContents` leaves out what names the company's currency. */
withCompany('378: a document names one currency, once', async (t, c) => {
  const { fyo } = c;
  const totals = ['SalesInvoice', 'PurchaseInvoice', 'PurchaseOrder'];
  for (const schemaName of totals) {
    const { fields } = fyo.schemaMap[schemaName]!;
    t.ok(
      fields.some((f) => f.fieldname === 'currency'),
      `${schemaName} has a currency`
    );
    for (const f of fields as Any[]) {
      if (f.fieldtype !== 'Table') continue;
      const rows = fyo.schemaMap[f.target]!.fields.map((r) => r.fieldname);
      t.notOk(rows.includes('currency'), `${schemaName}.${f.fieldname}: none`);
    }
  }
  await setUp(c);
  await c.tool('create_party', {
    name: 'Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });
  const name = await c.sale(10, { party: 'Euro Buyer', exchangeRate: '30' });
  const { approval } = await c.request(name);
  const { snapshot } = await c
    .knex('AgentApproval')
    .where({ name: approval.id })
    .first();
  t.deepEqual(
    String(snapshot).match(/"currency":"[^"]*"/g),
    ['"currency":"EUR"'],
    'in what is kept with its request too'
  );
});
