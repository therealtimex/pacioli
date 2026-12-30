/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 301: draft_late_bill_entries, and what the stock books, the cost
 * books and a household's two settlements say with its entries posted.
 *
 * By hand: 10 units at 100,000 come on 1 December, 4 are sold on 2 January,
 * and the bill of 30 December is entered after that. With 10% off each is
 * 90,000: December ends with 900,000 and January's cost is 360,000. With 10%
 * VAT in the cost, 110,000: 1,100,000 and 440,000. Synthetic (shared rule 9).
 */
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { setPeriodLock } from 'models/closing/periodLock';
import { stockValueTie } from 'models/inventory/stockReads';
import { postingYearMove } from 'models/inventory/yearMoveEntries';
import { householdIncomeSettlement } from '../householdIncomeTax';
import { yearMovesOnOpen } from 'server/yearMovesOnOpen';
import { lateBillOf } from '../lateBills';
import { relatedRecordsOf } from '../relatedRecords';
import { Any, closeAll } from './vatCompany287';
import { day, Goods, goods, METHODS } from './vatGoods287';
import { undone } from '../postingTrial';

const TOOL = 'draft_late_bill_entries';
const BILLS = {
  VAT: { line: {}, each: 110000 },
  discount: { line: { tax: null, itemDiscountPercent: 10 }, each: 90000 },
};
const DECEMBER = { fromDate: '2026-12-01', toDate: '2026-12-31' };
const JANUARY = { fromDate: '2027-01-01', toDate: '2027-01-31' };
const BOTH = { fromDate: '2026-12-01', toDate: '2027-01-31' };

/** The stock book's in, out, price difference and closing value. */
const stock = async (g: Goods, period: typeof BOTH) => {
  const b = await g.read('get_accounting_book', {
    book: 'VN-S2d-HKD',
    ...period,
  });
  const [total, difference, closing] = b.sections[0].rows.slice(-3);
  return [
    ...[
      total.cells.inValue,
      total.cells.outValue,
      difference.cells.outValue,
      closing.cells.balanceValue,
    ].map(Number),
    b.checks.every((c: Any) => c.ties),
  ];
};
/** The cost book's goods and other costs. */
const costs = async (g: Goods, period: typeof BOTH) => {
  const b = await g.read('get_accounting_book', {
    book: 'VN-S2c-HKD',
    ...period,
  });
  const out: Record<string, number> = {};
  for (const s of b.sections)
    if (s.key.startsWith('cost|'))
      for (const r of s.rows)
        if (r.reference)
          out[s.key.slice(5)] =
            (out[s.key.slice(5)] ?? 0) + Number(r.cells.amount);
  return Object.fromEntries(Object.entries(out).filter(([, v]) => v));
};
const settlement = async (g: Goods, item: string, year: number) => {
  // As read when both years are over.
  const x = (await householdIncomeSettlement(g.fyo, year, '2028-01-15')) as Any;
  const row = x.sectionB.rows.find((b: Any) => b.item === item);
  return [x.codes['10a'], row.opening, row.in, row.out, row.closing].map(
    Number
  );
};
const refused = async (g: Goods, document: string): Promise<Any> => {
  try {
    await g.write(TOOL, { document });
  } catch (e) {
    return e;
  }
  return { message: 'not refused' };
};
const post = async (g: Goods, names: string[]) =>
  postingYearMove(g.fyo, names, async () => {
    for (const name of names)
      await (await g.fyo.doc.getDoc('JournalEntry', name)).submit();
  });

for (const m of METHODS)
  for (const kind of ['VAT', 'discount'] as const) {
    const { line, each } = BILLS[kind];
    const start = async () => {
      const g = await goods(m, 'household');
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      const sale = await g.ship(a, '2027-01-02', 4);
      const bill = await g.billOf(r, '2026-12-30', { [a]: line });
      return { g, a, r, sale, bill };
    };

    test(`#301 ${m}, ${kind}: the tool drafts both, and the books follow`, async (t) => {
      const { g, a, sale, bill } = await start();
      const out = await g.write(TOOL, { document: bill.name });
      const names = out.journalEntries.map((j: Any) => j.name) as string[];
      t.deepEqual(
        out.drafts.map((d: Any) => d.name),
        names,
        'both are drafts'
      );
      t.deepEqual(
        out.journalEntries.map((j: Any) => j.date),
        ['2026-12-30', '2027-01-02']
      );
      const move = 4 * (each - 100000);
      const own = (j: Any) =>
        Object.fromEntries(
          j.accounts.map((l: Any) => [
            l.account === g.acc('632') ? '632' : '1561',
            Number(l.debit) - Number(l.credit),
          ])
        );
      t.deepEqual(own(out.journalEntries[0]), { 632: -move, 1561: move });
      t.deepEqual(own(out.journalEntries[1]), { 632: move, 1561: -move });
      t.deepEqual(out.move, {
        document: bill.name,
        date: '2026-12-30',
        amount: move.toFixed(2),
        years: [
          {
            yearStart: '2027-01-01',
            date: '2027-01-02',
            amount: move.toFixed(2),
            goods: [
              {
                item: a,
                location: g.location,
                units: 4,
                leftWith: sale.name,
                account: g.acc('632'),
                amount: move.toFixed(2),
              },
            ],
          },
        ],
      });
      for (const j of out.journalEntries) {
        t.ok(j.userRemark.includes(bill.name), j.userRemark);
        t.ok(j.userRemark.includes('02/01/2027'), 'with the other day');
        t.ok(j.remarkEn.includes(bill.name), j.remarkEn);
      }
      t.ok(out.journalEntries[1].userRemark.includes(names[0]), 'its first');

      await post(g, names);
      // In 10 at the bill's price, 4 of them out in January at that price.
      const inAll = 10 * each;
      const sold = 4 * each;
      t.deepEqual(await stock(g, DECEMBER), [inAll, 0, 0, inAll, true]);
      t.deepEqual(await stock(g, JANUARY), [0, sold, 0, inAll - sold, true]);
      t.deepEqual(await stock(g, BOTH), [inAll, sold, 0, inAll - sold, true]);
      t.deepEqual(await costs(g, DECEMBER), {}, "none of it is December's");
      t.deepEqual(await costs(g, JANUARY), { a: sold });
      t.deepEqual(await costs(g, BOTH), { a: sold });
      t.deepEqual(await settlement(g, a, 2026), [0, 0, inAll, 0, inAll]);
      t.deepEqual(await settlement(g, a, 2027), [
        sold,
        inAll,
        0,
        sold,
        inAll - sold,
      ]);
    });

    test(`#301 ${m}, ${kind}: what relates to what`, async (t) => {
      const { g, bill } = await start();
      const out = await g.write(TOOL, { document: bill.name });
      const [one, two] = out.journalEntries.map((j: Any) => j.name);
      const related = async (schemaName: string, name: string) =>
        (
          await relatedRecordsOf(
            g.fyo,
            schemaName,
            name,
            await g.fyo.doc.getDoc(schemaName, name)
          )
        ).map((x) => [x.how, x.name]);
      t.deepEqual(await related('JournalEntry', one), [
        ['movesPartOf', bill.name],
        ['linkedHere', two],
      ]);
      t.deepEqual(await related('JournalEntry', two), [
        ['movesPartOf', bill.name],
        ['linked', one],
      ]);
      t.deepEqual(
        (await related('PurchaseInvoice', bill.name!)).filter(
          ([how]) => how === 'partMovedBy'
        ),
        [
          ['partMovedBy', one],
          ['partMovedBy', two],
        ]
      );
    });
  }

for (const m of METHODS)
  test(`#301 ${m}: VAT on goods sold and a discount on goods used, in one bill`, async (t) => {
    const g = await goods(m, 'household');
    const [a, b] = [await g.item(), await g.item()];
    const r = await g.receive(
      [a, b].map((item) => ({ item, quantity: 10, rate: 100000 })),
      '2026-12-01'
    );
    const sale = await g.ship(a, '2027-01-02', 4);
    const used = await g.issue(b, '2027-01-03', 1);
    const bill = await g.billOf(r, '2026-12-30', {
      [a]: BILLS.VAT.line,
      [b]: BILLS.discount.line,
    });
    const before = await costs(g, BOTH);
    const out = await g.write(TOOL, { document: bill.name });
    await post(
      g,
      out.journalEntries.map((j: Any) => j.name)
    );
    // Goods are goods in the cost book, more of one and less of the other.
    t.deepEqual(await costs(g, DECEMBER), {}, "none of it is December's");
    t.deepEqual(await costs(g, JANUARY), before, 'the same, in January');
    t.deepEqual(Object.keys(before), ['a'], `${sale.name!}, ${used.name!}`);
  });

test('#301: what the tool refuses', async (t) => {
  const g = await goods('FIFO', 'household');
  const a = await g.item();
  const receive = (n = 10) =>
    g.receive([{ item: a, quantity: n, rate: 100000 }], '2026-12-01');
  const r = await receive();
  const none = await refused(g, 'PINV-9999');
  t.equal(none.details?.reason, 'NOT_FOUND', none.message);
  const early = await g.billOf(r, '2026-12-05', { [a]: BILLS.VAT.line });
  const nothing = await refused(g, early.name!);
  t.equal(nothing.details?.reason, 'YEAR_MOVE_NOTHING', nothing.message);

  // Another item, all of it moved to the other warehouse before it was sold.
  const b = await g.item();
  const moved = await g.receive(
    [{ item: b, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.move(b, '2027-01-03', 5);
  await g.ship(b, '2027-01-04', 5, 'Kho 2');
  const bill = await g.billOf(moved, '2026-12-30', { [b]: BILLS.VAT.line });
  const left = await refused(g, bill.name!);
  t.equal(left.details?.reason, 'YEAR_MOVE_NOTHING');
  t.match(left.message, /give the bill to the accountant/);
  t.deepEqual(
    left.details?.move?.notMoved.map((x: Any) => [x.why, x.amount]),
    [['moved', '50000.00']]
  );

  const c = await g.item();
  const last = await g.receive(
    [{ item: c, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.ship(c, '2027-01-04', 5);
  const late = await g.billOf(last, '2026-12-30', { [c]: BILLS.VAT.line });
  await setPeriodLock(g.fyo, {
    lockDate: '2026-12-31',
    approverId: 'Chủ',
    approverKind: 'human',
    reason: 'test',
  });
  const locked = await refused(g, late.name!);
  t.equal(locked.details?.reason, 'PERIOD_LOCKED', locked.message);
  const drafts = (await g.fyo.db.getAllRaw('JournalEntry', {
    fields: ['name'],
  })) as Any[];
  t.equal(drafts.length, 0, 'nothing was drafted');
});

test('#301: a year that is closed already is closed again after them', async (t) => {
  const g = await goods('FIFO', 2);
  await (
    await g.fyo.doc.getDoc('AccountingSettings')
  ).setAndSync({
    fiscalYearStart: day('2026-01-01'),
    fiscalYearEnd: day('2026-12-31'),
  });
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.issue(a, '2026-12-05', 1);
  await g.ship(a, '2027-01-02', 4);
  const close = async () => {
    const { drafts } = await g.write('create_draft_closing_entries', {
      toDate: '2026-12-31',
    });
    for (const d of drafts as Any[])
      await (await g.fyo.doc.getDoc('JournalEntry', d.name)).submit();
    return (drafts as Any[]).map((d) => d.name as string);
  };
  const first = await close();
  t.ok(first.length, 'the year is closed');
  const bill = await g.billOf(r, '2026-12-30', { [a]: BILLS.discount.line });
  const out = await g.write(TOOL, { document: bill.name });
  t.equal(out.closedYears?.length, 1);
  t.equal(out.closedYears[0].yearEnd, '2026-12-31');
  // The last one opens the new year, on 1 January.
  t.deepEqual([...out.closedYears[0].closingEntries].sort(), first.slice(0, 2));
  t.match(out.closedYears[0].note, /draft its closing entries again/);
  await post(
    g,
    out.journalEntries.map((j: Any) => j.name)
  );
  await close();
  const left: Record<string, number> = {};
  for (const x of (await g.fyo.db.getAllRaw('AccountingLedgerEntry', {
    fields: ['date', 'account', 'debit', 'credit'],
  })) as Any[])
    if (String(x.date) < '2027')
      left[x.account] =
        (left[x.account] ?? 0) + Number(x.debit) - Number(x.credit);
  t.equal(left[g.acc('632')], 0, 'nothing left on the cost of 2026');
  t.equal(left[g.acc('6422')] ?? 0, 0);
});

test('#301: a cancelled document, and a set there already', async (t) => {
  const g = await goods('FIFO', 'household');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.ship(a, '2027-01-02', 4);
  const bill: Doc = await g.billOf(r, '2026-12-30', { [a]: {} });
  await g.write(TOOL, { document: bill.name });
  const twice = await refused(g, bill.name!);
  t.equal(twice.code, 'CONFLICT');
  t.equal(twice.details?.reason, 'YEAR_MOVE_EXISTS', twice.message);
  t.equal(twice.details?.entries.length, 2);
});

for (const kind of ['VAT', 'discount'] as const)
  test(`#301 ${kind}: month end, the settlements and the bill name it until it is moved`, async (t) => {
    const g = await goods('FIFO', 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    await g.ship(a, '2027-01-02', 4);
    const check = async (fromDate: string, toDate: string) =>
      (await g.read('get_period_close_check', { fromDate, toDate })).lateBills;
    const december = () => check('2026-12-01', '2026-12-31');
    const january = () => check('2027-01-01', '2027-01-31');
    const notes = async (year: number) =>
      (
        (await householdIncomeSettlement(g.fyo, year, '2028-01-15')) as Any
      ).notes.filter((x: Any) => x.key === 'lateBills');
    t.equal(await december(), undefined, 'no bill yet: nothing is said');
    const bill = await g.billOf(r, '2026-12-30', { [a]: BILLS[kind].line });

    const say = async (state: string, entries: string[], what: string) => {
      const one = await lateBillOf(g.fyo, bill.name!);
      t.deepEqual(
        [one?.state, one?.entries, one?.amount, one?.leftFrom],
        [
          state,
          entries,
          kind === 'VAT' ? '40000.00' : '-40000.00',
          '2027-01-02',
        ],
        what
      );
      const said = { count: 1, bills: [one] };
      t.deepEqual(await december(), said, "month end of the bill's year");
      t.deepEqual(await january(), said, 'and of the year they left');
      for (const year of [2026, 2027])
        t.deepEqual(
          await notes(year),
          [{ key: 'lateBills', words: one?.words }],
          `the settlement of ${year}`
        );
      return one!.words;
    };
    const words = await say('open', [], 'nobody drafted the entries');
    t.equal(
      words.en,
      kind === 'VAT'
        ? `${bill.name} of 30 Dec 2026 put 40,000 đồng on the costs of its own year for goods that left on 2 Jan 2027 or later, in another year. It belongs to the year they left. Ask your AI agent to draft the entries that move it. If a return for the bill's year is filed already, ask your accountant first.`
        : `${bill.name} of 30 Dec 2026 took 40,000 đồng off the costs of its own year for goods that left on 2 Jan 2027 or later, in another year. It belongs to the year they left. Ask your AI agent to draft the entries that move it. If a return for the bill's year is filed already, ask your accountant first.`
    );
    t.ok(words.vi.startsWith(`${bill.name} ngày 30/12/2026 `), words.vi);
    t.ok(words.vi.includes('từ ngày 02/01/2027,'), words.vi);
    t.ok(words.pl.startsWith(`${bill.name} z 30.12.2026 `), words.pl);
    t.ok(words.pl.includes('od 02.01.2027,'), words.pl);
    t.equal(
      await check('2026-11-01', '2026-11-30'),
      undefined,
      'not in November'
    );
    const names = (
      await g.write(TOOL, { document: bill.name })
    ).journalEntries.map((j: Any) => j.name) as string[];
    await say('waiting', names, 'they are drafted');
    await post(g, names);
    t.equal(await lateBillOf(g.fyo, bill.name!), null, 'moved');
    t.equal(await december(), undefined);
    t.equal(await january(), undefined);
    t.deepEqual([await notes(2026), await notes(2027)], [[], []]);
    await (await g.fyo.doc.getDoc('JournalEntry', names[1])).cancel();
    await say('incomplete', [names[0]], 'the second was cancelled');
  });

test('#301: goods moved to another warehouse first are for the accountant', async (t) => {
  const g = await goods('FIFO', 'household');
  const b = await g.item();
  const r = await g.receive(
    [{ item: b, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.move(b, '2027-01-03', 5);
  await g.ship(b, '2027-01-04', 5, 'Kho 2');
  const bill = await g.billOf(r, '2026-12-30', { [b]: BILLS.VAT.line });
  const one = await lateBillOf(g.fyo, bill.name!);
  t.deepEqual(
    [one?.state, one?.amount, one?.notMoved, one?.entries],
    ['accountant', '50000.00', '50000.00', []]
  );
  t.match(
    one!.words.en,
    /can't move 50,000 đồng.*Give the bill to the accountant/
  );
  t.notOk(/AI agent/.test(one!.words.en), 'the agent has nothing to draft');
});

for (const how of ['the first', 'both'] as const)
  test(`#301: ${how} lost which bill they are for; opening gives it back`, async (t) => {
    const g = await goods('FIFO', 'household');
    const a = await g.item();
    const r = await g.receive(
      [{ item: a, quantity: 10, rate: 100000 }],
      '2026-12-01'
    );
    await g.ship(a, '2027-01-02', 4);
    const bill = await g.billOf(r, '2026-12-30', { [a]: BILLS.VAT.line });
    const names = (
      await g.write(TOOL, { document: bill.name })
    ).journalEntries.map((j: Any) => j.name) as string[];
    await post(g, names);
    const marks = () =>
      g.fyo.db.getAllRaw('JournalEntry', {
        fields: ['name', 'yearMoveOf', 'yearMoveAfter'],
        orderBy: 'name',
        order: 'asc',
      });
    const before = await marks();
    const lost = how === 'both' ? names : [names[0]];
    for (const name of lost)
      await g.fyo.db.update('JournalEntry', {
        name,
        yearMoveOf: null,
        yearMoveAfter: null,
      });
    t.deepEqual(await yearMovesOnOpen(g.fyo, 'a test file'), [...lost].sort());
    t.deepEqual(await marks(), before, 'as they were');
    t.deepEqual(await yearMovesOnOpen(g.fyo, 'a test file'), [], 'once');
  });

/** A set for 4 of 10 sold in January, and what an older Pacioli does to it. */
async function older() {
  const g = await goods('FIFO', 'household');
  const a = await g.item();
  const r = await g.receive(
    [{ item: a, quantity: 10, rate: 100000 }],
    '2026-12-01'
  );
  await g.ship(a, '2027-01-02', 4);
  const bill = await g.billOf(r, '2026-12-30', { [a]: BILLS.VAT.line });
  const names = (
    await g.write(TOOL, { document: bill.name })
  ).journalEntries.map((j: Any) => j.name) as string[];
  const load = async (name: string) =>
    await g.fyo.doc.getDoc('JournalEntry', name, { skipDocumentCache: true });
  return {
    g,
    bill,
    names,
    load,
    /** It drops the columns it doesn't know. */
    drop: async () => {
      for (const name of names)
        await g.fyo.db.update('JournalEntry', {
          name,
          yearMoveOf: null,
          yearMoveAfter: null,
        });
    },
    marks: async () =>
      (
        (await g.fyo.db.getAllRaw('JournalEntry', {
          fields: ['name', 'yearMoveOf', 'yearMoveAfter'],
          filters: { name: ['in', names] },
          orderBy: 'name',
          order: 'asc',
        })) as Any[]
      ).map((x) => [x.name, x.yearMoveOf, x.yearMoveAfter]),
    says: async () => await lateBillOf(g.fyo, bill.name!),
    tied: async () =>
      (await stockValueTie(g.fyo, '2027-06-30')).ties &&
      (await stockValueTie(g.fyo, '2026-12-31')).ties,
  };
}

test('#301: drafts that an older version opened are still a set', async (t) => {
  const { g, bill, names, load, drop, marks, says } = await older();
  const before = await marks();
  t.deepEqual(before, [
    [names[0], bill.name, null],
    [names[1], bill.name, names[0]],
  ]);
  await drop();
  // A record of another call that can't be read doesn't stop it.
  await g.fyo.db.insert('AgentToolCall', {
    ...(
      (await g.fyo.db.getAllRaw('AgentToolCall', {
        fields: ['*'],
        filters: { tool: TOOL },
      })) as Any[]
    )[0],
    name: 'unreadable',
    response: '{"journalEntries": [',
  });
  t.deepEqual(await yearMovesOnOpen(g.fyo, 'a test file'), names);
  t.deepEqual(await marks(), before, 'as they were');
  t.deepEqual(await yearMovesOnOpen(g.fyo, 'a test file'), [], 'once');
  t.equal((await says())?.state, 'waiting');
  let alone = 'posted';
  try {
    await (await load(names[0])).submit();
  } catch (e) {
    alone = (e as Error).message;
  }
  t.match(alone, /belong together/, 'none posts alone');
  const again = await refused(g, bill.name!);
  t.equal(again.details?.reason, 'YEAR_MOVE_EXISTS', 'and no second set');
  // A person's own entry isn't touched.
  await drop();
  await (await load(names[0])).setAndSync('date', new Date('2026-12-29'));
  t.deepEqual(await yearMovesOnOpen(g.fyo, 'a test file'), [names[1]]);
});

test('#301: entries that an older version posted have to be made again', async (t) => {
  const { g, bill, names, load, drop, says, tied } = await older();
  await drop();
  for (const name of names) await (await load(name)).submit();
  t.deepEqual(await yearMovesOnOpen(g.fyo, 'a test file'), names);
  const one = await says();
  t.deepEqual([one?.state, one?.entries], ['olderVersion', names]);
  t.match(
    one!.words.en,
    /without changing the value of the goods\. Cancel them/
  );
  t.match(one!.words.vi, new RegExp(names.join(', ')));
  t.notOk(await tied().then((x) => x), 'the stock and its account differ');
  await (await load(names[1])).cancel();
  await (await load(names[0])).cancel();
  t.ok(await tied());
  t.equal((await says())?.state, 'open');
  const again = await g.write(TOOL, { document: bill.name });
  await post(
    g,
    again.journalEntries.map((j: Any) => j.name)
  );
  t.equal(await says(), null, 'and done');
  t.ok(await tied());
});

test('#301: only one of them posted by an older version', async (t) => {
  const { g, bill, names, load, drop, says } = await older();
  await drop();
  await (await load(names[0])).submit();
  await yearMovesOnOpen(g.fyo, 'a test file');
  const one = await says();
  t.deepEqual([one?.state, one?.entries], ['olderVersion', [names[0]]]);
  await (await load(names[0])).cancel();
  t.equal((await says())?.state, 'waiting', 'the other is still a draft');
  await (await load(names[1])).delete();
  t.equal((await says())?.state, 'open');
  const again = await g.write(TOOL, { document: bill.name });
  t.equal(again.drafts.length, 2);
});

test('#301: an entry that an older version cancelled leaves no stock rows', async (t) => {
  const { g, names, load, drop, says, tied } = await older();
  await post(g, names);
  await drop();
  const rows = async () =>
    (
      (await g.fyo.db.getAllRaw('StockLedgerEntry', {
        fields: ['name'],
        filters: { referenceName: ['in', names] },
      })) as Any[]
    ).length;
  await (await load(names[1])).cancel();
  t.deepEqual([await rows(), await tied()], [2, false], 'left behind');
  await yearMovesOnOpen(g.fyo, 'a test file');
  t.equal(await rows(), 1, 'only the one that stands');
  t.deepEqual(await yearMovesOnOpen(g.fyo, 'a test file'), []);
  t.equal(await rows(), 1, 'opened again: the same');
  t.ok(await tied());
  t.equal((await says())?.state, 'incomplete');
  await (await load(names[0])).cancel();
  t.equal(await rows(), 0);
  t.ok(await tied());
});

for (const m of METHODS)
  for (const kind of ['VAT', 'discount'] as const)
    test(`#301 ${m}, ${kind}: the sale's cancel names the entries, then the bill`, async (t) => {
      const g = await goods(m, 'household');
      const a = await g.item();
      const r = await g.receive(
        [{ item: a, quantity: 10, rate: 100000 }],
        '2026-12-01'
      );
      const books = async () => [
        await g.balances('1561', '632', '3389', '331'),
        await g.worth(a),
      ];
      const before = await books();
      const sale = await g.ship(a, '2027-01-02', 4);
      const bill = await g.billOf(r, '2026-12-30', { [a]: BILLS[kind].line });
      const [one, two] = (
        await g.write(TOOL, { document: bill.name })
      ).journalEntries.map((j: Any) => j.name) as string[];
      await post(g, [one, two]);
      const posted = await books();
      const cancel = async (schemaName: string, name: string) => {
        try {
          const doc = await g.fyo.doc.getDoc(schemaName, name, {
            skipDocumentCache: true,
          });
          await doc.cancel();
          return 'cancelled';
        } catch (e) {
          return (e as Error).message;
        }
      };
      const first = await cancel('Shipment', sale.name!);
      t.ok(
        first.indexOf(two) > 0 && first.lastIndexOf(one) > first.indexOf(two),
        first
      );
      t.notOk(/accountant/.test(first), 'with a way out');
      t.deepEqual(await books(), posted, 'nothing changed');
      // Issue 328: tried and undone, as at approving; the real ones follow.
      t.equal(
        await undone(g.fyo, () => cancel('JournalEntry', two)),
        'cancelled'
      );
      t.deepEqual(await books(), posted, 'nothing is left of the trial');
      t.equal(await cancel('Shipment', sale.name!), first, 'nor is it counted');
      t.equal(await cancel('JournalEntry', two), 'cancelled');
      t.match(await cancel('Shipment', sale.name!), new RegExp(one));
      t.equal(await cancel('JournalEntry', one), 'cancelled');
      t.match(
        await cancel('Shipment', sale.name!),
        new RegExp(
          `Is one of the bills or debit notes .* Otherwise, first cancel PurchaseInvoice ${bill.name}`
        )
      );
      t.equal(await cancel('PurchaseInvoice', bill.name!), 'cancelled');
      t.equal(await cancel('Shipment', sale.name!), 'cancelled');
      t.deepEqual(await books(), before, 'as if none of it had been recorded');
    });

test('close', closeAll);
