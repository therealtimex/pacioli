/**
 * Issue 378, A.2 and A.3: what a rule counts of a document in another
 * currency: never more than 5 percent below the books' rate, and above every
 * limit while there is none. All names and figures are made up (shared rule
 * 9); the company is in USD, its customer and supplier in EUR.
 */
import { Person } from './passkeyPerson360';
import { signer } from './passkeyRules360';
import type { Company } from './rulesCompany359';
import { refusal, rule, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const DAY1 = '2026-03-01';

const setUp = async (c: Company) => {
  await c.tool('create_party', {
    name: 'Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });
  const euro = (total: number, rate: string, more: Any = {}) =>
    c.sale(total, {
      party: 'Euro Buyer',
      date: DAY1,
      exchangeRate: rate,
      ...more,
    });
  /** What the rules say of it as it is asked for. */
  const ask = async (name: string, more: Any = {}) => {
    const { approval } = await c.request(name, 'SalesInvoice', more);
    return {
      id: approval.id as string,
      counted: approval.counted as Any,
      rules: (approval.rulesApply ?? []).map((r: Any) => r.rule as string),
    };
  };
  const post = async (name: string, by = 'owner') => {
    await c.decide(await c.ask(name), by);
    await c.post(name);
    return name;
  };
  return { euro, ask, post };
};

withCompany('378: a bill at a hundredth of the rate', async (t, c) => {
  const { euro, ask, post } = await setUp(c);
  const first = await post(await euro(10, '30'));
  await c.rules(rule(['owner'], '2950'));
  const low = await ask(await euro(100, '0.01'));
  t.deepEqual(low.rules, ['R1'], 'it needs the rule’s approver');
  t.equal(low.counted.what, 'total');
  t.equal(low.counted.why, 'BOOKS_RATE');
  t.equal(Number(low.counted.amount), 3000, '100 EUR at 30');
  t.deepEqual(low.counted.booksRate, {
    currency: 'EUR',
    rate: '30.00',
    document: { schemaName: 'SalesInvoice', name: first, date: DAY1 },
  });
  const said = await refusal(() => c.decide(low.id, c.lan));
  t.equal(said.code, 'RULE_NOT_MET');
  t.ok(
    said.message.includes(
      `at the books' rate of 30.00 for 1 EUR from ${first}`
    ),
    said.message
  );

  // 100 EUR: 3000 at 30. 4.9 and 5.1 percent below that rate.
  const near = await ask(await euro(100, '28.53'));
  t.deepEqual(near.rules, [], '4.9 percent below: at its own rate');
  const below = await ask(await euro(100, '28.47'));
  t.deepEqual(below.rules, ['R1'], '5.1 percent below: at the books’');
  const above = await ask(await euro(96, '31'));
  t.deepEqual(above.rules, ['R1'], 'a higher rate counts as it is');
  t.equal(Number(above.counted.amount), 2976);
  const own = await ask(await c.sale(900));
  t.deepEqual(own.rules, [], 'in USD');
});

withCompany('378: no rate yet, and the first one', async (t, c) => {
  const { euro, ask, post } = await setUp(c);
  await c.rules(rule([c.lan], '1000'));
  const small = await ask(await euro(1, '0.01'));
  t.deepEqual(small.rules, ['R1'], 'the first document ever in EUR');
  t.equal(small.counted.amount, null);
  t.equal(small.counted.why, 'NO_BOOKS_RATE');
  t.equal(small.counted.currency, 'EUR');
  const said = await refusal(() => c.decide(small.id));
  t.ok(
    /no EUR rate yet that counts for approval rule R1/.test(said.message) &&
      /That is once: after \S.* approved one EUR document, having/.test(
        said.message
      ),
    said.message
  );
  const name = await post(await euro(2, '30'), c.lan);
  const next = await ask(await euro(3, '30'));
  t.deepEqual(next.rules, [], 'from then on it is compared');
  const low = await ask(await euro(100, '0.01'));
  t.equal(low.counted.booksRate?.document.name, name);
});

withCompany('378: the cancel of a bill at a false rate', async (t, c) => {
  const { euro, ask, post } = await setUp(c);
  const low = await post(await euro(100, '0.01'));
  await post(await euro(10, '30'));
  await c.rules(
    rule(['owner'], '1000', { schemaName: 'SalesInvoice', action: 'cancel' })
  );
  const { counted, rules } = await ask(low, { action: 'cancel' });
  t.deepEqual(rules, ['R1'], 'as the bill itself');
  t.equal(Number(counted.amount), 3000);
});

withCompany('378: round a rule with a passkey', async (t, c) => {
  const { euro, ask, post } = await setUp(c);
  await post(await euro(10, '30'));
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device } = await owner.first();
  await signer(c, device).save([{ ...rule(['owner'], '1000'), passkey: true }]);
  // A small bill at a false rate, to make that rate the books'.
  const small = await ask(await euro(1, '0.01'));
  t.deepEqual(small.rules, ['R1']);
  t.equal(small.counted.why, 'NO_BOOKS_RATE', 'the key’s own give none');
  t.equal(
    (await refusal(() => c.decide(small.id))).code,
    'PASSKEY_REQUIRED',
    'the key alone approves neither the small one'
  );
  const large = await ask(await euro(100, '0.01'));
  t.equal(
    (await refusal(() => c.decide(large.id))).code,
    'PASSKEY_REQUIRED',
    'nor the large one'
  );
});
