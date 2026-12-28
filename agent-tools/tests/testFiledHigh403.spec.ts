/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): [37] or [38] was filed higher than Pacioli had named,
 * for a document that is entered later. What is then asked for can be on that
 * return already, so the sentence names it: filed again, it is deducted or paid
 * twice. For as long as it is open, and no figure changes. Million đồng;
 * synthetic (shared rule 9).
 */
import test from 'tape';
import { pinClock } from 'tests/pinClock';
import { getVatReturnTool } from '../tools/vatReturn';
import { Any, closeAll } from './vatCompany287';
import { company, MONTHLY } from './carCompany381';
import { again, book, declare, imported, slip } from './customsPapers403';
import { Company, customs, fileSaid as file } from './vatFiled403';

const QUARTERLY = {
  taxFilingFrequency: { stretches: [{ from: '2026-07', months: 3 }] },
};
const NAMES =
  /^(FILED_LATER|IMPORT_VAT_LEFT_OUT|IMPORT_VAT_IN_22|IMPORT_RETURN_NOT_RECORDED)$/;

/** All that the return says of earlier periods, and its figures. */
async function read(t: test.Test, c: Company, period: string) {
  const { ret, line } = await c.read(period);
  const its = (ret.issues as Any[]).filter((x) => NAMES.test(x.code));
  for (const { say } of its)
    for (const { words, amounts, names } of say as Any[])
      for (const lang of ['en', 'vi', 'pl'])
        for (const [, key] of String(words[lang]).matchAll(/\{(\w+)\}/g))
          if ((amounts[key] ?? names?.[key] ?? '') === '')
            t.fail(`${lang}: nothing for {${key}} in "${String(words[lang])}"`);
  const text = its
    .map((x) => String(x.message))
    .join(' ')
    .replace(/000000\.00/g, 'm');
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  return {
    text,
    figures: ['22', '37', '38', '40', '43'].map(line),
    /** [line, return, how much higher], in the order they are said. */
    high: [
      ...text.matchAll(
        /\[(3[78])\] of the return filed for (\S+) was (\S+)m higher than what Pacioli named then/g
      ),
    ].map(([, l, p, n]) => [l, p, Number(n)]),
    whole: count(/enter 0 for it, and don’t file it a second time/g),
    part: [
      ...text.matchAll(
        /Then (\S+)m of it is on a return already: don’t file that a second time\. Look at the returns you filed before you file the other (\S+)m\./g
      ),
    ].map(([, a, b]) => [Number(a), Number(b)]),
    again: count(/count it only once/g),
    /** Taking the record back is no way to say it any more. */
    end: count(/take the record of the return for/g),
    /** What would have it filed a second time. */
    none: count(
      /before you file (it|that amount)\.|filed there\. Look at the returns/g
    ),
    agent: its.flatMap((x) =>
      ((x.periods ?? []) as Any[]).flatMap((p) => p.filedHigher ?? [])
    ),
  };
}

const saver = (t: test.Test, c: Company) => {
  let number = 0;
  return async (period: string, f: Any, more: Any = {}) => {
    const r = await file(c, period, f, more);
    if (r.status !== 200)
      t.fail(`${period}: ${JSON.stringify(r).slice(0, 400)}`);
    number += 1;
    return number;
  };
};
const takeBack = (save: ReturnType<typeof saver>, p: string, record: number) =>
  save(
    p,
    {},
    { kind: 'undone', record, filedOn: null, figures: null, shown: null }
  );
const bill = (c: Company, vat: number, date: string) =>
  c.buy([[vat * 10, 1, '6422']], date);
/** [40] and [43] of a balance: a credit, or tax to pay. */
const of = (credit: number) => ({
  '40': Math.max(-credit, 0),
  '43': Math.max(credit, 0),
});

for (const line of ['38', '37'] as const)
  for (const taxed of [false, true])
    test(`403: [${line}] filed first and entered later, ${
      taxed ? 'with tax to pay' : 'with a credit'
    }`, async (t) => {
      for (const late of [3, 2, 5]) {
        const c = await company(MONTHLY);
        const save = saver(t, c);
        await (taxed ? c.sell(20, '2026-07-03') : bill(c, 10, '2026-07-03'));
        if (taxed) await c.sell(20, '2026-08-03');
        await save('2026-07', of(taxed ? -20 : 10));
        const credit = (taxed ? -20 : 10) + (line === '38' ? 3 : -3);
        const august = { [line]: 3, ...of(credit) };
        const record = await save('2026-08', august);
        const before = await read(t, c, '2026-09');
        t.equal(before.text, '', 'nothing is asked for yet');
        await (line === '38'
          ? bill(c, late, '2026-07-20')
          : c.sell(late, '2026-07-20'));

        const sep = await read(t, c, '2026-09');
        const name = `${late} entered`;
        t.deepEqual(sep.figures, before.figures, `${name}: no figure changes`);
        t.deepEqual(sep.high, [[line, '2026-08', 3]], name);
        t.deepEqual(
          [sep.whole, sep.part],
          late > 3 ? [0, [[3, late - 3]]] : [1, []],
          `${name}: as much as fits`
        );
        t.equal(sep.none, 0, `${name}: not that no return has it`);
        t.equal(sep.again, 0);
        t.equal(sep.end, 0);
        t.deepEqual(sep.agent, [
          { line, period: '2026-08', amount: '3000000.00' },
        ]);
        if (line === '38') t.match(sep.text, /accountant about \[38\] of the/);
        else
          t.match(
            sep.text,
            taxed
              ? /In either case the return for 2026-07 was too low: .* interest/
              : /the credit on the return for 2026-07 was too high: .*\[37\]/
          );

        // Rightly 0: the return after that asks no differently.
        await save('2026-09', { [line]: 0, ...of(taxed ? 0 : credit) });
        const oct = await read(t, c, '2026-10');
        t.deepEqual(oct.high, sep.high, `${name}: a month later as well`);
        t.deepEqual([oct.whole, oct.part], [sep.whole, sep.part]);
        t.equal(oct.none, 0);
        if (line === '37')
          t.match(oct.text, /no filed return has, ask your accountant soon\./);
        t.equal(oct.end, 0);

        await takeBack(save, '2026-08', record);
        await save('2026-08', august);
        const after = await read(t, c, '2026-10');
        t.deepEqual(after.figures, oct.figures);
        t.deepEqual(after.high, [], `${name}: it is counted now`);
        if (late > 3)
          t.match(
            after.text,
            /Look at the returns you filed before you file the other 2m\./,
            'the rest'
          );
        else t.equal(after.text, '', 'and nothing is left');
        await closeAll();
      }
      t.end();
    });

test('403: filed first, and entered three periods later', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 10, '2026-07-03');
  await save('2026-07', of(10));
  const record = await save('2026-08', { '38': 3, ...of(13) });
  await save('2026-09', of(13));
  await save('2026-10', of(13));
  await bill(c, 3, '2026-07-20');
  // One of a later day has nothing to do with August's record.
  await bill(c, 1, '2026-11-05');
  const nov = await read(t, c, '2026-11');
  t.deepEqual(nov.high, [['38', '2026-08', 3]]);
  t.deepEqual([nov.whole, nov.none, nov.end], [1, 0, 0]);
  // Deducted for something else after all: then it is on a return, by itself.
  await save('2026-11', { '38': 3, ...of(17) });
  t.equal((await read(t, c, '2026-12')).text, '');
  // And August's is still nobody's.
  await bill(c, 3, '2026-07-21');
  const dec = await read(t, c, '2026-12');
  t.deepEqual(dec.high, [['38', '2026-08', 3]]);
  t.equal(dec.end, 0);
  await takeBack(save, '2026-08', record);
  await save('2026-08', { '38': 3, ...of(13) });
  t.equal((await read(t, c, '2026-12')).text, '', 'each return has one');
  await closeAll();
  t.end();
});

test('403: more than one amount, and more than one return', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 10, '2026-07-03');
  await save('2026-07', of(10));
  await save('2026-08', of(10));
  await save('2026-09', { '38': 3, ...of(13) });
  await bill(c, 3, '2026-07-20');
  await bill(c, 3, '2026-08-20');
  const oct = await read(t, c, '2026-10');
  t.deepEqual(oct.high, [
    ['38', '2026-09', 3],
    ['38', '2026-09', 3],
  ]);
  t.deepEqual([oct.whole, oct.again, oct.end], [2, 1, 0], 'only once');

  const d = await company(MONTHLY);
  const next = saver(t, d);
  await bill(d, 10, '2026-07-03');
  await next('2026-07', of(10));
  await next('2026-08', { '38': 1, ...of(11) });
  await next('2026-09', { '38': 2, ...of(13) });
  await bill(d, 4, '2026-07-20');
  const one = await read(t, d, '2026-10');
  t.deepEqual([one.part, one.end], [[[3, 1]], 0], 'one of two returns');
  await bill(d, 7, '2026-08-20');
  const both = await read(t, d, '2026-10');
  t.deepEqual(both.high, [
    ['38', '2026-08', 1],
    ['38', '2026-09', 2],
    // A return has nothing of its own period in [38], nor of a later one.
    ['38', '2026-09', 2],
  ]);
  t.deepEqual(both.part, [
    [3, 1],
    [2, 5],
  ]);
  await closeAll();
  t.end();
});

test('403: only what was not named, and more than rounding', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 10, '2026-07-03');
  await save('2026-07', of(10));
  await bill(c, 3, '2026-07-20');
  await save('2026-08', { '38': 3, ...of(13) });
  await bill(c, 4, '2026-07-21');
  const sep = await read(t, c, '2026-09');
  t.deepEqual(sep.high, [], 'it was filed as named');
  t.equal(sep.none, 1);
  // The other line has nothing to do with it.
  await save('2026-09', { '37': 6, '38': 4, ...of(11) });
  await bill(c, 2, '2026-07-22');
  t.deepEqual((await read(t, c, '2026-10')).high, []);
  await c.sell(2, '2026-07-22');
  t.deepEqual((await read(t, c, '2026-10')).high, [['37', '2026-09', 6]]);

  const d = await company(MONTHLY);
  const next = saver(t, d);
  await bill(d, 10, '2026-07-03');
  await next('2026-07', of(10));
  await next('2026-08', { '38': 0.000999, ...of(10.000999) });
  await bill(d, 4, '2026-07-21');
  const cents = await read(t, d, '2026-09');
  t.deepEqual([cents.high, cents.none], [[], 1], '999 đồng');
  await closeAll();
  t.end();
});

test('403: a car’s own part of [37] is nothing higher', async (t) => {
  for (const more of [0, 5]) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    const car = await c.buy([[2000]]);
    await save('2026-08', of(200));
    // 40 of the car's VAT is above the limit, for [37] of September.
    await c.answer(car, [2000]);
    await c.send({ bill: car.name, period: '2026-08', enteredIn: '2026-09' });
    await save('2026-09', { '37': 40 + more, ...of(160 - more) });
    await c.sell(3, '2026-08-25');
    const oct = await read(t, c, '2026-10');
    t.deepEqual(oct.high, more ? [['37', '2026-09', 5]] : []);
    t.equal(oct.none, more ? 0 : 1);
    t.equal(oct.end, 0, 'its record can’t be taken back');
  }
  await closeAll();
  t.end();
});

test('403: for a period without a record', async (t) => {
  for (const line of ['38', '37'] as const) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 10, '2026-07-03');
    await save('2026-08', { [line]: 3, ...of(line === '38' ? 13 : 7) });
    await (line === '38' ? bill(c, 3, '2026-07-20') : c.sell(3, '2026-07-20'));
    const sep = await read(t, c, '2026-09');
    t.deepEqual(sep.high, [[line, '2026-08', 3]]);
    t.deepEqual([sep.whole, sep.none], [1, 0]);
    t.match(sep.text, /if the one you filed then has it, it is on a return/);
    t.match(
      sep.text,
      line === '38'
        ? /accountant about \[38\] of the return being made/
        : /accountant soon about a supplementary return for 2026-07\./
    );
  }
  await closeAll();
  t.end();
});

test('403: what a supplementary return changed can be on one already', async (t) => {
  for (const line of ['38', '37'] as const) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 10, '2026-07-03');
    const record = await save('2026-07', of(10));
    const changed = line === '38' ? 13 : 7;
    await save('2026-08', { [line]: 3, ...of(changed) });
    // It has the late one, which August's had already.
    await (line === '38' ? bill(c, 3, '2026-07-20') : c.sell(3, '2026-07-20'));
    await save('2026-07', of(changed), {
      kind: 'supplementary',
      record,
      filedOn: '2026-10-20',
    });
    const sep = await read(t, c, '2026-09');
    t.deepEqual(sep.high, [[line, '2026-08', 3]]);
    t.deepEqual([sep.whole, sep.none], [1, 0]);
    t.match(
      sep.text,
      line === '38' ? /raised the credit in \[43\]/ : /lowered the credit in/
    );
    t.equal(sep.end, 0, 'nothing was entered');
  }
  await closeAll();
  t.end();
});

test('403: when taking the record back is no way to end it', async (t) => {
  const start = async () => {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 10, '2026-07-03');
    return { c, save };
  };
  // Its [37] would have to be typed as well.
  const two = await start();
  await two.save('2026-07', of(10));
  await two.save('2026-08', { '38': 3, ...of(13) });
  await bill(two.c, 3, '2026-07-20');
  await two.c.sell(2, '2026-07-21');
  const both = await read(t, two.c, '2026-09');
  t.deepEqual([both.high, both.end], [[['38', '2026-08', 3]], 0]);

  // Its first record would stand again.
  const sent = await start();
  await sent.save('2026-07', of(10));
  const record = await sent.save('2026-08', of(10));
  await sent.save(
    '2026-08',
    { '38': 3, ...of(13) },
    { kind: 'supplementary', record, filedOn: '2026-10-20' }
  );
  await bill(sent.c, 3, '2026-07-20');
  const later = await read(t, sent.c, '2026-09');
  t.deepEqual(later.high, [['38', '2026-08', 3]]);
  t.equal(later.end, 0, 'a supplementary return');

  // Filed too low for July, and put right in both ways: nothing was entered.
  const own = await start();
  const july = await own.save('2026-07', of(7));
  const august = await own.save('2026-08', { '38': 3, ...of(10) });
  await own.save('2026-07', of(10), {
    kind: 'supplementary',
    record: july,
    filedOn: '2026-10-20',
  });
  const sep = await read(t, own.c, '2026-09');
  t.deepEqual([sep.high, sep.end], [[['38', '2026-08', 3]], 0]);
  await takeBack(own.save, '2026-08', august);
  await own.save('2026-08', { '38': 3, ...of(10) });
  t.equal((await read(t, own.c, '2026-09')).text, '', 'and that ends it');
  await closeAll();
  t.end();
});

test('403: what was on a return and is gone', async (t) => {
  for (const line of ['38', '37'] as const) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 10, '2026-07-03');
    await save('2026-07', of(10));
    const other = line === '38' ? '37' : '38';
    const was = await (other === '37'
      ? c.sell(3, '2026-07-20')
      : bill(c, 3, '2026-07-20'));
    await save('2026-08', { [other]: 3, ...of(other === '37' ? 7 : 13) });
    await save('2026-09', { [line]: 3, ...of(10) });
    await was.cancel();
    const oct = await read(t, c, '2026-10');
    t.deepEqual(oct.high, [[line, '2026-09', 3]]);
    t.match(oct.text, /the books don’t have any more/);
    t.equal(oct.whole, 1);
    if (line === '37')
      t.match(oct.text, /the credit on the return for 2026-08/);
  }
  await closeAll();
  t.end();
});

test('403: a [22] from the books goes by nothing that was filed before', async (t) => {
  for (const month of ['2026-08', '2026-10']) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 10, '2026-07-03');
    await save('2026-07', of(10));
    await save(
      '2026-08',
      month === '2026-08' ? { '38': 3, ...of(13) } : of(10)
    );
    // September has no record, so October's [22] is from the books.
    await save(
      '2026-10',
      month === '2026-10' ? { '38': 3, ...of(13) } : of(10)
    );
    await bill(c, 3, '2026-07-20');
    const nov = await read(t, c, '2026-11');
    t.deepEqual(
      [nov.high, nov.none],
      month === '2026-08' ? [[], 1] : [[['38', '2026-10', 3]], 0],
      month
    );
  }
  await closeAll();
  t.end();
});

test('403: quarters', async (t) => {
  pinClock('2027-02-10T03:00:00Z');
  const c = await company(QUARTERLY);
  const save = saver(t, c);
  await bill(c, 10, '2026-07-03');
  await save('2026-Q3', of(10));
  await save('2026-Q4', { '38': 3, ...of(13) });
  await bill(c, 3, '2026-08-20');
  const next = await read(t, c, '2027-Q1');
  t.deepEqual(next.high, [['38', '2026-Q4', 3]]);
  t.deepEqual([next.whole, next.none, next.end], [1, 0, 0]);
  await closeAll();
  t.end();
});

test('403: VAT paid at customs, without papers and with them', async (t) => {
  for (const papers of [false, true])
    for (const late of [3, 5]) {
      const c = await company(MONTHLY);
      const save = saver(t, c);
      await bill(c, 10, '2026-07-03');
      await save('2026-07', { ...of(10), '24a': 0 });
      const august = { '38': 3, ...of(13), '24a': 0 };
      await save('2026-08', august);
      if (papers) {
        const entry = await c.entry('2026-07-10', [
          ['1331', late],
          ['33312', -late],
        ]);
        const paid = await c.entry('2026-07-10', [
          ['33312', late],
          ['1121', -late],
        ]);
        const goods = [{ value: late * 10, vat: late }];
        const d = await declare(c, 1, '2026-07-10', goods);
        await book(c, d, entry);
        await slip(c, d, 'S1', '2026-07-10', late, paid);
      } else await customs(c, '2026-07-10', late);
      const name = `${late}, ${papers ? 'with papers' : 'without'}`;
      const sep = await read(t, c, '2026-09');
      t.deepEqual(sep.high, [['38', '2026-08', 3]], name);
      t.deepEqual([sep.whole, sep.part], late > 3 ? [0, [[3, 2]]] : [1, []]);
      t.equal(sep.none, 0);
      t.doesNotMatch(sep.text, /before you file it\.|leave out/);
      await save('2026-09', { '38': 1, ...of(14), '24a': 0 });
      const oct = await read(t, c, '2026-10');
      t.deepEqual(oct.high, [['38', '2026-08', 3]], `${name}: 1 filed`);
      t.deepEqual([oct.whole, oct.part], late > 3 ? [0, [[3, 1]]] : [1, []]);
      t.equal(oct.none, 0);
    }
  await closeAll();
  t.end();
});

test('403: a slip that Pacioli only asked about is nothing higher', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 10, '2026-07-03');
  for (const [n, vat] of [
    [1, 33],
    [2, 20],
  ]) {
    const entry = await c.entry('2026-07-10', [
      ['1331', vat],
      ['33312', -vat],
    ]);
    const paid = await c.entry('2026-07-10', [
      ['33312', vat],
      ['1121', -vat],
    ]);
    const goods = [{ value: vat * 10, vat }];
    const d = await declare(c, n, '2026-07-10', goods);
    await book(c, d, entry);
    await slip(c, d, `S${n}`, '2026-07-10', vat, paid);
  }
  // 40 is neither slip, nor both: which ones it had is asked.
  await save('2026-07', { ...of(50), '24a': 40 });
  await save('2026-08', { '38': 13, ...of(63), '24a': 0 });
  await bill(c, 5, '2026-07-20');
  const sep = await read(t, c, '2026-09');
  t.deepEqual(sep.high, [], 'its [38] was for a slip');
  t.match(
    sep.text,
    /5m less VAT to pay for that period\. Look at the returns you filed/
  );
  await closeAll();
  t.end();
});

test('403: VAT paid at customs that the filed returns have and the books don’t', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 10, '2026-07-03');
  const was = await customs(c, '2026-07-10', 3);
  await save('2026-07', { ...of(13), '24a': 3 });
  await save('2026-08', { '37': 3, ...of(10), '24a': 0 });
  await was.cancel();
  const sep = await read(t, c, '2026-09');
  t.deepEqual(sep.high, [['37', '2026-08', 3]]);
  t.match(sep.text, /3m more of VAT paid at customs \(33312\) than the books/);
  t.equal(sep.whole, 1);
  t.doesNotMatch(sep.text, /belongs in \[37\]/);
  await closeAll();
  t.end();
});

/** What was left out: a bill or a sale, an import, or one with its papers. */
type Late = 'document' | 'import' | 'papers';
const enterLate = (
  c: Company,
  what: Late,
  line: '37' | '38',
  vat: number,
  date: string,
  n: number
) =>
  what === 'papers'
    ? imported(c, n, date, vat)
    : what === 'import'
    ? customs(c, date, vat)
    : line === '38'
    ? bill(c, vat, date)
    : c.sell(vat, date);

/** How the owner's answer names it (vatFiled403.ts). */
const nameOf = (what: Late, period: string) =>
  ({ document: period, import: 'imports', papers: 'slips' }[what]);

test('403: another late one beside it, filed as the sentence says', async (t) => {
  type Case = [
    line: '37' | '38',
    first: Late,
    other: Late,
    /** Filed first, entered for it, and the other one. */
    vat: [number, number, number],
    credit: number
  ];
  const cases: Case[] = [
    ['38', 'document', 'document', [7, 7, 11], 300],
    ['38', 'document', 'document', [7, 7, 11], -20],
    ['37', 'document', 'document', [7, 7, 11], 300],
    ['37', 'document', 'document', [7, 7, 11], -20],
    ['38', 'document', 'document', [7, 7, 7], 300],
    ['38', 'document', 'document', [7, 12, 11], 300],
    ['38', 'document', 'import', [7, 7, 11], 300],
    ['38', 'import', 'document', [7, 7, 11], 300],
    ['38', 'import', 'import', [7, 12, 11], 300],
    ['38', 'document', 'papers', [7, 7, 11], 300],
    ['38', 'papers', 'document', [7, 7, 11], 300],
    ['38', 'papers', 'papers', [7, 7, 11], 300],
    ['38', 'papers', 'papers', [7, 7, 7], 300],
    ['38', 'papers', 'papers', [7, 12, 11], 300],
    ['38', 'papers', 'import', [7, 7, 11], 300],
    ['38', 'import', 'papers', [7, 7, 11], 300],
    ['38', 'import', 'papers', [7, 12, 11], 300],
    ['38', 'import', 'papers', [7, 7, 4], 300],
    ['38', 'papers', 'import', [7, 12, 11], 300],
  ];
  for (const [line, first, other, [early, late, second], start] of cases) {
    const name = `[${line}] ${first} ${early}/${late}, ${other} ${second}, ${start}`;
    const imports = first !== 'document' || other !== 'document';
    const sign = line === '38' ? 1 : -1;
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await (start > 0 ? bill(c, start, '2026-07-03') : c.sell(20, '2026-07-03'));
    if (start < 0)
      for (const m of ['08', '09', '10']) await c.sell(20, `2026-${m}-03`);
    let credit = start;
    const next = (vat: number) => {
      credit = (start > 0 ? credit : start) + sign * vat;
      return {
        [line]: vat,
        ...of(credit),
        ...(imports ? { '24a': 0 } : {}),
      };
    };
    await save('2026-07', { ...of(start), ...(imports ? { '24a': 0 } : {}) });
    await save('2026-08', next(early));
    await enterLate(c, first, line, late, '2026-07-20', 1);
    await enterLate(c, other, line, second, '2026-08-20', 2);
    const sep = await read(t, c, '2026-09');
    t.deepEqual(sep.high[0], [line, '2026-08', early], `${name}: asked`);

    // It was for this: 0 for that, and the rest of it and the other one.
    await save('2026-09', next(late - early + second), {
      on: [
        [nameOf(first, '2026-07'), late - early],
        [nameOf(other, '2026-08'), second],
      ],
    });
    for (const [period, after] of [
      ['2026-10', 'filed as it says'],
      ['2026-11', 'and 0 again'],
    ]) {
      const its = await read(t, c, period);
      t.deepEqual(its.high, [[line, '2026-08', early]], `${name}: ${after}`);
      t.deepEqual([its.whole, its.part, its.none], [1, [], 0], its.text);
      if (period === '2026-10') await save('2026-10', next(0));
    }

    // It wasn't for this after all: once filed, nothing is asked for.
    await save('2026-11', next(early));
    t.equal((await read(t, c, '2026-12')).text, '', `${name}: filed`);
  }
  await closeAll();
  t.end();
});

test('403: two asked about, and one that isn’t', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 300, '2026-07-03');
  await save('2026-07', of(300));
  await save('2026-08', of(300));
  await save('2026-09', { '38': 7, ...of(307) });
  await bill(c, 4, '2026-07-20');
  await bill(c, 3, '2026-08-20');
  await bill(c, 11, '2026-09-20');
  await save('2026-10', { '38': 11, ...of(318) });
  const nov = await read(t, c, '2026-11');
  t.equal(nov.none, 0, nov.text);
  t.deepEqual([nov.whole, nov.again], [2, 1], 'both, with the question');
  t.doesNotMatch(
    nov.text,
    /2026-09 was filed/,
    'and not the one that is on it'
  );
  // Of the two asked about, the oldest first.
  await save('2026-11', { '38': 4, ...of(322) });
  const dec = await read(t, c, '2026-12');
  t.match(dec.text, /named 3m for \[38\]/);
  t.equal(dec.whole, 1);
  await closeAll();
  t.end();
});

test('403: what is filed beside it is just as much', async (t) => {
  // The bill is asked about; a slip of 4 and an import of 3 are on none.
  for (const asked of ['document', 'import'] as const) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 300, '2026-07-03');
    await save('2026-07', { ...of(300), '24a': 0 });
    await save('2026-08', { '38': 7, ...of(307), '24a': 0 });
    await enterLate(c, asked, '38', 7, '2026-07-20', 1);
    await enterLate(c, 'papers', '38', 4, '2026-08-20', 2);
    const other = asked === 'import' ? 'document' : 'import';
    await enterLate(c, other, '38', 3, '2026-08-21', 3);
    await save(
      '2026-09',
      { '38': 7, ...of(314), '24a': 0 },
      {
        on: [
          ['slips', 4],
          [nameOf(other, '2026-08'), 3],
        ],
      }
    );
    const oct = await read(t, c, '2026-10');
    t.deepEqual([oct.whole, oct.none], [1, 0], `${asked}: ${oct.text}`);
  }
  await closeAll();
  t.end();
});

test('403: of two slips of a month, the one that it can be', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 300, '2026-07-03');
  await save('2026-07', { ...of(300), '24a': 0 });
  await save('2026-08', { '38': 7, ...of(307), '24a': 0 });
  await enterLate(c, 'papers', '38', 3, '2026-07-19', 1);
  await enterLate(c, 'papers', '38', 7, '2026-07-20', 2);
  t.deepEqual((await read(t, c, '2026-09')).part, [[7, 3]]);
  await save('2026-09', { '38': 3, ...of(310), '24a': 0 });
  const oct = await read(t, c, '2026-10');
  t.match(
    oct.text,
    /^7m of VAT paid at customs for 2026-07 isn’t on the return/
  );
  t.deepEqual([oct.whole, oct.none], [1, 0]);
  await closeAll();
  t.end();
});

test('403: with nothing higher, slips are placed as before', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 300, '2026-07-03');
  await save('2026-07', { ...of(300), '24a': 0 });
  await enterLate(c, 'papers', '38', 10, '2026-07-19', 1);
  await save('2026-08', { '38': 7, ...of(307), '24a': 0 });
  // Exactly what August has: it goes by the amount, though this one was
  // entered after August's return. What is left is 10 either way.
  await enterLate(c, 'papers', '38', 7, '2026-07-20', 2);
  const sep = await read(t, c, '2026-09');
  t.match(
    sep.text,
    /^10m of VAT paid at customs for 2026-07 isn’t on the return.*107000000001\.$/
  );
  t.deepEqual([sep.high, sep.whole, sep.part, sep.none], [[], 0, [], 1]);
  await closeAll();
  t.end();
});

test('403: entered after a later return has what it was told of', async (t) => {
  for (const what of ['import', 'papers'] as const) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    await bill(c, 300, '2026-07-03');
    await save('2026-07', { ...of(300), '24a': 0 });
    await save('2026-08', { '38': 7, ...of(307), '24a': 0 });
    await enterLate(c, 'papers', '38', 3, '2026-08-19', 1);
    await enterLate(c, 'papers', '38', 11, '2026-08-20', 2);
    await save('2026-09', { '38': 14, ...of(321), '24a': 0 });
    t.equal((await read(t, c, '2026-10')).text, '', 'all are on one');
    // What August had first is entered now.
    await enterLate(c, what, '38', 7, '2026-07-20', 3);
    for (const period of ['2026-10', '2026-11']) {
      const its = await read(t, c, period);
      t.deepEqual(its.high, [['38', '2026-08', 7]], `${what}, ${period}`);
      t.deepEqual([its.whole, its.part, its.none], [1, [], 0], its.text);
      if (period === '2026-10')
        await save('2026-10', { '38': 0, ...of(321), '24a': 0 });
    }
    // One more that is on none is asked for, once.
    await enterLate(c, 'import', '38', 5, '2026-08-25', 4);
    const nov = await read(t, c, '2026-11');
    t.equal(nov.whole, 1, nov.text);
    t.match(
      nov.text,
      /before you file the other 5m\.|have 5m of VAT paid at customs/
    );
  }
  await closeAll();
  t.end();
});

test('403: an import asked about doesn’t hide what a return has more', async (t) => {
  for (const late of [true, false]) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    const codes = async (period: string) => {
      const { ret } = await c.read(period);
      return (ret.issues as Any[])
        .filter((x) => /^IMPORT_VAT_(LEFT_OUT|WHICH_RETURN)$/.test(x.code))
        .map((x) => [x.code, x.period, Number(x.amount) / 1e6]);
    };
    await bill(c, 300, '2026-07-03');
    await save('2026-07', { ...of(300), '24a': 0 });
    await save('2026-08', { '38': 11, ...of(311), '24a': 0 });
    const gone = await enterLate(c, 'papers', '38', 11, '2026-08-20', 1);
    await save('2026-09', { '38': 11, ...of(322), '24a': 0 });
    if (late) await enterLate(c, 'import', '38', 11, '2026-07-20', 2);
    t.deepEqual(await codes('2026-10'), [], 'on the return for September');
    // Its papers are taken back: 11 of that [38] is of nothing known.
    await again(c, gone, null);
    await enterLate(c, 'papers', '38', 5, '2026-10-20', 3);
    await save('2026-10', { '37': 0, '38': 0, ...of(322), '24a': 0 });
    t.deepEqual(
      await codes('2026-11'),
      [['IMPORT_VAT_WHICH_RETURN', '2026-10', 5]],
      `${late ? 'with' : 'without'} it: a return can have this one`
    );
  }
  await closeAll();
  t.end();
});

test('403: more in [24a] than its slips is of the import asked about', async (t) => {
  const c = await company(MONTHLY);
  const save = saver(t, c);
  await bill(c, 300, '2026-07-03');
  await save('2026-07', { ...of(300), '24a': 0 });
  await save('2026-08', { '38': 7, ...of(307), '24a': 0 });
  await enterLate(c, 'import', '38', 7, '2026-07-20', 1);
  await enterLate(c, 'papers', '38', 11, '2026-08-20', 2);
  // It wasn't for this, and the accountant put it in [24a].
  await save('2026-09', { '38': 11, ...of(325), '24a': 7 });
  t.equal((await read(t, c, '2026-10')).text, '', 'all are on one');
  // So nothing is left over that a slip of October could be on.
  await enterLate(c, 'papers', '38', 5, '2026-10-20', 3);
  await save('2026-10', { ...of(325), '24a': 0 });
  const nov = await read(t, c, '2026-11');
  t.match(
    nov.text,
    /^5m of VAT paid at customs for 2026-10 isn’t on the return/
  );
  await closeAll();
  t.end();
});

test('403: a record of before the question, and nobody said', async (t) => {
  // Exactly what was named then counts; of anything else nobody knows.
  for (const [what, exact] of [
    ['document', false],
    ['document', true],
    ['papers', false],
    ['papers', true],
  ] as const) {
    const c = await company(MONTHLY);
    const save = saver(t, c);
    const papers = what === 'papers' ? { '24a': 0 } : {};
    await bill(c, 300, '2026-07-03');
    await save('2026-07', { ...of(300), ...papers });
    await save('2026-08', { '38': 7, ...of(307), ...papers });
    const late = what === 'papers' ? 12 : 7;
    await enterLate(c, what, '38', late, '2026-07-20', 1);
    await enterLate(c, what, '38', 11, '2026-08-20', 2);
    // That version said nothing of what was only asked about.
    const { run } = getVatReturnTool;
    let taken = 0;
    getVatReturnTool.run = async (...args) => {
      const ret = (await run.apply(
        getVatReturnTool,
        args as Parameters<typeof run>
      )) as Any;
      for (const x of ret.issues.flatMap((y: Any) => [y, ...(y.periods ?? [])]))
        for (const key of ['favourHigh', 'amountHigh'])
          if (x[key] && delete x[key]) taken += 1;
      return ret;
    };
    try {
      const n = late + (exact ? 11 : 4);
      const f = { '38': n, ...of(307 + n), ...papers };
      await save('2026-09', f, { answers: {} });
    } finally {
      getVatReturnTool.run = run;
    }
    t.ok(taken > 0, `${what}: a record of now says it`);
    const oct = await read(t, c, '2026-10');
    const asks = `[38] of the return for 2026-09 has ${
      late + 4
    }m, and you haven’t said what it was for.`;
    t.equal(oct.text.includes(asks), !exact, `${what}: ${oct.text}`);
    if (exact) t.doesNotMatch(oct.text, /2026-09 has|isn’t on the return/);
  }
  await closeAll();
  t.end();
});
