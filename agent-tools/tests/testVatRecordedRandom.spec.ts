/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Any books, any figures recorded: a notice about an earlier version's figures
 * goes only where the return was filed with what Pacioli shows now, and then
 * always. The truth is worked out here from the answer without the record.
 * `SEED=` and `BOOKS=` for others.
 */
import test from 'tape';
import { Any, closeAll } from './vatCompany287';
import { recordedCompany } from './vatRecorded';
import { updatedAt, waitsAt } from './vatReturnMoment';

const MONTHS = ['07', '08', '09', '10', '11'].map((m) => `2026-${m}`);
const TWICE = 'VAT_ON_1331_WAS_IN_22';
const seed0 = Number(process.env.SEED ?? 1);
const books = Number(process.env.BOOKS ?? 3);

const random = (seed: number) => () => {
  seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
  return seed / 2147483648;
};
const line = (r: Any, id: string) =>
  Number(r.indicators.find((i: Any) => i.id === id).value) / 1000;
/** To pay, or below zero to carry on. */
const net = (r: Any) => line(r, '40') - line(r, '43');
/** The same as the version showed it, by each notice there is. */
const nets = (r: Any): [string, number][] => {
  const was = (id: string) => {
    const l = r.changes.lines.find((x: Any) => x.id === id);
    return l ? Number(l.before) / 1000 : line(r, id);
  };
  const twice = r.issues.find((i: Any) => i.code === TWICE);
  return [
    ...(r.changes
      ? [['changes', was('40') - was('43')] as [string, number]]
      : []),
    ...(twice
      ? [
          [TWICE, line(r, '36') - Number(twice.before) / 1000] as [
            string,
            number
          ],
        ]
      : []),
  ];
};
const notice = (r: Any, code: string) =>
  code === 'changes' ? r.changes : r.issues.find((i: Any) => i.code === code);

test('a record beside what earlier versions showed', async (t) => {
  const seen: Record<string, number> = {};
  for (let k = 0; k < books; k++) {
    const next = random(seed0 * 1000 + k);
    const any = (n: number) => Math.floor(next() * n);
    const c = await recordedCompany();
    // The books begin with the first month: before that only [43] is recorded.
    await c.sale(`${MONTHS[0]}-01`, 10);
    for (const m of MONTHS) {
      if (any(3)) await c.sale(`${m}-05`, 10 + any(30) * 10);
      if (any(3)) await c.bill(`${m}-07`, 10 + any(30) * 10);
    }
    await updatedAt(c.fyo);
    await waitsAt(c.fyo);
    // From the last month on: a record changes the months after it.
    for (const m of [...MONTHS].reverse()) {
      const without = await c.read(m);
      const [now, before] = [net(without), nets(without)];
      const others = before.map(([, n]) => n).filter((n) => n !== now);
      const how = ['now', 'before', 'other'][(MONTHS.indexOf(m) + k) % 3];
      const to =
        how === 'now' || (how === 'before' && !others.length)
          ? now
          : how === 'before'
          ? others[any(others.length)]
          : now + 7;
      await c.filed(m, Math.max(to, 0), Math.max(-to, 0));
      const after = await c.read(m);
      for (const [code, was] of before) {
        const its = notice(after, code);
        const want = was === now ? 'any' : to === now ? 'gone' : 'recorded';
        const as = to === was ? 'before' : 'other';
        const what = `${seed0}/${k} ${m} ${code}: ${was}, ${now}, filed ${to}`;
        seen[`${code} ${want} ${want === 'recorded' ? as : ''}`] = 1;
        if (want === 'gone') t.notOk(its, `${what}: gone`);
        if (want === 'recorded') {
          t.equal(its?.recorded?.as, as, `${what}: ${as}`);
          t.equal(
            (its.recorded.filed[40] - its.recorded.filed[43]) / 1000,
            to,
            'with what was filed'
          );
        }
      }
      t.deepEqual(
        nets(after).filter(([code]) => !notice(without, code)),
        [],
        `${seed0}/${k} ${m}: none that wasn't there`
      );
      t.equal(net(after), now, 'and no figure moves');
    }
  }
  if (seed0 === 1 && books === 3)
    for (const code of ['changes', TWICE])
      for (const want of ['gone ', 'recorded before', 'recorded other'])
        t.ok(seen[`${code} ${want}`], `${code} ${want}: it came up`);
  await closeAll();
});
