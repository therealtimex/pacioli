/**
 * Issue 378, B: a foreign document's rate beside the books' rate, on its
 * request and in a batch, before anybody approves it. All names and figures
 * are made up (shared rule 9); the company is in USD.
 */
import { withForeignLines } from '../foreignLines';
import { invokeAgentTool } from '../invoke';
import { JE, setUp } from './euroCompany378';
import type { Company } from './rulesCompany359';
import { DAY, rule, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const euroSales = async (c: Company) => {
  await c.tool('create_party', {
    name: 'Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });
  return (total: number, exchangeRate: string) =>
    c.sale(total, { party: 'Euro Buyer', exchangeRate });
};
const read = async (c: Company, tool: string, id: string) =>
  (await invokeAgentTool(c.fyo, tool, { id })).result as Any;
const checkOf = async (c: Company, name: string, schemaName?: string) => {
  const { approval } = await c.request(name, schemaName);
  const seen = await read(c, 'get_approval', approval.id);
  return { id: approval.id as string, asked: approval.rateCheck, seen };
};
const short = (all: Any[] | undefined) =>
  (all ?? []).map((r) => [
    r.currency,
    r.own.perOne,
    r.books?.perOne ?? null,
    r.direction ?? null,
  ]);

withCompany('378: both rates, without rules', async (t, c) => {
  const { entry, eur, usd, cash, thirty } = await setUp(c);
  const euro = await euroSales(c);
  const first = await checkOf(c, await euro(1, '30'));
  t.deepEqual(short(first.asked), [['EUR', '30', null, null]], 'none yet');
  await c.decide(first.id, 'owner', 'reject');
  const from = await thirty();
  const low = await checkOf(c, await euro(100, '0.01'));
  t.deepEqual(low.asked, [
    {
      currency: 'EUR',
      own: { perOne: '0.01', in: 'USD', of: 'EUR' },
      books: {
        perOne: '30',
        in: 'USD',
        of: 'EUR',
        document: { schemaName: JE, name: from, date: DAY },
      },
      warning: 'RATE_FAR_FROM_BOOKS',
      direction: 'below',
    },
  ]);
  t.deepEqual(low.seen.rateCheck, low.asked, 'and when it is read again');
  const at = async (rate: string) =>
    short((await checkOf(c, await euro(1, rate))).asked)[0]?.[3];
  t.deepEqual(
    [
      await at('28.50'),
      await at('28.49'),
      await at('31.50'),
      await at('31.51'),
    ],
    [null, 'below', null, 'above'],
    '5 percent apart, and a little more'
  );
  const lines = await checkOf(
    c,
    await entry(
      eur('Euro Loan', 'Debit', 1, '29'),
      eur('Euro Loan', 'Debit', 1, '40'),
      usd(cash, 'credit', 69)
    ),
    JE
  );
  t.deepEqual(
    short(lines.asked),
    [['EUR', '40', '30', 'above']],
    'of an entry’s lines the farthest'
  );
  const own = await checkOf(c, await c.sale(100));
  t.equal(own.asked, undefined, 'nothing in the company’s own currency');

  await c.decide(low.id);
  t.ok((await read(c, 'get_approval', low.id)).rateCheck, 'approved: still');
  const { referenceName } = await c
    .knex('AgentApproval')
    .where({ name: low.id })
    .first();
  await c.post(referenceName);
  t.equal(
    (await read(c, 'get_approval', low.id)).rateCheck,
    undefined,
    'not once it posted'
  );
  const cancel = await c.request(referenceName, 'SalesInvoice', {
    action: 'cancel',
  });
  t.equal(cancel.approval.rateCheck, undefined, 'nor for a cancel');
});

withCompany('378: by whose rate, with rules', async (t, c) => {
  const { thirty } = await setUp(c);
  const euro = await euroSales(c);
  await thirty();
  await c.rules(rule(['owner'], '100000'));
  const lans = await euro(1, '40');
  await c.decide(await c.ask(lans), c.lan);
  await c.post(lans);
  const sale = await checkOf(c, await euro(1, '30'));
  t.deepEqual(
    short(sale.asked),
    [['EUR', '30', '30', null]],
    'a rule covers it: a rate of somebody it names'
  );
  await c.rules(
    rule(['owner'], '100000', { schemaName: 'SalesInvoice', action: 'cancel' })
  );
  const other = await checkOf(c, await euro(1, '30'));
  t.deepEqual(
    short(other.asked),
    [['EUR', '30', '40', 'below']],
    'none does: the highest that a person approved'
  );
  await c.forge();
  const seen = await read(c, 'get_approval', other.id);
  t.deepEqual(
    short(seen.rateCheck),
    [['EUR', '30', '40', 'below']],
    'shown too while the rules can’t be trusted'
  );
});

withCompany('378: in a batch', async (t, c) => {
  const { thirty } = await setUp(c);
  const euro = await euroSales(c);
  await thirty();
  const names = [await euro(1, '50'), await euro(1, '49'), await c.sale(5)];
  const { batch } = await c.tool('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
  });
  const { items } = (
    await invokeAgentTool(c.fyo, 'get_batch_approval', {
      id: batch.id,
      includeItems: true,
    })
  ).result as Any;
  t.deepEqual(
    items.map((i: Any) => short(i.rateCheck)),
    [[['EUR', '50', '30', 'above']], [['EUR', '49', '30', 'above']], []],
    'none is compared with another of the batch'
  );
  await c.decideAll(batch.id);
  await c.tool('submit_batch', { batchId: batch.id, limit: 1 });
  t.ok(await c.posted(names[0]), 'the first has posted');
  const rest = (
    await invokeAgentTool(c.fyo, 'get_batch_approval', {
      id: batch.id,
      includeItems: true,
    })
  ).result as Any;
  t.deepEqual(
    rest.items.map((i: Any) => short(i.rateCheck)),
    [[], [['EUR', '49', '30', 'above']], []],
    'nor with one of it that has posted'
  );
});

withCompany('378: the exchange gain or loss, both ways', async (t, c) => {
  const { cash, post, thirty } = await setUp(c);
  const euro = await euroSales(c);
  await thirty();
  await c.tool('create_party', {
    name: 'Euro Seller',
    role: 'Supplier',
    currency: 'EUR',
  });
  const bill = async (exchangeRate: string) =>
    (
      await c.tool('create_draft_purchase_invoice', {
        party: 'Euro Seller',
        date: DAY,
        exchangeRate,
        items: [{ item: 'Service', quantity: 1, rate: '100.00', tax: null }],
      })
    ).name as string;
  const pay = async (schemaName: string, name: string, at: string) => {
    await post(name, schemaName);
    const { journalEntry } = await c.tool('create_draft_payment', {
      invoiceType: schemaName,
      invoice: name,
      amount: '100',
      date: DAY,
      exchangeRate: at,
      cashAccount: cash,
      paymentMethod: 'Cash',
    });
    const { approval } = await c.request(journalEntry.name, JE);
    const seen = await read(c, 'get_approval', approval.id);
    t.deepEqual(
      [seen.exchangeGain, seen.exchangeLoss],
      [approval.exchangeGain, approval.exchangeLoss],
      'asked for and read again: the same'
    );
    return [seen.exchangeGain ?? null, seen.exchangeLoss ?? null];
  };
  const [buy, sell] = ['PurchaseInvoice', 'SalesInvoice'];
  t.deepEqual(
    [
      await pay(buy, await bill('30'), '0.01'),
      await pay(buy, await bill('0.01'), '30'),
      await pay(buy, await bill('0.01'), '0.01'),
    ],
    [
      ['2999.00', null],
      [null, '2999.00'],
      [null, null],
    ],
    'a bill'
  );
  t.deepEqual(
    [
      await pay(sell, await euro(100, '30'), '0.01'),
      await pay(sell, await euro(100, '0.01'), '30'),
      await pay(sell, await euro(100, '0.01'), '0.01'),
    ],
    [
      [null, '2999.00'],
      ['2999.00', null],
      [null, null],
    ],
    'a sale'
  );
  const row = { account: 'Bank EUR', debit: '30.00', credit: '0.00' };
  const rounding = withForeignLines(c.fyo, {
    schemaName: JE,
    snapshot: {
      accounts: [
        { ...row, currency: 'EUR', foreignDebit: '1', exchangeRate: '30' },
        {
          account: 'X',
          debit: '0',
          credit: '0.01',
          isExchangeDifference: true,
        },
      ],
    },
  });
  t.equal(rounding.foreignLines?.exchange?.kind, 'rounding');
  t.deepEqual(
    Object.keys(rounding),
    ['foreignLines'],
    'a rounding is neither a gain nor a loss'
  );
});

withCompany('378: đồng on books in dollars', async (t, c) => {
  await setUp(c);
  await c.tool('create_party', {
    name: 'Dong Buyer',
    role: 'Customer',
    currency: 'VND',
  });
  const sale = (vndRate: string, total = 100_000_000) =>
    c.sale(total, { party: 'Dong Buyer', vndRate });
  const first = await sale('25400');
  await c.decide(await c.ask(first));
  await c.post(first);
  await c.rules(rule(['owner'], '1000'));
  const low = await checkOf(c, await sale('254000'));
  t.deepEqual(
    low.asked.map((r: Any) => [r.own, r.books, r.direction]),
    [
      [
        { perOne: '254000', in: 'VND', of: 'USD' },
        {
          perOne: '25400',
          in: 'VND',
          of: 'USD',
          document: { schemaName: 'SalesInvoice', name: first, date: DAY },
        },
        'below',
      ],
    ],
    'as the bank prints them: more đồng for a dollar is worth less'
  );
  const { counted } = low.seen;
  t.deepEqual(
    [counted.why, counted.amount],
    ['BOOKS_RATE', '3937.01'],
    'counted to the cent'
  );
  const same = await checkOf(c, await sale('25400'));
  t.equal(same.asked[0].direction, undefined, 'the same rate: no notice');
  const small = await checkOf(c, await sale('25500', 1_000_000));
  t.equal(small.seen.rulesApply, undefined, 'a small one at an honest rate');
});

withCompany('378: none counts for the rule yet', async (t, c) => {
  const { entry, eur, usd, cash } = await setUp(c);
  const euro = await euroSales(c);
  // Rules first, for amounts that no entry has: Lan's counts for no rule.
  await c.rules(
    rule(['owner'], '1000', { schemaName: 'SalesInvoice', action: 'submit' })
  );
  const none = await checkOf(c, await euro(1, '0.01'));
  t.deepEqual(short(none.asked), [['EUR', '0.01', null, null]], 'none at all');
  await c.decide(none.id, 'owner', 'reject');
  const from = await entry(
    eur('Euro Loan', 'Debit', 1, '30'),
    usd(cash, 'credit', 30)
  );
  await c.decide(await c.ask(from, JE), c.lan);
  await c.post(from, JE);
  const low = await checkOf(c, await euro(10, '0.01'));
  t.deepEqual(short(low.asked), [['EUR', '0.01', '30', 'below']]);
  t.deepEqual(
    [low.asked[0].books.counts, low.asked[0].books.document.name],
    [false, from],
    'the books’ is shown, and that it doesn’t count'
  );
  t.equal(low.asked[0].warning, 'RATE_FAR_FROM_BOOKS');
  t.equal(low.seen.counted.why, 'NO_BOOKS_RATE', 'still above every limit');
});

withCompany('378: a fault in the comparison is said', async (t, c) => {
  const { thirty } = await setUp(c);
  await thirty();
  const euro = await euroSales(c);
  const { id, asked } = await checkOf(c, await euro(1, '0.01'));
  t.equal(asked.length, 1);
  const db = c.fyo.db as Any;
  const { getAllRaw } = db;
  db.getAllRaw = (schema: string, options: Any) =>
    schema === JE + 'Account' && options?.filters?.currency === 'EUR'
      ? Promise.reject(new Error('made up'))
      : getAllRaw.call(db, schema, options);
  try {
    const seen = await read(c, 'get_approval', id);
    t.equal(seen.id, id, 'the request can still be read');
    t.deepEqual([seen.rateCheck, seen.rateCheckUnavailable], [undefined, true]);
  } finally {
    db.getAllRaw = getAllRaw;
  }
  const seen = await read(c, 'get_approval', id);
  t.deepEqual(
    [seen.rateCheck, seen.rateCheckUnavailable],
    [asked, undefined],
    'and compared again the next time'
  );
});

/** BB of the check of v0.4.62: "the books have none" though three were posted. */
withCompany('378: only a Delegate approved a rate', async (t, c) => {
  await setUp(c);
  const euro = await euroSales(c);
  const from = await euro(1, '28');
  await c.decide(await c.ask(from), 'owner', 'approve', 'delegate');
  await c.post(from);
  const low = await checkOf(c, await euro(1, '20'));
  t.deepEqual(short(low.asked), [['EUR', '20', '28', 'below']], 'shown');
  const [{ books, warning }] = low.asked;
  t.deepEqual(
    [books.approved, books.counts, books.document.name, warning],
    [false, undefined, from, 'RATE_FAR_FROM_BOOKS'],
    'and that no person approved it'
  );
  const own = await euro(1, '25');
  await c.decide(await c.ask(own));
  await c.post(own);
  const after = await checkOf(c, await euro(1, '20'));
  t.deepEqual(
    [after.asked[0].books.perOne, after.asked[0].books.approved],
    ['25', undefined],
    'a person’s goes before a higher one that nobody approved'
  );
});

withCompany('378: only a Delegate did, after the rules', async (t, c) => {
  const { entry, eur, usd, cash } = await setUp(c);
  const euro = await euroSales(c);
  await c.rules(rule(['owner'], '1000'));
  const from = await entry(
    eur('Euro Loan', 'Debit', 1, '30'),
    usd(cash, 'credit', 30)
  );
  await c.decide(await c.ask(from, JE), 'owner', 'approve', 'delegate');
  await c.post(from, JE);
  const low = await checkOf(c, await euro(10, '0.01'));
  const [{ books, warning }] = low.asked;
  t.deepEqual(
    [books.perOne, books.approved, books.counts, books.document.name, warning],
    ['30', false, false, from, 'RATE_FAR_FROM_BOOKS'],
    'shown, and that it counts for no rule'
  );
  t.equal(low.seen.counted.why, 'NO_BOOKS_RATE', 'still above every limit');
  await c.decide(low.id, 'owner', 'reject');

  const lans = await entry(
    eur('Euro Loan', 'Debit', 1, '20'),
    usd(cash, 'credit', 20)
  );
  await c.decide(await c.ask(lans, JE), c.lan);
  await c.post(lans, JE);
  const [after] = (await checkOf(c, await euro(10, '0.02'))).asked;
  t.deepEqual(
    [after.books.perOne, after.books.approved, after.books.counts],
    ['20', undefined, false],
    'a person’s goes before the higher one'
  );
});
