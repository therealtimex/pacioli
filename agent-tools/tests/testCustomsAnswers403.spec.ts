/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: a filed [24a] doesn't always tell which customs slips it has. Then
 * the owner says it, slip by slip, with the record of that return; an answer
 * goes before what the figures tell. Synthetic, amounts in million đồng.
 */
import test from 'tape';
import { invokeAgentTool } from '../invoke';
import { vatFiledPage } from '../vat/setVatFiled';
import {
  FiledImports,
  Placed,
  paperOf,
  placeSlips,
} from '../vat/customsRecords';
import { Units, ZERO } from '../decimal';
import { company, MONTHLY } from './carCompany381';
import { imported, numbered } from './customsPapers403';
import { Any, closeAll } from './vatCompany287';
import { file, save } from './vatFiled403';

const slips = (...all: [name: string, period: string, vat: number][]) =>
  all.map(([name, period, vat]) => ({ name, period, vat: BigInt(vat) }));
const filed = (
  period: string,
  claimed: number,
  answers?: Record<string, number>,
  more: Partial<FiledImports> = {}
): FiledImports => ({
  period,
  claimed: BigInt(claimed),
  others: ZERO,
  ...(answers
    ? {
        answers: new Map(
          Object.entries(answers).map(([k, v]) => [k, BigInt(v)])
        ),
      }
    : {}),
  ...more,
});
const short = (places: Map<string, Placed>) =>
  Object.fromEntries(
    [...places].map(([name, { place: p, had }]) => [
      name,
      ('on' in p
        ? p.on
        : 'asks' in p
        ? `asks ${p.asks}`
        : 'unsaid' in p
        ? `unsaid ${p.unsaid}`
        : p.none) + had.map((h) => `, ${String(h.vat)} in ${h.in}`).join(''),
    ])
  );
const never = () => false;

test('403: the owner says which slips a filed return has', (t) => {
  const two = slips(['A', '2026-08', 17], ['B', '2026-08', 33]);
  const is = (
    why: string,
    returns: FiledImports[],
    expected: Record<string, string>,
    of = two
  ) => t.deepEqual(short(placeSlips(of, returns, never)), expected, why);

  is('not answered: it asks', [filed('2026-08', 20)], {
    A: 'asks 2026-08',
    B: 'asks 2026-08',
  });
  is('one whole, one in part', [filed('2026-08', 20, { A: 17, B: 3 })], {
    A: '2026-08',
    B: 'left, 3 in 2026-08',
  });
  is('none of the one', [filed('2026-08', 20, { A: 0, B: 20 })], {
    A: 'left',
    B: 'left, 20 in 2026-08',
  });
  is(
    'one answered: the rest is just the other',
    [filed('2026-08', 33, { A: 0 })],
    {
      A: 'left',
      B: '2026-08',
    }
  );
  is('nothing is left for the other', [filed('2026-08', 17, { A: 17 })], {
    A: '2026-08',
    B: 'left',
  });
  is('it can still not be told', [filed('2026-08', 20, { A: 5 })], {
    A: 'left, 5 in 2026-08',
    B: 'asks 2026-08',
  });
  is(
    'all answered: what is more is of no slip, also later',
    [filed('2026-08', 40, { A: 17, B: 3 }), filed('2026-09', 0)],
    { A: '2026-08', B: 'left, 3 in 2026-08' }
  );
  const three = [...two, ...slips(['C', '2026-09', 10])];
  is(
    'what one return left out, the next one has, just by its figures',
    [filed('2026-08', 17, { A: 17, B: 0 }), filed('2026-09', 43)],
    { A: '2026-08', B: 'left, 33 in 2026-09', C: '2026-09' },
    three
  );
  is(
    'or by the owner’s word',
    [
      filed('2026-08', 17, { A: 17, B: 0 }),
      filed('2026-09', 43, { B: 33, C: 10 }),
    ],
    { A: '2026-08', B: 'left, 33 in 2026-09', C: '2026-09' },
    three
  );
  is(
    'and in [38]',
    [
      filed('2026-08', 20, { A: 17, B: 3 }),
      filed('2026-09', 10, undefined, { more: 30n }),
    ],
    { A: '2026-08', B: 'left, 3 in 2026-08, 30 in 2026-09', C: '2026-09' },
    three
  );
  t.end();
});

test('403: an import without papers has only what the answers leave', (t) => {
  const two = slips(['A', '2026-08', 10], ['B', '2026-08', 5]);
  const others = { others: BigInt(10) };
  const of = (...returns: FiledImports[]) =>
    short(placeSlips(two, returns, never));
  const aug = filed('2026-08', 10, { A: 10 }, others);
  t.deepEqual(of(aug), { A: '2026-08', B: 'left' }, 'B isn’t answered');
  t.deepEqual(
    of(filed('2026-08', 10, { A: 10, B: 0 }, others)),
    { A: '2026-08', B: 'left' },
    'B isn’t on it'
  );
  t.deepEqual(
    of(filed('2026-08', 10, undefined, others)),
    { A: 'left', B: 'left' },
    'just the import without papers: neither slip'
  );
  for (const answers of [{ A: 10 }, { A: 10, B: 0 }] as Record<
    string,
    number
  >[])
    t.deepEqual(
      of(
        filed('2026-08', 10, answers, others),
        filed('2026-09', 0, undefined, { more: BigInt(15) }),
        filed('2026-10', 0, undefined, { back: BigInt(5) })
      ),
      { A: '2026-08', B: 'left, 5 in 2026-09, -5 in 2026-10' },
      'both in [38], then one of them back in [37]'
    );
  t.end();
});

test('403: the record knows its slips: those and no others', (t) => {
  const known = { known: true as const };
  const later = [
    filed('2026-09', 0, undefined, { back: BigInt(10) }),
    filed('2026-10', 0, undefined, { more: BigInt(5) }),
  ];
  const of = (its: ReturnType<typeof slips>, ...returns: FiledImports[]) =>
    short(placeSlips(its, returns, never));
  const [a, b, c] = slips(
    ['A', '2026-08', 10],
    ['B', '2026-08', 10],
    ['C', '2026-08', 5]
  );
  t.deepEqual(
    of([a, b, c], filed('2026-08', 10, { A: 10 }, known)),
    { A: '2026-08', B: 'left', C: 'left' },
    'papers that came later'
  );
  t.deepEqual(
    of([b, c], filed('2026-08', 10, {}, known)),
    { B: 'left', C: 'left' },
    'and A is gone since'
  );
  t.deepEqual(
    of([b, c], filed('2026-08', 10, {}, known), ...later),
    { B: 'left', C: 'left, 5 in 2026-10' },
    'what [37] takes back is A’s'
  );
  t.deepEqual(
    of([b], filed('2026-08', 10, {}, known)),
    { B: '2026-08' },
    'just as much: A was entered again'
  );
  t.end();
});

test('403: answers on random returns: just what was said, and no more', (t) => {
  let seed = 403;
  const roll = (n: number) => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((seed / 2147483648) * n);
  };
  const months = ['2026-08', '2026-09', '2026-10', '2026-11'];
  let said = 0;
  const wrong: string[] = [];
  for (let round = 0; round < 3000; round += 1) {
    const all = months.flatMap((m) =>
      Array.from({ length: roll(4) }, (_, k) => ({
        name: `${m}/${k}`,
        period: m,
        vat: BigInt(1 + roll(30)),
      }))
    );
    const own = new Map<string, Map<string, Units>>();
    const free = new Map(all.map((s) => [s.name, s.vat]));
    const returns = months.map((period) => {
      const answers = new Map<string, Units>();
      for (const s of all) {
        const left = free.get(s.name) ?? ZERO;
        // Of an earlier one only where its own return has an answer too.
        if (s.period > period || roll(3) === 0) continue;
        if (s.period < period && !own.get(s.period)?.has(s.name)) continue;
        const vat = [ZERO, left, BigInt(roll(Number(left) + 1))][roll(3)];
        answers.set(s.name, vat);
        free.set(s.name, left - vat);
      }
      own.set(period, answers);
      const sum = [...answers.values()].reduce((a, b) => a + b, ZERO);
      return {
        period,
        claimed: sum + BigInt(roll(2) ? roll(20) : 0),
        others: BigInt(roll(2) ? roll(30) : 0),
        answers,
      };
    });
    const places = placeSlips(all, returns, never);
    for (const s of all) {
      const { place, had } = places.get(s.name) as Placed;
      const sum = had.reduce((n, h) => n + h.vat, ZERO);
      if (sum > s.vat || sum < ZERO) wrong.push(`${round} ${s.name}: too much`);
      if ('on' in place && had.length) wrong.push(`${round} ${s.name}: twice`);
      for (const { period, answers } of returns) {
        const vat = answers.get(s.name);
        if (vat === undefined) continue;
        said += 1;
        const has =
          'on' in place && place.on === period
            ? s.vat
            : had
                .filter((h) => h.in === period && h.said)
                .reduce((n, h) => n + h.vat, ZERO);
        if (has !== vat)
          wrong.push(`${round} ${s.name} in ${period}: ${has} for ${vat}`);
      }
    }
  }
  t.ok(said > 5000, `${said} answers`);
  t.deepEqual(wrong.slice(0, 5), []);
  t.end();
});

test('403: saved with the filed record, by the owner', async (t) => {
  const c = await company(MONTHLY);
  await imported(c, 1, '2026-08-05', 17);
  await imported(c, 2, '2026-08-06', 33);
  const [a, b] = [1, 2].map((n) => paperOf(numbered(n), `S${n}`));
  const page = async () => (await vatFiledPage(c.fyo, '2026-08')) as Any;
  const asked = async () =>
    (
      (await invokeAgentTool(c.fyo, 'get_vat_return', { period: '2026-09' }))
        .result as Any
    ).issues.filter((i: Any) => i.code.startsWith('IMPORT_'));

  await file(c, '2026-08', { '40': 0, '43': 20, '24a': 20 });
  const first = await page();
  t.deepEqual(
    first.slips.map((x: Any) => [x.slipNo, Number(x.atMost), x.answer]),
    [
      [first.slips[0].slipNo, 17e6, null],
      [first.slips[1].slipNo, 33e6, null],
    ],
    'both are asked about'
  );
  t.deepEqual(
    first.slips.map((x: Any) => x.slip),
    [a, b]
  );
  t.deepEqual(
    (await asked()).map((i: Any) => i.code),
    ['IMPORT_VAT_WHICH_RETURN']
  );

  const again = (slips: Any, more: Any = {}) =>
    save(c, {
      period: '2026-08',
      kind: 'corrected',
      record: first.record.record,
      filedOn: first.record.filedOn,
      figures: first.record.figures,
      shown: { '40': '0', '43': '0' },
      slips,
      ...more,
    });
  const why = async (p: Promise<Any>) => {
    const { status, payload } = await p;
    return status === 200 ? 'saved' : JSON.stringify(payload);
  };
  const of = (x: number | null, y: number | null) => [
    { slip: a, vat: x === null ? null : String(x * 1e6) },
    { slip: b, vat: y === null ? null : String(y * 1e6) },
  ];
  t.match(await why(again(of(18, 0))), /slips\..*has 17000000.*not 18000000/);
  t.match(await why(again(of(17, 4))), /slips .*21000000.*together.*20000000/);
  t.match(
    await why(again([{ slip: '1/none', vat: '1' }])),
    /isn't one that the return for 2026-08 can have/
  );
  t.match(await why(again([{ slip: a, vat: '1.5' }])), /whole đồng/);
  t.equal((await page()).slips[0].answer, null, 'nothing was saved');

  t.equal(await why(again(of(17, 3))), 'saved');
  const now = await page();
  t.deepEqual(
    now.slips.map((x: Any) => x.answer),
    ['17000000', '3000000'],
    'beside its slip, to look at and correct'
  );
  const [left] = await asked();
  t.equal(left.code, 'IMPORT_VAT_LEFT_OUT');
  t.match(left.message, /30[,.]?000[,.]?000/, 'the rest is named for [38]');

  // A typing mistake elsewhere keeps the answers.
  t.equal(
    await why(
      save(c, {
        period: '2026-08',
        kind: 'corrected',
        record: now.record.record,
        filedOn: now.record.filedOn,
        figures: { ...now.record.figures, '43': '21000000' },
        shown: { '40': '0', '43': '0' },
      })
    ),
    'saved'
  );
  t.deepEqual(
    (await page()).slips.map((x: Any) => x.answer),
    ['17000000', '3000000']
  );

  // So does a supplementary return for something else, with the same [24a].
  const same = await page();
  t.equal(
    await why(
      file(
        c,
        '2026-08',
        { '40': 0, '43': 21, '24a': 20 },
        {
          kind: 'supplementary',
          record: same.record.record,
          filedOn: '2026-10-25',
        }
      )
    ),
    'saved'
  );
  t.deepEqual(
    (await page()).slips.map((x: Any) => x.answer),
    ['17000000', '3000000'],
    'nobody answers twice'
  );
  const [still] = await asked();
  t.equal(still.code, 'IMPORT_VAT_LEFT_OUT');

  // Another [24a], which has no room for them: asked again.
  const then = await page();
  t.equal(
    await why(
      save(c, {
        period: '2026-08',
        kind: 'corrected',
        record: then.record.record,
        filedOn: then.record.filedOn,
        figures: { ...then.record.figures, '24a': '18000000' },
        shown: { '40': '0', '43': '0' },
      })
    ),
    'saved'
  );
  t.deepEqual(
    (await page()).slips.map((x: Any) => x.answer),
    [null, null]
  );
  await closeAll();
  t.end();
});
