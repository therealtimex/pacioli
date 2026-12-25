/**
 * Issue 375: "Payment made" and "Payment received" go by the money, not by
 * the document (agent-tools/ruleMoney.ts). Every journal entry that credits
 * an account typed Bank or Cash is a payment made, counted by all those
 * credits; one that debits such an account is a payment received.
 *
 * All names and figures are made up (shared rule 9).
 */
import { judge, rulesInForce } from '../ruleJudgement';
import { moneyCountedSince } from '../ruleMoneyOnce';
import { rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAID = { schemaName: 'Payment', action: 'submit', paymentType: 'pay' };
const RECEIVED = {
  schemaName: 'Payment',
  action: 'submit',
  paymentType: 'receive',
};
const ENTRY = { schemaName: 'JournalEntry', action: 'submit' };

withCompany('375: what a rule on payments counts of an entry', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const bank = await c.leaf({ accountType: 'Bank' });
  const payable = await c.leaf({ accountType: 'Payable' });
  const receivable = await c.leaf({ accountType: 'Receivable' });
  const expense = await c.leaf({ rootType: 'Expense' });
  const liability = await c.leaf({
    rootType: 'Liability',
    accountType: ['not in', ['Payable']],
  });
  await c.rules(
    rule(['owner'], '1000', PAID),
    rule(['owner'], '1000', RECEIVED)
  );
  const counted = async (...rows: [string, number, number, string?][]) => {
    const name = await c.draftEntry(rows);
    const { approval } = await c.request(name, 'JournalEntry');
    return [
      (approval.rulesApply ?? []).map((r: Any) => r.rule).join(),
      approval.counted?.what ?? null,
      approval.counted?.amount ?? null,
    ];
  };
  t.deepEqual(
    await counted([payable, 3000, 0, 'Seller'], [cash, 0, 3000]),
    ['R1', 'moneyOut', '3000.00'],
    'a supplier paid by hand'
  );
  t.deepEqual(
    await counted([payable, 3000, 0], [cash, 0, 3000]),
    ['R1', 'moneyOut', '3000.00'],
    'without the party on the row'
  );
  t.deepEqual(
    await counted([expense, 3000, 0], [cash, 0, 3000]),
    ['R1', 'moneyOut', '3000.00'],
    'straight to an expense'
  );
  t.deepEqual(
    await counted([liability, 3000, 0], [bank, 0, 3000]),
    ['R1', 'moneyOut', '3000.00'],
    'a liability without a party: wages, tax, a loan'
  );
  t.deepEqual(
    await counted(
      [payable, 3000, 0, 'Seller'],
      [cash, 0, 3000],
      [cash, 2500, 0],
      [receivable, 0, 2500, 'Buyer']
    ),
    ['R1,R2', 'moneyOut', '3000.00'],
    '3,000 out and 2,500 in on one account: both rows count, each its way'
  );
  t.deepEqual(
    await counted([payable, 1800, 0, 'Seller'], [cash, 0, 900], [bank, 0, 900]),
    ['R1', 'moneyOut', '1800.00'],
    'from two accounts, their sum'
  );
  t.deepEqual(
    await counted([cash, 3000, 0], [bank, 0, 3000]),
    ['R1,R2', 'moneyOut', '3000.00'],
    'between own accounts: counted, an agent can make an account'
  );
  t.deepEqual(
    await counted([liability, 100, 0], [liability, 0, 20], [bank, 0, 80]),
    ['', null, null],
    'wages 100, tax withheld 20, bank 80: below the limit'
  );
  t.deepEqual(
    await counted([liability, 1500, 0], [liability, 0, 300], [bank, 0, 1200]),
    ['R1', 'moneyOut', '1200.00'],
    'only what leaves the bank counts'
  );
  t.deepEqual(
    await counted([payable, 3000, 0, 'Seller'], [receivable, 0, 3000, 'Buyer']),
    ['', null, null],
    'a set-off moves no money'
  );
  t.deepEqual(
    await counted([cash, 3000, 0], [receivable, 0, 3000, 'Buyer']),
    ['R2', 'moneyIn', '3000.00'],
    'money in from a customer, by hand'
  );
});

withCompany('375: who can approve an entry that pays', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(rule(['owner'], '1000', PAID));
  t.ok(await moneyCountedSince(c.fyo), 'the moment is kept with the rules');
  const name = await c.draftEntry([
    [payable, 3000, 0, 'Seller'],
    [cash, 0, 3000],
  ]);
  const id = await c.ask(name, 'JournalEntry');
  t.equal(
    await told(() => c.decide(id, c.lan)),
    'RULE_NOT_MET',
    'Lan may not approve it'
  );
  await c.decide(id);
  await c.post(name, 'JournalEntry');
  t.ok(await c.posted(name, 'JournalEntry'), 'the owner may');
});

withCompany('375: an entry adds up with its party’s payments', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules({ ...rule(['owner'], '1000', PAID), together: 7 });
  const first = await c.payment('Pay', 600);
  await c.decide(await c.ask(first, 'Payment'), c.lan);
  await c.post(first, 'Payment');
  const entry = await c.draftEntry([
    [payable, 600, 0, 'Seller'],
    [cash, 0, 600],
  ]);
  const { approval } = await c.request(entry, 'JournalEntry');
  t.equal(approval.rulesApply?.[0]?.rule, 'R1', 'held at the second');
  t.equal(approval.rulesApply?.[0]?.together?.sum, '1200.00');
});

withCompany('375: counted by the rows that post', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(rule(['owner'], '1000', PAID));
  const [j] = await judge(c.fyo, (await rulesInForce(c.fyo))!, [
    {
      schemaName: 'JournalEntry',
      name: 'JV-X',
      action: 'submit',
      content: { accounts: [] },
      posting: () => [
        { account: payable, party: 'Seller', debit: '3000', credit: '0' },
        { account: cash, party: null, debit: '0', credit: '3000' },
      ],
      asked: null,
    },
  ]);
  t.deepEqual(j.counted, { what: 'moneyOut', amount: '3000.00' });
});

withCompany(
  '375: approved before it counted, refused at posting',
  async (t, c) => {
    const cash = await c.leaf({ accountType: 'Cash' });
    const payable = await c.leaf({ accountType: 'Payable' });
    await c.rules(rule(['owner'], '1000', PAID));
    const name = await c.draftEntry([
      [payable, 3000, 0, 'Seller'],
      [cash, 0, 3000],
    ]);
    // Stands in for v0.4.55, which didn't count it: the account isn't typed.
    await c.knex('Account').where({ name: cash }).update({ accountType: '' });
    await c.decide(await c.ask(name, 'JournalEntry'), c.lan);
    await c
      .knex('Account')
      .where({ name: cash })
      .update({ accountType: 'Cash' });
    t.equal(
      await told(() => c.post(name, 'JournalEntry')),
      'APPROVAL_RULES_NOT_MET NOT_MET',
      'judged again at posting, never let through'
    );
    t.notOk(await c.posted(name, 'JournalEntry'));
  }
);

withCompany('375: a credit note’s own kind', async (t, c) => {
  const NOTE = { schemaName: 'SalesInvoice', action: 'submit', isReturn: true };
  for (const [kind, words] of [
    [{ ...NOTE, isReturn: false }, 'false'],
    [{ schemaName: 'Payment', action: 'submit', isReturn: true }, 'a payment'],
    [{ ...NOTE, action: 'cancel' }, 'a cancel'],
  ] as const)
    t.equal(
      await told(() => c.rules(rule(['owner'], null, kind))),
      'VALIDATION_ERROR',
      `isReturn on ${words}: refused`
    );
  await c.rules(
    rule([c.lan], '500', NOTE),
    rule([c.lan, c.minh], '500', {
      schemaName: 'SalesInvoice',
      action: 'submit',
    })
  );
  const sale = await c.sale(900);
  const { approval } = await c.request(sale);
  t.deepEqual(
    (approval.rulesApply ?? []).map((r: Any) => r.rule),
    ['R2'],
    'a sale: only the rule on sales'
  );
  await c.decide(approval.id, c.minh);
  await c.post(sale);
  const note = (
    await c.tool('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: sale,
      date: '2026-03-02',
      returnReason: 'made up',
    })
  ).name as string;
  const asked = await c.request(note);
  t.deepEqual(
    (asked.approval.rulesApply ?? []).map((r: Any) => r.rule),
    ['R1', 'R2'],
    'a credit note: its own rule, and the rule on sales as before'
  );
});

/* ------------------------------------------------------------------ */
/* rf1's verifier, verifier-breaks-1.md: what would let something past  */
/* ------------------------------------------------------------------ */

withCompany(
  '375: decided before it counted, added up at posting',
  async (t, c) => {
    const cash = await c.leaf({ accountType: 'Cash' });
    const payable = await c.leaf({ accountType: 'Payable' });
    await c.rules(
      { ...rule(['owner'], '1000', PAID), together: 30 },
      rule([c.lan], '500', { schemaName: 'SalesInvoice', action: 'submit' })
    );
    const large = await c.draftEntry([
      [payable, 9600, 0, 'Seller'],
      [cash, 0, 9600],
    ]);
    await c.decide(await c.ask(large, 'JournalEntry'));
    await c.post(large, 'JournalEntry');
    // As v0.4.55 judged it: the cash wasn't counted, so Lan could approve.
    const typed = (accountType: string) =>
      c.knex('Account').where({ name: cash }).update({ accountType });
    await typed('');
    const small = await c.draftEntry([
      [payable, 300, 0, 'Seller'],
      [cash, 0, 300],
    ]);
    await c.decide(await c.ask(small, 'JournalEntry'), c.lan);
    await typed('Cash');
    // Lan's decision as one made before the update: the moment comes after.
    await c
      .knex('AuditRecord')
      .where({ source: 'pacioli:issue-375', kind: 'SettingChanged' })
      .delete();
    t.ok(await rulesInForce(c.fyo));
    t.equal(
      await told(() => c.post(small, 'JournalEntry')),
      'APPROVAL_RULES_NOT_MET NOT_MET',
      '300 with 9,600 from the same cash: judged again in full, refused'
    );
  }
);

withCompany('375: an entry posted without a request adds up', async (t, c) => {
  const bank = await c.leaf({ accountType: 'Bank' });
  const payable = await c.leaf({ accountType: 'Payable' });
  // From before approvals: posted, and no request of it is left.
  const before = await c.draftEntry([
    [payable, 600, 0, 'Seller'],
    [bank, 0, 600],
  ]);
  const asked = await c.ask(before, 'JournalEntry');
  await c.decide(asked);
  await c.post(before, 'JournalEntry');
  t.ok(await c.posted(before, 'JournalEntry'));
  await c.knex('AgentApproval').where({ name: asked }).delete();
  await c.rules({ ...rule(['owner'], '1000', PAID), together: 30 });
  // From the cash, not the bank: only the party joins them.
  const pay = await c.payment('Pay', 500);
  const { approval } = await c.request(pay, 'Payment');
  t.deepEqual(
    [approval.rulesApply?.[0]?.rule, approval.rulesApply?.[0]?.together?.sum],
    ['R1', '1100.00'],
    'its money out to Seller counts with the payment'
  );
});

withCompany('375: an earlier entry counts by its money', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const payable = await c.leaf({ accountType: 'Payable' });
  const expense = await c.leaf({ rootType: 'Expense' });
  await c.rules({ ...rule(['owner'], '1000', PAID), together: 30 });
  // Debits 1,000, of which 600 paid in cash.
  const first = await c.draftEntry([
    [expense, 1000, 0],
    [cash, 0, 600],
    [payable, 0, 400, 'Seller'],
  ]);
  await c.decide(await c.ask(first, 'JournalEntry'), c.lan);
  const second = await c.draftEntry([
    [expense, 300, 0],
    [cash, 0, 300],
  ]);
  const { approval } = await c.request(second, 'JournalEntry');
  t.deepEqual(
    approval.rulesApply ?? [],
    [],
    '600 and 300 from the cash: not above 1,000'
  );
});

withCompany('375: a payment received that pays out', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const bank = await c.leaf({ accountType: 'Bank' });
  await c.rules(rule(['owner'], '1000', PAID));
  // "Receive" in its type, but 3,000 leaves the cash for the bank.
  const name = await c.payment('Receive', 3000, {
    account: cash,
    paymentAccount: bank,
  });
  const id = await c.ask(name, 'Payment');
  t.equal(
    await told(() => c.decide(id, c.lan)),
    'RULE_NOT_MET',
    'counted by its money: Lan may not approve it'
  );
});

withCompany('375: a kind for payments both ways', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const receivable = await c.leaf({ accountType: 'Receivable' });
  await c.rules(
    rule(['owner'], '1000', { schemaName: 'Payment', action: 'submit' })
  );
  const name = await c.draftEntry([
    [cash, 3000, 0],
    [receivable, 0, 3000, 'Buyer'],
  ]);
  const id = await c.ask(name, 'JournalEntry');
  t.equal(
    await told(() => c.decide(id, c.lan)),
    'RULE_NOT_MET',
    'money only in: covered too'
  );
});

withCompany('375: a row that can’t be read', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(rule(['owner'], '1000', PAID));
  const [j] = await judge(c.fyo, (await rulesInForce(c.fyo))!, [
    {
      schemaName: 'JournalEntry',
      name: 'JV-X',
      action: 'submit',
      content: { accounts: [] },
      posting: () => [
        { account: payable, party: 'Seller', debit: '30', credit: '0' },
        { account: cash, party: null, debit: '0', credit: 'thirty' },
      ],
      asked: null,
    },
  ]);
  t.notDeepEqual(
    j.counted,
    { what: 'moneyOut', amount: '0.00' },
    'not counted as nothing'
  );
  t.equal(j.applies.length, 1, 'the rule holds it, as above every limit');
});

withCompany('375: two rules, two counts', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const payable = await c.leaf({ accountType: 'Payable' });
  const expense = await c.leaf({ rootType: 'Expense' });
  await c.rules(rule([c.minh], '1000', PAID), rule([c.lan], '1000', ENTRY));
  // 1,500 an entry, 600 of it paid out.
  const name = await c.draftEntry([
    [expense, 1500, 0],
    [cash, 0, 600],
    [payable, 0, 900, 'Seller'],
  ]);
  const id = await c.ask(name, 'JournalEntry');
  await c.decide(id, c.lan);
  t.equal(
    (await c.knex('AgentApproval').where({ name: id }))[0].status,
    'approved',
    'the entry’s rule is met by Lan; 600 paid is under the payment rule'
  );
});
