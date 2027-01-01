/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 377: a debit note is cancelled after a later one was entered. What
 * month end says is held against the same books without the cancelled note:
 * where they are the same it names nothing, where they aren't it names the
 * difference. Since issue 488 that cancel is refused, so it is made here as
 * earlier versions made it. Synthetic (shared rule 9).
 */
import test from 'tape';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import { cancelAlone } from './cancelAlone488';
import { Any, closeAll } from './vatCompany287';
import { goods, METHODS } from './vatGoods287';

const ALONE = /can't cancel debit note \S+ on its own/;
type Books = { stock: number; open: number; cost: number };
const NOTHING: Books = { stock: 0, open: 0, cost: 0 };
const less = (a: Books, b: Books): Books => ({
  stock: a.stock - b.stock,
  open: a.open - b.open,
  cost: a.cost - b.cost,
});

/** "note 2", "sell 1", "back 1", "buy 2 90000"; "cancel" cancels the first note. */
async function start(
  method: typeof METHODS[number],
  company: 'household' | 'tt133',
  units: number
) {
  const g = await goods(method, company);
  const item = await g.item();
  const receipt = await g.receive(
    [{ item, quantity: units, rate: 100000 }],
    '2026-12-01'
  );
  const line = company === 'tt133' ? { itemDiscountPercent: 10 } : {};
  const bill = await g.billOf(receipt, '2026-12-02', {
    [item]: { quantity: units, ...line },
  });
  const notes: Any[] = [];
  /** What the cancel of the first note says now. */
  let refusal = '';
  const enter = async (step: string, on: string) => {
    const [what, n, price] = step.split(' ');
    if (what === 'note')
      notes.push(await g.noteOf(bill, on, { [item]: Number(n) }));
    else if (what === 'sell') await g.ship(item, on, Number(n));
    else if (what === 'back')
      await g.sendBack(receipt, item, on, Number(n), 100000);
    else if (what === 'buy') {
      const its = { item, quantity: Number(n), rate: Number(price) };
      await g.billOf(await g.receive([its], on), on, {
        [item]: { quantity: Number(n) },
      });
    } else refusal = await cancelAlone(g.fyo, String(notes[0].name));
  };
  /** From the ledger alone, to the end of a year. */
  const books = async (to: string): Promise<Books> => {
    const rows = (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account', 'debit', 'credit', 'date'],
      filters: { reverted: false },
    })) as Any[];
    const sum = (no: string) =>
      Math.round(
        rows
          .filter((r) => r.account === g.acc(no))
          .filter((r) => new Date(r.date).getFullYear() <= Number(to))
          .reduce((a, r) => a + Number(r.debit) - Number(r.credit), 0)
      );
    return { stock: sum('1561'), open: sum('3389'), cost: sum('632') };
  };
  /** What month end says is too much, over all it names. */
  const named = async (to: string) => {
    const lines = await wrongAmounts(g.fyo, `${to}-12-31`);
    const sum = (all: number[]) => Math.round(all.reduce((a, x) => a + x, 0));
    return {
      lines: lines.length,
      cant: lines.some((l) => l.cant),
      byYear: lines.flatMap((l) =>
        l.cost.map((c) => [c.yearStart.slice(0, 4), Math.round(c.amount.float)])
      ),
      off: {
        stock: sum(
          lines.flatMap((l) => l.stock.map((s) => s.booked.sub(s.right).float))
        ),
        open: sum(lines.flatMap((l) => l.open.map((o) => o.amount.float))),
        cost: sum(lines.flatMap((l) => l.cost.map((c) => c.amount.float))),
      },
    };
  };
  return { enter, books, named, refusal: () => refusal };
}

// Units in, the steps, and at how many of them the amounts are off.
type Off = number | Record<'household' | 'tt133', number>;
const ORDERS: [string, number, string[], Off][] = [
  ['the issue', 3, ['note 2', 'sell 1', 'note 1', 'cancel', 'back 1'], 1],
  [
    'sold after',
    3,
    ['note 2', 'sell 1', 'note 1', 'cancel', 'back 1', 'sell 1'],
    1,
  ],
  ['sold first', 3, ['sell 1', 'note 2', 'note 1', 'cancel', 'back 1'], 1],
  [
    'more units',
    6,
    ['note 4', 'sell 2', 'note 2', 'cancel', 'back 1', 'back 1'],
    2,
  ],
  [
    'sold between the cancel and the goods',
    4,
    ['note 3', 'sell 1', 'note 1', 'cancel', 'sell 1', 'back 1'],
    2,
  ],
  ['none left', 3, ['note 2', 'sell 2', 'note 1', 'cancel', 'back 1'], 1],
  // At two prices the goods return's difference is a price's in part. First in,
  // first out has none, so it is off for one step.
  [
    'two prices, cheaper',
    7,
    ['buy 3 90000', 'note 5', 'sell 4', 'note 2', 'cancel', 'back 2'],
    { household: 2, tt133: 1 },
  ],
  [
    'two prices, dearer and later',
    3,
    ['note 1', 'buy 2 120000', 'sell 1', 'note 2', 'cancel', 'back 2'],
    { household: 2, tt133: 2 },
  ],
  [
    'two prices, one left',
    6,
    ['note 3', 'buy 1 120000', 'sell 5', 'note 1', 'cancel', 'back 1'],
    { household: 2, tt133: 2 },
  ],
];

for (const method of METHODS)
  for (const company of ['household', 'tt133'] as const)
    test(`month end after a cancelled note: ${method}, ${company}`, async (t) => {
      for (const [label, units, steps, off] of ORDERS) {
        const mine = await start(method, company, units);
        const twin = await start(method, company, units);
        const hasTwo = steps.some((s) => /buy/.test(s));
        let wrong = 0;
        let isCancelled = false;
        for (const [i, step] of steps.entries()) {
          const on = `2026-12-${String(i + 3).padStart(2, '0')}`;
          await mine.enter(step, on);
          if (step === 'cancel') {
            isCancelled = true;
            t.match(mine.refusal(), ALONE, `${label}: refused now`);
          }
          // The first note is never entered in the twin.
          if (step !== 'cancel' && i !== steps.findIndex((s) => /note/.test(s)))
            await twin.enter(step, on);
          if (!isCancelled) continue;
          const its = await mine.books('2026');
          const right = await twin.books('2026');
          const said = await mine.named('2026');
          const at = `${label}, after ${step} (${i + 1})`;
          const diff = less(its, right);
          // Two average costs can differ by a rounding.
          if (Object.values(diff).some((x) => Math.abs(x) > 3)) wrong++;
          else t.equal(said.lines, 0, `${at}: right, so nothing is named`);
          if (said.cant) continue;
          const [is, want] = [Object.values(said.off), Object.values(diff)];
          t.ok(
            is.every((x, i) => Math.abs(x - want[i]) <= (hasTwo ? 3 : 0)),
            `${at}: by the same sum (${is.join(', ')}; ${want.join(', ')})`
          );
        }
        const want =
          typeof off === 'number' ? off : method === 'FIFO' ? 1 : off[company];
        t.equal(wrong, want, `${label}: off for so many steps`);
      }
      t.end();
    });

test('month end after a cancelled note: the goods go back next year', async (t) => {
  for (const [company, sum] of [
    ['household', -10000],
    ['tt133', 10000],
  ] as const) {
    const mine = await start('MovingAverage', company, 3);
    const twin = await start('MovingAverage', company, 3);
    await mine.enter('note 2', '2026-12-03');
    for (const x of [mine, twin]) {
      await x.enter('sell 1', '2026-12-04');
      await x.enter('note 1', '2026-12-05');
    }
    await mine.enter('cancel', '');
    t.match(mine.refusal(), ALONE, `${company}: refused now`);
    for (const x of [mine, twin]) await x.enter('back 1', '2027-01-06');

    const old = less(await mine.books('2026'), await twin.books('2026'));
    t.deepEqual(old, { stock: 0, open: -sum, cost: sum }, `${company}: 2026`);
    t.deepEqual((await mine.named('2026')).off, old, 'named at its end');
    const now = less(await mine.books('2027'), await twin.books('2027'));
    t.deepEqual(now, NOTHING, 'right since');
    const said = await mine.named('2027');
    t.deepEqual(said.off, NOTHING, 'no amount is off in all');
    t.deepEqual(
      said.byYear,
      [
        ['2026', sum],
        ['2027', -sum],
      ],
      'only the year of the cost is'
    );
  }
  t.end();
});

test('close', closeAll);
