/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 364: goods that go back before their bill, to the end: a replaced
 * bill, the order in which drafts post, closed books, years, a batch, and
 * histories made up at random. Synthetic (shared rule 9).
 */
import { setPeriodLock } from 'models/closing/periodLock';
import { wrongAmounts } from 'models/inventory/wrongAmounts';
import test from 'tape';
import type { Doc } from 'fyo/model/doc';
import { withReturnReason } from 'tests/helpers';
import { submitChecked } from '../tools/invoices';
import { company, P, refused, units } from './goodsBack364';
import type { Any } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { day, METHODS } from './vatGoods287';

const S = 'Shipment';
const PI = 'PurchaseInvoice';

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const) {
    /** Eight units kept, with the VAT where it isn't deducted. */
    const eight = kind === 'household' ? 880 : 800;

    test(`${method}, ${kind}: the supplier replaces the bill`, async (t) => {
      const { g, post, came, back, bill, books } = await company(method, kind);
      const a = await g.item();
      const receipt = await came([[a, 10, 100]], '2026-12-01');
      const whole = await post(PI, (await bill(receipt)).name);
      // Entered late: the goods left before that bill came.
      const no = await refused(() =>
        back(receipt, [{ item: a, quantity: 2 }], { date: '2026-12-13' })
      );
      t.equal(no.code, 'TOO_MANY');
      t.ok(no.message.includes(whole.name!), no.message);
      await (
        (await g.fyo.doc.getDoc(PI, whole.name, {
          skipDocumentCache: true,
        })) as Doc
      ).cancel();
      await post(P, (await back(receipt, [{ item: a, quantity: 2 }])).name);
      const kept = await bill(receipt, { date: '2026-12-14' });
      t.deepEqual(units(kept), [8]);
      await post(PI, kept.name);
      t.deepEqual(await books('1561', '3389', '331'), [eight, 0, -880]);
      t.deepEqual(await wrongAmounts(g.fyo, '2026-12-31'), []);
    });

    test(`${method}, ${kind}: both drafts first, either posts first`, async (t) => {
      for (const isBillFirst of [true, false]) {
        const { g, post, came, back, bill, books } = await company(
          method,
          kind
        );
        const a = await g.item();
        const receipt = await came([[a, 10, 100]], '2026-12-01');
        const its = await back(receipt, [{ item: a, quantity: 2 }]);
        const draft = await bill(receipt);
        t.deepEqual(units(draft), [10], 'a waiting return may never post');
        t.deepEqual(
          draft.returned.map((r: Any) => [r.onDrafts, r.returns[0].name]),
          [[2, its.name]],
          'but it is named'
        );
        const row = (await g.fyo.doc.getDoc(PI, draft.name)) as Any;
        await row.items[0].set('quantity', 8);
        await row.sync();
        if (isBillFirst) await post(PI, draft.name);
        await post(P, its.name);
        if (!isBillFirst) await post(PI, draft.name);
        t.deepEqual(
          await books('1561', '3389', '331'),
          [eight, 0, -880],
          isBillFirst ? 'the bill first' : 'the return first'
        );
        t.deepEqual(await wrongAmounts(g.fyo, '2026-12-31'), []);
      }
    });
  }

for (const method of METHODS)
  test(`${method}: all billed after the return was drafted`, async (t) => {
    const { g, post, came, back, bill, books } = await company(method);
    const a = await g.item();
    const receipt = await came([[a, 10, 100]], '2026-12-01');
    const its = await back(receipt, [{ item: a, quantity: 2 }]);
    const whole = await post(PI, (await bill(receipt)).name);
    const draft = async () =>
      (await g.fyo.doc.getDoc(P, its.name, {
        skipDocumentCache: true,
      })) as Doc;
    if (method === 'MovingAverage') {
      // The goods leave at the average: it posts, and the note follows.
      await post(P, its.name);
      const note = withReturnReason(
        (await (
          (await g.fyo.doc.getDoc(PI, whole.name)) as Any
        ).getReturnDoc()) as Any
      );
      await note.set('date', new Date('2026-12-15T00:00:00'));
      await note.items[0].set('quantity', -2);
      await note.sync();
      await note.submit();
      t.deepEqual(await books('1561', '3389'), [880, 0], 'right at the end');
      return;
    }
    const said: string[] = [];
    for (const run of [
      () => g.write('request_approval', { schemaName: P, name: its.name }),
      async () => submitChecked(g.fyo, await draft()),
    ])
      try {
        await run();
        said.push('');
      } catch (err) {
        said.push((err as Error).message);
      }
    for (const m of said)
      t.ok(m.includes(`${whole.name!} was posted since`), m);
    t.notOk((await draft()).submitted);
    // The supplier sends another bill, for the goods kept.
    await (
      (await g.fyo.doc.getDoc(PI, whole.name, {
        skipDocumentCache: true,
      })) as Doc
    ).cancel();
    await post(P, its.name);
    await post(PI, (await bill(receipt, { date: '2026-12-14' })).name);
    t.deepEqual(await books('1561', '3389'), [880, 0], 'as the way out says');
  });

test('closed books, and another year', async (t) => {
  const { g, post, came, back, books } = await company('FIFO');
  const a = await g.item();
  const receipt = await came([[a, 10, 100]], '2026-01-10');
  const sale = await came([[a, 4, 200]], '2026-01-20', S);
  await setPeriodLock(g.fyo, {
    lockDate: '2026-02-28',
    approverId: 'human-1',
    approverKind: 'human',
    reason: 'a test of closed books',
  });
  const no = await refused(() =>
    back(receipt, [{ item: a, quantity: 1 }], { date: '2026-02-10' })
  );
  t.equal(no.code, 'DATE');
  t.ok(/2026-02-28/.test(no.message), no.message);
  await post(
    S,
    (
      await back(
        sale,
        [{ item: a, quantity: 1 }],
        { date: '2026-03-02', wentBackOn: '2026-02-10' },
        S
      )
    ).name
  );
  t.deepEqual(await books('1561', '632'), [700, 300], 'at its cost');
});

test('a batch: the return and the bill together', async (t) => {
  const { g, came, back, bill } = await company('FIFO');
  const a = await g.item();
  const receipt = await came([[a, 10, 100]], '2026-12-01');
  const its = await back(receipt, [{ item: a, quantity: 2 }]);
  const draft = await bill(receipt);
  const asked = await g.write('request_batch_approval', {
    documents: [
      { schemaName: P, name: its.name },
      { schemaName: PI, name: draft.name },
    ],
  });
  const notes = asked.batch.goodsBacks;
  t.deepEqual(
    notes.map((n: Any) => [n.schemaName, n.name, n.kind]),
    [[P, its.name, 'return']],
    'the return says what it takes'
  );
});

test('goods with serial numbers go by hand', async (t) => {
  const { g, back } = await company('FIFO');
  const a = await g.item();
  await g.fyo.singles.InventorySettings.setAndSync('enableSerialNumber', true);
  await ((await g.fyo.doc.getDoc('Item', a)) as Doc).setAndSync(
    'hasSerialNumber',
    true
  );
  const r = await g.post(P, { party: 'NCC', date: day('2026-12-01') }, [
    {
      item: a,
      location: g.location,
      quantity: 2,
      rate: 100000,
      serialNumber: 'SN-1\nSN-2',
    },
  ]);
  const no = await refused(() => back(r.name, [{ item: a, quantity: 1 }]));
  t.equal(no.code, 'SERIAL_NUMBERS', no.message);
});

for (const method of METHODS)
  for (const kind of ['household', 'tt133'] as const)
    test(`${method}, ${kind}: histories at random`, async (t) => {
      const vat = kind === 'household' ? 1.1 : 1;
      let seed = method === 'FIFO' ? 11 : 12;
      const next = (n: number) => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return Math.floor((seed / 2147483648) * n);
      };
      const { g, post, came, back, bill, books } = await company(method, kind);
      let paid = 0;
      for (let k = 0; k < 12; k++) {
        const a = await g.item();
        const prices = [100, 120, 140].slice(0, 1 + next(3));
        const lines = prices.map((p) => [a, 2 + next(6), p] as Any);
        const receipt = await came(lines, '2026-12-01');
        const did = [JSON.stringify(lines)];
        const kept = lines.map((l: Any) => l[1]);
        const names: string[] = [];
        if (prices.length > 1) {
          const { details } = await refused(() =>
            back(receipt, [{ item: a, quantity: 1 }])
          );
          names.push(...details.lines.map((l: Any) => l.line));
        }
        let sold = 0;
        const total = () => kept.reduce((x: number, y: number) => x + y, 0);
        for (let i = 0; i < 4; i++) {
          const date = `2026-12-0${3 + i}`;
          const at = next(prices.length);
          const most = Math.min(kept[at], total() - sold);
          if (next(3) && most > 0) {
            const n = 1 + next(most);
            const d = await refused(async () => {
              const its = await back(
                receipt,
                [
                  names.length
                    ? { line: names[at], quantity: n }
                    : { item: a, quantity: n },
                ],
                { date }
              );
              await post(P, its.name);
            });
            did.push(`back ${n} of ${prices[at]} ${date} ${d.code}`);
            // First in, first out: that line's goods may be the ones sold.
            if (d.code === 'NOT_REFUSED') kept[at] -= n;
            else t.equal(d.code, 'NOT_THERE', `${d.message} ${did.join('; ')}`);
          } else if (total() - sold > 0) {
            const n = 1 + next(total() - sold);
            await came([[a, n, 300]], date, S);
            sold += n;
            did.push(`sold ${n} ${date}`);
          }
        }
        if (total()) {
          const d = await bill(receipt);
          t.equal(
            units(d).reduce((x: number, y: number) => x + y, 0),
            total(),
            `the bill is for what was kept: ${did.join('; ')}`
          );
          await post(PI, d.name);
          paid += kept.reduce(
            (x: number, n: number, i: number) => x + n * prices[i],
            0
          );
        }
        const [stock, cost, open] = await books('1561', '632', '3389');
        t.equal(open, 0, `nothing stays: ${did.join('; ')}`);
        t.ok(
          Math.abs(stock + cost - paid * vat) < 0.01,
          `cost and stock are what was billed (${stock} + ${cost}, ${
            paid * vat
          }): ${did.join('; ')}`
        );
      }
      await g.ties(t, 'at the end');
      t.deepEqual(await wrongAmounts(g.fyo, '2026-12-31'), []);
    });

test('close', closeAll);
