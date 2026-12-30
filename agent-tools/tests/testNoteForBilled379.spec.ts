/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
/**
 * Issue 379: a receipt has goods at two prices, and some that no bill was for
 * go back. A debit note is for goods that a bill was for: it changes nothing on
 * those, and its own go back at their price, whichever document comes first. In
 * every country. Synthetic (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { waitingNotes } from 'models/inventory/waitingNotes';
import test from 'tape';
import { withReturnReason } from 'tests/helpers';
import { company, COUNTRIES, METHODS } from './linePrices358';
import type { Country, Line, Method } from './linePrices358';
import { closeAll } from './vatCompany287';
import { day, goods, VAT } from './vatGoods287';

type Any = any;
type Kind = 'household' | 'tt133';
const PRICES = [100000, 120000];
/** B: the bill, U: goods without one back, N: the note, R: its goods back. */
const ORDERS = ['UBNR', 'BNRU', 'BUNR', 'BNUR'];
/** Units billed, back without a bill, and on the debit note, by line. */
const CASES: [string, number[], number[], number[]][] = [
  ['the note for the cheaper ones', [4, 2], [0, 2], [1, 0]],
  ['the note for the dearer ones', [2, 4], [2, 0], [0, 1]],
  ['the note for both', [4, 2], [0, 2], [1, 1]],
];
const lines = (units: number[]) =>
  units.map((n, i): Line => [n, PRICES[i]]).filter(([n]) => n);
const worth = (units: number[]) =>
  units.reduce((a, n, i) => a + n * PRICES[i], 0);

for (const country of Object.keys(COUNTRIES) as Country[])
  for (const method of METHODS)
    for (const [label, billed, without, noted] of CASES)
      test(`${country}, ${method}: ${label}`, async (t) => {
        for (const order of ORDERS)
          for (const sold of [0, 1]) {
            const c = await company(country, method);
            await c.receive(lines([4, 4]));
            if (sold) await c.sell(sold);
            let bill: Doc | undefined;
            for (const step of order) {
              if (step === 'B') bill = await c.bill(lines(billed));
              if (step === 'U') await c.send(lines(without));
              if (step === 'N') await c.credit(bill!, noted);
              if (step === 'R') await c.send(lines(noted));
            }
            const [stock, cost, open] = await c.now();
            const kept = 880000 - worth(without) - worth(noted);
            const said = `${order}, ${sold} sold`;
            t.equal(open, 0, `${said}: nothing stays open`);
            t.equal(
              stock + cost,
              kept,
              `${said}: the goods kept, as they cost`
            );
            await c.close();
          }
      });

for (const method of METHODS)
  test(`${method}: the note is cancelled again`, async (t) => {
    const c = await company('United States', method);
    await c.receive(lines([4, 4]));
    const bill = await c.bill(lines([4, 2]));
    await c.send(lines([0, 2]));
    const note = await c.credit(bill, [1, 0]);
    t.deepEqual(await c.now(), [640000, 0, -100000], 'it waits for its goods');
    await note.cancel();
    t.deepEqual(await c.now(), [640000, 0, 0], 'as before it');
    await c.close();
  });

/** The same documents for a company in Vietnam, with VAT. */
async function withVat(kind: Kind, method: Method, discount = 0) {
  const g = (await goods(method, kind)) as Any;
  const item = await g.item();
  let n = 0;
  const date = () => `2026-12-${String(++n).padStart(2, '0')}`;
  let receipt: Doc;
  const its = (all: Line[]) => all.filter(([units]) => units);
  const more = discount ? { itemDiscountPercent: discount } : {};
  return {
    fyo: g.fyo,
    receive: async (all: Line[]) =>
      (receipt = await g.receive(
        its(all).map(([quantity, rate]) => ({ item, quantity, rate })),
        date()
      )) as Doc,
    send: (all: Line[]): Promise<Doc> =>
      g.post(
        'PurchaseReceipt',
        { party: 'NCC', date: day(date()), returnAgainst: receipt.name },
        its(all).map(([quantity, rate]) => ({
          item,
          location: g.location,
          quantity: -quantity,
          rate,
        }))
      ),
    sell: (units: number): Promise<Doc> => g.ship(item, date(), units),
    bill: (all: Line[]): Promise<Doc> =>
      g.post(
        'PurchaseInvoice',
        {
          party: 'NCC',
          date: day(date()),
          account: g.acc('331'),
          backReference: receipt.name,
        },
        its(all).map(([quantity, rate]) => ({
          item,
          account: g.acc('3389'),
          quantity,
          rate,
          tax: VAT,
          ...more,
        }))
      ),
    /** For these units of the bill's lines, which are at `prices`. */
    credit: async (bill: Doc, units: number[], prices = PRICES) => {
      const note = withReturnReason(
        (await (bill as Any).getReturnDoc()) as Any
      );
      await note.set('date', day(date()));
      for (const l of [...note.items] as Any[]) {
        const quantity = units[prices.indexOf(Math.round(l.rate.float))];
        if (quantity) await l.set('quantity', -quantity);
        else await note.remove('items', note.items.indexOf(l));
      }
      await note.sync();
      await note.submit();
      return note as Doc;
    },
    now: async () => {
      const sum = await g.balances('1561', '632', '3389');
      return ['1561', '632', '3389'].map((a) => Math.round(sum[a]));
    },
    close: async () => {},
  };
}

type Books = Awaited<ReturnType<typeof withVat>>;
/** Every kind of company, and what a unit costs of its price there. */
const KINDS: [string, number, (method: Method) => Promise<Books>][] = [
  ...(Object.keys(COUNTRIES) as Country[]).map(
    (country): typeof KINDS[number] => [
      country,
      1,
      async (method) => {
        const c = (await company(country, method)) as Any;
        const credit = (bill: Doc, units: number[]) => c.credit(bill, units);
        return { ...c, credit };
      },
    ]
  ),
  ['household', 1.1, (method) => withVat('household', method)],
  ['VAT deducted', 1, (method) => withVat('tt133', method)],
  ['10% discount', 0.9, (method) => withVat('tt133', method, 10)],
];

for (const kind of ['household', 'tt133'] as const)
  for (const method of METHODS)
    for (const [label, billed, without, noted] of CASES)
      test(`${kind}, VAT, ${method}: ${label}`, async (t) => {
        const each = kind === 'household' ? 1.1 : 1;
        for (const order of ORDERS) {
          const c = await withVat(kind, method);
          await c.receive(lines([4, 4]));
          let bill: Doc | undefined;
          for (const step of order) {
            if (step === 'B') bill = await c.bill(lines(billed));
            if (step === 'U') await c.send(lines(without));
            if (step === 'N') await c.credit(bill!, noted);
            if (step === 'R') await c.send(lines(noted));
          }
          const [stock, , open] = await c.now();
          const kept = billed.map((q, i) => q - noted[i]);
          t.equal(open, 0, `${order}: nothing stays open`);
          t.equal(
            stock,
            Math.round(worth(kept) * each),
            `${order}: the goods kept, as they cost`
          );
        }
      });

/** What Month end names: the units of notes and of goods without one. */
const waits = async ({ fyo }: { fyo: Any }) => {
  const { notes, backs } = (await waitingNotes(fyo, '2026-12-31')) as Any;
  const of = (list: Any[]) =>
    list.map((x) => [
      x.goods.reduce((a: number, g: Any) => a + g.units, 0),
      x.amount.float,
    ]);
  return [of(notes), of(backs)];
};

/**
 * The return names one line, the note another, and the bill for the goods that
 * went back comes last: it moves what the prices differ by.
 */
for (const [kind, each, books] of KINDS)
  for (const method of METHODS)
    test(`${kind}, ${method}: the bill for those comes last`, async (t) => {
      for (const [order, first, last] of [
        ['UN', [4, 0], [0, 4]],
        ['NU', [4, 0], [0, 4]],
        ['UN', [4, 2], [0, 2]],
        ['NU', [4, 2], [0, 2]],
      ] as [string, number[], number[]][])
        for (const sold of [0, 2]) {
          const said = `${String(first)}, ${order}, ${sold} sold`;
          const c = await books(method);
          await c.receive(lines([4, 4]));
          const bill = await c.bill(lines(first));
          for (const step of order)
            if (step === 'U') await c.send(lines([0, 1]));
            else await c.credit(bill, [1, 0]);
          t.deepEqual(
            await waits(c),
            [[[1, Math.round(100000 * each)]], []],
            `${said}: the note waits, and Month end names it`
          );
          if (sold) await c.sell(sold);
          await c.bill(lines(last));
          const [stock, cost, open] = await c.now();
          t.equal(open, 0, `${said}: nothing stays open`);
          t.equal(stock + cost, Math.round(780000 * each), `${said}: the cost`);
          t.deepEqual(await waits(c), [[], []], `${said}: nothing waits`);
          await c.close();
        }
    });

/** 10 at 100,000 and 2 for free; the bill leaves the free ones out. */
for (const [kind, each, books] of KINDS)
  for (const method of METHODS) {
    const at = (n: number) => Math.round(n * each);
    const prices = [100000, 0];
    const came: Line[] = [
      [10, 100000],
      [2, 0],
    ];
    const billed: Line[] = [[10, 100000]];
    const free: Line[] = [[2, 0]];
    const paid: Line[] = [[2, 100000]];
    test(`${kind}, ${method}: free goods, not on the bill`, async (t) => {
      for (const order of ['UN', 'NU'])
        for (const sold of [0, 3])
          for (const way of ['the others go back too', 'entered again']) {
            const said = `${order}, ${sold} sold, ${way}`;
            const c = await books(method);
            await c.receive(came);
            const bill = await c.bill(billed);
            let back: Doc | undefined;
            let note: Doc | undefined;
            for (const step of order)
              if (step === 'U') back = await c.send(free);
              else note = await c.credit(bill, [2, 0], prices);
            let [stock, cost, open] = await c.now();
            t.deepEqual(
              [stock + cost, open],
              [at(1000000), -at(200000)],
              `${said}: the note waits`
            );
            t.deepEqual(await waits(c), [[[2, at(200000)]], []], said);
            if (sold) await c.sell(sold);
            // With VAT in the cost, or a discount, a note after the goods went
            // back is cancelled first, and entered again: Pacioli says so.
            const isFirst = way === 'entered again' && order === 'UN';
            const isAgain = isFirst && each !== 1;
            if (isAgain) {
              const why = await back!.cancel().then(
                () => '',
                (e: Error) => e.message
              );
              t.match(
                why,
                RegExp(`first cancel PurchaseInvoice ${note!.name!}`)
              );
              await note!.cancel();
            }
            if (way === 'entered again') await back!.cancel();
            await c.send(paid);
            if (isAgain) await c.credit(bill, [2, 0], prices);
            [stock, cost, open] = await c.now();
            t.deepEqual([stock + cost, open], [at(800000), 0], said);
            t.deepEqual(await waits(c), [[], []], said);
            await c.close();
          }
    });
    test(`${kind}, ${method}: free goods on the bill`, async (t) => {
      for (const order of ['UN', 'NU']) {
        const c = await books(method);
        await c.receive(came);
        const bill = await c.bill(came);
        for (const step of order)
          if (step === 'U') await c.send(free);
          else await c.credit(bill, [2, 0], prices);
        const [stock, , open] = await c.now();
        t.deepEqual(
          [stock, open],
          [at(800000), 0],
          `${order}: they are for it`
        );
        await c.close();
      }
    });
  }

test('average cost, a discount: two debit notes at the same price', async (t) => {
  const c = await withVat('tt133', 'MovingAverage', 10);
  await c.receive([
    [4, 100000],
    [5, 80000],
  ]);
  await c.sell(1);
  const first = await c.bill([[2, 100000]]);
  await c.send([[3, 80000]]);
  await c.sell(4);
  const second = await c.bill([[1, 100000]]);
  await c.send([[1, 80000]]);
  const before = (await c.now())[2];
  await c.credit(first, [2]);
  const one = (await c.now())[2];
  await c.credit(second, [1]);
  const two = (await c.now())[2];
  t.equal(one - before, -200000, 'the first, for 2 at 100,000');
  t.equal(two - one, -100000, 'the second, for 1 at 100,000');
});

test('close', closeAll);
