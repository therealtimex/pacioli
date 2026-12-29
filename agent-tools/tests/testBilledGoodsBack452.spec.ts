/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 452: goods went back that a bill was for, with no debit note yet, and a
 * debit note at another price counts as theirs. The draft, its approval and
 * Month end ask whether they are the same goods, with what the note really
 * moves. It refuses nothing. With the posting gate. Synthetic (shared rule 9).
 */
import test from 'tape';
import { askedOf, KINDS, start } from './billedBack452';
import type { Prices } from './billedBack452';
import { closeAll } from './vatCompany287';
import { METHODS } from './vatGoods287';

const LANGS = ['en', 'vi', 'pl'] as const;
/** What each case says: null, or the units, the prices and the amount. */
const CASES: {
  what: string;
  /** Goods that go back before the bill: line and units. */
  gone: [number, number][];
  note: [number, number];
  prices?: Prices;
  billed?: number[];
  sold?: number;
  high?: boolean;
  /** Net of VAT, on the goods. */
  moves?: number;
  /** The goods return it is asked about, where it isn't about them all. */
  only?: number;
}[] = [
  {
    ...{ what: 'the dear one went back, the note is for a cheap one' },
    ...{ gone: [[2, 1]], note: [1, 1], high: true, moves: 20000 },
  },
  {
    ...{ what: 'the cheap one went back, the note is for a dear one' },
    ...{ gone: [[1, 1]], note: [2, 1], high: false, moves: 20000 },
  },
  {
    ...{ what: 'two of each' },
    ...{ gone: [[2, 2]], note: [1, 2], high: true, moves: 40000 },
  },
  {
    ...{ what: 'two goods returns, a note for both' },
    gone: [
      [2, 1],
      [2, 1],
    ],
    ...{ note: [1, 2], high: true, moves: 40000 },
  },
  {
    ...{ what: 'three were sold before the note' },
    ...{ gone: [[2, 1]], note: [1, 1], sold: 3, high: true, moves: 20000 },
  },
  { what: 'its own goods went back', gone: [[1, 1]], note: [1, 1] },
  {
    ...{ what: 'its own and others went back: its own first' },
    gone: [
      [1, 1],
      [2, 1],
    ],
    note: [1, 1],
  },
  {
    ...{ what: 'its own and others went back, the note is for two' },
    gone: [
      [1, 1],
      [2, 2],
    ],
    ...{ note: [1, 2], high: true, moves: 20000, only: 1 },
  },
  {
    ...{ what: 'its own and two others went back, the note is for two' },
    gone: [
      [1, 1],
      [2, 1],
      [2, 1],
    ],
    ...{ note: [1, 2], high: true, moves: 20000, only: 1 },
  },
  { what: 'nothing went back', gone: [], note: [1, 1] },
  {
    ...{ what: 'one price for both lines' },
    ...{ gone: [[2, 1]], note: [1, 1], prices: [100000, 100000] },
  },
];

for (const method of METHODS)
  for (const kind of KINDS)
    test(`452: the question, ${method}, ${kind}`, async (t) => {
      for (const c of CASES) {
        const b = await start(method, kind, c);
        const all: string[] = [];
        for (const [line, units] of c.gone) all.push(await b.back(line, units));
        const names = c.only === undefined ? all : [all[c.only]];
        await b.bill();
        if (c.sold)
          await b.plainly(() => b.g.ship(b.item, '2026-11-05', c.sold));
        const note = await b.note(...c.note);
        const [said, ...more] = askedOf(note.warnings);
        const { id, goodsBack } = await b.page(note.name);
        t.equal(more.length, 0, `${c.what}: one warning at most`);
        const before = await b.books();
        await b.post(note.name, id);
        const after = await b.books();
        const asked = await b.end('2026-11-01', '2026-11-30');
        if (c.high === undefined) {
          t.equal(said, undefined, `${c.what}: the draft is silent`);
          t.equal(goodsBack?.billed, undefined, `${c.what}: so is the page`);
          t.equal(asked, undefined, `${c.what}: and Month end`);
          await closeAll();
          continue;
        }
        t.deepEqual(said?.returns, names, `${c.what}: names the returns`);
        // For the agent: each step stands under the answer that it follows.
        const order = [
          ...['Wait for the answer', 'If they say the same goods'],
          ...[
            'they can approve',
            'If they say other goods',
            'Has the supplier',
          ],
          ...[
            'discard this draft',
            "Hasn't the supplier",
            "don't enter a goods",
          ],
        ].map((words) => String(said?.message).indexOf(words));
        t.ok(
          order.every((at, i) => at > (order[i - 1] ?? 0)),
          `${c.what}: the answer first, then its steps`
        );
        t.deepEqual(goodsBack?.billed, names, `${c.what}: the page too`);
        t.deepEqual(
          asked?.map((x) => x.back),
          names,
          `${c.what}: and Month end`
        );
        const sum = Math.round(
          (asked ?? []).reduce((a, x) => a + Number(x.amount), 0)
        );
        t.equal(sum > 0, c.high, `${c.what}: too high or too low`);
        // Without the VAT that a household has in its goods.
        const vat = kind === 'household' ? 1.1 : 1;
        t.ok(
          [c.moves!, Math.round(c.moves! * vat)].includes(Math.abs(sum)),
          `${c.what}: moved ${sum}`
        );
        if (!c.sold && kind === 'tt133')
          t.equal(after[0] - before[0], sum, `${c.what}: as the goods show`);
        const each = Math.abs(sum) / names.length;
        for (const lang of LANGS) {
          const words = String(goodsBack?.words?.[lang] ?? '');
          t.notOk(/[{}]|undefined|NaN/.test(words), `${c.what}, ${lang}`);
          t.ok(
            names.every((name) => words.includes(name)),
            `${c.what}, ${lang}: the returns by name`
          );
          const above = String(goodsBack?.above?.[lang] ?? '');
          t.ok(
            [note.name, ...names].every((name) => above.includes(name)) &&
              !/[{}]/.test(above),
            `${c.what}, ${lang}: above the decision, what to look at`
          );
          t.ok(
            words.replace(/[.,\s\u00a0]/g, '').includes(String(each)),
            `${c.what}, ${lang}: says ${each}`
          );
        }
        t.match(
          String(goodsBack?.words?.en),
          c.high ? /too high/ : /too low/,
          `${c.what}: in words`
        );
        await closeAll();
      }
      t.end();
    });
