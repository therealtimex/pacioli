/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return */
/**
 * Issue 460: Month end's list of bills at another price, beside the stock
 * movements that put the goods' part right (a material issue of all units and
 * a material receipt at their right value, both against goods received, not
 * yet invoiced). Right again: silent. A part: what is left. Can't be told:
 * named, without an amount. Nobody corrected it: named as before. The cases,
 * then histories at random, against the ledger. Synthetic (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import { besideMoves, Moved, Named } from 'models/inventory/movedOnAccount';
import { leftAtOtherPrice } from 'models/inventory/otherPrice';
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS, VAT } from './vatGoods287';

interface Bought {
  receipt: string;
  bill: string;
  lines: [string, number, number, number][];
}
type Row = Record<string, unknown>;

function books(c: Goods) {
  const { fyo } = c;
  const account = c.acc('3389');
  /** What these documents leave on it: above 0 on its credit side. */
  const left = async (names: string[]) =>
    (
      (await fyo.db.getAllRaw('AccountingLedgerEntry', {
        fields: ['debit', 'credit', 'referenceName'],
        filters: { account, reverted: false, reverts: null },
      })) as Row[]
    )
      .filter((e) => names.includes(String(e.referenceName)))
      .reduce((a, e) => a + Number(e.credit) - Number(e.debit), 0);
  /** Each line: item, units, the price it came at, the bill's. */
  const buy = async (
    lines: Bought['lines'],
    date = '2026-12-02'
  ): Promise<Bought> => {
    const r = await c.receive(
      lines.map(([item, quantity, rate]) => ({ item, quantity, rate })),
      date
    );
    const { name } = await c.write('draft_invoice_from_receipt', {
      receipt: r.name,
      date: '2026-12-08',
    });
    await c.write('update_draft_invoice', {
      ...{ schemaName: 'PurchaseInvoice', name, party: 'NCC' },
      date: '2026-12-08',
      items: lines.map(([item, quantity, , rate]) => ({
        ...{ item, quantity, rate: String(rate), tax: VAT },
      })),
    });
    await (await fyo.doc.getDoc('PurchaseInvoice', name)).submit();
    return { receipt: r.name!, bill: name, lines };
  };
  const move = async (
    movementType: 'MaterialIssue' | 'MaterialReceipt',
    item: string,
    quantity: number,
    rate: number,
    date: string
  ) =>
    (
      await c.post('StockMovement', { movementType, date: day(date) }, [
        {
          ...{ item, quantity, rate, account },
          ...(movementType === 'MaterialIssue'
            ? { fromLocation: c.location }
            : { toLocation: c.location }),
        },
      ])
    ).name!;
  const inStock = async (item: string) =>
    (
      (await fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['quantity'],
        filters: { item },
      })) as Row[]
    ).reduce((a, e) => a + Number(e.quantity), 0);
  /** All units out, and in again worth `part` more. */
  const exact = async (item: string, part: number, date = '2026-12-20') => {
    const n = await inStock(item);
    const was = await c.worth(item);
    return [
      await move('MaterialIssue', item, n, 1, date),
      await move('MaterialReceipt', item, n, (was + part) / n, date),
    ];
  };
  /** Cost of goods sold against the account: above 0 its credit. */
  const entry = async (sum: number, remark: string) => {
    const j: Doc = fyo.doc.getNewDoc('JournalEntry', {
      ...{ date: day('2026-12-20'), entryType: 'Journal Entry' },
      userRemark: remark,
    });
    const [more, less] = [Math.max(sum, 0), Math.max(-sum, 0)];
    await j.append('accounts', {
      ...{ account: c.acc('632') },
      ...{ debit: fyo.pesa(more), credit: fyo.pesa(less) },
    });
    await j.append('accounts', {
      ...{ account },
      ...{ debit: fyo.pesa(less), credit: fyo.pesa(more) },
    });
    await j.sync();
    await j.submit();
    return j.name!;
  };
  /** What Month end would name: receipt → amount, null where it is unsure. */
  const named = async (): Promise<Record<string, number | null>> =>
    Object.fromEntries(
      ((await leftAtOtherPrice(fyo, '2026-12-31'))?.receipts ?? []).map((x) => [
        x.receipt.receipt,
        x.isUnsure ? null : Math.round(x.amount.float),
      ])
    );
  return { left, buy, move, exact, entry, named, inStock };
}
const list = async (c: Goods) =>
  (
    await c.read('get_period_close_check', {
      fromDate: '2026-12-01',
      toDate: '2026-12-31',
    })
  ).otherPrices;

for (const method of METHODS) {
  test(`${method}: none sold, put right by two stock movements`, async (t) => {
    const c = await goods(method, 'tt133');
    const b = books(c);
    const x = await c.item();
    const a = await b.buy([[x, 8, 80000, 90000]]);
    t.deepEqual(await b.named(), { [a.receipt]: -80000 }, 'nobody did: named');
    const out = await b.move('MaterialIssue', x, 8, 1, '2026-12-20');
    const [half] = (await list(c)).receipts;
    t.equal(half.amount, null, 'the issue alone: no amount');
    t.ok(half.words.en.includes(`too: ${out}. They may have put it right`));
    t.notOk(/is left on/.test(half.words.en), half.words.en);
    t.equal((await list(c)).amount, null);
    t.equal(
      (await list(c)).summary.en,
      '1 goods receipt was billed at another price.'
    );
    await b.move('MaterialReceipt', x, 8, 90000, '2026-12-20');
    t.equal((await c.balances('3389'))['3389'], 0, '3389 is right');
    t.notOk(await list(c), 'and Month end silent');
    await b.exact(x, 80000);
    t.deepEqual(await b.named(), { [a.receipt]: null }, 'twice: not silent');
    t.end();
  });

  test(`${method}: some sold, and its entry comes later`, async (t) => {
    const c = await goods(method, 'tt133');
    const b = books(c);
    const x = await c.item();
    const a = await b.buy([[x, 8, 80000, 90000]]);
    await c.ship(x, '2026-12-05', 5);
    const moves = await b.exact(x, 30000, '2027-01-04');
    const its = await list(c);
    t.equal(Number(its.receipts[0].amount), -50000, 'the part for those sold');
    t.ok(
      its.receipts[0].words.en.includes(
        `50,000 đồng is left on the account “${c.acc(
          '3389'
        )}” after ${moves.join(', ')}.`
      ),
      its.receipts[0].words.en
    );
    for (const text of Object.values(its.receipts[0].words) as string[])
      t.notOk(/[{}]|undefined/.test(text), text);
    await b.entry(50000, `Giá vốn ${a.receipt}`);
    t.notOk(await list(c), 'all of it');
    t.end();
  });

  test(`${method}: two goods receipts of one item`, async (t) => {
    const c = await goods(method, 'tt133');
    const b = books(c);
    const x = await c.item();
    const one = await b.buy([[x, 8, 80000, 90000]]);
    const two = await b.buy([[x, 8, 80000, 90000]], '2026-12-03');
    await c.ship(x, '2026-12-05', 5);
    await b.exact(x, 30000);
    t.deepEqual(
      await b.named(),
      { [one.receipt]: null, [two.receipt]: null },
      'whose part it was can’t be told'
    );
    await b.entry(50000, `Giá vốn ${one.receipt}`);
    t.deepEqual(
      await b.named(),
      { [two.receipt]: -80000 },
      'one is put right; the other, that nobody corrected, is named in full'
    );
    await b.exact(x, 80000);
    t.deepEqual(await b.named(), {}, 'both');
    t.end();
  });

  test(`${method}: a movement of other goods, and two items that even out`, async (t) => {
    const c = await goods(method, 'tt133');
    const b = books(c);
    const [x, y, z] = [await c.item(), await c.item(), await c.item()];
    await c.receive([{ item: z, quantity: 8, rate: 80000 }], '2026-12-01');
    const a = await b.buy([[x, 8, 80000, 90000]]);
    await b.exact(z, 80000);
    t.deepEqual(await b.named(), { [a.receipt]: -80000 }, 'not for these');
    await b.exact(x, 80000);
    const even = await b.buy([
      [y, 8, 80000, 90000],
      [x, 8, 80000, 70000],
    ]);
    t.deepEqual(
      await b.named(),
      { [a.receipt]: null, [even.receipt]: null },
      'x moved on a later day than both: can’t be told which'
    );
    await b.exact(y, 80000);
    await b.exact(x, -80000);
    t.deepEqual(await b.named(), {}, 'each item put right');
    t.end();
  });
}

test('goods found at a count, for as much, put nothing right', async (t) => {
  const c = await goods('MovingAverage', 'tt133');
  const b = books(c);
  const x = await c.item();
  const a = await b.buy([[x, 8, 80000, 90000]]);
  await b.move('MaterialReceipt', x, 1, 80000, '2026-12-20');
  t.equal((await c.balances('3389'))['3389'], 0, '3389 is at 0');
  t.deepEqual(await b.named(), { [a.receipt]: null }, 'named all the same');
  t.end();
});

test('a second bill, for goods that came after the movements', async (t) => {
  const c = await goods('FIFO', 'tt133');
  const b = books(c);
  const x = await c.item();
  await b.buy([[x, 8, 80000, 90000]]);
  await b.exact(x, 80000, '2026-12-04');
  const two = await b.buy([[x, 8, 80000, 90000]], '2026-12-06');
  t.deepEqual(await b.named(), { [two.receipt]: -80000 }, 'only that one');
  t.end();
});

test('the traps: what must not go silent, and what a part is', (t) => {
  const of = (amount: number, more: Partial<Named> = {}): Named => ({
    ...{ date: '2026-12-02', amount, hasEntry: false },
    byItem: new Map([['x', amount]]),
    ...more,
  });
  const by = (amount: number, more: Partial<Moved> = {}): Moved => ({
    ...{ name: 'S1', date: '2026-12-20', amount, items: ['x'], off: 0 },
    byItem: new Map([['x', amount]]),
    units: new Map(),
    ...more,
  });
  const says = (its: Named[], moves: Moved[], others: string[] = []) =>
    besideMoves(its, moves, new Set(others), 1).map((v) =>
      v.is === 'left' ? v.amount : v.is
    );
  const two = (a: number, b: number) => ({
    items: ['x', 'y'],
    byItem: new Map([
      ['x', a],
      ['y', b],
    ]),
  });
  const cases: [string, unknown[], unknown[]][] = [
    ['none', says([of(-80)], []), [-80]],
    ['put right', says([of(-80)], [by(80)]), ['right']],
    ['at a lower price', says([of(80)], [by(-80)]), ['right']],
    [
      'issue only',
      says([of(-80)], [by(-640, { units: new Map([['x', -8]]) })]),
      ['unsure'],
    ],
    [
      'goods found, for as much',
      says([of(-80)], [by(80, { units: new Map([['x', 1]]) })]),
      ['unsure'],
    ],
    ['at the old value', says([of(-80)], [by(-640), by(640)]), [-80]],
    ['the wrong way round', says([of(-80)], [by(-80)]), ['unsure']],
    ['half', says([of(-80)], [by(40)]), [-40]],
    ['twice', says([of(-80)], [by(160)]), ['unsure']],
    [
      'before the goods',
      says([of(-80)], [by(80, { date: '2026-12-01' })]),
      [-80],
    ],
    [
      'other goods',
      says([of(-80)], [by(80, { items: ['y'], byItem: new Map([['y', 80]]) })]),
      [-80],
    ],
    ['with other goods', says([of(-80)], [by(80, two(80, 0))]), ['unsure']],
    [
      'half on another account',
      says([of(-80)], [by(80, { byItem: null })]),
      ['unsure'],
    ],
    ['a part, but others wait', says([of(-80)], [by(40)], ['x']), ['unsure']],
    ['one of two', says([of(-80), of(-80)], [by(80)]), ['unsure', 'unsure']],
    [
      'one of two, not equal',
      says([of(-80), of(-30)], [by(30)]),
      ['unsure', 'unsure'],
    ],
    ['both of two', says([of(-80), of(-30)], [by(110)]), ['right', 'right']],
    [
      'one of two, with its entry',
      says([of(-30, { hasEntry: true }), of(-80)], [by(30)]),
      ['right', -80],
    ],
    [
      'the same, but both could be',
      says([of(-30, { hasEntry: true }), of(-30)], [by(30)]),
      ['unsure', 'unsure'],
    ],
    [
      'the wrong item for as much',
      says([of(-80, { byItem: two(-80, 0).byItem })], [by(80, two(0, 80))]),
      ['unsure'],
    ],
    [
      'two items that even out',
      says([of(0, { byItem: two(-80, 80).byItem })], [by(0, two(80, -80))]),
      ['right'],
    ],
    [
      'one of them',
      says([of(0, { byItem: two(-80, 80).byItem })], [by(80)]),
      ['unsure'],
    ],
  ];
  for (const [label, is, wanted] of cases) t.deepEqual(is, wanted, label);
  t.end();
});

/** The same numbers for a seed on every computer. */
function randomOf(seed: number) {
  let x = seed * 7919 + 13;
  return (n: number) => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((x / 2147483648) * n);
  };
}
const FIRST = Number(process.env.MOVES_SEED ?? 1);
const COUNT = Number(process.env.MOVES_COUNT ?? 6);
for (const method of METHODS)
  for (const kind of ['tt133', 2] as const)
    test(`${method}, ${kind}: at random, against the ledger`, async (t) => {
      const c = await goods(method, kind);
      const b = books(c);
      const seen = { right: 0, part: 0, unsure: 0, untouched: 0 };
      const wrong: string[] = [];
      for (let seed = FIRST; seed < FIRST + COUNT; seed++) {
        const r = randomOf(seed);
        const pool = [await c.item(), await c.item()];
        const all: (Bought & { own: string[]; how: string; left: number })[] =
          [];
        for (let k = 1 + r(3); k > 0; k--) {
          const from = r(2);
          const lines = Array.from({ length: 1 + r(2) }, (_, i) => {
            const rate = 50000 + r(60) * 1000 + r(3) * 7;
            const other = r(5) ? rate + (r(21) - 10) * 1100 : rate;
            return [pool[(from + i) % 2], 2 + r(9), rate, other];
          }) as Bought['lines'];
          const its = await b.buy(lines, `2026-12-0${1 + r(6)}`);
          all.push({ ...its, own: [], how: 'none', left: 0 });
        }
        const was = await b.named();
        for (const its of all) {
          its.left = await b.left([its.receipt, its.bill]);
          const isNamed = its.receipt in was;
          if (isNamed && Math.abs(was[its.receipt]! - its.left) > 1)
            wrong.push(`${seed} ${its.receipt}: ${was[its.receipt]!} at first`);
        }
        for (const item of pool) {
          const n = await b.inStock(item);
          if (n > 3 && r(2)) await c.ship(item, '2026-12-10', 1 + r(n - 2));
        }
        for (const its of all) {
          if (!(its.receipt in was) || Math.abs(its.left) < 100) continue;
          its.how = ['none', 'entry', 'moves', 'both', 'moves only', 'issue'][
            r(6)
          ];
          if (its.how === 'none') continue;
          // Of each item what the price and its VAT left; the last has the rest.
          const items = its.lines.filter((l) => l[2] !== l[3]);
          const isMoved = its.how !== 'entry';
          const inMoves = /both|moves only/.test(its.how)
            ? Math.round((-its.left * (1 + r(8))) / 10)
            : -its.left;
          let rest = inMoves;
          for (const [i, [item, units, at, billed]] of items.entries()) {
            if (!isMoved) break;
            const share =
              i === items.length - 1
                ? rest
                : its.how === 'moves' && kind === 'tt133'
                ? units * (billed - at)
                : Math.round(inMoves / items.length);
            rest -= share;
            const n = await b.inStock(item);
            if (its.how === 'issue')
              its.own.push(
                await b.move('MaterialIssue', item, 1, 1, '2026-12-21')
              );
            else if ((await c.worth(item)) + share > n)
              its.own.push(...(await b.exact(item, share)));
            else its.how = 'moves only';
          }
          if (/entry|both/.test(its.how))
            its.own.push(
              await b.entry(
                -(await b.left([its.receipt, its.bill, ...its.own])),
                `Điều chỉnh ${its.receipt}`
              )
            );
        }
        const now = await b.named();
        const { receipts = [] } =
          (await leftAtOtherPrice(c.fyo, '2026-12-31')) ?? {};
        const items = (x: Bought) => x.lines.map((l) => l[0]);
        for (const its of all) {
          const on = await b.left([its.receipt, its.bill, ...its.own]);
          const says = now[its.receipt];
          const isTold = its.receipt in now;
          const label = `${seed} ${its.receipt} ${its.how}: ${on} left, said ${
            isTold ? String(says) : 'nothing'
          }`;
          const wasNamed = its.receipt in was;
          // Those that a movement ties to it.
          const near = all.filter(
            (y) =>
              items(y).some((i) => items(its).includes(i)) || all.length > 2
          );
          const isAllRight =
            Math.abs(
              await b.left(near.flatMap((y) => [y.receipt, y.bill, ...y.own]))
            ) < 40;
          if (wasNamed && its.how === 'none' && !isTold && !isAllRight)
            wrong.push(`${label}: silent, and nobody corrected it`);
          if (isTold && says !== null && Math.abs(says - on) > 40)
            wrong.push(`${label}: not what is left`);
          if (isTold && says === null) {
            seen.unsure++;
            const x = receipts.find((y) => y.receipt.receipt === its.receipt);
            if (!x?.moves.length) wrong.push(`${label}: unsure without one`);
          } else if (isTold && its.how === 'none') seen.untouched++;
          else if (isTold) seen.part++;
          else if (its.how !== 'none') seen.right++;
          if (
            all.length === 1 &&
            /^(entry|moves|both)$/.test(its.how) &&
            isTold &&
            !(kind === 'tt133' && says === null && its.lines.length > 1)
          )
            wrong.push(`${label}: it is right`);
        }
      }
      t.deepEqual(wrong, [], JSON.stringify(seen));
      t.end();
    });

// Where VAT is part of the cost, the list about VAT and discounts takes what
// stock movements put right for wrong. It hides no other bill that is open.
for (const kind of ['household', 2] as const)
  for (const method of METHODS)
    test(`${String(
      kind
    )}, ${method}: a second open bill is named too`, async (t) => {
      const c = await goods(method, kind);
      const b = books(c);
      const x = await c.item();
      const amounts = async () =>
        Object.fromEntries(
          ((await list(c))?.receipts ?? []).map((r: Any) => [
            r.receipt,
            r.amount === null ? null : Number(r.amount),
          ])
        );
      const one = await b.buy([[x, 8, 80000, 90000]]);
      t.deepEqual(await amounts(), { [one.receipt]: -152000 }, 'one is open');
      await b.exact(x, 152000);
      t.equal((await c.balances('3389'))['3389'], 0, 'and put right');
      t.deepEqual(await amounts(), {}, 'then this list has nothing');
      const two = await b.buy([[x, 4, 80000, 95000]], '2026-12-22');
      t.deepEqual(
        await amounts(),
        { [two.receipt]: -98000 },
        'only the other bill, with what is left'
      );
      t.equal((await c.balances('3389'))['3389'], 98000);
      await b.exact(x, 98000, '2026-12-23');
      t.deepEqual(await amounts(), {}, 'both are right');

      const y = await c.item();
      const three = await b.buy([[y, 8, 80000, 90000]]);
      const four = await b.buy([[y, 4, 80000, 95000]], '2026-12-04');
      await b.exact(y, 152000);
      t.deepEqual(
        await amounts(),
        { [three.receipt]: null, [four.receipt]: null },
        'both open at first: which one is right can’t be told'
      );

      const z = await c.item();
      const five = await b.buy([[z, 8, 80000, 90000]]);
      await b.exact(z, 57000);
      t.equal(
        (await amounts())[five.receipt],
        -95000,
        'a part put right: the rest is named'
      );
      t.end();
    });

test('close', async (t) => {
  await closeAll();
  t.end();
});
