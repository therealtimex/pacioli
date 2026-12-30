/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 452: when Month end asks about a debit note that counts as that of
 * goods at another price, and when not; and a note from before the update.
 * Synthetic (shared rule 9).
 */
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { decideApproval } from '../approvals';
import { OTHER_GOODS_ASKED } from '../draftedBefore';
import { askedOf, human, PI, start } from './billedBack452';
import { refused } from './goodsBack364';
import type { Any } from './goodsBack364';
import { closeAll, TOKEN } from './vatCompany287';
import { METHODS } from './vatGoods287';

test('452: Month end asks twice in a financial year', async (t) => {
  for (const method of METHODS) {
    const b = await start(method, 'tt133');
    await b.back(2);
    await b.bill();
    const note = await b.note(1);
    await b.post(note.name, (await b.page(note.name)).id);
    const PERIODS: [string, string, 'again' | 'last' | null, string][] = [
      ['2026-10-01', '2026-10-31', null, 'before it came about'],
      ['2026-11-01', '2026-11-30', 'again', 'the month in which it did'],
      ['2026-10-01', '2026-11-30', 'again', 'a longer period with that day'],
      ['2026-12-01', '2026-12-31', 'last', "the year's last month"],
      ['2026-10-01', '2026-12-31', 'last', 'the last quarter: once'],
      ['2026-01-01', '2026-12-31', 'last', 'the whole year: once'],
      // On purpose: at the year's end the accountant has seen it.
      ['2027-01-01', '2027-01-31', null, 'the next year'],
      ['2027-12-01', '2027-12-31', null, 'the end of the next year'],
    ];
    for (const [from, to, how, what] of PERIODS) {
      const asked = await b.end(from, to);
      t.equal(asked?.length ?? 0, how ? 1 : 0, `${method}, ${what}`);
      if (how) t.equal(!!asked![0].again, how === 'again', `${what}: again`);
    }
    // The missing debit note comes: whose goods still have to go back?
    const own = await b.note(2, 1, '2026-11-11');
    t.equal(askedOf(own.warnings).length, 0, 'the missing note is not asked');
    await b.post(own.name, (await b.page(own.name)).id);
    for (const [from, to] of [
      ['2026-11-01', '2026-11-30'],
      ['2026-12-01', '2026-12-31'],
      ['2027-01-01', '2027-01-31'],
    ]) {
      const [x, ...rest] = (await b.end(from, to)) ?? [];
      t.deepEqual([x?.note, x?.other], [note.name, own.name], `${from}: which`);
      t.equal(rest.length + (x?.again ? 1 : 0), 0, `${from}: every month`);
    }
    // The goods of the first note go back: nothing is left to ask.
    await b.returned(note.name);
    for (const [from, to] of [
      ['2026-11-01', '2026-11-30'],
      ['2026-12-01', '2026-12-31'],
    ])
      t.equal(await b.end(from, to), undefined, `${from}: settled`);
    await closeAll();
  }
  t.end();
});

test('452: the note or the goods return is cancelled: nothing to ask', async (t) => {
  for (const method of METHODS)
    for (const gone of ['note', 'goods return'] as const) {
      const b = await start(method, 'tt133');
      const back = await b.back(2);
      await b.bill();
      const note = await b.note(1);
      await b.post(note.name, (await b.page(note.name)).id);
      const [x] = (await b.end('2026-11-01', '2026-11-30')) ?? [];
      t.deepEqual([x?.note, x?.back], [note.name, back], `${method}: asked`);
      const cancel = (type: string, name: string) =>
        b.plainly(async () => (await b.g.fyo.doc.getDoc(type, name)).cancel());
      if (gone === 'goods return') {
        // Its value went on other goods: the note has to go first.
        const why = await cancel('PurchaseReceipt', back).then(
          () => 'cancelled',
          (e: Error) => e.message
        );
        t.ok(why.includes(`cancel debit note ${note.name}`), why);
      }
      await cancel(PI, note.name);
      if (gone === 'goods return') await cancel('PurchaseReceipt', back);
      for (const [from, to] of [
        ['2026-11-01', '2026-11-30'],
        ['2026-12-01', '2026-12-31'],
      ])
        t.equal(
          await b.end(from, to),
          undefined,
          `${gone} gone, ${from}: silent`
        );
      // The same note again: asked only while the goods return is there.
      const { warnings } = await b.note(1);
      const times = gone === 'note' ? 1 : 0;
      t.equal(askedOf(warnings).length, times, `${gone} gone: ${times} asked`);
      await closeAll();
    }
  t.end();
});

test('452: a bill and its debit note in dollars', async (t) => {
  const RATE = 25340;
  // The third is between the other two: 4.30 is neither 3.94 nor 4.74.
  const prices = [3.94, 4.74, 4.3].map((x) => x * RATE);
  for (const method of METHODS) {
    const b = await start(method, 'tt133', {
      ...{ prices, billed: [4, 4, 4], dollars: RATE },
    });
    const back = await b.back(2);
    await b.bill();
    const own = await b.note(2);
    t.equal(askedOf(own.warnings).length, 0, `${method}: its own: silent`);
    await b.g.write('discard_draft', { schemaName: PI, name: own.name });
    for (const [line, off] of [
      [3, (4.74 - 4.3) * RATE],
      [1, (4.74 - 3.94) * RATE],
    ]) {
      const note = await b.note(line);
      const { id, goodsBack } = await b.page(note.name);
      t.deepEqual(goodsBack?.billed, [back], `${method}, ${line}: asked`);
      const said = String(goodsBack?.words?.en).replace(/[.,\s\u00a0]/g, '');
      const amount = String(Math.round(off));
      t.ok(said.includes(amount), `${method}, ${line}: by ${amount}`);
      await b.post(note.name, id);
      const [x, ...more] = (await b.end('2026-11-01', '2026-11-30')) ?? [];
      t.equal(more.length, 0, `${method}, ${line}: Month end asks once`);
      t.equal(Math.round(Number(x?.amount)), Math.round(off), 'as the page');
      const doc = await b.g.fyo.doc.getDoc(PI, note.name);
      await b.plainly(() => doc.cancel());
    }
    await closeAll();
  }
  t.end();
});

test('452: goods at two other prices had gone back: no amount', async (t) => {
  for (const method of METHODS) {
    const b = await start(method, 'tt133', {
      prices: [100000, 120000, 150000],
      billed: [4, 4, 4],
    });
    const names = [await b.back(1), await b.back(3)].sort();
    await b.bill();
    const note = await b.note(2);
    const [said] = askedOf(note.warnings);
    t.deepEqual(
      [...(said?.returns ?? [])].sort(),
      names,
      `${method}: each one that can miss its note is named`
    );
    t.match(said?.message ?? '', /the value of your stock is not right/);
    await b.post(note.name, (await b.page(note.name)).id);
    const [x, ...more] = (await b.end('2026-11-01', '2026-11-30')) ?? [];
    t.equal(x?.note, note.name, `${method}: Month end asks`);
    t.equal(more.length, 0, `${method}: once`);
    t.equal(x?.amount, undefined, `${method}: with no amount`);
    const { backsWithoutNote } = await b.g.read('get_period_close_check', {
      ...{ fromDate: '2026-11-01', toDate: '2026-11-30' },
    });
    const without = (backsWithoutNote?.documents ?? []).map((d: Any) => d.name);
    t.deepEqual(
      [x?.back, ...without].sort(),
      names,
      `${method}: Month end names both returns, one of them as without a note`
    );
    await closeAll();
  }
  t.end();
});

test('452: a debit note from before the update posts as before', async (t) => {
  const b = await start(METHODS[0], 'tt133');
  await b.back(2);
  await b.bill();
  const note = await b.note(1);
  const { id } = await b.page(note.name);
  await decideApproval(b.g.fyo, id, human, TOKEN);
  const at = new Date(Date.now() + 1000).toISOString();
  const { PatchRun } = ModelNameEnum;
  if (await b.g.fyo.db.exists(PatchRun, OTHER_GOODS_ASKED))
    await b.g.fyo.db.delete(PatchRun, OTHER_GOODS_ASKED);
  await b.g.fyo.db.insert(PatchRun, {
    ...{ name: OTHER_GOODS_ASKED, created: at, modified: at },
    ...{ createdBy: 'test', modifiedBy: 'test' },
  });
  const why = await refused(() =>
    b.g.write('submit_document', { schemaName: PI, name: note.name })
  );
  t.equal(why.code, 'NOT_REFUSED', `it isn't refused: ${why.message}`);
  await closeAll();
  t.end();
});
