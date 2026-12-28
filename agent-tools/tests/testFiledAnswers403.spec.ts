/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): the owner says what a filed [37] or [38] was for, and
 * Pacioli counts just that. It doesn't guess. Million đồng; synthetic (shared
 * rule 9).
 */
import test from 'tape';
import { company, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';
import { file } from './vatFiled403';

type Line = '37' | '38';
const wayOf = (line: Line) => (line === '38' ? 'favour' : 'against');
const M = (n: number) => String(n * 1e6);

/** July filed with a credit of 100; then documents entered late for it. */
async function begin(t: test.Test, line: Line) {
  const c = await company(MONTHLY);
  const sign = line === '38' ? 1 : -1;
  await c.buy([[1000, 1, '6422']], '2026-07-02');
  const save = (
    period: string,
    credit: number,
    more: Any = {},
    rest: Any = {}
  ) => file(c, period, { '40': 0, '43': credit, ...more }, rest);
  const ok = async (...x: Parameters<typeof save>) => {
    const r = await save(...x);
    t.equal(r.status, 200, `${x[0]} recorded ${r.payload?.error ?? ''}`);
  };
  /** A bill for [38], or a sale for [37]. */
  const late = async (n: number, day: string) => {
    await (line === '38' ? c.buy([[n * 10, 1, '6422']], day) : c.sell(n, day));
  };
  /** The late documents that a return can have: [name, left, counts on]. */
  const docs = async (period: string) =>
    ((await c.read(period)).ret.lateDocuments ?? []).map((x: Any) => [
      x.of,
      Number(x.left) / 1e6,
      x.on.map((o: Any) => [o.period, o.line, Number(o.vat) / 1e6]),
    ]) as [string, number, Any[]][];
  /** What a return names: [period, amount]. */
  const named = async (period: string) => {
    const x = (await c.read(period)).issue('FILED_LATER');
    return ((x?.periods ?? []) as Any[]).map((p) => [
      p.period,
      Number(p[wayOf(line)]) / 1e6,
    ]);
  };
  /** What it says of that, and what waits for an answer. */
  const says = async (period: string) => {
    const x = (await c.read(period)).issue('FILED_LATER');
    for (const { words, amounts, names } of (x?.say ?? []) as Any[])
      for (const lang of ['en', 'vi', 'pl'])
        for (const [, key] of String(words[lang]).matchAll(/\{(\w+)\}/g))
          if ((amounts[key] ?? names?.[key] ?? '') === '')
            t.fail(`${lang}: nothing for {${key}} in "${String(words[lang])}"`);
    return {
      text: String(x?.message ?? '').replace(/000000\.00/g, 'm'),
      waits: ((x?.periods ?? []) as Any[])
        .filter((p) => p.waiting)
        .map((p) => [p.period, Number(p.waiting) / 1e6]),
      open: ((x?.periods ?? []) as Any[]).flatMap((p) => p.unanswered ?? []),
    };
  };
  await ok('2026-07', 100);
  return { c, sign, save, ok, late, docs, named, says };
}
const part = (line: Line, period: string, n: number, of: string) => ({
  of,
  period,
  way: wayOf(line),
  vat: M(n),
});
const other = (line: Line, n: number) => part(line, '', n, 'else');

for (const line of ['38', '37'] as const) {
  const name = `403 answers, [${line}]`;

  test(`${name}: exactly what was named counts without one`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    t.deepEqual(await s.named('2026-08'), [['2026-07', 3]]);
    await s.ok('2026-08', 100 + 3 * s.sign, { [line]: 3 });
    t.deepEqual(await s.named('2026-09'), [], 'nothing is left');
    await s.late(2, '2026-08-10');
    t.deepEqual(await s.named('2026-09'), [['2026-08', 2]], 'the later one');
  });

  test(`${name}: any other figure counts for nothing unless it is said`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    await s.ok('2026-08', 100, { [line]: 0 });
    await s.late(5, '2026-08-10');
    const both = [
      ['2026-07', 3],
      ['2026-08', 5],
    ];
    t.deepEqual(await s.named('2026-09'), both);
    await s.ok('2026-09', 100 + 5 * s.sign, { [line]: 5 });
    // v0.4.76 took it as 3 of July and 2 of August.
    // A bill waits: offered again it could be deducted twice. A sale stays.
    const open = async () => {
      const { text, waits, open } = await s.says('2026-10');
      const its = await s.named('2026-10');
      const none = both.map(([p]) => [p, 0]);
      t.deepEqual(its, line === '38' ? none : both, 'not answered');
      t.deepEqual(waits, line === '38' ? both : [], 'what waits');
      t.deepEqual(open[0], { line, period: '2026-09', amount: '5000000.00' });
      const said = `[${line}] of the return for 2026-09 has 5m, and you haven’t said what it was for.`;
      t.ok(text.includes(said), 'names the return and the amount');
      if (line === '38')
        t.match(
          text,
          /It can be for PINV-\d+, or for a part of it\. .*don’t file PINV-\d+ in \[38\]/
        );
      else {
        t.match(text, /If it was for SINV-\d+, or a part of it, don’t file/);
        t.match(text, /If it wasn’t, .* the credit on the return for 2026-08/);
      }
      t.notOk(/higher than|Ask your accountant about \[38\]/.test(text), text);
    };
    await open();
    const say = (answers: Any) =>
      s.save(
        '2026-09',
        100 + 5 * s.sign,
        { [line]: 5 },
        { kind: 'corrected', record: 3, answers: { [line]: answers } }
      );
    const [[july], [august]] = await s.docs('2026-10');
    const bad = await say([part(line, '2026-08', 4, august)]);
    t.match(String(bad.payload?.error), /come to 4000000.*5000000.* was filed/);
    await open();
    for (const [parts, why] of [
      [[part(line, '2026-08', 5, july)], /isn't something that this return/],
      [[part(line, '2026-07', 5, july)], /counts 3000000.* not 5000000/],
      [
        [part(line, '2026-07', 3, july), part(line, '2026-07', 2, july)],
        /given twice/,
      ],
    ] as const)
      t.match(String((await say(parts)).payload?.error), why, String(why));
    t.equal((await say([part(line, '2026-08', 5, august)])).status, 200);
    t.deepEqual(await s.named('2026-10'), [['2026-07', 3]], 'of August');
    t.deepEqual(
      await s.docs('2026-10'),
      [
        [july, 3, []],
        [august, 0, [['2026-09', line, 5]]],
      ],
      'each with the return that it counts on'
    );
  });

  test(`${name}: a part, and something else`, async (t) => {
    const s = await begin(t, line);
    await s.late(5, '2026-07-10');
    const [[bill]] = await s.docs('2026-08');
    await s.ok(
      '2026-08',
      100 + 9 * s.sign,
      { [line]: 9 },
      { answers: { [line]: [part(line, '2026-07', 2, bill), other(line, 7)] } }
    );
    t.deepEqual(await s.named('2026-09'), [['2026-07', 3]], '3 of 5 is left');
  });

  test(`${name}: a correction with the same figure keeps the answer`, async (t) => {
    const s = await begin(t, line);
    await s.late(3, '2026-07-10');
    const at = [100 + 3 * s.sign, { [line]: 3 }] as const;
    await s.ok('2026-08', ...at, { answers: { [line]: [other(line, 3)] } });
    t.deepEqual(await s.named('2026-09'), [['2026-07', 3]], 'for another one');
    await s.ok('2026-08', ...at, { kind: 'corrected', record: 2 });
    t.deepEqual(await s.named('2026-09'), [['2026-07', 3]], 'still');
  });
}

for (const line of ['38', '37'] as const)
  test(`403 answers, [${line}]: the figure that was only asked about`, async (t) => {
    // The customer's finding CI: the same figure, for something else.
    const s = await begin(t, line);
    await s.ok(
      '2026-08',
      100 + 3 * s.sign,
      { [line]: 3 },
      { answers: { [line]: [other(line, 3)] } }
    );
    await s.late(3, '2026-07-10');
    t.match((await s.says('2026-09')).text, /Was that for this\?/);
    await s.ok('2026-09', 100 + 6 * s.sign, { [line]: 3 });
    const { open, waits } = await s.says('2026-10');
    t.equal(open[0]?.period, '2026-09', 'it has no answer');
    t.deepEqual(waits, line === '38' ? [['2026-07', 3]] : []);
  });

for (const line of ['38', '37'] as const)
  test(`403 answers, [${line}]: the documents that it can be for`, async (t) => {
    const s = await begin(t, line);
    const items = async (period: string) => {
      const x = (await s.c.read(period)).issue('FILED_LATER');
      return ((x?.periods ?? []) as Any[]).flatMap((p) =>
        p.items.map((i: Any) => [
          i.of,
          Number(i.vat) / 1e6,
          ...(i.all ? [Number(i.all) / 1e6] : []),
        ])
      );
    };
    await s.late(3, '2026-07-10');
    await s.late(5, '2026-07-11');
    const [[a], [b]] = await items('2026-08');
    t.match(a, line === '38' ? /^PurchaseInvoice\// : /^SalesInvoice\//);
    t.notEqual(a, b, 'two documents');
    // A part of the second, and nothing of the first.
    await s.ok(
      '2026-08',
      100 + 2 * s.sign,
      { [line]: 2 },
      { answers: { [line]: [part(line, '2026-07', 2, b)] } }
    );
    t.deepEqual(await items('2026-09'), [
      [a, 3],
      [b, 3, 5],
    ]);
    // Exactly what is named: both are filed, and a later one isn't.
    await s.ok('2026-09', 100 + 8 * s.sign, { [line]: 6 });
    t.deepEqual(await items('2026-10'), []);
    await s.late(1, '2026-07-12');
    const more = await items('2026-10');
    t.deepEqual(
      more.map(([, n]: Any) => n),
      [1]
    );
    t.notOk([a, b].includes(more[0][0]), 'only the third');
  });

test('403 answers: beside the other line, as it can be filed net', async (t) => {
  for (const line of ['38', '37'] as const) {
    const s = await begin(t, line);
    const other = line === '38' ? '37' : '38';
    await s.late(3, '2026-07-10');
    // Two more the other way, and five less: three with it.
    const zero = { [line]: 0 };
    await s.ok('2026-08', 100 - 2 * s.sign, { ...zero, [other]: 2 });
    const { text, waits } = await s.says('2026-09');
    t.notOk(/If it was for|It can be for/.test(text), 'it was never for it');
    t.deepEqual(await s.named('2026-09'), [['2026-07', 3]], 'still named');
    t.deepEqual(waits, []);
    t.match(
      text,
      new RegExp(
        `\\[${other}\\] of the return for 2026-08 has 2m, and you haven’t said what it was for\\. If that figure already has [PS]INV-\\d+ taken off, or a part of it, don’t file that again`
      )
    );
  }
});

test('403 answers: a bill less a sale, filed net in [38]', async (t) => {
  const s = await begin(t, '38');
  await s.late(5, '2026-07-10');
  await s.c.sell(2, '2026-07-11');
  const [[bill], [sale]] = await s.docs('2026-08');
  const answers = {
    '38': [part('38', '2026-07', 5, bill), part('37', '2026-07', 2, sale)],
  };
  await s.ok('2026-08', 103, { '37': 0, '38': 3 }, { answers });
  t.deepEqual(await s.named('2026-09'), [], 'both are filed');
});

test.onFinish(() => void closeAll());
