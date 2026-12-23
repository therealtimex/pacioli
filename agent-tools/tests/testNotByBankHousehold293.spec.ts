/**
 * Issue 293, part 2: a household's yearly settlement names its big purchases
 * paid in cash. Synthetic (shared rule 9). `today` is given, never the clock.
 */
import test from 'tape';
import { householdIncomeSettlement } from '../householdIncomeTax';
import { withCashCost } from '../notByBank';
import { kit } from './notByBankKit';
import { Any, closeAll, make, status } from './vatCompany287';

const settled = async (c: Any, year = 2026, today = '2026-12-31') =>
  (await householdIncomeSettlement(c.fyo, year, today)) as Any;
const short = (rows: Any[]) =>
  rows.map((r) => [r.bill, r.reason, Number(r.cost), r.on]);

test('293: a household on income, its yearly settlement', async (t) => {
  const c = await make('household', status('taxableIncome'), false);
  const k = kit(c);
  const buy = async (net: number, date: string, from = '1111', paid = date) => {
    const bill = await k.bill(await k.supplier(), net, date);
    await k.pay(bill, net * 1.1, paid, from);
    return bill;
  };
  const none = await settled(c);
  t.same(
    none.notByBank.map((v: Any) => [v.from, v.off.rows, v.toCheck]),
    [
      ['2026-01-01', [], []],
      ['2025-01-01', [], []],
    ],
    'the year and the year before, empty'
  );
  const early = await buy(5e6, '2026-03-04');
  const cash = await buy(5e6, '2026-03-05', '1111', '2026-03-20');
  await buy(5e6, '2026-08-05', '1121');
  await buy(4e6, '2026-08-05');
  const s = await settled(c);
  const [year, before] = s.notByBank;
  t.same(
    [short(year.off.rows), Number(year.off.total)],
    [[[cash, 'paidInCash', 5500000, '2026-03-20']], 5500000],
    'in cash: with its VAT, which a household doesn’t deduct'
  );
  t.same(
    short(year.toCheck),
    [[early, 'householdRule', 5500000, '2026-03-04']],
    'dated before 5 March 2026: to check, not added up'
  );
  t.same(before.off.rows, [], 'nothing of the year before');
  t.notOk(/VAT|contract/.test(year.note), 'no word about VAT to the agent');
  const books = c.fyo.singles.SystemSettings as Any;
  const { currency } = books;
  books.currency = 'USD';
  t.same(
    (await settled(c)).notByBank.map((v: Any) => [
      v.unread,
      /so these weren't checked/.test(v.note),
    ]),
    [
      ['currency', true],
      ['currency', true],
    ],
    'books in another currency: the note says that nothing was checked'
  );
  books.currency = currency;
  const paper = (x: Any) => [
    x.form,
    x.lines.map((l: Any) => l.code),
    x.checks.map((y: Any) => y.id),
    x.notes.map((y: Any) => y.key),
  ];
  t.same(paper(s), paper(none), 'the form, its checks and notes as before');
  const next = await settled(c, 2027, '2027-01-15');
  t.same(
    next.notByBank.map((v: Any) => v.off.rows.length),
    [0, 1],
    'on the next year’s, as the year before'
  );

  // The warning before the payment holds from the same day.
  const asks = async (date: string) => {
    const bill = await k.bill(await k.supplier(), 5e6, date);
    const name = await k.pays(bill, 5.5e6, date);
    const { cashCost } = (await withCashCost(c.fyo, {
      schemaName: 'Payment',
      name,
    })) as Any;
    t.notOk(/older limit/.test(cashCost.note), `${date}: no older limit`);
    return [cashCost.cost && Number(cashCost.cost), cashCost.bills[0].check];
  };
  t.same(
    [await asks('2026-03-04'), await asks('2026-03-05')],
    [
      [null, 'householdRule'],
      [5500000, undefined],
    ],
    'before the payment: to check until 4 March'
  );
  t.end();
});

test('293: a household on revenue has no such list', async (t) => {
  const c = await make('household', status('revenuePercent'), false);
  const k = kit(c);
  const bill = await k.bill(await k.supplier(), 5e6, '2026-08-05');
  await k.pay(bill, 5.5e6, '2026-08-05');
  const s = await settled(c);
  t.same([s.form, s.notByBank], [null, undefined], 'no form, no list');
  const next = await k.bill(await k.supplier(), 5e6, '2026-08-06');
  const { cashCost } = await withCashCost(c.fyo, {
    schemaName: 'Payment',
    name: await k.pays(next, 5.5e6, '2026-08-06'),
  });
  t.notOk(cashCost, 'and no notice before a payment: cash costs it nothing');
  t.end();
});

test('close', async (t) => {
  await closeAll();
  t.end();
});
