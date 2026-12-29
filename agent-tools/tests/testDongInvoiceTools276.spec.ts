/**
 * Issue 276: the agent tools take a đồng document's rate as the bank prints
 * it (vndRate) on books kept in USD: invoices, orders, what is made from an
 * order, payments and the revaluation. exchangeRate is refused on a new one.
 */
import { decideApproval } from 'agent-tools/approvals';
import { decideBatch } from 'agent-tools/batches';
import { invokeAgentTool } from 'agent-tools/invoke';
import { approvalsPostingGate } from 'agent-tools/postingGate';
import { printModel } from 'agent-tools/print/printModel';
import { accountName, setupVnTestFyo } from 'agent-tools/tests/vnFixture';
import { signOffRequirement } from 'models/baseModels/Order/orderSignoff';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'sample-276-tools-approver-token';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026, currency: 'USD' });
let seq = 0;
let bank = '';
let payable = '';

const read = async (name: string, args: Any): Promise<Any> =>
  (await invokeAgentTool(fyo, name, args)).result;
const write = (name: string, args: Any) =>
  read(name, {
    idempotencyKey: `dong-tools-${++seq}`,
    agentId: 'a',
    reason: 'issue 276',
    ...args,
  });
const refused = async (name: string, args: Any): Promise<Any> => {
  try {
    await write(name, args);
  } catch (error) {
    return error;
  }
  throw new Error(`${name}: expected a refusal`);
};
async function post(schemaName: string, name: string) {
  const r = await write('request_batch_approval', {
    documents: [{ schemaName, name }],
  });
  const decision = {
    decision: 'approve',
    approverId: 'o',
    approverKind: 'human',
    reason: 'issue 276',
  };
  await decideBatch(fyo, r.batch.id, decision as Any, TOKEN);
  const done = await write('submit_batch', { batchId: r.batch.id });
  if (!(await fyo.getValue(schemaName, name, 'submitted')))
    throw new Error(
      `${name} did not post: ${JSON.stringify(done).slice(0, 900)}`
    );
}
const lines = (rate: string, tax: string | null = null) => [
  { item: 'X', quantity: 1, rate, tax },
];
const bill = (more: Any, party = 'NCC') => ({
  party,
  date: '2026-08-05',
  payableAccount: payable,
  items: lines('254000000', 'VAT-10-IN'),
  ...more,
});

test('set up', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  payable = accountName('331');
  bank = (
    await write('create_account', {
      name: 'Bank VND',
      parentAccount: accountName('1121'),
      isGroup: false,
      accountNumber: '1121-09',
      currency: 'VND',
    })
  ).account.name;
  await write('create_item', {
    name: 'X',
    for: 'Both',
    itemType: 'Service',
    rate: '1',
    tax: null,
    incomeAccount: accountName('5111'),
    expenseAccount: accountName('64227'),
  });
  for (const [name, role, currency] of [
    ['NCC', 'Supplier', 'VND'],
    ['KH', 'Customer', 'VND'],
    ['US Co', 'Supplier', 'USD'],
    ['EU Co', 'Supplier', 'EUR'],
  ])
    await write('create_party', { name, role, currency });
  t.end();
});

test('a bill in dong at the bank rate', async (t) => {
  const pi = await write(
    'create_draft_purchase_invoice',
    bill({ vndRate: '25400' })
  );
  t.deepEqual(
    [pi.currency, pi.vndRate, pi.grandTotal, pi.baseGrandTotal],
    ['VND', '25400', '279400000.00', '11000.00']
  );
  t.deepEqual(
    (await printModel(fyo, 'PurchaseInvoice', pi.name)).dongRate,
    { rate: '25400', currency: 'USD' },
    'printed so too'
  );
  const round = await write(
    'create_draft_purchase_invoice',
    bill({ vndRate: '25000' })
  );
  t.deepEqual(
    [round.vndRate, round.baseGrandTotal],
    ['25000', '11176.00'],
    'a rate whose inverse is short is shown too'
  );
  const si = await write('create_draft_sales_invoice', {
    party: 'KH',
    date: '2026-08-05',
    receivableAccount: accountName('131'),
    vndRate: '25432.5',
    items: lines('254325000'),
  });
  t.deepEqual([si.vndRate, si.baseGrandTotal], ['25432.5', '10000.00'], 'sale');
  t.end();
});

test('refused, in words', async (t) => {
  const none = await refused('create_draft_purchase_invoice', bill({}));
  t.ok(
    none.message.includes(
      'vndRate: Party "NCC" is in VND, so the invoice is in VND: give vndRate, the đồng for one USD as your bank prints it ("25400"). Pacioli never picks a rate'
    ),
    none.message
  );
  for (const rates of [
    { exchangeRate: '0.000039' },
    { exchangeRate: '0.000039', vndRate: '25400' },
  ]) {
    const e = await refused('create_draft_purchase_invoice', bill(rates));
    t.ok(
      /^exchangeRate: .*give vndRate.*leave exchangeRate out/.test(e.message),
      e.message
    );
  }
  const eur = await refused(
    'create_draft_purchase_invoice',
    bill({ vndRate: '25400' }, 'EU Co')
  );
  t.ok(
    /^vndRate: is only for a document in VND.*give exchangeRate, the USD amount of one EUR/.test(
      eur.message
    ),
    eur.message
  );
  const usd = await refused(
    'create_draft_purchase_invoice',
    bill({ vndRate: '25400' }, 'US Co')
  );
  t.ok(/^vndRate: .*takes no rate/.test(usd.message), usd.message);
  t.end();
});

test("the way round in v0.4.40's notes still works", async (t) => {
  const pi = await write('create_draft_purchase_invoice', {
    ...bill({}, 'US Co'),
    items: lines('10000', 'VAT-10-IN'),
  });
  t.deepEqual([pi.currency, pi.grandTotal], ['USD', '11000.00']);
  const eur = await write(
    'create_draft_purchase_invoice',
    bill({ exchangeRate: '1.0837' }, 'EU Co')
  );
  t.equal(eur.baseGrandTotal, '302785780.00', 'EUR as before');
  t.end();
});

test('a draft saved with exchangeRate keeps it until it changes', async (t) => {
  const pi = await write(
    'create_draft_purchase_invoice',
    bill({ vndRate: '25400' })
  );
  const doc = (await fyo.doc.getDoc('PurchaseInvoice', pi.name)) as Any;
  await doc.setAndSync({ exchangeRate: 0.000039 });
  const { payableAccount, ...same } = bill({ exchangeRate: '0.000039' });
  const target = {
    schemaName: 'PurchaseInvoice',
    name: pi.name,
    account: payableAccount,
  };
  const kept = await write('update_draft_invoice', {
    ...same,
    ...target,
    items: lines('100000000'),
  });
  t.deepEqual(
    [kept.exchangeRate, kept.vndRate, kept.baseGrandTotal],
    ['0.000039', undefined, '3900.00'],
    'the same rate given again'
  );
  const other = await refused('update_draft_invoice', {
    ...same,
    ...target,
    exchangeRate: '0.00004',
  });
  t.ok(/^exchangeRate: .*give vndRate/.test(other.message), other.message);
  const both = await refused('update_draft_invoice', {
    ...same,
    ...target,
    vndRate: '25400',
  });
  t.ok(/leave exchangeRate out/.test(both.message), 'both: refused, no guess');
  const { exchangeRate: _was, ...free } = same;
  const moved = await write('update_draft_invoice', {
    ...free,
    ...target,
    vndRate: '25400',
  });
  t.deepEqual([moved.vndRate, moved.baseGrandTotal], ['25400', '11000.00']);
  t.end();
});

test('no payable account: said, and how to set it', async (t) => {
  const e = await refused(
    'create_draft_purchase_invoice',
    bill({ vndRate: '25400', payableAccount: undefined })
  );
  t.ok(
    e.message.includes(
      `payableAccount: Party "NCC" has no payable account of its own, and its invoices need one. Name it in payableAccount: ${payable}. Or set it on the party with update_party_account`
    ),
    e.message
  );
  const set = await write('update_party_account', {
    party: 'NCC',
    account: payable,
  });
  t.equal(set.defaultAccount, payable, "the company's own account is taken");
  const pi = await write(
    'create_draft_purchase_invoice',
    bill({ vndRate: '25400', payableAccount: undefined })
  );
  t.equal(pi.baseGrandTotal, '11000.00');
  t.end();
});

test('an order in dong, and its bill', async (t) => {
  const asked = {
    party: 'NCC',
    date: '2026-08-06',
    items: lines('25400000000'),
  };
  const e = await refused('create_draft_purchase_order', {
    ...asked,
    exchangeRate: '0.000039',
  });
  t.ok(/^exchangeRate: .*give vndRate/.test(e.message), e.message);
  const made = await write('create_draft_purchase_order', {
    ...asked,
    vndRate: '25500',
  });
  const order = made.order ?? made;
  t.equal(order.vndRate, '25500');
  await write('confirm_order', { order: order.name });
  const from = { order: order.name, date: '2026-08-07' };
  const none = await refused('draft_invoice_from_order', from);
  t.ok(/^vndRate: .* is in VND: give vndRate/.test(none.message), none.message);
  const drafted = await write('draft_invoice_from_order', {
    ...from,
    vndRate: '25400',
  });
  const invoice = await write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name: drafted.draft.name,
    party: 'NCC',
    date: '2026-08-07',
    items: lines('25400000000'),
    vndRate: '25400',
  });
  t.deepEqual(
    [invoice.vndRate, invoice.baseGrandTotal],
    ['25400', '1000000.00'],
    "at the day's rate"
  );
  t.end();
});

test('goods received from a bill in dong come in at its amount', async (t) => {
  await write('create_item', {
    name: 'Brick',
    for: 'Both',
    itemType: 'Product',
    tax: null,
    incomeAccount: accountName('5111'),
    trackItem: true,
  });
  await write('create_location', { name: 'Yard' });
  const pi = await write(
    'create_draft_purchase_invoice',
    bill({
      vndRate: '25400',
      items: [{ item: 'Brick', quantity: 4, rate: '6350000000', tax: null }],
    })
  );
  await post('PurchaseInvoice', pi.name);
  const receipt = await write('draft_receipt_from_invoice', {
    invoice: pi.name,
    location: 'Yard',
  });
  t.deepEqual(
    [pi.baseGrandTotal, receipt.posting[0].debit],
    ['1000000.00', '1000000.00'],
    '4 at 6.35 billion dong'
  );
  t.end();
});

test('paid in dong, from either account', async (t) => {
  const capital = await write('create_draft_journal_entry', {
    date: '2026-07-02',
    userRemark: 'capital',
    lines: [
      { account: bank, foreignDebit: '2540000000', debit: '100000' },
      { account: accountName('4111'), credit: '100000' },
    ],
  });
  await post('JournalEntry', capital.name);
  for (const cashAccount of [bank, accountName('1121-02')]) {
    const pi = await write(
      'create_draft_purchase_invoice',
      bill({ vndRate: '25400' })
    );
    await post('PurchaseInvoice', pi.name);
    const p = await write('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice: pi.name,
      amount: '279400000',
      date: '2026-08-20',
      cashAccount,
      paymentMethod: 'Cash',
      vndRate: '25400',
    });
    t.deepEqual(
      p.journalEntry.accounts.map((l: Any) => [
        l.debit,
        l.credit,
        l.isExchangeDifference ?? false,
      ]),
      [
        ['11000.00', '0.00', false],
        ['0.00', '11000.00', false],
      ],
      `${cashAccount}: no exchange difference`
    );
    await post('JournalEntry', p.journalEntry.name);
  }
  t.end();
});

test('a bill posted at 0.000039, paid at the bank rate: the difference is the old rate', async (t) => {
  const pi = await write(
    'create_draft_purchase_invoice',
    bill({ vndRate: '25400', items: lines('254000000') })
  );
  // As the tools made it before issue 276. A new rate on the draft fetches the
  // item's own price again, so the line is given once more.
  const doc = (await fyo.doc.getDoc('PurchaseInvoice', pi.name)) as Any;
  await doc.setAndSync({ exchangeRate: 0.000039 });
  const old = await write('update_draft_invoice', {
    schemaName: 'PurchaseInvoice',
    name: pi.name,
    party: 'NCC',
    date: '2026-08-05',
    account: payable,
    exchangeRate: '0.000039',
    items: lines('254000000'),
  });
  t.deepEqual(
    [old.grandTotal, old.baseGrandTotal],
    ['254000000.00', '9906.00'],
    'the bill in the books'
  );
  await post('PurchaseInvoice', pi.name);
  const payment = {
    invoiceType: 'PurchaseInvoice',
    invoice: pi.name,
    amount: '254000000',
    date: '2026-08-20',
    cashAccount: accountName('1121-02'),
    paymentMethod: 'Cash',
  };
  const e = await refused('create_draft_payment', {
    ...payment,
    exchangeRate: '0.000039',
  });
  t.ok(
    /^exchangeRate: .*give vndRate, .*\("25400"\), and leave exchangeRate out/.test(
      e.message
    ),
    e.message
  );
  const p = await write('create_draft_payment', {
    ...payment,
    vndRate: '25400',
  });
  t.deepEqual(
    p.journalEntry.accounts
      .map((l: Any) => [l.debit, l.credit, l.isExchangeDifference ?? false])
      .sort(),
    [
      ['0.00', '10000.00', false],
      ['94.00', '0.00', true],
      ['9906.00', '0.00', false],
    ],
    'the bank pays 10,000.00; the 94.00 the bill lacked is an exchange loss'
  );
  await post('JournalEntry', p.journalEntry.name);
  t.equal(
    Number(await fyo.getValue('PurchaseInvoice', pi.name, 'outstandingAmount')),
    0,
    'the bill is paid'
  );
  t.end();
});

test('revalued at the rate the bank prints', async (t) => {
  const given = { date: '2026-12-31', accounts: [bank] };
  const e = await refused('create_draft_revaluation', {
    ...given,
    rates: [{ currency: 'VND', rate: '0.000038' }],
  });
  t.ok(
    /^rates\[0\]\.rate: .*give vndRate.*leave rate out/.test(e.message),
    e.message
  );
  const r = await write('create_draft_revaluation', {
    ...given,
    rates: [{ currency: 'VND', vndRate: '26000' }],
  });
  t.deepEqual(
    [r.lines[0].foreignBalance, r.lines[0].vndRate, r.lines[0].revalued],
    ['2260600000', '26000', '86946.15']
  );
  t.ok(
    /1 USD = 26\.?000 VND/.test(r.journalEntry.userRemark),
    r.journalEntry.userRemark
  );
  t.end();
});

test('large payments in dong post to the cent', async (t) => {
  // 1,000,000 USD at 25,400: the rate cut to 11 decimals gave 1,000,000.03.
  const dong = { vndRate: '25400', items: lines('25400000000') };
  const usd = { items: lines('1000000') };
  for (const [party, more, amount, cashAccount] of [
    ['NCC', dong, '25400000000', accountName('1121-02')],
    ['NCC', dong, '25400000000', bank],
    ['US Co', usd, '1000000', bank],
  ] as const) {
    const pi = await write(
      'create_draft_purchase_invoice',
      bill({ ...more, date: '2026-09-01' }, party)
    );
    await post('PurchaseInvoice', pi.name);
    const p = await write('create_draft_payment', {
      invoiceType: 'PurchaseInvoice',
      invoice: pi.name,
      amount,
      date: '2026-09-02',
      cashAccount,
      paymentMethod: 'Cash',
      vndRate: '25400',
    });
    const rows = p.journalEntry.accounts;
    t.equal(rows[0].debit, '1000000.00', `${party}: what is settled`);
    if (cashAccount !== bank)
      t.deepEqual(
        rows.map((l: Any) => l.credit),
        ['0.00', '1000000.00'],
        `${party}, from the dollar account: the same, no exchange line`
      );
    await post('JournalEntry', p.journalEntry.name);
    const left = await fyo.getValue(
      'PurchaseInvoice',
      pi.name,
      'outstandingAmount'
    );
    t.equal((left as Any).round(2), '0.00', `${party}: nothing left owed`);
  }
  t.end();
});

test('issue 439: a rate in dong is given back as the tool takes it', async (t) => {
  const { name } = await write('create_draft_purchase_invoice', {
    ...bill({ items: lines('254000000') }),
    vndRate: '25400',
  });
  await post('PurchaseInvoice', name);
  const { journalEntry: paid } = await write('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: name,
    amount: '254000000',
    vndRate: '25400',
    date: '2026-09-01',
    cashAccount: accountName('1111'),
    paymentMethod: 'Cash',
  });
  await post('JournalEntry', paid.name);
  const date = '2026-12-31';
  const { journalEntry: rates } = await write('create_draft_revaluation', {
    date,
    invoicesOnly: true,
    rates: [{ currency: 'VND', vndRate: '26000' }],
  });
  await post('JournalEntry', rates.name);
  const { approval } = await write('request_approval', {
    schemaName: 'JournalEntry',
    name: paid.name,
    action: 'cancel',
  });
  const decision = {
    decision: 'approve',
    approverId: 'o',
    approverKind: 'human',
    reason: 'issue 439',
  };
  await decideApproval(fyo, approval.id, decision as Any, TOKEN);
  await write('cancel_document', {
    schemaName: 'JournalEntry',
    name: paid.name,
  });

  const check = async () =>
    (
      await read('get_period_close_check', {
        fromDate: '2026-01-01',
        toDate: date,
      })
    ).yearEnd;
  const { foreignInvoicesNotRevalued: found, foreignRatesAgain } =
    await check();
  const one = found.find((x: Any) => x.name === name);
  t.equal(one.changed.vndRate, '26000', 'the rate as the bank prints it');
  t.equal(Number(one.changed.gain), 230.77, '10,000.00 less 9,769.23');
  t.deepEqual(foreignRatesAgain, [{ currency: 'VND', vndRate: '26000' }]);
  const again = await write('create_draft_revaluation', {
    date,
    invoicesOnly: true,
    rates: foreignRatesAgain,
  });
  await post('JournalEntry', again.journalEntry.name);
  const left = (await check()).foreignInvoicesNotRevalued ?? [];
  t.notOk(
    left.some((x: Any) => x.name === name),
    'nothing left of it'
  );
  t.end();
});

test('vndRate for a bill in euro: said by its currency', async (t) => {
  const pi = await write(
    'create_draft_purchase_invoice',
    bill({ exchangeRate: '1.08', items: lines('1000') }, 'EU Co')
  );
  await post('PurchaseInvoice', pi.name);
  const e = await refused('create_draft_payment', {
    invoiceType: 'PurchaseInvoice',
    invoice: pi.name,
    amount: '1000',
    date: '2026-08-20',
    cashAccount: bank,
    paymentMethod: 'Cash',
    vndRate: '25400',
  });
  t.ok(
    e.message.includes(
      `vndRate: is only for an invoice in VND, or one in USD paid from a VND account; ${pi.name} is in EUR: give exchangeRate`
    ),
    e.message
  );
  t.end();
});

test('an order draft saved with exchangeRate keeps it until it changes', async (t) => {
  const order = {
    party: 'NCC',
    date: '2026-08-06',
    items: lines('100000000'),
  };
  const made = await write('create_draft_purchase_order', {
    ...order,
    vndRate: '25400',
  });
  const { name } = made.order ?? made;
  // As the tools saved it before issue 276.
  await fyo.db.update('PurchaseOrder', { name, exchangeRate: 0.000039 });
  fyo.doc.removeFromCache('PurchaseOrder', name);
  const kept = await write('update_draft_order', {
    ...order,
    name,
    exchangeRate: '0.000039',
  });
  t.equal((kept.order ?? kept).exchangeRate, 0.000039, 'the same rate again');
  const other = await refused('update_draft_order', {
    ...order,
    name,
    exchangeRate: '0.00004',
  });
  t.ok(/^exchangeRate: .*give vndRate/.test(other.message), other.message);

  await fyo.db.update('PurchaseOrder', { name, exchangeRate: null });
  fyo.doc.removeFromCache('PurchaseOrder', name);
  await fyo.singles.AccountingSettings!.setAndSync(
    'purchaseOrderApprovalAbove',
    fyo.pesa(5000)
  );
  const doc = (await fyo.doc.getDoc('PurchaseOrder', name)) as Any;
  const none = await signOffRequirement(doc).catch((e: Error) => e);
  t.ok(
    /set the order's rate \(vndRate\)/.test(String(none)),
    `without a rate: ${String(none)}`
  );
  // And the field the tools name is the one in the words.
  const euro = await write('create_draft_purchase_order', {
    ...order,
    party: 'EU Co',
    exchangeRate: '1.08',
  });
  const euroName = (euro.order ?? euro).name as string;
  await fyo.db.update('PurchaseOrder', { name: euroName, exchangeRate: null });
  fyo.doc.removeFromCache('PurchaseOrder', euroName);
  for (const [of, field] of [
    [name, 'vndRate'],
    [euroName, 'exchangeRate'],
  ]) {
    const asked = await refused('request_approval', {
      schemaName: 'PurchaseOrder',
      name: of,
      action: 'confirm',
    });
    const confirmed = await refused('confirm_order', { order: of });
    t.deepEqual(
      [asked.details?.field, asked.details?.fix, confirmed.details?.field],
      [field, field, field],
      `${field}: at the request and at the confirm`
    );
    for (const e of [asked, confirmed])
      t.ok(e.message.includes(`set the order's rate (${field})`), e.message);
  }
  t.end();
});

test("a party's account: its own currency or the books', no third", async (t) => {
  const euro = (
    await write('create_account', {
      name: 'Payables in euro',
      parentAccount: await fyo.getValue('Account', payable, 'parentAccount'),
      isGroup: false,
      accountType: 'Payable',
      accountNumber: '331-EUR',
      currency: 'EUR',
    })
  ).account.name;
  const e = await refused('update_party_account', {
    party: 'NCC',
    account: euro,
  });
  t.ok(
    e.message.includes(`"${euro}" is in EUR; NCC is in VND`),
    `a dong supplier: ${String(e.message)}`
  );
  const own = await write('update_party_account', {
    party: 'EU Co',
    account: euro,
  });
  t.equal(own.defaultAccount, euro, 'a euro supplier takes it');
  t.end();
});

closeTestFyo(fyo, __filename);
