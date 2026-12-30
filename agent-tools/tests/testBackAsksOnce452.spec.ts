/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-call */
/**
 * Issues 379, 425 and 452 on one debit note: each asks about goods that went
 * back, and gives a way on of its own. What one asks about, no other asks about
 * again, or the page would say "don't approve" and "you can approve" of the
 * same goods. By units, not by document. Synthetic (shared rule 9).
 */
import test from 'tape';
import { CODE, start } from './billedBack452';
import type { Any } from './goodsBack364';
import { closeAll } from './vatCompany287';
import { METHODS } from './vatGoods287';

type Line = [line: number, units: number];
interface Case {
  what: string;
  /** Goods that go back before the bill, and after it. */
  gone: Line[];
  after?: Line[];
  billed?: number[];
  note: Line;
  /** Issue 425's question, for so many; and that they aren't on the bill. */
  asked?: number;
  told?: number;
  /** Those of issues 452 and 379; `both` in place of the two. */
  is?: '452' | '379' | 'both';
}

const CASES: Case[] = [
  { what: 'the usual one', gone: [[2, 1]], note: [1, 1], is: '452' },
  {
    ...{ what: 'more went back than is named', note: [1, 2], asked: 1 },
    ...{
      gone: [
        [1, 1],
        [2, 1],
      ],
      is: '452',
    },
  },
  {
    ...{ what: 'the one named went back after the bill', note: [1, 2] },
    ...{ gone: [[1, 1]], after: [[2, 1]], asked: 1, is: '452' },
  },
  {
    ...{ what: 'by the prices, not on the bill', note: [2, 1], told: 1 },
    ...{ gone: [[2, 1]], billed: [4, 3], is: undefined },
  },
  {
    ...{ what: 'the same, and issue 379 asks about them', note: [1, 1] },
    ...{ gone: [[2, 1]], billed: [4, 3], told: 1, is: '379' },
  },
  {
    ...{ what: 'a bill was for one of two', note: [1, 2], is: 'both' },
    ...{ gone: [[2, 2]], billed: [4, 3] },
  },
  { what: 'at the same price', gone: [[2, 1]], note: [2, 1], asked: 1 },
];

for (const method of METHODS)
  for (const c of CASES)
    test(`${c.what} (${method})`, async (t) => {
      const b = await start(method, 'tt133', { billed: c.billed });
      const names: string[] = [];
      for (const [line, units] of c.gone) names.push(await b.back(line, units));
      await b.bill();
      for (const [line, units] of c.after ?? [])
        names.push(await b.back(line, units));
      const { name, warnings } = await b.note(...c.note);
      const { goodsBack } = await b.page(name);
      const words = String(goodsBack?.words.en ?? '');
      const above = String(goodsBack?.above.en ?? '');
      const of = (rule: RegExp) => Number(rule.exec(words)?.[1] ?? 0);

      t.equal(
        of(/(\d+) of \S+ \d+ went back to the supplier before \S+\. Did/),
        c.asked ?? 0,
        `issue 425 asks for ${c.asked ?? 0}`
      );
      t.equal(of(/(\d+) of \S+ \d+ went back.* by its prices/), c.told ?? 0);
      t.equal(!!goodsBack?.bill, !!(c.asked || c.told), 'its bill is linked');
      t.equal(/before PINV-\d+\. Did/.test(above), !!c.asked, 'and above');

      const is = (what: Case['is']) => c.is === what;
      t.equal(/A bill was for them/.test(words), is('452'), 'issue 452');
      t.equal(/and no bill was for them/.test(words), is('379'), 'issue 379');
      t.equal(/goods that no bill was for/.test(words), is('both'), 'both');
      t.deepEqual(
        goodsBack?.billed,
        is('452') ? [names.slice(-1)[0]] : undefined
      );
      if (is('both')) {
        const [back] = names;
        t.equal(
          words,
          `${back} has goods that a bill was for and goods that no bill was for, and this debit note has another price. Don’t approve this yet: show your accountant the supplier’s credit note and ${back}.`
        );
        t.notOk(/can approve/.test(words + above), 'nothing says that it can');
        t.match(above, /Don’t approve this yet: ask your accountant\./);
      } else if (is('452'))
        t.match(words, /for this debit note\. If there is none, don’t approve/);

      const asked = warnings.filter((w: Any) => w.returns);
      t.deepEqual(
        asked.map((w: Any) => w.code),
        c.is ? [c.is === '379' ? 'OTHER_GOODS_BACK' : CODE] : [],
        'the agent has the same question, once'
      );
      if (is('both')) t.match(asked[0].message, /cancel nothing/);
      await closeAll();
    });
