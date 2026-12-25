/**
 * Issue 378, B: a foreign document's rate beside the books' rate, on its
 * request and in a batch, before anybody approves it. All names and figures
 * are made up (shared rule 9); the company is in USD.
 */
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
});
