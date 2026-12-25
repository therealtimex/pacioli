/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 364, the rest: every country, more back than went out, a new bill after
 * a debit note, goods sold before and after the day of the return, and Month
 * end after the accountant's way. Synthetic (shared rule 9).
 */
import type { Doc } from 'fyo/model/doc';
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { submitChecked } from '../tools/invoices';
import { periodCloseCheck } from '../tools/periodClose';
import type { ToolContext } from '../types';
import { company, K, P, refused, units } from './goodsBack364';
import type { Any } from './goodsBack364';
import { company as abroad, COUNTRIES } from './linePrices358';
import type { Country } from './linePrices358';
import { closeAll } from './vatCompany287';
import { day, METHODS } from './vatGoods287';

const S = 'Shipment';
const PI = 'PurchaseInvoice';

for (const country of Object.keys(COUNTRIES) as Country[])
  for (const method of METHODS)
    test(`${country}, ${method}: goods back, then the bill`, async (t) => {
      const c = await abroad(country, method);
      const { fyo } = c;
      let n = 0;
      const write = async (tool: string, input: Any) =>
        (
          await invokeAgentTool(fyo, tool, {
            idempotencyKey: `goods-back-${++n}`,
            agentId: 'agent',
            reason: 'test',
            ...input,
          })
        ).result as Any;
      const [payable] = await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { accountType: 'Payable', isGroup: false },
        orderBy: 'name',
        order: 'asc',
      });
      const party = (await fyo.doc.getDoc('Party', 'Sup')) as Doc;
      await party.setAndSync('defaultAccount', payable.name);
      const receipt = await c.receive([
        [5, 100],
        [2, 120],
      ]);
      const ask = (await write('draft_stock_return', {
        against: { schemaName: P, name: receipt.name },
        lines: [{ item: 'X', quantity: 1 }],
        date: '2026-03-02',
      }).catch((e: Any) => e)) as Any;
      t.equal(ask.details?.linkCode, 'WHICH_LINE');
      const line = ask.details.lines.find(
        (l: Any) => Number(l.rate) === 120
      )?.line;
      const d = await write('draft_stock_return', {
        against: { schemaName: P, name: receipt.name },
        lines: [{ line, quantity: 1 }],
        date: '2026-03-02',
      });
      await ((await fyo.doc.getDoc(P, d.name)) as Doc).submit();
      t.deepEqual(await c.now(), [620, 0, -620]);
      const bill = await write('draft_invoice_from_receipt', {
        receipt: receipt.name,
        date: '2026-03-03',
      });
      t.deepEqual(units(bill), [5, 1], 'each at its price');
      await ((await fyo.doc.getDoc(PI, bill.name)) as Doc).submit();
      t.deepEqual(await c.now(), [620, 0, 0], 'nothing stays');
      await c.close();
    });

for (const method of METHODS) {
  test(`${method}: more back than went out can't post`, async (t) => {
    const { g, post, came, back, books } = await company(method, 'tt133');
    const a = await g.item();
    await came([[a, 9, 100]], '2026-12-01');
    const out = await came([[a, 5, 200]], '2026-12-02', S);
    const first = await back(out, [{ item: a, quantity: 3 }], {}, S);
    // Drafted by hand, so that nothing has counted the other one.
    const hand = g.fyo.doc.getNewDoc(S, {
      party: 'KH',
      date: day('2026-12-11'),
      returnAgainst: out,
    }) as Doc;
    await hand.append('items', {
      item: a,
      location: g.location,
      quantity: -3,
      rate: 200 * K,
    });
    await hand.sync();
    await post(S, first.name);
    const was = await books('1561', '632');
    let said = '';
    try {
      const its = await g.fyo.doc.getDoc(S, hand.name!, {
        skipDocumentCache: true,
      });
      await submitChecked(g.fyo, its as Doc);
    } catch (err) {
      said = (err as Error).message;
    }
    t.ok(said.includes(`the rest is on ${String(first.name)}`), said);
    t.deepEqual(await books('1561', '632'), was, 'nothing moved');
  });

  for (const kind of ['household', 'tt133'] as const)
    test(`${method}, ${kind}: back, billed, credited, billed again`, async (t) => {
      const { g, post, came, back, bill, books } = await company(method, kind);
      const a = await g.item();
      const receipt = await came([[a, 10, 100]], '2026-12-01');
      await post(P, (await back(receipt, [{ item: a, quantity: 2 }])).name);
      const b = await post(PI, (await bill(receipt)).name);
      // Three of the eight are credited though they stay, then billed again.
      await g.noteOf(b, '2026-12-14', { [a]: 3 });
      const again = await bill(receipt, { date: '2026-12-15' });
      t.deepEqual(units(again), [3], 'not those that went back');
      await post(PI, again.name);
      const each = kind === 'household' ? 110 : 100;
      t.deepEqual(await books('1561', '3389'), [8 * each, 0]);
      const more = await refused(() => bill(receipt, { date: '2026-12-16' }));
      t.equal(more.code, 'ALREADY_LINKED', more.message);
    });

  test(`${method}: sold before and after the day it went back`, async (t) => {
    for (const kind of ['household', 'tt133']) {
      const { g, post, came, back, bill, books } = await company(method, kind);
      const a = await g.item();
      const receipt = await came([[a, 10, 100]], '2026-12-01');
      await g.ship(a, '2026-12-03', 3);
      await g.ship(a, '2026-12-09', 2);
      const d = await back(receipt, [{ item: a, quantity: 2 }], {
        date: '2026-12-06',
      });
      await post(P, d.name);
      await post(PI, (await bill(receipt)).name);
      const each = kind === 'household' ? 110 : 100;
      t.deepEqual(
        await books('1561', '632', '3389'),
        [3 * each, 5 * each, 0],
        kind
      );
      await g.ties(t, `${kind}: in between`);
    }
  });
}

test("Month end after the accountant's way", async (t) => {
  for (const method of METHODS)
    for (const kind of ['household', 'tt133']) {
      const { g, post, came, bill, books } = await company(method, kind);
      const a = await g.item();
      const receipt = await came([[a, 5, 100]], '2026-12-01');
      await came([[a, 5, 100]], '2026-12-05');
      await g.ship(a, '2026-12-07', 9);
      const entry = g.fyo.doc.getNewDoc('JournalEntry', {
        entryType: 'Journal Entry',
        date: day('2026-12-10'),
        userRemark: `2 of ${receipt} went back`,
        accounts: [
          { account: g.acc('3389'), debit: 200 * K, credit: 0 },
          { account: g.acc('632'), debit: 0, credit: 200 * K },
        ],
      }) as Doc;
      await entry.sync();
      await entry.submit();
      const d = await bill(receipt);
      const row = (await g.fyo.doc.getDoc(PI, d.name)) as Any;
      await row.items[0].set('quantity', 3);
      await row.sync();
      await post(PI, d.name);
      const all = (await periodCloseCheck({ fyo: g.fyo } as ToolContext, {
        fromDate: '2026-12-01',
        toDate: '2026-12-31',
      })) as Any;
      const its = JSON.stringify([all.wrongAmounts, all.openAfterReturns]);
      const now = await books('1561', '632', '3389');
      t.comment(`${method} ${kind} ${now.join('/')} ${its}`);
      t.equal(now[2], -500, 'only the other receipt waits for its bill');
      t.notOk(
        all.openAfterReturns?.receipts.some((r: Any) => r.receipt === receipt),
        'nothing more is asked for it'
      );
    }
});

test('close', closeAll);
