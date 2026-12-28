/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403 (Vietnam): a filed [37] or [38] is one figure. Pacioli counts it
 * first for what it had asked about, and the owner can have filed it for
 * something entered only after that. So of the later one Pacioli doesn't say
 * that it is on no return: it asks the owner to look at the filed ones first.
 * Million đồng; synthetic (shared rule 9).
 */
import { readFileSync } from 'fs';
import test from 'tape';
import { company, MONTHLY } from './carCompany381';
import { Any, closeAll } from './vatCompany287';
import { fileSaid as file } from './vatFiled403';

const of = (n: number) => ({ '40': Math.max(-n, 0), '43': Math.max(n, 0) });
const FLAT = /on none|on no filed return|no filed return has (it|that)/;

/** The first late one is on September's return, and asked about in October. */
async function begin(t: test.Test, line: '38' | '37') {
  const c = await company(MONTHLY);
  const sign = line === '38' ? 1 : -1;
  await c.buy([[1000, 1, '6422']], '2026-07-02');
  const save = async (period: string, n: number, more: Any) => {
    const r = await file(c, period, { ...of(n), ...more });
    if (r.status !== 200)
      t.fail(`${period}: ${JSON.stringify(r).slice(0, 300)}`);
  };
  const filed = (period: string, credit: number, n = 0) =>
    save(period, credit, { '37': 0, '38': 0, [line]: n });
  const late = (n: number, day: string) =>
    line === '38' ? c.buy([[n * 10, 1, '6422']], day) : c.sell(n, day);
  const read = async (period: string) => {
    const { issue, line: value } = await c.read(period);
    const x = issue('FILED_LATER');
    for (const { words, amounts, names } of (x?.say ?? []) as Any[])
      for (const lang of ['en', 'vi', 'pl'])
        for (const [, key] of String(words[lang]).matchAll(/\{(\w+)\}/g))
          if ((amounts[key] ?? names?.[key] ?? '') === '')
            t.fail(`${lang}: nothing for {${key}} in "${String(words[lang])}"`);
    return {
      text: String(x?.message ?? '').replace(/000000\.00/g, 'm'),
      periods: (x?.periods ?? []) as Any[],
      figures: ['22', '37', '38', '40', '43'].map(value),
    };
  };
  await save('2026-07', 100, {});
  await filed('2026-08', 100);
  await filed('2026-09', 100 + sign, 1);
  await late(1, '2026-08-05');
  return { sign, filed, late, read };
}

for (const line of ['38', '37'] as const)
  for (const n of [3, 1])
    test(`403: [${line}] was all for a late one of ${n}`, async (t) => {
      const s = await begin(t, line);
      await s.filed('2026-10', 100 + s.sign * (1 + n), n);
      const before = await s.read('2026-11');
      await s.late(n, '2026-09-08');
      const r = await s.read('2026-11');
      t.deepEqual(r.figures, before.figures, 'no figure changes');
      t.doesNotMatch(r.text, FLAT, 'it doesn’t say that no return has it');
      t.match(
        r.text,
        n > 1
          ? /Then 2m of it is on a return already: don’t file that a second time\. Look at the returns you filed before you file the other 1m\./
          : /1m (less|more) VAT to pay for that period\. Look at the returns you filed before you file it\. (Ask|The credit on the return for 2026-09)/,
        'it asks to look first'
      );
      const way = line === '38' ? 'favour' : 'against';
      t.deepEqual(
        r.periods.map((x) => [x.period, Number(x[way]) / 1e6]),
        [['2026-09', n]],
        'the same amount, for the same month'
      );

      // The owner looks, finds it there and gives 0: it isn't said again.
      await s.filed('2026-11', 100 + s.sign * (1 + n));
      const next = await s.read('2026-12');
      t.doesNotMatch(next.text, FLAT, 'nor by the return after that');
      t.match(
        next.text,
        n > 1
          ? /before you file the other \d+m\./
          : /0\.00 of it was filed there\. Look at the returns you filed before you file the other 1m\./,
        'it asks to look first there too'
      );
      t.end();
    });

test('403: no sentence says flatly that no filed return has it', (t) => {
  // Only the owner knows what a filed figure was for.
  const flat =
    /The other \{rest\} is on|no filed return has (it|that)\b|nor on a later one|returns you filed leave out/g;
  for (const file of [
    'agent-tools/vat/filedIssues.ts',
    'agent-tools/vat/filedHigh.ts',
    'agent-tools/vat/importVatReturn.ts',
    'agent-tools/vat/customsIssues.ts',
  ])
    t.deepEqual(readFileSync(file, 'utf8').match(flat), null, file);
  t.end();
});

test.onFinish(() => void closeAll());
