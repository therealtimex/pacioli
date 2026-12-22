/**
 * Task al1 (#283, #282; the verifier's follow-ups to verdict 5): an opening
 * that fits only because months are still posted for a returned or cancelled
 * source says so, as they may be taken back already. Also what the forecast
 * and the month's draft say of a returned one.
 */
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { approvalsPostingGate } from '../postingGate';
import { Any } from './fa3Company';
import { M, returnsCompany } from './returnsCompany';

const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;
type Company = Awaited<ReturnType<typeof returnsCompany>>;
const both = (
  title: string,
  run: (t: test.Test, c: Company, sale: boolean) => Promise<void>
) => {
  for (const sale of [false, true])
    test(`${sale ? 'income' : 'costs'}: ${title}`, async (t) => {
      const fyo = getTestFyo({ postingGate: approvalsPostingGate });
      t.teardown(() => fyo.close());
      await run(t, await returnsCompany(fyo, sale), sale);
    });
};

for (const how of ['returned', 'cancelled'])
  both(`an opening on an account of one ${how}`, async (t, c, sale) => {
    const a = await c.invoice('2026-03-05', 6);
    await c.plan('A', a);
    for (const m of ['2026-03', '2026-04']) await c.month(m);
    if (how === 'returned') await c.giveBack(a, '2026-05-10', 6);
    else {
      await c
        .knex(sale ? 'SalesInvoice' : 'PurchaseInvoice')
        .where({ name: a })
        .update({ cancelled: 1 });
      await c.knex('AccountingLedgerEntry').where({ referenceName: a }).del();
    }
    const [account, target] = sale ? ['3387', '5113'] : ['242', '6422'];
    const put = (millions: number) =>
      c.je('2026-05-12', [
        { account, [sale ? 'credit' : 'debit']: String(millions * M) },
        {
          account: '1121-07',
          [sale ? 'debit' : 'credit']: String(millions * M),
        },
      ]);
    const open = (code: string, total: number): Promise<Any> =>
      c
        .write('create_allocation_schedule', {
          code,
          kind: sale ? 'Deferred Revenue' : 'Prepaid Expense',
          openingDate: '2026-05-31',
          total: String(total),
          balanceAccount: account,
          targetAccount: target,
          months: 3,
        })
        .catch((e: Error) => e.message);
    await put(3);
    t.ok(
      /holds .* less than the schedules/.test(await open('O1', 3 * M + 1)),
      'more than the account can hold is refused'
    );
    const right = await open('O1', 3 * M);
    const { openingAllowance: x } = right;
    t.deepEqual(
      [Number(x.amount), x.schedules, x.asOf],
      [2 * M, ['A'], '2026-05-31'],
      'the right amount is let in, and what it leans on is said'
    );
    t.ok(
      x.words.en.includes(`${c.acc(account)} holds 2,000,000 less`) &&
        x.words.en.includes("O1's total is 2,000,000 too high") &&
        x.words.vi.includes('ít hơn 2.000.000') &&
        x.words.vi.includes('31/05/2026'),
      `${x.words.en} / ${x.words.vi}`
    );
    // Taken back by hand, and one the account does hold.
    await c.byHand('2026-05-31', 2);
    await put(1);
    t.equal(
      (await open('O2', M)).openingAllowance,
      undefined,
      'nothing is said of one the account holds'
    );
    const more = await open('O3', M);
    t.equal(
      Number(more.openingAllowance?.amount),
      M,
      'one that counts the same money twice is let in, and says so'
    );
  });

both('only what is posted on its own account counts', async (t, c, sale) => {
  // Cancelled with two months posted, on the other kind's account.
  const source = await c.schedule('X', '6000000', 6, {}, !sale);
  for (const m of ['2026-03', '2026-04']) await c.month(m);
  await c.knex('JournalEntry').where({ name: source }).update({ cancelled: 1 });
  await c.knex('AccountingLedgerEntry').where({ referenceName: source }).del();
  const [account, target] = sale ? ['3387', '5113'] : ['242', '6422'];
  await c.je('2026-05-12', [
    { account, [sale ? 'credit' : 'debit']: String(3 * M) },
    { account: '1121-07', [sale ? 'debit' : 'credit']: String(3 * M) },
  ]);
  const said = await c
    .write('create_allocation_schedule', {
      code: 'O',
      kind: sale ? 'Deferred Revenue' : 'Prepaid Expense',
      openingDate: '2026-05-31',
      total: String(4 * M),
      balanceAccount: account,
      targetAccount: target,
      months: 3,
    })
    .then(() => '')
    .catch((e: Error) => e.message);
  t.ok(/holds .* less than the schedules/.test(said), `refused: ${said}`);
});

for (const [when, june, second, first, expected] of [
  ['the later day', 1, 1.5, 1.5, [M, '2026-06-30']],
  ['the opening’s own day', 3, 2, 2.5, [1.5 * M, '2026-05-31']],
] as const)
  both(`the largest shortfall is said: ${when}`, async (t, c, sale) => {
    const a = await c.invoice('2026-03-05', 6);
    await c.plan('A', a);
    for (const m of ['2026-03', '2026-04']) await c.month(m);
    await c.giveBack(a, '2026-05-10', 6);
    const [account, target] = sale ? ['3387', '5113'] : ['242', '6422'];
    for (const [date, millions] of [
      ['2026-05-12', 3],
      ['2026-06-10', june],
    ] as const)
      await c.je(date, [
        { account, [sale ? 'credit' : 'debit']: String(millions * M) },
        {
          account: '1121-07',
          [sale ? 'debit' : 'credit']: String(millions * M),
        },
      ]);
    const open = (code: string, openingDate: string, millions: number) =>
      c.write('create_allocation_schedule', {
        code,
        kind: sale ? 'Deferred Revenue' : 'Prepaid Expense',
        openingDate,
        total: String(millions * M),
        balanceAccount: account,
        targetAccount: target,
        months: 3,
      });
    await open('O2', '2026-06-30', second);
    const { openingAllowance: x } = await open('O1', '2026-05-31', first);
    t.deepEqual([Number(x.amount), x.asOf], expected);
  });

both('the forecast after a return', async (t, c) => {
  const planned = async () => {
    const out: [string, string, number][] = [];
    const walk = (x: Any) => {
      if (!x || typeof x !== 'object') return;
      if (x.kind === 'allocation' && x.monthEnd)
        out.push([x.referenceName, x.monthEnd.slice(5, 7), Number(x.amount)]);
      Object.values(x as object).forEach(walk);
    };
    walk(
      (
        await c.read('get_cash_forecast', {
          asOf: '2026-03-31',
          horizon: '12months',
        })
      ).rows
    );
    return out;
  };
  const a = await c.invoice('2026-03-05', 6);
  await c.plan('A', a);
  await c.month('2026-03');
  await c.giveBack(a, '2026-04-10', 2);
  t.deepEqual(
    await planned(),
    ['04', '05', '06', '07', '08'].map((m) => ['A', m, 600000]),
    'only what is left'
  );
  const b = await c.invoice('2026-03-05', 6);
  await c.plan('B', b, { total: '3000000', months: 3 });
  await c.giveBack(b, '2026-04-10', 2);
  t.notOk(
    (await planned()).some(([s]) => s === 'B'),
    'and nothing for a stopped one'
  );
});

both('too much booked: named once in the month’s answer', async (t, c) => {
  const a = await c.invoice('2026-03-05', 6);
  await c.plan('A', a);
  const march = (await c.month('2026-03')).journalEntry.name as string;
  for (const m of ['2026-04', '2026-05', '2026-06']) await c.month(m);
  await c.cancel(march);
  await c.giveBack(a, '2026-07-10', 4);
  // March is missing and later months hold more than it: it isn't said to be
  // covered by them as well, which would ask for something else.
  const x = await c.allocate('2026-03');
  t.deepEqual(
    [
      x.journalEntry,
      x.coveredLater,
      x.aboveTotal,
      x.returned.map((y: Any) => [y.schedule, y.state]),
    ],
    [null, undefined, undefined, [['A', 'too-much-booked']]]
  );
});

test('restore the token', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
