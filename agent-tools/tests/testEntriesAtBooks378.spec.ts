/**
 * Issue 378, A.2: what a rule counts of a journal entry with foreign lines,
 * and of an order and a note: never more than 5 percent below the books'
 * rate. All names and figures are made up (shared rule 9); the company is in
 * USD, its euro accounts and parties in EUR.
 */
import { invokeAgentTool } from '../invoke';
import type { Company } from './rulesCompany359';
import { DAY, refusal, rule, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PAID = { schemaName: 'Payment', action: 'submit', paymentType: 'pay' };
const RECEIVED = { ...PAID, paymentType: 'receive' };
const JE = 'JournalEntry';

const setUp = async (c: Company) => {
  const expense = await c.leaf({ rootType: 'Expense' });
  const income = await c.leaf({ rootType: 'Income' });
  const cash = await c.leaf({ accountType: 'Cash' });
  await c.fyo.singles.AccountingSettings!.setAndSync({
    exchangeLossAccount: expense,
    exchangeGainAccount: income,
  });
  const account = async (
    name: string,
    parentAccount: string,
    currency = 'EUR'
  ) =>
    void (await c.tool('create_account', {
      name,
      parentAccount,
      isGroup: false,
      currency,
    }));
  await account('Bank EUR', 'Bank Accounts');
  await account('Euro Loan', 'Loans (Liabilities)');
  const entry = async (...lines: Any[]) =>
    (
      await c.tool('create_draft_journal_entry', {
        date: DAY,
        entryType: 'Journal Entry',
        userRemark: 'synthetic',
        lines,
      })
    ).name as string;
  const post = async (name: string, schemaName = JE) => {
    await c.decide(await c.ask(name, schemaName));
    await c.post(name, schemaName);
    return name;
  };
  /** What the rules say of it as it is asked for. */
  const ask = async (name: string, schemaName = JE, more: Any = {}) => {
    const { approval } = await c.request(name, schemaName, more);
    return {
      id: approval.id as string,
      rules: (approval.rulesApply ?? []).map((r: Any) => r.rule as string),
      counted: approval.counted as Any,
      amount: approval.counted?.amount ? Number(approval.counted.amount) : null,
      why: approval.counted?.why as string | undefined,
    };
  };
  const eur = (
    on: string,
    side: 'Debit' | 'Credit',
    n: number,
    rate: string
  ) => ({
    account: on,
    [`foreign${side}`]: `${n}.00`,
    exchangeRate: rate,
  });
  const usd = (on: string, side: 'debit' | 'credit', n: number | string) => ({
    account: on,
    [side]: Number(n).toFixed(2),
  });
  /** A document the owner approved, at 30: the books' rate. */
  const thirty = async () =>
    post(
      await entry(eur('Euro Loan', 'Debit', 1, '30'), usd(cash, 'credit', 30))
    );
  return {
    ...{ expense, income, cash, account, entry, post, ask, eur, usd },
    thirty,
  };
};

withCompany('378: money into a euro account', async (t, c) => {
  const { income, entry, ask, eur, usd, thirty } = await setUp(c);
  const from = await thirty();
  await c.rules(rule(['owner'], '1000', RECEIVED));
  const low = await ask(
    await entry(eur('Bank EUR', 'Debit', 100, '0.01'), usd(income, 'credit', 1))
  );
  t.deepEqual(
    [low.rules, low.counted?.what, low.why, low.amount],
    [['R1'], 'moneyIn', 'BOOKS_RATE', 3000],
    '100 EUR at 30, not at 0.01'
  );
  t.equal(low.counted?.booksRate?.document.name, from);
  const said = await refusal(() => c.decide(low.id, c.lan));
  t.ok(
    said.message.includes(`at the books' rate of 30.00 for 1 EUR from ${from}`),
    said.message
  );
  const small = await ask(
    await entry(
      eur('Bank EUR', 'Debit', 34, '28.60'),
      usd(income, 'credit', 972.4)
    )
  );
  t.deepEqual(small.rules, [], '4.7 percent below: as it posts');
  const dear = await ask(
    await entry(eur('Bank EUR', 'Debit', 40, '31'), usd(income, 'credit', 1240))
  );
  t.deepEqual([dear.amount, dear.why], [1240, undefined], 'as it posts');
});

withCompany('378: so low a rate that nothing posts', async (t, c) => {
  const { expense, cash, entry, ask, eur, usd, thirty } = await setUp(c);
  await thirty();
  await c.rules(rule(['owner'], '1000', RECEIVED));
  const none = await ask(
    await entry(
      eur('Bank EUR', 'Debit', 100, '0.00001'),
      usd(expense, 'debit', 5),
      usd(cash, 'credit', 5)
    )
  );
  t.deepEqual([none.rules, none.amount], [['R1'], 3000], 'it moves money');
});

withCompany('378: money out of a euro account', async (t, c) => {
  const { expense, income, entry, post, ask, eur, usd, thirty } = await setUp(
    c
  );
  await thirty();
  // finance-architect's run: it came in at 0.01, so it goes out at 0.01.
  await post(
    await entry(eur('Bank EUR', 'Debit', 100, '0.01'), usd(income, 'credit', 1))
  );
  await c.rules(rule(['owner'], '1000', PAID));
  const out = await ask(
    await entry(
      usd(expense, 'debit', 1500),
      eur('Bank EUR', 'Credit', 50, '30')
    )
  );
  t.deepEqual(
    [out.rules, out.counted?.what, out.why, out.amount],
    [['R1'], 'moneyOut', 'BOOKS_RATE', 1500],
    'an honest 30 posts at the account’s average, and counts at 30'
  );
  const own = await ask(
    await entry(
      usd(expense, 'debit', 1600),
      eur('Bank EUR', 'Credit', 50, '32')
    )
  );
  t.equal(own.amount, 1600, 'its own rate, where that is higher');
});

withCompany('378: out of an account at nearly the rate', async (t, c) => {
  const { expense, income, entry, post, ask, eur, usd, thirty } = await setUp(
    c
  );
  await thirty();
  await post(
    await entry(
      eur('Bank EUR', 'Debit', 100, '29'),
      usd(income, 'credit', 2900)
    )
  );
  await c.rules(rule(['owner'], '1000', PAID));
  const near = await ask(
    await entry(
      usd(expense, 'debit', '1016.60'),
      eur('Bank EUR', 'Credit', 34, '29.90')
    )
  );
  t.deepEqual(near.rules, [], '34 EUR at 29 are 986, 3.3 percent below 1,020');
});

withCompany('378: euros settled or bought with dollars', async (t, c) => {
  const { cash, expense, entry, ask, eur, usd, thirty } = await setUp(c);
  await thirty();
  await c.rules(rule(['owner'], '1000', PAID));
  const settled = await ask(
    await entry(eur('Euro Loan', 'Debit', 100, '0.01'), usd(cash, 'credit', 1))
  );
  t.deepEqual(
    [settled.rules, settled.why, settled.amount],
    [['R1'], 'BOOKS_RATE', 3000],
    'what it settles, not the dollar it says'
  );
  const bought = await ask(
    await entry(eur('Bank EUR', 'Debit', 100, '0.01'), usd(cash, 'credit', 1))
  );
  t.deepEqual([bought.rules, bought.amount], [['R1'], 3000], 'what it buys');
  const moved = await ask(
    await entry(
      eur('Euro Loan', 'Debit', 100, '30'),
      eur('Euro Loan', 'Credit', 100, '30'),
      usd(expense, 'debit', 5),
      usd(cash, 'credit', 5)
    )
  );
  t.deepEqual(moved.rules, [], 'net of the entry: it settles nothing');
  const plain = await ask(
    await entry(usd(expense, 'debit', 900), usd(cash, 'credit', 900))
  );
  t.deepEqual(plain.rules, [], 'without euros as before');
});

withCompany('378: an entry by its debits, and its cancel', async (t, c) => {
  const { income, expense, cash, entry, post, ask, eur, usd, thirty } =
    await setUp(c);
  await thirty();
  const lent = () =>
    entry(eur('Euro Loan', 'Credit', 100, '0.01'), usd(expense, 'debit', 1));
  const posted = await post(await lent());
  await c.rules(
    rule(['owner'], '1000', { schemaName: JE, action: 'submit' }),
    rule(['owner'], '1000', { schemaName: JE, action: 'cancel' })
  );
  const low = await ask(await lent());
  t.deepEqual(
    [low.rules, low.counted?.what, low.why, low.amount],
    [['R1'], 'debits', 'BOOKS_RATE', 3000],
    'the credit side is the larger one'
  );
  const part = await ask(
    await entry(
      eur('Euro Loan', 'Debit', 20, '0.01'),
      usd(expense, 'debit', 900),
      usd(income, 'credit', '900.20')
    )
  );
  t.equal(part.amount, 1500, '20 EUR at 30, and the 900 beside them');
  const cancel = await ask(posted, JE, { action: 'cancel' });
  t.deepEqual(
    [cancel.rules, cancel.why, cancel.amount],
    [['R2'], 'BOOKS_RATE', 3000],
    'a cancel as what it cancels'
  );
  const own = await ask(
    await entry(usd(expense, 'debit', 1000), usd(cash, 'credit', 1000))
  );
  t.deepEqual(own.rules, [], 'without euros as before');
});

withCompany('378: from one foreign account to another', async (t, c) => {
  const { income, account, entry, post, ask, usd, eur, thirty } = await setUp(
    c
  );
  await thirty();
  await account('Bank GBP', 'Bank Accounts', 'GBP');
  await post(
    await entry(
      eur('Bank GBP', 'Debit', 100, '35'),
      usd(income, 'credit', 3500)
    )
  );
  await c.rules(rule(['owner'], '300', PAID));
  const out = await ask(
    await entry(
      eur('Bank EUR', 'Debit', 100, '30'),
      eur('Bank GBP', 'Credit', 10, '35'),
      usd(income, 'credit', 2650)
    )
  );
  t.deepEqual(
    [out.rules, out.amount, out.why],
    [['R1'], 350, undefined],
    'what leaves the one, not what comes into the other'
  );
});

withCompany('378: an entry in a currency without a rate', async (t, c) => {
  const { income, account, entry, ask, usd, eur, thirty } = await setUp(c);
  await thirty();
  await account('Bank GBP', 'Bank Accounts', 'GBP');
  await c.rules(
    rule(['owner'], '1000', RECEIVED),
    rule(['owner'], '1000', { schemaName: JE, action: 'submit' })
  );
  const pounds = await ask(
    await entry(eur('Bank GBP', 'Debit', 1, '35'), usd(income, 'credit', 35))
  );
  t.deepEqual(
    [pounds.rules, pounds.why, pounds.amount, pounds.counted?.currency],
    [['R1', 'R2'], 'NO_BOOKS_RATE', null, 'GBP'],
    'above every limit'
  );
});

withCompany('378: an order’s confirm at a false rate', async (t, c) => {
  const { thirty } = await setUp(c);
  await thirty();
  await c.tool('create_party', {
    name: 'Euro Seller',
    role: 'Supplier',
    currency: 'EUR',
  });
  await c.rules(
    rule(['owner'], '1000', { schemaName: 'PurchaseOrder', action: 'confirm' })
  );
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
  const signOff = async (name: string) =>
    ((await invokeAgentTool(c.fyo, 'get_order', { order: name })).result as Any)
      .order.signOff.required;
  const low = await order(100, '0.01');
  t.equal(await signOff(low), true, 'a sign-off is asked for');
  const said = await refusal(() => c.tool('confirm_order', { order: low }));
  t.ok(/APPROVAL/.test(said.code), said.message);
  const { why, amount } = await ask1(c, low);
  t.deepEqual([why, amount], ['BOOKS_RATE', 3000]);
  const small = await order(30, '29');
  t.equal(await signOff(small), false, '870: as before');
  await c.tool('confirm_order', { order: small });
});

const ask1 = async (c: Company, name: string) => {
  const { counted } = (
    await c.request(name, 'PurchaseOrder', { action: 'confirm' })
  ).approval;
  return { why: counted?.why as string, amount: Number(counted?.amount) };
};

withCompany('378: a credit note for a bill at a false rate', async (t, c) => {
  const { ask, post, thirty } = await setUp(c);
  await thirty();
  await c.tool('create_party', {
    name: 'Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });
  const bill = await post(
    await c.sale(100, { party: 'Euro Buyer', exchangeRate: '0.01' }),
    'SalesInvoice'
  );
  await c.rules(
    rule(['owner'], '1000', {
      schemaName: 'SalesInvoice',
      action: 'submit',
      isReturn: true,
    })
  );
  const note = await c.tool('create_draft_credit_note', {
    invoiceType: 'SalesInvoice',
    invoice: bill,
    returnReason: 'made up',
    date: DAY,
  });
  const { rules, why, amount } = await ask(note.name, 'SalesInvoice');
  t.deepEqual([rules, why, amount], [['R1'], 'BOOKS_RATE', 3000]);
});
