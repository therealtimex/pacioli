/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call */
/**
 * Issues 379, 425 and 452: a debit note's page never says "don't approve" and
 * a way to post it about the same goods. Where the bill's prices leave them
 * off it there is no way to post it here; where a bill was for some of the
 * goods and none for others, the accountant is asked, about every goods return
 * that was asked about. Synthetic (shared rule 9).
 */
import test from 'tape';
import { start } from './billedBack452';
import { P } from './goodsBack364';
import type { Any } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { METHODS } from './vatGoods287';

type Line = [line: number, units: number];

async function draft(
  method: typeof METHODS[number],
  { gone, after = [], note }: { gone: Line[]; after?: Line[]; note: Line }
) {
  const b = await start(method, 'tt133', { billed: [4, 3] });
  const names: string[] = [];
  for (const [line, units] of gone) names.push(await b.back(line, units));
  await b.bill();
  for (const [line, units] of after)
    names.push(await b.back(line, units, '2026-11-04'));
  const { name, warnings } = await b.note(...note);
  const { goodsBack } = await b.page(name);
  const { en, vi, pl } = goodsBack.words;
  return {
    ...{ names, en, vi, pl, returns: goodsBack.returns as Any[] },
    above: String(goodsBack.above.en),
    warnings: warnings.filter((w: Any) => w.returns),
  };
}

for (const method of METHODS) {
  test(`not on the bill by its prices: no way to post it (${method})`, async (t) => {
    const x = await draft(method, { gone: [[2, 1]], note: [1, 1] });
    const [back] = x.names;
    const bill = /before (PINV-\d+), and by its prices/.exec(x.en)?.[1];
    t.ok(bill, 'issue 425 says so');
    t.ok(
      x.en.endsWith(
        `(${back}), and no bill was for them. This debit note is for 1 at 100,000 đồng. Look at the supplier’s credit note for this debit note. If there is none, don’t approve this.
If it is for the same goods, don’t approve this: by its prices ${bill} doesn’t have them. Ask the supplier which bill the credit note belongs to, and show your accountant both.
If it is for other goods, you can approve it: it waits until they go back.`
      ),
      x.en
    );
    t.notOk(/cancel|If it says|post this/.test(x.en), 'no other way on');
    t.match(x.vi, new RegExp(`theo đơn giá thì ${bill} không có số hàng đó`));
    t.match(x.pl, new RegExp(`według cen nie ma go na ${bill}\\.`));
    t.match(x.above, /for the same goods, don’t approve this\./);
    const [w] = x.warnings;
    t.deepEqual([w.code, w.offBill], ['OTHER_GOODS_BACK', [back]]);
    t.notOk(/draft the debit note again|enter such a return/.test(w.message));
    t.match(w.message, /cancel nothing, and draft no debit note for them/);
    await closeAll();
  });

  for (const [what, gone, note] of [
    ['one return never billed, one in part', [[2, 2]], [1, 3]],
    // For one unit it would be the billed one's: then nothing else is asked.
    ['one return never billed, one billed', [[2, 1]], [1, 2]],
  ] as [string, Line[], Line][])
    test(`${what}: ask the accountant about both (${method})`, async (t) => {
      const x = await draft(method, { gone, after: [[2, 1]], note });
      const both = x.names.join(', ');
      t.ok(
        x.en.endsWith(
          `Of the goods on ${both}, a bill was for some and no bill was for others, and this debit note has another price. Don’t approve this yet: show your accountant the supplier’s credit note and ${both}.`
        ),
        x.en
      );
      t.notOk(/can approve/.test(x.en + x.above), 'nothing says that it can');
      t.ok(x.above.includes(both), 'both above the decision');
      t.deepEqual(x.returns.map((r) => r.name).sort(), [...x.names].sort());
      t.deepEqual(
        x.warnings.map((w: Any) => w.returns),
        [x.names],
        'the agent asks about both, once'
      );
      await closeAll();
    });

  test(`one of them is only drafted (${method})`, async (t) => {
    const b = await start(method, 'tt133', {
      prices: [100000, 120000, 110000],
      billed: [4, 3, 3],
    });
    const names = [await b.back(2)];
    await b.bill();
    const { returnAgainst } = await b.g.fyo.doc.getDoc(P, names[0]);
    const { items } = await b.g.fyo.doc.getDoc(P, returnAgainst);
    const drafted = await b.g.write('draft_stock_return', {
      against: { schemaName: P, name: returnAgainst },
      ...{ lines: [{ line: items[2].name, quantity: 1 }], date: '2026-11-05' },
    });
    names.push(String(drafted.name), await b.back(2, 1, '2026-11-04'));
    const { name } = await b.note(1, 2);
    const { words, above } = (await b.page(name)).goodsBack;
    const all = names.join(', ');
    t.ok(words.en.includes(`Of the goods on ${all}, a bill was for some`));
    t.ok(above.en.includes(`Goods returns at another price: ${all}. Don’t`));
    t.notOk(/went back already/.test(above.en), 'a draft did not go back');
    await closeAll();
  });
}
