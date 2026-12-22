/**
 * Issue 272 (task wo1): S2b-DNSN, S2c-HKD and a household's yearly settlement
 * say when a payment closed for less is inside the costs, each case by
 * itself, and no figure moves. Synthetic companies (rule 9).
 */
import test from 'tape';
import { AccountTypeEnum } from 'models/baseModels/Account/types';
import { Payment } from 'models/baseModels/Payment/Payment';
import { Invoice } from 'models/baseModels/Invoice/Invoice';
import { WRITE_OFF_COST_WORDS } from 'regional/books/vnWriteOffCosts';
import { findBook } from 'regional/books';
import { householdIncomeSettlement } from '../householdIncomeTax';
import { accountingBookPrintModel } from '../tools/books';
import { invokeAgentTool } from '../invoke';
import type { Any, Co } from './heldVatCompany';
import { closeAll, company, FROM, settings, tied, TO } from './heldVatCompany';

const micro = (code?: string) =>
  company('micro', FROM, TO, ['deduction', 'taxableIncome'], code);
const S2B = 'VN-S2b-DNSN';
const S2C = 'VN-S2c-HKD';
const costs = (b: Any) => b.sections.find((s: Any) => s.key === 'costs');
const lines = async (c: Co, id = S2B, from = FROM, to = TO) =>
  (costs(await c.book(id, from, to)).writeOffCosts ?? []).map((x: Any) => [
    x.kind,
    x.amount,
  ]);
const sale = { way: 'new' as const, date: '2026-08-03', net: 100000, off: 0 };

test('the four cases, each added up by itself', async (t) => {
  const c = await micro();
  t.deepEqual(await lines(c), [], 'nothing closed for less: no line');
  const sold = await c.pay(sale);
  const bought = await c.pay({ ...sale, out: true });
  t.deepEqual(await lines(c), [], 'payments in full: no line');

  await c.pay({ ...sale, off: 10000 });
  t.deepEqual(await lines(c), [['notPaid', '10000.00']], 'a customer');
  await c.refund({ of: sold, date: '2026-08-10', off: 10000 });
  t.deepEqual(
    await lines(c),
    [
      ['notPaid', '10000.00'],
      ['letOffIncome', '10000.00'],
    ],
    '10,000 against 10,000: both show, though the costs are the same'
  );
  await c.pay({ ...sale, out: true, off: 3000 });
  await c.refund({ of: bought, date: '2026-08-11', off: 700 });
  const b = await c.book(S2B, FROM, TO);
  t.deepEqual(await lines(c), [
    ['notPaid', '10000.00'],
    ['letOffIncome', '13000.00'],
    ['notPaidBack', '700.00'],
  ]);
  // Bought 200,000, 100,000 returned; + 10,000 − 10,000 − 3,000 + 700.
  t.equal(costs(b).rows[0].cells.amount, '97700.00', 'the costs, by hand');
  t.ok(tied(b), 'the book ties to the ledger');
  t.deepEqual(
    b.sections.filter((s: Any) => s.writeOffCosts).map((s: Any) => s.key),
    ['costs'],
    'said once, under the costs'
  );
  t.deepEqual(
    await lines(c, S2B, FROM, '2026-08-09'),
    [
      ['notPaid', '10000.00'],
      ['letOffIncome', '3000.00'],
    ],
    'only the period’s'
  );
});

test('read from what was posted, not from today’s settings', async (t) => {
  const c = await micro();
  const p = await c.pay({ ...sale, off: 10000 });
  await (
    await c.fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({ writeOffAccount: c.acc('711') } as Any);
  t.deepEqual(await lines(c), [['notPaid', '10000.00']], 'account changed');
  await c.pay({ ...sale, off: 4000 });
  await c.pay({ ...sale, out: true, off: 2000 });
  t.deepEqual(
    await lines(c),
    [['notPaid', '10000.00']],
    'on 711, outside the costs: no line'
  );
  await ((await c.fyo.doc.getDoc('Payment', p)) as Payment).cancel();
  t.deepEqual(await lines(c), [], 'cancelled: no line');
});

test('posted before issue 263, the line is the same', async (t) => {
  const c = await micro();
  await c.pay({ ...sale, way: 'old', off: 10000 });
  await c.pay({ ...sale, way: 'old', out: true, off: 3000 });
  t.deepEqual(await lines(c), [
    ['notPaid', '10000.00'],
    ['letOffIncome', '3000.00'],
  ]);
});

test('a transfer with a fee kept back is nobody’s write-off', async (t) => {
  const c = await micro();
  const bank = (
    (await c.fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: AccountTypeEnum.Bank, isGroup: false },
    })) as { name: string }[]
  )[0].name;
  const p = c.fyo.doc.getNewDoc('Payment', {
    party: 'Cust',
    date: new Date('2026-08-05'),
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: c.acc('1111'),
    paymentAccount: bank,
    amount: c.fyo.pesa(50000),
    writeoff: c.fyo.pesa(1000),
  } as Any) as Payment;
  await p.sync();
  await p.submit();
  const b = await c.book(S2B, FROM, TO);
  t.notEqual(costs(b).rows[0].cells.amount, '0.00', 'it is in the costs');
  t.notOk(costs(b).writeOffCosts, 'and has no line');
});

test('a payment on account, with no invoice: whose it is by the party’s account', async (t) => {
  const c = await micro();
  for (const [party, account] of [
    ['Cust', c.acc('131')],
    ['Supp', c.acc('331')],
  ]) {
    const p = c.fyo.doc.getNewDoc('Payment', {
      party,
      date: new Date('2026-08-05'),
      paymentType: 'Receive',
      paymentMethod: 'Cash',
      account,
      paymentAccount: c.acc('1111'),
      amount: c.fyo.pesa(50000),
      writeoff: c.fyo.pesa(party === 'Cust' ? 1000 : 700),
    } as Any) as Payment;
    await p.sync();
    await p.submit();
  }
  t.deepEqual(await lines(c), [
    ['notPaid', '1000.00'],
    ['notPaidBack', '700.00'],
  ]);
});

test('a payment straight onto a cost account: only its write-off is said', async (t) => {
  const c = await micro('811');
  const p = c.fyo.doc.getNewDoc('Payment', {
    party: 'Supp',
    date: new Date('2026-08-05'),
    paymentType: 'Pay',
    paymentMethod: 'Cash',
    account: c.acc('1111'),
    paymentAccount: c.acc('6422'),
    amount: c.fyo.pesa(50000),
    writeoff: c.fyo.pesa(1000),
  } as Any) as Payment;
  await p.sync();
  await p.submit();
  const b = await c.book(S2B, FROM, TO);
  t.equal(costs(b).rows[0].cells.amount, '49000.00', '50,000 less 1,000');
  t.deepEqual(await lines(c), [['letOffIncome', '1000.00']]);
});

test('an invoice in US dollars takes no payment with a write-off', async (t) => {
  const c = await micro();
  await c.fyo.doc
    .getNewDoc('Party', {
      name: 'Abroad',
      role: 'Customer',
      currency: 'USD',
      defaultAccount: c.acc('131'),
    })
    .sync();
  const inv = c.fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Abroad',
    account: c.acc('131'),
    date: new Date('2026-08-03'),
  } as Any) as Invoice;
  await inv.set('party', 'Abroad');
  await inv.set('exchangeRate', 25000);
  await inv.append('items', { item: 'Thing', quantity: 1 });
  await inv.items![0].set('rate', c.fyo.pesa(100));
  await inv.sync();
  await inv.submit();
  const p = inv.getPayment() as Payment;
  await p.set('date', new Date('2026-08-04'));
  await p.set('paymentMethod', 'Cash');
  await p.set('paymentAccount', c.acc('1111'));
  await p.set('writeoff', c.fyo.pesa(50000));
  t.equal(inv.currency, 'USD');
  // Its settlement is a journal entry, which has no write-off, so a line's
  // amount is always the payment's own đồng.
  try {
    await p.sync();
    await p.submit();
    t.fail('it was posted');
  } catch (e) {
    t.equal((e as Error).name, 'ForeignInvoiceError', 'refused');
  }
  t.deepEqual(await lines(c), [], 'no line');
});

test('a sale last year, closed for less this year', async (t) => {
  const c = await micro();
  const inv = c.fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Cust',
    date: new Date('2026-08-03'),
    items: [{ item: 'Thing', quantity: 1, rate: c.fyo.pesa(100000) }],
  } as Any) as Invoice;
  await inv.runFormulas();
  await inv.sync();
  await inv.submit();
  const p = inv.getPayment() as Payment;
  await p.set('date', new Date('2027-01-05'));
  await p.set('paymentMethod', 'Cash');
  await p.set('paymentAccount', c.acc('1111'));
  await p.set('writeoff', c.fyo.pesa(10000));
  await p.sync();
  await p.submit();
  t.deepEqual(await lines(c, S2B, FROM, '2026-12-31'), [], 'not in 2026');
  const b = await c.book(S2B, '2027-01-01', TO);
  t.deepEqual(await lines(c, S2B, '2027-01-01'), [['notPaid', '10000.00']]);
  t.equal(b.totals.credit, '0.00', 'with no revenue beside it');
});

test('the words, in the agent’s answer, the CSV and the print', async (t) => {
  const c = await micro();
  await c.pay({ ...sale, off: 10000 });
  await c.pay({ ...sale, out: true, off: 3000 });
  const [first, second] = costs(await c.book(S2B, FROM, TO))
    .writeOffCosts as Any[];
  t.equal(
    first.words.en,
    "Costs include 10000.00 that customers didn't pay. The sale counts as revenue in full, even though this part wasn't collected. Whether it can be deducted depends on the reason: ask your accountant."
  );
  t.ok(second.words.en.includes('other income'), 'a company: other income');
  t.ok(second.words.local.includes('thu nhập khác'), 'and in Vietnamese');
  const { csv } = (
    await invokeAgentTool(c.fyo, 'get_accounting_book', {
      book: S2B,
      fromDate: FROM,
      toDate: TO,
      format: 'csv',
    })
  ).result as Any;
  for (const x of [first, second])
    t.ok(csv.includes(`${x.words.local} / ${x.words.en}`), `CSV: ${x.kind}`);
  const print = JSON.stringify(
    await accountingBookPrintModel(
      c.fyo,
      findBook(S2B)!,
      await c.book(S2B, FROM, TO)
    )
  );
  t.ok(
    print.includes("that customers didn't pay") &&
      print.includes('suppliers or customers let off'),
    'print'
  );
  for (const [kind, w] of Object.entries(WRITE_OFF_COST_WORDS))
    for (const [lang, s] of Object.entries(w))
      t.equal(s.split('{amount}').length, 2, `${kind} ${lang}: one amount`);
});

test('a household: S2c-HKD and the settlement, revenue instead, no figure moved', async (t) => {
  const M = 1_000_000;
  const year = async (off: number) => {
    const c = await company('household', '2026-01-01', '2026-12-31');
    for (const body of [
      {
        householdTaxStatus: {
          status: 'taxableIncome',
          effectiveFrom: '2026-01-01',
        },
      },
      {
        householdTaxSetup: {
          year: 2026,
          lines: [{ businessLine: 'services', sectorGroup: 'services' }],
        },
      },
    ])
      await settings(c.fyo, body);
    const at = { way: 'new' as const, date: '2026-03-03' };
    await c.pay({ ...at, net: 1500 * M, off: off * M });
    const bought = await c.pay({ ...at, out: true, net: 200 * M, off: 0 });
    await c.pay({ ...at, out: true, net: 100 * M, off: 0.3 * off * M });
    await c.refund({ of: bought, date: '2026-04-03', off: 0.1 * off * M });
    return {
      book: await c.book(S2C, '2026-01-01', '2026-12-31'),
      settlement: (await householdIncomeSettlement(c.fyo, 2026)) as Any,
    };
  };
  const { book, settlement } = await year(10);
  t.deepEqual(
    costs(book).writeOffCosts.map((x: Any) => [x.kind, x.amount]),
    [
      ['notPaid', '10000000.00'],
      ['letOff', '3000000.00'],
      ['notPaidBack', '1000000.00'],
    ]
  );
  t.ok(tied(book), 'S2c-HKD ties');
  t.equal(
    settlement.codes['10'],
    '108000000.00',
    '[10] = 300 − 200 + 10 − 3 + 1 million: nothing taken out'
  );
  const said = settlement.notes.filter((n: Any) => /^costs/.test(n.key));
  t.deepEqual(
    said.map((n: Any) => n.key),
    ['costsNotPaid', 'costsLetOff', 'costsNotPaidBack']
  );
  t.ok(said[1].words.en.includes('as revenue instead'), 'revenue');
  t.ok(said[1].words.vi.includes('tính vào doanh thu'), 'and in Vietnamese');
  t.notOk(/\{\w+\}/.test(JSON.stringify(said)), 'every amount filled');

  const none = await year(0);
  t.notOk(costs(none.book).writeOffCosts, 'without write-offs: no line');
  t.notOk(
    none.settlement.notes.some((n: Any) => /^costs/.test(n.key)),
    'and no note'
  );
  t.equal(none.settlement.codes['10'], '100000000.00', '[10] without them');
});

test('teardown', closeAll);
